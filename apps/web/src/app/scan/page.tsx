import { Breadcrumbs } from "../../components/breadcrumbs";
import { ProjectChecker } from "../../components/project-checker";
import { RuntimeLinks } from "../../components/runtime-links";
import { migrationArticle } from "../../content/articles";
import { pageMetadata } from "../../server/metadata";

export const metadata = pageMetadata(
  "npm compatibility checker for Node.js, Bun and Deno",
  "Run npx compatlab or check an npm, pnpm, Bun or Yarn lockfile in your browser. Compare Node.js, Bun and Deno loading results without uploading your file.",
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
        Compare your dependencies with recorded Node.js, Bun and Deno loading results. Run the
        command in your terminal or choose a file below. Both keep your file local.
      </p>
      <ProjectChecker />
      <h2 id="terminal">Check a single runtime in the terminal</h2>
      <p>
        Run <code>npx compatlab --runtime bun</code> from your project directory. Replace{" "}
        <code>bun</code> with <code>deno</code> or <code>node</code> to change runtimes. Add{" "}
        <code>--mode require</code> for CommonJS or <code>--json</code> for every row.
      </p>
      <p>
        The CLI looks for a lockfile first and falls back to <code>package.json</code>. If your
        project has several lockfiles, name one explicitly, for example{" "}
        <code>npx compatlab pnpm-lock.yaml --runtime deno</code>. The checker downloads the public
        catalog without installing or running your dependencies.
      </p>
      <h2>How to use the results</h2>
      <p>
        Start with the direct dependencies your app declares. The browser lists them first in both
        matches and gaps. Select “Show only direct dependencies” to focus on those entries. This
        includes optional dependencies and leaves out dev-only declarations. The totals at the top
        still cover the whole comparison.
      </p>
      <p>
        Direct labels use the manifest, the root of an npm v2/v3 or Bun lockfile, or the importers
        in a pnpm workspace. For Yarn and npm v1, use package.json to see direct declarations
        separately. A top-level lockfile entry alone can be a transitive dependency.
      </p>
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
        An optional peer can be skipped at install time and still be required by an import. A
        missing peer note describes the named runtime in our test install. Even if your lockfile
        lists the peer, check that the package can resolve it. Repeat the load with and without the
        peer, then test the feature you need.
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
