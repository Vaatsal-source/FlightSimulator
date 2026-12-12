import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { TerrainSampler } from '../../simulation/types'
import type { AircraftRenderState } from '../../simulation/types'
import { fxBus, type CrashEvent } from '../../state/fxBus'
import { useAir } from '../environment/airContext'
import { emitCrashFireball, spawnBlast } from './blast'
import { PuffSystem } from './PuffSystem'

const DEBRIS = 28

interface Piece {
  alive: boolean
  p: Vector3
  v: Vector3
  q: Quaternion
  spin: Vector3
  scale: Vector3
  rest: boolean
}

const hex = (n: number) => new Color(n)
const FIRE_HOT = hex(0xffc24a)
const FIRE_COOL = hex(0x8a1c06)
const SMOKE_DARK = hex(0x151515)
const SMOKE_GREY = hex(0x5c5c5c)
const DUST_A = hex(0xb09a74)
const DUST_B = hex(0xd8cdb8)
const WHITE = hex(0xffffff)
const SPRAY = hex(0xdcecf4)
const SPARK_A = hex(0xfff0a0)
const SPARK_B = hex(0xff8a20)

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * The look of a crash, by kind. The aircraft itself is moved by the wreck simulation (simulation/wreck.ts); this adds what goes with
 * it: a fireball, black smoke and flying debris for a high-energy impact; sparks, dust and perhaps a fire for a skid; a splash,
 * spray, foam and bubbles for a ditching. All of it is a few draw calls (three particle pools and one instanced mesh).
 */
export function CrashEffects({ renderState, terrain }: { renderState: AircraftRenderState; terrain: TerrainSampler }) {
  const air = useAir()
  const sys = useMemo(
    () => ({
      // Flames are opaque-ish and coloured (additive blending washes out to flat yellow over bright ground); sparks glow.
      fire: new PuffSystem(170, false, true),
      spark: new PuffSystem(160, true),
      smoke: new PuffSystem(240, false, true),
      light: new PuffSystem(170, false, true),
    }),
    [],
  )
  const debris = useMemo(() => {
    const geo = new BoxGeometry(1, 1, 1)
    const mat = new MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.8, metalness: 0.3 })
    const mesh = new InstancedMesh(geo, mat, DEBRIS)
    mesh.frustumCulled = false
    mesh.visible = false
    const pieces: Piece[] = Array.from({ length: DEBRIS }, () => ({
      alive: false,
      p: new Vector3(),
      v: new Vector3(),
      q: new Quaternion(),
      spin: new Vector3(),
      scale: new Vector3(1, 1, 1),
      rest: false,
    }))
    return { mesh, geo, mat, pieces }
  }, [])
  useEffect(
    () => () => {
      sys.fire.dispose()
      sys.spark.dispose()
      sys.smoke.dispose()
      sys.light.dispose()
      debris.mesh.dispose()
      debris.geo.dispose()
      debris.mat.dispose()
    },
    [sys, debris],
  )

  const st = useMemo(
    () => ({
      // The crash counter lives outside the scene: a new flight must not replay the last flight's crash.
      seen: fxBus.crash.id,
      t: 0,
      e: null as CrashEvent | null,
      hits: 0,
      acc: { smoke: 0, fire: 0, dust: 0, spark: 0, foam: 0 },
      fireSeconds: 0,
      smokeSeconds: 0,
      m: new Matrix4(),
      dq: new Quaternion(),
      tmp: new Vector3(),
    }),
    [],
  )

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const e = fxBus.crash
    const rs = renderState
    // The flight was restarted (or this aircraft is flying again): nothing of the old wreck may linger at the new spawn point.
    if (st.e && !rs.crashed) {
      st.e = null
      sys.fire.clear()
      sys.spark.clear()
      sys.smoke.clear()
      sys.light.clear()
      for (const pc of debris.pieces) pc.alive = false
      debris.mesh.visible = false
    }
    if (rs.frozen) return
    // A new crash: reset everything and start the first burst.
    if (e.id !== st.seen && rs.crashed) {
      st.seen = e.id
      if (e.id > 0) {
        st.e = { ...e }
        st.t = 0
        st.acc = { smoke: 0, fire: 0, dust: 0, spark: 0, foam: 0 }
        st.hits = e.hits
        sys.fire.clear()
        sys.spark.clear()
        sys.smoke.clear()
        sys.light.clear()
        burst(st.e, rs, sys, debris, terrain, air.windX, air.windZ)
        // Fire: how long the wreck burns and how long it smokes.
        st.fireSeconds = e.breakup ? 1.5 : e.kind === 'impact' ? 14 : e.kind === 'skid' && e.speed > 50 ? 9 : 0
        st.smokeSeconds = e.breakup ? 2 : e.kind === 'impact' ? 70 : e.kind === 'skid' ? (e.speed > 50 ? 40 : 12) : 0
      } else st.e = null
    }
    const ev = st.e
    if (ev) {
      st.t += dt
      const t = st.t
      const px = rs.position.x
      const py = rs.position.y
      const pz = rs.position.z
      const sp = Math.hypot(rs.velocity.x, rs.velocity.z)
      const contact = py - terrain.heightAt(px, pz) < Math.max(2, ev.size * 0.16 + 0.5)
      if (e.hits > st.hits) {
        st.hits = e.hits
        st.acc.spark += 18
        st.acc.dust += 9
      }
      const a = st.acc
      const size = ev.size

      // A second, offset bloom rolls out of the separating wreckage.
      if (ev.breakup && t >= 0.32 && t - dt < 0.32) {
        spawnBlast(sys.fire, sys.smoke, sys.spark, debris.pieces[0].p, size * 1.25, air.windX, air.windZ)
      }

      if (ev.kind === 'impact' || ev.kind === 'skid') {
        emitCrashFireball(sys.fire, ev, rs.position, rs.velocity, t, dt)
        // Black smoke rising from the wreck.
        if (t < st.smokeSeconds) {
          const rate = (ev.kind === 'impact' ? 9 : 5) * (1 - t / st.smokeSeconds * 0.6)
          a.smoke += rate * dt
          while (a.smoke >= 1) {
            a.smoke -= 1
            sys.smoke.spawn({
              x: px + rnd(-0.2, 0.2) * size,
              y: py + 0.5,
              z: pz + rnd(-0.2, 0.2) * size,
              vx: air.windX + rnd(-1.2, 1.2),
              vy: rnd(5, 9),
              vz: air.windZ + rnd(-1.2, 1.2),
              size0: 2.5,
              size1: size * rnd(0.7, 1.3),
              life: rnd(6, 10),
              alpha: ev.kind === 'impact' ? 0.6 : 0.42,
              color0: SMOKE_DARK,
              color1: SMOKE_GREY,
              gravity: 1.4,
              drag: 0.8,
            })
          }
        }
        // Flames.
        if (t < st.fireSeconds + (ev.kind === 'skid' ? 1.2 : 0) && (ev.kind === 'impact' || t > 1.2)) {
          a.fire += (ev.kind === 'impact' ? 16 : 9) * dt
          while (a.fire >= 1) {
            a.fire -= 1
            sys.fire.spawn({
              x: px + rnd(-0.25, 0.25) * size,
              y: py + 0.3,
              z: pz + rnd(-0.25, 0.25) * size,
              vx: rnd(-1, 1),
              vy: rnd(4, 9),
              vz: rnd(-1, 1),
              size0: size * 0.18,
              size1: size * rnd(0.3, 0.5),
              life: rnd(0.6, 1.1),
              alpha: 0.85,
              color0: FIRE_HOT,
              color1: FIRE_COOL,
              gravity: 3,
              drag: 0.5,
            })
          }
        }
      }

      if (ev.kind !== 'ditch') {
        if (contact && t < 25 && (sp > 4 || a.dust >= 1)) {
          // Dust and sparks from the belly dragging along the ground.
          a.dust += Math.min(30, sp * 0.35) * dt
          while (a.dust >= 1) {
            a.dust -= 1
            sys.light.spawn({
              x: px + rnd(-0.3, 0.3) * size,
              y: terrain.heightAt(px, pz) + 0.6,
              z: pz + rnd(-0.3, 0.3) * size,
              vx: rnd(-2.5, 2.5),
              vy: rnd(0.8, 3.5),
              vz: rnd(-2.5, 2.5),
              size0: 2,
              size1: rnd(8, 15),
              life: rnd(1.8, 3),
              alpha: 0.5,
              color0: DUST_A,
              color1: DUST_B,
              gravity: -0.3,
              drag: 0.5,
            })
          }
          if (sp > 12 || a.spark >= 1) {
            a.spark += Math.min(40, sp * 0.6) * dt
            while (a.spark >= 1) {
              a.spark -= 1
              sys.spark.spawn({
                x: px + rnd(-0.25, 0.25) * size,
                y: terrain.heightAt(px, pz) + 0.3,
                z: pz + rnd(-0.25, 0.25) * size,
                vx: rnd(-5, 5),
                vy: rnd(1, 5),
                vz: rnd(-5, 5),
                size0: 0.4,
                size1: 0.12,
                life: rnd(0.2, 0.5),
                alpha: 1,
                color0: SPARK_A,
                color1: SPARK_B,
                gravity: -9,
                drag: 0.7,
              })
            }
          }
        }
      }

      if (ev.kind === 'ditch') {
        // A wake of foam while it ploughs on, then bubbles as it goes under.
        if (t < 14) {
          a.foam += (sp > 6 ? Math.min(26, sp * 0.4) : t < 8 ? 5 : 0) * dt
          while (a.foam >= 1) {
            a.foam -= 1
            sys.light.spawn({
              x: px + rnd(-0.25, 0.25) * size,
              y: 0.5,
              z: pz + rnd(-0.25, 0.25) * size,
              vx: rnd(-1.5, 1.5),
              vy: rnd(0.4, 2.2),
              vz: rnd(-1.5, 1.5),
              size0: 2.5,
              size1: rnd(7, 13),
              life: rnd(2, 3.5),
              alpha: sp > 6 ? 0.6 : 0.4,
              color0: WHITE,
              color1: SPRAY,
              gravity: -0.4,
              drag: 0.5,
            })
          }
        }
      }
    }

    // Debris: ballistic pieces that bounce once or twice and slide to rest.
    let any = false
    for (let i = 0; i < DEBRIS; i++) {
      const pc = debris.pieces[i]
      if (!pc.alive) continue
      any = true
      if (!pc.rest) {
        pc.v.y -= 9.81 * dt
        pc.p.addScaledVector(pc.v, dt)
        const gy = terrain.heightAt(pc.p.x, pc.p.z) + pc.scale.y * 0.5
        if (pc.p.y <= gy) {
          pc.p.y = gy
          if (pc.v.y < -2) {
            pc.v.y = -pc.v.y * 0.3
            pc.v.x *= 0.7
            pc.v.z *= 0.7
            pc.spin.multiplyScalar(0.6)
          } else {
            pc.v.y = 0
            pc.v.x *= Math.exp(-2.5 * dt)
            pc.v.z *= Math.exp(-2.5 * dt)
            pc.spin.multiplyScalar(Math.exp(-3 * dt))
            if (Math.hypot(pc.v.x, pc.v.z) < 0.2) pc.rest = true
          }
        }
        st.dq.setFromAxisAngle(st.tmp.copy(pc.spin).normalize(), pc.spin.length() * dt)
        pc.q.premultiply(st.dq)
      }
      st.m.compose(pc.p, pc.q, pc.scale)
      debris.mesh.setMatrixAt(i, st.m)
      if (st.e?.breakup && i < 5 && st.t < 1.8 && Math.floor(st.t * 24) !== Math.floor((st.t - dt) * 24)) {
        sys.smoke.spawn({
          x: pc.p.x, y: pc.p.y, z: pc.p.z, vx: air.windX, vy: 2, vz: air.windZ,
          size0: 0.8, size1: 4, alpha: 0.75, life: 1.05, color0: SMOKE_DARK, color1: SMOKE_GREY,
        })
      }
    }
    if (any) debris.mesh.instanceMatrix.needsUpdate = true

    sys.fire.update(dt)
    sys.spark.update(dt)
    sys.smoke.update(dt)
    sys.light.update(dt)
  })

  return (
    <>
      <primitive object={sys.smoke.mesh} />
      <primitive object={sys.light.mesh} />
      {/* Composite the hot core and flash over the smoke, even when the camera turns. */}
      <primitive object={sys.fire.mesh} renderOrder={7} />
      <primitive object={sys.spark.mesh} renderOrder={8} />
      <primitive object={debris.mesh} />
    </>
  )
}

/** The first moments of a crash. */
function burst(e: CrashEvent, rs: AircraftRenderState, sys: { fire: PuffSystem; spark: PuffSystem; smoke: PuffSystem; light: PuffSystem }, debris: { mesh: InstancedMesh; pieces: Piece[] }, terrain: TerrainSampler, windX: number, windZ: number): void {
  const size = e.size
  const px = rs.position.x
  const py = rs.position.y
  const pz = rs.position.z
  const ground = terrain.heightAt(px, pz)

  const airborne = py - Math.max(0, ground) > Math.max(8, size * 0.3)
  if (e.kind === 'impact' || airborne) {
    const scale = e.breakup ? size * 1.9 : Math.max(12, Math.min(43, size * 0.82 + e.speed * 0.045))
    spawnBlast(sys.fire, sys.smoke, sys.spark, rs.position, scale, windX, windZ)
    throwDebris(e, rs, debris, 1)
    if (airborne || e.breakup) return
    // A dust ring thrown out along the ground.
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2
      const sp = rnd(10, 26)
      sys.light.spawn({
        x: px,
        y: ground + 1,
        z: pz,
        vx: Math.cos(a) * sp,
        vy: rnd(1, 4),
        vz: Math.sin(a) * sp,
        size0: 3,
        size1: size * rnd(0.6, 1.1),
        life: rnd(2, 3.6),
        alpha: 0.5,
        color0: DUST_A,
        color1: DUST_B,
        gravity: -0.5,
        drag: 0.35,
      })
    }
  } else if (e.kind === 'skid') {
    spawnBlast(sys.fire, sys.smoke, sys.spark, rs.position, Math.max(7, size * 0.55), windX, windZ)
    // A shove of dust, and a few pieces knocked off.
    for (let i = 0; i < 10; i++) {
      sys.light.spawn({ x: px + rnd(-3, 3), y: ground + 1, z: pz + rnd(-3, 3), vx: rnd(-6, 6), vy: rnd(1, 4), vz: rnd(-6, 6), size0: 3, size1: rnd(9, 16), life: rnd(2, 3.4), alpha: 0.5, color0: DUST_A, color1: DUST_B, gravity: -0.3, drag: 0.4 })
    }
    for (let i = 0; i < 14; i++) {
      sys.spark.spawn({ x: px, y: ground + 0.5, z: pz, vx: rnd(-9, 9), vy: rnd(2, 8), vz: rnd(-9, 9), size0: 0.5, size1: 0.15, life: rnd(0.3, 0.7), alpha: 1, color0: SPARK_A, color1: SPARK_B, gravity: -9, drag: 0.7 })
    }
    throwDebris(e, rs, debris, 0.3)
  } else {
    // Into the water: a column of spray, a ring of it running outward, and foam on the surface.
    for (let i = 0; i < 26; i++) {
      sys.light.spawn({
        x: px + rnd(-0.2, 0.2) * size,
        y: 0.5,
        z: pz + rnd(-0.2, 0.2) * size,
        vx: rnd(-7, 7),
        vy: rnd(8, 24),
        vz: rnd(-7, 7),
        size0: 3,
        size1: rnd(9, 16),
        life: rnd(1.6, 2.8),
        alpha: 0.75,
        color0: WHITE,
        color1: SPRAY,
        gravity: -9,
        drag: 0.55,
      })
    }
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2
      const sp = rnd(9, 18)
      sys.light.spawn({ x: px, y: 0.6, z: pz, vx: Math.cos(a) * sp, vy: rnd(0.5, 2), vz: Math.sin(a) * sp, size0: 4, size1: rnd(12, 20), life: rnd(2.2, 3.6), alpha: 0.5, color0: WHITE, color1: SPRAY, gravity: -0.4, drag: 0.4 })
    }
    throwDebris(e, rs, debris, 0.12)
  }
}

/** Launch a number of pieces from the wreck, mostly the way it was going. */
function throwDebris(e: CrashEvent, rs: AircraftRenderState, debris: { mesh: InstancedMesh; pieces: Piece[] }, share: number): void {
  const n = Math.round(DEBRIS * share)
  const size = e.size
  for (let i = 0; i < DEBRIS; i++) {
    const pc = debris.pieces[i]
    if (i >= n) {
      pc.alive = false
      continue
    }
    pc.alive = true
    pc.rest = false
    pc.p.set(rs.position.x + rnd(-0.2, 0.2) * size, rs.position.y + rnd(0, 1.5), rs.position.z + rnd(-0.2, 0.2) * size)
    const speed = rnd(6, 22) * Math.min(2, Math.max(0.4, e.speed / 60))
    const a = rnd(0, Math.PI * 2)
    const carry = rnd(0.18, 0.72)
    pc.v.set(e.vx * carry + Math.cos(a) * speed, rnd(5, 18), e.vz * carry + Math.sin(a) * speed)
    if (e.breakup) {
      pc.v.set(Math.cos(a) * speed, rnd(-15, 18), Math.sin(a) * speed)
      if (i < 5) pc.v.multiplyScalar(0.55)
      pc.v.add(rs.velocity)
    }
    pc.q.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize()
    pc.spin.set(rnd(-8, 8), rnd(-8, 8), rnd(-8, 8))
    const k = Math.max(0.5, size / 19)
    if (share === 1 && i < 5) {
      // A few broad metal panels among the small, fast-spinning fragments.
      pc.scale.set(size * rnd(0.12, 0.26), k * 0.12, size * rnd(0.04, 0.1))
      pc.spin.multiplyScalar(0.45)
    } else {
      pc.scale.set(rnd(0.3, 1.6) * k, rnd(0.08, 0.5) * k, rnd(0.3, 1.2) * k)
    }
  }
  debris.mesh.count = n
  debris.mesh.visible = true
}
