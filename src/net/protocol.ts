/**
 * Multiplayer wire protocol, shared by the browser client and the sky
 * server (server/ imports this file directly). See docs/adr/0002.
 *
 * JSON text frames, one message per frame, discriminated by `t`. Every
 * inbound frame goes through parseClientMessage / parseServerMessage, which
 * return null for anything malformed - callers drop null and never throw.
 */

import { AIRCRAFT_IDS, getAircraft, type AircraftId } from '../config/aircraftCatalog'
import type { Quat, Vec3 } from '../simulation/types'

export const PROTOCOL_VERSION = 2

/** Pilots in the one shared sky. */
export const MAX_PLAYERS = 24
/** Largest client -> server frame. */
export const MAX_MESSAGE_BYTES = 4096
/** Largest server -> client frame (a full sky's snapshot is bigger than a client frame). */
export const MAX_SERVER_MESSAGE_BYTES = 64 * 1024
/** Client pose upload rate. */
export const POSE_SEND_HZ = 15
/** Server collision/snapshot tick rate. */
export const SERVER_TICK_HZ = 20
/** Leaderboard broadcast rate. */
export const LEADERBOARD_HZ = 1
/** Seconds after joining or respawning during which a player cannot collide. */
export const SPAWN_GRACE_S = 3
export const RESPAWN_LOCK_PAUSE_S = 15
export const MISSILE_SPEED = 650

// ---------------------------------------------------------------------------
// Gameplay geometry

/** Collision sphere radius around the CG (m): 0.4 x the larger of length and wingspan. */
export function collisionRadius(aircraftId: AircraftId): number {
  const g = getAircraft(aircraftId).geometry
  return 0.4 * Math.max(g.length, g.wingspan)
}

// ---------------------------------------------------------------------------
// Messages

export type PlayerId = string

export interface PoseData {
  p: Vec3
  q: Quat
  v: Vec3
  onGround: boolean
  crashed: boolean
}

export interface RosterEntry {
  id: PlayerId
  name: string
  aircraftId: AircraftId
  /** Dogfight: the runway this pilot starts from (so a respawn can pick another one). */
  spawn?: SpawnPick
}

export interface LeaderboardEntry {
  id: PlayerId
  /** Airborne seconds x multiplier. */
  score: number
  /** Airborne seconds since the last reset. */
  seconds: number
  /** Earned by take-offs and landings; 1 after a reset. */
  multiplier: number
  /** Times this player's score was reset by a crash or a collision. */
  resets: number
}

export interface RaceEntry {
  id: PlayerId
  /** Gates passed so far this round. */
  gate: number
  /** Finishing place (1 = first) once through every gate, else null. */
  place: number | null
  /** Race time in ms from this pilot's start, once finished. */
  timeMs: number | null
  /** Timed race: the clock ran out before this pilot got through every gate. */
  failed: boolean
  /** Ms since this pilot's clock started (they left the ground), null before that. */
  elapsedMs: number | null
  /** Waiting room: this pilot has said they are ready. */
  ready: boolean
  /** Joined after the race began: sits this round out and flies in the next. */
  sitOut: boolean
}

/** Where a race round is: waiting for every pilot to be ready, the count-down, or racing (the standings stay up after the finish). */
export type RacePhase = 'waiting' | 'countdown' | 'racing'
export const RACE_PHASES: readonly RacePhase[] = ['waiting', 'countdown', 'racing']

/** Online race rooms: a timed room has a clock to beat, a ranked one is scored by place; the difficulty sizes the pylons (and the clock). */
export type RaceRoomMode = 'timed' | 'ranked'
export type RaceRoomDifficulty = 'easy' | 'normal' | 'hard'
export interface RaceSetup {
  mode: RaceRoomMode
  difficulty: RaceRoomDifficulty
}
export const RACE_ROOM_MODES: readonly RaceRoomMode[] = ['timed', 'ranked']
export const RACE_ROOM_DIFFICULTIES: readonly RaceRoomDifficulty[] = ['easy', 'normal', 'hard']
export const DEFAULT_RACE_SETUP: RaceSetup = { mode: 'ranked', difficulty: 'normal' }

export interface CombatEntry {
  id: PlayerId
  kills: number
  deaths: number
  health: number
}

export type GradeKind = 'takeoff' | 'landing'

export interface InFlightMissile {
  id: number
  owner: PlayerId
  p: Vec3
  d: Vec3
  /** Speed (m/s), so the screen can move it between updates. */
  s: number
  guided: boolean
}

export interface InFlightFlare {
  id: number
  p: Vec3
  age: number
}

/** Most missiles and flares one `weapons` frame may carry. */
export const MAX_WEAPONS_IN_FLIGHT = { missiles: 48, flares: 120 }

/** Which sky: the shared free flight, the Reno race, or the dogfight. */
export type SkyMode = 'free' | 'race' | 'dogfight'
export const SKY_MODES: readonly SkyMode[] = ['free', 'race', 'dogfight']
/** Longest sign-in token a client may send. */
export const MAX_TOKEN_CHARS = 2048
/** Kills that win a dogfight match. */
export const DOGFIGHT_KILL_TARGET = 10
/** Gun damage per hit out of 100 health. */
export const GUN_DAMAGE = 12

/** The runway a pilot starts from (a dogfight does not put two pilots on one runway). */
export interface SpawnPick {
  airportId: string
  runwayEnd: string
}

/** A private room's code: 4 to 8 letters or digits, upper case. Without one a pilot is in the public room of the sky. */
export const ROOM_CODE_PATTERN = /^[A-Z0-9]{4,8}$/
export const cleanRoomCode = (x: unknown): string | null => (typeof x === 'string' && ROOM_CODE_PATTERN.test(x.trim().toUpperCase()) ? x.trim().toUpperCase() : null)

export type ClientMessage =
  | { t: 'ready'; ready: boolean }
  | { t: 'hello'; v: number; name: string; aircraftId: AircraftId; mode?: SkyMode; race?: RaceSetup; room?: string; spawn?: SpawnPick; token?: string }
  /** Dogfight: a burst of gun fire along the aircraft's nose (the server decides what it hits). */
  | { t: 'fire' }
  /** Dogfight: launch a missile (guided when the server says this pilot has a lock). */
  | { t: 'missile' }
  /** Dogfight: release a flare. */
  | { t: 'flare' }
  | ({ t: 'pose'; seq: number } & PoseData)
  | { t: 'respawn'; spawn?: SpawnPick }

export type ErrorCode = 'SERVER_FULL' | 'RATE_LIMITED' | 'BAD_MESSAGE' | 'VERSION_MISMATCH' | 'NOT_JOINED' | 'AUTH_REQUIRED' | 'WRONG_AIRCRAFT' | 'NAME_TAKEN' | 'RUNWAY_TAKEN'

export const ERROR_CODES: readonly ErrorCode[] = [
  'SERVER_FULL',
  'RATE_LIMITED',
  'BAD_MESSAGE',
  'VERSION_MISMATCH',
  'NOT_JOINED',
  'AUTH_REQUIRED',
  'WRONG_AIRCRAFT',
  'NAME_TAKEN',
  'RUNWAY_TAKEN',
]

export type ServerMessage =
  | { t: 'welcome'; id: PlayerId }
  | { t: 'roster'; players: RosterEntry[] }
  | { t: 'snapshot'; time: number; players: ({ id: PlayerId } & PoseData)[] }
  | { t: 'collision'; a: PlayerId; b: PlayerId }
  | { t: 'leaderboard'; entries: LeaderboardEntry[] }
  /** Race: how far each pilot has got through the gates, and the finishing order. */
  | { t: 'race'; round: number; gates: number; setup: RaceSetup; phase: RacePhase; countdownMs: number | null; entries: RaceEntry[] }
  /** Dogfight: health, kills and deaths of everyone, the kills that win, and who has won (null while the match runs). */
  | { t: 'combat'; target: number; winner: PlayerId | null; entries: CombatEntry[] }
  /** Dogfight: a burst hit `target`; `killed` when it was their last health. */
  | { t: 'hit'; by: PlayerId; target: PlayerId; health: number; killed: boolean; weapon?: 'gun' | 'missile' }
  /** Dogfight, to one pilot: their lock (0..1, on `target`), the strongest lock on them, a missile after them, and their ammunition. */
  | { t: 'arms'; lock: number; target: PlayerId | null; tracked: number; inbound: boolean; missiles: number; flares: number; missileWait: number; flareWait: number }
  /** Dogfight: the missiles (position, direction, speed) and flares in the air. */
  | { t: 'weapons'; missiles: InFlightMissile[]; flares: InFlightFlare[] }
  /** Dogfight: a missile left `by`, guided on `target` (null: fired without a lock). */
  | { t: 'launch'; by: PlayerId; target: PlayerId | null }
  /** Dogfight: `by` released a flare at `at`. */
  | { t: 'flare'; by: PlayerId; at: Vec3 }
  /** To one pilot: a take-off or landing changed their multiplier by `delta`. */
  | { t: 'grade'; kind: GradeKind; label: string; delta: number; multiplier: number }
  | { t: 'error'; code: ErrorCode; message: string }

export function encode(msg: ClientMessage | ServerMessage): string {
  return JSON.stringify(msg)
}

// ---------------------------------------------------------------------------
// Validation

type Obj = Record<string, unknown>

const POS_LIMIT_XZ = 200_000
const POS_MIN_Y = -1_000
const POS_MAX_Y = 30_000
const VEL_LIMIT = 1_500
const NAME_MAX = 16
const NAME_RE = /^[\p{L}\p{N} _.'-]+$/u
const ID_RE = /^[A-Za-z0-9_-]{1,16}$/

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const num = (x: unknown, lo: number, hi: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi
const bool = (x: unknown): x is boolean => typeof x === 'boolean'
const int = (x: unknown, lo: number, hi: number): x is number => num(x, lo, hi) && Number.isInteger(x)

function vec3(x: unknown, lo: Vec3, hi: Vec3): Vec3 | null {
  if (!isObj(x) || !num(x.x, lo.x, hi.x) || !num(x.y, lo.y, hi.y) || !num(x.z, lo.z, hi.z)) return null
  return { x: x.x, y: x.y, z: x.z }
}

function quat(x: unknown): Quat | null {
  if (!isObj(x) || !num(x.x, -1.01, 1.01) || !num(x.y, -1.01, 1.01) || !num(x.z, -1.01, 1.01) || !num(x.w, -1.01, 1.01))
    return null
  const len = Math.hypot(x.x, x.y, x.z, x.w)
  if (len < 0.9 || len > 1.1) return null
  return { x: x.x, y: x.y, z: x.z, w: x.w }
}

function pose(x: Obj): PoseData | null {
  const p = vec3(x.p, { x: -POS_LIMIT_XZ, y: POS_MIN_Y, z: -POS_LIMIT_XZ }, { x: POS_LIMIT_XZ, y: POS_MAX_Y, z: POS_LIMIT_XZ })
  const q = quat(x.q)
  const v = vec3(x.v, { x: -VEL_LIMIT, y: -VEL_LIMIT, z: -VEL_LIMIT }, { x: VEL_LIMIT, y: VEL_LIMIT, z: VEL_LIMIT })
  if (!p || !q || !v || !bool(x.onGround) || !bool(x.crashed)) return null
  return { p, q, v, onGround: x.onGround, crashed: x.crashed }
}

/** Trimmed display name, or null if empty, too long or using odd characters. */
export function cleanName(x: unknown): string | null {
  if (typeof x !== 'string') return null
  const name = x.trim().replace(/\s+/g, ' ')
  if (name.length < 1 || name.length > NAME_MAX || !NAME_RE.test(name)) return null
  return name
}

const aircraft = (x: unknown): x is AircraftId => typeof x === 'string' && (AIRCRAFT_IDS as readonly string[]).includes(x)
const playerId = (x: unknown): x is PlayerId => typeof x === 'string' && ID_RE.test(x)

function parseJson(raw: string, maxBytes: number): Obj | null {
  if (raw.length > maxBytes) return null
  try {
    const x: unknown = JSON.parse(raw)
    return isObj(x) ? x : null
  } catch {
    return null
  }
}

/** Validate a frame from a client. Returns null for anything malformed. */
/** A race room's mode and difficulty, or null when they are not valid. */
export function parseRaceSetup(x: unknown): RaceSetup | null {
  if (!isObj(x)) return null
  const mode = (RACE_ROOM_MODES as readonly unknown[]).includes(x.mode) ? (x.mode as RaceRoomMode) : null
  const difficulty = (RACE_ROOM_DIFFICULTIES as readonly unknown[]).includes(x.difficulty) ? (x.difficulty as RaceRoomDifficulty) : null
  return mode && difficulty ? { mode, difficulty } : null
}

export function parseClientMessage(raw: string): ClientMessage | null {
  const x = parseJson(raw, MAX_MESSAGE_BYTES)
  if (!x) return null
  switch (x.t) {
    case 'hello': {
      const name = cleanName(x.name)
      if (!int(x.v, 0, 1e6) || !name || !aircraft(x.aircraftId)) return null
      const mode = x.mode === undefined ? undefined : (SKY_MODES as readonly unknown[]).includes(x.mode) ? (x.mode as SkyMode) : null
      if (mode === null) return null
      if (x.token !== undefined && (typeof x.token !== 'string' || x.token.length > MAX_TOKEN_CHARS)) return null
      const race = x.race === undefined ? undefined : parseRaceSetup(x.race)
      if (race === null) return null
      const room = x.room === undefined ? undefined : cleanRoomCode(x.room)
      if (room === null) return null
      let spawn: SpawnPick | undefined
      if (x.spawn !== undefined) {
        const sp = x.spawn
        if (!isObj(sp) || typeof sp.airportId !== 'string' || typeof sp.runwayEnd !== 'string' || sp.airportId.length > 32 || sp.runwayEnd.length > 4) return null
        spawn = { airportId: sp.airportId, runwayEnd: sp.runwayEnd }
      }
      return { t: 'hello', v: x.v, name, aircraftId: x.aircraftId, ...(mode ? { mode } : {}), ...(race ? { race } : {}), ...(room ? { room } : {}), ...(spawn ? { spawn } : {}), ...(typeof x.token === 'string' ? { token: x.token } : {}) }
    }
    case 'ready':
      return typeof x.ready === 'boolean' ? { t: 'ready', ready: x.ready } : null
    case 'fire':
      return { t: 'fire' }
    case 'missile':
      return { t: 'missile' }
    case 'flare':
      return { t: 'flare' }
    case 'pose': {
      const p = pose(x)
      if (!p || !int(x.seq, 0, Number.MAX_SAFE_INTEGER)) return null
      return { t: 'pose', seq: x.seq, ...p }
    }
    case 'respawn': {
      const sp = x.spawn
      if (sp === undefined) return { t: 'respawn' }
      if (!isObj(sp) || typeof sp.airportId !== 'string' || typeof sp.runwayEnd !== 'string' || sp.airportId.length > 32 || sp.runwayEnd.length > 4) return null
      return { t: 'respawn', spawn: { airportId: sp.airportId, runwayEnd: sp.runwayEnd } }
    }
    default:
      return null
  }
}

function list<T>(x: unknown, max: number, item: (e: unknown) => T | null): T[] | null {
  if (!Array.isArray(x) || x.length > max) return null
  const out: T[] = []
  for (const e of x) {
    const v = item(e)
    if (v === null) return null
    out.push(v)
  }
  return out
}

/** Validate a frame from the server. Returns null for anything malformed. */
export function parseServerMessage(raw: string): ServerMessage | null {
  const x = parseJson(raw, MAX_SERVER_MESSAGE_BYTES)
  if (!x) return null
  switch (x.t) {
    case 'welcome':
      return playerId(x.id) ? { t: 'welcome', id: x.id } : null
    case 'roster': {
      const players = list(x.players, MAX_PLAYERS, (e) => {
        if (!isObj(e) || !playerId(e.id) || !aircraft(e.aircraftId)) return null
        const name = cleanName(e.name)
        const sp = e.spawn
        const spawn = isObj(sp) && typeof sp.airportId === 'string' && typeof sp.runwayEnd === 'string' && sp.airportId.length <= 32 && sp.runwayEnd.length <= 4 ? { spawn: { airportId: sp.airportId, runwayEnd: sp.runwayEnd } } : {}
        return name ? { id: e.id, name, aircraftId: e.aircraftId, ...spawn } : null
      })
      return players ? { t: 'roster', players } : null
    }
    case 'snapshot': {
      if (!num(x.time, 0, Number.MAX_SAFE_INTEGER)) return null
      const players = list(x.players, MAX_PLAYERS, (e) => {
        if (!isObj(e) || !playerId(e.id)) return null
        const p = pose(e)
        return p ? { id: e.id, ...p } : null
      })
      return players ? { t: 'snapshot', time: x.time, players } : null
    }
    case 'collision':
      if (!playerId(x.a) || !playerId(x.b)) return null
      return { t: 'collision', a: x.a, b: x.b }
    case 'leaderboard': {
      const entries = list(x.entries, MAX_PLAYERS, (e) =>
        isObj(e) &&
        playerId(e.id) &&
        num(e.score, 0, 1e12) &&
        num(e.seconds, 0, 1e9) &&
        num(e.multiplier, 0, 100) &&
        int(e.resets, 0, 1e9)
          ? { id: e.id, score: e.score, seconds: e.seconds, multiplier: e.multiplier, resets: e.resets }
          : null,
      )
      return entries ? { t: 'leaderboard', entries } : null
    }
    case 'race': {
      // `failed`, `elapsedMs` and `setup` are newer than the race itself: a server that does not send them is still understood.
      const entries = list(x.entries, MAX_PLAYERS, (e) =>
        isObj(e) &&
        playerId(e.id) &&
        int(e.gate, 0, 1000) &&
        (e.place === null || int(e.place, 1, MAX_PLAYERS)) &&
        (e.timeMs === null || num(e.timeMs, 0, 1e9)) &&
        (e.failed === undefined || typeof e.failed === 'boolean') &&
        (e.elapsedMs === undefined || e.elapsedMs === null || num(e.elapsedMs, 0, 1e9))
          ? { id: e.id, gate: e.gate, place: e.place as number | null, timeMs: e.timeMs as number | null, failed: e.failed === true, elapsedMs: (e.elapsedMs as number | null | undefined) ?? null, ready: e.ready === true, sitOut: e.sitOut === true }
          : null,
      )
      const setup = x.setup === undefined ? DEFAULT_RACE_SETUP : parseRaceSetup(x.setup)
      // A server from before the waiting room sends no phase: it is always racing.
      const phase = x.phase === undefined ? 'racing' : (RACE_PHASES as readonly unknown[]).includes(x.phase) ? (x.phase as RacePhase) : null
      const countdownMs = x.countdownMs === undefined || x.countdownMs === null ? null : num(x.countdownMs, 0, 1e6) ? (x.countdownMs as number) : undefined
      return entries && setup && phase && countdownMs !== undefined && int(x.round, 0, 1e9) && int(x.gates, 0, 1000) ? { t: 'race', round: x.round, gates: x.gates, setup, phase, countdownMs, entries } : null
    }
    case 'combat': {
      const entries = list(x.entries, MAX_PLAYERS, (e) =>
        isObj(e) && playerId(e.id) && int(e.kills, 0, 1e6) && int(e.deaths, 0, 1e6) && num(e.health, 0, 100)
          ? { id: e.id, kills: e.kills, deaths: e.deaths, health: e.health }
          : null,
      )
      if (!entries || !int(x.target, 1, 1000) || (x.winner !== null && !playerId(x.winner))) return null
      return { t: 'combat', target: x.target, winner: x.winner, entries }
    }
    case 'hit':
      if (!playerId(x.by) || !playerId(x.target) || !num(x.health, 0, 100) || !bool(x.killed)) return null
      return { t: 'hit', by: x.by, target: x.target, health: x.health, killed: x.killed, ...(x.weapon === 'missile' || x.weapon === 'gun' ? { weapon: x.weapon } : {}) }
    case 'arms':
      if (
        !num(x.lock, 0, 1) ||
        (x.target !== null && !playerId(x.target)) ||
        !num(x.tracked, 0, 1) ||
        !bool(x.inbound) ||
        !int(x.missiles, 0, 100) ||
        !int(x.flares, 0, 100) ||
        !num(x.missileWait, 0, 1000) ||
        !num(x.flareWait, 0, 1000)
      )
        return null
      return { t: 'arms', lock: x.lock, target: x.target as PlayerId | null, tracked: x.tracked, inbound: x.inbound, missiles: x.missiles, flares: x.flares, missileWait: x.missileWait, flareWait: x.flareWait }
    case 'weapons': {
      const wide = { x: -POS_LIMIT_XZ * 2, y: POS_MIN_Y * 2, z: -POS_LIMIT_XZ * 2 }
      const high = { x: POS_LIMIT_XZ * 2, y: POS_MAX_Y * 2, z: POS_LIMIT_XZ * 2 }
      const unit = { x: -1.01, y: -1.01, z: -1.01 }
      const unitHi = { x: 1.01, y: 1.01, z: 1.01 }
      const missiles = list(x.missiles, MAX_WEAPONS_IN_FLIGHT.missiles, (e) => {
        if (!isObj(e) || !int(e.id, 0, Number.MAX_SAFE_INTEGER) || !playerId(e.owner) || !num(e.s, 0, 5000) || !bool(e.guided)) return null
        const p = vec3(e.p, wide, high)
        const d = vec3(e.d, unit, unitHi)
        return p && d ? { id: e.id, owner: e.owner, p, d, s: e.s, guided: e.guided } : null
      })
      const flares = list(x.flares, MAX_WEAPONS_IN_FLIGHT.flares, (e) => {
        if (!isObj(e) || !int(e.id, 0, Number.MAX_SAFE_INTEGER) || !num(e.age, 0, 100)) return null
        const p = vec3(e.p, wide, high)
        return p ? { id: e.id, p, age: e.age } : null
      })
      return missiles && flares ? { t: 'weapons', missiles, flares } : null
    }
    case 'launch':
      if (!playerId(x.by) || (x.target !== null && !playerId(x.target))) return null
      return { t: 'launch', by: x.by, target: x.target as PlayerId | null }
    case 'flare': {
      const at = vec3(x.at, { x: -POS_LIMIT_XZ * 2, y: POS_MIN_Y * 2, z: -POS_LIMIT_XZ * 2 }, { x: POS_LIMIT_XZ * 2, y: POS_MAX_Y * 2, z: POS_LIMIT_XZ * 2 })
      if (!playerId(x.by) || !at) return null
      return { t: 'flare', by: x.by, at }
    }
    case 'grade':
      if (
        (x.kind !== 'takeoff' && x.kind !== 'landing') ||
        typeof x.label !== 'string' ||
        !num(x.delta, -100, 100) ||
        !num(x.multiplier, 0, 100)
      )
        return null
      return { t: 'grade', kind: x.kind, label: x.label.slice(0, 60), delta: x.delta, multiplier: x.multiplier }
    case 'error':
      if (!(ERROR_CODES as readonly unknown[]).includes(x.code) || typeof x.message !== 'string') return null
      return { t: 'error', code: x.code as ErrorCode, message: x.message.slice(0, 200) }
    default:
      return null
  }
}
