import type { Route } from '../sim/route'

/** A road drawn as a line that fits a box, travelling upwards. */
export interface Trace {
  path: string
  at(i: number): [number, number]
}
export function trace(route: Route, w: number, h: number, pad = 6): Trace {
  const a = Math.max(0, Math.round(route.start / 3))
  const b = Math.min(route.n - 1, Math.round(route.finish / 3))
  let [x0, x1, z0, z1] = [1e9, -1e9, 1e9, -1e9]
  for (let i = a; i <= b; i++) {
    x0 = Math.min(x0, route.x[i])
    x1 = Math.max(x1, route.x[i])
    z0 = Math.min(z0, route.z[i])
    z1 = Math.max(z1, route.z[i])
  }
  // A left-hand x axis: east is to the left when looking along +z.
  const k = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (z1 - z0))
  const at = (i: number): [number, number] => {
    const j = Math.max(a, Math.min(b, i))
    return [w / 2 - (route.x[j] - (x0 + x1) / 2) * k, h / 2 - (route.z[j] - (z0 + z1) / 2) * k]
  }
  const pts: string[] = []
  for (let i = a; i <= b; i += 5) {
    const [x, y] = at(i)
    pts.push(`${x.toFixed(1)} ${y.toFixed(1)}`)
  }
  return { path: `M${pts.join('L')}`, at }
}
