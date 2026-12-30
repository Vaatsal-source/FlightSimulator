import { describe, expect, it } from 'vitest'
import { encode, parseServerMessage, PROTOCOL_VERSION, TAKEOFF_GRACE_S, type ClientMessage, type ServerMessage } from '../../src/net/protocol'
import { SkyServer } from '../SkyServer'

let clock = 100_000

function join(s: SkyServer, name: string, extra: { host?: boolean; gloc?: boolean } = {}) {
  const inbox: ServerMessage[] = []
  const handle = s.connect({ send: (d) => void inbox.push(parseServerMessage(d)!), close: () => {} }, name)
  const send = (m: ClientMessage) => handle.onMessage(encode(m))
  send({ t: 'hello', v: PROTOCOL_VERSION, name, aircraftId: 'f22', token: `tok-${name}`, ...extra })
  const last = <T extends ServerMessage['t']>(t: T) => [...inbox].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined
  const pose = (x: number, onGround: boolean) => send({ t: 'pose', seq: 1, p: { x, y: onGround ? 10 : 500, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, onGround, crashed: false })
  return { send, last, pose, close: handle.onClose, id: () => last('welcome')!.id }
}
const sky = (hosted: boolean) => new SkyServer({ mode: 'dogfight', hosted, now: () => clock, verifyToken: (t) => t.slice(4) })

describe('a private dogfight room', () => {
  it('is owned by the pilot who made it, and only they set G-LOC for everyone', () => {
    const s = sky(true)
    const early = join(s, 'Early')
    const host = join(s, 'Host', { host: true, gloc: true })
    expect(early.last('room')).toEqual({ t: 'room', owner: host.id(), gloc: true })
    early.send({ t: 'gloc', on: false })
    expect(host.last('room')!.gloc).toBe(true)
    host.send({ t: 'gloc', on: false })
    expect(early.last('room')!.gloc).toBe(false)
  })

  it('can be handed on, and passes on when the owner leaves', () => {
    const s = sky(true)
    const host = join(s, 'Host', { host: true })
    const a = join(s, 'Ace')
    host.send({ t: 'owner', id: a.id() })
    expect(host.last('room')!.owner).toBe(a.id())
    a.close()
    expect(host.last('room')!.owner).toBe(host.id())
  })

  it('a public sky has no owner', () => {
    const p = join(sky(false), 'Ace', { host: true, gloc: true })
    expect(p.last('room')).toBeUndefined()
  })
})

describe('take-off protection', () => {
  it('a pilot cannot be shot for 15 s after leaving the ground, once per life', () => {
    const s = sky(false)
    const gun = join(s, 'Gun')
    const prey = join(s, 'Prey')
    clock += 60_000
    const step = (onGround: boolean) => {
      clock += 200
      gun.pose(0, false)
      prey.send({ t: 'pose', seq: 1, p: { x: 0, y: onGround ? 499 : 500, z: -300 }, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, onGround, crashed: false })
    }
    const shoot = () => {
      gun.send({ t: 'fire' })
      return gun.last('hit')
    }
    step(true)
    step(false)
    expect(shoot()).toBeUndefined()
    clock += TAKEOFF_GRACE_S * 1000
    step(false)
    expect(shoot()).toBeDefined()
    // A touch-and-go does not give it again.
    const health = gun.last('hit')!.health
    step(true)
    step(false)
    shoot()
    expect(gun.last('hit')!.health).toBeLessThan(health)
  })
})
