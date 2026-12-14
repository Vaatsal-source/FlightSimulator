import { describe, expect, it } from 'vitest'
import { DOMINATION_MAPS } from '../domination'
import { normaliseStrike, parseStrikeKey, rayNearPoint, strikeKey, strikeSpots, strikeTargets, STRIKE_LEVELS, TARGET_COUNT } from '../searchDestroy'

describe('search and destroy targets', () => {
  it('has the same number of well-spaced targets on every map, with a baked ground height each', () => {
    for (const m of DOMINATION_MAPS) {
      const spots = strikeSpots(m.id)
      expect(spots).toHaveLength(TARGET_COUNT)
      expect(strikeTargets(m.id)).toHaveLength(TARGET_COUNT)
      for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5000)
      for (const a of spots) for (const ap of m.airports) expect(Math.hypot(a.x - ap.center.x, a.z - ap.center.z)).toBeGreaterThan(4000)
    }
  })
  it('gets harder and pays more with the difficulty', () => {
    expect(STRIKE_LEVELS.easy.radius).toBeGreaterThan(STRIKE_LEVELS.medium.radius)
    expect(STRIKE_LEVELS.medium.radius).toBeGreaterThan(STRIKE_LEVELS.hard.radius)
    expect(STRIKE_LEVELS.hard.xpFactor).toBeGreaterThan(STRIKE_LEVELS.easy.xpFactor)
  })
  it('parses setups and keys', () => {
    expect(normaliseStrike({ difficulty: 'hard', minutes: 15 })).toEqual({ difficulty: 'hard', minutes: 15 })
    expect(normaliseStrike({ difficulty: 'hard', minutes: 7 })).toBeNull()
    expect(parseStrikeKey(strikeKey({ difficulty: 'easy', minutes: 5 }))).toEqual({ difficulty: 'easy', minutes: 5 })
    expect(parseStrikeKey('nope')).toBeNull()
  })
  it('judges a burst by how close it passes', () => {
    const to = { x: 0, y: 0, z: -500 }
    expect(rayNearPoint({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, to, 40, 25, 1100)).toBe(true)
    expect(rayNearPoint({ x: 100, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }, to, 40, 25, 1100)).toBe(false)
  })
})
