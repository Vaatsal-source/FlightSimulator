import { beforeEach, describe, expect, it } from 'vitest'
import { getAircraft, type AircraftId } from '../../config/aircraftCatalog'
import { CARRIER_ID, onCarrierDeck } from '../../config/carrier'
import { getRunwayEnd, guidanceTo, headingVector } from '../../game/airportGeometry'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60
const DEG = Math.PI / 180
const place = { airportId: CARRIER_ID, runwayEnd: '12' }

function carrierApproach(aircraft: AircraftId, o: { back?: number; side?: number; above?: number; offDeg?: number } = {}) {
  const { back = 7000, side = 300, above = 80, offDeg = 15 } = o
  const session = new FlightSession({ mode: 'freeFlight', aircraft, place, onFinish: () => {} })
  session.reset('freeFlight', place)
  const end = getRunwayEnd(CARRIER_ID, '12')
  const d = headingVector(end.headingDeg)
  session.physics.reset({
    position: { x: end.threshold.x - d.x * back - d.z * side, y: end.airport.elevation + (back + 300) * Math.tan(3 * DEG) + above, z: end.threshold.z - d.z * back + d.x * side },
    headingDeg: (end.headingDeg + offDeg + 360) % 360,
    pitchDeg: 0,
    airspeed: getAircraft(aircraft).speeds.approach * 1.3,
    throttle: 0.5,
    flaps: 0,
    onGround: false,
    gearUp: true,
  })
  session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
  return { session, end }
}

describe('carrier autoland', () => {
  beforeEach(() => resetAutopilot())
  for (const id of ['f22', 'f18', 'f35', 'rafale'] as AircraftId[]) {
    it(`${id}: autoland catches a wire and stops on the deck`, () => {
      const { session, end } = carrierApproach(id)
      useAutopilotStore.getState().requestCarrierLanding()
      const s = () => session.physics.state
      let msg = ''
      let maxSink = 0
      for (let t = 0; t < 300 && !s().crashed; t += FRAME) {
        session.frame(FRAME, false)
        if (s().onGround) maxSink = Math.max(maxSink, -s().verticalSpeed)
        msg = useAutopilotStore.getState().message ?? msg
        if (s().onGround && s().groundSpeed < 1 && t > 30) break
      }
      const st = s()
      expect(-guidanceTo(end, st.position.x, st.position.y, st.position.z).distance).toBeLessThan(450) // stopped by the wires, not by running the length of the deck
      expect(maxSink).toBeLessThan(5)
      expect(st.crashed).toBe(false)
      expect(st.onGround).toBe(true)
      expect(st.groundSpeed).toBeLessThan(1)
      expect(onCarrierDeck(st.position.x, st.position.z)).toBe(true)
    })
  }

  it('refuses an aircraft that cannot land on a ship, and a pilot with no carrier ahead', () => {
    const a = carrierApproach('a350')
    useAutopilotStore.getState().requestCarrierLanding()
    for (let t = 0; t < 1; t += FRAME) a.session.frame(FRAME, false)
    expect(useAutopilotStore.getState().message).toMatch(/cannot land on a ship/)
    expect(useAutopilotStore.getState().assist).toBeNull()
    resetAutopilot()
    const b = carrierApproach('f22', { offDeg: 150 })
    useAutopilotStore.getState().requestCarrierLanding()
    for (let t = 0; t < 1; t += FRAME) b.session.frame(FRAME, false)
    expect(useAutopilotStore.getState().message).toMatch(/no carrier ahead/)
  })
})
