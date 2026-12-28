/**
 * The flight deck of the heavy military transports (C-17, C-130, C-5, Il-76): one detailed cockpit model (the C-17A Globemaster III flight
 * deck by VTX, CC BY-NC-SA 4.0, prepared by scripts/prepare-heavy-cockpit.mjs: full geometry, textures resized, window glass removed).
 * It is used as it is, at its real size, with its own panels, seats, overhead and windscreen frame, and is placed so the model's pilot
 * seat is at the aircraft's eye point. Loaded once and shared; until it arrives (or if it cannot load) the box-built deck shows.
 */

import { CanvasTexture, CircleGeometry, Group, Matrix4, Mesh as ThreeMesh, MeshStandardMaterial as StdMat, PlaneGeometry, SRGBColorSpace, Vector3, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { isFighter, type AircraftId } from '../../config/aircraftCatalog'
import type { PanelState } from './canvasKit'
import { drawHeavyPfd, drawHeavyStandby, HEAVY_PFD_SIZE, HEAVY_STANDBY_SIZE } from './heavyDraw'

export const HEAVY_COCKPIT_IDS: readonly AircraftId[] = ['c17', 'c130', 'c5', 'il76']
export const hasHeavyCockpit = (id: AircraftId): boolean => HEAVY_COCKPIT_IDS.includes(id)
/** Every airliner and jet (Boeing, Airbus, the regional types and the business jet) flies with the A320 cockpit model (see airlinerModel.ts). */
export const BOEING_COCKPIT_IDS: readonly AircraftId[] = ['b737', 'b747', 'a220', 'a320', 'a321', 'a321neo', 'a330', 'a350', 'a380', 'crj900', 'atr72', 'global8000']
export const hasBoeingCockpit = (id: AircraftId): boolean => BOEING_COCKPIT_IDS.includes(id)
/** Decks with a modelled panel and no clickable switches of their own: the cabin switches sit at the top right and the live instrument row can be shown. */
export const hasPanelDeck = (id: AircraftId): boolean => hasHeavyCockpit(id) || hasBoeingCockpit(id)
/** Aircraft whose flight deck is a modelled one (the heavy transports, the Boeings and every fighter): the eye is close to real geometry, so the view is kept steady. */
export const hasModelledDeck = (id: AircraftId): boolean => hasPanelDeck(id) || isFighter(id)

/** The pilot's (left seat) eye in the model's own frame (metres, +Y up, the nose towards -Z). */
export const HEAVY_EYE = [-0.3, -1.88, -8.58] as const


let cache: Promise<Object3D | null> | null = null

export const preloadHeavyModel = (): Promise<unknown> => load()

function load(): Promise<Object3D | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/aircraft/cockpit-heavy.glb`)
    .then((gltf) => gltf.scene as Object3D)
    .catch((err) => {
      console.warn('Heavy transport cockpit model failed to load; the box-built deck stays', err)
      return null
    })
  return cache
}

/**
 * Where the painted displays are on the panel, in the model's own frame (read off the model by ray-casting the screen corners): the pilot's
 * primary flight display (top-left, top-right and bottom-left corners) and the centre and radius of the standby attitude indicator.
 */
const PFD = { tl: [-0.344, -2.057, -8.975], tr: [-0.242, -2.057, -8.975], bl: [-0.347, -2.154, -8.955] } as const
const STANDBY = { centre: [-0.202, -2.092, -8.967], radius: 0.0162 } as const
/** The live picture sits this far in front of the painted one (m). */
const LIFT = 0.0012
/** Redraw at most this often (ms). */
const REDRAW_MS = 100

interface Screen {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D | null
  texture: CanvasTexture
  draw: (c: CanvasRenderingContext2D, w: number, h: number, ps: PanelState) => void
  w: number
  h: number
}

export interface HeavyModelHandle {
  /** Redraw the live displays from the panel state (rate-limited). */
  update(ps: PanelState): void
  dispose(): void
}

/** Add the model to `parent` (its origin at the pilot's eye) as soon as it has loaded, then call `onReady`. */
export function attachHeavyModel(parent: Group, envMap: Texture | null, isDisposed: () => boolean, onReady: () => void): HeavyModelHandle {
  let group: Group | null = null
  let live: Screen[] = []
  let geos: { dispose(): void }[] = []
  let last = -Infinity
  const own: Material[] = []
  void load().then((template) => {
    if (!template || isDisposed()) return
    const g = new Group()
    g.name = 'heavy-cockpit-model'
    g.position.set(-HEAVY_EYE[0], -HEAVY_EYE[1], -HEAVY_EYE[2])
    // The model is skinned: a plain clone would stay bound to the original's bones.
    const body = cloneSkinned(template)
    body.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh) return
      mesh.frustumCulled = false
      // Own copies of the materials, so the shared model is never changed and these can be disposed with the deck.
      const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
        const s = (m as MeshStandardMaterial).clone()
        own.push(s)
        // The model's textures are painted for a lit cabin; a soft environment gives the panels their shape without washing them out.
        if (s.envMapIntensity !== undefined) {
          s.envMap = envMap
          s.envMapIntensity = 0.35
          s.metalness = Math.min(s.metalness, 0.4)
        }
        return s as Material
      })
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0]
    })
    g.add(body)
    // The live displays, over the painted ones. They are lit like the rest of the deck, so they sit in it rather than glow on top of it.
    const tl = new Vector3(...PFD.tl)
    const ex = new Vector3(...PFD.tr).sub(tl)
    const ey = tl.clone().sub(new Vector3(...PFD.bl))
    const width = ex.length()
    const height = ey.length()
    ex.normalize()
    ey.normalize()
    const ez = new Vector3().crossVectors(ex, ey).normalize()
    const basis = new Matrix4().makeBasis(ex, ey, ez)
    const makeScreen = (size: { w: number; h: number }, geo: PlaneGeometry | CircleGeometry, centre: Vector3, draw: (c: CanvasRenderingContext2D, w: number, h: number, ps: PanelState) => void): Screen => {
      const canvas = document.createElement('canvas')
      canvas.width = size.w
      canvas.height = size.h
      const texture = new CanvasTexture(canvas)
      texture.colorSpace = SRGBColorSpace
      texture.anisotropy = 4
      const material = new StdMat({ map: texture, roughness: 0.85, metalness: 0, envMap, envMapIntensity: 0.35 })
      own.push(material)
      const mesh = new ThreeMesh(geo, material)
      mesh.quaternion.setFromRotationMatrix(basis)
      mesh.position.copy(centre).addScaledVector(ez, LIFT)
      mesh.frustumCulled = false
      mesh.renderOrder = 2
      g.add(mesh)
      return { canvas, ctx: canvas.getContext('2d'), texture, draw, w: size.w, h: size.h }
    }
    const pfdGeo = new PlaneGeometry(width, height)
    const standbyGeo = new CircleGeometry(STANDBY.radius, 40)
    const screens: Screen[] = [
      makeScreen(HEAVY_PFD_SIZE, pfdGeo, tl.clone().addScaledVector(ex, width / 2).addScaledVector(ey, -height / 2), drawHeavyPfd),
      makeScreen(HEAVY_STANDBY_SIZE, standbyGeo, new Vector3(...STANDBY.centre), drawHeavyStandby),
    ]
    geos = [pfdGeo, standbyGeo]
    live = screens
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
      geos = []
      group?.removeFromParent()
      group = null
      for (const m of own) m.dispose()
      own.length = 0
    },
  }
}
