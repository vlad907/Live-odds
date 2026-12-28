import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

export const DEFAULT_SETTINGS = {
  leagues: ['nfl', 'nba', 'nhl', 'ncaaf', 'ncaab'],
  // Empty list = every channel. Otherwise only games airing on one of these.
  channels: [],
  hiddenGames: [],
  daysAhead: 1,
  daysBack: 1, // with includeFinal: also show finished games from this many past days
  pollSeconds: 30,
  includeFinal: false,
  onlyWithOdds: true,
  demoMode: false,
  runAtLogin: true, // desktop app registers itself to start (hidden, in the tray) at login
  outputs: {
    landscape: { enabled: true, ndiName: 'Live Odds 16x9', fps: 30 },
    portrait: { enabled: true, ndiName: 'Live Odds 9x16', fps: 30 },
    // Off until someone turns them on, so an update never adds load by itself.
    scoresLandscape: { enabled: false, ndiName: 'Live Scores 16x9', fps: 30 },
    scoresPortrait: { enabled: false, ndiName: 'Live Scores 9x16', fps: 30 },
    // One game across two TVs, one team on each.
    awayLandscape: { enabled: false, ndiName: 'Live Scores Away 16x9', fps: 30 },
    homeLandscape: { enabled: false, ndiName: 'Live Scores Home 16x9', fps: 30 },
    awayPortrait: { enabled: false, ndiName: 'Live Scores Away 9x16', fps: 30 },
    homePortrait: { enabled: false, ndiName: 'Live Scores Home 9x16', fps: 30 },
  },
  // The Live Scores screens. Leagues, TV channels and hidden games are shared with the odds.
  scores: {
    title: 'LIVE SCORES',
    perScreen: 'auto', // auto | 1 | 2 | 4 | 6 | 8 games at a time
    pageSeconds: 12,
    showUpcoming: true,
    showFinals: true,
    showOdds: false,
    animate: true, // a takeover for goals, touchdowns and runs; a pop for basketball
    takeover: true, // the big ones fill the whole screen, at most every 30 s where many games show
    splitGame: 'auto', // the game shown across two TVs: a game id, or auto for a live one
  },
  // A touchdown on every screen Mosaic drives, when staff press the button.
  everywhere: {
    hold: 45, // seconds a new score waits for the cable picture before the screens show it by themselves
    auto: false, // nobody pressed: play it anyway once the hold is up (the game on the two-TV screens only)
    mosaic: 'http://127.0.0.1:8090', // Bluvu Mosaic, normally on this PC
    walls: [], // the ids of Mosaic's walls (canvases) it plays on; none = all of them
  },
  display: {
    style: 'cards', // cards | board (sportsbook-style odds board)
    title: 'LIVE ODDS',
    subtitle: 'Lines update in real time',
    theme: 'neon', // neon | broadcast | gold
    accent: '#00e676',
    mode: 'auto', // auto | page | scroll
    density: 'comfortable', // comfortable | compact
    pageSeconds: 10,
    scrollSpeed: 40, // px/s for vertical scroll mode
    crawlSpeed: 140, // px/s for bottom ticker
    showCrawl: true,
    showLogos: true,
    transparent: false, // alpha background for keying over video
    markets: { spread: true, total: true, moneyline: true },
  },
};

function isObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

// Deep merge where arrays are replaced, not concatenated.
function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    out[k] = isObject(v) && isObject(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

export class SettingsStore extends EventEmitter {
  // `firstRun`: what a new installation starts with, where that differs from the defaults.
  constructor(file, firstRun = {}) {
    super();
    this.file = file;
    this.value = merge(DEFAULT_SETTINGS, firstRun);
    try {
      this.value = merge(this.value, JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      // first run or unreadable file: keep defaults
    }
  }

  get() {
    return this.value;
  }

  update(patch) {
    this.value = merge(this.value, patch);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.value, null, 2));
    this.emit('change', this.value);
    return this.value;
  }
}
