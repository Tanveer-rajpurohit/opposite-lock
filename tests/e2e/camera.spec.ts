import { expect, open, race, test } from './help'

test('G9: three cameras, remembered', async ({ page }) => {
  await open(page)
  await race(page)
  const away = () =>
    page.evaluate(async () => {
      const g = window.game
      await new Promise((r) => setTimeout(r, 400))
      const c = g.race!.player.car
      return Math.hypot(g.camera.position.x - c.x, g.camera.position.z - c.z)
    })
  const chase = await away()
  await page.keyboard.press('KeyC')
  const far = await away()
  await page.keyboard.press('KeyC')
  const bonnet = await away()
  expect(chase).toBeGreaterThan(3.5)
  expect(far).toBeGreaterThan(chase + 1.5)
  expect(bonnet).toBeLessThan(1.5)
  expect(await page.evaluate(() => window.game.save.camera)).toBe(2)
})
