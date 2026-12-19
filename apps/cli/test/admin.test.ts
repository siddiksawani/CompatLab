import type { IndexNowRunOptions, IndexNowRunResult } from "@compatlab/catalog";
import { expect, it, vi } from "vitest";
import { runAdmin } from "../src/admin.js";

it("requires reasons before attempting mutations and rejects unknown commands", async () => {
  const io = { stdout: vi.fn(), stderr: vi.fn() };
  expect(await runAdmin(["pause"], io)).toBe(2);
  expect(await runAdmin(["constructor"], io)).toBe(2);
  expect(
    await runAdmin(["worker-drain", "bad", "--extra", "value", "--reason", "fixture"], io),
  ).toBe(2);
  expect(await runAdmin(["--help"], io)).toBe(0);
  expect(io.stdout).toHaveBeenCalledWith(expect.stringContaining("ADMIN_DATABASE_URL_FILE"));
});

it("runs IndexNow without database access and rejects misplaced flags", async () => {
  const io = { stdout: vi.fn(), stderr: vi.fn() };
  const calls: IndexNowRunOptions[] = [];
  const result = (options: IndexNowRunOptions): IndexNowRunResult => ({
    origin: options.origin ?? "https://compatlab.me",
    statePath: options.statePath,
    mode: options.full ? "full" : "changed",
    dryRun: options.dryRun ?? false,
    total: 1,
    changed: 1,
    removed: 0,
    submitted: 1,
    batches: [{ count: 1, status: 200 }],
    stateUpdated: true,
  });
  const indexnow = vi.fn(async (options: IndexNowRunOptions) => {
    calls.push(options);
    return result(options);
  });
  const previous = process.env.PUBLIC_ORIGIN;
  delete process.env.PUBLIC_ORIGIN;
  try {
    expect(
      await runAdmin(
        [
          "indexnow",
          "--dry-run",
          "--full",
          "--state",
          "/tmp/indexnow-urls.json",
          "--origin",
          "https://staging.example",
        ],
        io,
        { indexnow },
      ),
    ).toBe(0);
    expect(calls[0]).toEqual({
      statePath: "/tmp/indexnow-urls.json",
      origin: "https://staging.example",
      full: true,
      dryRun: true,
    });
    expect(io.stdout).toHaveBeenCalledWith(expect.stringContaining('"submitted": 1'));

    expect(await runAdmin(["indexnow"], io, { indexnow })).toBe(0);
    expect(calls[1]).toEqual({
      statePath: "/var/lib/compatlab-deploy/indexnow-urls.json",
      origin: "https://compatlab.me",
    });
    process.env.PUBLIC_ORIGIN = "https://preview.example";
    expect(await runAdmin(["indexnow"], io, { indexnow })).toBe(0);
    expect(calls[2]?.origin).toBe("https://preview.example");
  } finally {
    if (previous === undefined) delete process.env.PUBLIC_ORIGIN;
    else process.env.PUBLIC_ORIGIN = previous;
  }

  expect(await runAdmin(["status", "--full", "--reason", "fixture"], io)).toBe(2);
  expect(await runAdmin(["indexnow", "extra"], io)).toBe(2);
  expect(await runAdmin(["indexnow", "--state", " "], io)).toBe(2);

  const failing = vi.fn(async () => {
    throw new Error("IndexNow rejected 2 URLs with HTTP 429 (retry after 600).");
  });
  expect(await runAdmin(["indexnow"], io, { indexnow: failing })).toBe(3);
  expect(io.stderr).toHaveBeenCalledWith(
    "IndexNow rejected 2 URLs with HTTP 429 (retry after 600).\n",
  );
});
