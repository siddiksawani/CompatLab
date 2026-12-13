import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import worker_space as space


class WorkerSpaceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "state.json"
        self.commands = {
            "domstate": "paused (I/O error)", "domblkerror": "vda: no space", "domid": "12",
            "domblklist": " vda   /var/lib/libvirt/images/compatlab-worker-01.qcow2",
        }
        self.resumes = 0

        def call(command, domain, *args):
            self.assertEqual(domain, "test")
            if command == "resume":
                self.assertTrue(json.loads(self.path.read_text())["attempted"])
                self.resumes += 1
                return ""
            return self.commands[command]

        self.enterContext(patch.object(space, "virsh", side_effect=call))
        self.disk = self.enterContext(patch.object(space.shutil, "disk_usage")).return_value

    def sample(self, gib, *times):
        self.disk.free = gib * space.GIB
        for now in times:
            space.tick("test", self.path, now)

    def test_only_one_attempt_even_if_pause_repeats(self):
        self.sample(39, 0)
        self.sample(55, *range(60, 660, 60))
        self.assertEqual(self.resumes, 0)
        self.sample(55, 660)
        self.assertEqual(self.resumes, 1)
        self.commands["domstate"] = "running (unpaused)"
        self.sample(58, 720)
        self.commands["domstate"] = "paused (I/O error)"
        self.sample(0, 780)
        self.sample(60, *range(840, 1800, 60))
        self.assertEqual(self.resumes, 1)

    def test_fail_closed(self):
        for command, value in [
            ("domstate", "running (unpaused)"), ("domstate", "paused (user)"),
            ("domblkerror", "vda: I/O error"), ("domblkerror", "vda: no space\nvdb: no space"),
            ("domblklist", "vda /elsewhere"), ("domid", "-"),
        ]:
            with self.subTest(value=value), patch.dict(self.commands, {command: value}):
                self.sample(0, 0)
                self.sample(60, *range(60, 1000, 60))
                self.assertFalse(self.path.exists())
        self.sample(60, *range(0, 1000, 60))
        self.assertEqual(self.resumes, 0)

    def test_gap_dip_or_new_instance_resets_wait(self):
        self.sample(1, 0)
        self.sample(60, *range(60, 660, 60))
        self.sample(60, *range(900, 1500, 60))
        self.sample(54, 1500)
        self.sample(60, *range(1560, 2160, 60))
        self.commands["domid"] = "13"
        self.sample(60, *range(2160, 2900, 60))
        self.assertEqual(self.resumes, 0)
