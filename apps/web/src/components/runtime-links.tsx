import { runtimePages } from "../content/runtime-pages";

export function RuntimeLinks() {
  return (
    <section aria-labelledby="runtime-guides-title">
      <h2 id="runtime-guides-title">Check a runtime or plan a migration</h2>
      <ul>
        {runtimePages.map(({ path, title }) => (
          <li key={path}>
            <a href={path}>{title}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
