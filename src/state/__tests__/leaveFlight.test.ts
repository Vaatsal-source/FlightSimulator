import { beforeEach, describe, expect, it } from 'vitest'
import { renoRace } from '../../game/races'
import { useGameStore } from '../gameStore'

describe('Back from the pause menu', () => {
  beforeEach(() => useGameStore.getState().goToMainMenu())

  it('returns to the mode list when the flight was started from it', () => {
    const s = useGameStore.getState()
    s.goToModeSelect()
    useGameStore.getState().startFlight('freeFlight')
    expect(useGameStore.getState().screen).toBe('flight')
    useGameStore.getState().leaveFlight()
    expect(useGameStore.getState().screen).toBe('modeSelect')
  })

  it('returns to Career when a race was started there, not to a screen that does not exist', () => {
    useGameStore.getState().goToCareer()
    useGameStore.getState().startJob(renoRace('f18', 'central'))
    useGameStore.getState().leaveFlight()
    expect(useGameStore.getState().screen).toBe('career')
  })

  it('returns to the multiplayer lobby and to Flight School the same way', () => {
    useGameStore.getState().goToMultiplayer()
    useGameStore.getState().startFlight('freeFlight')
    useGameStore.getState().leaveFlight()
    expect(useGameStore.getState().screen).toBe('multiplayer')
    useGameStore.getState().goToFlightSchool()
    useGameStore.getState().startFlight('freeFlight')
    useGameStore.getState().leaveFlight()
    expect(useGameStore.getState().screen).toBe('flightSchool')
  })

  it('Career still leads back to where it was first opened from', () => {
    useGameStore.getState().goToMainMenu()
    useGameStore.getState().goToCareer()
    useGameStore.getState().startJob(renoRace('f18', 'central'))
    useGameStore.getState().leaveFlight()
    useGameStore.getState().leaveCareer()
    expect(useGameStore.getState().screen).toBe('mainMenu')
  })
})
