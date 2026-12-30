// Builds public/models/aircraft/pilot.glb, the fighter pilot seen in the cockpit, from "Tantalus Pilot (rigged)" by tegnemaskin (CC BY 4.0) in
// assets-src/pilot: the suit, gloves and boots on their skeleton. The head (helmet, visor, face, eyes, hood) is taken out, as it would sit in the
// camera; the suit is dyed dark green (the zips and badges keep their colours) and the textures are resized.
// Run: node scripts/prepare-pilot.mjs
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, textureCompress } from '@gltf-transform/functions'
import sharp from 'sharp'

const SRC = 'assets-src/pilot/tantalus_pilot_rigged.glb'
const OUT = 'public/models/aircraft/pilot.glb'
/** The file's mesh nodes by what they are. */
const DROP = ['Object_9', 'Object_11', 'Object_15', 'Object_17', 'Object_21'] // eyes, face, helmet, hood, visor
const DYE = ['Object_19'] // suit
const GREEN = [38, 58, 34]

const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(SRC)
const root = doc.getRoot()
for (const n of root.listNodes()) if (DROP.includes(n.getName())) n.dispose()
for (const a of root.listAnimations()) a.dispose()

const atlas = root.listNodes().find((n) => n.getName() === DYE[0]).getMesh().listPrimitives()[0].getMaterial()
const { data, info } = await sharp(atlas.getBaseColorTexture().getImage()).resize(1024, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true })
for (let i = 0; i < data.length; i += 3) {
  const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
  if (Math.max(r, g, b) - Math.min(r, g, b) > 45) continue
  // Cloth: the green, shaded by how light the original was.
  const k = 0.7 + ((0.3 * r + 0.6 * g + 0.1 * b) / 255) * 1.8
  for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, Math.round(GREEN[c] * k))
}
const dyed = doc.createTexture('suit-green').setMimeType('image/png').setImage(await sharp(data, { raw: info }).png().toBuffer())
const cloth = atlas.clone().setName('suit-green').setBaseColorTexture(dyed).setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(0.85)
for (const n of root.listNodes()) if (DYE.includes(n.getName())) for (const p of n.getMesh().listPrimitives()) p.setMaterial(cloth)

await doc.transform(prune(), dedup(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }))
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(OUT, doc)
const x = root.getAsset().extras ?? {}
fs.writeFileSync('public/models/aircraft/LICENSE-pilot.txt', `This work is based on "Tantalus Pilot (rigged)" (https://sketchfab.com/3d-models/tantalus-pilot-rigged-7c02e58adc654904a686095dee29c362) by tegnemaskin, licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/). Changes: head removed, suit dyed green, textures resized.\n`)
console.log((fs.statSync(OUT).size / 1048576).toFixed(1) + ' MB', x.license ?? '')
