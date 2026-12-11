import { beforeEach, describe, expect, it } from 'vitest'
import { getAircraft } from '../../config/aircraftCatalog'
import { FLEET_IDS } from '../../config/fleetInfo'
import { getRunwayEnd, guidanceTo, headingVector } from '../../game/airportGeometry'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { FlightSession } from '../FlightSession'

/** Every aircraft of the extra fleet (config/fleet.json) takes off by itself from a long runway and lands by itself: the flight models work. */
const FRAME = 1 / 60
const DEG = Math.PI / 180
const store = () => useAutopilotStore.getState()
const place = { airportId: 'harbor', runwayEnd: '09R' }
const SLOW = 90_000

describe('the extra fleet flies', () => {
  beforeEach(() => resetAutopilot())

  for (const id of FLEET_IDS) {
    it(`${id}: auto take-off climbs away`, () => {
      const session = new FlightSession({ mode: 'freeFlight', aircraft: id, place, onFinish: () => {} })
      session.reset('freeFlight', place)
      for (let i = 0; i < 120; i++) session.frame(FRAME, false)
      store().requestTakeoff()
      session.frame(FRAME, false)
      expect(store().message, 'refused').toBeNull()
      let lifted = false
      for (let t = 0; t < 300; t += FRAME) {
        session.frame(FRAME, false)
        const s = session.physics.state
        if (!s.onGround) lifted = true
        if (s.crashed || store().message?.startsWith('Auto take-off complete')) break
      }
      const s = session.physics.state
      expect(s.crashed, s.crashReason ?? '').toBe(false)
      expect(lifted).toBe(true)
      expect(store().message).toMatch(/^Auto take-off complete/)
      expect(s.heightAboveGround).toBeGreaterThan(140)
    }, SLOW)

    it(`${id}: autoland flies the approach, lands and stops on the runway`, () => {
      const session = new FlightSession({ mode: 'freeFlight', aircraft: id, place, onFinish: () => {} })
      session.reset('freeFlight')
      const end = getRunwayEnd(place.airportId, place.runwayEnd)
      const d = headingVector(end.headingDeg)
      const back = 6000
      session.physics.reset({
        position: { x: end.threshold.x - d.x * back - d.z * 500, y: end.airport.elevation + (back + 300) * Math.tan(3 * DEG) + 130, z: end.threshold.z - d.z * back + d.x * 500 },
        headingDeg: (end.headingDeg + 30 + 360) % 360,
        pitchDeg: 0,
        airspeed: getAircraft(id).speeds.approach * 1.4,
        throttle: 0.5,
        flaps: 0,
        onGround: false,
        gearUp: true,
      })
      session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
      store().requestAutoland()
      session.frame(FRAME, false)
      expect(store().assist?.autoland, store().message ?? '').toBe(true)
      let touched = false
      let sink = 0
      let lastVs = 0
      for (let t = 0; t < 420; t += FRAME) {
        session.frame(FRAME, false)
        const s = session.physics.state
        if (!touched && s.onGround) {
          touched = true
          sink = lastVs
        }
        lastVs = s.verticalSpeed
        if (s.crashed || store().message?.startsWith('Autoland complete')) break
      }
      const s = session.physics.state
      expect(s.crashed, s.crashReason ?? '').toBe(false)
      expect(touched, JSON.stringify({ msg: store().message, h: s.heightAboveGround, v: s.airspeed, assist: store().assist, pos: s.position })).toBe(true)
      expect(store().message).toMatch(/^Autoland complete/)
      expect(sink).toBeGreaterThan(-3.4)
      const g = guidanceTo(end, s.position.x, s.position.y, s.position.z)
      expect(Math.abs(g.lateral)).toBeLessThan(end.runway.def.width / 2 + 2)
    }, SLOW)
  }
})
