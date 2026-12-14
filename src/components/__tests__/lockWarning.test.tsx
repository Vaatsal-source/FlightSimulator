// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as sounds from '../../audio/combatSounds'
import { act, cleanup, render, screen } from '@testing-library/react'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { emitCombat } from '../../state/combatFx'
import { LockReticle, LockWarning } from '../LockWarning'

const base = { missiles: [], flares: [], lock: 0, tracked: 0, inbound: false, missiles_left: 4, flares_left: 12, missileWait: 0, flareWait: 0, score: 0 }
const setView = (v: Partial<typeof base>) => act(() => useMultiplayerStore.setState({ soloView: { ...base, ...v } as never }))

afterEach(() => {
  cleanup()
  useMultiplayerStore.setState({ soloView: null })
})

describe('the enemy lock warning', () => {
  it('says nothing until the enemy radar is properly locking, then escalates to lock and missile inbound', () => {
    setView({ tracked: 0.1 })
    const { container } = render(<LockWarning />)
    expect(container.textContent).toBe('')
    setView({ tracked: 0.6 })
    expect(screen.getByRole('status').textContent).toMatch(/ENEMY RADAR LOCKING.*60%/)
    setView({ tracked: 1 })
    expect(screen.getByRole('alert').textContent).toMatch(/ENEMY LOCK/)
    setView({ tracked: 1, inbound: true })
    expect(screen.getByRole('alert').textContent).toMatch(/MISSILE INBOUND/)
  })
})

describe('your lock-on reticle', () => {
  it('appears while the lock builds and says when a missile will track', () => {
    setView({ lock: 0 })
    const { container } = render(<LockReticle />)
    expect(container.textContent).toBe('')
    setView({ lock: 0.5 })
    expect(screen.getByRole('status').textContent).toMatch(/LOCKING 50%/)
    setView({ lock: 1 })
    expect(screen.getByRole('status').textContent).toMatch(/LOCK: press U/)
    expect(screen.getByRole('button', { name: 'Launch missile' })).toBeTruthy()
    setView({ lock: 1, missileWait: 1.5 })
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('status').textContent).toMatch(/Cooldown/)
    setView({ lock: 1, missiles_left: 0 })
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByRole('status').textContent).toMatch(/No missiles/)
    act(() => emitCombat({ kind: 'launchMine' }))
    setView({ lock: 0 })
    expect(screen.getByRole('status').textContent).toBe('Launched')
  })
})

describe('the warning colours and the missile alarm', () => {
  it('a lock is orange; a missile on the trail is the bigger red warning, and it beeps four times a second until it is gone', () => {
    vi.useFakeTimers()
    const play = vi.spyOn(sounds, 'playCombatSound').mockImplementation(() => {})
    setView({ tracked: 1 })
    const { rerender } = render(<LockWarning />)
    expect(screen.getByRole('alert').className).toMatch(/\blocked\b/)
    expect(screen.getByRole('alert').className).not.toMatch(/inbound/)
    expect(play).not.toHaveBeenCalled()
    setView({ tracked: 1, inbound: true })
    rerender(<LockWarning />)
    expect(screen.getByRole('alert').className).toMatch(/\binbound\b/)
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    const beeps = play.mock.calls.filter((c) => c[0] === 'warning').length
    expect(beeps).toBeGreaterThanOrEqual(8)
    // The missile hit or lost the trail: the beeping stops.
    setView({ tracked: 0, inbound: false })
    rerender(<LockWarning />)
    play.mockClear()
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(play).not.toHaveBeenCalled()
    vi.useRealTimers()
    play.mockRestore()
  })
})
