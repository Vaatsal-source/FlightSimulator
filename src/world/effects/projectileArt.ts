import { BufferAttribute, Color, LatheGeometry, Vector2 } from 'three'

export const TRAIL_START = 2.35

/** Uniform scale preserves the silhouette. Keep the chase view close to native size. */
export function projectileScale(distance: number, verticalFov: number) {
  const depth = distance * Math.tan(verticalFov * Math.PI / 360)
  return Math.min(6, 1.12 + Math.max(0, depth - 24) / 92)
}

/** Original arcade artwork. Bake the painted facets into one instanced draw. */
export function projectileArt() {
  const ink = 0x192739, slate = 0x435671, silver = 0x98b0c5, pearl = 0xf4f8ff
  const blaze = 0xff5415, gold = 0xffb13b, hot = 0xfff7cd
  // Paired rings give the paint boundaries sharp edges.
  const rings = [
    [0, -3, ink], [0.17, -2.83, slate], [0.31, -2.46, ink],
    [0.32, -2.45, silver], [0.36, -2.22, pearl], [0.38, -2.02, pearl],
    [0.38, -2.02, blaze], [0.39, -1.74, blaze], [0.39, -1.74, ink],
    [0.39, -1.66, ink], [0.39, -1.66, pearl], [0.39, 0.57, pearl],
    [0.39, 0.57, slate], [0.39, 0.63, slate], [0.39, 0.63, silver],
    [0.41, 0.7, pearl], [0.41, 1.48, silver], [0.41, 1.48, ink],
    [0.42, 1.95, slate], [0.44, 2.01, silver], [0.44, 2.12, ink],
    [0.33, 2.12, ink], [0.31, 2.01, blaze], [0.24, 2.04, gold],
    [0.16, TRAIL_START, hot], [0, 2.92, blaze],
  ]
  const body = new LatheGeometry(rings.map(([r, z]) => new Vector2(r, z)), 16)
  body.rotateX(Math.PI / 2)
  const geo = body.toNonIndexed()

  const pos = geo.getAttribute('position')
  const points = Array.from(pos.array)
  const colours: number[] = []
  const c = new Color()
  function paint(hex: number, light: number) {
    c.setHex(hex).multiplyScalar(light)
    colours.push(c.r, c.g, c.b)
  }
  for (let i = 0; i < pos.count; i++) {
    const ring = rings[body.index!.getX(i) % rings.length]
    paint(ring[2], ring[1] >= 2 ? 1 : 0.78 + 0.5 * pos.getY(i))
  }

  body.dispose()

  // Bevelled X silhouette with a bright stripe visible even directly from behind.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (0.25 + i * 0.5)
    const x = Math.cos(a), y = Math.sin(a)
    const rows = [
      [0.34, 0.47, 1.98, 0.09, slate],
      [0.55, 0.74, 2.02, 0.075, pearl],
      [1.03, 1.48, 2.15, 0.05, ink],
      [1.28, 1.84, 2.22, 0.035, blaze],
    ]
    function vertex(row: number, side: number, back: boolean, colour: number) {
      const [r, start, end, w] = rows[row]
      points.push(r * x - side * w * y, r * y + side * w * x, back ? end : start)
      paint(colour, side * x > 0 ? 1 : 0.68)
    }
    // Quad winding faces outwards for each of the four edges.
    const corners: [number, boolean][] = [[-1, false], [1, false], [1, true], [-1, true]]
    for (let j = 1; j < rows.length; j++) {
      for (let edge = 0; edge < 4; edge++) {
        const colour = j === 3 ? blaze : edge === 2 ? silver : rows[j - 1][4]
        const p = corners[edge], q = corners[(edge + 1) % 4]
        vertex(j - 1, ...p, colour)
        vertex(j - 1, ...q, colour)
        vertex(j, ...q, colour)
        vertex(j - 1, ...p, colour)
        vertex(j, ...q, colour)
        vertex(j, ...p, colour)
      }
    }
    for (const k of [0, 1, 2, 0, 2, 3]) vertex(3, ...corners[k], blaze)
  }
  geo.deleteAttribute('normal')
  geo.deleteAttribute('uv')
  geo.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  geo.setAttribute('color', new BufferAttribute(new Float32Array(colours), 3))
  return geo
}
