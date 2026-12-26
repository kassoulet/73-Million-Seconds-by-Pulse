// node tools/render.mjs <seconds> [out.ppm]   - render the picture shown at time t headlessly (needs build/raw: tools/mkraw.py)
import fs from 'fs'; import { loadEngine } from './node-engine.mjs';
const eng = loadEngine(), t = parseFloat(process.argv[2] ?? '0'), out = process.argv[3] ?? 'frame.ppm', t0 = Date.now(), scr = eng.seek(t);
console.log(`picture ${eng.k} (t=${t}s) in ${Date.now() - t0} ms; end ${eng.endTime.toFixed(1)} s`);
const px = Buffer.alloc(scr.w * scr.h * 3);
for (let i = 0; i < scr.data.length; i++) { const v = scr.data[i]; px[i * 3] = (v >> 16) & 255; px[i * 3 + 1] = (v >> 8) & 255; px[i * 3 + 2] = v & 255; }
fs.writeFileSync(out, Buffer.concat([Buffer.from(`P6\n${scr.w} ${scr.h}\n255\n`), px]));
