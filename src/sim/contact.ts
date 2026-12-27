import type { Car } from './car'
import type { Solids } from './scatter'

/** Each car is two circles, one over each axle. */
const SPOTS = [1.05, -1.05]
const R = 0.98

/** Pushes a car out of a tree or rock and takes away the speed going into it. */
export function hitSolids(car: Car, solids: Solids) {
  for (const f of SPOTS) {
    solids.near(car.x, car.z, (k) => {
      const [px, pz] = car.point(0, f)
      let nx = px - solids.x[k]
      let nz = pz - solids.z[k]
      const d = Math.hypot(nx, nz)
      const deep = R + solids.r[k] - d
      if (deep <= 0 || d < 1e-4) return
      nx /= d
      nz /= d
      shove(car, nx, nz, deep, f)
      const into = car.vx * nx + car.vz * nz
      if (into >= 0) return
      const back = -into * 1.25
      car.vx += nx * back
      car.vz += nz * back
      car.yawRate += twist(car, nx, nz, f) * back * 0.32
      car.knock = Math.max(car.knock, -into)
    })
  }
}

export function hitCars(a: Car, b: Car) {
  if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 36 || Math.abs(a.y - b.y) > 1.6) return
  for (const fa of SPOTS) {
    for (const fb of SPOTS) {
      const [ax, az] = a.point(0, fa)
      const [bx, bz] = b.point(0, fb)
      let nx = ax - bx
      let nz = az - bz
      const d = Math.hypot(nx, nz)
      if (d >= 2 * R || d < 1e-4) continue
      nx /= d
      nz /= d
      shove(a, nx, nz, (2 * R - d) / 2, fa)
      shove(b, -nx, -nz, (2 * R - d) / 2, fb)
      const into = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz
      if (into >= 0) continue
      const back = -into * 0.62
      a.vx += nx * back
      a.vz += nz * back
      b.vx -= nx * back
      b.vz -= nz * back
      a.yawRate += twist(a, nx, nz, fa) * back * 0.1
      b.yawRate -= twist(b, nx, nz, fb) * back * 0.1
      const hard = -into
      a.knock = Math.max(a.knock, hard * 0.7)
      b.knock = Math.max(b.knock, hard * 0.7)
    }
  }
}

function shove(car: Car, nx: number, nz: number, deep: number, f: number) {
  car.x += nx * deep
  car.z += nz * deep
  car.yaw += twist(car, nx, nz, f) * deep * 0.06
}
/** Turning effect of a push at a point `f` metres ahead of the centre */
function twist(car: Car, nx: number, nz: number, f: number) {
  return (nx * Math.cos(car.yaw) - nz * Math.sin(car.yaw)) * f
}
