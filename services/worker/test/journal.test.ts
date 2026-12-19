import { randomUUID } from "node:crypto";
import { MAX_BATCH_BYTES, type ProbeInput } from "@compatlab/contracts";
import { expect, it } from "vitest";
import { ProbeJournal } from "../src/runtime/journal.js";

const input: ProbeInput = {
  schemaVersion: 2,
  probeId: randomUUID(),
  mode: "esm",
  group: "subpaths",
  entries: ["x/a", "x/b", "x/c"],
  startIndex: 1,
};
const header = [3, input.probeId, input.mode, input.group, 1];
const item = { index: 1, outcome: "pass", valueType: "object", resolvedTo: null, durationMs: 7 };
const next = { ...item, index: 2 };
function encode(...records: unknown[]) {
  return Buffer.from(records.map((r) => `${JSON.stringify(r)}\n`).join(""));
}
it("recovers complete observations and the last active index across torn writes", () => {
  const journal = new ProbeJournal(input);
  const first = encode(header, 1, item, 2);
  const bytes = encode(header, 1, item, 2, next, true);
  const partial = journal.read(bytes.subarray(0, first.length + 8));
  expect(partial).toMatchObject({ completed: false, observations: [item], activeIndex: 2 });
  expect(journal.read(bytes.subarray(0, -1), true)?.completed).toBe(false);
  expect(journal.read(bytes, true)).toMatchObject({
    completed: true,
    observations: [item, next],
    activeIndex: null,
  });
  expect(partial?.observations).toHaveLength(1);
  expect(() => journal.read(first)).toThrow();
});
it("rejects rewritten history, invalid transitions, identities and limits", () => {
  const journal = new ProbeJournal(input);
  journal.read(encode(header, 1, item));
  expect(() => journal.read(encode(header, 1, { ...item, durationMs: 8 }))).toThrow();
  for (const bytes of [
    Buffer.alloc(0),
    Buffer.alloc(MAX_BATCH_BYTES + 1),
    encode([3, randomUUID(), "esm", "subpaths", 1]),
    encode(header, 0),
    encode(header, 1, 1),
    encode(header, item),
    encode(header, 1, next),
    encode(header, 1, { ...item, extra: 1 }),
    encode(header, true),
    encode(header, 1, item, 2, next, true, 1),
  ])
    expect(() => new ProbeJournal(input).read(bytes, true)).toThrow();
});
it("accepts a maximum batch in order, without re-decoding the same records", () => {
  const batch = { ...input, entries: Array(512).fill("x/a"), startIndex: 0 };
  const journal = new ProbeJournal(batch);
  const bytes = encode(
    [3, input.probeId, "esm", "subpaths", 0],
    ...batch.entries.flatMap((_, index) => [index, { ...item, index }]),
    true,
  );
  for (let n = 0; n < bytes.length; n += 331) journal.read(bytes.subarray(0, n));
  expect(journal.read(bytes, true)?.observations).toHaveLength(512);
});
