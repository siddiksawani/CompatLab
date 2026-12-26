# Production operations

This runbook describes the deployment tooling. See the separate launch record for the installed release and the checks actually completed. The public maintainer workflow stays disabled.

## Releases

Every merge to `main` starts **Production release** in GitHub Actions. It qualifies the merged commit, publishes three digest-pinned GHCR images and a `production-<commit>` GitHub release, then invokes the restricted VPS deployment account. Qualification can take tens of minutes. Production continues serving the previous release while these checks run. A failed check prevents publication/deployment.

The control image also supplies the worker bundle, including runtime-image recipes and both probe harnesses. Deployment qualification compares those packaged files with the reviewed source and imports the packaged worker. Missing execution assets block publication and installation; changes to them require a worker rollout.

The deployment key can request only `deploy <40-character commit>`. The VPS checks that the commit is still the head of `main`, downloads the matching manifest and bounded archive, checks its digest, and validates archive paths. The deployment lock serializes requests. Web-only releases leave the worker alone. Worker changes stage on the dedicated VM, pause new admission, let existing scans finish, update its immutable matrix/capabilities, restart, and wait for a reconciled heartbeat. An operator's admission pause, worker drain, revocation or quarantine is never automatically cleared.

The VPS keeps release directories under `/opt/compatlab/releases`; `/opt/compatlab/current` identifies the running application. Its `manifest.json` records the source commit and image digests. `worker-release` records the worker's separate installed commit. Deployment replaces containers, so a brief interruption is possible.

Migrations must remain compatible with the previous application release. Deployment takes a verified off-host backup before a schema/grant change. Failed application health restores the previous app and worker, but does **not** reverse a database migration or restore over the live database. Failure to restore worker health leaves admission paused.

Run on the VPS:

```sh
sudo compatlab-admin status
sudo cat /opt/compatlab/current/manifest.json
sudo cat /var/lib/compatlab-deploy/last-success.json
sudo cat /var/lib/compatlab-deploy/last-failure.json
sudo docker compose --project-name compatlab-prod --env-file /opt/compatlab/current/release.env --file /opt/compatlab/current/infra/compose.yaml logs --tail 100 web control proxy
```

Compose operator commands need `COMPATLAB_CONFIG_DIR=/etc/compatlab` in their environment. For repeated use, enter `sudo -i`, then `export COMPATLAB_CONFIG_DIR=/etc/compatlab`. Do not print `.env` files or credential files into tickets.

Proxy warnings/errors also persist in `compatlab-prod_proxy_logs`, independently
of container replacement. `/var/log/compatlab/proxy.json` records reverse-proxy
warnings and request-processing errors; `responses.json` records only 5xx response
status, timing and sizes. Request objects (including IPs, paths, queries and
headers), user IDs, response headers and raw error fields are removed. The latter
can contain connection addresses even after request objects are deleted. These logs cannot identify
the affected page; correlate timestamps with external monitor incidents.
Each file is mode `0600`, rolls at 10 MiB and keeps at most three compressed
rotations. Rolled files older than 14 days are removed on rotation; this is not
a strict time limit for the active file. The two streams use approximately 80 MiB
at most before compression, apart from transient rotation overhead. Docker's
existing bounded stderr logs remain available. Inspect the retained files with:

```sh
sudo docker compose --project-name compatlab-prod --env-file /opt/compatlab/current/release.env --file /opt/compatlab/current/infra/compose.yaml exec -T proxy tail -n 100 /var/log/compatlab/proxy.json /var/log/compatlab/responses.json
```

Do not remove the log volume during release cleanup. Deployment qualification
induces 502 and 503 responses and a partial-response connection reset, verifies
raw error fields and private query/header sentinels are absent,
and replaces the proxy container while retaining the recorded diagnostics.

To retry a failed deploy after fixing its cause, rerun the **Deploy production** job in Actions. If the complete workflow is rerun after publication, the publisher deliberately refuses to replace existing artifacts; rerun only the deploy job. To roll back manually, use `sudo compatlab-deploy rollback <commit-from-/var/lib/compatlab-deploy/previous>`. Only the previous successful release is eligible. A newer merge can subsequently deploy normally.

A failed process or host restart can leave a deployment pause in place deliberately. Inspect logs, reconcile the intended release, verify worker health, then clear only the recorded release with `sudo compatlab-admin deployment-end <commit> --reason 'Recovery verified'`. Use `pause` and `resume` for independent operator maintenance.

If the worker stop was requested when deployment failed, rollback attempts to restore the previous worker even if the stop response was lost. Rollback clears the deployment hold after confirming the previous worker release is active, the catalog has a reconciled heartbeat, and the previous application passes its health check.

## Installation and credentials

Provision the fresh execution VM with `infra/provision-worker.sh`, never on a shared host. The VM, WireGuard and host firewall prerequisites are in [deployment.md](deployment.md). Pin Node to `.node-version` on the VPS and VM. Changes to the OS, Docker or runsc provisioning recipe require an operator upgrade and renewed Linux qualification; application deployment does not silently upgrade host packages.

The trusted worker supervisor shares the VM's mount namespace with Docker. Do not add `PrivateTmp`, `ProtectHome` or other systemd filesystem namespace settings to its unit: they hide the mounted preparation workspaces from the Docker daemon, which then rejects their bind mounts. Package isolation remains enforced by the dedicated VM, gVisor and the sandbox policy. `scripts/worker-service-qualification.py` runs real preparation and replay under a temporary copy of the production unit, retaining its service policy while overriding only the test command, dependencies and configuration. Release qualification requires this check. See [systemd's mount namespace documentation](https://github.com/systemd/systemd/blob/main/man/systemd.exec.xml).

Before registering as ready, the worker unit loads `br_netfilter` and enables bridge IPv4 and IPv6 filtering. Initial provisioning alone does not preserve a loaded kernel module across reboots. A prerequisite failure prevents the worker process from starting. On the disposable CI execution host, qualification unloads the module before starting the temporary worker unit, then requires real preparation and replay to succeed.

Generate three distinct Ed25519 keys: GitHub-to-VPS deployment, VPS-to-worker deployment, and VPS-to-devbox backup. Get SSH host keys from the operator's existing trusted sessions, not an unverified network keyscan. Put `COMPATLAB_DEPLOY_KEY` and `COMPATLAB_DEPLOY_KNOWN_HOSTS` in the GitHub **production** environment. Restrict that environment to the protected main branch, keep workflow permissions read-only by default, and keep required checks bound to GitHub Actions. Published GHCR packages must be publicly pullable by digest before first deployment.

From a reviewed release checkout, run `sudo bash infra/install-deployment.sh vps /path/to/github-deploy.pub` on the VPS and the same command with `worker /path/to/vps-worker.pub` in the VM. On the devbox run `sudo bash infra/install-backup-receiver.sh /path/to/vps-backup.pub`. The scripts create only dedicated CompatLab accounts, directories and sudoers entries.

Create VPS configuration once with `node infra/configure.mjs compatlab.me /etc/compatlab`; it refuses to overwrite an existing directory. Set `/etc/compatlab/origin-mode` initially to `bootstrap`. Keep `/etc/compatlab` root-owned mode 700 and secret files mode 600. Set the deployment role after configuration creation. Create `/etc/compatlab/ssh_config` with pinned host keys and distinct identities for `compatlab-worker` at `10.44.0.2` and `compatlab-backup` at `10.44.0.3`, with `BatchMode yes`, `IdentitiesOnly yes`, and `StrictHostKeyChecking yes`.

The VM's `worker.env` uses `infra/worker.env.example`. Only its one-time worker token is sent to the VM; database credentials, backup keys and Resend keys stay off that host. The VPS stores Resend's sending-only key at `/etc/compatlab/resend-api-key` and sends operational alerts from `ops@alerts.compatlab.me` to `siddikhacker@gmail.com`.

## Backups and recovery

VPS `/etc/compatlab/backup.env`:

```ini
ADMIN_DATABASE_URL_FILE=/etc/compatlab/operator-url
BACKUP_KEY_FILE=/etc/compatlab/backup-key
BACKUP_DIRECTORY=/var/lib/compatlab-backups
BACKUP_POSTGRES_CONTAINER=compatlab-prod-postgres-1
BACKUP_SSH_TARGET=compatlab-backup:/srv/compatlab-backups
BACKUP_SSH_CONFIG=/etc/compatlab/ssh_config
BACKUP_TRANSPORT=restricted
```

The daily timer runs at 02:00 UTC with up to ten minutes of jitter. The hourly retry timer uploads completed archives after a connection failure without taking another dump. Local and off-host retention is seven days. The receiver accepts only a bounded encrypted stream with a verified size/hash, caps its archive storage at 20 GiB and leaves 40 GiB headroom on the shared devbox. The backup key must also be kept in a separate operator recovery location. Never put it in GitHub, the worker VM or a public issue.

An upload failure is reported by archive name and leaves that archive pending while the spool continues. The service exits unsuccessfully if any archive failed. Each successful upload is still audited using its original capture time and skipped on the next retry.

The restricted receiver also accepts the exact read-only command `status`, returning
bounded aggregate capacity fields without archive names or retention side effects.
Health checks warn below 50 GiB free space (10 GiB before the upload reserve), at
18 GiB of retained archives (2 GiB before the archive cap), or when capacity cannot
be checked. Messages stay stable so ordinary byte changes do not send new alerts.
An active free-space warning clears only after at least 55 GiB free for ten
minutes of successful checks; an archive warning requires at most 17 GiB for the
same period. A failed check, a gap over five minutes, or a new threshold breach
restarts recovery. The 25-hour backup-age check remains independent. Storage rejections identify either
insufficient destination space or the archive cap even when SSH closes stdin early.

When upgrading an existing receiver, install the reviewed release's
`infra/backup-receiver.py` as root-owned mode 644 at
`/usr/local/lib/compatlab/backup-receiver.py` on the backup host before deploying
the new health check. Keep the existing restricted key and forced command intact.
Verify from the VPS with `sudo ssh -F /etc/compatlab/ssh_config compatlab-backup status`.
An old receiver rejects this command and is reported unavailable, never healthy.
Capacity recovery requires freeing reviewed, regenerable storage or increasing
capacity; do not weaken the reserve or run blanket shared-host Docker cleanup.

```sh
sudo systemctl start compatlab-backup.service
sudo systemctl status compatlab-backup.timer compatlab-backup-retry.timer
sudo journalctl -u compatlab-backup -u compatlab-backup-retry --since today
```

Restore drills use `compatlab backup decrypt` to a private temporary file and `pg_restore --no-owner --no-acl` into a **new disposable PostgreSQL instance**. Inspect `compatlab backup --help` for exact CLI arguments. Apply the release's role grants to the restored database, compare report and evidence counts and read representative reports, record elapsed time, then destroy only that disposable instance and plaintext temporary file. Never restore a drill over the live database. RPO 24 hours and RTO 4 hours remain targets until measured.

## Cloudflare networks and origin access

Caddy adds `Cache-Control: no-transform` to HTML responses while preserving their existing cache directives. Cloudflare's email obfuscation otherwise treats package strings such as `is-number@7.0.0` as email addresses, changing the server-rendered HTML before React hydrates it. The header prevents that rewriting; static asset cache policies remain unchanged. Deployment qualification checks HTML, JSON and asset responses through the actual proxy. See [Cloudflare's no-transform guidance](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/).

Server-rendered evidence reads share unfinished requests within each web process. Each read queue
allows two active operations, eight queued keys and sixteen total callers, with a 250 ms queue wait.
Exact-version selection uses the same bounds. There is no completed-result cache: replacement,
invalidation and policy changes are selected again on the next request. Existing public API and
database concurrency/time limits are unchanged. Only a `busy` 503 with a numeric Retry-After of
one or two seconds is retried once; missing evidence and database failures are not retried.

If a GET/HEAD HTML read at `/reports/*`, `/npm/*` or `/packages` still fails with an upstream 500,
Caddy returns a small unavailable page that works without JavaScript, preserves security headers
and returns 503, Retry-After: 2, no-store and noindex. It does not copy the upstream body's
compression headers. This applies to all HTML 500s on these read routes, including unexpected
defects; inspect web errors rather than assuming every 503 is load. API statuses, 404s, successful
evidence and other routes are preserved. This status normalization requires the production proxy;
direct Next.js access still uses its error-boundary status. No read starts or retries package work.

The canonical allowlist is `infra/cloudflare-ips.json`. The weekly `compatlab-cloudflare-check.timer` fetches Cloudflare's HTTPS API, validates the ranges, and writes a candidate and check result under `/var/lib/compatlab-deploy`. It **does not** change active rules. Fetch errors, stale checks and changed lists generate email alerts.

For a change, inspect the candidate against [Cloudflare's published ranges](https://www.cloudflare.com/ips/), update the JSON in a feature-branch PR, and run `pnpm check`. Review unusually broad ranges or large removals explicitly. After merge, deployment validates Caddy before applying the policy; the firewall chain update is atomic and matches only the origin's published IPv4 TCP ports 80/443 through Docker's `DOCKER-USER` path. Other applications and SSH rules are preserved. Failed validation leaves the current policy intact; failed application health restores the previous policy and release.

After Cloudflare is proxying both domain records with **Full (strict)**, write `cloudflare` to `/etc/compatlab/origin-mode`, run `sudo python3 /opt/compatlab/current/infra/origin.py apply /opt/compatlab/current/infra/cloudflare-ips.json`, and verify external HTTPS plus rejection of direct-origin connections. Caddy trusts the same versioned Cloudflare ranges. There is no public IPv6 or QUIC origin mapping. Keep those absent until separately qualified.

### Public readers

Cloudflare's Browser Integrity Check rejected ordinary Python API clients with error 1010 even though an identified reader could fetch the same public URL. On October 9, 2026, the operator approved and deployed **Public read access: Browser Integrity Check exception** under **compatlab.me → Security → Security rules**. The custom rule uses **Skip**, selects only **Browser Integrity Check**, and keeps matching-request logging enabled:

```text
(http.host eq "compatlab.me" and http.request.method in {"GET" "HEAD"} and (
  http.request.uri.path in {"/" "/api" "/index.md" "/packages" "/methodology" "/articles" "/openapi.json" "/.well-known/api-catalog" "/robots.txt" "/sitemap.xml" "/0ba91087467198bf144a5849a65b0f17.txt"}
  or starts_with(http.request.uri.path, "/api/v1/")
  or starts_with(http.request.uri.path, "/reports/")
  or starts_with(http.request.uri.path, "/articles/")
  or starts_with(http.request.uri.path, "/sitemaps/")
))
```

Other skip components stay unchecked. Account/authentication/maintainer routes and every POST are outside the expression; existing WAF rules, application admission limits, origin isolation and training preferences still apply. Review new public paths explicitly instead of broadening the exception to the whole domain. This dashboard setting is separate from application releases.

After changing it, compare the default `Python-urllib/3.9` user agent with an identified API reader. Check `/api/v1/packages?name=express&version=5.2.1`, `/openapi.json`, a retained report with `Accept: text/markdown`, report HEAD requests and `/0ba91087467198bf144a5849a65b0f17.txt`. The October 9 check changed those public reads from 403 to 200; the same Python client's `/account` GET and an empty `/api/v1/scans` POST remained 403. Use invalid scan input for this check so verification cannot enqueue work. Also verify an HTML report retains its cache/variant headers. To roll back, disable this one custom rule; no origin or application change is needed.

See Cloudflare's [Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/) and [scoped skip-rule guidance](https://developers.cloudflare.com/waf/custom-rules/skip/).

## Monitoring and persistence

`compatlab-health.timer` checks local website/database health, the selected matrix's worker guard, queue age, infrastructure failures, backup capture age, VPS/VM disk space, deployment failures and the Cloudflare range check. It emails on state changes and daily while a problem persists. `compatlab-indexnow.timer` submits new or `lastmod`-changed public sitemap URLs to IndexNow daily and keeps its diff state under `/var/lib/compatlab-deploy`; inspect `journalctl -u compatlab-indexnow` for failures, which do not send email. See [search discovery](search-discovery.md#indexnow-notifications). Subjects name the
affected components, and recovery lists what resolved alongside any remaining
issues. Backup/storage notifications explicitly distinguish themselves from
website availability. Capacity warnings use sustained recovery as described above;
other incident and recovery checks remain immediate. An email accepted by Resend is not proof of inbox delivery. Confirm the launch test in the recipient inbox.

Run `sudo python3 /opt/compatlab/current/infra/health.py test` for an alert test. The test stores its own receipt and leaves scheduled incident, recovery and reminder tracking intact. Inspect `sudo journalctl -u compatlab-health --since today` for delivery errors. The VPS cannot email during a complete VPS or outbound-network outage. Add an independent external HTTPS monitor for `https://compatlab.me/healthz` and test its alert separately.

Docker restart policies, `compatlab-stack.service`, WireGuard units, VM/network autostart, the worker unit and timers restore services after restart. Test the VM and project services without rebooting the shared hosts. Shared-host reboots require an agreed maintenance window. Log rotation applies only to project containers; no global journald settings are changed.

External UptimeRobot checks cover `/healthz`, the homepage and the retained Zod
report at `/reports/7c58aabb-1680-4cb2-bfcd-ce49187602ba`. The homepage and report
use GET keyword checks every five minutes and notify the existing operator email
when `Search npm packages` or `Loading outcomes by runtime and consumer mode`,
respectively, is missing. Update these keywords when changing the page copy.
These checks detect missing rendered content even if `/healthz` stays healthy;
they do not execute JavaScript or exclude outages shorter than the check interval.

The worker restores retained snapshot mounts before reporting its ready inventory. Restart verification must include an actual scan using a retained snapshot, not only a heartbeat: its original generation and lock/tree digests must remain unchanged and runtime jobs must complete. Missing or unsafe backing files are not repaired by reinstalling under the old identity. If recovery fails, keep admission paused, inspect `journalctl -u compatlab-worker`, and preserve the affected snapshot files for diagnosis.

Release directories and images are retained for diagnosis and rollback. Inspect disk usage regularly. Remove an obsolete release only after checking it is neither `current`, `previous`, nor the installed `worker-release`; remove only its known project image digests. Never run a shared-host `docker system prune`.


## Hosted dependency results

The production inventory and the Linux corpus qualification both use
`hostedWorkerCapabilities`. New eligible scans can publish root loading results
for [installed dependencies](probe-execution.md#installed-dependencies). An older
report keeps its original evidence. Reusing a report or snapshot does not
guarantee fresh dependency results. The project checker prefers a package’s own
report and identifies the parent for an inherited result.

After deployment, check the active worker inventory for `dependency_loading_v1`,
then inspect a newly prepared public report with eligible dependencies. Verify
that its JSON includes separate dependency rows, its own runtime cells are
unchanged in scope and the project checker links an inherited version back to
that report. For rollback, retain a release with migration 0015 and readers
that understand dependency results. Removing the capability stops new planning
without rewriting stored reports.

## Lookup demand and curated coverage

`sudo compatlab-admin browser-activity` reads first-party browser action categories separately
from server evidence reads. The fixed page/action pairs are page views on home/package/report/project/other,
search on home, version selection on package, and evidence opens/share copies on report pages.
Rows retain only day, categories, coarse document-referrer source, voluntary research marker,
automation flag and shared ten-minute windows, for 30 UTC days (at most 756 rows/day).
project_entry counts clicks on /scan and /scan#example links grouped by the originating page category outside
the checker. Compare these with project page_view windows, which also include direct arrivals.
On /scan, project_example counts example use and project_file_selected counts file choices.
project_file_error covers oversized, unreadable, empty and invalid input on the initial attempt.
No filenames, sizes, error text, package names or dependency counts enter those signals.
project_checked counts windows with a successful file or submitted JSON comparison.
Pasting alone sends no signal. Only the file picker counts as project_file_selected. The first
comparison of each file or submitted paste contributes project_all, project_partial or project_none according
to exact matches in the downloaded catalog. Outcomes can overlap within a window across
files, so do not sum them to count checks. project_report_opened captures clicks on exact
matches from files or submitted JSON. Examples, invalid input, alternative links and filter changes do
not generate checks. Match categories say nothing about runtime success.
Neither windows nor unflagged automation are people, sessions, clicks, conversions or adoption.
No per-visitor funnel or repeat-user claim can be reconstructed. Keep volunteered task outcomes separate.

For operator browser checks, add `research=1` to each visited URL. It does not persist through
navigation. Automated browsers can declare `navigator.webdriver`; known bot/headless user-agent
strings also set the automation flag. These are incomplete, forgeable hints. Do not discard the
research/automation fields when comparing the totals. GPC and DNT suppress collection.

The same-origin JSON receiver is limited to 2 concurrent requests, 120 requests/minute/instance
and 20 requests/minute per rotating network group, held only in memory for that minute.
Body reads use the existing 2 KiB/5 second bound; database writes have short statement/lock limits.
Measurement errors never block navigation or copying. Normal evidence GETs never admit scans.
The client has no remote script dependency; preserve the nonce CSP and Caddy `no-transform`.

`sudo compatlab-admin evidence-usage` returns daily ten-minute activity windows by read surface,
answer availability, immediate referrer group and research marker for 30 UTC days. Website package
and report reads, direct HTTP API reads and the two MCP tools remain separate. MCP initialization
and tool listings are not evidence use. Server-rendering API reads do not double-count as public
API traffic. HTML HEAD and prefetch requests are excluded. Referrer groups describe the immediate
request, not its original acquisition source or a conversion funnel. Missing/stripped referrers
fall into direct; unrecognized hosts fall into other. No arbitrary hostnames or paths are retained.

Mark operator API/MCP requests with `X-CompatLab-Research: 1` or the user agent
`CompatLab-operator-audit/1.0`. For manual website checks, append `research=1` to each URL being
tested; it is not a persistent cookie and does not follow navigation. The marker is self-declared.
Unmarked reads are not proof of independent use. Compare these aggregates with Search Console
clicks and volunteered feedback; keep those measures separate.

Counts deduplicate each fixed combination within ten minutes across clients and replicas, include
automation, and are best effort under load or database contention. They are activity windows,
not requests or unique people. Fixed categories bound the rows to 648 per day. Maintenance removes
expired daily rows in bounded batches. Measurement failures must not prevent evidence reads.

`sudo compatlab-admin lookup-demand` returns the top 100 package/version/availability
combinations over the last 30 UTC days. A lookup window is a ten-minute period in
which the package-version API returned current, earlier or no eligible evidence.
The same combination counts once per window across all clients and replicas.
These are best-effort demand signals, including crawlers, operators and repeated
visitors, not requests, people or unique users. HEAD, free-text searches, errors,
and direct report/page views are not counted. No client identifier, user agent,
address, cookie, referrer or search text is recorded. Daily cardinality is capped
at 1,000 rows; maintenance removes expired daily records in bounded batches.

Review missing-evidence demand before changing coverage. There is no automatic
lookup-to-scan path. The curator chooses exact versions in a small JSON array:

```json
[{"name":"express","version":"5.2.1"}]
```

On the VPS, confirm the approved matrix and reconciled worker capability with
`sudo compatlab-admin status`. The release manifest records image/source identity,
not the catalog's matrix UUID. Use the compatible matrix ID from status:

```sh
sudo compatlab-admin coverage-add MATRIX_UUID /path/to/reviewed-targets.json --reason 'Initial curated coverage'
sudo compatlab-admin coverage-status
sudo compatlab-admin coverage-resume --reason 'Run the reviewed coverage targets while idle'
sudo compatlab-admin coverage-pause --reason 'Reserve execution for public traffic'
sudo compatlab-admin coverage-skip TARGET_UUID --reason 'Retire a pending target after review'
```

Start with 20–50 relevant packages, not thousands. Each import accepts at most 50
exact versions and the durable queue holds at most 200 pending/submitted targets.
Importing the same package/version/matrix twice does not create duplicate work.
Adding targets does not resume the queue. The control process checks it once a
minute; database state survives restarts. Registry reads have a five-second overall
limit, retry at most three times on transient errors, and never execute packages.
The existing qualified worker is the only execution host.

Coverage admits at most one scan while no other scan or cleanup is active. It uses
the ordinary blocks, immutable matrix, artifact integrity, duplicate suppression,
worker-outage, deployment, cooldown and admission quotas, including ten new scans
per hour shared by all coverage targets. Public jobs sort ahead of coverage jobs.
A running job is not preempted: public work can still wait for that bounded job,
and prolonged foreground load can exhaust the coverage scan's normal deadline.
Pausing stops new coverage admission; use the existing audited cancel command if
a specific active scan also needs to stop. Completed includes inconclusive reports;
inspect the report outcome and coverage before drawing conclusions. Terminal
package failures are not automatically rescanned; infrastructure failures and
blocked targets require operator inspection.

Targets stay attached to their approved matrix. After a runtime matrix change,
review pending targets and worker compatibility before resuming. Older reports
remain discoverable. Do not enable maintainer accounts or their monitoring service
for this queue. Expand the corpus only after useful demand and operational capacity
justify it.

The initial [20-package pilot](qualification/coverage-pilot.json) pins versions
resolved from npm on October 9, 2026. It covers HTTP servers and clients, validation,
UI libraries, utilities, logging and native prerequisites. This is a curated
starting set, not a download ranking or a claim that every package will pass.

The [October coverage research](coverage-research-2026-10.md) selects 30 additional
package names using upstream runtime questions, documentation and npm adoption.
Its [exact-version import](qualification/coverage-expansion-2026-10.json) is an
operator-reviewed expansion, not a change to admission limits or an automatic
release monitor. Check coverage status for execution progress; inclusion in the
file does not mean that a report has completed or Google has indexed it.

## Opt-in recovery on the worker's libvirt host

On a host where the local worker image is `/var/lib/libvirt/images/compatlab-worker-01.qcow2`,
an existing libvirt operator with a persistent user manager can install the following timer.
Confirm the domain UUID and disk path against the approved inventory first.
This is separate from VPS deployment and runs on the hypervisor only.

```sh
virsh -c qemu:///system domblklist compatlab-worker-01
install -Dm644 infra/worker_space.py ~/.local/lib/compatlab/worker_space.py
install -d ~/.config/compatlab ~/.config/systemd/user
printf 'WORKER_UUID=%s\n' "$(virsh -c qemu:///system domuuid compatlab-worker-01)" > ~/.config/compatlab/worker-space.env
install -m644 infra/compatlab-worker-space.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now compatlab-worker-space.timer
```

The timer requires a paused I/O state, only a vda no-space error and an actual
reading below 40 GiB while paused. It samples every minute and waits for
at least 55 GiB free for ten minutes, resetting the wait after missed samples.
It rechecks the VM and free space before one resume attempt per observed VM
instance in the user manager's runtime directory. It never frees files or
changes admission. A running VM can retain an old block error.
Stop the timer and any active check before host maintenance with
`systemctl --user disable --now compatlab-worker-space.timer` and
`systemctl --user stop compatlab-worker-space.service`.

Review `journalctl --user -u compatlab-worker-space.service` and the existing
worker and storage alerts. Unobserved, ambiguous and repeated faults need
manual diagnosis. Check the reconciled heartbeat, guard, a real scan and a
fresh backup after recovery. This cannot provide dedicated storage or prevent
other workloads filling the filesystem.

### Curated release watch

The VPS runs `compatlab-release-watch.timer` daily at 00:10 UTC with up to ten minutes of jitter.
The reviewed list of 24 package names lives in `watchedPackages` in `packages/catalog/src/coverage.ts`.
The operator reads the active web matrix, resolves npm latest tags sequentially with five-second
deadlines, and submits exact, published versions through the existing curated queue. The watch
never uses search terms, user files or maintainer accounts. It follows the tag at poll time
and can miss intermediate releases. A new matrix can enqueue the same version again.

The watch skips paused coverage, paused admission, deployment and unavailable workers. It never
resumes coverage. To suspend scheduled checks alone, stop and mask the timer. To stop new curated
admission use `sudo compatlab-admin coverage-pause --reason 'Operator maintenance'`.
Check `sudo systemctl list-timers compatlab-release-watch.timer` and
`sudo journalctl -u compatlab-release-watch -n 20`. A partial metadata failure lists affected
package names and fails the service after queuing valid targets. Run
`sudo systemctl start compatlab-release-watch.service` to repeat the check after recovery.
The unique package/version/matrix key suppresses duplicates even on repeated runs. Inspect
blocked or failed targets through coverage-status. The watch never retries terminal scans.

### Ranked exact versions

After the latest-tag check, the same service can enqueue up to 24 additional exact versions
once per UTC day. This is a selection budget. The worker still admits at most one coverage
scan at a time and ten per hour across all coverage sources. The ranking step counts pending
and submitted targets across all matrices before fetching demand and again before enqueueing.
It fills only the space below 24 outstanding targets, leaving the separate 200-target hard
limit for the latest-tag watch and operator imports. A separate audit event for `operator:coverage-ranking` makes retries and
concurrent invocations idempotent. With the deployed grants the database records the operator
role as the actor and the scheduler identity in `details.claimedActor`.
The daily cap applies across matrices. The watch checks
capacity, maintenance and worker availability again after the network calls and skips a
truncated or changing catalog. The ordinary coverage worker resolves the exact version before
admission. All existing block, priority, rate and sandbox limits apply. No code runs in the watch.

The reviewed [snapshot](qualification/coverage-public-locks-2026-12.csv) identifies 64 public
npm lockfiles by repository and SHA-256. These are the discovery files from the December 24
comparison. The other 11 projects were held out. Update `coverage-pins.ts` in a reviewed PR
when refreshing the sample. Count each exact npm name/version once per file, exclude alternate
sources, and keep missing versions seen in at least three projects for reviewed package names.
The December 26 expansion adds 280 reviewed pins to the previous 167, for 447 exact versions
across 312 names. The new set focuses on remaining gaps in at least five discovery projects
or at least five potential missing children, subject to the three-project floor. These
additional pins had npm metadata with matching identity, SHA-512 integrity,
no deprecation marker, no OS or CPU restriction and no install hooks when reviewed. A pin
already covered by the active matrix or queued by an operator is skipped. For each pin, follow dependencies
through integrity-bearing top-level node_modules entries. Record missing non-@types children
seen in two or more trees for that pin, capped at 32 by frequency. Hoisting, version conflicts,
platform choices and registry drift make these estimates. They never become evidence or
independent scan requests.

The ranking starts with 40 points for lockfile frequency (linear up to 35 projects), 30 for
additional missing versions (up to 15), 20 for weekly downloads (log10 of one plus downloads,
capped at 100 million), and 10 for earlier-environment evidence needing a refresh.
[Weekly npm counts](https://github.com/npm/registry/blob/main/docs/download-counts.md)
include automation. First rank eligible pins with download counts set to zero to shortlist
up to 72 distinct names. Only those names compete in this run. A less frequent pin with
many weekly downloads may have to wait for later runs. The shortlist changes as gaps close.
Fetch weekly counts for each shortlisted name once in batches of four with a
two-second timeout. The watch waits 32 seconds between batches outside database transactions.
This limits bursts to four requests and leaves room in the 15-minute service timeout for
up to 72 lookups plus the separate latest-tag checks. A production test with two
large groups hit HTTP 429 even after a 65-second gap. On a 429 the watch finishes the current
batch and stops asking for counts for the rest of that run. Unavailable names, including
those skipped after throttling, appear under `ranked.failed` in the service journal. A missing
count contributes zero. Existing latest checks remain independent.
Refresh the catalog and recheck exclusions after the network calls. Recompute marginal gains after each choice and take at most one version per name per batch.
Current evidence, excluded versions, operator skips and already queued work are ineligible.
The journal shows the selected pins and scores. Check actual outcomes with
`sudo compatlab-admin coverage-status`.
