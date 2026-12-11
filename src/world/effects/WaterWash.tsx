import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, Quaternion, Vector3 } from 'three'
import { getAircraft } from '../../config/aircraftCatalog'
import type { AircraftRenderState, TerrainSampler } from '../../simulation/types'
import { PuffSystem } from './PuffSystem'

const WHITE = new Color(0xffffff)
const MIST = new Color(0xc9dde8)
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/** Below this height above the water (scaled by the aircraft's size) the sea starts to feel it. */
const REACH = 22
/** Speed (m/s) at which the wash is full strength; under a walking pace nothing happens. */
const FULL_SPEED = 70

/**
 * Flying low over the sea: the jet blast and the wingtip vortices hit the water and throw it up. Two tall plumes of mist stand up
 * behind the engines (the picture of a fighter skimming the waves) with a V of foam on the sea behind them that stays where the aircraft
 * has been and slowly fades. Stronger the lower and the faster, bigger for a bigger aircraft. One particle pool.
 */
export function WaterWash({ renderState, terrain }: { renderState: AircraftRenderState; terrain: TerrainSampler }) {
  const puffs = useMemo(() => new PuffSystem(420, false), [])
  useEffect(() => () => puffs.dispose(), [puffs])
  const st = useMemo(() => ({ acc: 0, foam: 0, q: new Quaternion(), v: new Vector3(), right: new Vector3() }), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const rs = renderState
    if (!rs.crashed && !rs.frozen && !rs.onGround && rs.aircraftId !== 'seaplane') {
      const geo = getAircraft(rs.aircraftId).geometry
      const sc = Math.max(0.6, geo.wingspan / 12)
      // Over water only (the sea, a lake): the surface under the aircraft is water.
      const over = terrain.surfaceAt(rs.position.x, rs.position.z) === 'water'
      const h = rs.position.y // height of the aircraft's centre above the sea (sea level is 0)
      const reach = REACH * Math.sqrt(sc)
      const low = Math.max(0, Math.min(1, 1 - h / reach))
      const fast = Math.max(0, Math.min(1, (rs.airspeed - 25) / (FULL_SPEED - 25)))
      const k = over ? low * low * fast : 0
      if (k > 0.03) {
        st.q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
        st.right.set(1, 0, 0).applyQuaternion(st.q)
        // Where the wash meets the water: straight below the aircraft, a little behind its centre.
        const back = st.v.set(0, 0, 1).applyQuaternion(st.q)
        const bx = back.x
        const bz = back.z
        const bl = Math.hypot(bx, bz) || 1
        const lateral = Math.min(geo.wingspan * 0.1, 3.2) + 0.3
        st.acc += 95 * k * Math.min(rawDt, 0.2)
        st.foam += 40 * k * Math.min(rawDt, 0.2)
        const vx = rs.velocity.x
        const vz = rs.velocity.z
        while (st.acc >= 1) {
          st.acc -= 1
          const side = Math.random() < 0.5 ? -1 : 1
          const along = rnd(2, 9) * sc
          const px = rs.position.x + st.right.x * side * lateral + (bx / bl) * along
          const pz = rs.position.z + st.right.z * side * lateral + (bz / bl) * along
          // A column that goes up and spreads: fast at the base, thinning and widening as it rises.
          puffs.spawn({
            x: px,
            y: 0.4,
            z: pz,
            vx: vx * 0.2 + rnd(-2.5, 2.5) + side * rnd(0, 2.2),
            vy: rnd(7, 19) * k * Math.sqrt(sc),
            vz: vz * 0.2 + rnd(-2.5, 2.5),
            size0: 2.4 * sc,
            size1: rnd(9, 15) * sc,
            life: rnd(1.5, 2.6),
            alpha: 0.5 * k,
            color0: WHITE,
            color1: MIST,
            gravity: -2.5,
            drag: 0.55,
          })
        }
        while (st.foam >= 1) {
          st.foam -= 1
          // The foamy V on the water: flat puffs left in the aircraft's track that widen and fade.
          const side = Math.random() < 0.5 ? -1 : 1
          puffs.spawn({
            x: rs.position.x + st.right.x * side * lateral * rnd(0.6, 1.6),
            y: 0.15,
            z: rs.position.z + st.right.z * side * lateral * rnd(0.6, 1.6),
            vx: side * st.right.x * rnd(1.5, 4),
            vy: 0.05,
            vz: side * st.right.z * rnd(1.5, 4),
            size0: 3 * sc,
            size1: rnd(9, 15) * sc,
            life: rnd(3.5, 5.5),
            alpha: 0.28 * k,
            color0: WHITE,
            color1: MIST,
            drag: 0.6,
          })
        }
      }
    }
    puffs.update(dt)
  })

  return <primitive object={puffs.mesh} />
}
