import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import { DynamicDrawUsage, EquirectangularReflectionMapping, Fog, Color, MirroredRepeatWrapping, PlaneGeometry, type Scene, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, type MeshStandardMaterial, Quaternion, SRGBColorSpace, TextureLoader, Vector3, DoubleSide } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { TerrainSampler } from '../../simulation/types'
import { WORLD_ID } from '../../config/worldId'
import { ARENA_HALF } from '../../config/arenaLayout'
import { LAND_GROUND_M } from '../../config/arenas'
import { PROP_WORLDS, type PropKind, type PropWorld } from './arenaPropsPlan'

/** The most copies of one model drawn at once, near and far. */
const MAX_NEAR = 160
const MAX_FAR = 1400

interface Lods {
  near: InstancedMesh[]
  far: InstancedMesh[]
}

async function loadInstanced(loader: GLTFLoader, file: string, count: number, group: Group): Promise<InstancedMesh[]> {
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/arenas/${file}.glb`)
  gltf.scene.updateMatrixWorld(true)
  const out: InstancedMesh[] = []
  gltf.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld)
    const m = o.material as MeshStandardMaterial
    const mesh = new InstancedMesh(geometry, new MeshLambertMaterial({ map: m.map, vertexColors: m.vertexColors, color: WORLD_ID === 'battlefield' ? m.color.clone().multiplyScalar(file.startsWith('tank') ? 0.9 : /^(ruins|street|inn)/.test(file) ? 1.6 : 1.15) : WORLD_ID === 'desert' ? m.color.clone().multiplyScalar(1.3) : m.color, side: DoubleSide, alphaTest: m.alphaTest }), count)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.count = 0
    mesh.frustumCulled = false
    group.add(mesh)
    out.push(mesh)
  })
  return out
}

/** Fill every model's instances from the cells round the camera: detailed ones close by, the distant versions beyond. */
function fill(plan: PropWorld, lods: Map<PropKind, Lods>, terrain: TerrainSampler, cx: number, cz: number, fx: number, fz: number): void {
  const counts = new Map<PropKind, [number, number]>()
  const m = new Matrix4()
  const q = new Quaternion()
  const p = new Vector3()
  const s = new Vector3()
  const up = new Vector3(0, 1, 0)
  const reach = Math.ceil(plan.far / plan.cell)
  const ci = Math.floor(cx / plan.cell)
  const cj = Math.floor(cz / plan.cell)
  for (let i = ci - reach; i <= ci + reach; i++) {
    for (let j = cj - reach; j <= cj + reach; j++) {
      const d = Math.hypot((i + 0.5) * plan.cell - cx, (j + 0.5) * plan.cell - cz)
      if (d > plan.far) continue
      // Distant things well behind or beside the view are not drawn at all (looking straight down, everything is).
      if (d > plan.near && ((i + 0.5) * plan.cell - cx) * fx + ((j + 0.5) * plan.cell - cz) * fz < -0.15 * d) continue
      for (const prop of plan.at(i, j)) {
        const lod = lods.get(prop.kind)
        if (!lod) continue
        const n = counts.get(prop.kind) ?? [0, 0]
        counts.set(prop.kind, n)
        const isNear = d < plan.near && n[0] < MAX_NEAR
        const at = isNear ? 0 : 1
        if (n[at] >= (isNear ? MAX_NEAR : MAX_FAR)) continue
        m.compose(p.set(prop.x, terrain.heightAt(prop.x, prop.z), prop.z), q.setFromAxisAngle(up, prop.yaw), s.set(prop.s, prop.s * prop.sy, prop.s))
        for (const mesh of isNear ? lod.near : lod.far) mesh.setMatrixAt(n[at], m)
        n[at]++
      }
    }
  }
  for (const [kind, lod] of lods) {
    const n = counts.get(kind) ?? [0, 0]
    for (const [meshes, count] of [[lod.near, n[0]], [lod.far, n[1]]] as const) {
      for (const mesh of meshes) {
        mesh.count = count
        mesh.instanceMatrix.needsUpdate = true
      }
    }
  }
}

/** The desert's towns, or the battlefield's apartments, round the camera. */
export function ArenaProps({ terrain }: { terrain: TerrainSampler }) {
  const plan = PROP_WORLDS[WORLD_ID]
  const camera = useThree((s) => s.camera)
  const [group] = useState(() => Object.assign(new Group(), { name: 'arena-props' }))
  const [state] = useState(() => ({ lods: new Map<PropKind, Lods>(), x: Infinity, z: Infinity, fx: 0, fz: 0, look: new Vector3() }))

  useEffect(() => {
    if (!plan) return
    let alive = true
    const loader = new GLTFLoader()
    for (const kind of plan.kinds) {
      Promise.all([loadInstanced(loader, kind, MAX_NEAR, group), loadInstanced(loader, `${kind}-far`, MAX_FAR, group)]).then(
        ([near, far]) => {
          if (!alive) return
          state.lods.set(kind, { near, far })
          state.x = Infinity
        },
        // A model that does not arrive leaves the painted ground.
        (e) => console.warn('arena model', kind, e),
      )
    }
    return () => {
      alive = false
    }
  }, [plan, group, state])

  useFrame(() => {
    if (!plan || state.lods.size === 0) return
    const { x, z } = camera.position
    camera.getWorldDirection(state.look)
    const flat = Math.hypot(state.look.x, state.look.z)
    const fx = flat > 0.3 ? state.look.x / flat : 0
    const fz = flat > 0.3 ? state.look.z / flat : 0
    // Again after moving on, or after the view has turned about twenty degrees.
    if (Math.hypot(x - state.x, z - state.z) < 120 && Math.hypot(fx - state.fx, fz - state.fz) < 0.35) return
    Object.assign(state, { x, z, fx, fz })
    fill(plan, state.lods, terrain, x, z, fx, fz)
  })

  return plan ? <primitive object={group} /> : null
}

/**
 * The ground past where the terrain is built: one flat sheet of the same painted ground (mirrored onward as the terrain does), a
 * little under it, hazed by the same fog. Without it the longer view from height ran out into the sea under the world.
 */
function useFarGround(scene: Scene): void {
  useEffect(() => {
    const half = 250_000
    const geometry = new PlaneGeometry(2 * half, 2 * half).rotateX(-Math.PI / 2)
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / (2 * ARENA_HALF) + 0.5, position.getZ(i) / (2 * ARENA_HALF) + 0.5)
    const material = new MeshLambertMaterial({ color: new Color(1.05, 1.05, 1.05) })
    const sheet = new Mesh(geometry, material)
    sheet.position.y = LAND_GROUND_M - 12
    sheet.visible = false
    scene.add(sheet)
    const texture = new TextureLoader().load(`${import.meta.env.BASE_URL}terrain/arena-battlefield.webp`, (t) => {
      t.flipY = false
      t.colorSpace = SRGBColorSpace
      t.wrapS = t.wrapT = MirroredRepeatWrapping
      t.anisotropy = 4
      material.map = t
      material.needsUpdate = true
      sheet.visible = true
    })
    return () => {
      scene.remove(sheet)
      geometry.dispose()
      material.dispose()
      texture.dispose()
    }
  }, [scene])
}

/** The battlefield's sky: a burning horizon all round (from the "Destroyed City Skybox" by Jungle Jim). */
export function BattleSky({ fogFar }: { fogFar: number }) {
  const scene = useThree((s) => s.scene)
  // The haze reaches further the higher the camera is, so the ground runs on towards the painted horizon instead of stopping
  // in a wide flat band below it.
  useFrame(({ camera, scene }) => {
    if (!(scene.fog instanceof Fog)) return
    // (Never past what the camera draws, 60 km, or the ground is cut off in a hard line before the haze is full.)
    const far = Math.min(57_000, fogFar * (1 + Math.max(0, camera.position.y - 500) / 1300))
    scene.fog.far = far
    scene.fog.near = far * 0.25
  })
  useFarGround(scene)
  useEffect(() => {
    const before = scene.background
    let alive = true
    const texture = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/sky-battlefield.webp`, (t) => {
      if (!alive) return
      t.mapping = EquirectangularReflectionMapping
      // The picture comes out of the model upside down.
      t.flipY = false
      t.colorSpace = SRGBColorSpace
      scene.background = t
    })
    return () => {
      alive = false
      scene.background = before
      texture.dispose()
    }
  }, [scene])
  return null
}
