import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { SettingsStore } from './settings.js';
import { OddsService } from './odds-service.js';
import { brightColor, chooseWall, listWalls, logoData, playEverywhere, wallsWithChoice, stopEverywhere } from './everywhere.js';
import { LEAGUES, COMMON_CHANNELS } from './leagues.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, '..', 'public');
const { version: VERSION } = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));

export function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

/**
 * Starts the HTTP + WebSocket server that feeds both the control GUI and the
 * ticker renderer. `outputStatus` is a callback the Electron host uses to report
 * NDI sender state; standalone mode leaves it empty. `updater` (optional) exposes
 * the in-app updater: { info, check(), install() }. `firstRun` changes a new
 * installation's defaults; `history` (optional) is served as text at /api/history; `idleWhenOff` asks the feed for nothing while every output is off.
 */
export async function startServer({ port = 4777, settingsFile, outputStatus = () => ({}), updater = null, history = null, firstRun, idleWhenOff = false }) {
  const settings = new SettingsStore(settingsFile, firstRun);
  const odds = new OddsService(settings, { idleWhenOff });

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(PUBLIC));
  app.get('/', (_req, res) => res.redirect('/control/'));

  // Pictures the venue supplies for its teams: team-art/<league>-<team>.png beside the settings file.
  const artDir = path.join(path.dirname(settingsFile), 'team-art');
  app.use('/team-art', express.static(artDir));
  let artFiles = new Map();
  let artRead = 0;
  const withArt = (game) => {
    if (!game) return game;
    if (Date.now() - artRead > 10000) {
      artRead = Date.now();
      let names = [];
      try {
        names = fs.readdirSync(artDir);
      } catch {
        // no folder: nobody has added any
      }
      artFiles = new Map(names.filter((n) => /\.(png|svg|webp|jpe?g)$/i.test(n)).map((n) => [n.replace(/\.\w+$/, '').toLowerCase(), n]));
    }
    const add = (team) => {
      const file = artFiles.get(`${game.leagueKey}-${team.abbr}`.toLowerCase());
      return file ? { ...team, art: `/team-art/${encodeURIComponent(file)}` } : team;
    };
    return { ...game, away: add(game.away), home: add(game.home) };
  };

  const snapshot = () => ({
    type: 'state',
    version: VERSION,
    settings: settings.get(),
    games: odds.shownGames(),
    allGames: odds.allGames(),
    scoreGames: odds.scoreGames().map(withArt),
    splitGame: withArt(odds.splitGame()),
    offers: odds.offers(),
    channelCounts: odds.channelCounts(),
    commonChannels: COMMON_CHANNELS,
    leagues: Object.fromEntries(Object.entries(LEAGUES).map(([k, v]) => [k, v.label])),
    lastUpdate: odds.lastUpdate,
    error: odds.error,
    idle: odds.idle(),
    outputs: outputStatus(),
    update: updater ? updater.info : null,
    lan: lanAddresses().map((a) => `http://${a}:${port}`),
  });

  // Read-only, and nothing private in it: Bluvu's editor shows it from its own address.
  app.get('/api/state', (_req, res) => res.set('Access-Control-Allow-Origin', '*').json(snapshot()));
  app.get('/api/history', (_req, res) => res.type('text').send(history?.read() ?? ''));
  app.post('/api/settings', (req, res) => res.json(settings.update(req.body || {})));
  app.post('/api/refresh', (_req, res) => {
    odds.poll();
    res.json({ ok: true });
  });

  app.post('/api/update/check', (_req, res) => {
    updater?.check();
    res.json({ ok: !!updater });
  });
  app.post('/api/update/install', (_req, res) => res.json({ ok: !!updater?.install() }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('error', () => {}); // listen errors surface via server.listen below
  const sendAll = (data) => {
    const msg = JSON.stringify(data);
    for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
  };
  const broadcast = () => sendAll(snapshot());
  app.post('/api/test-score', (req, res) => {
    const test = odds.testScore(req.body?.kind);
    sendAll({ ...test, game: withArt(test.game) });
    res.json({ ok: true, team: test.game[test.side].name });
  });

  // ---- a touchdown on every screen ----
  const teamLogo = (team) => {
    const art = artFiles.get(`${team.leagueKey}-${team.abbr}`.toLowerCase());
    return art ? path.join(artDir, art) : settings.get().display.showLogos ? team.logo : '';
  };
  const teamOf = (offer) => {
    const game = withArt(odds.games.get(offer.gameId));
    return game && { ...game[offer.side], leagueKey: game.leagueKey };
  };
  const offers = () => {
    const list = odds.offers();
    for (const o of list) {
      const team = teamOf(o);
      if (team) logoData(teamLogo(team)); // fetched ahead, so the press doesn't wait for it
    }
    return list;
  };
  let playingUntil = 0;
  // `offer` null: staff saw one the feed doesn't have yet, so it plays without a team.
  async function play(offer, test = null) {
    const what = { word: offer?.word || 'TOUCHDOWN', direction: 'right', ball: true };
    const team = offer ? teamOf(offer) : test && { ...test.game[test.side], leagueKey: test.game.leagueKey };
    if (team) {
      const college = team.leagueKey.startsWith('ncaa');
      what.name = ((college ? team.location : team.nick) || team.name || team.abbr).toUpperCase() + (test ? ' (TEST)' : '');
      what.color = brightColor(team);
      what.logo = await logoData(teamLogo(team));
      if ((offer || test).side === 'away') what.direction = 'left'; // toward its own TV, as on the two-TV screens
      what.ball = what.word === 'TOUCHDOWN';
    }
    let answer = null;
    let error = null;
    try {
      const { mosaic, walls: chosen } = settings.get().everywhere;
      answer = await playEverywhere(mosaic, what, chosen);
      if (chosen.length && answer.started && !answer.canvases) {
        await stopEverywhere(mosaic); // or the next press would find one playing
        throw new Error('Mosaic no longer has the walls chosen for the touchdown. Choose them again.');
      }
      playingUntil = Date.now() + (answer.endsInMs || 0);
    } catch (err) {
      error = err.message;
    }
    // Pressed twice: the first one is still on the screens, and this touchdown stays on offer.
    if (answer && !answer.started) return { ok: true, started: false };
    // Without Mosaic the score screens still get their own animation.
    if (!test) {
      odds.moments.played(offer, { quiet: !error });
      odds.emit('update');
    }
    return { ok: !error, started: !error, word: what.word, team: what.name || '', screens: answer?.screens ?? 0, ...(error && { error }) };
  }
  // Mosaic's walls and whether it plays on them, asked again every 10 s while somebody looks.
  let walls = [];
  let wallsError = '';
  let wallsAsked = 0;
  async function loadWalls() {
    if (Date.now() - wallsAsked < 10000) return;
    wallsAsked = Date.now();
    try {
      walls = await listWalls(settings.get().everywhere.mosaic);
      wallsError = '';
    } catch (err) {
      wallsError = err.message;
    }
  }
  const wallChoice = () => wallsWithChoice(walls, settings.get().everywhere.walls);
  app.get('/api/walls', async (_req, res) => {
    await loadWalls();
    res.json({ walls: wallChoice(), error: wallsError });
  });
  // {"id", "on"}: play it on that wall, or not.
  app.post('/api/walls', async (req, res) => {
    await loadWalls();
    const { id, on } = req.body || {};
    try {
      settings.update({ everywhere: { walls: chooseWall(wallChoice(), id, on) } });
      res.json({ walls: wallChoice() });
    } catch (err) {
      res.status(409).json({ error: err.message });
    }
  });
  app.get('/api/celebrate', (_req, res) => {
    loadWalls(); // for the next time: this answer doesn't wait for Mosaic
    res.json({ offers: offers(), playing: Date.now() < playingUntil, walls: wallChoice() });
  });
  // {}: the touchdown at the top of the list, or a plain one. {"id"}: that one. {"plain": true}: one
  // without a team. {"test": true}: a pretend one.
  app.post('/api/celebrate', async (req, res) => {
    const { id, plain, test } = req.body || {};
    const list = odds.offers();
    const offer = test || plain ? null : id ? list.find((o) => o.id === id) : list[0] || null;
    if (offer === undefined) return res.status(404).json({ error: 'That touchdown is no longer on offer' });
    const result = await play(offer, test ? odds.testScore('touchdown') : null);
    res.status(result.ok ? 200 : 502).json(result);
  });
  app.delete('/api/celebrate', async (_req, res) => {
    try {
      await stopEverywhere(settings.get().everywhere.mosaic);
      playingUntil = 0;
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });
  odds.moments.on('shown', (game, offer) => {
    if (offer && settings.get().everywhere.auto && game && game.id === odds.splitGame()?.id) play(offer);
  });

  wss.on('connection', (ws) => ws.send(JSON.stringify(snapshot())));
  odds.on('update', broadcast);
  settings.on('change', broadcast);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', resolve);
  });
  odds.start();

  return { settings, odds, broadcast, port, close: () => server.close() };
}
