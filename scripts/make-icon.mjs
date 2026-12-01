// Renders assets/icon.png (1024x1024) from an inline SVG using Electron.
// Usage: npx electron scripts/make-icon.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'icon.png');
const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b1736"/><stop offset="1" stop-color="#050b1a"/>
    </linearGradient>
    <linearGradient id="g" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#00b85c"/><stop offset="1" stop-color="#3dffa0"/>
    </linearGradient>
  </defs>
  <rect x="32" y="32" width="960" height="960" rx="210" fill="url(#bg)"/>
  <rect x="32" y="32" width="960" height="960" rx="210" fill="none" stroke="#00e676" stroke-opacity=".5" stroke-width="16"/>
  <rect x="190" y="560" width="130" height="250" rx="22" fill="url(#g)" opacity=".55"/>
  <rect x="360" y="440" width="130" height="370" rx="22" fill="url(#g)" opacity=".75"/>
  <rect x="530" y="330" width="130" height="480" rx="22" fill="url(#g)" opacity=".9"/>
  <rect x="700" y="210" width="130" height="600" rx="22" fill="url(#g)"/>
  <polyline points="200,500 420,360 560,420 820,180" fill="none" stroke="#fff" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/>
  <polygon points="850,140 860,260 750,200" fill="#fff"/>
  <circle cx="230" cy="230" r="56" fill="#ff2d47"/>
</svg>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL(`data:text/html,${encodeURIComponent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)}`);
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, img.resize({ width: 1024, height: 1024 }).toPNG());
  console.log('wrote', out);
  app.quit();
});
