#!/usr/bin/env bash
# Run under xvfb-run and dbus-run-session with a freshly built AppImage.
set -euo pipefail
# Direct invocations must never deliver files to a real desktop session.
if [[ ${1:-} != --private-session ]]; then
  exec dbus-run-session -- bash "${BASH_SOURCE[0]}" --private-session "$@"
fi
shift
if [[ $# != 1 || ! -x $1 ]]; then
  echo "Pass one executable Studio AppImage." >&2
  exit 1
fi
image=$(realpath "$1")
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)
work=$(mktemp -d)
pid=
cleanup() {
  if [[ -n $pid ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT

cd "$work"
unset APPDIR APPIMAGE APPIMAGE_EXTRACT_AND_RUN
"$image" --appimage-extract >/dev/null
app="$PWD/squashfs-root"
plugin="$app/usr/lib/gstreamer-1.0/libgstapp.so"
if [[ ! -s "$plugin" || ! -x "$app/usr/lib/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner" ]]; then
  echo "Missing GStreamer app plugin or executable plugin scanner in $image" >&2
  exit 1
fi
for notice in doc/libgstreamer1.0-0/copyright doc/gstreamer1.0-plugins-base/copyright common-licenses/LGPL-2; do
  if [[ ! -s "$app/usr/share/$notice" ]]; then
    echo "Missing $notice in $image" >&2
    exit 1
  fi
done

# Start with an empty registry. Let AppRun and Studio locate the plugin and
# scanner themselves, without a developer's plugin directories or overrides.
unset GST_PLUGIN_PATH GST_PLUGIN_PATH_1_0 GST_PLUGIN_SCANNER GST_PLUGIN_SCANNER_1_0
unset GST_PLUGIN_SYSTEM_PATH GST_PLUGIN_SYSTEM_PATH_1_0 GST_REGISTRY GST_REGISTRY_1_0
export HOME="$work" XDG_CACHE_HOME="$work/cache" XDG_DATA_HOME="$work/data" XDG_CONFIG_HOME="$work/config"
export WEBKIT_DISABLE_DMABUF_RENDERER=1 GST_DEBUG=GST_PLUGIN_LOADING:4 GST_DEBUG_NO_COLOR=1
# Model an existing user's chosen location. A genuinely new installation
# pauses at a storage selection dialog before consuming any OS request.
library="$XDG_DATA_HOME/app.koxora.studio/projects-v1"
config="$XDG_CONFIG_HOME/app.koxora.studio"
mkdir -p "$library" "$config"
python3 -I - "$config/storage-v1.json" "$library" <<'CONFIG'
import json
from pathlib import Path
import sys
Path(sys.argv[1]).write_text(json.dumps({"version": 1, "directory": sys.argv[2]}), encoding="utf-8")
CONFIG
# Cold open uses an actual project. The project path contains shell punctuation.
fixtures="$repo/tests/assets/marketplace"
cold="$work/Office 世界 100% ; (1).koxora"
warm="$work/Server 'network' & plan.KOXORA"
cp -- "$fixtures/office-1-en.template.koxora" "$cold"
cp -- "$fixtures/servers-1-en.template.koxora" "$warm"
"$app/AppRun" "$cold" >startup.log 2>&1 &
pid=$!

# The first storage query confirms that the webview has loaded Studio.
deadline=$((SECONDS + 45))
until [[ -f "$config/storage.lock" ]]; do
  if ! kill -0 "$pid" 2>/dev/null || (( SECONDS >= deadline )); then
    cat startup.log >&2
    exit 1
  fi
  sleep 0.3
done
cat startup.log
kill -0 "$pid"
if ! grep -Fq "plugin \"$plugin\" loaded" startup.log; then
  echo "WebKit did not load the bundled GStreamer app plugin." >&2
  exit 1
fi
if grep -Eq 'GStreamer element appsink not found|External plugin loader failed|Failed to load plugin' startup.log; then
  exit 1
fi

# A separate process cannot satisfy the warm-open assertion by writing to
# the first library. Only the original instance uses the primary data root.
checker="$repo/scripts/release/check-appimage-open.py"
helper="$repo/apps/studio-desktop/src-tauri/integration/appimage-integration.py"
desktop="$XDG_DATA_HOME/applications/app.koxora.studio-appimage.desktop"
python3 -I "$checker" "$library" "$cold" "$pid"
wrapper="$work/Studio test.AppImage"
cat > "$wrapper" <<'LAUNCH'
#!/usr/bin/env bash
set -euo pipefail
export XDG_DATA_HOME="$HOME/secondary-data" XDG_CONFIG_HOME="$HOME/secondary-config"
exec "$HOME/squashfs-root/AppRun" "$@"
LAUNCH
chmod 700 "$wrapper"
python3 -I "$helper" "$wrapper"
for file in "$cold" "$warm"; do
  gio info --attributes=standard::content-type "$file" | grep -F 'standard::content-type: application/x-koxora'
done
gio mime application/x-koxora | grep -F 'app.koxora.studio-appimage.desktop'
gio launch "$desktop" "$cold" "$warm"
python3 -I "$checker" "$library" "$warm" "$pid"
python3 -I "$helper" --remove
test ! -e "$desktop"
handlers=$(gio mime application/x-koxora)
if [[ $handlers == *app.koxora.studio-appimage.desktop* ]]; then
  echo "Temporary registration survived removal." >&2
  exit 1
fi
test ! -e "$XDG_DATA_HOME/applications/mimeapps.list"
test ! -e "$XDG_CONFIG_HOME/mimeapps.list"
python3 -I "$checker" "$library" "$cold" "$pid"
python3 -I "$checker" "$library" "$warm" "$pid"
test "$(find "$library" -mindepth 2 -maxdepth 2 -name '*.snapshot' | wc -l)" -eq 2
cmp -- "$fixtures/office-1-en.template.koxora" "$cold"
cmp -- "$fixtures/servers-1-en.template.koxora" "$warm"
echo "Verified cold open, Open With forwarding, unchanged saved projects and unregistration."
