import { describe, expect, it } from 'vitest'
import { buildGround, markBox, newOccupancy } from '../groundTiles'

/** One tile: a 200 x 200 m wood, and a 12 m wide road (class 3) 500 m long along x. */
function tile(): ArrayBuffer {
  const area = [[1000, 1000], [3000, 1000], [3000, 3000], [1000, 3000]]
  const road = [[0, 5000], [2500, 5000], [5000, 5000]]
  const buf = new ArrayBuffer(8 + 4 + area.length * 4 + 4 + road.length * 4)
  const v = new DataView(buf)
  let o = 0
  v.setUint32(o, 1, true); o += 4
  v.setUint8(o, 3); v.setUint16(o + 2, area.length, true); o += 4
  for (const [x, z] of area) { v.setInt16(o, x, true); v.setInt16(o + 2, z, true); o += 4 }
  v.setUint32(o, 1, true); o += 4
  v.setUint8(o, 3); v.setUint8(o + 1, 60); v.setUint16(o + 2, road.length, true); o += 4
  for (const [x, z] of road) { v.setInt16(o, x, true); v.setInt16(o + 2, z, true); o += 4 }
  return buf
}

describe('the Delhi ground tiles', () => {
  it('lays the land cover and the road as flat meshes at the ground height', () => {
    const g = buildGround(tile(), 237, 1)
    const meshes = [g.grass, g.concrete, g.asphalt, g.plain]
    const ys = new Set<number>()
    for (const m of meshes) for (let i = 1; i < m.positions.length; i += 3) ys.add(Math.round(m.positions[i] * 100) / 100)
    for (const y of ys) {
      expect(y).toBeGreaterThan(237)
      expect(y).toBeLessThan(238)
    }
    for (const m of meshes) {
      const n = m.positions.length / 3
      for (const i of m.indices) expect(i).toBeLessThan(n)
      expect(m.colors.length).toBe(m.positions.length)
      expect(m.uvs.length).toBe(n * 2)
    }
    // The wood is grass and the road asphalt.
    expect(g.grass.indices.length).toBeGreaterThan(0)
    expect(g.asphalt.indices.length).toBeGreaterThan(0)
  })

  it('plants trees in the wood and not on the ground something stands on', () => {
    const free = buildGround(tile(), 237, 1)
    expect(free.trees.length / 4).toBeGreaterThan(100)
    for (let k = 0; k < free.trees.length; k += 4) {
      expect(free.trees[k]).toBeGreaterThan(90)
      expect(free.trees[k]).toBeLessThan(310)
    }
    const grid = newOccupancy()
    markBox(grid, 100, 100, 300, 300)
    // (Yard trees may stand just outside the marked ground, never on it.)
    const planted = buildGround(tile(), 237, 1, grid).trees
    for (let k = 0; k < planted.length; k += 4) expect(planted[k] > 101 && planted[k] < 299 && planted[k + 1] > 101 && planted[k + 1] < 299).toBe(false)
    expect(buildGround(tile(), 237, 1, undefined, true, () => true).trees.length).toBe(0)
    expect(buildGround(tile(), 237, 1, undefined, false).trees.length).toBe(0)
  })

  it('puts the same trees in the same places every time', () => {
    expect(Array.from(buildGround(tile(), 237, 4).trees)).toEqual(Array.from(buildGround(tile(), 237, 4).trees))
  })
})
