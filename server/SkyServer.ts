/**
 * The one shared multiplayer sky, independent of the socket library so it can
 * be unit-tested with fake connections and a fake clock. server/index.ts wires
 * it to `ws`. Authority model: docs/adr/0002-single-shared-sky.md.
 */

import { DogfightWeapons, MISSILE_DAMAGE, type Combatant, type GroundTarget } from './dogfightWeapons'
import {
  collisionRadius,
  DOGFIGHT_KILL_TARGET,
  encode,
  GUN_DAMAGE,
  LEADERBOARD_HZ,
  MAX_MESSAGE_BYTES,
  MAX_PLAYERS,
  parseClientMessage,
  POSE_SEND_HZ,
  PROTOCOL_VERSION,
  SERVER_TICK_HZ,
  SPAWN_GRACE_S,
  DOGFIGHT_RESPAWN_GRACE_S, TAKEOFF_GRACE_S,
  RESPAWN_LOCK_PAUSE_S,
  type ErrorCode,
  type GradeKind,
  type CombatEntry,
  type PoseData,
  type RaceEntry,
  DEFAULT_RACE_SETUP,
  type RacePhase,
  type RaceSetup,
  type RosterEntry,
  type SpawnPick,
  type Team,
  type ServerMessage,
  type SkyMode,
} from '../src/net/protocol'
import { isFighter } from '../src/config/aircraftCatalog'
import { runwayKey } from '../src/game/runwayKey'
import { rayNearPoint, STRIKE_LEVELS, strikeTargets, targetCentre, TARGET_COUNT, type StrikeSetup, type StrikeView } from '../src/game/searchDestroy'
import { freshDomination, getDominationMap, inZone, POINTS_TO_WIN, sitesOf, stepDomination, type DominationMapId, type DominationState } from '../src/game/domination'
import { normaliseRaceSetup, onlinePlanGates, RACE_AIRCRAFT, onlineRacePlan, type RaceGate } from '../src/game/races'
import { getTerrainSampler } from '../src/world/terrain/terrainSampler'
import { landArenaHeight } from '../src/world/terrain/heightField'
import { arenaOfAirport } from '../src/config/arenas'
import { rotateVec } from '../src/simulation/math'
import type { AircraftId } from '../src/config/aircraftCatalog'
import type { Vec3 } from '../src/simulation/types'
import {
  applyGrade,
  attitude,
  BASE_MULTIPLIER,
  gradeLanding,
  gradeTakeoff,
  LANDING_MIN_LEG_S,
  TAKEOFF_CREDIT_S,
  type Grade,
} from './scoring'

/** What the sky logic needs from a socket. */
export interface Connection {
  send(data: string): void
  close(): void
}

export interface SkyServerOptions {
  /** Milliseconds clock. */
  now?: () => number
  /** Joins allowed per IP per window. */
  joinLimit?: number
  joinWindowMs?: number
  /** Pilots in the sky at once. */
  maxPlayers?: number
  /** Inbound messages allowed per connection per second (poses are ~15/s). */
  messageRateLimit?: number
  /** Malformed messages tolerated per minute before the connection is closed. */
  maxBadMessages?: number
  /** Which sky this is: free flight (default), the Reno race or the dogfight. */
  mode?: SkyMode
  /** Dogfight: two teams. Pilots on one side never hurt or lock each other; the kills of a team add up. */
  teams?: boolean
  /** An arena map: its few runways are shared (the server has only the island's airports to tell runways apart). */
  sharedRunways?: boolean
  /** Domination: teams too, with three airbases to hold; the match is won on points, not kills. */
  domination?: DominationMapId
  /** Search and Destroy (on the Domination map): hit the marked targets on the ground; the setup is the match's difficulty and length. */
  strike?: StrikeSetup
  /** A private dogfight room: one pilot owns it and decides G-LOC for all. */
  hosted?: boolean
  /** Dogfight: kills that win a match (0 = no limit, a running leaderboard only). Default: DOGFIGHT_KILL_TARGET. */
  killTarget?: number
  /** A race sky's mode (timed or ranked) and difficulty. */
  race?: RaceSetup
  /** Name behind a sign-in token, or null when it is not valid. Race and dogfight skies need one. */
  verifyToken?: (token: string) => string | null
  /** True when a sign-in token is valid but its pilot name belongs to another account (the pilot is refused). */
  tokenRefused?: (token: string) => boolean
  /** True when the name belongs to a registered pilot, so a guest cannot fly under it. */
  nameReserved?: (name: string) => boolean
  /** The rest are for a match against bots, run inside the page (src/net/botMatch.ts). */
  /** How much of a hit the victim takes (the difficulty of a bot match). */
  damageScale?: (victim: string, shooter: string) => number
  /** How far off a pilot's nose (as a slope) their guns still connect. */
  gunSpread?: (shooter: string) => number
  /** False: teammates fly through one another. */
  friendlyCollisions?: boolean
}

/** A pose older than this neither collides nor earns airborne time. */
const STALE_POSE_MS = 1500
/** Poses are extrapolated along their velocity to the tick time, at most this far ahead. */
const MAX_EXTRAPOLATE_MS = 200
/** Faster than any aircraft in the game (m/s); a pose that moves further than this jumped. */
const MAX_PLAUSIBLE_SPEED = 800
const JUMP_SLACK_M = 30
/** After a jump the player neither collides nor earns time for this long, so teleporting onto someone does nothing. */
const JUMP_PENALTY_MS = 1500
/** A respawn that isn't after a crash may renew the spawn grace at most this often. */
const RESPAWN_COOLDOWN_MS = 15_000
/** IPs tracked for the join rate limit; beyond this, unseen IPs are refused until entries expire. */
const MAX_TRACKED_IPS = 10_000
const BAD_MESSAGE_WINDOW_MS = 60_000
/** Dogfight: at most one burst of fire per player this often, the gun's reach and the pause after a match before the next one. */
const FIRE_INTERVAL_MS = 90
const GUN_RANGE_M = 1100
const GUN_MIN_RANGE_M = 25
const BOT_STRIKE_RANGE_M = 2200
const BOT_STRIKE_SLACK_M = 160
const MATCH_PAUSE_MS = 10_000
/** Race: how long after the first finisher the round waits for the others before it starts again. */
const RACE_TAIL_MS = 120_000
/** Race: how long the final standings stay up before the next round. */
const RACE_RESULTS_MS = 10_000
/** Race: the round ends once this many pilots have finished (the rest are ranked by how far they got). */
const RACE_PODIUM = 3
/** Race: the count-down once everyone is ready. */
const RACE_COUNTDOWN_MS = 5000

interface Player {
  id: string
  /** Dogfight: the physical runway this pilot starts from (both ends of a runway are one), or null when not told. */
  runwayKey: string | null
  spawn: SpawnPick | null
  conn: Connection
  ip: string
  joined: boolean
  name: string
  aircraftId: AircraftId
  pose: PoseData | null
  poseAt: number
  /** Estimated position at the previous tick (null when not live then): collisions sweep from here. */
  tickPos: Vec3 | null
  /** Collision immunity ends at this time (ms). */
  graceUntil: number
  /** Dogfight: the take-off protection of this life has been given. */
  liftGraceUsed: boolean
  /** Said it made the room (and how it wanted G-LOC). */
  host: { gloc: boolean } | null
  /** Locking on others waits until this time (ms): the short spawn pause, not the long respawn protection. */
  lockOkAt: number
  /** Teleport penalty: no collisions, no airborne time and no grades until this time (ms). */
  suspectUntil: number
  lastRespawnAt: number
  /** Crashed by a collision; poses can't clear it, only `respawn` can. */
  awaitingRespawn: boolean
  /** This crash already reset the score (cleared by `respawn`). */
  crashCounted: boolean
  seconds: number
  multiplier: number
  resets: number
  /** Airborne seconds of the current leg (since the last lift-off or touchdown). */
  legSeconds: number
  /** Attitude at the current leg's lift-off, or null if the leg didn't start on the ground. */
  liftoff: { pitchDeg: number; bankDeg: number } | null
  takeoffCredited: boolean
  msgWindowStart: number
  msgCount: number
  badWindowStart: number
  badMessages: number
  /** Race: gates passed this round, when this pilot's clock started, their place and time once finished. */
  gate: number
  failed: boolean
  /** Race waiting room: ready to start, and sitting this round out (joined after it began). */
  ready: boolean
  sitOut: boolean
  raceStartAt: number | null
  place: number | null
  timeMs: number | null
  /** Dogfight. */
  health: number
  kills: number
  deaths: number
  /** Teamed dogfight: this pilot's side. */
  team: Team | null
  lastFireAt: number
}

export interface ClientHandle {
  onMessage(raw: string): void
  onClose(): void
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** Random, non-sequential player id (ids are visible to every pilot). */
function randomId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10))
  let id = 'p'
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length]
  return id
}

const round1 = (x: number) => Math.round(x * 10) / 10

/** A protocol 1 `create` or `join` (room codes), sent by a tab loaded before the shared sky. */
function isRoomJoin(raw: string): boolean {
  if (raw.length > MAX_MESSAGE_BYTES) return false
  try {
    const x: unknown = JSON.parse(raw)
    return typeof x === 'object' && x !== null && ['create', 'join'].includes((x as { t?: unknown }).t as string)
  } catch {
    return false
  }
}

export class SkyServer {
  private players: Player[] = []
  private readonly joinAttempts = new Map<string, number[]>()
  private readonly ids = new Set<string>()
  private readonly now: () => number
  private readonly joinLimit: number
  private readonly joinWindowMs: number
  private readonly maxPlayers: number
  private readonly messageRateLimit: number
  private readonly maxBadMessages: number
  private tickCount = 0
  private readonly mode: SkyMode
  private readonly verifyToken: ((token: string) => string | null) | null
  private readonly tokenRefused: ((token: string) => boolean) | null
  private readonly nameReserved: ((name: string) => boolean) | null
  private readonly raceSetup: RaceSetup
  private readonly killTarget: number
  private readonly teams: boolean
  private readonly sharedRunways: boolean
  private readonly domination: DominationMapId | null
  private readonly damageScale: (victim: string, shooter: string) => number
  private readonly gunSpread: (shooter: string) => number
  private readonly friendlyCollisions: boolean
  private dom: DominationState
  private readonly strike: StrikeSetup | null
  /** Search and Destroy: the targets each team has destroyed, who finished first, and when the clock started (null while the room is empty). */
  private strikeDone: Record<Team, Set<string>> = { red: new Set(), blue: new Set() }
  private strikeLast: Record<Team, number> = { red: Infinity, blue: Infinity }
  private strikeStartAt: number | null = null
  private teamKills: { red: number; blue: number } = { red: 0, blue: 0 }
  private matchWinnerTeam: Team | null = null
  private readonly gates: RaceGate[]
  /** Timed rooms: how long (ms) each aircraft type has to fly every gate, from its own pilot's first lift-off. */
  private readonly limits = new Map<string, number>()
  private raceRound = 1
  private firstFinishAt: number | null = null
  /** Race rounds start only when every pilot in the sky is ready: waiting, then a count-down, then racing. */
  private racePhase: RacePhase = 'waiting'
  private countdownEndsAt = 0
  private roundOverAt: number | null = null
  private matchWinner: string | null = null
  private matchOverAt = 0
  private locksResumeAt = 0
  private readonly hosted: boolean
  private ownerId: string | null = null
  /** The owner is (or was chosen by) the pilot who made the room, so a later claim does not take it. */
  private ownerSettled = false
  private gloc = false

  constructor(opts: SkyServerOptions = {}) {
    this.mode = opts.mode ?? 'free'
    this.damageScale = opts.damageScale ?? (() => 1)
    this.gunSpread = opts.gunSpread ?? (() => 0)
    this.friendlyCollisions = opts.friendlyCollisions ?? true
    this.hosted = opts.hosted === true && this.mode === 'dogfight'
    this.raceSetup = normaliseRaceSetup(opts.race ?? DEFAULT_RACE_SETUP) ?? normaliseRaceSetup(DEFAULT_RACE_SETUP)!
    this.domination = opts.domination ?? null
    this.strike = this.domination ? (opts.strike ?? null) : null
    this.dom = freshDomination(getDominationMap(this.domination ?? 'land'))
    this.killTarget = this.domination ? 0 : (opts.killTarget ?? DOGFIGHT_KILL_TARGET)
    this.teams = opts.teams === true || this.domination !== null
    this.sharedRunways = opts.sharedRunways === true
    this.gates = this.mode === 'race' ? onlinePlanGates(this.raceSetup) : []
    this.verifyToken = opts.verifyToken ?? null
    this.tokenRefused = opts.tokenRefused ?? null
    this.nameReserved = opts.nameReserved ?? null
    this.now = opts.now ?? Date.now
    this.joinLimit = opts.joinLimit ?? 20
    this.joinWindowMs = opts.joinWindowMs ?? 60_000
    this.maxPlayers = Math.min(opts.maxPlayers ?? MAX_PLAYERS, MAX_PLAYERS)
    this.messageRateLimit = opts.messageRateLimit ?? 60
    this.maxBadMessages = opts.maxBadMessages ?? 20
  }

  get playerCount(): number {
    return this.players.length
  }

  /** Where every aircraft that is flying or waiting is, for the bots. */
  poses(): { id: string; pose: PoseData }[] {
    const now = this.now()
    return this.players.filter((p) => this.isLive(p, now)).map((p) => ({ id: p.id, pose: p.pose! }))
  }

  connect(conn: Connection, ip: string): ClientHandle {
    let id = randomId()
    while (this.ids.has(id)) id = randomId()
    this.ids.add(id)
    const player: Player = {
      id,
      conn,
      ip,
      joined: false,
      name: '',
      aircraftId: 'trainer',
      pose: null,
      poseAt: 0,
      tickPos: null,
      graceUntil: 0,
      liftGraceUsed: false,
      host: null,
      lockOkAt: 0,
      suspectUntil: 0,
      runwayKey: null,
      spawn: null,
      lastRespawnAt: -Infinity,
      awaitingRespawn: false,
      crashCounted: false,
      seconds: 0,
      multiplier: BASE_MULTIPLIER,
      resets: 0,
      legSeconds: 0,
      liftoff: null,
      takeoffCredited: false,
      msgWindowStart: 0,
      msgCount: 0,
      badWindowStart: 0,
      badMessages: 0,
      gate: 0,
      failed: false,
      ready: false,
      sitOut: false,
      raceStartAt: null,
      place: null,
      timeMs: null,
      health: 100,
      kills: 0,
      deaths: 0,
      team: null,
      lastFireAt: 0,
    }
    return {
      onMessage: (raw) => this.handle(player, raw),
      onClose: () => {
        this.leave(player)
        this.ids.delete(player.id)
      },
    }
  }

  /** Advance one server tick: collisions, airborne time, take-off credit, snapshots, leaderboard. */
  tick(dtS = 1 / SERVER_TICK_HZ): void {
    const now = this.now()
    this.tickCount++
    try {
      this.collide(now)
      if (this.mode === 'race') this.raceTick(now)
      if (this.mode === 'dogfight') this.dogfightTick(now)
      for (const p of this.players) {
        if (!this.isFlying(p, now)) continue
        p.seconds += dtS
        p.legSeconds += dtS
        if (p.liftoff && !p.takeoffCredited && p.legSeconds >= TAKEOFF_CREDIT_S) {
          p.takeoffCredited = true
          this.award(p, 'takeoff', gradeTakeoff(p.liftoff.pitchDeg, p.liftoff.bankDeg))
        }
      }
      this.sendSnapshots(now)
      if (this.tickCount % Math.round(SERVER_TICK_HZ / LEADERBOARD_HZ) === 0) this.sendLeaderboard()
    } catch (err) {
      console.error('sky tick failed', err)
    }
    this.pruneJoinAttempts(now)
  }

  // -------------------------------------------------------------------------

  private handle(p: Player, raw: string): void {
    const now = this.now()
    if (now - p.msgWindowStart >= 1000) {
      p.msgWindowStart = now
      p.msgCount = 0
    }
    if (++p.msgCount > this.messageRateLimit) return

    const msg = parseClientMessage(raw)
    if (!msg) {
      // A tab still running protocol 1 (rooms) would otherwise wait forever: tell it to reload.
      if (!p.joined && isRoomJoin(raw)) return this.error(p, 'VERSION_MISMATCH', 'Please reload the page')
      if (now - p.badWindowStart >= BAD_MESSAGE_WINDOW_MS) {
        p.badWindowStart = now
        p.badMessages = 0
      }
      if (++p.badMessages >= this.maxBadMessages) {
        this.leave(p)
        p.conn.close()
      }
      return
    }

    switch (msg.t) {
      case 'hello': {
        if (p.joined) return this.error(p, 'BAD_MESSAGE', 'Already in the sky')
        if (!this.allowJoin(p.ip, now)) return this.error(p, 'RATE_LIMITED', 'Too many attempts, wait a minute')
        if (msg.v !== PROTOCOL_VERSION) return this.error(p, 'VERSION_MISMATCH', 'Please reload the page')
        if (this.players.length >= this.maxPlayers) return this.error(p, 'SERVER_FULL', 'The sky is full, try later')
        // A race takes the pilots who were in the waiting room: nobody joins once it has started.
        if (this.mode === 'race' && this.racePhase === 'racing') return this.error(p, 'RACE_STARTED', 'A race is under way. Join when it is over, before the next one starts')
        if (msg.token && this.tokenRefused?.(msg.token)) return this.error(p, 'NAME_TAKEN', 'That pilot name belongs to another account')
        let name = msg.name
        let signedIn = false
        if (this.mode !== 'free') {
          const user = msg.token && this.verifyToken ? this.verifyToken(msg.token) : null
          if (!user) return this.error(p, 'AUTH_REQUIRED', 'Sign in to play this mode')
          name = user.slice(0, 16)
          signedIn = true
          const allowed = this.mode === 'dogfight' ? isFighter(msg.aircraftId) : (RACE_AIRCRAFT.reno as readonly string[]).includes(msg.aircraftId)
          if (!allowed) return this.error(p, 'WRONG_AIRCRAFT', this.mode === 'dogfight' ? 'Dogfights are flown in fighter jets' : 'The Reno race is flown in the trainer or a fighter')
        } else if (msg.token && this.verifyToken) {
          // A signed-in pilot flies under their account name, so nobody can pose as them.
          const user = this.verifyToken(msg.token)
          if (user) {
            name = user.slice(0, 16)
            signedIn = true
          }
        }
        // One pilot per name in a sky, and a guest cannot take a registered pilot's name.
        const key = name.trim().toLowerCase()
        if (this.players.some((o) => o.joined && o.name.trim().toLowerCase() === key) || (!signedIn && this.nameReserved?.(name))) return this.error(p, 'NAME_TAKEN', 'That pilot name is already in use')
        // Dogfight: two pilots never take off from the same runway (the airport may be shared).
        if (this.mode === 'dogfight' && !this.domination && !this.sharedRunways && msg.spawn) {
          const key = runwayKey(msg.spawn.airportId, msg.spawn.runwayEnd)
          if (!key) return this.error(p, 'BAD_MESSAGE', 'Unknown runway')
          if (this.players.some((o) => o.joined && o.runwayKey === key)) return this.error(p, 'RUNWAY_TAKEN', 'Another pilot starts from that runway, choose a different one')
          p.runwayKey = key
          p.spawn = msg.spawn
        }
        // Teamed dogfight: the side the pilot asked for, else the smaller one.
        if (this.teams) {
          const count = (t: Team) => this.players.filter((o) => o.joined && o.team === t).length
          p.team = msg.team ?? (count('red') <= count('blue') ? 'red' : 'blue')
        }
        p.host = msg.host ? { gloc: msg.gloc === true } : null
        this.enter(p, name, msg.aircraftId, now)
        return
      }
      case 'gloc': {
        if (!this.hosted || !p.joined || p.id !== this.ownerId) return
        this.gloc = msg.on
        this.sendRoom()
        return
      }
      case 'owner': {
        if (!this.hosted || !p.joined || p.id !== this.ownerId || !this.players.some((o) => o.id === msg.id)) return
        this.ownerId = msg.id
        this.ownerSettled = true
        this.sendRoom()
        return
      }
      case 'fire': {
        if (this.mode === 'dogfight') this.fire(p, now)
        return
      }
      case 'missile': {
        if (this.mode !== 'dogfight' || this.matchWinner || !p.joined) return
        const e = this.weapons.fireMissile(this.combatant(p, now))
        if (e && e.type === 'launch') this.broadcast({ t: 'launch', by: e.by, target: e.target })
        return
      }
      case 'ready': {
        if (this.mode !== 'race' || !p.joined || this.racePhase === 'racing') return
        p.ready = msg.ready
        this.sendRace(now)
        return
      }
      case 'flare': {
        if (this.mode !== 'dogfight' || this.matchWinner || !p.joined) return
        const e = this.weapons.dropFlare(this.combatant(p, now))
        if (e && e.type === 'flare') this.broadcast({ t: 'flare', by: e.by, at: e.at })
        return
      }
      case 'pose': {
        if (!p.joined) return this.error(p, 'NOT_JOINED', 'Join the sky first')
        const { p: pos, q, v, onGround } = msg
        const prev = p.pose
        if (prev && !prev.crashed) {
          // Floor dt at the send interval: packets delayed in transit can arrive in a burst.
          const dt = Math.max(now - p.poseAt, 1000 / POSE_SEND_HZ) / 1000
          const moved = Math.hypot(pos.x - prev.p.x, pos.y - prev.p.y, pos.z - prev.p.z)
          if (moved > MAX_PLAUSIBLE_SPEED * dt + JUMP_SLACK_M) p.suspectUntil = now + JUMP_PENALTY_MS
        }
        const crashed = msg.crashed || p.awaitingRespawn
        const next: PoseData = { p: pos, q, v, onGround, crashed }
        if (crashed) {
          // Any crash (ground, water, hard landing) resets the score once.
          if (!p.crashCounted) {
            p.crashCounted = true
            this.resetScore(p)
            this.sendLeaderboard()
            if (this.mode === 'dogfight') this.scoreCrash(p, now)
          }
        } else if (prev && !prev.crashed && now >= p.suspectUntil) {
          this.detectPhase(p, prev, next)
        }
        p.pose = next
        p.poseAt = now
        return
      }
      case 'respawn': {
        if (!p.joined) return this.error(p, 'NOT_JOINED', 'Join the sky first')
        const afterCrash = p.awaitingRespawn || p.pose === null || p.pose.crashed
        // Died in the middle of the match (not the first spawn after joining, which has no pose yet).
        const died = p.awaitingRespawn || (p.pose?.crashed ?? false)
        // Without a crash, a respawn can't be spammed to stay permanently immune.
                if (!afterCrash && now - p.lastRespawnAt < RESPAWN_COOLDOWN_MS) return
        // Dogfight: a respawn may pick another runway, but never one another pilot starts from.
        let moved = false
        if (this.mode === 'dogfight' && !this.domination && !this.sharedRunways && msg.spawn) {
          const key = runwayKey(msg.spawn.airportId, msg.spawn.runwayEnd)
          if (!key) return this.error(p, 'BAD_MESSAGE', 'Unknown runway')
          if (this.players.some((o) => o !== p && o.joined && o.runwayKey === key)) return this.error(p, 'RUNWAY_TAKEN', 'Another pilot starts from that runway')
          moved = key !== p.runwayKey
          p.runwayKey = key
          p.spawn = msg.spawn
        }
        p.awaitingRespawn = false
        p.crashCounted = false
        p.liftGraceUsed = false
        p.pose = null
        p.legSeconds = 0
        p.liftoff = null
        p.lastRespawnAt = now
        p.health = 100
        this.weapons.reset(p.id)
        if (this.mode === 'dogfight') this.locksResumeAt = now + RESPAWN_LOCK_PAUSE_S * 1000
        if (this.mode === 'race') this.restartRacer(p)
        // A dogfight pilot back after dying is untouchable for a while, so the others already in the air cannot lock on as they take off.
        p.lockOkAt = now + SPAWN_GRACE_S * 1000
        p.graceUntil = now + (this.mode === 'dogfight' && died ? DOGFIGHT_RESPAWN_GRACE_S : SPAWN_GRACE_S) * 1000
        if (moved) this.sendRoster()
        return
      }
    }
  }

  /** Lift-off starts a leg; touchdown after a long enough leg grades the landing. */
  private detectPhase(p: Player, prev: PoseData, next: PoseData): void {
    if (prev.onGround && !next.onGround) {
      p.liftoff = attitude(next.q)
      p.legSeconds = 0
      p.takeoffCredited = false
      if (this.mode === 'dogfight' && !p.liftGraceUsed) {
        p.liftGraceUsed = true
        p.graceUntil = Math.max(p.graceUntil, this.now() + TAKEOFF_GRACE_S * 1000)
      }
    } else if (!prev.onGround && next.onGround) {
      // The last airborne pose: its sink rate and bank are the touchdown's.
      if (p.legSeconds >= LANDING_MIN_LEG_S) this.award(p, 'landing', gradeLanding(-prev.v.y, attitude(prev.q).bankDeg))
      p.legSeconds = 0
      p.liftoff = null
    }
  }

  private award(p: Player, kind: GradeKind, grade: Grade): void {
    p.multiplier = applyGrade(p.multiplier, grade.delta)
    this.send(p, { t: 'grade', kind, label: grade.label, delta: grade.delta, multiplier: p.multiplier })
    this.sendLeaderboard()
  }

  private resetScore(p: Player): void {
    p.seconds = 0
    p.multiplier = BASE_MULTIPLIER
    p.resets++
    p.legSeconds = 0
    p.liftoff = null
  }

  private enter(p: Player, name: string, aircraftId: AircraftId, now: number): void {
    Object.assign(p, { joined: true, name, aircraftId, pose: null, graceUntil: now + SPAWN_GRACE_S * 1000, lockOkAt: now + SPAWN_GRACE_S * 1000, ready: false, sitOut: this.mode === 'race' && this.racePhase === 'racing', liftGraceUsed: false })
    p.seconds = 0
    p.multiplier = BASE_MULTIPLIER
    p.resets = 0
    p.awaitingRespawn = false
    p.crashCounted = false
    this.players.push(p)
    this.send(p, { t: 'welcome', id: p.id, slot: this.players.length - 1, ...(this.mode === 'race' ? { race: this.raceSetup } : {}) })
    this.sendRoster()
    this.sendLeaderboard()
    if (this.mode === 'race') this.sendRace(now)
    if (this.hosted) {
      // The room's maker owns it; until they are here, whoever came first.
      if (this.ownerId === null || (p.host && !this.ownerSettled)) {
        this.ownerId = p.id
        if (p.host) {
          this.ownerSettled = true
          this.gloc = p.host.gloc
        }
      }
      this.sendRoom()
    }
  }

  private sendRoom(): void {
    if (this.ownerId) this.broadcast({ t: 'room', owner: this.ownerId, gloc: this.gloc })
  }

  private leave(p: Player): void {
    if (!p.joined) return
    p.joined = false
    this.weapons.remove(p.id)
    this.players = this.players.filter((x) => x !== p)
    if (this.hosted && this.ownerId === p.id) {
      // The room passes to whoever has been in it longest; an emptied room is a fresh one.
      this.ownerId = this.players[0]?.id ?? null
      this.ownerSettled = this.ownerId !== null
      this.sendRoom()
    }
    this.sendRoster()
    this.sendLeaderboard()
    if (this.mode === 'race') this.sendRace(this.now())
  }

  private isLive(p: Player, now: number): p is Player & { pose: PoseData } {
    return (
      p.pose !== null &&
      now - p.poseAt <= STALE_POSE_MS &&
      now >= p.suspectUntil &&
      !p.pose.crashed &&
      !p.awaitingRespawn
    )
  }

  private isFlying(p: Player, now: number): boolean {
    return this.isLive(p, now) && !p.pose.onGround
  }

  /** Where `p` is now: its last pose moved along its velocity (poses arrive at 15 Hz, unsynchronised). */
  private estimate(p: Player & { pose: PoseData }, now: number): Vec3 {
    const dt = Math.min(Math.max(now - p.poseAt, 0), MAX_EXTRAPOLATE_MS) / 1000
    const { p: pos, v } = p.pose
    return { x: pos.x + v.x * dt, y: pos.y + v.y * dt, z: pos.z + v.z * dt }
  }

  /**
   * Closest approach of two aircraft over the last tick, each moving in a
   * straight line from its previous tick position to its current one. Fast
   * jets close tens of metres per tick, more than their combined radius, so
   * comparing only the end positions would let them pass through each other.
   */
  private static closestApproach(a0: Vec3, a1: Vec3, b0: Vec3, b1: Vec3): number {
    const r0x = a0.x - b0.x
    const r0y = a0.y - b0.y
    const r0z = a0.z - b0.z
    const dx = a1.x - b1.x - r0x
    const dy = a1.y - b1.y - r0y
    const dz = a1.z - b1.z - r0z
    const dd = dx * dx + dy * dy + dz * dz
    const t = dd > 0 ? Math.min(1, Math.max(0, -(r0x * dx + r0y * dy + r0z * dz) / dd)) : 0
    return Math.hypot(r0x + dx * t, r0y + dy * t, r0z + dz * t)
  }

  private collide(now: number): void {
    const ps = this.players
    const pos = new Map<Player, Vec3>()
    for (const p of ps) if (this.isLive(p, now)) pos.set(p, this.estimate(p, now))
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i]
        const b = ps[j]
        if (!this.isLive(a, now) || !this.isLive(b, now)) continue
        if (now < a.graceUntil || now < b.graceUntil) continue
        // Two aircraft on the ground never collide (shared mid-runway spawns).
        if (a.pose.onGround && b.pose.onGround) continue
        if (!this.friendlyCollisions && a.team === b.team) continue
        const r = collisionRadius(a.aircraftId) + collisionRadius(b.aircraftId)
        const a1 = pos.get(a)!
        const b1 = pos.get(b)!
        if (SkyServer.closestApproach(a.tickPos ?? a1, a1, b.tickPos ?? b1, b1) >= r) continue
        for (const x of [a, b]) {
          x.awaitingRespawn = true
          x.crashCounted = true
          x.pose.crashed = true
          this.resetScore(x)
        }
        this.broadcast({ t: 'collision', a: a.id, b: b.id })
        this.sendLeaderboard()
      }
    }
    // Next tick sweeps from here; a player who wasn't live (stale, penalised, crashed) starts fresh.
    for (const p of ps) p.tickPos = this.isLive(p, now) ? (pos.get(p) ?? null) : null
  }

  // ---- Reno race ------------------------------------------------------------

  private restartRacer(p: Player): void {
    p.gate = 0
    p.failed = false
    p.ready = false
    p.sitOut = false
    p.raceStartAt = null
    p.place = null
    p.timeMs = null
  }

  /**
   * The round is over: every pilot who has not finished gets the next places automatically, the one furthest round the course first
   * (most gates, then nearest to the next one). They have no race time. A pilot who ran out of time ranks after those still racing.
   */
  private rankTheRest(field: Player[]): void {
    const now = this.now()
    const left = field.filter((p) => p.place === null)
    const distance = (p: Player): number => {
      const g = this.gates[Math.min(p.gate, this.gates.length - 1)]
      if (!p.pose || !g) return Infinity
      const at = this.estimate(p as Player & { pose: PoseData }, now)
      return Math.hypot(at.x - g.x, at.z - g.z)
    }
    left.sort((a, b) => Number(a.failed) - Number(b.failed) || b.gate - a.gate || distance(a) - distance(b))
    let next = field.filter((p) => p.place !== null).length + 1
    for (const p of left) p.place = next++
  }

  private raceEntries(now: number): RaceEntry[] {
    return this.players.map((p) => ({ id: p.id, gate: p.gate, place: p.place, timeMs: p.timeMs, failed: p.failed, elapsedMs: p.raceStartAt === null ? null : Math.round(now - p.raceStartAt), ready: p.ready, sitOut: p.sitOut }))
  }

  private sendRace(now: number): void {
    this.broadcast({ t: 'race', round: this.raceRound, gates: this.gates.length, setup: this.raceSetup, phase: this.racePhase, countdownMs: this.racePhase === 'countdown' ? Math.max(0, this.countdownEndsAt - now) : null, entries: this.raceEntries(now) })
  }

  /** Timed rooms: the clock a pilot's aircraft has to beat (ms), from the same plan the client shows. */
  /** The ground under a race: the server runs the island's terrain, so an arena's is worked out from the race's airfield. */
  private raceGround(x: number, z: number): number {
    const arena = arenaOfAirport(this.raceSetup.airportId)
    return arena ? landArenaHeight(arena, x, z) : getTerrainSampler().heightAt(x, z)
  }

  private limitMs(aircraftId: string): number | null {
    if (this.raceSetup.mode !== 'timed') return null
    let ms = this.limits.get(aircraftId)
    if (ms === undefined) {
      const plan = onlineRacePlan(this.raceSetup, aircraftId as AircraftId).job.race!
      ms = (plan.timeLimit ?? 0) * 1000
      this.limits.set(aircraftId, ms)
    }
    return ms
  }

  /** Each live pilot flies the gates in order; the first through the last is first, and the round restarts when all are done or the tail runs out. */
  private raceTick(now: number): void {
    let changed = false
    // The waiting room: nobody races until every pilot in the sky has said they are ready (a pilot who joins, or takes it back, stops the count-down).
    if (this.racePhase !== 'racing') {
      const allReady = this.players.length > 0 && this.players.every((p) => p.ready)
      if (this.racePhase === 'waiting' && allReady) {
        this.racePhase = 'countdown'
        this.countdownEndsAt = now + RACE_COUNTDOWN_MS
        changed = true
      } else if (this.racePhase === 'countdown' && !allReady) {
        this.racePhase = 'waiting'
        changed = true
      } else if (this.racePhase === 'countdown' && now >= this.countdownEndsAt) {
        this.racePhase = 'racing'
        this.firstFinishAt = null
        this.roundOverAt = null
        for (const p of this.players) {
          p.raceStartAt = null
          p.gate = 0
        }
        changed = true
      }
      if (this.racePhase !== 'racing') {
        if (changed || this.tickCount % SERVER_TICK_HZ === 0) this.sendRace(now)
        return
      }
    }
    for (const p of this.players) {
      if (p.sitOut || p.place !== null || p.failed || !this.isLive(p, now)) continue
      if (p.raceStartAt === null && !p.pose.onGround) p.raceStartAt = now
      // A timed room: out of time before the last gate.
      const limit = this.limitMs(p.aircraftId)
      if (limit !== null && p.raceStartAt !== null && now - p.raceStartAt > limit) {
        p.failed = true
        changed = true
        continue
      }
      const g = this.gates[p.gate]
      if (!g || p.pose.onGround) continue
      const at = this.estimate(p, now)
      // The pylon's height window is above the ground under it.
      const agl = at.y - this.raceGround(at.x, at.z)
      if (Math.hypot(at.x - g.x, at.z - g.z) > g.radius || agl > g.maxAgl || agl < (g.minAgl ?? 0)) continue
      p.gate++
      changed = true
      if (p.gate >= this.gates.length) {
        p.place = this.players.filter((x) => x.place !== null).length + 1
        p.timeMs = Math.round(now - (p.raceStartAt ?? now))
        this.firstFinishAt ??= now
      }
    }
    const field = this.players.filter((p) => !p.sitOut)
    // Everyone who was racing has left: the room starts again from the waiting room.
    if (field.length === 0 && this.players.length > 0) {
      this.racePhase = 'waiting'
      this.roundOverAt = null
      this.firstFinishAt = null
      for (const p of this.players) this.restartRacer(p)
      this.sendRace(now)
      return
    }
    const racing = field.length > 0
    // The podium is decided: the top three are in (or every pilot has finished or run out of time).
    const finished = field.filter((p) => p.place !== null).length
    const podiumDone = racing && this.roundOverAt === null && finished >= Math.min(RACE_PODIUM, field.length)
    const everyoneDone = racing && (podiumDone || field.every((p) => p.place !== null || p.failed))
    const tailOver = this.firstFinishAt !== null && now - this.firstFinishAt > RACE_TAIL_MS
    if ((everyoneDone || tailOver) && this.roundOverAt === null) {
      this.rankTheRest(field)
      // Show the final standings for a while before the next round.
      this.roundOverAt = now
      changed = true
    }
    if (this.roundOverAt !== null && now - this.roundOverAt > RACE_RESULTS_MS) {
      this.roundOverAt = null
      this.raceRound++
      this.firstFinishAt = null
      for (const p of this.players) this.restartRacer(p)
      // The next round waits in the room again until everyone is ready.
      this.racePhase = 'waiting'
      changed = true
    }
    if (changed || this.tickCount % SERVER_TICK_HZ === 0) this.sendRace(now)
  }

  // ---- Dogfight -------------------------------------------------------------

  private combatEntries(): CombatEntry[] {
    return this.players.map((p) => ({ id: p.id, kills: p.kills, deaths: p.deaths, health: p.health }))
  }

  private sendCombat(): void {
    this.broadcast({
      t: 'combat',
      target: this.killTarget,
      winner: this.matchWinner,
      entries: this.combatEntries(),
      ...(this.teams ? { teamKills: { ...this.teamKills }, winnerTeam: this.matchWinnerTeam } : {}),
      ...(this.strike ? { strike: this.strikeView(this.now()) } : {}),
      ...(this.domination && !this.strike
        ? {
            domination: {
              sites: this.dom.sites.map((s) => ({ ...s })),
              points: { red: Math.floor(this.dom.points.red), blue: Math.floor(this.dom.points.blue) },
              target: POINTS_TO_WIN,
            },
          }
        : {}),
    })
  }

  /** A burst from `shooter`: the nearest aircraft inside a narrow cone along the nose, within gun range, takes the damage. */
  private fire(shooter: Player, now: number): void {
    if (this.matchWinner || !this.isLive(shooter, now) || shooter.pose.onGround) return
    if (now - shooter.lastFireAt < FIRE_INTERVAL_MS) return
    shooter.lastFireAt = now
    const from = this.estimate(shooter, now)
    const dir = rotateVec(shooter.pose.q, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 })
    let best: { p: Player; along: number } | null = null
    for (const t of this.players) {
      if (t === shooter || !this.isLive(t, now) || now < t.graceUntil || t.pose.onGround) continue
      if (this.teams && t.team === shooter.team) continue
      const at = this.estimate(t, now)
      const dx = at.x - from.x
      const dy = at.y - from.y
      const dz = at.z - from.z
      const along = dx * dir.x + dy * dir.y + dz * dir.z
      if (along < GUN_MIN_RANGE_M || along > GUN_RANGE_M) continue
      const perp = Math.hypot(dx - dir.x * along, dy - dir.y * along, dz - dir.z * along)
      // The target's size plus the burst's spread, which widens with range.
      if (perp > collisionRadius(t.aircraftId) * 0.7 + 4 + along * Math.max(0.012, this.gunSpread(shooter.name))) continue
      if (!best || along < best.along) best = { p: t, along }
    }
    if (this.strike && shooter.team) this.gunTargets(shooter, from, dir, now)
    if (!best) return
    this.damage(shooter, best.p, GUN_DAMAGE, 'gun', now)
  }

  /** `t` takes `amount` from `shooter`'s gun or missile; at zero it is shot down, and enough kills win the match. */
  private damage(shooter: Player, t: Player, amount: number, weapon: 'gun' | 'missile', now: number): void {
    if (this.teams && shooter.team === t.team) return
    t.health = Math.max(0, t.health - amount * this.damageScale(t.name, shooter.name))
    const killed = t.health === 0
    this.broadcast({ t: 'hit', by: shooter.id, target: t.id, health: t.health, killed, weapon })
    if (killed) {
      t.deaths++
      t.awaitingRespawn = true
      t.crashCounted = true
      if (t.pose) t.pose.crashed = true
      this.scoreKill(shooter, now)
      this.sendCombat()
    }
  }

  /**
   * A crash awards one kill, subject to the same match limit as any other kill.
   * With several opponents the one with the most kills wins (the first of them on a tie). Nothing happens with nobody else to win,
   * or once the match is already decided. A mid-air collision takes both pilots down together and is not counted.
   */
  private scoreCrash(p: Player, now: number): void {
    if (this.matchWinner) return
    // Teamed: the crash is a kill for the other side; free for all: for whoever leads among the others.
    const others = this.players.filter((o) => o !== p && o.joined && (!this.teams || o.team !== p.team))
    if (others.length === 0) return
    const winner = others.reduce((best, o) => (o.kills > best.kills ? o : best), others[0])
    p.deaths++
    p.health = 0
    p.awaitingRespawn = true
    this.scoreKill(winner, now)
    this.sendCombat()
  }

  /** `shooter` has a kill (a shot-down opponent or a crash): the pilot's, the team's, and the match may be won. */
  private scoreKill(shooter: Player, now: number): void {
    shooter.kills++
    if (this.teams && shooter.team) {
      this.teamKills[shooter.team]++
      if (this.killTarget > 0 && this.teamKills[shooter.team] >= this.killTarget) {
        this.matchWinner = shooter.id
        this.matchWinnerTeam = shooter.team
        this.matchOverAt = now
      }
    } else if (this.killTarget > 0 && shooter.kills >= this.killTarget) {
      this.matchWinner = shooter.id
      this.matchOverAt = now
    }
  }

  /**
   * Domination: which teams have a pilot inside each airbase's zone (a pilot who has crashed does not count), and the sites step.
   * A team that reaches the points wins the match.
   */
  private stepSites(now: number): void {
    const present: Record<string, { red: boolean; blue: boolean }> = {}
    for (const site of sitesOf(getDominationMap(this.domination ?? 'land'))) {
      const here = { red: false, blue: false }
      for (const p of this.players) {
        if (!p.team || !this.isLive(p, now) || p.pose.crashed || p.awaitingRespawn) continue
        if (inZone(site, this.estimate(p as Player & { pose: PoseData }, now))) here[p.team] = true
      }
      present[site.id] = here
    }
    const won = stepDomination(this.dom, present, 1 / SERVER_TICK_HZ)
    if (won) {
      const member = this.players.find((p) => p.team === won) ?? this.players[0]
      if (member) {
        this.matchWinner = member.id
        this.matchWinnerTeam = won
        this.matchOverAt = now
        this.sendCombat()
      }
    }
  }

  private groundTargets(): GroundTarget[] {
    if (!this.domination || !this.strike) return []
    const radius = STRIKE_LEVELS[this.strike.difficulty].radius
    return strikeTargets(this.domination).map((t) => ({ id: t.id, pos: targetCentre(t), radius }))
  }

  /** A gun burst from `shooter` along `dir`: every target of its team's list that the burst passes close enough to is destroyed. */
  private gunTargets(shooter: Player, from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, now: number): void {
    const team = shooter.team!
    // A bot (it has a gun spread) cannot hold its nose as finely as a pilot: its ground attack reaches further and wider.
    const bot = this.gunSpread(shooter.name) > 0
    for (const g of this.groundTargets()) {
      if (!this.strikeDone[team].has(g.id) && rayNearPoint(from, dir, g.pos, g.radius + (bot ? BOT_STRIKE_SLACK_M : 0), GUN_MIN_RANGE_M, bot ? BOT_STRIKE_RANGE_M : GUN_RANGE_M)) this.strikeHit(team, g.id, now)
    }
  }

  /** A team destroys one of its targets; clearing all of them wins the match. */
  private strikeHit(team: Team, id: string, now: number): void {
    if (this.matchWinner || this.strikeDone[team].has(id)) return
    this.strikeDone[team].add(id)
    this.strikeLast[team] = now
    if (this.strikeDone[team].size >= TARGET_COUNT) this.endStrike(team, now)
    else this.sendCombat()
  }

  private endStrike(team: Team | null, now: number): void {
    const member = this.players.find((p) => p.team === team) ?? this.players[0]
    if (!member) return
    this.matchWinner = member.id
    this.matchWinnerTeam = team
    this.matchOverAt = now
    this.sendCombat()
  }

  private strikeView(now: number): StrikeView {
    const s = this.strike!
    const total = s.minutes * 60
    const used = this.strikeStartAt === null ? 0 : (now - this.strikeStartAt) / 1000
    return {
      difficulty: s.difficulty,
      minutes: s.minutes,
      remainingS: Math.max(0, Math.ceil(total - used)),
      total: TARGET_COUNT,
      done: { red: [...this.strikeDone.red], blue: [...this.strikeDone.blue] },
    }
  }

  /** The clock runs while pilots are in the room; at zero the team with the most targets wins (the one that got there first on a tie). */
  private stepStrike(now: number): void {
    if (this.matchWinner) return
    if (!this.players.some((p) => p.joined)) {
      this.strikeDone = { red: new Set(), blue: new Set() }
      this.strikeLast = { red: Infinity, blue: Infinity }
      this.strikeStartAt = null
      return
    }
    this.strikeStartAt ??= now
    if (now - this.strikeStartAt < this.strike!.minutes * 60_000) return
    const r = this.strikeDone.red.size
    const b = this.strikeDone.blue.size
    this.endStrike(r > b ? 'red' : b > r ? 'blue' : this.strikeLast.red < this.strikeLast.blue ? 'red' : this.strikeLast.blue < this.strikeLast.red ? 'blue' : null, now)
  }

  /** After a match the scores clear for the next one; the combat table is refreshed once a second. */
  private dogfightTick(now: number): void {
    if (this.matchWinner && now - this.matchOverAt > MATCH_PAUSE_MS) {
      this.matchWinner = null
      for (const p of this.players) {
        p.kills = 0
        p.deaths = 0
        p.health = 100
        p.liftGraceUsed = false
      }
      this.teamKills = { red: 0, blue: 0 }
      this.matchWinnerTeam = null
      this.dom = freshDomination(getDominationMap(this.domination ?? 'land'))
      this.strikeDone = { red: new Set(), blue: new Set() }
      this.strikeLast = { red: Infinity, blue: Infinity }
      this.strikeStartAt = null
      this.weapons.clear()
      this.sendCombat()
    }
    if (this.domination && !this.strike && !this.matchWinner) this.stepSites(now)
    if (this.strike) this.stepStrike(now)
    // Missiles, flares and locks: stepped every tick; each pilot's HUD and everyone's picture of the weapons in the air ten times a second.
    const fighters = this.players.map((p) => this.combatant(p, now))
    for (const e of this.weapons.step(1 / SERVER_TICK_HZ, fighters, this.strike && !this.matchWinner ? this.groundTargets() : [])) {
      if (e.type === 'missileGround') {
        const by = this.players.find((x) => x.id === e.by)
        if (by?.team) this.strikeHit(by.team, e.target, now)
        continue
      }
      if (e.type !== 'missileHit' || this.matchWinner) continue
      const shooter = this.players.find((x) => x.id === e.by)
      const target = this.players.find((x) => x.id === e.target)
      if (shooter && target && this.isLive(target, now) && now >= target.graceUntil) this.damage(shooter, target, MISSILE_DAMAGE, 'missile', now)
    }
    if (this.tickCount % 2 === 0) {
      for (const p of this.players) this.send(p, { t: 'arms', ...this.weapons.armsView(p.id) })
      if (this.weapons.busy || this.weaponsShown) {
        this.weaponsShown = this.weapons.busy
        this.broadcast({ t: 'weapons', ...this.weapons.inFlight() })
      }
    }
    if (this.tickCount % SERVER_TICK_HZ === 0) this.sendCombat()
  }

  private readonly weapons = new DogfightWeapons(Math.random)
  /** The last `weapons` frame had something in it (so one empty frame clears the screens). */
  private weaponsShown = false

  /** A pilot as the weapons see them: where they are (estimated to now) and whether they can shoot and be shot. */
  private combatant(p: Player, now: number): Combatant {
    const live = this.isLive(p, now)
    const pose = p.pose
    const flying = live && pose !== null && !pose.onGround
    return {
      id: p.id,
      pos: live ? this.estimate(p as Player & { pose: PoseData }, now) : (pose?.p ?? { x: 0, y: -1e5, z: 0 }),
      vel: pose?.v ?? { x: 0, y: 0, z: 0 },
      q: pose?.q ?? { x: 0, y: 0, z: 0, w: 1 },
      targetable: flying && now >= p.graceUntil && !this.matchWinner,
      armed: flying && !this.matchWinner,
      lockPaused: now < this.locksResumeAt || now < p.lockOkAt,
      team: this.teams ? p.team : null,
    }
  }

  private sendSnapshots(now: number): void {
    for (const p of this.players) {
      const players = this.players
        .filter((x): x is Player & { pose: PoseData } => x !== p && x.pose !== null)
        .map((x) => ({ id: x.id, ...x.pose }))
      this.send(p, { t: 'snapshot', time: now, players })
    }
  }

  private sendRoster(): void {
    const players: RosterEntry[] = this.players.map(({ id, name, aircraftId, spawn, team }) => ({ id, name, aircraftId, ...(spawn ? { spawn } : {}), ...(this.teams && team ? { team } : {}) }))
    this.broadcast({ t: 'roster', players })
  }

  private sendLeaderboard(): void {
    const entries = this.players
      .map(({ id, seconds, multiplier, resets }) => ({
        id,
        score: round1(seconds * multiplier),
        seconds: round1(seconds),
        multiplier,
        resets,
      }))
      .sort((a, b) => b.score - a.score)
    this.broadcast({ t: 'leaderboard', entries })
  }

  private allowJoin(ip: string, now: number): boolean {
    const known = this.joinAttempts.get(ip)
    if (!known && this.joinAttempts.size >= MAX_TRACKED_IPS) {
      this.pruneJoinAttempts(now, true)
      if (this.joinAttempts.size >= MAX_TRACKED_IPS) return false
    }
    const recent = (known ?? []).filter((t) => now - t < this.joinWindowMs)
    const allowed = recent.length < this.joinLimit
    if (allowed) recent.push(now)
    this.joinAttempts.set(ip, recent)
    return allowed
  }

  private pruneJoinAttempts(now: number, force = false): void {
    if (!force && this.tickCount % (SERVER_TICK_HZ * 60) !== 0) return
    for (const [ip, times] of this.joinAttempts) {
      if (times.every((t) => now - t >= this.joinWindowMs)) this.joinAttempts.delete(ip)
    }
  }

  private error(p: Player, code: ErrorCode, message: string): void {
    this.send(p, { t: 'error', code, message })
  }

  private broadcast(msg: ServerMessage): void {
    const data = encode(msg)
    for (const p of this.players) p.conn.send(data)
  }

  private send(p: Player, msg: ServerMessage): void {
    p.conn.send(encode(msg))
  }
}
