import { describe, expect, it } from 'vitest'
import { fxBus } from '../../state/fxBus'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

describe('a crash does not leak into the next flight', () => {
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

  it('a normal take-off roll at the home airfield does not crash', () => {
    const s = new FlightSession({ mode: 'takeoff', aircraft: 'f22', onFinish: () => {} })
    s.reset('takeoff')
    s.keyboard.keyDown('KeyR')
    for (let i = 0; i < 60 * 12; i++) s.frame(FRAME, false)
    expect(s.physics.state.crashed).toBe(false)
  })
})
