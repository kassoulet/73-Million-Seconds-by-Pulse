// node tools/rowtest.mjs  - when does each row of the module start?  The player's table (docs/js/xmtime.js) and the clock of the reference
// runs (re/xm_times.json) against libopenmpt: the player's own worklet renders the module without a jump in node, 32 samples at a time, and says after
// each piece which order and row it plays.  Needs only the repository.  Exit code 1 if a row is missing, extra, out of order or more than 2 ms off.
import fs from 'fs'; import { xmTimeline } from '../docs/js/xmtime.js';
const RATE = 48000, STEP = 32, LIMIT = 0.002; let Processor;
const at = (p) => new URL('../' + p, import.meta.url), file = fs.readFileSync(at('docs/assets/tour2.xm'));
const tl = xmTimeline(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), ref = JSON.parse(fs.readFileSync(at('re/xm_times.json')));
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => { this.said = m; } }; } };
globalThis.registerProcessor = (_n, c) => { Processor = c; }; globalThis.sampleRate = RATE; globalThis.currentTime = 0;
await import(at('docs/vendor/chiptune3/chiptune3.worklet.js')); await new Promise((r) => setTimeout(r, 200));
const m = new Processor(), send = (cmd, val) => m.handleMessage_({ data: { cmd, val } });
send('config', { repeatCount: 0, stereoSeparation: 100, interpolationFilter: 1 }); send('play', file);
const l = new Float32Array(STEP), r = new Float32Array(STEP), heard = []; let last = '', end = 0;
for (let n = 0; n < RATE * 400; n += STEP) {
  m.said = null; m.process([], [[l, r]], {}); const s = m.said; if (!s || s.cmd !== 'pos') break;
  if (s.order + ':' + s.row !== last) { last = s.order + ':' + s.row; if (heard.length && !s.order && !s.row) { end = n / RATE; break; } heard.push([s.order, s.row, n / RATE]); }   // back at the first row: the end
}
// the rows the table says are played: a skipped row has the start time of what follows it
const rows = []; tl.times.forEach((o, i) => o.forEach((t, j) => { if ((o[j + 1] ?? tl.times[i + 1]?.[0] ?? tl.duration) > t) rows.push([i, j, t]); }));
let worst = 0, where = '', order = 0;
for (let i = 0; i < Math.max(rows.length, heard.length); i++) {
  const a = rows[i], b = heard[i]; if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) { if (!order++) console.log('first row that differs: table', a, 'libopenmpt', b); continue; }
  const d = Math.abs(a[2] - b[2]); if (d > worst) { worst = d; where = `${a[0]}.${a[1]}`; }
}
const same = JSON.stringify(ref) === JSON.stringify(tl.times), ok = !order && worst < LIMIT && Math.abs(end - tl.duration) < LIMIT && same;
console.log(`rows in the table ${rows.length}, played by libopenmpt ${heard.length}, not the same row ${order}; largest difference ${(worst * 1000).toFixed(2)} ms${where && ' at ' + where}; end ${tl.duration.toFixed(3)} and ${end.toFixed(3)} s; re/xm_times.json ${same ? 'is the same table' : 'DIFFERS from it'}`);
console.log(ok ? 'passed' : 'FAILED'); process.exitCode = ok ? 0 : 1;
