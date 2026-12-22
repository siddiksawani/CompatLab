import { createHash, randomUUID } from "node:crypto";
import {
  type JobAssignment,
  type JobResult,
  PREPARATION_INSTALLER_IMAGE,
  PREPARATION_PROFILE_REVISION,
  type ProbeGroupResult,
} from "@compatlab/contracts";
import { hash } from "./fixtures.js";

type Dependency = { name: string; version: string } & Record<string, unknown>;
export const integrityOf = (name: string) =>
  `sha512-${createHash("sha512").update(name).digest("base64")}`;
export function prepared(
  job: JobAssignment,
  dependencies?: Dependency[],
): Extract<JobResult, { kind: "preparation" }> {
  const artifact = job.artifact;
  const lock = JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { dependencies: { [artifact.name]: artifact.version } },
      [`node_modules/${artifact.name}`]: {
        version: artifact.version,
        resolved: artifact.tarballUrl,
        integrity: artifact.integrity,
      },
      ...Object.fromEntries(
        (dependencies ?? []).map(({ name, version }) => [
          `node_modules/${name}`,
          {
            version,
            resolved: `https://registry.npmjs.org/${name}/-/${name.split("/").at(-1)}-${version}.tgz`,
            integrity: integrityOf(name),
          },
        ]),
      ),
    },
  });
  return {
    kind: "preparation",
    snapshot: {
      id: randomUUID(),
      generation: randomUUID(),
      lockDigest: hash(lock),
      treeDigest: hash("tree"),
      profileRevision: PREPARATION_PROFILE_REVISION,
      installerImage: PREPARATION_INSTALLER_IMAGE,
    },
    lockBase64: Buffer.from(lock).toString("base64"),
    manifestJson: JSON.stringify({
      name: artifact.name,
      version: artifact.version,
      exports: { ".": "./index.js", "./util": "./util.js" },
    }),
    staticObservations: { evidenceLevel: "static_only" },
    installed: [artifact, ...(dependencies ?? [])].map(({ name }) => `node_modules/${name}`),
    omittedOptional: [],
    ...(dependencies ? { dependencies } : {}),
  };
}
export function dependencyEvidence(
  job: JobAssignment,
  failures: readonly string[] = [],
): ProbeGroupResult {
  if (job.kind !== "dependencies") throw new Error("Expected dependency job.");
  const evidence = groupEvidence(job.image.profileId, "subpaths", job.mode, job.entries);
  const failed = job.entries.flatMap((name, index) => (failures.includes(name) ? [index] : []));
  for (const index of failed) evidence.observations[index] = failedLoad(index);
  if (failed.length)
    evidence.confirmations = failed
      .slice(0, 4)
      .map((index) => confirmation(evidence, index, "fail"));
  return evidence;
}
export function runEvidence(job: JobAssignment): ProbeGroupResult {
  if (job.kind !== "run") throw new Error("Expected run job.");
  const runtime = job.plan.runtimes.find((runtime) => runtime.profileId === job.image.profileId);
  if (!runtime) throw new Error("Fixture runtime missing.");
  const entries = (job.group === "root" ? [runtime.root] : runtime.entries)
    .filter((entry) => entry[job.mode].applicable)
    .map((entry) => entry.specifier);
  return groupEvidence(job.image.profileId, job.group, job.mode, entries);
}
function groupEvidence(
  profileId: string,
  group: ProbeGroupResult["group"],
  mode: ProbeGroupResult["mode"],
  entries: string[],
): ProbeGroupResult {
  const probeId = randomUUID();
  const observations: ProbeGroupResult["observations"] = entries.map((_entry, index) => ({
    index,
    outcome: "pass" as const,
    resolvedTo: null,
    durationMs: 1,
    valueType: "function" as const,
  }));
  return {
    profileId,
    group,
    mode,
    method: group === "root" ? "fresh_root_v2" : "sequential_batch_v2",
    entries,
    observations,
    interruptions: [],
    sessions: entries.length
      ? [
          {
            probeId,
            startIndex: 0,
            stopReason: "completed",
            exitCode: 0,
            oomKilled: false,
            durationMs: 1,
            checkpoint: {
              schemaVersion: 2,
              probeId,
              mode,
              group,
              completed: true,
              activeIndex: null,
              observations,
            },
            logs: {
              stdout: "fixture output",
              stderr: "",
              stdoutTruncated: false,
              stderrTruncated: false,
              emittedBytes: 14,
            },
          },
        ]
      : [],
    coverage: {
      planned: entries.length,
      observed: entries.length,
      interrupted: 0,
      untested: 0,
      complete: true,
    },
  };
}
export function failedLoad(index: number, message = "Authored batch failure.") {
  return {
    index,
    outcome: "fail" as const,
    resolvedTo: null,
    durationMs: 1,
    error: { name: "Error", message, code: null },
  };
}
export function confirmation(
  evidence: ProbeGroupResult,
  index: number,
  outcome: "pass" | "fail" | null,
): NonNullable<ProbeGroupResult["confirmations"]>[number] {
  const probeId = randomUUID();
  const observations =
    outcome === "pass"
      ? [{ index: 0, outcome, resolvedTo: null, durationMs: 1, valueType: "function" as const }]
      : outcome === "fail"
        ? [failedLoad(0, "Authored independent failure.")]
        : [];
  return {
    index,
    method: "fresh_entry_v2",
    session: {
      probeId,
      startIndex: 0,
      stopReason: outcome === null ? "entry_timeout" : "completed",
      exitCode: outcome === null ? null : 0,
      oomKilled: false,
      durationMs: 1,
      checkpoint: {
        schemaVersion: 2,
        probeId,
        mode: evidence.mode,
        group: evidence.group,
        completed: outcome !== null,
        activeIndex: outcome === null ? 0 : null,
        observations,
      },
      logs: {
        stdout: `confirmation ${index}`,
        stderr: "",
        stdoutTruncated: false,
        stderrTruncated: false,
        emittedBytes: 14,
      },
    },
  };
}
