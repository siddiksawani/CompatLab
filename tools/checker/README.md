# CompatLab project checker

With Node.js 22 or newer, run the checker in a project directory. Use the package tarball from the [checker release](https://github.com/siddiksawani/CompatLab/releases/tag/checker-v0.1.0), or build your own from the repository root with `pnpm checker:build` and run `npm pack` inside `tools/checker/dist`.

```sh
npx --package=/path/to/compatlab-0.1.0.tgz compatlab --runtime bun
npx --package=/path/to/compatlab-0.1.0.tgz compatlab pnpm-lock.yaml --runtime deno --mode require --json
```

The checker reads one local file and fetches the same public [catalog](https://compatlab.me/api/v1/project-catalog) for every project. It sends no file contents or package identifiers, starts no remote scans, installs no project dependencies and runs no project code. Your package manager downloads the checker itself. Terminal output and JSON can contain private dependency names. Keep them out of public CI logs.

It selects a single npm v1–3, pnpm v6/v9, text Bun or Yarn Classic/modern lockfile, falling back to package.json. Specify a file if several lockfiles exist. The limits are 4 MiB and 5,000 entries. Use `--no-dev` for npm or pnpm. Bun and Yarn compare the entire lock, including development dependencies. Binary bun.lockb is unsupported.

The default is root import on all available profiles. Choose `--mode require` or filter by `--runtime node`, `bun` or `deno`. Use `--json` for every row. Reports marked earlier used a previous environment. Dependency evidence comes from the named parent installation. Manifest ranges can show a reference only. An unknown result gives no evidence of success or failure. A load is not a functional test.

A completed comparison exits zero even if it finds failures or gaps. Invalid input or unavailable evidence exits one. There is no account, telemetry or project upload.
