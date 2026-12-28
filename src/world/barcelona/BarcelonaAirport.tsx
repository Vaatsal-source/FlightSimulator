import { useEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import { Group, MeshLambertMaterial, MeshStandardMaterial, type Mesh, type Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DELHI_GROUND_M } from '../../config/cityAirport'
import { barcelonaHeight } from '../../config/barcelonaSeaField'
import { BCN_MODEL } from './barcelonaFrame'
import { addStreetGlow, lightGround } from './barcelonaNight'

/**
 * Barcelona-El Prat as it is: a photographic mesh of the airport and its surroundings (public/models/barcelona/airport.glb, made from the author's 3ds Max
 * export by scripts/barcelona/convert-obj.mjs): about 5.8 x 4 km of aerial photographs draped over a coarse model of the ground and the buildings. It is moved so that
 * its runways lie on the runways of OpenStreetMap (the game's physics and lights use those) and stands level with the game's ground. It is the whole airport
 * and its first kilometres round it: the city of OpenStreetMap begins outside it (the ground and the buildings of the tiles leave this area alone).
 */
export function BarcelonaAirport() {
  const gl = useThree((s) => s.gl)
  const group = useMemo(() => {
    const g = new Group()
    g.name = 'barcelona-airport'
    g.position.set(BCN_MODEL.dx, DELHI_GROUND_M + BCN_MODEL.lift, BCN_MODEL.dz)
    return g
  }, [])

  useEffect(() => {
    let alive = true
    const mats: MeshLambertMaterial[] = []
    const lights = lightGround(() => mats)
    void new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/barcelona/airport.glb`).then((gltf) => {
      if (!alive) return
      const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy())
      gltf.scene.traverse((o) => {
        const m = o as Mesh
        if (!m.isMesh) return
        const src = m.material as MeshStandardMaterial
        const map = src.map as Texture | null
        if (map) map.anisotropy = aniso
        // The photographs carry their own light and shade: a plain diffuse surface, brightened a little for the sun, that goes dark at night.
        const mat = new MeshLambertMaterial({ map, color: 0xffffff })
        mat.color.setScalar(0.72)
        addStreetGlow(mat, lights)
        mats.push(mat)
        m.material = mat
        // Drawn over the ground layers of the tiles (which are painted with no depth) and under everything standing on it.
        m.renderOrder = -14
        m.receiveShadow = true
        m.frustumCulled = true
        // Where the model is out at sea its picture of the water is brought down to the sea floor, so that it does not float above the real sea.
        const pos = m.geometry.getAttribute('position')
        let moved = false
        for (let i = 0; i < pos.count; i++) {
          const wx = pos.getX(i) + BCN_MODEL.dx, wz = pos.getZ(i) + BCN_MODEL.dz
          // The photograph is laid flat on the level ground (the sea floor out at sea): its own relief rose above the aircraft and hid it, and its buildings are
          // the game's models and the map's buildings now.
          const floor = barcelonaHeight(wx, wz, DELHI_GROUND_M)
          pos.setY(i, floor - 0.04 - DELHI_GROUND_M - BCN_MODEL.lift)
          moved = true
        }
        if (moved) { pos.needsUpdate = true; m.geometry.computeBoundingSphere(); m.geometry.computeBoundingBox() }
      })
      group.add(gltf.scene)
    }).catch(() => undefined)
    return () => {
      alive = false
      for (const m of mats) m.dispose()
      lights.dispose()
    }
  }, [gl, group])

  return <primitive object={group} />
}
