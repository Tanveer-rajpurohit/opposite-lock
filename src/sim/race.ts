import { CAR_IDS, Car, type CarId, type Controls, DT, idle } from './car'
import { hitCars, hitSolids } from './contact'
import type { Land } from './land'
import type { Place } from './places'
import { type Level, RacingLine, Rival } from './rival'
import type { Route } from './route'
import type { Solids } from './scatter'

export type Phase = 'grid' | 'racing' | 'finished'
export const COUNTDOWN = 3.6

export interface Entry {
  car: Car
  rival: Rival | null
  /** Race time at the finish, 0 while still driving */
  time: number
  place: number
  /** Seconds since the car was put back on the road, for blinking */
  reset: number
}

/** A whole race with no graphics: used by the game and, at full speed, by the tests. */
export class Race {
  phase: Phase = 'grid'
  /** Negative during the countdown */
  clock = -COUNTDOWN
  readonly entries: Entry[]
  readonly player: Entry
  readonly line: RacingLine
  wrongWay = false
  onReset: (e: Entry) => void = () => {}
  private lost = 0
  private wrong = 0
  private wedged = 0
  private readonly cars: Car[]
  readonly land: Land
  readonly place: Place
  readonly route: Route
  readonly solids: Solids

  constructor(
    land: Land,
    place: Place,
    route: Route,
    solids: Solids,
    pick: CarId,
    level: Level,
    line = new RacingLine(route, place),
  ) {
    this.land = land
    this.place = place
    this.route = route
    this.solids = solids
    this.line = line
    const others = CAR_IDS.filter((c) => c !== pick)
    // The player starts last, as in the reel, with three cars to catch.
    this.entries = [...others, pick].map((id, k) => {
      const car = new Car(id)
      car.place(land, route, route.start - 6 - k * 7.5, k % 2 ? -1.9 : 1.9)
      const rival = k < 3 ? new Rival(level, k as 0 | 1 | 2) : null
      return { car, rival, time: 0, place: k + 1, reset: 9 }
    })
    this.player = this.entries[3]
    this.cars = this.entries.map((e) => e.car)
  }

  /** 0 to 1 along the route */
  progress(e: Entry) {
    const r = this.route
    return Math.min(1, Math.max(0, (e.car.spot.s - r.start) / (r.finish - r.start)))
  }

  step(input: Controls) {
    this.clock += DT
    if (this.phase === 'grid' && this.clock >= 0) this.phase = 'racing'
    const me = this.player.car
    this.slipstream()
    for (const e of this.entries) {
      e.reset += DT
      let c = input
      const { car } = e
      if (e.rival) {
        const gap = e.time || this.player.time ? 0 : car.spot.s - me.spot.s
        const lost = e.rival.think(car, this.line, this.route, this.cars, gap, DT)
        if (lost && !e.time && this.clock > 0) {
          this.putBack(e)
        }
        c = e.rival.input
      }
      if (this.phase === 'grid') c = { ...HELD, throttle: c.throttle, steer: e.rival ? 0 : c.steer }
      if (e.time) c = this.coast(e)
      if (this.phase === 'grid') {
        // Held on the line: revs rise, the car stays.
        const { x, z, yaw } = car
        car.step(this.land, this.route, this.place.road, this.place.rough, { ...c, throttle: 0 })
        Object.assign(car, { x, z, yaw, vx: 0, vz: 0, yawRate: 0 })
        car.revs += (0.12 + c.throttle * 0.55 - car.revs) * 0.12
      } else {
        car.step(this.land, this.route, this.place.road, this.place.rough, c)
        hitSolids(car, this.solids)
      }
    }
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) hitCars(this.cars[a], this.cars[b])
    }
    for (const e of this.entries) {
      if (!e.time && e.car.spot.s >= this.route.finish) e.time = this.clock
      if (this.drowned(e.car)) this.putBack(e)
    }
    if (this.player.time) this.phase = 'finished'
    this.rank()
    this.watch()
  }

  /** Sitting right behind another car is worth a little speed, for everyone alike. */
  private slipstream() {
    for (const a of this.cars) {
      let best = 0
      for (const b of this.cars) {
        const ds = b.spot.s - a.spot.s
        if (ds < 3 || ds > 32 || a.speed < 18) continue
        const line = 1 - Math.abs(b.spot.side - a.spot.side) / 2.6
        best = Math.max(best, Math.min(1, line * 1.4) * (1 - ds / 32))
      }
      a.draft += (Math.max(0, best) - a.draft) * DT * 2.5
    }
  }

  /** After the line, everyone rolls to a stop on the road. */
  private coast(e: Entry): Controls {
    const c = idle()
    const { car } = e
    const to = this.route.at(car.spot.s + 14, (e.place - 2.5) * 1.8)
    const err = Math.atan2(to.x - car.x, to.z - car.z) - car.yaw
    c.steer =
      car.speed > 1 ? Math.max(-1, Math.min(1, -Math.atan2(Math.sin(err), Math.cos(err)) * 2.5)) : 0
    // One behind another, so nobody stops on somebody's roof.
    const stop = this.route.length - 40 - e.place * 11
    const left = stop - car.spot.s
    c.brake = car.speed > 0.5 && car.speed ** 2 > 2 * 7 * Math.max(left, 0) ? 1 : 0
    if (left > 12 && car.speed < 12) c.throttle = 0.4
    return c
  }

  private rank() {
    const order = [...this.entries].sort((a, b) => {
      if (a.time && b.time) return a.time - b.time
      if (a.time || b.time) return a.time ? -1 : 1
      return b.car.spot.s - a.car.spot.s
    })
    for (let k = 0; k < 4; k++) order[k].place = k + 1
  }

  /** Notices driving the wrong way, and brings a lost player home. */
  private watch() {
    const { car } = this.player
    if (this.phase !== 'racing') {
      this.wrongWay = false
      return
    }
    // Pushing hard and going nowhere: wedged against something.
    const push = car.throttle > 0.3 || car.brake > 0.3
    this.wedged = push && car.speed < 1.5 && this.clock > 2 ? this.wedged + DT : 0
    if (this.wedged > 3.5) this.putBack(this.player)
    const i = car.spot.i
    const back = car.vx * this.route.tx[i] + car.vz * this.route.tz[i] < -4
    this.wrong = back ? this.wrong + DT : 0
    this.wrongWay = this.wrong > 0.9
    const far = Math.hypot(car.x - this.route.x[i], car.z - this.route.z[i])
    this.lost = far > 60 ? this.lost + DT : 0
    if (far > 130 || this.lost > 6) this.putBack(this.player)
  }

  private drowned(car: Car) {
    return car.y < this.land.water - 0.1
  }

  putBack(e: Entry) {
    if (this.phase === 'grid') return
    const s = Math.max(this.route.start, e.car.spot.s - 4)
    // Never on top of someone else.
    const free = [0, 2, -2, 0, 2, -2, 0]
    let back = 0
    let side = 0
    for (const f of free) {
      const p = this.route.at(s - back, f)
      if (this.cars.every((o) => o === e.car || Math.hypot(o.x - p.x, o.z - p.z) > 4.5)) {
        side = f
        break
      }
      back += 3
    }
    e.car.place(this.land, this.route, s - back, side, 8)
    e.rival?.freed()
    e.reset = 0
    if (e === this.player) this.lost = this.wrong = this.wedged = 0
    this.onReset(e)
  }
}
const HELD: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: false }

export const formatTime = (t: number) => {
  const h = Math.round(t * 100)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(h / 6000)}:${pad(Math.floor(h / 100) % 60)}.${pad(h % 100)}`
}
