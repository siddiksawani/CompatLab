import { Copy } from "./copy";

export function ProjectCommand({ target }: { target?: "Bun" | "Deno" | undefined }) {
  const command = target ? `npx compatlab --runtime ${target.toLowerCase()}` : "npx compatlab";
  return (
    <div className="project-command">
      <div className="project-command-line">
        <code>{command}</code>
        <Copy value={command} label="Copy command" />
      </div>
      <p className="fine">
        Run in your project · Node.js 22+ ·{" "}
        <a href="https://www.npmjs.com/package/compatlab">CLI on npm</a>
      </p>
    </div>
  );
}
