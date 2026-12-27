import { expect, jump, open, phase, race, test } from './help'

test('G6: countdown, race, finish, time card, saved best', async ({ page }) => {
  await open(page, { level: 'Easy' })
  await page.locator('#start').click()
  await expect(page.locator('#count')).toHaveText('3')
  await expect(page.locator('#count')).toHaveText('Go', { timeout: 8000 })
  await expect(page.locator('#place')).toHaveText(/P[1-4]/)
  await page.keyboard.down('KeyW')
  await expect(page.locator('#speed')).toHaveText(/^[2-9]\d$/, { timeout: 10000 })
  await expect(page.locator('#revs i.on').first()).toBeVisible()
  await jump(page, 40, 40)
  await expect(page.locator('#results')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('#card tr')).toHaveCount(4)
  await expect(page.locator('#card tr.me')).toContainText('You')
  await expect(page.locator('#results-line')).toContainText('Your best on this road')
  const best = await page.evaluate(() => window.game.save.best['whitepine/valley'])
  expect(best.time).toBeGreaterThan(1)
  await page.keyboard.up('KeyW')
  await page.locator('#next').click()
  expect(await page.evaluate(() => window.game.race!.route.def.id)).toBe('ridge')
  await page.keyboard.press('Escape')
  await page.locator('#quit').click()
  await expect(page.locator('#routes')).toContainText('Best')
})

test('G6: a finish counts even if you leave at once', async ({ page }) => {
  await open(page, { level: 'Easy' })
  await race(page)
  await jump(page, 12, 40)
  await expect(page.locator('#note')).toHaveText('Finish')
  await page.keyboard.press('Escape')
  await page.locator('#quit').click()
  expect(
    await page.evaluate(() => window.game.save.best['whitepine/valley']?.time),
  ).toBeGreaterThan(0)
})

test('G6: wrong way warning and back to the road', async ({ page }) => {
  await open(page)
  await race(page)
  await page.evaluate(() => {
    const r = window.game.race!
    r.player.car.place(r.land, r.route, 700, 0)
    r.player.car.yaw += Math.PI
  })
  await page.keyboard.down('KeyW')
  await expect(page.locator('#note')).toHaveText('Wrong way', { timeout: 10000 })
  await page.keyboard.up('KeyW')
  await page.keyboard.press('KeyR')
  await expect(page.locator('#note')).not.toHaveText('Wrong way')
  const side = await page.evaluate(() => Math.abs(window.game.race!.player.car.spot.side))
  expect(side).toBeLessThan(5)
})

test('G2: steering, sliding and braking answer the keys', async ({ page }) => {
  await open(page)
  await race(page)
  await page.evaluate(() => {
    const r = window.game.race!
    r.player.car.place(r.land, r.route, 400, 0, 28)
  })
  const read = () =>
    page.evaluate(() => {
      const c = window.game.race!.player.car
      return { steer: c.steer, hand: c.handbrake, brake: c.brake, slip: Math.abs(c.slip) }
    })
  await page.keyboard.down('KeyD')
  await page.keyboard.down('Space')
  await expect.poll(async () => (await read()).slip).toBeGreaterThan(0.12)
  expect((await read()).hand).toBe(true)
  await page.keyboard.up('Space')
  await page.keyboard.up('KeyD')
  await page.keyboard.down('KeyS')
  await expect.poll(async () => (await read()).brake).toBeGreaterThan(0)
  await page.keyboard.up('KeyS')
  expect(await phase(page)).toBe('race')
})
