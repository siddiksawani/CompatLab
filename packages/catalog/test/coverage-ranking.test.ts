import { assertPackageName, isExactVersion } from "@compatlab/engine";
import { expect, it, vi } from "vitest";
import { reviewedPins } from "../src/coverage-pins.js";
import {
  type CoverageSignals,
  demandShortlist,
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
});

const gaps = {
  current: new Set<string>(),
  earlier: new Set<string>(),
  excluded: new Set<string>(),
};
it("budgets demand reads by uncovered names, replacing covered and excluded candidates", () => {
  const names = demandShortlist(gaps);
  expect(names).toHaveLength(72);
  expect(new Set(names).size).toBe(72);
  const current = new Set(
    reviewedPins.filter(([n]) => names.includes(n)).map(([n, v]) => `${n}@${v}`),
  );
  const next = demandShortlist({ ...gaps, current });
  expect(next).toHaveLength(72);
  expect(next.some((n) => names.includes(n))).toBe(false);
  expect(demandShortlist({ ...gaps, excluded: current })).toEqual(next);
  expect(
    demandShortlist({ ...gaps, current: new Set(reviewedPins.map(([n, v]) => `${n}@${v}`)) }),
  ).toEqual([]);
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

it("paces shortlisted names across windows even after a failed request", async () => {
  const names = demandShortlist(gaps);
  const windows: string[][] = [[]];
  const { counts, failures } = await readDemand(
    names,
    async (name) => {
      windows.at(-1)?.push(name);
      if (name === names[0]) throw new Error("offline");
      return new Map([["1.2.3", 42]]);
    },
    async (ms) => {
      expect(ms).toBe(32_000);
      expect(windows.at(-1)).toHaveLength(4);
      windows.push([]);
    },
  );
  expect(windows.flat()).toEqual(names);
  expect(windows).toHaveLength(Math.ceil(names.length / 4));
  expect(failures).toEqual([names[0]]);
  expect(counts.size).toBe(names.length - 1);
  expect(counts.get(`${names.at(-1)}@1.2.3`)).toBe(42);
});

it("finishes in-flight requests and stops the watch's demand reads on HTTP 429", async () => {
  const names = demandShortlist(gaps);
  const wait = vi.fn(async () => {});
  const requested: string[] = [];
  const { counts, failures } = await readDemand(
    names,
    async (name) => {
      requested.push(name);
      return weeklyDownloads(name, async () =>
        name === names[1]
          ? new Response("slow down", { status: 429 })
          : Response.json({ package: name, downloads: { "1.0.0": 100 } }),
      );
    },
    wait,
  );
  expect(requested).toEqual(names.slice(0, 4));
  expect(wait).not.toHaveBeenCalled();
  expect(counts.size).toBe(3);
  expect(failures).toEqual([names[1], ...names.slice(4)].sort());
});
