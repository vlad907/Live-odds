// One game across two TVs: this page is one team's half. The server picks the game, and both
// halves get the same message at the same moment, so the mascot can cross from one to the other.
(() => {
  const query = new URLSearchParams(location.search);
  const LAYOUT = query.get('layout') === 'portrait' ? 'portrait' : 'landscape';
  const SIDE = query.get('side') === 'home' ? 'home' : 'away';
  const OTHER = SIDE === 'home' ? 'away' : 'home';
  const SIZE = LAYOUT === 'portrait' ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };
  const DELAYED_MS = 3 * 60 * 1000;

  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  stage.className = `${LAYOUT} ${SIDE}`;
  const party = new Celebration(stage, SIZE.w, SIZE.h, $('panel'));

  let settings = null;
  let game = null;
  let last = null; // { id, away, home }: the scores already dealt with
  let onScreen = ''; // the score being shown; a celebration changes it when the mascot lands
  let shownArt = '';

  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const calledOff = (g) => /postponed|cancell?ed/i.test(g.statusText || '');
  const nameOf = (g, t) => (g.leagueKey.startsWith('ncaa') ? t.location : t.nick) || t.name || t.abbr;

  function statusLabel(g) {
    if (g.state === 'in') return g.statusText || 'LIVE';
    if (g.state === 'post' || calledOff(g)) return g.statusText || 'Final';
    const d = new Date(g.start);
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
  }

  function render() {
    if (!settings) return;
    $('panel').hidden = !game;
    $('empty').hidden = !!game;
    if (!game) return;
    const t = game[SIDE];
    stage.style.setProperty('--c', t.color);
    stage.style.setProperty('--ink', inkOn(t.color));
    stage.style.setProperty('--accent', settings.display.accent || '#00e676');

    const label = `${t.rank ? `#${t.rank} ` : ''}${nameOf(game, t)}`;
    const name = $('name').firstElementChild;
    if (name.textContent !== label) {
      name.textContent = label;
      $('name').style.fontSize = '';
      const room = $('name').clientWidth / name.offsetWidth;
      if (room < 1) $('name').style.fontSize = `${parseFloat(getComputedStyle($('name')).fontSize) * room * 0.98}px`;
    }
    const art = teamArt(t, game.leagueKey, { logos: settings.display.showLogos, flip: SIDE === 'home', onReady: render });
    if (art !== shownArt) $('art').innerHTML = shownArt = art;

    const scored = game.state !== 'pre' && !calledOff(game);
    $('score').classList.toggle('record', !scored);
    setText($('score').firstElementChild, scored ? onScreen : t.record || '');
    const delayed = game.state === 'in' && Date.now() - game.seenAt > DELAYED_MS;
    setText($('league'), game.league);
    setText($('notice'), settings.demoMode ? 'DEMO, NOT REAL SCORES' : delayed ? 'DELAYED' : '');
    setText($('status'), statusLabel(game));
    $('status').classList.toggle('live', game.state === 'in');
  }

  const pop = () => $('score').firstElementChild.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.3)', offset: 0.3 }, { transform: 'scale(.94)', offset: 0.6 }, { transform: 'none' }], { duration: 600, easing: 'ease-out' });

  function smallPop(points) {
    pop();
    setText($('plus'), `+${points}`);
    $('plus').animate([
      { opacity: 0, transform: 'translateY(120px) scale(.4)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.2 },
      { opacity: 1, transform: 'none', offset: 0.75 }, { opacity: 0, transform: 'translateY(-60px)' },
    ], { duration: 1500, easing: 'ease-out' });
    $('art').animate([
      { transform: 'none' }, { transform: 'translateY(-70px) rotate(-8deg) scale(1.1)', offset: 0.25 }, { transform: 'rotate(4deg)', offset: 0.55 }, { transform: 'none' },
    ], { duration: 800, easing: 'ease-out' });
  }

  function trackScores() {
    const now = game && { id: game.id, away: game.away.score, home: game.home.score };
    const before = last;
    last = now;
    const show = (value) => { onScreen = String(value ?? ''); render(); };
    if (!now) return;
    if (before?.id !== now.id || game.state !== 'in' || !settings.scores.animate) return show(now[SIDE]);
    for (const side of [SIDE, OTHER]) {
      const points = Number(now[side]) - Number(before[side]);
      const mine = side === SIDE;
      const word = points > 0 && settings.scores.takeover && !game.quiet ? shout(game.leagueKey, points) : '';
      if (word) {
        const { id, leagueKey } = game;
        const team = game[side];
        const dir = side === 'home' ? 1 : -1; // toward its own TV: away hangs on the left
        party.play({
          team: { color: team.color, name: nameOf(game, team) }, word, dir, role: mine ? 'scorer' : 'other',
          art: teamArt(team, leagueKey, { logos: settings.display.showLogos, flip: dir < 0 }),
          // by then the TVs may have moved to another game
          onHit: () => last?.id === id && mine && show(last[side]),
          onEnd: () => mine && last?.id === id && pop(),
        });
      } else if (mine && points) {
        // a correction downward just changes the number
        show(now[side]);
        if (points > 0) smallPop(points);
      }
    }
    // the other team's picture, ready before it is needed
    pictureReady(game[OTHER].art);
    if (settings.display.showLogos) pictureReady(game[OTHER].logo);
  }

  // Pressed in the control panel: plays the takeover on both TVs, changes no score.
  function testScore({ game: g, side, word, leagueKey }) {
    if (party.busy) return;
    const team = g[side];
    const dir = side === 'home' ? 1 : -1;
    party.play({
      team: { color: team.color, name: `${nameOf(g, team)} (TEST)` }, word, dir, role: side === SIDE ? 'scorer' : 'other',
      art: teamArt(team, leagueKey, { logos: settings.display.showLogos, flip: dir < 0 }),
    });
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
      game = msg.splitGame;
      trackScores();
      render();
    };
    ws.onclose = () => setTimeout(connect, 2000);
  }

  addEventListener('resize', fit);
  document.fonts?.ready.then(() => { setText($('name').firstElementChild, ''); render(); });
  fit();
  connect();
  setInterval(render, 1000);
})();
