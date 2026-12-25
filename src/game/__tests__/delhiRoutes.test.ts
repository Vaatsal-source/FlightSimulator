// The routes of Indira Gandhi International: from a real stand along the real taxiways to every runway end, and back from every end.
// WORLD_ID must be 'delhi' for the airport to exist, so the world flag is set before the game's modules load.
import { describe, expect, it, vi } from 'vitest'

;(globalThis as { __FLYSIM_WORLD__?: string }).__FLYSIM_WORLD__ = 'delhi'

describe('VIDP routes', async () => {
  vi.resetModules()
  const { getAirport } = await import('../../config/airports')
  const { runwayEnds } = await import('../airportGeometry')
  const { planTaxiRoute } = await import('../groundOps')
  const length = (pts: { x: number; z: number }[]): number => pts.reduce((s, p, i) => (i === 0 ? 0 : s + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z)), 0)
  const { planArrivalRoute } = await import('../arrivalOps')
  const ends = runwayEnds(getAirport('vidp'))

  it('keeps the other taxiing aircraft away from the player\'s stand', async () => {
    const { GroundTraffic } = await import('../groundTraffic')
    for (const designator of ['10L', '28R', '09']) {
      const r = planTaxiRoute({ airportId: 'vidp', runwayEnd: designator }, 'a380')
      const traffic = new GroundTraffic(r)
      const pose = { visible: false, x: 0, z: 0, headingDeg: 0, lift: 0, pitchDeg: 0, speed: 0, model: 0, waiting: false, onRunway: false }
      for (let time = 0; time < 900; time += 3) {
        for (let k = 0; k < traffic.count; k++) {
          traffic.poseAt(k, time, pose)
          if (pose.visible && !pose.onRunway) expect(Math.hypot(pose.x - r.stand.x, pose.z - r.stand.z)).toBeGreaterThan(60)
        }
      }
    }
  })

  it('has the airport', () => {
    expect(ends.length).toBe(8)
  })

  it.each(ends.map((e) => [e.designator]))('runway %s: a departure from a stand reaches the hold short and the line-up point', (designator) => {
    for (let k = 0; k < 4; k++) {
      const r = planTaxiRoute({ airportId: 'vidp', runwayEnd: designator }, 'a320')
      expect(r.kind).toBe('departure')
      expect(r.points.length).toBeGreaterThan(6)
      for (const p of r.points) expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true)
      expect(r.holdIndex).toBeGreaterThan(2)
      expect(r.lineUpIndex).toBe(r.points.length - 1)
      expect(length(r.points)).toBeLessThan(15000)
      expect(r.bridge.length).toBeGreaterThan(5)
      expect(r.bridge.length).toBeLessThan(80)
    }
  })

  it.each(ends.map((e) => [e.designator]))('runway %s: an arrival leaves the runway and ends in a stand', (designator) => {
    const r = planArrivalRoute({ airportId: 'vidp', runwayEnd: designator }, 'a320')
    expect(r.kind).toBe('arrival')
    for (const p of r.points) expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true)
    const last = r.points[r.points.length - 1]
    expect(Math.hypot(last.x - r.stand.x, last.z - r.stand.z)).toBeLessThan(1)
    expect(length(r.points)).toBeLessThan(15000)
  })
})
