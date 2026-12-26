// node tools/fftest.mjs [refresh=60] [seconds,seconds..] [port=9437]   - the player in headless Firefox (muted), driven over WebDriver BiDi.
// At each time: jump, play 3 s, count refreshes and new pictures, time the drawing, compare with the audio clock; then pause and check
// that a jump to the same picture gives the same canvas as playing did.  refresh = simulated screen (layout.frame_rate).
import { spawn } from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http'; import { fileURLToPath } from 'url';
const hz = +(process.argv[2] ?? 60), port = +(process.argv[4] ?? 9437), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), docs = root + '/docs', name = path.basename(root), page = fs.existsSync(docs + '/demo.html') ? 'demo.html' : 'index.html';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((q, a) => { let f = path.join(docs, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  if (!fs.existsSync(f)) { a.writeHead(404); return a.end(); } a.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(a); });
await new Promise((r) => server.listen(port + 1000, '127.0.0.1', r));
const prof = path.join(os.homedir(), 'snap/firefox/common/fftest-' + name); fs.rmSync(prof, { recursive: true, force: true }); fs.mkdirSync(prof, { recursive: true });
fs.writeFileSync(prof + '/user.js', ['media.volume_scale", "0.0"', 'media.autoplay.default", 0', 'media.autoplay.blocking_policy", 0', 'browser.shell.checkDefaultBrowser", false',
  'datareporting.policy.dataSubmissionEnabled", false', 'layout.frame_rate", ' + hz].map((l) => `user_pref("${l});\n`).join(''));
const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', prof, '--remote-debugging-port=' + port, '--width=1100', '--height=900'], { stdio: 'ignore', detached: true });
const stop = async (c) => { try { process.kill(-ff.pid, 'SIGTERM'); } catch { /* gone */ } await sleep(1500); try { process.kill(-ff.pid, 'SIGKILL'); } catch { /* gone */ } fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); server.close(); process.exit(c); };
let ws; for (let i = 0; i < 100 && !ws; i++) { await sleep(300); try { const s = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((a, b) => { s.onopen = a; s.onerror = b; }); ws = s; } catch { /* not up yet */ } }
if (!ws) { console.log('no firefox'); await stop(1); }
let id = 0, bad = 0; const P = new Map(), errors = [];
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (P.has(m.id)) { P.get(m.id)(m); P.delete(m.id); } else if (m.method === 'log.entryAdded' && m.params.level === 'error') errors.push(m.params.text); };
const send = (method, params = {}) => new Promise((r) => { P.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
try {
  await send('session.new', { capabilities: {} }); await send('session.subscribe', { events: ['log.entryAdded'] });
  const context = (await send('browsingContext.getTree')).result.contexts[0].context;
  const run = async (c) => { const m = await send('script.evaluate', { expression: `(async()=>JSON.stringify(await (${c})))()`, target: { context }, awaitPromise: true, userActivation: true });
    if (m.type === 'error' || m.result.type === 'exception') throw Error(m.message || m.result.exceptionDetails.text); const v = m.result.result.value; return v === undefined ? v : JSON.parse(v); };
  const t0 = Date.now(); await send('browsingContext.navigate', { context, url: `http://127.0.0.1:${port + 1000}/${page}`, wait: 'complete' });
  while (!(await run(`!!window.demo && !document.getElementById('start').hidden`))) { if (Date.now() - t0 > 90000) throw Error('not ready'); await sleep(200); }
  console.log(`refresh ${hz} Hz, load ${os.loadavg()[0].toFixed(1)}, ready after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await run(`document.getElementById('start').click()`); await sleep(2500);
  const end = await run('demo.eng.endTime'), times = process.argv[3] ? process.argv[3].split(',').map(Number) : Array.from({ length: 12 }, (_, i) => (i + 0.5) * end / 12);
  const HASH = `(()=>{const c=document.getElementById('screen'),d=new Uint32Array(c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer);let h=0;for(let i=0;i<d.length;i++)h=Math.imul(h^d[i],16777619)+i|0;return h})()`;
  let R = 0, N = 0, S = 0, slow = 0;
  for (const t of times) {
    const jump = await run(`(()=>{const a=performance.now();demo.eng.seek(${t});return performance.now()-a})()`); slow = Math.max(slow, jump);
    await run(`(()=>{demo.seekTo(${t});if(document.getElementById('play').textContent==='▶')document.getElementById('play').click()})()`); await sleep(1200);
    const r = await run(`(async()=>{const e=demo.eng,o=e.picture;let ms=0,mx=0,n=0,f=0,back=0,er=0,last=e.k,seeks=0;const s0=e.seekPicture;e.seekPicture=function(k){seeks++;return s0.call(this,k)};
      e.picture=function(k){const a=performance.now(),r=o.call(this,k),d=performance.now()-a;ms+=d;mx=Math.max(mx,d);return r};const k0=e.k,a=performance.now();
      while(performance.now()-a<3000){await new Promise(requestAnimationFrame);f++;if(e.k!==last)n++;if(e.k<last)back++;last=e.k;er=Math.max(er,Math.abs(demo.audioError()))}
      const s=(performance.now()-a)/1000,k=e.k-k0;delete e.picture;delete e.seekPicture;return{s,f,n,k,ms:ms/k,mx,back,er,seeks}})()`);
    await run(`document.getElementById('play').click()`); await sleep(100);
    const same = await run(`(()=>{const h=${HASH},k=demo.eng.k;demo.seekTo(k/demo.eng.rate+1e-4);return new Promise(r=>setTimeout(()=>r([h===${HASH},demo.eng.k===k]),${1500}))})()`);
    if (!same[0] || !same[1] || r.back || r.seeks) bad++;
    R += r.f / r.s; N += r.n / r.s; S++;
    console.log(`${t.toFixed(1).padStart(6)} s: ${(r.f / r.s).toFixed(1)} refreshes/s, ${(r.n / r.s).toFixed(1)} new pictures/s of ${(r.k / r.s).toFixed(1)}; ${r.ms.toFixed(1)} ms/picture, worst ${r.mx.toFixed(0)}; off the audio by max ${(r.er * 1000).toFixed(0)} ms; jump ${jump.toFixed(0)} ms, same as playing: ${same[0] && same[1]}${r.back ? ' BACKWARDS ' + r.back : ''}${r.seeks ? ' RESYNC ' + r.seeks : ''}`);
  }
  console.log(`mean ${(R / S).toFixed(1)} refreshes/s, ${(N / S).toFixed(1)} new pictures/s, slowest jump ${slow.toFixed(0)} ms, load ${os.loadavg()[0].toFixed(1)}, page errors ${errors.length} ${errors.slice(0, 3).join(' | ').slice(0, 300)}`);
  if (errors.length) bad++;
} catch (e) { console.log('FAILED', e.message); bad++; }
await stop(bad ? 1 : 0);
