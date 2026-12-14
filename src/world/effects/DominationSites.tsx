import { useMultiplayerStore } from '../../state/multiplayerStore'
import { currentDominationMap, sitesOf } from '../../game/domination'
import { getAirport } from '../../config/airports'

const COLOURS = { none: '#d8e0ea', red: '#ff4a4a', blue: '#4a8cff', contested: '#ffd24a' } as const

/**
 * The three airbases of Domination, each marked by the zone a team must fly in to hold it: a huge cylinder tinted by who holds it (grey
 * while nobody does), a ring at its top, and a tall column so it can be found from far away.
 */
export function DominationSites() {
  const on = useMultiplayerStore((s) => s.mode === 'dogfight' && s.domination && !s.solo && !s.strike)
  const view = useMultiplayerStore((s) => s.combat?.domination)
  if (!on) return null
  return (
    <>
      {sitesOf(currentDominationMap()).map((site) => {
        const state = view?.sites.find((s) => s.id === site.id)
        const colour = state?.contested ? COLOURS.contested : COLOURS[state?.owner ?? 'none']
        const ground = (() => {
          try {
            return getAirport(site.id).elevation
          } catch {
            return 140
          }
        })()
        const fill = Math.max(state?.red ?? 0, state?.blue ?? 0)
        // The live airbase glows; a taken one stays tinted by its owner; the ones still to come are faint.
        const dormant = !!state && !state.active && !state.locked
        const strength = dormant ? 0.35 : 1
        return (
          <group key={site.id} position={[site.x, ground, site.z]}>
            <mesh position={[0, site.ceiling / 2, 0]} frustumCulled={false} renderOrder={3}>
              <cylinderGeometry args={[site.radius, site.radius, site.ceiling, 64, 1, true]} />
              <meshBasicMaterial color={colour} transparent opacity={(0.1 + 0.12 * fill + (state?.active ? 0.08 : 0)) * strength} side={2} depthWrite={false} fog={false} />
            </mesh>
            <mesh position={[0, site.ceiling, 0]} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
              <torusGeometry args={[site.radius, 28, 8, 96]} />
              <meshBasicMaterial color={colour} transparent opacity={0.9 * strength} fog={false} />
            </mesh>
            <mesh position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
              <torusGeometry args={[site.radius, 22, 8, 96]} />
              <meshBasicMaterial color={colour} transparent opacity={0.7 * strength} fog={false} />
            </mesh>
            <mesh position={[0, 2600, 0]} frustumCulled={false} renderOrder={4}>
              <cylinderGeometry args={[40, 60, 5200, 10]} />
              <meshBasicMaterial color={colour} transparent opacity={0.55 * strength} fog={false} />
            </mesh>
          </group>
        )
      })}
    </>
  )
}
