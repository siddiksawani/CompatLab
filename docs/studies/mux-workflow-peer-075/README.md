# Does Mux AI 0.75.0 still need workflow to import?

On December 13, 2026 the root and `@mux/ai/workflows` ESM imports failed with a missing `workflow` on all four profiles without the peer. Both loaded with `workflow@5.2.0`. The `/primitives` entry loaded either way. All three entries loaded in the 0.26.0 control.

| Exact version | Additional peer | Root | /workflows | /primitives |
| --- | --- | --- | --- | --- |
| 0.26.0 | None | 4 loaded | 4 loaded | 4 loaded |
| 0.75.0 | None | 4 missing workflow | 4 missing workflow | 4 loaded |
| 0.75.0 | workflow 5.2.0 | 4 loaded | 4 loaded | 4 loaded |

Each import ran separately on Linux amd64 in network-disabled gVisor using Node.js 24.22.3 and 26.14.0, Bun 1.4.5 and Deno 2.9.7. Each install used the same dependency tree across runtimes. Adding the peer kept every existing lockfile path at its original version and integrity. Newly installed transitive dependencies can also affect loading. The probes inspect exports without calling the functions or contacting Mux.

[Raw observations](results.json) · [Control lock](legacy/package-lock.json) · [Without peer](base/package-lock.json) · [With peer](peer/package-lock.json) · [Runner](run.py) · [Run](https://github.com/siddiksawani/CompatLab/actions/runs/49083149481) · [Earlier 0.74.0 check](../mux-workflow-peer-2026-12/README.md)
