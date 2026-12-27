// node tools/cmp-events.mjs DUMP K[,K..]   - every event of a picture against the original's (re/event_dump.py OUT K..; DUMP = OUT).
// After each event the port's output buffer is compared and then replaced by the original's, so each line shows that event's own error.
import fs from 'fs'; import { loadEngine } from './node-engine.mjs'; import { FX } from '../docs/js/core.js';
const eng = loadEngine(), [dump, ks] = process.argv.slice(2), chain = process.env.CHAIN;       // CHAIN=1: do not replace, errors add up
for (const k of ks.split(',').map(Number)) {
  const list = JSON.parse(fs.readFileSync(`${dump}.${k}.json`)), bytes = fs.readFileSync(`${dump}.${k}.bin`); let at = 0, i = 0; eng.seekPicture(k - 1); console.log('picture', k);
  const run = new Map(); for (const n in FX.registry) { const f = FX.registry[n]; if (!f.run || run.has(f)) continue; run.set(f, f.run);
    f.run = function (st, ev, ctx) {
      const r = run.get(f).call(this, st, ev, ctx), e = list[i++]; if (!e) { console.log('  no such event in the original:', ev.type, ev.name); return r; }
      if (e[1].toLowerCase() !== ev.name.toLowerCase()) console.log('  order differs: port', ev.name, 'original', e[1]);
      if (!e[2]) return r; const [name, bpp] = e[2], b = eng.buf(name), size = b.data.length * bpp / 8, w = b.data.constructor === Uint8Array ? bytes.subarray(at, at + size) : new b.data.constructor(new Uint8Array(bytes.subarray(at, at + size)).buffer); at += size;
      let differ = 0, sum = 0, big = 0; const mask = bpp === 32 ? 0xffffff : 0xffff;
      for (let p = 0; p < w.length; p++) { const x = b.data[p] & mask, y = w[p] & mask; if (x === y) continue; differ++; let m = 0; if (bpp === 32) for (let s = 0; s < 24; s += 8) m = Math.max(m, Math.abs((x >> s & 255) - (y >> s & 255))); else m = Math.abs((x - y) << 16 >> 16); sum += m; big = Math.max(big, m); }
      console.log(`  ${ev.type.padEnd(14)} ${ev.name.padEnd(9)} -> ${name.padEnd(9)} ${String(differ).padStart(6)} pixels differ, mean ${(sum / w.length).toFixed(4)}, largest ${big}`); if (!chain) b.data.set(w); return r;
    }; }
  eng.picture(k); for (const [f, r] of run) f.run = r; if (i !== list.length) console.log('  events: port', i, 'original', list.length);
}
