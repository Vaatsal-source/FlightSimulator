/**
 * Neon Auth (managed Better Auth) sign-in tokens. The browser signs in to Neon Auth and sends its short-lived JWT; the server checks
 * the signature against Neon's published keys (JWKS), the issuer and the expiry. No passwords or secrets are held here.
 */

import { createRemoteJWKSet, jwtVerify } from 'jose'

export interface Identity {
  /** Neon Auth user id (stable). */
  id: string
  /** The display name the pilot chose, used for multiplayer and the league. */
  username: string
}

export type Authenticate = (token: string) => Promise<Identity | null>

/** A verifier for the given Neon Auth base URL (e.g. https://ep-xxx.neonauth.../neondb/auth). */
export function neonVerifier(baseUrl: string): Authenticate {
  const base = baseUrl.replace(/\/+$/, '')
  const issuer = new URL(base).origin
  const jwks = createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`))
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, jwks, { issuer, algorithms: ['EdDSA'] })
      const id = typeof payload.sub === 'string' ? payload.sub : null
      if (!id) return null
      const raw = typeof payload.name === 'string' && payload.name.trim() ? payload.name : typeof payload.email === 'string' ? payload.email.split('@')[0] : 'Pilot'
      return { id, username: raw.trim().slice(0, 20) }
    } catch {
      return null
    }
  }
}
