/**
 * lens-graphics/sky.js: a sky that lights the scene, day and night, for three.js r160 and later.
 *
 * One call gives a full sky dome (single-scattering atmosphere: blue zenith, warm horizon, a sun disc with its glow), a night of stars, a nebula band, a moon with
 * its phase and shooting stars, two drifting cloud layers, the key light (the sun by day, handing over to soft cool moonlight at night), a sky/ground fill light
 * with a cool night floor (a scene at 22h is dark but readable), the horizon colour for the fog, and an environment map of the same sky so PBR materials and water
 * reflect it. Time of day is one number (hours, 0 to 24); dusk and dawn blend smoothly.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   const sky = createSky({ renderer, scene, time: 9.5 });   // adds the dome and the lights to the scene, sets scene.environment and scene.fog
 *   // every frame:
 *   sky.update(dt, camera);                                  // drifts clouds, runs shooting stars, keeps the dome on the camera, builds the env map a slice at a time
 *   sky.setTime(22);                                         // night: moonlight + night floor; sky.time += dt * speed for a running clock
 *   sky.setMoonPhase(0.25);                                  // a half moon lights less
 *
 * Options (all optional): time (hours, 9.5), dayLength (seconds a full day takes when `autoTime` is on, 600), autoTime (false), clouds (0..1 cover, 0.45),
 * stars (true), nebula (true), shootingStars (true), moonPhase (0..1: 0 new, 0.5 full, 0.5), nightLight (how readable the night is: 1; 0 physically dark,
 * 2 a bright game night), fog (true: scene.fog = FogExp2 in the horizon's colour), fogDensity (0.00018), radius (4000),
 * shadows (true: the key light casts shadows; set shadowTarget to the object the camera follows so the shadow box moves with it), shadowSize (120),
 * csm (false, or { camera, cascades: 3, maxFar: 220, shadowMapSize: 2048 } to upgrade the sun to Cascaded Shadow Maps for crisp close + far shadows),
 * envMap (true: scene.environment from this sky, refreshed when the sun or the clouds move enough, one cube face a frame so it never stalls a frame).
 * Quality: registers the knob 'shadows' (map 2048 -> 512, reach 1 -> 0.5) with settings.js createQuality.
 * Returned: { dome, sunLight (the key light: sun or moon), hemiLight, sunDirection, moonDirection, lightDirection (where the key light comes from now: use it for
 *   speculars and glints), moonLight (0..1 how much the moon lights now), fogColor, time, setTime(h), setMoonPhase(p), setNightLight(v), setClouds(c),
 *   setEnvHDR(pmremTexture) (override scene.environment with a real HDRI while keeping dynamic sun/fog), setupMaterial(mat) (wire a material to CSM if enabled),
 *   update(dt, camera), isNight(), envScene (add a mesh to have it in the env map), refreshEnv(force | 'now'), dispose() }.
 */
import * as THREE from 'three';
import { registerKnob } from './settings.js';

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
uniform vec3 uSun;        // direction to the sun
uniform vec3 uMoon;       // direction to the moon
uniform float uTime;      // seconds, for the cloud drift and twinkle
uniform float uCloud;     // cover 0..1
uniform float uStars;     // 0/1
uniform float uNebula;    // 0/1
uniform float uMoonPhase; // 0 new, 0.5 full
uniform float uMoonLit;   // how much the moon lights the night (phase x height x nightLight), 0..1
uniform float uMoonSky;   // the moonlit sky's brightness (the day sky's scattering, scaled down)

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }

// single scattering along the view ray through a thin atmosphere (Rayleigh + Mie): azure zenith, smooth warm/alpine horizon without clipping white
const vec3 BR = vec3(5.5e-3, 13.0e-3, 31.8e-3);
const float BM = 14e-3;
vec3 atmosphere(vec3 d, vec3 s) {
  float mu = dot(d, s);
  float pr = 3.0 / (16.0 * 3.14159) * (1.0 + mu * mu);
  float g = 0.78; float pm = 3.0 / (8.0 * 3.14159) * ((1.0 - g*g) * (1.0 + mu*mu)) / ((2.0 + g*g) * pow(1.0 + g*g - 2.0*g*mu, 1.5));
  float up = max(d.y, 0.0) + 0.045;
  float odR = 7.4 / up; float odM = 1.05 / up;                 // optical depth of the view ray (smooth horizon roll-off)
  float sunUp = max(s.y, -0.1) + 0.14 + 0.48 * max(d.y, 0.0); // light seen higher up was scattered higher: zenith stays deep blue at sunset
  float sR = 7.4 / sunUp; float sM = 1.05 / sunUp;
  vec3 ext = exp(-(BR * sR + BM * sM) * 1.9);
  vec3 inR = BR * pr * odR; vec3 inM = vec3(BM) * pm * odM;
  vec3 col = (inR + inM) * ext * 19.5 * (1.0 - exp(-(BR * odR + BM * odM)));
  // subtle crisp sky lift near zenith by day so noon sky feels airy & photographic rather than navy
  float dayF = smoothstep(0.0, 0.45, s.y);
  col += vec3(0.03, 0.075, 0.145) * dayF * (0.25 + 0.75 * smoothstep(0.0, 0.75, max(d.y, 0.0)));
  col *= smoothstep(-0.32, -0.06, s.y);
  col += vec3(0.002, 0.003, 0.007) * (1.0 - smoothstep(-0.2, 0.15, s.y));
  return col;
}
float cloudDensity(vec2 uv, float cover, float t) {
  vec2 w = uv * 1.15 + vec2(t * 0.0035, t * 0.0018);
  float base = fbm(vec3(w, t * 0.008));
  float billow = fbm(vec3(uv * 2.6 - vec2(t * 0.0055, -t * 0.001), 3.7));
  float detail = noise(vec3(uv * 6.2 + vec2(t * 0.009, 0.0), 7.2));
  float raw = base * 0.68 + billow * 0.28 + detail * 0.08;
  float thr = 1.0 - cover * 0.85;
  return smoothstep(thr, thr + 0.34, raw);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 s = normalize(uSun);
  float day = smoothstep(-0.18, 0.08, s.y);
  vec3 col = atmosphere(vec3(d.x, max(d.y, -0.05), d.z), s);

  // the sun disc and its glow
  float mu = dot(d, s);
  col += vec3(1.0, 0.9, 0.75) * smoothstep(0.9996, 0.99985, mu) * 40.0 * day;
  col += vec3(1.0, 0.6, 0.3) * pow(max(mu, 0.0), 64.0) * 0.6 * day;

  // night: stars that twinkle, a nebula band, the moon
  float night = 1.0 - day;
  float dark = 1.0 - smoothstep(-0.24, -0.04, s.y); // stars come out once the sun is well down, not at sunset
  if (dark > 0.001 && d.y > -0.05) {
    vec3 sp = d * 380.0;
    float st = hash(floor(sp));
    float star = smoothstep(0.9975, 1.0, st) * (0.6 + 0.4 * sin(uTime * 3.0 + st * 80.0));
    float wash = 1.0 - 0.55 * uMoonLit;                                // a bright moon washes the faint sky out
    col += vec3(0.9, 0.95, 1.0) * star * 2.5 * dark * uStars * smoothstep(-0.05, 0.15, d.y) * (0.6 + 0.4 * wash);
    if (uNebula > 0.5) {
      vec3 axis = normalize(vec3(0.3, 0.8, 0.5));
      float band = exp(-pow(dot(d, axis) * 3.2, 2.0));
      float n = fbm(d * 3.5 + vec3(7.0)) * fbm(d * 7.0 - vec3(3.0));
      vec3 neb = mix(vec3(0.35, 0.12, 0.55), vec3(0.08, 0.35, 0.6), fbm(d * 2.0));
      float air = smoothstep(0.0, 0.35, d.y) * wash;                  // seen through more air near the horizon: the band fades out there
      col += neb * band * n * 1.4 * dark * air;
      col += vec3(0.7, 0.75, 0.9) * smoothstep(0.995, 1.0, hash(floor(d * 900.0))) * band * dark * air; // the band's crowd of faint stars
    }
    // the moon: a lit sphere (its phase is the sun's side), a mottled face, earthshine on the dark part, and a soft glow in the air around it
    vec3 m = normalize(uMoon);
    float mm = dot(d, m);
    if (mm > 0.999) {
      vec3 mx = normalize(cross(m, vec3(0.0, 1.0, 0.0001))); vec3 my = cross(mx, m);
      vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.024;
      float r2 = dot(q, q);
      if (r2 < 1.0) {
        vec3 n = vec3(q, sqrt(1.0 - r2));
        float th = 6.2831853 * uMoonPhase;
        float lit = smoothstep(-0.03, 0.06, dot(n, vec3(sin(th), 0.0, -cos(th))));
        float face = 0.7 + 0.3 * noise(vec3(q * 2.6, 3.1)) * (0.6 + 0.4 * noise(vec3(q * 7.0, 1.3)));
        col += vec3(0.92, 0.94, 1.0) * (lit * face + 0.02) * 3.0 * night * (1.0 - smoothstep(0.86, 1.0, r2));
      }
    }
    col += vec3(0.25, 0.3, 0.4) * (pow(max(mm, 0.0), 200.0) * 0.5 + pow(max(mm, 0.0), 12.0) * 0.04) * night * (0.2 + 0.8 * uMoonLit);
  }
  // the moonlit sky: the same scattering as the day, from the moon and very faint (blue, brightest low and toward the moon)
  if (uMoonSky > 0.0) col += atmosphere(vec3(d.x, max(d.y, -0.05), d.z), normalize(uMoon)) * uMoonSky;

  // volumetric-lit cumulus layer + high wispy cirrus: 3-tap sun-direction optical depth gives bright lit tops, cool sky-shadowed bases & silver linings
  if (uCloud > 0.0 && d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.11);
    float dens = cloudDensity(uv, uCloud, uTime);
    float edge = smoothstep(0.0, 0.22, d.y);
    if (dens > 0.002) {
      vec2 sunStep = s.xz / (max(s.y, 0.12) + 0.35);
      float occ = cloudDensity(uv + sunStep * 0.06, uCloud, uTime) * 0.55
                + cloudDensity(uv + sunStep * 0.15, uCloud, uTime) * 0.35
                + cloudDensity(uv + sunStep * 0.28, uCloud, uTime) * 0.25;
      float trans = exp(-occ * 2.1);                                           // Beer-Lambert self-shadowing
      float powder = 1.0 - exp(-dens * 3.8);                                   // bright fluffy edges
      float hg = 0.25 + 0.75 * pow(max(mu, 0.0), 6.0) + 1.1 * pow(max(mu, 0.0), 32.0);
      vec3 sunCol = mix(vec3(1.0, 0.56, 0.34), vec3(1.04, 1.01, 0.96), smoothstep(0.0, 0.35, s.y));
      vec3 ambCol = mix(vec3(0.32, 0.38, 0.52), vec3(0.46, 0.58, 0.74), smoothstep(0.0, 0.4, s.y));
      vec3 cDay = ambCol * (0.65 + 0.35 * (1.0 - dens * 0.45)) + sunCol * trans * (0.82 + 0.38 * powder) + sunCol * trans * hg * 0.35;
      vec3 cNight = vec3(0.12, 0.16, 0.24) * (0.25 + 0.75 * uMoonLit);
      vec3 cloudCol = mix(cNight, cDay, day);
      // aerial perspective: distant low-horizon clouds blend smoothly into atmospheric haze
      vec3 horiz = atmosphere(normalize(vec3(d.x, 0.04, d.z)), s);
      cloudCol = mix(horiz, cloudCol, smoothstep(0.02, 0.28, d.y));
      col = mix(col, cloudCol, dens * edge * 0.96);
    }
    // high-altitude wispy cirrus streaks
    vec2 cuv = d.xz / (d.y + 0.22) * 0.65 + vec2(uTime * 0.0018, -uTime * 0.0009);
    float cir = smoothstep(0.62, 0.86, fbm(vec3(cuv * vec2(1.0, 2.4), 11.3))) * uCloud * 0.32 * smoothstep(0.08, 0.45, d.y);
    vec3 cirCol = mix(vec3(0.18, 0.22, 0.32) * (0.3 + 0.7 * uMoonLit), mix(vec3(1.0, 0.72, 0.52), vec3(0.96, 0.98, 1.0), smoothstep(0.0, 0.3, s.y)), day);
    col = mix(col, cirCol, cir);
  }

  // below the horizon: the haze colour, so the dome never shows a seam under the sea
  vec3 haze = atmosphere(normalize(vec3(d.x, 0.02, d.z)), s);
  if (uMoonSky > 0.0) haze += atmosphere(normalize(vec3(d.x, 0.02, d.z)), normalize(uMoon)) * uMoonSky;
  col = mix(col, haze * 0.9, smoothstep(0.0, -0.08, d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// the same atmosphere on the CPU, for the light and fog colours (kept in step with the shader by hand: a few constants)
function atmosphereJS(dir, sun, out) {
  const BR = [5.8e-3, 13.5e-3, 33.1e-3]; const BM = 21e-3;
  const mu = dir.dot(sun);
  const pr = 3 / (16 * Math.PI) * (1 + mu * mu);
  const g = 0.76; const pm = 3 / (8 * Math.PI) * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * mu, 1.5));
  const up = Math.max(dir.y, 0) + 0.02; const odR = 8 / up; const odM = 1.2 / up;
  const sunUp = Math.max(sun.y, -0.1) + 0.12 + 0.45 * Math.max(dir.y, 0); const sR = 8 / sunUp; const sM = 1.2 / sunUp;
  const c = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const ext = Math.exp(-(BR[i] * sR + BM * sM) * 2.0);
    const inn = BR[i] * pr * odR + BM * pm * odM;
    c[i] = inn * ext * 22 * (1 - Math.exp(-(BR[i] * odR + BM * odM)));
  }
  const night = 1 - THREE.MathUtils.smoothstep(sun.y, -0.2, 0.15), dusk = THREE.MathUtils.smoothstep(sun.y, -0.32, -0.06);
  return out.setRGB(c[0] * dusk + 0.002 * night, c[1] * dusk + 0.003 * night, c[2] * dusk + 0.007 * night);
}

export function createSky(opts = {}) {
  const o = { time: 9.5, dayLength: 600, autoTime: false, clouds: 0.45, stars: true, nebula: true, shootingStars: true, fog: true, fogDensity: 0.00018, radius: 4000, shadows: true, shadowSize: 120, envMap: true,
    moonPhase: 0.5, nightLight: 1, ...opts };
  const { renderer, scene } = o;
  if (!renderer || !scene) throw new Error('createSky needs { renderer, scene }');

  const uniforms = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: new THREE.Vector3(0, -1, 0) }, uTime: { value: 0 }, uCloud: { value: o.clouds }, uStars: { value: o.stars ? 1 : 0 }, uNebula: { value: o.nebula ? 1 : 0 },
    uMoonPhase: { value: o.moonPhase }, uMoonLit: { value: 0 }, uMoonSky: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(o.radius, 48, 24), mat);
  // drawn after every opaque thing (it sits on the far plane, depth test on): the GPU skips the sky's shader wherever the ground, trees or walls cover it.
  // Drawn first, it was shaded on every pixel of the screen each frame (its clouds and night band are the costliest fragment shader in a scene)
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
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // what the quality manager (settings.js createQuality) may take: map size, then reach
    shadowKnob = registerKnob({ name: 'shadows', order: 30, levels: [[2048, 1], [2048, 0.75], [1024, 0.75], [1024, 0.55], [512, 0.5]], apply: (v) => setShadow(v[0], v[1]) });
  }
  // optional Cascaded Shadow Maps (csm: true or { camera, cascades: 3, maxFar: 220, shadowMapSize: 2048 })
  let csm = null, csmReady = false;
  const csmMats = [];
  const applyCsm = (mat) => {
    if (!csm || !mat || mat.userData?.__lensCsm) return;
    (mat.userData ||= {}).__lensCsm = true;
    const prev = mat.onBeforeCompile;
    csm.setupMaterial(mat);
    if (typeof prev === 'function' && mat.onBeforeCompile !== prev) {
      const csmCompile = mat.onBeforeCompile;
      mat.onBeforeCompile = function (shader, r) {
        prev.call(this, shader, r);
        csmCompile.call(this, shader, r);
      };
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
    renderer.xr.enabled = false; renderer.setRenderTarget(cubeRT, i); renderer.render(envScene, cubeCam.children[i]);
    renderer.xr.enabled = xr; renderer.setRenderTarget(prev, face, lvl);
  };
  let customEnv = null;
  const envBlur = () => { envTarget = pmrem.fromCubemap(cubeRT.texture, envTarget); if (!customEnv && scene.environment !== envTarget.texture) scene.environment = envTarget.texture; };
  /** Ask for a new environment map: when the sun or clouds moved enough, or always with force = true; it is built over the next 7 frames. 'now' builds it at once. */
  function refreshEnv(force) {
    if (!pmrem) return;
    if (force === 'now') { cubeCam.update(renderer, envScene); envBlur(); envStep = -1; envSunY = uniforms.uSun.value.y; envCloud = uniforms.uCloud.value; return; }
    if (!force && Math.abs(uniforms.uSun.value.y - envSunY) < 0.03 && Math.abs(uniforms.uCloud.value - envCloud) < 0.08) return;
    envSunY = uniforms.uSun.value.y; envCloud = uniforms.uCloud.value;
    if (envStep >= 0) envAgain = true; else envStep = 0;
  }
  function envTick() {
    if (envStep < 0) return;
    if (envStep < 6) { envFace(envStep++); return; }
    envBlur(); envStep = envAgain ? 0 : -1; envAgain = false;
  }

  const sunDirection = uniforms.uSun.value; const moonDirection = uniforms.uMoon.value; const lightDirection = new THREE.Vector3(0, 1, 0);
  const tmpC = new THREE.Color(); const up = new THREE.Vector3(0, 1, 0); const horizonDir = new THREE.Vector3(); const tmpV = new THREE.Vector3(); const tmpW = new THREE.Vector3();
  const MOONLIGHT = new THREE.Color(0.62, 0.72, 1.0), NIGHT_SKY = new THREE.Color(0.13, 0.17, 0.27), NIGHT_GROUND = new THREE.Color(0.05, 0.06, 0.075), NIGHT_FOG = new THREE.Color(0.012, 0.016, 0.03);
  const smooth = THREE.MathUtils.smoothstep;
  const api = {
    dome, sunLight, hemiLight, sunDirection, moonDirection, lightDirection, fogColor, time: o.time, moonLight: 0,
    /** Hours 0..24: the sun rises at 6, sets at 18 (an equinox day), the moon opposite. */
    setTime(h) {
      api.time = ((h % 24) + 24) % 24;
      const a = (api.time - 6) / 24 * Math.PI * 2;                  // 0 at sunrise, pi/2 at noon
      sunDirection.set(Math.cos(a), Math.sin(a), 0.35).normalize();
      moonDirection.copy(sunDirection).multiplyScalar(-1).add(tmpV.set(0, 0.15, 0.2)).normalize();
      const y = sunDirection.y;
      const day = smooth(y, -0.12, 0.1);
      // the moon: its light follows its phase and its height, and only counts once the sun's is gone (nightLight scales how readable the night is)
      const phase = uniforms.uMoonPhase.value, lit = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
      const moon = (0.08 + 0.92 * lit) * smooth(moonDirection.y, -0.03, 0.18) * (1 - day);
      const nl = o.nightLight;
      api.moonLight = moon; uniforms.uMoonLit.value = moon * Math.min(1, nl);
      uniforms.uMoonSky.value = 0.012 * moon * nl;
      // the key light: the sun (white-gold high, orange low), handing over to the moon's cool light; both are faint at the hand-over, so the turn is not seen
      const sunI = 3.2 * day, moonI = 0.5 * moon * nl;
      const warm = tmpC.setRGB(1, 0.55 + 0.45 * smooth(y, 0, 0.45), 0.3 + 0.7 * smooth(y, 0.02, 0.55));
      const w = sunI / (sunI + moonI + 1e-6);
      sunLight.color.copy(MOONLIGHT).lerp(warm, w);
      sunLight.intensity = sunI + moonI;
      tmpV.set(sunDirection.x, Math.max(sunDirection.y, 0.05), sunDirection.z).normalize();          // never lit from below the horizon
      tmpW.set(moonDirection.x, Math.max(moonDirection.y, 0.05), moonDirection.z).normalize();
      lightDirection.copy(tmpW).lerp(tmpV, w).normalize();
      // the sky's fill: the day sky's colour by day; at night a cool floor (moonlit sky and starlight) so a night scene stays dark but readable
      const night = 1 - day, floor = nl * (0.55 + 0.45 * moon);
      hemiLight.color.copy(atmosphereJS(up, sunDirection, tmpC)).multiplyScalar(8).lerp(NIGHT_SKY, night).multiplyScalar(day + night * floor);
      hemiLight.groundColor.setRGB(0.18, 0.2, 0.12).multiplyScalar(0.25 + 0.75 * day).lerp(NIGHT_GROUND, night * 0.8);
      hemiLight.intensity = 0.4 + 0.6 * day;
      horizonDir.set(sunDirection.x, 0.03, sunDirection.z).normalize().lerp(tmpV.set(-sunDirection.x, 0.03, -sunDirection.z), 0.5).normalize();
      atmosphereJS(horizonDir, sunDirection, fogColor).multiplyScalar(1.6);
      fogColor.lerp(tmpC.copy(NIGHT_FOG).multiplyScalar(0.7 + 0.8 * moon * nl), night);
      if (scene.fog) scene.fog.color.copy(fogColor);
      refreshEnv(false);
      return api;
    },
    /** Every frame: drift clouds, run shooting stars, follow the camera (the dome stays centred; the shadow box follows o.shadowTarget or the camera). */
    update(dt, camera) {
      uniforms.uTime.value += dt;
      if (o.autoTime) api.setTime(api.time + (24 * dt) / o.dayLength);
      if (camera) dome.position.copy(camera.position);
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
      envTick();
      if (meteors) meteors.update(dt, camera, api.isNight());
    },
    /** Optional CSM instance (when created with { csm: true, camera }). */
    csm: null,
    /** Wire a material to Cascaded Shadow Maps when CSM is enabled (safe no-op otherwise). */
    setupMaterial(mat) { if (!mat) return mat; if (csmReady && csm) applyCsm(mat); else csmMats.push(mat); return mat; },
    /** Use an external HDRI environment texture (e.g. from assets.js loadHDRI) for reflections & IBL; pass null to return to the procedural sky PMREM. */
    setEnvironment(tex) { customEnv = !!tex; if (tex) scene.environment = tex; else refreshEnv('now'); return api; },
    setEnvHDR(tex) { return api.setEnvironment(tex); },
    /** The scene the environment map is rendered from (the dome): add a mesh here (a weather deck) to have it lit and reflected; refreshEnv(true) renders it again now. */
    envScene,
    refreshEnv,
    isNight() { return sunDirection.y < -0.08; },
    setClouds(c) { uniforms.uCloud.value = THREE.MathUtils.clamp(c, 0, 1); },
    /** Moon phase 0..1 (0 new, 0.25 first quarter, 0.5 full): the disc's shape and how much it lights the night. */
    setMoonPhase(p) { uniforms.uMoonPhase.value = ((p % 1) + 1) % 1; return api.setTime(api.time); },
    /** How readable the night is: 1 default, 0 physically dark, 2 a bright game night. */
    setNightLight(v) { o.nightLight = Math.max(0, v); return api.setTime(api.time); },
    dispose() { if (scene.userData.lensSky === api) delete scene.userData.lensSky; if (csm) csm.dispose(); scene.remove(dome, sunLight, sunLight.target, hemiLight); dome.geometry.dispose(); mat.dispose(); if (envTarget) envTarget.dispose(); if (cubeRT) cubeRT.dispose(); if (pmrem) pmrem.dispose(); if (meteors) meteors.dispose(); if (shadowKnob) shadowKnob.off(); },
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
    return {
      update(dt, camera, night) {
        wait -= dt;
        if (night && wait <= 0 && live.length < N) {
          wait = 1.5 + Math.random() * 6;
          const dir = new THREE.Vector3().randomDirection(); dir.y = 0.35 + Math.random() * 0.5; dir.normalize();
          const vel = new THREE.Vector3().randomDirection(); vel.y = -Math.abs(vel.y) * 0.4; vel.normalize();
          live.push({ dir, vel, t: 0, life: 0.6 + Math.random() * 0.7 });
        }
        const R = o.radius * 0.9; const c = camera ? camera.position : new THREE.Vector3();
        for (let i = 0; i < N; i++) {
          const s = live[i];
          if (!s) { alpha[i * 2] = alpha[i * 2 + 1] = 0; continue; }
          s.t += dt;
          const head = s.dir.clone().addScaledVector(s.vel, s.t * 0.35).normalize().multiplyScalar(R).add(c);
          const tail = s.dir.clone().addScaledVector(s.vel, Math.max(0, s.t * 0.35 - 0.06)).normalize().multiplyScalar(R).add(c);
          pos.set([head.x, head.y, head.z, tail.x, tail.y, tail.z], i * 6);
          const k = Math.sin(Math.PI * Math.min(1, s.t / s.life));
          alpha[i * 2] = k; alpha[i * 2 + 1] = 0;
        }
        for (let i = live.length - 1; i >= 0; i--) if (live[i].t > live[i].life) live.splice(i, 1);
        geo.attributes.position.needsUpdate = true; geo.attributes.alpha.needsUpdate = true;
      },
      dispose() { scene.remove(lines); geo.dispose(); m.dispose(); },
    };
  })() : null;

  scene.userData.lensSky = api;
  api.setTime(o.time);
  refreshEnv('now');
  return api;
}
