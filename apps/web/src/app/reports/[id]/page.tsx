import { reportIsDiscoverable } from "@compatlab/catalog/web";
import { reportEnvelopeSchema } from "@compatlab/contracts";
import { displayIdentifier } from "@compatlab/engine";
import Image from "next/image";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Breadcrumbs } from "../../../components/breadcrumbs";
import { ActivitySignal } from "../../../components/browser-activity";
import { CompatibilityAnswers } from "../../../components/compatibility-answers";
import { Copy } from "../../../components/copy";
import { DependencyResults } from "../../../components/dependency-results";
import { cellAnchor, entryPath, selectEntry } from "../../../components/entry-result";
import { Evidence } from "../../../components/evidence";
import { FailureDetails } from "../../../components/failure-details";
import {
  coverageSummary,
  isolationLimited,
  labels,
  observedDate,
  packageEvidencePath,
  packageUrl,
} from "../../../components/labels";
import { NonPassingEntries } from "../../../components/non-passing-entries";
import { ProjectLink } from "../../../components/project-link";
import { RuntimeMatrix } from "../../../components/runtime-matrix";
import { SectionNavigation } from "../../../components/section-navigation";
import { SelectedEntry } from "../../../components/selected-entry";
import { compatibilityDescription } from "../../../server/compatibility-copy";
import { pageMetadata } from "../../../server/metadata";
import { publicRead, webRuntime } from "../../../server/runtime";
import { recordPageUsage } from "../../../server/usage";

const loadReport = cache(async (id: string) => {
  const response = await publicRead(`/api/v1/reports/${encodeURIComponent(id)}`);
  if ([400, 404].includes(response.status)) notFound();
  if (!response.ok) throw new Error("Report unavailable.");
  return reportEnvelopeSchema.parse(await response.json());
});
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { report, status } = await loadReport((await params).id);
  const { name, version } = report.artifact;
  const observed = report.observedAt ? observedDate(report.observedAt) : null;
  return pageMetadata(
    `${name}@${version} loading report${observed ? ` · ${observed}` : ""}`,
    `${status.current ? "" : "Historical report. "}${observed ? `Observed ${observed}. ` : ""}${compatibilityDescription(report)}`,
    `/reports/${report.id}`,
    status.current && (await reportIsDiscoverable(webRuntime().catalog.db, report.id)),
  );
}
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cell?: string | string[]; entry?: string | string[] }>;
}) {
  const { report, status } = await loadReport((await params).id);
  await recordPageUsage("report_page", status.current ? "available" : "historical");
  const query = await searchParams;
  const selected = selectEntry(report.cells, query);
  const reportPath = selected
    ? entryPath(report.id, selected.cell, selected.entry.index)
    : `/reports/${report.id}`;
  const base = `/api/v1/reports/${report.id}`;
  const command = `sudo "$(command -v node)" apps/cli/dist/bin.js reproduce ./${report.id}-reproduction.json --rebuild --lockfile ./package-lock.json --json`;
  const runtimeLabels = new Map(
    report.matrix.images.map((image) => [
      image.profileId,
      `${image.kind === "node" ? "Node.js" : image.kind === "bun" ? "Bun" : "Deno"} ${image.version}`,
    ]),
  );
  const peers = new Map<string, { name: string; range: string; examples: Map<string, string> }>();
  for (const cell of report.cells) {
    for (const entry of cell.entries) {
      const peer = entry.failure?.optionalPeer;
      if (!peer) continue;
      const key = JSON.stringify([peer.name, peer.range]);
      const detail = peers.get(key) ?? { ...peer, examples: new Map<string, string>() };
      const label = `${runtimeLabels.get(cell.profileId) ?? cell.profileId} · ${cell.mode === "esm" ? "import" : "require"} ${displayIdentifier(entry.specifier)}`;
      if (!detail.examples.has(label))
        detail.examples.set(label, entryPath(report.id, cell, entry.index));
      peers.set(key, detail);
    }
  }
  const staticJson = JSON.stringify(report.preparation.staticObservations, null, 2);
  return (
    <section className="page report">
      <Breadcrumbs
        items={[
          { name: "Home", path: "/" },
          { name: "npm compatibility", path: "/npm/compatibility" },
          {
            name: `${report.artifact.name}@${report.artifact.version}`,
            path: packageEvidencePath(report.artifact.name, report.artifact.version),
          },
          { name: "Test report", path: `/reports/${report.id}` },
        ]}
      />
      <a className="back" href={packageUrl(report.artifact.name, report.artifact.version)}>
        ← Package details
      </a>
      <div className="report-title">
        <div>
          <p className="eyebrow">Runtime evidence / {report.evidenceLevel.replaceAll("_", " ")}</p>
          <h1 className="package-title">
            {report.artifact.name} <span className="version">{report.artifact.version}</span>
          </h1>
          <p className="muted">Observed {observedDate(report.observedAt)} · Linux amd64 / glibc</p>
          <p className="fine">
            Classified {observedDate(report.classifiedAt)} · {report.classifierRevision}
          </p>
        </div>
        <div className="actions">
          <ProjectLink />
          <a className="button secondary" href={`${base}/json`}>
            Download JSON
          </a>
          <ActivitySignal action="evidence_opened" />
          <Copy
            share
            label="Copy report link"
            value={`${webRuntime().config.origin}${reportPath}`}
          />
        </div>
      </div>
      {!status.current && (
        <aside className="notice warning">
          <strong>Historical evidence</strong>
          <p>
            {status.invalidationReason ||
              (!status.policyAllowed
                ? "This artifact or runtime profile is unavailable under the current policy."
                : "A newer classification has replaced this report.")}
          </p>
          {status.replacedBy && (
            <a
              href={
                selected
                  ? entryPath(status.replacedBy, selected.cell, selected.entry.index)
                  : `/reports/${status.replacedBy}`
              }
            >
              Open the replacement report →
            </a>
          )}
        </aside>
      )}
      <p className="report-links">
        <a href={packageEvidencePath(report.artifact.name, report.artifact.version)}>
          Version summary
        </a>{" "}
        · Observation {status.observationRevision ?? 0} ·{" "}
        <a href={`/history?${new URLSearchParams({ name: report.artifact.name })}`}>
          Report history
        </a>{" "}
        · <a href="/account">Maintainer tools (coming soon)</a>
      </p>
      {status.previousReportId && (
        <p>
          <a href={`/compare?before=${status.previousReportId}&after=${report.id}`}>
            Compare with the previous observation
          </a>
        </p>
      )}
      {selected ? (
        <SelectedEntry report={report} selected={selected} origin={webRuntime().config.origin} />
      ) : query.cell !== undefined || query.entry !== undefined ? (
        <aside className="notice warning" role="status">
          This entry selection is not available in this report. Choose an entry from the runtime
          matrix below.
        </aside>
      ) : null}
      <div className="report-sharing">
        <a className="badge-preview" href={`/api/v1/badges/${report.id}.svg`}>
          <Image
            unoptimized
            width={600}
            height={28}
            className="evidence-badge"
            src={`/api/v1/badges/${report.id}.svg`}
            alt={`Immutable loading evidence badge for ${report.artifact.name}`}
          />
        </a>
        <Copy
          share
          label="Copy evidence badge Markdown"
          value={`[![CompatLab loading evidence](${webRuntime().config.origin}/api/v1/badges/${report.id}.svg)](${webRuntime().config.origin}/reports/${report.id})`}
        />
      </div>
      <div className="report-summary">
        <div>
          <span className={`result ${report.outcome}`}>{labels[report.outcome]}</span>
          <p>
            {report.coverageComplete
              ? "All applicable planned loading observations completed."
              : "Coverage is limited. Inspect the groups and omissions below."}
          </p>
        </div>
        <p className="fine">
          This is loading evidence. It does not establish functional correctness or package safety.
        </p>
      </div>
      {report.cells.some((cell) => (cell.coverage.prerequisiteLimited ?? 0) > 0) && (
        <aside className="notice warning" aria-label="Optional peer requirements">
          <strong>Why an optional peer stopped a load</strong>
          <p>
            The package could install without the peer, but these entries tried to load it. The peer
            was missing in our test install. Runtime compatibility for those entries is
            inconclusive.
          </p>
          <ul>
            {Array.from(peers)
              .slice(0, 16)
              .map(([key, { name, range, examples }]) => (
                <li key={key}>
                  <strong>
                    <code>{name}</code> · declared range <code>{range}</code>
                  </strong>
                  <ul>
                    {Array.from(examples)
                      .slice(0, 8)
                      .map(([label, href]) => (
                        <li key={href}>
                          <a href={href}>{label}</a>
                        </li>
                      ))}
                  </ul>
                  {examples.size > 8 && (
                    <span>{examples.size - 8} more affected loads in the details below.</span>
                  )}
                </li>
              ))}
          </ul>
          {peers.size > 16 && <p>Showing 16 peers. See the entries below for the rest.</p>}
          <p>
            If you use an affected entry, check whether the package can resolve the peer in your
            app. In a disposable project, repeat that load with and without a version in the
            declared range. Keep the runtime and package versions fixed, then test the feature.
            Other failures may have different causes.
          </p>
        </aside>
      )}
      {report.cells.some(isolationLimited) && (
        <aside className="notice warning" aria-label="Batch failures after an earlier failure">
          <strong>Some batch failures followed an earlier failed load</strong>
          <p>
            A subpath batch shares one process. An entry that fails after another entry failed in
            that process may depend on state the earlier load left behind. Up to four such entries
            per batch are loaded again, each in a fresh sandbox. The fresh result decides the entry;
            entries without one are inconclusive.
          </p>
          <p>
            The original batch observations remain in the evidence. The cause of the batch failures
            is not established.
          </p>
        </aside>
      )}
      <SectionNavigation
        sections={[
          { id: "runtime-matrix", label: "Runtime matrix" },
          { id: "compatibility", label: "Compatibility answers" },
          { id: "preparation", label: "Preparation" },
          { id: "evidence", label: "Evidence" },
          ...(report.dependencies ? [{ id: "dependencies", label: "Dependencies" }] : []),
          { id: "reproduction", label: "Reproduce" },
          { id: "limitations", label: "Limits" },
        ]}
      />
      <section className="report-section" id="runtime-matrix">
        <div className="section-heading">
          <h2>Runtime matrix</h2>
          <span className="fine">
            {report.matrix.images.length} pinned runtimes · {report.matrix.revision}
          </span>
        </div>
        <RuntimeMatrix report={report} />
        <p className="fine">
          Import uses ESM; require uses CommonJS. Root modes use fresh sandboxes. Subpath batches
          share module caches and globals. Select a result to inspect its evidence.
        </p>
      </section>
      <CompatibilityAnswers report={report} />
      <section className="report-section" id="preparation">
        <h2>Shared preparation</h2>
        <div className="preparation-summary">
          <span className={`result ${report.preparation.outcome}`}>
            {labels[report.preparation.outcome]}
          </span>
          <p>
            {report.preparation.installedCount} installed packages ·{" "}
            {report.preparation.omittedOptionalCount} optional dependencies omitted · lifecycle
            scripts disabled
          </p>
        </div>
        {report.preparation.failure && <FailureDetails failure={report.preparation.failure} />}
        <p className="fine">
          The omitted count covers locked optional dependencies. Optional peers are separate and are
          not automatically installed.
        </p>
        <details>
          <summary>Static manifest, native and script observations</summary>
          <p className="fine">
            Static indicators are context; their presence alone does not establish a prerequisite or
            failure.
          </p>
          <textarea
            className="log-text"
            aria-label="Static observations"
            readOnly
            rows={12}
            value={staticJson.slice(0, 8192)}
          />
          {staticJson.length > 8192 && (
            <p>Preview truncated. Download JSON for all retained observations.</p>
          )}
        </details>
      </section>
      <section className="report-section" id="evidence">
        <h2>Coverage and evidence</h2>
        {report.cells.map((cell) => (
          <details
            className="cell-details"
            id={cellAnchor(cell)}
            key={`${cell.profileId}-${cell.group}-${cell.mode}`}
          >
            <summary>
              <span>
                {runtimeLabels.get(cell.profileId) ?? cell.profileId} ·{" "}
                {cell.group === "root" ? "Root" : "Subpaths"} ·{" "}
                {cell.mode === "esm" ? "ESM import" : "CommonJS require"}
              </span>
              <span className={`result ${cell.outcome}`}>{labels[cell.outcome]}</span>
            </summary>
            <div className="detail-content">
              <p>
                {coverageSummary(cell.coverage)} · {cell.coverage.observed} observed of{" "}
                {cell.coverage.planned ?? "unknown"} planned
              </p>
              {(cell.coverage.prerequisiteLimited ?? 0) > 0 && (
                <p className="fine">
                  Missing optional peers explain {cell.coverage.prerequisiteLimited} of{" "}
                  {cell.coverage.failed} recorded failed load attempts.
                </p>
              )}
              {isolationLimited(cell) && (
                <p className="fine">
                  After an earlier failure in the same batch process,{" "}
                  {cell.coverage.isolationPassed ?? 0} of {cell.coverage.failed} recorded failed
                  load attempts loaded in a fresh process and{" "}
                  {cell.coverage.isolationUnconfirmed ?? 0} were not confirmed.
                </p>
              )}
              {cell.failure && <FailureDetails failure={cell.failure} />}
              <NonPassingEntries reportId={report.id} cell={cell} />
              {cell.runId ? (
                <Evidence reportId={report.id} runId={cell.runId} anchor={cellAnchor(cell)} />
              ) : (
                <p>No runtime observation was recorded for this group.</p>
              )}
            </div>
          </details>
        ))}
        {report.omissions && (
          <details className="omissions" id="planner-omissions">
            <summary>Planner omissions</summary>
            <dl className="counts">
              {Object.entries(report.omissions.counts).map(([reason, count]) => (
                <div key={reason}>
                  <dt>{reason.replaceAll("_", " ")}</dt>
                  <dd>{count}</dd>
                </div>
              ))}
            </dl>
            <ul>
              {report.omissions.samples.map((entry) => (
                <li key={`${entry.subpath}-${entry.reason}`}>
                  <code>{displayIdentifier(entry.subpath)}</code> —{" "}
                  {entry.reason.replaceAll("_", " ")}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <DependencyResults report={report} runtimeLabels={runtimeLabels} />
      {!!report.assertions?.length && (
        <section className="report-section" aria-label="Named assertion results">
          <h2>Named assertion results</h2>
          <p>
            These observations test only the stated behavior. Their outcomes are separate from
            automatic loading above. A failure may originate in the probe or package.
          </p>
          {report.assertions.map(({ definition, cells }) => (
            <div key={definition.digest}>
              <h3>{definition.manifest.name}</h3>
              <p>{definition.manifest.expectedBehavior}</p>
              <p>
                <a href={`https://github.com/${definition.repository}/commit/${definition.commit}`}>
                  Pinned source
                </a>{" "}
                · <code>{definition.digest}</code>
              </p>
              <p>
                Approved capabilities: no network; read-only package and fixture workspace; bounded
                temporary/output storage and processes. Timeout: {definition.manifest.timeoutMs} ms.
                Harness: {definition.harnessRevision}; policy: {definition.policyRevision}.
              </p>
              <ul>
                {cells.map((cell) => (
                  <li key={cell.profileId}>
                    <strong>
                      {cell.profileId}: {labels[cell.outcome]}
                    </strong>{" "}
                    · {cell.evidenceLevel.replaceAll("_", " ")}
                    {cell.failure && (
                      <p>
                        <code>{cell.failure.classification}</code>: {cell.failure.message}
                      </p>
                    )}
                    {cell.runId && (
                      <p>
                        <a href={`${base}/evidence?runId=${cell.runId}`}>Assertion evidence JSON</a>{" "}
                        · <a href={`${base}/logs?runId=${cell.runId}`}>Retained logs</a>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
      <section className="report-section" id="reproduction">
        <h2>Reproduce these inputs</h2>
        {report.preparation.snapshot ? (
          <>
            <p>
              Download the recorded inputs and exact dependency lock. These files do not include the
              CLI, runtime images or installed packages.
            </p>
            <div className="actions">
              <a href={`${base}/reproduction`}>Reproduction inputs</a>
              <a href={`${base}/lock`}>Exact package lock</a>
            </div>
            <p>
              <strong>Local replay requires setup.</strong> The CLI currently runs from the
              CompatLab source repository on a qualified Linux amd64/runsc host. Hosted runtime
              images are not yet distributed for public download; an operator must supply the exact
              images named in this report. A fresh image build does not substitute for them.{" "}
              <a href="/methodology#local-cli">CLI setup and replay requirements</a>
            </p>
            <details>
              <summary>Command for a configured host</summary>
              <p>
                Run from the built CompatLab repository with both downloads in that directory and
                the exact runtime images loaded. Rebuilding creates a new snapshot generation.
              </p>
              <Copy value={command} label="Copy reproduction command" />
              <pre>
                <code>{command}</code>
              </pre>
            </details>
            <p className="fine">
              {status.snapshotAvailable
                ? "The original worker last reported its sealed snapshot as available. Verified reuse requires those actual bytes in your local state directory."
                : "The recorded worker snapshot is unavailable. Retained identity and lock bytes do not guarantee a successful rebuild."}
            </p>
          </>
        ) : (
          <p>
            No sealed snapshot was produced. A runtime reproduction is unavailable; inspect the
            preparation failure above.
          </p>
        )}
        <details>
          <summary>Exact provenance</summary>
          <dl className="provenance">
            {Object.entries({
              artifact: `${report.artifact.name}@${report.artifact.version}`,
              integrity: report.artifact.integrity,
              tarball: report.artifact.tarballUrl,
              snapshot: report.preparation.snapshot?.id ?? "Unavailable",
              generation: report.preparation.snapshot?.generation ?? "Unavailable",
              lockDigest: report.preparation.snapshot?.lockDigest ?? "Unavailable",
              treeDigest: report.preparation.snapshot?.treeDigest ?? "Unavailable",
              installerImage: report.preparation.snapshot?.installerImage ?? "Unavailable",
              preparationProfile: report.preparation.profileRevision,
              harness: report.matrix.harnessRevision,
              planner: report.matrix.planRevision,
              policy: report.matrix.policyRevision,
              classifier: report.classifierRevision,
              classifiedAt: report.classifiedAt,
            }).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>
                  <code>{value}</code>
                </dd>
              </div>
            ))}
          </dl>
          {report.matrix.images.map((image) => (
            <div key={image.profileId} className="image-identity">
              <h4>{image.profileId}</h4>
              <p className="mono break">{image.imageId}</p>
              <p className="fine">
                Built {observedDate(image.builtAt)} · {image.recipeRevision}
              </p>
            </div>
          ))}
        </details>
      </section>
      <section className="report-section limitations" id="limitations">
        <h2>Evidence limitations</h2>
        <ul>
          {report.limitations.map((limitation) => (
            <li key={limitation}>{limitation}</li>
          ))}
        </ul>
      </section>
    </section>
  );
}
