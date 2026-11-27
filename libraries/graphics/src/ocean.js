/**
 * lens-graphics/ocean.js: an endless ocean, for three.js r160 and later.
 *
 * One call gives a sea that reaches the horizon around the camera: 8 Gerstner waves moved in the vertex shader (and the same waves on the CPU for boats),
 * per-pixel wave normals with two scrolling detail layers, fresnel reflection of scene.environment (the sky.js env map, so the water mirrors the sky),
 * a sharp sun glint that spreads into a glitter path far away, light through the wave crests, turquoise shallows over sand turning deep blue (from a
 * depth or ground function), foam on the crests and along the shore, the scene's fog, and a camera-following grid that is dense near and coarse far.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   import { createOcean } from 'lens-graphics/ocean.js';
 *   const sky = createSky({ renderer, scene, time: 16 });
 *   const ocean = createOcean({ renderer, scene, sky, groundAt: (x, z) => islandHeight(x, z) }); // groundAt is optional: shallows + shore foam
 *   // every frame:
 *   sky.update(dt, camera); ocean.update(dt, camera);
 *   boat.position.y = ocean.heightAt(boat.position.x, boat.position.z);      // buoyancy: the CPU wave matches the shader
 *   boat.quaternion.setFromUnitVectors(UP, ocean.normalAt(boat.position.x, boat.position.z));
 *
 * Options (all optional): renderer (needed only for `reflection`), scene (added to it), sky (createSky result: its key light (sky.lightDirection: the sun by
 * day, the moon at night, which then lays a glitter path) for glint and crest light; without it the first DirectionalLight in the scene), level (water height y, 0), size (radius of the water disc in m, 4000: keep camera.far above it),
 * waveHeight (crest to trough of the big waves in m, 1.4), waveLength (longest wave in m, 60), choppiness (0..1 sharp crests, 0.65),
 * windDirection (degrees, waves travel toward it, 30), speed (1), foam (0..1 crest foam, 0.6), shoreFoam (width of shore foam in m of depth, 2.5),
 * deepColor ('#042a45' the colour deep water scatters), bottomColor ('#d8c69a' sand seen through shallow water), clarity (1: higher sees deeper),
 * depth (water depth in m where nothing is known, 40), depthAt ((x, z) => depth in m, positive under water) or groundAt ((x, z) => ground height y),
 * depthArea ({ x: 0, z: 0, size: 512 } the square sampled from depthAt/groundAt once at creation), depthResolution (256),
 * reflection (false: true adds a planar mirror pass of the scene, half resolution, for boats/cliffs reflected exactly; costs one extra scene render),
 * shadows (true: the water receives shadows).
 * Returned: { mesh, material, level, time, heightAt(x, z, t?), normalAt(x, z, t?, out?), depthAt(x, z), setDepth(depthAt|null), update(dt, camera), dispose() }.
 */
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

const NW = 8;
const SPREAD = [0, 0.55, -0.45, 0.95, -0.85, 0.3, -1.2, 1.45];  // radians off the wind for each wave
const PHASE = [0, 1.7, 3.1, 4.4, 0.9, 2.6, 5.3, 3.8];
const DEPTH_MAX = 40; // depth texture encodes sqrt(depth / DEPTH_MAX): fine steps in the shallows

function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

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
  // tileable value noise (periods divide N), fbm for soft foam and a ridged version for lace
  const lat = new Float32Array(64 * 64); for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const vn = (x, y, p) => {
    const fx = x / N * p, fy = y / N * p; const ix = Math.floor(fx), iy = Math.floor(fy); let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const g = (a, b) => lat[((b % p) * 64 + (a % p)) + p * 7 % 64];
    return (g(ix, iy) * (1 - tx) + g(ix + 1, iy) * tx) * (1 - ty) + (g(ix, iy + 1) * (1 - tx) + g(ix + 1, iy + 1) * tx) * ty;
  };
  // tileable cellular noise: F2 - F1 is small along cell borders, which makes a web (foam lace, caustics)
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

// a disc of rings that grow geometrically: ~constant screen density, ~50k vertices to the horizon
function polarGrid(radius, segs = 200, growth = 1.034, r0 = 0.6) {
  const rings = []; for (let r = r0; r < radius; r *= growth) rings.push(r); rings.push(radius);
  const pos = new Float32Array((1 + rings.length * segs) * 3);
  let k = 3;
  for (const r of rings) for (let s = 0; s < segs; s++) { const a = s / segs * Math.PI * 2; pos[k++] = Math.cos(a) * r; pos[k++] = 0; pos[k++] = Math.sin(a) * r; }
  const idx = [];
  for (let s = 0; s < segs; s++) idx.push(0, 1 + (s + 1) % segs, 1 + s);
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < segs; s++) {
    const a = 1 + i * segs + s, b = 1 + i * segs + (s + 1) % segs, c = a + segs, d = b + segs;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

const COMMON = /* glsl */`
uniform vec4 uW[${NW}];   // dir.x, dir.z, amplitude, k
uniform vec4 uW2[${NW}];  // Q, omega, phase, wavelength
uniform float uTime; uniform vec3 uCam; uniform float uLevel; uniform float uDeep;
uniform sampler2D uDepthTex; uniform vec3 uDepthRect;
varying vec3 vOGrid; varying vec3 vOWorld; varying float vOHeight;
float oceanDepth(vec2 p) {
#ifdef OCEAN_DEPTH
  vec2 uv = (p - uDepthRect.xy) * uDepthRect.z;
  float e = texture2D(uDepthTex, clamp(uv, 0.0, 1.0)).r;
  vec2 o = abs(uv - 0.5) - 0.5;
  return mix(e * e * ${DEPTH_MAX.toFixed(1)}, uDeep, smoothstep(0.0, 0.15, max(o.x, o.y)));
#else
  return uDeep;
#endif
}
float oceanDamp(float depth) { return mix(0.12, 1.0, smoothstep(0.0, 7.0, depth)); }
`;

const VERT_HEAD = /* glsl */`
${COMMON}
#ifdef OCEAN_PLANAR
uniform mat4 uReflMatrix; varying vec4 vORefl;
#endif
`;

const VERT_NORMAL = /* glsl */`
  vec2 gp = position.xz + uCam.xz;            // the grid rides with the camera; the waves stay put in the world
  float rr = length(position.xz);
  float oDepth = oceanDepth(gp);
  float oDamp = oceanDamp(oDepth);
  vec3 oDisp = vec3(0.0); vec3 objectNormal = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < ${NW}; i++) {
    vec4 a = uW[i]; vec4 b = uW2[i];
    float A = a.z * oDamp * (1.0 - smoothstep(b.w * 4.0, b.w * 10.0, rr)); // a wave fades where the grid is too coarse to carry it
    float th = a.w * dot(a.xy, gp) - b.y * uTime + b.z;
    float s = sin(th), c = cos(th);
    oDisp.xz += b.x * A * a.xy * c; oDisp.y += A * s;
    objectNormal.xz -= a.xy * a.w * A * c; objectNormal.y -= b.x * a.w * A * s;
  }
  vec3 oPos = vec3(gp.x + oDisp.x, uLevel + oDisp.y, gp.y + oDisp.z);
  vOGrid = vec3(gp.x, oDepth, gp.y); vOWorld = oPos; vOHeight = oDisp.y;
#ifdef OCEAN_PLANAR
  vORefl = uReflMatrix * vec4(oPos, 1.0);
#endif
`;

const FRAG_HEAD = /* glsl */`
${COMMON}
uniform sampler2D uDetail; uniform vec2 uWind; uniform float uFoam; uniform float uShore; uniform float uWaveH;
uniform vec3 uDeepColor; uniform vec3 uBottom; uniform float uClarity; uniform vec3 uSunDir; uniform vec3 uSunColor;
#ifdef OCEAN_PLANAR
uniform sampler2D uRefl; varying vec4 vORefl;
#endif
`;

const FRAG_COLOR = /* glsl */`
  vec2 gp = vOGrid.xz;
  float oDepth = oceanDepth(gp);
  float oDamp = oceanDamp(oDepth);
  float rr = length(gp - uCam.xz);
  vec3 oN = vec3(0.0, 1.0, 0.0); float jxx = 1.0, jzz = 1.0, jxz = 0.0;
  for (int i = 0; i < ${NW}; i++) {
    vec4 a = uW[i]; vec4 b = uW2[i];
    float A = a.z * oDamp * (1.0 - smoothstep(b.w * 14.0, b.w * 50.0, rr));
    float th = a.w * dot(a.xy, gp) - b.y * uTime + b.z;
    float s = sin(th), c = cos(th); float kA = a.w * A;
    oN.xz -= a.xy * kA * c; oN.y -= b.x * kA * s;
    float q = b.x * kA * s; jxx -= q * a.x * a.x; jzz -= q * a.y * a.y; jxz -= q * a.x * a.y;
  }
  float oJ = jxx * jzz - jxz * jxz;                 // < 1 where the surface bunches up: the crests
  // detail: two slope layers drifting with the wind, one big breakup layer (patches of rougher and calmer water)
  vec2 wd = uWind; vec2 wp = vec2(-wd.y, wd.x);
  vec4 d1 = texture2D(uDetail, gp / 11.0 + wd * uTime * 0.045);
  vec4 d2 = texture2D(uDetail, vec2(dot(gp, wp), dot(gp, wd)) / 3.7 - wd.yx * uTime * 0.07);
  vec4 d3 = texture2D(uDetail, gp / 97.0 - wd * uTime * 0.006);
  float gust = mix(0.55, 1.35, d3.b);
  vec2 slope = (d1.xy - 0.5) * 0.2 + (d2.xy - 0.5) * 0.12 + (d3.xy - 0.5) * 0.12;
  slope *= gust * mix(1.0, 0.25, smoothstep(30.0, 600.0, rr)) * mix(0.6, 1.0, oDamp);
  oN.xz *= mix(1.0, gust, smoothstep(60.0, 300.0, rr));
  vec3 oNw = normalize(vec3(oN.x + slope.x, oN.y, oN.z + slope.y));

  // foam: crests (where the waves bunch) and the shore (shallow water), broken up by noise
  vec4 fp = texture2D(uDetail, gp / 7.0 + wd * uTime * 0.03);
  vec4 fp2 = texture2D(uDetail, gp / 4.1 - wp * uTime * 0.02);
  float crest = clamp((0.86 - oJ) * 2.4, 0.0, 1.0) * uFoam * gust * (1.0 - smoothstep(200.0, 1400.0, rr) * 0.6);
  float oFoam = smoothstep(1.0 - crest, 1.18 - crest * 0.9, fp.b * 0.85 + d2.b * 0.3) * (0.4 + 0.6 * smoothstep(0.0, 0.7, fp2.a + d2.b * 0.5));  // soft patches, laced inside
  float sh = 1.0 - smoothstep(0.0, uShore, oDepth);
  float band = 0.5 + 0.5 * sin(oDepth / max(uShore, 0.01) * 7.0 - uTime * 1.4 + fp.b * 4.0);  // lines of foam rolling in
  float lace = fp2.a * 0.75 + fp.b * 0.55;                                                // foam is a web with holes, not a paint stroke
  float shoreFoam = smoothstep(0.75, 1.05, lace + smoothstep(0.5, 1.0, sh) * 0.75) * smoothstep(0.35, 0.7, sh)
                  + sh * smoothstep(0.5, 0.95, band) * smoothstep(0.45, 0.85, lace)
                  + (1.0 - smoothstep(0.0, uShore * 2.0, oDepth)) * fp2.a * 0.15;          // a thin scum further out
  oFoam = clamp(max(oFoam, shoreFoam), 0.0, 1.0);

  // body colour: sand seen through water that drinks red first, mixed with the deep scatter colour
  vec3 oV = normalize(cameraPosition - vOWorld);
  float ct = sqrt(1.0 - (1.0 - oV.y * oV.y) / 1.777);   // the ray bends down entering water (Snell): never flatter than 48 degrees
  float path = oDepth * (1.0 + 1.0 / ct) / uClarity;
  vec3 T = exp(-vec3(0.45, 0.075, 0.05) * path);
  float caus = texture2D(uDetail, gp / 13.0 + (d1.xy - 0.5) * 0.12 + wd * uTime * 0.006).a;  // caustics on the sand: a web wobbled by the surface
  caus = caus * caus * (1.0 - smoothstep(50.0, 260.0, rr)) * exp(-oDepth * 0.3);  // caustics blur out with depth
  vec3 oBody = uBottom * (1.0 + caus * 3.0 * smoothstep(0.0, 0.3, uSunDir.y)) * T + uDeepColor * (1.0 - T);
  diffuseColor.rgb = mix(oBody, vec3(0.92, 0.95, 0.97), oFoam);

  // light through the crests when looking toward the sun, a softer scatter on the wave sides
  float toSun = pow(clamp(dot(-oV, normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0, 1.0), 3.0) * smoothstep(-0.05, 0.15, uSunDir.y);
  float lift = clamp(vOHeight / max(uWaveH, 0.01) + 0.45, 0.0, 1.5);
  vec3 oSSS = mix(vec3(0.05, 0.55, 0.45), uBottom * vec3(0.3, 0.8, 0.7), 1.0 - smoothstep(0.0, 6.0, oDepth));
  oSSS *= uSunColor * (toSun * lift * 0.06 + lift * 0.008 * smoothstep(0.0, 0.3, uSunDir.y)) * (1.0 - oFoam);
`;

const FRAG_ROUGH = /* glsl */`
  roughnessFactor = mix(mix(0.035, 0.14, smoothstep(30.0, 1600.0, rr)), 0.75, oFoam);
`;

export function createOcean(opts = {}) {
  const o = {
    level: 0, size: 4000, waveHeight: 1.4, waveLength: 60, choppiness: 0.65, windDirection: 30, speed: 1, foam: 0.6, shoreFoam: 2.5,
    deepColor: '#042a45', bottomColor: '#d8c69a', clarity: 1, depth: 40, depthArea: { x: 0, z: 0, size: 512 }, depthResolution: 256,
    reflection: false, shadows: true, ...opts,
  };
  const { renderer, scene } = o;

  // the waves: wavelengths 0.72x apart, constant steepness, spread around the wind
  const wa = THREE.MathUtils.degToRad(o.windDirection);
  const waves = []; let sumL = 0;
  for (let i = 0; i < NW; i++) sumL += o.waveLength * Math.pow(0.72, i);
  const steep = (o.waveHeight / 1.4) / sumL;
  for (let i = 0; i < NW; i++) {
    const L = o.waveLength * Math.pow(0.72, i); const k = 2 * Math.PI / L; const A = steep * L; const a = wa + SPREAD[i];
    waves.push({ dx: Math.cos(a), dz: Math.sin(a), A, k, w: Math.sqrt(9.81 * k) * o.speed, Q: o.choppiness / (k * A * NW), ph: PHASE[i], L });
  }

  const U = {
    uW: { value: waves.map(w => new THREE.Vector4(w.dx, w.dz, w.A, w.k)) },
    uW2: { value: waves.map(w => new THREE.Vector4(w.Q, w.w, w.ph, w.L)) },
    uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uLevel: { value: o.level }, uDeep: { value: o.depth },
    uDepthTex: { value: null }, uDepthRect: { value: new THREE.Vector3() },
    uDetail: { value: createWaterDetailTexture() }, uWind: { value: new THREE.Vector2(Math.cos(wa), Math.sin(wa)) },
    uFoam: { value: o.foam }, uShore: { value: o.shoreFoam }, uWaveH: { value: o.waveHeight },
    uDeepColor: { value: new THREE.Color(o.deepColor) }, uBottom: { value: new THREE.Color(o.bottomColor) }, uClarity: { value: o.clarity },
    uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.3).normalize() }, uSunColor: { value: new THREE.Color(3, 3, 3) },
    uReflMatrix: { value: new THREE.Matrix4() }, uRefl: { value: null },
  };

  const material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, ior: 1.333, specularIntensity: 1 });
  material.defines = material.defines || {};
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <beginnormal_vertex>', VERT_NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = oPos;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(oNw, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += oSSS;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined(OCEAN_PLANAR) && defined(RE_IndirectSpecular)
  { vec4 rc = vORefl; rc.xy += oNw.xz * 0.09 * rc.w; vec4 pr = texture2DProj(uRefl, rc); radiance = mix(radiance, pr.rgb, pr.a); }
#endif`);
  };
  material.customProgramCacheKey = () => 'lens-ocean' + Object.keys(material.defines).join(',');

  const mesh = new THREE.Mesh(polarGrid(o.size), material);
  mesh.name = 'lens-ocean'; mesh.frustumCulled = false; mesh.receiveShadow = !!o.shadows; mesh.renderOrder = -10;
  if (scene) scene.add(mesh);

  // ---- depth: sampled once from the user's function into a small texture (the shader and the CPU read the same texels)
  let depthData = null; let depthRes = 0; const rect = U.uDepthRect.value;
  function setDepth(fn) {
    if (U.uDepthTex.value) { U.uDepthTex.value.dispose(); U.uDepthTex.value = null; }
    depthData = null; delete material.defines.OCEAN_DEPTH;
    if (fn) {
      const n = depthRes = o.depthResolution; const A = o.depthArea; const size = A.size ?? 512;
      rect.set((A.x ?? 0) - size / 2, (A.z ?? 0) - size / 2, 1 / size);
      depthData = new Uint8Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const d = fn(rect.x + (i + 0.5) / n * size, rect.y + (j + 0.5) / n * size);
        depthData[j * n + i] = Math.round(Math.sqrt(THREE.MathUtils.clamp(d / DEPTH_MAX, 0, 1)) * 255);
      }
      const t = new THREE.DataTexture(depthData, n, n, THREE.RedFormat, THREE.UnsignedByteType);
      t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
      U.uDepthTex.value = t; material.defines.OCEAN_DEPTH = '';
    }
    material.needsUpdate = true;
  }
  if (o.depthAt) setDepth(o.depthAt);
  else if (o.groundAt || o.heightAt) { const g = o.groundAt || o.heightAt; setDepth((x, z) => o.level - g(x, z)); } // heightAt: the name every other part uses

  function depthAt(x, z) {
    if (!depthData) return o.depth;
    const n = depthRes; const u = (x - rect.x) * rect.z, v = (z - rect.y) * rect.z;
    const cu = THREE.MathUtils.clamp(u, 0, 1) * n - 0.5, cv = THREE.MathUtils.clamp(v, 0, 1) * n - 0.5;
    const i0 = THREE.MathUtils.clamp(Math.floor(cu), 0, n - 1), j0 = THREE.MathUtils.clamp(Math.floor(cv), 0, n - 1);
    const i1 = Math.min(i0 + 1, n - 1), j1 = Math.min(j0 + 1, n - 1); const fx = THREE.MathUtils.clamp(cu - i0, 0, 1), fy = THREE.MathUtils.clamp(cv - j0, 0, 1);
    const e = ((depthData[j0 * n + i0] * (1 - fx) + depthData[j0 * n + i1] * fx) * (1 - fy) + (depthData[j1 * n + i0] * (1 - fx) + depthData[j1 * n + i1] * fx) * fy) / 255;
    const out = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) - 0.5;
    return THREE.MathUtils.lerp(e * e * DEPTH_MAX, o.depth, THREE.MathUtils.smoothstep(out, 0, 0.15));
  }

  // ---- the CPU twin of the vertex shader
  const disp = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 };
  function displace(px, pz, t) {
    const cam = U.uCam.value; const rr = Math.hypot(px - cam.x, pz - cam.z);
    const damp = THREE.MathUtils.lerp(0.12, 1, THREE.MathUtils.smoothstep(depthAt(px, pz), 0, 7));
    let x = 0, y = 0, z = 0, nx = 0, ny = 1, nz = 0;
    for (const w of waves) {
      const A = w.A * damp * (1 - THREE.MathUtils.smoothstep(rr, w.L * 4, w.L * 10));
      const th = w.k * (w.dx * px + w.dz * pz) - w.w * t + w.ph; const s = Math.sin(th), c = Math.cos(th);
      x += w.Q * A * w.dx * c; z += w.Q * A * w.dz * c; y += A * s;
      nx -= w.dx * w.k * A * c; nz -= w.dz * w.k * A * c; ny -= w.Q * w.k * A * s;
    }
    Object.assign(disp, { x, y, z, nx, ny, nz });
    return disp;
  }
  function solve(x, z, t) { // Gerstner moves points sideways: find the grid point that lands on (x, z)
    let px = x, pz = z;
    for (let i = 0; i < 4; i++) { displace(px, pz, t); px = x - disp.x; pz = z - disp.z; }
    return displace(px, pz, t);
  }

  // ---- optional planar mirror (three's Reflector used as an offscreen pass)
  let reflector = null;
  if (o.reflection && renderer) {
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    reflector = new Reflector(new THREE.PlaneGeometry(1, 1), { textureWidth: Math.max(256, s.x >> 1), textureHeight: Math.max(256, s.y >> 1), clipBias: 0.02 });
    reflector.rotation.x = -Math.PI / 2; reflector.position.y = o.level; reflector.updateMatrixWorld(true);
    reflector.userData.inv = reflector.matrixWorld.clone().invert();
    U.uRefl.value = reflector.getRenderTarget().texture;
    material.defines.OCEAN_PLANAR = ''; material.needsUpdate = true;
  }
  const clearC = new THREE.Color(); const tmpV = new THREE.Vector3();
  let sunLight = o.sky ? o.sky.sunLight : null;

  const api = {
    mesh, material, level: o.level, time: 0,
    /** Water surface height y at world (x, z) and time t (seconds, default: the ocean's clock). */
    heightAt(x, z, t = api.time) { return o.level + solve(x, z, t).y; },
    /** Unit surface normal at world (x, z) (into `out`, a Vector3, or a new one). */
    normalAt(x, z, t = api.time, out = new THREE.Vector3()) { const d = solve(x, z, t); return out.set(d.nx, d.ny, d.nz).normalize(); },
    depthAt, setDepth,
    /** Every frame: advance the waves, follow the camera, track the sun, render the mirror when `reflection` is on. */
    update(dt, camera) {
      api.time += dt; U.uTime.value = api.time;
      if (camera) U.uCam.value.set(camera.position.x, 0, camera.position.z);
      if (!sunLight && scene) scene.traverse((c) => { if (!sunLight && c.isDirectionalLight) sunLight = c; });
      if (o.sky) U.uSunDir.value.copy(o.sky.lightDirection || o.sky.sunDirection);   // the key light: the moon at night, so it lights and glitters the sea
      else if (sunLight) U.uSunDir.value.copy(tmpV.copy(sunLight.position).sub(sunLight.target.position).normalize());
      if (sunLight) U.uSunColor.value.copy(sunLight.color).multiplyScalar(sunLight.intensity);
      if (reflector && camera && scene) {
        const a = renderer.getClearAlpha(); renderer.getClearColor(clearC);
        renderer.setClearColor(0x000000, 0); mesh.visible = false;
        reflector.onBeforeRender(renderer, scene, camera);
        mesh.visible = true; renderer.setClearColor(clearC, a);
        U.uReflMatrix.value.copy(reflector.material.uniforms.textureMatrix.value).multiply(reflector.userData.inv);
      }
    },
    dispose() {
      if (scene) scene.remove(mesh);
      mesh.geometry.dispose(); material.dispose(); U.uDetail.value.dispose();
      if (U.uDepthTex.value) U.uDepthTex.value.dispose();
      if (reflector) reflector.dispose();
    },
  };
  return api;
}
