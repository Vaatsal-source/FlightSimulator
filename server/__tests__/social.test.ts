import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import { recordDogfight } from '../../src/career/progress'
import { emptyProgress } from '../../src/career/types'
import type { Authenticate } from '../neonAuth'
import { startServer } from '../index'
import { MemoryStore } from '../store'

const fakeAuth: Authenticate = async (t) => {
  const m = /^tok:([a-z0-9]+):(.+)$/.exec(t)
  return m ? { id: m[1], username: m[2] } : null
}
const A = 'tok:a1:Maverick'
const B = 'tok:b1:Goose'
const C = 'tok:c1:Iceman'

describe('friends, chats and the dogfight leaderboard', () => {
  let stop: () => Promise<void>
  let base = ''
  beforeEach(async () => {
    const s = startServer(0, { store: new MemoryStore(), authenticate: fakeAuth })
    stop = s.stop
    await new Promise((r) => (s.http.listening ? r(null) : s.http.once('listening', () => r(null))))
    base = `http://127.0.0.1:${(s.http.address() as AddressInfo).port}`
  })
  afterEach(async () => stop())

  const call = async (token: string, method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: res.status, body: (await res.json()) as any }
  }

  it('sends a request, accepts it, shows who is online, and lets friends chat and invite', async () => {
    await call(A, 'GET', '/api/me')
    await call(B, 'GET', '/api/me')
    expect((await call(A, 'POST', '/api/social/request', { name: 'nobody' })).status).toBe(400)
    expect((await call(A, 'POST', '/api/social/request', { name: 'goose' })).status).toBe(200)
    expect((await call(A, 'POST', '/api/social/request', { name: 'goose' })).status).toBe(400)
    const b1 = await call(B, 'GET', '/api/social')
    expect(b1.body.incoming.map((p: { name: string }) => p.name)).toEqual(['Maverick'])
    // Not friends yet: no chat.
    expect((await call(A, 'POST', '/api/social/chat/b1', { text: 'hi' })).status).toBe(400)
    const accepted = await call(B, 'POST', '/api/social/respond', { id: 'a1', accept: true })
    expect(accepted.status).toBe(200)
    const a2 = await call(A, 'GET', '/api/social?where=free')
    expect(a2.body.friends.map((p: { name: string }) => p.name)).toEqual(['Goose'])
    // Goose asked for the page a moment ago, which counts as being online (in the menus).
    expect(a2.body.friends[0]).toMatchObject({ online: true, where: 'menu' })
    await call(B, 'POST', '/api/social/ping', { where: 'dogfight' })
    const a3 = await call(A, 'GET', '/api/social')
    expect(a3.body.friends[0]).toMatchObject({ online: true, where: 'dogfight' })
    // A message with an invitation, read by the other pilot.
    const sent = await call(A, 'POST', '/api/social/chat/b1', { text: 'join me', invite: { mode: 'race', race: { mode: 'ranked', difficulty: 'hard' } } })
    expect(sent.status).toBe(200)
    expect((await call(A, 'POST', '/api/social/chat/b1', { text: 'x', invite: { mode: 'nonsense' } })).status).toBe(400)
    const b2 = await call(B, 'GET', '/api/social')
    expect(b2.body.friends[0].unread).toBe(1)
    expect(b2.body.friends[0].invite).toMatchObject({ invite: { mode: 'race' } })
    const chat = await call(B, 'GET', '/api/social/chat/a1')
    expect(chat.body.messages).toHaveLength(1)
    expect((await call(B, 'GET', '/api/social')).body.friends[0].unread).toBe(0)
    // Strangers cannot read or write.
    await call(C, 'GET', '/api/me')
    expect((await call(C, 'GET', '/api/social/chat/a1')).status).toBe(403)
    // Unfriending ends the chat.
    await call(A, 'POST', '/api/social/remove', { id: 'b1' })
    expect((await call(A, 'GET', '/api/social')).body.friends).toHaveLength(0)
    expect((await call(B, 'GET', '/api/social')).body.friends).toHaveLength(0)
  })

  it('a request made both ways makes them friends, and a refused one disappears', async () => {
    await call(A, 'GET', '/api/me')
    await call(B, 'GET', '/api/me')
    await call(C, 'GET', '/api/me')
    await call(A, 'POST', '/api/social/request', { name: 'Goose' })
    expect((await call(B, 'POST', '/api/social/request', { name: 'Maverick' })).body.note).toContain('now friends')
    await call(C, 'POST', '/api/social/request', { name: 'Maverick' })
    await call(A, 'POST', '/api/social/respond', { id: 'c1', accept: false })
    const a = await call(A, 'GET', '/api/social')
    expect(a.body.incoming).toHaveLength(0)
    expect(a.body.friends).toHaveLength(1)
    expect((await call(C, 'GET', '/api/social')).body.outgoing).toHaveLength(0)
  })

  it('shows any pilot\'s public profile, finds pilots by name, and ranks the dogfight board', async () => {
    await call(A, 'GET', '/api/me')
    await call(B, 'GET', '/api/me')
    const prog = recordDogfight(emptyProgress(), { aircraft: 'f22', kills: 8, deaths: 1, won: true }).progress
    await call(A, 'PUT', '/api/progress', { progress: prog })
    const profile = await call(B, 'GET', '/api/pilot/Maverick')
    expect(profile.body.profile).toMatchObject({ name: 'Maverick', kills: 8, deaths: 1, wins: 1, relation: 'none' })
    expect((await call(B, 'GET', '/api/pilot/nobody')).status).toBe(404)
    expect((await call(B, 'GET', '/api/pilots?q=mav')).body.pilots.map((p: { name: string }) => p.name)).toEqual(['Maverick'])
    const board = await fetch(`${base}/api/leaderboard/dogfight`)
    const entries = ((await board.json()) as { entries: { name: string; militaryRank: string; kills: number }[] }).entries
    expect(entries.map((e) => e.name)).toEqual(['Maverick'])
    expect(entries[0].kills).toBe(8)
    expect(entries[0].militaryRank).toBeTruthy()
  })
})
