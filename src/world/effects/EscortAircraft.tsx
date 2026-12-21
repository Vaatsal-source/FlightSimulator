import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, useSyncExternalStore } from 'react'
import type { Group } from 'three'
import type { AircraftId } from '../../config/aircraftCatalog'
import type { AircraftRenderState } from '../../simulation/types'
import { getTelemetry, subscribeTelemetry } from '../../state/telemetry'
import { AircraftModel } from '../aircraft/AircraftModel'
import { useNameTag } from '../remote/RemoteAircraft'

/**
 * The receiver of an aerial-refuelling mission: an AI aircraft flying its orbit. The challenge computes where it is (from the sim clock);
 * this only draws it, with a name tag, while the current stage has one. The model is swapped when the next receiver takes over.
 */
export function EscortAircraft({ shadows }: { shadows: boolean }) {
  const key = useSyncExternalStore(subscribeTelemetry, () => {
    const e = getTelemetry().challenge?.escort
    return e ? `${e.model}|${e.name}` : ''
  })
  if (!key) return null
  const [model, name] = key.split('|')
  return <Escort key={key} model={model as AircraftId} name={name} shadows={shadows} />
}

function Escort({ model, name, shadows }: { model: AircraftId; name: string; shadows: boolean }) {
  const group = useRef<Group>(null)
  const tag = useNameTag(name)
  const drawn = useRef('')
  const rs = useMemo<AircraftRenderState & { displayScale: number }>(
    () => ({
      displayScale: 1,
      position: { x: 0, y: 0, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
      velocity: { x: 0, y: 0, z: 0 },
      surfaces: { elevator: 0, aileron: 0, rudder: 0, flaps: 0 },
      engineRpm: 2300,
      aircraftId: model,
      n1: 0.7,
      afterburner: false,
      gearPosition: 0,
      speedbrakePosition: 0,
      thrustVector: 0,
      airspeed: 200,
      onGround: false,
      crashed: false,
      frozen: false,
      teleportId: 0,
    }),
    [model],
  )
  // Before AircraftModel (priority 0) reads the render state.
  useFrame(() => {
    const g = group.current
    if (!g) return
    const e = getTelemetry().challenge?.escort
    g.visible = !!e
    if (!e) return
    const h = e.heading / 2
    const b = e.bank / 2
    // Yaw about up, then roll about the nose (the nose points along -Z).
    rs.orientation.x = Math.sin(h) * Math.sin(b)
    rs.orientation.y = Math.sin(h) * Math.cos(b)
    rs.orientation.z = Math.cos(h) * Math.sin(b)
    rs.orientation.w = Math.cos(h) * Math.cos(b)
    rs.position.x = e.x
    rs.position.y = e.y
    rs.position.z = e.z
    rs.velocity.x = -Math.sin(e.heading) * 200
    rs.velocity.z = -Math.cos(e.heading) * 200
    const key = String(e.near)
    if (drawn.current !== key) {
      drawn.current = key
      tag.draw(false, null, null)
    }
    tag.sprite.position.set(e.x, e.y + 9, e.z)
  }, -1)
  return (
    <group ref={group} visible={false}>
      <AircraftModel renderState={rs} cameraMode="chase" shadows={shadows} />
      <primitive object={tag.sprite} />
    </group>
  )
}
