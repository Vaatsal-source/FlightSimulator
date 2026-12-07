import { describe, expect, it } from 'vitest'
import { AIRPORTS } from '../../config/airports'
import { FlightSession } from '../FlightSession'

describe('Dock Departure (the gate start, from a military airbase)', () => {
  it('starts a military aircraft cold on the ground at every air base, without crashing', () => {
    const bases = AIRPORTS.filter((a) => a.class === 'military')
    expect(bases.length).toBeGreaterThan(0)
    for (const a of bases) {
      const place = { airportId: a.id, runwayEnd: '36' }
      const s = new FlightSession({ mode: 'gate', aircraft: 'f18', place, onFinish: () => {} })
      s.reset('gate', place)
      for (let i = 0; i < 120; i++) s.frame(1 / 60, false)
      const st = s.physics.state
      expect(st.crashed, a.id).toBe(false)
      expect(st.onGround, a.id).toBe(true)
      expect(Math.hypot(st.position.x - a.center.x, st.position.z - a.center.z), a.id).toBeLessThan(2500)
    }
  })
})
