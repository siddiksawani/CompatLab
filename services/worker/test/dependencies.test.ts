import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { inspectTree } from "../src/preparation/files.js";
import { installedDependencies } from "../src/remote/work.js";

let workspace: string;
beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), "compatlab-dependencies-"));
});
afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});
async function install(name: string, manifest: string) {
  const directory = join(workspace, "node_modules", name);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "package.json"), manifest);
  await writeFile(join(directory, "index.js"), "throw new Error('must not run on the host');");
}

it("reads bounded dependency manifests without following links or loading code", async () => {
  const names = ["parent", "first", "@scope/second", "oversized", "malformed", "linked"];
  for (const name of names) await install(name, JSON.stringify({ name, version: "1.0.0" }));
  await writeFile(
    join(workspace, "node_modules/oversized/package.json"),
    JSON.stringify({ name: "oversized", version: "1.0.0", readme: "x".repeat(300_000) }),
  );
  await writeFile(join(workspace, "node_modules/malformed/package.json"), "{");
  await rm(join(workspace, "node_modules/linked/package.json"));
  await symlink("../first/package.json", join(workspace, "node_modules/linked/package.json"));
  const installed = names.map((name) => `node_modules/${name}`);
  expect(
    await installedDependencies({
      workspace,
      installed,
      tree: await inspectTree(workspace),
      artifact: {
        name: "parent",
        version: "1.0.0",
        integrity: "",
        tarballUrl: "",
        manifest: {},
        observedTags: {},
      },
      lock: {
        digest: "",

        dependencies: installed.map((location) => ({
          location,
          version: "1.0.0",
          integrity: "sha512-fixture",
          bundled: false,
          optional: false,
          hasInstallScript: false,
        })),
      },
    }),
  ).toEqual([
    { name: "first", version: "1.0.0" },
    { name: "@scope/second", version: "1.0.0" },
  ]);
});
