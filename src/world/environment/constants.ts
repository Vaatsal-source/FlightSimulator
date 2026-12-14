import { Color, LinearSRGBColorSpace, Vector3 } from 'three'
import type { TimeOfDay, Weather } from '../types'

/** Radius of the sky dome (m). It follows the camera, so it only needs to sit inside the camera far plane. */
export const SKY_RADIUS = 30000

/**
 * Everything the sky, lights, water and clouds need for one time of day.
 * Colours are 0xRRGGBB numbers in sRGB, the same as typed in a colour picker.
 * `fogColor` equals `horizonColor`, so the distance fades into the sky.
 */
export interface EnvironmentLook {
  fogColor: number
  horizonColor: number
  zenithColor: number
  /** Unit vector pointing towards the sun. +X is east. */
  sunDirection: Vector3
  sunColor: number
  sunIntensity: number
  hemiSkyColor: number
  hemiGroundColor: number
  hemiIntensity: number
  waterDeep: number
  waterShallow: number
  /** 0..1 brightness multiplier of the water body colour. */
  waterLight: number
  /** Diffuse colour of cloud puffs. */
  cloudColor: number
  /** Self-lit colour of cloud puffs: their shaded underside. */
  cloudShade: number
  cloudShadeIntensity: number
  /** 0..1 brightness of the stars. */
  stars: number
  /** Multipliers on the cloud count and on the fog distance (weather). */
  cloudScale: number
  fogScale: number
}

function dir(x: number, y: number, z: number): Vector3 {
  return new Vector3(x, y, z).normalize()
}

const LOOKS: Record<TimeOfDay, EnvironmentLook> = {
  // Low warm sun in the east, soft pink-gold horizon.
  morning: {
    fogColor: 0xe8c8b4,
    horizonColor: 0xe8c8b4,
    zenithColor: 0x5c86c4,
    sunDirection: dir(0.9, 0.26, -0.3),
    sunColor: 0xffc890,
    sunIntensity: 2.2,
    hemiSkyColor: 0xcdd6f0,
    hemiGroundColor: 0x6e6858,
    hemiIntensity: 0.95,
    waterDeep: 0x1b4f6e,
    waterShallow: 0x4f9ab0,
    waterLight: 0.8,
    cloudColor: 0xffe6d6,
    cloudShade: 0x9a8aa4,
    cloudShadeIntensity: 0.5,
    stars: 0,
    cloudScale: 1,
    fogScale: 1,
  },
  // High white sun, blue sky.
  noon: {
    fogColor: 0xbcd6ea,
    horizonColor: 0xbcd6ea,
    zenithColor: 0x2a6bd0,
    sunDirection: dir(0.15, 0.96, 0.22),
    sunColor: 0xfff6e8,
    sunIntensity: 2.6,
    hemiSkyColor: 0xcfe4ff,
    hemiGroundColor: 0x6c7a55,
    hemiIntensity: 1.15,
    waterDeep: 0x16618c,
    waterShallow: 0x3fa6b8,
    waterLight: 1,
    cloudColor: 0xffffff,
    cloudShade: 0x8394a8,
    cloudShadeIntensity: 0.55,
    stars: 0,
    cloudScale: 1,
    fogScale: 1,
  },
  // Low orange sun in the west, deeper blue zenith.
  evening: {
    fogColor: 0xe8a878,
    horizonColor: 0xe8a878,
    zenithColor: 0x1f3f84,
    sunDirection: dir(-0.9, 0.22, 0.3),
    sunColor: 0xff9a50,
    sunIntensity: 2.0,
    hemiSkyColor: 0xa8b0d8,
    hemiGroundColor: 0x5a5048,
    hemiIntensity: 0.8,
    waterDeep: 0x143d5e,
    waterShallow: 0x46788e,
    waterLight: 0.7,
    cloudColor: 0xffc8a0,
    cloudShade: 0x6a5a88,
    cloudShadeIntensity: 0.5,
    stars: 0,
    cloudScale: 1,
    fogScale: 1,
  },
  // Moon high in the sky, a deep blue dome, faint light.
  night: {
    fogColor: 0x0b1226,
    horizonColor: 0x0b1226,
    zenithColor: 0x02050f,
    sunDirection: dir(0.35, 0.72, -0.55),
    sunColor: 0xa9c0ff,
    sunIntensity: 0.38,
    hemiSkyColor: 0x24345c,
    hemiGroundColor: 0x10141c,
    hemiIntensity: 0.55,
    waterDeep: 0x050d18,
    waterShallow: 0x0c2030,
    waterLight: 0.3,
    cloudColor: 0x39446a,
    cloudShade: 0x11182c,
    cloudShadeIntensity: 0.6,
    stars: 1,
    cloudScale: 1,
    fogScale: 1,
  },
}

const lum = (hex: number): number => {
  const c = new Color(hex)
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b
}

/** `hex` pulled towards a grey of its own brightness (lifted by `lift`), `k` of the way. */
function greyed(hex: number, k: number, lift = 0): number {
  const l = Math.max(0, Math.min(1, lum(hex) + lift))
  const grey = new Color().setRGB(l, l * 1.02, l * 1.05)
  return new Color(hex).lerp(grey, k).getHex()
}

function weatherLook(base: EnvironmentLook, weather: Weather): EnvironmentLook {
  if (weather === 'clear') return base
  if (weather === 'thunderstorm') {
    // A low black ceiling of cloud: the sun is gone, the light is flat and dim, the haze is close and the sea is slate.
    const dark = (hex: number) => greyed(hex, 0.9, -0.2)
    const horizon = dark(base.horizonColor)
    return {
      ...base,
      fogColor: horizon,
      horizonColor: horizon,
      zenithColor: dark(base.zenithColor),
      sunIntensity: base.sunIntensity * 0.3,
      hemiSkyColor: dark(base.hemiSkyColor),
      hemiIntensity: base.hemiIntensity * 1.3,
      waterDeep: dark(base.waterDeep),
      waterShallow: dark(base.waterShallow),
      waterLight: base.waterLight * 0.8,
      cloudColor: dark(base.cloudColor),
      cloudShade: dark(base.cloudShade),
      cloudShadeIntensity: 1,
      stars: 0,
      cloudScale: 3.6,
      fogScale: 0.4,
    }
  }
  // The greyed looks: how far the colours are pulled towards grey, how much sun is left, and the cloud and haze multipliers.
  const T: Record<'partlyCloudy' | 'haze' | 'overcast' | 'rain' | 'fog', { k: number; lift: number; sun: number; hemi: number; stars: number; cloud: number; fogScale: number; shade: number }> = {
    partlyCloudy: { k: 0.16, lift: 0, sun: 0.85, hemi: 1.03, stars: 0.8, cloud: 1.7, fogScale: 0.95, shade: 1.05 },
    haze: { k: 0.42, lift: 0.07, sun: 0.62, hemi: 1.08, stars: 0.4, cloud: 0.6, fogScale: 0.36, shade: 1 },
    overcast: { k: 0.62, lift: 0, sun: 0.32, hemi: 1.12, stars: 0.2, cloud: 2.4, fogScale: 0.8, shade: 1.3 },
    rain: { k: 0.76, lift: -0.06, sun: 0.2, hemi: 1.2, stars: 0, cloud: 3.0, fogScale: 0.42, shade: 1.6 },
    fog: { k: 0.8, lift: 0.12, sun: 0.4, hemi: 1.12, stars: 0, cloud: 0.5, fogScale: 0.14, shade: 1.3 },
  }
  const t = T[weather]
  const g = (hex: number) => greyed(hex, t.k, t.lift)
  const horizon = g(base.horizonColor)
  return {
    ...base,
    fogColor: horizon,
    horizonColor: horizon,
    zenithColor: g(base.zenithColor),
    sunIntensity: base.sunIntensity * t.sun,
    hemiSkyColor: g(base.hemiSkyColor),
    hemiIntensity: base.hemiIntensity * t.hemi,
    waterDeep: g(base.waterDeep),
    waterShallow: g(base.waterShallow),
    waterLight: base.waterLight * 0.8,
    cloudColor: g(base.cloudColor),
    cloudShade: g(base.cloudShade),
    cloudShadeIntensity: Math.min(1, base.cloudShadeIntensity * t.shade),
    stars: base.stars * t.stars,
    cloudScale: t.cloud,
    fogScale: t.fogScale,
  }
}

const lookCache = new Map<string, EnvironmentLook>()

/** The look for a time of day and weather. Pure: the same input always returns the same object. */
export function environmentFor(t: TimeOfDay, weather: Weather = 'clear'): EnvironmentLook {
  const key = `${t}/${weather}`
  let look = lookCache.get(key)
  if (!look) {
    look = weatherLook(LOOKS[t], weather)
    lookCache.set(key, look)
  }
  return look
}

/**
 * A Color holding the hex digits as raw output values (no sRGB to linear
 * conversion). The sky and water shaders write final display values directly,
 * and scene fog is also mixed in display space, so the three agree exactly.
 */
export function displayColor(hex: number): Color {
  return new Color().setHex(hex, LinearSRGBColorSpace)
}
