/**
 * Which map this page (or terrain worker) is running. Each map is a separate world with its own terrain, airports and scenery, chosen when
 * the page loads (`?world=war`, `?world=urban`...); a terrain worker is started from its own entry file that sets `__FLYSIM_WORLD__` first.
 *
 *   main     the island map (default)
 *   war      the Warzone island
 *   urban    a dogfight arena: a city that fills the horizon, no coast
 *   country  a dogfight arena: valleys, ridges and mountains all round
 *   naval    a dogfight arena: open ocean with a carrier group
 *   domination  the Domination land map: rolling country with two military bases (the team spawns) and three airbases to hold
 *   domsea      the Domination sea map: open sea, a carrier for each team, the airbases on small islands
 *   domcity     the Domination city map: a plain covered in towers and blocks
 *   delhi       New Delhi: the real city (OpenStreetMap buildings, built in 3D) and Indira Gandhi International Airport's real runways
 *
 * Everything that differs between them reads these constants.
 */

export type WorldId = 'main' | 'war' | 'urban' | 'country' | 'naval' | 'domination' | 'domsea' | 'domcity' | 'delhi' | 'barcelona'
export const WORLD_IDS: readonly WorldId[] = ['main', 'war', 'urban', 'country', 'naval', 'domination', 'domsea', 'domcity', 'delhi', 'barcelona']

const g = globalThis as { __FLYSIM_WORLD__?: string; location?: { search?: string } }

function detect(): WorldId {
  const fromWorker = g.__FLYSIM_WORLD__
  const fromPage = typeof g.location?.search === 'string' ? new URLSearchParams(g.location.search).get('world') : null
  const id = fromWorker ?? fromPage
  return (WORLD_IDS as readonly (string | null | undefined)[]).includes(id) ? (id as WorldId) : 'main'
}

export const WORLD_ID: WorldId = detect()
export const IS_WAR_WORLD: boolean = WORLD_ID === 'war'
export const IS_MAIN_WORLD: boolean = WORLD_ID === 'main'
/** One of the three dogfight arenas. */
export const IS_ARENA_WORLD: boolean = WORLD_ID === 'urban' || WORLD_ID === 'country' || WORLD_ID === 'naval' || WORLD_ID === 'domination' || WORLD_ID === 'domsea' || WORLD_ID === 'domcity'
