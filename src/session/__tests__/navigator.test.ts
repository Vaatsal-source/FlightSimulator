import { beforeEach, describe, expect, it } from 'vitest'
import { getAircraft, type AircraftId } from '../../config/aircraftCatalog'
import { getAirport } from '../../config/airports'
import { bearingDeg } from '../../game/airportGeometry'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60
const store = () => useAutopilotStore.getState()
const DEG = Math.PI / 180

interface Case {
  id: AircraftId
  /** Where it starts: airport of the free flight (its runway is the one chosen in the menu). */
  from: { airportId: string; runwayEnd: string }
  to: string
  /** Offset of the start from the destination (m) and the altitude above it. */
  dx: number
  dz: number
  alt: number
}

const CASES: Case[] = [
  { id: 'trainer', from: { airportId: 'central', runwayEnd: '36' }, to: 'central', dx: -18000, dz: -14000, alt: 1400 },
  { id: 'f22', from: { airportId: 'central', runwayEnd: '36' }, to: 'central', dx: 26000, dz: 9000, alt: 3500 },
  { id: 'a320', from: { airportId: 'harbor', runwayEnd: '09R' }, to: 'harbor', dx: -30000, dz: 22000, alt: 1500 },
  { id: 'a350', from: { airportId: 'harbor', runwayEnd: '09R' }, to: 'harbor', dx: 34000, dz: -12000, alt: 1500 },
  { id: 'f18', from: { airportId: 'carrier', runwayEnd: '12' }, to: 'carrier', dx: 20000, dz: 6000, alt: 2500 },
]

describe('fly to an airport (key 7) and autoland', () => {
  beforeEach(() => resetAutopilot())

  for (const c of CASES) {
    it(`${c.id}: flies to ${c.to} from ${Math.round(Math.hypot(c.dx, c.dz) / 1000)} km, descends, lands and stops`, () => {
      const session = new FlightSession({ mode: 'freeFlight', aircraft: c.id, place: c.from, onFinish: () => {} })
      session.reset('freeFlight', c.from)
      const dest = getAirport(c.to)
      const x = dest.center.x + c.dx
      const z = dest.center.z + c.dz
      session.physics.reset({
        position: { x, y: dest.elevation + c.alt, z },
        headingDeg: (bearingDeg(x, z, dest.center.x, dest.center.z) + 70) % 360,
        pitchDeg: 0,
        airspeed: c.id === 'trainer' ? 50 : getAircraft(c.id).speeds.approach * 2.2,
        throttle: 0.6,
        flaps: 0,
        onGround: false,
        gearUp: true,
      })
      session.keyboard.reset({ throttle: 0.6, flaps: 0, trim: 0, gear: 0 })
      store().setNavTarget(c.to)
      store().requestNav()
      for (let i = 0; i < 30; i++) session.frame(FRAME, false)
      expect(store().message, 'refused').toBeNull()
      expect(store().nav?.airport).toContain(dest.name)
      let sawApproach = false
      let handedOver = false
      for (let t = 0; t < 2400; t += FRAME) {
        session.frame(FRAME, false)
        const s = session.physics.state
        if (store().nav?.phase === 'approach') sawApproach = true
        if (store().assist?.autoland) handedOver = true
        if (s.crashed || store().message?.startsWith('Autoland complete') || store().message?.startsWith('Fly to: missed')) break
      }
      const s = session.physics.state
      expect(s.crashed, s.crashReason ?? store().message ?? '').toBe(false)
      expect(sawApproach).toBe(true)
      expect(handedOver).toBe(true)
      expect(store().message).toMatch(/^Autoland complete/)
      expect(s.groundSpeed).toBeLessThan(2)
      // It stopped on that airport.
      expect(Math.hypot(s.position.x - dest.center.x, s.position.z - dest.center.z)).toBeLessThan(2500)
    })
  }

  it('refuses on the ground, with no destination, and cancels when pressed again', () => {
    const place = { airportId: 'central', runwayEnd: '36' }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'trainer', place, onFinish: () => {} })
    session.reset('freeFlight', place)
    store().setNavTarget('harbor')
    store().requestNav()
    session.frame(FRAME, false)
    expect(store().message).toMatch(/take off and climb/)
    resetAutopilot()
    store().setNavTarget(null)
    session.physics.reset({ position: { x: 0, y: 900, z: 4000 }, headingDeg: 0, pitchDeg: 0, airspeed: 50, throttle: 0.6, flaps: 0, onGround: false, gearUp: true })
    store().requestNav()
    session.frame(FRAME, false)
    expect(store().message).toMatch(/choose an airport/)
    store().setNavTarget('harbor')
    store().requestNav()
    session.frame(FRAME, false)
    expect(store().nav).not.toBeNull()
    store().requestNav()
    session.frame(FRAME, false)
    expect(store().nav).toBeNull()
    expect(DEG).toBeGreaterThan(0)
  })
})
