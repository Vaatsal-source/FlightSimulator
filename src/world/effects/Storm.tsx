import { useAir } from '../environment/airContext'
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { AdditiveBlending, BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Vector3 } from 'three'
import type { AircraftRenderState, TerrainSampler } from '../../simulation/types'
import { fxBus } from '../../state/fxBus'

/** Rain streaks per quality level. */
const RAIN = { low: 420, medium: 680, high: 1000 } as const
/** The box of air round the camera in which rain is drawn (half sizes, m). */
const BOX = { x: 34, y: 22, z: 34 }
/** Drops fall this fast (m/s), with a push from the wind. */
const FALL = 13
const BOLT_SEGMENTS = 16

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * A thunderstorm: rain that streaks past the aircraft (slanted by the aircraft's own speed, so it is near-horizontal at high speed),
 * and lightning: a jagged bolt from the cloud base to the ground a few kilometres away, with a screen flash (components/LightningFlash)
 * and thunder that arrives later, by the distance (the audio reads fxBus.thunder). The look of the sky, cloud and haze comes from the
 * weather preset itself (world/environment/constants.ts); this adds the moving parts. Two draw calls.
 */
export function Storm({ renderState, quality, terrain, lightning = true }: { renderState: AircraftRenderState; quality: 'low' | 'medium' | 'high'; terrain: TerrainSampler; lightning?: boolean }) {
  const air = useAir()
  const camera = useThree((s) => s.camera)
  const count = RAIN[quality]

  const sim = useMemo(() => {
    const rain = new Float32Array(count * 6)
    const rainGeo = new BufferGeometry()
    const rainAttr = new BufferAttribute(rain, 3)
    rainAttr.setUsage(35048)
    rainGeo.setAttribute('position', rainAttr)
    const rainMat = new LineBasicMaterial({ color: 0xa9b8c8, transparent: true, opacity: 0.42, depthWrite: false, fog: false })
    const rainLines = new LineSegments(rainGeo, rainMat)
    rainLines.frustumCulled = false
    rainLines.renderOrder = 7
    const drops = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      drops[i * 3] = rnd(-BOX.x, BOX.x)
      drops[i * 3 + 1] = rnd(-BOX.y, BOX.y)
      drops[i * 3 + 2] = rnd(-BOX.z, BOX.z)
    }

    // One bolt: a trunk and two branches, three jittered copies of each so it has some thickness at distance.
    const boltPositions = new Float32Array(BOLT_SEGMENTS * 3 * 2 * 3 * 3)
    const boltGeo = new BufferGeometry()
    const boltAttr = new BufferAttribute(boltPositions, 3)
    boltAttr.setUsage(35048)
    boltGeo.setAttribute('position', boltAttr)
    boltGeo.setDrawRange(0, 0)
    const boltMat = new LineBasicMaterial({ color: 0xdbe6ff, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, fog: false })
    const bolt = new LineSegments(boltGeo, boltMat)
    bolt.frustumCulled = false
    bolt.renderOrder = 8
    return { rain, rainGeo, rainAttr, rainMat, rainLines, drops, boltPositions, boltGeo, boltAttr, boltMat, bolt }
  }, [count])

  const st = useMemo(() => ({ next: 3, boltAt: -1e9, boltStrength: 0, vel: new Vector3(), v: new Vector3() }), [])

  useEffect(() => {
    return () => {
      fxBus.rain = 0
      sim.rainGeo.dispose()
      sim.rainMat.dispose()
      sim.boltGeo.dispose()
      sim.boltMat.dispose()
    }
  }, [sim])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const rs = renderState
    const c = camera.position
    // Drops are fixed in the air and the camera flies through them: each streak points along the drop's velocity relative to the camera.
    fxBus.rain = air.rain
    sim.rainMat.opacity = 0.42 * air.rain
    if (rs.frozen) return
    st.vel.set(air.windX - rs.velocity.x, -FALL - rs.velocity.y, air.windZ - rs.velocity.z)
    const rel = st.vel
    const speed = Math.max(0.01, rel.length())
    const len = Math.min(14, Math.max(1.6, 0.045 * speed))
    const dx = (rel.x / speed) * len
    const dy = (rel.y / speed) * len
    const dz = (rel.z / speed) * len
    const d = sim.drops
    const p = sim.rain
    // The air moves with the camera frame: drops advance by the wind and fall, and wrap round the box.
    for (let i = 0; i < count; i++) {
      let x = d[i * 3] + rel.x * dt
      let y = d[i * 3 + 1] + (-FALL - rs.velocity.y) * dt
      let z = d[i * 3 + 2] + rel.z * dt
      if (x > BOX.x) x -= 2 * BOX.x
      else if (x < -BOX.x) x += 2 * BOX.x
      if (y > BOX.y) y -= 2 * BOX.y
      else if (y < -BOX.y) y += 2 * BOX.y
      if (z > BOX.z) z -= 2 * BOX.z
      else if (z < -BOX.z) z += 2 * BOX.z
      d[i * 3] = x
      d[i * 3 + 1] = y
      d[i * 3 + 2] = z
      p[i * 6] = c.x + x
      p[i * 6 + 1] = c.y + y
      p[i * 6 + 2] = c.z + z
      p[i * 6 + 3] = c.x + x - dx
      p[i * 6 + 4] = c.y + y - dy
      p[i * 6 + 5] = c.z + z - dz
    }
    sim.rainAttr.needsUpdate = true

    // Lightning every so often, somewhere ahead or beside the camera.
    const now = performance.now()
    st.next -= dt
    if (lightning && st.next <= 0 && air.rain > 0.1) {
      st.next = rnd(5, 15)
      const a = rnd(0, Math.PI * 2)
      const dist = rnd(1500, 7500)
      const bx = c.x + Math.cos(a) * dist
      const bz = c.z + Math.sin(a) * dist
      const groundY = Math.max(0, terrain.heightAt(bx, bz))
      const topY = Math.max(groundY + 900, 1700)
      buildBolt(sim.boltPositions, bx, bz, topY, groundY)
      sim.boltAttr.needsUpdate = true
      sim.boltGeo.setDrawRange(0, BOLT_SEGMENTS * 2 * 3 * 3)
      st.boltAt = now
      st.boltStrength = Math.min(1, 1.15 - dist / 9000)
      fxBus.lightning = { at: now, strength: st.boltStrength, distance: dist }
      // The sound takes its time: about 343 m/s.
      fxBus.thunder.push({ due: now + (dist / 343) * 1000, power: Math.max(0.15, 1 - dist / 9500) })
    }
    // The bolt flickers for a fraction of a second.
    const t = (now - st.boltAt) / 1000
    if (t < 0.45) {
      const flick = t < 0.08 ? 1 : t < 0.14 ? 0.2 : t < 0.22 ? 0.9 : t < 0.3 ? 0.35 : 0.12 * (1 - t)
      sim.boltMat.opacity = Math.max(0, flick * st.boltStrength)
    } else {
      sim.boltMat.opacity = 0
      sim.boltGeo.setDrawRange(0, 0)
    }
  })

  return (
    <>
      <primitive object={sim.rainLines} />
      <primitive object={sim.bolt} />
    </>
  )
}

/** A jagged bolt from (x, topY, z) down to the ground, plus two short branches, each drawn three times with a small offset. */
function buildBolt(out: Float32Array, x: number, z: number, topY: number, groundY: number): void {
  let w = 0
  const seg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    for (const o of [0, 5, -5]) {
      out[w++] = ax + o
      out[w++] = ay
      out[w++] = az
      out[w++] = bx + o
      out[w++] = by
      out[w++] = bz
    }
  }
  const trunk: [number, number, number][] = []
  let px = x
  let pz = z
  for (let i = 0; i <= BOLT_SEGMENTS; i++) {
    const y = topY - ((topY - groundY) * i) / BOLT_SEGMENTS
    trunk.push([px, y, pz])
    px += rnd(-70, 70)
    pz += rnd(-70, 70)
  }
  // The trunk has BOLT_SEGMENTS pieces; the branches borrow the budget of its last pieces, so it stays inside the buffer.
  const trunkPieces = BOLT_SEGMENTS - 4
  for (let i = 0; i < trunkPieces; i++) seg(...trunk[i], ...trunk[i + 1])
  // Down to the ground in a few long strokes.
  seg(...trunk[trunkPieces], ...trunk[BOLT_SEGMENTS])
  // Two branches off the upper part.
  for (let b = 0; b < 2; b++) {
    const from = trunk[2 + b * 4]
    let bx = from[0]
    let by = from[1]
    let bz = from[2]
    const dirx = rnd(-1, 1)
    const dirz = rnd(-1, 1)
    for (let i = 0; i < 2; i++) {
      const nx = bx + dirx * rnd(80, 220)
      const ny = by - rnd(120, 300)
      const nz = bz + dirz * rnd(80, 220)
      seg(bx, by, bz, nx, ny, nz)
      bx = nx
      by = ny
      bz = nz
    }
  }
  // Clear the rest of the buffer.
  out.fill(0, w)
}
