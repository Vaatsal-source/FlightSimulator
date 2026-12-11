import { beforeEach, describe, expect, it } from 'vitest'
import { generateMissionBoard, militaryBases } from '../../game/missions'
import { resetAutopilot, useAutopilotStore } from '../../state/autopilotStore'
import { useStrikeStore } from '../../state/strikeStore'
import { getTelemetry } from '../../state/telemetry'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

describe('strike run', () => {
  beforeEach(() => resetAutopilot())

  it('U releases a munition; a hit on the range target moves the mission on to the recovery', () => {
    const base = militaryBases('f22').find((a) => a.class === 'military')!
    const job = generateMissionBoard('f22', base.id, 2).find((j) => j.mission!.kind === 'strikeRun')!
    const stage = job.mission!.stages[0]
    expect(stage.type).toBe('strike')
    if (stage.type !== 'strike') return
    const place = { airportId: job.fromId, runwayEnd: job.fromEnd }
    const session = new FlightSession({ mode: 'job', aircraft: 'f22', place, job, onFinish: () => {} })
    session.reset('job', place)
    expect(useStrikeStore.getState().range?.munitions).toBe(4)
    // Level at 150 m heading north. A released munition carries forward for the time it takes to fall, so work out where one let go
    // now would land (from the aircraft's real velocity and nose after a frame) and start that far short of the target.
    const ground = session.terrain.heightAt(stage.x, stage.z)
    const start = (dz: number) => {
      session.physics.reset({ position: { x: stage.x, y: ground + 150, z: stage.z + dz }, headingDeg: 0, pitchDeg: 0, airspeed: 120, throttle: 0.8, flaps: 0, onGround: false, gearUp: true })
      session.frame(FRAME, false)
    }
    start(0)
    const st = session.physics.state
    const q = st.orientation
    const nose = { x: -2 * (q.x * q.z + q.w * q.y), y: -2 * (q.y * q.z - q.w * q.x), z: -(1 - 2 * (q.x * q.x + q.y * q.y)) }
    const vy = st.velocity.y + nose.y * 90
    const vz = st.velocity.z + nose.z * 90
    const h = st.position.y - 2 - ground
    const t = (vy + Math.sqrt(vy * vy + 2 * 9.81 * h)) / 9.81
    start(-vz * t)
    useStrikeStore.getState().requestRelease()
    for (let t = 0; t < 8 && !useStrikeStore.getState().range?.destroyed; t += FRAME) session.frame(FRAME, false)
    expect(useStrikeStore.getState().range?.munitions).toBe(3)
    expect(useStrikeStore.getState().range?.destroyed).toBe(true)
    session.frame(FRAME, false)
    expect(useAutopilotStore.getState().message).toMatch(/Target destroyed/)
    expect(getTelemetry().challenge?.objective).toMatch(/Recover at/)
  })

  it('a strike run planned before the range existed (its target a fly-over point) still gets the range and the key', () => {
    const base = militaryBases('f22').find((a) => a.class === 'military')!
    const job = generateMissionBoard('f22', base.id, 2).find((j) => j.mission!.kind === 'strikeRun')!
    const old = job.mission!.stages[0]
    if (old.type !== 'strike') throw new Error('expected a strike stage')
    const legacy = { ...job, mission: { ...job.mission!, stages: [{ type: 'reach' as const, x: old.x, z: old.z, radius: 700, maxAgl: 400, dwell: 1, label: 'old' }, ...job.mission!.stages.slice(1)] } }
    const place = { airportId: job.fromId, runwayEnd: job.fromEnd }
    const session = new FlightSession({ mode: 'job', aircraft: 'f22', place, job: legacy, onFinish: () => {} })
    session.reset('job', place)
    expect(useStrikeStore.getState().range?.target).toEqual({ x: old.x, z: old.z })
  })
})
