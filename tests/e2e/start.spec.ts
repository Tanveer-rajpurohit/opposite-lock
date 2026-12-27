import { MAP_IDS } from '../../src/sim/places'
import { expect, open, race, ready, test } from './help'

test('G1: pick a place, road, car and rivals, race, and find the choices kept', async ({
  page,
}) => {
  await open(page)
  await page.getByText('Rainwood').click()
  await expect(page.locator('#start')).toBeDisabled()
  await ready(page)
  await page.getByText('Forest climb').click()
  await page.getByRole('radio', { name: /Number 31/ }).check({ force: true })
  await page.getByText('Hard', { exact: true }).click()
  await race(page)
  const chosen = () =>
    page.evaluate(() => {
      const { save, race } = window.game
      return [save.map, race!.route.def.id, race!.player.car.id, save.level]
    })
  expect(await chosen()).toEqual(['rainwood', 'climb', 'mid', 'Hard'])
  await page.reload()
  await ready(page)
  expect(await chosen()).toEqual(['rainwood', 'climb', 'mid', 'Hard'])
  await expect(page.getByRole('radio', { name: /Number 31/ })).toBeChecked()
})

test('changing your mind while a place is being built ends on the last choice', async ({
  page,
}) => {
  await open(page)
  await page.getByText('Redstone').click()
  await page.getByText('Blacksand').click()
  await ready(page)
  expect(await page.evaluate(() => window.game.save.map)).toBe('blacksand')
  await expect(page.getByText('Coast run')).toBeVisible()
})

test('an older request that wakes up late cannot cancel the newer one', async ({ page }) => {
  await open(page)
  // Make the first request sleep longer than the second.
  await page.evaluate(() => {
    const real = window.setTimeout
    let first = true
    window.setTimeout = ((f: TimerHandler, ms?: number) => {
      const late = first && ms === 16
      if (late) first = false
      return real(f, late ? 900 : ms)
    }) as typeof setTimeout
  })
  await page.getByText('Redstone').click()
  await page.getByText('Blacksand').click()
  await ready(page)
  expect(await page.evaluate(() => window.game.race!.route.def.id)).toBe('coast')
})

for (const map of MAP_IDS) {
  test(`G4: both roads of ${map} load and can be driven`, async ({ page }) => {
    await open(page, { map })
    for (const route of [0, 1] as const) {
      await page.locator(`input[name=route][value="${route}"]`).check({ force: true })
      await race(page)
      const from = await page.evaluate(() => window.game.race!.player.car.spot.s)
      await page.keyboard.down('KeyW')
      await expect
        .poll(() => page.evaluate(() => window.game.race!.player.car.spot.s), { timeout: 15000 })
        .toBeGreaterThan(from + 25)
      await page.keyboard.up('KeyW')
      // Something is on screen: the picture is neither black nor one flat colour.
      const shot = await page.screenshot()
      expect(shot.length).toBeGreaterThan(150000)
      await page.keyboard.press('Escape')
      await page.locator('#quit').click()
      await ready(page)
    }
  })
}
