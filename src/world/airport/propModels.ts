import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Mesh, Object3D } from 'three'

/** The baked prop models (public/models/props/<name>.glb), each loaded once and shared. */
export type ModelName = 'lynx' | 'merlin' | 'tank' | 'jeep' | 'fueltruck' | 'hangar' | 'bus'

const cache = new Map<ModelName, Promise<Object3D | null>>()
export function load(name: ModelName): Promise<Object3D | null> {
  let p = cache.get(name)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/props/${name}.glb`)
      .then((g) => {
        g.scene.traverse((o) => {
          const m = o as Mesh
          if (m.isMesh) {
            m.castShadow = false
            m.receiveShadow = false
            m.frustumCulled = true
          }
        })
        return g.scene as Object3D
      })
      .catch(() => null)
    cache.set(name, p)
  }
  return p
}

