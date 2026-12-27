import { lerp, rng, smoothstep } from '../core/math'
import { type Land, SIZE } from './land'
import type { MapId } from './places'

/** Kinds of things that stand on the land. Each map gives them its own shape. */
export type Kind = 'tree' | 'rock' | 'tuft'
export interface Scatter {
  count: number
  x: Float32Array
  z: Float32Array
  scale: Float32Array
  turn: Float32Array
  /** 0 to 1, used for colour and shape */
  mix: Float32Array
}
export interface Things {
  tree: Scatter
  rock: Scatter
  tuft: Scatter
}

interface Rule {
  /** Metres between candidates */
  gap: number
  /** Metres kept clear beyond the road edge */
  clear: number
  /** Only within this distance of a road, if set */
  within?: number
  /** Steepest slope it stands on */
  steep: number
  size: [number, number]
  /** Chance 0 to 1. d is the distance past the road edge */
  chance(land: Land, x: number, z: number, d: number): number
}

const patch = (land: Land, x: number, z: number, size: number, at: number) =>
  smoothstep(at - 0.12, at + 0.12, land.noise.fbm(x / size + 31, z / size - 17, 3))

const RULES: Record<MapId, Record<Kind, Rule>> = {
  whitepine: {
    tree: {
      gap: 7.2,
      clear: 4.5,
      steep: 0.75,
      size: [0.66, 1.6],
      chance: (l, x, z, d) =>
        lerp(patch(l, x, z, 170, 0.0) * 0.85, patch(l, x, z, 90, -0.06) * 0.72, d < 25 ? 1 : 0),
    },
    rock: {
      gap: 13,
      clear: 2.6,
      steep: 1,
      size: [0.35, 1.5],
      chance: (_l, _x, _z, d) => (d < 26 ? 0.3 : 0.1),
    },
    tuft: {
      gap: 2.6,
      clear: 0.8,
      within: 30,
      steep: 1,
      size: [0.5, 1.2],
      chance: (l, x, z) => patch(l, x, z, 24, 0.12) * 0.42,
    },
  },
  rainwood: {
    tree: {
      gap: 7.4,
      clear: 3.4,
      steep: 0.8,
      size: [0.7, 1.3],
      chance: (l, x, z) => 0.2 + patch(l, x, z, 150, -0.12) * 0.62,
    },
    rock: {
      gap: 14,
      clear: 2,
      steep: 1.1,
      size: [0.35, 1.4],
      chance: (_l, _x, _z, d) => (d < 26 ? 0.32 : 0.1),
    },
    tuft: {
      gap: 1.9,
      clear: 0.35,
      within: 26,
      steep: 1,
      size: [0.6, 1.4],
      chance: (l, x, z) => 0.3 + patch(l, x, z, 20, 0) * 0.5,
    },
  },
  redstone: {
    tree: {
      gap: 15,
      clear: 3.6,
      steep: 0.5,
      size: [0.7, 1.35],
      chance: (l, x, z) => patch(l, x, z, 130, 0.02) * 0.42,
    },
    rock: {
      gap: 10,
      clear: 2.2,
      steep: 1.4,
      size: [0.4, 2.3],
      chance: (l, x, z) => 0.1 + patch(l, x, z, 70, 0.05) * 0.4,
    },
    tuft: {
      gap: 2.7,
      clear: 0.6,
      within: 30,
      steep: 1,
      size: [0.6, 1.5],
      chance: (l, x, z) => patch(l, x, z, 26, 0) * 0.6,
    },
  },
  blacksand: {
    tree: {
      gap: 26,
      clear: 6,
      steep: 0.6,
      size: [0.6, 1.5],
      chance: (l, x, z) => patch(l, x, z, 120, 0.1) * 0.5,
    },
    rock: {
      gap: 9,
      clear: 2,
      steep: 1.5,
      size: [0.35, 2],
      chance: (l, x, z) => 0.1 + patch(l, x, z, 60, 0.05) * 0.45,
    },
    tuft: {
      gap: 2,
      clear: 0.4,
      within: 30,
      steep: 1,
      size: [0.6, 1.4],
      chance: (l, x, z) => patch(l, x, z, 22, -0.02) * 0.75,
    },
  },
}

export function scatter(land: Land, map: MapId): Things {
  return {
    tree: sow(land, RULES[map].tree, 101),
    rock: sow(land, RULES[map].rock, 202),
    tuft: sow(land, RULES[map].tuft, 303),
  }
}

/** One try per grid square, pushed off centre, so nothing clumps by accident. */
function sow(land: Land, rule: Rule, seed: number): Scatter {
  const rand = rng(seed)
  const out: number[][] = [[], [], [], [], []]
  const halfOf = Math.max(land.routes[0].half, land.routes[1].half)
  const cells = Math.floor((SIZE - 160) / rule.gap)
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const x = (i + 0.1 + rand() * 0.8) * rule.gap - SIZE / 2 + 80
      const z = (j + 0.1 + rand() * 0.8) * rule.gap - SIZE / 2 + 80
      const roll = rand()
      const size = rand()
      const turn = rand()
      const mix = rand()
      const road = land.toRoad(x, z)
      const d = road - halfOf
      if (rule.within && road > rule.within) continue
      if (roll > rule.chance(land, x, z, d)) continue
      const scale = lerp(rule.size[0], rule.size[1], size * size * 0.6 + size * 0.4)
      if (d < rule.clear + (rule.within ? 0 : scale * 0.6)) continue
      if (land.height(x, z) < land.water + 0.7) continue
      const [sx, sz] = land.slope(x, z, 3)
      if (Math.hypot(sx, sz) > rule.steep) continue
      for (const [k, v] of [x, z, scale, turn * Math.PI * 2, mix].entries()) out[k].push(v)
    }
  }
  const [x, z, scale, turn, mix] = out.map((a) => Float32Array.from(a))
  return { count: x.length, x, z, scale, turn, mix }
}

/** Close enough to a road to be hit, so it must be solid and must always be drawn. */
export const inReach = (land: Land, x: number, z: number) => land.toRoad(x, z) <= 60
/** Which things to draw at a quality that shows only a share of the distant ones. */
export function shown(land: Land, s: Scatter, share: number) {
  const list: number[] = []
  for (let k = 0; k < s.count; k++) {
    if (s.mix[k] <= share || inReach(land, s.x[k], s.z[k])) list.push(k)
  }
  return list
}

/** Solid things close to a road, sorted into squares for quick lookup. */
export class Solids {
  private readonly grid = new Map<number, number[]>()
  readonly x: number[] = []
  readonly z: number[] = []
  readonly r: number[] = []
  static readonly SQUARE = 16

  constructor(land: Land, things: Things, map: MapId) {
    const trunk = map === 'blacksand' ? 1.5 : 0.28
    const add = (s: Scatter, radius: (scale: number) => number) => {
      for (let k = 0; k < s.count; k++) {
        const r = radius(s.scale[k])
        if (r < 0.2 || !inReach(land, s.x[k], s.z[k])) continue
        this.add(s.x[k], s.z[k], r)
      }
    }
    add(things.tree, (s) => trunk * s)
    // Small stones are driven over.
    add(things.rock, (s) => (s > 0.62 ? s * 0.8 : 0))
  }
  add(x: number, z: number, r: number) {
    const key = Solids.key(x, z)
    if (!this.grid.has(key)) this.grid.set(key, [])
    this.grid.get(key)!.push(this.x.length)
    this.x.push(x)
    this.z.push(z)
    this.r.push(r)
  }
  private static key(x: number, z: number) {
    return Math.floor(x / Solids.SQUARE) * 4096 + Math.floor(z / Solids.SQUARE)
  }
  near(x: number, z: number, hit: (k: number) => void) {
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const list = this.grid.get(Solids.key(x + a * Solids.SQUARE, z + b * Solids.SQUARE))
        if (list) for (const k of list) hit(k)
      }
    }
  }
}
