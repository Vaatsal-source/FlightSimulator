import type { BufferGeometry } from 'three'
import type { TerrainSampler } from '../../simulation/types'
import { MeshBuilder } from '../airport/meshBuilder'
import type { BuildingLibrary, PlacedBuilding } from './buildingLibrary'
import type { CityPlan, TownBuilding } from './sceneryPlan'

const ASPHALT: [number, number, number] = [0.2, 0.2, 0.21]
const PAVING: [number, number, number] = [0.42, 0.42, 0.4]

/** The lowest ground under a footprint (m), so a building on a slope is sunk into it rather than hovering. */
function lowestGround(t: TerrainSampler, x: number, z: number, hw: number, yaw: number): number {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  let low = t.heightAt(x, z)
  for (const [dx, dz] of [[hw, hw], [-hw, hw], [hw, -hw], [-hw, -hw]] as const) low = Math.min(low, t.heightAt(x + dx * c + dz * s, z - dx * s + dz * c))
  return low
}

/** A ground-hugging strip between two points: its four corners sit on the terrain (a little above it). */
function drape(b: MeshBuilder, t: TerrainSampler, x0: number, z0: number, x1: number, z1: number, width: number, lift: number, color: [number, number, number]): void {
  const dx = x1 - x0
  const dz = z1 - z0
  const l = Math.hypot(dx, dz) || 1
  const nx = (-dz / l) * (width / 2)
  const nz = (dx / l) * (width / 2)
  const corner = (x: number, z: number): [number, number, number] => [x, t.heightAt(x, z) + lift, z]
  // Wound so that it faces up (the other order would be culled as a back face).
  b.face([corner(x0 + nx, z0 + nz), corner(x1 + nx, z1 + nz), corner(x1 - nx, z1 - nz), corner(x0 - nx, z0 - nz)], color, [0, 1, 0])
}

/** The city as two geometries: the buildings, and the streets and paving under them. */
export function buildCity(plan: CityPlan, lib: BuildingLibrary, t: TerrainSampler, lotSize: number): { buildings: BufferGeometry; ground: BufferGeometry } {
  const items: PlacedBuilding[] = []
  const ground = new MeshBuilder()
  for (const s of plan.streets) drape(ground, t, s.x0, s.z0, s.x1, s.z1, s.width + 2, 0.9, ASPHALT)
  for (const lot of plan.lots) {
    const size = lib.size(lot.name)
    if (!size) continue
    // Keep the building inside its lot, whatever it was stretched to.
    const fit = Math.min(1, (lotSize * 0.92) / Math.max(size.w * lot.sxz, size.d * lot.sxz))
    const sxz = lot.sxz * fit
    // A paved plot under it, and the building on it.
    const pad = lotSize
    const hw = pad / 2
    const c = Math.cos(lot.yaw)
    const sn = Math.sin(lot.yaw)
    const corner = (dx: number, dz: number): [number, number, number] => {
      const x = lot.x + dx * c + dz * sn
      const z = lot.z - dx * sn + dz * c
      return [x, t.heightAt(x, z) + 0.7, z]
    }
    ground.face([corner(-hw, -hw), corner(-hw, hw), corner(hw, hw), corner(hw, -hw)], PAVING, [0, 1, 0])
    items.push({ name: lot.name, x: lot.x, y: lowestGround(t, lot.x, lot.z, (size.w * sxz) / 2, lot.yaw) - 0.4, z: lot.z, yaw: lot.yaw, sxz, sy: lot.sy })
  }
  return { buildings: lib.merge(items), ground: ground.build() }
}

/** A town's townhouses as one geometry. */
export function buildTownCentre(centre: readonly TownBuilding[], lib: BuildingLibrary, t: TerrainSampler): BufferGeometry {
  const items: PlacedBuilding[] = centre.map((b) => {
    const name = `townhouse-${String(b.variant).padStart(2, '0')}`
    const size = lib.size(name)
    return { name, x: b.x, y: lowestGround(t, b.x, b.z, (size?.w ?? 10) / 2, b.yaw) - 0.3, z: b.z, yaw: b.yaw }
  })
  return lib.merge(items)
}
