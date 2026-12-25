// Live Scores: a few games at a time, big enough to read across a bar.
// Nothing here animates continuously, so the desktop app only repaints when a
// score, a clock or the page changes, and for a few seconds when a team scores.
// That keeps extra outputs cheap.
(() => {
  const LAYOUT = new URLSearchParams(location.search).get('layout') === 'portrait' ? 'portrait' : 'landscape';
  const SIZE = LAYOUT === 'portrait' ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };
  // games at a time -> [columns, rows]
  const GRID = {
    landscape: { 1: [1, 1], 2: [2, 1], 4: [2, 2], 6: [2, 3], 8: [2, 4] },
    portrait: { 1: [1, 1], 2: [1, 2], 4: [1, 4], 6: [1, 6], 8: [1, 8] },
  };
  const SCORED_MS = 20000; // how long a new score stays highlighted
  const CELEBRATE_MS = 4200;
  const TAKEOVER_GAP_MS = 30000; // on a busy night most scores stay on their own card
  const DELAYED_MS = 3 * 60 * 1000;

  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  stage.className = LAYOUT;

  let settings = null;
  let games = [];
  let page = 0;
  let pageStarted = Date.now();
  let shownHTML = '';
  const lastScore = new Map(); // `${game id}:${side}` -> score
  const scoredAt = new Map(); // same key -> time it last went up

  let bigScores = []; // goals, touchdowns and runs waiting for their moment
  let celebrating = false;
  let lastTakeover = 0;
  const party = new Celebration(stage, SIZE.w, SIZE.h, $('grid'));

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const timeOf = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const calledOff = (g) => /postponed|cancell?ed/i.test(g.statusText || '');

  function perScreen() {
    const n = Number(settings.scores.perScreen);
    if (GRID[LAYOUT][n]) return n;
    return [1, 2, 4].find((k) => games.length <= k) || (LAYOUT === 'portrait' ? 4 : 6);
  }

  function statusLabel(g) {
    if (g.state === 'in') return g.statusText || 'LIVE';
    if (g.state === 'post') return g.statusText || 'Final';
    const d = new Date(g.start);
    return d.toDateString() === new Date().toDateString() ? timeOf(d) : `${d.toLocaleDateString([], { weekday: 'short' })} ${timeOf(d)}`;
  }

  function oddsLine(g) {
    if (!settings.scores.showOdds || !g.odds) return '';
    const { spread, total } = g.odds;
    const parts = [];
    if (spread.home === 0) parts.push('Pick’em');
    else if (spread.home != null) parts.push(spread.home < 0 ? `${g.home.abbr} ${spread.home}` : `${g.away.abbr} ${-spread.home}`);
    if (total.line != null) parts.push(`O/U ${total.line}`);
    return parts.length ? `<span class="odds">${esc(parts.join(' · '))}</span>` : '';
  }

  const plainName = (g, t) => (g.leagueKey.startsWith('ncaa') ? t.location : t.nick) || t.name || t.abbr;
  const teamName = (g, t) => `${t.rank ? `<i>${t.rank}</i>` : ''}${esc(plainName(g, t))}`;

  function cardHTML(g) {
    const showScore = g.state !== 'pre' && !calledOff(g);
    const row = (side) => {
      const t = g[side];
      const other = g[side === 'home' ? 'away' : 'home'];
      const behind = showScore && Number(t.score) < Number(other.score);
      const scored = Date.now() - (scoredAt.get(`${g.id}:${side}`) || 0) < SCORED_MS;
      const badge = settings.display.showLogos && t.logo
        ? `<img src="${esc(t.logo)}" alt="${esc(t.abbr)}">`
        : `<b class="badge">${esc(t.abbr)}</b>`;
      return `<div class="team${behind ? ' behind' : ''}${scored ? ' scored' : ''}" style="--tc:${esc(t.color)}">
        ${badge}<span class="name">${teamName(g, t)}</span><span class="score">${showScore ? esc(t.score) : esc(t.record)}</span></div>`;
    };
    const delayed = g.state === 'in' && Date.now() - g.seenAt > DELAYED_MS;
    return `<article data-id="${esc(g.id)}" class="${g.state}${showScore ? '' : ' no-score'}${delayed ? ' delayed' : ''}">
      <div class="info"><span class="lg">${esc(g.league)}</span>${oddsLine(g)}<span class="ch">${esc(g.channels[0] || '')}</span>
        <span class="status">${esc(statusLabel(g))}${delayed ? ' · delayed' : ''}</span></div>
      ${row('away')}${row('home')}</article>`;
  }

  // Shrink a team name that is too long for its card instead of cutting it off.
  function fitNames() {
    for (const el of document.querySelectorAll('.name')) {
      if (el.scrollWidth > el.clientWidth) {
        const size = parseFloat(getComputedStyle(el).fontSize);
        el.style.fontSize = `${size * Math.max(0.55, (el.clientWidth / el.scrollWidth) * 0.98)}px`;
      }
    }
  }

  function render() {
    const now = Date.now();
    setText($('clock'), timeOf(new Date()));
    if (!settings) return;
    const s = settings.scores;
    setText($('title'), s.title || '');
    setText($('notice'), settings.demoMode ? 'DEMO, NOT REAL SCORES' : '');
    stage.style.setProperty('--accent', settings.display.accent || '#00e676');

    const per = perScreen();
    const pages = Math.max(1, Math.ceil(games.length / per));
    let turned = false;
    if (page >= pages) page = 0;
    if (pages === 1) pageStarted = now;
    else if (!celebrating && now - pageStarted >= Math.max(5, Number(s.pageSeconds) || 12) * 1000) {
      page = (page + 1) % pages;
      pageStarted = now;
      turned = true;
    }
    setText($('pages'), pages > 1 ? `${page + 1} / ${pages}` : '');
    $('empty').hidden = games.length > 0;

    const [cols, rows] = GRID[LAYOUT][per];
    const html = games.slice(page * per, (page + 1) * per).map(cardHTML).join('');
    const key = `${per}|${html}`;
    if (key === shownHTML) return;
    shownHTML = key;
    const grid = $('grid');
    grid.style.setProperty('--cols', cols);
    grid.style.setProperty('--rows', rows);
    grid.innerHTML = html;
    // One unit drives every size in a card, from whichever of its sides is tighter.
    const card = grid.firstElementChild;
    if (card) {
      grid.style.setProperty('--u', `${Math.min(card.clientHeight / 100, card.clientWidth / 210)}px`);
      // Tall cards have room for the score under the team name, much bigger.
      grid.classList.toggle('tall', card.clientHeight > card.clientWidth * 0.95);
    }
    fitNames();
    if (turned) grid.animate([{ opacity: 0 }, { opacity: 1 }], 350);
  }

  const cardOf = (id) => [...document.querySelectorAll('article')].find((el) => el.dataset.id === id);

  function popScore(id, side) {
    const el = cardOf(id)?.querySelectorAll('.score')[side === 'away' ? 0 : 1];
    el?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 700, easing: 'ease-out' });
  }

  // The team's colour sweeps over its game with the shout, then clears to the new score.
  function celebrate() {
    if (celebrating || !bigScores.length) return;
    const { id, side, text } = bigScores.shift();
    const at = games.findIndex((g) => g.id === id);
    if (at < 0) return celebrate();
    const wantedPage = Math.floor(at / perScreen());
    if (wantedPage !== page) page = wantedPage;
    pageStarted = Date.now(); // the page stays long enough to see it
    render();
    const card = cardOf(id);
    if (!card) return;
    celebrating = true;

    const g = games[at];
    const t = g[side];
    if (settings.scores.takeover && Date.now() - lastTakeover > TAKEOVER_GAP_MS) {
      lastTakeover = Date.now();
      const art = teamArt(t, g.leagueKey, { logos: settings.display.showLogos });
      party.play({ team: { color: t.color, name: plainName(g, t) }, word: text, dir: 1, role: 'scorer', art, onEnd: () => {
        celebrating = false;
        popScore(id, side);
        celebrate();
      } });
      return;
    }
    const [r, gr, b] = [1, 3, 5].map((i) => parseInt(t.color.slice(i, i + 2), 16) || 0);
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    // A letter is about half as wide as it is tall. Room is left for the pulse, and for a logo.
    const size = Math.min(h * 0.44, (w * 0.8) / (text.length * 0.5));
    const nameSize = Math.min(size * 0.42, (w * 0.86) / (plainName(g, t).length * 0.5 + 2));
    const el = document.createElement('div');
    el.className = 'celebrate';
    el.style.cssText = `left:${card.offsetLeft}px;top:${card.offsetTop}px;width:${w}px;height:${h}px;font-size:${size}px;`
      + `--tc:${esc(t.color)};--ink:${r * 0.299 + gr * 0.587 + b * 0.114 > 165 ? '#000' : '#fff'}`;
    el.innerHTML = `<div class="sweep"><div class="shout">${esc(text)}</div><div class="who" style="font-size:${nameSize}px">${
      settings.display.showLogos && t.logo ? `<img src="${esc(t.logo)}" alt="">` : ''}<span>${teamName(g, t)}</span></div></div><div class="shine"></div>`;
    stage.appendChild(el);
    const run = (sel, frames, opts) => el.querySelector(sel).animate(frames, { fill: 'both', ...opts });
    run('.shout', [
      { opacity: 0, transform: 'scale(2.2)' },
      { opacity: 1, transform: 'scale(1)', offset: 0.1, easing: 'ease-in-out' },
      { transform: 'scale(1)', offset: 0.2, easing: 'ease-in-out' },
      { transform: 'scale(1.1)', offset: 0.32, easing: 'ease-in-out' },
      { transform: 'scale(1)', offset: 0.44, easing: 'ease-in-out' },
      { transform: 'scale(1.1)', offset: 0.56, easing: 'ease-in-out' },
      { transform: 'scale(1)', offset: 0.68 },
      { opacity: 1, transform: 'scale(1)' },
    ], { delay: 250, duration: CELEBRATE_MS - 250 });
    run('.who', [{ opacity: 0, transform: 'translateY(60%)' }, { opacity: 1, transform: 'none' }], { delay: 600, duration: 350, easing: 'ease-out' });
    run('.shine', [{ transform: 'translateX(-170%) skewX(-18deg)' }, { transform: 'translateX(430%) skewX(-18deg)' }], { delay: 350, duration: 900, easing: 'ease-in-out' });
    run('.sweep', [
      { transform: 'translateX(-101%)', easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      { transform: 'none', offset: 0.09 },
      { transform: 'none', offset: 0.91, easing: 'ease-in' },
      { transform: 'translateX(101%)' },
    ], { duration: CELEBRATE_MS }).onfinish = () => {
      el.remove();
      celebrating = false;
      popScore(id, side);
      celebrate();
    };
  }

  // Pressed in the control panel: plays the takeover, changes no score.
  function testScore({ game, side, word, leagueKey }) {
    if (celebrating) return;
    celebrating = true;
    const t = game[side];
    const art = teamArt(t, leagueKey, { logos: settings.display.showLogos });
    party.play({ team: { color: t.color, name: `${plainName(game, t)} (TEST)` }, word, dir: 1, role: 'scorer', art, onEnd: () => {
      celebrating = false;
      celebrate();
    } });
  }

  function trackScores() {
    const seen = new Set();
    const pops = [];
    for (const g of games) {
      for (const side of ['away', 'home']) {
        const key = `${g.id}:${side}`;
        const score = Number(g[side].score);
        seen.add(key);
        const more = g.state === 'in' && lastScore.has(key) ? score - lastScore.get(key) : 0;
        if (more > 0) {
          scoredAt.set(key, Date.now());
          if (settings.scores.animate) {
            const text = g.quiet ? '' : shout(g.leagueKey, more); // quiet: every screen is celebrating already
            if (text) bigScores.push({ id: g.id, side, text });
            else pops.push([g.id, side]);
          }
        }
        lastScore.set(key, score);
      }
    }
    for (const key of lastScore.keys()) if (!seen.has(key)) { lastScore.delete(key); scoredAt.delete(key); }
    bigScores = bigScores.slice(-4); // a burst after an outage shouldn't run for a minute
    return pops;
  }

  function fit() {
    const k = Math.min(innerWidth / SIZE.w, innerHeight / SIZE.h);
    stage.style.transform = `translate(${(innerWidth - SIZE.w * k) / 2}px, ${(innerHeight - SIZE.h * k) / 2}px) scale(${k})`;
  }

  function connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'test') return testScore(msg);
      if (msg.type !== 'state') return;
      settings = msg.settings;
      games = msg.scoreGames;
      // fetched ahead, so they are ready the moment a team scores
      for (const g of games) if (g.state === 'in') for (const t of [g.away, g.home]) { pictureReady(t.art); if (settings.display.showLogos) pictureReady(t.logo); }
      const pops = trackScores();
      render();
      for (const [id, side] of pops) popScore(id, side);
      celebrate();
    };
    ws.onclose = () => setTimeout(connect, 2000);
  }

  // A logo that won't load becomes the team's initials.
  document.addEventListener('error', (e) => {
    if (e.target.tagName !== 'IMG') return;
    e.target.replaceWith(Object.assign(document.createElement('b'), { className: 'badge', textContent: e.target.alt }));
  }, true);

  addEventListener('resize', fit);
  document.fonts?.ready.then(() => { shownHTML = ''; render(); });
  fit();
  connect();
  setInterval(render, 1000);
})();
