import { describe, expect, it } from 'vitest'
import type { AircraftState } from '../../simulation/types'
import { createChallenge } from '../challenges'

const state = { position: { x: 0, y: 0, z: 0 }, onGround: true, crashed: false, gForce: 1, airspeed: 0, groundSpeed: 0, heightAboveGround: 0, stalled: false, engine: { running: true } } as unknown as AircraftState
const finish = (mode: 'gate' | 'arrival') => {
  const c = createChallenge(mode)
  c.setGate?.({ phase: 'lineUp', deplaned: false, checklistDone: true })
  c.update(state, 1)
  return c.result
}

describe('the end of a gate flight', () => {
  it('a departure goes on after lining up, an arrival ends with its checklist', () => {
    expect(finish('gate')).toBeNull()
    expect(finish('arrival')?.outcome).toBe('success')
  })
})
