import { beforeEach, describe, expect, it } from 'vitest'
import { getAirport } from '../../config/airports'
import { getAircraft } from '../../config/aircraftCatalog'
import { getRunwayEnd, headingVector } from '../../game/airportGeometry'
import { gateStandSpawn } from '../../game/groundOps'
import { generateFreeTasks, generateMissionBoard } from '../../game/missions'
import { resetAutopilot } from '../../state/autopilotStore'
import { getTelemetry } from '../../state/telemetry'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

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
    // Missions are flown by hand (no autoland): start just over the threshold, gear and flaps down at the approach speed, and let it settle
    // onto the runway.
    const ac = getAircraft('a320')
    const over = 250
    // First a frame well up on the approach, so the session knows the aircraft has flown (the arrival takes over only after that).
    session.physics.reset({ position: { x: end.threshold.x - d.x * 2000, y: end.airport.elevation + 120, z: end.threshold.z - d.z * 2000 }, headingDeg: end.headingDeg, pitchDeg: 0, airspeed: ac.speeds.approach, throttle: 0.4, flaps: ac.landingFlaps, onGround: false, gearUp: false })
    session.frame(FRAME, false)
    session.physics.reset({
      position: { x: end.threshold.x + d.x * over, y: end.airport.elevation + 4, z: end.threshold.z + d.z * over },
      headingDeg: end.headingDeg,
      pitchDeg: 0,
      airspeed: ac.speeds.approach,
      throttle: 0,
      flaps: ac.landingFlaps,
      onGround: false,
      gearUp: false,
    })
    session.keyboard.reset({ throttle: 0, flaps: ac.landingFlaps, trim: 0, gear: 1 })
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

describe('a free-flight gate-to-gate task begun on the ground', () => {
  beforeEach(() => resetAutopilot())

  it('starts where the aircraft stands, taxis in to the jet bridge first, and only then begins the departure with boarding', () => {
    const harbor = getAirport('harbor')
    const end = getRunwayEnd('harbor', 'xx')
    const here = { x: end.runway.rect.cx, z: end.runway.rect.cz, headingDeg: end.headingDeg }
    const tasks = generateFreeTasks('a320', 'harbor', 5, here)
    const job = tasks.find((j) => j.mission!.kind === 'gatePassenger')!
    expect(job.mission!.fromHere).toEqual(here)
    expect(job.mission!.free).toBe(true)
    const place = { airportId: job.fromId, runwayEnd: job.fromEnd }
    const session = new FlightSession({ mode: 'job', aircraft: 'a320', place, job, onFinish: () => {} })
    session.reset('job')
    for (let i = 0; i < 30; i++) session.frame(FRAME, false)
    let t = getTelemetry()
    // On the runway, engines running, taxiing in: the arrival panel, no turnaround yet.
    expect(t.onGround).toBe(true)
    expect(t.engineRunning).toBe(true)
    expect(Math.hypot(t.position.x - here.x, t.position.z - here.z)).toBeLessThan(60)
    expect(t.ground?.services ?? null).toBeNull()
    expect(['rollout', 'vacating', 'taxiIn', 'parking']).toContain(t.ground?.phase)
    // Parked at the stand with the engines off: the departure begins there, with the passengers still to board.
    const stand = gateStandSpawn(place, 'a320')
    session.physics.reset({ position: stand.position, headingDeg: stand.headingDeg, pitchDeg: 0, airspeed: 0, throttle: 0, flaps: 0, onGround: true, engineRunning: false })
    session.keyboard.keyDown('KeyK')
    session.keyboard.keyUp('KeyK')
    for (let i = 0; i < 1200; i++) session.frame(FRAME, false)
    t = getTelemetry()
    expect(harbor.id).toBe('harbor')
    expect(t.ground?.phase).toBe('coldDark')
    expect(t.ground?.services).not.toBeNull()
    expect(t.ground?.services?.loading.pax).toBe(0)
    session.dispose()
  })
})
