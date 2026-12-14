import {
  BoxGeometry,
  Color,
  BufferGeometry,
  SphereGeometry,
  Float32BufferAttribute as F32,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three'
import { getAircraft, type AircraftId } from '../../config/aircraftCatalog'
import { getAirport } from '../../config/airports'
import { CARRIER_DECK } from '../../config/carrier'
import type { AircraftRenderState } from '../../simulation/types'
import { SCENE_SECONDS, type MenuSceneId } from './scenes'

const DEG = Math.PI / 180

export interface SceneActor {
  aircraftId: AircraftId
  state: AircraftRenderState
}

/** One built showcase scene: its aircraft, the props round them, how they move and where the camera stands. */
export interface BuiltScene {
  actors: SceneActor[]
  /** Props (a runway, a pier, crates) to add to the world. */
  root: Object3D
  /** Moves everything to the time `t` (seconds into the scene; it loops every SCENE_SECONDS). */
  update(t: number, dt: number): void
  /** The camera's place and what it looks at, at time `t`. */
  camera(t: number, pos: Vector3, look: Vector3): void
  /** What a visitor orbits when they inspect the scene (kept up to date by update), and how far away they start. */
  focus: Vector3
  distance: number
  /** Scenes that stand in the real world (its terrain, airport and seaport) say so: the menu then streams that ground in. */
  world?: 'airport' | 'seaport'
  dispose(): void
}

export function makeState(id: AircraftId): AircraftRenderState {
  return {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: 0 },
    surfaces: { elevator: 0, aileron: 0, rudder: 0, flaps: 0 },
    engineRpm: 0.7,
    aircraftId: id,
    n1: 0.8,
    afterburner: false,
    gearPosition: 0,
    speedbrakePosition: 0,
    thrustVector: 0,
    airspeed: 80,
    onGround: false,
    crashed: false,
    frozen: false,
    teleportId: 0,
  }
}

const e = new Euler(0, 0, 0, 'YXZ')
const q = new Quaternion()

/** Put an aircraft at (x, y, z) heading `yaw` (0 = along -Z, positive turns left), nose up `pitch`, right wing down `bank` (radians). */
export function pose(s: AircraftRenderState, x: number, y: number, z: number, yaw: number, pitch: number, bank: number): void {
  s.position.x = x
  s.position.y = y
  s.position.z = z
  e.set(pitch, yaw, -bank)
  q.setFromEuler(e)
  s.orientation.x = q.x
  s.orientation.y = q.y
  s.orientation.z = q.z
  s.orientation.w = q.w
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Height of the aircraft's reference point above the surface its wheels stand on (m). */
const restHeight = (id: AircraftId) => -getAircraft(id).geometry.gear.mainLeft.y + 0.1

function bundle(): { root: Group; disposables: { dispose(): void }[]; own: <T extends { dispose(): void }>(x: T) => T } {
  const disposables: { dispose(): void }[] = []
  return { root: new Group(), disposables, own: (x) => (disposables.push(x), x) }
}

// ---------------------------------------------------------------------------------------------------------------------------------

/** A fighter trapped by the wires of the carrier at the origin (the ship itself is drawn by the Carrier component). */
function carrier(): BuiltScene {
  const id: AircraftId = 'f22'
  const s = makeState(id)
  s.gearPosition = 1
  s.n1 = 0.55
  const deckY = CARRIER_DECK.height
  const zTD = 182
  const tTD = 14
  const v = 70
  const slope = Math.tan(3.4 * DEG)
  const T = 3.4 // seconds from the wire to a standstill
  const focus = new Vector3()
  const rest = deckY + restHeight(id)
  const place = (t: number) => {
    let z: number
    let y: number
    let pitch: number
    if (t < tTD) {
      // A steady glide that rounds out into the deck: the height above the deck is slope * u^2 / (u + tau), which is the glide path far
      // out and has no sink rate at all at the wire.
      const u = tTD - t
      z = zTD + v * u
      y = rest + 0.05 + (slope * v * u * u) / (u + 1.9)
      pitch = (7.2 + 1.8 * smoothstep(4, 0, u)) * DEG
      s.onGround = false
      s.airspeed = v
    } else {
      // The wire pulls the aircraft up smoothly, and the nose settles as it slows.
      const f = Math.min(1, (t - tTD) / T)
      z = zTD - (v * T * (1 - Math.pow(1 - f, 3))) / 3
      y = rest + 0.05
      pitch = 9 * DEG * (1 - smoothstep(0, 0.55, f))
      s.onGround = true
      s.airspeed = v * (1 - f) * (1 - f)
    }
    pose(s, 0, y, z, 0, pitch, 0)
    focus.set(s.position.x, s.position.y, s.position.z)
  }
  place(0)
  const softMax = (a: number, b: number, k: number) => (a + b + Math.sqrt((a - b) * (a - b) + k * k)) / 2
  return {
    actors: [{ aircraftId: id, state: s }],
    root: new Group(),
    focus,
    distance: 85,
    update: (t) => place(t % SCENE_SECONDS),
    camera: (_t, pos, look) => {
      // Ahead of the aircraft and to port, moving with it and then easing to a stop above the wires, so the shot never jerks.
      pos.set(-58, deckY + 11, softMax(s.position.z - 115, 55, 60))
      look.set(s.position.x, s.position.y + 2, s.position.z)
    },
    dispose: () => {},
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------

/** A Boeing 747 landing on the main runway of Cape Haven International (its real runway, ground and buildings are drawn by the world). */
function landing(): BuiltScene {
  const id: AircraftId = 'b747'
  const s = makeState(id)
  s.gearPosition = 1
  s.surfaces.flaps = 0.8
  s.n1 = 0.5
  const ap = getAirport('capehaven')
  const rw = ap.runways[0]
  const hdg = rw.headingDeg * DEG
  const d = { x: Math.sin(hdg), z: -Math.cos(hdg) }
  const side = { x: -d.z, z: d.x }
  // The touchdown point: 420 m in from the threshold.
  const tdAlong = -rw.length / 2 + 420
  const tx = ap.center.x + d.x * tdAlong
  const tz = ap.center.z + d.z * tdAlong
  const yaw = Math.atan2(-d.x, -d.z)
  const tTD = 12
  const v = 76
  const slope = Math.tan(3 * DEG)
  const rest = ap.elevation + restHeight(id) + 0.2
  const focus = new Vector3()
  const place = (t: number) => {
    let a: number
    let y: number
    let pitch: number
    if (t < tTD) {
      const u = tTD - t
      a = -v * u
      y = rest + (slope * v * u * u) / (u + 2.6)
      pitch = (3 + 3 * smoothstep(5, 0, u)) * DEG
      s.onGround = false
      s.airspeed = v
    } else {
      const dt = t - tTD
      const speed = 24 + (v - 24) * Math.exp(-dt / 3.4)
      a = 24 * dt + (v - 24) * 3.4 * (1 - Math.exp(-dt / 3.4))
      y = rest
      pitch = 6 * DEG * (1 - smoothstep(0, 2.2, dt))
      s.onGround = true
      s.airspeed = speed
    }
    pose(s, tx + d.x * a, y, tz + d.z * a, yaw, pitch, 0)
    focus.set(s.position.x, s.position.y, s.position.z)
  }
  place(0)
  return {
    actors: [{ aircraftId: id, state: s }],
    root: new Group(),
    focus,
    distance: 150,
    world: 'airport',
    update: (t) => place(t % SCENE_SECONDS),
    camera: (_t, pos, look) => {
      // Beside the runway, a little before the touchdown point, turning to follow the aircraft past.
      pos.set(tx - d.x * 250 - side.x * 135, ap.elevation + 13, tz - d.z * 250 - side.z * 135)
      look.set(s.position.x, s.position.y + 5, s.position.z)
    },
    dispose: () => {},
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------

/** A seaplane running down the buoyed lane off the pier of Southbay Seaport (the pier, quay, hangars and buoys are drawn by the world) and lifting off. */
function seaplane(): BuiltScene {
  const id: AircraftId = 'seaplane'
  const s = makeState(id)
  s.engineRpm = 1
  s.gearPosition = 0
  const ap = getAirport('seaport-southbay')
  const dock = ap.dock ?? ap.center
  // The lane runs from the dock out to the water runway; the pier lies along its first 210 m.
  const lx = ap.center.x - dock.x
  const lz = ap.center.z - dock.z
  const ll = Math.hypot(lx, lz)
  const d = { x: lx / ll, z: lz / ll }
  const side = { x: -d.z, z: d.x }
  const yaw = Math.atan2(-d.x, -d.z)
  const x0 = dock.x + d.x * 232
  const z0 = dock.z + d.z * 232
  const afloat = -getAircraft(id).geometry.gear.mainLeft.y - 0.25
  const focus = new Vector3()
  const a = 3.4
  const tLift = 9.5
  const place = (t: number) => {
    let along: number
    let y: number
    let pitch: number
    if (t < tLift) {
      along = 0.5 * a * t * t
      y = afloat
      pitch = (1.5 + 4.5 * smoothstep(0, tLift, t)) * DEG
      s.onGround = true
      s.airspeed = a * t
    } else {
      const dt = t - tLift
      along = 0.5 * a * tLift * tLift + a * tLift * dt + 1.0 * dt * dt
      y = afloat + 0.8 * dt + 0.35 * dt * dt
      pitch = (6 + 3 * smoothstep(0, 2, dt)) * DEG
      s.onGround = false
      s.airspeed = a * tLift + 2 * dt
    }
    pose(s, x0 + d.x * along, y, z0 + d.z * along, yaw, pitch, 0)
    focus.set(s.position.x, s.position.y, s.position.z)
  }
  place(0)
  return {
    actors: [{ aircraftId: id, state: s }],
    root: new Group(),
    focus,
    distance: 45,
    world: 'seaport',
    update: (t) => place(t % SCENE_SECONDS),
    camera: (_t, pos, look) => {
      // On the water out along the lane, a little to one side: the aircraft runs towards the camera with the pier and the quay behind it.
      pos.set(x0 + d.x * 105 + side.x * 42, 4, z0 + d.z * 105 + side.z * 42)
      look.set(s.position.x, s.position.y + 3, s.position.z)
    },
    dispose: () => {},
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------

interface Drop {
  group: Group
  chute: Group
  box: Mesh
  born: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  swing: number
}

/** A heavy transport flying low over the sea, a string of parachute crates leaving its ramp one after another. */
function airdrop(): BuiltScene {
  const id = pick('airdrop') as AircraftId
  const s = makeState(id)
  s.gearPosition = 0
  s.surfaces.flaps = 0.35
  s.n1 = 0.6
  const { root, own, disposables } = bundle()
  const crateGeo = own(new BoxGeometry(3.2, 2.4, 3.2))
  const crateMat = own(new MeshLambertMaterial({ color: 0x64583d }))
  const bandGeo = own(new BoxGeometry(3.3, 0.35, 3.3))
  const bandMat = own(new MeshLambertMaterial({ color: 0xc9c4b0 }))
  // The canopy: a hemisphere of alternating orange and white gores, and the lines down to the crate.
  const canopyGeo = own(new SphereGeometry(5.4, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.46))
  const pos = canopyGeo.getAttribute('position')
  const colours: number[] = []
  const orange = new Color(0xff7a1c)
  const white = new Color(0xf2f1ea)
  for (let i = 0; i < pos.count; i++) {
    const ang = Math.atan2(pos.getZ(i), pos.getX(i)) + Math.PI
    const c = Math.floor((ang / (Math.PI * 2)) * 12) % 2 === 0 ? orange : white
    colours.push(c.r, c.g, c.b)
  }
  canopyGeo.setAttribute('color', new F32(colours, 3))
  const canopyMat = own(new MeshLambertMaterial({ vertexColors: true, side: 2 }))
  const lineVerts: number[] = []
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    lineVerts.push(Math.cos(a) * 5.35, 8.1, Math.sin(a) * 5.35, Math.cos(a) * 0.9, 1.3, Math.sin(a) * 0.9)
  }
  const lineGeo = own(new BufferGeometry())
  lineGeo.setAttribute('position', new F32(lineVerts, 3))
  const lineMat = own(new LineBasicMaterial({ color: 0xdedbd0 }))
  const drops: Drop[] = []
  const alt = 540
  const speed = 86
  const focus = new Vector3()
  const length = getAircraft(id).geometry.length
  let next = 2.2
  let cur = 0
  // The crates are stepped in small fixed steps up to the time asked for, so they fall the same however fast the frames come.
  const step = (t: number, dt: number) => {
    const z = 500 - speed * t
    // Steady, level flight at a constant speed throughout: nothing about the aircraft changes when the crates leave it.
    pose(s, 0, alt, z, 0, 2.5 * DEG, 0)
    s.airspeed = speed
    focus.set(0, alt, z - 90)
    if (t >= next && drops.length < 12) {
      next += 1.0
      const g = new Group()
      const box = new Mesh(crateGeo, crateMat)
      box.add(new Mesh(bandGeo, bandMat))
      const chute = new Group()
      const canopy = new Mesh(canopyGeo, canopyMat)
      canopy.position.y = 7.4
      chute.add(canopy, new LineSegments(lineGeo, lineMat))
      chute.scale.setScalar(0.001)
      g.add(box, chute)
      // Leaves the ramp at the tail, at the aircraft's own speed, and drops away from it.
      const x = (drops.length % 2 ? 1 : -1) * 1.6
      const y = alt - 1.2
      const zz = z + length * 0.46
      g.position.set(x, y, zz)
      root.add(g)
      drops.push({ group: g, chute, box, born: t, x, y, z: zz, vx: 0, vy: -1, vz: -speed * 0.97, swing: Math.random() * 6 })
    }
    for (const c of drops) {
      const age = t - c.born
      // 0 to 1.3 s: it falls clear, tumbling a little, with the drogue streaming; then the main canopy fills over about 1.5 s, the crate
      // swings under it, the forward speed is lost to the air, and the descent settles at about 7 m/s with a gentle drift.
      const open = smoothstep(1.3, 2.9, age)
      // The crate is pulled out of the ramp on its extraction chute and never falls free: its descent builds up gently to about 7 m/s.
      const target = -(2.5 + 4.5 * smoothstep(0, 3.5, age))
      c.vy += (target - c.vy) * Math.min(1, dt * 0.9)
      c.vz += (3 - c.vz) * Math.min(1, dt * (0.25 + 1.5 * open))
      c.vx += (1.2 - c.vx) * Math.min(1, dt * 0.5)
      c.x += c.vx * dt
      c.y += c.vy * dt
      c.z += c.vz * dt
      const swing = 0.14 * open * Math.sin(age * 1.5 + c.swing) * Math.exp(-0.02 * age)
      c.group.position.set(c.x, c.y, c.z)
      c.group.rotation.set(0, 0, swing)
      c.box.rotation.set((1 - open) * 0.5 * Math.sin(age * 2.1 + c.swing), 0, (1 - open) * 0.4 * Math.sin(age * 1.7))
      // The canopy fills from a streaming bundle to its full size, rising to sit above the crate.
      const full = smoothstep(1.4, 2.8, age)
      const sc = 0.001 + full * 0.999
      c.chute.scale.set(sc, 0.25 + 0.75 * full, sc)
      c.chute.visible = age > 0.35
      c.chute.rotation.z = -swing * 0.6
    }
  }
  const update = (tIn: number) => {
    const t = tIn % SCENE_SECONDS
    if (t < cur) {
      for (const c of drops) root.remove(c.group)
      drops.length = 0
      next = 2.2
      cur = 0
    }
    while (cur < t - 1e-6) {
      const h = Math.min(0.1, t - cur)
      cur += h
      step(cur, h)
    }
  }
  update(0)
  return {
    actors: [{ aircraftId: id, state: s }],
    root,
    focus,
    distance: 120,
    update,
    camera: (_t, pos, look) => {
      // Square on to the line of flight, far enough out to take in the aircraft at one end and the string of crates it has left behind,
      // drifting down on their canopies, along the rest.
      // Close alongside the aircraft, keeping the same place relative to it the whole time, a little behind its wing so the crates leaving
      // the ramp, and the string they form, fall away in front of the camera.
      pos.set(105, alt - 6, s.position.z + 85)
      look.set(0, alt - 8, s.position.z + 8)
    },
    dispose: () => {
      for (const c of drops) root.remove(c.group)
      disposables.forEach((d) => d.dispose())
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------

/** A thin line of fading points behind an aircraft: its contrail. */
class Trail {
  readonly line: LineSegments
  private readonly pts: Vector3[] = []
  private readonly max: number
  private readonly geo = new BufferGeometry()
  private readonly mat = new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false })
  private acc = 0
  constructor(max = 70) {
    this.max = max
    this.geo.setAttribute('position', new Float32BufferAttribute(new Float32Array((max - 1) * 6), 3))
    this.line = new LineSegments(this.geo, this.mat)
    this.line.frustumCulled = false
  }
  clear(): void {
    this.pts.length = 0
    this.geo.setDrawRange(0, 0)
  }
  push(p: Vector3, dt: number): void {
    this.acc += dt
    if (this.acc < 0.07) return
    this.acc = 0
    this.pts.unshift(p.clone())
    if (this.pts.length > this.max) this.pts.pop()
    const a = this.geo.getAttribute('position') as Float32BufferAttribute
    for (let i = 0; i < this.pts.length - 1; i++) {
      a.setXYZ(i * 2, this.pts[i].x, this.pts[i].y, this.pts[i].z)
      a.setXYZ(i * 2 + 1, this.pts[i + 1].x, this.pts[i + 1].y, this.pts[i + 1].z)
    }
    a.needsUpdate = true
    this.geo.setDrawRange(0, Math.max(0, (this.pts.length - 1) * 2))
  }
  dispose(): void {
    this.geo.dispose()
    this.mat.dispose()
  }
}

export const PAIRS: [AircraftId, AircraftId][] = [
  ['f22', 'su27'],
  ['su30', 'f35'],
  ['f18', 'mig29'],
  ['typhoon', 'rafale'],
  ['f16', 'mig23'],
  ['f35', 'mirage2000'],
]

/** Two fighters in a tight turning fight, one pursuing the other round a wide curving path, with contrails and a burst of gunfire. */
function dogfight(): BuiltScene {
  const [idA, idB] = pick('dogfight') as [AircraftId, AircraftId]
  const a = makeState(idA)
  const b = makeState(idB)
  for (const s of [a, b]) {
    s.afterburner = true
    s.n1 = 1
    s.airspeed = 260
    s.gearPosition = 0
  }
  const { root, own, disposables } = bundle()
  const trailA = new Trail()
  const trailB = new Trail()
  root.add(trailA.line, trailB.line)
  const tracerGeo = own(new BoxGeometry(0.35, 0.35, 1))
  const tracerMat = own(new MeshBasicMaterial({ color: 0xffd25a, toneMapped: false, fog: false }))
  const tracers = new InstancedMesh(tracerGeo, tracerMat, 8)
  tracers.frustumCulled = false
  tracers.visible = false
  root.add(tracers)
  const R = 1050
  const v = 250
  const w = v / R
  const base = 2600
  const path = (t: number, out: Vector3) => {
    // A circle that slowly changes its radius and height, so the fight does not look like a carousel.
    const r = R * (1 + 0.18 * Math.sin(t * 0.21))
    const ang = -w * t
    return out.set(Math.sin(ang) * r, base + 160 * Math.sin(t * 0.33), Math.cos(ang) * r - R)
  }
  const p0 = new Vector3()
  const p1 = new Vector3()
  const focus = new Vector3()
  const place = (s: AircraftRenderState, t: number, lateral: number) => {
    path(t, p0)
    path(t + 0.15, p1)
    const dx = p1.x - p0.x
    const dz = p1.z - p0.z
    const dy = p1.y - p0.y
    const h = Math.hypot(dx, dz) || 1
    const yaw = Math.atan2(-dx, -dz)
    const pitch = Math.atan2(dy, h)
    // Turning counter-clockwise seen from above (the angle decreases): a left bank, steeper in the tighter parts.
    const bank = -(62 + 8 * Math.sin(t * 0.5)) * DEG
    pose(s, p0.x + lateral * Math.cos(yaw), p0.y, p0.z - lateral * Math.sin(yaw), yaw, pitch, bank)
  }
  const lead = 0.4
  let burst = 0
  let lastT = 0
  const q2 = new Matrix4()
  const update = (tIn: number, dt: number) => {
    const t = tIn % SCENE_SECONDS
    if (t < lastT) {
      trailA.clear()
      trailB.clear()
    }
    lastT = t
    place(b, t + lead, 0)
    place(a, t, 14 * Math.sin(t * 0.8))
    focus.set((a.position.x + b.position.x) / 2, (a.position.y + b.position.y) / 2, (a.position.z + b.position.z) / 2)
    trailA.push(new Vector3(a.position.x, a.position.y, a.position.z), dt)
    trailB.push(new Vector3(b.position.x, b.position.y, b.position.z), dt)
    // A short burst from the pursuer towards the leader every few seconds.
    const phase = (t % 4.2) / 4.2
    burst = phase < 0.1 ? 1 : 0
    tracers.visible = burst > 0
    if (burst) {
      const from = new Vector3(a.position.x, a.position.y, a.position.z)
      const to = new Vector3(b.position.x, b.position.y, b.position.z)
      const dir = to.clone().sub(from)
      const dist = dir.length()
      dir.normalize()
      const quat = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), dir)
      for (let i = 0; i < 8; i++) {
        const d = ((phase * 10 * 900 + i * 110) % Math.max(300, dist)) + 40
        const pt = from.clone().addScaledVector(dir, d)
        q2.compose(pt, quat, new Vector3(1, 1, 40))
        tracers.setMatrixAt(i, q2)
      }
      tracers.instanceMatrix.needsUpdate = true
    }
  }
  update(0, 0)
  return {
    actors: [
      { aircraftId: idA, state: a },
      { aircraftId: idB, state: b },
    ],
    root,
    focus,
    distance: 130,
    update,
    camera: (t, pos, look) => {
      const tt = t % SCENE_SECONDS
      // Outside the turn, level with the fight, a little above, looking at the middle of the two aircraft.
      void tt
      const out = new Vector3(focus.x, 0, focus.z + R).normalize()
      pos.set(focus.x + out.x * 215, focus.y + 42, focus.z + out.z * 215)
      look.copy(focus)
    },
    dispose: () => {
      trailA.dispose()
      trailB.dispose()
      disposables.forEach((d) => d.dispose())
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------

/** An airliner cruising in a slow, gentle bank. */
function cruise(): BuiltScene {
  const id = pick('cruise') as AircraftId
  const s = makeState(id)
  s.gearPosition = 0
  s.n1 = 0.8
  const geo = getAircraft(id).geometry
  const span = Math.max(geo.wingspan, geo.length)
  const focus = new Vector3()
  const alt = 3300
  const update = (tIn: number) => {
    const t = tIn
    pose(s, 0, alt + 6 * Math.sin(t * 0.3), 0, 0.05 * Math.sin(t * 0.13), 0.035 * Math.sin(t * 0.17 + 1), 0.17 * Math.sin(t * 0.21) + 0.05 * Math.sin(t * 0.53))
    s.surfaces.aileron = Math.cos(t * 0.21) * 0.15
    focus.set(0, s.position.y, 0)
  }
  update(0)
  return {
    actors: [{ aircraftId: id, state: s }],
    root: new Group(),
    focus,
    distance: span * 2.1 + 14,
    update,
    camera: (t, pos, look) => {
      const dist = span * 2.1 + 14
      const az = 2.55 + 0.32 * Math.sin(t * 0.045)
      const el = 0.07 + 0.04 * Math.sin(t * 0.06 + 2)
      pos.set(Math.sin(az) * Math.cos(el) * dist, s.position.y + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist)
      look.set(0, s.position.y - span * 0.02, 0)
    },
    dispose: () => {},
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------

/** Some scenes vary (which transport, which pair of fighters, which airliner). The choice is made once, ahead of time, so the next scene's models can be loaded while this one plays. */
const picks = new Map<MenuSceneId, unknown>()
const CHOICES: Partial<Record<MenuSceneId, readonly unknown[]>> = {
  airdrop: ['c17', 'c130', 'c5', 'il76'],
  cruise: ['a320', 'a350', 'a380', 'b737', 'a330', 'a220'],
  dogfight: PAIRS,
}
function peekPick(id: MenuSceneId): unknown {
  const list = CHOICES[id]
  if (!list) return undefined
  if (!picks.has(id)) picks.set(id, list[Math.floor(Math.random() * list.length)])
  return picks.get(id)
}
function pick(id: MenuSceneId): unknown {
  const v = peekPick(id)
  picks.delete(id)
  return v
}

/** The aircraft a scene is going to show (deciding any random choice now), so their models can be fetched before the scene starts. */
export function sceneAircraft(id: MenuSceneId): AircraftId[] {
  switch (id) {
    case 'carrier':
      return ['f22']
    case 'landing':
      return ['b747']
    case 'seaplane':
      return ['seaplane']
    case 'dogfight':
      return [...(peekPick(id) as [AircraftId, AircraftId])]
    default:
      return [peekPick(id) as AircraftId]
  }
}

export function buildScene(id: MenuSceneId): BuiltScene {
  switch (id) {
    case 'carrier':
      return carrier()
    case 'landing':
      return landing()
    case 'seaplane':
      return seaplane()
    case 'airdrop':
      return airdrop()
    case 'dogfight':
      return dogfight()
    default:
      return cruise()
  }
}
