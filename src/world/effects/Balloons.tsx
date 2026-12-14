import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Color, Group } from 'three'
import { useBalloonStore } from '../../state/balloonStore'

const ENVELOPE_R = 42
const STRIPES = 8

/** A hot air balloon: a striped envelope, a flame glow under it and a basket, coloured by its hue. */
function Balloon({ hue, seed }: { hue: number; seed: number }) {
  const g = useRef<Group>(null)
  const colours = useMemo(() => [new Color().setHSL(hue / 360, 0.85, 0.55), new Color().setHSL(((hue + 150) % 360) / 360, 0.8, 0.6), new Color(0xfff4e0)], [hue])
  // A gentle bob and sway, so it looks afloat.
  useFrame(({ clock }) => {
    if (!g.current) return
    const t = clock.elapsedTime + seed
    g.current.position.y = Math.sin(t * 0.6) * 6
    g.current.rotation.z = Math.sin(t * 0.4) * 0.04
    g.current.rotation.y = t * 0.05
  })
  return (
    <group ref={g}>
      {Array.from({ length: STRIPES }, (_, i) => (
        <mesh key={i} position={[0, ENVELOPE_R * 1.1, 0]} scale={[1, 1.18, 1]} frustumCulled={false}>
          <sphereGeometry args={[ENVELOPE_R, 12, 18, (i / STRIPES) * Math.PI * 2, (Math.PI * 2) / STRIPES, 0, Math.PI * 0.82]} />
          <meshBasicMaterial color={colours[i % 3 === 2 ? 2 : i % 2]} fog />
        </mesh>
      ))}
      <mesh position={[0, 12, 0]} frustumCulled={false}>
        <sphereGeometry args={[5, 8, 8]} />
        <meshBasicMaterial color="#ffb347" fog={false} />
      </mesh>
      <mesh position={[0, -4, 0]} frustumCulled={false}>
        <boxGeometry args={[9, 7, 9]} />
        <meshBasicMaterial color="#6b4a2b" fog />
      </mesh>
      {/* A faint ring, so a balloon can be found from a long way off. */}
      <mesh position={[0, ENVELOPE_R * 1.1, 0]} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false}>
        <torusGeometry args={[ENVELOPE_R * 2.4, 1.2, 6, 40]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} fog={false} />
      </mesh>
    </group>
  )
}

/** The hot air balloons of the commercial flights and the online free sky: fly up to one to collect it for bonus XP. */
export function Balloons() {
  const list = useBalloonStore((s) => s.list)
  return (
    <>
      {list.map((b) => (
        <group key={b.id} position={[b.x, b.y, b.z]}>
          <Balloon hue={b.hue} seed={b.id * 1.7} />
        </group>
      ))}
    </>
  )
}
