// anim.js - keyframe interpolation of the original engine (functions 0x26534 for UNLW scenes, 0x242e0/0x25578 for UEXP).
// Both are Kochanek-Bartels (TCB) Hermite splines with LightWave's frame-spacing correction.

/** Tracks of the LightWave scenes, step by step as 0x26534 does it (all in double, which is what the FPU is set to). */
export function lightwaveKeys(keys, t, out) {
  const n = keys.length; if (n === 1) { for (let i = 0; i < 6; i++) out[i] = keys[0].v[i]; return out; }
  let a = 0; while (a < n - 1 && keys[a + 1].frame < t) a++;
  if (a >= n - 1) { for (let i = 0; i < 6; i++) out[i] = keys[n - 1].v[i]; return out; }
  const A = keys[a], B = keys[a + 1], span = B.frame - A.frame, u = span ? (t - A.frame) / span : 0;
  if (B.linear) { for (let i = 0; i < 6; i++) out[i] = u * (B.v[i] - A.v[i]) + A.v[i]; return out; }
  const u2 = u * u, u3 = u * u2, h2 = u2 * 3 - u3 - u3, h4 = u3 - u2, h1 = 1 - h2, h3 = h4 - u2 + u;
  const aP = (1 + A.continuity) * (1 - A.tension) * (1 + A.bias), aN = (1 - A.tension) * (1 - A.continuity) * (1 - A.bias);
  const bP = (1 - B.continuity) * (1 - B.tension) * (1 + B.bias), bN = (1 - B.tension) * (1 + B.continuity) * (1 - B.bias);
  const prev = A.frame !== 0 ? keys[a - 1] : null, next = a + 2 < n ? keys[a + 2] : null;
  const before = prev ? span / (B.frame - prev.frame) : 0, after = next ? span / (next.frame - A.frame) : 0;
  for (let i = 0; i < 6; i++) {
    const p = A.v[i], q = B.v[i], d = q - p;
    const leave = prev ? ((p - prev.v[i]) * aP + aN * d) * before : 0.5 * (aP + aN) * d, arrive = next ? ((next.v[i] - q) * bN + bP * d) * after : (bP + bN) * 0.5 * d;
    out[i] = p * h1 + q * h2 + leave * h3 + arrive * h4;
  }
  return out;
}

const f32 = Math.fround;
/** Track of a 3D Studio scene.  The original puts a copy of the first key in front and two of the last one behind, at frames 65534 and 65535, and then gives every key
 *  between them its tangents, stored as float32 (0x25578): so a track does not stop at its last key but drifts on a little. */
export class SplineTrack {
  constructor(keys) {
    const last = keys[keys.length - 1], all = [keys[0], ...keys, { v: last.v, frame: 65534 }, { v: last.v, frame: 65535 }];
    this.keys = all.slice(1, -1).map((K, i) => {
      const P = all[i], N = all[i + 2], loose = f32(1 - (K.tension || 0)), c = K.continuity || 0, b = K.bias || 0, k = 1 / (N.frame - P.frame);
      const in0 = f32(f32((1 - c) * loose) * f32(1 + b)), in1 = f32((c + 1) * loose * f32(1 - b)), out0 = f32((c + 1) * loose * f32(1 + b)), out1 = f32(f32((1 - c) * loose) * f32(1 - b));
      const inK = f32((K.frame - P.frame) * k), outK = f32(k * (N.frame - K.frame)), into = [], out = [];
      for (let a = 0; a < 3; a++) { const d = K.v[a] - P.v[a], e = N.v[a] - K.v[a]; into.push(f32((d * in0 + e * in1) * inK)); out.push(f32((d * out0 + e * out1) * outK)); }
      return { frame: K.frame, v: K.v, into, out };
    });
  }
  /** position at frame t; `camera`: the camera's copy of the code rounds the powers (0x25f01), that of objects and lights does not (0x259a9) */
  at(t, out, camera) {
    const K = this.keys; let a = 0; while (a < K.length - 2 && K[a + 1].frame < t) a++;
    const A = K[a], B = K[a + 1], u = (t - A.frame) / (B.frame - A.frame); let w1, w2, w3, w4;
    if (camera) { const s = f32(u), cube = u * s * s, c2 = f32(u * s), c3 = f32(cube); w2 = c3 * -2 + c2 * 3; w1 = 2 * cube - c2 * 3 + 1; w3 = c3 - c2 * 2 + s; w4 = c3 - c2; }
    else { const c2 = u * u, c3 = c2 * u, three = f32(c2 * 3); w2 = c3 * -2 + three; w1 = 2 * c3 - three + 1; w3 = u + (c3 - c2 * 2); w4 = c3 - c2; }
    for (let i = 0; i < 3; i++) {
      out[i] = w2 * B.v[i] + w1 * A.v[i] + w3 * A.out[i] + w4 * B.into[i];
      if (i === 0) { w1 = f32(w1); w2 = f32(w2); w3 = f32(w3); w4 = f32(w4); }           // x is summed before the weights are stored
    }
    return out;
  }
}
