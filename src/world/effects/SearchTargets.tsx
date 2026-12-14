import { useMultiplayerStore } from '../../state/multiplayerStore'
import { currentDominationMap } from '../../game/domination'
import { STRIKE_LEVELS, strikeTargets } from '../../game/searchDestroy'

/**
 * Search and Destroy: each target of this team's list is a bullseye on the ground, as wide as the area that counts as a hit, with a tall
 * orange beam so it can be found from far away. A target the team has destroyed turns green and dim.
 */
export function SearchTargets() {
  const strike = useMultiplayerStore((s) => (s.mode === 'dogfight' && s.domination && !s.solo ? s.strike : null))
  const done = useMultiplayerStore((s) => s.combat?.strike?.done[s.team])
  const level = useMultiplayerStore((s) => s.combat?.strike?.difficulty ?? s.strike?.difficulty)
  if (!strike) return null
  const radius = STRIKE_LEVELS[level ?? strike.difficulty].radius
  return (
    <>
      {strikeTargets(currentDominationMap().id).map((t) => {
        const hit = done?.includes(t.id) ?? false
        const colour = hit ? '#46d36a' : '#ff9a2e'
        return (
          <group key={t.id} position={[t.x, t.y + 1.5, t.z]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
              <ringGeometry args={[radius * 0.82, radius, 48]} />
              <meshBasicMaterial color={colour} transparent opacity={hit ? 0.35 : 0.95} side={2} depthWrite={false} fog={false} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
              <ringGeometry args={[radius * 0.28, radius * 0.4, 32]} />
              <meshBasicMaterial color={colour} transparent opacity={hit ? 0.35 : 0.95} side={2} depthWrite={false} fog={false} />
            </mesh>
            <mesh position={[0, 6, 0]} frustumCulled={false}>
              <boxGeometry args={[radius * 0.3, 12, radius * 0.3]} />
              <meshStandardMaterial color={hit ? '#2d4d38' : '#5a3b22'} />
            </mesh>
            <mesh position={[0, 1200, 0]} frustumCulled={false} renderOrder={4}>
              <cylinderGeometry args={[20, 30, 2400, 8]} />
              <meshBasicMaterial color={colour} transparent opacity={hit ? 0.12 : 0.55} fog={false} />
            </mesh>
          </group>
        )
      })}
    </>
  )
}
