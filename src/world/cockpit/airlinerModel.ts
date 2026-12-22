/**
 * The flight deck of every airliner and the business jet: the "A320 Cockpit 2" model by davidmarton1987 (CC BY 4.0), prepared by
 * scripts/prepare-a320-cockpit.mjs: the flight deck of a fully textured A320 (panels with their painted faces and lettering, glareshield, overhead, pedestal,
 * seats, side-sticks, the roof and window frames) at real size, nose to -z, the window glass taken out. It is used as it is and placed so the captain's eye is at
 * the aircraft's eye point. Its six main screens are black in the file: the game draws them live (the captain's and first officer's primary flight displays and
 * headings, the upper ECAM and the engine page of the lower one); every other gauge stays the model's art. Loaded once and shared; until it arrives (or if it
 * cannot load) the box-built deck shows.
 */

import {
  CanvasTexture,
  Color,
  Group,
  Matrix4,
  Mesh as ThreeMesh,
  MeshStandardMaterial as StdMat,
  PlaneGeometry,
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
/** A live picture sits this far in front of the painted one (m). */
const LIFT = 0.002
/** Redraw at most this often (ms): drawing and uploading six canvases is what costs frames, not the model. */
const REDRAW_MS = 100

let cache: Promise<Object3D | null> | null = null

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
  /** Redraw the live displays from the panel state (rate-limited). */
  update(ps: PanelState): void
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

/** Add the model to `parent` (its origin at the captain's eye) as soon as it has loaded, then call `onReady`. */
export function attachAirlinerModel(parent: Group, envMap: Texture | null, isDisposed: () => boolean, onReady: () => void): AirlinerModelHandle {
  let group: Group | null = null
  let live: Screen[] = []
  const own: Material[] = []
  const geos: { dispose(): void }[] = []
  let last = -Infinity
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
        for (const tex of [s.map, s.normalMap, s.roughnessMap, s.metalnessMap, s.aoMap, s.emissiveMap]) if (tex) tex.anisotropy = 8
        return s as Material
      })
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0]
    })
    g.add(body)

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

    parent.add(g)
    group = g
    onReady()
  })
  return {
    update(ps) {
      const now = performance.now()
      if (now - last < REDRAW_MS) return
      last = now
      for (const sc of live) {
        if (!sc.ctx) continue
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
