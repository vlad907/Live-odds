// Desktop host: runs the data server, a control window, and one offscreen
// renderer per enabled layout. Each renderer's frames are pushed out as an NDI source.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, Menu, nativeImage, shell, Tray } from 'electron';
import grandi, { FourCC, FrameType } from 'grandi';
import { startServer } from '../server/server.js';
import { History } from './history.js';
import { Updater } from './updater.js';

const PORT = Number(process.env.PORT) || 4777;
// --service: runs under Bluvu on a PC with no desktop. No window, tray or self-update; every
// output starts off, and LIVE_ODDS_DATA says where settings are kept.
const SERVICE = process.argv.includes('--service');
if (process.env.LIVE_ODDS_DATA) app.setPath('userData', process.env.LIVE_ODDS_DATA);
const SIZES = {
  landscape: { w: 1920, h: 1080, label: '16:9', url: '/render/?layout=landscape' },
  portrait: { w: 1080, h: 1920, label: '9:16', url: '/render/?layout=portrait' },
  scoresLandscape: { w: 1920, h: 1080, label: 'Scores 16:9', url: '/scores/?layout=landscape' },
  scoresPortrait: { w: 1080, h: 1920, label: 'Scores 9:16', url: '/scores/?layout=portrait' },
  awayLandscape: { w: 1920, h: 1080, label: 'Away team 16:9', url: '/team/?layout=landscape&side=away' },
  homeLandscape: { w: 1920, h: 1080, label: 'Home team 16:9', url: '/team/?layout=landscape&side=home' },
  awayPortrait: { w: 1080, h: 1920, label: 'Away team 9:16', url: '/team/?layout=portrait&side=away' },
  homePortrait: { w: 1080, h: 1920, label: 'Home team 9:16', url: '/team/?layout=portrait&side=home' },
};

// A screen that hasn't changed for STILL_AFTER_MS is sent STILL_FPS times a second instead of
// its full rate: every frame sent is encoded here and decoded by each receiver, changed or not.
// Receivers call a source lost after a second or two of silence, so it never goes quieter.
const STILL_AFTER_MS = 500;
const STILL_FPS = 5;
const QUIET_SECONDS = 3; // without a frame before it goes in the history

const history = new History(path.join(app.getPath('userData'), 'outputs.log'));

class NdiOutput {
  constructor(key, cfg) {
    this.key = key;
    this.cfg = { ...cfg };
    this.size = SIZES[key];
    this.sender = null;
    this.win = null;
    this.busy = false;
    this.lastFrame = null;
    this.unsent = false; // lastFrame was painted while another was being sent
    this.lastPaint = 0;
    this.lastSent = 0;
    this.sentCount = 0;
    this.fpsActual = 0;
    this.error = null;
    this.quiet = 0; // seconds without a frame sent
    this.wasQuiet = false;
    this.receivers = 0;
  }

  async start() {
    const { w, h } = this.size;
    try {
      this.sender = await grandi.send({ name: this.cfg.ndiName, clockVideo: false, clockAudio: false });
    } catch (err) {
      this.error = `NDI sender failed: ${err.message}`;
      history.add(`"${this.cfg.ndiName}" ${this.error}`);
      return;
    }

    this.win = new BrowserWindow({
      width: w,
      height: h,
      useContentSize: true,
      show: false,
      frame: false,
      transparent: true, // lets the "alpha background" option reach NDI receivers
      backgroundColor: '#00000000',
      enableLargerThanScreen: true,
      webPreferences: { offscreen: true, backgroundThrottling: false },
    });
    this.win.setContentSize(w, h);
    this.win.webContents.setFrameRate(this.cfg.fps);
    this.win.webContents.on('paint', (_e, _dirty, image) => this.onPaint(image));
    this.win.webContents.on('render-process-gone', (_e, details) => {
      history.add(`"${this.cfg.ndiName}" page stopped (${details.reason}), loading it again`);
      setTimeout(() => this.win?.reload(), 1000);
    });
    await this.win.loadURL(`http://127.0.0.1:${PORT}${this.size.url}&ndi=1`);

    // Chromium only paints when something changes; resend the last frame so
    // receivers keep a steady stream even if the graphics are momentarily still.
    this.startKeepAlive();

    this.fpsTimer = setInterval(() => {
      this.fpsActual = this.sentCount;
      this.sentCount = 0;
      this.watch();
    }, 1000);
    history.add(`"${this.cfg.ndiName}" on (${w}x${h}, ${this.cfg.fps} fps)`);
  }

  onPaint(image) {
    const { w, h } = this.size;
    let img = image;
    const s = img.getSize();
    if (s.width !== w || s.height !== h) img = img.resize({ width: w, height: h, quality: 'good' });
    this.lastFrame = img.toBitmap(); // BGRA on macOS / Windows
    this.lastPaint = Date.now();
    this.unsent = true;
    this.send(this.lastFrame);
  }

  send(data) {
    if (!this.sender || this.busy) return; // drop frames rather than queueing latency
    const { w, h } = this.size;
    this.busy = true;
    this.unsent = false;
    this.lastSent = Date.now();
    this.sender
      .video({
        type: 'video',
        xres: w,
        yres: h,
        frameRateN: this.cfg.fps * 1000,
        frameRateD: 1000,
        pictureAspectRatio: w / h,
        fourCC: FourCC.BGRA,
        frameFormatType: FrameType.Progressive,
        lineStrideBytes: w * 4,
        data,
      })
      .then(() => {
        this.sentCount++;
        this.error = null;
      })
      .catch((err) => {
        this.error = err.message;
      })
      .finally(() => {
        this.busy = false;
      });
  }

  // Once a second: notes in the history when frames stop or start again, and when a receiver comes or goes.
  watch() {
    const name = `"${this.cfg.ndiName}"`;
    this.quiet = this.fpsActual ? 0 : this.quiet + 1;
    if (this.quiet === QUIET_SECONDS) history.add(`${name} stopped sending frames${this.error ? `: ${this.error}` : this.busy ? ': NDI has not taken the last one' : ''}`);
    if (!this.quiet && this.wasQuiet) history.add(`${name} is sending frames again`);
    this.wasQuiet = this.quiet >= QUIET_SECONDS || (this.wasQuiet && this.quiet > 0);
    const receivers = this.sender.connections();
    if (receivers !== this.receivers) history.add(`${name} has ${receivers} receiver${receivers === 1 ? '' : 's'} (had ${this.receivers})`);
    this.receivers = receivers;
  }

  setFps(fps) {
    this.cfg.fps = fps;
    this.win?.webContents.setFrameRate(fps);
    this.startKeepAlive();
  }

  startKeepAlive() {
    const { fps } = this.cfg;
    clearInterval(this.keepAlive);
    this.keepAlive = setInterval(() => {
      if (!this.lastFrame) return;
      const now = Date.now();
      const still = !this.unsent && now - this.lastPaint > STILL_AFTER_MS;
      if (now - this.lastSent > 1000 / (still ? Math.min(STILL_FPS, fps) : fps)) this.send(this.lastFrame);
    }, Math.round(1000 / fps));
  }

  status() {
    return {
      running: !!this.sender && !this.error,
      name: this.cfg.ndiName,
      connections: this.sender ? this.sender.connections() : 0,
      fpsActual: this.fpsActual,
      error: this.error,
    };
  }

  stop() {
    clearInterval(this.keepAlive);
    clearInterval(this.fpsTimer);
    this.win?.destroy();
    this.win = null;
    try {
      this.sender?.destroy();
    } catch {
      // already gone
    }
    this.sender = null;
  }
}

const outputs = {};

async function reconcile(settings) {
  for (const key of Object.keys(SIZES)) {
    const cfg = settings.outputs[key];
    const cur = outputs[key];
    if (!cfg.enabled) {
      if (cur) {
        cur.stop();
        delete outputs[key];
        history.add(`"${cur.cfg.ndiName}" turned off in the settings`);
      }
      continue;
    }
    if (cur && cur.cfg.ndiName !== cfg.ndiName) {
      cur.stop(); // NDI source names are fixed at creation
      delete outputs[key];
    }
    if (!outputs[key]) {
      outputs[key] = new NdiOutput(key, cfg);
      await outputs[key].start();
    } else if (outputs[key].cfg.fps !== cfg.fps) {
      outputs[key].setFps(cfg.fps);
    }
  }
}

// ---------------------------------------------------------------------------
// App lifecycle: single instance, tray, run at login, hidden start.
// ---------------------------------------------------------------------------
const here = path.dirname(fileURLToPath(import.meta.url));
const ICON = path.join(here, '..', 'assets', 'icon.png');
// Launched by the OS at login → stay in the tray and just broadcast.
const startHidden = process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAtLogin;

let control = null;
let tray = null;
let quitting = false;
const updater = SERVICE ? null : new Updater();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showControl());
  app.whenReady().then(boot);
}

function showControl() {
  if (!control) return;
  if (control.isMinimized()) control.restore();
  control.show();
  control.focus();
}

function applyLoginItem(enabled) {
  // Only register the packaged app; registering the dev Electron binary would be wrong.
  if (!app.isPackaged || process.env.LIVE_ODDS_NO_LOGIN_ITEM) return;
  app.setLoginItemSettings({ openAtLogin: !!enabled, args: ['--hidden'] });
}

function updateMenuItem() {
  const u = updater.info;
  switch (u.state) {
    case 'unsupported': return { label: 'Updates work in the installed app only', enabled: false };
    case 'checking': return { label: 'Checking for updates…', enabled: false };
    case 'downloading': return { label: `Downloading update ${u.version} (${u.percent ?? 0}%)…`, enabled: false };
    case 'installing': return { label: 'Press Yes on the Windows prompt to update', enabled: false };
    case 'ready': return { label: `Restart and update to ${u.version}`, click: () => updater.install() };
    default: return { label: 'Check for updates', click: () => updater.check() };
  }
}

function buildTray(server) {
  const img = nativeImage.createFromPath(ICON).resize({ width: process.platform === 'darwin' ? 18 : 16 });
  tray = new Tray(img);
  tray.setToolTip(`Live Odds ${app.getVersion()} — NDI broadcasting`);
  const refresh = () => {
    const s = server.settings.get();
    const lines = Object.keys(SIZES).map((k) => {
      const st = outputs[k]?.status();
      const { label } = SIZES[k];
      if (!s.outputs[k].enabled) return { label: `${label}: off`, enabled: false };
      return { label: `${label}: "${s.outputs[k].ndiName}" · ${st?.connections ?? 0} receiver(s)`, enabled: false };
    });
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open control panel', click: showControl },
        { label: 'Open control panel in browser', click: () => shell.openExternal(`http://127.0.0.1:${PORT}/control/`) },
        { type: 'separator' },
        ...lines,
        { type: 'separator' },
        { label: `Live Odds ${app.getVersion()}`, enabled: false },
        updateMenuItem(),
        {
          label: 'Start at login',
          type: 'checkbox',
          checked: !!s.runAtLogin,
          enabled: app.isPackaged,
          click: (item) => server.settings.update({ runAtLogin: item.checked }),
        },
        { label: 'Quit (stops NDI)', click: () => { quitting = true; app.quit(); } },
      ]),
    );
  };
  refresh();
  setInterval(refresh, 5000);
  updater.on('change', refresh);
  updater.on('change', (u) => {
    if (u.state === 'ready') tray.displayBalloon?.({ title: 'Live Odds update ready', content: `Version ${u.version} is downloaded. Use "Restart and update" in the control panel or tray.` });
  });
  tray.on('click', showControl);
  tray.on('double-click', showControl);
}

function problem(title, message) {
  if (SERVICE) console.error(`${title}: ${message}`);
  else dialog.showErrorBox(title, message);
}

async function boot() {
  history.add(`Live Odds ${app.getVersion()} started`);
  if (!grandi.isSupportedCPU()) {
    problem('NDI unavailable', 'This CPU is not supported by the NDI SDK. Graphics will still be served over HTTP.');
  }

  let server;
  try {
    server = await startServer({
      port: PORT,
      settingsFile: path.join(app.getPath('userData'), 'settings.json'),
      outputStatus: () => Object.fromEntries(Object.keys(SIZES).map((k) => [k, outputs[k] ? outputs[k].status() : { running: false }])),
      updater,
      history,
      idleWhenOff: SERVICE,
      firstRun: SERVICE ? { outputs: { landscape: { enabled: false }, portrait: { enabled: false } } } : undefined,
    });
  } catch (err) {
    problem('Could not start server', `Port ${PORT} is unavailable (${err.message}). Is another copy running?`);
    if (SERVICE) app.exit(1); // systemd starts it again
    else app.quit();
    return;
  }

  // Serialize reconciles so rapid GUI changes can't start duplicate senders.
  let chain = Promise.resolve();
  const queue = (s) => (chain = chain.then(() => reconcile(s)).catch((e) => console.error(e)));
  server.settings.on('change', queue);
  queue(server.settings.get());

  // Push receiver counts / fps to the GUI.
  setInterval(() => server.broadcast(), 2000);

  if (SERVICE) return;

  server.settings.on('change', (s) => applyLoginItem(s.runAtLogin));
  applyLoginItem(server.settings.get().runAtLogin);
  buildTray(server);
  updater.on('change', () => server.broadcast());
  updater.on('installing', () => { quitting = true; });
  updater.start();
  if (process.platform === 'darwin' && startHidden) app.dock?.hide();

  control = new BrowserWindow({
    width: 1500,
    height: 960,
    title: 'Live Odds Control',
    icon: ICON,
    show: !startHidden,
    autoHideMenuBar: true,
    backgroundColor: '#0a0f1c',
  });
  control.loadURL(`http://127.0.0.1:${PORT}/control/`);
  control.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // Closing the window keeps broadcasting in the tray; quit from the tray menu.
  control.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    control.hide();
  });
  control.on('show', () => process.platform === 'darwin' && app.dock?.show());
}

app.on('before-quit', () => {
  quitting = true;
  for (const o of Object.values(outputs)) o.stop();
});
// Offscreen renderers keep the app alive; never quit just because windows closed.
app.on('window-all-closed', () => {});
app.on('activate', showControl);
