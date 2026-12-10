import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import type { Group } from 'three'
import { maritimeRoutes, shipPositionAt, type ShipRoute } from '../../game/maritime'
import { getTelemetry } from '../../state/telemetry'

const HULL: Record<ShipRoute['kind'], string> = { cargo: '#3b4a5c', tanker: '#7a2f2a', ferry: '#e8eef6' }

function Ship({ route }: { route: ShipRoute }) {
  const ref = useRef<Group>(null)
  useFrame(() => {
    const g = ref.current
    if (!g) return
    const p = shipPositionAt(route, getTelemetry().simTime)
    g.position.set(p.x, 0, p.z)
    g.rotation.y = p.heading
  })
  const L = route.length
  const W = L * 0.16
  return (
    <group ref={ref}>
      <mesh position={[0, 4, 0]}>
        <boxGeometry args={[W, 8, L]} />
        <meshStandardMaterial color={HULL[route.kind]} roughness={0.7} />
      </mesh>
      <mesh position={[0, 14, -L * 0.3]}>
        <boxGeometry args={[W * 0.8, 12, L * 0.14]} />
        <meshStandardMaterial color="#e9edf2" roughness={0.8} />
      </mesh>
      {route.kind === 'cargo' && (
        <mesh position={[0, 11, L * 0.1]}>
          <boxGeometry args={[W * 0.9, 6, L * 0.5]} />
          <meshStandardMaterial color="#b4492f" roughness={0.8} />
        </mesh>
      )}
    </group>
  )
}

/** Ships sailing out of the seaports: they give the sea something to look at and the search and rescue missions something to find. */
export function MaritimeTraffic() {
  const routes = useMemo(() => maritimeRoutes(), [])
  return (
    <>
      {routes.map((r) => (
        <Ship key={r.id} route={r} />
      ))}
    </>
  )
}
