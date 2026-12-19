import {
  loadObservationSchema,
  MAX_BATCH_BYTES,
  type ProbeCheckpoint,
  type ProbeInput,
  parseBoundedJson,
} from "@compatlab/contracts";

// Re-read the bounded prefix to detect rewrites, but decode only complete new records.
// A partial tail is never a completion marker or a source of progress.
export class ProbeJournal {
  private previous: Buffer = Buffer.alloc(0);
  private offset = 0;
  private current: ProbeCheckpoint | null = null;

  constructor(private readonly input: ProbeInput) {}

  read(bytes: Buffer, final = false): ProbeCheckpoint | null {
    if (
      bytes.length > MAX_BATCH_BYTES ||
      !bytes.subarray(0, this.previous.length).equals(this.previous)
    )
      throw new TypeError("Invalid journal size or changed history.");
    let cursor = this.offset;
    let state = this.current
      ? { ...this.current, observations: [...this.current.observations] }
      : null;
    const { probeId, mode, group, startIndex, entries } = this.input;
    while (cursor < bytes.length) {
      if (state?.completed) throw new TypeError("Unexpected data after completion.");
      const end = bytes.indexOf(10, cursor);
      if (end < 0) break;
      const record = parseBoundedJson(bytes.subarray(cursor, end), MAX_BATCH_BYTES, 8);
      cursor = end + 1;
      if (!state) {
        if (
          group !== "subpaths" ||
          !Array.isArray(record) ||
          record.length !== 5 ||
          record[0] !== 3 ||
          record[1] !== probeId ||
          record[2] !== mode ||
          record[3] !== group ||
          record[4] !== startIndex
        )
          throw new TypeError("Invalid journal identity.");
        state = {
          schemaVersion: 2,
          probeId,
          mode,
          group,
          completed: false,
          activeIndex: null,
          observations: [],
        };
        continue;
      }
      const next = startIndex + state.observations.length;
      if (state.activeIndex !== null) {
        const observation = loadObservationSchema.parse(record);
        if (observation.index !== state.activeIndex) throw new TypeError("Unexpected observation.");
        state.observations.push(observation);
        state.activeIndex = null;
      } else if (record === true && next === entries.length) state.completed = true;
      else if (record === next && next < entries.length) state.activeIndex = next;
      else throw new TypeError("Invalid journal transition.");
    }
    if (final && !state) throw new TypeError("Missing journal header.");
    this.previous = bytes;
    this.offset = cursor;
    this.current = state;
    return state;
  }
}
