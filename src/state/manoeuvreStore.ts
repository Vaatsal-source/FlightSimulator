import { create } from 'zustand'
import { MANOEUVRES, type ManoeuvreId, type ManoeuvreView } from '../autopilot/manoeuvres'

interface ManoeuvreState {
  selected: ManoeuvreId
  /** Bumped by each press of the fly key; the session starts or cancels on a change. */
  requests: number
  view: ManoeuvreView | null
  message: string | null
  select(id: ManoeuvreId): void
  /** Step the selection by +1 / -1 through the list. */
  step(delta: number): void
  request(): void
}

export const useManoeuvreStore = create<ManoeuvreState>()((set) => ({
  selected: 'aileronRoll',
  requests: 0,
  view: null,
  message: null,
  select: (selected) => set({ selected }),
  step: (delta) =>
    set((s) => {
      const i = MANOEUVRES.findIndex((m) => m.id === s.selected)
      return { selected: MANOEUVRES[(i + delta + MANOEUVRES.length) % MANOEUVRES.length].id }
    }),
  request: () => set((s) => ({ requests: s.requests + 1 })),
}))

export const resetManoeuvres = (): void => useManoeuvreStore.setState({ view: null, message: null })
