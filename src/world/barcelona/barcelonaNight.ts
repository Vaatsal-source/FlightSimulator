/** Barcelona after dark, to match New Delhi: lit panes on the terminals' walls, and the city's street glow on the photographic ground round the airport. */
import { Color, LinearMipmapLinearFilter, SRGBColorSpace, TextureLoader, type Material, type Texture, type WebGLProgramParametersWithUniforms } from 'three'
import { CITY_DIR } from '../../config/cityWorld'
import { DELHI_GROUND_M } from '../../config/cityAirport'
import { nightUniform } from '../terrain/terrainMaterial'

/** The airport itself (x0, x1, z0, z1): no painted city light falls on it. The terrain shader leaves the same box dark. */
export const BCN_DARK = { x0: -2400, x1: 2350, z0: -1900, z1: 2050 }

const f = (n: number): string => n.toFixed(4)
const glsl = (hex: string): string => `vec3(${new Color(hex).toArray().map(f).join(', ')})`
/** The terminals glow a light blue; their jet bridges (the `bcnBridge` attribute, BarcelonaTerminals) a whitish light. */
const TERMINAL_GLOW = glsl('#9ccfff')
const BRIDGE_GLOW = glsl('#eef3ff')

function addWorldPosition(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uBcnNight = nightUniform
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vBcnPos;')
    .replace('#include <fog_vertex>', '#include <fog_vertex>\nvBcnPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBcnPos;\nuniform float uBcnNight;')
}

/** A soft, even glow on every upright face of a building (roofs stay dark), shaded by the wall's own picture so its windows and frames still show. */
export function lightTerminal(material: Material): void {
  material.onBeforeCompile = (shader) => {
    addWorldPosition(shader)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float bcnBridge;\nvarying float vBcnBridge;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvBcnBridge = bcnBridge;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBcnBridge;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
if (uBcnNight > 0.01) {
  vec3 n = normalize(cross(dFdx(vBcnPos), dFdy(vBcnPos)));
  if (abs(n.y) < 0.35 && vBcnPos.y - ${f(DELHI_GROUND_M)} > 1.0) {
    vec3 glow = mix(${TERMINAL_GLOW}, ${BRIDGE_GLOW}, step(0.5, vBcnBridge));
    totalEmissiveRadiance += glow * (0.12 + 0.45 * dot(diffuseColor.rgb, vec3(0.3333))) * uBcnNight;
  }
}`,
      )
  }
  material.customProgramCacheKey = () => 'bcnTerminalGlow'
}

/** The city's lights (the picture the terrain uses) on a ground material that lies over the terrain. Returns the picture, for disposal. */
export function lightGround(materials: () => readonly Material[]): Texture {
  const tex = new TextureLoader().load(`${import.meta.env.BASE_URL}${CITY_DIR}/aerial-lights-1.webp`, () => materials().forEach((m) => (m.needsUpdate = true)))
  tex.flipY = false
  tex.colorSpace = SRGBColorSpace
  tex.minFilter = LinearMipmapLinearFilter
  return tex
}

export function addStreetGlow(material: Material, lights: Texture): void {
  material.onBeforeCompile = (shader) => {
    addWorldPosition(shader)
    shader.uniforms.uBcnLights = { value: lights }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uBcnLights;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
if (uBcnNight > 0.01 && !(vBcnPos.x > ${f(BCN_DARK.x0)} && vBcnPos.x < ${f(BCN_DARK.x1)} && vBcnPos.z > ${f(BCN_DARK.z0)} && vBcnPos.z < ${f(BCN_DARK.z1)})) {
  vec2 lq = (vBcnPos.xz - vec2(-11000.0, -10000.0)) / vec2(22000.0, 20000.0);
  totalEmissiveRadiance += texture2D(uBcnLights, lq).rgb * uBcnNight;
}`,
      )
  }
  material.customProgramCacheKey = () => 'bcnStreetGlow'
}
