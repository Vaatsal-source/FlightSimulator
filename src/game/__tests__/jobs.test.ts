import { describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { createChallenge } from '../challenges'
import { COMMERCIAL_AIRCRAFT, generateJobs, jobAirports, jobKindsFor, jobTimeLimit } from '../jobs'
import { runwayEnds } from '../airportGeometry'
import type { AircraftState } from '../../simulation/types'

/** Deterministic "random" numbers. */
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

function state(over: Partial<AircraftState>): AircraftState {
  return {
    position: { x: 0, y: 0, z: 0 },
    onGround: false,
    crashed: false,
    heightAboveGround: 100,
    groundSpeed: 70,
    airspeed: 70,
    verticalSpeed: 0,
    gForce: 1,
    bankDeg: 0,
    stalled: false,
    headingDeg: 0,
    ...over,
  } as AircraftState
}

describe('job generation', () => {
  it('only offers airports the aircraft can use, never ships, and never the start field', () => {
    for (const id of COMMERCIAL_AIRCRAFT) {
      for (const from of jobAirports(id)) {
        for (const j of generateJobs(id, from.id, null, seeded(7), 3)) {
          expect(j.toId).not.toBe(from.id)
          expect(getAirport(j.toId).class).not.toBe('carrier')
          expect(jobAirports(id).map((a) => a.id)).toContain(j.toId)
          expect(jobKindsFor(id)).toContain(j.kind)
          expect(j.distance).toBeGreaterThanOrEqual(12_000)
          expect(runwayEnds(from).map((e) => e.designator)).toContain(j.fromEnd)
        }
      }
    }
  })

  it('offers distinct destinations and keeps the chosen runway', () => {
    const end = runwayEnds(getAirport('harbor'))[1].designator
    const jobs = generateJobs('a320', 'harbor', end, seeded(3), 3)
    expect(new Set(jobs.map((j) => j.toId)).size).toBe(jobs.length)
    for (const j of jobs) expect(j.fromEnd).toBe(end)
  })

  it('gives urgent medical flights less slack than cargo', () => {
    expect(jobTimeLimit('medical', 40_000, 'global8000')).toBeLessThan(jobTimeLimit('cargo', 40_000, 'global8000'))
  })
})

describe('job challenge', () => {
  const job = generateJobs('a320', 'central', null, seeded(11), 1)[0]
  const dest = getAirport(job.toId)
  const onDestRunway = { x: dest.center.x, y: dest.elevation, z: dest.center.z }

  it('succeeds with a gentle landing and stop on the destination runway', () => {
    const c = createChallenge('job', undefined, undefined, 'a320', job)
    c.update(state({ onGround: true, heightAboveGround: 0, groundSpeed: 0 }), 0.1)
    c.update(state({ position: onDestRunway }), 0.1)
    c.update(state({ position: onDestRunway, verticalSpeed: -1 }), 0.1)
    c.update(state({ position: onDestRunway, onGround: true, heightAboveGround: 0, groundSpeed: 40 }), 0.1)
    for (let i = 0; i < 10; i++) c.update(state({ position: onDestRunway, onGround: true, heightAboveGround: 0, groundSpeed: 0 }), 0.1)
    expect(c.result?.outcome).toBe('success')
    expect(c.result?.score).toBeGreaterThan(800)
  })

  it('fails when you land at the wrong airport', () => {
    const other = getAirport(job.toId === 'harbor' ? 'westport' : 'harbor')
    const c = createChallenge('job', undefined, undefined, 'a320', job)
    c.update(state({ position: { x: other.center.x, y: 0, z: other.center.z } }), 0.1)
    c.update(state({ position: { x: other.center.x, y: 0, z: other.center.z }, onGround: true, heightAboveGround: 0 }), 0.1)
    expect(c.result?.outcome).toBe('failure')
    expect(c.result?.headline).toBe('Wrong destination')
  })

  it('fails when the time runs out', () => {
    const c = createChallenge('job', undefined, undefined, 'a320', job)
    c.update(state({}), job.timeLimit + 1)
    expect(c.result?.headline).toBe('Out of time')
  })

  it('needs a job', () => {
    expect(() => createChallenge('job')).toThrow()
  })
})

describe('seaports and floatplanes', () => {
  it('a floatplane flies jobs between seaports only; wheeled aircraft never use a seaport', () => {
    const ports = jobAirports('seaplane')
    expect(ports.length).toBeGreaterThanOrEqual(4)
    for (const a of ports) expect(a.class).toBe('seaport')
    for (const id of COMMERCIAL_AIRCRAFT.filter((x) => x !== 'seaplane')) {
      for (const a of jobAirports(id)) expect(a.class, `${id} at ${a.id}`).not.toBe('seaport')
    }
  })
})
