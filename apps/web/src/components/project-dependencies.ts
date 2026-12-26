import maxSatisfying from "semver/ranges/max-satisfying.js";
import { additionalEntries, wholeLock } from "./additional-locks";
import { pnpmEntries } from "./pnpm-lock";

export const maxInputBytes = 4 * 1024 * 1024;
const maxEntries = 5000;

type Entry = {
  manifestRange?: true;
  direct?: true;
  name: string;
  spec: string;
  source: "npm" | "external" | "unresolved";
};
type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected an npm manifest or lockfile with dependency objects.");
  return value as RecordValue;
}

function dependency(name: string, version: unknown, external: boolean): Entry {
  if (!name || name.length > 214 || typeof version !== "string" || !version || version.length > 512)
    throw new Error("A dependency name or version is missing or too long.");
  const exact = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version);
  const source =
    external || version.includes(":") || version.includes("/")
      ? "external"
      : exact
        ? "npm"
        : "unresolved";
  return { name, spec: source === "external" ? "Other source" : version, source };
}

function locked(name: string, item: RecordValue): Entry {
  const external =
    item.link === true ||
    item.inBundle === true ||
    item.bundled === true ||
    (item.name !== undefined && item.name !== name) ||
    (item.resolved !== undefined &&
      (typeof item.resolved !== "string" ||
        !item.resolved.startsWith("https://registry.npmjs.org/")));
  return dependency(name, item.version ?? (external ? "link" : undefined), external);
}

export function projectDependencies(text: string, includeDev: boolean) {
  if (new TextEncoder().encode(text).length > maxInputBytes)
    throw new Error("Choose a file up to 4 MiB.");
  const source = text.replace(/^\uFEFF/, "").trimStart();
  const format = wholeLock(source);
  const isPnpm = !source.startsWith("{") && /^lockfileVersion:/m.test(source);
  let input: RecordValue = {};
  if (!isPnpm && !format) {
    try {
      input = record(JSON.parse(source));
    } catch {
      throw new Error(
        "Couldn’t read JSON or lockfile text. Use an npm, pnpm, Yarn or Bun text file.",
      );
    }
  }
  const entries = new Map<string, Entry>();
  let seen = 0;
  function count() {
    if (++seen > maxEntries)
      throw new Error("Choose a smaller file with up to 5,000 dependency entries.");
  }
  function add(item: Entry, direct = false) {
    const key = JSON.stringify([item.name, item.spec, item.source]);
    if (direct) item.direct = true;
    if (!entries.has(key) || direct) entries.set(key, item);
  }
  if (format) {
    additionalEntries(format, source, (name, version, external, direct) => {
      count();
      add(dependency(name, external ? "link" : version, external), direct);
    });
  } else if (isPnpm) {
    pnpmEntries(source, includeDev, count, (name, version, external, direct) =>
      add(dependency(name, version, external), direct),
    );
  } else if (input.lockfileVersion === 2 || input.lockfileVersion === 3) {
    const packages = record(input.packages);
    const root = record(packages[""] ?? {});
    const declared = new Set([
      ...Object.keys(record(root.dependencies ?? {})),
      ...Object.keys(record(root.optionalDependencies ?? {})),
    ]);
    for (const [path, raw] of Object.entries(packages)) {
      count();
      const pkg = record(raw);
      if (!path || (!includeDev && pkg.dev === true)) continue;
      const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(path);
      const name = match?.[1];
      if (name) add(locked(name, pkg), path === `node_modules/${name}` && declared.has(name));
    }
  } else if (input.lockfileVersion === 1) {
    const stack = [record(input.dependencies)];
    while (stack.length) {
      for (const [name, raw] of Object.entries(stack.pop() ?? {})) {
        count();
        const pkg = record(raw);
        if (includeDev || pkg.dev !== true) add(locked(name, pkg));
        if (pkg.dependencies !== undefined) stack.push(record(pkg.dependencies));
      }
    }
  } else if (input.lockfileVersion === undefined) {
    for (const field of [
      "dependencies",
      "optionalDependencies",
      ...(includeDev ? ["devDependencies"] : []),
    ]) {
      if (input[field] === undefined) continue;
      for (const [name, spec] of Object.entries(record(input[field]))) {
        count();
        const item = dependency(name, spec, false);
        if (item.source === "unresolved") item.manifestRange = true;
        add(item, field !== "devDependencies");
      }
    }
  } else {
    throw new Error("Use npm lockfile version 1, 2 or 3.");
  }
  if (!entries.size)
    throw new Error("No dependencies found. Check the file or include dev dependencies.");
  return [...entries.values()];
}

export function matchDependencies<T extends { name: string; version: string; via?: unknown }>(
  entries: Entry[],
  catalog: T[],
) {
  const byName = new Map<string, Map<string, T>>();
  for (const item of catalog) {
    const versions = byName.get(item.name) ?? new Map<string, T>();
    if (!item.via || !versions.has(item.version)) versions.set(item.version, item);
    byName.set(item.name, versions);
  }
  return entries.map((entry) => {
    const known = entry.source === "external" ? undefined : byName.get(entry.name);
    const report = entry.source === "npm" ? known?.get(entry.spec) : undefined;
    // Never infer an installed version. Only manifest ranges get a separate reference.
    const range =
      entry.manifestRange && known && entry.spec.split("||").every((part) => part.trim())
        ? maxSatisfying([...known.keys()], entry.spec)
        : null;
    const reference = range ? known?.get(range) : undefined;
    return {
      ...entry,
      reference,
      report,
      alternatives:
        !report && !reference && known
          ? [...known.values()].filter((item) => !item.via).slice(0, 3)
          : [],
    };
  });
}
