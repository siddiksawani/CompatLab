from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import health


class BackupCapacityTests(unittest.TestCase):
    def setUp(self):
        self.config = {"BACKUP_TRANSPORT": "restricted", "BACKUP_SSH_TARGET": "compatlab-backup:/srv/compatlab-backups"}
        self.gib = 1024**3
        self.remote = {"schemaVersion": 1, "freeBytes": 74 * self.gib, "retainedBytes": 16 * 1024**2,
                       "maxBytes": 20 * self.gib, "reserveBytes": 40 * self.gib}

    def check(self, response):
        with patch.object(health, "environment", return_value=self.config), \
                patch.object(health, "run", return_value=json.dumps(response).encode()) as run:
            result = health.backup_capacity_problems()
            self.assertEqual(run.call_args.args[0][-2:], ["compatlab-backup", "status"])
            self.assertEqual(run.call_args.kwargs["timeout"], 15)
            return result

    def test_warns_before_upload_reserve_and_archive_limit(self):
        self.assertEqual(self.check(self.remote), [])
        self.remote["freeBytes"] = 50 * self.gib
        self.assertEqual(self.check(self.remote), [])
        self.remote["freeBytes"] -= 1
        self.assertIn("less than 50 GiB", self.check(self.remote)[0])
        self.remote["retainedBytes"] = 18 * self.gib
        self.assertEqual(len(self.check(self.remote)), 2)

    def test_invalid_or_unreachable_status_is_not_healthy(self):
        for response in (None, {}, {**self.remote, "freeBytes": True},
                         {**self.remote, "freeBytes": -1}, {**self.remote, "schemaVersion": 2},
                         {**self.remote, "reserveBytes": 0}, {**self.remote, "extra": "x" * 4096}):
            with self.subTest(response=str(response)[:90]):
                self.assertEqual(self.check(response), ["The off-host backup destination capacity could not be checked."])
        with patch.object(health, "environment", return_value=self.config), \
                patch.object(health, "run", side_effect=TimeoutError):
            self.assertEqual(len(health.backup_capacity_problems()), 1)

    def test_invalid_target_never_executes_ssh(self):
        for target in ("-oProxyCommand=bad:/backups", "backup:/../private", "backup;echo:/backups"):
            with self.subTest(target=target), patch.object(health, "environment", return_value={**self.config, "BACKUP_SSH_TARGET": target}), \
                    patch.object(health, "run") as run:
                self.assertEqual(len(health.backup_capacity_problems()), 1)
                run.assert_not_called()

    def test_fresh_backup_does_not_hide_capacity_warning(self):
        status = {"workerAvailability": [{"matrixId": "matrix", "enabled": True, "paused": False}],
                  "queue": [], "health": {"lastBackupAt": health.datetime.now(health.timezone.utc).isoformat(),
                                          "infrastructureFailures24h": 0}}
        warning = ["The off-host backup destination has less than 50 GiB free; uploads reserve 40 GiB."]
        with patch.object(health, "healthy_web", return_value=True), patch.object(health, "admin", return_value=status), \
                patch.object(health, "environment", return_value={"PUBLIC_MATRIX_ID": "matrix"}), \
                patch.object(health.shutil, "disk_usage") as disk, \
                patch.object(health, "worker", return_value=json.dumps({"freeBytes": 20 * self.gib})), \
                patch.object(health, "backup_capacity_problems", return_value=warning), \
                patch.object(health, "read_state", side_effect=lambda name, default: {"checkedAt": time.time()} if name == "cloudflare-check.json" else default):
            disk.return_value.free = 80 * self.gib
            self.assertEqual(health.problems(), warning)


class HealthAlertTests(unittest.TestCase):
    def test_manual_test_preserves_next_scheduled_alert(self):
        issue = ["Website health check is failing."]
        now = time.time()
        for name, previous_issues, current, sent_at, subject in (
            ("incident", [], issue, now, "CompatLab: attention required"),
            ("recovery", issue, [], now, "CompatLab: service recovered"),
            ("reminder", issue, issue, now - 86401, "CompatLab: attention required"),
        ):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as temporary:
                state = Path(temporary)
                live = state / "health.json"
                previous = json.dumps({"issues": previous_issues, "sentAt": sent_at, "receipt": "previous"})
                live.write_text(previous)
                with patch.object(health, "STATE", state), patch.object(health, "problems", return_value=current), \
                        patch.object(health, "send", side_effect=["test-receipt", "live-receipt"]) as send, \
                        redirect_stdout(io.StringIO()):
                    with patch.object(sys, "argv", ["health.py", "test"]):
                        health.main()
                    self.assertEqual(live.read_text(), previous)
                    self.assertEqual(json.loads((state / "health-test.json").read_text())["receipt"], "test-receipt")

                    with patch.object(sys, "argv", ["health.py"]):
                        health.main()
                        health.main()
                    self.assertEqual([call.args[0] for call in send.call_args_list], ["CompatLab: alert test", subject])
                    live_state = json.loads(live.read_text())
                    self.assertEqual(live_state["issues"], current)
                    self.assertEqual(live_state["receipt"], "live-receipt")
