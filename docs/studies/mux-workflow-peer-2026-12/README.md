# Mux AI imports with and without the `workflow` peer

On December 7, 2026, CompatLab compared three npm installs using the published Mux AI artifacts. The results were identical on Node.js 24.22.3 and 26.14.0, Bun 1.4.5, and Deno 2.9.7. [Mux AI issue #364](https://github.com/muxinc/ai/issues/364)

| npm install | Root | `/workflows` | `/primitives` |
| --- | --- | --- | --- |
| `@mux/ai@0.26.0` | Loaded | Loaded | Loaded |
| `@mux/ai@0.74.0` | Missing `workflow` | Missing `workflow` | Loaded |
| `@mux/ai@0.74.0` + `workflow@5.2.0` | Loaded | Loaded | Loaded |

Every missing-peer check returned `ERR_MODULE_NOT_FOUND` and named `workflow`. The published `0.74.0` manifest marks `workflow` as optional with range `>=4.2.4`. Its root and `/workflows` bundles statically import it. `/primitives` only imports it dynamically. [Published npm manifest](https://registry.npmjs.org/@mux%2Fai/0.74.0) · [Change that introduced the static import](https://github.com/muxinc/ai/pull/214)

With the peer installed, `generateChapters`, `generateEmbeddings` and `getSummaryAndTags` were present as functions on both the root `workflows` namespace and the `/workflows` subpath. The checks ended at import and export inspection. They used placeholder Mux credentials and made no API calls. Direct execution outside Workflow DevKit remains a separate question.

## Method and evidence

The run generated fresh locks with npm 11.19.1 in a disposable Linux amd64 environment. The peer case started with the base lock. All 61 existing locked dependency paths retained their versions and integrity hashes. The base installed 37 packages and the peer case installed 421 in this environment. npm lifecycle scripts were disabled. Each ESM import ran in a fresh gVisor sandbox with networking disabled and the installed workspace mounted read-only. All four runtimes used the npm dependency tree for each case. Their own package installers and macOS were outside the run.

[Raw observations and runtime image digests](results.json) · [CI run](https://github.com/siddiksawani/CompatLab/actions/runs/47756621607)

The frozen test inputs are in [legacy](legacy), [base](base), and [peer](peer). Each includes a manifest and an npm lockfile. To replay one case, use `npm ci --ignore-scripts --no-audit --no-fund` in that directory and try each of the three ESM specifiers separately in your test environment. [CI harness](run.py)
