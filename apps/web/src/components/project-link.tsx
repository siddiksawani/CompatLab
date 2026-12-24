export function ProjectLink() {
  return (
    <div className="actions project-links">
      <a className="button" href="/scan">
        Check my lockfile
      </a>
      <a href="/scan#example">See example results</a>
    </div>
  );
}

export function ArticleExample({ children }: { children: React.ReactNode }) {
  return (
    <aside className="article-example" aria-label="Project checker example">
      <strong>Which of your dependencies load?</strong>
      <p>{children}</p>
      <p className="fine">
        Try a public example first. It pairs an exact version with <code>typescript@^5.0.0</code>
        so you can see why a range needs a lockfile. Your own file stays in this tab.
      </p>
      <ProjectLink />
    </aside>
  );
}
