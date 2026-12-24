import { RuntimeChecker } from "../../components/runtime-page";
import { checkers } from "../../content/runtime-pages";
import { pageMetadata } from "../../server/metadata";

const page = checkers.Bun;
export const metadata = pageMetadata(page.title, page.description, page.path);

export default function BunChecker() {
  return (
    <RuntimeChecker target="Bun">
      <h2>Does a passing import mean my server runs?</h2>
      <p>
        <a href="/reports/7331b07e-a737-4065-a828-76aec67883b3">Express 5.3.0</a> loaded on Bun.
        That check stops before any route or middleware runs. Compare a successful request and a
        rejected request using the same fixtures on Node.js and Bun.
      </p>
      <h2>What if only Bun fails?</h2>
      <p>
        Keep the installed tree fixed. Try the exact failing entry in a fresh process, using the
        import style in your app. If a stack frame points to a Node built-in, check{" "}
        <a href="https://bun.sh/docs/runtime/nodejs-compat">Bun’s Node API coverage</a> for that
        specific method. If both runtimes fail, look for missing peers or a package export
        restriction first.
      </p>
      <p>
        For an example of a difference that only appeared after loading, see the{" "}
        <a href="/articles/npm-behavior-study-2026-11#findings">upstream test results</a>.
      </p>
    </RuntimeChecker>
  );
}
