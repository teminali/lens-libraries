/**
 * lens-graphics/river.js: rivers and waterfalls, for three.js r160 and later.
 *
 * createRiver lays a water ribbon along a path of points (over your terrain): ripples and foam carried downstream by a flow map (faster where the path
 * drops and mid-stream, slower at the banks), see-through shallow banks that fade into the ground with a line of foam, fresnel reflection of
 * scene.environment (the sky.js env map), the sun's glint and the scene's fog. createWaterfall hangs a falling sheet between two points (a true
 * ballistic arc, streaks that speed up as they fall), with plunge foam on the pool and mist/spray particles at the base.
 *
 *   import { createRiver, createWaterfall } from 'lens-graphics/river.js';
 *   const fromPeak = createRiver({ scene, from: peak, heightAt: terrain.heightAt });   // traced downhill to the sea (fills a crater and spills over its rim); to: a point to head for
 *   const cascade = createWaterfall({ scene, position: lip, height: 40 });             // or top + bottom
 *   const river = createRiver({ scene, points: [new THREE.Vector3(0, 12, -200), new THREE.Vector3(10, 8, -100), new THREE.Vector3(0, 2, 0)], width: 8, groundAt: terrainHeight });
 *   const fall = createWaterfall({ scene, top: new THREE.Vector3(0, 20, -80), bottom: new THREE.Vector3(0, 2, -70), width: 8 });
 *   // every frame:
 *   river.update(dt); fall.update(dt, camera);
 *   // the points are the water surface along the middle of the channel: carve the channel ~depth below them in your terrain.
 *
 * createRiver options: scene, points (Vector3[] water surface along the centre line, upstream first) or from (Vector3: traced downhill to the sea by traceRiver, to: a point to head for),
 * width (m, 8), groundAt or heightAt ((x, z) => terrain height y: the real
 * depth gives the colour, the see-through shallows and the shoreline foam; the ribbon is then made 1.5x wider so the terrain cuts the edge), depth (mid-channel
 * depth in m used when groundAt is not given, 1.5), speed (m/s on flat ground, 1.2: steeper stretches run faster), foam (0..1, 0.5), deepColor ('#0e3b3c'), smooth (true: a Catmull-Rom
 * curve through the points; false: straight segments), step (m between cross-sections, width / 4).
 * Returned: { mesh, material, curve, length, update(dt), dispose() }.
 *
 * createWaterfall options: scene, top (Vector3 where the water leaves the lip) and bottom (Vector3 where it hits the pool), or position (the lip) and height (m; or heightAt finds the pool), width (m, 6),
 * mist (true: mist and spray particles), mistCount (500), foam (true: a plunge-foam disc on the pool), color ('#cfe3e6' the white water tint).
 * Returned: { mesh, mist, foam, update(dt, camera), dispose() }.
 */
import * as THREE from 'three';
import { createWaterDetailTexture } from './ocean.js';

let sharedDetail = null; let detailUsers = 0;
function detail() { if (!sharedDetail) sharedDetail = createWaterDetailTexture(256, 11); detailUsers++; return sharedDetail; }
function releaseDetail() { if (--detailUsers <= 0 && sharedDetail) { sharedDetail.dispose(); sharedDetail = null; detailUsers = 0; } }
const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- river
const RIVER_VERT_HEAD = /* glsl */`
attribute vec3 rflow;      // speed m/s, flow direction x, z (world)
attribute float rdepth;    // water depth at the vertex (m): from groundAt, or a made-up channel profile
varying vec2 vRUv; varying vec3 vRFlow; varying vec3 vRWorld; varying float vRDepth;
`;
const RIVER_FRAG_HEAD = /* glsl */`
uniform sampler2D uDetail; uniform float uTime; uniform float uWidth; uniform float uDepth; uniform float uFoam; uniform vec3 uDeepColor;
varying vec2 vRUv; varying vec3 vRFlow; varying vec3 vRWorld; varying float vRDepth;
// flow map: two copies of the pattern slide downstream half a cycle apart and cross-fade, so a varying speed never smears it
vec4 flowSample(vec2 p, vec2 vel, float scale, float period, float seed) {
  float t = uTime / period + seed;
  float p0 = fract(t), p1 = fract(t + 0.5);
  vec4 a = texture2D(uDetail, (p - vel * p0 * period) / scale);
  vec4 b = texture2D(uDetail, (p - vel * p1 * period) / scale + 0.5);
  return mix(a, b, abs(1.0 - 2.0 * p0));
}
`;
const RIVER_FRAG_COLOR = /* glsl */`
  float edge = min(vRUv.x, 1.0 - vRUv.x) * 2.0;                     // 0 at the banks, 1 mid-stream
  float rSpeed = vRFlow.x * mix(0.35, 1.0, sqrt(edge));
  vec2 pm = vec2(vRUv.x * uWidth, vRUv.y);                           // metres across, metres along
  vec2 vel = vec2(sin(vRUv.y * 0.21 + vRUv.x * 3.0) * 0.12 * rSpeed, rSpeed); // a little sideways wander
  vec4 f1 = flowSample(pm, vel, 3.2, 2.0, 0.0);
  vec4 f2 = flowSample(pm * 1.0, vel * 1.15, 1.1, 1.3, 0.37);
  float rough = clamp(0.35 + rSpeed * 0.35, 0.35, 1.6);              // fast water is choppier
  vec2 s = ((f1.xy - 0.5) * 0.55 + (f2.xy - 0.5) * 0.35) * rough;
  vec3 rTan = normalize(vec3(vRFlow.y, 0.0, vRFlow.z)); vec3 rSide = vec3(-rTan.z, 0.0, rTan.x);
  vec3 rN = normalize(UP_DIR + rSide * s.x + rTan * s.y);
  // depth across the channel, light drunk by the water (red first), the bank seen through the shallows
  float rDepth = max(vRDepth, 0.0);
  vec3 rV = normalize(cameraPosition - vRWorld);
  float ct = sqrt(1.0 - (1.0 - rV.y * rV.y) / 1.777);
  vec3 T = exp(-vec3(0.6, 0.18, 0.16) * rDepth * (1.0 + 1.0 / ct));
  float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(rN, rV), 0.0, 1.0), 5.0);
  // foam: rapids, the banks, a scum line drifting with the flow
  float rapid = smoothstep(1.2, 3.5, rSpeed) * uFoam * 2.0;
  float lace = f1.a * 0.7 + f2.b * 0.5;
  float rFoam = smoothstep(1.0 - rapid * 0.6, 1.3 - rapid * 0.5, lace) * smoothstep(0.0, 0.2, rapid);
  float bank = 1.0 - smoothstep(0.0, 0.45, rDepth - lace * 0.12);   // a broken line of foam where the water meets the bank
  rFoam = max(rFoam, bank * smoothstep(0.3, 0.75, f2.a + f1.b * 0.5) * uFoam * 1.6);
  rFoam = max(rFoam, smoothstep(0.82, 1.05, f1.b + f2.a * 0.4) * uFoam * 0.6);
  diffuseColor.rgb = mix(uDeepColor, vec3(0.9, 0.93, 0.94), rFoam);
  diffuseColor.a = clamp(1.0 - dot(T, vec3(0.333)) + fres + rFoam, 0.0, 1.0) * smoothstep(0.0, 0.12, rDepth) * smoothstep(0.0, 0.03, edge);
`;

/**
 * The course water takes from `from` down to the sea (y below `sea`, 0) on a height function: steepest descent with momentum, sampled every `step` metres, a little
 * above the ground. With `to` it bends toward that point where the ground is flat or rises (a valley floor, a lake). Gives Vector3[] upstream first (the water surface),
 * for createRiver({ points }) and for carving the channel into a terrain. A model asked for "rivers that run from the peaks to the ocean" writes the river this way
 * (bench island lite_11, 2026-11-26: createRiver({ source, target }) threw and the whole game stopped).
 */
export function traceRiver({ from, to = null, heightAt, sea = 0, step = 12, maxCells = 200000, lift = 0.25 } = {}) {
  if (!from || typeof heightAt !== 'function') throw new Error('traceRiver needs { from: Vector3, heightAt: (x, z) => y }');
  // a priority flood from the source: the lowest ground reached so far is always the next to spread from, so the water fills a basin (a volcano's crater) and
  // leaves it over the lowest point of its rim, as real water does, until it reaches the sea (or `to`). Steepest descent circled in the crater it started beside.
  const key = (i, j) => i * 100003 + j;
  const i0 = Math.round(from.x / step), j0 = Math.round(from.z / step);
  const heap = []; const prev = new Map(); const done = new Set();
  const push = (n) => { heap.push(n); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p].h <= heap[c].h) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && heap[l].h < heap[m].h) m = l; if (r < heap.length && heap[r].h < heap[m].h) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const lean = (i, j) => (to ? Math.hypot(to.x - i * step, to.z - j * step) * 1e-4 : 0); // a tie-break toward `to`, never a climb
  push({ i: i0, j: j0, h: heightAt(i0 * step, j0 * step) }); prev.set(key(i0, j0), null);
  let end = null;
  while (heap.length && done.size < maxCells) {
    const n = pop(); const k = key(n.i, n.j);
    if (done.has(k)) continue; done.add(k);
    const x = n.i * step, z = n.j * step;
    if (heightAt(x, z) < sea || (to && Math.hypot(to.x - x, to.z - z) < step)) { end = n; break; }
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue; const ni = n.i + di, nj = n.j + dj, nk = key(ni, nj);
      if (done.has(nk) || prev.has(nk)) continue;
      prev.set(nk, n); push({ i: ni, j: nj, h: heightAt(ni * step, nj * step) + lean(ni, nj) });
    }
  }
  if (!end) end = { i: i0 + 1, j: j0 }; // nowhere lower to go within maxCells: a short stub
  const cells = []; for (let c = end; c; c = prev.get(key(c.i, c.j)) || null) { cells.push(c); if (c.i === i0 && c.j === j0) break; }
  cells.reverse();
  const pts = cells.map((c) => new THREE.Vector3(c.i * step, heightAt(c.i * step, c.j * step) + lift, c.j * step));
  pts[0].set(from.x, heightAt(from.x, from.z) + lift, from.z);
  for (let k = pts.length - 2; k >= 0; k--) pts[k].y = Math.max(pts[k].y, pts[k + 1].y); // the surface falls toward the sea and lies flat across a lake, up to its rim
  const thin = pts.filter((_, k) => k % 2 === 0 || k === pts.length - 1); // every other cell: a smooth curve through them, not a staircase
  return thin.length >= 2 ? thin : pts.length >= 2 ? pts : [pts[0], new THREE.Vector3(from.x + step, pts[0].y - 0.1, from.z)];
}

export function createRiver(opts = {}) {
  const o = { width: 8, depth: 1.5, speed: 1.2, foam: 0.5, deepColor: '#0e3b3c', smooth: true, ...opts };
  o.groundAt = o.groundAt || o.heightAt; // every other part names the ground function heightAt
  const start = o.from || o.source || o.start, end = o.to || o.target || o.end || null;
  let points = o.points;
  if ((!points || points.length < 2) && start && o.groundAt) points = traceRiver({ from: start, to: end, heightAt: o.groundAt, sea: o.sea ?? 0, step: o.traceStep || Math.max(6, o.width * 1.5) });
  else if ((!points || points.length < 2) && start && end) points = Array.from({ length: 9 }, (_, i) => new THREE.Vector3().lerpVectors(start, end, i / 8));
  const { scene } = o;
  if (!points || points.length < 2) throw new Error('createRiver needs { points: [Vector3, ...] } (the water surface, upstream first), or { from: Vector3, heightAt } to trace it downhill to the sea (to: a point to head for)');
  const curve = o.smooth ? new THREE.CatmullRomCurve3(points, false, 'centripetal') : new THREE.CurvePath();
  if (!o.smooth) for (let i = 0; i < points.length - 1; i++) curve.add(new THREE.LineCurve3(points[i], points[i + 1]));
  const length = curve.getLength();
  const step = o.step || o.width / 4; const NS = Math.max(2, Math.ceil(length / step)); const NA = o.groundAt ? 18 : 10;
  const ribbon = o.groundAt ? o.width * 1.5 : o.width;   // with the ground known, the ribbon runs under the banks and the terrain cuts the true shoreline
  const pos = new Float32Array((NS + 1) * NA * 3); const uv = new Float32Array((NS + 1) * NA * 2); const flow = new Float32Array((NS + 1) * NA * 3); const dep = new Float32Array((NS + 1) * NA);
  const P = []; for (let i = 0; i <= NS; i++) P.push(curve.getPointAt(i / NS));
  const tan = new THREE.Vector3(); const side = new THREE.Vector3(); let k = 0;
  for (let i = 0; i <= NS; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(NS, i + 1)];
    tan.subVectors(b, a); const run = Math.hypot(tan.x, tan.z) || 1e-6; const drop = Math.max(0, -tan.y / run);
    tan.y = 0; tan.normalize(); side.set(-tan.z, 0, tan.x);
    const speed = o.speed * Math.min(4, 1 + drop * 14);
    for (let j = 0; j < NA; j++) {
      const u = j / (NA - 1);
      const x = P[i].x + side.x * (u - 0.5) * ribbon, z = P[i].z + side.z * (u - 0.5) * ribbon;
      pos.set([x, P[i].y, z], k * 3);
      dep[k] = o.groundAt ? P[i].y - o.groundAt(x, z) : o.depth * Math.pow(1 - Math.abs(2 * u - 1), 0.6) + 0.02;
      uv.set([u, i / NS * length], k * 2); flow.set([speed, tan.x, tan.z], k * 3); k++;
    }
  }
  const idx = [];
  for (let i = 0; i < NS; i++) for (let j = 0; j < NA - 1; j++) { const a = i * NA + j, b = a + 1, c = a + NA, d = c + 1; idx.push(a, b, c, b, d, c); } // wound so the face points up (side = up x tangent)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('rflow', new THREE.BufferAttribute(flow, 3));
  geo.setAttribute('rdepth', new THREE.BufferAttribute(dep, 1));
  geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();

  const U = { uDetail: { value: detail() }, uTime: { value: 0 }, uWidth: { value: ribbon }, uDepth: { value: o.depth }, uFoam: { value: o.foam }, uDeepColor: { value: new THREE.Color(o.deepColor) } };
  const material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0, ior: 1.333, transparent: true, depthWrite: false });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + RIVER_VERT_HEAD)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vRUv = uv; vRFlow = rflow; vRDepth = rdepth; vRWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + RIVER_FRAG_HEAD + '\n#define UP_DIR vec3(0.0, 1.0, 0.0)')
      .replace('#include <color_fragment>', RIVER_FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(0.05 + 0.06 * smoothstep(1.0, 3.0, rSpeed), 0.7, rFoam);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(rN, 0.0)).xyz);');
  };
  material.customProgramCacheKey = () => 'lens-river';
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'lens-river'; mesh.receiveShadow = true; mesh.renderOrder = 1;
  if (scene) scene.add(mesh);
  return {
    mesh, material, curve, length,
    update(dt) { U.uTime.value += dt; },
    dispose() { if (scene) scene.remove(mesh); geo.dispose(); material.dispose(); releaseDetail(); },
  };
}

// ---------------------------------------------------------------- waterfall
const FALL_FRAG_HEAD = /* glsl */`
uniform sampler2D uDetail; uniform float uTime; uniform float uWidth; uniform float uFallTime; uniform vec3 uTint;
varying vec2 vRUv;
`;
const FALL_FRAG_COLOR = /* glsl */`
  // v is the fraction of the fall time: a drop moves at constant v, so scrolling v at 1 / fallTime is the true speed (the arc stretches it as it falls)
  float vs = vRUv.y - uTime / uFallTime;
  float x = vRUv.x * uWidth;
  vec4 a = texture2D(uDetail, vec2(x / 2.6, vs * 0.45));
  vec4 b = texture2D(uDetail, vec2(x / 1.1 + 0.3, vs * 0.9 + 0.5));
  vec4 c = texture2D(uDetail, vec2(x / 5.0 + 0.7, vRUv.y * 0.3 - uTime / uFallTime * 0.55));
  float streak = a.b * 0.55 + b.b * 0.35 + c.a * 0.4;
  float aer = smoothstep(0.0, 0.8, vRUv.y);                           // more air (whiter, more opaque) as it falls
  float edgeU = min(vRUv.x, 1.0 - vRUv.x) * 2.0;
  float wFoam = clamp(smoothstep(0.35, 0.85, streak) * (0.5 + 0.5 * aer) + aer * aer * 0.5, 0.0, 1.0);
  diffuseColor.rgb = mix(uTint * 0.35, uTint, wFoam);
  diffuseColor.a = clamp(0.35 + wFoam * 0.75, 0.0, 1.0) * smoothstep(0.0, 0.18 + 0.2 * (1.0 - streak), edgeU) * smoothstep(0.0, 0.03, vRUv.y)
                 * (1.0 - smoothstep(0.93, 1.0, vRUv.y) * 0.6);
  vec3 wSlope = vec3((a.x - 0.5) * 0.6 + (b.x - 0.5) * 0.4, 0.0, 0.0);
`;

const MIST_VERT = /* glsl */`
attribute vec4 seed;   // x: phase, y: angle, z: speed, w: kind (spray < 0.3 <= mist)
uniform float uTime; uniform vec3 uBase; uniform vec3 uDir; uniform float uWidth;
varying float vA; varying vec2 vUv; varying float vSpray;
#include <fog_pars_vertex>
void main() {
  float spray = step(seed.w, 0.3);
  float period = mix(5.5, 1.6, spray);
  float life = fract(uTime / period + seed.x);
  float t = life * period;
  vec3 side = vec3(-uDir.z, 0.0, uDir.x);
  float across = (fract(seed.y * 7.31) - 0.5) * uWidth;
  float ang = seed.y * 6.2832;
  vec3 h = vec3(cos(ang), 0.0, sin(ang));
  vec3 p = uBase + side * across;
  if (spray > 0.5) { p += h * seed.z * 3.0 * t + uDir * 1.5 * t; p.y += seed.z * 6.0 * t - 4.9 * t * t; }       // droplets thrown up and out
  else { p += (h * (0.6 + seed.z) + uDir * 0.6) * t * 1.1; p.y += (0.4 + seed.z * 0.9) * t; }                   // mist billows up and drifts off
  float size = spray > 0.5 ? mix(0.25, 0.6, life) * (0.4 + uWidth * 0.06) : mix(0.8, 4.5, sqrt(life)) * (0.5 + uWidth * 0.08);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
  vA = sin(3.14159 * life) * mix(0.2, 0.5, spray) * (spray > 0.5 ? step(0.0, p.y - uBase.y + 0.1) : 1.0);
  vUv = position.xy; vSpray = spray;
  vec4 mvPosition = mv;
  #include <fog_vertex>
}`;
const MIST_FRAG = /* glsl */`
uniform vec3 uLight;
varying float vA; varying vec2 vUv; varying float vSpray;
#include <fog_pars_fragment>
void main() {
  float r = length(vUv) * 2.0;
  float a = vA * mix(pow(max(1.0 - r, 0.0), 1.6), smoothstep(1.0, 0.6, r), vSpray);
  if (a < 0.003) discard;
  gl_FragColor = vec4(uLight, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createWaterfall(opts = {}) {
  const o = { width: 6, mist: true, mistCount: 500, foam: true, color: '#cfe3e6', ...opts };
  const ground = o.groundAt || o.heightAt;
  let top = o.top, bottom = o.bottom;
  const at = o.position || o.at;
  if (!top && at) top = at.clone ? at.clone() : new THREE.Vector3(at.x, at.y, at.z);
  if (top && !bottom) { // a lip and a drop (height) or the ground under it: the sheet falls a little forward of the lip
    const fwd = o.direction ? new THREE.Vector3(o.direction.x, 0, o.direction.z).normalize() : new THREE.Vector3(0, 0, 1);
    const h = Number.isFinite(o.height) ? o.height : ground ? Math.max(4, top.y - ground(top.x + fwd.x * 4, top.z + fwd.z * 4)) : 20;
    bottom = new THREE.Vector3(top.x + fwd.x * Math.min(8, h * 0.08), top.y - h, top.z + fwd.z * Math.min(8, h * 0.08));
  }
  const { scene } = o;
  if (!top || !bottom) throw new Error('createWaterfall needs { top: Vector3, bottom: Vector3 }, or { position: Vector3 (the lip), height } (or heightAt to find the pool)');
  const dir = new THREE.Vector3(bottom.x - top.x, 0, bottom.z - top.z); const D = dir.length();
  if (D < 1e-3) dir.set(0, 0, 1); else dir.normalize();
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  const H = Math.max(0.5, top.y - bottom.y); const fallTime = Math.sqrt(2 * H / 9.81);

  // the sheet: x = D s, y = -H s^2 (s = fraction of the fall time), slightly bowed and thicker at the base
  const NS = 40, NA = 14; const pos = new Float32Array((NS + 1) * NA * 3); const uv = new Float32Array((NS + 1) * NA * 2); let k = 0;
  for (let i = 0; i <= NS; i++) for (let j = 0; j < NA; j++) {
    const s = i / NS, u = j / (NA - 1); const spread = 1 + s * 0.25; const bow = Math.sin(u * Math.PI) * 0.25 * (1 - s);
    const p = new THREE.Vector3().copy(top).addScaledVector(dir, D * s + bow).addScaledVector(side, (u - 0.5) * o.width * spread); p.y -= H * s * s;
    pos.set([p.x, p.y, p.z], k * 3); uv.set([u, s], k * 2); k++;
  }
  const idx = []; for (let i = 0; i < NS; i++) for (let j = 0; j < NA - 1; j++) { const a = i * NA + j, b = a + 1, c = a + NA, d = c + 1; idx.push(a, b, c, b, d, c); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const U = { uDetail: { value: detail() }, uTime: { value: 0 }, uWidth: { value: o.width }, uFallTime: { value: fallTime }, uTint: { value: new THREE.Color(o.color) } };
  const material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0, ior: 1.333, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\n  vRUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FALL_FRAG_HEAD)
      .replace('#include <color_fragment>', FALL_FRAG_COLOR)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(wSlope, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += uTint * wFoam * 0.04;');   // light scattered inside the white water
  };
  material.customProgramCacheKey = () => 'lens-waterfall';
  const mesh = new THREE.Mesh(geo, material); mesh.name = 'lens-waterfall'; mesh.renderOrder = 3;
  if (scene) scene.add(mesh);

  // plunge foam: a disc on the pool where the sheet lands, foam rushing outward
  let foam = null, foamMat = null;
  if (o.foam) {
    const R = o.width * 0.9 + 2;
    const fg = new THREE.CircleGeometry(R, 48); fg.rotateX(-Math.PI / 2);
    foamMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, transparent: true, depthWrite: false });
    foamMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, { uR: { value: R } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFp;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFp = position.xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDetail; uniform float uTime; uniform float uR; uniform vec3 uTint; varying vec2 vFp;')
        .replace('#include <color_fragment>', `
  float r = length(vFp) / uR; float ang = atan(vFp.y, vFp.x) / 6.2832;
  vec4 n1 = texture2D(uDetail, vec2(ang * 6.0, r * 1.4 - uTime * 0.35));
  vec4 n2 = texture2D(uDetail, vec2(ang * 11.0 + 0.4, r * 2.6 - uTime * 0.6));
  float pf = smoothstep(0.25, 0.75, n1.b * 0.6 + n2.a * 0.6 + (1.0 - r) * 0.5) * (1.0 - smoothstep(0.45, 1.0, r));
  diffuseColor.rgb = uTint; diffuseColor.a = pf * 0.95;`);
    };
    foamMat.customProgramCacheKey = () => 'lens-plunge-foam';
    foam = new THREE.Mesh(fg, foamMat); foam.position.copy(bottom).addScaledVector(dir, 0.6); foam.position.y += 0.04; foam.renderOrder = 2; foam.name = 'lens-plunge-foam';
    if (scene) scene.add(foam);
  }

  // mist and spray: one instanced quad per particle, moved entirely in the vertex shader (no per-frame CPU work)
  let mist = null, mistMat = null;
  if (o.mist) {
    const g = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(1, 1);
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position);
    const seeds = new Float32Array(o.mistCount * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = o.mistCount;
    mistMat = new THREE.ShaderMaterial({
      vertexShader: MIST_VERT, fragmentShader: MIST_FRAG, transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uBase: { value: bottom.clone() }, uDir: { value: dir.clone() }, uWidth: { value: o.width }, uLight: { value: new THREE.Color(1, 1, 1) } }]),
    });
    mistMat.uniforms.uTime = U.uTime;
    mist = new THREE.Mesh(g, mistMat); mist.frustumCulled = false; mist.renderOrder = 4; mist.name = 'lens-waterfall-mist';
    if (scene) scene.add(mist);
  }

  // mist colour: what the sky and sun light it with (read from the scene's lights each frame, no allocation)
  const amb = new THREE.Color(); let lights = null;
  return {
    mesh, mist, foam,
    update(dt, camera) {
      U.uTime.value += dt;
      if (mistMat && scene) {
        if (!lights) { lights = []; scene.traverse((c) => { if (c.isDirectionalLight || c.isHemisphereLight || c.isAmbientLight) lights.push(c); }); }
        amb.setRGB(0.02, 0.022, 0.025);
        for (const l of lights) { const k = l.intensity * (l.isDirectionalLight ? 0.12 : 0.2); amb.r += l.color.r * k; amb.g += l.color.g * k; amb.b += l.color.b * k; }
        mistMat.uniforms.uLight.value.copy(amb);
      }
    },
    dispose() {
      if (scene) scene.remove(mesh); geo.dispose(); material.dispose(); releaseDetail();
      if (foam) { if (scene) scene.remove(foam); foam.geometry.dispose(); foamMat.dispose(); }
      if (mist) { if (scene) scene.remove(mist); mist.geometry.dispose(); mistMat.dispose(); }
    },
  };
}
