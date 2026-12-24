# Release and publication process

Every publication requires Product Owner approval. Share the staged packages with reviewers through the GitHub draft. [Release v0.4.0](https://github.com/Koxora-Development/koxora/releases/tag/v0.4.0) is immutable and uses `linux-with-tests`. See the [Code signing policy](../../CODE_SIGNING.md) for user verification and the status of each platform.

## Prepare and review a candidate

1. Merge the reviewed source changes and the stable version bump into protected `main`. Keep the root and app manifests, Tauri configuration and Rust crate version aligned. The Windows Installer version must fit the MSI version limits.
2. Run **Prepare release candidate** on `main` with that full source commit and its version, such as `0.4.1`. The default `linux-with-tests` profile adds the three [test downloads](#public-test-downloads) to the Linux release. Choose `linux` to stage the x64 AppImage, DEB, signed AppImage updater payload, signed APT repository and Studio web build. Choose `full` to include the x64 EXE and MSI, Universal DMG and their signed updater payloads. Once a stable release includes signed Windows or macOS installers, continue with the full profile to keep those downloads and update channels active. Optional release highlights in `.github/release-notes/VERSION.md` are read from the verified source before the automatic changelog. Keep each entry on one line of at most 500 characters. The changelog comes from merged PRs through [.github/release.yml](../../.github/release.yml), using the previous published stable tag when available.
3. Review the draft notes and the candidate summary. Test the actual packages and the web build for the supported targets. In **Help → License and source code**, verify the [MPL-2.0 text](../../LICENSE) is available offline and the GitHub link opens the exact public source commit of the candidate. Verify the SHA-256 manifest and review the test, project compatibility, security, license and signing evidence. Review [O-013](../decisions.md) for new channels. Include the line `Code signing policy — https://github.com/Koxora-Development/koxora/blob/main/CODE_SIGNING.md` in future release highlights. Use a plain URL because the website displays changelog lines as text. Verify the link on the GitHub draft before signing.
4. Run **Sign reviewed Flatpak** on protected `main` with the reviewed draft tag, numeric release ID and SHA-256 of `candidate.json`. Compare the source, manifest and OSTree commit in the job summary with the candidate before approving this signing job in `release-production`. Review the signed files and record the artifact ID and checksums for deployment.
5. Run **Publish approved release** on `main` with the reviewed draft tag, numeric release ID and candidate manifest SHA-256. The GitHub environment `release-production` prompts the Product Owner for approval. The workflow verifies the approved bytes, records an attestation of the manifest and then publishes the versioned assets and notes on GitHub.

GitHub hosts the installer and updater payloads, signed APT archive, Studio build and release notes under the stable version tag. Use `enhancement`, `feature`, `bug` or `dependencies` to categorize PRs and `skip-changelog` to omit a PR. Studio's interface retains its localized resources. Operator documentation is maintained in the [private website repository](https://github.com/Koxora-Development/koxora-website).

### Public test downloads

Use the default `linux-with-tests` profile for signed Linux delivery plus three unsigned test downloads. The read-only Desktop workflow checks out the same approved source commit. It receives no signing credentials. The candidate workflow collects its test artifacts from that run only after verifying the signed Linux assets. It requires exactly these names, where VERSION matches the candidate.

- `Koxora_VERSION_test_x64.exe` and `Koxora_VERSION_test_x64.msi` for Windows
- `Koxora_VERSION_test_universal.dmg` for Apple Silicon and Intel, without Developer ID signing or notarization


The MSI setup wizard uses English. Both Windows installers include the same Studio languages. Select a language at first launch or later in **File → Settings → General → Language**. An explicit choice survives offline restarts.

The public release notes identify manual test builds. Their bytes, sizes and SHA-256 digests are part of the reviewed manifest and attestation. The only updater in this profile is the signed x64 AppImage. The APT snapshot still contains the DEB alone. Keep the existing full release profile for signed Windows and macOS updates. Neither Linux profile can supersede an existing signed Windows or macOS release.

Before publishing, install the matching website release verifier and download UI. The older verifier rejects the new profile. After approval, each public file uses `https://github.com/Koxora-Development/koxora/releases/download/vVERSION/FILENAME` without a GitHub login. The publisher checks these URLs without credentials. Before publication the draft and CI artifacts remain private or require sign-in. Test on clean systems with project backups and leave OS protections enabled.

### Standalone Linux runtime check

All three profiles build a temporary Flatpak input from the same x86_64 executable. A read-only job imports and checks the OSTree repository, installs GNOME Platform 50 and launches Studio in its sandbox. It checks the visible version and uses the storage dialog by keyboard. Schema 2 records the SHA-256 of the tested input and its exact OSTree commit in `flatpakInput`. Schema 1 remains readable for older releases.

The temporary `linux-runtime-CANDIDATE_TAG` artifact expires after 30 days or earlier under a stricter retention policy. Preserve the tested input during candidate review. Keep it out of the public release assets. The standalone download is distributed separately through the website.

The [Flatpak signing workflow](../../.github/workflows/flatpak-sign.yml) verifies the draft and the successful runtime build on a separate runner before requesting approval. Restrict `release-production` to the protected `main` branch, require an authorized reviewer and disable administrator bypass. Configure the two public fingerprints as environment variables and the encrypted signing subkey and its dedicated passphrase as environment secrets. Keep the primary key and its passphrase offline. Keep all key material out of Git. The signing step runs the reviewed workflow revision, never the candidate application. Signing and publication share the protected environment. Only the signing step references the two secrets. Review all workflow and script changes before approving either job. Any approved job targeting this environment could be changed to request them.

The signed Actions artifact is named `flatpak-<manifest SHA-256>`. It includes the signed bundle, public certificate, detached signature, repository archive and signed receipt. Preserve this material before artifact expiration. The requested retention is 90 days. The artifact is visible to signed-in users of the public repository. Signing does not promote the draft, change its contents or deploy it. Keep approval for publication separate.

The website distributes the stable Flatpak through the Koxora repository. Check both the single-file installer and the repository install on a clean profile. GNOME Platform 50 needs to be installed or available from a configured runtime source. Only the disposable CI runner adds Flathub to obtain the runtime. Flatpak manages Studio updates. Automatic installation depends on the system software manager. The application does not need network access for updates.

Before recommending wider use, verify first launch, relaunch after `flatpak update app.koxora.studio`, offline reopening, document association and portal open/save on a real desktop, including cancellation and overwriting a file. Back up projects before testing. Compare the version in the window title, Studio header and Settings → Updates against the running package. The browser title and header follow the bundled web version.

### Linux package compatibility

The current amd64 DEB targets Debian-based distributions with glibc 2.39 or newer, OpenSSL 3, GTK 3 and WebKitGTK 4.1. Tauri adds the GTK and WebKit dependencies. The bundle configuration adds the glibc minimum and accepts both OpenSSL package names. Check the actual binary again when the build image or toolchain changes. Use `readelf --version-info` on the extracted executable and compare its required versions with `dpkg-deb --field <package> Depends`.

The published 0.1.0 DEB requires `GLIBC_2.39` but its package metadata lists only GTK and WebKit. APT can therefore offer that file on Debian 12 even though its glibc 2.36 cannot load the program. The new dependency checks apply to future packages. Leave the published release unchanged. The desktop workflow tests a signed local APT index with the built DEB and simulates installation with missing and compatible runtime libraries.

## Windows signing readiness

The SignPath Foundation declined the application. Keep Windows downloads in the unsigned preview channel. The maintainer has tested Studio in a Windows 11 VM and plans to test subsequent versions. Record the installer and results for each candidate separately. The macOS preview has no manual runtime test yet. `RELEASE_WINDOWS_SIGN_COMMAND` is a generic Tauri hook. It provides no SignPath integration or evidence of acceptance.

If a future application is accepted, prepare a separate implementation PR for [#16](https://github.com/Koxora-Development/koxora/issues/16) and [#17](https://github.com/Koxora-Development/koxora/issues/17). Before requesting production signing, verify the following.

1. Recheck the [Foundation conditions](https://signpath.org/terms) and [GitHub integration](https://docs.signpath.io/trusted-build-systems/github) against the terms actually granted. Confirm role holders, MFA, manual approval and the permitted repository, workflow and branch. Review licenses and provenance for bundled components. Publish the confirmed roles, privacy information and required provider attribution in the policy when applicable.
2. Choose the supported platforms explicitly. Today `full` also requires Apple Developer ID signing and notarization. To ship signed Windows packages while macOS remains a preview, first extend the candidate matrix, signing preflight, updater feed, previous-release checks, both candidate verifiers and website catalog together. Test that signed channels cannot silently disappear or revert to previews. Never relabel `_test_` files.
3. Use a protected job, minimal permissions and a reviewed action pinned to a full commit. Bind the request to the exact GitHub Actions artifact ID and run from the approved source. Reject fork, pull request, stale, unexpected or substituted inputs. Keep signing credentials out of build scripts, command arguments, logs and artifacts.
4. Sign and verify the Koxora executable before packaging it. Verify the installed executable as well as both final installers against the expected product, version, publisher, certificate chain and timestamp. Reject a missing approval, wrong signer, invalid result or timeout. Generate Tauri signatures, the feed and candidate hashes only after Authenticode signing. Any later change to the files requires fresh verification and approval.
5. On clean Windows systems test EXE and MSI separately, including startup, file associations, same-format updates, rejection of tampered payloads and uninstall. Confirm that project files survive. Record the evidence with the candidate. Keep the existing Flatpak signing, publication and deployment approvals separate.

## Configure the signing and publication environments

Protect `main` and restrict both environments to it. Add a single branch rule named `main` to each environment. Configure `release-production` with a required Product Owner reviewer, prevent self-review when a separate operator dispatches the workflow, and disable administrator bypass. Enable [GitHub immutable releases](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/establish-provenance-and-integrity/prevent-release-changes) before publishing to protect the release assets and tag. Scope each credential to the environment listed below. Keep all private signing material outside Git.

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
| `release-production` | `RELEASE_FLATPAK_GPG_FINGERPRINT`, `RELEASE_FLATPAK_SIGNING_SUBKEY` | Environment variables for the primary and active subkey fingerprints, each 40 uppercase hexadecimal digits |
| `release-production` | `FLATPAK_SIGNING_SUBKEY_B64`, `FLATPAK_SIGNING_PASSPHRASE` | Environment secrets for the encrypted signing subkey export in single-line Base64 and its dedicated single-line passphrase |
| `release-production` | `KOXORA_PUBLISH_ENABLED=yes` | Enables the GitHub publication workflow after reviewer protection is ready |

Every profile needs the Tauri updater signing key and the separate APT signing subkey. Configure the Windows and Apple signing settings when preparing a `full` candidate. Set `RELEASE_UPDATER_ENDPOINT` to the canonical public HTTPS `latest.json` URL and publish the APT primary fingerprint through a second trusted project channel for installation verification.

Generate the Tauri updater key pair on a trusted machine with `pnpm --filter @koxora/studio-desktop exec tauri signer generate --write-keys /secure/path/koxora-updater.key`. Keep a secure backup of the private key and its password. Put the contents of the private key file and its password in the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets. Put the contents of the matching public key file in the `RELEASE_UPDATER_PUBLIC_KEY` variable. For APT, keep the archive primary key offline and provide the workflow with the exported signing subkey and the archive primary fingerprint. GitHub sends the optional APT passphrase to GPG over standard input.

## Check the signing settings

Select `validate_only` when running **Prepare release candidate** with the candidate commit and version to stop after the signing configuration check. The job summary lists missing variables and secrets and invalid formats for the public settings it can validate. GitHub passes only a presence flag for each secret. Leave `validate_only` unchecked to continue from a passing check to the draft and signed builds. The builds still verify the actual credentials and signatures.

## Verify publication approval

The protected publisher verifies the candidate manifest and file digests against GitHub's uploaded asset inventory. It checks the APT index signature and compares the DEB in the archive with the uploaded installer. It attests the unchanged `candidate.json` with the GitHub predicate type `https://koxora.app/attestations/release-approval/v1` before making the draft public. The predicate records `candidateTag`, `releaseId`, `releaseTag`, `sourceCommit`, and `manifestSha256`. GitHub stores the attestation separately from the release assets.

A consumer can verify the manifest's GitHub artifact attestation and require the signer `Koxora-Development/koxora/.github/workflows/release-promote.yml` from `refs/heads/main` on a GitHub-hosted runner. Match the predicate fields to the release and the manifest under review. The publisher checks the stable Git tag and exact public asset bytes after publication. If a GitHub download check fails after the release became public, rerun with the same reviewed draft tag, ID and manifest digest after correcting the issue.

See [Desktop updates](desktop-updates.md) for installing and testing signed updates, including project backups for a migration.
