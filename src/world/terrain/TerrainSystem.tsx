import { useAir } from '../environment/airContext'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { setLoadProbe } from '../../state/loadTracker'
import type { Group } from 'three'
import type { QualityProfile } from '../../config/quality'
import type { TerrainSampler } from '../../simulation/types'
import type { TimeOfDay, Weather } from '../types'
import { useTerrainLoad } from '../../state/terrainLoad'
import { TerrainStreamer } from './terrainStreamer'
import { TerrainTrees } from './TerrainTrees'
import { createTerrainMaterial } from './terrainMaterial'

/**
 * Streamed, level-of-detail terrain of the 100 km world plus its trees.
 * The finest level (within at least 1.5 km of the camera) is exactly the
 * WORLD.physicsGridStep grid that `terrain` (the shared sampler) describes,
 * so the ground drawn near the aircraft is the ground physics collides with.
 * Chunk geometry is built in Web Workers; see terrainStreamer.ts.
 */
export function TerrainSystem({
  terrain,
  profile,
  weather = 'clear',
  timeOfDay = 'noon',
}: {
  terrain: TerrainSampler
  profile: QualityProfile
  weather?: Weather
  timeOfDay?: TimeOfDay
}) {
  const air = useAir()
  const { terrainViewDistance, terrainLodBias, shadows } = profile
  const material = useMemo(() => createTerrainMaterial(profile.terrainDetail, profile.waterDetail === 'animated'), [profile.terrainDetail, profile.waterDetail])
  const root = useRef<Group>(null)
  const streamer = useRef<TerrainStreamer | null>(null)

  // Created in an effect (not a memo) so StrictMode's mount / unmount / mount
  // cycle gets a fresh streamer with live workers.
  useEffect(() => {
    const s = new TerrainStreamer({
      material,
      viewDistance: terrainViewDistance,
      lodBias: terrainLodBias,
      receiveShadow: shadows,
    })
    streamer.current = s
    const unprobe = setLoadProbe('terrain', () => s.stats.pending + s.stats.queued)
    const group = root.current
    group?.add(s.group)
    return () => {
      group?.remove(s.group)
      unprobe()
      s.dispose()
      if (streamer.current === s) streamer.current = null
    }
  }, [material, terrainViewDistance, terrainLodBias, shadows])

  useEffect(() => () => material.dispose(), [material])

  // The flight waits for the ground: closed when this mounts (and when the camera jumps far, e.g. a restart elsewhere), open once every
  // wanted chunk has arrived, or after a time limit so a failing worker can never lock the game.
  const gate = useRef({ x: NaN, z: NaN, steady: 0, closedAt: 0 })
  useEffect(() => {
    useTerrainLoad.getState().setReady(false)
    gate.current = { x: NaN, z: NaN, steady: 0, closedAt: performance.now() }
    return () => useTerrainLoad.getState().setReady(true)
  }, [])

  // Default priority (0): runs after the camera rig, which is mounted earlier.
  const shade = timeOfDay === 'night' || weather === 'fog' ? 0 : weather === 'clear' ? 0.29 : 0.13
  useFrame(({ camera }) => {
    const sr = streamer.current
    sr?.update(camera.position.x, camera.position.y, camera.position.z)
    if (sr) {
      const g = gate.current
      if (Math.hypot(camera.position.x - g.x, camera.position.z - g.z) > 3000) {
        // First frame, or a jump: wait for the ground there.
        if (useTerrainLoad.getState().ready) g.closedAt = performance.now()
        useTerrainLoad.getState().setReady(false)
        g.steady = 0
      }
      g.x = camera.position.x
      g.z = camera.position.z
      if (!useTerrainLoad.getState().ready) {
        const st = sr.stats
        g.steady = st.drawn > 0 && st.pending === 0 && st.queued === 0 ? g.steady + 1 : 0
        if (g.steady >= 4 || performance.now() - g.closedAt > 15000) useTerrainLoad.getState().setReady(true)
      }
    }
    const live = material.userData.live as { uTime: { value: number }; uCloudShade: { value: number }; uDrift: { value: import('three').Vector2 }; uCut: { value: number } } | undefined
    if (live) {
      live.uTime.value = air.time
      live.uDrift.value.set(air.dx, air.dz)
      live.uCut.value = air.cut
      live.uCloudShade.value = shade
    }
  })

  return (
    <group ref={root} name="terrain-system">
      <TerrainTrees terrain={terrain} profile={profile} />
    </group>
  )
}
