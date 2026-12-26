import { z } from "zod";

const name = z
  .string()
  .min(1)
  .max(214)
  .regex(/^(?:@[\w.~+-]+\/)?[\w.~+-]+$/);
const version = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[0-9A-Za-z.+-]+$/);
const results = z
  .string()
  .regex(/^[pafiune-]*$/)
  .max(128);
const safeLabel = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[\w .:+-]+$/);

export const peerHeader = "X-CompatLab-Peer-Context";
export const publicIndexSchema = z.strictObject({
  schemaVersion: z.literal(1),
  limited: z.boolean(),
  runtimes: z
    .array(
      z
        .array(z.strictObject({ profileId: safeLabel, runtime: safeLabel }))
        .min(1)
        .max(64),
    )
    .max(2000),
  reports: z
    .array(
      z.strictObject({
        name,
        version,
        id: z.uuid(),
        runtimes: z.int().nonnegative(),
        earlier: z.literal(true).optional(),
        partial: z.literal(true).optional(),
        outcome: z.string().regex(/^[pafiune]$/),
        observed: z.iso.date().nullable(),
        results,
      }),
    )
    .max(2000),
  peers: z
    .array(
      z.tuple([
        z.int().nonnegative(),
        z.int().nonnegative(),
        name,
        z
          .string()
          .min(1)
          .max(256)
          .regex(/^[\x20-\x7e]+$/),
      ]),
    )
    .max(128000)
    .optional(),
  dependencies: z.array(z.tuple([name, version, z.int().nonnegative(), results])).max(5000),
});

export function parsePublicIndex(input: unknown) {
  const index = publicIndexSchema.parse(input);
  const lengths = index.reports.map((report) => {
    const profiles = index.runtimes[report.runtimes];
    if (!profiles || report.results.length !== profiles.length * 2)
      throw new Error("Invalid catalog profile reference.");
    return report.results.length;
  });
  for (const [, , position, codes] of index.dependencies) {
    if (lengths[position] !== codes.length)
      throw new Error("Invalid catalog dependency reference.");
  }
  const seen = new Set<string>();
  for (const [position, slot] of index.peers ?? []) {
    const key = `${position}:${slot}`;
    if (seen.has(key) || index.reports[position]?.results[slot] !== "i")
      throw new Error("Invalid catalog peer reference.");
    seen.add(key);
  }
  return index;
}
