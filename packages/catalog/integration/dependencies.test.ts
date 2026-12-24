import { randomUUID } from "node:crypto";
import {
  DEPENDENCY_LOADING_REVISION,
  type JobAssignment,
  type JobResult,
  PREPARATION_PROFILE_REVISION,
} from "@compatlab/contracts";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  admitScan,
  aggregatePendingReports,
  blockSubject,
  claimJob,
  discoverProjectCatalog,
  invalidateReport,
  migrateCatalog,
  projectSelectionRevision,
  readReport,
  readyWorker,
  reconcileCatalog,
  registerWorker,
  scanProgress,
  schema,
  submitJobResult,
} from "../src/index.js";
import {
  confirmation,
  dependencyEvidence,
  integrityOf,
  prepared,
  runEvidence,
} from "./execution-fixtures.js";
import { actor, admitted, artifact, database, image, options, seedMatrix } from "./fixtures.js";

let catalog: Awaited<ReturnType<typeof database>>;
let matrixId: string;
beforeAll(async () => {
  catalog = await database();
  await migrateCatalog(catalog.pool);
});
afterAll(async () => catalog?.dispose());
beforeEach(async () => {
  await catalog.pool.query(
    "TRUNCATE audit_events,blocks,reports,jobs,runs,scans,matrix_members,matrices,runtime_images,preparations,workers,package_versions,packages CASCADE",
  );
  matrixId = (await seedMatrix(catalog.db)).matrixId;
});

const dependencies = [
  { name: "@scope/first", version: "2.0.0" },
  { name: "esm-only", version: "3.0.0", exports: { ".": { import: "./index.mjs" } } },
  { name: "flaky", version: "4.0.0" },
];
async function createWorker(capable = true) {
  const { token } = await registerWorker(
    catalog.db,
    {
      platform: "linux_amd64_glibc",
      preparationProfiles: [PREPARATION_PROFILE_REVISION],
      imageDigests: [0, 1, 2, 3].map((index) => image(index).imageId),
      harnessRevision: "load_v3",
      planRevision: "explicit_exports_v1",
      policyRevision: "runtime_limits_v2",
      ...(capable ? { dependencyRevision: DEPENDENCY_LOADING_REVISION } : {}),
    },
    3,
    actor,
  );
  const sessionId = randomUUID();
  await readyWorker(catalog.db, token, { sessionId, snapshotIds: [] });
  return {
    claim: () => claimJob(catalog.db, token, { sessionId }),
    submit: ({ jobId, attemptToken }: JobAssignment, result: JobResult) =>
      submitJobResult(catalog.db, token, { sessionId, jobId, attemptToken, result }),
  };
}
type Worker = Awaited<ReturnType<typeof createWorker>>;
async function start(worker: Worker, name = "parent-fixture", installed = dependencies) {
  const source = artifact(name);
  const scan = admitted(await admitScan(catalog.db, source, options(matrixId)));
  const job = await worker.claim();
  if (job?.kind !== "preparation") throw new Error("Expected preparation.");
  await worker.submit(job, prepared(job, job.dependencies ? installed : undefined));
  return { source, scan, job };
}
async function drain(worker: Worker, failures: string[] = [], infrastructure = false) {
  const kinds: string[] = [];
  for (;;) {
    const job = await worker.claim();
    if (!job) return kinds;
    kinds.push(job.kind);
    if (job.kind === "run") {
      expect(job.plan).not.toHaveProperty("dependencies");
      await worker.submit(job, { kind: "run", evidence: runEvidence(job) });
    } else if (infrastructure) {
      await worker.submit(job, {
        kind: "failure",
        origin: "infrastructure",
        classification: "runner_unavailable",
        message: "Authored outage.",
      });
      await catalog.pool.query("UPDATE jobs SET available_at=now()");
    } else
      await worker.submit(job, {
        kind: "dependencies",
        evidence: dependencyEvidence(job, failures),
      });
  }
}
async function report(scanId: string) {
  await reconcileCatalog(catalog.db);
  expect(await aggregatePendingReports(catalog.db)).toEqual({ completed: 1, failed: 0 });
  const id = (await scanProgress(catalog.db, scanId))?.reportId;
  const envelope = id ? await readReport(catalog.db, id) : null;
  if (!envelope) throw new Error("Expected a report.");
  return envelope.report;
}
async function complete(worker: Worker, name: string, installed = dependencies) {
  const { scan } = await start(worker, name, installed);
  await drain(worker);
  return report(scan.scanId);
}

describe("installed dependency results", () => {
  it("runs them after the package and keeps them out of its outcome", async () => {
    const worker = await createWorker();
    const { scan, job } = await start(worker);
    expect(job.dependencies).toBe(true);
    const kinds = await drain(worker, ["flaky"]);
    expect(kinds).toEqual([...Array(16).fill("run"), ...Array(8).fill("dependencies")]);
    const result = await report(scan.scanId);
    expect(result).toMatchObject({ outcome: "pass", coverageComplete: true });
    expect(result.cells).toHaveLength(16);
    expect(
      result.dependencies?.map(({ results, ...identity }) => ({
        ...identity,
        outcomes: results.map(({ mode, outcome }) => `${mode}:${outcome}`),
      })),
    ).toEqual([
      {
        name: "@scope/first",
        version: "2.0.0",
        integrity: integrityOf("@scope/first"),
        outcomes: Array(4).fill(["esm:pass", "commonjs:pass"]).flat(),
      },
      {
        name: "esm-only",
        version: "3.0.0",
        integrity: integrityOf("esm-only"),
        outcomes: Array(4).fill("esm:pass"),
      },
      {
        name: "flaky",
        version: "4.0.0",
        integrity: integrityOf("flaky"),
        outcomes: Array(4).fill(["esm:fail", "commonjs:fail"]).flat(),
      },
    ]);
  });

  it("leaves scans by older workers unchanged", async () => {
    const worker = await createWorker(false);
    const { scan, job } = await start(worker);
    expect(job).not.toHaveProperty("dependencies");
    expect(await drain(worker)).toEqual(Array(16).fill("run"));
    expect(await report(scan.scanId)).not.toHaveProperty("dependencies");
  });

  it("publishes the package result when dependency jobs fail or run out of time", async () => {
    const worker = await createWorker();
    const outage = await start(worker, "outage-fixture");
    await drain(worker, [], true);
    const failed = await report(outage.scan.scanId);
    expect(failed).toMatchObject({ outcome: "pass", coverageComplete: true });
    expect(failed).not.toHaveProperty("dependencies");

    const { scan } = await start(worker, "deadline-fixture");
    for (let run = 0; run < 16; run++) {
      const job = await worker.claim();
      if (job?.kind !== "run") throw new Error("Expected the package's own runs first.");
      await worker.submit(job, { kind: "run", evidence: runEvidence(job) });
    }
    const leased = await worker.claim();
    if (leased?.kind !== "dependencies") throw new Error("Expected a dependency job.");
    await catalog.pool.query(
      "UPDATE scans SET started_at=now()-interval '20 minutes',deadline_at=now()-interval '1 second' WHERE id=$1",
      [scan.scanId],
    );
    expect(await report(scan.scanId)).toMatchObject({ outcome: "pass", coverageComplete: true });
    await expect(
      worker.submit(leased, { kind: "dependencies", evidence: dependencyEvidence(leased) }),
    ).rejects.toMatchObject({ code: "stale_attempt" });
  });

  it("still stops a scan whose own runs are unfinished at the deadline", async () => {
    const worker = await createWorker();
    const { scan } = await start(worker);
    await catalog.pool.query(
      "UPDATE scans SET started_at=now()-interval '20 minutes',deadline_at=now()-interval '1 second'",
    );
    await reconcileCatalog(catalog.db);
    expect((await scanProgress(catalog.db, scan.scanId))?.state).toBe("inconclusive");
  });

  it("rejects manifests and evidence that differ from the lock and plan", async () => {
    const worker = await createWorker();
    admitted(await admitScan(catalog.db, artifact(), options(matrixId)));
    const job = await worker.claim();
    if (job?.kind !== "preparation") throw new Error("Expected preparation.");
    const valid = prepared(job, dependencies);
    const [first] = dependencies;
    if (!first) throw new Error("Fixture dependency missing.");
    for (const manifests of [
      [{ ...first, version: "9.9.9" }],
      [{ name: "not-installed", version: "1.0.0" }],
      [first, first],
      [{ name: job.artifact.name, version: job.artifact.version }],
    ])
      await expect(worker.submit(job, { ...valid, dependencies: manifests })).rejects.toMatchObject(
        { code: "invalid_result" },
      );
    await worker.submit(job, valid);
    let run = await worker.claim();
    while (run?.kind === "run") {
      await worker.submit(run, { kind: "run", evidence: runEvidence(run) });
      run = await worker.claim();
    }
    if (run?.kind !== "dependencies") throw new Error("Expected a dependency job.");
    const evidence = dependencyEvidence(run);
    const [passed] = evidence.entries;
    for (const result of [
      { kind: "run" as const, evidence },
      { kind: "dependencies" as const, evidence: { ...evidence, group: "root" as const } },
      {
        kind: "dependencies" as const,
        evidence: { ...evidence, entries: evidence.entries.slice(1) },
      },
      {
        kind: "dependencies" as const,
        evidence: { ...evidence, confirmations: [confirmation(evidence, 0, "fail")] },
      },
    ])
      await expect(worker.submit(run, result)).rejects.toMatchObject({ code: "invalid_result" });
    expect(passed).toBe("@scope/first");
    await worker.submit(run, { kind: "dependencies", evidence });
  });

  it("does not run dependencies that are blocked", async () => {
    await blockSubject(catalog.db, "package", "flaky", actor);
    const worker = await createWorker();
    const result = await complete(worker, "parent-fixture");
    expect(result.dependencies?.map(({ name }) => name)).toEqual(["@scope/first", "esm-only"]);
  });
});

describe("project catalog", () => {
  const names = async () => {
    const project = await discoverProjectCatalog(catalog.db, matrixId);
    return new Map(project.dependencies.map(({ name, reportId }) => [name, reportId]));
  };
  it("lists each dependency once, from the latest listed report", async () => {
    const worker = await createWorker();
    const older = await complete(worker, "older-fixture");
    const newer = await complete(worker, "newer-fixture", dependencies.slice(0, 1));
    expect(await names()).toEqual(
      new Map([
        ["@scope/first", newer.id],
        ["esm-only", older.id],
        ["flaky", older.id],
      ]),
    );
    const before = await projectSelectionRevision(catalog.db, matrixId);
    expect(await projectSelectionRevision(catalog.db, matrixId)).toBe(before);
    await invalidateReport(catalog.db, newer.id, actor);
    expect(await projectSelectionRevision(catalog.db, matrixId)).not.toBe(before);
    expect((await names()).get("@scope/first")).toBe(older.id);
  });

  it("prefers direct reports and hides blocked or mismatched versions", async () => {
    const worker = await createWorker();
    await complete(worker, "parent-fixture", [
      ...dependencies,
      { name: "direct-fixture", version: "1.0.0" },
      { name: "changed-fixture", version: "1.0.0" },
    ]);
    expect((await names()).size).toBe(5);
    const previous = await projectSelectionRevision(catalog.db, matrixId);
    await complete(worker, "direct-fixture", []);
    const direct = await projectSelectionRevision(catalog.db, matrixId);
    expect(direct).not.toBe(previous);
    const [pkg] = await catalog.db
      .insert(schema.packages)
      .values({ name: "changed-fixture" })
      .returning();
    if (!pkg) throw new Error("Fixture package missing.");
    await catalog.db.insert(schema.packageVersions).values({
      packageId: pkg.id,
      version: "1.0.0",
      integrity: integrityOf("another artifact"),
      tarballUrl: "https://registry.npmjs.org/changed-fixture/-/changed-fixture-1.0.0.tgz",
      manifest: {},
    });
    const mismatch = await projectSelectionRevision(catalog.db, matrixId);
    expect(mismatch).not.toBe(direct);
    await blockSubject(catalog.db, "package", "flaky", actor);
    expect(await projectSelectionRevision(catalog.db, matrixId)).not.toBe(mismatch);
    expect(new Set((await names()).keys())).toEqual(new Set(["@scope/first", "esm-only"]));
  });

  it("omits loads without a verdict and reports when a limit is reached", async () => {
    const worker = await createWorker();
    const { id } = await complete(worker, "parent-fixture");
    const partial = await discoverProjectCatalog(catalog.db, matrixId, { dependencyLimit: 2 });
    expect(partial.limited).toBe(true);
    expect(partial.dependencies).toHaveLength(2);
    await catalog.pool.query("ALTER TABLE reports DISABLE TRIGGER USER");
    await catalog.db
      .update(schema.reports)
      .set({
        payload: {
          ...(await catalog.db.select().from(schema.reports).where(eq(schema.reports.id, id)))[0]
            ?.payload,
          dependencies: [
            {
              name: "unknown",
              version: "1.0.0",
              integrity: integrityOf("unknown"),
              results: [
                {
                  profileId: "node_24_21_0",
                  mode: "esm",
                  outcome: "inconclusive",
                  failure: null,
                },
              ],
            },
          ],
        },
      })
      .where(eq(schema.reports.id, id));
    await catalog.pool.query("ALTER TABLE reports ENABLE TRIGGER USER");
    expect(await discoverProjectCatalog(catalog.db, matrixId)).toMatchObject({
      limited: false,
      dependencies: [],
    });
  });
});
