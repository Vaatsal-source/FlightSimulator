import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

type Mods = {
  airports: typeof import('../../../config/airports')
  terrain: typeof import('../terrainSampler')
  carrier: typeof import('../../../config/carrier')
}

let m: Mods

beforeAll(async () => {
  vi.resetModules()
  ;(globalThis as { __FLYSIM_WORLD__?: string }).__FLYSIM_WORLD__ = 'war'
  m = {
    airports: await import('../../../config/airports'),
    terrain: await import('../terrainSampler'),
    carrier: await import('../../../config/carrier'),
  }
})

afterAll(() => {
  delete (globalThis as { __FLYSIM_WORLD__?: string }).__FLYSIM_WORLD__
  vi.resetModules()
})

describe('the Warzone world', () => {
  it('has its own airports and home field', () => {
    const ids = m.airports.AIRPORTS.map((a) => a.id)
    expect(ids).toContain('ironcrest')
    expect(ids).not.toContain('central')
    expect(m.airports.getAirport(m.airports.HOME_AIRPORT_ID).class).toBe('military')
  })

  it('is a mountain island: sea at the edges, high ground inland', () => {
    const s = m.terrain.getTerrainSampler()
    expect(s.heightAt(-45000, -45000)).toBeLessThanOrEqual(0)
    let max = 0
    for (let x = -30000; x <= 30000; x += 500) for (let z = -30000; z <= 30000; z += 500) max = Math.max(max, s.heightAt(x, z))
    expect(max).toBeGreaterThan(1200)
    expect(max).toBeLessThan(2000)
  })

  it('puts every airfield on dry land at its stated elevation', () => {
    const s = m.terrain.getTerrainSampler()
    for (const a of m.airports.AIRPORTS.filter((x) => x.class !== 'carrier')) {
      const h = s.heightAt(a.center.x, a.center.z)
      expect(h, a.id).toBeGreaterThan(1)
      expect(Math.abs(h - a.elevation), a.id).toBeLessThan(1.5)
    }
  })

  it('anchors the carriers in open water', () => {
    const s = m.terrain.getTerrainSampler()
    expect(m.carrier.CARRIER_SHIPS.length).toBe(2)
    for (const c of m.carrier.CARRIER_SHIPS) {
      for (const [dx, dz] of [[900, 0], [-900, 0], [0, 900], [0, -900]]) {
        const x = c.deckCenter.x + dx
        const z = c.deckCenter.z + dz
        expect(s.heightAt(x, z), c.id).toBe(0)
        expect(s.surfaceAt(x, z), c.id).toBe('water')
      }
    }
  })
})
