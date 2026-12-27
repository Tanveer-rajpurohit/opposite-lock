import {
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  Quaternion,
  Vector3,
} from 'three'
import { rng } from '../core/math'
import { makeNoise } from '../core/noise'
import type { Look } from './looks'

/** Collects triangles with everything the plant shader needs. */
export class Shape {
  readonly pos: number[] = []
  readonly nor: number[] = []
  readonly uv: number[] = []
  /** 0 bark or stone, 1 leaf; shade; sway */
  readonly info: number[] = []
  readonly index: number[] = []

  vert(p: Vector3, n: Vector3, u: number, v: number, kind: number, ao: number, sway: number) {
    this.pos.push(p.x, p.y, p.z)
    this.nor.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    this.info.push(kind, ao, sway)
    return this.pos.length / 3 - 1
  }
  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setAttribute('info', new Float32BufferAttribute(this.info, 3))
    g.setIndex(this.index)
    return g
  }
}
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const UP = V(0, 1, 0)

/** A tapering branch or trunk from a to b. */
function limb(
  s: Shape,
  a: Vector3,
  b: Vector3,
  ra: number,
  rb: number,
  sides: number,
  sway: number,
  ao = 1,
) {
  const d = b.clone().sub(a).normalize()
  const q = new Quaternion().setFromUnitVectors(UP, d)
  const at: number[] = []
  for (const [p, r, v] of [
    [a, ra, 0],
    [b, rb, 1],
  ] as const) {
    for (let k = 0; k <= sides; k++) {
      const t = (k / sides) * Math.PI * 2
      const n = V(Math.cos(t), 0, Math.sin(t)).applyQuaternion(q)
      at.push(s.vert(p.clone().addScaledVector(n, r), n, k / sides, v * 3, 0, ao, sway * v))
    }
  }
  const w = sides + 1
  for (let k = 0; k < sides; k++) {
    s.index.push(at[k], at[w + k], at[k + 1], at[k + 1], at[w + k], at[w + k + 1])
  }
}

export const PINE_HEIGHT = 13

/** A spruce: rings of drooping fronds, each folded along its middle. */
export function pine(seed: number, near: boolean) {
  const s = new Shape()
  const rand = rng(seed)
  const H = PINE_HEIGHT * (0.92 + rand() * 0.16)
  const R = 2.3 + rand() * 0.6
  limb(s, V(0, -0.6, 0), V(0, H * 0.96, 0), 0.24, 0.02, near ? 7 : 4, 0.4)
  const rings = near ? 25 : 14
  for (let k = 0; k < rings; k++) {
    const t = (k + rand() * 0.4) / rings
    const y = H * (0.07 + t * 0.9)
    const reach = R * (1 - t) ** 0.85 * (0.75 + rand() * 0.45) + 0.3
    const n = Math.max(3, Math.round((near ? 8 : 6) * (1 - t * 0.4)))
    const spin = rand() * 6.28
    for (let b = 0; b < n; b++) {
      const a = spin + ((b + rand() * 0.5) / n) * Math.PI * 2
      const len = reach * (0.78 + rand() * 0.42)
      const out = V(Math.cos(a), 0, Math.sin(a))
      const wide = V(-Math.sin(a), 0, Math.cos(a))
      const w = len * (near ? 0.5 : 0.66) + 0.2
      const rise = 0.12 - (1 - t) * 0.5
      const steps = near ? 3 : 1
      const row: number[][] = []
      for (let j = 0; j <= steps; j++) {
        const f = j / steps
        const c = out
          .clone()
          .multiplyScalar(len * f)
          .add(V(0, y + len * (rise * f - 0.42 * f * f), 0))
        // Leaves lit as if the tree were one soft cone, so it does not look like cards.
        const nn = out.clone().multiplyScalar(0.62).addScaledVector(UP, 0.62).normalize()
        const ao = 0.16 + 0.84 * f * (0.6 + 0.4 * t)
        const drop = near ? w * 0.34 : w * 0.2
        const cols = near ? [-1, 0, 1] : [-1, 1]
        row.push(
          cols.map((x) =>
            s.vert(
              c
                .clone()
                .addScaledVector(wide, w * x)
                .add(V(0, -Math.abs(x) * drop, 0)),
              nn
                .clone()
                .addScaledVector(wide, x * 0.4)
                .normalize(),
              x * 0.5 + 0.5,
              f,
              1,
              ao,
              0.25 + t * 0.6 + f * 0.3,
            ),
          ),
        )
      }
      for (let j = 0; j < steps; j++) {
        for (let c = 0; c + 1 < row[j].length; c++) {
          s.index.push(
            row[j][c],
            row[j][c + 1],
            row[j + 1][c],
            row[j][c + 1],
            row[j + 1][c + 1],
            row[j + 1][c],
          )
        }
      }
    }
  }
  return s.build()
}

/** Trunk, forking limbs and puffs of leaf cards. `low` makes a wide desert shrub. */
export function broadleaf(seed: number, near: boolean, low: boolean) {
  const s = new Shape()
  const rand = rng(seed)
  const H = low ? 2.6 : 10.5 + rand() * 1.6
  const tips: { p: Vector3; r: number }[] = []
  const grow = (from: Vector3, dir: Vector3, len: number, r: number, depth: number) => {
    const to = from.clone().addScaledVector(dir, len)
    if (near || depth < 2)
      limb(s, from, to, r, r * 0.62, near ? (depth ? 5 : 8) : 4, depth * 0.15, 0.75)
    if (depth >= (low ? 2 : 3)) {
      tips.push({ p: to, r: len * (low ? 0.75 : 0.9) })
      return
    }
    const n = depth === 0 ? 4 : 2 + (rand() > 0.6 ? 1 : 0)
    const spin = rand() * 6.28
    for (let k = 0; k < n; k++) {
      const a = spin + (k / n) * Math.PI * 2 + rand() * 0.7
      const lean = (low ? 0.75 : 0.5) + rand() * 0.35
      const d = dir
        .clone()
        .multiplyScalar(1 - lean * 0.5)
        .add(V(Math.cos(a) * lean, 0.12, Math.sin(a) * lean))
        .normalize()
      grow(
        depth ? to : from.clone().lerp(to, 0.72 + rand() * 0.28),
        d,
        len * (0.62 + rand() * 0.18),
        r * 0.58,
        depth + 1,
      )
    }
    if (depth) tips.push({ p: to.clone(), r: len * 0.6 })
  }
  grow(
    V(0, -0.4, 0),
    V(rand() * 0.12, 1, rand() * 0.12).normalize(),
    H * (low ? 0.3 : 0.4),
    low ? 0.13 : 0.23,
    0,
  )
  const mid = tips.reduce((a, t) => a.add(t.p), V()).divideScalar(tips.length)
  const top = Math.max(...tips.map((t) => t.p.y))
  const keep = near ? tips : tips.filter((_, k) => k % 2 === 0)
  for (const t of keep) {
    const cards = near ? (low ? 5 : 6) : 2
    const size = (low ? 0.62 : 1.15) * (near ? 1 : 1.75)
    for (let k = 0; k < cards; k++) {
      const off = V(rand() - 0.5, rand() - 0.42, rand() - 0.5).multiplyScalar(t.r * 1.15)
      const c = t.p.clone().add(off)
      const a = rand() * 6.28
      const tilt = (rand() - 0.5) * 1.5
      const x = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(size * (0.75 + rand() * 0.5))
      const y = V(
        -Math.sin(a) * Math.sin(tilt),
        Math.cos(tilt),
        Math.cos(a) * Math.sin(tilt),
      ).multiplyScalar(size * (0.75 + rand() * 0.5))
      const n = c.clone().sub(mid).normalize().addScaledVector(UP, 0.35).normalize()
      const ao =
        0.35 +
        0.65 *
          Math.min(
            1,
            (c.distanceTo(mid) / (top - mid.y + 0.1)) * 0.6 + ((c.y - mid.y) / top) * 0.7 + 0.25,
          )
      const q = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([u, v]) =>
        s.vert(
          c.clone().addScaledVector(x, u).addScaledVector(y, v),
          n,
          u * 0.5 + 0.5,
          v * 0.5 + 0.5,
          1,
          Math.max(0.2, ao),
          0.7,
        ),
      )
      s.index.push(q[0], q[1], q[2], q[0], q[2], q[3])
    }
  }
  return s.build()
}

/** Six-sided columns packed together, as lava leaves when it cools. */
export function basalt(seed: number, near: boolean) {
  const s = new Shape()
  const rand = rng(seed)
  const R = near ? 5 : 3
  for (let q = -R; q <= R; q++) {
    for (let r = Math.max(-R, -q - R); r <= Math.min(R, -q + R); r++) {
      const d = Math.hypot(q + r / 2, r * 0.866)
      if (rand() < d * 0.12) continue
      const size = near ? 0.31 : 0.5
      const x = (q + r / 2) * size * 1.72
      const z = r * size * 1.49
      const h = Math.max(0.3, (3.4 - d * (near ? 0.5 : 0.8)) * (0.55 + rand() * 0.6))
      const lean = V(x * 0.1 + h * 0.12, h, z * 0.1)
      const base = V(x, -1, z)
      const a: number[] = []
      for (let k = 0; k < 6; k++) {
        const t0 = (k / 6) * 6.2832
        const t1 = ((k + 1) / 6) * 6.2832
        const n = V(Math.cos((t0 + t1) / 2), 0, Math.sin((t0 + t1) / 2))
        const e = (t: number, y: number) =>
          base
            .clone()
            .add(V(Math.cos(t) * size, 0, Math.sin(t) * size))
            .add(y ? lean.clone().add(V(0, 1, 0)) : V())
        const m = [
          s.vert(e(t0, 0), n, k, 0, 0, 0.35, 0),
          s.vert(e(t1, 0), n, k + 1, 0, 0, 0.35, 0),
          s.vert(e(t1, 1), n, k + 1, h, 0, 1, 0),
          s.vert(e(t0, 1), n, k, h, 0, 1, 0),
        ]
        s.index.push(m[0], m[2], m[1], m[0], m[3], m[2])
        a.push(s.vert(e(t0, 1), UP, 0, 0, 0, 1, 0))
      }
      for (let k = 1; k < 5; k++) s.index.push(a[0], a[k + 1], a[k])
    }
  }
  return s.build()
}

/** A boulder: a ball pushed about by noise, with flat broken faces. */
export function boulder(seed: number, detail: number, sharp: number) {
  const s = new Shape()
  const noise = makeNoise(seed)
  const rand = rng(seed)
  const cuts = Array.from({ length: 7 }, () => ({
    n: V(rand() - 0.5, rand() * 0.9 - 0.25, rand() - 0.5).normalize(),
    d: 0.62 + rand() * 0.25,
  }))
  const w = detail
  const at: number[] = []
  const pts: Vector3[] = []
  for (let j = 0; j <= w; j++) {
    for (let i = 0; i <= w * 2; i++) {
      const a = (i / (w * 2)) * Math.PI * 2
      const b = (j / w) * Math.PI
      const p = V(Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a))
      let r = 1 + noise(p.x * 1.6 + p.y, p.z * 1.6 - p.y) * 0.28
      for (const c of cuts) {
        const k = p.dot(c.n)
        if (k > 0) r = Math.min(r, (c.d + (1 - sharp) * 0.25) / k)
      }
      r += noise(p.x * 5 + p.y * 3, p.z * 5) * 0.05
      p.multiplyScalar(r)
      p.y *= 0.72
      pts.push(p)
      at.push(
        s.vert(
          p,
          p.clone().normalize(),
          a,
          b,
          0,
          0.4 + 0.6 * Math.min(1, Math.max(0, p.y + 0.6)),
          0,
        ),
      )
    }
  }
  const W = w * 2 + 1
  for (let j = 0; j < w; j++) {
    for (let i = 0; i < w * 2; i++) {
      const a = j * W + i
      s.index.push(at[a], at[a + 1], at[a + W], at[a + 1], at[a + W + 1], at[a + W])
    }
  }
  const g = s.build()
  g.computeVertexNormals()
  // Close the seam where the ball meets itself.
  const n = g.getAttribute('normal')
  for (let j = 0; j <= w; j++) {
    const a = j * W
    const b = a + W - 1
    const m = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize()
    n.setXYZ(a, m.x, m.y, m.z)
    n.setXYZ(b, m.x, m.y, m.z)
  }
  return g
}

/** A handful of dry blades. */
export function tuft(seed: number) {
  const s = new Shape()
  const rand = rng(seed)
  for (let k = 0; k < 16; k++) {
    const a = rand() * 6.28
    const r = rand() * 0.16
    const base = V(Math.cos(a) * r, -0.05, Math.sin(a) * r)
    const lean = V(Math.cos(a + rand() - 0.5), 0, Math.sin(a + rand() - 0.5)).multiplyScalar(
      0.12 + rand() * 0.34,
    )
    const h = 0.6 + rand() * 0.5
    const side = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.011 + rand() * 0.012)
    const n = UP.clone().addScaledVector(lean, 0.9).normalize()
    const mid = base
      .clone()
      .add(V(0, h * 0.55, 0))
      .addScaledVector(lean, 0.3)
    const top = base
      .clone()
      .add(V(0, h, 0))
      .add(lean)
    const q = [
      s.vert(base.clone().sub(side), n, 0, 0, 1, 0.35, 0),
      s.vert(base.clone().add(side), n, 1, 0, 1, 0.35, 0),
      s.vert(mid.clone().add(side), n, 1, 0.55, 1, 0.8, 0.5),
      s.vert(mid.clone().sub(side), n, 0, 0.55, 1, 0.8, 0.5),
      s.vert(top, n, 0.5, 1, 1, 1, 1),
    ]
    s.index.push(q[0], q[1], q[2], q[0], q[2], q[3], q[3], q[2], q[4])
  }
  return s.build()
}

/** Leaf picture: red is the cut-out, green the brightness, blue where snow lies. */
export function leafPicture(kind: Look['tree']['kind']) {
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  g.fillStyle = 'rgb(0,90,0)'
  g.fillRect(0, 0, S, S)
  const rand = rng(kind.length * 77)
  g.lineCap = 'round'
  if (kind === 'pine') {
    const needle = (x: number, y: number, a: number, l: number, shade: number, snow: number) => {
      g.strokeStyle = `rgb(255,${shade | 0},${snow | 0})`
      g.lineWidth = 3.4
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
      g.stroke()
    }
    const twig = (x: number, y: number, a: number, l: number) => {
      const n = Math.ceil(l / 4.2)
      for (let k = 0; k <= n; k++) {
        const t = k / n
        const px = x + Math.cos(a) * l * t
        const py = y + Math.sin(a) * l * t
        for (const side of [-1, 1]) {
          const len = (24 + rand() * 15) * (1 - t * 0.4)
          const lit = 70 + rand() * 130
          needle(
            px,
            py,
            a + side * (0.65 + rand() * 0.35),
            len,
            lit,
            rand() > 0.62 ? 120 + rand() * 135 : rand() * 60,
          )
        }
      }
      // Snow lies in clumps along the top of the twig.
      for (let k = 0; k < l / 9; k++) {
        const t = rand()
        g.fillStyle = `rgb(255,${(170 + rand() * 60) | 0},255)`
        g.beginPath()
        g.ellipse(
          x + Math.cos(a) * l * t + (rand() - 0.5) * 9,
          y + Math.sin(a) * l * t + (rand() - 0.5) * 9,
          4 + rand() * 7,
          3 + rand() * 4,
          a,
          0,
          7,
        )
        g.fill()
      }
    }
    // Canvas y runs down; v = 0 is the trunk end.
    for (let k = 0; k < 13; k++) {
      const t = k / 13
      const y = S - 6 - t * (S - 60)
      const l = 262 * (1 - t) ** 0.6 * (0.8 + rand() * 0.25) + 26
      twig(S / 2, y, -Math.PI / 2 - 0.86 - rand() * 0.16, l)
      twig(S / 2, y - 14, -Math.PI / 2 + 0.86 + rand() * 0.16, l)
    }
    twig(S / 2, S, -Math.PI / 2, S - 26)
  } else {
    const small = kind === 'shrub'
    const n = small ? 330 : 120
    for (let k = 0; k < n; k++) {
      const a = rand() * 6.28
      const r = Math.sqrt(rand()) * S * 0.41
      const x = S / 2 + Math.cos(a) * r
      const y = S / 2 + Math.sin(a) * r
      const l = small ? 9 + rand() * 8 : 21 + rand() * 13
      const shade = 60 + rand() * 195
      g.save()
      g.translate(x, y)
      g.rotate(rand() * 6.28)
      g.fillStyle = `rgb(255,${shade | 0},0)`
      g.beginPath()
      g.moveTo(-l, 0)
      g.quadraticCurveTo(-l * 0.2, -l * (small ? 0.32 : 0.82), l, 0)
      g.quadraticCurveTo(-l * 0.2, l * (small ? 0.32 : 0.82), -l, 0)
      g.fill()
      if (!small) {
        g.strokeStyle = `rgb(255,${(shade * 0.72) | 0},0)`
        g.lineWidth = 1.6
        g.beginPath()
        g.moveTo(-l, 0)
        g.lineTo(l, 0)
        g.stroke()
      }
      g.restore()
    }
  }
  const t = new CanvasTexture(c)
  t.colorSpace = NoColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.anisotropy = 4
  return t
}
