const { Chess } = require('chess.js');
const BC = require('../src/core.js');
const { spawn } = require('child_process');
const games = require('./games.json');
const sf = spawn('/usr/games/stockfish');
let buf = '', waiters = [];
sf.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiters.forEach(w => w(l)); } });
const send = s => sf.stdin.write(s + '\n');
function evaluate(fen) {
  return new Promise(res => {
    let cp = 0;
    const w = l => {
      const m = l.match(/score (cp|mate) (-?\d+)/);
      if (m) cp = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 10000 - +m[2] : -10000 - +m[2]);
      if (l.startsWith('bestmove')) { waiters = waiters.filter(x => x !== w); res({ cp, best: l.split(' ')[1] }); }
    };
    waiters.push(w);
    send('position fen ' + fen); send('go depth ' + BC.RULES.depth);
  });
}
(async () => {
  send('uci'); send('setoption name Threads value 2'); send('setoption name Hash value 128'); send('isready');
  const cut = Date.UTC(2026, 10, 28) / 1000;
  let known = 0, recent = 0, cands = 0; const t0 = Date.now();
  for (const [uuid, color, end, kp, sans] of games) {
    const g = { white: { username: color === 'w' ? 'dzahorodnij' : 'x' }, pgn: '[Event "x"]\n\n' + sans };
    const r = await BC.analyseGame(Chess, g, 'dzahorodnij', evaluate);
    cands += r.candidates;
    for (const b of r.brilliants) { if (b.ply === kp) known++; if (end >= cut) recent++; }
  }
  console.log({ candidates: cands, known_of_12: known, last2weeks: recent, sec: (Date.now() - t0) / 1000 });
  sf.kill();
})();
