import { beforeEach, describe, expect, it } from 'vitest'
import { useCareerStore } from '../../career/careerStore'
import { emptyProgress } from '../../career/types'
import { creditDogfight, useMultiplayerStore } from '../multiplayerStore'

const stats = () => useCareerStore.getState().progress.stats

beforeEach(() => {
  useCareerStore.setState({ progress: emptyProgress(), user: null })
  useMultiplayerStore.getState().leaveSky() // clears the tally
})

describe('dogfight kills are paid as they happen', () => {
  it('pays only the new kills and deaths each time, so leaving mid-match loses nothing and nothing is paid twice', () => {
    creditDogfight(1, 0)
    expect(stats().dogfightKills).toBe(1)
    creditDogfight(1, 0)
    expect(stats().dogfightKills).toBe(1)
    creditDogfight(3, 1)
    expect(stats().dogfightKills).toBe(3)
    expect(stats().dogfightDeaths).toBe(1)
    const xp = useCareerStore.getState().progress.xp
    expect(xp).toBeGreaterThan(0)
  })
  it('the win bonus comes once, with the last kills, and a new match starts a new tally', () => {
    creditDogfight(9, 2)
    creditDogfight(10, 2, true)
    expect(stats().dogfightKills).toBe(10)
    expect(stats().dogfightWins).toBe(1)
    creditDogfight(1, 0)
    expect(stats().dogfightKills).toBe(11)
    expect(stats().dogfightWins).toBe(1)
  })
})
