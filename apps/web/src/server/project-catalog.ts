import type { CompatibilityOutcome } from "@compatlab/contracts";
import { compatibilityDirectory } from "./discovery";

export type ProjectReport = {
  name: string;
  version: string;
  id: string;
  current: boolean;
  outcome: CompatibilityOutcome;
  complete: boolean;
  observedAt: string | null;
  profiles: {
    profileId: string;
    runtime: string;
    esm: CompatibilityOutcome | null;
    commonjs: CompatibilityOutcome | null;
  }[];
};

let active: ReturnType<typeof loadCatalog> | undefined;

export function projectCatalog() {
  active ??= loadCatalog().finally(() => {
    active = undefined;
  });
  return active;
}

async function loadCatalog() {
  const reports: ProjectReport[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const { entries, next } = await compatibilityDirectory(cursor);
    for (const { report, matchesCurrentMatrix } of entries) {
      const roots = report.cells.filter((cell) => cell.group === "root");
      reports.push({
        ...report.artifact,
        id: report.id,
        current: matchesCurrentMatrix,
        outcome: report.outcome,
        complete: report.coverageComplete,
        observedAt: report.observedAt,
        profiles: report.matrix.images.map(({ profileId, kind, version }) => {
          const get = (mode: "esm" | "commonjs") =>
            report.observedAt && report.preparation.outcome === "pass"
              ? (roots.find((cell) => cell.profileId === profileId && cell.mode === mode)
                  ?.outcome ?? null)
              : null;
          const label = { node: "Node.js", bun: "Bun", deno: "Deno" }[kind];
          return {
            profileId,
            runtime: `${label} ${version}`,
            esm: get("esm"),
            commonjs: get("commonjs"),
          };
        }),
      });
    }
    if (!next) return { reports, limited: false };
    cursor = next;
  }
  return { reports, limited: true };
}
