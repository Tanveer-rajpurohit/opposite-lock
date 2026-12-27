import { clamp } from '../core/math'

export interface RouteDef {
  id: string
  name: string
  line: string
  /** Half the width of the road in metres */
  half: number
  /** Size of crests and jumps, if not the map's own */
  crests?: number
  points: readonly (readonly [number, number])[]
}
/** Metres between samples along the road */
export const STEP = 3
/** Distance from the first sample to the start line, and from the finish line to the last one */
export const LEAD_IN = 60
export const RUN_OFF = 230

export interface Spot {
  /** Nearest sample */
  i: number
  /** Distance along the road */
  s: number
  /** Metres left of the centre line */
  side: number
}

/** A road: evenly spaced samples along a smooth curve through hand-placed points. */
export class Route {
  readonly def: RouteDef
  readonly n: number
  readonly x: Float32Array
  readonly z: Float32Array
  /** Road height, filled in when the land is built */
  readonly y: Float32Array
  /** Direction of travel */
  readonly tx: Float32Array
  readonly tz: Float32Array
  /** Signed curvature, positive bends left */
  readonly bend: Float32Array
  readonly length: number
  readonly start = LEAD_IN
  readonly finish: number
  readonly half: number

  constructor(def: RouteDef) {
    this.def = def
    this.half = def.half
    const dense = curve(def.points)
    const xs: number[] = [dense[0][0]]
    const zs: number[] = [dense[0][1]]
    let left = STEP
    for (let k = 1; k < dense.length; k++) {
      let [ax, az] = dense[k - 1]
      const [bx, bz] = dense[k]
      let d = Math.hypot(bx - ax, bz - az)
      while (d >= left) {
        ax += ((bx - ax) / d) * left
        az += ((bz - az) / d) * left
        d -= left
        left = STEP
        xs.push(ax)
        zs.push(az)
      }
      left -= d
    }
    const n = xs.length
    this.n = n
    this.x = Float32Array.from(xs)
    this.z = Float32Array.from(zs)
    this.y = new Float32Array(n)
    this.tx = new Float32Array(n)
    this.tz = new Float32Array(n)
    this.bend = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1)
      const b = Math.min(n - 1, i + 1)
      const dx = xs[b] - xs[a]
      const dz = zs[b] - zs[a]
      const l = Math.hypot(dx, dz)
      this.tx[i] = dx / l
      this.tz[i] = dz / l
    }
    for (let i = 2; i < n - 2; i++) {
      const cross = this.tz[i - 2] * this.tx[i + 2] - this.tx[i - 2] * this.tz[i + 2]
      this.bend[i] = Math.asin(clamp(cross, -1, 1)) / (4 * STEP)
    }
    this.length = (n - 1) * STEP
    this.finish = this.length - RUN_OFF
  }

  /** Position on the road, `side` metres left of the centre. */
  at(s: number, side = 0) {
    const f = clamp(s / STEP, 0, this.n - 1.001)
    const i = Math.floor(f)
    const t = f - i
    const mix = (a: Float32Array) => a[i] + (a[i + 1] - a[i]) * t
    const tx = mix(this.tx)
    const tz = mix(this.tz)
    return { x: mix(this.x) + tz * side, y: mix(this.y), z: mix(this.z) - tx * side, tx, tz }
  }

  /** Where a point sits on the road. With `near`, only looks around that sample. */
  locate(x: number, z: number, near = -1): Spot {
    let from = 0
    let to = this.n - 1
    if (near >= 0) {
      from = Math.max(0, near - 14)
      to = Math.min(this.n - 1, near + 14)
    }
    let best = Infinity
    let i = from
    for (let k = from; k <= to; k++) {
      const d = (this.x[k] - x) ** 2 + (this.z[k] - z) ** 2
      if (d < best) {
        best = d
        i = k
      }
    }
    const dx = x - this.x[i]
    const dz = z - this.z[i]
    return {
      i,
      s: i * STEP + clamp(dx * this.tx[i] + dz * this.tz[i], -STEP, STEP),
      side: dx * this.tz[i] - dz * this.tx[i],
    }
  }
}

/** Centripetal Catmull-Rom: passes through every point and never loops on itself. */
function curve(p: readonly (readonly [number, number])[]) {
  const out: [number, number][] = []
  const ext = (a: readonly [number, number], b: readonly [number, number]) =>
    [2 * a[0] - b[0], 2 * a[1] - b[1]] as const
  const q = [ext(p[0], p[1]), ...p, ext(p[p.length - 1], p[p.length - 2])]
  for (let k = 1; k < q.length - 2; k++) {
    const [a, b, c, d] = [q[k - 1], q[k], q[k + 1], q[k + 2]]
    const gap = (u: readonly [number, number], v: readonly [number, number]) =>
      Math.sqrt(Math.hypot(v[0] - u[0], v[1] - u[1]))
    const t1 = gap(a, b)
    const t2 = t1 + gap(b, c)
    const t3 = t2 + gap(c, d)
    const steps = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]))
    for (let m = 0; m < steps; m++) {
      const t = t1 + ((t2 - t1) * m) / steps
      const axis = (j: 0 | 1) => {
        const A1 = ((t1 - t) * a[j] + t * b[j]) / t1
        const A2 = ((t2 - t) * b[j] + (t - t1) * c[j]) / (t2 - t1)
        const A3 = ((t3 - t) * c[j] + (t - t2) * d[j]) / (t3 - t2)
        const B1 = ((t2 - t) * A1 + t * A2) / t2
        const B2 = ((t3 - t) * A2 + (t - t1) * A3) / (t3 - t1)
        return ((t2 - t) * B1 + (t - t1) * B2) / (t2 - t1)
      }
      out.push([axis(0), axis(1)])
    }
  }
  out.push([p[p.length - 1][0], p[p.length - 1][1]])
  return out
}
