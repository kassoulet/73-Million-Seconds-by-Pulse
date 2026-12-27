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
(1 to 6 pictures per refresh): 7503 shown, 0 differing; and with every second picture skipped, both ways round: 18335 shown, 0 differing. Slowest jump 433 ms in node (picture 9444), mean 42 ms.
Skipped pictures are not drawn, only their state is brought forward. The 8 bit lowpass keeps 4 bytes that never forget their past; they come from the table
`docs/assets/carry.bin` (`node tools/mkcarry.mjs`, to be run again after any change of a picture; then `seektest`).

**Against the original**, run in the emulator on the same picture grid (`re/golden_rate.py`, then `tools/cmp-rate.mjs`):

```sh
cd re && python3 golden_rate.py ~/tmp/claude/r73 25175000/359200 r6.0:40 r17.12:1040 r26.0:70     # windows as order.row:pictures
node tools/cmp-rate.mjs ~/tmp/claude/r73/r6.0 ~/tmp/claude/r73/r17.12
```

| window (order.row) | first picture | pictures | exact | mean error /255 | pixels within 8 levels |
|---|---|---|---|---|---|
| 0 s | 1 | 200 | 200 | 0.000 | 100.00 % |
| 1.30 | 638 | 70 | 70 | 0.000 | 100.00 % |
| 3.5 | 1277 | 90 | 90 | 0.000 | 100.00 % |
| 3.50 | 1655 | 60 | 60 | 0.000 | 100.00 % |
| 5.0 | 2311 | 60 | 60 | 0.000 | 100.00 % |
| 40.19 s | 2815 | 50 | 50 | 0.000 | 100.00 % |
| 6.0 | 2865 | 40 | 40 | 0.000 | 100.00 % |
| 7.0 | 3388 | 60 | 60 | 0.000 | 100.00 % |
| 8.0 | 3926 | 40 | 40 | 0.000 | 100.00 % |
| 9.36 | 4363 | 110 | 110 | 0.000 | 100.00 % |
| 11.50 | 5558 | 90 | 90 | 0.000 | 100.00 % |
| 12.20 | 5844 | 50 | 50 | 0.000 | 100.00 % |
| 12.60 | 6180 | 160 | 158 | 0.000 | 100.00 % |
| 15.16 | 7425 | 110 | 110 | 0.000 | 100.00 % |
| 17.0 | 8367 | 50 | 50 | 0.000 | 100.00 % |
| 17.12 | 8468 | 1040 | 1040 | 0.000 | 100.00 % |
| 22.50 | 11479 | 110 | 110 | 0.000 | 100.00 % |
| 24.0 | 12135 | 50 | 50 | 0.000 | 100.00 % |
| 25.0 | 12673 | 50 | 50 | 0.000 | 100.00 % |
| 26.0 | 13211 | 70 | 70 | 0.000 | 100.00 % |
| 28.30 | 14540 | 40 | 40 | 0.000 | 100.00 % |
| 29.0 | 14826 | 70 | 70 | 0.000 | 100.00 % |
| 30.0 | 15364 | 40 | 40 | 0.000 | 100.00 % |
| 31.30 | 16155 | 40 | 40 | 0.000 | 100.00 % |
| 32.0 | 16441 | 90 | 89 | 0.000 | 100.00 % |
| 34.30 | 17770 | 40 | 40 | 0.000 | 100.00 % |

`golden_rate.py` needs the Python modules unicorn 2.1.4 (`pip install unicorn`) and `re/state.bin` (`boot.py`); capstone only for the disassembly tools (`ds.py`, `fx.py`). Between windows the emulated clock
takes 0.5 s steps, except where an effect adds something up picture by picture: pictures 6180 to 7424 (particles and their random numbers), 9443 to 13210 (`echo6`, `echo4`) and 14828 to 16442 (`reebok`) are all drawn. `CKOUT=k:prefix` saves the machine before picture k,
`CKIN=file` goes on from there. The table was put together from several runs (2026-12-27): `0:200`; then 1.30 to 17.0; 17.12; 22.50 to 25.0 from a checkpoint at 7425; 26.0 to 34.30 from one at 13211.
The reference now runs at the program's own FPU precision (control word 0x127f, 53 bits); before 2026-12-27 it ran at 64 bits, and the port had been fitted to that.

**What still differs**: 17 of the 18323 pictures compared (list below), 3 of them in the table: 6242 (51 pixels), 6315 (610 pixels) and 16529 (5 pixels). All 17 have one cause, proven for each: the upper edge of a sprite rounds onto the centre of a screen row, and that row
is taken from texture row 255, or the lower edge does and the row is taken from row 128. The texture has rows 0 to 127; behind it the original reads whatever follows in its heap (block headers, names, other pictures), which depends on where DOS loads the program.
The port has zeros there. With the original's bytes of those rows put in, for a test only, all 17 pictures get the original's checksum. They are not shipped.
The causes of all earlier differences, with addresses, are in `re/NOTES.md`.

**Taken from the original's memory or fitted, not derived**: the two end rotations of the boxes in `box2.exp` and `box3.exp` (an end key nobody set, `END_TURN` in `docs/js/fx/scene3d.js`); the decoded JPEG pictures `tlo.png`, `tlo2.png`, `envb.png` (the output of the
original's own decoder, `re/jpeg_dump.py`); the four bytes 255 that `radialblur` reads behind the picture (the heap's end mark).

**Tools**: `re/event_dump.py` + `tools/cmp-events.mjs` compare every effect of a picture on its own, `re/scene_dump.py` + `tools/cmp-scene.mjs` the 3D scenes stage by stage (camera, corners, normals, buffer), `tools/test-raster.mjs` the triangle fillers with
the original's (168 triangles, 0 differ; `re/raster_ref.py` makes the reference), `re/rand_trace.py` lists who draws random numbers.

The `echo` buffer itself (SCREEN8, `BUF=4`) equals the original's in 230 of 240 pictures from 17.12 (measured 2026-12-26, before the changes of 2026-12-27). The blur kick equals the original's in 257 of 260 pictures from 9.36 (largest difference 0.0001; same date).

**Second check, places spread evenly over the demo** (2026-12-27): 63 windows of 8 pictures, one every 4.1 s (`golden_rate.py OUT 25175000/359200 2.3:8 6.4:8 ...`). 61 windows are exact in all 8 pictures. The window at 89.0 s has 7 of 8 (picture 6242, see above).
The window at 2.3 s (pictures 160 to 167) has 0 of 8, mean error 3.6: the recorder leaps over pictures there, and that scene keeps state. Recorded without leaps (first row of the table) the same 8 pictures are exact.

**Every picture** (2026-12-27): pictures 1 to 18323 of the original were recorded without leaps as checksums (`HASH=` of `golden_rate.py`, in seven overlapping stretches continued from saved states, `CKOUT=`/`CKIN=`) and compared with `tools/cmp-hash.mjs`: **18306 of 18323 are equal**. Not equal: 6242 6315 6386 6464 6496 6604 6695 6945 7238 7265 7365 16529 17041 17241 17318 17511 17824.
The states at 2852, 6098 and 9412 come from a run that leaps between script groups, the later ones from its continuation; where two stretches overlap the checksums are the same. Not compared: the last 11 pictures.

**In Firefox** with the present player (2026-12-27, evening, `node tools/fftest.mjs`; other programs kept the machine at a load of 5 to 9): at 60 Hz, 15 places from 3 to 248 s, 55.4 to 60.3 refreshes/s, each with a new picture; on a simulated 144 Hz screen, 6 places from 9 to 250 s, 70.0 to 70.4 new pictures/s.
Pause + jump gives the same picture as playing at all of them, slowest jump 235 ms, worst single picture 58 ms, page errors 0. The low rates came with the load: at 3.0 and 55.5 s, where it was 55 to 58, the same player gave 59.7 to 60.1 with a load of 3, the old one 60.0 to 60.1. The two paragraphs below were measured with the player before that.

**In Firefox**, the player before the music change (2026-12-27, headless, muted, load 2 to 4): at 60 Hz, 23 places from 3 to 255 s, 59.9 to 60.3 new pictures/s; on a simulated 144 Hz screen, 9 places from 9 to 250 s, 69.8 to 70.3.
Worst single picture 27 ms at 60 Hz and 32 ms at 144; the clock was at most 19 ms off the audio (at 250 s); slowest jump 242 ms, pause + jump gives the same picture as playing at all of them. The denser test below is from 2026-12-26.

**In Firefox** (headless, muted, on this machine with a load of 1 to 3; `node tools/fftest.mjs 60 $(seq -s, 1 5 256)`, the same with `144`), tested every 5 s, 52 places: at 60 Hz 59.1 to 60.3 new pictures/s,
on a simulated 144 Hz screen 69.9 to 70.5. 1 to 9 ms per picture, worst single picture 28 ms, slowest jump 269 ms; pause + jump gives the same picture as playing at all places.
The music's position and the player's clock stay within 11 ms of each other as the player reports it (the audio output delay is not included, see below); a picture may be drawn up to 0.3 picture (4 ms) early to keep the motion even. Not checked: Chrome, full screen, the sound (never listened to).

## Music and picture

libopenmpt goes to the next row when it is sent to a time; the player then let the picture run up to 10 % faster or slower until both agreed. Now the picture's time comes from the audio clock without its steps (`docs/js/playclock.js`), and the module starts at the picture's time to the sample (`setPosAt`, added to `docs/vendor/chiptune3/chiptune3.worklet.js`).

| music minus picture, ms (Firefox, 48 kHz, 2026-12-27) | before | now, two runs |
|---|---|---|
| played from the start | -12.3 | -2.8, -0.2 |
| after 8 jumps, from 0.4 s after each on | -13.7 to +16.7 | -2.9 to +2.2, -4.1 to +2.6 |
| after a pause | -6.4 | +6.4, +1.7 |
| after 20 s of playing | -9.7 | -1.1, -1.4 |
| played again from the end | -11.9 | -3.0, -2.3 |

`node tools/musictest.mjs` (headless, muted) records the samples the player really puts out, finds them again in an uninterrupted rendering of the module and compares them with the picture's time at every refresh; the old player was run once. It fails on the old player (`WEB=DIR` serves another copy).
Right after a jump (0.25 s recorded at once, two runs, with a load of 7 to 10 from other programs): before -20.8 to +79.7 ms, now -6.9 to +1.4.
The pictures at the 8 jump times are the same as before (`--pictures`). Not checked: the delay of the sound card and the screen, 44.1 kHz, Chrome, the sound by ear.

**Known fault, not corrected: from 5.5 s on every script event comes too early for the music, by 0.24 s and from 10 s on by 0.36 s.** The numbers above compare clocks; this one is about the table that says when each row of the module is played (`docs/js/xmtime.js`). It reads cells that are not packed with two bytes
too many (`q += 4`, right is `q += 2`), so it finds the pattern breaks of the first two orders at rows 45 and 36 instead of 47 and 37: three rows of 0.12 s are missing. With `q += 2` all 2214 rows agree with libopenmpt within the 2.7 ms the measurement resolves; now they are 362.7 ms off from order 2 on.
A video recording of the original (not in the repository) says the same: its pictures come 0.34 to 0.44 s later against its music than the port's (13 of 14 stretches of 18 s; in the other one the sound was not found again). `re/xm_times.json`, the clock of every reference run, has the same fault, so port and reference agree with each other.
Correcting it moves every picture after 5.5 s and needs new recordings of the original, so it was left for a decision.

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
