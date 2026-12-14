/**
 * Prints the ground height under each Search and Destroy target of one Domination map.
 * Usage: npx tsx scripts/bakeSearchDestroyGround.ts land|sea|city   (run once per map: the terrain module is fixed per process)
 * Paste the three lists into src/game/searchDestroyGround.ts.
 */
const map = process.argv[2] as 'land' | 'sea' | 'city'
const world = { land: 'domination', sea: 'domsea', city: 'domcity' }[map]
;(globalThis as { __FLYSIM_WORLD__?: string }).__FLYSIM_WORLD__ = world
const { strikeSpots } = await import('../src/game/searchDestroy')
const { getTerrainSampler } = await import('../src/world/terrain/terrainSampler')
const t = getTerrainSampler()
console.log(JSON.stringify(strikeSpots(map).map((s) => Math.round(Math.max(0, t.heightAt(s.x, s.z)) * 10) / 10)))
