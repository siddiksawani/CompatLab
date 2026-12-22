import type { HostedReport } from "@compatlab/contracts";
import { displayIdentifier } from "@compatlab/engine";
import { labels } from "./labels";

type Dependency = NonNullable<HostedReport["dependencies"]>[number];

export function DependencyResults({
  report,
  runtimeLabels,
}: {
  report: HostedReport;
  runtimeLabels: ReadonlyMap<string, string>;
}) {
  const dependencies = report.dependencies ?? [];
  if (!dependencies.length) return null;
  const incomplete = dependencies.filter(({ results }) =>
    results.some(({ outcome }) => outcome !== "pass"),
  );
  const passed = dependencies.filter((dependency) => !incomplete.includes(dependency));
  return (
    <section className="report-section" id="dependencies">
      <h2>Installed dependencies</h2>
      <p>
        We also loaded the root of {dependencies.length} installed{" "}
        {dependencies.length === 1 ? "dependency" : "dependencies"} from this snapshot.{" "}
        {passed.length} loaded in every attempted runtime and mode. These results are separate from
        the outcome above.
      </p>
      <p className="fine">
        Dependencies share a process. A failure is reported only if it also happened in a fresh
        sandbox. Your project may resolve different versions of their own dependencies.
      </p>
      {incomplete.map((dependency) => (
        <details className="cell-details" key={identity(dependency)}>
          <summary>
            <code>{identity(dependency)}</code>
          </summary>
          <ul className="detail-content">
            {dependency.results
              .filter(({ outcome }) => outcome !== "pass")
              .map(({ profileId, mode, outcome, failure }) => (
                <li key={`${profileId}-${mode}`}>
                  {runtimeLabels.get(profileId) ?? profileId} ·{" "}
                  {mode === "esm" ? "ESM import" : "CommonJS require"}:{" "}
                  <span className={`result ${outcome}`}>{labels[outcome]}</span>
                  {failure && (
                    <p className="break">
                      <code>{failure.classification}</code>: {failure.message}
                    </p>
                  )}
                </li>
              ))}
          </ul>
        </details>
      ))}
      {passed.length > 0 && (
        <details className="cell-details">
          <summary>{passed.length} loaded in every attempted runtime and mode</summary>
          <ul className="detail-content">
            {passed.map((dependency) => (
              <li key={identity(dependency)}>
                <code>{identity(dependency)}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function identity({ name, version }: Dependency) {
  return displayIdentifier(`${name}@${version}`);
}
