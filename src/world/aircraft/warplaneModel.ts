/**
 * The Warzone aircraft: photographic models (Sketchfab, CC BY, see public/models/aircraft/LICENSE-warplanes.md) baked by
 * scripts/prepare-warplanes.mjs nose-forward at the physics scale. They are rigid: the landing gear stays down and the control surfaces
 * do not move, but the airframe follows the physics exactly. Fighters get afterburner flames; the cockpit view hides the model.
 * Loaded once per file and shared; until the file arrives nothing is drawn.
 */

import {
  AdditiveBlending,
  Box3,
  Matrix4,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { getAircraft, type AircraftId } from '../../config/aircraftCatalog'
import type { CameraMode } from '../../game/types'
import type { AircraftRenderState } from '../../simulation/types'
import type { AircraftRig } from './rigTypes'

/** Above this many triangles the body does not cast its own shadow. */
const SHADOW_TRIANGLES = 50000

const cache = new Map<string, Promise<Object3D | null>>()

function load(file: string): Promise<Object3D | null> {
  let p = cache.get(file)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}models/aircraft/${file}`)
      .then((gltf) => {
        gltf.scene.traverse((o) => {
          const mesh = o as Mesh
          if (!mesh.isMesh) return
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats as Material[]) {
            const s = m as MeshStandardMaterial
            if (s.metalness === undefined) continue
            // No environment map in the scene: keep a metal from rendering nearly black.
            s.metalness = Math.min(s.metalness, 0.3)
            s.roughness = Math.max(s.roughness, 0.45)
            if (s.map) {
              s.emissiveMap = s.map
              s.emissive.setScalar(0.2)
            }
          }
        })
        return gltf.scene as Object3D
      })
      .catch(() => null)
    cache.set(file, p)
  }
  return p
}

const FLAME_COLOUR = 0xffa040

export function createWarplane(id: AircraftId, shadows: boolean): AircraftRig {
  const info = getAircraft(id)
  const g = info.geometry
  const root = new Group()
  root.name = `warplane-${id}`
  const body = new Group()
  root.add(body)
  const disposables: { dispose(): void }[] = []

  /** The landing gear (meshes gear_nose*, gear_ml*, gear_mr*, see scripts/prepare-warplanes.mjs): each leg turns about the underside of the airframe. */
  const legs: Group[] = []
  function gatherGear(model: Object3D): void {
    root.updateMatrixWorld(true)
    const inv = new Matrix4().copy(body.matrixWorld).invert()
    const parts: Record<string, Object3D[]> = {}
    model.traverse((o) => {
      const m = /^gear_(nose|ml|mr)/.exec(o.name)
      if (m && !(o.parent && /^gear_/.test(o.parent.name))) (parts[m[1]] ??= []).push(o)
    })
    for (const list of Object.values(parts)) {
      const box = new Box3()
      for (const o of list) box.expandByObject(o)
      // Hinge: the top of the leg, in the body's frame.
      const hinge = new Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).applyMatrix4(inv)
      const leg = new Group()
      leg.position.copy(hinge)
      body.add(leg)
      for (const o of list) leg.attach(o)
      legs.push(leg)
    }
  }

  /** The floatplane's propeller (blades and spinner, meshes SeaPlane006_11, SeaPlane006_Meshpart1 and SeaPlane010_Meshpart1): each turns about its own nose-aft axis. */
  const propParts: Object3D[] = []
  const bladeMats: Material[] = []

  let disposed = false
  void load(`${id}.glb`).then((scene) => {
    if (!scene || disposed) return
    const model = scene.clone(true)
    let tris = 0
    model.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3
    })
    const cast = shadows && tris <= SHADOW_TRIANGLES
    model.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      m.castShadow = cast
      m.receiveShadow = false
    })
    // The Perlan file came out of the bake facing backwards (canopy to the rear): turn it round so it flies nose-first.
    if (id === 'perlan') model.rotation.y = Math.PI
    if (id === 'seaplane') {
      model.traverse((o) => {
        const m = o as Mesh
        if (!m.isMesh || !/006_11|006_Meshpart1|010_Meshpart1/.test(o.name)) return
        propParts.push(o)
        if (/006_11/.test(o.name)) {
          // The blades get their own material so they can blur into a disc at speed.
          m.material = (m.material as Material).clone()
          ;(m.material as Material).transparent = true
          bladeMats.push(m.material as Material)
        }
      })
    }
    body.add(model)
    gatherGear(model)
  })

  // Afterburner flames: a cone per engine at the tail, lit only while the afterburner burns.
  const flames: Mesh[] = []
  if (info.engineKind === 'afterburningTurbofan') {
    const tail = g.length * 0.47
    const mat = new MeshBasicMaterial({ color: FLAME_COLOUR, blending: AdditiveBlending, transparent: true, opacity: 0.85, depthWrite: false })
    const geo = new ConeGeometry(0.4, 4, 10, 1, true)
    geo.translate(0, -2, 0)
    geo.rotateX(Math.PI / 2) // cone points along +Z (behind the aircraft)
    disposables.push(mat, geo)
    const xs = info.engines === 2 ? [-0.6, 0.6] : [0]
    for (const x of xs) {
      const f = new Mesh(geo, mat)
      f.position.set(x, -0.1, tail + 0.1)
      f.visible = false
      body.add(f)
      flames.push(f)
    }
  }

  const scratch = new Vector3()
  return {
    id,
    root,
    wheels: [],
    insideEnvelope: (p) => scratch.copy(p).y > -g.height && Math.abs(p.x) < g.wingspan / 2 && Math.abs(p.z) < g.length / 2,
    update(rs: AircraftRenderState, mode: CameraMode, dt = 0) {
      root.position.set(rs.position.x, rs.position.y, rs.position.z)
      root.quaternion.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
      body.visible = mode !== 'cockpit'
      // Gear: 1 = down. The legs fold up into the belly as it comes up.
      const down = Math.min(1, Math.max(0, rs.gearPosition))
      for (const leg of legs) {
        leg.visible = down > 0.03
        leg.scale.y = Math.max(0.03, down)
      }
      if (propParts.length > 0) {
        // Same as the trainer: the visual spin rate saturates so it does not strobe, and the blades fade towards a blur.
        const omega = (rs.engineRpm * 2 * Math.PI) / 60
        const visOmega = 60 * Math.tanh(omega / 60)
        if (!rs.frozen) for (const o of propParts) o.rotation.z += visOmega * Math.min(dt, 0.1)
        const blur = Math.min(1, Math.max(0, (rs.engineRpm - 500) / 1000))
        for (const m of bladeMats) m.opacity = 1 - 0.65 * blur
      }
      const burn = rs.afterburner
      for (const f of flames) {
        f.visible = burn
        if (burn) f.scale.set(1, 1, 1)
      }
    },
    dispose() {
      disposed = true
      for (const d of disposables) d.dispose()
    },
  }
}
