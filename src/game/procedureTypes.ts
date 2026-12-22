import type { HotspotId, Effect, PressResult, ProcedureInputs } from './departureProcedure'

/** What the guided departure and the guided arrival have in common, for the panel, the cockpit's controls and the store. */
export interface Procedure {
  readonly kind: 'departure' | 'arrival'
  /** The current step (0-based), or `total` when finished. */
  readonly step: number
  readonly total: number
  readonly done: boolean
  readonly current: { n: number; title: string; text: string; phase: number } | null
  phaseName(phase: number): string
  /** 0..1 progress of a wait that has one (the alignment, the APU start), or null. */
  readonly progress: number | null
  /** The controls that should glow now. */
  glowing(): HotspotId[]
  /** A control's own lamp: on, off, or null when it has none. */
  lit(id: HotspotId): boolean | null
  press(id: HotspotId, inputs?: ProcedureInputs): PressResult
  update(inputs: ProcedureInputs): Effect[]
}
