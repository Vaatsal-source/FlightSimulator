/**
 * The taxi route of the current gate departure, for the world to draw. Set by
 * the flight session when a gate flight starts (null in every other mode).
 */

import { create } from 'zustand'
import type { ServiceCommand } from '../game/gateServices'
import type { TaxiRoute } from '../game/groundOps'

/** What the turnaround panel and the cockpit switches ask for: a service, or the pushback and the engine start. */
export type GroundCommand = ServiceCommand | { type: 'pushback' } | { type: 'engine' } | { type: 'forfeit' } | { type: 'brake' }

interface GroundState {
  route: TaxiRoute | null
  /** The guided departure is on: the tug waits at the nose wheel until the pilot releases the parking brake. */
  guided: boolean
  setGuided(on: boolean): void
  setRoute(route: TaxiRoute | null): void
  /** Commands from the turnaround panel, waiting for the flight session to act on them. */
  queue: GroundCommand[]
  send(command: GroundCommand): void
  /** Take every waiting command (the session calls this each step). */
  drain(): GroundCommand[]
}

export const useGroundStore = create<GroundState>()((set, get) => ({
  route: null,
  guided: false,
  setGuided: (guided) => set({ guided }),
  setRoute: (route) => set({ route, queue: [] }),
  queue: [],
  send: (command) => set((s) => ({ queue: [...s.queue, command] })),
  drain: () => {
    const q = get().queue
    if (q.length > 0) set({ queue: [] })
    return q
  },
}))
