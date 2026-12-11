import { describe, expect, it } from 'vitest'
import { STRIKE_MUNITIONS, StrikeRange } from '../strike'

const flat = () => 10
const DT = 1 / 60

function fall(r: StrikeRange, seconds = 30) {
  const events = []
  for (let t = 0; t < seconds; t += DT) events.push(...r.step(DT))
  return events
}

describe('the strike range', () => {
  it('a munition released over the target destroys it', () => {
    const r = new StrikeRange({ x: 0, z: 0 }, flat)
    expect(r.release({ x: 5, y: 200, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })).not.toBeNull()
    const events = fall(r)
    expect(events.some((e) => e.type === 'destroyed')).toBe(true)
    expect(r.view().destroyed).toBe(true)
  })

  it('a munition from a fast, level pass falls ahead of the release point', () => {
    const r = new StrikeRange({ x: 0, z: -2000 }, flat)
    r.release({ x: 0, y: 310, z: 0 }, { x: 0, y: 0, z: -200 }, { x: 0, y: 0, z: -1 })
    const burst = fall(r).find((e) => e.type === 'burst')
    expect(burst && burst.type === 'burst' && burst.at.z).toBeLessThan(-1500)
  })

  it('misses use the munitions up; with none left and the target standing, the range is lost', () => {
    const r = new StrikeRange({ x: 0, z: 0 }, flat)
    for (let i = 0; i < STRIKE_MUNITIONS; i++) {
      expect(r.release({ x: 3000, y: 200, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })).not.toBeNull()
      fall(r, 10)
    }
    expect(r.release({ x: 3000, y: 200, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })).toBeNull()
    expect(r.view().outOfMunitions).toBe(true)
    expect(r.view().destroyed).toBe(false)
  })

  it('needs a short pause between releases', () => {
    const r = new StrikeRange({ x: 0, z: 0 }, flat)
    expect(r.release({ x: 0, y: 200, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })).not.toBeNull()
    expect(r.release({ x: 0, y: 200, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })).toBeNull()
  })
})
