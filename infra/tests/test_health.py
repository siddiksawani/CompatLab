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

    def check(self, response, previous=(), recovery=None, now=1000):
        with patch.object(health, "environment", return_value=self.config), \
                patch.object(health, "run", return_value=json.dumps(response).encode()) as run:
            result = health.backup_capacity_problems(previous, recovery, now)
            self.assertEqual(run.call_args.args[0][-2:], ["compatlab-backup", "status"])
            self.assertEqual(run.call_args.kwargs["timeout"], 15)
            return result

    def test_warns_before_upload_reserve_and_archive_limit(self):
        self.assertEqual(self.check(self.remote), [])
        self.remote["freeBytes"] = 50 * self.gib
        self.assertEqual(self.check(self.remote), [])
        self.remote["freeBytes"] -= 1
        self.assertIn("below 50 GiB", self.check(self.remote)[0])
        self.remote["retainedBytes"] = 18 * self.gib
        self.assertEqual(len(self.check(self.remote)), 2)

    def test_capacity_recovery_needs_headroom_and_ten_minutes_of_checks(self):
        recovery = {}
        previous = [health.BACKUP_SPACE]
        for now, free in ((1000, 49), (1120, 51), (1240, 49), (1360, 54)):
            self.remote["freeBytes"] = free * self.gib
            self.assertEqual(self.check(self.remote, previous, recovery, now), previous)
            self.assertEqual(recovery, {})
        self.remote["freeBytes"] = 55 * self.gib
        for now in (1480, 1600, 1720, 1840, 1960):
            self.assertEqual(self.check(self.remote, previous, recovery, now), previous)
        self.assertEqual(self.check(self.remote, previous, recovery, 2080), [])
        self.assertEqual(recovery, {})

    def test_unreachable_capacity_and_gaps_restart_recovery_without_clearing_warning(self):
        previous = [health.BACKUP_SPACE]
        recovery = {}
        self.assertEqual(self.check(self.remote, previous, recovery, 1000), previous)
        self.assertEqual(self.check(self.remote, previous, recovery, 1600), previous)
        self.assertEqual(recovery["space"]["since"], 1600)
        self.assertEqual(self.check({}, previous, recovery, 1720), [health.BACKUP_SPACE, health.CAPACITY_UNAVAILABLE])
        self.assertEqual(recovery, {})
        self.assertEqual(self.check(self.remote, previous, recovery, 1840), previous)
        self.assertEqual(recovery["space"]["since"], 1840)
        self.assertEqual(self.check(self.remote, previous, recovery, 1000), previous)
        self.assertEqual(recovery["space"]["since"], 1000)

    def test_archive_warning_has_a_separate_recovery_threshold(self):
        previous = [health.BACKUP_ARCHIVES]
        recovery = {}
        self.remote["retainedBytes"] = 17 * self.gib + 1
        self.assertEqual(self.check(self.remote, previous, recovery), previous)
        self.assertEqual(recovery, {})
        self.remote["retainedBytes"] = 17 * self.gib
        for now in (1000, 1120, 1240, 1360, 1480):
            self.assertEqual(self.check(self.remote, previous, recovery, now), previous)
        self.assertEqual(self.check(self.remote, previous, recovery, 1600), [])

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
            ("incident", [], issue, now, "CompatLab: website warning"),
            ("recovery", issue, [], now, "CompatLab: website recovered"),
            ("reminder", issue, issue, now - 86401, "CompatLab: website warning"),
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


class ComponentNotificationTests(unittest.TestCase):
    def test_storage_warning_and_recovery_do_not_claim_a_site_outage(self):
        for previous, current, suffix in (([], [health.BACKUP_SPACE], "warning"),
                                          ([health.BACKUP_SPACE], [], "recovered")):
            subject, body = health.notification(previous, current)
            self.assertEqual(subject, "CompatLab: backup storage " + suffix)
            self.assertIn("does not report a website outage", body)
            self.assertNotIn("service recovered", subject)

    def test_partial_recovery_keeps_remaining_incidents_visible(self):
        website = "Website health check is failing."
        subject, body = health.notification([health.BACKUP_SPACE, website], [website])
        self.assertEqual(subject, "CompatLab: backup storage recovered; other issues remain")
        self.assertIn("Active issues:\n- " + website, body)
        self.assertIn("Resolved issues:\n- " + health.BACKUP_SPACE, body)
        self.assertNotIn("All monitored checks are currently healthy", body)

    def test_legacy_capacity_state_migrates_without_an_extra_alert(self):
        with tempfile.TemporaryDirectory() as temporary:
            state = Path(temporary)
            path = state / "health.json"
            path.write_text(json.dumps({"issues": [next(iter(health.LEGACY_CAPACITY))], "sentAt": 1000, "receipt": "old"}))
            with patch.object(health, "STATE", state), patch.object(health.time, "time", return_value=1120), \
                    patch.object(health, "problems", return_value=[health.BACKUP_SPACE]) as problems, \
                    patch.object(health, "send") as send, patch.object(sys, "argv", ["health.py"]), \
                    redirect_stdout(io.StringIO()):
                health.main()
            send.assert_not_called()
            self.assertEqual(problems.call_args.args[0], [health.BACKUP_SPACE])
            self.assertEqual(json.loads(path.read_text())["receipt"], "old")

    def test_partial_component_recovery_does_not_call_the_component_recovered(self):
        subject, body = health.notification(
            [health.BACKUP_SPACE, health.CAPACITY_UNAVAILABLE], [health.BACKUP_SPACE])
        self.assertEqual(subject, "CompatLab: backup storage warning updated")
        self.assertIn("Active issues:\n- " + health.BACKUP_SPACE, body)
        self.assertIn("Resolved issues:\n- " + health.CAPACITY_UNAVAILABLE, body)

    def test_recovery_progress_persists_without_advancing_last_email_time(self):
        with tempfile.TemporaryDirectory() as temporary:
            state = Path(temporary)
            path = state / "health.json"
            path.write_text(json.dumps({"issues": [health.BACKUP_SPACE], "sentAt": 1000, "receipt": "old"}))
            def checking(previous, recovery, now):
                recovery["space"] = {"since": now, "last": now}
                return previous
            with patch.object(health, "STATE", state), patch.object(health.time, "time", return_value=1120), \
                    patch.object(health, "problems", side_effect=checking), patch.object(health, "send") as send, \
                    patch.object(sys, "argv", ["health.py"]), redirect_stdout(io.StringIO()):
                health.main()
            send.assert_not_called()
            self.assertEqual(json.loads(path.read_text()), {"issues": [health.BACKUP_SPACE], "sentAt": 1000,
                             "receipt": "old", "observedIssues": [health.BACKUP_SPACE],
                             "capacityRecovery": {"space": {"since": 1120, "last": 1120}}})

    def test_failed_email_is_retried_without_losing_the_incident(self):
        with tempfile.TemporaryDirectory() as temporary:
            state = Path(temporary)
            path = state / "health.json"
            previous = json.dumps({"issues": [], "sentAt": 1000, "receipt": "old"})
            path.write_text(previous)
            with patch.object(health, "STATE", state), patch.object(health.time, "time", return_value=1120), \
                    patch.object(health, "problems", return_value=[health.BACKUP_SPACE]), \
                    patch.object(health, "send", side_effect=[OSError("offline"), "accepted"]) as send, \
                    patch.object(sys, "argv", ["health.py"]), redirect_stdout(io.StringIO()):
                with self.assertRaises(OSError):
                    health.main()
                failed = json.loads(path.read_text())
                self.assertEqual({key: failed[key] for key in ("issues", "sentAt", "receipt")}, json.loads(previous))
                self.assertEqual(failed["observedIssues"], [health.BACKUP_SPACE])
                health.main()
            self.assertEqual(send.call_args_list[0].args, send.call_args_list[1].args)
            self.assertEqual(json.loads(path.read_text())["receipt"], "accepted")

    def test_capacity_reset_survives_failed_email_and_recovery_retries_immediately(self):
        with tempfile.TemporaryDirectory() as temporary:
            state = Path(temporary)
            path = state / "health.json"
            path.write_text(json.dumps({"issues": [health.BACKUP_SPACE], "sentAt": 900,
                "receipt": "old", "capacityRecovery": {"space": {"since": 1000, "last": 1480}}}))
            def checking(previous, recovery, now):
                if now == 1600:
                    recovery.clear()
                    return [health.BACKUP_SPACE, health.CAPACITY_UNAVAILABLE]
                return [health.BACKUP_SPACE] if health.capacity_warning(
                    "space", health.BACKUP_SPACE in previous, False, True, recovery, now) else []
            with patch.object(health, "STATE", state), patch.object(health, "problems", side_effect=checking), \
                    patch.object(health, "send", side_effect=[OSError("offline"), OSError("offline"), "accepted"]) as send, \
                    patch.object(sys, "argv", ["health.py"]), redirect_stdout(io.StringIO()):
                with patch.object(health.time, "time", return_value=1600), self.assertRaises(OSError):
                    health.main()
                self.assertEqual(json.loads(path.read_text())["capacityRecovery"], {})
                for now in (1720, 1840, 1960, 2080, 2200):
                    with patch.object(health.time, "time", return_value=now):
                        health.main()
                self.assertEqual(send.call_count, 1)
                with patch.object(health.time, "time", return_value=2320), self.assertRaises(OSError):
                    health.main()
                self.assertEqual(json.loads(path.read_text())["observedIssues"], [])
                with patch.object(health.time, "time", return_value=2440):
                    health.main()
                self.assertEqual(send.call_args_list[-2].args, send.call_args_list[-1].args)
                self.assertEqual(json.loads(path.read_text())["issues"], [])
