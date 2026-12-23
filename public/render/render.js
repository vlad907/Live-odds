(() => {
  const params = new URLSearchParams(location.search);
  const LAYOUT = params.get('layout') === 'portrait' ? 'portrait' : 'landscape';
  const SIZE = LAYOUT === 'portrait' ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };
  // cols x rows of cards visible at once
  const GRID = {
    landscape: { comfortable: [3, 3], compact: [3, 4] },
    portrait: { comfortable: [1, 4], compact: [1, 6] },
  };
  // sportsbook board: cols x games per column
  const BOARD_GRID = {
    landscape: { comfortable: [2, 11], compact: [2, 13] },
    portrait: { comfortable: [1, 14], compact: [1, 17] },
  };

  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const board = $('board');
  const track = $('track');
  const crawlTrack = $('crawlTrack');
  stage.classList.add(LAYOUT);
  stage.classList.remove(LAYOUT === 'portrait' ? 'landscape' : 'portrait');

  let settings = null;
  let games = [];
  const cardEls = new Map(); // game id -> element
  let perPage = 9;
  let page = 0;
  let pageStarted = performance.now();
  let mode = 'page'; // resolved: static | page | scroll
  let scrollY = 0;
  let crawlX = 0;
  let crawlHalf = 0;

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtLine = (n) => (n == null ? null : n === 0 ? 'PK' : n > 0 ? `+${n}` : `${n}`);
  const fmtOdds = (n) => (n == null ? '' : n > 0 ? `+${n}` : `${n}`);
  const fmtTotal = (n) => (n == null ? null : `${n}`);

  function startLabel(g) {
    if (g.state !== 'pre') return g.statusText || '';
    const d = new Date(g.start);
    const now = new Date();
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
  }

  function trend(cur, open, invert) {
    if (cur == null || open == null || cur === open) return '';
    const up = invert ? cur < open : cur > open;
    return `<span class="trend ${up ? 'up' : 'down'}">${up ? '▲' : '▼'}</span>`;
  }

  function flashClass(g, field) {
    const f = g.flash && g.flash[field];
    if (!f || Date.now() - f.at > 8000) return '';
    return f.dir === 'up' ? ' flash-up' : ' flash-down';
  }

  function cell(main, sub, cls = '', extra = '') {
    if (main == null) return `<div class="cell na">—</div>`;
    return `<div class="cell${cls}">${extra}${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  }

  function teamBlock(t, showScore) {
    const logo = settings.display.showLogos && t.logo
      ? `<img class="logo" src="${esc(t.logo)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'logo-fallback',textContent:'${esc(t.abbr)}'}))">`
      : `<div class="logo-fallback">${esc(t.abbr)}</div>`;
    return `<div class="team">${logo}<div class="names"><span class="abbr">${esc(t.abbr)}</span><span class="nm">${esc(t.name)}${t.record ? ` · ${esc(t.record)}` : ''}</span></div>${showScore ? `<span class="score">${esc(t.score ?? '')}</span>` : ''}</div>`;
  }

  function cardHTML(g) {
    const m = settings.display.markets;
    const o = g.odds || { spread: {}, total: {}, ml: {} };
    const showScore = g.state !== 'pre';
    const heads = [];
    if (m.spread) heads.push('SPREAD');
    if (m.total) heads.push('TOTAL');
    if (m.moneyline) heads.push('MONEY');

    const row = (side) => {
      const t = g[side];
      const cells = [];
      if (m.spread) {
        cells.push(cell(fmtLine(o.spread[side]), fmtOdds(o.spread[`${side}Odds`]), flashClass(g, 'spread'),
          side === 'home' ? trend(o.spread.home, o.spread.homeOpen, true) : ''));
      }
      if (m.total) {
        const over = side === 'away';
        const tl = fmtTotal(o.total.line);
        cells.push(cell(tl == null ? null : `${over ? 'O' : 'U'} ${tl}`, fmtOdds(over ? o.total.overOdds : o.total.underOdds),
          flashClass(g, 'total'), over ? trend(o.total.line, o.total.open) : ''));
      }
      if (m.moneyline) {
        const v = o.ml[side];
        cells.push(cell(v == null ? null : fmtOdds(v), '', flashClass(g, side === 'home' ? 'mlHome' : 'mlAway'),
          trend(v, o.ml[`${side}Open`], true)));
      }
      const other = g[side === 'home' ? 'away' : 'home'];
      const leading = showScore && Number(t.score) > Number(other.score);
      return `<div class="grid-row team-row${leading ? ' leading' : ''}" style="--tc:${esc(t.color)}">${teamBlock(t, showScore)}${cells.join('')}</div>`;
    };

    const live = g.state === 'in' ? '<span class="live-dot"></span>' : '';
    const ch = g.channels.slice(0, 2).map((c) => `<span class="ch">${esc(c)}</span>`).join('');
    return `
      <div class="card-head"><span class="lg">${esc(g.league)}</span>${ch}<span class="status">${live}${esc(startLabel(g))}</span></div>
      <div class="grid-row mkt-head"><span></span>${heads.map((h) => `<span>${h}</span>`).join('')}</div>
      ${row('away')}
      ${row('home')}`;
  }

  // ---------- sportsbook board ----------
  const fmtMl = (n) => {
    if (n == null) return '';
    const a = Math.abs(n);
    const v = a >= 10000 ? `${Math.round(a / 1000)}k` : `${a}`;
    return `${n > 0 ? '+' : '-'}${v}`;
  };
  const fmtSpread = (n) => (n == null ? '' : n === 0 ? 'PK' : n > 0 ? `+${n}` : `${n}`);

  function boardName(g, t) {
    const college = g.leagueKey.startsWith('ncaa');
    const name = (college ? t.location : t.nick) || t.name || t.abbr;
    return `${t.rank ? `(${t.rank}) ` : ''}${name}`.toUpperCase();
  }

  function boardTime(g) {
    if (g.state === 'in') return g.statusText || 'LIVE';
    if (g.state === 'post') return 'FINAL';
    const d = new Date(g.start);
    const now = new Date();
    const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
    return d.toDateString() === now.toDateString() ? t : `${d.toLocaleDateString([], { weekday: 'short' }).toUpperCase()} ${t}`;
  }

  // Vegas-board convention: the favorite's row shows the spread, the other row shows the total.
  function boardLines(g) {
    const o = g.odds;
    if (!o) return { away: '', home: '' };
    const sp = o.spread.home;
    const total = o.total.line == null ? '' : `${o.total.line}`;
    if (sp == null) return { away: total, home: '' };
    if (sp <= 0) return { away: total, home: fmtSpread(sp) };
    return { away: fmtSpread(o.spread.away), home: total };
  }

  function boardHTML(g) {
    const lines = boardLines(g);
    const showScore = g.state !== 'pre';
    const a = Number(g.away.score);
    const h = Number(g.home.score);
    const lead = showScore && a !== h ? (a > h ? 'away' : 'home') : null;
    const fl = (field) => flashClass(g, field).replace('flash-', 'bfl-');
    // the line cell can hold either the spread or the total; flash on whichever moved
    const lineFlash = (side) => {
      const sp = g.odds?.spread.home;
      const holdsSpread = sp != null && ((sp <= 0 && side === 'home') || (sp > 0 && side === 'away'));
      return fl(holdsSpread ? 'spread' : 'total');
    };
    const row = (side, timeText) => {
      const t = g[side];
      const score = showScore ? `${esc(t.score ?? '')}${lead === side ? '<i class="lead">◀</i>' : ''}` : '';
      return `<div class="brow">
        <span class="b-time">${esc(timeText)}</span>
        <span class="b-team">${esc(boardName(g, t))}</span>
        <span class="b-score">${score}</span>
        <span class="b-line${lineFlash(side)}">${esc(lines[side])}</span>
        <span class="b-ml${fl(side === 'home' ? 'mlHome' : 'mlAway')}">${esc(fmtMl(g.odds?.ml[side]))}</span>
      </div>`;
    };
    return row('away', g.league) + row('home', boardTime(g));
  }

  function renderBoardHead(cols) {
    const head = $('boardHead');
    const one = '<div class="bh-col"><span>TIME</span><span>TEAM</span><span class="r">SCORE</span><span class="r">LINES</span><span class="r">ML</span></div>';
    head.innerHTML = one.repeat(cols);
    head.style.setProperty('--cols', cols);
  }

  // ---------- layout ----------
  function fit() {
    const s = Math.min(window.innerWidth / SIZE.w, window.innerHeight / SIZE.h);
    stage.style.transform = `scale(${s})`;
    stage.style.left = `${(window.innerWidth - SIZE.w * s) / 2}px`;
    stage.style.top = `${(window.innerHeight - SIZE.h * s) / 2}px`;
  }
  window.addEventListener('resize', fit);

  function applyLayout() {
    const d = settings.display;
    const isBoard = d.style === 'board';
    const table = isBoard ? BOARD_GRID : GRID;
    const [cols, rows] = table[LAYOUT][d.density] || table[LAYOUT].comfortable;
    perPage = cols * rows;
    const gap = isBoard ? 0 : parseFloat(getComputedStyle(stage).getPropertyValue('--gap')) || 22;
    if (isBoard) renderBoardHead(cols);
    const boardH = board.clientHeight - (isBoard ? $('boardHead').offsetHeight + 16 : 60); // header / track padding
    const cardH = Math.floor((boardH - gap * (rows - 1)) / rows);
    const boardW = board.clientWidth - 2 * (parseFloat(getComputedStyle(stage).getPropertyValue('--pad')) || 40);
    const cardW = (boardW - gap * (cols - 1)) / cols;
    // scale card internals from both height and width so text never overflows
    const u = Math.max(0.6, Math.min(cardH / 240, cardW / 600, 1.7));
    track.style.setProperty('--cols', cols);
    track.style.setProperty('--card-h', `${cardH}px`);
    track.style.setProperty('--mk', Object.values(d.markets).filter(Boolean).length || 1);
    stage.style.setProperty('--card-u', u);
    for (const el of cardEls.values()) el.style.setProperty('--u', u);
    track.style.setProperty('--row-step', `${cardH + gap}px`);
    track.style.setProperty('--rows', rows);
    stage.style.setProperty('--rh', `${cardH / 2}px`); // one team row on the board
    return { cols, rows, cardH, gap, u };
  }

  function applyTheme() {
    const d = settings.display;
    stage.classList.remove('theme-neon', 'theme-broadcast', 'theme-gold');
    stage.classList.add(`theme-${d.theme || 'neon'}`);
    stage.classList.toggle('style-board', d.style === 'board');
    $('boardDate').textContent = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    stage.style.setProperty('--accent', d.accent || '#00e676');
    document.body.classList.toggle('transparent', !!d.transparent);
    $('title').textContent = d.title || '';
    $('subtitle').textContent = d.subtitle || '';
    $('crawl').classList.toggle('hidden', !d.showCrawl);
  }

  // ---------- board rendering ----------
  let lastSignature = '';
  function render() {
    applyTheme();
    const L = applyLayout();
    board.classList.toggle('is-empty', games.length === 0);

    // update or create card elements
    const ids = new Set(games.map((g) => g.id));
    for (const [id, el] of cardEls) if (!ids.has(id)) { el.remove(); cardEls.delete(id); }
    const isBoard = settings.display.style === 'board';
    games.forEach((g, idx) => {
      let el = cardEls.get(g.id);
      if (!el) {
        el = document.createElement('div');
        el.style.setProperty('--u', L.u);
        cardEls.set(g.id, el);
      }
      const html = isBoard ? boardHTML(g) : cardHTML(g);
      if (el._html !== html) {
        el.innerHTML = html;
        el._html = html;
      }
      // board rows alternate green / orange per game, like a sportsbook board
      el.className = isBoard ? `bk c${idx % 2} state-${g.state}` : `card state-${g.state}`;
    });

    const want = settings.display.mode;
    const overflow = games.length > perPage;
    // auto: cards scroll, the sportsbook board flips pages (column-major, like a real board)
    const autoMode = isBoard ? 'page' : 'scroll';
    mode = !overflow ? 'static' : want === 'page' ? 'page' : want === 'scroll' ? 'scroll' : autoMode;
    track.classList.toggle('col-major', isBoard && mode !== 'scroll');

    // only rebuild the track when the set/order of games, style or mode changes
    const signature = `${settings.display.style}|${mode}|${perPage}|${games.map((g) => g.id).join(',')}`;
    if (signature !== lastSignature) {
      lastSignature = signature;
      if (mode === 'page') {
        page = Math.min(page, Math.ceil(games.length / perPage) - 1);
        showPage(page, false);
      } else {
        track.replaceChildren(...games.map((g) => cardEls.get(g.id)));
        if (mode === 'scroll') appendClones();
      }
    } else if (mode === 'scroll') {
      appendClones(); // refresh cloned copies with latest numbers
    }

    renderPills();
    renderCrawl();
    const prov = games.find((g) => g.odds?.provider)?.odds.provider;
    $('provider').textContent = prov ? `Odds: ${prov}` : '';
  }

  function appendClones() {
    for (const c of [...track.querySelectorAll('.clone')]) c.remove();
    // fill at least one full screen beyond the originals so the loop is seamless
    for (const g of games) {
      const clone = cardEls.get(g.id).cloneNode(true);
      clone.classList.add('clone');
      track.appendChild(clone);
    }
  }

  function showPage(p, animate = true) {
    const pages = Math.max(1, Math.ceil(games.length / perPage));
    page = ((p % pages) + pages) % pages;
    const slice = games.slice(page * perPage, page * perPage + perPage).map((g) => cardEls.get(g.id));
    track.style.transform = '';
    track.replaceChildren(...slice);
    slice.forEach((el, i) => {
      el.classList.remove('enter');
      if (animate) {
        void el.offsetWidth; // restart animation
        el.style.animationDelay = `${i * 70}ms`;
        el.classList.add('enter');
      }
    });
    pageStarted = performance.now();
  }

  function renderPills() {
    const counts = {};
    for (const g of games) counts[g.league] = (counts[g.league] || 0) + 1;
    const onPage = new Set(
      mode === 'page' ? games.slice(page * perPage, page * perPage + perPage).map((g) => g.league) : Object.keys(counts),
    );
    $('leaguePills').innerHTML = Object.entries(counts)
      .map(([l, n]) => `<span class="pill${onPage.has(l) ? ' on' : ''}">${esc(l)}<b>${n}</b></span>`)
      .join('');
  }

  // ---------- crawl ----------
  function crawlItem(g) {
    const o = g.odds;
    const moved = Object.values(g.flash || {}).some((f) => Date.now() - f.at < 8000);
    const mv = (field) => {
      const f = g.flash?.[field];
      return f && Date.now() - f.at < 8000 ? (f.dir === 'up' ? ' mv-up' : ' mv-down') : '';
    };
    const parts = [`<span class="cl">${esc(g.league)}</span>`];
    if (g.state === 'in') {
      parts.push(`${esc(g.away.abbr)} ${esc(g.away.score)} <span class="cv">@</span> ${esc(g.home.abbr)} ${esc(g.home.score)}`);
      parts.push(`<span class="cs">${esc(g.statusText)}</span>`);
    } else {
      parts.push(`${esc(g.away.abbr)} <span class="cv">@</span> ${esc(g.home.abbr)}`);
    }
    if (o) {
      const m = settings.display.markets;
      if (m.spread && o.spread.home != null) {
        const fav = o.spread.home <= 0 ? g.home.abbr : g.away.abbr;
        const ln = o.spread.home <= 0 ? o.spread.home : o.spread.away;
        parts.push(`<span class="${mv('spread')}">${esc(fav)} ${fmtLine(ln)}</span>`);
      }
      if (m.total && o.total.line != null) parts.push(`<span class="cv">O/U</span> <span class="${mv('total')}">${o.total.line}</span>`);
      if (m.moneyline && o.ml.home != null) {
        parts.push(`<span class="cv">ML</span> <span class="${mv('mlAway')}">${fmtOdds(o.ml.away)}</span>/<span class="${mv('mlHome')}">${fmtOdds(o.ml.home)}</span>`);
      }
    }
    return `<span class="ci${moved ? ' moved' : ''}">${parts.join(' ')}</span>`;
  }

  function renderCrawl() {
    if (!settings.display.showCrawl) return;
    const items = games.map(crawlItem).join('') || '<span class="ci">Waiting for lines…</span>';
    const vw = crawlTrack.parentElement.clientWidth || SIZE.w;
    crawlTrack.innerHTML = items;
    // repeat content until one copy is wider than the viewport, then double it for a seamless loop
    let copy = items;
    let guard = 0;
    while (crawlTrack.scrollWidth < vw && guard++ < 20) {
      copy += items;
      crawlTrack.innerHTML = copy;
    }
    crawlHalf = crawlTrack.scrollWidth;
    crawlTrack.innerHTML = copy + copy;
    if (crawlHalf > 0) crawlX = crawlX % crawlHalf;
  }

  // ---------- animation loop ----------
  // Runs every frame, so it only moves layers: a width or text set here lays the page out again.
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  let last = performance.now();
  function tick(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (settings) {
      const d = settings.display;
      // crawl
      if (d.showCrawl && crawlHalf > 0) {
        crawlX = (crawlX + (d.crawlSpeed || 140) * dt) % crawlHalf;
        crawlTrack.style.transform = `translate3d(${-crawlX}px,0,0)`;
      }
      // board
      const fill = $('pagerFill');
      if (mode === 'page') {
        const dur = Math.max(3, d.pageSeconds || 10) * 1000;
        const pct = Math.min(1, (now - pageStarted) / dur);
        fill.style.transform = `scaleX(${pct})`;
        const pages = Math.ceil(games.length / perPage);
        setText($('pagerLabel'), `${page + 1} / ${pages}`);
        if (pct >= 1) {
          showPage(page + 1);
          renderPills();
        }
      } else if (mode === 'scroll') {
        const originals = games.length;
        const firstClone = track.children[originals];
        const loopH = firstClone ? firstClone.offsetTop - track.children[0].offsetTop : 0;
        if (loopH > 0) {
          scrollY = (scrollY + (d.scrollSpeed || 40) * dt) % loopH;
          track.style.transform = `translate3d(0,${-scrollY}px,0)`;
        }
        fill.style.transform = `scaleX(${loopH ? scrollY / loopH : 0})`;
        setText($('pagerLabel'), '');
      } else {
        fill.style.transform = 'scaleX(0)';
        setText($('pagerLabel'), '');
        track.style.transform = '';
      }
    }
    requestAnimationFrame(tick);
  }

  setInterval(() => {
    $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }, 1000);
  $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  // ---------- data ----------
  function connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type !== 'state') return;
      settings = msg.settings;
      games = msg.games;
      render();
    };
    ws.onclose = () => setTimeout(connect, 2000);
  }

  fit();
  connect();
  requestAnimationFrame(tick);
  window.addEventListener('resize', () => settings && render());
})();
