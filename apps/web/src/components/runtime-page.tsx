import type { ReactNode } from "react";
import { checkers, migrations, nativeAddons } from "../content/runtime-pages";
import { Breadcrumbs } from "./breadcrumbs";
import { ProjectChecker } from "./project-checker";

type Target = keyof typeof checkers;

export function RuntimeChecker({ target, children }: { target: Target; children: ReactNode }) {
  const info = checkers[target];
  return (
    <section className="page report scan">
      <Breadcrumbs
        items={[
          { name: "Home", path: "/" },
          { name: "Project checker", path: "/scan" },
          { name: target, path: info.path },
        ]}
      />
      <h1>{info.title}</h1>
      <p className="lede">
        Check an npm, pnpm, Bun or Yarn lockfile for {target}. Run the command in your terminal or
        use the browser checker below. Your file stays local.
      </p>
      <ProjectChecker target={target} />
      <h2>Read the {target} results</h2>
      <p>
        Check the runtime version next to each result. Switch between import and require to match
        your code. Select All runtimes to compare against Node.js.
      </p>
      <p>
        An exact match means the name and version appear in the catalog. Rows marked as installed
        dependencies were tested in another package’s environment. A range suggestion from
        package.json can differ from the version you installed.
      </p>
      {children}
      <p>
        <a href={migrations[target].path}>{migrations[target].title}</a> ·{" "}
        <a href={nativeAddons.path}>Check native addons</a> · <a href="/methodology">How we test</a>
      </p>
    </section>
  );
}

export function MigrationCheck({ target }: { target: Target }) {
  return (
    <div className="article-example">
      <strong>Check your dependency tree before changing it</strong>
      <p>
        Run <code>npx compatlab --runtime {target.toLowerCase()}</code> in your project with Node.js
        22+ or check the same lockfile in your browser. Review failed imports first and test missing
        versions in your application.
      </p>
      <div className="actions project-links">
        <a className="button" href={checkers[target].path}>
          Check my lockfile for {target}
        </a>
        <a href={`${checkers[target].path}#example`}>Try a public example</a>
      </div>
    </div>
  );
}
