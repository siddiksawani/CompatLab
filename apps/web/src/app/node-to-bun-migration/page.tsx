import { MigrationCheck } from "../../components/runtime-page";
import { DocumentLayout } from "../../components/section-navigation";
import { migrations } from "../../content/runtime-pages";
import { pageMetadata } from "../../server/metadata";

const page = migrations.Bun;
export const metadata = pageMetadata(page.title, page.description, page.path);

export default function BunMigration() {
  return (
    <DocumentLayout
      sections={[
        { id: "baseline", label: "Keep the npm tree" },
        { id: "request", label: "Compare requests" },
        { id: "install", label: "Change the installer" },
      ]}
    >
      <h1>{page.title}</h1>
      <p className="lede">
        If you switch runtime, installer and test runner together, a missing peer can look like a
        Bun regression. Change one at a time.
      </p>
      <MigrationCheck target="Bun" />
      <h2 id="baseline">Keep the npm tree for the first run</h2>
      <p>
        Use a disposable checkout and the same reviewed npm install as your Node.js baseline. Record
        the OS, architecture and runtime versions. Run the compiled JavaScript directly with both
        binaries to avoid a package script silently launching Node.js.
      </p>
      <pre>
        <code>{`node --version
bun --version
npm ls express --all
node dist/server.js`}</code>
      </pre>
      <p>
        Substitute your real entry point and a critical dependency. Keep the same working directory,
        test configuration and fixtures. Use a local test service without production credentials.
      </p>
      <h2 id="request">Compare two HTTP requests</h2>
      <p>
        For a service on port 3000, capture one known success and one expected error from another
        terminal. Adapt these paths to your test routes.
      </p>
      <pre>
        <code>{`curl -i http://127.0.0.1:3000/health
curl -i http://127.0.0.1:3000/missing`}</code>
      </pre>
      <p>
        Stop the Node.js process. Start <code>bun dist/server.js</code> and repeat the same
        requests. Compare status, response body and relevant headers. Check shutdown and rejected
        promises in the server logs. A{" "}
        <a href="/reports/7331b07e-a737-4065-a828-76aec67883b3">passing Express import</a> leaves
        each of these checks open.
      </p>
      <h2 id="install">Change the installer separately</h2>
      <p>
        If both runs agree, test a Bun install in a second clean checkout. Compare the actual peer
        versions and <a href="/npm-native-addons">native binaries</a> before changing test runners.
        A failure confined to that checkout points first to the installation difference.
      </p>
      <p>
        Run your integration suite, then trial a small share of traffic with a tested rollback to
        the original image. Compare error rates and response times on the same endpoints. See{" "}
        <a href="https://bun.sh/docs/runtime/nodejs-compat">Bun’s Node.js compatibility table</a>{" "}
        for API limitations.
      </p>
    </DocumentLayout>
  );
}
