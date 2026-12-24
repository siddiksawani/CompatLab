const earlierGuides = [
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
  publishedAt: "2026-12-19",
}));

const loadingGuides = [
  {
    name: "@deepseek-ai/dsh-client-store",
    version: "0.4.0-alpha.1",
    slug: "dsh-client-store-missing-zustand-immer",
    title: "Why dsh-client-store cannot find zustand or immer",
    description:
      "Trace a DeepSeek client store import failure across adjacent alpha builds and reproduce the missing dependencies outside the workspace.",
    symptom:
      "A clean install succeeds, then loading the client store fails on zustand/vanilla. Adding Zustand can expose a second missing import for Immer. Check the package that consumers install, since a workspace can supply both by accident.",
    evidence:
      "On Linux x64, 0.1.5-alpha.1 passed all eight root checks. Both 0.1.5-alpha.2 and 0.4.0-alpha.1 failed all eight across Node.js 24.21.0 and 26.10.0, Bun 1.4.2 and Deno 2.9.7. The overall report stays inconclusive because the src wildcard was outside coverage. Some failures lacked a diagnostic.",
    report: "69035f04-3b19-436c-b539-95cac2e9910f",
    inspect:
      "Run npm ls @deepseek-ai/dsh-client-store zustand immer @deepseek-ai/cordis in a clean consumer. In separate copies of the 0.4.0-alpha.1 package we kept Cordis 4.2.2-alpha.3 fixed and restored the two development dependencies to the packed runtime manifest, one at a time and together. Install scripts stayed off.",
    sample: `import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const name = "@deepseek-ai/dsh-client-store";
for (const load of [() => import(name), () => require(name)]) {
  try {
    console.log(Object.keys(await load()));
  } catch (error) {
    console.error(error.code, error.message);
    process.exitCode = 1;
  }
}`,
    interpret:
      "Each single-dependency control still failed on the other import. With zustand 4.5.7 and immer 10.2.0 together, all eight probes exposed five exports. For a standalone consumer, test both dependencies in isolation or pin a build you have validated. For publishers, test the packed artifact outside the workspace. The check says nothing about launching the web client.",
    source:
      "https://github.com/deepseek-ai/deepseek-harness/discussions/8548#discussioncomment-20683132",
    reference: "the adjacent-release comparison and packing experiment",
  },
  {
    name: "@mux/ai",
    version: "0.74.0",
    slug: "mux-ai-cannot-find-workflow",
    title: "Why @mux/ai/workflows cannot find workflow",
    description:
      "Compare the Mux AI root, workflows and primitives imports on the same lockfile with and without workflow installed.",
    symptom:
      "Upgrading Mux AI can make the root import fail before any workflow starts. An optional peer may still be required by an entry point that your app loads.",
    evidence:
      "On Linux x64, the root and /workflows imports failed without workflow. The /primitives import loaded. With workflow 5.2.0 all three loaded. The same check passed without that addition on @mux/ai 0.26.0. The results agreed on Node.js 24.22.3 and 26.14.0, Bun 1.4.5 and Deno 2.9.7.",
    study:
      "https://github.com/siddiksawani/CompatLab/blob/0292fd3171d9011a7718f5a09ee168441be066c9/docs/studies/mux-workflow-peer-2026-12/README.md",
    inspect:
      "Check npm ls @mux/ai workflow in the workspace that actually runs the code. Start with a clean 0.74.0 install and compare a second copy with workflow@5.2.0 added directly. Use the frozen lockfiles to repeat the exact dependency graphs.",
    sample: `import { argv } from "node:process";
const path = argv[2] ?? "@mux/ai";
const entry = await import(path);
console.log(path, Object.keys(entry));`,
    interpret:
      "Run node check.mjs @mux/ai, node check.mjs @mux/ai/workflows and node check.mjs @mux/ai/primitives separately. Repeat with your target runtime. If only the first two need the peer, declare a compatible version for those paths. Use /primitives only when it exports the API you need. A visible function still needs a real call in your application.",
    source: "https://github.com/muxinc/ai/issues/364",
    reference: "the Mux AI workflow peer discussion",
  },
  {
    name: "@pascal-app/ifc-converter",
    version: "1.1.6",
    slug: "pascal-ifc-converter-module-not-found",
    title: "ERR_MODULE_NOT_FOUND for beam-geometry or guid in Pascal IFC",
    description:
      "Compare the published IFC converter root and /export entry points on Node.js, Bun and Deno and check the relative imports in the npm tarball.",
    symptom:
      "A converter import can fail on ./beam-geometry or ./guid even when the corresponding JavaScript file exists. The exact relative specifier emitted in the published build matters.",
    evidence:
      "On Linux x64, Node.js 24.21.0 and 26.10.0 and Deno 2.9.7 reported ERR_MODULE_NOT_FOUND for both ESM imports. Bun 1.4.2 loaded both from the same installed files. The root stopped at ./beam-geometry and /export at ./guid.",
    study:
      "https://github.com/siddiksawani/CompatLab/blob/d091a4af953ded0c97c04881eb78d7c7cc403acf/docs/studies/pascal-ifc-2026-12/README.md",
    inspect:
      "Check npm ls @pascal-app/ifc-converter and inspect the JavaScript in the installed artifact. Version 1.1.6 included both .js files but referenced them without the extension. A change in the source repository cannot update a tarball that was already published.",
    sample: `import { argv } from "node:process";
const entry = argv[2] === "export"
  ? "@pascal-app/ifc-converter/export"
  : "@pascal-app/ifc-converter";
await import(entry);
console.log("Loaded", entry);`,
    interpret:
      "Run node check.mjs and node check.mjs export in separate processes. Repeat on the runtime you deploy. Look for the extension rewrite in a candidate release, then rerun both commands on its published files before upgrading. Check an actual IFC conversion separately.",
    source: "https://github.com/pascalorg/editor/pull/1346",
    reference: "the merged Pascal change",
  },
  {
    name: "preact",
    version: "11.3.0",
    slug: "preact-compat-server-missing-render-to-string",
    title: "preact/compat/server cannot find preact-render-to-string",
    description:
      "Check the server renderer peer separately from the Preact root import and test a minimal server-rendered element.",
    symptom:
      "Client code loads Preact, then a server build fails while importing preact/compat/server. The server entry can reach a renderer that the client never needs.",
    evidence:
      "The root passed all eight import and require checks on Node.js 24.21.0 and 26.10.0, Bun 1.4.2 and Deno 2.9.7. Both compat/server and compat/server.browser had missing-peer diagnostics for preact-render-to-string. Other failed cells had no captured message, so their cause remains open.",
    report: "18d88eaa-3db1-48ea-9af2-06b5bdd250b8",
    inspect:
      "Run npm ls preact preact-render-to-string in the deployed server workspace. Preact 11.3.0 declares the renderer as an optional peer with range >=6.7.0. Check whether the final install omitted development dependencies or only the client workspace has the renderer.",
    sample: `import { h } from "preact";
import { renderToString } from "preact/compat/server";
console.log(renderToString(h("strong", null, "ready")));`,
    interpret:
      "If your server uses this path, declare a compatible renderer in the workspace that ships it. Repeat the check after a clean install and look for a strong element containing ready. If it works in isolation, compare your server bundle’s aliases and external dependencies with the installed paths.",
    source: "https://preactjs.com/guide/v11/server-side-rendering/",
    reference: "Preact’s server rendering guide",
  },
  {
    name: "@convex-dev/agent",
    version: "0.7.14",
    slug: "convex-agent-test-import-meta-glob",
    title: "Why @convex-dev/agent/test fails on import.meta.glob or type stripping",
    description:
      "Distinguish a test-only TypeScript entry from the Convex agent runtime and its separate React peer requirement.",
    symptom:
      "The agent loads, yet importing its test helper directly raises ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING or says import.meta.glob is not a function. First identify which entry your test runner actually evaluates.",
    evidence:
      "All eight root checks passed. The /test entry failed on both import and require. Node.js 24.21.0 and 26.10.0 and Deno 2.9.7 reported unsupported type stripping under node_modules. Bun 1.4.2 reached a call to import.meta.glob. The separate /react path also had missing React peer diagnostics.",
    report: "0f531562-363a-40f0-a36c-64c71a1e985f",
    inspect:
      "Run npm ls @convex-dev/agent and check where your application imports /test. Inspect that export in the installed package manifest. Look for TypeScript source and a glob transform in your test pipeline. If your error names react, investigate /react separately.",
    sample: `import { argv } from "node:process";
const path = argv[2] === "test"
  ? "@convex-dev/agent/test"
  : "@convex-dev/agent";
await import(path);
console.log("Loaded", path);`,
    interpret:
      "Compare node check.mjs with node check.mjs test. Keep test helpers out of the application entry. In a Vite-based suite, check whether the runner transforms that dependency or loads it externally without processing its TypeScript and glob expression. Repeat the import inside the configured suite before drawing a conclusion about the agent itself.",
    source: "https://vite.dev/guide/features.html#glob-import",
    reference: "Vite’s glob import transformation",
  },
].map((guide) => ({ ...guide, publishedAt: "2026-12-24" }));

export const guides = [...loadingGuides, ...earlierGuides].map((guide) => ({
  ...guide,
  path: `/articles/${guide.slug}`,
  author: "CompatLab",
}));
