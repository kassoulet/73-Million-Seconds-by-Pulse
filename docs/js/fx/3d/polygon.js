// polygon.js - what happens to a polygon between the camera transform and the filler: view volume test, clipping in camera space
// (0x60d90, new corners 0x8bb50), projection (0x589bc) and the cut into triangles (0x612ac).  Every value the original keeps in memory
// is a float32, so the arrays are Float32Array.

export const NEAR = 0.5;                                      // 0x10d8ac
export const RIGHT = 1, LEFT = 2, BOTTOM = 4, TOP = 8, BEHIND = 16;   // which planes of the view volume a corner is outside of (vertex +0x3c)
const f32 = Math.fround;

/** The corners of one object in camera space, plus room for the corners that extrusion and clipping add. */
export class Corners {
  constructor(n) {
    this.count = n; const cap = n + 64;                       // 3 extruded corners and at most 2 new ones per plane
    this.x = new Float32Array(cap); this.y = new Float32Array(cap); this.z = new Float32Array(cap);
    this.u = new Float32Array(cap); this.v = new Float32Array(cap);        // texture coordinates (vertex +0x2c, +0x30)
    this.sx = new Float32Array(cap); this.sy = new Float32Array(cap);      // on the screen (vertex +0x20, +0x24)
    this.out = new Uint8Array(cap); this.next = n;            // next free slot
    this.halfW = 160; this.halfH = 100; this.zoom = this.zoomY = f32(359.37);
  }
  view(w, h, zoom, zoomY) { this.zoomY = f32(zoomY); this.halfW = w * 0.5; this.halfH = h * 0.5; this.zoom = f32(zoom); }
  /** outside bits and screen position of corner i (0x89206, 0x588d8) */
  finish(i) {
    const zoom = this.zoom, zoomY = this.zoomY, z = this.z[i], px = f32(this.x[i] * zoom), py = f32(this.y[i] * zoomY), w = f32(z * this.halfW), h = f32(z * this.halfH);
    this.out[i] = (px >= w ? RIGHT : 0) | (-px >= w ? LEFT : 0) | (py >= h ? BOTTOM : 0) | (-py >= h ? TOP : 0) | (z < NEAR ? BEHIND : 0);
    if (z >= NEAR) { const iz = 1 / z; this.sx[i] = this.x[i] * zoom * iz + this.halfW; this.sy[i] = this.y[i] * zoomY * iz + this.halfH; }
  }
  /** the same for a corner that is not one of the object's own (0x588d8): here x*zoom is stored first */
  finishExtra(i) {
    this.finish(i); if (this.z[i] < NEAR) return;
    const iz = 1 / this.z[i]; this.sx[i] = f32(this.x[i] * this.zoom) * iz + this.halfW; this.sy[i] = iz * f32(this.y[i] * this.zoomY) + this.halfH;
  }
  /** the corners of a clipped polygon are projected again, with 1/z as a float32, and kept on the screen (0x589bc); the shared corners stay so */
  again(i) {
    const iz = f32(1 / this.z[i]), sx = f32(this.x[i] * this.zoom * iz + this.halfW), sy = f32(this.y[i] * this.zoomY * iz + this.halfH);
    const r = 2 * this.halfW - 0.5, b = 2 * this.halfH - 0.5;
    this.sx[i] = sx < 0 ? 0 : sx > r ? r : sx; this.sy[i] = sy < 0 ? 0 : sy > b ? b : sy;
  }
  /** new corner on the edge a-b at parameter t (0x8bb50) */
  between(a, b, t) {
    const i = this.next++;
    this.x[i] = (this.x[b] - this.x[a]) * t + this.x[a]; this.y[i] = (this.y[b] - this.y[a]) * t + this.y[a]; this.z[i] = (this.z[b] - this.z[a]) * t + this.z[a];
    this.u[i] = (this.u[b] - this.u[a]) * t + this.u[a]; this.v[i] = (this.v[b] - this.v[a]) * t + this.v[a];
    this.finish(i); return i;
  }
}

// polygons = lists of corner numbers; two lists are used in turn, one per clip plane
let list = new Int32Array(32), spare = new Int32Array(32);
export const polygon = () => list;

const cut = {                                                 // where the edge a-b crosses the plane, 0..1
  [BEHIND]: (c, a, b) => (c.z[a] - NEAR) / (c.z[a] - c.z[b]),
  [LEFT]: (c, a, b) => -(c.x[a] * c.zoom + c.z[a] * c.halfW) / ((c.x[b] - c.x[a]) * c.zoom + (c.z[b] - c.z[a]) * c.halfW),
  [RIGHT]: (c, a, b) => -(c.x[a] * c.zoom - c.z[a] * c.halfW) / ((c.x[b] - c.x[a]) * c.zoom - (c.z[b] - c.z[a]) * c.halfW),
  [TOP]: (c, a, b) => -(c.y[a] * c.zoomY + c.z[a] * c.halfH) / ((c.y[b] - c.y[a]) * c.zoomY + (c.z[b] - c.z[a]) * c.halfH),
  [BOTTOM]: (c, a, b) => -(c.y[a] * c.zoomY - c.z[a] * c.halfH) / ((c.y[b] - c.y[a]) * c.zoomY - (c.z[b] - c.z[a]) * c.halfH),
};
const PLANES = [BEHIND, LEFT, RIGHT, TOP, BOTTOM];            // the order of 0x60d90

/** Clip the polygon of n corners in polygon() against the view volume; returns the new number of corners (the result is in polygon()). */
export function clip(c, n) {
  let any = 0; for (let i = 0; i < n; i++) any |= c.out[list[i]];
  if (!any) return n;
  for (const plane of PLANES) {
    if (!(any & plane)) continue;
    const at = cut[plane]; let m = 0; any = 0;
    for (let i = 0; i < n; i++) {
      const a = list[i], b = list[i + 1 === n ? 0 : i + 1];
      if (!(c.out[a] & plane)) { spare[m++] = a; any |= c.out[a]; }
      if ((c.out[a] ^ c.out[b]) & plane) { const k = c.between(a, b, at(c, a, b)); spare[m++] = k; any |= c.out[k]; }
    }
    const t = list; list = spare; spare = t; n = m;
  }
  for (let i = 0; i < n; i++) c.again(list[i]);
  return n;
}

export const tri = new Int32Array(3);
/** triangle number i of a polygon of n corners: a strip from both ends (0x612ac) */
export function cutTriangle(n, i) {
  const k = i >> 1;
  if (i & 1) { tri[0] = list[k + 1]; tri[1] = list[n - k - 2]; } else { tri[0] = list[k]; tri[1] = list[k + 1]; }
  tri[2] = list[n - k - 1];
}
