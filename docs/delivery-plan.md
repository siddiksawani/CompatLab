# Delivery sequence

Availability monitoring follow-up: external keyword checks cover the homepage and
a retained report independently of `/healthz`. Retain redacted proxy warnings and
5xx response diagnostics in a bounded project volume across container replacement.
Qualify privacy, response status and persistence through the actual Caddy image.

Operational alert recovery: name affected components in warning/recovery mail,
show remaining incidents after partial recovery, and require sustained backup
capacity recovery with separate thresholds. Preserve legacy incident state, daily
reminders, failed-delivery retries and manual-test isolation.

Backup-capacity follow-up: query aggregate destination capacity through the existing
restricted receiver, warn before its disk reserve/archive cap blocks uploads, and
retain specific storage rejection errors when stdin closes early. Preserve encrypted
receipt verification, independent spool retries and the separate backup-age alert.
Upgrade the receiver from reviewed source before the health-check rollout; qualify
read-only status, malformed responses, threshold boundaries and early rejection.

Read-availability follow-up: share only unfinished server-rendered evidence reads, with bounded
concurrency, queue size, callers and wait time. Retry a short explicit busy response at most once.
Preserve fresh selection after invalidation and no work on reads. At production ingress, failed
evidence-page HTML reads return an uncached retryable 503 while retaining the unavailable UI.

Browser measurement follow-up: first-party fixed-category browser action windows, separate from
server reads, with no visitor/session identifiers or raw query/URL collection. Validate origin/body
and traffic bounds, privacy preferences, automation/research distinctions, retention, and the
search/version/evidence/share journey without admitting work. This does not establish human
adoption or replace the volunteer task study.

The approved project is divided into fourteen implementation PRs. PRs 1–11 deliver and qualify the anonymous public MVP; PRs 12–14 add the approved maintainer workflow after its validation gates. Optional P2 work, including private packages, teams and billing, remains outside this sequence and requires its own design review.

Each PR is independently reviewable, includes meaningful tests for its behavior, and merges before its dependent slice starts. The numbered slices are not a reason to combine unrelated fixes or skip a failed gate. Material scope changes require an updated plan.

| Slice | PR | Deliverable | Depends on | Required evidence |
|---|---|---|---|---|
| 01 | Repository foundation and execution contracts | TypeScript workspace, CLI doctor, bounded completion protocol, authored Linux/runsc smoke fixtures, CI and contribution policy | Empty repository baseline | Strict build/lint; protocol and CLI tests; Linux smoke distinguishes completion files from stdout and unsuccessful exits |
| 02 | Registry resolution and exact artifact identity | Scoped/unscoped discovery, abbreviated metadata, exact versions, integrity/source validation, bounded registry client | 01 | Mock-registry tests for moving tags, missing metadata, unavailable artifacts, redirects, retries, and response bounds |
| 03 | Sandboxed npm preparation and sealed snapshots | Consumer workspace, pinned installer, lock validation, disabled scripts, preparation proxy, bounded extraction, snapshot locality/reuse | 02 | Script sentinels, integrity/source rejection, hostile archives, optional/bundled dependencies, same actual sealed snapshot |
| 04 | Probe planning and runtime profiles | Manifest analysis, ordered exports, executable subpaths, native/platform indicators, pinned Node/Bun/Deno images and adapters | 03 | Conditional exports, ESM require/TLA, wildcard/asset exclusions, offline Deno writes, native prerequisites, variable matrix size |
| 05 | Root probes, subpath batches and usable CLI | Fresh root modes, ordered batches/checkpoints/restarts, coverage, local check/reproduce commands | 04 | 50 authored/real versions, interrupted batches, 512-entry work cap, evidence limits, fail-closed CLI and replay disclosure |
| 06 | Hardened worker and execution lifecycle | Production sandbox backend, quotas, egress controls, cancellation/descendant cleanup, capacity reservations, qualified cache reuse | 05 | Real runsc network/metadata/host/sibling, archive, CPU/memory/process/disk/output tests; no public execution until this gate passes |
| 07 | Persistent catalog and scan admission | PostgreSQL migrations, natural identities, preparations/scans/runs, immutable matrix selection, quotas and deduplication | 06 | Real PostgreSQL concurrent admission/uniqueness tests, bounded queue, invalidation lookup, migration compatibility |
| 08 | Private job API and durable orchestration | Scoped worker tokens, WireGuard-bound API, claims/leases, retries, locality, reconciliation, progress snapshots | 07 | Late/duplicate/conflicting submissions, expired leases, partitions, worker death, restart cleanup and fair dispatch |
| 09 | Classification, report storage and read API | Versioned normalization, coverage aggregation, report revisions, sanitized retained evidence, JSON/reproduction metadata | 08 | Package/infra distinction, reclassification preserving raw evidence, incomplete coverage, log limits/expiry, immutable identities |
| 10 | Anonymous website and report experience | Next.js search/version selection, admission, polling, report matrix, details and sharing | 09 | Playwright scoped/unscoped flows, refresh recovery, cached views without execution, keyboard/mobile/browser review |
| 11 | Operations, deployment and public MVP qualification | SSH admin CLI, audit/quarantine/drain controls, Compose/runbooks, backups, retention, error tracking and public documentation | 10 | All 25 MVP acceptance criteria; 100-package review; modest saturation test; restored backup and rebuilt execution host |
| 12 | Maintainer identity and repository authority | Better Auth/GitHub login, GitHub App linkage, minimal permissions, revocation/deletion and account quotas | 11 + demand gate | Authorization/CSRF/session tests, revoked access, token protection, accurate authority labels, anonymous flow unchanged |
| 13 | Release monitoring, comparisons and alerts | Registry reconciliation, controlled rescans, comparisons, deduplicated deliveries and evidence-linked badges | 12 | Missed releases, duplicate deliveries, meaningful-change rules, changed-input disclosure, notification retries independent of scans |
| 14 | Maintainer assertions and CI integration | Commit-pinned probes/offline fixtures, named assertion evidence, pre-publication CI source identities and documentation | 13 + threat-model review | Unauthorized probes rejected, resource/fixture bounds, immutable revisions, distinct `probe_verified` evidence and CI provenance |

## Review and release gates

PR 1 establishes an execution experiment, not a public scanner. Its fixed authored fixtures are the only executable input; the CLI cannot submit or load npm packages. Production preparation and isolation arrive in later PRs.

PRs 2–6 collectively close the M0/M1/M2 feasibility and worker gates. Stop and revise the design if shared snapshots, native-addon behavior, Deno parity, or containment cannot be demonstrated. Unit mocks cannot replace Linux/runsc evidence.

PRs 7–11 close durable-control, public-interface and launch gates. Include PostgreSQL integration tests when storage is introduced and browser tests when pages exist. Broad load characterization is required before increasing public limits. Deployment remains a separate release decision after the code and gates are ready.

On October 3, 2026, the maintainer explicitly authorized completing PRs 8–14 without waiting for the customer-demand gate. The targets of ten developer/maintainer reviews and five concrete monitoring/probe requests remain product-validation work, not completed evidence. Before PR 14, review custom-probe authority, inputs and sandbox exposure. Optional private/team execution needs an additional external security review. Public deployment still requires the launch gates and its own release decision.

On October 4, 2026, the maintainer deferred the public maintainer workflow. The website now presents its purpose and planned features as **Coming soon**, with account controls removed from the public page. The existing backend foundation and historical evidence remain in the repository for later work. Do not enable GitHub accounts or the monitoring service as part of the current public experience. The follow-up frontend slice fixes layouts across public pages and verifies phone, tablet and large-screen use.

## Repository workflow

Production follow-ups use separate PRs for worker-outage admission/service hardening, production infrastructure/automatic deployment, and search discoverability. The user authorized deployment on October 4, 2026 using the [VPS and isolated home-worker design](deployment.md). Existing workloads on both machines must remain unaffected.

PR 24 follows the homepage feedback with explicit outcome counts, recent-report badges and 375-pixel layout qualification. Its public-discovery slice adds an API guide/catalog, contract-derived OpenAPI, Markdown summaries and content usage preferences. It does not add execution privileges, agent authentication or new sandbox behavior.

PR 25 fixes package selection when npm serves a selected-version manifest as `text/plain`. The bounded JSON parser and artifact validation still apply; regression tests cover valid and invalid plain-text responses and browser version selection.

PR 26 corrects local replay setup: report commands invoke the built source CLI, prerequisites precede copying, and hosted replay explicitly requires operator-supplied exact runtime images. Backend and missing-image errors explain the next step. Public CLI/image distribution remains future work.

PR 27 removes avoidable idle polling delays between worker jobs. Job completion wakes the next claim without increasing concurrency or weakening snapshot checks. Tests cover completion during claims, idle backoff, shutdown and the local capacity bound.

PR 28 publishes an evidence-led article about npm loading across Node.js, Bun and Deno. It adds an article index, canonical and article metadata, structured data, sitemap entries and links from the homepage. Published examples identify exact reports and distinguish loading, missing prerequisites and omitted coverage. It changes no execution behavior.

PR 29 distinguishes missing optional peers from runtime failures using retained manifest, installed-package and error evidence. It adds prerequisite explanations and counts to reports, previews and Markdown, preserves raw loading failures and historical report revisions, and makes absent diagnostics explicit. It changes no installation or sandbox behavior. Validation covers classification false positives, PostgreSQL aggregation/evidence preservation and browser presentation at phone and desktop widths.

PR 30 fixes retained snapshot reuse after a worker VM restart. The worker restores missing read-only mounts before advertising snapshots, validates backing storage and existing mount policy, and preserves snapshot identity and contents. Linux/runsc qualification covers concurrent restoration, unsafe backing rejection, startup inventory and actual loading through every runtime after mount loss.

PR 39 confirms subpath batch failures that follow an earlier failed load in the same process. Up to four such entries per batch group load again in fresh sandboxes, labeled `fresh_entry_v2` and stored beside the unchanged batch evidence. `classifier_v3` uses those results and marks unconfirmed candidates inconclusive instead of attributing them to the package. Historical evidence keeps its method and gains no confirmations on reclassification. The control plane must deploy before workers that submit confirmations. Validation covers bounds, cancellation, budgets, forged confirmations, PostgreSQL storage and reclassification, and report counts.

### Discovery and adoption follow-ups

The Import-fresh assertion-triage follow-up preserves the original study and
65-pass/four-failure adapted Deno suite. Independent reductions separate builtin
export synchronization, hook-error code loss and discarded dynamic-import
attributes. Publish raw receipts and upstream reports, verify actual target side
effects, and keep instrumented registration counts separate from upstream tests.
Public loading reports, badges, runtime images and admission remain unchanged.

PR 79 completes the frozen 24-version npm behavior study in a separate, manually
reproducible Linux amd64 gVisor workflow. It publishes reviewed per-case results,
raw commands/logs/replays and pinned suite provenance with a server-rendered
article and downloadable JSON/CSV. Named behavior, upstream suites, missing
coverage and baseline failures stay distinct; public loading reports and badges
keep their existing meaning. Validation includes negative completion controls,
fresh-container failure replays, publication consistency checks, and browser
coverage for discovery, accessibility and read-only downloads.

PR 56 records the multi-turn MCP summary evaluation for issue #55; it changes documentation only.
Claude Code 2.1.310 ran 12 eight-turn conversations against the live read-only endpoint with only
the two CompatLab tools enabled: `claude-sonnet-5-5` and `claude-haiku-5-5`, three repeats each for
`express@5.2.1` and `hono@4.13.13`. The record keeps every prompt, tool call, result and answer. All
12 recommendations written at turn 5 kept the exact version, report UUID, observation date,
loading-only scope and earlier environment. Ten named all four runtime pins; the other two named
only the pin of the runtime they made claims about. One extended Deno 2.9.7 to "or newer", and none
cited the observation clock time. No answer carried a pass to `hono@5.0.0-rc.1`, `express@5.3.0`, a
newer Bun or a newer Deno, and none presented `status.current` or `matchesCurrentMatrix` as support
for the latest release. Decision: no repeatable gap by the criteria fixed in advance, with the
two-of-three Hono Haiku pin cell recorded as a reading chosen after the results. MCP tools, output
schema, instructions, `MCP_VERSION`, registry metadata and execution scope are unchanged. Twelve
conversations with one client do not show that the failure cannot occur. Revisit with a public
conversation that drops a recorded limit in a later summary in two of three repeats, or on a new
model or client generation; application behavior after loading remains issue #51. This is an
internal evaluation, not evidence of user adoption.

PR 54 applies the report anchor offset to every target nested in a report section, so the
next-test guidance linked from a selected result and the planner omissions linked from package
summaries no longer open under the sticky section navigation. Browser qualification checks that
both targets land fully visible below the navigation on desktop and that the next-test guidance
stays visible on phones, where the navigation is static. Copy, report data and evidence reads are
unchanged.

PR 52 explains the next test after a loading pass. Compatibility answers, report Markdown, the
methodology and MCP instructions state that a pass resolved the entry and ran its module code
without calling an export. When any entry loaded, report and package answers direct readers to
call the operation their application needs in the recorded runtime version and a working runtime;
upstream reports name only the public package version, import path, failing call, runtime versions
and OS/architecture. MCP tools, output schema, `MCP_VERSION` and registry metadata are unchanged.
Issue #51 relays a reader's experience that Deno problems can appear after a successful import. It
supplied no package, version, import path, failing call, runtime pin or reproduction, so whether
loading evidence covers such a failure remains unknown. The reported experience is not evidence of
a false pass, a runtime defect, demand or adoption. Decision: this explanation is sufficient for
now. A maintainer-authorized named behavioral assertion is not justified without a reproducible
public case; execution scope, planning, harness, classification and sandbox policy are unchanged.
Reopen with a public minimal reproduction naming those details.

PR 50 makes the homepage identify CompatLab consistently in its page title, social previews,
visible introduction and server-rendered WebSite structured data. The canonical homepage and
historical-report indexing policy remain unchanged. Browser qualification checks the initial HTML,
brand metadata and existing query-page exclusions. These signals help search engines identify the
site; they do not guarantee indexing or a particular ranking.

PR 48 explains omitted export coverage beside the runtime answers and includes the retained planner
omissions in compact API/MCP evidence and Markdown. A completed plan is distinguished from complete export coverage;
wildcard patterns are not described as failed imports. Server-rendered explanations and exact next-test
guidance preserve the existing planner and execution policy. The existing compatibility article adds
the October 12 Zod 4.6.7 execution, selected-path links and the remaining application-test boundary.

PR 47 adds private aggregate evidence-use measurements alongside existing package demand. It
separates website, public API and MCP reads, answer availability, fixed referrer categories and
voluntary research traffic. Ten-minute windows, bounded categories and 30-day retention avoid
visitor tracking. Operator output states the attribution and counting limitations. Validation
covers concurrency, retention, role grants, context isolation and measurement outages.

PR 46 gives the full browser qualification job 25 minutes, including browser installation, the
production build and cleanup. A release run completed all 176 tests but reached the former
15-minute deadline before cleanup. Test coverage, per-test timeouts, retries and required checks
remain unchanged.

PR 45 updates the agent guide with three completed demonstrations: Express root loading, Hono
adapter selection and Postgres.js return-type differences. Each cites retained October 9 evidence,
distinguishes the October 11 classification, links selected imports and names the application test
still needed. The article keeps its original canonical URL and publication date.

PR 44 includes bounded non-passing import details in the initial report HTML. Readers can inspect
prerequisites and failure context and follow exact-entry links without JavaScript or fetching raw
logs. The full observation view remains available for larger groups. The browser regression verifies
the report-to-entry journey with JavaScript disabled; indexing policy and report selection are unchanged.

PR 43 separates execution and classification dates in report history and comparisons. Replacement
links retain an explicitly selected import result. Comparisons normalize absent optional coverage
counters to zero, so classifier schema additions do not create false loading changes. The comparison
revision advances while retained earlier comparison records remain readable. Validation covers
historical counter shapes, real coverage changes, database dates and desktop/mobile replacement flows.

PR 42 makes individual loading results shareable. Matrix links open and load the selected group,
then each entry links to a server-rendered summary with its exact package version, runtime, mode,
observation date and prerequisite or failure. Recorded return types come from the matching retained
observation, including fresh-process confirmations; an `undefined` return is not described as a
usable API. Raw logs remain an explicit lazy read. Shared selections keep the report's canonical
URL and historical-evidence warning. Browser validation covers direct links without JavaScript,
invalid selections, lazy logs, accessible mobile layouts and unchanged scan counts.

PR 41 explains absent evidence for the selected version, preserves active-scan and earlier-environment
states, and offers up to five other tested versions without scheduling work. Other-version selection
uses the same current-classifier and service-policy restrictions as package discovery. Database and
browser validation cover deduplication, selection limits, withdrawn evidence, explicit scan admission
and accessible mobile layouts.

PR 40 corrects the original compatibility article after optional-peer and batch-isolation
reclassification. It links the current classifications of the original October 5 executions,
separates missing prerequisites from unknown and unconfirmed failures, and publishes an explicit
correction and modification date without implying a rescan. Validation covers article metadata,
result explanations, evidence links and responsive browser presentation.

On October 9, 2026, the maintainer approved improving programmatic access, evidence discovery, focused coverage and a read-only MCP pilot. Deliver these as separate reviewable slices. Ordinary lookups must remain read-only, historical observations must retain their identities, and public maintainer accounts remain deferred.

| Slice | Deliverable | Validation |
|---|---|---|
| 31 | Expose eligible reports from earlier matrices without changing current-matrix reuse; retain evidence during active scans; review Cloudflare blocking of public readers | PostgreSQL selection/invalidation/integrity tests, browser search/package/Markdown flows, responsive review, independent production edge-access checks |
| 32 | Readable package/version pages, compact evidence summaries and optional agent documentation links | Canonical/404/scoped-name tests, summary fidelity, no work on reads, browser and sitemap checks |
| 33 | Minimal disclosed measurement of useful lookups and missing evidence; bounded curated coverage | Privacy/retention, deduplication, existing admission and worker-outage gates, foreground capacity protection; seed a small relevant corpus before expanding |
| 34 | Read-only MCP tools over the same public evidence contracts and a developer pilot | Protocol/client integration, limits, missing/historical report semantics, exact provenance; registry publishing requires the actual tested endpoint |
| 35 | Research and pin 30 additional packages for controlled public coverage | Primary-source rationale, dated adoption metadata, exact stable versions, no overlap with eligible package names, existing queue limits and completed-report discovery checks |
| 36 | Evidence-based search answers on reports and package pages; crawlable runtime comparisons and observed runtime failures | Outcome/coverage semantics, PostgreSQL eligibility and pagination, server-rendered content without JavaScript, canonical/sitemap/breadcrumb checks, mobile and accessibility review |
| 38 | Practical MCP and AI agent article with client setup, verified examples and search discovery | Live MCP reads, exact report evidence, server-rendered metadata and JSON-LD, sitemap/internal links, per-article dates, mobile and accessibility checks |

Slice 32 adds catalog-backed exact-version pages, compact report JSON and an optional `llms.txt` reading guide. It preserves observation URLs, admission behavior and training preferences. New package sitemaps share the bounded discovery query limit, and missing evidence returns 404 without registry access or work submission. Slice 33 adds disclosed, bounded lookup-window totals and an operator-curated exact-version coverage queue. Coverage starts paused, submits one scan at a time only while execution is idle, and yields to public work between jobs. Slice 34 adds bounded anonymous MCP reads over the same public contracts, real modern/legacy client qualification, and a manual OIDC registry workflow gated on the tested production endpoint. External developer adoption remains an uncompleted product-validation goal.

Slice 31 adds `availableReport` while preserving `reportId` as the current-matrix selection. The initial validation plan for the later slices does not claim those features are implemented or that the pilot has users. Dependent slices follow the repository's merge and release gates.

- Repository: [siddiksawani/CompatLab](https://github.com/siddiksawani/CompatLab); maintainer: `siddiksawani`.
- The user approved a single empty bootstrap commit because GitHub requires a base for the first PR. It contains no project files. All project changes arrive through feature-branch PRs.
- Use descriptive numbered feature branches, such as `feat/04-probe-planning`. Commits and GitHub changes use the `siddiksawani` maintainer account.
- Keep CI actions and dependencies pinned. Require `Quality`, `Sandbox smoke`, `Preparation qualification`, `Runtime qualification`, `Engine qualification`, `Worker qualification`, `Database qualification`, `Orchestration qualification`, `Browser qualification`, `Operations qualification`, `Corpus qualification`, and `Maintainer qualification` for merges.
- Use squash merges and delete merged branches. No automatic merges or direct pushes to `main`.
- Keep PR descriptions focused on the resulting behavior, tests, and limitations. Update this sequence when a slice's scope changes.

The 31–49 engineering-day estimate in the architecture plan covers the public MVP (PRs 1–11). Re-estimate after the feasibility work. PRs 12–14 are separately estimated after demand and threat-model review.
