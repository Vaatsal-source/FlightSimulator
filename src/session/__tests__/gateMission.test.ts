import { beforeEach, describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { getAircraft } from '../../config/aircraftCatalog'
import { getRunwayEnd, headingVector } from '../../game/airportGeometry'
import { generateMissionBoard } from '../../game/missions'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { getTelemetry } from '../../state/telemetry'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60
const DEG = Math.PI / 180

function gateSession() {
  const job = generateMissionBoard('a320', 'harbor', 1).find((j) => j.mission!.kind === 'gatePassenger')!
  const place = { airportId: job.fromId, runwayEnd: job.fromEnd }
  const session = new FlightSession({ mode: 'job', aircraft: 'a320', place, job, onFinish: () => {} })
  session.reset('job')
  return { job, session, place }
}

describe('a gate-to-gate mission in the session', () => {
  beforeEach(() => resetAutopilot())

  it('starts like a gate departure: parked on the stand, cold and dark, with the ground panel and the turnaround', () => {
    const { session, job } = gateSession()
    for (let i = 0; i < 30; i++) session.frame(FRAME, false)
    const t = getTelemetry()
    expect(t.onGround).toBe(true)
    expect(t.engineRunning).toBe(false)
    expect(t.ground?.phase).toBe('coldDark')
    expect(t.ground?.services).not.toBeNull()
    expect(t.challenge?.objective).toMatch(/Land at/)
    expect(job.mission!.gate).toBe(true)
    session.dispose()
  })

  it('hands the ground panel over to the arrival when the aircraft lands at the destination, and the mission waits for the gate', () => {
    const { session, job } = gateSession()
    const end = getRunwayEnd(job.toId, 'xx')
    const d = headingVector(end.headingDeg)
    const back = 6000
    session.physics.reset({
      position: { x: end.threshold.x - d.x * back - d.z * 500, y: end.airport.elevation + (back + 300) * Math.tan(3 * DEG) + 130, z: end.threshold.z - d.z * back + d.x * 500 },
      headingDeg: (end.headingDeg + 30 + 360) % 360,
      pitchDeg: 0,
      airspeed: getAircraft('a320').speeds.approach * 1.4,
      throttle: 0.5,
      flaps: 0,
      onGround: false,
      gearUp: true,
    })
    session.keyboard.reset({ throttle: 0.5, flaps: 0, trim: 0, gear: 0 })
    useAutopilotStore.getState().requestAutoland()
    let phase: string | undefined
    for (let t = 0; t < 400; t += FRAME) {
      session.frame(FRAME, false)
      phase = getTelemetry().ground?.phase
      if (phase === 'rollout' || phase === 'vacating') break
    }
    expect(['rollout', 'vacating']).toContain(phase)
    expect(getAirport(job.toId).id).toBe(job.toId)
    // It has not finished the mission by stopping on the runway.
    for (let i = 0; i < 600; i++) session.frame(FRAME, false)
    expect(getTelemetry().challenge?.status).toBe('active')
    expect(getTelemetry().challenge?.objective).toMatch(/taxi to the gate|Vacate/i)
    session.dispose()
  })
})
