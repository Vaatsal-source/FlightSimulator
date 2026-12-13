import { MathUtils, Vector3 } from 'three'
import type { AircraftRenderState } from '../../simulation/types'

type Plane = Pick<AircraftRenderState, 'position' | 'velocity' | 'onGround' | 'crashed'>

/** Remote planes submit their closest approach each frame. Only the strongest pass drives the camera. */
export class Flyby {
  strength = 0
  pan = 0
  volume = 0
  private pending = 0
  private side = 0
  private cooldown = 0
  private offset = new Vector3()
  private relative = new Vector3()

  observe(player: Plane, other: Plane, right: Vector3) {
    if (other.crashed || other.onGround || player.crashed || player.onGround) return
    const offset = this.offset.subVectors(other.position, player.position)
    if (offset.lengthSq() > 250 ** 2) return
    const v = this.relative.subVectors(other.velocity, player.velocity)
    const speed = v.length()
    if (speed <= 65) return
    const time = -offset.dot(v) / (speed * speed)
    // Build just before they cross, allowing a frame of overshoot at low FPS.
    if (time < -0.1 || time > 0.32) return
    offset.addScaledVector(v, time)
    const separation = offset.length()
    const peak = (1 - MathUtils.smoothstep(separation, 15, 180))
      * MathUtils.smoothstep(speed, 65, 480)
    const power = peak * (1 - MathUtils.smoothstep(time, 0.04, 0.32))
    if (power <= this.pending) return
    this.pending = power
    this.volume = peak
    this.side = offset.dot(right) / Math.max(10, separation)
  }

  /** Returns true once per audible pass. */
  advance(dt: number, reset: boolean) {
    if (reset) {
      this.pending = this.strength = this.pan = this.cooldown = 0
      return false
    }
    this.cooldown = Math.max(0, this.cooldown - dt)
    const play = this.pending > 0.12 && this.cooldown === 0
    if (play) this.cooldown = 0.9
    if (this.pending > this.strength) this.pan = this.side
    this.strength += (this.pending - this.strength) * (1 - Math.exp(-dt * (this.pending > this.strength ? 24 : 6)))
    if (this.strength < 0.001) this.strength = 0
    this.pending = 0
    return play
  }
}
