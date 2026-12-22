import { posix } from "node:path";
import {
  MAX_DEPENDENCIES,
  type PlannedDependency,
  type ProbeGroupResult,
  type ProbePlan,
  plannedDependencySchema,
  specifierSchema,
} from "@compatlab/contracts";
import { type LockedDependency, PreparationError } from "../preparation/lock.js";
import { parseInstalledManifest } from "../preparation/manifest.js";
import { isRecord } from "../registry/validation.js";
import type { RuntimeProfile } from "../runtime/profiles.js";
import { planProbes } from "./plan.js";

const MAX_DEPENDENCY_MANIFEST_BYTES = 8 * 1024;
export const MAX_DEPENDENCY_METADATA_BYTES = 1024 ** 2;
export const MAX_INSTALLED_MANIFEST_BYTES = 256 * 1024;

/** Installed packages the consumer can import by name. Nested duplicates need another importer. */
export function hoistedDependencies(
  locked: readonly LockedDependency[],
  installed: readonly string[],
  artifactName: string,
) {
  const present = new Set(installed);
  return locked.flatMap(({ location, version, integrity, bundled }) => {
    const name = location.slice("node_modules/".length);
    return !bundled &&
      integrity &&
      name !== artifactName &&
      !name.includes("/node_modules/") &&
      present.has(location)
      ? [{ name, version, integrity, location }]
      : [];
  });
}

/**
 * Keep only the fields needed to plan and explain a root load. Aliases, type-only packages and
 * packages without a root entry return null: their failed import would not describe a runtime.
 */
export function dependencyManifest(
  bytes: Uint8Array,
  expected: { name: string; version: string },
  files: ReadonlySet<string>,
): Record<string, unknown> | null {
  let source: Record<string, unknown>;
  try {
    source = parseInstalledManifest(bytes, expected);
  } catch (error) {
    if (error instanceof PreparationError) return null;
    throw error;
  }
  const manifest: Record<string, unknown> = { name: expected.name, version: expected.version };
  if (source.exports === undefined || source.exports === null) {
    const main = typeof source.main === "string" ? source.main : "";
    if (!hasMain(`node_modules/${expected.name}`, main, files)) return null;
    if (main) manifest.main = main;
  } else {
    const root = rootExport(source.exports);
    if (root === undefined) return null;
    manifest.exports = { ".": root };
  }
  for (const key of ["peerDependencies", "peerDependenciesMeta"] as const)
    if (isRecord(source[key])) manifest[key] = source[key];
  return Buffer.byteLength(JSON.stringify(manifest)) <= MAX_DEPENDENCY_MANIFEST_BYTES
    ? manifest
    : null;
}

function rootExport(exported: unknown): unknown {
  if (!isRecord(exported)) return exported;
  const paths = Object.keys(exported).filter((key) => key.startsWith("."));
  if (!paths.length) return exported;
  // Mixing conditions and subpaths is invalid in Node.js.
  return paths.length === Object.keys(exported).length ? exported["."] : undefined;
}

function hasMain(directory: string, main: string, files: ReadonlySet<string>): boolean {
  const target = posix.join(directory, main);
  const candidates = [`${directory}/index.js`];
  if (main && target.startsWith(`${directory}/`))
    candidates.push(
      ...(target.endsWith(".json") ? [] : [target]),
      `${target}.js`,
      `${target}.node`,
      posix.join(target, "index.js"),
    );
  return candidates.some((path) => files.has(path));
}

export function planDependencies(
  dependencies: readonly { integrity: string; manifest: Record<string, unknown> }[],
  profiles: readonly RuntimeProfile[],
): PlannedDependency[] {
  return dependencies.slice(0, MAX_DEPENDENCIES).flatMap(({ integrity, manifest }) => {
    let plan: ProbePlan;
    try {
      plan = planProbes(Buffer.from(JSON.stringify(manifest)), profiles);
    } catch (error) {
      if (error instanceof PreparationError) return [];
      throw error;
    }
    const loadable = (mode: "esm" | "commonjs") =>
      plan.runtimes.filter(({ root }) => root[mode].applicable).map(({ profileId }) => profileId);
    const planned = plannedDependencySchema.safeParse({
      name: plan.name,
      version: plan.version,
      integrity,
      esm: loadable("esm"),
      commonjs: loadable("commonjs"),
    });
    return planned.success &&
      specifierSchema.safeParse(planned.data.name).success &&
      (planned.data.esm.length || planned.data.commonjs.length)
      ? [planned.data]
      : [];
  });
}

export function dependencyEntries(
  plan: Pick<ProbePlan, "dependencies">,
  profileId: string,
  mode: ProbeGroupResult["mode"],
): string[] {
  return (plan.dependencies ?? [])
    .filter((dependency) => dependency[mode].includes(profileId))
    .map(({ name }) => name);
}
