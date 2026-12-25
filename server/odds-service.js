import { EventEmitter } from 'node:events';
import { LEAGUES, canonicalChannel } from './leagues.js';
import { Moments } from './moments.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports';
const FLASH_MS = 8000;
const CLOSING_RETRY_MS = 30 * 60 * 1000; // re-ask for a finished game's lines if ESPN had none
const CLOSING_CONCURRENCY = 6;
const SCORES_WINDOW_MS = 18 * 60 * 60 * 1000; // Live Scores shows games starting this close to now
const STALE_KEEP_MS = 15 * 60 * 1000; // how long Live Scores keeps a game its league's feed stopped returning

function ymd(d) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

// "+130" -> 130, "-155" -> -155, "EVEN" -> 100
function american(v) {
  if (v == null || v === '') return null;
  if (String(v).toUpperCase() === 'EVEN') return 100;
  if (!/\d/.test(String(v))) return null; // "OFF", "--", etc.
  const n = Number(String(v).replace(/[^\d.+-]/g, ''));
  return Number.isFinite(n) && n !== 0 ? n : null;
}

// "o237.5" / "-3.5" / "PK" -> number
function line(v) {
  if (v == null || v === '') return null;
  if (/^pk$/i.test(String(v))) return 0;
  if (!/\d/.test(String(v))) return null;
  const n = Number(String(v).replace(/^[ou]/i, ''));
  return Number.isFinite(n) ? n : null;
}

function team(c) {
  const t = c.team || {};
  const record = (c.records || []).find((r) => r.type === 'total' || r.name === 'overall');
  const rank = c.curatedRank?.current;
  return {
    abbr: t.abbreviation || t.shortDisplayName || '?',
    name: t.shortDisplayName || t.name || t.displayName || '',
    full: t.displayName || '',
    location: t.location || '', // "Boston College" — used for college names on the board
    nick: t.name || '', // "Flames" — used for pro names on the board
    rank: rank && rank < 99 ? rank : null, // AP / CFP ranking (99 = unranked)
    logo: t.logo || '',
    color: t.color ? `#${t.color}` : '#555555',
    altColor: t.alternateColor ? `#${t.alternateColor}` : '',
    score: c.score ?? null,
    record: record?.summary || '',
  };
}

function parseOdds(o) {
  if (!o) return null;
  const ps = o.pointSpread || {};
  const tot = o.total || {};
  const ml = o.moneyline || {};
  const homeSpread = line(ps.home?.close?.line) ?? (typeof o.spread === 'number' ? o.spread : null);
  const total = line(tot.over?.close?.line) ?? (typeof o.overUnder === 'number' ? o.overUnder : null);
  const odds = {
    provider: o.provider?.displayName || o.provider?.name || '',
    details: o.details || '',
    spread: {
      home: homeSpread,
      away: line(ps.away?.close?.line) ?? (homeSpread == null ? null : -homeSpread),
      homeOdds: american(ps.home?.close?.odds),
      awayOdds: american(ps.away?.close?.odds),
      homeOpen: line(ps.home?.open?.line),
    },
    total: {
      line: total,
      overOdds: american(tot.over?.close?.odds),
      underOdds: american(tot.under?.close?.odds),
      open: line(tot.over?.open?.line),
    },
    ml: {
      home: american(ml.home?.close?.odds),
      away: american(ml.away?.close?.odds),
      homeOpen: american(ml.home?.open?.odds),
      awayOpen: american(ml.away?.open?.odds),
    },
  };
  const hasAny = odds.spread.home != null || odds.total.line != null || odds.ml.home != null;
  return hasAny ? odds : null;
}

function normalize(event, leagueKey) {
  const comp = event.competitions?.[0] || {};
  const home = comp.competitors?.find((c) => c.homeAway === 'home') || comp.competitors?.[0] || {};
  const away = comp.competitors?.find((c) => c.homeAway === 'away') || comp.competitors?.[1] || {};
  const status = event.status?.type || comp.status?.type || {};

  const channels = new Set();
  for (const b of comp.broadcasts || []) for (const n of b.names || []) channels.add(canonicalChannel(n));
  for (const g of comp.geoBroadcasts || []) if (g.media?.shortName) channels.add(canonicalChannel(g.media.shortName));

  return {
    id: String(event.id),
    league: LEAGUES[leagueKey].label,
    leagueKey,
    start: event.date,
    state: status.state || 'pre', // pre | in | post
    statusText: status.state === 'in' ? status.shortDetail || status.detail : status.state === 'post' ? status.shortDetail || 'Final' : '',
    home: team(home),
    away: team(away),
    channels: [...channels].filter(Boolean),
    odds: parseOdds(comp.odds?.[0]),
    flash: {},
    seenAt: Date.now(),
  };
}

// ---- demo helpers ---------------------------------------------------------
const DEMO_TEAMS = [
  ['MET', 'Meteors', '#ff3d00'], ['HAR', 'Harbor Hawks', '#2979ff'], ['SUM', 'Summit Kings', '#ffd600'],
  ['RIV', 'River Wolves', '#00bfa5'], ['IRN', 'Iron Giants', '#9e9e9e'], ['COA', 'Coast Waves', '#00b8d4'],
  ['DES', 'Desert Storm', '#ff9100'], ['NOR', 'North Stars', '#651fff'], ['BAY', 'Bay Pilots', '#d50000'],
  ['PIN', 'Pine Bears', '#2e7d32'], ['CAP', 'Capital Eagles', '#c51162'], ['LAK', 'Lakeshore Fleet', '#0091ea'],
];
const DEMO_CHANNELS = ['ESPN', 'FOX', 'CBS', 'NBC', 'TNT', 'ABC'];

function demoGames() {
  const now = Date.now();
  const games = [];
  for (let i = 0; i < 6; i++) {
    const [a, h] = [DEMO_TEAMS[i * 2], DEMO_TEAMS[i * 2 + 1]];
    const live = i < 3;
    const spread = -(1.5 + (i % 4) * 2);
    games.push({
      id: `demo-${i}`,
      league: ['NFL', 'NBA', 'NHL'][i % 3],
      leagueKey: ['nfl', 'nba', 'nhl'][i % 3],
      start: new Date(now + (live ? -3600e3 : (i + 1) * 3600e3)).toISOString(),
      state: live ? 'in' : 'pre',
      statusText: live ? ['Q3 8:41', '2nd 4:12', 'P2 11:03'][i] : '',
      away: { abbr: a[0], mascot: a[0], name: a[1], full: a[1], logo: '', color: a[2], score: live ? String(10 + i * 7) : null, record: '6-4' },
      home: { abbr: h[0], mascot: h[0], name: h[1], full: h[1], logo: '', color: h[2], score: live ? String(14 + i * 5) : null, record: '7-3' },
      channels: [DEMO_CHANNELS[i % DEMO_CHANNELS.length]],
      odds: {
        provider: 'Demo Book', details: '',
        spread: { home: spread, away: -spread, homeOdds: -110, awayOdds: -110, homeOpen: spread + 1 },
        total: { line: 44.5 + i * 3, overOdds: -110, underOdds: -110, open: 44.5 + i * 3 },
        ml: { home: -150 - i * 20, away: 130 + i * 15, homeOpen: -140, awayOpen: 120 },
      },
      flash: {},
      seenAt: now,
    });
  }
  return games;
}

// what the control panel's test can show, and the sport whose ball flies when a team has no logo
const TEST_SCORES = {
  touchdown: { word: 'TOUCHDOWN', leagueKey: 'nfl' },
  fieldgoal: { word: 'FIELD GOAL', leagueKey: 'nfl' },
  goal: { word: 'GOAL', leagueKey: 'nhl' },
  run: { word: 'RUN SCORES', leagueKey: 'mlb' },
};

const ODDS_OUTPUTS = ['landscape', 'portrait'];
const scoresOn = (s) => Object.entries(s.outputs).some(([key, o]) => o.enabled && !ODDS_OUTPUTS.includes(key));

// ---- service --------------------------------------------------------------
export class OddsService extends EventEmitter {
  constructor(settings, { idleWhenOff = false } = {}) {
    super();
    this.settings = settings;
    this.idleWhenOff = idleWhenOff;
    this.games = new Map();
    this.lastValues = new Map(); // `${id}:${field}` -> number, for movement flashes
    // ESPN drops odds from the scoreboard once a game ends; the game summary still has
    // the closing line. id -> { odds, at }
    this.closing = new Map();
    this.closingBusy = false;
    this.moments = new Moments({
      holdMs: () => Math.max(0, Number(this.settings.get().everywhere.hold) || 0) * 1000,
      gameOf: (id) => this.games.get(id),
      isShown: (g) => this.scoreGames().some((o) => o.id === g.id),
    });
    this.moments.on('shown', () => this.emit('update'));
    this.lastUpdate = null;
    this.error = null;
    this.timer = null;
    this.demoTimer = null;
    // Only re-fetch when a setting that affects the data changes (not on display tweaks).
    const dataKey = (s) => JSON.stringify([s.leagues, s.daysAhead, s.daysBack, s.includeFinal, s.pollSeconds, s.demoMode, scoresOn(s), this.idle()]);
    let lastKey = dataKey(settings.get());
    settings.on('change', (s) => {
      const key = dataKey(s);
      if (key !== lastKey) {
        lastKey = key;
        this.restart();
      }
    });
  }

  // Nothing is sent anywhere, so there is no reason to keep asking the feed.
  idle() {
    return this.idleWhenOff && !Object.values(this.settings.get().outputs).some((o) => o.enabled);
  }

  start() {
    this.restart();
  }

  restart() {
    clearTimeout(this.timer);
    clearInterval(this.demoTimer);
    if (this.idle()) return;
    this.poll();
    if (this.settings.get().demoMode) this.demoTimer = setInterval(() => this.jitter(), 4000);
  }

  async poll() {
    clearTimeout(this.timer);
    const s = this.settings.get();
    // ESPN rejects date ranges on most leagues, so request each day separately.
    const days = [];
    const back = s.includeFinal ? Math.min(7, Math.max(0, Number(s.daysBack) || 0)) : 0;
    for (let i = -back; i <= Math.min(7, Math.max(0, Number(s.daysAhead) || 0)); i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      days.push(ymd(d));
    }
    const jobs = s.leagues.filter((k) => LEAGUES[k]).flatMap((key) => days.map((day) => [key, day]));
    // Late games are listed under yesterday once midnight passes. Live Scores needs them;
    // they are marked scoresOnly so the odds screens stay as they were.
    if (scoresOn(s) && back === 0 && new Date().getHours() < 6) {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      for (const key of s.leagues) if (LEAGUES[key]) jobs.push([key, ymd(y), true]);
    }

    const results = await Promise.allSettled(
      jobs.map(async ([key, day, scoresOnly]) => {
        const L = LEAGUES[key];
        const url = `${ESPN}/${L.path}/scoreboard?dates=${day}${L.query ? `&${L.query}` : ''}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`${L.label}: HTTP ${res.status}`);
        const data = await res.json();
        return (data.events || []).map((e) => ({ ...normalize(e, key), scoresOnly: !!scoresOnly }));
      }),
    );

    const fresh = new Map();
    const errors = [];
    const failed = new Set();
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        for (const g of r.value) if (!g.scoresOnly || !fresh.has(g.id)) fresh.set(g.id, g);
      } else {
        errors.push(r.reason?.message || String(r.reason));
        failed.add(jobs[i][0]);
      }
    });
    if (s.demoMode && fresh.size === 0) for (const g of demoGames()) fresh.set(g.id, g);

    // Keep a game's odds when a live poll briefly drops them (ESPN often does mid-game),
    // and keep demo-jittered values when in demo mode.
    for (const [id, g] of fresh) {
      const prev = this.games.get(id);
      if (prev && id.startsWith('demo-')) {
        prev.seenAt = Date.now();
        fresh.set(id, prev);
        continue;
      }
      if (prev && (!g.odds || s.demoMode) && prev.odds) g.odds = prev.odds;
      if (!g.odds && g.state === 'post') g.odds = this.closing.get(id)?.odds || null;
      if (prev) g.flash = prev.flash;
      this.moments.take(g, prev);
      this.trackMoves(g);
    }

    // When a league's feed fails, Live Scores keeps its last scores for a while, marked as delayed.
    if (scoresOn(s)) {
      for (const [id, g] of this.games) {
        if (!fresh.has(id) && failed.has(g.leagueKey) && Date.now() - g.seenAt < STALE_KEEP_MS) {
          fresh.set(id, { ...g, scoresOnly: true });
        }
      }
    }

    this.games = fresh;
    this.error = errors.length ? errors.join('; ') : null;
    this.lastUpdate = new Date().toISOString();
    this.emit('update');
    if (s.includeFinal && !s.demoMode) this.fillClosingLines();

    const anyLive = [...fresh.values()].some((g) => g.state === 'in');
    const secs = Math.max(10, Number(s.pollSeconds) || 30) * (anyLive ? 1 : 2);
    this.timer = setTimeout(() => this.poll(), secs * 1000);
  }

  // Look up closing lines for finished games the scoreboard returned without odds.
  // Only for games that would otherwise be on air, and each game at most every 30 min.
  async fillClosingLines() {
    if (this.closingBusy) return;
    const now = Date.now();
    const todo = this.candidates({ ignoreOdds: true }).filter((g) => {
      if (g.state !== 'post' || g.odds) return false;
      const c = this.closing.get(g.id);
      return !c || (!c.odds && now - c.at > CLOSING_RETRY_MS);
    });
    if (!todo.length) return;
    this.closingBusy = true;
    let found = 0;
    const worker = async () => {
      for (let g = todo.shift(); g; g = todo.shift()) {
        let odds = null;
        try {
          const L = LEAGUES[g.leagueKey];
          const res = await fetch(`${ESPN}/${L.path}/summary?event=${g.id}`, { signal: AbortSignal.timeout(15000) });
          if (res.ok) {
            const data = await res.json();
            odds = parseOdds((data.pickcenter || [])[0]);
          }
        } catch {
          // network hiccup: retried after CLOSING_RETRY_MS
        }
        this.closing.set(g.id, { odds, at: Date.now() });
        const live = this.games.get(g.id);
        if (odds && live && !live.odds) {
          live.odds = odds;
          found++;
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: CLOSING_CONCURRENCY }, worker));
    } finally {
      this.closingBusy = false;
    }
    if (found) this.emit('update');
  }

  trackMoves(g) {
    const now = Date.now();
    for (const f of Object.keys(g.flash)) if (now - g.flash[f].at > FLASH_MS) delete g.flash[f];
    if (!g.odds) return;
    const values = {
      spread: g.odds.spread.home,
      total: g.odds.total.line,
      mlHome: g.odds.ml.home,
      mlAway: g.odds.ml.away,
    };
    for (const [field, v] of Object.entries(values)) {
      const key = `${g.id}:${field}`;
      const prev = this.lastValues.get(key);
      if (v != null && prev != null && v !== prev) g.flash[field] = { dir: v > prev ? 'up' : 'down', at: now };
      if (v != null) this.lastValues.set(key, v);
    }
  }

  // Demo mode: nudge lines so line-movement animations can be seen without live action.
  jitter() {
    const list = [...this.games.values()].filter((g) => g.odds);
    if (!list.length) return;
    for (let i = 0; i < Math.min(3, list.length); i++) {
      const g = list[Math.floor(Math.random() * list.length)];
      const o = g.odds;
      const pick = Math.floor(Math.random() * 3);
      const sign = Math.random() < 0.5 ? -1 : 1;
      if (pick === 0 && o.spread.home != null) {
        o.spread.home += 0.5 * sign;
        o.spread.away = -o.spread.home;
      } else if (pick === 1 && o.total.line != null) {
        o.total.line += 0.5 * sign;
      } else if (o.ml.home != null && o.ml.away != null) {
        o.ml.home += 5 * sign;
        o.ml.away -= 5 * sign;
        if (o.ml.home > -100 && o.ml.home < 100) o.ml.home = sign > 0 ? 100 : -100;
        if (o.ml.away > -100 && o.ml.away < 100) o.ml.away = sign > 0 ? -100 : 100;
      }
      if (g.state === 'in' && Math.random() < 0.3) {
        const side = Math.random() < 0.5 ? g.home : g.away;
        side.score = String(Number(side.score || 0) + (g.leagueKey === 'nhl' ? 1 : g.leagueKey === 'nba' ? 2 : Math.random() < 0.6 ? 7 : 3));
      }
    }
    for (const g of this.games.values()) this.trackMoves(g);
    this.lastUpdate = new Date().toISOString();
    this.emit('update');
  }

  // Every game we know about (for the control GUI).
  allGames() {
    return [...this.games.values()].sort((a, b) => {
      const order = { in: 0, pre: 1, post: 2 };
      // finished games: most recent first
      const byTime = a.state === 'post' && b.state === 'post' ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start);
      return order[a.state] - order[b.state] || byTime;
    });
  }

  // Games after channel / league / visibility filters (for the on-air renderer).
  shownGames() {
    return this.candidates();
  }

  candidates({ ignoreOdds = false } = {}) {
    const s = this.settings.get();
    const wanted = new Set(s.channels.map((c) => c.toLowerCase()));
    const hidden = new Set(s.hiddenGames);
    return this.allGames().filter((g) => {
      if (g.scoresOnly) return false;
      if (hidden.has(g.id)) return false;
      if (!s.includeFinal && g.state === 'post') return false;
      if (!ignoreOdds && s.onlyWithOdds && !g.odds) return false;
      if (wanted.size && !g.channels.some((c) => wanted.has(c.toLowerCase()))) return false;
      return true;
    });
  }

  // Games for the Live Scores screens: live first, then upcoming, then finals.
  // College games that aren't live need a ranked team. Unlike the odds screens, a game doesn't need a betting line to be shown.
  scoreGames() {
    const s = this.settings.get();
    const wanted = new Set(s.channels.map((c) => c.toLowerCase()));
    const hidden = new Set(s.hiddenGames);
    const now = Date.now();
    return this.allGames().filter((g) => {
      if (hidden.has(g.id)) return false;
      if (wanted.size && !g.channels.some((c) => wanted.has(c.toLowerCase()))) return false;
      if (g.state === 'in') return true;
      if (g.state === 'pre' ? !s.scores.showUpcoming : !s.scores.showFinals) return false;
      // College days run past 100 games, which would keep live scores off screen for minutes.
      if (g.leagueKey.startsWith('ncaa') && !g.home.rank && !g.away.rank) return false;
      return Math.abs(new Date(g.start).getTime() - now) < SCORES_WINDOW_MS;
    });
  }

  // The game shown across two TVs. The server picks it so both always agree. Left on auto it
  // stays with a live game until that ends, then moves to the next live, upcoming or final one.
  splitGame() {
    const picked = this.games.get(this.settings.get().scores.splitGame);
    if (picked) return picked;
    const games = this.scoreGames();
    const current = games.find((g) => g.id === this.splitId);
    const next = current?.state === 'in' ? current : games.find((g) => g.state === 'in') || current || games[0] || null;
    this.splitId = next?.id;
    return next;
  }

  // A score that didn't happen, to try the animation: the next team of the game on the
  // two-TV screens (or of a made-up game, when there is none) scores. No real score changes.
  testScore(kind) {
    const test = TEST_SCORES[kind] || TEST_SCORES.touchdown;
    this.testSide = this.testSide === 'home' ? 'away' : 'home';
    return { type: 'test', game: this.splitGame() || demoGames()[0], side: this.testSide, ...test };
  }

  // The touchdowns staff can play on every screen now, the game on the two-TV screens first.
  offers() {
    return this.moments.current([this.splitGame()?.id, ...this.scoreGames().map((g) => g.id)].filter(Boolean));
  }

  channelCounts() {
    const counts = {};
    for (const g of this.games.values()) for (const c of g.channels) counts[c] = (counts[c] || 0) + 1;
    return counts;
  }
}
