import { WORLD_ID } from './worldId'

/**
 * How big the airliners are drawn in the Delhi map, against their real size. Beside the real terminals and a real runway an A380 looks like a toy
 * model's opposite (too big for the stands and the sky), so every large aircraft there is drawn at this scale: the player's, the parked ones and the traffic.
 * Only what is seen changes (the flight model is the real one).
 */
export const DELHI_AIRCRAFT_SCALE = 0.55

/** The drawing scale of an aircraft of this wingspan (m): 1 everywhere but the Delhi map, and for the small aircraft there. */
export const visualScaleFor = (wingspan: number): number => (WORLD_ID === 'delhi' && wingspan > 25 ? DELHI_AIRCRAFT_SCALE : 1)
