// ===== Brilliant detection core (shared by the userscript and the Node test) =====
// Rules calibrated on 12 chess.com-confirmed brilliants (10/12 recovered) — see README in header.
const BC = (() => {
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
  const RULES = { depth: 14, sacMin: 1, lossMax: 40, beforeMax: 800, afterMin: -100, mate: 9000 };

  // board: chess.js board() -> [rank8..rank1][a..h]; we use sq index 0..63 with idx = row*8+col (row 0 = rank 8)
  const sqName = (i) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
  const sqIdx = (s) => (8 - +s[1]) * 8 + 'abcdefgh'.indexOf(s[0]);

  function grid(chess) {
    const g = new Array(64).fill(null);
    chess.board().forEach((row, r) => row.forEach((p, c) => { if (p) g[r * 8 + c] = { t: p.type, c: p.color }; }));
    return g;
  }

  // squares of `color` pieces attacking target index t on grid g
  function attackers(g, t, color) {
    const out = [];
    const tr = Math.floor(t / 8), tc = t % 8;
    const at = (r, c) => (r >= 0 && r < 8 && c >= 0 && c < 8 ? g[r * 8 + c] : undefined);
    // pawns: white pawn attacks up (row-1)
    const pr = color === 'w' ? tr + 1 : tr - 1;
    for (const dc of [-1, 1]) { const p = at(pr, tc + dc); if (p && p.c === color && p.t === 'p') out.push(pr * 8 + tc + dc); }
    for (const [dr, dc] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
      const p = at(tr + dr, tc + dc); if (p && p.c === color && p.t === 'n') out.push((tr + dr) * 8 + tc + dc);
    }
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const p = at(tr + dr, tc + dc); if (p && p.c === color && p.t === 'k') out.push((tr + dr) * 8 + tc + dc);
      const diag = dr && dc;
      for (let k = 1; k < 8; k++) {
        const r = tr + dr * k, c = tc + dc * k, q = at(r, c);
        if (q === undefined) break;
        if (q) { if (q.c === color && (q.t === 'q' || (diag ? q.t === 'b' : q.t === 'r'))) out.push(r * 8 + c); break; }
      }
    }
    return out;
  }

  // Static exchange evaluation: material `side` can win by capturing on t (>=0). First capture must be legal.
  function seeGain(chess, g, t, side) {
    g = g.slice();
    const legalFrom = new Set(chess.moves({ verbose: true }).filter((m) => m.to === sqName(t)).map((m) => sqIdx(m.from)));
    const gains = [];
    let cur = VAL[g[t].t], s = side, first = true;
    for (;;) {
      let atts = attackers(g, t, s);
      if (first) atts = atts.filter((a) => legalFrom.has(a));
      if (!atts.length) break;
      const a = atts.reduce((x, y) => (VAL[g[y].t] < VAL[g[x].t] ? y : x));
      const p = g[a];
      gains.push(cur); cur = VAL[p.t];
      g[t] = p; g[a] = null;
      s = s === 'w' ? 'b' : 'w'; first = false;
      if (p.t === 'k' && attackers(g, t, s).length) { gains.pop(); break; }
    }
    let v = 0;
    for (let i = gains.length - 1; i >= 0; i--) v = Math.max(0, gains[i] - v);
    return v;
  }

  // chess: position AFTER the move (opponent to move). capturedVal: value captured by the move.
  function sacrificeAmount(chessAfter, mover, capturedVal) {
    const g = grid(chessAfter);
    const opp = mover === 'w' ? 'b' : 'w';
    let worst = 0;
    for (let i = 0; i < 64; i++) {
      const p = g[i];
      if (p && p.c === mover && p.t !== 'k' && p.t !== 'p') worst = Math.max(worst, seeGain(chessAfter, g, i, opp));
    }
    return worst - capturedVal;
  }

  function splitMoves(pgn) {
    const body = pgn.split(/\r?\n\r?\n/).slice(1).join(' ');
    return body.replace(/\{[^}]*\}/g, ' ').replace(/\(\s*[^)]*\)/g, ' ').replace(/\d+\.(\.\.)?/g, ' ')
      .replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, ' ').trim().split(/\s+/).filter(Boolean);
  }

  // evaluate(fen) -> Promise<{cp (side-to-move POV, mate mapped to ±(10000-n)), best (uci)}>
  async function analyseGame(Chess, game, username, evaluate, onCandidate) {
    const me = game.white.username.toLowerCase() === username.toLowerCase() ? 'w' : 'b';
    const c = new Chess();
    const moves = splitMoves(game.pgn);
    const found = [];
    let candidates = 0;
    for (let ply = 0; ply < moves.length; ply++) {
      const turn = c.turn();
      let mv = null;
      if (turn === me) {
        const legal = c.moves({ verbose: true });
        const fenBefore = c.fen();
        mv = c.move(moves[ply], { sloppy: true });
        if (!mv) break;
        if (!mv.promotion && legal.length > 1) {
          const capVal = mv.flags.includes('e') ? 1 : mv.captured ? VAL[mv.captured] : 0;
          const sac = sacrificeAmount(c, me, capVal);
          if (sac >= RULES.sacMin) {
            candidates++;
            const pre = await evaluate(fenBefore);
            const best = pre.cp;
            const uci = mv.from + mv.to + (mv.promotion || '');
            let after;
            if (c.in_checkmate()) after = 10000;
            else after = -(await evaluate(c.fen())).cp;
            const isBest = pre.best === uci;
            const brilliant = (best >= RULES.mate && after >= RULES.mate) ||
              ((isBest || best - after <= RULES.lossMax) && best <= RULES.beforeMax && after >= RULES.afterMin);
            if (onCandidate) onCandidate({ ply, san: mv.san, sac, best, after, isBest, brilliant });
            if (brilliant) found.push({ ply, san: mv.san });
          }
        }
      } else {
        mv = c.move(moves[ply], { sloppy: true });
        if (!mv) break;
      }
    }
    return { color: me, plies: moves.length, candidates, brilliants: found };
  }

  return { RULES, analyseGame, splitMoves, sacrificeAmount };
})();
if (typeof module !== 'undefined') module.exports = BC;
