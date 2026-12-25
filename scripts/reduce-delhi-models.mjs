/**
 * The models that are drawn many times over (a jet bridge at each of ~100 gates, a tractor and a power unit at each stand) are reduced to a fraction of
 * their triangles: from the air they are a few pixels, and instanced 100 times they were most of the frame (5 million triangles). The full models are
 * kept in assets-src/delhi-models/full/ (not in the repository); run once.
 *
 *   node scripts/reduce-delhi-models.mjs
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { prune, simplify, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public', 'models', 'delhi')
const FULL = join(ROOT, 'assets-src', 'delhi-models', 'full')
mkdirSync(FULL, { recursive: true })
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready
for (const [name, ratio, err] of [['jetway', 0.12, 0.15], ['tractor', 0.05, 0.6], ['gpu', 0.25, 0.05]]) {
  const file = join(OUT, `${name}.glb`)
  const backup = join(FULL, `${name}.glb`)
  if (existsSync(backup)) { console.log(name, 'already reduced'); continue }
  copyFileSync(file, backup)
  const doc = await io.read(backup)
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: err }), prune())
  await io.write(file, doc)
  console.log(name, 'reduced')
}
