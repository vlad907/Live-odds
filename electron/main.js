// Desktop host: runs the data server, a control window, and one process per enabled
// output, which draws its page and sends it as an NDI source (output.js).
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, Menu, nativeImage, shell, Tray } from 'electron';
import grandi from 'grandi';
import { startServer } from '../server/server.js';
import { History } from './history.js';
import { runOutput, SIZES } from './output.js';
import { Updater } from './updater.js';

const PORT = Number(process.env.PORT) || 4777;
// --service: runs under Bluvu on a PC with no desktop. No window, tray or self-update; every
// output starts off, and LIVE_ODDS_DATA says where settings are kept.
const SERVICE = process.argv.includes('--service');
// --output=<name>: this process is one of the outputs, started by the app itself.
const outputKey = process.argv.find((a) => a.startsWith('--output='))?.slice('--output='.length);
if (process.env.LIVE_ODDS_DATA) app.setPath('userData', process.env.LIVE_ODDS_DATA);
const history = new History(path.join(app.getPath('userData'), 'outputs.log'));

// NDI has no setting for a source's port: it takes the first free one from 5961 up. So the free
// ones below the wanted port are held while a source starts. NDI_PORT is well above where other
// NDI programs on the same PC end up. If it doesn't work out, NDI just picks another port.
const NDI_FIRST_PORT = 5961;
const NDI_PORT = 6021;

async function holdPortsBelow(port) {
  const held = [];
  await Promise.all(Array.from({ length: port - NDI_FIRST_PORT }, (_, i) => new Promise((resolve) => {
    const server = net.createServer((socket) => socket.destroy());
    server.once('error', resolve); // in use already, which is just as good
    server.listen({ port: NDI_FIRST_PORT + i, host: '0.0.0.0', exclusive: true }, () => {
      held.push(server);
      resolve();
    });
  })));
  return () => held.forEach((server) => server.close());
}

let lastStart = Promise.resolve(); // outputs start one at a time, or they would hold each other's port

/** The running process of one output (see output.js), started again if it dies. */
class Output {
  constructor(key, cfg) {
    this.key = key;
    this.cfg = { ...cfg };
    this.last = { running: false, name: cfg.ndiName, connections: 0, fpsActual: 0, error: null };
    this.start();
  }

  // Receivers reconnect by port, so a screen that took another one's port would show up in its
  // place. Each one therefore always gets its own.
  start() {
    lastStart = lastStart.then(async () => {
      if (this.stopped) return;
      const free = await holdPortsBelow(NDI_PORT + Object.keys(SIZES).indexOf(this.key));
      if (!this.stopped) {
        this.spawn();
        await this.sending();
      }
      free();
    });
  }

  spawn() {
    const args = [...process.argv.slice(1).filter((a) => a !== '--hidden'), `--output=${this.key}`];
    this.child = spawn(process.execPath, args, { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: true });
    this.child.on('message', (msg) => {
      if (msg.status) this.last = msg.status;
      if (msg.note) history.add(msg.note);
    });
    this.child.on('error', (err) => history.add(`"${this.cfg.ndiName}" could not start: ${err.message}`));
    this.gone = new Promise((resolve) => {
      this.child.once('close', resolve);
      this.child.once('error', resolve);
    });
    this.gone.then(() => {
      if (this.stopped) return;
      history.add(`"${this.cfg.ndiName}" closed unexpectedly, starting it again`);
      this.last = { ...this.last, running: false, connections: 0, fpsActual: 0, error: 'Starting again' };
      setTimeout(() => !this.stopped && this.start(), 2000);
    });
    this.send();
  }

  send() {
    this.child?.send({ cfg: this.cfg, port: PORT }, () => {}); // if it has died, 'close' deals with it
  }

  setFps(fps) {
    this.cfg.fps = fps;
    this.send();
  }

  status() {
    return this.last;
  }

  // Resolves once it has its NDI source, or has had long enough to get one.
  async sending() {
    for (let i = 0; i < 200 && !this.last.running && !this.stopped; i++) await new Promise((r) => setTimeout(r, 50));
  }

  // Resolves once it is gone, so that its NDI name is free again.
  stop() {
    this.stopped = true;
    this.child?.kill();
    return this.gone;
  }
}

const outputs = {};

async function reconcile(settings) {
  for (const key of Object.keys(SIZES)) {
    const cfg = settings.outputs[key];
    const cur = outputs[key];
    if (!cfg.enabled) {
      if (cur) {
        await cur.stop();
        delete outputs[key];
        history.add(`"${cur.cfg.ndiName}" turned off in the settings`);
      }
      continue;
    }
    if (cur && cur.cfg.ndiName !== cfg.ndiName) {
      await cur.stop(); // NDI source names are fixed at creation
      delete outputs[key];
    }
    if (!outputs[key]) {
      outputs[key] = new Output(key, cfg);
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
const updater = SERVICE || outputKey ? null : new Updater();

if (SIZES[outputKey]) {
  runOutput(outputKey);
} else if (!app.requestSingleInstanceLock()) {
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
