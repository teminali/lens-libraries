/**
 * lens-graphics/smoke.js: lit, billowing smoke, steam, dust and vapour (exhaust clouds, blast clouds rolling over the ground, chimney columns, the aftermath of
 * explosions, condensation shrouds), for three.js r160 and later.
 *
 * Soft camera-facing puffs with procedural billows (no textures loaded), lit like a volume: every frame the cloud's density is splatted into a coarse 3D grid
 * and marched toward the sun and toward each glow, giving a light volume the shader reads per pixel, so light changes smoothly through the cloud: bright on
 * the sun side, grey-dark at the core and far side, glowing from inside when a plume or fire is in it, a silver rim when back-lit, each billow lit on its sun
 * side. Puffs grow and fade over their life, drift on a curl-noise flow and the wind, rise when hot, and fade softly into the ground and (given a depth
 * texture) any geometry: no square sprites, no hard intersection lines. A downward jet that hits the ground turns sideways (radially, or along a flame trench
 * with `deflect`) and rolls away. Every kind shares one instanced draw call (two with `split`), sorted back to front.
 *
 *   import { createSmoke } from 'lens-graphics/smoke.js';
 *   const smoke = createSmoke({ renderer, scene, sky, ground: 0 });              // sky: a createSky object (sun + ambient light)
 *   const deluge = smoke.emit({ kind: 'steam', position: new THREE.Vector3(0, 2, 0), radius: 2.5, velocity: new THREE.Vector3(0, -45, 0),
 *                               rate: 200, size: 2.2, growth: 5, deflect: { dir: new THREE.Vector3(1, 0, 0) } });   // where a plume hits the pad: out along a trench
 *   const chimney = smoke.emit({ kind: 'smoke', follow: stack, offset: new THREE.Vector3(0, 12, 0), velocity: new THREE.Vector3(0, 3, 0), rate: 20 });
 *   smoke.burst({ kind: 'smoke', position: p, count: 80, velocity: new THREE.Vector3(0, 8, 0), spread: Math.PI });       // one-shot
 *   smoke.glows = [plume.glow]; smoke.split = plume.glow.position;               // exhaust.js: the plume lights the cloud from inside
 *   smoke.vaporCone({ object: aircraft, strength: 0.8 });                         // a condensation shroud around a fast object
 *   // every frame:
 *   smoke.update(dt, camera);
 *
 * Options (all optional): renderer, scene (required), sky (createSky result; else sunDirection / sunColor / skyColor / groundColor), ground (world y of the
 * ground plane: puffs land, spread and fade into it; null), wind (Vector3 m/s, (1, 0, 0.3)), turbulence (curl-noise speed in m/s, 1.2), turbulenceScale
 * (size of the swirls in m, 9), shadow (self-shadowing strength, 1), ambient (ambient light multiplier, 1), glows ([{ position, color, intensity (candela, like a
 * PointLight) }]), depthTexture (linear view-depth texture, e.g. post.depthTexture: soft against all geometry; settable later), split (Vector3 | Object3D | () => Vector3:
 * puffs beyond it draw before renderOrder 20, puffs in front after it, so a plume or fire inside the cloud sorts right; null), max (puffs alive at once, all kinds, 6000),
 * seed (1: same seed, same clouds).
 * emit(opts) / burst(opts) options: kind ('smoke' | 'steam' | 'dust' | 'vapor', 'smoke'), position (Vector3) or follow (Object3D) + offset (its local space),
 *   radius (emission area in m, 0), velocity (Vector3 m/s, 0), spread (cone half-angle in radians around velocity, 0.3), jitter (speed variation 0..1, 0.3),
 *   rate (puffs per second, 40) or count (burst), life (s), size (start radius m), growth (radius grows to size * (1 + growth)), color, opacity, buoyancy (m/s2 up),
 *   drag (1/s toward the wind), deflect ({ dir: Vector3 trench direction (else radial), twoWay: false, spread: 0.5 rad, keep: 0.7 of the impact speed }).
 *   Kind defaults: smoke dark grey, dense, slow; steam white, buoyant, quick to thin; dust tan, heavy, ground-hugging; vapor white, thin, short-lived.
 * Returned: { group, emit(opts) -> emitter { ...opts (live: change position/rate/velocity), active, stop() }, burst(opts), vaporCone({ object, strength 0..1, radius (from the object's size), length,
 *   axis (object-space forward, +y), offset (object-space point the shroud sits at) }) -> { strength, mesh, dispose() }, glows, depthTexture, split, count (live puffs), update(dt, camera), clear(), dispose() }.
 */
import * as THREE from 'three';

const KINDS = {
  smoke: { color: 0x4d4a46, opacity: 0.9, life: 14, size: 1.5, growth: 3, buoyancy: 0.5, drag: 0.5, erode: 0.95, bump: 1.4 },
  steam: { color: 0xe8eaee, opacity: 0.95, life: 10, size: 1.5, growth: 5, buoyancy: 2.2, drag: 0.7, erode: 0.85, bump: 1.2 },
  dust: { color: 0x9c8468, opacity: 0.7, life: 9, size: 1.2, growth: 3.5, buoyancy: -0.3, drag: 1.0, erode: 1.0, bump: 1.0 },
  vapor: { color: 0xf2f4f8, opacity: 0.45, life: 2.5, size: 0.8, growth: 1.8, buoyancy: 0.1, drag: 2.0, erode: 1.2, bump: 0.6 },
};
// per-puff state: one Float32Array, STRIDE floats a puff
const F = { px: 0, py: 1, pz: 2, vx: 3, vy: 4, vz: 5, age: 6, life: 7, s0: 8, grow: 9, r: 10, g: 11, b: 12, op: 13, buoy: 14, drag: 15, rot: 16, rotv: 17, seed: 18,
  ox: 19, oz: 20, dx: 21, dz: 22, dmode: 23, keep: 24, dspread: 25, size: 26, look: 27 };
const STRIDE = 28;

const VERT = /* glsl */`
attribute vec4 aP; attribute vec4 aC; attribute vec4 aM;
uniform vec3 uSun; uniform vec3 uGlow;
varying vec2 vUv; varying vec4 vC; varying vec4 vM; varying vec3 vView; varying vec3 vCenter; varying vec3 vUpV; varying vec3 vSunV; varying vec3 vGlowV; varying float vSize; varying float vCy;
#include <fog_pars_vertex>
void main() {
  vec4 mvPosition = viewMatrix * vec4(aP.xyz, 1.0);
  mvPosition.xy += position.xy * aP.w;
  vUv = position.xy; vC = aC; vM = aM; vCenter = aP.xyz; vSize = aP.w; vCy = aP.y; vView = mvPosition.xyz;
  vUpV = viewMatrix[1].xyz;
  vSunV = normalize(mat3(viewMatrix) * uSun);
  vGlowV = (viewMatrix * vec4(uGlow, 1.0)).xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */`
precision highp float;
uniform sampler2D uNoise; uniform sampler2D uDepth;
uniform float uHasDepth, uGround, uHasGround;
uniform vec3 uSunCol, uSkyCol, uGndCol;
uniform highp sampler3D uLight; uniform vec3 uGridMin, uGridSize; uniform float uGlowLog;
varying vec2 vUv; varying vec4 vC; varying vec4 vM; varying vec3 vView; varying vec3 vCenter; varying vec3 vUpV; varying vec3 vSunV; varying vec3 vGlowV; varying float vSize; varying float vCy;
#include <fog_pars_fragment>
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 >= 1.0) discard;
  float uBump = floor(vM.w) * 0.1, uErode = fract(vM.w) * 2.0;     // the kind's look, packed per puff
  float c = cos(vM.x), s = sin(vM.x); mat2 rot = mat2(c, s, -s, c);
  vec2 nuv = rot * vUv * (0.38 + 0.012 * min(vSize, 40.0)) + vM.y * vec2(0.37, 0.71); // bigger puffs show more, smaller billows
  vec4 n1 = texture2D(uNoise, nuv + vM.z * vec2(0.02, 0.05));
  vec4 n2 = texture2D(uNoise, nuv * 2.3 + vec2(0.5) - vM.z * vec2(0.04, 0.02));
  float bill = n1.r * 0.68 + n2.r * 0.32;
  float r = sqrt(r2) * (0.82 + 0.36 * n1.g);                          // a lumpy silhouette, never a disc
  float dens = (1.0 - r) * 1.8 - (1.0 - bill) * uErode * (0.55 + 0.8 * r); // billows eat the edge most; always gone before the quad's rim
  float a = smoothstep(0.0, 0.32, dens) * smoothstep(1.0, 0.72, sqrt(r2)) * vC.a; // and a soft rim: the quad's circle never shows
  vec2 g = transpose(rot) * ((n1.ba - 0.5) * 1.3 + (n2.ba - 0.5) * 0.3);
  float nz = sqrt(1.0 - r2);
  vec3 nrm = normalize(vec3(vUv * 0.8 - g * uBump, nz + 0.35));      // a sphere with the billows embossed on it, in view space
  // soft against the ground and the scene: fade by how far the puff's surface is above / in front of them
  float surfY = vCy + dot(vec3(vUv, nz * 0.6) * vSize, vUpV);
  if (uHasGround > 0.5) a *= smoothstep(uGround, uGround + vSize * 0.25, surfY);
  float vz = -vView.z - nz * vSize * 0.5;
  if (uHasDepth > 0.5) { float sd = texture2D(uDepth, gl_FragCoord.xy / vec2(textureSize(uDepth, 0))).r; if (sd > 0.0) a *= clamp((sd - vz) / (vSize * 0.6), 0.0, 1.0); }
  a *= smoothstep(0.2, 0.2 + vSize * 1.5, vz);                        // never a wall of smoke on the lens
  if (a < 0.002) discard;
  // light: the sun through the cloud (r) and the glows through it (gba), read per pixel from the cloud's light volume at this point of the puff, so light
  // changes smoothly across puffs; wrapped over the puff, a forward-scatter rim when back-lit; sky and ground fill
  vec3 wp = vCenter + transpose(mat3(viewMatrix)) * (vec3(vUv, nz * 0.6) * vSize);
  vec4 lv = texture(uLight, (wp - uGridMin) / uGridSize);
  float T = lv.r;
  // each billow lit on its sun side: compare the density a step toward the sun (on screen) with here
  vec2 ls = normalize(vSunV.xy + 1e-4) * 0.2;
  float bt = texture2D(uNoise, nuv + rot * ls * 0.3 + vM.z * vec2(0.02, 0.05)).r * 0.68 + n2.r * 0.32;
  float dt = (1.0 - length(vUv + ls)) * 1.8 - (1.0 - bt) * uErode * (0.55 + 0.8 * r);
  float self = clamp(1.0 - (dt - dens) * 1.4 * length(vSunV.xy), 0.3, 1.25);
  float ndl = dot(nrm, vSunV);
  float wrap = clamp((ndl + 0.45) / 1.45, 0.0, 1.0);
  float cosv = dot(vSunV, normalize(vView));
  float hg = 0.75 / pow(1.25 - cosv, 1.5) * 0.07;                     // Henyey-Greenstein g=0.5, relative to isotropic
  vec3 sun = uSunCol * T * (wrap * 0.9 * self + 0.1 + hg * (1.0 - smoothstep(0.1, 0.9, dens)));
  float up = dot(nrm, vUpV) * 0.5 + 0.5;
  vec3 amb = mix(uGndCol, uSkyCol, up) * (0.6 + 0.4 * T) * (0.8 + 0.2 * nz);
  vec3 gd = normalize(vGlowV - (vView + vec3(vUv, nz) * vSize));
  vec3 glow = (exp2(lv.gba * uGlowLog) - 1.0) * (0.55 + 0.45 * dot(nrm, gd));
  vec3 col = vC.rgb * (sun + amb + glow) * 0.3183;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  gl_FragColor.rgb *= a;
}`;

// a tileable billow-noise texture: r = billowy fbm, g = smooth fbm, ba = gradient of r
function noiseTexture(N = 128) {
  const P = 16; const h = (x, y, o) => { const s = Math.sin(((x % P + P) % P) * 127.1 + ((y % P + P) % P) * 311.7 + o * 74.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y, per, o) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const hh = (a, b) => h(((a % per) + per) % per, ((b % per) + per) % per, o);
    return (hh(xi, yi) * (1 - u) + hh(xi + 1, yi) * u) * (1 - v) + (hh(xi, yi + 1) * (1 - u) + hh(xi + 1, yi + 1) * u) * v; };
  const field = new Float32Array(N * N); const smooth = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let b = 0, sm = 0, a = 0.5, f = 4;
    for (let k = 0; k < 5; k++) { const n = vn(x / N * f, y / N * f, f, k); b += a * (1 - Math.abs(n * 2 - 1)); sm += a * n; f *= 2; a *= 0.5; }
    field[y * N + x] = b / 0.97; smooth[y * N + x] = sm / 0.97;
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; const at = (xx, yy) => field[((yy + N) % N) * N + ((xx + N) % N)];
    const gx = (at(x + 1, y) - at(x - 1, y)) * N / 24, gy = (at(x, y + 1) - at(x, y - 1)) * N / 24;
    data[i * 4] = Math.min(255, field[i] * 255); data[i * 4 + 1] = Math.min(255, smooth[i] * 255);
    data[i * 4 + 2] = Math.max(0, Math.min(255, (0.5 + gx * 0.5) * 255)); data[i * 4 + 3] = Math.max(0, Math.min(255, (0.5 + gy * 0.5) * 255));
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function rng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// divergence-free swirl (curl of a sine potential, two octaves): smooth, cheap, deterministic
function curl(x, y, z, t, k, out) {
  let vx = 0, vy = 0, vz = 0;
  for (let o = 0; o < 2; o++) {
    const kk = k * (o ? 2.3 : 1), a = o ? 0.45 : 1, ph = o ? 1.7 : 0, tt = t * (o ? 0.5 : 0.3);
    const sx = Math.sin(kk * x + ph + tt), cx = Math.cos(kk * x + ph + tt), sy = Math.sin(kk * y + 2.1 + ph + tt), cy = Math.cos(kk * y + 2.1 + ph + tt), sz = Math.sin(kk * z + 4.2 + ph + tt), cz = Math.cos(kk * z + 4.2 + ph + tt);
    const s8x = Math.sin(0.8 * kk * x + 1.3), c8x = Math.cos(0.8 * kk * x + 1.3), s8y = Math.sin(0.8 * kk * y + 0.4), c8y = Math.cos(0.8 * kk * y + 0.4), s8z = Math.sin(0.8 * kk * z + 2.6), c8z = Math.cos(0.8 * kk * z + 2.6);
    // A = (sin(ky)cos(.8kz), sin(kz)cos(.8kx), sin(kx)cos(.8ky)); v = curl A
    vx += a * (-0.8 * sx * s8y - cz * c8x);
    vy += a * (-0.8 * sy * s8z - cx * c8y);
    vz += a * (-0.8 * sz * s8x - cy * c8z);
  }
  return out.set(vx, vy, vz);
}

export function createSmoke(opts = {}) {
  const o = { ground: null, wind: new THREE.Vector3(1, 0, 0.3), turbulence: 1.2, turbulenceScale: 9, shadow: 1, ambient: 1, max: 6000, seed: 1, glows: [], ...opts };
  const { scene } = o;
  if (!scene) throw new Error('createSmoke needs { scene }');
  const rand = rng(o.seed * 9973 + 17);
  const group = new THREE.Group(); group.name = 'lens-smoke'; scene.add(group);
  const noise = noiseTexture();
  const quad = new THREE.BufferGeometry();
  quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  const shared = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uGlow: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color(3, 3, 3) }, uSkyCol: { value: new THREE.Color(0.6, 0.7, 0.9) },
    uGndCol: { value: new THREE.Color(0.2, 0.2, 0.18) }, uNoise: { value: noise }, uDepth: { value: null }, uHasDepth: { value: 0 }, uGround: { value: o.ground ?? 0 }, uHasGround: { value: o.ground == null ? 0 : 1 } };
  // every kind in one instanced mesh: one draw call, and smoke, steam and dust sort correctly against each other
  const pools = {};
  function pool() {
    if (pools.all) return pools.all;
    const cap = o.max;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(uniforms, shared);
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, fog: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    // two layers: puffs beyond `split` and puffs in front of it (one draw call each; without split everything is in the far layer)
    const layers = [15, 25].map((order, k) => {
      const geo = new THREE.InstancedBufferGeometry(); geo.index = quad.index; geo.setAttribute('position', quad.attributes.position);
      const attrs = {};
      for (const n of ['aP', 'aC', 'aM']) { attrs[n] = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); attrs[n].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, attrs[n]); }
      geo.instanceCount = 0;
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = order; mesh.name = k ? 'lens-smoke-near' : 'lens-smoke-far'; mesh.visible = false; group.add(mesh);
      return { geo, attrs, mesh, n: 0 };
    });
    return (pools.all = { cap, n: 0, s: new Float32Array(cap * STRIDE), key: new Float32Array(cap), order: new Uint32Array(cap), tmp: new Uint32Array(cap), counts: new Uint32Array(1025), layers, mat });
  }

  const emitters = [];
  const td = new THREE.Vector3(), tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tc = new THREE.Color();
  function settings(e) {
    const K = KINDS[e.kind] || KINDS.smoke;
    return { kind: 'smoke', position: new THREE.Vector3(), offset: new THREE.Vector3(), radius: 0, velocity: new THREE.Vector3(), spread: 0.3, jitter: 0.3, rate: 40,
      life: K.life, size: K.size, growth: K.growth, opacity: K.opacity, buoyancy: K.buoyancy, drag: K.drag, active: true, _acc: 0, ...e, color: new THREE.Color(e.color ?? K.color) };
  }
  function spawn(e, count, dt) {
    const P = pool(); const K = KINDS[e.kind] || KINDS.smoke; const base = e.follow ? e.follow.localToWorld(tv2.copy(e.offset)) : tv2.copy(e.position);
    const speed = e.velocity.length(); const dir = speed > 1e-6 ? tv.copy(e.velocity).divideScalar(speed) : tv.set(0, 1, 0);
    tq.setFromUnitVectors(up, dir);
    for (let k = 0; k < count; k++) {
      if (P.n >= P.cap) return;
      const s = P.s, i = P.n++ * STRIDE;
      // a random point in the emission ball, a random direction inside the cone
      let x, y, z; do { x = rand() * 2 - 1; y = rand() * 2 - 1; z = rand() * 2 - 1; } while (x * x + y * y + z * z > 1);
      const ct = 1 - rand() * (1 - Math.cos(Math.min(Math.PI, e.spread))), st = Math.sqrt(Math.max(0, 1 - ct * ct)), ph = rand() * Math.PI * 2;
      const d = td.set(Math.cos(ph) * st, ct, Math.sin(ph) * st).applyQuaternion(tq);
      const sp = speed * (1 + (rand() - 0.5) * 2 * e.jitter);
      const pre = dt * rand(); // spread puffs born this frame along the frame, so a fast jet is a stream and not a row of beads
      s[i + F.vx] = d.x * sp + (speed > 1e-6 ? 0 : (rand() - 0.5) * 0.5); s[i + F.vy] = d.y * sp; s[i + F.vz] = d.z * sp + (speed > 1e-6 ? 0 : (rand() - 0.5) * 0.5);
      s[i + F.px] = base.x + x * e.radius + s[i + F.vx] * pre; s[i + F.py] = base.y + y * e.radius + s[i + F.vy] * pre; s[i + F.pz] = base.z + z * e.radius + s[i + F.vz] * pre;
      s[i + F.age] = pre; s[i + F.life] = e.life * (0.7 + 0.6 * rand()); s[i + F.s0] = e.size * (0.55 + 0.9 * rand()); s[i + F.grow] = e.growth * (0.7 + 0.6 * rand());
      const v = 0.88 + 0.24 * rand(); s[i + F.r] = e.color.r * v; s[i + F.g] = e.color.g * v; s[i + F.b] = e.color.b * v; s[i + F.op] = e.opacity;
      s[i + F.buoy] = e.buoyancy; s[i + F.drag] = e.drag; s[i + F.rot] = rand() * 6.283; s[i + F.rotv] = (rand() - 0.5) * 0.5; s[i + F.seed] = rand();
      const df = e.deflect; s[i + F.ox] = base.x; s[i + F.oz] = base.z;
      s[i + F.dmode] = df ? (df.dir ? (df.twoWay ? 2 : 1) : 0) : 0; s[i + F.keep] = df?.keep ?? 0.7; s[i + F.dspread] = df?.spread ?? 0.5;
      if (df?.dir) { const l = Math.hypot(df.dir.x, df.dir.z) || 1; s[i + F.dx] = df.dir.x / l; s[i + F.dz] = df.dir.z / l; }
      s[i + F.size] = s[i + F.s0]; s[i + F.look] = Math.floor(K.bump * 10) + K.erode * 0.5;
    }
  }

  // light through the cloud: a coarse density grid over every live puff, marched toward the sun and each glow
  const G = 24, grid = new Float32Array(G * G * G), gtmp = new Float32Array(G * G * G);
  const gmin = new THREE.Vector3(), gcell = new THREE.Vector3();
  function buildGrid() {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, smax = 0;
    for (const P of Object.values(pools)) for (let j = 0; j < P.n; j++) { const i = j * STRIDE, s = P.s;
      x0 = Math.min(x0, s[i]); x1 = Math.max(x1, s[i]); y0 = Math.min(y0, s[i + 1]); y1 = Math.max(y1, s[i + 1]); z0 = Math.min(z0, s[i + 2]); z1 = Math.max(z1, s[i + 2]); smax = Math.max(smax, s[i + F.size]); }
    if (x0 === Infinity) return false;
    const pad = smax; gmin.set(x0 - pad, y0 - pad, z0 - pad);
    gcell.set((x1 - x0 + 2 * pad) / G, (y1 - y0 + 2 * pad) / G, (z1 - z0 + 2 * pad) / G);
    grid.fill(0);
    const vol = gcell.x * gcell.y * gcell.z;
    for (const P of Object.values(pools)) for (let j = 0; j < P.n; j++) { const i = j * STRIDE, s = P.s;
      const ix = Math.min(G - 1, (s[i] - gmin.x) / gcell.x | 0), iy = Math.min(G - 1, (s[i + 1] - gmin.y) / gcell.y | 0), iz = Math.min(G - 1, (s[i + 2] - gmin.z) / gcell.z | 0);
      grid[(iz * G + iy) * G + ix] += s[i + F.op] * s[i + F.size] * s[i + F.size] * 2.2 / vol; // opacity x cross-section / cell volume = extinction per metre
    }
    // one box blur along each axis: a puff covers more than its own cell
    for (let ax = 0; ax < 3; ax++) {
      const st = ax === 0 ? 1 : ax === 1 ? G : G * G; gtmp.set(grid);
      for (let c = 0; c < grid.length; c++) { const k = ax === 0 ? c % G : ax === 1 ? ((c / G) | 0) % G : (c / (G * G)) | 0;
        grid[c] = (gtmp[c] * 2 + (k > 0 ? gtmp[c - st] : 0) + (k < G - 1 ? gtmp[c + st] : 0)) * 0.25; }
    }
    return true;
  }
  // light left after optical depth tau, with a cheap multiple-scattering tail: thick clouds go grey inside, not black
  const trans = (tau) => 0.5 * Math.exp(-tau * 0.25) + 0.5 * Math.exp(-tau * 0.06);
  function depthTo(x, y, z, dx, dy, dz, len, steps) {
    const h = len / steps; let tau = 0;
    for (let k = 1; k <= steps; k++) {
      const ix = Math.floor((x + dx * h * k - gmin.x) / gcell.x), iy = Math.floor((y + dy * h * k - gmin.y) / gcell.y), iz = Math.floor((z + dz * h * k - gmin.z) / gcell.z);
      if (ix < 0 || iy < 0 || iz < 0 || ix >= G || iy >= G || iz >= G) break;
      tau += grid[(iz * G + iy) * G + ix] * h;
    }
    return tau;
  }
  // the light volume the shader reads: per cell, sunlight left after the cloud toward the sun (r) and glow light left after the cloud toward each glow (gba)
  // bytes (fast to filter everywhere); glow is stored on a log scale: near a plume it spans 1:10000, and a linear byte would band
  const light8 = new Uint8Array(G * G * G * 4), glowF = new Float32Array(G * G * G * 3);
  const lightTex = new THREE.Data3DTexture(light8, G, G, G);
  Object.assign(lightTex, { format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1 });
  lightTex.wrapS = lightTex.wrapT = lightTex.wrapR = THREE.ClampToEdgeWrapping;
  shared.uLight = { value: lightTex }; shared.uGridMin = { value: new THREE.Vector3() }; shared.uGridSize = { value: new THREE.Vector3(1, 1, 1) }; shared.uGlowLog = { value: 0 };
  function lightGrid(glows) {
    const reach = Math.max(gcell.x, gcell.y, gcell.z) * G; let gmax = 0;
    for (let iz = 0, c = 0; iz < G; iz++) for (let iy = 0; iy < G; iy++) for (let ix = 0; ix < G; ix++, c++) {
      const x = gmin.x + (ix + 0.5) * gcell.x, y = gmin.y + (iy + 0.5) * gcell.y, z = gmin.z + (iz + 0.5) * gcell.z;
      light8[c * 4] = 255 * trans(depthTo(x, y, z, sunDir.x, sunDir.y, sunDir.z, reach, 10) * o.shadow);
      let gr = 0, gg = 0, gb = 0;
      for (const g of glows) {
        if (!g || !(g.intensity > 0)) continue;
        const dx = g.position.x - x, dy = g.position.y - y, dz = g.position.z - z, d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2) || 1;
        const e = g.intensity / (d2 + 4) * trans(depthTo(x, y, z, dx / d, dy / d, dz / d, d, 6) * o.shadow * 0.25);
        tc.set(g.color ?? 0xffa060); gr += tc.r * e; gg += tc.g * e; gb += tc.b * e;
      }
      glowF[c * 3] = gr; glowF[c * 3 + 1] = gg; glowF[c * 3 + 2] = gb; gmax = Math.max(gmax, gr, gg, gb);
    }
    const L = Math.log2(1 + gmax), k = L > 0 ? 255 / L : 0;
    for (let c = 0, n = G * G * G; c < n; c++) for (let j = 1; j < 4; j++) light8[c * 4 + j] = Math.log2(1 + glowF[c * 3 + j - 1]) * k;
    shared.uGlowLog.value = L;
    lightTex.needsUpdate = true;
    shared.uGridMin.value.copy(gmin); shared.uGridSize.value.copy(gcell).multiplyScalar(G);
  }

  const sunDir = new THREE.Vector3(), camF = new THREE.Vector3(), flow = new THREE.Vector3();
  const cones = [];
  let time = 0;
  const api = {
    group, glows: o.glows, split: o.split || null,
    get depthTexture() { return shared.uDepth.value; },
    set depthTexture(t) { shared.uDepth.value = t || null; shared.uHasDepth.value = t ? 1 : 0; },
    get count() { return Object.values(pools).reduce((s, P) => s + P.n, 0); },
    /** A continuous source; returns its live settings (move .position, change .rate, .velocity...), .stop() ends it. */
    emit(e = {}) { const em = settings(e); em.stop = () => { em.active = false; }; emitters.push(em); return em; },
    /** A one-shot puff of `count`. */
    burst(e = {}) { const em = settings(e); spawn(em, e.count ?? 50, 0); return api; },
    clear() { for (const P of Object.values(pools)) P.n = 0; return api; },
    vaporCone(c) { const v = makeCone(c); cones.push(v); return v; },
    update(dt, camera) {
      time += dt;
      // light from the sky object (or the options): direction toward the light, its colour x strength, sky and ground fill
      if (o.sky) {
        const L = o.sky.sunLight; sunDir.subVectors(L.position, L.target.position).normalize();
        shared.uSunCol.value.copy(L.color).multiplyScalar(L.intensity);
        // fill: the hemisphere light plus the sky's own glow (what scene.environment gives PBR surfaces), estimated from the horizon colour
        const H = o.sky.hemiLight;
        // (half grey: light scattered many times inside a cloud loses the sky's blue)
        const sk = shared.uSkyCol.value.copy(H.color).multiplyScalar(H.intensity).add(tc.copy(o.sky.fogColor).multiplyScalar(2.4));
        const gn = shared.uGndCol.value.copy(H.groundColor).multiplyScalar(H.intensity).add(tc.copy(o.sky.fogColor).multiplyScalar(0.8));
        for (const c of [sk, gn]) { const l = (c.r + c.g + c.b) / 3; c.setRGB(c.r + (l - c.r) * 0.6, c.g + (l - c.g) * 0.6, c.b + (l - c.b) * 0.6).multiplyScalar(o.ambient); }
      } else {
        sunDir.copy(o.sunDirection || tv.set(0.4, 0.8, 0.3)).normalize();
        shared.uSunCol.value.set(o.sunColor ?? 0xfff2e0).multiplyScalar(3); shared.uSkyCol.value.set(o.skyColor ?? 0x9ab8e0).multiplyScalar(o.ambient); shared.uGndCol.value.set(o.groundColor ?? 0x4a4438).multiplyScalar(0.6 * o.ambient);
      }
      shared.uSun.value.copy(sunDir);
      const glows = api.glows || [];
      if (glows[0]) shared.uGlow.value.copy(glows[0].position);
      for (const c of cones) c.update(dt);
      for (const e of emitters) { if (!e.active || e.rate <= 0) continue; e._acc += e.rate * dt; const k = e._acc | 0; e._acc -= k; if (k) spawn(e, k, dt); }
      // move: drag toward the wind, buoyancy, swirl, ground contact (a jet hitting the ground turns sideways and rolls), growth and fade
      const k = (Math.PI * 2) / o.turbulenceScale, W = o.wind, gy = o.ground;
      for (const P of Object.values(pools)) {
        const s = P.s;
        for (let j = 0; j < P.n; j++) {
          let i = j * STRIDE;
          s[i + F.age] += dt;
          if (s[i + F.age] >= s[i + F.life]) { P.n--; if (j < P.n) s.copyWithin(i, P.n * STRIDE, P.n * STRIDE + STRIDE); j--; continue; }
          const a = s[i + F.age] / s[i + F.life];
          const dr = Math.min(1, s[i + F.drag] * dt);
          s[i + F.vx] += (W.x - s[i + F.vx]) * dr; s[i + F.vy] += (W.y - s[i + F.vy]) * dr; s[i + F.vz] += (W.z - s[i + F.vz]) * dr;
          s[i + F.vy] += s[i + F.buoy] * (1 - a) * dt;
          curl(s[i], s[i + 1], s[i + 2], time + s[i + F.seed] * 3, k, flow);
          const tb = o.turbulence * (0.4 + Math.min(1.6, s[i + F.size] / 3));
          s[i] += (s[i + F.vx] + flow.x * tb) * dt; s[i + 1] += (s[i + F.vy] + flow.y * tb * 0.6) * dt; s[i + 2] += (s[i + F.vz] + flow.z * tb) * dt;
          const size = s[i + F.s0] * (1 + s[i + F.grow] * Math.sqrt(a)); s[i + F.size] = size;
          if (gy != null && s[i + 1] - size * 0.5 < gy) {
            s[i + 1] = gy + size * 0.5;
            if (s[i + F.vy] < 0) {
              const vin = -s[i + F.vy]; s[i + F.vy] = vin * 0.04;
              let dx, dz; const m = s[i + F.dmode], sd = s[i + F.seed];
              if (m > 0) { dx = s[i + F.dx]; dz = s[i + F.dz]; if (m === 2 && sd < 0.5) { dx = -dx; dz = -dz; } }
              else { dx = s[i] - s[i + F.ox]; dz = s[i + 2] - s[i + F.oz]; const l = Math.hypot(dx, dz); if (l < 1e-3) { dx = Math.cos(sd * 40); dz = Math.sin(sd * 40); } else { dx /= l; dz /= l; } }
              const an = (((sd * 7.31) % 1) - 0.5) * 2 * s[i + F.dspread], ca = Math.cos(an), sa = Math.sin(an);
              const keep = vin * s[i + F.keep] * (0.6 + 0.8 * ((sd * 3.7) % 1));
              s[i + F.vx] += (dx * ca - dz * sa) * keep; s[i + F.vz] += (dx * sa + dz * ca) * keep;
            }
          }
          s[i + F.rot] += s[i + F.rotv] * dt;
        }
      }
      // lighting through the cloud
      if (buildGrid()) lightGrid(glows);
      // write the GPU buffers, back to front (a counting sort on view depth: O(n), no allocation)
      if (camera) camera.getWorldDirection(camF);
      const cp = camera ? camera.position : tv.set(0, 0, 0);
      for (const P of Object.values(pools)) {
        const s = P.s, n = P.n; let dmin = Infinity, dmax = -Infinity;
        for (let j = 0; j < n; j++) { const i = j * STRIDE; const d = (s[i] - cp.x) * camF.x + (s[i + 1] - cp.y) * camF.y + (s[i + 2] - cp.z) * camF.z; P.key[j] = d; if (d < dmin) dmin = d; if (d > dmax) dmax = d; }
        const B = 1024, sc = (B - 1) / Math.max(1e-3, dmax - dmin); P.counts.fill(0);
        for (let j = 0; j < n; j++) { const b = (B - 1) - ((P.key[j] - dmin) * sc | 0); P.tmp[j] = b; P.counts[b + 1]++; }
        for (let b = 0; b < B; b++) P.counts[b + 1] += P.counts[b];
        for (let j = 0; j < n; j++) P.order[P.counts[P.tmp[j]]++] = j;
        // the split: the view depth of api.split (e.g. a plume or a fire drawn with renderOrder 20 sits between the two layers)
        let cut = Infinity;
        if (api.split) { const sp = typeof api.split === 'function' ? api.split() : api.split.isObject3D ? api.split.getWorldPosition(tv) : api.split; cut = (sp.x - cp.x) * camF.x + (sp.y - cp.y) * camF.y + (sp.z - cp.z) * camF.z; }
        P.layers[0].n = P.layers[1].n = 0;
        for (let r = 0; r < n; r++) {
          const j = P.order[r], i = j * STRIDE, a = s[i + F.age] / s[i + F.life];
          const L = P.layers[P.key[j] > cut ? 0 : 1], w = L.n++ * 4;
          const aP = L.attrs.aP.array, aC = L.attrs.aC.array, aM = L.attrs.aM.array;
          const fade = Math.min(1, a / 0.04) * (1 - THREE.MathUtils.smoothstep(a, 0.55, 1)) / (1 + s[i + F.grow] * Math.sqrt(a) * 0.06);
          aP[w] = s[i]; aP[w + 1] = s[i + 1]; aP[w + 2] = s[i + 2]; aP[w + 3] = s[i + F.size];
          aC[w] = s[i + F.r]; aC[w + 1] = s[i + F.g]; aC[w + 2] = s[i + F.b]; aC[w + 3] = s[i + F.op] * fade;
          aM[w] = s[i + F.rot]; aM[w + 1] = s[i + F.seed] * 7.3; aM[w + 2] = s[i + F.age] * 0.6; aM[w + 3] = s[i + F.look];
        }
        for (const L of P.layers) {
          L.geo.instanceCount = L.n; L.mesh.visible = L.n > 0;
          for (const at of Object.values(L.attrs)) { if (at.clearUpdateRanges) { at.clearUpdateRanges(); at.addUpdateRange(0, L.n * 4); } at.needsUpdate = true; }
        }
      }
    },
    dispose() { scene.remove(group); quad.dispose(); noise.dispose(); lightTex.dispose(); for (const P of Object.values(pools)) { P.layers.forEach((L) => L.geo.dispose()); P.mat.dispose(); } cones.forEach((c) => c.dispose()); },
  };

  // condensation shroud: a translucent streaked bell around a fast object, opening backward, plus vapour shed from its rim
  function makeCone({ object, strength = 1, radius, length, axis = new THREE.Vector3(0, 1, 0), offset = new THREE.Vector3() }) {
    const box = new THREE.Box3().setFromObject(object); const sz = box.getSize(new THREE.Vector3());
    const R = radius ?? Math.max(0.5, Math.min(sz.x, sz.y, sz.z) * 0.5 * 2.2); const Lc = length ?? R * 2.2;
    const prof = [...Array(14)].map((_, i) => { const u = i / 13; return new THREE.Vector2(R * (0.45 + 0.55 * Math.pow(u, 0.6)), -u * Lc); });
    const geo = new THREE.LatheGeometry(prof, 48);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noise }, uS: { value: strength }, uT: { value: 0 }, uSunCol: shared.uSunCol, uSkyCol: shared.uSkyCol, uSun: shared.uSun },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vNw; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = -mv.xyz; vN = normalMatrix * normal; vNw = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uNoise; uniform float uS, uT; uniform vec3 uSunCol, uSkyCol, uSun; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vNw;
        void main(){ float u = vUv.y; vec4 n = texture2D(uNoise, vec2(vUv.x * 3.0, u * 0.6 - uT * 0.8)); vec4 n2 = texture2D(uNoise, vec2(vUv.x * 7.0 + 0.3, u * 1.4 - uT * 1.7));
          float streak = smoothstep(0.35, 0.85, n.g * 0.6 + n2.r * 0.5);
          float prof = smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.12, 1.0, u));    // densest at the sharp front edge, thinning toward the back
          float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float a = uS * prof * (0.35 + 0.65 * streak) * (0.12 + 0.88 * fres * fres) * 0.85;
          vec3 c = vec3(0.95, 0.97, 1.0) * (uSunCol * (0.7 + 0.3 * max(dot(vNw, uSun), 0.0)) + uSkyCol * 1.3) * 0.3183;
          gl_FragColor = vec4(c * a, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 30; mesh.frustumCulled = false; group.add(mesh);
    const ax = axis.clone().normalize(); const qa = new THREE.Quaternion().setFromUnitVectors(up, ax);
    const shed = api.emit({ kind: 'vapor', rate: 0, size: R * 0.35, growth: 1.5, life: 1.6, velocity: new THREE.Vector3(), spread: Math.PI, jitter: 0.5, radius: R * 0.8 });
    const wq = new THREE.Quaternion(), rim = new THREE.Vector3();
    const v = {
      mesh, strength,
      update(dt) {
        mat.uniforms.uT.value += dt; mat.uniforms.uS.value = v.strength; mesh.visible = v.strength > 0.01;
        object.updateWorldMatrix(true, false); object.getWorldQuaternion(wq); object.localToWorld(mesh.position.copy(offset));
        mesh.quaternion.copy(wq).multiply(qa); mesh.position.addScaledVector(tv.copy(ax).applyQuaternion(wq), Lc * 0.2);
        shed.position.copy(rim.set(0, -Lc * 0.9, 0).applyQuaternion(mesh.quaternion).add(mesh.position)); shed.rate = 70 * Math.max(0, v.strength);
      },
      dispose() { group.remove(mesh); geo.dispose(); mat.dispose(); shed.stop(); cones.splice(cones.indexOf(v), 1); },
    };
    return v;
  }

  if (o.depthTexture) api.depthTexture = o.depthTexture;
  return api;
}
