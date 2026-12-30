import { describe, expect, it } from 'vitest'
import { CAPTURE_S, DOMINATION_MAPS, freshDomination, getDominationMap, inZone, POINTS_TO_WIN, SITE_RADIUS_M, sitesOf, stepDomination } from '../domination'

const only = (id: string, team: 'red' | 'blue') => ({ [id]: { red: team === 'red', blue: team === 'blue' } })
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}

describe('the Domination maps', () => {
  it('each has three huge airbases, the two outer ones close to a team base, and a spawn for each team', () => {
    expect(DOMINATION_MAPS.map((m) => m.id)).toEqual(['land', 'sea', 'city', 'desert', 'country', 'battlefield', 'snow', 'red', 'island'])
    for (const map of DOMINATION_MAPS) {
      const sites = sitesOf(map)
      expect(sites, map.id).toHaveLength(3)
      for (const s of sites) expect(s.radius).toBeGreaterThanOrEqual(3000)
      for (const team of ['red', 'blue'] as const) {
        const base = map.bases[team]
        const airport = map.airports.find((a) => a.id === base.airportId)
        // A land base is in the airport list; a carrier is not (the ships are in carrier.ts).
        if (map.id !== 'sea') expect(airport, `${map.id} ${team}`).toBeDefined()
        const at = airport?.center ?? { x: team === 'red' ? -16500 : 16500, z: 0 }
        // The island is far bigger than the others: its bases are a long flight from the airfields they fight for.
        if (map.id !== 'island') expect(Math.min(...sites.map((s) => Math.hypot(s.x - at.x, s.z - at.z)))).toBeLessThan(10_000)
      }
      // Every site lies well inside the play zone.
      for (const s of sites) expect(Math.hypot(s.x, s.z) + s.radius).toBeLessThan(map.playRadius)
    }
    const site = sitesOf(getDominationMap('land'))[0]
    expect(inZone(site, { x: site.x + SITE_RADIUS_M - 10, y: 3000, z: site.z })).toBe(true)
    expect(inZone(site, { x: site.x + SITE_RADIUS_M + 10, y: 3000, z: site.z })).toBe(false)
    expect(inZone(site, { x: site.x, y: site.ceiling + 10, z: site.z })).toBe(false)
  })
})

describe('domination rules', () => {
  const map = getDominationMap('land')

  it('only one airbase is live at a time, picked at random, and the next goes live once it is taken', () => {
    const orders = new Set<string>()
    for (let i = 1; i <= 12; i++) orders.add(freshDomination(map, seeded(i)).order.join())
    expect(orders.size).toBeGreaterThan(1)
    const s = freshDomination(map, seeded(5))
    expect(s.sites.filter((x) => x.active)).toHaveLength(1)
    const [first, second] = s.order
    // A team sitting on a waiting airbase gets nothing.
    for (let t = 0; t < 120; t++) stepDomination(s, only(second, 'red'), 1)
    expect(s.sites.find((x) => x.id === second)).toMatchObject({ owner: null, red: 0 })
    // Taking the live one locks it for good and lights the next.
    for (let t = 0; t < CAPTURE_S + 1; t++) stepDomination(s, only(first, 'red'), 1)
    expect(s.sites.find((x) => x.id === first)).toMatchObject({ owner: 'red', locked: true, active: false })
    expect(s.sites.find((x) => x.id === second)!.active).toBe(true)
    // The other team cannot take a locked one back.
    for (let t = 0; t < 200; t++) stepDomination(s, only(first, 'blue'), 1)
    expect(s.sites.find((x) => x.id === first)!.owner).toBe('red')
  })

  it('a team alone in the live zone fills it; the other team wears it down first; both inside changes nothing', () => {
    const s = freshDomination(map, seeded(3))
    const id = s.order[0]
    for (let t = 0; t < CAPTURE_S - 1; t++) stepDomination(s, only(id, 'red'), 1)
    expect(s.sites.find((x) => x.id === id)!.owner).toBeNull()
    // Both teams inside: nothing moves.
    const before = { ...s.sites.find((x) => x.id === id)! }
    stepDomination(s, { [id]: { red: true, blue: true } }, 10)
    expect(s.sites.find((x) => x.id === id)).toMatchObject({ red: before.red, blue: before.blue, contested: true })
    // Blue alone: red's meter drains to nothing first, then blue fills.
    for (let t = 0; t < CAPTURE_S; t++) stepDomination(s, only(id, 'blue'), 1)
    expect(s.sites.find((x) => x.id === id)!.red).toBe(0)
    expect(s.sites.find((x) => x.id === id)!.owner).toBeNull()
    for (let t = 0; t < CAPTURE_S + 1; t++) stepDomination(s, only(id, 'blue'), 1)
    expect(s.sites.find((x) => x.id === id)).toMatchObject({ owner: 'blue', locked: true })
  })

  it('held airbases score a point a second, and the match ends on the points or when all three are taken (the majority wins)', () => {
    const s = freshDomination(map, seeded(9))
    let won: string | null = null
    let seconds = 0
    // Red takes each live airbase in turn.
    while (!won && seconds < 2000) {
      const live = s.sites.find((x) => x.active)
      won = stepDomination(s, live ? only(live.id, 'red') : {}, 1)
      seconds++
    }
    expect(won).toBe('red')
    expect(s.points.blue).toBe(0)
    expect(s.points.red).toBeLessThan(POINTS_TO_WIN + 10)
    // Two to one: the team with two airbases wins when all are taken, before anyone reaches the points.
    const t = freshDomination(map, seeded(11))
    const winners: (string | null)[] = []
    for (const team of ['red', 'blue', 'red'] as const) {
      const live = t.sites.find((x) => x.active)!
      for (let i = 0; i < CAPTURE_S + 2; i++) winners.push(stepDomination(t, only(live.id, team), 1))
    }
    expect(winners.at(-1)).toBe('red')
  })
})
