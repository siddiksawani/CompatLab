import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "../../../components/breadcrumbs";
import { packageEvidencePath, packageOverviewPath } from "../../../components/labels";
import { ArticleExample } from "../../../components/project-link";
import { DocumentLayout } from "../../../components/section-navigation";
import { articleDate } from "../../../content/articles";
import { guides } from "../../../content/troubleshooting";
import { pageMetadata, publicOrigin } from "../../../server/metadata";

type Props = { params: Promise<{ guide: string }> };
async function readGuide({ params }: Props) {
  const { guide } = await params;
  return guides.find((item) => item.slug === guide) ?? notFound();
}
export async function generateMetadata(props: Props) {
  const guide = await readGuide(props);
  const base = pageMetadata(guide.title, guide.description, guide.path);
  return {
    ...base,
    openGraph: { ...base.openGraph, type: "article", publishedTime: guide.publishedAt },
  };
}
export default async function Troubleshooting(props: Props) {
  const guide = await readGuide(props);
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const origin = publicOrigin();
  const study = "study" in guide ? guide.study : undefined;
  const report = study ?? `/reports/${guide.report}`;
  const data = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    author: { "@type": "Organization", name: guide.author, url: origin },
    datePublished: guide.publishedAt,
    mainEntityOfPage: origin + guide.path,
    citation: [study ?? origin + report, guide.source],
  };
  return (
    <DocumentLayout
      sections={[
        { id: "evidence", label: "What loaded" },
        { id: "inspect", label: "What to inspect" },
        { id: "check", label: "Try a small test" },
      ]}
    >
      <script type="application/ld+json" nonce={nonce}>
        {JSON.stringify(data).replaceAll("<", "\\u003c")}
      </script>
      <header className="article-header">
        <Breadcrumbs
          items={[
            { name: "Home", path: "/" },
            { name: "Articles", path: "/articles" },
            { name: guide.name, path: guide.path },
          ]}
        />
        <h1>{guide.title}</h1>
        <p className="muted">
          {guide.author} ·{" "}
          <time dateTime={guide.publishedAt}>{articleDate(guide.publishedAt)}</time>
        </p>
        <p className="lede">{guide.symptom}</p>
      </header>
      <h2 id="evidence">
        What loaded in {guide.name}@{guide.version}
      </h2>
      <p>{guide.evidence}</p>
      <p>
        {study ? (
          <a href={study}>Frozen study, results and lockfiles</a>
        ) : (
          <>
            <a href={report}>Original loading report</a> ·{" "}
            <a href={packageEvidencePath(guide.name, guide.version)}>Version details</a> ·{" "}
            <a href={packageOverviewPath(guide.name)}>Other tested versions</a>
          </>
        )}
      </p>
      <ArticleExample>
        Look for <code>{guide.name}</code> in your lockfile. Check the installed version and runtime
        before applying the advice below.
      </ArticleExample>
      <h2 id="inspect">What to inspect first</h2>
      <p>{guide.inspect}</p>
      <h2 id="check">Try a small test</h2>
      <p>
        Use an isolated test project with your reviewed dependencies. Save this as{" "}
        <code>check.mjs</code> and run it with your target runtime. This is a suggested follow-up
        test.
      </p>
      <pre>
        <code>{guide.sample}</code>
      </pre>
      <p>{guide.interpret}</p>
      <p>
        See <a href={guide.source}>{guide.reference}</a>.
      </p>
    </DocumentLayout>
  );
}
