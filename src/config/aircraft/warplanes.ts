/**
 * Flight models for the Warzone aircraft, built on the F-22 (fighters) and A350 (C-17) models: the same schema, with each type's
 * published mass, wing, engine and g limits. Aerodynamics are estimates tuned for sensible take-off, cruise and landing speeds.
 *
 * GAME WEIGHTS:
 *   f18   14,500 kg  (10.4 t empty + ~3 t fuel + two missiles: a typical landing-to-combat weight)
 *   f35   17,500 kg  (13.3 t empty + ~4 t fuel + internal missiles)
 *   rafale 15,000 kg (10.3 t empty + ~3.7 t fuel + two missiles)
 *   mig23 14,500 kg  (10.2 t empty + ~3.8 t fuel + two missiles)
 *   c17  200,000 kg  (128 t empty + fuel + a typical 40 t load)
 */

import { getAircraft, type AircraftId } from '../aircraftCatalog'
import { A350_CONFIG } from './a350'
import { F22_CONFIG } from './f22'
import { gearSprings, inertiaFromGyration, type AircraftConfig, type TurbofanEngineConfig } from './types'

const DEG = Math.PI / 180

export type Cfg = AircraftConfig & { engine: TurbofanEngineConfig }

export interface FighterSpec {
  id: AircraftId
  mass: number
  wingY: number
  gyration: { roll: number; pitch: number; yaw: number }
  engines: number
  dryEach: number
  wetEach: number
  aero: Partial<Cfg['aero']>
  alphaProtMargin: number
  nz: [number, number]
  maxRollRateDeg: number
  rollBandwidth?: number
  /** Drag of the lowered landing gear and flaps, when the landing needs more than the F-22's. */
  gearCd?: number
  gearTransit: number
}

export function fighter(s: FighterSpec): Cfg {
  const info = getAircraft(s.id)
  const G = info.geometry
  const base = F22_CONFIG
  return {
    ...base,
    id: s.id,
    mass: s.mass,
    inertia: inertiaFromGyration(s.mass, G.wingspan, G.length, s.gyration),
    wingArea: G.wing.area,
    wingSpan: G.wing.span,
    chord: G.wing.meanChord,
    wingY: s.wingY,
    geometry: G,
    vmo: info.speeds.maxOperating,
    mmo: info.speeds.maxMach,
    aero: { ...base.aero, ...s.aero },
    engine: {
      ...base.engine,
      engines: s.engines,
      staticThrust: s.engines * s.dryEach,
      afterburner: { ...base.engine.afterburner!, wetThrust: s.engines * s.wetEach },
    },
    gear: { ...base.gear, transitTime: s.gearTransit, cd: s.gearCd ?? base.gear.cd, ...gearSprings(s.mass, G, 0.12, 0.7) },
    crash: { ...base.crash, hardLandingSinkRate: 4.2 },
    fbw: {
      ...base.fbw!,
      nzMax: s.nz[0],
      nzMin: s.nz[1],
      // Sharper than the airliners' laws: quicker pitch authority and snappier roll for dogfighting and aerobatics.
      maxPitchRateClean: 0.85,
      maxRollRate: s.maxRollRateDeg * 1.2 * DEG,
      rollBandwidth: s.rollBandwidth ?? 8,
      alphaProtMarginDeg: s.alphaProtMargin,
      alphaMaxMarginDeg: s.alphaProtMargin,
    },
    // No thrust vectoring: the nozzles are fixed.
    thrustVector: null,
  }
}

export const F18_MASS = 14_500
export const F18_CONFIG = fighter({
  id: 'f18',
  mass: F18_MASS,
  wingY: -0.3,
  gyration: { roll: 0.27, pitch: 0.34, yaw: 0.45 },
  engines: 2,
  dryEach: 49_000,
  wetEach: 79_000,
  // AR 3.5: a big leading-edge extension keeps it flying to a high angle of attack.
  aero: { clAlpha: 3.4, alphaCritDeg: 32, alphaCritNegDeg: -18, cd0: 0.023, inducedK: 0.13, flapCl: 0.6, flapCd: 0.06, cmAlpha: -0.5, cmElevator: 1.0 },
  alphaProtMargin: -6,
  nz: [7.5, -3],
  maxRollRateDeg: 200,
  gearTransit: 5,
})

export const F35_MASS = 17_500
export const F35_CONFIG = fighter({
  id: 'f35',
  mass: F35_MASS,
  wingY: -0.3,
  gyration: { roll: 0.27, pitch: 0.34, yaw: 0.47 },
  engines: 1,
  dryEach: 128_000,
  wetEach: 191_000,
  aero: { clAlpha: 3.2, alphaCritDeg: 30, alphaCritNegDeg: -18, cd0: 0.021, inducedK: 0.15, flapCl: 0.5, flapCd: 0.05, cmAlpha: -0.4, cmElevator: 0.95 },
  alphaProtMargin: -6,
  nz: [9, -3],
  maxRollRateDeg: 180,
  gearCd: 0.05,
  gearTransit: 5,
})

export const RAFALE_MASS = 15_000
export const RAFALE_CONFIG = fighter({
  id: 'rafale',
  mass: RAFALE_MASS,
  wingY: -0.3,
  gyration: { roll: 0.27, pitch: 0.34, yaw: 0.46 },
  engines: 2,
  dryEach: 50_000,
  wetEach: 75_000,
  // Delta wing with canards: a gentle lift curve but a very high angle of attack before it stalls.
  aero: { clAlpha: 3.0, alphaCritDeg: 30, alphaCritNegDeg: -18, cd0: 0.022, inducedK: 0.14, flapCl: 0.5, flapCd: 0.05, cmAlpha: -0.4, cmElevator: 1.0 },
  alphaProtMargin: -6,
  nz: [9, -3],
  maxRollRateDeg: 220,
  gearCd: 0.05,
  gearTransit: 5,
})

export const MIG23_MASS = 14_500
export const MIG23_CONFIG = fighter({
  id: 'mig23',
  mass: MIG23_MASS,
  wingY: -0.4,
  gyration: { roll: 0.27, pitch: 0.36, yaw: 0.47 },
  engines: 1,
  dryEach: 84_000,
  wetEach: 127_500,
  // Wings swept as modelled: little lift for their area and a lot of drag, so it lands fast.
  aero: { clAlpha: 2.6, alphaCritDeg: 24, alphaCritNegDeg: -14, cd0: 0.026, inducedK: 0.2, flapCl: 0.7, flapCd: 0.07, cmAlpha: -0.7, cmElevator: 1.1, stallBlendDeg: 10 },
  alphaProtMargin: -3,
  nz: [8, -3],
  maxRollRateDeg: 150,
  gearTransit: 6,
})

export const C17_MASS = 200_000
export const C17_CONFIG: Cfg = (() => {
  const info = getAircraft('c17')
  const G = info.geometry
  const base = A350_CONFIG
  return {
    ...base,
    id: 'c17',
    mass: C17_MASS,
    inertia: inertiaFromGyration(C17_MASS, G.wingspan, G.length, { roll: 0.27, pitch: 0.38, yaw: 0.47 }),
    wingArea: G.wing.area,
    wingSpan: G.wing.span,
    chord: G.wing.meanChord,
    wingY: 2.0,
    geometry: G,
    vmo: info.speeds.maxOperating,
    mmo: info.speeds.maxMach,
    // AR 7.6 swept wing with blown flaps: a big flap lift for a slow, steep short-field approach.
    aero: { ...base.aero, clAlpha: 4.9, alphaCritDeg: 16, cd0: 0.021, inducedK: 0.052, flapCl: 1.15, flapCd: 0.09, cmAlpha: -1.4, cmQ: -32 },
    engine: { ...base.engine, engines: 4, staticThrust: 4 * 180_000, maxFanRpm: 3500, reverser: { efficiency: 0.45, maxSpool: 0.95, deployTime: 1.5, maxThrottle: 0.1 } },
    gear: { ...base.gear, transitTime: 10, ...gearSprings(C17_MASS, G, 0.15, 0.7) },
    crash: { ...base.crash, hardLandingSinkRate: 3.8 },
    limits: { maxAngularRate: 3, maxSpeed: 330 },
  }
})()
