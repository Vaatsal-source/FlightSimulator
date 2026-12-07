// Builds compact web models for ships, vehicles, helicopters and the harbour from the Sketchfab downloads in assets-src/props:
//   public/models/props/<id>.glb  (credits in public/models/props/CREDITS.md)
// Each source is flattened, welded, joined where it has hundreds of parts, simplified to a triangle budget and its textures shrunk to
// WebP. A wrapper node then turns it so its length runs along Z with the front (bow, nose) towards -Z, scales it to its real length and
// centres it: x and z at the middle, y so that the ground (or the waterline, for ships) is 0.
// Run: node scripts/prepare-props.mjs [id]
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, join, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const SRC = 'assets-src/props/'
const OUT = 'public/models/props/'
// length: real length (m). flip: turn it end for end after the automatic turn. lift: raise the model by this many metres
// (ships: how deep the hull sits below the waterline is `draft`, which lowers it so the waterline is y = 0).
const MODELS = {
  jeep: { dir: 'willy_jeep', length: 3.4, tris: 9000, texture: 512 },
  fueltruck: { dir: 'fuel_truck', length: 9.0, flip: true, tris: 14000, texture: 512 },
  tank: { dir: 'german_armoured_division_wwii_tiger_tank', length: 8.4, tris: 16000, texture: 512 },
  lynx: { dir: 'lynx_helicopter', length: 15.2, tris: 18000, texture: 512 },
  merlin: { dir: 'merlin_mk2_helicopter', length: 22.8, flip: true, tris: 22000, texture: 512 },
  destroyer: { dir: 'samidare_destroyer', length: 151, draft: 5, tris: 22000, texture: 1024 },
  frigate054: { dir: 'type-054a_class_frigate', length: 134, draft: 5, tris: 16000, texture: 1024 },
  petya: { dir: 'petya_class_frigate_soviet_ship', length: 82, draft: 3, tris: 12000, texture: 1024 },
  warship: { dir: 'soviet_hybrid_warship_maloyaroslavets', length: 170, flip: true, draft: 7, tris: 40000, texture: 1024, join: true },
  harbour: { dir: 'falmouth_harbour_model', length: 600, draft: 0, tris: 60000, texture: 1024 },
  buildings: { dir: 'low-poly_city_buildings', length: 0, tris: 60000, texture: 1024 },
  hangar: { dir: 'hangar', length: 0, tris: 8000, texture: 1024, dropFlat: true },
  bus: { dir: 'transit_bus__two_service_doors_variant', length: 12.0, tris: 14000, texture: 512, error: 0.6, weld: 0.02, dropSmall: { maxDim: 1.5, minY: 0.35 } },
}

await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS)
const only = process.argv[2]

function worldVerts(doc) {
  const out = []
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const m = node.getWorldMatrix()
    const v = [0, 0, 0]
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v)
        out.push([m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]])
      }
    }
  }
  return out
}

for (const [id, cfg] of Object.entries(MODELS)) {
  if (only && only !== id) continue
  const doc = await io.read(`${SRC}${cfg.dir}/scene.gltf`)
  await doc.transform(dedup(), flatten(), weld())
  if (cfg.join) await doc.transform(join())
  const tris = () => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0)
  if (cfg.weld) await doc.transform(weld({ tolerance: cfg.weld }))
  const before = tris()
  if (before > cfg.tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.tris / before, error: cfg.error ?? 0.01 }))
  // Some models stop short of the budget (many small pieces with locked borders): go again, borders free.
  for (let pass = 0; pass < 4 && tris() > cfg.tris * 1.5; pass++) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.max(0.05, cfg.tris / tris()), error: 1, lockBorder: false }))
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [cfg.texture, cfg.texture], quality: 80 }))

  if (cfg.dropSmall) {
    // Interior detail: small parts above the ground (seats, poles, handles). Wheels, bumpers and body panels stay.
    let dropped = 0
    const { maxDim, minY } = cfg.dropSmall
    for (const node of doc.getRoot().listNodes()) {
      if (!node.getMesh()) continue
      const m = node.getWorldMatrix()
      const v = [0, 0, 0]
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
      for (const prim of node.getMesh().listPrimitives()) {
        const pos = prim.getAttribute('POSITION')
        for (let i = 0; i < pos.getCount(); i += 3) {
          pos.getElement(i, v)
          const p = [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]
          for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]) }
        }
      }
      const dim = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
      if (dim < maxDim && lo[1] > minY) { node.dispose(); dropped++ }
    }
    await doc.transform(prune())
    console.log(id, 'dropped small parts', dropped)
  }
  if (cfg.dropFlat) {
    // A ground disc or plane that came with the model: a mesh almost flat and as wide as the whole scene.
    const boxes = doc.getRoot().listNodes().filter((n) => n.getMesh()).map((node) => {
      const m = node.getWorldMatrix()
      const v = [0, 0, 0]
      const lo = [1e9, 1e9, 1e9]
      const hi = [-1e9, -1e9, -1e9]
      for (const prim of node.getMesh().listPrimitives()) {
        const pos = prim.getAttribute('POSITION')
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v)
          const p = [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]
          for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]) }
        }
      }
      return { node, lo, hi }
    })
    const widest = Math.max(...boxes.map((b) => Math.max(b.hi[0] - b.lo[0], b.hi[2] - b.lo[2])))
    for (const b of boxes) if (b.hi[1] - b.lo[1] < widest * 0.02 && Math.max(b.hi[0] - b.lo[0], b.hi[2] - b.lo[2]) > widest * 0.9) b.node.dispose()
    await doc.transform(prune())
  }
  const vs = worldVerts(doc)
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
  for (const v of vs) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]) }
  const ex = hi[0] - lo[0], ez = hi[2] - lo[2]
  // The length axis is the longer horizontal one; a model with no length (a building pack) keeps its own axes and is scaled by 1.
  const alongX = ex > ez
  let rotY = alongX ? Math.PI / 2 : 0
  if (cfg.flip) rotY += Math.PI
  const c = Math.cos(rotY), s = Math.sin(rotY)
  const rot = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z]
  const r0 = [1e9, 1e9, 1e9], r1 = [-1e9, -1e9, -1e9]
  for (const v of vs) { const p = rot(v); for (let k = 0; k < 3; k++) { r0[k] = Math.min(r0[k], p[k]); r1[k] = Math.max(r1[k], p[k]) } }
  const len = r1[2] - r0[2]
  const k = cfg.length > 0 ? cfg.length / len : 1
  const tx = -((r0[0] + r1[0]) / 2) * k
  const tz = -((r0[2] + r1[2]) / 2) * k
  const ty = -(r0[1] * k) - (cfg.draft ?? 0)
  const scene = doc.getRoot().listScenes()[0]
  const wrapper = doc.createNode('prop')
  wrapper.setRotation([0, Math.sin(rotY / 2), 0, Math.cos(rotY / 2)])
  wrapper.setScale([k, k, k])
  wrapper.setTranslation([tx, ty, tz])
  for (const child of scene.listChildren()) { scene.removeChild(child); wrapper.addChild(child) }
  scene.addChild(wrapper)
  fs.mkdirSync(OUT, { recursive: true })
  await io.write(`${OUT}${id}.glb`, doc)
  const size = fs.statSync(`${OUT}${id}.glb`).size
  const f = (a) => a.map((x) => (x * k).toFixed(1)).join(' x ')
  console.log(id, { trisBefore: Math.round(before), trisAfter: Math.round(tris()), MB: (size / 1e6).toFixed(2), alongX, scale: k.toFixed(4), size: f([r1[0] - r0[0], r1[1] - r0[1], r1[2] - r0[2]]) })
}
