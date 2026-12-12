/**
 * Which flight deck each aircraft gets. The deck is built around the pilot's
 * eye point (config/aircraftCatalog), so everything here is eye-relative.
 */

import { isFighter, type AircraftId } from '../../config/aircraftCatalog'

export type CockpitStyle = 'light' | 'airliner' | 'fighter'
export type ControlKind = 'yoke' | 'sidestick' | 'centrestick'

export interface CockpitSpec {
  style: CockpitStyle
  control: ControlKind
}

const SPECS: Partial<Record<AircraftId, CockpitSpec>> = {
  trainer: { style: 'light', control: 'yoke' },
  f22: { style: 'fighter', control: 'centrestick' },
  a220: { style: 'airliner', control: 'sidestick' },
  a320: { style: 'airliner', control: 'sidestick' },
  a350: { style: 'airliner', control: 'sidestick' },
  global8000: { style: 'airliner', control: 'yoke' },
  f18: { style: 'fighter', control: 'centrestick' },
  f35: { style: 'fighter', control: 'centrestick' },
  rafale: { style: 'fighter', control: 'centrestick' },
  mig23: { style: 'fighter', control: 'centrestick' },
  c17: { style: 'airliner', control: 'yoke' },
  seaplane: { style: 'light', control: 'yoke' },
  glider: { style: 'light', control: 'centrestick' },
  perlan: { style: 'light', control: 'centrestick' },
}

/** The extra fleet: fighters get the fighter deck with a centre stick; the Airbus types a sidestick, the rest a yoke. */
const SIDESTICK: readonly AircraftId[] = ['a321', 'a321neo', 'a330', 'a380']

export function cockpitSpecFor(id: AircraftId): CockpitSpec {
  const own = SPECS[id]
  if (own) return own
  if (isFighter(id)) return { style: 'fighter', control: 'centrestick' }
  return { style: 'airliner', control: SIDESTICK.includes(id) ? 'sidestick' : 'yoke' }
}

/** Screen size (px) of each live texture. */
export const TEXTURE_SIZE = {
  pfd: { w: 512, h: 512 },
  eicas: { w: 512, h: 256 },
  mcp: { w: 768, h: 96 },
  gauges: { w: 1024, h: 680 },
  hud: { w: 512, h: 512 },
  mfd: { w: 256, h: 256 },
  eng: { w: 512, h: 256 },
  stby: { w: 640, h: 320 },
} as const
