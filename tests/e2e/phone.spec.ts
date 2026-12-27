import { expect, open, phase, test } from './help'

test('G12: a phone can pick, steer by dragging, brake and pause', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone')
  await open(page)
  // Nothing is wider than the screen, and starting is in reach without scrolling.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.locator('#start')).toBeInViewport({ ratio: 1 })
  await page.locator('#start').tap()
  await expect(page.locator('[data-hold=stop]')).toBeVisible()
  await expect.poll(() => phase(page), { timeout: 15000 }).toBe('race')
  await expect
    .poll(() => page.evaluate(() => window.game.race!.player.car.speed), { timeout: 10000 })
    .toBeGreaterThan(5)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: 500 }],
    })
  await touch('touchStart', 120)
  await touch('touchMove', 184)
  await expect
    .poll(() => page.evaluate(() => window.game.input.controls.steer))
    .toBeGreaterThan(0.7)
  await touch('touchEnd', 184)
  await expect.poll(() => page.evaluate(() => window.game.input.controls.steer)).toBe(0)
  await page.locator('#t-pause').tap()
  await expect(page.locator('#paused')).toBeVisible()
  await expect(page.locator('#resume')).toBeInViewport({ ratio: 1 })
  await page.locator('#p-camera').tap()
  expect(await page.evaluate(() => window.game.save.camera)).toBe(1)
  await page.locator('#t-pause').tap()
  await page.locator('#p-reset').tap()
  expect(await phase(page)).toBe('race')
  expect(await page.evaluate(() => window.game.race!.player.reset)).toBeLessThan(1.5)
})
