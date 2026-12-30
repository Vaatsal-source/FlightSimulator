/**
 * The fighter pilot in the seat: what you see of yourself looking down. The model is "Tantalus Pilot" by tegnemaskin (CC BY 4.0, prepared by
 * scripts/prepare-pilot.mjs). Its skeleton is posed here: legs to the pedals and the right hand round the stick, which it follows. There is no
 * head, and nothing of the left arm below the elbow.
 * What is drawn is not the skeleton but a copy of its pose as plain geometry: the body cannot move at all, and skinning kilometres from
 * the world's origin would make it tremble. All targets are in the cockpit model's frame (metres, +Y up, the nose towards -Z).
 */

import { BufferAttribute, BufferGeometry, DoubleSide, Group, Matrix4, Mesh, Quaternion, Vector3, type Material, type MeshStandardMaterial, type Object3D, type SkinnedMesh, type Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'

/** The model is this much bigger than a person. */
const SCALE = 0.6
/** The hips, high enough for the thighs to lie on the seat pan. */
const HIPS = new Vector3(0, 0.02, -5.13)
/** Ankles on the pedals, and which way the knees point. */
const ANKLE = { x: 0.16, y: -0.34, z: -5.86 }
const KNEE_UP = { out: 0.14, up: 1, back: 0.1 }
/** How much the legs are padded out, all round (model units). */
const THICKEN = 0.018
/** And the forearm's sleeve, so the glove does not show through the cuff. */
const CUFF = 0.005
const SHOULDER_FORWARD = -0.09
/** A point on the axis of the stick's grip (from the point the stick tilts about), and the way the axis leans: top forward. */
const GRIP = new Vector3(-0.006, 0.07, -0.016)
const AXIS = new Vector3(0, 0.875, -0.485).normalize()
const FRONT = new Vector3(0, -0.485, -0.875).normalize()
/** The knuckles of the hand round it: at its right front. */
const KNUCKLES = GRIP.clone().add(new Vector3(0.04, 0, 0)).addScaledVector(FRONT, 0.012)
/** The way the hand lies along (wrist to knuckles) and across (little finger to first). */
const FINGERS = FRONT.clone().add(new Vector3(-0.3, 0, 0)).normalize()
const ACROSS = AXIS
/** Where the right shoulder joint is (the left is its mirror): a hand's breadth below the eye and behind it, so each shows at the bottom of
 * the view on looking to that side and never fills it. */
const SHOULDER = new Vector3(0.17, 0.34, -5.07)
/** The collar stands up close under the eye: what is higher than this is pressed down to nearly it. */
const COLLAR = SHOULDER.y + 0.05
/** The hole for the neck: how far from the middle it reaches, and how far the middle of its cap dips. */
const NECK = { wide: 0.16, dip: 0.03 }
/** Which way the forearm runs back from the wrist: straight, close to the middle and just over the thigh. */
const FOREARM = new Vector3(0.2, -0.07, 1).normalize()
/** Where the left elbow hangs, down beside the seat. */
const LEFT_ELBOW = new Vector3(-0.22, 0.08, -5.1)
/** A finger joint curls in these steps (rad), up to this far, until it is this near the grip's axis: the grip and the finger's own thickness. */
const CURL_STEP = 0.08
const CURL_MOST = 1.3
const TOUCH = 0.034
/** The stick's pivot with the hand on it at rest. */
const PIVOT = new Vector3(0, 0, -5.76)

let cache: Promise<Object3D | null> | null = null

export function loadPilot(): Promise<Object3D | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/aircraft/pilot.glb`)
    .then((gltf) => gltf.scene as Object3D)
    .catch((err) => {
      console.warn('Pilot model failed to load', err)
      return null
    })
  return cache
}

export interface Pilot {
  group: Group
  /** Move the right hand with the stick, given how it is tilted. */
  reach(tilt: Quaternion): void
}

const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const q = new Quaternion()
const parentQ = new Quaternion()

/** Turn `bone` (in the world) by `turn`. */
function turnBone(bone: Object3D, turn: Quaternion): void {
  bone.getWorldQuaternion(q).premultiply(turn)
  bone.parent!.getWorldQuaternion(parentQ).invert()
  bone.quaternion.copy(parentQ.multiply(q))
  bone.updateWorldMatrix(false, true)
}

/** Turn `bone` so that its child `end` lies towards `target` (world). */
function aim(bone: Object3D, end: Object3D, target: Vector3): void {
  bone.getWorldPosition(a)
  end.getWorldPosition(b).sub(a).normalize()
  c.copy(target).sub(a).normalize()
  turnBone(bone, new Quaternion().setFromUnitVectors(b, c))
}

/** Two-bone reach: `top`-`mid`-`end` so that `end` comes to `target`, the middle joint bent towards `pole` (all world). */
function reachWith(top: Object3D, mid: Object3D, end: Object3D, target: Vector3, pole: Vector3): void {
  const s = top.getWorldPosition(new Vector3())
  const m = mid.getWorldPosition(new Vector3())
  const upper = s.distanceTo(m)
  const lower = m.distanceTo(end.getWorldPosition(new Vector3()))
  const to = target.clone().sub(s)
  const dist = Math.min(to.length(), (upper + lower) * 0.999)
  const dir = to.normalize()
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize()
  const cos = Math.max(-1, Math.min(1, (upper * upper + dist * dist - lower * lower) / (2 * upper * dist)))
  const knee = s.clone().addScaledVector(dir, upper * cos).addScaledVector(bend, upper * Math.sqrt(1 - cos * cos))
  aim(top, mid, knee)
  aim(mid, end, s.addScaledVector(dir, dist))
}

/** A rotation whose first two axes are `forward` and (as nearly as they can be) `side`. */
function frame(forward: Vector3, side: Vector3): Quaternion {
  const x = forward.clone().normalize()
  const y = side.clone().addScaledVector(x, -side.dot(x)).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)))
}

/** Push each vertex out along its normal by `amount` (world units), whatever units the mesh is in. */
function pad(mesh: SkinnedMesh, geo: BufferGeometry, amount: (i: number) => number): void {
  const position = geo.attributes.position.clone() as BufferAttribute
  const normal = geo.attributes.normal
  // How big one unit of the mesh comes out once posed, from the longest of a few edges.
  const a = new Vector3()
  const b = new Vector3()
  let raw = 0
  let posed = 0
  for (let i = 1; i < Math.min(position.count, 200); i++) {
    raw += a.fromBufferAttribute(position, 0).distanceTo(b.fromBufferAttribute(position, i))
    posed += mesh.getVertexPosition(0, a).applyMatrix4(mesh.matrixWorld).distanceTo(mesh.getVertexPosition(i, b).applyMatrix4(mesh.matrixWorld))
  }
  const unit = raw / posed
  for (let i = 0; i < position.count; i++) {
    const by = amount(i) * unit
    if (!by) continue
    position.setXYZ(i, position.getX(i) + normal.getX(i) * by, position.getY(i) + normal.getY(i) * by, position.getZ(i) + normal.getZ(i) * by)
  }
  geo.setAttribute('position', position)
}

/** Leave out of each mesh what must not be seen from the seat, judged where the pose has put it. */
function trim(body: Object3D): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = []
  body.traverse((o) => {
    const mesh = o as SkinnedMesh
    if (!mesh.isSkinnedMesh) return
    mesh.skeleton.update()
    const geo = mesh.geometry.clone()
    const index = geo.index
    if (!index) return
    const joints = geo.attributes.skinIndex
    const weights = geo.attributes.skinWeight
    /** The bone that moves vertex `i` most. */
    const boneOf = (i: number): string => {
      let best = 0
      for (let k = 1; k < 4; k++) if (weights.getComponent(i, k) > weights.getComponent(i, best)) best = k
      return mesh.skeleton.bones[joints.getComponent(i, best)].name
    }
    // Neck is the collar, which stands close enough to the eye to show as a flap over the shoulder.
    // The head, the collar and the left forearm.
    // The head and the left forearm.
    const hidden = (i: number): boolean => /Head|Left(ForeArm|Hand)/.test(boneOf(i))
    const keep: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      if (!tri.some(hidden)) keep.push(...tri)
    }
    geo.setIndex(keep)
    pad(mesh, geo, (i) => (/Leg|Hips/.test(boneOf(i)) ? THICKEN : /ForeArm/.test(boneOf(i)) && (mesh.material as Material).name === 'suit-green' ? CUFF : 0))
    mesh.geometry = geo
    meshes.push(mesh)
  })
  return meshes
}

/** A plain copy of a posed skinned mesh. `set` re-reads the chosen vertices from the pose, in the rig's frame. */
function frozen(mesh: SkinnedMesh): { mesh: Mesh; set(vertices: number[]): void } {
  const source = mesh.geometry
  const geo = new BufferGeometry()
  const count = source.attributes.position.count
  geo.setIndex(source.index)
  if (source.attributes.uv) geo.setAttribute('uv', source.attributes.uv)
  const position = new BufferAttribute(new Float32Array(count * 3), 3)
  const normal = new BufferAttribute(new Float32Array(count * 3), 3)
  geo.setAttribute('position', position)
  geo.setAttribute('normal', normal)
  source.computeBoundingBox()
  const nudge = source.boundingBox!.getSize(new Vector3()).length() * 1e-4
  const v = new Vector3()
  const tip = new Vector3()
  const set = (vertices: number[]): void => {
    for (const i of vertices) {
      v.fromBufferAttribute(source.attributes.position, i)
      tip.fromBufferAttribute(source.attributes.normal, i).multiplyScalar(nudge).add(v)
      mesh.applyBoneTransform(i, v).applyMatrix4(mesh.matrixWorld)
      mesh.applyBoneTransform(i, tip).applyMatrix4(mesh.matrixWorld).sub(v).normalize()
      if (v.y > COLLAR) v.y = COLLAR + (v.y - COLLAR) * 0.1
      position.setXYZ(i, v.x, v.y, v.z)
      normal.setXYZ(i, tip.x, tip.y, tip.z)
    }
    position.needsUpdate = true
    normal.needsUpdate = true
  }
  set(Array.from({ length: count }, (_, i) => i))
  const copy = new Mesh(geo, mesh.material)
  copy.name = mesh.name
  copy.frustumCulled = false
  return { mesh: copy, set }
}

/**
 * A cap of suit over the hole the head leaves, through which one would otherwise look down into a hollow chest: every edge round the hole
 * joined to a point a little below its middle. `mesh` is a frozen copy, so its positions are where the pose put them.
 */
function neckCap(mesh: Mesh): Mesh | null {
  const index = mesh.geometry.index!
  const position = mesh.geometry.attributes.position
  const uv = mesh.geometry.attributes.uv
  const at = (i: number): Vector3 => new Vector3().fromBufferAttribute(position, i)
  const place = (i: number): string => at(i).toArray().map((n) => n.toFixed(4)).join()
  // An edge of the hole belongs to one triangle only (seams are joined by place, not by number).
  const edges = new Map<string, { a: number; b: number; uses: number }>()
  for (let i = 0; i < index.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = index.getX(i + k)
      const b = index.getX(i + ((k + 1) % 3))
      const key = [place(a), place(b)].sort().join('|')
      const edge = edges.get(key)
      if (edge) edge.uses++
      else edges.set(key, { a, b, uses: 1 })
    }
  }
  const rim = [...edges.values()].filter((e) => {
    const mid = at(e.a).add(at(e.b)).multiplyScalar(0.5)
    return e.uses === 1 && mid.y > SHOULDER.y - 0.04 && Math.abs(mid.x) < NECK.wide && Math.abs(mid.z - SHOULDER.z) < NECK.wide
  })
  if (!rim.length) return null
  const middle = rim.reduce((sum, e) => sum.add(at(e.a)).add(at(e.b)), new Vector3()).divideScalar(rim.length * 2)
  middle.y -= NECK.dip
  const points: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  for (const e of rim) {
    points.push(...at(e.a).toArray(), ...at(e.b).toArray(), ...middle.toArray())
    // Lit as cloth facing up, and one spot of it, for the whole cap: no facets show.
    for (let k = 0; k < 3; k++) {
      normals.push(0, 1, 0)
      uvs.push(uv.getX(rim[0].a), uv.getY(rim[0].a))
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  const cap = new Mesh(geo, mesh.material)
  cap.name = 'neck-cap'
  return cap
}

export function makePilot(template: Object3D, envMap: Texture | null, own: Material[], geos: { dispose(): void }[]): Pilot {
  const group = new Group()
  group.name = 'pilot'
  // The skeleton is posed off the scene, in the cockpit model's own frame.
  const rig = new Group()
  const body = cloneSkinned(template)
  body.scale.setScalar(SCALE)
  // The model faces +z; the nose is -z.
  body.rotation.y = Math.PI
  body.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    const material = (mesh.material as MeshStandardMaterial).clone()
    // The gloves and boots are dull leather, not the file's polished black.
    material.roughness = Math.max(material.roughness, 0.8)
    material.metalness = 0
    material.metalnessMap = null
    material.roughnessMap = null
    material.envMap = envMap
    material.envMapIntensity = 0.4
    // Seen into through the collar, the suit must still be cloth, not a hole.
    material.side = DoubleSide
    own.push(material)
    mesh.material = material
  })
  rig.add(body)
  rig.updateMatrixWorld(true)

  // The loader drops the colon of the bone names and each name ends in a number.
  const bones = new Map<string, Object3D>()
  body.traverse((o) => {
    const name = /^mixamorig:?(.+?)_\d+$/.exec(o.name)?.[1]
    if (name) bones.set(name, o)
  })
  const bone = (name: string): Object3D => bones.get(name)!

  const hips = bone('Hips').getWorldPosition(new Vector3())
  body.position.copy(HIPS).sub(hips)
  rig.updateMatrixWorld(true)

  // Leaning back in the seat, so the chest stays behind the eye.
  const spine = bone('Spine')
  aim(spine, bone('Neck'), spine.getWorldPosition(new Vector3()).add(new Vector3(0, 1, 0.3)))

  // The back is shortened, evenly so that nothing folds over, until the shoulders are where a seated person's are.
  const foot = spine.getWorldPosition(new Vector3()).y
  const shorter = (SHOULDER.y - foot) / (bone('RightArm').getWorldPosition(new Vector3()).y - foot)
  for (const name of ['Spine1', 'Spine2', 'Neck', 'LeftShoulder', 'RightShoulder']) bone(name).position.multiplyScalar(shorter)
  rig.updateMatrixWorld(true)

  for (const [side, x] of [['Left', -1], ['Right', 1]] as const) {
    reachWith(bone(`${side}UpLeg`), bone(`${side}Leg`), bone(`${side}Foot`), new Vector3(x * ANKLE.x, ANKLE.y, ANKLE.z), new Vector3(x * KNEE_UP.out, KNEE_UP.up, KNEE_UP.back))
    aim(bone(`${side}Foot`), bone(`${side}ToeBase`), new Vector3(x * ANKLE.x, ANKLE.y, ANKLE.z - 0.3))
    // The shoulders reach forward, as a pilot's do with both hands on the controls.
    const shoulder = bone(`${side}Arm`)
    aim(bone(`${side}Shoulder`), shoulder, shoulder.getWorldPosition(new Vector3()).add(new Vector3(0, 0, SHOULDER_FORWARD)))
  }

  aim(bone('LeftArm'), bone('LeftForeArm'), LEFT_ELBOW)

  const hand = bone('RightHand')
  const at = (name: string): Vector3 => bone(`RightHand${name}`).getWorldPosition(new Vector3())
  /** Turn the hand (and, half as far, the forearm with it, so the wrist does not pinch) to lie along `forward` and `across` (world). */
  const orient = (forward: Vector3, across: Vector3): void => {
    const want = frame(forward, across)
    const need = (): Quaternion => want.clone().multiply(frame(at('Middle1').sub(hand.getWorldPosition(new Vector3())), at('Index1').sub(at('Pinky1'))).invert())
    const axis = hand.getWorldPosition(new Vector3()).sub(forearm.getWorldPosition(new Vector3())).normalize()
    const n = need()
    if (n.w < 0) n.set(-n.x, -n.y, -n.z, -n.w)
    const along = axis.x * n.x + axis.y * n.y + axis.z * n.z
    turnBone(forearm, new Quaternion().setFromAxisAngle(axis, Math.atan2(along, n.w)))
    turnBone(hand, need())
  }

  const upperArm = bone('RightArm')
  const forearm = bone('RightForeArm')
  // Which way the elbow bends, and the upper arm drawn as long as it takes to join that elbow to the shoulder.
  const elbowOut = new Vector3()
  {
    const shoulder = upperArm.getWorldPosition(new Vector3())
    const joint = forearm.getWorldPosition(new Vector3())
    const lower = joint.distanceTo(hand.getWorldPosition(new Vector3()))
    const wrist = KNUCKLES.clone().add(PIVOT).addScaledVector(FINGERS, -at('Middle1').distanceTo(hand.getWorldPosition(new Vector3())))
    const elbow = wrist.clone().addScaledVector(FOREARM, lower)
    elbowOut.subVectors(elbow, shoulder.clone().lerp(wrist, 0.5)).normalize()
    forearm.position.multiplyScalar(elbow.distanceTo(shoulder) / joint.distanceTo(shoulder))
    forearm.updateWorldMatrix(false, true)
  }

  // The bones as the model has them, so each pose starts afresh.
  const posed: Object3D[] = []
  bone('RightArm').traverse((o) => void posed.push(o))
  const rest = posed.map((o) => o.quaternion.clone())

  const grasp = (tilt: Quaternion): void => {
    posed.forEach((o, i) => o.quaternion.copy(rest[i]))
    rig.updateMatrixWorld(true)
    const forward = FINGERS.clone().applyQuaternion(tilt)
    const across = ACROSS.clone().applyQuaternion(tilt)
    const inWorld = (p: Vector3): Vector3 => p.clone().applyQuaternion(tilt).add(PIVOT)
    const knuckles = inWorld(KNUCKLES)
    const length = at('Middle1').distanceTo(hand.getWorldPosition(new Vector3()))
    const wrist = knuckles.clone().addScaledVector(forward, -length)
    reachWith(upperArm, forearm, hand, wrist, elbowOut)
    orient(forward, across)
    // Fingers round the front of the grip, each joint until the finger touches it; the thumb over the back of it.
    const on = inWorld(GRIP)
    const along = AXIS.clone().applyQuaternion(tilt)
    const clear = (p: Vector3): boolean => {
      const from = p.sub(on)
      return from.addScaledVector(along, -from.dot(along)).length() > TOUCH
    }
    for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
      const axis = at('Index1').sub(at('Pinky1')).normalize()
      const curl = new Quaternion().setFromAxisAngle(axis, CURL_STEP)
      const back = curl.clone().invert()
      for (let joint = 1; joint <= 3; joint++) {
        const knuckle = bone(`RightHand${finger}${joint}`)
        const where = (n: number): Vector3 => at(`${finger}${n}`)
        // The last joint has no bone at its end: the tip is taken as far again as the joint before.
        const end = (): Vector3 => (bones.has(`RightHand${finger}${joint + 1}`) ? where(joint + 1) : where(joint).multiplyScalar(1.8).addScaledVector(where(joint - 1), -0.8))
        for (let turned = 0; turned < CURL_MOST; turned += CURL_STEP) {
          turnBone(knuckle, curl)
          const next = end()
          const middle = next.clone().lerp(knuckle.getWorldPosition(new Vector3()), 0.5)
          if (clear(next) && clear(middle)) continue
          turnBone(knuckle, back)
          break
        }
      }
    }
    const thumb = inWorld(GRIP.clone().add(new Vector3(-0.012, 0, 0)).addScaledVector(AXIS, 0.055).addScaledVector(FRONT, -0.038))
    aim(bone('RightHandThumb1'), bone('RightHandThumb2'), thumb)
    aim(bone('RightHandThumb2'), bone('RightHandThumb3'), thumb)
  }
  grasp(new Quaternion())
  // Freeze the pose; only the right arm is ever read again.
  const arm: { set(vertices: number[]): void; vertices: number[] }[] = []
  for (const mesh of trim(body)) {
    const copy = frozen(mesh)
    group.add(copy.mesh)
    geos.push(copy.mesh.geometry, mesh.geometry)
    const cap = (copy.mesh.material as Material).name === 'suit-green' ? neckCap(copy.mesh) : null
    if (cap) {
      group.add(cap)
      geos.push(cap.geometry)
    }
    const { skinIndex, skinWeight } = mesh.geometry.attributes
    const moves = (i: number): boolean =>
      [0, 1, 2, 3].some((k) => skinWeight.getComponent(i, k) > 0 && /Right(Arm|ForeArm|Hand)/.test(mesh.skeleton.bones[skinIndex.getComponent(i, k)].name))
    const vertices = Array.from({ length: skinIndex.count }, (_, i) => i).filter(moves)
    if (vertices.length) arm.push({ set: copy.set, vertices })
  }

  let last = '0.000,0.000'
  return {
    group,
    reach(tilt) {
      const key = `${tilt.x.toFixed(3)},${tilt.z.toFixed(3)}`
      if (key === last) return
      last = key
      grasp(tilt)
      for (const part of arm) part.set(part.vertices)
    },
  }
}
