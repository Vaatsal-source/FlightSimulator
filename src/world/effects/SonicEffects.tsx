import { useMemo, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, Color, ConeGeometry, DoubleSide, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three'
import { playSonicBoom } from '../../audio/combatSounds'
import { useGameStore } from '../../state/gameStore'
import type { AircraftRenderState } from '../../simulation/types'
import { getAircraft, isFighter } from '../../config/aircraftCatalog'
import { getTelemetry } from '../../state/telemetry'
import { PuffSystem } from './PuffSystem'

const WHITE = new Color(0xffffff)
const MIST = new Color(0xdfe9f2)
const HOT = new Color(0xffd9a0)
const EMBER = new Color(0xff7a2a)
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * Going through the sound barrier, every fighter wears a Prandtl-Glauert vapour cloud: the sudden drop
 * in pressure behind the shock condenses the water in the air into a white mist that wraps the rear fuselage and washes over the
 * wings. It builds as the aircraft nears Mach 1, is thickest at Mach 1 and snaps off just after, leaving a short cone of mist in the
 * air behind it, which is the picture everyone knows from the photographs. A few draw calls: one particle pool.
 */
export function SonicEffects({ renderState }: { renderState: AircraftRenderState }) {
  const puffs = useMemo(() => new PuffSystem(150, false), [])
  useEffect(() => () => puffs.dispose(), [puffs])
  const st = useMemo(() => ({ acc: 0, hot: 0, lastMach: 0, q: new Quaternion(), v: new Vector3() }), [])
  // The condensation cone of the photographs: a pale shell opening behind the wings, fading towards its rim and its tip.
  const cone = useMemo(() => {
    const h = 9
    const geo = new ConeGeometry(4.6, h, 40, 1, true)
    // Apex forward (towards the nose, -Z) at the origin, opening aft.
    geo.rotateX(-Math.PI / 2)
    geo.translate(0, 0, h / 2)
    const c = document.createElement('canvas')
    c.width = 2
    c.height = 64
    const g = c.getContext('2d')
    if (g) {
      // Along the cone (the texture's V): transparent at the apex, densest a third of the way back, thinning to the open end.
      const grad = g.createLinearGradient(0, 0, 0, 64)
      grad.addColorStop(0, '#000000')
      grad.addColorStop(0.18, '#9a9a9a')
      grad.addColorStop(0.4, '#ffffff')
      grad.addColorStop(0.75, '#808080')
      grad.addColorStop(1, '#000000')
      g.fillStyle = grad
      g.fillRect(0, 0, 2, 64)
    }
    const map = new CanvasTexture(c)
    const mat = new MeshBasicMaterial({ color: 0xf2f7fb, alphaMap: map, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide })
    const mesh = new Mesh(geo, mat)
    mesh.frustumCulled = false
    mesh.visible = false
    mesh.renderOrder = 3
    return { mesh, geo, mat, map }
  }, [])
  useEffect(
    () => () => {
      cone.geo.dispose()
      cone.mat.dispose()
      cone.map.dispose()
    },
    [cone],
  )

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const rs = renderState
    if (!(isFighter(rs.aircraftId) && !rs.crashed && !rs.frozen && !rs.onGround)) cone.mesh.visible = false
    if (isFighter(rs.aircraftId) && !rs.crashed && !rs.frozen && !rs.onGround) {
      // The boom itself: the moment the aircraft passes Mach 1 (either way), a thump and a ring of mist flung out round it.
      const m = getTelemetry().mach
      if (st.lastMach > 0 && (st.lastMach - 1) * (m - 1) < 0 && Math.abs(m - st.lastMach) < 0.2) {
        playSonicBoom(useGameStore.getState().settings.masterVolume)
        const ringSc = getAircraft(rs.aircraftId).geometry.wingspan / 13.56
        st.q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
        for (let i = 0; i < 46; i++) {
          const a = (i / 46) * Math.PI * 2
          st.v.set(Math.cos(a) * 2.5 * ringSc, Math.sin(a) * 2.5 * ringSc, 1.5 * ringSc).applyQuaternion(st.q)
          puffs.spawn({ x: rs.position.x + st.v.x, y: rs.position.y + st.v.y, z: rs.position.z + st.v.z, vx: st.v.x * 5, vy: st.v.y * 5, vz: st.v.z * 5, size0: 3 * ringSc, size1: 9 * ringSc, life: 1.4, alpha: 0.5, color0: WHITE, color1: MIST, drag: 0.35 })
        }
      }
      st.lastMach = m
      // Everything scales with the airframe (the F-22's 13.6 m span is the reference).
      const sc = getAircraft(rs.aircraftId).geometry.wingspan / 13.56
      const mach = getTelemetry().mach
      // Builds over about 0.12 Mach before 1, falls away over about 0.2 after it.
      const x = mach - 1
      const sigma = x < 0 ? 0.07 : 0.11
      const strength = Math.exp(-(x * x) / (2 * sigma * sigma))
      // Moist air only: thins out toward the stratosphere.
      const air = Math.max(0, Math.min(1, (9500 - rs.position.y) / 5500))
      const s = strength * air
      // The cone: pale, wrapped round the rear fuselage, wider and denser the closer to Mach 1.
      cone.mesh.visible = s > 0.03
      if (cone.mesh.visible) {
        cone.mat.opacity = Math.min(0.62, s * 0.7)
        st.q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
        st.v.set(0, 0.15 * sc, 1.2 * sc).applyQuaternion(st.q)
        cone.mesh.position.set(rs.position.x + st.v.x, rs.position.y + st.v.y, rs.position.z + st.v.z)
        cone.mesh.quaternion.copy(st.q)
        cone.mesh.scale.set(sc * (0.9 + 0.35 * s), sc * (0.9 + 0.35 * s), sc * (0.9 + 0.2 * s))
      }
      if (s > 0.04) {
        st.acc += 170 * s * Math.min(rawDt, 0.2)
        st.q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
        while (st.acc >= 1) {
          st.acc -= 1
          if (Math.random() < 0.55) {
            // A ring round the rear fuselage.
            const a = rnd(0, Math.PI * 2)
            const r = rnd(2, 3.4) * sc
            st.v.set(Math.cos(a) * r, Math.sin(a) * r * 0.8, rnd(1.2, 4.2) * sc)
          } else {
            // Over the wings: the raised mist sheet above each one.
            const side = Math.random() < 0.5 ? -1 : 1
            st.v.set(side * rnd(1.4, 6.4) * sc, rnd(0.25, 0.9), rnd(0.8, 5) * sc)
          }
          st.v.applyQuaternion(st.q)
          puffs.spawn({
            x: rs.position.x + st.v.x,
            y: rs.position.y + st.v.y,
            z: rs.position.z + st.v.z,
            vx: st.v.x * 0.35,
            vy: st.v.y * 0.35,
            vz: st.v.z * 0.35,
            size0: 3 * sc,
            size1: rnd(7, 11) * sc,
            life: rnd(1.1, 1.7),
            alpha: 0.6 * Math.min(1, s * 1.3),
            color0: WHITE,
            color1: MIST,
            drag: 0.4,
          })
        }
      }
    }
    // Hypersonic flight (above about Mach 1.6): the shock-heated air streams off the tail in a glowing trail, brighter the faster it goes.
    if (isFighter(rs.aircraftId) && !rs.crashed && !rs.frozen && !rs.onGround) {
      const mach = getTelemetry().mach
      const heat = Math.max(0, Math.min(1, (mach - 1.5) / 1.2))
      if (heat > 0.02) {
        const sc = getAircraft(rs.aircraftId).geometry.wingspan / 13.56
        st.hot += 120 * heat * Math.min(rawDt, 0.2)
        st.q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
        while (st.hot >= 1) {
          st.hot -= 1
          const a = rnd(0, Math.PI * 2)
          st.v.set(Math.cos(a) * 0.5 * sc, Math.sin(a) * 0.5 * sc, getAircraft(rs.aircraftId).geometry.length * 0.5)
          st.v.applyQuaternion(st.q)
          puffs.spawn({
            x: rs.position.x + st.v.x,
            y: rs.position.y + st.v.y,
            z: rs.position.z + st.v.z,
            vx: 0,
            vy: 0,
            vz: 0,
            size0: 1.2 * sc,
            size1: rnd(3, 5) * sc,
            life: rnd(0.35, 0.6),
            alpha: 0.5 * heat,
            color0: HOT,
            color1: EMBER,
            drag: 0.3,
          })
        }
      }
    }
    puffs.update(dt)
  })

  return (
    <>
      <primitive object={puffs.mesh} />
      <primitive object={cone.mesh} />
    </>
  )
}
