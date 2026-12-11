import { describe, expect, it } from 'vitest'
import { RUNWAY } from '../../config/world'
import { AIRCRAFT_IDS } from '../../config/aircraftCatalog'
import { getAirport } from '../../config/airports'
import type { AircraftState } from '../../simulation/types'
import { createChallenge } from '../challenges'
import { generateMissionBoard, militaryBases, missionKindsFor } from '../missions'
import { airportSiteAt, runwayAt } from '../airportGeometry'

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

describe('Military Aviator missions', () => {
  it('start only from a military air base or a carrier, whatever base was picked', () => {
    for (const id of ['f22', 'f18', 'rafale'] as const) {
      const board = generateMissionBoard(id, 'central', 3)
      expect(board.length, id).toBeGreaterThan(0)
      for (const job of board) expect(['military', 'carrier'], `${id} ${job.mission!.kind}`).toContain(getAirport(job.fromId).class)
    }
  })

  it('offers a recon mission with radar sites and a ceiling, clear of the base', () => {
    const job = generateMissionBoard('f22', militaryBases('f22')[0].id, 5).find((j) => j.mission!.kind === 'recon')!
    expect(job).toBeDefined()
    const plan = job.mission!
    expect(plan.ceiling).toBeGreaterThan(0)
    expect(plan.radars!.length).toBeGreaterThan(0)
    const base = getAirport(job.fromId).center
    for (const r of plan.radars!) expect(Math.hypot(r.x - base.x, r.z - base.z)).toBeGreaterThan(r.range)
  })

  it('a recon is lost when the aircraft flies above the ceiling inside radar cover, and not when it stays low', () => {
    const job = generateMissionBoard('f22', militaryBases('f22')[0].id, 5).find((j) => j.mission!.kind === 'recon')!
    const radar = job.mission!.radars![0]
    const fly = (agl: number) => {
      const c = createChallenge('job', undefined, undefined, 'f22', job)
      const st = makeState({ onGround: false, heightAboveGround: agl, position: { x: radar.x, y: 500, z: radar.z } })
      for (let t = 0; t < 30 && !c.result; t += DT) c.update(st, DT)
      return c
    }
    const high = fly(job.mission!.ceiling! + 200)
    expect(high.result?.outcome).toBe('failure')
    expect(high.result?.headline).toBe('Detected by radar')
    expect(fly(job.mission!.ceiling! - 50).result).toBeNull()
  })
})

describe('landing inside the airport walls', () => {
  it('a landing on the grass inside the destination airport does not fail the mission: the pilot taxis on', () => {
    const job = generateMissionBoard('a320', 'harbor', 1).find((j) => j.mission!.kind === 'airlinePassenger')!
    const dest = getAirport(job.toId)
    // A point inside the airport's walls that is not on any runway.
    let spot: { x: number; z: number } | null = null
    for (let dx = -2500; dx <= 2500 && !spot; dx += 50) {
      for (let dz = -2500; dz <= 2500 && !spot; dz += 50) {
        const x = dest.center.x + dx
        const z = dest.center.z + dz
        if (airportSiteAt(x, z) === dest && !runwayAt(x, z)) spot = { x, z }
      }
    }
    expect(spot, 'a grass point inside the walls').not.toBeNull()
    const c = createChallenge('job', undefined, undefined, 'a320', job)
    // Airborne, then down on the grass inside the airport, then stopped.
    c.update(makeState({ onGround: false, heightAboveGround: 200, position: { x: spot!.x, y: 300, z: spot!.z } }), DT)
    for (let i = 0; i < 5; i++) c.update(makeState({ onGround: true, heightAboveGround: 0, groundSpeed: 40, position: { x: spot!.x, y: 40, z: spot!.z } }), DT)
    expect(c.result).toBeNull()
    for (let t = 0; t < 2 && !c.result; t += DT) c.update(makeState({ onGround: true, heightAboveGround: 0, groundSpeed: 0, position: { x: spot!.x, y: 40, z: spot!.z } }), DT)
    expect(c.result?.outcome).toBe('success')
  })

  it('a landing in the open, outside every airport, still fails', () => {
    const job = generateMissionBoard('a320', 'harbor', 1).find((j) => j.mission!.kind === 'airlinePassenger')!
    const c = createChallenge('job', undefined, undefined, 'a320', job)
    c.update(makeState({ onGround: false, heightAboveGround: 200, position: { x: 1_000_000, y: 300, z: 1_000_000 } }), DT)
    c.update(makeState({ onGround: true, heightAboveGround: 0, groundSpeed: 40, position: { x: 1_000_000, y: 0, z: 1_000_000 } }), DT)
    expect(c.result?.headline).toBe('Wrong destination')
  })
})
