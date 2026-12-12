#!/usr/bin/env bash
# Builds the single-file userscript from src/ (needs chess.js 0.10.3 from npm).
set -euo pipefail
cd "$(dirname "$0")"
[ -f node_modules/chess.js/chess.js ] || npm install --no-save chess.js@0.10.3 >/dev/null
{
  cat src/header.js; echo
  echo '/* ---- chess.js 0.10.3 (BSD-2-Clause, see THIRD_PARTY_LICENSES) ---- */'
  sed '/^if (typeof exports/,$d' node_modules/chess.js/chess.js; echo
  sed '/^if (typeof module/d' src/core.js; echo
  cat src/ui.js
} > chesscom-brilliant-counter.user.js
node --check chesscom-brilliant-counter.user.js
echo "built chesscom-brilliant-counter.user.js"
