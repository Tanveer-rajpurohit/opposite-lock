import { type PerspectiveCamera, Vector3 } from 'three'
import type { Pose } from '../car/view'
import { clamp, damp, lerp, wrapAngle } from '../core/math'
import type { Car } from '../sim/car'
import type { Land } from '../sim/land'

export const VIEWS = ['Chase', 'Far', 'Bonnet'] as const

/** Follows the car a little late, so speed and slides can be felt. */
export class Rig {
  yaw = 0
  private y = 0
  private lift = 0
  private kick = 0
  private time = 0
  private readonly at = new Vector3()
  private readonly to = new Vector3()
  private pull = 0

  /** Jump straight to the right place. */
  snap(car: Car) {
    this.yaw = car.yaw
    this.y = car.y
    this.kick = 0
    this.pull = 0
  }
  bump(n: number) {
    this.kick = Math.min(1, this.kick + n)
  }

  follow(
    cam: PerspectiveCamera,
    car: Car,
    p: Pose,
    view: number,
    land: Land,
    dt: number,
    shake: boolean,
  ) {
    this.time += dt
    if (cam.view?.enabled) cam.clearViewOffset()
    const v = car.speed
    const fast = clamp(v / 52, 0, 1)
    // Lean the view towards where the car is going, not where it points.
    const aim = p.yaw + clamp(car.slip, -0.8, 0.8) * 0.55
    this.yaw = wrapAngle(
      this.yaw + wrapAngle(aim - this.yaw) * (1 - Math.exp(-(4.2 + fast * 2.4) * dt)),
    )
    this.y = damp(this.y, p.y, 13, dt)
    this.pull = damp(this.pull, clamp((car.throttle - car.brake * 1.5) * 0.34, -0.5, 0.34), 3, dt)
    this.kick = damp(this.kick, 0, 5, dt)
    const buzz = shake
      ? fast * fast * 0.012 + this.kick * 0.09 + (car.wheels[0].onRoad ? 0 : fast * 0.03)
      : 0
    const t = this.time
    const jx = (Math.sin(t * 37) + Math.sin(t * 61.7)) * buzz
    const jy = (Math.sin(t * 43.3) + Math.sin(t * 71.1)) * buzz
    let fov: number
    if (view === 2) {
      const s = Math.sin(p.yaw)
      const c = Math.cos(p.yaw)
      const up = Math.sin(p.pitch)
      this.at.set(p.x + s * 0.62 + jx * 0.4, p.y + 0.78 + up * 0.5 + jy * 0.4, p.z + c * 0.62)
      this.to.set(this.at.x + s * 10, this.at.y + up * 10 - 0.75, this.at.z + c * 10)
      fov = lerp(62, 74, fast)
      cam.up.set(
        -Math.cos(p.yaw) * Math.sin(p.roll) * 0.8,
        1,
        Math.sin(p.yaw) * Math.sin(p.roll) * 0.8,
      )
    } else {
      const s = Math.sin(this.yaw)
      const c = Math.cos(this.yaw)
      const dist = (view ? 8 : 5.35) + this.pull - fast * 0.35
      const high = view ? 2.75 : 1.62
      this.at.set(p.x - s * dist, this.y + high, p.z - c * dist)
      const ground = Math.max(land.height(this.at.x, this.at.z), land.water) + 0.75
      this.lift = damp(this.lift, Math.max(0, ground - this.at.y), 10, dt)
      this.at.y += this.lift
      this.to.set(p.x + s * 5, lerp(this.y, p.y, 0.5) + (view ? 0.5 : 0.72), p.z + c * 5)
      this.at.x += jx
      this.at.y += jy
      fov = lerp(view ? 48 : 50, view ? 60 : 66, fast * fast * 0.6 + fast * 0.4)
      cam.up.set(0, 1, 0)
    }
    cam.position.copy(this.at)
    cam.lookAt(this.to)
    if (view !== 2) cam.rotateZ(clamp(-car.yawRate * 0.012 * fast, -0.03, 0.03))
    this.lens(cam, fov)
  }

  /** Slow turn round the car, for the menu. */
  showroom(
    cam: PerspectiveCamera,
    car: Car,
    land: Land,
    dt: number,
    still: boolean,
    wide: boolean,
  ) {
    this.time += dt
    const a = car.yaw + 0.62 + (still ? 0 : Math.sin(this.time * 0.13) * 0.42)
    const d = 5.9
    this.at.set(car.x + Math.sin(a) * d, 0, car.z + Math.cos(a) * d)
    this.at.y = Math.max(car.y + 0.52, land.height(this.at.x, this.at.z) + 0.55)
    this.to.set(car.x, car.y + 0.14, car.z)
    cam.up.set(0, 1, 0)
    cam.position.copy(this.at)
    cam.lookAt(this.to)
    // Keep the car clear of the menu: to the right on wide screens, high on tall ones.
    const [w, h] = [innerWidth, innerHeight]
    if (wide) cam.setViewOffset(w, h, -Math.min(204, w * 0.25), 0, w, h)
    else cam.setViewOffset(w, h, 0, h * 0.31, w, h)
    this.lens(cam, 42)
  }

  /** On tall screens the view must stay wide enough to see the road. */
  private lens(cam: PerspectiveCamera, fov: number) {
    const least = 2 * Math.atan(Math.tan((46 * Math.PI) / 360) / cam.aspect) * (180 / Math.PI)
    cam.fov = clamp(Math.max(fov, least), 20, 84)
    cam.updateProjectionMatrix()
  }
}
