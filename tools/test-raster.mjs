// node tools/test-raster.mjs - the triangle fillers against the original's: tools/raster-ref.json holds triangles the demo draws and a checksum of
// the buffer after the original function (0x612fc, 0x6f75c, called in the emulator) drew each of them alone.
import fs from 'fs'; import { triTex32, triDelta16 } from '../docs/js/fx/3d/raster.js';
const { beams, textured } = JSON.parse(fs.readFileSync(new URL('raster-ref.json', import.meta.url)));
const sum = (a) => { let h = 0x811c9dc5; for (const x of new Uint8Array(a.buffer)) h = Math.imul(h ^ x, 0x01000193); return h >>> 0; };
let bad = 0;
for (const [k, ax, ay, bx, by, cx, cy, want] of beams) { const d = new Uint16Array(64000); triDelta16(d, 320, k, ax, ay, bx, by, cx, cy); if (sum(d) !== want) { bad++; console.log('beam triangle differs', ax, ay, bx, by, cx, cy); } }
const shade = (i) => (i * 50 >> 8) << 16 | (i * 30 >> 8) << 8 | i * 55 >> 8;
const tex = Uint32Array.from({ length: 65536 }, (_, i) => shade(((i & 255) * 7 + (i >> 8) * 13) & 255)), keep = Uint8Array.from({ length: 256 }, (_, i) => i * 200 >> 8);
for (const t of textured) {
  const col = (o) => Float32Array.of(t[o], t[4 + o], t[8 + o]), p = { sx: col(0), sy: col(1), u: col(2), v: col(3) }, d = Uint32Array.from({ length: 64000 }, (_, i) => (i * 11 & 255) << 16 | (i * 5 & 255) << 8 | i * 3 & 255);
  // the reference called the filler itself; the corner fix for equal v (done before it, 0x27b7c) must not change these triangles
  triTex32(d, 320, tex, keep, p, 0, 1, 2); if (sum(d) !== t[12]) { bad++; console.log('textured triangle differs', t.slice(0, 12).join(' ')); }
}
console.log(`${beams.length} beam and ${textured.length} textured triangles, ${bad} differ from the original`); process.exit(bad ? 1 : 0);
