import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CanvasTexture, Group, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three'
import type { Flyby } from './Flyby'
import type { AircraftId } from '../../config/aircraftCatalog'
import { createRemotePose } from '../../net/remotePoses'
import type { RosterEntry, Team } from '../../net/protocol'
import type { AircraftRenderState, TerrainSampler } from '../../simulation/types'
import { remotePoses, useMultiplayerStore } from '../../state/multiplayerStore'
import { AircraftModel } from '../aircraft/AircraftModel'
import { opponentScale, opponentTagScale } from './opponentScale'

/** Below this height above the ground a remote aircraft is drawn with its gear down. */
const GEAR_DOWN_HEIGHT = 150
/** Label height above the aircraft's centre (m). */
const LABEL_LIFT = 7

function remoteRenderState(aircraftId: AircraftId): AircraftRenderState & { displayScale: number } {
  return {
    displayScale: 1,
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: 0 },
    surfaces: { elevator: 0, aileron: 0, rudder: 0, flaps: 0 },
    engineRpm: 0,
    aircraftId,
    n1: 0,
    afterburner: false,
    gearPosition: 1,
    speedbrakePosition: 0,
    thrustVector: 0,
    airspeed: 0,
    onGround: true,
    crashed: false,
    frozen: false,
    teleportId: 0,
  }
}

/**
 * Screen-constant name tag drawn from a small canvas. In a dogfight it also carries the aircraft's integrity
 * as a bar under the name (green to red); `health` is null outside a dogfight and the bar is left out.
 */
export function useNameTag(name: string) {
  const tag = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 96
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    // No fog on the tag: in a match on a big map the other pilots are far away, and their names should still be there.
    const material = new SpriteMaterial({ map: texture, depthWrite: false, sizeAttenuation: false, transparent: true, fog: false })
    const sprite = new Sprite(material)
    sprite.scale.set(0.16, 0.06, 1)
    sprite.renderOrder = 10
    const draw = (crashed: boolean, health: number | null, team: Team | null = null) => {
      const g = canvas.getContext('2d')
      if (!g) return
      g.clearRect(0, 0, canvas.width, canvas.height)
      g.font = 'bold 30px system-ui, sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.lineWidth = 6
      g.strokeStyle = 'rgba(0, 0, 0, 0.75)'
      const text = crashed ? `${name} (down)` : name
      g.strokeText(text, 128, 28, 248)
      g.fillStyle = crashed ? '#ff6b6b' : '#ffffff'
      g.fillText(text, 128, 28, 248)
      if (health !== null && !crashed) {
        const f = Math.max(0, Math.min(1, health / 100))
        const x = 38
        const y = 56
        const w = 180
        const h = 16
        // Teamed dogfight: a line in the team's colour just above the health bar.
        if (team) {
          g.fillStyle = 'rgba(0, 0, 0, 0.7)'
          g.fillRect(x - 3, y - 15, w + 6, 10)
          g.fillStyle = team === 'red' ? '#ff4646' : '#4a90ff'
          g.fillRect(x, y - 12, w, 4)
        }
        g.fillStyle = 'rgba(0, 0, 0, 0.7)'
        g.fillRect(x - 3, y - 3, w + 6, h + 6)
        g.fillStyle = 'rgba(255, 255, 255, 0.15)'
        g.fillRect(x, y, w, h)
        // Green when healthy, amber in the middle, red when nearly gone.
        g.fillStyle = `hsl(${Math.round(f * 120)}, 85%, 50%)`
        g.fillRect(x, y, w * f, h)
        g.font = 'bold 18px system-ui, sans-serif'
        g.lineWidth = 4
        g.strokeText(`${Math.round(health)}%`, 128, y + h / 2 + 1)
        g.fillStyle = '#ffffff'
        g.fillText(`${Math.round(health)}%`, 128, y + h / 2 + 1)
      }
      texture.needsUpdate = true
    }
    return { sprite, texture, material, draw, drawnName: '' }
  }, [name])
  useEffect(
    () => () => {
      tag.texture.dispose()
      tag.material.dispose()
    },
    [tag],
  )
  return tag
}

interface RemoteProps {
  player: AircraftRenderState
  flyby: Flyby
  terrain: TerrainSampler
  shadows: boolean
}

function RemotePlane({ entry, terrain, shadows, player, flyby }: RemoteProps & { entry: RosterEntry }) {
  const right = useMemo(() => new Vector3(), [])
  const [rs] = useState(() => remoteRenderState(entry.aircraftId))
  const [pose] = useState(createRemotePose)
  const group = useRef<Group>(null)
  const tag = useNameTag(entry.name)
  /** What the tag shows now, so the canvas is redrawn only when it changes. */
  const drawn = useRef('')

  // Priority -1: before AircraftModel (priority 0) reads the render state.
  useFrame(({ camera }) => {
    const g = group.current
    if (!g) return
    const known = remotePoses.sample(entry.id, performance.now(), pose)
    g.visible = known
    if (!known) return
    rs.position.x = pose.position.x
    rs.position.y = pose.position.y
    rs.position.z = pose.position.z
    rs.orientation.x = pose.orientation.x
    rs.orientation.y = pose.orientation.y
    rs.orientation.z = pose.orientation.z
    rs.orientation.w = pose.orientation.w
    rs.velocity.x = pose.velocity.x
    rs.velocity.y = pose.velocity.y
    rs.velocity.z = pose.velocity.z
    rs.onGround = pose.onGround
    rs.crashed = pose.crashed
    rs.frozen = pose.crashed
    if (!player.frozen) flyby.observe(player, rs, right.set(1, 0, 0).applyQuaternion(camera.quaternion))
    rs.airspeed = Math.hypot(pose.velocity.x, pose.velocity.y, pose.velocity.z)
    const running = !pose.crashed
    rs.engineRpm = running ? (pose.onGround ? 900 : 2300) : 0
    rs.n1 = running ? (pose.onGround ? 0.25 : 0.7) : 0
    const height = pose.position.y - terrain.heightAt(pose.position.x, pose.position.z)
    rs.gearPosition = pose.onGround || height < GEAR_DOWN_HEIGHT ? 1 : 0

    const { combat, mode } = useMultiplayerStore.getState()
    const distance = camera.position.distanceTo(pose.position)
    const opponent = mode === 'dogfight' && !pose.crashed
    rs.displayScale = opponent && !pose.onGround ? opponentScale(distance, height) : 1
    const tagScale = opponent ? opponentTagScale(distance) : 1
    tag.sprite.scale.set(0.16 * tagScale, 0.06 * tagScale, 1)
    tag.sprite.position.set(pose.position.x, pose.position.y + LABEL_LIFT * rs.displayScale, pose.position.z)
    const health = combat ? (combat.entries.find((e) => e.id === entry.id)?.health ?? null) : null
    const team = combat?.teamKills && entry.team ? entry.team : null
    const key = `${pose.crashed}:${health === null ? '-' : Math.round(health)}:${team ?? '-'}`
    if (drawn.current !== key) {
      drawn.current = key
      tag.draw(pose.crashed, health, team)
    }
  }, -1)

  return (
    <group ref={group} visible={false}>
      <AircraftModel renderState={rs} cameraMode="chase" shadows={shadows} />
      <primitive object={tag.sprite} />
    </group>
  )
}

/** Every other pilot in the multiplayer room. Mounted only while in a room. */
export function RemoteAircraft(props: RemoteProps) {
  const roster = useMultiplayerStore((s) => s.roster)
  const myId = useMultiplayerStore((s) => s.myId)
  return (
    <>
      {roster
        .filter((p) => p.id !== myId)
        .map((p) => (
          <RemotePlane key={`${p.id}:${p.aircraftId}`} entry={p} {...props} />
        ))}
    </>
  )
}
