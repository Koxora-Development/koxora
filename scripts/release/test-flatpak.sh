#!/usr/bin/env bash
# Run only on a disposable GitHub runner. Install in the runner's user profile.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ( $# == 1 || $# == 2 ) && -s $1 ]]
id=app.koxora.studio
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user --noninteractive flathub org.gnome.Platform/x86_64/50
flatpak install --user --noninteractive --bundle "$1"
flatpak info --user --show-metadata "$id//stable"
# Check runtime ABI before starting the actual Tauri application. Keep the
# normal sandbox active and require a mapped window with this build's version.
flatpak run --user --command=sh "$id//stable" -ec '
  test -s /.flatpak-info
  test -x /app/bin/koxora-desktop
  deps=$(ldd /app/bin/koxora-desktop)
  printf "%s\n" "$deps"
  if printf "%s\n" "$deps" | grep -F "not found"; then exit 1; fi
'
version=${2:-$(jq -er .version apps/studio-desktop/src-tauri/tauri.conf.json)}
profile="$HOME/.var/app/$id"
config="$profile/config/$id/storage-v1.json"
test ! -e "$config"
flatpak run --user "$id//stable" &
pid=$!
trap 'flatpak kill "$id" 2>/dev/null || true' EXIT
window=$(timeout 60 xdotool search --sync --onlyvisible --name "^Koxora v${version//./[.]}$")
# The native title appears before WebKit has rendered. Wait for the first
# storage query, then accept the default directory using the keyboard.
timeout 45 bash -c 'until test -d "$1"; do sleep 0.3; done' _ "$profile/data/$id/projects-v1"
xdotool windowfocus --sync "$window"
sleep 2
xdotool key --delay 160 shift+Tab Return
timeout 15 bash -c 'until test -s "$1"; do sleep 0.3; done' _ "$config"
jq -e '.version == 1 and (.directory | endswith("/projects-v1"))' "$config" >/dev/null
kill -0 "$pid"
