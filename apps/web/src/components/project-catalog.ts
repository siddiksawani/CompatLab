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
  const reports = catalog.reports.map((row) => ({
    name: row.name,
    version: row.version,
    id: row.id,
    current: !row.earlier,
    outcome: outcomes.get(row.outcome) ?? "inconclusive",
    complete: !row.partial,
    observedAt: row.observed,
    profiles: profiles(row.runtimes, row.results),
  }));
  return [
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
}
