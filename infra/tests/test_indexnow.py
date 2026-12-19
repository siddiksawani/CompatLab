from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import indexnow


RESULT = {
    "origin": "https://compatlab.me",
    "statePath": str(indexnow.STATE_FILE),
    "mode": "changed",
    "dryRun": False,
    "total": 12,
    "changed": 2,
    "removed": 1,
    "submitted": 2,
    "batches": [{"count": 2, "status": 200}],
    "stateUpdated": True,
}


class IndexNowTimerTests(unittest.TestCase):
    def test_builds_operator_command_with_bounded_state_and_timeout(self):
        with patch.object(indexnow, "run", return_value=json.dumps(RESULT).encode()) as run:
            self.assertEqual(indexnow.submit(), RESULT)
        command = run.call_args.args[0]
        self.assertEqual(
            command,
            [
                indexnow.NODE,
                "apps/cli/dist/bin.js",
                "admin",
                "indexnow",
                "--state",
                str(indexnow.STATE / "indexnow-urls.json"),
            ],
        )
        self.assertEqual(run.call_args.kwargs["cwd"], indexnow.CURRENT)
        self.assertEqual(run.call_args.kwargs["timeout"], 180)

    def test_propagates_failures_without_a_summary(self):
        with patch.object(indexnow, "run", side_effect=RuntimeError("IndexNow rejected URLs")):
            output = io.StringIO()
            with redirect_stdout(output), self.assertRaisesRegex(RuntimeError, "IndexNow rejected"):
                indexnow.main()
            self.assertEqual(output.getvalue(), "")

    def test_rejects_unexpected_results_and_prints_bounded_summary(self):
        for payload in (b"{}", b"[]", b"null", b'{"total": 1, "changed": 0, "submitted": "1"}'):
            with self.subTest(payload=payload), patch.object(indexnow, "run", return_value=payload):
                with self.assertRaises(RuntimeError):
                    indexnow.submit()
        output = io.StringIO()
        with patch.object(indexnow, "submit", return_value=RESULT), redirect_stdout(output):
            self.assertEqual(indexnow.main(), 0)
        summary = json.loads(output.getvalue())
        self.assertEqual(summary["submitted"], 2)
        self.assertEqual(summary["batches"], RESULT["batches"])
        self.assertNotIn("statePath", summary)


if __name__ == "__main__":
    unittest.main()
