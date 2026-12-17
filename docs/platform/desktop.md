# Desktop product and distribution

**Supported development targets: Linux, Windows and macOS through Tauri 2. Public package availability depends on platform testing and release approval.**

## Parity

Share editor/document core and native project files across browser/desktop. Add native file dialogs, OS integration, and secure local data/secret handling. Local core features need neither login nor network. Use the shared localization architecture: English default/fallback, German from inception, user selection independent of OS language.

## Candidate packages

| Platform | Candidates | Required evaluation |
| --- | --- | --- |
| Linux | AppImage/Flatpak; optional DEB | Desktop integration, isolation, portals, updates |
| Windows | MSI/EXE | Signing, installation/removal, update/rollback |
| macOS | DMG/PKG; Apple Silicon/Intel where feasible | Notarization, signing, Gatekeeper, keychain |
| Browser | HTTPS app/PWA with offline cache | Quotas, browser matrix, updates, user backups |

## Flatpak distribution

Build and test a standalone `.flatpak` bundle for direct download from the website. Give it a stable application ID under the project domain. Validate native file opening and saving through desktop portals, file associations and local project storage with the Flatpak sandbox active. Check installation on a clean profile with documented runtime requirements, then update the package and reopen an existing project.

Prepare a Flathub submission in parallel after the package passes review. Show the website download and Flathub separately, and list Flathub as available once the listing is accepted. Repository installs receive updates through Flatpak. For the direct-download channel, document manual bundle updates until there is a configured repository. If a separate package repository is needed, offer a signed repository and a `.flatpakref` from the download page. Treat AppImage and APT as separate channels with their existing update paths.

## Initial macOS distribution

Keep the Universal DMG available for opted-in testers on Intel and Apple Silicon. The usual Mac entry point can remain Studio in the browser until a Developer ID–signed, notarized public desktop package is ready. Consider a Homebrew Cask for the same verified public package once available. Homebrew remains an installation channel and macOS applies its usual verification to the installed app.

## Checks

Reproducible builds, native shortcuts, accessibility, drag/drop, export files, file-open, large documents, crash/restore, OS theme, network loss, update integrity, security. A Linux build alone does not demonstrate Windows/macOS parity.
