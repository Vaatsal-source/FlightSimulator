// Builds public/models/aircraft/cockpit-fighter.glb from the JAS 39A Gripen (Detailed Cockpit) by ngkoret (CC BY 4.0) in assets-src/fighter-cockpit:
// the flight deck only (instrument panel, seat, canopy frame, HUD frame, stick and throttle, side consoles) at full geometric detail, turned nose to
// -z, with its spec/gloss materials converted to metal/rough and the textures resized. The glass, the mirrors and the screens' placeholder
// images are taken out: the sky shows through the canopy and the game draws the displays live.
// Run: node scripts/prepare-gripen-cockpit.mjs
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, getBounds, metalRough, prune, textureCompress, transformMesh, weld } from '@gltf-transform/functions'
import sharp from 'sharp'

const SRC = 'assets-src/fighter-cockpit/gripen-source.glb'
const OUT = 'public/models/aircraft/cockpit-fighter.glb'
/** The cockpit's extent along the nose axis (x in the source) and across/up. */
const X0 = Number(process.env.X0 ?? 3.7)
const X1 = Number(process.env.X1 ?? 7.2)
const DROP_MATERIALS = [/glass/i, /mirror/i, /bullet/i, /damaged/i, /gunfire/i, /flame/i, /litening/i, /pylon/i, /lau_|lavett|bol_/i]
const EXTRA_DROP = (process.env.DROP ?? '').split(',').filter(Boolean)
const EXTRA_KEEP = (process.env.KEEP ?? '').split(',').filter(Boolean)

const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS)
const doc = await io.read(SRC)
await doc.transform(metalRough())
// The sim fills its screens with a live render; the file has them blank white. Left white they would glow: they are made dark glass instead.
for (const m of doc.getRoot().listMaterials()) {
  if (m.getName() === 'dynamic_mfd') m.setBaseColorFactor([0.02, 0.03, 0.04, 1]).setRoughnessFactor(0.25).setMetallicFactor(0)
  // The untextured white lamp lenses of the side consoles: unlit lamps.
  if (m.getName() === 'saab_jas39a_interior' && !m.getBaseColorTexture()) m.setBaseColorFactor([0.07, 0.07, 0.08, 1])
}
const scene = doc.getRoot().listScenes()[0]
// Turn the model a quarter turn about Y so the nose (+x) points to -z, and bake it into the vertices.
const rotY = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]
const mul = (a, b) => {
  const o = new Array(16)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
let kept = 0
let dropped = 0
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh()
  if (!mesh) continue
  const b = getBounds(n)
  const name = n.getName()
  const glass = mesh.listPrimitives().some((p) => DROP_MATERIALS.some((re) => re.test(p.getMaterial()?.getName() ?? '')))
  const inside = b.min[0] >= X0 && b.max[0] <= X1 && Math.abs(b.min[2]) < 0.6 && Math.abs(b.max[2]) < 0.6
  if ((inside || EXTRA_KEEP.includes(name)) && !glass && !EXTRA_DROP.includes(name)) {
    transformMesh(mesh, mul(rotY, n.getWorldMatrix()))
    n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    n.getParentNode()?.removeChild(n)
    scene.removeChild(n)
    scene.addChild(n)
    kept++
  } else {
    n.dispose()
    dropped++
  }
}
console.log('kept', kept, 'dropped', dropped)

// The windscreen bow is a few decimetres ahead of the eye, and in the file it is a broad band: from the pilot's seat it fills the edges of the view.
// It is slimmed in place: the part of the frame round the opening is drawn in towards its outer edge (and flattened a little in depth), fading out
// where it joins the sill and the sides, so the opening is larger and the frame keeps its shape.
// The remaining arch is moved back towards the pilot and up, so that it passes high over his head instead of framing the view ahead.
const BOW_SHIFT = { dy: 0.07, dz: 0.3 }
const BOW = { names: ['Object_65', 'Object_66', 'Object_72'], cy: 0.28, z0: -5.95, z1: -5.5, zc: -5.7, keepR: 0.2, keepZ: 0.35, y0: 0.3, y1: 0.45 }
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
for (const n of doc.getRoot().listNodes()) {
  if (!n.getMesh() || !BOW.names.includes(n.getName())) continue
  for (const prim of n.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const v = [0, 0, 0]
    let rmax = 0
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v)
      if (v[2] > BOW.z1 || v[2] < BOW.z0 || v[1] < BOW.y0) continue
      rmax = Math.max(rmax, Math.hypot(v[0], v[1] - BOW.cy))
    }
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v)
      if (v[2] > BOW.z1 + 0.04 || v[2] < BOW.z0 - 0.04 || v[1] < BOW.y0) continue
      const w = smooth(BOW.y0, BOW.y1, v[1]) * smooth(BOW.z1 + 0.04, BOW.z1 - 0.04, v[2]) * smooth(BOW.z0 - 0.04, BOW.z0 + 0.04, v[2])
      const dy = v[1] - BOW.cy
      const r = Math.hypot(v[0], dy)
      if (r < 1e-6) continue
      const out = (rmax - r) * (1 - BOW.keepR) * w
      v[0] += (v[0] / r) * out
      v[1] += (dy / r) * out
      v[2] = BOW.zc + (v[2] - BOW.zc) * (1 - (1 - BOW.keepZ) * w)
      v[1] += BOW_SHIFT.dy * w
      v[2] += BOW_SHIFT.dz * w
      pos.setElement(i, v)
    }
  }
}
// The second, lower ring in the view (the inner windscreen bow, with its clips) is taken out altogether. It is made of loose pieces of four of the
// file's parts: a piece goes when it lies in the bow's slab (z) above the sill and reaches up to the top of the arch. One part holds the bow joined to
// the windscreen rail, so there only the bow's own triangles go. The consoles and walls, which lie lower, stay.
const RING = { names: ['Object_74', 'Object_78', 'Object_80'], joined: ['Object_75'], cy: 0.28, y0: 0.22, z0: -5.95, z1: -5.45, r0: 0.36 }
let ringTris = 0
for (const n of doc.getRoot().listNodes()) {
  const name = n.getName()
  if (process.env.NORING || !n.getMesh() || !(RING.names.includes(name) || RING.joined.includes(name))) continue
  for (const prim of n.getMesh().listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const idx = prim.getIndices()
    if (!idx) continue
    const src = idx.getArray()
    const v = [0, 0, 0]
    const drop = new Uint8Array(src.length / 3)
    if (RING.joined.includes(name)) {
      for (let t = 0; t < src.length; t += 3) {
        let all = true
        for (let k = 0; k < 3 && all; k++) {
          pos.getElement(src[t + k], v)
          all = v[1] >= RING.y0 && v[2] >= RING.z0 && v[2] <= RING.z1 && Math.hypot(v[0], v[1] - RING.cy) >= RING.r0
        }
        drop[t / 3] = all ? 1 : 0
      }
    } else {
      // Loose pieces: join triangles that share a vertex, then judge each piece by its box.
      const par = new Int32Array(pos.getCount()).map((_, i) => i)
      const find = (a) => {
        while (par[a] !== a) {
          par[a] = par[par[a]]
          a = par[a]
        }
        return a
      }
      for (let t = 0; t < src.length; t += 3) {
        const a = find(src[t])
        par[find(src[t + 1])] = a
        par[find(src[t + 2])] = a
      }
      const box = new Map()
      for (let t = 0; t < src.length; t += 3) {
        const root = find(src[t])
        let b = box.get(root)
        if (!b) box.set(root, (b = { mn: [9, 9, 9], mx: [-9, -9, -9] }))
        for (let k = 0; k < 3; k++) {
          pos.getElement(src[t + k], v)
          for (let d = 0; d < 3; d++) {
            b.mn[d] = Math.min(b.mn[d], v[d])
            b.mx[d] = Math.max(b.mx[d], v[d])
          }
        }
      }
      for (let t = 0; t < src.length; t += 3) {
        const b = box.get(find(src[t]))
        const inSlab = b.mn[2] >= RING.z0 && b.mx[2] <= RING.z1 && b.mn[1] >= RING.y0
        // Pieces of the bow, its clips and the small blocks floating beside it: everything loose in the slab, above the sill.
        drop[t / 3] = inSlab && (b.mn[1] >= 0.3 || b.mx[1] >= 0.55 || b.mx[0] - b.mn[0] >= 0.6) ? 1 : 0
      }
    }
    const out = []
    for (let t = 0; t < src.length; t += 3) {
      if (drop[t / 3]) ringTris++
      else out.push(src[t], src[t + 1], src[t + 2])
    }
    idx.setArray(src instanceof Uint16Array ? new Uint16Array(out) : new Uint32Array(out))
  }
}
console.log('ring triangles removed', ringTris)
await doc.transform(prune(), dedup(), weld(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 84 }), prune())
await io.write(OUT, doc)
let tris = 0
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
console.log('tris', tris, 'materials', doc.getRoot().listMaterials().length, 'textures', doc.getRoot().listTextures().length, (fs.statSync(OUT).size / 1048576).toFixed(1) + ' MB')
