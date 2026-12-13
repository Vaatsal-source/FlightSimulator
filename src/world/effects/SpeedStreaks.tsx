import { useAir } from '../environment/airContext'
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { AdditiveBlending, BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Vector3 } from 'three'
import type { AircraftRenderState } from '../../simulation/types'
import type { Flyby } from '../remote/Flyby'

/** Streaks per quality level at full speed. */
const COUNT = { low: 18, medium: 28, high: 42 } as const
/** Speeds (m/s) where they begin to show and where they are at full strength. */
const FROM = 55
const TO = 240
const NEAR = 18
const FAR = 150

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * Air streaks: fine bright lines that hang in the air round the aircraft and rush past as it flies through them (dust, spray, haze:
 * the specks a real pilot sees streaming by). From far away the ground barely moves, so without them 80 m/s and 300 m/s look the
 * same; with them the speed is plain. They are fixed in the world, so they pass at exactly the aircraft's real speed, and they
 * stretch with it. Nothing shows below ~100 knots. How many are drawn, and how strong, scales with speed and the quality level.
 */
export function SpeedStreaks({ renderState, quality, flyby }: { renderState: AircraftRenderState; quality: 'low' | 'medium' | 'high'; flyby: Flyby }) {
  const air = useAir()
  const camera = useThree((s) => s.camera)
  const max = COUNT[quality]

  const sim = useMemo(() => {
    const positions = new Float32Array(max * 6)
    const geometry = new BufferGeometry()
    const attr = new BufferAttribute(positions, 3)
    attr.setUsage(35048)
    geometry.setAttribute('position', attr)
    geometry.setDrawRange(0, 0)
    const material = new LineBasicMaterial({ color: 0x8d9bab, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false })
    const lines = new LineSegments(geometry, material)
    lines.frustumCulled = false
    lines.renderOrder = 7
    // Anchor of each streak in the world (m).
    const anchor = new Float32Array(max * 3)
    for (let i = 0; i < max; i++) anchor[i * 3 + 1] = -1e6
    return { positions, geometry, attr, material, lines, anchor, fwd: new Vector3(), right: new Vector3(), up: new Vector3() }
  }, [max])

  useEffect(
    () => () => {
      sim.geometry.dispose()
      sim.material.dispose()
    },
    [sim],
  )

  useFrame((_, delta) => {
    const rs = renderState
    const v = rs.velocity
    const relative = sim.fwd.set(v.x - air.windX, v.y - air.vertical, v.z - air.windZ)
    const speed = relative.length()
    const k = rs.crashed || rs.frozen ? 0 : Math.max(0, Math.min(1, (speed - FROM) / (TO - FROM)))
    if (k <= 0.001) {
      sim.geometry.setDrawRange(0, 0)
      sim.material.opacity = 0
      return
    }
    const n = Math.max(8, Math.round(max * (0.35 + 0.65 * k)))
    const fwd = relative.normalize()
    // Two axes across the flight direction, to spread new streaks around the view.
    const up = sim.up.set(0, 1, 0)
    const right = sim.right.crossVectors(fwd, up)
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0)
    right.normalize()
    up.crossVectors(right, fwd).normalize()
    const c = camera.position
    const len = Math.min(24, 1.5 + speed * 0.045) * (1 + 0.65 * flyby.strength)
    const a = sim.anchor
    const p = sim.positions
    for (let i = 0; i < n; i++) {
      let x = a[i * 3] + air.windX * delta
      let y = a[i * 3 + 1] + air.vertical * delta
      let z = a[i * 3 + 2] + air.windZ * delta
      const dx = x - c.x
      const dy = y - c.y
      const dz = z - c.z
      const ahead = dx * fwd.x + dy * fwd.y + dz * fwd.z
      // Behind the camera, or left far behind the flight path: put a fresh one ahead, spread across the view.
      if (ahead < NEAR * 0.3 || dx * dx + dy * dy + dz * dz > FAR * FAR * 1.4) {
        const dist = rnd(NEAR, FAR)
        // Mostly off to the sides and above/below the nose, where the eye notices motion, and not straight down the middle.
        const ang = rnd(0, Math.PI * 2)
        const spread = dist * rnd(0.12, 0.7)
        x = c.x + fwd.x * dist + (right.x * Math.cos(ang) + up.x * Math.sin(ang)) * spread
        y = c.y + fwd.y * dist + (right.y * Math.cos(ang) + up.y * Math.sin(ang)) * spread
        z = c.z + fwd.z * dist + (right.z * Math.cos(ang) + up.z * Math.sin(ang)) * spread
      }
      a[i * 3] = x
      a[i * 3 + 1] = y
      a[i * 3 + 2] = z
      // The streak trails back along the flight path from its anchor.
      p[i * 6] = x
      p[i * 6 + 1] = y
      p[i * 6 + 2] = z
      p[i * 6 + 3] = x - fwd.x * len
      p[i * 6 + 4] = y - fwd.y * len
      p[i * 6 + 5] = z - fwd.z * len
    }
    sim.attr.needsUpdate = true
    sim.geometry.setDrawRange(0, n * 2)
    sim.material.opacity = (0.095 + air.density * 0.22 + air.rain * 0.08 + flyby.strength * 0.13) * k
  })

  return <primitive object={sim.lines} />
}
