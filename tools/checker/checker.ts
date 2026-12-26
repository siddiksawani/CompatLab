import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";
import { parseArgs } from "node:util";
import { wholeLock } from "../../apps/web/src/components/additional-locks";
import {
  decodeCatalog,
  type ProjectReport,
  peerNotes,
} from "../../apps/web/src/components/project-catalog";
import {
  matchDependencies,
  maxInputBytes,
  projectDependencies,
} from "../../apps/web/src/components/project-dependencies";
import { parsePublicIndex, peerHeader } from "../../apps/web/src/components/public-index";
import { version } from "./manifest.json";

const usage = `compatlab [file] [--runtime node|bun|deno] [--mode import|require] [--no-dev] [--json]
Compare a local lockfile or package.json with public loading evidence.
Defaults to all profiles and root import. No project uploads or dependency execution.

  npx compatlab
  npx compatlab --runtime bun
  npx compatlab pnpm-lock.yaml --runtime deno --mode require --json

Read the evidence and limits at https://compatlab.me/scan`;
const endpoint = "https://compatlab.me/api/v1/project-catalog";
const locks = ["package-lock.json", "pnpm-lock.yaml", "bun.lock", "bun.lockb", "yarn.lock"];

function readProject(input?: string) {
  const files = locks.filter((name) => existsSync(name));
  if (!input && files.length > 1) throw new Error("Multiple lockfiles found. Specify one file.");
  const path = input ?? files[0] ?? "package.json";
  if (path.endsWith("bun.lockb")) throw new Error("Use a text bun.lock instead of bun.lockb.");
  try {
    const fd = openSync(path, "r");
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.size > maxInputBytes) throw new Error();
      const data = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < data.length) {
        const n = readSync(fd, data, offset, data.length - offset, null);
        if (n === 0) throw new Error();
        offset += n;
      }
      return new TextDecoder("utf-8", { fatal: true }).decode(data);
    } finally {
      closeSync(fd);
    }
  } catch {
    throw new Error("Choose a readable UTF-8 project file up to 4 MiB.");
  }
}

async function download(request: typeof fetch) {
  try {
    const response = await request(endpoint, {
      headers: { [peerHeader]: "1" },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status !== 200 || !response.body) throw new Error();
    const data: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 8 * 1024 * 1024) throw new Error();
      data.push(chunk);
    }
    return parsePublicIndex(JSON.parse(Buffer.concat(data).toString("utf8")));
  } catch {
    throw new Error("Could not validate the public CompatLab catalog. Retry later.");
  }
}

function link(report: ProjectReport) {
  return `https://compatlab.me/reports/${report.id}${report.via ? "#dependencies" : ""}`;
}

function parse(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
        runtime: { type: "string" },
        mode: { type: "string", default: "import" },
        "no-dev": { type: "boolean" },
        json: { type: "boolean" },
      },
    });
  } catch {
    throw new Error(usage);
  }
}

export async function run(args: string[], request = fetch) {
  const { values, positionals } = parse(args);
  if (values.help) return usage;
  if (values.version) return version;
  const mode = values.mode;
  const runtime = values.runtime;
  if (
    positionals.length > 1 ||
    (mode !== "import" && mode !== "require") ||
    (runtime !== undefined && runtime !== "bun" && runtime !== "node" && runtime !== "deno")
  )
    throw new Error(usage);
  const filter = runtime && { node: "Node.js", bun: "Bun", deno: "Deno" }[runtime];
  const text = readProject(positionals[0]);
  const whole = wholeLock(text);
  if (whole && values["no-dev"])
    throw new Error("Bun and Yarn require a whole-lockfile comparison. Remove --no-dev.");
  const entries = projectDependencies(text, !values["no-dev"]);
  const index = await download(request);
  const matches = matchDependencies(entries, decodeCatalog(index));
  const names = new Set(matches.map((row) => row.name));
  const rows = matches.map(({ name, spec, source, report, reference, direct }) => {
    const common = { name, spec, source, direct };
    if (!report)
      return {
        ...common,
        status: "unknown" as const,
        ...(reference
          ? { reference: { version: reference.version, url: link(reference), via: reference.via } }
          : {}),
      };
    const results = report.profiles
      .filter((p) => !filter || p.runtime.startsWith(`${filter} `))
      .map((p) => ({
        runtime: p.runtime,
        profile: p.profileId,
        outcome: p[mode === "import" ? "esm" : "commonjs"] ?? "unknown",
      }));
    const notes = peerNotes(
      report,
      mode === "import" ? "esm" : "commonjs",
      results.map((p) => p.runtime),
      names,
    );
    return {
      ...common,
      ...(notes.length ? { peerNotes: notes } : {}),
      status: "exact" as const,
      via: report.via,
      current: report.current,
      complete: report.complete,
      observedAt: report.observedAt,
      url: link(report),
      results,
    };
  });
  const exact = rows.filter((r) => r.status === "exact");
  const failures = exact.filter((r) => r.results.some((p) => p.outcome === "fail"));
  const direct = rows.filter((r) => r.direct);
  const directSummary = {
    total: direct.length,
    exact: direct.filter((r) => r.status === "exact").length,
  };
  const summary = {
    total: rows.length,
    exact: exact.length,
    unmatched: rows.length - exact.length,
    withFailures: failures.length,
  };
  if (values.json)
    return JSON.stringify({
      schemaVersion: 1,
      mode,
      runtime: runtime ?? "all",
      wholeLock: whole,
      limited: index.limited,
      summary,
      direct: directSummary,
      rows,
    });
  const lines = [
    `CompatLab · root ${mode} · ${filter ?? "all runtimes"}`,
    `${summary.exact} of ${summary.total} exact matches · ${summary.unmatched} unmatched · ${summary.withFailures} with observed failures`,
    "Loading evidence only. Missing results are unknown. Use --json for every row.",
  ];
  if (direct.length)
    lines.push(
      `Direct dependencies · ${directSummary.exact} of ${direct.length} exact matches (excluding dev-only)`,
    );
  else lines.push("No direct runtime entries identified.");
  if (index.limited) lines.push("The public catalog is truncated.");
  if (whole) lines.push("Whole lockfile including development dependencies.");
  const shown = [
    ...failures,
    ...exact.filter((r) => !failures.includes(r)),
    ...rows.filter((r) => r.status === "unknown"),
  ].sort((a, b) => Number(!!b.direct) - Number(!!a.direct));
  for (const row of shown.slice(0, 25)) {
    const key = `${row.direct ? "[direct] " : ""}${row.name}@${row.spec}`.replace(
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
      "?",
    );
    if (row.status === "unknown") {
      lines.push(
        `${key}  unknown${row.reference ? ` · reference only ${row.reference.version} ${row.reference.url}` : ""}`,
      );
      continue;
    }
    const outcomes = row.results.map((p) => `${p.runtime} ${p.outcome}`).join(", ") || "unknown";
    lines.push(
      `${key}  ${outcomes}${row.via ? ` · via ${row.via}` : ""}${row.current ? "" : " · earlier environment"}${row.complete ? "" : " · partial coverage"}`,
      ...(row.peerNotes ?? []).map((note) => `  ${note}`),
      `  ${row.url}`,
    );
  }
  if (shown.length > 25)
    lines.push(
      `Showing 25 of ${shown.length} rows. Direct entries first, then others. Failures first within each group.`,
    );
  return lines.join("\n").replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "\n" ? c : "?"));
}
