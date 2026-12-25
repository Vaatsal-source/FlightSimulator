// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useGameStore } from '../../state/gameStore'
import { MainMenu } from '../MainMenu'
import { switchWorld } from '../../state/worldSwitch'

vi.mock('../../state/worldSwitch', () => ({ switchWorld: vi.fn() }))

afterEach(cleanup)

describe('the landing page', () => {
  it('has a hero with the title, and a band for each part of the game', () => {
    const ui = render(<MainMenu />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Skybound')
    fireEvent.click(screen.getByRole('button', { name: 'Fly' }))
    // The Fly button leads straight to the choice of the airport (switching to the Delhi map first from the other world).
    expect(switchWorld).toHaveBeenCalledWith('delhi', 'commercialAirport')
    for (const id of ['fly', 'career', 'multiplayer', 'learn', 'setup']) expect(ui.container.querySelector(`#${id}`)).not.toBeNull()
  })

  it('opens the pages from its buttons, and has no 3D scene behind it', () => {
    const goToManual = vi.fn()
    useGameStore.setState({ goToManual })
    const ui = render(<MainMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Operating Manual' }))
    expect(goToManual).toHaveBeenCalled()
    expect(ui.container.querySelector('canvas')).toBeNull()
  })
})
