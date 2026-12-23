// Runs on the Windows build machine, after the installer is built: installs the last release,
// updates it to the new build the way a venue's PC does, and checks that what was on air
// still is and that the new screens send NDI. Then updates it once more with the app's own
// button: refused at the Windows prompt first, when it must stay on air, then allowed. Results show as notices on the workflow run.
// Usage: node scripts/windows-check.mjs <old installer> <new installer> <folder with a later build and its latest.yml>
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const [oldSetup, newSetup, laterDir] = process.argv.slice(2);
const EXE = path.join(process.env.ProgramFiles, 'Live Odds', 'Live Odds.exe');
const DATA = path.join(process.env.APPDATA, 'Live Odds');
const API = 'http://127.0.0.1:4777/api';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const note = (text) => console.log(`::notice title=Windows check::${text}`);

const state = async () => (await fetch(`${API}/state`)).json();
const set = (patch) => fetch(`${API}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
async function until(what, test, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(1000)) {
    const s = await state().catch(() => null);
    if (s && test(s)) return s;
  }
  throw new Error(`Timed out: ${what}. State: ${JSON.stringify((await state().catch(() => ({}))).outputs)}`);
}
const install = (setup) => execFileSync(setup, ['/S'], { stdio: 'inherit' });
const launch = () => spawn(EXE, [], { stdio: 'inherit' });
function quit() {
  try {
    execFileSync('taskkill', ['/IM', 'Live Odds.exe', '/T', '/F']);
  } catch {
    // not running
  }
}
const running = (s) => Object.keys(s.outputs).filter((k) => s.outputs[k].running);
async function fps(seconds) {
  const seen = {};
  for (let i = 0; i < seconds; i++) {
    await wait(1000);
    for (const [k, o] of Object.entries((await state()).outputs)) if (o.running) (seen[k] ??= []).push(o.fpsDrawn ?? o.fpsActual);
  }
  return Object.entries(seen).map(([k, v]) => `${k} ${Math.min(...v)}-${Math.max(...v)}`).join(', ');
}

try {
  // made-up games, so nothing here depends on what is being played
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ leagues: [], demoMode: true, display: { title: 'KEPT' } }));
  install(oldSetup);
  launch();
  await until('the last release sends both odds screens', (s) => running(s).length === 2);
  note(`last release: fps ${await fps(10)}`);
  quit();
  await wait(3000);

  install(newSetup);
  launch();
  const after = await until('the odds screens are back after the update', (s) => running(s).length === 2 && s.scoreGames);
  if (after.settings.display.title !== 'KEPT') throw new Error('The update lost the settings');
  note(`after the update to ${after.update.current}: on air ${running(after)}, fps ${await fps(10)}`);

  await set({ outputs: { landscape: { enabled: false }, portrait: { enabled: false }, awayLandscape: { enabled: true }, homeLandscape: { enabled: true } } });
  await until('both team screens are sending', (s) => running(s).join() === 'awayLandscape,homeLandscape');
  // long enough for a few made-up touchdowns
  note(`one game on two TVs: fps ${await fps(60)}`);
  note(execFileSync('node', ['scripts/ndi-check.js', process.env.RUNNER_TEMP], { encoding: 'utf8' }).trim().replaceAll('\n', '%0A'));
  await set({ outputs: { landscape: { enabled: true }, portrait: { enabled: true }, scoresLandscape: { enabled: true } } });
  await until('five screens at once', (s) => running(s).length === 5);
  note(`five screens at once: fps ${await fps(10)}`);
  for (let i = 0; i < 4; i++) {
    await fetch(`${API}/test-score`, { method: 'POST' });
    note(`five screens, during a touchdown: new frames a second ${await fps(5)}`);
    await wait(1000);
  }
  execFileSync('powershell', ['-Command', "Get-CimInstance Win32_Process -Filter \"Name='Live Odds.exe'\" | Where-Object { $_.CommandLine -match '--output=portrait' -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"]);
  await until('a screen that crashed is noticed', (s) => running(s).length === 4, 10000);
  await until('and comes back', (s) => running(s).length === 5, 30000);
  await wait(3000);
  console.log(`history: ${(await (await fetch(`${API}/history`)).text()).trim().split('\n').slice(-3).join(' | ')}`);

  // Every screen must keep its own network port, or receivers show another screen in its place.
  const ports = () => execFileSync('node', ['-e', `import('grandi').then(async ({ default: g }) => { const f = await g.find({ showLocalSources: true }); for (let i = 0; i < 5; i++) await f.wait(1000).catch(() => {}); console.log(f.sources().filter((x) => /live (odds|scores)/i.test(x.name)).map((x) => x.name.match(/\\((.*)\\)/)[1] + ' ' + x.urlAddress.split(':').pop()).sort().join(', ')); process.exit(); })`], { encoding: 'utf8' }).trim();
  const portsBefore = ports();
  await set({ outputs: { landscape: { enabled: false }, scoresLandscape: { enabled: false } } });
  await until('two screens are off', (s) => running(s).length === 3);
  await set({ outputs: { scoresLandscape: { enabled: true } } });
  await until('the second is back', (s) => running(s).length === 4);
  await set({ outputs: { landscape: { enabled: true } } });
  await until('and the first', (s) => running(s).length === 5);
  await wait(3000);
  const portsAfter = ports();
  console.log(`ports before: ${portsBefore}\nports after:  ${portsAfter}`);
  if (portsAfter !== portsBefore || !portsAfter.includes('Live Odds 16x9 6021')) throw new Error(`The network ports moved: ${portsBefore} | ${portsAfter}`);
  note(`ports: ${portsAfter}`);

  // offer the later build from here instead of GitHub
  quit();
  await wait(3000);
  http.createServer((req, res) => fs.createReadStream(path.join(laterDir, path.basename(req.url.split('?')[0]))).on('error', () => res.writeHead(404).end()).pipe(res)).listen(8123);
  const resources = path.join(path.dirname(EXE), 'resources');
  fs.writeFileSync(path.join(resources, 'app-update.yml'), 'provider: generic\nurl: http://127.0.0.1:8123\nupdaterCacheDirName: live-odds-updater\n');
  const elevate = path.join(resources, 'elevate.exe');
  fs.copyFileSync(elevate, `${elevate}.real`);
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'where.exe'), elevate); // ends with an error, like a refused prompt
  launch();
  await until('the later build is downloaded', (s) => s.update.state === 'ready' && running(s).length === 5, 240000); // the build machine is sometimes slow
  await fetch(`${API}/update/install`, { method: 'POST' });
  await wait(5000);
  const refused = await state();
  if (!refused.update.refused || running(refused).length !== 5) throw new Error(`A refused prompt took it off air: ${JSON.stringify(refused.update)}`);
  note('refused at the Windows prompt: still on air');

  fs.copyFileSync(`${elevate}.real`, elevate);
  const started = Date.now();
  await fetch(`${API}/update/install`, { method: 'POST' });
  const later = await until('back after updating itself', (s) => s.version === '99.0.0' && running(s).length === 5, 120000);
  note(`updated itself to ${later.version} and back on air in ${Math.round((Date.now() - started) / 1000)} s`);
} catch (err) {
  console.log(`::error title=Windows check::${String(err.message).replaceAll('\n', '%0A')}`);
  process.exitCode = 1;
} finally {
  quit();
  process.exit();
}
