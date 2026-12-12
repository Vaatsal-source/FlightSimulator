import { Color } from 'three'
import type { Vec3 } from '../../simulation/types'
import type { CrashEvent } from '../../state/fxBus'
import type { PuffSystem } from './PuffSystem'

const white = new Color(0xfff6cb)
const amber = new Color(0xffbc38)
const orange = new Color(0xff6617)
const coal = new Color(0x542720)
const soot = new Color(0x332e2c)
const ash = new Color(0x696869)

/** Keep the expanding flame in the chase camera while the wreck outruns the impact plume. */
export function emitCrashFireball(
  fire: PuffSystem, event: CrashEvent, position: Vec3, velocity: Vec3, elapsed: number, dt: number,
) {
  if (event.kind === 'ditch') return
  const hard = event.kind === 'impact'
  const duration = hard ? 1.25 : 0.85
  const radius = Math.max(10, event.size) * (hard ? 1 : 0.45 + Math.min(0.35, event.speed / 250))
  // Emit at fixed time intervals so a low frame rate doesn't thin out the blast.
  const rate = 48
  const first = Math.floor((elapsed - dt) * rate + 1e-7)
  const end = Math.floor(Math.min(elapsed, duration) * rate + 1e-7)
  for (let i = first; i < end; i++) {
    const t = i / (rate * duration)
    const angle = i * 2.4
    const scale = radius * (0.35 + 0.85 * (1 - Math.exp(-10 * t))) * (1 - t * t)
    const dx = Math.cos(angle) * scale
    const dz = Math.sin(angle) * scale
    fire.spawn({
      x: position.x + dx * 0.24, y: position.y + scale * (0.1 + 0.22 * t), z: position.z + dz * 0.24,
      vx: velocity.x * 0.85 + dx * 0.6, vy: Math.max(0, velocity.y) * 0.5 + scale * 0.65,
      vz: velocity.z * 0.85 + dz * 0.6, drag: 0.24,
      size0: scale * 0.65, size1: scale * 1.55, life: 0.5 + 0.32 * Math.random(),
      alpha: 0.96, color0: t < 0.2 ? white : t < 0.6 ? amber : orange, color1: t < 0.4 ? orange : coal,
    })
  }
}

/** A brief core, overlapping rolls of flame, then slower rising smoke. */
export function spawnBlast(
  fire: PuffSystem, smoke: PuffSystem, sparks: PuffSystem,
  position: Vec3, size: number, windX: number, windZ: number,
) {
  const { x, y, z } = position
  sparks.spawn({
    x, y, z, vx: 0, vy: 0, vz: 0, size0: size * 0.6, size1: size * 2.6,
    alpha: 0.98, life: 0.19, color0: white, color1: amber,
  })
  for (let i = 0; i < 18; i++) {
    const angle = i * 2.4
    const speed = size * (0.32 + Math.random() * 0.55)
    const vx = Math.cos(angle) * speed
    const vz = Math.sin(angle) * speed
    const vy = size * (0.15 + Math.random() * 0.65)
    const delay = Math.random() * 0.32
    fire.spawn({
      x, y, z, vx, vy, vz, delay, size0: size * 0.18, size1: size * (0.6 + Math.random() * 0.55),
      life: 0.65 + Math.random() * 0.85, alpha: 0.97, color0: i % 3 ? amber : white,
      color1: i % 3 ? coal : orange, gravity: 5, drag: 0.2,
    })
    smoke.spawn({
      x: x + vx * 0.2, y: y + vy * 0.24, z: z + vz * 0.2,
      vx: vx * 0.32 + windX, vy: vy * 0.52, vz: vz * 0.32 + windZ,
      delay: delay + 0.27, size0: size * 0.3, size1: size * (1.1 + Math.random()),
      life: 4 + Math.random() * 3, alpha: 0.82, color0: soot, color1: ash, gravity: 1.3, drag: 0.73,
    })
  }
  for (let i = 0; i < 54; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = size * (0.4 + Math.random() * 1.45)
    sparks.spawn({
      x, y, z, vx: Math.cos(angle) * speed, vy: Math.random() * size, vz: Math.sin(angle) * speed,
      size0: size * 0.045, size1: 0.09, delay: Math.random() * 0.18,
      life: 0.55 + Math.random() * 1.25, alpha: 1, color0: white, color1: orange, gravity: -9.8, drag: 0.47,
    })
  }
}
