const { spawn } = require('child_process');
const sf = spawn(process.env.STOCKFISH || 'stockfish');
let buf = '', waiters = [];
sf.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); waiters.forEach(w => w(l)); } });
const send = s => sf.stdin.write(s + '\n');
send('uci'); send('setoption name Threads value 2'); send('setoption name Hash value 128'); send('isready');
function evaluate(fen, depth = 14) {
  return new Promise(res => { let cp = 0;
    const w = l => { const m = l.match(/score (cp|mate) (-?\d+)/);
      if (m) cp = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? 10000 - +m[2] : -10000 - +m[2]);
      if (l.startsWith('bestmove')) { waiters = waiters.filter(x => x !== w); res({ cp, best: l.split(' ')[1] }); } };
    waiters.push(w); send('position fen ' + fen); send('go depth ' + depth); });
}
module.exports = { evaluate, quit: () => sf.kill() };
