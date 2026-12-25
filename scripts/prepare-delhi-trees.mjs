/**
 * The forest trees of the Delhi map, cut from the author's "low poly tree scene" (public/models/low_poly_tree_scene_free.glb, 54 MB: a scene of 22 trees).
 * Each chosen tree (its trunk and its crown) becomes a small model of its own, reduced to a few hundred triangles, with its textures shrunk. The scene
 * is moved to assets-src/delhi-models/ (not in the repository).
 *
 *   node scripts/prepare-delhi-trees.mjs
 */
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, getBounds, prune, simplify, textureCompress, weld, join as joinPrims } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'assets-src', 'delhi-models')
const OUT = join(ROOT, 'public', 'models', 'delhi')
mkdirSync(SRC, { recursive: true })
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready
const from = join(ROOT, 'public', 'models', 'low_poly_tree_scene_free.glb')
const kept = join(SRC, 'low_poly_tree_scene_free.glb')
if (existsSync(from)) renameSync(from, kept)

// [bark node, crown node] of the trees that are used.
const TREES = [['Object_5348', 'Object_5350'], ['Object_5368', 'Object_5370'], ['Object_5344', 'Object_5346'], ['Object_5372', 'Object_5374']]
for (let t = 0; t < TREES.length; t++) {
  const doc = await io.read(kept)
  const keep = new Set(TREES[t])
  for (const n of doc.getRoot().listNodes()) if (n.getMesh() && !keep.has(n.getName())) n.dispose()
  await doc.transform(flatten(), prune())
  const nodes = doc.getRoot().listNodes().filter((n) => n.getMesh())
  // The foot of the tree at the origin (x, z of the middle of the trunk, y of the ground).
  const b = getBounds(doc.getRoot().listScenes()[0])
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2
  for (const n of doc.getRoot().listScenes()[0].listChildren()) { const p = n.getTranslation(); n.setTranslation([p[0] - cx, p[1] - b.min[1], p[2] - cz]) }
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: t === 0 ? 0.07 : 0.12, error: t === 0 ? 0.9 : 0.6 }), prune(), dedup(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }))
  void nodes; void joinPrims
  await io.write(join(OUT, `forest-${t}.glb`), doc)
  console.log('forest', t, 'height', (b.max[1] - b.min[1]).toFixed(1))
}
