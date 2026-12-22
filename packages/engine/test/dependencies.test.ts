import type { ProbeInput, ProbeSession, RuntimeImage } from "@compatlab/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  classifyDependency,
  dependencyEntries,
  dependencyManifest,
  executeDependencies,
  hoistedDependencies,
  type LockedDependency,
  planDependencies,
  RUNTIME_BASE_IMAGE,
  RUNTIME_PROFILES,
  RUNTIME_SUPPORT_IMAGE,
  runtimeProfile,
} from "../src/index.js";

const integrity = `sha512-${Buffer.alloc(64).toString("base64")}`;
const locked = (location: string, extra: Partial<LockedDependency> = {}): LockedDependency => ({
  location,
  version: "1.0.0",
  integrity,
  bundled: false,
  optional: false,
  hasInstallScript: false,
  ...extra,
});

function withoutIntegrity({ integrity: _integrity, ...dependency }: LockedDependency) {
  return dependency;
}

describe("installed dependency selection", () => {
  it("keeps only separately locked, installed packages that the consumer can resolve", () => {
    const entries = [
      locked("node_modules/parent"),
      locked("node_modules/hoisted"),
      locked("node_modules/@scope/hoisted"),
      locked("node_modules/parent/node_modules/nested"),
      locked("node_modules/bundled", { bundled: true }),
      withoutIntegrity(locked("node_modules/unverified")),
      locked("node_modules/omitted", { optional: true }),
    ];
    const installed = entries
      .map(({ location }) => location)
      .filter((path) => !path.endsWith("omitted"));
    expect(hoistedDependencies(entries, installed, "parent").map(({ name }) => name)).toEqual([
      "hoisted",
      "@scope/hoisted",
    ]);
  });

  const read = (fields: Record<string, unknown>, files: string[] = ["index.js"]) =>
    dependencyManifest(
      Buffer.from(JSON.stringify({ name: "dep", version: "1.0.0", ...fields })),
      { name: "dep", version: "1.0.0" },
      new Set(files.map((file) => `node_modules/dep/${file}`)),
    );
  it.each([
    ["an alias", { name: "other" }, undefined],
    ["a type-only package", { types: "index.d.ts", main: "" }, ["index.d.ts"]],
    ["a command without a root", { bin: "cli.js" }, ["cli.js"]],
    ["a missing main", { main: "dist/missing.js" }, ["src.js"]],
    ["a JSON main", { main: "data.json" }, ["data.json"]],
    ["a main outside the package", { main: "../other/index.js" }, ["src.js"]],
    ["exports without a root", { exports: { "./feature": "./feature.js" } }, undefined],
    ["an oversized manifest", { exports: { ".": "x".repeat(9000) } }, undefined],
  ])("omits %s", (_label, fields, files) => {
    expect(read(fields, files)).toBeNull();
  });
  it("retains only root loading and peer metadata", () => {
    expect(read({ main: "lib", scripts: { test: "x" } }, ["lib/index.js"])).toEqual({
      name: "dep",
      version: "1.0.0",
      main: "lib",
    });
    expect(
      read({ exports: { import: "./a.mjs" }, peerDependencies: { react: "*" }, main: "gone" }),
    ).toEqual({
      name: "dep",
      version: "1.0.0",
      exports: { ".": { import: "./a.mjs" } },
      peerDependencies: { react: "*" },
    });
  });
  it("plans each root by runtime and mode", () => {
    const manifests = [
      { name: "both", version: "1.0.0" },
      { name: "esm-only", version: "1.0.0", exports: { ".": { import: "./a.mjs" } } },
      { name: "bun-only", version: "1.0.0", exports: { ".": { bun: "./a.js" } } },
      { name: "types-only", version: "1.0.0", exports: { ".": { types: "./a.d.ts" } } },
      { name: "legacy!name", version: "1.0.0" },
      { name: "unbounded", version: `1.0.0-${"x".repeat(300)}` },
    ].map((manifest) => ({ integrity, manifest }));
    const dependencies = planDependencies(manifests, RUNTIME_PROFILES);
    expect(dependencies.map(({ name }) => name)).toEqual(["both", "esm-only", "bun-only"]);
    expect(dependencyEntries({ dependencies }, "node_24_21_0", "esm")).toEqual([
      "both",
      "esm-only",
    ]);
    expect(dependencyEntries({ dependencies }, "node_24_21_0", "commonjs")).toEqual(["both"]);
    expect(dependencyEntries({ dependencies }, "bun_1_4_2", "commonjs")).toEqual([
      "both",
      "bun-only",
    ]);
  });
});

const profile = runtimeProfile("node_24_21_0");
const image: RuntimeImage = {
  profileId: profile.id,
  kind: profile.kind,
  version: profile.version,
  sourceImage: profile.sourceImage,
  baseImage: RUNTIME_BASE_IMAGE,
  supportImage: RUNTIME_SUPPORT_IMAGE,
  imageId: `sha256:${"a".repeat(64)}`,
  builtAt: "2026-10-03T00:00:00.000Z",
  platform: "linux_amd64_glibc",
  recipeRevision: "runtime_image_v1",
};
function session(input: ProbeInput, failed: (name: string) => boolean): ProbeSession {
  return {
    probeId: input.probeId,
    startIndex: 0,
    stopReason: "completed",
    exitCode: 0,
    oomKilled: false,
    durationMs: 1,
    logs: {
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
      emittedBytes: 0,
    },
    checkpoint: {
      schemaVersion: 2,
      probeId: input.probeId,
      group: input.group,
      mode: input.mode,
      completed: true,
      activeIndex: null,
      observations: input.entries.map((name, index) =>
        failed(name)
          ? {
              index,
              outcome: "fail",
              error: { name: "Error", message: `${name} failed`, code: null },
              resolvedTo: null,
              durationMs: 1,
            }
          : { index, outcome: "pass", valueType: "object", resolvedTo: null, durationMs: 1 },
      ),
    },
  };
}
it("does not blame a dependency for a failure that a fresh process does not repeat", async () => {
  const run = vi.fn(async (input: ProbeInput) =>
    session(input, (name) =>
      input.entries.length > 1 ? name !== "fine" : name === "broken" || name === "f",
    ),
  );
  const names = ["fine", "polluted", "broken", "c", "d", "f"];
  const evidence = await executeDependencies(
    names,
    "esm",
    image,
    { run },
    new AbortController().signal,
    1024 ** 2,
  );
  expect(run).toHaveBeenCalledTimes(5);
  expect(
    Object.fromEntries(
      names.map((name, index) => [name, classifyDependency(evidence, index).outcome]),
    ),
  ).toEqual({
    fine: "pass",
    polluted: "pass",
    broken: "fail",
    c: "pass",
    d: "pass",
    f: "inconclusive",
  });
});
