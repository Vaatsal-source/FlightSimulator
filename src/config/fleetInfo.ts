/**
 * The extra fleet: fighters, military transports, airliners and heavy airliners described by `fleet.json` (one record each: published
 * figures, the model file and its credit). Each one borrows the layout of a template aircraft (its gear, strike points, eye point and
 * chase camera, scaled to the new size) and the speeds of the template, scaled by the wing loading. The flight model is built in
 * aircraft/fleet.ts from the same records; the 3D model is baked by scripts/prepare-fleet.mjs.
 */

import type { Vec3 } from '../simulation/types'
import fleetJson from './fleet.json'
import type { AircraftGeometry, AircraftId, AircraftInfo } from './aircraftCatalog'

export type FleetClass = 'fighter' | 'airliner' | 'turboprop' | 'heavy' | 'transport'

export interface FleetRecord {
  id: AircraftId
  file: string
  cls: FleetClass
  /** The aircraft whose layout and speeds this one is scaled from. */
  template: AircraftId
  /** Which existing aerodynamic set the flight model starts from. */
  aero: string
  name: string
  manufacturer: string
  role: string
  engines: number
  engineKind: AircraftInfo['engineKind']
  blurb: string
  length: number
  span: number
  height: number
  wingArea: number
  mass: number
  /** Thrust of one engine (N), dry and with afterburner (the same when it has none). */
  dry: number
  wet: number
  maxMach: number
  vmax: number
  nz: [number, number]
  roll: number
  speeds?: { stall: number; rotate: number; approach: number }
  minRunway: number
  wheelRadius: number
  /** CG height above the wheel bottoms (m). */
  groundY: number
  wingY?: number
  gearTransit?: number
  tris: number
  texture: number
  /** The model was made with its landing gear up: simple legs are drawn under it, lifted by `lift` metres. */
  noGear?: boolean
  lift?: number
  /** With noGear: how far above the model's lowest point the drawn legs reach up into the airframe (m); they must not show above it. */
  legTop?: number
  specs: [string, string][]
  source: string
  credit: { title: string; author: string; url: string; licence: string }
}

export const FLEET = fleetJson as unknown as FleetRecord[]
export const FLEET_IDS = FLEET.map((f) => f.id)
export const fleetRecord = (id: AircraftId): FleetRecord | undefined => FLEET.find((f) => f.id === id)

/** Mass and wing area of the templates (game weight), for scaling the speeds with the square root of the wing loading. */
const TEMPLATE_LOADING: Partial<Record<AircraftId, number>> = {
  a320: 62_400 / 122.6,
  a350: 283_000 / 442,
  f22: 29_400 / 78.04,
  f18: 14_500 / 37.16,
  c17: 200_000 / 353,
}

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const r2 = (n: number) => Math.round(n * 100) / 100

/** The template's layout stretched to this aircraft's length, span and height (the nose stays 0.53 L ahead of the CG). */
function scaledGeometry(T: AircraftGeometry, f: FleetRecord): AircraftGeometry {
  const zk = f.length / T.length
  const xk = f.span / T.wingspan
  const yk = f.height / T.height
  const gy = -(f.groundY - f.wheelRadius)
  const P = T.strikePoints
  const sp: Record<string, Vec3> = {}
  for (const [name, p] of Object.entries(P)) {
    if (name === 'nose') sp[name] = v(0, r2(p.y * yk), r2(-0.53 * f.length))
    else if (/Wingtip$/.test(name)) sp[name] = v(r2(Math.sign(p.x) * (f.span / 2)), r2(p.y * yk), r2(p.z * zk))
    else if (/Engine$/.test(name)) sp[name] = v(r2(p.x * xk), r2(p.y * yk), r2(p.z * zk))
    else sp[name] = v(r2(p.x * xk), r2(p.y * yk), r2(p.z * zk))
  }
  const g = T.gear
  return {
    length: f.length,
    wingspan: f.span,
    height: f.height,
    wing: { area: f.wingArea, meanChord: r2(f.wingArea / f.span), span: f.span },
    gear: {
      nose: v(0, r2(gy), r2(g.nose.z * zk)),
      mainLeft: v(r2(g.mainLeft.x * zk), r2(gy), r2(g.mainLeft.z * zk)),
      mainRight: v(r2(g.mainRight.x * zk), r2(gy), r2(g.mainRight.z * zk)),
      wheelRadius: f.wheelRadius,
      retractable: true,
    },
    strikePoints: sp,
    eyePoint: v(r2(T.eyePoint.x * xk), r2(T.eyePoint.y * yk), r2(T.eyePoint.z * zk)),
  }
}

export function fleetInfos(base: readonly AircraftInfo[]): AircraftInfo[] {
  return FLEET.map((f) => {
    const t = base.find((a) => a.id === f.template)!
    const loading = f.mass / f.wingArea
    const k = Math.sqrt(loading / (TEMPLATE_LOADING[f.template] ?? loading))
    const stall = f.speeds?.stall ?? Math.round(t.speeds.stallClean * k)
    const rotate = f.speeds?.rotate ?? Math.round(t.speeds.rotate * k)
    const approach = f.speeds?.approach ?? Math.round(t.speeds.approach * k)
    return {
      id: f.id,
      name: f.name,
      manufacturer: f.manufacturer,
      role: f.role,
      engineKind: f.engineKind,
      engines: f.engines,
      blurb: f.blurb,
      specs: f.specs.map(([label, value]) => ({ label, value })),
      speeds: { stallClean: stall, rotate, approach, maxOperating: f.vmax, maxMach: f.maxMach },
      minRunway: f.minRunway,
      takeoffFlaps: t.takeoffFlaps,
      landingFlaps: t.landingFlaps,
      camera: { chaseDistance: Math.round(t.camera.chaseDistance * (f.length / t.geometry.length)), chaseHeight: r2(t.camera.chaseHeight * (f.height / t.geometry.height)) },
      geometry: scaledGeometry(t.geometry, f),
      sources: [f.source, 'Approach and rotate speeds, runway need: estimates'],
    }
  })
}
