import { describe, expect, it } from 'vitest'
import { unpack, unzip } from '../../src/car/unpack'
import { CAR_IDS } from '../../src/sim/car'

const files = import.meta.glob<string>('../../src/car/models/*.car', {
  query: '?inline',
  import: 'default',
  eager: true,
})
/** The same road the game takes: fetch, unzip, unpack. */
const read = async (id: string) =>
  unpack(await unzip((await fetch(files[`../../src/car/models/${id}.car`])).body!))

describe.each(CAR_IDS)('%s model', async (id) => {
  const [body, wheel] = await read(id)
  it('is a car-sized body and a round wheel', () => {
    const span = (m: typeof body, c: number) => {
      const v = m.position.filter((_, k) => k % 3 === c)
      return (
        ((v.reduce((a, b) => Math.max(a, b)) - v.reduce((a, b) => Math.min(a, b))) / 65535) * m.size
      )
    }
    expect(span(body, 0)).toBeGreaterThan(1.6)
    expect(span(body, 0)).toBeLessThan(2.3)
    expect(span(body, 2)).toBeGreaterThan(3.6)
    expect(span(body, 2)).toBeLessThan(4.7)
    expect(span(wheel, 1)).toBeCloseTo(0.66, 1)
    expect(span(wheel, 2)).toBeCloseTo(span(wheel, 1), 1)
  })
  it('has whole triangles, real directions and known materials', () => {
    for (const m of [body, wheel]) {
      const n = m.position.length / 3
      expect(m.index.length % 3).toBe(0)
      expect(m.index.every((i) => i < n)).toBe(true)
      for (let k = 0; k < n; k++) {
        const l = Math.hypot(m.normal[k * 4], m.normal[k * 4 + 1], m.normal[k * 4 + 2]) / 127
        if (Math.abs(l - 1) > 0.03 || m.extra[k * 4] > 14) throw Error(`corner ${k}`)
      }
    }
  })
})
it('refuses anything else', () => {
  expect(() => unpack(new ArrayBuffer(4))).toThrow('Not a car file')
  expect(() => unpack(new TextEncoder().encode('<!doctype html>').buffer)).toThrow('Not a car file')
})
