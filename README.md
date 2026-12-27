# 73 million seconds — JavaScript port

A study port of **"73 million seconds"** (pULSe, 1998) — a DOS/4GW demo — re-implemented
in plain JavaScript and runnable in the browser and in Node 22.

The original executable (`73MS.EXE`) and archive (`73MIL.SEC`) were reverse-engineered
instruction by instruction; the port reproduces the behaviour of the original engine
(data-driven script, effect pipeline, fixed-point/MMX inner loops) rather than
approximating "what the effect usually does". The demo and its assets remain
© Pulse 1998 — see [Credits](#credits).

**Live demo:** https://kassoulet.github.io/73-Million-Seconds-by-Pulse/

## What's here

- **Faithful engine port** — the original `script.unr` drives the demo: it creates
  buffers and *events* that run every frame in layer order. The JS engine parses the
  same script and scheduler, with the original expression evaluator (`compileExpr`).
- **Effect modules** reproducing the 1998 code, each derived from the disassembly:
  - `basic2d` — fade, blend, lowpass, matrix transforms, palette conversion, interpolator
  - `feedback` — echo, echo4/6, radial blur, parasite, Reebok, PlayRGB ani
  - `scene3d` — the real-time 3-D scenes (rasteriser, formats, animation)
  - `volumes` — plasma, metaballs, marching cubes, sprites
  - `flares` — particles/flares
- **Original music** — `tour2.xm` played through chiptune3/libopenmpt (bundled in `docs/vendor`).
- **No build step, no dependencies** — pure ES modules that run unmodified in a browser
  and in Node.
- **Reverse-engineering tooling** — a Unicorn-based harness that boots the original
  binary, calls any function with custom buffers, and renders reference ("golden")
  frames for byte-level comparison against the port.

## Repository layout

```
docs/                       GitHub Pages site (player + write-up)
  index.html                the page
  js/core.js                Buf, FX registry, expression compiler
  js/engine.js              script parser + per-frame scheduler
  js/xmtime.js              (order,row) -> seconds for tour2.xm
  js/fx/                    effect modules (basic2d, feedback, scene3d, volumes, flares)
  js/main.js                browser player
  notes/<name>.html         per-effect documentation fragments
  assets/                   converted artwork, scenes, script.unr, tour2.xm
re/                         reverse-engineering notes and tools
  NOTES.md                  everything known about 73MS.EXE / 73MIL.SEC
  rel0.bin / relB.bin       unpacked, relocated original image
  ds.py fx.py xref.py       disassembly / effect lookup / xref helpers
  emucore.py boot.py harness.py   Unicorn environment to call original functions
  golden.py                 headless render of the original engine (reference frames)
tools/                      render.mjs, cmp-rate.mjs, seektest.mjs, fftest.mjs, mkcarry.mjs, mkraw.py, ppm2png.py, cmp.py, mkmanifest.mjs, browser-test.mjs
73MS.EXE 73MIL.SEC 73MS.NFO original (unmodified) demo files
ENGINE.md                   the port's engine contract / contributor guide
```

## Picture rate, and what is exact / what is not

**One rate: 70.086 pictures/s.** The original has no frame limiter: in 12 turns of its main loop it makes no port access and no video BIOS call, so it neither waits for the
retrace nor for a timer. Its video mode is 320x200 in 16 bit (VBE 0x410e in the emulator's list), and 320x200 is scanned like mode 13h: 25.175 MHz / (800 x 449) = 70.086 Hz.
That refresh is an assumption (nothing in the program sets it). The port draws picture `k` at `k / 70.086` s; what a picture shows depends on `k` only, not on the screen.
A 60 Hz screen skips some pictures. Before 2026-12-26 the player drew one picture per screen refresh.

**What goes per picture in the original**, and so follows the 70 Hz rate here: the decay of the blur kick (x0.8 per picture, `0x1bc30`), the trail of `echo`
(`0xb363f`), the respawn order of the particles, a scene's restart at its first picture past the end, meshes shown one picture late. Compared with a 60 Hz screen before, the kicks and trails
are 14 % shorter in seconds. Nothing *moves* per picture, so no speed is held by choice.

**Jumps show the same picture as playing**: `node tools/seektest.mjs` plays all 18335 pictures, then jumps to 506 of them: 0 differing; and an irregular screen
(1 to 6 pictures per refresh): 7503 shown, 0 differing; and with every second picture skipped, both ways round: 18335 shown, 0 differing. Slowest jump 452 ms in node (picture 9411), mean 42 ms.
Skipped pictures are not drawn, only their state is brought forward. The 8 bit lowpass keeps 4 bytes that never forget their past; they come from the table
`docs/assets/carry.bin` (`node tools/mkcarry.mjs`, to be run again after any change of a picture; then `seektest`).

**Against the original**, run in the emulator on the same picture grid (`re/golden_rate.py`, then `tools/cmp-rate.mjs`):

```sh
cd re && python3 golden_rate.py ~/tmp/claude/r73 70.0863 r6.0:40 r17.12:1040 r26.0:70     # windows as order.row:pictures
node tools/cmp-rate.mjs ~/tmp/claude/r73/r6.0 ~/tmp/claude/r73/r17.12
```

The table was measured before the corrections described in `re/NOTES.md`, session of 2026-12-27 afternoon (FPU precision of the reference, start of the clocks); it is being measured again.

| window (order.row) | first picture | pictures | exact | mean error /255 | pixels within 8 levels |
|---|---|---|---|---|---|
| 0.0 | 0 | 60 | 1 | 0.075 | 99.98 % |
| 1.30 | 638 | 70 | 12 | 0.000 | 100.00 % |
| 3.5 | 1277 | 90 | 4 | 0.001 | 100.00 % |
| 3.50 | 1655 | 60 | 5 | 0.001 | 100.00 % |
| 5.0 | 2311 | 60 | 3 | 0.001 | 100.00 % |
| 40.19 s | 2815 | 50 | 16 | 0.001 | 100.00 % |
| 6.0 | 2850 | 40 | 36 | 0.002 | 100.00 % |
| 7.0 | 3388 | 60 | 34 | 0.000 | 100.00 % |
| 8.0 | 3926 | 40 | 8 | 0.001 | 100.00 % |
| 9.36 | 4363 | 110 | 17 | 0.001 | 100.00 % |
| 11.50 | 5558 | 90 | 90 | 0.000 | 100.00 % |
| 12.20 | 5844 | 50 | 8 | 0.004 | 100.00 % |
| 12.60 | 6180 | 160 | 38 | 0.001 | 100.00 % |
| 15.16 | 7425 | 110 | 64 | 0.000 | 100.00 % |
| 17.0 | 8367 | 50 | 0 | 0.003 | 99.98 % |
| 17.12 | 8468 | 1040 | 920 | 0.001 | 100.00 % |
| 22.50 | 11479 | 110 | 24 | 0.057 | 99.99 % |
| 24.0 | 12135 | 50 | 0 | 0.103 | 99.71 % |
| 25.0 | 12673 | 50 | 0 | 0.240 | 99.30 % |
| 26.0 | 13211 | 70 | 55 | 0.084 | 100.00 % |
| 28.30 | 14540 | 40 | 3 | 0.036 | 99.94 % |
| 29.0 | 14826 | 70 | 18 | 0.001 | 100.00 % |
| 30.0 | 15364 | 40 | 0 | 0.005 | 99.99 % |
| 31.30 | 16155 | 40 | 0 | 0.008 | 99.99 % |
| 32.0 | 16441 | 90 | 36 | 0.000 | 100.00 % |
| 34.30 | 17770 | 40 | 1 | 0.006 | 99.98 % |

`golden_rate.py` needs the Python modules unicorn 2.1.4 (`pip install unicorn`) and `re/state.bin` (`boot.py`); capstone only for the disassembly tools (`ds.py`, `fx.py`). **A window depends on the windows recorded before it**:
between windows the emulated clock takes 0.5 s steps whose place depends on them, and what a scene keeps from picture to picture carries that over. So compare a window only with the same list of windows.
The rows are four runs: 0.0:60 1.30:70 3.5:90 3.50:60 5.0:60 `40.19:50` 7.0:60 8.0:40 9.36:110 11.50:90 12.20:50 12.60:160 15.16:110 17.0:50; 6.0:40 17.12:1040 22.50:110;
24.0:50 25.0:50; and 24.0:50 25.0:50 26.0:70 28.30:40 29.0:70 30.0:40 31.30:40 32.0:90 34.30:40 (its rows from 26.0 on). In the last three every picture from 6180 to 7424 is drawn, because the particles there use up random numbers
picture by picture and the textures of echo6 and echo4 are made from the numbers after them; the run for 24.0 and 25.0 also draws the picture before every script group (causes in `re/NOTES.md`).

**What still differs** in these windows are a few pixels per picture, by a few levels in most of them; the largest mean error is 0.24 of 255 (25.0). In 26.0 one picture (13213, error 5.8) carries most of the error: the picture before it comes from `echo4`, and that run did not draw the picture before each script group; recorded with that picture (`event_dump.py`), 181 pixels differ by at most 2 levels. Known places: a few edge pixels of the 3D scenes, 2400 to 2700 slightly different pixels (mean 0.06 to 0.09 levels) in the
8 bit buffer of `echo4` at pictures 12137 and 12700, 197 pixels of the sprites at picture 17775, and the rounding of the fade in window 0.0 (one level). Their causes were not looked for.
Before 2026-12-27 the 3D scenes and several others were far off (mean errors of 53.4 in window 3.5, 48.7 in 34.30, 42.4 in 28.30, 37.4 in 12.20); the causes, with addresses, are in `re/NOTES.md`.

**Taken from the original's memory or fitted, not derived**: the two end rotations of the boxes in `box2.exp` and `box3.exp` (an end key nobody set, `END_TURN` in `docs/js/fx/scene3d.js`); the decoded JPEG pictures `tlo.png`, `tlo2.png`, `envb.png` (the output of the
original's own decoder, `re/jpeg_dump.py`); the rounding of the two blend tables and the rule of the 32 to 8 bit `blit` (formulas that match, the code was not read).

**Tools**: `re/event_dump.py` + `tools/cmp-events.mjs` compare every effect of a picture on its own, `re/scene_dump.py` + `tools/cmp-scene.mjs` the 3D scenes stage by stage (camera, corners, normals, buffer), `tools/test-raster.mjs` the triangle fillers with
the original's (168 triangles, 0 differ), `re/rand_trace.py` lists who draws random numbers.

The `echo` buffer itself (SCREEN8, `BUF=4`) equals the original's in 230 of 240 pictures from 17.12 (measured 2026-12-26, before the changes of 2026-12-27). The blur kick equals the original's in 257 of 260 pictures from 9.36 (largest difference 0.0001; same date).
**Second check, places not used while correcting** (2026-12-27): 63 windows of 8 pictures, one every 4.1 s (`golden_rate.py OUT 70.0863 2.3:8 6.4:8 ...`, three runs: from 2.3, from 89.0 and from 175.0 s). 62 windows: 98 of 496 pictures
exact, window means at most 0.267 of 255 (162.8 s), worst picture 0.322. The window at 2.3 s has 3.75, because the recorder leaps over pictures there; recorded without leaps (`0:200`) the first 200 pictures have a mean of 0.196, worst 0.453.
Not compared: the rest of the 18335 pictures (2740 are in the table above, 704 in this second check, some of them in both).

**In Firefox** after the changes of 2026-12-27 (headless, muted, load 2 to 3): at 60 Hz, 35 places from 3 to 255 s, 59.4 to 60.3 new pictures/s; on a simulated 144 Hz screen, 12 places from 9 to 240 s, 70.0 to 70.3. 1 to 9 ms per picture,
worst single picture 28 ms, slowest jump 209 ms, pause + jump gives the same picture as playing at all of them. The denser test below is from 2026-12-26.

**In Firefox** (headless, muted, on this machine with a load of 1 to 3; `node tools/fftest.mjs 60 $(seq -s, 1 5 256)`, the same with `144`), tested every 5 s, 52 places: at 60 Hz 59.1 to 60.3 new pictures/s,
on a simulated 144 Hz screen 69.9 to 70.5. 1 to 9 ms per picture, worst single picture 28 ms, slowest jump 269 ms; pause + jump gives the same picture as playing at all places.
The music's position and the player's clock stay within 11 ms of each other as the player reports it (the audio output delay is not included, see below); a picture may be drawn up to 0.3 picture (4 ms) early to keep the motion even. Not checked: Chrome, full screen, the sound (never listened to).

## CRT option

The `CRT` checkbox (key `C`, remembered in `localStorage`, default off) draws one dark scanline band per source row (200) plus a faint vignette. To avoid moire the canvas is snapped to `k*200` device pixels (`k = floor(available device px / 200)`, 16:10 as the normal view) and the band period is exactly `k` device pixels. It is unavailable (checkbox greyed) when `k < 2`. Display only: pixel data is untouched.

## Running locally

The site is static; serve `docs/` and open it:

```sh
cd docs && python3 -m http.server
# http://localhost:8000
```

Render the port headlessly at a given time (needs the raw assets built once):

```sh
python3 tools/mkraw.py                       # requires Pillow, builds build/raw
node tools/render.mjs 30 out.ppm              # the picture shown at t=30s
python3 tools/ppm2png.py out.ppm out.png
```

Compare against the original engine's own output at the same time:

```sh
cd re && python3 golden.py 30 31 0.05 golden/
python3 tools/cmp.py out.png golden/...
```

## How the reverse engineering works

`re/NOTES.md` documents the container format, the engine structures (effect table,
event and buffer records, layers, time source) and the loaders. The original is a
Watcom C/C++32 binary packed with UPX; `rel0.bin` is the unpacked image relocated to
base 0 so file offsets equal addresses. `harness.py` restores a booted machine state
in ~0.2 s and calls any original function (Watcom register convention) on your own
buffers, while `golden.py` runs the original engine headlessly and saves screen frames
used as ground truth for the port. See [`ENGINE.md`](ENGINE.md) for the port's API and
the documentation format used in `docs/notes/`.

## Credits

- Original demo *73 million seconds* © **pULSe 1998** (cookie, Unreal, Camel, Echo,
  Visualize, Voomie, Keygpls, MySinger and others). Assets are included for
  non-commercial study of the original code.
- Music: `tour2.xm`, played with [chiptune3](https://github.com/DrSnuggles/chiptune)
  / libopenmpt.
- **Firefox: picture slightly early.** Reading the browser's `AudioContext.outputLatency` can freeze the page for good in Firefox (seen on other demos with the same kind of player, cause unknown), so since 2026-12-24 the player does not read it there and the picture runs ahead of the sound by the output delay, which is not measured. Headless Firefox, load + Play + seek: 0 of 10 loads froze with the read, 0 of 15 without it.
- This JavaScript port and the reverse-engineering notes: non-commercial, for study.

## Write-ups on the site

The write-ups are published as HTML next to the player (`docs/writeups/`, generated from `WRITEUP-*.md` and the referenced `figures/`; needs pandoc). After editing a write-up, regenerate with:

```
../../tools/mkwriteups.sh . docs    # shared script: demoports/tools/mkwriteups.sh REPO_DIR PUBLISH_SUBDIR
```
