import { describe, expect, it } from 'vitest'
import { Pace } from '../../src/core/pace'
import { clean } from '../../src/core/save'

describe('stored choices', () => {
  const base = clean({})
  it('falls back to defaults for anything that is not a save', () => {
    for (const bad of [null, 7, 'x', [], [1, 2], { settings: 3, best: 'no' }])
      expect(clean(bad)).toEqual(base)
  })
  it('replaces only the broken parts', () => {
    const s = clean({
      map: 'atlantis',
      route: 5,
      car: 'mid',
      level: 'Hard',
      camera: '1',
      settings: { volume: 'loud', muted: true, quality: 'Ultra', units: 'km/h' },
      best: { 'whitepine/valley': { time: 80, place: 2, car: 'boat' }, x: { time: null }, y: 4 },
    })
    expect(s).toMatchObject({ map: base.map, route: 0, car: 'mid', level: 'Hard', camera: 0 })
    expect(s.settings).toEqual({ ...base.settings, muted: true, units: 'km/h' })
    expect(s.best).toEqual({ 'whitepine/valley': { time: 80, place: 2, car: 'hatch' } })
  })
  it('keeps a good save exactly', () => {
    const good = { ...base, map: 'blacksand' as const, camera: 2 as const }
    expect(clean(JSON.parse(JSON.stringify(good)))).toEqual(good)
  })
})
describe('automatic quality', () => {
  const run = (p: Pace, dt: number, secs: number) => {
    let slow = false
    for (let t = 0; t < secs; t += dt) slow = p.tooSlow(dt) || slow
    return slow
  }
  it('drops for a machine that is really slow, not for one long stall', () => {
    expect(run(new Pace(), 1 / 35, 4)).toBe(true)
    expect(run(new Pace(), 1 / 60, 8)).toBe(false)
    const p = new Pace()
    expect(p.tooSlow(4)).toBe(false)
    expect(run(p, 1 / 60, 8)).toBe(false)
  })
})
