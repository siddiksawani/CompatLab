#!/usr/bin/env python3
"""Daily IndexNow submission of new or changed public sitemap URLs."""

import json

from deploy import CURRENT, NODE, STATE, run

STATE_FILE = STATE / "indexnow-urls.json"


def command(state=STATE_FILE):
    return [NODE, "apps/cli/dist/bin.js", "admin", "indexnow", "--state", str(state)]


def submit(state=STATE_FILE, timeout=180):
    result = json.loads(run(command(state), cwd=CURRENT, timeout=timeout))
    if (
        not isinstance(result, dict)
        or type(result.get("submitted")) is not int
        or type(result.get("changed")) is not int
        or type(result.get("total")) is not int
    ):
        raise RuntimeError("IndexNow returned an unexpected result.")
    return result


def main():
    result = submit()
    print(
        json.dumps(
            {
                "origin": result.get("origin"),
                "total": result["total"],
                "changed": result["changed"],
                "submitted": result["submitted"],
                "removed": result.get("removed"),
                "batches": result.get("batches"),
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
