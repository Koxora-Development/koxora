#!/usr/bin/env bash
# Exercise the release signer with an isolated, disposable CI key. This
# public key and package must never be published as a Koxora release.
set -euo pipefail
[[ $# == 2 ]]
export GNUPGHOME
GNUPGHOME=$(mktemp -d)
trap 'gpgconf --kill gpg-agent || true; rm -rf -- "$GNUPGHOME"' EXIT
scripts=$(dirname -- "$0")
export RELEASE_FLATPAK_GPG_PASSPHRASE='disposable rehearsal'
keygen=(gpg --batch --pinentry-mode loopback --passphrase "$RELEASE_FLATPAK_GPG_PASSPHRASE")
"${keygen[@]}" --quick-generate-key 'Flatpak CI <ci@example.invalid>' rsa2048 cert 1d
fingerprint=$(gpg --batch --list-keys --with-colons | awk -F: '$1=="fpr" { print $10 }')
"${keygen[@]}" --quick-add-key "$fingerprint" rsa2048 sign 1d
export RELEASE_FLATPAK_GPG_FINGERPRINT=$fingerprint
export RELEASE_FLATPAK_GPG_PRIVATE_KEY_BASE64
RELEASE_FLATPAK_GPG_PRIVATE_KEY_BASE64=$("${keygen[@]}" --export-secret-subkeys "$fingerprint" | base64 -w0)
bash "$scripts/build-flatpak.sh" "$1" "$2"
unset RELEASE_FLATPAK_GPG_PRIVATE_KEY_BASE64
version=$(jq -er .version "$scripts/../../apps/studio-desktop/src-tauri/tauri.conf.json")
if bash "$scripts/verify-flatpak.sh" "$2" "$2.gpg" "$fingerprint" "$version"0; then
  echo 'An older signed bundle passed verification for another version.' >&2
  exit 1
fi
"${keygen[@]}" --quick-generate-key 'Untrusted CI <other@example.invalid>' rsa2048 sign 1d
other=$(gpg --batch --list-keys --with-colons other@example.invalid | awk -F: '$1=="fpr" { print $10 }')
gpg --batch --export "$other" > "$GNUPGHOME/other.gpg"
# A valid outer signature from an unrelated signer must not mask a mismatch
# with the signing key of the embedded commit.
cp "$2" "$GNUPGHOME/wrong.flatpak"
"${keygen[@]}" --armor --local-user "$other" --detach-sign "$GNUPGHOME/wrong.flatpak"
if bash "$scripts/verify-flatpak.sh" "$GNUPGHOME/wrong.flatpak" "$GNUPGHOME/other.gpg" "$other" "$version"; then
  echo 'The signed Flatpak passed verification with an unrelated key.' >&2
  exit 1
fi
if bash "$scripts/verify-flatpak.sh" "$2" "$GNUPGHOME/other.gpg" "$other" "$version"; then
  echo 'The detached Flatpak signature passed verification with an unrelated key.' >&2
  exit 1
fi
