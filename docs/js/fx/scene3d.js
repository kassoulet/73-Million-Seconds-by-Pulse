// scene3d.js - the 3D system of "73 million seconds": scene file loaders (UNLW .lwe, UEXP .exp, LWV objects), keyframe
// animation, a software renderer and the `scene` effect (see API3D.md for the API used by the volume / flare modules).
import { rsqrt } from './3d/rsqrt.js';
import { FX } from '../core.js';
import { Hooks } from '../engine.js';
import { parseLWE, parseLWV, parseEXP } from './3d/formats.js';
import { evalKeys, withEndKey } from './3d/anim.js';
import { hpbToMatrix, hpbToObjectMatrix } from './3d/math3d.js';
import { triTex32, triDelta16 } from './3d/raster.js';
import { Corners, clip, cutTriangle, polygon, tri, NEAR } from './3d/polygon.js';

const IDENT = () => { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };

/** A named object of a scene. `world` = column-major 4x4 (object -> world) valid after Scene3D.evaluate(). */
export class SceneObject {
  constructor(name, kind) {
    this.name = name; this.kind = kind; this.world = IDENT(); this.visible = true;
    this.mesh = null;   // { positions Float32Array(3n), normals Float32Array(3n), uv Float32Array(2n) | null, indices Uint32Array(3t), tsurf Uint16Array(t), surfaces[] }
    this.bbox = null; this.meshVersion = 0; this.keys = null; this.base = null; this.smooth = true;
  }
  /** Replace the geometry (used by marchingcubes). normals optional (then flat normals are derived). Positions are in object space. */
  setMesh(positions, indices, normals, faceNormals, opts) {
    const n = positions.length / 3;
    const m = this.mesh || {}; const surfaces = m.surfaces || [{ name: 'mc', texture: '', color: [255, 255, 255], opacity: 255, mode: 4 }];
    // the polygons keep the material of the first polygon of the original object (not material 0)
    const first = this.first ??= m.tsurf && m.tsurf.length ? m.tsurf[0] : 0;
    const tsurf = new Uint16Array(indices.length / 3); tsurf.fill(first);
    this.mesh = { positions, indices, normals: normals || computeNormals(positions, indices), uv: null, tsurf, surfaces };
    this.smooth = !(opts && opts.smooth === false);
    this.meshVersion++;                                      // the box around the object stays that of the file (the volumes are laid out in it)
  }
  getBBox() { return this.bbox; }
}

export class Scene3D {
  constructor(file, kind) {
    this.file = file; this.kind = kind; this.objects = []; this.nulls = []; this.lights = []; this.duration = 1000; this.fps = 30;
    this.camera = { pos: new Float64Array(3), R: new Float64Array(9), zoom: 359.37, roll: 0 }; // R: camera axes (columns) in world space: cam = R^T (p - pos)
    this.flag = ''; this.lwotr = 255; this.lwoshading = 4; this.time = 0; this.target = null;
    this._d = new Float64Array(6);
  }
  // the original renames "x.lwo" to "x.lwv" in the object record, scripts use the .lwv spelling
  getObject(name) { const n = name.toLowerCase().replace(/\.lw[ov]$/, ''); return this.objects.find((o) => o.name.toLowerCase().replace(/\.lw[ov]$/, '') === n) || null; }
  getNull(name) { name = name.toLowerCase(); return this.nulls.find((o) => o.name.toLowerCase() === name) || null; }
  getLight(name) { name = name.toLowerCase(); return this.lights.find((o) => o.name.toLowerCase() === name) || null; }

  /** Evaluate every animated entity at scene frame t (the `scene` effect passes (seconds*speed+offset)). */
  evaluate(t) {
    this.time = t; const d = this._d;
    const key = (keys, n) => { evalKeys(keys, t, d.subarray(0, n), keys[keys.length - 1].frame); return d; };
    if (this.kind === 'lwe') {
      for (const o of this.objects.concat(this.nulls)) {
        key(o.keys, 6); const W = o.world; const R = o._R || (o._R = new Float64Array(9)); hpbToObjectMatrix(d[3], d[4], d[5], R);
        W[0] = R[0]; W[1] = R[3]; W[2] = R[6]; W[3] = 0; W[4] = R[1]; W[5] = R[4]; W[6] = R[7]; W[7] = 0; W[8] = R[2]; W[9] = R[5]; W[10] = R[8]; W[11] = 0; W[12] = d[0]; W[13] = d[1]; W[14] = d[2]; W[15] = 1;
        o.pos = [d[0], d[1], d[2]];
      }
      for (const l of this.lights) { key(l.keys, 6); l.pos[0] = d[0]; l.pos[1] = d[1]; l.pos[2] = d[2]; }
      const c = this.camera, ck = this.camsrc.keys; key(ck, 6);
      c.pos[0] = d[0]; c.pos[1] = d[1]; c.pos[2] = d[2]; hpbToMatrix(d[3], d[4], d[5], c.R);
      c.R[1] = -c.R[1]; c.R[4] = -c.R[4]; c.R[7] = -c.R[7]; // screen y points down
    } else {
      for (const o of this.objects) { if (o.turn) turnObject(o, t); if (o.keys && o.keys.length) { key(o.keys, 3); o.world.set([d[0], d[1], d[2]], 12); o.pos = [d[0], d[1], d[2]]; } }
      for (const l of this.lights) { key(l.keys, 3); l.pos[0] = d[0]; l.pos[1] = d[1]; l.pos[2] = d[2]; }
      const cs = this.camsrc, c = this.camera; const e = new Float64Array(3), g = new Float64Array(3);
      evalKeys(cs.pos, t, e, cs.pos[cs.pos.length - 1].frame); evalKeys(cs.target, t, g, cs.target[cs.target.length - 1].frame);
      c.pos[0] = e[0]; c.pos[1] = e[1]; c.pos[2] = e[2];
      let fx = g[0] - e[0], fy = g[1] - e[1], fz = g[2] - e[2]; const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
      // 3ds max is Z up: right = forward x up, down = forward x right
      let rx = fy * 1 - fz * 0, ry = fz * 0 - fx * 1, rz = 0; const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
      const dx = fy * rz - fz * ry, dy = fz * rx - fx * rz, dz = fx * ry - fy * rx;
      const R = c.R; R[0] = rx; R[3] = ry; R[6] = rz; R[1] = dx; R[4] = dy; R[7] = dz; R[2] = fx; R[5] = fy; R[8] = fz;
      const fov = cs.fov.length ? cs.fov[0].value : 0.8; c.fov = fov; c.zoom = Math.fround(this.width * 0.5 / Math.tan(fov * 0.5)); c.zoomY = Math.fround(c.zoom * (this.height / this.width) * (4 / 3));     // camera +0x20, +0x24: the pixels of 320x200 are not square
    }
  }
  /** World point -> camera space [x,y,z] into out (Float64Array(3)) */
  toCamera(p, out) {
    const c = this.camera, R = c.R, x = p[0] - c.pos[0], y = p[1] - c.pos[1], z = p[2] - c.pos[2];
    out[0] = R[0] * x + R[3] * y + R[6] * z; out[1] = R[1] * x + R[4] * y + R[7] * z; out[2] = R[2] * x + R[5] * y + R[8] * z; return out;
  }
}

/** Project a world space point with the camera of `scene` as the renderer does: out = [screenX, screenY, cameraZ]. Returns false if behind the camera. */
const _pc = new Float64Array(3);
export function projectPoint(ctx, scene, p3, out) {
  scene.toCamera(p3, _pc); const w = scene.width || 320, h = scene.height || 200, z = _pc[2];
  out[2] = z; if (z <= NEAR) { out[0] = out[1] = 0; return false; }
  out[0] = w * 0.5 + _pc[0] * scene.camera.zoom / z; out[1] = h * 0.5 + _pc[1] * scene.camera.zoom / z; return true;
}

/** scene by script name: the instance name of a `scene` event ("jabole") or the file name given to loadscene. */
export function getScene(ctx, name) {
  if (!name) return null; const n = name.toLowerCase();
  const evs = ctx.engine && ctx.engine.events;
  if (evs) for (const e of evs) if (e.type === 'scene' && e.name.toLowerCase() === n && e.state && e.state.scene) return e.state.scene;
  if (ctx.scenes && ctx.scenes[n]) return ctx.scenes[n];
  return null;
}

// ------------------------------------------------------------------------------------------------ mesh helpers
function bboxOf(P) { const b = [1e30, 1e30, 1e30, -1e30, -1e30, -1e30]; for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { if (P[i + k] < b[k]) b[k] = P[i + k]; if (P[i + k] > b[3 + k]) b[3 + k] = P[i + k]; } return b; }
function computeNormals(P, I) {  // smooth: sum of unit face normals per vertex, normalised (as 0x5dbb0 does)
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const v of [a, b, c]) { N[v] += nx; N[v + 1] += ny; N[v + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}
/** unit normals of the faces, for the visibility test */
function faceNormals(P, I) {
  const F = new Float32Array(I.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    F[t] = nx * l; F[t + 1] = ny * l; F[t + 2] = nz * l;
  }
  return F;
}
function makeObject(name, kind, lwv, keys, shading, lwotr) {
  const o = new SceneObject(name, kind); o.keys = keys;
  if (lwv) {
    const I = lwv.indices; for (let t = 0; t < I.length; t += 3) { const a = I[t]; I[t] = I[t + 2]; I[t + 2] = a; }   // the loader (0x1cacc) turns the corners round
    o.mesh = { positions: lwv.positions, normals: computeNormals(lwv.positions, lwv.indices), uv: lwv.uv, indices: lwv.indices, tsurf: lwv.tsurf,
      surfaces: lwv.surfaces.map((s) => ({ name: s.name, texture: s.texture, color: s.color, opacity: lwotr, mode: shading })) };
    o.bbox = bboxOf(lwv.positions);
  }
  return o;
}

/** 0x23c50: spherical interpolation of two quaternions (not brought to length 1) */
function slerp(p, q, t) {
  let dot = p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3], sign = 1; if (dot < 0) { dot = -dot; sign = -1; }
  let s0 = 1 - t, s1 = t; if (1 - dot >= 1e-5) { const a = Math.acos(dot), k = 1 / Math.sin(a); s0 = Math.sin((1 - t) * a) * k; s1 = Math.sin(t * a) * k; }
  return p.map((v, i) => Math.fround(s0 * v + sign * s1 * q[i]));
}
/** The boxes have one rotation key.  The original puts an end key at frame 65534 behind it, with a rotation nobody set, and so the boxes turn very slowly
 *  towards it (0x24c88; 0.8 degrees after 19 s).  These end rotations (w x y z) were read from the original's memory; where they come from is not known. */
const LAST_FRAME = 65534, END_TURN = { 'box2.exp': [0.7615388631820679, -0.6481192111968994, 0.0, 0.6481192111968994], 'box3.exp': [0.6954090595245361, 0.7186141014099121, 0.0, -0.7186141014099121] }, NO_TURN = [0, 0, 0, 0];
function turnObject(o, frame) {
  const t = Math.fround(frame / LAST_FRAME), start = o.turn.from, W = o.world;
  const [w, x, y, z] = slerp(slerp(start, o.turn.to, t), slerp(start, NO_TURN, t), 2 * t * (1 - t));                       // squad with an end tangent of zero
  W[0] = 1 - 2 * (y * y + z * z); W[1] = 2 * (x * y - w * z); W[2] = 2 * (x * z + w * y);                                 // 0x2e4bc
  W[4] = 2 * (x * y + w * z); W[5] = 1 - 2 * (x * x + z * z); W[6] = 2 * (y * z - w * x);
  W[8] = 2 * (x * z - w * y); W[9] = 2 * (y * z + w * x); W[10] = 1 - 2 * (x * x + y * y);
}

/** 3D Studio files hold the corners in world space; the original turns them back into the object's own axes (they are also the axes of the volumes). */
function ownSpace(P, tm) {
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = (P[i] - tm[9]) * tm[k * 3] + (P[i + 1] - tm[10]) * tm[k * 3 + 1] + (P[i + 2] - tm[11]) * tm[k * 3 + 2];
  return out;
}

/** Hooks.loadScene: `loadscene file buffer flag`. ctx.lwotr / ctx.lwoshading at load time are baked into the surfaces (as the original does). */
// The original's lwotr / lwoshading globals start at 7 / 3 (data at 0xc3258); the engine's ctx defaults (255 / 4) only apply once the script has issued the commands.
function surfaceDefaults(ctx) {
  const e = ctx.engine; if (!e || !e.cmds) return [ctx.lwotr, ctx.lwoshading];
  let tr = 7, sh = 3;
  for (let i = 0; i < e.next && i < e.cmds.length; i++) { const c = e.cmds[i]; if (c.cmd === 'lwotr') tr = +c.rest; else if (c.cmd === 'lwoshading') sh = +c.rest; }
  return [tr, sh];
}
export function loadScene(file, bufName, flag, ctx) {
  const f = file.toLowerCase(), bin = ctx.assets.bin(f), u8 = new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
  let S;
  if (f.endsWith('.exp')) {
    const d = parseEXP(u8); S = new Scene3D(f, 'exp'); S.duration = d.duration;
    S.materials = d.materials;
    for (const o of d.objects) {
      const mats = d.materials;
      const so = new SceneObject(o.name, 'object');
      const n = o.positions.length / 3;
      const surfaces = mats.map((m) => ({ name: m.name, texture: m.texture, color: m.diffuse.map((x) => x * 255), opacity: m.opacity, mode: m.mode }));
      const positions = ownSpace(o.positions, o.tm); for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) so.world[r * 4 + k] = o.tm[r * 3 + k];
      so.mesh = { positions, normals: computeNormals(positions, o.indices), uv: null, uvs: o.uvs, triUV: o.triUV, indices: o.indices, tsurf: o.tmat, surfaces };
      so.bbox = bboxOf(positions); so.keys = o.pos.length ? o.pos.map((k) => ({ frame: k.frame, v: k.v, tension: k.tension, continuity: k.continuity, bias: 0, linear: k.linear })) : null;
      if (END_TURN[f] && o.rot.length) so.turn = { from: o.rot[0].q.slice(1, 5), to: END_TURN[f] };
      S.objects.push(so);
    }
    for (const l of d.lights) S.lights.push({ name: l.name, color: l.color, pos: [0, 0, 0], keys: l.pos.map((k) => ({ frame: k.frame, v: k.v, tension: k.tension, continuity: k.continuity, bias: 0, linear: k.linear })) });
    const c = d.cameras[0]; const kk = (a) => a.map((k) => ({ frame: k.frame, v: k.v, tension: k.tension, continuity: k.continuity, bias: 0, linear: k.linear }));
    S.camsrc = { pos: withEndKey(kk(c.pos)), target: withEndKey(kk(c.target)), fov: c.fov, roll: c.roll };
  } else {
    const sd = surfaceDefaults(ctx); const d = parseLWE(u8); S = new Scene3D(f, 'lwe'); S.duration = d.duration;
    for (const o of d.objects) {
      const lwvName = o.name.toLowerCase().replace(/\.lwo$/, '.lwv'); let lwv = null;
      try { lwv = parseLWV(ctx.assets.bin(lwvName)); } catch (e) { console.warn('scene3d: object file ' + lwvName + ' missing'); }
      S.objects.push(makeObject(o.name, 'object', lwv, o.keys, sd[1], sd[0]));
    }
    for (const n of d.nulls) S.nulls.push(makeObject(n.name, 'null', null, n.keys, 0, 0));
    for (const l of d.lights) S.lights.push({ name: 'light', color: l.color, pos: [0, 0, 0], keys: l.keys });
    S.camsrc = d.cameras[0]; S.camera.zoom = S.camera.zoomY = 359.37;
  }
  S.flag = flag || ''; S.lwotr = surfaceDefaults(ctx)[0]; S.lwoshading = surfaceDefaults(ctx)[1]; S.width = 320; S.height = 200;
  S.evaluate(0);
  return S;
}
Hooks.loadScene = loadScene;

// ------------------------------------------------------------------------------------------------ renderer
const texCache = new Map();
function getTex(ctx, name, bpp) {
  const key = name + '/' + bpp; let t = texCache.get(key); if (t) return t;
  let rgb = null;
  try { const im = ctx.assets.image(name || 'echo.png'); rgb = im.rgb; if (im.w !== 256 || im.h !== 256) rgb = null; } catch (e) { rgb = null; }
  if (!rgb) { rgb = new Uint32Array(65536); for (let i = 0; i < 65536; i++) { const g = i & 255; rgb[i] = (g << 16) | (g << 8) | g; } }
  if (bpp === 8) { const l = new Uint8Array(65536); for (let i = 0; i < 65536; i++) { const c = rgb[i]; l[i] = ((c >> 16 & 255) * 77 + (c >> 8 & 255) * 150 + (c & 255) * 29) >> 8; } t = l; } else t = rgb;
  texCache.set(key, t); return t;
}

/** What blending with weight `opacity` (0..255, `lwotr`) needs: the colours of the texture multiplied by it, and what stays of the picture for
 *  each channel value.  The palette has 6 bits per channel.  Both tables equal the original's in memory for weights 7 and 57. */
const blendCache = new Map();
function blendTables(ctx, name, opacity) {
  const key = name + '/' + opacity; let t = blendCache.get(key); if (t) return t;
  const rgb = getTex(ctx, name, 32), tex = new Uint32Array(65536), keep = new Uint8Array(256), part = 1 - opacity * Math.fround(1 / 255);
  const bits = /jpg$/i.test(name) ? 255 : 252, w = (c) => Math.floor((c & bits) * opacity / 255);      // the JPEG texture is kept in 32 bit, without a palette
  for (let i = 0; i < 65536; i++) { const c = rgb[i]; tex[i] = w(c >> 16 & 255) << 16 | w(c >> 8 & 255) << 8 | w(c & 255); }
  for (let i = 0; i < 256; i++) keep[i] = Math.floor(i * part);
  blendCache.set(key, t = { tex, keep: opacity >= 255 ? null : keep }); return t;
}

const _bits = new Float32Array(1), _int = new Uint32Array(_bits.buffer);
const FAR_SCALE = 2000;                                      // 0x10d960
/** The faces of a scene, sorted by the sum of their corners' z, far to near (0x895c8 - 0x895f3, 0x2b3df): the key is the upper 20 bits of a
 *  float32, equal keys stay in the order of the file. */
class FaceList {
  constructor() { this.n = 0; this.grow(1024); this.count = new Uint32Array(1025); }
  grow(cap) { const old = this; const k = new Uint32Array(cap), o = new Uint16Array(cap), f = new Uint32Array(cap); if (old.key) { k.set(old.key); o.set(old.obj); f.set(old.face); } this.key = k; this.obj = o; this.face = f; this.order = new Uint32Array(cap); this.tmp = new Uint32Array(cap); }
  add(obj, face, z) {
    if (this.n === this.key.length) this.grow(this.n * 2);
    _bits[0] = z * FAR_SCALE; const b = _int[0]; this.key[this.n] = (b >>> 31 ? ~b : b | 0x80000000) >>> 12; this.obj[this.n] = obj; this.face[this.n++] = face;
  }
  pass(src, dst, shift) {
    const c = this.count, key = this.key, n = this.n; c.fill(0);
    for (let i = 0; i < n; i++) c[1024 - ((key[i] >>> shift) & 1023)]++;
    for (let i = 0; i < 1024; i++) c[i + 1] += c[i];
    for (let i = 0; i < n; i++) { const f = src[i]; dst[c[1023 - ((key[f] >>> shift) & 1023)]++] = f; }
  }
  sort() { for (let i = 0; i < this.n; i++) this.tmp[i] = i; this.pass(this.tmp, this.order, 0); this.pass(this.order, this.tmp, 10); return this.tmp; }
}

const _m = new Float32Array(12);
/** Matrix from an object's own space to camera space, one row per camera axis (0x1286d0). */
export function objectToCamera(scene, o, out) {
  const cam = scene.camera, R = cam.R, W = o.world;
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < 3; i++) out[k * 4 + i] = R[k] * W[i * 4] + R[3 + k] * W[i * 4 + 1] + R[6 + k] * W[i * 4 + 2];
    out[k * 4 + 3] = R[k] * (W[12] - cam.pos[0]) + R[3 + k] * (W[13] - cam.pos[1]) + R[6 + k] * (W[14] - cam.pos[2]);
  }
  return out;
}
/** Camera transform of an object's corners (0x5852a, 0x89078): positions, outside bits, screen positions, environment map coordinates. */
function transform(scene, o) {
  const m = o.mesh, P = m.positions, N = m.normals, n = P.length / 3, cam = scene.camera;
  const c = o.corners && o.corners.count === n ? o.corners : (o.corners = new Corners(n)); c.view(scene.width, scene.height, cam.zoom, cam.zoomY); c.next = n;
  objectToCamera(scene, o, _m);
  const [a0, a1, a2, a3, b0, b1, b2, b3, c0, c1, c2, c3] = _m, ENV = 127;                                             // 0xbac84
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const x = P[p], y = P[p + 1], z = P[p + 2], nx = N[p], ny = N[p + 1], nz = N[p + 2];
    c.x[i] = a0 * x + a1 * y + a2 * z + a3; c.y[i] = b0 * x + b1 * y + b2 * z + b3; c.z[i] = c0 * x + c1 * y + c2 * z + c3; c.finish(i);
    c.u[i] = (a0 * nx + a1 * ny + a2 * nz) * ENV + 128; c.v[i] = (b0 * nx + b1 * ny + b2 * nz) * ENV + 128;
  }
  return c;
}
/** Which faces are drawn: those that show their front to the camera and are not all on the wrong side of one plane (0x890ff - 0x8938e). */
function visibleFaces(scene, o, number, faces) {
  const m = o.mesh, P = m.positions, F = m.faceNormals || (m.faceNormals = faceNormals(P, m.indices)), I = m.indices, c = o.corners, pos = scene.camera.pos, W = o.world;
  // For LightWave scenes the camera record holds the position with all signs turned round, and this test uses it as it is (0x58556, record +0x78):
  // the original drops and keeps faces as seen from the opposite point.
  const q = scene.kind === 'lwe' ? -1 : 1, dx = q * pos[0] - W[12], dy = q * pos[1] - W[13], dz = q * pos[2] - W[14], f32 = Math.fround;                             // the camera in object space
  const ex = f32(W[0] * dx + W[1] * dy + W[2] * dz), ey = f32(W[4] * dx + W[5] * dy + W[6] * dz), ez = f32(W[8] * dx + W[9] * dy + W[10] * dz);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], p = a * 3; if (!((P[p] - ex) * F[t] + (P[p + 1] - ey) * F[t + 1] + (P[p + 2] - ez) * F[t + 2] < 0)) continue;
    const b = I[t + 1], d = I[t + 2]; if (c.out[a] & c.out[b] & c.out[d]) continue;
    faces.add(number, t / 3, c.z[d] + c.z[b] + c.z[a]);
  }
}

/** Draw one scene into the target buffer.  Only 16 bit (beams) and 32 bit buffers have fillers: into an 8 bit one the original draws nothing (0x2bbdb). */
export function renderScene(ctx, scene, buf, flagBeams) {
  const faces = scene._faces || (scene._faces = new FaceList()); faces.n = 0;
  if (buf.bpp === 8) return;
  scene.objects.forEach((o, i) => { if (!o.visible || !o.mesh) return; transform(scene, o); visibleFaces(scene, o, i, faces); });
  const order = faces.sort();
  if (buf.bpp === 16) { if (flagBeams) beams(buf, scene, faces, order); return; }
  const W = buf.w, dst = buf.data; let surface = null, tables = null;
  for (let k = 0; k < faces.n; k++) {
    const o = scene.objects[faces.obj[order[k]]], t = faces.face[order[k]], m = o.mesh, c = o.corners, L = polygon();
    const a = L[0] = m.indices[t * 3], b = L[1] = m.indices[t * 3 + 1], d = L[2] = m.indices[t * 3 + 2], s = m.surfaces[m.tsurf[t]] || m.surfaces[0];
    if (s !== surface) { surface = s; tables = blendTables(ctx, s.texture || 'echo.png', s.opacity); }
    if (s.mode === 3 && m.uv) for (const i of [a, b, d]) { c.u[i] = m.uv[i * 2] * 255; c.v[i] = m.uv[i * 2 + 1] * 255; }   // shading mode 3: the object's own texture coordinates (0x2a1c9)
    c.next = c.count; const n = clip(c, 3);
    for (let i = 0; i + 2 < n; i++) { cutTriangle(n, i); triTex32(dst, W, tables.tex, tables.keep, c, tri[0], tri[1], tri[2]); }
  }
}

// ------------------------------------------------------------------------------------------------ beams
const SHADOW = 9999;                                          // 0xb9001: how far away from the light the corners are moved
/** Clip, keep 1 pixel (right and bottom 1.4) away from the border, fill with the 16 bit beam filler (0x28847). */
function beamPolygon(buf, c, n, k) {
  n = clip(c, n); const L = polygon(), right = Math.fround(buf.w - 1.4), bottom = Math.fround(buf.h - 1.4), { sx, sy } = c;
  for (let i = 0; i < n; i++) { const p = L[i]; sx[p] = Math.max(1, Math.min(right, sx[p])); sy[p] = Math.max(1, Math.min(bottom, sy[p])); }
  for (let i = 0; i + 2 < n; i++) { cutTriangle(n, i); const [p, q, r] = tri; triDelta16(buf.data, buf.w, k, sx[p], sy[p], sx[q], sy[q], sx[r], sy[r]); }
}
/** `beamson` (0x2b874): every face adds 7, and each of its sides adds 2 over the polygon of the side and its shadow, the two corners moved
 *  9999 times their distance away from the light.  The corners are listed as v0 v1 shadow0 shadow1, so that polygon crosses itself. */
function beams(buf, scene, faces, order) {
  const l = scene.lights[0], light = new Float64Array(3); if (l) scene.toCamera(l.pos, light); const [lx, ly, lz] = Float32Array.from(light);
  for (let k = 0; k < faces.n; k++) {
    const o = scene.objects[faces.obj[order[k]]], t = faces.face[order[k]] * 3, I = o.mesh.indices, c = o.corners, v = [I[t], I[t + 1], I[t + 2]];
    let L = polygon(); L[0] = v[0]; L[1] = v[1]; L[2] = v[2]; c.next = c.count; beamPolygon(buf, c, 3, 7);
    c.next = c.count; const shadow = v.map((i) => { const j = c.next++; c.x[j] = (c.x[i] - lx) * SHADOW + c.x[i]; c.y[j] = (c.y[i] - ly) * SHADOW + c.y[i]; c.z[j] = (c.z[i] - lz) * SHADOW + c.z[i]; c.finish(j); return j; });
    const mark = c.next;
    for (const [p, q] of SIDES) { c.next = mark; L = polygon(); L[0] = v[p]; L[1] = v[q]; L[2] = shadow[p]; L[3] = shadow[q]; beamPolygon(buf, c, 4, 2); }
  }
}
const SIDES = [[0, 1], [0, 2], [1, 2]];

// ------------------------------------------------------------------------------------------------ effect `scene`
// params "file speed offset": scene frame = seconds-since-start * speed + offset; the scene restarts when frame-offset >= duration-0.5
const CENTI = Math.fround(0.01);                             // 0xb6c0b
FX.register('scene', {
  init(params, ev, ctx) {
    const a = params.trim().split(/\s+/); const file = a[0].toLowerCase();
    const scene = ctx.scenes[file] || (ctx.scenes[file] = loadScene(a[0], '', '', ctx));
    return { scene, file, speed: Math.fround(parseFloat(a[1])), offset: Math.fround(parseFloat(a[2])), start: ctx.frame };   // the clock starts at addEvent (0xe3a3), not at the first run
  },
  run(st, ev, ctx) {
    const s = st.scene; const buf = ev.outputs[0] || ev.inputs[0]; if (!buf) return;
    const t = this.skip(st, ev, ctx);
    s.width = buf.w; s.height = buf.h; s.evaluate(Math.fround(t + st.offset));
    if (!ctx.render) return;
    renderScene(ctx, s, buf, ctx.beams && s.flag === 'i');
  },
  skip(st, ev, ctx) {                                        // scene time (0x4fc7); the loop restarts at the first picture past the end
    const t = (ctx.frame - st.start) * (st.speed * CENTI);
    if (t >= st.scene.duration - 0.5) { st.start = ctx.frame; return 0; }
    return Math.fround(t);
  },
});

/** Normals of the faces and corners after the corners moved, with the table 1/sqrt (0x5313e): lengths are off by up to 1 %. */
function quickNormals(m, N, F) {
  const P = m.positions, I = m.indices, f32 = Math.fround; N.fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, r = rsqrt(nx * nx + ny * ny + nz * nz);
    F[t] = nx * r; F[t + 1] = ny * r; F[t + 2] = nz * r;
    for (let k = 0; k < 3; k++) { N[a + k] += F[t + k]; N[b + k] += F[t + k]; N[c + k] += F[t + k]; }
  }
  for (let i = 0; i < N.length; i += 3) { const r = rsqrt(N[i] * N[i] + N[i + 1] * N[i + 1] + N[i + 2] * N[i + 2]); N[i] *= r; N[i + 1] *= r; N[i + 2] *= r; }
}

// ------------------------------------------------------------------------------------------------ displace247 (0x14c00 / 0x14ee4)
// params "scene object e0 e1 e2": every vertex is moved radially from the object's centroid by
//   v' = c + (v - c) * (1 + e0 * sin(|v - c| * e2 + e1 * Frame))        (e0 amplitude, e1 phase speed per centisecond, e2 spatial frequency)
// (the three expressions are evaluated per frame; assignment of e1/e2 to phase/frequency inferred from the stack usage of 0x14ee4), then the normals are rebuilt (0x5313e).
FX.register('displace247', {
  init(params, ev, ctx) {
    const a = params.trim().split(/\s+/); const scene = getScene(ctx, a[0]); if (!scene) throw new Error('Disp247: Scene (' + a[0] + ') not found');
    const obj = scene.getObject(a[1]); if (!obj) throw new Error('Disp247: Object (' + a[1] + ') not found');
    const P = obj.mesh.positions, n = P.length / 3, c = new Float32Array(3), rel = new Float32Array(n * 3), dist = new Float32Array(n);
    for (let i = 0; i < n * 3; i++) c[i % 3] += P[i];                     // the sums are kept in float32
    for (let k = 0; k < 3; k++) c[k] /= n;
    for (let i = 0; i < n * 3; i++) rel[i] = P[i] - c[i % 3];
    for (let i = 0; i < n; i++) { const x = rel[i * 3], y = rel[i * 3 + 1], z = rel[i * 3 + 2]; dist[i] = Math.sqrt(x * x + y * y + z * z); }
    return { obj, c, rel, dist, out: new Float32Array(n * 3), N: new Float32Array(n * 3), F: new Float32Array(obj.mesh.indices.length), e: a.slice(2, 5).map((s) => ctx.expr(s)) };
  },
  run(st, ev) {
    const F = ev.local, f32 = Math.fround, A = f32(st.e[0](F)), speed = f32(st.e[1](F)), freq = f32(st.e[2](F)), ph = f32(speed * F), n = st.dist.length, o = st.out, r = st.rel, d = st.dist, c = st.c;
    for (let i = 0; i < n; i++) { const s = 1 + A * Math.sin(d[i] * freq + ph); o[i * 3] = r[i * 3] * s + c[0]; o[i * 3 + 1] = r[i * 3 + 1] * s + c[1]; o[i * 3 + 2] = r[i * 3 + 2] * s + c[2]; }
    const m = st.obj.mesh; m.positions = o; quickNormals(m, st.N, st.F); m.normals = st.N; m.faceNormals = st.F;
  },
});
