import { afterEach, describe, expect, it, vi } from 'vitest'
import { authPath, proxyToNeon } from '../neonProxy'

const BASE = 'https://neon.example/neondb/auth'

afterEach(() => vi.unstubAllGlobals())

describe('the Neon Auth proxy', () => {
  it('finds the path after /neon-auth/', () => {
    expect(authPath(new URL('https://game.app/neon-auth/sign-up/email'))).toBe('sign-up/email')
    expect(authPath(new URL('https://game.app/api/neon-auth/token'))).toBe('token')
    expect(authPath(new URL('https://game.app/other'))).toBeNull()
  })

  it('forwards the call without the Host, keeps the origin, and relays cookies back', async () => {
    const seen: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push({ url, init })
      const h = new Headers({ 'content-type': 'application/json' })
      h.append('set-cookie', 'a=1; Path=/')
      h.append('set-cookie', 'b=2; Path=/')
      return new Response('{"ok":true}', { status: 200, headers: h })
    })
    const res = await proxyToNeon(
      new Request('https://game.app/neon-auth/sign-in/email?x=1', { method: 'POST', headers: { origin: 'https://game.app', host: 'game.app', 'content-type': 'application/json', cookie: 'c=3' }, body: '{"email":"a@b.c"}' }),
      BASE,
    )
    expect(seen[0].url).toBe(`${BASE}/sign-in/email?x=1`)
    const sent = new Headers(seen[0].init.headers)
    expect(sent.get('origin')).toBe('https://game.app')
    expect(sent.get('cookie')).toBe('c=3')
    expect(sent.get('host')).toBeNull()
    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/'])
    expect(await res.json()).toEqual({ ok: true })
  })

  it('passes an upstream error status through, and refuses odd paths', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"nope"}', { status: 400, headers: { 'content-type': 'application/json' } }))
    expect((await proxyToNeon(new Request('https://game.app/neon-auth/x'), BASE)).status).toBe(400)
    expect((await proxyToNeon(new Request('https://game.app/neon-auth/../x'), BASE)).status).toBe(404)
    expect((await proxyToNeon(new Request('https://game.app/elsewhere'), BASE)).status).toBe(404)
  })
})
