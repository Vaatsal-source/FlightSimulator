import { Box3, InstancedMesh, Matrix4, Vector3, type BufferGeometry, type Material, type Object3D } from 'three'
import { matte } from '../matte'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** The glTF models of the Delhi map (public/models/delhi/, made by scripts/prepare-delhi-models.mjs), loaded once each and drawn by instancing. */
export interface Part {
  geometry: BufferGeometry
  material: Material | Material[]
  /** The part's own placement inside the model. */
  local: Matrix4
}

const cache = new Map<string, Promise<Part[]>>()

export function loadParts(name: string): Promise<Part[]> {
  let p = cache.get(name)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/delhi/${name}.glb`)
      .then((g) => {
        g.scene.updateMatrixWorld(true)
        const parts: Part[] = []
        g.scene.traverse((o: Object3D) => {
          const m = o as unknown as { isMesh?: boolean; geometry: BufferGeometry; material: Material | Material[]; matrixWorld: Matrix4 }
          if (m.isMesh) parts.push({ geometry: m.geometry, material: Array.isArray(m.material) ? m.material.map(matte) : matte(m.material), local: m.matrixWorld.clone() })
        })
        return parts
      })
      .catch(() => [])
    cache.set(name, p)
  }
  return p
}

const _m = new Matrix4()

/** One instanced mesh for every part of the model: `placements` are the world matrices of its copies. */
export function instanceParts(parts: Part[], placements: Matrix4[], shadows = true): InstancedMesh[] {
  return parts.map((p) => {
    const im = new InstancedMesh(p.geometry, p.material, placements.length)
    placements.forEach((w, i) => im.setMatrixAt(i, _m.multiplyMatrices(w, p.local)))
    im.instanceMatrix.needsUpdate = true
    im.castShadow = shadows
    im.receiveShadow = shadows
    im.frustumCulled = false
    return im
  })
}

/** Moves a model so that its footprint is centred on the origin and its base is on the ground (y = 0): multiply the placement by this. Also gives its size. */
export function footOf(parts: Part[]): { foot: Matrix4; size: Vector3 } {
  const box = new Box3()
  const b = new Box3()
  for (const p of parts) {
    p.geometry.computeBoundingBox()
    if (!p.geometry.boundingBox) continue
    b.copy(p.geometry.boundingBox).applyMatrix4(p.local)
    box.union(b)
  }
  const c = box.getCenter(new Vector3())
  return { foot: new Matrix4().makeTranslation(-c.x, -box.min.y, -c.z), size: box.getSize(new Vector3()) }
}
