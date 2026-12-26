// node tools/mkcarry.mjs  - writes docs/assets/carry.bin: the 4 bytes the 8 bit lowpass leaves in its scratch row, after every 4th
// picture of an uninterrupted run (docs/js/engine.js, _goto).  Run it again after any change that alters a picture.
import fs from 'fs'; import { loadEngine } from './node-engine.mjs'; import { FX } from '../docs/js/core.js';
const eng = loadEngine(), out = new Uint8Array(4 * (Math.floor(eng.lastPicture / 4) + 1)), carry = FX.get('lowpass').carry;
for (let k = 0; k <= eng.lastPicture; k++) { eng.update(k / eng.rate); if (k % 4 === 0) out.set(carry, k); }
fs.writeFileSync(new URL('../docs/assets/carry.bin', import.meta.url), out); console.log('carry.bin', out.length, 'bytes');
