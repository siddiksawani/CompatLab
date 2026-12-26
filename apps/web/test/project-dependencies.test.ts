import { readFileSync } from "node:fs";
import { compatibilityOutcomeSchema } from "@compatlab/contracts";
import { expect, it } from "vitest";
import { decodeCatalog, encodeOutcomes } from "../src/components/project-catalog.js";
import {
  matchDependencies,
  maxInputBytes,
  projectDependencies,
} from "../src/components/project-dependencies.js";
import { parsePublicIndex } from "../src/components/public-index.js";

const catalog = [{ name: "express", version: "5.2.1", id: "example" }];
function compare(data: unknown, dev = true) {
  return matchDependencies(projectDependencies(JSON.stringify(data), dev), catalog);
}

it("matches exact versions without guessing ranges, aliases, tags or version neighbours", () => {
  const data = {
    dependencies: { express: "^5.2.1", "@scope/private": "latest", another: "npm:express@5.2.1" },
    optionalDependencies: { p: "1.2.3" },
    devDependencies: { dev: "1.0.0" },
    peerDependencies: { peer: "*" },
  };
  expect(compare(data).map((item) => item.source)).toEqual([
    "unresolved",
    "unresolved",
    "external",
    "npm",
    "npm",
  ]);
  expect(compare(data, false)).toHaveLength(4);
  for (const version of [
    "5.2.0",
    "5.2.1+build",
    "^5.2.1",
    "latest",
    "workspace:*",
    "file:../express",
  ]) {
    expect(compare({ dependencies: { express: version } })[0]?.report).toBeUndefined();
  }
  expect(compare({ dependencies: { express: "5.2.1" } })[0]?.report).toEqual(catalog[0]);
});

it("keeps other tested versions separate from matches and omits external sources", () => {
  for (const version of ["^6.0.0", "5.2.0"]) {
    const row = compare({ dependencies: { express: version } })[0];
    expect(row?.report).toBeUndefined();
    expect(row?.alternatives).toEqual(catalog);
  }
  for (const version of ["npm:other@1.0.0", "5.2.1", "workspace:*"]) {
    expect(compare({ dependencies: { express: version } })[0]?.alternatives).toEqual([]);
  }
});

it.each([2, 3])(
  "uses npm v%i packages including nested scopes, deduping only identical versions",
  (lockfileVersion) => {
    const data = {
      lockfileVersion,
      packages: {
        "": { name: "project", version: "1.0.0" },
        "node_modules/express": {
          version: "5.2.1",
          resolved: "https://registry.npmjs.org/express/-/express-5.2.1.tgz",
        },
        "node_modules/a/node_modules/express": { version: "5.2.0" },
        "node_modules/b/node_modules/express": { version: "5.2.1" },
        "node_modules/a/node_modules/@scope/dev": { version: "0.0.1", dev: true },
        "node_modules/local": { link: true, resolved: "packages/local" },
        "packages/local": { name: "local", version: "1.2.3" },
      },
      dependencies: { express: { version: "2.0.0" } },
    };
    const result = compare(data);
    expect(result.map((item) => item.name)).toEqual(["express", "express", "@scope/dev", "local"]);
    expect(result.filter((item) => item.report)).toHaveLength(1);
    expect(compare(data, false)).toHaveLength(3);
  },
);

it("walks npm v1 and skips other sources that share an npm name", () => {
  expect(
    compare({
      lockfileVersion: 1,
      dependencies: { foo: { version: "1.0.0", dependencies: { express: { version: "5.2.1" } } } },
    })[1]?.report,
  ).toEqual(catalog[0]);
  for (const replacement of [
    { name: "something-else" },
    { resolved: "https://example.org/private.tgz" },
    { link: true },
    { inBundle: true },
    { bundled: true },
  ]) {
    const row = compare({
      lockfileVersion: 3,
      packages: { "node_modules/express": { version: "5.2.1", ...replacement } },
    })[0];
    expect(row?.source).toBe("external");
    expect(row?.report).toBeUndefined();
  }
});

it("rejects invalid, empty, oversized and future inputs without echoing input", () => {
  for (const value of [
    "{secret",
    "null",
    "{}",
    '{"dependencies":[]}',
    '{"lockfileVersion":4}',
    '{"dependencies":{"secret":{}}}',
    " ".repeat(maxInputBytes + 1),
  ]) {
    expect(() => projectDependencies(value, true)).toThrow(/^(?!.*secret).+/);
  }
  expect(() =>
    compare({
      dependencies: Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`p${i}`, "1.0.0"])),
    }),
  ).toThrow(/5,000/);
});

it("decodes shared runtimes and names the package that loaded a dependency", () => {
  const report = {
    name: "parent",
    version: "1.0.0",
    id: "report",
    runtimes: 0,
    outcome: encodeOutcomes(["partial"]),
    observed: "2026-12-22",
    results: encodeOutcomes(["pass", null, "fail", "not_applicable"]),
  };
  const [direct, dependency, ...rest] = decodeCatalog({
    runtimes: [
      [
        { profileId: "node", runtime: "Node.js 24" },
        { profileId: "bun", runtime: "Bun 1.4" },
      ],
    ],
    reports: [report],
    dependencies: [
      ["child", "2.0.0", 0, encodeOutcomes(["pass", "pass", null, "fail"])],
      ["orphan", "1.0.0", 9, "pppp"],
    ],
    limited: false,
  });
  expect(rest).toEqual([]);
  expect(direct).toMatchObject({ outcome: "partial", current: true, complete: true });
  expect(direct?.via).toBeUndefined();
  expect(direct?.profiles[1]).toMatchObject({ esm: "fail", commonjs: "not_applicable" });
  expect(dependency).toMatchObject({
    name: "child",
    version: "2.0.0",
    id: "report",
    via: "parent@1.0.0",
    profiles: [
      { runtime: "Node.js 24", esm: "pass", commonjs: "pass" },
      { runtime: "Bun 1.4", esm: null, commonjs: "fail" },
    ],
  });
  expect(new Set(encodeOutcomes(compatibilityOutcomeSchema.options)).size).toBe(
    compatibilityOutcomeSchema.options.length,
  );
});

it("does not offer a dependency result as a separate report", () => {
  const entries = projectDependencies('{"dependencies":{"express":"^5.0.0"}}', true);
  const inherited = [{ name: "express", version: "5.2.1", via: "parent@1.0.0" }];
  expect(matchDependencies(entries, inherited)[0]?.alternatives).toEqual([]);
});

it("offers the highest satisfying catalog version separately from exact evidence", () => {
  const releases = ["2.1.0", "3.0.0", "2.9.0", "2.10.0", "2.11.0-beta.1", "2.1.1"].map(
    (version) => ({
      name: "lib",
      version,
      id: version,
    }),
  );
  for (const [range, version] of [
    ["^2.0.0", "2.10.0"],
    ["~2.1.0", "2.1.1"],
    ["2.x", "2.10.0"],
    [">=1.9 <2.2 || 3.x", "3.0.0"],
    ["^2.11.0-beta.0", "2.11.0-beta.1"],
    ["*", "3.0.0"],
    ["~1.1.0", undefined],
    ["latest", undefined],
    ["file:lib", undefined],
    ["npm:lib@^2", undefined],
    ["^2 ||", undefined],
    [" ", undefined],
    ["git+ssh://foo", undefined],
  ] as const) {
    const entries = projectDependencies(JSON.stringify({ dependencies: { lib: range } }), true);
    const row = matchDependencies(entries, releases)[0];
    expect(row?.reference?.version, range).toBe(version);
    expect(row?.report).toBeUndefined();
  }
  const locked = projectDependencies(
    JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/lib": { version: "^2" } } }),
    true,
  );
  expect(matchDependencies(locked, releases)[0]?.reference).toBeUndefined();
});

it("preserves a range example's parent and favors the direct report at the same version", () => {
  const inherited = { name: "express", version: "5.2.1", via: "parent@1.0.0", id: "parent" };
  const entries = projectDependencies('{"dependencies":{"express":"^5.0.0"}}', true);
  expect(matchDependencies(entries, [inherited])[0]?.reference).toBe(inherited);
  for (const list of [
    [...catalog, inherited],
    [inherited, ...catalog],
  ]) {
    expect(matchDependencies(entries, list)[0]?.reference).toBe(catalog[0]);
  }
});

it("walks pnpm workspace snapshots, ignoring package manager pins and dev-only paths", () => {
  const lock = `---
lockfileVersion: '9.0'
importers:
  .:
    packageManagerDependencies: {pnpm: 12.8.1}
---
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      lib: {specifier: ^1, version: 1.0.0(peer@2.0.0)}
      local: {version: 'link:../local'}
      other: {version: 'lib@1.0.0'}
    devDependencies:
      tool: {version: 5.0.0}
  apps/test:
    dependencies:
      private: {version: 3.0.0}
packages:
  lib@1.0.0: {}
  '@scope/nested@2.1.0': {}
  private@3.0.0:
    resolution: {tarball: 'https://example.org/a.tgz'}
  tool@5.0.0: {}
snapshots:
  lib@1.0.0(peer@2.0.0):
    optionalDependencies: {'@scope/nested': 2.1.0}
  '@scope/nested@2.1.0':
    dependencies: {lib: 1.0.0(peer@2.0.0)}
  private@3.0.0: {}
  tool@5.0.0: {}`;
  const rows = projectDependencies(lock, false);
  expect(rows.filter((x) => x.source === "npm").map((x) => x.name)).toEqual([
    "lib",
    "@scope/nested",
  ]);
  expect(rows.filter((x) => x.source === "external").map((x) => x.name)).toEqual([
    "local",
    "other",
    "private",
  ]);
  expect(projectDependencies(lock, true)).toHaveLength(6);
});
it("handles pnpm 6 and rejects aliases in YAML, invalid and unsupported documents", () => {
  const lock = `lockfileVersion: '6.0'
dependencies:
  foo: {version: 1.2.3}
packages:
  /foo@1.2.3: {}`;
  expect(projectDependencies(lock, true)).toEqual([
    { name: "foo", spec: "1.2.3", source: "npm", direct: true },
  ]);
  for (const data of [
    lock.replace("6.0", "12.0"),
    `${lock}\nsecret: [`,
    `${lock}\nx: &a [a]\ny: *a`,
    `${lock}\n---\n${lock}`,
  ])
    expect(() => projectDependencies(data, true)).toThrow(/^(?!.*secret).+/);
});

it("compares the repository lockfile without package manager binaries", () => {
  const file = readFileSync(new URL("../../../pnpm-lock.yaml", import.meta.url), "utf8");
  const entries = projectDependencies(file, true);
  expect(entries.some((x) => x.name === "react" && x.source === "npm")).toBe(true);
  expect(entries.some((x) => x.name.startsWith("@pnpm/exe."))).toBe(false);
  expect(projectDependencies(file, false).length).toBeLessThan(entries.length);
});

it("reads JSONC Bun locks and separates linked, patched, aliased and private packages", () => {
  const text = `{
 // generated
 "lockfileVersion": 1, "workspaces": {},
 "patchedDependencies":{"lib@1.0.0":"file.patch"},
 "packages":{
   "a/@scope/tool":["@scope/tool@1.0.0","",{}],
   "@scope/tool":["@scope/tool@2.0.0","",{}],
   "a":["a@workspace:apps/a"],
   "lib":["lib@1.0.0","",{}],
   "alias":["real@2.0.0","",{}],
   "secret":["secret@1.0.0","https://private.example",{}],
 },}`;
  const rows = projectDependencies(text, true);
  expect(rows.filter((x) => x.source === "npm").map((x) => x.spec)).toEqual(["1.0.0", "2.0.0"]);
  expect(rows.filter((x) => x.source === "external")).toHaveLength(4);
  expect(() => projectDependencies(text.slice(0, -2), true)).toThrow(/Bun/);
});
it("reads Yarn Classic multi-descriptors while excluding alternate registries", () => {
  const rows = projectDependencies(
    `# yarn lockfile v1

"@scope/lib@^1", "@scope/lib@1.0.0":
  version "1.0.0"
  resolved "https://registry.yarnpkg.com/@scope/lib/-/lib-1.0.0.tgz#abc"
  dependencies:
    other "^2"

other@^2:
  version "2.0.0"
  resolved "https://example.org/other/-/other-2.0.0.tgz"
`,
    false,
  );
  expect(rows.map((x) => [x.name, x.source])).toEqual([
    ["@scope/lib", "npm"],
    ["other", "external"],
  ]);
});
it("checks modern Yarn npm resolutions, excluding aliases and local workspaces", () => {
  const rows = projectDependencies(
    `__metadata:
  version: 8
"lib@npm:^2, lib@npm:2.0.0":
  version: 2.0.0
  resolution: "lib@npm:2.0.0"
"app@workspace:.":
  version: 0.0.0-use.local
  resolution: "app@workspace:."
"alias@npm:lib@2":
  version: 2.0.0
  resolution: "lib@npm:2.0.0"`,
    false,
  );
  expect(rows.map((x) => x.source)).toEqual(["npm", "external", "external"]);
  expect(() => projectDependencies("__metadata:\n  version: 12", true)).toThrow(/Yarn/);
});

it("validates the compact catalog version and rejects invalid cross references", () => {
  const data = {
    schemaVersion: 1,
    limited: false,
    runtimes: [[{ profileId: "node_24", runtime: "Node.js 24.0.0" }]],
    reports: [
      {
        name: "host",
        version: "1.0.0",
        runtimes: 0,
        id: "5febf9eb-c12c-4a45-9310-0a4dd61d45c7",
        observed: null,
        outcome: "p",
        results: "pf",
      },
    ],
    dependencies: [["child", "1.0.0", 0, "p-"]],
  };
  expect(parsePublicIndex(data)).toEqual(data);
  for (const bad of [
    { ...data, schemaVersion: 2 },
    { ...data, runtimes: [] },
    { ...data, dependencies: [["child", "1.0.0", 5, "p-"]] },
    { ...data, dependencies: [["child", "1.0.0", 0, "p"]] },
  ])
    expect(() => parsePublicIndex(bad)).toThrow();
});

it.each([2, 3])(
  "uses npm v%i root declarations and preserves directness after deduplication",
  (lockfileVersion) => {
    const data = {
      lockfileVersion,
      packages: {
        "": {
          dependencies: { app: "^1" },
          optionalDependencies: { "@scope/native": "^2" },
          devDependencies: { tool: "^1" },
        },
        "node_modules/other/node_modules/app": { version: "1.0.0" },
        "node_modules/app": { version: "1.0.0" },
        "node_modules/child/node_modules/app": { version: "1.1.0" },
        "node_modules/@scope/native": { version: "2.0.0" },
        "node_modules/tool": { version: "1.0.0", dev: true },
        "node_modules/other": { version: "3.0.0" },
      },
    };
    const rows = compare(data);
    expect(rows.filter((r) => r.direct).map((r) => [r.name, r.spec])).toEqual([
      ["app", "1.0.0"],
      ["@scope/native", "2.0.0"],
    ]);
    expect(rows).toHaveLength(5);
    expect(compare(data, false)).toHaveLength(4);
  },
);
it("uses only the root Bun resolution even for multiple versions of a declared name", () => {
  const entries = projectDependencies(
    JSON.stringify({
      lockfileVersion: 1,
      workspaces: {
        "": {
          dependencies: { app: "^1" },
          optionalDependencies: { extra: "*" },
          devDependencies: { tool: "^1" },
        },
      },
      packages: {
        app: ["app@1.1.0", "", {}],
        "child/app": ["app@1.0.0", "", {}],
        extra: ["extra@2.0.0", "", {}],
        tool: ["tool@1.0.0", "", {}],
      },
    }),
    true,
  );
  expect(entries.filter((r) => r.direct).map((r) => r.spec)).toEqual(["1.1.0", "2.0.0"]);
});
it("promotes a dev reference used at runtime in another pnpm workspace", () => {
  const lock = `lockfileVersion: '9.0'
importers:
  .:
    devDependencies: {a: {version: 1.0.0}}
  apps/demo:
    optionalDependencies: {a: {version: 1.0.0}}
packages:
  a@1.0.0: {}
  b@1.0.0: {}
snapshots:
  a@1.0.0:
    dependencies: {b: 1.0.0}
  b@1.0.0: {}`;
  for (const dev of [true, false]) {
    const rows = projectDependencies(lock, dev);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.direct).map((r) => r.name)).toEqual(["a"]);
  }
});
it("never guesses directness from a flat npm v1 or Yarn resolution", () => {
  expect(
    compare({ lockfileVersion: 1, dependencies: { a: { version: "1.0.0" } } })[0]?.direct,
  ).toBeUndefined();
  expect(
    projectDependencies('# yarn lockfile v1\na@^1:\n  version "1.0.0"', true)[0]?.direct,
  ).toBeUndefined();
});
