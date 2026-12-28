import { create } from 'zustand'
import type { AircraftId } from '../config/aircraftCatalog'
import type { LongHaulPlan } from '../game/longHaul'

/** What the flight session needs to hand a long-haul flight over to the destination's map, kept in the browser across the reload. */
export interface LongHaulArrival {
  plan: LongHaulPlan
  aircraftId: AircraftId
  fuelKg: number
  pax: number
  /** Hours the flight's clock had moved on by the handover. */
  elapsedH?: number
  /** Metres flown on the leg so far (for the career's distance). */
  flownM: number
}

const KEY = 'skybound.longhaul'

export function saveArrival(a: LongHaulArrival): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(a))
  } catch {
    // storage blocked: the flight just starts fresh at the destination
  }
}
export function takeArrival(): LongHaulArrival | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    sessionStorage.removeItem(KEY)
    return JSON.parse(raw) as LongHaulArrival
  } catch {
    return null
  }
}

interface LongHaulState {
  /** The long-haul flight chosen for the next take-off (or the one flown now). */
  plan: LongHaulPlan | null
  /** The speed the player asked for (1, 2, 4, 8 or 16 times). */
  rate: number
  /** A skip the player asked for: to the descent or to the destination's approach. */
  skip: 'descent' | 'approach' | null
  /** Set on the destination's page: the flight that arrived (its fuel and passengers), until it has landed. */
  arrival: LongHaulArrival | null
  /** Metres of the leg flown so far (set by the flight session). */
  flownM: number
  setFlown(m: number): void
  choose(plan: LongHaulPlan | null): void
  setRate(rate: number): void
  requestSkip(to: 'descent' | 'approach'): void
  clearSkip(): void
  setArrival(a: LongHaulArrival | null): void
}

export const useLongHaul = create<LongHaulState>()((set) => ({
  plan: null,
  rate: 1,
  skip: null,
  arrival: null,
  flownM: 0,
  setFlown: (flownM) => set({ flownM }),
  choose: (plan) => set({ flownM: 0, plan, rate: 1, skip: null }),
  setRate: (rate) => set({ rate }),
  requestSkip: (to) => set({ skip: to }),
  clearSkip: () => set({ skip: null }),
  setArrival: (arrival) => set({ arrival }),
}))
