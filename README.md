# Chess.com Brilliant Counter

A userscript that scans all of your chess.com games and counts your **brilliant moves (!!)**, with statistics per **week, month, quarter and year**, right on your chess.com profile.

chess.com only shows brilliants inside Game Review, one game at a time, and its Activity feed lists only some of them. This script goes through your whole game history and gives you the totals.

<p align="center">
  <img src="docs/panel-year.png" alt="Brilliant counter panel on a chess.com profile: 411 brilliants in 2,156 games, yearly tab, breakdown by time control, colour and opening" width="420">
</p>
<p align="center"><sub>The panel on a real profile after a full scan of 2,156 games.</sub></p>

## Features

- Panel on your profile page (`chess.com/member/<you>`)
- Tabs: **Week / Month / Quarter / Year**. Each period shows games played, brilliants, brilliants per 100 games, and your win rate overall vs. in games where you found a brilliant
- Breakdowns by time control, colour and opening
- List of your latest brilliants, each linking straight to the move in chess.com's analysis board
- Time-control filter and CSV export (one row per brilliant)
- Results cached in your browser: the first scan can be paused and resumed, and later scans only analyse new games
- Runs entirely in your browser: no server, no account data leaves your machine

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Open [`chesscom-brilliant-counter.user.js`](chesscom-brilliant-counter.user.js) → **Raw**. The extension offers to install it.
3. Go to `https://www.chess.com/member/<your-username>` and click **Scan all games**.

The first scan analyses every game you've played. Depending on your computer and the number of games, expect roughly 30–90 minutes for ~2,000 games. Keep the tab open; you can pause at any time.

## How it works

1. **Game list.** Loads all your finished games from chess.com's [public API](https://www.chess.com/news/view/published-data-api) (`api.chess.com/pub/player/<user>/games/...`). Standard chess only.
2. **Sacrifice filter.** For each of your moves, a static exchange evaluation checks whether you left material that can be won (net ≥ 1 pawn). Most moves are discarded here without using an engine.
3. **Engine check.** Remaining candidates are evaluated with Stockfish (the engine file chess.com serves for its own analysis board, run locally in a Web Worker, depth 14 by default).
4. **Brilliant rule.** A candidate counts as brilliant when:
   - the engine rates it best, or within 0.40 pawns of best;
   - you were not already winning by more than +8 before the move;
   - you are not worse than −1 after it.

   Sacrifices into a forced mate always count.

## Accuracy

chess.com does not publish its classification algorithm, so this is an **estimate**. The rules were calibrated against brilliants that chess.com's own Game Review awarded: they recover about 9–10 out of 12. Deep tactical sacrifices (e.g. deflections that only pay off several moves later) can be missed, and borderline moves can go either way.

## Settings

Open **Settings & method** in the panel:

- **Depth.** Lower is faster, higher is more exact.
- **Engine URL.** If chess.com renames its engine file, open any game's analysis board, filter DevTools → Network for `stockfish`, and paste the `.js` URL here.
- **Forget all results.** Clears the cache.

## Fair play

The script only reads **finished** games from the public API and runs only on profile pages. It never runs during a game. Using engine assistance in games in progress violates chess.com's [Fair Play Policy](https://www.chess.com/legal/fair-play); don't modify it to do so.

## Development

```bash
npm install          # chess.js 0.10.3
npm run build        # src/ → chesscom-brilliant-counter.user.js
npm test             # runs the detection core against test/games.json (needs `stockfish` on PATH or STOCKFISH=/path/to/stockfish)
npm run test:built   # same, through the built userscript
```

- `src/core.js`: detection logic (static exchange evaluation, brilliant rules), engine-agnostic
- `src/ui.js`: data loading, engine worker, cache, panel
- `test/games.json`: calibration games, including 12 moves chess.com marked as brilliant

## License

[MIT](LICENSE) © 2026 Dmytro Zahorodnii.
Bundles [chess.js](https://github.com/jhlywa/chess.js) 0.10.3 (BSD-2-Clause, see [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES)).

Not affiliated with or endorsed by Chess.com.
