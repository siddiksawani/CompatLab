import { encodeOutcomes, type ProjectCatalog } from "../components/project-catalog";
import { projectSummaries } from "./discovery";

let cached: { revision: string; catalog: ProjectCatalog } | undefined;
let active: ReturnType<typeof loadCatalog> | undefined;

export function projectCatalog() {
  active ??= loadCatalog().finally(() => {
    active = undefined;
  });
  return active;
}

async function loadCatalog(): Promise<ProjectCatalog> {
  const selected = await projectSummaries(cached?.revision);
  if (!selected) {
    if (!cached) throw new Error("Missing catalog revision.");
    return cached.catalog;
  }
  const { entries, dependencies, limited } = selected.data;
  const runtimes = new Map<string, number>();
  const catalog: ProjectCatalog = { runtimes: [], reports: [], dependencies: [], limited };
  const positions = new Map<string, number>();
  for (const { report, matchesCurrentMatrix } of entries) {
    const labels = report.matrix.images.map(({ profileId, kind, version }) => ({
      profileId,
      runtime: `${{ node: "Node.js", bun: "Bun", deno: "Deno" }[kind]} ${version}`,
    }));
    const key = JSON.stringify(labels);
    let index = runtimes.get(key);
    if (index === undefined) {
      index = catalog.runtimes.push(labels) - 1;
      runtimes.set(key, index);
    }
    const observed = report.observedAt && report.preparation.outcome === "pass";
    const position = catalog.reports.length;
    positions.set(report.id, position);
    if (observed) {
      for (const cell of report.cells) {
        if (cell.outcome !== "inconclusive" || !cell.optionalPeer) continue;
        const profile = labels.findIndex((label) => label.profileId === cell.profileId);
        if (profile < 0) continue;
        const slot = profile * 2 + (cell.mode === "esm" ? 0 : 1);
        catalog.peers ??= [];
        catalog.peers.push([position, slot, cell.optionalPeer.name, cell.optionalPeer.range]);
      }
    }
    catalog.reports.push({
      ...report.artifact,
      id: report.id,
      runtimes: index,
      ...(matchesCurrentMatrix ? {} : { earlier: true }),
      ...(report.coverageComplete ? {} : { partial: true }),
      outcome: encodeOutcomes([report.outcome]),
      observed: report.observedAt?.slice(0, 10) ?? null,
      results: results(labels, observed ? report.cells : []),
    });
  }
  for (const { name, version, reportId, results: loads } of dependencies) {
    const position = positions.get(reportId);
    const parent = position === undefined ? undefined : catalog.reports[position];
    if (position === undefined || !parent) continue;
    catalog.dependencies.push([
      name,
      version,
      position,
      results(catalog.runtimes[parent.runtimes] ?? [], loads),
    ]);
  }
  cached = { revision: selected.revision, catalog };
  return catalog;
}

function results(
  runtimes: ProjectCatalog["runtimes"][number],
  cells: {
    profileId: string;
    mode: string;
    outcome: Parameters<typeof encodeOutcomes>[0][number];
  }[],
) {
  return encodeOutcomes(
    runtimes.flatMap(({ profileId }) =>
      ["esm", "commonjs"].map(
        (mode) =>
          cells.find((cell) => cell.profileId === profileId && cell.mode === mode)?.outcome ?? null,
      ),
    ),
  );
}
