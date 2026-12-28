import { floodlit } from './apronLights'
import {
  Vector2,
  CanvasTexture,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type MeshStandardMaterialParameters,
} from 'three'
import { matte } from '../matte'

/**
 * The materials of the New Delhi map: real photographic textures (public/tex/, resized from Poly Haven and ambientCG CC0 sets, see the Credits page) for the
 * ground, roads, roofs and walls, with the windows painted over the walls' texture. Textures load after the first frame; until then the plain colour shows.
 */
const base = (): string => `${import.meta.env.BASE_URL}tex/`
const loader = new TextureLoader()

function image(name: string, srgb: boolean, onLoad?: (t: Texture) => void): Texture {
  const t = loader.load(`${base()}${name}.webp`, onLoad)
  t.wrapS = t.wrapT = RepeatWrapping
  t.anisotropy = 8
  t.minFilter = LinearMipmapLinearFilter
  if (srgb) t.colorSpace = SRGBColorSpace
  return t
}

/** One bay of a wall (3.4 m wide, 3.2 m high) on a canvas: the texture of the wall repeated, and a window. */
function wallTexture(src: string, kind: 'facade' | 'brick' | 'glass'): CanvasTexture {
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  const paint = (img?: HTMLImageElement): void => {
    if (kind === 'glass') {
      // A curtain wall: dark glass with a sky reflection in the upper part of each pane, and thin mullions.
      const grad = g.createLinearGradient(0, 0, S * 0.6, S)
      grad.addColorStop(0, '#c4dcee')
      grad.addColorStop(0.45, '#6f92ae')
      grad.addColorStop(1, '#3a566c')
      g.fillStyle = grad
      g.fillRect(0, 0, S, S)
      g.fillStyle = 'rgba(255,255,255,0.12)'
      g.beginPath()
      g.moveTo(0, S * 0.55)
      g.lineTo(S * 0.6, 0)
      g.lineTo(S, 0)
      g.lineTo(S, 40)
      g.lineTo(S * 0.2, S * 0.9)
      g.fill()
      // Sand-coloured frames: a column at the left, a transom at the bottom and the middle, a mullion in each half and the slanted bracing of a terminal's glass wall.
      g.fillStyle = '#d9c3a0'
      g.fillRect(0, 0, 22, S)
      g.fillRect(0, S - 20, S, 20)
      g.fillRect(0, S * 0.5 - 5, S, 10)
      g.fillRect(S * 0.5 - 4, 0, 8, S)
      g.strokeStyle = '#cdb691'
      g.lineWidth = 5
      g.beginPath()
      g.moveTo(22, S * 0.5)
      g.lineTo(S * 0.5, 0)
      g.moveTo(S * 0.5, S * 0.5)
      g.lineTo(S, 0)
      g.moveTo(22, S - 20)
      g.lineTo(S * 0.5, S * 0.5)
      g.moveTo(S * 0.5, S - 20)
      g.lineTo(S, S * 0.5)
      g.stroke()
      return
    }
    g.fillStyle = kind === 'brick' ? '#b8826a' : '#d9d6cf'
    g.fillRect(0, 0, S, S)
    if (img) {
      // The material's photograph, about a metre across: three repeats over a bay.
      const n = 3
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) g.drawImage(img, (i * S) / n, (j * S) / n, S / n + 1, S / n + 1)
    }
    // The window: a pale frame, dark glass that lightens towards the top, a mullion and a sill.
    const x = 150, y = 96, w = 212, h = 240
    g.fillStyle = '#e8e6e1'
    g.fillRect(x - 12, y - 12, w + 24, h + 24)
    const glass = g.createLinearGradient(0, y, 0, y + h)
    glass.addColorStop(0, '#b4cadc')
    glass.addColorStop(0.5, '#6d8aa3')
    glass.addColorStop(1, '#40586c')
    g.fillStyle = glass
    g.fillRect(x, y, w, h)
    g.fillStyle = '#d6d4cf'
    g.fillRect(x + w / 2 - 4, y, 8, h)
    g.fillRect(x, y + h * 0.42, w, 6)
    g.fillStyle = 'rgba(255,255,255,0.18)'
    g.beginPath()
    g.moveTo(x, y + h * 0.5)
    g.lineTo(x + w * 0.55, y)
    g.lineTo(x + w, y)
    g.lineTo(x + w, y + 30)
    g.lineTo(x + w * 0.3, y + h * 0.5)
    g.fill()
    g.fillStyle = '#c4c1ba'
    g.fillRect(x - 22, y + h + 12, w + 44, 14)
    g.fillStyle = 'rgba(0,0,0,0.18)'
    g.fillRect(0, S - 6, S, 6)
  }
  paint()
  const t = new CanvasTexture(c)
  t.wrapS = t.wrapT = RepeatWrapping
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  t.minFilter = LinearMipmapLinearFilter
  if (kind !== 'glass') {
    const img = new Image()
    img.onload = () => {
      paint(img)
      t.needsUpdate = true
    }
    img.src = `${base()}${src}.webp`
  }
  return t
}

/** The paving of an apron: slabs of 6 m, four by four on the canvas (24 m), each a shade of its own, with dark joints, over the photograph of concrete. */
function slabTexture(): CanvasTexture {
  const S = 512
  const N = 4
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  const paint = (img?: HTMLImageElement): void => {
    const cell = S / N
    let seed = 7
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const l = 176 + Math.floor(rnd() * 34)
        g.fillStyle = `rgb(${l},${l - 2},${l - 6})`
        g.fillRect(i * cell, j * cell, cell, cell)
        if (img) {
          g.globalAlpha = 0.32
          g.drawImage(img, i * cell, j * cell, cell, cell)
          g.globalAlpha = 1
        }
        // The joint: a dark line, with a light edge beside it.
        g.fillStyle = 'rgba(70,66,60,0.85)'
        g.fillRect(i * cell, j * cell, cell, 3)
        g.fillRect(i * cell, j * cell, 3, cell)
        g.fillStyle = 'rgba(255,255,255,0.18)'
        g.fillRect(i * cell + 3, j * cell + 3, cell - 3, 2)
        g.fillRect(i * cell + 3, j * cell + 3, 2, cell - 3)
      }
    }
  }
  paint()
  const t = new CanvasTexture(c)
  t.wrapS = t.wrapT = RepeatWrapping
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  t.minFilter = LinearMipmapLinearFilter
  const img = new Image()
  img.onload = () => {
    paint(img)
    t.needsUpdate = true
  }
  img.src = `${base()}concrete_c.webp`
  return t
}

const std = (p: MeshStandardMaterialParameters): MeshStandardMaterial => new MeshStandardMaterial({ vertexColors: true, ...p })

/** A little variation over the ground so that no patch is one flat tone: the same noise on every ground material. */
function grain(m: MeshStandardMaterial): MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <project_vertex>', '#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;\nfloat h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat n2(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.9 + 0.2 * n2(vWp.xz * 0.03);')
  }
  return m
}

export interface DelhiMaterials {
  facade: MeshStandardMaterial
  glass: MeshStandardMaterial
  brick: MeshStandardMaterial
  tiles: MeshStandardMaterial
  flat: MeshStandardMaterial
  grass: MeshStandardMaterial
  concrete: MeshStandardMaterial
  asphalt: MeshStandardMaterial
  plain: MeshStandardMaterial
  tree: MeshStandardMaterial
  dispose(): void
}

/** The lit windows of a bay at night (black elsewhere): the same layout as the painted bay of `wallTexture`. */
function glowTexture(kind: 'window' | 'glass'): CanvasTexture {
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  if (kind === 'glass') {
    // The panes of the curtain wall (15 x 10): every one lit, warm or cool, from a fixed pattern.
    const pw = S / 15, ph = S / 10
    for (let j = 0; j < 10; j++) {
      for (let i = 0; i < 15; i++) {
        const h = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453
        const r = h - Math.floor(h)
        g.fillStyle = r < 0.5 ? '#ffe2a8' : r < 0.8 ? '#dcecff' : '#ffd08a'
        g.globalAlpha = 0.8 + 0.2 * r
        g.fillRect(i * pw + 2, j * ph + 2, pw - 4, ph - 4)
      }
    }
    g.globalAlpha = 1
  } else {
    g.fillStyle = '#ffc872'
    g.fillRect(150, 96, 212, 240)
    g.fillStyle = '#000'
    g.fillRect(150 + 212 / 2 - 4, 96, 8, 240)
  }
  const t = new CanvasTexture(c)
  t.wrapS = t.wrapT = RepeatWrapping
  t.colorSpace = SRGBColorSpace
  return t
}

/** The window glow of a wall material: each bay is lit or dark at random, and only at night (the material's emissive colour is black by day). */
function lightWindows(m: MeshStandardMaterial, kind: 'window' | 'glass'): void {
  m.emissiveMap = glowTexture(kind)
  m.emissive.setScalar(0)
  // The glass wall's panes are already lit or dark in the picture.
  if (kind === 'glass') return
  const prev = m.onBeforeCompile
  m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_EMISSIVEMAP\ntotalEmissiveRadiance *= (0.75 + 0.25 * fract(sin(dot(floor(vEmissiveMapUv), vec2(12.9898, 78.233))) * 43758.5453));\n#endif',
    )
  }
  m.customProgramCacheKey = () => 'delhiLitWindows' + kind
}

export function createDelhiMaterials(): DelhiMaterials {
  const side = 2 // DoubleSide: the outlines of OpenStreetMap are not all wound the same way
  const facade = std({ map: wallTexture('facade_c', 'facade'), roughness: 0.85, metalness: 0, flatShading: true, side })
  const brick = std({ map: wallTexture('brick_c', 'brick'), roughness: 0.9, metalness: 0, flatShading: true, side })
  // The glass of the terminals and towers: a curtain wall of 15 x 10 panes with its own normal and roughness maps (ambientCG Facade001), one tile to 90 x 60 m.
  const glass = std({ map: image('glassf_c', true), normalMap: image('glassf_n', false), normalScale: new Vector2(1, 1), roughnessMap: image('glassf_r', false), roughness: 1, metalness: 0.25, envMapIntensity: 0.9, flatShading: true, side })
  glass.color.setRGB(0.85, 1.05, 1.4)
  const tiles = std({ map: image('roof_c', true), roughness: 0.75, metalness: 0, flatShading: true, side })
  const flat = std({ map: image('concrete_c', true), roughness: 0.9, metalness: 0, flatShading: true, side })
  // (No normal maps on the ground: at a distance they only make the surface crawl.)
  const grass = grain(std({ map: image('grass_c', true), roughness: 0.95, metalness: 0, side }))
  const concrete = grain(std({ map: slabTexture(), roughness: 0.88, metalness: 0, side }))
  const asphalt = grain(std({ map: image('road_c', true), roughness: 0.82, metalness: 0, side }))
  const plain = std({ roughness: 0.35, metalness: 0, side })
  const tree = std({ flatShading: true, roughness: 0.95 })
  // Roofs: pull the photograph towards its own average, so the surface is smooth and does not glitter.
  for (const m of [tiles, flat]) {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n#ifdef USE_MAP\ndiffuseColor.rgb = mix(textureLod(map, vMapUv, 10.0).rgb * diffuseColor.rgb / max(texture2D(map, vMapUv).rgb, vec3(0.001)), diffuseColor.rgb, 0.06);\n#endif',
      )
    }
    m.customProgramCacheKey = () => 'delhiSmoothRoof'
  }
  // The grass and the roads: the photograph's fine grain is mostly taken out (a blend with a blurred copy of itself, four levels down), so the ground is smooth.
  for (const [m, lod, keep] of [[grass, 9, 0.04], [asphalt, 7, 0.12]] as const) {
    const prev = m.onBeforeCompile
    m.onBeforeCompile = (shader, renderer) => {
      prev?.call(m, shader, renderer)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>\n#ifdef USE_MAP\ndiffuseColor.rgb = mix(textureLod(map, vMapUv, ${lod}.0).rgb * diffuseColor.rgb / max(texture2D(map, vMapUv).rgb, vec3(0.001)), diffuseColor.rgb, ${keep});\n#endif`,
      )
    }
    m.customProgramCacheKey = () => `delhiSmoothGround${lod}`
  }
  // The photographs are taken in flat light: a little brighter under the game's sun.
  for (const [m, k] of [[grass, 1.45], [concrete, 0.75], [asphalt, 1.55], [flat, 2.3], [tiles, 1.9], [facade, 1.45], [brick, 1.35]] as const) m.color.setScalar(k)
  for (const m of [grass, concrete, asphalt, plain]) {
    m.depthTest = false
    m.depthWrite = false
  }
  lightWindows(facade, 'window')
  lightWindows(brick, 'window')
  lightWindows(glass, 'glass')
  // Plain lighting for everything matte (all but the glass): the same picture, much less work for each pixel.
  const lit = { facade: matte(facade), brick: matte(brick), tiles: matte(tiles), flat: matte(flat), grass: matte(grass), concrete: matte(concrete), asphalt: matte(asphalt), plain: matte(plain), tree: matte(tree) }
  const all = [...Object.values(lit), glass]
  for (const m of [lit.concrete, lit.asphalt, lit.plain]) floodlit(m)
  return {
    ...lit, glass,
    dispose() {
      for (const m of all) {
        m.map?.dispose()
        m.normalMap?.dispose()
        m.dispose()
      }
    },
  }
}
