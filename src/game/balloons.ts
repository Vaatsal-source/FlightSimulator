/**
 * Hot air balloons floating in the sky as a bonus for commercial flights: fly up to one to collect it for bonus XP. A fixed number
 * float around the pilot; a collected one comes back somewhere else after a while. Pure (the caller says where the ground is).
 */

export interface Balloon {
  id: number
  x: number
  y: number
  z: number
  /** Colour of the envelope (hue, 0..360). */
  hue: number
}

export const BALLOON_COUNT = 5
/** A balloon is collected when the aircraft comes this close (m). */
export const COLLECT_RADIUS = 120
/** Balloons appear this far from the pilot (m), and one left behind further than the far limit is moved up ahead again. */
export const SPAWN_NEAR = 3500
export const SPAWN_FAR = 9000
export const LOSE_DISTANCE = 16_000
/** Seconds before a collected balloon is replaced (a random time in this range). */
export const RESPAWN_S: readonly [number, number] = [25, 70]
/** Height above the ground (m) a balloon floats at: a random value in this range. */
export const FLOAT_AGL: readonly [number, number] = [300, 1700]

export class BalloonField {
  private slots: { balloon: Balloon | null; respawnAt: number }[]
  private nextId = 1
  /** Bumped whenever a balloon appears or goes, so the scene knows to redraw. */
  version = 0

  constructor(
    private readonly rng: () => number,
    private readonly groundAt: (x: number, z: number) => number,
    count = BALLOON_COUNT,
  ) {
    // They appear one after another over the first half minute, not all at once.
    this.slots = Array.from({ length: count }, (_, i) => ({ balloon: null, respawnAt: i * 4 }))
  }

  get balloons(): Balloon[] {
    return this.slots.flatMap((s) => (s.balloon ? [s.balloon] : []))
  }

  private spawnNear(px: number, pz: number): Balloon {
    const a = this.rng() * Math.PI * 2
    const r = SPAWN_NEAR + this.rng() * (SPAWN_FAR - SPAWN_NEAR)
    const x = px + Math.cos(a) * r
    const z = pz + Math.sin(a) * r
    const y = Math.max(0, this.groundAt(x, z)) + FLOAT_AGL[0] + this.rng() * (FLOAT_AGL[1] - FLOAT_AGL[0])
    this.version++
    return { id: this.nextId++, x, y, z, hue: Math.round(this.rng() * 360) }
  }

  /** Step: new balloons appear, ones too far away are replaced, and any the aircraft has reached are collected (their ids are returned). */
  update(pos: { x: number; y: number; z: number }, time: number): number[] {
    const got: number[] = []
    for (const slot of this.slots) {
      const b = slot.balloon
      if (!b) {
        if (time >= slot.respawnAt) slot.balloon = this.spawnNear(pos.x, pos.z)
        continue
      }
      if (Math.hypot(b.x - pos.x, b.z - pos.z) > LOSE_DISTANCE) {
        slot.balloon = this.spawnNear(pos.x, pos.z)
        continue
      }
      if (Math.hypot(b.x - pos.x, b.y - pos.y, b.z - pos.z) <= COLLECT_RADIUS) {
        got.push(b.id)
        slot.balloon = null
        slot.respawnAt = time + RESPAWN_S[0] + this.rng() * (RESPAWN_S[1] - RESPAWN_S[0])
        this.version++
      }
    }
    return got
  }
}
