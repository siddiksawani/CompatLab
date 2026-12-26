import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { reviewedPins } from "./coverage-pins.js";

const responseSchema = z.object({
  package: z.string(),
  downloads: z.record(z.string(), z.int().nonnegative()),
});
export type Counts = Map<string, number>;
class DemandRateLimit extends Error {}

export async function weeklyDownloads(name: string, request = fetch) {
  const response = await request(
    `https://api.npmjs.org/versions/${encodeURIComponent(name)}/last-week`,
    {
      signal: AbortSignal.timeout(2000),
      redirect: "error",
    },
  );
  if (response.status === 429) {
    await response.body?.cancel().catch(() => {});
    throw new DemandRateLimit("npm rate limit reached.");
  }
  if (!response.ok || !response.body) throw new Error("Download counts unavailable.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > 1024 * 1024) throw new Error("Download counts too large.");
    chunks.push(chunk);
  }
  const result = responseSchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  if (result.package !== name) throw new Error("Unexpected package.");
  return new Map(Object.entries(result.downloads));
}

// Preselect names by marginal gain before looking up any weekly counts.
export function demandShortlist(signals: Omit<CoverageSignals, "counts">) {
  return rankCoverage({ ...signals, counts: new Map() }, 72).map(({ name }) => name);
}

export async function readDemand(
  names: readonly string[],
  read: (name: string) => Promise<Counts>,
  wait: (ms: number) => Promise<void> = delay,
) {
  const counts: Counts = new Map();
  const failures: string[] = [];
  let rateLimited = false;
  for (let i = 0; i < names.length; i += 4) {
    // Count attempted requests, including failures. Keep the pause outside catalog transactions.
    if (i > 0) await wait(32_000);
    await Promise.all(
      names.slice(i, i + 4).map(async (name) => {
        try {
          const versions = await read(name);
          for (const [version, n] of versions) counts.set(`${name}@${version}`, n);
        } catch (error) {
          if (error instanceof DemandRateLimit) rateLimited = true;
          failures.push(name);
        }
      }),
    );
    if (rateLimited) {
      failures.push(...names.slice(i + 4));
      break;
    }
  }
  return { counts, failures: failures.sort() };
}

export type CoverageSignals = {
  current: Set<string>;
  earlier: Set<string>;
  excluded: Set<string>;
  counts: Counts;
};

// Recompute after each selection. Two trees that share a gap cannot both claim it.
export function rankCoverage(signals: CoverageSignals, limit: number, pins = reviewedPins) {
  const { current, earlier, excluded, counts } = signals;
  const covered = new Set([...current, ...earlier, ...excluded]);
  const remaining = pins.filter(([name, version]) => {
    const key = `${name}@${version}`;
    return !current.has(key) && !excluded.has(key);
  });
  const selected: { name: string; version: string; score: number; additional: number }[] = [];
  while (selected.length < limit && remaining.length) {
    const ranked = remaining
      .map(([name, version, frequency, dependencies], index) => {
        const key = `${name}@${version}`;
        const additional = dependencies.filter((item) => !covered.has(item)).length;
        const downloads = counts.get(key) ?? 0;
        const score =
          40 * Math.min(frequency / 35, 1) +
          30 * Math.min(additional / 15, 1) +
          20 * Math.min(Math.log10(1 + downloads) / 8, 1) +
          (earlier.has(key) ? 10 : 0);
        return { index, name, version, score, additional };
      })
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const best = ranked[0];
    if (!best) break;
    const [pin] = remaining.splice(best.index, 1);
    if (!pin) break;
    const { name, version, score, additional } = best;
    selected.push({ name, version, score: Math.round(score * 100) / 100, additional });
    covered.add(`${name}@${version}`);
    for (const key of pin[3]) covered.add(key);
    for (let i = remaining.length - 1; i >= 0; i--) {
      const candidate = remaining[i];
      if (
        candidate &&
        (candidate[0] === name || pin[3].includes(`${candidate[0]}@${candidate[1]}`))
      )
        remaining.splice(i, 1);
    }
  }
  return selected;
}
