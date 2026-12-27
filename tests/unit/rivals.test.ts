import { describe, expect, it } from 'vitest'
import { DT, idle } from '../../src/sim/car'
import { MAP_IDS } from '../../src/sim/places'
import { formatTime, Race } from '../../src/sim/race'
import { type Level, Rival } from '../../src/sim/rival'
import { world } from './help'

/** A whole race where the player's seat is taken by another computer driver. */
function run(map: (typeof MAP_IDS)[number], route: 0 | 1, level: Level, me: Level) {
  const { land, solids, place } = world(map)
  const race = new Race(land, place, land.routes[route], solids, 'hatch', level)
  const driver = new Rival(me, 0)
  const cars = race.entries.map((e) => e.car)
  const log = { resets: 0, passes: 0, off: 0, air: 0, knocks: 0, power: 0, slide: 0, max: 0 }
  race.onReset = () => log.resets++
  let order = ''
  let steps = 0
  while (race.entries.some((e) => !e.time) && race.clock < 400) {
    if (driver.think(race.player.car, race.line, race.route, cars, 0, DT)) race.putBack(race.player)
    race.player.car.power = 1
    race.step(race.player.time ? idle() : driver.input)
    const now = race.entries.map((e) => e.place).join('')
    if (order && now !== order) log.passes++
    order = now
    for (const e of race.entries) {
      if (e.time) continue
      if (Math.abs(e.car.spot.side) > race.route.half + 1) log.off++
      if (e.car.airborne) log.air += DT
      if (e.car.knock > 2) log.knocks++
      if (Math.abs(e.car.slip) > 0.2) log.slide++
      log.max = Math.max(log.max, e.car.speed)
      e.car.knock = 0
      if (e.rival) log.power = Math.max(log.power, e.car.power)
      steps++
    }
  }
  return { race, ...log, off: log.off / steps, slide: log.slide / steps }
}

const places: number[] = []
describe.each(MAP_IDS)('%s', (map) => {
  it.each([0, 1] as const)('route %i: everyone finishes a real race', (route) => {
    const r = run(map, route, 'Medium', 'Hard')
    console.log(
      map,
      route,
      r.race.entries.map((e) => `${e.car.id} ${formatTime(e.time)}`).join('  '),
      `resets ${r.resets} passes ${r.passes} off ${r.off.toFixed(3)} air ${r.air.toFixed(1)} knocks ${r.knocks} slide ${r.slide.toFixed(3)} max ${r.max.toFixed(0)}`,
    )
    const times = r.race.entries.map((e) => e.time)
    for (const t of times) {
      expect(t).toBeGreaterThan(55)
      expect(t).toBeLessThan(200)
    }
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(30)
    expect(r.resets).toBeLessThanOrEqual(2)
    expect(r.passes).toBeGreaterThan(0)
    places.push(r.race.player.place)
    expect(r.off).toBeLessThan(0.08)
    // A rival's engine never beats the player's own, whatever the gap.
    expect(r.power).toBeLessThanOrEqual(1)
    expect(r.power).toBeGreaterThan(0.8)
  })
})
describe('levels', () => {
  it('lets a quicker driver who starts last get past in most races', () => {
    // One bump can ruin a race, so this looks at all eight together.
    expect(places).toHaveLength(8)
    expect(places.filter((p) => p < 4).length).toBeGreaterThanOrEqual(6)
  })
  it('easy rivals lose to a good driver and hard ones beat a weak one', () => {
    expect(run('whitepine', 0, 'Easy', 'Hard').race.player.place).toBe(1)
    expect(run('whitepine', 0, 'Hard', 'Easy').race.player.place).toBe(4)
  })
})
