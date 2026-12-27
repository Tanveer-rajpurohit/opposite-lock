import { clamp, damp, wrapAngle } from '../core/math'
import { type Car, type Controls, idle } from './car'
import type { Place } from './places'
import { type Route, STEP } from './route'

export const LEVELS = ['Easy', 'Medium', 'Hard'] as const
export type Level = (typeof LEVELS)[number]
/** Share of the ideal corner speed each rival dares, first to last */
const NERVE: Record<Level, readonly [number, number, number]> = {
  Easy: [0.77, 0.73, 0.69],
  Medium: [0.9, 0.87, 0.84],
  Hard: [0.96, 0.94, 0.915],
}
const POWER: Record<Level, number> = { Easy: 0.82, Medium: 0.93, Hard: 1 }
/** The most a rival's engine may change to keep a race close */
export const CATCH_UP = 0.06

/** The quickest path through the road and how fast each metre of it can be taken. */
export class RacingLine {
  readonly side: Float32Array
  readonly speed: Float32Array

  constructor(route: Route, place: Place) {
    const n = route.n
    const side = new Float32Array(n)
    const most = route.half - 1.7
    const px = (i: number) => route.x[i] + route.tz[i] * side[i]
    const pz = (i: number) => route.z[i] - route.tx[i] * side[i]
    // Pull the line straight, first over long distances and then over short ones.
    for (const gap of [12, 8, 5, 3, 2, 1]) {
      for (let pass = 0; pass < 60; pass++) {
        for (let i = gap; i < n - gap; i++) {
          const mx = (px(i - gap) + px(i + gap)) / 2 - route.x[i]
          const mz = (pz(i - gap) + pz(i + gap)) / 2 - route.z[i]
          side[i] = clamp(mx * route.tz[i] - mz * route.tx[i], -most, most)
        }
      }
    }
    this.side = side
    this.speed = new Float32Array(n)
    const hold = 15.5 * place.road.grip * 0.92
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 3)
      const b = Math.min(n - 1, i + 3)
      const h0 = Math.atan2(px(i) - px(a), pz(i) - pz(a))
      const h1 = Math.atan2(px(b) - px(i), pz(b) - pz(i))
      const bend = i === a || i === b ? 0 : Math.abs(wrapAngle(h1 - h0)) / (3 * STEP)
      this.speed[i] = Math.min(75, Math.sqrt(hold / Math.max(bend, 1e-4)))
    }
    const stop = 15.5 * place.road.grip * 0.6
    for (let i = n - 2; i >= 0; i--) {
      this.speed[i] = Math.min(this.speed[i], Math.sqrt(this.speed[i + 1] ** 2 + 2 * stop * STEP))
    }
  }
  at(a: Float32Array, s: number) {
    const f = clamp(s / STEP, 0, a.length - 1.001)
    const i = Math.floor(f)
    return a[i] + (a[i + 1] - a[i]) * (f - i)
  }
}

/** A driver that only has the same pedals and wheel as the player. */
export class Rival {
  readonly input: Controls = idle()
  private readonly nerve: number
  private readonly base: number
  private shift = 0
  private stuck = 0
  /** Furthest point reached, and how long since it moved on */
  private far = 0
  private idle = 0
  private readonly habit: number

  constructor(level: Level, place: 0 | 1 | 2) {
    this.nerve = NERVE[level][place]
    this.base = POWER[level]
    this.habit = place * 2.4
  }

  /** `gap` is how many metres the rival is ahead of the player. */
  think(car: Car, line: RacingLine, route: Route, others: readonly Car[], gap: number, dt: number) {
    const { s } = car.spot
    const v = car.speed
    const c = this.input
    // Close races: a touch more or less power, never more grip.
    car.power = this.base * (1 - clamp(gap / 160, -1, 1) * CATCH_UP)

    // Pass or give room: choose the side with more space.
    let shift = Math.sin(s / 170 + this.habit) * 0.5
    let hold = Infinity
    const mine = car.spot.side
    for (const o of others) {
      if (o === car) continue
      const ds = o.spot.s - s
      if (ds < -5 || ds > 9 + v * 0.8) continue
      const across = o.spot.side - mine
      const closing = v - o.speed
      if (ds < 5 && Math.abs(across) < 2.8) {
        shift += -Math.sign(across || 1) * 1.6
      } else if (ds >= 5 && closing > -1.5) {
        const room = o.spot.side > 0 ? -1 : 1
        shift += o.spot.side + room * 2.8 - line.at(line.side, s + ds)
        if (Math.abs(across) < 1.9 && ds < 6 + closing * 0.9) hold = Math.min(hold, o.speed + 1)
      }
    }
    this.shift = damp(this.shift, shift, 2.4, dt)

    const reach = 5.5 + v * 0.36
    const room = route.half - 1.4
    const to = route.at(s + reach, clamp(line.at(line.side, s + reach) + this.shift, -room, room))
    const aim = Math.atan2(to.x - car.x, to.z - car.z)
    // Aim the car's path, not its nose, so slides are steered through.
    const heading = v > 6 ? Math.atan2(car.vx, car.vz) * 0.55 : car.yaw * 0.55
    const err =
      v > 6
        ? wrapAngle(aim - car.yaw) * 0.45 + wrapAngle(aim - heading / 0.55) * 0.55
        : wrapAngle(aim - car.yaw)
    c.steer = clamp(-(err * 3.4) + car.yawRate * 0.16, -1, 1)

    let limit = Infinity
    for (let d = 0; d <= 12; d += 4) limit = Math.min(limit, line.at(line.speed, s + v * 0.12 + d))
    limit = Math.min(limit * this.nerve * Math.sqrt(car.spec.grip), hold)
    // Off the ideal line the corner is tighter.
    limit *= 1 - Math.min(0.05, Math.abs(this.shift) * 0.012)
    const rough = Math.abs(mine) > route.half + 0.6
    if (rough) limit = Math.min(limit, 26)
    const over = v - limit
    c.throttle = over < 0 ? clamp(-over * 0.8, 0.15, 1) : 0
    c.brake = over > 1 ? clamp((over - 1) * 0.28, 0, 1) : 0
    if (Math.abs(car.slip) > 0.5) c.throttle = Math.min(c.throttle, 0.4)
    c.handbrake = false

    // Wedged against something: back away with opposite lock, then go again.
    this.stuck = v < 2.2 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2)
    if (this.stuck > 1 && this.stuck < 2.6) {
      c.throttle = 0
      c.brake = 1
      c.steer = -c.steer
      this.stuck += dt * 0.2
    }
    if (s > this.far + 6 || s < this.far - 30) {
      this.far = s
      this.idle = 0
    } else this.idle += dt
    const adrift = Math.abs(mine) > route.half + 14 && this.idle > 1
    return this.idle > 6 || adrift
  }
  freed() {
    this.idle = this.far = 0
    this.stuck = 0
  }
}
