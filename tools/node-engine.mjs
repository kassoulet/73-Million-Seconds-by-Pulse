// the player's engine in node, with the images decoded by tools/mkraw.py (build/raw)
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { Engine } from '../docs/js/engine.js'; import { xmTimeline } from '../docs/js/xmtime.js'; import '../docs/js/fx/index.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), A = root + '/docs/assets/', R = root + '/build/raw/';
export function loadEngine() {
  const meta = JSON.parse(fs.readFileSync(R + 'meta.json'));
  const assets = {
    text: (n) => fs.readFileSync(A + n, 'utf8'),
    bin: (n) => (fs.existsSync(A + n) ? new Uint8Array(fs.readFileSync(A + n)) : undefined),
    image(n) { // n like 'sleep.tga' -> sleep.png ; jpg stays jpg
      const f = n.replace(/\.tga$/i, '.png').replace(/\.unr$/i, '.png').toLowerCase();
      if (!meta[f]) throw new Error('no image ' + n);
      const b = fs.readFileSync(R + f + '.rgb32'); return { w: meta[f][0], h: meta[f][1], rgb: new Uint32Array(b.buffer, b.byteOffset, b.length >> 2).slice() };
    },
    idx(n) { const b = n.replace(/\.tga$/i, ''), p = A + b + '.tgapal';
      return { w: 256, h: 256, data: new Uint8Array(fs.readFileSync(A + b + '.idx')), pal: fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null }; },
  };
  const xm = fs.readFileSync(A + 'tour2.xm'), tl = xmTimeline(xm.buffer.slice(xm.byteOffset, xm.byteOffset + xm.length));
  return new Engine(assets, assets.text('script.unr'), tl);
}
