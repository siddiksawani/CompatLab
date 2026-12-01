import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("backup_receiver", ROOT / "infra/backup-receiver.py")
receiver = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receiver)
NAME = "compatlab-2026-12-01T02-00-00.000Z-00000000-0000-0000-0000-000000000001.clb"


class ReceiverCapacityTests(unittest.TestCase):
    def test_status_skips_archives_removed_by_concurrent_retention(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            removed = root / NAME
            removed.write_bytes(b"expired")
            current = root / NAME.replace("000001.clb", "000002.clb")
            current.write_bytes(b"current")
            original_lstat = Path.lstat

            def concurrent_retention(path):
                if path == removed:
                    path.unlink()
                return original_lstat(path)

            with patch.object(Path, "lstat", side_effect=concurrent_retention, autospec=True):
                self.assertEqual(receiver.dispatch("status", root)["retainedBytes"], 7)
            self.assertEqual(current.read_bytes(), b"current")
            self.assertFalse((root / ".upload.lock").exists())

    def test_status_has_no_retention_or_write_side_effects(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            old = root / NAME
            old.write_bytes(b"old")
            os.utime(old, (time.time() - 8 * 86400,) * 2)
            current = root / NAME.replace("000001.clb", "000002.clb")
            current.write_bytes(b"current")
            (root / NAME.replace("000001.clb", "000003.clb")).symlink_to(current)
            (root / "unrelated").write_bytes(b"not an archive")
            before = sorted(p.name for p in root.iterdir())
            status = receiver.dispatch("status", root)
            self.assertEqual(status["retainedBytes"], 7)
            self.assertGreaterEqual(status["freeBytes"], 0)
            self.assertEqual(sorted(p.name for p in root.iterdir()), before)
            self.assertEqual(old.read_bytes(), b"old")
            for command in ("status extra", "status; id", "status /etc"):
                with self.assertRaises(ValueError):
                    receiver.dispatch(command, root)

    def test_storage_rejection_codes_leave_no_partial_archive(self):
        payload = b"CLB1" + b"x" * 64
        digest = hashlib.sha256(payload).hexdigest()
        for limit, free, code in ((20 * 1024**3, 40 * 1024**3, "destination_low_space"),
                                  (32, 80 * 1024**3, "archive_capacity_exceeded")):
            with self.subTest(code=code), tempfile.TemporaryDirectory() as temporary, \
                    patch.object(receiver, "MAX_BYTES", limit), \
                    patch.object(receiver.shutil, "disk_usage", return_value=SimpleNamespace(free=free)):
                with self.assertRaises(receiver.StorageLimitError) as failure:
                    receiver.receive(temporary, NAME, digest, len(payload), io.BytesIO(payload))
                self.assertEqual(failure.exception.code, code)
                self.assertEqual(list(Path(temporary).iterdir()), [])


class BackupSenderFailureTests(unittest.TestCase):
    def test_early_receiver_rejection_survives_broken_stdin_and_leaves_pending_archive(self):
        cases = (
            ('{"schemaVersion":1,"error":"destination_low_space"}', "Off-host backup destination has insufficient free space (40 GiB reserve)."),
            ('{"schemaVersion":1,"error":"archive_capacity_exceeded"}', "Off-host backup archive storage would exceed its 20 GiB limit."),
            ('{"schemaVersion":1,"error":"private detail"}', "Off-host backup transfer failed."),
            ("x" * 5000, "Off-host backup transfer failed."),
        )
        for response, expected in cases:
            with self.subTest(response=response[:80]), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                spool = root / "spool"
                spool.mkdir(mode=0o700)
                # Larger than the pipe buffer: the receiver exits without consuming it.
                (spool / NAME).write_bytes(b"CLB1" + b"x" * 1024**2)
                ssh = root / "ssh"
                ssh.write_text("#!/bin/sh\nprintf '%s' \"$RECEIVER_RESPONSE\"\nprintf 'private diagnostic' >&2\nexit 1\n")
                ssh.chmod(0o700)
                result = subprocess.run(["node", "infra/backup.mjs"], cwd=ROOT, capture_output=True, text=True, timeout=20,
                                        env={**os.environ, "PATH": str(root) + os.pathsep + os.environ["PATH"],
                                             "BACKUP_DIRECTORY": str(spool), "BACKUP_KEY_FILE": str(root / "unused-key"),
                                             "BACKUP_POSTGRES_CONTAINER": "fixture", "BACKUP_RETRY_ONLY": "true",
                                             "BACKUP_TRANSPORT": "restricted", "BACKUP_SSH_TARGET": "fixture:/backups",
                                             "RECEIVER_RESPONSE": response})
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertEqual(json.loads(result.stderr), {"file": NAME, "uploaded": False, "error": expected})
                self.assertEqual([p.name for p in spool.iterdir()], [NAME])
