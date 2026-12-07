import hashlib
import json
import os
import platform
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4


PROFILES = {
    "Node.js 24.22.3": (
        "node:24.22.3-bookworm-slim@sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1",
        ["node"], "v24.22.3",
    ),
    "Node.js 26.14.0": (
        "node:26.14.0-bookworm-slim@sha256:6e51a111eda76beb77c2d4ff863d21727f0a4e11239afd06280c4a00b0b68c3a",
        ["node"], "v26.14.0",
    ),
    "Bun 1.4.5": (
        "oven/bun:1.4.5-debian@sha256:d34c9b2b8b938f7f95fdf4972a0675f9f7039f3233494e8cc5e749598e296648",
        ["bun", "run", "--no-install"], "1.4.5",
    ),
    "Deno 2.9.7": (
        "denoland/deno:debian-2.9.7@sha256:869d374bdaddda4fde029c492d7219199b0e821c2c53cca5357b3a6f5b9336fc",
        ["deno", "run", "-A", "--no-config", "--no-lock", "--node-modules-dir=manual", "--cached-only"], "deno 2.9.7 ",
    ),
}
CASES = {
    "legacy": {"@mux/ai": "0.26.0"},
    "base": {"@mux/ai": "0.74.0"},
    "peer": {"@mux/ai": "0.74.0", "workflow": "5.2.0"},
}
INTEGRITIES = {
    ("@mux/ai", "0.26.0"): "sha512-8ZImEI6rQkHgnWXyIEzt5JUoElrYfxcucZVWd2HoPe+2+y4GYVW32PpvEUPu8M2iwtkW4mClBMSqPysZWumE4g==",
    ("@mux/ai", "0.74.0"): "sha512-LzOeWvywKXgZ2giPalZI3OG0rB7jz1OQ0zobK2RJmKjIRgRCeaanSPPrBJnl48Ha3EKDj0b+BbGNSPW6vBOP9A==",
    ("workflow", "5.2.0"): "sha512-9Oqrk/btZ2G5PBiDIk1O9KFVowSgsJ/TrpJlH0ZI4v7Jha/Ckgk9ux8lW2wuOl4OsidnMak8w2gBrpdcMgBeeQ==",
}
ENTRIES = ("@mux/ai", "@mux/ai/workflows", "@mux/ai/primitives")
PREP_IMAGE = PROFILES["Node.js 24.22.3"][0]
NPM = ["--ignore-scripts", "--no-audit", "--no-fund", "--registry=https://registry.npmjs.org/"]
OUT = Path("test-results/mux-workflow-peer")


def sandbox(image, command, workspace=None, output=None, *, prepare=False, deadline=40):
    name = "compatlab-mux-" + uuid4().hex
    args = [
        "docker", "run", "--rm", "--name", name, "--runtime=runsc",
        "--platform=linux/amd64", "--network", "bridge" if prepare else "none",
        "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges:true",
        "--user", f"{os.getuid()}:{os.getgid()}", "--pids-limit=128", "--cpus=2", "--memory=2g",
        "--log-driver=local", "--log-opt=max-size=1m", "--log-opt=max-file=2",
        "--tmpfs=/tmp:rw,noexec,nosuid,nodev,mode=1777,size=512m", "-e", "HOME=/tmp",
    ]
    args += ["--workdir=/case" if workspace is not None else "--workdir=/"]
    if workspace is not None:
        mount = f"type=bind,src={workspace},dst=/case"
        args += ["--mount", mount if prepare else mount + ",readonly"]
    if output is not None:
        args += ["--mount", f"type=bind,src={output},dst=/observation.json", "-e", "DENO_DIR=/tmp/deno",
                 "-e", "DENO_NO_UPDATE_CHECK=1", "-e", "MUX_TOKEN_ID=x", "-e", "MUX_TOKEN_SECRET=x"]
    wrapper = 'ulimit -f 16384; exec "$@"' if output is not None else 'exec "$@"'
    try:
        result = subprocess.run(
            args + ["--entrypoint=/bin/sh", image, "-ec", wrapper, "sh", *command],
            capture_output=True, text=True, timeout=deadline,
        )
    except subprocess.TimeoutExpired:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=15)
        raise
    if result.returncode != 0:
        raise RuntimeError(f"{command[0]} exited {result.returncode}: {result.stderr[-4000:]}")
    return result.stdout.strip()


def prepare_case(root, case, dependencies):
    workspace = root / case
    workspace.mkdir()
    manifest = workspace / "package.json"
    manifest.write_text(json.dumps({"name": "mux-ai-consumer", "private": True, "dependencies": dependencies}) + "\n")
    lock = workspace / "package-lock.json"
    if case == "peer":
        shutil.copyfile(root / "base" / "package-lock.json", lock)
    sandbox(PREP_IMAGE, ["npm", "install", "--package-lock-only", *NPM], workspace, prepare=True, deadline=150)
    lock_bytes = lock.read_bytes()
    packages = json.loads(lock_bytes)["packages"]
    assert packages[""]["dependencies"] == dependencies
    for key, version in dependencies.items():
        entry = packages[f"node_modules/{key}"]
        assert entry["version"] == version and entry["integrity"] == INTEGRITIES[key, version]
    for path, entry in packages.items():
        if path:
            url = urlsplit(entry["resolved"])
            assert url.scheme == "https" and url.netloc == "registry.npmjs.org" and not url.query and not url.fragment
            assert entry["integrity"].startswith("sha512-")
    sandbox(PREP_IMAGE, ["npm", "ci", *NPM], workspace, prepare=True, deadline=220)
    assert lock_bytes == lock.read_bytes()
    for key, version in dependencies.items():
        installed = json.loads((workspace / "node_modules" / key / "package.json").read_text())
        assert (installed["name"], installed["version"]) == (key, version)
    if case != "peer":
        assert all(not path.endswith("node_modules/workflow") for path in packages)
        assert not (workspace / "node_modules/workflow").exists()
    shutil.copyfile(Path(__file__).with_name("probe.mjs"), workspace / "probe.mjs")
    case_out = OUT / case
    case_out.mkdir()
    shutil.copyfile(manifest, case_out / manifest.name)
    shutil.copyfile(lock, case_out / lock.name)
    missing = {path for path in packages if path and not (workspace / path / "package.json").is_file()}
    assert all(packages[path].get("optional", False) for path in missing), missing
    return {
        "dependencies": dependencies, "lockSha256": hashlib.sha256(lock_bytes).hexdigest(),
        "lockedPaths": len(packages) - 1, "installedPaths": len(packages) - 1 - len(missing),
    }


def lock_versions(workspace):
    packages = json.loads((workspace / "package-lock.json").read_text())["packages"]
    return {path: (entry["version"], entry["integrity"]) for path, entry in packages.items() if path}


def main():
    assert os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
    assert (platform.system(), platform.machine()) == ("Linux", "x86_64")
    OUT.mkdir(parents=True)
    receipt = {
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "sourceCommit": os.environ["GITHUB_SHA"],
        "sourceRun": f"https://github.com/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}",
        "platform": "Linux amd64", "runtimeNetwork": "none", "installFlags": NPM,
        "gVisor": subprocess.check_output(["runsc", "--version"], text=True).strip(),
        "profiles": {}, "cases": {}, "observations": [],
    }
    try:
        for runtime, (image, command, version) in PROFILES.items():
            subprocess.run(["docker", "pull", "--platform=linux/amd64", image], check=True, timeout=150)
            actual = sandbox(image, [command[0], "--version"]).splitlines()[0]
            assert actual == version or (command[0] == "deno" and actual.startswith(version)), (runtime, actual)
            receipt["profiles"][runtime] = {"image": image, "version": actual, "command": command}
        receipt["npm"] = sandbox(PREP_IMAGE, ["npm", "--version"])
        with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as path:
            root = Path(path)
            for case, dependencies in CASES.items():
                print(f"Preparing {case}", flush=True)
                receipt["cases"][case] = prepare_case(root, case, dependencies)
            base = lock_versions(root / "base")
            peer = lock_versions(root / "peer")
            receipt["basePathsChangedOrRemoved"] = sorted(path for path, value in base.items() if peer.get(path) != value)
            output = root / "observation.json"
            for case in CASES:
                for runtime, (image, command, _) in PROFILES.items():
                    for specifier in ENTRIES:
                        output.write_bytes(b"")
                        sandbox(image, [*command, "/case/probe.mjs", specifier], root / case, output)
                        assert 0 < output.stat().st_size <= 8192, (case, runtime, specifier, "missing or invalid observation")
                        observation = json.loads(output.read_bytes())
                        assert observation["specifier"] == specifier and observation["outcome"] in ("loaded", "import_error")
                        receipt["observations"].append({"case": case, "runtime": runtime, **observation})
            assert len(receipt["observations"]) == len(CASES) * len(PROFILES) * len(ENTRIES)
            for row in receipt["observations"]:
                print(row["case"], row["runtime"], row["specifier"], row["outcome"], row.get("error", {}).get("code", ""))
    finally:
        (OUT / "results.json").write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    main()
