import { DELHI_GROUND_M } from '../../config/cityAirport'

/**
 * Where the photographic model of the airport lies in the game's frame (x east, z south, origin at the airport's reference point): found by laying the
 * runways of OpenStreetMap over the model (it is 0.0254 m to the unit, north up). `dx`, `dz` move the model there; `lift` raises it so that its runways
 * (about 2.7 m below its own zero) stand at the game's ground height.
 */
export const BCN_MODEL = { dx: -881, dz: 980, lift: 2.7 + 0.05 }
/** The part of the map the model covers (m, the game's frame), a little inside its edge: the tiles' ground, buildings and trees leave it alone. */
export const BCN_BOX = { x0: -2900, x1: 2790, z0: -1930, z1: 1980 }
export const inBarcelonaModel = (x: number, z: number): boolean => x > BCN_BOX.x0 && x < BCN_BOX.x1 && z > BCN_BOX.z0 && z < BCN_BOX.z1
export const BCN_GROUND = DELHI_GROUND_M

/** The terminals of El Prat that are the author's models (centre, direction of the long side in degrees from east towards south, length, width; m). */
export const BCN_TERMINALS = [
  { file: 'hk_international_airport_b095701903201063a1.glb', x: -727, z: 818, angle: 155, length: 800, width: 230 },
  { file: 'airport_station_b105461930801063a0.glb', x: -477, z: -575, angle: 156, length: 484, width: 176 },
  { file: 'airport_nice_station_b113491963101063a0.glb', x: -837, z: -415, angle: 156, length: 307, width: 181 },
  { file: 'airport_nice_station_b113491963101063a0.glb', x: -112, z: -738, angle: 148, length: 315, width: 168 },
  { file: 'airport_nice_station_b113491963101063a0.glb', x: -130, z: 735, angle: 155, length: 300, width: 100 },
] as const
/** Is the point inside one of those terminals' footprints (grown by a margin)? */
export function inBarcelonaTerminal(x: number, z: number, margin = 6): boolean {
  for (const t of BCN_TERMINALS) {
    const a = (t.angle * Math.PI) / 180
    const dx = x - t.x, dz = z - t.z
    const u = dx * Math.cos(a) + dz * Math.sin(a), v = -dx * Math.sin(a) + dz * Math.cos(a)
    if (Math.abs(u) < t.length / 2 + margin && Math.abs(v) < t.width / 2 + margin) return true
  }
  return false
}

/** Buildings the author's models stand in for on aprons the map leaves empty (cargo and service buildings, a second small terminal). Same fields as the terminals. */
export const BCN_BUILDINGS = [
  { file: 'aiport_nice_building_b116771824401063a0.glb', x: 1611, z: -1654, angle: 66, length: 190, width: 104 },
  { file: 'aiport_nice_building_b116771824401063a0.glb', x: 1335, z: -1334, angle: 66, length: 170, width: 94 },
  { file: 'aiport_nice_building_b116771824401063a0.glb', x: -299, z: 1039, angle: 66, length: 190, width: 104 },
  { file: 'aiport_nice_building_b116771824401063a0.glb', x: 722, z: -1392, angle: 66, length: 180, width: 100 },
  { file: 'aiport_nice_building_b116451833501063a0.glb', x: -190, z: 988, angle: 156, length: 90, width: 50 },
  { file: 'aiport_nice_building_b116451833501063a0.glb', x: -89, z: 322, angle: 66, length: 88, width: 50 },
  { file: 'aiport_nice_building_b116451833501063a0.glb', x: 330, z: -1220, angle: 66, length: 90, width: 50 },
] as const
