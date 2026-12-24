import { Breadcrumbs } from "../../components/breadcrumbs";
import { ProjectChecker } from "../../components/project-checker";
import { RuntimeLinks } from "../../components/runtime-links";
import { migrationArticle } from "../../content/articles";
import { pageMetadata } from "../../server/metadata";

export const metadata = pageMetadata(
  "npm compatibility checker for Node.js, Bun and Deno",
  "Check npm, pnpm, Bun and Yarn lockfiles against exact-version import and require results. Paste text, choose a file or try an example. No upload required.",
  "/scan",
);

export default function ScanPage() {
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
        See which dependencies load on Node.js, Bun and Deno. Choose a file or paste its contents.
        Your file or pasted text stays in this tab.
      </p>
      <ProjectChecker />
      <h2>How to use the results</h2>
      <p>
        Use text <code>bun.lock</code> or <code>yarn.lock</code> (Classic or modern Yarn) to compare
        the whole lockfile, including development packages. The checker does not read binary
        bun.lockb files. A lockfile can include optional packages that are absent from your
        installed tree.
      </p>
      <p>
        Use <code>pnpm-lock.yaml</code> (lockfile 6 or 9) or <code>package-lock.json</code> for
        exact versions, including transitive dependencies. For pnpm we follow dependencies and
        optional dependencies from all workspace importers. A <code>package.json</code> checks
        direct and optional declarations. For a range such as <code>^5.0.0</code>, the highest
        matching catalog version is shown separately. Only a resolved version can establish an exact
        match. Peer declarations alone are excluded.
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
      <RuntimeLinks />
    </section>
  );
}
