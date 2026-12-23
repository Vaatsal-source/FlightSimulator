import type { Vec3 } from '../simulation/types'

export type GameMode =
  | 'freeFlight'
  | 'gate'
  | 'arrival'
  | 'takeoff'
  | 'landing'
  | 'rings'
  | 'job'
  | 'lessonTakeoff'
  | 'lessonLanding'
  | 'lessonCircuit'

/** Flight School lessons (guided, assists on). */
export const LESSON_MODES: readonly GameMode[] = ['lessonTakeoff', 'lessonLanding', 'lessonCircuit']

/** A live gauge for the current lesson step: the value, and the band to keep it in. */
export interface LessonCue {
  /** e.g. "Airspeed", "Pitch", "Height above ground". */
  label: string
  /** How to format value and target (SI; 'degrees' and 'percent' are plain). */
  kind: 'speed' | 'altitude' | 'degrees' | 'percent'
  value: number
  /** Target band [min, max]; the step wants the value inside it. */
  target: [number, number]
  /** Scale shown on the gauge [min, max]. */
  range: [number, number]
}

export interface LessonStepView {
  title: string
  done: boolean
}

/** What the coach panel shows (published with telemetry while a lesson runs). */
export interface LessonView {
  /** e.g. "A350-900 take-off". */
  title: string
  steps: LessonStepView[]
  /** Index of the current step; steps.length when the lesson is complete. */
  current: number
  /** Full instruction for the current step. */
  instruction: string
  /** Keys to press right now, e.g. ["R"] or ["S", "gently"]. */
  keys: string[]
  cue: LessonCue | null
  /** Corrective hint when the pilot is drifting off-target, else null. */
  warning: string | null
  /** Increments each time a step completes (for a tick animation / sound). */
  stepCounter: number
}

/** Chase, cockpit and free; and the two that ride on the aircraft's body: the engine view (beside an engine) and the wing view (out of the cabin windows along the wing). */
export type CameraMode = 'chase' | 'cockpit' | 'free' | 'engine' | 'wing'

export const CAMERA_MODES: readonly CameraMode[] = ['chase', 'cockpit', 'free', 'engine', 'wing']

/** One ring of the ring course. The aircraft must fly through it along headingDeg. */
export interface RingDef {
  id: number
  /** Ring centre, world frame. */
  position: Vec3
  /** Direction of travel through the ring (0 = north, clockwise). The ring plane is perpendicular to it. */
  headingDeg: number
  radius: number
}

/**
 * Live ring state for the renderer. The session mutates nextIndex in place;
 * nextIndex === rings.length means the course is complete.
 */
export interface RingCourseView {
  readonly rings: readonly RingDef[]
  nextIndex: number
}

export type ChallengeStatus = 'active' | 'success' | 'failure'

/** Objective state shown on the HUD (published with telemetry). */
export interface ChallengeProgress {
  mode: GameMode
  /** Current instruction, e.g. "Climb to 500 ft above ground". */
  objective: string
  /** Secondary line, e.g. "Ring 3 of 9", or null. */
  detail: string | null
  /** Progress bar 0..1, or null for no bar. */
  fraction: number | null
  /** Seconds since the challenge started. */
  elapsed: number
  /** Seconds allowed, or null for unlimited. */
  timeLimit: number | null
  status: ChallengeStatus
  /** Where the current step is, for the in-world beacon (missions). */
  target?: { x: number; z: number; radius: number } | null
  /** A recon mission's radar picture: how close the pilot is to being detected (0..1), the radar sites, and the height to stay under (m AGL). */
  radar?: { level: number; ceiling: number; sites: { x: number; z: number; range: number }[] } | null
  /** A drop stage: what is carried, and whether the aircraft is over the zone and low enough to release it (key J / the Drop button). */
  drop?: { kind: 'water' | 'supplies'; ready: boolean } | null
  /** Aerial refuelling: the AI receiver to draw (position in metres, heading and bank in radians) and whether the pilot is close enough. */
  escort?: { x: number; y: number; z: number; heading: number; bank: number; model: string; name: string; near: boolean } | null
}

/** How the UI should format a stat value (raw values are SI). */
export type StatKind =
  | 'speed'
  | 'altitude'
  | 'distance'
  | 'verticalSpeed'
  | 'time'
  | 'g'
  | 'degrees'
  | 'count'
  | 'score'

export interface ResultStat {
  label: string
  /** SI value (m, m/s, s, deg for 'degrees'). */
  value: number
  kind: StatKind
}

export interface FlightResult {
  mode: GameMode
  outcome: 'success' | 'failure'
  /** e.g. "Smooth landing!" or "Crashed". */
  headline: string
  /** Failure or grading reason, e.g. "Wingtip strike". */
  reason: string | null
  /** 0..1000; 0 on failure. */
  score: number
  timeSec: number
  stats: ResultStat[]
}
