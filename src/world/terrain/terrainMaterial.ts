/**
 * Terrain ground material: a MeshStandardMaterial patched in onBeforeCompile,
 * so scene lights, shadows and fog keep working. The fragment colour blends
 * seabed, sand, grass, dry grass, forest floor, alpine meadow, rock on steep
 * slopes and snow on high, flatter ground, with procedural detail noise that
 * fades in near the camera.
 */

import { ARENA_HALF } from '../../config/arenaLayout'
import { Color, LinearMipmapLinearFilter, MeshLambertMaterial, SRGBColorSpace, Texture, TextureLoader, Vector2, Vector4 } from 'three'
import { AIRPORTS } from '../../config/airports'
import { WORLD_ID, IS_MAIN_WORLD } from '../../config/worldId'
import { TILE, VALLEY } from './tileTerrain'
import { getNoiseTexture, NOISE_GLSL } from '../environment/noiseTexture'
import { IS_BARCELONA, IS_CITY_WORLD, CITY_DIR } from '../../config/cityWorld'

const PALETTE = {
  uSeabedDeep: 0x2d5a5c,
  uSeabed: 0x8a9a7a,
  uSand: 0xd8c896,
  uGrass: 0x5d8f3a,
  uGrassLush: 0x4a8233,
  uDryGrass: 0x9b9b52,
  uForest: 0x3b5a2a,
  uAlpine: 0x7f8452,
  uRock: 0x7c766e,
  uRockDark: 0x57524c,
  uSnow: 0xf2f5fa,
} as const

const VERTEX_PARS = /* glsl */ `
attribute vec2 biome;
varying vec2 vBiome;
varying vec3 vTerrainPos;
varying vec3 vTerrainNormal;
varying float vAirDist;
uniform vec2 uAirports[AIRPORT_COUNT];
`

const VERTEX_MAIN = /* glsl */ `
vBiome = biome;
// Chunks are only translated, so the object normal is the world normal.
vTerrainNormal = normal;
vTerrainPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
// Distance to the nearest airfield, per vertex (the fields fade over thousands of metres, so interpolating is exact enough).
float airDist = 1.0e9;
for (int i = 0; i < AIRPORT_COUNT; i++) airDist = min(airDist, distance(vTerrainPos.xz, uAirports[i]));
vAirDist = airDist;
`

const FRAGMENT_PARS = /* glsl */ `
varying vec2 vBiome;
varying vec3 vTerrainPos;
varying vec3 vTerrainNormal;
varying float vAirDist;
uniform float uTime;
uniform float uCloudShade;
uniform vec2 uDrift;
uniform float uCut;
uniform vec3 uSeabedDeep;
uniform vec3 uSeabed;
uniform vec3 uSand;
uniform vec3 uGrass;
uniform vec3 uGrassLush;
uniform vec3 uDryGrass;
uniform vec3 uForest;
uniform vec3 uAlpine;
uniform vec3 uRock;
uniform vec3 uRockDark;
uniform vec3 uSnow;
uniform vec2 uAirports[AIRPORT_COUNT];
uniform sampler2D uAerialTex;
uniform vec4 uAerialBox;
uniform float uAerialOn;
uniform sampler2D uLightsTex;
uniform float uNightK;
uniform sampler2D uTileTex;
uniform vec4 uTileBox;
uniform float uTileOn;
uniform sampler2D uValleyTex;
uniform sampler2D uArenaTex;
uniform float uArenaHalf;
uniform float uArenaOn;
uniform vec4 uValleyBox;
uniform float uValleyOn;

float tHash(vec2 p) {
  p = mod(p, 4096.0);
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
${NOISE_GLSL}
`

const FRAGMENT_COLOR = /* glsl */ `
{
  vec2 wp = vTerrainPos.xz;
  float h = vTerrainPos.y;
  vec3 tn = normalize(vTerrainNormal);
  float slope = 1.0 - tn.y;
  float dist = length(vTerrainPos - cameraPosition);
  float forest = vBiome.x;
  float dry = vBiome.y;
#ifdef TERRAIN_SOLID_SEA
  // Beyond 600 m the animated sea is opaque, so the sea floor under it can never be seen: do not shade it.
  if (h < -1.5 && dist > 650.0) discard;
#endif

  float macro = tNoise(wp * 0.0021);
  float mid = tNoise(wp * 0.017);
  float nearFade = 1.0 - smoothstep(250.0, 1400.0, dist);
  float fineFade = 1.0 - smoothstep(25.0, 220.0, dist);
#ifdef TERRAIN_LITE
  float d1 = 0.5;
  float d2 = 0.5;
#else
  float d1 = nearFade > 0.0 ? tNoise(wp * 0.21) : 0.5;
  float d2 = fineFade > 0.0 ? tNoise(wp * 1.3) : 0.5;
#endif

  // Grassland: lush / dry patches, forest floor under the woods, alpine meadow up high.
#ifdef TERRAIN_SMOOTH
  vec3 col = vec3(0.2, 0.36, 0.12);
#else
  vec3 col = mix(uGrass, uGrassLush, smoothstep(0.3, 0.8, mid));
#endif
#ifndef TERRAIN_SMOOTH
  col = mix(col, uDryGrass, clamp(dry * (0.35 + 0.9 * macro) - 0.1, 0.0, 0.85));
#endif
  float alpine = smoothstep(650.0, 1050.0, h + 180.0 * (macro - 0.5));
  col = mix(col, uForest, forest * 0.85 * (1.0 - alpine) * (1.0 - smoothstep(0.14, 0.26, slope)));
  col = mix(col, uAlpine, alpine);

  // Fields: a rotated grid of patches, each with its own crop colour and ploughed rows, hedgerows between
  // them. Flat lowland only, fading out with distance and kept clear of the airfields.
  {
    float flatLand = 1.0 - smoothstep(0.04, 0.12, slope);
    float lowland = 1.0 - smoothstep(320.0, 620.0, h);
    float airDist = vAirDist;
    float fieldW = flatLand * lowland * (1.0 - forest) * step(3.8, h)
      * (1.0 - smoothstep(7000.0, 16000.0, dist)) * smoothstep(1500.0, 3200.0, airDist);
#ifdef TERRAIN_SMOOTH
    fieldW = 0.0; // no patchwork of fields: one green
#endif
    if (fieldW > 0.01) {
      // Organic, not a grid: the ground is bent by low-frequency noise (so the boundaries curve), the fields lie in rows whose width
      // varies and whose joints are staggered, and the direction of the rows turns slowly from one district to the next.
      vec2 bend = vec2(tNoise(wp * 0.0017 + 11.0), tNoise(wp * 0.0017 + 37.0)) - 0.5;
      // The small wobble (a metre-scale kink in the boundaries) is lost beyond a few km, so it is not read there.
      float wobbleW = 1.0 - smoothstep(1500.0, 3500.0, dist);
      vec2 wobble = wobbleW > 0.0 ? (vec2(tNoise(wp * 0.011 + 3.0), tNoise(wp * 0.011 + 9.0)) - 0.5) * wobbleW : vec2(0.0);
      vec2 wq = wp + bend * 520.0 + wobble * 70.0;
      float ang = 0.3 + 1.6 * tNoise(wp * 0.00006 + 5.0);
      vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * wq;
      float rowH = 170.0;
      float row = floor(q.y / rowH);
      float cellW = 120.0 + 260.0 * tHash(vec2(row, 7.3));
      vec2 g = vec2((q.x + tHash(vec2(row, 1.9)) * cellW) / cellW, q.y / rowH);
      vec2 id = vec2(floor(g.x), row);
      vec2 f = fract(g);
      float h1 = tHash(id + 3.7);
      float h2 = tHash(id + 41.3);
      float h3 = tHash(id + 87.9);
      // Fresh green, wheat, ploughed earth, pasture, young crop, and now and then a copse.
      vec3 crop = h1 < 0.20 ? vec3(0.28, 0.50, 0.17)
                : h1 < 0.38 ? vec3(0.74, 0.64, 0.30)
                : h1 < 0.52 ? vec3(0.44, 0.33, 0.21)
                : h1 < 0.74 ? vec3(0.46, 0.62, 0.27)
                : h1 < 0.88 ? vec3(0.34, 0.52, 0.20)
                : vec3(0.13, 0.25, 0.10);
      crop *= 0.86 + 0.28 * h2;
      crop = mix(crop, crop * vec3(1.08, 1.0, 0.86), h3 * 0.6);
      // Mottling across each field, and (close up) rows at an angle of their own.
      // (averages out to 1.0 at range, where each pixel covers many of its blotches)
      float mottleW = 1.0 - smoothstep(2500.0, 4000.0, dist);
      crop *= 1.0 + (mottleW > 0.0 ? (tNoise(wp * 0.05 + h2 * 20.0) - 0.5) * 0.24 * mottleW : 0.0);
#ifdef TERRAIN_LITE
      float rowFade = 0.0;
#else
      float rowFade = 1.0 - smoothstep(300.0, 1800.0, dist);
#endif
      float woods = step(0.88, h1);
      if (rowFade > 0.0) {
        float ra = h3 * 3.14159;
        float rows = sin(dot(q, vec2(cos(ra), sin(ra))) * 1.1) * 0.5 + 0.5;
        crop *= 1.0 - 0.10 * rows * rowFade * (1.0 - woods) * step(0.2, h1) * (1.0 - step(0.52, h1) * step(h1, 0.56));
      }
      if (woods > 0.5 && dist < 3000.0) crop = mix(crop, crop * (0.7 + 0.6 * tNoise(wp * 0.18)), 1.0 - smoothstep(1500.0, 3000.0, dist));
      // Hedgerows along the edges.
      if (dist < 9000.0) {
        vec2 edgeDist = min(f, 1.0 - f) * vec2(cellW, rowH);
        float e = min(edgeDist.x, edgeDist.y);
        float aa = length(fwidth(q)) * 1.2;
        float hedge = 1.0 - smoothstep(0.9 + aa * 0.5, 2.6 + aa, e);
        hedge *= 1.0 - smoothstep(2500.0, 9000.0, dist);
        crop = mix(crop, vec3(0.14, 0.26, 0.11), hedge * 0.75);
      }
      col = mix(col, crop * (0.92 + 0.16 * macro), fieldW * 0.9);
    }
  }

  // The mountain tile: the scene's own painted ground (forest, meadow, rock, snow, river beds) over the procedural colours.
  if (uTileOn > 0.5 && h > 2.0) {
    vec2 tq = (wp - uTileBox.xy) / (2.0 * uTileBox.z) + 0.5;
    vec2 ed = min(tq, 1.0 - tq) * 2.0 * uTileBox.z;
    float tw = smoothstep(0.0, uTileBox.w, min(ed.x, ed.y));
    if (tw > 0.0) {
      vec3 tc = texture2D(uTileTex, tq).rgb;
      col = mix(col, tc * 1.08, tw * 0.88);
    }
  }
  // The river valley: its painted ground, with the river channels in blue.
  if (uValleyOn > 0.5 && h > 2.0) {
    vec2 vq = (wp - uValleyBox.xy) / (2.0 * uValleyBox.z) + 0.5;
    vec2 ved = min(vq, 1.0 - vq) * 2.0 * uValleyBox.z;
    float vw = smoothstep(0.0, uValleyBox.w, min(ved.x, ved.y));
    if (vw > 0.0) {
      vec3 vc = texture2D(uValleyTex, vq).rgb;
      col = mix(col, vc * 1.08, vw);
    }
  }

  // Rock on steep slopes and above the meadows.
  float rockiness = smoothstep(0.14, 0.3, slope + 0.1 * (mid - 0.5));
  rockiness = max(rockiness, smoothstep(1150.0, 1450.0, h + 200.0 * (macro - 0.5)) * 0.85);
  vec3 rock = mix(uRockDark, uRock, smoothstep(0.2, 0.8, mid * 0.6 + d1 * 0.4));
  col = mix(col, rock, rockiness);

  // Snow on high, flat-ish ground.
  float snow = smoothstep(1280.0, 1460.0, h + 160.0 * (macro - 0.5)) * (1.0 - smoothstep(0.3, 0.5, slope));
  col = mix(col, uSnow, snow);

  // Beaches and shallow sea floor.
  float beach = 1.0 - smoothstep(1.6, 3.8 + 2.0 * mid, h);
#ifdef TERRAIN_SMOOTH
  // The city worlds lie low and flat (Barcelona at 4 m): no sand on the land, only at the water.
  beach = 1.0 - smoothstep(0.6, 2.6, h);
#endif
  col = mix(col, uSand, beach * (1.0 - smoothstep(0.35, 0.6, slope)));
  if (h < 0.0) {
    col = mix(uSand, uSeabed, smoothstep(0.0, -6.0, h));
    col = mix(col, uSeabedDeep, smoothstep(-6.0, -60.0, h));
  }

  // The shoreline: sand darkened where the waves reach, a line of foam that washes up and back, and turquoise shallows.
  if (dist < 4500.0 && h > -4.0 && h < 1.6) {
    float swash = 0.3 + 0.28 * sin(uTime * 0.75 + tNoise(wp * 0.012) * 6.2832);
    float lap = 1.0 - smoothstep(0.0, 0.4, abs(h - swash));
    float lace = 0.5 + 0.5 * tNoise(wp * 0.45 + vec2(uTime * 0.05, 0.0));
    float near = 1.0 - smoothstep(1200.0, 4500.0, dist);
    col *= mix(1.0, 0.78, (1.0 - smoothstep(0.25, 1.5, h)) * step(0.0, h));
    col = mix(col, vec3(0.93, 0.96, 0.97), lap * lace * near * 0.8 * step(-0.2, h));
    col = mix(col, vec3(0.2, 0.62, 0.64), (1.0 - smoothstep(-3.5, 0.0, h)) * step(h, 0.0) * 0.55 * near);
  }

  // A dogfight arena's painted ground (the downloaded scenes seen from above, or the city's streets and woods) over everything else.
  if (uArenaOn > 0.5) {
    // Past the painted square it carries on mirrored, so no other ground shows towards the horizon.
    vec2 aq = 1.0 - abs(mod(wp / (2.0 * uArenaHalf) + 0.5, 2.0) - 1.0);
    col = mix(col, texture2D(uArenaTex, aq).rgb * 1.05, 0.96);
  }

  // Close-up detail: blotches at a few metres, grain below a metre.
#ifdef TERRAIN_SMOOTH
  col *= mix(1.0, 0.96 + 0.08 * d1, nearFade * 0.5);
#else
  col *= mix(1.0, 0.8 + 0.4 * d1, nearFade * 0.9);
  col *= mix(1.0, 0.88 + 0.24 * d2, fineFade);
#endif
  col *= 0.92 + 0.16 * macro;
  // Grass grain at every range: a speckle whose cells stay about 2-3 pixels wide, stepping up by octaves with
  // distance (like mipmaps for noise) and crossfading between steps, so it neither swims nor turns to blur.
#ifndef TERRAIN_LITE
  // Cloud shadows: soft dark patches drifting with the wind, fading out with distance.
  {
    if (uCloudShade > 0.001 && dist < 22000.0) {
      vec2 sp = (wp - uDrift) / 3200.0;
      float sn = 0.62 * tNoise(sp) + 0.28 * tNoise(sp * 3.1 + 11.0) + 0.10 * tNoise(sp * 9.0);
      float shadow = smoothstep(uCut - 0.12, uCut + 0.14, sn) * (1.0 - smoothstep(9000.0, 22000.0, dist));
      col *= 1.0 - uCloudShade * shadow;
    }
  }
  // The grain fades to nothing at 3.5 km, so beyond that (most of the screen from altitude) it is not computed at all.
#ifndef TERRAIN_SMOOTH
  if (dist < 3500.0) {
    float px = max(dist * 0.0018 * 2.5, 0.2);
    float lv = log2(px / 0.2);
    float s0 = 0.2 * exp2(floor(lv));
    float mixT = smoothstep(0.0, 1.0, fract(lv));
    float n0 = tHash(floor(wp / s0));
    float n1 = tHash(floor(wp / (s0 * 2.0)) + 91.0);
    float speck = mix(n0, n1, mixT) - 0.5;
    float amp = 0.34 * (1.0 - smoothstep(500.0, 3500.0, dist)) * (1.0 - 0.75 * rockiness) * (1.0 - snow * 0.6);
    col *= 1.0 + amp * speck;
  }
#endif
#endif
#ifdef TERRAIN_SMOOTH
  // New Delhi: the city as an aerial picture (baked from the map's data: scripts/delhi/build-aerial.mjs), so that the land not yet built in 3D is not bare.
  if (uAerialOn > 0.5) {
    vec2 aq = (wp - uAerialBox.xy) / uAerialBox.zw;
    if (aq.x > 0.0 && aq.x < 1.0 && aq.y > 0.0 && aq.y < 1.0) col = texture2D(uAerialTex, aq).rgb;
  }
#ifdef TERRAIN_BARCELONA
  // Not on the airport (the box round its boundary): there the picture's coarse pale roofs and aprons showed as white blotches and stripes on the grass.
  if (wp.x > -2400.0 && wp.x < 2350.0 && wp.y > -1900.0 && wp.y < 2050.0 && vTerrainPos.y > 2.5) col = vec3(0.075, 0.17, 0.035) * (0.92 + 0.16 * tNoise(wp * 0.03));
#endif
#endif
  diffuseColor.rgb *= col;
}
`

const FRAGMENT_NORMAL = /* glsl */ `
#if !defined(TERRAIN_LITE) && !defined(TERRAIN_MID) && !defined(TERRAIN_SMOOTH)
// Fine relief: a tilt of the normal from the detail noise, so the ground catches low sun instead of reading flat.
{
  float bf = 1.0 - smoothstep(40.0, 900.0, length(vTerrainPos - cameraPosition));
  if (bf > 0.0) {
    vec2 bp = vTerrainPos.xz * 0.32;
    float e = 0.45;
    float n0 = tNoise(bp);
    vec3 tilt = vec3(tNoise(bp + vec2(e, 0.0)) - n0, 0.0, tNoise(bp + vec2(0.0, e)) - n0) * (-1.1 * bf);
    normal = normalize(normal + (viewMatrix * vec4(tilt, 0.0)).xyz);
  }
  float bg = 1.0 - smoothstep(6.0, 70.0, length(vTerrainPos - cameraPosition));
  if (bg > 0.0) {
    vec2 bp2 = vTerrainPos.xz * 2.4;
    float m0 = tNoise(bp2);
    vec3 tilt2 = vec3(tNoise(bp2 + vec2(0.35, 0.0)) - m0, 0.0, tNoise(bp2 + vec2(0.0, 0.35)) - m0) * (-1.6 * bg);
    normal = normalize(normal + (viewMatrix * vec4(tilt2, 0.0)).xyz);
  }
}
#endif
`

/** How much of the night the city's lights show (0 by day, 1 at night): set by the Delhi scene. */
export const nightUniform = { value: 0 }

/** Shared terrain material; dispose it when the terrain unmounts. */
export function createTerrainMaterial(detail: 'lite' | 'mid' | 'full' = 'full', solidSea = false): MeshLambertMaterial {
  const lite = detail === 'lite'
  const defines = (lite ? '#define TERRAIN_LITE\n' : detail === 'mid' ? '#define TERRAIN_MID\n' : '') + (solidSea ? '#define TERRAIN_SOLID_SEA\n' : '') + (IS_CITY_WORLD ? '#define TERRAIN_SMOOTH\n' : '') + (IS_BARCELONA ? '#define TERRAIN_BARCELONA\n' : '')
  // Lambert, not PBR: the ground is matte, and this skips the specular terms for every pixel of the screen it covers.
  const material = new MeshLambertMaterial({ color: 0xffffff })
  const uniforms: Record<string, { value: Color }> = {}
  for (const [name, hex] of Object.entries(PALETTE)) uniforms[name] = { value: new Color(hex) }
  // Animated from outside: the clock and how strong the cloud shadows are (weather and time of day).
  const live = { uTime: { value: 0 }, uCloudShade: { value: 0.16 }, uDrift: { value: new Vector2() }, uCut: { value: 0.59 } }
  const tile = {
    uTileTex: { value: null as Texture | null },
    uTileBox: { value: new Vector4(TILE.cx, TILE.cz, IS_MAIN_WORLD ? TILE.half : 0, TILE.fade) },
    uTileOn: { value: 0 },
    uValleyTex: { value: null as Texture | null },
    uValleyBox: { value: new Vector4(VALLEY.cx, VALLEY.cz, IS_MAIN_WORLD ? VALLEY.half : 0, VALLEY.fade) },
    uValleyOn: { value: 0 },
    uAerialTex: { value: null as Texture | null },
    uAerialBox: { value: new Vector4(-11000, -10000, 22000, 20000) },
    uAerialOn: { value: 0 },
    uLightsTex: { value: null as Texture | null },
    uArenaTex: { value: null as Texture | null },
    uArenaHalf: { value: ARENA_HALF },
    uArenaOn: { value: 0 },
    uNightK: nightUniform,
  }
  // The tiles' colour maps stream in after the terrain starts; until they arrive the procedural colours show.
  let disposed = false
  const loadColour = (file: string, tex: { value: Texture | null }, on: { value: number }) =>
    new TextureLoader().load(`${import.meta.env.BASE_URL}terrain/${file}`, (t) => {
      if (disposed) {
        t.dispose()
        return
      }
      t.flipY = false
      t.colorSpace = SRGBColorSpace
      t.minFilter = LinearMipmapLinearFilter
      t.anisotropy = 4
      t.needsUpdate = true
      tex.value = t
      on.value = 1
    })
  if (IS_CITY_WORLD) {
    new TextureLoader().load(`${import.meta.env.BASE_URL}${CITY_DIR}/aerial-9.webp`, (t) => {
      if (disposed) return t.dispose()
      // Row 0 of the picture is the north-west corner (the smallest z): it is read top-down, not flipped.
      t.flipY = false
      t.colorSpace = SRGBColorSpace
      t.minFilter = LinearMipmapLinearFilter
      t.anisotropy = 8
      t.needsUpdate = true
      tile.uAerialTex.value = t
      tile.uAerialOn.value = 1
    })
    // The city's lights, for the night.
    new TextureLoader().load(`${import.meta.env.BASE_URL}${CITY_DIR}/aerial-lights-1.webp`, (t) => {
      if (disposed) return t.dispose()
      t.flipY = false
      t.colorSpace = SRGBColorSpace
      t.minFilter = LinearMipmapLinearFilter
      t.needsUpdate = true
      tile.uLightsTex.value = t
    })
  }
  if (WORLD_ID === 'desert' || WORLD_ID === 'country' || WORLD_ID === 'snow' || WORLD_ID === 'red' || WORLD_ID === 'battlefield') loadColour(`arena-${WORLD_ID}.webp`, tile.uArenaTex, tile.uArenaOn)
  if (IS_MAIN_WORLD) {
    loadColour('tile-colour.webp', tile.uTileTex, tile.uTileOn)
    loadColour('valley-colour.webp', tile.uValleyTex, tile.uValleyOn)
  }
  material.addEventListener('dispose', () => {
    disposed = true
    tile.uTileTex.value?.dispose()
    tile.uValleyTex.value?.dispose()
    tile.uAerialTex.value?.dispose()
    tile.uLightsTex.value?.dispose()
    tile.uArenaTex.value?.dispose()
  })
  material.userData.live = live
  material.userData.tile = tile
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, live, tile)
    shader.uniforms.uNoiseTex = { value: getNoiseTexture() }
    shader.uniforms.uAirports ={ value: AIRPORTS.map((a) => new Vector2(a.center.x, a.center.z)) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
#define AIRPORT_COUNT ${AIRPORTS.length}
${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define AIRPORT_COUNT ${AIRPORTS.length}\n${defines}${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT_COLOR}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef TERRAIN_SMOOTH
  if (uNightK > 0.01 && uAerialOn > 0.5) {
    vec2 lq = (vTerrainPos.xz - uAerialBox.xy) / uAerialBox.zw;
    bool onAirport = false;
#ifdef TERRAIN_BARCELONA
    // (The painted light of the terminals' footprints showed as orange patches on the apron.)
    onAirport = vTerrainPos.x > -2400.0 && vTerrainPos.x < 2350.0 && vTerrainPos.z > -1900.0 && vTerrainPos.z < 2050.0;
#endif
    if (!onAirport && lq.x > 0.0 && lq.x < 1.0 && lq.y > 0.0 && lq.y < 1.0) totalEmissiveRadiance += texture2D(uLightsTex, lq).rgb * uNightK;
  }
#endif`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAGMENT_NORMAL}`)
  }
  material.customProgramCacheKey = () => `flysim-terrain-v22-${detail}${solidSea ? '-s' : ''}${IS_CITY_WORLD ? '-d' + CITY_DIR : ''}`
  return material
}
