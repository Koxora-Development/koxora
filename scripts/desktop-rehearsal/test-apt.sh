#!/usr/bin/env bash
set -euo pipefail
umask 022

if [[ $# != 2 ]]; then
  printf 'Usage: %s VERSION_A_DEB VERSION_B_DEB\n' "$0" >&2
  exit 2
fi

for package in "$@"; do
  if [[ $package != /* || $package != *.deb || ! -f $package ]]; then
    printf 'Expected an absolute DEB path: %s\n' "$package" >&2
    exit 2
  fi
  if [[ $(dpkg-deb --field "$package" Package) != koxora || $(dpkg-deb --field "$package" Architecture) != amd64 ]]; then
    printf 'Expected Package=koxora and Architecture=amd64: %s\n' "$package" >&2
    exit 2
  fi
done

version_a=$(dpkg-deb --field "$1" Version)
version_b=$(dpkg-deb --field "$2" Version)
if ! dpkg --compare-versions "$version_a" lt "$version_b"; then
  printf 'Expected ascending Debian versions, got %s and %s\n' "$version_a" "$version_b" >&2
  exit 2
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/koxora-apt-rehearsal.XXXXXX")
key_home="$scratch/gnupg"
sources="$scratch/sources"
cleanup() {
  gpgconf --homedir "$key_home" --kill gpg-agent >/dev/null 2>&1 || true
  rm -rf -- "$scratch"
}
trap cleanup EXIT
mkdir -m 700 -- "$key_home"
mkdir -- "$sources"
mkdir -m 700 -- "$scratch/docker"
# Empty registry entries also keep Docker from autodetecting a host credential helper.
printf '%s\n' '{"auths":{"https://index.docker.io/v1/":{},"public.ecr.aws":{}}}' \
  > "$scratch/docker/config.json"
docker_client=(docker --config "$scratch/docker")
gpg --homedir "$key_home" --batch --pinentry-mode loopback --passphrase '' \
  --quick-generate-key 'Koxora APT rehearsal <test@example.invalid>' ed25519 sign 0
fingerprint=$(gpg --homedir "$key_home" --batch --with-colons --list-keys | awk -F: '$1 == "fpr" && !seen { print $10; seen = 1 }')

python3 "$script_dir/../build-apt-repository.py" --output "$sources/initial" \
  --signing-key "$fingerprint" --gpg-home "$key_home" "$1"
python3 "$script_dir/../build-apt-repository.py" --output "$sources/upgrade" \
  --signing-key "$fingerprint" --gpg-home "$key_home" "$1" "$2"
cp -a -- "$sources/upgrade" "$sources/damaged"
archive_b="pool/main/k/koxora/koxora_${version_b#*:}_amd64.deb"
python3 - "$sources/damaged/$archive_b" <<'PY'
import sys

with open(sys.argv[1], "r+b") as package:
    # Keep the size intact so APT must detect a mismatch against the signed digest.
    package.seek(-1, 2)
    original = package.read(1)
    package.seek(-1, 2)
    package.write(bytes([original[0] ^ 1]))
PY

prepare_image() {
  local image=$1
  if [[ $("${docker_client[@]}" image inspect --format '{{.Os}}/{{.Architecture}}' "$image" 2>/dev/null) == linux/amd64 ]]; then
    return 0
  fi
  "${docker_client[@]}" pull --platform linux/amd64 "$image"
}

rehearse_in() {
  local image=$1
  if ! prepare_image "$image"; then
    image="public.ecr.aws/docker/library/$image"
    printf 'Trying the public ECR mirror %s\n' "$image" >&2
    prepare_image "$image" || return 1
  fi
  printf 'Testing the signed APT source in %s\n' "$image"
  "${docker_client[@]}" run --rm -i --pull=never --platform linux/amd64 \
    --mount "type=bind,source=$sources,target=/rehearsal,readonly" \
    "$image" bash -s -- "$version_a" "$version_b" "$archive_b" <<'BASH'
set -euo pipefail
export LC_ALL=C DEBIAN_FRONTEND=noninteractive

version_a=$1
version_b=$2
archive_a="pool/main/k/koxora/koxora_${version_a#*:}_amd64.deb"
archive_b=$3
binary=/usr/bin/koxora-desktop
source_file=/etc/apt/sources.list.d/koxora-rehearsal.sources
keyring=/etc/apt/keyrings/koxora-rehearsal.gpg
install -Dm644 /rehearsal/initial/koxora-archive-keyring.gpg "$keyring"

use_repository() {
  cat > "$source_file" <<EOF
Types: deb
URIs: file:/rehearsal/$1
Suites: stable
Components: main
Architectures: amd64
Signed-By: $keyring
EOF
}

refresh_koxora_source() {
  apt-get -o APT::Update::Error-Mode=any -o APT::Get::List-Cleanup=false \
    -o "Dir::Etc::sourcelist=$source_file" -o Dir::Etc::sourceparts=- update
}

assert_installed() {
  local expected=$1 archive=$2 status extracted expected_binary installed_binary
  status=$(dpkg-query -W -f='${db:Status-Status} ${Version}' koxora)
  if [[ $status != "installed $expected" || ! -x $binary ]]; then
    printf 'Expected installed Koxora %s with an executable, got %s\n' "$expected" "$status" >&2
    exit 1
  fi
  extracted=$(mktemp -d)
  dpkg-deb --extract "$archive" "$extracted"
  expected_binary=$(sha256sum < "$extracted$binary")
  rm -rf -- "$extracted"
  installed_binary=$(sha256sum < "$binary")
  if [[ $installed_binary != "$expected_binary" ]]; then
    printf 'Installed executable differs from the Koxora %s DEB\n' "$expected" >&2
    exit 1
  fi
  printf 'Verified installed Koxora %s and its executable\n' "$expected"
}

use_repository initial
apt_fetch=(apt-get -o Acquire::http::No-Cache=true -o Acquire::https::No-Cache=true)
# A distribution mirror can rotate a package between refreshing its index and downloading it.
for attempt in 1 2 3 4; do
  if "${apt_fetch[@]}" -o APT::Update::Error-Mode=any update &&
    "${apt_fetch[@]}" --download-only install --yes koxora; then
    break
  fi
  if [[ $attempt == 4 ]]; then
    printf 'Could not refresh the signed indexes and download Koxora and its dependencies\n' >&2
    exit 1
  fi
  sleep "$((attempt * 5))"
done
apt-get install --yes koxora
assert_installed "$version_a" "/rehearsal/initial/$archive_a"

use_repository damaged
refresh_koxora_source
if apt-get --only-upgrade install --yes koxora > /tmp/apt-damaged.log 2>&1; then
  cat /tmp/apt-damaged.log
  printf 'APT accepted a modified package\n' >&2
  exit 1
fi
cat /tmp/apt-damaged.log
grep -Fq 'Hash Sum mismatch' /tmp/apt-damaged.log
grep -Fq "file:/rehearsal/damaged/$archive_b" /tmp/apt-damaged.log
assert_installed "$version_a" "/rehearsal/initial/$archive_a"

use_repository upgrade
refresh_koxora_source
apt-get --only-upgrade install --yes koxora
assert_installed "$version_b" "/rehearsal/upgrade/$archive_b"
BASH
}

result=0
for image in ubuntu:24.04 debian:13; do
  if ! rehearse_in "$image"; then
    printf 'APT rehearsal failed in %s\n' "$image" >&2
    result=1
  fi
done
exit "$result"
