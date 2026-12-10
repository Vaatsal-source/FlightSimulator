import { describe, expect, it } from 'vitest'
import { radarContacts } from '../radarContacts'

const own = { position: { x: 0, y: 3000, z: 0 }, headingDeg: 0, groundSpeed: 250, verticalSpeed: 0 }
const other = (x: number, y: number, z: number, vx = 0, vz = 0) => ({ id: 'e', position: { x, y, z }, velocity: { x: vx, y: 0, z: vz } })

describe('radar contacts', () => {
  it('shows a near enemy ahead at the top of the scope, and one to the right on the right', () => {
    const [ahead] = radarContacts(own, [other(0, 3000, -3000)])
    expect(ahead.x).toBeCloseTo(0)
    expect(ahead.y).toBeGreaterThan(0)
    const [right] = radarContacts(own, [other(3000, 3000, 0)])
    expect(right.x).toBeGreaterThan(0)
    expect(Math.abs(right.y)).toBeLessThan(0.01)
  })

  it('hides a far enemy that is not coming at you, but shows an oncoming one up to 12 km', () => {
    expect(radarContacts(own, [other(0, 3000, -9000, 0, -320)])).toHaveLength(0) // far, and pulling away from you
    const far = radarContacts(own, [other(0, 3000, -9000, 0, 250)])
    expect(far).toHaveLength(1)
    expect(far[0].oncoming).toBe(true)
    expect(radarContacts(own, [other(0, 3000, -13000, 0, 250)])).toHaveLength(0) // beyond the scope
  })

  it('marks a close enemy that is moving away as not oncoming, and reports its height difference and course', () => {
    const [c] = radarContacts(own, [other(1000, 3800, -1000, 0, -300)])
    expect(c.oncoming).toBe(false)
    expect(c.dy).toBe(800)
    expect(c.course).toBeCloseTo(0)
  })

  it('turns with your heading', () => {
    const [c] = radarContacts({ ...own, headingDeg: 90 }, [other(3000, 3000, 0)])
    // Flying east, an enemy to the east is dead ahead.
    expect(c.x).toBeCloseTo(0)
    expect(c.y).toBeGreaterThan(0)
  })
})
