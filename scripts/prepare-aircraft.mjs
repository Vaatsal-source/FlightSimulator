// Builds compact web models for the player aircraft from the Sketchfab downloads in assets-src/aircraft:
//   public/models/aircraft/<id>.glb  plus the licence text.
// The two heavy ones (A220, A320: 580k to 730k triangles, 60 to 100 flat-coloured materials) are flattened,
// their colours merged into one palette texture, joined into one mesh and simplified. The A220 also gets smooth
// normals and a livery (vertex colours); the A320 and A220 have their landing gear split into separate meshes
// (gear_nose, gear_ml, gear_mr) so the game can retract them.
// Run: node scripts/prepare-aircraft.mjs [id]
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, join, palette, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const MODELS = {
  // Airbus A220-300 (JetBlue livery, CC BY 4.0, by car66254) from the original download: 526k triangles, 90 materials, in centimetre-ish units
  // with the nose at +z. It is turned nose to -z, scaled to 38.7 m and stood on the ground (y = 0 at the wheels); its own landing gear
  // is cut out (the rig's animated gear is used instead, as for the A350), and what is left is merged and simplified.
  a220: {
    src: 'assets-src/replacements/a220.glb',
    dropLines: true,
    // Kept fine (a low simplification error): the coarse version had warped wings, nacelles and windscreen.
    tris: 260000,
    palette: true,
    error: 0.02,
    noSecondPass: true,
    fit: { length: 38.7 },
    // White airframe with black windows and trim.
    whiteLivery: { repaint: false, threshold: 0.2, cockpitZ: -11.5, minY: 3.4, paintWhite: true,
      // The Delta tail (the fin above the fuselage, aft) and its widget on the fuselage are paint, not trim.
      paintRegions: [(x, y, z) => y > 6.6 && z > 9, (x, y, z) => Math.abs(x) < 0.9 && y > 5.2 && z > 9, (x, y, z) => Math.abs(x) > 0.8 && y > 5.68 && z > -5 && z < 9] },
    dropTriangles: {
      // After fitting: nose gear near the nose, main gear under the wing roots (x is across, z along, y up; metres).
      nose: (x, y, z) => y < 2.4 && Math.abs(x) < 1.7 && z > -17.8 && z < -12.2,
      main: (x, y, z) => y < 2.4 && Math.abs(x) > 2.2 && Math.abs(x) < 5.4 && z > -2.8 && z < 2.8,
    },
    // The flight deck and everything else inside the fuselage (the game draws its own deck in the cockpit view).
    dropInterior: { z0: -19.4, z1: -4, cy: 4.1, rx: 1.7, ry: 1.9, margin: 0.03, percentile: 0.88, keepInterior: true },
    texture: 1024,
  },
  a320: {
    dir: 'airbus_a320-200',
    tris: 60000,
    hiTris: 130000,
    palette: true,
    // Model space: length along x (nose at -x), span z, up y. Nacelle bottoms are also low, so the gear is cut by region.
    gear: {
      nose: (x, y, z) => y < 10.5 && x < -36 && x > -62 && Math.abs(z) < 6,
      main: (x, y, z) => y < 10.5 && x > 2 && x < 24 && Math.abs(z) < 23,
      mainSide: (_x, _y, z) => (z < 0 ? 'l' : 'r'),
    },
    texture: 1024,
  },
  // Airbus A350-900 (Delta livery, CC BY 4.0, by Dave Love): the model's own landing gear is a separate node, dropped (the rig's gear is used).
  a350: { src: 'assets-src/replacements/a350.glb', dropNodes: /^LandingGear/, tris: 0, palette: false, texture: 2048 },
  // The Learjet is painted black: lighten its dark body textures to white (keeping a quarter of their detail). Very dark ones are tires and trim.
  // quality: the textures are only 1024 px, so they are kept at that size and compressed lightly; gain 0.55 keeps most of the panel lines and
  // rivets when the dark body textures are lightened (it was 0.25, which smeared them).
  global8000: { dir: 'bombardier_learjet_60', tris: 0, palette: false, texture: 1024, quality: 95, whiten: { minMean: 10, maxMean: 110, base: 170, gain: 0.55, flat: ['material08'] } },
}

await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS)
const only = process.argv[2]

/** A vertex of a node's mesh in world space. */
const world = (node, pos, i, out) => {
  const m = node.getWorldMatrix()
  pos.getElement(i, out)
  const x = out[0], y = out[1], z = out[2]
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12]
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13]
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14]
}

/** Bake each mesh node's transform into its vertices and reset the node, so every axis downstream is the model's own. */
const bakeTransforms = () => (doc) => {
  const seen = new Set()
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const m = node.getWorldMatrix()
    if (m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9)) continue
    const v = [0, 0, 0]
    for (const prim of mesh.listPrimitives()) {
      for (const sem of ['POSITION', 'NORMAL']) {
        const acc = prim.getAttribute(sem)
        if (!acc || seen.has(acc)) continue
        seen.add(acc)
        for (let i = 0; i < acc.getCount(); i++) {
          acc.getElement(i, v)
          const x = v[0], y = v[1], z = v[2], w = sem === 'POSITION' ? 1 : 0
          v[0] = m[0] * x + m[4] * y + m[8] * z + m[12] * w
          v[1] = m[1] * x + m[5] * y + m[9] * z + m[13] * w
          v[2] = m[2] * x + m[6] * y + m[10] * z + m[14] * w
          if (sem === 'NORMAL') { const l = Math.hypot(v[0], v[1], v[2]) || 1; v[0] /= l; v[1] /= l; v[2] /= l }
          acc.setElement(i, v)
        }
      }
    }
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  }
}

/** Turn a model with its nose at +z to nose -z, scale it to `length` metres along z, centre it across and along, and stand it on y = 0. */
const fitModel = (fit) => (doc) => {
  let mn = [Infinity, Infinity, Infinity]
  let mx = [-Infinity, -Infinity, -Infinity]
  const accs = new Set()
  const normals = new Set()
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      accs.add(pos)
      const nrm = prim.getAttribute('NORMAL')
      if (nrm) normals.add(nrm)
    }
  }
  const v = [0, 0, 0]
  for (const pos of accs) for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]) } }
  const S = fit.length / (mx[2] - mn[2])
  const cx = (mn[0] + mx[0]) / 2
  const cz = (mn[2] + mx[2]) / 2
  for (const pos of accs) for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); pos.setElement(i, [-(v[0] - cx) * S, (v[1] - mn[1]) * S, -(v[2] - cz) * S]) }
  for (const n of normals) for (let i = 0; i < n.getCount(); i++) { n.getElement(i, v); n.setElement(i, [-v[0], v[1], -v[2]]) }
  console.log('  fitted: scale', S.toFixed(5), 'span', ((mx[0] - mn[0]) * S).toFixed(1), 'height', ((mx[1] - mn[1]) * S).toFixed(1))
}

/** Cut triangles out of the model (the landing gear): any whose centre is inside one of the regions. */
const dropTriangles = (regions) => (doc) => {
  let cut = 0
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
      if (!idx) continue
      const keep = []
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
      for (let i = 0; i < idx.getCount(); i += 3) {
        const t = [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)]
        pos.getElement(t[0], a); pos.getElement(t[1], b); pos.getElement(t[2], c)
        const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3, z = (a[2] + b[2] + c[2]) / 3
        if (Object.values(regions).some((r) => r(x, y, z))) cut++
        else keep.push(...t)
      }
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(pos.getBuffer()))
    }
  }
  console.log('  landing gear cut out:', cut, 'triangles')
}

/**
 * Move the interior of the fuselage (the flight deck, seats, panels) into its own mesh, `cockpit_interior`, which the game hides from the
 * cockpit view (the game draws its own flight deck there). Within z0..z1 a triangle is interior when its centre lies deeper inside the
 * fuselage than its skin, by an elliptical distance from the axis against a high percentile of what is found in the same 0.5 m slice (so
 * the tapering nose is followed). Nothing is deleted: a skin triangle taken for interior is only hidden when seen from the cockpit.
 */
const moveInterior = (cfg) => (doc) => {
  const { z0, z1, cy, rx, ry, margin } = cfg
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
  const slice = (z) => Math.round(z * 2)
  const radii = new Map()
  const each = (fn) => {
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh()
      if (!mesh) continue
      for (const prim of [...mesh.listPrimitives()]) {
        const pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
        if (idx) fn(prim, pos, idx)
      }
    }
  }
  const centre = (pos, i0, i1, i2) => {
    pos.getElement(i0, a); pos.getElement(i1, b); pos.getElement(i2, c)
    const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3, z = (a[2] + b[2] + c[2]) / 3
    return { z, r: Math.hypot(x / rx, (y - cy) / ry) }
  }
  each((prim, pos, idx) => {
    for (let i = 0; i < idx.getCount(); i += 3) {
      const t = centre(pos, idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2))
      if (t.z < z0 || t.z > z1 || t.r > 1.1 || t.r < 0.35) continue
      const k = slice(t.z)
      if (!radii.has(k)) radii.set(k, [])
      radii.get(k).push(t.r)
    }
  })
  const skin = new Map()
  for (const [k, list] of radii) {
    list.sort((p, q) => p - q)
    skin.set(k, list[Math.floor(list.length * (cfg.percentile ?? 0.85))])
  }
  const scene = doc.getRoot().listScenes()[0]
  let moved = 0
  each((prim, pos, idx) => {
    const keep = [], inner = []
    for (let i = 0; i < idx.getCount(); i += 3) {
      const t3 = [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)]
      const t = centre(pos, t3[0], t3[1], t3[2])
      if (t.z >= z0 && t.z <= z1 && t.r < (skin.get(slice(t.z)) ?? 1) - margin) inner.push(...t3)
      else keep.push(...t3)
    }
    if (!inner.length) return
    moved += inner.length / 3
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(pos.getBuffer()))
    const g = doc.createPrimitive().setMaterial(prim.getMaterial()).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(inner)).setBuffer(pos.getBuffer()))
    for (const sem of prim.listSemantics()) g.setAttribute(sem, prim.getAttribute(sem))
    scene.addChild(doc.createNode('cockpit_interior').setMesh(doc.createMesh('cockpit_interior').addPrimitive(g)))
  })
  console.log('  interior moved to cockpit_interior:', moved, 'triangles')
}

/**
 * Repaint a liveried model white with black where it is dark: every colour whose brightness is above `threshold` becomes white, the rest
 * near-black (windows, cockpit glass, engine inlets, trim). The textures are rewritten; flat colours are treated the same. Then the dark
 * triangles of the nose (z < cockpitZ, above the belly) are moved into their own mesh, `cockpit_glass`, which the game hides from the cockpit
 * view (from inside, the windscreen glass would be a wall of black panels in front of the flight deck).
 */
async function whiteLivery(doc, cfg) {
  const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  const decoded = new Map()
  const dark = (rgb) => lum(rgb[0], rgb[1], rgb[2]) < cfg.threshold
  for (const mat of doc.getRoot().listMaterials()) {
    const tex = mat.getBaseColorTexture()
    if (tex && !decoded.has(tex)) {
      const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      // The livery atlas (the airline's paint: tail, logos) goes wholly white; the palette (windows, glass, trim, inlets) keeps its darks.
      const repaint = cfg.repaint !== false
      const paint = cfg.paintWhite && !/palette/i.test(tex.getURI() || tex.getName() || '')
      if (repaint) console.log('  texture', tex.getName() || tex.getURI(), info.width + 'x' + info.height, paint ? '-> all white' : '-> white with black darks')
      // Not repainting: the pixels are only read (to tell the dark glass from the paint); the original texture stays as it is.
      const original = repaint ? null : Buffer.from(data)
      for (let i = 0; i < data.length; i += 4) {
        const d = paint ? false : dark([data[i], data[i + 1], data[i + 2]])
        const v = d ? 18 : 255
        data[i] = v; data[i + 1] = v; data[i + 2] = d ? 20 : 255
      }
      if (repaint) {
        const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()
        tex.setImage(new Uint8Array(png)).setMimeType('image/png')
        decoded.set(tex, { data, w: info.width, h: info.height })
      } else decoded.set(tex, { data: original, w: info.width, h: info.height })
    }
    if (cfg.repaint === false) continue
    const f = mat.getBaseColorFactor()
    const white = !tex && !dark([f[0] * 255, f[1] * 255, f[2] * 255])
    mat.setBaseColorFactor(tex ? [1, 1, 1, f[3]] : white ? [1, 1, 1, f[3]] : [0.07, 0.07, 0.08, f[3]])
    mat.setMetallicFactor(0).setRoughnessFactor(0.55)
    mat.setMetallicRoughnessTexture(null)
  }
  // Dark airline paint on the tail fin (and any other `paintRegions`) is not trim: those triangles are pointed at a white texel of the palette.
  if (cfg.repaint !== false && cfg.paintRegions?.length) {
    let white = null
    for (const img of decoded.values()) {
      if (img.w > 16 && img.h > 16) continue
      for (let i = 0; i < img.w * img.h && !white; i++) if (img.data[i * 4] === 255 && img.data[i * 4 + 1] === 255) white = { img, u: ((i % img.w) + 0.5) / img.w, v: (Math.floor(i / img.w) + 0.5) / img.h }
    }
    let repainted = 0
    const p0 = [0, 0, 0], p1 = [0, 0, 0], p2 = [0, 0, 0], q = [0, 0]
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh()
      if (!mesh) continue
      for (const prim of mesh.listPrimitives()) {
        const tex = prim.getMaterial()?.getBaseColorTexture()
        const img = tex ? decoded.get(tex) : null
        const uv = prim.getAttribute('TEXCOORD_0'), pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
        if (!white || !img || img !== white.img || !uv || !idx) continue
        for (let i = 0; i < idx.getCount(); i += 3) {
          const t = [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)]
          pos.getElement(t[0], p0); pos.getElement(t[1], p1); pos.getElement(t[2], p2)
          const x = (p0[0] + p1[0] + p2[0]) / 3, y = (p0[1] + p1[1] + p2[1]) / 3, z = (p0[2] + p1[2] + p2[2]) / 3
          if (!cfg.paintRegions.some((r) => r(x, y, z))) continue
          uv.getElement(t[0], q)
          const tx = Math.min(img.w - 1, Math.max(0, Math.floor((((q[0] % 1) + 1) % 1) * img.w)))
          const ty = Math.min(img.h - 1, Math.max(0, Math.floor((((q[1] % 1) + 1) % 1) * img.h)))
          if (img.data[(ty * img.w + tx) * 4] > 100) continue // already white
          for (const k of t) uv.setElement(k, [white.u, white.v])
          repainted++
        }
      }
    }
    console.log('  airline paint triangles pointed at white:', repainted)
  }
  // The nose's dark triangles into their own mesh.
  const scene = doc.getRoot().listScenes()[0]
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], e = [0, 0]
  let moved = 0
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    for (const prim of [...mesh.listPrimitives()]) {
      const pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices()
      const tex = prim.getMaterial()?.getBaseColorTexture()
      const img = tex ? decoded.get(tex) : null
      if (!idx) continue
      const rest = [], glass = []
      for (let i = 0; i < idx.getCount(); i += 3) {
        const t = [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)]
        pos.getElement(t[0], a); pos.getElement(t[1], b); pos.getElement(t[2], c)
        const z = (a[2] + b[2] + c[2]) / 3, y = (a[1] + b[1] + c[1]) / 3
        let isDark = false
        if (z < cfg.cockpitZ && y > cfg.minY) {
          if (img && uv) {
            uv.getElement(t[0], e)
            const x = Math.min(img.w - 1, Math.max(0, Math.floor((((e[0] % 1) + 1) % 1) * img.w)))
            const yy = Math.min(img.h - 1, Math.max(0, Math.floor((((e[1] % 1) + 1) % 1) * img.h)))
            isDark = img.data[(yy * img.w + x) * 4] < 100
          } else isDark = (prim.getMaterial()?.getBaseColorFactor()[0] ?? 1) < 0.3
        }
        if (isDark) glass.push(...t)
        else rest.push(...t)
      }
      if (!glass.length) continue
      moved += glass.length / 3
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(rest)).setBuffer(pos.getBuffer()))
      const g = doc.createPrimitive().setMaterial(prim.getMaterial()).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(glass)).setBuffer(pos.getBuffer()))
      for (const sem of prim.listSemantics()) g.setAttribute(sem, prim.getAttribute(sem))
      scene.addChild(doc.createNode('cockpit_glass').setMesh(doc.createMesh('cockpit_glass').addPrimitive(g)))
    }
  }
  console.log(cfg.repaint === false ? '  paint kept; dark nose triangles moved to cockpit_glass:' : '  repainted white; dark nose triangles moved to cockpit_glass:', moved)
}

/** Smooth normals on an indexed mesh: the average of the faces that share each vertex. */
const smoothNormals = () => (doc) => {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const idx = prim.getIndices()
      if (!pos || !idx) continue
      const n = new Float32Array(pos.getCount() * 3)
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
      for (let i = 0; i < idx.getCount(); i += 3) {
        const i0 = idx.getScalar(i), i1 = idx.getScalar(i + 1), i2 = idx.getScalar(i + 2)
        pos.getElement(i0, a); pos.getElement(i1, b); pos.getElement(i2, c)
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx // area-weighted
        for (const k of [i0, i1, i2]) { n[k * 3] += nx; n[k * 3 + 1] += ny; n[k * 3 + 2] += nz }
      }
      for (let k = 0; k < n.length; k += 3) {
        const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1
        n[k] /= l; n[k + 1] /= l; n[k + 2] /= l
      }
      prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(n).setBuffer(pos.getBuffer()))
    }
  }
}

/** Livery as vertex colours (they multiply the palette colours: the body is white, so these show as they are). */
const livery = (cfg) => (doc) => {
  const { zmin, zmax, y0, y1, cx } = cfg
  const L = zmax - zmin, H = y1 - y0
  const BLUE = [0.04, 0.2, 0.46], GREY = [0.62, 0.65, 0.7], DARK = [0.2, 0.22, 0.26]
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const col = new Float32Array(pos.getCount() * 4)
      const v = [0, 0, 0]
      for (let i = 0; i < pos.getCount(); i++) {
        world(node, pos, i, v)
        const u = (v[2] - zmin) / L, h = (v[1] - y0) / H, lat = Math.abs(v[0] - cx) / 9.5
        let c = [1, 1, 1]
        if (u > 0.78 && h > 0.5 && lat < 0.1) c = BLUE // vertical fin
        else if (lat > 0.93) c = BLUE // wingtips
        else if (u < 0.05) c = DARK // radome
        else if (u > 0.1 && u < 0.93 && lat > 0.07 && lat < 0.2 && h > 0.31 && h < 0.37) c = BLUE // cheat line
        else if (u > 0.15 && u < 0.86 && lat < 0.13 && h < 0.26) c = GREY // belly
        col.set([c[0], c[1], c[2], 1], i * 4)
      }
      prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(col).setBuffer(pos.getBuffer()))
    }
  }
}

/** Move the triangles of the landing gear into their own meshes (same vertices, their own index lists). */
const splitGear = (gear) => (doc) => {
  const scene = doc.getRoot().listScenes()[0]
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh || mesh.getName().startsWith('gear')) continue
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
      if (!idx) continue
      const groups = { nose: [], ml: [], mr: [] }
      const rest = []
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
      for (let i = 0; i < idx.getCount(); i += 3) {
        const t = [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)]
        world(node, pos, t[0], a); world(node, pos, t[1], b); world(node, pos, t[2], c)
        const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3, z = (a[2] + b[2] + c[2]) / 3
        if (gear.nose(x, y, z)) groups.nose.push(...t)
        else if (gear.main(x, y, z)) groups['m' + gear.mainSide(x, y, z)].push(...t)
        else rest.push(...t)
      }
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(rest)).setBuffer(pos.getBuffer()))
      for (const [name, list] of Object.entries(groups)) {
        if (!list.length) continue
        const g = doc
          .createPrimitive()
          .setMaterial(prim.getMaterial())
          .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(pos.getBuffer()))
        for (const sem of prim.listSemantics()) g.setAttribute(sem, prim.getAttribute(sem))
        const m = doc.createMesh('gear_' + name).addPrimitive(g)
        const nd = doc.createNode('gear_' + name).setMesh(m).setMatrix(node.getWorldMatrix())
        scene.addChild(nd)
        console.log('  gear', name, list.length / 3, 'triangles')
      }
    }
  }
}

for (const [modelId, baseCfg] of Object.entries(MODELS)) {
 for (const hi of baseCfg.hiTris ? [false, true] : [false]) {
  if (only && only !== modelId) continue
  const id = modelId + (hi ? '-hi' : '')
  const cfg = hi ? { ...baseCfg, tris: baseCfg.hiTris, noSecondPass: true } : baseCfg
  const doc = await io.read(cfg.src ?? `assets-src/aircraft/${cfg.dir}/scene.gltf`)
  // Some exports carry wireframe line primitives next to the surfaces: they are not part of the model.
  if (cfg.dropLines) for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) if (p.getMode() !== 4) p.dispose()
  if (cfg.dropNodes) for (const n of doc.getRoot().listNodes()) if (cfg.dropNodes.test(n.getName())) n.dispose()
  const count = () => {
    let n = 0
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3
    return n
  }
  const before = count()
  // Specular, transmission and clearcoat make every pixel dearer for no visible gain on a small model.
  for (const ext of doc.getRoot().listExtensionsUsed()) if (/specular|transmission|clearcoat/i.test(ext.extensionName)) ext.dispose()

  if (cfg.whiten) {
    const { minMean, maxMean, base, gain } = cfg.whiten
    const done = new Set()
    for (const tex of doc.getRoot().listTextures()) {
      if (done.has(tex)) continue
      done.add(tex)
      const buf = Buffer.from(tex.getImage())
      const stats = await sharp(buf).stats()
      const mean = (stats.channels[0].mean + stats.channels[1].mean + stats.channels[2].mean) / 3
      if (mean < minMean || mean > maxMean) continue
      const out = await sharp(buf).removeAlpha().linear(gain, base).jpeg({ quality: 97 }).toBuffer()
      tex.setImage(new Uint8Array(out)).setMimeType('image/jpeg')
    }
  }

  if (cfg.whiten?.flat) {
    for (const mat of doc.getRoot().listMaterials()) if (cfg.whiten.flat.includes(mat.getName())) mat.setBaseColorFactor([0.8, 0.82, 0.85, 1])
  }

  if (cfg.recolour) {
    const { from, to, tol } = cfg.recolour
    for (const mat of doc.getRoot().listMaterials()) {
      const f = mat.getBaseColorFactor()
      if (Math.abs(f[0] - from[0]) < tol && Math.abs(f[1] - from[1]) < tol && Math.abs(f[2] - from[2]) < tol) mat.setBaseColorFactor([to[0], to[1], to[2], f[3]])
    }
  }

  // Flat-shaded models give every triangle its own vertices, so nothing welds and nothing can be simplified:
  // drop the normals, let the vertices weld, and compute smooth normals afterwards.
  const dropNormals = () => (d) => {
    for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('NORMAL', null)
  }
  const steps = [dedup(), flatten()]
  if (cfg.flatNormals) steps.push(dropNormals())
  if (cfg.palette) steps.push(palette({ min: 2 }))
  steps.push(join({ keepMeshes: false, keepNamed: false }), weld())
  if (cfg.gear || cfg.fit) steps.push(bakeTransforms())
  if (cfg.fit) steps.push(fitModel(cfg.fit))
  if (cfg.dropTriangles) steps.push(dropTriangles(cfg.dropTriangles))
  if (cfg.tris) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.tris / before, error: cfg.error ?? 0.005, lockBorder: false }))
  // A second pass takes what the first could not (the welded mesh has new collapse candidates).
  if (cfg.tris && cfg.flatNormals && !cfg.noSecondPass) steps.push(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.75, error: cfg.error ?? 0.005, lockBorder: false }))
  if (cfg.flatNormals) steps.push(smoothNormals())
  if (cfg.livery) steps.push(livery(cfg.livery))
  if (cfg.gear) steps.push(splitGear(cfg.gear))
  steps.push(prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [cfg.texture, cfg.texture], quality: cfg.quality ?? 88 }))
  await doc.transform(...steps)
  if (cfg.dropInterior) await doc.transform(moveInterior(cfg.dropInterior))
  // (A skin triangle taken for interior would leave a hole, so the A220 keeps its interior as its own mesh, `keepInterior`.)
  if (cfg.dropInterior && !cfg.dropInterior.keepInterior) for (const n of doc.getRoot().listNodes()) if (n.getName() === 'cockpit_interior') n.dispose()
  await doc.transform(prune())
  if (cfg.whiteLivery) await whiteLivery(doc, cfg.whiteLivery)

  fs.mkdirSync('public/models/aircraft', { recursive: true })
  const out = `public/models/aircraft/${id}.glb`
  await io.write(out, doc)
  if (cfg.src) {
    const x = doc.getRoot().getAsset().extras ?? {}
    fs.writeFileSync(`public/models/aircraft/LICENSE-${modelId}.txt`, `This work is based on "${x.title}" (${x.source}) by ${x.author}, licensed under ${x.license}.\n`)
  } else fs.copyFileSync(`assets-src/aircraft/${cfg.dir}/license.txt`, `public/models/aircraft/LICENSE-${modelId}.txt`)
  const root = doc.getRoot()
  console.log(id, 'tris', before, '->', count(), 'meshes', root.listMeshes().length, 'materials', root.listMaterials().length, (fs.statSync(out).size / 1048576).toFixed(1) + ' MB')
 }
}
