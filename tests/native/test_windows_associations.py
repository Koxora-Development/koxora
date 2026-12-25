"""Consent-sensitive Windows installer registration contracts."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[2] / "apps/studio-desktop"
TAURI = ROOT / "src-tauri"
INTEGRATION = TAURI / "integration"
NSIS_HOOK = INTEGRATION / "windows-associations.nsh"
WIX_NS = {"wix": "http://schemas.microsoft.com/wix/2006/wi"}
WXL_NS = {"wxl": "http://schemas.microsoft.com/wix/2006/localization"}
EXTENSION_KEY = r"Software\Classes\.koxora"
MSI_PROGID = r"Software\Classes\Koxora.Project.MSI"


def windows_bundle():
    return json.loads((TAURI / "tauri.windows.conf.json").read_text())["bundle"]


class WindowsAssociations(unittest.TestCase):
    def test_windows_uses_opt_in_registrations_for_both_installers(self):
        bundle = json.loads((TAURI / "tauri.conf.json").read_text())["bundle"]
        self.assertIn("nsis", bundle["targets"])
        self.assertIn("msi", bundle["targets"])
        self.assertEqual(bundle["fileAssociations"][0]["ext"], ["koxora"])

        overlay = windows_bundle()
        self.assertEqual(overlay["fileAssociations"], [])
        self.assertEqual(overlay["resources"]["icons/project-file.ico"], "project-file.ico")
        document_icon = (TAURI / "icons/project-file.ico").read_bytes()
        self.assertEqual(document_icon[:4], b"\x00\x00\x01\x00")
        self.assertNotEqual(document_icon, (TAURI / "icons/icon.ico").read_bytes())
        self.assertEqual(overlay["windows"]["nsis"], {
            "installMode": "currentUser",
            "languages": ["English", "German"],
            "installerHooks": "integration/windows-associations.nsh",
        })
        wix = overlay["windows"]["wix"]
        self.assertEqual(wix["upgradeCode"], "f590b635-d3f6-5763-ad20-2cd11e4705ff")
        self.assertEqual(wix["fragmentPaths"], ["integration/windows-associations.wxs"])
        self.assertEqual(wix["componentRefs"], ["KoxoraOpenWith"])

        manifest = json.loads((ROOT / "package.json").read_text())
        self.assertEqual(
            manifest["devDependencies"]["@tauri-apps/cli"], "2.13.1",
            "Re-review Tauri's NSIS hook and WiX template contracts on CLI upgrade",
        )

    def test_nsis_preserves_the_existing_progid_and_only_cleans_up_its_own_registration(self):
        text = NSIS_HOOK.read_text()
        install = text.split("!macro NSIS_HOOK_POSTINSTALL", 1)[1].split("!macroend", 1)[0]
        self.assertIn('!define KOXORA_PROJECT_PROGID "Koxora project"', text)
        self.assertIn(EXTENSION_KEY + r"\OpenWithProgids", install)
        self.assertNotIn(f'"{EXTENSION_KEY}"', install)
        self.assertNotIn("UserChoice", text)
        default_icon = next(line for line in install.splitlines() if r"\DefaultIcon" in line)
        self.assertIn(r'Software\Classes\${KOXORA_PROJECT_PROGID}\DefaultIcon', default_icon)
        self.assertIn(r'$\"$INSTDIR\project-file.ico$\",0', default_icon)
        self.assertIn(r'$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"', install)
        self.assertIn("ReadRegStr $R0 HKCU", text)
        self.assertIn('${If} $R0 == "${KOXORA_PROJECT_PROGID}"', text)

    def test_msi_owns_only_its_open_with_progid(self):
        wix = ElementTree.parse(INTEGRATION / "windows-associations.wxs")
        self.assertIsNone(wix.find(".//wix:ProgId", WIX_NS))
        self.assertIsNone(wix.find(".//wix:Extension", WIX_NS))
        component = wix.find(".//wix:Component[@Id='KoxoraOpenWith']", WIX_NS)
        self.assertIsNotNone(component)
        self.assertEqual(component.get("Win64"), "yes")
        values = {entry.get("Key"): entry for entry in component.findall("wix:RegistryValue", WIX_NS)}
        self.assertEqual(set(values), {
            EXTENSION_KEY + r"\OpenWithProgids",
            MSI_PROGID,
            MSI_PROGID + r"\DefaultIcon",
            MSI_PROGID + r"\shell\open\command",
        })
        self.assertTrue(all(entry.get("Root") == "HKLM" for entry in values.values()))
        open_with = values[EXTENSION_KEY + r"\OpenWithProgids"]
        self.assertEqual(open_with.get("Name"), "Koxora.Project.MSI")
        self.assertEqual(open_with.get("Value"), "")
        self.assertEqual(open_with.get("KeyPath"), "yes")
        self.assertEqual(values[MSI_PROGID + r"\DefaultIcon"].get("Value"), '"[INSTALLDIR]project-file.ico",0')
        self.assertEqual(values[MSI_PROGID + r"\shell\open\command"].get("Value"), '"[INSTALLDIR]koxora-desktop.exe" "%1"')

    def test_msi_requires_switching_from_nsis_after_uninstall(self):
        wix = ElementTree.parse(INTEGRATION / "windows-associations.wxs")
        detection = wix.find(".//wix:Property[@Id='KOXORA_NSIS_INSTALLED']/wix:RegistrySearch", WIX_NS)
        self.assertEqual(detection.get("Root"), "HKCU")
        self.assertEqual(detection.get("Key"), r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Koxora")
        self.assertEqual(detection.get("Name"), "UninstallString")
        condition = wix.find(".//wix:Condition", WIX_NS)
        self.assertEqual(condition.text, "Installed OR NOT KOXORA_NSIS_INSTALLED")
        self.assertEqual(condition.get("Message"), "!(loc.KoxoraUninstallNsis)")
        # Only the unnamed per-user value is the NSIS directory. WiX also
        # searches named InstallDir values in both HKCU and HKLM.
        nsis_dir = wix.find(".//wix:Property[@Id='KOXORA_NSIS_INSTALLDIR']/wix:RegistrySearch", WIX_NS)
        self.assertEqual(nsis_dir.get("Root"), "HKCU")
        self.assertEqual(nsis_dir.get("Key"), r"Software\koxora\Koxora")
        self.assertIsNone(nsis_dir.get("Name"))
        use_program_files = wix.find(".//wix:SetProperty[@Id='INSTALLDIR']", WIX_NS)
        self.assertEqual(use_program_files.get("After"), "AppSearch")
        self.assertEqual(use_program_files.get("Value"), "[ProgramFiles64Folder]Koxora")
        self.assertIn("NOT WIX_UPGRADE_DETECTED", use_program_files.text)
        self.assertIn("INSTALLDIR = KOXORA_NSIS_INSTALLDIR", use_program_files.text)

        locale_path = windows_bundle()["windows"]["wix"]["language"]["en-US"]["localePath"]
        locale = ElementTree.parse(TAURI / locale_path)
        self.assertIsNotNone(locale.find("wxl:String[@Id='KoxoraUninstallNsis']", WXL_NS))

    @unittest.skipUnless(shutil.which("makensis"), "NSIS compiler unavailable")
    def test_real_nsis_compiles_install_and_uninstall_hooks(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            script = root / "contract.nsi"
            script.write_text(r'''Unicode true
Name "Koxora association contract"
OutFile "OUTPUT"
InstallDir "$LOCALAPPDATA\Koxora Test"
RequestExecutionLevel user
!macro UPDATEFILEASSOC
!macroend
; The installer includes the hooks before it defines MAINBINARYNAME.
!include "HOOK_PATH"
!define MAINBINARYNAME "koxora-desktop"
Section "Install"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  !insertmacro NSIS_HOOK_POSTINSTALL
SectionEnd
Section "Uninstall"
  !insertmacro NSIS_HOOK_POSTUNINSTALL
SectionEnd
'''.replace("OUTPUT", str(root / "contract.exe")).replace("HOOK_PATH", str(NSIS_HOOK)))
            result = subprocess.run([shutil.which("makensis"), str(script)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertTrue((root / "contract.exe").is_file())


if __name__ == "__main__":
    unittest.main()
