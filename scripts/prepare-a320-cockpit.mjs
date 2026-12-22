// Builds public/models/aircraft/cockpit-airliner.glb from "A320 Cockpit 2" by davidmarton1987 (CC BY 4.0) in assets-src/a320-cockpit: a whole A320 (the
// airframe, the cabin) with a fully textured flight deck in its nose. Only the flight deck is kept (the part objects 7-68 of the file), scaled up to real
// size (the file is a quarter size), nose to -z (as the file has it), the window glass taken out, textures resized.
// Run: node scripts/prepare-a320-cockpit.mjs
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, join, prune, quantize, textureCompress, transformMesh, weld } from '@gltf-transform/functions'
import sharp from 'sharp'

const SRC = 'assets-src/a320-cockpit/a320-source.glb'
const OUT = process.env.OUT ?? 'public/models/aircraft/cockpit-airliner.glb'
/** The file is a 0.243 scale model. */
const SCALE = Number(process.env.SCALE ?? 4.115)
const FIRST = 7
const LAST = 68
const DROP = new Set((process.env.DROP ?? '').split(',').filter(Boolean))

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(SRC)
const scene = doc.getRoot().listScenes()[0]
let kept = 0
let dropped = 0
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh()
  if (!mesh) continue
  const m = /^Object_(\d+)$/.exec(n.getName())
  const idx = m ? Number(m[1]) : -1
  const glass = mesh.listPrimitives().every((p) => p.getMaterial()?.getAlphaMode() === 'BLEND')
  if (idx >= FIRST && idx <= LAST && !glass && !DROP.has(n.getName())) {
    const w = n.getWorldMatrix()
    transformMesh(mesh, [w[0] * SCALE, w[1] * SCALE, w[2] * SCALE, 0, w[4] * SCALE, w[5] * SCALE, w[6] * SCALE, 0, w[8] * SCALE, w[9] * SCALE, w[10] * SCALE, 0, w[12] * SCALE, w[13] * SCALE, w[14] * SCALE, 1])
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
// The two thrust-lever handles are one part (Object_53) in the file. They are split in two and kept apart from the merging, so that the game can move them with the throttle.
for (const n of scene.listChildren()) {
  if (n.getName() !== 'Object_53' || !n.getMesh()) continue
  const mesh = n.getMesh()
  const buf = doc.getRoot().listBuffers()[0] ?? doc.createBuffer()
  for (const [name, left] of [['thrust-left', true], ['thrust-right', false]]) {
    const m = doc.createMesh(name)
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      const src = prim.getIndices().getArray()
      const v = [0, 0, 0]
      const out = []
      for (let t = 0; t < src.length; t += 3) {
        let cx = 0
        for (let k = 0; k < 3; k++) {
          pos.getElement(src[t + k], v)
          cx += v[0] / 3
        }
        if (cx < 0 === left) out.push(src[t], src[t + 1], src[t + 2])
      }
      const p = doc.createPrimitive().setMaterial(prim.getMaterial())
      for (const sem of prim.listSemantics()) p.setAttribute(sem, prim.getAttribute(sem))
      p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(out)).setBuffer(buf))
      m.addPrimitive(p)
    }
    scene.addChild(doc.createNode(name).setMesh(m))
  }
  n.dispose()
}
await doc.transform(prune(), dedup(), flatten(), join({ keepMeshes: false, keepNamed: false, filter: (n) => !/^thrust-/.test(n.getName()) }), weld(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 88 }), quantize({ quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }))
await io.write(OUT, doc)
let tris = 0
for (const mm of doc.getRoot().listMeshes()) for (const p of mm.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
console.log('meshes', doc.getRoot().listMeshes().length, 'materials', doc.getRoot().listMaterials().length, 'tris', Math.round(tris), (fs.statSync(OUT).size / 1048576).toFixed(1) + ' MB')
