/**
 * lens-graphics/flock.js: living flocks (birds, bats, fish, butterflies) for three.js r160 and later.
 *
 * One call gives a flock that steers itself (boids: separation, alignment, cohesion, wander, soft bounds, ground avoidance) drawn as one InstancedMesh whose
 * wings flap in the vertex shader (fish swing their tails). Birds alternate flapping and gliding and bank into turns; bats pour out of a home point (a cave
 * mouth) at dusk and fly back to it at dawn; butterflies flutter low and erratic over the ground; fish school under water.
 *
 *   import { createFlock } from 'lens-graphics/flock.js';
 *   const gulls = createFlock({ scene, kind: 'birds', count: 60, bounds: { center: new THREE.Vector3(0, 40, 0), size: new THREE.Vector3(200, 30, 200) }, heightAt });
 *   const bats = createFlock({ scene, kind: 'bats', home: caveMouth, sky });       // sky = createSky(): bats follow its clock (out at dusk, home at dawn)
 *   const fish = createFlock({ scene, kind: 'fish', bounds: { center: pond, size: new THREE.Vector3(12, 1.5, 12) } });
 *   // every frame:
 *   gulls.update(dt, camera); bats.update(dt, camera);
 *   gulls.target = player.position;                                                    // optional: the flock drifts toward a point (null to stop)
 *
 * Options (all optional but scene): kind ('birds' | 'bats' | 'fish' | 'butterflies'), count (60 | 120 | 150 | 40 by kind; up to ~500), bounds ({ center, size }
 * Vector3s or a THREE.Box3; by kind: birds 240x40x240 m at 45 m up, bats 140x30x140 above home, fish 20x3x20, butterflies 24x3x24 near the ground),
 * home (Vector3: where bats roost; without it bats fly all the time), sky (createSky() result: bats read sky.time) or time (hours, for setTime),
 * dusk (18.3) and dawn (5.7) hours, heightAt(x, z) (ground: the flock keeps clear of it), clearance (m above ground: 8 birds, 3 bats, 0.3 fish,
 * 0.35 butterflies), size (body scale, 1), speed (multiplier, 1), color (THREE.Color for the whole flock; butterflies get a palette), shadows (false),
 * seed (1).
 * Returned: { mesh, kind, count, positions (Float32Array xyz), velocities, target, update(dt, camera), setTime(h), active(), dispose() }.
 */
import * as THREE from 'three';

const KINDS = {
  birds: { count: 60, speed: [7, 13], sep: 3.5, view: 14, force: 7, wander: 2, coh: 0.6, ali: 1.0, flap: 8, amp: 0.85, dihedral: 0.12, clearance: 8, size: 1, glide: true, bounds: [[0, 45, 0], [240, 40, 240]] },
  bats: { count: 120, speed: [5, 9.5], sep: 1.6, view: 6, force: 16, wander: 9, coh: 0.35, ali: 0.5, flap: 15, amp: 1.0, dihedral: 0.0, clearance: 3, size: 0.4, bounds: [[0, 22, 0], [140, 30, 140]] },
  fish: { count: 150, speed: [1.0, 2.6], sep: 0.45, view: 2.2, force: 5, wander: 1.5, coh: 0.9, ali: 1.3, flap: 9, amp: 1.0, dihedral: 0, clearance: 0.3, size: 0.75, tail: true, bounds: [[0, -1.5, 0], [20, 3, 20]] },
  butterflies: { count: 40, speed: [0.5, 1.8], sep: 0.4, view: 1.5, force: 4, wander: 6, coh: 0.05, ali: 0.1, flap: 13, amp: 1.25, dihedral: 0.35, clearance: 0.35, size: 0.12, bounds: [[0, 1.5, 0], [24, 3, 24]] },
};

// ---------------------------------------------------------------- bodies: unit-sized, forward +z, up +y, span along x; aWing = signed span (wings) or tail weight (fish)
function build(kind) {
  const P = [], C = [], W = [], U = [], I = [];
  const v = (x, y, z, c, w, u = 0, uv = 0) => { P.push(x, y, z); C.push(...c); W.push(w); U.push(u, uv); return P.length / 3 - 1; };
  const tri = (a, b, c) => I.push(a, b, c);
  const spindle = (len, rx, ry, z0, back, belly, n = 6, prof = (t) => Math.sin(Math.PI * Math.pow(t, 0.8))) => { const rings = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6, z = z0 + len * t, r = prof(t); const ring = []; for (let j = 0; j < n; j++) { const a = j / n * Math.PI * 2; const y = Math.cos(a) * ry * r; ring.push(v(Math.sin(a) * rx * r, y, z, y > 0 ? back : belly, kind === 'fish' ? Math.max(0, -z) / 0.25 : 0)); } rings.push(ring); }
    for (let i = 0; i < 6; i++) for (let j = 0; j < n; j++) { const a = rings[i][j], b = rings[i][(j + 1) % n], c = rings[i + 1][(j + 1) % n], d = rings[i + 1][j]; tri(a, b, c); tri(a, c, d); } };
  if (kind === 'birds') {   // a gull: white body, grey wings with black tips, crooked at the wrist
    const W1 = [0.6, 0.62, 0.66], tip = [0.04, 0.04, 0.05], wh = [0.92, 0.92, 0.9];
    spindle(0.62, 0.065, 0.075, -0.34, [0.85, 0.86, 0.88], wh);
    for (const s of [-1, 1]) {
      const le = [[0.04, 0.09], [0.32, 0.12], [0.55, 0.02], [0.72, -0.12]], te = [[0.04, -0.12], [0.3, -0.14], [0.5, -0.16], [0.72, -0.13]];
      const a = le.map(([x, z], k) => v(s * x, 0.01, z, k > 1 ? tip : W1, s * x / 0.72)), b = te.map(([x, z], k) => v(s * x, 0, z, k > 2 ? tip : W1, s * x / 0.72));
      for (let k = 0; k < 3; k++) { tri(a[k], b[k], b[k + 1]); tri(a[k], b[k + 1], a[k + 1]); } }
    tri(v(-0.07, 0, -0.3, wh, 0), v(0.07, 0, -0.3, wh, 0), v(0, 0, -0.46, wh, 0));
  } else if (kind === 'bats') {   // dark membrane wings with a scalloped trailing edge between the fingers
    const m = [0.06, 0.045, 0.04], bd = [0.1, 0.07, 0.05];
    spindle(0.34, 0.06, 0.06, -0.16, bd, bd);
    for (const s of [-1, 1]) {
      const pts = [[0.04, 0.06], [0.25, 0.1], [0.5, 0.07], [0.62, -0.02], [0.45, -0.06], [0.48, -0.16], [0.3, -0.1], [0.22, -0.2], [0.04, -0.12]]; const c = v(s * 0.08, 0, -0.02, m, s * 0.1);
      const ids = pts.map(([x, z]) => v(s * x, 0, z, m, s * x / 0.62)); for (let k = 0; k < ids.length - 1; k++) tri(c, ids[k], ids[k + 1]); }
    for (const s of [-1, 1]) tri(v(s * 0.03, 0.04, 0.16, bd, 0), v(s * 0.05, 0.1, 0.13, bd, 0), v(s * 0.01, 0.04, 0.12, bd, 0));   // ears
  } else if (kind === 'fish') {   // laterally flat, dark back, silver belly, forked tail that swings
    const back = [0.16, 0.24, 0.28], belly = [0.8, 0.82, 0.84];
    spindle(0.42, 0.035, 0.085, -0.2, back, belly, 8, (t) => Math.pow(Math.sin(Math.PI * t), 0.7) * (0.35 + 0.65 * t));
    const tc = [0.25, 0.3, 0.32]; const t0 = v(0, 0, -0.18, tc, 1), t1 = v(0, 0.09, -0.32, tc, 1.6), t2 = v(0, 0.01, -0.27, tc, 1.4), t3 = v(0, -0.09, -0.32, tc, 1.6); tri(t0, t1, t2); tri(t0, t2, t3);
    const d0 = v(0, 0.07, 0.02, back, 0.1), d1 = v(0, 0.13, -0.06, back, 0.3), d2 = v(0, 0.06, -0.1, back, 0.4); tri(d0, d1, d2);
  } else {   // butterfly: two textured wing cards
    const c = [1, 1, 1];
    for (const s of [-1, 1]) { const a = v(0, 0, 0.06, c, 0, 0.5, 1), b = v(s * 0.5, 0, 0.12, c, s, s > 0 ? 1 : 0, 1), d = v(s * 0.5, 0, -0.32, c, s, s > 0 ? 1 : 0, 0), e = v(0, 0, -0.18, c, 0, 0.5, 0); tri(a, b, d); tri(a, d, e); }
    spindle(0.28, 0.018, 0.018, -0.16, [0.08, 0.06, 0.05], [0.08, 0.06, 0.05], 4);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(W, 1)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
let WING_TEX = null;
function wingTexture() {   // fore and hind wing, dark veins and rims, pale patches that the instance colour tints; the right half drawn, the left mirrored
  if (WING_TEX) return WING_TEX;
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d');
  x.fillStyle = '#1a1210'; x.beginPath(); x.moveTo(64, 18); x.bezierCurveTo(90, 4, 120, 2, 125, 10); x.bezierCurveTo(126, 30, 122, 50, 112, 60); x.lineTo(66, 64); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(66, 64); x.bezierCurveTo(100, 62, 120, 72, 116, 92); x.bezierCurveTo(112, 108, 100, 112, 96, 112); x.lineTo(90, 126); x.lineTo(86, 112); x.bezierCurveTo(76, 112, 68, 104, 66, 96); x.closePath(); x.fill();
  x.fillStyle = '#ffffff'; x.beginPath(); x.ellipse(94, 34, 20, 14, -0.35, 0, 6.3); x.fill(); x.beginPath(); x.ellipse(90, 84, 18, 15, 0.3, 0, 6.3); x.fill();
  x.strokeStyle = '#1a1210'; x.lineWidth = 2.5; for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(66, 40); x.lineTo(126 - i * 6, 10 + i * 12); x.stroke(); x.beginPath(); x.moveTo(66, 70); x.lineTo(118 - i * 7, 76 + i * 9); x.stroke(); }
  x.fillStyle = '#f4f0e0'; for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(120 - i * 5, 22 + i * 8, 2.2, 0, 6.3); x.fill(); x.beginPath(); x.arc(112 - i * 4, 92 + i * 4, 2.2, 0, 6.3); x.fill(); }
  x.save(); x.translate(64, 0); x.scale(-1, 1); x.drawImage(cv, 64, 0, 64, 128, 0, 0, 64, 128); x.restore();
  WING_TEX = new THREE.CanvasTexture(cv); WING_TEX.colorSpace = THREE.SRGBColorSpace; return WING_TEX;
}

const VERT = /* glsl */`
attribute float aWing; attribute vec2 aFlap;
uniform float uAmp; uniform float uDihedral;
vec3 flockFlap(vec3 p) {
#ifdef FLOCK_TAIL
  p.x += sin(aFlap.x - p.z * 14.0) * aWing * 0.07 * (0.4 + aFlap.y);
#else
  float s = sign(aWing), w = abs(aWing);
  float a = s * (sin(aFlap.x) * uAmp * aFlap.y * (0.55 + 0.6 * w) + uDihedral * (1.0 - aFlap.y * 0.5));
  float c = cos(a), sn = sin(a); if (w > 0.0) p.xy = vec2(p.x * c - p.y * sn, p.x * sn + p.y * c);
#endif
  return p;
}`;

export function createFlock(opts = {}) {
  const kind = KINDS[opts.kind] ? opts.kind : 'birds'; const K = KINDS[kind];
  const o = { count: K.count, size: 1, speed: 1, clearance: K.clearance, dusk: 18.3, dawn: 5.7, shadows: false, seed: 1, ...opts };
  const { scene } = o; if (!scene) throw new Error('createFlock needs { scene }');
  const N = o.count;
  let center, size;
  if (o.bounds && o.bounds.isBox3) { center = o.bounds.getCenter(new THREE.Vector3()); size = o.bounds.getSize(new THREE.Vector3()); }
  else if (o.bounds) { center = o.bounds.center.clone(); size = o.bounds.size.clone(); }
  else { center = new THREE.Vector3(...K.bounds[0]); size = new THREE.Vector3(...K.bounds[1]); if (o.home) center.add(o.home); if (kind === 'butterflies' && o.heightAt) center.y += o.heightAt(center.x, center.z); }
  const half = size.clone().multiplyScalar(0.5);

  // the mesh: one instanced body, wing flap and tail swing in the vertex shader
  const geo = build(kind); const flap = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2); flap.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aFlap', flap);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: kind === 'fish' ? 0.35 : 0.85, metalness: kind === 'fish' ? 0.4 : 0, map: kind === 'butterflies' ? wingTexture() : null, alphaTest: kind === 'butterflies' ? 0.5 : 0 });
  const uni = { uAmp: { value: K.amp }, uDihedral: { value: K.dihedral } };
  if (K.tail) mat.defines = { FLOCK_TAIL: '' };
  mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, uni); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = flockFlap(objectNormal);').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = flockFlap(transformed);'); };
  const mesh = new THREE.InstancedMesh(geo, mat, N); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = o.shadows; mesh.name = 'lens-flock-' + kind;
  scene.add(mesh);

  // state
  let seed = o.seed >>> 0 || 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const goalAmp = new Float32Array(N).fill(1), pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), acc = new Float32Array(N * 3), state = new Uint8Array(N), timer = new Float32Array(N), roll = new Float32Array(N), sc = new Float32Array(N), wan = new Float32Array(N * 2);
  const cols = new THREE.Color(); const pal = [0xff8a1e, 0xffd23a, 0x4aa8ff, 0xf5f5f5, 0xff4d6d, 0x9b6bff, 0x58e07a];
  const base = o.color ? new THREE.Color(o.color) : null;
  const usesHome = kind === 'bats' && !!o.home;
  for (let i = 0; i < N; i++) {
    const p = i * 3; pos[p] = center.x + (rnd() - 0.5) * size.x * 0.8; pos[p + 1] = center.y + (rnd() - 0.5) * size.y * 0.8; pos[p + 2] = center.z + (rnd() - 0.5) * size.z * 0.8;
    const a = rnd() * Math.PI * 2, s = (K.speed[0] + K.speed[1]) / 2 * o.speed; vel[p] = Math.cos(a) * s; vel[p + 1] = (rnd() - 0.5) * s * 0.2; vel[p + 2] = Math.sin(a) * s;
    sc[i] = K.size * o.size * (0.85 + rnd() * 0.3); flap.array[i * 2] = rnd() * 6.28; flap.array[i * 2 + 1] = 1; timer[i] = rnd() * 3; wan[i * 2] = rnd() * 100; wan[i * 2 + 1] = rnd() * 100;
    if (kind === 'butterflies') cols.setHex(pal[i % pal.length]); else if (base) cols.copy(base).multiplyScalar(0.9 + rnd() * 0.2); else cols.setScalar(0.9 + rnd() * 0.2);
    mesh.setColorAt(i, cols);
    state[i] = usesHome ? 0 : 1;
  }
  if (usesHome) for (let i = 0; i < N; i++) { pos[i * 3] = o.home.x; pos[i * 3 + 1] = o.home.y; pos[i * 3 + 2] = o.home.z; }
  if (o.heightAt && kind !== 'fish') for (let i = 0; i < N; i++) { const g = o.heightAt(pos[i * 3], pos[i * 3 + 2]) + o.clearance; if (pos[i * 3 + 1] < g && state[i]) pos[i * 3 + 1] = g + 1; }

  let hours = o.time ?? (o.sky ? o.sky.time : 12); let release = 0;
  const m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Pv = new THREE.Vector3(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0), QR = new THREE.Quaternion(), AZ = new THREE.Vector3(0, 0, 1);
  const isActive = () => { if (!usesHome) return true; const h = o.sky ? o.sky.time : hours; return o.dusk > o.dawn ? (h >= o.dusk || h < o.dawn) : (h >= o.dusk && h < o.dawn); };
  const vmin = K.speed[0] * o.speed, vmax = K.speed[1] * o.speed;

  function step(dt) {
    const active = isActive();
    if (usesHome) {
      if (active) { release += dt * 35; for (let i = 0; i < N && release >= 1; i++) if (state[i] === 0) { state[i] = 1; release -= 1; const p = i * 3; pos[p] = o.home.x + (rnd() - 0.5); pos[p + 1] = o.home.y + (rnd() - 0.5) * 0.5; pos[p + 2] = o.home.z + (rnd() - 0.5); const a = rnd() * 6.28; vel[p] = Math.cos(a) * 3; vel[p + 1] = 5 + rnd() * 3; vel[p + 2] = Math.sin(a) * 3; } if (release > 1) release = 1; }
      else for (let i = 0; i < N; i++) if (state[i] === 1) state[i] = 2;
    }
    const sep2 = K.sep * K.sep, view2 = K.view * K.view;
    for (let i = 0; i < N; i++) {
      const p = i * 3; let ax = 0, ay = 0, az = 0; if (state[i] === 0) continue;
      if (state[i] === 2) { // back to the roost: straight in, slowing down
        const dx = o.home.x - pos[p], dy = o.home.y - pos[p + 1], dz = o.home.z - pos[p + 2], d = Math.hypot(dx, dy, dz) || 1;
        if (d < 1.5) { state[i] = 0; continue; }
        const want = Math.min(vmax, d * 0.8 + 1); ax = (dx / d * want - vel[p]) * 2; ay = (dy / d * want - vel[p + 1]) * 2; az = (dz / d * want - vel[p + 2]) * 2;
        acc[p] = ax; acc[p + 1] = ay; acc[p + 2] = az; continue;
      }
      let sx = 0, sy = 0, sz = 0, vx = 0, vy = 0, vz = 0, cx = 0, cy = 0, cz = 0, n = 0;
      for (let j = 0; j < N; j++) { if (j === i || state[j] !== 1) continue; const q = j * 3; const dx = pos[q] - pos[p], dy = pos[q + 1] - pos[p + 1], dz = pos[q + 2] - pos[p + 2]; const d2 = dx * dx + dy * dy + dz * dz; if (d2 > view2) continue;
        if (d2 < sep2 && d2 > 1e-6) { const k = 1 / d2; sx -= dx * k; sy -= dy * k; sz -= dz * k; }
        vx += vel[q]; vy += vel[q + 1]; vz += vel[q + 2]; cx += pos[q]; cy += pos[q + 1]; cz += pos[q + 2]; n++; }
      ax += sx * K.sep * 2.5; ay += sy * K.sep * 2.5; az += sz * K.sep * 2.5;
      if (n) { ax += (vx / n - vel[p]) * K.ali; ay += (vy / n - vel[p + 1]) * K.ali; az += (vz / n - vel[p + 2]) * K.ali; ax += (cx / n - pos[p]) * K.coh; ay += (cy / n - pos[p + 1]) * K.coh; az += (cz / n - pos[p + 2]) * K.coh; }
      // wander: a slowly turning random push
      wan[i * 2] += dt * (0.6 + (i % 7) * 0.1); wan[i * 2 + 1] += dt * 0.43; const wa = Math.sin(wan[i * 2]) * 3.1 + Math.sin(wan[i * 2] * 2.7 + i) , wb = Math.sin(wan[i * 2 + 1] * 1.9 + i * 0.7);
      ax += Math.cos(wa) * K.wander; az += Math.sin(wa) * K.wander; ay += wb * K.wander * (kind === 'butterflies' ? 0.8 : 0.3);
      // bounds: a soft push back when outside the inner box
      for (let k = 0; k < 3; k++) { const c = k === 0 ? center.x : k === 1 ? center.y : center.z, h = k === 0 ? half.x : k === 1 ? half.y : half.z; const off = pos[p + k] - c; const lim = h * 0.8; const pk = K.force / (h * 0.2 + 0.5); if (off > lim) acc[p + k] = -(off - lim) * pk; else if (off < -lim) acc[p + k] = (-lim - off) * pk; else acc[p + k] = 0; }
      ax += acc[p]; ay += acc[p + 1]; az += acc[p + 2];
      if (api.target) { ax += (api.target.x - pos[p]) * 0.05; ay += (api.target.y - pos[p + 1]) * 0.05; az += (api.target.z - pos[p + 2]) * 0.05; }
      if (o.heightAt && kind !== 'fish') { const g = o.heightAt(pos[p], pos[p + 2]) + o.clearance; const below = g - pos[p + 1]; if (below > -o.clearance * 0.5) ay += (below + o.clearance * 0.5) * 4; }
      if (kind === 'fish' && o.heightAt) { const g = o.heightAt(pos[p], pos[p + 2]) + o.clearance; if (pos[p + 1] < g) ay += (g - pos[p + 1]) * 6; }
      const f = Math.hypot(ax, ay, az), fm = K.force * (kind === 'bats' ? 1.5 : 1); if (f > fm) { ax *= fm / f; ay *= fm / f; az *= fm / f; }
      acc[p] = ax; acc[p + 1] = ay; acc[p + 2] = az;
    }
    for (let i = 0; i < N; i++) {
      if (state[i] === 0) continue; const p = i * 3;
      const ox = vel[p], oz = vel[p + 2];
      vel[p] += acc[p] * dt; vel[p + 1] += acc[p + 1] * dt; vel[p + 2] += acc[p + 2] * dt;
      if (kind !== 'butterflies') vel[p + 1] *= 1 - Math.min(1, dt * 0.8);   // level flight: steady, not bouncing
      let sp = Math.hypot(vel[p], vel[p + 1], vel[p + 2]) || 1; const lo = state[i] === 2 ? 0.5 : vmin; const t = Math.min(vmax, Math.max(lo, sp)) / sp; vel[p] *= t; vel[p + 1] *= t; vel[p + 2] *= t; sp *= t;
      pos[p] += vel[p] * dt; pos[p + 1] += vel[p + 1] * dt; pos[p + 2] += vel[p + 2] * dt;
      if (kind === 'fish' && pos[p + 1] > center.y + half.y - 0.15) { pos[p + 1] = center.y + half.y - 0.15; vel[p + 1] = -Math.abs(vel[p + 1]); }
      const turn = (ox * vel[p + 2] - oz * vel[p]) / (sp * sp * dt + 1e-6);   // yaw rate: bank into it
      roll[i] += (THREE.MathUtils.clamp(-turn * (kind === 'birds' ? 0.35 : 0.2), -0.9, 0.9) - roll[i]) * Math.min(1, dt * 4);
      // wing beat: faster when climbing, birds glide between bursts, butterflies pause with wings open
      const climb = vel[p + 1] / vmax; let amp = flap.array[i * 2 + 1];
      timer[i] -= dt; if (timer[i] < 0) { if (K.glide) { const gliding = amp > 0.5 && climb < 0.15; timer[i] = gliding ? 1 + rnd() * 3 : 1.5 + rnd() * 2.5; goalAmp[i] = gliding ? 0 : 1; } else if (kind === 'butterflies') { goalAmp[i] = rnd() < 0.25 ? 0.15 : 1; timer[i] = 0.3 + rnd() * 1.2; } else { goalAmp[i] = 1; timer[i] = 1; } }
      const goal = climb > 0.2 ? 1 : goalAmp[i]; amp += (goal - amp) * Math.min(1, dt * 3); flap.array[i * 2 + 1] = amp;
      flap.array[i * 2] += dt * K.flap * (1 + Math.max(0, climb) * 0.6) * (0.9 + (i % 5) * 0.05) * (kind === 'fish' ? 0.5 + sp / vmax : 1) * (amp > 0.05 ? 1 : 0.2);
    }
  }

  const api = {
    mesh, kind, count: N, positions: pos, velocities: vel, target: null,
    /** Every frame: steer, move, flap; camera is accepted for symmetry with the other modules. */
    update(dt, camera) {
      dt = Math.min(dt, 0.25); let left = dt; while (left > 1e-4) { const h = Math.min(left, 1 / 30); step(h); left -= h; }
      for (let i = 0; i < N; i++) {
        if (state[i] === 0) { mesh.setMatrixAt(i, ZERO); continue; }
        const p = i * 3; Z.set(vel[p], vel[p + 1], vel[p + 2]).normalize(); X.crossVectors(UP, Z); if (X.lengthSq() < 1e-6) X.set(1, 0, 0); X.normalize(); Y.crossVectors(Z, X);
        m4.makeBasis(X, Y, Z); Q.setFromRotationMatrix(m4); Q.multiply(QR.setFromAxisAngle(AZ, roll[i]));
        Pv.set(pos[p], pos[p + 1], pos[p + 2]); S.setScalar(sc[i]); m4.compose(Pv, Q, S); mesh.setMatrixAt(i, m4);
      }
      mesh.instanceMatrix.needsUpdate = true; flap.needsUpdate = true;
    },
    /** Hours 0..24 for the bats' clock when no sky was given. */
    setTime(h) { hours = h; },
    active: isActive,
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); mesh.dispose(); },
  };
  return api;
}
