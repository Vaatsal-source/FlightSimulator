// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useGameStore } from '../../state/gameStore'
import { GameUI } from '../GameUI'

beforeEach(() => {
  useGameStore.setState(useGameStore.getInitialState(), true)
})
afterEach(cleanup)

describe('Operating manual', () => {
  it('opens as a page from the main menu, without the fighter manoeuvres, and Back returns', () => {
    render(<GameUI />)
    fireEvent.click(screen.getByRole('button', { name: 'Operating Manual' }))
    expect(useGameStore.getState().screen).toBe('manual')
    expect(screen.getByText('Your first flight')).toBeTruthy()
    expect(screen.queryByText('Fighter manoeuvres')).toBeNull()
    expect(screen.queryByText('Split-S')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(useGameStore.getState().screen).toBe('mainMenu')
  })

  it('opens from the pause menu during a flight', () => {
    useGameStore.getState().startFlight('freeFlight')
    useGameStore.getState().pause()
    render(<GameUI />)
    fireEvent.click(screen.getByRole('button', { name: 'Operating Manual' }))
    expect(useGameStore.getState().overlay).toBe('howItWorks')
    expect(useGameStore.getState().paused).toBe(true)
  })
})

describe('HUD', () => {
  it('has no key-command list in the corner (the keys are on the Controls screen)', () => {
    useGameStore.getState().startFlight('freeFlight')
    render(<GameUI />)
    expect(screen.queryByLabelText('Key commands')).toBeNull()
  })
})

describe('sound volume setting', () => {
  it('updates the stored volume from the settings slider', () => {
    render(<GameUI />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.change(screen.getByLabelText(/Sound volume/), { target: { value: '0' } })
    expect(useGameStore.getState().settings.masterVolume).toBe(0)
    expect(screen.getByText('Sound volume: muted')).toBeTruthy()
  })
})
