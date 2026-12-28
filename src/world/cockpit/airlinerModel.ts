/**
 * The flight deck of every airliner and the business jet: the "A320 Cockpit 2" model by davidmarton1987 (CC BY 4.0), prepared by
 * scripts/prepare-a320-cockpit.mjs: the flight deck of a fully textured A320 (panels with their painted faces and lettering, glareshield, overhead, pedestal,
 * seats, side-sticks, the roof and window frames) at real size, nose to -z, the window glass taken out. It is used as it is and placed so the captain's eye is at
 * the aircraft's eye point. Its six main screens are black in the file: the game draws them live (the captain's and first officer's primary flight displays and
 * headings, the upper ECAM and the engine page of the lower one); every other gauge stays the model's art. Loaded once and shared; until it arrives (or if it
 * cannot load) the box-built deck shows.
 */

import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Group,
  Matrix4,
  Mesh as ThreeMesh,
  MeshBasicMaterial,
  MeshStandardMaterial as StdMat,
  PlaneGeometry,
  Raycaster,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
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
import { heading } from './dialDraw'
import { drawEicas, drawEngines, drawPfd } from './glassDraw'
import type { HotspotId } from '../../game/departureProcedure'
import { controlLitWith, useProcedure } from '../../state/procedureStore'
import { getTelemetry } from '../../state/telemetry'

/** The captain's (left seat) eye in the model's own frame (metres, +Y up, the nose towards -Z). */
export const AIRLINER_EYE = [-0.45, 0.69, 2.6] as const

type Vec = readonly [number, number, number]
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, ps: PanelState) => void
interface Corners {
  tl: Vec
  tr: Vec
  bl: Vec
}

/**
 * Where the screens are on the panel, in the model's frame (read off the model by ray-casting each screen's corners; the panel face leans back at the top):
 * top-left, top-right and bottom-left corners.
 */
const CAP_PFD: Corners = { tl: [-0.634, 0.426, 1.748], tr: [-0.449, 0.426, 1.748], bl: [-0.634, 0.269, 1.794] }
const CAP_ND: Corners = { tl: [-0.436, 0.426, 1.748], tr: [-0.261, 0.426, 1.748], bl: [-0.436, 0.269, 1.794] }
const EWD: Corners = { tl: [-0.079, 0.431, 1.747], tr: [0.109, 0.431, 1.747], bl: [-0.079, 0.269, 1.794] }
const SD: Corners = { tl: [-0.082, 0.245, 1.801], tr: [0.112, 0.245, 1.801], bl: [-0.082, 0.133, 1.833] }
const FO_ND: Corners = { tl: [0.258, 0.426, 1.748], tr: [0.437, 0.426, 1.748], bl: [0.258, 0.269, 1.794] }
const FO_PFD: Corners = { tl: [0.452, 0.426, 1.748], tr: [0.634, 0.426, 1.748], bl: [0.452, 0.269, 1.794] }
/**
 * The controls of the guided departure, in the model's frame (read off the model by ray-casting each control): where each one is and how far from that point
 * a click still counts. The glow and the lamps are drawn here too.
 */
export const HOTSPOTS: Record<HotspotId, { p: Vec; r: number }> = {
  bat1: { p: [-0.031, 1.116, 2.44], r: 0.017 },
  bat2: { p: [-0.002, 1.115, 2.44], r: 0.017 },
  extpwr: { p: [0.041, 1.091, 2.38], r: 0.019 },
  adirs1: { p: [-0.283, 1.151, 2.612], r: 0.024 },
  adirs2: { p: [-0.231, 1.159, 2.61], r: 0.024 },
  adirs3: { p: [-0.185, 1.17, 2.609], r: 0.024 },
  gnd: { p: [-0.279, 1.018, 2.24], r: 0.021 },
  beacon: { p: [-0.098, 1.009, 2.189], r: 0.019 },
  apubleed: { p: [0, 1.05, 2.274], r: 0.021 },
  apumaster: { p: [-0.002, 1.015, 2.186], r: 0.021 },
  apustart: { p: [-0.001, 1.0, 2.147], r: 0.021 },
  seatbelt: { p: [0.037, 0.996, 2.141], r: 0.019 },
  taxilight: { p: [-0.043, 1.0, 2.145], r: 0.019 },
  mcdu: { p: [-0.186, 0.058, 1.917], r: 0.06 },
  rmp: { p: [-0.189, 0.03, 2.128], r: 0.05 },
  eng1: { p: [-0.023, 0.045, 2.304], r: 0.021 },
  eng2: { p: [0.026, 0.045, 2.304], r: 0.021 },
  flaps: { p: [0.079, 0.035, 2.402], r: 0.032 },
  parkbrk: { p: [0.021, 0.035, 2.549], r: 0.036 },
  baro: { p: [-0.251, 0.596, 1.968], r: 0.03 },
  fcu: { p: [-0.053, 0.605, 1.976], r: 0.05 },
  ecam: { p: [0.015, 0.35, 1.77], r: 0.08 },
  ecamsd: { p: [0.015, 0.19, 1.817], r: 0.07 },
  commercial: { p: [-0.136, 1.117, 2.444], r: 0.016 },
  galley: { p: [-0.129, 1.103, 2.411], r: 0.016 },
  gen1: { p: [-0.103, 1.091, 2.38], r: 0.016 },
  apugen: { p: [-0.043, 1.091, 2.38], r: 0.016 },
  bustie: { p: [0, 1.097, 2.396], r: 0.016 },
  acess: { p: [0.068, 1.11, 2.427], r: 0.016 },
  gen2: { p: [0.102, 1.091, 2.38], r: 0.016 },
  pack1: { p: [-0.135, 1.06, 2.3], r: 0.017 },
  pack2: { p: [0.135, 1.06, 2.3], r: 0.017 },
  bleed1: { p: [-0.098, 1.048, 2.271], r: 0.017 },
  bleed2: { p: [0.099, 1.048, 2.271], r: 0.017 },
  ramair: { p: [-0.051, 1.048, 2.271], r: 0.017 },
  hotair: { p: [0.124, 1.074, 2.335], r: 0.016 },
  aiwing: { p: [-0.129, 1.034, 2.234], r: 0.017 },
  aieng1: { p: [-0.072, 1.033, 2.231], r: 0.017 },
  aieng2: { p: [-0.045, 1.033, 2.231], r: 0.017 },
  probe: { p: [-0.001, 1.033, 2.231], r: 0.017 },
  fp1: { p: [-0.116, 1.13, 2.478], r: 0.016 },
  fp2: { p: [-0.086, 1.13, 2.478], r: 0.016 },
  fxl: { p: [-0.033, 1.13, 2.478], r: 0.016 },
  fmode: { p: [-0.004, 1.13, 2.478], r: 0.016 },
  fxr: { p: [0.023, 1.13, 2.478], r: 0.016 },
  fp3: { p: [0.076, 1.139, 2.483], r: 0.016 },
  fp4: { p: [0.103, 1.139, 2.483], r: 0.016 },
  strobe: { p: [-0.13, 1.012, 2.187], r: 0.014 },
  wing: { p: [-0.071, 1.012, 2.187], r: 0.014 },
  navlogo: { p: [-0.042, 1.012, 2.187], r: 0.014 },
  rwyoff: { p: [-0.128, 0.996, 2.141], r: 0.014 },
  landl: { p: [-0.102, 0.996, 2.141], r: 0.014 },
  landr: { p: [-0.07, 0.997, 2.142], r: 0.014 },
  nosmoke: { p: [0.06, 0.998, 2.142], r: 0.014 },
  emerexit: { p: [0.129, 0.994, 2.141], r: 0.016 },
  engmode: { p: [0.018, 0.05, 2.463], r: 0.028 },
  spdbrk: { p: [-0.082, 0.04, 2.38], r: 0.03 },
  fire1: { p: [-0.08, 1.184, 2.643], r: 0.03 },
  fireapu: { p: [0.001, 1.186, 2.648], r: 0.03 },
  fire2: { p: [0.096, 1.182, 2.637], r: 0.03 },
}

/** The thrust levers' foot (y, z in the model's frame) and how far they swing from idle to full thrust (rad). */
const LEVER_PIVOT = { y: -0.4, z: 2.3 }
const LEVER_TRAVEL = 0.3
/** The levers are held still for now (they do not follow the throttle); set to true to let them swing again. */
const LEVERS_MOVE = false

/** A live picture sits this far in front of the painted one (m). */
const LIFT = 0.002
/** Redraw at most this often (ms): drawing and uploading six canvases is what costs frames, not the model. */
const REDRAW_MS = 100

let cache: Promise<Object3D | null> | null = null

export const preloadAirlinerModel = (): Promise<unknown> => load()

function load(): Promise<Object3D | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/aircraft/cockpit-airliner.glb?v=1`)
    .then((gltf) => gltf.scene as Object3D)
    .catch((err) => {
      console.warn('Airliner cockpit model failed to load; the box-built deck stays', err)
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

export interface AirlinerModelHandle {
  /** Redraw the live displays from the panel state (rate-limited) and animate the glow and the lamps of the controls. */
  update(ps: PanelState): void
  /** The control a ray hits, or null. */
  pick(ray: Raycaster): HotspotId | null
  /** Calls back with the world position of every control (for the labels). */
  anchors(visit: (id: HotspotId, world: Vector3) => void): void
  dispose(): void
}

/** A page laid out for `lw` x `lh` px, shown whole and centred on a screen of another shape. */
const fit =
  (lw: number, lh: number, page: (ctx: CanvasRenderingContext2D, w: number, h: number, ps: PanelState) => void): Draw =>
  (ctx, w, h, ps) => {
    ctx.fillStyle = '#05080c'
    ctx.fillRect(0, 0, w, h)
    const k = Math.min(w / lw, h / lh)
    ctx.save()
    ctx.translate((w - lw * k) / 2, (h - lh * k) / 2)
    ctx.scale(k, k)
    page(ctx, lw, lh, ps)
    ctx.restore()
  }

/** The navigation display: the compass rose. */
const rose = (ctx: CanvasRenderingContext2D, w: number, h: number, ps: PanelState): void => {
  ctx.fillStyle = '#05080c'
  ctx.fillRect(0, 0, w, h)
  heading(ctx, w / 2, h / 2, ps)
}

interface Marks {
  glow: Sprite
  lamp: Sprite
  r: number
}

/** A soft round dot, for the glow and the lamps. */
function glowTexture(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')
  if (x) {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.35, 'rgba(255,255,255,0.65)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g
    x.fillRect(0, 0, 64, 64)
  }
  return new CanvasTexture(c)
}

/** Each frame: pulse the glow of the controls to press now, light the lamp of a switch that is on, and brighten the one under the pointer. */
const NO_ID = new Set<HotspotId>()
function animateMarks(marks: Map<HotspotId, Marks>): void {
  const st = useProcedure.getState()
  const proc = st.enabled ? st.proc : null
  const t = performance.now() / 1000
  const telemetry = getTelemetry()
  // The advanced mode does not show what to press next: the pilot knows. (The set is made once a frame, not once a control.)
  const glow = st.labelMode !== 'advanced' && proc !== null ? new Set(proc.glowing()) : NO_ID
  for (const [id, m] of marks) {
    const glowing = glow.has(id)
    const hovered = st.hover === id
    const show = glowing || hovered
    if (show !== m.glow.visible) m.glow.visible = show
    if (show) {
      const pulse = glowing ? 0.5 + 0.5 * Math.sin(t * 5) : 0.5
      // The big controls (a screen, the radio panel, the MCDU) glow no wider than a switch does: a glow three times their own size is a haze over the neighbours.
      const base = Math.min(m.r, 0.034)
      m.glow.scale.setScalar(base * (glowing ? 3.4 + 1.2 * pulse : 2.4))
      m.glow.material.opacity = hovered && !glowing ? 0.4 : 0.55 + 0.45 * pulse
      m.glow.updateMatrix()
    }
    const lit = controlLitWith(id, st, telemetry) === true
    if (lit !== m.lamp.visible) {
      m.lamp.visible = lit
      if (lit) {
        m.lamp.scale.setScalar(Math.min(m.r, 0.034) * 1.5)
        m.lamp.updateMatrix()
      }
    }
  }
}

/** Add the model to `parent` (its origin at the captain's eye) as soon as it has loaded, then call `onReady`. */
export function attachAirlinerModel(parent: Group, envMap: Texture | null, isDisposed: () => boolean, onReady: () => void): AirlinerModelHandle {
  let group: Group | null = null
  let live: Screen[] = []
  const own: Material[] = []
  const geos: { dispose(): void }[] = []
  let last = -Infinity
  const hits: ThreeMesh[] = []
  const scratch = new Vector3()
  const levers: Group[] = []
  let leverAngle = 0
  let pending = 0
  let cursor = 0
  const marks = new Map<HotspotId, Marks>()
  void load().then((template) => {
    if (!template || isDisposed()) return
    const g = new Group()
    g.name = 'airliner-cockpit-model'
    g.position.set(-AIRLINER_EYE[0], -AIRLINER_EYE[1], -AIRLINER_EYE[2])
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
        s.envMapIntensity = 0.35
        // Painted panels are seen at a slant: sharper texture filtering keeps their lettering readable.
        for (const tex of [s.map, s.normalMap, s.roughnessMap, s.metalnessMap, s.aoMap, s.emissiveMap]) if (tex) tex.anisotropy = 16
        return s as Material
      })
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0]
    })
    g.add(body)
    body.updateMatrixWorld(true)

    // The thrust levers (split from the deck by the bake) swing about their foot with the throttle.
    for (const name of ['thrust-left', 'thrust-right']) {
      const lever = body.getObjectByName(name)
      if (!lever) continue
      const pivot = new Group()
      pivot.position.set(name === 'thrust-left' ? -0.09 : 0.091, LEVER_PIVOT.y, LEVER_PIVOT.z)
      body.add(pivot)
      pivot.attach(lever)
      levers.push(pivot)
    }

    const makeScreen = (corners: Corners, size: { w: number; h: number }, draw: Draw): void => {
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
      texture.anisotropy = 8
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
    const pfd = fit(512, 512, drawPfd)
    makeScreen(CAP_PFD, { w: 512, h: 454 }, pfd)
    makeScreen(CAP_ND, { w: 512, h: 454 }, rose)
    makeScreen(EWD, { w: 512, h: 442 }, fit(512, 256, drawEicas))
    makeScreen(SD, { w: 512, h: 316 }, fit(512, 256, drawEngines))
    makeScreen(FO_ND, { w: 512, h: 454 }, rose)
    makeScreen(FO_PFD, { w: 512, h: 454 }, pfd)

    // The controls: an invisible sphere to hit, a soft glow for the one to press now, and a small lamp for a switch that is on.
    const dot = glowTexture()
    own.push({ dispose: () => dot.dispose() } as Material)
    const sphereGeo = new SphereGeometry(1, 8, 6)
    geos.push(sphereGeo)
    const hitMat = new MeshBasicMaterial({ visible: false })
    own.push(hitMat)
    for (const id of Object.keys(HOTSPOTS) as HotspotId[]) {
      const h = HOTSPOTS[id]
      const hit = new ThreeMesh(sphereGeo, hitMat)
      hit.position.set(...h.p)
      hit.scale.setScalar(h.r)
      hit.userData.hotspot = id
      hit.frustumCulled = false
      // They never move: their matrices are made once.
      hit.updateMatrix()
      hit.matrixAutoUpdate = false
      g.add(hit)
      hits.push(hit)
      const mk = (color: number, opacity: number): Sprite => {
        const m = new SpriteMaterial({ map: dot, color, transparent: true, opacity, depthTest: false, depthWrite: false, blending: AdditiveBlending })
        own.push(m)
        const sp = new Sprite(m)
        sp.position.set(...h.p)
        sp.renderOrder = 6
        sp.visible = false
        sp.frustumCulled = false
        sp.updateMatrix()
        sp.matrixAutoUpdate = false
        g.add(sp)
        return sp
      }
      marks.set(id, { glow: mk(0xffb020, 1), lamp: mk(0x66ff99, 0.9), r: h.r })
    }

    parent.add(g)
    group = g
    onReady()
  })
  return {
    pick(ray) {
      const hit = ray.intersectObjects(hits, false)[0]
      return (hit?.object.userData.hotspot as HotspotId | undefined) ?? null
    },
    anchors(visit) {
      for (const hit of hits) {
        hit.getWorldPosition(scratch)
        visit(hit.userData.hotspot as HotspotId, scratch)
      }
    },
    update(ps) {
      animateMarks(marks)
      // From idle (aft) to take-off thrust (forward); eased, so the lever moves like a hand and not like a jump.
      const want = LEVERS_MOVE ? -LEVER_TRAVEL * Math.min(1, Math.max(0, ps.t.throttle)) : 0
      leverAngle += (want - leverAngle) * 0.25
      for (const l of levers) l.rotation.x = leverAngle
      // The screens are redrawn two to a frame in turn, not all six together: six canvas draws and six texture uploads in one frame were a visible hitch.
      const now = performance.now()
      if (pending === 0 && now - last >= REDRAW_MS) {
        last = now
        pending = live.length
      }
      for (let k = 0; k < 2 && pending > 0; k++, pending--) {
        const sc = live[cursor++ % live.length]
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
