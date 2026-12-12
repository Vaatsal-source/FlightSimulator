/**
 * Friends in the browser: the list, the requests, who is online and the invitations that arrive. While a pilot is signed in this asks the
 * server every few seconds (which also tells the server they are online and what they are doing), so a friend request, a message or an
 * invitation shows up without a refresh.
 */

import { create } from 'zustand'
import { getToken } from '../career/neonAuth'
import { useCareerStore } from '../career/careerStore'
import { socialOverview, type FriendRow, type InviteData, type PilotCard, type SocialOverview } from '../career/api'
import { useGameStore } from './gameStore'
import { useMultiplayerStore } from './multiplayerStore'

const POLL_MS = 10_000

export interface PendingInvite {
  from: PilotCard
  messageId: string
  invite: InviteData
  text: string
}

interface SocialState {
  overview: SocialOverview
  /** Invitations that have not been answered or dismissed (newest last). */
  invites: PendingInvite[]
  dismissed: string[]
  refresh(): Promise<void>
  dismissInvite(messageId: string): void
  start(): void
  stop(): void
}

const EMPTY: SocialOverview = { friends: [], incoming: [], outgoing: [] }

/** What the pilot is doing, in the words the server knows. */
function whereNow(): string {
  const g = useGameStore.getState()
  const mp = useMultiplayerStore.getState()
  if (g.screen === 'flight') return mp.status === 'inSky' ? (mp.mode === 'free' ? 'free' : mp.mode) : 'flying'
  if (g.screen === 'career') return 'career'
  return 'menu'
}

let timer: ReturnType<typeof setInterval> | null = null

export const useSocialStore = create<SocialState>()((set, get) => ({
  overview: EMPTY,
  invites: [],
  dismissed: [],
  refresh: async () => {
    if (!useCareerStore.getState().user) return
    try {
      const token = await getToken()
      if (!token) return
      const overview = await socialOverview(token, whereNow())
      const dismissed = get().dismissed
      const invites: PendingInvite[] = overview.friends
        .filter((f: FriendRow) => f.invite?.invite && !dismissed.includes(f.invite.id))
        .map((f) => ({ from: f, messageId: f.invite!.id, invite: f.invite!.invite!, text: f.invite!.text }))
      set({ overview, invites })
    } catch {
      // offline or signed out: the old picture stays
    }
  },
  dismissInvite: (messageId) => set((s) => ({ dismissed: [...s.dismissed, messageId], invites: s.invites.filter((i) => i.messageId !== messageId) })),
  start: () => {
    if (timer) return
    void get().refresh()
    timer = setInterval(() => void get().refresh(), POLL_MS)
  },
  stop: () => {
    if (timer) clearInterval(timer)
    timer = null
    set({ overview: EMPTY, invites: [] })
  },
}))

// Poll while signed in.
useCareerStore.subscribe((s, prev) => {
  if (s.user && !prev.user) useSocialStore.getState().start()
  else if (!s.user && prev.user) useSocialStore.getState().stop()
})
if (typeof window !== 'undefined' && useCareerStore.getState().user) useSocialStore.getState().start()
