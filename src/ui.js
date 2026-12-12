// ===== Userscript: data, engine, cache, stats panel =====
(function () {
  'use strict';
  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const DEFAULT_ENGINE = 'https://www.chess.com/r2/assets-chess-engine/Stockfish/stockfish-19-lite-single-d82b9d9.js';
  const LS = (() => { try { return W.localStorage; } catch (e) { return null; } })();
  const lsGet = (k, d) => { try { const v = LS && LS.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { LS && LS.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('[bc] cache write failed', e); } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const user = (location.pathname.match(/\/member\/([^/?#]+)/i) || [])[1];
  if (!user) return;
  const RULES_KEY = JSON.stringify(BC.RULES);
  const CACHE_KEY = `bc2:${user.toLowerCase()}`;
  let cache = lsGet(CACHE_KEY, null);
  if (!cache || cache.rules !== RULES_KEY) cache = { rules: RULES_KEY, games: {} };
  const saveCache = () => lsSet(CACHE_KEY, cache);

  // ---------- network ----------
  function getJSON(url) {
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((res, rej) => GM_xmlhttpRequest({
        method: 'GET', url, headers: { Accept: 'application/json' },
        onload: (r) => (r.status === 200 ? res(JSON.parse(r.responseText)) : rej(new Error(`HTTP ${r.status} for ${url}`))),
        onerror: () => rej(new Error('Network error for ' + url)),
      }));
    }
    return fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`); return r.json(); });
  }

  // ---------- engine (chess.com's own Stockfish, same-origin worker) ----------
  let engine = null;
  function startEngine(url) {
    return new Promise((resolve, reject) => {
      let w;
      try { w = new W.Worker(url); } catch (e) { reject(e); return; }
      const listeners = new Set();
      w.onmessage = (e) => listeners.forEach((f) => f(String(e.data)));
      w.onerror = (e) => reject(new Error('Engine failed to load: ' + (e.message || url)));
      const t = setTimeout(() => reject(new Error('Engine did not answer (check the engine URL in Settings)')), 20000);
      const ready = (l) => { if (l === 'readyok') { clearTimeout(t); listeners.delete(ready); resolve(api); } };
      listeners.add(ready);
      let queue = Promise.resolve();
      const api = {
        evaluate(fen, depth) {
          const job = () => new Promise((res) => {
            let cp = 0;
            const f = (l) => {
              const m = l.match(/ score (cp|mate) (-?\d+)/);
              if (m) cp = m[1] === 'cp' ? +m[2] : +m[2] > 0 ? 10000 - +m[2] : -10000 - +m[2];
              if (l.startsWith('bestmove')) { listeners.delete(f); res({ cp, best: l.split(' ')[1] }); }
            };
            listeners.add(f);
            w.postMessage('position fen ' + fen);
            w.postMessage('go depth ' + depth);
          });
          return (queue = queue.then(job));
        },
        newGame() { w.postMessage('ucinewgame'); },
        stop() { w.terminate(); },
      };
      w.postMessage('uci');
      w.postMessage('setoption name Hash value 64');
      w.postMessage('isready');
    });
  }

  // ---------- scan ----------
  const state = { running: false, stop: false, filter: 'all', gran: 'month' };
  const resultOf = (g, me) => {
    const r = (me === 'w' ? g.white : g.black).result;
    return r === 'win' ? 'W' : ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(r) ? 'D' : 'L';
  };

  async function scan(log) {
    state.running = true; state.stop = false; render();
    try {
      log('Loading your game list from chess.com…');
      const { archives } = await getJSON(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`);
      let games = [];
      for (let i = 0; i < archives.length; i++) {
        const m = archives[i].split('/').slice(-2).join('-');
        log(`Loading game list ${i + 1}/${archives.length} (${m})…`);
        const ms = (await getJSON(archives[i])).games.filter((g) => g.rules === 'chess' && g.pgn && !/\[SetUp "1"\]/.test(g.pgn));
        ms.forEach((g) => (g._m = m));
        games = games.concat(ms);
        await sleep(150);
      }
      const todo = games.filter((g) => !cache.games[g.uuid]);
      log(`${games.length} games, ${games.length - todo.length} already analysed, ${todo.length} to go. Starting engine…`);
      if (todo.length) {
        engine = engine || (await startEngine(lsGet('bc2:engine', DEFAULT_ENGINE)));
        const depth = lsGet('bc2:depth', BC.RULES.depth);
        const t0 = Date.now();
        for (let i = 0; i < todo.length && !state.stop; i++) {
          const g = todo[i];
          engine.newGame();
          const r = await BC.analyseGame(Chess, g, user, (fen) => engine.evaluate(fen, depth));
          cache.games[g.uuid] = {
            e: g.end_time, m: g._m, tc: g.time_class, c: r.color, res: resultOf(g, r.color),
            id: (g.url || '').split('/').pop(), live: /\/live\//.test(g.url || ''),
            op: (g.eco || '').split('/').pop().replace(/-/g, ' ').slice(0, 60),
            b: r.brilliants.map((x) => [x.ply, x.san]),
          };
          if (i % 5 === 4 || i === todo.length - 1) {
            saveCache();
            const per = (Date.now() - t0) / (i + 1);
            log(`Analysed ${i + 1}/${todo.length} new games · ~${Math.ceil((per * (todo.length - i - 1)) / 60000)} min left`);
            render();
          }
        }
      }
      saveCache();
      log(state.stop ? 'Paused. Click Scan to continue where you left off.' : `Done: ${Object.keys(cache.games).length} games analysed.`);
    } catch (e) {
      console.error('[bc]', e);
      log('Error: ' + e.message);
    } finally {
      state.running = false; render();
    }
  }

  // ---------- stats ----------
  function periodKey(ts, gran) {
    const d = new Date(ts * 1000);
    const y = d.getFullYear(), mo = d.getMonth();
    if (gran === 'year') return String(y);
    if (gran === 'quarter') return `${y} Q${Math.floor(mo / 3) + 1}`;
    if (gran === 'month') return `${y}-${String(mo + 1).padStart(2, '0')}`;
    const t = new Date(Date.UTC(y, mo, d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y0) / 864e5 + 1) / 7)).padStart(2, '0')}`;
  }

  function stats() {
    const rows = Object.values(cache.games).filter((g) => state.filter === 'all' || g.tc === state.filter);
    const per = {};
    for (const g of rows) {
      const k = periodKey(g.e, state.gran);
      const p = (per[k] ||= { k, games: 0, bril: 0, withB: 0, wins: 0, winsB: 0 });
      p.games++; p.bril += g.b.length;
      if (g.res === 'W') p.wins++;
      if (g.b.length) { p.withB++; if (g.res === 'W') p.winsB++; }
    }
    const periods = Object.values(per).sort((a, b) => b.k.localeCompare(a.k));
    const total = rows.reduce((s, g) => s + g.b.length, 0);
    const gamesWithB = rows.filter((g) => g.b.length);
    const tc = {};
    rows.forEach((g) => { const t = (tc[g.tc] ||= { games: 0, bril: 0 }); t.games++; t.bril += g.b.length; });
    const col = { w: { games: 0, bril: 0 }, b: { games: 0, bril: 0 } };
    rows.forEach((g) => { col[g.c].games++; col[g.c].bril += g.b.length; });
    const ops = {};
    gamesWithB.forEach((g) => { ops[g.op || 'Unknown'] = (ops[g.op || 'Unknown'] || 0) + g.b.length; });
    const recent = gamesWithB.sort((a, b) => b.e - a.e).slice(0, 15);
    return { rows, periods, total, gamesWithB: gamesWithB.length, tc, col, ops, recent };
  }

  function toCsv() {
    const out = [['date', 'week', 'month', 'quarter', 'year', 'time_class', 'color', 'result', 'opening', 'move', 'ply', 'link']];
    for (const g of Object.values(cache.games)) for (const [ply, san] of g.b) {
      out.push([new Date(g.e * 1000).toISOString(), periodKey(g.e, 'week'), periodKey(g.e, 'month'), periodKey(g.e, 'quarter'),
        periodKey(g.e, 'year'), g.tc, g.c === 'w' ? 'white' : 'black', g.res, g.op, san, ply, link(g, ply)]);
    }
    return out.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  }
  const link = (g, ply) => `https://www.chess.com/analysis/game/${g.live ? 'live' : 'daily'}/${g.id}?move=${ply}&tab=analysis${g.c === 'b' ? '&flip=true' : ''}`;

  // ---------- panel ----------
  const css = `
  #bc2{position:fixed;right:16px;bottom:16px;z-index:999999;width:460px;max-width:calc(100vw - 32px);max-height:80vh;display:flex;flex-direction:column;
    background:#262421;color:#e8e6e3;font:13px/1.45 system-ui,Segoe UI,sans-serif;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.55)}
  #bc2 *{box-sizing:border-box}
  #bc2 header{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #3a3835}
  #bc2 header b{color:#26c2a3;font-size:14px;flex:1}
  #bc2 .x{cursor:pointer;opacity:.7;background:none;border:0;color:inherit;font-size:16px}
  #bc2 .body{overflow:auto;padding:10px 12px}
  #bc2 button.btn{padding:7px 10px;border:0;border-radius:6px;background:#81b64c;color:#fff;font-weight:600;cursor:pointer}
  #bc2 button.sec{background:#3a3835}
  #bc2 button:disabled{opacity:.5;cursor:default}
  #bc2 .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px}
  #bc2 .status{font-size:12px;opacity:.8;margin-bottom:8px;min-height:1.4em}
  #bc2 .kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:10px}
  #bc2 .kpi{background:#1f1e1c;border-radius:6px;padding:6px 8px}
  #bc2 .kpi span{display:block;font-size:11px;opacity:.7}
  #bc2 .kpi strong{font-size:17px;color:#fff}
  #bc2 .tabs{display:flex;gap:2px;border-bottom:1px solid #3a3835;margin-bottom:6px}
  #bc2 .tabs button{flex:1;padding:6px 0;background:none;border:0;border-bottom:2px solid transparent;color:#bbb;cursor:pointer;font-weight:600}
  #bc2 .tabs button.on{color:#fff;border-bottom-color:#26c2a3}
  #bc2 table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
  #bc2 th{font-size:11px;font-weight:600;opacity:.7;text-align:right;padding:3px 4px}
  #bc2 th:first-child,#bc2 td:first-child{text-align:left}
  #bc2 td{padding:3px 4px;text-align:right;border-top:1px solid #33312e}
  #bc2 td.bar{width:34%}
  #bc2 .bar i{display:block;height:8px;border-radius:4px;background:#26c2a3}
  #bc2 h4{margin:12px 0 4px;font-size:12px;opacity:.85}
  #bc2 a{color:#8fd3ff}
  #bc2 select,#bc2 input{background:#1f1e1c;color:#eee;border:1px solid #444;border-radius:5px;padding:5px}
  #bc2 details{margin-top:10px;font-size:12px}
  #bc2 .mini td{font-size:12px}`;

  const root = document.createElement('div');
  root.id = 'bc2';
  root.innerHTML = `<style>${css}</style>
    <header><b>!! Brilliant counter</b><button class="x" data-a="min" title="Minimise">–</button><button class="x" data-a="close" title="Close">✕</button></header>
    <div class="body"></div>`;
  document.body.appendChild(root);
  const body = root.querySelector('.body');
  let statusText = Object.keys(cache.games).length ? `${Object.keys(cache.games).length} games analysed earlier. Scan to add new ones.` : 'Scans all your games with Stockfish. First run takes a while; it resumes if you stop.';
  const log = (s) => { statusText = s; const el = body.querySelector('.status'); if (el) el.textContent = s; console.log('[bc]', s); };

  function render() {
    const s = stats();
    const max = Math.max(1, ...s.periods.map((p) => p.bril));
    const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
    const best = s.periods.reduce((m, p) => (p.bril > (m ? m.bril : -1) ? p : m), null);
    const granLabel = { week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' };
    body.innerHTML = `
      <div class="row">
        <button class="btn" data-a="scan" ${state.running ? 'disabled' : ''}>${Object.keys(cache.games).length ? 'Scan new games' : 'Scan all games'}</button>
        <button class="btn sec" data-a="stop" ${state.running ? '' : 'disabled'}>Pause</button>
        <button class="btn sec" data-a="csv" ${s.total ? '' : 'disabled'}>CSV</button>
        <select data-a="filter" title="Time control">
          ${['all', 'rapid', 'blitz', 'bullet', 'daily'].map((t) => `<option value="${t}" ${state.filter === t ? 'selected' : ''}>${t === 'all' ? 'All time controls' : t}</option>`).join('')}
        </select>
      </div>
      <div class="status"></div>
      <div class="kpis">
        <div class="kpi"><span>Brilliants</span><strong>${s.total}</strong></div>
        <div class="kpi"><span>Games</span><strong>${s.rows.length}</strong></div>
        <div class="kpi"><span>Per 100 games</span><strong>${s.rows.length ? ((100 * s.total) / s.rows.length).toFixed(1) : '–'}</strong></div>
        <div class="kpi"><span>Best ${granLabel[state.gran].toLowerCase()}</span><strong>${best ? esc(best.k) : '–'}</strong></div>
      </div>
      <div class="tabs">${Object.keys(granLabel).map((g) => `<button data-g="${g}" class="${state.gran === g ? 'on' : ''}">${granLabel[g]}</button>`).join('')}</div>
      <table>
        <thead><tr><th>${granLabel[state.gran]}</th><th>Games</th><th>!!</th><th>/100</th><th title="Win rate: all games / games with a brilliant">Win %</th><th></th></tr></thead>
        <tbody>${s.periods.map((p) => `<tr><td>${esc(p.k)}</td><td>${p.games}</td><td><b>${p.bril}</b></td><td>${((100 * p.bril) / p.games).toFixed(1)}</td>
          <td>${pct(p.wins, p.games)}${p.withB ? ` / ${pct(p.winsB, p.withB)}` : ''}</td>
          <td class="bar"><i style="width:${(100 * p.bril) / max}%"></i></td></tr>`).join('') || '<tr><td colspan="6">No data yet — click Scan.</td></tr>'}</tbody>
      </table>
      ${s.total ? `
      <h4>By time control</h4>
      <table class="mini"><tbody>${Object.entries(s.tc).sort((a, b) => b[1].bril - a[1].bril).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.games} games</td><td><b>${v.bril}</b> !!</td><td>${((100 * v.bril) / v.games).toFixed(1)}/100</td></tr>`).join('')}</tbody></table>
      <h4>By colour</h4>
      <table class="mini"><tbody>${['w', 'b'].map((c) => `<tr><td>${c === 'w' ? 'White' : 'Black'}</td><td>${s.col[c].games} games</td><td><b>${s.col[c].bril}</b> !!</td><td>${s.col[c].games ? ((100 * s.col[c].bril) / s.col[c].games).toFixed(1) : '–'}/100</td></tr>`).join('')}</tbody></table>
      <h4>Openings with most brilliants</h4>
      <table class="mini"><tbody>${Object.entries(s.ops).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${v}</b></td></tr>`).join('')}</tbody></table>
      <h4>Latest brilliants (${s.gamesWithB} games had at least one)</h4>
      <table class="mini"><tbody>${s.recent.map((g) => `<tr><td>${new Date(g.e * 1000).toLocaleDateString()}</td><td>${esc(g.tc)}</td><td>${g.res}</td><td>${g.b.map(([ply, san]) => `<a href="${esc(link(g, ply))}" target="_blank">${esc(san)}</a>`).join(' ')}</td></tr>`).join('')}</tbody></table>` : ''}
      <details><summary>Settings &amp; method</summary>
        <p>Brilliant = you leave material en prise (static exchange ≥ 1 pawn net), the engine rates the move best or within 0.4 pawns of best,
        you weren't already +8 or more, and you're not worse than −1 after it (mating sacrifices always count). Calibrated on 12 chess.com-confirmed brilliants (≈10/12 recovered). It is an estimate, not chess.com's own Game Review.</p>
        <div class="row">Depth <input data-a="depth" type="number" min="8" max="20" value="${lsGet('bc2:depth', BC.RULES.depth)}" style="width:60px"> (lower = faster, less exact)</div>
        <div class="row">Engine URL <input data-a="engine" value="${esc(lsGet('bc2:engine', DEFAULT_ENGINE))}" style="flex:1"></div>
        <div class="row"><button class="btn sec" data-a="reset" ${state.running ? 'disabled' : ''}>Forget all results</button></div>
      </details>`;
    body.querySelector('.status').textContent = statusText;
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-a],[data-g]');
    if (!t) return;
    if (t.dataset.g) { state.gran = t.dataset.g; render(); return; }
    const a = t.dataset.a;
    if (a === 'close') { state.stop = true; root.remove(); }
    if (a === 'min') body.style.display = body.style.display === 'none' ? '' : 'none';
    if (a === 'scan' && !state.running) scan(log);
    if (a === 'stop') { state.stop = true; log('Pausing after the current game…'); }
    if (a === 'csv') {
      const blob = new Blob([toCsv()], { type: 'text/csv' });
      const el = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${user}-brilliants.csv` });
      document.body.appendChild(el); el.click(); el.remove();
    }
    if (a === 'reset') { cache = { rules: RULES_KEY, games: {} }; saveCache(); log('Cleared.'); render(); }
  });
  root.addEventListener('change', (e) => {
    const a = e.target.dataset.a;
    if (a === 'filter') { state.filter = e.target.value; render(); }
    if (a === 'depth') lsSet('bc2:depth', Math.max(8, Math.min(20, +e.target.value || BC.RULES.depth)));
    if (a === 'engine') { lsSet('bc2:engine', e.target.value.trim() || DEFAULT_ENGINE); if (engine) { engine.stop(); engine = null; } }
  });
  render();
})();
