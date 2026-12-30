/**
 * Pure sound logic: continuous mix levels and one-shot events from the
 * aircraft state. FlightAudio turns these into WebAudio nodes; keeping the
 * rules here makes them testable without an AudioContext.
 */

import type { EngineKind } from '../config/aircraftCatalog'

export interface AudioFrame {
  gust?: number
  engineKind: EngineKind
  /** Fan speed fraction (jets). */
  n1: number
  afterburner: boolean
  rpm: number
  spool: number
  engineRunning: boolean
  /** Throttle lever 0..1. */
  throttle: number
  /** Flap lever 0..1. */
  flaps: number
  airspeed: number
  groundSpeed: number
  verticalSpeed: number
  onGround: boolean
  stallWarning: boolean
  crashed: boolean
  ringsPassed: number
  /** Changes on spawn/restart; resets event detection. */
  teleportId: number
  /** Paused or on the results screen: everything goes quiet. */
  frozen: boolean
  /** Flight School step counter (0 outside lessons); a change plays a chime. */
  lessonStep: number
  /** Autopilot disconnect counter; a change sounds the disconnect warning. */
  apDisconnects?: number
  /** Landing gear 0 (up) .. 1 (down). */
  gearPosition?: number
  /** Engine start 0..1 while a start is under way. */
  engineStart?: number
  /** A fighter: its engine start has a sound of its own. */
  fighter?: boolean
}

export interface SoundLevels {
  /** Fundamental of the engine/propeller note (Hz). */
  engineFreq: number
  engineGain: number
  /** Low-pass cutoff of the engine (Hz): brighter at high power. */
  engineCutoff: number
  windGain: number
  windFreq: number
  rollGain: number
  hornOn: boolean
  /** Jet turbine whine: pitch (Hz) and level. */
  whineFreq: number
  whineGain: number
  /** Jet exhaust roar (low band-passed noise). */
  roarGain: number
  /** Afterburner rumble. */
  afterburnerGain: number
}

/** Fan speed for a throttle lever position (idle is a quarter of the range). */
export const fanForThrottle = (throttle: number): number => 0.25 + 0.75 * clamp01(throttle)

/** In the wind-down recording (engine-spooldown.wav) the engine is at full power at this time and at idle at SPOOLDOWN_IDLE (s). */
export const SPOOLDOWN_FULL = 0.5
export const SPOOLDOWN_IDLE = 5.2

/**
 * The part of the wind-down recording for a throttle cut from lever position `from` to `to`: where to start in the clip and how long to
 * play, so a small cut gives a short slice and a big cut plays most of it. Null for a cut too small to hear.
 */
export function spooldownSlice(from: number, to: number): { offset: number; duration: number; gain: number } | null {
  const drop = fanForThrottle(from) - fanForThrottle(to)
  if (drop < 0.05) return null
  // Position along the recording of a fan speed: full power at the start, idle further on.
  const at = (n1: number) => SPOOLDOWN_FULL + ((1 - n1) / 0.75) * (SPOOLDOWN_IDLE - SPOOLDOWN_FULL)
  const offset = at(fanForThrottle(from))
  const duration = at(fanForThrottle(to)) - offset
  return { offset, duration, gain: Math.min(0.85, 0.3 + drop * 0.7) }
}

export type SoundEvent =
  | { type: 'touchdown'; sink: number; groundSpeed: number }
  | { type: 'engineStop' }
  /** The engine start begins (a fighter has its own sound). */
  | { type: 'engineStart'; fighter: boolean }
  /** The landing gear starts to move, up or down. */
  | { type: 'gear' }
  /** The throttle was cut from one lever position to a lower one. */
  | { type: 'throttleCut'; from: number; to: number }
  | { type: 'crash' }
  | { type: 'ring' }
  | { type: 'flaps' }
  | { type: 'throttle' }
  | { type: 'step' }
  | { type: 'apOff' }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

export function soundLevels(f: AudioFrame): SoundLevels {
  const alive = !f.crashed
  const engineOn = alive && f.engineRunning
  const jet = f.engineKind !== 'piston'
  const piston = engineOn && !jet
  // Four-cylinder four-stroke: two firing pulses per revolution.
  const engineFreq = Math.max(15, (f.rpm / 60) * 2)
  const wind = clamp01((f.airspeed - 12) / 55)
  const n1 = clamp01(f.n1)
  return {
    engineFreq,
    engineGain: piston ? 0.12 + 0.28 * clamp01(f.spool) : 0,
    whineFreq: 400 + 2600 * n1,
    whineGain: engineOn && jet ? 0.02 + 0.06 * n1 : 0,
    roarGain: engineOn && jet ? 0.05 + 0.35 * n1 * n1 : 0,
    afterburnerGain: engineOn && jet && f.afterburner ? 0.45 : 0,
    engineCutoff: 250 + 1800 * clamp01(f.spool) + f.rpm * 0.2,
    windGain: alive ? wind * wind * (0.4 + Math.min(0.16, (f.gust ?? 0) * 0.12)) : 0,
    windFreq: 300 + f.airspeed * 18,
    rollGain: alive && f.onGround ? clamp01(f.groundSpeed / 25) * 0.3 : 0,
    hornOn: alive && f.stallWarning && !f.onGround,
  }
}

/** Airborne at least this long before a ground contact counts as a landing. */
const MIN_AIRBORNE = 1

/** How loud the recorded jet engine loop is on the ground, and in the air. */
export const ENGINE_LOOP_GROUND = 0.25
export const ENGINE_LOOP_AIR = 0.9

/** The engine of a jet: one recorded loop from the finished start, low until take-off (and again after landing), full in the air. */
export function engineLoopGain(f: AudioFrame): number {
  if (f.crashed || !f.engineRunning || f.engineKind === 'piston') return 0
  return f.onGround ? ENGINE_LOOP_GROUND : ENGINE_LOOP_AIR
}

export class SoundEventDetector {
  private prev: AudioFrame | null = null
  private gearMoving = false
  private airborneFor = 0
  private throttleStep = 0
  /** The highest throttle since the last cut: a cut is measured from here. */
  private throttlePeak = 0

  detect(f: AudioFrame, dt: number): SoundEvent[] {
    const prev = this.prev
    if (!prev || prev.teleportId !== f.teleportId) {
      this.prev = { ...f }
      this.airborneFor = 0
      this.throttleStep = Math.round(f.throttle * 10)
      this.throttlePeak = f.throttle
      return []
    }
    const events: SoundEvent[] = []
    if (!f.frozen) {
      if (f.crashed && !prev.crashed) events.push({ type: 'crash' })
      if (!f.crashed && prev.engineRunning && !f.engineRunning) events.push({ type: 'engineStop' })
      if (!f.crashed && f.engineKind !== 'piston' && (f.engineStart ?? 0) > 0 && (prev.engineStart ?? 0) === 0 && !f.engineRunning) events.push({ type: 'engineStart', fighter: f.fighter === true })
      // The gear: one sound per movement, from the moment it starts to move.
      const gearDelta = Math.abs((f.gearPosition ?? 0) - (prev.gearPosition ?? 0))
      if (gearDelta > 1e-4 && !this.gearMoving) {
        this.gearMoving = true
        events.push({ type: 'gear' })
      } else if (gearDelta <= 1e-4) this.gearMoving = false
      if (!f.crashed) {
        if (f.onGround && !prev.onGround && this.airborneFor >= MIN_AIRBORNE) {
          events.push({ type: 'touchdown', sink: Math.max(0, -prev.verticalSpeed), groundSpeed: f.groundSpeed })
        }
        if (f.ringsPassed > prev.ringsPassed) events.push({ type: 'ring' })
        if (f.lessonStep > prev.lessonStep) events.push({ type: 'step' })
        if ((f.apDisconnects ?? 0) > (prev.apDisconnects ?? 0)) events.push({ type: 'apOff' })
        if (f.flaps !== prev.flaps) events.push({ type: 'flaps' })
        // A cut of the throttle (by at least a tenth of its travel, measured from the highest it has been since the last cut).
        if (f.throttle > this.throttlePeak) this.throttlePeak = f.throttle
        else if (f.engineRunning && this.throttlePeak - f.throttle >= 0.1) {
          events.push({ type: 'throttleCut', from: this.throttlePeak, to: f.throttle })
          this.throttlePeak = f.throttle
        }
        // A detent click every 10% of throttle travel.
        const step = Math.round(f.throttle * 10)
        if (step !== this.throttleStep) {
          this.throttleStep = step
          events.push({ type: 'throttle' })
        }
      }
      this.airborneFor = f.onGround ? 0 : this.airborneFor + dt
    }
    this.prev = { ...f }
    return events
  }
}
