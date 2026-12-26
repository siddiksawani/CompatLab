"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { wholeLock } from "./additional-locks";
import { recordBrowserAction } from "./browser-activity";
import { labels } from "./labels";
import {
  decodeCatalog,
  type ProjectCatalog,
  type ProjectReport,
  peerNotes,
} from "./project-catalog";
import { matchDependencies, maxInputBytes, projectDependencies } from "./project-dependencies";

function compare(text: string, dev: boolean, reports: ProjectReport[]) {
  if (!text) return null;
  try {
    const rows = matchDependencies(projectDependencies(text, dev), reports);
    const gaps = rows.filter((row) => !row.report);
    gaps.sort((a, b) => Number(!!b.reference) - Number(!!a.reference));
    return {
      names: new Set(rows.map((row) => row.name)),
      direct: rows.filter((item) => item.direct),
      matches: rows.filter((row) => row.report),
      gaps,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Couldn’t read this file." };
  }
}

function includesRuntime(filter: string, label: string) {
  return filter === "All runtimes" || label === filter || label.startsWith(`${filter} `);
}

export function ProjectScanner({
  catalog,
  target,
}: {
  catalog: ProjectCatalog;
  target?: "Bun" | "Deno" | undefined;
}) {
  const reports = useMemo(() => decodeCatalog(catalog), [catalog]);
  const [comparisonId, setComparisonId] = useState(0);
  const measured = useRef(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [dev, setDev] = useState(true);
  const [limit, setLimit] = useState(25);
  const [matchLimit, setMatchLimit] = useState(50);
  const [mode, setMode] = useState<"esm" | "commonjs">("esm");
  const [runtime, setRuntime] = useState<string>(target ?? "All runtimes");
  const sequence = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  const paste = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const format = useMemo(() => wholeLock(text), [text]);
  const [onlyDirect, setOnlyDirect] = useState(false);
  const comparison = useMemo(() => compare(text, dev, reports), [text, dev, reports]);
  const result = useMemo(() => {
    if (!comparison?.matches) return null;
    const { direct, matches, gaps } = comparison;
    const visible = (row: { direct?: true }) => !onlyDirect || row.direct;
    const missing = gaps.filter(visible).sort((a, b) => Number(!!b.direct) - Number(!!a.direct));
    return {
      direct,
      matches: matches.filter(visible),
      gaps: missing,
      suggested: missing.filter((row) => row.reference).length,
    };
  }, [comparison, onlyDirect]);
  const matches = useMemo(() => {
    const failed = (report: ProjectReport) =>
      report.profiles.some((p) => includesRuntime(runtime, p.runtime) && p[mode] === "fail");
    return (result?.matches ?? [])
      .flatMap(({ report, direct }) => (report ? [{ ...report, direct }] : []))
      .sort(
        (a, b) => Number(!!b.direct) - Number(!!a.direct) || Number(failed(b)) - Number(failed(a)),
      );
  }, [result, runtime, mode]);
  const inherited = matches.filter((report) => report.via).length;
  const runtimes = [...new Set(reports.flatMap((r) => r.profiles.map((p) => p.runtime)))];

  useEffect(() => {
    // Count the first comparison only. An example, a stale read or a filter change is not a check.
    if (!comparisonId || comparisonId !== sequence.current || comparisonId === measured.current)
      return;
    measured.current = comparisonId;
    if (!comparison?.matches) {
      recordBrowserAction("project_file_error");
      return;
    }
    recordBrowserAction(
      !comparison.matches.length
        ? "project_none"
        : comparison.gaps.length
          ? "project_partial"
          : "project_all",
    );
  }, [comparisonId, comparison]);

  const reset = useCallback((value = "", keepDraft = false) => {
    setComparisonId(0);
    sequence.current++;
    if (file.current) file.current.value = "";
    if (!keepDraft && paste.current) paste.current.value = "";
    setText(value);
    setError("");
    setOnlyDirect(false);
    setLimit(25);
    setMatchLimit(50);
  }, []);

  function comparePaste() {
    const data = paste.current?.value ?? "";
    reset("", true);
    if (!data) {
      setError("Paste a manifest or lockfile.");
      recordBrowserAction("project_file_error");
      return;
    }
    if (data.length > maxInputBytes) {
      setError("Paste up to 4 MiB of text.");
      recordBrowserAction("project_file_error");
      return;
    }
    setComparisonId(sequence.current);
    setText(data);
  }

  async function read(input: File) {
    reset();
    recordBrowserAction("project_file_selected");
    const request = sequence.current;
    if (input.size > maxInputBytes) {
      recordBrowserAction("project_file_error");
      setError("Choose a file up to 4 MiB.");
      return;
    }
    try {
      const data = await input.text();
      if (request !== sequence.current) return;
      if (!data) setError("This file is empty.");
      setComparisonId(request);
      setText(data);
    } catch {
      if (request === sequence.current) {
        recordBrowserAction("project_file_error");
        setError("Couldn’t read that file. Try another file.");
      }
    }
  }
  const example = useCallback(() => {
    const sample = reports.find((item) => item.name === "express") ?? reports[0];
    if (!sample) return;
    const failed = reports.find(
      (item) =>
        !item.via && item.name !== sample.name && item.profiles.some((p) => p.esm === "fail"),
    );
    const dependencies = {
      typescript: "^5.0.0",
      [sample.name]: sample.version,
      ...(failed ? { [failed.name]: failed.version } : {}),
    };
    recordBrowserAction("project_example");
    reset(JSON.stringify({ dependencies }));
  }, [reports, reset]);

  useEffect(() => {
    if (location.hash === "#example" && sequence.current === 0) example();
  }, [example]);

  useEffect(() => {
    if (text && heading.current) {
      heading.current.focus({ preventScroll: true });
      heading.current.scrollIntoView({ block: "start" });
    }
  }, [text]);

  const message = error || comparison?.error;
  return (
    <>
      <div className="scan-input">
        <label htmlFor="project-file">
          <strong>Choose package.json or an npm, pnpm, Bun or Yarn lockfile</strong>
        </label>
        <input
          type="file"
          id="project-file"
          ref={file}
          accept=".json,.yaml,.yml,.lock,application/json"
          aria-describedby="scan-limits"
          onChange={(event) => {
            const item = event.currentTarget.files?.[0];
            if (item) void read(item);
          }}
        />
        <details className="scan-paste">
          <summary>Paste file contents instead</summary>
          <label htmlFor="project-json">Manifest or lockfile contents</label>
          <textarea
            ref={paste}
            id="project-json"
            rows={5}
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            aria-describedby="scan-limits"
          />
          <button type="button" onClick={comparePaste}>
            Compare pasted file
          </button>
        </details>
        <div className="actions">
          <button type="button" className="secondary" onClick={example}>
            Try an example
          </button>
          <label>
            <input
              type="checkbox"
              disabled={!!format}
              checked={format ? true : dev}
              onChange={(event) => setDev(event.target.checked)}
            />{" "}
            Include dev dependencies
          </label>
          {format && (
            <p className="fine">
              Showing the whole {format} lockfile, including development packages.
            </p>
          )}
          {(text || error) && (
            <button className="secondary" type="button" onClick={() => reset()}>
              Clear
            </button>
          )}
        </div>
        <p className="fine" id="scan-limits">
          For exact versions use package-lock.json, pnpm-lock.yaml, bun.lock or yarn.lock. Up to 4
          MiB and 5,000 entries. No uploads or installs.
        </p>
        <details>
          <summary>Coverage and privacy</summary>
          <p className="fine">
            This page downloaded {catalog.limited ? "a partial catalog of " : ""}
            {reports.length} public version summaries. We count example use, file selections,
            errors, match coverage and exact report opens. File contents, names, versions and counts
            stay out of these <a href="/privacy#retention">activity signals</a>.
          </p>
        </details>
      </div>
      <noscript>Enable JavaScript to compare your file locally.</noscript>
      {message && <p role="alert">{message}</p>}
      {comparison?.matches && result && (
        <section aria-label="Comparison results">
          <h2 ref={heading} tabIndex={-1} aria-live="polite">
            {!comparisonId && "Example · "}
            {comparison.matches.length} exact{" "}
            {comparison.matches.length === 1 ? "match" : "matches"} · {comparison.gaps.length}{" "}
            unmatched
          </h2>
          {result.direct.length ? (
            <div className="scan-direct">
              <div>
                <strong>Direct dependencies</strong>
                <div>
                  {result.direct.filter((row) => row.report).length} of {result.direct.length} exact
                  matches
                </div>
                <div className="fine">
                  Declared runtime and optional entries, excluding dev-only packages.
                </div>
              </div>
              {result.direct.length < comparison.matches.length + comparison.gaps.length && (
                <label>
                  <input
                    type="checkbox"
                    checked={onlyDirect}
                    onChange={(event) => setOnlyDirect(event.target.checked)}
                  />{" "}
                  Show only direct dependencies
                </label>
              )}
            </div>
          ) : (
            <p className="fine">
              No direct runtime entries identified. Showing all compared entries.
            </p>
          )}
          {comparisonId ? (
            <details className="scan-coverage">
              <summary>Did this check help you decide what to test next?</summary>
              <p>
                We’re looking for five developers making a real dependency decision.{" "}
                <a
                  href="https://github.com/siddiksawani/CompatLab/issues/58"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Share feedback on GitHub
                </a>{" "}
                about one public package, its version, your runtime and what you decided. Missing
                results are useful too.
              </p>
              <p>
                Comments are public. Keep your files, private package names and full output out of
                your comment. The link sends no comparison data.
              </p>
            </details>
          ) : (
            <p>
              This example uses public packages. <a href="#project-file">Choose your own file</a> to
              compare your dependencies locally.
            </p>
          )}
          {(result.matches.length > 0 || result.suggested > 0) && (
            <div className="actions scan-select">
              <label>
                Runtime
                <select value={runtime} onChange={(event) => setRuntime(event.target.value)}>
                  {["All runtimes", ...runtimes, "Bun", "Deno"].map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
              {result.matches.length > 0 && (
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
              )}
            </div>
          )}
          {result.matches.length > 0 && (
            <>
              <p className="muted">
                A match means this version was tested. Runtime results cover the selected root
                loading method. Direct entries come first, with failed loads first in each group.
                The full report includes all recorded checks.
                {inherited > 0 &&
                  ` ${inherited} ${inherited === 1 ? "match was" : "matches were"} loaded as an installed dependency of another tested package.`}
              </p>
              <ul className="scan-list">
                {matches.slice(0, matchLimit).map((report) => {
                  const profiles = report.profiles.filter((p) =>
                    includesRuntime(runtime, p.runtime),
                  );
                  return (
                    <li key={`${report.name}@${report.version}`}>
                      <div>
                        <a
                          href={`/reports/${report.id}${report.via ? "#dependencies" : ""}`}
                          onClick={() => {
                            if (comparisonId) recordBrowserAction("project_report_opened");
                          }}
                        >
                          {report.name}@{report.version}
                        </a>
                        {report.direct && <span className="scan-direct-tag">Direct</span>}
                        <div className="fine">
                          {report.current ? "Current matrix" : "Earlier matrix"} ·{" "}
                          {report.observedAt?.slice(0, 10) ?? "Undated"}
                        </div>
                        {report.via && (
                          <div className="fine">Loaded as a dependency of {report.via}</div>
                        )}
                        {!report.via && (report.outcome !== "pass" || !report.complete) && (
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
                      {peerNotes(
                        report,
                        mode,
                        profiles.map((p) => p.runtime),
                        comparison.names,
                      ).map((note) => (
                        <div className="scan-peer" key={note}>
                          {note}
                        </div>
                      ))}
                    </li>
                  );
                })}
              </ul>
              {matches.length > matchLimit && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setMatchLimit(matchLimit + 100)}
                >
                  Show more matches
                </button>
              )}
            </>
          )}
          {result.gaps.length > 0 && (
            <>
              <h3>Unmatched dependencies</h3>
              {result.suggested > 0 && (
                <p className="notice">
                  <strong>
                    {result.suggested} {result.suggested === 1 ? "range has" : "ranges have"} a
                    tested version.
                  </strong>{" "}
                  We show the highest version in our catalog that satisfies each range. Your
                  installed version may differ. These examples are excluded from exact matches.
                </p>
              )}
              <p>
                Use a lockfile for exact versions. A missing result means we have no evidence for
                that version. Test it in your app before switching runtimes.
              </p>
              <ul className="scan-list">
                {result.gaps
                  .slice(0, limit)
                  .map(({ name, spec, source, alternatives, reference, direct }) => (
                    <li key={JSON.stringify([name, spec, source])}>
                      <div>
                        <code>
                          {name} {spec}
                        </code>
                        {direct && <span className="scan-direct-tag">Direct</span>}
                      </div>
                      <span>
                        {source === "external"
                          ? "Skipped source"
                          : source === "unresolved"
                            ? "Needs an exact version"
                            : "No match in this catalog"}
                      </span>
                      {reference && (
                        <div className="range-reference">
                          <strong>Within your range</strong>{" "}
                          <a
                            href={`/reports/${reference.id}${reference.via ? "#dependencies" : ""}`}
                          >
                            {name}@{reference.version}
                          </a>
                          {reference.via && <div>Loaded as a dependency of {reference.via}</div>}
                          <div className="fine">
                            {reference.current ? "Current matrix" : "Earlier matrix"} ·{" "}
                            {reference.observedAt ?? "Date unavailable"}
                          </div>
                          {!reference.profiles.some((p) => includesRuntime(runtime, p.runtime)) && (
                            <div>No observation for this runtime</div>
                          )}
                          {reference.profiles
                            .filter((p) => includesRuntime(runtime, p.runtime))
                            .map((profile) => (
                              <div className="fine" key={profile.profileId}>
                                {profile.runtime} · import{" "}
                                {profile.esm ? labels[profile.esm] : "untested"} · require{" "}
                                {profile.commonjs ? labels[profile.commonjs] : "untested"}
                              </div>
                            ))}
                        </div>
                      )}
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
