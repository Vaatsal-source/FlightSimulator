import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Group, type Mesh, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { escortsFor, type CarrierShip, type EscortKind } from '../../config/carrier'

/**
 * The destroyers and frigates that sail round each carrier (Sketchfab models, CC BY: Samidare destroyer, Type 054A and Petya class frigates,
 * Maloyaroslavets warship; see public/models/props/CREDITS.md). Baked by scripts/prepare-props.mjs with the bow along -Z and the waterline at y = 0.
 * They are scenery: not solid. A group is only drawn while the camera is within sight of its carrier.
 */
const FILES: Record<EscortKind, string> = {
  destroyer: 'destroyer.glb',
  frigate054: 'frigate054.glb',
  petya: 'petya.glb',
  warship: 'warship.glb',
}

const cache = new Map<EscortKind, Promise<Object3D | null>>()

function load(kind: EscortKind): Promise<Object3D | null> {
  let p = cache.get(kind)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/props/${FILES[kind]}`)
      .then((g) => {
        g.scene.traverse((o) => {
          const m = o as Mesh
          if (m.isMesh) {
            m.frustumCulled = true
            m.castShadow = false
            m.receiveShadow = false
          }
        })
        return g.scene as Object3D
      })
      .catch(() => null)
    cache.set(kind, p)
  }
  return p
}

export function Escorts({ ship, drawDistance }: { ship: CarrierShip; drawDistance: number }) {
  const camera = useThree((s) => s.camera)
  const group = useMemo(() => {
    const g = new Group()
    g.name = `escorts-${ship.id}`
    g.visible = false
    return g
  }, [ship])
  useEffect(() => {
    let cancelled = false
    const added: Object3D[] = []
    for (const e of escortsFor(ship)) {
      void load(e.kind).then((tpl) => {
        if (cancelled || !tpl) return
        const m = tpl.clone(true)
        m.position.set(e.x, 0, e.z)
        // The models' bow is -Z; heading is clockwise from north.
        m.rotation.y = (-e.headingDeg * Math.PI) / 180
        group.add(m)
        added.push(m)
      })
    }
    return () => {
      cancelled = true
      for (const m of added) group.remove(m)
    }
  }, [group, ship])
  useFrame(() => {
    const p = camera.position
    const dx = ship.deckCenter.x - p.x
    const dz = ship.deckCenter.z - p.z
    group.visible = dx * dx + dz * dz < drawDistance * drawDistance
  })
  return <primitive object={group} />
}
