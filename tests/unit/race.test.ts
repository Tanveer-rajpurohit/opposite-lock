import { describe, expect, it } from 'vitest'
import { DT, idle } from '../../src/sim/car'
import { COUNTDOWN, formatTime, Race } from '../../src/sim/race'
import { Rival } from '../../src/sim/rival'
import { world } from './help'

const make = () => {
  const { land, solids, place } = world('whitepine')
  return new Race(land, place, land.routes[0], solids, 'mid', 'Medium')
}
const go = (race: Race, secs: number, c = {}) => {
  for (let t = 0; t < secs; t += DT) race.step({ ...idle(), ...c })
}

describe('race', () => {
  it('puts the picked car last on the grid, with the other three designs ahead', () => {
    const race = make()
    expect(race.player.car.id).toBe('mid')
    expect(race.player.place).toBe(4)
    expect(new Set(race.entries.map((e) => e.car.id)).size).toBe(4)
  })
  it('holds everyone until the countdown ends', () => {
    const race = make()
    const s = race.player.car.spot.s
    go(race, COUNTDOWN - 0.1, { throttle: 1 })
    expect(race.phase).toBe('grid')
    expect(race.player.car.spot.s).toBeCloseTo(s, 1)
    expect(race.player.car.revs).toBeGreaterThan(0.35)
    go(race, 3, { throttle: 1 })
    expect(race.phase).toBe('racing')
    expect(race.player.car.speed).toBeGreaterThan(12)
  })
  it('warns when driving the wrong way, and stops warning after', () => {
    const race = make()
    go(race, COUNTDOWN + 0.1)
    const { car } = race.player
    car.place(race.land, race.route, 900, 0)
    car.yaw += Math.PI
    go(race, 3, { throttle: 1 })
    expect(race.wrongWay).toBe(true)
    race.putBack(race.player)
    go(race, 0.5, { throttle: 1 })
    expect(race.wrongWay).toBe(false)
  })
  it('puts a car back on the road, clear of the others', () => {
    const race = make()
    go(race, COUNTDOWN + 0.1)
    const [a] = race.entries
    a.car.place(race.land, race.route, 700, 0)
    const { car } = race.player
    car.place(race.land, race.route, 704, 0)
    race.putBack(race.player)
    expect(Math.hypot(a.car.x - car.x, a.car.z - car.z)).toBeGreaterThan(4)
    expect(Math.abs(car.spot.side)).toBeLessThan(race.route.half)
  })
  it('brings back a player who wanders off', () => {
    const race = make()
    go(race, COUNTDOWN + 0.1)
    let resets = 0
    race.onReset = () => resets++
    race.player.car.x += 170
    go(race, 0.2)
    expect(resets).toBe(1)
    expect(Math.abs(race.player.car.spot.side)).toBeLessThan(4)
  })
  it('keeps the finishing order and lets everyone roll to a stop', () => {
    const race = make()
    const driver = new Rival('Hard', 0)
    const cars = race.entries.map((e) => e.car)
    while (!race.player.time && race.clock < 200) {
      driver.think(race.player.car, race.line, race.route, cars, 0, DT)
      race.step(driver.input)
    }
    expect(race.phase).toBe('finished')
    const { place, time } = race.player
    go(race, 25)
    expect(race.player).toMatchObject({ place, time })
    const order = [...race.entries].sort((a, b) => a.place - b.place).map((e) => e.time)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    for (const e of race.entries) expect(e.car.speed).toBeLessThan(2)
  })
  it('puts back a player who is wedged against something', () => {
    const race = make()
    go(race, COUNTDOWN + 0.1)
    const { car } = race.player
    car.place(race.land, race.route, 600, 0)
    // A wall of rocks right across the nose
    const [x, z] = car.point(0, 3.2)
    for (const k of [-1.5, 0, 1.5])
      race.solids.add(x + k * Math.cos(car.yaw), z - k * Math.sin(car.yaw), 1)
    let resets = 0
    race.onReset = (e) => {
      if (e === race.player) resets++
    }
    go(race, 3, { throttle: 1 })
    expect(resets).toBe(0)
    go(race, 3, { throttle: 1 })
    expect(resets).toBeGreaterThan(0)
  })
  it('never lets cars drive through each other, and a hit changes both', () => {
    const race = make()
    go(race, COUNTDOWN + 0.1)
    const a = race.entries[0].car
    const b = race.player.car
    a.place(race.land, race.route, 620, 0, 5)
    b.place(race.land, race.route, 610, 0, 30)
    let closest = 99
    for (let t = 0; t < 1; t += DT) {
      race.step({ ...idle(), throttle: 1 })
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z))
    }
    expect(closest).toBeGreaterThan(1.7)
    expect(a.speed).toBeGreaterThan(9)
  })
  it('gives the same race at any screen speed', () => {
    // The game feeds whole steps, so 30 and 144 fps differ only in how steps are grouped.
    const play = (fps: number) => {
      const race = make()
      let owed = 0
      let steps = 0
      while (steps < 1200) {
        owed += 1 / fps
        while (owed >= DT && steps < 1200) {
          race.step({ ...idle(), throttle: 1, steer: 0.1 })
          owed -= DT
          steps++
        }
      }
      return [race.player.car.x, race.player.car.z, race.entries[0].car.x]
    }
    expect(play(30)).toEqual(play(144))
  })
  it('formats times', () => {
    expect(formatTime(83.456)).toBe('1:23.46')
    expect(formatTime(59.999)).toBe('1:00.00')
  })
})
