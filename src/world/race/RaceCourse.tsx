import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, useState } from 'react'
import { Euler, Group, Mesh, MeshBasicMaterial, Quaternion } from 'three'
import type { AircraftId } from '../../config/aircraftCatalog'
import { getAirport } from '../../config/airports'
import { rivalState } from '../../game/raceRivals'
import type { RaceGate, RacePlan, RaceRival } from '../../game/races'
import { useRaceGates } from '../../state/raceCourse'
import type { AircraftRenderState, TerrainSampler } from '../../simulation/types'
import { useGameStore } from '../../state/gameStore'
import { useMultiplayerStore } from '../../state/multiplayerStore'
import { getTelemetry } from '../../state/telemetry'
import { AircraftModel } from '../aircraft/AircraftModel'
import { useNameTag } from '../remote/RemoteAircraft'

/** The race being flown: a career race (single player) or the online race, or null. */
function useCourse(): { gates: RaceGate[]; plan: RacePlan | null; online: boolean } | null {
  const course = useRaceGates()
  const job = useGameStore((s) => s.job)
  if (!course) return null
  return { gates: course.gates, plan: course.online ? null : (job?.race ?? null), online: course.online }
}

/** The gate to fly through next: from the challenge in a career race, from the server's standings online. */
function activeGate(gates: RaceGate[], online: boolean): RaceGate | null {
  if (online) {
    const s = useMultiplayerStore.getState()
    const me = s.race?.entries.find((e) => e.id === s.myId)
    return gates[Math.min(me?.gate ?? 0, gates.length - 1)] ?? null
  }
  const t = getTelemetry().challenge?.target
  return t ? (gates.find((g) => Math.abs(g.x - t.x) < 1 && Math.abs(g.z - t.z) < 1) ?? null) : null
}

const POLE_H = 420
/** The next pylon also gets a tall glowing column, so it can be found from the other side of the course. */
const BEACON_H = 2200
const IDLE = new MeshBasicMaterial({ color: '#ff7a1a', transparent: true, opacity: 0.55, fog: false })
const NEXT = new MeshBasicMaterial({ color: '#ffe14a', transparent: true, opacity: 0.9, fog: false })

/** Every distinct pylon of the course: a tall striped pole with its gate zone as a faint column, the next one lit up. */
function Pylons({ gates, online, terrain }: { gates: RaceGate[]; online: boolean; terrain: TerrainSampler }) {
  const unique = useMemo(() => gates.filter((g, i) => gates.findIndex((o) => o.x === g.x && o.z === g.z) === i), [gates])
  const poles = useRef<(Mesh | null)[]>([])
  const zones = useRef<(Mesh | null)[]>([])
  // Where the ground is under each pylon (looked up once: the terrain does not change).
  const ground = useMemo(() => unique.map((g) => terrain.heightAt(g.x, g.z)), [unique, terrain])
  useFrame(() => {
    const next = activeGate(gates, online)
    unique.forEach((g, i) => {
      const lit = !!next && next.x === g.x && next.z === g.z
      const pole = poles.current[i]
      const zone = zones.current[i]
      if (pole) pole.material = lit ? NEXT : IDLE
      if (zone) zone.visible = lit
    })
  })
  return (
    <>
      {unique.map((g, i) => (
        <group key={`${g.x}:${g.z}`} position={[g.x, ground[i], g.z]}>
          <mesh ref={(m) => {
              poles.current[i] = m
            }} position={[0, POLE_H / 2, 0]} frustumCulled={false} renderOrder={4}>
            <cylinderGeometry args={[14, 22, POLE_H, 12]} />
            <primitive object={IDLE} attach="material" />
          </mesh>
          {/* A ring at the top, the size of the gate, so the pylon can be seen from a distance. */}
          <mesh position={[0, POLE_H, 0]} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
            <torusGeometry args={[Math.min(g.radius, 220), 9, 8, 40]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.7} fog={false} />
          </mesh>
          {/* The height window of the pylon: a red ring at the ceiling, and on medium and hard courses a green ring at the floor with a faint wall between them. */}
          <mesh position={[0, g.maxAgl, 0]} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
            <torusGeometry args={[g.radius, 5, 6, 64]} />
            <meshBasicMaterial color="#ff4040" transparent opacity={0.85} fog={false} />
          </mesh>
          {g.minAgl ? (
            <>
              <mesh position={[0, g.minAgl, 0]} rotation={[Math.PI / 2, 0, 0]} frustumCulled={false} renderOrder={4}>
                <torusGeometry args={[g.radius, 5, 6, 64]} />
                <meshBasicMaterial color="#3dff7a" transparent opacity={0.85} fog={false} />
              </mesh>
              <mesh position={[0, (g.minAgl + g.maxAgl) / 2, 0]} frustumCulled={false} renderOrder={4}>
                <cylinderGeometry args={[g.radius, g.radius, g.maxAgl - g.minAgl, 48, 1, true]} />
                <meshBasicMaterial color="#ffb14a" transparent opacity={0.1} side={2} depthWrite={false} fog={false} />
              </mesh>
            </>
          ) : null}
          <mesh ref={(m) => {
              zones.current[i] = m
            }} position={[0, BEACON_H / 2, 0]} frustumCulled={false} renderOrder={4} visible={false}>
            <cylinderGeometry args={[g.radius, g.radius, BEACON_H, 32, 1, true]} />
            <meshBasicMaterial color="#ffe14a" transparent opacity={0.2} side={2} depthWrite={false} fog={false} />
          </mesh>
        </group>
      ))}
    </>
  )
}

function rivalRenderState(aircraftId: AircraftId): AircraftRenderState {
  return {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: 0 },
    surfaces: { elevator: 0, aileron: 0, rudder: 0, flaps: 0 },
    engineRpm: 2300,
    aircraftId,
    n1: 0.85,
    afterburner: false,
    gearPosition: 1,
    speedbrakePosition: 0,
    thrustVector: 0,
    airspeed: 0,
    onGround: false,
    crashed: false,
    frozen: false,
    teleportId: 0,
  }
}

const EULER = new Euler(0, 0, 0, 'YXZ')
const QUAT = new Quaternion()

/** One AI competitor, drawn where the course says it is at the race clock. */
function Rival({ plan, rival, terrain, shadows }: { plan: RacePlan; rival: RaceRival; terrain: TerrainSampler; shadows: boolean }) {
  const [rs] = useState(() => rivalRenderState(rival.aircraftId))
  const group = useRef<Group>(null)
  const tag = useNameTag(rival.name)
  const start = useMemo(() => getAirport(useGameStore.getState().job!.fromId).center, [])
  useFrame(() => {
    const g = group.current
    const challenge = getTelemetry().challenge
    if (!g || !challenge) return
    const st = rivalState(plan, start, rival, challenge.elapsed)
    const y = terrain.heightAt(st.x, st.z) + st.agl + 2.4
    EULER.set(0, Math.atan2(-st.dx, -st.dz), -st.roll)
    QUAT.setFromEuler(EULER)
    rs.position.x = st.x
    rs.position.y = y
    rs.position.z = st.z
    rs.orientation.x = QUAT.x
    rs.orientation.y = QUAT.y
    rs.orientation.z = QUAT.z
    rs.orientation.w = QUAT.w
    rs.velocity.x = st.dx * rival.speed
    rs.velocity.y = 0
    rs.velocity.z = st.dz * rival.speed
    rs.airspeed = rival.speed
    rs.gearPosition = st.agl < 30 ? 1 : 0
    rs.onGround = false
    tag.sprite.position.set(st.x, y + 8, st.z)
    if (tag.drawnName !== rival.name) {
      tag.drawnName = rival.name
      tag.draw(false, null)
    }
  }, -1)
  return (
    <group ref={group}>
      <AircraftModel renderState={rs} cameraMode="chase" shadows={shadows} />
      <primitive object={tag.sprite} />
    </group>
  )
}

/** A career race's pylons and AI rivals, or the online Reno race's pylons. Mounted in the flight world. */
export function RaceCourseView({ terrain, shadows }: { terrain: TerrainSampler; shadows: boolean }) {
  const course = useCourse()
  if (!course) return null
  return (
    <>
      <Pylons gates={course.gates} online={course.online} terrain={terrain} />
      {course.plan?.rivals.map((r) => (
        <Rival key={r.name} plan={course.plan!} rival={r} terrain={terrain} shadows={shadows} />
      ))}
    </>
  )
}
