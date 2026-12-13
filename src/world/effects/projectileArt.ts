import { BoxGeometry, BufferAttribute, type BufferGeometry, Color, ExtrudeGeometry, LatheGeometry, Shape, Vector2 } from 'three'

import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Fixed world dimensions let the camera project this mesh just like an aircraft.
const WIDTH_SCALE = 1.6
const LENGTH_SCALE = 1.75
export const TRAIL_START = 2.94 * LENGTH_SCALE
const ART_LENGTH = 3 * LENGTH_SCALE + TRAIL_START

/** Scale the drawing relative to its aircraft. Perspective handles apparent size at range. */
export function projectileDisplayScale(aircraftLength: number) {
  return aircraftLength * 0.44 / ART_LENGTH
}

/** Stylised display mesh based on the supplied artwork. One draw for all instances. */
export function projectileArt() {
  const shell = 0xe6eaec, seam = 0x454e56, edge = 0x929da5, graphite = 0x39434d
  const parts: BufferGeometry[] = []
  function add(g: BufferGeometry, paint: number) {
    const geo = g.index ? g.toNonIndexed() : g
    if (geo !== g) g.dispose()
    geo.deleteAttribute('uv')
    const rgb = new Color(paint)
    const data = new Float32Array(geo.getAttribute('position').count * 3)
    for (let i = 0; i < data.length; i += 3) rgb.toArray(data, i)
    geo.setAttribute('color', new BufferAttribute(data, 3))
    parts.push(geo)
  }
  function band(colour: number, ...profile: [number, number][]) {
    const curve = profile.map(([z, r]) => new Vector2(r, z))
    add(new LatheGeometry(curve, 32).rotateX(Math.PI / 2), colour)
  }
  function panel(x: number, y: number, z: number, w: number, h: number, d: number, colour: number) {
    add(new BoxGeometry(w, h, d).translate(x, y, z), colour)
  }

  band(graphite, [-3, 0], [-2.97, 0.045], [-2.85, 0.13], [-2.65, 0.226],
    [-2.42, 0.293], [-2.2, 0.327], [-2.08, 0.33])
  band(shell, [-2.08, 0.33], [-2.04, 0.34], [2.72, 0.34], [2.84, 0.31], [2.89, 0.27])
  for (const z of [-2.06, -1.68, -1.57, -0.61, -0.5, 0.24, 0.35, 1.54, 1.65, 2.14, 2.68]) {
    band(seam, [z, 0.339], [z + 0.004, 0.344], [z + 0.018, 0.344], [z + 0.022, 0.339])
  }
  band(edge, [2.89, 0.27], [2.94, 0.24], [2.94, 0.195])
  band(0x30353a, [2.94, 0.195], [2.87, 0.16], [2.87, 0])
  panel(0, 0.332, 0.26, 0.205, 0.062, 4.52, 0xe9eeee)
  for (const z of [-1.57, -0.5, 0.35, 1.65, 2.14]) panel(0, 0.364, z, 0.2, 0.004, 0.014, edge)
  for (const z of [-1.14, -1.04]) {
    panel(0, 0.365, z, 0.13, 0.006, 0.075, graphite)
    panel(0, 0.37, z, 0.052, 0.005, 0.046, 0x904932)
  }
  for (const side of [-1, 1]) {
    for (const z of [-1.85, -0.19, 0.82, 1.87, 2.37]) {
      panel(side * 0.338, 0, z, 0.009, 0.044, 0.042, seam)
      panel(side * 0.338, 0, z + 0.06, 0.009, 0.044, 0.019, edge)
    }
    panel(side * 0.167, -0.298, 0.15, 0.18, 0.049, 1.42, 0x383c42)
  }
  const outline = new Shape()
  outline.moveTo(0.29, 1.94)
  outline.lineTo(0.68, 2.29)
  outline.lineTo(0.71, 2.38)
  outline.lineTo(0.71, 2.72)
  outline.lineTo(0.59, 2.8)
  outline.lineTo(0.29, 2.77)
  outline.closePath()
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI * (0.25 + i / 2)
    const face = new ExtrudeGeometry(outline, { depth: 0.036, bevelSize: 0.009, bevelThickness: 0.006, bevelSegments: 1 })
    face.translate(0, 0, -0.018).rotateX(Math.PI / 2).rotateZ(angle)
    add(face, 0xc7cdce)
    for (const y of [-0.025, 0.025]) {
      add(new BoxGeometry(0.13, 0.004, 0.022).translate(0.55, y, 2.54).rotateZ(angle), 0x904d45)
    }
  }
  const merged = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return merged.scale(WIDTH_SCALE, WIDTH_SCALE, LENGTH_SCALE)
}
