#!/usr/bin/env bash
# Builds the app from src/ into:
#   docs/                    website (served by GitHub Pages)
#   extension/ + dist/brilliant-counter-extension.zip   Chrome extension (Manifest V3)
set -euo pipefail
cd "$(dirname "$0")"
[ -f node_modules/chess.js/chess.js ] || npm install --no-save chess.js@0.10.3 >/dev/null

app() { # $1 = output dir
  local o="$1"
  mkdir -p "$o/lib" "$o/engine" "$o/icons"
  cp src/index.html src/app.js "$o/"
  cp node_modules/chess.js/chess.js "$o/lib/chess.js"
  cp src/core.js "$o/lib/core.js"
  cp vendor/stockfish/stockfish-19-lite-single.js vendor/stockfish/stockfish-19-lite-single.wasm vendor/stockfish/COPYING.txt "$o/engine/"
  cp extension-src/icons/*.png "$o/icons/"
  cp LICENSE THIRD_PARTY_LICENSES "$o/"
  for f in "$o/app.js" "$o/lib/core.js" "$o/lib/chess.js"; do node --check "$f"; done
}

# website (keep docs/img for README screenshots)
find docs -mindepth 1 -maxdepth 1 ! -name img -exec rm -rf {} +
app docs
touch docs/.nojekyll

# extension
rm -rf extension && mkdir -p extension dist
app extension
cp extension-src/manifest.json extension-src/background.js extension/
node --check extension/background.js
node -e "JSON.parse(require('fs').readFileSync('extension/manifest.json','utf8'))"
rm -f dist/brilliant-counter-extension.zip
(cd extension && zip -qr ../dist/brilliant-counter-extension.zip .)
echo "built docs/ (website), extension/ and dist/brilliant-counter-extension.zip"
