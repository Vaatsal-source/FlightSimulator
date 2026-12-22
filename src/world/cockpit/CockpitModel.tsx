import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PMREMGenerator, Quaternion, Raycaster, Vector2, Vector3 } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { getAircraft } from '../../config/aircraftCatalog'
import type { AircraftRenderState } from '../../simulation/types'
import { useAutopilotStore } from '../../state/autopilotStore'
import { useGameStore } from '../../state/gameStore'
import { setControlLabels, type LabelItem } from '../../components/controlLabelLayer'
import { HOTSPOT_LABEL, isEmergency, isExtra } from '../../game/departureProcedure'
import { useProcedure } from '../../state/procedureStore'
import { getTelemetry } from '../../state/telemetry'
import { CockpitSwitches } from './CockpitSwitches'
import { hasPanelDeck } from './heavyModel'
import { cockpitSpecFor } from './cockpitSpec'
import { buildCockpit, type Cockpit } from './buildCockpit'
import type { PanelState } from './canvasKit'

const _q = new Quaternion()
const _eye = new Vector3()
const _proj = new Vector3()

/**
 * The 3D flight deck, drawn only in the cockpit view. It is rigid with the
 * aircraft: each frame it takes the aircraft's position and orientation, so
 * the pilot's head (see CameraRig) moves against it.
 */
export function CockpitModel({ renderState }: { renderState: AircraftRenderState }) {
  const id = renderState.aircraftId
  const info = useMemo(() => getAircraft(id), [id])
  // Built in an effect, not in render: React StrictMode runs effect cleanups
  // (which dispose the deck) before re-running the effect, so each run needs a fresh one.
  const gl = useThree((st) => st.gl)
  const [cockpit, setCockpit] = useState<Cockpit | null>(null)
  useEffect(() => {
    // Soft, even interior light (a studio-style environment) so the panels have shape instead of one flat tone.
    const pmrem = new PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const env = pmrem.fromScene(room, 0.04)
    const built = buildCockpit(id, { envMap: env.texture, redrawMs: 60 })
    setCockpit(built)
    return () => {
      built.dispose()
      env.dispose()
      room.dispose()
      pmrem.dispose()
      setCockpit(null)
    }
  }, [id, gl])
  // Pointing at and pressing the controls of the guided departure. A click is a press that did not become a drag (the drag looks around).
  const camera = useThree((st) => st.camera)
  useEffect(() => {
    if (!cockpit?.pick) return
    const el = gl.domElement
    const ray = new Raycaster()
    const ndc = new Vector2()
    let down: { x: number; y: number; t: number } | null = null
    const at = (e: PointerEvent): ReturnType<NonNullable<Cockpit['pick']>> => {
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1))
      ray.setFromCamera(ndc, camera)
      return cockpit.pick?.(ray) ?? null
    }
    const move = (e: PointerEvent): void => {
      if (e.buttons !== 0) return
      const id = at(e)
      useProcedure.getState().setHover(id, e.clientX, e.clientY)
      el.style.cursor = id ? 'pointer' : ''
    }
    const dn = (e: PointerEvent): void => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY, t: performance.now() }
    }
    const up = (e: PointerEvent): void => {
      const d = down
      down = null
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || performance.now() - d.t > 500) return
      const id = at(e)
      if (id) useProcedure.getState().press(id)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', dn)
    el.addEventListener('pointerup', up)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', dn)
      el.removeEventListener('pointerup', up)
      el.style.cursor = ''
      useProcedure.getState().setHover(null)
    }
  }, [cockpit, gl, camera])
  const panel = useMemo<PanelState>(
    () => ({
      t: getTelemetry(),
      units: 'imperial',
      speeds: info.speeds,
      engines: info.engines,
      ap: { ap: false, athr: false, vertical: 'ALT', targets: { speed: 0, headingDeg: 0, altitude: 0, verticalSpeed: 0 } },
    }),
    [info],
  )

  // The training labels: the controls are projected to the screen a few times a second and handed to the label layer.
  const labelFrame = useRef(0)
  const labelsShown = useRef(false)
  useFrame(({ camera: cam }) => {
    if (!cockpit?.anchors) return
    const st = useProcedure.getState()
    if (st.labelMode !== 'training') {
      if (labelsShown.current) setControlLabels([])
      labelsShown.current = false
      return
    }
    if (++labelFrame.current % 3 !== 0) return
    const rect = gl.domElement.getBoundingClientRect()
    const glowing = (st.enabled ? st.proc : null)?.glowing() ?? []
    const items: LabelItem[] = []
    cockpit.anchors((id, world) => {
      const current = glowing.includes(id)
      // The training labels are for the controls of the departure (and the fire controls, in red); the other switches name themselves under the pointer.
      if (isExtra(id) && !current) return
      _proj.copy(world).project(cam)
      if (_proj.z > 1 || Math.abs(_proj.x) > 1.02 || Math.abs(_proj.y) > 1.02 || cam.position.distanceTo(world) > 2.6) return
      items.push({ id, text: HOTSPOT_LABEL[id], x: rect.left + (_proj.x * 0.5 + 0.5) * rect.width, y: rect.top + (-_proj.y * 0.5 + 0.5) * rect.height, current, emergency: isEmergency(id) })
    })
    setControlLabels(items)
    labelsShown.current = true
  })

  useFrame(() => {
    if (!cockpit) return
    const rs = renderState
    cockpit.root.visible = !rs.crashed
    if (rs.crashed) return
    _q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
    const e = info.geometry.eyePoint
    _eye.set(e.x, e.y, e.z).applyQuaternion(_q)
    cockpit.root.position.set(rs.position.x + _eye.x, rs.position.y + _eye.y, rs.position.z + _eye.z)
    cockpit.root.quaternion.copy(_q)

    const t = getTelemetry()
    const ap = useAutopilotStore.getState()
    panel.t = t
    panel.units = useGameStore.getState().settings.units
    panel.ap.ap = ap.ap
    panel.ap.athr = ap.athr
    panel.ap.vertical = ap.annunciation
    panel.ap.targets = ap.targets
    cockpit.update(panel, { pitch: t.stick.pitch, roll: t.stick.roll, yaw: t.stick.yaw, throttle: t.throttle })
  })

  // Airliners get a row of clickable pre-start buttons on the glare-shield (battery, beacon, seat belts, pushback, engine start).
  const cx = -info.geometry.eyePoint.x
  return cockpit ? <primitive object={cockpit.root}>{cockpitSpecFor(id).style === 'airliner' && !hasPanelDeck(id) && <CockpitSwitches cx={cx} />}</primitive> : null
}
