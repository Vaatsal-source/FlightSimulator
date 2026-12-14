import { describe, expect, it } from 'vitest'
import { CARRIER_ID } from '../../config/carrier'
import { getRunwayEnd } from '../airportGeometry'
import { atMultiplayerStart, spawnFor } from '../spawns'

describe('a team on a carrier', () => {
  it('lines pilots up on three catapult tracks side by side, the next row further back, all on the deck', () => {
    const place = { airportId: CARRIER_ID, runwayEnd: '12' }
    const base = spawnFor('freeFlight', place, 'f22')
    const at = (slot: number) => atMultiplayerStart(base, place, 'f22', slot).position
    const p = [0, 1, 2, 3].map(at)
    // The first three are side by side on the same line across the deck; the fourth is behind the first.
    const end = getRunwayEnd(CARRIER_ID, '12')
    const rad = (end.headingDeg * Math.PI) / 180
    const fwd = { x: Math.sin(rad), z: -Math.cos(rad) }
    const along = (q: { x: number; z: number }) => q.x * fwd.x + q.z * fwd.z
    expect(along(p[1])).toBeCloseTo(along(p[0]), 3)
    expect(along(p[2])).toBeCloseTo(along(p[0]), 3)
    expect(new Set(p.slice(0, 3).map((q) => `${Math.round(q.x)},${Math.round(q.z)}`)).size).toBe(3)
    expect(along(p[0]) - along(p[3])).toBeGreaterThan(40)
    for (const q of p) expect(q.y).toBeCloseTo(base.position.y, 3)
  })
})
