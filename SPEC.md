# OPPOSITE LOCK

A browser rally game with the photoreal look of the snow-rally reel. You against
three rivals, wheel to wheel, with a low sun, deep snow and dirt on the paint.
"Opposite lock" is steering against a slide, which is what you do all race.

Status: **approved and built 2026-12-27**.

## What the research changed

| Finding | Decision |
|---|---|
| Other Opus-built rally games lean on downloaded scans (26 to 67 MB) and one runs at about 70 fps on an RTX 5090. | Everything is generated or built by our own Blender script. Target under 10 MB and 60 fps on an RTX 2050. |
| *Snowflow*, the best browser snow found, gets its look from lighting: wrapped light, blue light bleeding through shadows, wind ripples, glints, and tracks that last. | Same recipe for our snow, with a trail map around the player so all four cars leave real ruts. |
| *Drift King* gives tyres more force the deeper the slide, so slides can be held instead of ending in a spin. | Same idea, plus a light steering assist. Slides are easy to start and always recoverable. |
| Players notice rivals that teleport or speed up unfairly. | Rivals drive the same car physics as you. Catch-up is a small power change with a hard limit, and it is tested. |
| One rally build flashed black because a single bad pixel spread through the blur. | Bad values are clamped before any blur. |

## Maps, two routes each (8 races)

Four kinds of land, not one terrain recoloured. Each has its own grip.

| Map | Light | Land | Route 1 | Route 2 |
|---|---|---|---|---|
| **Whitepine** (the reel) | Gold winter morning | Snow, pines, white peaks | Valley road, fast | Ridge pass, hairpins |
| **Rainwood** | Sun after rain | Autumn forest, wet road, puddles | Lakeside | Forest climb |
| **Redstone** | Hot late afternoon | Canyon, mesas, dust | Canyon floor | Mesa rim, jumps |
| **Blacksand** | Blue dusk, headlights | Black sand, moss, sea fog | Coast run | Crater road |

## Cars

Four original designs, no real brands. You pick one, the other three race you.
They differ in look and in feel.

| Car | Shape | Feel |
|---|---|---|
| **No. 56** orange | 80s box hatch, tall wing (the reel's car) | Balanced |
| **No. 12** white and blue | Long coupe | Fastest, slides wide |
| **No. 31** green | Short, wide-arched mid-engine | Sharp, nervous |
| **No. 88** yellow | Saloon with roof lamps | Most grip, slower |

## Your list from the reel, and where each one goes

| Item | Where it shows |
|---|---|
| Procedural noise | Land, snow drifts, rock, clouds, dirt on cars |
| Normal, roughness, AO maps | Every ground, rock and car surface |
| HDR sky | One generated sky per map, which also lights the cars |
| Soft shadows | Near and far shadow maps with soft edges |
| Planar reflection | Wet road, puddles and lake in Rainwood, wet sand in Blacksand |
| Subsurface scattering | Snow shadows, sunlit pine and leaf edges |
| Particles | Snow spray, dust, water, falling snow, leaves, exhaust |
| Volumetric light | Sun shafts through trees and spray, headlight beams |
| Motion blur | Per pixel from camera speed. The car stays sharp |
| Colour grade | Filmic tone, bloom, one grade per map |

"One car left" is read as reel caption text, not a feature.

## Goals

- [x] **G1 Start fast.** Pick map, route and car, then race. Choices are
      remembered. Check: e2e `start.spec.ts`.
- [x] **G2 Driving feels good.** Grip, slides, handbrake, jumps, off-road drag,
      with keyboard, gamepad and touch. Same result at 30 and 144 fps.
      Check: unit `car.test.ts`, plus a driven browser check.
- [x] **G3 Four cars.** Detailed models with turning wheels, brake lights and
      dirt that builds up. Each measurably different. Check: unit `car.test.ts`,
      screenshots of all four.
- [x] **G4 Eight routes.** Every route can be finished, and both routes on a map
      are clearly different. Check: unit `routes.test.ts` (slope, width, no
      overlap, trees clear of the road); e2e loads all eight.
- [x] **G5 Real rivals.** Three rivals finish every route, overtake, avoid
      contact and can be beaten or can beat you. Three difficulty levels.
      Check: unit `rivals.test.ts` simulates full races on all eight.
- [x] **G6 A full race.** Countdown, position, progress, speed, wrong-way
      warning, reset to road, finish, results, saved best times.
      Check: unit `race.test.ts`, e2e `race.spec.ts`.
- [x] **G7 The look.** Whitepine stands beside the three reel frames, and every
      item in the table above can be seen. Check: side-by-side screenshots.
- [x] **G8 Tracks and spray.** All cars leave ruts that stay and throw up the
      right material for the ground. Check: e2e `tracks.spec.ts`, screenshots.
- [x] **G9 Three cameras.** Chase, far chase and bonnet. Check: e2e `camera.spec.ts`.
- [ ] **G10 Sound.** Engine with gears, tyres per surface, wind, impacts, all
      synthesised, with volume and mute. Check: e2e, then your ears.
      The e2e test listens to the output: it rises with revs and mutes. Still
      open: nobody has listened to it by ear yet.
- [x] **G11 Runs well.** 60 fps at 1080p on the RTX 2050. Quality steps down by
      itself on weaker machines. Check: measured frame times on all four maps.
      GPU time at 1920x1080, High, 95% of frames under: Whitepine 10.5 ms,
      Rainwood 15.8, Redstone 7.9, Blacksand 8.3. Budget 16.7.
- [x] **G12 Finished edges.** Pause, restart, settings, reduced motion, phone
      layout, clear message without WebGL2, no console errors.
      Check: e2e `shell.spec.ts` at desktop and phone width.
- [x] **G13 Reviewed and public.** A fresh agent compares the code with this file
      and gaps are fixed. Then a public GitHub repo on `main` with README and
      screenshots.

## Edge cases

Losing window focus pauses. Getting lost, sinking or getting stuck puts you back
on the road. Cars never roll over: that ends the fun without adding any. Rivals that get stuck do the same. Blocked storage still lets you
play. A lost graphics context offers a reload.

## Technology

| Option | For | Against |
|---|---|---|
| **three.js on WebGL2 + TypeScript (chosen)** | Works in nearly every browser, same tools as Low Sun, I control every pass | I write the reflection, light shafts and motion blur myself |
| three.js on WebGPU | Ready-made motion blur, light shafts, temporal smoothing | Users still report slower scenes with many objects and slow first load; weaker phone support |
| Unity or Godot web export | Editor and physics included | Heavy download, less control of the look |

Physics is our own small car model, not a library: rivals need to run whole races
quickly inside tests, and the feel needs direct tuning.

### Packages (same list as Low Sun)

| Package | Why |
|---|---|
| `three` | 3D rendering, the only package shipped to players |
| `@types/three`, `typescript` | Type checking |
| `vite` | Dev server and build |
| `vitest` | Unit tests |
| `@playwright/test` | Browser tests with the installed Chrome |
| `@biomejs/biome` | Lint and formatting |

Cars and trees are built by script in the installed Blender 5.3. One open-licence
font is stored in the project with its licence.

## Out of scope

Online multiplayer, accounts, leaderboards, car upgrades, crash deformation, real
car brands, and copying the reel's own files.
