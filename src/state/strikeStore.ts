import { create } from 'zustand'
import type { StrikeView } from '../game/strike'

/** The strike-run mission's range, for the HUD and the 3D world: the session writes it, key U asks for a release. */
interface StrikeState {
  /** The range target and what is left, or null outside a strike run. */
  range: { target: { x: number; z: number }; munitions: number; destroyed: boolean } | null
  releaseRequests: number
  requestRelease(): void
}

export const useStrikeStore = create<StrikeState>()((set) => ({
  range: null,
  releaseRequests: 0,
  requestRelease: () => set((s) => ({ releaseRequests: s.releaseRequests + 1 })),
}))

/** The shots in the air this frame (read by the 3D effects each frame, so kept out of the store). */
let shots: StrikeView['shots'] = []
export const strikeShots = (): StrikeView['shots'] => shots
export const setStrikeShots = (s: StrikeView['shots']): void => {
  shots = s
}
