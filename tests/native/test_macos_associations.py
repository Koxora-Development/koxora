"""Check Studio's macOS bundle languages, document icon and association."""
import json
from pathlib import Path
import plistlib
import unittest

TAURI = Path(__file__).resolve().parents[2] / "apps/studio-desktop/src-tauri"


class MacOSAssociations(unittest.TestCase):
    def setUp(self):
        self.mac = json.loads((TAURI / "tauri.macos.conf.json").read_text())["bundle"]["macOS"]
        self.plist = plistlib.loads((TAURI / self.mac["infoPlist"]).read_bytes())

    def test_bundle_declares_the_languages_managed_by_studio(self):
        resources = TAURI.parents[2] / "packages/i18n/src/locales"
        languages = {file.stem for file in resources.glob("*.json")}
        self.assertTrue({"en", "de"} <= languages)
        self.assertCountEqual(self.plist["CFBundleLocalizations"], languages)

    def test_document_icon_preserves_the_tauri_file_association(self):
        bundle = json.loads((TAURI / "tauri.conf.json").read_text())["bundle"]
        icon = "project-file.icns"
        document_icon = (TAURI / self.mac["files"]["Resources/" + icon]).read_bytes()
        self.assertEqual(document_icon[:4], b"icns")
        self.assertNotEqual(document_icon, (TAURI / "icons/icon.icns").read_bytes())

        # Tauri 2.12.6 replaces both top-level arrays when merging user metadata.
        association, = bundle["fileAssociations"]
        exported = association["exportedType"]
        plist = self.plist
        self.assertNotIn("CFBundleIconFile", plist)
        self.assertEqual(plist["CFBundleDocumentTypes"], [{
            "CFBundleTypeName": association["name"],
            "CFBundleTypeExtensions": association["ext"],
            "CFBundleTypeRole": association["role"],
            "LSHandlerRank": association["rank"],
            "LSItemContentTypes": [exported["identifier"]],
            "CFBundleTypeIconFile": icon,
        }])
        self.assertEqual(plist["UTExportedTypeDeclarations"], [{
            "UTTypeIdentifier": exported["identifier"],
            "UTTypeDescription": association["description"],
            "UTTypeConformsTo": exported["conformsTo"],
            "UTTypeTagSpecification": {
                "public.filename-extension": association["ext"],
                "public.mime-type": association["mimeType"],
            },
            "UTTypeIconFile": icon,
        }])


if __name__ == "__main__":
    unittest.main()
