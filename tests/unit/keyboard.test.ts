import { describe, expect, it } from 'vitest'
import { easeKey } from '../../src/core/input'
import { wrapAngle } from '../../src/core/math'
import { Car, DT, idle } from '../../src/sim/car'
import { hitSolids } from '../../src/sim/contact'
import { MAP_IDS } from '../../src/sim/places'
import { RacingLine } from '../../src/sim/rival'
import { world } from './help'

/** Someone with arrow keys: full lock or nothing, and a fifth of a second to react. */
describe.each(MAP_IDS)('%s with a keyboard', (map) => {
  it.each([0, 1])('road %i can be driven cleanly', (k) => {
    const { land, place, solids } = world(map)
    const route = land.routes[k]
    const line = new RacingLine(route, place)
    const car = new Car('hatch')
    car.place(land, route, route.start, 0)
    let steer = 0
    let off = 0
    let t = 0
    let lost = 0
    let resets = 0
    const seen: { turn: number; go: number; stop: number }[] = []
    while (car.spot.s < route.finish && t < 260) {
      const v = car.speed
      const to = route.at(car.spot.s + 7 + v * 0.55)
      const going = v > 5 ? Math.atan2(car.vx, car.vz) : car.yaw
      // People look ahead: they let go before the car is pointing the right way.
      const err = wrapAngle(Math.atan2(to.x - car.x, to.z - car.z) - going - car.yawRate * 0.3)
      const limit = Math.min(line.at(line.speed, car.spot.s + v * 0.5), 60) * 0.8
      seen.push({
        turn: Math.abs(err) < 0.07 ? 0 : -Math.sign(err),
        go: v < limit ? 1 : 0,
        stop: v > limit + 4 ? 1 : 0,
      })
      const did = seen[Math.max(0, seen.length - 24)]
      steer = easeKey(steer, did.turn, v, DT)
      car.step(land, route, place.road, place.rough, {
        ...idle(),
        steer,
        throttle: did.go,
        brake: did.stop,
      })
      hitSolids(car, solids)
      if (Math.abs(car.spot.side) > route.half + 0.8) off += DT
      // Off for long or facing backwards: press R, as anyone would.
      const bad = Math.abs(car.spot.side) > route.half + 8 || Math.abs(car.slip) > 1.7
      lost = bad ? lost + DT : 0
      if (lost > 1) {
        car.place(land, route, car.spot.s, 0, 8)
        steer = lost = 0
        resets++
      }
      t += DT
    }
    console.log(map, k, `time ${t.toFixed(1)} off ${off.toFixed(1)} resets ${resets}`)
    expect(car.spot.s).toBeGreaterThanOrEqual(route.finish)
    expect(resets).toBeLessThanOrEqual(1)
    expect(off / t).toBeLessThan(0.1)
  })
})
