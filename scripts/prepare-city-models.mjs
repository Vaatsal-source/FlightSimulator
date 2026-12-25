/**
 * The building models of the New Delhi city (the author's nine building files dropped into public/models/): each is cut into one or more single buildings,
 * stood on the ground at the origin, reduced to about a thousand triangles (the originals have up to 2.3 million), its textures shrunk, and written to
 * public/models/city/. The originals are moved to assets-src/city-models/ (not in the repository). Run once.
 *
 *   node --max-old-space-size=8192 scripts/prepare-city-models.mjs
 */
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { flatten, getBounds, prune, simplify, textureCompress, weld, dedup } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'assets-src', 'city-models')
const OUT = join(ROOT, 'public', 'models', 'city')
mkdirSync(SRC, { recursive: true })
mkdirSync(OUT, { recursive: true })
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready

// [file, how many buildings to take from it: 0 = the whole file is one building]
const FILES = [
  ['game_ready_building_5', 0], ['building_06', 0], ['building', 0], ['headquarters_building_office_building', 0], ['office_building', 0],
  ['residential_buildings_domestic_block', 0], ['asia_building', 3], ['asian_themed_low_poly_night_city_buildings', 4], ['buildings_environment', 3],
]
const index = []
let serial = 0
const only = process.env.ONLY ? process.env.ONLY.split(',') : null
let nextId = Number(process.env.START ?? 0)
for (const [name, take] of FILES) {
  if (only && !only.includes(name)) continue
  const from = join(ROOT, 'public', 'models', `${name}.glb`)
  const kept = join(SRC, `${name}.glb`)
  if (existsSync(from)) renameSync(from, kept)
  if (!existsSync(kept)) { console.log('missing', name); continue }
  // Which mesh nodes make the variants.
  let groups = [null]
  if (take > 0) {
    const doc = await io.read(kept)
    const rows = []
    for (const n of doc.getRoot().listNodes()) {
      const m = n.getMesh(); if (!m) continue
      let tris = 0
      for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
      const b = getBounds(n)
      const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2], h = b.max[1] - b.min[1]
      if (tris < 150 || h < 0.3 * Math.max(w, d)) continue // not a ground plane or a fence
      rows.push({ id: n.getName(), tris })
    }
    rows.sort((a, b) => b.tris - a.tris)
    groups = rows.slice(0, take).map((r) => [r.id])
    console.log(name, 'takes', groups.map((g) => g[0]).join(','))
  }
  for (const g of groups) {
    const doc = await io.read(kept)
    if (g) for (const n of doc.getRoot().listNodes()) if (n.getMesh() && !g.includes(n.getName())) n.dispose()
    for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) { p.setAttribute('NORMAL', null); p.setAttribute('TANGENT', null); if (process.env.NOUV) p.setAttribute('TEXCOORD_0', null) }
    // Models whose texture is an atlas of unique islands cannot be reduced with their UVs: they lose them, and take the texture's average colour instead.
    if (process.env.NOUV) {
      for (const m of doc.getRoot().listMaterials()) {
        const t = m.getBaseColorTexture()
        if (!t) continue
        const st = await sharp(Buffer.from(t.getImage())).resize(64, 64).stats()
        const c = st.channels.map((x) => x.mean / 255)
        const lin = (v) => Math.pow(v, 2.2)
        m.setBaseColorTexture(null).setBaseColorFactor([lin(c[0]), lin(c[1]), lin(c[2]), 1])
      }
    }
    await doc.transform(flatten(), prune(), weld())
    let tris = 0
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
    const ratio = Math.min(1, 1100 / Math.max(tris, 1))
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: Number(process.env.ERR ?? 0.08) }), prune(), dedup())
    // Stand it on the ground at the origin; footprint about 24 m.
    const scene = doc.getRoot().listScenes()[0]
    const b = getBounds(scene)
    const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2], h = b.max[1] - b.min[1]
    const k = 24 / Math.max(w, d, h * 0.6)
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2
    for (const n of scene.listChildren()) {
      const p = n.getTranslation(), s = n.getScale()
      n.setScale([s[0] * k, s[1] * k, s[2] * k])
      n.setTranslation([(p[0] - cx) * k, (p[1] - b.min[1]) * k, (p[2] - cz) * k])
    }
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }), prune())
    let after = 0
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) after += (p.getIndices()?.getCount() ?? 0) / 3
    const id = process.env.IDS ? process.env.IDS.split(',')[serial++] : `c${serial++}`
    await io.write(join(OUT, `${id}.glb`), doc)
    index.push({ id, from: name, tris: Math.round(after), size: [+(w * k).toFixed(1), +(h * k).toFixed(1), +(d * k).toFixed(1)] })
    console.log(id, name, Math.round(tris), '->', Math.round(after), 'tris', (w * k).toFixed(1), (h * k).toFixed(1), (d * k).toFixed(1))
  }
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index))
