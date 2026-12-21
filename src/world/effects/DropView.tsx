import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, ConeGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, SphereGeometry } from 'three'
import type { TerrainSampler } from '../../simulation/types'
import { takeDroppedLoads } from '../../state/dropStore'

const MAX_WATER = 240
const MAX_CRATES = 12
const WATER_COUNT = 70
const CHUTE_FALL = 6
const GRAVITY = 9.81
/** Seconds a landed crate stays on the ground. */
const CRATE_LIFE = 60

interface Drop {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  /** 0 = a water droplet, 1 = a crate under its parachute. */
  kind: 0 | 1
}

/** Water dropped on a fire and supply crates on parachutes (career missions): spawned when the session reports a release. */
export function DropView({ terrain }: { terrain: TerrainSampler }) {
  const parts = useMemo(() => {
    const waterGeo = new SphereGeometry(2.2, 6, 5)
    const waterMat = new MeshBasicMaterial({ color: 0x8fc8ff, transparent: true, opacity: 0.7, depthWrite: false })
    const water = new InstancedMesh(waterGeo, waterMat, MAX_WATER)
    const crateGeo = new BoxGeometry(2.4, 2, 2.4)
    const crateMat = new MeshLambertMaterial({ color: 0xb7864a })
    const crates = new InstancedMesh(crateGeo, crateMat, MAX_CRATES)
    const chuteGeo = new ConeGeometry(4.5, 3, 12, 1, true)
    const chuteMat = new MeshLambertMaterial({ color: 0xf2f2f2, side: 2 })
    const chutes = new InstancedMesh(chuteGeo, chuteMat, MAX_CRATES)
    for (const m of [water, crates, chutes]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage)
      m.frustumCulled = false
      m.count = 0
    }
    return { water, crates, chutes, waterGeo, waterMat, crateGeo, crateMat, chuteGeo, chuteMat, list: [] as Drop[], m: new Matrix4() }
  }, [])
  useEffect(
    () => () => {
      for (const d of [parts.waterGeo, parts.waterMat, parts.crateGeo, parts.crateMat, parts.chuteGeo, parts.chuteMat]) d.dispose()
      parts.water.dispose()
      parts.crates.dispose()
      parts.chutes.dispose()
    },
    [parts],
  )

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const { list, m } = parts
    for (const l of takeDroppedLoads()) {
      if (l.kind === 'water') {
        // A curtain of water along the aircraft's path, spread over a few seconds of flight.
        for (let i = 0; i < WATER_COUNT && list.filter((d) => d.kind === 0).length < MAX_WATER; i++) {
          const along = (i / WATER_COUNT) * 3.2
          list.push({ x: l.x + l.vx * along + (Math.random() - 0.5) * 40, y: l.y - 4, z: l.z + l.vz * along + (Math.random() - 0.5) * 40, vx: l.vx * 0.6, vy: -4 - Math.random() * 6, vz: l.vz * 0.6, life: 14, kind: 0 })
        }
      } else {
        for (let i = 0; i < 3; i++) {
          if (list.filter((d) => d.kind === 1).length >= MAX_CRATES) break
          list.push({ x: l.x + (i - 1) * 14, y: l.y - 6, z: l.z, vx: l.vx * 0.6, vy: -5, vz: l.vz * 0.6, life: CRATE_LIFE + 80, kind: 1 })
        }
      }
    }
    let w = 0
    let c = 0
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i]
      d.life -= dt
      const ground = terrain.heightAt(d.x, d.z)
      if (d.kind === 0) {
        d.vy -= GRAVITY * dt * 0.6
        d.vx *= 1 - 0.4 * dt
        d.vz *= 1 - 0.4 * dt
        d.x += d.vx * dt
        d.y += d.vy * dt
        d.z += d.vz * dt
        if (d.y <= ground + 0.5 || d.life <= 0) {
          list.splice(i, 1)
          continue
        }
        if (w < MAX_WATER) parts.water.setMatrixAt(w++, m.makeTranslation(d.x, d.y, d.z))
      } else {
        const landed = d.y <= ground + 1
        if (!landed) {
          // The chute opens: the forward speed bleeds off and the crate settles to a steady fall.
          d.vx *= 1 - 0.8 * dt
          d.vz *= 1 - 0.8 * dt
          d.vy += (-CHUTE_FALL - d.vy) * Math.min(1, dt * 1.5)
          d.x += d.vx * dt
          d.y += d.vy * dt
          d.z += d.vz * dt
        } else {
          d.y = ground + 1
          d.life = Math.min(d.life, CRATE_LIFE)
        }
        if (d.life <= 0) {
          list.splice(i, 1)
          continue
        }
        if (c < MAX_CRATES) {
          parts.crates.setMatrixAt(c, m.makeTranslation(d.x, d.y, d.z))
          // A landed chute lies flat on the ground beside the crate.
          parts.chutes.setMatrixAt(c, landed ? m.makeTranslation(d.x + 3, ground + 0.2, d.z).multiply(new Matrix4().makeScale(1, 0.1, 1)) : m.makeTranslation(d.x, d.y + 6.5, d.z))
          c++
        }
      }
    }
    parts.water.count = w
    parts.crates.count = c
    parts.chutes.count = c
    parts.water.instanceMatrix.needsUpdate = true
    parts.crates.instanceMatrix.needsUpdate = true
    parts.chutes.instanceMatrix.needsUpdate = true
  })

  return (
    <>
      <primitive object={parts.water} />
      <primitive object={parts.crates} />
      <primitive object={parts.chutes} />
    </>
  )
}
