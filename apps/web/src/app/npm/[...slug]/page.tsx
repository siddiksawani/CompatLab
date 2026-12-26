import { notFound } from "next/navigation";
import { Breadcrumbs } from "../../../components/breadcrumbs";
import { CompatibilityAnswers } from "../../../components/compatibility-answers";
import { Copy } from "../../../components/copy";
import { FailureDetails } from "../../../components/failure-details";
import {
  labels,
  observedDate,
  packageEvidencePath,
  packageOverviewPath,
  packageUrl,
} from "../../../components/labels";
import { PackageOverview } from "../../../components/package-overview";
import { ProjectLink } from "../../../components/project-link";
import { RuntimeMatrix } from "../../../components/runtime-matrix";
import { plannedCoverageSummary, versionPageAnswer } from "../../../server/compatibility-copy";
import { badgeAvailable, badgeGroupCount, badgeMarkdown } from "../../../server/loading-badge";
import { pageMetadata, publicOrigin } from "../../../server/metadata";
import {
  otherReportObservations,
  packageEvidence,
  packageOverview,
} from "../../../server/package-evidence";
import { parsePackageNamePath, parsePackagePath } from "../../../server/package-path";
import { recordPageUsage } from "../../../server/usage";

type Props = { params: Promise<{ slug: string[] }> };
async function load({ params }: Props) {
  const target = parsePackagePath((await params).slug);
  if (!target) notFound();
  const evidence = await packageEvidence(target.name, target.version);
  if (!evidence) notFound();
  return evidence;
}

export async function generateMetadata(props: Props) {
  const packageName = parsePackageNamePath((await props.params).slug);
  if (packageName) {
    const overview = await packageOverview(packageName);
    if (!overview) notFound();
    return pageMetadata(
      `${packageName} compatibility with Node.js, Bun and Deno`,
      `${versionPageAnswer(overview.summary)} Compare tested releases, runtime versions and import and require results.`,
      packageOverviewPath(packageName),
    );
  }
  const { summary } = await load(props);
  const { name, version } = summary.artifact;
  return pageMetadata(
    `${name}@${version} loading tests on Node.js, Bun and Deno`,
    `${versionPageAnswer(summary)} ${summary.coverageComplete ? "Import and require evidence." : "Coverage is limited."}`,
    packageEvidencePath(name, version),
  );
}

export default async function PackageEvidencePage(props: Props) {
  const packageName = parsePackageNamePath((await props.params).slug);
  if (packageName) {
    const overview = await packageOverview(packageName);
    if (!overview) notFound();
    return <PackageOverview overview={overview} />;
  }
  const { summary, available } = await load(props);
  const [otherObservations] = await Promise.all([
    otherReportObservations(summary.id),
    recordPageUsage("package_page", available.matchesCurrentMatrix ? "current" : "earlier"),
  ]);
  const { name, version } = summary.artifact;
  const reportPath = `/reports/${summary.id}`;
  const badgeModes = (["import", "require"] as const).filter((mode) =>
    badgeAvailable(summary, mode),
  );
  const badgeGroups = badgeGroupCount(summary);
  return (
    <section className="page report">
      <Breadcrumbs
        items={[
          { name: "Home", path: "/" },
          { name: "npm compatibility", path: "/npm/compatibility" },
          ...(name === "compatibility" ? [] : [{ name, path: packageOverviewPath(name) }]),
          { name: `${name}@${version}`, path: packageEvidencePath(name, version) },
        ]}
      />
      <a className="back" href={packageUrl(name, version)}>
        Choose a version or request a scan
      </a>
      <h1 className="package-title">
        {name} <span className="version">{version}</span>
      </h1>
      <p className="lede">
        {versionPageAnswer(summary)} {plannedCoverageSummary(summary)} The checks measure module
        loading. Test the calls your application makes separately.
      </p>
      <p className="muted">Observed {observedDate(summary.observedAt)} · Linux amd64 / glibc</p>
      <ProjectLink />
      {!available.matchesCurrentMatrix && (
        <aside className="notice warning">
          <strong>Earlier execution environment</strong>
          <p>
            The service now uses a different environment. These results describe only the runtime
            versions and images shown here.
          </p>
        </aside>
      )}
      <section className="report-section">
        <h2>Loading results</h2>
        <RuntimeMatrix report={summary} reportId={summary.id} />
        <p className="fine">
          Import uses ESM; require uses CommonJS. Results cover the package root and selected
          explicit subpaths. Select a result to inspect its evidence.
        </p>
      </section>
      <CompatibilityAnswers report={summary} />
      {summary.preparation.failure && (
        <section className="report-section">
          <h2>Preparation did not complete</h2>
          <FailureDetails failure={summary.preparation.failure} />
        </section>
      )}
      {!!summary.missingOptionalPeers.length && (
        <aside className="notice warning">
          <h2>Missing optional peers</h2>
          <p>
            Installation can succeed while an import or require still needs one of these peers. The
            affected checks are inconclusive. Find your entry in the report and repeat its load with
            and without the peer before testing the feature.
          </p>
          <ul>
            {summary.missingOptionalPeers.map((peer) => (
              <li key={`${peer.name}@${peer.range}`}>
                <code>{peer.name}</code> {peer.range}
              </li>
            ))}
          </ul>
          {summary.missingOptionalPeersTruncated && (
            <p>
              This list is limited to 16 requirements. The full report retains the remaining
              evidence.
            </p>
          )}
        </aside>
      )}
      <section className="report-section">
        <h2>Source evidence and limitations</h2>
        <p>
          This page selects an eligible observation for this exact version, preferring the current
          environment. The selection can change after a rescan or reclassification. Cite the
          observation link below when referring to these results.
        </p>
        <div className="actions">
          <a className="button" href={reportPath}>
            Full report and provenance
          </a>
          <a href={`/api/v1/reports/${summary.id}/summary`}>Compact JSON</a>
          <a href={`/history?${new URLSearchParams({ name })}`}>Report history</a>
        </div>
        <p className="fine">
          Matrix {summary.matrix.revision} · Classifier {summary.classifierRevision} · Install
          scripts disabled
        </p>
        <ul>
          {summary.limitations.map((limitation) => (
            <li key={limitation}>{limitation}</li>
          ))}
        </ul>
        <a href="/methodology">How the tests work</a>
      </section>
      {otherObservations.length > 0 && (
        <section className="report-section" aria-labelledby="other-observations">
          <h2 id="other-observations">Other observations for this version</h2>
          <ul>
            {otherObservations.map((observation) => (
              <li key={observation.id}>
                <a href={`/reports/${observation.id}`}>
                  {observation.observedAt
                    ? `Observed ${observedDate(observation.observedAt)}`
                    : "Observation with no retained date"}
                  {" · "}Matrix {observation.matrixRevision}
                </a>
                {" · "}
                {labels[observation.outcome]}
              </li>
            ))}
          </ul>
        </section>
      )}
      {badgeModes.length > 0 && (
        <section className="report-section">
          <h2>README badge</h2>
          <p>
            Share the recorded root loading result for this exact version. The badge links to the
            observation and its runtime versions. It covers the selected loading mode.
          </p>
          {badgeModes.map((mode) => {
            return (
              <details key={mode}>
                <summary>Root {mode} badge</summary>
                {Array.from({ length: badgeGroups }, (_, index) => {
                  const group = index + 1;
                  const snippet = badgeMarkdown(publicOrigin(), summary.id, mode, group);
                  const label = `Copy root ${mode} badge Markdown`;
                  return (
                    <div key={group}>
                      <Copy
                        value={snippet}
                        label={badgeGroups === 1 ? label : `${label} (${group} of ${badgeGroups})`}
                      />
                      <pre>
                        <code>{snippet}</code>
                      </pre>
                    </div>
                  );
                })}
              </details>
            );
          })}
        </section>
      )}
    </section>
  );
}
