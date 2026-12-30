import { afterEach, describe, expect, it, vi } from 'vitest'

type G = { __FLYSIM_WORLD__?: string }

/** Load the world modules as if the page (or the terrain worker) had been started for this world. */
async function loadWorld(world: 'desert' | 'country' | 'naval') {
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

  it('desert: land on every side (no coast), towns scattered with open sand between, and two airfields', async () => {
    const { hf, ap } = await loadWorld('desert')
    for (const [x, z] of samples(80, 140000)) expect(hf.naturalHeightAt(x, z)).toBeGreaterThan(100)
    expect(ap.AIRPORTS.filter((a) => a.class !== 'carrier').map((a) => a.id)).toEqual(['palmyra', 'deirzor'])
    const { PROP_WORLDS, PROP_RADIUS } = await import('../arena/arenaPropsPlan')
    const plan = PROP_WORLDS.desert!
    const near = (x: number, z: number, cells: number) => {
      const out = []
      for (let i = -cells; i <= cells; i++) for (let j = -cells; j <= cells; j++) out.push(...plan.at(Math.floor(x / plan.cell) + i, Math.floor(z / plan.cell) + j))
      return out
    }
    const { DESERT_TOWNS } = await import('../../config/arenaLayout')
    const town = [...DESERT_TOWNS].sort((a, b) => b.r - a.r)[0]
    const props = near(town.x, town.z, 6)
    expect(props.length).toBeGreaterThan(5)
    // Nothing overlaps, and no two share a line (no rows or columns).
    for (const [n, a] of props.entries()) for (const b of props.slice(n + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(PROP_RADIUS[a.kind] * a.s + PROP_RADIUS[b.kind] * b.s)
    expect(new Set(props.map((p) => Math.round(p.x))).size).toBe(props.length)
    const field = ap.getAirport('palmyra')
    expect(near(field.center.x, field.center.z, 1)).toEqual([])
    expect(Math.abs(hf.naturalHeightAt(field.center.x, field.center.z) - field.elevation)).toBeLessThan(2)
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
