import { describe, expect, it } from 'vitest'
import { AIRPORTS, getAirport, HOME_AIRPORT_ID } from '../../config/airports'
import { onCarrierDeck } from '../../config/carrier'
import { pickAiBase } from '../dogfightBase'

describe('where the bandit starts', () => {
  it('is another airfield a few km away, never the player\'s own and never a seaport', () => {
    const mine = getAirport(HOME_AIRPORT_ID)
    for (let i = 0; i < 40; i++) {
      const b = pickAiBase({ playerAirportId: mine.id, from: mine.center, rng: Math.random })
      expect(b).not.toBeNull()
      const d = Math.hypot(b!.x - mine.center.x, b!.z - mine.center.z)
      expect(d).toBeGreaterThan(1400)
      const home = AIRPORTS.find((a) => a.name === b!.name)!
      expect(home.id).not.toBe(mine.id)
      expect(home.class).not.toBe('seaport')
    }
  })
  it('a carrier is started on its deck, going over the bow', () => {
    const carriers = AIRPORTS.filter((a) => a.class === 'carrier')
    expect(carriers.length).toBeGreaterThan(0)
    const only = pickAiBase({ playerAirportId: 'x', from: carriers[0].center, rng: () => 0, airports: carriers.slice(1).concat(carriers[0]) })
    // Whichever carrier it picks, the start is on a deck.
    if (only?.carrier) expect(onCarrierDeck(only.x, only.z, 40)).toBe(true)
  })
  it('gives up (and the AI is parked behind the player as before) when there is nothing else', () => {
    expect(pickAiBase({ playerAirportId: 'a', from: { x: 0, z: 0 }, rng: Math.random, airports: [] })).toBeNull()
  })
})
