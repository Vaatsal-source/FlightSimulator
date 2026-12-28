/**
 * Downloads the OpenStreetMap data of the New Delhi map from the public Overpass API (no account or key needed): the buildings (in 5 km squares), and
 * the airport's runways, taxiways, aprons, terminals and stands. The raw files go to assets-src/delhi/osm/ (not in the repository); build-delhi.mjs turns them
 * into the game's compact tiles. Data (c) OpenStreetMap contributors, ODbL.
 *
 *   node scripts/delhi/fetch-osm.mjs
 */
import { mkdirSync, existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CITY } from './cities.mjs'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets-src', CITY.dir, 'osm')
mkdirSync(OUT, { recursive: true })

/** Indira Gandhi International Airport (VIDP), the map's origin. */
export const ORIGIN = CITY.origin
const RADIUS_KM = 10
const dLat = RADIUS_KM / 111.32
const dLon = RADIUS_KM / (111.32 * Math.cos((ORIGIN.lat * Math.PI) / 180))
const N = 4 // 4 x 4 squares of 5 km
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']

async function query(q, tries = 6) {
  for (let t = 0; t < tries; t++) {
    const url = ENDPOINTS[t % ENDPOINTS.length]
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'skybound-flightsim-data-script/0.1 (map data for a flight simulator)', Accept: '*/*', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) })
      if (res.ok) return await res.text()
      console.log(`  ${url} -> ${res.status}, retrying`)
    } catch (e) {
      console.log(`  ${url} -> ${e.message}, retrying`)
    }
    await new Promise((r) => setTimeout(r, 6000 * (t + 1)))
  }
  throw new Error('Overpass kept failing')
}

async function save(name, q) {
  const file = join(OUT, name)
  if (existsSync(file)) return console.log('have', name)
  console.log('fetching', name)
  const text = await query(q)
  writeFileSync(file, text)
  console.log('  saved', name, Math.round(text.length / 1024) + ' KB')
}

const s = ORIGIN.lat - dLat, w = ORIGIN.lon - dLon
const stepLat = (2 * dLat) / N, stepLon = (2 * dLon) / N
// The airport first (a box of 12 x 8 km round it), then the buildings.
const ab = `${ORIGIN.lat - 0.05},${ORIGIN.lon - 0.08},${ORIGIN.lat + 0.05},${ORIGIN.lon + 0.08}`
await save('airport.json', `[out:json][timeout:120];(way["aeroway"](${ab});node["aeroway"~"gate|parking_position|helipad|holding_position"](${ab}););out geom tags;`)
for (let i = 0; i < N; i++) {
  for (let j = 0; j < N; j++) {
    const box = [s + i * stepLat, w + j * stepLon, s + (i + 1) * stepLat, w + (j + 1) * stepLon].map((v) => v.toFixed(6)).join(',')
    await save(`buildings-${i}-${j}.json`, `[out:json][timeout:180][maxsize:1073741824];(way["building"](${box});way["building:part"](${box}););out geom tags;`)
    await new Promise((r) => setTimeout(r, 3000))
  }
}
console.log('done')

// ------------------------------------------------------------------ roads and land cover (a second pass)
for (let i = 0; i < N; i++) {
  for (let j = 0; j < N; j++) {
    const box = [s + i * stepLat, w + j * stepLon, s + (i + 1) * stepLat, w + (j + 1) * stepLon].map((v) => v.toFixed(6)).join(',')
    await save(
      `ground-${i}-${j}.json`,
      `[out:json][timeout:180][maxsize:1073741824];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](${box});way["landuse"~"^(forest|grass|meadow|farmland|residential|commercial|industrial|retail|cemetery|recreation_ground|village_green|orchard|military|railway|construction|brownfield|greenfield|farmyard)$"](${box});way["natural"~"^(wood|water|scrub|grassland|wetland|sand|bare_rock)$"](${box});way["leisure"~"^(park|garden|golf_course|pitch|playground|stadium|sports_centre|nature_reserve)$"](${box});way["waterway"~"^(river|canal|stream|drain)$"](${box});way["railway"~"^(rail|metro|light_rail|subway)$"](${box}););out geom tags;`,
    )
    await new Promise((r) => setTimeout(r, 3000))
  }
}
console.log('ground done')
