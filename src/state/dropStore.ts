import { create } from 'zustand'

/** The drop key / Drop button of career missions (water on a wildfire, supplies on an airdrop): the session answers each request. */
interface DropState {
  requests: number
  requestDrop(): void
}

export const useDropStore = create<DropState>()((set) => ({
  requests: 0,
  requestDrop: () => set((s) => ({ requests: s.requests + 1 })),
}))

export interface DroppedLoad {
  kind: 'water' | 'supplies'
  x: number
  y: number
  z: number
  vx: number
  vz: number
}

/** Loads released this flight and not yet drawn (read by the 3D effect each frame, so kept out of the store). */
let pending: DroppedLoad[] = []
export const pushDroppedLoad = (l: DroppedLoad): void => {
  pending.push(l)
}
export const takeDroppedLoads = (): DroppedLoad[] => {
  const p = pending
  pending = []
  return p
}
