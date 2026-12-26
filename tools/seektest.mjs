// node tools/seektest.mjs [n]  - is a jump the same picture as playing?  Plays pictures 0..end once, keeping a checksum of each, then
// jumps to n places (default 300, spread over the demo, plus the pictures around every timed script line) and compares.  Also: irregular
// screens (pictures skipped between two refreshes) against playing every picture.  Needs build/raw (tools/mkraw.py).
import { loadEngine } from './node-engine.mjs';
const eng = loadEngine(), n = +(process.argv[2] ?? 300), end = eng.lastPicture;
const sum = (d) => { let x = 0; for (let p = 0; p < d.length; p++) x = (Math.imul(x ^ d[p], 16777619) + p) | 0; return x; };
let t = performance.now(), sumMs = 0, worst = 0; const play = new Int32Array(end + 1);
for (let k = 0; k <= end; k++) { const a = performance.now(), s = eng.picture(k), d = performance.now() - a; sumMs += d; if (d > worst) worst = d; play[k] = sum(s.data); }
console.log(`played ${end + 1} pictures, ${(sumMs / (end + 1)).toFixed(2)} ms/picture, worst ${worst.toFixed(1)} ms`);
const at = new Set(); for (let i = 0; i < n; i++) at.add(Math.floor((i + 0.5) * (end + 1) / n));
for (const c of new Set(eng.cmdTimes)) for (const d of [-1, 0, 1, 2]) { const k = Math.ceil(c * eng.rate - 1e-6) + d; if (k >= 0 && k <= end) at.add(k); }
let bad = 0, slow = 0, slowK = 0, total = 0; const list = [];
for (const k of at) { const a = performance.now(), s = eng.seekPicture(k), d = performance.now() - a; total += d; if (d > slow) { slow = d; slowK = k; } if (sum(s.data) !== play[k]) { bad++; list.push(k); } }
console.log(`${at.size} jumps, ${bad} differing${bad ? ' (pictures ' + list.slice(0, 30).join(' ') + ')' : ''}; mean ${(total / at.size).toFixed(0)} ms, slowest ${slow.toFixed(0)} ms (picture ${slowK})`);
let bad2 = 0, shown = 0; const steps = [1, 2, 1, 3, 1, 6, 2, 1, 5]; eng.reset();
for (let k = 0, i = 0; k <= end; k += steps[i++ % steps.length]) { shown++; if (sum(eng.picture(k).data) !== play[k]) bad2++; }
console.log(`irregular screen (1 to 6 pictures per refresh): ${shown} shown, ${bad2} differing`);
let bad3 = 0; for (const from of [0, 1]) { eng.reset(); for (let k = from; k <= end; k += 2) if (sum(eng.picture(k).data) !== play[k]) bad3++; }
console.log(`every second picture skipped, both ways round: ${end + 1} shown, ${bad3} differing`);
process.exitCode = bad || bad2 || bad3 ? 1 : 0;
