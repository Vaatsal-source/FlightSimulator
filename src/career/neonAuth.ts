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
  const { data, error } = await get().adapter.signUp.email({ email, password, name }).catch((e: unknown) => ({ data: null, error: e }))
  if (error || !data?.user) throw new Error(message(error))
  return { name: data.user.name ?? name, email: data.user.email ?? email }
}

export async function signIn(email: string, password: string): Promise<AuthUser> {
  const { data, error } = await get().adapter.signIn.email({ email, password }).catch((e: unknown) => ({ data: null, error: e }))
  if (error || !data?.user) throw new Error(message(error))
  return { name: data.user.name ?? email.split('@')[0], email: data.user.email ?? email }
}

export async function signOut(): Promise<void> {
  try {
    await get().adapter.signOut()
  } catch {
    // already signed out or offline
  }
}

/** The signed-in pilot, restored from the session cookie, or null. */
export async function currentUser(): Promise<AuthUser | null> {
  if (!authUrl()) return null
  try {
    const { data } = await get().adapter.getSession()
    return data?.user ? { name: data.user.name ?? data.user.email.split('@')[0], email: data.user.email } : null
  } catch {
    return null
  }
}

/** A fresh sign-in token for the game server (they last about 15 minutes), or null when signed out. */
export async function getToken(): Promise<string | null> {
  if (!authUrl()) return null
  try {
    return await get().getJWTToken()
  } catch {
    return null
  }
}
