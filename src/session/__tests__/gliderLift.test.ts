import { describe, expect, it } from 'vitest'
import { thermalOf } from '../../simulation/lift'
import { getTerrainSampler } from '../../world/terrain/terrainSampler'
import { FlightSession } from '../FlightSession'

const FRAME = 1 / 60

/** A thermal over dry land on the island. */
function landThermal() {
  const t = getTerrainSampler()
  for (let i = -6; i < 6; i++) for (let j = -6; j < 6; j++) {
    const th = thermalOf(i, j)
    if (th && t.heightAt(th.x, th.z) > 10 && th.strength > 2.5 && Math.hypot(th.x, th.z) < 25000) return th
  }
  throw new Error('no thermal found')
}

function fly(sun: number): number {
  const th = landThermal()
  const place = { airportId: 'central', runwayEnd: '36' }
  const s = new FlightSession({ mode: 'freeFlight', aircraft: 'glider', place, onFinish: () => {} })
  s.reset('freeFlight', place)
  s.setLiftSun(sun)
  const ground = getTerrainSampler().heightAt(th.x, th.z)
  s.physics.reset({ position: { x: th.x, y: ground + 700, z: th.z }, headingDeg: 0, pitchDeg: 0, airspeed: 45, throttle: 0, flaps: 0, onGround: false, engineRunning: false })
  const y0 = s.physics.state.position.y
  for (let i = 0; i < 60 * 24; i++) s.frame(FRAME, false)
  return s.physics.state.position.y - y0
}

describe('a glider in rising air', () => {
  it('sinks slowly with no lift and does much better in a strong thermal', () => {
    const still = fly(0)
    const thermal = fly(1)
    expect(still).toBeLessThan(0)
    expect(still).toBeGreaterThan(-120)
    expect(thermal).toBeGreaterThan(still + 5)
  })
})
