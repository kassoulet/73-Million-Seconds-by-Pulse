// node tools/mktimes.mjs  - writes re/xm_times.json, the clock of every reference run: the player's own row table (docs/js/xmtime.js), [order][row] -> seconds.
// tools/rowtest.mjs checks that table against libopenmpt.
import fs from 'fs'; import { xmTimeline } from '../docs/js/xmtime.js';
const b = fs.readFileSync(new URL('../docs/assets/tour2.xm', import.meta.url)), { times, duration } = xmTimeline(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
fs.writeFileSync(new URL('../re/xm_times.json', import.meta.url), JSON.stringify(times)); console.log(times.length, 'orders, end', duration.toFixed(3), 's');
