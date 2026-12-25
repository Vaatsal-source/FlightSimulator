import { describe, expect, it } from 'vitest'
import { buildTile, measureTile } from '../delhiTiles'

/** One tile with two buildings: a 20 x 10 m box 12 m high, and an L-shaped block 30 m high. */
function tile(): ArrayBuffer {
  const boxes: { h: number; kind: number; pts: [number, number][] }[] = [
    { h: 12, kind: 1, pts: [[0, 0], [200, 0], [200, 100], [0, 100]] },
    { h: 30, kind: 2, pts: [[500, 500], [800, 500], [800, 600], [650, 600], [650, 800], [500, 800]] },
  ]
  let size = 4
  for (const b of boxes) size += 8 + b.pts.length * 4
  const buf = new ArrayBuffer(size)
  const v = new DataView(buf)
  v.setUint32(0, boxes.length, true)
  let o = 4
  for (const b of boxes) {
    v.setUint16(o, b.pts.length, true)
    v.setUint16(o + 2, b.h * 10, true)
    v.setUint16(o + 4, 0, true)
    v.setUint8(o + 6, b.kind)
    v.setUint8(o + 7, 99)
    o += 8
    for (const [x, z] of b.pts) {
      v.setInt16(o, x, true)
      v.setInt16(o + 2, z, true)
      o += 4
    }
  }
  return buf
}

const all = (g: ReturnType<typeof buildTile>) => [g.facade, g.glass, g.brick, g.tiles, g.flat]

describe('the Delhi building tiles', () => {
  it('counts the buildings of a tile', () => {
    expect(measureTile(tile()).buildings).toBe(2)
    expect(buildTile(tile(), 237).buildings).toBe(2)
  })

  it('extrudes each footprint from the ground to its height, in metres', () => {
    const g = buildTile(tile(), 237)
    let lo = Infinity
    let hi = -Infinity
    for (const m of all(g)) {
      for (let i = 1; i < m.positions.length; i += 3) {
        lo = Math.min(lo, m.positions[i])
        hi = Math.max(hi, m.positions[i])
      }
    }
    expect(lo).toBeCloseTo(237)
    expect(hi).toBeCloseTo(267)
    // The first box is 20 x 10 m.
    expect(g.facade.positions[3]).toBeCloseTo(20)
    expect(g.facade.positions[5]).toBeCloseTo(0)
  })

  it('sorts the buildings into their materials: a house a tiled facade and hipped roof, an office block glass and a flat roof', () => {
    const g = buildTile(tile(), 0)
    expect(g.facade.indices.length).toBeGreaterThan(0)
    expect(g.tiles.indices.length).toBeGreaterThan(0)
    expect(g.glass.indices.length).toBeGreaterThan(0)
    expect(g.flat.indices.length).toBeGreaterThan(0)
    expect(g.brick.indices.length).toBe(0)
    // The house is 12 m high: its walls stop below that and the ridge reaches it.
    let wallTop = 0
    for (let i = 1; i < g.facade.positions.length; i += 3) wallTop = Math.max(wallTop, g.facade.positions[i])
    expect(wallTop).toBeLessThan(12)
    let ridge = 0
    for (let i = 1; i < g.tiles.positions.length; i += 3) ridge = Math.max(ridge, g.tiles.positions[i])
    expect(ridge).toBeCloseTo(12)
  })

  it('only points at vertices that exist, with a texture coordinate for each', () => {
    const g = buildTile(tile(), 0)
    for (const m of all(g)) {
      const n = m.positions.length / 3
      expect(m.uvs.length).toBe(n * 2)
      expect(m.colors.length).toBe(n * 3)
      for (const i of m.indices) expect(i).toBeLessThan(n)
    }
  })

  it('tells the caller where each building stands', () => {
    const boxes: number[][] = []
    buildTile(tile(), 0, (x0, z0, x1, z1) => boxes.push([x0, z0, x1, z1]))
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).toEqual([0, 0, 20, 10])
  })
})
