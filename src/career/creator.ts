/**
 * Creator privilege: the game's author holds the Commercial and Airline Transport Pilot Licences (and the ones they build on) from the
 * first sign-in. Keyed on the in-game name only; no personal details are kept here. Pure.
 */

import type { PlayerProgress } from './types'

const CREATOR_NAMES: readonly string[] = ['maverick']
const CREATOR_LICENCES: readonly string[] = ['ppl', 'ir', 'cpl', 'atpl']

export const isCreator = (username: string | undefined | null): boolean => !!username && CREATOR_NAMES.includes(username.trim().toLowerCase())

/** The progress with the creator's licences added (no XP is paid for them); unchanged for anyone else. */
export function withCreatorLicences(p: PlayerProgress, username: string | undefined | null): PlayerProgress {
  if (!isCreator(username) || CREATOR_LICENCES.every((id) => id in p.certifications)) return p
  const now = Date.now()
  const certifications = { ...p.certifications }
  for (const id of CREATOR_LICENCES) certifications[id] ??= now
  return { ...p, certifications }
}
