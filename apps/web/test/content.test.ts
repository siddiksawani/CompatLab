import { describe, expect, it } from "vitest";
import { coverageSummary, packageEvidencePath } from "../src/components/labels.js";
import { markdownPath, prefersMarkdown } from "../src/server/content-discovery.js";
import { publicOpenApi } from "../src/server/openapi.js";
import { parsePackageNamePath, parsePackagePath } from "../src/server/package-path.js";

it("normalizes exact package paths consistently for metadata and page rendering", () => {
  expect(packageEvidencePath("@scope/name", "1.0.0+build.1")).toBe(
    "/npm/@scope/name/1.0.0%2Bbuild.1",
  );
  for (const parts of [
    ["@scope", "name", "1.0.0+build.1"],
    ["%40scope", "name", "1.0.0%2Bbuild.1"],
  ])
    expect(parsePackagePath(parts)).toEqual({ name: "@scope/name", version: "1.0.0+build.1" });
  for (const parts of [
    ["name", "latest"],
    ["name", "^1"],
    ["%40scope%2Fname", "1.0.0"],
    ["name", "1.0.0", "extra"],
    ["%", "1.0.0"],
    ["name", "1.0.0%2F.."],
    ["%2540scope", "name", "1.0.0"],
  ])
    expect(parsePackagePath(parts)).toBeNull();
});

it("keeps package overviews separate from version and directory paths", () => {
  expect(parsePackageNamePath(["sharp"])).toBe("sharp");
  expect(parsePackageNamePath(["%40scope", "name"])).toBe("@scope/name");
  for (const parts of [
    [],
    ["compatibility"],
    ["name", "1.0.0"],
    ["@scope%2Fname"],
    ["%"],
    ["@scope", "name", "1.0.0"],
  ])
    expect(parsePackageNamePath(parts)).toBeNull();
});

describe("content negotiation", () => {
  it.each([
    [null, false],
    ["*/*", false],
    ["text/*", false],
    ["text/markdown", true],
    ["text/markdown, */*", true],
    ["TEXT/MARKDOWN;q=1, text/html;q=0.5", true],
    ["text/markdown;q=0, text/html", false],
    ["text/html, text/markdown", false],
    ["text/markdown;q=0.5, text/html", false],
    ["text/markdown;q=invalid", false],
    ["text/markdown;q=2", false],
    ["text/markdown;q=0.7, text/html;q=0, */*;q=1", true],
    ["text/markdown;q=0.7, text/*;q=0.8", false],
  ])("negotiates %s as Markdown: %s", (accept, expected) => {
    expect(prefersMarkdown(accept)).toBe(expected);
  });
  it("only negotiates pages with a matching representation", () => {
    expect(markdownPath("/")).toBe("/index.md");
    expect(markdownPath("/reports/example")).toBe("/reports/example/markdown");
    for (const path of ["/methodology", "/api/v1/scans", "/reports/example/markdown", "/missing"])
      expect(markdownPath(path)).toBeNull();
  });
});

it("separates mixed outcomes from incomplete coverage", () => {
  const complete = {
    planned: 14,
    observed: 14,
    passed: 12,
    failed: 2,
    interrupted: 0,
    untested: 0,
    complete: true,
  };
  expect(coverageSummary(complete)).toBe("12 passed · 2 failed");
  expect(coverageSummary({ ...complete, prerequisiteLimited: 2 })).toBe(
    "12 passed · 2 need optional peers",
  );
  expect(coverageSummary({ ...complete, prerequisiteLimited: 1 })).toBe(
    "12 passed · 1 failed · 1 needs an optional peer",
  );
  expect(coverageSummary({ ...complete, isolationPassed: 1, isolationUnconfirmed: 1 })).toBe(
    "12 passed · 1 failed only in the shared batch · 1 batch failure unconfirmed",
  );
  expect(coverageSummary({ ...complete, failed: 3, isolationUnconfirmed: 2 })).toBe(
    "12 passed · 1 failed · 2 batch failures unconfirmed",
  );
  expect(
    coverageSummary({
      ...complete,
      observed: 12,
      passed: 11,
      failed: 0,
      interrupted: 1,
      untested: 2,
      complete: false,
    }),
  ).toBe("11 passed · 0 failed · 1 interrupted · 2 untested");
  expect(coverageSummary({ ...complete, planned: null, untested: null, complete: false })).toBe(
    "12 passed · 2 failed · coverage limited",
  );
});

it("publishes anonymous read operations with schemas from the contracts", () => {
  const api = publicOpenApi("https://compatlab.me");
  expect(api.security).toEqual([]);
  expect(Object.values(api.paths).every((path) => Object.keys(path).join() === "get")).toBe(true);
  expect(api.components.schemas.ReportEnvelope.properties?.report).toBeDefined();
  expect(api.components.schemas.PackageResponse.properties?.versionsTruncated).toBeDefined();
  expect(JSON.stringify(api)).not.toMatch(/localhost|127\.0\.0\.1|PLACEHOLDER/);
});
