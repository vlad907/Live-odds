(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let state = null;
  const NDI_LABELS = { landscape: '16:9', portrait: '9:16', scoresLandscape: 'Scores 16:9', scoresPortrait: 'Scores 9:16', awayLandscape: 'Away 16:9', homeLandscape: 'Home 16:9', awayPortrait: 'Away 9:16', homePortrait: 'Home 9:16' };

  // ---------- settings I/O ----------
  const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
  function patchFor(path, value) {
    const keys = path.split('.');
    const root = {};
    let cur = root;
    keys.slice(0, -1).forEach((k) => (cur = cur[k] = {}));
    cur[keys.at(-1)] = value;
    return root;
  }
  async function save(patch) {
    await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
  }
  const timers = {};
  function saveDebounced(key, patch, ms = 250) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(() => save(patch), ms);
  }

  // bind every [data-key] input to its settings path
  for (const el of document.querySelectorAll('[data-key]')) {
    const key = el.dataset.key;
    const read = () => {
      if (el.type === 'checkbox') return el.checked;
      if (el.type === 'range' || key === 'daysAhead' || key === 'daysBack') return Number(el.value);
      return el.value;
    };
    const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      const out = document.querySelector(`[data-out="${key}"]`);
      if (out) out.textContent = el.value;
      saveDebounced(key, patchFor(key, read()), el.type === 'text' ? 400 : 120);
    });
  }

  function syncInputs(s) {
    for (const el of document.querySelectorAll('[data-key]')) {
      if (el === document.activeElement && el.type !== 'checkbox') continue; // don't fight the user's typing
      const v = get(s, el.dataset.key);
      if (el.type === 'checkbox') el.checked = !!v;
      else if (v != null) el.value = v;
      const out = document.querySelector(`[data-out="${el.dataset.key}"]`);
      if (out) out.textContent = v;
    }
  }

  // ---------- outputs ----------
  function renderOutputs() {
    const s = state.settings;
    const st = state.outputs || {};
    const hasHost = Object.keys(st).length > 0;
    $('ndiHint').textContent = hasHost
      ? 'Each enabled output appears on the network as an NDI source with the name below.'
      : 'NDI senders run in the desktop app (npm start). This browser session can still control settings and preview.';
    const box = $('outputs');
    for (const [key, label] of [
      ['landscape', 'Live Odds 16:9 · 1920×1080'],
      ['portrait', 'Live Odds 9:16 · 1080×1920'],
      ['scoresLandscape', 'Live Scores 16:9 · 1920×1080'],
      ['scoresPortrait', 'Live Scores 9:16 · 1080×1920'],
      ['awayLandscape', 'Away team 16:9 · 1920×1080'],
      ['homeLandscape', 'Home team 16:9 · 1920×1080'],
      ['awayPortrait', 'Away team 9:16 · 1080×1920'],
      ['homePortrait', 'Home team 9:16 · 1080×1920'],
    ]) {
      const o = s.outputs[key];
      const info = st[key] || {};
      let el = box.querySelector(`[data-out-key="${key}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'output';
        el.dataset.outKey = key;
        el.innerHTML = `
          <div class="output-head"><b>${label}</b><label class="toggle"><input type="checkbox" class="en"><span>On</span></label></div>
          <div class="grid2">
            <label class="field"><span>NDI source name</span><input type="text" class="nm"></label>
            <label class="field"><span>FPS</span><select class="fps"><option>25</option><option>30</option><option>50</option><option>60</option></select></label>
          </div>
          <div class="ostat"></div>`;
        el.querySelector('.en').addEventListener('change', (e) => save({ outputs: { [key]: { enabled: e.target.checked } } }));
        el.querySelector('.nm').addEventListener('input', (e) => saveDebounced(`nm-${key}`, { outputs: { [key]: { ndiName: e.target.value } } }, 700));
        el.querySelector('.fps').addEventListener('change', (e) => save({ outputs: { [key]: { fps: Number(e.target.value) } } }));
        box.appendChild(el);
      }
      el.querySelector('.en').checked = o.enabled;
      const nm = el.querySelector('.nm');
      if (nm !== document.activeElement) nm.value = o.ndiName;
      el.querySelector('.fps').value = String(o.fps);
      const stat = el.querySelector('.ostat');
      if (!hasHost) stat.innerHTML = '<span class="muted">Not running (no desktop host)</span>';
      else if (info.error) stat.innerHTML = `<span style="color:var(--bad)">Error: ${esc(info.error)}</span>`;
      else if (info.running) stat.innerHTML = `<span style="color:var(--accent)">● Broadcasting</span> <span class="muted">· ${info.connections} receiver(s) · ${info.fpsDrawn === 0 ? 'not moving' : `${info.fpsActual ?? '–'} fps`}</span>`;
      else stat.innerHTML = '<span class="muted">Off</span>';
    }
  }

  // ---------- previews ----------
  document.querySelector('.preview-tabs').addEventListener('click', (e) => {
    const page = e.target.dataset.preview;
    if (!page) return;
    for (const b of document.querySelectorAll('[data-preview]')) b.classList.toggle('on', b === e.target);
    $('oneScreen').hidden = page === 'team';
    $('twoScreens').hidden = page !== 'team';
    if (page === 'team') return;
    for (const layout of ['landscape', 'portrait']) {
      const url = `/${page}/?layout=${layout}`;
      document.querySelector(`.preview.${layout} iframe`).src = url;
      document.querySelector(`.preview.${layout} a`).href = url;
    }
  });

  // ---------- one game on two TVs ----------
  let splitList = '';
  function renderSplit() {
    const picked = state.settings.scores.splitGame;
    const options = state.allGames.map((g) => [g.id, `${g.league}: ${g.away.name} at ${g.home.name}${g.state === 'in' ? ' (live)' : g.state === 'post' ? ' (final)' : ''}`]);
    if (picked !== 'auto' && !options.some(([id]) => id === picked)) options.push([picked, 'The game you picked is over, so it is choosing']);
    const html = [['auto', 'Automatic (a live game)'], ...options].map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join('');
    if (html !== splitList && $('splitGame') !== document.activeElement) $('splitGame').innerHTML = splitList = html;
    if ($('splitGame') !== document.activeElement) $('splitGame').value = picked;
    const g = state.splitGame;
    $('splitNow').textContent = g ? `On the two screens now: ${g.away.name} at ${g.home.name}.` : 'No game to show right now.';
  }

  // ---------- leagues & channels ----------
  function renderLeagues() {
    const on = new Set(state.settings.leagues);
    $('leagues').innerHTML = Object.entries(state.leagues)
      .map(([k, label]) => `<button class="cbtn${on.has(k) ? ' on' : ''}" data-league="${k}">${esc(label)}</button>`)
      .join('');
  }
  $('leagues').addEventListener('click', (e) => {
    const b = e.target.closest('[data-league]');
    if (!b) return;
    const set = new Set(state.settings.leagues);
    set.has(b.dataset.league) ? set.delete(b.dataset.league) : set.add(b.dataset.league);
    save({ leagues: [...set] });
  });

  function renderChannels() {
    const counts = state.channelCounts;
    const selected = state.settings.channels;
    const selLower = new Set(selected.map((c) => c.toLowerCase()));
    const names = new Map();
    for (const c of [...state.commonChannels, ...Object.keys(counts), ...selected]) {
      if (!names.has(c.toLowerCase())) names.set(c.toLowerCase(), c);
    }
    const q = $('chanSearch').value.trim().toLowerCase();
    const list = [...names.values()]
      .filter((c) => !q || c.toLowerCase().includes(q))
      .sort((a, b) => (selLower.has(b.toLowerCase()) - selLower.has(a.toLowerCase())) || (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b));
    $('channels').innerHTML = list
      .map((c) => `<button class="cbtn${selLower.has(c.toLowerCase()) ? ' on' : ''}" data-ch="${esc(c)}">${esc(c)}<em>${counts[c] || 0}</em></button>`)
      .join('');
    $('chanSummary').textContent = selected.length ? `${selected.length} selected` : 'all channels';
    $('chanAll').classList.toggle('on', !selected.length);
  }
  $('channels').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ch]');
    if (!b) return;
    const ch = b.dataset.ch;
    const cur = state.settings.channels;
    const has = cur.some((c) => c.toLowerCase() === ch.toLowerCase());
    save({ channels: has ? cur.filter((c) => c.toLowerCase() !== ch.toLowerCase()) : [...cur, ch] });
  });
  $('chanSearch').addEventListener('input', () => state && renderChannels());
  $('chanAll').addEventListener('click', () => save({ channels: [] }));

  // ---------- games ----------
  const fmt = (n) => (n == null ? '–' : n > 0 ? `+${n}` : `${n}`);
  function renderGames() {
    const hidden = new Set(state.settings.hiddenGames);
    const shown = new Set(state.games.map((g) => g.id));
    const q = $('gameSearch').value.trim().toLowerCase();
    const rows = state.allGames.filter((g) => !q || `${g.away.full} ${g.home.full} ${g.away.abbr} ${g.home.abbr}`.toLowerCase().includes(q));
    $('gameSummary').textContent = `${state.games.length} on air of ${state.allGames.length}`;
    $('gamesBody').innerHTML = rows
      .map((g) => {
        const off = hidden.has(g.id);
        let why = '';
        if (!off && !shown.has(g.id)) {
          if (g.scoresOnly) why = 'scores only';
          else if (!g.odds && state.settings.onlyWithOdds) why = 'no odds';
          else if (g.state === 'post' && !state.settings.includeFinal) why = 'final';
          else why = 'channel filter';
        }
        const status = g.state === 'in' ? `<span class="live">● ${esc(g.statusText)}</span>`
          : g.state === 'post' ? esc(g.statusText || 'Final')
          : new Date(g.start).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
        const score = g.state !== 'pre' ? ` <span class="muted">${esc(g.away.score)}-${esc(g.home.score)}</span>` : '';
        const o = g.odds;
        return `<tr class="${off ? 'off' : ''}${why ? ' filtered' : ''}">
          <td><input type="checkbox" data-game="${esc(g.id)}" ${off ? '' : 'checked'}>${why ? `<span class="why">${why}</span>` : ''}</td>
          <td>${status}</td>
          <td>${esc(g.league)}</td>
          <td><b>${esc(g.away.abbr)}</b> @ <b>${esc(g.home.abbr)}</b>${score} <span class="muted">${esc(g.away.name)} at ${esc(g.home.name)}</span></td>
          <td class="chs">${esc(g.channels.join(', ') || '—')}</td>
          <td>${o ? `${esc(g.home.abbr)} ${fmt(o.spread.home)}` : '–'}</td>
          <td>${o?.total.line ?? '–'}</td>
          <td>${o ? `${fmt(o.ml.away)} / ${fmt(o.ml.home)}` : '–'}</td>
        </tr>`;
      })
      .join('');
  }
  $('gamesBody').addEventListener('change', (e) => {
    const id = e.target.dataset.game;
    if (!id) return;
    const set = new Set(state.settings.hiddenGames);
    e.target.checked ? set.delete(id) : set.add(id);
    save({ hiddenGames: [...set] });
  });
  $('gameSearch').addEventListener('input', () => state && renderGames());
  $('showAll').addEventListener('click', () => save({ hiddenGames: [] }));
  $('hideAll').addEventListener('click', () => save({ hiddenGames: state.allGames.map((g) => g.id) }));

  // ---------- status ----------
  function renderStatus() {
    const chips = [];
    const ago = state.lastUpdate ? Math.round((Date.now() - new Date(state.lastUpdate)) / 1000) : null;
    if (state.idle) chips.push('<span class="chip warn">Every output is off. Turn one on to load games.</span>');
    else chips.push(`<span class="chip ${state.error ? 'warn' : 'ok'}">Data ${ago == null ? 'loading…' : `updated ${ago}s ago`}</span>`);
    if (state.error) chips.push(`<span class="chip bad" title="${esc(state.error)}">Feed errors</span>`);
    if (state.settings.demoMode) chips.push('<span class="chip warn">DEMO MODE</span>');
    if (state.update?.state === 'ready') chips.push(`<span class="chip warn">Update ${esc(state.update.version)} ready</span>`);
    for (const [k, o] of Object.entries(state.outputs || {})) {
      if (o.running) chips.push(`<span class="chip ok">NDI ${NDI_LABELS[k] || esc(k)} · ${o.connections} rx</span>`);
    }
    for (const url of state.lan || []) chips.push(`<span class="chip">${esc(url)}/control/</span>`);
    $('statusChips').innerHTML = chips.join('');
  }
  setInterval(() => state && renderStatus(), 1000);

  // ---------- updates ----------
  function renderUpdate() {
    const u = state.update;
    $('updatePanel').hidden = !u;
    if (!u) return;
    const btn = $('updateBtn');
    const text = {
      unsupported: `Version ${u.current}. Updates work in the installed app only.`,
      idle: `Version ${u.current}.`,
      checking: `Version ${u.current}. Checking for updates…`,
      latest: `Version ${u.current}. You're up to date.`,
      downloading: `Downloading version ${u.version}… ${u.percent ?? 0}%`,
      ready: `Version ${u.version} is ready.${u.refused ? ' Nobody pressed Yes on the Windows prompt, so nothing was installed.' : ''} Windows will ask for an OK on the screen of the PC that runs Live Odds. The NDI streams then drop for under a minute.`,
      installing: `Press Yes on the Windows prompt, on the screen of the PC that runs Live Odds. The NDI streams stay on until then.`,
      error: `Version ${u.current}. Update check failed: ${u.error || 'unknown error'}`,
    }[u.state] || `Version ${u.current}.`;
    $('updateText').textContent = text;
    btn.hidden = ['unsupported', 'checking', 'downloading', 'installing'].includes(u.state);
    btn.textContent = u.state === 'ready' ? `Restart & update to ${u.version}` : 'Check for updates';
    btn.classList.toggle('primary', u.state === 'ready');
    btn.dataset.action = u.state === 'ready' ? 'install' : 'check';
  }
  $('updateBtn').addEventListener('click', (e) => fetch(`/api/update/${e.target.dataset.action}`, { method: 'POST' }));

  $('testBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true; // until it has played
    setTimeout(() => { btn.disabled = false; }, 5000);
    await fetch('/api/test-score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: $('testKind').value }) });
  });

  // ---------- a touchdown on every screen ----------
  async function celebrate(body) {
    $('everywhereBtn').disabled = true;
    setTimeout(() => { $('everywhereBtn').disabled = false; }, 7000);
    const res = await fetch('/api/celebrate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const r = await res.json().catch(() => ({}));
    $('everywhereNote').textContent = r.error || (r.started ? `Playing on ${r.screens} screen${r.screens === 1 ? '' : 's'}.` : 'One is playing already.');
  }
  $('everywhereBtn').addEventListener('click', () => celebrate({ test: true }));
  $('offers').addEventListener('click', (e) => e.target.dataset.offer && celebrate({ id: e.target.dataset.offer }));
  function renderOffers() {
    const html = state.offers.map((o) => `<button class="btn small primary" data-offer="${esc(o.id)}">Play ${esc(o.word.toLowerCase())}: ${esc(o.team)} (${esc(o.score)})</button>`).join('');
    if ($('offers').innerHTML !== html) $('offers').innerHTML = html;
  }

  // Which of Mosaic's walls it plays on. The last one stays on.
  function renderWalls({ walls = [], error = '' }) {
    const last = walls.filter((w) => w.on).length === 1;
    $('walls').innerHTML = walls.map((w) => `<label class="toggle"><input type="checkbox" data-wall="${esc(w.id)}" ${w.on ? 'checked' : ''} ${w.on && last ? 'disabled' : ''}><span>${esc(w.name)}</span></label>`).join('') + (error ? `<p class="hint">${esc(error)}</p>` : '');
  }
  const loadWalls = () => fetch('/api/walls').then((r) => r.json()).then(renderWalls).catch(() => {});
  $('walls').addEventListener('change', async (e) => {
    await fetch('/api/walls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: e.target.dataset.wall, on: e.target.checked }) }).catch(() => {});
    loadWalls();
  });
  loadWalls();
  setInterval(loadWalls, 5000);

  $('refreshBtn').addEventListener('click', () => fetch('/api/refresh', { method: 'POST' }));

  // ---------- live connection ----------
  function connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type !== 'state') return;
      state = msg;
      $('version').textContent = `Version ${state.version}`;
      renderSplit();
      renderOffers();
      syncInputs(state.settings);
      renderOutputs();
      renderLeagues();
      renderChannels();
      renderGames();
      renderStatus();
      renderUpdate();
    };
    ws.onclose = () => setTimeout(connect, 2000);
  }
  connect();
})();
