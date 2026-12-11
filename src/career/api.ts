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
