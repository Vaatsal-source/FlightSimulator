import { WORLD_ID } from './worldId'

/**
 * The real-city maps: New Delhi and Barcelona. Each is a world of its own (chosen when the page loads, `?world=delhi` or `?world=barcelona`) with the same
 * kind of data (scripts/delhi builds either from OpenStreetMap: CITY=delhi or CITY=barcelona): a level plain at the airport's height, the buildings and the
 * ground in 1 km tiles, the airport's runways, taxiways and stands. The code that draws and flies them is one, and reads which city it is from here.
 */
export const IS_CITY_WORLD: boolean = WORLD_ID === 'delhi' || WORLD_ID === 'barcelona'
export const IS_BARCELONA: boolean = WORLD_ID === 'barcelona'
/** The folder of the city's data (public/<dir>/: the tiles, the map, the aerial picture). */
export const CITY_DIR: string = IS_BARCELONA ? 'barcelona' : 'delhi'
/** The id and the ICAO code of the city's airport. */
export const CITY_AIRPORT_ID: string = IS_BARCELONA ? 'lebl' : 'vidp'
export const CITY_AIRPORT_CODE: string = IS_BARCELONA ? 'LEBL' : 'VIDP'
export const CITY_AIRPORT_NAME: string = IS_BARCELONA ? 'Barcelona-El Prat' : 'Indira Gandhi International'
