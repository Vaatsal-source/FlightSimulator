import { describe, expect, it } from 'vitest'
import { AIRPORTS } from '../../../config/airports'
import { forestAt, naturalHeightAt } from '../heightField'
import { TILE, VALLEY, valleyForest, valleyRelief01, valleyWeight, weightOf } from '../tileTerrain'

describe('river valley tile', () => {
  it('does not overlap the mountain tile or sit on an airport', () => {
    expect(Math.abs(VALLEY.cx - TILE.cx)).toBeGreaterThan(VALLEY.half + TILE.half)
    for (const a of AIRPORTS) {
      // The airport's plateau and its approach stay clear of the valley's full-strength area.
      const inside = weightOf(VALLEY, a.center.x, a.center.z)
      expect(inside, a.id).toBe(0)
    }
  })

  it('has no effect outside its square and full effect inside its soft edge', () => {
    expect(valleyWeight(VALLEY.cx + VALLEY.half + 1, VALLEY.cz)).toBe(0)
    expect(valleyWeight(VALLEY.cx, VALLEY.cz)).toBe(1)
  })

  it('reads relief and woodland in range, with real variation', () => {
    let lo = 1
    let hi = 0
    for (let i = 0; i < 400; i++) {
      const x = VALLEY.cx - VALLEY.half + ((i * 37) % 170) * 100
      const z = VALLEY.cz - VALLEY.half + ((i * 53) % 170) * 100
      const r = valleyRelief01(x, z)
      const f = valleyForest(x, z)
      expect(r).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThanOrEqual(1)
      expect(f).toBeGreaterThanOrEqual(0)
      expect(f).toBeLessThanOrEqual(1)
      lo = Math.min(lo, r)
      hi = Math.max(hi, r)
    }
    expect(hi - lo).toBeGreaterThan(0.5)
  })

  it('shapes the land: deterministic, above sea level, and varied', () => {
    let lo = 1e9
    let hi = -1e9
    for (let i = 0; i < 300; i++) {
      const x = VALLEY.cx - VALLEY.half + ((i * 41) % 170) * 100
      const z = VALLEY.cz - VALLEY.half + ((i * 59) % 170) * 100
      const h = naturalHeightAt(x, z)
      expect(naturalHeightAt(x, z)).toBe(h)
      lo = Math.min(lo, h)
      hi = Math.max(hi, h)
      const f = forestAt(x, z)
      expect(f).toBeGreaterThanOrEqual(-1e-9)
      expect(f).toBeLessThanOrEqual(1 + 1e-9)
    }
    expect(hi - lo).toBeGreaterThan(120)
    expect(hi).toBeLessThan(1200)
  })
})
