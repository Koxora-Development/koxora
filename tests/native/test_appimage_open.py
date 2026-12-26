"""Contract checks for the packaged project opening smoke test."""
import base64
import runpy
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests/assets/marketplace"
CHECK = ROOT / "scripts/release/check-appimage-open.py"
wait_for_project = runpy.run_path(str(CHECK))["wait_for_project"]


class AppImageOpen(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.source = FIXTURES / "office-1-en.template.koxora"
        with zipfile.ZipFile(self.source) as archive:
            folder = self.root / json.loads(archive.read("manifest.json"))["projectId"]
        folder.mkdir()
        self.snapshot = folder / "00000000000000000001.snapshot"

    def save(self, data, previous=None):
        current = "koxora-zip:" + base64.b64encode(data).decode("ascii")
        self.snapshot.write_text(json.dumps({"current": current, "previous": previous}), encoding="utf-8")

    def verify(self):
        wait_for_project(self.root, self.source, os.getpid(), timeout=0)

    def test_requires_the_right_native_snapshot_in_the_original_profile(self):
        with self.assertRaises(TimeoutError):
            self.verify()
        self.save((FIXTURES / "servers-1-en.template.koxora").read_bytes())
        with self.assertRaisesRegex(ValueError, "projectId"):
            self.verify()
        self.save(self.source.read_bytes())
        self.verify()
        self.snapshot.with_name("00000000000000000002.snapshot").write_bytes(self.snapshot.read_bytes())
        with self.assertRaisesRegex(ValueError, "another generation"):
            self.verify()

    def test_checks_page_contents_even_if_title_and_id_match(self):
        output = io.BytesIO()
        with zipfile.ZipFile(self.source) as original, zipfile.ZipFile(output, "w") as changed:
            for name in original.namelist():
                data = original.read(name)
                if name.startswith("documents/") and name != "documents/index.json":
                    document = json.loads(data)
                    document["pages"][0]["nodes"] = []
                    data = json.dumps(document).encode()
                changed.writestr(name, data)
        self.save(output.getvalue())
        with self.assertRaisesRegex(ValueError, "pages differ"):
            self.verify()
        self.save(self.source.read_bytes(), previous="old")
        with self.assertRaisesRegex(ValueError, "fresh native project"):
            self.verify()

    def test_refuses_partial_files_and_noncurrent_envelopes(self):
        for change in ({"deleted": True}, {"recoverySource": "old"}, {}):
            self.save(self.source.read_bytes())
            record = json.loads(self.snapshot.read_text(encoding="utf-8"))
            if change:
                record.update(change)
            else:
                del record["previous"]
            self.snapshot.write_text(json.dumps(record), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "fresh native project"):
                self.verify()
        output = io.BytesIO()
        with zipfile.ZipFile(self.source) as original, zipfile.ZipFile(output, "w") as changed:
            for name in original.namelist():
                if name != "assets/index.json":
                    changed.writestr(name, original.read(name))
        self.save(output.getvalue())
        with self.assertRaisesRegex(ValueError, "inventory"):
            self.verify()
