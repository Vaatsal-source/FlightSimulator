import { MeshLambertMaterial, type Material, type MeshStandardMaterial } from 'three'

/**
 * A matte copy of a scenery material, with plain (Lambert) lighting: on the rough, non-metallic walls, ground and leaves of the city it
 * looks the same as the physically based material and costs a fraction per pixel, which is what a laptop's graphics runs out of.
 */
export function matte<T extends Material>(material: T): T {
  const m = material as unknown as MeshStandardMaterial
  if (!m.isMeshStandardMaterial) return material
  const l = new MeshLambertMaterial({
    name: m.name, map: m.map, color: m.color, vertexColors: m.vertexColors, side: m.side, fog: m.fog, flatShading: m.flatShading,
    transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, alphaToCoverage: m.alphaToCoverage,
    depthTest: m.depthTest, depthWrite: m.depthWrite, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits,
    emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity,
  })
  // The city's materials add to the shader (the grain of the ground, the lit windows): keep that.
  l.onBeforeCompile = m.onBeforeCompile
  const key = m.customProgramCacheKey
  l.customProgramCacheKey = () => `matte ${key.call(m)}`
  l.userData = m.userData
  return l as unknown as T
}
