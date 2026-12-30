/**
 * The missile as drawn in flight: public/models/weapons/missile.glb, baked by scripts/prepare-missile.mjs from the "AIM-120 AMRAAM missile" model
 * by RickSlash, CC BY 4.0 (one welded mesh with its paint in vertex colours, nose along -Z, 6 m long). Loaded once and shared; the painted fallback in
 * projectileArt.ts shows until it arrives or if it cannot load.
 */
import { BufferGeometry, type Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** Where the nozzle is behind the model's centre (m): the smoke and flame start here. */
export const MISSILE_TAIL = 3
/** Its length (m): the model is 6 m from nose to tail, with the centre in the middle. */
export const MISSILE_LENGTH = 6

let cache: Promise<BufferGeometry | null> | null = null

export function loadMissileGeometry(): Promise<BufferGeometry | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/weapons/missile.glb`)
    .then((gltf) => {
      let geo: BufferGeometry | null = null
      gltf.scene.traverse((o) => {
        const m = o as Mesh
        if (!geo && m.isMesh) geo = m.geometry
      })
      if (geo) (geo as BufferGeometry).computeVertexNormals()
      return geo
    })
    .catch((err) => {
      console.warn('Missile model failed to load; using the painted fallback', err)
      return null
    })
  return cache
}
