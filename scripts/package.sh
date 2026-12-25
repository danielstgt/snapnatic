#!/usr/bin/env bash
# Validates the extension and zips it for the Chrome Web Store and for
# addons.mozilla.org. No dependencies.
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
CHROME_OUT="dist/snapnatic-${VERSION}-chrome.zip"
FIREFOX_OUT="dist/snapnatic-${VERSION}-firefox.zip"
mkdir -p dist
rm -f "$CHROME_OUT" "$FIREFOX_OUT"

echo "Packaging ${CHROME_OUT}…"
zip -r -X "$CHROME_OUT" \
  manifest.json background.js LICENSE \
  _locales content lib offscreen options \
  icons/snapnatic.svg icons/icon-16.png icons/icon-32.png icons/icon-48.png icons/icon-128.png \
  -x '*.DS_Store' >/dev/null
unzip -l "$CHROME_OUT"

echo "Packaging ${FIREFOX_OUT}…"
node scripts/build-firefox.mjs
(cd dist/firefox && zip -r -X "../../$FIREFOX_OUT" . -x '*.DS_Store' >/dev/null)
unzip -l "$FIREFOX_OUT"

echo "Done: $CHROME_OUT"
echo "Done: $FIREFOX_OUT"
