/**
 * The browser's side of Neon Auth (managed Better Auth): sign up, sign in, sign out and the short-lived token the game server checks.
 * The session itself lives in Neon's cookies, so nothing secret is kept in the page or in localStorage.
 */

import { createInternalNeonAuth } from '@neon/auth'
import { BetterAuthVanillaAdapter } from '@neon/auth/vanilla/adapters'

const make = (url: string) => createInternalNeonAuth(url, { adapter: BetterAuthVanillaAdapter() })
type Client = ReturnType<typeof make>

let client: Client | null | undefined

/** The Neon Auth URL this build talks to, or null (VITE_NEON_AUTH_URL unset: guest play only). */
export function authUrl(): string | null {
  const url = (import.meta.env?.VITE_NEON_AUTH_URL as string | undefined) || null
  // A path ("/neon-auth", the dev server's proxy to Neon) is made absolute.
  return url && url.startsWith('/') ? window.location.origin + url : url
}

function get(): Client {
  const url = authUrl()
  if (!url) throw new Error('This build has no sign-in service')
  client ??= make(url)
  return client
}

export interface AuthUser {
  name: string
  email: string
}

const message = (e: unknown): string => {
  const m = (e as { message?: string } | null)?.message
  if (!m || typeof m !== 'string') return 'Something went wrong'
  // A browser that cannot reach the service says only "Failed to fetch" (no internet, a blocking network, or DNS that does not know the host).
  return /failed to fetch|networkerror|load failed/i.test(m) ? 'Cannot reach the sign-in service. Check your internet connection (if it keeps failing, try another network or set your DNS to 8.8.8.8).' : m
}

export async function signUp(email: string, password: string, name: string): Promise<AuthUser> {
  clearToken()
  const { data, error } = await get().adapter.signUp.email({ email, password, name }).catch((e: unknown) => ({ data: null, error: e }))
  if (error || !data?.user) throw new Error(message(error))
  return { name: data.user.name ?? name, email: data.user.email ?? email }
}

export async function signIn(email: string, password: string): Promise<AuthUser> {
  clearToken()
  const { data, error } = await get().adapter.signIn.email({ email, password }).catch((e: unknown) => ({ data: null, error: e }))
  if (error || !data?.user) throw new Error(message(error))
  return { name: data.user.name ?? email.split('@')[0], email: data.user.email ?? email }
}

export async function signOut(): Promise<void> {
  clearToken()
  try {
    await get().adapter.signOut()
  } catch {
    // already signed out or offline
  }
}

/**
 * The signed-in pilot, restored from the session cookie. `null` means the service answered and there is no session (really signed out);
 * 'unreachable' means it could not be asked (offline, a blocked request), which says nothing about whether the pilot is signed in.
 */
export async function currentUser(): Promise<AuthUser | null | 'unreachable'> {
  if (!authUrl()) return null
  try {
    const { data, error } = await get().adapter.getSession()
    if (error && !data) return 'unreachable'
    return data?.user ? { name: data.user.name ?? data.user.email.split('@')[0], email: data.user.email } : null
  } catch {
    return 'unreachable'
  }
}

let cached: { token: string; expiresAt: number } | null = null

/** When a JWT expires (ms since 1970), read from its payload; 0 when it cannot be read. */
function expiryOf(jwt: string): number {
  try {
    const body = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const { exp } = JSON.parse(atob(body + '='.repeat((4 - (body.length % 4)) % 4))) as { exp?: number }
    return typeof exp === 'number' ? exp * 1000 : 0
  } catch {
    return 0
  }
}

/**
 * A sign-in token (JWT) for the game server, or null when signed out or unreachable. It comes from Neon Auth's /token endpoint, which
 * answers for the session cookie; the library's own getJWTToken returns the opaque session token, which the server cannot verify.
 * Tokens last about 15 minutes, so one is reused until a minute before it expires.
 */
export async function getToken(): Promise<string | null> {
  const base = authUrl()
  if (!base) return null
  if (cached && cached.expiresAt - Date.now() > 60_000) return cached.token
  try {
    const res = await fetch(`${base}/token`, { credentials: 'include' })
    if (!res.ok) {
      cached = null
      return null
    }
    const { token } = (await res.json()) as { token?: unknown }
    if (typeof token !== 'string' || token.split('.').length !== 3) return null
    cached = { token, expiresAt: expiryOf(token) }
    return token
  } catch {
    return null
  }
}

/** Forget the cached token (on sign-in and sign-out). */
export function clearToken(): void {
  cached = null
}
