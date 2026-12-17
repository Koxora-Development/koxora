# Release and publication process

The first stable release requires Product Owner approval and production signing and hosting configuration. Share the signed desktop packages with reviewers through the GitHub draft.

## Prepare and review a candidate

1. Merge the reviewed source changes and the stable version bump into protected `main`. Keep the root and app manifests, Tauri configuration and Rust crate version aligned. The Windows Installer version must fit the MSI version limits.
2. Run **Prepare release candidate** on `main` with that full source commit and its version, such as `0.1.0`. Choose `linux` to stage the x64 AppImage, DEB, signed AppImage updater payload, signed APT repository and Studio web build. Choose `full` to include the x64 EXE and MSI, Universal DMG and their signed updater payloads. Once a stable release includes Windows or macOS installers, continue with the full profile to keep those downloads and update channels active. Release notes come from merged PRs through [.github/release.yml](../../.github/release.yml), using the previous published stable tag when available.
3. Review the draft notes and the candidate summary. Test the actual packages and the web build for the supported targets. In **Help → License and source code**, verify the [MPL-2.0 text](../../LICENSE) is available offline and the GitHub link opens the exact public source commit of the candidate. Verify the SHA-256 manifest and review the test, project compatibility, security, license and signing evidence. Confirm the open release decisions in [decisions](../decisions.md) before the first public release.
4. Run **Publish approved release** on `main` with the reviewed draft tag, numeric release ID and candidate manifest SHA-256. The GitHub environment `release-production` prompts the Product Owner for approval. The workflow re-verifies the approved bytes before publishing the versioned assets and notes. A PR merge, a completed candidate, or a dispatched job awaiting approval leaves publication pending.

GitHub hosts the installer and updater payloads under the stable version tag. The static host serves the signed APT snapshot, desktop feed, Studio build and download catalog. The catalog links only to approved installer files and includes their SHA-256 digests, the APT repository URL and the fingerprint read from its verified public keyring. The changelog uses the same English notes as the GitHub release. Use `enhancement`, `feature`, `bug` or `dependencies` to categorize PRs and `skip-changelog` to omit a PR. Studio's interface retains its localized resources.

## Configure the signing and publication environments

Protect `main` and restrict both environments to it. Add a single deployment branch rule named `main` to `release-signing`. Configure `release-production` with a required Product Owner reviewer, prevent self-review when a separate operator dispatches the workflow, and disable administrator bypass. Enable GitHub immutable releases to protect published installers and tags. Scope each secret to its environment and keep private signing material out of Git and out of the web server.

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
| `release-production` | `KOXORA_PROD_HOST`, `KOXORA_PROD_ROOT` | Restricted SSH account in `user@host` form and its dedicated absolute release root |
| `release-production` | `KOXORA_PROD_SSH_KEY`, `KOXORA_PROD_KNOWN_HOSTS` | Secret SSH key and pinned known-hosts entry for that account |
| `release-production` | `KOXORA_UPDATE_URL`, `KOXORA_APT_INDEX_URL`, `KOXORA_STUDIO_URL`, `KOXORA_RELEASE_NOTES_URL` | Exact public HTTPS URLs used to check the activated feed, APT `InRelease`, Studio index and changelog |
| `release-production` | `KOXORA_PUBLISH_ENABLED=yes` | Enables publication after hosting and reviewer protections are ready |

Set `RELEASE_UPDATER_ENDPOINT` and `KOXORA_UPDATE_URL` to the same public HTTPS feed URL. Point each static web route at the corresponding path under the release root's `current` symlink. This layout uses a dedicated Linux release directory with a writable SSH account and a read-only web server. Configure cache revalidation for the mutable entry points and serve the catalog as `application/json`.

The `linux` profile needs the Tauri updater signing key and APT archive signing subkey. Configure the Windows and Apple signing settings when preparing a `full` candidate. Set `KOXORA_APT_INDEX_URL` to the canonical HTTPS `dists/stable/InRelease` URL on `koxora.app` or one of its subdomains. The same repository directory must serve `koxora-archive-keyring.gpg`. Publish the primary fingerprint through a second trusted project channel for installation verification.

Generate the Tauri updater key pair on a trusted machine with `pnpm --filter @koxora/studio-desktop exec tauri signer generate --write-keys /secure/path/koxora-updater.key`. Keep a secure backup of the private key and its password. Put the contents of the private key file and its password in the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets. Put the contents of the matching public key file in the `RELEASE_UPDATER_PUBLIC_KEY` variable. For APT, keep the archive primary key offline and provide the workflow with the exported signing subkey and the archive primary fingerprint. GitHub sends the optional APT passphrase to GPG over standard input.

| Route | File or directory under `current` |
| --- | --- |
| Desktop update endpoint | `desktop/latest.json` |
| APT repository base URL | `apt/` |
| Studio web root for `studio.koxora.app` | `studio/` |
| `https://koxora.app/release-notes.json` | `website/release-notes.json` |

The private website repository supplies the download-page change. Once that code and the catalog route are deployed, each approved stable release updates the changelog automatically. The website deployment and any cloud API deployments have their own release processes.

## Check the signing settings

Select `validate_only` when running **Prepare release candidate** with the candidate commit and version to stop after the signing configuration check. The job summary lists missing variables and secrets and invalid formats for the public settings it can validate. GitHub passes only a presence flag for each secret. Leave `validate_only` unchecked to continue from a passing check to the draft and signed builds. The builds still verify the actual credentials and signatures.

## Verify and recover

The publisher verifies the candidate asset digests and the exact Git tag, then checks the public files before switching the static snapshot. It retains earlier APT package and by-hash files and hashed Studio assets so clients with older metadata can finish loading. If a static URL fails validation, the publisher restores the previous static snapshot. The verified GitHub release remains available and the same approved candidate can be retried after resolving the hosting issue.

See [Desktop updates](desktop-updates.md) for installing and testing signed updates, including project backups for a migration.
