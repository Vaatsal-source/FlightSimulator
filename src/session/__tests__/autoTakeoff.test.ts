import { beforeEach, describe, expect, it } from 'vitest'
import { AIRCRAFT_IDS, type AircraftId } from '../../config/aircraftCatalog'
import { getRunwayEnd, guidanceTo } from '../../game/airportGeometry'
import type { FlightPlace } from '../../game/spawns'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60
const store = () => useAutopilotStore.getState()

const PLACE: Partial<Record<AircraftId, FlightPlace>> = {
  trainer: { airportId: 'central', runwayEnd: '36' },
  f22: { airportId: 'central', runwayEnd: '36' },
  a220: { airportId: 'harbor', runwayEnd: '09R' },
  a320: { airportId: 'harbor', runwayEnd: '09R' },
  a350: { airportId: 'harbor', runwayEnd: '09R' },
  global8000: { airportId: 'harbor', runwayEnd: '09R' },
  f18: { airportId: 'central', runwayEnd: '36' },
  f35: { airportId: 'central', runwayEnd: '36' },
  rafale: { airportId: 'central', runwayEnd: '36' },
  mig23: { airportId: 'harbor', runwayEnd: '09R' },
  c17: { airportId: 'harbor', runwayEnd: '09R' },
  seaplane: { airportId: 'seaport-southbay', runwayEnd: '09' },
}

describe('auto take-off (key 8)', () => {
  beforeEach(() => resetAutopilot())

  for (const id of AIRCRAFT_IDS.filter((x) => PLACE[x])) {
    it(`${id}: lines up, takes off, retracts the gear and hands over to the autopilot climbing`, () => {
      const place = PLACE[id]!
      const session = new FlightSession({ mode: 'freeFlight', aircraft: id, place, onFinish: () => {} })
      session.reset('freeFlight', place)
      for (let i = 0; i < 120; i++) session.frame(FRAME, false)
      store().requestTakeoff()
      session.frame(FRAME, false)
      expect(store().message, 'refused').toBeNull()
      expect(store().takeoff?.phase).toBe('roll')
      const end = getRunwayEnd(place.airportId, place.runwayEnd)
      let maxOffset = 0
      let lifted = false
      for (let t = 0; t < 240; t += FRAME) {
        session.frame(FRAME, false)
        const s = session.physics.state
        if (!s.onGround) lifted = true
        if (s.onGround) maxOffset = Math.max(maxOffset, Math.abs(guidanceTo(end, s.position.x, s.position.y, s.position.z).lateral))
        if (s.crashed || store().message?.startsWith('Auto take-off complete')) break
      }
      const s = session.physics.state
      expect(s.crashed, s.crashReason ?? '').toBe(false)
      expect(lifted).toBe(true)
      expect(store().message).toMatch(/^Auto take-off complete/)
      expect(store().ap && store().athr).toBe(true)
      expect(s.heightAboveGround).toBeGreaterThan(140)
      // Clean: gear up where it retracts, flaps up.
      expect(s.controls.flaps).toBeLessThan(0.05)
      // On the ground it stayed on the centreline.
      expect(maxOffset).toBeLessThan(6)
      // And the autopilot really climbs on to the target.
      const y0 = s.position.y
      for (let t = 0; t < 40; t += FRAME) session.frame(FRAME, false)
      expect(session.physics.state.crashed).toBe(false)
      expect(session.physics.state.position.y).toBeGreaterThan(y0 + 40)
    })
  }

  it('refuses a glider, and refuses when the aircraft is not on a runway', () => {
    const glider = new FlightSession({ mode: 'freeFlight', aircraft: 'glider', place: { airportId: 'central', runwayEnd: '36' }, onFinish: () => {} })
    glider.reset('freeFlight', { airportId: 'central', runwayEnd: '36' })
    store().requestTakeoff()
    glider.frame(FRAME, false)
    expect(store().message).toMatch(/glider|only from the ground/)
    resetAutopilot()
    const s = new FlightSession({ mode: 'freeFlight', aircraft: 'trainer', place: { airportId: 'central', runwayEnd: '36' }, onFinish: () => {} })
    s.reset('freeFlight', { airportId: 'central', runwayEnd: '36' })
    s.physics.reset({ position: { x: 3000, y: 12, z: 3000 }, headingDeg: 0, pitchDeg: 0, airspeed: 0, throttle: 0, flaps: 0, onGround: true, gearUp: false, engineRunning: true })
    store().requestTakeoff()
    s.frame(FRAME, false)
    expect(store().message).toMatch(/line up on a runway/)
  })
})
