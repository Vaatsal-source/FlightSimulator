// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAirport } from '../../config/airports'
import { DOGFIGHT_MAPS } from '../../game/dogfightMaps'
import { useGameStore } from '../../state/gameStore'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { MultiplayerLobby } from '../MultiplayerLobby'

const switchWorld = vi.fn()
vi.mock('../../state/worldSwitch', () => ({ switchWorld: (...a: unknown[]) => switchWorld(...a) }))

beforeEach(() => {
  switchWorld.mockReset()
  useGameStore.setState(useGameStore.getInitialState(), true)
  useMultiplayerStore.getState().setMode('dogfight', true)
})
afterEach(cleanup)

describe('dogfight maps', () => {
  it('the maps are worlds of their own: urban, countryside, naval and the island', () => {
    expect(DOGFIGHT_MAPS.map((m) => m.world)).toEqual(['urban', 'country', 'naval', 'main'])
    // The island's start exists here (this page runs the island world).
    expect(() => getAirport('central')).not.toThrow()
  })

  it('the lobby offers the maps, shows this world as the chosen one, and a different map loads its world', () => {
    render(<MultiplayerLobby />)
    const group = screen.getByRole('radiogroup', { name: 'Map' })
    for (const name of ['Urban', 'Countryside', 'Naval', 'Island']) expect(group.textContent).toContain(name)
    // Each map shows a picture.
    expect(group.querySelectorAll('img')).toHaveLength(4)
    // This page is the island world.
    expect(screen.getByRole('radio', { name: /^Map of Island/ }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: /^Map of Urban/ }))
    expect(switchWorld).toHaveBeenCalledWith('urban', 'dogfight')
    fireEvent.click(screen.getByRole('radio', { name: /^Map of Naval/ }))
    expect(switchWorld).toHaveBeenCalledWith('naval', 'dogfight')
    fireEvent.click(screen.getByRole('radio', { name: /^Map of Island/ }))
    expect(switchWorld).toHaveBeenCalledTimes(2)
  })
})
