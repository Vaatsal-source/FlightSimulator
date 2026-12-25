/**
 * The terminal's extra models of the Delhi map: the concrete pillar (a 1,000,000-triangle scan: the column is cut out of it, reduced to a few thousand
 * triangles and whitened), the boundary wall, the light pole, and the normal map of the antique glass pane (baked from its 368,000-triangle surface by
 * rendering it from above). The originals are moved to assets-src/delhi-models/ (not in the repository).
 *
 *   node scripts/prepare-delhi-extras.mjs
 */
import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { center, clearNodeTransform, compactPrimitive, dedup, flatten, join as joinPrims, prune, simplify, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'assets-src', 'delhi-models')
const OUT = join(ROOT, 'public', 'models', 'delhi')
mkdirSync(SRC, { recursive: true })
mkdirSync(OUT, { recursive: true })
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready

// The files the author dropped into public/ go to the source folder.
for (const f of ['decorative_concrete_wall.glb', 'light_pole.glb', 'antique_glass_textured_pane.glb']) {
  const from = join(ROOT, 'public', f)
  if (existsSync(from)) renameSync(from, join(SRC, f))
}

// The light pole and the wall: the textures at 1024 (512).
for (const [from, to, size] of [['light_pole.glb', 'lamp.glb', 512], ['decorative_concrete_wall.glb', 'wall.glb', 1024]]) {
  const doc = await io.read(join(SRC, from))
  await doc.transform(dedup(), weld(), textureCompress({ encoder: sharp, resize: [size, size], targetFormat: 'webp' }), prune())
  await io.write(join(OUT, to), doc)
  console.log(to)
}

// The glass pane's normal map: the rendered normals (a gentle waviness) with the tilt exaggerated, 512 px.
{
  const bake = join(SRC, 'glass-normal-bake.png')
  if (existsSync(bake)) {
    const raw = await sharp(bake).extract({ left: 0, top: 0, width: 760, height: 704 }).resize(512, 512).raw().toBuffer({ resolveWithObject: true })
    const d = raw.data
    const ch = raw.info.channels
    // Mean tilt removed, the rest amplified.
    let mx = 0, my = 0
    const n = d.length / ch
    for (let i = 0; i < n; i++) { mx += d[i * ch]; my += d[i * ch + 1] }
    mx /= n
    my /= n
    for (let i = 0; i < n; i++) {
      d[i * ch] = Math.max(0, Math.min(255, 128 + (d[i * ch] - mx) * 9))
      d[i * ch + 1] = Math.max(0, Math.min(255, 128 + (d[i * ch + 1] - my) * 9))
      d[i * ch + 2] = 255
    }
    await sharp(d, { raw: raw.info }).webp({ quality: 88 }).toFile(join(ROOT, 'public', 'tex', 'glass_n.webp'))
    console.log('glass_n.webp')
  }
}

// The terminal's front: the window-wall module (a glass frontage with the lounge behind it), reduced to about half its triangles. The others of the
// interior set (the departure hall, the gate lounge, the check-in desks, the baggage belt, the security lanes) are moved out of public/ with it.
{
  const dir = join(SRC, 'interior')
  mkdirSync(dir, { recursive: true })
  for (const f of ['airport-baggage-belt', 'airport-check-in-desks', 'airport-departure-hall', 'airport-gate-lounge', 'airport-security-lanes', 'airport-window-wall']) {
    const from = join(ROOT, 'public', 'models', `${f}.glb`)
    if (existsSync(from)) renameSync(from, join(dir, `${f}.glb`))
  }
  const doc = await io.read(join(dir, 'airport-window-wall.glb'))
  await doc.transform(dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.01 }), textureCompress({ encoder: sharp, resize: [512, 512], targetFormat: 'webp' }), prune())
  await io.write(join(OUT, 'window-wall.glb'), doc)
  console.log('window-wall.glb')
}

// The glass facade (ambientCG "Facade001", a curtain wall of 15 x 10 panes): colour brightened a little towards blue, the normal and roughness maps, 1024 px.
{
  const dirIn = join(ROOT, 'public', 'models', 'Facade001_2K-JPG')
  const dirSrc = join(SRC, 'Facade001_2K-JPG')
  if (existsSync(dirIn)) renameSync(dirIn, dirSrc)
  const p = (k) => join(dirSrc, `Facade001_2K-JPG_${k}.jpg`)
  if (existsSync(p('Color'))) {
    await sharp(p('Color')).resize(1024, 1024).modulate({ brightness: 1.9, saturation: 1.15 }).webp({ quality: 86 }).toFile(join(ROOT, 'public', 'tex', 'glassf_c.webp'))
    await sharp(p('NormalGL')).resize(1024, 1024).webp({ quality: 88 }).toFile(join(ROOT, 'public', 'tex', 'glassf_n.webp'))
    await sharp(p('Roughness')).resize(512, 512).greyscale().webp({ quality: 85 }).toFile(join(ROOT, 'public', 'tex', 'glassf_r.webp'))
    console.log('glassf_*.webp')
  }
}
