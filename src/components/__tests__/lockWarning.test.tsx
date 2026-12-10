// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { useMultiplayerStore } from '../../state/multiplayerStore'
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
  })
})
