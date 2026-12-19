export const guides = [
  {
    name: "sharp",
    version: "0.35.6",
    slug: "sharp-could-not-load-linux",
    title: "Why sharp loads locally but fails on Linux",
    description:
      "Check the CPU, libc and optional binaries in the deployed image, then exercise sharp with a tiny image that needs no files.",
    symptom:
      "If the error says “Could not load the sharp module” before a resize starts, check the environment where the process actually runs. A Mac install copied to a Linux container can contain the wrong binary even when the JavaScript versions match.",
    evidence:
      "The recorded Linux x64 glibc checks loaded sharp. That leaves other targets open, including Alpine Linux with musl and ARM64 deployments.",
    report: "fd3d754f-4d1c-46fd-86a5-7f40da6e443c",
    inspect:
      "In the final container, run uname -m and ldd --version where available. Compare those with the build stage. For an npm install, run npm ls sharp --all and check the installed @img packages for the target platform. Check whether the build omitted optional dependencies or bundled only JavaScript.",
    sample: `import sharp from "sharp";
const { info } = await sharp({
  create: { width: 2, height: 2, channels: 3, background: "red" }
}).resize(1, 1).png().toBuffer({ resolveWithObject: true });
console.log(info.format, info.width, info.height);`,
    interpret:
      "Expect png 1 1. If import fails, install for the target OS, CPU and libc with optional dependencies present. Keep the lockfile and compare the install logs. If this passes but your image fails, try a small fixture of the same input format and check which codecs the deployment includes.",
    source: "https://sharp.pixelplumbing.com/install/",
    reference: "sharp installation and cross-platform guidance",
  },
  {
    name: "better-sqlite3",
    version: "13.2.0",
    slug: "better-sqlite3-bindings-file",
    title: "better-sqlite3 imports, then cannot locate its bindings file",
    description:
      "Separate JavaScript loading, native binding initialization and database path errors with an in-memory query.",
    symptom:
      "The import can succeed before the first database constructor looks for a compiled addon. If the stack mentions “Could not locate the bindings file”, start with the deployed package and runtime. Changing a production database path cannot supply a missing binary.",
    evidence:
      "The loading report passed. The probe never opened a database, so the constructor is the next useful check.",
    report: "c9044fad-ea04-45fb-9137-d41cfb9f019b",
    inspect:
      "Check npm ls better-sqlite3 in the final image. Compare the runtime version and architecture with the environment that installed dependencies. Check build logs for skipped lifecycle steps or a missing prebuild. A bundler may also leave the .node file out of its output.",
    sample: `import Database from "better-sqlite3";
const db = new Database(":memory:");
try {
  console.log(db.prepare("SELECT 42 AS answer").get().answer);
} finally {
  db.close();
}`,
    interpret:
      "Expect 42. A missing file points to installation or packaging. An ABI error points to a binary built for another runtime. Rebuild only a reviewed dependency in a matching build environment. If the in-memory query works, check the real database directory, its permissions and the path seen by the deployed process.",
    source: "https://github.com/WiseLibs/better-sqlite3/blob/master/docs/troubleshooting.md",
    reference: "better-sqlite3 troubleshooting notes",
  },
  {
    name: "axios",
    version: "1.22.0",
    slug: "axios-imports-but-requests-fail",
    title: "Axios imports but requests fail on Bun or Deno",
    description:
      "Use a loopback request to isolate an adapter, proxy or runtime permission problem before testing a remote API.",
    symptom:
      "If the error arrives only after axios.get(), the module has already loaded. Record the error code and whether a response exists. A response with an HTTP status gives a different lead from a connection failure.",
    evidence:
      "The recorded root checks loaded Axios. The overall report is inconclusive because some export paths were outside the checks. None of the probes sent an HTTP request.",
    report: "bebefdd4-9aaf-454c-ad7d-33d8c2cd7dcf",
    inspect:
      "Use a local service with a known GET /health response on port 3000. Confirm the URL from inside the same container. In a container, 127.0.0.1 refers to that container. For Deno, check that your process has permission to connect to the specific host and port.",
    sample: `import axios from "axios";
try {
  const res = await axios.get("http://127.0.0.1:3000/health", {
    timeout: 2000, signal: AbortSignal.timeout(3000)
  });
  console.log(res.status);
} catch (error) {
  console.log(error.code, error.response?.status);
}`,
    interpret:
      "Expect the status from your health endpoint. If a direct request works but Axios fails, compare your configured adapter and proxy settings. If only the remote URL fails, check DNS, certificates and the destination allowlist. Keep authorization headers and response bodies out of diagnostic logs.",
    source: "https://axios-http.com/docs/cancellation",
    reference: "Axios cancellation and timeout guidance",
  },
  {
    name: "zod",
    version: "4.6.7",
    slug: "zod-subpath-imports",
    title: "Zod loads but a subpath import fails",
    description:
      "Compare your exact Zod entry point with the root and test the validation result your application expects.",
    symptom:
      "A successful import from zod says little about a different path produced by a framework or a bundler. If you see ERR_PACKAGE_PATH_NOT_EXPORTED, copy the specifier from the failing built file and identify which package issued that import.",
    evidence:
      "The recorded root imports passed. Wildcard exports leave some paths untested, so the report remains inconclusive. Check the list of observed entries for your precise path.",
    report: "042e8045-7a10-4885-ac94-0dd7d4e24903",
    inspect:
      "Run npm ls zod --all in the application workspace. A dependency may resolve a different copy. Compare the requested path with the public exports for that version. Run the example first as written, then change only the import to the path your application uses.",
    sample: `import { z } from "zod";
const input = z.object({ count: z.number() });
console.log(input.safeParse({ count: 2 }).success);
const invalid = input.safeParse({ count: "2" });
if (!invalid.success) console.log(invalid.error.issues[0].path);`,
    interpret:
      "The first result should be true. The second should identify count. If only the changed import fails, use a public entry point supported by that exact release. If both load, compare the schema, input types and coercion rules before changing runtimes.",
    source: "https://zod.dev/basics",
    reference: "Zod parsing and error handling",
  },
].map((guide) => ({
  ...guide,
  path: `/articles/${guide.slug}`,
  publishedAt: "2026-12-19",
  author: "CompatLab",
}));
