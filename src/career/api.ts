/** The browser's side of the server API (server/api.ts): accounts, saved progress and league scores. */

import { multiplayerServerUrl } from '../state/multiplayerStore'
import { sanitizeProgress } from './progress'
import type { PlayerProgress } from './types'

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export interface AuthResult {
  token: string
  user: { id: string; username: string; avatar?: string | null }
}

export interface LeagueRow {
  rank: number
  name: string
  score: number
}

let baseOverride: string | null | undefined
/** Test seam. */
export function setApiBase(url: string | null | undefined): void {
  baseOverride = url
}

/** The API lives beside the WebSocket sky: the same address with http(s) instead of ws(s). Null when there is no server. */
export function apiBase(): string | null {
  if (baseOverride !== undefined) return baseOverride
  const ws = multiplayerServerUrl()
  return ws ? ws.replace(/^ws/, 'http').replace(/\/+$/, '') : null
}

async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const base = apiBase()
  if (!base) throw new ApiError('No server to sign in to (this build has none)', 0)
  let res: Response
  try {
    res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Cannot reach the server', 0)
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new ApiError(data.error ?? `Server error ${res.status}`, res.status)
  return data as T
}

/** Whether a pilot name is free. An unreachable server says nothing, so it counts as free (the server checks again at first sign-in). */
export const nameAvailable = (name: string): Promise<boolean> =>
  call<{ available: boolean }>('GET', `/api/name-available?name=${encodeURIComponent(name)}`).then(
    (r) => r.available,
    () => true,
  )
export const fetchMe = (token: string) => call<{ user: AuthResult['user']; progress: unknown }>('GET', '/api/me', undefined, token).then((r) => ({ user: r.user, progress: sanitizeProgress(r.progress) }))
export const saveAvatar = (token: string, avatar: string | null) => call<{ avatar: string | null }>('PUT', '/api/avatar', { avatar }, token).then((r) => r.avatar)
export const pushProgress = (token: string, progress: PlayerProgress) => call<{ progress: unknown }>('PUT', '/api/progress', { progress }, token).then((r) => sanitizeProgress(r.progress))
export const leagueTop = (event: string, n = 20) => call<{ entries: LeagueRow[] }>('GET', `/api/league/${encodeURIComponent(event)}?n=${n}`).then((r) => r.entries)
export const leagueSubmit = (token: string, event: string, score: number) => call<{ entry: { name: string; score: number }; place: number | null }>('POST', `/api/league/${encodeURIComponent(event)}`, { score }, token)

// ---- friends, chats, profiles and the dogfight leaderboard ----------------------------------------------------------------------

export type InviteMode = 'free' | 'race' | 'dogfight'
export interface InviteData {
  mode: InviteMode
  race?: { mode: 'timed' | 'ranked'; difficulty: 'easy' | 'normal' | 'hard' }
}

export interface PilotCard {
  id: string
  name: string
  avatar: string | null
  online: boolean
  where: string | null
  rank: string
  level: number
}

export interface ChatMessage {
  id: string
  from: string
  to: string
  text: string
  at: number
  invite?: InviteData
}

export interface FriendRow extends PilotCard {
  unread: number
  /** The newest unread invitation from this friend, if any. */
  invite: ChatMessage | null
}

export interface SocialOverview {
  friends: FriendRow[]
  incoming: PilotCard[]
  outgoing: PilotCard[]
}

export interface PilotProfile extends PilotCard {
  airline: string | null
  militaryRank: string
  militaryPoints: number
  kills: number
  deaths: number
  wins: number
  flights: number
  airHours: number
  landings: number
  racesWon: number
  achievements: number
  joined: number
  relation: 'self' | 'friend' | 'requested' | 'incoming' | 'none'
}

export interface DogfightRow {
  rank: number
  id: string
  name: string
  avatar: string | null
  online: boolean
  militaryRank: string
  points: number
  kills: number
  deaths: number
  wins: number
}

export const socialOverview = (token: string, where: string) => call<SocialOverview>('GET', `/api/social?where=${encodeURIComponent(where)}`, undefined, token)
export const socialPing = (token: string, where: string) => call<{ ok: true }>('POST', '/api/social/ping', { where }, token)
export const friendRequest = (token: string, name: string) => call<{ ok: true; note?: string }>('POST', '/api/social/request', { name }, token)
export const friendRespond = (token: string, id: string, accept: boolean) => call<{ ok: true }>('POST', '/api/social/respond', { id, accept }, token)
export const friendRemove = (token: string, id: string) => call<{ ok: true }>('POST', '/api/social/remove', { id }, token)
export const chatMessages = (token: string, friendId: string) => call<{ messages: ChatMessage[] }>('GET', `/api/social/chat/${encodeURIComponent(friendId)}`, undefined, token).then((r) => r.messages)
export const chatSend = (token: string, friendId: string, text: string, invite?: InviteData) =>
  call<{ ok: true; message: ChatMessage }>('POST', `/api/social/chat/${encodeURIComponent(friendId)}`, { text, ...(invite ? { invite } : {}) }, token)
export const pilotProfile = (name: string, token?: string) => call<{ profile: PilotProfile }>('GET', `/api/pilot/${encodeURIComponent(name)}`, undefined, token).then((r) => r.profile)
export const pilotSearch = (q: string) => call<{ pilots: { id: string; name: string; avatar: string | null; online: boolean }[] }>('GET', `/api/pilots?q=${encodeURIComponent(q)}`).then((r) => r.pilots)
export const dogfightBoard = (n = 50) => call<{ entries: DogfightRow[] }>('GET', `/api/leaderboard/dogfight?n=${n}`).then((r) => r.entries)
