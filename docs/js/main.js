// main.js - browser player for the JS port of "73 million seconds".
import { Engine, PICTURE_RATE, pictureAt } from './engine.js';
import { xmTimeline, timeOf } from './xmtime.js';
import { loadAssets } from './assets.js';
import { ChiptuneJsPlayer } from '../vendor/chiptune3/chiptune3.js';
import './fx/index.js';

// Chapters = (order,row) where a new part starts in script.unr
const CHAPTERS = [
  [0, 0, 'Glass sculpture'], [3, 5, 'Radial blur & logo'], [5, 0, 'Nebar fly-through'], [7, 0, 'P_U particles'],
  [11, 50, 'Parasite'], [12, 60, 'Smoke & flares'], [15, 16, 'Marching cubes'], [17, 12, 'Echo atoms'],
  [19, 0, 'Echo tunnels'], [23, 0, 'Echo, matrix & blobs'], [26, 0, 'Displaced sculpture'], [29, 0, 'Medusa'],
  [30, 0, 'Credits'], [32, 0, 'Cubes & sprites'],
];

const $ = (id) => document.getElementById(id);
const fmt = (s) => { s = Math.max(0, s | 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

const canvas = $('screen'), g = canvas.getContext('2d', { alpha: false });
const img = g.createImageData(320, 200), px32 = new Uint32Array(img.data.buffer);
const stage = $('stage');

let eng = null, tl = null, xmData = null, chapters = [], player = null, ctxA = null;
let playing = false, started = false, tBase = 0, tWall = 0, lastPos = null, silent = true, muted = false;
let showHud = false;

const now = () => performance.now() / 1000;
const curT = () => (playing ? tBase + (now() - tWall) : tBase);
function setT(t) { tBase = t; tWall = now(); }

function present(scr) {
  const d = scr.data;
  for (let i = 0; i < 64000; i++) { const v = d[i]; px32[i] = 0xff000000 | ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255); }
  g.putImageData(img, 0, 0);
}

function status(msg) { $('status').textContent = msg; }

async function boot() {
  status('loading assets…');
  const assets = await loadAssets('assets/', (p) => { $('bar').style.width = (p * 100 | 0) + '%'; });
  xmData = await (await fetch('assets/tour2.xm')).arrayBuffer();
  tl = xmTimeline(xmData);
  eng = new Engine(assets, assets.text('script.unr'), tl);
  chapters = CHAPTERS.map(([o, r, n]) => ({ t: timeOf(tl, o, r), name: n }));
  const seek = $('seek'); seek.max = String(Math.ceil(eng.endTime * 10));
  const marks = $('marks'); marks.innerHTML = '';
  chapters.forEach((c, i) => { const m = document.createElement('i'); m.style.left = (c.t / eng.endTime * 100) + '%'; m.title = c.name; marks.appendChild(m); });
  eng.seek(0); present(eng.bufs.SCREEN);
  // warm pass: run the first 2 s of every chapter once (script expression compile, material shaders, scene parsing happen on first use, which would hitch the live playback), then back to 0; play() seeks to 0 anyway
  { const T = performance.now(); for (let k = 0; k < chapters.length; k++) { status('preparing ' + (k + 1) + '/' + chapters.length + '…'); await new Promise((r) => setTimeout(r)); try { eng.seek(Math.min(chapters[k].t + 2, eng.endTime - 0.05)); } catch (e) { console.warn('warm', k, e); } }
    eng.seek(0); present(eng.bufs.SCREEN); window.warmMs = performance.now() - T; }
  $('loading').hidden = true; $('start').hidden = false; status('ready');
}

async function startAudio() {
  silent = true;
  try {
    player = new ChiptuneJsPlayer({ repeatCount: 0 });
    ctxA = player.context;
    await new Promise((res, rej) => { player.onInitialized(res); setTimeout(() => rej(new Error('audio init timeout')), 8000); });
    player.onProgress((m) => { lastPos = { pos: m.pos, at: now() }; });
    player.onEnded(() => { if (curT() > eng.endTime - 3) end(); });
    player.play(xmData.slice(0));
    silent = false;
  } catch (e) { console.warn('audio unavailable, running silent:', e); silent = true; }
}

function end() { playing = false; setT(0); eng.seek(0); present(eng.bufs.SCREEN); ui(); status('end — press play to watch again'); if (player && !silent) { player.setPos(0); player.pause(); } }

async function play() {
  if (!started) { started = true; $('start').hidden = true; await startAudio(); setT(0); eng.seek(0); }
  else if (!silent) player.unpause();
  setT(curT()); playing = true; ui();
}
function pause() { setT(curT()); playing = false; lastPos = null; if (!silent) player.pause(); ui(); }
function toggle() { playing ? pause() : play(); }
function seekTo(t) {
  t = Math.min(Math.max(0, t), eng.endTime - 0.05);
  const was = playing; setT(t);
  if (started && !silent) { player.setPos(t); lastPos = null; }
  $('busy').hidden = false;
  setTimeout(() => { eng.seek(t); present(eng.bufs.SCREEN); $('busy').hidden = true; if (!was && started) { /* stay paused */ } }, 0);
}
function chapterIndex(t) { let k = 0; chapters.forEach((c, i) => { if (t >= c.t - 0.001) k = i; }); return k; }
function step(dir) {
  const t = curT(), k = chapterIndex(t);
  if (dir < 0) seekTo(t - chapters[k].t > 2 ? chapters[k].t : chapters[Math.max(0, k - 1)].t);
  else seekTo(chapters[Math.min(chapters.length - 1, k + 1)].t);
}

function ui() {
  $('play').textContent = playing ? '⏸' : '▶'; $('play').title = playing ? 'Pause (space)' : 'Play (space)';
  stage.classList.toggle('paused', started && !playing);
}

let lastHud = 0;
// reading outputLatency can freeze the page for good in Firefox, so it is not read there; the picture is then early by that (unmeasured) delay
const FIREFOX = /firefox/i.test(navigator.userAgent);
const latency = () => (ctxA ? (!FIREFOX && ctxA.outputLatency || 0) + (ctxA.baseLatency || 0) : 0);
/** Demo time of this refresh.  The computer's clock drives it (Firefox's audio clock moves in steps) and is pulled to the position
 *  the music player reports, running at most 10% faster or slower: the time never goes back.  Off by more than 0.12 s: taken over. */
function clock() {
  const w = now(), t = curT(), dt = Math.min(w - tick, 0.1); tick = w;
  if (silent || !playing || !lastPos || w - lastPos.at > 0.5) return t;   // no news (just resumed, or no sound)
  const err = lastPos.pos + w - lastPos.at - latency() - t;
  audioErr = err; setT(Math.abs(err) > 0.12 ? t + err : t + Math.max(-0.1 * dt, Math.min(0.1 * dt, err * dt * 6)));
  return tBase;
}
let tick = 0, audioErr = 0;
function frame() {
  requestAnimationFrame(frame);
  if (!eng || !started) return;
  const t = clock();
  if (t >= eng.endTime) { end(); return; }
  if (playing) { // the picture depends on the demo time only: a fast screen shows some twice, a slow one skips some
    let p = pictureAt(t); const next = eng.k + 1, x = t * PICTURE_RATE;
    if (x > next - 0.3 && x < next + 1.3) p = next;   // when refresh and picture change fall together, small timing errors must not show one twice and skip one
    if (p < eng.k && p > eng.k - 35) p = eng.k;
    if (p !== eng.k) { eng.picture(Math.min(p, eng.lastPicture)); present(eng.bufs.SCREEN); }
  }
  const k = chapterIndex(t);
  $('time').textContent = fmt(t) + ' / ' + fmt(eng.endTime);
  $('chap').textContent = (k + 1) + '/' + chapters.length + ' · ' + chapters[k].name;
  const sk = $('seek'); if (document.activeElement !== sk) sk.value = String(Math.round(t * 10));
  if (showHud && now() - lastHud > 0.25) {
    lastHud = now();
    $('hud').textContent = 'order ' + orderRow(t) + '\n' + eng.events.map((e) => `L${e.layer} ${e.type} ${e.name}${e.missing ? ' (not ported)' : ''}`).join('\n');
  }
}
function orderRow(t) { let o = 0; while (o + 1 < tl.songLen && tl.times[o + 1][0] <= t) o++; let r = 0; const a = tl.times[o]; while (r + 1 < a.length && a[r + 1] <= t) r++; return o + ':' + String(r).padStart(2, '0'); }

function fullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else (stage.requestFullscreen || stage.webkitRequestFullscreen).call(stage);
}

$('start').addEventListener('click', play);
$('play').addEventListener('click', toggle);
$('prev').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('fs').addEventListener('click', fullscreen);
canvas.addEventListener('click', () => (started ? toggle() : play()));
canvas.addEventListener('dblclick', fullscreen);
$('seek').addEventListener('change', (e) => seekTo(+e.target.value / 10));
$('vol').addEventListener('input', (e) => { if (player) player.setVol(+e.target.value); });
// CRT: one dark band per source row, period = integer device px (k per row), canvas snapped to k*SRC_ROWS device px.
const SRC_ROWS = 200, scanEl = $('scan'), scanLines = stage.querySelector('.scanlines');
let crtOn = false; try { crtOn = localStorage.getItem('crt') === '1'; } catch (e) { /* storage blocked */ }
function crtLayout() {
  const dpr = window.devicePixelRatio || 1;
  const aw = Math.floor(stage.offsetWidth * dpr), ah = Math.floor(Math.min(stage.offsetHeight, innerHeight) * dpr);
  const k = Math.floor(Math.min(ah / SRC_ROWS, aw / (SRC_ROWS * 1.6)));
  const ok = k >= 2;
  scanEl.disabled = !ok; scanEl.parentElement.classList.toggle('off', !ok);
  scanEl.parentElement.title = ok ? 'CRT scanlines (C)' : 'CRT needs at least 2 screen pixels per source row: window too small';
  scanEl.checked = crtOn && ok;
  const on = crtOn && ok;
  stage.classList.toggle('crt', on);
  const box = [canvas.style, scanLines.style];
  if (!on) { for (const st of box) st.cssText = ''; return; }
  const h = k * SRC_ROWS, w = k * SRC_ROWS * 8 / 5, r = stage.getBoundingClientRect(), sx = r.left * dpr, sy = r.top * dpr;
  // origin on a whole device pixel (stage itself may sit on a fractional one)
  const l = Math.round(sx + (aw - w) / 2) - sx, t = Math.round(sy + (ah - h) / 2) - sy;
  for (const st of box) { st.left = l / dpr + 'px'; st.top = t / dpr + 'px'; }
  canvas.style.width = w / dpr + 'px'; canvas.style.height = h / dpr + 'px';
  // overlay laid out in device px (integer tile k) then scaled back, so a fractional dpr cannot round the period
  Object.assign(scanLines.style, { width: w + 'px', height: h + 'px', transformOrigin: '0 0', transform: `scale(${1 / dpr})` });
  scanLines.style.setProperty('--crt-p', k + 'px');
}
function setCrt(v) { crtOn = v; try { localStorage.setItem('crt', v ? '1' : '0'); } catch (e) { /* ignore */ } crtLayout(); }
scanEl.addEventListener('change', () => setCrt(scanEl.checked));
addEventListener('resize', crtLayout);
addEventListener('scroll', () => { if (crtOn) crtLayout(); }, { passive: true });
document.addEventListener('fullscreenchange', crtLayout);
new ResizeObserver(crtLayout).observe(stage);
(function watchDpr() { const m = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); m.addEventListener('change', () => { crtLayout(); watchDpr(); }, { once: true }); })();
crtLayout();
$('hudb').addEventListener('change', (e) => { showHud = e.target.checked; $('hud').hidden = !showHud; });
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (!eng) return;
  if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  else if (e.key === 'f' || e.key === 'F') fullscreen();
  else if ((e.key === 'c' || e.key === 'C') && !scanEl.disabled) setCrt(!crtOn);
  else if (e.key === 'l') seekTo(curT() + 5);
  else if (e.key === 'j') seekTo(curT() - 5);
});
document.querySelectorAll('[data-chapter]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); const i = +a.dataset.chapter; if (!started) play().then(() => seekTo(chapters[i].t)); else seekTo(chapters[i].t); stage.scrollIntoView({ behavior: 'smooth', block: 'center' }); }));

boot().then(() => { requestAnimationFrame(frame); window.demo = { eng, seekTo, chapters, time: curT, audioError: () => audioErr, get tl() { return tl; } }; }).catch((e) => { console.error(e); status('error: ' + e.message); });
