/**
 * Dogfight events for the senses: the store emits them, the sound, the screen flashes and the 3D effects listen. No React, no store.
 * Kept apart from the game state so that a sound or a flash can never change what happens in the match.
 */

import type { Vec3 } from '../simulation/types'

export type CombatKind =
  /** Your guns or a missile hit the enemy. */
  | 'hitEnemy'
  | 'missileHitEnemy'
  /** The enemy's guns or a missile hit you. */
  | 'hitMe'
  | 'missileHitMe'
  | 'launchMine'
  | 'launchEnemy'
  | 'flareMine'
  | 'flareEnemy'
  | 'explosionEnemy'
  | 'explosionMe'
  | 'ejected'
  /** An enemy missile is on its way: repeats while it is. */
  | 'warning'
  /** The enemy's radar is locking or has locked on to you: repeats while it does. */
  | 'lockTone'
  | 'noLock'
  /** Your guns fired a burst. */
  | 'gunFire'

export interface CombatEvent {
  kind: CombatKind
  /** Where it happened, when that matters (explosions). */
  at?: Vec3
}

type Listener = (e: CombatEvent) => void
const listeners = new Set<Listener>()

export function emitCombat(e: CombatEvent): void {
  for (const l of listeners) l(e)
}

export function onCombat(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}
