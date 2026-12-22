/**
 * The flight deck of every airliner (Boeing, Airbus, CRJ and ATR): the Boeing 737-800 cockpit by hakai315 (CC BY 4.0), prepared by
 * scripts/prepare-boeing-cockpit.mjs: the whole deck at real size (panels, overhead, pedestal, yokes, seats, windscreen frame and the nose shell round
 * it), nose to -z, the over-dense knobs thinned. It is used as it is and placed so the captain's eye is at the aircraft's eye point. Its displays are plain
 * black in the file: the primary flight display and the standby attitude indicator are drawn live over them. Loaded once and shared; until it arrives
 * (or if it cannot load) the box-built deck shows.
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
import { attitude } from './dialDraw'
import type { PanelState } from './canvasKit'
import { drawPfd } from './glassDraw'

/** The captain's (left seat) eye in the model's own frame (metres, +Y up, the nose towards -Z). */
export const BOEING_EYE = [-0.3, 2.15, -0.92] as const

type Vec = readonly [number, number, number]
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, ps: PanelState) => void

/**
 * The black display rectangles on the panel, in the model's frame (read off the model by ray-casting their corners): top-left, top-right and
 * bottom-left corners of the primary flight display, and of the small standby indicator next to it.
 */
const PFD = { tl: [-0.246, 1.926, -1.458], tr: [-0.149, 1.926, -1.458], bl: [-0.247, 1.829, -1.458] } as const
const STANDBY = { tl: [-0.123, 1.871, -1.458], tr: [-0.082, 1.871, -1.458], bl: [-0.123, 1.835, -1.458] } as const
/** How much the model's flat colours are dimmed (1 = as in the file). */
const BOEING_DIM = 0.9
/** A live picture sits this far in front of the black one (m). */
const LIFT = 0.0012
/** Redraw at most this often (ms). */
const REDRAW_MS = 100

let cache: Promise<Object3D | null> | null = null

function load(): Promise<Object3D | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/aircraft/cockpit-boeing.glb?v=7`)
    .then((gltf) => gltf.scene as Object3D)
    .catch((err) => {
      console.warn('Boeing cockpit model failed to load; the box-built deck stays', err)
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

export interface BoeingModelHandle {
  /** Redraw the live displays from the panel state (rate-limited). */
  update(ps: PanelState): void
  dispose(): void
}

/** A round gauge drawn into a square screen with a black ground. */
const roundGauge: Draw = (ctx, w, h, ps) => {
  ctx.fillStyle = '#050607'
  ctx.fillRect(0, 0, w, h)
  // The dial is drawn for a 256 px square.
  ctx.scale(w / 256, h / 256)
  attitude(ctx, 128, 128, ps)
}

/** Add the model to `parent` (its origin at the captain's eye) as soon as it has loaded, then call `onReady`. */
export function attachBoeingModel(parent: Group, envMap: Texture | null, isDisposed: () => boolean, onReady: () => void): BoeingModelHandle {
  let group: Group | null = null
  let live: Screen[] = []
  const own: Material[] = []
  const geos: { dispose(): void }[] = []
  let last = -Infinity
  void load().then((template) => {
    if (!template || isDisposed()) return
    const g = new Group()
    g.name = 'boeing-cockpit-model'
    g.position.set(-BOEING_EYE[0], -BOEING_EYE[1], -BOEING_EYE[2])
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
        // Metal shows the room it sits in: the more metallic a part is, the more of the environment it reflects.
        s.envMapIntensity = 0.3 + 0.9 * s.metalness
        // The file's flat colours are meant for a bright studio: under the sun and the cabin light they read much too pale, so the deck is dimmed to the dark steel of the others.
        s.color.multiplyScalar(BOEING_DIM)
        return s as Material
      })
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0]
    })
    g.add(body)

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
    makeScreen(PFD, { w: 512, h: 512 }, drawPfd)
    makeScreen(STANDBY, { w: 256, h: 256 }, roundGauge)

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

