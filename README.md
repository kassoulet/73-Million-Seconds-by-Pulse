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
(1 to 6 pictures per refresh): 7503 shown, 0 differing; and with every second picture skipped, both ways round: 18335 shown, 0 differing. Slowest jump 396 ms in node (picture 9411), mean 33 ms.
Skipped pictures are not drawn, only their state is brought forward. The 8 bit lowpass keeps 4 bytes that never forget their past; they come from the table
`docs/assets/carry.bin` (`node tools/mkcarry.mjs`, to be run again after any change of a picture; then `seektest`).

**Against the original**, run in the emulator on the same picture grid (`re/golden_rate.py`, then `tools/cmp-rate.mjs`):

```sh
cd re && python3 golden_rate.py ~/tmp/claude/r73 70.0863 r6.0:40 r17.12:1040 r26.0:70     # windows as order.row:pictures
node tools/cmp-rate.mjs ~/tmp/claude/r73/r6.0 ~/tmp/claude/r73/r17.12
```

| window (order.row) | first picture | pictures | exact | mean error /255 | pixels within 8 levels |
|---|---|---|---|---|---|
| 0.0 | 0 | 60 | 1 | 2.304 | 96.56 % |
| 1.30 | 638 | 70 | 0 | 16.881 | 17.29 % |
| 3.5 | 1277 | 90 | 0 | 53.402 | 17.41 % |
| 3.50 | 1655 | 60 | 0 | 45.629 | 10.20 % |
| 5.0 | 2311 | 60 | 0 | 14.512 | 26.56 % |
| 40.19 s | 2815 | 50 | 13 | 4.052 | 78.08 % |
| 6.0 | 2850 | 40 | 36 | 0.275 | 98.50 % |
| 7.0 | 3388 | 60 | 5 | 2.156 | 90.49 % |
| 8.0 | 3926 | 40 | 0 | 13.891 | 41.29 % |
| 9.36 | 4363 | 110 | 0 | 16.802 | 36.53 % |
| 11.50 | 5558 | 90 | 82 | 0.015 | 100.00 % |
| 12.20 | 5844 | 50 | 0 | 37.386 | 5.00 % |
| 12.60 | 6180 | 160 | 2 | 4.067 | 90.67 % |
| 15.16 | 7425 | 110 | 0 | 3.076 | 95.91 % |
| 17.0 | 8367 | 50 | 0 | 12.388 | 80.85 % |
| 17.12 | 8468 | 1040 | 41 | 0.365 | 99.42 % |
| 22.50 | 11479 | 110 | 24 | 1.856 | 89.86 % |
| 24.0 | 12135 | 50 | 0 | 8.315 | 44.31 % |
| 25.0 | 12673 | 50 | 0 | 17.466 | 44.60 % |
| 26.0 (recorded alone) | 13211 | 70 | 32 | 0.101 | 99.77 % |
| 28.30 | 14540 | 40 | 0 | 42.352 | 50.15 % |
| 29.0 | 14826 | 70 | 18 | 0.128 | 99.31 % |
| 30.0 | 15364 | 40 | 0 | 0.005 | 99.99 % |
| 31.30 | 16155 | 40 | 0 | 0.008 | 99.99 % |
| 32.0 | 16441 | 90 | 2 | 3.676 | 94.89 % |
| 34.30 | 17770 | 40 | 0 | 48.700 | 34.67 % |

`golden_rate.py` needs the Python modules unicorn 2.1.4 (`pip install unicorn`) and `re/state.bin` (`boot.py`); capstone only for the disassembly tools (`ds.py`, `fx.py`). **A window depends on the windows recorded before it**:
between windows the emulated clock takes 0.5 s steps whose place depends on them, and what a scene keeps from picture to picture carries that over. 26.0 gives a mean error of 0.101 recorded alone, the same as in a run
without steps from 25.0 on, but 0.073 (34 exact) after 24.0:50 25.0:50, and 0.323 (32 exact) after 6.0 and 15.16 alone. So compare a window only with the same list of windows.
The other rows: one run of 0.0:60 1.30:70 3.5:90 3.50:60 5.0:60 `40.19:50` 7.0:60 8.0:40 9.36:110 11.50:90 12.20:50 12.60:160 15.16:110 17.0:50, one of 24.0:50 25.0:50 26.0:70 28.30:40 29.0:70 30.0:40 31.30:40 32.0:90 34.30:40;
6.0, 17.12 and 22.50 come from an earlier version of the runner, which did not stop at the script groups between windows.

So the port is **not** pixel exact: the 2D scenes are close, several 3D scenes are far off (light beams too bright, vertex and texture differences), and that is
older than the rate change. The change made most windows better, because an event's time now starts at its first picture as in the original (30.0: mean error 32.3 -> 0.005, 31.30: 16.3 -> 0.008, 25.0: 50.1 -> 17.5)
and a triangle crossing the camera plane is clipped (40.19 s: 47.4 -> 4.1). Five got slightly worse: 15.16 (2.935 -> 3.076), 17.0 (12.276 -> 12.388), 8.0 (13.874 -> 13.891), 9.36 (16.777 -> 16.802), 34.30 (48.438 -> 48.700).
In 29.0 fewer pictures are exact (26 -> 18 of 70) while the mean error fell (0.226 -> 0.128).
The `echo` buffer itself (SCREEN8, `BUF=4`) equals the original's in 230 of 240 pictures from 17.12. The blur kick equals the original's in 257 of 260 pictures from 9.36 (largest difference 0.0001).
Not compared: every picture outside these windows (2740 of 18335 were).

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
