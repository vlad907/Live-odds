// Verifies NDI output: finds Live Odds sources on the network, grabs a frame
// from each, reports resolution / received fps and saves a PPM snapshot.
// Usage: node scripts/ndi-check.js [outDir]
import fs from 'node:fs';
import path from 'node:path';
import grandi, { ColorFormat, Bandwidth } from 'grandi';

const outDir = process.argv[2] || '.';
const finder = await grandi.find({ showLocalSources: true, extraIPs: process.env.NDI_IPS || '127.0.0.1' });
for (let i = 0; i < 8; i++) await finder.wait(1000); // sources trickle in
const sources = finder.sources().filter((s) => /live (odds|scores)/i.test(s.name));
finder.destroy();
console.log('Sources:', sources.map((s) => s.name));

for (const source of sources) {
  const rx = await grandi.receive({ source, colorFormat: ColorFormat.BGRX_BGRA, bandwidth: Bandwidth.Highest });
  let frame;
  const t0 = Date.now();
  let count = 0;
  while (Date.now() - t0 < 3000) {
    try {
      const f = await rx.video(1000);
      if (f && f.type === 'video') {
        frame = f;
        count++;
      }
    } catch {
      // timeout
    }
  }
  if (!frame) {
    console.log(`${source.name}: no video received`);
    continue;
  }
  console.log(`${source.name}: ${frame.xres}x${frame.yres}, ~${Math.round(count / 3)} fps received`);
  // write PPM (RGB) so it can be converted/viewed with `sips`
  const { xres: w, yres: h, lineStrideBytes: stride, data } = frame;
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * stride + x * 4;
      const o = (y * w + x) * 3;
      rgb[o] = data[i + 2];
      rgb[o + 1] = data[i + 1];
      rgb[o + 2] = data[i];
    }
  }
  const file = path.join(outDir, `${source.name.replace(/[^\w]+/g, '_')}.ppm`);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), rgb]));
  console.log('  saved', file);
  rx.destroy?.();
}
process.exit(0);
