// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AIRPORTS } from '../../config/airports'
import { useGameStore } from '../../state/gameStore'
import { WorldMap } from '../WorldMap'

beforeEach(() => useGameStore.setState(useGameStore.getInitialState(), true))
afterEach(cleanup)

describe('map airport search', () => {
  it('finds an airport by name or code and selects it when the map is for choosing', () => {
    const target = AIRPORTS.find((a) => a.class === 'international' && a.id !== useGameStore.getState().airportId)!
    render(<WorldMap />)
    const box = screen.getByLabelText('Find an airport')
    fireEvent.change(box, { target: { value: target.code.toLowerCase() } })
    const option = screen.getByRole('option', { name: new RegExp(target.name) })
    fireEvent.click(option)
    expect(useGameStore.getState().airportId).toBe(target.id)
    expect((box as HTMLInputElement).value).toBe('')
  })

  it('says so when nothing matches', () => {
    render(<WorldMap />)
    fireEvent.change(screen.getByLabelText('Find an airport'), { target: { value: 'zzzz nowhere' } })
    expect(screen.getByText(/No airport matches/)).toBeTruthy()
  })
})
