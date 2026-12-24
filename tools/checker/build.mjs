import { chmod, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "rolldown";

process.chdir(import.meta.dirname);
await mkdir("dist", { recursive: true });
await build({
  input: "bin.ts",
  platform: "node",
  resolve: { mainFields: ["module", "main"] },
  output: {
    file: "dist/compatlab.cjs",
    format: "cjs",
    banner: "#!/usr/bin/env node",
    minify: true,
  },
});
await chmod("dist/compatlab.cjs", 0o755);
await copyFile("manifest.json", "dist/package.json");
await copyFile("README.md", "dist/README.md");
await copyFile("../../LICENSE", "dist/LICENSE");
const notices = [];
for (const name of ["jsonc-parser", "semver", "yaml", "zod"]) {
  const base = `../../apps/web/node_modules/${name}`;
  const { version } = JSON.parse(await readFile(`${base}/package.json`, "utf8"));
  const license = await readFile(
    base + (name === "jsonc-parser" ? "/LICENSE.md" : "/LICENSE"),
    "utf8",
  );
  notices.push(`${name}@${version}\n${license}`);
}
await writeFile("dist/THIRD_PARTY_NOTICES.txt", notices.join("\n\n"));
for (const file of ["package.json", "README.md", "LICENSE", "THIRD_PARTY_NOTICES.txt"]) {
  await chmod(`dist/${file}`, 0o644);
}
