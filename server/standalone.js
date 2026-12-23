// Run the data server + web pages without Electron/NDI.
// Useful for an OBS/vMix browser source or for developing the graphics.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, lanAddresses } from './server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 4777;
await startServer({ port, settingsFile: path.join(here, '..', 'data', 'settings.json') });

console.log(`Live Odds server on http://localhost:${port}`);
for (const a of lanAddresses()) console.log(`  LAN: http://${a}:${port}/control/`);
console.log(`  Renderer: /render/?layout=landscape  |  /render/?layout=portrait`);
console.log(`  Live Scores: /scores/?layout=landscape  |  /scores/?layout=portrait`);
