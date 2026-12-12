import { create } from 'zustand'
import type { CatapultLane } from '../config/carrier'

interface CarrierState {
  /** The last carrier landing result, for the on-screen banner: a wire caught (a trap) or a bolter (missed the wires). */
  event: { kind: 'trap' | 'bolter'; id: number } | null
  /** After a landing: the deck crew wait to hear which catapult to spot the aircraft on. */
  askSpot: boolean
  /** The runway ends of the ship being asked about (designators, the ship's own heading first). */
  spotEnds: string[]
  /** The answer (set by the popup, taken by the flight session): a catapult, or 'stay' to be left where it stopped. */
  spotPick: { end: string; lane: CatapultLane } | 'stay' | null
}

export const useCarrierStore = create<CarrierState>()(() => ({ event: null, askSpot: false, spotEnds: [], spotPick: null }))

let seq = 0
export const announceCarrier = (kind: 'trap' | 'bolter'): void => useCarrierStore.setState({ event: { kind, id: ++seq } })
/** Answer the deck crew: a catapult (`lane`) at one end of the deck (the runway designator `end`), or 'stay'. */
export const chooseSpot = (pick: { end: string; lane: CatapultLane } | 'stay'): void => useCarrierStore.setState({ spotPick: pick })
