import type { AircraftId } from '../../config/aircraftCatalog'
import { preloadAirlinerModel } from './airlinerModel'
import { cockpitSpecFor } from './cockpitSpec'
import { preloadGripenModel } from './gripenModel'
import { hasBoeingCockpit, hasHeavyCockpit, preloadHeavyModel } from './heavyModel'

/** Fetch the flight-deck model of an aircraft ahead of the first look into the cockpit. */
export function preloadCockpit(id: AircraftId): void {
  if (cockpitSpecFor(id).style === 'fighter') void preloadGripenModel()
  else if (hasHeavyCockpit(id)) void preloadHeavyModel()
  else if (hasBoeingCockpit(id)) void preloadAirlinerModel()
}
