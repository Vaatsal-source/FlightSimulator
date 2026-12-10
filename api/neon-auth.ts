/**
 * Same-origin proxy to Neon Auth (Vercel function). The browser talks to the game's own domain; this makes the request to Neon from the
 * server, which needs no DNS for Neon on the player's network, sends Neon the Host it expects (a plain rewrite cannot), and keeps the
 * sign-in cookie on the game's domain. Self-contained on purpose: nothing is imported, so it deploys as one file.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'

// Set NEON_AUTH_BASE_URL in Vercel to use your own Neon Auth.
const BASE = (process.env.NEON_AUTH_BASE_URL ?? 'https://ep-dark-paper-besuetka.neonauth.c-9.us-east-2.aws.neon.tech/neondb/auth').replace(/\/+$/, '')
const FORWARD = ['content-type', 'cookie', 'authorization', 'accept', 'accept-language', 'user-agent']
const MAX_BODY = 256 * 1024

/**
 * The Neon Auth address for a request. vercel.json rewrites /neon-auth/<path> to /api/neon-auth?path=<path> (a catch-all file route only
 * matches one path segment on Vercel), so the path comes in the "path" query parameter; the rest of the query string goes on to Neon.
 */
export function targetFor(rawUrl: string | undefined, base: string = BASE): string | null {
  let url: URL
  try {
    url = new URL(rawUrl ?? '', 'http://localhost')
  } catch {
    return null
  }
  let path = url.searchParams.get('path')
  if (path === null) path = /\/neon-auth\/(.+)$/.exec(url.pathname)?.[1] ?? null
  if (!path || path.includes('..') || path.startsWith('/') || path.includes('//')) return null
  url.searchParams.delete('path')
  const query = url.searchParams.toString()
  return `${base}/${path}${query ? `?${query}` : ''}`
}

async function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) throw new Error('too large')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const target = targetFor(req.url)
  if (!target) {
    res.statusCode = 404
    res.end('Not found')
    return
  }
  try {
    const headers = new Headers()
    for (const name of FORWARD) {
      const v = req.headers[name]
      if (typeof v === 'string' && v) headers.set(name, v)
    }
    // Neon checks that the page's origin is a trusted domain: pass the real one.
    const host = req.headers['x-forwarded-host'] ?? req.headers.host
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : `https://${Array.isArray(host) ? host[0] : host}`
    headers.set('origin', origin)

    const body = await readBody(req)
    const upstream = await fetch(target, { method: req.method, headers, body: body ? new Uint8Array(body) : undefined, redirect: 'manual' })

    res.statusCode = upstream.status
    const type = upstream.headers.get('content-type')
    if (type) res.setHeader('content-type', type)
    const location = upstream.headers.get('location')
    if (location) res.setHeader('location', location)
    const cookies = upstream.headers.getSetCookie()
    if (cookies.length) res.setHeader('set-cookie', cookies)
    res.setHeader('cache-control', 'no-store')
    res.end(upstream.status === 204 || upstream.status === 304 ? undefined : Buffer.from(await upstream.arrayBuffer()))
  } catch {
    res.statusCode = 502
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: 'Could not reach the sign-in service' }))
  }
}
