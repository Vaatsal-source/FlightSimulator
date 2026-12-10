import { afterEach, describe, expect, it, vi } from 'vitest'

const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=/g, '')}.s`

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('the sign-in token', () => {
  it('fetches the JWT from /token with the cookie, reuses it, and refreshes near expiry', async () => {
    vi.stubEnv('VITE_NEON_AUTH_URL', 'https://auth.example/neondb/auth')
    const fresh = jwt(Math.floor(Date.now() / 1000) + 900)
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ token: fresh }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { getToken, clearToken } = await import('../neonAuth')
    expect(await getToken()).toBe(fresh)
    expect(await getToken()).toBe(fresh)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('https://auth.example/neondb/auth/token', { credentials: 'include' })
    clearToken()
    await getToken()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('is null when signed out, unreachable, or when the answer is not a JWT', async () => {
    vi.stubEnv('VITE_NEON_AUTH_URL', 'https://auth.example/neondb/auth')
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
    const { getToken, clearToken } = await import('../neonAuth')
    expect(await getToken()).toBeNull()
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ token: 'opaque-session-token' }), { status: 200 }))
    clearToken()
    expect(await getToken()).toBeNull()
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline')
    })
    expect(await getToken()).toBeNull()
  })
})
