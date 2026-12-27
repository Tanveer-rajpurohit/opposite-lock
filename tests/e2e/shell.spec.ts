import { test as plain } from '@playwright/test'
import { expect, open, phase, race, ready, test } from './help'

test('G12: pause, carry on, start again, leave', async ({ page }) => {
  await open(page)
  await race(page)
  await page.keyboard.press('Escape')
  await expect(page.locator('#paused')).toBeVisible()
  const clock = await page.locator('#clock').textContent()
  await page.waitForTimeout(400)
  await expect(page.locator('#clock')).toHaveText(clock!)
  await page.locator('#resume').click()
  expect(await phase(page)).toBe('race')
  await page.keyboard.press('KeyP')
  await page.locator('#again').click()
  expect(await phase(page)).toBe('grid')
  // Leaving the window pauses by itself.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  expect(await phase(page)).toBe('paused')
  await page.locator('#quit').click()
  await expect(page.locator('#menu')).toBeVisible()
})

test('G10 and G12: settings work and are kept', async ({ page }) => {
  await open(page)
  await page.locator('#menu [data-settings]').click()
  await page.getByText('km/h').click()
  await page.locator('#volume').fill('0.3')
  await page.locator('#shake').uncheck()
  await page.getByText('Medium', { exact: true }).last().click()
  await expect(page.locator('#muted')).not.toBeChecked()
  await page.getByRole('button', { name: 'Done' }).click()
  await race(page)
  await expect(page.locator('#unit')).toHaveText('km/h')
  const state = await page.evaluate(() => ({
    s: window.game.save.settings,
    on: window.game.audio.running,
    q: window.game.pipe.quality.name,
  }))
  expect(state.s).toMatchObject({ units: 'km/h', volume: 0.3, shake: false, quality: 'Medium' })
  expect(state.on).toBe(true)
  expect(state.q).toBe('Medium')
  await page.keyboard.press('KeyM')
  expect(await page.evaluate(() => window.game.save.settings.muted)).toBe(true)
  await page.reload()
  await ready(page)
  expect(await page.evaluate(() => window.game.save.settings.units)).toBe('km/h')
})

test('G12: the menu works with keys alone', async ({ page }) => {
  await open(page)
  await page.locator('input[name=car]:checked').focus()
  await page.keyboard.press('ArrowRight')
  expect(await page.evaluate(() => window.game.save.car)).toBe('coupe')
  await page.locator('#start').focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => phase(page)).toBe('grid')
})

test('G12: blocked storage does not stop the game', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked')
      },
    })
  })
  await page.goto('/')
  await ready(page)
  await race(page)
})

test('G12: reduced motion stops the sway, shake and blur', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const a = await page.evaluate(() => window.game.camera.position.toArray())
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => window.game.camera.position.toArray())).toEqual(a)
  await race(page)
  expect(await page.evaluate(() => window.game.pipe.blur.value)).toBe(0)
})

plain('G12: a clear message without WebGL2', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await page.goto('/')
  await expect(page.locator('#broken')).toContainText('cannot draw the game')
})

plain('G12: a lost picture offers a reload', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  await page.evaluate(() => window.game.pipe.renderer.forceContextLoss())
  await expect(page.locator('#broken')).toContainText('Reload to carry on')
})

plain('G12: a missing car file says so', async ({ page }) => {
  await page.route('**/*.car', (r) => r.abort())
  await page.goto('/')
  await expect(page.locator('#broken')).toContainText('did not load')
})
