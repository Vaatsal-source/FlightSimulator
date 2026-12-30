import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const switchWorld = vi.fn()
vi.mock('../worldSwitch', () => ({ switchWorld: (...a: unknown[]) => switchWorld(...a) }))

async function load(arena: boolean) {
  vi.resetModules()
  vi.doMock('../../config/worldId', () => ({ IS_ARENA_WORLD: arena, HAS_BASES: false, WORLD_ID: arena ? 'naval' : 'main' }))
  const { watchArenaExit } = await import('../arenaExit')
  const { useGameStore } = await import('../gameStore')
  return { watchArenaExit, useGameStore }
}

beforeEach(() => switchWorld.mockReset())
afterEach(() => vi.doUnmock('../../config/worldId'))

describe('leaving a dogfight arena', () => {
  it('goes back to the main world (and its plain address) when the pilot leaves for the hub or the menu', async () => {
    const { watchArenaExit, useGameStore } = await load(true)
    useGameStore.setState({ screen: 'multiplayer' })
    const stop = watchArenaExit()
    // The arena's own screens keep the arena.
    useGameStore.setState({ screen: 'flight' })
    useGameStore.setState({ screen: 'results' })
    useGameStore.setState({ screen: 'multiplayer' })
    expect(switchWorld).not.toHaveBeenCalled()
    useGameStore.setState({ screen: 'multiplayerHub' })
    expect(switchWorld).toHaveBeenLastCalledWith('main', 'multiplayerHub')
    useGameStore.setState({ screen: 'mainMenu' })
    expect(switchWorld).toHaveBeenLastCalledWith('main', 'mainMenu')
    useGameStore.setState({ screen: 'career' })
    expect(switchWorld).toHaveBeenLastCalledWith('main', 'mainMenu')
    stop()
  })

  it('does nothing in the main world', async () => {
    const { watchArenaExit, useGameStore } = await load(false)
    useGameStore.setState({ screen: 'multiplayer' })
    const stop = watchArenaExit()
    useGameStore.setState({ screen: 'multiplayerHub' })
    expect(switchWorld).not.toHaveBeenCalled()
    stop()
  })
})
