"""Select unsigned desktop review builds from the files changed in this run."""

import json
import os
from pathlib import Path
import re
import subprocess


ROOT = Path(__file__).resolve().parents[1]
TAURI = "apps/studio-desktop/src-tauri/"
FULL = {"deb", "windows", "macos"}


def changed_files(event, base):
    """Compare the checked-out test merge or push to its exact event base."""
    if event not in ("pull_request", "push") or not re.fullmatch("[0-9a-f]{40}", base):
        return []
    try:
        subprocess.run(
            ["git", "merge-base", "--is-ancestor", base, "HEAD"], cwd=ROOT, check=True,
        )
        # Account for both paths of a rename, including native files moved into docs.
        diff = subprocess.check_output(
            ["git", "diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--"],
            cwd=ROOT,
        )
    except subprocess.CalledProcessError:
        return []
    return [os.fsdecode(name) for name in diff.split(b"\0") if name]


def suites(path):
    if path.startswith("docs/") and path.endswith((".md", ".png", ".csv", ".json")):
        return set()
    if "/" not in path and path.endswith(".md"):
        return set()
    if (
        path == TAURI + "tauri.windows.conf.json"
        or path.startswith((TAURI + "integration/windows-", "tests/native/test_windows_"))
        or (path.startswith(TAURI + "icons/") and path.endswith(".ico"))
    ):
        return {"windows"}
    if (
        path in (TAURI + "tauri.macos.conf.json", TAURI + "Info.plist")
        or path.startswith((TAURI + "integration/macos-", "tests/native/test_macos_"))
        or (path.startswith(TAURI + "icons/") and path.endswith(".icns"))
    ):
        return {"macos"}
    if path.startswith("deploy/apt/") or path in (
        TAURI + "integration/koxora.desktop.hbs",
        TAURI + "integration/koxora.xml",
        TAURI + "tauri.linux.conf.json",
        "scripts/build-apt-repository.py",
        "tests/native/test_apt_repository.py",
    ):
        return {"deb"}
    if path in (
        TAURI + "integration/appimage-integration.py",
        "tests/native/test_appimage_integration.py",
        "apps/studio-web/index.html",
    ) or path.startswith((
        "apps/studio-web/src/", "apps/studio-web/public/", "packages/i18n/src/locales/",
        "packages/project/fixtures/", "tests/browser/", "tests/assets/", "tests/performance/",
    )):
        return {"appimage"}
    if path.startswith("packages/") and path.endswith((".js", ".ts", ".tsx", ".css", ".svg")):
        return {"appimage"}
    # Shared Rust, Tauri configuration, toolchains, workflows and unknown paths.
    return FULL


def matrix(paths):
    # Dispatch, incomplete comparisons and empty changes get every platform.
    selected = set().union(*(suites(path) for path in paths)) if paths else FULL
    if not selected:
        return []
    builds = [{
        "os": "ubuntu-24.04",
        "target": "x86_64-unknown-linux-gnu",
        "bundles": "deb,appimage" if "deb" in selected else "appimage",
    }]
    if "windows" in selected:
        builds.append({
            "os": "windows-latest",
            "target": "x86_64-pc-windows-msvc",
            "bundles": "nsis,msi",
        })
    if "macos" in selected:
        builds.extend([
            {"os": "macos-15", "target": "aarch64-apple-darwin"},
            {
                "os": "macos-15-intel",
                "target": "x86_64-apple-darwin",
                "rust_targets": "x86_64-apple-darwin,aarch64-apple-darwin",
                "bundle_target": "universal-apple-darwin",
                # Keep the app for the architecture check and upload only the DMG.
                "bundles": "app,dmg",
                "artifact_files": "dmg/*.dmg",
            },
        ])
    return builds


if __name__ == "__main__":
    files = changed_files(os.environ["GITHUB_EVENT_NAME"], os.environ.get("BASE_SHA", ""))
    print("matrix=" + json.dumps(matrix(files)))
