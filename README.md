# Brilliant Counter (compatible with Chess.com)

Counts your **brilliant moves (!!)** across *all* of your chess.com games, with statistics per **week, month, quarter and year**. Click any period to see every game in it, with links to the game and to each brilliant move.

chess.com shows brilliants only inside Game Review, one game at a time, and the Activity feed lists only some of them. Brilliant Counter goes through your whole history.

**Use it:** [website](https://dmytrozahor.github.io/chesscom-brilliant-counter/) · [Chrome extension](#chrome-extension)

<p align="center"><img src="docs/img/overview.png" alt="Brilliant Counter: totals, brilliants per 100 games, and the week/month/quarter/year tabs" width="820"></p>

## Features

- **Totals:** brilliants, games, brilliants per 100 games, best period
- **Week / Month / Quarter / Year tabs.** Each period shows games, brilliants, rate per 100 games, and win % overall vs. in games with a brilliant
- **Drill-down:** click a period (e.g. *2026 Q4*) to list all its games with date, time control, colour, opponent and rating, result, opening and number of moves. Each brilliant links to the exact move in chess.com's analysis board, and every game has an *Open game* link. A filter shows only games with a brilliant.
- **Breakdowns** by time control, colour and opening; latest brilliants
- **Time-control filter** and **CSV export** (one row per game)
- **Resumable:** results are cached in your browser, so later scans only analyse new games
- **Private:** everything runs locally in your browser. Nothing is uploaded and no login is needed

<p align="center"><img src="docs/img/period-detail.png" alt="Drill-down: all games of a period with result, opening, brilliant moves and links" width="820"></p>
<p align="center"><sub>Screenshots from a test run on real games. Opponent names are placeholders.</sub></p>

## Install

### Website
Open **https://dmytrozahor.github.io/chesscom-brilliant-counter/**, enter your chess.com username, and click **Show my brilliants**.

### Chrome extension
1. Download `brilliant-counter-extension.zip` from [Releases](https://github.com/dmytrozahor/chesscom-brilliant-counter/releases) (or the [`dist/`](dist/) folder) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the unzipped folder.
3. Click the **!!** icon in the toolbar. Brilliant Counter opens in its own tab.

The extension does not run on chess.com pages. It is the same app, packaged so it works offline and without visiting the website.

The first scan analyses every finished game you have played. In tests it takes about half a second per game, so about 20 minutes for 2,000 games; slower computers take longer. You can pause at any point and continue later.

## How it works

1. **Games.** Your finished games are loaded from chess.com's documented [Published-Data API](https://www.chess.com/news/view/published-data-api) (`api.chess.com/pub/player/<user>/games/...`), one request after another. Standard chess only.
2. **Sacrifice filter.** For each of your moves, a static exchange evaluation checks whether you left material that the opponent can win (net ≥ 1 pawn). Most moves stop here.
3. **Engine.** The remaining candidates go to [Stockfish 19](https://stockfishchess.org/) (open source, bundled, single-threaded WASM), running in your browser at depth 14.
4. **Brilliant rule.** A candidate counts when:
   - the engine rates it best, or within 0.40 pawns of best;
   - you were not already ahead by more than 8 pawns;
   - you are not worse than −1 after it.

   Sacrifices into a forced mate always count.

### Accuracy
chess.com does not publish how it classifies moves, so this is an **estimate**. The rules were calibrated against brilliants that chess.com's own Game Review awarded and recover about 9–10 of 12. Deep sacrifices that only pay off many moves later (e.g. deflections) can be missed, and borderline moves can go either way.

## Is this safe for my chess.com account?

Nobody outside chess.com can promise that. But the tool was designed around chess.com's published rules:

| chess.com rule | How Brilliant Counter handles it |
| --- | --- |
| [Fair Play Policy](https://www.chess.com/legal/fair-play) / [Fair Play FAQ](https://www.chess.com/fair-play): no engines, plugins or extensions that analyze positions **during play**, and no automated analysis or "blunder checking" of **games in progress** | Only **finished** games are analysed. The Published-Data API lists only completed games, and the app never runs on game pages. It cannot see a game you are playing. |
| [Extension guidelines](https://support.chess.com/en/articles/9650547): extensions may use the published, documented APIs | The only chess.com data source is the documented Published-Data API. |
| Same guidelines: no scraping, undocumented endpoints or backend workarounds | No scraping and no internal chess.com endpoints or files. The engine is a bundled open-source Stockfish, not chess.com's. |
| Same guidelines: no automation | Nothing is clicked, submitted or played. It only reads public data. |
| Same guidelines: don't use chess.com's name to imply endorsement ("Compatible with Chess.com" is fine) | Named "Brilliant Counter (compatible with Chess.com)", with a clear "not affiliated" notice. |
| [API rate limits](https://www.chess.com/news/view/published-data-api): serial access is unlimited; parallel requests may be refused | Requests are strictly sequential, with a short pause between months and back-off on HTTP 429. |

Two further points:
- **No extension on chess.com itself.** The app runs on its own page (website or extension tab) and does not inject anything into chess.com, so there is nothing for chess.com's pages to detect or break.
- **Fair-play detection judges how you play.** It looks at your moves in rated games. Looking back at games that are already finished does not change those moves.

One caveat: chess.com's extension guidelines also say extensions shouldn't provide engine analysis, in the same sentence as Fair Play violations. Brilliant Counter only analyses finished games and runs outside chess.com, which is the same thing chess.com's own free analysis board and many third-party sites do. Still, chess.com decides how it reads its own guidelines.

**Don't modify this tool to run during games.** That would be cheating, and accounts get closed for it.

## Development

```bash
npm install     # chess.js 0.10.3
npm run build   # src/ → docs/ (website) + extension/ + dist/brilliant-counter-extension.zip
npm test        # detection core vs. calibration games (needs native `stockfish` on PATH or STOCKFISH=/path/to/stockfish)
```

- `src/core.js`: detection (static exchange evaluation, brilliant rules), independent of the engine
- `src/app.js`, `src/index.html`: the app (data loading, engine worker, cache, statistics, drill-down)
- `extension-src/`: Chrome extension manifest (MV3), background worker, icons
- `vendor/stockfish/`: unmodified Stockfish.js 19 lite single-threaded build (GPL-3.0)
- `test/games.json`: calibration games, including 12 moves chess.com marked as brilliant

## License

Brilliant Counter: [MIT](LICENSE) © 2026 Dmytro Zahorodnii.
Bundled third-party software: [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause) and [Stockfish.js](https://github.com/nmrugg/stockfish.js) / [Stockfish](https://github.com/official-stockfish/Stockfish) (GPL-3.0). See [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES) and [vendor/stockfish](vendor/stockfish/).

Not affiliated with or endorsed by Chess.com. "Chess.com" is a trademark of its owner.
