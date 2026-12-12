// ==UserScript==
// @name         Chess.com Brilliant Counter
// @namespace    https://github.com/dmytrozahor/chesscom-brilliant-counter
// @author       Dmytro Zahorodnii
// @license      MIT
// @homepageURL  https://github.com/dmytrozahor/chesscom-brilliant-counter
// @downloadURL  https://raw.githubusercontent.com/dmytrozahor/chesscom-brilliant-counter/main/chesscom-brilliant-counter.user.js
// @updateURL    https://raw.githubusercontent.com/dmytrozahor/chesscom-brilliant-counter/main/chesscom-brilliant-counter.user.js
// @version      2.0.0
// @description  Scans all your chess.com games with chess.com's own Stockfish and counts brilliant moves per week, month, quarter and year.
// @match        https://www.chess.com/member/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @connect      api.chess.com
// ==/UserScript==
//
// How it works
//   1. Loads your full game list from chess.com's public API (api.chess.com/pub/player/<user>/games/...).
//   2. For each of your moves it checks, without an engine, whether you left material en prise (static exchange).
//      Only those candidate moves go to Stockfish (chess.com's own engine file, run in your browser).
//   3. A candidate is counted as brilliant when it is (near) best, you weren't already crushing, and you're
//      not worse after it. Rules were calibrated against 12 brilliants chess.com itself awarded.
//   4. Results are cached in your browser, so later scans only analyse new games.
//
// Usage: install in Tampermonkey/Violentmonkey, open https://www.chess.com/member/<you>, click "Scan all games".
//
// Bundles chess.js 0.10.3 — Copyright (c) 2020, Jeff Hlywa. BSD-2-Clause license (see THIRD_PARTY_LICENSES).
