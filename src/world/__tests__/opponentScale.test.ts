import { expect, it } from 'vitest'
import { opponentScale, opponentTagScale } from '../remote/opponentScale'

it('boosts approaching aircraft smoothly while leaving runway and distant models alone', () => {
  expect(opponentScale(30, 100)).toBeCloseTo(1.35)
  expect(opponentScale(30, 0)).toBe(1)
  expect(opponentScale(650, 100)).toBe(1)
  for (let d = 60; d < 650; d++) {
    const change = opponentScale(d, 100) - opponentScale(d + 1, 100)
    expect(change).toBeGreaterThan(0)
    expect(change).toBeLessThan(0.001)
  }
  expect(opponentTagScale(100)).toBeGreaterThan(opponentTagScale(900))
  expect(opponentTagScale(900)).toBeGreaterThan(opponentTagScale(2000))
})
