import { describe, expect, it } from 'vitest'
import { AIRPORTS } from '../../../config/airports'
import { buildAirportPlan } from '../plan'
import { airportLayout, inRect } from '../../../game/airportGeometry'

describe('airport fillets (the rounded corners of the connectors)', () => {
  it('are filled by a fan from their first point (the corner) without spilling outside the shape', () => {
    let checked = 0
    for (const a of AIRPORTS) {
      if (a.class === 'carrier' || a.class === 'seaport') continue
      for (const f of buildAirportPlan(a).fillets) {
        // Polygon area (shoelace) against the summed area of the triangles fanned from pts[0], taken unsigned: equal only if the fan stays inside.
        let poly = 0
        for (let i = 0; i < f.pts.length; i++) {
          const p = f.pts[i], q = f.pts[(i + 1) % f.pts.length]
          poly += p.x * q.z - q.x * p.z
        }
        let fan = 0
        for (let i = 1; i < f.pts.length - 1; i++) {
          const a0 = f.pts[0], b = f.pts[i], c = f.pts[i + 1]
          fan += Math.abs((b.x - a0.x) * (c.z - a0.z) - (c.x - a0.x) * (b.z - a0.z))
        }
        expect(Math.abs(poly)).toBeGreaterThan(0)
        expect(fan / Math.abs(poly)).toBeCloseTo(1, 2)
        // Wound face up, like the paving quads.
        expect(poly).toBeLessThan(0)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(20)
  })

  it('only round a corner where the strip beside the connector really has an edge (nothing curves off past the end of a runway or taxiway)', () => {
    let checked = 0
    for (const a of AIRPORTS) {
      if (a.class === 'carrier' || a.class === 'seaport') continue
      const lay = airportLayout(a)
      const strips = [...lay.runways, lay.taxiway, lay.apron, ...Object.values(lay.runwayTaxiways)]
      for (const f of lay.fillets) {
        // pts[1] is the far end of the curve along the strip's edge: it has to be on the strip.
        expect(strips.some((s) => inRect(s, f[1].x, f[1].z, 0.6))).toBe(true)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(10)
  })
})
