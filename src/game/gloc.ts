/**
 * What g-load does to a fighter pilot. Positive g drains the head of blood: grey-out, tunnel vision and then G-LOC, which is 10–15 s of
 * total blackout with no control, then 10–15 s of coming round (vision flickering back, the controls dead at first and then sluggish).
 * Negative g fills the head: a red-out, which clears quickly if unloaded in time, with the controls still working. Held until the view is
 * completely red, the pilot goes out too: black all at once, then about 20 s of coming round as above.
 */

/** Above this many g the pilot (in a g-suit) starts to lose blood from the head. */
const GREY_ONSET_G = 4.5
/** Extra g times seconds it takes to pass out: at 9 g about 7 s, at 7 g about 12 s. */
const GLOC_G_SECONDS = 30
/** Recovery per second once the g is off. */
const GREY_RECOVERY = 0.35
/** Below this many g the blood goes to the head. */
const RED_ONSET_G = -0.5
const RED_PER_G_SECOND = 0.12
const RED_RECOVERY = 0.6
/** Completely red for this long, then out. */
const RED_HOLD_SECONDS = 1.5
/** After a red-out: black this long, and as long again coming round. */
const RED_OUT_SECONDS = 10
/** Coming round: the controls do nothing for this long, then come back gradually. */
const DEAD_SECONDS = 5

export interface GState {
  phase: 'awake' | 'out' | 'recovering'
  /** 0 is fine, 1 passes out. */
  strain: number
  /** How red the view is, 0..1. */
  red: number
  /** Seconds the view has been completely red. */
  redHeld: number
  /** It was negative g that put the pilot out. */
  redOut: boolean
  /** Seconds into the phase, and how long it lasts. */
  time: number
  duration: number
}

export const newGState = (): GState => ({ phase: 'awake', strain: 0, red: 0, redHeld: 0, redOut: false, time: 0, duration: 0 })

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const spell = (rng: () => number) => 10 + 5 * rng()

export function stepG(s: GState, gForce: number, dt: number, rng: () => number = Math.random): void {
  const redRate = gForce < RED_ONSET_G ? (RED_ONSET_G - gForce) * RED_PER_G_SECOND : -RED_RECOVERY
  s.red = s.phase === 'out' ? 0 : clamp01(s.red + redRate * dt)
  if (s.phase === 'awake') {
    s.redHeld = s.red >= 1 ? s.redHeld + dt : 0
    if (s.redHeld >= RED_HOLD_SECONDS) {
      Object.assign(s, { phase: 'out', time: 0, duration: RED_OUT_SECONDS, red: 0, redHeld: 0, redOut: true })
      return
    }
    const rate = gForce > GREY_ONSET_G ? (gForce - GREY_ONSET_G) / GLOC_G_SECONDS : -GREY_RECOVERY
    s.strain = clamp01(s.strain + rate * dt)
    if (s.strain >= 1) Object.assign(s, { phase: 'out', time: 0, duration: spell(rng), redOut: false })
    return
  }
  s.time += dt
  if (s.time < s.duration) return
  if (s.phase === 'out') Object.assign(s, { phase: 'recovering', time: 0, duration: s.redOut ? RED_OUT_SECONDS : spell(rng) })
  else Object.assign(s, { phase: 'awake', time: 0, duration: 0, strain: 0 })
}

/** How much of the pilot's input reaches the controls (0..1). */
export function controlAuthority(s: GState): number {
  if (s.phase === 'out') return 0
  return s.phase === 'recovering' ? smooth(DEAD_SECONDS, s.duration, s.time) : 1
}

export interface GEffects {
  grey: number
  tunnel: number
  black: number
  red: number
  /** Pixels. */
  blur: number
  muffle: number
}

export function gEffects(s: GState, out: GEffects): void {
  out.red = s.red
  if (s.phase === 'awake') {
    out.grey = smooth(0.1, 0.7, s.strain)
    out.tunnel = smooth(0.25, 1, s.strain)
    out.black = smooth(0.8, 1, s.strain) * 0.85
    out.blur = 0
    out.muffle = Math.max(smooth(0.7, 1, s.strain), smooth(0.7, 1, s.red)) * 0.6
  } else if (s.phase === 'out') {
    out.grey = out.tunnel = out.black = out.muffle = 1
    out.blur = 0
  } else {
    const u = s.time / s.duration
    // Vision flickers back from black, through a blurry grey, to colour.
    out.black = clamp01((1 - smooth(0, 0.45, u)) * (0.85 + 0.25 * Math.sin(s.time * 9) * Math.sin(s.time * 3.7)))
    out.tunnel = 1 - smooth(0.2, 0.8, u)
    out.grey = 1 - smooth(0.45, 1, u)
    out.blur = 7 * (1 - smooth(0.3, 0.95, u))
    out.muffle = 1 - smooth(0, 0.6, u)
  }
}
