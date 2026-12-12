/**
 * A tileable value-noise texture, baked once on the CPU. The terrain and sky shaders used to compute value noise per pixel
 * (four hashes and a bilinear mix, several times over); one filtered texture read does the same job for a fraction of the GPU
 * time, which matters most on integrated graphics.
 */

import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three'

import { noiseBytes, NOISE_CELLS, TEXELS_PER_CELL } from '../../simulation/noiseField'
export { bakeNoise, NOISE_CELLS } from '../../simulation/noiseField'

let shared: DataTexture | null = null

/** The one shared noise texture (never disposed: it lives as long as the page). */
export function getNoiseTexture(): DataTexture {
  if (!shared) {
    const size = NOISE_CELLS * TEXELS_PER_CELL
    shared = new DataTexture(noiseBytes(), size, size, RedFormat, UnsignedByteType)
    shared.wrapS = shared.wrapT = RepeatWrapping
    // Mipmapped: far-off terrain and sea read the averaged noise instead of a different texel every frame, which is what made them shimmer.
    shared.magFilter = LinearFilter
    shared.minFilter = LinearMipmapLinearFilter
    shared.generateMipmaps = true
    shared.needsUpdate = true
  }
  return shared
}

/** GLSL for the shaders: `tNoise(p)` has the same 0..1 range and one-unit lattice as the hash-based function it replaces. */
export const NOISE_GLSL = /* glsl */ `
uniform sampler2D uNoiseTex;
float tNoise(vec2 p) {
  return texture2D(uNoiseTex, p * ${(1 / NOISE_CELLS).toFixed(8)}).r;
}
`
