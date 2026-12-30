import { beforeEach, describe, expect, it } from 'vitest'
import { DOGFIGHT_KILL_TARGET, DOGFIGHT_RESPAWN_GRACE_S, encode, GUN_DAMAGE, parseServerMessage, PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '../../src/net/protocol'
import { renoRace } from '../../src/game/races'
import { getAirport } from '../../src/config/airports'
import { CAPTURE_S, getDominationMap, POINTS_TO_WIN, sitesOf } from '../../src/game/domination'
import { strikeTargets, TARGET_COUNT } from '../../src/game/searchDestroy'
import { SkyHub } from '../index'
import { NameTakenError } from '../store'
import { SkyServer, type ClientHandle } from '../SkyServer'

let clock = 0

class Fake {
  inbox: ServerMessage[] = []
  handle: ClientHandle
  constructor(connect: (c: { send(d: string): void; close(): void }) => ClientHandle) {
    this.handle = connect({
      send: (d) => {
        const m = parseServerMessage(d)
        if (!m) throw new Error(`invalid server message ${d}`)
        this.inbox.push(m)
      },
      close: () => {},
    })
  }
  send(m: ClientMessage) {
    this.handle.onMessage(encode(m))
  }
  last<T extends ServerMessage['t']>(t: T) {
    return [...this.inbox].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined
  }
  get id() {
    return this.last('welcome')!.id
  }
  pose(x: number, y: number, z: number, q = { x: 0, y: 0, z: 0, w: 1 }) {
    this.send({ t: 'pose', seq: 1, p: { x, y, z }, q, v: { x: 0, y: 0, z: -200 }, onGround: false, crashed: false })
  }
}

const verify = (t: string) => (t.startsWith('tok-') ? t.slice(4) : null)

function server(mode: 'race' | 'dogfight' | 'free') {
  return new SkyServer({ now: () => clock, mode, verifyToken: verify })
}

function join(s: SkyServer, name: string, aircraftId: 'f22' | 'f18' | 'trainer' = 'f22', token: string | null = `tok-${name}`) {
  const f = new Fake((c) => s.connect(c, `10.0.0.${name.length}`))
  f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId, ...(token ? { token } : {}) })
  return f
}

beforeEach(() => {
  clock = 100_000
})

describe('auth and aircraft rules', () => {
  it('race and dogfight need a valid token; free flight does not', () => {
    for (const mode of ['race', 'dogfight'] as const) {
      const s = server(mode)
      const f = join(s, 'Ace', 'f22', null)
      expect(f.last('error')?.code).toBe('AUTH_REQUIRED')
      expect(f.last('welcome')).toBeUndefined()
    }
    const free = server('free')
    expect(join(free, 'Ace', 'trainer', null).last('welcome')).toBeDefined()
  })

  it('dogfights are for fighters only; the account name replaces the typed one', () => {
    const s = server('dogfight')
    expect(join(s, 'Ace', 'trainer').last('error')?.code).toBe('WRONG_AIRCRAFT')
    const ok = join(s, 'Maverick', 'f22')
    expect(ok.last('roster')?.players[0].name).toBe('Maverick')
  })
})

describe('dogfight', () => {
  function duel() {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit')
    clock += 4000 // past the spawn grace
    // Ace at the origin pointing north (-z); Bandit 400 m dead ahead, same height.
    a.pose(0, 3000, 0)
    b.pose(0, 3000, -400)
    s.tick()
    return { s, a, b }
  }

  it('a burst along the nose hits and takes health, then kills', () => {
    const { s, a, b } = duel()
    a.send({ t: 'fire' })
    const hit = a.last('hit')!
    expect(hit).toMatchObject({ by: a.id, target: b.id, health: 100 - GUN_DAMAGE, killed: false })
    for (let i = 0; i < 20 && !a.inbox.some((m) => m.t === 'hit' && m.killed); i++) {
      clock += 100
      a.pose(0, 3000, 0)
      b.pose(0, 3000, -400)
      s.tick()
      a.send({ t: 'fire' })
    }
    const kill = a.inbox.find((m) => m.t === 'hit' && m.killed)
    expect(kill).toBeDefined()
    s.tick()
    const combat = a.last('combat')!
    expect(combat.entries.find((e) => e.id === a.id)?.kills).toBe(1)
    expect(combat.entries.find((e) => e.id === b.id)?.deaths).toBe(1)
  })

  it('misses when the target is off the nose or out of range', () => {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit')
    clock += 4000
    a.pose(0, 3000, 0)
    b.pose(900, 3000, -400)
    s.tick()
    a.send({ t: 'fire' })
    expect(a.last('hit')).toBeUndefined()
    b.pose(0, 3000, -2500)
    s.tick()
    clock += 200
    a.send({ t: 'fire' })
    expect(a.last('hit')).toBeUndefined()
  })

  it('first to the kill target wins the match', () => {
    const { s, a, b } = duel()
    let winner: string | null = null
    for (let k = 0; k < DOGFIGHT_KILL_TARGET && !winner; k++) {
      for (let i = 0; i < 12; i++) {
        clock += 100
        a.pose(0, 3000, 0)
        b.pose(0, 3000, -400)
        s.tick()
        a.send({ t: 'fire' })
      }
      // The victim respawns for the next round (past the spawn-grace window).
      b.send({ t: 'respawn' })
      clock += (DOGFIGHT_RESPAWN_GRACE_S + 1) * 1000
      winner = a.last('combat')?.winner ?? null
    }
    expect(winner).toBe(a.id)
  })
})

/** Every pilot says ready and the count-down runs out: the round is racing. */
function readyUp(s: SkyServer, ...pilots: Fake[]): void {
  for (const f of pilots) f.send({ t: 'ready', ready: true })
  clock += 100
  s.tick()
  clock += 5200
  s.tick()
}

describe('race', () => {
  it('waits in the room until every pilot is ready, and a pilot who joins later holds the count-down', () => {
    const s = server('race')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit', 'f18')
    clock += 4000
    s.tick()
    expect(a.last('race')!.phase).toBe('waiting')
    a.send({ t: 'ready', ready: true })
    clock += 100
    s.tick()
    // One of two is ready: still waiting.
    expect(a.last('race')!.phase).toBe('waiting')
    b.send({ t: 'ready', ready: true })
    clock += 100
    s.tick()
    expect(a.last('race')!.phase).toBe('countdown')
    // A third pilot arrives during the count-down: it goes back to waiting until they are ready too.
    const c = join(s, 'Cadet', 'f18')
    clock += 100
    s.tick()
    expect(a.last('race')!.phase).toBe('waiting')
    c.send({ t: 'ready', ready: true })
    clock += 100
    s.tick()
    clock += 5200
    s.tick()
    expect(a.last('race')!.phase).toBe('racing')
    // Nobody can join once the race has started.
    const d = join(s, 'Dropin', 'f18')
    expect(d.last('error')?.code).toBe('RACE_STARTED')
    expect(d.last('welcome')).toBeUndefined()
  })

  it('ends the round when the top three are in, and ranks the rest by how far they got', () => {
    const s = server('race')
    const names = ['Ace', 'Bandit', 'Cora', 'Dax']
    const pilots = names.map((n, i) => join(s, n, i % 2 ? 'f18' : 'f22'))
    clock += 4000
    const gates = renoRace('trainer', 'central', 3).race!.gates
    const y = getAirport('central').elevation + 80
    pilots.forEach((f, i) => f.pose(300 * i, y, 0))
    s.tick()
    readyUp(s, ...pilots)
    const flyAll = (f: Fake, start: { x: number; z: number }, only = gates.length) => {
      let at = start
      for (const g of gates.slice(0, only)) {
        const d = Math.hypot(g.x - at.x, g.z - at.z)
        const n = Math.ceil(d / 70)
        for (let i = 1; i <= n; i++) {
          f.pose(at.x + ((g.x - at.x) * i) / n, y, at.z + ((g.z - at.z) * i) / n)
          clock += 100
          s.tick()
        }
        at = { x: g.x, z: g.z }
      }
    }
    // Dax gets through two gates; the other three finish.
    flyAll(pilots[3], { x: 900, z: 0 }, 2)
    flyAll(pilots[0], { x: 0, z: 0 })
    flyAll(pilots[1], { x: 300, z: 0 })
    let race = pilots[0].last('race')!
    expect(race.entries.filter((e) => e.place !== null)).toHaveLength(2)
    flyAll(pilots[2], { x: 600, z: 0 })
    race = pilots[0].last('race')!
    const place = (i: number) => race.entries.find((e) => e.id === pilots[i].id)!
    expect([place(0).place, place(1).place, place(2).place]).toEqual([1, 2, 3])
    // The fourth pilot is ranked automatically, with no race time.
    expect(place(3)).toMatchObject({ place: 4, timeMs: null })
    // The final standings stay up for a while, then the room waits for everyone to be ready again.
    clock += 11_000
    s.tick()
    expect(pilots[0].last('race')!.phase).toBe('waiting')
  })

  it('does not count gates before the race has started', () => {
    const s = server('race')
    const a = join(s, 'Ace')
    clock += 4000
    const g = renoRace('trainer', 'central', 3).race!.gates[0]
    a.pose(g.x, getAirport('central').elevation + 60, g.z)
    s.tick()
    expect(a.last('race')?.entries[0].gate ?? 0).toBe(0)
  })

  it('flying the gates in order finishes first place; a second pilot is second', () => {
    const s = server('race')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit', 'f18')
    clock += 4000
    const gates = renoRace('trainer', 'central', 3).race!.gates
    const y = getAirport('central').elevation + 80
    // Fly to each gate in steps small enough not to look like a teleport.
    const flyAll = (f: Fake, start = { x: 0, z: 0 }) => {
      let at = start
      for (const g of gates) {
        const d = Math.hypot(g.x - at.x, g.z - at.z)
        const n = Math.ceil(d / 70)
        for (let i = 1; i <= n; i++) {
          f.pose(at.x + ((g.x - at.x) * i) / n, y, at.z + ((g.z - at.z) * i) / n)
          clock += 100
          s.tick()
        }
        at = { x: g.x, z: g.z }
      }
    }
    // Take off first so each pilot's clock starts.
    a.pose(0, y, 0)
    b.pose(300, y, 0)
    s.tick()
    readyUp(s, a, b)
    flyAll(a)
    const race = a.last('race')!
    expect(race.entries.find((e) => e.id === a.id)).toMatchObject({ place: 1 })
    flyAll(b, { x: 300, z: 0 })
    expect(b.last('race')!.entries.find((e) => e.id === b.id)).toMatchObject({ place: 2 })
  })

  it('a gate flown too high does not count', () => {
    const s = server('race')
    const a = join(s, 'Ace')
    clock += 4000
    const g = renoRace('trainer', 'central', 3).race!.gates[0]
    a.pose(g.x, getAirport('central').elevation + 2000, g.z)
    s.tick()
    readyUp(s, a)
    a.pose(g.x, getAirport('central').elevation + 2000, g.z)
    s.tick()
    expect(a.last('race')?.entries[0].gate ?? 0).toBe(0)
  })
})

describe('hub', () => {
  it('routes a connection by the mode in its hello, checking its token first', async () => {
    const hub = new SkyHub(async (t) => (t === 'good' ? { id: 'u1', username: 'Maverick' } : null))
    const f = new Fake((c) => hub.connect(c, '1.1.1.1'))
    f.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'Ace', aircraftId: 'f22', mode: 'dogfight' })
    await new Promise((r) => setTimeout(r, 10))
    expect(f.last('error')?.code).toBe('AUTH_REQUIRED')
    const signedIn = new Fake((c) => hub.connect(c, '1.1.1.3'))
    signedIn.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'x', aircraftId: 'f22', mode: 'dogfight', token: 'good' })
    await new Promise((r) => setTimeout(r, 10))
    expect(signedIn.last('roster')?.players[0].name).toBe('Maverick')
    const g = new Fake((c) => hub.connect(c, '1.1.1.2'))
    g.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'Bob', aircraftId: 'trainer' })
    await new Promise((r) => setTimeout(r, 10))
    expect(g.last('welcome')).toBeDefined()
    expect(hub.skies.free.playerCount).toBe(1)
  })
})

describe('the arena maps in the other modes', () => {
  it('takes a race from an arena airfield, and Domination and Search & Destroy on the new maps', async () => {
    const hub = new SkyHub(async (t) => ({ id: t, username: t }))
    let n = 0
    const fly = async (extra: Partial<Extract<ClientMessage, { t: 'hello' }>>) => {
      const f = new Fake((c) => hub.connect(c, `4.4.4.${++n}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'x', aircraftId: 'f22', mode: 'dogfight', token: `q${n}`, ...extra })
      await new Promise((r) => setTimeout(r, 10))
      return f
    }
    const race = { difficulty: 'normal', length: 'normal', mode: 'ranked', airportId: 'redrock', runwayEnd: '36' } as const
    const r = await fly({ mode: 'race', race })
    expect([r.last('error'), r.last('welcome')?.race?.airportId]).toEqual([undefined, 'redrock'])
    for (const dominationMap of ['desert', 'country', 'battlefield', 'snow', 'red', 'island'] as const) {
      expect((await fly({ domination: true, dominationMap })).last('welcome'), dominationMap).toBeDefined()
      expect((await fly({ domination: true, dominationMap, strike: { difficulty: 'medium', minutes: 10 } })).last('welcome'), dominationMap).toBeDefined()
    }
  })
})

describe('dogfight maps', () => {
  it('keeps each map in its own sky, free for all and teamed, and shares the arena runways', async () => {
    const hub = new SkyHub(async (t) => ({ id: t, username: t }))
    let n = 0
    const fly = async (extra: Partial<Extract<ClientMessage, { t: 'hello' }>>) => {
      const f = new Fake((c) => hub.connect(c, `3.3.3.${++n}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'x', aircraftId: 'f22', mode: 'dogfight', token: `p${n}`, ...extra })
      await new Promise((r) => setTimeout(r, 10))
      return f.last('roster')?.players.map((p) => p.name)
    }
    const spawn = { airportId: 'palmyra', runwayEnd: '36' }
    expect(await fly({})).toEqual(['p1'])
    expect(await fly({ map: 'desert', spawn })).toEqual(['p2'])
    expect(await fly({ map: 'desert', spawn })).toEqual(['p2', 'p3'])
    expect(await fly({ map: 'country' })).toEqual(['p4'])
    expect(await fly({ map: 'desert', teams: true })).toEqual(['p5'])
    // Creating a room on an arena map, then joining it: the arena's own runway is accepted both times.
    expect(await fly({ map: 'desert', room: 'ABCD', spawn, host: true })).toEqual(['p6'])
    expect(await fly({ map: 'desert', room: 'ABCD', spawn })).toEqual(['p6', 'p7'])
    expect(await fly({ room: 'ABCD' })).toEqual(['p8'])
    expect(hub.playerCount).toBe(8)
  })
})

describe('one pilot per name', () => {
  it('refuses a second pilot with the same name in a sky, whatever the case', () => {
    const s = server('free')
    expect(join(s, 'Ace', 'trainer', null).last('welcome')).toBeDefined()
    expect(join(s, 'ACE', 'trainer', null).last('error')?.code).toBe('NAME_TAKEN')
  })

  it('keeps guests off registered names, and refuses a token whose name another account holds', async () => {
    const taken = new Set(['maverick'])
    const hub = new SkyHub(
      async (t) => (t === 'copy' ? { id: 'u2', username: 'Maverick' } : null),
      () => {
        throw new NameTakenError('Maverick')
      },
      (n) => taken.has(n.trim().toLowerCase()),
    )
    const guest = new Fake((c) => hub.connect(c, '2.2.2.1'))
    guest.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'maverick', aircraftId: 'trainer' })
    const copy = new Fake((c) => hub.connect(c, '2.2.2.2'))
    copy.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'x', aircraftId: 'f22', mode: 'dogfight', token: 'copy' })
    await new Promise((r) => setTimeout(r, 10))
    expect(guest.last('error')?.code).toBe('NAME_TAKEN')
    expect(copy.last('error')?.code).toBe('NAME_TAKEN')
  })
})

describe('online missiles, flares and locks', () => {
  function sky(distance: number) {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit')
    clock += 4000 // past the spawn grace
    const step = (n: number) => {
      for (let i = 0; i < n; i++) {
        clock += 50
        a.pose(0, 3000, 0)
        b.pose(0, 3000, -distance)
        s.tick()
      }
    }
    step(1)
    return { s, a, b, step }
  }

  it('builds a lock on the aircraft on your nose, and warns that pilot they are being locked', () => {
    const { a, b, step } = sky(2000)
    step(30) // 1.5 s: more than the second a lock takes
    expect(a.last('arms')?.lock).toBe(1)
    expect(a.last('arms')?.target).toBe(b.id)
    expect(b.last('arms')?.tracked).toBe(1)
    expect(a.last('arms')?.missiles).toBe(4)
  })

  it('a missile fired with a lock homes in and hits for missile damage; everyone sees it in the air', () => {
    const { a, b, step } = sky(2000)
    step(30)
    a.send({ t: 'missile' })
    expect(a.last('launch')).toEqual({ t: 'launch', by: a.id, target: b.id })
    // Not ready again straight away: one missile in the air, three left.
    a.send({ t: 'missile' })
    step(2)
    expect(b.last('weapons')?.missiles.length).toBe(1)
    expect(b.last('arms')?.inbound).toBe(true)
    expect(a.last('arms')?.missiles).toBe(3)
    step(160)
    const hit = b.last('hit')
    expect(hit?.weapon).toBe('missile')
    expect(hit?.health).toBe(55)
  })

  it('flares come out one at a time from a magazine of 15, then reload', () => {
    const { b, step } = sky(2000)
    for (let i = 0; i < 20; i++) {
      b.send({ t: 'flare' })
      step(2)
    }
    expect(b.inbox.filter((m) => m.t === 'flare').length).toBe(15)
    expect(b.last('arms')?.flares).toBe(0)
    expect(b.last('arms')?.flareWait).toBeGreaterThan(15)
  })

  it('no lock and no missile from the ground', () => {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    join(s, 'Bandit')
    clock += 4000
    a.send({ t: 'pose', seq: 1, p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, onGround: true, crashed: false })
    a.send({ t: 'missile' })
    s.tick()
    expect(a.last('launch')).toBeUndefined()
  })
})

describe('dogfight rules: crashes, runways and rooms', () => {
  const spawn = (airportId: string, runwayEnd: string) => ({ airportId, runwayEnd })
  const joinAt = (s: SkyServer, name: string, at: { airportId: string; runwayEnd: string }) => {
    const f = new Fake((c) => s.connect(c, `10.0.0.${name.length}`))
    f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'f22', token: `tok-${name}`, spawn: at })
    return f
  }

  it('restarts the whole room lock pause when a third pilot respawns', () => {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit')
    const c = join(s, 'Third')
    const refresh = () => {
      a.pose(0, 1000, 0)
      b.pose(0, 1000, -2500)
      s.tick()
      s.tick()
      return a.last('arms')?.lock
    }
    clock += 4000
    expect(refresh()).toBeGreaterThan(0)
    c.send({ t: 'respawn' })
    expect(refresh()).toBe(0)
    clock += 10000
    c.send({ t: 'respawn' })
    clock += 14999
    expect(refresh()).toBe(0)
    clock += 2
    expect(refresh()).toBeGreaterThan(0)
  })

  it('a crash counts once towards the kill limit', () => {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit')
    clock += 4000
    a.pose(0, 1000, 0)
    b.pose(0, 1000, -400)
    b.send({ t: 'pose', seq: 2, p: { x: 0, y: 0, z: -400 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: -50, z: 0 }, onGround: true, crashed: true })
    s.tick()
    const combat = a.last('combat')!
    expect(combat.winner).toBeNull()
    expect(combat.entries.find((e) => e.id === a.id)!.kills).toBe(1)
    expect(combat.entries.find((e) => e.id === b.id)!.deaths).toBe(1)
  })

  it('alone in the sky a crash decides nothing', () => {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    clock += 4000
    a.send({ t: 'pose', seq: 1, p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, onGround: true, crashed: true })
    s.tick()
    expect(a.last('combat')?.winner ?? null).toBeNull()
  })

  it('two pilots may share an airport but not a runway (either end of it)', () => {
    const s = server('dogfight')
    const a = joinAt(s, 'Ace', spawn('central', '12'))
    expect(a.last('welcome')).toBeDefined()
    const sameEnd = joinAt(s, 'Bandit', spawn('central', '12'))
    expect(sameEnd.last('error')?.code).toBe('RUNWAY_TAKEN')
    const otherEnd = joinAt(s, 'Cobra', spawn('central', '30'))
    expect(otherEnd.last('error')?.code).toBe('RUNWAY_TAKEN')
    const other = joinAt(s, 'Dingo', spawn('harbor', '09'))
    expect(other.last('welcome') ?? other.last('error')).toBeDefined()
  })

  it('private rooms keep pilots apart: same code meets, different code or the public room does not', async () => {
    const hub = new SkyHub(async () => null)
    const free = (name: string, room?: string) => {
      const f = new Fake((c) => hub.connect(c, `2.2.2.${name.length}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'trainer', ...(room ? { room } : {}) })
      return f
    }
    const a = free('Ace', 'ABCD12')
    const b = free('Bob', 'abcd12')
    const c = free('Cy', 'ZZZZ99')
    const d = free('Dee')
    await new Promise((r) => setTimeout(r, 10))
    expect(a.last('roster')!.players.map((p) => p.name).sort()).toEqual(['Ace', 'Bob'])
    expect(b.last('roster')!.players).toHaveLength(2)
    expect(c.last('roster')!.players.map((p) => p.name)).toEqual(['Cy'])
    expect(d.last('roster')!.players.map((p) => p.name)).toEqual(['Dee'])
    expect(hub.playerCount).toBe(4)
  })

  it('a respawn may move to another runway, but not onto one another pilot starts from', () => {
    const s = server('dogfight')
    const a = joinAt(s, 'Ace', spawn('central', '12'))
    const b = joinAt(s, 'Bandit', spawn('harbor', '09'))
    b.send({ t: 'respawn', spawn: spawn('central', '30') })
    expect(b.last('error')?.code).toBe('RUNWAY_TAKEN')
    a.send({ t: 'respawn', spawn: spawn('central', '12') })
    expect(a.last('error')).toBeUndefined()
    expect(a.last('roster')!.players.find((p) => p.name === 'Ace')!.spawn).toEqual(spawn('central', '12'))
  })

  it('a pilot who respawns after dying in a dogfight is untouchable for 15 s, the first spawn only for 3 s', () => {
    const s = server('dogfight')
    const a = join(s, 'Ace')
    const b = join(s, 'Bandit')
    clock += 4000
    // Shoot Bandit down (not a crash, so the match goes on).
    for (let i = 0; i < 12; i++) {
      clock += 100
      a.pose(0, 3000, 0)
      b.pose(0, 3000, -400)
      s.tick()
      a.send({ t: 'fire' })
    }
    const hitsBefore = a.inbox.filter((m) => m.t === 'hit').length
    b.send({ t: 'respawn' })
    clock += 4000 // past the old 3 s grace, inside the new 15 s
    for (let i = 0; i < 6; i++) {
      clock += 100
      a.pose(0, 3000, 0)
      b.pose(0, 3000, -400)
      s.tick()
      a.send({ t: 'fire' })
    }
    expect(a.inbox.filter((m) => m.t === 'hit').length).toBe(hitsBefore)
    clock += 12_000 // 16 s after the respawn
    for (let i = 0; i < 4; i++) {
      clock += 100
      a.pose(0, 3000, 0)
      b.pose(0, 3000, -400)
      s.tick()
      a.send({ t: 'fire' })
    }
    expect(a.inbox.filter((m) => m.t === 'hit').length).toBeGreaterThan(hitsBefore)
  })

  it('the public dogfight has no kill limit, a private room uses the limit its creator chose', async () => {
    const hub = new SkyHub(async (t) => ({ id: t, username: t }))
    const pilot = (name: string, extra: Record<string, unknown>) => {
      const f = new Fake((c) => hub.connect(c, `3.3.3.${name.length}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'f22', mode: 'dogfight', token: name, ...extra } as ClientMessage)
      return f
    }
    const a = pilot('Ace', {})
    const b = pilot('Bandit', {})
    const c = pilot('Cora', { room: 'ROOM77', kills: 2 })
    const d = pilot('Dax', { room: 'ROOM77', kills: 40 }) // joins the existing room: its own limit is ignored
    await new Promise((r) => setTimeout(r, 20))
    expect(c.last('welcome')).toBeDefined()
    expect(d.last('welcome')).toBeDefined()
    for (let i = 0; i < 80; i++) hub.tick() // a couple of seconds of ticks: the combat table goes out
    expect(a.inbox.map((m) => m.t).join(',')).toContain('combat')
    expect(a.last('combat')?.target).toBe(0)
    expect(c.last('combat')?.target).toBe(2)
    expect(d.last('combat')?.target).toBe(2)
    void b
  })

  it('teamed dogfight: pilots are put on teams, teammates cannot hurt each other, and team kills add up', () => {
    const s = new SkyServer({ now: () => clock, mode: 'dogfight', teams: true, killTarget: 0, verifyToken: verify })
    const hello = (name: string, team?: 'red' | 'blue') => {
      const f = new Fake((c) => s.connect(c, `10.0.1.${name.length}${name.charCodeAt(0)}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'f22', token: `tok-${name}`, teams: true, ...(team ? { team } : {}) } as ClientMessage)
      return f
    }
    const a = hello('Ace', 'red')
    const mate = hello('Mate', 'red')
    const foe = hello('Foe', 'blue')
    const auto = hello('Auto') // no side asked for: the smaller one (blue has 1, red 2)
    clock += 4000
    const roster = a.last('roster')!.players
    expect(roster.find((p) => p.name === 'Ace')!.team).toBe('red')
    expect(roster.find((p) => p.name === 'Foe')!.team).toBe('blue')
    expect(roster.find((p) => p.name === 'Auto')!.team).toBe('blue')
    void auto
    // Ace shoots at his teammate (400 m ahead): nothing. Then at the opponent (same spot): hits.
    const burst = (target: Fake, n: number) => {
      for (let i = 0; i < n; i++) {
        clock += 100
        a.pose(0, 3000, 0)
        target.pose(0, 3000, -400)
        s.tick()
        a.send({ t: 'fire' })
      }
    }
    foe.pose(0, 5000, 3000)
    burst(mate, 6)
    expect(a.inbox.filter((m) => m.t === 'hit')).toHaveLength(0)
    mate.pose(0, 5000, 4000)
    for (let i = 0; i < 40; i++) {
      // (the first moves of the opponent into the sights count as a jump, and nobody can be hit for 1.5 s after one)
      clock += 100
      a.pose(0, 3000, 0)
      foe.pose(0, 3000, -400)
      mate.pose(0, 5000, 4000)
      s.tick()
      a.send({ t: 'fire' })
    }
    expect(a.inbox.filter((m) => m.t === 'hit').length).toBeGreaterThan(0)
    for (let i = 0; i < 40; i++) s.tick()
    expect(a.last('combat')!.teamKills).toEqual({ red: 1, blue: 0 })
  })
})

describe('race rooms with their own setup', () => {
  it('a room made for another airport starts everyone there and tells joiners, even by code', async () => {
    const hub = new SkyHub(async (t) => ({ id: t, username: t }))
    const setup = { mode: 'ranked', difficulty: 'normal', length: 'small', airportId: 'harbor', runwayEnd: '' } as const
    const pilot = (name: string, extra: Record<string, unknown>) => {
      const f = new Fake((c) => hub.connect(c, `4.4.4.${name.length}${name.charCodeAt(0)}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'f22', mode: 'race', token: name, ...extra } as ClientMessage)
      return f
    }
    const a = pilot('Ace', { race: setup, room: 'RACE99' })
    // Bob joins by the code, with a different setup of his own: the creator's counts.
    const b = pilot('Bob', { race: { ...setup, airportId: 'central', length: 'large' }, room: 'RACE99' })
    await new Promise((r) => setTimeout(r, 20))
    const w = a.last('welcome')!
    expect(w.race?.airportId).toBe('harbor')
    expect(w.slot).toBe(0) // the front of the grid
    expect(b.last('welcome')?.race).toMatchObject({ airportId: 'harbor', length: 'small' })
    expect(b.last('welcome')?.slot).toBe(1)
    // A ship cannot start a race.
    const bad = pilot('Cy', { race: { ...setup, airportId: 'carrier' } })
    await new Promise((r) => setTimeout(r, 20))
    expect(bad.last('error')?.code).toBe('BAD_MESSAGE')
  })
})

describe('domination sky', () => {
  it('puts pilots on teams, ignores spawn runways, and gives a lone team the airbase it flies over', () => {
    const s = new SkyServer({ now: () => clock, mode: 'dogfight', domination: 'land', verifyToken: verify })
    const hello = (name: string, team: 'red' | 'blue') => {
      const f = new Fake((c) => s.connect(c, `10.1.${name.length}.${name.charCodeAt(0)}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'f22', token: `tok-${name}`, teams: true, team, domination: true, spawn: { airportId: 'redwing', runwayEnd: '09' } } as ClientMessage)
      return f
    }
    const a = hello('Ace', 'red')
    const b = hello('Bee', 'blue')
    const c = hello('Cat', 'red') // same spawn runway as Ace: no refusal in domination
    expect(a.last('error')).toBeUndefined()
    expect(c.last('error')).toBeUndefined()
    clock += 4000
    const sites = sitesOf(getDominationMap('land'))
    const fly = (f: Fake, x: number, z: number) => f.send({ t: 'pose', seq: 1, p: { x, y: 800, z }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: -200 }, onGround: false, crashed: false })
    for (let t = 0; t < 40; t++) s.tick()
    // Only one airbase is live at the start; the other two wait their turn.
    const start = a.last('combat')!.domination!.sites
    expect(start.filter((x) => x.active)).toHaveLength(1)
    const live = sites.find((x) => x.id === start.find((y) => y.active)!.id)!
    const dormant = sites.find((x) => !start.find((y) => y.id === x.id)!.active)!
    // Red sits over a waiting airbase for a long time: nothing happens there. Then red goes to the live one, alone, and takes it.
    for (let t = 0; t < 40 * 20; t++) {
      clock += 50
      fly(a, dormant.x + 100, dormant.z)
      fly(b, 14000, 9000)
      fly(c, 14100, 9000)
      s.tick()
    }
    expect(a.last('combat')!.domination!.sites.find((x) => x.id === dormant.id)).toMatchObject({ owner: null, red: 0 })
    for (let t = 0; t < (CAPTURE_S + 3) * 20; t++) {
      clock += 50
      fly(a, live.x + 100, live.z)
      fly(b, 14000, 9000)
      fly(c, 14100, 9000)
      s.tick()
    }
    for (let t = 0; t < 40; t++) s.tick()
    const view = a.last('combat')!.domination!
    expect(view.sites.find((x) => x.id === live.id)).toMatchObject({ owner: 'red', locked: true, active: false })
    // The next airbase went live.
    expect(view.sites.filter((x) => x.active)).toHaveLength(1)
    expect(view.sites.find((x) => x.active)!.id).not.toBe(live.id)
    expect(view.points.red).toBeGreaterThan(0)
    expect(view.target).toBe(POINTS_TO_WIN)
    expect(a.last('combat')!.target).toBe(0)
  })
})


describe('search and destroy sky', () => {
  const setup = () => {
    const s = new SkyServer({ now: () => clock, mode: 'dogfight', domination: 'land', strike: { difficulty: 'easy', minutes: 5 }, verifyToken: verify })
    const hello = (name: string, team: 'red' | 'blue') => {
      const f = new Fake((c) => s.connect(c, `10.2.${name.length}.${name.charCodeAt(0)}`))
      f.send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'f22', token: `tok-${name}`, teams: true, team, domination: true, strike: { difficulty: 'easy', minutes: 5 } } as ClientMessage)
      return f
    }
    return { s, a: hello('Ace', 'red'), b: hello('Bee', 'blue') }
  }
  // 45 degrees nose down, 300 m before the target and 300 m above it, so the burst passes through the target.
  const aim = (f: Fake, t: { x: number; y: number; z: number }, off = 0) => {
    const a = (-45 * Math.PI) / 180
    f.send({ t: 'pose', seq: 1, p: { x: t.x + off, y: t.y + 306, z: t.z + 300 }, q: { x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) }, v: { x: 0, y: 0, z: -200 }, onGround: false, crashed: false })
  }

  it('lets a team destroy a target with the gun, once, on its own list only', () => {
    const { s, a, b } = setup()
    clock += 4000
    for (let t = 0; t < 40; t++) s.tick()
    const t1 = strikeTargets('land')[0]
    aim(a, t1)
    clock += 200
    a.send({ t: 'fire' })
    for (let t = 0; t < 40; t++) s.tick()
    const view = a.last('combat')!.strike!
    expect(view.done.red).toEqual([t1.id])
    expect(view.done.blue).toEqual([])
    expect(view.total).toBe(TARGET_COUNT)
    expect(a.last('combat')!.domination).toBeUndefined()
    // The same target is still there for the other team.
    aim(b, t1)
    clock += 200
    b.send({ t: 'fire' })
    for (let t = 0; t < 40; t++) s.tick()
    expect(a.last('combat')!.strike!.done.blue).toEqual([t1.id])
  })

  it('ends when the clock runs out, and the team with most hits wins', () => {
    const { s, a } = setup()
    clock += 4000
    for (let t = 0; t < 40; t++) s.tick()
    const t1 = strikeTargets('land')[0]
    aim(a, t1)
    clock += 200
    a.send({ t: 'fire' })
    s.tick()
    clock += 5 * 60_000 + 1000
    s.tick()
    s.tick()
    const c = a.last('combat')!
    expect(c.winnerTeam).toBe('red')
    expect(c.winner).not.toBeNull()
  })
})
