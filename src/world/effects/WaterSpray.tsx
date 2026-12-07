import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, Quaternion, Vector3 } from 'three'
import { getAircraft } from '../../config/aircraftCatalog'
import type { AircraftRenderState } from '../../simulation/types'
import { PuffSystem } from './PuffSystem'

const WHITE = new Color(0xffffff)
const FOAM = new Color(0xcfe6ee)
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * A floatplane on the water throws up a bow wave and a wake: white spray at the front of each float that grows as it picks up speed, and
 * a trail of foam behind that fades. Nothing while it is airborne or standing still.
 */
export function WaterSpray({ renderState }: { renderState: AircraftRenderState }) {
  const puffs = useMemo(() => new PuffSystem(220, false), [])
  useEffect(() => () => puffs.dispose(), [puffs])
  const st = useMemo(() => ({ acc: 0, q: new Quaternion(), v: new Vector3() }), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const rs = renderState
    if (rs.aircraftId === 'seaplane' && rs.onGround && !rs.crashed && !rs.frozen && rs.position.y < 4) {
      const speed = rs.airspeed
      // Strongest on the plane (the floats skimming), nothing under a walking pace.
      const k = Math.max(0, Math.min(1, (speed - 2) / 14))
      if (k > 0.02) {
        st.acc += 70 * k * Math.min(rawDt, 0.2)
        st.q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
        const g = getAircraft('seaplane').geometry.gear
        while (st.acc >= 1) {
          st.acc -= 1
          for (const side of [-1, 1]) {
            // At the bow of the float, and a foam trail at its stern.
            const bow = Math.random() < 0.6
            st.v.set(side * g.mainLeft.z * 0 + side * 1.6, g.mainLeft.y, bow ? g.nose.z + 0.3 : g.mainLeft.z + 1.4)
            st.v.applyQuaternion(st.q)
            puffs.spawn({
              x: rs.position.x + st.v.x,
              y: Math.max(0.2, rs.position.y + st.v.y + 0.2),
              z: rs.position.z + st.v.z,
              vx: side * rnd(0.8, 2.4) + (Math.random() - 0.5),
              vy: bow ? rnd(1.5, 3.2) * k : rnd(0.1, 0.4),
              vz: (Math.random() - 0.5) * 1.2,
              size0: bow ? 0.6 : 0.9,
              size1: bow ? rnd(2.2, 3.6) : rnd(1.6, 2.6),
              life: bow ? rnd(0.5, 0.9) : rnd(1.4, 2.2),
              alpha: bow ? 0.55 * k : 0.35 * k,
              color0: WHITE,
              color1: FOAM,
              gravity: bow ? 4 : 0,
              drag: 0.8,
            })
          }
        }
      }
    }
    puffs.update(dt)
  })

  return <primitive object={puffs.mesh} />
}
