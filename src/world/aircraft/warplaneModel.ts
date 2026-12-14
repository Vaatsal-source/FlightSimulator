/**
 * The Warzone aircraft: photographic models (Sketchfab, CC BY, see public/models/aircraft/LICENSE-warplanes.md) baked by
 * scripts/prepare-warplanes.mjs nose-forward at the physics scale. They are rigid: the landing gear stays down and the control surfaces
 * do not move, but the airframe follows the physics exactly. Fighters get afterburner flames; the cockpit view hides the model.
 * Loaded once per file and shared; until the file arrives nothing is drawn.
 */

import {
  AdditiveBlending,
  Box3,
  Color,
  CanvasTexture,
  Matrix4,
  Texture,
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  type Material,
  type Object3D,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FIGHTER_IDS, getAircraft, type AircraftId } from '../../config/aircraftCatalog'
import type { CameraMode } from '../../game/types'
import type { AircraftRenderState } from '../../simulation/types'
import type { AircraftRig } from './rigTypes'
import { fleetRecord } from '../../config/fleetInfo'

/** Above this many triangles the body does not cast its own shadow. */
const SHADOW_TRIANGLES = 50000

/**
 * The world-space box of the triangles a baked piece really uses. The pieces (gear legs, propeller discs) share their vertex buffer with
 * the whole airframe and only differ in their index list, so Box3.expandByObject would measure the entire aircraft.
 */
function pieceBox(o: Object3D, box: Box3): void {
  o.updateWorldMatrix(true, true)
  const v = new Vector3()
  o.traverse((c) => {
    const m = c as Mesh
    if (!m.isMesh) return
    const idx = m.geometry.index
    const pos = m.geometry.attributes.position
    if (!idx) return box.expandByObject(m)
    for (let i = 0; i < idx.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, idx.getX(i)).applyMatrix4(m.matrixWorld))
  })
}

const cache = new Map<string, Promise<Object3D | null>>()

/** A copy of the texture with its colour taken out (luma only), so the fighters read as grey airframes whatever the bake's paint. */
function greyTexture(tex: Texture, done: Map<Texture, Texture>): Texture {
  const hit = done.get(tex)
  if (hit) return hit
  const img = tex.image as CanvasImageSource & { width: number; height: number }
  const w = img.width, h = img.height
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx || !w || !h) return tex
  ctx.drawImage(img, 0, 0)
  const px = ctx.getImageData(0, 0, w, h)
  const d = px.data
  for (let i = 0; i < d.length; i += 4) {
    const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11
    d[i] = d[i + 1] = d[i + 2] = l
  }
  ctx.putImageData(px, 0, 0)
  const out = new CanvasTexture(canvas)
  out.flipY = tex.flipY
  out.colorSpace = tex.colorSpace
  out.wrapS = tex.wrapS
  out.wrapT = tex.wrapT
  out.anisotropy = 16
  out.needsUpdate = true
  done.set(tex, out)
  return out
}

/** Fighters: every material greyed (texture and flat colour), the paint of the bake is not kept. */
function greyFighter(scene: Object3D): void {
  const done = new Map<Texture, Texture>()
  scene.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats as Material[]) {
      const s = m as MeshStandardMaterial
      if (!s.color) continue
      if (s.map) {
        s.map = greyTexture(s.map, done)
        if (s.emissiveMap) s.emissiveMap = s.map
      }
      // Keep the material's brightness, lose its hue (a light grey airframe, darker on the dark parts).
      const l = (s.color.r * 0.3 + s.color.g * 0.59 + s.color.b * 0.11) * 0.9 + 0.08
      s.color.copy(new Color(l, l, l * 1.02))
      s.needsUpdate = true
    }
  })
}

function load(file: string, grey = false): Promise<Object3D | null> {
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
              // Sharp at a slant: from the chase camera the paint is seen at a low angle.
              s.map.anisotropy = 16
              s.emissiveMap = s.map
              s.emissive.setScalar(0.2)
            }
          }
        })
        if (grey) greyFighter(gltf.scene)
        return gltf.scene as Object3D
      })
      .catch(() => null)
    cache.set(file, p)
  }
  return p
}

const FLAME_COLOUR = 0xffa040

/** Nozzle exits of the models whose engines sit away from the default flame position (body frame, m). */
const NOZZLES: Partial<Record<AircraftId, { z: number; y: number; xs: number[] }>> = {
  rafale: { z: 6.3, y: -0.5, xs: [-0.5, 0.5] },
  // The extra fleet's twins: the engines of the Su-27 sit well apart, the Typhoon's and the MiG-29's close together.
  su27: { z: 9.2, y: -1.15, xs: [-1.1, 1.1] },
  su30: { z: 9.2, y: -1.15, xs: [-1.1, 1.1] },
  typhoon: { z: 7.4, y: -0.8, xs: [-0.55, 0.55] },
  mig29: { z: 7.6, y: -0.9, xs: [-0.85, 0.85] },
  // The MiG-23's single nozzle sits low in the tail.
  mig23: { z: 7.8, y: -0.8, xs: [0] },
}

export function createWarplane(id: AircraftId, shadows: boolean): AircraftRig {
  const info = getAircraft(id)
  const g = info.geometry
  const root = new Group()
  root.name = `warplane-${id}`
  const body = new Group()
  // The physics treats gear.y as the wheel's contact point, but the models are baked with their wheel bottoms one wheel radius below it
  // (the bake's groundY measures to the hub's ground): the whole drawing (body and gear) stands one radius higher so the tyres rest on
  // the ground instead of sinking into it. The floatplane's floats are meant to sit below the waterline, so it stays.
  if (id !== 'seaplane') body.position.y = g.gear.wheelRadius
  root.add(body)
  const disposables: { dispose(): void }[] = []

  /** The landing gear (meshes gear_nose*, gear_ml*, gear_mr*, see scripts/prepare-warplanes.mjs): each leg turns about the underside of the airframe. */
  const legs: Group[] = []
  function gatherGear(model: Object3D): void {
    root.updateMatrixWorld(true)
    const inv = new Matrix4().copy(body.matrixWorld).invert()
    const parts: Record<string, Object3D[]> = {}
    model.traverse((o) => {
      const m = /^gear_([a-z0-9]+)_\d+/.exec(o.name)
      if (m && !(o.parent && /^gear_/.test(o.parent.name))) (parts[m[1]] ??= []).push(o)
    })
    for (const list of Object.values(parts)) {
      const box = new Box3()
      for (const o of list) pieceBox(o, box)
      // Hinge: the top of the leg, in the body's frame.
      const hinge = new Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).applyMatrix4(inv)
      const leg = new Group()
      leg.position.copy(hinge)
      body.add(leg)
      for (const o of list) leg.attach(o)
      legs.push(leg)
    }
  }

  /** The turboprops' propeller discs (meshes prop_<n>_*, see scripts/prepare-fleet.mjs): each spins about its own hub on the aircraft's long axis. */
  const props: Group[] = []
  function gatherProps(model: Object3D): void {
    root.updateMatrixWorld(true)
    const inv = new Matrix4().copy(body.matrixWorld).invert()
    const parts: Record<string, Object3D[]> = {}
    model.traverse((o) => {
      const m = /^prop_(\d+)_\d+/.exec(o.name)
      if (m && !(o.parent && /^prop_/.test(o.parent.name))) (parts[m[1]] ??= []).push(o)
    })
    for (const list of Object.values(parts)) {
      const box = new Box3()
      for (const o of list) pieceBox(o, box)
      // The hub: the middle of the disc, in the body's frame.
      const hub = new Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2).applyMatrix4(inv)
      const pivot = new Group()
      pivot.position.copy(hub)
      body.add(pivot)
      for (const o of list) pivot.attach(o)
      props.push(pivot)
    }
  }

  /** The floatplane's propeller (blades and spinner, meshes SeaPlane006_11, SeaPlane006_Meshpart1 and SeaPlane010_Meshpart1): each turns about its own nose-aft axis. */
  const propParts: Object3D[] = []
  const bladeMats: Material[] = []

  // The Rafale's model came without landing gear: three simple legs (a strut and a wheel each) that fold up into the belly like the others.
  if (id === 'rafale') {
    const strut = new MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.6, metalness: 0.4 })
    const tyre = new MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.9, metalness: 0 })
    const legGeo = new CylinderGeometry(0.07, 0.09, 1, 8)
    const wheelGeo = new CylinderGeometry(0.4, 0.4, 0.28, 16)
    wheelGeo.rotateZ(Math.PI / 2)
    const doorGeo = new BoxGeometry(0.05, 0.9, 0.6)
    disposables.push(strut, tyre, legGeo, wheelGeo, doorGeo)
    const top = -0.55
    for (const [x, z, twin] of [[0, g.gear.nose.z, false], [g.gear.mainLeft.x, g.gear.mainLeft.z, false], [g.gear.mainRight.x, g.gear.mainRight.z, false]] as const) {
      const leg = new Group()
      leg.position.set(x, top, z)
      const drop = g.gear.nose.y - top // from the hinge down to the wheel centre (negative)
      const rod = new Mesh(legGeo, strut)
      rod.scale.y = -drop
      rod.position.y = drop / 2
      const wheel = new Mesh(wheelGeo, tyre)
      wheel.position.y = drop
      if (twin) wheel.position.x = 0
      leg.add(rod, wheel)
      if (x !== 0) {
        // A door on the outside of each main leg.
        const door = new Mesh(doorGeo, strut)
        door.position.set(Math.sign(x) * 0.2, drop / 2, 0)
        leg.add(door)
      }
      body.add(leg)
      legs.push(leg)
    }
  }

  // A model that came with its landing gear up (the Su-27, Typhoon, Mirage and F-117) gets simple legs like the Rafale's: they hang from
  // just above the belly (the model is baked `lift` metres above the wheels' ground) and fold up into it.
  const lift = fleetRecord(id)?.noGear ? (fleetRecord(id)!.lift ?? 0.8) : 0
  if (lift > 0) {
    const strut = new MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.6, metalness: 0.4 })
    const tyre = new MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.9, metalness: 0 })
    const legGeo = new CylinderGeometry(0.06, 0.08, 1, 8)
    const wheelGeo = new CylinderGeometry(g.gear.wheelRadius, g.gear.wheelRadius, g.gear.wheelRadius * 0.7, 16)
    wheelGeo.rotateZ(Math.PI / 2)
    disposables.push(strut, tyre, legGeo, wheelGeo)
    // The belly: the wheel bottoms are at gear.y - wheelRadius, and the belly `lift` above them.
    const top = g.gear.nose.y - g.gear.wheelRadius + lift + (fleetRecord(id)?.legTop ?? 1) // up inside the airframe: the model's lowest point (a pylon, a fin) is lower than its belly, so the strut reaches up to the belly
    for (const p of [g.gear.nose, g.gear.mainLeft, g.gear.mainRight]) {
      const leg = new Group()
      // The nose leg meets the belly further up: the fuselage tapers towards the nose.
      const legTop = p === g.gear.nose ? top + 0.6 : top
      leg.position.set(p.x, legTop, p.z)
      const drop = p.y - legTop
      const rod = new Mesh(legGeo, strut)
      rod.scale.y = -drop
      rod.position.y = drop / 2
      const wheel = new Mesh(wheelGeo, tyre)
      wheel.position.y = drop
      leg.add(rod, wheel)
      body.add(leg)
      legs.push(leg)
    }
  }

  let disposed = false
  void load(`${id}.glb`, FIGHTER_IDS.includes(id)).then((scene) => {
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
    gatherProps(model)
  })

  // Afterburner flames: a cone per engine at the tail, lit only while the afterburner burns.
  const flames: Mesh[] = []
  if (info.engineKind === 'afterburningTurbofan') {
    // Where the nozzles are, when the model's engines are not at the default spot (the Rafale's are low and close to the centre line).
    const nozzle = NOZZLES[id]
    const tail = nozzle?.z ?? g.length * 0.47
    const mat = new MeshBasicMaterial({ color: FLAME_COLOUR, blending: AdditiveBlending, transparent: true, opacity: 0.85, depthWrite: false })
    const geo = new ConeGeometry(0.4, 4, 10, 1, true)
    geo.translate(0, -2, 0)
    geo.rotateX(Math.PI / 2) // cone points along +Z (behind the aircraft)
    disposables.push(mat, geo)
    const xs = nozzle?.xs ?? (info.engines === 2 ? [-0.6, 0.6] : [0])
    for (const x of xs) {
      const f = new Mesh(geo, mat)
      f.position.set(x, nozzle?.y ?? -0.1, tail + 0.1)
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
      if (props.length > 0) {
        // Turboprops: the discs turn with the engines' fan speed (n1) and stand still with the engine off; the visual rate saturates so it does not strobe.
        const omega = rs.n1 > 0.03 ? rs.n1 * 130 : 0
        const visOmega = 60 * Math.tanh(omega / 60)
        if (!rs.frozen) for (const pv of props) pv.rotation.z += visOmega * Math.min(dt, 0.1)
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
