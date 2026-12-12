import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { CanvasTexture, Group, MeshStandardMaterial, SRGBColorSpace, type Mesh } from 'three'
import { useGroundStore, type GroundCommand } from '../../state/groundStore'
import { getTelemetry } from '../../state/telemetry'

type Snapshot = ReturnType<typeof getTelemetry>

interface Button {
  label: string
  command: GroundCommand
  /** Whether it is lit now. */
  lit: (t: Snapshot) => boolean
  /** Only at the stand (the pushback and the engine start belong to the gate procedure). */
  standOnly?: boolean
}

const BUTTONS: Button[] = [
  { label: 'BATT', command: { type: 'switch', name: 'battery' }, lit: (t) => t.cabin.battery },
  { label: 'BEACON', command: { type: 'switch', name: 'beacon' }, lit: (t) => t.cabin.beacon },
  { label: 'SEAT BELT', command: { type: 'switch', name: 'seatbelt' }, lit: (t) => t.cabin.seatbelt },
  { label: 'PUSH BACK', command: { type: 'pushback' }, lit: (t) => !!t.ground?.tug, standOnly: true },
  { label: 'ENG START', command: { type: 'engine' }, lit: (t) => t.ground?.phase === 'starting' || t.ground?.phase === 'taxi', standOnly: true },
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
 * start, each a button that can be clicked in the 3D cockpit. The first three work throughout the flight (take-off and landing leave them as
 * they are); the last two only appear while the aircraft is on its stand with a turnaround to do (a gate departure or arrival).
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
    const t = getTelemetry()
    const g = t.ground
    // The battery, beacon and seat-belt switches are there for the whole flight; the pushback and the engine start only at the stand.
    const atStand = !!g && !!g.services && ['coldDark', 'pushback', 'starting', 'parked', 'parking'].includes(g.phase)
    BUTTONS.forEach((b, i) => {
      const m = meshes.current[i]
      if (m) m.visible = !b.standOnly || atStand
      const on = b.lit(t)
      mats[i].emissive.setRGB(on ? 0.05 : 0, on ? 0.55 : 0, on ? 0.2 : 0)
      mats[i].emissiveIntensity = on ? 1.4 : 0
    })
  })

  const total = BUTTONS.length * W + (BUTTONS.length - 1) * GAP
  return (
    // On the glare-shield to the left of the autopilot strip, tilted up towards the pilot like it.
    <group ref={group} position={[cx - 0.585, -0.058, -0.93]} rotation={[-0.75, 0, 0]}>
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
