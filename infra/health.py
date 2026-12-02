#!/usr/bin/env python3
"""Small host-side health checks with deduplicated operational email."""

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import time
import urllib.request

from deploy import CONFIG, CURRENT, STATE, admin, environment, healthy_web, run, worker
from release import atomic_write


def read_state(name, fallback):
    path = STATE / name
    return json.loads(path.read_text()) if path.exists() else fallback


BACKUP_SPACE = "Backup destination free-space warning: alert below 50 GiB; recovery needs 55 GiB for 10 minutes; uploads reserve 40 GiB."
BACKUP_ARCHIVES = "Backup archive capacity warning: alert at 18 GiB; recovery needs at most 17 GiB for 10 minutes; limit is 20 GiB."
CAPACITY_UNAVAILABLE = "The off-host backup destination capacity could not be checked."
LEGACY_CAPACITY = {
    "The off-host backup destination has less than 50 GiB free; uploads reserve 40 GiB.": BACKUP_SPACE,
    "The off-host backup archive store has 2 GiB or less remaining before its 20 GiB limit.": BACKUP_ARCHIVES,
}


def capacity_warning(key, was_active, unhealthy, recovered, recovery, now):
    if not was_active:
        recovery.pop(key, None)
        return unhealthy
    if not recovered:
        recovery.pop(key, None)
        return True
    pending = recovery.get(key, {})
    since, last = pending.get("since", now), pending.get("last", now)
    if not 0 <= since <= last <= now or now - last > 300:
        since = now
    if now - since >= 600:
        recovery.pop(key, None)
        return False
    recovery[key] = {"since": since, "last": now}
    return True


def backup_capacity_problems(previous=(), recovery=None, now=None):
    recovery = {} if recovery is None else recovery
    now = time.time() if now is None else now
    try:
        config = environment(CONFIG / "backup.env")
        target = re.fullmatch(r"([a-zA-Z0-9_][a-zA-Z0-9_.@-]*):(/[a-zA-Z0-9_./-]+)", config["BACKUP_SSH_TARGET"])
        if config.get("BACKUP_TRANSPORT") != "restricted" or not target or ".." in target[2].split("/"):
            raise ValueError("Capacity monitoring requires the restricted backup receiver.")
        output = run(["ssh", "-F", config.get("BACKUP_SSH_CONFIG", str(CONFIG / "ssh_config")),
                      "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=5",
                      "-oServerAliveInterval=5", "-oServerAliveCountMax=1", target[1], "status"], timeout=15)
        if len(output) > 4096:
            raise ValueError("Oversized backup capacity response.")
        remote = json.loads(output)
        fields = ("schemaVersion", "freeBytes", "retainedBytes", "maxBytes", "reserveBytes")
        if not isinstance(remote, dict) or any(type(remote.get(k)) is not int or remote[k] < 0 for k in fields):
            raise ValueError("Invalid backup capacity response.")
        gib = 1024**3
        if remote["schemaVersion"] != 1 or remote["maxBytes"] != 20 * gib or remote["reserveBytes"] != 40 * gib:
            raise ValueError("Unexpected backup storage policy.")
        issues = []
        if capacity_warning("space", BACKUP_SPACE in previous, remote["freeBytes"] < 50 * gib,
                            remote["freeBytes"] >= 55 * gib, recovery, now):
            issues.append(BACKUP_SPACE)
        if capacity_warning("archives", BACKUP_ARCHIVES in previous, remote["retainedBytes"] >= 18 * gib,
                            remote["retainedBytes"] <= 17 * gib, recovery, now):
            issues.append(BACKUP_ARCHIVES)
        return issues
    except Exception:
        recovery.clear()
        return [issue for issue in (BACKUP_SPACE, BACKUP_ARCHIVES) if issue in previous] + [CAPACITY_UNAVAILABLE]


def problems(previous=(), recovery=None, now=None):
    issues = []
    try:
        if not healthy_web():
            issues.append("Website health check is failing.")
    except Exception:
        issues.append("Website health check is failing.")
    try:
        status = admin(CURRENT, "status")
        matrix = environment(CONFIG / "web.env")["PUBLIC_MATRIX_ID"]
        guard = next((entry for entry in status["workerAvailability"] if entry["matrixId"] == matrix), None)
        if not guard or not guard["enabled"] or guard["paused"]:
            issues.append("The execution worker is unavailable or its admission guard is closed.")
        if any(entry["oldestSeconds"] > 900 for entry in status["queue"]):
            issues.append("A scan has been waiting or running for more than 15 minutes.")
        backup = status["health"]["lastBackupAt"]
        if not backup or (datetime.now(timezone.utc) - datetime.fromisoformat(backup.replace("Z", "+00:00"))).total_seconds() > 25 * 3600:
            issues.append("No verified off-host backup captured within the last 25 hours.")
        if status["health"]["infrastructureFailures24h"] >= 3:
            issues.append("At least three scans have failed because of infrastructure in the last 24 hours.")
    except Exception:
        issues.append("Catalog health could not be read.")
    if shutil.disk_usage("/var/lib/docker").free < 15 * 1024**3:
        issues.append("The VPS has less than 15 GiB free disk space.")
    try:
        remote = json.loads(worker("status", timeout=20))
        if remote["freeBytes"] < 8 * 1024**3:
            issues.append("The worker VM has less than 8 GiB free disk space.")
    except Exception:
        issues.append("The dedicated worker VM cannot be reached over WireGuard.")
    issues.extend(backup_capacity_problems(previous, recovery, now))
    failure = read_state("last-failure.json", {}).get("failedAt", 0)
    success = read_state("last-success.json", {}).get("completedAt", 0)
    if failure > success:
        issues.append("The latest production deployment failed; inspect its deployment log.")
    cloudflare = read_state("cloudflare-check.json", {})
    if cloudflare.get("failed") or time.time() - cloudflare.get("checkedAt", 0) > 8 * 86400:
        issues.append("The weekly Cloudflare network check failed or is overdue.")
    elif cloudflare.get("changed"):
        issues.append("Cloudflare published different networks. Review cloudflare-candidate.json and update the allowlist through a PR.")
    return sorted(issues)


def send(subject, body, identity):
    key = (CONFIG / "resend-api-key").read_text().strip()
    if not key.startswith("re_"):
        raise ValueError("Resend sending key is missing.")
    payload = {"from": "CompatLab operations <ops@alerts.compatlab.me>", "to": ["siddikhacker@gmail.com"], "subject": subject, "text": body}
    request = urllib.request.Request("https://api.resend.com/emails", data=json.dumps(payload).encode(), headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "CompatLab-operations", "Idempotency-Key": identity}, method="POST")
    with urllib.request.urlopen(request, timeout=20) as response:
        result = json.loads(response.read(4096))
    if not result.get("id"):
        raise RuntimeError("Resend did not accept the operational alert.")
    return result["id"]


def components(issues):
    names = {
        BACKUP_SPACE: "backup storage", BACKUP_ARCHIVES: "backup storage",
        CAPACITY_UNAVAILABLE: "backup storage",
        "No verified off-host backup captured within the last 25 hours.": "backups",
        "Website health check is failing.": "website",
        "Catalog health could not be read.": "catalog",
        "The execution worker is unavailable or its admission guard is closed.": "execution worker",
        "The dedicated worker VM cannot be reached over WireGuard.": "execution worker",
        "The worker VM has less than 8 GiB free disk space.": "worker storage",
        "The VPS has less than 15 GiB free disk space.": "VPS storage",
        "A scan has been waiting or running for more than 15 minutes.": "scan queue",
        "At least three scans have failed because of infrastructure in the last 24 hours.": "scan execution",
        "The latest production deployment failed; inspect its deployment log.": "deployment",
        "The weekly Cloudflare network check failed or is overdue.": "Cloudflare network check",
        "Cloudflare published different networks. Review cloudflare-candidate.json and update the allowlist through a PR.": "Cloudflare network check",
    }
    return ", ".join(sorted({names.get(issue, "operations") for issue in issues}))


def notification(previous, current, test=False):
    added = sorted(set(current) - set(previous))
    resolved = sorted(set(previous) - set(current))
    if test:
        subject = "CompatLab: alert test"
    elif added or not resolved:
        subject = f"CompatLab: {components(added or current)} warning"
    else:
        active_components = {components([issue]) for issue in current}
        recovered = sorted({components([issue]) for issue in resolved} - active_components)
        if recovered:
            subject = f"CompatLab: {', '.join(recovered)} recovered"
            if current:
                subject += "; other issues remain"
        else:
            subject = f"CompatLab: {components(current)} warning updated"
    sections = []
    if current:
        sections.append("Active issues:\n" + "\n".join("- " + issue for issue in current))
    if resolved:
        sections.append("Resolved issues:\n" + "\n".join("- " + issue for issue in resolved))
    if not current:
        sections.append("All monitored checks are currently healthy.")
    if all(components([issue]) not in ("website", "catalog") for issue in [*previous, *current]):
        sections.append("This notification concerns operational checks; it does not report a website outage or website recovery.")
    return subject, "\n\n".join(sections)


def main():
    test = sys.argv[1:] == ["test"]
    state_name = "health-test.json" if test else "health.json"
    previous = read_state(state_name, {"issues": [], "sentAt": 0})
    previous["issues"] = sorted(LEGACY_CAPACITY.get(issue, issue) for issue in previous["issues"])
    recovery = previous.get("capacityRecovery", {}).copy()
    now = time.time()
    observed = previous.get("observedIssues", previous["issues"])
    current = problems(observed, recovery, now)
    changed = current != previous["issues"]
    reminder = bool(current) and now - previous["sentAt"] > 86400
    observation = {**previous, "observedIssues": current, "capacityRecovery": recovery}
    atomic_write(STATE / state_name, json.dumps(observation))
    if test or changed or reminder:
        subject, body = notification(previous["issues"], current, test)
        body += "\n\nOperator access: ssh vps\nStatus: sudo compatlab-admin status\nLogs: sudo journalctl -u compatlab-health -u compatlab-backup --since today\nWebsite: https://compatlab.me\n"
        identity = "compatlab-" + hashlib.sha256(json.dumps([subject, current, previous["sentAt"]]).encode()).hexdigest()
        receipt = send(subject, body, identity)
        state = {**observation, "issues": current, "sentAt": now, "receipt": receipt}
        atomic_write(STATE / state_name, json.dumps(state))
        print(json.dumps({"emailAccepted": True, "issues": current, "receipt": receipt}))
    else:
        print(json.dumps({"issues": current, "emailSent": False}))


if __name__ == "__main__":
    main()
