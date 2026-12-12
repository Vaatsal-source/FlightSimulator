/**
 * A pool of soft camera-facing puffs (steam, fire, smoke, dust, spray) drawn as one instanced mesh: one draw call and a few hundred
 * vertices however many are alive. Each puff has its own position, velocity, size growth, colour and fade, all worked out on the CPU
 * (there are never more than a couple of hundred), and the GPU only draws a soft disc per puff.
 */

import { getNoiseTexture, NOISE_GLSL } from '../environment/noiseTexture'
import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Float32BufferAttribute,
  Mesh,
  NormalBlending,
  ShaderMaterial,
} from 'three'

const VERTEX = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#ifdef BILLOW
attribute float aPhase;
varying vec3 vFlow;
#endif
attribute vec3 aPos;
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying vec2 vUv;
varying float vA;
varying vec3 vC;
void main() {
  #ifdef BILLOW
    float seed = float(gl_InstanceID);
    vFlow = vec3(seed * 17.3, seed * 29.1, aPhase);
  #endif
  vUv = uv;
  vA = aAlpha;
  vC = aColor;
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  mv.xy += position.xy * aSize;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`

const FRAGMENT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
#ifdef BILLOW
${NOISE_GLSL}
varying vec3 vFlow;
#endif
varying vec2 vUv;
varying float vA;
varying vec3 vC;
void main() {
  #include <logdepthbuf_fragment>
  float d = length(vUv - 0.5) * 2.0;
  if (d >= 1.0 || vA < 0.003) discard;
  vec3 colour = vC;
  #ifdef BILLOW
    // Advect the texture up through the expanding sprite. Different instance
    // offsets keep overlapping lobes from forming repeating circles.
    vec2 p = vUv * 4.5 + vFlow.xy - vec2(0.3, 1.7) * vFlow.z;
    float cloud = tNoise(p) * 0.56 + tNoise(p * 2.4 + vFlow.z) * 0.30 + tNoise(p * 5.2) * 0.14;
    float a = vA * (1.0 - smoothstep(0.26, 0.95, d + (0.5 - cloud) * 0.65));
    a *= 1.0 - smoothstep(0.84, 1.0, d);
    colour *= 0.52 + 0.95 * cloud + 0.3 * (vUv.y - 0.5);
  #else
    float a = vA * (1.0 - smoothstep(0.15, 1.0, d));
  #endif
  if (a < 0.003) discard;
  gl_FragColor = vec4(colour, a);
}
`

export interface PuffSpec {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** Start and end size (m). */
  size0: number
  size1: number
  life: number
  delay?: number
  /** Peak opacity. */
  alpha: number
  color0: Color
  color1: Color
  /** Gravity on this puff (m/s^2, negative pulls down; smoke has a little lift). */
  gravity?: number
  /** Velocity kept per second (0.2 = loses 80% a second). */
  drag?: number
}

export class PuffSystem {
  readonly mesh: Mesh
  private readonly cap: number
  private readonly pos: Float32Array
  private readonly size: Float32Array
  private readonly alpha: Float32Array
  private readonly col: Float32Array
  private readonly vel: Float32Array
  private readonly age: Float32Array
  private readonly phase?: Float32Array
  private readonly life: Float32Array
  private readonly s0: Float32Array
  private readonly s1: Float32Array
  private readonly a0: Float32Array
  private readonly c0: Float32Array
  private readonly c1: Float32Array
  private readonly grav: Float32Array
  private readonly drag: Float32Array
  private readonly attrs: InstancedBufferAttribute[]
  private next = 0
  /** Seconds until the youngest puff is gone; while nothing is alive the pool costs nothing (no loop, no upload, no draw). */
  private ttl = 0
  private clean = true
  private readonly geometry: InstancedBufferGeometry
  private readonly material: ShaderMaterial
  private readonly tmp = new Color()

  constructor(capacity: number, additive: boolean, billow = false) {
    this.cap = capacity
    this.geometry = new InstancedBufferGeometry()
    this.geometry.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
    this.geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    this.geometry.setIndex([0, 1, 2, 0, 2, 3])
    this.pos = new Float32Array(capacity * 3)
    this.size = new Float32Array(capacity)
    this.alpha = new Float32Array(capacity)
    this.col = new Float32Array(capacity * 3)
    this.vel = new Float32Array(capacity * 3)
    this.age = new Float32Array(capacity).fill(1e9)
    this.life = new Float32Array(capacity).fill(1)
    this.s0 = new Float32Array(capacity)
    this.s1 = new Float32Array(capacity)
    this.a0 = new Float32Array(capacity)
    this.c0 = new Float32Array(capacity * 3)
    this.c1 = new Float32Array(capacity * 3)
    this.grav = new Float32Array(capacity)
    this.drag = new Float32Array(capacity).fill(1)
    const attr = (name: string, array: Float32Array, n: number) => {
      const a = new InstancedBufferAttribute(array, n)
      a.setUsage(35048) // DynamicDrawUsage
      this.geometry.setAttribute(name, a)
      return a
    }
    this.attrs = [attr('aPos', this.pos, 3), attr('aSize', this.size, 1), attr('aAlpha', this.alpha, 1), attr('aColor', this.col, 3)]
    if (billow) {
      this.phase = new Float32Array(capacity)
      this.attrs.push(attr('aPhase', this.phase, 1))
    }
    this.geometry.instanceCount = capacity
    this.material = new ShaderMaterial({
      defines: billow ? { BILLOW: 1 } : {},
      uniforms: billow ? { uNoiseTex: { value: getNoiseTexture() } } : {},
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: additive ? AdditiveBlending : NormalBlending,
      fog: false,
    })
    this.mesh = new Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
    this.mesh.visible = false
  }

  /** Start a puff (the oldest one is reused when the pool is full). */
  spawn(p: PuffSpec): void {
    const i = this.next
    this.next = (this.next + 1) % this.cap
    this.pos[i * 3] = p.x
    this.pos[i * 3 + 1] = p.y
    this.pos[i * 3 + 2] = p.z
    this.vel[i * 3] = p.vx
    this.vel[i * 3 + 1] = p.vy
    this.vel[i * 3 + 2] = p.vz
    this.s0[i] = p.size0
    this.s1[i] = p.size1
    this.life[i] = p.life
    this.a0[i] = p.alpha
    this.c0[i * 3] = p.color0.r
    this.c0[i * 3 + 1] = p.color0.g
    this.c0[i * 3 + 2] = p.color0.b
    this.c1[i * 3] = p.color1.r
    this.c1[i * 3 + 1] = p.color1.g
    this.c1[i * 3 + 2] = p.color1.b
    this.grav[i] = p.gravity ?? 0
    this.drag[i] = p.drag ?? 1
    this.age[i] = -(p.delay ?? 0)
    this.ttl = Math.max(this.ttl, p.life - this.age[i])
    this.clean = false
    this.mesh.visible = true
  }

  update(dt: number): void {
    if (this.clean) return
    this.ttl -= dt
    for (let i = 0; i < this.cap; i++) {
      const age = this.age[i] + dt
      this.age[i] = age
      const life = this.life[i]
      if (age < 0 || age >= life) {
        this.alpha[i] = 0
        this.size[i] = 0
        continue
      }
      const t = age / life
      if (this.phase) this.phase[i] = t
      const k = Math.pow(this.drag[i], dt)
      this.vel[i * 3] *= k
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k + this.grav[i] * dt
      this.vel[i * 3 + 2] *= k
      this.pos[i * 3] += this.vel[i * 3] * dt
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t)
      // Quick rise, long fade.
      this.alpha[i] = this.a0[i] * Math.min(1, t * 10) * (1 - t) * (1 - t * 0.3)
      for (let c = 0; c < 3; c++) this.col[i * 3 + c] = this.c0[i * 3 + c] + (this.c1[i * 3 + c] - this.c0[i * 3 + c]) * Math.min(1, t * 1.6)
    }
    for (const a of this.attrs) a.needsUpdate = true
    // Everything has run its life: one last upload (all invisible), then the pool goes quiet until the next spawn.
    if (this.ttl <= 0) {
      this.clean = true
      this.mesh.visible = false
    }
  }

  /** True while any puff is still alive. */
  get busy(): boolean {
    for (let i = 0; i < this.cap; i++) if (this.age[i] < this.life[i]) return true
    return false
  }

  clear(): void {
    this.age.fill(1e9)
    this.alpha.fill(0)
    this.size.fill(0)
    this.ttl = 0
    this.clean = true
    this.mesh.visible = false
    for (const a of this.attrs) a.needsUpdate = true
  }

  /** A reusable colour for callers building specs without allocating. */
  colour(hex: number): Color {
    return this.tmp.setHex(hex).clone()
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
