import { describe, expect, it } from 'vitest'
import { RUNWAY } from '../../config/world'
import { AIRCRAFT_IDS } from '../../config/aircraftCatalog'
import { getAirport } from '../../config/airports'
import type { AircraftState } from '../../simulation/types'
import { createChallenge } from '../challenges'
import { generateMissionBoard, missionKindsFor } from '../missions'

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


describe('mission board', () => {
  it('offers valid missions for every aircraft that can fly them', () => {
    for (const id of AIRCRAFT_IDS) {
      const kinds = missionKindsFor(id)
      const board = generateMissionBoard(id, 'central', 1)
      if (kinds.length === 0) expect(board).toEqual([])
      for (const job of board) {
        const m = job.mission!
        expect(kinds).toContain(m.kind)
        expect(m.stages.length).toBeGreaterThan(0)
        expect(job.timeLimit).toBeGreaterThan(0)
        for (const s of m.stages) if (s.type === 'land') expect(() => getAirport(s.airportId)).not.toThrow()
        expect(() => getAirport(job.fromId)).not.toThrow()
      }
    }
  })

  it('does not offer a completed mission again', () => {
    const first = generateMissionBoard('trainer', 'central', 1)
    const done = Object.fromEntries(first.map((j) => [j.mission!.id, 1]))
    const next = generateMissionBoard('trainer', 'central', 1, done)
    for (const j of next) expect(done[j.mission!.id]).toBeUndefined()
  })
})

describe('mission challenge', () => {
  it('a search stage completes after holding low over the area, then asks to land at base', () => {
    const job = generateMissionBoard('trainer', 'central', 1).find((j) => j.mission!.kind === 'searchRescue')!
    const c = createChallenge('job', undefined, undefined, 'trainer', job)
    const first = job.mission!.stages[0]
    if (first.type !== 'reach') throw new Error('expected a reach stage')
    const over = { x: first.x, y: 200, z: first.z }
    expect(c.progress.target).toMatchObject({ x: first.x, z: first.z })
    for (let i = 0; i < 60 * 5; i++) c.update(makeState({ onGround: false, heightAboveGround: 200, position: over }), DT)
    const next = job.mission!.stages[1]
    if (next.type !== 'reach') throw new Error('expected a second reach stage')
    expect(c.progress.target).toMatchObject({ x: next.x, z: next.z })
    expect(c.result).toBeNull()
  })

  it('flying too high does not count', () => {
    const job = generateMissionBoard('trainer', 'central', 1).find((j) => j.mission!.kind === 'searchRescue')!
    const c = createChallenge('job', undefined, undefined, 'trainer', job)
    const first = job.mission!.stages[0]
    if (first.type !== 'reach') throw new Error('expected a reach stage')
    for (let i = 0; i < 60 * 10; i++) c.update(makeState({ onGround: false, heightAboveGround: 2000, position: { x: first.x, y: 2000, z: first.z } }), DT)
    expect(c.progress.target).toMatchObject({ x: first.x, z: first.z })
  })

  it('coming down in the open during a search fails the mission', () => {
    const job = generateMissionBoard('trainer', 'central', 1).find((j) => j.mission!.kind === 'searchRescue')!
    const c = createChallenge('job', undefined, undefined, 'trainer', job)
    c.update(makeState({ onGround: false, heightAboveGround: 100, position: { x: 18000, y: 100, z: 18000 } }), DT)
    c.update(makeState({ onGround: true, heightAboveGround: 0, groundSpeed: 0, position: { x: 18000, y: 5, z: 18000 } }), DT)
    expect(c.result?.outcome).toBe('failure')
  })
})

describe('the gate-to-gate passenger flight', () => {
  const board = generateMissionBoard('a320', 'harbor', 1)
  const job = board.find((j) => j.mission!.kind === 'gatePassenger')!

  it('is offered to the airliners from an airport with gates, and not to the others', () => {
    expect(job).toBeDefined()
    expect(missionKindsFor('a220')).toContain('gatePassenger')
    expect(missionKindsFor('trainer')).not.toContain('gatePassenger')
    expect(job.mission!.gate).toBe(true)
    const stage = job.mission!.stages[0]
    expect(stage).toMatchObject({ type: 'land', gate: true })
    // It carries the gate work in its time limit.
    expect(job.timeLimit).toBeGreaterThan(1500)
    expect(job.fromId).toBe('harbor')
    expect(getAirport(job.toId).class).toMatch(/international|regional/)
    // From a short strip (no gates) the flight starts at the nearest airport that has them.
    const fromStrip = generateMissionBoard('a320', 'central', 1).find((j) => j.mission!.kind === 'gatePassenger')
    if (fromStrip) expect(getAirport(fromStrip.fromId).class).toMatch(/international|regional/)
  })

  it('is not over when the aircraft stops on the runway: only parked at the gate with the passengers off', () => {
    const c = createChallenge('job', undefined, undefined, 'a320', job)
    const dest = getAirport(job.toId)
    const at = { x: dest.center.x, y: dest.elevation, z: dest.center.z }
    c.update(makeState({ onGround: false, heightAboveGround: 20, position: at }), DT)
    c.update(makeState({ onGround: false, heightAboveGround: 20, position: at, verticalSpeed: -1 }), DT)
    c.update(makeState({ onGround: true, heightAboveGround: 0, position: at, groundSpeed: 40 }), DT)
    // Stopped for a long time: a plain landing mission would be done by now.
    for (let i = 0; i < 600; i++) c.update(makeState({ onGround: true, heightAboveGround: 0, position: at, groundSpeed: 0 }), DT)
    expect(c.result).toBeNull()
    expect(c.progress.objective).toMatch(/taxi to the gate/i)
    c.setGate?.({ phase: 'taxiIn', deplaned: false })
    c.update(makeState({ onGround: true, position: at }), DT)
    expect(c.result).toBeNull()
    c.setGate?.({ phase: 'parked', deplaned: false })
    c.update(makeState({ onGround: true, position: at }), DT)
    expect(c.result).toBeNull()
    expect(c.progress.objective).toMatch(/deplane/i)
    c.setGate?.({ phase: 'parked', deplaned: true })
    c.update(makeState({ onGround: true, position: at }), DT)
    expect(c.result?.outcome).toBe('success')
  })
})
