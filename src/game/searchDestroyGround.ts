import type { DominationMapId } from './domination'

/** The ground height (m) under each Search and Destroy target, in the order strikeSpots lists them. Baked by scripts/bakeSearchDestroyGround.ts. */
export const STRIKE_GROUND_M: Record<DominationMapId, number[]> = {
  land: [237.7, 202.2, 187.8, 158.9, 168, 168.5, 438.1, 542.9, 516.6, 296.1],
  sea: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  city: [22.9, 23.5, 22.5, 21.3, 19.5, 23.4, 22, 20.4, 20.9, 20.1],
  desert: [167.4, 183.5, 203, 186.3, 229.9, 208.9, 167.1, 189.6, 226.5, 185],
  country: [611.3, 244.8, 461.1, 954.2, 524.2, 624.5, 286.1, 673.7, 413.7, 414.5],
  battlefield: [140, 140, 140, 140, 140, 140, 140, 140, 140, 140],
  snow: [173.5, 702.2, 481.3, 343.8, 344.5, 743.4, 358, 430.8, 461, 396],
  red: [250.6, 388.1, 451.1, 302.8, 547.8, 517.5, 557.4, 372.4, 231.9, 781.8],
  island: [182.2, 504.9, 511.1, 64.2, 63.7, 33.4, 104.5, 25.9, 118.4, 61.5],
}
