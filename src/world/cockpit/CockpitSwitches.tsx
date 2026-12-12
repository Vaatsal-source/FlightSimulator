import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { CanvasTexture, Group, MeshStandardMaterial, SRGBColorSpace, type Mesh } from 'three'
import { useGroundStore, type GroundCommand } from '../../state/groundStore'
import { getTelemetry } from '../../state/telemetry'

interface Button {
  label: string
  command: GroundCommand
  /** Whether it is lit now, from the services' state. */
  lit: (g: NonNullable<ReturnType<typeof getTelemetry>['ground']>) => boolean
}

const BUTTONS: Button[] = [
  { label: 'BATT', command: { type: 'switch', name: 'battery' }, lit: (g) => !!g.services?.battery },
  { label: 'BEACON', command: { type: 'switch', name: 'beacon' }, lit: (g) => !!g.services?.beacon },
  { label: 'SEAT BELT', command: { type: 'switch', name: 'seatbelt' }, lit: (g) => !!g.services?.seatbelt },
  { label: 'PUSH BACK', command: { type: 'pushback' }, lit: (g) => !!g.tug },
  { label: 'ENG START', command: { type: 'engine' }, lit: (g) => g.phase === 'starting' || g.phase === 'taxi' },
]

const W = 0.095
const H = 0.058
const GAP = 0.0125

function labelTexture(text: string): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#3a4658'
  g.fillRect(0, 0, 256, 128)
  g.strokeStyle = '#d7deea'
  g.lineWidth = 10
  g.strokeRect(5, 5, 246, 118)
  g.fillStyle = '#ffffff'
  g.font = 'bold 52px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const words = text.split(' ')
  if (words.length === 2) {
    g.fillText(words[0], 128, 40)
    g.fillText(words[1], 128, 88)
  } else g.fillText(text, 128, 64)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

/**
 * The pre-start panel on the glare-shield of an airliner: the battery, beacon and seat-belt switches, the pushback request and the engine
 * start, each a button that can be clicked in the 3D cockpit. They do what the turnaround panel's buttons do, and only appear while the
 * aircraft is on its stand with a turnaround to do (a gate departure or arrival).
 */
export function CockpitSwitches({ cx }: { cx: number }) {
  const group = useRef<Group>(null)
  const meshes = useRef<(Mesh | null)[]>([])
  const textures = useMemo(() => BUTTONS.map((b) => labelTexture(b.label)), [])
  const mats = useMemo(() => textures.map((t) => new MeshStandardMaterial({ map: t, emissive: 0x000000, emissiveMap: t, roughness: 0.6 })), [textures])
  useEffect(
    () => () => {
      for (const t of textures) t.dispose()
      for (const m of mats) m.dispose()
    },
    [textures, mats],
  )

  useFrame(() => {
    const g = getTelemetry().ground
    const g3 = group.current
    if (!g3) return
    const show = !!g && !!g.services && ['coldDark', 'pushback', 'starting', 'parked', 'parking'].includes(g.phase)
    g3.visible = show
    if (!show || !g) return
    BUTTONS.forEach((b, i) => {
      const on = b.lit(g)
      mats[i].emissive.setRGB(on ? 0.05 : 0, on ? 0.55 : 0, on ? 0.2 : 0)
      mats[i].emissiveIntensity = on ? 1.4 : 0
    })
  })

  const total = BUTTONS.length * W + (BUTTONS.length - 1) * GAP
  return (
    // On the glare-shield to the left of the autopilot strip, tilted up towards the pilot like it.
    <group ref={group} position={[cx - 0.585, -0.058, -0.93]} rotation={[-0.75, 0, 0]} visible={false}>
      {BUTTONS.map((b, i) => (
        <mesh
          key={b.label}
          ref={(m) => {
            meshes.current[i] = m
          }}
          position={[-total / 2 + W / 2 + i * (W + GAP), 0, 0]}
          material={mats[i]}
          onClick={(e) => {
            e.stopPropagation()
            useGroundStore.getState().send(b.command)
          }}
          onPointerOver={(e) => {
            e.stopPropagation()
            document.body.style.cursor = 'pointer'
          }}
          onPointerOut={() => {
            document.body.style.cursor = ''
          }}
        >
          <boxGeometry args={[W, H, 0.012]} />
        </mesh>
      ))}
    </group>
  )
}
