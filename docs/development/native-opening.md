# Native .koxora opening (#35)

References: CORE-001–006, CORE-010, CORE-015–017, OPS-001/003/007–009; [project storage](project-storage.md), [native format](../architecture/project-format.md) and [dependency review](dependencies.md). Prepared under the 2026-11-09 assignment, independently of the #14 branch. Merge and release require explicit Product Owner approval.

## Opening contract

The desktop uses one main window. Cold-launch CLI arguments, warm-launch arguments delivered by the official Tauri single-instance plugin, macOS file URLs, native picker selections and native window drops feed one bounded native queue. File paths never become a general webview filesystem API. The main window consumes at most one request at a time. Requests remain queued until acknowledged; invalid requests offer Cancel to skip and continue, or Retry/import-as-copy where applicable. At most 32 pending files are accepted; overflow is explicitly reported. Paths containing spaces, Unicode or shell punctuation are data, never shell commands.

Native reads accept regular absolute `.koxora` files, case-insensitive extension, at most 64 MiB. Leaf symlinks and non-files are rejected with an actionable error; choose the regular target instead. Missing/read-only/corrupt/future-version files are handled without overwriting the external source. Shared `importProject` validates format/schema/integrity/resource budgets. All sources use the same `importBytes` repository pipeline. Reopening an unchanged archive with an existing local identity is idempotent; a changed archive with an existing identity requires explicit import-as-copy. No automatic import overwrite or archive execution occurs. Picker copy intent is retained in the queue.

Before an OS/drop request switches projects, current changes and canvas state are saved through compare-and-swap. Failure leaves the active workspace available for Save As and holds the request for retry/cancel. Operations, confirmations and the native picker serialize opening; no multiple-window editing or external-file autosave is introduced. Autosave remains internal; Save As remains an independent explicit export. Native IPC read/ack errors are visible and polling backs off. A queued path is reread after webview reload while the native process remains alive; files changed externally can produce a different validated import. Successful imports retry acknowledgment without repeating a copy. The queue is in memory: process restart loses pending requests, so reopen unprocessed files explicitly. No durable background-import claim is made.

Browser/PWA supports visible `.koxora` drop instructions, validation and sequential local opening with pause/retry/copy/cancel after failures. The browser picker remains available. Browser OS association is not promised. EN/DE messages, deliberate confirmation/copy choices and ordinary keyboard-accessible dialogs apply to both paths. Everything works offline after installation/provisioning.

## Desktop file dialog folders

Desktop Studio shares one last-used folder between the native Open picker, Save As for `.koxora` copies, and SVG and PNG export. Studio remembers a folder after a successful import from the picker or after writing an export. Opening through the OS or dropping a file leaves the preference alone. Canceling, skipping a failed import, declining an overwrite, or failing to write also leaves it alone.

The preference lives in the per-user app configuration, independent of the project archive and storage location. After restart Studio checks whether the remembered folder is still available. It otherwise tries the platform's Documents directory, then the home directory. Linux AppImage mount paths are excluded from dialog defaults.

For packaged acceptance on Linux AppImage, Windows and macOS, save a `.koxora` copy in folder A and verify that the SVG and PNG dialogs start there. Export to folder B, restart Studio, and confirm that Open and Save As start in B. Open a valid project with the picker from another folder and confirm the next export starts there. Repeat with canceled dialogs, a declined overwrite, a failed write and a skipped invalid project, then check that the prior folder is still selected. Use a fresh profile and a profile with a deleted remembered folder to verify the fallback. On AppImage, check that the fallback opens in a user folder.

## Platform registration and uninstall

Tauri's `fileAssociations` declares `application/x-koxora`, `.koxora` and macOS exported UTType `app.koxora.project` conforming to `public.zip-archive`, with Editor role and Alternate rank. macOS Finder cold/warm file-open events are consumed. On Windows, both the EXE and MSI installers add Koxora to Open With and leave default-app selection to the user.

Linux DEB includes the MIME XML in `/usr/share/mime/packages` and a desktop entry with `%F`. Packaging supplies the icon and executable. Package-manager database triggers own MIME cache refresh. The DEB must be tested on Debian; do not install it on CachyOS. The [standalone Flatpak](release-process.md#standalone-linux-runtime-check) exports its own desktop entry and MIME definition. Opening and saving through desktop portals still require manual desktop acceptance.

A standalone **AppImage does not install itself in Open With**. The Linux review artifact includes `integration/appimage-integration.py`, MIME XML, application icon and project-file SVG icon. Users may explicitly register a stable AppImage path, without sudo:

```sh
chmod +x /absolute/path/Koxora.AppImage
python3 ./integration/appimage-integration.py /absolute/path/Koxora.AppImage
```

The MIME XML names `application-x-koxora`. The AppImage helper installs the document SVG under `icons/hicolor/scalable/mimetypes/application-x-koxora.svg`. DEB installs it in the same icon theme under `/usr/share`. Refresh an existing AppImage integration in Settings → File opening → Application menu and Open With after updating the artwork. The status check compares the installed SVG with the bundled bytes. Place `project-file.svg`, `icon.png` and `koxora.xml` alongside the standalone helper or supply their paths through its resource flags.

The project-file icon depicts a violet and cyan diagram on a dark folded sheet. NSIS and MSI register `project-file.ico` for opening `.koxora` with Koxora. The macOS application bundle declares `project-file.icns` for the same document type. File managers may cache the old artwork, and Windows uses the icon for the selected handler. The app itself uses the existing Koxora mark.

To regenerate the Windows and macOS document resources from the SVG, run the pinned Tauri CLI from the repository root with `pnpm --filter @koxora/studio-desktop exec tauri icon src-tauri/icons/project-file.svg --output /tmp/koxora-document-icons`. Copy the generated `icon.ico` and `icon.icns` to `apps/studio-desktop/src-tauri/icons/project-file.ico` and `apps/studio-desktop/src-tauri/icons/project-file.icns` respectively.

Registration also makes Koxora discoverable in the desktop's application menu and application search, subject to the desktop shell refreshing its cache. Settings describes both that launcher integration and Open With.

The helper writes only the current user's XDG data directory (defaults to `~/.local/share`), updates MIME/desktop caches when tools are installed, and never calls `xdg-mime default`. It uses Desktop Entry escaping and a fixed `/usr/bin/env --` launcher so GLib also handles percent signs in executable paths correctly. No shell interprets document arguments. Choose Koxora in Dolphin/GNOME **Open With** and optionally set it as the default yourself. Moving/deleting the AppImage requires rerunning integration with the new path. Remove the helper-created files with:

```sh
python3 ./integration/appimage-integration.py --remove
```

Unregistration retains all project data and exports. An independently installed DEB/other application's association is not removed. If desktop MIME caches are missing, install standard `shared-mime-info`/`desktop-file-utils` through the distribution's package manager or log out/in after refreshing them. Do not use sudo to launch the app. AppImage FUSE fallback remains `--appimage-extract-and-run`; for file-manager integration use a functioning executable AppImage with FUSE or a stable user wrapper whose executable path can receive `%F` arguments.

## Concrete CachyOS / Firefox acceptance package

For routine Linux testing, download the single `Koxora-PR<number>-<short SHA>-x86_64.AppImage` file from the PR's **Desktop foundation** run. The file name identifies the PR head. The Linux job logs both the head and GitHub's temporary test merge commit used for the build. Compare the SHA-256 digest with the job log and make the file executable with `chmod +x`. This unsigned test build is available for seven days. Keep backup exports and use disposable data.

For file manager registration tests, the separate `unsigned-desktop-x86_64-unknown-linux-gnu` archive contains the same AppImage in `appimage/`, the DEB in `deb/` and the optional helper in `integration/`. Browser tests use a production `pnpm build && pnpm preview` in Firefox.

1. Register the AppImage explicitly, then inspect Dolphin's Open With menu. Confirm Koxora is offered but another chosen default was not changed. Select Koxora as default only if desired.
2. Export two different projects with multiple pages/assets. Close Koxora. Double-click the first: its actual content must open. With Koxora running and an unsaved edit, open the second using Open With: the first's edit must be saved before the second opens. Reopen the first internally and verify it.
3. Open several filenames at once and successively; only one main window remains and every successful request opens in order. Try filenames with spaces, `世界`, quotes, dollar/backtick/semicolon/percent punctuation. They must remain filenames; no commands run. Open the same unmodified archive twice: no duplicate local project appears.
4. Modify a local project, then open an older export carrying its ID: conflict/copy choice, no overwrite. Import as copy through the picker and confirm a new local ID. Cancel an invalid request and verify the next queued valid request opens.
5. Open corrupt, unsupported-version, oversized, missing, non-file and symlink targets; confirm localized actionable errors, unchanged active project/source, and continued queue after Cancel. A read-only regular archive can be imported; its bytes stay untouched.
6. Drop `.koxora` into the native window and Firefox. Repeat a changed-identity conflict; use Retry as copy. Browser overflow must report a limit. Disconnect networking and repeat opening/save/export/restart.
7. Switch EN/DE, use keyboard-only dialogs and verify canvas editing still selects/moves elements normally. Save As must not unexpectedly overwrite an opened source.
8. Remove AppImage integration and verify its menu entry disappears while projects/exports remain. Repeat package install/update/uninstall on Debian, both Windows installers and the macOS DMG on both architectures. Check warm and cold opening and preservation of the existing default app.

## Automated evidence

The Linux package check in [test-appimage.sh](../../scripts/release/test-appimage.sh) runs under an isolated D-Bus session and Xvfb with temporary user directories. The test profile has already selected its project location so the first-run dialog cannot intercept the request. It opens the checked-in office network through the extracted AppImage entry point. The integration helper registers a temporary launcher for that entry point. GIO checks the detected MIME type and the registered handler before opening the same file and the server network together through the registered Desktop Entry. After removal it checks the handler list again. The second launch has a separate data directory. Both projects must reach the first instance's library.

The [snapshot check](../../scripts/release/check-appimage-open.py) inspects the actual local ZIP, project ID, title, document index and page contents. The test compares every uncompressed entry in the two current-version archives. The first file must still have only one committed generation. This assertion checks the stored result. Browser IPC tests separately check acknowledgment of duplicate open requests. Removing the registration must leave both snapshots and both original project files intact. Filenames exercise Unicode, punctuation, spaces and an uppercase extension. A missing snapshot, unexpected extra generation, changed project, damaged payload or modified source fails the check.

This is an automated check of file delivery and saved content. Also review the visible drawing, dialogs, file-manager defaults and uninstall behavior on actual desktops. The extracted entry point avoids a FUSE dependency in CI. The Linux test cannot establish Finder, Explorer or Flatpak portal behavior.

Rust queue tests cover ordering, explicit acknowledgment, size/type/path rejection, punctuation and overflow. Python tests cover per-user reversible integration without default mutation and actual GLib `gio launch` argument fidelity. Browser IPC tests cover cold/warm opening, retained pending edits, idempotence, invalid queue cancellation, picker copy intent and browser drop conflict recovery; OS integration still needs the manual matrix above. Final command outcomes and independent review are recorded in the PR. The official IPC dependency's three informational maintenance exceptions are documented in the dependency guide; no advisory-free claim is made.

Validation on 2026-11-09: full `pnpm check` passed (504 tests), production builds passed through Playwright, six opening journeys passed in Chromium/Firefox, and both browsers passed the additional injected ACK-failure/copy regression. The unchanged native Save As contract passed six browser cases earlier in this block. Fourteen standalone Rust tests (including the six retained storage-location cases from the separate #14 snapshot) and standalone Clippy passed; the three new opening queue tests also pass. `cargo deny --locked check licenses advisories sources` passed with the three reviewed maintenance-only exceptions. Both Python integration tests passed independently, including real GLib launch. Full local Tauri compilation was attempted in the isolated GTK/WebKit container but exhausted its disk while rebuilding dependency features; native CI compilation/packaging remains required. Independent diff review verified the corrections for copy intent, picker serialization, macOS ownership, draft saving, browser overflow/error pause, native IPC feedback and completed-import acknowledgment retries. No remaining concrete blockers were found by that reviewer; real OS acceptance remains outstanding.

### Windows default-app consent correction

The NSIS installer follows the Windows language for German and English, with English as fallback. The single WiX MSI uses en-US. Both installations start Studio with the same system language and appearance preferences unless the user has already saved a choice.

The Windows platform overlay disables Tauri's automatic association templates. The NSIS hooks retain the EXE installer's existing per-user ProgID. On removal they check that its opening command points to the installed executable before cleaning up its registry entries. The MSI owns a separate machine-wide ProgID in a WiX component. Each installer writes its own Open With entry and quotes the executable and project paths.

To switch from the per-user EXE to the machine-wide MSI, uninstall the EXE first and keep the application data. The MSI checks for an active EXE installation and uses Program Files if the only remembered directory belongs to a removed EXE installation. MSI-to-MSI upgrades keep their installed location and the same UpgradeCode.

Tauri CLI 2.13.1 pins `tauri-bundler` 2.11.1. The [NSIS template](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi) includes the hooks before defining `MAINBINARYNAME`. Both post-install and post-uninstall macros expand after that definition. The [WiX template](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.13.1/crates/tauri-bundler/src/bundle/windows/msi/main.wxs) searches the unnamed HKCU value first, then named `InstallDir` values under HKCU and HKLM. Machine settings take precedence. The launch action still targets the main executable's `Path` file ID.

On each CLI upgrade, review both templates before updating the version guard. Run the Python association tests with the NSIS compiler available. On Windows, check that an existing default app survives installation and removal, MSI upgrades retain their directory, and relaunch opens the installed executable.
