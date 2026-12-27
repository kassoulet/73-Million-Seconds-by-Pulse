// node tools/cmp-scene.mjs DUMP..   - the port's 3D scenes against the original's memory (re/scene_dump.py OUT K..; DUMP = OUT), stage by stage:
// camera, corners in camera space, normals, texture coordinates, then the target buffer right after each scene call (drawn over the original's own background).
import fs from 'fs'; import { loadEngine } from './node-engine.mjs'; import { FX } from '../docs/js/core.js';
const eng = loadEngine(), scene = FX.get('scene'), draw = scene.run, max = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m.toExponential(1); };
for (const dump of process.argv.slice(2)) for (const { k, scenes } of JSON.parse(fs.readFileSync(dump + '.json'))) {
  eng.seekPicture(k - 1); let call = 0;
  scene.run = function (st, ev, ctx) {
    const n = call++, o = scenes[n], out = ev.outputs[0], wide = out.bpp === 32; if (!o || !fs.existsSync(`${dump}.${k}.${n}.pre`)) return draw.call(this, st, ev, ctx);
    const read = (e) => { const b = fs.readFileSync(`${dump}.${k}.${n}.${e}`), T = out.data.constructor; return new T(new Uint8Array(b).buffer); }, mine = out.data.slice();
    out.data.set(read('pre')); draw.call(this, st, ev, ctx);
    const S = st.scene, R = S.camera.view, C = o.cam, m = C.slice(38, 54); let line = `picture ${k} ${st.file} ${out.bpp} bit: camera ${max(R, m)}`;
    o.objs.forEach((ob, j) => {
      const O = S.objects[j], M = O && O.mesh, c = O && O.corners; if (!ob.faces.length || !c || M.indices.length !== ob.faces.length * 3) return;
      let xyz = 0, nor = 0, other = 0, same = 0, all = 0; ob.faces.forEach((f, t) => { for (let q = 0; q < 3; q++) { const v = ob.verts[f[4 + q]], w = M.indices[t * 3 + q]; if (v[10] === 0) continue; all++; if (v[6] === c.x[w] && v[7] === c.y[w] && v[10] === c.z[w]) same++; const e = Math.max(Math.abs(v[6] - c.x[w]), Math.abs(v[7] - c.y[w]), Math.abs(v[10] - c.z[w])); if (e > 1e-2) other++; else xyz = Math.max(xyz, e); nor = Math.max(nor, Math.abs(v[3] - M.normals[w * 3]), Math.abs(v[4] - M.normals[w * 3 + 1]), Math.abs(v[5] - M.normals[w * 3 + 2])); } });
      line += `; ${O.name}: ${ob.faces.length} faces, corners ${xyz.toExponential(1)} (${same} of ${all} bit-equal, ${other} not transformed there), normals ${nor.toExponential(1)}`;
    });
    const want = read('buf'), mask = wide ? 0xffffff : 0xffff; let differ = 0, changed = 0, big = 0; const pre = read('pre');
    for (let i = 0; i < want.length; i++) { const a = out.data[i] & mask, b = want[i] & mask; if (b !== (pre[i] & mask)) changed++; if (a !== b) { differ++; if (wide) for (let s = 0; s < 24; s += 8) big = Math.max(big, Math.abs((a >> s & 255) - (b >> s & 255))); else big = Math.max(big, Math.abs((a - b) << 16 >> 16)); } }
    console.log(line + `; buffer: ${changed} pixels drawn, ${differ} differ, largest difference ${big}`);
    out.data.set(mine); draw.call(this, st, ev, ctx);
  };
  eng.picture(k); scene.run = draw;
}
