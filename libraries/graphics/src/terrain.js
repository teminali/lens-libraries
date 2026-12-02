/**
 * lens-graphics/terrain.js: an open-world terrain, for three.js r160 and later.
 *
 * One call gives an endless procedural landscape (domain-warped fbm, ridged peaks, water-carved gullies that run downhill, islands with beaches and sea cliffs,
 * an optional volcano, canyons with terraced walls), drawn as camera-centred quadtree LOD chunks (skirts: no cracks; frustum culled; built a few per frame),
 * with a PBR splat material (sand, wet sand, grass, forest floor, triplanar rock with strata on cliffs, snow on peaks; procedural detail normals; fog and
 * shadows) and a simple sea. The same height function answers CPU queries for placing trees, physics, cameras and minimaps.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   import { createTerrain } from 'lens-graphics/terrain.js';
 *   const sky = createSky({ renderer, scene, time: 10 });
 *   const terrain = createTerrain({ renderer, scene, camera, preset: 'island', seed: 7 });   // builds the chunks around `camera` at once
 *   camera.position.set(0, terrain.heightAt(0, 0) + 30, 0);                                   // stand on the ground
 *   // every frame:
 *   terrain.update(dt, camera);                                                               // refines the LOD around the camera, animates the sea
 *   if (terrain.biomeAt(x, z) === 'forest' && terrain.slopeAt(x, z) < 0.3) placeTree(x, terrain.heightAt(x, z), z);
 *
 * Options (all optional): preset ('island' | 'mountains' | 'alpine' | 'hills' | 'canyon', 'island'), size (metres across the island / the main features, 4000;
 * or [width, depth]: x and z extents, e.g. [5000, 7000] gives a long island ~0.7 of each side, features scaled by the larger side),
 * seed (number or string, 1), height ((x, z) => y: your own height function instead of the preset), maxHeight (metres, by preset: island 0.075*size,
 * mountains 0.16*size, alpine 0.14*size, hills 0.03*size, canyon 0.032*size; size = the larger side), volcano (island only, true), cliffs (sea cliffs on part of the coast, true),
 * erosion (0..2 strength of the gullies, 1), seaLevel (0), snowLine (metres: the upper 42% of mountains, valley floor of alpine, none for the others),
 * water (true: a sea plane at seaLevel with shallows, shore foam, waves and sky reflections; false when you add your own water), waterColor (0x0b4f63),
 * camera (build the first view around it), viewDistance (metres, max(6000, 1.5*size)), lodDistance (split ratio, 1.6: higher = more detail, more cost),
 * chunkResolution (quads per chunk side, 32), minChunkSize (metres of the smallest chunk, 32: 1 m between vertices near the camera), shadows (true: casts
 * and receives), colors ({ sand, grass, dryGrass, forest, rock, rock2, snow } as hex, tuned defaults), buildBudgetMs (CPU per frame for new chunks, 4),
 * buildPerFrame (at most this many new chunks a frame, 4: walking or driving never hitches; the first view is built at once).
 * Quality: registers the knob 'terrain' (order 25: LOD distance 1 -> 0.5, and shadows cast only by the chunks near the camera at the cheaper steps) with
 * settings.js createQuality. The terrain also sets scene.userData.lensTerrain = itself, so lens vehicles (dust) and characters (footsteps) read its biomes.
 * Returned: { mesh (Group), water (Mesh or null), heightfield, size (the larger side), width (x extent), depth (z extent), seaLevel, snowLine, heightAt(x, z), normalAt(x, z, out?), slopeAt(x, z) (0 flat,
 * 0.5 = 45 degrees, 1 vertical), moistureAt(x, z) (0..1), biomeAt(x, z) ('water' | 'beach' | 'grass' | 'forest' | 'rock' | 'snow'),
 * randomPoint({ biome?, minHeight?, maxHeight?, maxSlope?, near?: [x, z], radius?, random? }) (Vector3 or null, inside width x depth; the same points each run for a seed, unless you pass your own random), update(dt, camera), dispose() }.
 *
 * createHeightfield(opts) takes the same height options (preset, size, seed, height, maxHeight, volcano, cliffs, erosion, seaLevel, snowLine) and returns
 * the pure CPU part, no rendering: { heightAt, normalAt, slopeAt, moistureAt, biomeAt, sample(x, z, out) -> { height, moisture, flow }, size, width, depth, seaLevel,
 * snowLine, minHeight, maxHeight, preset }. Pass it as `height` source to other modules (foliage, physics, minimap) so they all agree with the ground.
 */
import * as THREE from 'three';
import { registerKnob } from './settings.js';

// ---------------------------------------------------------------- seeded noise (CPU, no allocations)
function hashU(ix, iz, s) {
  let h = (Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ s) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const hash = (ix, iz, s) => hashU(ix, iz, s) / 2147483647.5 - 1; // -1..1
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };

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
let EV = 0;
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
  return (EV = h);
}

function toSeed(s) {
  if (typeof s === 'number') return (s * 2654435761) | 0;
  let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h | 0;
}

// ---------------------------------------------------------------- the height function
export function createHeightfield(opts = {}) {
  const o = { preset: 'island', size: 4000, seed: 1, height: null, volcano: true, cliffs: true, erosion: 1, seaLevel: 0, ...opts };
  const sz = o.size ?? 4000, W = Array.isArray(sz) ? +sz[0] : +sz, D = Array.isArray(sz) ? +sz[1] : W;      // x and z extents
  const S = Math.max(W, D), sea = o.seaLevel, preset = o.preset; const sd = toSeed(o.seed);                  // S: the feature scale (the larger side)
  const ex = 0.35 * Math.max(0, W - D) / S, ez = 0.35 * Math.max(0, D - W) / S, rs = S / Math.min(W, D);   // island: a stadium along the long side, ~0.7 W by 0.7 D
  const A = o.maxHeight ?? ({ island: 0.075, mountains: 0.16, alpine: 0.14, hills: 0.03, canyon: 0.032 }[preset] ?? 0.075) * S;
  const k = (n) => (sd + n * 7919) | 0;
  const va = (hashU(1, 2, sd) / 4294967295) * Math.PI * 2, vr = 0.05 + 0.05 * (hashU(3, 4, sd) / 4294967295);
  const vx = Math.cos(va) * vr, vz = Math.sin(va) * vr;

  // macro shape in metres above the sea, from size-normalised coordinates (u, v)
  function macro(u, v) {
    if (preset === 'alpine') {
      // sweeping glacial alpine valley flanked by jagged snow-capped ridges & rocky peaks
      const wu = u + 0.05 * fbm(u * 2.1 + 1.7, v * 2.1 - 2.3, 3, k(1)), wv = v + 0.05 * fbm(u * 2.1 - 3.9, v * 2.1 + 1.4, 3, k(2));
      const valleyCenter = 0.09 * Math.sin(v * 5.2 + 0.4) + 0.04 * Math.cos(v * 11.0);
      const fromValley = Math.abs(u - valleyCenter);
      const bowl = smooth(0.025, 0.24, fromValley);
      const slopeDown = Math.max(0, 0.36 - v * 0.52); // gentle downhill glacial run along +Z
      const rg = ridged(wu * 3.1, wv * 3.1, 6, k(3));
      const e = erodedFbm(wu * 1.8, wv * 1.8, 5, k(4)) * 0.5 + 0.5;
      const peaks = A * Math.pow(Math.max(0.65 * rg + 0.35 * e, 0), 1.55) * 1.15;
      const runFloor = A * (0.08 + 0.28 * slopeDown + 0.022 * fbm(u * 8, v * 8, 3, k(5)));
      return runFloor + bowl * peaks;
    }
    if (preset === 'mountains') {
      const wu = u + 0.07 * fbm(u * 1.9 + 3.1, v * 1.9 - 1.7, 3, k(1)), wv = v + 0.07 * fbm(u * 1.9 - 4.3, v * 1.9 + 2.9, 3, k(2));
      const rg = ridged(wu * 2.6, wv * 2.6, 6, k(3)), e = erodedFbm(wu * 1.5, wv * 1.5, 5, k(4)) * 0.5 + 0.5;
      const m = 0.62 * rg + 0.38 * e;
      return A * Math.pow(Math.max(m, 0), 1.7) * 1.25 - A * 0.05;
    }
    if (preset === 'hills') {
      const wu = u + 0.06 * fbm(u * 2.3 + 3.1, v * 2.3 - 1.7, 3, k(1)), wv = v + 0.06 * fbm(u * 2.3 - 4.3, v * 2.3 + 2.9, 3, k(2));
      const e = erodedFbm(wu * 3.2, wv * 3.2, 6, k(4)) * 0.5 + 0.5, r = ridged(wu * 5, wv * 5, 3, k(3));
      return A * (1.5 * (e - 0.5) + 0.35 * r * e + 0.3);
    }
    if (preset === 'canyon') {
      const wu = u + 0.05 * fbm(u * 2.5 + 3.1, v * 2.5 - 1.7, 3, k(1)), wv = v + 0.05 * fbm(u * 2.5 - 4.3, v * 2.5 + 2.9, 3, k(2));
      const plateau = A * (0.92 + 0.12 * fbm(u * 7, v * 7, 3, k(5)));
      const c1 = 1 - smooth(0.018, 0.14, Math.abs(fbm(wu * 2.2, wv * 2.2, 4, k(6))));
      const c2 = (1 - smooth(0.01, 0.075, Math.abs(fbm(wu * 5.5 + 9, wv * 5.5, 3, k(7))))) * 0.62;
      const c = Math.max(c1, c2) * 4; const fi = Math.floor(c), fr = c - fi;
      const q = (fi + smooth(0.5, 0.88, fr)) / 4;                      // terraces: flat benches, steep risers
      return plateau - (plateau + 7) * q;
    }
    // island
    const wu = u + 0.07 * fbm(u * 2.1 + 3.1, v * 2.1 - 1.7, 4, k(1)), wv = v + 0.07 * fbm(u * 2.1 - 4.3, v * 2.1 + 2.9, 4, k(2));
    const t = 0.7 - Math.hypot(Math.max(Math.abs(wu) - ex, 0), Math.max(Math.abs(wv) - ez, 0)) * rs * 2 + 0.24 * fbm(wu * 1.7 - 5, wv * 1.7 + 2, 2, k(12)) + 0.2 * fbm(wu * 4.2, wv * 4.2, 5, k(3)); // > 0 on land, in units of size/2
    const sea0 = -2.5 * smooth(0, 0.03, -t) - 55 * smooth(0, 0.3, -t);
    // sea cliffs: two sectors of the coast (by angle, so every seed has them), ragged by noise
    const cs = o.cliffs ? smooth(0.1, 0.4, 0.65 * Math.sin(2 * Math.atan2(wv, wu) + va) + 0.6 * fbm(wu * 4 + 11, wv * 4, 3, k(6))) : 0;
    const cliffSea = cs * (14 * smooth(0, 0.01, -t) + 12 * smooth(0, 0.04, -t)); // the cliff's foot drops into deeper water
    if (t < -0.02) return sea0 - cliffSea;
    const e = erodedFbm(wu * 2.6, wv * 2.6, 6, k(4)) * 0.5 + 0.5, rg = ridged(wu * 3.6 + 7, wv * 3.6, 5, k(5));
    const beachW = 0.012 + 0.014 * (fbm(wu * 6, wv * 6, 2, k(8)) + 0.5);
    const tt = Math.min(1, Math.max(0, t - beachW * 0.7) / 0.42), inland = 0.55 * (1 - (1 - tt) * (1 - tt)) + 0.45 * tt * tt * (3 - 2 * tt);
    let h = t < 0 ? sea0 : 2.4 * smooth(0, beachW, t) + A * inland * (0.14 + 0.34 * e + 0.62 * rg * Math.min(1, tt * 2.5));
    if (cs > 0) {
      const ch = A * (0.16 + 0.16 * (fbm(wu * 5 - 3, wv * 5, 2, k(7)) + 0.5));
      h += cs * ch * smooth(0.003, 0.014, t) * (1 - 0.5 * smooth(0.05, 0.3, t)) - cliffSea;
    }
    if (o.volcano) {
      const d = Math.hypot(wu - vx, wv - vz), R = 0.19;
      if (d < R) {
        const cr = 0.028, rim = (d - cr) / 0.009;
        let cone = A * 1.3 * Math.pow(1 - Math.max(d, cr) / R, 1.7) + A * 0.03 * Math.exp(-rim * rim);  // flat-topped cone with a lip
        cone -= A * 0.22 * smooth(cr, cr * 0.3, d);              // the crater bowl
        h = smax(h, cone * smooth(0.0, 0.2, t), 25);
      }
    }
    return h;
  }

  const cell = S * 0.016, ero = A * 0.055 * o.erosion; const EPS = 2;
  let FLOW = 0;
  const heightAt = o.height ? (x, z) => { FLOW = 0; return o.height(x, z); } : (x, z) => {
    const u = x / S, v = z / S; let h = macro(u, v); FLOW = 0;
    if (ero > 0 && h > 0.3) {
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
    const m = 0.55 + 0.45 * fbm(x / S * 4 + 3, z / S * 4 - 2, 3, k(11)) + 0.7 * flow - 0.45 * Math.min(1, Math.max(0, (h - sea) / A));
    return Math.min(1, Math.max(0, m));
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
  const snowLine = o.snowLine ?? (preset === 'alpine' ? sea + 4 : preset === 'mountains' ? sea + (maxH - sea) * 0.58 : Infinity);

  function classify(h, slope, m) {
    if (h < sea) return 'water';
    if (slope > 0.42) return 'rock';
    if (h > snowLine && slope < 0.4) return 'snow';
    if (h < sea + 3 && slope < 0.3) return 'beach';
    if (h > snowLine - (snowLine - sea) * 0.12) return 'rock';
    return m > 0.55 ? 'forest' : 'grass';
  }
  const biomeAt = (x, z) => { const h = heightAt(x, z); const m = moistureFrom(x, z, h, FLOW); return classify(h, slopeAt(x, z), m); };
  const sample = (x, z, out = {}) => { out.height = heightAt(x, z); out.flow = FLOW; out.moisture = moistureFrom(x, z, out.height, FLOW); return out; };

  return { heightAt, normalAt, slopeAt, moistureAt, biomeAt, sample, classify, size: S, width: W, depth: D, seaLevel: sea, snowLine, minHeight: minH, maxHeight: maxH, preset,
    _macro: o.height ? heightAt : (x, z) => macro(x / S, z / S) + sea, _moistureFrom: moistureFrom, _flow: () => FLOW };
}

// ---------------------------------------------------------------- detail textures (built once, tileable)
function makeDetailTextures(seed) {
  const R = 256; const data = new Uint8Array(R * R * 4); const grad = new Uint8Array(R * R * 4);
  const hp = (ix, iz, px, pz, s) => hash(((ix % px) + px) % px, ((iz % pz) + pz) % pz, s);
  const vnoise = (x, z, px, pz, s) => {  // value noise, periodic px by pz
    const ix = Math.floor(x), iz = Math.floor(z); const fx = x - ix, fz = z - iz; const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    const a = hp(ix, iz, px, pz, s), b = hp(ix + 1, iz, px, pz, s), c = hp(ix, iz + 1, px, pz, s), d = hp(ix + 1, iz + 1, px, pz, s);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };
  const pfbm = (u, v, px, pz, oct, s) => { let r = 0, a = 0.5; for (let i = 0; i < oct; i++) { const m = 1 << i; r += a * vnoise(u * px * m, v * pz * m, px * m, pz * m, s + i); a *= 0.5; } return r; };
  const rock = new Float32Array(R * R), ground = new Float32Array(R * R); const cl = (x) => Math.max(0, Math.min(255, x * 255));
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
    const u = x / R, v = y / R; const i = y * R + x;
    const layers = pfbm(u, v + 0.08 * pfbm(u, v, 4, 4, 2, seed + 3), 2, 20, 3, seed + 1);      // horizontal strata (texture x = horizontal on walls)
    const blocks = pfbm(u, v, 6, 6, 5, seed + 2);
    const crack = Math.pow(1 - Math.abs(pfbm(u, v, 5, 5, 3, seed + 4)), 10) + 0.6 * Math.pow(1 - Math.abs(pfbm(u, v, 13, 13, 2, seed + 5)), 14);
    rock[i] = 0.55 + 0.5 * layers + 0.55 * blocks - 0.4 * crack;
    ground[i] = 0.5 + 0.6 * pfbm(u, v, 16, 16, 4, seed + 11) + 0.25 * pfbm(u, v, 64, 64, 2, seed + 12);
    data[i * 4] = cl(rock[i]); data[i * 4 + 1] = cl(ground[i]);
    data[i * 4 + 2] = cl(0.5 + 0.65 * pfbm(u, v, 4, 4, 5, seed + 31)); data[i * 4 + 3] = cl(0.5 + 0.7 * pfbm(u, v, 9, 9, 4, seed + 41));
  }
  const at = (a, x, y) => a[(((y % R) + R) % R) * R + (((x % R) + R) % R)];
  for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
    const i = y * R + x;
    const enc = (g) => Math.max(0, Math.min(255, 128 + g * 127));
    grad[i * 4] = enc((at(rock, x + 1, y) - at(rock, x - 1, y)) * 6); grad[i * 4 + 1] = enc((at(rock, x, y + 1) - at(rock, x, y - 1)) * 6);
    grad[i * 4 + 2] = enc((at(ground, x + 1, y) - at(ground, x - 1, y)) * 5); grad[i * 4 + 3] = enc((at(ground, x, y + 1) - at(ground, x, y - 1)) * 5);
  }
  const mk = (arr) => { const t = new THREE.DataTexture(arr, R, R, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
  return { detail: mk(data), detailN: mk(grad) };
}

// ---------------------------------------------------------------- shaders
const TERRAIN_VERT_HEAD = /* glsl */`
attribute vec2 terrainData;
varying vec3 vTWPos; varying vec3 vTWN; varying vec2 vTData;`;
const TERRAIN_VERT_BODY = /* glsl */`
vTWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vTWN = normalize(mat3(modelMatrix) * objectNormal); vTData = terrainData;`;
const TERRAIN_FRAG_HEAD = /* glsl */`
uniform sampler2D tDetail; uniform sampler2D tDetailN;
uniform float uSea; uniform float uSnow;
uniform vec3 cSand; uniform vec3 cGrass; uniform vec3 cDry; uniform vec3 cForest; uniform vec3 cRock; uniform vec3 cRock2; uniform vec3 cSnow;
varying vec3 vTWPos; varying vec3 vTWN; varying vec2 vTData;`;
const TERRAIN_FRAG_ALBEDO = /* glsl */`
vec3 tP = vTWPos; vec3 tN = normalize(vTWN);
float tDist = length(cameraPosition - tP);
float tSlope = 1.0 - tN.y;
float tMac = texture2D(tDetail, tP.xz * 0.0011).b;
float tMac2 = texture2D(tDetail, tP.xz * 0.00027 + 0.37).b;
vec2 tRot = mat2(0.8, -0.6, 0.6, 0.8) * tP.xz;
vec4 tG = mix(texture2D(tDetail, tP.xz * 0.19), texture2D(tDetail, tRot * 0.071 + 0.3), 0.5);
vec4 tG2 = texture2D(tDetail, tRot * 0.017 + 0.5);
float tFar = smoothstep(80.0, 700.0, tDist);
tG = mix(tG, vec4(0.5), tFar * 0.7);
vec3 tBW = pow(abs(tN), vec3(5.0)); tBW /= (tBW.x + tBW.y + tBW.z);
const float RS1 = 0.028;
vec4 tR = texture2D(tDetail, tP.zy * RS1) * tBW.x + texture2D(tDetail, tP.xz * RS1) * tBW.y + texture2D(tDetail, tP.xy * RS1) * tBW.z;
vec4 tR2 = texture2D(tDetail, tP.zy * RS1 * 4.7) * tBW.x + texture2D(tDetail, tP.xz * RS1 * 4.7) * tBW.y + texture2D(tDetail, tP.xy * RS1 * 4.7) * tBW.z;
float rockH = tR.r * 0.6 + tR2.r * 0.4;
float tMoist = vTData.x; float tFlow = vTData.y;
float tH = tP.y - uSea;
float wSand = 1.0 - smoothstep(1.3, 3.4, tH + (tG2.r - 0.5) * 2.5 + tSlope * 16.0);
float wRock = smoothstep(0.19, 0.3, tSlope + (rockH - 0.5) * 0.12 + (tMac - 0.5) * 0.05);
float wDirt = smoothstep(0.08, 0.18, tSlope + (tG2.a - 0.5) * 0.12) * (1.0 - wRock);
float wSnow = smoothstep(uSnow - 18.0, uSnow + 18.0, tP.y + (tMac - 0.5) * 70.0 + (tG2.r - 0.5) * 24.0) * (1.0 - smoothstep(0.3, 0.46, tSlope + (rockH - 0.5) * 0.1));
float wForest = smoothstep(0.45, 0.62, tMoist + (tMac2 - 0.5) * 0.3 + (tG2.a - 0.5) * 0.35);
float wHigh = smoothstep(uSnow - (uSnow - uSea) * 0.3, uSnow, tP.y + (tMac - 0.5) * 60.0); // alpine: thin grass and scree below the snow
// layer colours
float wet = 1.0 - smoothstep(0.15, 1.1, tH + (tG.g - 0.5) * 0.4);
vec3 sandC = cSand * (0.85 + 0.3 * tG.g) * mix(1.0, 0.55, wet);
vec3 grassC = mix(cGrass, cDry, smoothstep(0.3, 0.8, tMac + (0.5 - tMoist) * 0.6 + (tG2.a - 0.5) * 0.3));
grassC *= (0.62 + 0.6 * tG.g) * (0.8 + 0.4 * tG2.r);
vec3 forestC = mix(cForest, cForest * vec3(1.45, 1.1, 0.75), smoothstep(0.35, 0.75, tG.a)) * (0.7 + 0.6 * tG.g);
float strata = 0.5 + 0.5 * sin(tP.y * 0.21 + tMac * 7.0 + rockH * 1.5);
vec3 rockC = mix(cRock, cRock2, smoothstep(0.2, 0.8, strata * 0.75 + (tMac2 - 0.5) * 0.8 + 0.1)) * (0.5 + 0.62 * rockH);
vec3 dirtC = mix(cRock2 * 0.75, grassC, 0.35) * (0.75 + 0.5 * tG.g);
vec3 snowShadow = cSnow * vec3(0.76, 0.84, 0.96);
vec3 snowC = mix(snowShadow, cSnow, smoothstep(0.25, 0.78, tG.g * 0.65 + tG2.r * 0.35));
// subtle sunlit snow crystal micro-sparkle glints (view-dependent fine ice crystals, never blocky)
vec2 spGrid = tP.xz * 56.0;
vec2 spCell = floor(spGrid);
vec2 spF = fract(spGrid) - 0.5;
float spDot = smoothstep(0.45, 0.1, length(spF));
float spHash = fract(sin(dot(spCell, vec2(127.1, 311.7))) * 43758.5453);
vec3 spView = normalize(cameraPosition - tP);
float spGlint = spDot * step(0.96, spHash) * pow(max(0.0, sin(spHash * 62.83 + dot(spView.xz, vec2(23.7, 31.3)))), 10.0) * (1.0 - smoothstep(2.0, 26.0, tDist));
snowC += vec3(0.42, 0.48, 0.56) * spGlint * wSnow;
vec3 tCol = mix(grassC, forestC, wForest);
tCol = mix(tCol, dirtC, wDirt * 0.75);
tCol = mix(tCol, mix(rockC, grassC * 0.8, 0.35) * 0.9, wHigh * (1.0 - wForest * 0.5));
tCol = mix(tCol, sandC, wSand);
tCol = mix(tCol, rockC, wRock);
tCol = mix(tCol, snowC, wSnow);
tCol *= 1.0 - 0.3 * smoothstep(0.1, 0.7, tFlow) * (1.0 - wSnow);    // damp, darker gully floors
tCol = mix(tCol, tCol * vec3(0.55, 0.62, 0.6), smoothstep(0.0, -2.5, tH)); // under the sea
diffuseColor.rgb = tCol;
float tRough = mix(0.9, 0.97, wForest);
tRough = mix(tRough, mix(0.95, 0.35, wet), wSand);
tRough = mix(tRough, 0.84 + 0.14 * rockH, wRock);
tRough = mix(tRough, 0.56 - spGlint * 0.44, wSnow);
float tAO = mix(mix(0.55 + 0.6 * tG.g, 0.45 + 0.7 * rockH, wRock), 1.0, wSnow * 0.7 + tFar * 0.6) * (1.0 - 0.3 * smoothstep(0.1, 0.8, tFlow));
tAO = clamp(tAO, 0.3, 1.0);`;
// ambient: the sky's blue fill plus light bounced off the land itself (warmer, greyer), and cavities darker
const TERRAIN_FRAG_AO = /* glsl */`
{ float l = dot(reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
  reflectedLight.indirectDiffuse = mix(vec3(l) * vec3(1.05, 1.0, 0.9), reflectedLight.indirectDiffuse, 0.5) * tAO; reflectedLight.indirectSpecular *= tAO; }`;
const TERRAIN_FRAG_NORMAL = /* glsl */`
{
  float fadeN = 1.0 - smoothstep(60.0, 420.0, tDist);
  vec2 gG = (texture2D(tDetailN, tP.xz * 0.19).zw * 2.0 - 1.0) + mat2(0.8, 0.6, -0.6, 0.8) * (texture2D(tDetailN, tRot * 0.071 + 0.3).zw * 2.0 - 1.0) * 0.6;
  vec2 gG2 = mat2(0.8, 0.6, -0.6, 0.8) * (texture2D(tDetailN, tRot * 0.017 + 0.5).zw * 2.0 - 1.0);
  vec3 gradG = vec3(gG.x, 0.0, gG.y) * fadeN * mix(mix(0.45, 0.7, wForest), 0.15, wSand) + vec3(gG2.x, 0.0, gG2.y) * 0.3 * (1.0 - wSand);
  vec2 gx = texture2D(tDetailN, tP.zy * RS1).xy * 2.0 - 1.0, gy = texture2D(tDetailN, tP.xz * RS1).xy * 2.0 - 1.0, gz = texture2D(tDetailN, tP.xy * RS1).xy * 2.0 - 1.0;
  vec2 hx = texture2D(tDetailN, tP.zy * RS1 * 4.7).xy * 2.0 - 1.0, hy = texture2D(tDetailN, tP.xz * RS1 * 4.7).xy * 2.0 - 1.0, hz = texture2D(tDetailN, tP.xy * RS1 * 4.7).xy * 2.0 - 1.0;
  gx += hx * 0.6 * fadeN; gy += hy * 0.6 * fadeN; gz += hz * 0.6 * fadeN;
  vec3 gradR = tBW.x * vec3(0.0, gx.y, gx.x) + tBW.y * vec3(gy.x, 0.0, gy.y) + tBW.z * vec3(gz.x, gz.y, 0.0);
  vec3 grad = mix(gradG, gradR * 1.1, max(wRock, wHigh * 0.5)) * (1.0 - wSnow * 0.75);
  grad -= tN * dot(tN, grad);
  vec3 nW = normalize(tN - grad);
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`;

const WATER_FRAG_HEAD = /* glsl */`
uniform sampler2D tDepth; uniform sampler2D tDetailN; uniform vec4 uBake; uniform float uSea; uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow;
varying vec3 vTWPos;`;
const WATER_FRAG_ALBEDO = /* glsl */`
vec2 wUv = (vTWPos.xz - uBake.xy) / uBake.zw;
float inBake = step(0.0, wUv.x) * step(wUv.x, 1.0) * step(0.0, wUv.y) * step(wUv.y, 1.0);
float ground = mix(uSea - 80.0, texture2D(tDepth, clamp(wUv, 0.0, 1.0)).r, inBake);
float bt = 1.0 / 512.0; vec2 cu = clamp(wUv, 0.0, 1.0);
float shoreSlope = length(vec2(texture2D(tDepth, cu + vec2(bt, 0.0)).r - texture2D(tDepth, cu - vec2(bt, 0.0)).r, texture2D(tDepth, cu + vec2(0.0, bt)).r - texture2D(tDepth, cu - vec2(0.0, bt)).r)) / (2.0 * bt * uBake.z) * inBake;
float steep = smoothstep(0.12, 0.5, shoreSlope);  // a wall meets the water: the baked depth is blurred there, trust it less
float depth = max(uSea - ground, steep * 4.0);
float wDist = length(cameraPosition - vTWPos);
vec4 wn1 = texture2D(tDetailN, vTWPos.xz * 0.011 + vec2(uTime * 0.006, uTime * 0.002));
float foamN = texture2D(tDetailN, vTWPos.xz * 0.09 + vec2(-uTime * 0.01, uTime * 0.013)).z;
vec3 wCol = mix(uShallow, uDeep, 1.0 - exp(-depth * 0.16));
float surf = smoothstep(0.55, 1.0, sin(depth * 1.7 - uTime * 1.3 + wn1.x * 5.0) * 0.5 + 0.5) * (1.0 - smoothstep(0.5, 3.5, depth)) * (1.0 - smoothstep(0.04, 0.2, shoreSlope)) * inBake;
float foam = clamp((1.0 - smoothstep(0.03, 0.35 + foamN * 0.4, depth)) + surf * smoothstep(0.35, 0.65, foamN), 0.0, 1.0) * (1.0 - smoothstep(300.0, 1500.0, wDist));
wCol = mix(wCol, vec3(0.85, 0.9, 0.92), foam * 0.85);
diffuseColor = vec4(wCol, clamp(smoothstep(0.0, 3.5, depth) * 0.75 + 0.18 + foam * 0.8, 0.0, 1.0));`;
const WATER_FRAG_NORMAL = /* glsl */`
{
  float fade = 1.0 - smoothstep(200.0, 2500.0, wDist) * 0.8;
  vec4 a = texture2D(tDetailN, vTWPos.xz * 0.013 + vec2(uTime * 0.008, uTime * 0.003)) * 2.0 - 1.0;
  vec4 b = texture2D(tDetailN, vTWPos.xz * 0.041 + vec2(-uTime * 0.012, uTime * 0.017)) * 2.0 - 1.0;
  vec4 c = texture2D(tDetailN, vTWPos.zx * 0.15 + vec2(uTime * 0.03, -uTime * 0.021)) * 2.0 - 1.0;
  vec2 g = (a.zw * 0.55 + b.zw * 0.35 + c.wz * 0.25 * fade) * fade * 0.55;
  normal = normalize((viewMatrix * vec4(normalize(vec3(-g.x, 1.0, -g.y)), 0.0)).xyz);
}`;

// ---------------------------------------------------------------- the renderer
export function createTerrain(opts = {}) {
  const o = { preset: 'island', size: 4000, seed: 1, seaLevel: 0, water: true, waterColor: 0x0b4f63, lodDistance: 1.6, chunkResolution: 32, minChunkSize: 32,
    shadows: true, buildBudgetMs: 4, buildPerFrame: 4, ...opts };
  const { renderer, scene } = o;
  if (!renderer || !scene) throw new Error('createTerrain needs { renderer, scene }');
  const hf = o.heightfield || createHeightfield(o);
  const sea = hf.seaLevel; const viewDistance = o.viewDistance ?? Math.max(6000, hf.size * 1.5);
  const C = { sand: 0xcdb98f, grass: 0x4a6526, dryGrass: 0x7d7a45, forest: 0x37401f, rock: 0x87786a, rock2: 0xa3825f, snow: 0xf2f5fa,
    ...({ canyon: { rock: 0xa86a4c, rock2: 0xc9925f, dryGrass: 0x8f8250, sand: 0xc9a27a }, mountains: { rock: 0x7c7670, rock2: 0x8e8070 } }[hf.preset] || {}), ...(o.colors || {}) };

  const tex = makeDetailTextures(toSeed(o.seed) & 0xffff);
  const U = {
    tDetail: { value: tex.detail }, tDetailN: { value: tex.detailN }, uSea: { value: sea }, uSnow: { value: Math.min(hf.snowLine, 1e5) },
    cSand: { value: new THREE.Color(C.sand) }, cGrass: { value: new THREE.Color(C.grass) }, cDry: { value: new THREE.Color(C.dryGrass) }, cForest: { value: new THREE.Color(C.forest) },
    cRock: { value: new THREE.Color(C.rock) }, cRock2: { value: new THREE.Color(C.rock2) }, cSnow: { value: new THREE.Color(C.snow) },
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.55 });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + TERRAIN_VERT_HEAD).replace('#include <project_vertex>', '#include <project_vertex>' + TERRAIN_VERT_BODY);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + TERRAIN_FRAG_HEAD)
      .replace('#include <map_fragment>', TERRAIN_FRAG_ALBEDO)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <aomap_fragment>', TERRAIN_FRAG_AO)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + TERRAIN_FRAG_NORMAL);
  };
  material.customProgramCacheKey = () => 'lens-terrain';

  const mesh = new THREE.Group(); mesh.name = 'lens-terrain'; scene.add(mesh);

  // ---- chunk geometry: (N+1)^2 grid + a skirt round the edge, one shared index
  const N = o.chunkResolution, G = N + 1, VC = G * G + 4 * G;
  const index = (() => {
    const idx = []; const id = (i, j) => j * G + i;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = id(i, j), b = id(i, j + 1), c = id(i + 1, j), d = id(i + 1, j + 1);
      if ((i + j) & 1) idx.push(a, b, c, c, b, d); else idx.push(a, b, d, a, d, c);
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

  function buildChunk(level, ix, iz, rootSize) {
    const size = rootSize / (1 << level), step = size / N, x0 = ix * size, z0 = iz * size;
    let m = pool.pop();
    if (!m) {
      const g = new THREE.BufferGeometry(); g.setIndex(index);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VC * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(VC * 3), 3));
      g.setAttribute('terrainData', new THREE.BufferAttribute(new Float32Array(VC * 2), 2));
      g.boundingBox = new THREE.Box3(); g.boundingSphere = new THREE.Sphere();
      m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = !!o.shadows; m.matrixAutoUpdate = false; mesh.add(m);
    }
    const g = m.geometry; const P = g.attributes.position.array, Nn = g.attributes.normal.array, D = g.attributes.terrainData.array;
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
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.terrainData.needsUpdate = true;
    g.boundingBox.min.set(0, minY - skirt, 0); g.boundingBox.max.set(size, maxY, size); g.boundingBox.getBoundingSphere(g.boundingSphere);
    m.position.set(x0, 0, z0); m.updateMatrix(); m.visible = false;
    return { mesh: m, minY, maxY, used: frame, shown: -1 };
  }

  const ROOT = o.minChunkSize * 64, LEVELS = 7;
  let budgetEnd = 0, built = 0, lodK = 1, shadowReach = Infinity; const camP = new THREE.Vector3(); let camAGL = 0;
  // the quality knob: LOD split distance, and at the cheaper steps only chunks within a few small-chunk widths of the camera cast shadows
  const knob = registerKnob({ name: 'terrain', order: 25, levels: [1, 0.75, 0.5], apply: (v) => { lodK = v; shadowReach = v >= 1 ? Infinity : o.minChunkSize * (v >= 0.75 ? 16 : 6); } });
  function get(level, ix, iz, force) {
    const key = (level * 65536 + (ix + 32768)) * 65536 + (iz + 32768); let c = cache.get(key); // numeric key: no per-frame strings
    if (!c && (force || (built < o.buildPerFrame && performance.now() < budgetEnd))) { c = buildChunk(level, ix, iz, ROOT); cache.set(key, c); built++; }
    if (c) c.used = frame;
    return c;
  }
  function visit(level, ix, iz, force) {
    const c = get(level, ix, iz, force); if (!c) return;
    const size = ROOT / (1 << level), x0 = ix * size, z0 = iz * size;
    const dx = Math.max(x0 - camP.x, 0, camP.x - x0 - size), dz = Math.max(z0 - camP.z, 0, camP.z - z0 - size);
    const dy = Math.max(c.minY - camP.y, 0, camP.y - c.maxY);
    const d = Math.hypot(dx, dz, Math.min(dy, camAGL + 1));
    if (level < LEVELS - 1 && d < size * o.lodDistance * lodK) {
      const L = level + 1, cx = ix * 2, cz = iz * 2; let ready = true;
      for (let q = 0; q < 4; q++) if (!get(L, cx + (q & 1), cz + (q >> 1), false)) ready = false;   // finer chunks only within the frame's budget (was
      if (ready) { for (let q = 0; q < 4; q++) visit(L, cx + (q & 1), cz + (q >> 1), false); return; } // forced all the way down: a hitch on every move)
    }
    c.shown = frame;
    if (o.shadows) c.mesh.castShadow = d < shadowReach;                 // a plain flag: no shader change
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
    for (const c of cache.values()) c.mesh.visible = c.shown === frame;
    if (cache.size > 520) { // recycle the chunks unused longest
      const old = [...cache.entries()].filter(([, c]) => c.used < frame - 30).sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < old.length && cache.size > 420; i++) { old[i][1].mesh.visible = false; pool.push(old[i][1].mesh); cache.delete(old[i][0]); }
    }
  }
  const forceAll = (camera) => { const save = [o.buildBudgetMs, o.buildPerFrame]; o.buildBudgetMs = 1e9; o.buildPerFrame = Infinity; refine(camera); [o.buildBudgetMs, o.buildPerFrame] = save; };

  // ---- the sea
  let water = null, WU = null;
  if (o.water) {
    const R = 512, span = hf.size * 1.35; const hd = new Uint16Array(R * R);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) hd[j * R + i] = THREE.DataUtils.toHalfFloat(hf._macro ? hf._macro((i / (R - 1) - 0.5) * span, (j / (R - 1) - 0.5) * span) : hf.heightAt((i / (R - 1) - 0.5) * span, (j / (R - 1) - 0.5) * span));
    const depthTex = new THREE.DataTexture(hd, R, R, THREE.RedFormat, THREE.HalfFloatType); depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter; depthTex.needsUpdate = true;
    const deep = new THREE.Color(o.waterColor).multiplyScalar(0.35);
    WU = { tDepth: { value: depthTex }, tDetailN: { value: tex.detailN }, uBake: { value: new THREE.Vector4(-span / 2, -span / 2, span, span) }, uSea: { value: sea }, uTime: { value: 0 },
      uDeep: { value: deep }, uShallow: { value: new THREE.Color(0x2fa3a0) } };
    const wm = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0, transparent: true, envMapIntensity: 1.0 });
    wm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, WU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTWPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvTWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + WATER_FRAG_HEAD).replace('#include <map_fragment>', WATER_FRAG_ALBEDO)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.05, 0.6, foam);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + WATER_FRAG_NORMAL);
    };
    wm.customProgramCacheKey = () => 'lens-terrain-water';
    const wg = new THREE.PlaneGeometry(viewDistance * 4, viewDistance * 4, 1, 1); wg.rotateX(-Math.PI / 2);
    water = new THREE.Mesh(wg, wm); water.name = 'lens-terrain-water'; water.position.y = sea; water.receiveShadow = !!o.shadows; water.renderOrder = 1; water.frustumCulled = false;
    scene.add(water);
  }

  // randomPoint's default draws from the terrain's own seed, so a seeded game spawns in the same place every run (lens testhook convention: all randomness from one seed)
  let rs = (toSeed(o.seed ?? 1) ^ 0x9e3779b9) >>> 0;
  const seeded = () => { rs = (rs + 0x6d2b79f5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const api = {
    mesh, water, heightfield: hf, preset: hf.preset, size: hf.size, width: hf.width ?? hf.size, depth: hf.depth ?? hf.size, seaLevel: sea, snowLine: hf.snowLine,
    heightAt: hf.heightAt, normalAt: hf.normalAt, slopeAt: hf.slopeAt, moistureAt: hf.moistureAt, biomeAt: hf.biomeAt,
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
    /** Every frame: refine the LOD around the camera (new chunks within buildBudgetMs), move the sea with it. */
    update(dt, camera) {
      if (first) forceAll(camera); else refine(camera);
      if (water) { WU.uTime.value += dt || 0; if (camera) water.position.set(Math.round(camera.position.x / 64) * 64, sea, Math.round(camera.position.z / 64) * 64); }
    },
    dispose() {
      knob.off(); if (scene.userData.lensTerrain === api) delete scene.userData.lensTerrain;
      scene.remove(mesh); if (water) { scene.remove(water); water.geometry.dispose(); water.material.dispose(); WU.tDepth.value.dispose(); }
      for (const c of cache.values()) c.mesh.geometry.dispose(); for (const m of pool) m.geometry.dispose();
      cache.clear(); pool.length = 0; material.dispose(); tex.detail.dispose(); tex.detailN.dispose();
    },
  };
  scene.userData.lensTerrain = api;
  forceAll(o.camera || { position: new THREE.Vector3(0, hf.heightAt(0, 0) + 50, 0) });
  if (o.camera) first = false;
  return api;
}
