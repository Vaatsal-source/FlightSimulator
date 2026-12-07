import { describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

function hold(s: FlightSession, code: string, on: boolean) {
  if (on) s.keyboard.keyDown(code)
  else s.keyboard.keyUp(code)
}

const PLACE = { airportId: 'seaport-southbay', runwayEnd: '09' }

function seaplaneAtPort(): FlightSession {
  const s = new FlightSession({ mode: 'freeFlight', aircraft: 'seaplane', place: PLACE, onFinish: () => {} })
  s.reset('freeFlight', PLACE)
  return s
}

describe('the floatplane on the water', () => {
  it('starts afloat at the seaport and does not ditch', () => {
    const s = seaplaneAtPort()
    for (let i = 0; i < 300; i++) s.frame(FRAME, false)
    const st = s.physics.state
    expect(st.crashed).toBe(false)
    expect(st.onGround).toBe(true)
    expect(Math.abs(st.position.y - 1.6)).toBeLessThan(0.3)
  })

  it('takes off from the water inside its runway', () => {
    const s = seaplaneAtPort()
    const x0 = s.physics.state.position.x
    const z0 = s.physics.state.position.z
    hold(s, 'KeyR', true)
    let run = Infinity
    for (let i = 0; i < 60 * 80; i++) {
      const st = s.physics.state
      hold(s, 'KeyS', st.airspeed > 31 && st.pitchDeg < 8)
      s.frame(FRAME, false)
      if (!st.onGround && st.heightAboveGround > 3) {
        run = Math.hypot(st.position.x - x0, st.position.z - z0)
        break
      }
      if (st.crashed) break
    }
    expect(s.physics.state.crashed).toBe(false)
    expect(run).toBeLessThan(1000)
  })

  it('lands on the water and stops, with the brakes as water rudders', () => {
    const a = getAirport(PLACE.airportId)
    const s = seaplaneAtPort()
    s.physics.reset({ position: { x: a.center.x - 1900, y: 110, z: a.center.z }, headingDeg: 90, pitchDeg: 0, airspeed: 34, throttle: 0.1, flaps: 1 / 3, onGround: false, gearUp: false, engineRunning: true })
    let touched = false
    const trace: string[] = []
    for (let i = 0; i < 60 * 150; i++) {
      const st = s.physics.state
      const agl = st.heightAboveGround
      const flare = agl < 7
      const vsTarget = flare ? -0.5 : agl > 40 ? -2.2 : -1.5
      if (st.onGround) touched = true
      // Fly a pitch that gives the wanted sink rate (the nose holds where it is left): stick towards that pitch, then let go.
      const pitchWanted = Math.max(-8, Math.min(12, (vsTarget - st.verticalSpeed) * 1.6 + (flare ? 5 : 0)))
      hold(s, 'KeyS', !touched && st.pitchDeg < pitchWanted - 0.7)
      hold(s, 'KeyW', !touched && st.pitchDeg > pitchWanted + 0.7)
      hold(s, 'KeyR', !touched && !flare && st.airspeed < 33)
      hold(s, 'KeyF', touched || flare || st.airspeed > 35)
      hold(s, 'KeyB', touched && st.groundSpeed > 3)
      s.frame(FRAME, false)
      if (i % 60 === 0 || st.crashed) trace.push(`${i} agl=${agl.toFixed(1)} vs=${st.verticalSpeed.toFixed(1)} as=${st.airspeed.toFixed(0)} p=${st.pitchDeg.toFixed(0)} ${st.crashReason ?? ''}`)
      if (st.crashed || (touched && st.groundSpeed < 0.5)) break
    }
    const st = s.physics.state
    expect(st.crashed, trace.slice(-12).join(' | ')).toBe(false)
    expect(touched).toBe(true)
    expect(st.groundSpeed).toBeLessThan(0.6)
  })

  it('a floatplane put down on a runway is dragged to a stop rather than crashing at once', () => {
    const s = new FlightSession({ mode: 'freeFlight', aircraft: 'seaplane', place: { airportId: 'central', runwayEnd: '36' }, onFinish: () => {} })
    s.reset('freeFlight', { airportId: 'central', runwayEnd: '36' })
    for (let i = 0; i < 120; i++) s.frame(FRAME, false)
    expect(s.physics.state.crashed).toBe(false)
  })
})
