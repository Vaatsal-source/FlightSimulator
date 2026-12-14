import { beforeEach, describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { runwayEnds } from '../../game/airportGeometry'
import { currentDominationMap, ZONE_WARNING_S } from '../../game/domination'
import { resetAutopilot } from '../../state/autopilotStore'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

describe('the Domination play zone', () => {
  beforeEach(() => {
    resetAutopilot()
    useMultiplayerStore.setState({ mode: 'dogfight', domination: true, solo: false, pendingCrash: null, pendingDestruction: false, zoneLeft: null })
  })

  it('counts ten seconds down once the aircraft is outside the zone, then destroys it; coming back stops the count', () => {
    const place = { airportId: 'central', runwayEnd: runwayEnds(getAirport('central'))[0].designator }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'f22', place, onFinish: () => {} })
    session.setMultiplayerStart(true)
    session.reset('freeFlight', place)
    const r = currentDominationMap().playRadius
    const out = { position: { x: r + 2000, y: 1500, z: 0 }, headingDeg: 90, pitchDeg: 0, airspeed: 5, throttle: 0, flaps: 0, onGround: false, gearUp: true }
    // Right at the edge of the sim: hold the aircraft there (a stalled, slow aircraft stays about where it is for the few seconds checked).
    session.physics.reset(out)
    for (let t = 0; t < 3; t += FRAME) {
      session.physics.state.position.x = r + 2000
      session.physics.state.position.y = 1500
      session.frame(FRAME, false)
    }
    const left = useMultiplayerStore.getState().zoneLeft
    expect(left).not.toBeNull()
    expect(left!).toBeLessThanOrEqual(ZONE_WARNING_S)
    expect(left!).toBeGreaterThan(5)
    // Back inside: the warning goes.
    session.physics.state.position.x = 0
    session.frame(FRAME, false)
    expect(useMultiplayerStore.getState().zoneLeft).toBeNull()
    // Outside for the full ten seconds: destroyed.
    for (let t = 0; t < ZONE_WARNING_S + 1; t += FRAME) {
      session.physics.state.position.x = r + 2000
      session.physics.state.position.y = 1500
      session.frame(FRAME, false)
      if (useMultiplayerStore.getState().pendingCrash) break
    }
    expect(useMultiplayerStore.getState().pendingCrash).toMatch(/play zone/)
    expect(useMultiplayerStore.getState().pendingDestruction).toBe(true)
    session.dispose()
  })
})
