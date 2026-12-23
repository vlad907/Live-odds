// In-app updates from GitHub Releases (electron-updater). Checks at start and
// every few hours, downloads in the background, then waits for the operator to
// click "Restart & update" so the NDI streams never drop unexpectedly. A
// downloaded update is also applied whenever the app is quit normally.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { app } from 'electron';
import updaterPkg from 'electron-updater';

const { autoUpdater } = updaterPkg;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

export class Updater extends EventEmitter {
  constructor() {
    super();
    // state: idle | unsupported | checking | available | downloading | ready | installing | latest | error
    this.info = { current: app.getVersion(), state: app.isPackaged ? 'idle' : 'unsupported' };
    if (!app.isPackaged) return; // dev builds have no app-update.yml

    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = console;

    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking', error: null }));
    autoUpdater.on('update-available', (i) => this.set({ state: 'downloading', version: i.version, percent: 0 }));
    autoUpdater.on('update-not-available', () => this.set({ state: 'latest', checkedAt: Date.now() }));
    autoUpdater.on('download-progress', (p) => this.set({ state: 'downloading', percent: Math.round(p.percent) }));
    autoUpdater.on('update-downloaded', (i) => {
      this.installer = i.downloadedFile;
      this.set({ state: 'ready', version: i.version, percent: 100 });
    });
    autoUpdater.on('error', (err) => this.set({ state: 'error', error: String(err?.message || err).split('\n')[0] }));
  }

  set(patch) {
    this.info = { ...this.info, ...patch };
    this.emit('change', this.info);
  }

  start() {
    if (!app.isPackaged) return;
    setTimeout(() => this.check(), 10_000); // let the streams come up first
    setInterval(() => this.check(), CHECK_EVERY_MS);
  }

  check() {
    if (!app.isPackaged || ['checking', 'downloading', 'ready', 'installing'].includes(this.info.state)) return;
    autoUpdater.checkForUpdates().catch(() => {}); // surfaced through the 'error' event
  }

  install() {
    if (this.info.state !== 'ready') return false;
    if (process.platform !== 'win32') {
      this.emit('installing');
      setImmediate(() => autoUpdater.quitAndInstall(true, true));
      return true;
    }
    // Windows asks for an administrator's OK on the PC's own screen, and the button may have been
    // pressed from another computer. So stay on air until someone answers: elevate.exe ends
    // with 0 once the installer has been allowed to start, and with an error if it wasn't.
    this.set({ state: 'installing', refused: false });
    const refused = () => this.set({ state: 'ready', refused: true });
    spawn(path.join(process.resourcesPath, 'elevate.exe'), [this.installer, '--updated', '/S', '--force-run'], { stdio: 'ignore' })
      .on('error', refused)
      .on('exit', (code) => {
        if (code !== 0) return refused();
        autoUpdater.autoInstallOnAppQuit = false; // it is already being installed
        this.emit('installing');
        app.quit();
      });
    return true;
  }
}
