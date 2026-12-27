import { describe, expect, it } from 'vitest'
import { CAR_IDS, Car, type CarId, type Controls, DT, idle, RIDE } from '../../src/sim/car'
import type { Land } from '../../src/sim/land'
import type { Surface } from '../../src/sim/places'
import { Route } from '../../src/sim/route'

const flat = { height: () => 0, slope: () => [0, 0], water: -99 } as unknown as Land
const long = new Route({
  id: 't',
  name: '',
  line: '',
  half: 500,
  points: [
    [0, 0],
    [0, 2000],
    [0, 6000],
  ],
})
const road: Surface = { grip: 1, drag: 0.008 }
const rough: Surface = { grip: 0.65, drag: 0.25 }

function drive(car: Car, secs: number, c: Partial<Controls>, each?: () => void, on = road) {
  for (let t = 0; t < secs; t += DT) {
    car.step(flat, long, on, rough, { ...idle(), ...c })
    each?.()
  }
}
const fresh = (id: CarId = 'hatch', speed = 0) => {
  const car = new Car(id)
  car.place(flat, long, 60, 0, speed)
  return car
}

describe('car', () => {
  it('sits still and level at rest', () => {
    const car = fresh()
    drive(car, 3, {})
    expect(car.speed).toBeLessThan(0.01)
    expect(car.y).toBeCloseTo(RIDE, 2)
    expect(Math.abs(car.pitch) + Math.abs(car.roll)).toBeLessThan(0.01)
  })
  it('pulls away hard and settles near its top speed', () => {
    const car = fresh()
    drive(car, 3.5, { throttle: 1 })
    expect(car.speed).toBeGreaterThan(24)
    drive(car, 25, { throttle: 1 })
    expect(car.speed).toBeGreaterThan(47)
    expect(car.speed).toBeLessThan(car.spec.top)
  })
  it('stops from speed, then backs up', () => {
    const car = fresh('hatch', 40)
    drive(car, 4.2, { brake: 1 })
    expect(car.ahead).toBeLessThan(1)
    drive(car, 2, { brake: 1 })
    expect(car.ahead).toBeLessThan(-2)
  })
  it('turns the way it is steered', () => {
    const right = fresh('hatch', 20)
    drive(right, 1, { steer: 1, throttle: 0.5 })
    expect(right.x).toBeLessThan(-1)
    const left = fresh('hatch', 20)
    drive(left, 1, { steer: -1, throttle: 0.5 })
    expect(left.x).toBeCloseTo(-right.x, 3)
  })
  it('slides on the handbrake and can be caught again', () => {
    const car = fresh('hatch', 28)
    drive(car, 0.9, { steer: 1, handbrake: true })
    expect(Math.abs(car.slip)).toBeGreaterThan(0.3)
    drive(car, 1.6, { throttle: 0.6 })
    expect(Math.abs(car.slip)).toBeLessThan(0.12)
    expect(car.ahead).toBeGreaterThan(12)
  })
  it('holds a power slide without spinning round', () => {
    const car = fresh('hatch', 24)
    drive(car, 0.5, { steer: 1, handbrake: true })
    let worst = 0
    drive(car, 4, { steer: 1, throttle: 1 }, () => {
      worst = Math.max(worst, Math.abs(car.slip))
    })
    expect(worst).toBeLessThan(1.35)
    expect(car.speed).toBeGreaterThan(9)
  })
  it.each(CAR_IDS)('%s never spins from any mix of inputs', (id) => {
    for (const speed of [12, 25, 40, 52]) {
      for (const c of [
        { steer: 1, throttle: 1 },
        { steer: 1, brake: 1 },
        { steer: 1, throttle: 1, handbrake: true },
      ]) {
        const car = fresh(id, speed)
        drive(car, 1.2, c)
        drive(car, 2.5, { throttle: 0.5 })
        expect(Math.abs(car.slip)).toBeLessThan(0.35)
        expect(Number.isFinite(car.x + car.y + car.z)).toBe(true)
      }
    }
  })
  it('is slower off the road', () => {
    const a = fresh('hatch', 30)
    const b = fresh('hatch', 30)
    drive(a, 4, { throttle: 1 })
    drive(b, 4, { throttle: 1 }, undefined, rough)
    expect(b.speed).toBeLessThan(a.speed - 8)
  })
  it('lands from a drop without bouncing away', () => {
    const car = fresh('hatch', 30)
    car.y += 2
    drive(car, 2.5, { throttle: 1 })
    expect(car.y).toBeCloseTo(RIDE, 1)
    expect(car.landed).toBeGreaterThan(3)
  })
  it('gains a little speed in a slipstream', () => {
    const [a, b] = [fresh('hatch', 45), fresh('hatch', 45)]
    b.draft = 1
    drive(a, 4, { throttle: 1 })
    drive(b, 4, { throttle: 1 })
    expect(b.speed - a.speed).toBeGreaterThan(1)
    expect(b.speed - a.speed).toBeLessThan(6)
  })
  it('gives every car its own character', () => {
    const table = CAR_IDS.map((id) => {
      const quick = fresh(id)
      drive(quick, 3, { throttle: 1 })
      const start = quick.speed
      drive(quick, 30, { throttle: 1 })
      const turn = fresh(id, 25)
      drive(turn, 1.5, { steer: 1, throttle: 0.4 })
      return { id, start, top: quick.speed, turn: Math.abs(turn.yaw), slip: Math.abs(turn.slip) }
    })
    console.table(table)
    const best = (k: 'start' | 'top' | 'turn') => [...table].sort((a, b) => b[k] - a[k])[0].id
    expect(best('top')).toBe('coupe')
    expect(best('start')).toBe('mid')
    for (const k of ['start', 'top', 'turn'] as const) {
      expect(new Set(table.map((t) => t[k].toFixed(2))).size).toBe(4)
    }
  })
})
