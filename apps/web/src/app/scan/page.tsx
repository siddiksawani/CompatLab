import { reportControlError } from "@compatlab/catalog/web";
import { Breadcrumbs } from "../../components/breadcrumbs";
import { packageEvidencePath } from "../../components/labels";
import { decodeCatalog } from "../../components/project-catalog";
import { ProjectScanner } from "../../components/project-scanner";
import { migrationArticle } from "../../content/articles";
import { pageMetadata } from "../../server/metadata";
import { projectCatalog } from "../../server/project-catalog";

export const metadata = pageMetadata(
  "Check package.json compatibility with Node.js, Bun and Deno",
  "Compare a package.json or npm lockfile with exact-version import and require results. Check dependencies locally in your browser without uploading your project.",
  "/scan",
);

export default async function ScanPage() {
  const catalog = await projectCatalog().catch(() => {
    reportControlError("report_read_failed");
    return null;
  });
  const reports = catalog ? decodeCatalog(catalog).filter((report) => !report.via) : [];
  return (
    <section className="page report scan">
      <Breadcrumbs
        items={[
          { name: "Home", path: "/" },
          { name: "Project checker", path: "/scan" },
        ]}
      />
      <h1>Check your npm dependencies</h1>
      <p className="lede">
        Moving to Bun or Deno? Compare your project with recorded Node.js, Bun and Deno loading
        tests. Your file stays in this tab.
      </p>
      {catalog && reports.length ? (
        <ProjectScanner catalog={catalog} />
      ) : (
        <p role="alert">The report catalog is unavailable. Reload this page to try again.</p>
      )}
      {reports.length ? (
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
      <h2>How to use the results</h2>
      <p>
        Start with <code>package-lock.json</code> for exact versions, including transitive
        dependencies. A <code>package.json</code> checks direct and optional declarations. Ranges
        need a lockfile. Peer declarations alone are excluded.
      </p>
      <p>
        A dependency without its own report can still match if we loaded it while testing another
        package. Those rows name that package and version. The dependency’s own dependencies may
        resolve to different versions in your project.
      </p>
      <p>
        Each match compares the public npm name and version only. Check the source and integrity
        separately if you use a private registry or fork. Links, aliases and external sources
        identified in the file are skipped.
      </p>
      <p>
        Tests load the package root on pinned Linux runtimes. A passing import can still hide broken
        subpaths, native calls or application behaviour. Open the report for the individual checks,
        then run your app’s tests on your target runtime.
      </p>
      <p>
        <a href={migrationArticle.path}>Node.js migration checklist</a> ·{" "}
        <a href="/npm/compatibility/failures">Browse loading failures</a> ·{" "}
        <a href="/methodology">Test methodology</a>
      </p>
    </section>
  );
}
