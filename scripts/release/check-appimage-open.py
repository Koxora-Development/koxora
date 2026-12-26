#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""Check the actual project saved by the packaged WebKit opening flow.

Only use the small, checked-in ZIP fixtures in a fresh test profile.
"""
import base64
import io
import json
import os
from pathlib import Path
import sys
import time
import uuid
import zipfile


def check_snapshot(source: Path, snapshot: Path) -> None:
    envelope = json.loads(snapshot.read_text(encoding="utf-8"))
    prefix = "koxora-zip:"
    head = envelope["current"]
    if (
        not isinstance(head, str)
        or not head.startswith(prefix)
        or envelope.get("previous", False) is not None
        or "deleted" in envelope
        or "recoverySource" in envelope
    ):
        raise ValueError("Expected one fresh native project in the test profile")
    data = base64.b64decode(head[len(prefix):], validate=True)
    with zipfile.ZipFile(source) as incoming, zipfile.ZipFile(io.BytesIO(data)) as saved:
        original = json.loads(incoming.read("manifest.json"))
        actual = json.loads(saved.read("manifest.json"))
        for key in ("projectId", "title", "format", "formatVersion"):
            if actual[key] != original[key]:
                raise ValueError(f"Imported project differs at {key}")
        index = json.loads(incoming.read("documents/index.json"))
        if not index["items"] or json.loads(saved.read("documents/index.json")) != index:
            raise ValueError("Imported document index differs")
        for entry in index["items"]:
            name = entry["path"]
            expected = json.loads(incoming.read(name))
            if not expected["pages"] or json.loads(saved.read(name)) != expected:
                raise ValueError("Imported pages differ from the selected project")
        # These current-version fixtures need no migration. ZIP entry order
        # and compression can change, while the entry contents stay identical.
        if sorted(incoming.namelist()) != sorted(saved.namelist()):
            raise ValueError("Saved ZIP has a different file inventory")
        for name in incoming.namelist():
            if incoming.read(name) != saved.read(name):
                raise ValueError(f"Imported bytes differ in {name}")


def wait_for_project(root: Path, source: Path, pid: int, timeout: int = 45) -> None:
    with zipfile.ZipFile(source) as incoming:
        project_id = str(uuid.UUID(json.loads(incoming.read("manifest.json"))["projectId"]))
    folder = root / project_id
    deadline = time.monotonic() + timeout
    while True:
        os.kill(pid, 0)
        files = list(folder.glob("*.snapshot"))
        if files:
            if len(files) != 1:
                raise ValueError("Reopening an unchanged project created another generation")
            check_snapshot(source, files[0])
            return
        if time.monotonic() >= deadline:
            raise TimeoutError(f"Studio did not open fixture {project_id} in the primary library")
        time.sleep(0.2)


if __name__ == "__main__":
    wait_for_project(Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]))
