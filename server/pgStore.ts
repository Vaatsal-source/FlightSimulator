/**
 * Durable storage in Postgres (Neon). The accounts and league scores are loaded into memory when the server starts, so the API stays
 * synchronous and fast, and every change is written back to the database a moment later (and on shutdown). Because the data lives in
 * the database, a redeploy or restart of the server loses nothing. One server process is assumed (as the sky server already is).
 *
 * Tables (created if missing): flysim_accounts(id, data jsonb) and flysim_league(event, player_id, data jsonb).
 */

import { MemoryStore, type Account, type LeagueEntry } from './store'

/** The part of `pg`'s Pool this uses, so tests can stand in a fake. */
export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>
  end?(): Promise<void>
}

export class PgStore extends MemoryStore {
  private timer: ReturnType<typeof setTimeout> | null = null
  private writing: Promise<void> = Promise.resolve()
  /** What the database already holds (as JSON), so only changed rows are written. */
  private readonly saved = new Map<string, string>()

  private constructor(private readonly db: Queryable, private readonly delayMs: number) {
    super()
  }

  static async open(db: Queryable, delayMs = 500): Promise<PgStore> {
    const store = new PgStore(db, delayMs)
    await db.query('CREATE TABLE IF NOT EXISTS flysim_accounts (id text PRIMARY KEY, data jsonb NOT NULL)')
    await db.query('CREATE TABLE IF NOT EXISTS flysim_league (event text NOT NULL, player_id text NOT NULL, data jsonb NOT NULL, PRIMARY KEY (event, player_id))')
    for (const row of (await db.query('SELECT id, data FROM flysim_accounts')).rows) {
      const a = row.data as Account
      store.data.accounts[a.id] = a
      store.saved.set(`a:${a.id}`, JSON.stringify(a))
    }
    for (const row of (await db.query('SELECT event, player_id, data FROM flysim_league')).rows) {
      const e = row.data as LeagueEntry
      const event = (store.data.league[row.event as string] ??= {})
      event[row.player_id as string] = e
      store.saved.set(`l:${row.event as string}:${row.player_id as string}`, JSON.stringify(e))
    }
    return store
  }

  protected override changed(): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush()
    }, this.delayMs)
  }

  /** Write every changed row now (also on shutdown). Writes run one after another. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.writing = this.writing.then(() => this.write()).catch((err) => console.error('Saving to the database failed', err))
    return this.writing
  }

  private async write(): Promise<void> {
    for (const a of Object.values(this.data.accounts)) {
      const json = JSON.stringify(a)
      const key = `a:${a.id}`
      if (this.saved.get(key) === json) continue
      await this.db.query('INSERT INTO flysim_accounts (id, data) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data', [a.id, json])
      this.saved.set(key, json)
    }
    for (const [event, entries] of Object.entries(this.data.league)) {
      for (const [playerId, e] of Object.entries(entries)) {
        const json = JSON.stringify(e)
        const key = `l:${event}:${playerId}`
        if (this.saved.get(key) === json) continue
        await this.db.query(
          'INSERT INTO flysim_league (event, player_id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (event, player_id) DO UPDATE SET data = EXCLUDED.data',
          [event, playerId, json],
        )
        this.saved.set(key, json)
      }
    }
  }

  async close(): Promise<void> {
    await this.flush()
    await this.db.end?.()
  }
}
