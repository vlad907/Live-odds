// npm only installs the prebuilt NDI addon for the machine you run it on.
// To build an installer for another OS (e.g. Windows from a Mac), fetch that
// platform's @grandi package into node_modules first.
// Usage: node scripts/fetch-ndi-binaries.mjs win32-x64
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] || `${process.platform}-${process.arch}`;
const pkg = `@grandi/${target}`;
const dest = path.join(root, 'node_modules', '@grandi', target);
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'grandi', 'package.json'), 'utf8'));

const existing = path.join(dest, 'package.json');
if (fs.existsSync(existing) && JSON.parse(fs.readFileSync(existing, 'utf8')).version === version) {
  console.log(`${pkg}@${version} already present`);
  process.exit(0);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grandi-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const file = execFileSync(npm, ['pack', `${pkg}@${version}`, '--pack-destination', tmp], { encoding: 'utf8', shell: process.platform === 'win32' })
  .trim()
  .split('\n')
  .pop();
execFileSync('tar', ['-xzf', path.join(tmp, file), '-C', tmp]);
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.cpSync(path.join(tmp, 'package'), dest, { recursive: true });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`installed ${pkg}@${version} -> ${path.relative(root, dest)}`);
