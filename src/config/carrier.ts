/**
 * The aircraft carriers: three king-sized ships (2.5 x the real Gerald R. Ford class, about 830 m long) anchored in the open sea, one
 * off the east coast and two further out. Pure constants, shared by the airport list, physics (the deck is solid ground) and the model
 * placement.
 *
 * The model (public/models/carrier/carrier.glb, baked by scripts/prepare-carrier.mjs) has its origin on the waterline in the middle of
 * the ship, +Z towards the bow, +X to port. The landing deck is a rectangle on the flight deck, clear of the island.
 */

import { DECK_MASK } from './carrierDeckMask'
import { WORLD_ID } from './worldId'

/** Id of the first carrier (the one off the east coast). */
export const CARRIER_ID = 'carrier'

/** The ship is this many times the real one; every measurement below was taken from the model at 1.8 and is scaled from there. */
export const CARRIER_SCALE = 2.5
const K = CARRIER_SCALE / 1.8
/** The hull and deck are drawn this much wider than the model (a broad, stable platform to land on); the deck rectangle follows. */
export const CARRIER_WIDEN = 1.4

/** Every ship is the same model, so the deck is the same on each. */
export const CARRIER_DECK = {
  /** Height of the flight deck above the sea (m). */
  height: 32.68 * K,
  length: 435 * K,
  width: 46 * K * CARRIER_WIDEN,
  /** The deck's centre, in the ship's frame: this far toward the bow (m) and to port (m, negative = starboard). */
  shipZ: -27.5 * K,
  shipX: -23 * K * CARRIER_WIDEN,
} as const

/** The arresting wires: where along the landing deck they lie (m from the stern end), the slowest touchdown they catch, and how hard they pull (m/s^2). */
export const ARRESTING_GEAR = { from: 30 * K, to: 260 * K, minSpeed: 30, decel: 22 } as const

/**
 * The catapult: the aircraft is held `start` metres from the stern end of the deck and shot along `length` metres of track. The track
 * is at the bow end, as on a real carrier's waist and bow catapults, so the shot ends just short of the edge and the aircraft is off
 * the deck as it leaves the shuttle, not with hundreds of metres of runway still ahead of it.
 */
const CATAPULT_LENGTH = 135
export const CATAPULT = { start: CARRIER_DECK.length - CATAPULT_LENGTH - 38, length: CATAPULT_LENGTH } as const

/** The three catapult tracks on the landing lane: how far each lies to port (+) or starboard (-) of the centreline (m). */
export const CATAPULT_LANES = { port: 18, centre: 0, starboard: -18 } as const
export type CatapultLane = keyof typeof CATAPULT_LANES

export interface CarrierShip {
  id: string
  code: string
  name: string
  /** Heading of the bow, and of take-off and landing (deg, 0 = north, 90 = east). */
  headingDeg: number
  /** Where the middle of the landing deck is (world x/z, m). */
  deckCenter: { x: number; z: number }
  /** World position of the ship's origin (on the waterline, amidships), and the y rotation that puts its bow on the heading. */
  origin: { x: number; z: number; rotationY: number }
  /** Unit vectors along the ship (bow) and to its port side, in the world's x/z. */
  fwd: { x: number; z: number }
  left: { x: number; z: number }
}

function makeShip(id: string, code: string, name: string, headingDeg: number, deckCenter: { x: number; z: number }): CarrierShip {
  const rad = (headingDeg * Math.PI) / 180
  const fwd = { x: Math.sin(rad), z: -Math.cos(rad) }
  const left = { x: -Math.cos(rad), z: -Math.sin(rad) }
  return {
    id,
    code,
    name,
    headingDeg,
    deckCenter,
    fwd,
    left,
    origin: {
      x: deckCenter.x - fwd.x * CARRIER_DECK.shipZ - left.x * CARRIER_DECK.shipX,
      z: deckCenter.z - fwd.z * CARRIER_DECK.shipZ - left.z * CARRIER_DECK.shipX,
      rotationY: Math.PI - rad,
    },
  }
}

/** The naval arena: a carrier group in open water round the origin, each ship with its escorts. */
export const NAVAL_SHIPS: readonly CarrierShip[] = [
      makeShip('arena-carrier', 'FNAC', 'Resolute (carrier)', 0, { x: 0, z: 0 }),
      makeShip('arena-carrier-2', 'FNAD', 'Valiant (carrier)', 35, { x: 7500, z: -6500 }),
      makeShip('arena-carrier-3', 'FNAE', 'Steadfast (carrier)', 330, { x: -7000, z: -8500 }),
]

/** The fleet: all in deep open water, well clear of the island, its islets and each other. */
export const CARRIER_SHIPS: readonly CarrierShip[] = (() => {
  switch (WORLD_ID) {
    case 'war':
      // The Warzone fleet: two ships in the open sea off the island's south and north-west coasts.
      return [makeShip(CARRIER_ID, 'FWAC', 'Warhammer (carrier)', 90, { x: 2000, z: 33000 }), makeShip('carrier-2', 'FWAD', 'Sentinel (carrier)', 45, { x: -33000, z: -25000 })]
    case 'naval':
      return NAVAL_SHIPS
    case 'domsea':
      // The Domination sea map: one carrier for each team, bows toward the middle, the islands between them.
      return [makeShip('domsea-red', 'FSRC', 'Red Carrier', 90, { x: -16500, z: 0 }), makeShip('domsea-blue', 'FSBC', 'Blue Carrier', 270, { x: 16500, z: 0 })]
    case 'desert':
    case 'snow':
    case 'red':
    case 'battlefield':
    case 'country':
    case 'domination':
    case 'domcity':
    case 'delhi':
    case 'barcelona':
      // The land arenas have no ships: one carrier far out of the way keeps the code that expects a first ship happy.
      return [makeShip('arena-carrier', 'FUAC', 'Reserve (carrier)', 0, { x: 140000, z: 140000 })]
    default:
      // Out in the open sea beyond the main island's coast, spread round the larger map.
      return [
        makeShip(CARRIER_ID, 'FSAC', 'Colossus (carrier)', 120, { x: 122500, z: -21250 }),
        makeShip('carrier-2', 'FSAD', 'Leviathan (carrier)', 300, { x: -75000, z: 122500 }),
        makeShip('carrier-3', 'FSAE', 'Titan (carrier)', 75, { x: -137500, z: -21250 }),
        makeShip('carrier-4', 'FSAF', 'Goliath (carrier)', 75, { x: 57500, z: -137500 }),
        makeShip('carrier-5', 'FSAG', 'Behemoth (carrier)', 200, { x: 135000, z: 105000 }),
        makeShip('carrier-6', 'FSAH', 'Juggernaut (carrier)', 250, { x: -45000, z: -140000 }),
      ]
  }
})()

export const isCarrierId = (id: string): boolean => CARRIER_SHIPS.some((c) => c.id === id)

/** The first ship's numbers, as before. */
export const CARRIER_HEADING_DEG = CARRIER_SHIPS[0].headingDeg
export const CARRIER_DECK_CENTER = CARRIER_SHIPS[0].deckCenter
export const CARRIER_SHIP = CARRIER_SHIPS[0].origin

/** Whether a point (m, in the ship's frame: `port` to the left of the centreline, `bow` toward the bow) is over its flight deck. */
function overFlightDeck(port: number, bow: number): boolean {
  const { cell, x0, z0, spans } = DECK_MASK
  const row = Math.floor((bow - z0) / cell)
  if (row < 0 || row >= spans.length || spans[row] === '') return false
  const col = Math.floor(port / CARRIER_WIDEN / cell - x0 / cell)
  const [first, last] = spans[row].split('-').map(Number)
  return col >= first && col <= last
}

/**
 * The ship whose flight deck covers this point, with `margin` metres of slack on the landing lane, or null. Any part of the flight
 * deck is solid: the landing lane (a rotated rectangle) and everything else that is level with it, from the stern to the bow.
 */
export function carrierAt(x: number, z: number, margin = 0): CarrierShip | null {
  for (const c of CARRIER_SHIPS) {
    const dx = x - c.deckCenter.x
    const dz = z - c.deckCenter.z
    if (dx > 800 || dx < -800 || dz > 800 || dz < -800) continue
    const along = dx * c.fwd.x + dz * c.fwd.z
    const across = dx * -c.fwd.z + dz * c.fwd.x
    if (Math.abs(along) <= CARRIER_DECK.length / 2 + margin && Math.abs(across) <= CARRIER_DECK.width / 2 + margin) return c
    // The rest of the deck, from the point's place in the ship's own frame.
    const ox = x - c.origin.x
    const oz = z - c.origin.z
    if (overFlightDeck(ox * c.left.x + oz * c.left.z, ox * c.fwd.x + oz * c.fwd.z)) return c
  }
  return null
}

/** True over the landing deck of any ship. */
export function onCarrierDeck(x: number, z: number, margin = 0): boolean {
  return carrierAt(x, z, margin) !== null
}

export type EscortKind = 'destroyer' | 'frigate054' | 'petya' | 'warship'

export interface Escort {
  kind: EscortKind
  x: number
  z: number
  headingDeg: number
}

/** Where each ship sits relative to the carrier: metres toward the bow (f) and to port (l), and how far its heading differs (deg). */
const ESCORT_SLOTS: readonly { kind: EscortKind; f: number; l: number; turn: number }[] = [
  { kind: 'destroyer', f: 900, l: -1500, turn: 4 },
  { kind: 'frigate054', f: -800, l: 1700, turn: -3 },
  { kind: 'petya', f: 1700, l: 1300, turn: 6 },
  { kind: 'warship', f: -1900, l: -1700, turn: -5 },
]

/** The destroyers and frigates that sail with a carrier (drawn only; they are not solid). */
export function escortsFor(c: CarrierShip): Escort[] {
  return ESCORT_SLOTS.map((e) => ({
    kind: e.kind,
    x: c.deckCenter.x + c.fwd.x * e.f + c.left.x * e.l,
    z: c.deckCenter.z + c.fwd.z * e.f + c.left.z * e.l,
    headingDeg: c.headingDeg + e.turn,
  }))
}
