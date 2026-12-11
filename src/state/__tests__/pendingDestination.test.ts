// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { applyPendingDestination } from '../pendingDestination'
import { useGameStore } from '../gameStore'
import { useMultiplayerStore } from '../multiplayerStore'

beforeEach(() => {
  sessionStorage.clear()
  useGameStore.setState(useGameStore.getInitialState(), true)
  useMultiplayerStore.setState({ mode: 'free', solo: false })
})

describe('the page opened by a world switch', () => {
  it('starts on the dogfight menu (single player), once', () => {
    sessionStorage.setItem('flysim-goto', 'dogfight')
    applyPendingDestination()
    expect(useGameStore.getState().screen).toBe('multiplayer')
    expect(useMultiplayerStore.getState().mode).toBe('dogfight')
    expect(useMultiplayerStore.getState().solo).toBe(true)
    // Used up: a second call (or a reload) sends nowhere.
    useGameStore.setState({ screen: 'mainMenu' })
    applyPendingDestination()
    expect(useGameStore.getState().screen).toBe('mainMenu')
  })
  it('opens the multiplayer hub, the Fly hub or the mode list when asked, and the main menu otherwise', () => {
    sessionStorage.setItem('flysim-goto', 'multiplayerHub')
    applyPendingDestination()
    expect(useGameStore.getState().screen).toBe('multiplayerHub')
    sessionStorage.setItem('flysim-goto', 'flyHub')
    applyPendingDestination()
    expect(useGameStore.getState().screen).toBe('flyHub')
    sessionStorage.setItem('flysim-goto', 'mainMenu')
    useGameStore.setState({ screen: 'mainMenu' })
    applyPendingDestination()
    expect(useGameStore.getState().screen).toBe('mainMenu')
  })
})
