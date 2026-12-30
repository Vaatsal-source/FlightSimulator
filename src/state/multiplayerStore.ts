/**
 * Multiplayer state for the one shared sky (low frequency: status, roster,
 * leaderboard, grades). The remote aircraft poses are high frequency and live
 * in `remotePoses`, which the renderer samples per frame. Nothing here opens a
 * socket until the player joins the sky, so single player is untouched.
 */

import { switchToMap } from './pendingStart'
import { arenaOfAirport } from '../config/arenas'
import { AIRPORTS } from '../config/airports'
import { create } from 'zustand'
import { FIGHTER_IDS, type AircraftId } from '../config/aircraftCatalog'
import { MultiplayerClient, type LocalPose, type SocketFactory } from '../net/client'
import {
  cleanName,
  DEFAULT_RACE_SETUP,
  cleanRoomCode,
  type DominationView,
  type Team,
  DOGFIGHT_KILL_TARGET,
  KILL_LIMIT_CHOICES,
  parseRaceSetup,
  type RacePhase,
  type RaceSetup,
  type ErrorCode,
  type GradeKind,
  type CombatEntry,
  type LeaderboardEntry,
  type PlayerId,
  type RaceEntry,
  type SkyMode,
  type RosterEntry,
  type ServerMessage,
  type InFlightFlare,
  type InFlightMissile,
  SERVER_TICK_HZ,
} from '../net/protocol'
import { RemotePoses, createRemotePose } from '../net/remotePoses'
import { DIFFICULTIES, SOLO_MODES, SQUAD_MAX, SQUAD_MIN, SoloDogfight, SoloSquad, type Difficulty, type SoloEvent, type SoloGame, type SoloMode, type SoloView } from '../net/soloDogfight'
import { emitCombat } from './combatFx'
import { getTerrainSampler } from '../world/terrain/terrainSampler'
import { BotMatch, WINGMEN_MAX, type BotSetup } from '../net/botMatch'
import { onCarrierDeck } from '../config/carrier'
import { getAirport } from '../config/airports'
import { pickAiBase } from '../game/dogfightBase'
import { useGameStore } from './gameStore'
import { glocRule } from './glocRule'
import { fxBus } from './fxBus'
import { useTerrainLoad } from './terrainLoad'
import { currentDominationMap } from '../game/domination'
import { arenaMapId } from '../game/dogfightMaps'
import { WORLD_ID } from '../config/worldId'
import { strikeTargets, type StrikeDifficulty, type StrikeSetup, type StrikeView } from '../game/searchDestroy'
import { normaliseRaceSetup } from '../game/races'
import { runwayKey } from '../game/runwayKey'
import { useCareerStore } from '../career/careerStore'
import { getToken } from '../career/neonAuth'

export type MultiplayerStatus = 'idle' | 'connecting' | 'inSky' | 'reconnecting' | 'error'
export type MultiplayerError = ErrorCode | 'UNREACHABLE' | 'NO_SERVER' | 'DISCONNECTED' | 'BAD_NAME' | 'BAD_ROOM'

/** How long a leaderboard row flashes after a crash or collision reset its score (ms). */
export const RESET_FLASH_MS = 1600
/** How long a take-off or landing grade stays on the HUD (ms). */
export const GRADE_SHOW_MS = 4000

export interface ShownGrade {
  kind: GradeKind
  label: string
  delta: number
  multiplier: number
  /** performance.now() ms after which it is hidden. */
  until: number
}

export interface MultiplayerState {
  status: MultiplayerStatus
  error: MultiplayerError | null
  errorMessage: string | null
  myId: PlayerId | null
  roster: RosterEntry[]
  leaderboard: LeaderboardEntry[]
  /** Per pilot: until when (performance.now() ms) the leaderboard row flashes after a reset. */
  resetFlashUntil: Record<PlayerId, number>
  /** This pilot's latest take-off or landing grade. */
  lastGrade: ShownGrade | null
  /** Crash reason from a collision involving this player, waiting for the simulation to apply it. */
  pendingCrash: string | null
  pendingDestruction: boolean
  /** Set when this player's flight ended in a crash: the crash panel offers a respawn. */
  crashReason: string | null
  /** The connection died during a flight: the flight offers to continue solo. */
  connectionLost: boolean
  /** Scoreboard shown (while Tab is held). */
  boardVisible: boolean
  playerName: string
  /** Which sky the lobby joins (set by the multiplayer hub). */
  mode: SkyMode
  /** The dogfight is against the computer (single player: no server, no account). */
  solo: boolean
  /** How good the AI opponent is. */
  difficulty: Difficulty
  setDifficulty(d: Difficulty): void
  /** XP the career has paid for this single-player battle so far, for the verdict panel. */
  battleXp: number
  /** Single-player: a duel (the first kill ends it) or Multi-Fight (new bandits keep coming). Remembered between visits. */
  soloMode: SoloMode
  setSoloMode(m: SoloMode): void
  /** Easy mode only: repair the player's aircraft in full after every kill. Remembered between visits. */
  repairOnKill: boolean
  /** Squadron battles: how many bandits fight at once. */
  squadSize: number
  setSquadSize(n: number): void
  setRepairOnKill(on: boolean): void
  /** Single-player dogfight: the lock, the ammunition and the score (about ten times a second). */
  soloView: SoloView | null
  /** A short message for the HUD (no lock, no missiles left...). */
  notice: { text: string; until: number } | null
  /** The eject key or button is being held: the pilot leaves when it completes. */
  ejecting: boolean
  /** Race: this round's standings. */
  race: { round: number; gates: number; setup: RaceSetup; phase: RacePhase; countdownMs: number | null; entries: RaceEntry[] } | null
  /** Race rooms: the mode and difficulty this pilot joins (chosen in the lobby, kept for next time). */
  raceSetup: RaceSetup
  setRaceSetup(setup: RaceSetup): void
  /** The private room code this pilot joins (4 to 8 letters or digits), or '' for the public room of the sky. Kept for next time. */
  room: string
  setRoom(room: string): void
  /** Private room chosen (the code may still be empty while it is being typed). */
  roomPrivate: boolean
  setRoomPrivate(on: boolean): void
  /** Dogfight: the kills that win a match in a room this pilot creates (0 = no limit). Public rooms have no limit. */
  killLimit: number
  /** Private room: this pilot is making it (not joining by code), and the G-LOC they make it with. */
  roomHost: boolean
  setRoomHost(host: boolean): void
  hostGloc: boolean
  setHostGloc(on: boolean): void
  /** Private dogfight room, as the server says: its owner and whether G-LOC is on for everyone. */
  roomState: { owner: PlayerId; gloc: boolean } | null
  setRoomGloc(on: boolean): void
  giveRoom(id: PlayerId): void
  /** Domination: whole seconds left to get back inside the play zone, or null while the aircraft is inside it. */
  zoneLeft: number | null
  /** Race: where this pilot lines up on the shared runway (0 = the front), and the room's own setup, as the server said it. */
  slot: number
  raceRoom: RaceSetup | null
  /** Online dogfight: fly in the teamed sky (two teams) instead of free for all, and on which team. */
  teams: boolean
  setTeams(on: boolean): void
  /** Online dogfight: the Domination mode (two teams holding airbases) instead of a plain dogfight. */
  domination: boolean
  /** Domination and Search and Destroy against AI pilots, in this browser: no server or account. */
  bots: boolean
  setBots(on: boolean): void
  botSetup: BotSetup
  setBotSetup(setup: BotSetup): void
  /** Radio messages from the wingmen (text only), newest last. */
  comms: { id: number; from: string; text: string }[]
  setDomination(on: boolean): void
  /** Online dogfight on a Domination map: Search and Destroy (hit the marked ground targets) with this difficulty and length; null otherwise. */
  strike: StrikeSetup | null
  setStrike(setup: StrikeSetup | null): void
  team: Team
  setTeam(team: Team): void
  setKillLimit(n: number): void
  /** Dogfight: everyone's health and kills, the kills that win, and the winner once there is one. */
  combat: { target: number; winner: PlayerId | null; entries: CombatEntry[]; domination?: DominationView; teamKills?: { red: number; blue: number }; winnerTeam?: Team | null; strike?: StrikeView } | null
  /** Dogfight: the last hit that involved this pilot, for the HUD. */
  lastHit: { text: string; until: number } | null

  setMode(mode: SkyMode, solo?: boolean): void
  /** Single-player dogfight against one AI fighter. */
  startSoloDogfight(aircraftId: AircraftId): void
  setPlayerName(name: string): void
  /** Connect and fly from the airport and runway chosen in the game store. */
  joinSky(aircraftId: AircraftId): void
  leaveSky(): void
  /** The simulation applied pendingCrash. */
  consumeCrash(): void
  /** The flight ended (crash) while online: show the crash panel instead of the results screen. */
  reportCrash(reason: string): void
  /** Back to the chosen runway (restarts the flight; the session tells the server). */
  respawn(): void
  /** After a lost connection: keep flying in single player (restarting if the aircraft had crashed). */
  continueSolo(): void
  setBoardVisible(visible: boolean): void
  clearError(): void
}

/** High-frequency remote poses, sampled by the renderer. */
export const remotePoses = new RemotePoses()

const NAME_KEY = 'flysim-mp-name'
const DIFFICULTY_KEY = 'flysim-dogfight-difficulty'
const RACE_SETUP_KEY = 'flysim-race-setup'
const ROOM_KEY = 'flysim-room'
const KILL_LIMIT_KEY = 'flysim-kill-limit'

function loadKillLimit(): number {
  try {
    const n = Number(globalThis.localStorage?.getItem(KILL_LIMIT_KEY))
    return KILL_LIMIT_CHOICES.includes(n) && globalThis.localStorage?.getItem(KILL_LIMIT_KEY) !== null ? n : DOGFIGHT_KILL_TARGET
  } catch {
    return DOGFIGHT_KILL_TARGET
  }
}

function loadRoom(): string {
  try {
    return cleanRoomCode(globalThis.localStorage?.getItem(ROOM_KEY)) ?? ''
  } catch {
    return ''
  }
}
const SQUAD_KEY = 'flysim-squad-size'

function loadRaceSetup(): RaceSetup {
  try {
    const saved = parseRaceSetup(JSON.parse(globalThis.localStorage?.getItem(RACE_SETUP_KEY) ?? 'null'))
    if (saved) return saved
  } catch {
    // unreadable: the default
  }
  return DEFAULT_RACE_SETUP
}
const REPAIR_KEY = 'flysim-dogfight-repair'
const MODE_KEY = 'flysim-dogfight-mode'

function loadDifficulty(): Difficulty {
  try {
    const v = globalThis.localStorage?.getItem(DIFFICULTY_KEY)
    return (DIFFICULTIES as readonly string[]).includes(v ?? '') ? (v as Difficulty) : 'normal'
  } catch {
    return 'normal'
  }
}
const ERROR_TEXT: Record<MultiplayerError, string> = {
  SERVER_FULL: 'The sky is full right now. Try again in a little while.',
  RATE_LIMITED: 'Too many attempts. Wait a minute and try again.',
  BAD_MESSAGE: 'The server rejected the request.',
  VERSION_MISMATCH: 'The server runs a different version. Reload the page.',
  NOT_JOINED: 'Not connected to the sky.',
  AUTH_REQUIRED: 'Sign in to play this mode.',
  WRONG_AIRCRAFT: 'This aircraft cannot enter this mode.',
  NAME_TAKEN: 'That pilot name is already in use here. Choose another name.',
  RUNWAY_TAKEN: 'Another pilot is already starting from that runway. Pick a different runway (the airport can be the same).',
  BAD_ROOM: 'A room code is 4 to 8 letters or digits.',
  RACE_STARTED: 'A race is under way. Try again when it is over: the next one starts when everyone in the waiting room is ready.',
  UNREACHABLE: "Can't reach the multiplayer server.",
  NO_SERVER: 'No multiplayer server is configured for this site.',
  DISCONNECTED: 'Lost the connection to the multiplayer server.',
  BAD_NAME: "Enter a pilot name: 1-16 letters, digits, spaces or . _ ' -",
}

function loadName(): string {
  try {
    return globalThis.localStorage?.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

/** Where the sky server lives: VITE_MP_SERVER_URL, else port 8787 on a local dev host, else none (multiplayer off). */
export function multiplayerServerUrl(): string | null {
  const env = import.meta.env?.VITE_MP_SERVER_URL as string | undefined
  if (env) return env
  const host = globalThis.location?.hostname
  if (host && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)) return `ws://${host}:8787`
  return null
}

let client: MultiplayerClient | null = null
/** The current connection has had a `welcome` (a later one is a rejoin after a reconnect). */
let welcomed = false
let socketFactory: SocketFactory | undefined
let serverUrlOverride: string | null | undefined

/** Test seam: fake sockets and a fixed server URL. */
export function setMultiplayerTransport(factory: SocketFactory | undefined, url?: string | null): void {
  socketFactory = factory
  serverUrlOverride = url
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

const BOT_SETUP_KEY = 'flysim-bot-setup'
function loadBotSetup(): BotSetup {
  try {
    const x = JSON.parse(globalThis.localStorage?.getItem(BOT_SETUP_KEY) ?? '') as Partial<BotSetup>
    return { battle: x.battle === 'squad' ? 'squad' : 'duel', wingmen: Math.max(0, Math.min(WINGMEN_MAX, Math.round(x.wingmen ?? 0))) }
  } catch {
    return { battle: 'duel', wingmen: 0 }
  }
}

const IDLE = {
  comms: [] as { id: number; from: string; text: string }[],
  roomState: null as { owner: PlayerId; gloc: boolean } | null,
  zoneLeft: null as number | null,
  status: 'idle' as MultiplayerStatus,
  myId: null,
  roster: [],
  leaderboard: [],
  resetFlashUntil: {},
  lastGrade: null,
  pendingCrash: null,
  pendingDestruction: false,
  crashReason: null,
  connectionLost: false,
  boardVisible: false,
  race: null,
  combat: null,
  lastHit: null,
}

export const useMultiplayerStore = create<MultiplayerState>()((set, get) => {
  const fail = (error: MultiplayerError) => {
    const lostInFlight = welcomed && useGameStore.getState().screen === 'flight'
    const crashReason = get().crashReason
    client?.close()
    client = null
    welcomed = false
    remotePoses.clear()
    set({
      ...IDLE,
      status: 'error',
      error,
      errorMessage: ERROR_TEXT[error],
      connectionLost: lostInFlight,
      crashReason: lostInFlight ? crashReason : null,
    })
  }

  const onMessage = (msg: ServerMessage) => {
    const s = get()
    switch (msg.t) {
      case 'welcome': {
        const first = !welcomed
        welcomed = true
        set({ status: 'inSky', myId: msg.id, error: null, errorMessage: null, slot: msg.slot ?? 0, raceRoom: msg.race ?? null })
        if (!first) {
          // Rejoined after a dropped connection with a new id: drop everything keyed by the old one.
          remotePoses.clear()
          set({ roster: [], leaderboard: [], resetFlashUntil: {}, pendingCrash: null, pendingDestruction: false })
        }
        // Straight onto the chosen runway.
        if (first) enterMultiplayerFlight()
        return
      }
      case 'room':
        set({ roomState: { owner: msg.owner, gloc: msg.gloc } })
        break
      case 'roster':
        remotePoses.retain(msg.players.map((p) => p.id))
        set({ roster: msg.players })
        return
      case 'snapshot':
        remotePoses.ingest(msg, now())
        return
      case 'leaderboard': {
        const t = now()
        const flash: Record<PlayerId, number> = {}
        for (const e of msg.entries) {
          const before = s.leaderboard.find((x) => x.id === e.id)
          const until = s.resetFlashUntil[e.id] ?? 0
          if (before && e.resets > before.resets) flash[e.id] = t + RESET_FLASH_MS
          else if (until > t) flash[e.id] = until
        }
        set({ leaderboard: msg.entries, resetFlashUntil: flash })
        return
      }
      case 'grade':
        set({
          lastGrade: {
            kind: msg.kind,
            label: msg.label,
            delta: msg.delta,
            multiplier: msg.multiplier,
            until: now() + GRADE_SHOW_MS,
          },
        })
        return
      case 'collision': {
        if (!s.myId || (msg.a !== s.myId && msg.b !== s.myId)) return
        const other = s.roster.find((p) => p.id === (msg.a === s.myId ? msg.b : msg.a))
        set({ pendingCrash: `Mid-air collision with ${other?.name ?? 'another aircraft'}`, pendingDestruction: false })
        return
      }
      case 'race': {
        const me = s.myId ? msg.entries.find((e) => e.id === s.myId) : undefined
        const before = s.race?.entries.find((e) => e.id === s.myId)
        set({ race: { round: msg.round, gates: msg.gates, setup: msg.setup, phase: msg.phase, countdownMs: msg.countdownMs, entries: msg.entries } })
        // Finishing the Reno race counts for the career once per round: place is a position in this sky.
        if (me && me.place !== null && before?.place == null && me.timeMs === null) {
          // Ranked automatically once the top three were in: the race is not counted as finished.
          const aircraft = useGameStore.getState().aircraftId
          useCareerStore.getState().race({ kind: 'reno', key: `online:reno:${msg.setup.mode}:${msg.setup.difficulty}`, aircraft, finished: false, place: null, score: 0 })
        } else if (me && me.place !== null && before?.place == null) {
          const aircraft = useGameStore.getState().aircraftId
          useCareerStore.getState().race({ kind: 'reno', key: `online:reno:${msg.setup.mode}:${msg.setup.difficulty}`, aircraft, finished: true, place: msg.setup.mode === 'ranked' ? me.place : null, score: Math.max(100, 1000 - (me.place - 1) * 150) })
        }
        return
      }
      case 'combat': {
        const wasOver = s.combat?.winner != null
        set({ combat: { target: msg.target, winner: msg.winner, entries: msg.entries, ...(msg.teamKills ? { teamKills: msg.teamKills } : {}), ...(msg.domination ? { domination: msg.domination } : {}), ...(msg.strike ? { strike: msg.strike } : {}), ...(msg.winnerTeam !== undefined ? { winnerTeam: msg.winnerTeam } : {}) } })
        if (msg.winner && !wasOver && s.myId) {
          const me = msg.entries.find((e) => e.id === s.myId)
          if (me) creditDogfight(me.kills, me.deaths, msg.strike || s.bots ? msg.winnerTeam === s.team : msg.winner === s.myId, msg.strike ? strikeCredit(msg.strike, s.team) : undefined)
        } else if (s.myId) {
          // Mid-match: every kill counts at once, so leaving early still pays out.
          const me = msg.entries.find((e) => e.id === s.myId)
          if (me) creditDogfight(me.kills, me.deaths, false, msg.strike ? strikeCredit(msg.strike, s.team) : undefined)
        }
        // Search and Destroy: a target of this team's list has just gone up in flames.
        if (msg.strike && s.combat?.strike) {
          const before = new Set(s.combat.strike.done[s.team])
          const map = currentDominationMap().id
          for (const id of msg.strike.done[s.team]) {
            const t = before.has(id) ? undefined : strikeTargets(map).find((x) => x.id === id)
            if (t) emitCombat({ kind: 'explosionEnemy', at: { x: t.x, y: t.y + 8, z: t.z } })
          }
        }
        return
      }
      case 'hit': {
        if (!s.myId || (msg.by !== s.myId && msg.target !== s.myId)) return
        // The same flashes, shakes and sounds as against the computer: your hits, the hits you take, and the enemy blowing up.
        const missile = msg.weapon === 'missile'
        if (msg.by === s.myId) {
          emitCombat({ kind: missile ? 'missileHitEnemy' : 'hitEnemy' })
          if (msg.killed) {
            const pose = createRemotePose()
            if (remotePoses.sample(msg.target, now(), pose)) emitCombat({ kind: 'explosionEnemy', at: { ...pose.position } })
          }
        } else emitCombat({ kind: missile ? 'missileHitMe' : 'hitMe' })
        const other = s.roster.find((p) => p.id === (msg.by === s.myId ? msg.target : msg.by))?.name ?? 'another pilot'
        const text = msg.by === s.myId ? (msg.killed ? `You shot down ${other}` : `Hit on ${other}`) : msg.killed ? `Shot down by ${other}` : `${other} hit you`
        set({ lastHit: { text, until: now() + 2500 } })
        if (msg.killed && msg.target === s.myId) set({ pendingCrash: `Shot down by ${other}`, pendingDestruction: true })
        return
      }
      case 'arms': {
        // The online lock, the warnings and the ammunition, in the single-player HUD's shape so the same panels and tones work.
        armsTicks++
        set({
          soloView: {
            missiles: [],
            flares: [],
            lock: msg.lock,
            tracked: msg.tracked,
            inbound: msg.inbound,
            missiles_left: msg.missiles,
            flares_left: msg.flares,
            missileWait: msg.missileWait,
            flareWait: msg.flareWait,
            score: 0,
          },
        })
        // The lock tone (faster once they have the lock). A missile on your tail has its own steady beeping (see LockWarning).
        if (!msg.inbound && (msg.tracked >= 1 ? armsTicks % 5 === 0 : msg.tracked > LOCK_WARN && armsTicks % 10 === 0)) emitCombat({ kind: 'lockTone' })
        return
      }
      case 'weapons':
        onlineFlight = { missiles: msg.missiles, flares: msg.flares, at: now() }
        return
      case 'launch':
        if (msg.by === s.myId) emitCombat({ kind: 'launchMine' })
        else if (msg.target === s.myId) emitCombat({ kind: 'launchEnemy' })
        return
      case 'flare':
        if (msg.by === s.myId) emitCombat({ kind: 'flareMine' })
        else emitCombat({ kind: 'flareEnemy', at: msg.at })
        return
      case 'error':
        // Errors before the welcome end the attempt; a refused rejoin after a dropped
        // connection (the sky filled up meanwhile) ends it too. Once in, they are informational.
        if (s.status === 'connecting') fail(msg.code)
        else if (s.status === 'reconnecting') fail('DISCONNECTED')
        return
    }
  }

  return {
    ...IDLE,
    error: null,
    errorMessage: null,
    playerName: loadName(),
    mode: 'free' as SkyMode,
    solo: false,
    difficulty: loadDifficulty(),
    raceSetup: loadRaceSetup(),
    room: loadRoom(),
    roomPrivate: loadRoom() !== '',
    killLimit: loadKillLimit(),
    roomState: null,
    roomHost: true,
    setRoomHost: (roomHost) => set({ roomHost }),
    hostGloc: false,
    setHostGloc: (hostGloc) => set({ hostGloc }),
    setRoomGloc: (on) => client?.sendGloc(on),
    giveRoom: (id) => client?.sendOwner(id),
    zoneLeft: null,
    slot: 0,
    raceRoom: null,
    teams: false,
    setTeams: (teams) => set({ teams }),
    domination: false,
    setDomination: (domination) => set({ domination, ...(domination ? { teams: true } : { strike: null, bots: false }) }),
    bots: false,
    setBots: (bots) => set({ bots }),
    botSetup: loadBotSetup(),
    setBotSetup: (botSetup) => {
      set({ botSetup })
      try {
        globalThis.localStorage?.setItem(BOT_SETUP_KEY, JSON.stringify(botSetup))
      } catch {
        // storage blocked: the choice lasts for this visit
      }
    },
    strike: null,
    setStrike: (strike) => set({ strike, ...(strike ? { domination: true, teams: true } : {}) }),
    team: 'red' as Team,
    setTeam: (team) => set({ team }),
    setKillLimit: (killLimit) => {
      set({ killLimit })
      try {
        globalThis.localStorage?.setItem(KILL_LIMIT_KEY, String(killLimit))
      } catch {
        // storage blocked
      }
    },
    setRoomPrivate: (roomPrivate) => set({ roomPrivate }),
    setRoom: (room) => {
      const clean = room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
      set({ room: clean })
      try {
        globalThis.localStorage?.setItem(ROOM_KEY, clean)
      } catch {
        // storage blocked
      }
    },
    setRaceSetup: (setup) => {
      set({ raceSetup: setup })
      try {
        globalThis.localStorage?.setItem(RACE_SETUP_KEY, JSON.stringify(setup))
      } catch {
        // storage blocked: the choice lasts for this visit
      }
    },
    setDifficulty: (difficulty) => {
      set({ difficulty })
      try {
        globalThis.localStorage?.setItem(DIFFICULTY_KEY, difficulty)
      } catch {
        // storage blocked
      }
    },
    battleXp: 0,
    soloMode: (() => {
      try {
        const v = globalThis.localStorage?.getItem(MODE_KEY)
        return (SOLO_MODES as readonly string[]).includes(v ?? '') ? (v as SoloMode) : 'duel'
      } catch {
        return 'duel'
      }
    })(),
    setSoloMode: (soloMode) => {
      set({ soloMode })
      try {
        globalThis.localStorage?.setItem(MODE_KEY, soloMode)
      } catch {
        // storage blocked
      }
    },
    squadSize: (() => {
      try {
        const n = Number(globalThis.localStorage?.getItem(SQUAD_KEY))
        return Number.isFinite(n) && n >= SQUAD_MIN && n <= SQUAD_MAX ? Math.round(n) : 3
      } catch {
        return 3
      }
    })(),
    setSquadSize: (n) => {
      const size = Math.max(SQUAD_MIN, Math.min(SQUAD_MAX, Math.round(n)))
      set({ squadSize: size })
      try {
        globalThis.localStorage?.setItem(SQUAD_KEY, String(size))
      } catch {
        // storage blocked
      }
    },
    repairOnKill: (() => { try { return globalThis.localStorage?.getItem(REPAIR_KEY) === '1' } catch { return false } })(),
    setRepairOnKill: (on) => {
      set({ repairOnKill: on })
      try {
        globalThis.localStorage?.setItem(REPAIR_KEY, on ? '1' : '0')
      } catch {
        // storage blocked
      }
    },
    soloView: null,
    notice: null,
    ejecting: false,
    setMode: (mode, solo = false) => set({ mode, solo: mode === 'dogfight' && solo, ...(mode !== 'dogfight' ? { domination: false, strike: null, bots: false } : {}) }),
    startSoloDogfight: (aircraftId) => startSolo(aircraftId),

    setPlayerName: (playerName) => {
      set({ playerName })
      try {
        globalThis.localStorage?.setItem(NAME_KEY, playerName)
      } catch {
        // storage blocked
      }
    },

    joinSky: (aircraftId) => {
      const bots = get().bots
      const name = cleanName(get().playerName) ?? (bots ? 'Pilot' : null)
      if (!name) return fail('BAD_NAME')
      const wantsRoom = !bots && get().roomPrivate
      const room = wantsRoom ? cleanRoomCode(get().room) : null
      if (wantsRoom && !room) return fail('BAD_ROOM')
      const url = bots ? 'local' : serverUrlOverride === undefined ? multiplayerServerUrl() : serverUrlOverride
      if (!url) return fail('NO_SERVER')
      client?.close()
      stopBots()
      remotePoses.clear()
      welcomed = false
      set({ ...IDLE, status: 'connecting', error: null, errorMessage: null })
      const c = new MultiplayerClient(
        url,
        {
          onMessage: (m) => {
            if (client === c) onMessage(m)
          },
          onReconnecting: () => {
            if (client === c) set({ status: 'reconnecting' })
          },
          onGiveUp: (everOpened) => {
            if (client === c) fail(everOpened ? 'DISCONNECTED' : 'UNREACHABLE')
          },
        },
        bots ? createBotMatch(name).connectPlayer : socketFactory,
      )
      client = c
      battleXpStart()
      const signedIn = useCareerStore.getState().user !== null
      c.start({ name, aircraftId, ...(get().mode !== 'free' ? { mode: get().mode } : {}), ...(get().mode === 'race' ? { race: get().raceSetup } : {}), ...(room ? { room } : {}), ...(room && get().mode === 'dogfight' ? { kills: get().killLimit, ...(get().roomHost ? { host: true, gloc: get().hostGloc } : {}) } : {}), ...(get().mode === 'dogfight' && get().teams ? { teams: true, team: get().team } : {}), ...(get().mode === 'dogfight' && !get().domination && arenaMapId(WORLD_ID) ? { map: arenaMapId(WORLD_ID) } : {}), ...(get().mode === 'dogfight' && get().domination ? { domination: true, dominationMap: currentDominationMap().id, ...(get().strike ? { strike: get().strike! } : {}) } : {}), ...(get().mode === 'dogfight' && !get().domination ? { spawn: { airportId: useGameStore.getState().airportId, runwayEnd: useGameStore.getState().runwayEnd } } : {}), ...(bots ? { getToken: () => Promise.resolve(name) } : signedIn ? { getToken } : {}) })
    },

    leaveSky: () => {
      setFiring(false)
      // Leaving mid-match: whatever kills have not been paid yet are paid now.
      const mine = get().myId ? get().combat?.entries.find((x) => x.id === get().myId) : undefined
      if (solo) creditDogfight(solo.playerKills, solo.aiKills)
      else if (mine) creditDogfight(mine.kills, mine.deaths)
      credited = { kills: 0, deaths: 0, hits: 0 }
      stopSolo()
      stopBots()
      client?.close()
      client = null
      welcomed = false
      remotePoses.clear()
      onlineFlight = { missiles: [], flares: [], at: 0 }
      set({ ...IDLE, solo: false, soloView: null, notice: null, ejecting: false, error: null, errorMessage: null })
    },

    consumeCrash: () => set({ pendingCrash: null, pendingDestruction: false }),
    reportCrash: (crashReason) => set({ crashReason }),
    respawn: () => {
      set({ crashReason: null, pendingCrash: null, pendingDestruction: false })
      useGameStore.getState().restartFlight()
    },
    continueSolo: () => {
      const crashed = get().crashReason !== null
      set({ connectionLost: false, crashReason: null, error: null, errorMessage: null, status: 'idle' })
      // A crashed aircraft never finishes again: start a fresh single-player flight.
      if (crashed) useGameStore.getState().restartFlight()
    },
    setBoardVisible: (boardVisible) => {
      if (get().boardVisible !== boardVisible) set({ boardVisible })
    },
    clearError: () => set((s) => ({ error: null, errorMessage: null, status: s.status === 'error' ? 'idle' : s.status })),
  }
})

/** True while this browser is in the shared sky (including a brief reconnect). */
export function inMultiplayer(): boolean {
  const { status } = useMultiplayerStore.getState()
  return status === 'inSky' || status === 'reconnecting'
}

/** Feed the local battle or upload the pose to the server. */
export function sendLocalPose(pose: LocalPose): void {
  if (solo) {
    solo.setPlayer(pose)
    if (pose.crashed && !solo.winner && !solo.playerEjected && solo.playerHealth > 0) {
      solo.playerCrashed()
      soloEvents([{ type: 'matchEnd', winner: 'ai' }])
    }
    return
  }
  if (client && useMultiplayerStore.getState().status === 'inSky') client.sendPose(pose, now())
}

let fireTimer: ReturnType<typeof setInterval> | null = null

/** Hold the fire key: guns fire about 11 times a second in the dogfight sky; nothing happens anywhere else. */
export function setFiring(on: boolean): void {
  if (!on) {
    if (fireTimer) clearInterval(fireTimer)
    fireTimer = null
    return
  }
  if (fireTimer || useMultiplayerStore.getState().mode !== 'dogfight' || useMultiplayerStore.getState().status !== 'inSky') return
  if (solo) {
    soloFire()
    fireTimer = setInterval(soloFire, 95)
    return
  }
  if (!client) return
  // Online: the server decides what each burst hits; the tracers are drawn here, the same as against the computer.
  const burst = () => {
    if (!client || fxBus.passedOut) return
    client.sendFire()
    emitCombat({ kind: 'gunFire' })
  }
  burst()
  fireTimer = setInterval(burst, 95)
}

/** Race waiting room: say whether you are ready to start. */
export function sendRaceReady(ready: boolean): void {
  client?.sendReady(ready)
}

/** Tell the server this player respawned (restarts its collision grace window). */
export function sendRespawn(): void {
  if (solo) {
    solo.respawnPlayer()
    publishSolo()
    return
  }
  const st = useMultiplayerStore.getState()
  const g = useGameStore.getState()
  client?.sendRespawn(st.mode === 'dogfight' ? { airportId: g.airportId, runwayEnd: g.runwayEnd } : undefined)
}

// ---- Single-player dogfight ---------------------------------------------------------------------------------------------------------

const SOLO_ME = 'me'
const SOLO_AI = 'ai'
const SOLO_FIGHTERS: AircraftId[] = [...FIGHTER_IDS]
let solo: SoloGame | null = null
let soloBandits = 1
let soloTimer: ReturnType<typeof setInterval> | null = null
let soloTick = 0
const SOLO_STEP_MS = 50
/** How far the enemy's radar lock has to build (0 to 1) before you are warned: shared with the HUD's lock warning. */
export const LOCK_WARN = 0.3

/** The id of the n-th bandit in the roster and the poses (the first keeps the single-bandit id). */
const banditId = (i: number): string => (i === 0 ? SOLO_AI : `${SOLO_AI}${i + 1}`)

/** Push the match state to the HUD. */
function publishSolo(): void {
  if (!solo) return
  const bandits = solo.bandits()
  useMultiplayerStore.setState({
    soloView: solo.view(),
    combat: {
      // A duel ends at the first kill (target 1); Multi-Fight has no target (0): the battle goes on until you are shot down; a squadron
      // battle is won by shooting down every bandit in it.
      target: solo.mode === 'multi' ? 0 : solo.mode === 'squad' ? soloBandits : 1,
      winner: solo.winner === 'player' ? SOLO_ME : solo.winner === 'ai' ? SOLO_AI : null,
      entries: [
        { id: SOLO_ME, kills: solo.playerKills, deaths: solo.aiKills, health: solo.playerHealth },
        ...(bandits.length === 1
          ? [{ id: SOLO_AI, kills: solo.aiKills, deaths: solo.playerKills, health: solo.aiHealth }]
          : bandits.map((b, i) => ({ id: banditId(i), kills: i === 0 ? solo!.aiKills : 0, deaths: b.alive ? 0 : 1, health: b.health }))),
      ],
    },
  })
}

const say = (text: string) => useMultiplayerStore.setState({ notice: { text, until: now() + 2500 } })

function soloEvents(events: SoloEvent[]): void {
  if (!solo || events.length === 0) return
  for (const e of events) {
    switch (e.type) {
      case 'hit': {
        const missile = e.weapon === 'missile'
        if (e.by === 'player') {
          emitCombat({ kind: missile ? 'missileHitEnemy' : 'hitEnemy' })
          useMultiplayerStore.setState({ lastHit: { text: e.killed ? 'You shot down the AI' : missile ? 'Missile hit the AI' : 'Hit on the AI', until: now() + 2500 } })
        } else {
          emitCombat({ kind: missile ? 'missileHitMe' : 'hitMe' })
          useMultiplayerStore.setState({ lastHit: { text: e.killed ? 'Your aircraft is destroyed' : missile ? 'Missile hit you' : 'The AI hit you', until: now() + 2500 } })
        }
        break
      }
      case 'explosion':
        if (e.who === 'ai') emitCombat({ kind: 'explosionEnemy', at: e.at })
        else {
          emitCombat({ kind: 'explosionMe', at: e.at })
          useMultiplayerStore.setState({ pendingDestruction: true, pendingCrash: e.penalty > 0 ? `Your aircraft was destroyed with you aboard: ${e.penalty} points lost. Eject next time (hold Backspace) when the integrity is low.` : 'Your aircraft was destroyed by the AI.' })
        }
        break
      case 'launch':
        emitCombat({ kind: e.by === 'player' ? 'launchMine' : 'launchEnemy' })
        break
      case 'flare':
        emitCombat(e.by === 'player' ? { kind: 'flareMine' } : { kind: 'flareEnemy', at: solo.aiPose().p })
        break
      case 'banditSpawn':
        say(`Bandit ${e.n} is on the radar`)
        break
      case 'repaired':
        say('Kill! Aircraft fully repaired')
        break
      case 'inbound':
        say('Missile inbound: drop flares (O) and turn away')
        break
      case 'missileMiss':
        if (e.by === 'player') say('Your missile missed')
        else say('The missile missed you')
        break
      case 'ejected':
        emitCombat({ kind: 'ejected' })
        useMultiplayerStore.setState({ ejecting: false, pendingDestruction: false, pendingCrash: 'Ejected: you left the aircraft safely. Your score is unchanged.' })
        break
      case 'gunFire':
        emitCombat({ kind: 'gunFire' })
        break
      case 'noLock':
        emitCombat({ kind: 'noLock' })
        say(e.reason)
        break
      case 'matchEnd':
        creditDogfight(solo.playerKills, solo.aiKills, e.winner === 'player')
        break
      case 'newMatch':
        break
    }
  }
  // Every kill and death is paid out as it happens (the match may never reach its end).
  creditDogfight(solo.playerKills, solo.aiKills)
  publishSolo()
}

function soloFire(): void {
  if (solo && !fxBus.passedOut) soloEvents(solo.fireGuns())
}

const onlineDogfight = () => useMultiplayerStore.getState().mode === 'dogfight' && useMultiplayerStore.getState().status === 'inSky'

/** Missile (key U): guided with a lock, straight ahead without one. Online the server decides (it knows everyone's lock). */
export function fireMissile(): void {
  const game = useGameStore.getState()
  const match = useMultiplayerStore.getState()
  if (game.paused || game.overlay !== 'none' || game.screen === 'results' || !useTerrainLoad.getState().ready) return
  if (match.pendingCrash || match.crashReason || match.combat?.winner || fxBus.passedOut) return
  if (solo) soloEvents(solo.fireMissile())
  else if (onlineDogfight() && client) {
    const v = useMultiplayerStore.getState().soloView
    // An older game server never sends the weapons state, and would count these frames as junk (and drop the pilot after enough).
    if (!v) return say('This game server has no missiles yet: it needs updating')
    if (v.missiles_left <= 0) return say('No missiles left')
    if (v && v.missileWait > 0) return say(`Missile not ready (${Math.ceil(v.missileWait)} s)`)
    client.sendMissile()
  }
}

/** Flares (key O): a magazine of 15, then a reload. */
export function dropFlares(): void {
  if (fxBus.passedOut) return
  if (solo) soloEvents(solo.dropFlares())
  else if (onlineDogfight() && client) {
    if (!useMultiplayerStore.getState().soloView) return say('This game server has no flares yet: it needs updating')
    client.sendFlare()
  }
}

/** The online missiles and flares, as last sent by the server (moved on by their speed when drawn). */
let onlineFlight: { missiles: InFlightMissile[]; flares: InFlightFlare[]; at: number } = { missiles: [], flares: [], at: 0 }
let armsTicks = 0

let ejectTimer: ReturnType<typeof setTimeout> | null = null
const EJECT_HOLD_MS = 700

/** Hold to eject (Backspace, or the button): a deliberate hold, so it cannot happen by accident. Let go early and nothing happens. */
export function holdEject(on: boolean): void {
  if (!on) {
    if (ejectTimer) clearTimeout(ejectTimer)
    ejectTimer = null
    if (useMultiplayerStore.getState().ejecting) useMultiplayerStore.setState({ ejecting: false })
    return
  }
  if (!solo || ejectTimer || useMultiplayerStore.getState().ejecting) return
  useMultiplayerStore.setState({ ejecting: true })
  ejectTimer = setTimeout(() => {
    ejectTimer = null
    if (solo) soloEvents(solo.eject())
    useMultiplayerStore.setState({ ejecting: false })
  }, EJECT_HOLD_MS)
}

/** The weapons in flight right now (read every frame by the 3D effects); null outside the single-player dogfight. */
export function soloSnapshot(): SoloView | null {
  if (solo) return solo.view()
  const st = useMultiplayerStore.getState()
  if (!st.soloView || st.mode !== 'dogfight') return null
  // Online: the server's picture, carried forward along each missile's flight since it arrived (frames come ten times a second).
  const dt = Math.min(0.3, Math.max(0, (now() - onlineFlight.at) / 1000))
  return {
    ...st.soloView,
    missiles: onlineFlight.missiles.map((m) => ({
      id: m.id,
      owner: m.owner === st.myId ? 'player' : 'ai',
      displayAircraft: st.roster.find((pilot) => pilot.id === m.owner)?.aircraftId,
      pos: { x: m.p.x + m.d.x * m.s * dt, y: m.p.y + m.d.y * m.s * dt, z: m.p.z + m.d.z * m.s * dt },
      dir: m.d,
      decoyed: false,
      guided: m.guided,
    })),
    flares: onlineFlight.flares.map((f) => ({ id: f.id, pos: f.p, age: f.age + dt })),
  }
}

/** The kills and deaths of the current match that the career has already been paid for. */
let credited = { kills: 0, deaths: 0, hits: 0 }

/** Search and Destroy: what this pilot's team has destroyed so far, as the career is paid for it. */
const strikeCredit = (v: StrikeView, team: Team): { difficulty: StrikeDifficulty; minutes: number; hits: number } => ({ difficulty: v.difficulty, minutes: v.minutes, hits: v.done[team].length })

/**
 * Pay the career for the dogfight's new kills and deaths since the last payment (and the win bonus, once). Called as kills happen and
 * when leaving, so quitting mid-match, closing the tab or a dropped connection never loses them. A new match (the counts go back
 * to zero) starts a new tally.
 */
export function creditDogfight(kills: number, deaths: number, won = false, strike?: { difficulty: StrikeDifficulty; minutes: number; hits: number }): void {
  const hits = strike?.hits ?? 0
  if (kills < credited.kills || deaths < credited.deaths || hits < credited.hits) credited = { kills: 0, deaths: 0, hits: 0 }
  const dk = kills - credited.kills
  const dd = deaths - credited.deaths
  const dh = hits - credited.hits
  if (dk <= 0 && dd <= 0 && dh <= 0 && !won) return
  credited = { kills, deaths, hits }
  const outcome = useCareerStore.getState().dogfight({ aircraft: useGameStore.getState().aircraftId, kills: dk, deaths: dd, won, ...(strike ? { strike: { difficulty: strike.difficulty, hits: dh } } : {}), ...(solo || botMatch ? { solo: { difficulty: useMultiplayerStore.getState().difficulty } } : {}) })
  if (solo || botMatch) useMultiplayerStore.setState({ battleXp: useMultiplayerStore.getState().battleXp + outcome.xpGained })
}

// ---- Domination and Search & Destroy against bots ------------------------------------------------------------------------------------

let botMatch: BotMatch | null = null
let botTimer: ReturnType<typeof setInterval> | null = null
let commsId = 0
let commsAt = -Infinity
const COMMS_SHOW_MS = 6000

function battleXpStart(): void {
  useMultiplayerStore.setState({ battleXp: 0 })
}

/** A wingman's radio line on screen for a few seconds; no more than one every second and a half. */
function radio(from: string, text: string): void {
  if (now() - commsAt < 1500) return
  commsAt = now()
  const id = ++commsId
  useMultiplayerStore.setState((s) => ({ comms: [...s.comms, { id, from, text }].slice(-3) }))
  setTimeout(() => useMultiplayerStore.setState((s) => ({ comms: s.comms.filter((c) => c.id !== id) })), COMMS_SHOW_MS)
}

function stopBots(): void {
  if (botTimer) clearInterval(botTimer)
  botTimer = null
  botMatch = null
  commsAt = -Infinity
}

function createBotMatch(playerName: string): BotMatch {
  const st = useMultiplayerStore.getState()
  const match = new BotMatch({
    map: currentDominationMap().id,
    strike: st.strike,
    difficulty: st.difficulty,
    team: st.team,
    playerName,
    bandits: st.botSetup.battle === 'squad' ? st.squadSize : 1,
    wingmen: st.botSetup.wingmen,
    fighters: SOLO_FIGHTERS,
    terrain: getTerrainSampler(),
    rng: Math.random,
    gloc: () => glocRule().on,
    comms: radio,
  })
  botMatch = match
  botTimer = setInterval(() => {
    // Paused (or on any screen but the flight): the whole fight stops, the bots included.
    const gs = useGameStore.getState()
    if (!gs.paused && gs.screen === 'flight' && useMultiplayerStore.getState().status === 'inSky') match.step()
  }, 1000 / SERVER_TICK_HZ)
  return match
}

/** Leave the battle for the single-player dogfight menu (what is owed to the career is paid first). */
export function exitToDogfightMenu(): void {
  const mp = useMultiplayerStore.getState()
  mp.leaveSky()
  // A Domination or Search and Destroy match against bots goes back to its own lobby.
  useMultiplayerStore.getState().setMode('dogfight', !mp.bots)
  useGameStore.getState().goToMultiplayer()
}

function stopSolo(): void {
  holdEject(false)
  if (soloTimer) clearInterval(soloTimer)
  soloTimer = null
  solo = null
}

function startSolo(aircraftId: AircraftId): void {
  client?.close()
  client = null
  stopSolo()
  remotePoses.clear()
  const others = SOLO_FIGHTERS.filter((id) => id !== aircraftId)
  const aiAircraft = others[Math.floor(Math.random() * others.length)]
  const terrain = getTerrainSampler()
  // The bandit starts from another airfield or carrier, not from behind the player.
  const here = useGameStore.getState()
  const mine = getAirport(here.airportId)
  const base = pickAiBase({ playerAirportId: here.airportId, from: mine.center, rng: Math.random })
  const st = useMultiplayerStore.getState()
  const common = { groundAt: (x: number, z: number) => terrain.heightAt(x, z), terrain, rng: Math.random, difficulty: st.difficulty, gloc: () => glocRule().on, autoRestart: false, onDeck: (x: number, z: number) => onCarrierDeck(x, z, 20), base: base ?? undefined }
  const squad = st.soloMode === 'squad'
  // A squadron: the pilot's chosen number of bandits, each in a different fighter where there are enough of them.
  const squadAircraft = squad ? [...others].sort(() => Math.random() - 0.5) : [aiAircraft]
  const game: SoloGame = squad
    ? new SoloSquad({ ...common, count: st.squadSize, aircraft: squadAircraft, repairOnKill: st.repairOnKill })
    : new SoloDogfight({ ...common, aircraft: aiAircraft, mode: st.soloMode, repairOnKill: st.difficulty === 'easy' && st.soloMode === 'multi' && st.repairOnKill })
  soloBandits = squad ? game.bandits().length : 1
  solo = game
  welcomed = true
  useMultiplayerStore.setState({
    ...IDLE,
    battleXp: 0,
    status: 'inSky',
    myId: SOLO_ME,
    mode: 'dogfight',
    solo: true,
    error: null,
    errorMessage: null,
    roster: [
      { id: SOLO_ME, name: 'You', aircraftId },
      ...game.bandits().map((b, i) => ({ id: banditId(i), name: soloBandits > 1 ? `Bandit ${i + 1}` : 'AI Bandit', aircraftId: b.aircraft })),
    ],
  })
  publishSolo()
  if (base) say(`Bandit scrambling from ${base.name}`)
  soloTimer = setInterval(() => {
    // Paused (or on any screen but the flight): the whole fight stops, the AI included.
    const gs = useGameStore.getState()
    if (gs.paused || gs.screen !== 'flight') return
    const events = game.step(SOLO_STEP_MS / 1000)
    const t = now()
    remotePoses.ingest({ t: 'snapshot', time: t, players: game.bandits().map((b, i) => ({ id: banditId(i), ...b.pose })) }, t)
    if (events.length) soloEvents(events)
    else if (soloTick % 5 === 0) publishSolo()
    // The missile warning beeps about twice a second while one is chasing you; short of that, the lock tone
    // warbles once a second while the enemy's radar is locking on (and twice a second once it has the lock).
    if (soloTick % 10 === 0) {
      const v = game.view()
      if (!v.inbound && (v.tracked >= 1 || (v.tracked > LOCK_WARN && soloTick % 20 === 0))) emitCombat({ kind: 'lockTone' })
    }
    soloTick++
  }, SOLO_STEP_MS)
  enterMultiplayerFlight()
}

/** Fly online: Free Flight from the middle of the airport and runway the player picked. */
export function enterMultiplayerFlight(): void {
  const mp = useMultiplayerStore.getState()
  // Domination: each team takes off from its own base.
  if (mp.mode === 'dogfight' && mp.domination) {
    const base = currentDominationMap().bases[mp.team]
    useGameStore.getState().selectAirport(base.airportId, base.runwayEnd)
  }
  // A race: every aircraft takes off from the runway the room was made for, whatever airport this pilot had picked.
  if (mp.mode === 'race') {
    const setup = normaliseRaceSetup(mp.raceRoom ?? mp.raceSetup)
    // A friend's room may be racing on another map: load it, and join the room again from there.
    if (setup && !AIRPORTS.some((a) => a.id === setup.airportId)) {
      return switchToMap(arenaOfAirport(setup.airportId) ?? 'main', { go: true, aircraftId: useGameStore.getState().aircraftId, airportId: setup.airportId })
    }
    if (setup) useGameStore.getState().selectAirport(setup.airportId, setup.runwayEnd)
  }
  useGameStore.getState().startFlight('freeFlight')
}

// Leaving the flight for any other screen (main menu, ...) leaves the sky.
useGameStore.subscribe((s, prev) => {
  if (s.screen === prev.screen || s.screen === 'multiplayer' || s.screen === 'flight' || s.screen === 'results') return
  const mp = useMultiplayerStore.getState()
  if (mp.status !== 'idle' && mp.status !== 'error') mp.leaveSky()
  else if (mp.connectionLost) useMultiplayerStore.setState({ connectionLost: false, crashReason: null })
})

/** Dogfight: whether another pilot starts from this runway (either end), so a respawn there would be refused. */
export function runwayTakenByOther(airportId: string, runwayEnd: string): boolean {
  const { roster, myId } = useMultiplayerStore.getState()
  // The arena maps' few runways are shared.
  if (arenaMapId(WORLD_ID)) return false
  const key = runwayKey(airportId, runwayEnd)
  return key !== null && roster.some((p) => p.id !== myId && p.spawn && runwayKey(p.spawn.airportId, p.spawn.runwayEnd) === key)
}
