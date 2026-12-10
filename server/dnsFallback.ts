/**
 * Some home networks (a router's own DNS) cannot resolve Neon's newly created host names. When the normal lookup fails, ask public DNS
 * servers instead, so the server still reaches the database and the sign-in service. Hosts that already resolve are untouched.
 */

import dns from 'node:dns'

export function installDnsFallback(servers: string[] = ['8.8.8.8', '1.1.1.1']): void {
  const resolver = new dns.Resolver()
  resolver.setServers(servers)
  const original = dns.lookup
  const patched = ((host: string, options: unknown, callback?: unknown) => {
    const cb = (typeof options === 'function' ? options : callback) as (...a: unknown[]) => void
    const opts = (typeof options === 'function' ? {} : options) as { all?: boolean } | number | undefined
    const all = typeof opts === 'object' && opts !== null && opts.all === true
    ;(original as (...a: unknown[]) => void)(host, opts, (err: NodeJS.ErrnoException | null, ...rest: unknown[]) => {
      if (!err || (err.code !== 'ENOTFOUND' && err.code !== 'EAI_AGAIN')) return cb(err, ...rest)
      resolver.resolve4(host, (e, addresses) => {
        if (e || !addresses.length) return cb(err)
        if (all) cb(null, addresses.map((address) => ({ address, family: 4 })))
        else cb(null, addresses[0], 4)
      })
    })
  }) as unknown as typeof dns.lookup
  Object.assign(patched, original)
  dns.lookup = patched
}
