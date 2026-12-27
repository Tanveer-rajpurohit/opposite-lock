import { clamp, damp, lerp, smoothstep, wrapAngle } from '../core/math'
import type { Land } from './land'
import type { Surface } from './places'
import type { Route } from './route'

export const DT = 1 / 120
const G = 9.81
/** Arcade grip: about 1.6 g on a perfect surface, so corners keep up with the speed */
const GRIP = 15.5

export interface Controls {
  /** -1 left to 1 right */
  steer: number
  throttle: number
  brake: number
  handbrake: boolean
}
export const idle = (): Controls => ({ steer: 0, throttle: 0, brake: 0, handbrake: false })

export interface CarSpec {
  /** Engine strength, m/s^2 at low speed */
  push: number
  /** m/s */
  top: number
  grip: number
  /** Rear grip against front: under 1 slides sooner */
  tail: number
  /** How quickly the nose answers */
  bite: number
  /** Share of speed-robbing drag felt off the road */
  rough: number
  gears: number
}
export const CAR_IDS = ['hatch', 'coupe', 'mid', 'saloon'] as const
export type CarId = (typeof CAR_IDS)[number]
export const SPECS: Record<CarId, CarSpec> = {
  hatch: { push: 11, top: 55, grip: 1, tail: 0.95, bite: 1, rough: 1, gears: 5 },
  coupe: { push: 11.4, top: 58.5, grip: 0.955, tail: 0.92, bite: 0.9, rough: 1.15, gears: 5 },
  mid: { push: 12.6, top: 54, grip: 1.015, tail: 0.915, bite: 1.2, rough: 1.05, gears: 6 },
  saloon: { push: 10.6, top: 53, grip: 1.07, tail: 1.02, bite: 0.95, rough: 0.72, gears: 5 },
}

export const WHEEL_X = 0.78
export const FRONT = 1.27
export const REAR = 1.23
export const WHEEL_R = 0.33
export const TRAVEL = 0.24
/** Height of the car's origin above flat ground at rest */
export const RIDE = 0.5
const STIFF = (2 * Math.PI * 2.1) ** 2
const DAMPING = 2 * 0.55 * Math.sqrt(STIFF)
/** Spring squash that holds the car up at rest */
export const SAG = G / STIFF

/** Front left, front right, rear left, rear right. Left is positive. */
export const WHEELS = [
  [WHEEL_X, FRONT],
  [-WHEEL_X, FRONT],
  [WHEEL_X, -REAR],
  [-WHEEL_X, -REAR],
] as const

export interface Wheel {
  /** Spring squash in metres */
  squash: number
  /** 0 in the air, about 1 at rest */
  load: number
  onRoad: boolean
  /** Ground height under the wheel */
  ground: number
}

/** One car. The player and the rivals use exactly the same rules. */
export class Car {
  x = 0
  y = 0
  z = 0
  vx = 0
  vy = 0
  vz = 0
  /** 0 faces +z, positive turns left */
  yaw = 0
  yawRate = 0
  /** Nose up is positive */
  pitch = 0
  pitchRate = 0
  /** Left side up is positive */
  roll = 0
  rollRate = 0
  steer = 0
  gear = 1
  /** 0 idle to 1 limit */
  revs = 0
  throttle = 0
  brake = 0
  handbrake = false
  /** Sideways sliding speed at the tyres, m/s */
  slide = 0
  /** Wheel spin or lock beyond grip, 0 to 1 */
  spin = 0
  airborne = 0
  /** Hardest knock in the last step, m/s. Read and cleared by the race. */
  knock = 0
  landed = 0
  power = 1
  /** 0 to 1, how well this car sits in the hole another one punches in the air */
  draft = 0
  spot = { i: 0, s: 0, side: 0 }
  readonly wheels: Wheel[] = WHEELS.map(() => ({ squash: 0, load: 1, onRoad: true, ground: 0 }))
  readonly spec: CarSpec
  readonly id: CarId
  private shift = 0

  constructor(id: CarId) {
    this.id = id
    this.spec = SPECS[id]
  }

  get speed() {
    return Math.hypot(this.vx, this.vz)
  }
  /** Speed along the nose, negative in reverse */
  get ahead() {
    return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw)
  }
  /** Angle between where the car points and where it goes */
  get slip() {
    if (this.speed < 3) return 0
    return wrapAngle(Math.atan2(this.vx, this.vz) - this.yaw)
  }

  place(land: Land, route: Route, s: number, side: number, speed = 0) {
    const p = route.at(s, side)
    this.x = p.x
    this.z = p.z
    this.yaw = Math.atan2(p.tx, p.tz)
    this.vx = p.tx * speed
    this.vz = p.tz * speed
    this.vy = this.yawRate = this.pitchRate = this.rollRate = this.steer = 0
    this.slide = this.spin = this.airborne = this.knock = this.landed = 0
    this.gear = 1
    const at = WHEELS.map(([l, f]) => {
      const [wx, wz] = this.point(l, f)
      return land.height(wx, wz)
    })
    this.pitch = Math.atan2((at[0] + at[1] - at[2] - at[3]) / 2, FRONT + REAR)
    this.roll = Math.atan2((at[0] + at[2] - at[1] - at[3]) / 2, 2 * WHEEL_X)
    this.y = (at[0] + at[1] + at[2] + at[3]) / 4 + RIDE
    for (const w of this.wheels) w.squash = SAG
    this.spot = route.locate(this.x, this.z)
  }

  /** World position of a point `l` metres left and `f` metres forward of the centre. */
  point(l: number, f: number): [number, number] {
    const s = Math.sin(this.yaw)
    const c = Math.cos(this.yaw)
    return [this.x + s * f + c * l, this.z + c * f - s * l]
  }

  step(land: Land, route: Route, road: Surface, rough: Surface, input: Controls, dt = DT) {
    const { spec } = this
    const sin = Math.sin(this.yaw)
    const cos = Math.cos(this.yaw)
    this.spot = route.locate(this.x, this.z, this.spot.i)

    // --- Springs: four corners against the ground ---
    let up = 0
    let pitchTurn = 0
    let rollTurn = 0
    let grip = 0
    let drag = 0
    let touching = 0
    for (let k = 0; k < 4; k++) {
      const [l, f] = WHEELS[k]
      const w = this.wheels[k]
      const wx = this.x + sin * f + cos * l
      const wz = this.z + cos * f - sin * l
      const h = land.height(wx, wz)
      const arm = this.y + this.pitch * f + this.roll * l
      const squash = h + RIDE + SAG - arm
      w.ground = h
      w.onRoad = Math.abs(this.sideAt(route, wx, wz)) < route.half + 0.5
      if (squash > 0) {
        const speed = this.vy + this.pitchRate * f + this.rollRate * l
        const [gx, gz] = [this.vx, this.vz]
        const rise = (land.height(wx + gx * 0.02, wz + gz * 0.02) - h) / 0.02
        // Beyond its travel the spring meets a rubber stop.
        const stop = Math.max(0, squash - TRAVEL) * STIFF * 4
        const push = Math.max(0, squash * STIFF + stop - (speed - rise) * DAMPING) / 4
        up += push
        pitchTurn += push * f
        rollTurn += push * l
        w.load = clamp((push * 4) / G, 0, 2)
        const s = w.onRoad ? road : rough
        grip += s.grip
        drag += s.drag * (w.onRoad ? 1 : spec.rough)
        touching++
      } else {
        w.load = 0
      }
      w.squash = clamp(squash, -0.12, TRAVEL)
    }
    this.vy += (up - G) * dt
    this.pitchRate += (pitchTurn / 1.5) * dt
    this.rollRate += (rollTurn / 0.42) * dt

    const front = (this.wheels[0].load + this.wheels[1].load) / 2
    const rear = (this.wheels[2].load + this.wheels[3].load) / 2
    if (touching) {
      grip /= touching
      drag /= touching
    }
    const contact = touching / 4

    // --- Tyres: the car as two axles ---
    let ahead = this.vx * sin + this.vz * cos
    let across = this.vx * cos - this.vz * sin
    const speed = Math.hypot(ahead, across)
    const travel = speed > 3 ? Math.atan2(across, Math.abs(ahead)) : 0
    const lock = lerp(0.62, 0.17, smoothstep(6, 52, speed)) * lerp(1, spec.bite, 0.4)
    let want = -input.steer * lock
    // The wheels lean into a slide on their own, as a rally driver would do it.
    if (ahead > 4) want += clamp(travel, -0.7, 0.7) * lerp(0.72, 0.4, Math.abs(input.steer))
    this.steer = damp(this.steer, clamp(want, -0.72, 0.72), 11 * spec.bite, dt)

    this.throttle = input.throttle
    this.handbrake = input.handbrake
    let drive = 0
    let braking = 0
    if (input.throttle > 0) {
      if (ahead < -1) braking = input.throttle
      else {
        const v = Math.max(0, ahead)
        // Strong at first, then fading so the car runs out of breath at its top speed.
        const pull =
          spec.push *
          (1 - (v / (spec.top * Math.sqrt(this.power) * (1 + this.draft * 0.09))) ** 2.2)
        drive =
          input.throttle *
          Math.max(-2, pull) *
          this.power *
          (1 + this.draft * 0.16) *
          (this.shift > 0 ? 0.35 : 1)
      }
    }
    if (input.brake > 0) {
      if (ahead > 1) braking = Math.max(braking, input.brake)
      else if (!input.throttle) drive = -input.brake * 6 * clamp(1 + ahead / 9, 0, 1)
    }
    this.brake = braking
    // Never zero, so a car in the air does not divide by nothing.
    const most = Math.max(0.1, GRIP * grip * spec.grip)
    const hold = GRIP * 0.86 * grip * braking + (input.handbrake ? 4.2 : 0)
    const slowing = Math.min(hold, Math.abs(ahead) / dt) * Math.sign(ahead)
    const along = clamp(drive * contact, -most, most) - slowing * contact
    this.spin = damp(
      this.spin,
      clamp(
        (drive / (most + 0.01)) * (1.35 - speed / 26) -
          0.35 +
          (input.handbrake ? 0.7 : 0) * +(speed > 3),
        0,
        1,
      ) * contact,
      9,
      dt,
    )

    const flow = Math.max(Math.abs(ahead), 3.5)
    const slipF =
      Math.atan2(across + this.yawRate * FRONT, flow) - this.steer * Math.sign(ahead || 1)
    const slipR = Math.atan2(across - this.yawRate * REAR, flow)
    // Power and brakes use up some of what the tyre can hold sideways.
    const used = clamp(Math.abs(along) / (most * 1.25), 0, 0.92)
    const left = Math.sqrt(1 - used * used)
    const holdF = most * lerp(1, left, braking ? 0.75 : 0.3) * clamp(front, 0, 1.35)
    const holdR =
      most * spec.tail * lerp(1, left, 0.85) * clamp(rear, 0, 1.35) * (input.handbrake ? 0.34 : 1)
    const sideF = -tyre(slipF / 0.13) * holdF
    const sideR = -tyre(slipR / 0.15) * holdR
    // Below walking pace the slip angles mean little, so ease the forces out.
    const slow = smoothstep(0.4, 5, speed)
    const lateral = ((sideF + sideR) / 2) * slow
    const turn = ((sideF * FRONT - sideR * REAR) / 2 / 1.25) * slow

    // Weight moves: dive under brakes, squat under power, lean in corners.
    if (touching > 2) {
      this.pitchRate += along * 0.115 * dt
      this.rollRate += lateral * 0.42 * dt
    }

    const [sx, sz] = land.slope(this.x, this.z)
    const push = along - ahead * drag * contact - ahead * Math.abs(ahead) * 0.0009
    this.vx += (sin * push + cos * lateral - sx * G * contact) * dt
    this.vz += (cos * push - sin * lateral - sz * G * contact) * dt
    this.yawRate += turn * dt

    if (contact > 0) {
      ahead = this.vx * sin + this.vz * cos
      across = this.vx * cos - this.vz * sin
      if (slow < 1) {
        // Parking speeds: turn like a trolley, with no sliding.
        const roll = (ahead * Math.tan(this.steer)) / (FRONT + REAR)
        this.yawRate = lerp(damp(this.yawRate, roll, 14, dt), this.yawRate, slow)
        const kept = across * Math.exp(-9 * (1 - slow) * dt)
        this.vx += cos * (kept - across)
        this.vz -= sin * (kept - across)
      }
      // Calms the spin, more so when the driver lets go or the slide gets too deep.
      const deep = smoothstep(0.55, 1.15, Math.abs(travel))
      const same = Math.sign(travel) !== Math.sign(this.yawRate)
      const calm = 1.5 + (1 - Math.abs(input.steer)) * 3.2 + (same ? deep * 9 : 0)
      this.yawRate *= Math.exp(-calm * contact * dt)
      // Hands off the wheel, the nose swings back towards where the car is going.
      this.yawRate += travel * (1 - Math.abs(input.steer)) * 3.5 * slow * contact * dt
      if (!input.throttle && !input.brake && speed < 0.7) {
        this.vx *= Math.exp(-4 * dt)
        this.vz *= Math.exp(-4 * dt)
      }
      this.slide = damp(this.slide, Math.abs(across) * slow, 14, dt)
    } else {
      this.slide = damp(this.slide, 0, 14, dt)
      this.yawRate *= Math.exp(-0.5 * dt)
    }

    // --- Move ---
    if (touching === 0) this.airborne += dt
    else if (this.airborne > 0) {
      if (this.airborne > 0.25) this.landed = Math.max(this.landed, -this.vy)
      this.airborne = 0
    }
    this.x += this.vx * dt
    this.y += this.vy * dt
    this.z += this.vz * dt
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt)
    this.pitch = clamp(this.pitch + this.pitchRate * dt, -0.7, 0.7)
    this.roll = clamp(this.roll + this.rollRate * dt, -0.6, 0.6)
    if (touching === 0) {
      this.pitchRate *= Math.exp(-0.8 * dt)
      this.rollRate *= Math.exp(-1.5 * dt)
    }
    const floor = land.height(this.x, this.z) + 0.2
    if (this.y < floor) {
      this.y = floor
      this.vy = Math.max(0, this.vy)
    }
    this.gears(Math.abs(ahead), dt)
  }

  /** Which side of the centre line a wheel is on, measured from the car's own sample. */
  private sideAt(route: Route, x: number, z: number) {
    const i = this.spot.i
    return (x - route.x[i]) * route.tz[i] - (z - route.z[i]) * route.tx[i]
  }

  private gears(v: number, dt: number) {
    const { top, gears } = this.spec
    // Lower gears are shorter.
    const limit = (g: number) => top * 1.04 * ((g + 0.55) / (gears + 0.55)) ** 1.15
    const now = v / limit(this.gear)
    if (this.shift > 0) this.shift -= dt
    else if (now > 0.97 && this.gear < gears) {
      this.gear++
      this.shift = 0.16
    } else if (this.gear > 1 && v < limit(this.gear - 1) * 0.72) {
      this.gear--
      this.shift = 0.06
    }
    const flare = this.spin * 0.35 + this.throttle * 0.1 + (this.airborne > 0.1 ? 0.25 : 0)
    this.revs = damp(
      this.revs,
      clamp(v / limit(this.gear) + flare * (1 - now * 0.7), 0.1, 1),
      16,
      dt,
    )
  }
}

/** Sideways force against slip: rises to a peak, then stays high so a slide can be held. */
function tyre(x: number) {
  const a = Math.abs(x)
  const f = a < 1 ? a * (2 - a) : 0.86 + 0.14 * Math.exp(-(a - 1) * 0.8)
  return Math.sign(x) * f
}
