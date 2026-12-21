import { describe, expect, it } from 'vitest'
import { generateMissionBoard, type MissionStage } from '../missions'
import { createChallenge } from '../challenges'
import { createAircraftState } from '../../simulation/state'
import type { Job } from '../jobs'

const find = (aircraft: 'c17' | 'c130', kind: string, pred: (j: Job) => boolean = () => true): Job => {
  for (let serial = 1; serial < 200; serial++) {
    const j = generateMissionBoard(aircraft, 'harbor', serial).find((x) => x.mission!.kind === kind && pred(x))
    if (j) return j
  }
  throw new Error(`no ${kind} mission`)
}
const start = (job: Job, aircraft: 'c17' | 'c130') => createChallenge('job', undefined, { airportId: job.fromId, runwayEnd: job.fromEnd }, aircraft, job)
const reach = (job: Job, i = 0): Extract<MissionStage, { type: 'reach' }> => {
  const s = job.mission!.stages[i]
  if (s.type !== 'reach') throw new Error('reach expected')
  return s
}

describe('search and rescue for the heavy transports', () => {
  it('spots the survivors on a quick low pass over the area, and says so', () => {
    const job = find('c17', 'searchRescue', (j) => j.mission!.stages[0].type === 'reach' && reach(j).ship === undefined)
    const c = start(job, 'c17')
    const a = reach(job)
    expect(a.maxAgl).toBeLessThanOrEqual(500)
    const s = createAircraftState()
    s.onGround = false
    s.heightAboveGround = a.maxAgl - 50
    s.position.z = a.z
    // A C-17 on a low pass crosses the whole area in well under ten seconds.
    for (let i = 0; i < 40; i++) {
      s.position.x = a.x - a.radius + (i * 2 * a.radius) / 40
      s.simTime += 0.25
      c.update(s, 0.25)
    }
    expect(c.progress.objective).toMatch(/second area/i)
    expect(c.takeNotice?.()).toMatch(/survivors spotted/i)
  })

  it('does not spot them from above the ceiling', () => {
    const job = find('c17', 'searchRescue', (j) => j.mission!.stages[0].type === 'reach' && reach(j).ship === undefined)
    const c = start(job, 'c17')
    const a = reach(job)
    const s = createAircraftState()
    s.onGround = false
    s.heightAboveGround = a.maxAgl + 300
    s.position.x = a.x
    s.position.z = a.z
    for (let i = 0; i < 100; i++) c.update(s, 0.25)
    expect(c.progress.objective).toMatch(/first area/i)
  })
})

describe('the drop key', () => {
  it('a wildfire water drop shows a Drop button, and drops only when the aircraft is over the fire and low', () => {
    const job = find('c130', 'firefighting')
    const c = start(job, 'c130')
    const drop = reach(job)
    expect(drop.drop).toBe('water')
    const s = createAircraftState()
    s.onGround = false
    s.position.x = drop.x + 3000
    s.position.z = drop.z
    s.heightAboveGround = 150
    c.update(s, 0.1)
    expect(c.progress.drop).toEqual({ kind: 'water', ready: false })
    expect(c.drop?.()).toMatch(/not over the drop zone/i)
    s.position.x = drop.x
    c.update(s, 0.1)
    expect(c.progress.drop?.ready).toBe(true)
    expect(c.drop?.()).toMatch(/water dropped/i)
    expect(c.takeDropped?.()?.kind).toBe('water')
    c.update(s, 0.1)
    expect(c.progress.objective).toMatch(/water drop 2/i)
  })

  it('too high over the zone does not count', () => {
    const job = find('c130', 'firefighting')
    const c = start(job, 'c130')
    const drop = reach(job)
    const s = createAircraftState()
    s.onGround = false
    s.position.x = drop.x
    s.position.z = drop.z
    s.heightAboveGround = drop.maxAgl + 500
    c.update(s, 0.1)
    expect(c.drop?.()).toMatch(/not over the drop zone/i)
  })
})

describe('the airdrop supplies mission', () => {
  it('drops the supplies over a zone in the air, then lands at the strip', () => {
    const job = find('c130', 'remoteCargo', (j) => j.mission!.stages[0].type === 'reach')
    expect(job.mission!.stages.map((s) => s.type)).toEqual(['reach', 'land'])
    const c = start(job, 'c130')
    const zone = reach(job)
    expect(zone.drop).toBe('supplies')
    const s = createAircraftState()
    s.onGround = false
    s.position.x = zone.x
    s.position.z = zone.z
    s.heightAboveGround = 200
    c.update(s, 0.1)
    expect(c.drop?.()).toMatch(/supplies away/i)
    expect(c.takeDropped?.()?.kind).toBe('supplies')
    c.update(s, 0.1)
    expect(c.progress.objective).toMatch(/land at/i)
  })
})
