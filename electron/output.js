// One NDI output: an offscreen page whose frames go out as an NDI source. Each output is a
// process of its own (the app started again with --output=<name>), because drawing and copying
// a full-screen animation can fill a thread: this way it slows only its own screen. It is told
// what to do, and reports back, over the parent's IPC channel.
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import grandi, { FourCC, FrameType } from 'grandi';

export const SIZES = {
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

const note = (text) => process.send({ note: text });

class NdiOutput {
  constructor(key, cfg, port) {
    this.port = port;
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
    this.fpsActual = 0; // frames sent in the last second
    this.painted = 0;
    this.fpsDrawn = 0; // of those, how many were new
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
      note(`"${this.cfg.ndiName}" ${this.error}`);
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
      note(`"${this.cfg.ndiName}" page stopped (${details.reason}), loading it again`);
      setTimeout(() => this.win?.reload(), 1000);
    });
    await this.win.loadURL(`http://127.0.0.1:${this.port}${this.size.url}&ndi=1`);

    // Chromium only paints when something changes; resend the last frame so
    // receivers keep a steady stream even if the graphics are momentarily still.
    this.startKeepAlive();

    this.fpsTimer = setInterval(() => {
      this.fpsActual = this.sentCount;
      this.sentCount = 0;
      this.fpsDrawn = this.painted;
      this.painted = 0;
      this.watch();
    }, 1000);
    note(`"${this.cfg.ndiName}" on (${w}x${h}, ${this.cfg.fps} fps)`);
  }

  onPaint(image) {
    const { w, h } = this.size;
    let img = image;
    const s = img.getSize();
    if (s.width !== w || s.height !== h) img = img.resize({ width: w, height: h, quality: 'good' });
    this.lastFrame = img.toBitmap(); // BGRA on macOS / Windows
    this.lastPaint = Date.now();
    this.painted++;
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
    if (this.quiet === QUIET_SECONDS) note(`${name} stopped sending frames${this.error ? `: ${this.error}` : this.busy ? ': NDI has not taken the last one' : ''}`);
    if (!this.quiet && this.wasQuiet) note(`${name} is sending frames again`);
    this.wasQuiet = this.quiet >= QUIET_SECONDS || (this.wasQuiet && this.quiet > 0);
    const receivers = this.sender.connections();
    if (receivers !== this.receivers) note(`${name} has ${receivers} receiver${receivers === 1 ? '' : 's'} (had ${this.receivers})`);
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
      fpsDrawn: this.fpsDrawn,
      error: this.error,
    };
  }
}

/** Runs this process as output `key`. Its settings arrive in the first message. */
export function runOutput(key) {
  app.setPath('userData', path.join(app.getPath('userData'), 'screens', key));
  // Draw the pages on the processor. Drawn on the graphics card, every offscreen frame is read
  // back from it whole and delivered twice (Electron 45, seen with setFrameRate), and it competes
  // with whatever else that card is doing, such as Mosaic. This way only what moved is redrawn.
  app.disableHardwareAcceleration();
  // The scores can wait a moment for the processor; the video walls on the same PC can't.
  if (key !== 'landscape' && key !== 'portrait') os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  app.on('window-all-closed', () => {});
  app.dock?.hide();

  let output = null;
  process.on('disconnect', () => app.exit(0)); // the app is gone
  process.on('message', async (msg) => {
    if (output) return output.setFps(msg.cfg.fps);
    output = new NdiOutput(key, msg.cfg, msg.port);
    await app.whenReady();
    setInterval(() => process.send({ status: output.status() }), 500);
    await output.start();
  });
}
