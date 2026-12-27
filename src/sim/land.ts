import { clamp, lerp, smoothstep } from '../core/math'
import { makeNoise, type Noise } from '../core/noise'
import { Route, type RouteDef, STEP } from './route'

/** The land is a square of SIZE metres, stored every CELL metres. */
export const SIZE = 4096
export const CELL = 2
export const N = SIZE / CELL
const HALF = SIZE / 2
const COARSE = 8
const CN = SIZE / COARSE + 1
const FAR = 32
const FN = SIZE / FAR + 1
/** Metres from the road at which the land is fully natural again */
const VERGE = 34

export interface LandDef {
  seed: number
  /** Height of lakes or sea, if any */
  water?: number
  routes: readonly [RouteDef, RouteDef]
  /** Natural height. d0 and d1 are distances to the two roads. */
  shape(n: Noise, x: number, z: number, d0: number, d1: number): number
  /** Height of small lumps away from the road, metres */
  lumps: number
  /** Height of the bank thrown up along the road edge, metres */
  bank: number
  /** How strongly crests and dips are kept in the road, 0 to 1 */
  crests: number
  /** Steepest road allowed */
  grade: number
}

const yieldNow = () => new Promise<void>((r) => setTimeout(r))

/** Heights, roads and everything the cars and the graphics both need to know about the ground. */
export class Land {
  readonly heights = new Float32Array(N * N)
  /** Metres left of the nearest road centre, and metres along that road */
  readonly side = new Float32Array(N * N).fill(99)
  readonly along = new Float32Array(N * N)
  readonly routes: readonly [Route, Route]
  readonly noise: Noise
  readonly water: number
  readonly def: LandDef

  private constructor(def: LandDef) {
    this.def = def
    this.water = def.water ?? -1e4
    this.noise = makeNoise(def.seed)
    this.routes = [new Route(def.routes[0]), new Route(def.routes[1])]
  }

  static async make(def: LandDef, progress: (n: number) => void = () => {}) {
    const land = new Land(def)
    const steps = land.build()
    let done = 0
    for (const _ of steps) {
      progress(++done / 5)
      await yieldNow()
    }
    return land
  }

  /** Same result without pauses, for tests. */
  static now(def: LandDef) {
    const land = new Land(def)
    for (const _ of land.build());
    return land
  }

  private *build() {
    const { def, noise } = this
    const dist = this.routes.map((r) => distances(r))
    yield
    const base = new Float32Array(CN * CN)
    for (let j = 0; j < CN; j++) {
      for (let i = 0; i < CN; i++) {
        const k = j * CN + i
        base[k] = def.shape(noise, i * COARSE - HALF, j * COARSE - HALF, dist[0][k], dist[1][k])
      }
    }
    yield
    for (const r of this.routes) this.settle(r, base)
    this.fill(base)
    yield
    for (const r of this.routes) this.carve(r)
    yield
  }

  /** Gives a road its height: the natural land, smoothed until it can be driven. */
  private settle(r: Route, base: Float32Array) {
    const raw = new Float32Array(r.n)
    for (let i = 0; i < r.n; i++) raw[i] = cubic(base, r.x[i], r.z[i])
    const smooth = blur(raw, 26, 3)
    const fine = blur(raw, 9, 2)
    for (let i = 0; i < r.n; i++) {
      const s = i * STEP
      // Crests come from noise along the road, so they land in the same place every race.
      const crest =
        this.noise(s / 58, r.def.half * 7.7) * 1.5 + this.noise(s / 23, 40 + r.def.half) * 0.35
      const calm = smoothstep(90, 200, s) * smoothstep(0, 220, r.length - s)
      r.y[i] = lerp(smooth[i], fine[i], 0.25) + crest * (r.def.crests ?? this.def.crests) * calm
      r.y[i] = Math.max(r.y[i], this.water + 1.1)
    }
    const most = this.def.grade * STEP
    for (let i = 1; i < r.n; i++) r.y[i] = clamp(r.y[i], r.y[i - 1] - most, r.y[i - 1] + most)
    for (let i = r.n - 2; i >= 0; i--) r.y[i] = clamp(r.y[i], r.y[i + 1] - most, r.y[i + 1] + most)
    r.y.set(blur(r.y, 2, 1))
  }

  private fill(base: Float32Array) {
    // Lumps repeat every 256 m; roads and hills hide it and it is far quicker than fresh noise.
    const M = 128
    const lump = new Float32Array(M * M)
    const TAU = Math.PI * 2
    for (let j = 0; j < M; j++) {
      for (let i = 0; i < M; i++) {
        // Blend four shifted copies so the tile meets itself.
        const u = i / M
        const v = j / M
        const f = (a: number, b: number) =>
          this.noise(a * 26, b * 26) * 0.65 + this.noise(a * 47 + 9, b * 47) * 0.35
        const wu = 0.5 - 0.5 * Math.cos(Math.min(1, u * 2) * (TAU / 2))
        const wv = 0.5 - 0.5 * Math.cos(Math.min(1, v * 2) * (TAU / 2))
        lump[j * M + i] = lerp(
          lerp(f(u + 1, v + 1), f(u, v + 1), wu),
          lerp(f(u + 1, v), f(u, v), wu),
          wv,
        )
      }
    }
    const ratio = COARSE / CELL
    const row = new Float32Array(CN)
    for (let j = 0; j < N; j++) {
      // Cubic in one direction once per row, then in the other per cell.
      const fj = j / ratio
      const j1 = Math.floor(fj)
      const w = weights(fj - j1)
      for (let i = 0; i < CN; i++) {
        let v = 0
        for (let m = 0; m < 4; m++) v += base[clamp(j1 - 1 + m, 0, CN - 1) * CN + i] * w[m]
        row[i] = v
      }
      for (let i = 0; i < N; i++) {
        const fi = i / ratio
        const i1 = Math.floor(fi)
        const q = CUBIC[i & 3]
        let v = 0
        for (let m = 0; m < 4; m++) v += row[clamp(i1 - 1 + m, 0, CN - 1)] * q[m]
        this.heights[j * N + i] = v + lump[(j % M) * M + (i % M)] * this.def.lumps
      }
    }
  }

  /** Presses the road into the land and records where it is. */
  private carve(r: Route) {
    const reach = Math.ceil((VERGE + 4) / CELL)
    const seen = new Map<number, number>()
    for (let k = 0; k < r.n; k++) {
      const ci = Math.round((r.x[k] + HALF) / CELL)
      const cj = Math.round((r.z[k] + HALF) / CELL)
      for (let j = Math.max(0, cj - reach); j <= Math.min(N - 1, cj + reach); j++) {
        for (let i = Math.max(0, ci - reach); i <= Math.min(N - 1, ci + reach); i++) {
          const dx = i * CELL - HALF - r.x[k]
          const dz = j * CELL - HALF - r.z[k]
          const d = dx * dx + dz * dz
          if (d > (VERGE + 3) ** 2) continue
          const id = j * N + i
          const old = seen.get(id)
          if (old !== undefined) {
            const ox = i * CELL - HALF - r.x[old]
            const oz = j * CELL - HALF - r.z[old]
            if (ox * ox + oz * oz <= d) continue
          }
          seen.set(id, k)
        }
      }
    }
    for (const [id, k] of seen) {
      const dx = (id % N) * CELL - HALF - r.x[k]
      const dz = Math.floor(id / N) * CELL - HALF - r.z[k]
      const f = dx * r.tx[k] + dz * r.tz[k]
      const side = dx * r.tz[k] - dz * r.tx[k]
      const away = Math.hypot(side, Math.max(0, Math.abs(f) - STEP))
      const t = clamp(f / STEP, -1, 1)
      const next = clamp(k + Math.sign(t), 0, r.n - 1)
      const road = lerp(r.y[k], r.y[next], Math.abs(t))
      const lean = clamp(r.bend[k] * 2.6, -0.07, 0.07)
      const flat = road - clamp(side, -r.half, r.half) * lean
      const edge = r.half + 1.2
      const bank =
        this.def.bank *
        smoothstep(edge - 0.6, edge + 1.6, away) *
        (1 - smoothstep(edge + 3, edge + 9, away))
      const free = smoothstep(edge + 1, VERGE, away)
      this.heights[id] = lerp(flat, this.heights[id], free) + bank
      if (away < Math.abs(this.side[id])) {
        this.side[id] = side >= 0 ? away : -away
        this.along[id] = k * STEP + f
      }
    }
  }

  height(x: number, z: number) {
    const u = clamp((x + HALF) / CELL, 0, N - 1.001)
    const v = clamp((z + HALF) / CELL, 0, N - 1.001)
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = u - i
    const b = v - j
    const h = this.heights
    const k = j * N + i
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + N] * (1 - a) + h[k + N + 1] * a) * b
  }
  /** Upward slope in x and z */
  slope(x: number, z: number, r = 1.5): [number, number] {
    return [
      (this.height(x + r, z) - this.height(x - r, z)) / (2 * r),
      (this.height(x, z + r) - this.height(x, z - r)) / (2 * r),
    ]
  }
  /** Distance to the nearest road centre, up to about 35 m */
  toRoad(x: number, z: number) {
    const i = clamp(Math.round((x + HALF) / CELL), 0, N - 1)
    const j = clamp(Math.round((z + HALF) / CELL), 0, N - 1)
    return Math.abs(this.side[j * N + i])
  }
}

function weights(t: number) {
  const a = -0.5
  const f = (d: number) => {
    const x = Math.abs(d)
    if (x < 1) return ((a + 2) * x - (a + 3)) * x * x + 1
    return x < 2 ? ((x - 5) * x + 8) * x * a - 4 * a : 0
  }
  return [f(1 + t), f(t), f(1 - t), f(2 - t)]
}
const CUBIC = [weights(0), weights(0.25), weights(0.5), weights(0.75)]

function cubic(g: Float32Array, x: number, z: number) {
  const u = (x + HALF) / COARSE
  const v = (z + HALF) / COARSE
  const i = Math.floor(u)
  const j = Math.floor(v)
  const wu = weights(u - i)
  const wv = weights(v - j)
  let sum = 0
  for (let b = 0; b < 4; b++) {
    for (let a = 0; a < 4; a++) {
      sum += g[clamp(j - 1 + b, 0, CN - 1) * CN + clamp(i - 1 + a, 0, CN - 1)] * wu[a] * wv[b]
    }
  }
  return sum
}

function blur(src: Float32Array, radius: number, passes: number) {
  let a = Float32Array.from(src)
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(a.length)
    for (let i = 0; i < a.length; i++) {
      let sum = 0
      for (let k = -radius; k <= radius; k++) sum += a[clamp(i + k, 0, a.length - 1)]
      b[i] = sum / (2 * radius + 1)
    }
    a = b
  }
  return a
}

/** Distance to a road for every coarse cell: rough far away, exact close by. */
function distances(r: Route) {
  const far = new Float32Array(FN * FN)
  for (let j = 0; j < FN; j++) {
    for (let i = 0; i < FN; i++) {
      let best = Infinity
      for (let k = 0; k < r.n; k += 4) {
        const d = (i * FAR - HALF - r.x[k]) ** 2 + (j * FAR - HALF - r.z[k]) ** 2
        if (d < best) best = d
      }
      far[j * FN + i] = Math.sqrt(best)
    }
  }
  // Two bends can be equally far from a hillside, which leaves a crease. Smooth it away.
  for (let pass = 0; pass < 6; pass++) {
    const from = Float32Array.from(far)
    const step = pass % 2 ? FN : 1
    for (let j = 0; j < FN; j++) {
      for (let i = 0; i < FN; i++) {
        let sum = 0
        for (let m = -4; m <= 4; m++) {
          const a = step === 1 ? clamp(i + m, 0, FN - 1) : i
          const b = step === 1 ? j : clamp(j + m, 0, FN - 1)
          sum += from[b * FN + a]
        }
        far[j * FN + i] = sum / 9
      }
    }
  }
  const out = new Float32Array(CN * CN)
  const q = FAR / COARSE
  for (let j = 0; j < CN; j++) {
    for (let i = 0; i < CN; i++) {
      const a = Math.min(FN - 2, Math.floor(i / q))
      const b = Math.min(FN - 2, Math.floor(j / q))
      const u = i / q - a
      const v = j / q - b
      const k = b * FN + a
      out[j * CN + i] = lerp(lerp(far[k], far[k + 1], u), lerp(far[k + FN], far[k + FN + 1], u), v)
    }
  }
  const near = new Float32Array(CN * CN).fill(1e9)
  const R = 20
  for (let k = 0; k < r.n; k++) {
    const ci = Math.round((r.x[k] + HALF) / COARSE)
    const cj = Math.round((r.z[k] + HALF) / COARSE)
    for (let j = Math.max(0, cj - R); j <= Math.min(CN - 1, cj + R); j++) {
      for (let i = Math.max(0, ci - R); i <= Math.min(CN - 1, ci + R); i++) {
        const d = Math.hypot(i * COARSE - HALF - r.x[k], j * COARSE - HALF - r.z[k])
        if (d < near[j * CN + i]) near[j * CN + i] = d
      }
    }
  }
  for (let k = 0; k < out.length; k++) {
    if (near[k] < 156) out[k] = lerp(near[k], out[k], smoothstep(70, 154, near[k]))
  }
  return out
}
