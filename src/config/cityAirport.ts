import { WORLD_ID } from './worldId'
import * as delhi from './delhiAirport'
import * as barcelona from './barcelonaAirport'

/** The runways and the ground height of the city world's airport (the names say VIDP and DELHI for the first city; they are the current city's). */
const c = WORLD_ID === 'barcelona' ? barcelona : delhi
export const DELHI_GROUND_M: number = c.DELHI_GROUND_M
export const VIDP_CENTER = c.VIDP_CENTER
export const VIDP_RUNWAYS = c.VIDP_RUNWAYS
