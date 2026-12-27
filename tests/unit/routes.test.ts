import { describe, expect, it } from 'vitest'
import { Land, N } from '../../src/sim/land'
import { MAP_IDS } from '../../src/sim/places'
import { STEP } from '../../src/sim/route'
import { world } from './help'

describe.each(MAP_IDS)('%s', (map) => {
  const { land, solids, place } = world(map)
  it('has no broken heights', () => {
    for (let k = 0; k < N * N; k += 7)
      if (!Number.isFinite(land.heights[k])) throw Error(`cell ${k}`)
  })
  it('builds the same land every time', () => {
    const again = Land.now(place).heights
    for (let k = 0; k < N * N; k += 97) if (again[k] !== land.heights[k]) throw Error(`cell ${k}`)
  })
  it.each([0, 1])('road %i can be driven', (k) => {
    const r = land.routes[k]
    let tight = Infinity
    let steep = 0
    let low = Infinity
    let gap = 0
    for (let i = 3; i < r.n - 3; i++) {
      tight = Math.min(tight, 1 / Math.max(1e-6, Math.abs(r.bend[i])))
      steep = Math.max(steep, Math.abs(r.y[i + 1] - r.y[i]) / STEP)
      low = Math.min(low, r.y[i])
      gap = Math.max(gap, Math.abs(land.height(r.x[i], r.z[i]) - r.y[i]))
    }
    console.log(map, k, { km: r.length / 1000, tight, steep, gap })
    expect(r.length).toBeGreaterThan(2800)
    expect(r.length).toBeLessThan(5200)
    expect(tight).toBeGreaterThan(14)
    expect(steep).toBeLessThan(place.grade + 0.01)
    expect(low).toBeGreaterThan(land.water + 1)
    expect(gap).toBeLessThan(0.45)
  })
  it('never lets a road cross itself or the other one', () => {
    const [a, b] = land.routes
    for (const r of [a, b]) {
      for (let i = 0; i < r.n; i += 2) {
        for (let j = i + 34; j < r.n; j += 2) {
          const d = Math.hypot(r.x[i] - r.x[j], r.z[i] - r.z[j])
          if (d < 34) throw Error(`${r.def.id} meets itself at ${r.x[i]}, ${r.z[i]}`)
        }
      }
    }
    for (let i = 0; i < a.n; i += 2) {
      for (let j = 0; j < b.n; j += 2) {
        expect(Math.hypot(a.x[i] - b.x[j], a.z[i] - b.z[j])).toBeGreaterThan(60)
      }
    }
  })
  it('makes the two roads clearly different', () => {
    const turns = land.routes.map((r) => r.bend.reduce((s, b) => s + Math.abs(b), 0) / r.n)
    expect(turns[1] / turns[0]).toBeGreaterThan(1.35)
  })
  it('keeps trees and rocks off the road', () => {
    for (let k = 0; k < solids.x.length; k++) {
      for (const r of land.routes) {
        const spot = r.locate(solids.x[k], solids.z[k])
        const d = Math.hypot(solids.x[k] - r.x[spot.i], solids.z[k] - r.z[spot.i])
        expect(d - solids.r[k]).toBeGreaterThan(r.half + 0.8)
      }
    }
  })
})
