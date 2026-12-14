import type { Weather } from '../world/types'
import type { WindState } from '../game/wind'
import { noiseAt } from './noiseField'
import { updraftAt } from './lift'
import type { AircraftState, TerrainSampler } from './types'

// Centre and half-depth in metres. Higher air moves faster across the ground.
export const CLOUD_BANDS = [
  { height: 3720, depth: 720, drift: 1, scale: 3200, stretch: 1, offset: 0, opacity: 1 },
  { height: 6540, depth: 540, drift: 1.32, scale: 2300, stretch: 1.6, offset: 31, opacity: 0.72 },
  { height: 10840, depth: 840, drift: 1.65, scale: 1900, stretch: 3.5, offset: 73, opacity: 0.38 },
]

const threshold: Record<Weather, number> = { clear: 0.59, partlyCloudy: 0.42, haze: 0.55, fog: 0.52, overcast: 0.18, rain: 0.14, thunderstorm: 0.12 }

/** The cloud-cover threshold a weather settles to (lower: more cloud). */
export const cloudCutFor = (w: Weather): number => threshold[w]

export function smooth(lo: number, hi: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

export function coverAt(x: number, z: number, band: typeof CLOUD_BANDS[number], cut: number): number {
  const u = x / (band.scale * band.stretch) + band.offset
  const v = z / band.scale + band.offset
  const n = 0.62 * noiseAt(u, v) + 0.28 * noiseAt(u * 3.1 + 11, v * 3.1 + 11) + 0.1 * noiseAt(u * 9, v * 9)
  return smooth(cut - 0.12, cut + 0.14, n)
}

/** One field per flight. Integrate drift so changes of wind never teleport the sky. */
export class AirMass {
  weather: Weather = 'clear'
  time = 0
  dx = 0
  dz = 0
  windX = 0
  windZ = 0
  density = 0
  gust = 0
  rain = 0
  vertical = 0
  cut = threshold.clear
  front = 0

  reset(): void {
    const weather = this.weather
    Object.assign(this, new AirMass())
    this.weather = weather
    this.cut = threshold[weather]
  }

  update(s: AircraftState, base: WindState, terrain: TerrainSampler, sun: number, glider: boolean, dt: number): void {
    this.time = s.simTime
    this.dx += base.x * dt
    this.dz += base.z * dt
    const { x, y, z } = s.position
    const agl = s.heightAboveGround
    const storm = this.weather === 'thunderstorm'
    this.cut += (threshold[this.weather] - this.cut) * (1 - Math.exp(-dt / 6))
    const east = x - this.dx
    const south = z - this.dz
    this.front = noiseAt(east / 11500 + 49, south / 11500 + 17)
    this.density = 0
    for (const band of CLOUD_BANDS) {
      const altitude = Math.abs(y - band.height) / band.depth
      if (altitude >= 1) continue
      const cover = coverAt(x - this.dx * band.drift, z - this.dz * band.drift, band, this.cut)
      this.density = band.opacity * cover * (1 - smooth(0.25, 1, altitude))
    }
    if (this.weather === 'fog') this.density = Math.max(this.density, 0.32 * (1 - smooth(30, 450, agl)))
    const low = CLOUD_BANDS[0]
    // A thunderstorm rains in sheets that come and go; a plain rain is steadier and lighter.
    const wet = (this.weather === 'rain' ? 0.5 + 0.22 * this.front : 0.28 + 0.72 * this.front) * (1 - smooth(low.height, low.height + low.depth, y))
    this.rain = storm || this.weather === 'rain' ? wet : 0

    // Shear and gusts fade out near the runway. The same eddy moves the aircraft and modulates the sound.
    const airborne = smooth(35, 240, agl)
    const shear = 1 + 0.65 * smooth(0, 10000, agl)
    const strength = Math.min(1, base.speed / 12)
    const eddy = 2 * noiseAt(east / 155 + this.time * 0.32, south / 155) - 1
    const ripple = Math.sin(east / 43 + south / 65 + this.time * 3.4)
    const intensity = airborne * (storm ? 1 : strength * 0.42) * (0.25 + this.front + this.density)
    this.gust = intensity * (0.68 * eddy + 0.32 * ripple)
    this.windX = base.x * shear + 1.4 * this.gust
    this.windZ = base.z * shear + intensity * ripple
    const lift = glider || (airborne > 0 && (strength > 0 || storm))
      ? updraftAt(x, z, agl, terrain, this.windX, this.windZ, sun)
      : 0
    // Retain full soaring lift for gliders. Rough air over ridges adds shorter pulses.
    const ridge = Math.min(1, lift / 4) * (1 - smooth(180, 450, agl))
    this.vertical = lift * (glider ? 1 : 0.32 * airborne) + this.gust * (1.25 + ridge)
  }
}
