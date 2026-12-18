#!/usr/bin/env bash
# Verify the signed commit actually carried by the single-file download.
set -euo pipefail
[[ $# == 4 && $4 =~ ^[0-9]+[.][0-9]+[.][0-9]+$ && -s $1 && -s $1.asc && -s $2 && $3 =~ ^[A-Fa-f0-9]{40}$ ]]
bundle=$1
key=$2
expected=${3^^}
ref=app/app.koxora.studio/x86_64/stable
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export LC_ALL=C
mkdir -m 700 "$work/gpg"
fingerprints=$(gpg --batch --homedir "$work/gpg" --with-colons --show-keys "$key" |
  awk -F: '$1=="pub" { primary=1 } $1=="fpr" && primary { print $10; primary=0 }')
if [[ $fingerprints != "$expected" ]]; then
  echo 'The Flatpak keyring must contain exactly the expected primary key.' >&2
  exit 1
fi
gpgv --keyring "$(realpath "$key")" "$bundle.asc" "$bundle"
ostree init --mode=archive-z2 --repo="$work/source"
flatpak build-import-bundle "$work/source" "$bundle"
test "$(ostree refs --repo="$work/source")" = "$ref"
ostree fsck --repo="$work/source"
# pull-local fails closed on unsigned commits and unknown or expired keys.
ostree init --mode=archive-z2 --repo="$work/trusted"
ostree remote add --repo="$work/trusted" --gpg-import="$key" koxora "file://$work/source"
ostree pull-local --repo="$work/trusted" --remote=koxora --gpg-verify "$work/source" "$ref"
# The filename can be changed independently of the signed OSTree commit.
ostree cat --repo="$work/trusted" "koxora:$ref" /files/share/metainfo/app.koxora.studio.metainfo.xml |
  python3 -c '
import sys
import xml.etree.ElementTree as ET

component = ET.parse(sys.stdin.buffer).getroot()
release = component.find("releases/release")
if (component.findtext("id") != "app.koxora.studio" or
        component.findtext("name") != "Koxora Studio" or
        release is None or release.get("type") != "stable" or
        release.get("version") != sys.argv[1]):
    sys.exit("The signed Flatpak does not match the requested stable Studio release.")
' "$4"
