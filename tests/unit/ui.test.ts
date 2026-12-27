import { describe, expect, it } from 'vitest'
import { record, type Save } from '../../src/core/save'
import { PLACES } from '../../src/sim/places'
import { Route } from '../../src/sim/route'
import { LIGHTS, lights, speedIn } from '../../src/ui/hud'
import { trace } from '../../src/ui/trace'

describe('readout', () => {
  it('lights up from none to all twelve', () => {
    expect(lights(0.1)).toBe(0)
    expect(lights(1)).toBe(LIGHTS)
    expect(lights(0.55)).toBeGreaterThan(4)
    expect(lights(0.55)).toBeLessThan(9)
  })
  it('converts speed', () => {
    expect(speedIn(52.75, 'mph')).toBe(118)
    expect(speedIn(10, 'km/h')).toBe(36)
  })
})
describe('route drawing', () => {
  it('stays inside its box, starts at the bottom and turns the way the road does', () => {
    const r = new Route(PLACES.whitepine.routes[0])
    const t = trace(r, 96, 200)
    const pts = [...t.path.matchAll(/([\d.-]+) ([\d.-]+)/g)].map((m) => [+m[1], +m[2]])
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(96)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(200)
    }
    expect(pts[0][1]).toBeGreaterThan(pts[pts.length - 1][1])
    const i = r.bend.findIndex((b, k) => k > 60 && b > 0.004)
    const [a, b] = [t.at(i), t.at(i + 40)]
    // First real bend is to the left, so the line leans left compared with straight on.
    const before = t.at(i - 10)
    const turn = (a[0] - before[0]) * (b[1] - a[1]) - (a[1] - before[1]) * (b[0] - a[0])
    expect(turn).toBeLessThan(0)
  })
})
describe('best times', () => {
  it('keeps the quickest time and the best place separately', () => {
    const s = { best: {} } as Save
    expect(record(s, 'a/b', 90, 1, 'hatch')).toBe(true)
    expect(record(s, 'a/b', 95, 2, 'mid')).toBe(false)
    expect(s.best['a/b']).toEqual({ time: 90, place: 1, car: 'hatch' })
    expect(record(s, 'a/b', 80, 3, 'mid')).toBe(true)
    expect(s.best['a/b']).toEqual({ time: 80, place: 1, car: 'mid' })
  })
})
