/**
 * The map of New Delhi, in the style of OpenStreetMap, drawn from the downloaded OpenStreetMap data (fetch-osm.mjs) as one picture,
 * public/delhi/map.webp: 24 km square, centred on the airport's reference point (the game's origin), north up. The in-game map and the minimap lay it
 * under their markers. (c) OpenStreetMap contributors, ODbL.
 *
 *   node scripts/delhi/build-map.mjs
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CITY } from './cities.mjs'
import { createRequire } from 'node:module'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const sharp = createRequire(join(ROOT, 'package.json'))('sharp')
const IN = join(ROOT, 'assets-src', CITY.dir, 'osm')
const ORIGIN = CITY.origin
const M_LAT = 110574
const M_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)
const HALF = 12000
const PX = 4096
const P = (p) => [Math.round((p.lon - ORIGIN.lon) * M_LON), Math.round(-(p.lat - ORIGIN.lat) * M_LAT)]
const path = (pts, close) => 'M' + pts.map((p) => p.join(' ')).join('L') + (close ? 'Z' : '')

const layers = { land: [], water: [], apron: [], buildings: [], terminals: [], casing: [], roads: [], rails: [], taxi: [], runways: [] }
const LAND = { residential: '#e0dfdf', commercial: '#f2dad9', retail: '#ffd6d1', industrial: '#ebdbe8', military: '#e5ddd5', cemetery: '#aacbaf', farmland: '#eef0d5', farmyard: '#eed9c4', grass: '#cdebb0', meadow: '#cdebb0', greenfield: '#cdebb0', recreation_ground: '#dffce2', village_green: '#cdebb0', forest: '#add19e', orchard: '#aedfa3', construction: '#c7c7b4', brownfield: '#c7c7b4', railway: '#e8ddd2' }
const ROAD = {
  motorway: ['#e892a2', 64], trunk: ['#f9b29c', 56], primary: ['#fcd6a4', 44], secondary: ['#f7fabf', 36], tertiary: ['#ffffff', 28],
  unclassified: ['#ffffff', 22], residential: ['#ffffff', 18], living_street: ['#ededed', 14], service: ['#ffffff', 10],
  motorway_link: ['#e892a2', 28], trunk_link: ['#f9b29c', 28], primary_link: ['#fcd6a4', 24], secondary_link: ['#f7fabf', 22], tertiary_link: ['#ffffff', 18],
}
const files = readdirSync(IN)
const seen = new Set()
for (const f of files.filter((n) => n.startsWith('ground-') || n === 'airport.json')) {
  for (const e of JSON.parse(readFileSync(join(IN, f), 'utf8')).elements) {
    if (e.type !== 'way' || !e.geometry || seen.has(e.id)) continue
    seen.add(e.id)
    const t = e.tags ?? {}
    const pts = e.geometry.map(P)
    const closed = pts.length > 3 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]
    if (t.aeroway === 'runway') layers.runways.push(`<path d="${path(pts)}" fill="none" stroke="#bbbbcc" stroke-width="60" stroke-linecap="butt"/>`)
    else if (t.aeroway === 'taxiway' || t.aeroway === 'taxilane') layers.taxi.push(`<path d="${path(pts)}" fill="none" stroke="#bbbbcc" stroke-width="26"/>`)
    else if (t.aeroway === 'apron' && closed) layers.apron.push(`<path d="${path(pts, true)}" fill="#dadae0" stroke="#bbbbcc" stroke-width="3"/>`)
    else if (t.aeroway === 'terminal' && closed) layers.terminals.push(`<path d="${path(pts, true)}" fill="#c8b8a8" stroke="#9c8c7c" stroke-width="3"/>`)
    else if (t.highway && ROAD[t.highway]) {
      const [col, w] = ROAD[t.highway]
      layers.casing.push(`<path d="${path(pts)}" fill="none" stroke="#b9a89a" stroke-width="${w + 8}" stroke-linecap="round" stroke-linejoin="round"/>`)
      layers.roads.push(`<path d="${path(pts)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`)
    } else if (t.waterway) layers.water.push(`<path d="${path(pts)}" fill="none" stroke="#aad3df" stroke-width="${t.waterway === 'river' ? 60 : t.waterway === 'canal' ? 26 : 12}"/>`)
    else if (t.railway && !closed) layers.rails.push(`<path d="${path(pts)}" fill="none" stroke="#8a8a8a" stroke-width="12"/><path d="${path(pts)}" fill="none" stroke="#ffffff" stroke-width="7" stroke-dasharray="40 40"/>`)
    else if (closed) {
      const col = t.natural === 'water' || t.natural === 'wetland' ? '#aad3df' : t.natural === 'wood' || t.natural === 'scrub' ? '#add19e' : t.leisure ? '#cdebb0' : LAND[t.landuse]
      if (col) (col === '#aad3df' ? layers.water : layers.land).push(`<path d="${path(pts, true)}" fill="${col}"/>`)
    }
  }
}
let nb = 0
for (const f of files.filter((n) => n.startsWith('buildings-'))) {
  for (const e of JSON.parse(readFileSync(join(IN, f), 'utf8')).elements) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 4 || !e.tags?.building || seen.has(e.id)) continue
    seen.add(e.id)
    nb++
    layers.buildings.push(`<path d="${path(e.geometry.map(P), true)}" fill="#d9d0c9"/>`)
  }
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PX}" height="${PX}" viewBox="${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}"><rect x="${-HALF}" y="${-HALF}" width="${2 * HALF}" height="${2 * HALF}" fill="#f2efe9"/>${[
  layers.land, layers.water, layers.apron, layers.rails, layers.casing, layers.roads, layers.taxi, layers.runways, layers.buildings, layers.terminals,
]
  .map((l) => l.join(''))
  .join('')}</svg>`
console.log('svg', Math.round(svg.length / 1e6) + ' MB', 'buildings', nb)
await sharp(Buffer.from(svg), { limitInputPixels: false }).webp({ quality: 82 }).toFile(join(ROOT, 'public', CITY.dir, 'map.webp'))
console.log('done')
