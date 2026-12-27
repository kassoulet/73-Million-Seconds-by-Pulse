// matrix.js - the original's matrix routines.  Matrices are row vectors times matrix (translation in 12..14); every element is stored as a float32
// after every step, products included, and the sums are added in the original's order: that decides single pixels at the edges.
const f32 = Math.fround;

export const mat4 = () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
/** out = a * b, n x n; every partial sum is stored (0x2d4ac for 4 x 4, 0x2d374 for 3 x 3).  out must not be a or b. */
export function multiply(a, b, out, n = 4) {
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { let s = 0; for (let k = 0; k < n; k++) s = f32(b[k * n + c] * a[r * n + k] + s); out[r * n + c] = s; }
  return out;
}
const rad = (deg) => (deg * Math.PI) * (1 / 180), rx = new Float32Array(9), ry = new Float32Array(9), rz = new Float32Array(9), r1 = new Float32Array(9), r2 = new Float32Array(9);
/** rotation Ry(heading) * Rx(pitch) * Rz(bank) of a LightWave object or camera, angles in degrees, then the position (0x268b8, 0x26b08; the three turns: 0x2d6ac, 0x2d5ec, 0x2d76c).  sign -1 or 1. */
export function lightwaveMatrix(d, sign, x, y, z, out) {
  const h = f32(sign * rad(d[3])), p = f32(sign * rad(d[4])), b = f32(sign * rad(d[5]));
  rx[0] = 1; rx[4] = rx[8] = Math.cos(p); rx[7] = Math.sin(p); rx[5] = -Math.sin(p);
  ry[4] = 1; ry[0] = ry[8] = Math.cos(h); ry[2] = Math.sin(h); ry[6] = -Math.sin(h);
  rz[8] = 1; rz[0] = rz[4] = Math.cos(b); rz[3] = Math.sin(b); rz[1] = -Math.sin(b);
  return place(multiply(multiply(ry, rx, r1, 3), rz, r2, 3), x, y, z, out);
}
/** 3 x 3 rotation and position to 4 x 4 (0x2cecc) */
export function place(r, x, y, z, out) {
  for (let i = 0; i < 3; i++) { out[i * 4] = r[i * 3]; out[i * 4 + 1] = r[i * 3 + 1]; out[i * 4 + 2] = r[i * 3 + 2]; out[i * 4 + 3] = 0; }
  out[12] = x; out[13] = y; out[14] = z; out[15] = 1; return out;
}
/** determinant of the rows p q r and columns a b c, in the order of 0x2daec */
const minor = (m, p, q, r, a, b, c) => m[p + a] * m[q + b] * m[r + c] + m[q + a] * m[r + b] * m[p + c] + m[r + a] * m[p + b] * m[q + c]
  - m[r + a] * m[q + b] * m[p + c] - m[q + a] * m[p + b] * m[r + c] - m[p + a] * m[r + b] * m[q + c];
const REST = [[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]];
/** inverse (0x2daec, determinant 0x2d9c8) */
export function invert(m, out) {
  const det = minor(m, 0, 8, 12, 1, 2, 3) * -m[4] + minor(m, 4, 8, 12, 1, 2, 3) * m[0] + minor(m, 0, 4, 12, 1, 2, 3) * m[8] + minor(m, 0, 4, 8, 1, 2, 3) * -m[12];
  const plus = f32(1 / det), minus = -plus;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { const [p, q, s] = REST[c], [a, b, d] = REST[r]; out[r * 4 + c] = minor(m, p * 4, q * 4, s * 4, a, b, d) * ((r + c) & 1 ? minus : plus); }
  return out;
}
/** component c (0..2) of a point times a matrix: the usual order (0x58595, 0x2b50a) */
export const apply = (m, x, y, z, c) => f32(x * m[c] + y * m[4 + c] + z * m[8 + c] + m[12 + c]);
const _pitch = new Float32Array(9), _heading = new Float32Array(9), _eye = mat4(), _turned = mat4(), _r4 = mat4(), AXES = mat4();
AXES[5] = AXES[10] = 0; AXES[6] = 1; AXES[9] = -1;                                       // 3D Studio's z up to the renderer's y down (0x118050)
/** world -> camera for a 3D Studio camera at `eye` looking at `target` (0x26205 - 0x26484; the roll is 0 in all three files and left out) */
export function lookAt(eye, target, out) {
  let x = target[0] - eye[0], y = target[1] - eye[1], z = f32(target[2] - eye[2]); const fx = f32(x), fy = f32(y);
  const k = 1 / Math.sqrt(x * fx + y * fy + z * z); x = fx * k; y = fy * k; z = f32(k * z);
  const nx = f32(x), ny = f32(y), flat = f32(Math.sqrt(x * nx + y * ny)); let sin = 1, cos = 0;
  if (flat !== 0) { sin = f32(nx * (1 / flat)); cos = f32(1 / flat * ny); }
  _pitch[0] = 1; _pitch[4] = _pitch[8] = flat; _pitch[7] = z; _pitch[5] = -z;            // 0x2d658
  _heading[8] = 1; _heading[0] = _heading[4] = cos; _heading[1] = sin; _heading[3] = -sin; // 0x2d864
  place(multiply(_heading, _pitch, r1, 3), 0, 0, 0, _r4);
  _eye[12] = -eye[0]; _eye[13] = -eye[1]; _eye[14] = -eye[2];
  return multiply(multiply(_eye, _r4, _turned), AXES, out);
}
