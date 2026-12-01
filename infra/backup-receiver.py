#!/usr/bin/env python3
"""Receive encrypted archives over a restricted backup-only SSH key."""

import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tempfile
import time

DIRECTORY = Path("/srv/compatlab-backups")
NAME = r"compatlab-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[a-f0-9-]{36}\.clb"
MAX_BYTES = 20 * 1024**3
FLOOR_BYTES = 40 * 1024**3


class StorageLimitError(ValueError):
    def __init__(self, code):
        super().__init__("Backup destination storage limit reached.")
        self.code = code


def archives(directory):
    return [p for p in Path(directory).iterdir() if re.fullmatch(NAME, p.name) and p.is_file() and not p.is_symlink()]


def capacity(directory):
    # Status never performs retention or opens the upload lock for writing.
    retained = 0
    cutoff = time.time() - 7 * 86400
    for path in Path(directory).iterdir():
        if not re.fullmatch(NAME, path.name):
            continue
        try:
            entry = path.lstat()
        except FileNotFoundError:
            # Upload retention can remove an entry after the directory listing.
            continue
        if stat.S_ISREG(entry.st_mode) and entry.st_mtime >= cutoff:
            retained += entry.st_size
    return {"schemaVersion": 1, "freeBytes": shutil.disk_usage(directory).free,
            "retainedBytes": retained, "maxBytes": MAX_BYTES, "reserveBytes": FLOOR_BYTES}


def parse(command):
    match = re.fullmatch(rf"receive ({NAME}) ([a-f0-9]{{64}}) ([1-9][0-9]{{0,10}})", command)
    if not match or not 32 <= int(match[3]) <= MAX_BYTES:
        raise ValueError("Only a bounded encrypted backup upload is accepted.")
    return match[1], match[2], int(match[3])


def receive(directory, name, digest, size, stream):
    directory = Path(directory)
    entries = archives(directory)
    for path in entries:
        if path.stat().st_mtime < time.time() - 7 * 86400:
            path.unlink()
    used = sum(p.stat().st_size for p in entries if p.exists())
    destination = directory / name
    if destination.exists():
        with destination.open("rb") as existing:
            if hashlib.file_digest(existing, "sha256").hexdigest() != digest or destination.stat().st_size != size:
                raise ValueError("An archive with this name already has different contents.")
        # Consume and verify the retry as well, without replacing the original archive.
    if not destination.exists() and used + size > MAX_BYTES:
        raise StorageLimitError("archive_capacity_exceeded")
    if shutil.disk_usage(directory).free < size + FLOOR_BYTES:
        raise StorageLimitError("destination_low_space")
    descriptor, temporary = tempfile.mkstemp(prefix=".receiving-", dir=directory)
    try:
        count = 0
        checksum = hashlib.sha256()
        with os.fdopen(descriptor, "wb") as output:
            first = True
            while chunk := stream.read(min(1024**2, size + 1 - count)):
                if first and chunk[:4] != b"CLB1":
                    raise ValueError("Expected an encrypted CompatLab archive.")
                first = False
                count += len(chunk)
                if count > size:
                    raise ValueError("Archive exceeds declared size.")
                output.write(chunk)
                checksum.update(chunk)
            output.flush()
            os.fsync(output.fileno())
        if count != size or checksum.hexdigest() != digest:
            raise ValueError("Truncated archive or checksum mismatch.")
        os.replace(temporary, destination)
        directory_fd = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    finally:
        Path(temporary).unlink(missing_ok=True)
    return {"file": name, "digest": digest, "bytes": size}


def dispatch(command, directory=DIRECTORY, stream=None):
    if command == "status":
        return capacity(directory)
    name, digest, size = parse(command)
    with (Path(directory) / ".upload.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return receive(directory, name, digest, size, stream if stream is not None else sys.stdin.buffer)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        print(json.dumps(dispatch(os.environ.get("SSH_ORIGINAL_COMMAND", ""))))
    except StorageLimitError as error:
        print(json.dumps({"schemaVersion": 1, "error": error.code}))
        sys.exit(1)
