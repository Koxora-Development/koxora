# Release and publication process

Every publication requires Product Owner approval. Share the staged packages with reviewers through the GitHub draft. Release v0.1.0 is immutable and contains Linux packages only.

## Prepare and review a candidate

1. Merge the reviewed source changes and the stable version bump into protected `main`. Keep the root and app manifests, Tauri configuration and Rust crate version aligned. The Windows Installer version must fit the MSI version limits.
2. Run **Prepare release candidate** on `main` with that full source commit and its version, such as `0.1.0`. The default `linux-with-tests` profile adds the three [test downloads](#public-test-downloads) to the Linux release. Choose `linux` to stage the x64 AppImage, DEB, signed standalone Flatpak, signed AppImage updater payload, signed APT repository and Studio web build. Choose `full` to include the x64 EXE and MSI, Universal DMG and their signed updater payloads. Once a stable release includes signed Windows or macOS installers, continue with the full profile to keep those downloads and update channels active. Release notes come from merged PRs through [.github/release.yml](../../.github/release.yml), using the previous published stable tag when available.
3. Review the draft notes and the candidate summary. Test the actual packages and the web build for the supported targets. In **Help → License and source code**, verify the [MPL-2.0 text](../../LICENSE) is available offline and the GitHub link opens the exact public source commit of the candidate. Verify the SHA-256 manifest and review the test, project compatibility, security, license and signing evidence. Confirm the open release decisions in [decisions](../decisions.md) before the first public release.
4. Run **Publish approved release** on `main` with the reviewed draft tag, numeric release ID and candidate manifest SHA-256. The GitHub environment `release-production` prompts the Product Owner for approval. The workflow verifies the approved bytes, records an attestation of the manifest and then publishes the versioned assets and notes on GitHub.

GitHub hosts the installer and updater payloads, signed APT archive, Studio build and release notes under the stable version tag. Use `enhancement`, `feature`, `bug` or `dependencies` to categorize PRs and `skip-changelog` to omit a PR. Studio's interface retains its localized resources. Operator documentation is maintained in the [private website repository](https://github.com/Koxora-Development/koxora-website).

### Public test downloads

Use the default `linux-with-tests` profile for signed Linux delivery plus three unsigned test downloads. The read-only Desktop workflow checks out the same approved source commit. It receives no signing credentials. The candidate workflow collects its test artifacts from that run only after verifying the signed Linux assets. It requires exactly these names, where VERSION matches the candidate.

- `Koxora_VERSION_test_x64.exe` and `Koxora_VERSION_test_x64.msi` for Windows
- `Koxora_VERSION_test_universal.dmg` for Apple Silicon and Intel, without Developer ID signing or notarization


The MSI setup wizard uses English. Both Windows installers include the same Studio languages. Select a language at first launch or later in **Edit → Settings → General → Language**. An explicit choice survives offline restarts.

The public release notes identify manual test builds. Their bytes, sizes and SHA-256 digests are part of the reviewed manifest and attestation. The only updater in this profile is the signed x64 AppImage. The APT snapshot still contains the DEB alone. Keep the existing full release profile for signed Windows and macOS updates. Neither Linux profile can supersede an existing signed Windows or macOS release.

Before publishing, install the matching website release verifier and download UI. The older verifier rejects the new profile. After approval, each public file uses `https://github.com/Koxora-Development/koxora/releases/download/vVERSION/FILENAME` without a GitHub login. The publisher checks these URLs without credentials. Before publication the draft and CI artifacts remain private or require sign-in. Test on clean systems with project backups and leave OS protections enabled.

### Signed standalone Flatpak

All three profiles require `Koxora_VERSION_x86_64.flatpak`, its detached signature `.flatpak.asc` and the matching binary public key `.flatpak.gpg`. A separate OpenPGP signing subkey signs the OSTree commit on `app/app.koxora.studio/x86_64/stable`. The app, launcher and AppStream entry use the regular release version. A fresh import verifies the pinned primary fingerprint, signed ref and release version. An isolated runner checks the exact draft bytes, installs the package, launches it under Xvfb and confirms the first storage dialog by keyboard. Promotion repeats the signature check before attestation. The approved schema 2 manifest covers all three files and the primary fingerprint. The verifier retains schema 1 support for prior releases without Flatpak.

Use a separate key pair from APT. Keep the primary key offline. Export only the signing subkey with its primary public certificate. Use a single-line base64 encoding of that export in the protected signing environment. Publish the primary fingerprint independently so users can verify it before installation. If the key is missing or incorrect, stop preparation. Never use a rehearsal key in a release.

For local verification on x86_64 Linux install Flatpak, OSTree, AppStream, desktop-file-utils, GnuPG, gpgv, jq and the normal Tauri prerequisites. Run from the repository root. This rehearsal uses a disposable, short-lived signing key, checks rejection of an unrelated key and a mismatched release version, then removes the secret material.

```sh
pnpm --filter @koxora/studio-desktop exec tauri build --target x86_64-unknown-linux-gnu --no-bundle --ci -- --locked
bash scripts/release/rehearse-flatpak.sh apps/studio-desktop/src-tauri/target/x86_64-unknown-linux-gnu/release/koxora-desktop rehearsal.flatpak
gpgv --keyring "$PWD/rehearsal.flatpak.gpg" ./rehearsal.flatpak.asc ./rehearsal.flatpak
flatpak install --user --bundle ./rehearsal.flatpak
flatpak run --user app.koxora.studio//stable
```

Verify the detached signature with the scoped public key before installation. Flatpak uses the embedded public key to verify the OSTree commit. Passing an additional `--gpg-file` can crash Flatpak 1.16.6 on Debian 13 after installation.

Use a disposable profile for the rehearsal. The standalone release targets GNOME Platform 50, which Flatpak can obtain from Flathub. Koxora needs no store listing to sign or distribute the app. Updates are manual until a repository exists. The build grants Wayland, fallback X11, shared IPC and DRI. It uses portal-selected files without a home, host filesystem or network grant. Flatpak uses its own XDG storage and single-instance service. The earlier preview used a different branch with the same application ID. Back up projects before switching and avoid running both branches together.

Before recommending wider use, verify first launch, relaunch after a manual bundle update, offline reopening, document association and portal open/save on a real desktop, including cancellation and overwriting a file. Back up projects before testing. Compare the version in the window title, Studio header and Settings → Updates against the running package. The browser title and header follow the bundled web version.

### Linux package compatibility

The current amd64 DEB targets Debian-based distributions with glibc 2.39 or newer, OpenSSL 3, GTK 3 and WebKitGTK 4.1. Tauri adds the GTK and WebKit dependencies. The bundle configuration adds the glibc minimum and accepts both OpenSSL package names. Check the actual binary again when the build image or toolchain changes. Use `readelf --version-info` on the extracted executable and compare its required versions with `dpkg-deb --field <package> Depends`.

The published 0.1.0 DEB requires `GLIBC_2.39` but its package metadata lists only GTK and WebKit. APT can therefore offer that file on Debian 12 even though its glibc 2.36 cannot load the program. The new dependency checks apply to future packages. Leave the published release unchanged. The desktop workflow tests a signed local APT index with the built DEB and simulates installation with missing and compatible runtime libraries.

## Configure the signing and publication environments

Protect `main` and restrict both environments to it. Add a single branch rule named `main` to each environment. Configure `release-production` with a required Product Owner reviewer, prevent self-review when a separate operator dispatches the workflow, and disable administrator bypass. Enable [GitHub immutable releases](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/establish-provenance-and-integrity/prevent-release-changes) before publishing to protect the release assets and tag. Scope each signing secret to `release-signing` and keep private signing material outside Git.

| Environment | Setting | Purpose |
| --- | --- | --- |
| `release-signing` | `RELEASE_UPDATER_ENDPOINT`, `RELEASE_UPDATER_PUBLIC_KEY` | Public HTTPS feed and updater verification key compiled into the desktop build |
| `release-signing` | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secret key and password used to sign desktop updater payloads |
| `release-signing` | `RELEASE_WINDOWS_SIGN_COMMAND` | Trusted Tauri signer as JSON with `cmd` and `args`. Pass the installer through one `%1` argument and produce a timestamped Authenticode signature |
| `release-signing` | `RELEASE_WINDOWS_SIGNING_CREDENTIAL` | Optional secret credential read from the Windows signer's environment. Set it for the selected signing provider without embedding credentials in the command |
| `release-signing` | `RELEASE_APPLE_SIGNING_IDENTITY`, `APPLE_API_KEY`, `APPLE_API_ISSUER` | Developer ID identity and notarization key identifiers |
| `release-signing` | `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_API_KEY_CONTENT` | Developer ID certificate and password, and notarization private key |
| `release-signing` | `RELEASE_APT_GPG_FINGERPRINT`, `RELEASE_APT_GPG_PRIVATE_KEY_BASE64` | Archive key fingerprint and base64 secret signing key export |
| `release-signing` | `RELEASE_APT_GPG_PASSPHRASE` | Optional secret containing the single-line passphrase for a protected archive signing key export |
| `release-signing` | `RELEASE_FLATPAK_GPG_FINGERPRINT` | Full 40-digit primary fingerprint of the independent Flatpak key, as an environment variable |
| `release-signing` | `RELEASE_FLATPAK_GPG_PRIVATE_KEY_BASE64`, `RELEASE_FLATPAK_GPG_PASSPHRASE` | Secret signing subkey export and optional single-line secret passphrase |
| `release-production` | `KOXORA_PUBLISH_ENABLED=yes` | Enables the GitHub publication workflow after reviewer protection is ready |

Every profile needs the Tauri updater signing key and separate APT and Flatpak signing subkeys. Configure the Windows and Apple signing settings when preparing a `full` candidate. Set `RELEASE_UPDATER_ENDPOINT` to the canonical public HTTPS `latest.json` URL and publish the APT primary fingerprint through a second trusted project channel for installation verification.

Generate the Tauri updater key pair on a trusted machine with `pnpm --filter @koxora/studio-desktop exec tauri signer generate --write-keys /secure/path/koxora-updater.key`. Keep a secure backup of the private key and its password. Put the contents of the private key file and its password in the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets. Put the contents of the matching public key file in the `RELEASE_UPDATER_PUBLIC_KEY` variable. For APT, keep the archive primary key offline and provide the workflow with the exported signing subkey and the archive primary fingerprint. GitHub sends the optional APT passphrase to GPG over standard input.

## Check the signing settings

Select `validate_only` when running **Prepare release candidate** with the candidate commit and version to stop after the signing configuration check. The job summary lists missing variables and secrets and invalid formats for the public settings it can validate. GitHub passes only a presence flag for each secret. Leave `validate_only` unchecked to continue from a passing check to the draft and signed builds. The builds still verify the actual credentials and signatures.

## Verify publication approval

The protected publisher verifies the candidate manifest and file digests against GitHub's uploaded asset inventory. It checks the APT index signature and compares the DEB in the archive with the uploaded installer. It attests the unchanged `candidate.json` with the GitHub predicate type `https://koxora.app/attestations/release-approval/v1` before making the draft public. The predicate records `candidateTag`, `releaseId`, `releaseTag`, `sourceCommit`, and `manifestSha256`. GitHub stores the attestation separately from the release assets.

A consumer can verify the manifest's GitHub artifact attestation and require the signer `Koxora-Development/koxora/.github/workflows/release-promote.yml` from `refs/heads/main` on a GitHub-hosted runner. Match the predicate fields to the release and the manifest under review. The publisher checks the stable Git tag and exact public asset bytes after publication. If a GitHub download check fails after the release became public, rerun with the same reviewed draft tag, ID and manifest digest after correcting the issue.

See [Desktop updates](desktop-updates.md) for installing and testing signed updates, including project backups for a migration.
