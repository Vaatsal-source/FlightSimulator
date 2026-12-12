import { expect, it } from 'vitest'
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { projectileArt, projectileScale } from '../effects/projectileArt'

it('shows painted tips in all four quadrants of the chase view and a solid side profile', () => {
  const geometry = projectileArt()
  const material = new MeshBasicMaterial()
  const model = new Mesh(geometry, material)
  const colours = geometry.getAttribute('color')
  expect(colours.count).toBe(geometry.getAttribute('position').count)
  for (const x of [-0.82, 0.82]) {
    for (const y of [-0.82, 0.82]) {
      const ray = new Raycaster(new Vector3(x, y, 10), new Vector3(0, 0, -1))
      const hit = ray.intersectObject(model)[0]
      expect(hit.point.z).toBeGreaterThan(2)
      const index = hit.face!.a
      expect(colours.getX(index)).toBeGreaterThan(4 * colours.getY(index))
    }
  }
  const side = new Raycaster(new Vector3(10, 0, 0), new Vector3(-1, 0, 0))
  expect(side.intersectObject(model)[0].point.x).toBeCloseTo(0.39)
  geometry.dispose()
  material.dispose()
})

it('scales up for distant and wide views with a fixed upper limit', () => {
  expect(projectileScale(20, 60)).toBe(1.12)
  expect(projectileScale(300, 60)).toBeGreaterThan(projectileScale(20, 60))
  expect(projectileScale(300, 90)).toBeGreaterThan(projectileScale(300, 60))
  expect(projectileScale(10000, 60)).toBe(6)
})
