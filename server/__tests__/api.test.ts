import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { emptyProgress } from '../../src/career/types'
import { recordFlight } from '../../src/career/progress'
import type { Authenticate } from '../neonAuth'
import { startServer } from '../index'
import { FileStore, MemoryStore } from '../store'

/** Stand-in for Neon Auth: the token "tok:<id>:<name>" is valid. */
const fakeAuth: Authenticate = async (t) => {
  const m = /^tok:([a-z0-9]+):(.+)$/.exec(t)
  return m ? { id: m[1], username: m[2] } : null
}
const tokenFor = (id: string, name: string) => `tok:${id}:${name}`

describe('the HTTP API', () => {
  let stop: () => Promise<void>
  let base = ''
  beforeEach(async () => {
    const s = startServer(0, { store: new MemoryStore(), authenticate: fakeAuth })
    stop = s.stop
    await new Promise((r) => (s.http.listening ? r(null) : s.http.once('listening', () => r(null))))
    base = `http://127.0.0.1:${(s.http.address() as AddressInfo).port}`
  })
  afterEach(async () => stop())

  const post = (path: string, body: unknown, token?: string, method = 'POST') =>
    fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })

  it('creates the account on the first signed-in call, and refuses a bad token', async () => {
    const ok = await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${tokenFor('u1', 'Maverick')}` } })
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { user: { username: string } }).user.username).toBe('Maverick')
    expect((await fetch(`${base}/api/me`, { headers: { authorization: 'Bearer junk' } })).status).toBe(401)
    expect((await fetch(`${base}/api/me`)).status).toBe(401)
    // The sign-up and login endpoints no longer exist: Neon Auth does that.
    expect((await post('/api/login', { username: 'Maverick', password: 'goose1234' })).status).toBe(404)
  })

  it('gives each pilot name to one account only (case does not matter)', async () => {
    const mine = tokenFor('m1', 'Maverick')
    expect((await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${mine}` } })).status).toBe(200)
    expect(((await (await fetch(`${base}/api/name-available?name=maverick`)).json()) as { available: boolean }).available).toBe(false)
    expect(((await (await fetch(`${base}/api/name-available?name=Goose`)).json()) as { available: boolean }).available).toBe(true)
    const copy = await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${tokenFor('m2', 'MAVERICK')}` } })
    expect(copy.status).toBe(409)
    // The owner can still sign in.
    expect((await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${mine}` } })).status).toBe(200)
  })

  it('stores progress for the signed-in pilot only, and merges rather than overwrites', async () => {
    const token = tokenFor('u2', 'Iceman')
    const progress = recordFlight(emptyProgress(), { aircraft: 'trainer', airSeconds: 600, distanceM: 1000, maxAltitudeM: 800, maxSpeedMs: 60, maxMach: 0.2, landings: [], crashed: false, jobDone: false, title: 't', score: null }, 5).progress
    const put = await post('/api/progress', { progress }, token, 'PUT')
    expect(put.status).toBe(200)
    // A second device with an older copy cannot erase it.
    await post('/api/progress', { progress: emptyProgress() }, token, 'PUT')
    const me = (await (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as { progress: { xp: number; stats: { flights: number } } }
    expect(me.progress.stats.flights).toBe(1)
    expect(me.progress.xp).toBe(progress.xp)
    // Junk is cleaned, not stored.
    await post('/api/progress', { progress: { xp: 'lots', stats: { flights: -4 } } }, token, 'PUT')
    const again = (await (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as { progress: { xp: number } }
    expect(again.progress.xp).toBe(progress.xp)
  })

  it('keeps each pilot best score per league event and ranks them', async () => {
    const a = tokenFor('ua', 'alpha')
    const b = tokenFor('ub', 'bravo')
    await post('/api/league/reno-1', { score: 500 }, a)
    await post('/api/league/reno-1', { score: 900 }, b)
    const second = await (await post('/api/league/reno-1', { score: 300 }, a)).json()
    expect((second as { entry: { score: number } }).entry.score).toBe(500)
    const top = (await (await fetch(`${base}/api/league/reno-1?n=5`)).json()) as { entries: { rank: number; name: string; score: number }[] }
    expect(top.entries).toEqual([
      { rank: 1, name: 'bravo', score: 900 },
      { rank: 2, name: 'alpha', score: 500 },
    ])
    expect((await post('/api/league/reno-1', { score: 5e9 }, a)).status).toBe(400)
    expect((await post('/api/league/reno-1', { score: 10 })).status).toBe(401)
    expect((await fetch(`${base}/api/league/bad%20name`)).status).toBe(400)
  })

  it('refuses oversized bodies', async () => {
    const big = await fetch(`${base}/api/progress`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ junk: 'x'.repeat(100_000) }) })
    expect([401, 413]).toContain(big.status)
  })
})

describe('the file store', () => {
  it('survives a restart', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flysim-'))
    try {
      const a = new FileStore(join(dir, 'players.json'), 0)
      const acct = a.ensureAccount('u9', 'Persist')
      a.submitScore('e1', acct.id, 'Persist', 42)
      a.flush()
      const b = new FileStore(join(dir, 'players.json'), 0)
      expect(b.findById('u9')?.username).toBe('Persist')
      expect(b.top('e1', 5)[0].score).toBe(42)
      expect(b.count()).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('profile picture', () => {
  it('stores a small image, refuses others, and returns it from /api/me', async () => {
    const s = startServer(0, { store: new MemoryStore(), authenticate: fakeAuth })
    await new Promise((r) => (s.http.listening ? r(null) : s.http.once('listening', () => r(null))))
    const base = `http://127.0.0.1:${(s.http.address() as AddressInfo).port}`
    const h = { 'content-type': 'application/json', authorization: `Bearer ${tokenFor('u5', 'Goose')}` }
    const put = (avatar: unknown) => fetch(`${base}/api/avatar`, { method: 'PUT', headers: h, body: JSON.stringify({ avatar }) })
    const png = 'data:image/png;base64,iVBORw0KGgo='
    expect((await put(png)).status).toBe(200)
    expect((await (await fetch(`${base}/api/me`, { headers: h })).json() as { user: { avatar: string } }).user.avatar).toBe(png)
    expect((await put('data:text/html;base64,PHNjcmlwdD4=')).status).toBe(400)
    expect((await put('data:image/png;base64,' + 'A'.repeat(50_000))).status).toBe(400)
    expect((await fetch(`${base}/api/avatar`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(401)
    expect((await put(null)).status).toBe(200)
    expect((await (await fetch(`${base}/api/me`, { headers: h })).json() as { user: { avatar: string | null } }).user.avatar).toBeNull()
    await s.stop()
  })
})
