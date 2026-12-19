import type { CompatibilityOutcome } from "@compatlab/contracts";
import { projectSummaries } from "./discovery";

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
  const { entries, limited } = await projectSummaries();
  for (const { report, matchesCurrentMatrix } of entries) {
    const roots = report.cells;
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
            ? (roots.find((cell) => cell.profileId === profileId && cell.mode === mode)?.outcome ??
              null)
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
  return { reports, limited };
}
