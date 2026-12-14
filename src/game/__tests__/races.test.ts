import { describe, expect, it } from 'vitest'
import { RUNWAY } from '../../config/world'
import type { AircraftState } from '../../simulation/types'
import { createChallenge } from '../challenges'
import { nextWeather } from '../dynamicWeather'
import { getAirport } from '../../config/airports'
import { maritimeRoutes, shipPositionAt } from '../maritime'
import { leagueEvents, leagueScore, raceScore, renoRace, rallyRace } from '../races'

const DT = 1 / 60

function makeState(over: Partial<AircraftState> = {}): AircraftState {
  return {
    position: { x: 0, y: RUNWAY.elevation + 1.3, z: 700 },
    velocity: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    controls: { pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0, brakes: 0, trim: 0, gear: 1, speedbrake: 0, reverse: 0 },
    surfaces: { elevator: 0, aileron: 0, rudder: 0, flaps: 0 },
    engine: { running: true, rpm: 700, spool: 0, thrust: 0, n1: 0.26, afterburner: false },
    gearPosition: 1,
    speedbrakePosition: 0,
    thrustVector: 0,
    airspeed: 0,
    mach: 0,
    groundSpeed: 0,
    altitude: RUNWAY.elevation + 1.3,
    heightAboveGround: 0,
    verticalSpeed: 0,
    angleOfAttack: 0,
    sideslip: 0,
    headingDeg: 0,
    pitchDeg: 0,
    bankDeg: 0,
    gForce: 1,
    stallWarning: false,
    stalled: false,
    onGround: true,
    crashed: false,
    crashReason: null,
    simTime: 0,
    ...over,
  }
}



describe('races', () => {
  it('a Reno race has pylons x laps gates and a finite par time', () => {
    const job = renoRace('trainer', 'central', 3)
    expect(job.race!.gates).toHaveLength(12)
    expect(job.race!.parTime).toBeGreaterThan(60)
  })

  it('finishes after the last gate and scores by par time', () => {
    const job = renoRace('trainer', 'central', 1)
    const c = createChallenge('job', undefined, undefined, 'trainer', job)
    for (const g of job.race!.gates) c.update(makeState({ onGround: false, heightAboveGround: 80, position: { x: g.x, y: 80, z: g.z } }), DT)
    expect(c.result?.outcome).toBe('success')
  })

  it('a gate flown too high does not count', () => {
    const job = renoRace('trainer', 'central', 1)
    const c = createChallenge('job', undefined, undefined, 'trainer', job)
    const g = job.race!.gates[0]
    c.update(makeState({ onGround: false, heightAboveGround: 900, position: { x: g.x, y: 900, z: g.z } }), DT)
    expect(c.progress.fraction).toBe(0)
  })

  it('a rally ends back at the start', () => {
    const job = rallyRace('trainer', 'central')
    const last = job.race!.gates[job.race!.gates.length - 1]
    expect(last).toMatchObject({ x: getAirport('central').center.x, z: getAirport('central').center.z })
    expect(job.race!.gates.length).toBeGreaterThan(2)
  })

  it('scores fall with slower times and league events are stable within a week', () => {
    expect(raceScore(100, 100)).toBe(1000)
    expect(raceScore(200, 100)).toBe(500)
    expect(leagueScore(100, 100)).toBe(10000)
    const t = Math.floor(Date.UTC(2026, 5, 3) / (7 * 86_400_000)) * 7 * 86_400_000 + 86_400_000
    expect(leagueEvents(t).map((e) => e.key)).toEqual(leagueEvents(t + 2 * 86_400_000).map((e) => e.key))
    expect(leagueEvents(t)[0].key).not.toBe(leagueEvents(t + 8 * 86_400_000)[0].key)
  })
})

describe('weather and ships', () => {
  it('weather moves to a neighbouring state', () => {
    expect(nextWeather('clear', 0.99)).toBe('fog')
    expect(nextWeather('thunderstorm', 0.1)).toBe('rain')
    expect(nextWeather('rain', 0.1)).toBe('overcast')
  })

  it('ships stay on their route', () => {
    const routes = maritimeRoutes()
    for (const r of routes) {
      const p = shipPositionAt(r, 1234)
      const minX = Math.min(r.a.x, r.b.x) - 1
      const maxX = Math.max(r.a.x, r.b.x) + 1
      expect(p.x).toBeGreaterThanOrEqual(minX)
      expect(p.x).toBeLessThanOrEqual(maxX)
    }
  })
})

describe('race modes and difficulty', () => {
  it('a timed race has a fixed clock that gets shorter with the difficulty, and no rivals', () => {
    const easy = renoRace('trainer', 'central', 3, undefined, false, { mode: 'timed', difficulty: 'easy' }).race!
    const hard = renoRace('trainer', 'central', 3, undefined, false, { mode: 'timed', difficulty: 'hard' }).race!
    expect(easy.rivals).toHaveLength(0)
    expect(easy.timeLimit!).toBeGreaterThan(hard.timeLimit!)
    expect(easy.gates[0].radius).toBeGreaterThan(hard.gates[0].radius)
    expect(easy.gates[0].maxAgl).toBeGreaterThan(hard.gates[0].maxAgl)
  })

  it('a ranked race has two or three AI rivals and no fixed clock', () => {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const plan = rallyRace('f18', 'central', undefined, false, 6, { mode: 'ranked', difficulty }).race!
      expect(plan.timeLimit).toBeNull()
      expect(plan.rivals.length).toBeGreaterThanOrEqual(2)
      expect(plan.rivals.length).toBeLessThanOrEqual(3)
      expect(plan.rivals.every((r) => r.aircraftId !== 'f18')).toBe(true)
    }
  })

  it('league events keep their plain, unlimited form', () => {
    for (const e of leagueEvents()) {
      expect(e.job.race!.timeLimit).toBeNull()
      expect(e.job.race!.rivals).toHaveLength(0)
    }
  })

  it('a timed race fails when the clock runs out', () => {
    const job = renoRace('trainer', 'central', 1, undefined, false, { mode: 'timed', difficulty: 'hard' })
    const c = createChallenge('job', undefined, undefined, 'trainer', job)
    for (let t = 0; t < job.race!.timeLimit! + 2 && !c.result; t += 1) c.update(makeState(), 1)
    expect(c.result?.outcome).toBe('failure')
    expect(c.result?.headline).toBe('Out of time')
  })

  it('in a ranked race a rival that finishes first wins it', () => {
    const job = renoRace('trainer', 'central', 1, undefined, false, { mode: 'ranked', difficulty: 'hard' })
    const c = createChallenge('job', undefined, undefined, 'trainer', job)
    for (let t = 0; t < 3000 && !c.result; t += 1) c.update(makeState(), 1)
    expect(c.result?.outcome).toBe('failure')
    expect(c.result?.headline).toBe('Race lost')
  })
})
