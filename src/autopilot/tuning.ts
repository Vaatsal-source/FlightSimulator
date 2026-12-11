/**
 * Per-aircraft autopilot limits: how hard it may bank, climb and descend.
 * Airliner values follow normal passenger-comfort practice (25 degree bank,
 * ~2,500 ft/min climb); the trainer is gentler and the F-22 much quicker.
 */

import { isFighter, type AircraftId } from '../config/aircraftCatalog'
import { fleetRecord } from '../config/fleetInfo'

export interface AutopilotTuning {
  maxBankDeg: number
  /** Vertical speed limits (m/s). */
  maxClimb: number
  maxDescent: number
  /** Vertical acceleration allowed when levelling off at the selected altitude (m/s^2). */
  captureAccel: number
  /** Altitude-hold gain (1/s): vertical speed asked for per metre of altitude error. */
  altGain: number
  /** Flight-path response (1/s): how quickly a vertical-speed error is corrected. */
  pathGain: number
  /** Extra load factor the vertical modes may ask for (g). */
  maxDeltaG: number
  /** Roll rate the heading mode may ask for (deg/s). */
  maxRollRateDeg: number
}

/** The autopilot cannot be engaged below this height (m, 100 ft). */
export const AP_MIN_HEIGHT = 30

const AIRLINER: AutopilotTuning = {
  maxBankDeg: 25,
  maxClimb: 12.7,
  maxDescent: 15,
  captureAccel: 0.5,
  altGain: 0.08,
  pathGain: 0.3,
  maxDeltaG: 0.2,
  maxRollRateDeg: 4,
}

const FIGHTER: AutopilotTuning = {
  maxBankDeg: 30,
  maxClimb: 50,
  maxDescent: 50,
  captureAccel: 2,
  altGain: 0.1,
  pathGain: 0.4,
  maxDeltaG: 0.5,
  maxRollRateDeg: 20,
}

const TUNING: Partial<Record<AircraftId, AutopilotTuning>> = {
  trainer: {
    maxBankDeg: 20,
    maxClimb: 3.5,
    maxDescent: 4,
    captureAccel: 0.3,
    altGain: 0.15,
    pathGain: 0.8,
    maxDeltaG: 0.25,
    maxRollRateDeg: 8,
  },
  f22: {
    maxBankDeg: 30,
    maxClimb: 50,
    maxDescent: 50,
    captureAccel: 2,
    altGain: 0.1,
    pathGain: 0.4,
    maxDeltaG: 0.5,
    maxRollRateDeg: 20,
  },
  a220: AIRLINER,
  a320: AIRLINER,
  a350: AIRLINER,
  global8000: { ...AIRLINER, maxClimb: 15 },
  f18: FIGHTER,
  f35: FIGHTER,
  rafale: FIGHTER,
  mig23: FIGHTER,
  c17: AIRLINER,
  seaplane: { ...AIRLINER, maxBankDeg: 20, maxClimb: 3.5, maxDescent: 4, captureAccel: 0.3, altGain: 0.15, pathGain: 0.8, maxDeltaG: 0.25, maxRollRateDeg: 8 },
  glider: { ...AIRLINER, maxBankDeg: 25, maxClimb: 3, maxDescent: 5, captureAccel: 0.3, altGain: 0.15, pathGain: 0.8, maxDeltaG: 0.25, maxRollRateDeg: 10 },
  perlan: { ...AIRLINER, maxBankDeg: 25, maxClimb: 3, maxDescent: 5, captureAccel: 0.3, altGain: 0.15, pathGain: 0.8, maxDeltaG: 0.25, maxRollRateDeg: 8 },
}

export function autopilotTuning(id: AircraftId): AutopilotTuning {
  const t = TUNING[id]
  if (t) return t
  // The extra fleet: fighters fly like the other fighters; the rest like the airliners (the slow turboprops climb a little less).
  if (isFighter(id)) return FIGHTER
  const slow = fleetRecord(id)?.cls === 'turboprop' || id === 'c130'
  return slow ? { ...AIRLINER, maxClimb: 8 } : AIRLINER
}
