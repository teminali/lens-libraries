/**
 * lens-graphics/ocean.js: a film-quality endless ocean, for three.js r160 and later (WebGL2).
 *
 * One call gives a sea that reaches the horizon. By default it is an FFT ocean run on the GPU (float render targets, ping-pong passes): a JONSWAP spectrum
 * with TMA depth attenuation and Hasselmann / Donelan-Banner directional spreading, a local wind sea plus a long swell, 3 cascades (1000 / 80 / 7 m tiles,
 * non-overlapping wavenumber bands) evolved and inverse-FFT'd every frame into choppy displacement + slope maps with mipmaps; foam from the surface Jacobian
 * that builds up on breaking crests and fades (surf memory). Shading: Schlick fresnel reflecting the sky (scene.environment from sky.js), Beer-Lambert water
 * over the seabed (turquoise shallows over sand, caustics), light through the crests, sun and moon glint, whitecaps, and a shore: waves that shoal and break
 * along the coast, swash that runs up the beach and leaves wet sand, breaker foam that drifts along the shore. A GPU that fails the FFT self-test at startup
 * (or has no float render targets) gets the Gerstner sea (8 waves fitted to the same spectrum) with the same shading.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   import { createTerrain } from 'lens-graphics/terrain.js';
 *   import { createOcean } from 'lens-graphics/ocean.js';
 *   const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 20000);   // far >= 20000: the sea runs to the horizon
 *   const sky = createSky({ renderer, scene, time: 16 });
 *   const terrain = createTerrain({ renderer, scene, camera, sky, preset: 'island' });
 *   const ocean = createOcean({ renderer, scene, sky, terrain, preset: 'open' });  // terrain: seabed, shore field sized to it, wet sand, its own sea off
 *   // every frame:
 *   sky.update(dt, camera); terrain.update(dt, camera); ocean.update(dt, camera);
 *   boat.position.y = ocean.heightAt(boat.position.x, boat.position.z);      // buoyancy (see CPU queries below)
 *   boat.quaternion.setFromUnitVectors(UP, ocean.normalAt(boat.position.x, boat.position.z));
 *
 * Options (all optional): renderer (needed for the FFT sea and `reflection`; without it: Gerstner), scene (added to it), sky (createSky result: its key light
 *   (sky.lightDirection: sun by day, moon at night) for glint and crest light; without it the first DirectionalLight in the scene), level (water height y, 0),
 *   preset ('open' | 'calm' (lagoon) | 'storm' | 'tropical' | 'arctic', 'open': sets the wind, swell, colours, clarity and foam below),
 *   mode ('fft' | 'gerstner', 'fft': falls back to 'gerstner' when unsupported), resolution (FFT grid: 'low' 64 | 'medium' 128 | 'high' 256 | 'ultra' 256 or a
 *   number 64..512; default from settings.js currentQuality().tier, else 256), cascades (1..3, 3), cascadeSizes ([1000, 80, 7] m), seed (1),
 *   wind (m/s at 10 m, open: 9), windDirection (degrees, waves travel toward it, open: 45), fetch (m, 1e5), swell (energy of the swell, x the wind sea's
 *   shape, open: 0.12), swellWind (14), swellDirection (70), swellFetch (8e5), gamma (JONSWAP peak sharpening, 3.3), seaDepth (m, the TMA depth, 500),
 *   choppiness (lambda, 1.3), foam (0..1 whitecap amount, 0.6), foamDecay (seconds foam lingers, 3.5), weather (a lens weather.js object or a number 0..1: storm
 *   intensity ramps the wind toward stormWind (24 m/s) over a few seconds), speed (1), waveHeight (crest to trough of the big waves in m: when given, the
 *   spectrum is scaled to this significant height), waveLength (Gerstner only: longest wave in m), size (radius of the detailed water in m, 4000; a flat
 *   skirt carries the sea to `horizon`, 24000: keep camera.far near it), deepColor ('#042a45'), bottomColor ('#d8c69a' sand seen through the water),
 *   absorption ([0.42, 0.085, 0.033] per m: red goes first), sssColor (light through the crests, linear rgb 0.28, 0.62, 0.55), clarity (1: higher sees deeper), depth (water depth in m
 *   where nothing is known, 40), terrain (a lens createTerrain result; default: scene.userData.lensTerrain, set by createTerrain: its heightAt is the seabed, depthArea covers its
 *   coasts, terrain.useOcean(ocean) is called), groundAt ((x, z) => ground height y) or depthAt ((x, z) => depth, positive under water),
 *   depthArea ({ x, z, size } the square sampled from it; default: found by itself (also for a terrain), covering every shallow and coast of an island of any size, with a margin), depthResolution (auto: ~4 m texels, 512..1024; sampled coarse first, refined along the coast, a few ms a frame; see shoreReady / finishShore()), shoreFoam (2.5),
 *   shoreWaves (1: height x of the breaking shore waves, 0 none), reflection (false: true adds a half-resolution planar mirror pass), shadows (true), quality.
 * Quality: registers the knob 'ocean' (order 50: FFT grid 256 -> 128 -> 64) with settings.js createQuality.
 * CPU queries: heightAt / normalAt read the drawn surface itself: while they are being called, the GPU displacement of the 1000 m and 80 m cascades is read
 *   back asynchronously (a frame or two old), and the change since then is added from the strongest Fourier components of the same spectrum (same amplitudes,
 *   phases, dispersion); then the same shore shoaling, breaking waves and swash, solved for the horizontal chop. Until the first read-back arrives (or on a
 *   browser without async read-back) the Fourier components alone answer (~80% of the wave energy). readHeights(points) gives exact drawn heights (async).
 * Returned: { mesh, material, level, time, mode ('fft' | 'gerstner'), selfTest ({ ok, maxError, reason }), waveHeight (significant height now, m), shoreReady,
 *   heightAt(x, z, t?), normalAt(x, z, t?, out?), readHeights([[x, z], ...]) -> Promise<Float32Array> (exact drawn heights, FFT), depthAt(x, z),
 *   shoreDistanceAt(x, z) (m, negative on land), swashAt(x, z) (water surface y at a beach point, with the run-up), wetnessAt(x, z) (0..1 wet sand),
 *   wetSand(material) (patches a MeshStandard/Physical material: wet, darker, glossier sand where the swash runs), wetness ({ uniforms, glsl }: the same for
 *   your own shader: float lensOceanWet(vec3 worldPos)), setDepth(fn | null), finishShore(), setWind(speed, directionDeg?), setPreset(name), setWeather(v),
 *   setChoppiness(l), setFoam(f), update(dt, camera), dispose() }.
 * Also exported: OCEAN_PRESETS, createWaterDetailTexture(size, seed).
 */
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { registerKnob, currentQuality } from './settings.js';

const G = 9.81;
const LOOP = 1000;               // s: omega is quantised to 2pi/LOOP so the FFT sea repeats after this (keeps float phases exact for hours)
const W0 = 2 * Math.PI / LOOP;
const NW = 8;                    // Gerstner waves
const SPREAD = [0, 0.55, -0.45, 0.95, -0.85, 0.3, -1.2, 1.45];
const PHASE = [0, 1.7, 3.1, 4.4, 0.9, 2.6, 5.3, 3.8];

export const OCEAN_PRESETS = {
  open:     { wind: 9,   windDirection: 45, fetch: 1e5,   swell: 0.12, swellWind: 14, swellDirection: 70, swellFetch: 8e5, choppiness: 1.3,  foam: 0.6,  deepColor: '#042a45', bottomColor: '#d8c69a', clarity: 1 },
  calm:     { wind: 3.2, windDirection: 30, fetch: 1.5e4, swell: 0.05, swellWind: 9,  swellDirection: 60, swellFetch: 3e5, choppiness: 0.9,  foam: 0.25, deepColor: '#05405a', bottomColor: '#eadcb4', clarity: 1.8 },
  storm:    { wind: 21,  windDirection: 40, fetch: 4e5,   swell: 0.35, swellWind: 24, swellDirection: 65, swellFetch: 1e6, choppiness: 1.55, foam: 1,    deepColor: '#0b2530', bottomColor: '#a89c80', clarity: 0.6 },
  tropical: { wind: 6,   windDirection: 50, fetch: 6e4,   swell: 0.1,  swellWind: 12, swellDirection: 80, swellFetch: 6e5, choppiness: 1.1,  foam: 0.45, deepColor: '#033e5e', bottomColor: '#f2e6c4', clarity: 1.7 },
  arctic:   { wind: 13,  windDirection: 20, fetch: 2e5,   swell: 0.2,  swellWind: 16, swellDirection: 45, swellFetch: 8e5, choppiness: 1.4,  foam: 0.8,  deepColor: '#0a2a33', bottomColor: '#7d7a70', clarity: 0.8 },
};

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fract = (x) => x - Math.floor(x);

/**
 * A tileable water detail texture made on the CPU (no download): RG = surface slope (x, y) in 0..1, B = soft foam noise, A = cellular web (foam lace, caustics).
 * Shared by ocean.js and river.js. Returns a THREE.DataTexture (RepeatWrapping, mipmapped).
 */
export function createWaterDetailTexture(size = 256, seed = 7) {
  const N = size; const rnd = mulberry32(seed); const data = new Uint8Array(N * N * 4);
  const waves = [];
  for (let i = 0; i < 40; i++) {
    let kx, ky; do { kx = Math.round((rnd() * 2 - 1) * 22); ky = Math.round((rnd() * 2 - 1) * 22); } while (kx * kx + ky * ky < 9);
    waves.push([kx, ky, Math.pow(Math.hypot(kx, ky), -1.5), rnd() * Math.PI * 2]);
  }
  const dx = new Float32Array(N * N); const dy = new Float32Array(N * N); let mx = 0;
  const w = 2 * Math.PI / N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let sx = 0, sy = 0;
    for (const [kx, ky, a, ph] of waves) { const c = Math.cos(w * (kx * x + ky * y) + ph) * a; sx += c * kx; sy += c * ky; }
    const i = y * N + x; dx[i] = sx; dy[i] = sy; mx = Math.max(mx, Math.abs(sx), Math.abs(sy));
  }
  const lat = new Float32Array(64 * 64); for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const vn = (x, y, p) => {
    const fx = x / N * p, fy = y / N * p; const ix = Math.floor(fx), iy = Math.floor(fy); let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const g = (a, b) => lat[((b % p) * 64 + (a % p)) + p * 7 % 64];
    return (g(ix, iy) * (1 - tx) + g(ix + 1, iy) * tx) * (1 - ty) + (g(ix, iy + 1) * (1 - tx) + g(ix + 1, iy + 1) * tx) * ty;
  };
  const cells = (C) => { const pts = new Float32Array(C * C * 2); for (let i = 0; i < pts.length; i++) pts[i] = rnd(); return pts; };
  const webAt = (x, y, C, pts) => {
    const fx = x / N * C, fy = y / N * C; const cx = Math.floor(fx), cy = Math.floor(fy); let f1 = 9, f2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j; const k = (((gy % C) + C) % C * C + ((gx % C) + C) % C) * 2;
      const d = Math.hypot(gx + pts[k] - fx, gy + pts[k + 1] - fy);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return Math.max(0, 1 - (f2 - f1) / 0.22);
  };
  const p8 = cells(8), p16 = cells(16);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    let f = 0, a = 0.5;
    for (const p of [4, 8, 16, 32]) { f += a * vn(x, y, p); a *= 0.5; }
    const web = Math.min(1, webAt(x, y, 8, p8) ** 2 + 0.6 * webAt(x, y, 16, p16) ** 2);
    data[i * 4] = Math.round((dx[i] / mx * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round((dy[i] / mx * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round(Math.min(1, f / 0.9375) * 255);
    data[i * 4 + 3] = Math.round(web * 255);
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------ the spectrum (CPU twin of SPECTRUM_GLSL: the proxy and Hs use it)
function lgam(x) { const y = x + 3; return (y - 0.5) * Math.log(y) - y + 0.9189385332 + 1 / (12 * y) - 1 / (360 * y * y * y) - Math.log(x * (x + 1) * (x + 2)); }
function specOf(U, F, dirDeg, scale, swell, blend, gamma) {
  return { U, scale, swell, blend, gamma, dir: dirDeg * Math.PI / 180, alpha: 0.076 * Math.pow(U * U / (F * G), 0.22), wp: 22 * Math.pow(G * G / (U * F), 1 / 3) };
}
function jonswap(w, s) {
  if (w < 1e-3 || s.scale <= 0) return 0;
  const sg = w <= s.wp ? 0.07 : 0.09; const r = Math.exp(-((w - s.wp) ** 2) / (2 * sg * sg * s.wp * s.wp));
  return s.scale * s.alpha * G * G / w ** 5 * Math.exp(-1.25 * (s.wp / w) ** 4) * Math.pow(s.gamma, r);
}
function tma(w, h) { const x = w * Math.sqrt(h / G); return x <= 1 ? 0.5 * x * x : x < 2 ? 1 - 0.5 * (2 - x) ** 2 : 1; }
function spreadD(th, w, s) {
  const r = w / s.wp;
  let hs = r <= 1 ? 6.97 * Math.pow(r, 4.06) : 9.77 * Math.pow(r, -2.33 - 1.45 * (s.U * s.wp / G - 1.17));
  hs += 16 * Math.tanh(Math.min(1 / r, 20)) * s.swell * s.swell;
  const hass = Math.exp((2 * hs - 1) * Math.LN2 - Math.log(Math.PI) + 2 * lgam(hs + 1) - lgam(2 * hs + 1)) * Math.pow(Math.abs(Math.cos(th * 0.5)), 2 * hs);
  const b = r < 0.95 ? 2.61 * Math.pow(r, 1.3) : r < 1.6 ? 2.28 * Math.pow(r, -1.3) : Math.pow(10, -0.4 + 0.8393 * Math.exp(-0.567 * Math.log(r * r)));
  const ch = Math.cosh(Math.min(Math.abs(b * th), 15));
  const db = b / (2 * Math.tanh(b * Math.PI)) / (ch * ch);
  return db + (hass - db) * s.blend;
}
function specK(kx, kz, S, h) {    // 2D wavenumber spectrum (m^4), both seas
  const k = Math.hypot(kx, kz); if (k < 1e-6) return 0;
  const kh = Math.min(k * h, 20); const t = Math.tanh(kh);
  const w = Math.sqrt(G * k * t); const dw = G * (t + kh * (1 - t * t)) / (2 * w); const a0 = Math.atan2(kz, kx);
  let v = 0;
  for (const s of S) { const a = Math.atan2(Math.sin(a0 - s.dir), Math.cos(a0 - s.dir)); v += jonswap(w, s) * spreadD(a, w, s); }
  return v * tma(w, h) * dw / k;
}
function m0Of(S, h) { let m = 0; const dw = 0.004; for (let w = 0.02; w < 30; w += dw) { let v = 0; for (const s of S) v += jonswap(w, s); m += v * tma(w, h) * dw; } return m; }
const omegaQ = (k, h) => Math.floor(Math.sqrt(G * k * Math.tanh(Math.min(k * h, 20))) / W0) * W0;

// ------------------------------------------------------------------ GPU passes (WebGL2, GLSL 3)
const PASS_VERT = /* glsl */`in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const PASS_HEAD = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
`;
const SPECTRUM_FRAG = /* glsl */`${PASS_HEAD}
uniform sampler2D uNoise; uniform int uN; uniform vec3 uL; uniform vec2 uBand; uniform float uDepth; uniform vec4 uSA[2]; uniform vec4 uSB[2];
out vec4 outColor;
const float G = 9.81; const float PI = 3.14159265358979;
float lgam(float x) { float y = x + 3.0; return (y - 0.5) * log(y) - y + 0.9189385332 + 1.0 / (12.0 * y) - 1.0 / (360.0 * y * y * y) - log(x * (x + 1.0) * (x + 2.0)); }
float jonswap(float w, vec4 a) {   // a: alpha*scale, wp, gamma, dir
  if (w < 1e-3 || a.x <= 0.0) return 0.0;
  float sg = w <= a.y ? 0.07 : 0.09; float r = exp(-(w - a.y) * (w - a.y) / (2.0 * sg * sg * a.y * a.y));
  return a.x * G * G / pow(w, 5.0) * exp(-1.25 * pow(a.y / w, 4.0)) * pow(a.z, r);
}
float tma(float w) { float x = w * sqrt(uDepth / G); return x <= 1.0 ? 0.5 * x * x : (x < 2.0 ? 1.0 - 0.5 * (2.0 - x) * (2.0 - x) : 1.0); }
float spreadD(float th, float w, vec4 a, vec4 b) {   // b: U, swell, blend
  float r = w / a.y;
  float hs = r <= 1.0 ? 6.97 * pow(r, 4.06) : 9.77 * pow(r, -2.33 - 1.45 * (b.x * a.y / G - 1.17));
  hs += 16.0 * tanh(min(1.0 / r, 20.0)) * b.y * b.y;
  float hass = exp((2.0 * hs - 1.0) * 0.69314718 - log(PI) + 2.0 * lgam(hs + 1.0) - lgam(2.0 * hs + 1.0)) * pow(abs(cos(th * 0.5)), 2.0 * hs);
  float bb = r < 0.95 ? 2.61 * pow(r, 1.3) : (r < 1.6 ? 2.28 * pow(r, -1.3) : pow(10.0, -0.4 + 0.8393 * exp(-0.567 * log(r * r))));
  float ch = cosh(min(abs(bb * th), 15.0));
  float db = bb / (2.0 * tanh(bb * PI)) / (ch * ch);
  return mix(db, hass, b.z);
}
float specK(vec2 k) {
  float kl = length(k); if (kl < 1e-6) return 0.0;
  float kh = min(kl * uDepth, 20.0); float t = tanh(kh);
  float w = sqrt(G * kl * t); float dw = G * (t + kh * (1.0 - t * t)) / (2.0 * w); float a0 = atan(k.y, k.x);
  float v = 0.0;
  for (int i = 0; i < 2; i++) { float a = a0 - uSA[i].w; a = atan(sin(a), cos(a)); v += jonswap(w, uSA[i]) * spreadD(a, w, uSA[i], uSB[i]); }
  return v * tma(w) * dw / kl;
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy); int c = P.y / uN; ivec2 n = ivec2(P.x, P.y - c * uN);
  float L = c == 0 ? uL.x : (c == 1 ? uL.y : uL.z); float dk = 2.0 * PI / L;
  float kmin = c == 0 ? 0.0 : (c == 1 ? uBand.x : uBand.y); float kmax = c == 0 ? uBand.x : (c == 1 ? uBand.y : 1e9);
  vec2 k = vec2(n - uN / 2) * dk; float kl = length(k);
  ivec2 m = ivec2(uN) - n;
  if (n.x == 0 || n.y == 0 || kl < max(kmin, 1e-6) || kl >= kmax) { outColor = vec4(0.0); return; }
  vec2 xi = texelFetch(uNoise, ivec2(n.x, c * uN + n.y), 0).xy; vec2 xm = texelFetch(uNoise, ivec2(m.x, c * uN + m.y), 0).xy;
  vec2 h0 = xi * sqrt(specK(k)) * dk * 0.5; vec2 hm = xm * sqrt(specK(-k)) * dk * 0.5;
  outColor = vec4(h0, hm.x, -hm.y);          // h0(k), conj(h0(-k)): the surface comes out real
}`;
const EVOLVE_FRAG = /* glsl */`${PASS_HEAD}
uniform sampler2D uH0; uniform int uN; uniform vec3 uL; uniform float uT; uniform float uDepth; uniform float uW0;
out vec4 outColor;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy); int col = P.x / uN; int c = P.y / uN; ivec2 n = ivec2(P.x - col * uN, P.y - c * uN);
  float L = c == 0 ? uL.x : (c == 1 ? uL.y : uL.z);
  vec2 k = vec2(n - uN / 2) * (6.28318530718 / L); float kl = length(k);
  vec4 h0 = texelFetch(uH0, ivec2(n.x, c * uN + n.y), 0);
  float w = floor(sqrt(9.81 * kl * tanh(min(kl * uDepth, 20.0))) / uW0) * uW0;
  float ph = w * uT; vec2 e = vec2(cos(ph), sin(ph));
  vec2 h = cmul(h0.xy, e) + cmul(h0.zw, vec2(e.x, -e.y));
  float ik = kl > 1e-6 ? 1.0 / kl : 0.0; vec2 ih = vec2(-h.y, h.x);
  if (col == 0) {        // (Dx + i Dy, Dz + i dDx/dx)
    vec2 Dx = -ih * k.x * ik, Dz = -ih * k.y * ik, Dxx = h * k.x * k.x * ik;
    outColor = vec4(Dx + vec2(-h.y, h.x), Dz + vec2(-Dxx.y, Dxx.x));
  } else {               // (dDy/dx + i dDy/dz, dDz/dz + i dDx/dz)
    vec2 Dyx = ih * k.x, Dyz = ih * k.y, Dzz = h * k.y * k.y * ik, Dxz = h * k.x * k.y * ik;
    outColor = vec4(Dyx + vec2(-Dyz.y, Dyz.x), Dzz + vec2(-Dxz.y, Dxz.x));
  }
}`;
const FFT_FRAG = /* glsl */`${PASS_HEAD}
uniform sampler2D uIn; uniform sampler2D uBf; uniform int uStage; uniform int uVert; uniform int uN;
out vec4 outColor;
void main() {     // one radix-2 Stockham stage over every N x N tile of the atlas (twiddle + source indices from the butterfly texture)
  ivec2 P = ivec2(gl_FragCoord.xy); ivec2 T = (P / uN) * uN; ivec2 l = P - T;
  vec4 bf = texelFetch(uBf, ivec2(uVert == 1 ? l.y : l.x, uStage), 0);
  ivec2 pa = uVert == 1 ? ivec2(l.x, int(bf.z)) : ivec2(int(bf.z), l.y);
  ivec2 pb = uVert == 1 ? ivec2(l.x, int(bf.w)) : ivec2(int(bf.w), l.y);
  vec4 a = texelFetch(uIn, T + pa, 0), b = texelFetch(uIn, T + pb, 0);
  outColor = vec4(a.xy + cmul(bf.xy, b.xy), a.zw + cmul(bf.xy, b.zw));
}`;
const ASSEMBLE_FRAG = /* glsl */`${PASS_HEAD}
uniform sampler2D uFFT; uniform sampler2D uPrev; uniform int uN; uniform int uC; uniform float uLambda; uniform float uDt; uniform float uDecay;
layout(location = 0) out vec4 oDisp; layout(location = 1) out vec4 oSlope;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float sg = ((P.x + P.y) & 1) == 1 ? -1.0 : 1.0;           // (-1)^(x+y): the spectrum is stored centred on k = 0
  vec4 A = texelFetch(uFFT, ivec2(P.x, uC * uN + P.y), 0) * sg;        // Dx, Dy, Dz, dDx/dx
  vec4 B = texelFetch(uFFT, ivec2(uN + P.x, uC * uN + P.y), 0) * sg;   // dDy/dx, dDy/dz, dDz/dz, dDx/dz
  float dxx = uLambda * A.w, dzz = uLambda * B.z, dxz = uLambda * B.w;
  float J = (1.0 + dxx) * (1.0 + dzz) - dxz * dxz;           // < 1 where the surface bunches: crests about to break
  float prev = texelFetch(uPrev, P, 0).a; prev = isnan(prev) || isinf(prev) ? 0.0 : prev;
  float m = clamp(max(prev - uDt / uDecay, 1.0 - J), 0.0, 3.0);   // surf memory: foam builds on breaking crests and fades
  oDisp = vec4(uLambda * A.x, A.y, uLambda * A.z, m);
  oSlope = vec4(B.x, B.y, dxx, dzz);
  if (any(isnan(oDisp)) || any(isinf(oDisp)) || any(isnan(oSlope)) || any(isinf(oSlope))) { oDisp = vec4(0.0); oSlope = vec4(0.0); }   // never let a bad texel spread
}`;

// ------------------------------------------------------------------ shared surface GLSL (ocean material, probe, breaker foam, wet sand)
const SHORE_GLSL = /* glsl */`
uniform float uOcTime; uniform float uOcLevel; uniform float uOcDeep;
uniform sampler2D uOcShore; uniform vec4 uOcShoreRect; uniform vec4 uOcShoreW;   // rect: x0, z0, 1/size, on; W: shore wave height, length, period, run-up
vec4 ocShore(vec2 p) {          // rest depth (m, negative on land), signed shore distance (m), offshore normal xz
  if (uOcShoreRect.w < 0.5) return vec4(uOcDeep, 1e4, 0.0, 0.0);
  vec2 uv = (p - uOcShoreRect.xy) * uOcShoreRect.z;
  vec4 s = textureLod(uOcShore, clamp(uv, 0.0, 1.0), 0.0);
  vec2 o = abs(uv - 0.5) - 0.5;
  return mix(s, vec4(uOcDeep, 1e4, 0.0, 0.0), smoothstep(0.0, 0.1, max(o.x, o.y)));
}
float ocDamp(float d) { return clamp(pow(14.0 / max(d, 0.6), 0.25), 1.0, 1.3) * smoothstep(-0.3, 3.5, d) * mix(0.3, 1.0, smoothstep(1.0, 9.0, d)); }
float ocPhase(vec2 p, float s) { return s / uOcShoreW.y + uOcTime / uOcShoreW.z + 0.9 * sin(p.x * 0.0113 + p.y * 0.0061) + 0.7 * sin(p.y * 0.0137 - p.x * 0.0053 + 1.7); }
float ocShoreWave(vec2 p, vec4 sh, out float front) {   // waves that steepen, shoal and break toward the coast
  float d = sh.x, s = sh.y;
  float env = (1.0 - smoothstep(70.0, 150.0, s)) * smoothstep(-1.0, 0.6, d);
  float db = uOcShoreW.x / 0.78;
  float H = uOcShoreW.x * (d > db ? clamp(pow(db * 2.5 / d, 0.25), 0.55, 1.25) : mix(0.35, 1.25, clamp(d / db, 0.0, 1.0)));
  float w = mix(0.3, 0.1, 1.0 - smoothstep(db, db * 2.5, d));
  float u = fract(ocPhase(p, s));
  float f = u < w ? smoothstep(0.0, w, u) : 1.0 - smoothstep(w, 1.0, u);
  front = env * (u < w ? smoothstep(w * 0.2, w, u) : 1.0 - smoothstep(w, w + 0.12, u)) * (1.0 - smoothstep(db, db * 2.2, d));
  return env * H * (f - 0.35);
}
float ocSwash(vec2 p, vec4 sh) {     // the sheet of water that runs up the beach and slides back
  float zone = (1.0 - smoothstep(6.0, 30.0, sh.y)) * smoothstep(-90.0, -45.0, sh.y);
  float v = fract(ocPhase(p, 0.0) - 0.1);
  float pump = v < 0.15 ? smoothstep(0.0, 0.15, v) : pow(1.0 - smoothstep(0.15, 0.92, v), 1.5);
  return zone * uOcShoreW.w * pump;
}
`;
const WAVES_GLSL = /* glsl */`
#ifdef OC_FFT
uniform sampler2D uOcD0; uniform sampler2D uOcD1; uniform sampler2D uOcD2;   // lambda*Dx, Dy, lambda*Dz, foam memory
uniform sampler2D uOcS0; uniform sampler2D uOcS1; uniform sampler2D uOcS2;   // dDy/dx, dDy/dz, lambda*dDx/dx, lambda*dDz/dz
uniform vec3 uOcL; uniform float uOcN;
vec3 ocWaves(vec2 p, float spacing, float rr) {
  float h = 0.5 / uOcN;
  vec3 d = textureLod(uOcD0, p / uOcL.x + h, log2(max(spacing * uOcN / uOcL.x, 1.0))).xyz;
#if OC_CASCADES > 1
  float l1 = log2(max(spacing * uOcN / uOcL.y, 1.0));
  if (l1 < 6.0) d += textureLod(uOcD1, p / uOcL.y + h, l1).xyz * (1.0 - smoothstep(4.0, 6.0, l1));
#endif
#if OC_CASCADES > 2
  float l2 = log2(max(spacing * uOcN / uOcL.z, 1.0));
  if (l2 < 6.0) d += textureLod(uOcD2, p / uOcL.z + h, l2).xyz * (1.0 - smoothstep(4.0, 6.0, l2));
#endif
  return d;
}
#else
uniform vec4 uOcW[${NW}]; uniform vec4 uOcW2[${NW}];   // dir.x, dir.z, amplitude, k | Q, omega, phase, wavelength
vec3 ocWaves(vec2 p, float spacing, float rr) {
  vec3 d = vec3(0.0);
  for (int i = 0; i < ${NW}; i++) {
    vec4 a = uOcW[i]; vec4 b = uOcW2[i];
    float A = a.z * (1.0 - smoothstep(b.w * 4.0, b.w * 10.0, rr));
    float th = a.w * dot(a.xy, p) - b.y * uOcTime + b.z;
    d.xz += b.x * A * a.xy * cos(th); d.y += A * sin(th);
  }
  return d;
}
#endif
vec3 ocDisplace(vec2 p, float spacing, float rr, out float waveY) {
  vec4 sh = ocShore(p);
  vec3 d = ocWaves(p, spacing, rr) * ocDamp(sh.x);
  waveY = d.y; float fr;
  d.y += ocShoreWave(p, sh, fr) + ocSwash(p, sh);
  return d;
}
`;
const PROBE_FRAG = /* glsl */`${PASS_HEAD}
${SHORE_GLSL}
${WAVES_GLSL}
uniform vec2 uPts[64]; out vec4 outColor;
void main() {
  vec2 x = uPts[int(gl_FragCoord.x)]; vec2 p = x; float wy; vec3 d;
  for (int i = 0; i < 4; i++) { d = ocDisplace(p, 0.0, 0.0, wy); p = x - d.xz; }
  d = ocDisplace(p, 0.0, 0.0, wy);
  outColor = vec4(uOcLevel + d.y, p, 1.0);
}`;
const BREAKER_FRAG = /* glsl */`${PASS_HEAD}
${SHORE_GLSL}
uniform sampler2D uPrev; uniform float uDt; uniform float uDrift; uniform float uLife; uniform vec2 uWind;
out vec4 outColor;
void main() {     // breaker foam: born where the shore waves break, carried along the shore (and a little up it), gone after uLife s
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(uPrev, 0));
  vec2 p = uOcShoreRect.xy + uv / uOcShoreRect.z;
  vec4 sh = textureLod(uOcShore, uv, 0.0);
  vec2 n = sh.zw; vec2 t = vec2(-n.y, n.x); t *= dot(t, uWind) < 0.0 ? -1.0 : 1.0;
  float near = 1.0 - smoothstep(10.0, 70.0, sh.y);
  vec2 vel = (t * uDrift - n * 0.7) * near;
  float f = max(texture(uPrev, uv - vel * uDt * uOcShoreRect.z).r - uDt / uLife, 0.0);
  float fr; ocShoreWave(p, sh, fr);
  float clump = 0.55 + 0.45 * fract(sin(dot(floor(p * 0.35), vec2(12.9898, 78.233))) * 43758.5453);
  f = max(f, fr * clump * smoothstep(-0.4, 0.2, sh.x));
  outColor = vec4(min(f, 1.0) * step(-70.0, sh.y), 0.0, 0.0, 1.0);
}`;
const WET_GLSL = /* glsl */`
${SHORE_GLSL}
float lensOceanWet(vec3 wp) {      // 0 dry .. 1 just washed: the strip the swash reaches, wettest right above the water now
  if (uOcShoreRect.w < 0.5) return 0.0;
  vec2 uv = (wp.xz - uOcShoreRect.xy) * uOcShoreRect.z;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  vec4 sh = textureLod(uOcShore, uv, 0.0);
  float zone = smoothstep(-110.0, -50.0, sh.y) * (1.0 - smoothstep(10.0, 40.0, sh.y));
  float top = uOcLevel + uOcShoreW.w * 1.1 + 0.15;
  float now = uOcLevel + ocSwash(wp.xz, sh);
  float band = 1.0 - smoothstep(top - 0.15, top + 0.25, wp.y);
  float fresh = 1.0 - smoothstep(now, now + uOcShoreW.w * 0.5 + 0.08, wp.y);
  return zone * band * mix(0.55, 1.0, fresh);
}
`;

// ------------------------------------------------------------------ the ocean material chunks (MeshPhysicalMaterial.onBeforeCompile)
const VERT_HEAD = /* glsl */`
attribute float aSpacing;
uniform vec3 uOcCam;
${SHORE_GLSL}
${WAVES_GLSL}
varying vec2 vOcGrid; varying vec3 vOcWorld; varying float vOcWaveY;
#ifdef OC_PLANAR
uniform mat4 uOcReflMatrix; varying vec4 vOcRefl;
#endif
`;
const VERT_NORMAL = /* glsl */`
  vec2 ocGp = position.xz + uOcCam.xz;           // the grid rides with the camera; the waves stay put in the world
  float ocOcY; vec3 ocDisp_ = ocDisplace(ocGp, aSpacing, length(position.xz), ocOcY);
  if (any(isnan(ocDisp_))) ocDisp_ = vec3(0.0);
  vec3 objectNormal = vec3(0.0, 1.0, 0.0);
  vec3 ocPos_ = vec3(ocGp.x + ocDisp_.x, uOcLevel + ocDisp_.y, ocGp.y + ocDisp_.z);
  vOcGrid = ocGp; vOcWorld = ocPos_; vOcWaveY = ocOcY;
#ifdef OC_PLANAR
  vOcRefl = uOcReflMatrix * vec4(ocPos_, 1.0);
#endif
`;
const FRAG_HEAD = /* glsl */`
${SHORE_GLSL}
${WAVES_GLSL}
uniform sampler2D uOcDetail; uniform sampler2D uOcBreaker; uniform vec2 uOcWind; uniform float uOcFoam; uniform float uOcShoreFoam; uniform float uOcWaveH;
uniform vec3 uOcDeepColor; uniform vec3 uOcBottom; uniform vec3 uOcAbsorb; uniform vec3 uOcSSS; uniform float uOcClarity; uniform vec3 uOcSunDir; uniform vec3 uOcSunColor;
uniform vec3 uOcSkyH; uniform vec3 uOcSkyZ; uniform float uOcDetailAmt;
varying vec2 vOcGrid; varying vec3 vOcWorld; varying float vOcWaveY;
#ifdef OC_PLANAR
uniform sampler2D uOcRefl; varying vec4 vOcRefl;
#endif
`;
const FRAG_COLOR = /* glsl */`
  vec2 ocGp = vOcGrid;
  vec3 oV = normalize(cameraPosition - vOcWorld + vec3(0.0, 1e-5, 0.0));
  float ocRr = length(vOcWorld.xz - cameraPosition.xz);
  vec4 ocSh = ocShore(ocGp);
  float ocDamp_ = ocDamp(ocSh.x);
  float ocWDepth = max(vOcWorld.y - (uOcLevel - ocSh.x), 0.0);      // the water column here now (thin on the swash)
  vec2 ocSlope = vec2(0.0); float ocFmem = 0.0;
#ifdef OC_FFT
  {
    float h = 0.5 / uOcN;
    vec4 S = texture(uOcS0, ocGp / uOcL.x + h); ocFmem = texture(uOcD0, ocGp / uOcL.x + h).a;
  #if OC_CASCADES > 1
    float w1 = 1.0 - smoothstep(uOcL.y * 14.0, uOcL.y * 40.0, ocRr);
    if (w1 > 0.0) { S += texture(uOcS1, ocGp / uOcL.y + h) * w1; ocFmem += texture(uOcD1, ocGp / uOcL.y + h).a * w1; }
  #endif
  #if OC_CASCADES > 2
    float w2 = 1.0 - smoothstep(uOcL.z * 14.0, uOcL.z * 45.0, ocRr);
    if (w2 > 0.0) { S += texture(uOcS2, ocGp / uOcL.z + h) * w2; ocFmem += texture(uOcD2, ocGp / uOcL.z + h).a * w2 * 0.5; }
  #endif
    ocSlope = S.xy / max(vec2(1.0) + S.zw, vec2(0.3));
  }
#else
  {
    vec3 n = vec3(0.0, 1.0, 0.0); float jxx = 1.0, jzz = 1.0, jxz = 0.0;
    for (int i = 0; i < ${NW}; i++) {
      vec4 a = uOcW[i]; vec4 b = uOcW2[i];
      float A = a.z * (1.0 - smoothstep(b.w * 14.0, b.w * 50.0, ocRr));
      float th = a.w * dot(a.xy, ocGp) - b.y * uOcTime + b.z;
      float s = sin(th), c = cos(th); float kA = a.w * A;
      n.xz -= a.xy * kA * c; n.y -= b.x * kA * s;
      float q = b.x * kA * s; jxx -= q * a.x * a.x; jzz -= q * a.y * a.y; jxz -= q * a.x * a.y;
    }
    ocSlope = -n.xz / max(n.y, 0.2);
    ocFmem = clamp((0.92 - (jxx * jzz - jxz * jxz)) * 2.2, 0.0, 2.0);
  }
#endif
  ocSlope *= ocDamp_; ocFmem *= smoothstep(1.0, 6.0, ocSh.x);
  float ocFront_ = 0.0;
  if (ocSh.y < 160.0 && uOcShoreRect.w > 0.5) {        // the shore waves' ocSlope along the offshore normal
    vec4 a = ocSh; a.y += 0.5; vec4 b = ocSh; b.y -= 0.5; float f0;
    float dy = ocShoreWave(ocGp + ocSh.zw * 0.5, a, f0) - ocShoreWave(ocGp - ocSh.zw * 0.5, b, f0);
    ocSlope += ocSh.zw * dy; ocShoreWave(ocGp, ocSh, ocFront_);
  }
  // micro detail: two ocSlope layers drifting with the wind; big slow patches of rougher and calmer water
  vec2 ocWd = uOcWind; vec2 ocWpp = vec2(-ocWd.y, ocWd.x);
  vec4 ocD1 = texture(uOcDetail, ocGp / 9.0 + ocWd * uOcTime * 0.05);
  vec4 ocD2 = texture(uOcDetail, vec2(dot(ocGp, ocWpp), dot(ocGp, ocWd)) / 3.1 - ocWd.yx * uOcTime * 0.08);
  vec4 ocD3 = texture(uOcDetail, ocGp / 230.0 - ocWd * uOcTime * 0.004);
  float ocGust = mix(0.6, 1.35, ocD3.b);
  ocSlope += ((ocD1.xy - 0.5) * 0.09 + (ocD2.xy - 0.5) * 0.06) * uOcDetailAmt * (1.0 - smoothstep(20.0, 260.0, ocRr)) * mix(0.5, 1.0, ocDamp_);
  ocSlope *= mix(1.0, ocGust, smoothstep(80.0, 400.0, ocRr));
  ocSlope *= mix(0.15, 1.0, smoothstep(0.02, 0.35, ocWDepth));              // the swash sheet is glassy
  vec3 oN = normalize(vec3(-ocSlope.x, 1.0, -ocSlope.y));

  // foam: whitecaps from the Jacobian memory, ocCrest foam, breakers that drift along the shore, the swash's ocEdge
  vec4 ocFp = texture(uOcDetail, ocGp / 6.0 + ocWd * uOcTime * 0.035);
  vec4 ocFp2 = texture(uOcDetail, ocGp / 2.7 - ocWpp * uOcTime * 0.025);
  float ocLace = ocFp2.a * 0.72 + ocFp.b * 0.55;
  float ocCover = smoothstep(0.18, 1.3, ocFmem * (0.5 + uOcFoam * 0.9)) * mix(0.55, 1.15, ocD3.b);   // only the breaking (J << 1) water foams: a storm keeps dark troughs
  float ocCrest = smoothstep(0.45, 1.1, vOcWaveY / max(uOcWaveH * 0.5, 0.05)) * smoothstep(0.05, 0.3, ocFmem) * uOcFoam;
  ocCover = clamp(max(ocCover, ocCrest * 0.8), 0.0, 1.0);
  float ocFar = smoothstep(250.0, 2200.0, ocRr);
  float oFoam = mix(smoothstep(1.0 - ocCover, 1.0 - ocCover * 0.55 + 0.12, ocLace * 0.78 + 0.08), ocCover * 0.55, ocFar);
  if (uOcShoreRect.w > 0.5) {
    vec2 ocSuv = (ocGp - uOcShoreRect.xy) * uOcShoreRect.z;
    vec2 ocSo = abs(ocSuv - 0.5) - 0.5; float ocBrk = texture(uOcBreaker, ocSuv).r * (1.0 - smoothstep(-0.02, 0.0, max(ocSo.x, ocSo.y)));   // none past the shore field (clamp-to-edge streaks)
    float ocLaceS = ocFp2.a * 0.8 + ocFp.b * 0.5;
    float ocEdge = (1.0 - smoothstep(0.015, 0.06 + uOcShoreW.w * 0.12, ocWDepth)) * (1.0 - smoothstep(4.0, 25.0, ocSh.y));
    float ocScum = (1.0 - smoothstep(0.0, uOcShoreFoam * 2.0, ocSh.x)) * smoothstep(0.55, 1.0, ocLaceS) * 0.5;
    float ocSf = max(max(smoothstep(1.0 - ocBrk, 1.2 - ocBrk * 0.8, ocLaceS), ocFront_ * smoothstep(0.35, 0.8, ocLaceS)), max(ocEdge * smoothstep(0.3, 0.75, ocLaceS), ocScum));
    oFoam = clamp(max(oFoam, ocSf), 0.0, 1.0);
  }

  // body: the seabed seen through water that drinks red first, mixed with the deep scatter colour
  float ocCt = sqrt(1.0 - (1.0 - oV.y * oV.y) / 1.777);              // the ray bends down entering water (Snell)
  float ocPath = ocWDepth * (1.0 + 1.0 / max(ocCt, 0.2)) / uOcClarity;
  vec3 ocT = exp(-uOcAbsorb * ocPath);
  float ocCaus = texture(uOcDetail, ocGp / 7.0 + (ocD1.xy - 0.5) * 0.1 + ocWd * uOcTime * 0.01, 1.2).a * texture(uOcDetail, ocGp / 11.0 - (ocD2.xy - 0.5) * 0.1 - ocWpp * uOcTime * 0.008, 1.2).a;   // biased: soft light bands, not a tile grid
  ocCaus = sqrt(ocCaus) * (1.0 - smoothstep(40.0, 240.0, ocRr)) * exp(-ocWDepth * 0.22) * smoothstep(0.0, 0.3, uOcSunDir.y) * smoothstep(0.05, 0.6, ocWDepth);
  vec3 ocBed = uOcBottom * mix(0.62, 1.0, smoothstep(0.0, 1.2, ocWDepth)) * (1.0 + ocCaus * 1.8);   // wet sand is darker
  vec3 ocBody_ = ocBed * ocT + uOcDeepColor * (1.0 - ocT);
  float oF = 0.02 + 0.98 * pow(1.0 - clamp(dot(oN, oV), 0.0, 1.0), 5.0);   // Schlick, water F0 = 0.02
  diffuseColor.rgb = mix(ocBody_ * (1.0 - oF), vec3(0.9, 0.93, 0.95), oFoam);

  // light through the crests (a tight ocLobe toward the key light), tinted by the sand in the shallows
  vec3 ocL_ = uOcSunDir;
  float ocLobe = pow(clamp(dot(oV, -normalize(ocL_ + oN * 0.45 + vec3(0.0, 1e-4, 0.0))), 0.0, 1.0), 14.0);
  float ocLift = clamp(vOcWaveY / max(uOcWaveH * 0.5, 0.05) + 0.4, 0.0, 1.6);
  vec3 ocSssCol = mix(uOcSSS, uOcBottom * vec3(0.45, 0.85, 0.75), 1.0 - smoothstep(0.0, 6.0, ocSh.x));
  vec3 oSSS = ocSssCol * uOcSunColor * (ocLobe * 0.16 + pow(clamp(dot(oV, -ocL_), 0.0, 1.0), 3.0) * 0.012 + 0.004) * ocLift * smoothstep(-0.05, 0.15, ocL_.y) * (1.0 - oFoam);
`;
const FRAG_ROUGH = /* glsl */`
  float oReflRough = mix(0.025, 0.12, smoothstep(40.0, 2500.0, ocRr));
  roughnessFactor = mix(mix(0.045, 0.16, smoothstep(40.0, 2500.0, ocRr)), 0.75, oFoam);
`;
const FRAG_LIGHTS_END = /* glsl */`#include <lights_fragment_end>
  {   // sky reflection with the water's own fresnel; reflections that dip ocBelow the horizon see the backs of other waves
    vec3 ocR_ = reflect(-oV, oN); float ocBelow = ocR_.y; ocR_.y = max(ocR_.y, 0.015); ocR_ = normalize(ocR_);
    vec3 ocRefl;
#ifdef USE_ENVMAP
    vec3 ocH_ = normalize(oV + ocR_ + vec3(0.0, 1e-4, 0.0));
    ocRefl = getIBLRadiance(geometryViewDir, normalize((viewMatrix * vec4(ocH_, 0.0)).xyz), oReflRough);
#else
    ocRefl = mix(uOcSkyH, uOcSkyZ, sqrt(ocR_.y));
#endif
    ocRefl *= mix(0.55, 1.0, smoothstep(-0.25, 0.02, ocBelow));
#ifdef OC_PLANAR
    vec4 ocRc = vOcRefl; ocRc.xy += oN.xz * 0.09 * ocRc.w; vec4 ocPr = textureProj(uOcRefl, ocRc); ocRefl = mix(ocRefl, ocPr.rgb, ocPr.a);
#endif
    reflectedLight.indirectSpecular = ocRefl * oF * (1.0 - oFoam);
  }`;

// ------------------------------------------------------------------ the mesh: a camera-following radial grid, dense near, coarse far, a flat skirt to the horizon
function radialGrid(R, horizon, rings = 300, segs = 384) {
  const rs = [0]; for (let i = 1; i <= rings; i++) { const t = i / rings; rs.push(R * t * (0.045 + 0.955 * t * t)); }
  for (let r = R * 1.35; r < horizon; r *= 1.5) rs.push(r); rs.push(horizon);
  const nr = rs.length - 1;
  const pos = new Float32Array((1 + nr * segs) * 3); const sp = new Float32Array(1 + nr * segs);
  sp[0] = rs[1];
  for (let i = 1; i <= nr; i++) {
    const s = Math.max(rs[i] - rs[i - 1], 2 * Math.PI * rs[i] / segs);
    for (let j = 0; j < segs; j++) { const a = j / segs * Math.PI * 2; const v = 1 + (i - 1) * segs + j; pos[v * 3] = Math.cos(a) * rs[i]; pos[v * 3 + 2] = Math.sin(a) * rs[i]; sp[v] = s; }
  }
  const idx = new Uint32Array(segs * 3 + (nr - 1) * segs * 6); let k = 0;
  for (let j = 0; j < segs; j++) { idx[k++] = 0; idx[k++] = 1 + (j + 1) % segs; idx[k++] = 1 + j; }
  for (let i = 0; i < nr - 1; i++) for (let j = 0; j < segs; j++) {
    const a = 1 + i * segs + j, b = 1 + i * segs + (j + 1) % segs, c = a + segs, d = b + segs;
    idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = b; idx[k++] = d; idx[k++] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSpacing', new THREE.BufferAttribute(sp, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

// ------------------------------------------------------------------ the FFT simulation
function createSim(renderer, N, C, U, seed) {
  const LOG = Math.round(Math.log2(N));
  const scene = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri); quad.frustumCulled = false; scene.add(quad);
  const raw = (frag, uniforms) => new THREE.RawShaderMaterial({ vertexShader: PASS_VERT, fragmentShader: frag, uniforms, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false });
  const fRT = (w, h) => new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
  const outRT = () => new THREE.WebGLRenderTarget(N, N, { count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy: 8 });
  const h0 = fRT(N, N * C); const pp = [fRT(2 * N, N * C), fRT(2 * N, N * C)];
  const out = []; for (let c = 0; c < C; c++) out.push([outRT(), outRT()]);
  // the butterfly texture: per stage and index, the Stockham twiddle (inverse transform) and the two source indices
  const bf = new Float32Array(N * LOG * 4);
  for (let s = 0; s < LOG; s++) { const m = 2 ** (s + 1); for (let i = 0; i < N; i++) {
    const e = Math.floor(i / m) * (m / 2) + (i % (m / 2)); const a = 2 * Math.PI * i / m; const o = (s * N + i) * 4;
    bf[o] = Math.cos(a); bf[o + 1] = Math.sin(a); bf[o + 2] = e; bf[o + 3] = e + N / 2; } }
  const dataTex = (arr, w, h) => { const t = new THREE.DataTexture(arr, w, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
  const bfTex = dataTex(bf, N, LOG);
  const noise = new Float32Array(N * N * C * 4); const rnd = mulberry32(((seed | 0) * 7919 + 17) >>> 0);
  for (let i = 0; i < N * N * C; i++) { const r = Math.sqrt(-2 * Math.log(Math.max(rnd(), 1e-9))); const a = 2 * Math.PI * rnd(); noise[i * 4] = r * Math.cos(a); noise[i * 4 + 1] = r * Math.sin(a); }
  const noiseTex = dataTex(noise, N, N * C);
  const mSpec = raw(SPECTRUM_FRAG, { uNoise: { value: noiseTex }, uN: { value: N }, uL: { value: new THREE.Vector3() }, uBand: { value: new THREE.Vector2() }, uDepth: { value: 500 },
    uSA: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSB: { value: [new THREE.Vector4(), new THREE.Vector4()] } });
  const mEvolve = raw(EVOLVE_FRAG, { uH0: { value: h0.texture }, uN: { value: N }, uL: mSpec.uniforms.uL, uT: { value: 0 }, uDepth: mSpec.uniforms.uDepth, uW0: { value: W0 } });
  const mFFT = raw(FFT_FRAG, { uIn: { value: null }, uBf: { value: bfTex }, uStage: { value: 0 }, uVert: { value: 0 }, uN: { value: N } });
  const mAsm = raw(ASSEMBLE_FRAG, { uFFT: { value: null }, uPrev: { value: null }, uN: { value: N }, uC: { value: 0 }, uLambda: { value: 1.3 }, uDt: { value: 0 }, uDecay: { value: 3.5 } });
  mAsm.glslVersion = THREE.GLSL3;
  const pass = (m, rt) => { quad.material = m; renderer.setRenderTarget(rt); renderer.render(scene, cam); };
  const begin = () => { const s = { rt: renderer.getRenderTarget(), xr: renderer.xr.enabled, sort: renderer.sortObjects }; renderer.xr.enabled = false; return s; };
  const end = (s) => { renderer.setRenderTarget(s.rt); renderer.xr.enabled = s.xr; };
  function fft(input) {           // horizontal then vertical, log2 N stages each; returns the target holding the result
    let src = input, k = 0;
    for (let v = 0; v < 2; v++) for (let s = 0; s < LOG; s++) {
      const dst = src === pp[0] ? pp[1] : pp[0];    // never read and write the same target
      mFFT.uniforms.uIn.value = src.isTexture ? src : src.texture; mFFT.uniforms.uStage.value = s; mFFT.uniforms.uVert.value = v;
      pass(mFFT, dst); src = dst; k++;
    }
    return src;
  }
  let frame = 0;
  const sim = {
    N, C, noise, out,
    spectrum(S, L, band, depth) {   // S: the two seas from specOf; L: cascade sizes; band: cascade boundaries (k)
      const u = mSpec.uniforms; u.uL.value.set(L[0], L[1] || 1, L[2] || 1); u.uBand.value.set(band[0], band[1]); u.uDepth.value = depth;
      for (let i = 0; i < 2; i++) { const s = S[i]; u.uSA.value[i].set(s ? s.alpha * s.scale : 0, s ? s.wp : 1, s ? s.gamma : 1, s ? s.dir : 0); u.uSB.value[i].set(s ? s.U : 1, s ? s.swell : 0, s ? s.blend : 1, 0); }
      const st = begin(); pass(mSpec, h0); end(st);
    },
    step(t, dt, lambda, decay) {
      const st = begin();
      mEvolve.uniforms.uT.value = t; pass(mEvolve, pp[0]);
      const res = fft(pp[0]);   // 2 log2 N passes: ping-pong lands back on pp[1] or pp[0]
      frame++;
      mAsm.uniforms.uFFT.value = res.texture; mAsm.uniforms.uLambda.value = lambda; mAsm.uniforms.uDt.value = dt; mAsm.uniforms.uDecay.value = decay;
      for (let c = 0; c < C; c++) {
        const cur = out[c][frame & 1], prev = out[c][1 - (frame & 1)];
        mAsm.uniforms.uC.value = c; mAsm.uniforms.uPrev.value = prev.textures[0]; pass(mAsm, cur);
        U['uOcD' + c].value = cur.textures[0]; U['uOcS' + c].value = cur.textures[1];
      }
      end(st);
    },
    test() {    // impulses through the real FFT passes: DC -> constant, k = 1 -> one cos/sin wave, both directions
      const inp = new Float32Array(2 * N * N * C * 4); const W = 2 * N; const at = (x, y) => (y * W + x) * 4;
      inp[at(N / 2, N / 2)] = 1; inp[at(N / 2 + 1, N / 2) + 2] = 1; inp[at(N + N / 2, N / 2 + 1)] = 1;
      const tex = dataTex(inp, W, N * C); const st = begin(); const res = fft(tex); end(st);
      const buf = new Float32Array(N * N * 4); let err = 0;
      renderer.readRenderTargetPixels(res, 0, 0, N, N, buf);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const sg = (x + y) & 1 ? -1 : 1; const i = (y * N + x) * 4; const a = 2 * Math.PI * x / N;
        err = Math.max(err, Math.abs(buf[i] * sg - 1), Math.abs(buf[i + 1] * sg), Math.abs(buf[i + 2] * sg - Math.cos(a)), Math.abs(buf[i + 3] * sg - Math.sin(a)));
      }
      renderer.readRenderTargetPixels(res, N, 0, N, N, buf);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const sg = (x + y) & 1 ? -1 : 1; const i = (y * N + x) * 4; const a = 2 * Math.PI * y / N;
        err = Math.max(err, Math.abs(buf[i] * sg - Math.cos(a)), Math.abs(buf[i + 1] * sg - Math.sin(a)));
      }
      tex.dispose();
      if (!Number.isFinite(err)) err = Infinity;
      return { ok: err < 1e-3, maxError: err };
    },
    cur(c) { return out[c][frame & 1]; },
    readTile(c) {   // half-float displacement of cascade c (for checks): Float32Array N*N*4
      const rt = out[c][frame & 1]; const raw16 = new Uint16Array(N * N * 4); const gl = renderer.getContext();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);   // three's async read-back can leave its pack buffer bound: a sync read then fails and returns zeros
      renderer.readRenderTargetPixels(rt, 0, 0, N, N, raw16);
      const f = new Float32Array(raw16.length); for (let i = 0; i < f.length; i++) f[i] = THREE.DataUtils.fromHalfFloat(raw16[i]); return f;
    },
    dispose() {
      h0.dispose(); pp.forEach((r) => r.dispose()); out.forEach((p) => p.forEach((r) => r.dispose())); bfTex.dispose(); noiseTex.dispose();
      [mSpec, mEvolve, mFFT, mAsm].forEach((m) => m.dispose()); tri.dispose();
    },
  };
  sim.pass = pass; sim.begin = begin; sim.end = end; sim.raw = raw;
  return sim;
}

// exact 1D squared distance transform (Felzenszwalb), used twice per axis for the shore distance field
function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
function edt2d(mask, n) {        // distance (texels) from each cell to the nearest cell where mask is 1
  const g = new Float64Array(n * n); for (let i = 0; i < n * n; i++) g[i] = mask[i] ? 0 : 1e20;
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < n; x++) { for (let y = 0; y < n; y++) f[y] = g[y * n + x]; edt1d(f, n, d, v, z); for (let y = 0; y < n; y++) g[y * n + x] = d[y]; }
  for (let y = 0; y < n; y++) { for (let x = 0; x < n; x++) f[x] = g[y * n + x]; edt1d(f, n, d, v, z); for (let x = 0; x < n; x++) g[y * n + x] = Math.sqrt(d[x]); }
  return g;
}
function boxBlur(a, n, r, comps = 1, stride = 1, off = 0) {   // in place, separable, clamp-to-edge
  const tmp = new Float32Array(n);
  for (let pass = 0; pass < 2; pass++) for (let line = 0; line < n; line++) {
    for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) { const q = clamp(i + j, 0, n - 1); s += a[(pass ? q * n + line : line * n + q) * stride + off]; } tmp[i] = s / (2 * r + 1); }
    for (let i = 0; i < n; i++) a[(pass ? i * n + line : line * n + i) * stride + off] = tmp[i];
  }
}

// ------------------------------------------------------------------ createOcean
export function createOcean(opts = {}) {
  const pre = OCEAN_PRESETS[opts.preset] || OCEAN_PRESETS.open;
  const o = {
    level: 0, size: 4000, horizon: 24000, mode: 'fft', cascades: 3, cascadeSizes: [1000, 80, 7], seed: 1, fetch: 1e5, swellFetch: 8e5, gamma: 3.3, seaDepth: 500,
    foamDecay: 3.5, speed: 1, shoreFoam: 2.5, shoreWaves: 1, depth: 40, depthArea: null, depthResolution: null, reflection: false, shadows: true,
    absorption: [0.42, 0.085, 0.033], sssColor: null, stormWind: 24, weather: null, ...pre, ...opts,
  };
  const { renderer, scene } = o;
  // a lens terrain (given, or the one in the scene) is the seabed: its heights, its extent for the shore field, its sand for the swash
  const terrain = o.terrain || (!o.groundAt && !o.heightAt && !o.depthAt && scene && scene.userData && scene.userData.lensTerrain) || null;
  if (terrain && !o.groundAt && !o.depthAt && typeof terrain.heightAt === 'function') {
    o.groundAt = (x, z) => terrain.heightAt(x, z);
  }
  const areaGiven = !!o.depthArea;
  o.wind = Math.max(0.5, o.wind); o.swellWind = Math.max(0.5, o.swellWind); o.fetch = Math.max(1000, o.fetch); o.swellFetch = Math.max(1000, o.swellFetch);
  const C = clamp(o.cascades | 0, 1, 3); const Ls = o.cascadeSizes.slice(0, C);
  const band = [C > 1 ? 2 * Math.PI / Ls[1] * 6 : 1e9, C > 2 ? 2 * Math.PI / Ls[2] * 6 : 1e9];   // non-overlapping wavenumber bands, boundary factor 6
  const quality = o.quality || currentQuality();
  const tierN = { low: 64, medium: 128, high: 256, ultra: 256 };
  let N = typeof o.resolution === 'number' ? o.resolution : tierN[o.resolution] || (quality && tierN[quality.tier]) || 256;
  N = 2 ** clamp(Math.round(Math.log2(N)), 5, 9);

  const st = { wind: o.wind, dir: o.windDirection, chop: o.choppiness, foam: o.foam, scale: 1, specWind: -1, specDir: 0, fitWind: -1, fitDir: 0, specAge: 0 };
  const specs = () => [specOf(st.wind, o.fetch, st.dir, st.scale, 0, 0.5, o.gamma), o.swell > 0 ? specOf(o.swellWind, o.swellFetch, o.swellDirection, st.scale * o.swell, 1, 1, o.gamma) : null];
  if (opts.waveHeight) { const hs = 4 * Math.sqrt(m0Of(specs().filter(Boolean), o.seaDepth)); st.scale = (opts.waveHeight / Math.max(hs, 1e-3)) ** 2; }

  const wa0 = THREE.MathUtils.degToRad(st.dir);
  const U = {
    uOcTime: { value: 0 }, uOcLevel: { value: o.level }, uOcDeep: { value: o.depth }, uOcCam: { value: new THREE.Vector3() },
    uOcShore: { value: null }, uOcShoreRect: { value: new THREE.Vector4(0, 0, 1, 0) }, uOcShoreW: { value: new THREE.Vector4(0.6, 25, 9, 0.5) },
    uOcD0: { value: null }, uOcD1: { value: null }, uOcD2: { value: null }, uOcS0: { value: null }, uOcS1: { value: null }, uOcS2: { value: null },
    uOcL: { value: new THREE.Vector3(Ls[0], Ls[1] || 1, Ls[2] || 1) }, uOcN: { value: N },
    uOcW: { value: Array.from({ length: NW }, () => new THREE.Vector4()) }, uOcW2: { value: Array.from({ length: NW }, () => new THREE.Vector4(0, 0, 0, 1)) },
    uOcDetail: { value: createWaterDetailTexture() }, uOcBreaker: { value: null }, uOcWind: { value: new THREE.Vector2(Math.cos(wa0), Math.sin(wa0)) },
    uOcFoam: { value: st.foam }, uOcShoreFoam: { value: o.shoreFoam }, uOcWaveH: { value: 1 }, uOcDetailAmt: { value: 1 },
    uOcDeepColor: { value: new THREE.Color(o.deepColor) }, uOcBottom: { value: new THREE.Color(o.bottomColor) }, uOcAbsorb: { value: new THREE.Vector3(...o.absorption) },
    uOcSSS: { value: o.sssColor ? new THREE.Color(o.sssColor) : new THREE.Color().setRGB(0.28, 0.62, 0.55) }, uOcClarity: { value: o.clarity },
    uOcSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.3).normalize() }, uOcSunColor: { value: new THREE.Color(3, 3, 3) },
    uOcSkyH: { value: new THREE.Color('#b9cad6') }, uOcSkyZ: { value: new THREE.Color('#3f6f9e') },
    uOcReflMatrix: { value: new THREE.Matrix4() }, uOcRefl: { value: null },
  };
  // a 1x1 black texture so samplers are never unbound before the first frame
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); black.needsUpdate = true;
  for (const k of ['uOcShore', 'uOcD0', 'uOcD1', 'uOcD2', 'uOcS0', 'uOcS1', 'uOcS2', 'uOcBreaker']) U[k].value = black;

  // ---- the FFT sea, if this GPU can (float targets + the impulse self-test)
  if (!renderer && o.mode !== 'gerstner') console.warn('[ocean] no renderer passed: drawing the cheaper Gerstner sea. Use createOcean({ renderer, scene, sky, ... }) for the FFT ocean.');
  let mode = o.mode === 'gerstner' || !renderer ? 'gerstner' : 'fft'; let sim = null; let selfTest = { ok: false, maxError: NaN, reason: mode === 'gerstner' ? (renderer ? 'mode gerstner' : 'no renderer') : '' };
  if (mode === 'fft') {
    try {
      const gl = renderer.getContext();
      if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) throw new Error('needs WebGL2');
      if (!renderer.extensions.has('EXT_color_buffer_float')) throw new Error('no float render targets');
      sim = createSim(renderer, N, C, U, o.seed);
      selfTest = sim.test();
      if (!selfTest.ok) throw new Error('FFT self-test failed, max error ' + selfTest.maxError);
    } catch (e) {
      console.warn('[ocean] FFT sea unavailable, using the Gerstner sea:', e.message);
      if (sim) sim.dispose(); sim = null; mode = 'gerstner'; selfTest.ok = false; selfTest.reason = e.message;
    }
  }
  U.uOcDetailAmt.value = mode === 'fft' ? 0.55 : 1.6;

  // ---- spectrum -> GPU h0, CPU proxy waves, Gerstner set, shore wave numbers
  let pairs = [];      // CPU proxy: the strongest +-k pairs { kx, kz, k, w, a, b, c, d } (h0 and conj h0(-k))
  const gw = [];        // Gerstner waves (also the fallback sea)
  let hs = 1;
  function fitPairs(S) {
    const out = []; const noise = sim.noise;
    for (const [c, K, kcap] of [[0, 128, Infinity], [1, 40, 1.3]]) {
      if (c >= C) continue;
      const L = Ls[c], dk = 2 * Math.PI / L; const kmin = c ? band[c - 1] : 0, kmax = Math.min(c < C - 1 ? band[c] : 1e9, kcap);
      const nmax = Math.min(N / 2 - 1, Math.ceil(kmax / dk)); const cand = [];
      for (let j = 0; j <= nmax; j++) for (let i = -nmax; i <= nmax; i++) {
        if (j === 0 && i <= 0) continue;
        const kx = i * dk, kz = j * dk, k = Math.hypot(kx, kz); if (k < Math.max(kmin, 1e-6) || k >= kmax) continue;
        const o1 = ((c * N + j + N / 2) * N + i + N / 2) * 4, o2 = ((c * N + N / 2 - j) * N + N / 2 - i) * 4;
        const A1 = Math.sqrt(specK(kx, kz, S, o.seaDepth)) * dk * 0.5, A2 = Math.sqrt(specK(-kx, -kz, S, o.seaDepth)) * dk * 0.5;
        const p = { kx, kz, k, w: omegaQ(k, o.seaDepth), a: noise[o1] * A1, b: noise[o1 + 1] * A1, c: noise[o2] * A2, d: -noise[o2 + 1] * A2, i, j, cas: c };
        p.E = p.a * p.a + p.b * p.b + p.c * p.c + p.d * p.d; cand.push(p);
      }
      cand.sort((p, q) => q.E - p.E); out.push(...cand.slice(0, K));
    }
    pairs = out; ptime = NaN;
  }
  function refreshPairs(S) {        // same components, new amplitudes (wind ramps)
    const noise = sim.noise;
    for (const p of pairs) {
      const dk = 2 * Math.PI / Ls[p.cas]; const o1 = ((p.cas * N + p.j + N / 2) * N + p.i + N / 2) * 4, o2 = ((p.cas * N + N / 2 - p.j) * N + N / 2 - p.i) * 4;
      const A1 = Math.sqrt(specK(p.kx, p.kz, S, o.seaDepth)) * dk * 0.5, A2 = Math.sqrt(specK(-p.kx, -p.kz, S, o.seaDepth)) * dk * 0.5;
      p.a = noise[o1] * A1; p.b = noise[o1 + 1] * A1; p.c = noise[o2] * A2; p.d = -noise[o2 + 1] * A2;
    }
    ptime = NaN;
  }
  function buildGerstner(S) {        // 8 waves fitted to the spectrum: the peak wavelength, the significant height, the wind direction
    const wp = S[0].wp; const Lp = opts.waveLength || 2 * Math.PI * G / (wp * wp) * 1.5; const wa = THREE.MathUtils.degToRad(st.dir);
    let sumL = 0; for (let i = 0; i < NW; i++) sumL += Lp * Math.pow(0.72, i);
    const steep = (hs / 1.4) / sumL; const chop = Math.min(1, st.chop / 2); gw.length = 0;
    for (let i = 0; i < NW; i++) {
      const L = Lp * Math.pow(0.72, i); const k = 2 * Math.PI / L; const A = steep * L; const a = wa + SPREAD[i];
      const w = { dx: Math.cos(a), dz: Math.sin(a), A, k, w: Math.sqrt(G * k), Q: chop / (k * A * NW), ph: PHASE[i], L }; gw.push(w);
      U.uOcW.value[i].set(w.dx, w.dz, w.A, w.k); U.uOcW2.value[i].set(w.Q, w.w, w.ph, w.L);
    }
  }
  function applySpectrum() {
    const S = specs(); const Sf = S.filter(Boolean);
    hs = 4 * Math.sqrt(m0Of(Sf, o.seaDepth)); U.uOcWaveH.value = hs; api.waveHeight = hs;
    // shore waves: height from the sea state, period from the dominant sea
    const swellE = S[1] ? m0Of([S[1]], o.seaDepth) : 0, windE = m0Of([S[0]], o.seaDepth);
    const Tp = 2 * Math.PI / (swellE > windE ? S[1].wp : S[0].wp);
    const H = clamp(hs * 0.55, 0.12, 2.2) * o.shoreWaves; const Ts = clamp(Tp, 5, 14);
    U.uOcShoreW.value.set(Math.max(H, 0.01), clamp(Ts * Math.sqrt(G * 2.5), 12, 45), Ts, o.shoreWaves > 0 ? 0.25 + 0.5 * H : 0);
    U.uOcWind.value.set(Math.cos(THREE.MathUtils.degToRad(st.dir)), Math.sin(THREE.MathUtils.degToRad(st.dir)));
    if (sim) {
      sim.spectrum(S, Ls, band, o.seaDepth);
      const big = st.fitWind < 0 || Math.abs(st.wind - st.fitWind) > 0.25 * st.fitWind || Math.abs(st.dir - st.fitDir) > 12;
      if (big) { fitPairs(Sf); st.fitWind = st.wind; st.fitDir = st.dir; } else refreshPairs(Sf);
    }
    buildGerstner(S);
    st.specWind = st.wind; st.specDir = st.dir; st.specAge = 0;
  }

  // ---- material
  const material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, ior: 1.333, specularIntensity: 1 });
  material.defines = Object.assign(material.defines || {}, { OC_CASCADES: C });
  if (mode === 'fft') material.defines.OC_FFT = '';
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <beginnormal_vertex>', VERT_NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = ocPos_;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(oN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += oSSS;')
      .replace('#include <lights_fragment_end>', FRAG_LIGHTS_END);
  };
  material.customProgramCacheKey = () => 'lens-ocean2|' + JSON.stringify(material.defines);

  const R = Math.min(o.size * 0.95, 3800 * o.size / 4000);
  const mesh = new THREE.Mesh(radialGrid(R, Math.max(o.horizon, o.size * 1.5)), material);
  mesh.name = 'lens-ocean'; mesh.frustumCulled = false; mesh.receiveShadow = !!o.shadows; mesh.renderOrder = -10;
  if (scene) scene.add(mesh);

  // ---- shore field: depth, signed distance to the shoreline and its normal, sampled from groundAt/depthAt (coarse first, refined along the coast)
  let shore = null;      // { n, x0, z0, size, depth, dist, nx, nz }
  let shoreJob = null; let breaker = null;
  function autoArea(fn) {      // no depthArea given: find the shallows and land on a coarse grid and cover them (with a margin)
    for (let R0 = 1500; R0 <= 12000; R0 *= 2) {
      const g = 40, step = 2 * R0 / g; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, edge = false;
      for (let j = 0; j <= g; j++) for (let i = 0; i <= g; i++) {
        const x = -R0 + i * step, z = -R0 + j * step; if (fn(x, z) > 15) continue;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); if (i === 0 || j === 0 || i === g || j === g) edge = true;
      }
      if (x0 === Infinity) return null;
      if (!edge || R0 >= 12000) return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, size: Math.max(x1 - x0, z1 - z0) + 2 * step + 160 };
    }
    return null;
  }
  function setDepth(fn) {
    shoreJob = null; api.shoreReady = !fn;
    if (fn && !areaGiven) { const a = autoArea(fn); if (a) o.depthArea = a; else fn = null; }
    if (!fn) { shore = null; U.uOcShoreRect.value.w = 0; disposeBreaker(); api.shoreReady = true; return; }
    shoreJob = shoreBuilder(fn);
  }
  function* shoreBuilder(depthFn) {
    const A = o.depthArea; const size = A.size ?? 3600;   // auto resolution: texels of ~4 m (a 2 km island: 512, a 3-4 km one: 1024)
    const n = 2 ** clamp(Math.round(Math.log2(o.depthResolution || clamp(size / 4, 512, 1024))), 6, 10);
    const x0 = (A.x ?? 0) - size / 2, z0 = (A.z ?? 0) - size / 2; const cs = 4; const nc = n / cs + 1;
    const X = (i) => x0 + (Math.min(i, n - 1) + 0.5) / n * size;
    const coarse = new Float32Array(nc * nc); let calls = 0;
    for (let j = 0; j < nc; j++) for (let i = 0; i < nc; i++) { coarse[j * nc + i] = depthFn(X(i * cs), X(j * cs)); if (++calls % 64 === 0) yield; }
    const depth = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const ci = Math.min(Math.floor(i / cs), nc - 2), cj = Math.min(Math.floor(j / cs), nc - 2); const fx = (i - ci * cs) / cs, fy = (j - cj * cs) / cs;
      const a = coarse[cj * nc + ci], b = coarse[cj * nc + ci + 1], c = coarse[(cj + 1) * nc + ci], d = coarse[(cj + 1) * nc + ci + 1];
      depth[j * n + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    }
    // refine every coarse cell (and its neighbours) that holds the waterline or the swash zone
    const hot = new Uint8Array(nc * nc);
    for (let j = 0; j < nc - 1; j++) for (let i = 0; i < nc - 1; i++) {
      const v = [coarse[j * nc + i], coarse[j * nc + i + 1], coarse[(j + 1) * nc + i], coarse[(j + 1) * nc + i + 1]];
      if (Math.min(...v) < 4 && Math.max(...v) > -4) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < nc - 1 && jj < nc - 1) hot[jj * nc + ii] = 1; }
    }
    for (let j = 0; j < nc - 1; j++) for (let i = 0; i < nc - 1; i++) if (hot[j * nc + i]) {
      for (let y = j * cs; y < Math.min(n, j * cs + cs); y++) for (let x = i * cs; x < Math.min(n, i * cs + cs); x++) {
        if (x % cs === 0 && y % cs === 0) continue;
        depth[y * n + x] = depthFn(X(x), X(y)); if (++calls % 64 === 0) yield;
      }
    }
    // signed distance to the shoreline (m, + offshore), then the offshore normal (smoothed gradient)
    const land = new Uint8Array(n * n), water = new Uint8Array(n * n);
    for (let i = 0; i < n * n; i++) { land[i] = depth[i] <= 0 ? 1 : 0; water[i] = 1 - land[i]; }
    let rim = 0; for (let i = 0; i < n; i++) rim += depth[i] < 4 || depth[(n - 1) * n + i] < 4 || depth[i * n] < 4 || depth[i * n + n - 1] < 4 ? 1 : 0;
    if (rim > n * 0.02) console.warn(`[ocean] the coast runs past depthArea ({ x: ${A.x ?? 0}, z: ${A.z ?? 0}, size: ${size} }): the shallows and surf stop at its edge. Pass a bigger depthArea, or leave it out and the ocean finds the coast itself.`);
    yield;
    const toLand = edt2d(land, n); yield; const toWater = edt2d(water, n); yield;
    const texel = size / n; const dist = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) dist[i] = (land[i] ? -(toWater[i] - 0.5) : toLand[i] - 0.5) * texel;
    boxBlur(dist, n, 1);
    const nrm = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const gx = dist[j * n + Math.min(i + 1, n - 1)] - dist[j * n + Math.max(i - 1, 0)], gz = dist[Math.min(j + 1, n - 1) * n + i] - dist[Math.max(j - 1, 0) * n + i];
      nrm[(j * n + i) * 2] = gx; nrm[(j * n + i) * 2 + 1] = gz;
    }
    yield;
    const br = Math.max(1, Math.round(6 / texel)); boxBlur(nrm, n, br, 2, 2, 0); boxBlur(nrm, n, br, 2, 2, 1);
    for (let i = 0; i < n * n; i++) { const l = Math.hypot(nrm[i * 2], nrm[i * 2 + 1]) || 1; nrm[i * 2] /= l; nrm[i * 2 + 1] /= l; }
    const half = new Uint16Array(n * n * 4); const h = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < n * n; i++) { half[i * 4] = h(depth[i]); half[i * 4 + 1] = h(clamp(dist[i], -6e4, 6e4)); half[i * 4 + 2] = h(nrm[i * 2]); half[i * 4 + 3] = h(nrm[i * 2 + 1]); }
    const tex = new THREE.DataTexture(half, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
    if (U.uOcShore.value !== black) U.uOcShore.value.dispose();
    U.uOcShore.value = tex; U.uOcShoreRect.value.set(x0, z0, 1 / size, 1);
    shore = { n, x0, z0, size, depth, dist, nrm };
    makeBreaker(n >> 1);
    api.shoreReady = true;
  }
  function runShore(budgetMs) {
    if (!shoreJob) return; const end = performance.now() + budgetMs;
    while (performance.now() < end) { if (shoreJob.next().done) { shoreJob = null; break; } }
  }
  function makeBreaker(res) {
    disposeBreaker(); if (!renderer || mode !== 'fft' && !renderer.extensions.has('EXT_color_buffer_float')) return;
    const mk = () => new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
    const helper = sim || createPassHelper(renderer);
    const mat = helper.raw(BREAKER_FRAG, Object.assign({ uPrev: { value: null }, uDt: { value: 1 / 30 }, uDrift: { value: 3.2 }, uLife: { value: 6 }, uWind: U.uOcWind }, U));
    breaker = { rt: [mk(), mk()], mat, helper, acc: 0, i: 0, own: !sim };
  }
  function disposeBreaker() {
    if (!breaker) return; breaker.rt.forEach((r) => r.dispose()); breaker.mat.dispose(); if (breaker.own) breaker.helper.dispose(); breaker = null; U.uOcBreaker.value = black;
  }
  function stepBreaker(dt) {
    if (!breaker) return; breaker.acc += dt; let steps = 0;
    while (breaker.acc >= 1 / 30 && steps < 3) {
      breaker.acc -= 1 / 30; steps++;
      const src = breaker.rt[breaker.i & 1], dst = breaker.rt[1 - (breaker.i & 1)]; breaker.i++;
      breaker.mat.uniforms.uPrev.value = src.texture; const s = breaker.helper.begin(); breaker.helper.pass(breaker.mat, dst); breaker.helper.end(s);
      U.uOcBreaker.value = dst.texture;
    }
    if (breaker.acc > 1) breaker.acc = 0;
  }
  function shoreAt(x, z, out) {       // CPU twin of ocShore (bilinear over the same texels)
    if (!shore) { out[0] = o.depth; out[1] = 1e4; out[2] = 0; out[3] = 0; return out; }
    const { n, x0, z0, size, depth, dist, nrm } = shore; const u = (x - x0) / size, v = (z - z0) / size;
    const cu = clamp(u, 0, 1) * n - 0.5, cv = clamp(v, 0, 1) * n - 0.5;
    const i0 = clamp(Math.floor(cu), 0, n - 1), j0 = clamp(Math.floor(cv), 0, n - 1), i1 = Math.min(i0 + 1, n - 1), j1 = Math.min(j0 + 1, n - 1);
    const fx = clamp(cu - i0, 0, 1), fy = clamp(cv - j0, 0, 1);
    const bl = (arr, s, k) => (arr[(j0 * n + i0) * s + k] * (1 - fx) + arr[(j0 * n + i1) * s + k] * fx) * (1 - fy) + (arr[(j1 * n + i0) * s + k] * (1 - fx) + arr[(j1 * n + i1) * s + k] * fx) * fy;
    const t = ss(0, 0.1, Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) - 0.5);
    out[0] = bl(depth, 1, 0) * (1 - t) + o.depth * t; out[1] = bl(dist, 1, 0) * (1 - t) + 1e4 * t; out[2] = bl(nrm, 2, 0) * (1 - t); out[3] = bl(nrm, 2, 1) * (1 - t);
    return out;
  }
  function depthAt(x, z) { return shoreAt(x, z, SH)[0]; }

  // ---- CPU twins of ocDamp / ocShoreWave / ocSwash
  const SW = U.uOcShoreW.value; const SH = [0, 0, 0, 0], SH2 = [0, 0, 0, 0];
  const damp = (d) => clamp(Math.pow(14 / Math.max(d, 0.6), 0.25), 1, 1.3) * ss(-0.3, 3.5, d) * (0.3 + 0.7 * ss(1, 9, d));
  const phase = (x, z, s, t) => s / SW.y + t / SW.z + 0.9 * Math.sin(x * 0.0113 + z * 0.0061) + 0.7 * Math.sin(z * 0.0137 - x * 0.0053 + 1.7);
  function shoreWave(x, z, sh, t) {
    const d = sh[0], s = sh[1]; const env = (1 - ss(70, 150, s)) * ss(-1, 0.6, d); if (env <= 0) return 0;
    const db = SW.x / 0.78;
    const H = SW.x * (d > db ? clamp(Math.pow(db * 2.5 / d, 0.25), 0.55, 1.25) : 0.35 + 0.9 * clamp(d / db, 0, 1));
    const w = 0.3 + (0.1 - 0.3) * (1 - ss(db, db * 2.5, d));
    const u = fract(phase(x, z, s, t)); const f = u < w ? ss(0, w, u) : 1 - ss(w, 1, u);
    return env * H * (f - 0.35);
  }
  function swash(x, z, sh, t) {
    const zone = (1 - ss(6, 30, sh[1])) * ss(-90, -45, sh[1]); if (zone <= 0) return 0;
    const v = fract(phase(x, z, 0, t) - 0.1); const pump = v < 0.15 ? ss(0, 0.15, v) : Math.pow(1 - ss(0.15, 0.92, v), 1.5);
    return zone * SW.w * pump;
  }

  // ---- CPU waves: FFT proxy (strongest Fourier pairs of the drawn spectrum) or the exact Gerstner set
  let ptime = NaN; let pre2 = new Float32Array(0);
  function prepPairs(t) {
    if (t === ptime) return; ptime = t; if (pre2.length < pairs.length * 2) pre2 = new Float32Array(pairs.length * 2);
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i]; const ph = p.w * t; const c = Math.cos(ph), s = Math.sin(ph);
      pre2[i * 2] = p.a * c - p.b * s + p.c * c + p.d * s; pre2[i * 2 + 1] = p.a * s + p.b * c - p.c * s + p.d * c;
    }
  }
  const W = { x: 0, y: 0, z: 0, sx: 0, sz: 0 };
  const PX = { x: 0, y: 0, z: 0, sx: 0, sz: 0 };
  function proxy(px, pz, tw) {      // the strongest Fourier pairs of the drawn spectrum, evaluated exactly
    let x = 0, y = 0, z = 0, sx = 0, sz = 0; prepPairs(tw); const lam = st.chop;
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i]; const th = p.kx * px + p.kz * pz; const cs = Math.cos(th), sn = Math.sin(th); const hx = pre2[i * 2], hy = pre2[i * 2 + 1];
      const q = 2 * (hx * sn + hy * cs);
      y += 2 * (hx * cs - hy * sn); x += lam * p.kx / p.k * q; z += lam * p.kz / p.k * q; sx -= p.kx * q; sz -= p.kz * q;
    }
    PX.x = x; PX.y = y; PX.z = z; PX.sx = sx; PX.sz = sz; return PX;
  }
  // exact drawn field: the GPU displacement of the two big cascades read back asynchronously (only while heightAt / normalAt are in use)
  const rb = { want: -1e9, busy: false, off: false, data: null };
  const fh = THREE.DataUtils.fromHalfFloat;
  function requestReadback(tw) {
    if (!sim || rb.busy || rb.off || !renderer.readRenderTargetPixelsAsync || performance.now() - rb.want > 2000) return;
    const n = sim.N, K = Math.min(C, 2); const bufs = []; rb.busy = true; const owner = sim;
    const jobs = []; for (let c = 0; c < K; c++) { const b = new Uint16Array(n * n * 4); bufs.push(b); jobs.push(renderer.readRenderTargetPixelsAsync(sim.cur(c), 0, 0, n, n, b)); }
    Promise.all(jobs).then(() => { if (sim === owner) rb.data = { bufs, t: tw, n }; rb.busy = false; }, () => { rb.busy = false; rb.off = true; });
  }
  function rbAt(buf, n, L, px, pz, ch) {
    const u = px / L * n, v = pz / L * n; const i0 = Math.floor(u), j0 = Math.floor(v); const fx = u - i0, fy = v - j0;
    const a = ((i0 % n) + n) % n, b = (a + 1) % n, c = ((j0 % n) + n) % n, d = (c + 1) % n;
    return (fh(buf[(c * n + a) * 4 + ch]) * (1 - fx) + fh(buf[(c * n + b) * 4 + ch]) * fx) * (1 - fy) + (fh(buf[(d * n + a) * 4 + ch]) * (1 - fx) + fh(buf[(d * n + b) * 4 + ch]) * fx) * fy;
  }
  function waves(px, pz, t) {
    let x = 0, y = 0, z = 0, sx = 0, sz = 0;
    if (mode === 'fft') {
      const tw = ((t % LOOP) + LOOP) % LOOP; const R = rb.data;
      if (R && Math.abs(tw - R.t) < 2) {      // exact (a frame or two old) + how the proxy moved since then
        for (let c = 0; c < R.bufs.length; c++) {
          const L = Ls[c], b = R.bufs[c], h = L / R.n;
          x += rbAt(b, R.n, L, px, pz, 0); y += rbAt(b, R.n, L, px, pz, 1); z += rbAt(b, R.n, L, px, pz, 2);
          sx += (rbAt(b, R.n, L, px + h, pz, 1) - rbAt(b, R.n, L, px - h, pz, 1)) / (2 * h); sz += (rbAt(b, R.n, L, px, pz + h, 1) - rbAt(b, R.n, L, px, pz - h, 1)) / (2 * h);
        }
        const a = proxy(px, pz, tw); const ax = a.x, ay = a.y, az = a.z, asx = a.sx, asz = a.sz; const p0 = proxy(px, pz, R.t);
        x += ax - p0.x; y += ay - p0.y; z += az - p0.z; sx += asx - p0.sx; sz += asz - p0.sz;
      } else { const a = proxy(px, pz, tw); x = a.x; y = a.y; z = a.z; sx = a.sx; sz = a.sz; }
    } else {
      const cam = U.uOcCam.value; const rr = Math.hypot(px - cam.x, pz - cam.z); let ny = 1;
      for (const w of gw) {
        const A = w.A * (1 - ss(w.L * 4, w.L * 10, rr)); const th = w.k * (w.dx * px + w.dz * pz) - w.w * t + w.ph; const s = Math.sin(th), c = Math.cos(th);
        x += w.Q * A * w.dx * c; z += w.Q * A * w.dz * c; y += A * s; sx += w.dx * w.k * A * c; sz += w.dz * w.k * A * c; ny -= w.Q * w.k * A * s;
      }
      sx /= Math.max(ny, 0.2); sz /= Math.max(ny, 0.2);
    }
    W.x = x; W.y = y; W.z = z; W.sx = sx; W.sz = sz; return W;
  }
  const D = { x: 0, y: 0, z: 0, sx: 0, sz: 0 };
  function displace(px, pz, t) {
    const sh = shoreAt(px, pz, SH); const ts = t * o.speed; const w = waves(px, pz, ts); const k = damp(sh[0]);
    D.x = w.x * k; D.y = w.y * k + shoreWave(px, pz, sh, ts) + swash(px, pz, sh, ts); D.z = w.z * k; D.sx = w.sx * k; D.sz = w.sz * k;
    if (sh[1] < 160 && shore) {
      const e = 0.5; SH2[0] = sh[0]; SH2[1] = sh[1] + e; const a = shoreWave(px + sh[2] * e, pz + sh[3] * e, SH2, ts); SH2[1] = sh[1] - e; const b = shoreWave(px - sh[2] * e, pz - sh[3] * e, SH2, ts);
      D.sx += sh[2] * (a - b) / (2 * e); D.sz += sh[3] * (a - b) / (2 * e);
    }
    return D;
  }
  function solve(x, z, t) { let px = x, pz = z; for (let i = 0; i < 4; i++) { displace(px, pz, t); px = x - D.x; pz = z - D.z; } return displace(px, pz, t); }

  // ---- exact drawn heights, a frame late (probe pass + readback)
  let probe = null;
  function readHeights(points) {
    if (!sim) return Promise.resolve(Float32Array.from(points, (p) => api.heightAt(p[0], p[1])));
    if (!probe) {
      const pts = Array.from({ length: 64 }, () => new THREE.Vector2());
      const mat = sim.raw(PROBE_FRAG, Object.assign({ uPts: { value: pts } }, U)); mat.defines = { OC_FFT: '', OC_CASCADES: C };
      probe = { mat, rt: new THREE.WebGLRenderTarget(64, 1, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }) };
    }
    const out = new Float32Array(points.length); const buf = new Float32Array(64 * 4); const jobs = [];
    for (let s = 0; s < points.length; s += 64) {
      const n = Math.min(64, points.length - s); for (let i = 0; i < n; i++) probe.mat.uniforms.uPts.value[i].set(points[s + i][0], points[s + i][1]);
      const b = sim.begin(); sim.pass(probe.mat, probe.rt); sim.end(b);
      const done = () => { for (let i = 0; i < n; i++) out[s + i] = buf[i * 4]; };
      if (renderer.readRenderTargetPixelsAsync && points.length <= 64) jobs.push(renderer.readRenderTargetPixelsAsync(probe.rt, 0, 0, 64, 1, buf).then(done));
      else { renderer.readRenderTargetPixels(probe.rt, 0, 0, 64, 1, buf); done(); }
    }
    return Promise.all(jobs).then(() => out);
  }

  // ---- optional planar mirror (three's Reflector used as an offscreen pass)
  let reflector = null;
  if (o.reflection && renderer) {
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    reflector = new Reflector(new THREE.PlaneGeometry(1, 1), { textureWidth: Math.max(256, s.x >> 1), textureHeight: Math.max(256, s.y >> 1), clipBias: 0.02 });
    reflector.rotation.x = -Math.PI / 2; reflector.position.y = o.level; reflector.updateMatrixWorld(true);
    reflector.userData.inv = reflector.matrixWorld.clone().invert();
    U.uOcRefl.value = reflector.getRenderTarget().texture;
    material.defines.OC_PLANAR = ''; material.needsUpdate = true;
  }

  // ---- wet sand for any lit standard material (terrain): same shore field, same swash clock
  const wetU = { uOcTime: U.uOcTime, uOcLevel: U.uOcLevel, uOcDeep: U.uOcDeep, uOcShore: U.uOcShore, uOcShoreRect: U.uOcShoreRect, uOcShoreW: U.uOcShoreW };
  function wetSand(mat) {
    if (!mat || mat.userData.lensOceanWet) return false;
    const prev = mat.onBeforeCompile; const prevKey = mat.customProgramCacheKey;
    mat.onBeforeCompile = function (sh, r) {
      if (prev) prev.call(this, sh, r);
      if (!sh.fragmentShader.includes('#include <lights_physical_fragment>')) return;
      Object.assign(sh.uniforms, wetU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOcWP;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\n  vOcWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOcWP;\n' + WET_GLSL)
        .replace('#include <lights_physical_fragment>', '{ float oWet = lensOceanWet(vOcWP); diffuseColor.rgb *= mix(1.0, 0.52, oWet); roughnessFactor = mix(roughnessFactor, 0.14, oWet * 0.9); }\n#include <lights_physical_fragment>');
    };
    mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + '|lens-ocean-wet'; };
    mat.userData.lensOceanWet = true; mat.needsUpdate = true; return true;
  }

  // ---- quality knob: the FFT grid
  let knob = null;
  function resize(n) {
    if (!sim || n === N) return;
    sim.dispose(); rb.data = null; N = n; U.uOcN.value = N; sim = createSim(renderer, N, C, U, o.seed); st.fitWind = -1; applySpectrum();
    if (breaker) { breaker.helper = sim; }
    if (probe) { probe.mat.dispose(); probe.rt.dispose(); probe = null; }
  }
  if (sim) { const levels = [N, N >> 1, N >> 2].filter((v) => v >= 64); if (levels.length > 1) knob = registerKnob({ name: 'ocean', order: 50, levels, apply: (v) => resize(v) }); }

  const tmpV = new THREE.Vector3(); const clearC = new THREE.Color(); let warned = false;
  let sunLight = o.sky ? o.sky.sunLight : null;
  const api = {
    mesh, material, level: o.level, time: 0, mode, selfTest, waveHeight: 1, shoreReady: true,
    /** Water surface height y at world (x, z) and time t (seconds, default: the ocean's clock). */
    heightAt(x, z, t = api.time) { rb.want = performance.now(); return o.level + solve(x, z, t).y; },
    /** Unit surface normal at world (x, z) (into `out`, a Vector3, or a new one). */
    normalAt(x, z, t = api.time, out = new THREE.Vector3()) { rb.want = performance.now(); const d = solve(x, z, t); return out.set(-d.sx, 1, -d.sz).normalize(); },
    readHeights, depthAt,
    shoreDistanceAt(x, z) { return shoreAt(x, z, SH)[1]; },
    swashAt(x, z, t = api.time) { const sh = shoreAt(x, z, SH); return o.level + swash(x, z, sh, t * o.speed); },
    wetnessAt(x, z, y) {
      const sh = shoreAt(x, z, SH); if (!shore) return 0; const g = y ?? (o.level - sh[0]);
      const zone = ss(-110, -50, sh[1]) * (1 - ss(10, 40, sh[1])); const top = o.level + SW.w * 1.1 + 0.15; const now = o.level + swash(x, z, sh, api.time * o.speed);
      return zone * (1 - ss(top - 0.15, top + 0.25, g)) * (0.55 + 0.45 * (1 - ss(now, now + SW.w * 0.5 + 0.08, g)));
    },
    wetSand, wetness: { uniforms: wetU, glsl: WET_GLSL },
    setDepth(fn) { setDepth(fn); },
    /** Finish the shore field now (blocking) instead of a few ms a frame. */
    finishShore() { runShore(Infinity); },
    setWind(speed, dir) { if (speed != null) base.wind = st.wind = speed; if (dir != null) st.dir = dir; applySpectrum(); },
    setPreset(name) {
      const p = OCEAN_PRESETS[name]; if (!p) return;
      Object.assign(o, p); base.wind = st.wind = p.wind; st.dir = p.windDirection; st.chop = p.choppiness; st.foam = U.uOcFoam.value = p.foam;
      U.uOcDeepColor.value.set(p.deepColor); U.uOcBottom.value.set(p.bottomColor); U.uOcClarity.value = p.clarity; applySpectrum();
    },
    setWeather(v) { o.weather = v; },
    setChoppiness(l) { st.chop = l; buildGerstner(specs()); },
    setFoam(f) { st.foam = U.uOcFoam.value = f; },
    /** Every frame: advance the sea, follow the camera, track the key light, build the shore field a slice at a time. */
    update(dt, camera) {
      api.time += dt; const ts = api.time * o.speed; U.uOcTime.value = ts;
      if (camera) U.uOcCam.value.set(camera.position.x, 0, camera.position.z);
      if (!warned && camera) {
        warned = true;
        if (camera.far < 3000) console.warn(`[ocean] camera.far is ${camera.far}: the sea is cut off ${camera.far} m away. Use a far plane of 20000 (new THREE.PerspectiveCamera(55, w / h, 0.3, 20000)).`);
        if (!o.sky && !sunLight && scene) { let l = null; scene.traverse((c) => { if (!l && c.isDirectionalLight) l = c; }); if (!l) console.warn('[ocean] no sky and no DirectionalLight: no sun glint. Pass sky: createSky({ renderer, scene }) to createOcean.'); }
        if (!scene && !mesh.parent) console.warn('[ocean] no scene passed: add ocean.mesh to your scene, or pass scene to createOcean.');
      }
      // weather: a storm's intensity ramps the wind (and the whitecaps)
      if (o.weather != null) {
        const wi = typeof o.weather === 'number' ? o.weather : (o.weather.intensity ?? 0);
        const target = base.wind + (Math.max(base.wind, o.stormWind) - base.wind) * ss(0.25, 1, wi);
        st.wind += (target - st.wind) * (1 - Math.exp(-dt / 6));
        U.uOcFoam.value = st.foam + (1 - st.foam) * ss(0.4, 1, wi);
      }
      st.specAge += dt;
      if (Math.abs(st.wind - st.specWind) > 0.15 && st.specAge > 0.4) applySpectrum();
      if (!sunLight && scene) scene.traverse((c) => { if (!sunLight && c.isDirectionalLight) sunLight = c; });
      if (o.sky) U.uOcSunDir.value.copy(o.sky.lightDirection || o.sky.sunDirection);
      else if (sunLight) U.uOcSunDir.value.copy(tmpV.copy(sunLight.position).sub(sunLight.target.position).normalize());
      if (sunLight) U.uOcSunColor.value.copy(sunLight.color).multiplyScalar(sunLight.intensity);
      if (scene && scene.fog) U.uOcSkyH.value.copy(scene.fog.color);
      if (shoreJob) runShore(api.shoreReady ? 4 : 12);
      if (sim) { const tw = ((ts % LOOP) + LOOP) % LOOP; sim.step(tw, dt * o.speed, st.chop, o.foamDecay); requestReadback(tw); }
      stepBreaker(dt * o.speed);
      if (reflector && camera && scene) {
        const a = renderer.getClearAlpha(); renderer.getClearColor(clearC);
        renderer.setClearColor(0x000000, 0); mesh.visible = false;
        reflector.onBeforeRender(renderer, scene, camera);
        mesh.visible = true; renderer.setClearColor(clearC, a);
        U.uOcReflMatrix.value.copy(reflector.material.uniforms.textureMatrix.value).multiply(reflector.userData.inv);
      }
    },
    /** Checks (for tests): the self-test result, and the measured vs spectrum significant height of the FFT sea. */
    stats() {
      const r = { mode, N, cascades: C, selfTest, hsSpectrum: hs, pairs: pairs.length };
      if (sim) { let v = 0; for (let c = 0; c < C; c++) { const f = sim.readTile(c); let m = 0, q = 0; for (let i = 0; i < N * N; i++) { m += f[i * 4 + 1]; q += f[i * 4 + 1] ** 2; } v += q / (N * N) - (m / (N * N)) ** 2; } r.hsMeasured = 4 * Math.sqrt(v); }
      return r;
    },
    dispose() {
      if (scene) scene.remove(mesh);
      mesh.geometry.dispose(); material.dispose(); U.uOcDetail.value.dispose(); black.dispose();
      if (U.uOcShore.value && U.uOcShore.value !== black) U.uOcShore.value.dispose();
      if (reflector) reflector.dispose(); if (sim) sim.dispose(); disposeBreaker(); if (knob) knob.off();
      if (probe) { probe.mat.dispose(); probe.rt.dispose(); }
    },
  };
  const base = { wind: st.wind };
  applySpectrum();
  if (o.depthAt) setDepth(o.depthAt);
  else if (o.groundAt || o.heightAt) { const g = o.groundAt || o.heightAt; setDepth((x, z) => o.level - g(x, z)); } // heightAt: the name every other part uses
  if (terrain && typeof terrain.useOcean === 'function') terrain.useOcean(api);   // wet sand from the swash; the terrain's own simple sea turns off
  else if (terrain && terrain.material) wetSand(terrain.material);
  if (shoreJob) runShore(60);     // a first slice now; the rest a few ms a frame (shoreReady turns true when done)
  return api;
}

// a pass runner for the breaker foam when the FFT sim is not there (Gerstner mode)
function createPassHelper(renderer) {
  const scene = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri); quad.frustumCulled = false; scene.add(quad);
  return {
    raw: (frag, uniforms) => new THREE.RawShaderMaterial({ vertexShader: PASS_VERT, fragmentShader: frag, uniforms, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false }),
    pass: (m, rt) => { quad.material = m; renderer.setRenderTarget(rt); renderer.render(scene, cam); },
    begin: () => ({ rt: renderer.getRenderTarget() }), end: (s) => renderer.setRenderTarget(s.rt),
    dispose: () => tri.dispose(),
  };
}
