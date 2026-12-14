// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { BINDING_ACTIONS, isBound, keyName, keysFor, usedBy, useBindingsStore } from '../bindings'
import { KeyboardControls } from '../keyboard'
import { handleHotkey } from '../hotkeys'
import { useGameStore } from '../../state/gameStore'

afterEach(() => useBindingsStore.getState().reset())

describe('key bindings', () => {
  it('start as the keys the game has always used', () => {
    expect(keysFor('gear')).toEqual(['KeyG'])
    expect(keysFor('throttleUp')).toEqual(['KeyR', 'PageUp', 'Equal', 'NumpadAdd'])
    expect(new Set(BINDING_ACTIONS.map((a) => a.id)).size).toBe(BINDING_ACTIONS.length)
    expect(KeyboardControls.isFlightKey('KeyG')).toBe(true)
    expect(KeyboardControls.isFlightKey('KeyJ')).toBe(false)
  })

  it('a changed flight key works at once, and the old key stops working', () => {
    const kb = new KeyboardControls()
    kb.reset({ throttle: 0, flaps: 0, trim: 0, gear: 1 })
    useBindingsStore.getState().set('gear', ['KeyJ'])
    expect(KeyboardControls.isFlightKey('KeyJ')).toBe(true)
    expect(KeyboardControls.isFlightKey('KeyG')).toBe(false)
    kb.keyDown('KeyG')
    expect(kb.update(0.01).gear).toBe(1)
    kb.keyDown('KeyJ')
    expect(kb.update(0.01).gear).toBe(0)
  })

  it('a changed global hotkey answers to its new key only, and a default comes back with reset', () => {
    useGameStore.setState({ screen: 'flight', overlay: 'none', cameraMode: 'chase' })
    useBindingsStore.getState().set('cameraCockpit', ['KeyJ'])
    expect(handleHotkey('Digit2')).toBe(false)
    expect(handleHotkey('KeyJ')).toBe(true)
    expect(useGameStore.getState().cameraMode).toBe('cockpit')
    useBindingsStore.getState().reset('cameraCockpit')
    expect(isBound('cameraCockpit', 'Digit2')).toBe(true)
  })

  it('refuses the keys the game keeps, warns about a shared key, and putting the defaults back leaves no choice stored', () => {
    useBindingsStore.getState().set('gear', ['Escape'])
    expect(keysFor('gear')).toEqual(['KeyG'])
    expect(usedBy('KeyW', 'gear').map((a) => a.id)).toEqual(['pitchDown'])
    useBindingsStore.getState().set('gear', ['KeyJ'])
    useBindingsStore.getState().set('gear', ['KeyG'])
    expect(useBindingsStore.getState().overrides).toEqual({})
    expect(keyName('KeyW')).toBe('W')
    expect(keyName('Digit8')).toBe('8')
    expect(keyName('ShiftLeft')).toBe('Left Shift')
  })
})
