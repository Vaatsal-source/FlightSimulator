/**
 * The flight deck of every fighter: one detailed cockpit model (the JAS 39A Gripen flight deck by ngkoret, CC BY 4.0, prepared by
 * scripts/prepare-gripen-cockpit.mjs: full geometry, nose to -z, textures resized, glass and mirrors removed). It is used as it is, at its real
 * size, with its own panels, consoles, seat, stick and canopy frame, and is placed so the pilot's eye is at the aircraft's eye point. The three
 * multi-function displays and the head-up display are live, drawn over the model's blank screens; every other gauge stays the model's art.
 * Loaded once and shared; until it arrives (or if it cannot load) the box-built deck shows.
 */

import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  Color,
  CubicBezierCurve3,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh as ThreeMesh,
  MeshBasicMaterial,
  MeshStandardMaterial as StdMat,
  PlaneGeometry,
  Quaternion,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { PanelState } from './canvasKit'
import { loadPilot, makePilot, type Pilot } from './pilotBody'
import { drawHud, drawMfd, drawMfdAttitude, drawMfdNav } from './fighterDraw'

/** The pilot's eye in the model's own frame (metres, +Y up, the nose towards -Z). */
export const GRIPEN_EYE = [0, 0.56, -5.2] as const

type Vec = readonly [number, number, number]
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, ps: PanelState) => void

/**
 * Where the displays are on the panel, in the model's frame (read off the model by ray-casting each screen's corners): top-left, top-right and
 * bottom-left corners of the three MFDs, and the centre and size of the head-up display's combiner, between its two posts.
 */
const MFD_LEFT = { tl: [-0.331, 0.301, -6.058], tr: [-0.14, 0.304, -6.058], bl: [-0.343, 0.163, -6.031] } as const
const MFD_CENTRE = { tl: [-0.064, 0.242, -6.054], tr: [0.073, 0.242, -6.054], bl: [-0.068, 0.061, -6.019] } as const
const MFD_RIGHT = { tl: [0.153, 0.301, -6.058], tr: [0.338, 0.302, -6.059], bl: [0.167, 0.161, -6.038] } as const
const HUD = { centre: [0, 0.65, -5.94], size: 0.27 } as const
/** A live picture sits this far in front of the painted one (m). */
const LIFT = 0.0012
/** Redraw at most this often (ms). */
const REDRAW_MS = 100

/**
 * The canopy bow's sides swing out below the shoulder and tuck back in to the sill. That bend is taken out, and the model's own frame
 * runs instead: its cross-section (lips, seal and texture), cut from the arch above the shoulder, is carried down in one smooth curve
 * into a straight line, which curves
 * forward at the bottom into the hinge bracket. Model frame, metres; `x` is the distance out to either side.
 */
const BOW_MESHES: readonly string[] = ['Object_65', 'Object_66']
/** What is taken out: above the hinge, below the shoulder. */
const BOW_CUT = { fromY: 0.447, toY: 0.9, fromZ: -5.58, toZ: -5.22, x: 0.24 }
/** Where the cross-section is taken (the middle of the frame there, and the way it runs, going down). */
const SECTION = { x: 0.348, y: 0.865, z: -5.393, down: [0.79, -0.61] as const, reach: 0.085 }
/** Where the curve joins the straight side, and where that side ends. */
const RUN_JOIN = { x: 0.439, y: 0.7, z: -5.409 }
const RUN_FOOT = { x: 0.452, y: 0.42, z: -5.43 }
/** How far each end of the curve pulls along its own direction (m), and its steps. */
const PULL = 0.075
const STEPS = 20
/** The lower corner: where it ends, buried in the hinge bracket, the way it runs there, and how far each end pulls. */
const HEEL = { x: 0.43, y: 0.275, z: -5.54, down: [-0.45, -0.89] as const, pull: 0.055 }
/** Above this height, what is left of the old frame's lower corner comes out too (the blades its cut would leave). */
const HEEL_CUT = { y: 0.36, x: 0.36, fromZ: -5.56, toZ: -5.35 }
/** It starts this far back up the arch (m), over the ragged edge the cut leaves. */
const OVERLAP = 0.04

/** The path of one side (-1 or 1): points from the cut in the arch to the hinge, each with its direction. */
function bowPath(side: number): { p: Vector3; dir: Vector3 }[] {
  const start = new Vector3(side * SECTION.x, SECTION.y, SECTION.z)
  const join = new Vector3(side * RUN_JOIN.x, RUN_JOIN.y, RUN_JOIN.z)
  const foot = new Vector3(side * RUN_FOOT.x, RUN_FOOT.y, RUN_FOOT.z)
  const startDir = new Vector3(side * SECTION.down[0], SECTION.down[1], 0).normalize()
  const footDir = foot.clone().sub(join).normalize()
  const curve = new CubicBezierCurve3(start, start.clone().addScaledVector(startDir, PULL), join.clone().addScaledVector(footDir, -PULL), join)
  const heel = new Vector3(side * HEEL.x, HEEL.y, HEEL.z)
  const heelDir = new Vector3(0, HEEL.down[1], HEEL.down[0]).normalize()
  const corner = new CubicBezierCurve3(foot, foot.clone().addScaledVector(footDir, HEEL.pull), heel.clone().addScaledVector(heelDir, -HEEL.pull), heel)
  const along = (c: CubicBezierCurve3): { p: Vector3; dir: Vector3 }[] => Array.from({ length: STEPS + 1 }, (_, i) => ({ p: c.getPoint(i / STEPS), dir: c.getTangent(i / STEPS) }))
  return [{ p: start.clone().addScaledVector(startDir, -OVERLAP), dir: startDir }, ...along(curve), ...along(corner)]
}

/** The connected piece each vertex belongs to: vertices joined by a triangle, or lying at the same place. */
function pieces(geo: BufferGeometry): (i: number) => number {
  const pos = geo.attributes.position
  const index = geo.index!
  const parent = Array.from({ length: pos.count }, (_, i) => i)
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const places = new Map<string, number>()
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 5000)},${Math.round(pos.getY(i) * 5000)},${Math.round(pos.getZ(i) * 5000)}`
    const same = places.get(key)
    if (same === undefined) places.set(key, i)
    else parent[root(i)] = root(same)
  }
  for (let i = 0; i < index.count; i += 3) {
    parent[root(index.getX(i))] = root(index.getX(i + 1))
    parent[root(index.getX(i + 2))] = root(index.getX(i + 1))
  }
  return root
}

/** Comes out: the thin rail that crosses each side of the arch diagonally, and the knob under the top bar (whole pieces inside these boxes, on either side). */
const RAIL_MESH = 'Object_72'
const RAIL_BOXES: readonly Box3[] = [
  new Box3(new Vector3(0.24, 0.69, -5.42), new Vector3(0.44, 0.86, -5.35)),
  new Box3(new Vector3(0, 0.91, -5.43), new Vector3(0.018, 0.918, -5.41)),
]

function removeRails(model: Object3D): void {
  const mesh = model.getObjectByName(RAIL_MESH) as Mesh | undefined
  const geo = mesh?.geometry
  const index = geo?.index
  if (!mesh || !geo || !index) return
  const pos = geo.attributes.position
  const root = pieces(geo)
  const v = new Vector3()
  const outside = RAIL_BOXES.map(() => new Set<number>())
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
    v.x = Math.abs(v.x)
    RAIL_BOXES.forEach((box, b) => {
      if (!box.containsPoint(v)) outside[b].add(root(i))
    })
  }
  const keep: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const piece = root(index.getX(i))
    if (outside.every((o) => o.has(piece))) keep.push(index.getX(i), index.getX(i + 1), index.getX(i + 2))
  }
  geo.setIndex(keep)
}

function straightenBow(model: Object3D): void {
  model.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  model.traverse((o) => {
    if ((o as Mesh).isMesh && BOW_MESHES.includes(o.name)) meshes.push(o as Mesh)
  })
  const v = new Vector3()
  for (const mesh of meshes) {
    const geo = mesh.geometry
    const index = geo.index
    if (!index) continue
    const pos = geo.attributes.position
    const uv = geo.attributes.uv
    const toModel = mesh.matrixWorld
    for (const side of [-1, 1]) {
      const path = bowPath(side)
      const { p: centre, dir: down } = path[1]
      // How the cross-section has turned at each point of the path.
      const turns = path.map(({ dir }) => new Quaternion().setFromUnitVectors(down, dir))
      const positions: number[] = []
      const uvs: number[] = []
      for (let i = 0; i < index.count; i += 3) {
        const corners = [0, 1, 2].map((k) => {
          const j = index.getX(i + k)
          const p = new Vector3().fromBufferAttribute(pos, j).applyMatrix4(toModel)
          return { p, u: uv ? uv.getX(j) : 0, w: uv ? uv.getY(j) : 0, d: p.clone().sub(centre).dot(down) }
        })
        // Where this triangle crosses the cut: a short line of the cross-section.
        const hit: { p: Vector3; u: number; w: number }[] = []
        for (let k = 0; k < 3; k++) {
          const a = corners[k]
          const b = corners[(k + 1) % 3]
          if (a.d < 0 === b.d < 0) continue
          const t = a.d / (a.d - b.d)
          hit.push({ p: a.p.clone().lerp(b.p, t), u: a.u + (b.u - a.u) * t, w: a.w + (b.w - a.w) * t })
        }
        if (hit.length !== 2 || hit.some((h) => h.p.distanceTo(centre) > SECTION.reach)) continue
        // That line, carried along the path.
        const rings = path.map(({ p }, r) => hit.map((h) => ({ p: h.p.clone().sub(centre).applyQuaternion(turns[r]).add(p), u: h.u, w: h.w })))
        for (let r = 1; r < rings.length; r++) {
          const from = rings[r - 1]
          const to = rings[r]
          for (const c of [from[0], from[1], to[1], from[0], to[1], to[0]]) {
            positions.push(c.p.x, c.p.y, c.p.z)
            uvs.push(c.u, c.w)
          }
        }
      }
      if (positions.length === 0) continue
      const swept = new BufferGeometry()
      swept.setAttribute('position', new Float32BufferAttribute(positions, 3))
      swept.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
      swept.computeVertexNormals()
      const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone()
      material.side = DoubleSide
      model.add(new ThreeMesh(swept, material))
    }
    // Then the old frame below the cut comes out,
    const at = (i: number): Vector3 => v.fromBufferAttribute(pos, i).applyMatrix4(toModel)
    const old = (i: number): boolean => {
      at(i)
      if (v.y <= BOW_CUT.fromY || v.y >= BOW_CUT.toY || v.z <= BOW_CUT.fromZ || v.z >= BOW_CUT.toZ || Math.abs(v.x) <= BOW_CUT.x) return false
      return (Math.abs(v.x) - SECTION.x) * SECTION.down[0] + (v.y - SECTION.y) * SECTION.down[1] > 0
    }
    // and, from the pieces that reach into that cut, the rest of the lower corner above the heel.
    const root = pieces(geo)
    const cut = new Set<number>()
    for (let i = 0; i < pos.count; i++) if (old(i)) cut.add(root(i))
    const heel = (i: number): boolean => {
      at(i)
      return cut.has(root(i)) && v.y > HEEL_CUT.y && v.y <= BOW_CUT.fromY + 0.02 && v.z > HEEL_CUT.fromZ && v.z < HEEL_CUT.toZ && Math.abs(v.x) > HEEL_CUT.x
    }
    const keep: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      if (!tri.some((j) => old(j) || heel(j))) keep.push(...tri)
    }
    geo.setIndex(keep)
  }
}

/**
 * The centre stick: the pieces of the model lying wholly inside this box (the grip and its column, not the boot round them), and the
 * point at the column's foot that they tilt about.
 */
const STICK_MESHES: readonly string[] = ['Object_73', 'Object_83', 'Object_84', 'Object_86']
const STICK_BOX = new Box3(new Vector3(-0.058, -0.012, -5.866), new Vector3(0.037, 0.19, -5.72))
const STICK_PIVOT = new Vector3(0, 0, -5.76)
const STICK_NAME = 'centre-stick'
/** Full deflection (rad). */
const STICK_THROW = 0.14

/** Move the stick's pieces out of the model's meshes into a group of their own, so that it can tilt. */
function splitStick(model: Object3D): void {
  model.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  model.traverse((o) => {
    if ((o as Mesh).isMesh && STICK_MESHES.includes(o.name)) meshes.push(o as Mesh)
  })
  const stick = new Group()
  stick.name = STICK_NAME
  stick.position.copy(STICK_PIVOT)
  const v = new Vector3()
  for (const mesh of meshes) {
    const geo = mesh.geometry
    const index = geo.index
    if (!index) continue
    const pos = geo.attributes.position
    const root = pieces(geo)
    const outside = new Set<number>()
    for (let i = 0; i < pos.count; i++) if (!STICK_BOX.containsPoint(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld))) outside.add(root(i))
    const keep: number[] = []
    const moved: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      ;(outside.has(root(tri[0])) ? keep : moved).push(...tri)
    }
    if (moved.length === 0) continue
    const part = geo.clone()
    part.setIndex(moved)
    part.applyMatrix4(mesh.matrixWorld)
    part.translate(-STICK_PIVOT.x, -STICK_PIVOT.y, -STICK_PIVOT.z)
    geo.setIndex(keep)
    stick.add(new ThreeMesh(part, mesh.material))
  }
  model.add(stick)
}

/**
 * The model is open beside each bow base, under the side rail and between the base and the black mount ahead of it, so the ground showed
 * through: a plain plate behind each side.
 */
const SILL_PLATE_X = 0.432

/** A plate's outline, z along and y up: straight below the rail, its top one rounded sweep. */
function sillOutline(): Shape {
  const s = new Shape()
  s.moveTo(-5.76, 0.1)
  s.lineTo(-5.45, 0.1)
  s.lineTo(-5.45, 0.27)
  s.bezierCurveTo(-5.5, 0.335, -5.64, 0.34, -5.76, 0.22)
  s.closePath()
  return s
}

function closeSeatSides(model: Object3D): void {
  // The seat is open at each side of the headrest, between its straps, and the cockpit wall shows through: a plain matte cheek closes it.
  const material = new StdMat({ color: new Color(0x1b1812), roughness: 1, metalness: 0, side: DoubleSide })
  const outline = new Shape()
  // (z, y)
  outline.moveTo(-4.98, 0.22)
  outline.lineTo(-5.03, 0.43)
  outline.quadraticCurveTo(-5.02, 0.5, -4.93, 0.51)
  outline.lineTo(-4.82, 0.52)
  outline.lineTo(-4.82, 0.22)
  for (const side of [-1, 1]) {
    const cheek = new ThreeMesh(new ShapeGeometry(outline, 12), material)
    cheek.rotation.y = -Math.PI / 2
    cheek.position.x = side * SEAT_SIDE_X
    cheek.name = 'seat-cheek'
    model.add(cheek)
  }
}

function closeSillGaps(model: Object3D): void {
  const material = new StdMat({ color: new Color(0x1c1e20), roughness: 0.7, metalness: 0.2, side: DoubleSide })
  for (const side of [-1, 1]) {
    const plate = new ThreeMesh(new ShapeGeometry(sillOutline(), 24), material)
    // The outline's first axis lies along z.
    plate.rotation.y = -Math.PI / 2
    plate.position.x = side * SILL_PLATE_X
    model.add(plate)
  }
}

/**
 * Where each bow base meets its side rail, the left is made the same as the right: the black mount that stood up there on the left comes
 * out (whole pieces inside its box), and the right side's own triangles down there are copied across, mirrored.
 */
const MOUNT_BOX = new Box3(new Vector3(-0.47, 0.2, -5.68), new Vector3(-0.36, 0.38, -5.55))
const BASE_BOX = new Box3(new Vector3(0.3, 0.05, -5.95), new Vector3(0.6, 0.42, -5.3))

function matchLeftBase(model: Object3D): void {
  model.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  model.traverse((o) => {
    if ((o as Mesh).isMesh && (o as Mesh).geometry.index && !Array.isArray((o as Mesh).material)) meshes.push(o as Mesh)
  })
  const v = new Vector3()
  for (const mesh of meshes) {
    const geo = mesh.geometry
    const index = geo.index!
    const count = geo.attributes.position.count
    const at = (i: number): Vector3 => v.fromBufferAttribute(geo.attributes.position, i).applyMatrix4(mesh.matrixWorld)
    const mirrored: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      if (tri.every((j) => BASE_BOX.containsPoint(at(j)))) mirrored.push(tri[0], tri[2], tri[1])
    }
    const root = pieces(geo)
    const outside = new Set<number>()
    for (let i = 0; i < count; i++) if (!MOUNT_BOX.containsPoint(at(i))) outside.add(root(i))
    const keep: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      if (outside.has(root(index.getX(i)))) keep.push(index.getX(i), index.getX(i + 1), index.getX(i + 2))
    }
    if (keep.length < index.count) geo.setIndex(keep)
    if (mirrored.length === 0) continue
    const copy = geo.clone()
    copy.setIndex(mirrored)
    copy.applyMatrix4(mesh.matrixWorld)
    // Mirrored: the triangles' winding was reversed above, and the normals flip with the positions.
    copy.scale(-1, 1, 1)
    model.add(new ThreeMesh(copy, mesh.material))
  }
}

/** The rod along the top of the windscreen, whose end shows as a stub behind the compass strip (triangles wholly inside this box). */
const ROD_MESHES: readonly string[] = ['Object_65', 'Object_66']
const ROD_BOX = new Box3(new Vector3(-0.025, 0.85, -5.47), new Vector3(0.025, 1.01, -3.9))

function removeTopRod(model: Object3D): void {
  const v = new Vector3()
  for (const name of ROD_MESHES) {
    const mesh = model.getObjectByName(name) as Mesh | undefined
    const geo = mesh?.geometry
    const index = geo?.index
    if (!mesh || !geo || !index) continue
    const inside = (j: number): boolean => ROD_BOX.containsPoint(v.fromBufferAttribute(geo.attributes.position, j).applyMatrix4(mesh.matrixWorld))
    const keep: number[] = []
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      if (!tri.every(inside)) keep.push(...tri)
    }
    geo.setIndex(keep)
  }
}

/** The ejection handle (the yellow and black loop) and the grey disc on the seat, between the legs: every whole piece inside this box. */
const SEAT_MESH = 'Object_10'
const HANDLE_BOX = new Box3(new Vector3(-0.09, -0.17, -5.66), new Vector3(0.09, -0.02, -5.45))

function removeSeatHandle(model: Object3D): void {
  const mesh = model.getObjectByName(SEAT_MESH) as Mesh | undefined
  const geo = mesh?.geometry
  const index = geo?.index
  if (!mesh || !geo || !index) return
  const root = pieces(geo)
  const outside = new Set<number>()
  const v = new Vector3()
  for (let i = 0; i < geo.attributes.position.count; i++) {
    if (!HANDLE_BOX.containsPoint(v.fromBufferAttribute(geo.attributes.position, i).applyMatrix4(mesh.matrixWorld))) outside.add(root(i))
  }
  const keep: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    if (outside.has(root(index.getX(i)))) keep.push(index.getX(i), index.getX(i + 1), index.getX(i + 2))
  }
  geo.setIndex(keep)
}

/** How far from the middle the seat's cheeks stand, just outside the straps. */
const SEAT_SIDE_X = 0.2

/** Where the seat's straps lie, in front of the pilot's shoulders. */
const STRAPS = { side: 0.24, low: 0.14, high: 0.52, front: -5.3, back: -4.96 }
const STRAP_MESH = 'seat-straps'
/** How much nearer than they are the straps count as, when it is settled what covers what (model units). */
const WORN_OVER = 0.16

/**
 * The straps are worn over the suit, but the model has them where the pilot's shoulders now are. They are made a mesh of their own here, so
 * that they can be drawn over the body. Nothing moves: neither the seat's shape nor the body's.
 */
function splitStraps(model: Object3D): void {
  const seat = model.getObjectByName(SEAT_MESH) as Mesh | undefined
  const geo = seat?.geometry
  const index = geo?.index
  if (!seat || !geo || !index) return
  seat.updateWorldMatrix(true, false)
  const position = geo.attributes.position
  const straps: number[] = []
  const rest: number[] = []
  const middle = new Vector3()
  const v = new Vector3()
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    middle.set(0, 0, 0)
    for (const n of tri) middle.add(v.fromBufferAttribute(position, n).applyMatrix4(seat.matrixWorld))
    middle.divideScalar(3)
    const worn = Math.abs(middle.x) <= STRAPS.side && middle.y >= STRAPS.low && middle.y <= STRAPS.high && middle.z >= STRAPS.front && middle.z <= STRAPS.back
    ;(worn ? straps : rest).push(...tri)
  }
  const own = new BufferGeometry()
  for (const [name, attribute] of Object.entries(geo.attributes)) own.setAttribute(name, attribute)
  own.setIndex(straps)
  geo.setIndex(rest)
  const mesh = new ThreeMesh(own, seat.material)
  mesh.name = STRAP_MESH
  seat.add(mesh)
}

/** Count the material's surface as `WORN_OVER` nearer in the depth test alone; where it is drawn and how it is lit do not change. */
function drawOverBody(material: Material): Material {
  const over = material.clone()
  over.onBeforeCompile = (shader) => {
    // The renderer keeps depth logarithmically, from this value.
    shader.vertexShader = shader.vertexShader.replace(
      '#include <logdepthbuf_vertex>',
      `#include <logdepthbuf_vertex>
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
      vFragDepth = 1.0 + max(gl_Position.w - ${WORN_OVER.toFixed(3)}, gl_Position.w * 0.25);
      #endif`,
    )
  }
  over.customProgramCacheKey = () => 'seat-straps'
  return over
}

/** The strut hanging down the middle of the windscreen. */
const STRUT_MESH = 'Object_11'

let cache: Promise<Object3D | null> | null = null

export const preloadGripenModel = (): Promise<unknown> => load()

function load(): Promise<Object3D | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/aircraft/cockpit-fighter.glb`)
    .then((gltf) => {
      const scene = gltf.scene as Object3D
      straightenBow(scene)
      removeRails(scene)
      removeTopRod(scene)
      matchLeftBase(scene)
      removeSeatHandle(scene)
      closeSillGaps(scene)
      closeSeatSides(scene)
      splitStraps(scene)
      scene.getObjectByName(STRUT_MESH)?.removeFromParent()
      splitStick(scene)
      return scene
    })
    .catch((err) => {
      console.warn('Fighter cockpit model failed to load; the box-built deck stays', err)
      return null
    })
  return cache
}

interface Screen {
  ctx: CanvasRenderingContext2D | null
  texture: CanvasTexture
  draw: Draw
  w: number
  h: number
}

export interface GripenModelHandle {
  /** Redraw the live displays from the panel state (rate-limited), and tilt the stick (-1..1, +pitch = pulled back, +roll = right). */
  update(ps: PanelState, pitch: number, roll: number): void
  dispose(): void
}

/** A display drawn square (the instrument pages are laid out in a square), centred on a wider or taller screen. */
const fitSquare =
  (page: Draw): Draw =>
  (ctx, w, h, ps) => {
    ctx.fillStyle = '#06090c'
    ctx.fillRect(0, 0, w, h)
    const s = Math.min(w, h)
    ctx.save()
    ctx.translate((w - s) / 2, (h - s) / 2)
    page(ctx, s, s, ps)
    ctx.restore()
  }

/** Add the model to `parent` (its origin at the pilot's eye) as soon as it has loaded, then call `onReady`. */
export function attachGripenModel(parent: Group, envMap: Texture | null, isDisposed: () => boolean, onReady: () => void): GripenModelHandle {
  let group: Group | null = null
  let stick: Object3D | undefined
  let pilot: Pilot | null = null
  let live: Screen[] = []
  const own: Material[] = []
  const geos: { dispose(): void }[] = []
  let last = -Infinity
  let pending = 0
  let cursor = 0
  void Promise.all([load(), loadPilot()]).then(([template, body3d]) => {
    if (!template || isDisposed()) return
    const g = new Group()
    g.name = 'fighter-cockpit-model'
    g.position.set(-GRIPEN_EYE[0], -GRIPEN_EYE[1], -GRIPEN_EYE[2])
    const body = cloneSkinned(template)
    body.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh) return
      mesh.frustumCulled = false
      // Own copies of the materials, so the shared model is never changed and these can be disposed with the deck.
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
        const s = (m as MeshStandardMaterial).clone()
        own.push(s)
        s.envMap = envMap
        s.envMapIntensity = 0.4
        return s as Material
      })
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0]
      if (mesh.name === STRAP_MESH) {
        mesh.material = drawOverBody(mesh.material as Material)
        own.push(mesh.material)
      }
    })
    g.add(body)
    stick = body.getObjectByName(STICK_NAME)
    if (body3d) {
      pilot = makePilot(body3d, envMap, own, geos)
      g.add(pilot.group)
    }

    const makeScreen = (corners: { tl: Vec; tr: Vec; bl: Vec }, size: { w: number; h: number }, draw: Draw): void => {
      const tl = new Vector3(...corners.tl)
      const ex = new Vector3(...corners.tr).sub(tl)
      const ey = tl.clone().sub(new Vector3(...corners.bl))
      const width = ex.length()
      const height = ey.length()
      ex.normalize()
      ey.normalize()
      const ez = new Vector3().crossVectors(ex, ey).normalize()
      const canvas = document.createElement('canvas')
      canvas.width = size.w
      canvas.height = size.h
      const texture = new CanvasTexture(canvas)
      texture.colorSpace = SRGBColorSpace
      texture.anisotropy = 4
      // A display lights itself: its picture does not depend on the sun or the cabin light.
      const material = new StdMat({ color: new Color(0x000000), emissive: new Color(0xffffff), emissiveMap: texture, emissiveIntensity: 0.9, roughness: 1, metalness: 0 })
      own.push(material)
      const geo = new PlaneGeometry(width, height)
      geos.push(geo)
      const mesh = new ThreeMesh(geo, material)
      mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(ex, ey, ez))
      mesh.position.copy(tl).addScaledVector(ex, width / 2).addScaledVector(ey, -height / 2).addScaledVector(ez, LIFT)
      mesh.frustumCulled = false
      mesh.renderOrder = 2
      g.add(mesh)
      live.push({ ctx: canvas.getContext('2d'), texture, draw, w: size.w, h: size.h })
    }
    makeScreen(MFD_LEFT, { w: 384, h: 282 }, fitSquare(drawMfdAttitude))
    makeScreen(MFD_CENTRE, { w: 256, h: 338 }, fitSquare(drawMfd))
    makeScreen(MFD_RIGHT, { w: 384, h: 292 }, fitSquare(drawMfdNav))

    // The head-up display: green symbology on the combiner, drawn after the world without depth, so the HUD housing and posts do not cut it.
    const hudCanvas = document.createElement('canvas')
    hudCanvas.width = 512
    hudCanvas.height = 512
    const hudTexture = new CanvasTexture(hudCanvas)
    hudTexture.colorSpace = SRGBColorSpace
    const hudMaterial = new MeshBasicMaterial({ map: hudTexture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false })
    own.push(hudMaterial)
    const hudGeo = new PlaneGeometry(HUD.size, HUD.size)
    geos.push(hudGeo)
    const hud = new ThreeMesh(hudGeo, hudMaterial)
    hud.position.set(...HUD.centre)
    hud.frustumCulled = false
    hud.renderOrder = 4
    g.add(hud)
    live.push({ ctx: hudCanvas.getContext('2d'), texture: hudTexture, draw: drawHud, w: 512, h: 512 })

    parent.add(g)
    group = g
    onReady()
  })
  return {
    update(ps, pitch, roll) {
      if (stick) {
        stick.rotation.set(pitch * STICK_THROW, 0, -roll * STICK_THROW)
        pilot?.reach(stick.quaternion)
      }
      // The screens (and the HUD) are redrawn two a frame in turn, ten times a second at most, so their canvas draws and texture uploads never land in one frame.
      const now = performance.now()
      if (pending === 0 && now - last >= REDRAW_MS) {
        last = now
        pending = live.length
        cursor = 0
      }
      for (let n = 0; n < 2 && pending > 0; n++, pending--) {
        const sc = live[cursor++]
        if (!sc?.ctx) continue
        sc.ctx.save()
        sc.draw(sc.ctx, sc.w, sc.h, ps)
        sc.ctx.restore()
        sc.texture.needsUpdate = true
      }
    },
    dispose() {
      for (const gg of geos) gg.dispose()
      for (const sc of live) sc.texture.dispose()
      live = []
      geos.length = 0
      group?.removeFromParent()
      group = null
      for (const m of own) m.dispose()
      own.length = 0
    },
  }
}
