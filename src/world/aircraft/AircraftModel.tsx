import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group } from 'three'
import { getAircraft, type AircraftId } from '../../config/aircraftCatalog'
import { visualScaleFor } from '../../config/delhiScale'
import type { CameraMode } from '../../game/types'
import type { AircraftRenderState } from '../../simulation/types'
import { createAircraftRig } from './index'
import type { AircraftRig } from './rigTypes'
import { fxBus } from '../../state/fxBus'
import { useGameStore } from '../../state/gameStore'
import { createAircraftLights, type AircraftLights } from './aircraftLights'

interface Current {
  id: AircraftId
  shadows: boolean
  rig: AircraftRig
  lights?: AircraftLights | null
}

let lightTime = 0

/**
 * Draws the aircraft named by renderState.aircraftId. The render state is
 * mutated in place every frame (no React re-render), so the model is swapped
 * inside useFrame: the old rig is disposed when the id (or shadow setting)
 * changes, and on unmount.
 */
export function AircraftModel({
  renderState,
  cameraMode,
  shadows,
}: {
  renderState: AircraftRenderState & { displayScale?: number }
  cameraMode: CameraMode
  shadows: boolean
}) {
  const holder = useMemo(() => new Group(), [])
  const current = useRef<Current | null>(null)

  useEffect(
    () => () => {
      const c = current.current
      if (c) {
        holder.remove(c.rig.root)
        c.rig.dispose()
        current.current = null
      }
    },
    [holder],
  )

  useFrame((_, dt) => {
    const rs = renderState
    holder.visible = !(rs.crashed && fxBus.crash.breakup)
    let c = current.current
    if (!c || c.id !== rs.aircraftId || c.shadows !== shadows) {
      if (c) {
        holder.remove(c.rig.root)
        c.rig.dispose()
      }
      c?.lights?.dispose()
      c = { id: rs.aircraftId, shadows, rig: createAircraftRig(rs.aircraftId, shadows), lights: undefined }
      holder.add(c.rig.root)
      current.current = c
    }
    c.rig.update(rs, rs.crashed ? 'chase' : cameraMode, dt)
    const tod = useGameStore.getState().settings.timeOfDay
    const nightNow = tod === 'night' ? 1 : tod === 'evening' ? 0.6 : 0
    if (c.lights === undefined) {
      c.lights = createAircraftLights(rs.aircraftId)
      if (c.lights) c.rig.root.add(c.lights.group)
    }
    if (c.lights) {
      lightTime += dt
      c.lights.update(rs, cameraMode === 'cockpit', nightNow, lightTime)
    }
    if (rs.displayScale !== undefined) c.rig.root.scale.setScalar(rs.displayScale)
    else {
      // The Delhi map draws large aircraft smaller; they are shrunk about the centre of gravity, so lowered by the gear that would otherwise hang in the air.
      const info = getAircraft(rs.aircraftId).geometry
      const k = visualScaleFor(info.wingspan)
      c.rig.root.scale.setScalar(k)
      if (k !== 1) c.rig.root.translateY(-(1 - k) * -info.gear.mainLeft.y)
    }
  })

  return <primitive object={holder} />
}
