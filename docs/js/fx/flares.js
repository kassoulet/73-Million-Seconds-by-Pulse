// flares.js - `setupflares` and `flareparticles` (original: flares.c / the code at 0x1a808..0x1b2c7 and the sprite
// blitter at 0x5976c of 73MS.EXE).  Additive, table-shaded, texture-mapped sprites into an 8-bit buffer.
//
// What the original does (see docs/notes/flares-*.html):
//  * flareparticles keeps N particles per light.  They are born on the light's (animated) world position with a random
//    velocity, live fadeIn+fadeOut centiseconds and are projected with the scene camera every frame.
//  * each particle is a screen aligned square (size grows 0..200..300 world units, divided by depth) drawn by a self
//    modifying 16.16 fixed-point texture mapper: dst = min(255, dst + table[intensity][texel]).
//  * the light positions and the camera come from smoke.exp (UEXP file, TCB spline tracks) - they are those the
//    `scene` effect has just worked out (scene3d.js); the light is worked out again for the pictures that are not drawn.
import { rand } from '../rand.js';
import { FX, compileExpr } from '../core.js';
import { getScene } from './scene3d.js';

const f32 = Math.fround;

// ------------------------------------------------------------------ textures / shading table (matmgr + 0x40..0xf0)
const texCache = new WeakMap();
export function flareTexture(ctx, lightName) {
  // texture "f2" = flare2.unr, "f1" = flare1.unr; the light name up to the first '.' selects it, default = last registered (f1)
  const key = lightName.split('.')[0].toLowerCase() === 'f2' ? 'flare2.idx' : 'flare1.idx';
  let t = texCache.get(ctx.assets);
  if (!t) texCache.set(ctx.assets, t = {});
  if (!t[key]) {
    const idx = ctx.assets.bin(key), size = Math.sqrt(idx.length), tex = new Uint8Array(65536); // the bytes of the file are palette indices, kept with a stride of 256
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) tex[y * 256 + x] = idx[y * size + x];
    t[key] = { data: tex, w: size, h: size };
  }
  return t[key];
}
let TABLE = null; // table[a*256 + j] = (j*a) >> 8 : texel scaled by intensity a (original at [0xdc28c], built at startup)
function shadeTable() {
  if (TABLE) return TABLE;
  TABLE = new Uint8Array(65536);
  for (let a = 0; a < 256; a++) for (let j = 0; j < 256; j++) TABLE[a * 256 + j] = (j * a) >> 8;
  return TABLE;
}

// ------------------------------------------------------------------ the sprite blitter (0x5976c)
const M = 65536;
/** float -> 16.16 fixed the way the original does it: fadd 1.5*2^36, fstp qword, read the low dword (round to nearest even). */
function fix(x) {
  const v = x * M; let r = Math.floor(v + 0.5);
  if (r - v === 0.5 && (r & 1)) r--;
  return r | 0;
}
/**
 * Draws a screen aligned wpx x hpx sprite centred on (X, Y) into the 8 bit buffer, additive with saturation.
 * (X,Y,wpx,hpx) = the 4 FPU stack arguments, texW/texH = floats read from the texture record, tbl = shading row.
 */
export function drawSprite(dst, sw, sh, tex, texW, texH, tblBase, wpx, hpx, X, Y) {
  const x0 = X - wpx * 0.5, x1 = X + wpx * 0.5, y0 = Y - hpx * 0.5, y1 = Y + hpx * 0.5;
  const du = texW / wpx, dv = texH / hpx;
  const x0f = fix(x0), y0f = fix(y0), x1f = fix(x1), y1f = fix(y1);
  let xs = (x0f + 0xffff) >> 16; if (xs < 0) xs = 0;            // ceil, clamp left/top to the screen
  let ys = (y0f + 0xffff) >> 16; if (ys < 0) ys = 0;
  if (xs >= sw || ys >= sh) return;
  let xe = (x1f + 0xffff) >> 16; if (xe < 0) return;
  let ye = (y1f + 0xffff) >> 16; if (ye < 0) return;
  if (xe > sw) xe = sw; if (ye > sh) ye = sh;
  const cnt = xe - xs, rows = ye - ys;
  if (cnt <= 0 || rows <= 0) return;
  const skip = sw - cnt;
  const u0 = fix((xs - x0) * du), v0 = fix((ys - y0) * dv), duF = fix(du), dvF = fix(dv);
  // u and v step separately (add/adc on 16 bit fraction + 8 bit integer), so the texture column of each x is worked out once
  let a = u0; for (let x = 0; x < cnt; x++) { COL[x] = (a >> 16) & 255; a = (a + duF) | 0; }
  for (let y = 0, v = v0, p = ys * sw + xs; y < rows; y++, p += skip, v = (v + dvF) | 0) {
    const tr = (v >> 8) & 0xff00;
    for (let x = 0; x < cnt; x++, p++) {
      const s = dst[p] + TABLE[tblBase + tex[tr | COL[x]]];   // mov al,[ecx+tex] ; add bl,[eax+table]
      dst[p] = s > 255 ? 255 : s;                             // sbb dl,dl ; or bl,dl  (saturate)
    }
  }
}
const COL = new Uint8Array(1024);

// ------------------------------------------------------------------ setupflares
// params "scena <expr>": the expression (of Frame) is stored in the scene record at +0x28, which the 3D renderer reads as
// the size factor of the light flares of the scene itself (0x10d928).  We expose it as ctx.flareScale[sceneName].
FX.register('setupflares', {
  init(params, ev, ctx) {
    const m = /^\s*(\S+)\s+(.+?)\s*$/.exec(params);
    if (!m) throw new Error('SetupFlares: Params error');
    return { scene: m[1], expr: compileExpr(m[2]), value: 0 };
  },
  run(st, ev, ctx) {
    st.value = st.expr(ev.local);
    (ctx.flareScale || (ctx.flareScale = {}))[st.scene] = st.value;
  },
});

// ------------------------------------------------------------------ flareparticles
// params: scene camIndex light count  lifeIn lifeOut speed rndLife  s0 s1 s2  i0 i1 i2   (format "%s %d %s %d %f x10")
//   p20=30  fade-in time (cs), p24=370 fade-out time, p28=0.6 velocity range, p2c=0 life randomness,
//   size: p30=0 -> p34=200 (fade in) -> p38=300 (fade out) ; intensity: p3c=0 -> p40=0.2 -> p44=0.01
FX.register('flareparticles', {
  init(params, ev, ctx) {
    const a = params.trim().split(/\s+/);
    if (a.length !== 14) throw new Error('FlareParticles: Params error');
    const P = a.slice(4).map(Number);
    const s = {
      sceneName: a[0], cam: +a[1], lightName: a[2], n: +a[3],
      p20: f32(P[0]), p24: f32(P[1]), p28: f32(P[2]), p2c: f32(P[3]), p30: f32(P[4]), p34: f32(P[5]), p38: f32(P[6]), p3c: f32(P[7]),
      p40: f32(P[8]), p44: f32(P[9]),
      sc: getScene(ctx, a[0]), started: false, t0: 0, acc: 0, part: null, pos: new Float32Array(3),
    };
    if (!s.sc) throw new Error('FlareParticles: Scene (' + a[0] + ') not found');
    const L = s.sc.lights.find((l) => l.name.toLowerCase() === a[2].toLowerCase());
    if (!L) throw new Error('FlareParticles: Light (' + a[2] + ') not found');
    s.light = L; s.tex = flareTexture(ctx, L.name); shadeTable();
    s.part = new Float32Array(s.n * 9); // x y z vx vy vz age life1 life2  (36 bytes per particle in the original)
    return s;
  },
  skip(s, ev, ctx) { this.move(s, ev); },   // the motion depends on every picture since the event began, and later effects on the random numbers drawn here
  /** the motion, without drawing; returns the time step */
  move(s, ev) {
    const part = s.part, n = s.n, [lx, ly, lz] = s.light.track.at(s.sc.now, s.pos, false);
    if (!s.started) { // first run: spawn all particles at the light with random velocities and random ages
      s.started = true; s.t0 = ev.local; s.acc = 0;
      for (let i = 0, b = 0; i < n; i++, b += 9) {
        part[b] = lx; part[b + 1] = ly; part[b + 2] = lz;
        part[b + 3] = (rand() / 32767 * 2 - 1) * s.p28;
        part[b + 4] = (rand() / 32767 * 2 - 1) * s.p28;
        part[b + 5] = (rand() / 32767 * 2 - 1) * s.p28;
        part[b + 7] = s.p20; part[b + 8] = s.p24;
        part[b + 6] = rand() / 32767 * (s.p20 + s.p24);
      }
    }
    const dt = f32(ev.local - s.t0 - s.acc);
    if (dt > 0.001) {
      for (let i = 0, b = 0; i < n; i++, b += 9) {
        part[b + 6] += dt;
        if (part[b + 7] + part[b + 8] < part[b + 6]) {       // dead -> respawn at the light
          part[b] = lx; part[b + 1] = ly; part[b + 2] = lz;
          part[b + 3] = (rand() / 32767 * 2 - 1) * s.p28;
          part[b + 4] = (rand() / 32767 * 2 - 1) * s.p28;
          part[b + 5] = (rand() / 32767 * 2 - 1) * s.p28;
          part[b + 7] = (rand() / 32767 * s.p2c + 1) * s.p20;
          part[b + 8] = (rand() / 32767 * s.p2c + 1) * s.p24;
          part[b + 6] = 0;
        } else {
          part[b] += part[b + 3] * dt; part[b + 1] += part[b + 4] * dt; part[b + 2] += part[b + 5] * dt;
        }
      }
    }
    s.acc += dt; return dt;
  },
  run(s, ev, ctx) {
    const out = ev.outputs[0] || ev.inputs[0];
    const sw = out.w, sh = out.h, dst = out.data, part = s.part, n = s.n, tex = s.tex.data;
    const { zoom: fx, zoomY: fy, view: m } = s.sc.camera;                                // 386.274, 321.895
    const cx = f32(sw * 0.5), cy = f32(sh * 0.5), NEAR = 0.5;
    if (!(this.move(s, ev) > 0.001)) return;

    for (let i = 0, b = 0; i < n; i++, b += 9) {
      const age = part[b + 6], l1 = part[b + 7], l2 = part[b + 8];
      let size, inten;
      if (age > l1) { const t = f32((age - l1) / l2); size = f32((s.p38 - s.p34) * t + s.p34); inten = f32((s.p44 - s.p40) * t + s.p40); }
      else { const t = f32(age / l1); size = f32((s.p34 - s.p30) * t + s.p30); inten = f32((s.p40 - s.p3c) * t + s.p3c); }
      let idx = Math.trunc(inten * 255); if (idx > 255) idx = 255;
      // world -> view
      const px = part[b], py = part[b + 1], pz = part[b + 2];
      const vx = f32(m[4] * py + m[0] * px + m[8] * pz + m[12]);
      const vy = f32(m[5] * py + m[1] * px + m[9] * pz + m[13]);
      const vz = f32(m[6] * py + m[2] * px + m[10] * pz + m[14]);
      if (!(vz > NEAR)) continue;                          // 0x588d8: outcode bit 0x10 = behind the near plane
      const A = f32(vx * fx), B = f32(vy * fy), rz = 1 / vz;
      const sx = f32(A * rz + cx), sy = f32(B * rz + cy);
      const wpx = f32(fx * size / vz), hpx = f32(fy * size / vz);
      if (wpx >= 320) continue;                            // cmp [-0x3c], 320.0 ; jge
      if (ctx.flareTrace) ctx.flareTrace(part, b, vz, wpx, hpx, sx, sy, idx); // test hook (compared with the emulator)
      drawSprite(dst, sw, sh, tex, s.tex.w, s.tex.h, idx << 8, wpx, hpx, sx, sy);
    }
  },
  free() {},
});
