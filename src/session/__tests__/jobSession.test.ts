import { describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { generateJobs } from '../../game/jobs'
import { getTelemetry } from '../../state/telemetry'
import { FlightSession } from '../FlightSession'

describe('a commercial job flight', () => {
  const job = generateJobs('a320', 'harbor', null, () => 0.4, 1)[0]
  const place = { airportId: job.fromId, runwayEnd: job.fromEnd }

  it('starts lined up on the departure runway with the job as its objective', () => {
    const session = new FlightSession({ mode: 'job', aircraft: 'a320', place, job, onFinish: () => {} })
    const p = session.physics.state.position
    const from = getAirport(job.fromId)
    expect(Math.hypot(p.x - from.center.x, p.z - from.center.z)).toBeLessThan(4500)
    expect(session.physics.state.onGround).toBe(true)
    session.reset('job', place)
    for (let i = 0; i < 30; i++) session.frame(1 / 60, false)
    const hud = getTelemetry().challenge!
    expect(hud.mode).toBe('job')
    expect(hud.objective).toContain('Take off for')
    expect(hud.timeLimit).toBe(job.timeLimit)
  })
})
