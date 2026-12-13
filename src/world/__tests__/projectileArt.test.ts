import { expect, it } from 'vitest'
import { Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { FIGHTER_IDS, getAircraft } from '../../config/aircraftCatalog'
import { projectileArt, projectileDisplayScale, TRAIL_START } from '../effects/projectileArt'

it('shows silver panels in all four quadrants of the chase view and a solid side profile', () => {
  const geometry = projectileArt()
  const material = new MeshBasicMaterial()
  const model = new Mesh(geometry, material)
  const colours = geometry.getAttribute('color')
  expect(colours.count).toBe(geometry.getAttribute('position').count)
  for (const x of [-0.7, 0.7]) {
    for (const y of [-0.7, 0.7]) {
      const ray = new Raycaster(new Vector3(x, y, 10), new Vector3(0, 0, -1))
      const hit = ray.intersectObject(model)[0]
      expect(hit.point.z).toBeGreaterThan(2)
      const index = hit.face!.a
      expect(colours.getX(index)).toBeCloseTo(colours.getY(index), 1)
    }
  }
  const side = new Raycaster(new Vector3(10, 0, 0), new Vector3(-1, 0, 0))
  expect(side.intersectObject(model)[0].point.x).toBeCloseTo(0.544)
  geometry.dispose()
  material.dispose()
})

it('keeps the stretched model in world units and halves its apparent length at twice the distance', () => {
  const geometry = projectileArt()
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  expect(max.z).toBeCloseTo(TRAIL_START, 4)
  expect(max.z - min.z).toBeCloseTo(10.395)
  for (const fov of [45, 75, 95]) {
    const camera = new PerspectiveCamera(fov, 16 / 9, 0.1, 10000)
    const span = (distance: number) => {
      const tip = new Vector3(min.z, 0, -distance).project(camera)
      const tail = new Vector3(max.z, 0, -distance).project(camera)
      return tail.x - tip.x
    }
    expect(span(50)).toBeCloseTo(2 * span(100), 6)
    expect(span(100)).toBeCloseTo(10 * span(1000), 6)
  }
  geometry.dispose()
})

it('sizes the artwork relative to the launching fighter', () => {
  const geo = projectileArt()
  geo.computeBoundingBox()
  const length = geo.boundingBox!.max.z - geo.boundingBox!.min.z
  for (const id of FIGHTER_IDS) {
    const plane = getAircraft(id).geometry.length
    expect(length * projectileDisplayScale(plane) / plane).toBeCloseTo(0.44, 4)
  }
  geo.dispose()
})
