/** Barcelona after dark, to match New Delhi: lit panes on the terminals' walls, and the city's street glow on the photographic ground round the airport. */
import { Color, LinearMipmapLinearFilter, SRGBColorSpace, TextureLoader, type Material, type Texture, type WebGLProgramParametersWithUniforms } from 'three'
import { CITY_DIR } from '../../config/cityWorld'
import { DELHI_GROUND_M } from '../../config/cityAirport'
import { nightUniform } from '../terrain/terrainMaterial'

/** The airport itself (x0, x1, z0, z1): no painted city light falls on it. The terrain shader leaves the same box dark. */
export const BCN_DARK = { x0: -2400, x1: 2350, z0: -1900, z1: 2050 }

const f = (n: number): string => n.toFixed(4)
/** The three colours of Delhi's lit panes, as the shader wants them (linear). */
const PANES = ['#ffe2a8', '#dcecff', '#ffd08a'].map((hex) => `vec3(${new Color(hex).toArray().map(f).join(', ')})`)

function addWorldPosition(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uBcnNight = nightUniform
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vBcnPos;')
    .replace('#include <fog_vertex>', '#include <fog_vertex>\nvBcnPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBcnPos;\nuniform float uBcnNight;')
}

/** Panes 6 m wide and 4.5 m high on every upright face of a building (roofs stay dark), each lit, warm or cool. */
export function lightTerminal(material: Material): void {
  material.onBeforeCompile = (shader) => {
    addWorldPosition(shader)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
if (uBcnNight > 0.01) {
  vec3 n = normalize(cross(dFdx(vBcnPos), dFdy(vBcnPos)));
  float up = vBcnPos.y - ${f(DELHI_GROUND_M)};
  if (abs(n.y) < 0.35 && up > 1.0) {
    // Counted along whichever map axis runs closer to the wall (a direction worked out pixel by pixel is noisy, and speckled the panes).
    vec2 cell = vec2((abs(n.x) > abs(n.z) ? vBcnPos.z : vBcnPos.x) / 6.0, up / 4.5);
    vec2 in_ = step(vec2(0.06), fract(cell)) * step(fract(cell), vec2(0.94));
    float r = fract(sin(dot(floor(cell), vec2(12.9898, 78.233))) * 43758.5453);
    vec3 pane = r < 0.5 ? ${PANES[0]} : r < 0.8 ? ${PANES[1]} : ${PANES[2]};
    totalEmissiveRadiance += pane * (0.8 + 0.2 * r) * in_.x * in_.y * uBcnNight * 0.55;
  }
}`,
    )
  }
  material.customProgramCacheKey = () => 'bcnTerminalPanes'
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
