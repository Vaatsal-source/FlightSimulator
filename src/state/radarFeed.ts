import { createRemotePose } from '../net/remotePoses'
import { radarContacts, type RadarContact } from '../net/radarContacts'
import { remotePoses, useMultiplayerStore } from './multiplayerStore'
import { getTelemetry } from './telemetry'

const pose = createRemotePose()

/** Is the radar on (a dogfight, online or against the AI)? */
export function radarOn(): boolean {
  const s = useMultiplayerStore.getState()
  return s.mode === 'dogfight' && (s.status === 'inSky' || s.status === 'reconnecting')
}

/** What the radar sees right now, for the head-up scope and the cockpit display. */
export function currentRadar(): { contacts: RadarContact[]; locked: boolean } {
  const t = getTelemetry()
  const s = useMultiplayerStore.getState()
  const others = []
  for (const p of s.roster) {
    if (p.id === s.myId || !remotePoses.sample(p.id, performance.now(), pose) || pose.crashed) continue
    others.push({ id: p.id, position: { ...pose.position }, velocity: { ...pose.velocity } })
  }
  return { contacts: radarContacts({ position: t.position, headingDeg: t.headingDeg, groundSpeed: t.groundSpeed, verticalSpeed: t.verticalSpeed }, others), locked: (s.soloView?.lock ?? 0) >= 1 }
}
