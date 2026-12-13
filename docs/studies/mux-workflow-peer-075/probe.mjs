import { writeFileSync } from "node:fs";

const specifier = process.argv[2];
const names = ["generateChapters", "generateEmbeddings", "getSummaryAndTags"];
let result;
try {
  const loaded = await import(specifier);
  const exports = specifier === "@mux/ai" ? loaded.workflows : loaded;
  result = {
    specifier,
    outcome: "loaded",
    exportTypes: specifier === "@mux/ai/primitives"
      ? {}
      : Object.fromEntries(names.map((name) => [name, typeof exports?.[name]])),
  };
} catch (error) {
  result = {
    specifier,
    outcome: "import_error",
    error: { code: error.code ?? null, message: String(error.message ?? error).slice(0, 2048) },
  };
}
writeFileSync("/observation.json", JSON.stringify(result));
