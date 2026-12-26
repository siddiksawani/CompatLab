import { assertPackageName, isExactVersion } from "@compatlab/engine";
import { expect, it, vi } from "vitest";
import { reviewedPins } from "../src/coverage-pins.js";
import {
  type CoverageSignals,
  rankCoverage,
  readDemand,
  weeklyDownloads,
} from "../src/coverage-ranking.js";

it("limits reviewed inputs to distinct public exact pins", () => {
  const seen = new Set();
  for (const [name, version, n, children] of reviewedPins) {
    assertPackageName(name);
    expect(isExactVersion(version)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(64);
    expect(new Set(children).size).toBe(children.length);
    expect(children.length).toBeLessThanOrEqual(32);
    expect(children).not.toContain(`${name}@${version}`);
    for (const child of children) {
      const separator = child.lastIndexOf("@");
      expect(separator).toBeGreaterThan(0);
      assertPackageName(child.slice(0, separator));
      expect(isExactVersion(child.slice(separator + 1))).toBe(true);
    }
    seen.add(`${name}@${version}`);
  }
  expect(seen.size).toBe(reviewedPins.length);
  expect(new Set(reviewedPins.map((p) => p[0])).size).toBeLessThanOrEqual(80);
});

it("scores exact demand, freshness and remaining tree gains once per batch", () => {
  const signals: CoverageSignals = {
    current: new Set(["current@1.0.0"]),
    earlier: new Set(["old@1.0.0"]),
    excluded: new Set(["blocked@1.0.0"]),
    counts: new Map([["popular@2.0.0", 100000000]]),
  };
  const pins: typeof reviewedPins = [
    ["current", "1.0.0", 35, []],
    ["blocked", "1.0.0", 35, []],
    ["popular", "1.0.0", 3, []],
    ["popular", "2.0.0", 18, ["child@1.0.0", "other@1.0.0"]],
    ["child", "1.0.0", 12, []],
    ["old", "1.0.0", 8, []],
    ["tree", "1.0.0", 15, ["other@1.0.0", "blocked@1.0.0"]],
  ];
  expect(rankCoverage(signals, 3, pins)).toEqual([
    { name: "popular", version: "2.0.0", score: 44.57, additional: 2 },
    { name: "old", version: "1.0.0", score: 19.14, additional: 0 },
    { name: "tree", version: "1.0.0", score: 17.14, additional: 0 },
  ]);
});

it("uses the exact weekly npm endpoint and validates package identity, sizes and counts", async () => {
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ package: "@scope/pkg", downloads: { "2.0.0": 120000 } }),
  );
  expect(await weeklyDownloads("@scope/pkg", request)).toEqual(new Map([["2.0.0", 120000]]));
  expect(request).toHaveBeenCalledWith("https://api.npmjs.org/versions/%40scope%2Fpkg/last-week", {
    redirect: "error",
    signal: expect.any(AbortSignal),
  });
  for (const bad of [
    Response.json({ package: "other", downloads: {} }),
    Response.json({ package: "pkg", downloads: { bad: -1 } }),
    new Response(" ".repeat(1048577)),
    new Response(null, { status: 429 }),
  ]) {
    await expect(weeklyDownloads("pkg", async () => bad)).rejects.toThrow();
  }
});

it("paces all reviewed names across windows even after a failed request", async () => {
  const names = [...new Set(reviewedPins.map(([name]) => name))];
  const windows: string[][] = [[]];
  const { counts, failures } = await readDemand(
    async (name) => {
      windows.at(-1)?.push(name);
      if (name === names[0]) throw new Error("offline");
      return new Map([["1.2.3", 42]]);
    },
    async (ms) => {
      expect(ms).toBe(65_000);
      expect(windows.at(-1)).toHaveLength(40);
      windows.push([]);
    },
  );
  expect(windows.flat()).toEqual(names);
  expect(windows).toHaveLength(Math.ceil(names.length / 40));
  expect(failures).toEqual([names[0]]);
  expect(counts.size).toBe(names.length - 1);
  expect(counts.get(`${names.at(-1)}@1.2.3`)).toBe(42);
});
