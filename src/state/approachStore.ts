import { create } from 'zustand'

/** Whether the pilot has asked the tower for the approach on this flight (the landing clearance is only given after it). */
interface ApproachState {
  requested: boolean
  request: () => void
  reset: () => void
}

export const useApproach = create<ApproachState>((set) => ({
  requested: false,
  request: () => set({ requested: true }),
  reset: () => set({ requested: false }),
}))
