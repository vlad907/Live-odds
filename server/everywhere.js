// Plays a touchdown across every screen Bluvu Mosaic drives. Mosaic draws it; this sends it the
// team's name, colour and logo.
import fs from 'node:fs/promises';

const LOGO_WAIT_MS = 2500;
const logos = new Map(); // address -> base64 of a PNG or JPEG, or '' if it can't be used

const isPicture = (b) => (b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8);

/** The picture at a web address or in a file, ready to send. '' when there is none that Mosaic can read. */
export async function logoData(source) {
  if (!source) return '';
  if (logos.has(source)) return logos.get(source);
  let data = '';
  try {
    let bytes;
    if (/^https?:/.test(source)) {
      const res = await fetch(source, { signal: AbortSignal.timeout(LOGO_WAIT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      bytes = Buffer.from(await res.arrayBuffer());
    } else {
      bytes = await fs.readFile(source);
    }
    if (isPicture(bytes) && bytes.length < 2e6) data = bytes.toString('base64');
  } catch {
    return ''; // tried again next time
  }
  if (logos.size > 60) logos.delete(logos.keys().next().value);
  logos.set(source, data);
  return data;
}

// A black team would vanish against the dark slashes, so its second colour is used.
export function brightColor(team) {
  const light = (hex) => [1, 3, 5].reduce((sum, i, k) => sum + parseInt(hex?.slice(i, i + 2) || '0', 16) * [0.3, 0.59, 0.11][k], 0);
  return light(team.color) < 28 && light(team.altColor) >= 28 ? team.altColor : team.color;
}

async function ask(mosaic, method, body) {
  let res;
  try {
    res = await fetch(new URL('/api/celebrate', mosaic), {
      method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(3000),
    });
  } catch {
    throw new Error(`Mosaic doesn't answer at ${mosaic}`);
  }
  if (res.status === 404) throw new Error('This version of Mosaic has no touchdown effect yet. Update it.');
  if (res.status === 401) throw new Error('Mosaic takes this only from its own PC. Run Live Odds there.');
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Mosaic: ${answer.error || `HTTP ${res.status}`}`);
  return answer;
}

export const playEverywhere = (mosaic, what) => ask(mosaic, 'POST', what);
export const stopEverywhere = (mosaic) => ask(mosaic, 'DELETE');
