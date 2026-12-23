// Runs on the Windows build machine, after the installer is built: installs the last release,
// updates it to the new build the way a venue's PC does, and checks that what was on air
// still is and that the new screens send NDI. Results show as notices on the workflow run.
// Usage: node scripts/windows-check.mjs <old installer> <new installer>
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [oldSetup, newSetup] = process.argv.slice(2);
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
    for (const [k, o] of Object.entries((await state()).outputs)) if (o.running) (seen[k] ??= []).push(o.fpsActual);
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
  note(`five screens at once: fps ${await fps(20)}`);
} catch (err) {
  console.log(`::error title=Windows check::${String(err.message).replaceAll('\n', '%0A')}`);
  process.exitCode = 1;
} finally {
  quit();
}
