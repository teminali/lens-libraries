/**
 * lens-graphics/terrain.js: a high-definition open-world terrain, for three.js r160 and later (WebGL2).
 *
 * One call gives a seeded landscape (domain-warped fbm, ridged massifs, beaches, dunes, reefs and lagoons, sea cliffs, volcanoes, canyon terraces, desert dunes,
 * farm fields), then ERODES it: GPU hydraulic erosion (virtual-pipe water flux, velocity, sediment capacity, dissolve/deposit, semi-Lagrangian transport) plus
 * thermal erosion on 8 neighbours with hardness-scaled talus, run as float ping-pong passes (CPU fallback when float targets are missing), read back so heightAt
 * answers from the eroded ground. Post passes keep the largest landmass, seal inland basins, smooth the coast and derive fields (slope, curvature, water and
 * sediment masks, signed shore distance, grass density). Drawn as camera-centred quadtree LOD chunks (skirts, culled, built a few per frame) with a splat
 * material: grass, dry grass, forest floor, rock (triplanar, strata), scree, silt, sand (wet where the swash reaches, glinting facets), snow, farm fields;
 * Oren-Nayar diffuse + GGX + sky reflection, a baked eroded normal map far away, 512^2 anisotropic detail normals and micro-normals near the camera, horizon
 * shadows (a heightfield march toward the sun: far mountains shadow valleys), underwater caustics and deep tint, aerial perspective; plus a simple sea.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   import { createTerrain, createTerrainAsync } from 'lens-graphics/terrain.js';
 *   import { createOcean } from 'lens-graphics/ocean.js';
 *   const sky = createSky({ renderer, scene, time: 10 });
 *   const terrain = createTerrain({ renderer, scene, camera, sky, preset: 'island', seed: 7 });     // bakes the erosion now (~1-2 s), then builds the first view
 *   // or, with a boot screen:  const terrain = await createTerrainAsync({ ..., onProgress: (f, stage) => (bar.style.width = f * 100 + '%', label.textContent = stage) });
 *   const ocean = createOcean({ renderer, scene, sky, groundAt: terrain.heightAt, depthArea: { x: 0, z: 0, size: terrain.size * 1.2 } });
 *   terrain.useOcean(ocean);                                                                       // the ocean's swash wets the sand; the terrain's simple sea turns off
 *   // grass / foliage placement: createGrass({ renderer, scene, camera, terrain, where: (x, z) => terrain.fieldAt('grass', x, z) })
 *   camera.position.set(0, terrain.heightAt(0, 0) + 30, 0);
 *   const padY = terrain.flatten(120, -40, 24, 16, 0.3, 8);                                        // a level 24 x 16 m site for a building, returns its height
 *   terrain.update(dt, camera);                                                                    // every frame: LOD, sea, horizon shadows follow the sun
 *   if (terrain.biomeAt(x, z) === 'forest' && terrain.slopeAt(x, z) < 0.3) placeTree(x, terrain.heightAt(x, z), z);
 *   const grass = terrain.fieldAt('grass', x, z), shore = terrain.fieldAt('shoreDistance', x, z);  // 0..1 density, metres (+ inland, - at sea)
 *
 * Options (all optional): preset ('island' (tropical: lagoon, reef, beaches, dunes, volcano) | 'tropical' | 'temperate' | 'volcanic' | 'mountains' | 'alpine' |
 * 'hills' | 'canyon' | 'desert' (dunes, mesas) | 'tundra' (snow, ponds) | 'farmland' (rolling fields, river valley); 'island'), size (metres across the main
 * features, 4000; or [width, depth]), seed (number or string, 1), height ((x, z) => y: your own height function; erosion then defaults to 0),
 * maxHeight (metres, by preset: island 0.075*size, temperate 0.06, volcanic 0.1, mountains 0.16, alpine 0.14, hills 0.03, canyon 0.032, desert 0.035, tundra 0.03,
 * farmland 0.022), volcano (island/volcanic, true), cliffs (sea cliffs on part of the coast, true), reef (island: lagoon + reef ring, true), seaLevel (0; a land with no sea: put it under all the ground, else what lies below it is drawn as wet seabed),
 * snowLine (metres: alpine valley floor, upper 42% of mountains, tundra just above the sea, none for the others), treeLine (metres, below the snow line),
 * erosion (number: strength 0..2, 1; 0 = none, the old procedural look; or { strength 1, iterations 130, resolution 1024 (512 at the low quality tier),
 * rain 0.012, evaporation 0.02, capacity 0.6, dissolve 0.3, deposit 0.5, thermal 0.15, maxSpeed 6, dt 0.03 }), keepLargestLand (island presets, true),
 * regions ([{ preset, at: [x, z], radius (m, size/4), blend (m; default from the height gap to bridge, a slope of 1 in 5 or gentler, 0.6-1.6 radius), seed?, colors?, ...that preset's own options }], up to 4): one world of several
 *   landscapes (an alpine range, a desert, farmland, inside a temperate island or around a hills plain), blended over wandering borders: heights, moisture, biomes
 *   (foliage, randomPoint, rivers and caves follow them), the ground's colours, snow line and sand; heightfield.regions and heightfield.regionWeights(x, z) tell
 *   which is where. The ground has no edge: the camera's tiles go on past `size` (islands turn to sea there, other presets keep going), so a world grows with
 *   `size` (8000-16000 m for a long journey; erosion.resolution 1024 keeps the detail) and with regions.
 * onProgress ((fraction, stage) => {}: 'shaping' | 'eroding' | 'fields' | 'building'), water (true: a sea plane at seaLevel with shallows, shore foam and waves;
 * false when you add your own), ocean (a createOcean result: same as calling terrain.useOcean(ocean); water then defaults to false), waterColor (by preset), sky (createSky result: sun direction and colour for horizon shadows / aerial
 * perspective; else the scene's first DirectionalLight), horizonShadows (true), canopy (true: beyond canopyNear (340 m, where foliage stops drawing) wooded ground
 * is painted as a canopy of crowns, so far views still read as forest; false for bare ground), aerial (haze strength, 1; only without sky.js, whose own aerial perspective covers it), camera (build the first view around it),
 * viewDistance (metres, max(6000, 1.5*size)), lodDistance (1.6), chunkResolution (32), minChunkSize (metres, 32), shadows (true), colors ({ sand, grass,
 * dryGrass, forest, rock, rock2, snow, scree, silt } hex, by preset), buildBudgetMs (4), buildPerFrame (4).
 * Quality: registers the knob 'terrain' (order 25: LOD distance 1 -> 0.5, shadow-casting chunks near the camera only at the cheaper steps); the bake resolution
 * follows currentQuality().tier. Sets scene.userData.lensTerrain = itself (vehicles' dust, characters' footsteps read its biomes).
 * Returned: { mesh (Group), water (Mesh or null), material, heightfield (eroded: same interface as createHeightfield), size, width, depth, seaLevel, snowLine,
 * preset, ready (Promise, resolved), eroded (true when the simulation ran; 'cpu' on the fallback), bakeMs, heightAt(x, z), normalAt(x, z, out?), slopeAt(x, z)
 * (0 flat, 0.5 = 45 degrees, 1 vertical), moistureAt(x, z), biomeAt(x, z) ('water' | 'beach' | 'desert' | 'grass' | 'forest' | 'rock' | 'snow'),
 * fields ({ resolution, x0, z0, extent, height, slope (rise/run), curvature (+ convex ridge, - valley), water (0..1 runoff), sediment (0..1 deposits),
 * shoreDistance (metres, + inland), grass (0..1 density) : Float32Arrays, row-major from (x0, z0)}), fieldAt(name, x, z), textures ({ height (R half float),
 * normal (RG world normal xz, B curvature, A slope), fields (R water, G sediment, B shore distance (0.5 + m/512), A grass), horizon (R sun visibility) }),
 * textureRect (Vector4 x0, z0, extent, extent: uv = (xz - rect.xy) / rect.zw), flatten(x, z, width, depth, angle = 0, blend = 6, height?, cut = false: only lower the ground, never fill) -> pad height,
 * useOcean(ocean) (wet sand from a lens ocean's swash; hides the built-in sea), setWetness(texture | null, rect: Vector4) (R = wet sand from any other sea's swash),
 * forceView(camera) (build every chunk the camera needs now, after a teleport), randomPoint({ biome?, minHeight?, maxHeight?, maxSlope?,
 * near?: [x, z], radius?, random? }) (Vector3 or null, seeded), update(dt, camera), dispose() }.
 * createTerrainAsync(opts) -> Promise of the same object, baking in slices (the page keeps painting, onProgress reports).
 *
 * createHeightfield(opts) takes the same height options (preset, size, seed, height, maxHeight, volcano, cliffs, reef, erosion (strength of the procedural
 * gullies only), seaLevel, snowLine) and returns the pure CPU part, no erosion simulation, no rendering: { heightAt, normalAt, slopeAt, moistureAt, biomeAt,
 * sample(x, z, out) -> { height, moisture, flow }, size, width, depth, seaLevel, snowLine, treeLine, minHeight, maxHeight, preset }.
 *
 * API: createTerrain({ renderer, scene, camera, preset: 'island' | 'alpine' | 'mountains' | 'hills' | 'canyon' | 'desert' | 'tundra' | 'farmland' ..., size: 4000, seed,
 *   height: (x, z) => y (your own ground), maxHeight, water, seaLevel, snowLine }) -> terrain
 *   terrain: { mesh, water, heightAt(x, z), normalAt(x, z), slopeAt(x, z), moistureAt(x, z), biomeAt(x, z) -> 'water' | 'beach' | 'grass' | 'forest' | 'rock' | 'snow' ...,
 *   flatten(x, z, width, depth, angle, blend) -> pad height, randomPoint({ biome, minHeight, maxSlope }), forceView(camera), update(dt, camera), ready, size, seaLevel, snowLine, dispose() }
 *   createTerrainAsync(opts) -> Promise<terrain> (bakes in slices: the page keeps painting); createHeightfield(opts) -> { heightAt, normalAt, slopeAt, moistureAt, biomeAt, sample } (CPU only)
 */
import * as THREE from 'three';
import { registerKnob, currentQuality } from './settings.js';

// ---------------------------------------------------------------- seeded noise (CPU, no allocations)
function hashU(ix, iz, s) {
  let h = (Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ s) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const hash = (ix, iz, s) => hashU(ix, iz, s) / 2147483647.5 - 1; // -1..1
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

let NV = 0, NDX = 0, NDZ = 0; // value and derivative of the last noised() call
function noised(x, z, s) {      // quintic value noise with analytic derivatives, -1..1
  const ix = Math.floor(x), iz = Math.floor(z); const fx = x - ix, fz = z - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
  const k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  NV = a + k1 * ux + k2 * uz + k4 * ux * uz;
  NDX = 30 * fx * fx * (fx * (fx - 2) + 1) * (k1 + k4 * uz);
  NDZ = 30 * fz * fz * (fz * (fz - 2) + 1) * (k2 + k4 * ux);
  return NV;
}
const RC = 0.8, RS = 0.6; // each octave turned ~37 degrees: no grid-aligned artefacts
function fbm(x, z, oct, s) {
  let v = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { v += a * noised(x, z, s + i * 1013); const nx = (RC * x - RS * z) * 2.03, nz = (RS * x + RC * z) * 2.03; x = nx; z = nz; a *= 0.5; }
  return v;
}
// "eroded" fbm (octaves damped where the slope so far is steep): sharp ridges, smooth wide valleys
function erodedFbm(x, z, oct, s) {
  let v = 0, a = 0.5, dx = 0, dz = 0, j00 = 1, j01 = 0, j10 = 0, j11 = 1;
  for (let i = 0; i < oct; i++) {
    noised(x, z, s + i * 1013);
    dx += a * (j00 * NDX + j10 * NDZ) * 1.6; dz += a * (j01 * NDX + j11 * NDZ) * 1.6; // world-space slope of the sum
    v += a * NV / (1 + dx * dx + dz * dz);
    const nx = (RC * x - RS * z) * 2, nz = (RS * x + RC * z) * 2; x = nx; z = nz;
    const t00 = 2 * (RC * j00 - RS * j10), t01 = 2 * (RC * j01 - RS * j11), t10 = 2 * (RS * j00 + RC * j10), t11 = 2 * (RS * j01 + RC * j11);
    j00 = t00; j01 = t01; j10 = t10; j11 = t11; a *= 0.5;
  }
  return v;
}
function ridged(x, z, oct, s) {  // ridged multifractal, 0..~1
  let v = 0, a = 0.5, w = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(noised(x, z, s + i * 1013)); n *= n * w; w = Math.min(1, n * 2);
    v += n * a; const nx = (RC * x - RS * z) * 2.1, nz = (RS * x + RC * z) * 2.1; x = nx; z = nz; a *= 0.5;
  }
  return v * 1.1;
}
// gully filter: sums of cosine stripes running downhill (perpendicular to the slope), jittered cells, three octaves feeding back their own slope
function gullies(px, pz, dx, dz, s) {
  let h = 0, hx = 0, hz = 0, a = 0.55, f = 1;
  for (let o = 0; o < 3; o++) {
    let ddx = dx + hz * 0.6, ddz = dz - hx * 0.6; const l = Math.hypot(ddx, ddz) || 1; ddx /= l; ddz /= l;
    const x = px * f, z = pz * f; const ix = Math.floor(x), iz = Math.floor(z);
    let v = 0, gx = 0, gz = 0, wt = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = ix + i, cz = iz + j; const hu = hashU(cx, cz, s + o * 77);
      const ppx = x - (cx + 0.5 + ((hu & 1023) / 1023 - 0.5) * 0.8), ppz = z - (cz + 0.5 + (((hu >>> 10) & 1023) / 1023 - 0.5) * 0.8);
      const w = Math.exp(-(ppx * ppx + ppz * ppz) * 2); const ph = (ppx * ddx + ppz * ddz) * 6.2831853;
      v += Math.cos(ph) * w; const sn = -Math.sin(ph) * w; gx += sn * ddx; gz += sn * ddz; wt += w;
    }
    h += a * v / wt; hx += a * f * gx / wt; hz += a * f * gz / wt; a *= 0.42; f *= 2.1;
  }
  return h;
}

function toSeed(s) {
  if (typeof s === 'number') return (s * 2654435761) | 0;
  let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h | 0;
}

// ---------------------------------------------------------------- presets
const ISLANDS = { island: 1, tropical: 1, temperate: 1, volcanic: 1 };
const HEIGHT_K = { island: 0.075, tropical: 0.075, temperate: 0.06, volcanic: 0.1, mountains: 0.16, alpine: 0.14, hills: 0.03, canyon: 0.032, desert: 0.035, tundra: 0.03, farmland: 0.022 };
const PALETTES = {
  island: { sand: 0xe6d6b0, grass: 0x4d7426, dryGrass: 0x8c8a4a, forest: 0x2d4519, rock: 0x7b7064, rock2: 0x9a8264, snow: 0xf2f5fa, scree: 0x8d867b, silt: 0xa39470, water: 0x0b5f73 },
  temperate: { sand: 0xbcae92, grass: 0x56732f, dryGrass: 0x8b8650, forest: 0x2b3a1b, rock: 0x7b7974, rock2: 0x8d8478, snow: 0xf2f5fa, scree: 0x8a8984, silt: 0x857a5e, water: 0x1b4f5e },
  volcanic: { sand: 0x3b3733, grass: 0x4b6427, dryGrass: 0x6f6550, forest: 0x2a391b, rock: 0x403c3a, rock2: 0x6e4535, snow: 0xeef1f6, scree: 0x4d4844, silt: 0x5c534a, water: 0x0c4a5a },
  mountains: { sand: 0xbfae8a, grass: 0x55692e, dryGrass: 0x857c4a, forest: 0x303d1d, rock: 0x7c7670, rock2: 0x8e8070, snow: 0xf2f5fa, scree: 0x8c8780, silt: 0x8a7d62, water: 0x16485a },
  alpine: { sand: 0xbfae8a, grass: 0x5a6e32, dryGrass: 0x8a8150, forest: 0x2f3b1e, rock: 0x77726c, rock2: 0x8a7e70, snow: 0xf3f6fb, scree: 0x8f8a84, silt: 0x8a7d62, water: 0x16485a },
  hills: { sand: 0xcdb98f, grass: 0x4f6a28, dryGrass: 0x857f48, forest: 0x34421f, rock: 0x87786a, rock2: 0xa3825f, snow: 0xf2f5fa, scree: 0x8f877c, silt: 0x93845f, water: 0x1a5160 },
  canyon: { sand: 0xc9a27a, grass: 0x6a6b34, dryGrass: 0x8f8250, forest: 0x3d4321, rock: 0xa86a4c, rock2: 0xc9925f, snow: 0xf2f5fa, scree: 0xa57a5c, silt: 0xb99470, water: 0x2a5a58 },
  desert: { sand: 0xd9aa6c, grass: 0x8c8650, dryGrass: 0xb79a62, forest: 0x5b5a32, rock: 0xa4664a, rock2: 0xc68f5e, snow: 0xf2f5fa, scree: 0xa7836a, silt: 0xc8a57a, water: 0x2a6a68 },
  tundra: { sand: 0x9c9486, grass: 0x6d6e48, dryGrass: 0x8b7d5a, forest: 0x3c4426, rock: 0x6e6c69, rock2: 0x7d776f, snow: 0xf1f5fb, scree: 0x7f7c78, silt: 0x847b68, water: 0x23505c },
  farmland: { sand: 0xc4b48e, grass: 0x5b7b2c, dryGrass: 0xa8984f, forest: 0x2f4219, rock: 0x857a6c, rock2: 0x9a8466, snow: 0xf2f5fa, scree: 0x8d867b, silt: 0x8c7a58, water: 0x1f5562 },
};
PALETTES.tropical = PALETTES.island;
// erosion defaults per preset (strength scales dissolve / deposit / thermal; rain 0 = thermal only, e.g. sand settling to its angle of repose)
const ERO = { hills: { strength: 0.7 }, farmland: { strength: 0.5 }, canyon: { strength: 0.6 }, desert: { strength: 1, rain: 0, talus: [0.62, 2.2] }, tundra: { strength: 0.6 } };

// ---------------------------------------------------------------- the height function
export function createHeightfield(opts = {}) {
  if (Array.isArray(opts.regions) && opts.regions.length && !opts.height) return regionField(opts);
  const o = { preset: 'island', size: 4000, seed: 1, height: null, volcano: true, cliffs: true, reef: true, erosion: 1, seaLevel: 0, ...opts };
  const preset = o.preset === 'tropical' ? 'island' : o.preset;
  const base = ISLANDS[preset] ? 'island' : preset;
  const sz = o.size ?? 4000, W = Array.isArray(sz) ? +sz[0] : +sz, D = Array.isArray(sz) ? +sz[1] : W;      // x and z extents
  const S = Math.max(W, D), sea = o.seaLevel; const sd = toSeed(o.seed);                                     // S: the feature scale (the larger side)
  const ex = 0.35 * Math.max(0, W - D) / S, ez = 0.35 * Math.max(0, D - W) / S, rs = S / Math.min(W, D);   // island: a stadium along the long side, ~0.7 W by 0.7 D
  const A = o.maxHeight ?? (HEIGHT_K[preset] ?? 0.075) * S;
  const gullyK = typeof o.erosion === 'object' && o.erosion ? (o.erosion.strength ?? 1) : +o.erosion;
  const k = (n) => (sd + n * 7919) | 0;
  const va = (hashU(1, 2, sd) / 4294967295) * Math.PI * 2, vr = (preset === 'volcanic' ? 0.0 : 0.05) + 0.05 * (hashU(3, 4, sd) / 4294967295);
  const vx = Math.cos(va) * vr, vz = Math.sin(va) * vr;
  const volcano = o.volcano && (preset === 'island' || preset === 'volcanic');
  const VR = preset === 'volcanic' ? 0.3 : 0.19, VH = preset === 'volcanic' ? 1.15 : 1.3;
  const reef = preset === 'island' && o.reef !== false, dunes = preset === 'island';
  const cliffK = preset === 'temperate' ? 1.25 : preset === 'volcanic' ? 1.1 : 1;

  // macro shape in metres above the sea, from size-normalised coordinates (u, v)
  function macro(u, v) {
    if (base === 'alpine') {
      // sweeping glacial alpine valley flanked by jagged snow-capped ridges & rocky peaks
      const wu = u + 0.05 * fbm(u * 2.1 + 1.7, v * 2.1 - 2.3, 3, k(1)), wv = v + 0.05 * fbm(u * 2.1 - 3.9, v * 2.1 + 1.4, 3, k(2));
      const valleyCenter = 0.09 * Math.sin(v * 5.2 + 0.4) + 0.04 * Math.cos(v * 11.0);
      const bowl = smooth(0.025, 0.24, Math.abs(u - valleyCenter));
      const slopeDown = Math.max(0, 0.36 - v * 0.52); // gentle downhill glacial run along +Z
      const rg = ridged(wu * 3.1, wv * 3.1, 6, k(3));
      const e = erodedFbm(wu * 1.8, wv * 1.8, 5, k(4)) * 0.5 + 0.5;
      const peaks = A * Math.pow(Math.max(0.65 * rg + 0.35 * e, 0), 1.55) * 1.15;
      const runFloor = A * (0.08 + 0.28 * slopeDown + 0.022 * fbm(u * 8, v * 8, 3, k(5)));
      return runFloor + bowl * peaks;
    }
    if (base === 'mountains') {
      const wu = u + 0.07 * fbm(u * 1.9 + 3.1, v * 1.9 - 1.7, 3, k(1)), wv = v + 0.07 * fbm(u * 1.9 - 4.3, v * 1.9 + 2.9, 3, k(2));
      const rg = ridged(wu * 2.6, wv * 2.6, 6, k(3)), e = erodedFbm(wu * 1.5, wv * 1.5, 5, k(4)) * 0.5 + 0.5;
      return A * Math.pow(Math.max(0.62 * rg + 0.38 * e, 0), 1.7) * 1.25 - A * 0.05;
    }
    if (base === 'hills') {
      const wu = u + 0.06 * fbm(u * 2.3 + 3.1, v * 2.3 - 1.7, 3, k(1)), wv = v + 0.06 * fbm(u * 2.3 - 4.3, v * 2.3 + 2.9, 3, k(2));
      const e = erodedFbm(wu * 3.2, wv * 3.2, 6, k(4)) * 0.5 + 0.5, r = ridged(wu * 5, wv * 5, 3, k(3));
      return A * (1.5 * (e - 0.5) + 0.35 * r * e + 0.3);
    }
    if (base === 'canyon') {
      const wu = u + 0.05 * fbm(u * 2.5 + 3.1, v * 2.5 - 1.7, 3, k(1)), wv = v + 0.05 * fbm(u * 2.5 - 4.3, v * 2.5 + 2.9, 3, k(2));
      const plateau = A * (0.92 + 0.12 * fbm(u * 7, v * 7, 3, k(5)));
      const c1 = 1 - smooth(0.018, 0.14, Math.abs(fbm(wu * 2.2, wv * 2.2, 4, k(6))));
      const c2 = (1 - smooth(0.01, 0.075, Math.abs(fbm(wu * 5.5 + 9, wv * 5.5, 3, k(7))))) * 0.62;
      const c = Math.max(c1, c2) * 4; const fi = Math.floor(c), fr = c - fi;
      const q = (fi + smooth(0.5, 0.88, fr)) / 4;                      // terraces: flat benches, steep risers
      return plateau - (plateau + 7) * q;
    }
    if (base === 'desert') {
      // transverse dunes across the wind (sharp crests, steep lee faces), a second larger train, star-dune interference, and a few terraced mesas
      const wu = u + 0.035 * fbm(u * 3 + 1.3, v * 3 - 2.1, 3, k(1)), wv = v + 0.035 * fbm(u * 3 - 4.2, v * 3 + 3.3, 3, k(2));
      const ca = Math.cos(va), sa = Math.sin(va), al = wu * ca + wv * sa, ac = -wu * sa + wv * ca;
      const dune = (ph, lee) => { const f = ph - Math.floor(ph); return f < lee ? Math.pow(f / lee, 1.6) : Math.pow(1 - (f - lee) / (1 - lee), 0.7); };
      const p1 = dune(al / 0.021 + 2.2 * fbm(ac * 9, al * 3, 3, k(3)), 0.76), p2 = dune(al / 0.07 + 1.5 * fbm(ac * 3 + 5, al * 1.5, 2, k(4)), 0.7);
      const p3 = dune((wu * 0.6 - wv * 0.8) / 0.033 + 1.8 * fbm(wu * 6, wv * 6, 2, k(8)), 0.72);
      const amp = 0.55 + 0.45 * fbm(wu * 4, wv * 4, 3, k(5)), e = erodedFbm(wu * 1.6, wv * 1.6, 4, k(6)) * 0.5 + 0.5;
      let h = A * (0.34 + 0.32 * e + amp * (0.13 * p1 + 0.16 * p2 + 0.06 * p3 * p1));
      const m = ridged(wu * 2.4 + 9, wv * 2.4, 4, k(7)), mesa = smooth(0.62, 0.68, m + 0.08 * fbm(wu * 12, wv * 12, 2, k(9)));
      if (mesa > 0) { const lv = A * (0.85 + 0.25 * m); const t = Math.floor(lv / (A * 0.12)) * A * 0.12; h = Math.max(h, h + (t + A * 0.12 * smooth(0.3, 0.8, (lv - t) / (A * 0.12)) - h) * mesa); }
      return h + 8;
    }
    if (base === 'tundra') {
      // low rolling ground scraped by ice: rounded knolls, eskers, kettle ponds just below the sea line, a few rocky tors
      const wu = u + 0.06 * fbm(u * 2.4 + 3.1, v * 2.4 - 1.7, 3, k(1)), wv = v + 0.06 * fbm(u * 2.4 - 4.3, v * 2.4 + 2.9, 3, k(2));
      const e = erodedFbm(wu * 3.4, wv * 3.4, 6, k(4)) * 0.5 + 0.5, r = ridged(wu * 6, wv * 6, 4, k(3));
      const esk = 1 - smooth(0.0, 0.03, Math.abs(fbm(wu * 3.5 + 7, wv * 3.5, 3, k(6))));
      return A * (1.4 * (e - 0.5) + 0.3 * r * r + 0.12 * esk + 0.16);
    }
    if (base === 'farmland') {
      // broad rolling country with one meandering river valley (its floor dips under the sea line: a river), flat flood plain beside it
      const wu = u + 0.05 * fbm(u * 2 + 3.1, v * 2 - 1.7, 3, k(1)), wv = v + 0.05 * fbm(u * 2 - 4.3, v * 2 + 2.9, 3, k(2));
      const e = erodedFbm(wu * 2.2, wv * 2.2, 5, k(4)) * 0.5 + 0.5;
      const rv = Math.abs(wu * 0.9 + 0.22 * Math.sin(wv * 7 + 1) + 0.08 * fbm(wv * 6, wu * 2, 2, k(6)));
      const valley = smooth(0.012, 0.16, rv), river = 1 - smooth(0.0035, 0.007, rv);
      return A * (0.25 + 0.9 * e) * valley + 2.2 * (1 - valley) + 1 - 4.5 * river;
    }
    // islands: tropical (reef, lagoon, dunes, a volcano), temperate (cliffier, no reef), volcanic (one big cone)
    const wu = u + 0.07 * fbm(u * 2.1 + 3.1, v * 2.1 - 1.7, 4, k(1)), wv = v + 0.07 * fbm(u * 2.1 - 4.3, v * 2.1 + 2.9, 4, k(2));
    const t = 0.7 - Math.hypot(Math.max(Math.abs(wu) - ex, 0), Math.max(Math.abs(wv) - ez, 0)) * rs * 2 + 0.24 * fbm(wu * 1.7 - 5, wv * 1.7 + 2, 2, k(12)) + 0.2 * fbm(wu * 4.2, wv * 4.2, 5, k(3)); // > 0 on land, in units of size/2
    // sea cliffs: two sectors of the coast (by angle, so every seed has them), ragged by noise
    const cs = o.cliffs ? smooth(0.1, 0.4, cliffK * (0.65 * Math.sin(2 * Math.atan2(wv, wu) + va) + 0.6 * fbm(wu * 4 + 11, wv * 4, 3, k(6)))) : 0;
    let sea0 = -2.5 * smooth(0, 0.03, -t) - 55 * smooth(0, 0.3, -t);
    if (reef && t < 0) { // a lagoon 2-3 m deep, then a reef crest just under the surface, then the drop-off (where there are no cliffs)
      const rk = (1 - cs) * smooth(-0.15, 0.25, fbm(wu * 3 + 4, wv * 3 - 1, 2, k(13)) + 0.15), d = -t, rc = 0.075 + 0.012 * fbm(wu * 9, wv * 9, 2, k(14));
      const lagoon = -2.4 - 0.8 * smooth(0.01, 0.05, d) + 0.6 * fbm(wu * 30, wv * 30, 2, k(15));
      const crest = -0.55 + 0.35 * fbm(wu * 40, wv * 40, 2, k(16)), rim = Math.exp(-((d - rc) * (d - rc)) / 0.00012);
      const inside = d < rc ? Math.max(lagoon, sea0) : sea0 - 12 * smooth(rc, rc + 0.04, d);
      sea0 += (Math.max(inside, crest * rim + inside * (1 - rim)) - sea0) * rk * smooth(0, 0.012, d);
    }
    const cliffSea = cs * (14 * smooth(0, 0.01, -t) + 12 * smooth(0, 0.04, -t)); // the cliff's foot drops into deeper water
    if (t < -0.02) return sea0 - cliffSea;
    const e = erodedFbm(wu * 2.6, wv * 2.6, 6, k(4)) * 0.5 + 0.5, rg = ridged(wu * 3.6 + 7, wv * 3.6, 5, k(5));
    const beachW = 0.012 + 0.014 * (fbm(wu * 6, wv * 6, 2, k(8)) + 0.5);
    const tt = Math.min(1, Math.max(0, t - beachW * 0.7) / 0.42), inland = 0.55 * (1 - (1 - tt) * (1 - tt)) + 0.45 * tt * tt * (3 - 2 * tt);
    let h = t < 0 ? sea0 : 2.4 * smooth(0, beachW, t) + A * inland * (0.14 + 0.34 * e + 0.62 * rg * Math.min(1, tt * 2.5));
    if (dunes && t > 0) { // low dune ridges just behind the beach, parallel to the shore
      const band = smooth(beachW * 0.6, beachW * 1.2, t) * (1 - smooth(beachW * 1.6, beachW * 3.2, t)) * (1 - cs);
      if (band > 0) h += band * (1.6 + 1.4 * fbm(wu * 20, wv * 20, 2, k(17))) * (0.6 + 0.4 * Math.cos(t * 900 + 3 * fbm(wu * 12, wv * 12, 2, k(18))));
    }
    if (cs > 0) {
      const ch = A * (0.1 + 0.24 * (fbm(wu * 5 - 3, wv * 5, 2, k(7)) + 0.5)) * (0.3 + 0.7 * smooth(-0.22, 0.18, fbm(wu * 13 + 5, wv * 13, 3, k(41)))); // coves and headlands, not a wall
      h += cs * ch * smooth(0.003, 0.014, t) * (1 - 0.8 * smooth(0.05, 0.32, t)) - cliffSea;   // headland cliffs, easing back inland
    }
    if (volcano) {
      const d = Math.hypot(wu - vx, wv - vz), R = VR;
      if (d < R) {
        const cr = R * 0.147, rim = (d - cr) / (R * 0.047);
        let cone = A * VH * Math.pow(1 - Math.max(d, cr) / R, 1.7) + A * 0.03 * Math.exp(-rim * rim);  // flat-topped cone with a lip
        if (preset === 'volcanic') cone += A * 0.05 * ridged(wu * 14, wv * 14, 3, k(19)) * (1 - d / R);  // lava ribs down the flanks
        cone -= A * 0.22 * smooth(cr, cr * 0.3, d);              // the crater bowl
        h = smax(h, cone * smooth(0.0, 0.2, t), 25);
      }
    }
    return h;
  }

  const cell = S * 0.016, ero = A * 0.055 * gullyK; const EPS = 2;
  let FLOW = 0;
  const heightAt = o.height ? (x, z) => { FLOW = 0; return o.height(x, z); } : (x, z) => {
    const u = x / S, v = z / S; let h = macro(u, v); FLOW = 0;
    if (ero > 0 && h > 0.3 && base !== 'desert') {
      const gx = (macro(u + EPS / S, v) - h) / EPS, gz = (macro(u, v + EPS / S) - h) / EPS; const sl = Math.hypot(gx, gz);
      if (sl > 0.015) {
        const amt = ero * smooth(0.02, 0.55, sl) * (1 - 0.6 * smooth(0.9, 2.2, sl)) * smooth(0.5, 12, h);
        const g = gullies(x / cell, z / cell, gz / sl, -gx / sl, k(9));
        h += (g > 0 ? g * 0.45 : g) * amt; FLOW = -g * smooth(0.02, 0.4, sl) * smooth(0.5, 12, h);
      }
    }
    if (h > 2) h += 0.7 * fbm(x / 21, z / 21, 2, k(10)) * smooth(2, 8, h);
    return h + sea;
  };
  function moistureFrom(x, z, h, flow) {
    const dry = base === 'desert' ? 0.45 : 0;
    const m = 0.55 - dry + 0.45 * fbm(x / S * 4 + 3, z / S * 4 - 2, 3, k(11)) + 0.7 * flow - 0.45 * Math.min(1, Math.max(0, (h - sea) / A));
    return clamp01(m);
  }
  const moistureAt = (x, z) => { const h = heightAt(x, z); return moistureFrom(x, z, h, FLOW); };
  const normalAt = (x, z, out = new THREE.Vector3()) => {
    const e = 0.75; const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
    return out.set(-hx, 2 * e, -hz).normalize();
  };
  const _n = new THREE.Vector3();
  const slopeAt = (x, z) => Math.acos(Math.min(1, normalAt(x, z, _n).y)) / (Math.PI / 2);

  // height range (coarse sample) for the snow line and maps
  let minH = Infinity, maxH = -Infinity;
  for (let j = 0; j <= 48; j++) for (let i = 0; i <= 48; i++) { const h = heightAt((i / 48 - 0.5) * W, (j / 48 - 0.5) * D); if (h < minH) minH = h; if (h > maxH) maxH = h; }
  const snowLine = o.snowLine ?? (base === 'alpine' ? sea + 4 : base === 'mountains' ? sea + (maxH - sea) * 0.58 : base === 'tundra' ? sea + 2.5 : Infinity);
  const treeLine = o.treeLine ?? (Number.isFinite(snowLine) ? snowLine - Math.max(20, (snowLine - sea) * 0.12) : Infinity);
  const sandy = base === 'desert';

  function classifyWith(h, slope, m, snowLine, treeLine) {   // snow and tree lines given: a region world passes the blended ones the ground is drawn with
    if (h < sea) return 'water';
    if (slope > 0.42) return 'rock';
    if (h > snowLine && slope < 0.4) return 'snow';
    if (sandy) return slope > 0.3 ? 'rock' : 'desert';
    if (h < sea + 3 && slope < 0.3) return 'beach';
    if (h > snowLine - (snowLine - sea) * 0.12) return 'rock';
    return m > 0.55 && h < treeLine ? 'forest' : 'grass';
  }
  const classify = (h, slope, m) => classifyWith(h, slope, m, snowLine, treeLine);
  const biomeAt = (x, z) => { const h = heightAt(x, z); const m = moistureFrom(x, z, h, FLOW); return classify(h, slopeAt(x, z), m); };
  const sample = (x, z, out = {}) => { out.height = heightAt(x, z); out.flow = FLOW; out.moisture = moistureFrom(x, z, out.height, FLOW); return out; };
  const vol = volcano ? { x: vx * S, z: vz * S, r: VR * S * 0.147 } : null;

  return { heightAt, normalAt, slopeAt, moistureAt, biomeAt, sample, classify, classifyWith, size: S, width: W, depth: D, seaLevel: sea, snowLine, treeLine, minHeight: minH, maxHeight: maxH,
    preset: o.preset, base, amplitude: A, volcano: vol, wind: [Math.cos(va), Math.sin(va)], island: !!ISLANDS[preset] && !o.height, custom: !!o.height,
    _macro: o.height ? heightAt : (x, z) => macro(x / S, z / S) + sea, _moistureFrom: moistureFrom, _flow: () => FLOW };
}

// ---------------------------------------------------------------- erosion (GPU virtual-pipe model + thermal), CPU fallback
// ---------------------------------------------------------------- regions: one world made of several landscapes (an alpine range in the north, a desert
// to the south, the island's coast around them), each a preset of its own, blended over wide borders that wander like real ones; every part (foliage,
// grass, rivers, caves, randomPoint) reads it like one preset, and the ground's colours, snow line and sand follow the region underfoot
export const MAX_REGIONS = 4;
function regionField(opts) {
  const { regions: list, ...rest } = opts;
  const baseF = createHeightfield(rest), S = baseF.size, sd = toSeed(opts.seed ?? 1), sea = baseF.seaLevel;
  const regs = list.slice(0, MAX_REGIONS).map((r, i) => {
    const at = Array.isArray(r.at) ? r.at : r.at ? [r.at.x, r.at.z] : [0, 0], radius = r.radius ?? S * 0.25;
    const own = { ...r }; delete own.at; delete own.radius; delete own.blend;
    const seed = r.seed ?? sd + 977 * (i + 1);
    const f = createHeightfield({ ...rest, ...own, seed });
    // the border is as wide as the height it has to bridge: the mean gap between the two landscapes along it, over a slope of at most ~1 in 5
    // (a desert plateau meeting a coast, an alpine range meeting farmland: a long rise, never a ring of cliffs)
    let gap = 0; for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2, x = at[0] + Math.cos(a) * radius, z = at[1] + Math.sin(a) * radius; gap += Math.abs(Math.max(sea, f.heightAt(x, z)) - Math.max(sea, baseF.heightAt(x, z))) / 48; }
    const blend = Math.max(1, r.blend ?? Math.min(radius * 1.6, Math.max(radius * 0.6, gap * 7.5)));
    return { preset: f.preset, base: f.base, x: at[0], z: at[1], radius, blend, gap, f, sk: (sd + 131 * (i + 1)) | 0 };
  });
  const fields = [baseF, ...regs.map((r) => r.f)], W = new Float64Array(fields.length);
  // weights: each region full inside its (wandering) border, fading over `blend` metres; overlaps share; the base takes what is left
  function weights(x, z, out = W) {
    let left = 1, sum = 0;
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i], d = Math.hypot(x - r.x, z - r.z) + r.radius * (0.3 * fbm(x / r.radius * 1.1, z / r.radius * 1.1, 2, r.sk) + 0.12 * fbm(x / r.radius * 4.3, z / r.radius * 4.3, 3, r.sk + 7));   // a border that wanders like a real one
      const w = 1 - smooth(r.radius - r.blend * 0.5, r.radius + r.blend * 0.5, d); out[i + 1] = w; left *= 1 - w;
    }
    out[0] = left; for (let i = 0; i < fields.length; i++) sum += out[i]; for (let i = 0; i < fields.length; i++) out[i] /= sum; return out;
  }
  let FLOW = 0;
  const blendOf = (fn, flow) => (x, z) => { const w = weights(x, z); let h = 0, fl = 0; for (let i = 0; i < fields.length; i++) if (w[i] > 1e-5) { h += w[i] * fields[i][fn](x, z); if (flow) fl += w[i] * fields[i]._flow(); } if (flow) FLOW = fl; return h; };
  const heightAt = blendOf('heightAt', true), macroAt = blendOf('_macro', false);
  const moistureFrom = (x, z, h, flow) => { const w = weights(x, z); let m = 0; for (let i = 0; i < fields.length; i++) if (w[i] > 1e-5) m += w[i] * fields[i]._moistureFrom(x, z, h, flow); return m; };
  const dominant = (x, z) => { const w = weights(x, z); let k = 0; for (let i = 1; i < fields.length; i++) if (w[i] > w[k]) k = i; return fields[k]; };
  // snow and tree lines are the climate's, not the ground's: where a region with a lower line has a real share (a third is enough) its line holds, so the
  // snow follows the height of the ground across a border instead of an average that keeps it off the mountain (the terrain shader does the same)
  let lines = null;
  const linesAt = (w) => { let sn = lines[0][0], tr = lines[0][1]; for (let i = 1; i < fields.length; i++) { const k = smooth(0, 0.35, w[i]); if (lines[i][0] < sn) sn += (lines[i][0] - sn) * k; if (lines[i][1] < tr) tr += (lines[i][1] - tr) * k; } return [sn, tr]; };
  const classifyAt = (x, z, h, slope, m) => { const f = dominant(x, z), [sn, tr] = linesAt(W); return f.classifyWith(h, slope, m, sn, tr); };
  const normalAt = (x, z, out = new THREE.Vector3()) => { const e = 0.75, hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e); return out.set(-hx, 2 * e, -hz).normalize(); };
  const _n = new THREE.Vector3(), slopeAt = (x, z) => Math.acos(Math.min(1, normalAt(x, z, _n).y)) / (Math.PI / 2);
  const moistureAt = (x, z) => { const h = heightAt(x, z); return moistureFrom(x, z, h, FLOW); };
  const biomeAt = (x, z) => { const h = heightAt(x, z), m = moistureFrom(x, z, h, FLOW); return classifyAt(x, z, h, slopeAt(x, z), m); };
  const sample = (x, z, out = {}) => { out.height = heightAt(x, z); out.flow = FLOW; out.moisture = moistureFrom(x, z, out.height, FLOW); return out; };
  let minH = Infinity, maxH = -Infinity;
  for (let j = 0; j <= 64; j++) for (let i = 0; i <= 64; i++) { const h = heightAt((i / 64 - 0.5) * baseF.width, (j / 64 - 0.5) * baseF.depth); if (h < minH) minH = h; if (h > maxH) maxH = h; }
  const cap = (v) => (Number.isFinite(v) ? v : maxH + 60);   // no snow in a region: its snow line above the world's highest ground, so borders fade, not jump
  // inside another world a region's snow is a snowcap: from the peaks it has in this world down to 45% of their height (an alpine world alone snows to
  // the sea), so the snow's edge follows the ground's contours, never the region's border; a snow line the region was given is kept
  lines = fields.map((f, i) => {
    let sn = f.snowLine; const r = regs[i - 1];
    if (r && list[i - 1].snowLine === undefined && Number.isFinite(sn)) { let top = -Infinity; for (let k = 0; k < 800; k++) { const a = k * 2.399963, d = r.radius * Math.sqrt((k + 0.5) / 800); top = Math.max(top, heightAt(r.x + Math.cos(a) * d, r.z + Math.sin(a) * d)); } sn = Math.max(sn, sea + (top - sea) * 0.45); }
    const tr = Number.isFinite(sn) ? sn - Math.max(20, (sn - sea) * 0.12) : f.treeLine; return [cap(sn), cap(list[i - 1] && list[i - 1].treeLine !== undefined ? list[i - 1].treeLine : tr)];
  });
  return { ...baseF, heightAt, normalAt, slopeAt, moistureAt, biomeAt, sample, classifyAt, minHeight: minH, maxHeight: maxH,
    amplitude: Math.max(...fields.map((f) => f.amplitude)), _macro: macroAt, _moistureFrom: moistureFrom, _flow: () => FLOW,
    regions: regs.map((r, i) => ({ preset: r.preset, base: r.base, at: [r.x, r.z], radius: r.radius, blend: r.blend, gap: r.gap, snowLine: lines[i + 1][0], treeLine: lines[i + 1][1], heightfield: r.f })),
    baseSnowLine: cap(baseF.snowLine), baseTreeLine: cap(baseF.treeLine),
    /** How much of each landscape is here: [base, region 1, ...], summing to 1. */
    regionWeights: (x, z) => Array.from(weights(x, z, new Float64Array(fields.length))) };
}

const FS_VERT = /* glsl */`in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FS_HEAD = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tState; uniform sampler2D tFlux; uniform sampler2D tVel;
uniform float uDt, uC, uRain, uSea, uKc, uKs, uKd, uKe, uVmax, uThermal, uMaxDepth, uCap, uTalus0, uTalus1, uFlowDecay;
out highp vec4 fragColor;
ivec2 N_() { return textureSize(tState, 0); }
ivec2 cl(ivec2 p) { return clamp(p, ivec2(0), N_() - 1); }
vec4 S(ivec2 p) { return texelFetch(tState, cl(p), 0); }
vec4 F(ivec2 p) { return texelFetch(tFlux, cl(p), 0); }
float rainAt(vec4 s) { return uRain * uDt * step(uSea, s.x); }`;
// 1. outflow flux to the 4 neighbours (L, R, T(+z), B(-z)), scaled so a cell never sends more water than it holds
const FS_FLUX = FS_HEAD + /* glsl */`
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), n = N_();
  vec4 s = S(p); float d = s.y + rainAt(s); float H = s.x + d;
  vec4 sL = S(p + ivec2(-1, 0)), sR = S(p + ivec2(1, 0)), sT = S(p + ivec2(0, 1)), sB = S(p + ivec2(0, -1));
  vec4 hn = vec4(sL.x + sL.y + rainAt(sL), sR.x + sR.y + rainAt(sR), sT.x + sT.y + rainAt(sT), sB.x + sB.y + rainAt(sB));
  vec4 f = max(vec4(0.0), F(p) + uDt * 9.81 * uC * (H - hn));
  if (p.x == 0) f.x = 0.0; if (p.x == n.x - 1) f.y = 0.0; if (p.y == n.y - 1) f.z = 0.0; if (p.y == 0) f.w = 0.0;
  float sum = f.x + f.y + f.z + f.w;
  float K = sum > 1e-9 ? min(1.0, d * uC * uC / (sum * uDt)) : 0.0;
  fragColor = f * K;
}`;
// 2. water height and velocity from the flux balance; the sea swallows what reaches it. Out: (u, v, water, accumulated flow)
const FS_WATER = FS_HEAD + /* glsl */`
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), n = N_();
  vec4 s = S(p); float d1 = s.y + rainAt(s);
  vec4 f = F(p);
  float lR = p.x > 0 ? F(p + ivec2(-1, 0)).y : 0.0, rL = p.x < n.x - 1 ? F(p + ivec2(1, 0)).x : 0.0;
  float tB = p.y < n.y - 1 ? F(p + ivec2(0, 1)).w : 0.0, bT = p.y > 0 ? F(p + ivec2(0, -1)).z : 0.0;
  float fin = lR + rL + tB + bT, fout = f.x + f.y + f.z + f.w;
  float d2 = max(0.0, d1 + uDt * (fin - fout) / (uC * uC));
  float dm = 0.5 * (d1 + d2);
  vec2 v = dm > 1e-4 ? vec2(0.5 * (lR - f.x + f.y - rL), 0.5 * (bT - f.w + f.z - tB)) / (uC * dm) : vec2(0.0);
  float sp = length(v); if (sp > uVmax) v *= uVmax / sp;
  if (s.x < uSea) d2 = 0.0;
  float acc = texelFetch(tVel, p, 0).w * uFlowDecay + min(sp, uVmax) * min(d2, 0.5);
  fragColor = vec4(v, d2, acc);
}`;
// 3. sediment capacity C = Kc sin(tilt) |v| (limited in thin sheet flow): dissolve when under capacity, deposit when over; hard rock dissolves slower
const FS_ERODE = FS_HEAD + /* glsl */`
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = S(p); vec4 w = texelFetch(tVel, p, 0);
  float b = s.x, sed = s.z;
  vec2 g = vec2(S(p + ivec2(1, 0)).x - S(p + ivec2(-1, 0)).x, S(p + ivec2(0, 1)).x - S(p + ivec2(0, -1)).x) / (2.0 * uC);
  float sinA = length(g) / sqrt(1.0 + dot(g, g));
  float C = uCap * uKc * max(sinA, 0.04) * length(w.xy) * smoothstep(0.0, uMaxDepth, w.z);
  if (b < uSea) { float dep = sed * 0.35; b += dep; sed -= dep; }
  else if (C > sed) { float a = uKs * (1.0 - 0.8 * s.w) * (C - sed); b -= a; sed += a; }
  else { float a = uKd * (sed - C); b += a; sed -= a; }
  fragColor = vec4(b, w.z, sed, s.w);
}`;
// 4. semi-Lagrangian sediment transport (back-traced along the velocity, bilinear), evaporation
const FS_ADVECT = FS_HEAD + /* glsl */`
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = S(p); vec2 v = texelFetch(tVel, p, 0).xy;
  vec2 q = vec2(p) - v * uDt / uC; vec2 q0 = floor(q), f = q - q0; ivec2 i = ivec2(q0);
  float sed = mix(mix(S(i).z, S(i + ivec2(1, 0)).z, f.x), mix(S(i + ivec2(0, 1)).z, S(i + ivec2(1, 1)).z, f.x), f.y);
  fragColor = vec4(s.x, s.y * (1.0 - uKe * uDt), sed, s.w);
}`;
// 5. thermal erosion: material slides to the 8 neighbours where the drop beats the talus angle (steeper allowed on hard rock); symmetric, so mass is kept
const FS_THERMAL = FS_HEAD + /* glsl */`
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 s = S(p); float sum = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    vec4 n = S(p + ivec2(i, j)); bool dg = i != 0 && j != 0; float dist = (dg ? 1.41421 : 1.0) * uC;
    float T = mix(uTalus0, uTalus1, 0.5 * (s.w + n.w)) * dist, dh = n.x - s.x;
    sum += sign(dh) * max(0.0, abs(dh) - T) * (dg ? 0.70711 : 1.0);
  }
  fragColor = vec4(s.x + uThermal * 0.06 * sum, s.yzw);
}`;

function eroParams(o, base) {
  const e = typeof o.erosion === 'object' && o.erosion ? o.erosion : { strength: o.erosion ?? 1 };
  const d = ERO[base] || {};
  const strength = e.strength ?? d.strength ?? 1;
  return { strength, iterations: Math.round(e.iterations ?? 130), resolution: e.resolution, rain: e.rain ?? d.rain ?? 0.012, evaporation: e.evaporation ?? 0.02,
    capacity: e.capacity ?? 0.6, dissolve: e.dissolve ?? 0.3, deposit: e.deposit ?? 0.5, thermal: e.thermal ?? 0.15, maxSpeed: e.maxSpeed ?? 6, dt: e.dt ?? 0.03,
    talus: e.talus ?? d.talus ?? [0.7, 2.6], cap: e.cap ?? 0.4, minDepth: e.minDepth ?? 0.03 };
}

// GPU: float ping-pong render targets. Yields between batches of iterations; returns { state, vel } Float32Arrays (RGBA per cell)
function* erodeGPU(renderer, R, init, P, cellSize, sea) {
  const rtO = { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
  const mk = () => new THREE.WebGLRenderTarget(R, R, rtO);
  const st = [mk(), mk()], fx = [mk(), mk()], vl = [mk(), mk()];
  const initTex = new THREE.DataTexture(init, R, R, THREE.RGBAFormat, THREE.FloatType); initTex.minFilter = initTex.magFilter = THREE.NearestFilter; initTex.needsUpdate = true;
  const U = { tState: { value: null }, tFlux: { value: null }, tVel: { value: null }, uDt: { value: P.dt }, uC: { value: cellSize }, uRain: { value: P.rain }, uSea: { value: sea },
    uKc: { value: P.capacity }, uKs: { value: P.dissolve * Math.min(2, P.strength) }, uKd: { value: P.deposit }, uKe: { value: P.evaporation }, uVmax: { value: P.maxSpeed },
    uThermal: { value: P.thermal * Math.min(2, P.strength) }, uMaxDepth: { value: P.minDepth }, uCap: { value: P.cap }, uTalus0: { value: P.talus[0] }, uTalus1: { value: P.talus[1] }, uFlowDecay: { value: 0.985 } };
  const mat = (fs) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS_VERT, fragmentShader: fs, uniforms: U, depthTest: false, depthWrite: false });
  const M = { flux: mat(FS_FLUX), water: mat(FS_WATER), erode: mat(FS_ERODE), advect: mat(FS_ADVECT), thermal: mat(FS_THERMAL) };
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri, M.flux); quad.frustumCulled = false; const sc = new THREE.Scene(); sc.add(quad); const cam = new THREE.Camera();
  // the renderer's state is saved before and restored after every batch: the page may render its boot screen between batches
  let prevRT, prevAuto, prevSM, prevCA; const prevCC = new THREE.Color();
  const begin = () => { prevRT = renderer.getRenderTarget(); prevAuto = renderer.autoClear; renderer.getClearColor(prevCC); prevCA = renderer.getClearAlpha(); prevSM = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; renderer.autoClear = false; renderer.setClearColor(0x000000, 0); };
  const restore = () => { renderer.setRenderTarget(prevRT); renderer.autoClear = prevAuto; renderer.setClearColor(prevCC, prevCA); renderer.shadowMap.autoUpdate = prevSM; };
  begin();
  for (const t of [fx[0], vl[0]]) { renderer.setRenderTarget(t); renderer.clear(true, false, false); }
  let S0 = initTex, si = 0, fi = 0, vi = 0;
  const run = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(sc, cam); };
  const batch = Math.max(1, Math.round(2e7 / (R * R)));
  try {
    for (let it = 0; it < P.iterations; it++) {
      const hyd = P.rain > 0;
      if (hyd) {
        U.tState.value = S0; U.tFlux.value = fx[fi].texture; run(M.flux, fx[1 - fi]); fi = 1 - fi;
        U.tFlux.value = fx[fi].texture; U.tVel.value = vl[vi].texture; run(M.water, vl[1 - vi]); vi = 1 - vi;
        U.tVel.value = vl[vi].texture; run(M.erode, st[si]); S0 = st[si].texture; si = 1 - si;
        U.tState.value = S0; run(M.advect, st[si]); S0 = st[si].texture; si = 1 - si;
      }
      U.tState.value = S0; run(M.thermal, st[si]); S0 = st[si].texture; si = 1 - si;
      if ((it + 1) % batch === 0 && it + 1 < P.iterations) { restore(); yield (it + 1) / P.iterations; begin(); }
    }
    const state = new Float32Array(R * R * 4), vel = new Float32Array(R * R * 4);
    const last = st[1 - si];
    renderer.readRenderTargetPixels(last, 0, 0, R, R, state);
    renderer.readRenderTargetPixels(vl[vi], 0, 0, R, R, vel);
    return { state, vel };
  } finally {
    restore();
    for (const t of [...st, ...fx, ...vl]) t.dispose(); initTex.dispose(); tri.dispose(); for (const m of Object.values(M)) m.dispose();
  }
}

// CPU: the same five steps on typed arrays (for GPUs without float render targets, and for tests in Node)
function* erodeCPU(R, init, P, c, sea) {
  const n = R * R, b = new Float32Array(n), d = new Float32Array(n), s = new Float32Array(n), hd = new Float32Array(n);
  for (let i = 0; i < n; i++) { b[i] = init[i * 4]; hd[i] = init[i * 4 + 3]; }
  const fL = new Float32Array(n), fR = new Float32Array(n), fT = new Float32Array(n), fB = new Float32Array(n);
  const u = new Float32Array(n), v = new Float32Array(n), acc = new Float32Array(n), tmp = new Float32Array(n);
  const dt = P.dt, g = 9.81, Ks = P.dissolve * Math.min(2, P.strength), Kd = P.deposit, Kc = P.capacity, cap = P.cap, maxD = P.minDepth, th = P.thermal * Math.min(2, P.strength);
  const rainK = P.rain * dt, A = c * c;
  const batch = Math.max(1, Math.round(4e6 / n));
  for (let it = 0; it < P.iterations; it++) {
    if (P.rain > 0) {
      for (let i = 0; i < n; i++) if (b[i] >= sea) d[i] += rainK;
      for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
        const i = y * R + x, H = b[i] + d[i];
        let l = x > 0 ? Math.max(0, fL[i] + dt * g * c * (H - b[i - 1] - d[i - 1])) : 0, r = x < R - 1 ? Math.max(0, fR[i] + dt * g * c * (H - b[i + 1] - d[i + 1])) : 0;
        let t = y < R - 1 ? Math.max(0, fT[i] + dt * g * c * (H - b[i + R] - d[i + R])) : 0, bo = y > 0 ? Math.max(0, fB[i] + dt * g * c * (H - b[i - R] - d[i - R])) : 0;
        const sum = l + r + t + bo, K = sum > 1e-9 ? Math.min(1, d[i] * A / (sum * dt)) : 0;
        fL[i] = l * K; fR[i] = r * K; fT[i] = t * K; fB[i] = bo * K;
      }
      for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
        const i = y * R + x;
        const lR = x > 0 ? fR[i - 1] : 0, rL = x < R - 1 ? fL[i + 1] : 0, tB = y < R - 1 ? fB[i + R] : 0, bT = y > 0 ? fT[i - R] : 0;
        const d1 = d[i], d2 = Math.max(0, d1 + dt * (lR + rL + tB + bT - fL[i] - fR[i] - fT[i] - fB[i]) / A), dm = 0.5 * (d1 + d2);
        let vx = 0, vy = 0; if (dm > 1e-4) { vx = 0.5 * (lR - fL[i] + fR[i] - rL) / (c * dm); vy = 0.5 * (bT - fB[i] + fT[i] - tB) / (c * dm); }
        const sp = Math.hypot(vx, vy); if (sp > P.maxSpeed) { vx *= P.maxSpeed / sp; vy *= P.maxSpeed / sp; }
        u[i] = vx; v[i] = vy; tmp[i] = b[i] < sea ? 0 : d2; acc[i] = acc[i] * 0.985 + Math.min(sp, P.maxSpeed) * Math.min(tmp[i], 0.5);
      }
      d.set(tmp);
      for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
        const i = y * R + x, gx = (b[y * R + Math.min(R - 1, x + 1)] - b[y * R + Math.max(0, x - 1)]) / (2 * c), gz = (b[Math.min(R - 1, y + 1) * R + x] - b[Math.max(0, y - 1) * R + x]) / (2 * c);
        const g2 = gx * gx + gz * gz, sinA = Math.sqrt(g2 / (1 + g2)), C = cap * Kc * Math.max(sinA, 0.04) * Math.hypot(u[i], v[i]) * smooth(0, maxD, d[i]);
        if (b[i] < sea) { const dep = s[i] * 0.35; tmp[i] = b[i] + dep; s[i] -= dep; }
        else if (C > s[i]) { const a = Ks * (1 - 0.8 * hd[i]) * (C - s[i]); tmp[i] = b[i] - a; s[i] += a; }
        else { const a = Kd * (s[i] - C); tmp[i] = b[i] + a; s[i] -= a; }
      }
      b.set(tmp);
      for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
        const i = y * R + x; let qx = x - u[i] * dt / c, qy = y - v[i] * dt / c; qx = Math.min(R - 1.001, Math.max(0, qx)); qy = Math.min(R - 1.001, Math.max(0, qy));
        const x0 = qx | 0, y0 = qy | 0, fx = qx - x0, fy = qy - y0, j = y0 * R + x0;
        tmp[i] = (s[j] * (1 - fx) + s[j + 1] * fx) * (1 - fy) + (s[j + R] * (1 - fx) + s[j + R + 1] * fx) * fy;
        d[i] *= 1 - P.evaporation * dt;
      }
      s.set(tmp);
    }
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
      const i = y * R + x; let sum = 0;
      for (let jy = -1; jy <= 1; jy++) for (let jx = -1; jx <= 1; jx++) {
        if (!jx && !jy) continue; const X = Math.min(R - 1, Math.max(0, x + jx)), Y = Math.min(R - 1, Math.max(0, y + jy)), k = Y * R + X;
        const dg = jx && jy, T = (P.talus[0] + (P.talus[1] - P.talus[0]) * 0.5 * (hd[i] + hd[k])) * (dg ? 1.41421 : 1) * c, dh = b[k] - b[i];
        sum += Math.sign(dh) * Math.max(0, Math.abs(dh) - T) * (dg ? 0.70711 : 1);
      }
      tmp[i] = b[i] + th * 0.06 * sum;
    }
    b.set(tmp);
    if ((it + 1) % batch === 0) yield (it + 1) / P.iterations;
  }
  const state = new Float32Array(n * 4), vel = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { state[i * 4] = b[i]; state[i * 4 + 1] = d[i]; state[i * 4 + 2] = s[i]; state[i * 4 + 3] = hd[i]; vel[i * 4] = u[i]; vel[i * 4 + 1] = v[i]; vel[i * 4 + 2] = d[i]; vel[i * 4 + 3] = acc[i]; }
  return { state, vel };
}

function floatTargets(renderer) {
  try { return !!(renderer && renderer.capabilities && renderer.capabilities.isWebGL2 !== false && renderer.extensions && renderer.extensions.has('EXT_color_buffer_float')); } catch (e) { return false; }
}

// Catmull-Rom upsample of an Rs^2 grid (texel centres) to R^2, separable (rows, then columns)
function upsample(src, Rs, R) {
  const k = Rs / R, I0 = new Int32Array(R), T = new Float32Array(R * 4);
  for (let i = 0; i < R; i++) { const f = (i + 0.5) * k - 0.5, x0 = Math.floor(f), t = f - x0; I0[i] = x0;
    T[i * 4] = 0.5 * (-t + 2 * t * t - t * t * t); T[i * 4 + 1] = 0.5 * (2 - 5 * t * t + 3 * t * t * t); T[i * 4 + 2] = 0.5 * (t + 4 * t * t - 3 * t * t * t); T[i * 4 + 3] = 0.5 * (-t * t + t * t * t); }
  const cl = (x) => (x < 0 ? 0 : x >= Rs ? Rs - 1 : x), tmp = new Float32Array(Rs * R), out = new Float32Array(R * R);
  for (let j = 0; j < Rs; j++) { const row = j * Rs; for (let i = 0; i < R; i++) { const x = I0[i], w = i * 4;
    tmp[j * R + i] = src[row + cl(x - 1)] * T[w] + src[row + cl(x)] * T[w + 1] + src[row + cl(x + 1)] * T[w + 2] + src[row + cl(x + 2)] * T[w + 3]; } }
  for (let j = 0; j < R; j++) { const y = I0[j], w = j * 4, r0 = cl(y - 1) * R, r1 = cl(y) * R, r2 = cl(y + 1) * R, r3 = cl(y + 2) * R, a = T[w], b = T[w + 1], c = T[w + 2], d = T[w + 3], o = j * R;
    for (let i = 0; i < R; i++) out[o + i] = tmp[r0 + i] * a + tmp[r1 + i] * b + tmp[r2 + i] * c + tmp[r3 + i] * d; }
  return out;
}

// two-pass chamfer distance (metres) from the cells where `inside` changes
function chamfer(inside, R, c) {
  const INF = 1e9, d = new Float32Array(R * R), a = c, b = c * Math.SQRT2;
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const k = j * R + i, me = inside[k];
    const edge = (i > 0 && inside[k - 1] !== me) || (i < R - 1 && inside[k + 1] !== me) || (j > 0 && inside[k - R] !== me) || (j < R - 1 && inside[k + R] !== me);
    d[k] = edge ? c * 0.5 : INF;
  }
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const k = j * R + i; let v = d[k];
    if (i > 0) v = Math.min(v, d[k - 1] + a); if (j > 0) { v = Math.min(v, d[k - R] + a); if (i > 0) v = Math.min(v, d[k - R - 1] + b); if (i < R - 1) v = Math.min(v, d[k - R + 1] + b); }
    d[k] = v;
  }
  for (let j = R - 1; j >= 0; j--) for (let i = R - 1; i >= 0; i--) {
    const k = j * R + i; let v = d[k];
    if (i < R - 1) v = Math.min(v, d[k + 1] + a); if (j < R - 1) { v = Math.min(v, d[k + R] + a); if (i < R - 1) v = Math.min(v, d[k + R + 1] + b); if (i > 0) v = Math.min(v, d[k + R - 1] + b); }
    d[k] = v;
  }
  return d;
}

// drainage: priority-flood (bucket queue) fills the pits for routing only, then D8 steepest-descent flow accumulation (Kahn order, O(n)); cells drained upstream
function drainage(H, R, sea) {
  const n = R * R, Q = 0.02; let mn = Infinity, mx = -Infinity; for (let k = 0; k < n; k++) { const h = H[k]; if (h < mn) mn = h; if (h > mx) mx = h; }
  const NB = Math.ceil((mx - mn) / Q) + 2, head = new Int32Array(NB).fill(-1), next = new Int32Array(n), F = new Float32Array(n), seen = new Uint8Array(n);
  const push = (k, h) => { F[k] = h; const b = Math.min(NB - 1, Math.floor((h - mn) / Q)); next[k] = head[b]; head[b] = k; seen[k] = 1; };
  for (let k = 0; k < n; k++) { const x = k % R, y = (k / R) | 0; if (x === 0 || y === 0 || x === R - 1 || y === R - 1 || H[k] < sea) push(k, H[k]); }
  const DX = [-1, 1, 0, 0, -1, 1, -1, 1], DY = [0, 0, -1, 1, -1, -1, 1, 1];
  for (let b = 0; b < NB; b++) while (head[b] !== -1) {
    const k = head[b]; head[b] = next[k]; const x = k % R, y = (k / R) | 0;
    for (let d = 0; d < 8; d++) { const X = x + DX[d], Y = y + DY[d]; if (X < 0 || Y < 0 || X >= R || Y >= R) continue; const m = Y * R + X; if (seen[m]) continue; push(m, Math.max(H[m], F[k] + 1e-3)); }
  }
  const rcv = new Int32Array(n).fill(-1), indeg = new Int32Array(n), acc = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    acc[k] = H[k] >= sea ? 1 : 0; if (H[k] < sea) continue; const x = k % R, y = (k / R) | 0; let best = 0;
    for (let d = 0; d < 8; d++) { const X = x + DX[d], Y = y + DY[d]; if (X < 0 || Y < 0 || X >= R || Y >= R) continue; const m = Y * R + X, s = (F[k] - F[m]) / (d < 4 ? 1 : 1.41421); if (s > best) { best = s; rcv[k] = m; } }
    if (rcv[k] >= 0) indeg[rcv[k]]++;
  }
  const q = new Int32Array(n); let qh = 0, qt = 0; for (let k = 0; k < n; k++) if (indeg[k] === 0) q[qt++] = k;
  while (qh < qt) { const k = q[qh++], r = rcv[k]; if (r < 0) continue; acc[r] += acc[k]; if (--indeg[r] === 0) q[qt++] = r; }
  return acc;
}

// The whole bake as a generator of { p (0..1), stage }; returns the baked grid. renderer may be null (CPU erosion).
function* bakeTerrain(hp, o, renderer) {
  const P = eroParams(o, hp.base);
  const tier = (currentQuality && currentQuality()?.tier) || 'high';
  const doSim = P.strength > 0 && !hp.custom && P.iterations > 0;
  const gpu = doSim && floatTargets(renderer);
  let R = P.resolution || (tier === 'low' ? 512 : 1024);
  if (doSim && !gpu && !P.resolution) R = Math.min(R, 384);                      // the CPU fallback: coarser, same steps
  if (!doSim) R = Math.min(R, 512);
  const ext = hp.size * (hp.island ? 1.2 : 1.0), x0 = -ext / 2, z0 = -ext / 2, c = ext / R, sea = hp.seaLevel;
  // 1. shape: sample the procedural ground at half resolution (it carries its own sub-texel detail at query time), upsample
  const Rs = doSim ? Math.max(128, R >> 1) : R, cs = ext / Rs, src = new Float32Array(Rs * Rs);
  let t0 = performance.now();
  for (let j = 0; j < Rs; j++) {
    const z = z0 + (j + 0.5) * cs;
    for (let i = 0; i < Rs; i++) src[j * Rs + i] = hp.heightAt(x0 + (i + 0.5) * cs, z);
    if (performance.now() - t0 > 30) { yield { p: 0.3 * (j + 1) / Rs, stage: 'shaping' }; t0 = performance.now(); }
  }
  const input = Rs === R ? src : upsample(src, Rs, R);
  yield { p: 0.32, stage: 'shaping' };
  // hardness: noisy, harder where the ground is already steep (cliffs and terrace risers survive), soft sand in the desert
  const bias = { canyon: 0.35, alpine: 0.15, mountains: 0.1, desert: -0.35, volcanic: 0.1 }[hp.base === 'island' ? hp.preset : hp.base] || 0;
  const sdk = toSeed(o.seed ?? 1) + 4242, hs = new Float32Array(Rs * Rs);      // at the shaping resolution, then upsampled: it only varies slowly
  for (let j = 0; j < Rs; j++) for (let i = 0; i < Rs; i++) {
    const gx = (src[j * Rs + Math.min(Rs - 1, i + 1)] - src[j * Rs + Math.max(0, i - 1)]) / (2 * cs), gz = (src[Math.min(Rs - 1, j + 1) * Rs + i] - src[Math.max(0, j - 1) * Rs + i]) / (2 * cs);
    hs[j * Rs + i] = clamp01(0.32 + bias + 0.4 * fbm(i / Rs * 11, j / Rs * 11, 3, sdk) + 0.55 * smooth(0.55, 1.5, Math.hypot(gx, gz)));
  }
  const hard = Rs === R ? hs : upsample(hs, Rs, R);
  // 2. erode
  let H = input, water = null, flow = null, sedm = null, mode = false;
  if (doSim) {
    const init = new Float32Array(R * R * 4);
    for (let k = 0; k < R * R; k++) { init[k * 4] = input[k]; init[k * 4 + 3] = hard[k]; }
    const gen = gpu ? erodeGPU(renderer, R, init, P, c, sea) : erodeCPU(R, init, P, c, sea);
    let r = gen.next();
    while (!r.done) { yield { p: 0.32 + 0.5 * r.value, stage: 'eroding' }; r = gen.next(); }
    const { state, vel } = r.value; H = new Float32Array(R * R); water = new Float32Array(R * R); flow = new Float32Array(R * R); sedm = new Float32Array(R * R);
    let ok = true;
    for (let k = 0; k < R * R; k++) { const h = state[k * 4]; if (!(h === h) || Math.abs(h) > 1e5) { ok = false; break; } H[k] = h; water[k] = state[k * 4 + 1]; sedm[k] = state[k * 4 + 2]; flow[k] = vel[k * 4 + 3]; }
    if (!ok) { H = input; water = flow = sedm = null; } else mode = gpu ? true : 'cpu';   // a broken float path never ruins the ground
  }
  yield { p: 0.84, stage: 'fields' };
  // 3. post passes
  const n = R * R;
  if (hp.island && o.keepLargestLand !== false) { // keep the largest landmass: other islets sink just under the surface
    const lab = new Int32Array(n).fill(-1), q = new Int32Array(n); let best = -1, bestN = 0, id = 0;
    for (let s0 = 0; s0 < n; s0++) {
      if (lab[s0] !== -1 || H[s0] <= sea) continue;
      let qh = 0, qt = 0; q[qt++] = s0; lab[s0] = id;
      while (qh < qt) { const k = q[qh++], x = k % R; for (let e = 0; e < 4; e++) { const m = e === 0 ? (x > 0 ? k - 1 : -1) : e === 1 ? (x < R - 1 ? k + 1 : -1) : e === 2 ? k - R : k + R; if (m >= 0 && m < n && lab[m] === -1 && H[m] > sea) { lab[m] = id; q[qt++] = m; } } }
      if (qt > bestN) { bestN = qt; best = id; } id++;
    }
    for (let k = 0; k < n; k++) if (lab[k] !== -1 && lab[k] !== best) H[k] = sea - 0.6 - Math.min(2, (H[k] - sea) * 0.1);
  }
  if (hp.island) { // seal basins: ground below the sea that the open sea cannot reach becomes a dry hollow, not a lake of sea plane
    const sea2 = new Uint8Array(n), q = new Int32Array(n); let qh = 0, qt = 0;
    for (let i = 0; i < R; i++) for (const k of [i, (R - 1) * R + i, i * R, i * R + R - 1]) if (!sea2[k] && H[k] < sea) { sea2[k] = 1; q[qt++] = k; }
    while (qh < qt) { const k = q[qh++], x = k % R; for (let e = 0; e < 4; e++) { const m = e === 0 ? (x > 0 ? k - 1 : -1) : e === 1 ? (x < R - 1 ? k + 1 : -1) : e === 2 ? k - R : k + R; if (m >= 0 && m < n && !sea2[m] && H[m] < sea) { sea2[m] = 1; q[qt++] = m; } } }
    for (let k = 0; k < n; k++) if (!sea2[k] && H[k] < sea + 0.25) H[k] = sea + 0.25 + (H[k] < sea ? 0 : (H[k] - sea) * 0.5);
    // smooth the coast: a few blur passes where the ground is near the sea and not a cliff
    const tmp = new Float32Array(H);
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 1; j < R - 1; j++) for (let i = 1; i < R - 1; i++) {
        const k = j * R + i, h = H[k], near = 1 - smooth(0.5, 3, Math.abs(h - sea)); if (near <= 0) { tmp[k] = h; continue; }
        const sl = Math.hypot(H[k + 1] - H[k - 1], H[k + R] - H[k - R]) / (2 * c), w = near * (1 - smooth(0.25, 0.7, sl)) * 0.6;
        tmp[k] = h + ((H[k - 1] + H[k + 1] + H[k - R] + H[k + R]) * 0.25 - h) * w;
      }
      H.set(tmp);
    }
  }
  yield { p: 0.9, stage: 'fields' };
  // 4. fields
  const delta = new Float32Array(n), slope = new Float32Array(n), curv = new Float32Array(n), wat = new Float32Array(n), sed = new Float32Array(n), grass = new Float32Array(n);
  let fMax = 1e-6;
  if (flow) { const sorted = Float32Array.from(flow.filter((v, k) => H[k] > sea && (k & 7) === 0)).sort(); fMax = Math.max(1e-6, sorted[Math.floor(sorted.length * 0.985)] || 1e-6); }
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const k = j * R + i, hl = H[j * R + Math.max(0, i - 1)], hr = H[j * R + Math.min(R - 1, i + 1)], hb = H[Math.max(0, j - 1) * R + i], ht = H[Math.min(R - 1, j + 1) * R + i];
    delta[k] = H[k] - input[k];
    slope[k] = Math.hypot(hr - hl, ht - hb) / (2 * c);
    curv[k] = Math.max(-1, Math.min(1, (4 * H[k] - hl - hr - hb - ht) / (c * c) * 6));     // + convex (ridges), - concave (valley floors)
    if (flow) { wat[k] = H[k] > sea ? clamp01(Math.sqrt(flow[k] / fMax)) : 0; sed[k] = H[k] > sea ? clamp01(Math.max(0, delta[k]) * 0.8 + sedm[k] * 4) : 0; }
    else { const f = hp.sample(x0 + (i + 0.5) * c, z0 + (j + 0.5) * c, {}).flow; wat[k] = clamp01(f * 1.2); sed[k] = clamp01(-curv[k] * 0.6) * (1 - smooth(0.05, 0.3, slope[k])); }
  }
  { // streams: where the drained area passes ~0.01 km2 the ground carries a channel (with or without the simulation)
    const acc = drainage(H, R, sea), cellA = c * c, dryK = hp.base === 'desert' ? 0.3 : 1, lo = Math.log2(6000 / cellA), hi = Math.log2(400000 / cellA);
    for (let k = 0; k < n; k++) if (H[k] > sea) wat[k] = Math.max(wat[k] * 0.6 * smooth(0.04, 0.2, slope[k]), dryK * clamp01((Math.log2(acc[k]) - lo) / (hi - lo)));
  }
  { // a soft blur so runoff lines read as channels, not single texels
    const tmp = new Float32Array(wat);
    for (let j = 1; j < R - 1; j++) for (let i = 1; i < R - 1; i++) { const k = j * R + i; tmp[k] = Math.max(wat[k], (wat[k] * 4 + wat[k - 1] + wat[k + 1] + wat[k - R] + wat[k + R]) / 8); }
    wat.set(tmp);
  }
  const land = new Uint8Array(n); for (let k = 0; k < n; k++) land[k] = H[k] > sea ? 1 : 0;
  const shore = chamfer(land, R, c); for (let k = 0; k < n; k++) if (!land[k]) shore[k] = -shore[k];
  const snow = Number.isFinite(hp.snowLine) ? hp.snowLine : 1e9;
  for (let k = 0; k < n; k++) {
    const above = H[k] - sea;
    grass[k] = clamp01((1 - smooth(0.35, 0.8, slope[k])) * smooth(4, 14, shore[k]) * (1 - 0.6 * wat[k]) * (0.75 - 0.5 * curv[k]) * (1 - smooth(snow - 10, snow + 10, H[k])) * (hp.base === 'desert' ? 0.08 : 1) * smooth(0.5, 2, above) * 1.3);
  }
  yield { p: 0.97, stage: 'fields' };
  return { R, x0, z0, ext, c, input: null, H, delta, slope, curvature: curv, water: wat, sediment: sed, shoreDistance: shore, grass, eroded: mode, hardness: hard };
}

// ---------------------------------------------------------------- the eroded heightfield: procedural ground + the baked erosion delta (+ flattened pads)
function erodedHeightfield(hp, B) {
  const { R, x0, z0, c, delta, water } = B;
  const fadeW = Math.max(4, R * 0.04);
  let FLOWX = 0;
  const pads = [], padCells = new Map(), PC = 64;
  const key = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);
  // bilinear of a grid field at (x, z) times the edge fade; 0 outside
  function grid(arr, x, z) {
    let u = (x - x0) / c - 0.5, v = (z - z0) / c - 0.5;
    if (u <= -0.5 || v <= -0.5 || u >= R - 0.5 || v >= R - 0.5) return 0;
    const e = Math.min(u + 0.5, v + 0.5, R - 0.5 - u, R - 0.5 - v), f = e >= fadeW ? 1 : smooth(0, fadeW, e);
    u = Math.min(R - 1.0001, Math.max(0, u)); v = Math.min(R - 1.0001, Math.max(0, v));
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * R + i;
    return f * ((arr[k] * (1 - fu) + arr[k + 1] * fu) * (1 - fv) + (arr[k + R] * (1 - fu) + arr[k + R + 1] * fu) * fv);
  }
  function applyPads(x, z, h) {
    const list = padCells.get(key(Math.floor(x / PC), Math.floor(z / PC))); if (!list) return h;
    for (const p of list) {
      const dx = x - p.x, dz = z - p.z, lx = dx * p.c + dz * p.s, lz = -dx * p.s + dz * p.c;
      const qx = Math.abs(lx) - p.hw, qz = Math.abs(lz) - p.hd;
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
      if (sd < p.blend && !(p.cut && h <= p.h)) h += (p.h - h) * (sd <= 0 ? 1 : 1 - smooth(0, p.blend, sd));   // cut: only lowers the ground (a floor carved into a slope, no fill)
    }
    return h;
  }
  const heightAt = (x, z) => {
    let h = hp.heightAt(x, z); let fl = hp._flow();
    h += grid(delta, x, z); if (water) fl = Math.max(fl, grid(water, x, z));
    if (pads.length) h = applyPads(x, z, h);
    FLOWX = fl; return h;
  };
  const moistureAt = (x, z) => { const h = heightAt(x, z); return hp._moistureFrom(x, z, h, FLOWX); };
  const normalAt = (x, z, out = new THREE.Vector3()) => {
    const e = 0.75; const hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
    return out.set(-hx, 2 * e, -hz).normalize();
  };
  const _n = new THREE.Vector3();
  const slopeAt = (x, z) => Math.acos(Math.min(1, normalAt(x, z, _n).y)) / (Math.PI / 2);
  const biomeAt = (x, z) => { const h = heightAt(x, z), m = hp._moistureFrom(x, z, h, FLOWX); return hp.classifyAt ? hp.classifyAt(x, z, h, slopeAt(x, z), m) : hp.classify(h, slopeAt(x, z), m); };
  const sample = (x, z, out = {}) => { out.height = heightAt(x, z); out.flow = FLOWX; out.moisture = hp._moistureFrom(x, z, out.height, FLOWX); return out; };
  // the baked ground (no sub-texel detail) inside the grid, the procedural macro outside: for the sea's depth map
  const macro = (x, z) => { const u = (x - x0) / c, v = (z - z0) / c; if (u < 1 || v < 1 || u > R - 2 || v > R - 2) return hp._macro(x, z); return gridH(x, z); };
  const gridH = (x, z) => { let u = Math.min(R - 1.0001, Math.max(0, (x - x0) / c - 0.5)), v = Math.min(R - 1.0001, Math.max(0, (z - z0) / c - 0.5)); const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * R + i, H = B.H;
    return (H[k] * (1 - fu) + H[k + 1] * fu) * (1 - fv) + (H[k + R] * (1 - fu) + H[k + R + 1] * fu) * fv; };
  function addPad(x, z, w, d, angle, blend, h, cut = false) {
    const hw = w / 2, hd = d / 2, cA = Math.cos(angle), sA = Math.sin(angle);
    if (h === undefined) { let s = 0, nS = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const lx = i / 2 * hw, lz = j / 2 * hd; s += heightAt(x + lx * cA - lz * sA, z + lx * sA + lz * cA); nS++; } h = s / nS; }
    const p = { x, z, hw, hd, c: cA, s: sA, blend: Math.max(0.01, blend), h, cut }, r = Math.hypot(hw, hd) + p.blend;
    for (let iz = Math.floor((z - r) / PC); iz <= Math.floor((z + r) / PC); iz++) for (let ix = Math.floor((x - r) / PC); ix <= Math.floor((x + r) / PC); ix++) {
      const k = key(ix, iz); let l = padCells.get(k); if (!l) padCells.set(k, (l = [])); l.push(p);
    }
    pads.push(p); return { pad: p, radius: r };
  }
  return { heightAt, normalAt, slopeAt, moistureAt, biomeAt, sample, classify: hp.classify, size: hp.size, width: hp.width, depth: hp.depth, seaLevel: hp.seaLevel,
    snowLine: hp.snowLine, treeLine: hp.treeLine, minHeight: hp.minHeight, maxHeight: hp.maxHeight, preset: hp.preset, base: hp.base, volcano: hp.volcano,
    _macro: macro, _moistureFrom: hp._moistureFrom, _flow: () => FLOWX, _grid: grid, _addPad: addPad, _pads: pads, procedural: hp, regions: hp.regions || null, regionWeights: hp.regionWeights || null };
}

// ---------------------------------------------------------------- GPU passes shared by the detail textures and the horizon
function gpuPass(renderer) {
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri); quad.frustumCulled = false; const sc = new THREE.Scene(); sc.add(quad); const cam = new THREE.Camera();
  return {
    run(material, target) {
      const prev = renderer.getRenderTarget(), sm = renderer.shadowMap.autoUpdate, xr = renderer.xr && renderer.xr.enabled;
      renderer.shadowMap.autoUpdate = false; if (renderer.xr) renderer.xr.enabled = false;
      quad.material = material; renderer.setRenderTarget(target); renderer.render(sc, cam);
      renderer.setRenderTarget(prev); renderer.shadowMap.autoUpdate = sm; if (renderer.xr) renderer.xr.enabled = xr;
    },
    dispose() { tri.dispose(); },
  };
}
const raw = (fs, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FS_VERT, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });

// 512^2 tileable detail: R rock (strata, blocks, cracks), G ground clumps, B macro variation, A pebbles; and two gradient maps (anisotropic, mipmapped)
const DETAIL_FS = /* glsl */`precision highp float; uniform float uSeed; uniform int uMode; uniform sampler2D tSrc; out vec4 fragColor;
float hp(vec2 i, vec2 per, float s) { i = mod(i, per); return fract(sin(dot(i, vec2(127.1, 311.7)) + s * 17.13) * 43758.5453); }
float vn(vec2 x, vec2 per, float s) { vec2 i = floor(x), f = fract(x); vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hp(i, per, s), hp(i + vec2(1, 0), per, s), u.x), mix(hp(i + vec2(0, 1), per, s), hp(i + vec2(1, 1), per, s), u.x), u.y) * 2.0 - 1.0; }
float pfbm(vec2 uv, vec2 per, int oct, float s) { float r = 0.0, a = 0.5; for (int i = 0; i < 8; i++) { if (i >= oct) break; r += a * vn(uv * per, per, s + float(i)); per *= 2.0; a *= 0.5; } return r; }
vec2 vor(vec2 uv, float n, float s) { vec2 x = uv * n, i = floor(x), f = fract(x); float f1 = 8.0, f2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) { vec2 g = vec2(k, j), cc = mod(i + g, n); vec2 o = vec2(hp(cc, vec2(n), s), hp(cc, vec2(n), s + 7.0)) * 0.8 + 0.1;
    float d = length(g + o - f); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; } return vec2(f1, f2); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec2 uv = (vec2(p) + 0.5) / 512.0;
  if (uMode == 0) {
    float layers = pfbm(vec2(uv.x, uv.y + 0.08 * pfbm(uv, vec2(4.0), 2, uSeed + 3.0)), vec2(2.0, 24.0), 4, uSeed + 1.0);
    float blocks = pfbm(uv, vec2(6.0), 5, uSeed + 2.0);
    float crack = pow(max(0.0, 1.0 - abs(pfbm(uv, vec2(5.0), 3, uSeed + 4.0))), 10.0) + 0.6 * pow(max(0.0, 1.0 - abs(pfbm(uv, vec2(13.0), 2, uSeed + 5.0))), 14.0);
    vec2 bv = vor(uv + 0.02 * vec2(pfbm(uv, vec2(8.0), 2, uSeed + 6.0)), 9.0, uSeed + 8.0);
    float rock = 0.55 + 0.45 * layers + 0.5 * blocks - 0.4 * crack - 0.25 * (1.0 - smoothstep(0.0, 0.08, bv.y - bv.x));
    float ground = 0.5 + 0.6 * pfbm(uv, vec2(16.0), 4, uSeed + 11.0) + 0.25 * pfbm(uv, vec2(64.0), 2, uSeed + 12.0);
    float mac = 0.5 + 0.65 * pfbm(uv, vec2(4.0), 6, uSeed + 31.0);
    vec2 pv = vor(uv, 40.0, uSeed + 21.0), pv2 = vor(uv + 0.37, 96.0, uSeed + 23.0);
    float peb = sqrt(clamp((pv.y - pv.x) * 2.6, 0.0, 1.0)) * (0.75 + 0.25 * hp(floor(uv * 40.0), vec2(40.0), uSeed + 2.0)) * 0.7 + 0.3 * sqrt(clamp((pv2.y - pv2.x) * 2.6, 0.0, 1.0));
    fragColor = clamp(vec4(rock, ground, mac, peb), 0.0, 1.0);
  } else {
    vec4 l = texelFetch(tSrc, ivec2(mod(vec2(p + ivec2(-1, 0)), 512.0)), 0), r = texelFetch(tSrc, ivec2(mod(vec2(p + ivec2(1, 0)), 512.0)), 0);
    vec4 b = texelFetch(tSrc, ivec2(mod(vec2(p + ivec2(0, -1)), 512.0)), 0), t = texelFetch(tSrc, ivec2(mod(vec2(p + ivec2(0, 1)), 512.0)), 0);
    vec4 gx = r - l, gy = t - b;
    fragColor = uMode == 1 ? clamp(0.5 + vec4(gx.r, gy.r, gx.g, gy.g) * vec4(5.0, 5.0, 4.0, 4.0), 0.0, 1.0) : clamp(0.5 + vec4(gx.a, gy.a, gx.b, gy.b) * vec4(4.0, 4.0, 6.0, 6.0), 0.0, 1.0);
  }
}`;
function makeDetailTextures(renderer, seed) {
  const pass = gpuPass(renderer), aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 8);
  const mk = () => { const t = new THREE.WebGLRenderTarget(512, 512, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping; t.texture.anisotropy = aniso; return t; };
  const d = mk(), n = mk(), p = mk();
  const U = { uSeed: { value: (seed % 997) + 0.5 }, uMode: { value: 0 }, tSrc: { value: null } }, m = raw(DETAIL_FS, U);
  pass.run(m, d); U.tSrc.value = d.texture; U.uMode.value = 1; pass.run(m, n); U.uMode.value = 2; pass.run(m, p);
  m.dispose(); pass.dispose();
  return { detail: d.texture, detailN: n.texture, detailP: p.texture, dispose() { d.dispose(); n.dispose(); p.dispose(); } };
}

// horizon shadows: from every texel march toward the sun over the baked heights (56 steps, each 7.5% longer), keep the tightest clearance as a soft penumbra
const HORIZON_FS = /* glsl */`precision highp float; uniform sampler2D tH; uniform vec3 uL; uniform float uExt, uCell; uniform vec2 uRes; out vec4 fragColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  if (uL.y <= -0.02) { fragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float lh = length(uL.xz); vec2 dir = lh > 1e-5 ? uL.xz / lh : vec2(1.0, 0.0); float tanE = max(uL.y, 0.0) / max(lh, 1e-5);
  float h0 = texture(tH, uv).r + 0.6 + uCell * 0.35, t = uCell * 1.2, vis = 1.0;
  for (int i = 0; i < 56; i++) {
    vec2 q = uv + dir * (t / uExt);
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) break;
    float d = h0 + t * tanE - texture(tH, q).r;
    vis = min(vis, 0.5 + d / (t * 0.045));
    if (vis <= 0.0) break;
    t *= 1.075;
  }
  float v = clamp(vis, 0.0, 1.0); fragColor = vec4(v * v * (3.0 - 2.0 * v), 0.0, 0.0, 1.0);
}`;

// ---------------------------------------------------------------- terrain material
const TERRAIN_VERT_HEAD = /* glsl */`
attribute vec2 lensTerrainData;
varying vec3 vLtPos; varying vec3 vLtN; varying vec2 vLtData;`;
// the drawn snow fades in over a band around the snow line, moved up and down by large-scale noise and grain: ground needs to be SNOW_SURE metres above the snow line
// before every pixel of it is snow (flat or hollow ground; a ridge needs more). biomeAt() cuts at the line itself, so a page that wants ground white puts the line this far under it.
const SNOW_BLEND = { band: 18, macro: 70, grain: 24 };
export const SNOW_SURE = SNOW_BLEND.band + SNOW_BLEND.macro / 2 + SNOW_BLEND.grain / 2;
const TERRAIN_VERT_BODY = /* glsl */`
vLtPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vLtN = normalize(mat3(modelMatrix) * objectNormal); vLtData = lensTerrainData;`;
const TERRAIN_FRAG_HEAD = /* glsl */`
uniform sampler2D ltTDetail; uniform sampler2D ltTDetailN; uniform sampler2D ltTDetailP;
uniform sampler2D ltTNormalTex; uniform sampler2D ltTFieldTex; uniform sampler2D ltTHorizonTex; uniform sampler2D ltTWet;
uniform vec4 ltURect; uniform vec4 ltUWetRect; uniform float ltUHasBake, ltUHasHorizon, ltUHasWet, ltUNearB;
uniform float ltUSea; uniform float ltUSnow; uniform float ltUTree; uniform float ltUTime; uniform float ltUSwash; uniform float ltUDesert; uniform float ltUFarm; uniform float ltUAerial;
uniform vec3 ltUSunDir; uniform vec3 ltUSunCol; uniform vec3 ltUHazeCol; uniform vec2 ltUWind; uniform vec4 ltULava;
uniform vec3 ltBSand; uniform vec3 ltBGrass; uniform vec3 ltBDry; uniform vec3 ltBForest; uniform vec3 ltBRock; uniform vec3 ltBRock2; uniform vec3 ltBSnow; uniform vec3 ltBScree; uniform vec3 ltBSilt;
uniform sampler2D ltTRegion; uniform float ltUNReg; uniform vec3 ltRPal[36]; uniform vec4 ltRSnow; uniform vec4 ltRTree; uniform vec4 ltRDesert;
vec3 ltPalMix(vec3 b, int k, vec4 rw, float wb) { return b * wb + ltRPal[k] * rw.x + ltRPal[9 + k] * rw.y + ltRPal[18 + k] * rw.z + ltRPal[27 + k] * rw.w; }
varying vec3 vLtPos; varying vec3 vLtN; varying vec2 vLtData;
float ltTSunVis = 1.0; float ltTCaust = 1.0;
uniform float ltUCanopy, ltUCanopyNear, ltUCanopyMoist;
vec4 ltTTri(sampler2D t, vec3 p, vec3 w, float s) { return texture2D(t, p.zy * s) * w.x + texture2D(t, p.xz * s) * w.y + texture2D(t, p.xy * s) * w.z; }
vec3 ltTTriG(sampler2D t, vec3 p, vec3 w, float s) {
  vec2 gx = texture2D(t, p.zy * s).xy * 2.0 - 1.0, gy = texture2D(t, p.xz * s).xy * 2.0 - 1.0, gz = texture2D(t, p.xy * s).xy * 2.0 - 1.0;
  return w.x * vec3(0.0, gx.y, gx.x) + w.y * vec3(gy.x, 0.0, gy.y) + w.z * vec3(gz.x, gz.y, 0.0); }
float ltTHash(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
// glinting facets: tiny random mirrors that flash when they bisect the view and the sun
float ltTGlint(vec3 p, float dist, float f) {
  vec2 g = p.xz * f; vec2 c = floor(g); vec2 fr = fract(g) - 0.5;
  float h1 = ltTHash(c), h2 = ltTHash(c + 31.7);
  vec3 fn = normalize(vec3((h1 - 0.5) * 1.5, 1.0, (h2 - 0.5) * 1.5));
  vec3 hv = normalize(normalize(cameraPosition - p + vec3(0.0, 1e-4, 0.0)) + ltUSunDir + vec3(0.0, 1e-4, 0.0));
  return pow(max(dot(fn, hv), 0.0), 700.0) * smoothstep(0.42, 0.1, length(fr)) * (1.0 - smoothstep(3.0, 32.0, dist)) * step(0.0, ltUSunDir.y) * step(0.5, h1 * 0.3 + h2 * 0.7);
}
// Oren-Nayar (Fujii form): rough ground lights flatter and throws light back toward the sun
float ltTOrenNayar(vec3 L, vec3 N, vec3 V, float r) {
  float s2 = r * r * 0.55; float A = 1.0 - 0.5 * s2 / (s2 + 0.33), B = 0.45 * s2 / (s2 + 0.09);
  float NL = max(dot(N, L), 0.0), NV = max(dot(N, V), 1e-3); float s = dot(L, V) - NL * NV; float t = s > 0.0 ? max(max(NL, NV), 1e-3) : 1.0;
  return max(0.0, A + B * s / t);
}
// sunlight focused by the waves on the sea floor
float ltTCaustic(vec2 p, float t) {
  vec2 q = p * 0.42; vec2 i = q; float c = 1.0;
  for (int n = 0; n < 4; n++) { float tt = t * 0.6 * (1.0 - (3.5 / float(n + 1))); i = q + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    vec2 sc = vec2(sin(i.x + tt), cos(i.y + tt)); sc = sign(sc + 1e-6) * max(abs(sc), vec2(1e-3));
    c += 1.0 / max(length(q * 0.005 / sc), 1e-3); }
  c /= 4.0; c = 1.17 - pow(max(c, 0.0), 1.4); float r = pow(abs(c), 8.0); return isnan(r) ? 0.0 : clamp(r, 0.0, 6.0);
}`;
const TERRAIN_FRAG_ALBEDO = /* glsl */`
vec3 ltTP = vLtPos; vec3 ltTNg = normalize(vLtN);
float ltTDist = length(cameraPosition - ltTP);
vec2 ltTUV = (ltTP.xz - ltURect.xy) / ltURect.zw;
vec3 ltCSand = ltBSand, ltCGrass = ltBGrass, ltCDry = ltBDry, ltCForest = ltBForest, ltCRock = ltBRock, ltCRock2 = ltBRock2, ltCSnow = ltBSnow, ltCScree = ltBScree, ltCSilt = ltBSilt;
float ltSnowL = ltUSnow, ltTreeL = ltUTree, ltDesert = ltUDesert;
if (ltUNReg > 0.5) {   // regions: this ground's palette, snow line, tree line and sand from the landscapes under it
  vec4 rw = texture2D(ltTRegion, clamp(ltTUV, 0.0, 1.0)); float wb = max(0.0, 1.0 - rw.x - rw.y - rw.z - rw.w);
  ltCSand = ltPalMix(ltBSand, 0, rw, wb); ltCGrass = ltPalMix(ltBGrass, 1, rw, wb); ltCDry = ltPalMix(ltBDry, 2, rw, wb); ltCForest = ltPalMix(ltBForest, 3, rw, wb);
  ltCRock = ltPalMix(ltBRock, 4, rw, wb); ltCRock2 = ltPalMix(ltBRock2, 5, rw, wb); ltCSnow = ltPalMix(ltBSnow, 6, rw, wb); ltCScree = ltPalMix(ltBScree, 7, rw, wb); ltCSilt = ltPalMix(ltBSilt, 8, rw, wb);
  for (int i = 0; i < 4; i++) { float k = smoothstep(0.0, 0.35, rw[i]); if (ltRSnow[i] < ltSnowL) ltSnowL = mix(ltSnowL, ltRSnow[i], k); if (ltRTree[i] < ltTreeL) ltTreeL = mix(ltTreeL, ltRTree[i], k); }   // the climate's lines (terrain.js linesAt)
  ltDesert = ltUDesert * wb + dot(ltRDesert, rw);
}
vec2 ltTE2 = min(ltTUV, 1.0 - ltTUV);
float ltTEdge = ltUHasBake * smoothstep(0.0, 0.02, min(ltTE2.x, ltTE2.y));
vec4 ltTNM = texture2D(ltTNormalTex, ltTUV);
vec4 ltTF = texture2D(ltTFieldTex, ltTUV);
vec3 ltTNb = vec3(ltTNM.r * 2.0 - 1.0, 0.0, ltTNM.g * 2.0 - 1.0); ltTNb.y = sqrt(max(0.02, 1.0 - dot(ltTNb.xz, ltTNb.xz)));
vec3 ltTN = normalize(mix(ltTNg, ltTNb, ltTEdge * smoothstep(ltUNearB, ltUNearB * 3.0, ltTDist)));   // far away the baked eroded normal carries detail the mesh lacks
float ltTCurv = (ltTNM.b * 2.0 - 1.0) * ltTEdge;
float ltTWaterM = ltTF.r * ltTEdge, ltTSedM = ltTF.g * ltTEdge;
float ltTH = ltTP.y - ltUSea;
float ltTShore = mix(ltTH * 10.0, (ltTF.b - 0.5) * 512.0, ltTEdge);
ltTSunVis = mix(1.0, texture2D(ltTHorizonTex, ltTUV).r, ltTEdge * ltUHasHorizon);
float ltTMac = texture2D(ltTDetail, ltTP.xz * 0.0011).b;
float ltTMac2 = texture2D(ltTDetail, ltTP.xz * 0.00027 + 0.37).b;
vec2 ltTRot = mat2(0.8, -0.6, 0.6, 0.8) * ltTP.xz;
vec4 ltTG = mix(texture2D(ltTDetail, ltTP.xz * 0.19), texture2D(ltTDetail, ltTRot * 0.071 + 0.3), 0.5);
vec4 ltTG2 = texture2D(ltTDetail, ltTRot * 0.017 + 0.5);
float ltTFar = smoothstep(80.0, 700.0, ltTDist);
ltTG = mix(ltTG, vec4(0.5), ltTFar * 0.7);
vec3 ltTBW = pow(abs(ltTN), vec3(4.0)); ltTBW /= (ltTBW.x + ltTBW.y + ltTBW.z);
vec4 ltTR = ltTTri(ltTDetail, ltTP, ltTBW, 0.028), ltTR2 = ltTTri(ltTDetail, ltTP, ltTBW, 0.028 * 4.7);
float ltRockH = ltTR.r * 0.6 + ltTR2.r * 0.4;
float ltTSlope = 1.0 - ltTN.y;
float ltTMoist = clamp(vLtData.x + ltTWaterM * 0.4, 0.0, 1.0);
float ltTNz = ltTG2.r - 0.5;
// ---- layer weights: slope, curvature, height, tree line, runoff and sediment masks
float ltWSand = 1.0 - smoothstep(1.2, 3.4, ltTH + ltTNz * 2.5 + ltTSlope * 14.0 + smoothstep(30.0, 70.0, ltTShore) * 2.5);
ltWSand = max(ltWSand * (1.0 - ltDesert), ltDesert * (1.0 - smoothstep(0.26, 0.4, ltTSlope + (ltRockH - 0.5) * 0.1)));
float ltWRock = smoothstep(0.2, 0.32, ltTSlope + (ltRockH - 0.5) * 0.14 + (ltTMac - 0.5) * 0.05 + ltTCurv * 0.06);
float ltWScree = (1.0 - ltWRock) * (1.0 - ltWSand) * clamp(smoothstep(0.12, 0.22, ltTSlope + (ltTG.a - 0.5) * 0.1) * 0.7 + ltTSedM * smoothstep(0.03, 0.12, ltTSlope) * 1.5, 0.0, 1.0);
float ltWSnow = smoothstep(ltSnowL - ${SNOW_BLEND.band}.0, ltSnowL + ${SNOW_BLEND.band}.0, ltTP.y + (ltTMac - 0.5) * ${SNOW_BLEND.macro}.0 + (ltTG2.r - 0.5) * ${SNOW_BLEND.grain}.0 - ltTCurv * 25.0) * (1.0 - smoothstep(0.3, 0.46, ltTSlope + (ltRockH - 0.5) * 0.1));
float ltWForest = smoothstep(0.45, 0.62, ltTMoist + (ltTMac2 - 0.5) * 0.3 + (ltTG2.a - 0.5) * 0.35 - ltTCurv * 0.25) * (1.0 - smoothstep(ltTreeL - 30.0, ltTreeL + 5.0, ltTP.y + (ltTMac - 0.5) * 50.0));
float ltWHigh = smoothstep(ltTreeL - 20.0, ltTreeL + 25.0, ltTP.y + (ltTMac - 0.5) * 60.0);
float ltWChan = smoothstep(0.35, 0.9, ltTWaterM + (ltTG.a - 0.5) * 0.2) * (1.0 - ltWRock) * (1.0 - ltWSand * 0.6);
float ltWSilt = smoothstep(0.2, 0.75, ltTSedM + (ltTG2.a - 0.5) * 0.2) * (1.0 - smoothstep(0.06, 0.16, ltTSlope)) * (1.0 - ltWChan * 0.5);
float ltWDry = smoothstep(0.3, 0.85, ltTMac + (0.5 - ltTMoist) * 0.7 + ltTCurv * 0.8 + (ltTG2.a - 0.5) * 0.3 - ltTWaterM * 0.8);
// ltWet sand: the swash band (the waves run up and the sand dries behind them), or the sea's own wetness map
float ltTSw = ltUSwash * (0.7 + 0.3 * sin(ltUTime * 0.6 + ltTShore * 0.21 + ltTMac * 12.0));
float ltWet = 1.0 - smoothstep(ltTSw * 0.45, ltTSw + 0.45, ltTH + (ltTG.g - 0.5) * 0.25);
if (ltUHasWet > 0.5) { vec2 wuv = (ltTP.xz - ltUWetRect.xy) / ltUWetRect.zw; if (wuv.x > 0.0 && wuv.y > 0.0 && wuv.x < 1.0 && wuv.y < 1.0) ltWet = max(ltWet * 0.35, texture2D(ltTWet, wuv).r); }
ltWet = clamp(ltWet, 0.0, 1.0) * (1.0 - ltDesert);
// ---- layer colours
float ltSGlint = ltTGlint(ltTP, ltTDist, 70.0);
vec3 ltSandC = ltCSand * (0.86 + 0.28 * ltTG.g) * (0.92 + 0.16 * ltTG2.r);
ltSandC = mix(ltSandC, ltSandC * vec3(0.5, 0.48, 0.46), ltWet) + vec3(0.9, 0.85, 0.75) * ltSGlint * (1.0 - ltWet * 0.6);
vec3 ltGrassC = mix(ltCGrass, ltCDry, ltWDry);
ltGrassC *= (0.66 + 0.55 * ltTG.g) * (0.82 + 0.36 * ltTG2.r);
ltGrassC = mix(ltGrassC, ltCGrass * vec3(0.78, 1.0, 0.72) * (0.7 + 0.5 * ltTG.g), smoothstep(0.1, 0.6, ltTWaterM) * 0.45);
vec3 ltForestC = mix(ltCForest, ltCForest * vec3(1.45, 1.1, 0.75), smoothstep(0.35, 0.75, ltTG.a)) * (0.7 + 0.6 * ltTG.g);
float ltStrata = 0.5 + 0.5 * sin(ltTP.y * 0.21 + ltTMac * 7.0 + ltRockH * 1.5);
float ltStrata2 = 0.5 + 0.5 * sin(ltTP.y * 1.37 + ltRockH * 4.0);
vec3 ltRockC = mix(ltCRock, ltCRock2, smoothstep(0.2, 0.8, ltStrata * 0.7 + (ltTMac2 - 0.5) * 0.8 + 0.1)) * (0.5 + 0.62 * ltRockH) * (0.88 + 0.24 * ltStrata2);
float ltPeb = mix(texture2D(ltTDetail, ltTP.xz * 0.9).a, 0.5, smoothstep(10.0, 60.0, ltTDist));
vec3 ltScreeC = ltCScree * (0.62 + 0.7 * ltPeb) * (0.85 + 0.3 * ltTG2.r);
vec3 ltSiltC = ltCSilt * (0.85 + 0.3 * ltTG.g);
vec3 ltChanC = mix(ltCScree * 0.7, ltSiltC * 0.75, 0.45) * (0.55 + 0.6 * ltPeb);
vec3 ltSnowC = mix(ltCSnow * vec3(0.76, 0.84, 0.96), ltCSnow, smoothstep(0.25, 0.78, ltTG.g * 0.65 + ltTG2.r * 0.35));
float ltNGlint = ltTGlint(ltTP, ltTDist, 56.0);
ltSnowC += vec3(0.42, 0.48, 0.56) * ltNGlint;
vec3 ltTCol = mix(ltGrassC, ltForestC, ltWForest);
ltTCol = mix(ltTCol, ltSiltC, ltWSilt * 0.7);
ltTCol = mix(ltTCol, mix(ltRockC, ltGrassC * 0.8, 0.35) * 0.9, ltWHigh * (1.0 - ltWForest * 0.5) * 0.6);
ltTCol = mix(ltTCol, ltScreeC, ltWScree);
ltTCol = mix(ltTCol, ltChanC, ltWChan * 0.8);
ltTCol = mix(ltTCol, ltSandC, ltWSand);
ltTCol = mix(ltTCol, ltRockC, ltWRock);
ltTCol = mix(ltTCol, ltSnowC, ltWSnow);
float ltFarmRows = 0.0; vec2 ltFarmDir = vec2(1.0, 0.0);
if (ltUFarm > 0.5) { // farm fields: parcels on a turned grid, crop rows, hedgerows on the boundaries
  vec2 fp = mat2(0.94, -0.34, 0.34, 0.94) * ltTP.xz; vec2 csz = vec2(150.0, 100.0);
  fp.x += ltTHash(vec2(floor(fp.y / csz.y), 7.0)) * csz.x;
  vec2 ci = floor(fp / csz), fl = fract(fp / csz); float h1 = ltTHash(ci), h2 = ltTHash(ci + 17.3);
  if (h2 > 0.6) { ci.x += step(0.5, fl.x) * 0.5; fl.x = fract(fl.x * 2.0); csz.x *= 0.5; h1 = ltTHash(ci + 3.1); }
  vec2 em = min(fl, 1.0 - fl) * csz; float hedge = 1.0 - smoothstep(1.2, 3.2, min(em.x, em.y) + (ltTG.g - 0.5) * 1.6);
  float dirY = step(0.5, h2); float rc = mix(fp.x, fp.y, dirY); ltFarmDir = mix(vec2(0.94, 0.34), vec2(-0.34, 0.94), dirY);
  float fade = 1.0 - smoothstep(30.0, 160.0, ltTDist); float rows = mix(0.5, 0.5 + 0.5 * sin(rc * 7.39), fade);
  vec3 fc = h1 < 0.25 ? vec3(0.36, 0.25, 0.07) * (0.85 + 0.3 * rows) : h1 < 0.45 ? vec3(0.06, 0.11, 0.025) * (0.6 + 0.7 * rows) : h1 < 0.6 ? vec3(0.085, 0.055, 0.032) * (0.7 + 0.5 * rows) : h1 < 0.8 ? ltGrassC * 1.05 : vec3(0.27, 0.22, 0.09) * (0.85 + 0.25 * rows);
  fc *= 0.85 + 0.3 * ltTG.g;
  float ltWFarm = (1.0 - smoothstep(0.05, 0.11, ltTSlope)) * smoothstep(2.5, 5.0, ltTH) * (1.0 - ltWChan) * (1.0 - ltWRock);
  fc = mix(fc, ltCForest * 0.9 * (0.7 + 0.5 * ltTG.a), hedge);
  ltTCol = mix(ltTCol, fc, ltWFarm); ltFarmRows = ltWFarm * (1.0 - hedge) * fade * step(h1, 0.6) * cos(rc * 7.39);
}
ltTCol *= 1.0 - 0.25 * smoothstep(0.1, 0.7, max(vLtData.y, ltTWaterM)) * (1.0 - ltWSnow) * (1.0 - ltWSand);
float ltCanopy = ltUCanopy * smoothstep(ltUCanopyNear, ltUCanopyNear * 1.6, ltTDist) * (1.0 - ltWRock) * (1.0 - ltWSand) * (1.0 - ltWSnow) * (1.0 - ltWScree * 0.7)
  * smoothstep(ltUCanopyMoist, ltUCanopyMoist + 0.12, ltTMoist + (ltTMac2 - 0.5) * 0.25) * (1.0 - smoothstep(ltTreeL - 30.0, ltTreeL, ltTP.y)) * smoothstep(1.5, 4.0, ltTH);
float ltCrown = texture2D(ltTDetail, ltTP.xz * 0.0042).a, ltCrown2 = texture2D(ltTDetail, ltTP.xz * 0.0019 + 0.31).a;
vec3 ltCanopyC = ltCForest * mix(vec3(0.55, 0.6, 0.5), vec3(1.25, 1.2, 0.95), smoothstep(0.25, 0.85, ltCrown * 0.7 + ltCrown2 * 0.3)) * (0.85 + 0.3 * ltTMac);
ltTCol = mix(ltTCol, ltCanopyC, ltCanopy);
// under the sea: red goes first, caustics dance where it is shallow
float ltTDepthW = max(0.0, -ltTH);
ltTCol *= mix(vec3(1.0), exp(-ltTDepthW * vec3(0.38, 0.11, 0.07)), smoothstep(0.0, 0.4, ltTDepthW));
if (ltTDepthW > 0.02 && ltTDepthW < 30.0) ltTCaust = 1.0 + ltTCaustic(ltTP.xz, ltUTime) * 2.4 * smoothstep(0.05, 0.6, ltTDepthW) * exp(-ltTDepthW * 0.12);
vec3 ltTLavaE = vec3(0.0);
if (ltULava.z > 0.0) { float ld = length(ltTP.xz - ltULava.xy); float lg = (1.0 - smoothstep(ltULava.z * 0.45, ltULava.z, ld)) * (1.0 - smoothstep(ltULava.w + 1.0, ltULava.w + 14.0, ltTP.y));
  ltTLavaE = vec3(3.2, 0.75, 0.12) * lg * (0.25 + pow(max(0.0, 1.0 - abs(ltTR.r * 2.0 - 1.0)), 5.0) * 2.5); ltTCol = mix(ltTCol, vec3(0.03, 0.02, 0.02), lg * 0.8); }
if (any(isnan(ltTCol))) ltTCol = vec3(0.2);
diffuseColor.rgb = ltTCol;
float ltTRough = mix(0.9, 0.97, ltWForest);
ltTRough = mix(ltTRough, mix(0.93, 0.3, ltWet) - ltSGlint * 0.5, ltWSand);
ltTRough = mix(ltTRough, 0.82 + 0.14 * ltRockH, ltWRock);
ltTRough = mix(ltTRough, 0.62, ltWChan * 0.6);
ltTRough = mix(ltTRough, 0.56 - ltNGlint * 0.44, ltWSnow);
float ltTAO = mix(mix(0.55 + 0.6 * ltTG.g, 0.45 + 0.7 * ltRockH, ltWRock), 1.0, ltWSnow * 0.7 + ltTFar * 0.6) * (1.0 - 0.3 * smoothstep(0.1, 0.8, vLtData.y));
ltTAO *= 1.0 - 0.35 * smoothstep(0.0, 0.6, -ltTCurv);
ltTAO = clamp(ltTAO, 0.25, 1.0);`;
// ambient: the sky's blue fill plus light bounced off the land itself (warmer, greyer), and cavities darker
const TERRAIN_FRAG_AO = /* glsl */`
{ float l = dot(reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
  reflectedLight.indirectDiffuse = mix(vec3(l) * vec3(1.05, 1.0, 0.9), reflectedLight.indirectDiffuse, 0.5) * ltTAO * mix(0.82, 1.0, ltTSunVis); reflectedLight.indirectSpecular *= ltTAO * mix(0.6, 1.0, ltTSunVis); }`;
const TERRAIN_FRAG_NORMAL = /* glsl */`
{
  float ltFadeN = 1.0 - smoothstep(60.0, 420.0, ltTDist), ltFadeM = 1.0 - smoothstep(3.0, 28.0, ltTDist);
  mat2 ltTR2m = mat2(0.8, 0.6, -0.6, 0.8);
  vec2 gG = (texture2D(ltTDetailN, ltTP.xz * 0.19).zw * 2.0 - 1.0) + ltTR2m * (texture2D(ltTDetailN, ltTRot * 0.071 + 0.3).zw * 2.0 - 1.0) * 0.6;
  vec2 gG2 = ltTR2m * (texture2D(ltTDetailN, ltTRot * 0.017 + 0.5).zw * 2.0 - 1.0);
  vec2 gM = (texture2D(ltTDetailN, ltTP.xz * 0.83 + 0.21).zw * 2.0 - 1.0) * ltFadeM;
  vec3 gradG = vec3(gG.x + gM.x * 0.6, 0.0, gG.y + gM.y * 0.6) * ltFadeN * mix(mix(0.45, 0.7, ltWForest), 0.12, ltWSand) + vec3(gG2.x, 0.0, gG2.y) * 0.3 * (1.0 - ltWSand);
  vec3 gradR = ltTTriG(ltTDetailN, ltTP, ltTBW, 0.028) + ltTTriG(ltTDetailN, ltTP, ltTBW, 0.028 * 4.7) * 0.6 * ltFadeN + ltTTriG(ltTDetailN, ltTP, ltTBW, 0.028 * 19.0) * 0.45 * ltFadeM;
  vec2 gp = (texture2D(ltTDetailP, ltTP.xz * 0.9).xy * 2.0 - 1.0) * (1.0 - smoothstep(8.0, 50.0, ltTDist));
  vec3 gradP = vec3(gp.x, 0.0, gp.y) * 0.9 + gradG * 0.3;
  float rp = dot(ltTP.xz, ltUWind) * 6.2832 / mix(0.12, 0.6, ltUDesert) + (ltTG2.a - 0.5) * 9.0 + ltTG.b * 3.0;
  vec3 gradS = vec3(ltUWind.x, 0.0, ltUWind.y) * cos(rp) * (1.0 - smoothstep(6.0, 40.0, ltTDist)) * (1.0 - ltWet * 0.85) * 0.35 + vec3(gG.x, 0.0, gG.y) * 0.08;
  vec3 grad = mix(gradG, gradP, max(ltWScree, ltWChan) * 0.8);
  grad = mix(grad, gradS, ltWSand);
  grad = mix(grad, gradR * 1.1, max(ltWRock, ltWHigh * 0.4));
  grad *= 1.0 - ltWSnow * 0.75;
  grad += vec3(ltFarmDir.x, 0.0, ltFarmDir.y) * ltFarmRows * 0.35;
  vec2 gc = texture2D(ltTDetailP, ltTP.xz * 0.0042).xy * 2.0 - 1.0; grad = mix(grad, vec3(gc.x, 0.0, gc.y) * 1.4, ltCanopy * 0.8);
  grad -= ltTN * dot(ltTN, grad);
  vec3 nW = normalize(ltTN - grad); if (any(isnan(nW))) nW = ltTNg;
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`;
// aerial perspective before tone mapping: extinction redder far away, in-scatter of the sky's haze and the sun's forward glow, thicker in the low air
const TERRAIN_FRAG_AERIAL = /* glsl */`
#ifndef LENS_AP
{ vec3 ltTV = vLtPos - cameraPosition; float ltTL = length(ltTV); vec3 ltTD = ltTV / max(ltTL, 1e-3);
  float ltTHa = max(0.0, 0.5 * (vLtPos.y + cameraPosition.y) - ltUSea);
  vec3 ltTExt = exp(-ltTL * ltUAerial * 0.00011 * exp(-ltTHa / 650.0) * vec3(0.62, 0.86, 1.3));
  float ltTMu = max(dot(ltTD, ltUSunDir), 0.0);
  vec3 ltTIns = ltUHazeCol + ltUSunCol * (pow(ltTMu, 10.0) * 0.5 + 0.04);
  gl_FragColor.rgb = gl_FragColor.rgb * ltTExt + ltTIns * (1.0 - ltTExt); }
#endif
`;

const WATER_FRAG_HEAD = /* glsl */`
uniform sampler2D ltwTDepth; uniform sampler2D ltwTDetailN; uniform vec4 ltwUBake; uniform float ltwUSea; uniform float ltwUTime; uniform vec3 ltwUDeep; uniform vec3 ltwUShallow;
varying vec3 vLtwPos;`;
const WATER_FRAG_ALBEDO = /* glsl */`
vec2 ltwWUv = (vLtwPos.xz - ltwUBake.xy) / ltwUBake.zw;
float ltwInBake = step(0.0, ltwWUv.x) * step(ltwWUv.x, 1.0) * step(0.0, ltwWUv.y) * step(ltwWUv.y, 1.0);
float ltwGround = mix(ltwUSea - 80.0, texture2D(ltwTDepth, clamp(ltwWUv, 0.0, 1.0)).r, ltwInBake);
float ltwBt = 1.0 / 512.0; vec2 ltwCu = clamp(ltwWUv, 0.0, 1.0);
float ltwShoreSlope = length(vec2(texture2D(ltwTDepth, ltwCu + vec2(ltwBt, 0.0)).r - texture2D(ltwTDepth, ltwCu - vec2(ltwBt, 0.0)).r, texture2D(ltwTDepth, ltwCu + vec2(0.0, ltwBt)).r - texture2D(ltwTDepth, ltwCu - vec2(0.0, ltwBt)).r)) / (2.0 * ltwBt * ltwUBake.z) * ltwInBake;
float ltwSteep = smoothstep(0.12, 0.5, ltwShoreSlope);
float ltwDepth = max(ltwUSea - ltwGround, ltwSteep * 4.0);
float ltwWDist = length(cameraPosition - vLtwPos);
vec4 ltwWn1 = texture2D(ltwTDetailN, vLtwPos.xz * 0.011 + vec2(ltwUTime * 0.006, ltwUTime * 0.002));
float ltwFoamN = texture2D(ltwTDetailN, vLtwPos.xz * 0.09 + vec2(-ltwUTime * 0.01, ltwUTime * 0.013)).z;
vec3 ltwWCol = mix(ltwUShallow, ltwUDeep, 1.0 - exp(-ltwDepth * 0.16));
float ltwSurf = smoothstep(0.55, 1.0, sin(ltwDepth * 1.7 - ltwUTime * 1.3 + ltwWn1.x * 5.0) * 0.5 + 0.5) * (1.0 - smoothstep(0.5, 3.5, ltwDepth)) * (1.0 - smoothstep(0.04, 0.2, ltwShoreSlope)) * ltwInBake;
float ltwFoam = clamp((1.0 - smoothstep(0.03, 0.35 + ltwFoamN * 0.4, ltwDepth)) + ltwSurf * smoothstep(0.35, 0.65, ltwFoamN), 0.0, 1.0) * (1.0 - smoothstep(300.0, 1500.0, ltwWDist));
ltwWCol = mix(ltwWCol, vec3(0.85, 0.9, 0.92), ltwFoam * 0.85);
diffuseColor = vec4(ltwWCol, clamp(smoothstep(0.0, 3.5, ltwDepth) * 0.72 + 0.12 + ltwFoam * 0.8, 0.0, 1.0));`;
const WATER_FRAG_NORMAL = /* glsl */`
{
  float ltwFade = 1.0 - smoothstep(200.0, 2500.0, ltwWDist) * 0.8;
  vec4 a = texture2D(ltwTDetailN, vLtwPos.xz * 0.013 + vec2(ltwUTime * 0.008, ltwUTime * 0.003)) * 2.0 - 1.0;
  vec4 b = texture2D(ltwTDetailN, vLtwPos.xz * 0.041 + vec2(-ltwUTime * 0.012, ltwUTime * 0.017)) * 2.0 - 1.0;
  vec4 c = texture2D(ltwTDetailN, vLtwPos.zx * 0.15 + vec2(ltwUTime * 0.03, -ltwUTime * 0.021)) * 2.0 - 1.0;
  vec2 g = (a.zw * 0.55 + b.zw * 0.35 + c.wz * 0.25 * ltwFade) * ltwFade * 0.55;
  normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x, 1.0, -g.y)), 0.0)).xyz);
}`;

// ---------------------------------------------------------------- the renderer
function prepare(opts) {
  const o = { preset: 'island', size: 4000, seed: 1, seaLevel: 0, water: true, lodDistance: 1.6, chunkResolution: 32, minChunkSize: 32,
    shadows: true, buildBudgetMs: 4, buildPerFrame: 4, horizonShadows: true, aerial: 1, ...opts };
  if (o.erosion === undefined && (o.height || (o.heightfield && o.heightfield.custom))) o.erosion = 0;   // your own heights stay exactly yours
  if (o.erosion === undefined) o.erosion = 1;
  if (o.ocean && !('water' in opts)) o.water = false;                                                 // the ocean is the sea
  if (!o.renderer || !o.scene) throw new Error('createTerrain needs { renderer, scene }');
  const hp = o.heightfield ? (o.heightfield.procedural || o.heightfield) : createHeightfield(o);
  return { o, hp, gen: bakeTerrain(hp, o, o.renderer) };
}

/** Bake (erosion, fields) now, then build the first view. See the options at the top of this file. */
export function createTerrain(opts = {}) {
  const t0 = performance.now(); const { o, hp, gen } = prepare(opts);
  let r = gen.next(); while (!r.done) { if (o.onProgress) o.onProgress(r.value.p, r.value.stage); r = gen.next(); }
  const api = finish(o, hp, r.value, t0); api.forceView(o.camera || null);
  if (o.onProgress) o.onProgress(1, 'done');
  return api;
}

/** The same terrain, baked in slices so the page keeps painting its boot screen; resolves when the first view is built. */
export async function createTerrainAsync(opts = {}) {
  const t0 = performance.now(); const { o, hp, gen } = prepare(opts);
  const frame = () => new Promise((res) => { let done = false; const f = () => { if (!done) { done = true; res(); } }; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(f); setTimeout(f, 40); });
  let r = gen.next(), last = performance.now();
  while (!r.done) { if (o.onProgress) o.onProgress(r.value.p, r.value.stage); if (performance.now() - last > 24) { await frame(); last = performance.now(); } r = gen.next(); }
  const api = finish(o, hp, r.value, t0);
  if (o.onProgress) o.onProgress(0.98, 'building');
  await frame(); api.forceView(o.camera || null);
  if (o.onProgress) o.onProgress(1, 'done');
  return api;
}

function finish(o, hp, B, t0) {
  const { renderer, scene } = o;
  const hf = erodedHeightfield(hp, B);
  const sea = hf.seaLevel; const viewDistance = o.viewDistance ?? Math.max(6000, hf.size * 1.5);
  const palKey = hp.base === 'island' ? (hp.preset === 'tropical' ? 'island' : hp.preset) : hp.base;
  const C = { ...(PALETTES[palKey] || PALETTES.island), ...(o.colors || {}) };
  const tex = makeDetailTextures(renderer, toSeed(o.seed ?? 1) & 0xffff);

  // ---- baked textures from the grid
  const R = B.R, c = B.c, H = B.H, n = R * R;
  const hData = new Uint16Array(n); for (let k = 0; k < n; k++) hData[k] = THREE.DataUtils.toHalfFloat(H[k]);
  const dt = (data, fmt, type, mips) => { const t = new THREE.DataTexture(data, R, R, fmt, type); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.magFilter = THREE.LinearFilter;
    t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = !!mips; t.anisotropy = mips ? 8 : 1; t.needsUpdate = true; return t; };
  const heightTex = dt(hData, THREE.RedFormat, THREE.HalfFloatType, false);
  const nData = new Uint8Array(n * 4), fData = new Uint8Array(n * 4);
  const b8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  function fillTex(i0, j0, i1, j1) {
    for (let j = Math.max(0, j0); j < Math.min(R, j1); j++) for (let i = Math.max(0, i0); i < Math.min(R, i1); i++) {
      const k = j * R + i, hl = H[j * R + Math.max(0, i - 1)], hr = H[j * R + Math.min(R - 1, i + 1)], hb = H[Math.max(0, j - 1) * R + i], ht = H[Math.min(R - 1, j + 1) * R + i];
      const nx = -(hr - hl) / (2 * c), nz = -(ht - hb) / (2 * c), l = Math.hypot(nx, 1, nz);
      nData[k * 4] = b8(nx / l * 0.5 + 0.5); nData[k * 4 + 1] = b8(nz / l * 0.5 + 0.5); nData[k * 4 + 2] = b8(B.curvature[k] * 0.5 + 0.5); nData[k * 4 + 3] = b8(B.slope[k] * 0.5);
      fData[k * 4] = b8(B.water[k]); fData[k * 4 + 1] = b8(B.sediment[k]); fData[k * 4 + 2] = b8(0.5 + B.shoreDistance[k] / 512); fData[k * 4 + 3] = b8(B.grass[k]);
    }
  }
  fillTex(0, 0, R, R);
  const normalTex = dt(nData, THREE.RGBAFormat, THREE.UnsignedByteType, true), fieldTex = dt(fData, THREE.RGBAFormat, THREE.UnsignedByteType, true);
  const rect = new THREE.Vector4(B.x0, B.z0, B.ext, B.ext);
  const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;

  // ---- horizon shadows
  const RH = Math.min(R, 1024), useHorizon = o.horizonShadows !== false;
  const horizonRT = useHorizon ? new THREE.WebGLRenderTarget(RH, RH, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false }) : null;
  const HU = { tH: { value: heightTex }, uL: { value: new THREE.Vector3(0, 1, 0) }, uExt: { value: B.ext }, uCell: { value: c }, uRes: { value: new THREE.Vector2(RH, RH) } };
  const horizonMat = useHorizon ? raw(HORIZON_FS, HU) : null, hpass = gpuPass(renderer);
  const lastSun = new THREE.Vector3(9, 9, 9); let horizonDirty = true, texDirty = false;

  // ---- the material
  const vol = hf.volcano, lava = hp.preset === 'volcanic' && vol ? new THREE.Vector4(vol.x, vol.z, vol.r * 1.6, hf.heightAt(vol.x, vol.z)) : new THREE.Vector4(0, 0, 0, 0);
  const U = {
    ltTDetail: { value: tex.detail }, ltTDetailN: { value: tex.detailN }, ltTDetailP: { value: tex.detailP },
    ltTNormalTex: { value: normalTex }, ltTFieldTex: { value: fieldTex }, ltTHorizonTex: { value: useHorizon ? horizonRT.texture : blank }, ltTWet: { value: blank },
    ltURect: { value: rect }, ltUWetRect: { value: new THREE.Vector4(0, 0, 1, 1) }, ltUHasBake: { value: 1 }, ltUHasHorizon: { value: 0 }, ltUHasWet: { value: 0 }, ltUNearB: { value: 25 * c },
    ltUSea: { value: sea }, ltUSnow: { value: Math.min(hf.snowLine, 1e5) }, ltUTree: { value: Math.min(hf.treeLine, 1e5) }, ltUTime: { value: 0 },
    ltUSwash: { value: hp.base === 'desert' ? 0 : hp.island ? 1.1 : 0.6 }, ltUDesert: { value: hp.base === 'desert' ? 1 : 0 }, ltUFarm: { value: hp.base === 'farmland' ? 1 : 0 }, ltUAerial: { value: o.aerial },
    ltUSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() }, ltUSunCol: { value: new THREE.Vector3(1, 1, 1) }, ltUHazeCol: { value: new THREE.Vector3(0.5, 0.6, 0.75) },
    ltUCanopy: { value: o.canopy === false ? 0 : 1 }, ltUCanopyNear: { value: o.canopyNear ?? 340 }, ltUCanopyMoist: { value: hp.island && hp.preset !== 'volcanic' ? 0.36 : hp.base === 'desert' ? 2 : 0.47 },
    ltUWind: { value: new THREE.Vector2(hp.wind ? hp.wind[0] : 0.8, hp.wind ? hp.wind[1] : 0.6) }, ltULava: { value: lava },
  };
  for (const k of ['sand', 'grass', 'dryGrass', 'forest', 'rock', 'rock2', 'snow', 'scree', 'silt']) U['ltB' + ({ sand: 'Sand', grass: 'Grass', dryGrass: 'Dry', forest: 'Forest', rock: 'Rock', rock2: 'Rock2', snow: 'Snow', scree: 'Scree', silt: 'Silt' }[k])] = { value: new THREE.Color(C[k]) };
  // regions: each one's palette, snow line, tree line and sand, and a weight map over the baked square (RGBA = regions 1..4; the base takes the rest)
  const PK = ['sand', 'grass', 'dryGrass', 'forest', 'rock', 'rock2', 'snow', 'scree', 'silt'], regs = hp.regions || [];
  const pal = Array.from({ length: 36 }, () => new THREE.Color(0, 0, 0)), rSnow = new THREE.Vector4(), rTree = new THREE.Vector4(), rDes = new THREE.Vector4();
  let regionTex = null;
  if (regs.length) {
    regs.forEach((r, i) => { const P = { ...(PALETTES[r.base === 'island' ? (r.preset === 'tropical' ? 'island' : r.preset) : r.base] || PALETTES.island), ...(r.colors || {}) };
      PK.forEach((k, j) => pal[i * 9 + j].set(P[k])); rSnow.setComponent(i, r.snowLine); rTree.setComponent(i, r.treeLine); rDes.setComponent(i, r.base === 'desert' ? 1 : 0); });
    const RT = 256, wd = new Uint8Array(RT * RT * 4);
    for (let j = 0; j < RT; j++) for (let i = 0; i < RT; i++) { const w = hp.regionWeights(B.x0 + ((i + 0.5) / RT) * B.ext, B.z0 + ((j + 0.5) / RT) * B.ext); for (let q = 0; q < 4; q++) wd[(j * RT + i) * 4 + q] = Math.round((w[q + 1] || 0) * 255); }
    regionTex = new THREE.DataTexture(wd, RT, RT, THREE.RGBAFormat); regionTex.magFilter = regionTex.minFilter = THREE.LinearFilter; regionTex.wrapS = regionTex.wrapT = THREE.ClampToEdgeWrapping; regionTex.needsUpdate = true;
  }
  Object.assign(U, { ltTRegion: { value: regionTex || Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true }) }, ltUNReg: { value: regs.length }, ltRPal: { value: pal }, ltRSnow: { value: rSnow }, ltRTree: { value: rTree }, ltRDesert: { value: rDes } });
  if (regs.length) { U.ltUSnow.value = hp.baseSnowLine; U.ltUTree.value = hp.baseTreeLine; }
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.55 });
  let extraCompile = null, inCompile = false, mineDone = false;
  // a hook someone else sets (sky.setupMaterial's CSM replaces it, ocean.wetSand wraps it and calls ours back): theirs and ours both run, ours once
  const compile = (sh, r) => {
    if (inCompile) { if (!mineDone) { mine(sh); mineDone = true; } return; }
    inCompile = true; mineDone = false;
    try { if (extraCompile) extraCompile.call(material, sh, r); if (!mineDone) mine(sh); } finally { inCompile = false; }
  };
  const mine = (sh) => {
    Object.assign(sh.uniforms, U);
    const lfb = THREE.ShaderChunk.lights_fragment_begin.split('getDirectionalLightInfo( directionalLight, directLight );')
      .join('getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= ( ltTDirIdx == 0 ) ? clamp(ltTSunVis * ltTCaust, 0.0, 8.0) : 1.0; ltTDirIdx++;');
    const lpp = THREE.ShaderChunk.lights_physical_pars_fragment.split('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );')
      .join('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor ) * ltTOrenNayar( directLight.direction, geometryNormal, geometryViewDir, material.roughness );');
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + TERRAIN_VERT_HEAD).replace('#include <project_vertex>', '#include <project_vertex>' + TERRAIN_VERT_BODY);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + TERRAIN_FRAG_HEAD + '\nint ltTDirIdx = 0;')
      .replace('#include <map_fragment>', TERRAIN_FRAG_ALBEDO)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = ltTRough;')
      .replace('#include <aomap_fragment>', TERRAIN_FRAG_AO)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + TERRAIN_FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += ltTLavaE;')
      .replace('#include <lights_physical_pars_fragment>', lpp)
      .replace('#include <lights_fragment_begin>', lfb)
      .replace('#include <tonemapping_fragment>', TERRAIN_FRAG_AERIAL + '#include <tonemapping_fragment>');
  };
  Object.defineProperty(material, 'onBeforeCompile', { get: () => compile, set: (f) => { if (f !== compile) extraCompile = f; }, configurable: true });
  material.customProgramCacheKey = () => 'lens-terrain-hd' + (extraCompile ? '-x' : '');

  const mesh = new THREE.Group(); mesh.name = 'lens-terrain'; scene.add(mesh);

  // ---- chunk geometry: (N+1)^2 grid + a skirt round the edge, one shared index
  const N = o.chunkResolution, G = N + 1, VC = G * G + 4 * G;
  const index = (() => {
    const idx = []; const id = (i, j) => j * G + i;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = id(i, j), b = id(i, j + 1), cc = id(i + 1, j), d = id(i + 1, j + 1);
      if ((i + j) & 1) idx.push(a, b, cc, cc, b, d); else idx.push(a, b, d, a, d, cc);
    }
    const edge = [[0, 0, 1, 0], [N, 0, 0, 1], [N, N, -1, 0], [0, N, 0, -1]]; // walk the border
    for (let e = 0; e < 4; e++) {
      const [si, sj, di, dj] = edge[e]; const base = G * G + e * G;
      for (let s = 0; s < N; s++) {
        const t0 = id(si + di * s, sj + dj * s), t1 = id(si + di * (s + 1), sj + dj * (s + 1)), b0 = base + s, b1 = base + s + 1;
        idx.push(t0, b0, t1, t1, b0, b1, t0, t1, b0, t1, b1, b0); // both windings: seen from either side of a crack
      }
    }
    return new THREE.BufferAttribute(new Uint16Array(idx), 1);
  })();
  const pool = []; const cache = new Map(); let frame = 0;
  const hb = new Float32Array((G + 2) * (G + 2)); const sampleOut = {};

  function fillChunk(ch) {
    const { size, x0, z0, mesh: m } = ch, step = size / N;
    const g = m.geometry; const P = g.attributes.position.array, Nn = g.attributes.normal.array, D = g.attributes.lensTerrainData.array;
    let minY = Infinity, maxY = -Infinity;
    for (let j = -1; j <= G; j++) for (let i = -1; i <= G; i++) {
      const x = x0 + i * step, z = z0 + j * step; const inner = i >= 0 && j >= 0 && i < G && j < G;
      if (inner) {
        hf.sample(x, z, sampleOut); const h = sampleOut.height; hb[(j + 1) * (G + 2) + i + 1] = h;
        const v = j * G + i; P[v * 3] = i * step; P[v * 3 + 1] = h; P[v * 3 + 2] = j * step; D[v * 2] = sampleOut.moisture; D[v * 2 + 1] = sampleOut.flow;
        if (h < minY) minY = h; if (h > maxY) maxY = h;
      } else hb[(j + 1) * (G + 2) + i + 1] = hf.heightAt(x, z);
    }
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const r = (j + 1) * (G + 2) + i + 1; const nx = hb[r - 1] - hb[r + 1], nz = hb[r - (G + 2)] - hb[r + (G + 2)], ny = 2 * step;
      const l = Math.hypot(nx, ny, nz); const v = (j * G + i) * 3; Nn[v] = nx / l; Nn[v + 1] = ny / l; Nn[v + 2] = nz / l;
    }
    const skirt = step * 4 + 2; const edge = [[0, 0, 1, 0], [N, 0, 0, 1], [N, N, -1, 0], [0, N, 0, -1]];
    for (let e = 0; e < 4; e++) {
      const [si, sj, di, dj] = edge[e];
      for (let s = 0; s <= N; s++) {
        const src = (sj + dj * s) * G + si + di * s, dst = G * G + e * G + s;
        P[dst * 3] = P[src * 3]; P[dst * 3 + 1] = P[src * 3 + 1] - skirt; P[dst * 3 + 2] = P[src * 3 + 2];
        Nn[dst * 3] = Nn[src * 3]; Nn[dst * 3 + 1] = Nn[src * 3 + 1]; Nn[dst * 3 + 2] = Nn[src * 3 + 2]; D[dst * 2] = D[src * 2]; D[dst * 2 + 1] = D[src * 2 + 1];
      }
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.lensTerrainData.needsUpdate = true;
    g.boundingBox.min.set(0, minY - skirt, 0); g.boundingBox.max.set(size, maxY, size); g.boundingBox.getBoundingSphere(g.boundingSphere);
    ch.minY = minY; ch.maxY = maxY;
  }
  function buildChunk(level, ix, iz, rootSize) {
    const size = rootSize / (1 << level), x0 = ix * size, z0 = iz * size;
    let m = pool.pop();
    if (!m) {
      const g = new THREE.BufferGeometry(); g.setIndex(index);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VC * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(VC * 3), 3));
      g.setAttribute('lensTerrainData', new THREE.BufferAttribute(new Float32Array(VC * 2), 2));
      g.boundingBox = new THREE.Box3(); g.boundingSphere = new THREE.Sphere();
      m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = !!o.shadows; m.matrixAutoUpdate = false; mesh.add(m);
    }
    const ch = { mesh: m, size, x0, z0, minY: 0, maxY: 0, used: frame, shown: -1 };
    fillChunk(ch); m.position.set(x0, 0, z0); m.updateMatrix(); m.visible = false;
    return ch;
  }

  const ROOT = o.minChunkSize * 64, LEVELS = 7;
  let budgetEnd = 0, built = 0, lodK = 1, shadowReach = Infinity; const camP = new THREE.Vector3(); let camAGL = 0;
  const knob = registerKnob({ name: 'terrain', order: 25, levels: [1, 0.75, 0.5], apply: (v) => { lodK = v; shadowReach = v >= 1 ? Infinity : o.minChunkSize * (v >= 0.75 ? 16 : 6); } });
  function get(level, ix, iz, force) {
    const key = (level * 65536 + (ix + 32768)) * 65536 + (iz + 32768); let ch = cache.get(key); // numeric key: no per-frame strings
    if (!ch && (force || (built < o.buildPerFrame && performance.now() < budgetEnd))) { ch = buildChunk(level, ix, iz, ROOT); cache.set(key, ch); built++; }
    if (ch) ch.used = frame;
    return ch;
  }
  function visit(level, ix, iz, force) {
    const ch = get(level, ix, iz, force); if (!ch) return;
    const size = ROOT / (1 << level), x0 = ix * size, z0 = iz * size;
    const dx = Math.max(x0 - camP.x, 0, camP.x - x0 - size), dz = Math.max(z0 - camP.z, 0, camP.z - z0 - size);
    const dy = Math.max(ch.minY - camP.y, 0, camP.y - ch.maxY);
    const d = Math.hypot(dx, dz, Math.min(dy, camAGL + 1));
    if (level < LEVELS - 1 && d < size * o.lodDistance * lodK) {
      const L = level + 1, cx = ix * 2, cz = iz * 2; let ready = true;
      for (let q = 0; q < 4; q++) if (!get(L, cx + (q & 1), cz + (q >> 1), false)) ready = false;
      if (ready) { for (let q = 0; q < 4; q++) visit(L, cx + (q & 1), cz + (q >> 1), false); return; }
    }
    ch.shown = frame;
    if (o.shadows) ch.mesh.castShadow = d < shadowReach;
  }
  let first = true;
  function refine(camera) {
    frame++;
    if (camera) camP.copy(camera.position);
    camAGL = Math.max(0, camP.y - hf.heightAt(camP.x, camP.z));
    budgetEnd = performance.now() + o.buildBudgetMs; built = 0;
    const r0x = Math.floor((camP.x - viewDistance) / ROOT), r1x = Math.floor((camP.x + viewDistance) / ROOT);
    const r0z = Math.floor((camP.z - viewDistance) / ROOT), r1z = Math.floor((camP.z + viewDistance) / ROOT);
    for (let iz = r0z; iz <= r1z; iz++) for (let ix = r0x; ix <= r1x; ix++) visit(0, ix, iz, true);
    first = false;
    for (const ch of cache.values()) ch.mesh.visible = ch.shown === frame;
    if (cache.size > 520) { // recycle the chunks unused longest
      const old = [...cache.entries()].filter(([, ch]) => ch.used < frame - 30).sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < old.length && cache.size > 420; i++) { old[i][1].mesh.visible = false; pool.push(old[i][1].mesh); cache.delete(old[i][0]); }
    }
  }
  const forceAll = (camera) => { const save = [o.buildBudgetMs, o.buildPerFrame]; o.buildBudgetMs = 1e9; o.buildPerFrame = Infinity; refine(camera); [o.buildBudgetMs, o.buildPerFrame] = save; };

  // ---- the sea
  let water = null, WU = null;
  if (o.water) {
    const RW = 512, span = hf.size * 1.35; const hd = new Uint16Array(RW * RW);
    for (let j = 0; j < RW; j++) for (let i = 0; i < RW; i++) hd[j * RW + i] = THREE.DataUtils.toHalfFloat(hf._macro((i / (RW - 1) - 0.5) * span, (j / (RW - 1) - 0.5) * span));
    const depthTex = new THREE.DataTexture(hd, RW, RW, THREE.RedFormat, THREE.HalfFloatType); depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter; depthTex.needsUpdate = true;
    const wc = new THREE.Color(o.waterColor ?? C.water ?? 0x0b4f63), deep = wc.clone().multiplyScalar(0.35);
    WU = { ltwTDepth: { value: depthTex }, ltwTDetailN: { value: tex.detailN }, ltwUBake: { value: new THREE.Vector4(-span / 2, -span / 2, span, span) }, ltwUSea: { value: sea }, ltwUTime: { value: 0 },
      ltwUDeep: { value: deep }, ltwUShallow: { value: new THREE.Color(hp.base === 'island' ? 0x35b5ab : 0x2f8f94) } };
    const wm = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0, transparent: true, envMapIntensity: 1.0 });
    wm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, WU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLtwPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvLtwPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + WATER_FRAG_HEAD).replace('#include <map_fragment>', WATER_FRAG_ALBEDO)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.05, 0.6, ltwFoam);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + WATER_FRAG_NORMAL);
    };
    wm.customProgramCacheKey = () => 'lens-terrain-water';
    const wg = new THREE.PlaneGeometry(Math.max(viewDistance * 4, 80000), Math.max(viewDistance * 4, 80000), 1, 1); wg.rotateX(-Math.PI / 2);
    water = new THREE.Mesh(wg, wm); water.name = 'lens-terrain-water'; water.position.y = sea; water.receiveShadow = !!o.shadows; water.renderOrder = 1; water.frustumCulled = false;
    scene.add(water);
  }

  // ---- the sun: from the sky, else the scene's key light
  let keyLight = null; const sunDir = U.ltUSunDir.value, _v = new THREE.Vector3(), _w = new THREE.Vector3();
  function readSun() {
    const sky = o.sky; let L = sky && sky.sunLight;
    if (!L) { if (!keyLight || !keyLight.parent) { keyLight = null; scene.traverse((ob) => { if (!keyLight && ob.isDirectionalLight && ob.visible) keyLight = ob; }); } L = keyLight; }
    if (sky && sky.lightDirection) sunDir.copy(sky.lightDirection).normalize();
    else if (L) { L.getWorldPosition(_v); (L.target ? L.target.getWorldPosition(_w) : _w.set(0, 0, 0)); sunDir.subVectors(_v, _w).normalize(); }
    if (L) U.ltUSunCol.value.set(L.color.r, L.color.g, L.color.b).multiplyScalar(L.intensity * 0.1);
    if (scene.fog) U.ltUHazeCol.value.set(scene.fog.color.r, scene.fog.color.g, scene.fog.color.b).multiplyScalar(1.15);
  }

  // ---- fields
  const fields = { resolution: R, x0: B.x0, z0: B.z0, extent: B.ext, cell: c, height: H, slope: B.slope, curvature: B.curvature, water: B.water, sediment: B.sediment,
    shoreDistance: B.shoreDistance, grass: B.grass };
  const fieldAt = (name, x, z) => {
    const a = fields[name]; if (!a || typeof a === 'number') return 0;
    const u = Math.min(R - 1.0001, Math.max(0, (x - B.x0) / c - 0.5)), v = Math.min(R - 1.0001, Math.max(0, (z - B.z0) / c - 0.5)); const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * R + i;
    return (a[k] * (1 - fu) + a[k + 1] * fu) * (1 - fv) + (a[k + R] * (1 - fu) + a[k + R + 1] * fu) * fv;
  };

  let rs = (toSeed(o.seed ?? 1) ^ 0x9e3779b9) >>> 0;
  const seeded = () => { rs = (rs + 0x6d2b79f5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let time = 0, warnedCam = false, oceanObj = null;
  // the march toward the sun: a degenerate sun or a failed pass never darkens the ground (it only ever takes the key light away, never the sky's)
  function bakeHorizon() {
    if (!useHorizon) return;
    if (!(sunDir.lengthSq() > 0.5)) { U.ltUHasHorizon.value = 0; return; }
    HU.uL.value.copy(sunDir); try { hpass.run(horizonMat, horizonRT); U.ltUHasHorizon.value = 1; } catch (e) { U.ltUHasHorizon.value = 0; }
    lastSun.copy(sunDir); horizonDirty = false;
  }
  // a wrong setup says what to do instead of failing quietly
  function warnSetup() {
    const w = (m) => console.warn('lens terrain: ' + m);
    const known = ['island', 'tropical', 'temperate', 'volcanic', 'mountains', 'alpine', 'hills', 'canyon', 'desert', 'tundra', 'farmland'];
    if (!known.includes(o.preset)) w(`unknown preset '${o.preset}' (drawn as hills). Use one of: ${known.join(', ')}`);
    if (o.shadows && renderer.shadowMap && !renderer.shadowMap.enabled) w('shadows are on but renderer.shadowMap.enabled is false: set renderer.shadowMap.enabled = true (and type = THREE.PCFSoftShadowMap)');
    if (!o.sky && !keyLight) w('no sky and no DirectionalLight: add createSky({ renderer, scene }) and pass it as { sky } (it lights the ground and drives the horizon shadows)');
    let other = null; scene.traverse((ob) => { if (!other && ob.name === 'lens-ocean') other = ob; });
    if (other && water && !o.ocean) w('a lens ocean is in the scene and the terrain draws its own sea too: pass { water: false, ocean } to createTerrain (or call terrain.useOcean(ocean))');
    if (renderer.toneMapping === THREE.NoToneMapping) w('renderer.toneMapping is off: the sun-lit ground clips to white. Set renderer.toneMapping = THREE.ACESFilmicToneMapping');
  }
  const api = {
    mesh, water, material, heightfield: hf, preset: hf.preset, size: hf.size, width: hf.width ?? hf.size, depth: hf.depth ?? hf.size, seaLevel: sea, snowLine: hf.snowLine, treeLine: hf.treeLine,
    eroded: B.eroded, bakeMs: Math.round(performance.now() - t0), fields, fieldAt,
    textures: { height: heightTex, normal: normalTex, fields: fieldTex, horizon: useHorizon ? horizonRT.texture : null, detail: tex.detail, detailNormal: tex.detailN }, textureRect: rect,
    heightAt: hf.heightAt, normalAt: hf.normalAt, slopeAt: hf.slopeAt, moistureAt: hf.moistureAt, biomeAt: hf.biomeAt,
    ready: null,
    /** A random spot matching the filter (tries up to 4000 samples), or null. */
    randomPoint({ biome, minHeight = -Infinity, maxHeight = Infinity, maxSlope = 1, near, radius, random = seeded } = {}) {
      for (let t = 0; t < 4000; t++) {
        let x, z;
        if (near) { const a = random() * Math.PI * 2, r = Math.sqrt(random()) * (radius ?? hf.size * 0.1); x = near[0] + Math.cos(a) * r; z = near[1] + Math.sin(a) * r; }
        else { x = (random() - 0.5) * (hf.width ?? hf.size); z = (random() - 0.5) * (hf.depth ?? hf.size); }
        const h = hf.heightAt(x, z);
        if (h < minHeight || h > maxHeight || hf.slopeAt(x, z) > maxSlope) continue;
        if (biome && hf.biomeAt(x, z) !== biome) continue;
        return new THREE.Vector3(x, h, z);
      }
      return null;
    },
    /** Level a building site: an SDF box (width along x before turning by angle, depth along z), blended over `blend` metres. Returns the pad's height. */
    flatten(x, z, w, d, angle = 0, blend = 6, height, cut = false) {
      const { pad, radius } = hf._addPad(x, z, w, d, angle, blend, height, cut);
      for (const ch of cache.values()) if (!(ch.x0 > x + radius || ch.x0 + ch.size < x - radius || ch.z0 > z + radius || ch.z0 + ch.size < z - radius)) fillChunk(ch);
      const i0 = Math.floor((x - radius - B.x0) / c) - 1, i1 = Math.ceil((x + radius - B.x0) / c) + 2, j0 = Math.floor((z - radius - B.z0) / c) - 1, j1 = Math.ceil((z + radius - B.z0) / c) + 2;
      for (let j = Math.max(0, j0); j < Math.min(R, j1); j++) for (let i = Math.max(0, i0); i < Math.min(R, i1); i++) {
        const k = j * R + i, wx = B.x0 + (i + 0.5) * c, wz = B.z0 + (j + 0.5) * c; H[k] = hf.heightAt(wx, wz); hData[k] = THREE.DataUtils.toHalfFloat(H[k]);
        const dx = wx - x, dz = wz - z, lx = dx * pad.c + dz * pad.s, lz = -dx * pad.s + dz * pad.c;
        if (Math.abs(lx) < pad.hw && Math.abs(lz) < pad.hd) { B.slope[k] = 0; B.curvature[k] = 0; B.grass[k] = 0; B.water[k] = 0; B.sediment[k] = 0; }
      }
      fillTex(i0, j0, i1, j1); texDirty = true;
      return pad.h;
    },
    /** Hand the beach to a lens ocean: its swash wets the sand (ocean.wetSand on this material), the built-in sea and swash band turn off. */
    useOcean(ocean) {
      if (!ocean || oceanObj === ocean) return;
      oceanObj = ocean; U.ltUSwash.value = 0;
      if (water) { water.visible = false; }
      if (typeof ocean.wetSand === 'function') ocean.wetSand(material);
    },
    /** Wet sand from your sea: R channel 0..1 over rect (Vector4 x0, z0, width, depth). null goes back to the built-in swash band. */
    setWetness(texture, rectV) { U.ltTWet.value = texture || blank; U.ltUHasWet.value = texture ? 1 : 0; if (rectV) U.ltUWetRect.value.copy(rectV); },
    /** Builds every chunk the camera needs now (used at creation; call after a teleport). */
    forceView(camera) { forceAll(camera || { position: new THREE.Vector3(0, hf.heightAt(0, 0) + 50, 0) }); if (camera) first = false; },
    /** Every frame: refine the LOD around the camera, follow the sun (horizon shadows rebaked when it moves), move the sea with the camera. */
    update(dt, camera) {
      if (first) forceAll(camera); else refine(camera);
      time += dt || 0; U.ltUTime.value = time;
      if (texDirty) { heightTex.needsUpdate = normalTex.needsUpdate = fieldTex.needsUpdate = true; texDirty = false; horizonDirty = true; }
      readSun();
      if (useHorizon && (horizonDirty || lastSun.distanceTo(sunDir) > 0.009)) bakeHorizon();
      if (!warnedCam && !camera) { warnedCam = true; console.warn('lens terrain: update(dt, camera) needs the camera: the level of detail follows it (terrain.update(dt, camera))'); }
      if (water) { WU.ltwUTime.value = time; if (camera) water.position.set(Math.round(camera.position.x / 64) * 64, sea, Math.round(camera.position.z / 64) * 64); }
    },
    dispose() {
      knob.off(); if (scene.userData.lensTerrain === api) delete scene.userData.lensTerrain;
      scene.remove(mesh); if (water) { scene.remove(water); water.geometry.dispose(); water.material.dispose(); WU.ltwTDepth.value.dispose(); }
      for (const ch of cache.values()) ch.mesh.geometry.dispose(); for (const m of pool) m.geometry.dispose();
      cache.clear(); pool.length = 0; material.dispose(); tex.dispose(); heightTex.dispose(); normalTex.dispose(); fieldTex.dispose(); blank.dispose();
      if (horizonRT) { horizonRT.dispose(); horizonMat.dispose(); } hpass.dispose();
    },
  };
  api.ready = Promise.resolve(api);
  scene.userData.lensTerrain = api;
  readSun(); bakeHorizon();
  if (o.ocean) api.useOcean(o.ocean);
  warnSetup();
  return api;
}
