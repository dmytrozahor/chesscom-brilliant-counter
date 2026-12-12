// Load the BUILT userscript's chess.js + core in Node (no DOM part) and rerun calibration through it.
const fs = require('fs'); const src = fs.readFileSync(__dirname + '/../chesscom-brilliant-counter.user.js', 'utf8');
const lib = src.split('// ===== Userscript: data, engine, cache, stats panel =====')[0];
const { Chess, BC } = new Function(lib + '; return { Chess, BC };')();
const E = require('./engine.js'); const games = require('./games.json');
(async () => { let n = 0, k = 0;
  for (const [u, c, e, kp, s] of games) { const r = await BC.analyseGame(Chess, { white: { username: c === 'w' ? 'dzahorodnij' : 'x' }, pgn: '[E "1"]\n[Clk "x"]\n\n1. ' + s.split(' ').map((m,i)=> m + ' {[%clk 0:09:59]}' + (i%2 ? ' '+(i/2+1.5|0)+'.' : ' '+((i/2|0)+1)+'...')).join(' ') + ' 1-0' }, 'dzahorodnij', f => E.evaluate(f));
    n += r.brilliants.length; k += r.brilliants.some(b => b.ply === kp) ? 1 : 0; }
  console.log('built script: brilliants', n, 'known', k + '/12'); E.quit(); })();
