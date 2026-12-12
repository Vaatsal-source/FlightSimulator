/**
 * The HTTP API beside the WebSocket sky: accounts, login, saved progress and league scores. JSON in, JSON out.
 *
 *   GET  /api/me         (Bearer token)              -> {user, progress}
 *   PUT  /api/avatar     {avatar|null} (Bearer token) -> {avatar}       (a small png/jpeg/webp data URL, or null to remove it)
 *   PUT  /api/progress   {progress}  (Bearer token)  -> {progress}     (merged with what is stored: nothing is lost)
 *   GET  /api/league/:event?n=20                     -> {entries: [{rank, name, score}]}
 *   POST /api/league/:event {score}  (Bearer token)  -> {entry, place}
 *
 * Sign-in is Neon Auth: every call with a Bearer token carries the browser's Neon Auth JWT, checked against Neon's keys.
 * Limits: bodies of at most 64 KB; scores in range. CORS follows ALLOWED_ORIGINS.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { sanitizeProgress } from '../src/career/progress'
import type { Authenticate } from './neonAuth'
import { NameTakenError, type PlayerStore } from './store'
import { chatWith, cleanInvite, dogfightBoard, overview, PresenceBook, profileOf, remove, respond, sendMessage, sendRequest } from './social'

export interface ApiOptions {
  store: PlayerStore
  /** Checks a sign-in token (Neon Auth); null for anything invalid. */
  authenticate: Authenticate
  /** Same patterns as the WebSocket origin check; empty = any. */
  originAllowed: (origin: string | undefined) => boolean
  clientKey: (req: IncomingMessage) => string
  now?: () => number
}

const MAX_BODY = 64 * 1024
const MAX_SCORE = 1_000_000
/** A profile picture: a small image as a data URL. The browser shrinks it to 128 px first, so this is generous. */
const AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
const MAX_AVATAR_CHARS = 40_000
const EVENT_RE = /^[A-Za-z0-9:_-]{1,60}$/

export interface ApiHandler {
  (req: IncomingMessage, res: ServerResponse): boolean
}

function send(res: ServerResponse, status: number, body: unknown, origin: string | undefined, allowed: boolean): void {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin' }
  if (allowed && origin) {
    headers['access-control-allow-origin'] = origin
    headers['access-control-allow-headers'] = 'authorization, content-type'
    headers['access-control-allow-methods'] = 'GET, POST, PUT, OPTIONS'
  }
  res.writeHead(status, headers)
  res.end(JSON.stringify(body))
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) throw new Error('too large')
    chunks.push(chunk as Buffer)
  }
  if (size === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export function createApi(opts: ApiOptions): ApiHandler {
  const now = opts.now ?? Date.now
  const presence = new PresenceBook(now)
  const userOf = async (req: IncomingMessage) => {
    const h = req.headers.authorization
    const token = typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7) : null
    const who = token ? await opts.authenticate(token) : null
    return who ? opts.store.ensureAccount(who.id, who.username, now()) : null
  }

  return (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/')) return false
    const origin = req.headers.origin
    const allowed = opts.originAllowed(origin)
    const reply = (status: number, body: unknown) => send(res, status, body, origin, allowed)
    if (req.method === 'OPTIONS') {
      reply(allowed ? 204 : 403, {})
      return true
    }
    if (!allowed) {
      reply(403, { error: 'Origin not allowed' })
      return true
    }
    void route(req, url, reply).catch((err: unknown) => {
      if (err instanceof NameTakenError) return reply(409, { error: 'That pilot name is already taken: choose another one' })
      const tooBig = err instanceof Error && err.message === 'too large'
      reply(tooBig ? 413 : 400, { error: tooBig ? 'Request too large' : 'Bad request' })
    })
    return true
  }

  async function route(req: IncomingMessage, url: URL, reply: (s: number, b: unknown) => void): Promise<void> {
    const path = url.pathname
    const method = req.method ?? 'GET'

    // Asked before sign-up, so a taken name is refused up front.
    if (path === '/api/name-available' && method === 'GET') {
      const name = (url.searchParams.get('name') ?? '').trim().slice(0, 20)
      return reply(200, { available: name.length > 0 && opts.store.nameAvailable(name) })
    }

    if (path === '/api/me' && method === 'GET') {
      const user = await userOf(req)
      if (!user) return reply(401, { error: 'Sign in first' })
      return reply(200, { user: { id: user.id, username: user.username, avatar: user.avatar ?? null }, progress: user.progress })
    }

    if (path === '/api/avatar' && method === 'PUT') {
      const user = await userOf(req)
      if (!user) return reply(401, { error: 'Sign in first' })
      const body = (await readJson(req)) as { avatar?: unknown }
      if (body.avatar === null) {
        opts.store.setAvatar(user.id, null)
        return reply(200, { avatar: null })
      }
      if (typeof body.avatar !== 'string' || body.avatar.length > MAX_AVATAR_CHARS || !AVATAR_RE.test(body.avatar)) return reply(400, { error: 'Use a small png, jpeg or webp image' })
      opts.store.setAvatar(user.id, body.avatar)
      return reply(200, { avatar: body.avatar })
    }

    if (path === '/api/progress' && method === 'PUT') {
      const user = await userOf(req)
      if (!user) return reply(401, { error: 'Sign in first' })
      const body = (await readJson(req)) as { progress?: unknown }
      const merged = opts.store.mergeProgress(user.id, sanitizeProgress(body.progress))
      return reply(200, { progress: merged })
    }

    // ---- friends, chats, profiles and the dogfight leaderboard ----------------------------------------------------------------
    if (path === '/api/leaderboard/dogfight' && method === 'GET') {
      const n = Math.min(100, Math.max(1, Number(url.searchParams.get('n') ?? 50) || 50))
      return reply(200, { entries: dogfightBoard(opts.store, presence, n) })
    }

    if (path === '/api/pilots' && method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 20)
      if (q.length < 2) return reply(200, { pilots: [] })
      const pilots = opts.store
        .all()
        .filter((a) => a.username.toLowerCase().includes(q))
        .slice(0, 10)
        .map((a) => ({ id: a.id, name: a.username, avatar: a.avatar ?? null, online: presence.get(a.id).online }))
      return reply(200, { pilots })
    }

    const pilot = /^\/api\/pilot\/([^/]+)$/.exec(path)
    if (pilot && method === 'GET') {
      const a = opts.store.findByName(decodeURIComponent(pilot[1]))
      if (!a) return reply(404, { error: 'No pilot has that name' })
      const viewer = await userOf(req).catch(() => null)
      return reply(200, { profile: profileOf(opts.store, presence, a, viewer?.id ?? null) })
    }

    if (path.startsWith('/api/social')) {
      const user = await userOf(req)
      if (!user) return reply(401, { error: 'Sign in first' })
      opts.store.socialOf(user.id)
      if (path === '/api/social' && method === 'GET') {
        presence.ping(user.id, url.searchParams.get('where') ?? 'menu')
        return reply(200, overview(opts.store, presence, user))
      }
      if (path === '/api/social/ping' && method === 'POST') {
        const body = (await readJson(req)) as { where?: unknown }
        presence.ping(user.id, typeof body.where === 'string' ? body.where : 'menu')
        return reply(200, { ok: true })
      }
      if (path === '/api/social/request' && method === 'POST') {
        const body = (await readJson(req)) as { name?: unknown }
        if (typeof body.name !== 'string') return reply(400, { error: 'Say which pilot' })
        const r = sendRequest(opts.store, user, body.name.trim().slice(0, 20))
        return reply(r.ok ? 200 : 400, r)
      }
      if (path === '/api/social/respond' && method === 'POST') {
        const body = (await readJson(req)) as { id?: unknown; accept?: unknown }
        if (typeof body.id !== 'string' || typeof body.accept !== 'boolean') return reply(400, { error: 'Bad request' })
        const r = respond(opts.store, user, body.id, body.accept)
        return reply(r.ok ? 200 : 400, r)
      }
      if (path === '/api/social/remove' && method === 'POST') {
        const body = (await readJson(req)) as { id?: unknown }
        if (typeof body.id !== 'string') return reply(400, { error: 'Bad request' })
        return reply(200, remove(opts.store, user, body.id))
      }
      const chat = /^\/api\/social\/chat\/([^/]+)$/.exec(path)
      if (chat) {
        const friendId = decodeURIComponent(chat[1])
        if (method === 'GET') {
          const messages = chatWith(opts.store, user, friendId, now())
          return messages ? reply(200, { messages }) : reply(403, { error: 'You can only message friends' })
        }
        if (method === 'POST') {
          const body = (await readJson(req)) as { text?: unknown; invite?: unknown }
          const invite = cleanInvite(body.invite)
          if (invite === null) return reply(400, { error: 'Bad invitation' })
          const r = sendMessage(opts.store, user, friendId, typeof body.text === 'string' ? body.text : '', invite, now())
          return reply(r.ok ? 200 : 400, r)
        }
      }
      return reply(404, { error: 'Not found' })
    }

    const league = /^\/api\/league\/([^/]+)$/.exec(path)
    if (league) {
      const event = decodeURIComponent(league[1])
      if (!EVENT_RE.test(event)) return reply(400, { error: 'Bad event' })
      if (method === 'GET') {
        const n = Math.min(100, Math.max(1, Number(url.searchParams.get('n') ?? 20) || 20))
        const entries = opts.store.top(event, n).map((e, i) => ({ rank: i + 1, name: e.name, score: e.score }))
        return reply(200, { entries })
      }
      if (method === 'POST') {
        const user = await userOf(req)
        if (!user) return reply(401, { error: 'Sign in first' })
        const body = (await readJson(req)) as { score?: unknown }
        if (typeof body.score !== 'number' || !Number.isFinite(body.score) || body.score < 0 || body.score > MAX_SCORE) return reply(400, { error: 'Bad score' })
        const entry = opts.store.submitScore(event, user.id, user.username, Math.round(body.score), now())
        return reply(200, { entry: { name: entry.name, score: entry.score }, place: opts.store.place(event, user.id) })
      }
    }
    reply(404, { error: 'Not found' })
  }
}
