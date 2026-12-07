/**
 * The light aircraft added with the seaports: a Cessna 172 on floats and two gliders, all built on the trainer's flight model.
 *
 * GAME WEIGHTS: seaplane 1,150 kg (172 with floats), Ballerina glider 300 kg, Perlan 2 900 kg.
 * Floats: water is a surface to land on (gear.waterLanding) and rolls with a low friction; a runway is not (see runwayNeeded).
 * Gliders: no engine (zero thrust and power); long thin wings with a low drag and a gentle stall give a glide of 34:1 and 45:1.
 * Aerodynamics are estimates.
 */

import { getAircraft, type AircraftId } from '../aircraftCatalog'
import { TRAINER_CONFIG } from './trainer'
import { gearSprings, inertiaFromGyration, type AircraftConfig, type GroundSurfaceFriction, type PistonEngineConfig } from './types'

type Cfg = AircraftConfig & { engine: PistonEngineConfig }
const DEG = Math.PI / 180

function from(id: AircraftId, mass: number, over: { aero?: Partial<Cfg['aero']>; engine?: Partial<PistonEngineConfig>; gear?: Partial<Cfg['gear']> }): Cfg {
  const info = getAircraft(id)
  const G = info.geometry
  const base = TRAINER_CONFIG
  return {
    ...base,
    id,
    mass,
    inertia: inertiaFromGyration(mass, G.wingspan, G.length, { roll: 0.27, pitch: 0.33, yaw: 0.45 }),
    wingArea: G.wing.area,
    wingSpan: G.wing.span,
    chord: G.wing.meanChord,
    wingY: 0.9,
    geometry: G,
    vmo: info.speeds.maxOperating,
    mmo: info.speeds.maxMach,
    aero: { ...base.aero, ...over.aero },
    engine: { ...base.engine, ...over.engine },
    gear: { ...base.gear, ...gearSprings(mass, G, 0.05, 0.7), ...over.gear },
    limits: { maxAngularRate: 8, maxSpeed: info.speeds.maxOperating * 2 },
    // Hold the nose where it was left, so neither the floatplane nor the gliders wander in pitch (the trainer's phugoid, with no trim to chase).
    pitchHold: { kTheta: 3.5, kQ: 1.6, kI: 2.5 },
  }
}

const FLOAT_WATER: Record<'paved' | 'grass' | 'water', GroundSurfaceFriction> = {
  // Planing floats on water; dragged on land (a floatplane does not belong there).
  water: { rolling: 0.07, braking: 0.45, lateral: 1.0 },
  paved: { rolling: 0.45, braking: 0.3, lateral: 0.9 },
  grass: { rolling: 0.6, braking: 0.3, lateral: 0.9 },
}

const SEAPLANE_BASE = from('seaplane', 1150, {
  // Game tuning: a fast floatplane (about 300 kt flat out, 200-250 kt cruise): a strong engine and clean floats.
  aero: { cd0: 0.028 },
  engine: { maxPower: 520_000, staticThrust: 13_000, thrustZeroSpeed: 225 },
  gear: { waterLanding: true, surfaces: FLOAT_WATER, steerMaxLowSpeed: 25 * DEG },
})

export const SEAPLANE_CONFIG: typeof SEAPLANE_BASE = { ...SEAPLANE_BASE, pitchHold: { ...SEAPLANE_BASE.pitchHold!, planingPitchDeg: 4 } }

const NO_ENGINE: Partial<PistonEngineConfig> = { maxPower: 0, staticThrust: 0, idlePowerFraction: 0, idleRpm: 0, maxRpm: 1, propDiameter: 0.01 }

export const GLIDER_CONFIG = from('glider', 300, {
  // cm0 trims it to fly hands-off at about 42 m/s (80 kt): a brisk cross-country speed (game tuning), well above its 19 m/s stall.
  aero: { cl0: 0.3, clAlpha: 5.4, alphaCritDeg: 14, cd0: 0.011, inducedK: 0.019, flapCl: 0.5, flapCd: 0.03, cmAlpha: -1.2, cm0: 0.0, cmQ: -28 },
  engine: NO_ENGINE,
})

export const PERLAN_CONFIG = from('perlan', 900, {
  aero: { cl0: 0.35, clAlpha: 5.7, alphaCritDeg: 13, cd0: 0.0085, inducedK: 0.012, flapCl: 0.5, flapCd: 0.03, cmAlpha: -1.2, cm0: 0.08, cmQ: -30, clP: -0.55 },
  engine: NO_ENGINE,
})
