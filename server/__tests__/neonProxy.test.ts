import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import handler, { targetFor } from '../../api/neon-auth'

const BASE = 'https://neon.example/neondb/auth'

afterEach(() => vi.unstubAllGlobals())

function fakeReq(url: string, method = 'GET', headers: Record<string, string> = {}, body = ''): IncomingMessage {
  const r = Readable.from(body ? [Buffer.from(body)] : []) as unknown as IncomingMessage
  Object.assign(r, { url, method, headers })
  return r
}

function fakeRes() {
  const out = { status: 0, headers: {} as Record<string, unknown>, body: '' }
  const res = {
    set statusCode(v: number) {
      out.status = v
    },
    setHeader: (k: string, v: unknown) => void (out.headers[k] = v),
    end: (b?: Buffer | string) => void (out.body = b ? b.toString() : ''),
  } as unknown as ServerResponse
  return { res, out }
}

describe('the Neon Auth proxy function', () => {
  it('maps the request path onto the Neon Auth address', () => {
    expect(targetFor('/api/neon-auth?path=sign-up/email', BASE)).toBe(`${BASE}/sign-up/email`)
    expect(targetFor('/api/neon-auth?path=token&x=1', BASE)).toBe(`${BASE}/token?x=1`)
    expect(targetFor('/api/neon-auth?path=callback%2Fgoogle&code=a%20b', BASE)).toBe(`${BASE}/callback/google?code=a+b`)
    expect(targetFor('/neon-auth/token?x=1', BASE)).toBe(`${BASE}/token?x=1`)
    expect(targetFor('/api/neon-auth?path=../x', BASE)).toBeNull()
    expect(targetFor('/api/neon-auth', BASE)).toBeNull()
    expect(targetFor('/other', BASE)).toBeNull()
  })

  it('forwards the call without the Host, keeps the origin, and relays status, body and cookies', async () => {
    const seen: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      seen.push({ url, init })
      const h = new Headers({ 'content-type': 'application/json' })
      h.append('set-cookie', 'a=1; Path=/')
      h.append('set-cookie', 'b=2; Path=/')
      return new Response('{"ok":true}', { status: 200, headers: h })
    })
    const { res, out } = fakeRes()
    await handler(fakeReq('/api/neon-auth?path=sign-in/email&x=1', 'POST', { origin: 'https://game.app', host: 'game.app', 'content-type': 'application/json', cookie: 'c=3' }, '{"email":"a@b.c"}'), res)
    expect(seen[0].url).toContain('/sign-in/email?x=1')
    const sent = new Headers(seen[0].init.headers)
    expect(sent.get('origin')).toBe('https://game.app')
    expect(sent.get('cookie')).toBe('c=3')
    expect(sent.get('host')).toBeNull()
    expect(out.status).toBe(200)
    expect(out.headers['set-cookie']).toEqual(['a=1; Path=/', 'b=2; Path=/'])
    expect(out.body).toBe('{"ok":true}')
  })

  it('passes an error status through, refuses other paths and answers 502 when Neon is unreachable', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"nope"}', { status: 400, headers: { 'content-type': 'application/json' } }))
    let r = fakeRes()
    await handler(fakeReq('/api/neon-auth?path=x'), r.res)
    expect(r.out.status).toBe(400)
    r = fakeRes()
    await handler(fakeReq('/elsewhere'), r.res)
    expect(r.out.status).toBe(404)
    vi.stubGlobal('fetch', async () => {
      throw new Error('down')
    })
    r = fakeRes()
    await handler(fakeReq('/api/neon-auth?path=x'), r.res)
    expect(r.out.status).toBe(502)
  })
})
