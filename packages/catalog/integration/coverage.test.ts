import { RegistryClient } from "@compatlab/engine";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  addCoverageTargets,
  admitScan,
  advanceCoverage,
  applyRetention,
  blockSubject,
  coverageStatus,
  lookupDemand,
  migrateCatalog,
  prioritizeCoverage,
  setAdmissionPaused,
  setCoveragePaused,
  setWorkerGuard,
  skipCoverageTarget,
  watchedPackages,
  watchReleases,
} from "../src/index.js";
import { lookupRecorder } from "../src/public/measurement.js";
import { actor, artifact, database, options, seedMatrix } from "./fixtures.js";

let catalog: Awaited<ReturnType<typeof database>>;
let matrixId: string;
let registry: RegistryClient;
beforeAll(async () => {
  catalog = await database();
  await migrateCatalog(catalog.pool);
});
afterAll(async () => catalog?.dispose());
beforeEach(async () => {
  await catalog.pool.query(
    "TRUNCATE lookup_demand,coverage_targets,audit_events,blocks,reports,jobs,runs,scans,matrix_members,matrices,runtime_images,preparations,workers,package_versions,packages CASCADE",
  );
  await catalog.pool.query(
    "UPDATE service_controls SET coverage_paused=true,admission_paused=false,worker_guard_enabled=false,deployment_release=NULL",
  );
  matrixId = (await seedMatrix(catalog.db)).matrixId;
  registry = new RegistryClient({
    fetch: async (input) => {
      const name = decodeURIComponent(new URL(String(input)).pathname)
        .split("/")
        .slice(1, -1)
        .join("/");
      const source = artifact(name);
      return Response.json({
        ...source.manifest,
        dist: { integrity: source.integrity, tarball: source.tarballUrl },
      });
    },
  });
});
const targets = [
  { name: "@scope/fixture", version: "1.0.0" },
  { name: "second-fixture", version: "1.0.0" },
];
async function countScans() {
  return (await catalog.pool.query("SELECT count(*)::int AS count FROM scans")).rows[0].count;
}
async function due() {
  await catalog.pool.query("UPDATE coverage_targets SET next_attempt_at=now()-interval '1 second'");
}

it("keeps imports paused and deduplicates targets without executing them", async () => {
  expect(await addCoverageTargets(catalog.db, matrixId, targets, actor)).toEqual({ added: 2 });
  expect(await addCoverageTargets(catalog.db, matrixId, targets, actor)).toEqual({ added: 0 });
  await advanceCoverage(catalog.db, registry);
  expect(await countScans()).toBe(0);
  expect(await coverageStatus(catalog.db)).toMatchObject({
    paused: true,
    totals: [{ state: "pending", count: 2 }],
  });
  await expect(
    addCoverageTargets(catalog.db, matrixId, [{ name: "express", version: "latest" }], actor),
  ).rejects.toThrow();
  await expect(
    addCoverageTargets(
      catalog.db,
      matrixId,
      Array.from({ length: 51 }, () => targets[0]),
      actor,
    ),
  ).rejects.toThrow();
});

it("enforces the durable queue cap without breaking idempotent imports and can retire pending work", async () => {
  for (let batch = 0; batch < 4; batch++) {
    await addCoverageTargets(
      catalog.db,
      matrixId,
      Array.from({ length: 50 }, (_, i) => ({ name: `fixture-${batch}-${i}`, version: "1.0.0" })),
      actor,
    );
  }
  expect(
    await addCoverageTargets(
      catalog.db,
      matrixId,
      [{ name: "fixture-0-0", version: "1.0.0" }],
      actor,
    ),
  ).toEqual({ added: 0 });
  await expect(addCoverageTargets(catalog.db, matrixId, targets, actor)).rejects.toThrow(
    "limited to 200",
  );
  const pending = (await catalog.pool.query("SELECT id FROM coverage_targets ORDER BY id LIMIT 1"))
    .rows[0].id;
  await skipCoverageTarget(catalog.db, pending, actor);
  await expect(skipCoverageTarget(catalog.db, pending, actor)).rejects.toThrow("Only pending");
  expect(await addCoverageTargets(catalog.db, matrixId, [targets[0]], actor)).toEqual({ added: 1 });
  expect(
    (
      await catalog.pool.query(
        "SELECT count(*)::int AS count FROM coverage_targets WHERE state='pending'",
      )
    ).rows[0].count,
  ).toBe(200);
});

it("submits at most one scan across concurrent ticks and tracks terminal states after restart", async () => {
  await addCoverageTargets(catalog.db, matrixId, targets, actor);
  await setCoveragePaused(catalog.db, false, actor);
  await Promise.all(Array.from({ length: 5 }, () => advanceCoverage(catalog.db, registry)));
  expect(await countScans()).toBe(1);
  expect((await catalog.pool.query("SELECT source FROM scans")).rows[0].source).toBe("coverage");
  await advanceCoverage(catalog.db, registry);
  expect(await countScans()).toBe(1);
  await catalog.pool.query("UPDATE scans SET state='inconclusive',finished_at=now()");
  await catalog.pool.query("UPDATE jobs SET state='finished'");
  await due();
  await advanceCoverage(catalog.db, registry);
  expect(await countScans()).toBe(2);
  expect(await coverageStatus(catalog.db)).toMatchObject({
    totals: [
      { state: "completed", count: 1 },
      { state: "submitted", count: 1 },
    ],
  });
});

it.each(["pause", "deployment", "outage", "foreground"])(
  "does not resolve or admit new coverage during %s",
  async (gate) => {
    await addCoverageTargets(catalog.db, matrixId, targets, actor);
    await setCoveragePaused(catalog.db, false, actor);
    if (gate === "pause") await setAdmissionPaused(catalog.db, true, actor);
    if (gate === "deployment")
      await catalog.pool.query("UPDATE service_controls SET deployment_release=$1", [
        "a".repeat(40),
      ]);
    if (gate === "outage") await setWorkerGuard(catalog.db, true, actor);
    if (gate === "foreground") await admitScan(catalog.db, artifact(), options(matrixId));
    const before = await countScans();
    const resolve = vi.spyOn(registry, "resolve");
    await advanceCoverage(catalog.db, registry);
    expect(resolve).not.toHaveBeenCalled();
    expect(await countScans()).toBe(before);
  },
);

it("rechecks foreground capacity after registry I/O and preserves package blocks", async () => {
  await addCoverageTargets(catalog.db, matrixId, [targets[0]], actor);
  await setCoveragePaused(catalog.db, false, actor);
  vi.spyOn(registry, "resolve").mockImplementationOnce(async (name) => {
    await admitScan(catalog.db, artifact("foreground"), options(matrixId));
    return artifact(name);
  });
  await advanceCoverage(catalog.db, registry);
  expect(await countScans()).toBe(1);
  expect((await catalog.pool.query("SELECT source FROM scans")).rows[0].source).toBe("public");
  await catalog.pool.query("UPDATE scans SET state='cancelled'");
  await catalog.pool.query("UPDATE jobs SET state='finished'");
  await blockSubject(catalog.db, "package", "@scope/fixture", actor);
  await due();
  await advanceCoverage(catalog.db, registry);
  expect(await countScans()).toBe(1);
  expect(await coverageStatus(catalog.db)).toMatchObject({
    totals: [{ state: "blocked", count: 1 }],
  });
});

it("bounds registry retries and records failures without creating scans", async () => {
  await addCoverageTargets(catalog.db, matrixId, [targets[0]], actor);
  await setCoveragePaused(catalog.db, false, actor);
  const resolve = vi
    .spyOn(registry, "resolve")
    .mockRejectedValue(new Error("private registry details"));
  for (let attempt = 0; attempt < 5; attempt++) {
    await due();
    await advanceCoverage(catalog.db, registry);
  }
  expect(resolve).toHaveBeenCalledTimes(3);
  expect(await countScans()).toBe(0);
  expect(await coverageStatus(catalog.db)).toMatchObject({
    targets: [{ state: "failed", attempts: 3, reason: "registry_metadata_unavailable" }],
  });
});

it("uses the shared admission hourly quota for curated work", async () => {
  await addCoverageTargets(catalog.db, matrixId, [targets[0]], actor);
  await setCoveragePaused(catalog.db, false, actor);
  await advanceCoverage(catalog.db, registry);
  const requesterKey = (await catalog.pool.query("SELECT requester_key FROM scans")).rows[0]
    .requester_key;
  await catalog.pool.query("UPDATE scans SET state='cancelled'");
  await catalog.pool.query("UPDATE jobs SET state='finished'");
  for (let i = 0; i < 9; i++) {
    expect(
      await admitScan(catalog.db, artifact(`quota-${i}`), { ...options(matrixId), requesterKey }),
    ).toMatchObject({ kind: "admitted" });
    await catalog.pool.query("UPDATE scans SET state='cancelled'");
    await catalog.pool.query("UPDATE jobs SET state='finished'");
  }
  await addCoverageTargets(catalog.db, matrixId, [targets[1]], actor);
  await advanceCoverage(catalog.db, registry);
  expect(await countScans()).toBe(10);
  expect(
    (await catalog.pool.query("SELECT last_reason FROM coverage_targets WHERE state='pending'"))
      .rows[0].last_reason,
  ).toBe("requester_rate");
});

it("deduplicates lookup windows across processes and retains no requester data", async () => {
  const pkg = { name: "express", version: "5.2.1", availableReport: null };
  const record = lookupRecorder(catalog.db);
  await record(pkg);
  await Promise.all(Array.from({ length: 10 }, () => lookupRecorder(catalog.db)(pkg)));
  await record(pkg);
  expect(await lookupDemand(catalog.db)).toMatchObject({
    uniqueUsers: null,
    packages: [{ name: "express", version: "5.2.1", availability: "missing", lookupWindows: 1 }],
  });
  expect(await countScans()).toBe(0);
  await catalog.pool.query("UPDATE lookup_demand SET last_bucket=last_bucket-1");
  await lookupRecorder(catalog.db)(pkg);
  expect(await lookupDemand(catalog.db)).toMatchObject({ packages: [{ lookupWindows: 2 }] });
  const columns = (
    await catalog.pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='lookup_demand' ORDER BY ordinal_position",
    )
  ).rows.map((row) => row.column_name);
  expect(columns).toEqual([
    "day",
    "package_name",
    "version",
    "availability",
    "windows",
    "last_bucket",
  ]);
});

it("caps daily cardinality, expires old aggregates and fails open on measurement errors", async () => {
  await catalog.pool.query(
    "INSERT INTO lookup_demand(day,package_name,version,availability,last_bucket) SELECT (now() AT TIME ZONE 'UTC')::date,'fixture-'||i,'1.0.0','missing',0 FROM generate_series(1,1000) i",
  );
  const pkg = { name: "extra-package", version: "1.0.0", availableReport: null };
  await lookupRecorder(catalog.db)(pkg);
  expect(
    (await catalog.pool.query("SELECT count(*)::int AS count FROM lookup_demand")).rows[0].count,
  ).toBe(1000);
  await catalog.pool.query("UPDATE lookup_demand SET day=day-30");
  await applyRetention(catalog.db, actor);
  expect((await lookupDemand(catalog.db)).packages).toEqual([]);
  expect(
    (await catalog.pool.query("SELECT count(*)::int AS count FROM lookup_demand")).rows[0].count,
  ).toBe(0);
  await catalog.pool.query("ALTER TABLE lookup_demand RENAME TO lookup_demand_unavailable");
  try {
    await expect(lookupRecorder(catalog.db)(pkg)).resolves.toBeUndefined();
  } finally {
    await catalog.pool.query("ALTER TABLE lookup_demand_unavailable RENAME TO lookup_demand");
  }
});

it("watches only reviewed npm names, deduplicates and follows exact tag changes", async () => {
  let latest = "1.0.0";
  const versions = vi.fn(async (name: string) => {
    if (name === "sharp") throw new Error("timeout");
    if (name === "axios") return { versions: ["1.0.0"], tags: { latest: "2.0.0" } };
    const version = name === "express" ? latest : "1.0.0";
    return { versions: [version], tags: { latest: version } };
  });
  const run = () => watchReleases(catalog.db, matrixId, { versions });
  expect((await run()).paused).toBe(true);
  expect(versions).not.toHaveBeenCalled();
  await setCoveragePaused(catalog.db, false, actor);
  expect(await run()).toEqual({
    paused: false,
    checked: watchedPackages.length,
    added: watchedPackages.length - 2,
    failed: ["sharp", "axios"],
  });
  expect(versions.mock.calls.map((call) => call[0])).toEqual(watchedPackages);
  expect((await run()).added).toBe(0);
  latest = "1.1.0";
  expect((await run()).added).toBe(1);
  expect(await countScans()).toBe(0);
  await setWorkerGuard(catalog.db, true, actor);
  expect((await run()).paused).toBe(true);
});
it("rechecks operator pause after monitoring metadata without holding the catalog lock", async () => {
  await setCoveragePaused(catalog.db, false, actor);
  const versions = async (name: string) => {
    if (name === "sharp") await setCoveragePaused(catalog.db, true, actor);
    return { versions: ["1.0.0"], tags: { latest: "1.0.0" } };
  };
  expect(await watchReleases(catalog.db, matrixId, { versions })).toMatchObject({
    paused: true,
    added: 0,
  });
  expect((await coverageStatus(catalog.db)).targets).toHaveLength(0);
});

it("admits a single daily ranked batch without replacing queued or blocked work", async () => {
  const read = vi.fn(async (_name: string) => {
    if (read.mock.calls.length === 1) throw new Error("counts unavailable");
    return new Map([["4.2.11", 100000000]]);
  });
  const run = () => prioritizeCoverage(catalog.db, matrixId, read, async () => {});
  expect((await run()).added).toBe(0);
  expect(read).not.toHaveBeenCalled();
  await setCoveragePaused(catalog.db, false, actor);
  await blockSubject(catalog.db, "package", "graceful-fs", actor);
  await addCoverageTargets(
    catalog.db,
    matrixId,
    [{ name: "dunder-proto", version: "1.0.1" }],
    actor,
  );
  const results = await Promise.all([run(), run()]);
  expect(results.map((r) => r.added).sort()).toEqual([0, 23]);
  const selected = results.flatMap((r) => r.selected);
  expect(new Set(selected.map((r) => r.name)).size).toBe(23);
  expect(selected.some((r) => ["graceful-fs", "dunder-proto"].includes(r.name))).toBe(false);
  expect(results.flatMap((r) => r.failed)).toEqual([read.mock.calls[0]?.[0]]);
  expect(read).not.toHaveBeenCalledWith("graceful-fs");
  expect(read).not.toHaveBeenCalledWith("dunder-proto");
  expect((await coverageStatus(catalog.db)).targets).toHaveLength(24);
  expect(await countScans()).toBe(0);
  read.mockClear();
  expect((await run()).added).toBe(0);
  expect(read).not.toHaveBeenCalled();
});

it("reduces the ranked batch to fit the outstanding queue even if work arrives during ranking", async () => {
  await setCoveragePaused(catalog.db, false, actor);
  const existing = Array.from({ length: 22 }, (_, i) => ({
    name: `reviewed-${i}`,
    version: "1.0.0",
  }));
  let first = true;
  const result = await prioritizeCoverage(
    catalog.db,
    matrixId,
    async () => {
      if (!first) return new Map();
      first = false;
      await addCoverageTargets(catalog.db, matrixId, existing, actor);
      return new Map();
    },
    async () => {},
  );
  expect(result.added).toBe(2);
  expect((await coverageStatus(catalog.db)).targets).toHaveLength(24);
  expect(await countScans()).toBe(0);
});

it("does not fetch demand when pending and submitted targets fill the ranking budget", async () => {
  await setCoveragePaused(catalog.db, false, actor);
  const existing = Array.from({ length: 24 }, (_, i) => ({
    name: `reviewed-${i}`,
    version: "1.0.0",
  }));
  await addCoverageTargets(catalog.db, matrixId, existing, actor);
  await advanceCoverage(catalog.db, registry);
  expect((await coverageStatus(catalog.db)).totals).toContainEqual({
    state: "submitted",
    count: 1,
  });
  const read = vi.fn(async () => new Map<string, number>());
  expect((await prioritizeCoverage(catalog.db, matrixId, read, async () => {})).added).toBe(0);
  expect(read).not.toHaveBeenCalled();
});

it("drops names blocked during demand reads before enqueueing", async () => {
  await setCoveragePaused(catalog.db, false, actor);
  const requested = new Set<string>();
  const result = await prioritizeCoverage(
    catalog.db,
    matrixId,
    async (name) => {
      requested.add(name);
      await blockSubject(catalog.db, "package", name, actor);
      return new Map();
    },
    async () => {},
  );
  expect(requested.size).toBe(72);
  expect(result.added).toBe(0);
  expect((await coverageStatus(catalog.db)).targets).toHaveLength(0);
});

it("respects new operator pauses during download reads", async () => {
  await setCoveragePaused(catalog.db, false, actor);
  let first = true;
  const result = await prioritizeCoverage(
    catalog.db,
    matrixId,
    async () => {
      if (!first) return new Map();
      first = false;
      await setCoveragePaused(catalog.db, true, actor);
      return new Map();
    },
    async () => {},
  );
  expect(result.added).toBe(0);
  expect((await coverageStatus(catalog.db)).targets).toHaveLength(0);
});
