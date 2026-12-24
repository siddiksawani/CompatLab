import { readFile } from "node:fs/promises";
import { openCatalog, prioritizeCoverage, watchReleases } from "../packages/catalog/dist/index.js";

const config = await readFile("/etc/compatlab/web.env", "utf8");
const matrix = config.match(/^PUBLIC_MATRIX_ID=([0-9a-f-]{36})$/m)?.[1];
if (!matrix) throw new Error("Missing active production matrix.");
const catalog = openCatalog((await readFile("/etc/compatlab/operator-url", "utf8")).trim());
try {
  const result = await watchReleases(catalog.db, matrix);
  console.log(JSON.stringify(result));
  if (!result.paused) {
    const ranked = await prioritizeCoverage(catalog.db, matrix);
    console.log(JSON.stringify({ ranked }));
  }
  if (result.failed.length) process.exitCode = 1;
} catch {
  console.error("Release watch failed. Check coverage status and database availability.");
  process.exitCode = 1;
} finally {
  await catalog.close();
}
