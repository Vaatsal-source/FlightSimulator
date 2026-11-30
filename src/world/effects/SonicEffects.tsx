import { useMemo, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, Quaternion, Vector3 } from 'three'
import type { AircraftRenderState } from '../../simulation/types'
import { getTelemetry } from '../../state/telemetry'
import { PuffSystem } from './PuffSystem'

const WHITE = new Color(0xffffff)
const MIST = new Color(0xdfe9f2)
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * Going through the sound barrier, the F-22 (for now the only aircraft with it) wears a Prandtl-Glauert vapour cloud: the sudden drop
 * in pressure behind the shock condenses the water in the air into a white mist that wraps the rear fuselage and washes over the
 * wings. It builds as the aircraft nears Mach 1, is thickest at Mach 1 and snaps off just after, leaving a short cone of mist in the
 * air behind it, which is the picture everyone knows from the photographs. A few draw calls: one particle pool.
 */
export function SonicEffects({ renderState }: { renderState: AircraftRenderState }) {
  const puffs = useMemo(() => new PuffSystem(150, false), [])
  useEffect(() => () => puffs.dispose(), [puffs])
  const st = useMemo(() => ({ acc: 0, q: new Quaternion(), v: new Vector3() }), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const rs = renderState
    if (rs.aircraftId === 'f22' && !rs.crashed && !rs.frozen && !rs.onGround) {
      const mach = getTelemetry().mach
      // Builds over about 0.12 Mach before 1, falls away over about 0.2 after it.
      const x = mach - 1
      const sigma = x < 0 ? 0.07 : 0.11
      const strength = Math.exp(-(x * x) / (2 * sigma * sigma))
      // Moist air only: thins out toward the stratosphere.
      const air = Math.max(0, Math.min(1, (9500 - rs.position.y) / 5500))
      const s = strength * air
      if (s > 0.04) {
        st.acc += 170 * s * Math.min(rawDt, 0.2)
        st.q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
        while (st.acc >= 1) {
          st.acc -= 1
          if (Math.random() < 0.55) {
            // A ring round the rear fuselage.
            const a = rnd(0, Math.PI * 2)
            const r = rnd(2, 3.4)
            st.v.set(Math.cos(a) * r, Math.sin(a) * r * 0.8, rnd(1.2, 4.2))
          } else {
            // Over the wings: the raised mist sheet above each one.
            const side = Math.random() < 0.5 ? -1 : 1
            st.v.set(side * rnd(1.4, 6.4), rnd(0.25, 0.9), rnd(0.8, 5))
          }
          st.v.applyQuaternion(st.q)
          puffs.spawn({
            x: rs.position.x + st.v.x,
            y: rs.position.y + st.v.y,
            z: rs.position.z + st.v.z,
            vx: st.v.x * 0.35,
            vy: st.v.y * 0.35,
            vz: st.v.z * 0.35,
            size0: 3,
            size1: rnd(7, 11),
            life: rnd(1.1, 1.7),
            alpha: 0.6 * Math.min(1, s * 1.3),
            color0: WHITE,
            color1: MIST,
            drag: 0.4,
          })
        }
      }
    }
    puffs.update(dt)
  })

  return <primitive object={puffs.mesh} />
}
