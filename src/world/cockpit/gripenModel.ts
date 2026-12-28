/**
 * The flight deck of every fighter: one detailed cockpit model (the JAS 39A Gripen flight deck by ngkoret, CC BY 4.0, prepared by
 * scripts/prepare-gripen-cockpit.mjs: full geometry, nose to -z, textures resized, glass and mirrors removed). It is used as it is, at its real
 * size, with its own panels, consoles, seat, stick and canopy frame, and is placed so the pilot's eye is at the aircraft's eye point. The three
 * multi-function displays and the head-up display are live, drawn over the model's blank screens; every other gauge stays the model's art.
 * Loaded once and shared; until it arrives (or if it cannot load) the box-built deck shows.
 */

import {
  CanvasTexture,
  Color,
  Group,
  Matrix4,
  Mesh as ThreeMesh,
  MeshBasicMaterial,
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
/** The centre stick: a box round it, in the model's frame, and its base to tilt about. */
/** A live picture sits this far in front of the painted one (m). */
const LIFT = 0.0012
/** Redraw at most this often (ms). */
const REDRAW_MS = 100

let cache: Promise<Object3D | null> | null = null

export const preloadGripenModel = (): Promise<unknown> => load()

function load(): Promise<Object3D | null> {
  cache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/aircraft/cockpit-fighter.glb`)
    .then((gltf) => gltf.scene as Object3D)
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
  /** Redraw the live displays from the panel state (rate-limited). */
  update(ps: PanelState): void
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
  let live: Screen[] = []
  const own: Material[] = []
  const geos: { dispose(): void }[] = []
  let last = -Infinity
  let pending = 0
  let cursor = 0
  void load().then((template) => {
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
    update(ps) {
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
