// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CreditsScreen } from '../CreditsScreen'
import { pageFromPath } from '../../state/router'
import { useGameStore } from '../../state/gameStore'

afterEach(cleanup)

describe('the credits page', () => {
  it('has its own address, lists the licences, and goes back to the menu', () => {
    expect(pageFromPath('/credits')).toEqual({ screen: 'credits' })
    useGameStore.getState().goToCredits()
    render(<CreditsScreen />)
    expect(screen.getByRole('heading', { name: 'Credits' })).toBeTruthy()
    expect(screen.getAllByText(/CC BY 4\.0/).length).toBeGreaterThan(5)
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }))
    expect(useGameStore.getState().screen).toBe('mainMenu')
  })
})
