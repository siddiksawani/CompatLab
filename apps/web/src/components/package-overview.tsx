import { guides } from "../content/troubleshooting";
import { versionPageAnswer } from "../server/compatibility-copy";
import type { packageOverview } from "../server/package-evidence";
import { recordPageUsage } from "../server/usage";
import { Breadcrumbs } from "./breadcrumbs";
import {
  labels,
  observedDate,
  packageEvidencePath,
  packageOverviewPath,
  packageUrl,
} from "./labels";
import { ProjectLink } from "./project-link";
import { RuntimeMatrix } from "./runtime-matrix";

const migrationChecks = new Map([
  [
    "sharp",
    "Resize a small fixture and verify the output dimensions on your deployment architecture. Loading alone cannot confirm that the native image libraries work.",
  ],
  [
    "axios",
    "Send a request to a local test server and check redirects, timeout handling and cancellation with the adapter your app uses.",
  ],
  [
    "jsdom",
    "Parse a fixture with your usual DOM options and assert the selectors and events your application depends on.",
  ],
  [
    "hono",
    "Exercise a route with your target runtime adapter and verify middleware ordering and streamed responses.",
  ],
  [
    "fastify",
    "Run a request through your registered plugins and verify the response schema and shutdown hooks.",
  ],
  [
    "zod",
    "Parse both a valid fixture and an invalid one. Compare transformed values and the issue paths your error handling reads.",
  ],
  [
    "better-sqlite3",
    "Open an in-memory database and verify a parameterized query and a rollback on the target platform.",
  ],
]);

type Overview = NonNullable<Awaited<ReturnType<typeof packageOverview>>>;
export async function PackageOverview({ overview }: { overview: Overview }) {
  const { summary, versions, available } = overview;
  const { name, version } = summary.artifact;
  await recordPageUsage("package_page", available.matchesCurrentMatrix ? "current" : "earlier");
  const guide = guides.find((item) => item.name === name);
  const peerNames = [...new Set(summary.missingOptionalPeers.map((peer) => peer.name))];
  return (
    <section className="page report">
      <Breadcrumbs
        items={[
          { name: "Home", path: "/" },
          { name: "npm compatibility", path: "/npm/compatibility" },
          { name, path: packageOverviewPath(name) },
        ]}
      />
      <h1 className="package-title">{name} compatibility</h1>
      <p className="lede">{versionPageAnswer(summary)}</p>
      <p className="muted">Observed {observedDate(summary.observedAt)} · Linux amd64 / glibc</p>
      <ProjectLink />
      {!available.matchesCurrentMatrix && (
        <p className="notice warning">
          Earlier execution environment. Check the runtime versions below against your own.
        </p>
      )}
      <section className="report-section">
        <h2>
          How {name}@{version} loads
        </h2>
        <RuntimeMatrix report={summary} reportId={summary.id} />
        <p>
          These results cover loading the published package. Check the calls your application makes
          separately.
        </p>
        {summary.preparation.failure && (
          <p>Preparation stopped before loading. {summary.preparation.failure.message}</p>
        )}
        {!!peerNames.length && (
          <p>
            Some entries needed optional peers missing from the test install, including{" "}
            {peerNames.slice(0, 5).join(", ")}. Check which paths your app uses.
          </p>
        )}
        <div className="actions">
          <a href={packageEvidencePath(name, version)}>Inspect {version} and its subpaths</a>
          <a href={`/reports/${summary.id}#reproduction`}>
            Reproduction details in the full report
          </a>
        </div>
      </section>
      <section className="report-section">
        <h2>Tested versions</h2>
        <p>
          Up to 50 releases, ordered by observation date. The first result may differ from npm’s
          latest release.
        </p>
        <ul className="compatibility-list">
          {versions.map((item) => (
            <li key={item.id}>
              <h3>
                <a href={packageEvidencePath(name, item.version)}>
                  {name}@{item.version}
                </a>
              </h3>
              <p>
                <span className={`result ${item.outcome}`}>{labels[item.outcome]}</span>{" "}
                {item.coverageComplete ? "Planned coverage complete" : "Coverage limited"}
              </p>
              <p>
                {item.runtimePins
                  .map(
                    (pin) =>
                      `${pin.kind === "node" ? "Node.js" : pin.kind === "bun" ? "Bun" : "Deno"} ${pin.version}`,
                  )
                  .join(" · ")}
              </p>
              <p className="fine">
                {observedDate(item.observedAt)}
                {!item.matchesCurrentMatrix && " · Earlier execution environment"}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <section className="report-section">
        <h2>Check your project</h2>
        {guide && (
          <p>
            <a href={guide.path}>{guide.title}</a>
          </p>
        )}
        {migrationChecks.has(name) && <p>{migrationChecks.get(name)}</p>}
        <p>
          Match the exact version of {name} in your lockfile, then test the import path and runtime
          you deploy.
        </p>
        <div className="actions">
          <a href={packageUrl(name)}>Choose another version or request a scan</a>
        </div>
      </section>
    </section>
  );
}
