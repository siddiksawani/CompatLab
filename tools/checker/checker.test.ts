import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { run } from "./checker";

const folder = mkdtempSync(join(tmpdir(), "compatlab-checker-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const file = join(folder, "package.json");
writeFileSync(
  file,
  JSON.stringify({
    dependencies: {
      parent: "1.0.0",
      child: "2.0.0",
      "internal-app": "1.0.0",
      unresolved: "^1.0.0",
    },
    devDependencies: { dev: "1.0.0" },
  }),
);
const index = {
  schemaVersion: 1,
  limited: true,
  runtimes: [
    [
      { profileId: "b", runtime: "Bun 1.0.0" },
      { profileId: "n", runtime: "Node.js 22.0.0" },
    ],
  ],
  reports: [
    {
      name: "parent",
      version: "1.0.0",
      id: "12345678-1234-4123-a123-123456789012",
      earlier: true,
      partial: true,
      observed: "2026-12-23",
      outcome: "a",
      runtimes: 0,
      results: "pf-i",
    },
    {
      name: "unresolved",
      version: "1.0.1",
      id: "12345678-1234-4123-a123-123456789013",
      observed: null,
      outcome: "i",
      runtimes: 0,
      results: "----",
    },
  ],
  dependencies: [["child", "2.0.0", 0, "ippi"]],
};
const fetchIndex = () => vi.fn<typeof fetch>(async () => Response.json(index));

it("downloads one fixed catalog and keeps project identifiers local", async () => {
  const request = fetchIndex();
  const output = JSON.parse(
    await run([file, "--runtime", "bun", "--mode", "require", "--json", "--no-dev"], request),
  );
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("https://compatlab.me/api/v1/project-catalog", {
    headers: { "X-CompatLab-Peer-Context": "1" },
    redirect: "error",
    signal: expect.any(AbortSignal),
  });
  expect(output).toMatchObject({
    limited: true,
    summary: { total: 4, exact: 2, withFailures: 1, unmatched: 2 },
    rows: [
      { current: false, complete: false, results: [{ outcome: "fail" }] },
      {
        via: "parent@1.0.0",
        url: expect.stringMatching(/#dependencies$/),
        results: [{ outcome: "pass" }],
      },
      { status: "unknown" },
      { status: "unknown", reference: { version: "1.0.1" } },
    ],
  });
});

it("shows missing profiles, earlier environments and range references separately", async () => {
  const output = await run([file, "--runtime", "deno"], fetchIndex());
  expect(output).toContain("2 of 5 exact matches");
  expect(output).toContain("parent@1.0.0  unknown · earlier environment · partial coverage");
  expect(output).toContain("via parent@1.0.0");
  expect(output).toContain("reference only 1.0.1");
  expect(output).toContain("truncated");
});

it("rejects invalid options and unsupported comparisons before any download", async () => {
  const request = fetchIndex();
  const yarn = join(folder, "yarn.lock");
  writeFileSync(yarn, "# yarn lockfile v1\n");
  for (const args of [
    [file, "--runtime", "java"],
    [file, "--unknown"],
    ["bun.lockb"],
    [file, file],
    [yarn, "--no-dev"],
  ])
    await expect(run(args, request)).rejects.toThrow();
  expect(await run(["--help"], request)).toContain("compatlab");
  expect(request).not.toHaveBeenCalled();
});

it("fails closed on unavailable, oversized or malformed evidence", async () => {
  for (const response of [
    new Response(null, { status: 503 }),
    Response.json({ ...index, schemaVersion: 2 }),
    Response.json({ ...index, dependencies: [["child", "2.0.0", 99, "pppp"]] }),
    new Response(" ".repeat(8 * 1024 * 1024 + 1)),
  ])
    await expect(run([file], async () => response)).rejects.toThrow(/catalog/);
});

it("keeps the private workspace from shadowing the published npx command", async () => {
  const { default: workspace } = await import("../../package.json");
  const { default: checker } = await import("./manifest.json");
  expect(workspace.private).toBe(true);
  expect(workspace.name).not.toBe(checker.name);
  expect(checker).toMatchObject({ name: "compatlab", bin: { compatlab: "compatlab.cjs" } });
  expect(await run(["--help"])).toContain("npx compatlab --runtime bun");
});

it("keeps direct versions and gaps above transitive entries in the terminal", async () => {
  const lock = join(folder, "package-lock.json");
  writeFileSync(
    lock,
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { dependencies: { child: "2.0.0", other: "^1" } },
        "node_modules/parent": { version: "1.0.0" },
        "node_modules/child": { version: "2.0.0" },
        "node_modules/other": { version: "1.0.0" },
      },
    }),
  );
  const output = await run([lock, "--mode", "require"], fetchIndex());
  expect(output).toContain("Direct dependencies · 1 of 2");
  expect(output.indexOf("[direct] child@")).toBeGreaterThan(0);
  expect(output.indexOf("[direct] other@")).toBeGreaterThan(0);
  expect(output.indexOf("[direct] other@")).toBeLessThan(output.indexOf("parent@1.0.0  Bun"));
  const json = JSON.parse(await run([lock, "--json"], fetchIndex()));
  expect(json.direct).toEqual({ total: 2, exact: 1 });
  expect(
    json.rows.filter((r: { direct?: true }) => r.direct).map((r: { name: string }) => r.name),
  ).toEqual(["child", "other"]);
});

it("keeps peer explanations with the observed root and method, including under a failed runtime filter", async () => {
  const fetchPeers = async () => Response.json({ ...index, peers: [[0, 3, "child", "^2"]] });
  const args = [file, "--mode", "require"];
  const data = JSON.parse(await run([...args, "--json"], fetchPeers));
  expect(data.rows[0].peerNotes[0]).toContain(
    "Node.js 22.0.0 reported a missing optional peer during require: child (^2)",
  );
  expect(data.rows[0].peerNotes[0]).toContain("Your file lists it");
  expect(data.rows[1]).not.toHaveProperty("peerNotes");
  const bun = await run([...args, "--runtime", "bun"], fetchPeers);
  expect(bun).toContain("separate failed load is unconfirmed");
  expect(bun).not.toContain("Bun 1.0.0 reported");
  expect(await run([file], fetchPeers)).not.toContain("missing optional peer");
  expect(await run([...args, "--runtime", "deno"], fetchPeers)).not.toContain(
    "missing optional peer",
  );
});

it("rejects peer notes with invalid references, control characters or ambiguous evidence", async () => {
  const peer = [0, 3, "child", "^2"];
  for (const peers of [
    [[0, 0, "child", "*"]],
    [[0, 4, "child", "*"]],
    [[3, 3, "child", "*"]],
    [[0, 3, "child", "x\ny"]],
    [peer, peer],
  ]) {
    await expect(run([file], async () => Response.json({ ...index, peers }))).rejects.toThrow(
      "validate",
    );
  }
});
