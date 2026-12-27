import { expect, open, race, test } from './help'

/** Reads the picture of tyre marks at a place, 0 where nobody has driven. */
test('G8: all four cars leave marks that stay, and get dirty', async ({ page }) => {
  await open(page)
  await race(page)
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(3500)
  await page.keyboard.up('KeyW')
  const seen = await page.evaluate(async () => {
    const g = window.game
    const t = (g as unknown as { trails: { count: number; target: { width: number } } }).trails
    const first = t.count
    const car = g.race!.player.car
    // A spot behind the car that it has just driven over
    const s = Math.sin(car.yaw)
    const c = Math.cos(car.yaw)
    const read = () => {
      const cam = g.camera.position
      const f = g.camera.getWorldDirection(cam.clone())
      const w = t.target.width
      const mid = [cam.x + f.x * 55, cam.z + f.z * 55]
      let most = 0
      for (const side of [-0.78, 0.78]) {
        const x = car.x - s * 3 + c * side
        const z = car.z - c * 3 - s * side
        const px = Math.round(((x - mid[0]) / 150 + 0.5) * w)
        const py = Math.round(((z - mid[1]) / 150 + 0.5) * w)
        const out = new Uint16Array(9 * 9 * 4)
        g.pipe.renderer.readRenderTargetPixels(t.target as never, px - 4, py - 4, 9, 9, out)
        for (let k = 0; k < out.length; k += 4) most = Math.max(most, out[k])
      }
      return most
    }
    const now = read()
    await new Promise((r) => setTimeout(r, 900))
    return { first, now, later: read(), wheels: g.race!.entries.length * 4 }
  })
  expect(seen.first).toBeGreaterThan(seen.wheels * 5)
  expect(seen.now).toBeGreaterThan(0)
  // Marks outlive a change of picture quality.
  const kept = await page.evaluate(() => {
    const g = window.game as unknown as { trails: { count: number }; setQuality(q: string): void }
    const before = g.trails.count
    g.setQuality('Medium')
    const after = g.trails.count
    g.setQuality('Low')
    return after >= before
  })
  expect(kept).toBe(true)
  expect(seen.later).toBeGreaterThan(0)
  // Each car on its own: marks from every wheel, near or far, and spray in the air.
  const each = await page.evaluate(async () => {
    const g = window.game as unknown as {
      trails: { press: (id: number, ...r: number[]) => void }
      spray: { add: (...a: unknown[]) => void }
      race: NonNullable<typeof window.game.race>
    }
    const seen = new Set<number>()
    let puffs = 0
    const press = g.trails.press.bind(g.trails)
    g.trails.press = (id, ...r) => {
      seen.add(id)
      press(id, ...r)
    }
    const add = g.spray.add.bind(g.spray)
    g.spray.add = (...a) => {
      puffs++
      add(...a)
    }
    // One rival far ahead, out of sight
    const { race } = g
    race.entries[0].car.place(race.land, race.route, race.player.car.spot.s + 700, 0, 20)
    await new Promise((r) => setTimeout(r, 1200))
    return { wheels: seen.size, puffs }
  })
  expect(each.wheels).toBe(16)
  expect(each.puffs).toBeGreaterThan(10)
  const dirt = await page.evaluate(() => {
    const v = (window.game as unknown as { views: Map<string, { dirt: number }> }).views
    return [...v.values()].map((c) => c.dirt)
  })
  for (const d of dirt) expect(d).toBeGreaterThan(0.22)
})
