#!/usr/bin/env bash
# Run under xvfb-run and dbus-run-session with a freshly built AppImage.
set -euo pipefail
if [[ $# != 1 || ! -x $1 ]]; then
  echo "Pass one executable Studio AppImage." >&2
  exit 1
fi
image=$(realpath "$1")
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
"$app/AppRun" >startup.log 2>&1 &
pid=$!

# The first storage query confirms that the webview has loaded Studio.
deadline=$((SECONDS + 45))
until [[ -d "$XDG_DATA_HOME/app.koxora.studio/projects-v1" ]]; do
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
