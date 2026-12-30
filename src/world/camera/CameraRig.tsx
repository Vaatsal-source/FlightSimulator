import { WORLD_ID } from '../../config/worldId'
import { visualScaleFor } from '../../config/delhiScale'
import { useAir } from '../environment/airContext'
import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { getAircraft, isFighter, type AircraftId } from '../../config/aircraftCatalog'
import type { CameraMode } from '../../game/types'
import type { AircraftRenderState, TerrainSampler } from '../../simulation/types'
import { fxBus } from '../../state/fxBus'
import { playFlyby } from '../../audio/combatSounds'
import { useGameStore } from '../../state/gameStore'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import type { Flyby } from '../remote/Flyby'
import { getTelemetry } from '../../state/telemetry'
import { hasModelledDeck } from '../cockpit/heavyModel'
import { bodyView, type BodyView } from './bodyViews'
import { HeadMotion, LOOK_PITCH_MAX, LOOK_PITCH_MIN, LOOK_YAW_LIMIT } from '../cockpit/headMotion'

const FOV: Record<CameraMode, number> = { chase: 62, cockpit: 72, free: 60, engine: 52, wing: 68 }
const MIN_ABOVE_GROUND = 2
/** How much of the catalogue's chase distance and height is used. */
const CHASE_CLOSER = 0.68
const CHASE_OFFSET_K = 3.5 // 1/s, damping of the camera swing
const CHASE_LOOK_K = 6
/** Look-ahead point distance, as a multiple of the chase distance. */
const CHASE_LOOK_AHEAD_K = 1.2
/** Free-orbit zoom limits as multiples of the aircraft length. */
const ORBIT_MIN_K = 0.5
const ORBIT_MAX_K = 2.2
const ORBIT_START_K = 1.2
const FAR_PLANE = 60000
/** The view widens with speed (degrees at full speed), which is most of what makes a fast aircraft feel fast. */
const SPEED_FOV: Record<CameraMode, number> = { chase: 6, cockpit: 4, free: 0, engine: 0, wing: 0 }
const SPEED_FOV_FROM = 70
const SPEED_FOV_TO = 330

// Scratch objects (no per-frame allocation).
const _q = new Quaternion()
const _fwd = new Vector3()
const _fh = new Vector3()
const _target = new Vector3()
const _look = new Vector3()
const _eye = new Vector3()
const _headEuler = new Euler(0, 0, 0, 'YXZ')
const _headQ = new Quaternion()
const _eyeW = new Vector3()
/** The body-fixed views of the aircraft and mode last asked for. */
const bodyViewCache: { key: string; view: BodyView | null } = { key: '', view: null }

interface RigState {
  /** Cockpit: the pilot's head (sag, bumps, look) and where a drag asks it to look. */
  head: HeadMotion
  lookYaw: number
  lookPitch: number
  /** The look of the engine and wing views, eased towards the drag. */
  viewYaw: number
  viewPitch: number
  teleportId: number
  aircraftId: AircraftId | null
  /** Smoothed forward acceleration (m/s²) and the speed it is measured from. */
  surge: number
  lastSpeed: number
  mode: CameraMode | null
  offset: Vector3
  lookOffset: Vector3
  lastFh: Vector3
  yaw: number
  pitch: number
  dist: number
  /** Extra field of view from speed (deg), eased. */
  fovKick: number
  /** The last crash the camera has felt, and how hard it is still shaking. */
  crashAge: number
  crashDirection: Vector3
  crashSeen: number
  hitSeen: number
  shake: number
  /** Mach number last frame, to feel the sound barrier go by. */
  lastMach: number
}

interface CameraRigProps {
  flyby: Flyby
  renderState: AircraftRenderState
  terrain: TerrainSampler
  mode: CameraMode
  mouseSensitivity: number
}

/** Drives the R3F default camera (chase / cockpit / free orbit). Place before Sky/Ocean so they follow the final camera pose. */
export function CameraRig({ renderState, terrain, mode, mouseSensitivity, flyby }: CameraRigProps) {
  const air = useAir()
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const gl = useThree((s) => s.gl)
  const sens = useRef(mouseSensitivity)
  sens.current = mouseSensitivity
  /** Zoom limits of the current aircraft, read by the wheel handler. */
  const limits = useRef({ min: 8, max: 80 })

  const rig = useRef<RigState>({
    head: new HeadMotion(),
    lookYaw: 0,
    lookPitch: 0,
    viewYaw: 0,
    viewPitch: 0,
    teleportId: Number.NaN,
    aircraftId: null,
    mode: null,
    offset: new Vector3(0, 3.5, 14),
    lookOffset: new Vector3(),
    lastFh: new Vector3(0, 0, -1),
    yaw: 0,
    pitch: 0.25,
    dist: 25,
    fovKick: 0, surge: 0, lastSpeed: 0,
    crashAge: 0,
    crashDirection: new Vector3(0, 0, -1),
    crashSeen: fxBus.crash.id,
    hitSeen: fxBus.hitShake.id,
    shake: 0,
    lastMach: 0,
  })

  // Free-look pointer controls.
  useEffect(() => {
    if (mode === 'chase') return
    const looksFromBody = mode === 'cockpit' || mode === 'engine' || mode === 'wing'
    const el = gl.domElement
    let dragging = false
    let lastX = 0
    let lastY = 0
    const down = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      lastY = e.clientY
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        /* pointer may already be gone */
      }
    }
    const move = (e: PointerEvent) => {
      if (!dragging) return
      const r = rig.current
      const k = 0.005 * sens.current
      if (looksFromBody) {
        // Look where you drag; the head returns to centre on release.
        r.lookYaw = Math.max(-LOOK_YAW_LIMIT, Math.min(LOOK_YAW_LIMIT, r.lookYaw + (e.clientX - lastX) * k))
        r.lookPitch = Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, r.lookPitch - (e.clientY - lastY) * k))
      } else {
        r.yaw -= (e.clientX - lastX) * k
        r.pitch = Math.max(-1.45, Math.min(1.45, r.pitch + (e.clientY - lastY) * k))
      }
      lastX = e.clientX
      lastY = e.clientY
    }
    const up = (e: PointerEvent) => {
      dragging = false
      // The head stays where it was turned; a double-click brings it back to centre.
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
    const wheel = (e: WheelEvent) => {
      if (looksFromBody) return
      e.preventDefault()
      const r = rig.current
      r.dist = Math.max(limits.current.min, Math.min(limits.current.max, r.dist * Math.exp(e.deltaY * 0.001)))
    }
    // For the dev harness: point the head from a script.
    if (import.meta.env.DEV) (window as unknown as { __flysimLook?: (yaw: number, pitch: number) => void }).__flysimLook = (yaw, pitch) => void Object.assign(rig.current, { lookYaw: yaw, lookPitch: pitch })
    const recentre = () => {
      if (!looksFromBody) return
      rig.current.lookYaw = 0
      rig.current.lookPitch = 0
    }
    const ctx = (e: Event) => e.preventDefault()
    el.addEventListener('pointerdown', down)
    el.addEventListener('dblclick', recentre)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('contextmenu', ctx)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('dblclick', recentre)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('contextmenu', ctx)
    }
  }, [mode, gl])

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const rs = renderState
    const r = rig.current
    const p = rs.position

    const info = getAircraft(rs.aircraftId)
    const length = info.geometry.length
    // The chase camera sits closer to the aircraft than the catalogue's distance (which was set for a wide view).
    // A dogfight keeps the original, farther chase view (to see the enemy), everything else the closer one.
    const closer = (useMultiplayerStore.getState().mode === 'dogfight' && useMultiplayerStore.getState().status !== 'idle') ? 1 : CHASE_CLOSER
    // In New Delhi the aircraft is drawn smaller (delhiScale.ts): the chase camera comes in with it.
    const drawn = WORLD_ID === 'delhi' ? visualScaleFor(info.geometry.wingspan) : 1
    const chaseDistance = info.camera.chaseDistance * closer * drawn
    const chaseHeight = info.camera.chaseHeight * closer * drawn
    // A glider's wings are much longer than its body: size the orbit by whichever is bigger.
    // (In New Delhi the aircraft is drawn smaller, and the free view with it: it starts as close as the chase view.)
    const size = Math.max(length, info.geometry.wingspan * 0.8) * drawn
    limits.current.min = ORBIT_MIN_K * size
    limits.current.max = ORBIT_MAX_K * size

    // Projection settings. The near plane scales with the aircraft so a 67 m
    // airliner keeps depth precision at 100 m while the cockpit stays tight.
    const sp = rs.crashed ? 0 : Math.max(0, Math.min(1, (rs.airspeed - SPEED_FOV_FROM) / (SPEED_FOV_TO - SPEED_FOV_FROM)))
    const kick = SPEED_FOV[mode] * sp * sp * (3 - 2 * sp)
    // Narrowing is slow too: a quick one reads as the pilot lunging at the panel.
    r.fovKick += (kick - r.fovKick) * (1 - Math.exp(-(kick > r.fovKick ? 2.2 : 0.35) * dt))
    if (flyby.advance(dt, rs.frozen || rs.crashed || rs.teleportId !== r.teleportId)) {
      playFlyby(useGameStore.getState().settings.masterVolume * flyby.volume, flyby.pan)
    }
    const pass = mode === 'free' ? 0 : flyby.strength
    const fov = FOV[mode] + r.fovKick + pass * (mode === 'cockpit' ? 2 : 3.5)
    // The seat's headrest and straps come within a few centimetres of the eye: anything further out cuts them open as the head turns.
    const near = mode === 'cockpit' ? 0.02 : Math.min(1, Math.max(0.2, length * 0.012))
    if (camera.fov !== fov || camera.near !== near || camera.far !== FAR_PLANE) {
      camera.fov = fov
      camera.near = near
      camera.far = FAR_PLANE
      camera.updateProjectionMatrix()
    }

    _q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
    _fwd.set(0, 0, -1).applyQuaternion(_q)
    // Horizontal forward (kept from last frame when pointing straight up/down).
    const hl = Math.hypot(_fwd.x, _fwd.z)
    if (hl > 0.05) r.lastFh.set(_fwd.x / hl, 0, _fwd.z / hl)
    _fh.copy(r.lastFh)

    const prevAircraft = r.aircraftId
    const snap = r.teleportId !== rs.teleportId || r.mode !== mode || r.aircraftId !== rs.aircraftId
    r.teleportId = rs.teleportId
    r.aircraftId = rs.aircraftId

    if (snap) r.shake = 0
    // Acceleration along the flight path, smoothed: the eye trails back while speeding up and settles where it was once that stops.
    const speed = Math.hypot(rs.velocity.x, rs.velocity.y, rs.velocity.z)
    if (snap || rs.crashed) r.surge = 0
    else if (!rs.frozen && dt > 0) {
      const push = Math.max(0, Math.min(9, (speed - r.lastSpeed) / dt))
      // Coming back is slow, so the speed lost in a hard turn does not throw the view forward.
      r.surge += (push - r.surge) * (1 - Math.exp(-(push > r.surge ? 2.5 : 0.7) * dt))
    }
    r.lastSpeed = speed
    if (!rs.crashed) r.crashAge = 0
    if (rs.crashed && mode !== 'free') {
      // Keep the horizon steady while the wreck rolls. Move off the smoke trail
      // and pull back so the secondary impacts remain in frame.
      const event = fxBus.crash
      if (event.id !== r.crashSeen || r.crashAge === 0) {
        r.crashAge = 0
        r.crashDirection.set(event.vx, 0, event.vz)
        if (r.crashDirection.lengthSq() < 1) r.crashDirection.copy(r.lastFh)
        r.crashDirection.normalize()
      }
      if (!rs.frozen) r.crashAge += dt
      const { x, z } = r.crashDirection
      const ease = 1 - Math.exp(-1.1 * r.crashAge)
      const distance = Math.max(20, size * (event.breakup ? 2.4 : 1.6)) * (1 + ease * 0.55)
      const angle = 0.48 + ease * 0.85
      const back = Math.cos(angle) * distance
      const side = Math.sin(angle) * distance
      const cx = p.x - x * back - z * side
      const cz = p.z - z * back + x * side
      const floor = Math.max(0, terrain.heightAt(cx, cz)) + MIN_ABOVE_GROUND
      const focus = event.kind === 'ditch' ? Math.max(0, p.y) : p.y
      camera.position.set(cx, Math.max(floor, focus + distance * (0.27 + 0.15 * ease)), cz)
      camera.lookAt(p.x, focus + size * 0.1, p.z)
    } else if (mode === 'cockpit') {
      if (snap) {
        r.head.reset()
        r.lookYaw = 0
        r.lookPitch = 0
      }
      const tel = getTelemetry()
      r.head.update({
        dt,
        // A modelled deck is close to the eye: the head stays put (no sag under g, a small touchdown bump), so the panel does not seem to wobble.
        gForce: hasModelledDeck(rs.aircraftId) ? 1 : tel.gForce,
        touchdownAt: tel.touchdown ? tel.touchdown.simTime : null,
        touchdownSink: tel.touchdown ? tel.touchdown.sink * (hasModelledDeck(rs.aircraftId) ? 0.3 : 1) : 0,
        lookYaw: r.lookYaw,
        lookPitch: r.lookPitch,
      })
      const e = info.geometry.eyePoint
      // Pressed back into the seat as the aircraft gathers speed. Only a little: the pilot is strapped in.
      _eye.set(e.x, e.y + r.head.y, e.z + Math.min(0.045, r.surge * 0.006)).applyQuaternion(_q)
      camera.position.set(p.x + _eye.x, p.y + _eye.y, p.z + _eye.z)
      // Looking right is a turn about -Y in the body frame.
      _headEuler.set(r.head.pitch, -r.head.yaw, 0)
      camera.quaternion.copy(_q).multiply(_headQ.setFromEuler(_headEuler))
    } else if (mode === 'engine' || mode === 'wing') {
      // Riding on the body: fixed to the aircraft, with the mouse to look round from there.
      if (snap) {
        r.lookYaw = 0
        r.lookPitch = 0
        r.viewYaw = 0
        r.viewPitch = 0
      }
      const key = `${rs.aircraftId}:${mode}`
      if (bodyViewCache.key !== key) {
        bodyViewCache.key = key
        bodyViewCache.view = bodyView(mode, info)
      }
      const view = bodyViewCache.view as BodyView
      const k = 1 - Math.exp(-8 * dt)
      r.viewYaw += (r.lookYaw - r.viewYaw) * k
      r.viewPitch += (r.lookPitch - r.viewPitch) * k
      _q.set(rs.orientation.x, rs.orientation.y, rs.orientation.z, rs.orientation.w)
      _eye.copy(view.position).applyQuaternion(_q)
      camera.position.set(p.x + _eye.x, p.y + _eye.y, p.z + _eye.z)
      // Look at the target with the aircraft's own up (so the view banks with it), then turn the head by the mouse.
      _look.copy(view.target).applyQuaternion(_q).add(_eyeW.set(p.x, p.y, p.z))
      camera.up.set(0, 1, 0).applyQuaternion(_q)
      camera.lookAt(_look)
      camera.up.set(0, 1, 0)
      _headEuler.set(r.viewPitch, -r.viewYaw, 0)
      camera.quaternion.multiply(_headQ.setFromEuler(_headEuler))
    } else if (mode === 'chase') {
      // Desired swing offset: behind (mostly along the heading, a little along the
      // actual nose direction) and above.
      _target.copy(_fh).multiplyScalar(0.75).addScaledVector(_fwd, 0.25).normalize().multiplyScalar(-chaseDistance)
      _target.y += chaseHeight
      _look.copy(_fh).multiplyScalar(chaseDistance * CHASE_LOOK_AHEAD_K)
      _look.y += chaseHeight * 0.25
      if (snap) {
        r.offset.copy(_target)
        r.lookOffset.copy(_look)
      } else {
        r.offset.lerp(_target, 1 - Math.exp(-CHASE_OFFSET_K * dt))
        r.lookOffset.lerp(_look, 1 - Math.exp(-CHASE_LOOK_K * dt))
      }
      const back = 1 + Math.min(0.07, r.surge * 0.01)
      camera.position.set(p.x + r.offset.x * back, p.y + r.offset.y * back, p.z + r.offset.z * back)
      const floor = terrain.heightAt(camera.position.x, camera.position.z) + MIN_ABOVE_GROUND
      if (camera.position.y < floor) camera.position.y = floor
      camera.lookAt(p.x + r.lookOffset.x, p.y + r.lookOffset.y, p.z + r.lookOffset.z)
    } else {
      if (r.mode !== 'free' || r.aircraftId !== prevAircraft) {
        // Entering free look (or a new aircraft): start behind the aircraft.
        r.yaw = Math.atan2(-_fh.x, -_fh.z)
        r.pitch = 0.25
        r.dist = Math.max(limits.current.min, Math.min(limits.current.max, ORBIT_START_K * size))
      }
      r.dist = Math.max(limits.current.min, Math.min(limits.current.max, r.dist))
      const cp = Math.cos(r.pitch)
      camera.position.set(
        p.x + r.dist * cp * Math.sin(r.yaw),
        p.y + r.dist * Math.sin(r.pitch),
        p.z + r.dist * cp * Math.cos(r.yaw),
      )
      const floor = terrain.heightAt(camera.position.x, camera.position.z) + MIN_ABOVE_GROUND
      if (camera.position.y < floor) camera.position.y = floor
      camera.lookAt(p.x, p.y, p.z)
    }
    // The F-22 feels the sound barrier: a short, firm thump as it crosses Mach 1, either way.
    const mach = getTelemetry().mach
    if (isFighter(rs.aircraftId) && !rs.crashed && (r.lastMach - 1) * (mach - 1) < 0 && Math.abs(mach - r.lastMach) < 0.2) r.shake = Math.max(r.shake, 0.4)
    r.lastMach = mach
    // A crash shakes the camera, hard at first, over about a second.
    if (fxBus.crash.id !== r.crashSeen) {
      r.crashSeen = fxBus.crash.id
      r.shake = Math.min(1, fxBus.crash.speed / 110)
    }
    // Rounds or a missile hitting your aircraft shake the view: the cockpit trembles and tilts.
    if (fxBus.hitShake.id !== r.hitSeen) {
      r.hitSeen = fxBus.hitShake.id
      r.shake = Math.max(r.shake, fxBus.hitShake.strength)
    }
    if (r.shake > 0.01) {
      const k = r.shake * (mode === 'cockpit' ? 0.7 : 1.1)
      camera.position.x += (Math.random() - 0.5) * k
      camera.position.y += (Math.random() - 0.5) * k
      camera.position.z += (Math.random() - 0.5) * k
      if (!rs.crashed && mode === 'cockpit') camera.rotateZ((Math.random() - 0.5) * 0.2 * r.shake)
      r.shake *= Math.exp(-2.8 * dt)
    }
    // Rolling on the ground (taxiing, and the take-off run): a small rumble from the tyres and the runway joints, stronger with speed.
    if (!rs.crashed && !rs.frozen && rs.onGround && (mode === 'cockpit' || mode === 'engine' || mode === 'wing') && rs.airspeed > 25) {
      // Nothing at all while standing or taxiing (under about 50 kt); it builds up only on the take-off run and the landing roll.
      const k = Math.min(1, (rs.airspeed - 25) / 50)
      const tt = performance.now() / 1000
      const kk = k * k * (0.4 + 0.6 * k) // almost nothing at taxi speed, a good deal on the take-off run
      const amp = 0.0022 * kk
      camera.position.y += amp * (Math.sin(tt * 71) * 0.6 + Math.sin(tt * 113 + 1.3) * 0.4)
      camera.position.x += amp * 0.5 * Math.sin(tt * 59 + 0.7)
      camera.rotateZ(0.0005 * kk * Math.sin(tt * 47))
    }
    // A gust shakes the view against the deck. A modelled flight deck is a few decimetres from the eye, so the same shake would make all of it
    // tremble: there the aircraft's own motion is all the shake it gets.
    if (!rs.crashed && mode === 'cockpit' && !hasModelledDeck(rs.aircraftId)) {
      camera.rotateZ(air.gust * 0.006)
      camera.rotateX(air.gust * 0.003)
    }
    if (pass > 0) camera.rotateZ(-flyby.pan * pass * 0.012)
    r.mode = mode
  })

  return null
}
