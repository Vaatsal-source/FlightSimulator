import { describe, expect, it } from 'vitest'
import type { AircraftId } from '../../config/aircraftCatalog'
import { makeAircraft, machSpawn } from '../../simulation/__tests__/helpers'
import { getManoeuvre, ManoeuvreDirector, minSpeedFor, MANOEUVRES, type ManoeuvreId } from '../manoeuvres'
import { speedOfSound } from '../../simulation/atmosphere'

function fly(id: AircraftId, fig: ManoeuvreId, speed = Math.max(230, minSpeedFor(getManoeuvre(fig), id) * 1.15), alt = 4500) {
  const sim = makeAircraft(id, machSpawn(speed / speedOfSound(alt), alt, { throttle: 0.9 }))
  for (let i = 0; i < 120 * 3; i++) {
    sim.setControls({ throttle: 0.9, pitch: 0, roll: 0 })
    sim.step()
  }
  const dir = new ManoeuvreDirector(id)
  const refusal = dir.engage(fig, sim.state)
  const start = { alt: sim.state.altitude, heading: sim.state.headingDeg }
  let ended = false
  let minAlt = sim.state.altitude
  let t = 0
  let maxG = 0
  for (; t < 90 && !ended; t += sim.fixedDt) {
    const c = { ...sim.state.controls, pitch: 0, roll: 0 }
    ended = dir.update(sim.state, c, sim.fixedDt)
    sim.setControls({ pitch: c.pitch, roll: c.roll, yaw: c.yaw, throttle: c.throttle })
    sim.step()
    minAlt = Math.min(minAlt, sim.state.altitude)
    maxG = Math.max(maxG, sim.state.gForce)
    if (sim.state.crashed) break
  }
  const headingChange = Math.abs(((sim.state.headingDeg - start.heading + 540) % 360) - 180)
  return { sim, refusal, headingChange: 180 - headingChange, ended, note: dir.note, start, minAlt, t, maxG }
}

describe('fighter manoeuvres', () => {
  const FIGHTERS: AircraftId[] = ['f22', 'f18', 'f35', 'rafale', 'mig23']
  for (const id of FIGHTERS) {
    for (const m of MANOEUVRES) {
      it(`${id}: ${m.name} completes without crashing`, () => {
        const r = fly(id, m.id)
        expect(r.refusal).toBeNull()
        expect(r.sim.state.crashed).toBe(false)
        expect(r.ended).toBe(true)
        expect(r.note, `note after ${r.t.toFixed(1)}s`).toBeNull()
        expect(r.minAlt).toBeGreaterThan(r.start.alt - 3000)
        expect(r.maxG).toBeLessThan(10.5)
        const turned = Math.abs(((r.sim.state.headingDeg - r.start.heading + 540) % 360) - 180)
        const reverse = ['immelmann', 'splitS', 'breakTurn'].includes(m.id)
        // The figure ends flying the way it began (or the opposite way for the reversing ones), upright.
        if (reverse) expect(turned, 'heading reversed').toBeGreaterThan(180 - 45)
        else expect(turned, 'heading kept').toBeLessThan(35)
        if (m.id === 'immelmann') expect(r.sim.state.altitude).toBeGreaterThan(r.start.alt + 200)
        if (m.id === 'splitS') expect(r.sim.state.altitude).toBeLessThan(r.start.alt - 200)
        if (m.id === 'loop') expect(Math.abs(r.sim.state.altitude - r.start.alt)).toBeLessThan(700)
        expect(Math.abs(r.sim.state.bankDeg), 'upright').toBeLessThan(60)
      }, 30000)
    }
  }
})
