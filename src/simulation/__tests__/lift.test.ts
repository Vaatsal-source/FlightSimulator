import { describe, expect, it } from 'vitest'
import { thermalOf, updraftAt, type LiftTerrain } from '../lift'
import { getTerrainSampler } from '../../world/terrain/terrainSampler'

const flatLand: LiftTerrain = { heightAt: () => 20 }
const sea: LiftTerrain = { heightAt: () => 0 }

function findThermal() {
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
    const t = thermalOf(i, j)
    if (t) return t
  }
  throw new Error('no thermal in 1,600 cells')
}

describe('thermals', () => {
  it('rise in the core, sink in the ring round it, over land in the sun', () => {
    const t = findThermal()
    const core = updraftAt(t.x, t.z, 600, flatLand, 0, 0, 1)
    expect(core).toBeGreaterThan(1)
    const ring = updraftAt(t.x + t.radius * 1.35, t.z, 600, flatLand, 0, 0, 1)
    expect(ring).toBeLessThan(0)
  })

  it('need the sun, and land', () => {
    const t = findThermal()
    expect(updraftAt(t.x, t.z, 600, flatLand, 0, 0, 0)).toBe(0)
    expect(updraftAt(t.x, t.z, 600, sea, 0, 0, 1)).toBe(0)
  })

  it('start above the ground and fade out at the cloud base', () => {
    const t = findThermal()
    expect(updraftAt(t.x, t.z, 10, flatLand, 0, 0, 1)).toBeLessThan(updraftAt(t.x, t.z, 600, flatLand, 0, 0, 1) * 0.3)
    expect(updraftAt(t.x, t.z, 3000, flatLand, 0, 0, 1)).toBe(0)
  })

  it('are the same every time', () => {
    expect(thermalOf(7, 9)).toEqual(thermalOf(7, 9))
  })
})

describe('ridge lift', () => {
  it('lifts the air where the wind blows up a slope and not where it blows down it', () => {
    // A ramp rising to the east: h = x / 5.
    const ramp: LiftTerrain = { heightAt: (x) => x / 5 }
    expect(updraftAt(0, 0, 100, ramp, 10, 0, 0)).toBeGreaterThan(1)
    expect(updraftAt(0, 0, 100, ramp, -10, 0, 0)).toBe(0)
    expect(updraftAt(0, 0, 600, ramp, 10, 0, 0)).toBe(0)
  })

  it('works on the real island too', () => {
    const t = getTerrainSampler()
    let best = 0
    for (let x = 18000; x < 30000; x += 400) best = Math.max(best, updraftAt(x, -20000, 80, t, 12, -6, 0))
    expect(best).toBeGreaterThan(0)
  })
})
