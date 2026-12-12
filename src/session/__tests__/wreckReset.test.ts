import { describe, expect, it } from 'vitest'
import { fxBus } from '../../state/fxBus'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

describe('a crash does not leak into the next flight', () => {
  it('breaks up on airborne destruction and restores normal crashes after restart', () => {
    const s = new FlightSession({ mode: 'rings', aircraft: 'f22', onFinish: () => {} })
    s.reset('rings')
    s.frame(FRAME, false)
    s.applyCrash('Shot down', true)
    s.frame(FRAME, false)
    expect(fxBus.crash).toMatchObject({ breakup: true, kind: 'impact' })
    const id = fxBus.crash.id
    s.frame(FRAME, false)
    expect(fxBus.crash.id).toBe(id)
    s.reset('rings')
    s.frame(FRAME, false)
    expect(s.renderState.crashed).toBe(false)
    s.applyCrash('Collision', false)
    s.frame(FRAME, false)
    expect(fxBus.crash.breakup).toBe(false)
    s.dispose()
  })

  it('a restart after a crash gives a clean, uncrashed aircraft at the spawn point', () => {
    const s = new FlightSession({ mode: 'takeoff', aircraft: 'f22', onFinish: () => {} })
    s.reset('takeoff')
    const spawn = { ...s.physics.state.position }
    s.physics.forceCrash('Terrain collision')
    const before = fxBus.crash.id
    for (let i = 0; i < 120; i++) s.frame(FRAME, false)
    expect(s.renderState.crashed).toBe(true)
    expect(fxBus.crash.id).toBe(before + 1)

    s.reset('takeoff')
    for (let i = 0; i < 120; i++) s.frame(FRAME, false)
    expect(s.renderState.crashed).toBe(false)
    expect(s.physics.state.crashed).toBe(false)
    // Still where it started (the wreck's pose is not applied), and no new crash was announced.
    expect(Math.hypot(s.renderState.position.x - spawn.x, s.renderState.position.z - spawn.z)).toBeLessThan(5)
    expect(fxBus.crash.id).toBe(before + 1)
  })

  it('keeps the airborne velocity through multiple fixed steps and freezes the wreck on pause', () => {
    const s = new FlightSession({ mode: 'rings', aircraft: 'a320', onFinish: () => {} })
    s.reset('rings')
    s.frame(FRAME, false)
    const { x, z } = s.physics.state.velocity
    s.physics.forceCrash('Collision')
    s.frame(0.08, false)
    expect(fxBus.crash.kind).toBe('impact')
    expect(fxBus.crash.speed).toBeGreaterThan(30)
    expect(s.renderState.velocity.x).toBeCloseTo(x, 0)
    expect(s.renderState.velocity.z).toBeCloseTo(z, 0)
    const position = { ...s.renderState.position }
    s.frame(0.1, true)
    expect(s.renderState.position).toEqual(position)
    s.dispose()
  })

  it('a normal take-off roll at the home airfield does not crash', () => {
    const s = new FlightSession({ mode: 'takeoff', aircraft: 'f22', onFinish: () => {} })
    s.reset('takeoff')
    s.keyboard.keyDown('KeyR')
    for (let i = 0; i < 60 * 12; i++) s.frame(FRAME, false)
    expect(s.physics.state.crashed).toBe(false)
  })
})
