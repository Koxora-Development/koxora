"""Scope the unsigned desktop workflow without losing native installer tests."""

import subprocess
import unittest
from unittest.mock import patch

from scripts.desktop_ci import changed_files, matrix


TAURI = "apps/studio-desktop/src-tauri/"


class DesktopCI(unittest.TestCase):
    def test_only_confirmed_documentation_skips_native_jobs(self):
        self.assertEqual(matrix(["README.md", "docs/development/foundation.md"]), [])
        self.assertEqual(matrix([
            "docs/product/vision.md", "packages/studio/src/projects.tsx",
            "apps/studio-web/src/styles.css", "tests/browser/data-charts.spec.ts",
        ]), [{
            "os": "ubuntu-24.04", "target": "x86_64-unknown-linux-gnu",
            "bundles": "appimage",
        }])

    def test_platform_changes_add_only_the_relevant_installers(self):
        for path in [
            TAURI + "tauri.windows.conf.json",
            TAURI + "integration/windows-associations.wxs",
            TAURI + "icons/project-file.ico",
            "tests/native/test_windows_associations.py",
        ]:
            builds = matrix([path])
            self.assertEqual([job["bundles"] for job in builds], ["appimage", "nsis,msi"])
        for path in [TAURI + "tauri.macos.conf.json", TAURI + "integration/macos-document.plist"]:
            linux, arm, intel = matrix([path])
            self.assertEqual(linux["bundles"], "appimage")
            self.assertEqual(arm["target"], "aarch64-apple-darwin")
            self.assertEqual(intel["target"], "x86_64-apple-darwin")
            self.assertEqual(intel["bundle_target"], "universal-apple-darwin")
            self.assertEqual(intel["bundles"], "app,dmg")
        for path in ["scripts/build-apt-repository.py", "tests/native/test_apt_repository.py",
                     TAURI + "integration/koxora.xml"]:
            self.assertEqual([job["bundles"] for job in matrix([path])], ["deb,appimage"])

    def test_combined_changes_and_shared_inputs_run_every_platform(self):
        full = matrix([TAURI + "icons/icon.ico", TAURI + "icons/icon.icns",
                       "deploy/apt/koxora.sources.example"])
        self.assertEqual(len(full), 4)
        self.assertEqual(full[0]["bundles"], "deb,appimage")
        for path in [
            TAURI + "src/main.rs", TAURI + "tauri.conf.json", TAURI + "Cargo.lock",
            TAURI + "rust-toolchain.toml", ".github/workflows/desktop.yml",
            "scripts/desktop_ci.py", "pnpm-lock.yaml", "unknown/build-input",
            "packages/studio/package.json", "packages/new/src/native.rs",
        ]:
            self.assertEqual(matrix(["packages/studio/src/projects.tsx", path]), full, path)

    def test_dispatch_and_unusable_comparisons_default_to_full_coverage(self):
        for event, base in [("workflow_dispatch", "a" * 40), ("push", ""),
                            ("pull_request", "--unexpected")]:
            self.assertEqual(len(matrix(changed_files(event, base))), 4)
        with patch("subprocess.run", side_effect=subprocess.CalledProcessError(1, "git")):
            self.assertEqual(len(matrix(changed_files("push", "b" * 40))), 4)

    def test_compare_to_event_base_with_both_sides_of_renames(self):
        base = "c" * 40
        old = TAURI + "integration/windows-associations.nsh"
        new = "docs/old\ninstaller.md"
        for event in ("pull_request", "push"):
            with patch("subprocess.run"), patch("subprocess.check_output") as diff:
                diff.return_value = f"{old}\0{new}\0".encode()
                self.assertEqual(changed_files(event, base), [old, new])
                self.assertEqual(diff.call_args.args[0],
                                 ["git", "diff", "--name-only", "--no-renames", "-z",
                                  base, "HEAD", "--"])
