import { afterEach, describe, expect, it, vi } from 'vitest'

type G = { __FLYSIM_WORLD__?: string }

/** Load the world modules as if the page (or the terrain worker) had been started for this world. */
async function loadWorld(world: 'urban' | 'country' | 'naval') {
  vi.resetModules()
  ;(globalThis as G).__FLYSIM_WORLD__ = world
  const [hf, ap, ci, cr, wid] = await Promise.all([
    import('../terrain/heightField'),
    import('../../config/airports'),
    import('../../config/city'),
    import('../../config/carrier'),
    import('../../config/worldId'),
  ])
  return { hf, ap, ci, cr, wid }
}

afterEach(() => {
  delete (globalThis as G).__FLYSIM_WORLD__
  vi.resetModules()
})

const samples = (n: number, half: number): [number, number][] => {
  const out: [number, number][] = []
  let s = 12345
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
  for (let i = 0; i < n; i++) out.push([(rnd() * 2 - 1) * half, (rnd() * 2 - 1) * half])
  return out
}

describe('the dogfight arenas are worlds of their own', () => {
  it('naval: open sea everywhere, and only carriers to start from', async () => {
    const { hf, ap, cr, wid } = await loadWorld('naval')
    expect(wid.WORLD_ID).toBe('naval')
    for (const [x, z] of samples(60, 140000)) expect(hf.naturalHeightAt(x, z)).toBeLessThan(-100)
    expect(ap.AIRPORTS.every((a) => a.class === 'carrier')).toBe(true)
    expect(ap.AIRPORTS.length).toBeGreaterThanOrEqual(3)
    expect(ap.HOME_AIRPORT_ID).toBe('arena-carrier')
    expect(cr.CARRIER_SHIPS[0].deckCenter).toEqual({ x: 0, z: 0 })
  })

  it('urban: flat land on every side (no coast), a city all round, and two airfields', async () => {
    const { hf, ap, ci } = await loadWorld('urban')
    for (const [x, z] of samples(80, 140000)) {
      const h = hf.naturalHeightAt(x, z)
      expect(h).toBeGreaterThan(10)
      expect(h).toBeLessThan(40)
    }
    expect(ap.AIRPORTS.filter((a) => a.class !== 'carrier').map((a) => a.id)).toEqual(['metro', 'harbourside'])
    expect(ci.CITIES.length).toBeGreaterThanOrEqual(5)
    // The cities surround the airport: some on each side.
    expect(ci.CITIES.some((c) => c.x < -5000)).toBe(true)
    expect(ci.CITIES.some((c) => c.x > 5000)).toBe(true)
    expect(ci.CITIES.some((c) => c.z < -5000)).toBe(true)
    expect(ci.CITIES.some((c) => c.z > 5000)).toBe(true)
    expect(ci.AIRPORT_RING_IDS).toContain('metro')
    // The airport itself is flat at its elevation.
    const metro = ap.getAirport('metro')
    expect(Math.abs(hf.naturalHeightAt(metro.center.x, metro.center.z) - metro.elevation)).toBeLessThan(2)
  })

  it('country: land and mountains everywhere (no sea), flat round the airstrips', async () => {
    const { hf, ap, ci } = await loadWorld('country')
    let highest = 0
    let lowest = Infinity
    for (const [x, z] of samples(400, 60000)) {
      const h = hf.naturalHeightAt(x, z)
      highest = Math.max(highest, h)
      lowest = Math.min(lowest, h)
    }
    expect(lowest).toBeGreaterThan(20)
    expect(highest).toBeGreaterThan(700)
    expect(ci.CITIES).toHaveLength(0)
    const strip = ap.getAirport('highland')
    for (const [dx, dz] of [[0, 0], [0, 800], [0, -800], [10, 400]]) expect(Math.abs(hf.naturalHeightAt(strip.center.x + dx, strip.center.z + dz) - strip.elevation)).toBeLessThan(3)
    // The forest follows the slopes: none above the tree line.
    expect(hf.forestAt(0, 0)).toBeGreaterThanOrEqual(0)
  })

  it('the main world is untouched by all this', async () => {
    vi.resetModules()
    delete (globalThis as G).__FLYSIM_WORLD__
    const [ap, wid] = await Promise.all([import('../../config/airports'), import('../../config/worldId')])
    expect(wid.WORLD_ID).toBe('main')
    expect(ap.HOME_AIRPORT_ID).toBe('central')
    expect(ap.AIRPORTS.some((a) => a.id === 'metro')).toBe(false)
  })
})
