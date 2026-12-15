/**
 * lens-graphics/sky.js: a physically based sky that lights the whole scene, day and night, for three.js r160 and later (WebGL2).
 *
 * One call gives a full sky dome from a real atmosphere (single scattering through a 100 km shell, planet 6371 km: Rayleigh air, Mie haze and ozone, plus a
 * multiple-scattering term), baked on the GPU into a 512x160 sky-view table only when the sun, the moon or the camera height move; the sun's colour from the
 * light's own path through the air (white at noon, gold then a long red at sunset, gone behind the planet's shadow at dusk: the blue hour and the pink Earth's
 * shadow come out by themselves); a phase-lit moon with earthshine; four layers of twinkling stars washed out by the moonlit sky; a Milky Way with its dust
 * lanes; ray-marched northern lights; a sunlit cloud layer whose shadows drift over the ground; the key light (sun by day, moon at night), a sky/ground fill
 * light, the fog colour and an environment map, all from the same sky. And, on every built-in material (MeshStandard/Physical/Lambert/Phong/Toon/Basic,
 * and every onBeforeCompile material built on them: terrain, grass, foliage, buildings), with no work from the caller: aerial perspective (distant things
 * fade into the sky's own colour through air that thins with height), cloud shadows on the direct light, and the eye's night (Purkinje) shift.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   const sky = createSky({ renderer, scene, time: 9.5 });   // adds the dome and the lights, sets scene.environment and scene.fog, turns aerial perspective on
 *   // every frame:
 *   sky.update(dt, camera);                                  // drifts clouds, runs shooting stars, keeps the dome on the camera, re-bakes the sky when it changed
 *   sky.setTime(18.2);                                       // sunset; sky.time += dt * speed for a running clock (or autoTime: true)
 *   sky.setMoonPhase(0.25); sky.setAurora(0.8);              // a half moon lights less; northern lights at night
 *   sky.setHaze(2.5);                                        // a hazy summer day: whiter sky, mountains melt into the distance
 *
 * Options (all optional): time (hours, 9.5), dayLength (seconds a full day takes when `autoTime` is on, 600), autoTime (false), clouds (0..1 cover, 0.45),
 * stars (true), nebula (true: the Milky Way), aurora (0..1 northern lights at night, toward -Z, 0 none), shootingStars (true), moonPhase (0..1: 0 new,
 * 0.5 full, 0.5), nightLight (how readable the night is: 1; 0 physically dark, 2 a bright game night), haze (1: the air's Mie haze; 0.3 crisp alpine, 3 hazy),
 * aerial (true: aerial perspective on every material; a number scales the air's thickness, 2 = twice as hazy; false off), unit (1: metres per scene unit; 0.01
 * for a scene modelled in centimetres, 1000 in kilometres: the air, the cloud shadows and the camera's height follow it), purkinje (1: the night's blue shift
 * of dim things, 0 off), cloudShadows (true), cloudHeight (1500 metres), altitude (0: metres above the sea of the scene's y = 0),
 * fog (true: scene.fog = FogExp2 in the horizon's colour: with aerial on, only density above `fogDensity` adds a fog, so weather.js mist still works),
 * fogDensity (0.00018), radius (4000), shadows (true: the key light casts shadows; set shadowTarget to the object the camera follows so the shadow box moves
 * with it), shadowSize (120), csm (false, or { camera, cascades: 3, maxFar: 220, shadowMapSize: 2048 } to upgrade the sun to Cascaded Shadow Maps),
 * envMap (true: scene.environment from this sky, refreshed when the sun or the clouds move enough, one cube face a frame so it never stalls a frame).
 * Quality: registers the knob 'shadows' (map 2048 -> 512, reach 1 -> 0.5) with settings.js createQuality.
 * Returned: { dome, sunLight (the key light: sun or moon), hemiLight, sunDirection, moonDirection, lightDirection (where the key light comes from now: use it for
 *   speculars and glints), moonLight (0..1 how much the moon lights now), fogColor, time, haze, skyLUT (the sky-view texture), sampleSky(dir, color) (the sky's
 *   radiance toward dir, linear), setTime(h), setMoonPhase(p), setNightLight(v), setClouds(c), setAurora(v), setHaze(v), setEnvHDR(pmremTexture) (override
 *   scene.environment with a real HDRI while keeping dynamic sun/fog), setupMaterial(mat) (wire a material to CSM if enabled), update(dt, camera), isNight(),
 *   envScene (add a mesh to have it in the env map), refreshEnv(force | 'now'), autoTime (live read/write: sky.autoTime = false pauses the clock),
 *   setAutoTime(on), dispose(),
 *   debug (set to isolate the sky's part of a scene in one step: 'aerial-off' (materials get plain three.js fog), 'clouds-off' (no cloud shadows), 'night-off'
 *   (no night shift), 'air' (paints how much air each pixel is seen through: black near, white far), 'nan' (magenta where a material itself outputs NaN),
 *   'dome-off', '' normal), diagnose() ({ time, aerial, sunIntensity, cameraHeight, toneMapping, problems: [...] }) }.
 * Renderer: tone mapping is needed for an HDR sky (renderer.toneMapping = THREE.ACESFilmicToneMapping, exposure ~0.6, or post.js createPost). Mistakes
 * (no tone mapping, a NaN camera or time) print one console.warn with the fix; the sky's material patch can never output NaN or darken near objects.
 * Custom ShaderMaterials: `#include <fog_pars_vertex>` / `<fog_vertex>` / `<fog_pars_fragment>` / `<fog_fragment>` keep plain fog in `fogColor`. The patch's
 * own GLSL names all start with `lsky` / `LSKY_` (varying vLskyWorld): do not use that prefix in other shaders.
 *
 * API: createSky({ renderer, scene, time: 9.5 (hours), autoTime: false, dayLength: 600, clouds: 0..1, stars, aurora, moonPhase, nightLight: 1, haze: 1,
 *   csm: { camera, cascades: 3, maxFar } }) -> sky (createShell makes one: shell.sky)
 *   sky: { dome, sunLight, hemiLight, sunDirection, lightDirection, fogColor, time, update(dt, camera) (every frame), setupMaterial(mat), setEnvironment(env), setTime(h),
 *   setClouds(c), setHaze(v), setNightLight(v), setMoonPhase(p), setAurora(v), sampleSky(dir, color), dispose() }
 */
import * as THREE from 'three';
import { registerKnob } from './settings.js';

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// the atmosphere, in kilometres. The GPU bake (LUT_FRAG) and the CPU colours (scatterSums, transmittance) run the same integral; keep them in step.
// <physics>
const PR = 6371, AR = 6471, HR = 8, HM = 1.2, MIE_G = 0.8, MS = 0.6, SUN_E = 6, MOON_E = 0.028;   // SUN_E: the sky's sun in the units of the key light (3.2), so sky, haze and lit ground agree
const BR = [5.802e-3, 13.558e-3, 33.1e-3], BM = 21e-3, BO = [0.65e-3, 1.881e-3, 0.085e-3];
const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const phaseR = (mu) => 3 / (16 * Math.PI) * (1 + mu * mu);
const phaseM = (mu) => { const g2 = MIE_G * MIE_G; return 3 / (8 * Math.PI) * ((1 - g2) * (1 + mu * mu)) / ((2 + g2) * Math.pow(Math.max(1 + g2 - 2 * MIE_G * mu, 1e-4), 1.5)); };
const farHit = (px, py, pz, dx, dy, dz, r) => { const b = px * dx + py * dy + pz * dz, h = b * b - (px * px + py * py + pz * pz - r * r); return h < 0 ? 0 : -b + Math.sqrt(h); };
const OD = [0, 0, 0];
function lightDepth(px, py, pz, lx, ly, lz) {
  const ds = farHit(px, py, pz, lx, ly, lz, AR) / 6; OD[0] = OD[1] = OD[2] = 0;
  for (let j = 0; j < 6; j++) {
    const s = (j + 0.5) * ds, h = Math.hypot(px + lx * s, py + ly * s, pz + lz * s) - PR;
    OD[0] += Math.exp(-h / HR) * ds; OD[1] += Math.exp(-h / HM) * ds; OD[2] += Math.max(0, 1 - Math.abs(h - 25) / 15) * ds;
  }
  return OD;
}
/** Phase-free scattering sums along a view ray from altitude alt (km), for one light l: out[0..2] Rayleigh, [3..5] Mie, [6..8] the flat multi-scatter;
 *  the radiance is E * (R phaseR(mu) + M phaseM(mu) + I). 16 view x 6 light samples, the planet's shadow, ozone. */
function scatterSums(alt, dx, dy, dz, l, haze, out) {
  const r0 = PR + alt; let tMax = farHit(0, r0, 0, dx, dy, dz, AR);
  const b = dy * r0, hg = b * b - alt * (2 * PR + alt); if (hg > 0 && b < 0) tMax = Math.min(tMax, -b - Math.sqrt(hg));
  out.fill(0); let o0 = 0, o1 = 0, o2 = 0;
  for (let i = 0; i < 16; i++) {
    const f0 = i / 16, f1 = (i + 1) / 16, t0 = tMax * f0 * f0, t1 = tMax * f1 * f1, ds = t1 - t0, t = (t0 + t1) / 2;
    const px = dx * t, py = r0 + dy * t, pz = dz * t, r = Math.hypot(px, py, pz), h = r - PR;
    const dR = Math.exp(-h / HR), dM = Math.exp(-h / HM), dO = Math.max(0, 1 - Math.abs(h - 25) / 15);
    const vR = o0 + dR * ds / 2, vM = o1 + dM * ds / 2, vO = o2 + dO * ds / 2; o0 += dR * ds; o1 += dM * ds; o2 += dO * ds;
    const ux = px / r, uy = py / r, uz = pz / r, cl = ux * l.x + uy * l.y + uz * l.z, bb = r * cl;
    const shadow = cl < 0 && bb * bb - (r - PR) * (r + PR) > 0;
    let lx = l.x, ly = l.y, lz = l.z;
    if (shadow) { lx -= ux * cl; ly -= uy * cl; lz -= uz * cl; const n = Math.hypot(lx, ly, lz) || 1; lx /= n; ly /= n; lz /= n; }
    const od = lightDepth(px, py, pz, lx, ly, lz), ms = smooth(cl, -0.25, 0.08) * MS / (4 * Math.PI), lit = shadow ? 0 : 1;
    for (let k = 0; k < 3; k++) {
      const tr = Math.exp(-(BR[k] * (vR + od[0]) + BM * 1.11 * haze * (vM + od[1]) + BO[k] * (vO + od[2])));
      const sR = BR[k] * dR, sM = BM * haze * dM;
      out[k] += tr * lit * sR * ds; out[3 + k] += tr * lit * sM * ds; out[6 + k] += tr * ms * (sR + sM) * ds;
    }
  }
  return out;
}
/** The air's transmittance from altitude alt (km) along d to space (24 samples): the colour sunlight keeps on its way down. */
function transmittance(alt, dx, dy, dz, haze, out) {
  const r0 = PR + alt, tMax = farHit(0, r0, 0, dx, dy, dz, AR); let a = 0, m = 0, oz = 0;
  for (let j = 0; j < 24; j++) {
    const f0 = j / 24, f1 = (j + 1) / 24, ds = tMax * (f1 * f1 - f0 * f0), s = tMax * (f0 * f0 + f1 * f1) / 2;
    const h = Math.hypot(dx * s, r0 + dy * s, dz * s) - PR;
    a += Math.exp(-h / HR) * ds; m += Math.exp(-h / HM) * ds; oz += Math.max(0, 1 - Math.abs(h - 25) / 15) * ds;
  }
  for (let k = 0; k < 3; k++) out[k] = Math.exp(-(BR[k] * a + BM * 1.11 * haze * m + BO[k] * oz));
  return out;
}
// </physics>

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// GLSL shared by the dome and the material patch: the cloud layer's density (2D: the same clouds cast the shadows)
// NaN-safe helpers every sky shader uses: atan at the poles, and a last guard on what a shader writes (one NaN texel in the sky would spread through the
// environment map's blur onto every PBR material, the black-scene bug of the first version)
const SAFE_GLSL = /* glsl */`
float lskyAtan2(float y, float x) { return abs(x) + abs(y) < 1e-7 ? 0.0 : atan(y, x); }
vec3 lskySafe(vec3 c) { return (any(isnan(c)) || any(isinf(c))) ? vec3(0.0) : clamp(c, vec3(0.0), vec3(6.0e4)); }`;
const CLOUD_GLSL = /* glsl */`${SAFE_GLSL}
float lskyH2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float lskyN2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lskyH2(i), lskyH2(i + vec2(1.0, 0.0)), f.x), mix(lskyH2(i + vec2(0.0, 1.0)), lskyH2(i + vec2(1.0, 1.0)), f.x), f.y); }
float lskyCloud(vec2 uv, float cover, float t) {
  vec2 q = uv * 1.15 + vec2(t * 0.0035, t * 0.0018); float a = 0.5, base = 0.0;
  for (int i = 0; i < 5; i++) { base += a * lskyN2(q); q = q * 2.03 + vec2(1.7, 9.2) + t * 0.0011; a *= 0.5; }
  vec2 b = uv * 2.6 - vec2(t * 0.0055, -t * 0.001) + 3.7;
  float bil = 0.5 * lskyN2(b) + 0.25 * lskyN2(b * 2.1 + 4.3) + 0.125 * lskyN2(b * 4.3 + 1.1);
  float thr = 1.0 - cover * 0.85;
  return smoothstep(thr, thr + 0.34, base * 0.7 + bil * 0.34);
}`;

// the patch every built-in material gets (installed once, when this module loads): aerial perspective + cloud shadows + night shift, before tone mapping
const AP_PARS = /* glsl */`
#ifdef USE_FOG
uniform vec4 lskyAP;       // x 1 on (0: plain fog; 2, 3 debug views), y haze, z the sky's own fog density (only fog above it adds), w metres per unit x air thickness
uniform vec4 lskyUnits;    // x metres per scene unit (a vec4: one shared typed array reaches every material)
uniform vec4 lskySun;    // sun direction, w the night-shift weight
uniform vec4 lskyMoon;   // moon direction, w cloud-shadow strength
uniform vec4 lskyClouds;      // clouds: x time, y cover, z layer height (scene units), w scene units -> cloud uv
uniform vec3 lskyTable[25]; // the sky's phase-free scattering near the horizon: [light][row][side][R, M, I], + the night floor
#define LSKY_AP
// the air's extinction per metre at sea level: 2x the physical Rayleigh / Mie (a game scene is smaller than the real world, but 4x+ washed a 3 km island out)
#define LSKY_BR vec3(11.6e-6, 27.0e-6, 66.2e-6)
#define LSKY_BM 42.0e-6
${CLOUD_GLSL}
float lskyPhR(float mu) { return 0.0596831 * (1.0 + mu * mu); }
float lskyPhM(float mu) { return 0.1193662 * 0.36 * (1.0 + mu * mu) / (2.64 * pow(max(1.64 - 1.6 * mu, 1e-4), 1.5)); }
vec3 lskySkyL(vec3 d) {
  float e = clamp(d.y / 0.34, 0.0, 1.0);
  float hl0 = length(d.xz); vec2 h = hl0 > 1e-5 ? d.xz / hl0 : vec2(1.0, 0.0);
  vec3 L = lskyTable[24];
  for (int k = 0; k < 2; k++) {
    vec3 l = k == 0 ? lskySun.xyz : lskyMoon.xyz;
    float mu = dot(d, l); float pr = lskyPhR(mu), pm = lskyPhM(mu);
    float lh = length(l.xz); float side = lh > 0.02 ? 0.5 - 0.5 * dot(h, l.xz / lh) : 0.5;
    int o = k * 12;
    vec3 r0 = mix(lskyTable[o] * pr + lskyTable[o + 1] * pm + lskyTable[o + 2], lskyTable[o + 3] * pr + lskyTable[o + 4] * pm + lskyTable[o + 5], side);
    vec3 r1 = mix(lskyTable[o + 6] * pr + lskyTable[o + 7] * pm + lskyTable[o + 8], lskyTable[o + 9] * pr + lskyTable[o + 10] * pm + lskyTable[o + 11], side);
    L += mix(r0, r1, e);
  }
  return L;
}
float lskyCloudShadow(vec3 p) {
  vec3 s = lskySun.xyz;
  if (lskyClouds.y < 0.01 || s.y < 0.02 || lskyMoon.w <= 0.0) return 1.0;
  vec2 q = p.xz + s.xz * ((lskyClouds.z - p.y) / max(s.y, 0.1));
  return 1.0 - lskyMoon.w * lskyCloud(q * lskyClouds.w, lskyClouds.y, lskyClouds.x) * smoothstep(0.02, 0.15, s.y);
}
float lskyAirAmount(vec3 wp) {   // how much air lies between the camera and wp (1 - transmittance, green), for the debug view
  vec3 rel = wp - cameraPosition; float dist = length(rel) * lskyAP.w;
  float h0 = max(cameraPosition.y * lskyUnits.x, 0.0) / 900.0, h1 = max(wp.y * lskyUnits.x, 0.0) / 900.0, dh = h1 - h0;
  float fall = abs(dh) > 1e-3 ? (exp(-h0) - exp(-h1)) / dh : exp(-h0);
  return 1.0 - exp(-(LSKY_BR.g + LSKY_BM * lskyAP.y) * dist * fall);
}
vec3 lskyAerial(vec3 c, vec3 wp) {
  vec3 rel = wp - cameraPosition; float len = length(rel); float dist = len * lskyAP.w;
  if (dist < 0.5) return c;
  float h0 = max(cameraPosition.y * lskyUnits.x, 0.0) / 900.0, h1 = max(wp.y * lskyUnits.x, 0.0) / 900.0, dh = h1 - h0;
  float fall = abs(dh) > 1e-3 ? (exp(-h0) - exp(-h1)) / dh : exp(-h0);
  vec3 ext = exp(-(LSKY_BR + LSKY_BM * lskyAP.y) * dist * fall);   // 1 near the camera: near things keep their colour
  return c * ext + max(lskySkyL(rel / len), vec3(0.0)) * (1.0 - ext);
}
vec3 lskyNight(vec3 c) {
  float w = lskySun.w; if (w <= 0.0) return c;
  float l = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0);
  return mix(c, vec3(0.74, 0.92, 1.32) * (pow(l / 0.08 + 1e-6, 0.8) * 0.08), w * (1.0 - smoothstep(0.06, 0.5, l)));
}
#endif`;
const AP_OPAQUE = /* glsl */`
#if defined( USE_FOG ) && defined( LSKY_AP )
if ( lskyAP.x > 0.0 ) {
  vec3 lskyIn = gl_FragColor.rgb, lskyC = lskyIn;
  #if ( defined( STANDARD ) || defined( PHONG ) || defined( LAMBERT ) || defined( TOON ) ) && !defined( USE_TRANSMISSION )
    lskyC = max( lskyC - ( reflectedLight.directDiffuse + reflectedLight.directSpecular ) * ( 1.0 - lskyCloudShadow( vLskyWorld ) ), lskyC * 0.25 );
  #endif
  lskyC = lskyNight( lskyAerial( lskyC, vLskyWorld ) );
  if ( lskyAP.x > 1.5 ) lskyC = lskyAP.x > 2.5 ? vec3( lskyAirAmount( vLskyWorld ) ) : vec3( 1.0, 0.0, 1.0 ) * float( any( isnan( lskyIn ) ) || any( isinf( lskyIn ) ) ) + lskyIn * 0.15;
  gl_FragColor.rgb = ( any( isnan( lskyC ) ) || any( isinf( lskyC ) ) ) ? lskyIn : min( lskyC, vec3( 6.0e4 ) );   // never a NaN out of the sky's part
}
#define LSKY_AP_DONE
#endif`;

function installAerial() {
  const C = THREE.ShaderChunk;
  if (C.__lskyAerial) return C.__lskyAerial;
  const st = { on: new Float32Array(4), sun: new Float32Array([0, 1, 0, 0]), moon: new Float32Array([0, -1, 0, 0]), cloud: new Float32Array([0, 0, 1500, 1 / 1500]), sky: new Float32Array(75), unit: new Float32Array([1, 0, 0, 0]), owner: null };
  if (!C.fog_vertex.includes('mvPosition') || !C.opaque_fragment) { C.__lskyAerial = st; return st; } // an unknown three: plain fog stays
  C.fog_pars_vertex += '\n#ifdef USE_FOG\n\tvarying vec3 vLskyWorld;\n#endif';
  C.fog_vertex += '\n#ifdef USE_FOG\n\tvLskyWorld = ( mvPosition.xyz - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix );\n#endif';
  C.fog_pars_fragment += '\n#ifdef USE_FOG\n\tvarying vec3 vLskyWorld;\n#endif\n' + AP_PARS;
  C.opaque_fragment += AP_OPAQUE;
  if (C.fog_fragment.includes('- fogDensity * fogDensity')) {
    C.fog_fragment = C.fog_fragment.replace('- fogDensity * fogDensity', '- lskyFogD * lskyFogD').replace('#ifdef FOG_EXP2',
      '#ifdef FOG_EXP2\n\t\tfloat lskyFogD = fogDensity;\n\t\t#ifdef LSKY_AP_DONE\n\t\t\tif ( lskyAP.x > 0.0 ) lskyFogD = max( fogDensity - lskyAP.z, 0.0 );\n\t\t#endif');
  }
  // the uniforms ride along with the fog's: typed arrays are shared (not copied) when three clones a material's uniforms, so one write reaches every material
  const U = { lskyAP: { value: st.on }, lskySun: { value: st.sun }, lskyMoon: { value: st.moon }, lskyClouds: { value: st.cloud }, lskyTable: { value: st.sky }, lskyUnits: { value: st.unit } };
  for (const k in THREE.ShaderLib) { const s = THREE.ShaderLib[k]; if (s && s.uniforms && s.uniforms.fogColor) Object.assign(s.uniforms, U); }
  Object.assign(THREE.UniformsLib.fog, U);
  C.__lskyAerial = st;
  return st;
}
const AP = installAerial();

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const QUAD_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
// the sky-view table: azimuth (world, around the whole sky) x elevation (v^2 mapping: dense at the horizon), sun + moon, 16 x 6 samples a texel
const LUT_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform vec3 uSunL; uniform vec3 uMoonL; uniform float uSunE; uniform float uMoonE; uniform float uAlt; uniform float uHaze;
#define PI 3.14159265
const float PR = 6371.0; const float AR = 6471.0;
const vec3 BR = vec3(5.802e-3, 13.558e-3, 33.1e-3); const float BM = 21e-3; const vec3 BO = vec3(0.65e-3, 1.881e-3, 0.085e-3);
${SAFE_GLSL}
vec3 dens(float h) { return vec3(exp(-h / 8.0), exp(-h / 1.2), max(0.0, 1.0 - abs(h - 25.0) / 15.0)); }
vec3 ext(vec3 od) { return BR * od.x + vec3(BM * 1.11 * uHaze * od.y) + BO * od.z; }
float phR(float mu) { return 3.0 / (16.0 * PI) * (1.0 + mu * mu); }
float phM(float mu) { return 3.0 / (8.0 * PI) * 0.36 * (1.0 + mu * mu) / (2.64 * pow(max(1.64 - 1.6 * mu, 1e-4), 1.5)); }
float farHit(vec3 p, vec3 d, float r) { float b = dot(p, d); float h = b * b - (dot(p, p) - r * r); return h < 0.0 ? 0.0 : -b + sqrt(h); }
vec3 lightDepth(vec3 p, vec3 l) {
  float ds = farHit(p, l, AR) / 6.0; vec3 od = vec3(0.0);
  for (int j = 0; j < 6; j++) od += dens(length(p + l * ((float(j) + 0.5) * ds)) - PR) * ds;
  return od;
}
vec3 lightIn(vec3 p, float r, vec3 l, vec3 odV, vec3 sR, vec3 sM, float pr, float pm) {
  vec3 up = p / r; float cl = dot(up, l); float bb = r * cl;
  bool shadow = cl < 0.0 && bb * bb - (r - PR) * (r + PR) > 0.0;      // the planet stands between this air and the light
  vec3 lt = l - up * cl; float ll = length(lt);
  vec3 lq = shadow ? (ll > 1e-5 ? lt / ll : normalize(cross(up, abs(up.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0)))) : l;
  vec3 tr = exp(-ext(odV + lightDepth(p, lq)));
  return tr * ((shadow ? 0.0 : 1.0) * (sR * pr + sM * pm) + (0.6 / (4.0 * PI)) * smoothstep(-0.25, 0.08, cl) * (sR + sM));
}
void main() {
  float az = (vUv.x - 0.5) * 2.0 * PI; float x = vUv.y * 2.0 - 1.0; float el = sign(x) * x * x * PI * 0.5;
  vec3 rd = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
  float alt = max(uAlt, 0.001); vec3 ro = vec3(0.0, PR + alt, 0.0);
  float tMax = farHit(ro, rd, AR);
  float b = rd.y * (PR + alt); float hg = b * b - alt * (2.0 * PR + alt);
  if (hg > 0.0 && b < 0.0) tMax = min(tMax, -b - sqrt(hg));
  float muS = dot(rd, uSunL), muM = dot(rd, uMoonL);
  float prS = phR(muS), pmS = phM(muS), prM = phR(muM), pmM = phM(muM);
  vec3 od = vec3(0.0), L = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float f0 = float(i) / 16.0, f1 = float(i + 1) / 16.0, t0 = tMax * f0 * f0, t1 = tMax * f1 * f1, ds = t1 - t0;
    vec3 p = ro + rd * (0.5 * (t0 + t1)); float r = length(p);
    vec3 dn = dens(r - PR); vec3 odV = od + dn * (0.5 * ds); od += dn * ds;
    vec3 sR = BR * dn.x; vec3 sM = vec3(BM * uHaze * dn.y);
    if (uSunE > 0.0) L += uSunE * lightIn(p, r, uSunL, odV, sR, sM, prS, pmS) * ds;
    if (uMoonE > 0.0) L += uMoonE * lightIn(p, r, uMoonL, odV, sR, sM, prM, pmM) * ds;
  }
  gl_FragColor = vec4(lskySafe(L), 1.0);
}`;
// the northern lights' table: the curtains ray-marched (48 steps) through the 95-330 km shell over a curved ground, toward -Z; world azimuth x sqrt(elevation)
const AURORA_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uT;
#define PI 3.14159265
${SAFE_GLSL}
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
float f3(vec2 p) { return (0.5 * n2(p) + 0.25 * n2(p * 2.03 + 7.1) + 0.125 * n2(p * 4.01 + 3.3)) / 0.875; }
void main() {
  float az = (vUv.x - 0.5) * 2.0 * PI; float el = vUv.y * vUv.y * PI * 0.5;
  vec2 hd = vec2(cos(az), sin(az)); float te = tan(min(el, 1.45)); const float R = 6371.0;
  float s0 = R * (-te + sqrt(te * te + 2.0 * 92.0 / R)), s1 = R * (-te + sqrt(te * te + 2.0 * 330.0 / R));
  float ds = (s1 - s0) / 48.0, jit = h2(gl_FragCoord.xy);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 48; i++) {
    float s = s0 + (float(i) + jit) * ds; vec2 p = hd * s; float h = s * te + s * s / (2.0 * R);
    float x = p.x;
    float z0 = -330.0 + 120.0 * sin(x * 0.0021 + uT * 0.11) + 120.0 * (f3(vec2(x * 0.004, uT * 0.05)) - 0.5);
    float fold = 24.0 * sin(x * 0.011 + uT * 0.55 + 3.0 * f3(vec2(x * 0.006, uT * 0.12)));
    float d1 = p.y - (z0 + fold), d2 = p.y - (z0 - 150.0 + 0.7 * fold + 50.0 * sin(x * 0.003 - uT * 0.07));
    float sheet = exp(-d1 * d1 / 70.0) + 0.6 * exp(-d2 * d2 / 140.0) + 0.12 * exp(-d1 * d1 / 2500.0);  // thin sheets, bright where seen edge-on, a faint glow around
    if (sheet < 0.003) continue;
    float rays = pow(f3(vec2(x * 0.085 + p.y * 0.02, uT * 0.3)), 2.4) * 2.8 + 0.06;                    // the vertical rays they hang in
    float base = 100.0 + 14.0 * f3(vec2(x * 0.02, uT * 0.2)); float up = h - base;
    float green = up > 0.0 ? exp(-up / 30.0) : exp(-up * up / 16.0);                                    // oxygen 557.7 nm: a sharp lower edge
    float red = smoothstep(130.0, 220.0, h) * exp(-max(h - 230.0, 0.0) / 70.0) * 0.38;                  // oxygen 630 nm high up: violet-red tops
    float pink = exp(-(up + 4.0) * (up + 4.0) / 9.0) * 0.3;                                             // nitrogen fringe under the edge
    acc += (vec3(0.10, 1.0, 0.38) * green + vec3(0.6, 0.16, 0.85) * red + vec3(0.95, 0.2, 0.55) * pink) * sheet * rays * ds;
  }
  gl_FragColor = vec4(lskySafe(acc * 0.0045), 1.0);
}`;

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w; // on the far plane: never hides the scene
}`;

const FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform sampler2D uSkyLUT; uniform sampler2D uAuroraLUT;
uniform vec3 uSun;        // direction to the sun
uniform vec3 uMoon;       // direction to the moon
uniform float uTime;      // seconds, for the cloud drift and twinkle
uniform float uCloud;     // cover 0..1
uniform float uStars;     // 0/1
uniform float uNebula;    // 0/1
uniform float uAurora;    // 0..1
uniform float uMoonPhase; // 0 new, 0.5 full
uniform float uMoonLit;   // how much the moon lights the night (phase x height x nightLight), 0..1
uniform vec3 uSunDisc;    // the sun disc's radiance (its colour after the air)
uniform float uDiscScale; // 1 on screen; small in the environment map (the key light already is the sun)
uniform vec3 uMoonDisc;   // the moon's
uniform vec3 uKeyCol; uniform vec3 uKeyDir; uniform vec3 uAmb;   // the light on the clouds: key (sun or moon, after the air) and sky
uniform vec3 uFloor;      // airglow + starlight: the night sky's floor
uniform vec3 uTauZ;       // the air's optical depth straight up (stars and moon fade toward the horizon)
uniform float uHorizon;   // the horizon's elevation (sine) from the camera's height
uniform float uDark;      // 1 once the sun is well down (stars)
uniform float uNight;     // the night (Purkinje) shift
#define PI 3.14159265
${CLOUD_GLSL}
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
vec2 skyUV(vec3 d) { float el = asin(clamp(d.y, -1.0, 1.0)); float x = sign(el) * sqrt(abs(el) / (PI * 0.5)); return vec2(lskyAtan2(d.z, d.x) / (2.0 * PI) + 0.5, x * 0.5 + 0.5); }
vec3 sky(vec3 d) { return texture2D(uSkyLUT, skyUV(d)).rgb + uFloor * (0.75 + 0.5 * (1.0 - abs(d.y))); }
vec3 airT(float y) { float e = max(y, 0.0); return exp(-uTauZ / (e + 0.15 * pow(degrees(asin(e)) + 3.885, -1.253))); } // Kasten-Young air mass
vec3 nightShift(vec3 c) {
  if (uNight <= 0.0) return c;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return mix(c, vec3(0.74, 0.92, 1.32) * (pow(max(l, 0.0) / 0.08 + 1e-6, 0.8) * 0.08), uNight * (1.0 - smoothstep(0.06, 0.5, l)));
}
// four layers of stars: bright and few to faint and many, each a round point a pixel or two wide, coloured by temperature, twinkling more low down
vec3 stars(vec3 d, float skyLum) {
  vec3 acc = vec3(0.0); float px = length(fwidth(d)) + 1e-5;
  for (int i = 0; i < 4; i++) {
    float fi = float(i); float sc = 120.0 * pow(1.9, fi);
    vec3 p = d * sc; vec3 c = floor(p); float h = hash(c + fi * 17.13);
    float thr = 0.965 - fi * 0.012;
    if (h > thr) {
      vec3 jit = vec3(hash(c + 1.37), hash(c + 2.71), hash(c + 5.13)) - 0.5;
      float dist = length(fract(p) - 0.5 - jit * 0.55) / sc;                 // radians from the star
      float mag = (h - thr) / (1.0 - thr);
      float b = (0.25 + 2.6 * mag * mag * mag) * pow(0.55, fi);
      float tw = 1.0 + (0.25 + 0.55 * (1.0 - d.y)) * sin(uTime * (3.0 + 7.0 * hash(c + 9.1)) + h * 91.0);
      vec3 tint = mix(vec3(1.0, 0.72, 0.5), vec3(0.72, 0.84, 1.0), hash(c + 3.3));
      float core = exp(-dist * dist / (px * px * (0.35 + 0.5 * mag)));
      acc += tint * b * tw * core / (1.0 + skyLum * (300.0 + fi * 1500.0));  // the bright sky (moon, twilight) hides the faint ones first
    }
  }
  return acc;
}
// the Milky Way: a band around the galactic plane, a bright bulge toward its centre, dark dust lanes down the middle, a crowd of faint stars
vec3 milkyWay(vec3 d, float skyLum) {
  vec3 pole = normalize(vec3(0.3, 0.8, 0.5)); vec3 gc = normalize(cross(pole, vec3(0.0, 0.0, 1.0))); vec3 g2 = cross(pole, gc);
  float b = dot(d, pole); float lon = lskyAtan2(dot(d, g2), dot(d, gc));
  float bulge = exp(-lon * lon * 1.4);
  float w = 0.13 + 0.12 * bulge;
  float band = exp(-b * b / (w * w));
  if (band < 0.01) return vec3(0.0);
  float clump = fbm(d * 5.0 + 3.0) * (0.6 + 0.8 * fbm(d * 13.0 - 1.0));
  float lz = (b - 0.025 * sin(lon * 3.0) - 0.02 * (fbm(d * 7.0) - 0.5)) / (0.03 + 0.03 * bulge); float lane = exp(-lz * lz);
  float dust = 1.0 - 0.8 * lane * smoothstep(0.35, 0.6, fbm(d * 9.0 + 7.0) + 0.25);
  vec3 col = mix(vec3(0.55, 0.62, 0.85), vec3(1.0, 0.82, 0.62), bulge) * band * clump * dust * (0.6 + 1.8 * bulge);
  col += vec3(0.6, 0.18, 0.3) * band * bulge * smoothstep(0.55, 0.8, fbm(d * 11.0 + 2.0)) * 0.35;              // a few red emission nebulae
  col += vec3(0.8, 0.85, 1.0) * smoothstep(0.993, 1.0, hash(floor(d * 900.0))) * band * dust * 0.7;               // its crowd of faint stars
  return col * 0.05 / (1.0 + skyLum * 2500.0);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 s = normalize(uSun);
  vec3 dl = d; if (dl.y < uHorizon + 0.002) { dl.y = uHorizon + 0.002; dl = normalize(dl); }  // under the horizon: the horizon's haze
  vec3 col = sky(dl);
  float skyLum = dot(col - uFloor, vec3(0.2126, 0.7152, 0.0722));
  float above = smoothstep(uHorizon - 0.004, uHorizon + 0.004, d.y);
  vec3 tAir = airT(d.y - uHorizon);

  // the sun disc (a degree wide, limb-darkened), in the colour the air leaves it
  float mu = dot(d, s);
  float rr = clamp((1.0 - mu) / (1.0 - 0.99996), 0.0, 1.0);
  col += uSunDisc * uDiscScale * (1.0 - 0.6 * (1.0 - sqrt(max(1.0 - rr, 0.0)))) * (1.0 - smoothstep(0.75, 1.0, rr)) * above;

  // night: stars, the Milky Way, the aurora, the moon
  if (uDark > 0.001 && d.y > uHorizon - 0.01) {
    float wash = above * uDark;
    if (uStars > 0.5) col += stars(d, skyLum) * tAir * wash;
    if (uNebula > 0.5) col += milkyWay(d, skyLum) * tAir * wash;
  }
  if (uAurora > 0.001 && uDark > 0.001 && d.y > 0.001) {          // night only: by day the branch is skipped outright
    vec2 auv = vec2(lskyAtan2(d.z, d.x) / (2.0 * PI) + 0.5, sqrt(clamp(asin(d.y) / (PI * 0.5), 0.0, 1.0)));
    col += texture2D(uAuroraLUT, auv).rgb * uAurora * uDark * tAir * (1.0 - 0.35 * uMoonLit);
  }
  vec3 m = normalize(uMoon); float mm = dot(d, m);
  if (mm > 0.9995 && above > 0.0) {
    vec3 mx = normalize(cross(m, abs(m.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 my = cross(mx, m);
    vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.016;
    float r2 = dot(q, q);
    if (r2 < 1.0) {
      vec3 n = vec3(q, sqrt(1.0 - r2));
      float th = 6.2831853 * uMoonPhase;
      float lit = smoothstep(-0.04, 0.08, dot(n, vec3(sin(th), 0.0, -cos(th))));
      float face = 0.62 + 0.38 * smoothstep(0.3, 0.7, noise(vec3(q * 2.2, 3.1))) * (0.7 + 0.3 * noise(vec3(q * 9.0, 1.3)));
      float limb = 0.75 + 0.25 * n.z;
      vec3 disc = uMoonDisc * (lit * face * limb + 0.012 * face);                  // the dark part glows faintly: earthshine
      col = mix(col, col * 0.2 + disc, (1.0 - smoothstep(0.9, 1.0, r2)) * above);  // the moon hides the stars behind it
    }
  }
  col += uMoonDisc * 0.004 * pow(max(mm, 0.0), 900.0) * above;                    // a tight corona (the wide one is in the sky table)

  // the cloud layer: lit by the key light through the air (gold at sunset, lit from below after it), shaded by the sky, self-shadowed (Beer-Lambert,
  // 3 taps toward the light), powder-bright edges and a silver lining toward the sun; distant clouds sink into the horizon's haze
  if (uCloud > 0.0 && d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.11);
    float dens = lskyCloud(uv, uCloud, uTime);
    if (dens > 0.002) {
      vec3 k = normalize(uKeyDir);
      vec2 st = k.xz / (max(k.y, 0.12) + 0.35);
      float occ = lskyCloud(uv + st * 0.06, uCloud, uTime) * 0.55 + lskyCloud(uv + st * 0.15, uCloud, uTime) * 0.35 + lskyCloud(uv + st * 0.28, uCloud, uTime) * 0.25;
      float trans = exp(-occ * 2.1 - dens * 0.6 * uCloud);
      float powder = 1.0 - exp(-dens * 3.8);
      float mk = dot(d, k);
      float hg = 0.3 + 0.75 * pow(max(mk, 0.0), 6.0) + 1.3 * pow(max(mk, 0.0), 40.0);
      vec3 c = uAmb * (0.62 + 0.38 * (1.0 - dens * 0.5)) * (1.0 - 0.35 * uCloud) + uKeyCol * trans * ((0.78 + 0.4 * powder) + hg * 0.4);
      float haze = 1.0 - exp(-0.05 / max(d.y, 0.008));
      c = mix(c, col, haze * 0.92);
      col = mix(col, c, dens * smoothstep(0.0, 0.08, d.y) * 0.97);
    }
    vec2 cuv = d.xz / (d.y + 0.22) * 0.65 + vec2(uTime * 0.0018, -uTime * 0.0009);   // high cirrus streaks
    float cir = smoothstep(0.6, 0.88, lskyN2(cuv * vec2(1.6, 4.0)) * 0.6 + lskyN2(cuv * vec2(3.4, 8.0)) * 0.4) * uCloud * 0.3 * smoothstep(0.08, 0.45, d.y);
    col = mix(col, uAmb * 0.9 + uKeyCol * (0.8 + 0.6 * pow(max(mu, 0.0), 8.0)), cir);
  }
  col = mix(col, sky(dl) * 0.85, 1.0 - above);
  col = lskySafe(nightShift(col));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createSky(opts = {}) {
  const o = { time: 9.5, dayLength: 600, autoTime: false, clouds: 0.45, stars: true, nebula: true, aurora: 0, shootingStars: true, fog: true, fogDensity: 0.00018, radius: 4000, shadows: true, shadowSize: 120, envMap: true,
    moonPhase: 0.5, nightLight: 1, haze: 1, aerial: true, purkinje: 1, cloudShadows: true, cloudHeight: 1500, altitude: 0, unit: 1, ...opts };
  const { renderer, scene } = o;
  if (!renderer || !scene) throw new Error('createSky needs { renderer, scene }');
  const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

  // the two baked tables (sky view: when the sun/moon/height/haze change; aurora: at night only, ~12 times a second)
  const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
  const skyRT = new THREE.WebGLRenderTarget(512, 160, rtOpts); skyRT.texture.wrapS = THREE.RepeatWrapping;
  const auroraRT = new THREE.WebGLRenderTarget(256, 96, rtOpts); auroraRT.texture.wrapS = THREE.RepeatWrapping;
  const lutU = { uSunL: { value: new THREE.Vector3(0, 1, 0) }, uMoonL: { value: new THREE.Vector3(0, -1, 0) }, uSunE: { value: SUN_E }, uMoonE: { value: 0 }, uAlt: { value: 0.002 }, uHaze: { value: o.haze } };
  const lutMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: LUT_FRAG, uniforms: lutU, depthTest: false, depthWrite: false });
  const auroraMat = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: AURORA_FRAG, uniforms: { uT: { value: 0 } }, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lutMat); quad.frustumCulled = false;
  const quadScene = new THREE.Scene(); quadScene.add(quad); const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const bake = (mat, rt) => {
    const prev = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), lvl = renderer.getActiveMipmapLevel(), xr = renderer.xr.enabled;
    quad.material = mat; renderer.xr.enabled = false; renderer.setRenderTarget(rt); renderer.render(quadScene, quadCam);
    renderer.xr.enabled = xr; renderer.setRenderTarget(prev, face, lvl);
  };

  const uniforms = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, -1, 0) }, uTime: { value: 0 }, uCloud: { value: o.clouds }, uStars: { value: o.stars ? 1 : 0 }, uNebula: { value: o.nebula ? 1 : 0 }, uAurora: { value: clamp01(o.aurora) },
    uMoonPhase: { value: o.moonPhase }, uMoonLit: { value: 0 }, uSkyLUT: { value: skyRT.texture }, uAuroraLUT: { value: auroraRT.texture },
    uSunDisc: { value: new THREE.Vector3() }, uMoonDisc: { value: new THREE.Vector3() }, uKeyCol: { value: new THREE.Vector3() }, uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uAmb: { value: new THREE.Vector3() },
    uFloor: { value: new THREE.Vector3() }, uTauZ: { value: new THREE.Vector3() }, uHorizon: { value: 0 }, uDark: { value: 0 }, uNight: { value: 0 }, uDiscScale: { value: 1 } };
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(o.radius, 48, 24), mat);
  // drawn after every opaque thing (it sits on the far plane, depth test on): the GPU skips the sky's shader wherever the ground, trees or walls cover it
  dome.name = 'lens-sky'; dome.frustumCulled = false; dome.renderOrder = 1e9;
  scene.add(dome);

  const sunLight = new THREE.DirectionalLight(0xffffff, 3);
  sunLight.name = 'lens-sun';
  let shadowReach = o.shadowSize;
  const setShadow = (mapSize, reach) => {
    shadowReach = o.shadowSize * reach; const S = shadowReach, sh = sunLight.shadow;
    if (sh.mapSize.x !== mapSize) { sh.mapSize.set(mapSize, mapSize); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    Object.assign(sh.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: S * 6 }); sh.camera.updateProjectionMatrix();
  };
  let shadowKnob = null;
  if (o.shadows) {
    sunLight.castShadow = true;
    setShadow(2048, 1);
    sunLight.shadow.bias = -0.0003;
    sunLight.shadow.normalBias = Math.min(0.18, Math.max(0.018, o.shadowSize * 0.0012)); // scaled to frustum: eliminates Peter-Panning detached shadows
    sunLight.shadow.radius = 2.5;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    // what the quality manager (settings.js createQuality) may take: map size, then reach
    shadowKnob = registerKnob({ name: 'shadows', order: 30, levels: [[2048, 1], [2048, 0.75], [1024, 0.75], [1024, 0.55], [512, 0.5]], apply: (v) => setShadow(v[0], v[1]) });
  }
  // optional Cascaded Shadow Maps (csm: true or { camera, cascades: 3, maxFar: 220, shadowMapSize: 2048 })
  let csm = null, csmReady = false;
  const csmMats = [];
  const applyCsm = (m) => {
    if (!csm || !m || m.userData?.__lensCsm) return;
    (m.userData ||= {}).__lensCsm = true;
    const prev = m.onBeforeCompile;
    csm.setupMaterial(m);
    if (typeof prev === 'function' && m.onBeforeCompile !== prev) {
      const csmCompile = m.onBeforeCompile;
      m.onBeforeCompile = function (shader, r) { prev.call(this, shader, r); csmCompile.call(this, shader, r); };
    }
  };
  if (o.shadows && o.csm) {
    const co = typeof o.csm === 'object' ? o.csm : {};
    const csmCam = co.camera || o.camera;
    if (csmCam) {
      import('three/addons/csm/CSM.js').then(({ CSM }) => {
        csm = new CSM({
          maxFar: co.maxFar ?? 180, cascades: co.cascades ?? 3, mode: co.mode || 'practical',
          parent: scene, shadowMapSize: co.shadowMapSize ?? 1536, lightDirection: new THREE.Vector3(0, -1, 0),
          lightIntensity: sunLight.intensity, shadowBias: -0.00025, camera: csmCam,
        });
        csm.fade = true;
        sunLight.visible = false; // CSM lights take over directional lighting + shadows
        for (const m of csmMats) applyCsm(m);
        api.csm = csm;
        csmReady = true;
      }).catch(() => {});
    }
  }
  scene.add(sunLight, sunLight.target);
  const hemiLight = new THREE.HemisphereLight(0x9ec9ff, 0x3b4a2c, 0.6);
  hemiLight.name = 'lens-sky-fill';
  scene.add(hemiLight);

  const fogColor = new THREE.Color();
  if (o.fog) scene.fog = new THREE.FogExp2(fogColor, o.fogDensity);

  // the environment map: the dome alone, rendered into a PMREM when the sun has moved enough, and when the clouds have changed enough (a storm's overcast:
  // weather.js adds its cloud deck to envScene, so it lights and reflects grey). Time-sliced: one cube face a frame, the blur on the seventh, into the same
  // targets every time (a fresh PMREM target each refresh allocated GPU memory and stalled the frame it landed in)
  const pmrem = o.envMap ? new THREE.PMREMGenerator(renderer) : null;
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(dome.geometry, mat);
  envScene.add(envDome);
  const cubeRT = pmrem ? new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false }) : null;
  const cubeCam = pmrem ? new THREE.CubeCamera(1, o.radius * 2, cubeRT) : null;
  let envTarget = null; let envSunY = 9; let envCloud = -1; let envStep = -1; let envAgain = false;
  const envFace = (i) => {
    const prev = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), lvl = renderer.getActiveMipmapLevel(), xr = renderer.xr.enabled;
    renderer.xr.enabled = false; uniforms.uDiscScale.value = 0.08; renderer.setRenderTarget(cubeRT, i); renderer.render(envScene, cubeCam.children[i]); uniforms.uDiscScale.value = 1;
    renderer.xr.enabled = xr; renderer.setRenderTarget(prev, face, lvl);
  };
  let customEnv = null;
  const envBlur = () => { envTarget = pmrem.fromCubemap(cubeRT.texture, envTarget); if (!customEnv && scene.environment !== envTarget.texture) scene.environment = envTarget.texture; };
  /** Ask for a new environment map: when the sun or clouds moved enough, or always with force = true; it is built over the next 7 frames. 'now' builds it at once. */
  function refreshEnv(force) {
    if (!pmrem) return;
    if (force === 'now') { bakeSky(true); uniforms.uDiscScale.value = 0.08; cubeCam.update(renderer, envScene); uniforms.uDiscScale.value = 1; envBlur(); envStep = -1; envSunY = uniforms.uSun.value.y; envCloud = uniforms.uCloud.value; return; }
    if (!force && Math.abs(uniforms.uSun.value.y - envSunY) < 0.03 && Math.abs(uniforms.uCloud.value - envCloud) < 0.08) return;
    envSunY = uniforms.uSun.value.y; envCloud = uniforms.uCloud.value;
    if (envStep >= 0) envAgain = true; else envStep = 0;
  }
  function envTick() {
    if (envStep < 0) return;
    if (envStep < 6) { envFace(envStep++); return; }
    envBlur(); envStep = envAgain ? 0 : -1; envAgain = false;
  }

  // the sky table is baked again only when what it depends on has moved (sun/moon ~0.15 degrees, the camera's height ~5%, the haze, the moon's light)
  const baked = { sun: new THREE.Vector3(9, 9, 9), moon: new THREE.Vector3(9, 9, 9), alt: -1, haze: -1, moonE: -1, sunE: -1 };
  const unit = Number(o.unit) > 0 ? Number(o.unit) : 1;
  let alt = Math.max(2, Number(o.altitude) || 0) / 1000, frames = 0;
  function bakeSky(force) {
    const U = lutU;
    if (!force && baked.sun.dot(U.uSunL.value) > 0.9999965 && baked.moon.dot(U.uMoonL.value) > 0.99999 && Math.abs(baked.alt - U.uAlt.value) <= Math.max(0.02, 0.05 * U.uAlt.value)
      && baked.haze === U.uHaze.value && Math.abs(baked.moonE - U.uMoonE.value) <= 0.02 * Math.max(baked.moonE, 1e-4) && baked.sunE === U.uSunE.value) return;
    baked.sun.copy(U.uSunL.value); baked.moon.copy(U.uMoonL.value); baked.alt = U.uAlt.value; baked.haze = U.uHaze.value; baked.moonE = U.uMoonE.value; baked.sunE = U.uSunE.value;
    bake(lutMat, skyRT);
  }
  let auroraT = -1;
  function bakeAurora() {
    if (uniforms.uAurora.value <= 0.001 || uniforms.uDark.value <= 0.001) return;
    const t = uniforms.uTime.value;
    if (auroraT >= 0 && Math.abs(t - auroraT) < 0.08) return;
    auroraT = t; auroraMat.uniforms.uT.value = t; bake(auroraMat, auroraRT);
  }

  const sunDirection = uniforms.uSun.value; const moonDirection = uniforms.uMoon.value; const lightDirection = new THREE.Vector3(0, 1, 0);
  const tmpC = new THREE.Color(); const tmpV = new THREE.Vector3(); const tmpW = new THREE.Vector3();
  const NIGHT_SKY = new THREE.Color(0.13, 0.17, 0.27), NIGHT_GROUND = new THREE.Color(0.05, 0.06, 0.075), NIGHT_FOG = new THREE.Color(0.012, 0.016, 0.03);
  const MOON_TINT = [0.78, 0.86, 1.0];   // moonlight: the sun's light off grey rock, read by a dark-adapted eye (the night shift does the rest)
  const sums = new Float64Array(9), T = [0, 0, 0], T0 = [0, 0, 0], Tm = [0, 0, 0];
  const rowEl = [0.0175, 0.35, 0.96];                // the CPU rows: 1, 20 and 55 degrees up
  const rows = new Float64Array(2 * 3 * 2 * 9);      // [light][row][side toward/away][R M I]
  const hemiSky = new THREE.Color(), horizon = new THREE.Color();
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const lights = [{ dir: sunDirection, E: 0 }, { dir: moonDirection, E: 0 }];
  const radiance = (dx, dy, dz, out) => {          // from the CPU rows: the same sky the materials see
    const e = Math.max(0, dy); const ri = e < rowEl[1] ? 0 : 1; const f = Math.min(1, (e - rowEl[ri]) / (rowEl[ri + 1] - rowEl[ri]));
    const hl = Math.hypot(dx, dz) || 1; let r = 0, g = 0, b = 0;
    for (let k = 0; k < 2; k++) {
      const L = lights[k]; if (L.E <= 0) continue;
      const l = L.dir, mu = dx * l.x + dy * l.y + dz * l.z, pr = phaseR(mu), pm = phaseM(mu), lh = Math.hypot(l.x, l.z);
      const side = lh > 0.02 ? 0.5 - 0.5 * (dx * l.x + dz * l.z) / (hl * lh) : 0.5;
      for (let c = 0; c < 3; c++) {
        const at = (row, s) => { const o2 = ((k * 3 + row) * 2 + s) * 9; return rows[o2 + c] * pr + rows[o2 + 3 + c] * pm + rows[o2 + 6 + c]; };
        const v0 = at(ri, 0) * (1 - side) + at(ri, 1) * side, v1 = at(ri + 1, 0) * (1 - side) + at(ri + 1, 1) * side;
        const v = (v0 * (1 - f) + v1 * f) * L.E; if (c === 0) r += v; else if (c === 1) g += v; else b += v;
      }
    }
    return out.setRGB(r + AP.sky[72], g + AP.sky[73], b + AP.sky[74]);
  };

  /** Everything the sky drives, from the sun, the moon, the camera's height, the haze and the clouds: lights, fog, the materials' aerial table, the dome. */
  function updateSky() {
    const s = sunDirection, m = moonDirection, y = s.y, nl = o.nightLight, haze = o.haze;
    const day = smooth(y, -0.12, 0.1);
    const phase = uniforms.uMoonPhase.value, litFrac = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
    const moon = (0.08 + 0.92 * litFrac) * smooth(m.y, -0.03, 0.18) * (1 - day);
    api.moonLight = moon; uniforms.uMoonLit.value = moon * Math.min(1, nl);
    const sunE = y > -0.3 ? SUN_E : 0, moonE = SUN_E * MOON_E * (0.08 + 0.92 * litFrac) * nl * (1 - day);
    lights[0].E = sunE; lights[1].E = moonE;
    lutU.uSunL.value.copy(s); lutU.uMoonL.value.copy(m); lutU.uSunE.value = sunE; lutU.uMoonE.value = moonE; lutU.uAlt.value = alt; lutU.uHaze.value = haze;
    const dip = Math.acos(PR / (PR + alt)); uniforms.uHorizon.value = -Math.sin(dip);
    // the CPU rows (2 lights x 3 heights x toward/away): ~0.2 ms, the same integral as the GPU table
    for (let k = 0; k < 2; k++) {
      const l = lights[k].dir, lh = Math.hypot(l.x, l.z), ax = lh > 1e-3 ? l.x / lh : 1, az = lh > 1e-3 ? l.z / lh : 0;
      for (let r = 0; r < 3; r++) for (let sd = 0; sd < 2; sd++) {
        const off = ((k * 3 + r) * 2 + sd) * 9;
        if (lights[k].E <= 0) { rows.fill(0, off, off + 9); continue; }
        const ce = Math.cos(rowEl[r]), sg = sd ? -1 : 1;
        scatterSums(alt, ax * ce * sg, Math.sin(rowEl[r]), az * ce * sg, l, haze, sums);
        for (let i = 0; i < 9; i++) rows[off + i] = sums[i];
      }
    }
    // the night floor: airglow and starlight (a dark night is never black)
    const night = 1 - smooth(y, -0.2, 0.15);
    uniforms.uFloor.value.set(0.0016, 0.0024, 0.0056).multiplyScalar(night);
    AP.sky[72] = 0.0016 * night; AP.sky[73] = 0.0024 * night; AP.sky[74] = 0.0056 * night;
    for (let k = 0; k < 2; k++) for (let r = 0; r < 2; r++) for (let sd = 0; sd < 2; sd++) for (let i = 0; i < 9; i++) AP.sky[k * 36 + r * 18 + sd * 9 + i] = rows[((k * 3 + r) * 2 + sd) * 9 + i] * lights[k].E;

    // the sun: its light after the air (24-step transmittance), gold then red as it sinks, gone as it crosses the horizon
    const hz = -Math.sin(dip), sy = Math.max(y, hz + 0.004), sn = Math.hypot(s.x, s.z) || 1, sc = Math.sqrt(1 - sy * sy) / sn;
    transmittance(alt, s.x * sc, sy, s.z * sc, haze, T);
    transmittance(alt, 0, 1, 0, haze, T0);
    const fade = smooth(y - hz, -0.009, 0.006);
    const cover = uniforms.uCloud.value, overcast = 1 - 0.55 * smooth(cover, 0.55, 1);
    const tMax = Math.max(T[0], T[1], T[2], 1e-6);
    const sunI = 3.2 * Math.sqrt(lum(T) / lum(T0)) * fade * overcast;
    uniforms.uSunDisc.value.set(T[0], T[1], T[2]).multiplyScalar(90 * fade);
    // the moon: phase x height, through the same air (redder low down)
    const mh = Math.max(m.y, hz + 0.004), mn = Math.hypot(m.x, m.z) || 1, mc = Math.sqrt(1 - mh * mh) / mn;
    transmittance(alt, m.x * mc, mh, m.z * mc, haze, Tm);
    const tmMax = Math.max(Tm[0], Tm[1], Tm[2], 1e-6);
    uniforms.uMoonDisc.value.set(Tm[0] / tmMax * 0.95, Tm[1] / tmMax * 0.97, Tm[2] / tmMax).multiplyScalar(2.6 * Math.pow(tmMax, 0.35) * (0.4 + 0.6 * nl));
    const moonI = 0.5 * moon * nl * overcast;
    const w = sunI / (sunI + moonI + 1e-6);
    tmpC.setRGB(Math.pow(T[0] / tMax, 0.85), Math.pow(T[1] / tMax, 0.85), Math.pow(T[2] / tMax, 0.85));
    sunLight.color.setRGB(MOON_TINT[0] * Math.pow(Tm[0] / tmMax, 0.5), MOON_TINT[1] * Math.pow(Tm[1] / tmMax, 0.5), MOON_TINT[2] * Math.pow(Tm[2] / tmMax, 0.5)).lerp(tmpC, w);
    sunLight.intensity = sunI + moonI;
    tmpV.set(s.x, Math.max(s.y, 0.05), s.z).normalize();          // never lit from below the horizon
    tmpW.set(m.x, Math.max(m.y, 0.05), m.z).normalize();
    lightDirection.copy(tmpW).lerp(tmpV, w).normalize();

    // the sky's fill: the sky's own average (55 degrees up, all around); at night a cool floor so a night scene stays dark but readable
    hemiSky.setRGB(0, 0, 0);
    for (let a = 0; a < 4; a++) { const an = a * Math.PI / 2, ce = Math.cos(0.96); radiance(Math.cos(an) * ce, Math.sin(0.96), Math.sin(an) * ce, tmpC); hemiSky.r += tmpC.r / 4; hemiSky.g += tmpC.g / 4; hemiSky.b += tmpC.b / 4; }
    const floor = nl * (0.55 + 0.45 * moon);
    hemiLight.color.copy(hemiSky).multiplyScalar(Math.PI * (1 + 1.2 * (1 - overcast))).lerp(NIGHT_SKY, 1 - day).multiplyScalar(day + (1 - day) * floor);
    if (uniforms.uAurora.value > 0) hemiLight.color.add(tmpC.setRGB(0.004, 0.03, 0.012).multiplyScalar(uniforms.uAurora.value * (1 - day) * nl));
    hemiLight.groundColor.setRGB(0.18, 0.2, 0.12).multiplyScalar(0.25 + 0.75 * day).multiply(tmpC.setRGB(0.6 + 0.4 * sunLight.color.r, 0.6 + 0.4 * sunLight.color.g, 0.6 + 0.4 * sunLight.color.b)).lerp(NIGHT_GROUND, (1 - day) * 0.8);
    hemiLight.intensity = 0.4 + 0.6 * day;
    // the horizon (90 degrees from the sun) for scene.fog and the shaders that read it
    radiance(-s.z / sn, 0.0175, s.x / sn, horizon);
    fogColor.setRGB(horizon.r / (1 + horizon.r), horizon.g / (1 + horizon.g), horizon.b / (1 + horizon.b)).lerp(tmpC.copy(NIGHT_FOG).multiplyScalar(0.7 + 0.8 * moon * nl), (1 - day) * 0.85);
    if (scene.fog) scene.fog.color.copy(fogColor);

    // the light on the clouds: the key (sun while it lights the 1.5-2 km layer, then the moon) after the air, and the sky's
    const cloudSun = smooth(y, -0.06, 0.0);
    const kc = uniforms.uKeyCol.value, kd = uniforms.uKeyDir.value;
    if (cloudSun > 0.001 || moon < 0.001) {
      const cy = Math.max(y, -0.02), cc = Math.sqrt(1 - cy * cy) / sn; transmittance(alt + 1.5, s.x * cc, Math.max(cy, 0.0), s.z * cc, haze, T);
      kc.set(T[0], T[1], T[2]).multiplyScalar(0.11 * SUN_E * cloudSun); kd.copy(s);
    } else { kc.set(MOON_TINT[0] * 0.07, MOON_TINT[1] * 0.07, MOON_TINT[2] * 0.07).multiplyScalar(moon * nl); kd.copy(m); }
    uniforms.uAmb.value.set(hemiSky.r, hemiSky.g, hemiSky.b).multiplyScalar(2.6).add(tmpV.set(0.012, 0.016, 0.028).multiplyScalar((1 - day) * (0.3 + 0.7 * moon) * nl));
    uniforms.uTauZ.value.set(BR[0] * HR + BM * 1.11 * haze * HM + BO[0] * 15, BR[1] * HR + BM * 1.11 * haze * HM + BO[1] * 15, BR[2] * HR + BM * 1.11 * haze * HM + BO[2] * 15);
    uniforms.uDark.value = 1 - smooth(y, -0.24, -0.04);
    const nightW = o.purkinje * (1 - smooth(y, -0.14, -0.02));
    uniforms.uNight.value = debugMode === 'night-off' ? 0 : nightW;

    // a non-number anywhere (a NaN camera height, setTime(undefined)) must never reach the materials: it would paint the whole scene black
    const vals = [sunLight.intensity, hemiLight.intensity, sunLight.color.r, sunLight.color.g, sunLight.color.b, hemiLight.color.r, hemiLight.color.g, hemiLight.color.b, fogColor.r, fogColor.g, fogColor.b];
    healthy = vals.every(Number.isFinite) && AP.sky.every(Number.isFinite);
    if (!healthy) {
      warnOnce('nan', `createSky: the sky computed a non-number (time ${api.time}, camera height ${alt * 1000} m); its lights fell back to plain values and the materials to plain fog until it recovers. Pass finite numbers to setTime() and keep camera.position finite.`);
      sunLight.color.setRGB(1, 0.95, 0.88); sunLight.intensity = 2.5; hemiLight.color.setRGB(0.5, 0.6, 0.75); hemiLight.groundColor.setRGB(0.15, 0.16, 0.12); hemiLight.intensity = 0.8; fogColor.setRGB(0.6, 0.7, 0.8);
      if (scene.fog) scene.fog.color.copy(fogColor);
    }
    pushMaterials();
    bakeSky(false);
    refreshEnv(false);
  }

  // the materials: aerial perspective, cloud shadows, night shift (and the debug views)
  let healthy = true, debugMode = '';
  const warned = new Set();
  const warnOnce = (k, msg) => { if (!warned.has(k)) { warned.add(k); console.warn(msg); } };
  const DEBUG = ['', 'aerial-off', 'clouds-off', 'night-off', 'air', 'nan', 'dome-off'];
  function pushMaterials() {
    if (AP.owner !== api && AP.owner !== null) return;
    AP.owner = api;
    const s = sunDirection, m = moonDirection, dm = debugMode;
    AP.on[0] = !healthy || !o.aerial || dm === 'aerial-off' ? 0 : dm === 'nan' ? 2 : dm === 'air' ? 3 : 1;
    AP.on[1] = o.haze; AP.on[2] = o.fogDensity; AP.on[3] = unit * (typeof o.aerial === 'number' ? Math.max(0, o.aerial) : 1);
    AP.sun[0] = s.x; AP.sun[1] = s.y; AP.sun[2] = s.z; AP.sun[3] = dm === 'night-off' ? 0 : uniforms.uNight.value;
    AP.moon[0] = m.x; AP.moon[1] = m.y; AP.moon[2] = m.z; AP.moon[3] = o.cloudShadows && dm !== 'clouds-off' ? 0.72 : 0;
    AP.cloud[1] = uniforms.uCloud.value; AP.cloud[2] = o.cloudHeight / unit; AP.cloud[3] = unit / o.cloudHeight; AP.unit[0] = unit;
    if (!healthy) AP.sky.fill(0);
    dome.visible = dm !== 'dome-off';
  }

  const api = {
    dome, sunLight, hemiLight, sunDirection, moonDirection, lightDirection, fogColor, time: o.time, moonLight: 0, haze: o.haze, skyLUT: skyRT.texture,
    /** Hours 0..24: the sun rises at 6, sets at 18 (an equinox day), the moon opposite. */
    setTime(h) {
      if (!Number.isFinite(Number(h))) { warnOnce('time', `createSky: setTime(${h}) needs a number of hours (0..24); the time stays ${api.time}.`); return api; }
      h = Number(h); api.time = ((h % 24) + 24) % 24;
      const a = (api.time - 6) / 24 * Math.PI * 2;                  // 0 at sunrise, pi/2 at noon
      sunDirection.set(Math.cos(a), Math.sin(a), 0.35).normalize();
      moonDirection.copy(sunDirection).multiplyScalar(-1).add(tmpV.set(0, 0.15, 0.2)).normalize();
      updateSky();
      return api;
    },
    /** Every frame: drift clouds, run shooting stars, follow the camera (the dome stays centred; the shadow box follows o.shadowTarget or the camera). */
    update(dt, camera) {
      uniforms.uTime.value += dt;
      if (AP.owner === api) { AP.cloud[0] = uniforms.uTime.value; AP.cloud[1] = uniforms.uCloud.value; } // weather.js may move the cover itself: the shadows follow
      if (o.autoTime) api.setTime(api.time + (24 * dt) / o.dayLength);
      if (++frames === 30 && renderer.toneMapping === THREE.NoToneMapping) warnOnce('tm', 'createSky: renderer.toneMapping is NoToneMapping, so the HDR sky and sun clip to white and colours look flat. Fix: renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.6; (or render through post.js createPost, which sets it).');
      if (camera && !Number.isFinite(camera.position.x + camera.position.y + camera.position.z)) { warnOnce('cam', 'createSky: update(dt, camera) got a camera whose position is not a number (NaN): the sky keeps its last state. Check the code that moves the camera.'); camera = null; }
      if (camera) {
        dome.position.copy(camera.position);
        const a2 = Math.max(2, camera.position.y * unit + o.altitude) / 1000;
        if (Math.abs(a2 - alt) > Math.max(0.01, 0.04 * alt)) { alt = a2; updateSky(); }
      }
      const target = o.shadowTarget || camera;
      if (target) {
        sunLight.target.position.copy(target.position);
        sunLight.position.copy(target.position).addScaledVector(lightDirection, shadowReach * 3);
      }
      if (csm) {
        csm.lightDirection.copy(lightDirection).negate();
        for (const l of csm.lights) { l.color.copy(sunLight.color); l.intensity = sunLight.intensity / Math.max(1, csm.lights.length * 0.55); }
        csm.update();
      }
      bakeSky(false);
      bakeAurora();
      envTick();
      if (meteors) meteors.update(dt, camera, api.isNight());
    },
    /** The sky's linear radiance toward dir (a unit Vector3), into color: the same sky the dome and the aerial perspective use (horizon colour for water, etc). */
    sampleSky(dir, color = new THREE.Color()) { return radiance(dir.x, dir.y, dir.z, color); },
    /** Optional CSM instance (when created with { csm: true, camera }). */
    csm: null,
    /** Wire a material to Cascaded Shadow Maps when CSM is enabled (safe no-op otherwise). */
    setupMaterial(m) { if (!m) return m; if (csmReady && csm) applyCsm(m); else csmMats.push(m); return m; },
    /** Use an external HDRI environment texture (e.g. from assets.js loadHDRI) for reflections & IBL; pass null to return to the procedural sky PMREM. */
    setEnvironment(tex) { customEnv = !!tex; if (tex) scene.environment = tex; else refreshEnv('now'); return api; },
    setEnvHDR(tex) { return api.setEnvironment(tex); },
    /** The scene the environment map is rendered from (the dome): add a mesh here (a weather deck) to have it lit and reflected; refreshEnv(true) renders it again now. */
    envScene,
    refreshEnv,
    isNight() { return sunDirection.y < -0.08; },
    setClouds(c) { uniforms.uCloud.value = THREE.MathUtils.clamp(c, 0, 1); updateSky(); return api; },
    /** Moon phase 0..1 (0 new, 0.25 first quarter, 0.5 full): the disc's shape, how much it lights the night and how many stars it washes out. */
    setMoonPhase(p) { uniforms.uMoonPhase.value = ((p % 1) + 1) % 1; return api.setTime(api.time); },
    setAurora(v) { uniforms.uAurora.value = clamp01(v); auroraT = -1; bakeAurora(); updateSky(); refreshEnv(true); return api; },
    /** The air's haze (Mie): 1 default, 0.3 crisp, 3 a hazy summer day (whiter sky, a bigger glow round the sun, thicker aerial perspective). */
    setHaze(v) { o.haze = api.haze = Math.max(0, Number(v) || 0); updateSky(); refreshEnv(true); return api; },
    /** How readable the night is: 1 default, 0 physically dark, 2 a bright game night. */
    setNightLight(v) { o.nightLight = Math.max(0, v); return api.setTime(api.time); },
    dispose() {
      if (scene.userData.lensSky === api) delete scene.userData.lensSky;
      if (AP.owner === api) { AP.owner = null; AP.on[0] = 0; AP.sun[3] = 0; }
      if (csm) csm.dispose(); scene.remove(dome, sunLight, sunLight.target, hemiLight); dome.geometry.dispose(); mat.dispose();
      lutMat.dispose(); auroraMat.dispose(); quad.geometry.dispose(); skyRT.dispose(); auroraRT.dispose();
      if (envTarget) envTarget.dispose(); if (cubeRT) cubeRT.dispose(); if (pmrem) pmrem.dispose(); if (meteors) meteors.dispose(); if (shadowKnob) shadowKnob.off();
    },
  };

  // sky.debug: isolate the sky's part of a scene in one step; sky.autoTime: the running clock, live
  Object.defineProperty(api, 'debug', { enumerable: true, get: () => debugMode, set(v) {
    v = v || ''; if (!DEBUG.includes(v)) { console.warn(`createSky: sky.debug = '${v}' is not a mode; use one of ${DEBUG.map((d) => `'${d}'`).join(', ')}.`); return; }
    debugMode = v; uniforms.uNight.value = v === 'night-off' ? 0 : o.purkinje * (1 - smooth(sunDirection.y, -0.14, -0.02)); pushMaterials();
  } });
  Object.defineProperty(api, 'autoTime', { enumerable: true, get: () => !!o.autoTime, set(v) { o.autoTime = !!v; } });
  /** Start (true) or pause (false) the running clock; the same as sky.autoTime = v. */
  api.setAutoTime = (v) => { o.autoTime = !!v; return api; };
  /** What the sky is doing to the scene now, and anything that looks wrong (also printed once as console.warn when found). */
  api.diagnose = () => {
    const problems = [];
    if (!healthy) problems.push('the sky computed a non-number: materials are on plain fog');
    if (renderer.toneMapping === THREE.NoToneMapping) problems.push('renderer.toneMapping is NoToneMapping: set THREE.ACESFilmicToneMapping (exposure 0.6) or use post.js');
    if (AP.owner && AP.owner !== api) problems.push('another createSky owns the materials\' aerial perspective (dispose the old sky)');
    if (scene.fog && scene.fog.isFogExp2 && scene.fog.density > 0.01) problems.push(`scene.fog.density ${scene.fog.density} is very thick: distant things vanish into fog colour`);
    if (scene.environment && !customEnv && envTarget && scene.environment !== envTarget.texture) problems.push('scene.environment was replaced by other code: the sky no longer lights reflections');
    return { time: api.time, debug: debugMode, aerial: AP.on[0], haze: o.haze, sunIntensity: sunLight.intensity, sunColor: sunLight.color.toArray(), hemi: hemiLight.color.toArray(),
      cameraHeight: alt * 1000, toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure, problems };
  };

  // shooting stars: a few streaks at a time, at random moments of the night, high in the sky
  const meteors = o.shootingStars ? (() => {
    const N = 6; const live = [];
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 6); const alpha = new Float32Array(N * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.9999; }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(1.0,0.95,0.85) * 3.0, vA); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    const lines = new THREE.LineSegments(geo, m); lines.frustumCulled = false; lines.renderOrder = -999; scene.add(lines);
    let wait = 2;
    const head = new THREE.Vector3(), tail = new THREE.Vector3(), origin = new THREE.Vector3();
    return {
      update(dt, camera, night) {
        wait -= dt;
        if (night && wait <= 0 && live.length < N) {
          wait = 1.5 + Math.random() * 6;
          const dir = new THREE.Vector3().randomDirection(); dir.y = 0.35 + Math.random() * 0.5; dir.normalize();
          const vel = new THREE.Vector3().randomDirection(); vel.y = -Math.abs(vel.y) * 0.4; vel.normalize();
          live.push({ dir, vel, t: 0, life: 0.6 + Math.random() * 0.7 });
        }
        const R = o.radius * 0.9; const c = camera ? camera.position : origin;
        for (let i = 0; i < N; i++) {
          const s = live[i];
          if (!s) { alpha[i * 2] = alpha[i * 2 + 1] = 0; continue; }
          s.t += dt;
          head.copy(s.dir).addScaledVector(s.vel, s.t * 0.35).normalize().multiplyScalar(R).add(c);
          tail.copy(s.dir).addScaledVector(s.vel, Math.max(0, s.t * 0.35 - 0.06)).normalize().multiplyScalar(R).add(c);
          pos.set([head.x, head.y, head.z, tail.x, tail.y, tail.z], i * 6);
          alpha[i * 2] = Math.sin(Math.PI * Math.min(1, s.t / s.life)); alpha[i * 2 + 1] = 0;
        }
        for (let i = live.length - 1; i >= 0; i--) if (live[i].t > live[i].life) live.splice(i, 1);
        geo.attributes.position.needsUpdate = true; geo.attributes.alpha.needsUpdate = true;
      },
      dispose() { scene.remove(lines); geo.dispose(); m.dispose(); },
    };
  })() : null;

  // a material compiled before this sky existed keeps the old program: ask the ones already in the scene to rebuild
  scene.traverse((ob) => { const ms = ob.material ? (Array.isArray(ob.material) ? ob.material : [ob.material]) : []; for (const mm of ms) if (mm && mm.fog !== false) mm.needsUpdate = true; });
  scene.userData.lensSky = api;
  AP.owner = null;
  api.setTime(o.time);
  if (uniforms.uAurora.value > 0) bakeAurora();
  refreshEnv('now');
  if (!pmrem) bakeSky(true);
  return api;
}
