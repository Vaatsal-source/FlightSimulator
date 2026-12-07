/**
 * The sea's swell: the waves the water shader draws (direction, wavelength in m, height in m) and the same heights worked out on the CPU,
 * so a floatplane rides the crests and troughs it can see. The renderer keeps `waveState` current (its clock and the sea state).
 * Waves under 6 m long are only ripples to the eye and do not move a float.
 */

export const WAVES = [
  { dir: [1.0, 0.35], len: 90, amp: 0.6 },
  { dir: [-0.4, 1.0], len: 37, amp: 0.22 },
  { dir: [0.8, -0.7], len: 15, amp: 0.09 },
  { dir: [-0.9, -0.3], len: 6.3, amp: 0.05 },
  { dir: [0.2, 1.0], len: 2.6, amp: 0.02 },
] as const

/** The renderer's wave clock (s) and how much the sea state exaggerates the swell (1 = normal, 1.6 = storm). */
export const waveState = { time: 0, chop: 1 }

const PREP = WAVES.map((w) => {
  const l = Math.hypot(w.dir[0], w.dir[1])
  const k = (2 * Math.PI) / w.len
  return { dx: w.dir[0] / l, dz: w.dir[1] / l, k, speed: Math.sqrt(9.81 * k), amp: w.amp, len: w.len }
})

/** Height of the sea surface (m) at a point: the sum of the swells, the same as the shader's. */
export function seaHeight(x: number, z: number, t: number = waveState.time, chop: number = waveState.chop): number {
  let h = 0
  for (let i = 0; i < PREP.length; i++) {
    const w = PREP[i]
    if (w.len < 6) continue
    h += w.amp * Math.sin((w.dx * x + w.dz * z) * w.k + t * w.speed)
  }
  return h * chop
}

/** How far the floats' footprint smooths the water (m, the standard deviation of a Gaussian): waves shorter than the floats' length pass under them. */
const FLOAT_SMOOTHING = 6
const FLOAT_GAIN = PREP.map((w) => Math.exp(-0.5 * (w.k * FLOAT_SMOOTHING) ** 2))

/**
 * The sea as a float feels it: the same swell as `seaHeight`, but with the short waves averaged out over the floats' length, so the
 * floatplane rides the long swell and its nose stays steady instead of following every 6-15 m ripple.
 */
export function seaHeightFloat(x: number, z: number, t: number = waveState.time, chop: number = waveState.chop): number {
  let h = 0
  for (let i = 0; i < PREP.length; i++) {
    const w = PREP[i]
    if (w.len < 6) continue
    h += w.amp * FLOAT_GAIN[i] * Math.sin((w.dx * x + w.dz * z) * w.k + t * w.speed)
  }
  return h * chop
}
