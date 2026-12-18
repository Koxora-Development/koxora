#!/usr/bin/env bash
# Run only on a disposable GitHub runner. Install in the runner's user profile.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $# == 1 && -s $1 ]]
id=app.koxora.studio
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user --noninteractive --bundle "$1"
flatpak info --user --show-metadata "$id//test"
# Check runtime ABI before starting the actual Tauri application. Keep the
# normal sandbox active and require a mapped window with this build's version.
flatpak run --user --command=sh "$id//test" -ec '
  test -s /.flatpak-info
  test -x /app/bin/koxora-desktop
  deps=$(ldd /app/bin/koxora-desktop)
  printf "%s\n" "$deps"
  if echo "$deps" | grep -F "not found"; then exit 1; fi
'
version=$(jq -er .version apps/studio-desktop/src-tauri/tauri.conf.json)
flatpak run --user "$id//test" &
pid=$!
trap 'flatpak kill "$id" 2>/dev/null || true' EXIT
timeout 60 xdotool search --sync --onlyvisible --name "^Koxora v${version//./[.]}$"
kill -0 "$pid"
