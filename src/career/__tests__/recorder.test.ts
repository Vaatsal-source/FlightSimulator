import { beforeEach, describe, expect, it } from 'vitest'
import { getAircraft } from '../../config/aircraftCatalog'
import { getRunwayEnd, headingVector } from '../../game/airportGeometry'
import { FlightSession } from '../../session/FlightSession'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { useGameStore } from '../../state/gameStore'
import { useCareerStore } from '../careerStore'
import { emptyProgress } from '../types'

const DEG = Math.PI / 180

describe('the flight recorder', () => {
  beforeEach(() => {
    resetAutopilot()
    useCareerStore.setState({ progress: emptyProgress(), user: null, sync: 'guest', lastOutcome: null })
  })

  it('an autoland is recorded as a flight with one soft landing, at its airport, and earns XP and achievements', () => {
    useGameStore.getState().updateSettings({ timeOfDay: 'night', weather: 'overcast' })
    const place = { airportId: 'central', runwayEnd: '36' }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'trainer', place, onFinish: () => {} })
    session.reset('freeFlight')
    const end = getRunwayEnd(place.airportId, place.runwayEnd)
    const d = headingVector(end.headingDeg)
    session.physics.reset({
      position: { x: end.threshold.x - d.x * 6000 - d.z * 500, y: end.airport.elevation + 6300 * Math.tan(3 * DEG) + 130, z: end.threshold.z - d.z * 6000 + d.x * 500 },
      headingDeg: (end.headingDeg + 30) % 360,
      pitchDeg: 0,
      airspeed: 45,
      throttle: 0.5,
      flaps: 0,
      onGround: false,
      gearUp: true,
    })
    session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
    useAutopilotStore.getState().requestAutoland()
    for (let t = 0; t < 400; t += 1 / 60) {
      session.frame(1 / 60, false)
      if (useAutopilotStore.getState().message?.startsWith('Autoland complete')) break
    }
    // Let it settle on the ground for the two-second rule, then end the flight.
    for (let i = 0; i < 200; i++) session.frame(1 / 60, false)
    // The landing was paid the moment it settled, long before the flight ended.
    const live = useCareerStore.getState().progress
    expect(live.stats.landings).toBe(1)
    expect(live.xp).toBeGreaterThan(40)
    session.dispose()
    const p = useCareerStore.getState().progress
    expect(JSON.stringify(p.stats), useAutopilotStore.getState().message ?? '').toContain('"flights":1')
    expect(p.stats.flights).toBe(1)
    expect(p.stats.landings, JSON.stringify(p.stats)).toBe(1)
    expect(p.stats.autolands).toBe(1)
    expect(p.stats.nightLandings).toBe(1)
    expect(p.stats.badWeatherLandings).toBe(1)
    expect(p.stats.airportsLanded).toEqual(['central'])
    expect(p.stats.aircraftFlown).toEqual(['trainer'])
    expect(p.xp).toBeGreaterThan(40)
    expect(p.achievements.autoland).toBeDefined()
    expect(useCareerStore.getState().lastOutcome?.xpGained).toBe(p.xp)
    expect(getAircraft('trainer').floats).not.toBe(true)
    useGameStore.getState().updateSettings({ timeOfDay: 'noon', weather: 'clear' })
  })

  it('a flight that never leaves the ground is not recorded', () => {
    const place = { airportId: 'central', runwayEnd: '36' }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'trainer', place, onFinish: () => {} })
    session.reset('freeFlight')
    for (let i = 0; i < 120; i++) session.frame(1 / 60, false)
    session.dispose()
    expect(useCareerStore.getState().progress.stats.flights).toBe(0)
  })

  it('XP is paid as it is earned: a minute in the air pays at once, and ending the flight adds no second count', () => {
    const place = { airportId: 'central', runwayEnd: '36' }
    const session = new FlightSession({ mode: 'freeFlight', aircraft: 'trainer', place, onFinish: () => {} })
    session.reset('freeFlight')
    const end = getRunwayEnd(place.airportId, place.runwayEnd)
    session.physics.reset({ position: { x: end.threshold.x, y: end.airport.elevation + 900, z: end.threshold.z }, headingDeg: end.headingDeg, pitchDeg: 0, airspeed: 50, throttle: 0.6, flaps: 0, onGround: false, gearUp: true })
    session.keyboard.reset({ throttle: 0.6, flaps: 0, trim: 0, gear: 0 })
    for (let t = 0; t < 50; t += 1 / 60) session.frame(1 / 60, false)
    expect(useCareerStore.getState().progress.xp).toBe(0)
    for (let t = 0; t < 20; t += 1 / 60) session.frame(1 / 60, false)
    const mid = useCareerStore.getState().progress
    expect(mid.xp).toBeGreaterThanOrEqual(1)
    expect(mid.stats.flights).toBe(1)
    session.dispose()
    const end2 = useCareerStore.getState().progress
    expect(end2.stats.flights).toBe(1)
    expect(end2.stats.airSeconds).toBeGreaterThan(60)
    expect(end2.xp).toBe(mid.xp)
    expect(end2.logbook).toHaveLength(1)
    expect(end2.logbook[0].xp).toBe(mid.xp)
  })
})
