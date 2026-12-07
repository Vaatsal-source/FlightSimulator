/**
 * Rising air for the gliders: thermals over warm land and ridge lift on slopes facing the wind. Pure and deterministic.
 *
 * Thermals: the land is cut into 2.6 km cells; most cells hold one column of rising air at a fixed jittered spot, 350-650 m across,
 * 2.2-5.2 m/s in the core and sinking air in a ring round it. They need the sun (`sun` 0..1), start 60 m above the ground and fade
 * out towards the cloud base at 2,200-2,800 m.
 * Ridge lift: wind blowing up a slope lifts the air above it, strongest low over the slope and gone by 450 m.
 */

export interface LiftTerrain {
  heightAt(x: number, z: number): number
}

const CELL = 2600

function hash(i: number, j: number, k: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export interface Thermal {
  x: number
  z: number
  radius: number
  strength: number
}

/** The thermal belonging to a cell, or null if the cell has none. */
export function thermalOf(i: number, j: number): Thermal | null {
  if (hash(i, j, 1) < 0.2) return null
  return {
    x: (i + 0.15 + 0.7 * hash(i, j, 2)) * CELL,
    z: (j + 0.15 + 0.7 * hash(i, j, 3)) * CELL,
    radius: 350 + 300 * hash(i, j, 4),
    strength: 2.2 + 3 * hash(i, j, 5),
  }
}

/** How much sun there is to make thermals, 0..1: strongest at noon, weak in the morning and evening, none at night, less under cloud. */
export function liftSunFor(timeOfDay: string, weather: string): number {
  const byTime: Record<string, number> = { morning: 0.55, noon: 1, evening: 0.45, night: 0 }
  const byWeather: Record<string, number> = { clear: 1, overcast: 0.45, fog: 0.2, thunderstorm: 0.6 }
  return (byTime[timeOfDay] ?? 1) * (byWeather[weather] ?? 1)
}

/** Every thermal whose centre is in a box (metres), that stands over land: the lift stations a glider pilot looks for. */
export function thermalsIn(minX: number, minZ: number, maxX: number, maxZ: number, t: LiftTerrain): Thermal[] {
  const out: Thermal[] = []
  for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) {
    for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
      const th = thermalOf(i, j)
      if (th && th.x >= minX && th.x <= maxX && th.z >= minZ && th.z <= maxZ && t.heightAt(th.x, th.z) >= 4) out.push(th)
    }
  }
  return out
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Vertical air speed (m/s, + = rising) at a point, `agl` metres above the ground. */
export function updraftAt(x: number, z: number, agl: number, t: LiftTerrain, windX: number, windZ: number, sun: number): number {
  let w = 0
  const ci = Math.floor(x / CELL)
  const cj = Math.floor(z / CELL)
  if (sun > 0.02) {
    const vertical = smooth(40, 160, agl) * (1 - smooth(2200, 2800, agl))
    if (vertical > 0) {
      for (let i = ci - 1; i <= ci + 1; i++) {
        for (let j = cj - 1; j <= cj + 1; j++) {
          const th = thermalOf(i, j)
          if (!th) continue
          const d = Math.hypot(x - th.x, z - th.z)
          if (d > th.radius * 1.7) continue
          // Only over land: the sea does not make thermals.
          if (t.heightAt(th.x, th.z) < 4) continue
          const core = d < th.radius ? 1 - (d / th.radius) ** 2 : 0
          const ring = d >= th.radius ? -0.35 * Math.sin(((d - th.radius) / (th.radius * 0.7)) * Math.PI) : 0
          w += th.strength * sun * vertical * (core + ring)
        }
      }
    }
  }
  const speed = Math.hypot(windX, windZ)
  if (speed > 1 && agl < 450) {
    const d = 60
    const gx = (t.heightAt(x + d, z) - t.heightAt(x - d, z)) / (2 * d)
    const gz = (t.heightAt(x, z + d) - t.heightAt(x, z - d)) / (2 * d)
    // Wind blowing up the slope (towards higher ground) lifts the air.
    w += Math.max(0, windX * gx + windZ * gz) * 0.9 * (1 - smooth(120, 450, agl))
  }
  return Math.max(-6, Math.min(8, w))
}
