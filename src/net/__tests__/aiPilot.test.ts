import { describe, expect, it } from 'vitest'
import { AiPilot, type PilotSkill } from '../aiPilot'
import { AircraftPhysics } from '../../simulation/AircraftPhysics'
import { createFlatTerrain } from '../../simulation/flatTerrain'
import { speedOfSound } from '../../simulation/atmosphere'
import type { AircraftId } from '../../config/aircraftCatalog'

const HARD: PilotSkill = { maxPull: 1, rollGain: 1, lag: 0.08, aimError: 0.01 }
const EASY: PilotSkill = { maxPull: 0.45, rollGain: 0.55, lag: 0.5, aimError: 0.07 }

function fly(id: AircraftId, skill: PilotSkill, goal: (s: AircraftPhysics['state']) => { x: number; y: number; z: number }, seconds: number, alt = 3000, speed = 230) {
  const sim = new AircraftPhysics({ terrain: createFlatTerrain(0), aircraft: id, spawn: { position: { x: 0, y: alt, z: 0 }, headingDeg: 0, pitchDeg: 0, airspeed: speed, throttle: 0.9, flaps: 0, onGround: false, gearUp: true } })
  void speedOfSound
  const pilot = new AiPilot(skill, () => 0.5)
  let minAgl = Infinity
  let maxG = 0
  const dt = 0.05
  for (let t = 0; t < seconds; t += dt) {
    const s = sim.state
    const c = pilot.command(s, goal(s), 230, 0, dt)
    sim.setControls({ pitch: c.pitch, roll: c.roll, yaw: c.yaw, throttle: c.throttle })
    for (let i = 0; i < Math.round(dt / sim.fixedDt); i++) sim.step()
    minAgl = Math.min(minAgl, sim.state.altitude)
    maxG = Math.max(maxG, sim.state.gForce)
    if (sim.state.crashed) break
  }
  return { sim, minAgl, maxG }
}

const dirTo = (s: AircraftPhysics['state'], x: number, y: number, z: number) => {
  const dx = x - s.position.x
  const dy = y - s.position.y
  const dz = z - s.position.z
  const n = Math.hypot(dx, dy, dz) || 1
  return { x: dx / n, y: dy / n, z: dz / n }
}

describe('the AI pilot flying the real flight model', () => {
  for (const id of ['f22', 'f18', 'mig23'] as AircraftId[]) {
    it(`${id}: turns towards a target off to the side and ends up pointing at it, without crashing`, () => {
      const target = { x: 6000, y: 3000, z: -1000 }
      const { sim } = fly(id, HARD, (s) => dirTo(s, target.x, target.y, target.z), 25)
      expect(sim.state.crashed).toBe(false)
      const s = sim.state
      const d = dirTo(s, target.x, target.y, target.z)
      // Heading vector from the heading angle.
      const h = (s.headingDeg * Math.PI) / 180
      const dot = Math.sin(h) * d.x + -Math.cos(h) * d.z
      expect(dot).toBeGreaterThan(0.9)
    })
  }

  it('turns about as hard as the aircraft can on hard, and no harder than the flight computer allows', () => {
    const { maxG } = fly('f18', HARD, (s) => dirTo(s, -6000, 3000, 3000), 15)
    expect(maxG).toBeGreaterThan(3)
    expect(maxG).toBeLessThan(10)
  })

  it('a timid pilot pulls less: it takes longer to come round than a good one', () => {
    const headingError = (skill: PilotSkill) => {
      const target = { x: -8000, y: 3000, z: 2000 }
      const { sim } = fly('f22', skill, (s) => dirTo(s, target.x, target.y, target.z), 6)
      const s = sim.state
      const d = dirTo(s, target.x, target.y, target.z)
      const h = (s.headingDeg * Math.PI) / 180
      return Math.acos(Math.max(-1, Math.min(1, Math.sin(h) * d.x + -Math.cos(h) * d.z)))
    }
    expect(headingError(EASY)).toBeGreaterThan(headingError(HARD))
  })

  it('pulls up and flies away from the ground when it is low and heading down', () => {
    const sim = new AircraftPhysics({ terrain: createFlatTerrain(0), aircraft: 'f22', spawn: { position: { x: 0, y: 700, z: 0 }, headingDeg: 0, pitchDeg: -25, airspeed: 230, throttle: 0.9, flaps: 0, onGround: false, gearUp: true } })
    const pilot = new AiPilot(HARD, () => 0.5)
    let low = Infinity
    for (let t = 0; t < 20; t += 0.05) {
      const s = sim.state
      // The goal points straight at the ground: the pilot must refuse.
      const c = pilot.command(s, { x: 0, y: -1, z: -0.01 }, 230, 0, 0.05)
      sim.setControls({ pitch: c.pitch, roll: c.roll, throttle: c.throttle })
      for (let i = 0; i < 6; i++) sim.step()
      low = Math.min(low, sim.state.altitude)
      if (sim.state.crashed) break
    }
    expect(sim.state.crashed).toBe(false)
    expect(low).toBeGreaterThan(40)
  })
})
