// node tools/heaptest.mjs CRCFILE PAGEDIR  - do pictures differ only because a sprite reads the original's heap behind its texture?
// CRCFILE: the original's checksums (HASH= of re/golden_rate.py); PAGEDIR/page<k>.bin: the 64 KB texture page the original's blitter used in picture k
// (PAGE=5996a for the flares, PAGE=5910e for volumesprites).  Each of these pictures is drawn twice: as shipped, and with rows 128 to 255 of that page put in.
import fs from 'fs'; import zlib from 'zlib'; import { loadEngine } from './node-engine.mjs'; import { flareTexture } from '../docs/js/fx/flares.js';
const [, , crcs, dir] = process.argv, want = new Map(fs.readFileSync(crcs, 'latin1').trim().split('\n').map((l) => l.split(' ')).map(([k, c]) => [+k, parseInt(c, 16)]));
const eng = loadEngine(), out = new Uint32Array(64000), sum = (s) => { for (let i = 0; i < 64000; i++) out[i] = s.data[i] & 0xffffff; return zlib.crc32(new Uint8Array(out.buffer)); };
let n = 0, before = 0, after = 0, texels = 0;
for (const k of fs.readdirSync(dir).map((f) => /^page(\d+)\.bin$/.exec(f)).filter(Boolean).map((m) => +m[1]).sort((a, b) => a - b)) {
  const page = fs.readFileSync(`${dir}/page${k}.bin`), was = sum(eng.seekPicture(k)); eng.seekPicture(k - 1);
  const tex = flareTexture(eng.ctx, 'f2.').data, own = tex.slice(); let d = 0; for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) if (own[y * 256 + x] !== page[y * 256 + x]) d++;
  tex.set(page.subarray(32768), 32768); const now = sum(eng.picture(k)); tex.set(own);
  n++; texels += d; if (was === want.get(k)) before++; if (now === want.get(k)) after++;
  console.log(`picture ${k}: ${was === want.get(k) ? 'equal' : 'differs'} as shipped, ${now === want.get(k) ? 'equal' : 'DIFFERS'} with the heap's rows; ${d} texels of the texture itself differ`);
}
console.log(`${n} pictures: ${before} equal as shipped, ${after} with the heap's rows; texels that differ ${texels}`); process.exitCode = after === n ? 0 : 1;
