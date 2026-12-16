"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProjectReport } from "../server/project-catalog";
import { recordBrowserAction } from "./browser-activity";
import { labels } from "./labels";
import { matchDependencies, maxInputBytes, projectDependencies } from "./project-dependencies";

function compare(text: string, dev: boolean, reports: ProjectReport[]) {
  if (!text) return null;
  try {
    const rows = matchDependencies(projectDependencies(text, dev), reports);
    return { matches: rows.filter((row) => row.report), gaps: rows.filter((row) => !row.report) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Couldn’t read this file." };
  }
}

export function ProjectScanner({
  reports,
  limited,
}: {
  reports: ProjectReport[];
  limited: boolean;
}) {
  const [fileRead, setFileRead] = useState(0);
  const measured = useRef(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [dev, setDev] = useState(true);
  const [limit, setLimit] = useState(25);
  const [mode, setMode] = useState<"esm" | "commonjs">("esm");
  const [runtime, setRuntime] = useState("All runtimes");
  const sequence = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  const result = useMemo(() => compare(text, dev, reports), [text, dev, reports]);
  const runtimes = [...new Set(reports.flatMap((r) => r.profiles.map((p) => p.runtime)))];

  useEffect(() => {
    // Count the first comparison only. An example, a stale read or a filter change is not a check.
    if (!fileRead || fileRead !== sequence.current || fileRead === measured.current) return;
    measured.current = fileRead;
    if (!result?.matches) return;
    recordBrowserAction(
      !result.matches.length
        ? "project_none"
        : result.gaps.length
          ? "project_partial"
          : "project_all",
    );
  }, [fileRead, result]);

  function reset(value = "") {
    setFileRead(0);
    sequence.current++;
    if (file.current) file.current.value = "";
    setText(value);
    setError("");
    setLimit(25);
  }
  async function read(input: File) {
    reset();
    const request = sequence.current;
    if (input.size > maxInputBytes) {
      setError("Choose a file up to 4 MiB.");
      return;
    }
    try {
      const data = await input.text();
      if (request !== sequence.current) return;
      if (!data) setError("This file is empty.");
      setFileRead(request);
      setText(data);
    } catch {
      if (request === sequence.current) setError("Couldn’t read that file. Try another file.");
    }
  }
  function example() {
    const sample = reports.find((item) => item.name === "express") ?? reports[0];
    if (sample)
      reset(
        JSON.stringify({ dependencies: { [sample.name]: sample.version, typescript: "^5.0.0" } }),
      );
  }
  const message = error || result?.error;
  return (
    <>
      <div className="scan-input">
        <label htmlFor="project-file">
          <strong>Choose package-lock.json or package.json</strong>
        </label>
        <input
          type="file"
          id="project-file"
          ref={file}
          accept=".json,application/json"
          aria-describedby="scan-limits"
          onChange={(event) => {
            const item = event.currentTarget.files?.[0];
            if (item) void read(item);
          }}
        />
        <div className="actions">
          <button type="button" className="secondary" onClick={example}>
            Try an example
          </button>
          <label>
            <input
              type="checkbox"
              checked={dev}
              onChange={(event) => setDev(event.target.checked)}
            />{" "}
            Include dev dependencies
          </label>
          {(text || error) && (
            <button className="secondary" type="button" onClick={() => reset()}>
              Clear
            </button>
          )}
        </div>
        <p className="fine" id="scan-limits">
          Up to 4 MiB and 5,000 entries. No upload, installs or new scans. This page downloaded{" "}
          {limited ? "a partial catalog of " : ""}
          {reports.length} public version summaries. We count whether all, some or none of the
          entries match and when you open an exact match. Names, versions and counts stay out of
          these <a href="/privacy#retention">activity signals</a>.
        </p>
      </div>
      <noscript>Enable JavaScript to compare your file locally.</noscript>
      {message && <p role="alert">{message}</p>}
      {result?.matches && (
        <section aria-label="Comparison results">
          <h2 aria-live="polite">
            {result.matches.length} exact {result.matches.length === 1 ? "match" : "matches"} ·{" "}
            {result.gaps.length} unmatched
          </h2>
          {result.matches.length > 0 && (
            <>
              <div className="actions scan-select">
                <label>
                  Runtime
                  <select value={runtime} onChange={(event) => setRuntime(event.target.value)}>
                    {["All runtimes", ...runtimes].map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Root loading method
                  <select
                    value={mode}
                    onChange={(event) => setMode(event.target.value === "esm" ? "esm" : "commonjs")}
                  >
                    <option value="esm">import</option>
                    <option value="commonjs">require</option>
                  </select>
                </label>
              </div>
              <p className="muted">
                A match means there is a report for this version. Runtime results cover the selected
                root loading method. The full report includes all recorded checks.
              </p>
              <ul className="scan-list">
                {result.matches.map(({ report }) => {
                  if (!report) return null;
                  const profiles = report.profiles.filter(
                    (p) => runtime === "All runtimes" || p.runtime === runtime,
                  );
                  return (
                    <li key={report.id}>
                      <div>
                        <a
                          href={`/reports/${report.id}`}
                          onClick={() => {
                            if (fileRead) recordBrowserAction("project_report_opened");
                          }}
                        >
                          {report.name}@{report.version}
                        </a>
                        <div className="fine">
                          {report.current ? "Current matrix" : "Earlier matrix"} ·{" "}
                          {report.observedAt?.slice(0, 10) ?? "Undated"}
                        </div>
                        {(report.outcome !== "pass" || !report.complete) && (
                          <strong>
                            Full report · {labels[report.outcome]}
                            {!report.complete && " · Limited coverage"}
                          </strong>
                        )}
                      </div>
                      {profiles.length === 0 && <span>No observation for this runtime</span>}
                      {profiles.map((profile) => {
                        const outcome = profile[mode];
                        return (
                          <div key={profile.profileId}>
                            <div className="fine">{profile.runtime}</div>
                            <span className={`result ${outcome ?? "inconclusive"}`}>
                              {outcome ? labels[outcome] : "No loading result"}
                            </span>
                          </div>
                        );
                      })}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {result.gaps.length > 0 && (
            <>
              <h3>Unmatched dependencies</h3>
              <p>
                Use a lockfile for ranges. Other tested versions are shown for reference only and
                may fall outside your range. Test unmatched dependencies in your app.
              </p>
              <ul className="scan-list">
                {result.gaps.slice(0, limit).map(({ name, spec, source, alternatives }) => (
                  <li key={JSON.stringify([name, spec, source])}>
                    <code>
                      {name} {spec}
                    </code>
                    <span>
                      {source === "external"
                        ? "Skipped source"
                        : source === "unresolved"
                          ? "Needs an exact version"
                          : "No match in this catalog"}
                    </span>
                    {alternatives.length > 0 && (
                      <div>
                        <span className="fine">Other tested versions</span>
                        <div>
                          {alternatives.map(({ id, version }) => (
                            <a
                              className="scan-alternative"
                              key={id}
                              href={`/reports/${id}`}
                              aria-label={`View separate report for ${name}@${version}`}
                            >
                              {version}
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {result.gaps.length > limit && (
                <button type="button" className="secondary" onClick={() => setLimit(limit + 50)}>
                  Show more unmatched dependencies
                </button>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
