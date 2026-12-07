import { create } from 'zustand'

/**
 * Whether the terrain around the camera has finished streaming in. The terrain is built in workers, so for the first seconds of a flight
 * (and after a jump to another place) the ground is missing; the flight waits, with a "Loading terrain" note, until it is there.
 * True by default so nothing that does not draw terrain (menus, tests) ever waits.
 */
export const useTerrainLoad = create<{ ready: boolean; setReady: (ready: boolean) => void }>((set) => ({
  ready: true,
  setReady: (ready) => set((s) => (s.ready === ready ? s : { ready })),
}))
