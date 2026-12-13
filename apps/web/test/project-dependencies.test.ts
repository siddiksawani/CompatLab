import { expect, it } from "vitest";
import {
  matchDependencies,
  maxInputBytes,
  projectDependencies,
} from "../src/components/project-dependencies.js";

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
