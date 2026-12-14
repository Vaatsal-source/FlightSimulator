/**
 * Where each flight starts, for the chosen airport, runway end and aircraft.
 * Free Flight and Take-off start lined up on the runway; the Landing
 * Challenge starts on a 3 degree final to it; the Ring Course is fixed.
 */

import { getAircraft, type AircraftId } from '../config/aircraftCatalog'
import { HOME_AIRPORT_ID } from '../config/airports'
import { CATAPULT } from '../config/carrier'
import { SPAWNS } from '../config/world'
import type { SpawnState } from '../simulation/types'
import { GLIDE_SLOPE_DEG, getRunwayEnd, headingVector } from './airportGeometry'
import { gateStandSpawn } from './groundOps'
import { techniqueFor } from './technique'
import type { GameMode } from './types'

export interface FlightPlace {
  airportId: string
  /** Runway end designator, e.g. "36". */
  runwayEnd: string
}

export const HOME_PLACE: FlightPlace = { airportId: HOME_AIRPORT_ID, runwayEnd: '36' }

/** Distance down the runway from the threshold where take-offs start (m). */
const LINEUP_OFFSET = 60
/** Distance before the threshold where the landing approach starts (m). */
const FINAL_DISTANCE = 3200

/**
 * Runway (m) left ahead of the multiplayer start on a runway `length` long:
 * half of it, or the aircraft's `minRunway` when it needs more (the airliners),
 * but never further back than the normal line-up.
 */
/** How far behind the pilot in front each grid slot stands on a shared runway (m). */
export const GRID_SLOT_M = 45

export function multiplayerRunwayAhead(length: number, aircraftId: AircraftId): number {
  return Math.min(Math.max(length / 2, getAircraft(aircraftId).minRunway), length - LINEUP_OFFSET)
}

/**
 * `spawn` moved to the multiplayer start on the chosen runway: on the
 * centreline, facing the chosen end, with `multiplayerRunwayAhead` metres
 * ahead. That is the middle of the runway unless the aircraft needs more.
 */
export function atMultiplayerStart(spawn: SpawnState, place: FlightPlace, aircraftId: AircraftId, slot = 0): SpawnState {
  const end = getRunwayEnd(place.airportId, place.runwayEnd)
  if (end.airport.class === 'carrier') {
    // A carrier: every pilot starts on a catapult, three tracks side by side (the next row of three further back).
    const h = (end.headingDeg * Math.PI) / 180
    const left = { x: -Math.cos(h), z: -Math.sin(h) }
    const fwd = headingVector(end.headingDeg)
    const lane = [0, 18, -18][slot % 3]
    const back = Math.floor(slot / 3) * 55
    return { ...spawn, position: { x: spawn.position.x + left.x * lane - fwd.x * back, y: spawn.position.y, z: spawn.position.z + left.z * lane - fwd.z * back } }
  }
  const { cx, cz } = end.runway.rect
  const half = end.runway.def.length / 2
  const d = headingVector(end.headingDeg)
  // Negative: back from the middle, towards the threshold.
  // A race lines everyone up on one runway: each pilot a grid slot further back than the one in front.
  const along = Math.max(-half + 80, half - multiplayerRunwayAhead(end.runway.def.length, aircraftId) - slot * GRID_SLOT_M)
  return {
    ...spawn,
    position: { x: cx + d.x * along, y: end.airport.elevation, z: cz + d.z * along },
    headingDeg: end.headingDeg,
  }
}

export function spawnFor(mode: GameMode, place: FlightPlace, aircraftId: AircraftId = 'trainer'): SpawnState {
  // Lessons fly the matching exercise at the aircraft's own lesson airport.
  if (mode === 'lessonTakeoff') return spawnFor('takeoff', techniqueFor(aircraftId).lessonPlace, aircraftId)
  if (mode === 'lessonLanding') return spawnFor('landing', techniqueFor(aircraftId).lessonPlace, aircraftId)
  // The circuit starts like the take-off lesson: lined up on the lesson runway.
  if (mode === 'lessonCircuit') return spawnFor('takeoff', techniqueFor(aircraftId).lessonPlace, aircraftId)
  const ac = getAircraft(aircraftId)
  const jet = ac.engineKind !== 'piston'
  if (mode === 'rings') {
    // Jets fly the course clean and faster; the trainer keeps its original spawn.
    if (!jet) return SPAWNS.rings
    return { ...SPAWNS.rings, airspeed: Math.max(ac.speeds.approach * 1.6, 100), throttle: 0.6, gearUp: true }
  }
  if (mode === 'arrival') return spawnFor('landing', place, aircraftId)
  if (mode === 'gate') return gateStandSpawn(place, aircraftId)
  const end = getRunwayEnd(place.airportId, place.runwayEnd)
  const d = headingVector(end.headingDeg)
  // A glider has no engine to take off with: it starts high over the field, as if released from its tow.
  if (ac.glider && (mode === 'freeFlight' || mode === 'job')) {
    return {
      ...SPAWNS.freeFlight,
      position: { x: end.threshold.x + d.x * 600, y: end.airport.elevation + (aircraftId === 'perlan' ? 5500 : 1400), z: end.threshold.z + d.z * 600 },
      headingDeg: end.headingDeg,
      pitchDeg: 0,
      airspeed: aircraftId === 'glider' ? 45 : ac.speeds.approach * 1.15,
      throttle: 0,
      flaps: 0,
      onGround: false,
      engineRunning: false,
    }
  }
  if (mode === 'landing') {
    const toAim = FINAL_DISTANCE + Math.hypot(end.aimPoint.x - end.threshold.x, end.aimPoint.z - end.threshold.z)
    return {
      ...SPAWNS.landing,
      // Fly-by-wire jets read pitchDeg as the flight-path angle, so they start
      // established on the glide path; the trainer keeps a level nose attitude.
      pitchDeg: jet ? -GLIDE_SLOPE_DEG : SPAWNS.landing.pitchDeg,
      airspeed: ac.speeds.approach,
      flaps: ac.landingFlaps,
      throttle: jet ? 0.45 : SPAWNS.landing.throttle,
      position: {
        x: end.threshold.x - d.x * FINAL_DISTANCE,
        y: end.airport.elevation + Math.round(toAim * Math.tan((GLIDE_SLOPE_DEG * Math.PI) / 180)),
        z: end.threshold.z - d.z * FINAL_DISTANCE,
      },
      headingDeg: end.headingDeg,
    }
  }
  const base = mode === 'takeoff' ? SPAWNS.takeoff : SPAWNS.freeFlight
  // On a carrier the aircraft sits at the catapult, not at the runway's usual line-up point.
  const lineup = end.airport.class === 'carrier' ? CATAPULT.start : LINEUP_OFFSET
  return {
    ...base,
    // The trainer starts Free Flight clean, as before; everything else with take-off flaps.
    flaps: mode === 'freeFlight' && !jet ? base.flaps : ac.takeoffFlaps,
    position: {
      x: end.threshold.x + d.x * lineup,
      y: end.airport.elevation,
      z: end.threshold.z + d.z * lineup,
    },
    headingDeg: end.headingDeg,
  }
}
