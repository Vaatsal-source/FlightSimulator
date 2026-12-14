// Builds public/models/f22/f22.glb from the Sketchfab download "Lockheed Martin F-22 Raptor" (CC BY 4.0, by andertan)
// kept in assets-src/replacements/f22.glb: the textures are resized and recompressed for the web, and the licence text is written.
// Run: node scripts/prepare-f22.mjs   (needs the dev dependencies `sharp` and `@gltf-transform/*`)
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, textureCompress } from '@gltf-transform/functions'
import sharp from 'sharp'

const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS)
const doc = await io.read('assets-src/replacements/f22.glb')
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [2048, 2048], quality: 86 }))
fs.mkdirSync('public/models/f22', { recursive: true })
await io.write('public/models/f22/f22.glb', doc)
const x = doc.getRoot().getAsset().extras ?? {}
fs.writeFileSync('public/models/f22/LICENSE.txt', `This work is based on "${x.title}" (${x.source}) by ${x.author}, licensed under ${x.license}.\n`)
console.log('wrote public/models/f22/f22.glb', (fs.statSync('public/models/f22/f22.glb').size / 1048576).toFixed(1), 'MB')
