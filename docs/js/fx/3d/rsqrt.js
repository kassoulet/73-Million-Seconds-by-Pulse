// rsqrt.js - fast 1/sqrt(x) from the bits of a float32 and a table of 128 values (0x57d63, 0x531c7, 0x532b7)
export const RSQRT = new Uint8Array(128);
{
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  for (let i = 0; i < 128; i++) { u[0] = 0x3f000000 | (i << 17); const r = new Float32Array([1 / Math.sqrt(f[0])]); u[0] = new Uint32Array(r.buffer)[0]; RSQRT[i] = ((u[0] + 0x2000) >>> 15) & 0xff; }
  RSQRT[0x40] = 0xff;
}
const _f1 = new Float32Array(1), _u1 = new Uint32Array(_f1.buffer);
/** bits: the float32 as an integer */
export function rsqrtApprox(bits) {
  const idx = (bits >>> 17) & 0x7f, e = bits & 0x7f800000;
  _u1[0] = ((((0xbe000000 - e) >>> 1) & 0x7f800000) | (RSQRT[idx] << 15)) >>> 0;
  return _f1[0];
}
/** 1/sqrt(x) as the original gets it for a normal: 0 to 1e-6 gives 1e-6 (0xc882c) */
export function rsqrt(x) { _f1[0] = x; return _f1[0] <= 1e-6 ? Math.fround(1e-6) : rsqrtApprox(_u1[0]); }
