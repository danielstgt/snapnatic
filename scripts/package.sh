#!/usr/bin/env bash
# Validates the extension and zips it for the Chrome Web Store. No dependencies.
set -euo pipefail

cd "$(dirname "$0")/.."

echo "Checking JSON…"
for f in manifest.json _locales/*/messages.json; do
  python3 -m json.tool "$f" >/dev/null || { echo "Invalid JSON: $f"; exit 1; }
done

echo "Checking JavaScript syntax…"
for f in background.js content/content.js offscreen/offscreen.js options/options.js lib/*.js; do
  node --check "$f"
done

echo "Running tests…"
node --test scripts/test.mjs

VERSION="$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")"
OUT="dist/snapnatic-${VERSION}.zip"
mkdir -p dist
rm -f "$OUT"

echo "Packaging ${OUT}…"
zip -r -X "$OUT" \
  manifest.json background.js LICENSE \
  _locales content lib offscreen options \
  icons/snapnatic.svg icons/icon-16.png icons/icon-32.png icons/icon-48.png icons/icon-128.png \
  -x '*.DS_Store' >/dev/null

unzip -l "$OUT"
echo "Done: $OUT"
