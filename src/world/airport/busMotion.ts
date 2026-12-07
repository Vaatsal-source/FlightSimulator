/** The shuttle buses' motion: a timetable of one round and the pose of a bus at any time. Pure. */

const SPEED = 7 // m/s
const DWELL = 6 // s at each gate
const END_DWELL = 8 // s at the end of the lane: the turn round
const LANE_SPLIT = 3.5 // m either side of the lane's middle: out on one, back on the other
export interface BusPose {
  /** Local frame: x = across, z = -along. */
  x: number
  z: number
  /** Rotation about Y (rad): 0 faces towards increasing `along`. */
  rotY: number
  /** Moving (not stopped at a gate or turning at an end). */
  moving: boolean
}

interface Leg {
  t0: number
  t1: number
  from: number
  to: number
  /** 1 forward, -1 back; 0 for a pause. */
  dir: -1 | 0 | 1
  /** A turn at an end of the lane (true) or a stop at a gate. */
  turn: boolean
  /** The along position paused at. */
  at: number
  /** In the outward round (increasing along) or the way back. */
  forward: boolean
}

/** The timetable of one round: forward through every gate, turn, back through every gate, turn. */
export function busTimetable(stops: readonly number[]): { legs: Leg[]; cycle: number } {
  const legs: Leg[] = []
  let t = 0
  let forward = true
  const push = (from: number, to: number, dir: -1 | 0 | 1, turn: boolean, dur: number) => {
    legs.push({ t0: t, t1: t + dur, from, to, dir, turn, at: from, forward })
    t += dur
  }
  const run = (order: number[], dir: 1 | -1) => {
    order.forEach((s, i) => {
      if (i > 0) push(order[i - 1], s, dir, false, Math.abs(s - order[i - 1]) / SPEED)
      const last = i === order.length - 1
      push(s, s, 0, last, last ? END_DWELL : DWELL)
    })
  }
  run([...stops], 1)
  forward = false
  run([...stops].reverse(), -1)
  return { legs, cycle: t }
}

/** Where a bus is `time` seconds into the round, in the airport's local frame. */
export function busPose(route: { across: number; stops: number[] }, timetable: ReturnType<typeof busTimetable>, time: number, out: BusPose): BusPose {
  const { legs, cycle } = timetable
  const t = ((time % cycle) + cycle) % cycle
  const leg = legs.find((l) => t >= l.t0 && t < l.t1) ?? legs[legs.length - 1]
  const k = (t - leg.t0) / Math.max(1e-6, leg.t1 - leg.t0)
  const forwardRound = leg.forward
  let along = leg.from
  let lane = forwardRound ? 1 : -1
  let rotY = forwardRound ? 0 : Math.PI
  if (leg.dir !== 0) {
    along = leg.from + (leg.to - leg.from) * k
  } else if (leg.turn) {
    // Turning round at an end: swing through half a turn and slide over to the other lane.
    const e = k * k * (3 - 2 * k)
    lane = forwardRound ? 1 - 2 * e : -1 + 2 * e
    rotY = forwardRound ? Math.PI * e : Math.PI + Math.PI * e
  }
  out.x = route.across + lane * LANE_SPLIT
  out.z = -along
  out.rotY = rotY
  out.moving = leg.dir !== 0 || (leg.turn && k > 0.05 && k < 0.95)
  return out
}

