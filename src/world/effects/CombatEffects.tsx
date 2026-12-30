import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from 'three'
import { getAircraft } from '../../config/aircraftCatalog'
import { onCombat } from '../../state/combatFx'
import type { AircraftRenderState } from '../../simulation/types'
import { soloSnapshot, useMultiplayerStore } from '../../state/multiplayerStore'
import { useAir } from '../environment/airContext'
import { projectileArt, projectileDisplayScale, TRAIL_START } from './projectileArt'
import { loadMissileGeometry, MISSILE_LENGTH, MISSILE_TAIL } from './missileModel'
import { spawnBlast } from './blast'
import { PuffSystem } from './PuffSystem'
import { HitBurst } from './HitBurst'

const MAX_MISSILES = 12
const FORWARD = new Vector3(0, 0, -1)
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const hex = (n: number) => new Color(n)
const FIRE_HOT = hex(0xffc24a)
const FIRE_COOL = hex(0x8a1c06)
const SMOKE_LIGHT = hex(0xd8d8d8)
const SMOKE_GREY = hex(0x6a6a6a)
const SMOKE_DARK = hex(0x1a1a1a)
const FLARE_WHITE = hex(0xfff6d0)
const FLARE_ORANGE = hex(0xff8a20)
const FLARE_RED = hex(0xc4310a)
const FLARE_HALO = hex(0xff7a1a)

export function CombatEffects({ renderState }: { renderState: AircraftRenderState }) {
  const air = useAir()
  const sys = useMemo(() => ({
    hit: new HitBurst(),
    smoke: new PuffSystem(900, false, true),
    fire: new PuffSystem(700, true),
    glow: new PuffSystem(380, true),
    blast: new PuffSystem(96, false, true),
  }), [])
  const body = useMemo(() => {
    const geo = projectileArt()
    const mat = new MeshLambertMaterial({ vertexColors: true, emissive: 0x30343a })
    const mesh = new InstancedMesh(geo, mat, MAX_MISSILES)
    mesh.frustumCulled = false
    mesh.count = 0
    return { geo, mat, mesh }
  }, [])
  // The 3D missile model (public/models/weapons/missile.glb) replaces the painted stand-in once it has loaded.
  const model = useMemo(() => ({ ready: false }), [])
  useEffect(() => {
    let live = true
    void loadMissileGeometry().then((g) => {
      if (!live || !g) return
      const old = body.mesh.geometry
      body.mesh.geometry = g
      old.dispose()
      model.ready = true
    })
    return () => {
      live = false
    }
  }, [body, model])
  const st = useMemo(() => ({ back: new Vector3(), scale: new Vector3(), qo: new Quaternion(), dmg: 0, dmgAcc: 0, tp: -1, combatAt: null as unknown, m: new Matrix4(), q: new Quaternion(), pos: new Vector3(), dir: new Vector3(), acc: 0, tick: 0 }), [])

  useEffect(
    () =>
      onCombat((e) => {
        if (e.kind === 'missileHitMe') {
          sys.hit.start(renderState, sys)
          return
        }
        // Your guns: a few glowing tracers fired from the nose along your heading.
        if (e.kind === 'gunFire') {
          const q = st.qo.set(renderState.orientation.x, renderState.orientation.y, renderState.orientation.z, renderState.orientation.w)
          st.back.set(0, 0, -1).applyQuaternion(q)
          // A muzzle flash at the nose, then a stream of bright tracers along the line of fire.
          sys.glow.spawn({ x: renderState.position.x + st.back.x * 9, y: renderState.position.y + st.back.y * 9, z: renderState.position.z + st.back.z * 9, vx: renderState.velocity.x, vy: renderState.velocity.y, vz: renderState.velocity.z, size0: 9, size1: 2, life: 0.08, alpha: 1, color0: FLARE_WHITE, color1: FIRE_HOT })
          for (let i = 0; i < 6; i++) {
            const spread = 0.004
            sys.glow.spawn({
              x: renderState.position.x + st.back.x * 8 + rnd(-1.5, 1.5),
              y: renderState.position.y + st.back.y * 8 - 0.4,
              z: renderState.position.z + st.back.z * 8 + rnd(-1.5, 1.5),
              vx: renderState.velocity.x + st.back.x * (900 + i * 90) + rnd(-1, 1) * spread * 1100,
              vy: renderState.velocity.y + st.back.y * (900 + i * 90) + rnd(-1, 1) * spread * 1100,
              vz: renderState.velocity.z + st.back.z * (900 + i * 90) + rnd(-1, 1) * spread * 1100,
              size0: 5,
              size1: 3,
              life: 1.1,
              alpha: 1,
              color0: FIRE_HOT,
              color1: FIRE_COOL,
              drag: 1,
            })
          }
          return
        }
        // A flare leaves the aircraft: a white flash at the tail, a fan of sparks thrown out and back, and a puff of smoke.
        if (e.kind === 'flareMine' || e.kind === 'flareEnemy') {
          const mine = e.kind === 'flareMine'
          let px: number, py: number, pz: number, vx = 0, vy = 0, vz = 0
          st.back.set(rnd(-1, 1), -0.2, rnd(-1, 1)).normalize()
          if (mine) {
            const q = st.qo.set(renderState.orientation.x, renderState.orientation.y, renderState.orientation.z, renderState.orientation.w)
            st.back.set(0, 0, 1).applyQuaternion(q)
            px = renderState.position.x + st.back.x * 7
            py = renderState.position.y + st.back.y * 7 - 0.8
            pz = renderState.position.z + st.back.z * 7
            vx = renderState.velocity.x * 0.9
            vy = renderState.velocity.y * 0.9
            vz = renderState.velocity.z * 0.9
          } else if (e.at) {
            px = e.at.x
            py = e.at.y
            pz = e.at.z
          } else return
          sys.glow.spawn({ x: px, y: py, z: pz, vx, vy, vz, size0: 36, size1: 8, life: 0.2, alpha: 1, color0: FLARE_WHITE, color1: FLARE_ORANGE })
          for (let i = 0; i < 14; i++) {
            sys.fire.spawn({
              x: px, y: py, z: pz,
              vx: vx + st.back.x * rnd(6, 40) + rnd(-48, 48),
              vy: vy + st.back.y * rnd(6, 40) + rnd(-30, 14),
              vz: vz + st.back.z * rnd(6, 40) + rnd(-48, 48),
              size0: 3.4, size1: 0.5, life: rnd(0.45, 1.1), alpha: 1, color0: FLARE_WHITE, color1: FLARE_RED, gravity: -14, drag: 0.5,
            })
          }
          sys.smoke.spawn({ x: px, y: py, z: pz, vx: vx * 0.5, vy: vy * 0.5, vz: vz * 0.5, size0: 3, size1: 16, life: 2.2, alpha: 0.4, color0: SMOKE_LIGHT, color1: SMOKE_GREY, drag: 0.6 })
          return
        }
        // The player's own impact is already drawn by CrashEffects.
        if (e.kind === 'explosionEnemy' && e.at) {
          spawnBlast(sys.blast, sys.smoke, sys.glow, e.at, 32, air.windX, air.windZ)
        }
      }),
    [sys, renderState, st, air],
  )
  useEffect(
    () => () => {
      sys.smoke.dispose()
      sys.fire.dispose()
      sys.glow.dispose()
      sys.blast.dispose()
      body.mesh.dispose()
      body.geo.dispose()
      body.mat.dispose()
    },
    [sys, body],
  )

  useFrame(({ camera }, rawDt) => {
    if (renderState.frozen) return
    const dt = Math.min(rawDt, 0.05)
    sys.hit.update(renderState, sys, dt)
    const view = soloSnapshot()
    let n = 0
    st.acc += dt
    const emit = st.acc >= 0.03
    if (emit) st.acc = 0
    if (view) {
      for (const m of view.missiles) {
        if (n >= MAX_MISSILES) break
        st.pos.set(m.pos.x, m.pos.y, m.pos.z)
        st.dir.set(m.dir.x, m.dir.y, m.dir.z)
        st.q.setFromUnitVectors(FORWARD, st.dir)
        const aircraft = getAircraft(m.displayAircraft ?? renderState.aircraftId)
        // A missile is small next to its launcher, and at range it shrinks to a few pixels: past about 450 m it is drawn larger in
        // proportion to its distance (up to eight times), so it stays a visible dart on the approach, with a trail to match.
        const dist = st.pos.distanceTo(camera.position)
        const boost = Math.min(8, Math.max(1, dist / 450))
        // The model is MISSILE_LENGTH long (nose to -Z), the painted stand-in has its own size: either way it is the same share of the launcher.
        const length = aircraft.geometry.length * 0.44
        const scale = model.ready ? (length / MISSILE_LENGTH) * boost : projectileDisplayScale(aircraft.geometry.length) * boost
        // The model keeps its true proportions; the stand-in keeps a readable rear silhouette on smaller fighters.
        const width = model.ready ? scale : Math.sqrt(scale)
        st.m.compose(st.pos, st.q, st.scale.set(width, width, scale))
        body.mesh.setMatrixAt(n++, st.m)
        if (emit) {
          const tail = st.back.copy(st.pos).addScaledVector(st.dir, -(model.ready ? MISSILE_TAIL : TRAIL_START) * scale)
          sys.glow.spawn({
            x: tail.x, y: tail.y, z: tail.z, vx: 0, vy: 0, vz: 0,
            size0: 0.85 * width, size1: 0.45, life: 0.11, alpha: 0.72,
            color0: FLARE_WHITE, color1: FLARE_ORANGE,
          })
          // A missile coming at you also wears a pulsing red glow that grows with its distance, so it can be picked out against the sky.
          if (view.inbound && m.owner !== 'player') {
            sys.glow.spawn({ x: st.pos.x, y: st.pos.y, z: st.pos.z, vx: 0, vy: 0, vz: 0, size0: 8 + dist * 0.016, size1: 4 + dist * 0.008, life: 0.07, alpha: 0.85, color0: FLARE_RED, color1: FLARE_ORANGE })
          }
          sys.smoke.spawn({
            x: tail.x, y: tail.y, z: tail.z, vx: air.windX, vy: rnd(-1, 1), vz: air.windZ,
            size0: 0.65 * width, size1: 9 * Math.sqrt(boost), life: 2.6, alpha: 0.32 + 0.1 * Math.min(1, boost / 4),
            color0: SMOKE_LIGHT, color1: SMOKE_GREY, drag: 0.7,
          })
        }
      }
      if (emit) {
        st.tick++
        for (const f of view.flares) {
          // A flare burns white-hot and flickers, with an orange halo round it, and leaves a streak of sparks and a smoke trail
          // behind as it falls. It gutters out over its last second.
          const fade = Math.max(0, Math.min(1, (6 - f.age) / 1.2))
          const flicker = 0.72 + 0.28 * Math.sin(f.age * 47 + f.id * 1.7) + rnd(-0.08, 0.08)
          sys.glow.spawn({ x: f.pos.x, y: f.pos.y, z: f.pos.z, vx: 0, vy: 0, vz: 0, size0: (15 + 6 * flicker) * fade + 2, size1: 4, life: 0.1, alpha: Math.min(1, 0.95 * fade + 0.05), color0: FLARE_WHITE, color1: FLARE_ORANGE })
          sys.glow.spawn({ x: f.pos.x, y: f.pos.y, z: f.pos.z, vx: 0, vy: 0, vz: 0, size0: (46 + 10 * flicker) * fade, size1: 26, life: 0.1, alpha: 0.2 * fade * flicker, color0: FLARE_HALO, color1: FLARE_RED })
          sys.fire.spawn({ x: f.pos.x + rnd(-0.4, 0.4), y: f.pos.y + rnd(-0.4, 0.4), z: f.pos.z + rnd(-0.4, 0.4), vx: rnd(-3, 3), vy: rnd(-3, 1), vz: rnd(-3, 3), size0: 3 * fade + 0.5, size1: 0.4, life: 0.85, alpha: 0.85 * fade + 0.1, color0: FLARE_ORANGE, color1: FLARE_RED, gravity: -4, drag: 0.6 })
          if (st.tick % 2 === 0) sys.smoke.spawn({ x: f.pos.x, y: f.pos.y, z: f.pos.z, vx: rnd(-1, 1), vy: rnd(0, 1), vz: rnd(-1, 1), size0: 1.6, size1: 9, life: 2.4, alpha: 0.3 * fade + 0.05, color0: SMOKE_LIGHT, color1: SMOKE_GREY, drag: 0.6 })
        }
      }
    }
    // Your own aircraft shows its damage: a thin grey trail below 70% integrity, dark smoke below 40% and flames below 25%.
    const store = useMultiplayerStore.getState()
    // A new aircraft (a respawn, a restart): nothing of the old one's smoke stays, and its damage is judged afresh. The score table
    // still shows the old health until the server's next update, which would smoke a brand-new aircraft.
    if (st.tp !== renderState.teleportId) {
      st.tp = renderState.teleportId
      st.combatAt = store.combat
      st.dmgAcc = 0
      sys.smoke.clear()
      sys.fire.clear()
    }
    const mine = store.myId ? store.combat?.entries.find((x) => x.id === store.myId) : undefined
    const integrity = mine?.health ?? 100
    if (store.mode === 'dogfight' && integrity < 70 && integrity > 0 && !renderState.crashed && store.combat !== st.combatAt) {
      st.dmgAcc += dt * (integrity < 25 ? 38 : integrity < 40 ? 24 : 12)
      st.qo.set(renderState.orientation.x, renderState.orientation.y, renderState.orientation.z, renderState.orientation.w)
      st.back.set(0, 0, 1).applyQuaternion(st.qo)
      while (st.dmgAcc >= 1) {
        st.dmgAcc -= 1
        const px = renderState.position.x + st.back.x * 5 + rnd(-0.6, 0.6)
        const py = renderState.position.y + st.back.y * 5 + rnd(-0.6, 0.6)
        const pz = renderState.position.z + st.back.z * 5 + rnd(-0.6, 0.6)
        const dark = integrity < 40
        sys.smoke.spawn({ x: px, y: py, z: pz, vx: rnd(-1, 1), vy: rnd(0.5, 2), vz: rnd(-1, 1), size0: 1.5, size1: dark ? 12 : 8, life: dark ? 4.5 : 3, alpha: dark ? 0.7 : 0.45, color0: dark ? SMOKE_DARK : SMOKE_LIGHT, color1: SMOKE_GREY, drag: 0.6 })
        if (integrity < 25) sys.fire.spawn({ x: px, y: py, z: pz, vx: rnd(-1, 1), vy: rnd(0, 2), vz: rnd(-1, 1), size0: 2.5, size1: 1, life: 0.35, alpha: 0.9, color0: FIRE_HOT, color1: FIRE_COOL })
      }
    }
    body.mesh.count = n
    body.mesh.visible = n > 0
    body.mesh.instanceMatrix.needsUpdate = true
    sys.blast.update(dt)
    sys.smoke.update(dt)
    sys.fire.update(dt)
    sys.glow.update(dt)
  })

  return (
    <>
      <primitive object={body.mesh} />
      <primitive object={sys.smoke.mesh} />
      <primitive object={sys.blast.mesh} renderOrder={7} />
      <primitive object={sys.fire.mesh} />
      <primitive object={sys.glow.mesh} renderOrder={8} />
    </>
  )
}
