/**
 * lens-graphics/rig.js: procedural animated humanoids and creatures on a real skeleton (enemies, NPCs, crowds, bosses), for three.js r160 and later.
 *
 * One call gives a smooth-shaded character lofted from shaped primitives, skinned to THREE.Bone joints (one SkinnedMesh, one draw call, casts shadows) in six
 * kinds: 'humanoid', 'giant' (ogre with a club), 'quadruped' (wolf / hound / boar), 'spider', 'flyer' (dragon / bat) and 'slime', and three looks: 'realistic'
 * (PBR, metal armour), 'stylised' (bigger head and hands, saturated, rim light) and 'toon' (cel bands + outline). `variant` (any number or string) seeds the
 * proportions, colours, hair, armour and weapon, so a horde never looks cloned. Animation is skeletal, with a tiny blend layer: crossfades, upper-body attacks over
 * leg locomotion, additive direction-aware hit reactions, a speed-matched gait (stride follows speed and planted feet are locked: no sliding), foot IK onto your
 * ground, head look-at and torso aim. Dead bodies come to rest exactly on the ground (a sample of the skinned mesh is tested) and drape along its slope.
 * Hitboxes per body part follow the bones. createRigCrowd draws hundreds from baked vertex-animation textures.
 *
 *   import { createRig, createRigCrowd } from 'lens-graphics/rig.js';
 *   const orc = createRig({ scene, kind: 'humanoid', style: 'stylised', variant: 7, heightAt, outfit: { armour: 'heavy', weapon: 'axe' } });
 *   orc.object.position.set(4, 0, 2);                     // you move rig.object; the rig poses itself and stands on heightAt
 *   // every frame:
 *   orc.setMove(speed, moveDirWorld);                      // m/s and a Vector3 (or an angle in radians, 0 = the way it faces): idle / walk / run / strafe
 *   orc.update(dt);
 *   orc.play('swing'); orc.hit(attacker.position.clone().sub(orc.object.position), 0.8); orc.die();
 *   for (const h of orc.hitboxes) if (h.shape === 'capsule') ...  // world-space shapes that follow the bones
 *
 * Options (all optional): scene (adds rig.object to it), kind ('humanoid'), style ('realistic' | 'stylised' | 'toon'), variant (1: seed), scale (1: on top of the kind's
 * natural size; a giant is 2.8x a human), heightAt ((x, z) => ground y; feet IK onto it and rig.object.position.y snaps to it unless snap is false), snap (true),
 * colors ({ skin, hair, shirt, pants, boots, armour, accent } for humanoids, { body, belly, accent, eye } for creatures: override the seeded palette),
 * outfit ({ armour: 'none'|'light'|'heavy', helmet: bool, weapon: 'none'|'sword'|'axe'|'club'|'staff'|'gun', shield: bool, hair: 'short'|'long'|'bun'|'bald',
 * beard: bool }; unset fields are seeded; armour / weapon / helmet / shield are also accepted at the top level), shadows (true), detail (1: mesh density, 0.5 for
 * far crowds), outline (true: the toon outline), staggerAt (0.65: hit strength that plays 'stagger'), position ([x, y, z]), heading (radians, 0 faces +Z).
 *
 * Clips (rig.play(name, { fade: 0.2, loop, speed: 1 }) returns the clip length in seconds): locomotion is automatic from setMove (idle, walk, run, strafe; 'crouch'
 * toggles a crouch that walks too, 'idle'/'walk'/'run'/'strafe' set a treadmill speed); full body: jump (then fall; you fly rig.object with snap = false, then
 * play('land')), fall, land, stagger, death, celebrate;
 * upper body over the legs: attack (the weapon's move), swing, punch, cast, shoot (loop: true holds the aim). Creatures map these to bites, pounces, claws, breath,
 * web spit, slams. hit(fromDir, strength): fromDir points from the rig toward the attacker (world Vector3); the body snaps away from it and a hit at or over
 * staggerAt staggers. die(fromDir) falls away from the blow.
 * Returned: { object, mesh, skeleton, bones (by name), kind, style, height (m), speeds: { walk, run } (m/s), speed, snap (set false during a jump arc),
 *   state ('idle'|'walk'|'run'|'strafe'|'crouch'|clip name), alive, hitboxes ([{ name, part, shape: 'sphere'|'capsule', start, end, center, radius, multiplier, weakPoint }], world space, updated by update), gear,
 *   play(name, opts), setMove(speed, direction), crouch(on), hit(fromDir, strength), die(fromDir), revive(), lookAt(point|null), aimAt(point|null),
 *   raycast(ray, far) -> { hitbox, distance, point } | null, overlap(center, radius) -> hitboxes, update(dt), dispose() }.
 *
 * Also exported: createRigCrowd({ scene, count: 300, kind, style, variants: 4, seed, clips: ['idle', 'walk', 'run'], frames: 24, scale, heightAt, colors, outfit,
 *   shadows, detail: 0.6 }) -> { object, meshes, count, clips, speeds, cycle ({ walk: metres per loop, ... }), set(i, { position, heading, clip, speed, phase,
 *   scale }), update(dt), dispose() }: one InstancedMesh per variant (a slime adds its glass mesh), skinned on the GPU from a baked vertex-animation texture
 *   (300 walkers = 4 draw calls + 4 shadow passes); playback rate follows `speed` so stride matches and feet stay planted; 'toon' bakes as 'stylised' (no outline).
 *   RIG_KINDS and RIG_CLIPS list the names.
 */
import * as THREE from 'three';

export const RIG_KINDS = ['humanoid', 'giant', 'quadruped', 'spider', 'flyer', 'slime'];
export const RIG_CLIPS = ['idle', 'walk', 'run', 'strafe', 'crouch', 'jump', 'fall', 'land', 'attack', 'swing', 'punch', 'cast', 'shoot', 'hit', 'stagger', 'death', 'celebrate'];

// ---- small helpers ------------------------------------------------------------------------------------------------------------------------------------
const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const frac = x => x - Math.floor(x);
const bell = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * (t - a) / (b - a)));
const wrapA = a => a - TAU * Math.floor((a + Math.PI) / TAU);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const A3 = (P, b, x, y, z) => { if (b === undefined) return; const i = b * 3; P[i] += x; P[i + 1] += y; P[i + 2] += z; };
const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3); };

function makeRng(seed) {
  let h = 2166136261 >>> 0; const s = String(seed ?? 1);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (x, y) => x + (y - x) * r(); r.pick = arr => arr[Math.floor(r() * arr.length)]; r.chance = p => r() < p;
  return r;
}
const _c = new THREE.Color(), _hsl = {};
function tint(hex, R, h = 0.02, s = 0.1, l = 0.08, satMul = 1) {
  _c.set(hex).getHSL(_hsl);
  _c.setHSL(frac(_hsl.h + (R() - 0.5) * h), clamp((_hsl.s + (R() - 0.5) * s) * satMul, 0, 1), clamp(_hsl.l + (R() - 0.5) * l, 0.02, 0.98));
  return _c.getHex();
}
const shade = (hex, k) => _c.set(hex).multiplyScalar(k).getHex();
const PAL = {
  skin: [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffdbac], giant: [0x7d8c5a, 0x8c6a4e, 0x6e7d5f, 0x9c7b5c, 0x5f7350, 0x7a5a48],
  hair: [0x2b1d14, 0x4a2f1b, 0x8b5a2b, 0xd6b370, 0x1a1a1a, 0x9a9a9a, 0xa0401c],
  cloth: [0x6b4f3a, 0x3d4a5c, 0x5a6b3a, 0x7a2e2e, 0x2f4f4f, 0x8a7a5a, 0x4b3b5e, 0x55606e, 0x7c5c2c],
  bright: [0xd94f3d, 0x3d7dd9, 0x4fb84a, 0xe0b13a, 0x9b59d0, 0xe67e22, 0x1abc9c, 0xe84393],
  metal: [0x8e939a, 0x8c7a5a, 0x5c5f66, 0xa8873f], leather: [0x5a3b22, 0x6e4a2a, 0x3b2a1e, 0x4a3a30],
  fur: [[0x6f6a64, 0xc9c2b6], [0x5a3d26, 0xc8a27a], [0x2a2622, 0x6a625a], [0xb08a5a, 0xefe3c8], [0xd9d6cf, 0xfaf8f2], [0x4a3a2c, 0x8a6a4a]],
  spider: [[0x2a1d14, 0x8a5a2a], [0x141414, 0xc0221a], [0x3a3f1c, 0xa8b03a], [0x4b3020, 0xe0c080], [0x1d2233, 0x6fa8ff]],
  flyer: [[0x7a1f1a, 0xd9a040], [0x2b4a2b, 0xb8c070], [0x3a2e3e, 0xa08ab0], [0x1f3a4a, 0x7ad0d0], [0x4a3a2a, 0xc0a080]],
  slime: [0x5ad14a, 0x3aa0e0, 0xb05ae0, 0xf08a2a, 0xe04a6a, 0x40e0c0],
};

// ---- geometry: lofted rings, limbs, balls ---------------------------------------------------------------------------------------------------------------
// rings: [[y, rx, rz, ox, oz], ...] with y ascending; Catmull-Rom smoothed, rounded caps (cap = cap length / radius), superellipse section (pow 2 = ellipse).
function loft(rings, { seg = 14, sub = 3, cap0 = 1, cap1 = 1, pow = 2 } = {}) {
  const n = rings.length, R = [], g = (i, k) => rings[clamp(i, 0, n - 1)][k] ?? 0;
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sub; s++) { const r = []; for (let k = 0; k < 5; k++) r.push(cr(g(i - 1, k), g(i, k), g(i + 1, k), g(i + 2, k), s / sub)); R.push(r); }
  R.push([0, 1, 2, 3, 4].map(k => g(n - 1, k)));
  for (const r of R) { r[1] = Math.max(r[1], 1e-3); r[2] = Math.max(r[2], 1e-3); }
  const A = R[0], Z = R[R.length - 1], c0 = cap0 * Math.min(A[1], A[2]), c1 = cap1 * Math.min(Z[1], Z[2]);
  const capR = (r, c, sg) => [1, 2, 3].map(k => { const f = k / 4 * Math.PI / 2; return [r[0] + sg * c * Math.sin(f), r[1] * Math.cos(f), r[2] * Math.cos(f), r[3], r[4]]; });
  const rs = [...capR(A, c0, -1).reverse(), ...R, ...capR(Z, c1, 1)];
  const pos = [], idx = [], e = 2 / pow, sp = c => Math.sign(c) * Math.pow(Math.abs(c), e);
  for (const r of rs) for (let j = 0; j < seg; j++) { const a = j / seg * TAU; pos.push(r[3] + r[1] * sp(Math.cos(a)), r[0], r[4] + r[2] * sp(Math.sin(a))); }
  const p0 = rs.length * seg, p1 = p0 + 1, L = (rs.length - 1) * seg;
  pos.push(A[3], A[0] - c0, A[4], Z[3], Z[0] + c1, Z[4]);
  for (let i = 0; i < rs.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + (j + 1) % seg, c = (i + 1) * seg + (j + 1) % seg, d = (i + 1) * seg + j;
    idx.push(a, d, b, b, d, c);
  }
  for (let j = 0; j < seg; j++) { const a = j, b = (j + 1) % seg; idx.push(p0, a, b, p1, L + b, L + a); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
const _v = new THREE.Vector3(), _q = new THREE.Quaternion();
// a tapered limb from a to b; prof: [[t (0 at a .. 1 at b), rx, rz = rx, ox, oz], ...]
function limb(a, b, prof, { seg = 12, sub = 3, capA = 1, capB = 1, pow = 2 } = {}) {
  const len = Math.max(a.distanceTo(b), 1e-4);
  const geo = loft(prof.map(([t, rx, rz = rx, ox = 0, oz = 0]) => [(1 - t) * len, rx, rz, ox, oz]).reverse(), { seg, sub, cap0: capB, cap1: capA, pow });
  _q.setFromUnitVectors(UP, _v.copy(a).sub(b).normalize()); geo.applyQuaternion(_q); geo.translate(b.x, b.y, b.z);
  return geo;
}
// a body along +Z: rings [[z, rx (width), ry (height), ox, oy], ...] z ascending
function loftZ(rings, opts) { const g = loft(rings.map(([z, rx, ry, ox = 0, oy = 0]) => [z, rx, ry, ox, -oy]), opts); g.rotateX(Math.PI / 2); return g; }
function ball(c, rx, ry = rx, rz = rx, seg = 12) { const g = new THREE.SphereGeometry(1, seg, Math.max(4, seg >> 1)); g.deleteAttribute('uv'); g.scale(rx, ry, rz); g.translate(c.x, c.y, c.z); return g; }

// ---- skin weights ------------------------------------------------------------------------------------------------------------------------------------
const ACC = { b: new Int32Array(8), w: new Float32Array(8), n: 0,
  add(b, w) { if (w <= 0) return; for (let i = 0; i < this.n; i++) if (this.b[i] === b) { this.w[i] += w; return; } if (this.n < 8) { this.b[this.n] = b; this.w[this.n++] = w; } },
  scale(k) { for (let i = 0; i < this.n; i++) this.w[i] *= k; } };
const _s1 = new THREE.Vector3(), _s2 = new THREE.Vector3();
// bones[i] spans pts[i] -> pts[i + 1]; joints blend half and half over `blend` of each segment; parent takes the start of the first segment.
function chainSkin(bones, pts, blend = 0.2, parent = -1) {
  return p => {
    let best = 0, bt = 0, bd = Infinity;
    for (let i = 0; i < bones.length; i++) {
      _s1.subVectors(pts[i + 1], pts[i]); const l2 = _s1.lengthSq() || 1e-9;
      const t = clamp(_s2.subVectors(p, pts[i]).dot(_s1) / l2, 0, 1); const d = _s2.addScaledVector(_s1, -t).lengthSq();
      if (d < bd) { bd = d; best = i; bt = t; }
    }
    let w = 1;
    const prev = best > 0 ? bones[best - 1] : parent;
    if (bt < blend && prev >= 0) { const k = 0.5 * (1 - sstep(0, blend, bt)); ACC.add(prev, k); w -= k; }
    if (bt > 1 - blend && best < bones.length - 1) { const k = 0.5 * sstep(1 - blend, 1, bt); ACC.add(bones[best + 1], k); w -= k; }
    ACC.add(bones[best], w);
  };
}
// extra influence of `bone` near `center` (shoulders, hips, tail roots)
const nearSkin = (base, bone, center, radius, maxW) => p => { base(p); const k = maxW * (1 - sstep(0, radius, p.distanceTo(center))); if (k > 0) { ACC.scale(1 - k); ACC.add(bone, k); } };
// soft gaussian weights between bone centres (blobs)
const blobSkin = list => p => { for (const [b, c, r] of list) ACC.add(b, Math.exp(-p.distanceToSquared(c) / (r * r)) + 1e-6); };

// merge the parts: position, normal, color (linear), pbr (roughness, metalness), skinIndex, skinWeight. mat: { c, r, m } or (p, n) => { c, r, m }
function buildGeometry(parts, noise) {
  let nv = 0, ni = 0; for (const { geo } of parts) { nv += geo.attributes.position.count; ni += geo.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), pbr = new Float32Array(nv * 2);
  const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4), index = new Uint32Array(ni);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), cache = new Map(); let ov = 0, oi = 0;
  const order = [0, 1, 2, 3, 4, 5, 6, 7];
  for (const { geo, mat, skin } of parts) {
    const P = geo.attributes.position, N = geo.attributes.normal, I = geo.index;
    for (let i = 0; i < I.count; i++) index[oi + i] = I.getX(i) + ov;
    for (let i = 0; i < P.count; i++) {
      const v = ov + i; p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i);
      pos.set([p.x, p.y, p.z], v * 3); nor.set([n.x, n.y, n.z], v * 3);
      const m = typeof mat === 'function' ? mat(p, n) : mat;
      let c = cache.get(m.c); if (!c) { c = new THREE.Color(m.c); cache.set(m.c, c); }
      const k = 1 + (m.n ?? noise) * (Math.sin(p.x * 23.1 + p.y * 7.7) * Math.sin(p.z * 19.3 - p.y * 11.1) + 0.5 * Math.sin(p.x * 61 + p.z * 47 + p.y * 53));
      col[v * 3] = c.r * k; col[v * 3 + 1] = c.g * k; col[v * 3 + 2] = c.b * k; pbr[v * 2] = m.r ?? 0.7; pbr[v * 2 + 1] = m.m ?? 0;
      ACC.n = 0; if (typeof skin === 'number') ACC.add(skin, 1); else skin(p);
      order.sort((a, b) => (a < ACC.n ? ACC.w[a] : -1) > (b < ACC.n ? ACC.w[b] : -1) ? -1 : 1);
      let tot = 0; for (let k2 = 0; k2 < 4 && k2 < ACC.n; k2++) tot += ACC.w[order[k2]];
      for (let k2 = 0; k2 < 4; k2++) { const o = order[k2]; const ok = k2 < ACC.n; si[v * 4 + k2] = ok ? ACC.b[o] : 0; sw[v * 4 + k2] = ok ? ACC.w[o] / tot : 0; }
    }
    ov += P.count; oi += I.count; geo.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1)); g.computeBoundingSphere();
  return g;
}

// ---- materials -------------------------------------------------------------------------------------------------------------------------------------
let RAMP = null;
function toonRamp() {
  if (!RAMP) { RAMP = new THREE.DataTexture(new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat); RAMP.minFilter = RAMP.magFilter = THREE.NearestFilter; RAMP.generateMipmaps = false; RAMP.needsUpdate = true; }
  return RAMP;
}
function vatPatch(sh, vat) {
  sh.uniforms.uVat = { value: vat.texture }; sh.uniforms.uVatW = { value: vat.width }; sh.uniforms.uVatV = { value: vat.verts };
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
uniform highp sampler2D uVat; uniform int uVatW; uniform int uVatV; attribute vec4 aAnim;
vec4 vatTexel(int f) { int i = f * uVatV + gl_VertexID; return texelFetch(uVat, ivec2(i % uVatW, i / uVatW), 0); }
vec3 vatOct(float w) { float ex = floor((w + 0.5) / 4096.0); float ey = w - ex * 4096.0; vec2 e = vec2(ex, ey) / 4095.0 * 2.0 - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.0); n.x += n.x >= 0.0 ? -t : t; n.y += n.y >= 0.0 ? -t : t; return normalize(n); }
void vatFrames(out vec4 a, out vec4 b, out float k) { float f = aAnim.z * aAnim.y; float f0 = floor(f); k = f - f0; float f1 = mod(f0 + 1.0, aAnim.y);
  a = vatTexel(int(aAnim.x + f0)); b = vatTexel(int(aAnim.x + f1)); }`)
    .replace('#include <beginnormal_vertex>', `vec4 vatA, vatB; float vatK; vatFrames(vatA, vatB, vatK); vec3 objectNormal = normalize(mix(vatOct(vatA.w), vatOct(vatB.w), vatK));
#ifdef USE_TANGENT
vec3 objectTangent = vec3( tangent.xyz );
#endif`)
    .replace('#include <begin_vertex>', `vec4 vatA2, vatB2; float vatK2; vatFrames(vatA2, vatB2, vatK2); vec3 transformed = mix(vatA2.xyz, vatB2.xyz, vatK2);
#ifdef USE_ALPHAHASH
vPosition = vec3( position );
#endif`);
}
function rigMaterial(style, { glass = false, vat = null } = {}) {
  const toon = style === 'toon';
  const m = toon ? new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp() })
    : glass ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 })
      : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  if (glass) { m.transparent = true; m.opacity = toon ? 0.86 : 0.8; } else if (!toon) m.envMapIntensity = 0.7;
  const pbr = !toon && !glass, rim = toon ? 0 : glass ? 0.45 : style === 'stylised' ? 0.32 : 0.05;
  m.onBeforeCompile = sh => {
    if (pbr) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 pbr; varying vec2 vPbr;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vPbr;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vPbr.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vPbr.y;');
    }
    if (rim) { sh.uniforms.uRim = { value: rim }; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uRim;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uRim * diffuseColor.rgb * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);'); }
    if (vat) vatPatch(sh, vat);
  };
  m.customProgramCacheKey = () => `lens-rig:${style}:${glass}:${!!vat}`;
  return m;
}
function outlineMaterial(width) {
  const m = new THREE.MeshBasicMaterial({ color: 0x15100c, side: THREE.BackSide });
  m.onBeforeCompile = sh => { sh.uniforms.uOut = { value: width }; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uOut;').replace('#include <skinning_vertex>', '#include <skinning_vertex>\ntransformed += normalize(objectNormal) * uOut;'); };
  m.customProgramCacheKey = () => 'lens-rig-outline';
  return m;
}

// ---- keyframe clips -----------------------------------------------------------------------------------------------------------------------------------
// keys: [[time, { boneName: [rx, ry, rz], T: [x, y, z] pelvis offset, S: squash, ik: 0..1 feet on the ground, f0: [dx, lift, dz, pitch] foot offsets }], ...]
const K = (dur, keys, o = {}) => ({ dur, keys, layer: 'base', loop: false, ...o });
function compileClip(c, ix, nb) {
  if (!c.keys) return c;
  const set = new Set(); for (const [, p] of c.keys) for (const k in p) set.add(k);
  const chans = [];
  for (const k of set) {
    let base, n, dst = 0;
    if (k === 'T') { base = nb * 3; n = 3; } else if (k === 'S') { base = nb * 3 + 3; n = 1; } else if (k === 'ik') { base = nb * 3 + 4; n = 1; }
    else if (/^f\d$/.test(k)) { dst = 1; base = +k[1] * 5; n = 4; } else if (ix[k] !== undefined) { base = ix[k] * 3; n = 3; } else continue;
    for (let j = 0; j < n; j++) chans.push({ dst, idx: base + j, vals: c.keys.map(([, p]) => (p[k] === undefined ? 0 : typeof p[k] === 'number' ? p[k] : p[k][j] ?? 0)) });
  }
  return { ...c, times: c.keys.map(k => k[0]), chans, feet: set.has('ik') };
}
function sampleClip(c, t, P, F) {
  const tm = c.times, n = tm.length; let i = 0;
  if (n > 1) { if (t >= tm[n - 1]) i = n - 2; else while (i < n - 2 && t >= tm[i + 1]) i++; }
  const u = n < 2 ? 0 : clamp((t - tm[i]) / (tm[i + 1] - tm[i] || 1), 0, 1), i0 = Math.max(i - 1, 0), i2 = Math.min(i + 1, n - 1), i3 = Math.min(i + 2, n - 1);
  for (const ch of c.chans) { const v = ch.vals; (ch.dst ? F : P)[ch.idx] += n < 2 ? v[0] : cr(v[i0], v[i], v[i2], v[i3], u); }
}
// shared: a stagger away from the hit, feet stepping to catch it (works for every legged kind through pelvis T, lean bones and foot offsets)
const staggerClip = (lean, push = 0.12, legs = true) => ({ dur: 0.85, layer: 'base', feet: legs, fn(P, F, t, c) {
  const e = sstep(0, 0.12, t) * (1 - sstep(0.35, 0.85, t)), hx = c.hitX, hz = c.hitZ, T = c.nb * 3;
  P[T] -= hx * push * e; P[T + 2] -= hz * push * e; if (legs) P[T + 4] = 1;
  for (const [b, k] of lean) { const i = c.ix[b]; if (i !== undefined) { P[i * 3] -= hz * k * e; P[i * 3 + 2] += hx * k * e; } }
  for (let f = 0; f < c.nf; f++) { const d = (f % 2) * 0.14, st = sstep(0.05 + d, 0.25 + d, t) * (1 - sstep(0.5 + d * 0.5, 0.78, t));
    F[f * 5] -= hx * push * 1.8 * st; F[f * 5 + 2] -= hz * push * 1.8 * st; F[f * 5 + 1] += push * 0.6 * (bell(t, 0.05 + d, 0.25 + d) + bell(t, 0.5 + d * 0.5, 0.78)); }
} });

// ---- kinds ------------------------------------------------------------------------------------------------------------------------------------------------
// Each kind gives: bones [[name, parent, x, y, z]] (model space, metres at scale 1, facing +Z, left = +X), tips, build(B, J, ix), feet, gait, body(), clips,
// upper mask, lean (hit spring), hitboxes, size and speeds.
function outfitOf(R, o, giant, fem) {
  const of = { ...(o.outfit || {}) };
  for (const k of ['armour', 'weapon', 'helmet', 'shield', 'hair', 'beard']) if (o[k] !== undefined && of[k] === undefined) of[k] = o[k];
  if (!of.armour || of.armour === 'random') of.armour = giant ? R.pick(['none', 'none', 'light']) : R.pick(['none', 'none', 'light', 'heavy']);
  if (!of.weapon || of.weapon === 'random') of.weapon = giant ? 'club' : R.pick(['none', 'sword', 'sword', 'axe', 'staff', 'gun', 'none']);
  if (of.helmet === undefined) of.helmet = of.armour === 'heavy' ? R.chance(0.7) : R.chance(0.12);
  if (of.shield === undefined) of.shield = ['sword', 'axe'].includes(of.weapon) && of.armour !== 'none' && R.chance(0.6);
  if (!of.hair || of.hair === 'random') of.hair = giant ? R.pick(['bald', 'bald', 'short']) : R.pick(fem ? ['long', 'bun', 'short', 'long'] : ['short', 'short', 'bald', 'long']);
  if (of.beard === undefined) of.beard = !fem && R.chance(giant ? 0.2 : 0.35);
  if (of.sleeves === undefined) of.sleeves = R.chance(0.5);
  return of;
}

function humanoid(R, o, giant) {
  const toon = o.style === 'toon', styl = o.style === 'stylised', bright = toon || styl, sat = toon ? 1.35 : styl ? 1.15 : 0.9;
  const fem = !giant && R.chance(0.4);
  const bulk = giant ? R.range(1.45, 1.7) : fem ? R.range(0.85, 1.0) : R.range(0.92, 1.2);
  const headS = (toon ? 1.42 : styl ? 1.16 : 1) * (giant ? 0.8 : 1) * R.range(0.95, 1.06), hs = 0.115 * headS;
  const legF = (toon ? 0.8 : 1) * (giant ? 0.9 : 1) * R.range(0.96, 1.04), tor = (giant ? 1.15 : 1) * R.range(0.96, 1.04);
  const shW = (fem ? 0.88 : 1) * (giant ? 1.3 : 1) * (styl ? 1.06 : 1) * R.range(0.95, 1.06), hipW = fem ? 1.12 : giant ? 1.12 : 1, armF = giant ? 1.22 : toon ? 0.92 : 1;
  const b = bulk, ab = Math.sqrt(bulk) * (giant ? 1.25 : 1) * (styl ? 1.05 : 1), hb = (toon ? 1.35 : styl ? 1.15 : 1) * (giant ? 1.25 : 1);
  const ank = 0.085, hipY = ank + 0.86 * legF, thL = 0.47 * legF;
  const spY = hipY + 0.1 * tor, chY = hipY + 0.31 * tor, nkY = hipY + 0.53 * tor, hdY = nkY + (giant ? 0.05 : toon ? 0.06 : 0.085);
  const shX = 0.185 * shW * Math.sqrt(b), shY = nkY - 0.05, hx = 0.095 * hipW * Math.sqrt(b);
  const aA = giant ? 0.3 : 0.2, up = 0.29 * armF, fo = 0.255 * armF, ha = 0.17 * hb;
  const el = [shX + Math.sin(aA) * up, shY - Math.cos(aA) * up], wr = [el[0] + Math.sin(aA * 0.7) * fo, el[1] - Math.cos(aA * 0.7) * fo], tp = [wr[0] + Math.sin(aA * 0.4) * ha, wr[1] - Math.cos(aA * 0.4) * ha];
  const bones = [['root', null, 0, 0, 0], ['hips', 'root', 0, hipY, 0], ['spine', 'hips', 0, spY, 0], ['chest', 'spine', 0, chY, 0], ['neck', 'chest', 0, nkY, 0], ['head', 'neck', 0, hdY, 0.005]];
  const tips = { head: [0, hdY + 1.9 * hs, 0.005] };
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    bones.push(['clav' + s, 'chest', 0.035 * sx, shY - 0.01, 0], ['arm' + s, 'clav' + s, shX * sx, shY, 0], ['fore' + s, 'arm' + s, el[0] * sx, el[1], -0.01], ['hand' + s, 'fore' + s, wr[0] * sx, wr[1], 0],
      ['thigh' + s, 'hips', hx * sx, hipY - 0.03, 0], ['shin' + s, 'thigh' + s, hx * 1.02 * sx, hipY - 0.03 - thL, 0.012], ['foot' + s, 'shin' + s, hx * 1.05 * sx, ank, 0]);
    tips['hand' + s] = [tp[0] * sx, tp[1], 0.005]; tips['foot' + s] = [hx * 1.05 * sx, 0.02, 0.16];
  }
  const of = outfitOf(R, o, giant, fem), C = o.colors || {};
  const col = {
    skin: C.skin ?? (giant ? R.pick(PAL.giant) : R.pick(PAL.skin)), hair: C.hair ?? tint(R.pick(PAL.hair), R),
    shirt: C.shirt ?? tint(R.pick(bright ? PAL.bright : PAL.cloth), R, 0.03, 0.1, 0.1, sat), pants: C.pants ?? tint(R.pick(bright ? PAL.cloth : PAL.cloth), R, 0.03, 0.1, 0.1, sat),
    boots: C.boots ?? tint(R.pick(PAL.leather), R), belt: tint(R.pick(PAL.leather), R), armour: C.armour ?? (of.armour === 'heavy' ? R.pick(PAL.metal) : tint(R.pick(PAL.leather), R)),
    accent: C.accent ?? tint(R.pick(PAL.bright), R, 0.03, 0.1, 0.1, sat), metal: R.pick(PAL.metal), wood: tint(0x6b4a2b, R), eye: 0x1c140e,
  };
  if (giant && !C.shirt) col.shirt = col.skin;
  const heavy = of.armour === 'heavy', light = of.armour === 'light';
  const armourM = heavy ? { c: col.armour, r: 0.4, m: 0.85, n: 0.03 } : { c: col.armour, r: 0.6, m: 0, n: 0.08 };
  const lip = shade(col.skin, 0.62);
  const dims = { hipY, hs, ank, legLen: hipY - ank };

  function build(B, J, ix) {
    const { add } = B, seg = B.seg, sub = B.sub;
    const skinM = { c: col.skin, r: 0.55 }, shirtM = { c: col.shirt, r: 0.85 }, pantsM = { c: col.pants, r: 0.8 }, bootM = { c: col.boots, r: 0.55 }, hairM = { c: col.hair, r: 0.6, n: 0.12 };
    const metalM = { c: col.metal, r: 0.36, m: 0.88, n: 0.02 }, woodM = { c: col.wood, r: 0.75, n: 0.1 };
    const crotch = hipY - 0.11;
    // torso: crotch to neck, painted pants / belt / shirt; skinned up the spine, shoulders follow the arms, buttocks follow the thighs
    const torsoRings = [[crotch, 0.075 * b, 0.07 * b, 0, 0], [hipY - 0.05, 0.145 * hipW * b, 0.1 * b, 0, -0.008], [hipY + 0.03, 0.15 * hipW * b, 0.1 * b, 0, -0.004],
      [hipY + 0.15 * tor, 0.13 * b * (fem ? 0.86 : 1) * (giant ? 1.12 : 1), 0.092 * b * (giant ? 1.3 : 1), 0, giant ? 0.025 : 0], [chY - 0.02, 0.155 * shW * b, 0.1 * b, 0, 0.01],
      [chY + 0.1 * tor, 0.165 * shW * b, 0.105 * b * (fem ? 1.1 : 1), 0, 0.015], [shY - 0.005, shX - 0.01, 0.085 * b, 0, -0.005],
      [nkY - 0.005, 0.085 * shW * (giant ? 1.6 : 1), 0.065 * (giant ? 1.3 : 1), 0, -0.01], [nkY + 0.025, 0.05 * (giant ? 1.4 : 1), 0.05 * (giant ? 1.4 : 1), 0, 0]];
    let torsoSkin = chainSkin([ix.hips, ix.spine, ix.chest, ix.neck], [V(0, crotch - 0.02, 0), J.spine, J.chest, J.neck, J.head], 0.3);
    for (const s of ['L', 'R']) { torsoSkin = nearSkin(torsoSkin, ix['arm' + s], J['arm' + s], 0.11, 0.55); torsoSkin = nearSkin(torsoSkin, ix['thigh' + s], V(J['thigh' + s].x, hipY - 0.08, -0.01), 0.13, 0.6); }
    const beltY = hipY + 0.065;
    add(loft(torsoRings, { seg: seg + 4, sub, cap0: 0.6, cap1: 0.3 }), p => (p.y < beltY - 0.02 ? (giant && p.y > crotch + 0.02 && Math.abs(p.x) > 0.13 * b ? skinM : pantsM) : p.y < beltY + 0.02 ? { c: col.belt, r: 0.5 } : shirtM), torsoSkin);
    if (heavy || light) {
      const d = heavy ? 0.026 : 0.016, pr = torsoRings.slice(3, 8).map(r => [r[0], r[1] + d, r[2] + d * 1.1, r[3], r[4] + d * 0.3]);
      pr[pr.length - 1] = [nkY - 0.01, 0.1 * shW + d, 0.075 + d, 0, -0.01];
      add(loft(pr, { seg: seg + 4, sub, cap0: 0, cap1: 0.15 }), armourM, torsoSkin);
    }
    add(limb(V(0, nkY - 0.03, -0.005), V(0, hdY + 0.06, 0.005), [[0, 0.056 * (giant ? 1.6 : 1)], [1, 0.05 * (giant ? 1.4 : 1)]], { seg, sub: 2, capA: 0.3, capB: 0.3 }), skinM, chainSkin([ix.neck, ix.head], [J.neck, J.head, V(0, hdY + 0.2, 0)], 0.35, ix.chest));
    // head: lofted skull with painted hair line, brows, lips and beard; eyes, nose, ears
    const hr = toon ? [[0.05, 0.5, 0.5, 0, 0.25], [0.3, 0.8, 0.82, 0, 0.14], [0.75, 0.96, 0.96, 0, 0.06], [1.2, 0.98, 0.98, 0, 0.02], [1.62, 0.8, 0.8, 0, 0], [1.9, 0.4, 0.42, 0, -0.01]]
      : giant ? [[0.0, 0.55, 0.5, 0, 0.55], [0.25, 0.82, 0.78, 0, 0.36], [0.6, 0.88, 0.9, 0, 0.18], [0.95, 0.86, 0.95, 0, 0.12], [1.3, 0.8, 0.9, 0, 0.04], [1.62, 0.55, 0.65, 0, -0.02], [1.8, 0.25, 0.3, 0, -0.03]]
        : [[0.0, 0.4, 0.45, 0, 0.42], [0.22, 0.62, 0.68, 0, 0.3], [0.55, 0.8, 0.88, 0, 0.16], [0.95, 0.88, 0.98, 0, 0.1], [1.35, 0.86, 0.98, 0, 0.04], [1.7, 0.62, 0.76, 0, 0], [1.88, 0.32, 0.4, 0, -0.02]];
    const hz = J.head.z, hd = (y, rx, rz, ox, oz) => [hdY + y * hs, rx * hs, rz * hs, ox * hs, hz + oz * hs];
    const bald = of.hair === 'bald' || of.helmet;
    const headPaint = p => {
      const ly = (p.y - hdY) / hs, lz = (p.z - hz) / hs, ax = Math.abs(p.x) / hs;
      if (!bald && ((ly > 1.3 && lz < 0.9) || (ly > 0.62 && lz < -0.15) || (ly > 0.95 && lz < 0.35 && ax > 0.62))) return hairM;
      if (!toon && ly > 1.1 && ly < 1.22 && lz > 0.8 && ax > 0.12 && ax < 0.52) return hairM;
      if (ly > 0.34 && ly < 0.45 && lz > 0.55 && ax < (toon ? 0.2 : 0.27)) return { c: lip, r: 0.45 };
      if (of.beard && ((ly < 0.62 && lz > 0.05) || (ly < 0.95 && ax > 0.6 && lz > -0.1 && lz < 0.45))) return hairM;
      return skinM;
    };
    add(loft(hr.map(r => hd(...r)), { seg: seg + 4, sub, cap0: 0.6, cap1: 0.8 }), headPaint, ix.head);
    const ey = hdY + (toon ? 0.82 : 0.95) * hs, ex = (toon ? 0.36 : 0.33) * hs, er = (toon ? 0.24 : styl ? 0.16 : 0.13) * hs, ez = hz + (toon ? 0.82 : 0.92) * hs;
    for (const sx of [1, -1]) {
      add(ball(V(ex * sx, ey, ez), er, er, er, 10), { c: 0xf2efe8, r: 0.25 }, ix.head);
      add(ball(V(ex * sx, ey + (toon ? 0.02 * hs : 0), ez + er * 0.72), er * (toon ? 0.62 : 0.55), er * (toon ? 0.72 : 0.55), er * 0.4, 8), { c: col.eye, r: 0.15 }, ix.head);
      add(ball(V(0.9 * hs * sx, hdY + 0.92 * hs, hz + 0.05 * hs), 0.08 * hs, 0.17 * hs, 0.12 * hs, 8), skinM, ix.head);
      if (giant && !of.beard) add(limb(V(0.22 * hs * sx, hdY + 0.28 * hs, hz + 0.78 * hs), V(0.32 * hs * sx, hdY + 0.78 * hs, hz + 0.9 * hs), [[0, 0.08 * hs], [1, 0.015 * hs]], { seg: 6, sub: 2 }), { c: 0xe8e0c8, r: 0.4 }, ix.head);
    }
    if (toon) add(ball(V(0, hdY + 0.62 * hs, hz + 0.98 * hs), 0.09 * hs, 0.08 * hs, 0.08 * hs, 8), skinM, ix.head);
    else add(limb(V(0, hdY + 0.95 * hs, hz + 1.0 * hs), V(0, hdY + (giant ? 0.55 : 0.62) * hs, hz + (giant ? 1.25 : 1.18) * hs), [[0, 0.06 * hs, 0.05 * hs], [0.8, (giant ? 0.16 : 0.11) * hs, 0.1 * hs], [1, 0.08 * hs]], { seg: 8, sub: 2 }), skinM, ix.head);
    if (of.helmet) {
      const hm = 1.08;
      add(loft([[0.86, 0.95, 1.05, 0, -0.04], [1.3, 0.98, 1.1, 0, 0], [1.75, 0.7, 0.85, 0, -0.03], [2.0, 0.3, 0.4, 0, -0.04]].map(([y, rx, rz, ox, oz]) => hd(y, rx * hm, rz * hm, ox, oz)), { seg: seg + 4, sub, cap0: 0.05, cap1: 0.8 }), heavy ? metalM : armourM, ix.head);
      if (heavy) add(limb(V(0, hdY + 1.22 * hs, hz + 1.12 * hs), V(0, hdY + 0.72 * hs, hz + 1.2 * hs), [[0, 0.07 * hs, 0.04 * hs], [1, 0.05 * hs, 0.03 * hs]], { seg: 6, sub: 2 }), metalM, ix.head);
    } else if (of.hair !== 'bald') {
      add(loft([[1.02, 0.95, 0.9, 0, -0.14], [1.38, 0.94, 1.02, 0, 0.0], [1.72, 0.7, 0.84, 0, -0.03], [1.98, 0.3, 0.42, 0, -0.05]].map(r => hd(...r)), { seg: seg + 2, sub, cap0: 0, cap1: 0.8 }), hairM, ix.head);
      if (of.hair === 'long') add(limb(V(0, hdY + 1.4 * hs, hz - 0.45 * hs), V(0, hdY - 0.6 * hs, hz - 0.72 * hs), [[0, 0.8 * hs, 0.5 * hs], [0.45, 0.86 * hs, 0.42 * hs], [1, 0.6 * hs, 0.18 * hs]], { seg, sub }), hairM, ix.head);
      if (of.hair === 'bun') add(ball(V(0, hdY + 1.72 * hs, hz - 0.7 * hs), 0.38 * hs, 0.36 * hs, 0.36 * hs, 10), hairM, ix.head);
    }
    // arms
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      const S = J['arm' + s], E = J['fore' + s], W = J['hand' + s], Tp = V(...tips['hand' + s]);
      const armSkin = chainSkin([ix['clav' + s], ix['arm' + s], ix['fore' + s], ix['hand' + s]], [J['clav' + s], S, E, W, Tp], 0.22, ix.chest);
      const sleeve = giant ? skinM : shirtM;
      add(limb(S, E, [[0, 0.062 * ab], [0.15, 0.067 * ab], [0.55, 0.056 * ab], [1, 0.045 * ab]], { seg, sub }), sleeve, armSkin);
      add(limb(E, W, [[0, 0.047 * ab], [0.25, 0.051 * ab], [1, 0.034 * ab]], { seg, sub }), p => (of.sleeves && !giant && p.distanceTo(W) > 0.07 ? shirtM : skinM), armSkin);
      add(limb(W, Tp, [[0, 0.026 * hb, 0.036 * hb], [0.4, 0.027 * hb, 0.047 * hb], [0.85, 0.022 * hb, 0.042 * hb], [1, 0.016 * hb, 0.03 * hb]], { seg: 10, sub: 2 }), skinM, armSkin);
      add(limb(V(W.x, W.y - 0.025, W.z + 0.03 * hb), V(W.x - 0.012 * sx, W.y - 0.085 * hb, W.z + 0.05 * hb), [[0, 0.015 * hb], [1, 0.011 * hb]], { seg: 6, sub: 2 }), skinM, armSkin);
      if (heavy || light) {
        const pd = heavy ? 1.25 : 1;
        add(limb(V(S.x + 0.005 * sx, S.y + 0.075 * pd, S.z), V(S.x + 0.03 * sx, S.y - 0.09 * pd, S.z), [[0, 0.07 * ab * pd, 0.08 * ab * pd], [0.45, 0.095 * ab * pd, 0.1 * ab * pd], [1, 0.088 * ab * pd, 0.095 * ab * pd]], { seg, sub: 2, capA: 0.9, capB: 0 }), armourM, armSkin);
        add(limb(E.clone().lerp(W, 0.3), W.clone().lerp(Tp, -0.05), [[0, 0.056 * ab], [1, 0.046 * ab]], { seg, sub: 2, capA: 0.2, capB: 0.2 }), armourM, armSkin);
      }
    }
    // legs + boots
    for (const [s] of [['L', 1], ['R', -1]]) {
      const H0 = J['thigh' + s], Kn = J['shin' + s], A = J['foot' + s], toe = V(...tips['foot' + s]);
      const legSkin = chainSkin([ix['thigh' + s], ix['shin' + s], ix['foot' + s]], [H0, Kn, A, toe], 0.2, ix.hips), lb = b * hipW;
      add(limb(V(H0.x, H0.y + 0.03, H0.z), Kn, [[0, 0.09 * lb], [0.3, 0.085 * lb], [1, 0.058 * Math.sqrt(lb)]], { seg, sub }), giant ? (p => (p.y > H0.y - 0.12 ? pantsM : skinM)) : pantsM, legSkin);
      add(limb(Kn, A, [[0, 0.058 * Math.sqrt(lb)], [0.3, 0.06 * Math.sqrt(lb), 0.064 * Math.sqrt(lb), 0, -0.012], [1, 0.042 * Math.sqrt(lb)]], { seg, sub }), p => (giant ? skinM : p.y < ank + 0.22 ? bootM : pantsM), legSkin);
      const fw = giant ? 1.3 : toon ? 1.15 : 1;
      add(limb(V(A.x, ank - 0.03, A.z - 0.075), V(A.x, ank - 0.038, toe.z + 0.01), [[0, 0.044 * fw, 0.052], [0.35, 0.05 * fw, 0.054], [0.75, 0.048 * fw, 0.042], [1, 0.04 * fw, 0.03]], { seg, sub: 2, pow: 2.5 }), giant ? skinM : bootM, legSkin);
      if (heavy) { add(limb(Kn.clone().lerp(A, 0.15), Kn.clone().lerp(A, 0.85), [[0, 0.068 * Math.sqrt(lb), 0.07 * Math.sqrt(lb), 0, 0.006], [1, 0.054 * Math.sqrt(lb), 0.056 * Math.sqrt(lb), 0, 0.006]], { seg, sub: 2, capA: 0.2, capB: 0.2 }), armourM, legSkin);
        add(ball(V(Kn.x, Kn.y, Kn.z + 0.045), 0.05 * Math.sqrt(lb), 0.055, 0.035, 10), armourM, legSkin); }
    }
    // gear, rigid to the hands. A fist's grip axis is +Z while the arm hangs.
    const Wr = J.handR, Tr = V(...tips.handR), G = Wr.clone().lerp(Tr, 0.45), hd2 = Tr.clone().sub(Wr).normalize(), gz = (z, dx = 0, dy = 0) => V(G.x + dx, G.y + dy, G.z + z), gs = giant ? 1.4 : 1;
    if (of.weapon === 'sword') {
      add(limb(gz(-0.07), gz(0.07), [[0, 0.016], [1, 0.016]], { seg: 8, sub: 1 }), { c: col.belt, r: 0.6 }, ix.handR);
      add(ball(gz(-0.085), 0.024, 0.024, 0.024, 8), metalM, ix.handR);
      add(limb(gz(0.085, 0.09), gz(0.085, -0.09), [[0, 0.016, 0.013], [0.5, 0.02, 0.016], [1, 0.016, 0.013]], { seg: 8, sub: 1 }), metalM, ix.handR);
      add(limb(gz(0.09), gz(0.86), [[0, 0.008, 0.028], [0.86, 0.007, 0.022], [1, 0.002, 0.003]], { seg: 8, sub: 2, pow: 1.4, capA: 0, capB: 0.3 }), { c: 0xd8dde4, r: 0.18, m: 1, n: 0.01 }, ix.handR);
    } else if (of.weapon === 'axe') {
      add(limb(gz(-0.14), gz(0.62), [[0, 0.016], [1, 0.019]], { seg: 8, sub: 1 }), woodM, ix.handR);
      add(limb(gz(0.5, 0, 0.03), gz(0.55, 0, -0.17), [[0, 0.014, 0.05], [1, 0.006, 0.12]], { seg: 8, sub: 2, pow: 1.6, capA: 0.3, capB: 0.15 }), { c: 0xc4c8ce, r: 0.25, m: 1 }, ix.handR);
    } else if (of.weapon === 'club') {
      add(limb(gz(-0.12 * gs), gz(0.95 * gs), [[0, 0.024 * gs], [0.5, 0.042 * gs], [1, 0.075 * gs]], { seg: 10, sub: 2 }), woodM, ix.handR);
      for (let i = 0; i < 6; i++) { const a = i * 2.1, z = (0.62 + i * 0.055) * gs; add(ball(gz(z, Math.cos(a) * 0.06 * gs, Math.sin(a) * 0.06 * gs), 0.022 * gs, 0.022 * gs, 0.022 * gs, 6), { c: 0x8a8070, r: 0.7 }, ix.handR); }
    } else if (of.weapon === 'staff') {
      add(limb(gz(-0.75), gz(0.95), [[0, 0.015], [0.8, 0.018], [1, 0.022]], { seg: 8, sub: 2 }), woodM, ix.handR);
      add(ball(gz(1.0), 0.055, 0.055, 0.055, 12), { c: col.accent, r: 0.12, m: 0.2, n: 0 }, ix.handR);
    } else if (of.weapon === 'gun') {
      add(limb(G.clone().addScaledVector(hd2, 0.0).add(V(0, 0, 0.012)), G.clone().addScaledVector(hd2, 0.3).add(V(0, 0, 0.02)), [[0, 0.03, 0.036], [0.8, 0.025, 0.03], [1, 0.02, 0.022]], { seg: 8, sub: 2, pow: 3.2 }), { c: 0x2c2f35, r: 0.35, m: 0.8 }, ix.handR);
      add(ball(G.clone().addScaledVector(hd2, 0.31).add(V(0, 0, 0.02)), 0.014, 0.014, 0.014, 6), { c: col.accent, r: 0.2, n: 0 }, ix.handR);
    }
    if (of.shield) {
      const Ef = J.foreL, Wf = J.handL, c = Ef.clone().lerp(Wf, 0.5).add(V(0.065, 0, 0.0));
      const rimR = 0.25, sp = p => (p.distanceTo(c) > rimR * 0.82 ? metalM : p.distanceTo(c) < 0.05 ? metalM : { c: col.accent, r: 0.55 });
      add(limb(c, c.clone().add(V(0.035, 0, 0)), [[0, rimR, rimR], [1, rimR * 0.92, rimR * 0.92]], { seg: 20, sub: 1, capA: 0.06, capB: 0.12 }), sp, ix.foreL);
    }
  }

  // feet IK: knees forward, ankles flat on the ground
  const feet = ['L', 'R'].map((s, i) => ({ u: 'thigh' + s, l: 'shin' + s, e: 'foot' + s, tip: 'foot' + s, align: 'flat', pole: [0.15 * (i ? -1 : 1), 0, 1], side: i ? -1 : 1 }));
  const G = { armR: [-0.35, 0, -0.08], foreR: [-1.1, 0, 0], armL: [-0.25, 0, 0.1], foreL: [-0.9, 0, 0] };
  const GP = { armR: [-0.5, 0, -0.25], foreR: [-2.1, 0, 0], armL: [-0.6, 0, 0.25], foreL: [-2.0, 0, 0], chest: [0.05, 0, 0] };
  const AIM = { armR: [-1.52, 0, 0.06], foreR: [-0.05, 0, 0], armL: [-1.35, 0, -0.42], foreL: [-0.55, 0, 0], chest: [0, 0.2, 0], head: [0, -0.2, 0] };
  const FALL0 = { thighL: [-0.7, 0, 0.05], shinL: [1.0, 0, 0], thighR: [-0.25, 0, -0.05], shinR: [0.55, 0, 0], footL: [0.3, 0, 0], footR: [0.4, 0, 0], armL: [-1.7, 0, 0.9], armR: [-1.5, 0, -1.0], foreL: [-0.4, 0, 0], foreR: [-0.5, 0, 0], spine: [0.05, 0, 0] };
  const FALL1 = { ...FALL0, armL: [-1.9, 0, 0.75], armR: [-1.3, 0, -1.15], thighL: [-0.6, 0, 0.05], thighR: [-0.35, 0, -0.05] };
  const hy = hipY, CEL0 = { ik: 1, T: [0, -0.08, 0], armL: [-2.9, 0, 0.4], armR: [-2.9, 0, -0.4], foreL: [-0.2, 0, 0], foreR: [-0.2, 0, 0], chest: [-0.15, 0, 0], head: [-0.35, 0, 0] };
  const CEL1 = { ik: 1, T: [0, 0.05, 0], armL: [-2.3, 0, 0.8], armR: [-2.3, 0, -0.8], foreL: [-1.5, 0, 0], foreR: [-1.5, 0, 0], chest: [-0.1, 0, 0], head: [-0.3, 0, 0] };
  const DB = { handR: [1.4, 0, 0], hips: [-1.56, 0, 0], T: [0, -0.86 * hy, -0.4 * hy], spine: [-0.05, 0, 0], head: [-0.1, 0.5, 0], armL: [-0.15, 0, 1.35], armR: [-0.3, 0, -1.25], foreL: [-0.25, 0, 0], foreR: [-0.08, 0, 0], thighL: [-0.3, 0, 0.12], thighR: [-0.15, 0, -0.1], shinL: [0.5, 0, 0], shinR: [0.2, 0, 0], footL: [0.4, 0, 0], footR: [0.5, 0, 0] };
  const DF = { handR: [1.4, 0, 0], hips: [1.5, 0, 0], T: [0, -0.86 * hy, 0.42 * hy], spine: [0.05, 0, 0], head: [-0.5, 1.1, 0], armL: [0.25, 0, 1.25], armR: [0.2, 0, -1.35], foreL: [-0.3, 0, 0], foreR: [-0.05, 0, 0], thighL: [0.1, 0, 0.1], thighR: [0.05, 0, -0.08], shinL: [0.15, 0, 0], shinR: [0.25, 0, 0], footL: [0.5, 0, 0], footR: [0.4, 0, 0] };
  const BUCKLE = { ik: 1, T: [0, -0.22, 0], spine: [0.3, 0, 0], head: [0.35, 0, 0], armL: [0.2, 0, 0.25], armR: [0.2, 0, -0.25], foreL: [-0.3, 0, 0], foreR: [-0.3, 0, 0] };
  const clips = {
    swing: K(0.75, [[0, G], [0.24, { chest: [-0.05, -0.7, 0], spine: [0, -0.25, 0], head: [0, 0.6, 0], armR: [-2.3, 0.4, -0.7], foreR: [-1.2, 0, 0], armL: [-0.6, 0, 0.35], foreL: [-1.0, 0, 0] }],
      [0.36, { chest: [0.15, 0.55, 0], spine: [0.08, 0.25, 0], head: [0, -0.5, 0], armR: [-1.35, -0.7, 0.45], foreR: [-0.25, 0, 0], armL: [-0.3, 0, 0.5], foreL: [-0.6, 0, 0] }],
      [0.5, { chest: [0.2, 0.75, 0], spine: [0.1, 0.25, 0], head: [0, -0.55, 0], armR: [-0.7, -0.9, 0.5], foreR: [-0.35, 0, 0], armL: [-0.2, 0, 0.45], foreL: [-0.6, 0, 0] }], [0.75, G]], { layer: 'upper', hitAt: 0.36 }),
    punch: K(0.5, [[0, GP], [0.1, { ...GP, chest: [0.05, -0.3, 0], spine: [0, -0.1, 0] }],
      [0.2, { armR: [-1.55, 0.1, 0.12], foreR: [-0.1, 0, 0], armL: [-0.6, 0, 0.25], foreL: [-2.1, 0, 0], chest: [0.1, 0.5, 0], spine: [0.05, 0.15, 0], head: [0, -0.4, 0] }],
      [0.3, { armR: [-1.5, 0.1, 0.1], foreR: [-0.2, 0, 0], armL: [-0.6, 0, 0.25], foreL: [-2.1, 0, 0], chest: [0.1, 0.45, 0], spine: [0.05, 0.12, 0], head: [0, -0.35, 0] }], [0.5, GP]], { layer: 'upper', hitAt: 0.2 }),
    cast: K(0.95, [[0, {}], [0.3, { armL: [-1.1, 0, 0.7], foreL: [-1.5, 0, 0], armR: [-1.1, 0, -0.7], foreR: [-1.5, 0, 0], chest: [-0.18, 0, 0], head: [-0.2, 0, 0] }],
      [0.5, { armL: [-1.55, -0.35, 0.1], foreL: [-0.1, 0, 0], armR: [-1.55, 0.35, -0.1], foreR: [-0.1, 0, 0], chest: [0.15, 0, 0], head: [0.05, 0, 0] }],
      [0.72, { armL: [-1.5, -0.35, 0.12], foreL: [-0.15, 0, 0], armR: [-1.5, 0.35, -0.12], foreR: [-0.15, 0, 0], chest: [0.12, 0, 0] }], [0.95, {}]], { layer: 'upper', hitAt: 0.5 }),
    shoot: K(0.6, [[0, AIM], [0.07, { ...AIM, armR: [-1.78, 0, 0.06], foreR: [-0.3, 0, 0], chest: [-0.08, 0.22, 0] }], [0.25, AIM], [0.6, AIM]], { layer: 'upper', hitAt: 0.05 }),
    jump: K(0.4, [[0, { ik: 1 }], [0.14, { ik: 1, T: [0, -0.17, 0], spine: [0.35, 0, 0], head: [-0.25, 0, 0], armL: [0.55, 0, 0.1], armR: [0.55, 0, -0.1], foreL: [-0.4, 0, 0], foreR: [-0.4, 0, 0] }],
      [0.26, { T: [0, 0.03, 0], spine: [-0.05, 0, 0], armL: [-2.4, 0, 0.25], armR: [-2.4, 0, -0.25], foreL: [-0.2, 0, 0], foreR: [-0.2, 0, 0], footL: [0.7, 0, 0], footR: [0.7, 0, 0] }], [0.4, FALL0]], { next: 'fall' }),
    fall: K(0.9, [[0, FALL0], [0.45, FALL1], [0.9, FALL0]], { loop: true }),
    land: K(0.45, [[0, { ik: 1, T: [0, -0.04, 0], spine: [0.15, 0, 0] }], [0.08, { ik: 1, T: [0, -0.2, 0], spine: [0.4, 0, 0], head: [-0.3, 0, 0], armL: [-0.7, 0, 0.35], armR: [-0.7, 0, -0.35], foreL: [-0.5, 0, 0], foreR: [-0.5, 0, 0] }],
      [0.25, { ik: 1, T: [0, -0.08, 0], spine: [0.15, 0, 0] }], [0.45, { ik: 1 }]]),
    celebrate: K(2.0, [[0, { ik: 1 }], [0.25, CEL0], [0.5, CEL1], [0.75, CEL0], [1.0, CEL1], [1.25, CEL0], [1.5, CEL1], [2.0, { ik: 1 }]]),
    death: K(2.2, [[0, { ik: 1 }], [0.18, BUCKLE],
      [0.42, { ik: 0.4, hips: [-0.55, 0, 0], T: [0, -0.42, -0.1], spine: [0.1, 0, 0], head: [0.15, 0, 0], armL: [-0.7, 0, 0.7], armR: [-0.7, 0, -0.7], foreL: [-0.5, 0, 0], foreR: [-0.5, 0, 0], thighL: [-0.5, 0, 0], thighR: [-0.6, 0, 0], shinL: [1.0, 0, 0], shinR: [1.1, 0, 0] }],
      [0.7, { ...DB, hips: [-1.48, 0, 0], T: [0, -0.8 * hy, -0.36 * hy], spine: [-0.1, 0, 0], head: [-0.25, 0, 0], armL: [-1.1, 0, 1.2], armR: [-0.9, 0, -1.2], thighL: [-0.75, 0, 0.05], thighR: [-0.6, 0, -0.05], shinL: [1.0, 0, 0], shinR: [0.8, 0, 0] }],
      [0.88, { ...DB, hips: [-1.38, 0, 0], T: [0, -0.78 * hy, -0.38 * hy], armL: [-0.5, 0.1, 1.3], thighL: [-0.55, 0, 0.1], shinL: [0.8, 0, 0] }], [1.25, DB], [2.2, DB]], { hold: true }),
    deathFwd: K(2.2, [[0, { ik: 1 }], [0.18, BUCKLE],
      [0.45, { ik: 0.3, hips: [0.6, 0, 0], T: [0, -0.4, 0.12], spine: [0.3, 0, 0], armL: [-1.2, 0, 0.4], armR: [-1.2, 0, -0.4], thighL: [-0.4, 0, 0], thighR: [-0.5, 0, 0], shinL: [1.0, 0, 0], shinR: [1.1, 0, 0] }],
      [0.72, { ...DF, hips: [1.42, 0, 0], T: [0, -0.78 * hy, 0.4 * hy] }], [0.9, { ...DF, hips: [1.36, 0, 0], T: [0, -0.76 * hy, 0.41 * hy] }], [1.25, DF], [2.2, DF]], { hold: true }),
    stagger: staggerClip([['spine', 0.35], ['chest', 0.25], ['head', 0.3]]),
  };
  clips.attack = { none: clips.punch, sword: clips.swing, axe: clips.swing, club: clips.swing, staff: clips.cast, gun: clips.shoot }[of.weapon] || clips.punch;
  const hit = [
    ['head', 'head', 'head', [0, 0.95 * hs, 0.08 * hs], null, null, 1.02 * hs, 2],
    ['nape', 'weakPoint', 'neck', [0, 0.05, -0.065 * (giant ? 1.6 : 1)], null, null, 0.055 * (giant ? 1.5 : 1), 3, true],
    ['torso', 'torso', 'hips', [0, 0.0, 0], 'chest', [0, 0.17 * tor, 0], 0.15 * b, 1],
  ];
  for (const s of ['L', 'R']) hit.push(['upperArm' + s, 'arm', 'arm' + s, [0, 0, 0], 'fore' + s, [0, 0, 0], 0.06 * ab, 0.7], ['foreArm' + s, 'arm', 'fore' + s, [0, 0, 0], 'hand' + s, [0, 0, 0], 0.05 * ab, 0.6],
    ['thigh' + s, 'leg', 'thigh' + s, [0, 0, 0], 'shin' + s, [0, 0, 0], 0.085 * b, 0.75], ['shin' + s, 'leg', 'shin' + s, [0, 0, 0], 'foot' + s, [0, 0, 0], 0.06 * b, 0.6]);
  const upper = { spine: -0.6, chest: -1, neck: -1, head: -1, clavL: 1, armL: 1, foreL: 1, handL: 1, clavR: 1, armR: 1, foreR: 1, handR: 1 };
  const posture = giant ? { chest: [0.28, 0, 0], spine: [0.1, 0, 0], neck: [0.1, 0, 0], head: [-0.4, 0, 0], armL: [-0.1, 0, 0.08], armR: [-0.1, 0, -0.08], foreL: [-0.35, 0, 0], foreR: [-0.35, 0, 0] } : null;
  function body(P, c) {
    const ix = c.ix, ph = c.phase * TAU, m = c.wMove, r = c.wRun, cd = Math.cos(c.dir), sd = Math.sin(c.dir), cw = c.crouch, idle = 1 - m, T = c.nb * 3;
    const br = Math.sin(c.t * TAU / 4), sway = Math.sin(c.t * TAU / 8);
    A3(P, ix.chest, 0.025 * br, 0, 0); A3(P, ix.clavL, 0, 0, 0.02 * br); A3(P, ix.clavR, 0, 0, -0.02 * br);
    P[T] += 0.016 * sway * idle; A3(P, ix.hips, 0, 0, -0.03 * sway * idle); A3(P, ix.spine, 0, 0, 0.03 * sway * idle);
    A3(P, ix.head, 0.03 * br * idle, 0.22 * Math.sin(c.t * TAU / 8 + 1) * idle * (1 - cw), 0);
    const lean = (0.05 + 0.16 * r) * m;
    A3(P, ix.spine, lean * cd * 0.5 + 0.32 * cw, 0, -lean * sd * 0.6); A3(P, ix.chest, lean * cd * 0.5 + 0.1 * cw, 0, 0); A3(P, ix.head, -lean * cd * 0.8 - 0.38 * cw, 0, lean * sd * 0.4);
    const sw = Math.cos(ph), amp = m * (0.3 + 0.55 * r) * Math.max(Math.abs(cd), 0.25);
    A3(P, ix.hips, 0, -0.12 * m * sw * cd, 0); A3(P, ix.chest, 0, 0.2 * m * sw * cd, 0);
    const aR = c.armed ? 0.4 : 1, aL = c.shield ? 0.4 : 1;
    A3(P, ix.armL, amp * sw * aL - 0.45 * cw - (c.shield ? 0.25 : 0), 0, 0.06 + 0.15 * r * m);
    A3(P, ix.armR, -amp * sw * aR - (c.armed ? 0.3 : 0) - 0.45 * cw, 0, -0.06 - 0.15 * r * m);
    A3(P, ix.foreL, -(0.18 + 1.2 * r * m) - 0.25 * Math.max(0, -sw) * amp - (c.shield ? 0.9 : 0) - 0.7 * cw, 0, 0);
    A3(P, ix.foreR, -(0.18 + 1.2 * r * m) - 0.25 * Math.max(0, sw) * amp - (c.armed ? 1.0 : 0) - 0.7 * cw, 0, 0);
    P[T] += 0.022 * m * (1 - r) * Math.cos(ph - c.duty * Math.PI); P[T + 1] -= cw * 0.3 * hy;
  }
  return {
    size: giant ? 2.8 : 1, bones, tips, build, feet, body, clips, upper, posture, hit, dims, gear: of, colors: col, pelvis: 'hips', timeScale: giant ? 0.72 : 1,
    look: ['neck', 'head'], aim: ['spine', 'chest'], lean: [['spine', 0.35], ['chest', 0.4], ['neck', 0.25], ['head', 0.45], ['armL', -0.3], ['armR', -0.3]],
    gait: { mover: 'legs', walk: 1.4, run: 4.6, duty: [0.62, 0.3], lift: [0.085, 0.2], offs: [[0, [0, 0.5]]], cycle: s => (0.9 + 0.5 * s) * legF },
    armed: of.weapon !== 'none', shield: !!of.shield, height: hdY + 1.9 * hs,
  };
}

function quadruped(R, o) {
  const toon = o.style === 'toon', styl = o.style === 'stylised', sat = toon ? 1.3 : styl ? 1.12 : 0.95;
  const L = R.range(0.92, 1.1), lg = R.range(0.9, 1.08) * (toon ? 0.85 : 1), bk = R.range(0.9, 1.2), headS = (toon ? 1.35 : styl ? 1.15 : 1) * R.range(0.95, 1.05);
  const boar = R.chance(0.25), sn = (boar ? 0.85 : R.range(0.85, 1.2)) * (toon ? 0.7 : 1), earL = boar ? 0.55 : R.range(0.8, 1.25), mane = R.range(1, 1.3), stripes = !boar && R.chance(0.25);
  const C = o.colors || {}, [top, belly] = boar ? [0x4a3426, 0x6a5040] : R.pick(PAL.fur);
  const col = { body: C.body ?? tint(top, R, 0.02, 0.1, 0.08, sat), belly: C.belly ?? tint(belly, R, 0.02, 0.1, 0.06, sat), accent: C.accent ?? 0x1a1512, eye: C.eye ?? (R.chance(0.5) ? 0xd9a520 : 0x6a4020), nose: 0x141210 };
  const hy = 0.74 * lg, sy = 0.76 * lg, hx = 0.12 * bk, hzH = -0.46 * L, hzF = 0.28 * L;
  const hdY = sy + 0.33 * lg, hdZ = 0.56 * L;
  const bones = [['root', null, 0, 0, 0], ['hips', 'root', 0, hy, -0.4 * L], ['spine', 'hips', 0, hy + 0.03, -0.1 * L], ['chest', 'spine', 0, sy, 0.22 * L], ['neck', 'chest', 0, sy + 0.1, 0.38 * L],
    ['head', 'neck', 0, hdY, hdZ], ['jaw', 'head', 0, hdY - 0.045, hdZ + 0.06], ['tail1', 'hips', 0, hy + 0.04, -0.62 * L], ['tail2', 'tail1', 0, hy, -0.84 * L], ['tail3', 'tail2', 0, hy - 0.1, -1.03 * L]];
  const tips = { tail3: [0, hy - 0.22, -1.18 * L], head: [0, hdY - 0.03, hdZ + (0.1 + 0.16 * sn) * headS], jaw: [0, hdY - 0.065, hdZ + (0.1 + 0.14 * sn) * headS] };
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    bones.push(['upF' + s, 'chest', hx * sx, sy - 0.08, hzF], ['loF' + s, 'upF' + s, hx * sx, sy * 0.5, hzF - 0.06], ['pawF' + s, 'loF' + s, hx * sx, 0.075, hzF - 0.03],
      ['upH' + s, 'hips', hx * sx, hy - 0.06, hzH], ['loH' + s, 'upH' + s, hx * sx, hy * 0.55, hzH + 0.15], ['pawH' + s, 'loH' + s, hx * sx, 0.2 * lg, hzH - 0.02]);
    tips['pawF' + s] = [hx * sx, 0.02, hzF + 0.05]; tips['pawH' + s] = [hx * sx, 0.02, hzH + 0.06];
  }
  function build(B, J, ix) {
    const { add } = B, seg = B.seg, sub = B.sub, hS = headS;
    const fur = (p, n) => { if (n.y < -0.35 || (stripes && n.y > 0.2 && Math.sin(p.z * 26 + Math.abs(p.x) * 8) > 0.55)) return { c: n.y < -0.35 ? col.belly : col.accent, r: 0.9, n: 0.12 }; return { c: col.body, r: 0.9, n: 0.12 }; };
    let tSkin = chainSkin([ix.hips, ix.spine, ix.chest, ix.neck], [V(0, hy + 0.03, -0.68 * L), J.spine, J.chest, J.neck, J.head], 0.3);
    for (const s of ['L', 'R']) { tSkin = nearSkin(tSkin, ix['upH' + s], V(J['upH' + s].x, hy - 0.08, hzH), 0.15, 0.55); tSkin = nearSkin(tSkin, ix['upF' + s], V(J['upF' + s].x, sy - 0.12, hzF), 0.13, 0.5); }
    tSkin = nearSkin(tSkin, ix.tail1, J.tail1, 0.07, 0.4);
    add(loftZ([[-0.66 * L, 0.07 * bk, 0.08, 0, hy + 0.03], [-0.56 * L, 0.13 * bk, 0.15, 0, hy + 0.01], [-0.42 * L, 0.15 * bk, 0.17, 0, hy - 0.01], [-0.18 * L, 0.13 * bk, 0.15, 0, hy + 0.02],
      [0.06 * L, 0.15 * bk * (boar ? 1.15 : 1), 0.2, 0, sy - 0.03], [0.26 * L, 0.15 * bk * mane, 0.21 * mane, 0, sy - 0.01], [0.4 * L, 0.12 * bk * mane, 0.16 * mane, 0, sy + 0.05]], { seg: seg + 4, sub, cap0: 0.8, cap1: 0.4 }), fur, tSkin);
    add(limb(V(0, sy + 0.04, 0.34 * L), V(0, hdY + 0.01, hdZ + 0.02), [[0, 0.12 * bk * mane, 0.13 * mane], [1, 0.08 * hS, 0.085 * hS]], { seg, sub, capA: 0.3, capB: 0.5 }), fur, chainSkin([ix.chest, ix.neck, ix.head], [J.chest, J.neck, J.head, V(...tips.head)], 0.3));
    const z0 = hdZ - 0.06 * hS, z1 = hdZ + (0.1 + 0.16 * sn) * hS;
    add(loftZ([[z0, 0.07 * hS, 0.07 * hS, 0, hdY + 0.02], [hdZ + 0.02 * hS, 0.095 * hS, 0.09 * hS, 0, hdY + 0.02], [hdZ + 0.1 * hS, 0.08 * hS, 0.072 * hS, 0, hdY], [hdZ + (0.1 + 0.08 * sn) * hS, 0.05 * hS * (boar ? 1.2 : 1), 0.045 * hS, 0, hdY - 0.02],
      [z1, 0.036 * hS * (boar ? 1.4 : 1), 0.034 * hS * (boar ? 1.3 : 1), 0, hdY - 0.03]], { seg: seg + 2, sub, cap0: 0.8, cap1: boar ? 0.2 : 0.6 }), fur, ix.head);
    add(loftZ([[hdZ + 0.04 * hS, 0.055 * hS, 0.022 * hS, 0, hdY - 0.045], [hdZ + (0.1 + 0.13 * sn) * hS, 0.028 * hS, 0.014 * hS, 0, hdY - 0.065]], { seg: 10, sub: 2, cap0: 0.6, cap1: 0.8 }), { c: col.belly, r: 0.8 }, ix.jaw);
    add(ball(V(0, hdY - 0.022, z1 + 0.01), 0.026 * hS * (boar ? 1.5 : 1), 0.022 * hS, 0.016 * hS, 8), { c: col.nose, r: 0.25 }, ix.head);
    for (const sx of [1, -1]) {
      const er = (toon ? 0.03 : 0.017) * hS;
      add(ball(V(0.058 * hS * sx, hdY + 0.028, hdZ + 0.095 * hS), er, er, er, 8), { c: toon ? 0xf4f0e6 : col.eye, r: 0.15 }, ix.head);
      add(ball(V(0.058 * hS * sx + 0.004 * sx, hdY + 0.028, hdZ + 0.095 * hS + er * 0.75), er * 0.5, er * 0.6, er * 0.4, 6), { c: 0x0a0806, r: 0.1 }, ix.head);
      const eb = V(0.045 * hS * sx, hdY + 0.07 * hS, hdZ + 0.0), et = boar ? V(0.08 * sx * hS, hdY + 0.05 * hS, hdZ - 0.02) : V(0.065 * hS * sx, hdY + (0.07 + 0.1 * earL) * hS, hdZ - 0.03);
      add(limb(eb, et, [[0, 0.032 * hS, 0.012 * hS], [0.5, 0.026 * hS, 0.01 * hS], [1, 0.004, 0.003]], { seg: 8, sub: 2 }), fur, ix.head);
      if (boar) add(limb(V(0.03 * sx, hdY - 0.04, z1 - 0.04), V(0.055 * sx, hdY + 0.02, z1 - 0.0), [[0, 0.012], [1, 0.003]], { seg: 6, sub: 2 }), { c: 0xece4cc, r: 0.4 }, ix.jaw);
    }
    for (const s of ['L', 'R']) {
      const f = chainSkin([ix['upF' + s], ix['loF' + s], ix['pawF' + s]], [J['upF' + s], J['loF' + s], J['pawF' + s], V(...tips['pawF' + s])], 0.22, ix.chest);
      add(limb(V(J['upF' + s].x, J['upF' + s].y + 0.05, J['upF' + s].z + 0.01), J['loF' + s], [[0, 0.075 * bk, 0.085 * bk], [0.4, 0.06 * bk, 0.07 * bk], [1, 0.04]], { seg, sub }), fur, f);
      add(limb(J['loF' + s], J['pawF' + s], [[0, 0.04], [0.5, 0.032], [1, 0.03]], { seg, sub }), fur, f);
      add(limb(J['pawF' + s].clone().add(V(0, 0.01, -0.02)), V(...tips['pawF' + s]).add(V(0, 0.005, 0.01)), [[0, 0.032, 0.03], [0.6, 0.04, 0.026], [1, 0.032, 0.02]], { seg: 10, sub: 2, pow: 2.4 }), boar ? { c: 0x201812, r: 0.4 } : fur, f);
      const h = chainSkin([ix['upH' + s], ix['loH' + s], ix['pawH' + s]], [J['upH' + s], J['loH' + s], J['pawH' + s], V(...tips['pawH' + s])], 0.22, ix.hips);
      add(limb(V(J['upH' + s].x, J['upH' + s].y + 0.06, J['upH' + s].z - 0.02), J['loH' + s], [[0, 0.1 * bk, 0.115 * bk], [0.4, 0.085 * bk, 0.09 * bk], [1, 0.045]], { seg, sub }), fur, h);
      add(limb(J['loH' + s], J['pawH' + s], [[0, 0.045], [1, 0.03]], { seg, sub }), fur, h);
      add(limb(J['pawH' + s], V(...tips['pawH' + s]).add(V(0, 0.005, 0.0)), [[0, 0.03], [0.85, 0.03, 0.034], [1, 0.034, 0.024]], { seg: 10, sub: 2 }), boar ? { c: 0x201812, r: 0.4 } : fur, h);
    }
    const tr = boar ? [0.025, 0.02, 0.015, 0.006] : [0.05, 0.068, 0.062, 0.02];
    add(limb(J.tail1, J.tail2, [[0, tr[0]], [1, tr[1]]], { seg, sub }), fur, chainSkin([ix.tail1, ix.tail2, ix.tail3], [J.tail1, J.tail2, J.tail3, V(...tips.tail3)], 0.3, ix.hips));
    add(limb(J.tail2, J.tail3, [[0, tr[1]], [1, tr[2]]], { seg, sub }), fur, chainSkin([ix.tail1, ix.tail2, ix.tail3], [J.tail1, J.tail2, J.tail3, V(...tips.tail3)], 0.3, ix.hips));
    add(limb(J.tail3, V(...tips.tail3), [[0, tr[2]], [1, tr[3]]], { seg, sub }), (p, n) => (!boar && p.distanceTo(V(...tips.tail3)) < 0.06 ? { c: col.belly, r: 0.9 } : fur(p, n)), chainSkin([ix.tail1, ix.tail2, ix.tail3], [J.tail1, J.tail2, J.tail3, V(...tips.tail3)], 0.3, ix.hips));
  }
  const feet = [['F', 'L', 1], ['F', 'R', -1], ['H', 'L', 1], ['H', 'R', -1]].map(([e, s, sx]) => ({ u: (e === 'F' ? 'upF' : 'upH') + s, l: (e === 'F' ? 'loF' : 'loH') + s, e: 'paw' + e + s, tip: 'paw' + e + s, align: 'down', pole: [0, 0, e === 'F' ? -1 : 1], side: sx }));
  const legsK = (a, b) => ({ upFL: [a, 0, 0], upFR: [a, 0, 0], loFL: [0.3, 0, 0], loFR: [0.3, 0, 0], upHL: [b, 0, 0], upHR: [b, 0, 0], loHL: [-0.3, 0, 0], loHR: [-0.3, 0, 0] });
  const HOWL = { ik: 1, T: [0, -0.1, -0.05], hips: [-0.1, 0, 0], neck: [-0.75, 0, 0], head: [-0.45, 0, 0], jaw: [0.45, 0, 0] };
  const DEAD = { T: [0, -0.62 * hy, 0], hips: [0, 0, 1.5], neck: [0.1, 0, -0.3], head: [0.2, 0, 0], jaw: [0.3, 0, 0], upFL: [-0.3, 0, 0.3], upFR: [-0.5, 0, 0.2], loFL: [0.4, 0, 0], upHL: [0.3, 0, 0.3], upHR: [0.5, 0, 0.2], loHR: [-0.4, 0, 0], tail1: [-0.3, 0.3, 0] };
  const clips = {
    attack: K(0.6, [[0, { ik: 1 }], [0.18, { ik: 1, T: [0, -0.06, -0.08], neck: [-0.25, 0, 0], head: [-0.1, 0, 0], jaw: [0.5, 0, 0] }], [0.3, { ik: 1, T: [0, -0.03, 0.14], hips: [0.06, 0, 0], neck: [0.35, 0, 0], head: [-0.05, 0, 0], jaw: [0.7, 0, 0] }],
      [0.38, { ik: 1, T: [0, -0.04, 0.12], neck: [0.3, 0, 0], jaw: [0, 0, 0] }], [0.6, { ik: 1 }]], { hitAt: 0.32 }),
    swing: K(0.65, [[0, { ik: 1 }], [0.22, { ik: 1, T: [0.03, -0.02, 0.0], hips: [-0.06, 0, 0], neck: [0.1, 0, 0], f1: [-0.05, 0.32, 0.18, 0] }], [0.34, { ik: 1, T: [0, -0.05, 0.06], neck: [0.25, 0, 0], jaw: [0.4, 0, 0], f1: [0.04, 0.03, 0.3, 0] }], [0.65, { ik: 1 }]], { hitAt: 0.34 }),
    cast: K(1.3, [[0, { ik: 1 }], [0.35, HOWL], [1.05, { ...HOWL, jaw: [0.5, 0, 0] }], [1.3, { ik: 1 }]], { hitAt: 0.4 }),
    jump: K(0.45, [[0, { ik: 1 }], [0.15, { ik: 1, T: [0, -0.12, -0.05], hips: [0.1, 0, 0], neck: [0.2, 0, 0] }], [0.3, { T: [0, 0.04, 0.05], hips: [-0.22, 0, 0], ...legsK(-0.9, 0.8) }], [0.45, { hips: [-0.1, 0, 0], ...legsK(-0.6, 0.5) }]], { next: 'fall' }),
    fall: K(1, [[0, { hips: [-0.1, 0, 0], ...legsK(-0.6, 0.5) }], [0.5, { hips: [0.05, 0, 0], ...legsK(-0.3, 0.3), neck: [-0.1, 0, 0] }], [1, { hips: [-0.1, 0, 0], ...legsK(-0.6, 0.5) }]], { loop: true }),
    land: K(0.5, [[0, { ik: 1, T: [0, -0.05, 0] }], [0.1, { ik: 1, T: [0, -0.16, 0], neck: [0.2, 0, 0] }], [0.3, { ik: 1, T: [0, -0.05, 0] }], [0.5, { ik: 1 }]]),
    celebrate: K(2.2, [[0, { ik: 1 }], [0.35, HOWL], [0.8, { ...HOWL, tail1: [0.4, 0.5, 0] }], [1.0, { ik: 1, tail1: [0.4, -0.5, 0], T: [0, 0.03, 0] }], [1.2, { ik: 1, tail1: [0.4, 0.5, 0] }], [1.4, { ik: 1, tail1: [0.4, -0.5, 0], T: [0, 0.03, 0] }], [1.6, HOWL], [2.2, { ik: 1 }]]),
    death: K(1.7, [[0, { ik: 1 }], [0.25, { ik: 0.6, T: [0, -0.15, 0], hips: [0, 0, 0.3], neck: [0.3, 0, 0] }], [0.6, { ...DEAD, hips: [0, 0, 1.42] }], [0.75, { ...DEAD, hips: [0, 0, 1.36], T: [0, -0.58 * hy, 0] }], [1.1, DEAD], [1.7, DEAD]], { hold: true }),
    stagger: staggerClip([['spine', 0.15], ['chest', 0.15], ['neck', 0.3]], 0.1),
  };
  clips.punch = clips.shoot = clips.attack;
  function body(P, c) {
    const ix = c.ix, ph = c.phase * TAU, m = c.wMove, r = c.wRun, idle = 1 - m, br = Math.sin(c.t * TAU / 4), T = c.nb * 3, wag = TAU * (idle > 0.5 ? 0.75 : 0.375);
    A3(P, ix.chest, 0.02 * br - 0.08 * r * m * Math.sin(ph), 0, 0); A3(P, ix.spine, 0.1 * r * m * Math.sin(ph), 0, 0); A3(P, ix.hips, 0.04 * r * m * Math.sin(ph + 1), 0, 0);
    A3(P, ix.neck, 0.12 * m + 0.15 * r * m + 0.04 * m * Math.sin(ph * 2) + 0.3 * c.crouch, 0.25 * Math.sin(c.t * TAU / 9) * idle, 0); A3(P, ix.head, -0.08 * m - 0.1 * r * m - 0.2 * c.crouch, 0, 0);
    A3(P, ix.tail1, 0.3 * r * m - 0.1 * c.crouch, 0.3 * Math.sin(c.t * wag) * (0.4 + 0.6 * idle), 0); A3(P, ix.tail2, 0.1 * r * m, 0.2 * Math.sin(c.t * wag - 0.8) * (0.4 + 0.6 * idle), 0);
    A3(P, ix.jaw, 0.12 * r * m * (0.5 + 0.5 * Math.sin(ph * 2)), 0, 0);
    P[T + 1] -= c.crouch * 0.2 * lg;
  }
  return {
    size: 1, bones, tips, build, feet, body, clips, upper: {}, hit: [
      ['head', 'head', 'head', [0, 0.0, 0.08 * headS], null, null, 0.1 * headS, 2], ['neck', 'torso', 'neck', [0, 0, 0], 'head', [0, 0, 0], 0.1 * bk, 1.2],
      ['spine', 'weakPoint', 'spine', [0, 0.14, 0], null, null, 0.08, 2.5, true], ['torso', 'torso', 'hips', [0, 0, -0.1], 'chest', [0, -0.02, 0.06], 0.17 * bk, 1],
      ...['L', 'R'].flatMap(s => [['legF' + s, 'leg', 'upF' + s, [0, 0, 0], 'pawF' + s, [0, 0, 0], 0.05, 0.6], ['legH' + s, 'leg', 'upH' + s, [0, 0, 0], 'pawH' + s, [0, 0, 0], 0.07, 0.6]]),
      ['tail', 'tail', 'tail1', [0, 0, 0], 'tail3', [0, 0, 0], 0.05, 0.4]],
    pelvis: 'hips', look: ['neck', 'head'], aim: ['spine', 'neck'], lean: [['spine', 0.2], ['chest', 0.2], ['neck', 0.35], ['head', 0.3], ['tail1', 0.3]], colors: col, gear: { boar },
    gait: { mover: 'legs', walk: 1.3, run: 6.5, duty: [0.66, 0.26], lift: [0.08, 0.15], offs: [[0, [0.25, 0.75, 0, 0.5]], [2.3, [0, 0.5, 0.5, 0]], [4.6, [0.42, 0.52, 0, 0.1]]], cycle: s => (0.8 + 0.28 * s) * lg },
    height: hdY + 0.12 * headS + (boar ? 0 : 0.12 * earL), dims: { legLen: hy },
  };
}

function spider(R, o) {
  const toon = o.style === 'toon', styl = o.style === 'stylised', sat = toon ? 1.3 : styl ? 1.15 : 1;
  const bs = R.range(0.9, 1.12), ls = R.range(0.92, 1.15) * (toon ? 0.88 : 1), ab = R.range(0.85, 1.25) * (toon ? 1.15 : 1), pat = R.pick(['chevron', 'hourglass', 'bands', 'spots']);
  const C = o.colors || {}, [dark, acc] = R.pick(PAL.spider), col = { body: C.body ?? tint(dark, R, 0.02, 0.1, 0.05, sat), accent: C.accent ?? tint(acc, R, 0.02, 0.1, 0.06, sat), eye: C.eye ?? 0x0a0a0a };
  const by = 0.42 * bs, angs = [62, 24, -16, -52].map(a => a * Math.PI / 180);
  const bones = [['root', null, 0, 0, 0], ['body', 'root', 0, by, 0.08 * bs], ['head', 'body', 0, by + 0.01, 0.3 * bs], ['fangL', 'head', 0.045 * bs, by - 0.03, 0.4 * bs], ['fangR', 'head', -0.045 * bs, by - 0.03, 0.4 * bs], ['abdomen', 'body', 0, by + 0.05, -0.12 * bs]];
  const tips = { fangL: [0.035 * bs, by - 0.15, 0.44 * bs], fangR: [-0.035 * bs, by - 0.15, 0.44 * bs], abdomen: [0, by + 0.12, -0.12 * bs - 0.8 * ab], head: [0, by, 0.42 * bs] };
  const legDirs = [];
  for (let i = 0; i < 4; i++) for (const [s, sx] of [['L', 1], ['R', -1]]) {
    const a = angs[i], d = V(sx * Math.cos(a), 0, Math.sin(a)), c = V(sx * 0.11 * bs, by, (0.2 - i * 0.09) * bs);
    const knee = c.clone().addScaledVector(d, 0.42 * ls).add(V(0, 0.36 * ls, 0)), tip = c.clone().addScaledVector(d, 1.02 * ls); tip.y = 0.01;
    bones.push(['fem' + i + s, 'body', c.x, c.y, c.z], ['tib' + i + s, 'fem' + i + s, knee.x, knee.y, knee.z]); tips['tib' + i + s] = [tip.x, tip.y, tip.z]; legDirs.push({ i, s, sx, d });
  }
  function build(B, J, ix) {
    const { add } = B, seg = B.seg, sub = B.sub, bz = J.body.z, shell = { c: col.body, r: 0.38, n: 0.06 };
    add(loftZ([[bz - 0.16 * bs, 0.12 * bs, 0.07 * bs, 0, by], [bz - 0.02 * bs, 0.2 * bs, 0.12 * bs, 0, by + 0.012], [bz + 0.16 * bs, 0.17 * bs, 0.1 * bs, 0, by + 0.02], [bz + 0.32 * bs, 0.1 * bs, 0.07 * bs, 0, by]], { seg: seg + 2, sub, cap0: 0.6, cap1: 0.7 }),
      (p, n) => (n.y > 0.5 && Math.abs(p.x) < 0.03 * bs ? { c: col.accent, r: 0.4 } : shell), p => (p.z > bz + 0.18 * bs ? (ACC.add(ix.head, 1)) : ACC.add(ix.body, 1)));
    const az = J.abdomen.z, ay = J.abdomen.y, abPaint = (p, n) => {
      const top = n.y > 0.15, lz = (az - p.z) / ab, ax = Math.abs(p.x);
      const hit = pat === 'chevron' ? top && frac(lz * 5 + ax * 6) < 0.22 : pat === 'bands' ? frac(lz * 4.5) < 0.25 : pat === 'spots' ? top && Math.sin(lz * 22) * Math.sin(p.x * 30) > 0.6 : n.y < -0.4 && ax < 0.08 * ab * (1 - Math.abs(lz - 0.4) * 2.5) + 0.02;
      return hit ? { c: col.accent, r: 0.4 } : { c: col.body, r: 0.35, n: 0.08 };
    };
    add(loftZ([[az - 0.82 * ab, 0.07, 0.06, 0, ay + 0.06], [az - 0.68 * ab, 0.2 * ab, 0.18 * ab, 0, ay + 0.1], [az - 0.42 * ab, 0.29 * ab, 0.26 * ab, 0, ay + 0.13], [az - 0.18 * ab, 0.24 * ab, 0.22 * ab, 0, ay + 0.1], [az - 0.02, 0.09, 0.09, 0, ay + 0.02]], { seg: seg + 4, sub, cap0: 0.7, cap1: 0.5 }),
      abPaint, nearSkin(p => ACC.add(ix.abdomen, 1), ix.body, V(0, ay, az + 0.02), 0.1, 0.5));
    const hz = J.head.z, eyeM = { c: col.eye, r: 0.06, n: 0 };
    for (const sx of [1, -1]) {
      add(ball(V(0.032 * bs * sx, by + 0.06 * bs, hz + 0.1 * bs), 0.024 * bs, 0.024 * bs, 0.024 * bs, 8), eyeM, ix.head);
      add(ball(V(0.07 * bs * sx, by + 0.055 * bs, hz + 0.07 * bs), 0.015 * bs, 0.015 * bs, 0.015 * bs, 6), eyeM, ix.head);
      add(ball(V(0.05 * bs * sx, by + 0.085 * bs, hz + 0.06 * bs), 0.012 * bs, 0.012 * bs, 0.012 * bs, 6), eyeM, ix.head);
      add(ball(V(0.085 * bs * sx, by + 0.04 * bs, hz + 0.03 * bs), 0.011 * bs, 0.011 * bs, 0.011 * bs, 6), eyeM, ix.head);
      const f = sx > 0 ? 'fangL' : 'fangR';
      add(limb(J[f], V(...tips[f]), [[0, 0.03 * bs], [0.6, 0.022 * bs, 0.024 * bs, 0, 0.01], [1, 0.005]], { seg: 8, sub: 2 }), { c: col.body, r: 0.25, n: 0 }, ix[f]);
      add(limb(V(0.07 * bs * sx, by - 0.01, hz + 0.06 * bs), V(0.11 * bs * sx, by - 0.1 * bs, hz + 0.2 * bs), [[0, 0.02 * bs], [1, 0.012 * bs]], { seg: 6, sub: 2 }), shell, ix.head);
    }
    for (const { i, s } of legDirs) {
      const F = J['fem' + i + s], Kn = J['tib' + i + s], Tp = V(...tips['tib' + i + s]), sk = chainSkin([ix['fem' + i + s], ix['tib' + i + s]], [F, Kn, Tp], 0.15, ix.body);
      const band = p => (p.distanceTo(Kn) < 0.05 * ls || (p.distanceTo(Tp) < 0.32 * ls && p.distanceTo(Tp) > 0.26 * ls) ? { c: col.accent, r: 0.4 } : { c: col.body, r: 0.45, n: 0.08 });
      add(limb(F, Kn, [[0, 0.04 * bs], [0.5, 0.05 * ls], [1, 0.035 * ls]], { seg: 10, sub }), band, sk);
      add(limb(Kn, Tp, [[0, 0.036 * ls], [0.3, 0.032 * ls], [0.8, 0.018 * ls], [1, 0.006]], { seg: 10, sub }), band, sk);
    }
  }
  const feet = legDirs.map(({ i, s, sx, d }) => ({ u: 'fem' + i + s, l: 'tib' + i + s, e: null, tip: 'tib' + i + s, align: null, pole: [d.x * 0.25, 1, d.z * 0.25], side: sx }));
  // FK leg poses for airborne / dead states: raise femurs (+) and fold tibias (-) about each leg's own axis
  const legPose = (fa, ta) => { const p = {}; for (const { i, s, d } of legDirs) { p['fem' + i + s] = [-d.z * fa, 0, d.x * fa]; p['tib' + i + s] = [-d.z * ta, 0, d.x * ta]; } return p; };
  const lift2 = (l, z) => ({ f0: [0, l, z, 0], f1: [0, l, z, 0] });
  const clips = {
    attack: K(0.8, [[0, { ik: 1 }], [0.25, { ik: 1, T: [0, 0.12, -0.05], body: [-0.35, 0, 0], ...lift2(0.55, 0.15), fangL: [0, 0, 0.5], fangR: [0, 0, -0.5] }],
      [0.4, { ik: 1, T: [0, -0.05, 0.18], body: [0.2, 0, 0], ...lift2(0.05, 0.35), fangL: [0, 0, -0.25], fangR: [0, 0, 0.25] }], [0.55, { ik: 1, T: [0, -0.03, 0.12], body: [0.12, 0, 0], ...lift2(0.0, 0.3) }], [0.8, { ik: 1 }]], { hitAt: 0.4 }),
    cast: K(0.9, [[0, { ik: 1 }], [0.3, { ik: 1, T: [0, 0.1, -0.02], body: [-0.12, 0, 0], abdomen: [-0.9, 0, 0] }], [0.55, { ik: 1, T: [0, 0.08, 0], body: [-0.1, 0, 0], abdomen: [-1.1, 0, 0] }], [0.9, { ik: 1 }]], { hitAt: 0.5 }),
    jump: K(0.5, [[0, { ik: 1 }], [0.18, { ik: 1, T: [0, -0.14, 0] }], [0.32, { T: [0, 0.06, 0], ...legPose(0.2, 0.25) }], [0.5, { ...legPose(0.3, 0.1) }]], { next: 'fall' }),
    fall: K(0.8, [[0, legPose(0.3, 0.1)], [0.4, legPose(0.2, 0.2)], [0.8, legPose(0.3, 0.1)]], { loop: true }),
    land: K(0.45, [[0, { ik: 1, T: [0, -0.04, 0] }], [0.1, { ik: 1, T: [0, -0.14, 0] }], [0.3, { ik: 1, T: [0, -0.03, 0] }], [0.45, { ik: 1 }]]),
    celebrate: K(1.6, [[0, { ik: 1 }], [0.2, { ik: 1, T: [0, 0.06, 0], body: [-0.2, 0, 0], f0: [0, 0.5, 0.1, 0], f1: [0, 0.2, 0.1, 0] }], [0.4, { ik: 1, T: [0, 0.06, 0], body: [-0.2, 0, 0], f0: [0, 0.2, 0.1, 0], f1: [0, 0.5, 0.1, 0] }],
      [0.6, { ik: 1, T: [0, 0.06, 0], body: [-0.2, 0, 0], f0: [0, 0.5, 0.1, 0], f1: [0, 0.2, 0.1, 0] }], [0.8, { ik: 1, T: [0, 0.06, 0], body: [-0.2, 0, 0], f0: [0, 0.2, 0.1, 0], f1: [0, 0.5, 0.1, 0] }], [1.0, { ik: 1, T: [0, 0.06, 0], body: [-0.2, 0, 0], f0: [0, 0.5, 0.1, 0], f1: [0, 0.2, 0.1, 0] }], [1.6, { ik: 1 }]]),
    death: K(1.7, [[0, { ik: 1 }], [0.25, { ik: 0.5, T: [0, -0.1, 0], body: [0, 0, 0.5], ...legPose(0.2, -0.4) }], [0.55, { T: [0, 0.12, 0], body: [0, 0, 2.2], ...legPose(-0.2, -1.0) }],
      [0.8, { T: [0, -by + 0.1, 0], body: [0, 0, 3.1], ...legPose(-1.1, -1.3), abdomen: [-0.35, 0, 0] }], [0.95, { T: [0, -by + 0.14, 0], body: [0, 0, 3.05], ...legPose(-1.0, -1.2), abdomen: [-0.38, 0, 0] }], [1.7, { T: [0, -by + 0.1, 0], body: [0, 0, 3.14], ...legPose(-1.25, -1.45), abdomen: [-0.4, 0, 0] }]], { hold: true }),
    stagger: staggerClip([['body', 0.18], ['abdomen', 0.2]], 0.1),
  };
  // feet are listed L0, R0, L1, R1 ... so the front pair is f0 / f1
  clips.swing = clips.punch = clips.attack; clips.shoot = clips.cast;
  function body(P, c) {
    const ix = c.ix, m = c.wMove, idle = 1 - m, T = c.nb * 3;
    A3(P, ix.abdomen, 0.035 * Math.sin(c.t * TAU / 4), 0.07 * Math.sin(c.phase * TAU) * m, 0);
    A3(P, ix.fangL, 0, 0, 0.1 * Math.sin(c.t * TAU) * idle); A3(P, ix.fangR, 0, 0, -0.1 * Math.sin(c.t * TAU) * idle);
    A3(P, ix.body, 0.05 * m * Math.cos(c.dir) + 0.08 * c.crouch, 0, 0);
    P[T + 1] += -0.018 * m * Math.cos(c.phase * TAU * 2) - 0.16 * c.crouch;
  }
  const hit = [['head', 'head', 'head', [0, 0.02, 0.04], null, null, 0.12 * bs, 2], ['body', 'torso', 'body', [0, 0, -0.05], 'body', [0, 0, 0.18 * bs], 0.17 * bs, 1],
    ['abdomen', 'weakPoint', 'abdomen', [0, 0.1, -0.42 * ab], null, null, 0.26 * ab, 2.5, true]];
  for (const { i, s } of legDirs) hit.push(['leg' + i + s, 'leg', 'fem' + i + s, [0, 0, 0], 'tib' + i + s, [0, 0, 0], 0.045, 0.5]);
  return {
    size: 1, bones, tips, build, feet, body, clips, upper: {}, hit, pelvis: 'body', look: ['head'], aim: ['body'], lean: [['body', 0.25], ['abdomen', 0.3]], colors: col, gear: { pattern: pat },
    gait: { mover: 'legs', walk: 1.0, run: 3.6, duty: [0.6, 0.45], lift: [0.12, 0.2], offs: [[0, [0, 0.5, 0.5, 0, 0, 0.5, 0.5, 0]]], cycle: s => (0.55 + 0.25 * s) * ls },
    height: by + 0.25 * ab + 0.15, dims: { legLen: 0.9 * ls },
  };
}

function flyer(R, o) {
  const toon = o.style === 'toon', styl = o.style === 'stylised', sat = toon ? 1.3 : styl ? 1.15 : 1;
  const span = R.range(0.9, 1.15) * (toon ? 0.85 : 1), bl = R.range(0.9, 1.1), bat = R.chance(0.35), hS = (toon ? 1.5 : styl ? 1.3 : 1.15) * R.range(0.95, 1.05), hov = 1.9, bk = R.range(1.2, 1.45);
  const C = o.colors || {}, [main, acc] = bat ? [0x4a3a30, 0x8a6a5a] : R.pick(PAL.flyer);
  const col = { body: C.body ?? tint(main, R, 0.02, 0.1, 0.06, sat), belly: C.belly ?? tint(acc, R, 0.02, 0.1, 0.06, sat), accent: C.accent ?? shade(tint(main, R, 0.02, 0.1, 0.06, sat), 0.55), eye: C.eye ?? (bat ? 0xd02020 : 0xf0c020) };
  const tl = bat ? 0.4 : 1;
  const bones = [['root', null, 0, 0, 0], ['hips', 'root', 0, hov, 0], ['chest', 'hips', 0, hov + 0.02, 0.24 * bl], ['neck', 'chest', 0, hov + 0.07, 0.42 * bl], ['head', 'neck', 0, hov + 0.14, 0.6 * bl], ['jaw', 'head', 0, hov + 0.1, 0.65 * bl],
    ['tail1', 'hips', 0, hov - 0.01, -0.22 * bl], ['tail2', 'tail1', 0, hov - 0.03, -(0.22 + 0.28 * tl) * bl], ['tail3', 'tail2', 0, hov - 0.05, -(0.22 + 0.58 * tl) * bl]];
  const tips = { tail3: [0, hov - 0.06, -(0.22 + 0.88 * tl) * bl], head: [0, hov + 0.12, (0.6 + (bat ? 0.14 : 0.26) * hS) * bl], jaw: [0, hov + 0.06, (0.6 + (bat ? 0.12 : 0.24) * hS) * bl] };
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    bones.push(['w1' + s, 'chest', 0.1 * sx, hov + 0.08, 0.26 * bl], ['w2' + s, 'w1' + s, 0.5 * span * sx, hov + 0.13, 0.18 * bl], ['w3' + s, 'w2' + s, 0.92 * span * sx, hov + 0.14, 0.24 * bl],
      ['th' + s, 'hips', 0.1 * sx, hov - 0.08, -0.06], ['sh' + s, 'th' + s, 0.12 * sx, hov - 0.26, 0.06], ['ft' + s, 'sh' + s, 0.12 * sx, hov - 0.42, -0.04]);
    tips['w3' + s] = [1.42 * span * sx, hov + 0.05, -0.02]; tips['ft' + s] = [0.12 * sx, hov - 0.47, 0.06];
  }
  function build(B, J, ix) {
    const { add } = B, seg = B.seg, sub = B.sub, bz = 0, hide = (p, n) => (n.y < -0.4 ? { c: col.belly, r: 0.6, n: 0.06 } : { c: col.body, r: 0.55, n: 0.1 });
    const tSkin = chainSkin([ix.tail1, ix.tail2, ix.tail3], [J.tail1, J.tail2, J.tail3, V(...tips.tail3)], 0.3, ix.hips);
    add(loftZ([[bz - 0.3, 0.07 * bk, 0.07 * bk, 0, hov - 0.01], [bz - 0.14, 0.13 * bk, 0.14 * bk, 0, hov], [bz + 0.08, 0.15 * bk, 0.16 * bk, 0, hov - 0.01], [bz + 0.28 * bl, 0.13 * bk, 0.14 * bk, 0, hov + 0.03], [bz + 0.42 * bl, 0.075 * bk, 0.08 * bk, 0, hov + 0.07]], { seg: seg + 4, sub, cap0: 0.6, cap1: 0.4 }),
      hide, nearSkin(chainSkin([ix.hips, ix.chest, ix.neck], [V(0, hov, -0.3), J.chest, J.neck, J.head], 0.3), ix.tail1, J.tail1, 0.1, 0.4));
    add(limb(J.neck, J.head, [[0, 0.075 * bk], [1, 0.055 * hS]], { seg, sub, capA: 0.5, capB: 0.5 }), hide, chainSkin([ix.chest, ix.neck, ix.head], [J.chest, J.neck, J.head, V(...tips.head)], 0.3));
    const hz = J.head.z, hy = J.head.y, sn = (bat ? 0.14 : 0.26) * hS;
    add(loftZ([[hz - 0.05 * hS, 0.06 * hS, 0.06 * hS, 0, hy], [hz + 0.03 * hS, 0.075 * hS, 0.07 * hS, 0, hy], [hz + sn * 0.6, 0.05 * hS, 0.045 * hS, 0, hy - 0.015], [hz + sn, 0.03 * hS, 0.028 * hS, 0, hy - 0.02]], { seg: seg + 2, sub, cap0: 0.8, cap1: 0.5 }), hide, ix.head);
    add(loftZ([[hz + 0.02, 0.05 * hS, 0.02 * hS, 0, hy - 0.04], [hz + sn * 0.92, 0.025 * hS, 0.012 * hS, 0, hy - 0.055]], { seg: 10, sub: 2 }), { c: col.belly, r: 0.6 }, ix.jaw);
    for (const sx of [1, -1]) {
      const er = (toon ? 0.026 : 0.016) * hS;
      add(ball(V(0.048 * hS * sx, hy + 0.025 * hS, hz + 0.05 * hS), er, er * 0.8, er, 8), { c: col.eye, r: 0.2, n: 0 }, ix.head);
      if (bat) add(limb(V(0.04 * sx * hS, hy + 0.05 * hS, hz), V(0.09 * sx * hS, hy + 0.17 * hS, hz - 0.03), [[0, 0.04 * hS, 0.015 * hS], [1, 0.005]], { seg: 8, sub: 2 }), hide, ix.head);
      else add(limb(V(0.04 * sx * hS, hy + 0.05 * hS, hz - 0.02), V(0.07 * sx * hS, hy + 0.12 * hS, hz - 0.17 * hS), [[0, 0.018 * hS], [1, 0.003]], { seg: 6, sub: 2 }), { c: 0xe6dcc0, r: 0.4 }, ix.head);
      const s = sx > 0 ? 'L' : 'R', W1 = J['w1' + s], W2 = J['w2' + s], W3 = J['w3' + s], Tp = V(...tips['w3' + s]);
      const wSkin = chainSkin([ix['w1' + s], ix['w2' + s], ix['w3' + s]], [W1, W2, W3, Tp], 0.25, ix.chest);
      add(limb(W1, W2, [[0, 0.04], [1, 0.03]], { seg: 8, sub }), hide, wSkin); add(limb(W2, W3, [[0, 0.03], [1, 0.022]], { seg: 8, sub }), hide, wSkin); add(limb(W3, Tp, [[0, 0.02], [1, 0.006]], { seg: 6, sub }), hide, wSkin);
      // membrane: a thin double surface from the arm (leading edge) to a scalloped trailing edge
      const lead = [W1, W2, W3, Tp], trail = [V(0.1 * sx, hov, -0.3), V(0.45 * span * sx, hov + 0.05, -0.6), V(0.9 * span * sx, hov + 0.08, -0.46), Tp];
      const nu = Math.max(12, Math.round(18 * B.detail)), nvv = 5, pts = [];
      const along = (poly, u) => { const f = u * 3, i = Math.min(2, Math.floor(f)); return poly[i].clone().lerp(poly[i + 1], f - i); };
      for (let i = 0; i <= nu; i++) { const u = i / nu, a = along(lead, u), t = along(trail, u).lerp(a, 0.22 * Math.abs(Math.sin(Math.PI * u * 3)) * (1 - u * 0.5));
        for (let j = 0; j <= nvv; j++) { const v = j / nvv; pts.push(a.clone().lerp(t, v).add(V(0, -0.035 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u), 0))); } }
      const pos = [], idx = [], th = 0.006, row = nvv + 1;
      for (const sd of [1, -1]) { const base = pos.length / 3; for (const p of pts) pos.push(p.x, p.y + th * sd, p.z);
        for (let i = 0; i < nu; i++) for (let j = 0; j < nvv; j++) { const a = base + i * row + j, b = a + row, c = a + 1, d = b + 1;
          if (sd * sx > 0) idx.push(a, b, c, c, b, d); else idx.push(a, c, b, c, d, b); } }
      const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setIndex(idx); mg.computeVertexNormals();
      add(mg, p => ({ c: col.accent, r: 0.7, n: 0.05 + 0.15 * Math.max(0, Math.sin(p.x * 40)) }), wSkin);
      const lSkin = chainSkin([ix['th' + s], ix['sh' + s], ix['ft' + s]], [J['th' + s], J['sh' + s], J['ft' + s], V(...tips['ft' + s])], 0.2, ix.hips);
      add(limb(J['th' + s], J['sh' + s], [[0, 0.07], [0.4, 0.06], [1, 0.032]], { seg: 8, sub }), hide, lSkin); add(limb(J['sh' + s], J['ft' + s], [[0, 0.028], [1, 0.02]], { seg: 8, sub }), hide, lSkin);
      for (const dx of [-0.025, 0, 0.025]) add(limb(J['ft' + s], V(J['ft' + s].x + dx, J['ft' + s].y - 0.05, J['ft' + s].z + 0.1), [[0, 0.012], [1, 0.002]], { seg: 5, sub: 2 }), { c: 0x221a14, r: 0.4 }, lSkin);
    }
    const tr = bat ? [0.05, 0.03, 0.02, 0.008] : [0.06, 0.045, 0.03, 0.012];
    add(limb(J.tail1, J.tail2, [[0, tr[0]], [1, tr[1]]], { seg: 8, sub }), hide, tSkin); add(limb(J.tail2, J.tail3, [[0, tr[1]], [1, tr[2]]], { seg: 8, sub }), hide, tSkin);
    add(limb(J.tail3, V(...tips.tail3), [[0, tr[2]], [1, tr[3]]], { seg: 8, sub }), hide, tSkin);
    if (!bat) { const tp = V(...tips.tail3); add(limb(tp.clone().add(V(0, 0, 0.05)), tp.clone().add(V(0, 0, -0.12)), [[0, 0.01, 0.004], [0.4, 0.07, 0.01], [1, 0.005, 0.003]], { seg: 6, sub: 2, pow: 1.5 }), { c: col.accent, r: 0.5 }, ix.tail3); }
  }
  const W = (s, a, b, c2, d2 = 0) => ({ ['w1' + s]: [0, d2, a], ['w2' + s]: [0, -d2, b], ['w3' + s]: [0, 0, c2] });
  const wings = (a, b, c2, d2) => ({ ...W('L', a, b, c2, d2), ...W('R', -a, -b, -c2, -d2) });
  const DEAD = { S: 1, T: [0, -hov + 0.14, 0.1], hips: [0.1, 0, 0.22], neck: [0.3, 0.55, 0], head: [0.15, 0.25, 0], jaw: [0.35, 0, 0], ...wings(-0.12, -0.06, 0.05, 0.25), thL: [0.9, 0, 0], thR: [0.7, 0, 0], tail1: [0, 0.4, 0], tail2: [0, 0.3, 0] };
  const clips = {
    jump: K(0.7, [[0, {}], [0.3, { T: [0, 0.3, 0], hips: [-0.35, 0, 0] }], [0.7, {}]]),
    fall: K(0.8, [[0, { S: 0.7, hips: [0.8, 0, 0], ...wings(0.35, -0.7, -0.3, 0.7), thL: [0.8, 0, 0], thR: [0.8, 0, 0] }], [0.8, { S: 0.7, hips: [0.8, 0, 0], ...wings(0.3, -0.75, -0.3, 0.75), thL: [0.8, 0, 0], thR: [0.8, 0, 0] }]], { loop: true }),
    land: K(1.8, [[0, {}], [0.6, { S: 0.85, T: [0, -hov + 0.62, 0], hips: [-0.15, 0, 0], ...wings(0.9, -0.5, -0.2, 0.3), thL: [-0.25, 0, 0], thR: [-0.25, 0, 0], shL: [0.35, 0, 0], shR: [0.35, 0, 0] }],
      [1.3, { S: 0.85, T: [0, -hov + 0.62, 0], hips: [-0.12, 0, 0], ...wings(0.85, -0.55, -0.2, 0.3), thL: [-0.25, 0, 0], thR: [-0.25, 0, 0], shL: [0.35, 0, 0], shR: [0.35, 0, 0], neck: [-0.2, 0, 0] }], [1.8, {}]]),
    attack: K(0.8, [[0, {}], [0.25, { hips: [-0.5, 0, 0], T: [0, 0.15, -0.1], thL: [-1.2, 0, 0], thR: [-1.2, 0, 0], shL: [-0.4, 0, 0], shR: [-0.4, 0, 0], neck: [0.3, 0, 0] }],
      [0.45, { hips: [0.25, 0, 0], T: [0, -0.25, 0.35], thL: [-1.5, 0, 0], thR: [-1.5, 0, 0], jaw: [0.55, 0, 0], neck: [0.2, 0, 0] }], [0.8, {}]], { hitAt: 0.45 }),
    swing: K(0.75, [[0, {}], [0.25, { hips: [0, 0.5, 0], tail1: [0, -0.6, 0], tail2: [0, -0.5, 0] }], [0.42, { hips: [0, -0.4, 0], tail1: [0, 0.9, 0], tail2: [0, 0.7, 0], tail3: [0, 0.5, 0] }], [0.75, {}]], { hitAt: 0.42 }),
    cast: K(1.1, [[0, {}], [0.3, { chest: [-0.2, 0, 0], neck: [-0.25, 0, 0], head: [-0.1, 0, 0], jaw: [0.2, 0, 0] }], [0.45, { chest: [0.05, 0, 0], neck: [-0.05, 0, 0], head: [0.15, 0, 0], jaw: [0.65, 0, 0] }],
      [0.85, { chest: [0.05, 0, 0], neck: [-0.05, 0, 0], head: [0.15, 0, 0], jaw: [0.6, 0, 0] }], [1.1, {}]], { hitAt: 0.45 }),
    celebrate: K(1.7, [[0, {}], [0.2, { T: [0, 0.2, 0] }], [0.7, { T: [0, 0.3, 0], hips: [0, 0, TAU * 0.5] }], [1.1, { T: [0, 0.1, 0], hips: [0, 0, TAU] }], [1.35, { jaw: [0.6, 0, 0], neck: [-0.4, 0, 0], hips: [0, 0, TAU] }], [1.7, { hips: [0, 0, TAU] }]]),
    death: K(1.9, [[0, {}], [0.15, { S: 0.8, hips: [0.2, 0, 0.5], ...wings(0.2, 0.3, 0.2, 0.3) }], [0.45, { S: 1, T: [0, -0.25 * hov, 0.05], hips: [0.3, 0, 0.6], ...wings(0.1, 0.4, 0.3, 0.5) }], [0.75, { ...DEAD, hips: [0.15, 0, 0.3] }],
      [0.9, { ...DEAD, T: [0, -hov + 0.19, 0.1] }], [1.3, DEAD], [1.9, DEAD]], { hold: true }),
    stagger: staggerClip([['hips', 0.4], ['chest', 0.3], ['neck', 0.3]], 0.25, false),
  };
  clips.punch = clips.attack; clips.shoot = clips.cast;
  function body(P, c) { // forward flight pitches the nose down, strafing banks, legs trail; the wing flap is in overlay
    const ix = c.ix, m = c.wMove, fw = m * Math.cos(c.dir), sd = m * Math.sin(c.dir), T = c.nb * 3;
    A3(P, ix.hips, 0.35 * fw * (0.6 + 0.4 * c.wRun), 0, -0.45 * sd); A3(P, ix.neck, -0.25 * fw, 0, 0); A3(P, ix.head, -0.1 * fw, 0, 0);
    A3(P, ix.thL, 0.25 + 0.9 * fw, 0, 0.05); A3(P, ix.thR, 0.25 + 0.9 * fw, 0, -0.05); A3(P, ix.shL, -0.3 + 0.3 * fw, 0, 0); A3(P, ix.shR, -0.3 + 0.3 * fw, 0, 0);
    A3(P, ix.tail1, -0.15 * fw, 0.18 * Math.sin(c.t * TAU / 4), 0); A3(P, ix.tail2, 0, 0.15 * Math.sin(c.t * TAU / 4 - 0.7), 0); A3(P, ix.tail3, 0, 0.12 * Math.sin(c.t * TAU / 4 - 1.4), 0);
    P[T + 1] -= 0.55 * c.crouch;
  }
  function overlay(P, c) { // wings flap on every clip; channel S folds them (0 flaps, 1 still)
    const ix = c.ix, k = 1 - clamp(P[c.nb * 3 + 3], 0, 1), f = c.flap * TAU, A = lerp(0.5, 0.85, c.wRun) * k, sF = Math.sin(f), T = c.nb * 3;
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      A3(P, ix['w1' + s], 0.05 * sF * k, -0.15 * sx * (1 - sF) * k, sx * (0.12 * k + A * sF));
      A3(P, ix['w2' + s], 0, 0.2 * sx * (1 - sF) * k, sx * 0.55 * A * Math.sin(f - 0.7));
      A3(P, ix['w3' + s], 0, 0, sx * 0.4 * A * Math.sin(f - 1.3));
    }
    P[T + 1] -= 0.08 * Math.sin(f + 0.9) * k; P[T + 3] = 0;
  }
  const hit = [['head', 'head', 'head', [0, -0.01, 0.1 * hS], null, null, 0.085 * hS, 2], ['body', 'torso', 'hips', [0, 0, -0.18], 'chest', [0, 0.02, 0.12], 0.15, 1],
    ['belly', 'weakPoint', 'hips', [0, -0.12, 0.05], null, null, 0.08, 2.5, true], ['neck', 'torso', 'neck', [0, 0, 0], 'head', [0, 0, 0], 0.06, 1.2],
    ...['L', 'R'].flatMap(s => [['wing' + s, 'wing', 'w1' + s, [0, 0, 0], 'w3' + s, [0, 0, 0], 0.12, 0.5], ['wingTip' + s, 'wing', 'w3' + s, [0, 0, -0.1], null, null, 0.18, 0.4]]),
    ['tail', 'tail', 'tail1', [0, 0, 0], 'tail3', [0, 0, 0], 0.05, 0.5]];
  return {
    size: 1, bones, tips, build, feet: [], body, overlay, clips, upper: {}, hit, pelvis: 'hips', look: ['neck', 'head'], aim: ['chest', 'neck'], lean: [['hips', 0.35], ['chest', 0.25], ['neck', 0.3]],
    colors: col, gear: { bat }, gait: { mover: 'fly', walk: 3, run: 9, duty: [0.5, 0.5], lift: [0, 0], offs: [[0, []]], cycle: s => 1 + 0.4 * s, flapHz: [2.3, 3.1] },
    height: hov + 0.25, dims: { legLen: 0.5 },
  };
}

function slime(R, o) {
  const toon = o.style === 'toon', styl = o.style === 'stylised', sat = toon ? 1.25 : styl ? 1.1 : 0.95;
  const w = R.range(0.9, 1.2), h = R.range(0.85, 1.15) * (toon ? 0.95 : 1), C = o.colors || {};
  const base = C.body ?? tint(R.pick(PAL.slime), R, 0.03, 0.1, 0.08, sat), col = { body: base, belly: C.belly ?? shade(base, 0.6), accent: C.accent ?? shade(base, 1.5), eye: C.eye ?? 0x101418 };
  const bones = [['root', null, 0, 0, 0], ['base', 'root', 0, 0.0, 0], ['body', 'base', 0, 0.24 * h, 0], ['top', 'body', 0, 0.48 * h, 0], ['lobeF', 'base', 0, 0.1, 0.3 * w], ['lobeB', 'base', 0, 0.1, -0.3 * w], ['lobeL', 'base', 0.3 * w, 0.1, 0], ['lobeR', 'base', -0.3 * w, 0.1, 0]];
  const tips = { top: [0, 0.66 * h, 0], body: [0, 0.48 * h, 0] };
  function build(B, J, ix) {
    const { add } = B, seg = B.seg + 6, sub = B.sub;
    const sk = blobSkin([[ix.base, V(0, 0.05, 0), 0.26 * w], [ix.body, V(0, 0.27 * h, 0), 0.25 * w], [ix.top, V(0, 0.52 * h, 0), 0.2 * w],
      [ix.lobeF, V(0, 0.12, 0.38 * w), 0.2 * w], [ix.lobeB, V(0, 0.12, -0.38 * w), 0.2 * w], [ix.lobeL, V(0.38 * w, 0.12, 0), 0.2 * w], [ix.lobeR, V(-0.38 * w, 0.12, 0), 0.2 * w]]);
    add(loft([[0.0, 0.4 * w, 0.4 * w], [0.06, 0.5 * w, 0.5 * w], [0.18 * h, 0.53 * w, 0.53 * w], [0.34 * h, 0.45 * w, 0.45 * w], [0.5 * h, 0.3 * w, 0.3 * w], [0.6 * h, 0.13 * w, 0.13 * w, 0, -0.02]].map(r => [r[0] + 0.024 * w, ...r.slice(1)]), { seg, sub: sub + 1, cap0: 0.06, cap1: 0.8 }),
      (p, n) => ({ c: n.y < -0.5 ? col.belly : p.y > 0.5 * h ? col.accent : col.body, r: 0.15, n: 0.03 }), sk, 'glass');
    const ey = 0.33 * h, ex = 0.15 * w, ez = Math.sqrt(Math.max(0.01, (0.47 * w) ** 2 - ex * ex)) - 0.015, er = (toon ? 0.095 : 0.075) * w;
    for (const sx of [1, -1]) { add(ball(V(ex * sx, ey, ez), er, er * 1.1, er * 0.7, 10), { c: 0xf6f4ee, r: 0.2 }, sk); add(ball(V(ex * sx * 0.95, ey - 0.005, ez + er * 0.55), er * 0.55, er * 0.65, er * 0.3, 8), { c: col.eye, r: 0.1 }, sk); }
    add(ball(V(0, 0.2 * h, 0.5 * w - 0.02), 0.06 * w, 0.025 * w, 0.02, 8), { c: 0x301018, r: 0.4 }, sk);
    add(ball(V(0, 0.3 * h, -0.06), 0.1 * w, 0.1 * w, 0.1 * w, 12), { c: col.accent, r: 0.3, n: 0 }, sk);
  }
  const clips = {
    jump: K(0.5, [[0, {}], [0.2, { S: -0.35 }], [0.34, { S: 0.35 }], [0.5, { S: 0.2 }]], { next: 'fall' }),
    fall: K(0.8, [[0, { S: 0.2 }], [0.4, { S: 0.15, lobeL: [0, 0, 0.2], lobeR: [0, 0, -0.2] }], [0.8, { S: 0.2 }]], { loop: true }),
    land: K(0.6, [[0, { S: 0 }], [0.06, { S: -0.4 }], [0.2, { S: 0.15 }], [0.32, { S: -0.08 }], [0.45, { S: 0.03 }], [0.6, {}]]),
    attack: K(0.8, [[0, {}], [0.2, { S: -0.3 }], [0.38, { S: 0.3, T: [0, 0.3, 0.1], body: [-0.2, 0, 0] }], [0.5, { S: -0.55, T: [0, 0, 0.2] }], [0.62, { S: 0.12, T: [0, 0, 0.15] }], [0.8, {}]], { hitAt: 0.5 }),
    cast: K(0.8, [[0, {}], [0.25, { S: -0.15, body: [-0.25, 0, 0], top: [-0.2, 0, 0] }], [0.4, { S: 0.1, body: [0.35, 0, 0], top: [0.3, 0, 0] }], [0.8, {}]], { hitAt: 0.4 }),
    celebrate: K(1.6, [[0, {}], [0.2, { S: -0.25 }], [0.4, { S: 0.25, T: [0, 0.3, 0], base: [0, 0.5, 0] }], [0.6, { S: -0.2, base: [0, -0.5, 0] }], [0.8, { S: 0.25, T: [0, 0.3, 0], base: [0, 0.5, 0] }], [1.0, { S: -0.2 }], [1.3, { S: 0.05 }], [1.6, {}]]),
    death: K(1.6, [[0, {}], [0.3, { S: 0.15 }], [1.0, { S: -0.68, body: [0.3, 0, 0] }], [1.6, { S: -0.72, body: [0.35, 0, 0] }]], { hold: true }),
    stagger: staggerClip([['body', 0.35], ['top', 0.3]], 0.15, false),
  };
  clips.swing = clips.punch = clips.attack; clips.shoot = clips.cast;
  function body(P, c) {
    const ix = c.ix, m = c.wMove, T = c.nb * 3, idle = 1 - m;
    P[T + 3] += 0.035 * Math.sin(c.t * TAU / 2) * idle - 0.3 * c.crouch;
    A3(P, ix.top, 0.05 * Math.sin(c.t * TAU / 2.667), 0, 0.05 * Math.sin(c.t * TAU / 4)); A3(P, ix.lobeL, 0, 0, 0.08 * Math.sin(c.t * TAU / 2.667)); A3(P, ix.lobeR, 0, 0, -0.08 * Math.sin(c.t * TAU / 2.667 + 1));
  }
  return {
    size: 1, bones, tips, build, feet: [], body, clips, upper: {}, pelvis: 'base', squash: 'base', look: ['body'], aim: ['body'], lean: [['body', 0.3], ['top', 0.35]], hitSquash: 0.4,
    hit: [['body', 'torso', 'body', [0, 0, 0], null, null, 0.45 * w, 1], ['core', 'weakPoint', 'body', [0, 0.06 * h, -0.06], null, null, 0.1 * w, 3, true]],
    colors: col, gear: {}, conform: true,
    gait: { mover: 'hop', walk: 0.9, run: 2.8, duty: [0.45, 0.35], lift: [0.12, 0.28], offs: [[0, []]], cycle: s => 0.55 + 0.3 * s },
    height: 0.66 * h, dims: { legLen: 0.3 },
  };
}
const KINDS = { humanoid: (R, o) => humanoid(R, o, false), giant: (R, o) => humanoid(R, o, true), quadruped, spider, flyer, slime };

// ---- the rig -------------------------------------------------------------------------------------------------------------------------------------------
export function createRig(opts = {}) {
  const o = { kind: 'humanoid', style: 'realistic', variant: 1, scale: 1, heightAt: null, snap: true, shadows: true, detail: 1, outline: true, staggerAt: 0.65, ...opts };
  if (!KINDS[o.kind]) throw new Error(`createRig: unknown kind '${o.kind}' (${RIG_KINDS.join(', ')})`);
  if (!['realistic', 'stylised', 'toon'].includes(o.style)) o.style = 'realistic';
  const R = makeRng(`${o.kind}:${o.variant}`), Kd = KINDS[o.kind](R, o), size = Kd.size * o.scale;

  // skeleton (rest rotations are identity: every bone's local axes are the model's, so clips read the same on every kind)
  const bones = [], byName = {}, rest = [];
  for (const [name, parent, x, y, z] of Kd.bones) {
    const b = new THREE.Bone(); b.name = name; const wp = V(x, y, z);
    if (parent) { b.position.copy(wp).sub(rest[bones.indexOf(byName[parent])]); byName[parent].add(b); } else b.position.copy(wp);
    byName[name] = b; bones.push(b); rest.push(wp);
  }
  const ix = {}, J = {}; bones.forEach((b, i) => { ix[b.name] = i; J[b.name] = rest[i]; });
  const restLocal = bones.map(b => b.position.clone()), nb = bones.length;

  // mesh
  const detail = clamp(o.detail, 0.3, 2), parts = { main: [], glass: [] };
  const Bld = { detail, seg: Math.max(6, Math.round(12 * detail)), sub: Math.max(2, Math.round(3 * detail)), add: (geo, mat, skin, group = 'main') => parts[group].push({ geo, mat, skin }) };
  Kd.build(Bld, J, ix);
  const root = new THREE.Group(); root.name = `lens-rig-${o.kind}`; root.add(bones[0]); root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones), meshes = [], noise = o.style === 'realistic' ? 0.06 : o.style === 'stylised' ? 0.035 : 0.015;
  const geos = [], mats = [];
  for (const g of ['main', 'glass']) {
    if (!parts[g].length) continue;
    const geo = buildGeometry(parts[g], noise), mat = rigMaterial(o.style, { glass: g === 'glass' }), mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.castShadow = o.shadows; mesh.receiveShadow = o.shadows; mesh.frustumCulled = false; root.add(mesh); mesh.bind(skeleton); meshes.push(mesh); geos.push(geo); mats.push(mat);
    if (o.style === 'toon' && o.outline && g === 'main') { const om = outlineMaterial(0.008), ol = new THREE.SkinnedMesh(geo, om); ol.frustumCulled = false; root.add(ol); ol.bind(skeleton, mesh.bindMatrix); mats.push(om); }
  }
  root.scale.setScalar(size);
  if (o.position) Array.isArray(o.position) ? root.position.set(o.position[0] || 0, o.position[1] || 0, o.position[2] || 0) : root.position.copy(o.position);
  root.rotation.y = o.heading || 0;
  if (o.scene) o.scene.add(root);

  // clips
  const clips = {}; for (const k in Kd.clips) clips[k] = compileClip(Kd.clips[k], ix, nb);
  const NP = nb * 3 + 5, T0 = nb * 3, nf = Kd.feet.length;
  const P = new Float32Array(NP), Ptmp = new Float32Array(NP), U = new Float32Array(NP), Utmp = new Float32Array(NP);
  const F = new Float32Array(Math.max(1, nf) * 5), Ftmp = new Float32Array(Math.max(1, nf) * 5);
  const upperMask = new Float32Array(nb); for (const k in Kd.upper) if (ix[k] !== undefined) upperMask[ix[k]] = Kd.upper[k];
  const posture = Kd.posture ? compileClip(K(1, [[0, Kd.posture]]), ix, nb) : null;
  const legs = Kd.feet.map(f => {
    const end = f.e ? J[f.e] : V(...Kd.tips[f.tip]), tip = V(...Kd.tips[f.tip]), contact = V(tip.x, 0, tip.z);
    return { ...f, U: bones[ix[f.u]], L: bones[ix[f.l]], E: f.e ? bones[ix[f.e]] : null, tipLocal: f.e ? tip.clone().sub(J[f.e]) : tip.clone().sub(J[f.l]),
      contact, endOffset: end.clone().sub(contact), poleV: V(...f.pole).normalize(), fkU: new THREE.Quaternion(), fkL: new THREE.Quaternion(), fkE: new THREE.Quaternion(),
      st: { locked: false, wx: 0, wz: 0, px: NaN, pz: NaN, step: -1, sx: 0, sz: 0, q: new THREE.Quaternion() }, target: V(), pitch: 0, slopeQ: new THREE.Quaternion() };
  });
  const legLen = Kd.dims.legLen;
  const hitboxes = Kd.hit.map(([name, part, bone, a, endBone, b, radius, multiplier, weak]) => ({
    name, part, shape: endBone ? 'capsule' : 'sphere', bone: bones[ix[bone]], a: V(...a), endBone: endBone ? bones[ix[endBone]] : null, b: b ? V(...b) : null,
    start: V(), end: V(), center: V(), radius: radius * size, multiplier, weakPoint: !!weak }));
  // ground contact samples: a few hundred real vertices skinned on the CPU, so bodies settle exactly on the ground whatever the pose (legs skipped while alive: IK owns them)
  const legBones = new Set(Kd.feet.flatMap(f => [f.u, f.l, f.e].filter(Boolean).map(n => ix[n]))), samples = [];
  const cell = Kd.height * 0.05;
  for (const g of geos) { // one vertex per 5%-of-height cell (any shape is covered to millimetres), plus the two farthest from each bone (weapon and tail tips)
    const P0 = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, cells = new Map(), far = new Map();
    const add = i => samples.push({ x: P0.getX(i), y: P0.getY(i), z: P0.getZ(i), b: [SI.getX(i), SI.getY(i), SI.getZ(i), SI.getW(i)].map(k => k * 16), w: [SW.getX(i), SW.getY(i), SW.getZ(i), SW.getW(i)], leg: legBones.has(SI.getX(i)) });
    for (let i = 0; i < P0.count; i++) {
      const key = `${Math.floor(P0.getX(i) / cell)},${Math.floor(P0.getY(i) / cell)},${Math.floor(P0.getZ(i) / cell)}`;
      const bi = SI.getX(i), d = rest[bi].distanceToSquared(_v.fromBufferAttribute(P0, i)), f = far.get(bi) || [[-1, -1], [-1, -1]], c = cells.get(key);
      if (!c || d > c[0]) cells.set(key, [d, i]);   // the outermost vertex of the cell: armour over skin
      if (d > f[0][0]) { f[1] = f[0]; f[0] = [d, i]; } else if (d > f[1][0]) f[1] = [d, i]; far.set(bi, f);
    }
    for (const [, i] of cells.values()) add(i);
    for (const f of far.values()) for (const [, i] of f) if (i >= 0) add(i);
  }

  // state
  const mv = { speed: 0, target: 0, dir: 0, dirWorld: null, phase: 0, off: [...Kd.gait.offs[0][1]], crouch: false, crouchW: 0, flap: 0, drop: 0 };
  const base = [{ name: 'move', t: 0, w: 1, wt: 1, rate: 5, speed: 1 }], upper = [];
  const spring = { x: 0, z: 0, vx: 0, vz: 0 }, look = { target: null, w: 0, aim: null, aw: 0 };
  const ctx = { ix, nb, nf, phase: 0, sn: 0, wRun: 0, wMove: 0, dir: 0, crouch: 0, t: 0, duty: 0.6, armed: Kd.armed, shield: Kd.shield, flap: 0, hitX: 0, hitZ: 1 };
  const vel = { prev: V(NaN), v: 0 };
  let time = 0, alive = true, deathT = -1, deathClip = null;
  const eul = new THREE.Euler(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion(), rootQ = new THREE.Quaternion();
  const vA = V(), vB = V(), vC = V(), vT = V(), vK = V(), vD = V(), vN = V(), vP = V(), v1 = V(), v2 = V(), vR = V(), vS = V();
  const gWalk = Kd.gait.walk * Math.sqrt(size), gRun = Kd.gait.run * Math.sqrt(size);
  const pelvis = bones[ix[Kd.pelvis]], pelvisRest = restLocal[ix[Kd.pelvis]], squashBone = Kd.squash ? bones[ix[Kd.squash]] : null;
  const groundAt = (x, z, fallback) => (o.heightAt ? o.heightAt(x, z) : fallback);

  const MOVE = { idle: [0, 0], walk: [1, 0], run: [2, 0], strafe: [1, Math.PI / 2] };
  function play(name, { fade = 0.2, loop, speed = 1 } = {}) {
    if (name === 'hit') { api.hit(null, 0.5); return 0.4; }
    if (name === 'death') { api.die(); return deathClip ? deathClip.dur : 1.5; }
    if (name === 'crouch') { mv.crouch = true; return 0; }
    if (MOVE[name]) { const [g, d] = MOVE[name]; mv.crouch = false; mv.target = g === 0 ? 0 : g === 1 ? gWalk : gRun; mv.dir = d; mv.dirWorld = null; toMove(fade); return 0; }
    const c = clips[name]; if (!c) return 0;
    const list = c.layer === 'upper' ? upper : base;
    for (const e of list) { e.wt = 0; e.rate = 1 / Math.max(fade, 1e-3); }
    list.push({ name, clip: c, t: 0, w: 0, wt: 1, rate: 1 / Math.max(fade, 1e-3), speed, loop: loop ?? c.loop });
    if (list.length > 4) list.splice(0, list.length - 4);
    return c.dur / ((Kd.timeScale || 1) * speed);
  }
  function toMove(fade = 0.25) {
    if (!alive) return;
    let m = base.find(e => e.name === 'move');
    for (const e of base) { e.wt = 0; e.rate = 1 / fade; }
    if (!m) { m = { name: 'move', t: 0, w: 0, wt: 1, rate: 1 / fade, speed: 1 }; base.push(m); }
    m.wt = 1; m.rate = 1 / fade;
  }

  // the locomotion generator: feet targets (offsets from rest contacts) from a phase that advances with distance travelled
  function moveGen(Pp, Fp) {
    const g = Kd.gait, sn = mv.speed / Math.sqrt(size), wRun = sstep(g.walk * 1.1, g.run * 0.8, sn), wMove = sstep(0.02, 0.3, sn), cw = mv.crouchW;
    const duty = lerp(g.duty[0], g.duty[1], wRun);
    Object.assign(ctx, { phase: mv.phase, sn, wRun, wMove, dir: mv.dir, crouch: cw, duty, flap: mv.flap });
    if (g.mover === 'legs') {
      Pp[T0 + 4] = 1;
      const cyc = g.cycle(sn), step = duty * cyc * wMove, lift = lerp(g.lift[0], g.lift[1], wRun) * clamp(sn / 0.6, 0.3, 1) * wMove * (1 - 0.4 * cw);
      const dx = Math.sin(mv.dir), dz = Math.cos(mv.dir);
      for (let i = 0; i < nf; i++) {
        const ph = frac(mv.phase + mv.off[i]); let s, ly = 0, pitch, plant = 0;
        if (ph < duty) { const u = ph / duty; s = 0.5 - u; plant = 1; pitch = (-0.2 * (1 - sstep(0, 0.2, u)) + 0.5 * sstep(0.62, 1, u)) * wMove; }
        else { const u = (ph - duty) / (1 - duty); s = -0.5 + u * u * (3 - 2 * u); ly = lift * Math.sin(Math.PI * Math.pow(u, 0.85)); pitch = lerp(0.5, -0.2, sstep(0.1, 0.9, u)) * wMove; }
        const f = i * 5, sd = legs[i].side;
        Fp[f] += dx * s * step + sd * (0.035 * cw + 0.025 * Math.abs(dx) * wMove); Fp[f + 1] += ly; Fp[f + 2] += dz * s * step; Fp[f + 3] += legs[i].align === 'flat' ? pitch : 0; Fp[f + 4] += plant;
      }
    } else if (g.mover === 'hop') {
      const cyc = g.cycle(sn), step = duty * cyc * wMove, hop = lerp(g.lift[0], g.lift[1], wRun) * wMove, ph = frac(mv.phase), dx = Math.sin(mv.dir), dz = Math.cos(mv.dir);
      let s, y = 0, sq;
      if (ph < duty) { const u = ph / duty; s = 0.5 - u; sq = -0.24 * Math.sin(Math.PI * u) * wMove; }
      else { const u = (ph - duty) / (1 - duty); s = -0.5 + u; y = hop * Math.sin(Math.PI * u); sq = 0.16 * Math.sin(Math.PI * u) * wMove; A3(Pp, ix.body, 0.25 * dz * Math.sin(Math.PI * u) * wMove, 0, -0.25 * dx * Math.sin(Math.PI * u) * wMove); }
      Pp[T0] += dx * s * step; Pp[T0 + 1] += y; Pp[T0 + 2] += dz * s * step; Pp[T0 + 3] += sq;
    }
    Kd.body(Pp, ctx);
  }

  function evalBase(dt, Pout, Fout) {
    Pout.fill(0); Fout.fill(0); let tot = 0, ikw = 0;
    for (const e of base) tot += e.w;
    if (tot < 1e-5) { base.length = 0; base.push({ name: 'move', t: 0, w: 1, wt: 1, rate: 5, speed: 1 }); tot = 1; }
    for (const e of base) {
      if (e.w <= 0) continue;
      Ptmp.fill(0); Ftmp.fill(0); const w = e.w / tot;
      if (e.name === 'move') moveGen(Ptmp, Ftmp);
      else if (e.clip.fn) e.clip.fn(Ptmp, Ftmp, e.t, ctx);
      else { sampleClip(e.clip, e.t, Ptmp, Ftmp); for (let f = 0; f < nf; f++) Ftmp[f * 5 + 4] = 1 - clamp(Ftmp[f * 5 + 1] / 0.03, 0, 1); }
      for (let i = 0; i < T0; i++) Ptmp[i] = wrapA(Ptmp[i]);
      for (let i = 0; i < NP; i++) Pout[i] += Ptmp[i] * w;
      const ik = Ptmp[T0 + 4] * w; ikw += ik;
      if (ik > 0) for (let i = 0; i < nf * 5; i++) Fout[i] += Ftmp[i] * ik;
    }
    if (ikw > 1e-5) for (let i = 0; i < nf * 5; i++) Fout[i] /= ikw;
    Pout[T0 + 4] = clamp(ikw, 0, 1);
  }

  function advance(dt) {
    time += dt; ctx.t = time;
    // movement smoothing, gait phase from distance travelled, gait offsets toward the speed's pattern
    mv.speed = damp(mv.speed, alive ? mv.target : 0, 6, dt);
    if (mv.dirWorld) { root.getWorldQuaternion(qa); vD.copy(mv.dirWorld).applyQuaternion(qa.invert()); if (vD.x * vD.x + vD.z * vD.z > 1e-8) mv.dir = Math.atan2(vD.x, vD.z); }
    ctx.dir = mv.dir;
    mv.crouchW = damp(mv.crouchW, mv.crouch ? 1 : 0, 8, dt);
    const g = Kd.gait, sn = mv.speed / Math.sqrt(size);
    mv.phase = frac(mv.phase + (sn > 1e-4 ? mv.speed / (g.cycle(sn) * size) : 0) * dt);
    if (g.flapHz) mv.flap = frac(mv.flap + lerp(g.flapHz[0], g.flapHz[1], sstep(g.walk, g.run, sn)) * dt);
    let want = g.offs[0][1]; for (const [at, off] of g.offs) if (sn >= at) want = off;
    for (let i = 0; i < mv.off.length; i++) { let d = want[i] - mv.off[i]; d -= Math.round(d); mv.off[i] = frac(mv.off[i] + d * Math.min(1, dt * 4)); }
    // layers
    const ts = Kd.timeScale || 1;
    for (const list of [base, upper]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const e = list[i]; e.w = e.wt > e.w ? Math.min(e.wt, e.w + e.rate * dt) : Math.max(e.wt, e.w - e.rate * dt);
        if (e.name !== 'move') {
          e.t += dt * ts * e.speed;
          if (e.t >= e.clip.dur) {
            if (e.loop) e.t %= e.clip.dur;
            else if (e.clip.hold) e.t = e.clip.dur;
            else if (e.wt > 0) { e.t = e.clip.dur; if (list === upper) { e.wt = 0; e.rate = 1 / 0.2; } else if (e.clip.next && clips[e.clip.next]) play(e.clip.next, { fade: 0.15 }); else toMove(0.25); }
          }
        }
        if (e.w <= 0 && e.wt <= 0 && list.length > 1) list.splice(i, 1);
        else if (e.w <= 0 && e.wt <= 0 && list === upper) list.splice(i, 1);
      }
    }
    // hit spring (critically under-damped: a snap and a small rebound)
    const kS = 140, cS = 13;
    spring.vx += (-kS * spring.x - cS * spring.vx) * dt; spring.vz += (-kS * spring.z - cS * spring.vz) * dt; spring.x += spring.vx * dt; spring.z += spring.vz * dt;
    look.w = damp(look.w, look.target ? 1 : 0, 6, dt); look.aw = damp(look.aw, look.aim ? 1 : 0, 6, dt);
  }

  function pose() {
    evalBase(0, P, F);
    if (posture) { const w = alive ? 1 : Math.max(0, 1 - deathT / 0.6); for (const ch of posture.chans) if (!ch.dst) P[ch.idx] += ch.vals[0] * w; }
    if (upper.length) {
      U.fill(0); let wu = 0;
      for (const e of upper) { if (e.w <= 0) continue; Utmp.fill(0); sampleClip(e.clip, e.t, Utmp, Ftmp); for (let i = 0; i < NP; i++) U[i] += Utmp[i] * e.w; wu += e.w; }
      if (wu > 1e-5) { for (let i = 0; i < NP; i++) U[i] /= wu; wu = Math.min(1, wu);
        for (let b = 0; b < nb; b++) { const m = upperMask[b]; if (!m) continue; for (let k = 0; k < 3; k++) { const i = b * 3 + k; P[i] = m > 0 ? lerp(P[i], U[i], wu * m) : P[i] + U[i] * wu * -m; } } }
    }
    for (const [bn, k] of Kd.lean) { const b = ix[bn]; if (b === undefined) continue; P[b * 3] -= spring.z * k; P[b * 3 + 2] += spring.x * k; }
    if (Kd.hitSquash) P[T0 + 3] += (Math.abs(spring.x) + Math.abs(spring.z)) * -Kd.hitSquash;
    if (Kd.overlay) Kd.overlay(P, ctx);
    for (let b = 1; b < nb; b++) { const i = b * 3; eul.set(P[i], P[i + 1], P[i + 2]); bones[b].quaternion.setFromEuler(eul); }
    pelvis.position.set(pelvisRest.x + P[T0], pelvisRest.y + P[T0 + 1], pelvisRest.z + P[T0 + 2]);
    if (squashBone) { const s = Math.max(-0.8, P[T0 + 3]), xz = 1 / Math.sqrt(1 + s); squashBone.scale.set(xz, 1 + s, xz); }
  }

  // foot IK: plant-locked world targets on the ground, pelvis drops so planted feet reach, then two-bone IK + foot alignment
  function aimBone(bone, pivot, from, to) {
    v1.subVectors(from, pivot); v2.subVectors(to, pivot); if (v1.lengthSq() < 1e-12 || v2.lengthSq() < 1e-12) return;
    qa.setFromUnitVectors(v1.normalize(), v2.normalize()); bone.getWorldQuaternion(qb); qb.premultiply(qa); bone.parent.getWorldQuaternion(qc); bone.quaternion.copy(qc.invert().multiply(qb));
    bone.updateMatrixWorld(true);
  }
  function endWorld(leg, out) { return leg.E ? leg.E.getWorldPosition(out) : out.copy(leg.tipLocal).applyMatrix4(leg.L.matrixWorld); }
  function solveFeet(dt, ikW, lockOK) {
    const sW = vS.setFromMatrixScale(root.matrixWorld).x;
    root.getWorldQuaternion(rootQ); root.getWorldPosition(vR);
    const stepAt = 0.42 * legLen * sW, maxStepping = Math.max(1, Math.floor(nf / 4));
    let stepping = 0; for (const l of legs) if (l.st.step >= 0) stepping++;
    let drop = 0;
    for (let i = 0; i < nf; i++) {
      const L = legs[i], st = L.st, f = i * 5;
      vA.set(L.contact.x + F[f], 0, L.contact.z + F[f + 2]).applyMatrix4(root.matrixWorld);
      let lift = F[f + 1] * sW, X, Z;
      const kq = 1 - Math.exp(-22 * dt);
      if (!lockOK || !(st.px === st.px)) { st.locked = false; st.step = -1; X = vA.x; Z = vA.z; st.q.copy(rootQ); }
      else if (st.step >= 0) {
        st.step += dt / 0.24; const k = sstep(0, 1, st.step); X = lerp(st.sx, vA.x, k); Z = lerp(st.sz, vA.z, k); st.q.slerp(rootQ, Math.max(kq, k)); lift += 0.06 * legLen * sW * Math.sin(Math.PI * Math.min(st.step, 1));
        if (st.step >= 1) { st.step = -1; st.locked = true; st.wx = vA.x; st.wz = vA.z; }
      } else if (F[f + 4] > 0.99 && F[f + 1] < 1e-3) {
        if (!st.locked) { st.locked = true; st.wx = st.px; st.wz = st.pz; }
        const err = Math.hypot(st.wx - vA.x, st.wz - vA.z);
        if (err > stepAt * 4 || st.q.angleTo(rootQ) > 1.1) { st.locked = false; X = vA.x; Z = vA.z; st.q.copy(rootQ); }
        else { if ((err > stepAt || st.q.angleTo(rootQ) > 0.6) && stepping < maxStepping) { st.step = 0; st.sx = st.wx; st.sz = st.wz; st.locked = false; stepping++; } X = st.wx; Z = st.wz; }
      } else { st.locked = false; X = st.px + (vA.x - st.px) * kq; Z = st.pz + (vA.z - st.pz) * kq; st.q.slerp(rootQ, kq); }
      st.px = X; st.pz = Z;
      const gy = groundAt(X, Z, vR.y), pitch = L.align === 'flat' ? F[f + 3] : 0; L.pitch = pitch;
      if (o.heightAt) { const e = 0.12 * sW, nx = (o.heightAt(X - e, Z) - o.heightAt(X + e, Z)) / (2 * e), nz = (o.heightAt(X, Z - e) - o.heightAt(X, Z + e)) / (2 * e); L.slopeQ.setFromUnitVectors(UP, vN.set(nx, 1, nz).normalize()); }
      vD.copy(L.endOffset); if (pitch > 0) vD.applyAxisAngle(vN.set(1, 0, 0), pitch);
      vD.multiplyScalar(sW).applyQuaternion(st.q).applyQuaternion(L.slopeQ);
      L.target.set(X + vD.x, gy + lift + vD.y, Z + vD.z);
      // pelvis drop needed for this foot to reach, if planted
      L.U.getWorldPosition(vB); L.L.getWorldPosition(vC); endWorld(L, vK);
      const reach = (vB.distanceTo(vC) + vC.distanceTo(vK)) * 0.985, h2 = (L.target.x - vB.x) ** 2 + (L.target.z - vB.z) ** 2;
      const need = vB.y - L.target.y - Math.sqrt(Math.max(0, reach * reach - h2));
      drop = Math.max(drop, need * clamp(F[f + 4], 0, 1));
    }
    drop = clamp(drop, 0, 0.32 * legLen * sW) * ikW;
    mv.drop = drop > mv.drop ? damp(mv.drop, drop, 30, dt) : damp(mv.drop, drop, 9, dt);
    if (dt === 0) mv.drop = drop;
    if (mv.drop > 1e-5) { pelvis.position.y -= mv.drop / sW; pelvis.updateMatrixWorld(true); }
    for (const L of legs) {
      L.fkU.copy(L.U.quaternion); L.fkL.copy(L.L.quaternion); if (L.E) L.fkE.copy(L.E.quaternion);
      L.U.getWorldPosition(vA); L.L.getWorldPosition(vB); endWorld(L, vC);
      const l1 = vA.distanceTo(vB), l2 = vB.distanceTo(vC);
      vD.subVectors(L.target, vA); let d = vD.length(); vD.divideScalar(d || 1); d = clamp(d, Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.9995);
      vP.copy(L.poleV).applyQuaternion(rootQ); vN.copy(vP).addScaledVector(vD, -vP.dot(vD)); if (vN.lengthSq() < 1e-8) vN.set(0, 0, 1).applyQuaternion(rootQ); vN.normalize();
      const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
      vK.copy(vA).addScaledVector(vD, l1 * ca).addScaledVector(vN, l1 * Math.sqrt(1 - ca * ca));
      aimBone(L.U, vA, vB, vK);
      endWorld(L, vC); vT.copy(vA).addScaledVector(vD, d); aimBone(L.L, vK, vC, vT);
      if (L.E && L.align === 'flat') {
        qb.setFromAxisAngle(v1.set(1, 0, 0), L.pitch); qc.copy(L.slopeQ).multiply(L.st.q).multiply(qb);
        L.E.parent.getWorldQuaternion(qa); L.E.quaternion.copy(qa.invert().multiply(qc)); L.E.updateMatrixWorld(true);
      } else if (L.E && L.align === 'down') {
        L.E.getWorldPosition(vA); vB.copy(L.tipLocal).applyMatrix4(L.E.matrixWorld);
        vC.copy(L.endOffset).multiplyScalar(-sW).applyQuaternion(L.st.q).applyQuaternion(L.slopeQ).add(vA); vC.y += 0.02 * sW;
        aimBone(L.E, vA, vB, vC);
      }
      if (ikW < 0.999) { L.U.quaternion.slerpQuaternions(L.fkU, L.U.quaternion, ikW); L.L.quaternion.slerpQuaternions(L.fkL, L.L.quaternion, ikW); if (L.E) L.E.quaternion.slerpQuaternions(L.fkE, L.E.quaternion, ikW); L.U.updateMatrixWorld(true); }
    }
  }
  function lookChain(names, target, w, maxYaw, maxPitch) {
    if (!target || w < 1e-3) return;
    for (let i = 0; i < names.length; i++) {
      const bone = byName[names[i]]; if (!bone) continue; const share = 1 / (names.length - i);
      bone.getWorldPosition(vA); bone.parent.getWorldQuaternion(qa); qa.invert();
      vD.subVectors(target, vA).applyQuaternion(qa).normalize(); vB.set(0, 0, 1).applyQuaternion(bone.quaternion);
      const yaw = clamp(Math.atan2(vD.x, vD.z) - Math.atan2(vB.x, vB.z), -maxYaw, maxYaw), pit = clamp(Math.asin(clamp(-vD.y, -1, 1)) - Math.asin(clamp(-vB.y, -1, 1)), -maxPitch, maxPitch);
      eul.set(pit * share * w, wrapA(yaw) * share * w, 0); qb.setFromEuler(eul); bone.quaternion.premultiply(qb); bone.updateMatrixWorld(true);
    }
  }
  function settle(dt, full) { // never let the body sink into the ground; dead bodies come to rest on it
    root.getWorldPosition(vR); skeleton.update(); const bm = skeleton.boneMatrices; let minC = Infinity;
    for (const s of samples) {
      if (s.leg && !full) continue; let x = 0, y = 0, z = 0;
      for (let k = 0; k < 4; k++) { const w = s.w[k]; if (!w) continue; const b = s.b[k]; x += w * (bm[b] * s.x + bm[b + 4] * s.y + bm[b + 8] * s.z + bm[b + 12]); y += w * (bm[b + 1] * s.x + bm[b + 5] * s.y + bm[b + 9] * s.z + bm[b + 13]); z += w * (bm[b + 2] * s.x + bm[b + 6] * s.y + bm[b + 10] * s.z + bm[b + 14]); }
      minC = Math.min(minC, y - groundAt(x, z, vR.y));
    }
    if (!(minC < Infinity)) return;
    let c = -minC; if (c < 0) c *= full ? clamp(deathT / Math.max(0.3, (deathClip ? deathClip.dur : 1) * 0.5), 0, 1) : 0;
    if (Math.abs(c) < 1e-5) return;
    const sW = vS.setFromMatrixScale(root.matrixWorld).x; pelvis.position.y += c / sW; pelvis.updateMatrixWorld(true);
  }
  function updateHitboxes() {
    for (const h of hitboxes) { h.start.copy(h.a).applyMatrix4(h.bone.matrixWorld); if (h.endBone) h.end.copy(h.b).applyMatrix4(h.endBone.matrixWorld); else h.end.copy(h.start); h.center.addVectors(h.start, h.end).multiplyScalar(0.5); }
  }

  function frame(dt) {
    if (o.heightAt && o.snap) root.position.y = o.heightAt(root.position.x, root.position.z);
    root.updateWorldMatrix(true, false);
    pose(); root.updateMatrixWorld(true);
    root.getWorldPosition(vR);
    if (o.heightAt && (Kd.conform || !alive)) { // the slime's base, and every dead body, lies along the slope under it (ragdoll-lite drape)
      const w = Kd.conform ? 1 : clamp(deathT / Math.max(0.3, (deathClip ? deathClip.dur : 1) * 0.45), 0, 1), e = (Kd.conform ? 0.2 : 0.35 * Kd.height) * size;
      const nx = (o.heightAt(vR.x - e, vR.z) - o.heightAt(vR.x + e, vR.z)) / (2 * e), nz = (o.heightAt(vR.x, vR.z - e) - o.heightAt(vR.x, vR.z + e)) / (2 * e);
      root.getWorldQuaternion(rootQ); qa.setFromUnitVectors(UP, vN.set(nx, 1, nz).normalize()); qb.copy(rootQ).invert().multiply(qa).multiply(rootQ); qc.identity().slerp(qb, w);
      pelvis.quaternion.premultiply(qc); pelvis.updateMatrixWorld(true);
    }
    if (dt > 0) { if (vel.prev.x === vel.prev.x) { const v = Math.hypot(vR.x - vel.prev.x, vR.z - vel.prev.z) / dt; vel.v = damp(vel.v, v, 10, dt); } vel.prev.copy(vR); }
    const ikW = P[T0 + 4];
    if (nf && ikW > 1e-3) solveFeet(dt, ikW, dt > 0 && (mv.speed < 0.15 * Math.sqrt(size) || vel.v > 0.5 * mv.speed));
    else for (const l of legs) { l.st.locked = false; l.st.step = -1; l.st.px = NaN; }
    lookChain(Kd.aim, look.aim, look.aw * (alive ? 1 : 0), 1.3, 0.8);
    lookChain(Kd.look, look.target || look.aim, Math.max(look.w, look.aw) * (alive ? 1 : 0), 1.2, 0.7);
    if (!alive) deathT += dt;
    settle(dt, !alive);
    updateHitboxes();
  }

  const _ray = V(), _seg = V();
  const api = {
    object: root, mesh: meshes[0], meshes, skeleton, bones: byName, kind: o.kind, style: o.style, variant: o.variant, colors: Kd.colors, gear: Kd.gear,
    height: Kd.height * size, size, speeds: { walk: gWalk, run: gRun }, hitboxes, clips: Object.keys(clips),
    get alive() { return alive; },
    get speed() { return mv.speed; },
    get snap() { return o.snap; }, set snap(v) { o.snap = !!v; },                 // false while the caller flies it (a jump arc)
    get state() {
      if (!alive) return 'death';
      let top = null; for (const e of base) if (!top || e.w > top.w) top = e;
      if (top && top.name !== 'move') return top.name === 'deathFwd' ? 'death' : top.name;
      if (mv.crouchW > 0.5) return 'crouch';
      const sn = mv.speed / Math.sqrt(size); if (sn < 0.15) return 'idle';
      if (Math.abs(Math.sin(mv.dir)) > 0.7) return 'strafe';
      return sn > (Kd.gait.walk + Kd.gait.run) * 0.5 ? 'run' : 'walk';
    },
    play,
    /** speed in m/s (world); direction: radians relative to the facing (0 forward, +PI/2 toward its left) or a world Vector3 / {x, z}. */
    setMove(speed, direction) {
      mv.target = Math.max(0, speed || 0);
      if (typeof direction === 'number') { mv.dir = direction; mv.dirWorld = null; }
      else if (direction && (direction.x || direction.z)) mv.dirWorld = (mv.dirWorld || V()).set(direction.x || 0, 0, direction.z || 0);
    },
    crouch(on = true) { mv.crouch = !!on; },
    /** fromDir: a world Vector3 pointing from the rig toward where the blow came from (or null = from the front); strength 0..1+. */
    hit(fromDir, strength = 0.5) {
      if (fromDir && (fromDir.x || fromDir.z)) { root.getWorldQuaternion(qa); vD.set(fromDir.x || 0, 0, fromDir.z || 0).applyQuaternion(qa.invert()).normalize(); ctx.hitX = vD.x; ctx.hitZ = vD.z; }
      else { ctx.hitX = 0; ctx.hitZ = 1; }
      if (!alive) return;
      spring.vx += ctx.hitX * 9 * strength; spring.vz += ctx.hitZ * 9 * strength;
      if (strength >= o.staggerAt) play('stagger', { fade: 0.08 });
    },
    die(fromDir) {
      if (!alive) return;
      if (fromDir) api.hit(fromDir, 0);
      alive = false; deathT = 0; mv.target = 0; upper.forEach(e => { e.wt = 0; e.rate = 6; });
      const name = clips.deathFwd && ctx.hitZ < -0.3 ? 'deathFwd' : 'death'; deathClip = clips[name];
      for (const e of base) { e.wt = 0; e.rate = 1 / 0.12; }
      base.push({ name, clip: deathClip, t: 0, w: 0, wt: 1, rate: 1 / 0.12, speed: 1, loop: false });
    },
    revive() { alive = true; deathT = -1; deathClip = null; base.length = 0; base.push({ name: 'move', t: 0, w: 1, wt: 1, rate: 5, speed: 1 }); },
    lookAt(p) { look.target = p ? (look.target || V()).copy(p) : null; },
    aimAt(p) { look.aim = p ? (look.aim || V()).copy(p) : null; },
    raycast(ray, far = Infinity) {
      let best = null;
      for (const h of hitboxes) {
        const d2 = ray.distanceSqToSegment(h.start, h.end, _ray, _seg);
        if (d2 > h.radius * h.radius) continue;
        const dist = _ray.distanceTo(ray.origin) - Math.sqrt(Math.max(0, h.radius * h.radius - d2));
        if (dist < 0 || dist > far || (best && dist >= best.distance)) continue;
        best = { hitbox: h, distance: dist, point: ray.at(dist, V()) };
      }
      return best;
    },
    overlap(center, radius) {
      const out = [];
      for (const h of hitboxes) { const t = h.shape === 'capsule' ? clamp(_seg.subVectors(center, h.start).dot(_ray.subVectors(h.end, h.start)) / (_ray.lengthSq() || 1), 0, 1) : 0;
        _seg.copy(h.start).lerp(h.end, t); if (_seg.distanceTo(center) <= radius + h.radius) out.push(h); }
      return out;
    },
    update(dt) { dt = Math.min(Math.max(dt || 0, 0), 0.1); advance(dt); frame(dt); },
    /** internal (createRigCrowd bakes with it): the pose of `name` at loop position u (0..1) in place on flat ground. */
    _poseAt(name, u) {
      upper.length = 0; spring.x = spring.z = spring.vx = spring.vz = 0;
      const m = MOVE[name];
      if (m) { const [g2, d] = m; mv.speed = mv.target = g2 === 0 ? 0 : g2 === 1 ? gWalk : gRun; mv.dir = d; mv.dirWorld = null; mv.phase = u; mv.flap = frac(u * 3); time = u * 8; ctx.t = time;
        let want = Kd.gait.offs[0][1]; const sn = mv.speed / Math.sqrt(size); for (const [at, off] of Kd.gait.offs) if (sn >= at) want = off; mv.off = [...want];
        base.length = 0; base.push({ name: 'move', t: 0, w: 1, wt: 1, rate: 5, speed: 1 }); }
      else { const c = clips[name]; base.length = 0; base.push({ name, clip: c, t: u * c.dur, w: 1, wt: 1, rate: 5, speed: 1, loop: true }); }
      const hA = o.heightAt; o.heightAt = null; root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); mv.drop = 0; frame(0); o.heightAt = hA;
    },
    _cycle(name) { const m = MOVE[name]; if (!m) return clips[name] ? clips[name].dur : 1; if (m[0] === 0) return 8; const s = m[0] === 1 ? gWalk : gRun; return Kd.gait.cycle(s / Math.sqrt(size)) * size; },
    dispose() { root.removeFromParent(); for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); skeleton.dispose(); },
  };
  api.update(0);
  return api;
}

// ---- crowds: baked vertex-animation textures on InstancedMesh -------------------------------------------------------------------------------------------
export function createRigCrowd(opts = {}) {
  const o = { count: 300, kind: 'humanoid', style: 'realistic', variants: 4, seed: 1, clips: ['idle', 'walk', 'run'], frames: 24, scale: 1, heightAt: null, shadows: true, detail: 0.6, ...opts };
  const root = new THREE.Group(); root.name = 'lens-rig-crowd';
  const nVar = Math.max(1, Math.min(o.variants, o.count)), meshes = [], disposables = [], variantMeshes = [];
  const clipIndex = {}; o.clips.forEach((c, i) => { clipIndex[c] = i; });
  let speeds = null, cycle = {};
  const R = makeRng(`crowd:${o.seed}`);
  const style = o.style === 'toon' ? 'stylised' : o.style, frames = o.clips.map(() => o.frames), totalF = frames.reduce((x, y) => x + y, 0);
  const starts = []; frames.reduce((acc, f) => { starts.push(acc); return acc + f; }, 0);
  for (let v = 0; v < nVar; v++) {
    const rig = createRig({ kind: o.kind, style, variant: `${o.seed}-${v}`, detail: o.detail, colors: o.colors, outfit: o.outfit, shadows: false, outline: false });
    if (!speeds) { speeds = rig.speeds; for (const c of o.clips) cycle[c] = rig._cycle(c); }
    const n = Math.ceil((o.count - v) / nVar), tints = [];
    for (let i = 0; i < n; i++) tints.push(new THREE.Color(1 + (R() - 0.5) * 0.25, 1 + (R() - 0.5) * 0.25, 1 + (R() - 0.5) * 0.25));
    const baked = rig.meshes.map(src => ({ src, V0: src.geometry.attributes.position.count })), m = new Float32Array(16);
    for (const bk of baked) { bk.W = 4096; bk.data = new Float32Array(bk.W * Math.ceil(totalF * bk.V0 / bk.W) * 4); }
    o.clips.forEach((c, ci) => {
      for (let f = 0; f < frames[ci]; f++) {
        rig._poseAt(c, f / frames[ci]); rig.skeleton.update(); const bm = rig.skeleton.boneMatrices, fo = starts[ci] + f;
        for (const { src, V0, data } of baked) {
          const at = src.geometry.attributes, pos = at.position.array, nor = at.normal.array, si = at.skinIndex.array, sw = at.skinWeight.array;
          for (let i = 0; i < V0; i++) {
            m.fill(0); for (let k = 0; k < 4; k++) { const w = sw[i * 4 + k]; if (!w) continue; const b = si[i * 4 + k] * 16; for (let j = 0; j < 16; j++) m[j] += bm[b + j] * w; }
            const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2], o4 = (fo * V0 + i) * 4;
            data[o4] = m[0] * x + m[4] * y + m[8] * z + m[12]; data[o4 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; data[o4 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
            let ax = m[0] * nx + m[4] * ny + m[8] * nz, ay = m[1] * nx + m[5] * ny + m[9] * nz, az = m[2] * nx + m[6] * ny + m[10] * nz;
            const l1 = Math.abs(ax) + Math.abs(ay) + Math.abs(az) || 1; ax /= l1; ay /= l1; az /= l1;
            let ex = ax, ey = ay; if (az < 0) { ex = (1 - Math.abs(ay)) * (ax >= 0 ? 1 : -1); ey = (1 - Math.abs(ax)) * (ay >= 0 ? 1 : -1); }
            data[o4 + 3] = Math.round((ex * 0.5 + 0.5) * 4095) * 4096 + Math.round((ey * 0.5 + 0.5) * 4095);
          }
        }
      }
    });
    const group = [];
    for (const { src, V0, W, data } of baked) {
      const tex = new THREE.DataTexture(data, W, data.length / 4 / W, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
      const geo = new THREE.BufferGeometry(); for (const a of ['position', 'normal', 'color', 'pbr']) geo.setAttribute(a, src.geometry.attributes[a]); geo.setIndex(src.geometry.index);
      const anim = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); anim.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aAnim', anim);
      const vat = { texture: tex, width: W, verts: V0 }, mat = rigMaterial(style, { vat, glass: !!src.material.transparent });
      const mesh = new THREE.InstancedMesh(geo, mat, n); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = o.shadows; mesh.receiveShadow = o.shadows;
      if (o.shadows) { const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); dm.onBeforeCompile = sh => vatPatch(sh, vat); dm.customProgramCacheKey = () => 'lens-rig-vat-depth'; mesh.customDepthMaterial = dm; disposables.push(dm); }
      for (let i = 0; i < n; i++) mesh.setColorAt(i, tints[i]);
      mesh.userData = { anim }; root.add(mesh); group.push(mesh); disposables.push(geo, mat, tex);
    }
    meshes.push(...group); variantMeshes.push(group); rig.dispose();
  }
  if (o.scene) o.scene.add(root);
  const N = o.count, posA = new Float32Array(N * 3), head = new Float32Array(N), clipA = new Uint8Array(N), spd = new Float32Array(N), phase = new Float32Array(N), scl = new Float32Array(N);
  for (let i = 0; i < N; i++) { phase[i] = R(); scl[i] = 1 + (R() - 0.5) * 0.12; clipA[i] = 0; }
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const crowd = {
    object: root, meshes, count: N, clips: o.clips, speeds, cycle,
    /** i: 0..count-1; position [x, y, z] or Vector3 (y snaps to heightAt if given), heading radians, clip name, speed m/s (sets playback so stride matches), phase 0..1, scale */
    set(i, { position, heading, clip, speed, phase: ph, scale } = {}) {
      if (position) { if (Array.isArray(position)) posA.set([position[0], position[1] || 0, position[2]], i * 3); else posA.set([position.x, position.y || 0, position.z], i * 3); }
      if (heading !== undefined) head[i] = heading; if (clip !== undefined && clipIndex[clip] !== undefined) clipA[i] = clipIndex[clip];
      if (speed !== undefined) spd[i] = speed; if (ph !== undefined) phase[i] = ph; if (scale !== undefined) scl[i] = scale;
    },
    update(dt) {
      for (let i = 0; i < N; i++) {
        const c = o.clips[clipA[i]], cyc = cycle[c] || 1, loco = c === 'walk' || c === 'run' || c === 'strafe';
        phase[i] = frac(phase[i] + dt * (loco ? (spd[i] || speeds[c === 'run' ? 'run' : 'walk']) / cyc : 1 / cyc));
        const k = Math.floor(i / nVar);
        let y = posA[i * 3 + 1]; if (o.heightAt) y = o.heightAt(posA[i * 3], posA[i * 3 + 2]);
        p.set(posA[i * 3], y, posA[i * 3 + 2]); q.setFromAxisAngle(Y, head[i]); s.setScalar(scl[i] * o.scale); mtx.compose(p, q, s);
        for (const mesh of variantMeshes[i % nVar]) { const a = mesh.userData.anim.array; a[k * 4] = starts[clipA[i]]; a[k * 4 + 1] = frames[clipA[i]]; a[k * 4 + 2] = phase[i]; mesh.setMatrixAt(k, mtx); }
      }
      for (const m of meshes) { m.instanceMatrix.needsUpdate = true; m.userData.anim.needsUpdate = true; }
    },
    dispose() { root.removeFromParent(); for (const d of disposables) d.dispose(); },
  };
  crowd.update(0);
  return crowd;
}
