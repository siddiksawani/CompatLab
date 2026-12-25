import { reportControlError } from "@compatlab/catalog/web";
import { projectCatalog } from "../server/project-catalog";
import { packageEvidencePath } from "./labels";
import { ProjectCommand } from "./project-command";
import { ProjectScanner } from "./project-scanner";

export async function ProjectChecker({ target }: { target?: "Bun" | "Deno" }) {
  const catalog = await projectCatalog().catch(() => {
    reportControlError("report_read_failed");
    return null;
  });
  const reports = catalog?.reports ?? [];
  return (
    <>
      <ProjectCommand target={target} />
      {catalog && reports.length ? (
        <ProjectScanner catalog={catalog} target={target} />
      ) : (
        <p role="alert">The report catalog is unavailable. Reload this page to try again.</p>
      )}
      {!target && reports.length ? (
        <details className="scan-coverage">
          <summary>Browse the {reports.length} versions with a full report</summary>
          <ul>
            {reports
              .toSorted(
                (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
              )
              .map(({ name, version, id }) => (
                <li key={id}>
                  <a href={packageEvidencePath(name, version)}>
                    {name}@{version}
                  </a>
                </li>
              ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
