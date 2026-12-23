import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { SettingsStore } from './settings.js';
import { OddsService } from './odds-service.js';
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
