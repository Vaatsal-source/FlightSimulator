/**
 * A tiny one-way mailbox from the simulation to the scene's visual effects (no React, no store): the session writes, the effect
 * components read it every frame. Keeps effects out of the physics and the physics out of three.js.
 */

export type WreckKind = 'ditch' | 'impact' | 'skid'

export interface CrashEvent {
  /** Counts up with every crash; effects play when it changes. */
  id: number
  kind: WreckKind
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
  crash: { id: 0, kind: 'impact', x: 0, y: 0, z: 0, speed: 0, size: 10 } as CrashEvent,
}
