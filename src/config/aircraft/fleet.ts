/**
 * Flight models for the extra fleet (config/fleet.json). Fighters are built like the other Warzone fighters (F-22 schema with each
 * type's mass, thrust and g limits); airliners, turboprops, heavy airliners and military transports start from the A320, A350 or C-17
 * model and take on their own mass, wing, engines, undercarriage and limits. Aerodynamics are estimates tuned for sensible take-off,
 * cruise and landing speeds, like the rest of the fleet.
 */

import { getAircraft, type AircraftId } from '../aircraftCatalog'
import { FLEET, type FleetRecord } from '../fleetInfo'
import { A320_CONFIG } from './a320'
import { A350_CONFIG } from './a350'
import { F35_CONFIG } from './warplanes'
import { F22_CONFIG } from './f22'
import { C17_CONFIG, F18_CONFIG, MIG23_CONFIG, RAFALE_CONFIG, fighter } from './warplanes'
import { gearSprings, inertiaFromGyration, type AircraftConfig, type TurbofanEngineConfig } from './types'

type Cfg = AircraftConfig & { engine: TurbofanEngineConfig }

/**
 * An aircraft of another size keeps the way its template turns: the control and damping moment coefficients are scaled by how much more
 * (or less) inertia each axis has per unit of wing area and arm, so the same stick or rudder input gives the same angular acceleration.
 * Without this a longer, heavier body, with the template's coefficients, answers the controls slowly and the autopilot hunts.
 */
function keepHandling(cfg: Cfg, base: Cfg): Cfg {
  const q = (c: Cfg, axis: 'x' | 'y' | 'z', arm: number) => c.inertia[axis] / (c.wingArea * arm)
  const pitchK = q(cfg, 'x', cfg.chord) / q(base, 'x', base.chord)
  const yawK = q(cfg, 'y', cfg.wingSpan) / q(base, 'y', base.wingSpan)
  const rollK = q(cfg, 'z', cfg.wingSpan) / q(base, 'z', base.wingSpan)
  const a = cfg.aero
  return {
    ...cfg,
    aero: {
      ...a,
      cmAlpha: a.cmAlpha * pitchK,
      cmQ: a.cmQ * pitchK,
      cmElevator: a.cmElevator * pitchK,
      clBeta: a.clBeta * rollK,
      clP: a.clP * rollK,
      clR: a.clR * rollK,
      clAileron: a.clAileron * rollK,
      cnBeta: a.cnBeta * yawK,
      cnP: a.cnP * yawK,
      cnR: a.cnR * yawK,
      cnAileron: a.cnAileron * yawK,
      cnRudder: a.cnRudder * yawK,
    },
  }
}

/** The aerodynamic sets a fighter can start from (each is an existing fighter's, tuned for its wing). */
const FIGHTER_AERO: Record<string, Partial<Cfg['aero']>> = {
  f18: F18_CONFIG.aero,
  rafale: RAFALE_CONFIG.aero,
  mig23: MIG23_CONFIG.aero,
  // The faceted wing of a stealth attack aircraft: draggy, little lift for its size, a low angle of attack limit.
  f117: { ...F35_CONFIG.aero, clAlpha: 2.5, alphaCritDeg: 22, alphaCritNegDeg: -14, cd0: 0.032, inducedK: 0.11, flapCl: 0.5, flapCd: 0.05, cmAlpha: -0.5 },
}

function fighterConfig(f: FleetRecord): Cfg {
  return keepHandling(fighter({
    id: f.id,
    mass: f.mass,
    wingY: -0.3,
    gyration: { roll: 0.27, pitch: 0.34, yaw: 0.46 },
    engines: f.engines,
    dryEach: f.dry,
    wetEach: f.wet,
    aero: FIGHTER_AERO[f.aero] ?? F18_CONFIG.aero,
    alphaProtMargin: f.id === 'f117' ? -3 : -6,
    nz: f.nz,
    maxRollRateDeg: f.roll,
    gearCd: 0.05,
    gearTransit: f.gearTransit ?? 5,
  }), F22_CONFIG)
}

const BASES: Record<string, Cfg> = { a320: A320_CONFIG as Cfg, a350: A350_CONFIG as Cfg, c17: C17_CONFIG }

function transportConfig(f: FleetRecord): Cfg {
  const info = getAircraft(f.id)
  const G = info.geometry
  const base = BASES[f.aero] ?? A320_CONFIG
  const turboprop = f.cls === 'turboprop' || f.id === 'c130'
  return keepHandling({
    ...base,
    id: f.id,
    mass: f.mass,
    inertia: inertiaFromGyration(f.mass, G.wingspan, G.length, { roll: 0.27, pitch: 0.38, yaw: 0.47 }),
    wingArea: G.wing.area,
    wingSpan: G.wing.span,
    chord: G.wing.meanChord,
    wingY: f.wingY ?? base.wingY,
    geometry: G,
    vmo: info.speeds.maxOperating,
    mmo: info.speeds.maxMach,
    // A turboprop's wing sits in the propwash: more lift at low speed from the flaps, and the props add drag.
    aero: turboprop ? { ...base.aero, clAlpha: 5.2, cd0: base.aero.cd0 + 0.006, flapCl: 1.15, flapCd: 0.09 } : base.aero,
    engine: { ...base.engine, engines: f.engines, staticThrust: f.engines * f.dry },
    gear: { ...base.gear, transitTime: f.gearTransit ?? base.gear.transitTime, ...gearSprings(f.mass, G, 0.12, 0.7) },
    crash: { ...base.crash, hardLandingSinkRate: f.cls === 'heavy' || f.cls === 'transport' ? 3.6 : 3.5 },
    limits: { maxAngularRate: 3, maxSpeed: Math.round(f.vmax * 1.9) },
  }, base)
}

export const FLEET_CONFIGS: Partial<Record<AircraftId, AircraftConfig>> = Object.fromEntries(
  FLEET.map((f) => [f.id, f.cls === 'fighter' ? fighterConfig(f) : transportConfig(f)]),
)
