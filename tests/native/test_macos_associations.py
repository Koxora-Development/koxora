"""Keep macOS document artwork and the shared project association in sync."""
import json
from pathlib import Path
import plistlib
import unittest

TAURI = Path(__file__).resolve().parents[2] / "apps/studio-desktop/src-tauri"


class MacOSAssociations(unittest.TestCase):
    def test_document_icon_preserves_the_tauri_file_association(self):
        bundle = json.loads((TAURI / "tauri.conf.json").read_text())["bundle"]
        mac = json.loads((TAURI / "tauri.macos.conf.json").read_text())["bundle"]["macOS"]
        icon = "project-file.icns"
        document_icon = (TAURI / mac["files"]["Resources/" + icon]).read_bytes()
        self.assertEqual(document_icon[:4], b"icns")
        self.assertNotEqual(document_icon, (TAURI / "icons/icon.icns").read_bytes())

        # Tauri 2.12.6 replaces both top-level arrays when merging user metadata.
        association, = bundle["fileAssociations"]
        exported = association["exportedType"]
        plist = plistlib.loads((TAURI / mac["infoPlist"]).read_bytes())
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
