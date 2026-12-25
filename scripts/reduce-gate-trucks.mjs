/**
 * The catering and fuel trucks of the gates (public/models/props) are 58,000 and 193,000 triangles (flat-shaded: every face has its own vertices, which stops the
 * usual reduction). Vertices whose normals nearly agree are joined first, then the models are reduced to a fraction. The full models are kept in assets-src/props-full/
 * (not in the repository); run once.
 *
 *   node scripts/reduce-gate-trucks.mjs
 */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { prune, simplify, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready
for (const [name, ratio, error] of [['ground-catering', 0.3, 0.03]]) {
  const full = join(ROOT, 'assets-src', 'props-full', `${name}.glb`)
  if (!existsSync(full)) { console.log('no full copy of', name); continue }
  const doc = await io.read(full)
  await doc.transform(weld({ tolerance: 1e-3, toleranceNormal: 1.0 }), simplify({ simplifier: MeshoptSimplifier, ratio, error }), prune())
  await io.write(join(ROOT, 'public', 'models', 'props', `${name}.glb`), doc)
  let t = 0
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? 0) / 3
  console.log(name, Math.round(t), 'triangles')
}
