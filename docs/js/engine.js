// engine.js - script interpreter + event scheduler (port of the demo's "unr" engine).
import { restartRand } from './rand.js';
import { Buf, FX, compileExpr } from './core.js';
import { timeOf } from './xmtime.js';

// The original draws in a free loop: no wait for the retrace, no frame limiter (main loop 0x364, present 0x749d).  Its only video
// mode is 320x200 (VBE), scanned like mode 13h: 800 x 449 dots at 25.175 MHz.  Picture k of the port is the one the original draws
// when its loop runs once per refresh, at k / PICTURE_RATE seconds; what a picture looks like depends on k only.
export const PICTURE_RATE = 25175000 / (800 * 449);       // 70.086 Hz
export const pictureAt = (t) => Math.floor(t * PICTURE_RATE + 1e-6);
// Effects that only prepare a mesh, which the scene event (it runs before them) shows in the next picture: run for the picture before a
// drawn one too, even if that picture itself is not drawn.
const MESH = new Set(['displace247', 'displacenorm', 'bomb', 'volume3d', 'clearvolume', 'copyvolume', 'addvolume', 'subvolume', 'mulvolume', 'fadevolume', 'morphvolume', 'plasma1volume', 'metaballs', 'marchingcubes']);

export const Hooks = { loadScene: null, loadAnim: null }; // set by 3D / anim modules

/** Parse script.unr. Lines may start with "<order> <row>" (new time) or continue the previous time. */
export function parseScript(text) {
  const cmds = []; let order = 0, row = 0;
  for (let raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line[0] === ';') continue;
    if (line[0] === '@') break;
    const m = /^(\d+)\s+(\d+)\s+(\S.*)$/.exec(line);
    if (m) { order = +m[1]; row = +m[2]; line = m[3]; }
    const sp = line.search(/\s/);
    const cmd = (sp < 0 ? line : line.slice(0, sp)).toLowerCase();
    const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
    cmds.push({ order, row, cmd, rest, line });
  }
  return cmds;
}

function groups(s) { // "{a b} {c} {}" -> ["a b","c",""]
  const out = []; const re = /\{([^}]*)\}/g; let m;
  while ((m = re.exec(s))) out.push(m[1].trim());
  return out;
}

export class Engine {
  /** assets: { text(name), image(name)->{w,h,rgb:Uint32Array}, idx(name)->{w,h,data,pal}, bin(name)->Uint8Array } */
  constructor(assets, scriptText, timeline) {
    this.assets = assets; this.cmds = parseScript(scriptText); this.tl = timeline;
    this.cmdTimes = this.cmds.map((c) => timeOf(timeline, c.order, c.row));
    const endCmd = this.cmds.findIndex((c) => c.cmd === 'theend');
    this.endTime = endCmd >= 0 ? this.cmdTimes[endCmd] : timeline.duration;
    this.lastPicture = pictureAt(this.endTime - 1e-3); this.gaps = this._gaps();
    this.carry = assets.bin('carry.bin') || new Uint8Array(4 * (this.lastPicture + 1));
    this.reset();
  }
  /** [from, to] in pictures: stretches where no event draws a new SCREEN (all deleted, or only a fade of SCREEN onto itself left). */
  _gaps() {
    const live = new Map(), out = []; let open = -1;
    this.cmds.forEach((c, i) => {
      const a = c.rest.split(/\s+/), k = Math.ceil(this.cmdTimes[i] * PICTURE_RATE - 1e-6);
      if (c.cmd === 'addevent') live.set(a[0] + a[2] + i, a[0] + ' ' + a[2].toLowerCase());
      else if (c.cmd === 'deleteevent') { for (const [key, n] of live) if (n === a[0] + ' ' + a[1].toLowerCase()) { live.delete(key); break; } }
      if (i + 1 < this.cmds.length && this.cmdTimes[i + 1] === this.cmdTimes[i]) return;   // the group is not complete yet
      if (live.size <= 1) { if (open < 0) open = k; } else if (open >= 0) { out.push([open, k - 1]); open = -1; }
    });
    return out;
  }
  reset() {
    for (const n in FX.registry) if (FX.registry[n].reset) FX.registry[n].reset();   // state the original keeps in globals
    restartRand();
    this.rate = PICTURE_RATE; this.k = -1;                                                                      // last picture done
    this.bufs = Object.create(null); this.events = []; this.next = 0; this.seq = 0;
    this.scenes = Object.create(null); this.anims = Object.create(null);
    this.ctx = {
      engine: this, assets: this.assets, bufs: this.bufs, scenes: this.scenes, anims: this.anims,
      time: 0, frame: 0, control: 0, lwotr: 255, lwoshading: 4, beams: false, render: true,
      expr: compileExpr, buf: (n) => this.buf(n),
    };
  }
  buf(name) { return this.bufs[name.toUpperCase()]; }

  /** Execute all script commands due at time t (seconds). */
  _exec(t) {
    while (this.next < this.cmds.length && this.cmdTimes[this.next] <= t + 1e-9) {
      const i = this.next++; this._run(this.cmds[i], i);
    }
  }
  /** picture at which the event added by command i is deleted */
  _endOf(i, layer, name) {
    for (let j = i + 1; j < this.cmds.length; j++) if (this.cmds[j].cmd === 'deleteevent') {
      const a = this.cmds[j].rest.split(/\s+/); if (a[0] === layer && a[1].toLowerCase() === name.toLowerCase()) return Math.ceil(this.cmdTimes[j] * PICTURE_RATE - 1e-6);
    }
    return Infinity;
  }
  _run(c, i) {
    const ctx = this.ctx, a = c.rest.split(/\s+/);
    switch (c.cmd) {
      case 'createbuffer': { // name w h bpp [file]
        const [name, w, h, bpp, file] = a; const b = new Buf(name.toUpperCase(), +w, +h, +bpp);
        if (file) this._fill(b, file);
        this.bufs[b.name] = b; break;
      }
      case 'loadscene': { // file buffer flag
        if (Hooks.loadScene) this.scenes[a[0].toLowerCase()] = Hooks.loadScene(a[0], a[1], a[2], ctx);
        break;
      }
      case 'loadanim': { if (Hooks.loadAnim) this.anims[a[0].toLowerCase()] = Hooks.loadAnim(a[0], a[1], ctx); break; }
      case 'addevent': {
        const m = /^(\d+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(c.rest);
        const g = groups(m[4]); const impl = FX.get(m[2]);
        const ev = { layer: +m[1], type: m[2].toLowerCase(), name: m[3], seq: this.seq++, t0: null, end: this._endOf(i, m[1], m[3]),
          inputs: this._bl(g[0]), outputs: this._bl(g[1]), groups: g, impl, state: null, suppressed: false, local: 0 };
        if (!impl) { ev.missing = true; if (!Engine.warned[ev.type]) { Engine.warned[ev.type] = 1; console.warn('missing effect', ev.type); } }
        else ev.state = impl.init ? impl.init(g[2] || '', ev, ctx) : null;
        this.events.push(ev); this.events.sort((p, q) => p.layer - q.layer || p.seq - q.seq); break;
      }
      case 'deleteevent': {
        const [l, n] = a, gone = (e) => e.layer === +l && e.name.toLowerCase() === n.toLowerCase();     // every event of that name (loop 0x4688 - 0x46e4)
        for (const e of this.events) if (gone(e) && e.impl && e.impl.free) e.impl.free(e.state, e, ctx);
        this.events = this.events.filter((e) => !gone(e));
        break;
      }
      case 'changebuffers': { // layer name {in} {out}
        const m = /^(\d+)\s+(\S+)\s*(.*)$/.exec(c.rest); const g = groups(m[3]);
        const e = this.events.find((x) => x.layer === +m[1] && x.name.toLowerCase() === m[2].toLowerCase());
        if (e) { e.inputs = this._bl(g[0]); e.outputs = this._bl(g[1]); }
        break;
      }
      case 'suppressevent': case 'resumeevent': {
        const e = this.events.find((x) => x.layer === +a[0] && x.name.toLowerCase() === a[1].toLowerCase());
        if (e) e.suppressed = c.cmd === 'suppressevent'; break;
      }
      case 'controlfloat': ctx.control = parseFloat(a[0]); break;
      case 'lwotr': ctx.lwotr = +a[0]; break;
      case 'lwoshading': ctx.lwoshading = +a[0]; break;
      case 'beamson': ctx.beams = true; break;
      case 'beamsoff': ctx.beams = false; break;
      case 'renderoff': ctx.render = false; break;
      case 'renderon': ctx.render = true; break;
      case 'theend': this.ended = true; break;
      default: break; // listaevents, setwireframe... ignored
    }
  }
  _bl(s) { return (s || '').split(/\s+/).filter(Boolean).map((n) => this.buf(n)).filter(Boolean); }
  _fill(b, file) {
    const f = file.toLowerCase(), A = this.assets;
    if (b.bpp === 8) { const im = A.idx(f); b.data.set(im.data.subarray(0, b.data.length)); b.pal = im.pal; return; }
    const im = A.image(f); // 32-bit RGB source, resample if needed (all demo images already match)
    if (b.bpp === 32) b.data.set(im.rgb.subarray(0, b.data.length));
    else if (b.bpp === 16) for (let i = 0; i < b.data.length; i++) { const p = im.rgb[i]; b.data[i] = ((p >> 8) & 0xf800) | ((p >> 5) & 0x7e0) | ((p >> 3) & 31); }
  }

  /** One turn of the original's main loop at music time t (seconds). Returns the SCREEN buffer.
   *  quiet: nothing is drawn, only the state that the next pictures depend on is brought forward (the effects' `skip`). */
  update(t, quiet = false) {
    const ctx = this.ctx; ctx.time = t;
    ctx.frame = Math.fround(Math.floor(t * 65536) * 100 / 65536);      // 0x2d38: the player's 16.16 clock -> centiseconds, float32 at 0xbcec8
    this._exec(t);
    if (ctx.frame <= 0) return this.bufs.SCREEN;                       // 0x520: at time 0 nothing is drawn, so the events of the first script group start at picture 1
    for (const ev of this.events) {
      if (ev.suppressed || !ev.impl || !ev.impl.run) continue;
      if (ev.t0 === null) ev.t0 = ctx.frame;                           // `Frame` counts from the first run, not from addEvent (e.g. 0x11674)
      ev.local = Math.fround(ctx.frame - ev.t0);
      if (!quiet || (ctx.drawNext && MESH.has(ev.type))) ev.impl.run(ev.state, ev, ctx); else if (ev.impl.skip) ev.impl.skip(ev.state, ev, ctx);
    }
    return this.bufs.SCREEN;
  }
  /** Bring SCREEN to picture k, playing every picture since the last one, so that k alone decides what is shown.
   *  Far ahead (the computer was busy) the pictures in between are not drawn; far ahead or backwards by a jump: seekPicture. */
  picture(k) {
    if (k === this.k) return this.bufs.SCREEN;
    if (k < this.k || k - this.k > 70) return this.seekPicture(k);
    return this._goto(k);
  }
  /** Jump: replay the script from the start up to picture k (tools/seektest.mjs compares with playing). */
  seekPicture(k) { this.reset(); return this._goto(k); }
  /** Bring everything that moves forward to picture k without drawing the pictures in between, then draw picture k only: a slow
   *  computer that had to draw the skipped ones too would fall further behind.  The 8 bit lowpass starts from 4 bytes that the picture
   *  before left in its scratch row.  They never forget their past, so they are kept in a table: assets/carry.bin, the bytes after
   *  every picture of an uninterrupted run (tools/mkcarry.mjs). */
  _goto(k) {
    let from = k; for (const [a, b] of this.gaps) if (k >= a && k <= b) from = a - 1;   // nothing new is drawn there: the last picture stays
    from = Math.max(this.k + 1, from); const skipped = from > this.k + 1;
    this.ctx.drawFrom = from;
    while (this.k < k) {
      this.k++;
      if (skipped && this.k === from) FX.get('lowpass').carry.set(this.carry.subarray((from - 1) * 4, from * 4));
      this.ctx.drawNext = this.k === from - 1; this.update(this.k / PICTURE_RATE, this.k < from);
    }
    return this.bufs.SCREEN;
  }
  seek(t) { return this.seekPicture(Math.max(0, Math.min(pictureAt(t), this.lastPicture))); }
}
Engine.warned = {};
