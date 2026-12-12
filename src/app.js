// Brilliant Counter — standalone app (website + Chrome extension page).
// Uses only chess.com's documented Published-Data API and a bundled open-source Stockfish.
// Copyright (c) 2026 Dmytro Zahorodnii — MIT License.
(function () {
  'use strict';
  const ENGINE_URL = 'engine/stockfish-19-lite-single.js';
  const API = 'https://api.chess.com/pub/player/';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('[bc] storage', e); } },
  };
  const RULES_KEY = JSON.stringify(BC.RULES);

  // ---------- state ----------
  const state = { user: '', cache: null, running: false, stop: false, filter: 'all', gran: 'quarter', period: null, onlyB: false, status: '', progress: 0 };
  const cacheKey = (u) => `bc3:${u.toLowerCase()}`;
  function loadUser(u) {
    state.user = u;
    state.period = null;
    let c = ls.get(cacheKey(u), null);
    if (!c || c.rules !== RULES_KEY) c = { rules: RULES_KEY, games: {} };
    state.cache = c;
    ls.set('bc3:lastUser', u);
  }
  const save = () => ls.set(cacheKey(state.user), state.cache);
  const log = (s, p) => { state.status = s; if (p !== undefined) state.progress = p; const el = $('#status'); if (el) el.textContent = s; const b = $('#bar i'); if (b) b.style.width = state.progress * 100 + '%'; };

  // ---------- network (sequential requests: chess.com's API is unlimited for serial access) ----------
  async function getJSON(url) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (r.status === 429) { await sleep(2000 * (attempt + 1)); continue; }
      if (r.status === 404) throw new Error('Player not found on chess.com');
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return r.json();
    }
    throw new Error('chess.com API is rate limiting, try again in a minute');
  }

  // ---------- engine ----------
  let engine = null;
  function startEngine() {
    return new Promise((resolve, reject) => {
      const w = new Worker(ENGINE_URL);
      const listeners = new Set();
      w.onmessage = (e) => listeners.forEach((f) => f(String(e.data)));
      w.onerror = (e) => reject(new Error('Engine failed to load: ' + (e.message || ENGINE_URL)));
      const t = setTimeout(() => reject(new Error('Engine did not start')), 30000);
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
      };
      w.postMessage('uci');
      w.postMessage('setoption name Hash value 64');
      w.postMessage('isready');
    });
  }

  // ---------- scan ----------
  const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
  async function scan() {
    const user = state.user;
    state.running = true; state.stop = false; render();
    try {
      log('Loading the game list from chess.com…', 0);
      const { archives } = await getJSON(`${API}${encodeURIComponent(user)}/games/archives`);
      let games = [];
      for (let i = 0; i < archives.length; i++) {
        log(`Loading game list ${i + 1}/${archives.length}…`, 0);
        const ms = (await getJSON(archives[i])).games.filter((g) => g.rules === 'chess' && g.pgn && !/\[SetUp "1"\]/.test(g.pgn));
        games = games.concat(ms);
        await sleep(100);
      }
      const todo = games.filter((g) => !state.cache.games[g.uuid]);
      log(`${games.length} games, ${games.length - todo.length} already analysed, ${todo.length} to go. Starting engine…`, 0);
      if (todo.length) {
        engine = engine || (await startEngine());
        const depth = ls.get('bc3:depth', BC.RULES.depth);
        const t0 = Date.now();
        for (let i = 0; i < todo.length && !state.stop; i++) {
          const g = todo[i];
          engine.newGame();
          const r = await BC.analyseGame(Chess, g, user, (fen) => engine.evaluate(fen, depth));
          const me = r.color === 'w' ? g.white : g.black, opp = r.color === 'w' ? g.black : g.white;
          state.cache.games[g.uuid] = {
            e: g.end_time, tc: g.time_class, c: r.color,
            res: me.result === 'win' ? 'W' : DRAWS.includes(me.result) ? 'D' : 'L',
            id: (g.url || '').split('/').pop(), live: /\/live\//.test(g.url || ''),
            op: (g.eco || '').split('/').pop().replace(/-/g, ' ').slice(0, 70),
            vs: opp.username, vr: opp.rating, mr: me.rating, n: Math.ceil(r.plies / 2),
            b: r.brilliants.map((x) => [x.ply, x.san]),
          };
          if (i % 5 === 4 || i === todo.length - 1) {
            save();
            const per = (Date.now() - t0) / (i + 1);
            log(`Analysed ${i + 1}/${todo.length} new games · about ${Math.max(1, Math.ceil((per * (todo.length - i - 1)) / 60000))} min left`, (i + 1) / todo.length);
            render();
          }
        }
      }
      save();
      log(state.stop ? 'Paused. Click Scan to continue where you left off.' : `Done: ${Object.keys(state.cache.games).length} games analysed.`, state.stop ? state.progress : 1);
    } catch (e) {
      console.error('[bc]', e);
      log('Error: ' + e.message);
    } finally {
      state.running = false; render();
    }
  }

  // ---------- stats ----------
  function periodKey(ts, gran) {
    const d = new Date(ts * 1000), y = d.getFullYear(), mo = d.getMonth();
    if (gran === 'year') return String(y);
    if (gran === 'quarter') return `${y} Q${Math.floor(mo / 3) + 1}`;
    if (gran === 'month') return `${y}-${String(mo + 1).padStart(2, '0')}`;
    const t = new Date(Date.UTC(y, mo, d.getDate())), day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y0) / 864e5 + 1) / 7)).padStart(2, '0')}`;
  }
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function periodLabel(k, gran) {
    if (gran === 'month') { const [y, m] = k.split('-'); return `${MONTHS[+m - 1]} ${y}`; }
    if (gran === 'week') { const [y, w] = k.split('-W'); return `Week ${+w}, ${y}`; }
    return k;
  }
  const rows = () => Object.values(state.cache.games).filter((g) => state.filter === 'all' || g.tc === state.filter);
  function aggregate(list) {
    const per = {};
    for (const g of list) {
      const k = periodKey(g.e, state.gran);
      const p = (per[k] ||= { k, games: 0, bril: 0, withB: 0, wins: 0, winsB: 0 });
      p.games++; p.bril += g.b.length;
      if (g.res === 'W') p.wins++;
      if (g.b.length) { p.withB++; if (g.res === 'W') p.winsB++; }
    }
    return Object.values(per).sort((a, b) => b.k.localeCompare(a.k));
  }
  const gameUrl = (g) => `https://www.chess.com/game/${g.live ? 'live' : 'daily'}/${g.id}`;
  const moveUrl = (g, ply) => `https://www.chess.com/analysis/game/${g.live ? 'live' : 'daily'}/${g.id}?move=${ply}&tab=analysis${g.c === 'b' ? '&flip=true' : ''}`;
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const per100 = (a, b) => (b ? ((100 * a) / b).toFixed(1) : '–');
  const fmtDate = (ts) => new Date(ts * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const RES = { W: 'Win', L: 'Loss', D: 'Draw' };

  function toCsv() {
    const out = [['date', 'week', 'month', 'quarter', 'year', 'time_class', 'color', 'opponent', 'opponent_rating', 'my_rating', 'result', 'opening', 'brilliants', 'brilliant_moves', 'game_url']];
    for (const g of Object.values(state.cache.games).sort((a, b) => a.e - b.e)) {
      out.push([new Date(g.e * 1000).toISOString(), periodKey(g.e, 'week'), periodKey(g.e, 'month'), periodKey(g.e, 'quarter'), periodKey(g.e, 'year'),
        g.tc, g.c === 'w' ? 'white' : 'black', g.vs || '', g.vr || '', g.mr || '', RES[g.res], g.op, g.b.length, g.b.map(([p, s]) => `${s}@${p}`).join(' '), gameUrl(g)]);
    }
    return out.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  // ---------- render ----------
  const GRANS = { week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' };
  function render() {
    const app = $('#app');
    if (!state.user) { app.innerHTML = ''; return; }
    const list = rows();
    const total = list.reduce((s, g) => s + g.b.length, 0);
    const periods = aggregate(list);
    const max = Math.max(1, ...periods.map((p) => p.bril));
    const best = periods.reduce((m, p) => (p.bril > (m ? m.bril : -1) ? p : m), null);
    const analysed = Object.keys(state.cache.games).length;

    app.innerHTML = `
      <section class="controls">
        <button class="btn" data-a="scan" ${state.running ? 'disabled' : ''}>${analysed ? 'Scan new games' : 'Scan all games'}</button>
        <button class="btn sec" data-a="stop" ${state.running ? '' : 'disabled'}>Pause</button>
        <button class="btn sec" data-a="csv" ${analysed ? '' : 'disabled'}>Download CSV</button>
        <label>Time control <select data-a="filter">${['all', 'rapid', 'blitz', 'bullet', 'daily'].map((t) => `<option value="${t}" ${state.filter === t ? 'selected' : ''}>${t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select></label>
      </section>
      <div class="statusrow"><div id="bar" class="bar ${state.running ? 'on' : ''}"><i style="width:${state.progress * 100}%"></i></div><p id="status">${esc(state.status || (analysed ? `${analysed} games analysed earlier for ${state.user}. Scan to add new games.` : `Nothing analysed yet for ${state.user}. The first scan goes through every game and can take a while; you can pause and continue later.`))}</p></div>
      <section class="kpis">
        <div><span>Brilliants</span><strong>${total}</strong></div>
        <div><span>Games</span><strong>${list.length}</strong></div>
        <div><span>Per 100 games</span><strong>${per100(total, list.length)}</strong></div>
        <div><span>Best ${GRANS[state.gran].toLowerCase()}</span><strong>${best && best.bril ? esc(periodLabel(best.k, state.gran)) : '–'}</strong></div>
      </section>
      <nav class="tabs">${Object.entries(GRANS).map(([g, l]) => `<button data-g="${g}" class="${state.gran === g ? 'on' : ''}">${l}</button>`).join('')}</nav>
      ${state.period ? detail(list) : overview(periods, max)}
      ${!state.period && total ? breakdowns(list) : ''}`;
  }

  function overview(periods, max) {
    if (!periods.length) return '<p class="empty">No games yet. Click <b>Scan all games</b>.</p>';
    return `<p class="hint">Click a ${GRANS[state.gran].toLowerCase()} to see all its games.</p>
      <div class="scroll"><table class="periods">
        <thead><tr><th>${GRANS[state.gran]}</th><th>Games</th><th>!!</th><th>/100</th><th title="Win rate in all games / in games with a brilliant">Win %</th><th class="barcol"></th></tr></thead>
        <tbody>${periods.map((p) => `<tr data-p="${esc(p.k)}" tabindex="0">
          <td><a href="#" data-p="${esc(p.k)}">${esc(periodLabel(p.k, state.gran))}</a></td><td>${p.games}</td><td><b>${p.bril}</b></td><td>${per100(p.bril, p.games)}</td>
          <td>${pct(p.wins, p.games)}${p.withB ? ` / ${pct(p.winsB, p.withB)}` : ''}</td>
          <td class="barcol"><i style="width:${(100 * p.bril) / max}%"></i></td></tr>`).join('')}</tbody>
      </table></div>`;
  }

  function detail(list) {
    const inP = list.filter((g) => periodKey(g.e, state.gran) === state.period).sort((a, b) => b.e - a.e);
    const shown = state.onlyB ? inP.filter((g) => g.b.length) : inP;
    const bril = inP.reduce((s, g) => s + g.b.length, 0);
    const wins = inP.filter((g) => g.res === 'W').length;
    return `<section class="detail">
      <div class="dhead">
        <button class="btn sec" data-a="back">← All ${GRANS[state.gran].toLowerCase()}s</button>
        <h2>${esc(periodLabel(state.period, state.gran))}</h2>
        <p>${inP.length} games · <b>${bril}</b> brilliants · ${per100(bril, inP.length)} per 100 games · ${pct(wins, inP.length)}% won</p>
        <label class="chk"><input type="checkbox" data-a="onlyB" ${state.onlyB ? 'checked' : ''}> Only games with a brilliant</label>
      </div>
      <div class="scroll"><table class="games">
        <thead><tr><th>Date</th><th>Time</th><th>Colour</th><th>Opponent</th><th>Result</th><th>Opening</th><th>Moves</th><th>Brilliants</th><th></th></tr></thead>
        <tbody>${shown.map((g) => `<tr class="${g.b.length ? 'hasb' : ''}">
          <td>${fmtDate(g.e)}</td><td>${esc(g.tc)}</td><td>${g.c === 'w' ? 'White' : 'Black'}</td>
          <td>${esc(g.vs || '?')}${g.vr ? ` <small>(${esc(g.vr)})</small>` : ''}</td>
          <td class="r${g.res}">${RES[g.res]}</td><td class="op">${esc(g.op)}</td><td>${g.n || ''}</td>
          <td>${g.b.map(([ply, san]) => `<a class="mv" href="${esc(moveUrl(g, ply))}" target="_blank" rel="noopener">!! ${esc(san)}</a>`).join(' ')}</td>
          <td><a href="${esc(gameUrl(g))}" target="_blank" rel="noopener">Open game</a></td></tr>`).join('') || '<tr><td colspan="9">No games.</td></tr>'}</tbody>
      </table></div></section>`;
  }

  function breakdowns(list) {
    const tc = {}, col = { w: { g: 0, b: 0 }, b: { g: 0, b: 0 } }, ops = {};
    for (const g of list) {
      (tc[g.tc] ||= { g: 0, b: 0 }); tc[g.tc].g++; tc[g.tc].b += g.b.length;
      col[g.c].g++; col[g.c].b += g.b.length;
      if (g.b.length) ops[g.op || 'Unknown'] = (ops[g.op || 'Unknown'] || 0) + g.b.length;
    }
    const recent = list.filter((g) => g.b.length).sort((a, b) => b.e - a.e).slice(0, 12);
    const mini = (rowsHtml) => `<table class="mini"><tbody>${rowsHtml}</tbody></table>`;
    return `<section class="grid">
      <div><h3>By time control</h3>${mini(Object.entries(tc).sort((a, b) => b[1].b - a[1].b).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.g} games</td><td><b>${v.b}</b> !!</td><td>${per100(v.b, v.g)}/100</td></tr>`).join(''))}</div>
      <div><h3>By colour</h3>${mini(['w', 'b'].map((c) => `<tr><td>${c === 'w' ? 'White' : 'Black'}</td><td>${col[c].g} games</td><td><b>${col[c].b}</b> !!</td><td>${per100(col[c].b, col[c].g)}/100</td></tr>`).join(''))}</div>
      <div><h3>Openings with most brilliants</h3>${mini(Object.entries(ops).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${v}</b></td></tr>`).join(''))}</div>
      <div><h3>Latest brilliants</h3>${mini(recent.map((g) => `<tr><td>${fmtDate(g.e)}</td><td>vs ${esc(g.vs || '?')}</td><td>${g.b.map(([ply, san]) => `<a class="mv" href="${esc(moveUrl(g, ply))}" target="_blank" rel="noopener">!! ${esc(san)}</a>`).join(' ')}</td></tr>`).join(''))}</div>
    </section>`;
  }

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-a],[data-g],[data-p]');
    if (!t) return;
    if (t.dataset.g) { state.gran = t.dataset.g; state.period = null; render(); return; }
    if (t.dataset.p !== undefined && !t.dataset.a) { e.preventDefault(); state.period = t.dataset.p; render(); window.scrollTo({ top: $('#app').offsetTop - 10 }); return; }
    const a = t.dataset.a;
    if (a === 'scan' && !state.running) scan();
    if (a === 'stop') { state.stop = true; log('Pausing after the current game…'); }
    if (a === 'back') { state.period = null; render(); }
    if (a === 'csv') {
      const el = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([toCsv()], { type: 'text/csv' })), download: `${state.user}-brilliants.csv` });
      document.body.appendChild(el); el.click(); el.remove();
    }
    if (a === 'reset' && !state.running && state.user) { state.cache = { rules: RULES_KEY, games: {} }; save(); log('Results cleared.', 0); render(); }
  });
  document.addEventListener('keydown', (e) => { const tr = e.target.closest && e.target.closest('tr[data-p]'); if (tr && e.key === 'Enter') { state.period = tr.dataset.p; render(); } });
  document.addEventListener('change', (e) => {
    const a = e.target.dataset.a;
    if (a === 'filter') { state.filter = e.target.value; render(); }
    if (a === 'onlyB') { state.onlyB = e.target.checked; render(); }
    if (a === 'depth') ls.set('bc3:depth', +e.target.value);
  });
  $('#userform').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = $('#user').value.trim().replace(/^.*\/member\//, '').replace(/[/?#].*$/, '');
    if (!u || state.running) return;
    loadUser(u);
    state.status = '';
    render();
    if (!Object.keys(state.cache.games).length) scan();
  });
  const depthSel = $('#depth');
  if (depthSel) depthSel.value = String(ls.get('bc3:depth', BC.RULES.depth));

  // start: ?user=… or last used
  const q = new URLSearchParams(location.search).get('user') || ls.get('bc3:lastUser', '');
  if (q) { $('#user').value = q; loadUser(q); }
  render();
})();
