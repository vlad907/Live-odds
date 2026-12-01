// Desktop host: runs the data server, a control window, and one offscreen
// renderer per enabled layout. Each renderer's frames are pushed out as an NDI source.
import path from 'node:path';
import { app, BrowserWindow, dialog, shell } from 'electron';
import grandi, { FourCC, FrameType } from 'grandi';
import { startServer } from '../server/server.js';

const PORT = Number(process.env.PORT) || 4777;
const SIZES = { landscape: { w: 1920, h: 1080 }, portrait: { w: 1080, h: 1920 } };

class NdiOutput {
  constructor(key, cfg) {
    this.key = key;
    this.cfg = { ...cfg };
    this.size = SIZES[key];
    this.sender = null;
    this.win = null;
    this.busy = false;
    this.lastFrame = null;
    this.lastSent = 0;
    this.sentCount = 0;
    this.fpsActual = 0;
    this.error = null;
  }

  async start() {
    const { w, h } = this.size;
    try {
      this.sender = await grandi.send({ name: this.cfg.ndiName, clockVideo: false, clockAudio: false });
    } catch (err) {
      this.error = `NDI sender failed: ${err.message}`;
      console.error(this.error);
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
    this.win.webContents.on('render-process-gone', () => setTimeout(() => this.win?.reload(), 1000));
    await this.win.loadURL(`http://127.0.0.1:${PORT}/render/?layout=${this.key}&ndi=1`);

    // Chromium only paints when something changes; resend the last frame so
    // receivers keep a steady stream even if the graphics are momentarily still.
    this.keepAlive = setInterval(() => {
      if (this.lastFrame && Date.now() - this.lastSent > 1000 / this.cfg.fps) this.send(this.lastFrame);
    }, Math.round(1000 / this.cfg.fps));

    this.fpsTimer = setInterval(() => {
      this.fpsActual = this.sentCount;
      this.sentCount = 0;
    }, 1000);
    console.log(`NDI "${this.cfg.ndiName}" (${w}x${h} @ ${this.cfg.fps}fps) started`);
  }

  onPaint(image) {
    const { w, h } = this.size;
    let img = image;
    const s = img.getSize();
    if (s.width !== w || s.height !== h) img = img.resize({ width: w, height: h, quality: 'good' });
    this.lastFrame = img.toBitmap(); // BGRA on macOS / Windows
    this.send(this.lastFrame);
  }

  send(data) {
    if (!this.sender || this.busy) return; // drop frames rather than queueing latency
    const { w, h } = this.size;
    this.busy = true;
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

  setFps(fps) {
    this.cfg.fps = fps;
    this.win?.webContents.setFrameRate(fps);
    clearInterval(this.keepAlive);
    this.keepAlive = setInterval(() => {
      if (this.lastFrame && Date.now() - this.lastSent > 1000 / fps) this.send(this.lastFrame);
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
        console.log(`NDI ${key} stopped`);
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

app.whenReady().then(async () => {
  if (!grandi.isSupportedCPU()) {
    dialog.showErrorBox('NDI unavailable', 'This CPU is not supported by the NDI SDK. Graphics will still be served over HTTP.');
  }

  let server;
  try {
    server = await startServer({
      port: PORT,
      settingsFile: path.join(app.getPath('userData'), 'settings.json'),
      outputStatus: () => Object.fromEntries(Object.keys(SIZES).map((k) => [k, outputs[k] ? outputs[k].status() : { running: false }])),
    });
  } catch (err) {
    dialog.showErrorBox('Could not start server', `Port ${PORT} is unavailable (${err.message}). Is another copy running?`);
    app.quit();
    return;
  }

  // Serialize reconciles so rapid GUI changes can't start duplicate senders.
  let chain = Promise.resolve();
  const queue = (s) => (chain = chain.then(() => reconcile(s)).catch((e) => console.error(e)));
  server.settings.on('change', queue);
  queue(server.settings.get());

  // Push receiver counts / fps to the GUI.
  setInterval(() => server.broadcast(), 2000);

  const control = new BrowserWindow({
    width: 1500,
    height: 960,
    title: 'Live Odds Control',
    backgroundColor: '#0a0f1c',
  });
  control.loadURL(`http://127.0.0.1:${PORT}/control/`);
  control.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  control.on('closed', () => app.quit());
});

app.on('before-quit', () => {
  for (const o of Object.values(outputs)) o.stop();
});
