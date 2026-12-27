# Opposite Lock

A photoreal rally game in your browser. Four places, eight roads, four cars, three rivals who want
the same corner as you.

**[Play it now](https://opposite-lock-weld.vercel.app/)**, nothing to install.

![An orange rally car on a snow road at sunrise, a yellow car alongside](docs/whitepine.jpg)

"Opposite lock" is steering against a slide. You will be doing it all race.

Built with **Claude Opus 5.6** in Claude Code. Every texture, sound, tree, mountain and car is made
by code in this repository. Nothing was scanned, bought or downloaded except one open font.

## Four places

| | |
|---|---|
| ![Snow road through pines](docs/ridge.jpg) | ![Wet road under autumn trees, reflected in puddles](docs/rainwood.jpg) |
| **Whitepine.** Gold winter morning, packed snow. | **Rainwood.** Autumn forest, sun after the rain. |
| ![Racing between red canyon walls](docs/redstone.jpg) | ![Dusk by the sea with headlights on](docs/blacksand.jpg) |
| **Redstone.** Canyon heat, late in the day. | **Blacksand.** Blue dusk by the sea, lamps on. |

Each place has two roads: a fast one, and a longer one full of bends. Each has its own grip.

## Four cars

Pick one by its door number. The other three race you.

| Number | Car | Feel |
|---|---|---|
| 56 | Hatch | Balanced and easy to trust |
| 12 | Coupe | Fastest on a straight, slides wide |
| 31 | Wedge | Quick off the line, sharp to turn |
| 88 | Saloon | Most grip, happy off the road |

![The menu: place, road, car number and rivals beside the green wedge](docs/menu.jpg)

## Play

The quickest way is the [live game](https://opposite-lock-weld.vercel.app/). To run it yourself, you
need Node 22, [pnpm](https://pnpm.io) and a browser with WebGL2. It was tested in Chrome on
Windows.

```bash
git clone https://github.com/Tanveer-rajpurohit/opposite-lock.git
cd opposite-lock
pnpm install
pnpm dev
```

Then open http://localhost:5190.

| Action | Keyboard | Gamepad |
|---|---|---|
| Drive / brake | W S or up and down | Right / left trigger |
| Steer | A D or left and right | Left stick |
| Slide (handbrake) | Space | A |
| Camera | C | Y |
| Back to the road | R | B |
| Pause | Esc or P | Start |
| Mute | M | |

On a phone the car drives itself forward: drag to steer, and use the Brake and Slide buttons.

**Two tips.** Tap Space as you turn in, then steer against the slide and stay on the power. Sit right
behind a rival on a straight and the hole they punch in the air will pull you along.

| | |
|---|---|
| ![The view over a yellow bonnet with number 88](docs/bonnet.jpg) | <img src="docs/phone.jpg" alt="The snow road on a tall phone screen" width="300"> |

## How it works

- **The land comes from a seed.** Hills are shaped first, then both roads are pressed into them,
  smoothed until they can be driven.
- **Tyre marks are a list, not a picture.** Every mark of the race is kept and redrawn around the
  camera, so nothing fades, and a rival's ruts are waiting when you get there.
- **Rivals have your pedals.** They use the same car rules as you, follow the quickest line through
  the road, and their engines never beat yours.
- **Races run without a screen.** The race knows nothing about graphics, so the tests drive all eight
  roads from start to finish in seconds, with rivals and with a simulated keyboard player.

| Effect | Where to see it |
|---|---|
| Generated normal, roughness and occlusion maps | Every road, rock and field |
| HDR sky that lights and reflects in the paint | All places |
| Three soft shadow maps, plus hill shadows | Under the pines |
| Planar reflections | Rainwood and Blacksand puddles and water |
| Light through snow and leaves | Whitepine shadows, Rainwood leaves against the sun |
| Volumetric light | Sun shafts, headlight beams |
| Particles | Snow, dust, water, leaves, exhaust |
| Motion blur, bloom, film grade | At speed. The cars stay sharp |

### Speed

Graphics card time per frame at 1920x1080 on High, on a laptop RTX 2050, measured while racing on
2026-12-27. 60 frames a second allows 16.7 ms.

| Place | Typical | Slowest 5% |
|---|---|---|
| Whitepine | 9.9 ms | 10.5 ms |
| Rainwood | 14.2 ms | 15.8 ms |
| Redstone | 7.5 ms | 7.9 ms |
| Blacksand | 8.0 ms | 8.3 ms |

The whole game is a download of about 1.1 MB. Picture quality drops by itself on slower machines. Trees and rocks close enough to hit are always drawn.

## Work on it

```bash
pnpm test        # 92 unit tests, including full races
pnpm e2e         # builds, then plays the game in Chrome
pnpm lint
pnpm build
```

The cars are rebuilt with Blender 5.3:

```bash
blender -b --factory-startup -P blender/build_cars.py -- . --preview
```

[SPEC.md](SPEC.md) holds the goals and how each is checked. [DESIGN.md](DESIGN.md) holds the look.

| Folder | What is in it |
|---|---|
| `src/sim` | Land, roads, car, rivals, race rules. No graphics |
| `src/render` | Light, shadows, tyre marks, spray, film look |
| `src/world` | Ground, sky, plants, and the look of each place |
| `src/car`, `blender` | Car pictures and the script that models them |
| `src/ui` | Menu, readout, settings |

## Credits

[three.js](https://threejs.org) (MIT). [Barlow](https://github.com/jpt/barlow) by Jeremy Tribby (SIL
Open Font License, copy in `src/fonts`). The cars are original designs and stand for no real maker.
