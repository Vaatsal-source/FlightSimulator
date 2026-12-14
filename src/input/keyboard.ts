/**
 * Keyboard -> ControlInputs. Keys are tracked by KeyboardEvent.code so the
 * layout does not matter. update(dt) is called once per fixed physics step,
 * which keeps the stick ramps frame-rate independent.
 */

import type { ControlInputs } from '../simulation/types'
import { keysFor } from './bindings'

/** Stick/pedal travel per second while a key is held. */
const AXIS_RATE = 3
/** Self-centring (and reversal) rate per second. */
const CENTRE_RATE = 5
const THROTTLE_RATE = 0.6
const TRIM_RATE = 0.4
export const FLAP_DETENTS = [0, 1 / 3, 2 / 3, 1] as const
/** Airliner spoiler lever notches (V extends one, Shift+V retracts one). */
export const SPOILER_NOTCHES = 4

/** The keys of each flight action, as the pilot has set them (see bindings.ts): read on every use, so a change applies at once. */
const FLIGHT_ACTIONS = ['pitchDown', 'pitchUp', 'precision', 'rollLeft', 'rollRight', 'yawLeft', 'yawRight', 'throttleUp', 'throttleDown', 'flapsDown', 'flapsUp', 'brakes', 'trimUp', 'trimDown', 'gear', 'speedbrake', 'reverse', 'engines', 'parkingBrake', 'pushback', 'launch'] as const
type FlightAction = (typeof FLIGHT_ACTIONS)[number]
const KEYS = Object.fromEntries(FLIGHT_ACTIONS.map((id) => [id, null])) as unknown as Record<FlightAction, readonly string[]>
for (const id of FLIGHT_ACTIONS) Object.defineProperty(KEYS, id, { get: () => keysFor(id), enumerable: true })

const isFlightCode = (code: string): boolean => FLIGHT_ACTIONS.some((id) => keysFor(id).includes(code))

function approach(value: number, target: number, rate: number, dt: number): number {
  // Moving back through centre uses the faster centring rate.
  const r = target === 0 || value * target < 0 ? Math.max(rate, CENTRE_RATE) : rate
  const step = r * dt
  if (value < target) return Math.min(target, value + step)
  return Math.max(target, value - step)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// Register taps that begin and end between two render frames. Ramp gently
// around centre and retain the full travel of a sustained press.
class TurnAxis {
  private value = 0
  private tap = 0
  private remaining = 0
  private fineTap = false

  press(direction: number, fine: boolean, duration = 0.05): void {
    this.fineTap = fine
    this.tap = direction
    this.remaining = duration
  }

  reset(): void {
    this.fineTap = false
    this.tap = this.remaining = this.value = 0
  }

  update(held: number, fine: boolean, dt: number, direct = false): number {
    const target = held || (this.remaining > 1e-6 ? this.tap : 0)
    this.remaining = Math.max(0, this.remaining - dt)
    const releasing = target === 0 || this.value * target < 0
    this.value = approach(this.value, target, releasing && !direct ? 8 : AXIS_RATE, dt)
    // Releasing Shift and the direction together must not amplify the tail of a tap.
    if (held) this.fineTap = fine
    if (this.fineTap) return this.value * 0.22
    if (direct) return this.value
    const magnitude = Math.abs(this.value)
    return this.value * (0.48 + 0.52 * magnitude)
  }
}

export class KeyboardControls {
  /** When true, Up/W pulls the nose up. */
  invertPitch = false

  private readonly pressed = new Set<string>()
  private pitch = 0
  /** Radians per second for rate-command aircraft. Direct controls use the original linear ramp. */
  maxRollRate: number | null = null
  private readonly roll = new TurnAxis()
  private readonly yaw = new TurnAxis()
  private throttle = 0
  private flapIndex = 0
  private trim = 0
  /** Gear lever: 1 = down. */
  private gear = 1
  private speedbrake = 0
  /** The aircraft's flight computer sets the flaps with the gear (the fighters): they follow the gear lever until the pilot uses the flap keys. */
  flapsWithGear = false
  private flapManual = false
  /** The speed brake lever has notches (airliner spoilers) rather than being a switch. */
  speedbrakeGraded = false
  /** Edge counters: each press of N / K adds one; the session acts on a change. */
  engineToggles = 0
  parkingBrakeToggles = 0
  pushbackToggles = 0
  /** Catapult launch requests (L). */
  launchPresses = 0

  /** True for codes this controller uses (callers preventDefault on them). */
  static isFlightKey(code: string): boolean {
    return isFlightCode(code)
  }

  /** True while the flaps follow the gear (an aircraft that schedules them), false once the pilot has taken them over. */
  get flapsAuto(): boolean {
    return this.flapsWithGear && !this.flapManual
  }

  /** The flaps the gear lever calls for, for an aircraft that schedules them with the gear. */
  private followGear(): void {
    this.flapManual = false
    this.flapIndex = this.gear > 0.5 ? FLAP_DETENTS.length - 1 : 0
  }

  keyDown(code: string, repeat = false, shift = false): void {
    if (!isFlightCode(code)) return
    const alreadyHeld = this.pressed.has(code)
    this.pressed.add(code)
    if (repeat) return
    if (this.matches(KEYS.rollLeft, code) || this.matches(KEYS.rollRight, code)) {
      // Give a slow airliner enough time to establish a small bank before
      // its flight computer captures the angle. Fast jets need a shorter pulse.
      const duration = this.maxRollRate === null ? 0.05 : clamp(0.12 / Math.sqrt(this.maxRollRate), 0.05, 0.24)
      if (!alreadyHeld) this.roll.press(this.axis(KEYS.rollRight, KEYS.rollLeft), this.any(KEYS.precision), duration)
    }
    if (this.matches(KEYS.yawLeft, code) || this.matches(KEYS.yawRight, code)) {
      if (!alreadyHeld) this.yaw.press(this.axis(KEYS.yawRight, KEYS.yawLeft), this.any(KEYS.precision))
    }
    // Flap lever moves one detent per key press.
    if ((KEYS.flapsDown as readonly string[]).includes(code)) {
      this.flapManual = true
      this.flapIndex = Math.min(FLAP_DETENTS.length - 1, this.flapIndex + 1)
    } else if ((KEYS.flapsUp as readonly string[]).includes(code)) {
      this.flapManual = true
      this.flapIndex = Math.max(0, this.flapIndex - 1)
    } else if ((KEYS.gear as readonly string[]).includes(code)) {
      // The physics refuses to retract on the ground; the lever still moves.
      this.gear = this.gear > 0.5 ? 0 : 1
      if (this.flapsWithGear) this.followGear()
    } else if ((KEYS.speedbrake as readonly string[]).includes(code)) {
      if (this.speedbrakeGraded) {
        // One notch out, or with Shift one notch in.
        const n = Math.round(this.speedbrake * SPOILER_NOTCHES) + (shift ? -1 : 1)
        this.speedbrake = clamp(n, 0, SPOILER_NOTCHES) / SPOILER_NOTCHES
      } else this.speedbrake = this.speedbrake > 0.5 ? 0 : 1
    } else if ((KEYS.engines as readonly string[]).includes(code)) {
      this.engineToggles++
    } else if ((KEYS.parkingBrake as readonly string[]).includes(code)) {
      this.parkingBrakeToggles++
    } else if ((KEYS.pushback as readonly string[]).includes(code)) {
      this.pushbackToggles++
    } else if ((KEYS.launch as readonly string[]).includes(code)) {
      this.launchPresses++
    }
  }

  keyUp(code: string): void {
    this.pressed.delete(code)
  }

  /**
   * Follow the gear lever the physics actually accepted: a gear-up command on
   * the ground is refused, and must not come back as an automatic retraction
   * at lift-off.
   */
  syncGear(accepted: number): void {
    this.gear = accepted > 0.5 ? 1 : 0
    if (this.flapsAuto) this.followGear()
  }

  /** Move the throttle lever (autothrust drives it in the landing lesson). */
  setThrottle(value: number): void {
    this.throttle = clamp(value, 0, 1)
  }

  /** Set the trim lever (the landing assist hands over trimmed). */
  setTrim(value: number): void {
    this.trim = clamp(value, -1, 1)
  }

  /** Put the flap lever in the detent nearest `lever` (0..1). An aircraft whose flaps follow the gear ignores this until the pilot has taken them over. */
  setFlaps(lever: number): void {
    if (this.flapsAuto) return
    let best = 0
    FLAP_DETENTS.forEach((d, i) => {
      if (Math.abs(d - lever) < Math.abs(FLAP_DETENTS[best] - lever)) best = i
    })
    this.flapIndex = best
  }

  /** Speed brake switch: 1 = out (the landing assist leaves it in when it hands over). */
  setSpeedbrake(value: number): void {
    this.speedbrake = this.speedbrakeGraded ? clamp(value, 0, 1) : value > 0.5 ? 1 : 0
  }

  /** Gear lever: 1 = down. */
  setGear(lever: number): void {
    const next = lever > 0.5 ? 1 : 0
    if (next !== this.gear && this.flapsWithGear) {
      this.gear = next
      this.followGear()
    }
    this.gear = next
  }

  private matches(keys: readonly string[], code: string): boolean {
    return keys.includes(code)
  }

  isHeld(code: string): boolean {
    return this.pressed.has(code)
  }

  /** Release every key, e.g. when the window loses focus. */
  releaseAll(): void {
    this.pressed.clear()
    this.roll.reset()
    this.yaw.reset()
  }

  /** Put the levers where the spawn wants them and centre the stick. */
  reset(initial: { throttle: number; flaps: number; trim: number; gear?: number; speedbrake?: number }): void {
    this.releaseAll()
    this.pitch = 0
    this.throttle = clamp(initial.throttle, 0, 1)
    this.trim = clamp(initial.trim, -1, 1)
    this.gear = initial.gear === undefined ? 1 : initial.gear > 0.5 ? 1 : 0
    this.speedbrake = initial.speedbrake === undefined ? 0 : this.speedbrakeGraded ? clamp(initial.speedbrake, 0, 1) : initial.speedbrake > 0.5 ? 1 : 0
    this.flapManual = false
    let best = 0
    FLAP_DETENTS.forEach((d, i) => {
      if (Math.abs(d - initial.flaps) < Math.abs(FLAP_DETENTS[best] - initial.flaps)) best = i
    })
    this.flapIndex = best
  }

  /** Advance the ramps by dt seconds and return the resulting commands. */
  update(dt: number): ControlInputs {
    const pitchSign = this.invertPitch ? -1 : 1
    const pitchTarget = (this.axis(KEYS.pitchUp, KEYS.pitchDown)) * pitchSign
    this.pitch = approach(this.pitch, pitchTarget, AXIS_RATE, dt)
    const fine = this.any(KEYS.precision)
    this.throttle = clamp(this.throttle + this.axis(KEYS.throttleUp, KEYS.throttleDown) * THROTTLE_RATE * dt, 0, 1)
    this.trim = clamp(this.trim + this.axis(KEYS.trimUp, KEYS.trimDown) * TRIM_RATE * dt, -1, 1)
    return {
      pitch: this.pitch,
      roll: this.roll.update(this.axis(KEYS.rollRight, KEYS.rollLeft), fine, dt, this.maxRollRate === null),
      yaw: this.yaw.update(this.axis(KEYS.yawRight, KEYS.yawLeft), fine, dt),
      throttle: this.throttle,
      flaps: FLAP_DETENTS[this.flapIndex],
      brakes: this.any(KEYS.brakes) ? 1 : 0,
      trim: this.trim,
      gear: this.gear,
      speedbrake: this.speedbrake,
      reverse: this.any(KEYS.reverse) ? 1 : 0,
    }
  }

  private any(codes: readonly string[]): boolean {
    return codes.some((c) => this.pressed.has(c))
  }

  private axis(positive: readonly string[], negative: readonly string[]): number {
    return (this.any(positive) ? 1 : 0) - (this.any(negative) ? 1 : 0)
  }
}
