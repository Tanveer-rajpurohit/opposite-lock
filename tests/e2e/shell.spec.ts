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

test('G12: a damaged save still opens the game', async ({ page }) => {
  await open(page, {
    map: 'atlantis',
    car: 7,
    route: 'x',
    settings: { volume: 'loud', quality: 'Low' },
  })
  await race(page)
  expect(await page.evaluate(() => window.game.save.map)).toBe('whitepine')
})

test('G12: units changed while paused, and no countdown left on the menu', async ({ page }) => {
  await open(page)
  await page.locator('#start').click()
  await expect(page.locator('#count')).toHaveText('2', { timeout: 8000 })
  await page.keyboard.press('Escape')
  await page.locator('#paused [data-settings]').click()
  await page.getByText('km/h').click()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.locator('#again').click()
  await expect(page.locator('#unit')).toHaveText('km/h')
  await expect(page.locator('#count')).toHaveText('3')
  await page.keyboard.press('Escape')
  await page.locator('#quit').click()
  await expect(page.locator('#count')).toHaveText('')
})

test('G2 and G12: a gamepad drives, changes camera and pauses', async ({ page }) => {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
    const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons }
    Object.assign(window, { pad })
    navigator.getGamepads = () => [pad] as unknown as Gamepad[]
  })
  type Pad = { pad: { axes: number[]; buttons: { pressed: boolean; value: number }[] } }
  await open(page)
  await race(page)
  await page.evaluate(() => {
    const { pad } = window as unknown as Pad
    pad.buttons[7].value = 1
    pad.axes[0] = 0.9
  })
  await expect
    .poll(() => page.evaluate(() => window.game.race!.player.car.speed))
    .toBeGreaterThan(5)
  expect(await page.evaluate(() => window.game.input.controls.steer)).toBeGreaterThan(0.5)
  const tap = (i: number) =>
    page.evaluate(async (k) => {
      const { pad } = window as unknown as Pad
      pad.buttons[k].pressed = true
      await new Promise((r) => setTimeout(r, 120))
      pad.buttons[k].pressed = false
      await new Promise((r) => setTimeout(r, 60))
    }, i)
  await tap(3)
  expect(await page.evaluate(() => window.game.save.camera)).toBe(1)
  await tap(9)
  expect(await phase(page)).toBe('paused')
  // With settings open, Start must not restart the race behind it.
  await page.locator('#paused [data-settings]').click()
  await tap(9)
  expect(await phase(page)).toBe('paused')
})

test('G10: the engine can be heard, rises with revs, and mutes', async ({ page }) => {
  await page.addInitScript(() => {
    // Listens in on whatever reaches the speakers.
    type Connect = (this: AudioNode, to: unknown, ...rest: unknown[]) => unknown
    const proto = AudioNode.prototype as unknown as { connect: Connect }
    const connect = proto.connect
    proto.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode) {
        const ear = this.context.createAnalyser()
        connect.call(this, ear)
        Object.assign(window, { ear })
      }
      return connect.call(this, to, ...rest)
    }
  })
  await open(page, { settings: { quality: 'Low', muted: false, volume: 1 } })
  await race(page)
  const level = () =>
    page.evaluate(async () => {
      const { ear } = window as unknown as { ear: AnalyserNode }
      const d = new Float32Array(ear.fftSize)
      let sum = 0
      for (let k = 0; k < 10; k++) {
        await new Promise((r) => setTimeout(r, 40))
        ear.getFloatTimeDomainData(d)
        sum += Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length)
      }
      return sum / 10
    })
  const quiet = await level()
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(1200)
  const loud = await level()
  expect(quiet).toBeGreaterThan(0.002)
  expect(loud).toBeGreaterThan(quiet)
  await page.keyboard.press('KeyM')
  await page.waitForTimeout(500)
  expect(await level()).toBeLessThan(0.001)
})

test('G2: a race runs the same at 30 and at 144 frames a second', async ({ page }) => {
  await open(page)
  const drive = (fps: number) =>
    page.evaluate((rate) => {
      const g = window.game as unknown as {
        start(): void
        halt(): void
        frame(dt: number): void
        input: { read: () => void; controls: { throttle: number; steer: number } }
        race: { player: { car: { x: number; z: number; speed: number } } }
      }
      g.halt()
      g.start()
      g.input.read = () => Object.assign(g.input.controls, { throttle: 1, steer: 0.05 })
      for (let k = 0; k < Math.round(9 * rate); k++) g.frame(1 / rate)
      const { x, z, speed } = g.race.player.car
      return { x, z, speed }
    }, fps)
  const slow = await drive(30)
  const quick = await drive(144)
  expect(slow.speed).toBeGreaterThan(15)
  expect(Math.hypot(slow.x - quick.x, slow.z - quick.z)).toBeLessThan(0.6)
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
