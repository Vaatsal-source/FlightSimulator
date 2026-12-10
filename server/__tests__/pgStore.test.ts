import { describe, expect, it } from 'vitest'
import { PgStore, type Queryable } from '../pgStore'

/** A tiny in-memory stand-in for the two tables, enough for the queries PgStore makes. */
function fakeDb() {
  const accounts = new Map<string, unknown>()
  const league = new Map<string, unknown>()
  const db: Queryable = {
    async query(text, params = []) {
      if (text.startsWith('CREATE')) return { rows: [] }
      if (text.startsWith('SELECT id')) return { rows: [...accounts].map(([id, data]) => ({ id, data })) }
      if (text.startsWith('SELECT event')) return { rows: [...league].map(([k, data]) => ({ event: k.split('|')[0], player_id: k.split('|')[1], data })) }
      if (text.includes('flysim_accounts')) accounts.set(params[0] as string, JSON.parse(params[1] as string))
      else league.set(`${params[0]}|${params[1]}`, JSON.parse(params[2] as string))
      return { rows: [] }
    },
  }
  return { db, accounts, league }
}

describe('PgStore', () => {
  it('keeps accounts, progress and league scores across a restart', async () => {
    const { db } = fakeDb()
    const a = await PgStore.open(db, 10)
    const acct = a.ensureAccount('u1', 'Maverick')
    a.submitScore('league:w1:sprint', acct.id, 'Maverick', 8000)
    await a.flush()

    const b = await PgStore.open(db, 10)
    expect(b.findById('u1')?.username).toBe('Maverick')
    expect(b.top('league:w1:sprint', 5)[0]).toMatchObject({ name: 'Maverick', score: 8000 })
    expect(b.count()).toBe(1)
  })

  it('writes only what changed', async () => {
    const { db } = fakeDb()
    let writes = 0
    const counting: Queryable = { query: (t, p) => { if (t.startsWith('INSERT')) writes++; return db.query(t, p) } }
    const s = await PgStore.open(counting, 10)
    s.ensureAccount('u2', 'Ace')
    await s.flush()
    await s.flush()
    expect(writes).toBe(1)
  })
})
