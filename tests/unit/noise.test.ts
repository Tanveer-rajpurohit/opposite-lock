import { expect, it } from 'vitest'
import { makeNoise } from '../../src/core/noise'

it('has no jumps anywhere, on or off the grid lines', () => {
  const n = makeNoise(56)
  let worst = 0
  let at = ''
  for (let k = 0; k < 40000; k++) {
    const x = Math.floor(k / 200) - 100
    const y = (k % 200) * 0.37 - 37
    for (const [a, b] of [
      [x, y],
      [y, x],
    ]) {
      const jump = Math.abs(n(a - 1e-4, b - 1e-4) - n(a + 1e-4, b + 1e-4))
      if (jump > worst) {
        worst = jump
        at = `${a}, ${b}`
      }
    }
  }
  expect(worst, at).toBeLessThan(0.002)
})
