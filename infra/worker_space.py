"""Opt-in libvirt host recovery for a single CompatLab worker."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
from uuid import UUID

IMAGE_DIR = Path("/var/lib/libvirt/images")
GIB = 1024**3


def virsh(command, domain, *args):
    return subprocess.check_output(
        ["/usr/bin/virsh", "-c", "qemu:///system", command, domain, *args],
        env={**os.environ, "LC_ALL": "C"}, text=True, timeout=5,
    ).strip()


def paused_instance(domain):
    # A running QEMU can retain the last block error even after recovery.
    if virsh("domstate", domain, "--reason") != "paused (I/O error)":
        return None
    if virsh("domblkerror", domain) != "vda: no space":
        return None
    disks = [row.split() for row in virsh("domblklist", domain).splitlines()]
    if ["vda", str(IMAGE_DIR / "compatlab-worker-01.qcow2")] not in disks:
        return None
    instance = virsh("domid", domain)
    return f"{domain}/{instance}" if instance.isdecimal() else None


def tick(domain, path, now):
    instance = paused_instance(domain)
    state = json.loads(path.read_text()) if path.exists() else {}
    if instance is None:
        if state and not state.get("attempted"):
            path.unlink()
        return
    if state.get("instance") != instance:
        state = {"instance": instance}
    if state.get("attempted"):
        return

    free = shutil.disk_usage(IMAGE_DIR).free
    if free < 40 * GIB:
        state["observedLow"] = True
    if not state.get("observedLow"):
        return
    if free < 55 * GIB or not 0 <= now - state.get("last", now) <= 90:
        state.pop("since", None)
    state["last"] = now
    if free >= 55 * GIB and now - state.setdefault("since", now) >= 600:
        if paused_instance(domain) != instance or shutil.disk_usage(IMAGE_DIR).free < 55 * GIB:
            path.unlink(missing_ok=True)
            return
        state["attempted"] = True

    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    tmp.replace(path)
    if state.get("attempted"):
        print("Attempting one resume after sustained storage recovery.", flush=True)
        virsh("resume", domain)


if __name__ == "__main__":
    tick(str(UUID(os.environ["WORKER_UUID"])),
         Path(os.environ["XDG_RUNTIME_DIR"]) / "compatlab-worker-space.json", time.monotonic())
