import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildRuntimeImages, hostedWorkerCapabilities } from "../services/worker/dist/index.js";

const directory = process.argv[2];
if (!directory) throw new Error("Pass an existing private export directory.");
const images = await buildRuntimeImages();
for (const [index, image] of images.entries())
  await writeFile(join(directory, `runtime-${index}.json`), JSON.stringify(image, null, 2), {
    mode: 0o600,
    flag: "wx",
  });
await writeFile(
  join(directory, "worker-capabilities.json"),
  JSON.stringify(
    {
      capacity: 2,
      capabilities: hostedWorkerCapabilities(images),
    },
    null,
    2,
  ),
  { mode: 0o600, flag: "wx" },
);
