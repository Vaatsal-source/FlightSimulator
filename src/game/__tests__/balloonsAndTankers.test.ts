import { describe, expect, it } from 'vitest'
import { BALLOON_COUNT, BalloonField, COLLECT_RADIUS, LOSE_DISTANCE } from '../balloons'
import { generateFreeTasks, generateMissionBoard, missionKindsFor, REFUEL_DWELL, REFUEL_RANGE } from '../missions'
import { createChallenge } from '../challenges'
import { createAircraftState } from '../../simulation/state'

let seed = 7
const rng = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}

describe('hot air balloons', () => {
  it('appear over the first moments, fly at a height above the ground, and are collected when the aircraft reaches one', () => {
    const field = new BalloonField(rng, () => 0)
    const at = { x: 0, y: 1000, z: 0 }
    expect(field.update(at, 0)).toEqual([])
    for (let t = 1; t <= 40; t++) field.update(at, t)
    expect(field.balloons).toHaveLength(BALLOON_COUNT)
    for (const b of field.balloons) {
      expect(b.y).toBeGreaterThanOrEqual(300)
      expect(Math.hypot(b.x, b.z)).toBeGreaterThan(3000)
    }
    const target = field.balloons[0]
    const got = field.update({ x: target.x + COLLECT_RADIUS * 0.5, y: target.y, z: target.z }, 41)
    expect(got).toEqual([target.id])
    expect(field.balloons).toHaveLength(BALLOON_COUNT - 1)
    // It comes back somewhere else after a while.
    for (let t = 42; t < 140; t++) field.update(at, t)
    expect(field.balloons).toHaveLength(BALLOON_COUNT)
    expect(field.balloons.some((b) => b.id === target.id)).toBe(false)
  })

  it('one left far behind is replaced up ahead, and passing nearby but not close enough collects nothing', () => {
    const field = new BalloonField(rng, () => 0)
    for (let t = 0; t <= 40; t++) field.update({ x: 0, y: 1000, z: 0 }, t)
    const first = field.balloons.map((b) => b.id)
    const far = { x: LOSE_DISTANCE * 3, y: 1000, z: 0 }
    expect(field.update(far, 41)).toEqual([])
    expect(field.balloons.map((b) => b.id).some((id) => first.includes(id))).toBe(false)
    const b = field.balloons[0]
    expect(field.update({ x: b.x + COLLECT_RADIUS * 3, y: b.y, z: b.z }, 42)).toEqual([])
  })
})

describe('aerial refuelling missions for the heavy transports', () => {
  it('are offered to the C-17, C-5, C-130 and Il-76, and not to the airliners or the fighters', () => {
    for (const id of ['c17', 'c5', 'c130', 'il76'] as const) expect(missionKindsFor(id)).toContain('aerialRefuel')
    for (const id of ['a320', 'f22', 'trainer'] as const) expect(missionKindsFor(id)).not.toContain('aerialRefuel')
  })

  it('has two AI receivers to join up with, each held within a range for a time, then a landing', () => {
    const job = generateMissionBoard('c17', 'harbor', 3).find((j) => j.mission!.kind === 'aerialRefuel')!
    const stages = job.mission!.stages
    expect(stages.map((s) => s.type)).toEqual(['reach', 'reach', 'land'])
    for (const s of stages.slice(0, 2)) {
      if (s.type !== 'reach') throw new Error('receiver expected')
      expect(s.escort?.model).toBeTruthy()
      expect(s.radius).toBe(REFUEL_RANGE)
      expect(s.dwell).toBe(REFUEL_DWELL)
    }
  })

  it('transfers fuel only while the tanker stays within range of the receiver, and the next receiver follows', () => {
    const job = generateMissionBoard('c17', 'harbor', 3).find((j) => j.mission!.kind === 'aerialRefuel')!
    const challenge = createChallenge('job', undefined, { airportId: job.fromId, runwayEnd: job.fromEnd }, 'c17', job)
    const first = job.mission!.stages[0]
    if (first.type !== 'reach' || !first.escort) throw new Error('receiver expected')
    const s = createAircraftState()
    s.onGround = false
    s.heightAboveGround = 3000
    // Far from the receiver: nothing is transferred.
    s.position.x = first.x + 20_000
    s.position.z = first.z
    s.position.y = 3600
    for (let i = 0; i < 200; i++) {
      s.simTime += 0.5
      challenge.update(s, 0.5)
    }
    expect(challenge.progress.objective).toMatch(/receiver 1/i)
    // Alongside it (a little off its wing): the first receiver is fed, and the second one follows.
    for (let i = 0; i < 100; i++) {
      s.simTime += 0.5
      const e = challenge.progress.escort!
      s.position.x = e.x + 150
      s.position.y = e.y
      s.position.z = e.z
      challenge.update(s, 0.5)
    }
    expect(challenge.progress.objective).toMatch(/receiver 2/i)
    expect(challenge.takeNotice?.()).toMatch(/taken its fuel/)
  })

  it('the free-flight tasks are the career missions without a time limit, and a gate task on the ground starts where the aircraft stands', () => {
    const here = { x: 100, z: 200, headingDeg: 90 }
    const tasks = generateFreeTasks('a320', 'harbor', 2, here)
    expect(tasks.length).toBeGreaterThan(1)
    for (const t of tasks) {
      expect(t.mission!.free).toBe(true)
      expect(t.timeLimit).toBeGreaterThan(80_000)
      expect(t.fromId).toBe('harbor')
    }
    const gate = tasks.find((t) => t.mission!.kind === 'gatePassenger')
    expect(gate?.mission!.fromHere).toEqual(here)
    expect(tasks.filter((t) => t.mission!.kind !== 'gatePassenger').every((t) => t.mission!.fromHere === undefined)).toBe(true)
  })
})
