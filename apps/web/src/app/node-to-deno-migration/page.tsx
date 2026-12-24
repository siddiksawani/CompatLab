import { MigrationCheck } from "../../components/runtime-page";
import { DocumentLayout } from "../../components/section-navigation";
import { migrations } from "../../content/runtime-pages";
import { pageMetadata } from "../../server/metadata";

const page = migrations.Deno;
export const metadata = pageMetadata(page.title, page.description, page.path);

export default function DenoMigration() {
  return (
    <DocumentLayout
      sections={[
        { id: "resolution", label: "Resolve imports" },
        { id: "access", label: "Check permissions" },
        { id: "deploy", label: "Test deployment" },
      ]}
    >
      <h1>{page.title}</h1>
      <p className="lede">
        Start with a single entry point and its installed npm dependencies. Identify where Deno
        resolves each module before changing permissions.
      </p>
      <MigrationCheck target="Deno" />
      <h2 id="resolution">Keep module resolution comparable</h2>
      <p>
        Use an isolated checkout with the reviewed npm installation from your Node.js build. Save a
        small file named <code>probe.mjs</code> next to package.json. This example assumes the app
        already depends on Zod.
      </p>
      <pre>
        <code>{`import { z } from "zod";
const port = z.coerce.number().int().positive();
console.log(port.parse("3000"), port.safeParse("-1").success);`}</code>
      </pre>
      <pre>
        <code>{`node probe.mjs
deno run --node-modules-dir=manual --no-prompt probe.mjs`}</code>
      </pre>
      <p>
        Expect <code>3000 false</code> twice. If resolution fails, compare the specifier with the
        installed version’s exports. Use the same subpath as the app. Review{" "}
        <a href="https://docs.deno.com/runtime/fundamentals/node/">Deno’s node_modules modes</a>{" "}
        before changing installation strategy.
      </p>
      <h2 id="access">Test with the permissions you intend to ship</h2>
      <p>
        Try a small client that reads PORT and contacts a local test service. With a fixture
        listening on port 3000, try this policy.
      </p>
      <pre>
        <code>
          PORT=3000 deno run --no-prompt --allow-env=PORT --allow-net=127.0.0.1:3000 client.mjs
        </code>
      </pre>
      <p>
        Check the precise resource in any denial. Confirm the operation is expected before changing
        the allowlist. Run a negative case with the permission removed to check the error path.
        Review <a href="https://docs.deno.com/runtime/reference/cli/run/">deno run options</a> for
        more precise limits.
      </p>
      <h2 id="deploy">Exercise the deployment image</h2>
      <p>
        Run a real request, a timeout and a clean shutdown with the same versions and flags as
        production. Test <a href="/npm-native-addons">native dependencies</a> separately. Keep the
        Node.js deployment available until the integration suite and a small traffic trial agree
        with your baseline.
      </p>
    </DocumentLayout>
  );
}
