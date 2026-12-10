import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { DoubleSide, type Mesh } from 'three'
import { getTelemetry } from '../state/telemetry'

/** A tall translucent column over the current mission target, so it can be seen from far away. */
export function MissionBeacon() {
  const ref = useRef<Mesh>(null)
  useFrame(() => {
    const m = ref.current
    if (!m) return
    const t = getTelemetry().challenge?.target
    if (!t) {
      m.visible = false
      return
    }
    m.visible = true
    m.position.set(t.x, 1200, t.z)
    const r = Math.max(80, t.radius)
    m.scale.set(r, 1, r)
  })
  return (
    <mesh ref={ref} visible={false} frustumCulled={false} renderOrder={5}>
      <cylinderGeometry args={[1, 1, 2600, 24, 1, true]} />
      <meshBasicMaterial color="#ffd23f" transparent opacity={0.22} side={DoubleSide} depthWrite={false} fog={false} />
    </mesh>
  )
}
