import fs from 'node:fs';

const MAX_BYTES = 256 * 1024;

/**
 * What the NDI outputs did and when (started, stopped, went quiet, gained or lost a
 * receiver), kept in a text file so a gap on a TV can be explained the next day.
 */
export class History {
  constructor(file) {
    this.file = file;
  }

  add(text) {
    const line = `${new Date().toLocaleString('sv-SE')} ${text}`;
    console.log(line);
    try {
      if (fs.statSync(this.file, { throwIfNoEntry: false })?.size > MAX_BYTES) fs.renameSync(this.file, `${this.file}.old`);
      fs.appendFileSync(this.file, `${line}\n`);
    } catch {
      // a full or read-only disk must not stop the outputs
    }
  }

  read() {
    return [`${this.file}.old`, this.file].map((f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')).join('');
  }
}
