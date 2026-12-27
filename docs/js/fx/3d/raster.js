// raster.js - triangle fillers.  The original has about 25 of them, chosen by pixel format and shading mode; the demo uses
//  * 0x612fc  beams: adds +k at the left end and -k just after the right end of every span of a 16 bit buffer (summed up later by `interpolator`)
//  * 0x6f75c  texture, blended into a 32 bit buffer;  0x68844 / 0x65274  the same, opaque
// They share the edge set-up.  Checked triangle by triangle against the original's own calls (re/NOTES.md, session of 2026-12-27).

const f32 = Math.fround;

// ------------------------------------------------------------------------------------------------ edges as the original walks them
// Two edges go down the screen: "a" (left as a rule) and "b".  A position is turned into 16.16 by adding 1.5 * 2^36 to it and reading the low
// half of the double (rounds to nearest); a pixel or row is then taken as (value + 0xfff0) >> 16.  Edge b is kept with the 1.5 * 2^36 already
// added, in an x87 register.  The program runs the FPU at 53 bits (control word 0x127f), so that leaves 16 fraction bits at every step.
const FLAT = f32(0.0225);                                     // 0x3cb851ec: an edge lower than this counts as horizontal
const fix = (x) => { const s = x * 65536, r = Math.floor(s + 0.5); return (r - s === 0.5 && (r & 1) ? r - 1 : r); };
const pixel = (x) => ((fix(x) + 0xfff0) >>> 16);
const reg = (x) => fix(x) / 65536;
const E = { ax: 0, ay: 0, bx: 0, by: 0, cx: 0, cy: 0, long: 0, split: 0, left: false, y0: 0, y1: 0, y2: 0, topA: 0, topB: 0, botA: 0, botB: 0, slopeTop: 0, slopeBot: 0, order: 0 };
/** Sort the corners from top to bottom and set the slopes (0x612fc - 0x61658, the same in 0x6f75c). left: the middle corner is on edge a. */
function edges(ax, ay, bx, by, cx, cy) {
  let ab = f32(ay - by), ac = f32(ay - cy), bc = f32(by - cy), t, o0 = 0, o1 = 1, o2 = 2;
  const neg = (d) => d < 0 || Object.is(d, -0);
  if (!neg(ab)) { t = ax; ax = bx; bx = t; t = ay; ay = by; by = t; t = o0; o0 = o1; o1 = t; ab = -ab; t = bc; bc = ac; ac = t; }
  if (!neg(ac)) { t = ax; ax = cx; cx = t; t = ay; ay = cy; cy = t; t = o0; o0 = o2; o2 = t; ac = -ac; t = ab; ab = -bc; bc = -t; }
  if (!neg(bc)) { t = bx; bx = cx; cx = t; t = by; by = cy; cy = t; t = o1; o1 = o2; o2 = t; bc = -bc; t = ab; ab = ac; ac = t; }
  // flat bottom: here the original has a slip, it puts the x of the middle corner (still in ecx) where the height of the lower part belongs (0x613ee - 0x61402)
  if (Math.abs(bc) <= FLAT && bx <= cx) { bc = -bx; t = bx; bx = cx; cx = t; t = by; by = cy; cy = t; t = o1; o1 = o2; o2 = t; t = ab; ab = ac; ac = t; }
  if (Math.abs(ab) <= FLAT && ax <= bx) { t = ax; ax = bx; bx = t; t = ay; ay = by; by = t; t = o0; o0 = o1; o1 = t; ab = -ab; t = bc; bc = ac; ac = t; }
  const hTop = -ab, hBot = -bc, long = (ax - cx) / ac, split = f32(hTop * long + ax);
  E.ax = ax; E.ay = ay; E.bx = bx; E.by = by; E.cx = cx; E.cy = cy; E.order = o0 | o1 << 2 | o2 << 4; E.split = split;
  E.y0 = pixel(ay); E.y1 = pixel(by); E.y2 = pixel(cy);
  E.left = Math.abs(hTop) < FLAT || (Math.abs(hBot) >= FLAT && split >= bx); const L = f32(long); E.long = L;
  if (E.left) { E.topB = E.botB = L; if (hTop) E.topA = f32(E.slopeTop = (bx - ax) / hTop); if (hBot) E.botA = f32(E.slopeBot = (cx - bx) / hBot); }
  else { E.slopeTop = long; E.topA = E.botA = L; if (hTop) E.topB = f32((bx - ax) / hTop); if (hBot) E.botB = f32((cx - bx) / hBot); }
}

/** beam filler (0x612fc): dst is a Uint16Array; adds k at the first pixel of every span and subtracts it just after the last one. The corners must be
 *  inside the screen by 1 pixel and 1.4 pixels (0x28847 moves them there). */
export function triDelta16(dst, W, k, ax, ay, bx, by, cx, cy) {
  edges(ax, ay, bx, by, cx, cy);
  let y = E.y0, p = y * W, a = 0, b = 0;
  { const d = y - E.ay; a = E.topA * d + E.ax; b = reg(E.topB * d + E.ax); }
  for (; y < E.y1; y++, p += W, a += E.topA, b = reg(b + E.topB)) { const l = pixel(a), n = pixel(b) - l; if (n > 0 && n <= 1000) { dst[p + l] += k; dst[p + l + n] -= k; } }
  { const d = y - E.by; if (E.left) a = E.botA * d + E.bx; else b = reg(E.botB * d + E.bx); }
  for (; y < E.y2; y++, p += W, a += E.botA, b = reg(b + E.botB)) { const l = pixel(a), n = pixel(b) - l; if (n > 0 && n <= 1000) { dst[p + l] += k; dst[p + l + n] -= k; } }
}

const leftPixel = (x) => ((fix(x) + 0xffe0) >>> 16);          // the textured fillers round the left end of a span a little later
/** Textured fillers into a 32 bit buffer: pixel = keep[pixel] + colour (0x6f75c) or, without keep, pixel = colour (0x68844, 0x65274).  tex = Uint32Array(256*256) of colours that are already
 *  multiplied by their weight, keep = 256 bytes, what stays of a channel of the picture (see blendTables).  p = Corners, a b c = corner numbers. */
export function triTex32(dst, W, tex, keep, p, a, b, c) {
  const ax = p.sx[a], ay = p.sy[a], bx = p.sx[b], by = p.sy[b], cx = p.sx[c], cy = p.sy[c], U = p.u, V = p.v;
  // all three v equal: moved apart by 1, in the corner itself, so the next triangles see it too (0x27c63 - 0x27cdf)
  { const wrap = (t) => (t >= 255 ? f32(t - 255) : t), va = wrap(V[a]), vb = wrap(V[b]), vc = wrap(V[c]);
    if (va === vb && va === vc) { const ua = wrap(U[a]), ub = wrap(U[b]), uc = wrap(U[c]); if (ua === ub) V[c] -= 1; if (ua === uc) V[b] -= 1; if (uc === ub) V[a] -= 1; } }
  // u and v per pixel to the right and per row down, from the plane through the three corners: solved over the height of a-b (0x6f7ca), or over its width if a-b is flat (0x6f9b6)
  const ua = U[a], va = V[a], ru = U[c], rv = V[c]; let ux, uy, vx, vy;
  if (Math.abs(f32(by - ay)) >= FLAT) {
    const one = 1 / (by - ay), kx = (bx - ax) * one, ku = (U[b] - ua) * one, kv = (V[b] - va) * one, h = cy - ay, den = cx - ax - h * kx; if (f32(den) === 0) return;
    const inv = 1 / den; ux = (ru - (h * ku + ua)) * inv; vx = (rv - (h * kv + va)) * inv; uy = ku - kx * ux; vy = kv - kx * vx;
  } else {
    if (f32(bx - ax) === 0) return;
    const one = 1 / (bx - ax), ky = (by - ay) * one, ku = (U[b] - ua) * one, kv = (V[b] - va) * one, w = cx - ax, den = cy - ay - w * ky; if (f32(den) === 0) return;
    const inv = 1 / den; uy = (ru - (w * ku + ua)) * inv; vy = (rv - (w * kv + va)) * inv; ux = ku - ky * uy; vx = kv - ky * vy;
  }
  const du = fix(ux) | 0, dv = fix(vx) | 0;
  edges(ax, ay, bx, by, cx, cy);
  const top = E.order & 3, mid = (E.order >> 2) & 3, it = top === 0 ? a : top === 1 ? b : c, im = mid === 0 ? a : mid === 1 ? b : c;
  let y = E.y0, d = y - E.ay, xa = E.topA * d + E.ax, xb = reg(E.topB * d + E.ax);
  let us = f32(ux * E.slopeTop + uy), vs = f32(vx * E.slopeTop + vy), u = reg(us * d + U[it]), v = reg(vs * d + V[it]);
  let sa = E.topA, sb = E.topB, end = E.y1;
  for (let part = 0; part < 2; part++) {
    for (; y < end; y++, xa += sa, xb = reg(xb + sb), u = reg(u + us), v = reg(v + vs)) {
      const l = leftPixel(xa), n = pixel(xb) - l; if (n <= 0 || n > 1000) continue;
      let uf = fix(u + ux * (l - xa)) | 0, vf = fix(v + vx * (l - xa)) | 0;
      if (!keep) for (let i = y * W + l, e = i + n; i < e; i++, uf = (uf + du) | 0, vf = (vf + dv) | 0) dst[i] = tex[(vf >>> 8) & 0xff00 | (uf >>> 16) & 255];
      else for (let i = y * W + l, e = i + n; i < e; i++, uf = (uf + du) | 0, vf = (vf + dv) | 0) {
        const o = dst[i]; dst[i] = (keep[(o >>> 16) & 255] << 16 | keep[(o >>> 8) & 255] << 8 | keep[o & 255]) + tex[(vf >>> 8) & 0xff00 | (uf >>> 16) & 255];
      }
    }
    if (part) break;
    d = y - E.by; end = E.y2;
    if (E.left) { sa = E.botA; xa = sa * d + E.bx; us = f32(ux * E.slopeBot + uy); vs = f32(vx * E.slopeBot + vy); u = reg(us * d + U[im]); v = reg(vs * d + V[im]); }
    else { sb = E.botB; xb = reg(sb * d + E.bx); }
  }
}
