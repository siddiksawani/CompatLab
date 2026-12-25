# CompatLab

Will the npm versions in your project load on Node.js, Bun and Deno? Check your lockfile against recorded `import` and `require` results. See failures first, follow links to the evidence and find gaps to test in your app.

Run this in your project directory with **Node.js 22 or newer**.

```sh
npx compatlab
```

Planning a migration? Filter by runtime or check CommonJS loading.

```sh
npx compatlab --runtime bun
npx compatlab --runtime deno --mode require
```

The [npm CLI](https://www.npmjs.com/package/compatlab) fetches one public catalog. Your file and dependency names stay local. The checker never installs or runs your project dependencies. It reads npm, pnpm, text Bun and Yarn lockfiles, with `package.json` as a fallback. A range can suggest a version to investigate. Only exact versions count as matches.

[Try the browser checker](https://compatlab.me/scan) · [See example results](https://compatlab.me/scan#example) · [CLI options and limits](tools/checker/README.md) · [Look up one package](https://compatlab.me/)

## Try a report

Suppose you plan to move an Express app to Bun. In the [`express@5.3.0` report](https://compatlab.me/reports/9a5615c8-ec6c-4b1f-8817-d5febb04890c), all eight root loading checks passed on October 12, 2026, on Linux amd64 with glibc.

| Runtime in this report | Root `import` | Root `require` |
| --- | --- | --- |
| Node.js 24.21.0 | Passed | Passed |
| Node.js 26.10.0 | Passed | Passed |
| Bun 1.4.2 | Passed | Passed |
| Deno 2.9.7 | Passed | Passed |

Use the row for your runtime as a starting point. The checks loaded the package root. For an Express migration, the next step is to run your own route and middleware tests on the runtime version you intend to deploy. See the [methodology](https://compatlab.me/methodology) for coverage, install settings and other limits.

## Look up evidence from an agent

Connect a remote MCP client to `https://compatlab.me/mcp` using Streamable HTTP. Try `check_package` with `{"name":"express","version":"5.3.0"}`, then open the returned report or pass its ID to `get_report`. Both tools read existing observations. See the [client setup guide](https://compatlab.me/articles/mcp-npm-compatibility-ai-agents), the [MCP contract](docs/mcp.md) or the [public HTTP API](https://compatlab.me/api).

## Studies and feedback

- [Loading study of 100 npm versions](https://compatlab.me/articles/npm-loading-study-2026-11) covers root and selected subpath loading.
- [Behavior study of 24 selected npm versions](https://compatlab.me/articles/npm-behavior-study-2026-11) adds named API checks and selected upstream suites. Both studies link to their raw data and reproduction instructions.

**Trying Bun or Deno on a real project?** We’re looking for five developers to [share one dependency decision on GitHub](https://github.com/siddiksawani/CompatLab/issues/58). Run `npx compatlab --runtime bun` or [check a lockfile locally](https://compatlab.me/scan). Pick one public package, even if it had no match.

- Which exact version, import path and runtime did you check?
- What did you decide to test or change next? If you used an agent, which step helped or got in the way?

Comments are public. Leave out private package names, project files and raw output.

## How it works

The local engine resolves and prepares public npm artifacts with scripts disabled, seals their dependency tree, and probes them across pinned Node, Bun, and Deno runtimes. The engine CLI supports bounded checks and explicit snapshot reuse or lock-based rebuilds. The worker includes host ownership, capacity reservations, recovery and hostile-code qualification. The PostgreSQL catalog and private control service provide transactional admission, durable leases, authenticated result ingestion and snapshot-local dispatch. The anonymous website supports discovery, explicit scan requests, durable progress, report matrices, evidence and reproduction downloads. SSH operator controls, deployment packaging, encrypted off-host backups, retention and release-qualification gates are included; public admission defaults to disabled. See the [operations runbook](docs/operations.md) and [qualification record](docs/qualification.md). See [website setup](docs/website.md), [reports](docs/reports.md), [orchestration](docs/orchestration.md), [catalog and admission](docs/catalog.md), [worker lifecycle](docs/worker-lifecycle.md), [local execution](docs/probe-execution.md), [preparation](docs/preparation.md), and [runtime profiles](docs/runtime-profiles.md) for limits and prerequisites.

## Development

To build the project checker from source, install the workspace dependencies below, run `pnpm checker:build`, then try `node tools/checker/dist/compatlab.cjs --runtime bun`. The private root package is named `@compatlab/workspace` so `npx compatlab` also works in this checkout.

The separate `pnpm cli` commands below operate the test engine. Only the engine needs the qualified Linux execution environment for running new checks.

[Named assertions and CI artifacts](docs/assertions-and-ci.md) extend the maintainer workflow. Assertions use commit-pinned offline fixtures and separate behavioral evidence. The Linux/runsc CLI can check a pre-publication archive with a distinct source identity and caller-supplied provenance.

The public maintainer section is **coming soon**. Its optional [account implementation](docs/maintainers.md) uses GitHub App login, encrypted OAuth tokens, live repository authority checks, revocation and account quotas, but sign-in and release monitoring stay disabled in this deployment. Public reports remain anonymous.

Use Node.js **24.21.0** from `.node-version` and pnpm **12.8.1** from `package.json`.
The infrastructure tests included in `pnpm check` also require **Python 3.12 or newer**, available as
`python3` on your `PATH`. On macOS, check `python3 --version`: Apple's bundled Python 3.9 lacks the
hashing and archive-filter APIs used by those tests. Install a supported Python separately; keep
the system Python unchanged.

```sh
python3 --version
corepack enable
pnpm install --frozen-lockfile
pnpm check
pnpm cli --help
pnpm cli doctor --json
```

`pnpm check` runs formatting/lint checks, a strict workspace build, test type checking, and unit/CLI and Python infrastructure tests. Build before running the CLI or tests directly. Development checks work on macOS and Linux; a Docker daemon is needed for `doctor`, sandbox tests and the local PostgreSQL test server. See [database qualification](docs/catalog.md#migrations-and-qualification) for the separate integration gate.

`doctor` reports whether a Linux amd64 Docker server has a registered runsc runtime. It returns exit code 1 when prerequisites are missing and never executes package code. Passing it does not qualify a host for untrusted execution. There is no fallback to running packages on the developer's machine.

On a prepared Linux amd64 host with runsc:

```sh
pnpm build
pnpm test:sandbox
```

The smoke test builds a digest-pinned fixture image and checks ESM/CommonJS completion, module failure, fake stdout success, missing results, and abnormal exit. It uses authored fixtures only. CI installs a checksum-pinned gVisor release on a disposable GitHub-hosted runner; that installer is not for development or production machines.

## Repository structure

| Path | Implemented responsibility |
|---|---|
| `tools/checker` | Published `npx compatlab` project checker and local catalog matching |
| `apps/cli` | Prerequisites, checks, CI archives, reproduction, SSH administration and backup encryption |
| `apps/web` | Anonymous discovery, scan requests, durable progress and report pages |
| `packages/engine` | Registry resolution, analysis, planning and bounded probe orchestration |
| `packages/catalog` | PostgreSQL identities, admission, leases, result validation, recovery and cache lookup |
| `packages/contracts` | Canonical vocabulary and bounded completion validation |
| `services/worker` | Preparation, sealed storage, runtime supervision and local evidence storage |
| `services/control` | Private WireGuard-bound worker API and reconciliation |
| `harnesses` | Automatic loading and separate named assertion completion protocols |
| `services/maintainer` | Release reconciliation, comparison and independently retried email |
| `runtime-images` | Digest-pinned minimal runtime image recipe |
| `fixtures` | Authored module/protocol and preparation archive fixtures |
| `infra` | Pinned service packaging, worker provisioning, backup and recovery configuration |
| `scripts` | Containment, corpus, deployment and recovery qualification |
| `docs` | Architecture, delivery sequence, research, and decision records |

## Delivery and contribution

The [fourteen-PR delivery plan](docs/delivery-plan.md) covers the public MVP and gated maintainer workflows. The [architecture plan](docs/compatlab-build-plan.md), [PRD v1.1](compatlab_product_requirements_v1.1.md), and [research notes](docs/research-notes.md) define the design. The [original PRD](docs/archive/compatlab_product_requirements_v1.md) is preserved as historical reference.

All project changes use feature branches and pull requests. See [CONTRIBUTING.md](CONTRIBUTING.md) for checks and review expectations, and [SECURITY.md](SECURITY.md) for reporting security issues. The repository is maintained by [siddiksawani](https://github.com/siddiksawani) and licensed under [MIT](LICENSE).

For operating the public site, see [production operations](docs/production-operations.md) and [search discovery](docs/search-discovery.md). The deferred maintainer release-monitoring workflow is described in [monitoring and deployment](docs/monitoring.md).
