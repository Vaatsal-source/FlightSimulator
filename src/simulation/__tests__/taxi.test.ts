import { describe, expect, it } from 'vitest'
import { groundSpawn, makeAircraft, run } from './helpers'

const forward = (s: ReturnType<typeof makeAircraft>['state']) => {
  const h = (s.headingDeg * Math.PI) / 180
  return s.velocity.x * Math.sin(h) - s.velocity.z * Math.cos(h)
}

describe('taxiing', () => {
  it.each(['a320', 'a350', 'trainer'] as const)('%s backs up at walking pace with the reverse key held, and stops with the brakes', (id) => {
    const sim = makeAircraft(id, groundSpawn())
    run(sim, 20, (s) => s.setControls({ throttle: 0, reverse: 1, brakes: 0 }))
    expect(forward(sim.state)).toBeLessThan(-2)
    expect(forward(sim.state)).toBeGreaterThan(-3.5)
    run(sim, 10, (s) => s.setControls({ reverse: 0, brakes: 1 }))
    expect(Math.abs(forward(sim.state))).toBeLessThan(0.2)
  })

  it('an airliner comes round sharply at taxi speed', () => {
    const sim = makeAircraft('a320', groundSpawn())
    run(sim, 60, (s) => s.setControls({ throttle: s.state.groundSpeed < 8 ? 0.35 : 0, brakes: 0 }))
    const from = sim.state.headingDeg
    run(sim, 10, (s) => s.setControls({ throttle: s.state.groundSpeed < 8 ? 0.35 : 0, yaw: 1 }))
    const turned = (sim.state.headingDeg - from + 360) % 360
    console.log('turned', turned.toFixed(1), 'deg in 10 s at', sim.state.groundSpeed.toFixed(1), 'm/s')
    expect(turned).toBeGreaterThan(40)
  })
})
