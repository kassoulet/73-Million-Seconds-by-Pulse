# 73 million seconds — JavaScript port

<!-- screenshots -->
<p align="center">
<a href="https://kassoulet.github.io/73-Million-Seconds-by-Pulse/"><img src="figures/screenshots/1.webp" width="24%" alt="Screenshot 1"></a>
<a href="https://kassoulet.github.io/73-Million-Seconds-by-Pulse/"><img src="figures/screenshots/2.webp" width="24%" alt="Screenshot 2"></a>
<a href="https://kassoulet.github.io/73-Million-Seconds-by-Pulse/"><img src="figures/screenshots/3.webp" width="24%" alt="Screenshot 3"></a>
<a href="https://kassoulet.github.io/73-Million-Seconds-by-Pulse/"><img src="figures/screenshots/4.webp" width="24%" alt="Screenshot 4"></a>
</p>

Pictures of the web port. [Play it in the browser](https://kassoulet.github.io/73-Million-Seconds-by-Pulse/).
<!-- /screenshots -->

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
tools/                      render.mjs, cmp-rate.mjs, cmp-hash.mjs, heaptest.mjs, rowtest.mjs, mktimes.mjs, seektest.mjs, fftest.mjs, musictest.mjs, mkcarry.mjs, mkraw.py, ppm2png.py, cmp.py, mkmanifest.mjs, browser-test.mjs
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

**Jumps show the same picture as playing**: `node tools/seektest.mjs` plays all 18360 pictures, then jumps to 509 of them: 0 differing; and an irregular screen
(1 to 6 pictures per refresh): 7512 shown, 0 differing; and with every second picture skipped, both ways round: 18360 shown, 0 differing. Slowest jump 461 ms in node (picture 9455), mean 45 ms.
Skipped pictures are not drawn, only their state is brought forward. The 8 bit lowpass keeps 4 bytes that never forget their past; they come from the table
`docs/assets/carry.bin` (`node tools/mkcarry.mjs`, to be run again after any change of a picture; then `seektest`).

**Every picture against the original** (2026-12-27, on the corrected timetable, see [Music and picture](#music-and-picture)): the original ran in the emulator on the same picture grid and a checksum of each of its pictures 1 to 18359 was compared with the port's: **18347 of 18359 are equal**.
Not equal: 6477 6516 6647 7043 7053 (flare particles) 17066 17098 17343 17355 17474 17849 17892 (volumesprites).

```sh
cd re && HASH=~/tmp/claude/r73/all.crc python3 golden_rate.py ~/tmp/claude/r73 25175000/359200 0:18359      # 1 to 3 hours in one piece; see below
node tools/cmp-hash.mjs ~/tmp/claude/r73/all.crc
python3 golden_rate.py ~/tmp/claude/r73 25175000/359200 r6.0:40 r17.12:100      # or windows of whole pictures, as order.row:pictures or seconds:pictures
node tools/cmp-rate.mjs ~/tmp/claude/r73/r6.0 ~/tmp/claude/r73/r17.12
```

The recording was put together from overlapping stretches continued from saved states (`CKOUT=k:prefix` saves the machine before picture k, `CKIN=file` goes on from there). The states come from runs that leap from one script group to the next, except where an effect adds something up picture by picture: the flare particles (order 12 row 60 to 15.16),
`echo6` and `echo4` (19.0 to 26.0) and `reebok` (29.0 to 32.0) were never leapt over. Three stretches, begun at 657, 1262 and 1683, start with 29, 7 and 10 other pictures, most likely because the 8 bit lowpass still remembers the leap (not traced); there the pictures of a stretch that began earlier count (two of them recorded again for this, from 517 and 1561).
Everywhere else the overlaps have the same checksums. The first check by windows (26 windows by order and row, 63 spread evenly) and the older figure "18306 of 18323 equal" are from the same day but were measured **on a wrong timetable, in the port and in the reference alike**; they said that the effects are right, not that they come at the right time.

`golden_rate.py` needs the Python modules unicorn 2.1.4 (`pip install unicorn`) and `re/state.bin` (`boot.py`); capstone only for the disassembly tools (`ds.py`, `fx.py`). The reference runs at the program's own FPU precision (control word 0x127f, 53 bits); before 2026-12-27 it ran at 64 bits, and the port had been fitted to that.

**What still differs**: 12 pictures, all with one cause, proven for each: the upper edge of a sprite rounds onto the centre of a screen row, and that row
is taken from texture row 255, or the lower edge does and the row is taken from row 128. The texture has rows 0 to 127; behind it the original reads whatever follows in its heap (block headers, names, other pictures), which depends on where DOS loads the program.
The port has zeros there. With the original's bytes of those rows put in, for a test only (`PAGE=` of `golden_rate.py`, `tools/heaptest.mjs`), all 12 pictures get the original's checksum. They are not shipped.
The causes of all earlier differences, with addresses, are in `re/NOTES.md`.

**Taken from the original's memory or fitted, not derived**: the two end rotations of the boxes in `box2.exp` and `box3.exp` (an end key nobody set, `END_TURN` in `docs/js/fx/scene3d.js`); the decoded JPEG pictures `tlo.png`, `tlo2.png`, `envb.png` (the output of the
original's own decoder, `re/jpeg_dump.py`); the four bytes 255 that `radialblur` reads behind the picture (the heap's end mark).

**Tools**: `re/event_dump.py` + `tools/cmp-events.mjs` compare every effect of a picture on its own, `re/scene_dump.py` + `tools/cmp-scene.mjs` the 3D scenes stage by stage (camera, corners, normals, buffer), `tools/test-raster.mjs` the triangle fillers with
the original's (168 triangles, 0 differ; `re/raster_ref.py` makes the reference), `re/rand_trace.py` lists who draws random numbers.

**In Firefox** (2026-12-27, headless, muted, `node tools/fftest.mjs`), after the timetable was corrected: at 60 Hz, 12 places from 3 to 250 s, 59.8 to 60.2 refreshes/s, each with a new picture, worst single picture 30 ms, slowest jump 194 ms (load 7 falling to 3); on a simulated 144 Hz screen, 5 places from 9 to 245 s, 70.1 to 70.2 new pictures/s, worst single picture 13 ms (load 3 to 4).
Pause + jump gives the same picture as playing at all 17 places, the clock is at most 4 ms off the audio, page errors 0.
Not checked: Chrome, full screen, the sound (never listened to). A picture may be drawn up to 0.3 picture (4 ms) early to keep the motion even; the audio output delay is not included (see below).

Before the correction, same day and the day before (which picture is shown when was different, the drawing code the same): 15 places at 60 Hz 55.4 to 60.3 new pictures/s with a load of 5 to 9 from other programs, 59.9 to 60.3 with 2 to 4; on a simulated 144 Hz screen 69.8 to 70.5; every 5 s of the demo (52 places) 59.1 to 60.3 and 69.9 to 70.5.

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
With the corrected timetable, one run at a load of 5 to 7: -5.1 from the start, -4.6 to +1.7 after the jumps, +2.2, -3.9 and -4.6 in the last three rows; all checks passed. Not checked: the delay of the sound card and the screen, 44.1 kHz, Chrome, the sound by ear.

**Corrected on 2026-12-27: script events came too early for the music, by 0.24 s from 5.5 s on and by 0.36 s from 10 s on.** The table that says when each row of the module is played (`docs/js/xmtime.js`) read cells that are not packed with two bytes
too many (`q += 4`, right is `q += 2`), so it found the pattern breaks of the first two orders at rows 45 and 36 instead of 47 and 37: three rows of 0.12 s were missing. `re/xm_times.json`, the clock of every reference run, had the same fault, so port and reference agreed with each other and the comparison could not show it.
Now all 2214 rows and the end (265.68 s) agree with libopenmpt to 0.00 ms: `node tools/rowtest.mjs` (needs only the repository; it fails on the old table). `node tools/mktimes.mjs` writes `re/xm_times.json` from the same table. The last picture is now 18359, at 261.95 s.
A video recording of the original (not in the repository) agrees: its picture minus its sound, against the port's, is -0.03 to +0.085 s in 13 of 14 stretches of 18 s (before: 0.34 to 0.44 s; in the other stretch the sound was not found again). That measurement is rough: the sound of the recording is only faintly like the module's (0.06 to 0.28).
The emulator is told the row and time by this table; the original's own module player was not run against it.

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
