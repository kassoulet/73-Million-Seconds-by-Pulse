# Reverse-engineering notes — "73 million seconds" by Pulse (1998)

Everything here was derived from `73MS.EXE` (Watcom C/C++32, DOS/4GW, UPX-packed) and `73MIL.SEC` (archive).
Python with unicorn+capstone+Pillow: `PY=/tmp/claude-1000/-home-gautier-SynologyDrive-code-current-demos-pls73ms/14ca815b-e56e-43c1-bfb1-9c1dbce101f5/scratchpad/t/v/bin/python`
(if it vanished: `python3 -m venv v && v/bin/pip install unicorn capstone pillow`). Run tools from `re/` (`cd re`).

## Files in `re/`
| file | what |
|---|---|
| `rel0.bin` | the UNPACKED + relocated image, base address 0 (so address == file offset). Code `0..0xb6000` (RTL, engine, effects, jpeg/png libs, IMS player), data/strings `0xb6000..0xd7000`. **All data addresses in the code are already `>= 0xb6000`** (relocation applied). Disassembling this file gives real addresses. |
| `relB.bin` | same image relocated for base `B=0x1000000` (what the emulator runs). |
| `ds.py ADDR [N]` | disassemble N instructions at ADDR (hex) from rel0.bin (capstone). |
| `fx.py NAME [which] [N]` | effect lookup: prints descriptor `[init, run, free, 0]` of effect NAME and disassembles function `which` (0 init/parse params, 1 run, 2 free), with symbolic names for common callees. |
| `xref.py ADDR` | file offsets where the 32-bit value ADDR occurs (find code that references a string/global). |
| `strings.txt` | all strings of the data segment with addresses. |
| `assets_raw/` | every file extracted + decompressed from 73MIL.SEC (script.unr, tga, png, xm, lwe/lwv/exp scenes ...). |
| `emucore.py`, `boot.py`, `harness.py`, `state.bin` | Unicorn-based environment: `boot.py` (2 min) runs the original EXE through its init up to the video init and writes `state.bin`; `from harness import *` restores it in 0.2 s and gives `call(fn, eax, edx, ebx, ecx, stack=[...])` (Watcom register convention) so you can call any function of the original with your own buffers. `B = 0x1000000`: real address = `B + file_address`. `HEAP` (= `E.ARENA+0x4000000`) is a free scratch area. |
| `golden.py T0 T1 DT OUTDIR` | **ground truth**: runs the *original* engine headlessly (video init bypassed, music clock replaced by a virtual clock) and saves PNG frames of the SCREEN buffer. `EVERY=n` saves every n-th frame, `COARSE=s` fast-forwards the first part with 0.5 s steps (the script is consumed one command per frame, so always start from t=0 or use COARSE). ~0.2 s wall per frame. Its replaced surfaces break the scenes that use `blit`: use `golden_rate.py`. |
| `golden_rate.py OUTDIR RATE start:count ..` | the original with its real video init on a fixed picture grid, several windows in one run (see its header); compared by `tools/cmp-rate.mjs`. |
| `xm_times.json` | (order,row) -> seconds table of tour2.xm, written by `../tools/mktimes.mjs`. |

## Container / data
* `73MIL.SEC`: sequence of entries `[u32 usize][u32 csize][u32 namelen][u32 dataofs][u32 nameofs][u32 dataend][u8 type][name\0][data...]`.
  Types: `0` stored, `2` = LZ variant A (function 0x2faf8(src,dst,csize)), `3` = variant B (0x2fc39), `t` = TGA stored as type 2, `j`/`p` = raw JPEG/PNG, `b` = bzip-like block coder (0x35d56, NEBAR.ANI = 40 frames 320x180x24).
  `re/assets_raw` + `docs/assets` contain the results (TGA -> PNG conversion in docs/assets, 8-bit TGAs as `.idx` + `.tgapal`).
* `script.unr` is the whole demo: text lines `[<order> <row>] command ...` (time = XM order/row of `tour2.xm`; lines without time keep the previous one). Commands: createBuffer, loadscene, loadanim, addEvent, deleteEvent, changeBuffers, controlfloat, lwotr, lwoshading, beamson/off, renderoff, TheEnd ...
* **Time**: the engine reads the module position (order,row) and a 16.16 clock from the IMS player; global `frame` (float at `0xbcec8`) = that clock * 100 (= **centiseconds**). An event's `Frame` variable (used in expressions like `1.0-clip10(Frame*0.003)`) = `frame - frame_at_first_run` (state+0x10 in most effects). Expression evaluator functions: SIN COS TAN ASIN ACOS ATAN FABS SQRT SQR FLOOR CEIL CLIP10 CLIP11 CLIP DELTA FRAME. Evaluate with `0x50760(expr_ptr, frame_delta)` (float result on the FPU stack/arg: see fade run at 0x11654); compile with `0x505f8(string)`.
* IMS = "Indoor Music System" (Niklas Beisert / Cubic Team) plays the XM; Sound device `quiet` is used in the emulator.

## Engine structures (addresses are file addresses / data addresses already relocated)
* Effect table: `0xbd2d0`, 20-byte records: `char name[16]; u32 getDescriptor`. `getDescriptor()` returns a pointer to `{init, run, free, 0}`.
  `init(eax = param string)` -> returns state pointer (sscanf + compile expressions), `run(eax = state, edx = event)`, `free(eax = state)`.
* Event object (0x4f bytes, created in script parser at 0x4038): +0 type name, +0x10 instance name, +0x20/0x24/0x28 = init/run/free, +0x2c state, +0x30 -> output buffer descriptor, +0x40 -> (first) input buffer descriptor, +0x44 flags (bit0 = suppressed), +0x48 order, +0x49 row (start time). Events live in 4 layers: arrays of pointers at `0x10bb90 + layer*0x400`, counts at `0xc1bac + layer*4`. Frame function = `0x4e7c` (locks buffers, runs layers 0..3 in order, then scene render passes, then present `0x749d`). Per-frame driver = `0x364`.
* Buffer table: `0x10cd50`, stride 0x28: `char name[16]` (lower-case), `+0x10 w, +0x14 h, +0x18 bpp (8/16/32), +0x1c object ptr, +0x20 data pointer (set at the start of every frame by the lock loop)`. Buffer descriptors passed to effects have the same layout (`[desc+0x10]` width, `[desc+0x14]` height, `[desc+0x18]` bpp, `[desc+0x20]` pixels). 32 bpp = `0x00RRGGBB`, 16 bpp = RGB565, 8 bpp = indices (palette via the `palette` effect which converts 8 -> 32).
* Scenes: table of pointers at `0x10cb90` (up to 64), name at +0x71 (lower-case file name given to `loadscene`), the `scene` effect (init 0xe29e, run 0xe3c7) copies the 0x9e-byte scene record to global `0x10d900` and calls `[scene+4]` = 0x4fa0 (render scene).
* Loaders: archive access `0x6a77(name)` / `0x6b25(name, flag, buf)`; LWO/LWS-like scenes: `loadlws.c`, `loaduexp.c`; `.lwo` names inside `.lwe` probably map to `.lwv` entries of the archive (unverified); `.exp` = `UEXP` scene.
* Helper "inner loop" routines called by the 2D effects (MMX / x86): 0x51d88, 0x51db1, 0x51df8, 0x51e1c, 0x51e53, 0x51ee0, 0x51f28 ... (fade/blend/copy primitives), 0x1ed6a = ftol (float->int round).

## Tips
* `ds.py` output uses Watcom conventions: arguments in eax, edx, ebx, ecx; locals via ebp; the prologue `push N; call 0x2ebfc` is the stack check.
* The engine is plain C compiled with Watcom (-od?), so the code reads like a literal translation of the C; inner loops of the optimised helpers use MMX.
* To verify a JS effect against the original you can (a) call the original `run` with a hand-built event/buffer set in the harness and compare output buffers byte for byte, or (b) compare with `golden.py` frames at a time where the effect is visible.

## Picture rate (2026-12-26)
* **Video mode**: with a correct VBE mode list the program sets mode 0x410e (320x200x16, linear frame buffer) and calls 4F07 once (get display start). `emucore.py`'s mode list is one byte off (7 bytes stored in an 8 byte slice), so there 73MS finds no mode; `golden_rate.py` rewrites the list.
* **No limiter**: 12 turns of the main loop (0x364 driver, 0x4e7c frame, 0x749d present -> 0x39423) make no port access and no VBE call: no retrace wait, no timer wait. The only read of port 0x3DA (0x4c99e) is in the init. The native rate is therefore taken as the refresh of the mode: 25.175 MHz / (800 x 449) = 70.086 Hz (assumed: a VBE BIOS scans 320x200 like mode 13h).
* At most one timed script group fires per turn. `Frame` counts from an event's first run (fade: 0x11674), not from addEvent.
* **State that goes per picture**: the blur kick (global 0x11802c, times 0.8 per `radialblur` call, 0x1bc30-0x1bc5d); the `echo` buffer (0xe67d / 0xe9f9, kernel 0xb363f); particle respawns and their rand() order (`flareparticles`, motion itself by elapsed time); `displace247` / `marchingcubes` meshes shown one picture late (the scene event runs first); the restart of a scene loop (first picture past the end); 4 bytes of the 8 bit lowpass scratch row (0xb3e38) left by the picture before; `fade` of SCREEN onto itself where nothing redraws it (pictures 5560-5592, 9412-9444, 11565-11597). echo4 / echo6 smear inside one picture (their buffer is cleared each time). Everything else is a function of time.
* The 4 lowpass bytes have hysteresis: a jump that starts 96 pictures early can still end up different (picture 397), hence `docs/assets/carry.bin` (`tools/mkcarry.mjs`: the bytes after every picture of an uninterrupted run).
* **Never draw the skipped pictures** (2026-12-26, found at 98 s in Firefox): the player first drew all pictures between two refreshes. On a 60 Hz screen one picture in six is skipped, so at 11 ms per picture (five `flareparticles`) a refresh now and then took 2 pictures, came late, had 3 to 6 to draw next, up to 100 ms: 42 pictures/s. The Firefox profile showed optimised code of `drawSprite` in the slow pictures, no recompiling. `_goto` now draws only the picture shown; effects that only make a mesh for the next picture also run for the picture before.

## 3D renderer (2026-12-27)
Found by dumping the original's scene memory and filler calls picture by picture (`scene_dump.py`, `../tools/cmp-scene.mjs`; the camera record is valid only after 0x25cc0, i.e. at 0x2b3df, not at the entry of 0x2b21f).
Pipeline: 0xe3c7 -> 0x4fa0 (time, tracks) -> 0x2b21f (render): objects 0x5852a, faces 0x89078, bucket insert 0x720c, draw loop 0x2b7db. Causes of the old errors, largest first:
* **Beam sides** (0x2b874): corners listed v0 v1 shadow0 shadow1 (crossed), cut as a strip (0x612ac). The port had the uncrossed outline. Weight 7 for the face, 2 for the sides; shadow = v + (v - light)*9999 (0xb9001).
* **Clipping** in camera space, order near, left, right, top, bottom (0x60d90 / 0x8bb50); all corners projected again with float32 1/z and clamped to 0..W-0.5 / H-0.5 (0x589bc), for beams 1..W-1.4 / H-1.4 (0x28847); the clamped values stay in the shared corners.
* **Visibility** (0x8910f-0x8914b, `jns` = skip): (v0 - e).n >= 0 skips; for UNLW scenes e (camera record +0x78) is the position with reversed signs. A face with all corners outside one side is skipped too.
* **Corner order**: the LWV loader reverses the corners of each triangle. Object rotation of LightWave objects: Rz(bank) Rx(pitch) Ry(heading); the camera uses Ry Rx Rz.
* **Sorting**: faces of all objects in one list, key = top 20 bits of float32((z0+z1+z2)*2000) (0x895c8, 0x10d960), far to near, ties in file order.
* **Environment map**: 128 + 127*n (0xbac84), not 127.5. Shading mode 3 loads uv*255 per face (0x2a1c9).
* **Edge set-up** (0x613ee-0x61402, the same in 0x6f75c): for a flat bottom the x of the middle corner ends up as the height of the lower part. Kept. Edge, u and v stay in the register with 1.5*2^36 added, i.e. with 27 fraction bits.
* **Blending**: colour floor((c & ~3)*a/255), background floor(i*(1 - a*f32(1/255))). Read at 0x22e6d-0x23035 (section of 2026-12-27, afternoon).
* All three v equal: one or more v get -1 depending on which u are equal (0x27c63), and that stays in the corner.
* Buffers of 8 bit: the draw loop has no case for them (0x2bbdb), nothing is drawn.
`tools/raster-ref.json`: triangles of the demo with a checksum of the original filler's result (0x612fc, 0x6f75c called through `harness.py`).

## Random numbers, volumes, pictures (2026-12-27)
`event_dump.py` + `../tools/cmp-events.mjs` compare every event of a picture on its own (the port's buffer is replaced by the original's after each event), so an error is pinned to one effect.
* **deleteEvent** removes every event of that name (loop 0x4688-0x46e4): the script has two particle emitters called naz5, the port kept one.
* **rand()** (0x5153c) is one stream, state 1 at the start; `rand_trace.py` lists all callers of the demo: 0x387f1 (2 values at the start), 0x193e1 parasite (48 at pictures 5560 and 5593, into shared tables), 0x1ae51 / 0x1afbc particles
  (2000 at 6182, then 5 per rebirth, 11085 up to 7424), 0x8b538 blob textures (5000 after 13188 at picture 9445, 5000 after 18188 at 11598). The port draws the same counts at the same pictures (compared: both textures' positions in the stream).
  A reference run that leaps over pictures 6182-7424 gets other textures for echo6 and echo4: `golden_rate.py` now draws all of them.
* **JPEG**: the original's decoder differs from today's by up to 7 levels (tlo, tlo2) and 13 (envb): the PNGs now in `docs/assets` are its output, read from memory (`jpeg_dump.py`; envb.png from `scene_dump.py`, material +0x10). A JPEG texture stays in 32 bit, a palette one is cut to 6 bits per channel.
* **Flare textures**: the bytes of flare1/flare2 are palette indices and used as they are; the PNGs had lost them to the 6 bit palette. Now `flare1.idx`, `flare2.idx`.
* **Box scenes** (UEXP): corners are kept in the object's own axes (node matrix taken out), the volumes too (0x18de0: origin and step from the box at +0xbc). Vertical focal length = horizontal * (200/320) * (4/3) (camera +0x20, +0x24).
  Rotation (0x24c88): one key in the file plus an end key at frame 65534 with q = (0.76154 -0.64812 0 0.64812) in box2 and (0.69541 0.71861 0 -0.71861) in box3, read from memory, origin unknown; squad with an end tangent of zero, not normalised (0x23c50, 0x2e4bc).
* **displace247** (0x14c00, 0x14ee4): centre and distances in float32; normals rebuilt with the table 1/sqrt (0x5313e), so they are up to 1 % too long or short. Three corners of 3352 still differ by up to 0.004.
* **Camera of the UEXP scenes**: position and target tracks also get an end key at frame 65534 with the value of the last one, so they drift on after it (box3 at picture 8367: 0.05 units). Camera matrix then within 3e-8 of the original's (2e-3 before).
* **marchingcubes** empties its object at init: until the first run nothing is drawn (picture 7427). The box around the object (+0xbc) stays that of the file.
* **Reference runs that leap over pictures** are not the uninterrupted demo for what is summed up per run: echo6 and echo4 share a texture scroll (0xc8a2c) that stops at echo6's last run, and a leap ends up to 34 pictures before the deletion. `golden_rate.py` and `event_dump.py`
  now also draw the picture before every script group. Windows 24.0 and 25.0 had been compared with such a wrong reference (mean errors 8.3 and 17.5).

## Last differences (2026-12-27, afternoon)
* **The reference ran at the wrong FPU precision.** `emucore.py` set the control word to 0x37f (64 bit mantissa) after loading `state.bin`; the program itself loads 0x127f (word at 0xcdd80, `fldcw` 0x805ed): 53 bits. (Checked by booting with 0x37f and with 0: 0x127f both
  times at 0x7318, and the memory of the snapshot is the same byte for byte, so its tables are right.) The magic-number conversions depend on it: 1.5*2^36 leaves 16 fraction bits in the register, not 27 (fillers 0x612fc, 0x6f75c: edges, u and v); 1.5*2^60 rounds straight to
  256 (echo4 / echo6, 0x8985d); 1.5*2^44 straight to 1/256 (parasite). The port had copied the 64 bit behaviour. `raster_ref.py` makes `tools/raster-ref.json` again: 7 of 168 checksums changed.
* **At time 0 nothing is drawn** (0x520: `0 >= frame` skips 0x4e7c): the events of the first script group first run at picture 1, so `Frame` of the fade counts from there. A scene's clock however starts at addEvent (0xe3a3), at 0. The recorder also called its first picture 0; it is picture 1.
* `golden_rate.py` and `event_dump.py`: exact rate 25175000/359200 (not 70.0863), every picture from 9443 to 13210 drawn (the turn and texture scroll of echo6 / echo4 add up in float32), checkpoints (`CKOUT=k:prefix`, `CKIN=file`).
* **Scenes in the original's float32 steps** (`docs/js/fx/3d/matrix.js`, `anim.js`): keys of LightWave scenes 0x26534 (double), matrices 0x2d5ec / 0x2d6ac / 0x2d76c, products 0x2d374 / 0x2d4ac (every partial sum stored), object 0x268b8, camera 0x26b08, inverse 0x2daec; tracks of
  3D Studio scenes 0x25578 (tangents stored per key), camera 0x25cc0 (powers rounded) and objects 0x25970 (not rounded); corners of those files into object space by the inverse matrix 0x1f802; corner sums in the order of 0x89178; normals 0x5dbb0 (face normals stored first, then
  times 1/length). `cmp-scene.mjs`: camera, corners and normals bit-equal at pictures 20, 169, 664, 687, 1279, 1292, 1304, 7500, 8001. This also made volumesprites equal (197, then 24 pixels at 17775: its corners go through the same matrix). `flares.js` had its own reader of
  smoke.exp with other formulas; it now takes light and camera from the scene.
* **Texture gradients of a flat triangle** (first edge lower than 0.0225): 0x6f9b6 solves the plane over the width instead of the height and draws; the port gave up where the third corner was level too (row 0 of picture 169).
* **radialblur reads one byte behind the picture**: with the centre at x = 320 the seam (0x70d5) and the sampler use the bytes after SCREEN8, the heap's end mark ff ff ff ff (seen in three memory snapshots); picture 1279.
* **Blend tables**: 0x22e6d - 0x23035: w = f32(opacity * (1/255)), background trunc(i * (1 - w)), colour trunc(c6 * f32(w * 4)). The old formula (f32(1/255) first) gave the same tables for the weights used; for all weights 1-255 it is wrong in 255 of 65280 entries.
* **Blit 32 to 8 bit**: 0xac5c5 / 0xac627: (b >> 2) + (g >> 1) + (r >> 2), as fitted before.
* **reebok** adds up its six phases per picture in float32: a reference that leaps after 13211 shows 1 to 8 other pixels per picture. `golden_rate.py` draws every picture from 9443 on now.
* **Not reproduced**: a sprite whose upper edge rounds onto a row centre reads texture row 255, behind the 128 x 128 texture (page at 0x1f55790, pointer patched into 0x5996a): heap bookkeeping, addresses included. Pictures 6242 (51 pixels), 6315 (610 after the blur), 16529 (5).
* **Projection of extra corners and sprites** (0x588d8): x*zoom is stored as float32 before it is multiplied by 1/z; the object's own corners (0x89206) are not. Beams of picture 69, volumesprites of window 34.30.
* **displace247 and its normals**: distance = sqrt(y*f32(y) + f32(x)^2 + z*f32(z)) (0x14ec9), squared length of a face normal summed x, z, y (0x531bd): window 28.30.
* With `HASH=file` `golden_rate.py` writes the CRC of every picture, `../tools/cmp-hash.mjs` compares them.
* **Pictures changed against 9666a3a** (CRC of all 18335, both played from the start in node): 9723; per 1000 pictures from: 0: 981, 1000: 997, 2000: 851, 3000: 606, 4000: 1000, 5000: 502, 6000: 429, 7000: 787, 8000: 402, 9000: 51, 10000: 77, 11000: 225, 12000: 399, 13000: 485, 14000: 677, 15000: 0, 16000: 340, 17000: 914, 18000: 0.
* **Measured after all changes**: table 2877/2880 exact, fresh windows 61 of 63 fully exact (2.3 s: leaping recorder; 89.0 s: picture 6242), test-raster 0 of 168, seektest 0 of 506 jumps, carry.bin unchanged by the last corrections.
* **Whole demo compared** (after this session, `HASH=` in seven stretches from `CKOUT=2852,6098,9412,11300,13211` and 14542, about 4 pictures/s each): 18306 of 18323 equal, the 17 others are listed in the README. 11 of them lie in 6242-7365 (flare particles), 6 in 16529-17824.

## The 17 pictures that differ: rows behind the sprite texture (2026-12-27, evening)
* Method: a leaping run of the original (`golden_rate.py` with one window per picture and a hook in its `present`) that saves the 64 KB texture page the blitter used, i.e. the pointer patched into 0x5996a (flares, page 0x1f55790) or 0x5910e (volumesprites, page 0x1ff8098: a different page with
  the same 128 x 128 texels and the same palette, 0x5911c, as the port's). Then the port in a scratch copy with rows 128 to 255 of that page put in: **17 of 17 pictures have the CRC of the uninterrupted recording**, 0 of 17 without. Texels 0-127 x 0-127: 0 differ.
  (With the flares' page the six volumesprites pictures do not become equal: the row behind their own page is another one.)
* Counted in the port: 26 pictures have a sprite row above 127. Nine of them are equal all the same (6905 6949 7029 7062 7124 17126 18106 18239 18302), the other 17 are the list. 23 more pictures have a column above 127; all of them are equal.
* Sprite and row, as screen row <- texture row: flareparticles 6242 92<-255, 6315 135<-255, 6386 192<-128, 6464 44<-255, 6496 47<-255, 6604 54<-255, 6695 107<-128, 6945 176<-128, 7238 119<-128, 7265 135<-128, 7365 153<-128;
  volumesprites 16529 74<-255, 17041 43<-128, 17241 61<-128, 17318 184<-255, 17511 119<-255, 17824 140<-255. One sprite each.
* What is there: behind the flares' page block headers (78 56 34 12 marks), pointers and the names FLARE1.UNR and ECHO.PNG; behind the volumesprites' page a header and the texels of the next picture. Addresses included, so it depends on the load address: documented, not shipped.
* No picture code changed.

## Music where the picture is, and a wrong row table (2026-12-27, evening)
* Player: `docs/js/playclock.js` + `setPosAt` (same files as in the other ports) instead of `setPos` and a picture clock running up to 10 % off. Numbers in the README, `node tools/musictest.mjs`. From the first moment after a jump (0.25 s recorded, no pause first; busy machine, two runs): new -6.9 to +1.4 ms, old -20.8 to +79.7.
* **Row table wrong**: `xmtime.js` skips 4 bytes in a cell without the packing flag (the note byte is already read: instrument and volume are 2). D00 is at order 0 row 47 and order 1 row 37 (and order 8 row 15), the walker finds 45, 36 and 15. libopenmpt played in node against the table: +122.7 ms at 0:47, +242.7 at 1:0,
  +362.7 from 2:0 to the end; with `q += 2` 2.7 ms at every one of 2214 rows (one block of 128 samples). `xm_times.json` comes from the same walker (order 34 row 30 at 253.56 in both).
* Checked against `73_million_seconds.mpg`: onsets of its sound matched to a rendering of the module, changes of its mean brightness to the port's, stretches of 18 s from 2 to 236 s: picture minus sound 0.340 to 0.440 s in 13 of 14 (the 14th, from 74 s: sound not found, 1.965). The sound's likeness is low (0.06 to 0.28) but its delay grows evenly from 0.53 to 0.80 s; the picture's is 0.18 to 0.99.
* Not corrected in this session; corrected in the next one, below.

## Row table corrected, whole demo recorded again (2026-12-27, night)
* `docs/js/xmtime.js`: `q += 2`. `xm_times.json` now written by `../tools/mktimes.mjs` from the same walker (no second copy of it in `re/` or `tools/`); `../tools/rowtest.mjs` compares with libopenmpt, 32 samples at a time: 2214 of 2214 rows and the end, 0.00 ms; with `q += 4` it fails (2211 rows).
  Order 1 starts at 5.76 s (was 5.52), order 2 at 10.32 (9.96), TheEnd at 261.96 (261.60): last picture 18359 (18334).
* **All picture numbers in the sections above are on the old table.** From order 2 on a script event is now 25 or 26 pictures later (0.36 s = 25.23 pictures), so old picture k corresponds to about k + 25, not to exactly one picture.
* Nothing else had been fitted to the old table: no picture or time constants in `docs/js`, chapters, seek bar and end come from the table. The stretches `golden_rate.py` must not leap over were picture numbers; they are now worked out from the script's rows (`HOLD`), also in `rand_trace.py`.
* Recording (`HASH=`, 25175000/359200): leaping runs saved states at 657, 1262, 1683, 2221, 2877, 6123, 9437; 9437 to 13246 without a leap saved 13238; from there 14567 and 14853; 16468 from the continuation. Continuations: 1-667, 657-1271, 1262-1691, 1683-2232, 2221-2885, 2877-6136, 6123-9447, 9437-13246, 13238-14577, 14567-14861, 14853-16477, 16468-18359.
  First pictures after a leap that differ from the stretch before: 657-685, 1262-1268, 1683-1692 (probably the 8 bit lowpass and its hysteresis; not traced). Pictures 668-685 and 1692 were recorded again in windows from 517 and 1561 (`golden_rate.py` 7.4:180, 22.3:150). All other overlaps equal.
* **Result: 18347 of 18359 pictures equal** (`../tools/cmp-hash.mjs` on the merged file). Not equal: 6477 6516 6647 7043 7053 (flareparticles), 17066 17098 17343 17355 17474 17849 17892 (volumesprites). The old list of 17 is gone because the pictures now fall on other moments; the cause is the same,
  checked with the pages of the original's memory (0x5996a, 0x5910e): 5 of 5 and 7 of 7 have the original's checksum with rows 128-255 put in, 0 of 12 without; 0 texels of the texture itself differ.
* `PAGE=5996a|5910e` of `golden_rate.py` saves the texture page the sprite blitter used, `../tools/heaptest.mjs` puts its rows 128-255 into the port for one picture at a time.
* Video (`73_million_seconds.mpg`), same method as above: picture minus sound -0.030 to +0.085 s in 13 of 14 stretches (sound not found from 74 s, as before).
