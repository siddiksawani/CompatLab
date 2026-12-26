import type { NormalizedFailure } from "@compatlab/contracts";

export function FailureDetails({ failure }: { failure: NormalizedFailure }) {
  return (
    <div className="failure-text">
      {failure.optionalPeer && (
        <p>
          <strong>
            Requires optional peer: <code>{failure.optionalPeer.name}</code>
          </strong>
          <br />
          Declared range: <code>{failure.optionalPeer.range}</code>. The install could finish
          without this peer, but this entry tried to load it. It was absent from the tested
          snapshot. Runtime compatibility for this entry is inconclusive.
        </p>
      )}
      <p>
        <code>{failure.classification}</code> · {failure.phase.replaceAll("_", " ")}
        <br />
        {failure.message ||
          "No error message was captured. The cause of this loading failure is unknown."}
      </p>
    </div>
  );
}
