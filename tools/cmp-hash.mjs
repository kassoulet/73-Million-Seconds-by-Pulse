// node tools/cmp-hash.mjs FILE..   - every picture of a stretch against the original's: FILE = lines "picture CRC-32" (HASH=FILE of re/golden_rate.py, no leaps).
import fs from 'fs'; import zlib from 'zlib'; import { loadEngine } from './node-engine.mjs';
const eng = loadEngine(), out = new Uint32Array(64000);
for (const f of process.argv.slice(2)) {
  const rows = fs.readFileSync(f, 'latin1').trim().split('\n').map((l) => l.split(' ')), bad = []; let last = -9;
  for (const [n, crc] of rows) {
    const k = +n, s = (k === last + 1 ? eng.picture(k) : eng.seekPicture(k)).data; last = k; for (let i = 0; i < 64000; i++) out[i] = s[i] & 0xffffff;
    if (zlib.crc32(new Uint8Array(out.buffer)) !== parseInt(crc, 16)) bad.push(k);
  }
  console.log(`${f.split('/').pop()}: pictures ${rows[0][0]} to ${last}, ${rows.length} compared, ${rows.length - bad.length} equal` + (bad.length ? `; not equal: ${bad.slice(0, 60).join(' ')}${bad.length > 60 ? ' ..' : ''}` : ''));
}
