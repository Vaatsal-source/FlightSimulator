// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { allManoeuvres, CATALOGUE } from '../../game/manoeuvreCatalogue'
import { useGameStore } from '../../state/gameStore'
import { GameUI } from '../GameUI'

beforeEach(() => useGameStore.setState(useGameStore.getInitialState(), true))
afterEach(cleanup)

describe('manoeuvre catalogue data', () => {
  it('has ten sections, unique ids and no empty rows', () => {
    expect(CATALOGUE).toHaveLength(10)
    expect(new Set(CATALOGUE.map((s) => s.id)).size).toBe(10)
    for (const s of CATALOGUE) {
      expect(s.inGame.length).toBeGreaterThan(10)
      for (const g of s.groups) for (const row of g.rows) expect(row.name && row.text).toBeTruthy()
    }
    expect(allManoeuvres().length).toBeGreaterThan(180)
  })

  it('does not claim the game flies post-stall manoeuvres or formations', () => {
    expect(CATALOGUE.find((s) => s.id === 'postStall')!.inGame).toMatch(/Not modelled/)
    expect(CATALOGUE.find((s) => s.id === 'formation')!.inGame).toMatch(/Not modelled/)
  })
})

describe('manoeuvre catalogue page', () => {
  it('opens from the main menu separately from the operating manual, searches, and goes back', () => {
    render(<GameUI />)
    expect(screen.getByRole('button', { name: 'Operating Manual' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Manoeuvre Catalogue' }))
    expect(useGameStore.getState().screen).toBe('catalogue')
    expect(screen.getAllByText("Pugachev's Cobra").length).toBeGreaterThan(0)
    expect(screen.queryByText('Your first flight')).toBeNull()
    // The section shortcuts are buttons, and there is no references list.
    expect(screen.getByRole('button', { name: /Basic flight manoeuvres/ })).toBeTruthy()
    expect(screen.queryByText('References')).toBeNull()
    expect(screen.queryByText(/suggested roadmap/)).toBeNull()
    expect(screen.getByText('How to fly them: keyboard instructions')).toBeTruthy()
    expect(screen.getAllByText(/Loop \(inside loop\)/).length).toBeGreaterThan(0)
    fireEvent.change(screen.getByLabelText('Search the catalogue'), { target: { value: 'yo-yo' } })
    const hits = screen.getAllByRole('rowheader').map((e) => e.textContent)
    expect(hits.length).toBeGreaterThan(0)
    for (const h of hits) expect(h).toMatch(/Yo-Yo/i)
    expect(screen.queryByText("Pugachev's Cobra")).toBeNull()
    fireEvent.change(screen.getByLabelText('Search the catalogue'), { target: { value: 'zzzz' } })
    expect(screen.getByText(/Nothing matches/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(useGameStore.getState().screen).toBe('mainMenu')
  })
})
