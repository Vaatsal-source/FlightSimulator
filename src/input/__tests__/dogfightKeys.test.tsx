// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onCombat, type CombatEvent } from '../../state/combatFx'
import { useGameStore } from '../../state/gameStore'
import { sendLocalPose, useMultiplayerStore } from '../../state/multiplayerStore'
import { useHotkeys } from '../hotkeys'

function Keys() {
  useHotkeys()
  return null
}

const pose = (onGround: boolean) => ({ position: { x: 0, y: onGround ? 5 : 3000, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: 0, y: 0, z: onGround ? 0 : -250 }, onGround, crashed: false })
const press = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }))
const release = (code: string) => window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }))

beforeEach(() => {
  vi.useFakeTimers()
  useGameStore.setState(useGameStore.getInitialState(), true)
  useMultiplayerStore.getState().leaveSky()
  useMultiplayerStore.getState().setMode('dogfight', true)
})
afterEach(() => {
  cleanup()
  useMultiplayerStore.getState().leaveSky()
  vi.useRealTimers()
})

describe('the dogfight keys, pressed for real', () => {
  for (const onGround of [false, true]) {
    it(`Left Shift fires the guns, U a missile and O flares (${onGround ? 'on the runway' : 'in the air'})`, () => {
      const seen: CombatEvent[] = []
      const off = onCombat((e) => seen.push(e))
      render(<Keys />)
      useMultiplayerStore.getState().startSoloDogfight('f22')
      expect(useGameStore.getState().screen).toBe('flight')
      act(() => {
        sendLocalPose(pose(onGround))
        vi.advanceTimersByTime(200)
      })
      act(() => {
        const before = seen.length
        press('KeyJ')
        release('KeyJ')
        expect(seen).toHaveLength(before)
        expect(seen.some((e) => e.kind === 'gunFire')).toBe(false)
        press('ShiftLeft')
        vi.advanceTimersByTime(400)
        release('ShiftLeft')
      })
      expect(seen.filter((e) => e.kind === 'gunFire').length).toBeGreaterThan(0)
      act(() => press('KeyU'))
      expect(seen.some((e) => e.kind === 'launchMine')).toBe(true)
      act(() => press('KeyO'))
      expect(seen.some((e) => e.kind === 'flareMine')).toBe(true)
      off()
    })
  }
})
