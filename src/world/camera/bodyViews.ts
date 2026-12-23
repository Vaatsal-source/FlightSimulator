import { Vector3 } from 'three'
import type { AircraftInfo } from '../../config/aircraftCatalog'

/**
 * The two cameras that ride on the aircraft's body: the engine view (a few metres outboard of an engine and ahead of it, looking back at the nacelle, the wing
 * and the fuselage) and the wing view (just outside the cabin windows above the wing root, looking out along the wing). Both are in the body frame (x right,
 * y up, z aft; metres from the CG), scaled to the aircraft, and fixed to it: the player can look round with the mouse from there.
 */
export interface BodyView {
  position: Vector3
  target: Vector3
}

/** The engine the engine view looks at: a left one when there is one, else any, else a point on the left wing. */
function engineAnchor(info: AircraftInfo): Vector3 {
  const pts = Object.entries(info.geometry.strikePoints).filter(([k]) => /engine/i.test(k))
  const left = pts.find(([, p]) => p.x < -0.5) ?? pts[0]
  if (left) return new Vector3(left[1].x, left[1].y, left[1].z)
  // No engine pods (a glider, a single-engine aircraft): the left wing, a third of the way out.
  return new Vector3(-info.geometry.wingspan * 0.16, -0.5, 0)
}

export function bodyView(mode: 'engine' | 'wing', info: AircraftInfo): BodyView {
  if (mode === 'engine') {
    const p = engineAnchor(info)
    const out = p.x < 0 ? -1 : 1
    const s = Math.min(2.2, Math.max(0.6, Math.abs(p.x || info.geometry.wingspan * 0.16) / 5.75))
    return {
      position: new Vector3(p.x + out * 9 * s, p.y + 1.2 * s, p.z - 7.5 * s),
      // The nacelle's middle is a metre or so above its lowest point (the strike point).
      target: new Vector3(p.x - out * 0.4 * s, p.y + 1.2 * s, p.z + 0.4 * s),
    }
  }
  // Wing view: outside the fuselage skin above the wing root, looking out and a little aft and down.
  const half = 0.055 * info.geometry.wingspan
  const position = new Vector3(-half - 0.9, 0.5, 0.2)
  return { position, target: position.clone().add(new Vector3(-10, -1.4, 2.2)) }
}
