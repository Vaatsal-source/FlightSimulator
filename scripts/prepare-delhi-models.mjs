/**
 * Optimises the glTF models of the Delhi map: the textures resized (1024 px at most) and re-encoded, unused data pruned. The big originals (a 52 MB control
 * tower, a 21 MB building) are kept out of the repository in assets-src/delhi-models/; the game loads the results from public/models/delhi/.
 *
 *   node scripts/prepare-delhi-models.mjs
 */
import { mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'assets-src', 'delhi-models')
const OUT = join(ROOT, 'public', 'models', 'delhi')
mkdirSync(OUT, { recursive: true })
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)

const jobs = [
  ['air_traffic_control_tower.glb', 'tower.glb', 1024],
  ['house_low-poly_v1.02.glb', 'house.glb', 1024],
  ['jetway.glb', 'jetway.glb', 1024],
  ['low_poly_building.glb', 'building.glb', 1024],
  ['low_poly_city_v2.glb', 'city.glb', 1024],
  ['modular_modernist_mediterranean_buildings_kit.glb', 'kit.glb', 1024],
  // The airport kit's free sample (Jawaadalah on CGTrader): a terminal, a tower, a jet bridge and two lights, plain coloured pieces.
  ['kit/Terminal_10.glb', 'kit-terminal.glb', 512],
  ['kit/Tower_07.glb', 'kit-tower.glb', 512],
  ['kit/JetBridge_10.glb', 'kit-jetbridge.glb', 512],
  ['kit/LightAir_06.glb', 'kit-light.glb', 512],
  ['kit/ScatterAir_14.glb', 'kit-scatter.glb', 512],
  // The ground vehicles; the tractor with its carts is 184,000 triangles and is reduced to a tenth.
  ["airport_baggage_tractor__cart_-_free_sample.glb", "tractor.glb", 1024, 0.03],
  ['gpu_aiport_ground_power_unit.glb', 'gpu.glb', 1024],
  ['low_poly_belt_loader.glb', 'beltloader.glb', 512],
]
await MeshoptSimplifier.ready
for (const [from, to, size, ratio] of jobs) {
  const src = join(SRC, from)
  if (!existsSync(src)) {
    console.log('missing', from)
    continue
  }
  const doc = await io.read(src)
  await doc.transform(
    dedup(),
    weld(),
    ...(ratio ? [simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 })] : []),
    textureCompress({ encoder: sharp, resize: [size, size], targetFormat: 'webp' }),
    prune(),
  )
  await io.write(join(OUT, to), doc)
  console.log(to, 'written')
}
