# Opposite Lock: design

**Direction:** a road book open beside a car on the start line. The world is the picture, and
everything the player chooses is on one opaque page next to it.

- **Subject to interface.** Three things exist only because this is rallying: routes are drawn from
  their real shape, cars are chosen by the number panel on their doors, and results read as a time card.
- **While driving** the page is gone. What is left is the reel's readout: place, twelve rev lights
  (six white, three amber, three red), speed. A small route trace shows where all four cars are.
- **Type:** Barlow (SIL OFL, in `public/fonts`). It was drawn from Californian number plates and
  highway signs, and the same face is painted on the cars, gates and bend boards.
- **Scale:** 14, 18, 24, 32, 56, 120 px, about 1.333, because the page is dense. 4 px spacing grid.
- **Colour:** page `#eef0f1`, ink `#15171b`, soft ink `#555c66`, line `#cdd2d6`. One accent, taken
  from the place on screen, used for the start button and the player's own mark only.
- **Shape:** square corners, like a number panel. No shadow, glass or glow on the page.
- **Motion:** the picture fades through ink when the place changes (300 ms). Controls change colour in
  120 ms and press down 1 px. The countdown is the only large movement. Reduced motion: no camera
  sway or shake, no motion blur, no slow turn round the car.
- **Text over the world** is white with a tight dark edge, as in the reel, and never smaller than 14 px.
- **References:** the snow-rally reel (readout, framing), printed rally road books and time cards
  (route drawings, rows), *Low Sun* (one page beside the picture).
- **Chosen over the default:** no grid of map cards and no dark neon garage.

| Element | Rule |
|---|---|
| Text on the page | ink 15.6:1, soft ink 6:1 |
| Selected | solid ink with page-coloured text |
| Focus | 2 px ink outline, 2 px gap |
| Touch | 44 px at least |
