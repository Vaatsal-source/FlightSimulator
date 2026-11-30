import { describe, expect, it } from 'vitest'
import { CRASH_REASONS } from '../AircraftPhysics'
import { Wreck, classifyCrash, type WreckKind } from '../wreck'

const flat = () => 100
const sea = () => 0
const level = { x: 0, y: 0, z: 0, w: 1 }

function make(kind: WreckKind, o: { v?: [number, number, number]; y?: number; ground?: (x: number, z: number) => number; reason?: string; size?: number } = {}) {
  const [vx, vy, vz] = o.v ?? [0, -8, -80]
  return new Wreck({
    kind,
    reason: o.reason ?? null,
    position: { x: 0, y: (o.ground ?? flat)(0, 0) + (o.y ?? 3), z: 0 },
    orientation: { ...level },
    velocity: { x: vx, y: vy, z: vz },
    size: o.size ?? 19,
    heightAt: o.ground ?? flat,
    seed: 5,
  })
}

function run(w: Wreck, seconds: number, each?: () => void) {
  for (let t = 0; t < seconds; t += 1 / 60) {
    w.step(1 / 60)
    each?.()
  }
}

describe('crash classification', () => {
  it('sorts crashes by how they happen', () => {
    expect(classifyCrash(CRASH_REASONS.water, 60, 5)).toBe('ditch')
    expect(classifyCrash(CRASH_REASONS.terrain, 120, 30)).toBe('impact')
    expect(classifyCrash(CRASH_REASONS.hardLanding, 70, 6)).toBe('skid')
    expect(classifyCrash(CRASH_REASONS.hardLanding, 70, 15)).toBe('impact')
    expect(classifyCrash(CRASH_REASONS.wingtip, 60, 1)).toBe('skid')
    expect(classifyCrash(CRASH_REASONS.nose, 30, 2)).toBe('skid')
    expect(classifyCrash(CRASH_REASONS.nose, 80, 2)).toBe('impact')
  })
})

describe('wreck motion', () => {
  it('an impact keeps moving, bounces and tumbles, never goes through the ground, and comes to rest', () => {
    const w = make('impact', { v: [0, -30, -120] })
    let lowest = Infinity
    let spun = 0
    run(w, 40, () => {
      lowest = Math.min(lowest, w.position.y)
      spun = Math.max(spun, Math.hypot(w.omega.x, w.omega.y, w.omega.z))
    })
    expect(lowest).toBeGreaterThanOrEqual(100)
    expect(spun).toBeGreaterThan(1)
    expect(w.hits).toBeGreaterThan(0)
    expect(w.resting).toBe(true)
    // It carried its momentum: well beyond where it hit, but not far (a few hundred metres).
    expect(-w.position.z).toBeGreaterThan(40)
    expect(-w.position.z).toBeLessThan(900)
  })

  it('a belly skid stays upright and slides to a stop in a plausible distance', () => {
    const w = make('skid', { v: [0, -1.5, -70], reason: CRASH_REASONS.belly, y: 2 })
    let maxTilt = 0
    run(w, 40, () => {
      // Tilt of the body's up axis from vertical: about 2 * |x, z| of the quaternion for small angles.
      maxTilt = Math.max(maxTilt, 2 * Math.hypot(w.orientation.x, w.orientation.z))
    })
    expect(w.resting).toBe(true)
    expect(maxTilt).toBeLessThan(0.25)
    const dist = -w.position.z
    // 70 m/s at 0.42 g: about 600 m.
    expect(dist).toBeGreaterThan(300)
    expect(dist).toBeLessThan(900)
  })

  it('a wingtip strike swings the aircraft round', () => {
    const w = make('skid', { v: [0, 0, -60], reason: CRASH_REASONS.wingtip })
    run(w, 8)
    // Yawed well away from where it started pointing (identity quaternion: y part is the heading).
    expect(Math.abs(w.orientation.y)).toBeGreaterThan(0.25)
  })

  it('a ditching loses its speed in seconds and goes under', () => {
    const w = make('ditch', { v: [0, -4, -75], ground: sea, y: 1, size: 60, reason: CRASH_REASONS.water })
    run(w, 3)
    expect(Math.hypot(w.velocity.x, w.velocity.z)).toBeLessThan(25)
    run(w, 25)
    expect(w.sunk).toBe(true)
    expect(-w.position.z).toBeLessThan(250)
  })

  it('is deterministic', () => {
    const a = make('impact', { v: [3, -20, -90] })
    const b = make('impact', { v: [3, -20, -90] })
    run(a, 10)
    run(b, 10)
    expect(a.position).toEqual(b.position)
    expect(a.orientation).toEqual(b.orientation)
  })
})
