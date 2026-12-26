import type { CompatibilityOutcome } from "@compatlab/contracts";

export type ProjectReport = {
  name: string;
  version: string;
  id: string;
  current: boolean;
  outcome: CompatibilityOutcome;
  complete: boolean;
  observedAt: string | null;
  /** The tested package that installed this version, when it has no report of its own. */
  via?: string;
  peers?: { runtime: string; mode: "esm" | "commonjs"; name: string; range: string }[];
  profiles: {
    profileId: string;
    runtime: string;
    esm: CompatibilityOutcome | null;
    commonjs: CompatibilityOutcome | null;
  }[];
};

// The page embeds every row, so runtimes are listed once and outcomes take one character each.
const codes = {
  pass: "p",
  partial: "a",
  fail: "f",
  inconclusive: "i",
  unsupported: "u",
  not_applicable: "n",
  infrastructure_error: "e",
} as const satisfies Record<CompatibilityOutcome, string>;
const outcomes = new Map(
  Object.entries(codes).map(([outcome, code]) => [code as string, outcome as CompatibilityOutcome]),
);
type Runtime = Pick<ProjectReport["profiles"][number], "profileId" | "runtime">;
export type ProjectCatalog = {
  runtimes: Runtime[][];
  reports: {
    name: string;
    version: string;
    id: string;
    runtimes: number;
    earlier?: true | undefined;
    partial?: true | undefined;
    outcome: string;
    observed: string | null;
    results: string;
  }[];
  /** Name, version, index of the report that loaded it, and results. */
  dependencies: [string, string, number, string][];
  /** Report index, character offset in root results, missing peer and declared range. */
  peers?: [number, number, string, string][] | undefined;
  limited: boolean;
};

export function encodeOutcomes(values: (CompatibilityOutcome | null)[]) {
  return values.map((value) => (value ? codes[value] : "-")).join("");
}

export function decodeCatalog(catalog: ProjectCatalog): ProjectReport[] {
  const profiles = (runtimes: number, results: string) =>
    (catalog.runtimes[runtimes] ?? []).map((runtime, index) => ({
      ...runtime,
      esm: outcomes.get(results[index * 2] ?? "") ?? null,
      commonjs: outcomes.get(results[index * 2 + 1] ?? "") ?? null,
    }));
  const reports: ProjectReport[] = catalog.reports.map((row) => ({
    name: row.name,
    version: row.version,
    id: row.id,
    current: !row.earlier,
    outcome: outcomes.get(row.outcome) ?? "inconclusive",
    complete: !row.partial,
    observedAt: row.observed,
    profiles: profiles(row.runtimes, row.results),
  }));
  const all = [
    ...reports,
    ...catalog.dependencies.flatMap(([name, version, index, results]) => {
      const parent = reports[index];
      const row = catalog.reports[index];
      return parent && row
        ? [
            {
              ...parent,
              name,
              version,
              via: `${parent.name}@${parent.version}`,
              profiles: profiles(row.runtimes, results),
            },
          ]
        : [];
    }),
  ];
  // Attach only after copying parent rows. A dependency has its own independent observations.
  for (const [index, slot, name, range] of catalog.peers ?? []) {
    const report = reports[index];
    const profile = report?.profiles[Math.floor(slot / 2)];
    if (!report || !profile) continue;
    report.peers ??= [];
    report.peers.push({
      runtime: profile.runtime,
      mode: slot % 2 === 0 ? "esm" : "commonjs",
      name,
      range,
    });
  }
  return all;
}

export function peerNotes(
  report: ProjectReport,
  mode: "esm" | "commonjs",
  runtimes: string[],
  names: ReadonlySet<string>,
) {
  const failed = report.profiles.some((p) => runtimes.includes(p.runtime) && p[mode] === "fail");
  const groups = new Map<string, { name: string; range: string; labels: string[] }>();
  for (const peer of report.peers ?? []) {
    if (peer.mode !== mode || (!failed && !runtimes.includes(peer.runtime))) continue;
    const key = JSON.stringify([peer.name, peer.range]);
    const group = groups.get(key) ?? { name: peer.name, range: peer.range, labels: [] };
    group.labels.push(peer.runtime);
    groups.set(key, group);
  }
  return Array.from(groups.values(), ({ name, range, labels }) => {
    const listed = names.has(name)
      ? "Your file lists it. Check that this package can resolve it."
      : "If you use this entry, try the declared range in a disposable install.";
    const caveat = failed ? " The cause of the separate failed load is unconfirmed." : "";
    return `${labels.join(", ")} reported a missing optional peer during ${mode === "esm" ? "import" : "require"}: ${name} (${range}).${caveat} ${listed} Retest the load and the feature.`;
  });
}
