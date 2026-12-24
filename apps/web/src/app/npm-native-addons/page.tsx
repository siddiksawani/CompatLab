import { ProjectLink } from "../../components/project-link";
import { DocumentLayout } from "../../components/section-navigation";
import { nativeAddons } from "../../content/runtime-pages";
import { pageMetadata } from "../../server/metadata";

export const metadata = pageMetadata(
  nativeAddons.title,
  nativeAddons.description,
  nativeAddons.path,
);

export default function NativeAddons() {
  return (
    <DocumentLayout
      sections={[
        { id: "target", label: "Identify the target" },
        { id: "failure", label: "Locate the failure" },
        { id: "call", label: "Call the binding" },
      ]}
    >
      <h1>{nativeAddons.title}</h1>
      <p className="lede">
        An addon can load its JavaScript wrapper before it selects a native binary. Use an import
        check and a small operation to separate the two.
      </p>
      <p>
        Look up the versions in your npm lockfile. The checker compares recorded loading results. It
        cannot detect every native dependency or run a binary from your project.
      </p>
      <ProjectLink />
      <h2 id="target">Identify the deployment target</h2>
      <p>
        In the final Linux image, check CPU architecture, libc and installed versions. Repeat in the
        build stage. A binary chosen for macOS or a different Linux target may be unusable even when
        both lockfiles match.
      </p>
      <pre>
        <code>{`uname -m
ldd --version
npm ls sharp better-sqlite3 --all`}</code>
      </pre>
      <p>
        Minimal images may lack these tools. Check the base image details and build logs instead.
        Record the exact target runtime and its version as well.
      </p>
      <h2 id="failure">Locate the first failing step</h2>
      <ul>
        <li>
          <strong>Missing platform package.</strong> Inspect optional dependencies and bundler
          output. Verify that the install ran for the target OS and CPU.
        </li>
        <li>
          <strong>Missing .node file.</strong> Check prebuild availability and the install log.
          Review any required build step in isolation before allowing it.
        </li>
        <li>
          <strong>ABI or symbol error.</strong> Compare the binary’s target with the runtime and
          system libraries. Check the addon’s Node-API requirements against{" "}
          <a href="https://bun.sh/docs/runtime/nodejs-compat">Bun</a> or{" "}
          <a href="https://docs.deno.com/runtime/fundamentals/node/">Deno</a>. Deno also needs a
          local installation and permission to load native code.
        </li>
      </ul>
      <h2 id="call">Call the native binding</h2>
      <p>
        <a href="/reports/fd3d754f-4d1c-46fd-86a5-7f40da6e443c">sharp 0.35.6</a> loaded on Linux
        x64. Try a <a href="/articles/sharp-could-not-load-linux">one-pixel resize</a> before
        investigating codecs or input files.
      </p>
      <p>
        <a href="/reports/c9044fad-ea04-45fb-9137-d41cfb9f019b">better-sqlite3 13.2.0</a> also
        loaded. Open an{" "}
        <a href="/articles/better-sqlite3-bindings-file">in-memory database and run a query</a>{" "}
        before debugging storage permissions. Repeat on every architecture you deploy.
      </p>
    </DocumentLayout>
  );
}
