#!/usr/bin/env bash
# Renders icons/snapnatic.svg into crisp PNGs using headless Chrome (Skia).
# No third-party tooling: only the browser the extension runs in anyway.
set -euo pipefail

cd "$(dirname "$0")/.."

find_chrome() {
  if [ -n "${CHROME:-}" ] && [ -x "$CHROME" ]; then echo "$CHROME"; return; fi
  local candidates=(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "/Applications/Chromium.app/Contents/MacOS/Chromium"
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "/usr/bin/google-chrome" "/usr/bin/google-chrome-stable" "/usr/bin/chromium" "/usr/bin/chromium-browser"
    "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe"
  )
  for c in "${candidates[@]}"; do
    if [ -x "$c" ]; then echo "$c"; return; fi
  done
  for c in google-chrome google-chrome-stable chromium chromium-browser chrome; do
    if command -v "$c" >/dev/null 2>&1; then command -v "$c"; return; fi
  done
  echo "Chrome not found. Set CHROME=/path/to/chrome" >&2
  exit 1
}

CHROME_BIN="$(find_chrome)"
SIZES="${SIZES:-16 32 48 128 256 512}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

SVG="$(cat icons/snapnatic.svg)"

render() {
  local size="$1" out="$2" extra_css="$3"
  local html="$TMP/icon-$size.html"
  cat > "$html" <<HTML
<!doctype html>
<html><head><meta charset="utf-8"><style>
html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
svg { display: block; width: ${size}px; height: ${size}px; }
${extra_css}
</style></head><body>${SVG}</body></html>
HTML
  rm -f "$out"
  "$CHROME_BIN" \
    --headless=new --disable-gpu --hide-scrollbars --no-first-run --no-default-browser-check \
    --user-data-dir="$TMP/profile-$size" --default-background-color=00000000 \
    --force-device-scale-factor=1 --window-size="${size},${size}" \
    --screenshot="$out" "file://$html" >/dev/null 2>&1 &
  local pid=$!
  # Chrome sometimes lingers after writing the screenshot (updater / crashpad helpers),
  # so wait for the file instead of the process and then shut Chrome down.
  local ticks=0
  while [ "$ticks" -lt 300 ]; do
    if [ -s "$out" ]; then sleep 0.3; break; fi
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 0.1
    ticks=$((ticks + 1))
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  if [ ! -s "$out" ]; then echo "Failed to render $out" >&2; exit 1; fi
  echo "  $out"
}

echo "Rendering icons with: $CHROME_BIN"
for size in $SIZES; do
  css=""
  if [ "$size" -le 32 ]; then
    # Tiny toolbar sizes: drop the text lines and thicken outlines so they survive downscaling.
    css=".detail { display: none; } .bg { stroke-width: 34px; } .page { stroke-width: 30px; }"
  fi
  render "$size" "icons/icon-$size.png" "$css"
done
echo "Done."
