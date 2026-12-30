// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { glocRule } from '../../state/glocRule'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { RoomOwner } from '../RoomOwner'

afterEach(() => {
  cleanup()
  useMultiplayerStore.setState({ status: 'idle', mode: 'free', solo: false, difficulty: 'normal', roomState: null, myId: null, roster: [] })
})

const inRoom = (owner: string) =>
  useMultiplayerStore.setState({ status: 'inSky', mode: 'dogfight', solo: false, myId: 'me', roomState: { owner, gloc: true }, roster: [{ id: 'me', name: 'Me', aircraftId: 'f22' }, { id: 'you', name: 'You', aircraftId: 'f22' }] })

describe('who decides G-LOC', () => {
  it('the room owner, for everyone', () => {
    inRoom('you')
    expect(glocRule()).toEqual({ on: true, by: 'room', canChange: false })
    render(<RoomOwner />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText(/Room owner: You/)).toBeTruthy()
  })

  it('the owner gets the switch and can hand the room on', () => {
    inRoom('me')
    expect(glocRule().canChange).toBe(true)
    render(<RoomOwner />)
    expect(screen.getByRole('button', { name: 'G-LOC for everyone: on' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Make You the owner' })).toBeTruthy()
  })

  it('Hard forces it on', () => {
    useMultiplayerStore.setState({ status: 'inSky', mode: 'dogfight', solo: true, difficulty: 'hard' })
    expect(glocRule()).toEqual({ on: true, by: 'hard', canChange: false })
  })
})
