import { lerp, smoothstep } from '../core/math'
import type { LandDef } from './land'

export const MAP_IDS = ['whitepine', 'rainwood', 'redstone', 'blacksand'] as const
export type MapId = (typeof MAP_IDS)[number]

/** How a surface treats a tyre */
export interface Surface {
  /** Sideways and driving grip, 1 is dry gravel */
  grip: number
  /** Slowing force per metre per second */
  drag: number
}
export interface Place extends LandDef {
  road: Surface
  rough: Surface
}

const RED_WALL = 74
/** Distance to the closer road, rounded off where both are equally far so no crease shows. */
const nearer = (a: number, b: number) => {
  const m = Math.min(a, b)
  return m - 60 * Math.log(1 + Math.exp((m - Math.max(a, b)) / 60))
}

/** The four places: land, roads and grip. How they look lives in world/looks.ts. */
export const PLACES: Record<MapId, Place> = {
  whitepine: {
    seed: 56,
    lumps: 0.75,
    bank: 0.38,
    crests: 0.85,
    grade: 0.13,
    road: { grip: 0.86, drag: 0.012 },
    rough: { grip: 0.72, drag: 0.3 },
    routes: [
      {
        id: 'valley',
        name: 'Valley road',
        line: 'Wide and fast between the pines.',
        half: 5.6,
        points: [
          [-150, -1560],
          [-165, -1330],
          [-60, -1080],
          [90, -860],
          [60, -610],
          [-130, -430],
          [-270, -200],
          [-190, 60],
          [30, 240],
          [130, 470],
          [40, 730],
          [-150, 900],
          [-230, 1140],
          [-120, 1390],
          [-30, 1620],
        ],
      },
      {
        id: 'ridge',
        name: 'Ridge pass',
        line: 'Up through hairpins, then down the far side.',
        half: 4.6,
        points: [
          [430, -1420],
          [500, -1240],
          [660, -1130],
          [850, -1120],
          [905, -1040],
          [840, -965],
          [660, -950],
          [590, -880],
          [640, -800],
          [830, -780],
          [960, -700],
          [975, -590],
          [890, -525],
          [740, -510],
          [680, -430],
          [730, -330],
          [880, -260],
          [960, -110],
          [900, 60],
          [760, 150],
          [720, 280],
          [810, 380],
          [980, 400],
          [1060, 490],
          [1010, 600],
          [840, 640],
          [770, 730],
          [830, 840],
          [980, 930],
          [1010, 1080],
          [920, 1240],
          [900, 1420],
        ],
      },
    ],
    shape(n, x, z, d0, d1) {
      const d = nearer(d0, d1)
      const roll = n.fbm(x / 420, z / 420, 4) * 46
      const ridge = smoothstep(260, 900, x) * (96 + n.fbm(x / 260 + 9, z / 260, 3) * 70)
      const wall = smoothstep(190, 1000, d)
      const peak = n.ridge(x / 900 + 3.1, z / 900 - 1.7, 6)
      return (
        roll +
        ridge +
        wall * wall * (80 + peak * 600) +
        smoothstep(24, 130, d) * 10 * (0.6 + n(x / 90, z / 90))
      )
    },
  },
  rainwood: {
    seed: 31,
    water: 0,
    lumps: 0.4,
    bank: 0.12,
    crests: 0.7,
    grade: 0.12,
    road: { grip: 1.02, drag: 0.004 },
    rough: { grip: 0.8, drag: 0.24 },
    routes: [
      {
        id: 'lakeside',
        name: 'Lakeside',
        line: 'Low along the water, mirror wet.',
        half: 4.9,
        points: [
          [-300, -1500],
          [-250, -1290],
          [-330, -1060],
          [-300, -840],
          [-140, -690],
          [-100, -480],
          [-230, -290],
          [-250, -80],
          [-120, 90],
          [-90, 290],
          [-220, 450],
          [-330, 640],
          [-270, 850],
          [-100, 960],
          [-60, 1160],
          [-170, 1350],
          [-190, 1560],
        ],
      },
      {
        id: 'climb',
        name: 'Forest climb',
        line: 'Narrow, steep and full of leaves.',
        half: 4.2,
        points: [
          [260, -1440],
          [330, -1250],
          [480, -1150],
          [540, -1010],
          [450, -890],
          [480, -760],
          [630, -700],
          [740, -790],
          [860, -760],
          [890, -620],
          [780, -520],
          [620, -480],
          [570, -360],
          [660, -250],
          [830, -230],
          [930, -130],
          [890, 10],
          [740, 60],
          [650, 170],
          [710, 300],
          [870, 340],
          [960, 450],
          [900, 580],
          [740, 610],
          [640, 710],
          [680, 850],
          [820, 930],
          [850, 1080],
          [750, 1220],
          [700, 1420],
        ],
      },
    ],
    shape(n, x, z, d0, d1) {
      const d = nearer(d0, d1)
      // The shore wanders, and the lake lies to the west of it.
      const shore = -400 + n.fbm(z / 340, 5.5, 3) * 190
      const land = smoothstep(shore - 260, shore + 90, x)
      const hills = 58 * smoothstep(-120, 900, x) + n.fbm(x / 380, z / 380, 4) * 52
      const lift = lerp(-16, 7 + Math.max(-3, hills), land)
      const far = smoothstep(480, 1300, d) * (50 + n.ridge(x / 700, z / 700, 5) * 420)
      return lift + far + smoothstep(16, 90, d) * land * 7 * (0.5 + n(x / 70, z / 70))
    },
  },
  redstone: {
    seed: 88,
    lumps: 0.55,
    bank: 0.2,
    crests: 1.15,
    grade: 0.13,
    road: { grip: 0.94, drag: 0.008 },
    rough: { grip: 0.78, drag: 0.17 },
    routes: [
      {
        id: 'canyon',
        name: 'Canyon floor',
        line: 'Flat out between red walls.',
        crests: 0.6,
        half: 5.8,
        points: [
          [-520, -1520],
          [-480, -1290],
          [-300, -1120],
          [-260, -900],
          [-400, -710],
          [-420, -480],
          [-250, -320],
          [-60, -210],
          [-40, 0],
          [-210, 130],
          [-380, 270],
          [-390, 500],
          [-230, 650],
          [-150, 850],
          [-280, 1040],
          [-300, 1260],
          [-180, 1480],
        ],
      },
      {
        id: 'rim',
        name: 'Mesa rim',
        line: 'Along the top, with jumps.',
        half: 5,
        points: [
          [420, -1460],
          [450, -1260],
          [600, -1120],
          [760, -1080],
          [840, -960],
          [780, -820],
          [620, -760],
          [520, -640],
          [560, -490],
          [720, -420],
          [900, -400],
          [980, -270],
          [920, -130],
          [760, -80],
          [620, 10],
          [600, 160],
          [730, 260],
          [910, 270],
          [1010, 380],
          [960, 530],
          [800, 580],
          [640, 640],
          [580, 780],
          [660, 910],
          [840, 960],
          [900, 1100],
          [830, 1260],
          [800, 1440],
        ],
      },
    ],
    shape(n, x, z, d0, d1) {
      // Flat tops, with a canyon cut along the first road. Walls step like layered rock.
      const top = RED_WALL + n.fbm(x / 420, z / 420, 3) * 16
      const gap = 40 + n(x / 160, z / 160) * 20 + n(x / 47, z / 47) * 7
      const t = smoothstep(gap, gap + 58, d0)
      const step = lerp(t, (Math.floor(t * 4) + smoothstep(0.1, 0.6, (t * 4) % 1)) / 4, 0.75)
      let h = lerp(n.fbm(x / 200, z / 200, 3) * 9, top, step)
      const mesa = smoothstep(0.12, 0.2, n.fbm(x / 330 + 4, z / 330 + 8, 3))
      h += mesa * smoothstep(130, 230, d1) * smoothstep(150, 260, d0) * (62 + n(x / 90, z / 90) * 8)
      const far = nearer(d0, d1)
      return h + smoothstep(600, 1250, far) * (60 + n.ridge(x / 640, z / 640, 5) * 260)
    },
  },
  blacksand: {
    seed: 12,
    water: 0,
    lumps: 0.5,
    bank: 0.16,
    crests: 0.8,
    grade: 0.14,
    road: { grip: 0.95, drag: 0.009 },
    rough: { grip: 0.78, drag: 0.22 },
    routes: [
      {
        id: 'coast',
        name: 'Coast run',
        line: 'Wet sand, sea on your left.',
        half: 5.6,
        points: [
          [520, 1520],
          [500, 1290],
          [390, 1080],
          [430, 850],
          [560, 660],
          [540, 430],
          [400, 260],
          [390, 40],
          [520, -140],
          [530, -370],
          [410, -560],
          [400, -790],
          [530, -960],
          [540, -1190],
          [440, -1390],
          [420, -1580],
        ],
      },
      {
        id: 'crater',
        name: 'Crater road',
        line: 'A climb around the rim in the dark.',
        half: 4.7,
        points: [
          [-250, 1430],
          [-280, 1230],
          [-420, 1110],
          [-430, 970],
          [-300, 880],
          [-280, 750],
          [-400, 650],
          [-560, 610],
          [-700, 500],
          [-790, 340],
          [-810, 150],
          [-760, -30],
          [-640, -160],
          [-470, -210],
          [-310, -160],
          [-190, -190],
          [-150, -320],
          [-240, -430],
          [-390, -480],
          [-440, -600],
          [-360, -710],
          [-210, -760],
          [-170, -890],
          [-270, -1010],
          [-420, -1070],
          [-450, -1200],
          [-380, -1400],
        ],
      },
    ],
    shape(n, x, z, d0, d1) {
      const shore = 680 + n.fbm(z / 300, 2.5, 3) * 120
      const inland = smoothstep(shore + 60, shore - 330, x)
      const land = lerp(-14, 9, smoothstep(shore + 190, shore - 130, x))
      const hills = inland * (16 + n.fbm(x / 340, z / 340, 4) * 40)
      // A volcano with a broken rim.
      const r = Math.hypot(x + 420, z - 230) * (1 + n(x / 260, z / 260) * 0.12)
      const cone = 120 * smoothstep(900, 340, r) - 95 * smoothstep(330, 130, r)
      const far = smoothstep(420, 1100, nearer(d0, d1)) * inland
      return land + hills + cone * inland + far * (40 + n.ridge(x / 620, z / 620, 5) * 380)
    },
  },
}
