import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, MeshBasicMaterial, Quaternion, RingGeometry, Vector3 } from 'three'
import type { TerrainSampler } from '../../simulation/types'
import { strikeShots, useStrikeStore } from '../../state/strikeStore'
import { PuffSystem } from './PuffSystem'

const SMOKE = new Color(0xe4e4e4)
const SMOKE_FAR = new Color(0x8a8a8a)

const MAX_SHOTS = 8
const FORWARD = new Vector3(0, 0, -1)

/**
 * The strike run's bombing range: a painted bullseye on the ground with a target vehicle in the middle (a burnt-out shell once hit), and
 * the practice munitions while they fall. Drawn only on a strike run: a handful of meshes, nothing per frame when idle.
 */
export function StrikeRangeView({ terrain }: { terrain: TerrainSampler }) {
  const range = useStrikeStore((s) => s.range)
  const parts = useMemo(() => {
    const group = new Group()
    const paint = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    const red = new MeshBasicMaterial({ color: 0xd8342a, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
    const rings: Mesh[] = []
    for (const [inner, outer, mat] of [[0, 12, red], [30, 38, paint], [70, 78, red], [120, 128, paint]] as const) {
      const g = new RingGeometry(inner, outer, 48)
      g.rotateX(-Math.PI / 2)
      const m = new Mesh(g, mat)
      m.position.y = 0.4
      rings.push(m)
      group.add(m)
    }
    const hullMat = new MeshLambertMaterial({ color: 0x5b6444 })
    const hull = new Mesh(new BoxGeometry(7, 2.4, 3.6), hullMat)
    hull.position.y = 1.5
    const turret = new Mesh(new BoxGeometry(3.2, 1.4, 2.6), hullMat)
    turret.position.set(-0.4, 3.3, 0)
    const gun = new Mesh(new CylinderGeometry(0.18, 0.18, 4, 6), hullMat)
    gun.rotation.z = Math.PI / 2
    gun.position.set(-3.6, 3.4, 0)
    group.add(hull, turret, gun)
    // Drawn larger than life so a release is easy to follow from the cockpit.
    const shotGeo = new CylinderGeometry(0.45, 0.45, 4, 8)
    shotGeo.rotateX(Math.PI / 2)
    const shotMat = new MeshBasicMaterial({ color: 0xf2c230 })
    const shots = new InstancedMesh(shotGeo, shotMat, MAX_SHOTS)
    shots.frustumCulled = false
    shots.count = 0
    const trail = new PuffSystem(240, false)
    return { group, hull, turret, gun, hullMat, shots, shotGeo, shotMat, paint, red, rings, trail }
  }, [])
  const tmp = useMemo(() => ({ m: new Matrix4(), q: new Quaternion(), p: new Vector3(), d: new Vector3(), s: new Vector3(1, 1, 1) }), [])

  useEffect(
    () => () => {
      for (const r of parts.rings) r.geometry.dispose()
      for (const m of [parts.hull, parts.turret, parts.gun]) m.geometry.dispose()
      parts.hullMat.dispose()
      parts.paint.dispose()
      parts.red.dispose()
      parts.shotGeo.dispose()
      parts.shotMat.dispose()
      parts.trail.dispose()
    },
    [parts],
  )

  useEffect(() => {
    if (!range) return
    parts.group.position.set(range.target.x, terrain.heightAt(range.target.x, range.target.z), range.target.z)
    // Hit: the vehicle is a blackened wreck with its turret knocked off.
    parts.hullMat.color.set(range.destroyed ? 0x1c1a18 : 0x5b6444)
    parts.turret.visible = !range.destroyed
    parts.gun.visible = !range.destroyed
  }, [range, terrain, parts])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    parts.trail.update(dt)
    if (!range) return
    const shots = strikeShots()
    let n = 0
    for (const s of shots) {
      if (n >= MAX_SHOTS) break
      tmp.p.set(s.pos.x, s.pos.y, s.pos.z)
      tmp.d.set(s.vel.x, s.vel.y, s.vel.z).normalize()
      tmp.q.setFromUnitVectors(FORWARD, tmp.d)
      tmp.m.compose(tmp.p, tmp.q, tmp.s)
      parts.shots.setMatrixAt(n++, tmp.m)
      // A white smoke trail behind each one as it falls.
      parts.trail.spawn({ x: s.pos.x, y: s.pos.y, z: s.pos.z, vx: 0, vy: 0, vz: 0, size0: 1.5, size1: 6, life: 2.5, alpha: 0.55, color0: SMOKE, color1: SMOKE_FAR, drag: 0.8 })
    }
    parts.shots.count = n
    parts.shots.visible = n > 0
    parts.shots.instanceMatrix.needsUpdate = n > 0
  })

  if (!range) return null
  return (
    <>
      <primitive object={parts.group} />
      <primitive object={parts.shots} />
      <primitive object={parts.trail.mesh} />
    </>
  )
}
