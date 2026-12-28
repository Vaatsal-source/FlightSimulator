import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  SRGBColorSpace,
  CanvasTexture,
  RepeatWrapping,
  TextureLoader,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three'
import { AIRPORTS } from '../../config/airports'
import { longestRunway } from '../../game/airportGeometry'
import { MeshBuilder } from './meshBuilder'
import { buildAirportPlan, papiColors, planToWorld, type AirportPlan, type LightColor, type Rgb } from './plan'
import { IS_BARCELONA, IS_CITY_WORLD } from '../../config/cityWorld'

/** Beyond this distance (m, from the runway end) markings and buildings are hidden; lights stay. */
export const DETAIL_DISTANCE = 10000
/** PAPI colours are only refreshed within this range. */
const PAPI_RANGE = 30000
/** Airfield lights are drawn within this distance (plus the airfield's own size). */
const LIGHT_RANGE = 16000
const DEG = Math.PI / 180

const LIGHT_RGB: Record<LightColor, Rgb> = {
  white: [1, 0.95, 0.8],
  green: [0.1, 1, 0.25],
  red: [1, 0.1, 0.08],
  blue: [0.15, 0.3, 1],
  amber: [1, 0.6, 0.12],
}
const PAPI_WHITE = new Color(1, 0.97, 0.85)
const PAPI_RED = new Color(1, 0.08, 0.05)

interface AirportNode {
  plan: AirportPlan
  group: Group
  detail: Group
  papiMesh: InstancedMesh
  /** World position of each PAPI bar centre, aligned with plan.papi. */
  papiWorld: { x: number; z: number }[]
  papiState: number[]
  cx: number
  cz: number
  detailRange: number
}

interface Built {
  root: Group
  nodes: AirportNode[]
  geos: BufferGeometry[]
  mats: Material[]
  texs: Texture[]
}

function designatorTexture(text: string): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 192
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#f2f2ee'
    ctx.font = 'bold 190px Arial, Helvetica, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 8)
  }
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** Lights keep a minimum apparent size: grow with camera distance so they stay visible as points. */
function patchLightMaterial(m: MeshBasicMaterial): void {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 lightCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      transformed *= clamp(distance(cameraPosition, lightCenter.xyz) / 500.0, 1.0, 60.0);`,
    )
  }
  m.customProgramCacheKey = () => 'airportLights'
}

/** Paving: the vertex colour (asphalt or concrete) with a real concrete texture on top, repeated every 16 m. The texture is levelled to mid grey, so it adds grain and stains, not brightness. */
function pavingMaterial(texs: Texture[]): MeshStandardMaterial {
  const map = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/concrete.webp`)
  map.wrapS = map.wrapT = RepeatWrapping
  map.anisotropy = 8
  texs.push(map)
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.concreteMap = { value: map }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', ['#include <common>', 'varying vec2 vConcrete;'].join('\n'))
      .replace('#include <begin_vertex>', ['#include <begin_vertex>', 'vConcrete = position.xz / 16.0;'].join('\n'))
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', ['#include <common>', 'uniform sampler2D concreteMap;', 'varying vec2 vConcrete;'].join('\n'))
      .replace('#include <color_fragment>', ['#include <color_fragment>', 'diffuseColor.rgb *= mix(textureLod(concreteMap, vConcrete, 5.0).rgb * 2.0, texture2D(concreteMap, vConcrete).rgb * 2.0, 0.3);'].join('\n'))
  }
  m.customProgramCacheKey = () => 'airportPaving'
  return m
}

function build(): Built {
  const geos: BufferGeometry[] = []
  const mats: Material[] = []
  const texs: Texture[] = []
  // Pavement lies a few centimetres above the flat terrain: pull it towards the camera so the two never fight.
  const groundMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 })
  const buildingMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, side: DoubleSide })
  const lightMat = new MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false })
  patchLightMaterial(lightMat)
  const pavingMat = pavingMaterial(texs)
  // Barcelona's runways are a darker asphalt.
  if (IS_BARCELONA) pavingMat.color.setScalar(0.55)
  // Delhi: the runway's pavement and markings are painted over the ground's layers in order (the layers are only millimetres apart).
  if (IS_CITY_WORLD) {
    for (const m of [groundMat, pavingMat]) {
      m.depthTest = false
      m.depthWrite = false
    }
  }
  mats.push(groundMat, buildingMat, lightMat, pavingMat)
  const lightGeo = new OctahedronGeometry(0.5, 0)
  const plane = new PlaneGeometry(1, 1)
  plane.rotateX(-Math.PI / 2)
  geos.push(lightGeo, plane)
  const texCache = new Map<string, MeshStandardMaterial>()
  const markMat = groundMat

  const root = new Group()
  root.name = 'Airports'
  const nodes: AirportNode[] = []
  const tmp = new Object3D()
  const col = new Color()

  for (const a of AIRPORTS) {
    if (a.class === 'carrier' || a.class === 'seaport') continue // a ship brings its own deck (Carrier.tsx), a seaport its own dock (Seaports.tsx)
    const plan = buildAirportPlan(a)
    const group = new Group()
    group.name = `airport-${a.id}`
    group.position.set(a.center.x, a.elevation, a.center.z)
    group.rotation.y = -a.runways[0].headingDeg * DEG
    root.add(group)

    // pavement (always visible)
    const pav = new MeshBuilder()
    for (const p of plan.pavement) pav.quad(p.x, p.y, p.z, p.width, p.length, -p.relHeadingDeg * DEG, p.color)
    // The corner of each fillet is its first point and the plan winds it face up: the triangles fan out from the corner.
    for (const f of plan.fillets) pav.face(f.pts.map((q): [number, number, number] => [q.x, f.y, q.z]), f.color, [0, 1, 0])
    const pavGeo = pav.build()
    geos.push(pavGeo)
    const pavMesh = new Mesh(pavGeo, pavingMat)
    pavMesh.name = 'pavement'
    if (IS_CITY_WORLD) pavMesh.renderOrder = -16
    group.add(pavMesh)

    // detail group: markings, designators, buildings
    const detail = new Group()
    detail.name = 'detail'
    group.add(detail)
    const mk = new MeshBuilder()
    for (const m of plan.markings) mk.quad(m.x, m.y, m.z, m.width, m.length, m.rot ?? 0, m.color)
    const mkGeo = mk.build()
    geos.push(mkGeo)
    const mkMesh = new Mesh(mkGeo, markMat)
    mkMesh.name = 'markings'
    if (IS_CITY_WORLD) mkMesh.renderOrder = -15
    detail.add(mkMesh)

    for (const d of plan.designators) {
      let mat = texCache.get(d.text)
      if (!mat) {
        const tex = designatorTexture(d.text)
        texs.push(tex)
        mat = new MeshStandardMaterial({ map: tex, alphaTest: 0.45, roughness: 0.9, side: DoubleSide })
        mats.push(mat)
        texCache.set(d.text, mat)
      }
      const m = new Mesh(plane, mat)
      m.position.set(d.x, 0.056, d.z)
      m.rotation.y = d.rotY
      m.scale.set(d.width, 1, d.height)
      m.name = `designator-${d.text}`
      detail.add(m)
    }

    const bl = new MeshBuilder()
    for (const b of plan.buildings) bl.gable(b.x, b.z, b.width, b.depth, b.base, b.height, b.shape === 'gable' ? b.ridge : 0, b.color)
    for (const d of plan.detail.boxes) bl.box(d.cx, d.cz, d.w, d.d, d.y0, d.h, d.color)
    for (const c of plan.detail.cylinders) bl.cyl(c.cx, c.cz, c.r, c.y0, c.h, c.color)
    const blGeo = bl.build()
    geos.push(blGeo)
    const blMesh = new Mesh(blGeo, buildingMat)
    blMesh.name = 'buildings'
    detail.add(blMesh)

    // lights (always visible)
    const lm = new InstancedMesh(lightGeo, lightMat, plan.lights.length)
    lm.name = 'lights'
    plan.lights.forEach((l, i) => {
      tmp.position.set(l.x, l.y, l.z)
      tmp.scale.setScalar(1)
      tmp.updateMatrix()
      lm.setMatrixAt(i, tmp.matrix)
      const c = LIGHT_RGB[l.color]
      lm.setColorAt(i, col.setRGB(c[0], c[1], c[2]))
    })
    lm.instanceMatrix.needsUpdate = true
    if (lm.instanceColor) lm.instanceColor.needsUpdate = true
    lm.frustumCulled = false
    group.add(lm)

    const papiCount = plan.papi.length * 4
    const pm = new InstancedMesh(lightGeo, lightMat, papiCount)
    pm.name = 'papi'
    plan.papi.forEach((p, e) => {
      p.lights.forEach((l, k) => {
        const i = e * 4 + k
        tmp.position.set(l.x, 0.8, l.z)
        tmp.scale.setScalar(2.2)
        tmp.updateMatrix()
        pm.setMatrixAt(i, tmp.matrix)
        pm.setColorAt(i, PAPI_RED)
      })
    })
    pm.instanceMatrix.needsUpdate = true
    pm.frustumCulled = false
    group.add(pm)

    nodes.push({
      plan,
      group,
      detail,
      papiMesh: pm,
      papiWorld: plan.papi.map((p) => planToWorld(a, p.cx, p.cz)),
      papiState: plan.papi.map(() => -1),
      cx: a.center.x,
      cz: a.center.z,
      // Every runway reaches at most its own length from the primary's centre.
      detailRange: DETAIL_DISTANCE + longestRunway(a),
    })
  }
  return { root, nodes, geos, mats, texs }
}

export function Airports({ shadows }: { shadows: boolean }) {
  const built = useMemo(build, [])

  useEffect(() => {
    built.root.traverse((o) => {
      const mesh = o as Mesh
      if (!mesh.isMesh || (o as InstancedMesh).isInstancedMesh) return
      const isGround = o.name === 'pavement' || o.name === 'markings' || o.name.startsWith('designator')
      mesh.receiveShadow = shadows
      mesh.castShadow = shadows && !isGround
    })
    for (const m of built.mats) m.needsUpdate = true
  }, [built, shadows])

  useEffect(() => {
    return () => {
      built.geos.forEach((g) => g.dispose())
      built.mats.forEach((m) => m.dispose())
      built.texs.forEach((t) => t.dispose())
      built.root.traverse((o) => {
        if ((o as InstancedMesh).isInstancedMesh) (o as InstancedMesh).dispose()
        if ((o as Mesh).isMesh) (o as Mesh).geometry?.dispose()
      })
    }
  }, [built])

  useFrame(({ camera }) => {
    const cp = camera.position
    for (const n of built.nodes) {
      const dist = Math.hypot(cp.x - n.cx, cp.z - n.cz)
      // Lights and halos of far airfields are not drawn (they are sub-pixel and cost a draw call and thousands of triangles each).
      const near = dist < LIGHT_RANGE + n.detailRange
      if (n.group.visible !== near) n.group.visible = near
      const show = dist < n.detailRange
      if (n.detail.visible !== show) n.detail.visible = show
      if (dist > PAPI_RANGE) continue
      let dirty = false
      n.plan.papi.forEach((_, e) => {
        const w = n.papiWorld[e]
        const horiz = Math.hypot(cp.x - w.x, cp.z - w.z)
        const angle = Math.atan2(cp.y - (n.plan.airport.elevation + 0.8), Math.max(horiz, 1e-3)) / DEG
        const whites = papiColors(angle)
        const code = whites.reduce((s, v, k) => s | (v ? 1 << k : 0), 0)
        if (n.papiState[e] === code) return
        n.papiState[e] = code
        whites.forEach((v, k) => n.papiMesh.setColorAt(e * 4 + k, v ? PAPI_WHITE : PAPI_RED))
        dirty = true
      })
      if (dirty && n.papiMesh.instanceColor) n.papiMesh.instanceColor.needsUpdate = true
    }
  })

  return <primitive object={built.root} />
}
