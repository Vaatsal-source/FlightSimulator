/**
 * FlySim multiplayer sky server (one shared world): `npm run server`.
 *
 * Env:
 *   PORT             listen port (default 8787)
 *   ALLOWED_ORIGINS  comma-separated page origins allowed to connect; `*` matches any run of
 *                    host characters, e.g. https://flysim-*.vercel.app. Unset = any (set it in production)
 *   TRUST_PROXY      "1" to take the client IP from X-Forwarded-For (only behind a proxy that appends it)
 *   NEON_AUTH_BASE_URL  the Neon Auth URL (https://ep-....neonauth.../neondb/auth): sign-in tokens are checked against its keys
 *   DATABASE_URL     Postgres (Neon) connection string: accounts, progress and league scores are kept there and survive redeploys
 *   DATA_DIR         without a database: where accounts are kept as a JSON file (data/players.json); unset = in memory only
 *
 * GET /healthz answers 200 for host health checks; everything else is the WebSocket.
 */

import { createServer, type Server } from 'node:http'
import { isIP } from 'node:net'
import { WebSocketServer, type WebSocket } from 'ws'
import { DOMINATION_MAP_IDS, type DominationMapId } from '../src/game/domination'
import type { ArenaMapId } from '../src/game/dogfightMaps'
import { strikeKey, type StrikeSetup } from '../src/game/searchDestroy'
import { normaliseRaceSetup } from '../src/game/races'
import { encode, MAX_MESSAGE_BYTES, SERVER_TICK_HZ } from '../src/net/protocol'
import { createApi } from './api'
import { FileStore, MemoryStore, NameTakenError, type PlayerStore } from './store'
import { PgStore } from './pgStore'
import { installDnsFallback } from './dnsFallback'
import { SkyServer, type ClientHandle, type Connection } from './SkyServer'
import { neonVerifier, type Authenticate } from './neonAuth'
import { DEFAULT_RACE_SETUP, parseClientMessage, type RaceSetup, type SkyMode } from '../src/net/protocol'

const PORT = Number(process.env.PORT ?? 8787)
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const TRUST_PROXY = process.env.TRUST_PROXY === '1'
const HEARTBEAT_MS = 15_000
const MAX_CONNECTIONS = 2_000
const MAX_CONNECTIONS_PER_IP = 16
/** A client this far behind on reading its snapshots is dropped instead of buffering forever. */
const MAX_BUFFERED_BYTES = 256 * 1024
/** Private rooms alive at once, and how long an empty one is kept (a pilot who reloads the page can come back). */
const MAX_PRIVATE_ROOMS = 200
const PRIVATE_ROOM_GRACE_MS = 60_000

/**
 * The key the rate limits count by. Behind a trusted proxy, the address the
 * proxy appended (the RIGHTMOST X-Forwarded-For entry; anything left of it is
 * client-supplied). IPv6 is grouped by /64, since one host usually owns a /64.
 */
export function clientKey(remoteAddress: string | undefined, forwardedFor: string | undefined, trustProxy: boolean): string {
  const forwarded = trustProxy ? (forwardedFor ?? '').split(',').pop()?.trim() : undefined
  let ip = forwarded && isIP(forwarded) ? forwarded : (remoteAddress ?? '')
  if (ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4) ip = ip.slice(7)
  if (isIP(ip) !== 6) return isIP(ip) === 4 ? ip : 'unknown'
  const [head, tail = ''] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/**
 * Whether a page origin may connect. Patterns are exact origins, or contain `*`
 * standing for one or more host-name characters (letters, digits, hyphens, dots),
 * so `https://flysim-*.vercel.app` covers every Vercel preview but not other sites.
 */
export function originAllowed(origin: string | undefined, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return true
  if (!origin) return false
  return patterns.some((p) => {
    if (!p.includes('*')) return p === origin
    const re = p
      .split('*')
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[a-z0-9.-]+')
    return new RegExp(`^${re}$`, 'i').test(origin)
  })
}

/**
 * The three skies (free flight, Reno race, dogfight) behind one socket address: the first frame, the hello, says which one the connection
 * joins. Frames before it are dropped.
 */
export class SkyHub {
  readonly skies: Record<SkyMode, SkyServer>
  /** Tokens checked a moment ago (by the connection that sent them), so the sky can look the name up without waiting. */
  private readonly verified = new Map<string, string>()
  /** Tokens that are valid but whose pilot name another account holds. */
  private readonly refused = new Set<string>()

  constructor(private readonly authenticate: Authenticate, private readonly storeName?: (id: string, name: string) => string, nameReserved?: (name: string) => boolean) {
    const verify = (token: string) => this.verified.get(token) ?? null
    const tokenRefused = (token: string) => this.refused.has(token)
    this.skies = {
      free: new SkyServer({ mode: 'free', verifyToken: verify, tokenRefused, nameReserved }),
      race: new SkyServer({ mode: 'race', verifyToken: verify, tokenRefused, nameReserved }),
      // The public dogfight has no kill limit: it is one running leaderboard. Private rooms get the limit their creator chose.
      dogfight: new SkyServer({ mode: 'dogfight', killTarget: 0, verifyToken: verify, tokenRefused, nameReserved }),
    }
    this.makeRaceRoom = (race) => new SkyServer({ mode: 'race', race, verifyToken: verify, tokenRefused, nameReserved })
    this.teamSky = new SkyServer({ mode: 'dogfight', teams: true, killTarget: 0, verifyToken: verify, tokenRefused, nameReserved })
    const mk = (domination: DominationMapId) => new SkyServer({ mode: 'dogfight', domination, verifyToken: verify, tokenRefused, nameReserved })
    this.dominationSkies = Object.fromEntries(DOMINATION_MAP_IDS.map((id) => [id, mk(id)])) as Record<DominationMapId, SkyServer>
    this.makeStrikeRoom = (domination, strike) => new SkyServer({ mode: 'dogfight', domination, strike, verifyToken: verify, tokenRefused, nameReserved })
    this.makeArenaRoom = (teams) => new SkyServer({ mode: 'dogfight', teams, sharedRunways: true, killTarget: 0, verifyToken: verify, tokenRefused, nameReserved })
    this.makePrivateRoom = (mode, race, killTarget, teams, domination, strike, map) => new SkyServer({ mode, ...(map ? { sharedRunways: true } : {}), ...(strike ? { strike } : {}), ...(race ? { race } : {}), ...(killTarget !== undefined ? { killTarget } : {}), ...(teams ? { teams: true } : {}), ...(domination ? { domination } : {}), hosted: true, verifyToken: verify, tokenRefused, nameReserved })
  }

  /** The other race rooms (a mode and a difficulty each), made when the first pilot asks for one; the default room is skies.race. */
  private readonly raceRooms = new Map<string, { sky: SkyServer; emptySince: number | null }>()
  private readonly makeRaceRoom: (race: RaceSetup) => SkyServer
  /** The public teamed dogfight (two teams, no kill limit). */
  private readonly teamSky: SkyServer
  /** The public Domination skies, one for each map. */
  private readonly dominationSkies: Record<DominationMapId, SkyServer>
  /** Public Search and Destroy rooms: one for each map, difficulty and length, made when the first pilot asks for it. */
  private readonly strikeRooms = new Map<string, { sky: SkyServer; emptySince: number | null }>()
  private readonly makeStrikeRoom: (domination: DominationMapId, strike: StrikeSetup) => SkyServer
  private readonly makeArenaRoom: (teams: boolean) => SkyServer
  private readonly makePrivateRoom: (mode: SkyMode, race?: RaceSetup, killTarget?: number, teams?: boolean, domination?: DominationMapId, strike?: StrikeSetup, map?: ArenaMapId) => SkyServer

  /** The public dogfights on the arena maps (free for all and teamed), made when the first pilot asks for one. */
  private readonly arenaSkies = new Map<string, SkyServer>()

  private arenaSky(map: ArenaMapId, teams: boolean): SkyServer {
    const key = `${map}${teams ? '+teams' : ''}`
    let sky = this.arenaSkies.get(key)
    if (!sky) this.arenaSkies.set(key, (sky = this.makeArenaRoom(teams)))
    return sky
  }

  private strikeSky(map: DominationMapId, setup: StrikeSetup): SkyServer {
    const key = `${map}:${strikeKey(setup)}`
    let entry = this.strikeRooms.get(key)
    if (!entry) this.strikeRooms.set(key, (entry = { sky: this.makeStrikeRoom(map, setup), emptySince: null }))
    return entry.sky
  }

  /** Private rooms, made when the first pilot with a code arrives and dropped a minute after the last one leaves. */
  private readonly privateRooms = new Map<string, { sky: SkyServer; emptySince: number | null }>()

  private privateSky(mode: SkyMode, race: RaceSetup | undefined, room: string, kills?: number, teams = false, domination?: DominationMapId, strike?: StrikeSetup, map?: ArenaMapId): SkyServer | null {
    // The code alone names a private room: a pilot who types it joins that room whatever setup they had chosen (the creator's counts).
    const key = `${mode}${domination ? `${strike ? '+strike-' : '+dom-'}${domination}` : teams ? '+teams' : ''}${map ? `@${map}` : ''}:${room}`
    let entry = this.privateRooms.get(key)
    if (!entry) {
      if (this.privateRooms.size >= MAX_PRIVATE_ROOMS) return null
      entry = { sky: this.makePrivateRoom(mode, mode === 'race' ? race ?? DEFAULT_RACE_SETUP : undefined, mode === 'dogfight' ? kills : undefined, mode === 'dogfight' && teams, mode === 'dogfight' ? domination : undefined, mode === 'dogfight' && domination ? strike : undefined, mode === 'dogfight' ? map : undefined), emptySince: null }
      this.privateRooms.set(key, entry)
    }
    return entry.sky
  }

  /** Public race rooms are told apart by everything the creator chose: mode, difficulty, length and the runway the race starts from. */
  private raceSky(race: RaceSetup | undefined): SkyServer {
    const def = normaliseRaceSetup(DEFAULT_RACE_SETUP)!
    const same = (a: RaceSetup, b: RaceSetup) => a.mode === b.mode && a.difficulty === b.difficulty && a.length === b.length && a.airportId === b.airportId && a.runwayEnd === b.runwayEnd
    if (!race || same(race, def)) return this.skies.race
    const key = `${race.mode}:${race.difficulty}:${race.length}:${race.airportId}:${race.runwayEnd}`
    let entry = this.raceRooms.get(key)
    if (!entry) this.raceRooms.set(key, (entry = { sky: this.makeRaceRoom(race), emptySince: null }))
    return entry.sky
  }

  get playerCount(): number {
    let rooms = 0
    for (const r of this.raceRooms.values()) rooms += r.sky.playerCount
    for (const r of this.strikeRooms.values()) rooms += r.sky.playerCount
    for (const r of this.privateRooms.values()) rooms += r.sky.playerCount
    return this.skies.free.playerCount + this.skies.race.playerCount + this.skies.dogfight.playerCount + this.teamSky.playerCount + [...this.arenaSkies.values()].reduce((n, s) => n + s.playerCount, 0) + Object.values(this.dominationSkies).reduce((n, s) => n + s.playerCount, 0) + rooms
  }

  connect(conn: Connection, ip: string): ClientHandle {
    let target: ClientHandle | null = null
    let token: string | null = null
    // Frames are handled one at a time, so a hello waiting for its token check keeps the frames behind it in order.
    let chain: Promise<void> = Promise.resolve()
    return {
      onMessage: (raw) => {
        chain = chain.then(async () => {
          if (!target) {
            const msg = parseClientMessage(raw)
            const mode: SkyMode = msg?.t === 'hello' ? (msg.mode ?? 'free') : 'free'
            if (msg?.t === 'hello' && msg.token) {
              const who = await this.authenticate(msg.token)
              if (who) {
                token = msg.token
                try {
                  this.verified.set(token, this.storeName ? this.storeName(who.id, who.username) : who.username)
                } catch (e) {
                  if (!(e instanceof NameTakenError)) throw e
                  this.refused.add(token)
                }
              }
            }
            // A frame that is not a hello still goes to a sky, which answers or counts it as a bad message.
            const room = msg?.t === 'hello' ? msg.room : undefined
            // A race starts from a runway: a setup naming an airport that is not there, or a ship, is refused.
            let race = msg?.t === 'hello' ? msg.race : undefined
            if (mode === 'race' && race) {
              race = normaliseRaceSetup(race) ?? undefined
              if (!race) {
                conn.send(encode({ t: 'error', code: 'BAD_MESSAGE', message: 'A race starts from an airport runway' }))
                conn.close()
                return
              }
            }
            const map = msg?.t === 'hello' && mode === 'dogfight' ? msg.map : undefined
            const sky = room ? this.privateSky(mode, race, room, msg?.t === 'hello' ? msg.kills : undefined, msg?.t === 'hello' && msg.teams === true, msg?.t === 'hello' && msg.domination === true ? (msg.dominationMap ?? 'land') : undefined, msg?.t === 'hello' ? msg.strike : undefined, map) : map ? this.arenaSky(map, msg?.t === 'hello' && msg.teams === true) : mode === 'dogfight' && msg?.t === 'hello' && msg.domination === true && msg.strike ? this.strikeSky(msg.dominationMap ?? 'land', msg.strike) : mode === 'race' ? this.raceSky(race) : mode === 'dogfight' && msg?.t === 'hello' && msg.domination === true ? this.dominationSkies[msg.dominationMap ?? 'land'] : mode === 'dogfight' && msg?.t === 'hello' && msg.teams === true ? this.teamSky : this.skies[mode]
            if (!sky) {
              conn.send(encode({ t: 'error', code: 'SERVER_FULL', message: 'Too many private rooms right now' }))
              conn.close()
              return
            }
            target = sky.connect(conn, ip)
          }
          target.onMessage(raw)
        })
      },
      onClose: () => {
        chain = chain.then(() => {
          if (token) {
            this.verified.delete(token)
            this.refused.delete(token)
          }
          target?.onClose()
        })
      },
    }
  }

  tick(): void {
    for (const sky of Object.values(this.skies)) sky.tick()
    this.teamSky.tick()
    for (const sky of this.arenaSkies.values()) sky.tick()
    for (const sky of Object.values(this.dominationSkies)) sky.tick()
    const nowMs = Date.now()
    for (const [key, entry] of this.strikeRooms) {
      entry.sky.tick()
      if (entry.sky.playerCount > 0) entry.emptySince = null
      else if (entry.emptySince === null) entry.emptySince = nowMs
      else if (nowMs - entry.emptySince > PRIVATE_ROOM_GRACE_MS) this.strikeRooms.delete(key)
    }
    for (const [key, entry] of this.raceRooms) {
      entry.sky.tick()
      if (entry.sky.playerCount > 0) entry.emptySince = null
      else if (entry.emptySince === null) entry.emptySince = nowMs
      else if (nowMs - entry.emptySince > PRIVATE_ROOM_GRACE_MS) this.raceRooms.delete(key)
    }
    const now = Date.now()
    for (const [key, entry] of this.privateRooms) {
      entry.sky.tick()
      if (entry.sky.playerCount > 0) entry.emptySince = null
      else if (entry.emptySince === null) entry.emptySince = now
      else if (now - entry.emptySince > PRIVATE_ROOM_GRACE_MS) this.privateRooms.delete(key)
    }
  }
}

export interface ServerOptions {
  store?: PlayerStore
  /** Checks sign-in tokens; default: Neon Auth from NEON_AUTH_BASE_URL (nobody can sign in when that is unset). */
  authenticate?: Authenticate
}

export function startServer(port = PORT, options: ServerOptions = {}): {
  http: Server
  wss: WebSocketServer
  sky: SkyHub
  store: PlayerStore
  stop: () => Promise<void>
} {
  const dataDir = process.env.DATA_DIR
  const store = options.store ?? (dataDir ? new FileStore(`${dataDir}/players.json`) : new MemoryStore())
  const authBase = process.env.NEON_AUTH_BASE_URL
  const authenticate: Authenticate = options.authenticate ?? (authBase ? neonVerifier(authBase) : async () => null)
  const sky = new SkyHub(authenticate, (id, name) => store.ensureAccount(id, name).username, (name) => !store.nameAvailable(name))
  const api = createApi({
    store,
    authenticate,
    originAllowed: (origin) => originAllowed(origin, ALLOWED_ORIGINS) || origin === undefined,
    clientKey: (req) => {
      const forwarded = req.headers['x-forwarded-for']
      return clientKey(req.socket.remoteAddress, Array.isArray(forwarded) ? forwarded.join(',') : forwarded, TRUST_PROXY)
    },
  })
  const http = createServer((req, res) => {
    if (api(req, res)) return
    const ok = req.method === 'GET' && (req.url === '/healthz' || req.url === '/')
    res.writeHead(ok ? 200 : 404, { 'content-type': 'text/plain' })
    res.end(ok ? 'ok' : 'not found')
  })
  const wss = new WebSocketServer({
    server: http,
    maxPayload: MAX_MESSAGE_BYTES,
    verifyClient: ({ origin }: { origin: string }) => originAllowed(origin, ALLOWED_ORIGINS),
  })
  http.listen(port)
  const alive = new WeakMap<WebSocket, boolean>()
  const perIp = new Map<string, number>()

  wss.on('connection', (ws, req) => {
    const forwarded = req.headers['x-forwarded-for']
    const ip = clientKey(req.socket.remoteAddress, Array.isArray(forwarded) ? forwarded.join(',') : forwarded, TRUST_PROXY)
    const count = perIp.get(ip) ?? 0
    if (wss.clients.size > MAX_CONNECTIONS || count >= MAX_CONNECTIONS_PER_IP) {
      ws.close(1013, 'Server busy')
      return
    }
    perIp.set(ip, count + 1)
    const client = sky.connect(
      {
        send: (d) => {
          if (ws.readyState !== ws.OPEN) return
          if (ws.bufferedAmount > MAX_BUFFERED_BYTES) ws.terminate()
          else ws.send(d)
        },
        close: () => ws.close(),
      },
      ip,
    )
    alive.set(ws, true)
    ws.on('pong', () => alive.set(ws, true))
    ws.on('message', (data, isBinary) => {
      if (isBinary) return
      client.onMessage(data.toString())
    })
    ws.on('close', () => {
      client.onClose()
      const n = (perIp.get(ip) ?? 1) - 1
      if (n <= 0) perIp.delete(ip)
      else perIp.set(ip, n)
    })
    ws.on('error', () => ws.terminate())
  })

  const tick = setInterval(() => {
    try {
      sky.tick()
    } catch (err) {
      console.error('tick failed', err)
    }
  }, 1000 / SERVER_TICK_HZ)
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate()
        continue
      }
      alive.set(ws, false)
      ws.ping()
    }
  }, HEARTBEAT_MS)

  const stop = () =>
    new Promise<void>((resolve) => {
      clearInterval(tick)
      clearInterval(heartbeat)
      if (store instanceof FileStore) store.flush()
      if (store instanceof PgStore) void store.flush()
      for (const ws of wss.clients) ws.terminate()
      wss.close(() => http.close(() => resolve()))
    })
  return { http, wss, sky, store, stop }
}

// Run when executed directly (not when imported by tests).
if (process.argv[1] && /server[\\/]index\.ts$/.test(process.argv[1])) {
  void main()
}

async function main(): Promise<void> {
  installDnsFallback()
  if (ALLOWED_ORIGINS.length === 0 && process.env.NODE_ENV === 'production') {
    console.warn('ALLOWED_ORIGINS is not set: any website can connect to this server.')
  }
  if (!process.env.NEON_AUTH_BASE_URL) console.warn('NEON_AUTH_BASE_URL is not set: nobody can sign in (the race and the dogfight stay closed).')
  let store: PlayerStore | undefined
  const url = process.env.DATABASE_URL
  if (url) {
    const { Pool } = await import('pg')
    const pool = new Pool({ connectionString: url, ssl: /sslmode=disable/.test(url) ? false : { rejectUnauthorized: true }, max: 4 })
    store = await PgStore.open(pool)
    console.log('Accounts and progress are stored in Postgres.')
    // A redeploy stops the server with SIGTERM: write what is pending first.
    const stop = () => void (store as PgStore).close().finally(() => process.exit(0))
    process.once('SIGTERM', stop)
    process.once('SIGINT', stop)
  } else if (!process.env.DATA_DIR) {
    console.warn('Neither DATABASE_URL nor DATA_DIR is set: accounts and progress are kept in memory and lost on a restart.')
  }
  const { http } = startServer(PORT, store ? { store } : {})
  http.on('listening', () => console.log(`FlySim sky server listening on ws://localhost:${PORT}`))
}
