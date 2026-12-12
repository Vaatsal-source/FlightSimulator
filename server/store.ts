/**
 * Where accounts, progress and league scores live. `PlayerStore` is the interface the API needs; `MemoryStore` serves the tests and
 * `FileStore` keeps one JSON file (written atomically, a moment after the last change). A free host's disk may be wiped on a redeploy:
 * to keep accounts across redeploys, point DATA_DIR at a persistent disk, or write a store for a database behind this interface.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { emptyProgress } from '../src/career/types'
import { mergeProgress, sanitizeProgress } from '../src/career/progress'
import type { PlayerProgress } from '../src/career/types'

export interface Account {
  id: string
  username: string
  createdAt: number
  progress: PlayerProgress
  /** Profile picture as a small data URL (see server/api.ts for the limits). */
  avatar?: string
  /** Friends, friend requests and chats (see server/social.ts). */
  social?: Social
}

/** An invitation to play, sent in a chat. */
export interface Invite {
  mode: 'free' | 'race' | 'dogfight'
  /** For a race: the mode and difficulty of the room. */
  race?: { mode: 'timed' | 'ranked'; difficulty: 'easy' | 'normal' | 'hard' }
}

export interface ChatMessage {
  id: string
  from: string
  to: string
  text: string
  at: number
  invite?: Invite
}

export interface Social {
  /** Account ids. */
  friends: string[]
  /** Requests waiting for this player's answer, and the ones they have sent. */
  incoming: string[]
  outgoing: string[]
  /** Chats by friend id (the newest last, at most 100 each) and when each was last read. */
  chats: Record<string, ChatMessage[]>
  read: Record<string, number>
}

export interface LeagueEntry {
  playerId: string
  name: string
  score: number
  at: number
}

/** A pilot name belongs to one account (compared without regard to case or surrounding spaces). */
export class NameTakenError extends Error {
  constructor(readonly username: string) {
    super('That pilot name is already taken')
  }
}

export const nameKey = (username: string): string => username.trim().toLowerCase()

export interface PlayerStore {
  /**
   * The account for a Neon Auth user: made on first sight, and its display name kept current. A new account cannot take a name another
   * account holds (throws NameTakenError); an existing account keeps its name if the new one is taken.
   */
  ensureAccount(id: string, username: string, now?: number): Account
  /** Whether no account other than `exceptId` holds the name. */
  nameAvailable(username: string, exceptId?: string): boolean
  findById(id: string): Account | null
  setAvatar(id: string, avatar: string | null): boolean
  /** Merge the given progress into the stored one (nothing is lost); returns what is stored. */
  mergeProgress(id: string, progress: PlayerProgress): PlayerProgress | null
  /** Keeps the best score per player for an event. */
  submitScore(eventKey: string, playerId: string, name: string, score: number, now?: number): LeagueEntry
  top(eventKey: string, n: number): LeagueEntry[]
  /** The player's place (1-based) in an event, or null. */
  place(eventKey: string, playerId: string): number | null
  count(): number
  /** Every account (the dogfight leaderboard and the pilot search read them). */
  all(): Account[]
  /** The account holding a pilot name (compared without regard to case), or null. */
  findByName(username: string): Account | null
  /** The account's social data, made on first use. */
  socialOf(id: string): Social | null
  /** Something in an account changed: save it. */
  touch(): void
}

interface Data {
  accounts: Record<string, Account>
  league: Record<string, Record<string, LeagueEntry>>
}

export class MemoryStore implements PlayerStore {
  protected data: Data = { accounts: {}, league: {} }

  protected changed(): void {}

  ensureAccount(id: string, username: string, now = Date.now()): Account {
    const old = this.data.accounts[id]
    if (old) {
      if (old.username !== username && this.nameAvailable(username, id)) {
        old.username = username
        this.changed()
      }
      return old
    }
    if (!this.nameAvailable(username)) throw new NameTakenError(username)
    const account: Account = { id, username, createdAt: now, progress: emptyProgress() }
    this.data.accounts[id] = account
    this.changed()
    return account
  }

  nameAvailable(username: string, exceptId?: string): boolean {
    const key = nameKey(username)
    return !Object.values(this.data.accounts).some((a) => a.id !== exceptId && nameKey(a.username) === key)
  }

  findById(id: string): Account | null {
    return this.data.accounts[id] ?? null
  }

  setAvatar(id: string, avatar: string | null): boolean {
    const a = this.data.accounts[id]
    if (!a) return false
    if (avatar) a.avatar = avatar
    else delete a.avatar
    this.changed()
    return true
  }

  mergeProgress(id: string, progress: PlayerProgress): PlayerProgress | null {
    const a = this.data.accounts[id]
    if (!a) return null
    a.progress = mergeProgress(a.progress, sanitizeProgress(progress))
    this.changed()
    return a.progress
  }

  submitScore(eventKey: string, playerId: string, name: string, score: number, now = Date.now()): LeagueEntry {
    const event = (this.data.league[eventKey] ??= {})
    const old = event[playerId]
    if (!old || score > old.score) {
      event[playerId] = { playerId, name, score, at: now }
      this.changed()
    }
    return event[playerId]
  }

  top(eventKey: string, n: number): LeagueEntry[] {
    return Object.values(this.data.league[eventKey] ?? {})
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .slice(0, n)
  }

  place(eventKey: string, playerId: string): number | null {
    const sorted = Object.values(this.data.league[eventKey] ?? {}).sort((a, b) => b.score - a.score || a.at - b.at)
    const i = sorted.findIndex((e) => e.playerId === playerId)
    return i < 0 ? null : i + 1
  }

  count(): number {
    return Object.keys(this.data.accounts).length
  }

  all(): Account[] {
    return Object.values(this.data.accounts)
  }

  findByName(username: string): Account | null {
    const key = nameKey(username)
    return Object.values(this.data.accounts).find((a) => nameKey(a.username) === key) ?? null
  }

  socialOf(id: string): Social | null {
    const a = this.data.accounts[id]
    if (!a) return null
    return (a.social ??= { friends: [], incoming: [], outgoing: [], chats: {}, read: {} })
  }

  touch(): void {
    this.changed()
  }
}

export class FileStore extends MemoryStore {
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly path: string, private readonly delayMs = 400) {
    super()
    if (existsSync(path)) {
      try {
        const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Data>
        this.data = { accounts: raw.accounts ?? {}, league: raw.league ?? {} }
      } catch (err) {
        console.error(`Could not read ${path}; starting empty`, err)
      }
    }
  }

  protected override changed(): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.flush()
    }, this.delayMs)
  }

  /** Write now (also on shutdown). */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data))
    renameSync(tmp, this.path)
  }
}
