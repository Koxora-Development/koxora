# Desktop updates

In [v0.2.0](../../CODE_SIGNING.md) only the Linux x86_64 AppImage uses the signed desktop updater. Debian installations use APT and Flatpak installations use Koxora's signed repository through Flatpak. The Windows EXE and MSI and the macOS DMG are unsigned previews that require manual installation. The web edition receives updates through normal web deployment and service-worker activation. This implements the desktop side of SITE-006 and uses the artifact signing and verification contracts in SITE-004 and OPS-002.

In a desktop build configured with a release feed, open **Settings → Updates** to check manually or enable checking when Studio starts. Starting Studio with the default preference leaves the update feed untouched. Install and restart is an explicit action. Studio saves pending project changes before it installs the update.

Existing direct-update packages start receiving updates after one manual installation of a release with a configured updater. Existing Debian users can add the APT source and upgrade their installed `koxora` package.

## Prepare signed desktop update artifacts

The table and example below describe the `full` profile, including the future signed Windows and macOS channels. Configure the updater in a release-only Tauri overlay. Supply the public key from the release signing key pair and use the controlled HTTPS manifest endpoint. The checked-in configuration has an empty key and endpoint list for development builds.

```json
{
  "bundle": {
    "createUpdaterArtifacts": true
  },
  "plugins": {
    "updater": {
      "pubkey": "RELEASE_SIGNING_PUBLIC_KEY",
      "endpoints": ["https://downloads.example.invalid/desktop/latest.json"],
      "requireSignedVersion": true
    }
  }
}
```

Provide `TAURI_SIGNING_PRIVATE_KEY` and its password to the release builder through the deployment secret store. The desktop binary embeds the public key only. Build each platform on its supported host with the overlay passed to Tauri through `--config`. Use the version recorded by the signed release artifact.

| Platform                      | Tauri target and bundles                       | Update payload                     |
| ----------------------------- | ---------------------------------------------- | ---------------------------------- |
| Linux x86_64                  | `x86_64-unknown-linux-gnu` with `deb,appimage` | `.AppImage` and `.sig`             |
| Windows x86_64 (EXE)          | `x86_64-pc-windows-msvc` with `nsis`           | NSIS `.exe` and `.sig`             |
| Windows x86_64 (MSI)          | `x86_64-pc-windows-msvc` with `msi`            | MSI `.msi` and `.sig`              |
| macOS Intel and Apple Silicon | `universal-apple-darwin` with `app,dmg`        | Universal `.app.tar.gz` and `.sig` |

Use the signed payloads produced by Tauri to stage the manifest. Keep the filenames from the signed build and use the same public key as the release overlay. Verify both architectures in the macOS app before using its universal archive for both manifest entries.

```sh
node scripts/build-desktop-update-feed.mjs \
  --version 0.2.0 \
  --base-url https://downloads.example.invalid/desktop/v0.2.0/ \
  --public-key path/to/koxora.pub \
  --appimage path/to/Koxora.AppImage \
  --nsis path/to/Koxora-setup.exe \
  --msi path/to/Koxora.msi \
  --mac path/to/Koxora.app.tar.gz > latest.json
```

Publish the payloads before switching the HTTPS manifest to the new version. The updater verifies payload signatures and the signed release version before installation. It only uses the feed compiled into the desktop build. The [release workflow](release-process.md) builds the signed payloads, verifies the feed and publishes an approved stable release on GitHub. Server activation is a separate step. Windows updates keep the installed package type.

## Prepare a signed APT repository

The Linux CI build produces the `koxora` amd64 Debian package. On a Debian-family staging system with Python 3, `dpkg-dev` and GnuPG, provide the packages and the fingerprint of an existing archive signing key.

```sh
python3 scripts/build-apt-repository.py \
  --output /path/to/new-apt-staging-directory \
  --signing-key FULL_GPG_FINGERPRINT \
  path/to/Koxora_0.2.0_amd64.deb
```

The staged output contains the package pool, signed `dists/stable/InRelease` metadata and the public `koxora-archive-keyring.gpg`. Publish each complete repository tree as a unit over HTTPS and retain the packages referenced by previously published metadata. Use a deb822 source like [the example](../../deploy/apt/koxora.sources.example) and scope trust to the Koxora archive key. Verify its fingerprint from the release operator before installing it.

```sh
sudo install -Dm644 koxora-archive-keyring.gpg /etc/apt/keyrings/koxora-archive-keyring.gpg
sudo install -Dm644 koxora.sources /etc/apt/sources.list.d/koxora.sources
sudo apt update
sudo apt install koxora
```

After adding the source, users receive newer Koxora packages through their usual `apt upgrade` workflow. APT verifies repository metadata and package digests. The desktop application's installer command is reserved for its direct-update package types.

## Rehearse a signed update

Run the [Signed desktop update rehearsal](../../.github/workflows/desktop-update-rehearsal.yml) on disposable GitHub runners. It builds versions 0.1.1 and 0.1.2 with temporary signing keys and an HTTPS update feed bound to the runner. It checks that the installed app rejects a modified payload, downloads the signed update, restarts on the new version and reopens the edited project. The Windows jobs test the EXE and MSI separately. The MSI job verifies Open With registration and checks that installation and removal preserve the existing default handler. The Linux job also installs the first DEB by package name and upgrades it through a temporary GPG-signed APT repository in clean Ubuntu and Debian containers.

The test packages embed the runner's loopback endpoint. They stay on the runner for the duration of the test.
