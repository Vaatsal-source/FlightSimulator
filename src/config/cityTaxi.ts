import { WORLD_ID } from './worldId'
import * as delhi from './delhiTaxi'
import * as barcelona from './barcelonaTaxi'

/** The taxiways, stands, parking positions, bridges and boundary of the city world's airport (VIDP_ in the names for the first city; they are the current city's). */
const c = WORLD_ID === 'barcelona' ? barcelona : delhi
export const VIDP_TAXI_NODES: readonly number[] = c.VIDP_TAXI_NODES
export const VIDP_TAXI_EDGES: readonly number[] = c.VIDP_TAXI_EDGES
export const VIDP_STANDS: typeof delhi.VIDP_STANDS = c.VIDP_STANDS
export const VIDP_PARKING: typeof delhi.VIDP_PARKING = c.VIDP_PARKING
export const VIDP_BRIDGES: typeof delhi.VIDP_BRIDGES = c.VIDP_BRIDGES
export const VIDP_BOUNDARY: typeof delhi.VIDP_BOUNDARY = c.VIDP_BOUNDARY
