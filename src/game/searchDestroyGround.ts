import type { DominationMapId } from './domination'

/** The ground height (m) under each Search and Destroy target, in the order strikeSpots lists them. Baked by scripts/bakeSearchDestroyGround.ts. */
export const STRIKE_GROUND_M: Record<DominationMapId, number[]> = {
  land: [237.7, 202.2, 187.8, 158.9, 168, 168.5, 438.1, 542.9, 516.6, 296.1],
  sea: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  city: [22.9, 23.5, 22.5, 21.3, 19.5, 23.4, 22, 20.4, 20.9, 20.1],
}
