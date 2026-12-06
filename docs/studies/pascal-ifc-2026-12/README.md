# Pascal IFC converter npm import baseline

On December 6, 2026, CompatLab installed the published `@pascal-app/ifc-converter@1.1.6` tarball and checked its two ESM entry points separately on Linux amd64. The npm registry still listed `1.1.6` as latest. It was published on November 17 UTC and predates the merged extension rewrite. [Registry metadata](https://registry.npmjs.org/@pascal-app%2Fifc-converter) · [Upstream issue](https://github.com/pascalorg/editor/issues/1285) · [Merged fix](https://github.com/pascalorg/editor/pull/1346)

| Runtime | Root import | `/export` import |
| --- | --- | --- |
| Node.js 24.21.0 | `ERR_MODULE_NOT_FOUND` | `ERR_MODULE_NOT_FOUND` |
| Node.js 26.10.0 | `ERR_MODULE_NOT_FOUND` | `ERR_MODULE_NOT_FOUND` |
| Bun 1.4.2 | Loaded | Loaded |
| Deno 2.9.7 | `ERR_MODULE_NOT_FOUND` | `ERR_MODULE_NOT_FOUND` |

On Node and Deno, the root reached `dist/index.js` and failed on its relative `./beam-geometry` import. The `/export` entry reached `dist/export/index.js` and failed on `./guid`. Both `.js` targets are present in the tarball. Both Bun imports completed on the same dependency snapshot.

The runtime sandboxes used gVisor with networking disabled. npm lifecycle scripts were disabled during preparation. Deno used the shared installed `node_modules` in manual mode with cached-only resolution. The checks cover ESM loading. IFC conversion and TypeScript declaration resolution still need their own tests.

The pinned images and observed errors are in [results.json](results.json). The frozen [npm lockfile](package-lock.json) records the exact dependency versions. The successful [CI run](https://github.com/siddiksawani/CompatLab/actions/runs/47674465772) also contains the full CompatLab report artifact.

The follow-up is to repeat these entry-point checks against the first npm version containing the merged fix.
