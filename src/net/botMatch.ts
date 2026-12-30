/**
 * Single-player Domination and Search & Destroy. The match is the real online server (server/SkyServer.ts) running inside the page:
 * the pilot's client talks to it through a loopback socket and every AI pilot is another connection to it, so capture, targets,
 * missiles, respawns and winning are the same rules as online. The bots fly the same flight model as the player. No React, no network.
 */

import { SkyServer } from '../../server/SkyServer'
import type { AircraftId } from '../config/aircraftCatalog'
import { pickAiBase } from '../game/dogfightBase'
import { getDominationMap, type DominationMap, type DominationMapId } from '../game/domination'
import { controlAuthority, newGState, stepG, type GState } from '../game/gloc'
import { strikeTargets, targetCentre, type StrikeSetup, type StrikeTarget, type StrikeView } from '../game/searchDestroy'
import { AircraftPhysics } from '../simulation/AircraftPhysics'
import type { TerrainSampler, Vec3 } from '../simulation/types'
import { AiPilot } from './aiPilot'
import type { SocketLike } from './client'
import { encode, parseServerMessage, PROTOCOL_VERSION, SERVER_TICK_HZ, type ClientMessage, type DominationView, type PoseData, type ServerMessage, type Team } from './protocol'
import { forwardOf, orientationFor, SKILLS, type Difficulty, type Skill } from './soloDogfight'

/** A duel is one bandit; a squadron is several at once. Wingmen fly on the pilot's side (0 = the pilot is alone). */
export interface BotSetup {
  battle: 'duel' | 'squad'
  wingmen: number
}
export const WINGMEN_MAX = 5

export interface BotMatchOptions {
  map: DominationMapId
  strike: StrikeSetup | null
  difficulty: Difficulty
  team: Team
  playerName: string
  bandits: number
  wingmen: number
  /** The aircraft the bots fly, picked from for each of them. */
  fighters: readonly AircraftId[]
  terrain: TerrainSampler
  rng(): number
  gloc(): boolean
  /** A line of radio from a wingman (text only). */
  comms(from: string, text: string): void
}

const DEG = Math.PI / 180
const TICK_S = 1 / SERVER_TICK_HZ
const RESPAWN_S = 6
const ROLL_ACCEL = 7
const LIFTOFF_SPEED = 82
const GROUND_HEIGHT = 2.4
/** How close an enemy has to be before a bot leaves the objective to fight it (m). */
const ENGAGE_M = 4500
const DEFEND_M = 3200
const GUN_RANGE_M = 900
/** Seconds a bot waits after its team destroys a target before it goes for another: how hard the enemy races you. */
const STRIKE_PAUSE_S: Record<Difficulty, number> = { easy: 50, normal: 28, hard: 12 }

const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z)
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const norm = (v: Vec3): Vec3 => {
  const l = len(v) || 1
  return { x: v.x / l, y: v.y / l, z: v.z / l }
}
const angleBetween = (a: Vec3, b: Vec3) => Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / ((len(a) || 1) * (len(b) || 1)))))

interface Peer {
  id: string
  name: string
  team: Team
}

/** What a bot knows of the match, shared by all of them. */
interface Shared {
  peers: Map<string, Peer>
  /** Where everyone is, by id (crashed aircraft are not listed). */
  poses: Map<string, PoseData>
  domination: DominationView | null
  strike: StrikeView | null
}

class Bot {
  id = ''
  private readonly handle: { onMessage(raw: string): void; onClose(): void }
  private readonly pilot: AiPilot
  private phys: AircraftPhysics | null = null
  private g: GState = newGState()
  private throttle = 1
  private phase: 'parked' | 'rolling' | 'climbing' | 'air' | 'dead' = 'parked'
  private t = 0
  private pos: Vec3 = { x: 0, y: 0, z: 0 }
  private dir: Vec3 = { x: 0, y: 0, z: -1 }
  private speed = 0
  private health = 100
  private warnedHit = false
  private fireWait = 0
  private missileWait = 0
  private flareWait = 0
  private inboundFor = 0
  private missiles: number
  private flares: number
  private lock = 0
  private inbound = false
  private strikeWait: number
  private egress = 0
  private chosen = ''
  private engaged = ''
  private engagedSaidAt = -Infinity
  private age = 0
  private seq = 0

  constructor(
    server: SkyServer,
    private readonly shared: Shared,
    private readonly opts: BotMatchOptions,
    private readonly map: DominationMap,
    readonly name: string,
    readonly team: Team,
    readonly skill: Skill,
    readonly wingman: boolean,
    /** Its place in its team, 0 up: spreads the bots out. */
    private readonly slot: number,
    aircraftId: AircraftId,
    private readonly aircraft = aircraftId,
  ) {
    this.pilot = new AiPilot(skill.pilot, opts.rng)
    this.missiles = skill.missiles
    this.flares = skill.flares
    this.strikeWait = wingman ? STRIKE_PAUSE_S[opts.difficulty] : STRIKE_PAUSE_S[opts.difficulty] * 0.5
    this.handle = server.connect({ send: (raw) => this.receive(raw), close: () => {} }, 'local')
    this.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId, mode: 'dogfight', token: name, domination: true, dominationMap: opts.map, ...(opts.strike ? { strike: opts.strike } : {}), teams: true, team })
    this.park()
  }

  private send(msg: ClientMessage): void {
    this.handle.onMessage(encode(msg))
  }

  private say(text: string): void {
    if (this.wingman) this.opts.comms(this.name, text)
  }

  private receive(raw: string): void {
    const msg = parseServerMessage(raw)
    if (!msg) return
    if (msg.t === 'welcome') this.id = msg.id
    else if (msg.t === 'arms') {
      this.lock = msg.lock
      this.inbound = msg.inbound
    } else if (msg.t === 'hit') {
      if (msg.target === this.id) {
        this.health = msg.health
        if (msg.killed) this.die('I\'m going down!')
        else if (this.health <= 40 && !this.warnedHit) {
          this.warnedHit = true
          this.say(`I'm hit, integrity ${Math.round(this.health)}%.`)
        }
      } else if (msg.by === this.id && msg.killed) this.say(`Splash ${this.shared.peers.get(msg.target)?.name ?? 'one'}!`)
    } else if (msg.t === 'collision' && (msg.a === this.id || msg.b === this.id)) this.die('Collision! I\'m out.')
  }

  private die(line: string): void {
    if (this.phase === 'dead') return
    this.phase = 'dead'
    this.t = RESPAWN_S
    this.phys = null
    this.say(line)
  }

  /** At the team's base, lined up behind one another, waiting a moment before rolling. */
  private park(): void {
    const base = this.map.bases[this.team]
    const airports = this.map.airports.filter((a) => a.id === base.airportId)
    const at = pickAiBase({ playerAirportId: '', from: { x: 0, z: 0 }, rng: this.opts.rng, airports })
    const a = airports[0]
    const heading = ((at?.headingDeg ?? 0) * Math.PI) / 180
    this.dir = { x: Math.sin(heading), y: 0, z: -Math.cos(heading) }
    const side = (this.slot % 2 === 0 ? 1 : -1) * 14
    const x = (at?.x ?? a.center.x) - this.dir.z * side
    const z = (at?.z ?? a.center.z) + this.dir.x * side
    this.pos = { x, y: this.opts.terrain.heightAt(x, z) + GROUND_HEIGHT, z }
    this.speed = 0
    this.phase = 'parked'
    this.t = 3 + this.slot * 3
    this.health = 100
    this.warnedHit = false
    this.g = newGState()
    this.missiles = this.skill.missiles
    this.flares = this.skill.flares
    this.inbound = false
    this.lock = 0
  }

  step(dt: number): void {
    this.age += dt
    this.fireWait -= dt
    this.missileWait -= dt
    this.flareWait -= dt
    this.strikeWait -= dt
    this.egress -= dt
    if (this.phase === 'dead') {
      this.t -= dt
      if (this.t <= 0) {
        this.send({ t: 'respawn' })
        this.park()
        this.say('Back in the fight.')
      }
      return
    }
    if (this.phase === 'air') this.fly(dt)
    else this.takeOff(dt)
    // fly() may have found the ground.
    this.sendPose((this.phase as string) === 'dead')
  }

  private sendPose(crashed: boolean): void {
    const st = this.phys?.state
    const p = st ? st.position : this.pos
    const q = st ? st.orientation : orientationFor(this.dir, 0)
    const v = st ? st.velocity : { x: this.dir.x * this.speed, y: this.dir.y * this.speed, z: this.dir.z * this.speed }
    this.send({ t: 'pose', seq: this.seq++, p: { ...p }, q: { ...q }, v: { ...v }, onGround: this.phase === 'parked' || this.phase === 'rolling', crashed })
  }

  private takeOff(dt: number): void {
    if (this.phase === 'parked') {
      this.t -= dt
      if (this.t <= 0) this.phase = 'rolling'
      return
    }
    const ground = this.opts.terrain.heightAt(this.pos.x, this.pos.z)
    if (this.phase === 'rolling') {
      this.speed = Math.min(90, this.speed + ROLL_ACCEL * dt)
      this.pos = { x: this.pos.x + this.dir.x * this.speed * dt, y: ground + GROUND_HEIGHT, z: this.pos.z + this.dir.z * this.speed * dt }
      if (this.speed >= LIFTOFF_SPEED) this.phase = 'climbing'
      return
    }
    this.dir = norm({ x: this.dir.x, y: this.dir.y + (0.25 - this.dir.y) * Math.min(1, dt * 0.9), z: this.dir.z })
    this.speed = Math.min(170, this.speed + 4 * dt)
    this.pos = { x: this.pos.x + this.dir.x * this.speed * dt, y: this.pos.y + this.dir.y * this.speed * dt, z: this.pos.z + this.dir.z * this.speed * dt }
    if (this.pos.y - ground > 450) {
      this.phase = 'air'
      this.phys = new AircraftPhysics({
        terrain: this.opts.terrain,
        aircraft: this.aircraft,
        spawn: { position: { ...this.pos }, headingDeg: (Math.atan2(this.dir.x, -this.dir.z) * 180) / Math.PI, pitchDeg: 14, airspeed: 170, throttle: 1, flaps: 0, onGround: false, gearUp: true },
      })
    }
  }

  /** The nearest enemy in the air within reach. */
  private enemy(): { id: string; pose: PoseData; dist: number } | null {
    let best: { id: string; pose: PoseData; dist: number } | null = null
    for (const [id, pose] of this.shared.poses) {
      const peer = this.shared.peers.get(id)
      if (!peer || peer.team === this.team || pose.onGround) continue
      const dist = len(sub(pose.p, this.pos))
      if (dist < (this.opts.strike ? ENGAGE_M : DEFEND_M) && (!best || dist < best.dist)) best = { id, pose, dist }
    }
    return best
  }

  /** The target on this team's list this bot goes for: the bots of a team take different ones. */
  private target(): StrikeTarget | null {
    if (!this.opts.strike) return null
    const done = new Set(this.shared.strike?.done[this.team] ?? [])
    const left = strikeTargets(this.opts.map).filter((t) => !done.has(t.id))
    // Once chosen, a target stays chosen until it is destroyed: otherwise the choice flickers as the bot flies.
    const chosen = left.find((t) => t.id === this.chosen)
    if (chosen) return chosen
    left.sort((a, b) => Math.hypot(a.x - this.pos.x, a.z - this.pos.z) - Math.hypot(b.x - this.pos.x, b.z - this.pos.z))
    const next = left[this.slot % Math.max(1, left.length)] ?? null
    this.chosen = next?.id ?? ''
    return next
  }

  /** A point on a circle of `radius` round (x, z), a little ahead of where the bot is on it. */
  private orbit(x: number, z: number, y: number, radius: number): Vec3 {
    const a = Math.atan2(this.pos.z - z, this.pos.x - x) + 0.7
    return sub({ x: x + Math.cos(a) * radius, y, z: z + Math.sin(a) * radius }, this.pos)
  }

  private fly(dt: number): void {
    const ph = this.phys!
    const foe = this.enemy()
    const target = this.strikeWait <= 0 && this.egress <= 0 ? this.target() : null
    // A target run is finished before a distant enemy is turned on.
    const attacking = target !== null && (!foe || foe.dist > 2000)
    let want: Vec3
    let speed = 220
    // How low the pilot lets itself go (m): lower on a target run.
    let floor = 450
    if (attacking) {
      const centre = targetCentre(target)
      const to = sub(centre, this.pos)
      const flat = Math.hypot(to.x, to.z)
      if (flat > 2800) want = { x: to.x, y: centre.y + 900 - this.pos.y, z: to.z }
      else {
        want = to
        floor = 150
        speed = 180
        const off = angleBetween(to, this.dir)
        const range = len(to)
        if (off < 7 * DEG && range < 2200 && this.fireWait <= 0) {
          this.send({ t: 'fire' })
          this.fireWait = this.skill.fireInterval
        }
        // Past it, or too close to turn onto it: open out and come round again.
        if (flat < 600 || (flat < 1500 && off > 60 * DEG)) this.egress = 9
      }
    } else if (foe) {
      if (this.engaged !== foe.id && this.age - this.engagedSaidAt > 45) {
        this.engaged = foe.id
        this.engagedSaidAt = this.age
        this.say(`Tally ${this.shared.peers.get(foe.id)?.name}, engaging.`)
      }
      const to = sub(foe.pose.p, this.pos)
      // Lead the target while closing; with guns in range point straight at it.
      const lead = foe.dist > GUN_RANGE_M ? Math.min(1.2, foe.dist / 900) : 0.1
      want = { x: to.x + foe.pose.v.x * lead, y: to.y + foe.pose.v.y * lead, z: to.z + foe.pose.v.z * lead }
      speed = Math.max(160, Math.min(250, len(foe.pose.v) * Math.max(0.95, Math.min(1.15, 0.95 + (foe.dist - 800) / 3500))))
      if (foe.dist < GUN_RANGE_M && angleBetween(to, this.dir) < this.skill.coneDeg * DEG && this.fireWait <= 0 && this.g.phase !== 'out') {
        this.fireWait = this.skill.fireInterval
        if (this.opts.rng() < this.skill.hitScale) this.send({ t: 'fire' })
      }
      if (this.lock >= 1 && foe.dist > 1200 && this.missileWait <= 0 && this.missiles > 0 && this.g.phase !== 'out') this.launch()
    } else {
      const site = this.shared.domination?.sites.find((s) => s.active)
      const airport = site && this.map.airports.find((a) => a.id === site.id)
      if (airport) want = this.orbit(airport.center.x, airport.center.z, airport.elevation + 700 + this.slot * 90, 1500)
      else {
        const next = this.target()
        want = next ? this.orbit(next.x, next.z, next.y + 1100, 3200) : this.orbit(0, 0, 1500, 6000)
      }
    }

    // Flares for a missile on its tail, after a moment to notice it.
    this.inboundFor = this.inbound ? this.inboundFor + dt : 0
    if (this.inboundFor >= this.skill.reaction && this.flares > 0 && this.flareWait <= 0 && this.g.phase !== 'out') {
      this.flares--
      this.flareWait = 2.5
      for (let i = 0; i < 3; i++) this.send({ t: 'flare' })
    }

    const look = (k: number) => this.opts.terrain.heightAt(this.pos.x + this.dir.x * this.speed * k, this.pos.z + this.dir.z * this.speed * k)
    const ground = Math.max(this.opts.terrain.heightAt(this.pos.x, this.pos.z), look(3), look(6))
    const cmd = this.pilot.command(ph.state, norm(want), speed * this.skill.speedScale, ground, dt, floor)
    const gloc = this.opts.gloc()
    if (!gloc) this.g = newGState()
    const k = controlAuthority(this.g)
    if (k >= 1) this.throttle = cmd.throttle
    const pitch = gloc && this.g.strain >= this.skill.gEase ? Math.min(cmd.pitch, 0.2) : cmd.pitch
    ph.setControls({ pitch: pitch * k, roll: cmd.roll * k, yaw: cmd.yaw * k, throttle: this.throttle + (cmd.throttle - this.throttle) * k })
    for (let i = 0, n = Math.max(1, Math.round(dt / ph.fixedDt)); i < n; i++) ph.step()
    const st = ph.state
    if (gloc) stepG(this.g, st.gForce, dt, this.opts.rng)
    this.pos = { ...st.position }
    this.dir = forwardOf(st.orientation)
    this.speed = st.airspeed
    if (st.crashed) {
      this.phase = 'dead'
      this.t = RESPAWN_S
      this.say('I\'m going down!')
    }
  }

  private launch(): void {
    this.missiles--
    this.missileWait = this.skill.missileWait
    this.send({ t: 'missile' })
  }

  /** The bot's team has one more target down: hold off before the next run. */
  targetDown(): void {
    this.strikeWait = STRIKE_PAUSE_S[this.opts.difficulty]
  }

  /** A crashed aircraft's last pose has been sent once; nothing more until it respawns. */
  get flying(): boolean {
    return this.phase !== 'dead'
  }
}

export class BotMatch {
  private readonly server: SkyServer
  private readonly bots: Bot[] = []
  private readonly map: DominationMap
  private readonly shared: Shared = { peers: new Map(), poses: new Map(), domination: null, strike: null }
  private clock = 0
  /** The player's loopback socket. */
  private socket: SocketLike | null = null
  private playerId = ''
  private over = 0
  private warnedSixAt = -Infinity
  private warnedMissileAt = -Infinity
  private foeDown = 0
  private won = false

  constructor(private readonly opts: BotMatchOptions) {
    this.map = getDominationMap(opts.map)
    const wingmen = Math.max(0, Math.min(WINGMEN_MAX, opts.wingmen))
    const enemy: Team = opts.team === 'red' ? 'blue' : 'red'
    const skill = SKILLS[opts.difficulty]
    const names = new Map<string, { team: Team; wingman: boolean }>()
    this.server = new SkyServer({
      mode: 'dogfight',
      domination: opts.map,
      ...(opts.strike ? { strike: opts.strike } : {}),
      now: () => this.clock,
      joinLimit: 1000,
      messageRateLimit: 200,
      verifyToken: (token) => token,
      // Only the enemy is handicapped by the difficulty: the player and the wingmen hit as hard as ever.
      damageScale: (victim, shooter) => (names.get(shooter)?.team === enemy && victim === opts.playerName ? skill.damageScale : 1),
      // A bot's aim is steady to within its own cone, not the pixel a mouse can manage.
      gunSpread: (shooter) => {
        const bot = names.get(shooter)
        return bot ? Math.tan((bot.wingman ? SKILLS.normal : skill).coneDeg * DEG) : 0
      },
      friendlyCollisions: false,
    })
    const pick = () => opts.fighters[Math.floor(opts.rng() * opts.fighters.length)]
    const add = (name: string, team: Team, s: Skill, wingman: boolean, slot: number) => {
      names.set(name, { team, wingman })
      this.bots.push(new Bot(this.server, this.shared, opts, this.map, name, team, s, wingman, slot, pick()))
    }
    for (let i = 0; i < wingmen; i++) add(`Viper ${i + 2}`, opts.team, SKILLS.normal, true, i + 1)
    for (let i = 0; i < opts.bandits; i++) add(`Bandit ${i + 1}`, enemy, skill, false, i)
  }

  /** The socket the pilot's client connects through: what it sends goes straight to the local server. */
  connectPlayer = (): SocketLike => {
    let handle: { onMessage(raw: string): void; onClose(): void } | null = null
    let open = true
    const socket: SocketLike = {
      get readyState() {
        return open ? 1 : 3
      },
      send: (data) => handle?.onMessage(data),
      close: () => {
        open = false
        handle?.onClose()
      },
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
    }
    this.socket = socket
    handle = this.server.connect({ send: (raw) => this.toPlayer(raw), close: socket.close }, 'local')
    // Like a real socket, it opens after the caller has set its handlers.
    queueMicrotask(() => socket.onopen?.({}))
    return socket
  }

  private toPlayer(raw: string): void {
    const msg = parseServerMessage(raw)
    if (msg) this.listen(msg)
    queueMicrotask(() => this.socket?.onmessage?.({ data: raw }))
  }

  /** The match as the player is told it is what the bots go by too. */
  private listen(msg: ServerMessage): void {
    const { shared, opts } = this
    if (msg.t === 'welcome') this.playerId = msg.id
    else if (msg.t === 'roster') {
      shared.peers = new Map(msg.players.map((p) => [p.id, { id: p.id, name: p.name, team: p.team ?? 'red' }]))
    } else if (msg.t === 'combat') {
      const before = shared.domination?.sites
      const down = shared.strike?.done[opts.team].length ?? 0
      shared.domination = msg.domination ?? shared.domination
      shared.strike = msg.strike ?? shared.strike
      const now = msg.strike?.done[opts.team].length ?? 0
      if (now > down) {
        for (const b of this.bots) if (b.team === opts.team) b.targetDown()
        this.radio(`Target down, ${msg.strike!.total - now} to go.`)
      }
      const foeDown = msg.strike?.done[opts.team === 'red' ? 'blue' : 'red'].length ?? 0
      if (foeDown > this.foeDown) for (const b of this.bots) if (b.team !== opts.team) b.targetDown()
      this.foeDown = foeDown
      for (const site of msg.domination?.sites ?? []) {
        const was = before?.find((s) => s.id === site.id)
        const name = this.map.airports.find((a) => a.id === site.id)?.name ?? site.id
        if (site.owner && was && !was.owner) this.radio(site.owner === opts.team ? `We hold ${name}!` : `They have taken ${name}.`)
        else if (site.active && !was?.active) this.radio(`${name} is live, moving in.`)
      }
      if (msg.winner) this.won = true
    } else if (msg.t === 'hit' && msg.killed && msg.by === this.playerId) this.radio('Good kill, Lead!')
    else if (msg.t === 'arms' && msg.inbound && this.clock - this.warnedMissileAt > 12_000) {
      this.warnedMissileAt = this.clock
      this.radio('Missile on you, Lead! Flares!')
    }
  }

  /** A line from the first wingman still flying. */
  private radio(text: string): void {
    const who = this.bots.find((b) => b.wingman && b.flying)
    if (who) this.opts.comms(who.name, text)
  }

  /** One server tick: the bots move, then the server judges. The match stops shortly after it is won. */
  step(): void {
    if (this.over > 2) return
    this.clock += 1000 / SERVER_TICK_HZ
    if (this.won) this.over += TICK_S
    else for (const bot of this.bots) bot.step(TICK_S)
    const poses = this.server.poses()
    this.shared.poses = new Map(poses.map((p) => [p.id, p.pose]))
    this.server.tick()
    this.watchSix()
  }

  /** An enemy sitting behind the player, close: a wingman calls it. */
  private watchSix(): void {
    const me = this.shared.poses.get(this.playerId)
    if (!me || me.onGround || this.clock - this.warnedSixAt < 20_000) return
    const nose = forwardOf(me.q)
    for (const [id, pose] of this.shared.poses) {
      if (this.shared.peers.get(id)?.team === this.opts.team) continue
      const to = sub(pose.p, me.p)
      if (len(to) < 1000 && angleBetween(to, nose) > 140 * DEG) {
        this.warnedSixAt = this.clock
        this.radio('Break! Bandit on your six!')
        return
      }
    }
  }
}
