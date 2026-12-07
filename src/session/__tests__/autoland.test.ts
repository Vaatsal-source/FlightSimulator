import { beforeEach, describe, expect, it } from 'vitest'
import { AIRCRAFT_IDS, getAircraft, noLessons, type AircraftId } from '../../config/aircraftCatalog'
import { getRunwayEnd, guidanceTo, headingVector } from '../../game/airportGeometry'
import type { FlightPlace } from '../../game/spawns'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60
const DEG = Math.PI / 180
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
}

function autolandFlight(aircraft: AircraftId) {
  const place = PLACE[aircraft]!
  const session = new FlightSession({ mode: 'freeFlight', aircraft, place, onFinish: () => {} })
  session.reset('freeFlight')
  const end = getRunwayEnd(place.airportId, place.runwayEnd)
  const d = headingVector(end.headingDeg)
  const back = 6000
  session.physics.reset({
    position: { x: end.threshold.x - d.x * back - d.z * 500, y: end.airport.elevation + (back + 300) * Math.tan(3 * DEG) + 130, z: end.threshold.z - d.z * back + d.x * 500 },
    headingDeg: (end.headingDeg + 30 + 360) % 360,
    pitchDeg: 0,
    airspeed: aircraft === 'trainer' ? 45 : getAircraft(aircraft).speeds.approach * 1.4,
    throttle: 0.5,
    flaps: 0,
    onGround: false,
    gearUp: true,
  })
  session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
  return { session, end }
}

describe('autoland (key 9)', () => {
  beforeEach(() => resetAutopilot())

  for (const id of AIRCRAFT_IDS.filter((x) => !noLessons(x) && PLACE[x])) {
    it(`${id}: flies the approach, flares, lands, rolls out on the centreline and stops`, () => {
      const { session, end } = autolandFlight(id)
      store().requestAutoland()
      session.frame(FRAME, false)
      expect(store().assist?.autoland).toBe(true)
      let sinkAtTouchdown = 0
      let lastVs = 0
      let touched = false
      let maxOffset = 0
      for (let t = 0; t < 400; t += FRAME) {
        session.frame(FRAME, false)
        const s = session.physics.state
        if (!touched && s.onGround) {
          touched = true
          sinkAtTouchdown = lastVs
        }
        lastVs = s.verticalSpeed
        if (touched) {
          const g = guidanceTo(end, s.position.x, s.position.y, s.position.z)
          maxOffset = Math.max(maxOffset, Math.abs(g.lateral))
        }
        if (s.crashed || store().message?.startsWith('Autoland complete')) break
      }
      const s = session.physics.state
      expect(s.crashed, s.crashReason ?? '').toBe(false)
      expect(touched).toBe(true)
      expect(store().message).toMatch(/^Autoland complete/)
      expect(s.groundSpeed).toBeLessThan(2)
      // A soft touchdown and a rollout that stays on the runway.
      expect(sinkAtTouchdown).toBeGreaterThan(-3.2)
      expect(maxOffset).toBeLessThan(getRunwayHalfWidth(end) + 2)
    })
  }
})

function getRunwayHalfWidth(end: ReturnType<typeof getRunwayEnd>): number {
  return end.runway.def.width / 2
}
