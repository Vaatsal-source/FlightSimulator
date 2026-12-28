import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3 } from 'three'
import { AIRPORTS } from '../../config/airports'
import { airportLayout, airportWallRects, inRect, type OrientedRect } from '../../game/airportGeometry'
import { CITY_AIRPORT_ID } from '../../config/cityWorld'

/**
 * The big concrete wall round every international airport, regional airfield and air base: a run of tall panels along the outline of the
 * airport's flat site (the walls of the main site and of a crossing runway's site join where the two overlap). The panels carry the grubby
 * concrete texture of public/textures/wall.webp. Each airport's wall is drawn within WALL_RANGE of the camera.
 */
const WALL_RANGE = 14000
const SEG = 40
const HEIGHT = 7
const THICKNESS = 1.1
const DEG = Math.PI / 180

interface Wall {
  group: Group
  x: number
  z: number
}

function segmentsFor(a: (typeof AIRPORTS)[number]): { x: number; z: number; rotY: number }[] {
  const rects = airportWallRects(a)
  const zones = airportLayout(a).flatZones
  const out: { x: number; z: number; rotY: number }[] = []
  const h = a.runways[0].headingDeg * DEG
  const dx = Math.sin(h)
  const dz = -Math.cos(h)
  rects.forEach((r: OrientedRect, i) => {
    const hl = r.length / 2
    const hw = r.width / 2
    const rd = { x: Math.sin(r.headingDeg * DEG), z: -Math.cos(r.headingDeg * DEG) }
    const point = (along: number, across: number) => ({ x: r.cx + rd.x * along - rd.z * across, z: r.cz + rd.z * along + rd.x * across })
    // A box's long side is its x axis: turned about Y by (90 deg - heading) it runs along the heading; plus 90 deg it runs across.
    const rot = Math.PI / 2 - r.headingDeg * DEG
    const push = (along: number, across: number, rotY: number) => {
      const p = point(along, across)
      // Where this side runs inside another flat site, there is no wall.
      if (zones.some((z, j) => j !== i && inRect(z, p.x, p.z, -6))) return
      out.push({ x: p.x, z: p.z, rotY })
    }
    for (let al = -hl + SEG / 2; al < hl; al += SEG) {
      push(al, -hw, rot)
      push(al, hw, rot)
    }
    for (let ac = -hw + SEG / 2; ac < hw; ac += SEG) {
      push(-hl, ac, rot + Math.PI / 2)
      push(hl, ac, rot + Math.PI / 2)
    }
  })
  void dx
  void dz
  return out
}

export function AirportWalls({ shadows }: { shadows: boolean }) {
  const built = useMemo(() => {
    const map = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/wall.webp`)
    map.colorSpace = SRGBColorSpace
    map.wrapS = map.wrapT = RepeatWrapping
    map.anisotropy = 8
    // One panel every 10 m along the wall's long face.
    map.repeat.set(SEG / 10, 1)
    const material = new MeshLambertMaterial({ map, color: 0xc4c8cc })
    const geometry = new BoxGeometry(SEG + 0.3, HEIGHT, THICKNESS)
    const root = new Group()
    root.name = 'AirportWalls'
    const walls: Wall[] = []
    const m = new Matrix4()
    const q = new Quaternion()
    const up = new Vector3(0, 1, 0)
    const one = new Vector3(1, 1, 1)
    const pos = new Vector3()
    for (const a of AIRPORTS) {
      if (a.class !== 'international' && a.class !== 'regional' && a.class !== 'military') continue
      // The real airport (VIDP) has no walls of the game's own layout.
      if (a.id === CITY_AIRPORT_ID) continue
      const segs = segmentsFor(a)
      if (segs.length === 0) continue
      const mesh = new InstancedMesh(geometry, material, segs.length)
      segs.forEach((s, i) => {
        // The site is level at the field's elevation; the panels stand a little sunk into it.
        pos.set(s.x, a.elevation + HEIGHT / 2 - 0.35, s.z)
        q.setFromAxisAngle(up, s.rotY)
        m.compose(pos, q, one)
        mesh.setMatrixAt(i, m)
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
      mesh.name = `wall-${a.id}`
      const group = new Group()
      group.add(mesh)
      group.visible = false
      root.add(group)
      walls.push({ group, x: a.center.x, z: a.center.z })
    }
    return { root, walls, material, geometry, map }
  }, [])

  useEffect(() => {
    for (const w of built.walls) w.group.traverse((o) => ((o as InstancedMesh).isInstancedMesh && ((o as InstancedMesh).castShadow = shadows)))
  }, [built, shadows])
  useEffect(
    () => () => {
      built.walls.forEach((w) => w.group.traverse((o) => (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).dispose()))
      built.geometry.dispose()
      built.material.dispose()
      built.map.dispose()
    },
    [built],
  )

  useFrame(({ camera }) => {
    const p = camera.position
    for (const w of built.walls) {
      const v = Math.hypot(p.x - w.x, p.z - w.z) < WALL_RANGE
      if (w.group.visible !== v) w.group.visible = v
    }
  })

  return <primitive object={built.root} />
}
