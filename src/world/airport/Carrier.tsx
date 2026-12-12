import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BoxGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, type BufferGeometry, type Material, type Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { ARRESTING_GEAR, CARRIER_DECK, CATAPULT_LANES, CARRIER_WIDEN, CATAPULT, type CarrierShip } from '../../config/carrier'
import type { AircraftRenderState } from '../../simulation/types'
import { createAircraftRig } from '../aircraft'
import type { AircraftRig } from '../aircraft/rigTypes'
import { fxBus } from '../../state/fxBus'
import { PuffSystem } from '../effects/PuffSystem'

/**
 * Fighters parked on the deck: where each stands in the ship's frame (x to port, z toward the bow, metres) and how far it is turned
 * from the ship's heading (degrees). They stand on the port strip beside the landing lane, nose to bow, a little skewed as on a real deck.
 */
const PARKED: { x: number; z: number; yaw: number }[] = [
  { x: 27, z: -205, yaw: 8 },
  { x: 30, z: -160, yaw: -12 },
  { x: 26, z: -112, yaw: 6 },
  { x: 31, z: -60, yaw: -9 },
  { x: 27, z: 8, yaw: 10 },
  { x: 29, z: 68, yaw: -7 },
]
/** They are built when the camera comes within this distance of the ship, and dropped again beyond the larger one (m). */
const PARKED_NEAR = 5000
const PARKED_FAR = 7500

/** The F-22 stands with its CG this high above the deck (the gear's wheel-bottom point). */
const F22_CG_HEIGHT = 1.9

function parkedState(x: number, z: number, y: number, headingDeg: number): AircraftRenderState {
  const half = (-headingDeg * Math.PI) / 360
  return {
    position: { x, y, z },
    orientation: { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) },
    velocity: { x: 0, y: 0, z: 0 },
    surfaces: { elevator: 0, aileron: 0, rudder: 0, flaps: 0 },
    engineRpm: 0,
    aircraftId: 'f22',
    n1: 0,
    afterburner: false,
    gearPosition: 1,
    speedbrakePosition: 0,
    thrustVector: 0,
    airspeed: 0,
    onGround: true,
    crashed: false,
    frozen: true,
    teleportId: 0,
  } as AircraftRenderState
}

let modelCache: Promise<Group | null> | null = null

/** The ship's model, loaded once and shared by every carrier in the fleet (kept for the life of the page, like the building models). */
function loadCarrierModel(): Promise<Group | null> {
  modelCache ??= new GLTFLoader()
    .loadAsync(`${import.meta.env.BASE_URL}models/carrier/carrier.glb`)
    .then((gltf) => {
      gltf.scene.traverse((o) => {
        const mesh = o as Mesh
        if (mesh.isMesh) mesh.frustumCulled = true
      })
      return gltf.scene
    })
    .catch((err) => {
      console.warn('The aircraft carrier model failed to load', err)
      return null
    })
  return modelCache
}

/** Fallback draw distance (m); the world passes the fog distance of the quality level, beyond which the haze has swallowed the ship. */
const DRAW_DISTANCE = 45000

/**
 * The aircraft carrier: a king-sized ship at anchor (Sketchfab "Gerald R Ford aircraft Carrier" by waelXcm, CC-BY-4.0, baked by
 * scripts/prepare-carrier.mjs), with the landing deck's centreline and edge lights drawn on top of it. The deck itself is solid
 * ground for the physics (terrainSampler) and a runway for the guidance (config/airports).
 */
export function Carrier({ ship, drawDistance = DRAW_DISTANCE }: { ship: CarrierShip; drawDistance?: number }) {
  const camera = useThree((s) => s.camera)
  const CARRIER_SHIP = ship.origin
  const CARRIER_HEADING_DEG = ship.headingDeg

  const steam = useMemo(() => new PuffSystem(120, false), [])
  useEffect(() => () => steam.dispose(), [steam])
  const { root, disposables } = useMemo(() => {
    const root = new Group()
    root.name = `carrier-${ship.id}`
    root.position.set(CARRIER_SHIP.x, 0, CARRIER_SHIP.z)
    root.rotation.y = CARRIER_SHIP.rotationY

    // Deck markings and lights, in the deck's own frame (z along it, toward the bow).
    const deck = new Group()
    deck.position.set(CARRIER_DECK.shipX, CARRIER_DECK.height, CARRIER_DECK.shipZ)
    root.add(deck)
    const disposables: { dispose(): void }[] = []
    const dash = new BoxGeometry(0.7, 0.04, 12)
    const bar = new BoxGeometry(14, 0.04, 1.2)
    const lamp = new BoxGeometry(0.6, 0.5, 0.6)
    const slot = new BoxGeometry(0.5, 0.04, CATAPULT.length)
    const slotMat = new MeshBasicMaterial({ color: 0x08090a, toneMapped: false })
    disposables.push(slot, slotMat)
    const white = new MeshBasicMaterial({ color: 0xf2f2f2, toneMapped: false })
    const green = new MeshBasicMaterial({ color: 0x35ff6b, toneMapped: false, fog: false })
    const red = new MeshBasicMaterial({ color: 0xff3b30, toneMapped: false, fog: false })
    const amber = new MeshBasicMaterial({ color: 0xffc04a, toneMapped: false, fog: false })
    disposables.push(dash, bar, lamp, white, green, red, amber)

    const half = CARRIER_DECK.length / 2
    const place = (geo: BufferGeometry, mat: Material, spots: [number, number, number][]): void => {
      const m = new InstancedMesh(geo, mat, spots.length)
      const t = new Matrix4()
      spots.forEach(([x, y, z], i) => m.setMatrixAt(i, t.makeTranslation(x, y, z)))
      m.frustumCulled = false
      deck.add(m)
    }
    // Centreline dashes, and a bar across the deck at each end of the landing area.
    const dashes: [number, number, number][] = []
    for (let z = -half + 30; z < half - 20; z += 26) dashes.push([0, 0.06, z])
    place(dash, white, dashes)
    // The catapult track: a dark slot from the holding point to the end of the shot.
    // Three tracks from each end of the deck: toward the bow from the stern end, and toward the stern from the bow end.
    place(slot, slotMat, Object.values(CATAPULT_LANES).flatMap((x): [number, number, number][] => [[x, 0.08, -half + CATAPULT.start + CATAPULT.length / 2], [-x, 0.08, half - CATAPULT.start - CATAPULT.length / 2]]))
    place(bar, white, [[0, 0.06, -half + 8], [0, 0.06, half - 8]])
    // The arresting wires: four cables across the landing lane, the first where the wires begin and the last where they end (a hook
    // that touches down anywhere between them is caught), each with a marker lamp at both ends so they can be seen on the approach.
    const wireGeo = new BoxGeometry(48, 0.07, 0.45)
    const wireMat = new MeshBasicMaterial({ color: 0xffa21a, toneMapped: false, fog: false })
    const wireLamp = new BoxGeometry(0.9, 0.35, 0.9)
    disposables.push(wireGeo, wireMat, wireLamp)
    const wires: [number, number, number][] = []
    const wireEnds: [number, number, number][] = []
    for (let i = 0; i < 4; i++) {
      const z = -half + ARRESTING_GEAR.from + ((ARRESTING_GEAR.to - ARRESTING_GEAR.from) * i) / 3
      wires.push([0, 0.1, z])
      wireEnds.push([-25, 0.2, z], [25, 0.2, z])
    }
    place(wireGeo, wireMat, wires)
    place(wireLamp, wireMat, wireEnds)
    // Edge lights: green on the starboard side, red on the port side (the bow is +z, port is +x), amber across the stern.
    const w = CARRIER_DECK.width / 2 - 1
    const edge = (sign: number) => {
      const spots: [number, number, number][] = []
      for (let z = -half; z <= half; z += 24) spots.push([sign * w, 0.3, z])
      return spots
    }
    place(lamp, red, edge(1))
    place(lamp, green, edge(-1))
    const sternLights: [number, number, number][] = []
    for (let x = -w; x <= w; x += 8) sternLights.push([x, 0.3, -half])
    place(lamp, amber, sternLights)
    return { root, disposables }
  }, [ship, CARRIER_SHIP.x, CARRIER_SHIP.z, CARRIER_SHIP.rotationY])

  useEffect(() => {
    let cancelled = false
    let model: Group | null = null
    void loadCarrierModel().then((template) => {
      if (cancelled || !template) return
      // A clone shares the template's geometry and materials, so three ships cost one copy of the model in memory.
      model = template.clone(true)
      model.scale.x = CARRIER_WIDEN
      root.add(model)
    })
    return () => {
      cancelled = true
      if (model) root.remove(model)
    }
  }, [root])

  useEffect(
    () => () => {
      for (const d of disposables) d.dispose()
    },
    [disposables],
  )

  // The ship is a long way from most of the world: only draw it when the camera is within sight of it. The parked fighters are
  // built only when the camera comes close, and taken down again when it leaves.
  const parked = useMemo(() => ({ group: new Group(), rigs: [] as AircraftRig[] }), [])
  useEffect(
    () => () => {
      for (const r of parked.rigs) {
        parked.group.remove(r.root)
        r.dispose()
      }
      parked.rigs.length = 0
    },
    [parked],
  )
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const dx = camera.position.x - CARRIER_SHIP.x
      const dz = camera.position.z - CARRIER_SHIP.z
      root.visible = dx * dx + dz * dz < drawDistance * drawDistance
      const d2 = dx * dx + dz * dz
      if (parked.rigs.length === 0 && d2 < PARKED_NEAR * PARKED_NEAR) {
        const c = Math.cos(CARRIER_SHIP.rotationY)
        const s = Math.sin(CARRIER_SHIP.rotationY)
        for (const p of PARKED) {
          const rig = createAircraftRig('f22', false)
          const wx = CARRIER_SHIP.x + p.x * CARRIER_WIDEN * c + p.z * s
          const wz = CARRIER_SHIP.z - p.x * CARRIER_WIDEN * s + p.z * c
          rig.update(parkedState(wx, wz, CARRIER_DECK.height + F22_CG_HEIGHT, CARRIER_HEADING_DEG + p.yaw), 'chase', 0)
          parked.group.add(rig.root)
          parked.rigs.push(rig)
        }
      } else if (parked.rigs.length > 0 && d2 > PARKED_FAR * PARKED_FAR) {
        for (const r of parked.rigs) {
          parked.group.remove(r.root)
          r.dispose()
        }
        parked.rigs.length = 0
      }
      raf = window.setTimeout(tick, 500) as unknown as number
    }
    tick()
    return () => window.clearTimeout(raf)
  }, [camera, root, parked, CARRIER_SHIP, CARRIER_HEADING_DEG, drawDistance])

  // Catapult steam: puffs rise from the slot along the track as the shuttle runs down it.
  // Start from the last shot already fired, so a new flight does not replay it.
  const shot = useMemo(() => ({ seen: fxBus.catapult.firedAt, t0: 0, next: 0, colA: steam.colour(0xffffff), colB: steam.colour(0xcfd6dc) }), [steam])
  useFrame((_, dt) => {
    const c = fxBus.catapult
    if (c.firedAt !== shot.seen) {
      shot.seen = c.firedAt
      shot.t0 = c.firedAt
      // Only the ship the shot was fired from makes the steam (the catapult is on its deck).
      const mine = Math.hypot(c.x - ship.deckCenter.x, c.z - ship.deckCenter.z) < CARRIER_DECK.length / 2 + 60
      shot.next = mine ? 0 : Infinity
    }
    const total = 70
    if (c.firedAt > 0 && shot.next < total) {
      const elapsed = (performance.now() - shot.t0) / 1000
      const dir = { x: Math.sin((c.headingDeg * Math.PI) / 180), z: -Math.cos((c.headingDeg * Math.PI) / 180) }
      while (shot.next < total && (shot.next / total) * 2.6 <= elapsed) {
        const s = (shot.next / total) * c.length
        const side = shot.next % 2 === 0 ? 1 : -1
        steam.spawn({
          x: c.x + dir.x * s - dir.z * side * 0.7,
          y: CARRIER_DECK.height + 0.4,
          z: c.z + dir.z * s + dir.x * side * 0.7,
          vx: -dir.z * side * 2.5 + (Math.random() - 0.5) * 1.5,
          vy: 3 + Math.random() * 3,
          vz: dir.x * side * 2.5 + (Math.random() - 0.5) * 1.5,
          size0: 1.6,
          size1: 7 + Math.random() * 3,
          life: 2.4 + Math.random() * 0.8,
          alpha: 0.5,
          color0: shot.colA,
          color1: shot.colB,
          gravity: 0.6,
          drag: 0.55,
        })
        shot.next++
      }
    }
    steam.update(Math.min(dt, 0.05))
  })
  return (
    <>
      <primitive object={root} />
      <primitive object={parked.group} />
      <primitive object={steam.mesh} />
    </>
  )
}
