// node tools/cmp-rate.mjs REF..   - the port against the original's pictures made by re/golden_rate.py (REF = path without .bin), same picture numbers.
// References of SCREEN8 (BUF=4, 8 bit) are compared with the port's SCREEN8.
import fs from 'fs'; import { loadEngine } from './node-engine.mjs';
const eng = loadEngine(), N = 64000;
for (const ref of process.argv.slice(2)) {
  const { rate, k0, n, bpp = 32 } = JSON.parse(fs.readFileSync(ref + '.json')), fd = fs.openSync(ref + '.bin'), b = Buffer.alloc(N * bpp / 8); let exact = 0, sum = 0, near = 0, worst = 0, wk = 0;
  if (Math.abs(eng.rate - rate) > 0.01) throw new Error(ref + ': made at ' + rate + ' pictures/s, the port draws ' + eng.rate);
  for (let i = 0; i < n; i++) {
    const s = i ? eng.picture(k0 + i) : eng.seekPicture(k0), D = (bpp === 8 ? eng.bufs.SCREEN8 : s).data; fs.readSync(fd, b); let d = 0, differ = 0;
    for (let p = 0; p < N; p++) {
      if (bpp === 8) { const x = Math.abs(D[p] - b[p]); d += x; if (x) differ++; if (x <= 8) near++; continue; }
      const v = D[p], q = p * 4, x = Math.abs((v & 255) - b[q]), y = Math.abs(((v >> 8) & 255) - b[q + 1]), z = Math.abs(((v >> 16) & 255) - b[q + 2]); d += x + y + z; if (x + y + z) differ++; if (x <= 8 && y <= 8 && z <= 8) near++;
    }
    d /= N * (bpp === 8 ? 1 : 3); sum += d; if (!differ) exact++; if (d > worst) { worst = d; wk = k0 + i; }
  }
  fs.closeSync(fd); console.log(`${ref.split('/').pop().padEnd(8)} ${String(n).padStart(4)} pictures from ${String(k0).padStart(5)}: ${exact} exact, mean error ${(sum / n).toFixed(3)}/255, worst ${worst.toFixed(3)} (picture ${wk}), within 8 levels ${(100 * near / n / N).toFixed(2)}%`);
}
