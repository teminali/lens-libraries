/**
 * lens-graphics/weather.js: rain, snow, storms and the rainbow after, for three.js r160 and later.
 *
 * Rain is thousands of instanced streaks that fall on the GPU in a box that follows the camera (no edge ever shows), slanted by the wind, with ripples and splashes
 * where drops hit the ground. Snow is the same with drifting flakes. Rain darkens the sun and sky light, rolls a dark overcast over the sky, and thickens the fog
 * (through the createSky object when given). Storms throw lightning: a bolt, a flash that lights the scene, and a callback for the thunder. When the rain passes and
 * the sun is low enough, a rainbow (and its faint secondary) stands opposite the sun. Intensity is one number from 0 to 1 that can glide over time.
 *
 *   import { createWeather } from 'lens-graphics/weather.js';
 *   const weather = createWeather({ scene, camera, sky, intensity: 0.7, heightAt: (x, z) => terrain.heightAt(x, z) });
 *   // every frame, AFTER sky.update:
 *   sky.update(dt, camera);
 *   weather.update(dt, camera);
 *   weather.setIntensity(0, 20);     // the rain eases off over 20 s; a rainbow follows if the sun is low
 *   weather.setType('snow');
 *
 * Options (all optional except scene and camera): sky (a createSky object: light, clouds and fog follow the weather), type ('rain' | 'snow', 'rain'),
 * intensity (0..1, 0.6), heightAt (fn(x, z) -> ground height for splashes, () => 0), wind ([x, y, z] m/s, [2, 0, 0.8]), radius (half-size of the rain box around the
 * camera, 28), splashes (true), darken (true: dims light, adds overcast and fog), storm ('auto': lightning above intensity 0.75; true | false),
 * rainbow ('auto': after rain when the sun is low; true: always when the sun allows; false), onLightning (fn(distance in metres): play thunder distance / 343 s later),
 * audio (a lens audio.js createAudio: its rain bed follows the rain (audio.set('rain', intensity), 0 in snow) and each strike rolls audio.thunder(distance 0..1)
 * when its sound arrives, distance / 343 s after the flash).
 * Cost: drops are thinned with distance (far ones are faint single-pixel lines) and unseen ones are never rasterised; shaders compile on the first frame, not when
 * the rain starts. Quality: registers the knob 'rain' (drop count 1 -> 0.3, splashes off at the last step) with settings.js createQuality.
 * Returned: { intensity, update(dt, camera), setIntensity(v, seconds = 0), setType(t), setWind(v), flash(), showRainbow(strength 0..1 | false), dispose() }.
 *
 * API: createWeather({ scene, camera (required), sky, type: 'rain' | 'snow', intensity: 0..1, heightAt, wind: [x, y, z], radius, storm: 'auto' | true | false,
 *   rainbow: 'auto', onLightning: (distanceM) => thunder distance / 343 s later, audio }) ->
 *   { intensity, update(dt, camera) (every frame), setIntensity(v, seconds), setType(t), setWind(v), flash(), showRainbow(strength | false), dispose() }
 */
import * as THREE from 'three';
import { registerKnob } from './settings.js';

const DROPS = /* glsl */`
attribute vec4 aSeed;
uniform vec3 uCam, uBox, uFall; uniform float uTime, uLen, uWidth, uPix, uGround, uNear;
varying float vA; varying vec2 vQ;
void main() {
  vec3 p = aSeed.xyz * uBox + uFall * uTime * (0.85 + 0.3 * aSeed.w);
  #ifdef SNOW
  p.x += sin(uTime * 0.9 + aSeed.w * 40.0) * 0.6; p.z += cos(uTime * 0.7 + aSeed.y * 40.0) * 0.6;
  #endif
  p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;     // a box that wraps around the camera: drops never run out
  vec3 toCam = uCam - p; float dist = length(toCam);
  float w = max(uWidth, dist * uPix * 1.2);                       // never thinner than a pixel: thin far drops shimmer instead of aliasing
  vA = uWidth / w;
  vA *= smoothstep(0.4, 1.5, dist) * (1.0 - smoothstep(0.75, 1.0, length((p - uCam).xz) / (uBox.x * 0.5))) * step(uGround, p.y);
  // far away a drop is a faint pixel-wide line, and most of the fill cost: keep a share that falls with distance (uNear / dist), each kept one a little brighter,
  // so the rain reads as dense as before for a fraction of the pixels; a drop fades in and out of the kept share instead of popping
  float keep = clamp(uNear / dist, 0.25, 1.0), pick = fract(aSeed.w * 7.13 + aSeed.x * 3.71);
  vA *= clamp((keep - pick) / (0.15 * keep), 0.0, 1.0) * inversesqrt(keep);
  vQ = position.xy;
  #ifdef SNOW
  vec3 right = normalize(cross(toCam, vec3(0.0, 1.0, 0.0))); vec3 up = normalize(cross(right, toCam));
  vec3 pos = p + (right * position.x + up * (position.y - 0.5)) * w * 2.0;
  #else
  vec3 dir = normalize(uFall);
  vec3 side = normalize(cross(dir, toCam));
  vec3 pos = p - dir * position.y * uLen + side * position.x * w;
  #endif
  gl_Position = vA < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(pos, 1.0);   // an unseen drop is not rasterised at all
}`;
const DROPS_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uAlpha;
varying float vA; varying vec2 vQ;
void main() {
  #ifdef SNOW
  float a = (1.0 - smoothstep(0.15, 0.5, length(vQ - vec2(0.0, 0.5))));
  #else
  float a = (1.0 - abs(vQ.x) * 2.0) * smoothstep(0.0, 0.3, vQ.y) * (1.0 - smoothstep(0.6, 1.0, vQ.y));
  #endif
  a *= vA * uAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ripples (flat rings on the ground) and splashes (a tiny burst standing up) share one set of impact points
const RIPPLE = /* glsl */`
attribute vec4 aHit;   // x, y, z, birth
uniform float uTime, uLife; varying vec2 vQ; varying float vAge;
void main() {
  vAge = (uTime - aHit.w) / uLife;
  vQ = position.xy * 2.0;
  vec3 p = aHit.xyz + vec3(position.x, 0.0, position.y) * 0.4;
  gl_Position = vAge < 0.0 || vAge > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RIPPLE_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uAlpha; varying vec2 vQ; varying float vAge;
void main() {
  float r = length(vQ), R = 0.15 + 0.85 * sqrt(vAge);
  float ring = (1.0 - smoothstep(0.0, 0.05, abs(r - R))) + 0.4 * (1.0 - smoothstep(0.0, 0.04, abs(r - R * 0.55)));
  float a = ring * (1.0 - vAge) * uAlpha * step(r, 1.0);
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SPLASH = /* glsl */`
attribute vec4 aHit;
uniform float uTime; varying vec2 vQ; varying float vAge;
void main() {
  vAge = (uTime - aHit.w) / 0.16;
  vQ = position.xy;
  vec4 mv = viewMatrix * vec4(aHit.xyz + vec3(0.0, 0.06, 0.0), 1.0);
  mv.xy += position.xy * vec2(0.16, 0.12) * (0.5 + vAge);
  gl_Position = vAge < 0.0 || vAge > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
}`;
const SPLASH_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uAlpha; varying vec2 vQ; varying float vAge;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 q = vQ * 2.0; q.y += 0.6;                                   // a crown: droplets thrown up and out
  float a = 0.0;
  for (int i = 0; i < 6; i++) { float ang = 0.5 + float(i) * 0.42; vec2 c = vec2(cos(ang), sin(ang)) * (0.3 + 0.7 * vAge); a += (1.0 - smoothstep(0.0, 0.16, length(q - c))); }
  a *= (1.0 - vAge) * uAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// overcast: a dark rolling cloud deck inside the sky dome; it lights up with the lightning
const DECK_VERT = 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); p.z = p.w * 0.99999; gl_Position = p; }';
const DECK_FRAG = /* glsl */`
uniform float uAmount, uTime, uFlash; uniform vec3 uColor, uFlashDir;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.07; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  vec2 uv = d.xz / (max(d.y, 0.0) + 0.12);
  float n = fbm(vec3(uv * 1.6 + vec2(uTime * 0.012, uTime * 0.006), uTime * 0.02));
  float n2 = fbm(vec3(uv * 4.0 - vec2(uTime * 0.02, 0.0), 3.0));
  float shade = 0.55 + 0.6 * n * n2 * 1.6;
  float a = uAmount * mix(0.82, 1.0, smoothstep(0.2, 0.7, n)) * smoothstep(-0.12, 0.08, d.y);
  a *= mix(0.75, 1.0, smoothstep(0.0, 0.25, d.y));                   // the far edge of the storm lets a little light through
  vec3 col = uColor * shade + vec3(0.75, 0.8, 1.0) * uFlash * (0.35 + 1.6 * pow(max(dot(d, uFlashDir), 0.0), 6.0)) * (0.6 + n2);
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// the rainbow: 42 degrees around the point opposite the sun, red outside, violet in; the secondary at 51 degrees with the colours reversed
const BOW_FRAG = /* glsl */`
uniform vec3 uAnti; uniform float uAmount; uniform vec3 uSunColor;
varying vec3 vDir;
float bump(float x, float c, float w) { float t = (x - c) / w; return max(0.0, 1.0 - t * t); }
vec3 spectrum(float x) { vec3 c = vec3(bump(x, 0.82, 0.28) + 0.3 * bump(x, 0.02, 0.12), bump(x, 0.52, 0.26), bump(x, 0.2, 0.24)); return mix(c, vec3(dot(c, vec3(0.33))), 0.2); }
void main() {
  vec3 d = normalize(vDir);
  float th = degrees(acos(clamp(dot(d, uAnti), -1.0, 1.0)));
  vec3 c = spectrum(clamp((th - 40.4) / 2.2, 0.0, 1.0)) * smoothstep(40.0, 40.6, th) * (1.0 - smoothstep(42.3, 42.9, th));
  c += 0.22 * spectrum(clamp((53.6 - th) / 3.2, 0.0, 1.0)) * smoothstep(50.0, 50.6, th) * (1.0 - smoothstep(53.4, 54.0, th));
  c += vec3(0.05) * (1.0 - smoothstep(30.0, 40.5, th)) * smoothstep(0.0, 25.0, th);    // the sky inside the bow is brighter
  float a = uAmount * smoothstep(-0.01, 0.06, d.y);
  gl_FragColor = vec4(c * uSunColor * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const v3 = (v, d) => (v === undefined ? new THREE.Vector3(...d) : v.isVector3 ? v.clone() : new THREE.Vector3(...v));

export function createWeather(opts = {}) {
  const o = { type: 'rain', intensity: 0.6, heightAt: () => 0, radius: 28, splashes: true, darken: true, storm: 'auto', rainbow: 'auto', ...opts };
  const { scene, sky } = o;
  if (!scene || !o.camera) throw new Error('createWeather needs { scene, camera }');
  const wind = v3(o.wind, [2, 0, 0.8]);
  const group = new THREE.Group(); group.name = 'lens-weather'; scene.add(group);
  const disposables = [];
  const keep = (x) => (disposables.push(x), x);

  // ---- falling drops / flakes ----
  const N = 24000;
  const seeds = new Float32Array(N * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  const strip = keep(new THREE.PlaneGeometry(1, 1)); strip.translate(0, 0.5, 0);
  const dropGeo = keep(new THREE.InstancedBufferGeometry());
  dropGeo.index = strip.index; dropGeo.setAttribute('position', strip.getAttribute('position')); dropGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  const fall = new THREE.Vector3();
  const dropU = { uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3() }, uFall: { value: fall }, uTime: { value: 0 }, uLen: { value: 0.5 }, uWidth: { value: 0.01 },
    uPix: { value: 0.002 }, uGround: { value: 0 }, uNear: { value: 5 }, uColor: { value: new THREE.Color(0.6, 0.65, 0.7) }, uAlpha: { value: 0.4 } };
  const dropMat = keep(new THREE.ShaderMaterial({ vertexShader: DROPS, fragmentShader: DROPS_FRAG, uniforms: dropU, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  const drops = new THREE.Mesh(dropGeo, dropMat); drops.frustumCulled = false; drops.renderOrder = 20; group.add(drops);

  // ---- ripples + splashes ----
  const M = 260;
  const hits = new Float32Array(M * 4); for (let i = 0; i < M; i++) hits[i * 4 + 3] = -99;
  const hitAttr = new THREE.InstancedBufferAttribute(hits, 4); hitAttr.setUsage(THREE.DynamicDrawUsage);
  const quad = keep(new THREE.PlaneGeometry(1, 1));
  const mkHits = (vs, fs, u) => {
    const g = keep(new THREE.InstancedBufferGeometry()); g.index = quad.index; g.setAttribute('position', quad.getAttribute('position')); g.setAttribute('aHit', hitAttr); g.instanceCount = M;
    const m = keep(new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 19; group.add(mesh); return mesh;
  };
  const hitU = { uTime: { value: 0 }, uLife: { value: 0.55 }, uColor: { value: new THREE.Color(0.8, 0.85, 0.9) }, uAlpha: { value: 0.5 } };
  const ripples = mkHits(RIPPLE, RIPPLE_FRAG, hitU);
  const splashes = mkHits(SPLASH, SPLASH_FRAG, hitU);

  // ---- overcast deck + rainbow (domes just inside the sky's) ----
  const R = sky && sky.dome ? sky.dome.geometry.parameters.radius * 0.97 : 3800;
  const domeGeo = keep(new THREE.SphereGeometry(R, 48, 24));
  const deckU = { uAmount: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uColor: { value: new THREE.Color(0.1, 0.11, 0.12) }, uFlashDir: { value: new THREE.Vector3(0, 1, 0) } };
  const deck = new THREE.Mesh(domeGeo, keep(new THREE.ShaderMaterial({ vertexShader: DECK_VERT, fragmentShader: DECK_FRAG, uniforms: deckU, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false })));
  // the same deck in the sky's environment scene, so image lighting and reflections turn grey under the overcast (the clear dome kept walls bright in a storm)
  const envDeck = sky && sky.envScene ? new THREE.Mesh(domeGeo, deck.material) : null;
  if (envDeck) sky.envScene.add(envDeck);
  let envWet = 0;
  deck.frustumCulled = false; deck.renderOrder = -998; group.add(deck);
  const bowU = { uAnti: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uSunColor: { value: new THREE.Color(1, 1, 1) } };
  const bow = new THREE.Mesh(domeGeo, keep(new THREE.ShaderMaterial({ vertexShader: DECK_VERT, fragmentShader: BOW_FRAG, uniforms: bowU, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
  bow.frustumCulled = false; bow.renderOrder = -997; group.add(bow);

  // ---- lightning: a bolt ribbon and a flash light ----
  const flashLight = new THREE.DirectionalLight(0xc8d4ff, 0); group.add(flashLight, flashLight.target);
  const boltMat = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 7.5, 10), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const bolt = new THREE.Mesh(new THREE.BufferGeometry(), boltMat); bolt.frustumCulled = false; bolt.visible = false; bolt.renderOrder = -996; group.add(bolt);

  // the quality manager's knob: how many drops fall (and, at the cheapest step, no splashes)
  let dropScale = 1, splashOn = true;
  const knob = registerKnob({ name: 'rain', order: 10, levels: [1, 0.75, 0.55, 0.4, 0.3], apply: (v, i) => { dropScale = v; splashOn = i < 4; } });
  // the first frame draws every weather mesh with nothing in it, so their shaders compile at load and not on the frame the rain starts (a 140 ms stall)
  let warm = true;
  const warmMeshes = [drops, ripples, splashes, deck, bow];

  let type = o.type, intensity = THREE.MathUtils.clamp(o.intensity, 0, 1), target = intensity, rateK = 0, time = 0;
  let flash = 0, flashSeq = [], nextStrike = 3 + Math.random() * 6, lastRain = intensity > 0.4 ? 1e9 : -1e9, bowForce = null, bowAmount = 0, hitHead = 0, hitCarry = 0;
  const applied = {}; const base = {};
  const tmpC = new THREE.Color(), tmpV = new THREE.Vector3(), grey = new THREE.Color();

  function setType(t) {
    type = t;
    dropMat.defines = t === 'snow' ? { SNOW: '' } : {}; dropMat.needsUpdate = true;
    const r = o.radius;
    if (t === 'snow') { dropU.uBox.value.set(r * 1.1, r * 0.7, r * 1.1); dropU.uWidth.value = 0.035; dropU.uAlpha.value = 0.9; }
    else { dropU.uBox.value.set(r * 2, r * 1.1, r * 2); dropU.uWidth.value = 0.012; dropU.uLen.value = 0.75; dropU.uAlpha.value = 0.38; }
    return api;
  }
  // keep a light/fog value the weather changes: the sky may reset it (setTime), so remember what we wrote and treat anything else as the new base
  function track(key, current) { if (applied[key] === undefined || current !== applied[key]) base[key] = current; return base[key]; }
  function trackColor(key, color) { if (!applied[key] || !color.equals(applied[key])) base[key] = (base[key] || new THREE.Color()).copy(color); return base[key]; }

  // sound: the rain bed follows the rain; thunder arrives distance / 343 s after its flash
  const au = o.audio || null, rolls = []; let bed = -1;
  function sound(dt) {
    const want = type === 'rain' ? Math.round(intensity * 50) / 50 : 0;
    if (au.set && want !== bed) { bed = want; au.set('rain', want); }
    for (let i = rolls.length - 1; i >= 0; i--) if ((rolls[i].t -= dt) <= 0) { if (au.thunder) au.thunder(rolls[i].d); rolls.splice(i, 1); }
  }
  function strike(camera) {
    // a jagged bolt with a branch, 500-1500 m out, in a ribbon facing the camera (allocates: it happens every few seconds at most)
    camera.getWorldDirection(tmpV);
    const ang = Math.atan2(tmpV.z, tmpV.x) + (Math.random() - 0.5) * 1.1, dist = 500 + Math.random() * 1000;   // mostly where the player looks
    const top = tmpV.set(Math.cos(ang) * dist, 380 + Math.random() * 200, Math.sin(ang) * dist).add(camera.position).clone();
    const ground = o.heightAt(top.x, top.z);
    const pts = []; let p = top.clone();
    const segs = 22; const step = (top.y - ground) / segs;
    for (let i = 0; i <= segs; i++) { pts.push(p.clone()); p.add(new THREE.Vector3((Math.random() - 0.5) * step * 1.1, -step, (Math.random() - 0.5) * step * 1.1)); }
    const branch = []; p = pts[7].clone();
    for (let i = 0; i < 9; i++) { branch.push(p.clone()); p.add(new THREE.Vector3((Math.random() - 0.3) * step * 1.4, -step * 0.8, (Math.random() - 0.5) * step)); }
    const verts = [];
    const ribbon = (line, w) => { for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1]; const side = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(camera.position, a)).normalize().multiplyScalar(w * (1 - i / line.length * 0.5));
      verts.push(a.x - side.x, a.y - side.y, a.z - side.z, a.x + side.x, a.y + side.y, a.z + side.z, b.x + side.x, b.y + side.y, b.z + side.z,
                 a.x - side.x, a.y - side.y, a.z - side.z, b.x + side.x, b.y + side.y, b.z + side.z, b.x - side.x, b.y - side.y, b.z - side.z); } };
    ribbon(pts, dist * 0.0022); ribbon(branch, dist * 0.0012);
    bolt.geometry.dispose(); bolt.geometry = new THREE.BufferGeometry(); bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    deckU.uFlashDir.value.copy(top).sub(camera.position).normalize();
    flashLight.position.copy(top); flashLight.target.position.copy(camera.position);
    flashSeq = [0, 0.07, 0.16, 0.32].map((t, i) => ({ t: time + t, k: [1, 0.35, 0.8, 0.5][i] }));
    if (o.onLightning) o.onLightning(dist);
    if (au) rolls.push({ t: dist / 343, d: Math.min(1, Math.max(0, (dist - 300) / 1400)) });
  }

  const api = {
    get intensity() { return intensity; },
    /** Glide to a new intensity (0..1) over `seconds`. */
    setIntensity(v, seconds = 0) { target = THREE.MathUtils.clamp(v, 0, 1); rateK = seconds > 0 ? Math.abs(target - intensity) / seconds : 0; if (!rateK) intensity = target; return api; },
    setType,
    setWind(v) { if (Array.isArray(v)) wind.set(...v); else wind.copy(v); return api; },
    /** Strike lightning now. */
    flash() { strike(o.camera); return api; },
    /** Force the rainbow on (strength 0..1) or false to hand it back to 'auto'. */
    showRainbow(s = 1) { bowForce = s === false ? null : s; return api; },
    /** Every frame, after sky.update. */
    update(dt, camera = o.camera) {
      time += dt;
      if (rateK) { const d = target - intensity; intensity += Math.sign(d) * Math.min(Math.abs(d), rateK * dt); if (intensity === target) rateK = 0; }
      if (au) sound(dt);
      const I = intensity, snow = type === 'snow';
      const sunDir = sky ? sky.sunDirection : tmpV.set(0.4, 0.6, 0.3).normalize();
      const day = THREE.MathUtils.smoothstep(sunDir.y, -0.15, 0.15);

      // drops
      drops.visible = I > 0.001;
      dropGeo.instanceCount = Math.floor(N * (snow ? 0.8 : 1) * I * dropScale);
      const speed = snow ? 1.1 : 9.5;
      fall.set(wind.x * (snow ? 0.7 : 1), -speed, wind.z * (snow ? 0.7 : 1));
      dropU.uTime.value = time; dropU.uCam.value.copy(camera.position);
      dropU.uLen.value = snow ? 1 : Math.min(1.2, fall.length() * 0.075);
      dropU.uGround.value = o.heightAt(camera.position.x, camera.position.z) - 0.2;
      if (camera.isPerspectiveCamera) dropU.uPix.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(1, window.innerHeight);
      // drop colour: the sky's light seen through water (the fog colour is the sky's horizon), brighter in snow
      const fogC = scene.fog ? scene.fog.color : tmpC.setRGB(0.5, 0.55, 0.6);
      dropU.uColor.value.copy(fogC).multiplyScalar(snow ? 2.2 : 1.6).addScalar(snow ? 0.15 * day + 0.03 : 0.05 * day + 0.02).lerp(tmpC.setRGB(1, 1, 1), flash * 0.6);

      // ripples + splashes: impacts near the camera, more where it is closer
      const showHits = o.splashes && splashOn && !snow && I > 0.02;
      ripples.visible = splashes.visible = showHits;
      if (showHits) {
        hitCarry += M / 0.55 * I * dt;
        let n = Math.min(M, Math.floor(hitCarry)); hitCarry -= n;
        if (n > 0) {
          while (n-- > 0) {
            const k = hitHead; hitHead = (hitHead + 1) % M;
            const a = Math.random() * Math.PI * 2, r = 0.8 + Math.pow(Math.random(), 1.6) * 16;
            const x = camera.position.x + Math.cos(a) * r, z = camera.position.z + Math.sin(a) * r;
            hits[k * 4] = x; hits[k * 4 + 1] = o.heightAt(x, z) + 0.015; hits[k * 4 + 2] = z; hits[k * 4 + 3] = time - Math.random() * dt;
          }
          hitAttr.needsUpdate = true;
        }
        hitU.uTime.value = time; hitU.uAlpha.value = 0.15 + 0.2 * I;
        hitU.uColor.value.copy(fogC).multiplyScalar(1.4).addScalar(0.03);
      }

      // storms: lightning at random moments
      const stormy = o.storm === true || (o.storm === 'auto' && I > 0.75 && !snow);
      if (stormy) { nextStrike -= dt; if (nextStrike <= 0) { strike(camera); nextStrike = 4 + Math.random() * 10; } }
      flash = 0;
      for (const f of flashSeq) { const t = time - f.t; if (t >= 0 && t < 0.25) flash = Math.max(flash, f.k * Math.exp(-t * 18)); }
      if (flashSeq.length && time - flashSeq[flashSeq.length - 1].t > 0.3) flashSeq = [];
      bolt.visible = flash > 0.05; boltMat.opacity = Math.min(1, flash * 1.5);
      flashLight.intensity = flash * 3;
      deckU.uFlash.value = flash;

      // the sky: overcast, darker light, thicker fog (written against what the sky last set)
      const wet = o.darken ? Math.min(1, I * (snow ? 0.8 : 1.15)) : 0;
      deckU.uAmount.value = Math.min(0.96, wet * 1.05); deckU.uTime.value = time;
      deck.visible = deckU.uAmount.value > 0.002 || flash > 0.01;                // no rain: the deck costs nothing (it was a full-sky shader drawn at zero opacity)
      if (envDeck) envDeck.visible = deck.visible;
      grey.setRGB(0.42, 0.45, 0.5).multiplyScalar((snow ? 0.75 : 0.42) * (0.04 + 0.96 * day));
      deckU.uColor.value.copy(grey);
      deck.position.copy(camera.position); bow.position.copy(camera.position);
      if (sky && o.darken) {
        const sl = sky.sunLight, hl = sky.hemiLight;
        sl.intensity = applied.sun = track('sun', sl.intensity) * (1 - 0.85 * wet);
        hl.intensity = applied.hemi = track('hemi', hl.intensity) * (1 - 0.6 * wet) + flash * 3; // a storm sky lights the ground at about a quarter of a clear one
        const hb = trackColor('hemiC', hl.color);
        hl.color.copy(hb).lerp(tmpC.setRGB(1, 1, 1).multiplyScalar(hb.r * 0.3 + hb.g * 0.59 + hb.b * 0.11), wet * 0.7);
        applied.hemiC = (applied.hemiC || new THREE.Color()).copy(hl.color);
        const u = sky.dome.material.uniforms.uCloud;
        u.value = applied.cloud = Math.max(track('cloud', u.value), Math.min(1, 0.3 + wet));
        if (envDeck && Math.abs(wet - envWet) > 0.08 && sky.refreshEnv) { envWet = wet; sky.refreshEnv(true); }
        if (scene.environmentIntensity !== undefined) scene.environmentIntensity = applied.env = track('env', scene.environmentIntensity) * (1 - 0.75 * wet); // the environment map is the clear dome: under the overcast it must count for little
      }
      if (scene.fog && o.darken) {
        if (scene.fog.isFogExp2) scene.fog.density = applied.fogD = track('fogD', scene.fog.density) + (snow ? 0.0075 : 0.0055) * wet;
        else scene.fog.far = applied.fogD = track('fogD', scene.fog.far) * (1 - 0.7 * wet);
        const fb = trackColor('fogC', scene.fog.color);
        const l = fb.r * 0.3 + fb.g * 0.59 + fb.b * 0.11;
        scene.fog.color.copy(fb).lerp(tmpC.setRGB(l * 0.9, l * 0.95, l * 1.05).multiplyScalar(snow ? 1.1 : 0.6), wet);
        applied.fogC = (applied.fogC || new THREE.Color()).copy(scene.fog.color);
      }

      // the rainbow: after real rain, while the sun is up but under 42 degrees, for about a minute
      if (!snow && I > 0.35) lastRain = time;
      const since = time - lastRain;
      const sunOk = THREE.MathUtils.smoothstep(sunDir.y, 0.02, 0.1) * (1 - THREE.MathUtils.smoothstep(sunDir.y, 0.52, 0.66));
      let want = o.rainbow === false ? 0 : o.rainbow === true ? 1 : (since > 0 && since < 75 && I < 0.3 ? Math.min(1, since / 6) * (1 - THREE.MathUtils.smoothstep(since, 50, 75)) : 0);
      if (bowForce !== null) want = bowForce;
      bowAmount += (want * sunOk * (1 - wet * 0.6) - bowAmount) * Math.min(1, dt * 0.8);
      bow.visible = bowAmount > 0.003;
      bowU.uAmount.value = bowAmount * 0.32;
      bowU.uAnti.value.copy(sunDir).multiplyScalar(-1);
      if (sky) bowU.uSunColor.value.copy(sky.sunLight.color);
      if (warm === true) { warm = warmMeshes.map((m) => [m, m.visible, m.geometry.drawRange.count]); for (const m of warmMeshes) { m.visible = true; m.geometry.setDrawRange(0, 0); } }
      else if (warm) { for (const [m, , c] of warm) m.geometry.setDrawRange(0, c); warm = null; }
    },
    dispose() {
      knob.off();
      if (envDeck) sky.envScene.remove(envDeck);
      scene.remove(group);
      for (const d of disposables) d.dispose();
      bolt.geometry.dispose();
    },
  };
  setType(type);
  return api;
}
