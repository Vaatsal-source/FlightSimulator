/**
 * A same-origin proxy to Neon Auth, used by the Vercel function in api/neon-auth. The browser talks to the game's own domain; this
 * makes the request to Neon from the server, which (a) needs no DNS for Neon on the player's network, (b) sends Neon the Host it
 * expects, which a plain Vercel rewrite cannot, and (c) keeps the sign-in cookie on the game's own domain.
 */

/** Headers worth passing to Neon. The Host is deliberately not one of them. */
const FORWARD = ['content-type', 'cookie', 'authorization', 'accept', 'accept-language', 'user-agent']

/** The path after "/neon-auth/" in a request URL, or null. */
export function authPath(url: URL): string | null {
  const m = /\/neon-auth\/(.*)$/.exec(url.pathname)
  return m ? m[1] : null
}

export async function proxyToNeon(request: Request, authBase: string): Promise<Response> {
  const url = new URL(request.url)
  const path = authPath(url)
  if (path === null || path.includes('..')) return new Response('Not found', { status: 404 })
  const target = `${authBase.replace(/\/+$/, '')}/${path}${url.search}`

  const headers = new Headers()
  for (const name of FORWARD) {
    const v = request.headers.get(name)
    if (v) headers.set(name, v)
  }
  // Neon checks that the page's origin is a trusted domain: pass the real one.
  headers.set('origin', request.headers.get('origin') ?? url.origin)

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  const upstream = await fetch(target, { method: request.method, headers, body: hasBody ? await request.arrayBuffer() : undefined, redirect: 'manual' })

  const out = new Headers()
  const type = upstream.headers.get('content-type')
  if (type) out.set('content-type', type)
  const location = upstream.headers.get('location')
  if (location) out.set('location', location)
  for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie)
  out.set('cache-control', 'no-store')
  return new Response(upstream.status === 204 || upstream.status === 304 ? null : upstream.body, { status: upstream.status, headers: out })
}
