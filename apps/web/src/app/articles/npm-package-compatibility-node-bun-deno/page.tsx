import type { Metadata } from "next";
import { headers } from "next/headers";
import { ArticleExample } from "../../../components/project-link";
import { DocumentLayout } from "../../../components/section-navigation";
import {
  compatibilityArticle as article,
  articleDate,
  migrationArticle,
  novemberStudyArticle,
} from "../../../content/articles";
import { pageMetadata, publicOrigin } from "../../../server/metadata";

const baseMetadata = pageMetadata(article.title, article.description, article.path);
export const metadata: Metadata = {
  ...baseMetadata,
  authors: [{ name: article.author, url: "https://github.com/siddiksawani/CompatLab" }],
  openGraph: {
    ...baseMetadata.openGraph,
    type: "article",
    publishedTime: article.publishedAt,
    modifiedTime: article.modifiedAt,
    authors: [article.author],
  },
};

const reports = {
  express: "/reports/282cda8a-7447-43b3-a4aa-5bcf57ddbb8f",
  preact: "/reports/141416b5-91ca-443e-98dd-4a077d938f54",
  zod: "/reports/3db91aae-f19a-4ba7-bc04-39443c27e622",
  zodLatest: "/reports/98dbec06-fdb3-4718-b60f-43f42171ad6c",
  agent: "/reports/6e840923-8326-48c6-8273-c4fe7e85d1c7",
};

export default async function CompatibilityArticle() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const origin = publicOrigin();
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: article.title,
    description: article.description,
    datePublished: article.publishedAt,
    dateModified: article.modifiedAt,
    inLanguage: "en",
    author: {
      "@type": "Organization",
      name: article.author,
      url: "https://github.com/siddiksawani/CompatLab",
    },
    publisher: { "@type": "Organization", name: "CompatLab", url: origin },
    mainEntityOfPage: origin + article.path,
    image: `${origin}/opengraph-image`,
    citation: Object.values(reports).map((path) => origin + path),
  };
  return (
    <DocumentLayout
      sections={[
        { id: "results", label: "The results" },
        { id: "express", label: "Express: loading passes" },
        { id: "preact", label: "Preact: missing peer" },
        { id: "zod", label: "Zod: coverage matters" },
        { id: "agent", label: "Unconfirmed batch failures" },
        { id: "method", label: "How we test" },
        { id: "your-package", label: "Check your package" },
      ]}
    >
      <script type="application/ld+json" nonce={nonce}>
        {JSON.stringify(structuredData).replaceAll("<", "\\u003c")}
      </script>
      <header className="article-header">
        <a href="/articles">Articles</a>
        <h1>{article.title}</h1>
        <p className="muted">
          By {article.author} ·{" "}
          <time dateTime={article.publishedAt}>{articleDate(article.publishedAt)}</time>
          {" · Updated "}
          <time dateTime={article.modifiedAt}>{articleDate(article.modifiedAt)}</time>
        </p>
        <p className="lede">
          Express loaded in all four runtime profiles. Preact’s root did too, while its server
          entries exposed missing prerequisites and uncertain results. Zod passed 80 loading checks
          and still received an inconclusive result. Each finding answers a different part of the
          compatibility question.
        </p>
      </header>
      <ArticleExample>
        Compare import and require for your Express version. Open its report to check whether the
        entry point your app uses was tested.
      </ArticleExample>
      <p>
        You have a Node.js application and want to try Bun or Deno. Before changing the start
        command, you need to know whether your dependencies will load. A package’s README may name
        Node versions, but it rarely covers the exact package release, import style and alternative
        runtime you intend to use.
      </p>
      <p>
        If you’re planning a migration, use the{" "}
        <a href={migrationArticle.path}>npm dependency checklist for Bun and Deno</a> to choose the
        first application tests for HTTP requests, schema parsing, image processing and gRPC.
      </p>
      <p>
        We built <a href="/">CompatLab</a> to collect that evidence. You select an exact published
        npm version, and we check its entry points across pinned Node.js, Bun and Deno runtimes. You
        can inspect the loading failures, coverage and environment in a public report. The engine is{" "}
        <a href="https://github.com/siddiksawani/CompatLab">open source</a>.
      </p>
      <p>
        The <a href={novemberStudyArticle.path}>November study of 100 npm packages</a> gives a
        broader view, with results per runtime and downloadable data.
      </p>
      <h2 id="results">Four packages, with the reports attached</h2>
      <aside className="notice" aria-label="Article correction">
        <strong>Correction, October 12, 2026</strong>
        <p>
          The original article called Preact and the Convex agent “Mixed results.” Their retained
          reports are now inconclusive. The classifier distinguishes missing optional peers and
          failures after an earlier failed load in the same batch. In particular, the Convex
          <code> /test</code> results were not confirmed in fresh processes and do not establish a
          runtime-specific defect. The links below use the October 11 classifications of the same
          October 5 executions. Raw evidence and observation dates are unchanged; this was not a
          rescan.
        </p>
      </aside>
      <p>
        These packages were tested on October 5, 2026. Each report uses Linux amd64 with glibc,
        Node.js 24.21.0, Node.js 26.10.0, Bun 1.4.2 and Deno 2.9.7. Install scripts stay disabled.
        Within each report, the runtimes read the same prepared dependency files.
      </p>
      <section
        className="article-table"
        aria-label="Package loading results"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this table.
        tabIndex={0}
      >
        <table>
          <caption>October 5 observations with their October 11 classifications</caption>
          <thead>
            <tr>
              <th scope="col">Package and report</th>
              <th scope="col">Root checks</th>
              <th scope="col">Subpath checks</th>
              <th scope="col">Overall result</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <a href={reports.express}>express@5.2.1</a>
              </th>
              <td>8 passed</td>
              <td>None planned</td>
              <td>Passed</td>
            </tr>
            <tr>
              <th scope="row">
                <a href={reports.preact}>preact@11.0.0</a>
              </th>
              <td>8 passed</td>
              <td>96 passed · 13 missing peer · 2 unconfirmed · 1 failure without diagnostics</td>
              <td>Inconclusive</td>
            </tr>
            <tr>
              <th scope="row">
                <a href={reports.zod}>zod@4.6.5</a>
              </th>
              <td>8 passed</td>
              <td>72 passed · wildcard omitted</td>
              <td>Inconclusive</td>
            </tr>
            <tr>
              <th scope="row">
                <a href={reports.agent}>@convex-dev/agent@0.7.3</a>
              </th>
              <td>8 passed</td>
              <td>24 passed · 6 missing peer · 8 unconfirmed · 2 failures without diagnostics</td>
              <td>Inconclusive</td>
            </tr>
          </tbody>
        </table>
      </section>
      <p>
        Eight root checks means one ESM <code>import</code> and one CommonJS <code>require</code>{" "}
        for each of the four runtime profiles. Counts measure loading operations, not distinct
        features. These selected examples are not a representative sample of npm and do not rank the
        runtimes. Reports also record exact image and dependency identities; a matching version
        number alone does not make two scans identical.
      </p>
      <h2 id="express">Express loads; your HTTP application still needs tests</h2>
      <p>
        In the <a href={reports.express}>Express 5.2.1 report</a>, import and require passed on both
        Node.js versions, Bun and Deno. The planner selected no explicit executable subpaths, so the
        result covers those eight root operations.
      </p>
      <p>
        That gives you a concrete first answer about npm package compatibility: this release
        resolved and evaluated in those environments. We did not start an Express server, send
        requests, exercise middleware or connect to a database. Before migrating an application, run
        its integration tests under the runtime you plan to deploy.
      </p>
      <h2 id="preact">Preact’s server entries need context</h2>
      <p>
        <a href={reports.preact}>Preact 11.0.0</a> passed its root checks across the matrix. Each
        runtime and loading mode then passed 12 of 14 subpath checks. The two non-passing entries
        were
        <code> preact/compat/server</code> and <code>preact/compat/server.browser</code>.
      </p>
      <p>
        Thirteen subpath checks identify a missing <code>preact-render-to-string</code> dependency.
        Preact’s <a href="https://registry.npmjs.org/preact/11.0.0">published manifest</a> declares
        it as an optional peer. The consumer workspace for this report installed Preact alone. A
        project that uses those server-rendering entry points needs to account for that peer.
      </p>
      <p>
        The remaining three checks are in Bun: one import failure has no captured diagnostic, and
        two later batch failures have no fresh-process confirmation. Their causes cannot all be
        attributed to the missing peer. The current overall result is inconclusive.
      </p>
      <p>
        The useful next step is to install the intended peer in your application and test its
        server-rendering path. We have not performed that follow-up in this report, so we cannot
        claim it resolves the full workflow. These observations describe this dependency snapshot;
        they do not establish a Bun-only or Deno-only defect.
      </p>
      <h2 id="zod">Zod passes its checks, but the wildcard remains untested</h2>
      <p>
        <a href={reports.zod}>Zod 4.6.5</a> passed both root modes and nine explicit subpaths per
        mode on all four profiles: 80 passed loading operations and zero recorded failures.
        CompatLab still labels the report inconclusive because the published export map also
        contains <code>./v4/locales/*</code>.
      </p>
      <p>
        The current planner checks explicit executable exports and records wildcard patterns as
        omitted coverage. We cannot claim complete coverage of that package’s exports from these
        observations. If your application imports a particular locale, include that import in your
        own tests. Passing the observed entries and covering all public entries are separate
        requirements.
      </p>
      <h3>Does Zod load in Bun and Deno when the overall result is inconclusive?</h3>
      <p>
        In a separate execution on October 12, 2026 at 21:26 UTC,{" "}
        <a href={reports.zodLatest}>Zod 4.6.7</a> again passed all 80 planned loading operations.
        That includes the root import in{" "}
        <a href={`${reports.zodLatest}?cell=bun_1_4_2-root-esm&entry=0#selected-result`}>
          Bun 1.4.2
        </a>{" "}
        and{" "}
        <a href={`${reports.zodLatest}?cell=deno_2_9_7-root-esm&entry=0#selected-result`}>
          Deno 2.9.7
        </a>
        , plus the root and explicit subpaths in Node.js 24.21.0 and 26.10.0. The unexpanded
        <code> ./v4/locales/*</code> pattern keeps overall coverage incomplete. It is not a recorded
        Bun or Deno loading failure.
      </p>
      <p>
        Match your actual import before using the result: <code>zod</code>, <code>zod/mini</code>{" "}
        and{" "}
        <a href={`${reports.zodLatest}?cell=bun_1_4_2-subpaths-esm&entry=7#selected-result`}>
          <code>zod/v4/core</code>
        </a>{" "}
        are different planned entries. A wildcard locale import needs its own check. In your
        application’s pinned dependency installation, load the same path and test a representative
        valid input, invalid input, transform and locale you depend on. Those schema behaviors were
        not exercised by this report. These observations use Linux amd64/glibc with install scripts
        and execution networking disabled.
      </p>
      <p>
        Use the <a href="/npm/zod/4.6.7">Zod 4.6.7 version summary</a> to find retained evidence for
        that version, or <a href="/packages?name=zod">choose another Zod version</a>. An older
        version’s pass does not answer the question for a new release.
      </p>
      <h2 id="agent">Different error messages do not confirm an independent failure</h2>
      <p>
        In <a href={reports.agent}>@convex-dev/agent 0.7.3</a>, all root checks passed. Each subpath
        batch passed three entries and recorded two failures. For <code>/react</code>, Node and Deno
        identify a missing optional React peer; Bun captured no error message. The later
        <code> /test</code> entry failed in the same process and was not independently confirmed in
        any of the eight runtime/mode combinations. Those entries are now inconclusive.
      </p>
      <section
        className="article-table"
        aria-label="Test subpath errors"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this table.
        tabIndex={0}
      >
        <table>
          <caption>Historical ESM batch errors for @convex-dev/agent/test; all unconfirmed</caption>
          <thead>
            <tr>
              <th scope="col">Runtime</th>
              <th scope="col">Recorded batch error, not an independently confirmed cause</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Node.js 24.21.0 and 26.10.0</th>
              <td>Type stripping under node_modules is unsupported.</td>
            </tr>
            <tr>
              <th scope="row">Bun 1.4.2</th>
              <td>
                <code>import.meta.glob is not a function</code>
              </td>
            </tr>
            <tr>
              <th scope="row">Deno 2.9.7</th>
              <td>Type stripping under node_modules is unsupported.</td>
            </tr>
          </tbody>
        </table>
      </section>
      <p>
        These messages remain useful investigation clues, but a shared batch’s earlier failure can
        affect later loads. They cannot establish how this entry behaves in a fresh process or which
        runtime is more compatible. Test the documented entry with its required tooling and
        dependencies in isolation before drawing that conclusion. The package root passed; its
        application behavior was not tested.
      </p>
      <h2 id="method">How we test Node, Bun and Deno compatibility</h2>
      <p>
        We prepare the published npm artifact with a pinned npm installer, retain its lockfile, then
        mount the same sealed dependency snapshot into each runtime’s sandbox. We disable lifecycle
        scripts during installation and networking during loading. The runtime profiles have bounded
        time, memory and output, with gVisor providing the execution boundary.
      </p>
      <p>
        Each root mode starts in a fresh sandbox. Subpaths run in ordered batches and share that
        batch’s module cache and globals. Reports expose those choices alongside omitted entries,
        failures and exact runtime images. Read the <a href="/methodology">methodology</a> for the
        full scope and limits.
      </p>
      <p>
        Import style deserves its own check. Node’s{" "}
        <a href="https://nodejs.org/api/packages.html#conditional-exports">conditional exports</a>{" "}
        let a package choose different entry files for import and require. A package name and a
        runtime name leave out that part of the experiment. Native binaries, optional peers and
        installation prerequisites can also change the result.
      </p>
      <p>
        Deno npm compatibility also depends on the execution profile. Our Deno checks use an
        existing npm-prepared <code>node_modules</code> tree and <code>-A</code> inside the OS
        sandbox. They do not test Deno’s default permission prompts or compare its installer with
        npm. Consult <a href="https://docs.deno.com/runtime/fundamentals/node/">Deno’s npm guide</a>{" "}
        for the setup your application uses. Bun’s{" "}
        <a href="https://bun.com/docs/runtime/nodejs-compat">Node.js compatibility documentation</a>{" "}
        describes its supported APIs; our reports add observations for an exact package.
      </p>
      <h2 id="your-package">Check the package and import path you use</h2>
      <p>
        If you arrived asking “does this npm package work with Bun?”, start with its exact version
        and loading mode. Search for it on <a href="/">CompatLab</a>, open a completed report or
        request a scan, then inspect the root result and the subpath your application imports. Check
        the omitted coverage before treating an all-green row as a complete answer.
      </p>
      <p>
        Keep the report URL with your migration notes. It identifies a recorded observation, while
        future scans can use different dependencies or runtime images. You can download the report
        JSON and lockfile. Local replay needs the source-built CLI, a qualified Linux/runsc host and
        the exact runtime images; hosted images currently require an operator to supply them. The
        report’s <a href="/methodology#local-cli">replay instructions</a> explain those
        prerequisites.
      </p>
      <p>
        We want examples that expose a useful difference: an entry that loads on one runtime and
        fails on another, a missing peer, or an export our planner should handle better. Share the
        package version, import path and report in the{" "}
        <a href="https://github.com/siddiksawani/CompatLab/issues">project’s issue tracker</a>.
        Include the behavior you expected. That gives us something we can investigate.
      </p>
    </DocumentLayout>
  );
}
