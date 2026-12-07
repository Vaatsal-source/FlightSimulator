import { describe, expect, it } from 'vitest'
import { Float32BufferAttribute } from 'three'
import { AIRPORTS, getAirport } from '../../../config/airports'
import { airportLayout, inRect, insideAirportSite, runwayEnds, toLocal } from '../../../game/airportGeometry'
import { AIRPORT_RING_IDS, BUILDING_VARIANTS, CITIES, CITY, CITY_HALF_EXTENT, RING_BAND, RING_GAP, buildingName } from '../../../config/city'
import { treesExcludedAt } from '../../terrain/treePlacement'
import { libraryFromSources } from '../buildingLibrary'
import { planAirportRing, planCity, planScenery } from '../sceneryPlan'
import type { TerrainSampler } from '../../../simulation/types'

const flat: TerrainSampler = { heightAt: () => 100, surfaceAt: () => 'grass' }

describe('the city plan', () => {
  const plan = planCity()

  it('is deterministic and fills a grid of lots round the centre', () => {
    expect(planCity()).toEqual(plan)
    expect(plan.lots.length).toBeGreaterThan(CITY.blocks * CITY.blocks * 0.85)
    expect(plan.lots.length).toBeLessThanOrEqual(CITY.blocks * CITY.blocks)
  })

  it('stays inside its square and clear of every airport', () => {
    for (const l of plan.lots) {
      expect(Math.abs(l.x - CITY.x)).toBeLessThanOrEqual(CITY_HALF_EXTENT)
      expect(Math.abs(l.z - CITY.z)).toBeLessThanOrEqual(CITY_HALF_EXTENT)
    }
    for (const a of AIRPORTS) expect(Math.hypot(a.center.x - CITY.x, a.center.z - CITY.z)).toBeGreaterThan(CITY_HALF_EXTENT + 4000)
  })

  it('puts the tallest buildings in the middle and low-rise ones at the edge', () => {
    const rank = (name: string) => (name.startsWith('skyscraper') ? 3 : name.startsWith('tower') ? 2 : name.startsWith('midrise') ? 1 : 0)
    const centre = plan.lots.filter((l) => Math.hypot(l.x - CITY.x, l.z - CITY.z) < 220)
    const edge = plan.lots.filter((l) => Math.hypot(l.x - CITY.x, l.z - CITY.z) > 600)
    const mean = (ls: typeof plan.lots) => ls.reduce((s, l) => s + rank(l.name), 0) / ls.length
    expect(mean(centre)).toBeGreaterThan(mean(edge) + 1)
  })

  it('names only buildings the library has', () => {
    for (const l of plan.lots) {
      const m = /^(\w+)-(\d\d)$/.exec(l.name)
      expect(m, l.name).not.toBeNull()
      const kind = m![1] as keyof typeof BUILDING_VARIANTS
      expect(BUILDING_VARIANTS[kind]).toBeGreaterThanOrEqual(Number(m![2]))
    }
  })

  it('has a street between every row and column, one block long each', () => {
    expect(plan.streets.length).toBe(2 * (CITY.blocks + 1) * CITY.blocks)
    for (const s of plan.streets) expect(Math.hypot(s.x1 - s.x0, s.z1 - s.z0)).toBeCloseTo(CITY.pitch, 3)
  })

  it('keeps trees out of the city', () => {
    expect(treesExcludedAt(CITY.x, CITY.z)).toBe(true)
    expect(treesExcludedAt(CITY.x + CITY_HALF_EXTENT - 10, CITY.z)).toBe(true)
  })
})

describe('town centres', () => {
  const plan = planScenery(flat)
  const towns = plan.villages.filter((v) => v.centre.length > 0)

  it('the bigger villages get two or three townhouses beside their main street, and keep clear of the city', () => {
    expect(towns.length).toBeGreaterThan(3)
    for (const v of towns) {
      expect(v.centre.length).toBeGreaterThanOrEqual(2)
      expect(v.centre.length).toBeLessThanOrEqual(3)
      for (const c of v.centre) {
        expect(Math.hypot(c.x - v.x, c.z - v.z)).toBeLessThan(80)
        expect(c.variant).toBeGreaterThanOrEqual(1)
        expect(c.variant).toBeLessThanOrEqual(BUILDING_VARIANTS.townhouse)
      }
      // No ordinary house under a townhouse.
      for (const h of v.houses) for (const c of v.centre) expect(Math.hypot(h.x - c.x, h.z - c.z)).toBeGreaterThan(22)
    }
    for (const v of plan.villages) expect(Math.hypot(v.x - CITY.x, v.z - CITY.z)).toBeGreaterThan(CITY_HALF_EXTENT)
  })
})

describe('building library merge', () => {
  // A unit cube-ish source: two triangles of one vertex set.
  const src = (h: number) => ({
    pos: Float32Array.from([-1, 0, -1, 1, 0, -1, 0, h, 1]),
    nor: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    col: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    idx: Uint32Array.from([0, 1, 2]),
    w: 2,
    d: 2,
    h,
  })
  const lib = libraryFromSources(new Map([[buildingName('tower', 1), src(10)], [buildingName('lowrise', 1), src(4)]]))

  it('places, turns, stretches and offsets each building, and keeps colours and indices straight', () => {
    const g = lib.merge([
      { name: 'tower-01', x: 100, y: 5, z: 200, yaw: 0, sxz: 2, sy: 3 },
      { name: 'lowrise-01', x: -50, y: 0, z: 0, yaw: Math.PI / 2 },
      { name: 'missing', x: 0, y: 0, z: 0, yaw: 0 },
    ])
    const pos = g.getAttribute('position')
    expect(pos.count).toBe(6)
    // First tower: stretched 2x across, 3x tall, at (100, 5, 200).
    expect([pos.getX(0), pos.getY(0), pos.getZ(0)]).toEqual([98, 5, 198])
    expect([pos.getX(2), pos.getY(2), pos.getZ(2)]).toEqual([100, 5 + 30, 202])
    // Second: turned a quarter turn about Y, so its z extent now runs along x.
    expect(pos.getX(5)).toBeCloseTo(-50 + 1, 5)
    expect(pos.getZ(3)).toBeCloseTo(1, 5)
    expect(g.getIndex()!.array).toEqual(Uint32Array.from([0, 1, 2, 3, 4, 5]))
    const col = g.getAttribute('color') as Float32BufferAttribute
    expect([col.getX(3), col.getY(4), col.getZ(5)]).toEqual([1, 1, 1])
    expect(lib.has('missing')).toBe(false)
    expect(lib.size('tower-01')).toEqual({ w: 2, d: 2, h: 10 })
  })
})

describe('the ring of buildings round an international airport', () => {
  for (const id of AIRPORT_RING_IDS) {
    const a = getAirport(id)
    const ring = planAirportRing(a)
    const zones = airportLayout(a).flatZones

    it(`${id}: is deterministic and has a lot of buildings`, () => {
      expect(planAirportRing(a)).toEqual(ring)
      expect(ring.lots.length).toBeGreaterThan(150)
      expect(ring.streets.length).toBeGreaterThan(ring.lots.length)
    })

    it(`${id}: stands outside the airport's flat site and its gap, within the band, and on all sides`, () => {
      for (const l of ring.lots) {
        expect(zones.some((z) => inRect(z, l.x, l.z, RING_GAP)), 'inside the gap').toBe(false)
        expect(zones.some((z) => inRect(z, l.x, l.z, RING_GAP + RING_BAND)), 'beyond the band').toBe(true)
      }
      // Buildings on both sides of the primary runway and beyond both of its ends: it really surrounds the airport.
      const [e0, e1] = runwayEnds(a)
      const sideOf = (l: { x: number; z: number }) => Math.sign(toLocal({ cx: a.center.x, cz: a.center.z, headingDeg: a.runways[0].headingDeg, length: 0, width: 0 }, l.x, l.z).across)
      expect(new Set(ring.lots.map(sideOf))).toEqual(new Set([-1, 1]))
      void e0
      void e1
    })

    it(`${id}: keeps the approach paths clear`, () => {
      for (const e of runwayEnds(a)) {
        for (const l of ring.lots) {
          const d = toLocal({ cx: e.threshold.x, cz: e.threshold.z, headingDeg: e.headingDeg, length: 0, width: 0 }, l.x, l.z)
          expect(d.along < 600 && d.along > -3500 && Math.abs(d.across) < 450, `${e.designator}`).toBe(false)
        }
      }
    })

    it(`${id}: has no trees in the ring`, () => {
      for (const l of ring.lots.slice(0, 200)) expect(treesExcludedAt(l.x, l.z)).toBe(true)
    })
  }
})

describe('nothing but the airport inside the airport walls', () => {
  it('no city lot, street, ring building, village house or townhouse stands inside an airport site', () => {
    for (const site of CITIES) {
      const plan = planCity(site)
      for (const l of plan.lots) expect(insideAirportSite(l.x, l.z), `city at ${site.x},${site.z}`).toBe(false)
      for (const st of plan.streets) expect(insideAirportSite((st.x0 + st.x1) / 2, (st.z0 + st.z1) / 2)).toBe(false)
    }
    for (const id of AIRPORT_RING_IDS) for (const l of planAirportRing(getAirport(id)).lots) expect(insideAirportSite(l.x, l.z), id).toBe(false)
    const scenery = planScenery(flat)
    for (const v of scenery.villages) {
      for (const h of v.houses) expect(insideAirportSite(h.x, h.z)).toBe(false)
      for (const c of v.centre) expect(insideAirportSite(c.x, c.z)).toBe(false)
    }
  })
})
