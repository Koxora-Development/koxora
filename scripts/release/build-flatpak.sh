#!/usr/bin/env bash
# Package the Linux x86_64 Tauri binary without a system-wide runtime or SDK.
set -euo pipefail
umask 022
if [[ $# != 2 || ! -f $1 || ! -x $1 || -L $1 || -e $2 || -L $2 ]]; then
  echo 'Usage: build-flatpak.sh EXECUTABLE NEW_BUNDLE.flatpak' >&2
  exit 1
fi
binary=$1
bundle=$2
export LC_ALL=C
readelf -h "$binary" | grep -Eq 'Machine: +Advanced Micro Devices X86-64$'
tauri="$(cd -- "$(dirname -- "$0")/../../apps/studio-desktop/src-tauri" && pwd)"
id=app.koxora.studio
test "$(jq -er .identifier "$tauri/tauri.conf.json")" = "$id"
version="$(jq -er .version "$tauri/tauri.conf.json")"
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
build="$work/build"
share="$build/files/share"
install -Dm755 "$binary" "$build/files/bin/koxora-desktop"
install -Dm644 "$tauri/icons/icon.png" "$share/icons/hicolor/512x512/apps/$id.png"
install -Dm644 "$tauri/icons/project-file.svg" "$share/icons/hicolor/scalable/mimetypes/$id.project.svg"
install -Dm644 "$tauri/../../../LICENSE" "$share/licenses/$id/LICENSE"
mkdir -p "$share"/{applications,metainfo,mime/packages}
sed "s/{{icon}}/$id/; s/^Name=Koxora Studio$/Name=Koxora Studio (Test)/" \
  "$tauri/integration/koxora.desktop.hbs" > "$share/applications/$id.desktop"
sed "s/application-x-koxora/$id.project/" "$tauri/integration/koxora.xml" > "$share/mime/packages/$id.xml"
build_date="$(date -u +%F)"
sed "s|</component>|  <releases><release version=\"$version\" date=\"$build_date\" type=\"development\"/></releases>\n</component>|" \
  "$tauri/integration/$id.metainfo.xml" > "$share/metainfo/$id.metainfo.xml"
desktop-file-validate "$share/applications/$id.desktop"
appstreamcli validate --no-net "$share/metainfo/$id.metainfo.xml"
cat > "$build/metadata" <<META
[Application]
name=$id
runtime=org.gnome.Platform/x86_64/50
sdk=org.gnome.Sdk/x86_64/50
META

# Use GTK's document portal for user-selected files. No broad host, home,
# network, system bus or flatpak-spawn access.
flatpak build-finish --command=koxora-desktop --share=ipc \
  --socket=wayland --socket=fallback-x11 --device=dri --env=GTK_USE_PORTAL=1 "$build"
flatpak build-export --arch=x86_64 "$work/repo" "$build" test
flatpak build-bundle --arch=x86_64 --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo \
  "$work/repo" "$work/studio.flatpak" "$id" test

# Import the single-file download from scratch and verify the exported ref,
# executable, desktop launcher and MIME association before handing it off.
ostree init --mode=archive-z2 --repo="$work/check"
flatpak build-import-bundle "$work/check" "$work/studio.flatpak"
ostree fsck --repo="$work/check"
ref="app/$id/x86_64/test"
ostree checkout --user-mode --repo="$work/check" "$ref" "$work/installed"
cmp "$binary" "$work/installed/files/bin/koxora-desktop"
cmp "$build/metadata" "$work/installed/metadata"
test -x "$work/installed/files/bin/koxora-desktop"
test -s "$work/installed/export/share/applications/$id.desktop"
test -s "$work/installed/export/share/mime/packages/$id.xml"
install -m644 "$work/studio.flatpak" "$bundle"
