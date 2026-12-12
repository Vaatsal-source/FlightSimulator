/**
 * Friends: requests, accepting, removing, chats and invitations to play, plus a pilot's public profile. All of it works on the accounts in
 * the store, so it is saved with them. Presence (who is online) is not saved: it lives in memory and fades after a minute without a ping.
 */

import { afProgress } from '../src/career/airforce'
import { airlineById } from '../src/career/airlines'
import { levelFor, rankFor } from '../src/career/ranks'
import type { Account, ChatMessage, Invite, PlayerStore } from './store'

export const MAX_CHAT_TEXT = 280
const MAX_CHAT_KEPT = 100
const MAX_FRIENDS = 100
const MAX_REQUESTS = 50
/** Someone who has not pinged for this long is offline. */
export const ONLINE_MS = 60_000

export interface Presence {
  at: number
  /** Where they are, in a word the game gives ('menu', 'free', 'race', 'dogfight', 'flying'). */
  where: string
}

const WHERE = ['menu', 'free', 'race', 'dogfight', 'flying', 'career']

export class PresenceBook {
  private readonly seen = new Map<string, Presence>()

  constructor(private readonly now: () => number) {}

  ping(id: string, where: string): void {
    this.seen.set(id, { at: this.now(), where: WHERE.includes(where) ? where : 'menu' })
  }

  get(id: string): { online: boolean; where: string | null } {
    const p = this.seen.get(id)
    return p && this.now() - p.at <= ONLINE_MS ? { online: true, where: p.where } : { online: false, where: null }
  }
}

export interface PilotCard {
  id: string
  name: string
  avatar: string | null
  online: boolean
  where: string | null
  rank: string
  level: number
}

/** A stored counter, or 0 for one an older save does not have (a missing number must not reach the board as NaN). */
const stat = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0)

export function card(a: Account, presence: PresenceBook): PilotCard {
  const p = presence.get(a.id)
  return { id: a.id, name: a.username, avatar: a.avatar ?? null, online: p.online, where: p.where, rank: rankFor(a.progress.xp).name, level: levelFor(a.progress.xp) }
}

export type RelationShip = 'self' | 'friend' | 'requested' | 'incoming' | 'none'

export function relation(store: PlayerStore, me: string, other: string): RelationShip {
  if (me === other) return 'self'
  const s = store.socialOf(me)
  if (!s) return 'none'
  if (s.friends.includes(other)) return 'friend'
  if (s.outgoing.includes(other)) return 'requested'
  if (s.incoming.includes(other)) return 'incoming'
  return 'none'
}

/** What a pilot's profile shows to anyone: not the logbook, not the chats. */
export function profileOf(store: PlayerStore, presence: PresenceBook, a: Account, viewerId: string | null) {
  const st = a.progress.stats
  const af = afProgress(stat(st.airForcePoints))
  return {
    ...card(a, presence),
    airline: airlineById(a.progress.airline)?.name ?? null,
    militaryRank: af.rank.name,
    militaryPoints: stat(st.airForcePoints),
    kills: stat(st.dogfightKills),
    deaths: stat(st.dogfightDeaths),
    wins: stat(st.dogfightWins),
    flights: st.flights,
    airHours: Math.round((st.airSeconds / 3600) * 10) / 10,
    landings: st.landings,
    racesWon: st.racesWon,
    achievements: Object.keys(a.progress.achievements).length,
    joined: a.createdAt,
    relation: viewerId ? relation(store, viewerId, a.id) : 'none',
  }
}

export type SocialResult = { ok: true; note?: string } | { ok: false; error: string }

const fail = (error: string): SocialResult => ({ ok: false, error })

/** Send a friend request to the pilot called `name`; if they have already asked you, you become friends. */
export function sendRequest(store: PlayerStore, me: Account, name: string): SocialResult {
  const other = store.findByName(name)
  if (!other) return fail('No pilot has that name.')
  if (other.id === me.id) return fail('That is you.')
  const mine = store.socialOf(me.id)!
  const theirs = store.socialOf(other.id)!
  if (mine.friends.includes(other.id)) return fail('You are already friends.')
  if (mine.outgoing.includes(other.id)) return fail('You have already asked this pilot.')
  if (mine.friends.length >= MAX_FRIENDS) return fail('Your friends list is full.')
  if (theirs.incoming.length >= MAX_REQUESTS) return fail('That pilot has too many waiting requests.')
  if (mine.incoming.includes(other.id)) {
    accept(store, me.id, other.id)
    return { ok: true, note: `You and ${other.username} are now friends.` }
  }
  mine.outgoing.push(other.id)
  theirs.incoming.push(me.id)
  store.touch()
  return { ok: true, note: `Request sent to ${other.username}.` }
}

function accept(store: PlayerStore, meId: string, otherId: string): void {
  const mine = store.socialOf(meId)!
  const theirs = store.socialOf(otherId)!
  mine.incoming = mine.incoming.filter((x) => x !== otherId)
  theirs.outgoing = theirs.outgoing.filter((x) => x !== meId)
  mine.outgoing = mine.outgoing.filter((x) => x !== otherId)
  theirs.incoming = theirs.incoming.filter((x) => x !== meId)
  if (!mine.friends.includes(otherId)) mine.friends.push(otherId)
  if (!theirs.friends.includes(meId)) theirs.friends.push(meId)
  store.touch()
}

/** Answer a request that came in: accept it, or turn it down. */
export function respond(store: PlayerStore, me: Account, fromId: string, yes: boolean): SocialResult {
  const mine = store.socialOf(me.id)!
  if (!mine.incoming.includes(fromId)) return fail('There is no such request.')
  if (yes) accept(store, me.id, fromId)
  else {
    mine.incoming = mine.incoming.filter((x) => x !== fromId)
    const theirs = store.socialOf(fromId)
    if (theirs) theirs.outgoing = theirs.outgoing.filter((x) => x !== me.id)
    store.touch()
  }
  return { ok: true }
}

/** End a friendship, or take back a request that was sent. */
export function remove(store: PlayerStore, me: Account, otherId: string): SocialResult {
  const mine = store.socialOf(me.id)!
  const theirs = store.socialOf(otherId)
  mine.friends = mine.friends.filter((x) => x !== otherId)
  mine.outgoing = mine.outgoing.filter((x) => x !== otherId)
  if (theirs) {
    theirs.friends = theirs.friends.filter((x) => x !== me.id)
    theirs.incoming = theirs.incoming.filter((x) => x !== me.id)
  }
  store.touch()
  return { ok: true }
}

const INVITE_MODES = ['free', 'race', 'dogfight']
const RACE_MODES = ['timed', 'ranked']
const DIFFS = ['easy', 'normal', 'hard']

/** A checked invitation, or null for anything that is not one. */
export function cleanInvite(x: unknown): Invite | null | undefined {
  if (x === undefined || x === null) return undefined
  if (typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  if (!INVITE_MODES.includes(o.mode as string)) return null
  const invite: Invite = { mode: o.mode as Invite['mode'] }
  if (o.mode === 'race' && o.race && typeof o.race === 'object') {
    const r = o.race as Record<string, unknown>
    if (RACE_MODES.includes(r.mode as string) && DIFFS.includes(r.difficulty as string)) invite.race = { mode: r.mode as 'timed' | 'ranked', difficulty: r.difficulty as 'easy' | 'normal' | 'hard' }
  }
  return invite
}

/** A message (with an invitation, perhaps) from one friend to another. Only friends can write to each other. */
export function sendMessage(store: PlayerStore, me: Account, toId: string, text: string, invite: Invite | undefined, now: number): SocialResult & { message?: ChatMessage } {
  const mine = store.socialOf(me.id)!
  if (!mine.friends.includes(toId)) return fail('You can only message friends.')
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, MAX_CHAT_TEXT)
  if (!clean && !invite) return fail('Write something first.')
  const theirs = store.socialOf(toId)
  if (!theirs) return fail('No such pilot.')
  const message: ChatMessage = { id: `${now}-${Math.random().toString(36).slice(2, 8)}`, from: me.id, to: toId, text: clean, at: now, ...(invite ? { invite } : {}) }
  for (const [list, key] of [[mine, toId], [theirs, me.id]] as const) {
    const chat = (list.chats[key] ??= [])
    chat.push(message)
    if (chat.length > MAX_CHAT_KEPT) chat.splice(0, chat.length - MAX_CHAT_KEPT)
  }
  mine.read[toId] = now
  store.touch()
  return { ok: true, message }
}

export function chatWith(store: PlayerStore, me: Account, friendId: string, now: number): ChatMessage[] | null {
  const mine = store.socialOf(me.id)!
  if (!mine.friends.includes(friendId)) return null
  mine.read[friendId] = now
  store.touch()
  return mine.chats[friendId] ?? []
}

/** The whole picture for the Friends page: friends with their state, the requests, and how many messages are unread from each. */
export function overview(store: PlayerStore, presence: PresenceBook, me: Account) {
  const s = store.socialOf(me.id)!
  const pick = (ids: string[]) => ids.map((id) => store.findById(id)).filter((a): a is Account => a !== null)
  const unread = (id: string): number => (s.chats[id] ?? []).filter((m) => m.from === id && m.at > (s.read[id] ?? 0)).length
  const lastInvite = (id: string): ChatMessage | null => [...(s.chats[id] ?? [])].reverse().find((m) => m.from === id && m.invite && m.at > (s.read[id] ?? 0)) ?? null
  return {
    friends: pick(s.friends).map((a) => ({ ...card(a, presence), unread: unread(a.id), invite: lastInvite(a.id) })),
    incoming: pick(s.incoming).map((a) => card(a, presence)),
    outgoing: pick(s.outgoing).map((a) => card(a, presence)),
  }
}

/** The dogfight leaderboard: every pilot who has flown one, best military rank first. */
export function dogfightBoard(store: PlayerStore, presence: PresenceBook, n: number) {
  const row = (a: Account) => {
    const st = a.progress.stats
    return { points: stat(st.airForcePoints), kills: stat(st.dogfightKills), deaths: stat(st.dogfightDeaths), wins: stat(st.dogfightWins) }
  }
  return store
    .all()
    .map((a) => ({ a, r: row(a) }))
    .filter(({ r }) => r.points > 0 || r.kills > 0 || r.deaths > 0)
    .sort((x, y) => y.r.points - x.r.points || y.r.kills - x.r.kills)
    .slice(0, n)
    .map(({ a, r }, i) => ({
      rank: i + 1,
      id: a.id,
      name: a.username,
      avatar: a.avatar ?? null,
      online: presence.get(a.id).online,
      militaryRank: afProgress(r.points).rank.name,
      points: r.points,
      kills: r.kills,
      deaths: r.deaths,
      wins: r.wins,
    }))
}
