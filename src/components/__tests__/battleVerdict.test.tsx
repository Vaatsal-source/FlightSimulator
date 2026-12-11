// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGameStore } from '../../state/gameStore'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { BattleVerdict, VERDICT_DELAY_MS, VERDICT_EXIT_S } from '../BattleVerdict'
import { CrashPanel } from '../MultiplayerHud'

const entries = (kills: number) => [
  { id: 'me', kills, deaths: 0, health: 100 },
  { id: 'ai', kills: 0, deaths: kills, health: 0 },
]
function endBattle(winner: 'me' | 'ai', target: number, kills: number) {
  act(() => useMultiplayerStore.setState({ solo: true, mode: 'dogfight', status: 'inSky', myId: 'me', battleXp: 210, combat: { target, winner, entries: entries(kills) } }))
}

beforeEach(() => {
  vi.useFakeTimers()
  useGameStore.setState(useGameStore.getInitialState(), true)
  useGameStore.setState({ screen: 'flight' })
  useMultiplayerStore.setState({ solo: false, mode: 'free', status: 'idle', combat: null, crashReason: null })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the battle verdict', () => {
  it('stays away while the battle goes on, then shows the verdict a moment after it ends', () => {
    render(<BattleVerdict />)
    act(() => useMultiplayerStore.setState({ solo: true, mode: 'dogfight', status: 'inSky', myId: 'me', combat: { target: 1, winner: null, entries: entries(0) } }))
    expect(screen.queryByRole('dialog')).toBeNull()
    endBattle('me', 1, 1)
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => void vi.advanceTimersByTime(VERDICT_DELAY_MS + 50))
    expect(screen.getByRole('dialog', { name: 'Battle result' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Victory' })).toBeTruthy()
    expect(screen.getByText('+210')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Exit' })).toBeTruthy()
  })

  it('says defeat when the bandit won a duel, and Battle over with the kills in a Multi-Fight', () => {
    const { unmount } = render(<BattleVerdict />)
    endBattle('ai', 1, 0)
    act(() => void vi.advanceTimersByTime(VERDICT_DELAY_MS + 50))
    expect(screen.getByRole('heading', { name: 'Defeat' })).toBeTruthy()
    unmount()
    cleanup()
    render(<BattleVerdict />)
    endBattle('ai', 0, 4)
    act(() => void vi.advanceTimersByTime(VERDICT_DELAY_MS + 50))
    expect(screen.getByRole('heading', { name: 'Battle over' })).toBeTruthy()
    expect(screen.getByText(/destroying 4 bandits/)).toBeTruthy()
  })

  it('counts down and takes the pilot to the dogfight menu by itself', () => {
    render(<BattleVerdict />)
    endBattle('me', 1, 1)
    act(() => void vi.advanceTimersByTime(VERDICT_DELAY_MS + 50))
    expect(screen.getByRole('timer').textContent).toContain(`${VERDICT_EXIT_S} s`)
    act(() => void vi.advanceTimersByTime(5000))
    expect(screen.getByRole('timer').textContent).toContain(`${VERDICT_EXIT_S - 5} s`)
    expect(useGameStore.getState().screen).toBe('flight')
    act(() => void vi.advanceTimersByTime((VERDICT_EXIT_S - 5) * 1000 + 100))
    expect(useGameStore.getState().screen).toBe('multiplayer')
    expect(useMultiplayerStore.getState().mode).toBe('dogfight')
    expect(useMultiplayerStore.getState().solo).toBe(true)
    expect(useMultiplayerStore.getState().status).toBe('idle')
  })

  it('the Exit button leaves at once', () => {
    render(<BattleVerdict />)
    endBattle('ai', 1, 0)
    act(() => void vi.advanceTimersByTime(VERDICT_DELAY_MS + 50))
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }))
    expect(useGameStore.getState().screen).toBe('multiplayer')
  })

  it('the countdown waits while the game is paused', () => {
    render(<BattleVerdict />)
    endBattle('me', 1, 1)
    act(() => void vi.advanceTimersByTime(VERDICT_DELAY_MS + 50))
    act(() => useGameStore.setState({ paused: true }))
    act(() => void vi.advanceTimersByTime(60000))
    expect(useGameStore.getState().screen).toBe('flight')
    expect(screen.getByRole('timer').textContent).toContain(`${VERDICT_EXIT_S} s`)
  })

  it('takes the place of the crash dialog when the battle is over, and does nothing in an online match', () => {
    render(<CrashPanel />)
    act(() => useMultiplayerStore.setState({ solo: true, crashReason: 'Your aircraft was destroyed by the AI.', combat: { target: 1, winner: 'ai', entries: entries(0) } }))
    expect(screen.queryByRole('dialog', { name: 'Crashed' })).toBeNull()
    cleanup()
    render(<BattleVerdict />)
    act(() => useMultiplayerStore.setState({ solo: false, mode: 'dogfight', status: 'inSky', combat: { target: 10, winner: 'me', entries: entries(10) } }))
    act(() => void vi.advanceTimersByTime(VERDICT_DELAY_MS + 50))
    expect(screen.queryByRole('dialog', { name: 'Battle result' })).toBeNull()
  })
})
