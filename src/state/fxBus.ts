/**
 * A tiny one-way mailbox from the simulation to the scene's visual effects (no React, no store): the session writes, the effect
 * components read it every frame. Keeps effects out of the physics and the physics out of three.js.
 */

export type WreckKind = 'ditch' | 'impact' | 'skid'

export interface CrashEvent {
  /** Counts up with every crash; effects play when it changes. */
  id: number
  kind: WreckKind
  breakup: boolean
  hits: number
  vx: number
  vz: number
  /** Where it happened (world, m), and how fast the aircraft was going (m/s). */
  x: number
  y: number
  z: number
  speed: number
  /** Aircraft length (m): scales the fireball and the debris. */
  size: number
}

export const fxBus = {
  /** performance.now() of the last catapult shot, and where the track starts and which way it points. */
  catapult: { firedAt: -1, x: 0, z: 0, headingDeg: 0, length: 0 },
  /** The last lightning flash (performance.now()), how bright it was (0..1) and how far away (m). */
  lightning: { at: -1e9, strength: 0, distance: 0 },
  /** Thunder on its way: when each clap is due (performance.now()) and how loud it is (0..1). The audio plays and removes them. */
  thunder: [] as { due: number; power: number }[],
  /** How hard it is raining (0..1); the audio plays the rain from this. */
  rain: 0,
  /** What a fighter pilot's g-load does to eyes and ears (game/gloc.ts), all 0..1. */
  g: { grey: 0, tunnel: 0, black: 0, red: 0, blur: 0, muffle: 0 },
  /** G-LOC has the pilot out cold: no weapon can be used. */
  passedOut: false,
  /** A hit on you in a dogfight: effects and the camera react when `id` changes (strength 0..1). */
  hitShake: { id: 0, strength: 0 },
  crash: { id: 0, kind: 'impact', breakup: false, hits: 0, vx: 0, vz: 0, x: 0, y: 0, z: 0, speed: 0, size: 10 } as CrashEvent,
}
