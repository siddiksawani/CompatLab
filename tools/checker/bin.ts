import { run } from "./checker";

run(process.argv.slice(2)).then(
  (output) => console.log(output),
  (error: unknown) => {
    console.error("compatlab", error instanceof Error ? error.message : "Comparison failed.");
    process.exitCode = 1;
  },
);
