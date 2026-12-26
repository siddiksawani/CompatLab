# CompatLab project checker

Check which exact npm versions in your lockfile have loaded on Node.js, Bun and Deno. Run this in your project directory with Node.js 22 or newer.

```sh
npx compatlab
```

## Check a migration

```sh
npx compatlab --runtime bun
npx compatlab --runtime deno --mode require
npx compatlab pnpm-lock.yaml --runtime node --json
```

The output lists observed failures first and links to the reports. An exact match means evidence exists for that version. Check the outcome for the runtime and loading mode you use. Unmatched dependencies still need testing.

[Check a file in your browser](https://compatlab.me/scan) · [Try a public example](https://compatlab.me/scan#example) · [How the tests work](https://compatlab.me/methodology)

## Direct dependencies

The terminal prioritizes declared runtime and optional entries before other matches and gaps. Dev-only entries stay in the overall comparison unless filtered. JSON adds a direct summary and marks identified rows with `direct: true`. The checker uses package.json, npm v2/v3 and Bun root declarations, or all pnpm importers. Yarn and npm v1 comparisons keep whole-file results without inferring direct dependencies from package placement.

## Missing optional peers

A package may install without a peer and still need it for a particular import or require. When a root load identified one, the checker names the runtime and declared range in the row (`peerNotes` in JSON). A name in your file does not prove it resolves from that package. Compare the affected load with and without the peer, then exercise the feature. A separate failed load may have a different cause.

## Privacy and limits

The checker reads one local file and fetches the same public [catalog](https://compatlab.me/api/v1/project-catalog) for every project. It sends no file contents or package identifiers, starts no remote scans, installs no project dependencies and runs no project code. Your package manager downloads the checker itself. Terminal output and JSON can contain private dependency names. Keep them out of public CI logs.

It selects a single npm v1–3, pnpm v6/v9, text Bun or Yarn Classic/modern lockfile, falling back to package.json. Specify a file if several lockfiles exist. The limits are 4 MiB and 5,000 entries. Use `--no-dev` for npm or pnpm. Bun and Yarn compare the entire lock, including development dependencies. Binary bun.lockb is unsupported.

The default is root import on all available profiles. Choose `--mode require` or filter by `--runtime node`, `bun` or `deno`. Use `--json` for every row. Reports marked earlier used a previous environment. Dependency evidence comes from the named parent installation. Manifest ranges can show a reference only. An unknown result gives no evidence of success or failure. A load is not a functional test.

A completed comparison exits zero even if it finds failures or gaps. Invalid input or unavailable evidence exits one. There is no account, telemetry or project upload.
