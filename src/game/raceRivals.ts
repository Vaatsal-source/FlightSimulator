/**
 * The AI competitors of a ranked race. A rival is not simulated: it flies the course gate to gate at a steady speed, so its place on the
 * course at any race time is a pure function of that time. The same function drives the challenge (who is ahead, who has won) and the
 * drawing of the rival's aircraft, so the two always agree. Pure.
 */

import type { RacePlan, RaceRival } from './races'

export interface RivalState {
  x: number
  z: number
  /** The direction it is flying (unit vector on the ground plane). */
  dx: number
  dz: number
  /** Bank angle (rad, positive = right wing down) it holds through a turn. */
  roll: number
  /** Height above the ground it flies at (m): it climbs out over its first stretch, then holds the course's height. */
  agl: number
  /** Gates passed so far. */
  gates: number
  done: boolean
  /** Distance to the next gate (m). */
  toNext: number
}

interface Path {
  pts: { x: number; z: number }[]
  cum: number[]
  total: number
}

const paths = new WeakMap<RacePlan, Path>()

function pathOf(plan: RacePlan, start: { x: number; z: number }): Path {
  const hit = paths.get(plan)
  if (hit) return hit
  const pts = [start, ...plan.gates.map((g) => ({ x: g.x, z: g.z }))]
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z))
  const path = { pts, cum, total: cum[cum.length - 1] }
  paths.set(plan, path)
  return path
}

function at(path: Path, d: number): { x: number; z: number; dx: number; dz: number } {
  const c = Math.min(Math.max(d, 0), path.total)
  let i = 1
  while (i < path.cum.length - 1 && path.cum[i] < c) i++
  const a = path.pts[i - 1]
  const b = path.pts[i]
  const len = Math.max(1e-6, path.cum[i] - path.cum[i - 1])
  const f = (c - path.cum[i - 1]) / len
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len }
}

/** Seconds from the start of the race clock to the finish line. */
export function rivalFinishTime(plan: RacePlan, start: { x: number; z: number }, rival: RaceRival): number {
  return rival.delay + pathOf(plan, start).total / rival.speed
}

/** Where `rival` is `t` seconds into the race. */
export function rivalState(plan: RacePlan, start: { x: number; z: number }, rival: RaceRival, t: number): RivalState {
  const path = pathOf(plan, start)
  const d = Math.max(0, (t - rival.delay) * rival.speed)
  const p = at(path, d)
  // Heading: towards a point a little way ahead, so it turns smoothly through a pylon instead of snapping; the bank follows the turn.
  const ahead = at(path, d + 250)
  const h0 = Math.atan2(p.dz, p.dx)
  const look = Math.hypot(ahead.x - p.x, ahead.z - p.z)
  const dx = look > 1 ? (ahead.x - p.x) / look : p.dx
  const dz = look > 1 ? (ahead.z - p.z) / look : p.dz
  let turn = Math.atan2(ahead.dz, ahead.dx) - h0
  while (turn > Math.PI) turn -= 2 * Math.PI
  while (turn < -Math.PI) turn += 2 * Math.PI
  const gates = path.cum.slice(1).filter((c) => c <= d + 1e-6).length
  const next = path.pts[Math.min(gates + 1, path.pts.length - 1)]
  const g = plan.gates[0]
  const cruise = Math.max(30, (g?.maxAgl ?? 160) * 0.5)
  return {
    x: p.x,
    z: p.z,
    dx,
    dz,
    roll: Math.max(-0.9, Math.min(0.9, turn * 1.2)),
    agl: 3 + (cruise - 3) * Math.min(1, d / 700),
    gates,
    done: d >= path.total,
    toNext: Math.hypot(next.x - p.x, next.z - p.z),
  }
}

/** A race place (1 = first) given how far the player has got and how far each rival has. */
export function racePlace(playerGates: number, playerToNext: number, rivals: RivalState[]): number {
  let place = 1
  for (const r of rivals) if (r.gates > playerGates || (r.gates === playerGates && r.toNext < playerToNext)) place++
  return place
}
