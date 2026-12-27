import { test as base, expect, type Page } from '@playwright/test'
import type { Game } from '../../src/game'

declare global {
  interface Window {
    game: Game
  }
}

/** Every test also fails on any console error or crash. */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const bad: string[] = []
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') bad.push(m.text())
    })
    page.on('pageerror', (e) => bad.push(String(e)))
    await use(page)
    expect(bad).toEqual([])
  },
})
export { expect }

/** Opens the game with some choices already made, and a small picture so tests are quick. */
export async function open(page: Page, save: Record<string, unknown> = {}) {
  await page.addInitScript(
    (s) => {
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('opposite-lock', JSON.stringify(s))
    },
    { settings: { quality: 'Low', muted: true }, ...save },
  )
  await page.goto('/')
  await ready(page)
}
export async function ready(page: Page) {
  await expect(page.locator('#start')).toBeEnabled({ timeout: 40000 })
  await expect(page.locator('#start')).toHaveText('Start race')
  await expect.poll(() => phase(page)).toBe('menu')
}
export const phase = (page: Page) => page.evaluate(() => window.game.phase)

export async function race(page: Page) {
  await page.locator('#start').click()
  await expect.poll(() => phase(page), { timeout: 15000 }).toBe('race')
}
/** Puts all four cars further along the road, in the same order. */
export const jump = (page: Page, toFinish: number, speed = 25) =>
  page.evaluate(
    ([left, v]) => {
      const r = window.game.race!
      r.entries.forEach((e, k) => {
        e.car.place(r.land, r.route, r.route.finish - left - k * 9, k % 2 ? -1.6 : 1.6, v)
      })
    },
    [toFinish, speed],
  )
