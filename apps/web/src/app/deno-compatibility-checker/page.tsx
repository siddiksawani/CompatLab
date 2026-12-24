import { RuntimeChecker } from "../../components/runtime-page";
import { checkers } from "../../content/runtime-pages";
import { pageMetadata } from "../../server/metadata";

const page = checkers.Deno;
export const metadata = pageMetadata(page.title, page.description, page.path);

export default function DenoChecker() {
  return (
    <RuntimeChecker target="Deno">
      <h2>When a Deno import passes but a call fails</h2>
      <p>
        <a href="/reports/1db6ba2f-9206-4c4c-85ef-563b6f489e03">@grpc/grpc-js 1.14.7</a> loaded on
        Deno. The check never connected to a server. Exercise a local RPC under your deployment
        permissions and compare the response and deadline behavior with Node.js.
      </p>
      <h2>Did resolution or a permission check fail?</h2>
      <p>
        If the error names a missing package, check package.json, node_modules and the requested
        subpath. If it asks for network access, record the host and port. A denied connection tells
        you about the active permission policy. It leaves protocol support untested.
      </p>
      <p>
        See{" "}
        <a href="https://docs.deno.com/runtime/fundamentals/node/">Deno’s Node and npm guidance</a>{" "}
        for local installs and native dependencies. The scanner reads npm manifests and lockfiles.
        It cannot resolve a deno.lock file or an import map.
      </p>
    </RuntimeChecker>
  );
}
