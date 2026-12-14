/**
 * The pilot's career in the browser: who is signed in, their progress, and what the last flight earned. A guest keeps progress on this
 * device; a signed-in pilot's progress is also saved to the server (merged, so playing on two devices loses nothing).
 */

import { create } from 'zustand'
import type { AircraftId } from '../config/aircraftCatalog'
import { ApiError, fetchMe, leagueSubmit, nameAvailable, pushProgress, saveAvatar } from './api'
import { imageToAvatar } from './avatar'
import { currentUser, getToken, signIn, signOut, signUp } from './neonAuth'
import {
  mergeProgress,
  recordDogfight,
  recordFlight,
  recordMission,
  recordBalloon,
  recordRace,
  FREE_TASK_PREFIX,
  sanitizeProgress,
  setAirline,
  type FlightSummary,
  type Outcome,
} from './progress'
import { currentAirline, isCivilMission } from './airlines'

/** A free-flight task pays this share of the career mission's XP. */
const FREE_TASK_XP = 0.35
import type { Sortie } from './airforce'
import type { StrikeDifficulty } from '../game/searchDestroy'
import { withCreatorLicences } from './creator'
import { emptyProgress, type MissionKind, type PlayerProgress, type RaceKind } from './types'

const PROGRESS_KEY = 'flysim-career-v1'
const SESSION_KEY = 'flysim-session-v1'
const AVATAR_KEY = 'flysim-avatar-v1'

export interface SignedIn {
  username: string
}

export type SyncState = 'guest' | 'synced' | 'saving' | 'offline'

interface CareerState {
  user: SignedIn | null
  progress: PlayerProgress
  /** Profile picture (small data URL), or null. Kept on this device and, when signed in, in the account. */
  avatar: string | null
  sync: SyncState
  /** The last thing that earned XP, for the "you earned" panel; cleared when it is dismissed. */
  lastOutcome: (Outcome & { title: string }) | null
  error: string | null
  busy: boolean

  /** Create an account (email, password and the pilot name shown to others). */
  register(email: string, password: string, username: string): Promise<boolean>
  login(email: string, password: string): Promise<boolean>
  logout(): void
  /** Re-read the account from the server (after the page loads). */
  restore(): Promise<void>
  dismissOutcome(): void
  /** Choose a profile picture from a file (cropped and shrunk), or null to remove it. */
  setAvatar(file: File | null): Promise<void>
  flight(summary: FlightSummary): Outcome
  mission(m: { kind: MissionKind; id: string; title: string; aircraft: AircraftId; score: number; success: boolean; night?: boolean }): Outcome
  /** A hot air balloon collected: bonus XP. */
  balloon(aircraft: AircraftId): Outcome
  race(r: { kind: RaceKind; key: string; aircraft: AircraftId; finished: boolean; place: number | null; score: number }): Outcome
  dogfight(d: { aircraft: AircraftId; kills: number; deaths: number; won: boolean; solo?: Sortie['solo']; strike?: { difficulty: StrikeDifficulty; hits: number } }): Outcome
  /** Join an airline (the career rank must be high enough), or leave the current one with null. */
  joinAirline(id: string | null): void
  /** Send a league score (signed-in pilots; a guest's score stays local). */
  submitLeague(event: string, score: number): Promise<number | null>
}

function readJson<T>(key: string): T | null {
  try {
    const raw = globalThis.localStorage?.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, JSON.stringify(value))
  } catch {
    // storage blocked or full: the progress still lives in memory
  }
}

let pushTimer: ReturnType<typeof setTimeout> | null = null

export const useCareerStore = create<CareerState>()((set, get) => {
  const commit = (outcome: Outcome, title: string): Outcome => {
    writeJson(PROGRESS_KEY, outcome.progress)
    // XP now arrives in small pieces while you play: a piece that comes before the last one was dismissed is added to it.
    const prev = get().lastOutcome
    const next =
      outcome.xpGained > 0 || outcome.rankUp || outcome.afGained > 0
        ? prev
          ? {
              ...outcome,
              title,
              xpGained: prev.xpGained + outcome.xpGained,
              achievements: [...prev.achievements, ...outcome.achievements],
              certifications: [...prev.certifications, ...outcome.certifications],
              rankUp: outcome.rankUp ?? prev.rankUp,
              afGained: prev.afGained + outcome.afGained,
              afRankUp: outcome.afRankUp ?? prev.afRankUp,
            }
          : { ...outcome, title }
        : prev
    set({ progress: outcome.progress, lastOutcome: next })
    schedulePush()
    return outcome
  }

  /** Save to the server a few seconds after the last change (a flight ends in a burst of events). */
  const schedulePush = (): void => {
    const { user } = get()
    if (!user) return
    if (pushTimer) clearTimeout(pushTimer)
    set({ sync: 'saving' })
    pushTimer = setTimeout(async () => {
      pushTimer = null
      const u = get().user
      if (!u) return
      try {
        const token = await getToken()
        if (!token) throw new ApiError('Signed out', 401)
        // What comes back is the server's copy: a server that does not know a newer field (the airline, the Air Force points) drops it, so
        // what is held here is merged back in, and a choice made while the save was in flight is not lost either.
        const merged = mergeProgress(await pushProgress(token, get().progress), get().progress)
        writeJson(PROGRESS_KEY, merged)
        set({ progress: merged, sync: 'synced' })
      } catch (e) {
        // A missing or refused token is only a sign-out when the sign-in service says there is no session; a service that cannot be
        // reached (a sleeping tab, a dropped connection) leaves the pilot signed in and saves later.
        if (e instanceof ApiError && e.status === 401 && (await currentUser()) === null) {
          writeJson(SESSION_KEY, null)
          set({ user: null, sync: 'guest', error: 'Your session expired: sign in again to keep saving' })
        } else set({ sync: 'offline' })
      }
    }, 2500)
  }

  const enter = async (username: string): Promise<void> => {
    const user = { username }
    writeJson(SESSION_KEY, user)
    // What is on this device joins what is in the account.
    let progress = get().progress
    try {
      const token = await getToken()
      if (token) {
        const me = await fetchMe(token)
        progress = mergeProgress(progress, me.progress)
        if (me.user.avatar) {
          writeJson(AVATAR_KEY, me.user.avatar)
          set({ avatar: me.user.avatar })
        } else if (get().avatar) void saveAvatar(token, get().avatar).catch(() => {})
      }
    } catch (e) {
      // The name belongs to another pilot: this sign-in is refused (the account is signed out again).
      if (e instanceof ApiError && e.status === 409) {
        void signOut()
        throw e
      }
      // offline: the device copy is kept and pushed later
    }
    progress = withCreatorLicences(progress, username)
    writeJson(PROGRESS_KEY, progress)
    set({ user, progress, sync: 'saving', error: null })
    schedulePush()
  }

  const run = (fn: () => Promise<{ name: string }>) => async (): Promise<boolean> => {
    set({ busy: true, error: null })
    try {
      await enter((await fn()).name)
      return true
    } catch (e) {
      set({ error: e instanceof Error ? e.message : 'Something went wrong' })
      return false
    } finally {
      set({ busy: false })
    }
  }

  return {
    user: readJson<SignedIn>(SESSION_KEY),
    progress: sanitizeProgress(readJson(PROGRESS_KEY) ?? emptyProgress()),
    avatar: readJson<string>(AVATAR_KEY),
    sync: readJson<SignedIn>(SESSION_KEY) ? 'saving' : 'guest',
    lastOutcome: null,
    error: null,
    busy: false,

    register: async (email, password, username) => {
      if (!(await nameAvailable(username))) {
        set({ error: 'That pilot name is already taken: choose another one' })
        return false
      }
      return run(() => signUp(email, password, username))()
    },
    login: (email, password) => run(() => signIn(email, password))(),
    logout: () => {
      if (pushTimer) clearTimeout(pushTimer)
      void signOut()
      writeJson(SESSION_KEY, null)
      writeJson(AVATAR_KEY, null)
      set({ user: null, avatar: null, sync: 'guest', error: null })
    },
    restore: async () => {
      if (!get().user) {
        // Back from Google (or signed in on another tab): the cookie says who it is.
        const back = await currentUser()
        if (back && back !== 'unreachable') await enter(back.name)
        return
      }
      // The session cookie decides: a signed-out browser goes back to guest (progress stays on the device).
      const who = await currentUser()
      if (who === 'unreachable') {
        // Cannot ask right now: stay signed in on the saved session and try again later.
        set({ sync: 'offline' })
        return
      }
      if (!who) {
        writeJson(SESSION_KEY, null)
        set({ user: null, sync: 'guest' })
        return
      }
      try {
        const token = await getToken()
        if (!token) throw new ApiError('Signed out', 401)
        const me = await fetchMe(token)
        const progress = withCreatorLicences(mergeProgress(get().progress, me.progress), who.name)
        if (me.user.avatar) {
          writeJson(AVATAR_KEY, me.user.avatar)
          set({ avatar: me.user.avatar })
        }
        writeJson(PROGRESS_KEY, progress)
        set({ user: { username: who.name }, progress, sync: 'synced' })
        schedulePush()
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          void signOut()
          writeJson(SESSION_KEY, null)
          set({ user: null, sync: 'guest', error: e.message })
        } else set({ sync: 'offline' })
      }
    },
    setAvatar: async (file) => {
      try {
        const avatar = file ? await imageToAvatar(file) : null
        writeJson(AVATAR_KEY, avatar)
        set({ avatar, error: null })
        if (get().user) {
          const token = await getToken()
          if (token) await saveAvatar(token, avatar)
        }
      } catch (e) {
        set({ error: e instanceof Error ? e.message : 'Could not save the picture' })
      }
    },
    dismissOutcome: () => set({ lastOutcome: null }),
    // The airline's perks apply to civil flying only: a commercial job or civil mission flight, and a civil mission's result.
    flight: (summary) => {
      const airline = summary.commercial ? currentAirline(get().progress) : null
      return commit(recordFlight(get().progress, summary, Date.now(), 1 + (airline?.perks.xp ?? 0)), summary.title)
    },
    mission: (m) => {
      const airline = isCivilMission(m.kind) ? currentAirline(get().progress) : null
      const bonus = airline && m.success ? airline.perks.score : 0
      return commit(recordMission(get().progress, { ...m, score: Math.min(1000, m.score + bonus) }, Date.now(), (1 + (airline?.perks.xp ?? 0)) * (m.id.startsWith(FREE_TASK_PREFIX) ? FREE_TASK_XP : 1)), m.title)
    },
    balloon: (aircraft) => commit(recordBalloon(get().progress, aircraft, Date.now(), 1), 'Hot air balloon'),
    race: (r) => commit(recordRace(get().progress, r), r.kind === 'reno' ? 'Reno air race' : 'Air rally'),
    dogfight: (d) => commit(recordDogfight(get().progress, d), 'Dogfight'),
    joinAirline: (id) => {
      const next = setAirline(get().progress, id)
      if (next === get().progress) return
      writeJson(PROGRESS_KEY, next)
      set({ progress: next })
      schedulePush()
    },
    submitLeague: async (event, score) => {
      const u = get().user
      if (!u) return null
      try {
        const token = await getToken()
        return token ? (await leagueSubmit(token, event, score)).place : null
      } catch {
        return null
      }
    },
  }
})
