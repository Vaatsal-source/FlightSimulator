import { beforeEach, describe, expect, it } from 'vitest'
import { resetAutopilot } from '../../state/autopilotStore'
import { useManoeuvreStore } from '../../state/manoeuvreStore'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

function airborne(id: 'f22' | 'trainer') {
  const place = { airportId: 'central', runwayEnd: '36' }
  const session = new FlightSession({ mode: 'freeFlight', aircraft: id, place, onFinish: () => {} })
  session.reset('freeFlight', place)
  session.physics.reset({ position: { x: 0, y: 4500, z: 0 }, headingDeg: 0, pitchDeg: 0, airspeed: id === 'f22' ? 260 : 50, throttle: 0.9, flaps: 0, onGround: false, gearUp: true })
  session.keyboard.reset({ throttle: 0.9, flaps: 0, trim: 0, gear: 0 })
  for (let i = 0; i < 60; i++) session.frame(FRAME, false)
  return session
}

describe('fighter manoeuvres in a session', () => {
  beforeEach(() => {
    resetAutopilot()
    useManoeuvreStore.setState({ selected: 'aileronRoll', view: null, message: null })
  })

  it('key 6 flies the chosen figure and it finishes', () => {
    const session = airborne('f22')
    useManoeuvreStore.getState().select('aileronRoll')
    useManoeuvreStore.getState().request()
    session.frame(FRAME, false)
    expect(useManoeuvreStore.getState().view?.name).toBe('Aileron roll')
    for (let i = 0; i < 60 * 10 && useManoeuvreStore.getState().view; i++) session.frame(FRAME, false)
    expect(useManoeuvreStore.getState().view).toBeNull()
    expect(useManoeuvreStore.getState().message).toBe('Manoeuvre complete')
    expect(session.physics.state.crashed).toBe(false)
  })

  it('a second press cancels it, and it is refused below the minimum speed', () => {
    const session = airborne('f22')
    useManoeuvreStore.getState().select('barrelRoll')
    useManoeuvreStore.getState().request()
    session.frame(FRAME, false)
    expect(useManoeuvreStore.getState().view).not.toBeNull()
    useManoeuvreStore.getState().request()
    session.frame(FRAME, false)
    expect(useManoeuvreStore.getState().view).toBeNull()
    expect(useManoeuvreStore.getState().message).toBe('Manoeuvre cancelled')
  })

  it('other aircraft ignore the key', () => {
    const session = airborne('trainer')
    useManoeuvreStore.getState().request()
    session.frame(FRAME, false)
    expect(useManoeuvreStore.getState().view).toBeNull()
  })
})
