/**
 * lens-graphics/grass.js: a high-definition grass and ground-cover field (hundreds of thousands of real blades), for three.js r160 and later (WebGL2).
 *
 * One call carpets the ground around the camera with real blades: curved, tapered 8/4/2-segment Bezier ribbons with rounded normals, GPU-instanced in chunks
 * that sit exactly on lens terrain (its own 1 m triangles are matched) and grow only where the terrain's grass field, biome, slope and sea level allow.
 * Density thins smoothly with distance (far blades widen and turn to the camera: no popping), chunks are frustum culled and built a few per frame. Wind:
 * gust fronts that roll across the field (brighter bands), steered by a wind director (calm -> new direction -> ramp -> hold -> decay), eddies, a
 * spring-damped bend simulated on the GPU and per-blade flutter. Every lens character and vehicle in the scene parts and flattens the blades by itself
 * (any other object: addTrampler), and they spring back over seconds. Shading: sun/moon translucency, sheen, root AO, dry/green patches, dead blades,
 * seed heads, wildflowers, shadows received, fog and sky.js aerial perspective, tone mapping; sky.js lights it day and night. Nine kinds cover the biomes.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   import { createTerrain } from 'lens-graphics/terrain.js';
 *   import { createGrass } from 'lens-graphics/grass.js';
 *   const sky = createSky({ renderer, scene, time: 10 });
 *   const terrain = createTerrain({ renderer, scene, camera, preset: 'island', sky });
 *   const grass = createGrass({ renderer, scene, terrain, kind: 'meadow', exclude: [house] });   // house: a building.js result (its bounds), a Box3 or a mesh
 *   grass.exclude({ path: [[0, 0], [20, 8]], width: 1.5 });                       // a footpath; also { minX, maxX, minZ, maxZ }, { x, z, radius }, { polygon: [[x, z], ...] }
 *   grass.addTrampler(ball, 0.4);                                                 // anything else that should flatten it (lens characters and vehicles already do)
 *   // every frame:
 *   grass.update(dt, camera);
 *
 * Options (all optional; pass renderer, scene and terrain or heightAt): renderer (needed for the wind spring and trampling), scene, camera (build the first view
 * around it), terrain (a lens terrain: heightAt, biomeAt, seaLevel, its 'grass' field; default scene.userData.lensTerrain when no heightAt is given), heightAt(x, z)
 * (your own ground instead), biomeAt(x, z) (names read by `biomes`), colorAt(x, z) (ground colour: hex, [r, g, b] 0..1 sRGB or THREE.Color; blades take it in by
 * `groundBlend`), seaLevel (the terrain's, else -Infinity), kind ('meadow' | 'lawn' | 'tall' | 'savanna' | 'alpine' | 'dune' | 'wheat' | 'reeds' | 'snow', 'meadow'),
 * seed (1), area (unbounded: grows wherever the camera goes; a number = square side centred on 0, or { minX, maxX, minZ, maxZ }), where(x, z, h, slope, biome)
 * (true/false or 0..1 density; slope is rise over run), exclude ([]: shapes as in grass.exclude, building.js results, createTown results), margin (0.35 m: blades thin
 * and shorten toward an exclusion's edge), maxSlope (0.85 rise/run), autoTrample (true: scene.userData.lensCharacters and lensVehicles flatten it), heightStep (m:
 * 1 with lens terrain, else 0.5), chunkSize (10 m), castShadow (false: blades receive shadows; true: the near ones cast too), wind ({ x: 1, z: 0.35, strength: 1 }:
 * the same shape as foliage.js, pass both the same), gust ({ scale: 0.03, speed: 0.22, cover: 0.55, strength: 1 }), windDirector (true), trail ({ size: 40 m,
 * resolution: 256, recovery: 4 s, press: 12 /s }), quality (a createQuality; default currentQuality()), buildBudgetMs (3: CPU per frame; the first view at once).
 * Kind parameters (each kind sets them; any can be passed as an option to override): height ([min, max] m), density (blades per m2 at the camera), width (m at
 * the base), curl (0..1 rest bend), stiffness (wind response, 1), heads (0..1 share of stalks with a head), head ('seed' | 'ear' | 'plume' | 'cattail'), headLength
 * (share of the stalk), headWidth (m), headHeight (stalk height x), leafHeight (plain blades' height x when heads > 0), colors ({ root, base, tip, dry, head } hex),
 * dry (0..1 dry patches), patch (1/m), tall (0..1 tall/short patches), sparse (0..1 bare patches), clump (0..1 tussocks), clumpSize (m), rows (m between crop rows,
 * 0 none), rowAngle (rad), flowers (per m2), flowerTypes (up to 6 of 'poppy', 'daisy', 'buttercup', 'cornflower', 'clover', 'marigold', 'gentian', 'edelweiss',
 * 'aster'), flowerHeight ([min, max] m), flowerSize (m petal length), translucency (1), roughness (0.5), snow (0..1 dusting), groundBlend (0..1, 0.35 with colorAt),
 * biomes ({ grass: 1, forest: 0.6, beach: 0.04, desert: 0, rock: 0.1, snow: 0, ... }), useField (true: obey the terrain's grass field; dune and reeds: false),
 * band ([low, high] m above seaLevel), nearRange (m of full density, 8; beyond it blades thin and widen), range (m where the field ends, 100; grows with height).
 * Quality: registers the knob 'grass' (order 18, levels 1, 0.75, 0.55, 0.4: density x near range, range) with settings.js; the quality tier scales it at start.
 * A wrong setup (no ground, no renderer, no camera in update, an unknown kind or shape) prints a console.warn that says the fix.
 * Returned: { group, kind, params, update(dt, camera), addTrampler(target, radius = 0.6, { strength: 1, height: 1.5 }) -> { remove() } (target: an Object3D (feet
 *   at its position), { position }, { x, z } or () => ({ x, y, z })), removeTrampler(target), press(x, z, radius, strength = 1) (one stamp: a footprint, a landing),
 *   exclude(shape | [shapes]) -> remove(), setWind(x, z, strength), wind { x, z, strength } (now, after the director), setKind(kind, overrides), setSnow(0..1),
 *   at(x, z) -> { density, height } (stealth, footstep sounds), refresh() (rebuild: after your heightAt or where changed), stats() -> { blades (in view), flowers,
 *   chunks, draws, pending }, dispose() }. scene.userData.lensGrass is set to the field. GRASS_KINDS lists the kinds.
 */
import * as THREE from 'three';
import { registerKnob, currentQuality } from './settings.js';

// ---------------------------------------------------------------- kinds
const FLOWER_TYPES = {
  poppy: { color: 0xd8261a, mid: 0x1c120c, petals: 4, length: 1.0, width: 1.35, cup: 0.55 },
  daisy: { color: 0xf4f2ea, mid: 0xf2b51a, petals: 8, length: 1.0, width: 0.42, cup: 0.12 },
  buttercup: { color: 0xf7c815, mid: 0xd89a00, petals: 5, length: 0.75, width: 1.05, cup: 0.75 },
  cornflower: { color: 0x3b62dc, mid: 0x23286e, petals: 8, length: 0.9, width: 0.55, cup: 0.3 },
  clover: { color: 0xcf7fc2, mid: 0x9c4a92, petals: 8, length: 0.5, width: 0.7, cup: 1.15 },
  marigold: { color: 0xf2861a, mid: 0x6b2a08, petals: 6, length: 0.9, width: 0.85, cup: 0.45 },
  gentian: { color: 0x2346cc, mid: 0x172066, petals: 5, length: 0.85, width: 0.9, cup: 1.0 },
  edelweiss: { color: 0xeef0e8, mid: 0xd6dbab, petals: 7, length: 0.8, width: 0.6, cup: 0.05 },
  aster: { color: 0x9b6ad8, mid: 0xf0c020, petals: 8, length: 0.95, width: 0.4, cup: 0.1 },
};
const HEADS = { seed: 1, ear: 2, plume: 3, cattail: 4 };
const GREEN_BIOMES = { grass: 1, meadow: 1, forest: 0.6, jungle: 0.5, beach: 0.04, desert: 0, rock: 0.1, snow: 0, water: 0 };
const BASE = { height: [0.25, 0.62], density: 170, width: 0.022, curl: 0.5, stiffness: 1, heads: 0.06, head: 'seed', headLength: 0.2, headWidth: 0.011, headHeight: 1.3, leafHeight: 1,
  colors: { root: 0x1e2a0c, base: 0x52702a, tip: 0x9db357, dry: 0xa79c4c, head: 0xb7a274 }, dry: 0.6, patch: 0.06, tall: 0.35, sparse: 0.15, clump: 0, clumpSize: 1, rows: 0, rowAngle: 0.35,
  flowers: 0.6, flowerTypes: ['poppy', 'daisy', 'buttercup', 'cornflower'], flowerHeight: [0.25, 0.5], flowerSize: 0.045, translucency: 1, roughness: 0.5, snow: 0,
  biomes: GREEN_BIOMES, useField: true, band: [0.35, Infinity], nearRange: 8, range: 100 };
export const GRASS_KINDS = {
  meadow: {},
  lawn: { height: [0.05, 0.09], density: 320, width: 0.006, curl: 0.25, stiffness: 0.55, heads: 0, colors: { root: 0x173210, base: 0x3d7a20, tip: 0x7fb33d, dry: 0x8f9f44 },
    dry: 0.12, patch: 0.08, tall: 0.15, sparse: 0, flowers: 0.12, flowerTypes: ['daisy'], flowerHeight: [0.05, 0.09], flowerSize: 0.011, nearRange: 6, range: 70 },
  tall: { height: [0.65, 1.35], density: 90, width: 0.018, curl: 0.6, heads: 0.12, headLength: 0.18, colors: { root: 0x1b260b, base: 0x4c6a24, tip: 0x98aa50, dry: 0xae9e50, head: 0xbca77a },
    dry: 0.5, flowers: 0.12, flowerTypes: ['poppy', 'daisy', 'clover'], flowerHeight: [0.5, 0.9], nearRange: 10, range: 110 },
  savanna: { height: [0.5, 1.15], density: 90, width: 0.01, curl: 0.75, heads: 0.16, headLength: 0.22, colors: { root: 0x5a4820, base: 0xb09650, tip: 0xdcc58a, dry: 0xc9a85c, head: 0xd9c08a },
    dry: 0.65, patch: 0.03, clump: 0.6, clumpSize: 0.9, sparse: 0.3, flowers: 0.02, flowerTypes: ['marigold'], biomes: { ...GREEN_BIOMES, beach: 0.3, rock: 0.3 }, range: 110 },
  alpine: { height: [0.06, 0.2], density: 260, width: 0.006, curl: 0.35, stiffness: 0.7, heads: 0.03, headLength: 0.25, colors: { root: 0x22301a, base: 0x587a38, tip: 0x9aae6c, dry: 0xa29a62, head: 0xb0a07a },
    dry: 0.3, patch: 0.07, flowers: 1.1, flowerTypes: ['gentian', 'edelweiss', 'buttercup', 'aster'], flowerHeight: [0.06, 0.15], flowerSize: 0.014, biomes: { ...GREEN_BIOMES, rock: 0.35, snow: 0.15 }, nearRange: 6, range: 80 },
  dune: { height: [0.45, 0.95], density: 60, width: 0.006, curl: 0.9, heads: 0.06, colors: { root: 0x6a673c, base: 0x96a066, tip: 0xd8cf9a, dry: 0xcfbe88, head: 0xd6c69a },
    dry: 0.5, clump: 0.85, clumpSize: 1.4, sparse: 0.35, flowers: 0, biomes: { beach: 1, desert: 0.5, grass: 0.5, forest: 0.2, rock: 0.05 }, useField: false, band: [0.4, Infinity] },
  wheat: { height: [0.85, 1.0], density: 200, width: 0.008, curl: 0.2, stiffness: 0.55, heads: 0.6, head: 'ear', headLength: 0.12, headWidth: 0.016, headHeight: 1.0, leafHeight: 0.62,
    colors: { root: 0x6a5624, base: 0xc8a24a, tip: 0xe4c870, dry: 0xd2b25c, head: 0xd9b45a }, dry: 0.25, patch: 0.05, tall: 0.12, sparse: 0, rows: 0.2, flowers: 0.02, flowerTypes: ['poppy', 'cornflower'], flowerHeight: [0.6, 0.85] },
  reeds: { height: [1.2, 2.2], density: 60, width: 0.016, curl: 0.35, stiffness: 0.7, heads: 0.15, head: 'cattail', headLength: 0.12, headWidth: 0.026, headHeight: 1.08,
    colors: { root: 0x2c3816, base: 0x5e7032, tip: 0xa3a564, dry: 0x9a8f50, head: 0x4a2e1a }, dry: 0.35, clump: 0.55, clumpSize: 1.2, flowers: 0, biomes: { ...GREEN_BIOMES, beach: 1, forest: 0.6 }, useField: false, band: [-0.6, 1.8], nearRange: 10, range: 110 },
  snow: { height: [0.15, 0.4], density: 130, colors: { root: 0x2a3020, base: 0x5d6b40, tip: 0x8e9466, dry: 0x9a9068, head: 0xa89a78 }, dry: 0.4, snow: 0.75, flowers: 0, biomes: { ...GREEN_BIOMES, snow: 1, rock: 0.2 } },
};
const PARAM_KEYS = Object.keys(BASE);

// ---------------------------------------------------------------- CPU hash + noise (stable for a seed: the field never changes as the camera moves)
function hash(x, z, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, z, s) { const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- GLSL
const LGR_SAFE = /* glsl */`
vec3 lgrSafe(vec3 v) { float l = dot(v, v); return l > 1e-12 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0); }   // NaN-safe normalize
vec2 lgrSafe(vec2 v) { float l = dot(v, v); return l > 1e-12 ? v * inversesqrt(l) : vec2(1.0, 0.0); }
`;
const WIND_GLSL = /* glsl */`
${LGR_SAFE}
uniform float uLgrTime; uniform vec2 uLgrWindDir; uniform float uLgrWind; uniform vec4 uLgrGust; uniform vec4 uLgrOff;
float lgrHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float lgrNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lgrHash(i), lgrHash(i + vec2(1.0, 0.0)), f.x), mix(lgrHash(i + vec2(0.0, 1.0)), lgrHash(i + vec2(1.0, 1.0)), f.x), f.y); }
// the wind's target bend (fraction of blade height) at p: gust fronts that travel downwind, fast ripples riding them, eddies that turn it locally
vec2 lgrWindAt(vec2 p) {
  vec2 q = p * uLgrGust.x - uLgrOff.xy;
  float g = lgrNoise(q) * 0.62 + lgrNoise(q * 2.3 + 7.3) * 0.38;
  g = smoothstep(1.0 - uLgrGust.z - 0.12, 1.0 - uLgrGust.z + 0.38, g);
  float r = lgrNoise(p * uLgrGust.x * 4.5 - uLgrOff.zw);
  float e = (lgrNoise(p * 0.045 + uLgrTime * 0.03) - 0.5) * 1.3;
  float ce = cos(e), se = sin(e);
  vec2 d = vec2(uLgrWindDir.x * ce - uLgrWindDir.y * se, uLgrWindDir.x * se + uLgrWindDir.y * ce);
  return d * uLgrWind * (0.08 + g * uLgrGust.w * (0.55 + 0.6 * r) + 0.1 * r);
}`;

const VERT_HEAD = /* glsl */`
attribute vec4 aLgrBlade; attribute vec4 aLgrShape; attribute vec4 aLgrInfo;
uniform vec3 uLgrEye; uniform vec4 uLgrLod; uniform vec4 uLgrLod2; uniform vec4 uLgrBlade; uniform vec4 uLgrHead;
uniform vec3 uLgrColRoot; uniform vec3 uLgrColBase; uniform vec3 uLgrColTip; uniform vec3 uLgrColDry; uniform vec3 uLgrColHead; uniform vec4 uLgrTone;
uniform sampler2D uLgrBendTex; uniform vec4 uLgrBendWin; uniform sampler2D uLgrTrailTex; uniform vec4 uLgrTrailWin;
#ifdef LENS_FLOWER
attribute float aLgrPart;
uniform vec3 uLgrFlowerCol[6]; uniform vec3 uLgrFlowerMid[6]; uniform vec4 uLgrFlowerShape[6]; uniform vec4 uLgrFlower;
#endif
varying vec3 vLgrCol; varying vec3 vLgrSide; varying vec2 vLgrT;
vec3 lgrPos; vec3 lgrNrm; float lgrGust;
${WIND_GLSL}
float lgrWin(vec2 p, vec4 w) { vec2 r = (p - w.xy) / w.z; return w.w * smoothstep(0.01, 0.08, min(min(r.x, r.y), min(1.0 - r.x, 1.0 - r.y))); }
vec2 lgrBend(vec2 p) { vec2 a = lgrWindAt(p); float k = lgrWin(p, uLgrBendWin); if (k > 0.0) a = mix(a, texture(uLgrBendTex, p / uLgrBendWin.z).xy, k); return a; }
vec3 lgrTrail(vec2 p) { float k = lgrWin(p, uLgrTrailWin); return k > 0.0 ? texture(uLgrTrailTex, p / uLgrTrailWin.z).xyz * vec3(1.0, 1.0, k) : vec3(0.0); }
// the tip's sideways offset (fraction of height) from rest lean, wind, flutter and trampling; returns the crush in z
vec3 lgrTipOffset(vec2 root, vec2 fd, float lean, float stiff, float r1, float r2) {
  vec2 d = fd * lean;
  vec2 wb = lgrBend(root) * stiff; d += wb;
  float gust = length(wb); lgrGust = gust;
  d += vec2(-uLgrWindDir.y, uLgrWindDir.x) * sin(uLgrTime * (6.0 + 5.0 * r1) + r2 * 6.2831) * 0.03 * (0.25 + gust * 1.5) * uLgrWind;
  d += uLgrWindDir * sin(uLgrTime * (2.1 + r2) + dot(root, uLgrWindDir) * 0.9) * 0.04 * gust;
  vec3 tr = lgrTrail(root); float crush = smoothstep(0.0, 0.8, tr.z);
  if (crush > 0.001) { vec2 pd = dot(tr.xy, tr.xy) > 1e-6 ? lgrSafe(tr.xy) : fd; d = mix(d, pd * 0.97, crush); }
  float dl = length(d); if (dl > 0.97) d *= 0.97 / dl;
  return vec3(d, crush);
}
float lgrThin(float dist, float rank, float full, float horiz, float range) {
  float keep = min(1.0, full * full / max(dist * dist, 1.0)) * uLgrLod.w;
  return clamp((keep - rank) / (0.22 * keep + 0.004), 0.0, 1.0) * (1.0 - smoothstep(range * 0.82, range, horiz));
}
#ifndef LENS_FLOWER
void lgrBuild() {
  vec3 root = aLgrBlade.xyz; float rank = aLgrBlade.w;
  float side = position.x, t = position.y;
  float r1 = aLgrInfo.w, r2 = fract(r1 * 7.31 + rank * 3.17), r3 = fract(r1 * 13.7 + aLgrShape.x * 5.3);
  int type = int(aLgrShape.w * 255.0 + 0.5);
  vec3 toEye = uLgrEye - root; float dist = length(toEye);
  float keep = min(1.0, uLgrLod.x * uLgrLod.x / max(dist * dist, 1.0)) * uLgrLod.w;
  float grow = lgrThin(dist, rank, uLgrLod.x, length(toEye.xz), uLgrLod.y);
  float wBoost = clamp(inversesqrt(max(keep, 1e-4)), 1.0, uLgrLod.z * mix(1.0, 2.0, smoothstep(30.0, 120.0, dist)));
  float H = aLgrShape.z * uLgrBlade.x * grow * mix(1.0, 0.6, smoothstep(uLgrLod2.x * 2.0, uLgrLod.y, dist));
  float face = aLgrShape.x * 6.2831853; vec2 fd = vec2(cos(face), sin(face));
  float stiff = uLgrBlade.w * (type > 0 ? 0.7 : 1.0) * (0.7 + 0.6 * r2) * clamp(H / (uLgrBlade.x * 0.45), 0.55, 1.3);
  vec3 tip = lgrTipOffset(root.xz, fd, aLgrShape.y * uLgrBlade.z, stiff, r1, r2);
  vec2 D = tip.xy * H; float ty = max(H * sqrt(max(1.0 - dot(tip.xy, tip.xy), 0.0)), H * 0.1);
  vec3 P1 = vec3(D.x * 0.1, ty * 0.8, D.y * 0.1), P2 = vec3(D.x, ty, D.y);
  vec3 B = 2.0 * (1.0 - t) * t * P1 + t * t * P2;
  vec3 T = lgrSafe(2.0 * (1.0 - t) * P1 + 2.0 * t * (P2 - P1) + vec3(0.0, 1e-5, 0.0));
  vec3 ve = toEye / max(dist, 1e-3);
  vec3 s0 = vec3(-fd.y, 0.0, fd.x);
  vec3 sc = cross(vec3(0.0, 1.0, 0.0), ve); sc = dot(sc, sc) > 1e-6 ? lgrSafe(sc) : s0; sc *= sign(dot(sc, s0) + 1e-4);
  float edgeOn = 1.0 - abs(dot(lgrSafe(cross(s0, T)), ve));
  float bill = type > 0 ? 1.0 : clamp(smoothstep(uLgrLod2.x, uLgrLod2.y, dist) * 0.9 + edgeOn * edgeOn * 0.45, 0.0, 1.0);
  vec3 S = lgrSafe(mix(s0, sc, bill));
  float w;
  float hl = uLgrHead.x, hu = (t - (1.0 - hl)) / hl;
  if (type == 0) w = uLgrBlade.y * (0.75 + 0.5 * r3) * pow(max(1.0 - t, 0.0), 0.6) * (0.6 + 0.4 * smoothstep(0.0, 0.2, t));
  else {
    w = uLgrBlade.y * 0.28;
    if (hu > 0.0) {
      float hw = uLgrHead.y * (0.8 + 0.4 * r3);
      if (type == 1) w = max(w * (1.0 - hu), hw * pow(max(sin(3.14159 * hu), 0.0), 0.7));
      else if (type == 2) w = hw * pow(max(sin(3.14159 * min(hu * 1.12, 1.0)), 0.0), 0.35) * (0.8 + 0.2 * abs(sin(hu * 34.0)));
      else if (type == 3) w = hw * 1.8 * pow(max(sin(3.14159 * hu), 0.0), 0.85);
      else w = hu < 0.78 ? max(w, hw * smoothstep(0.0, 0.08, hu) * (1.0 - smoothstep(0.7, 0.78, hu))) : w * 0.6 * (1.0 - hu) / 0.22;
    }
  }
  w *= wBoost * mix(0.6, 1.0, grow);
  lgrPos = root + vec3(0.0, -0.035, 0.0) + B + S * (side * w * 0.5);
  lgrNrm = lgrSafe(cross(S, T));
  vLgrSide = lgrSafe(normalMatrix * S) * side * uLgrLod2.z;
  // colour: palette, dry patches, per-blade jitter, ground colour, root-to-tip gradient, heads, snow
  float pn = lgrNoise(root.xz * uLgrTone.y) * 0.65 + lgrNoise(root.xz * uLgrTone.y * 3.1 + 5.0) * 0.35;
  float dry = clamp(smoothstep(0.38, 0.78, pn) * uLgrTone.x + (r2 - 0.5) * 0.35 * uLgrTone.x, 0.0, 1.0);
  dry = max(dry, step(0.94, r3) * 0.85);   // a few dead blades everywhere
  vec3 base = mix(uLgrColBase, uLgrColDry, dry) * (0.8 + 0.4 * r3);
  base = mix(base, pow(aLgrInfo.rgb, vec3(2.2)) * 1.1, uLgrTone.z);
  vec3 col = mix(uLgrColRoot * (0.8 + 0.4 * r1), base, smoothstep(0.0, 0.5, t));
  col = mix(col, mix(uLgrColTip, uLgrColDry * 1.15, dry) * (0.85 + 0.3 * r1), smoothstep(0.45, 1.0, t) * 0.6);
  if (type > 0) col = mix(mix(col, base * 0.9, 0.5), uLgrColHead * (0.75 + 0.5 * r1), smoothstep(-0.05, 0.05, hu));
  col = mix(col, vec3(0.86, 0.9, 0.95), uLgrTone.w * smoothstep(0.3, 1.0, t) * smoothstep(0.35, 0.65, r1 * 0.5 + pn * 0.5));
  col *= 1.0 + 0.3 * smoothstep(0.15, 0.6, lgrGust) * t;   // gusts roll across the field as brighter bands: bent blades show their sheen
  // toward the end of the field the blades take the flat mid-tone the ground is painted in (no bright tips, no sheen): the field fades, no lit 'fence' at its edge
  float lgrFar = smoothstep(uLgrLod.x * 1.5, uLgrLod.y * 0.9, length(toEye.xz));
  vLgrCol = mix(col, mix(base, uLgrColRoot, 0.4) * 0.6, lgrFar * 0.8);
  vLgrT = vec2(t * (1.0 - tip.z * 0.6), (type > 0 && hu > 0.0 ? 0.35 : 1.0) * (1.0 - tip.z * 0.4));
}
#else
void lgrBuild() {
  vec3 root = aLgrBlade.xyz; float rank = aLgrBlade.w; float r1 = aLgrInfo.w, r2 = fract(r1 * 7.31 + rank * 3.17);
  vec3 toEye = uLgrEye - root; float dist = length(toEye);
  float grow = lgrThin(dist, rank, uLgrFlower.z, length(toEye.xz), uLgrFlower.w);
  float H = aLgrShape.z * uLgrFlower.y * grow;
  float face = aLgrShape.x * 6.2831853; vec2 fd = vec2(cos(face), sin(face));
  vec3 tip = lgrTipOffset(root.xz, fd, aLgrShape.y * 0.25, 0.55 * uLgrBlade.w, r1, r2);
  vec2 D = tip.xy * H; float ty = max(H * sqrt(max(1.0 - dot(tip.xy, tip.xy), 0.0)), H * 0.1);
  vec3 P1 = vec3(D.x * 0.1, ty * 0.7, D.y * 0.1), P2 = vec3(D.x, ty, D.y);
  int part = int(aLgrPart + 0.5), ti = int(aLgrShape.w * 255.0 + 0.5);
  vec4 sh = uLgrFlowerShape[ti];
  vec3 ve = toEye / max(dist, 1e-3);
  vec3 P, N, col; vLgrSide = vec3(0.0);
  if (part == 0) {   // the stem: a thin ribbon turned to the camera
    float t = position.y, side = position.x;
    vec3 B = 2.0 * (1.0 - t) * t * P1 + t * t * P2;
    vec3 T = lgrSafe(2.0 * (1.0 - t) * P1 + 2.0 * t * (P2 - P1) + vec3(0.0, 1e-5, 0.0));
    vec3 S = cross(T, ve); S = dot(S, S) > 1e-6 ? lgrSafe(S) : vec3(1.0, 0.0, 0.0);
    P = B + S * side * 0.0017 * mix(1.0, 2.5, smoothstep(5.0, 30.0, dist)) * grow;
    N = lgrSafe(cross(S, T)); col = uLgrColBase * mix(0.45, 0.85, t); vLgrT = vec2(t, 0.8);
    vLgrSide = lgrSafe(normalMatrix * S) * side * 0.5;
  } else {
    vec3 T1 = lgrSafe(P2 - P1 + vec3(0.0, 1e-5, 0.0));
    vec3 hu = lgrSafe(T1 + vec3(fd.x, 0.0, fd.y) * (aLgrShape.y - 0.5) * 0.7 + vec3(0.0, 0.7, 0.0));
    vec3 hx = lgrSafe(cross(hu, vec3(0.0, 0.0, 1.0)) + vec3(1e-5, 0.0, 0.0)); vec3 hz = cross(hx, hu);
    float size = uLgrFlower.x * (0.7 + 0.6 * r2) * grow * mix(1.0, 2.2, smoothstep(10.0, 45.0, dist));
    if (part == 1) {
      float k = position.x, u = position.y, v = position.z, n = sh.x;
      float ang = k * 6.2831853 / n + face * 2.0;
      vec3 dir = hx * cos(ang) + hz * sin(ang), perp = cross(hu, dir);
      vec3 along = lgrSafe(dir * cos(sh.w) + hu * sin(sh.w));
      P = P2 + along * (u * sh.y * size) + perp * (v * sh.z * size * 0.5) + hu * (u * u * 0.18 * size);
      if (k > n - 0.5) P = P2;
      N = lgrSafe(cross(along, perp));
      col = mix(uLgrFlowerMid[ti], uLgrFlowerCol[ti] * (0.85 + 0.3 * r1), smoothstep(0.0, 0.3, u)); vLgrT = vec2(1.0, 1.4);
    } else {
      float a = position.x * 6.2831853, r = position.y;
      P = P2 + (hx * cos(a) + hz * sin(a)) * r * size * 0.3 + hu * (1.0 - r * r) * size * 0.14;
      N = hu; col = uLgrFlowerMid[ti]; vLgrT = vec2(1.0, 0.4);
    }
  }
  lgrPos = root + vec3(0.0, -0.035, 0.0) + P; lgrNrm = N; vLgrCol = col;
}
#endif
`;

const FRAG_HEAD = /* glsl */`
${LGR_SAFE}
varying vec3 vLgrCol; varying vec3 vLgrSide; varying vec2 vLgrT;
uniform vec3 uLgrTrans; uniform vec4 uLgrShade;
vec3 lgrTransLight(IncidentLight L, vec3 n, vec3 v) {   // light through the blade: strong looking toward the light, some through the far face
  float back = pow(saturate(dot(v, -L.direction)), 4.0);
  float thru = saturate(dot(-n, L.direction));
  return L.color * uLgrTrans * (back * 1.6 + thru * 0.5) * vLgrT.y * RECIPROCAL_PI;
}`;

let CHUNKS = null;
function chunks() {
  if (CHUNKS) return CHUNKS;
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  CHUNKS = {
    lights: THREE.ShaderChunk.lights_fragment_begin.split(call).join(call + '\nreflectedLight.directDiffuse += lgrTransLight( directLight, geometryNormal, geometryViewDir ) * material.diffuseColor;\n'),
    normal: THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', `normal = lgrSafe( normal * faceDirection + vLgrSide );
      normal = lgrSafe( mix( normal, lgrSafe( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ), mix( uLgrShade.y, uLgrShade.z, smoothstep( 6.0, 50.0, length( vViewPosition ) ) ) ) );`),
  };
  return CHUNKS;
}

// sim passes (fullscreen triangle into a float target): the wind's spring-damped bend, and the trample trail
const SIM_VERT = /* glsl */`in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SIM_HEAD = /* glsl */`precision highp float; precision highp int;
uniform sampler2D uPrev; uniform vec4 uWin; uniform vec2 uPrevO; uniform float uRes; uniform float uDt; uniform float uReset;
out vec4 oC;
vec2 lgrSimWorld(out vec2 uv) { uv = (floor(gl_FragCoord.xy) + 0.5) / uRes; return uWin.xy + mod(uv * uWin.z - uWin.xy, uWin.z); }
bool lgrSimFresh(vec2 w) { vec2 r = w - uPrevO; return uReset > 0.5 || r.x < 0.0 || r.y < 0.0 || r.x >= uWin.z || r.y >= uWin.z; }`;
const BEND_FRAG = SIM_HEAD + WIND_GLSL + /* glsl */`
uniform vec2 uSpring;
void main() {
  vec2 uv; vec2 w = lgrSimWorld(uv); vec4 s = texture(uPrev, uv); vec2 tgt = lgrWindAt(w);
  if (lgrSimFresh(w)) s = vec4(tgt, 0.0, 0.0);
  vec2 acc = uSpring.x * (tgt - s.xy) - uSpring.y * s.zw;
  s.zw += acc * uDt; s.xy += s.zw * uDt;
  oC = s;
}`;
const TRAIL_FRAG = SIM_HEAD + LGR_SAFE + /* glsl */`
uniform vec4 uTr[16]; uniform vec4 uTv[16]; uniform int uTn; uniform float uRegrow; uniform float uPress;
void main() {
  vec2 uv; vec2 w = lgrSimWorld(uv); vec4 s = texture(uPrev, uv);
  if (lgrSimFresh(w)) s = vec4(0.0);
  s.z = max(0.0, s.z - uRegrow * uDt);
  float a = min(1.0, uPress * uDt);
  for (int i = 0; i < 16; i++) {
    if (i >= uTn) break;
    vec4 T = uTr[i]; vec2 dv = w - T.xy; float dd = length(dv);
    float f = (1.0 - smoothstep(T.z * 0.4, T.z, dd)) * T.w;
    if (f > 0.002) {
      vec2 dir = lgrSafe(dv / max(dd, 1e-3) * 0.8 + uTv[i].xy * 0.7 + vec2(1e-4, 0.0));
      if (f > s.z) s.z += (f - s.z) * max(a, uTv[i].z);
      s.xy = lgrSafe(mix(s.xy, dir, a * f) + vec2(1e-5, 0.0));
    }
  }
  oC = s;
}`;

// ---------------------------------------------------------------- base geometries
function orient(idx, P, expect) {   // make every triangle wind so its face normal agrees with the shader's normal
  for (let k = 0; k < idx.length; k += 3) {
    const a = P[idx[k]], b = P[idx[k + 1]], c = P[idx[k + 2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], e = expect(a, b, c);
    if (n[0] * e[0] + n[1] * e[1] + n[2] * e[2] < 0) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  }
  return idx;
}
function bladeGeometry(seg) {   // position = (side -1..1, t 0..1, 0); rows crowd toward the tip, where heads and bends need them
  const pos = [], rest = [], idx = [];
  for (let i = 0; i < seg; i++) { const t = 1 - Math.pow(1 - i / seg, 1.4); pos.push(-1, t, 0, 1, t, 0); rest.push([-1 + t * 0.5, t, 0], [1 - t * 0.5, t, 0]); }
  pos.push(0, 1, 0); rest.push([0, 1, 0]);
  for (let i = 0; i < seg - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  idx.push((seg - 1) * 2, (seg - 1) * 2 + 1, seg * 2);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(orient(idx, rest, () => [0, 0, 1])); return g;
}
function flowerGeometry() {   // stem (part 0), 8 petals (part 1: petal index, along, across), a domed centre (part 2)
  const pos = [], part = [], rest = [], idx = [], kinds = [];
  const add = (p, k, r) => { pos.push(...p); part.push(k); rest.push(r); kinds.push(k); return part.length - 1; };
  const s = []; for (const t of [0, 0.4, 0.75, 1]) s.push(add([-1, t, 0], 0, [-0.02, t, 0]), add([1, t, 0], 0, [0.02, t, 0]));
  for (let i = 0; i < 3; i++) idx.push(s[i * 2], s[i * 2 + 1], s[i * 2 + 2], s[i * 2 + 1], s[i * 2 + 3], s[i * 2 + 2]);
  const cup = 0.5, al = [Math.cos(cup), Math.sin(cup), 0];
  const pr = (u, v) => [al[0] * u, al[1] * u + u * u * 0.18, -v * 0.5];
  for (let k = 0; k < 8; k++) {
    const q = [[0, 0], [0.3, -1], [0.3, 1], [0.75, -0.8], [0.75, 0.8], [1, 0]].map(([u, v]) => add([k, u, v], 1, pr(u, v)));
    idx.push(q[0], q[1], q[2], q[1], q[3], q[4], q[1], q[4], q[2], q[3], q[5], q[4]);
  }
  const c0 = add([0, 0, 0], 2, [0, 0.14, 0]); const ring = [];
  for (let k = 0; k < 6; k++) { const a = k / 6; ring.push(add([a, 1, 0], 2, [Math.cos(a * 6.2832) * 0.3, 0, Math.sin(a * 6.2832) * 0.3])); }
  for (let k = 0; k < 6; k++) idx.push(c0, ring[k], ring[(k + 1) % 6]);
  const pn = [-Math.sin(cup), Math.cos(cup), 0];
  orient(idx, rest, (a) => (kinds[rest.indexOf(a)] === 0 ? [0, 0, 1] : kinds[rest.indexOf(a)] === 1 ? pn : [0, 1, 0]));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aLgrPart', new THREE.Float32BufferAttribute(part, 1)); g.setIndex(idx); return g;
}

// ---------------------------------------------------------------- exclusion shapes (signed distance: < 0 inside)
function normShape(s) {
  if (!s) return null;
  if (s.bounds && s.bounds.isBox3) s = s.bounds;   // a building.js result
  if (s.isObject3D || s.isBox3) { const b = s.isBox3 ? s : new THREE.Box3().setFromObject(s); return { t: 0, minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z }; }
  if (s.polygon) { const p = s.polygon; const b = bbox(p); return { t: 2, p, ...b }; }
  if (s.path) { const p = s.path, hw = (s.width ?? 2) / 2; const b = bbox(p); return { t: 3, p, hw, minX: b.minX - hw, maxX: b.maxX + hw, minZ: b.minZ - hw, maxZ: b.maxZ + hw }; }
  if (s.radius != null) return { t: 1, x: s.x, z: s.z, r: s.radius, minX: s.x - s.radius, maxX: s.x + s.radius, minZ: s.z - s.radius, maxZ: s.z + s.radius };
  if (s.minX != null) return { t: 0, minX: s.minX, maxX: s.maxX, minZ: s.minZ, maxZ: s.maxZ };
  if (s.x != null && (s.width != null || s.depth != null)) { const hw = (s.width ?? 1) / 2, hd = (s.depth ?? s.width ?? 1) / 2, r = Math.hypot(hw, hd), a = s.rotation || 0;
    return { t: 4, x: s.x, z: s.z, hw, hd, c: Math.cos(a), s: Math.sin(a), minX: s.x - r, maxX: s.x + r, minZ: s.z - r, maxZ: s.z + r }; }
  return null;
}
function bbox(p) { let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity; for (const [x, z] of p) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); } return { minX, maxX, minZ, maxZ }; }
function segDist(x, z, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz; const t = l > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0; return Math.hypot(x - ax - dx * t, z - az - dz * t); }
function shapeDist(e, x, z) {
  if (e.t === 0) { const dx = Math.max(e.minX - x, x - e.maxX), dz = Math.max(e.minZ - z, z - e.maxZ); return dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz); }
  if (e.t === 1) return Math.hypot(x - e.x, z - e.z) - e.r;
  if (e.t === 4) { const lx = (x - e.x) * e.c - (z - e.z) * e.s, lz = (x - e.x) * e.s + (z - e.z) * e.c; const dx = Math.abs(lx) - e.hw, dz = Math.abs(lz) - e.hd; return dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz); }
  const p = e.p; let d = Infinity, inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (e.t === 3 && i === 0) continue;
    d = Math.min(d, segDist(x, z, p[j][0], p[j][1], p[i][0], p[i][1]));
    if (e.t === 2 && ((p[i][1] > z) !== (p[j][1] > z)) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
  }
  return e.t === 3 ? d - e.hw : inside ? -d : d;
}

// ---------------------------------------------------------------- the field
const LEVELS = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1];   // chunk classes: share of the blades a chunk holds (far chunks hold few)
const NB = 16;                                             // rank buckets inside a chunk: the instance count cuts at a bucket
const SEGS = [8, 4, 2];
const TIER_SCALE = { low: 0.5, medium: 0.75, high: 1, ultra: 1.3 };

/** Carpet the ground with grass. See the options at the top of this file. */
export function createGrass(opts = {}) {
  const o = { renderer: null, scene: null, camera: null, seed: 1, kind: 'meadow', margin: 0.35, maxSlope: 0.85, chunkSize: 10, castShadow: false, windDirector: true, autoTrample: true, buildBudgetMs: 3, ...opts };
  const { renderer, scene } = o;
  const warn = (m) => console.warn('grass.js: ' + m);
  if (!scene) warn('no scene: pass createGrass({ renderer, scene, terrain }); the blades are built but not added to anything (add grass.group yourself).');
  if (!renderer) warn('no renderer: wind springs and trampling are off. Pass createGrass({ renderer, scene, ... }).');
  const terrain = o.terrain || (o.heightAt ? null : scene?.userData?.lensTerrain) || null;
  const heightAt = o.heightAt || (terrain ? terrain.heightAt.bind(terrain) : () => 0);
  const biomeAt = o.biomeAt || (terrain?.biomeAt ? terrain.biomeAt.bind(terrain) : null);
  const colorAt = o.colorAt || null;
  const field = !o.heightAt && terrain?.fieldAt && terrain.fields?.grass ? (x, z) => terrain.fieldAt('grass', x, z) : null;   // lens terrain's own grass density (off sand, rock, scree and cliffs)
  const seaLevel = o.seaLevel ?? terrain?.seaLevel ?? -Infinity;
  if (!o.heightAt && !terrain) warn('no ground: blades stand on y = 0. Pass createGrass({ renderer, scene, terrain }) (a lens terrain) or heightAt: (x, z) => y. Create the terrain before the grass.');
  if (o.heightAt && typeof o.heightAt !== 'function') warn('heightAt must be a function (x, z) => y; for a lens terrain pass terrain instead.');
  if (o.kind && !GRASS_KINDS[o.kind]) warn(`unknown kind '${o.kind}', using 'meadow'. Kinds: ${Object.keys(GRASS_KINDS).join(', ')}.`);
  const checker = !o.heightStep && !!terrain && !o.heightAt;
  const hs = o.heightStep || (terrain && !o.heightAt ? 1 : 0.5);
  const C = o.chunkSize, seed = (typeof o.seed === 'number' ? o.seed : [...String(o.seed)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) | 0;
  const area = o.area == null ? null : typeof o.area === 'number' ? { minX: -o.area / 2, maxX: o.area / 2, minZ: -o.area / 2, maxZ: o.area / 2 } : o.area;
  const flat = (a) => (Array.isArray(a) ? a.flatMap(flat) : a && a.buildings ? a.buildings.flatMap(flat) : [a]);   // arrays and createTown results
  const shapes = flat(o.exclude || []).map(normShape).filter(Boolean);
  const group = new THREE.Group(); group.name = 'lens-grass'; group.matrixAutoUpdate = false; scene?.add(group);

  // wind state: base direction + strength, wandered by the director
  const wind = { x: 1, z: 0.35, strength: 1, ...(o.wind || {}) };
  const gust = { scale: 0.03, speed: 0.22, cover: 0.55, strength: 1, ...(o.gust || {}) };
  const trail = { size: 40, resolution: 256, recovery: 4, press: 12, ...(o.trail || {}) };
  const now = { x: 1, z: 0, strength: 1 };
  const base = new THREE.Vector2(wind.x, wind.z).normalize();
  let rs = (seed * 2654435761) >>> 0; const rng = () => { rs = (Math.imul(rs ^ (rs >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return rs / 4294967296; };
  const wd = { phase: 0, t: 0, dur: 4, s0: 0.85, s1: 0.85, a0: 0, a1: 0, mul: 0.85, ang: 0 };

  // uniforms shared by both materials (and their shadow depth materials)
  const U = {
    uLgrTime: { value: 0 }, uLgrWindDir: { value: new THREE.Vector2(1, 0) }, uLgrWind: { value: 1 }, uLgrGust: { value: new THREE.Vector4() }, uLgrOff: { value: new THREE.Vector4() },
    uLgrEye: { value: new THREE.Vector3() }, uLgrLod: { value: new THREE.Vector4() }, uLgrLod2: { value: new THREE.Vector4(18, 60, 0.6, 0) }, uLgrBlade: { value: new THREE.Vector4() }, uLgrHead: { value: new THREE.Vector4() },
    uLgrColRoot: { value: new THREE.Color() }, uLgrColBase: { value: new THREE.Color() }, uLgrColTip: { value: new THREE.Color() }, uLgrColDry: { value: new THREE.Color() }, uLgrColHead: { value: new THREE.Color() },
    uLgrTone: { value: new THREE.Vector4() }, uLgrTrans: { value: new THREE.Vector3() }, uLgrShade: { value: new THREE.Vector4(0.35, 0.45, 0.75, 0) },
    uLgrBendTex: { value: null }, uLgrBendWin: { value: new THREE.Vector4(0, 0, 1, 0) }, uLgrTrailTex: { value: null }, uLgrTrailWin: { value: new THREE.Vector4(0, 0, 1, 0) },
    uLgrFlowerCol: { value: [...Array(6)].map(() => new THREE.Color()) }, uLgrFlowerMid: { value: [...Array(6)].map(() => new THREE.Color()) },
    uLgrFlowerShape: { value: [...Array(6)].map(() => new THREE.Vector4(5, 1, 1, 0.5)) }, uLgrFlower: { value: new THREE.Vector4() },
  };
  const patch = (flower) => function (sh) {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <beginnormal_vertex>', 'lgrBuild();\nvec3 objectNormal = lgrNrm;\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( 1.0, 0.0, 0.0 );\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = lgrPos;');
    const K = chunks();
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + FRAG_HEAD)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vLgrCol * mix( uLgrShade.x, 1.0, smoothstep( 0.0, 0.7, vLgrT.x ) );')
      .replace('#include <normal_fragment_begin>', K.normal).replace('#include <lights_fragment_begin>', K.lights);
    if (flower) sh.vertexShader = '#define LENS_FLOWER\n' + sh.vertexShader;
  };
  const patchDepth = (flower) => function (sh) {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = (flower ? '#define LENS_FLOWER\n' : '') + sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <begin_vertex>', 'lgrBuild();\nvec3 transformed = lgrPos;');
  };
  function makeMats(flower) {
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5, metalness: 0, envMapIntensity: 0.9 });
    m.onBeforeCompile = patch(flower); m.customProgramCacheKey = () => 'lens-grass-' + (flower ? 'f' : 'b');
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    d.onBeforeCompile = patchDepth(flower); d.customProgramCacheKey = () => 'lens-grass-depth-' + (flower ? 'f' : 'b');
    scene?.userData?.lensSky?.setupMaterial?.(m);
    return { m, d };
  }
  const bladeMat = makeMats(false), flowerMat = makeMats(true);
  const bases = SEGS.map(bladeGeometry), flowerBase = flowerGeometry();

  // ---- parameters of the kind, LOD numbers, quality
  let P, HMAX, CAP, FCAP, flowerTypes, kindName;
  let qScale = 1; const quality = o.quality || currentQuality();
  let tierScale = TIER_SCALE[quality?.tier] ?? 1;
  const lod = { R0: 16, range: 100, dens: 1, fR0: 24, fRange: 45 };
  function applyLod() {
    const s = tierScale * qScale;
    lod.dens = s < 1 ? Math.sqrt(s) : 1; const r = s < 1 ? Math.pow(s, 0.25) : Math.sqrt(s);
    lod.R0 = P.nearRange * r; lod.range = P.range * (0.75 + 0.25 * Math.min(1, s)); lod.fR0 = lod.R0 * 1.4; lod.fRange = Math.min(lod.range, 28 + 30 * Math.min(1.2, s) * Math.sqrt(P.flowerSize / 0.03));
    U.uLgrLod.value.set(lod.R0, lod.range, 3.2, lod.dens); U.uLgrFlower.value.set(P.flowerSize, P.flowerHeight[1], lod.fR0, lod.fRange);
    U.uLgrLod2.value.set(lod.R0 * 1.1, lod.R0 * 4, 0.4, 0); }
  function setParams(kind, over = {}) {
    kindName = GRASS_KINDS[kind] ? kind : 'meadow';
    const k = { ...BASE, ...GRASS_KINDS[kindName] }; for (const key of PARAM_KEYS) if (over[key] !== undefined) k[key] = over[key];
    k.colors = { ...BASE.colors, ...(GRASS_KINDS[kindName].colors || {}), ...(over.colors || {}) };
    if (over.groundBlend === undefined) k.groundBlend = colorAt ? 0.35 : 0; else k.groundBlend = over.groundBlend;
    P = k; HMAX = P.height[1] * Math.max(1, P.heads > 0 ? P.headHeight : 1) * (1 + P.tall);
    CAP = Math.ceil(C * C * P.density * 1.08) + 64; FCAP = Math.ceil(C * C * P.flowers * 3.2) + 16;
    flowerTypes = (P.flowerTypes || []).slice(0, 6).map((n) => FLOWER_TYPES[n] || FLOWER_TYPES.daisy);
    const col = P.colors, cu = U;
    cu.uLgrColRoot.value.set(col.root); cu.uLgrColBase.value.set(col.base); cu.uLgrColTip.value.set(col.tip); cu.uLgrColDry.value.set(col.dry); cu.uLgrColHead.value.set(col.head ?? col.tip);
    cu.uLgrBlade.value.set(HMAX, P.width, P.curl, P.stiffness); cu.uLgrHead.value.set(P.headLength, P.headWidth, HEADS[P.head] || 1, 0);
    cu.uLgrTone.value.set(P.dry, P.patch, P.groundBlend, P.snow);
    cu.uLgrTrans.value.set(1.0, 1.05, 0.5).multiplyScalar(P.translucency);
    flowerTypes.forEach((f, i) => { cu.uLgrFlowerCol.value[i].set(f.color); cu.uLgrFlowerMid.value[i].set(f.mid); cu.uLgrFlowerShape.value[i].set(f.petals, f.length, f.width, f.cup); });
    bladeMat.m.roughness = P.roughness; flowerMat.m.roughness = 0.6;
    applyLod();
  }

  // ---- chunks: pooled by class, each owns its instance buffers and 3 LOD geometries that share them
  const pools = LEVELS.map(() => []), live = new Map(), liveArr = [];
  const sphereR = Math.SQRT1_2 * C;
  function makeChunk(ci) {
    const cap = Math.ceil(CAP * LEVELS[ci]) + 16, fcap = Math.ceil(FCAP * LEVELS[ci]) + 8;
    const mk = (n, F) => ({ blade: new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), shape: new THREE.InstancedBufferAttribute(new Uint8Array(n * 4), 4, true), info: new THREE.InstancedBufferAttribute(new Uint8Array(n * 4), 4, true) });
    const A = mk(cap), F = mk(fcap), sphere = new THREE.Sphere();
    const geo = (b, a) => { const g = new THREE.InstancedBufferGeometry(); g.setIndex(b.index); for (const k in b.attributes) g.setAttribute(k, b.attributes[k]); g.setAttribute('aLgrBlade', a.blade); g.setAttribute('aLgrShape', a.shape); g.setAttribute('aLgrInfo', a.info); g.boundingSphere = sphere; g.instanceCount = 0; return g; };
    const geos = bases.map((b) => geo(b, A)), fgeo = geo(flowerBase, F);
    const mesh = new THREE.Mesh(geos[0], bladeMat.m), fmesh = new THREE.Mesh(fgeo, flowerMat.m);
    for (const [m, d] of [[mesh, bladeMat.d], [fmesh, flowerMat.d]]) { m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = false; m.customDepthMaterial = d; m.visible = false; group.add(m); }
    return { ci, level: LEVELS[ci], cap, fcap, A, F, geos, fgeo, mesh, fmesh, sphere, prefix: new Uint32Array(NB + 1), fprefix: new Uint32Array(NB + 1), n: 0, fn: 0, key: -1, used: 0, minY: 0, maxY: 0 };
  }
  function release(c) { c.mesh.visible = c.fmesh.visible = false; c.key = -1; pools[c.ci].push(c); }
  function disposeChunks() {
    for (const c of liveArr) release(c); liveArr.length = 0; live.clear();
    for (const p of pools) { for (const c of p) { for (const g of c.geos) g.dispose(); c.fgeo.dispose(); group.remove(c.mesh, c.fmesh); } p.length = 0; }
  }

  // ---- build: height grid, mask, lattice, rank buckets
  let GH = new Float32Array(1), GB = new Float32Array(1), GC = new Float32Array(1), GN = []; let gx0 = 0, gz0 = 0, GW = 0;
  let SB = new Float32Array(4), SS = new Uint8Array(4), SI = new Uint8Array(4), SK = new Uint8Array(1);
  const near = []; const M = { h: 0, slope: 0, edge: 1, biome: null };
  function grid(x0, z0) {
    GW = Math.round(C / hs) + 3; const n = GW * GW; gx0 = Math.round((x0 - hs) / hs) * hs; gz0 = Math.round((z0 - hs) / hs) * hs;
    if (GH.length < n) { GH = new Float32Array(n); GB = new Float32Array(n); GC = new Float32Array(n * 3); GN = new Array(n); }
    let mn = Infinity, mx = -Infinity; const col = new THREE.Color();
    for (let j = 0; j < GW; j++) for (let i = 0; i < GW; i++) {
      const x = gx0 + i * hs, z = gz0 + j * hs, k = j * GW + i, h = heightAt(x, z); GH[k] = h; if (h < mn) mn = h; if (h > mx) mx = h;
      if (biomeAt) { const b = biomeAt(x, z); GN[k] = b; GB[k] = P.biomes[b] ?? (b == null ? 1 : 0); } else { GB[k] = 1; GN[k] = null; }
      if (field && P.useField) { const f = field(x, z); if (f != null && f === f) GB[k] *= Math.min(1, Math.max(0, f) * 1.6); }
      if (colorAt) { const c = colorAt(x, z); if (typeof c === 'number') col.setHex(c); else if (Array.isArray(c)) col.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); else if (c) col.copy(c); else col.setRGB(1, 1, 1);
        const s = col.getHex(); GC[k * 3] = (s >> 16) & 255; GC[k * 3 + 1] = (s >> 8) & 255; GC[k * 3 + 2] = s & 255; }
    }
    return [mn, mx];
  }
  function sampleH(x, z) {   // height and slope at (x, z) from the grid, the way the ground mesh triangulates it
    const fx = (x - gx0) / hs, fz = (z - gz0) / hs; const i = Math.max(0, Math.min(GW - 2, Math.floor(fx))), j = Math.max(0, Math.min(GW - 2, Math.floor(fz)));
    const u = fx - i, v = fz - j, k = j * GW + i; const a = GH[k], c = GH[k + 1], b = GH[k + GW], d = GH[k + GW + 1]; let h, gx, gz;
    if (!checker) { h = a + (c - a) * u + (b - a) * v + (a - b - c + d) * u * v; gx = (c - a) + (a - b - c + d) * v; gz = (b - a) + (a - b - c + d) * u; }
    else if ((Math.round(gx0 / hs) + i + Math.round(gz0 / hs) + j) & 1) { if (u + v <= 1) { h = a + (c - a) * u + (b - a) * v; gx = c - a; gz = b - a; } else { h = d + (b - d) * (1 - u) + (c - d) * (1 - v); gx = d - b; gz = d - c; } }
    else if (v >= u) { h = a + (d - b) * u + (b - a) * v; gx = d - b; gz = b - a; } else { h = a + (c - a) * u + (d - c) * v; gx = c - a; gz = d - c; }
    M.slope = Math.hypot(gx, gz) / hs; M.ci = k; M.u = u; M.v = v;
    return h;
  }
  // density 0..1 of grass at (x, z) (sets M.h, M.slope, M.edge, M.biome); `exact` asks heightAt itself (CPU queries)
  function mask(x, z, exact) {
    let h; if (exact) { h = heightAt(x, z); const e = 0.4; M.slope = Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e); } else h = sampleH(x, z);
    M.h = h; M.edge = 1;
    if (area && (x < area.minX || x > area.maxX || z < area.minZ || z > area.maxZ)) return 0;
    const hr = h - seaLevel, b0 = P.band[0], b1 = P.band[1];
    if (hr < b0 || hr > b1) return 0;
    let d = smooth(b0, b0 + 0.35, hr) * (b1 === Infinity ? 1 : 1 - smooth(b1 - 0.6, b1, hr));
    const ms = o.maxSlope; if (M.slope > ms) return 0; d *= 1 - smooth(ms * 0.55, ms, M.slope);
    if (exact) { const b = biomeAt ? biomeAt(x, z) : null; M.biome = b; if (biomeAt) d *= P.biomes[b] ?? (b == null ? 1 : 0); if (field && P.useField) { const f = field(x, z); if (f != null && f === f) d *= Math.min(1, Math.max(0, f) * 1.6); } }
    else { const k = M.ci, u = M.u, v = M.v; d *= GB[k] * (1 - u) * (1 - v) + GB[k + 1] * u * (1 - v) + GB[k + GW] * (1 - u) * v + GB[k + GW + 1] * u * v; M.biome = GN[u + v < 1 ? k : k + GW + 1]; }
    if (d <= 0) return 0;
    const list = exact ? shapes : near, mg = o.margin;
    for (let s = 0; s < list.length; s++) { const sd = shapeDist(list[s], x, z); if (sd <= 0) return 0; if (sd < mg) M.edge = Math.min(M.edge, smooth(0, mg, sd)); }
    d *= M.edge;
    if (o.where) { const w = o.where(x, z, h, M.slope, M.biome); if (!w) return 0; if (typeof w === 'number') d *= Math.min(1, w); }
    return d;
  }
  function build(c, ix, iz) {
    const x0 = ix * C, z0 = iz * C, level = c.level;
    c.n = c.fn = 0; c.prefix.fill(0); c.fprefix.fill(0);
    const [mn, mx] = grid(x0, z0); c.minY = mn; c.maxY = mx + HMAX;
    c.sphere.center.set(x0 + C / 2, (mn + mx) / 2 + HMAX * 0.5, z0 + C / 2); c.sphere.radius = Math.hypot(sphereR, (mx - mn) / 2 + HMAX);
    if (mx - seaLevel < P.band[0] || mn - seaLevel > P.band[1]) return;
    if (area && (x0 + C < area.minX || x0 > area.maxX || z0 + C < area.minZ || z0 > area.maxZ)) return;
    near.length = 0; const mg = o.margin; for (const s of shapes) if (s.maxX + mg > x0 && s.minX - mg < x0 + C && s.maxZ + mg > z0 && s.minZ - mg < z0 + C) near.push(s);
    if (SB.length < CAP * 4) { SB = new Float32Array(CAP * 4); SS = new Uint8Array(CAP * 4); SI = new Uint8Array(CAP * 4); SK = new Uint8Array(CAP); }
    const S0 = seed * 16, ra = P.rows > 0 ? P.rowAngle : 0, ca = Math.cos(ra), sa = Math.sin(ra);
    const a = P.rows > 0 ? 1 / (P.density * P.rows) : 1 / Math.sqrt(P.density), b = P.rows > 0 ? P.rows : a, ja = P.rows > 0 ? 0.7 : 1, jb = P.rows > 0 ? 0.18 : 1;
    const hMin = P.height[0], hMax = P.height[1], heads = P.heads, ht = HEADS[P.head] || 1, cs = P.clumpSize;
    let n = 0;
    // the lattice (rotated into crop rows when rows > 0); a point belongs to the chunk its un-jittered spot is in, so chunks never overlap
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const [px, pz] of [[x0, z0], [x0 + C, z0], [x0, z0 + C], [x0 + C, z0 + C]]) { const u = px * ca + pz * sa, v = -px * sa + pz * ca; umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); }
    lattice: for (let j = Math.floor(vmin / b); j <= Math.ceil(vmax / b); j++) for (let i = Math.floor(umin / a); i <= Math.ceil(umax / a); i++) {
      const u0 = i * a, v0 = j * b, bx = u0 * ca - v0 * sa, bz = u0 * sa + v0 * ca;
      if (bx < x0 || bx >= x0 + C || bz < z0 || bz >= z0 + C) continue;
      const rank = hash(i, j, S0); if (rank >= level) continue;
      const du = (hash(i, j, S0 + 1) - 0.5) * a * ja, dv = (hash(i, j, S0 + 2) - 0.5) * b * jb;
      const x = bx + du * ca - dv * sa, z = bz + du * sa + dv * ca;
      let d = mask(x, z, false); if (d <= 0) continue;
      const pd = vnoise(x * P.patch * 1.7, z * P.patch * 1.7, seed + 11);
      d *= 1 - P.sparse * smooth(0.55, 0.2, pd);
      let face = hash(i, j, S0 + 3), lean = hash(i, j, S0 + 4);
      if (P.clump > 0) {   // tussocks: blades crowd round tuft centres and splay outward
        const cx = Math.floor(x / cs), cz = Math.floor(z / cs); let best = 1e9, ox = 0, oz = 0;
        for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) { const tx = (cx + q + 0.15 + 0.7 * hash(cx + q, cz + r, S0 + 8)) * cs, tz = (cz + r + 0.15 + 0.7 * hash(cx + q, cz + r, S0 + 9)) * cs; const dd = (x - tx) ** 2 + (z - tz) ** 2; if (dd < best) { best = dd; ox = x - tx; oz = z - tz; } }
        const dr = Math.sqrt(best) / (cs * 0.42), tuft = Math.exp(-dr * dr * 1.3);
        d *= 1 - P.clump + P.clump * Math.min(1, tuft * 1.8);
        face = face * (1 - P.clump) + P.clump * ((Math.atan2(oz, ox) / 6.2831853 + 1.25) % 1); lean = Math.min(1, lean * 0.4 + dr * 0.8 * P.clump + 0.2);
      }
      if (hash(i, j, S0 + 5) >= d) continue;
      const tn = vnoise(x * P.patch * 1.3 + 40, z * P.patch * 1.3, seed + 12);
      let hgt = (hMin + (hMax - hMin) * Math.pow(hash(i, j, S0 + 6), 0.85)) * (1 + P.tall * (tn * 2 - 1)) * (0.5 + 0.5 * M.edge) * (0.75 + 0.25 * Math.min(1, d * 2));
      const type = hash(i, j, S0 + 7) < heads ? ht : 0;
      if (type) hgt *= P.headHeight; else if (heads > 0) hgt *= P.leafHeight;
      const k4 = n * 4; SB[k4] = x; SB[k4 + 1] = M.h; SB[k4 + 2] = z; SB[k4 + 3] = rank;
      SS[k4] = face * 255; SS[k4 + 1] = lean * 255; SS[k4 + 2] = Math.min(255, (hgt / HMAX) * 255); SS[k4 + 3] = type;
      if (colorAt) { const g = M.ci * 3; SI[k4] = GC[g]; SI[k4 + 1] = GC[g + 1]; SI[k4 + 2] = GC[g + 2]; } else SI[k4] = SI[k4 + 1] = SI[k4 + 2] = 255;
      SI[k4 + 3] = hash(i, j, S0 + 10) * 255;
      SK[n] = Math.min(NB - 1, Math.floor((rank / level) * NB)); n++;
      if (n >= c.cap) break lattice;
    }
    c.n = scatter(n, c.A, c.prefix);
    // wildflowers: drifts of one species, on the same mask
    if (P.flowers > 0 && flowerTypes.length) {
      const af = 1 / Math.sqrt(P.flowers * 3), S1 = S0 + 100, nt = flowerTypes.length; let m = 0;
      flowers: for (let j = Math.floor(z0 / af); j * af < z0 + C; j++) for (let i = Math.floor(x0 / af); i * af < x0 + C; i++) {
        const bx = i * af, bz = j * af; if (bx < x0 || bz < z0) continue;
        const rank = hash(i, j, S1); if (rank >= level) continue;
        const x = bx + (hash(i, j, S1 + 1) - 0.5) * af, z = bz + (hash(i, j, S1 + 2) - 0.5) * af;
        const drift = smooth(0.48, 0.78, vnoise(x * 0.09 + 13, z * 0.09, seed + 21) * 0.75 + vnoise(x * 0.5, z * 0.5, seed + 22) * 0.25);
        if (hash(i, j, S1 + 3) >= drift) continue;
        const d = mask(x, z, false); if (d <= 0 || hash(i, j, S1 + 4) >= d) continue;
        const sp = Math.min(nt - 1, Math.floor((vnoise(x * 0.035, z * 0.035 + 70, seed + 23) * 0.8 + hash(i, j, S1 + 5) * 0.35) * nt));
        const fh = (P.flowerHeight[0] + (P.flowerHeight[1] - P.flowerHeight[0]) * hash(i, j, S1 + 6)) * (0.6 + 0.4 * M.edge);
        const k4 = m * 4; SB[k4] = x; SB[k4 + 1] = M.h; SB[k4 + 2] = z; SB[k4 + 3] = rank;
        SS[k4] = hash(i, j, S1 + 7) * 255; SS[k4 + 1] = hash(i, j, S1 + 8) * 255; SS[k4 + 2] = Math.min(255, (fh / P.flowerHeight[1]) * 255); SS[k4 + 3] = sp;
        SI[k4] = SI[k4 + 1] = SI[k4 + 2] = 255; SI[k4 + 3] = hash(i, j, S1 + 9) * 255;
        SK[m] = Math.min(NB - 1, Math.floor((rank / level) * NB)); m++;
        if (m >= c.fcap) break flowers;
      }
      c.fn = scatter(m, c.F, c.fprefix);
    }
  }
  function scatter(n, A, prefix) {   // counting sort by rank bucket into the chunk's instance buffers
    prefix.fill(0); for (let k = 0; k < n; k++) prefix[SK[k] + 1]++;
    for (let k = 1; k <= NB; k++) prefix[k] += prefix[k - 1];
    const B = A.blade.array, Sh = A.shape.array, I = A.info.array, at = SCRATCH_AT.length >= NB ? SCRATCH_AT : (SCRATCH_AT = new Uint32Array(NB));
    for (let k = 0; k < NB; k++) at[k] = prefix[k];
    for (let k = 0; k < n; k++) { const p = at[SK[k]]++ * 4, s = k * 4; B[p] = SB[s]; B[p + 1] = SB[s + 1]; B[p + 2] = SB[s + 2]; B[p + 3] = SB[s + 3];
      Sh[p] = SS[s]; Sh[p + 1] = SS[s + 1]; Sh[p + 2] = SS[s + 2]; Sh[p + 3] = SS[s + 3]; I[p] = SI[s]; I[p + 1] = SI[s + 1]; I[p + 2] = SI[s + 2]; I[p + 3] = SI[s + 3]; }
    A.blade.needsUpdate = A.shape.needsUpdate = A.info.needsUpdate = true;
    return n;
  }
  let SCRATCH_AT = new Uint32Array(NB);

  // ---- per frame: which chunks, at which class, LOD and instance count
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4();
  let qX = new Int32Array(1024), qZ = new Int32Array(1024), qC = new Int8Array(1024), qP = new Float64Array(1024), qN = 0;
  let frame = 0, drawnBlades = 0, drawnFlowers = 0, draws = 0;
  const keepAt = (d, R) => Math.min(1, (R * R) / Math.max(d * d, 1)) * lod.dens;
  function manage(camera, budget) {
    frame++;
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const dy = Math.max(0, cy - heightAt(cx, cz) - 1.0);
    const R = Math.min(lod.range * 3, lod.range + dy * 1.6); U.uLgrLod.value.y = R;   // a higher camera sees farther: the field reaches out with it
    frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    qN = 0; drawnBlades = drawnFlowers = draws = 0;
    const i0 = Math.floor((cx - R) / C), i1 = Math.floor((cx + R) / C), j0 = Math.floor((cz - R) / C), j1 = Math.floor((cz + R) / C);
    const need = (i1 - i0 + 1) * (j1 - j0 + 1); if (need > qX.length) { qX = new Int32Array(need); qZ = new Int32Array(need); qC = new Int8Array(need); qP = new Float64Array(need); }
    for (let ix = i0; ix <= i1; ix++) for (let iz = j0; iz <= j1; iz++) {
      const x0 = ix * C, z0 = iz * C; const ddx = Math.max(x0 - cx, 0, cx - x0 - C), ddz = Math.max(z0 - cz, 0, cz - z0 - C), dh = Math.hypot(ddx, ddz);
      if (dh > R) continue;
      if (area && (x0 + C < area.minX || x0 > area.maxX || z0 + C < area.minZ || z0 > area.maxZ)) continue;
      const d3 = Math.hypot(dh, dy), k = keepAt(d3, lod.R0); if (k <= 0.002) continue;
      let ci = 0; while (ci < LEVELS.length - 1 && LEVELS[ci] < k) ci++;
      const key = (ix + 32768) * 65536 + (iz + 32768); const c = live.get(key);
      if (!c || c.level < k) { qX[qN] = ix; qZ[qN] = iz; qC[qN] = ci; tmpS.center.set(x0 + C / 2, cy - dy, z0 + C / 2); tmpS.radius = sphereR + 3; qP[qN] = d3 + (frustum.intersectsSphere(c ? c.sphere : tmpS) ? 0 : 80) + (c ? 25 : 0); qN++; }
      if (!c) continue;
      c.used = frame;
      const bk = Math.min(NB, Math.ceil((k / c.level) * NB)); const cnt = c.prefix[bk];
      const g = c.geos[d3 < 15 ? 0 : d3 < 35 ? 1 : 2]; if (c.mesh.geometry !== g) c.mesh.geometry = g; g.instanceCount = cnt;
      c.mesh.visible = cnt > 0; c.mesh.castShadow = !!o.castShadow && d3 < 25;
      const fk = d3 < lod.fRange ? keepAt(d3, lod.fR0) : 0, fcnt = fk > 0 ? c.fprefix[Math.min(NB, Math.ceil((fk / c.level) * NB))] : 0;
      c.fgeo.instanceCount = fcnt; c.fmesh.visible = fcnt > 0; c.fmesh.castShadow = c.mesh.castShadow;
      if ((cnt || fcnt) && frustum.intersectsSphere(c.sphere)) { drawnBlades += cnt; drawnFlowers += fcnt; draws += (cnt ? 1 : 0) + (fcnt ? 1 : 0); }
    }
    for (let k = liveArr.length - 1; k >= 0; k--) { const c = liveArr[k]; if (c.used === frame) continue; c.mesh.visible = c.fmesh.visible = false;
      if (frame - c.used > 120) { live.delete(c.key); liveArr[k] = liveArr[liveArr.length - 1]; liveArr.pop(); release(c); } }
    // build the most wanted chunks first, within the CPU budget
    const t0 = performance.now(); let built = 0;
    while (qN > 0 && (built < 2 || performance.now() - t0 < budget)) {
      let bi = 0; for (let k = 1; k < qN; k++) if (qP[k] < qP[bi]) bi = k;
      const ix = qX[bi], iz = qZ[bi], ci = qC[bi]; qN--; qX[bi] = qX[qN]; qZ[bi] = qZ[qN]; qC[bi] = qC[qN]; qP[bi] = qP[qN];
      const key = (ix + 32768) * 65536 + (iz + 32768), old = live.get(key);
      const c = pools[ci].pop() || makeChunk(ci); build(c, ix, iz); c.key = key; c.used = frame - 1;
      if (old) { const k = liveArr.indexOf(old); liveArr[k] = c; release(old); } else liveArr.push(c);
      live.set(key, c); built++;
    }
    pending = qN;
  }
  const tmpS = new THREE.Sphere(); let pending = 0;

  // ---- GPU sims: wind spring and trample trail, each a ping-pong float target that scrolls with the camera (toroidal: nothing is copied)
  const canSim = !!(renderer && renderer.capabilities && (renderer.capabilities.isWebGL2 !== false) && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')));
  const simCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), simGeo = new THREE.BufferGeometry();
  simGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  function makeSim(res, size, frag, extra) {
    const opt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
    const rt = [new THREE.WebGLRenderTarget(res, res, opt), new THREE.WebGLRenderTarget(res, res, opt)];
    for (const r of rt) { r.texture.wrapS = r.texture.wrapT = THREE.RepeatWrapping; }
    const u = { uPrev: { value: null }, uWin: { value: new THREE.Vector4(0, 0, size, 0) }, uPrevO: { value: new THREE.Vector2() }, uRes: { value: res }, uDt: { value: 0 }, uReset: { value: 1 }, ...extra };
    const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SIM_VERT, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false });
    const sc = new THREE.Scene(); const mesh = new THREE.Mesh(simGeo, mat); mesh.frustumCulled = false; sc.add(mesh);
    return { rt, u, mat, sc, res, size, texel: size / res, cur: 0, ox: 0, oz: 0, first: true };
  }
  const windU = { uLgrTime: U.uLgrTime, uLgrWindDir: U.uLgrWindDir, uLgrWind: U.uLgrWind, uLgrGust: U.uLgrGust, uLgrOff: U.uLgrOff };
  const bendSim = canSim ? makeSim(128, 80, BEND_FRAG, { ...windU, uSpring: { value: new THREE.Vector2(30, 4.5) } }) : null;
  const trailSim = canSim ? makeSim(trail.resolution, trail.size, TRAIL_FRAG, { uTr: { value: [...Array(16)].map(() => new THREE.Vector4()) }, uTv: { value: [...Array(16)].map(() => new THREE.Vector4()) }, uTn: { value: 0 }, uRegrow: { value: 1 / trail.recovery }, uPress: { value: trail.press } }) : null;
  function step(sim, dt, camera, win) {
    const t = sim.texel, ox = Math.floor(camera.position.x / t) * t - sim.size / 2, oz = Math.floor(camera.position.z / t) * t - sim.size / 2;
    sim.u.uPrevO.value.set(sim.first ? ox : sim.ox, sim.first ? oz : sim.oz); sim.u.uWin.value.set(ox, oz, sim.size, 0); sim.u.uDt.value = dt; sim.u.uReset.value = sim.first ? 1 : 0;
    sim.u.uPrev.value = sim.rt[sim.cur].texture; sim.cur ^= 1;
    renderer.setRenderTarget(sim.rt[sim.cur]); renderer.render(sim.sc, simCam);
    sim.ox = ox; sim.oz = oz; sim.first = false; win.value.set(ox, oz, sim.size, 1);
  }
  // tramplers
  const tramplers = []; const stamps = []; const tv = new THREE.Vector3();
  function readPos(tg, out) {
    const t = typeof tg === 'function' ? tg() : tg; if (!t) return null;
    if (t.isObject3D) { t.updateWorldMatrix?.(true, false); const e = t.matrixWorld.elements; return out.set(e[12], e[13], e[14]); }
    const p = t.position || t; return out.set(p.x ?? 0, p.y ?? NaN, p.z ?? 0);
  }
  const auto = new WeakMap();
  function addTr(tr, m, T, V, dt, camera) {
    const p = readPos(tr.target, tv); if (!p) return m;
    const vx = tr.has ? (p.x - tr.px) / Math.max(dt, 1e-3) : 0, vz = tr.has ? (p.z - tr.pz) / Math.max(dt, 1e-3) : 0; tr.px = p.x; tr.pz = p.z; tr.has = true;
    if (Math.abs(p.x - camera.position.x) > trail.size / 2 || Math.abs(p.z - camera.position.z) > trail.size / 2) return m;
    if (Number.isFinite(p.y) && p.y - heightAt(p.x, p.z) > tr.height) return m;
    const sp = Math.hypot(vx, vz), f = Math.min(1, sp / 2) / Math.max(sp, 1e-3);
    T[m].set(p.x, p.z, tr.radius, tr.strength); V[m].set(vx * f, vz * f, 0, 0); return m + 1;
  }
  function runSims(dt, camera) {
    if (!canSim) return;
    const prevRT = renderer.getRenderTarget(), xr = renderer.xr?.enabled; if (renderer.xr) renderer.xr.enabled = false;
    const sdt = Math.min(dt, 1 / 20), n = sdt > 1 / 40 ? 2 : 1;
    for (let k = 0; k < n; k++) step(bendSim, sdt / n, camera, U.uLgrBendWin);
    U.uLgrBendTex.value = bendSim.rt[bendSim.cur].texture;
    // tramplers into the uniform arrays (the nearest 16 to the camera that stand on the ground)
    const tu = trailSim.u, T = tu.uTr.value, V = tu.uTv.value; let m = 0;
    for (const tr of tramplers) { if (m >= 16) break; m = addTr(tr, m, T, V, dt, camera); }
    if (o.autoTrample) for (const list of [scene?.userData?.lensCharacters, scene?.userData?.lensVehicles]) if (list) for (const a of list) {   // lens characters and vehicles part the grass by themselves
      if (m >= 16) break; if (tramplers.some((t) => t.target === a || t.target === a.object)) continue;
      let tr = auto.get(a); if (!tr) { tr = { target: a.position ? { position: a.position } : a, radius: list === scene.userData.lensVehicles ? 1.3 : 0.45, strength: 1, height: list === scene.userData.lensVehicles ? 2.5 : 1.5, px: 0, pz: 0, has: false }; auto.set(a, tr); }
      if (a.state === 'drive' || a.state === 'swim') continue; m = addTr(tr, m, T, V, dt, camera);
    }
    for (const s of stamps) { if (m >= 16) break; T[m].set(s[0], s[1], s[2], s[3]); V[m].set(0, 0, 1, 0); m++; }   // a stamp presses at once (z = 1)
    stamps.length = 0;
    tu.uTn.value = m;
    step(trailSim, Math.min(dt, 0.1), camera, U.uLgrTrailWin);
    U.uLgrTrailTex.value = trailSim.rt[trailSim.cur].texture;
    renderer.setRenderTarget(prevRT); if (renderer.xr) renderer.xr.enabled = xr;
  }
  function windStep(dt) {
    if (o.windDirector) {
      wd.t += dt; const k = Math.min(1, wd.t / wd.dur), e = k * k * (3 - 2 * k);
      wd.mul = wd.s0 + (wd.s1 - wd.s0) * e; wd.ang = wd.a0 + (wd.a1 - wd.a0) * e;
      if (k >= 1) {   // 0 calm -> 1 ramp (a new direction) -> 2 hold -> 3 decay
        wd.phase = (wd.phase + 1) % 4; wd.t = 0; wd.s0 = wd.s1; wd.a0 = wd.a1;
        if (wd.phase === 0) { wd.dur = 3 + rng() * 6; wd.s1 = 0.6 + rng() * 0.25; }
        else if (wd.phase === 1) { wd.dur = 1.5 + rng() * 2.5; wd.s1 = 1.05 + rng() * 0.55; wd.a1 = (rng() - 0.5) * 0.7; }
        else if (wd.phase === 2) { wd.dur = 2 + rng() * 4; wd.s1 = wd.s0 * (0.9 + rng() * 0.2); }
        else { wd.dur = 2 + rng() * 3; wd.s1 = 0.7 + rng() * 0.2; wd.a1 = wd.a0 * 0.4; }
      }
    } else { wd.mul = 1; wd.ang = 0; }
    const c = Math.cos(wd.ang), s = Math.sin(wd.ang); now.x = base.x * c - base.y * s; now.z = base.x * s + base.y * c; now.strength = wind.strength * wd.mul;
    U.uLgrWindDir.value.set(now.x, now.z); U.uLgrWind.value = now.strength;
    const sp = gust.speed * (0.45 + 0.55 * Math.min(2, now.strength)) * dt;
    U.uLgrOff.value.x += now.x * sp; U.uLgrOff.value.y += now.z * sp; U.uLgrOff.value.z += now.x * sp * 3.6; U.uLgrOff.value.w += now.z * sp * 3.6;
    U.uLgrGust.value.set(gust.scale, gust.speed, gust.cover, gust.strength);
  }

  // ---- quality
  const knob = registerKnob({ name: 'grass', order: 18, levels: [1, 0.75, 0.55, 0.4], apply: (v) => { qScale = v; applyLod(); } });
  const offQ = quality?.on ? quality.on((tier) => { tierScale = TIER_SCALE[tier] ?? 1; applyLod(); }) : null;

  setParams(o.kind, o);
  windStep(0);
  const at = { density: 0, height: 0 };
  let firstFrame = true, warnedCam = false;
  if (renderer && !canSim) warn('this GPU cannot render to float textures: the wind is analytic and nothing tramples.');
  const api = {
    group, get kind() { return kindName; }, get params() { return P; }, wind: now,
    /** Every frame: wind, the GPU sims (spring + trail), and the chunks around the camera. */
    update(dt = 0, camera = o.camera) {
      dt = Math.min(Math.max(dt, 0), 0.1); U.uLgrTime.value += dt; windStep(dt);
      if (!camera) { if (!warnedCam) { warnedCam = true; warn('update(dt, camera) needs the camera: grass.update(dt, camera) every frame (nothing is drawn without it).'); } return; }
      U.uLgrEye.value.copy(camera.position);
      runSims(dt, camera);
      manage(camera, firstFrame ? 1e9 : o.buildBudgetMs);
      firstFrame = false;
    },
    addTrampler(target, radius = 0.6, { strength = 1, height = 1.5 } = {}) {
      const tr = { target, radius, strength, height, px: 0, pz: 0, has: false }; tramplers.push(tr);
      return { remove: () => { const k = tramplers.indexOf(tr); if (k >= 0) tramplers.splice(k, 1); }, set radius(r) { tr.radius = r; }, set strength(s) { tr.strength = s; } };
    },
    removeTrampler(target) { for (let k = tramplers.length - 1; k >= 0; k--) if (tramplers[k].target === target) tramplers.splice(k, 1); },
    press(x, z, radius = 0.6, strength = 1) { if (stamps.length < 16) stamps.push([x, z, radius, Math.min(1, strength)]); },
    exclude(shape) { const list = flat(shape).map(normShape).filter(Boolean); if (!list.length) console.warn('grass.js exclude(): not a shape. Pass a Box3, an Object3D, a building ({ bounds }), { minX, maxX, minZ, maxZ }, { x, z, radius }, { x, z, width, depth, rotation }, { polygon: [[x, z], ...] } or { path: [[x, z], ...], width }.');
      for (const s of list) { shapes.push(s); rebuildBox(s); }
      return () => { for (const s of list) { const k = shapes.indexOf(s); if (k >= 0) { shapes.splice(k, 1); rebuildBox(s); } } }; },
    setWind(x, z, strength = wind.strength) { base.set(x, z).normalize(); wind.x = x; wind.z = z; wind.strength = strength; windStep(0); },
    setKind(kind, overrides = {}) { disposeChunks(); setParams(kind, { ...o, ...overrides }); firstFrame = true; },
    setSnow(v) { P.snow = Math.max(0, Math.min(1, v)); U.uLgrTone.value.w = P.snow; },
    at(x, z) { const d = mask(x, z, true); at.density = d * (1 - P.sparse * smooth(0.55, 0.2, vnoise(x * P.patch * 1.7, z * P.patch * 1.7, seed + 11)));
      at.height = at.density > 0 ? (P.height[0] + P.height[1]) * 0.5 * (1 + P.tall * (vnoise(x * P.patch * 1.3 + 40, z * P.patch * 1.3, seed + 12) * 2 - 1)) * (0.5 + 0.5 * M.edge) : 0; return at; },
    refresh() { for (const c of liveArr) release(c); liveArr.length = 0; live.clear(); firstFrame = true; },
    stats() { return { blades: drawnBlades, flowers: drawnFlowers, chunks: liveArr.length, draws, pending }; },
    dispose() {
      knob.off(); offQ?.(); disposeChunks(); scene?.remove(group);
      for (const g of [...bases, flowerBase, simGeo]) g.dispose(); for (const m of [bladeMat, flowerMat]) { m.m.dispose(); m.d.dispose(); }
      for (const s of [bendSim, trailSim]) if (s) { s.rt[0].dispose(); s.rt[1].dispose(); s.mat.dispose(); }
      if (scene?.userData?.lensGrass === api) delete scene.userData.lensGrass;
    },
  };
  function rebuildBox(s) {   // an exclusion changed: rebuild the chunks it touches
    for (let k = liveArr.length - 1; k >= 0; k--) { const c = liveArr[k], ix = Math.floor(c.sphere.center.x / C), iz = Math.floor(c.sphere.center.z / C), x0 = ix * C, z0 = iz * C, mg = o.margin;
      if (s.maxX + mg > x0 && s.minX - mg < x0 + C && s.maxZ + mg > z0 && s.minZ - mg < z0 + C) { live.delete(c.key); liveArr[k] = liveArr[liveArr.length - 1]; liveArr.pop(); release(c); } }
  }
  if (scene) scene.userData.lensGrass = api;
  if (o.camera) api.update(0, o.camera);
  return api;
}
