import { AdditiveBlending, CanvasTexture, Group, Object3D, PointLight, Sprite, SpotLight, SpriteMaterial } from 'three'
import { getAircraft, isMilitary } from '../../config/aircraftCatalog'
import type { AircraftId } from '../../config/aircraftCatalog'
import type { AircraftRenderState } from '../../simulation/types'
import { getTelemetry } from '../../state/telemetry'
import { useProcedure } from '../../state/procedureStore'

let glow: CanvasTexture | null = null
function glowTexture(): CanvasTexture {
  if (glow) return glow
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.2, 'rgba(255,255,255,0.8)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.18)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  glow = new CanvasTexture(c)
  return glow
}

interface Lamp {
  sprite: Sprite
  size: number
  kind: 'nav' | 'strobe' | 'beacon' | 'landing' | 'taxi' | 'logo' | 'wing'
}

export interface AircraftLights {
  group: Group
  update(rs: AircraftRenderState, cockpit: boolean, night: number, time: number): void
  dispose(): void
}

const COLOUR = { nav: 0xffffff, strobe: 0xffffff, beacon: 0xff2a1a, landing: 0xfff4dc, taxi: 0xfff4dc, logo: 0xe8f0ff, wing: 0xfff0d0 } as const

/**
 * All the lights of an aircraft, in its body frame (set on the rig's root, so they follow its scale and attitude): the red, green and white navigation
 * lights, the white strobes, the red beacons above and below the fuselage, the landing lights at the wing roots with a beam ahead at night, the taxi light
 * on the nose gear, the logo lights on the tail and the wing inspection lights.
 */
export function createAircraftLights(id: AircraftId): AircraftLights | null {
  const info = getAircraft(id)
  if (isMilitary(id) || info.engines === 0) return null
  const g = info.geometry
  const L = g.length, W = g.wingspan
  const sp = g.strikePoints
  const lw = sp.leftWingtip, rw = sp.rightWingtip, tail = sp.tail
  if (!lw || !rw || !tail) return null
  const belly = sp.belly?.y ?? -1.2
  const top = belly + L * 0.095
  const group = new Group()
  group.name = 'aircraft-lights'
  const lamps: Lamp[] = []
  const tex = glowTexture()
  const add = (kind: Lamp['kind'], x: number, y: number, z: number, size: number, colour: number = COLOUR[kind]): void => {
    const m = new SpriteMaterial({ map: tex, color: colour, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, fog: false })
    const s = new Sprite(m)
    s.position.set(x, y, z)
    s.scale.setScalar(size)
    s.renderOrder = 4
    s.userData.kind = kind
    group.add(s)
    lamps.push({ sprite: s, size, kind })
  }
  add('nav', lw.x, lw.y + 0.2, lw.z, 0.9, 0xff2020)
  add('nav', rw.x, rw.y + 0.2, rw.z, 0.9, 0x20ff50)
  add('nav', tail.x, tail.y + 1.2, tail.z + 0.5, 0.9, 0xffffff)
  for (const p of [lw, rw]) add('strobe', p.x, p.y + 0.25, p.z + 0.3, 1.6)
  add('strobe', tail.x, tail.y + 1.2, tail.z + 0.6, 1.6)
  const bz = -L * 0.05
  add('beacon', 0, top + 0.1, bz, 0.6)
  add('beacon', 0, belly - 0.05, bz, 0.6)
  for (const s of [-1, 1]) {
    add('landing', s * W * 0.095, belly + 0.15, -L * 0.03, 1.2)
    add('wing', s * W * 0.07, belly + 1.0, L * 0.01, 0.5)
    add('logo', s * W * 0.16, tail.y + 0.4, tail.z - 5, 0.6)
  }
  add('taxi', 0, g.gear.nose.y + 1.6, g.gear.nose.z + 0.8, 0.8)
  // The beacon's flash on the airframe and the ground about it (red), seen from the flight deck as a pulse on the wing and the apron.
  const flash = new PointLight(0xff2a1a, 0, 30, 1.8)
  flash.position.set(0, top + 0.6, bz)
  group.add(flash)
  const beam = new SpotLight(0xfff1d8, 0, 650, 0.5, 0.7, 1.1)
  beam.position.set(0, belly + 0.2, -L * 0.3)
  const target = new Object3D()
  target.position.set(0, belly - 14, -L * 0.3 - 140)
  group.add(beam, target)
  beam.target = target
  return {
    group,
    update(rs, cockpit, night, time) {
      const t = getTelemetry()
      const n1 = rs.n1 ?? 0
      const powered = t.cabin.battery || n1 > 0.05 || !rs.onGround
      const moving = !rs.onGround || n1 > 0.2
      const low = !rs.onGround ? rs.position.y < 3300 : n1 > 0.05
      const phase = time % 1.2
      const strobe = phase < 0.07 || (phase > 0.18 && phase < 0.25)
      // With the cockpit's own switches (a guided flight) the BEACON and NOSE switches rule; without them the lights come on with the engines.
      const st = useProcedure.getState()
      const proc = st.enabled ? st.proc : null
      const beaconSw = proc ? proc.lit('beacon') : null
      const noseSw = proc ? proc.lit('taxilight') : null
      const beacon = (beaconSw ?? (t.cabin.beacon || n1 > 0.05)) && time % 1.0 < 0.5
      const day = 0.3 + 0.7 * night
      for (const l of lamps) {
        let on = false
        let k = 1
        switch (l.kind) {
          case 'nav': on = powered; break
          case 'strobe': on = powered && moving && strobe; k = 1.4; break
          case 'beacon': on = beacon; k = 1 - 0.4 * night; break
          case 'landing': on = powered && low && (!rs.onGround || n1 > 0.5); k = 1.0; break
          case 'taxi': on = powered && rs.onGround && n1 > 0.05 && noseSw !== false; break
          case 'logo': on = powered && night > 0.3; break
          case 'wing': on = powered && night > 0.3 && !rs.onGround; break
        }
        // In the cockpit only the lights ahead of the eye show; the rest would sit in the frame.
        const hide = cockpit && (l.kind === 'beacon' || l.kind === 'strobe' || l.kind === 'logo' || l.kind === 'nav')
        l.sprite.visible = on && !hide
        const s = l.size * k * (l.kind === 'nav' ? 1 : day)
        l.sprite.scale.setScalar(s)
      }
      beam.intensity = night > 0.3 && powered && low && (!rs.onGround ? true : n1 > 0.05 && noseSw !== false) && !cockpit ? 1500 * night : 0
      // A faint pulse: fainter still at night, when the dark makes it stand out.
      flash.intensity = beacon && !cockpit ? 45 * (1 - 0.5 * night) : 0
      for (const l of lamps) if (l.kind === 'beacon' && cockpit) l.sprite.visible = false
    },
    dispose() {
      for (const l of lamps) l.sprite.material.dispose()
      beam.dispose()
      flash.dispose()
    },
  }
}
