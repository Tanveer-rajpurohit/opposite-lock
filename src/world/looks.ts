import type { LayerSpec } from '../render/surfaces'
import type { MapId } from '../sim/places'

type RGB = readonly [number, number, number]

/** What fills the air close to the camera */
export type Weather = 'snow' | 'leaves' | 'dust' | 'spray'
export interface Look {
  name: string
  line: string
  /** Direction towards the sun: heading in degrees left of the road's general direction, and height */
  sun: { turn: number; up: number; colour: RGB }
  zenith: RGB
  horizon: RGB
  glow: RGB
  bounce: RGB
  /** Coverage, scale, softness, brightness */
  clouds: readonly [number, number, number, number]
  stars: number
  /** Air: colour towards and away from the sun, density per metre, height it thins out over */
  haze: { sun: RGB; far: RGB; density: number; height: number; shafts: number }
  /** Brightness, contrast, saturation, warmth */
  grade: { exposure: number; contrast: number; saturation: number; shadows: RGB; lights: RGB }
  bloom: number
  /** Road, ground, cliff, extra */
  layers: readonly [LayerSpec, LayerSpec, LayerSpec, LayerSpec]
  /** Metres covered by one tile of each layer */
  tile: readonly [number, number, number, number]
  /** How much light passes through the ground (snow), and its colour */
  soft: { amount: number; colour: RGB }
  glints: number
  /** Colour under worn tracks */
  worn: RGB
  /** How deep tyres press in, off and on the road, metres */
  press: readonly [number, number]
  /** Share of the road covered by puddles */
  puddles: number
  wet: number
  mirror: boolean
  water?: { deep: RGB; shallow: RGB; waves: number }
  lamps: number
  weather: Weather
  /** Colour of what the tyres throw up */
  spray: RGB
  /** How thick it hangs: powder and dust linger, water is thin */
  thick: number
  /** How fast dirt builds up on the paint, and its colour */
  dirt: { colour: RGB; rate: number; snow: number }
  tree: {
    kind: 'pine' | 'broadleaf' | 'shrub' | 'basalt'
    leaf: readonly [RGB, RGB]
    bark: RGB
    snow: number
  }
  tuft: { dry: RGB; tip: RGB; height: number }
  rock: { colour: RGB; cap: RGB; capped: number }
  /** Interface accent */
  accent: string
}

export const LOOKS: Record<MapId, Look> = {
  whitepine: {
    name: 'Whitepine',
    line: 'Gold winter morning, packed snow.',
    sun: { turn: -24, up: 15, colour: [6.6, 4.55, 2.75] },
    zenith: [0.26, 0.42, 0.78],
    horizon: [0.78, 0.78, 0.84],
    glow: [1.7, 1.0, 0.48],
    bounce: [0.52, 0.5, 0.52],
    clouds: [0.46, 1, 0.5, 1.05],
    stars: 0,
    haze: {
      sun: [1.35, 0.98, 0.66],
      far: [0.5, 0.6, 0.78],
      density: 0.00062,
      height: 90,
      shafts: 1,
    },
    grade: {
      exposure: 0.68,
      contrast: 1.1,
      saturation: 1.06,
      shadows: [0.97, 1, 1.06],
      lights: [1.03, 1, 0.95],
    },
    bloom: 0.1,
    layers: [
      { kind: 'packedSnow', tint: ['#b9c0c9', '#e6e9ee', '#f4f5f7'], relief: 1.5 },
      { kind: 'powder', tint: ['#d9dee6', '#f1f3f6', '#fafbfc'], relief: 1.7 },
      { kind: 'rock', tint: ['#24262a', '#5a5a5c', '#77736e'], relief: 2.6 },
      { kind: 'gravel', tint: ['#1f1a17', '#463b32', '#6a5d51'], relief: 1.3 },
    ],
    tile: [5, 9, 15, 1.7],
    soft: { amount: 0.8, colour: [0.72, 0.86, 1] },
    glints: 1,
    worn: [0.085, 0.066, 0.054],
    press: [0.2, 0.035],
    puddles: 0,
    wet: 0,
    mirror: false,
    lamps: 0,
    weather: 'snow',
    spray: [0.93, 0.95, 1],
    thick: 1,
    dirt: { colour: [0.86, 0.88, 0.92], rate: 1, snow: 1 },
    tree: {
      kind: 'pine',
      leaf: [
        [0.022, 0.042, 0.026],
        [0.06, 0.082, 0.04],
      ],
      bark: [0.085, 0.06, 0.045],
      snow: 0.5,
    },
    tuft: { dry: [0.32, 0.22, 0.12], tip: [0.62, 0.48, 0.3], height: 0.55 },
    rock: { colour: [0.13, 0.125, 0.125], cap: [0.88, 0.9, 0.94], capped: 0.85 },
    accent: '#ff7a3c',
  },
  rainwood: {
    name: 'Rainwood',
    line: 'Autumn forest, sun after the rain.',
    sun: { turn: 34, up: 21, colour: [6.2, 4.5, 2.7] },
    zenith: [0.2, 0.3, 0.42],
    horizon: [0.72, 0.68, 0.58],
    glow: [1.7, 1.15, 0.6],
    bounce: [0.14, 0.1, 0.06],
    clouds: [0.6, 1.3, 0.45, 0.95],
    stars: 0,
    haze: {
      sun: [1.35, 1, 0.62],
      far: [0.42, 0.47, 0.5],
      density: 0.0019,
      height: 60,
      shafts: 1.5,
    },
    grade: {
      exposure: 0.92,
      contrast: 1.1,
      saturation: 1.1,
      shadows: [0.96, 1.01, 1.03],
      lights: [1.04, 1, 0.93],
    },
    bloom: 0.11,
    layers: [
      { kind: 'asphalt', tint: ['#1b1c1e', '#3b3b3d', '#6b6864'], relief: 0.9 },
      { kind: 'litter', tint: ['#1d130b', '#8a4a12', '#d08a1c'], relief: 1.5 },
      { kind: 'rock', tint: ['#20221f', '#4b4c46', '#5f6a48'], relief: 2.4 },
      { kind: 'moss', tint: ['#141c09', '#3d4d17', '#6c7429'], relief: 1.6 },
    ],
    tile: [4, 3.2, 13, 5],
    soft: { amount: 0.1, colour: [0.9, 0.7, 0.3] },
    glints: 0,
    worn: [0.02, 0.02, 0.022],
    press: [0.07, 0],
    puddles: 0.55,
    wet: 0.9,
    mirror: true,
    water: { deep: [0.012, 0.03, 0.034], shallow: [0.07, 0.085, 0.05], waves: 0.4 },
    lamps: 0,
    weather: 'leaves',
    spray: [0.62, 0.66, 0.7],
    thick: 0.34,
    dirt: { colour: [0.13, 0.095, 0.062], rate: 0.6, snow: 0 },
    tree: {
      kind: 'broadleaf',
      leaf: [
        [0.42, 0.085, 0.014],
        [0.6, 0.36, 0.05],
      ],
      bark: [0.1, 0.085, 0.07],
      snow: 0,
    },
    tuft: { dry: [0.13, 0.16, 0.035], tip: [0.5, 0.42, 0.12], height: 0.6 },
    rock: { colour: [0.14, 0.14, 0.13], cap: [0.1, 0.14, 0.035], capped: 0.6 },
    accent: '#f0a02c',
  },
  redstone: {
    name: 'Redstone',
    line: 'Canyon heat, late in the day.',
    sun: { turn: 62, up: 27, colour: [7.4, 5.7, 3.9] },
    zenith: [0.1, 0.27, 0.66],
    horizon: [0.5, 0.58, 0.7],
    glow: [1.2, 0.85, 0.5],
    bounce: [0.33, 0.2, 0.14],
    clouds: [0.33, 0.8, 0.6, 1.1],
    stars: 0,
    haze: {
      sun: [1.15, 0.85, 0.6],
      far: [0.52, 0.5, 0.54],
      density: 0.0006,
      height: 130,
      shafts: 0.7,
    },
    grade: {
      exposure: 0.74,
      contrast: 1.12,
      saturation: 0.98,
      shadows: [0.98, 0.99, 1.04],
      lights: [1.04, 1, 0.94],
    },
    bloom: 0.08,
    layers: [
      { kind: 'gravel', tint: ['#8d6c57', '#b8977f', '#d2b8a2'], relief: 0.8 },
      { kind: 'dune', tint: ['#74412c', '#a46e50', '#c0906c'], relief: 1.5 },
      { kind: 'strata', tint: ['#6b3a29', '#a3664a', '#c9987a'], relief: 2.4 },
      { kind: 'gravel', tint: ['#5c3b2b', '#8c6148', '#b38d72'], relief: 2 },
    ],
    tile: [4.5, 7, 26, 5],
    soft: { amount: 0.06, colour: [1, 0.6, 0.35] },
    glints: 0.1,
    worn: [0.44, 0.29, 0.2],
    press: [0.09, 0.02],
    puddles: 0,
    wet: 0,
    mirror: false,
    lamps: 0,
    weather: 'dust',
    spray: [0.72, 0.52, 0.39],
    thick: 1.05,
    dirt: { colour: [0.52, 0.27, 0.155], rate: 0.9, snow: 0 },
    tree: {
      kind: 'shrub',
      leaf: [
        [0.085, 0.1, 0.045],
        [0.2, 0.2, 0.095],
      ],
      bark: [0.2, 0.15, 0.11],
      snow: 0,
    },
    tuft: { dry: [0.36, 0.25, 0.1], tip: [0.72, 0.56, 0.3], height: 0.5 },
    rock: { colour: [0.33, 0.17, 0.11], cap: [0.5, 0.31, 0.21], capped: 0.5 },
    accent: '#ff5a36',
  },
  blacksand: {
    name: 'Blacksand',
    line: 'Blue dusk by the sea, lamps on.',
    sun: { turn: -20, up: 5, colour: [0.8, 0.33, 0.2] },
    zenith: [0.035, 0.07, 0.17],
    horizon: [0.24, 0.25, 0.34],
    glow: [0.42, 0.15, 0.09],
    bounce: [0.025, 0.03, 0.036],
    clouds: [0.52, 1.1, 0.55, 0.8],
    stars: 0.8,
    haze: {
      sun: [0.26, 0.15, 0.13],
      far: [0.075, 0.105, 0.17],
      density: 0.0019,
      height: 34,
      shafts: 0.9,
    },
    grade: {
      exposure: 1.75,
      contrast: 1.08,
      saturation: 1.12,
      shadows: [0.93, 1, 1.1],
      lights: [1.05, 1, 0.93],
    },
    bloom: 0.15,
    layers: [
      { kind: 'blackSand', tint: ['#141517', '#2a2b2e', '#4a4a4b'], relief: 1.2 },
      { kind: 'blackSand', tint: ['#101113', '#242528', '#3c3d40'], relief: 1.5 },
      { kind: 'rock', tint: ['#0e0f12', '#2a2b2f', '#44444a'], relief: 3 },
      { kind: 'moss', tint: ['#161c10', '#39441f', '#5f6a34'], relief: 2 },
    ],
    tile: [4, 6, 12, 5],
    soft: { amount: 0.02, colour: [0.5, 0.6, 0.7] },
    glints: 0.25,
    worn: [0.018, 0.019, 0.022],
    press: [0.09, 0.022],
    puddles: 0.4,
    wet: 0.7,
    mirror: true,
    water: { deep: [0.006, 0.016, 0.026], shallow: [0.02, 0.05, 0.06], waves: 1 },
    lamps: 1,
    weather: 'spray',
    spray: [0.3, 0.33, 0.37],
    thick: 0.5,
    dirt: { colour: [0.045, 0.042, 0.04], rate: 0.8, snow: 0 },
    tree: {
      kind: 'basalt',
      leaf: [
        [0.045, 0.047, 0.052],
        [0.09, 0.092, 0.1],
      ],
      bark: [0.05, 0.05, 0.055],
      snow: 0,
    },
    tuft: { dry: [0.14, 0.15, 0.06], tip: [0.45, 0.42, 0.24], height: 0.62 },
    rock: { colour: [0.05, 0.052, 0.058], cap: [0.13, 0.17, 0.05], capped: 0.55 },
    accent: '#7fb4ff',
  },
}
