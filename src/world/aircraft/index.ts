import type { AircraftId } from '../../config/aircraftCatalog'
import { createF22 } from './f22'
import type { AircraftRig } from './rigTypes'
import { createTrainerRig } from './trainerModel'
import { createWarplane } from './warplaneModel'
import { createA220, createA320, createA350 } from './transport'
import { FLEET_IDS } from '../../config/fleetInfo'

/** Build the model for an aircraft id. Pure three.js; dispose() when replacing it. */
export function createAircraftRig(id: AircraftId, shadows: boolean): AircraftRig {
  switch (id) {
    case 'f22':
      return createF22(shadows)
    case 'a220':
      return createA220(shadows)
    case 'a320':
      return createA320(shadows)
    case 'a350':
      return createA350(shadows)
    // The Global 8000 now uses a Global 7500 model (the same rigid-airframe rig as the warplanes; its old Learjet model was non-commercial).
    case 'global8000':
    case 'f18':
    case 'f35':
    case 'rafale':
    case 'mig23':
    case 'c17':
    case 'seaplane':
    case 'glider':
    case 'perlan':
      return createWarplane(id, shadows)
    default:
      // The extra fleet (config/fleet.json): every one is a baked, rigid model.
      return FLEET_IDS.includes(id) ? createWarplane(id, shadows) : createTrainerRig(shadows)
  }
}
