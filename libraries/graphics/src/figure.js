/**
 * lens-graphics/figure.js: HD procedural characters as ONE smooth skinned body (children, creatures, undead, drowned, robots, wolves), for three.js r160 and later.
 * Adult humans (kind human, heavy, thin, muscular, teen, elder) come from people.js in a browser: createFigure returns createPerson(...) with the same body
 * interface (sex, seed, height, skin, hair colour, outfit and colours mapped; held items kept). engine: 'figure' asks for the procedural human by name.
 *
 * A figure is sculpted like clay from a body plan (soft blended shapes on a real skeleton), meshed into one watertight surface (smooth normals, no beads, no seams
 * you can see), skin-weighted from the same shapes, and dressed in layers that are part of that surface (shirt, coat, trousers, boots, hood, hat, armour, hair).
 * It has a face: jaw that opens to talk (lips, teeth, tongue, dark mouth), eyelids that blink, eyes that look at a point, brows, ears, nose; hands with five
 * fingers; feet. One draw call per figure (plus its shadow). It moves through animator.js (walk/run/sneak/shamble/march/limp/crawl, foot IK, look-at, hit,
 * stagger, death that lands on the ground, swim, sit, jump/fall). Figures with the same options share one mesh, so a horde is built once.
 *
 *   import { createFigure } from 'lens-graphics/figure.js';
 *   const guard = createFigure({ scene, kind: 'human', build: 'female', outfit: { coat: true, hood: true, boots: true }, colors: { coat: '#4a3b2c' }, heightAt });
 *   const ghoul = createFigure({ scene, kind: 'undead', seed: 4, gait: 'shamble', position: [3, 0, 0] });
 *   guard.hand('right').add(myLantern);                       // attach anything to a hand (+Y along the fingers, +Z thumb side)
 *   // every frame: move guard.object (position on the ground, rotation.y = heading), then
 *   guard.update(dt, { lookAt: camera.position, camera });    // speed comes from how object moved (or pass { speed, state, grounded, aim })
 *   guard.mouth(line.mouth());  ghoul.react('hit', bulletDir, 0.7);  ghoul.die(bulletDir);
 *   guard.play('cheer'); guard.expression('joy'); guard.viseme('O');     // emote over walking (wave point clap talk...), face, a mouth shape
 *   const hero = createFigure({ scene, build: 'female', hair: 'braids', outfit: 'adventurer', colors: { skin: '#8d5a3a' } });   // presets + strand hair
 *   const pim = createFigure({ scene, style: 'chibi', seed: 7 });         // the stylised family (chibi.js): same body interface
 *
 * Faces: a face rig under the skin (brows in/out, mouth corners, upper/lower lip, cheeks) moved like blend shapes: expression(name | { name: w }, w = 1) with
 * EXPRESSIONS neutral smile joy frown sad surprise anger fear disgust smirk wink, viseme(name, hold = 0.35 s) with VISEMES rest A E I O U M F L, and mouth(0..1)
 * alone also rounds and widens the lips while talking; eyes with a cornea bulge and wet highlight, lids, curled lashes and real brow hairs.
 * Hair: strand clumps (a second skinned mesh) with anisotropic highlights along the strands; long hair, ponytails and braids swing on spring bones that collide
 * with the head and shoulders. Cloth: capes and skirts are verlet sheets pinned to the chest / hips that drape over the legs and blow in the wind.
 * Gestures and emotes: play(name) / gesture(name, { duration, loop }) from animator.js (wave cheer clap talk point shrug nod shake salute bow think victory),
 * layered over walking; states through update(dt, { state: 'sprint' | 'crouch' | 'land' | 'climb' | 'swim' | ... }).
 * Options (all optional): style ('realistic' | 'chibi': chibi returns createChibi(opts) from chibi.js), scene (adds figure.object), position ([x, y, z]), heading (radians, 0 faces +Z), heightAt ((x, z) => ground y: feet plant on it and
 * object.y follows it unless snap is false), snap (true), kind ('human' | 'heavy' | 'thin' | 'child' | 'elder' | 'creature' | 'undead' | 'drowned' | 'robot' |
 * 'clockwork' | 'quadruped' | 'muscular' | 'teen'), build ('male' | 'female' | 'neutral' | 0..1 femininity: default seeded), seed (1: face, proportions and colours vary with it),
 * height (m: kind default, e.g. human 1.78 / 1.66, child 1.2, quadruped 0.8 at the shoulder), shoulders, hips, head, limbs (thickness), arms, legs (length),
 * belly (0..1), muscle (0..1), hunch (0..1), bloat (0..1) (all multipliers default 1 except the 0..1 ones), hair (HAIR_STYLES: 'short' | 'long' | 'bob' | 'wavy' | 'curly' | 'afro' | 'ponytail' | 'bun' |
 * 'braids' | 'pixie' | 'mohawk' | 'buzz' | 'bald'), hairCards (true: strand hair; false = the sculpted cap only), beard (bool), face ({ nose, noseW, jaw, cheek, brow,
 * lips, eyes, chin, eyeFold } multipliers ~0.8..1.2, eyeFold 0..1: seeded), outfit (a preset name from OUTFITS: 'casual' | 'formal' | 'adventurer' | 'armour' |
 * 'uniform' | 'swimwear' | 'winter' | 'athletic' | 'dress' | 'hero' | 'robe', or { preset: 'formal', ...fields } or the fields:
 * { shirt: 'long' | 'short' | 'tank' | 'swim' | false, trousers: 'long' | 'shorts' | 'trunks' | false, skirt: 'short' | 'long' | false (cloth), cape: bool | colour (cloth),
 * glasses: 'round' | 'square' | 'sun' | 'gold' | false, earrings, necklace, scarf, tie, gloves (bools), jacket: bool, coat: bool | 'long', robe: bool, belt: bool, boots: bool | 'shoes', backpack: bool, hood: bool,
 * hat: 'brim' | 'cap' | 'top' | 'helmet' | 'beanie' | 'skiHelmet' | false, goggles: bool, armour: 'chest' | 'shoulders' | 'full' | false, held: 'lantern' | 'torch' | 'sword' | 'staff' | false (right hand), ragged: 0..1 }:
 * unset parts follow the kind), colors ({ skin (SKIN_TONES lists 11), hair, eyes, lips, skirt, cape, shirt, jacket, coat, trousers, boots, hat, belt, metal, accent, fur, glow }), wet (0..1 sheen, drowned 0.8),
 * detail ('high' (~90-110k triangles: fine face, mouth and fingers; ~0.6 s to build) | 'medium' (~55-70k, ~0.3 s) | 'low' (~15-20k, mitten hands, ~0.1 s: crowds)), gait ('normal' | 'shamble' | 'sneak' | 'march' | 'limp' |
 * 'crawl'), shadows (true), light (false: the held lantern/torch casts a point light), cloth (true: simulate capes / skirts), wind (1: cloth wind
 * strength), lod (false | { far: 16 }: beyond `far` metres from the camera given to update(dt, { camera }) a 'low' build of the same skeleton is swapped in, the pose updates at half rate and the hair springs rest; crowds use it).
 * Returned (the body interface character.js and model.js share): { object (move this), mesh (SkinnedMesh), hair (SkinnedMesh | null), cloth ([Mesh]), skeleton, bones ({ standardName: Bone }), animator,
 *   kind, height, gait (get/set), state, update(dt, { speed, direction, state, grounded, vy, lookAt, aim }), setState(name, { fade }), mouth(0..1), blink(),
 *   look(point | null) (kept until changed), expression(name | weights, w), viseme(name, hold), play(name, opts) -> seconds, gesture(name, opts) -> seconds, react('hit' | 'stagger' | 'flinch', dir, strength), die(dir), revive(), hand('left' | 'right') -> Object3D,
 *   head() -> head Bone (for portraits), dispose() }.
 * Crowds: figures with equal options share geometry and material (built once); 20 'high' figures render in ~8 ms a frame with shadows on an M4 Pro; use 'medium' for
 * groups, 'low' beyond ~15 m and for more than ~30 on
 * screen; for hundreds, bake with rig.js createRigCrowd (vertex-animation instancing). FIGURE_KINDS lists the kinds.
 *
 * API: createFigure({ scene, position: [x, y, z], heading (0 faces +Z), heightAt, kind: 'human' | 'heavy' | 'child' | 'elder' | 'creature' | 'undead' | 'robot' | 'quadruped' ...,
 *   build: 'male' | 'female', seed, height, hair (HAIR_STYLES), outfit (OUTFITS name | { jacket, trousers, boots, hat: 'skiHelmet' | 'beanie' | ..., goggles, coat, hood, gloves, held }),
 *   colors: { skin, hair, jacket, trousers, boots, hat, accent ... }, detail: 'high' | 'medium' | 'low', gait, style: 'realistic' | 'chibi', lod }) -> figure
 *   figure: object (move and turn this), mesh, skeleton, bones, animator, height, state; update(dt, { speed, state, grounded, lookAt, camera, glide });
 *   state 'glide' for skiing, boarding, sledding, skating: update(dt, { state: 'glide', glide: { lean: -1..1, crouch: 0..1, air: 0..1, kind: 'ski' | 'snowboard' | 'sled' | 'skate' } })
 *   setState(name), play(name) -> seconds, gesture(name, opts) -> seconds (wave cheer clap point victory ...), expression(name, w), viseme(name), mouth(0..1), look(point),
 *   react('hit' | 'stagger' | 'flinch', dir, strength), die(dir) (falls to the ground), revive() (stands again: on restart), hand('left' | 'right') -> Object3D, head() -> Bone, dispose()
 *   figureMaterial({ sheen, bump, texScale }) -> the MeshPhysicalMaterial figures are drawn with
 */
import * as THREE from 'three';
import { createAnimator, groundedY } from './animator.js';
import { createChibi } from './chibi.js';
import { createPerson, skinColor } from './people.js';

export const FIGURE_KINDS = ['human', 'heavy', 'thin', 'muscular', 'teen', 'child', 'elder', 'creature', 'undead', 'drowned', 'robot', 'clockwork', 'quadruped'];

// ---- small math ---------------------------------------------------------------------------------------------------------------------------------
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const qX = a => new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a);
const qE = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YZX'));
const qAlign = d => new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
function rng(seed) { let s = (Math.abs(Math.floor(seed * 9301 + 49297)) % 233280) || 1; return () => (s = (s * 9301 + 49297) % 233280) / 233280; }
const hashI = (i, j, k) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) & 0xffff) / 32767.5 - 1; };
function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = lerp(hashI(i, j, k), hashI(i + 1, j, k), u), b = lerp(hashI(i, j + 1, k), hashI(i + 1, j + 1, k), u);
  const c = lerp(hashI(i, j, k + 1), hashI(i + 1, j, k + 1), u), d = lerp(hashI(i, j + 1, k + 1), hashI(i + 1, j + 1, k + 1), u);
  return lerp(lerp(a, b, v), lerp(c, d, v), w);
}
const smin = (a, b, k) => { if (k <= 0) return a < b ? a : b; const h = Math.max(k - Math.abs(a - b), 0) / k; return (a < b ? a : b) - h * h * k * 0.25; };

// ---- SDF primitives (built in reference metres, the figure is scaled to its height at the end) -------------------------------------------------------
// prim fields: t (0 round cone, 1 ellipsoid, 2 round box), g group, k blend, sub, l layer, w weights (bone index or (x,y,z,add) => {}), ws weight softness,
// clips [[nx,ny,nz,off,noise]], shell, grow, na/nf noise, zone, side; bbox x0..z1
let PR = null;
class Prim { // one hidden class for every shape keeps the field loop fast
  constructor() {
    this.t = 0; this.ax = 0; this.ay = 0; this.az = 0; this.bx = 0; this.by = 0; this.bz = 0; this.l2 = 1; this.rr = 0; this.a2 = 0; this.il2 = 1; this.r1 = 0; this.r2 = 0;
    this.cx = 0; this.cy = 0; this.cz = 0; this.m = null; this.rx = 1; this.ry = 1; this.rz = 1; this.rad = 0;
    this.g = 0; this.k = 0.012; this.sub = false; this.l = 'skin'; this.w = 0; this.ws = 1; this.clips = null; this.shell = 0; this.grow = 0; this.na = 0; this.nf = 0; this.zone = ''; this.side = 0;
    this.x0 = 0; this.y0 = 0; this.z0 = 0; this.x1 = 0; this.y1 = 0; this.z1 = 0; this.ext = null;
  }
}
function finish(fields, o, ext) {
  const P = Object.assign(new Prim(), fields);
  P.g = o.g ?? 0; P.k = o.k ?? 0.012; P.sub = !!o.sub; P.l = o.l || 'skin'; P.w = o.w ?? 0; P.ws = o.ws ?? 1; P.clips = o.clips && o.clips.length ? o.clips : null; P.shell = o.shell || 0;
  P.grow = o.grow || 0; P.na = o.noise ? o.noise[0] : 0; P.nf = o.noise ? o.noise[1] : 0; P.zone = o.zone || ''; P.side = o.side || 0;
  P.ext = ext; bbox(P); PR.push(P); return P;
}
function bbox(P) {
  const m = P.grow + P.na + P.shell + Math.max(P.k, 0) + 0.004; const e = P.ext;
  P.x0 = e[0] - m; P.y0 = e[1] - m; P.z0 = e[2] - m; P.x1 = e[3] + m; P.y1 = e[4] + m; P.z1 = e[5] + m;
}
function cone(a, b, r1, r2, o = {}) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, l2 = Math.max(1e-8, bx * bx + by * by + bz * bz), rr = r1 - r2;
  return finish({ t: 0, ax: a.x, ay: a.y, az: a.z, bx, by, bz, l2, rr, a2: l2 - rr * rr, il2: 1 / l2, r1, r2 }, o,
    [Math.min(a.x - r1, b.x - r2), Math.min(a.y - r1, b.y - r2), Math.min(a.z - r1, b.z - r2), Math.max(a.x + r1, b.x + r2), Math.max(a.y + r1, b.y + r2), Math.max(a.z + r1, b.z + r2)]);
}
function rotM(q) { if (!q) return null; const m = new THREE.Matrix4().makeRotationFromQuaternion(q).elements; return [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]; } // rows of R^T
function oriented(t, c, r, q, o, extra) {
  const m = rotM(q), ext = [0, 0, 0];
  for (let i = 0; i < 3; i++) ext[i] = m ? Math.abs(m[i] * r.x) + Math.abs(m[i + 3] * r.y) + Math.abs(m[i + 6] * r.z) : [r.x, r.y, r.z][i];
  return finish({ t, cx: c.x, cy: c.y, cz: c.z, m, rx: r.x, ry: r.y, rz: r.z, ...extra }, o, [c.x - ext[0], c.y - ext[1], c.z - ext[2], c.x + ext[0], c.y + ext[1], c.z + ext[2]]);
}
const ell = (c, r, q, o = {}) => oriented(1, c, r, q, o, {});
const rbox = (c, half, q, rad, o = {}) => oriented(2, c, half, q, o, { rad });
function primD(P, x, y, z, lazy) {
  let d;
  if (P.t === 0) {
    const pax = x - P.ax, pay = y - P.ay, paz = z - P.az, yy = pax * P.bx + pay * P.by + paz * P.bz, zz = yy - P.l2;
    const qx = pax * P.l2 - P.bx * yy, qy = pay * P.l2 - P.by * yy, qz = paz * P.l2 - P.bz * yy, x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * P.l2, z2 = zz * zz * P.l2, k = (P.rr > 0 ? 1 : P.rr < 0 ? -1 : 0) * P.rr * P.rr * x2;
    if ((zz > 0 ? 1 : zz < 0 ? -1 : 0) * P.a2 * z2 > k) d = Math.sqrt(x2 + z2) * P.il2 - P.r2;
    else if ((yy > 0 ? 1 : yy < 0 ? -1 : 0) * P.a2 * y2 < k) d = Math.sqrt(x2 + y2) * P.il2 - P.r1;
    else d = (Math.sqrt(x2 * P.a2 * P.il2) + yy * P.rr) * P.il2 - P.r1;
  } else {
    let lx = x - P.cx, ly = y - P.cy, lz = z - P.cz; const m = P.m;
    if (m) { const tx = m[0] * lx + m[1] * ly + m[2] * lz, ty = m[3] * lx + m[4] * ly + m[5] * lz, tz = m[6] * lx + m[7] * ly + m[8] * lz; lx = tx; ly = ty; lz = tz; }
    if (P.t === 1) {
      const ax = lx / P.rx, ay = ly / P.ry, az = lz / P.rz, k0 = Math.sqrt(ax * ax + ay * ay + az * az);
      const bx = ax / P.rx, by = ay / P.ry, bz = az / P.rz, k1 = Math.sqrt(bx * bx + by * by + bz * bz) || 1e-9;
      d = k0 * (k0 - 1) / k1;
    } else {
      const r = P.rad, qx = Math.abs(lx) - P.rx + r, qy = Math.abs(ly) - P.ry + r, qz = Math.abs(lz) - P.rz + r;
      const mx = Math.max(qx, 0), my = Math.max(qy, 0), mz = Math.max(qz, 0);
      d = Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(qx, qy, qz), 0) - r;
    }
  }
  if (P.shell) d = Math.abs(d) - P.shell;
  if (P.grow) d -= P.grow;
  if (P.na && !lazy) d += P.na * vnoise(x * P.nf, y * P.nf, z * P.nf);
  const cl = P.clips; if (cl !== null) for (let i = 0; i < cl.length; i++) { const c = cl[i]; let e = c[0] * x + c[1] * y + c[2] * z - c[3]; if (c[4]) e += c[4] * vnoise(x * 22, y * 22 + 7, z * 22); if (e > d) d = e; }
  return d;
}
// cloned prim for a garment layer over a body prim
function over(P, o) {
  const Q = Object.assign(new Prim(), P); const cl = [...(P.clips || []), ...(o.clips || [])];
  Q.g = o.g; Q.l = o.l; Q.grow = P.grow + o.grow; Q.k = Math.max(P.k, o.k ?? 0.01); Q.clips = cl.length ? cl : null; Q.na = o.noise ? o.noise[0] : 0; Q.nf = o.noise ? o.noise[1] : 0; Q.sub = false;
  bbox(Q); PR.push(Q); return Q;
}

// ---- field with groups: smooth union inside a group, scoped subtractions, hard union between groups ----------------------------------------------
const GD = new Float64Array(16);
function fieldL(x, y, z, L, ng) {
  for (let g = 0; g < ng; g++) GD[g] = 1e9;
  const A = L.a, S = L.s;
  for (let i = 0; i < A.length; i++) {
    const P = A[i]; if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1) continue;
    const a = GD[P.g]; let d = primD(P, x, y, z, true);
    if (d - P.na > a + P.k) continue;                       // cannot reach the surface so far: skip (and skip its noise)
    if (P.na) d += P.na * vnoise(x * P.nf, y * P.nf, z * P.nf);
    GD[P.g] = a === 1e9 ? d : smin(a, d, P.k);
  }
  for (let i = 0; i < S.length; i++) {
    const P = S[i]; if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1 || GD[P.g] === 1e9) continue;
    GD[P.g] = -smin(-GD[P.g], primD(P, x, y, z), P.k);
  }
  let best = 1; for (let g = 0; g < ng; g++) if (GD[g] < best) best = GD[g];
  return best;
}

// ---- surface nets over a region (sparse: a coarse pass finds where the surface is) --------------------------------------------------------------------
function polygonize(R, prims, ng) {
  const h = R.h, cs = 4, x0 = R.min.x, y0 = R.min.y, z0 = R.min.z;
  const cx = Math.max(1, Math.ceil((R.max.x - x0) / (h * cs))), cy = Math.max(1, Math.ceil((R.max.y - y0) / (h * cs))), cz = Math.max(1, Math.ceil((R.max.z - z0) / (h * cs)));
  const nx = cx * cs + 1, ny = cy * cs + 1, nz = cz * cs + 1, marg = h * cs * 1.8;
  const lists = new Array(cx * cy * cz).fill(null);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    const bx0 = x0 + i * cs * h - marg, by0 = y0 + j * cs * h - marg, bz0 = z0 + k * cs * h - marg, bx1 = bx0 + cs * h + 2 * marg, by1 = by0 + cs * h + 2 * marg, bz1 = bz0 + cs * h + 2 * marg;
    const a = [], s = [];
    for (const P of prims) if (P.x1 > bx0 && P.x0 < bx1 && P.y1 > by0 && P.y0 < by1 && P.z1 > bz0 && P.z0 < bz1) (P.sub ? s : a).push(P);
    if (a.length) lists[i + cx * (j + cy * k)] = { a, s };
  }
  const F = (x, y, z, L) => R.adj(fieldL(x, y, z, L, ng), x, y, z);
  const listAt = (x, y, z) => lists[clamp(Math.floor((x - x0) / (h * cs)), 0, cx - 1) + cx * (clamp(Math.floor((y - y0) / (h * cs)), 0, cy - 1) + cy * clamp(Math.floor((z - z0) / (h * cs)), 0, cz - 1))];
  // coarse nodes
  const CX = cx + 1, CY = cy + 1, cv = new Float32Array(CX * CY * (cz + 1));
  for (let k = 0; k <= cz; k++) for (let j = 0; j <= cy; j++) for (let i = 0; i <= cx; i++) {
    const x = x0 + i * cs * h, y = y0 + j * cs * h, z = z0 + k * cs * h, L = lists[Math.min(i, cx - 1) + cx * (Math.min(j, cy - 1) + cy * Math.min(k, cz - 1))];
    cv[i + CX * (j + CY * k)] = L ? F(x, y, z, L) : 1;
  }
  const NX = nx, NXY = nx * ny, val = new Float32Array(nx * ny * nz), thr = cs * h * (R.thin ? 1.75 : 1.15), near = [];
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let mn = Infinity, pos = 0, neg = 0;
    for (let c = 0; c < 8; c++) { const v = cv[(i + (c & 1)) + CX * ((j + ((c >> 1) & 1)) + CY * (k + (c >> 2)))]; mn = Math.min(mn, Math.abs(v)); if (v > 0) pos++; else neg++; }
    const ci = i + cx * (j + cy * k);
    if (lists[ci] && (mn < thr || (pos && neg))) near.push(ci);
    else { const s = neg > pos ? -thr : thr; for (let c = 0; c <= cs; c++) for (let b = 0; b <= cs; b++) { const row = (i * cs) + NX * (j * cs + b) + NXY * (k * cs + c); for (let a = 0; a <= cs; a++) val[row + a] = s; } }
  }
  for (const ci of near) {
    const i = ci % cx, j = Math.floor(ci / cx) % cy, k = Math.floor(ci / (cx * cy)), L = lists[ci];
    for (let c = 0; c <= cs; c++) for (let b = 0; b <= cs; b++) for (let a = 0; a <= cs; a++) {
      const gi = i * cs + a, gj = j * cs + b, gk = k * cs + c; val[gi + NX * gj + NXY * gk] = F(x0 + gi * h, y0 + gj * h, z0 + gk * h, L);
    }
  }
  // one vertex per sign-changing cell
  const MX = nx - 1, MXY = (nx - 1) * (ny - 1), cell = new Int32Array(MXY * (nz - 1)).fill(-1), pos = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], cvv = new Float32Array(8);
  for (const ci of near) {
    const I = ci % cx, J = Math.floor(ci / cx) % cy, K = Math.floor(ci / (cx * cy));
    for (let c = 0; c < cs; c++) for (let b = 0; b < cs; b++) for (let a = 0; a < cs; a++) {
      const i = I * cs + a, j = J * cs + b, k = K * cs + c; let mask = 0;
      for (let q = 0; q < 8; q++) { const v = val[(i + (q & 1)) + NX * (j + ((q >> 1) & 1)) + NXY * (k + (q >> 2))]; cvv[q] = v; if (v < 0) mask |= 1 << q; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [e0, e1] of EDGES) {
        const v0 = cvv[e0], v1 = cvv[e1]; if ((v0 < 0) === (v1 < 0)) continue;
        const t = v0 / (v0 - v1);
        sx += (e0 & 1) + ((e1 & 1) - (e0 & 1)) * t; sy += ((e0 >> 1) & 1) + (((e1 >> 1) & 1) - ((e0 >> 1) & 1)) * t; sz += (e0 >> 2) + ((e1 >> 2) - (e0 >> 2)) * t; n++;
      }
      cell[i + MX * j + MXY * k] = pos.length / 3;
      pos.push(x0 + (i + sx / n) * h, y0 + (j + sy / n) * h, z0 + (k + sz / n) * h);
    }
  }
  // quads across sign-changing grid edges
  const idx = [], P3 = pos;
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const dac = (P3[a * 3] - P3[c * 3]) ** 2 + (P3[a * 3 + 1] - P3[c * 3 + 1]) ** 2 + (P3[a * 3 + 2] - P3[c * 3 + 2]) ** 2;
    const dbd = (P3[b * 3] - P3[d * 3]) ** 2 + (P3[b * 3 + 1] - P3[d * 3 + 1]) ** 2 + (P3[b * 3 + 2] - P3[d * 3 + 2]) ** 2;
    if (flip) { const t = b; b = d; d = t; }
    if (dac < dbd) idx.push(a, b, c, a, c, d); else idx.push(a, b, d, b, c, d);
  };
  const C = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= MX || j >= ny - 1 || k >= nz - 1) ? -1 : cell[i + MX * j + MXY * k];
  for (const ci of near) {
    const I = ci % cx, J = Math.floor(ci / cx) % cy, K = Math.floor(ci / (cx * cy));
    for (let c = 0; c < cs; c++) for (let b = 0; b < cs; b++) for (let a = 0; a < cs; a++) {
      const i = I * cs + a, j = J * cs + b, k = K * cs + c, v0 = val[i + NX * j + NXY * k], in0 = v0 < 0;
      if (in0 !== (val[i + 1 + NX * j + NXY * k] < 0)) quad(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !in0);
      if (in0 !== (val[i + NX * (j + 1) + NXY * k] < 0)) quad(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !in0);
      if (in0 !== (val[i + NX * j + NXY * (k + 1)] < 0)) quad(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !in0);
    }
  }
  return { pos: new Float32Array(pos), idx, F, listAt };
}

// ---- weights helpers ----------------------------------------------------------------------------------------------------------------------------------
// skin weights along a chain of joints: each segment belongs to a bone, cross-fading half way at every joint over `bl` metres
function chainW(pts, bones, par = -1, child = -1, bl = 0.04) {
  const segs = [];
  for (let i = 0; i < bones.length; i++) { const a = pts[i], d = pts[i + 1].clone().sub(a), len = d.length(); segs.push({ a, d: d.divideScalar(len || 1), len }); }
  return (x, y, z, add) => {
    let best = 0, bd = Infinity, bu = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i], px = x - s.a.x, py = y - s.a.y, pz = z - s.a.z, u = px * s.d.x + py * s.d.y + pz * s.d.z, uc = clamp(u, 0, s.len);
      const ex = px - s.d.x * uc, ey = py - s.d.y * uc, ez = pz - s.d.z * uc, dd = ex * ex + ey * ey + ez * ez;
      if (dd < bd) { bd = dd; best = i; bu = u; }
    }
    const s = segs[best], prev = best > 0 ? bones[best - 1] : par, next = best < bones.length - 1 ? bones[best + 1] : child;
    const wp = prev >= 0 ? 0.5 * (1 - sstep(-bl, bl, bu)) : 0, wn = next >= 0 ? 0.5 * sstep(s.len - bl, s.len + bl, bu) : 0;
    add(bones[best], 1 - wp - wn); if (wp > 0) add(prev, wp); if (wn > 0) add(next, wn);
  };
}

// ---- layers (materials as vertex data: colour, roughness, metal, glow, wet, detail channels pores/weave/grain/strands) --------------------------------
function layer(color, rough, o = {}) { return { c: new THREE.Color(color), rough, metal: o.metal || 0, emis: o.emis || 0, wet: o.wet || 0, det: o.det || [1, 0, 0, 0], cn: o.cn ?? 0.06, cf: o.cf ?? 18 }; }

// ---- the body plans --------------------------------------------------------------------------------------------------------------------------------------
const SKINS = ['#f6d6c4', '#f1c7a6', '#e9bc94', '#e0ac87', '#d29c72', '#c68863', '#a76c47', '#8d5a3a', '#7f4d2f', '#5c3720', '#46291a'];
export const SKIN_TONES = SKINS;
// outfit presets: outfit: 'casual' etc. (an object with preset: 'casual' merges your fields over it)
export const OUTFITS = {
  casual: { shirt: 'short', trousers: 'long', boots: 'shoes', belt: true },
  formal: { shirt: 'long', jacket: true, trousers: 'long', boots: 'shoes', tie: true, belt: false, colors: { jacket: '#23262e', trousers: '#23262e', shirt: '#eceae4', accent: '#6b1f2a', boots: '#151210' } },
  adventurer: { shirt: 'long', jacket: true, trousers: 'long', boots: true, belt: true, backpack: true, hat: 'brim', colors: { jacket: '#5b4a33', trousers: '#4a4234', hat: '#4a3b2a' } },
  armour: { shirt: 'long', trousers: 'long', boots: true, armour: 'full', hat: 'helmet', belt: true, cape: true, held: 'sword', colors: { accent: '#7a1f1f' } },
  uniform: { shirt: 'long', jacket: true, trousers: 'long', boots: true, belt: true, hat: 'cap', colors: { jacket: '#1f2b45', trousers: '#1f2b45', hat: '#1f2b45', accent: '#c9a54a' } },
  swimwear: { shirt: false, trousers: 'trunks', boots: false, belt: false, colors: { trousers: '#1d6fa3' } },
  winter: { shirt: 'long', coat: true, trousers: 'long', boots: true, hat: 'beanie', scarf: true, gloves: true, colors: { coat: '#7a2e2e', hat: '#d9d2c3', accent: '#d9d2c3' } },
  athletic: { shirt: 'tank', trousers: 'shorts', boots: 'shoes', belt: false, colors: { shirt: '#e8e6e0', trousers: '#22262e' } },
  dress: { shirt: 'tank', trousers: false, skirt: 'long', boots: 'shoes', belt: false, necklace: true, earrings: true },
  hero: { shirt: 'long', trousers: 'long', boots: true, belt: true, cape: true, colors: { accent: '#8c1d24' } },
  robe: { robe: true, belt: true, hood: true, boots: false },
};
const HAIRS = ['#1d1510', '#3b2716', '#5e3d22', '#8a6136', '#b98d55', '#2a2a2a', '#6b2f1a'];
const CLOTH = ['#3d4a5c', '#5a4632', '#6b2e2e', '#2f4a3a', '#4b4b52', '#7a6a4f', '#283040', '#5c5045'];
const EYES = ['#4a3220', '#2f5d7a', '#3f6b3a', '#6b5a2a', '#2a2a2a', '#5d7d8c'];

function resolve(o) {
  if (o.kind && !FIGURE_KINDS.includes(o.kind) && !['zombie', 'dog', 'wolf'].includes(o.kind)) console.warn(`createFigure: unknown kind '${o.kind}', using 'human'. Kinds: ${FIGURE_KINDS.join(', ')} (or style: 'chibi')`);
  if (typeof o.outfit === 'string' || (o.outfit && o.outfit.preset)) { const name = typeof o.outfit === 'string' ? o.outfit : o.outfit.preset, P = OUTFITS[name];
    if (!P) console.warn(`createFigure: unknown outfit preset '${name}'. Presets: ${Object.keys(OUTFITS).join(', ')}`);
    const own = typeof o.outfit === 'object' ? o.outfit : {}; o = { ...o, outfit: { ...(P || {}), ...own }, colors: { ...((P && P.colors) || {}), ...(o.colors || {}) } }; }
  if (o.hair && !HAIR_STYLES.includes(o.hair)) console.warn(`createFigure: unknown hair '${o.hair}'. Styles: ${HAIR_STYLES.join(', ')}`);
  const kind = FIGURE_KINDS.includes(o.kind) ? o.kind : (o.kind === 'zombie' ? 'undead' : o.kind === 'dog' || o.kind === 'wolf' ? 'quadruped' : 'human');
  const seed = o.seed ?? 1, R = rng(seed * 7.13 + kind.length * 31), pick = a => a[Math.floor(R() * a.length) % a.length];
  let fem = typeof o.build === 'number' ? o.build : o.build === 'female' ? 1 : o.build === 'male' ? 0 : o.build === 'neutral' ? 0.5 : (R() < 0.5 ? 1 : 0);
  const K = {
    human: {}, heavy: { belly: 1, limbs: 1.12, shoulders: 1.06, hips: 1.14, fat: 1 }, thin: { limbs: 0.74, shoulders: 0.92, hips: 0.92, gaunt: 0.4 },
    muscular: { muscle: 1, limbs: 1.12, shoulders: 1.12, hips: 0.98 }, teen: { height: 1.6, head: 1.1, limbs: 0.9, shoulders: 0.9, hips: 0.92, youth: 0.45 },
    child: { height: 1.22, head: 1.3, limbs: 0.86, shoulders: 0.84, hips: 0.86, legs: 0.9, youth: 1 },
    elder: { hunch: 0.42, limbs: 0.86, age: 1, belly: 0.25, gaunt: 0.3 },
    creature: { hunch: 0.85, arms: 1.32, limbs: 0.8, gaunt: 0.9, claws: 1, monster: 1, height: 1.9 },
    undead: { hunch: 0.35, arms: 1.06, limbs: 0.82, gaunt: 1, rot: 1 }, drowned: { bloat: 1, wet: 0.85, barnacles: 1, seaweed: 1, rot: 0.4 },
    robot: { plan: 'robot' }, clockwork: { plan: 'robot', brass: 1 }, quadruped: { plan: 'quad', height: 0.8 },
  }[kind];
  if (kind === 'creature' || kind === 'robot' || kind === 'clockwork' || kind === 'muscular') fem = Math.min(fem, kind === 'muscular' && o.build !== undefined ? fem : 0.3);
  const g = (n, d) => o[n] ?? K[n] ?? d;
  const S = {
    kind, seed, plan: K.plan || 'biped', fem, detail: o.detail || 'high',
    height: o.height ?? K.height ?? (K.plan === 'quad' ? 0.8 : lerp(1.79, 1.66, fem) * (0.96 + 0.08 * R())),
    shoulders: g('shoulders', 1) * (0.96 + 0.08 * R()), hips: g('hips', 1) * (0.96 + 0.08 * R()), head: g('head', 1), limbs: g('limbs', 1) * (0.95 + 0.1 * R()),
    arms: g('arms', 1), legs: g('legs', 1), belly: g('belly', R() < 0.25 ? 0.3 * R() : 0), muscle: g('muscle', 0.3 + 0.4 * R()), hunch: g('hunch', 0), bloat: g('bloat', 0),
    fat: K.fat || 0, gaunt: K.gaunt || 0, youth: K.youth || 0, age: K.age || 0, claws: K.claws || 0, monster: K.monster || 0, rot: K.rot || 0, brass: K.brass || 0,
    barnacles: K.barnacles || 0, seaweed: K.seaweed || 0, wet: o.wet ?? K.wet ?? 0,
    face: { nose: 0.85 + 0.3 * R(), noseW: 0.85 + 0.3 * R(), jaw: 0.9 + 0.2 * R(), cheek: 0.85 + 0.3 * R(), brow: 0.8 + 0.4 * R(), lips: 0.85 + 0.3 * R(), eyes: 0.95 + 0.1 * R(), chin: 0.8 + 0.4 * R(), eyeFold: (r => r < 0.25 ? 0.5 + 2 * r : 0)(rng(seed * 13.7 + 5)()), ...(o.face || {}) },
    hair: o.hair ?? (kind === 'robot' || kind === 'clockwork' || kind === 'quadruped' ? 'bald' : kind === 'undead' || kind === 'creature' ? (R() < 0.5 ? 'bald' : 'short') : fem > 0.5 ? pick(['long', 'long', 'bun', 'ponytail', 'bob', 'wavy', 'braids', 'curly', 'afro']) : kind === 'child' ? pick(['short', 'curly', 'short']) : pick(['short', 'short', 'buzz', 'curly', 'bald', 'pixie', 'afro'])),
    beard: o.beard ?? (fem < 0.5 && (kind === 'human' || kind === 'elder' || kind === 'heavy') && R() < 0.35),
  };
  const of = o.outfit || {}, people = S.plan === 'biped', rag = of.ragged ?? (kind === 'undead' ? 0.9 : kind === 'drowned' ? 0.7 : kind === 'creature' ? 1 : 0);
  S.outfit = people ? {
    shirt: of.shirt ?? (kind === 'creature' ? false : pick(['long', 'long', 'short'])), trousers: of.trousers ?? (kind === 'creature' ? 'shorts' : 'long'),
    jacket: of.jacket ?? false, coat: of.coat ?? (kind === 'elder' && R() < 0.6), robe: of.robe ?? false,
    belt: of.belt ?? (kind !== 'creature' && kind !== 'undead' && kind !== 'drowned'),
    boots: of.boots ?? (kind !== 'undead' && kind !== 'drowned' && kind !== 'creature'),
    backpack: of.backpack ?? false, hood: of.hood ?? false, hat: of.hat ?? false, goggles: of.goggles ?? false,
    armour: of.armour ?? false, held: of.held ?? false, ragged: rag,
    skirt: of.skirt ?? false, cape: of.cape ?? false, glasses: of.glasses ?? false, earrings: of.earrings ?? false, necklace: of.necklace ?? false, scarf: of.scarf ?? false, tie: of.tie ?? false, gloves: of.gloves ?? false,
  } : { held: of.held ?? false, ragged: 0, hat: kind !== 'quadruped' ? of.hat ?? false : false, armour: of.armour ?? false };
  const c = o.colors || {}, skin0 = kind === 'undead' ? pick(['#9aa38a', '#8e9a8a', '#a7a08a']) : kind === 'drowned' ? '#a9b8bb' : kind === 'creature' ? pick(['#6f7a5c', '#5d6b6e', '#7a6458']) : pick(SKINS);
  S.colors = {
    skin: c.skin || skin0, hair: c.hair || (S.age ? pick(['#bdb8b0', '#d6d2cb', '#8d8a85']) : pick(HAIRS)), eyes: c.eyes || (kind === 'creature' ? '#e8c020' : kind === 'drowned' ? '#c9d4d0' : pick(EYES)),
    lips: c.lips || null, shirt: c.shirt || pick(['#d9d2c3', '#8a9bb0', '#a33c32', '#e3e0d5', '#5a6b4e', '#c4a46a']), coat: c.coat || pick(CLOTH), trousers: c.trousers || pick(['#2e3440', '#4a3d2f', '#3b4a3a', '#55504a', '#22262e']),
    boots: c.boots || pick(['#2b1f17', '#3d2b1d', '#1e1e1e']), hat: c.hat || pick(['#2a241e', '#3b3026', '#5a4a35']), metal: c.metal || (S.brass ? '#b5893f' : '#9ba2a8'),
    accent: c.accent || '#a8802e', fur: c.fur || pick(['#6d655c', '#4a4038', '#8a7a66', '#2f2b28']), glow: c.glow || (kind === 'robot' ? '#4fd8ff' : '#ffb347'),
    jacket: c.jacket || c.coat || pick(['#27496d', '#9e2a2b', '#2d4739', '#b86b28', '#343a40', '#4a3b2c']), belt: c.belt || '#382518',
    skirt: c.skirt || pick(['#6b2e4a', '#2f3e5c', '#5a4632', '#8a3b2e', '#2f4a3a', '#c9b48a']), cape: c.cape || c.accent || '#7a1f1f',
  };
  if (S.outfit.skirt && of.trousers === undefined) S.outfit.trousers = false;
  S.hairCards = o.hairCards !== false && !['bald', 'buzz'].includes(S.hair) && S.plan === 'biped';
  S.cloth = o.cloth !== false;
  return S;
}

function build(S) {
  PR = [];
  const bones = [], bi = {}, paints = [], props = [], anchors = {}, regions = [], marks = {};
  const bone = (name, parent, p) => { bi[name] = bones.length; bones.push({ name, parent, p: p.clone() }); return bones.length - 1; };
  const L = {
    skin: layer(S.colors.skin, 0.62, { det: [0.35, 0, 0, 0], cn: S.rot ? 0.2 : 0.045, cf: 14, wet: S.wet * 0.75 }),
    lips: layer(S.colors.lips || new THREE.Color(S.colors.skin).lerp(new THREE.Color(S.rot ? '#5d5a66' : '#a4524e'), S.rot ? 0.45 : 0.32).getStyle(), 0.48, { det: [0.35, 0, 0, 0], cn: 0.03, wet: 0.16 }),
    mouth: layer('#3a1418', 0.55, { det: [0, 0, 0, 0], cn: 0, wet: 0.45 }), nail: layer(new THREE.Color(S.colors.skin).lerp(new THREE.Color('#f0d0c8'), 0.45).getStyle(), 0.34, { det: [0, 0, 0, 0], wet: 0.25 }),
    claw: layer('#2a2420', 0.35, { det: [0, 0, 1, 0] }), hair: layer(S.hairCards ? new THREE.Color(S.colors.hair).multiplyScalar(0.62).getStyle() : S.colors.hair, S.hairCards ? 0.7 : 0.54, { det: [0, 0, 0, 1], cn: 0.12, cf: 42 }),
    shirt: layer(S.colors.shirt, 0.88, { det: [0, 1, 0, 0], cn: 0.04 }), trousers: layer(S.colors.trousers, 0.86, { det: [0, 1, 0, 0], cn: 0.045 }),
    jacket: layer(S.colors.jacket, 0.64, { det: [0, 0.75, 0.25, 0], cn: 0.035, wet: 0.08 }),
    coat: layer(S.colors.coat, 0.82, { det: [0, 0.7, 0.3, 0], cn: 0.04 }),
    boots: layer(S.colors.boots, 0.44, { det: [0, 0, 1, 0], cn: 0.07 }), sole: layer('#151210', 0.82, { det: [0, 0, 1, 0] }),
    hat: layer(S.colors.hat, 0.8, { det: [0, 0.45, 0.35, 0] }), helmet: layer(S.colors.hat, 0.26, { det: [0, 0, 0.15, 0], wet: 0.55 }),
    lens: layer('#1b2e44', 0.06, { metal: 0.35, det: [0, 0, 0, 0], wet: 0.95, cn: 0 }),
    metal: layer(S.colors.metal, 0.3, { metal: 1, det: [0, 0, 0.25, 0], cn: 0.08, cf: 9 }), dark: layer('#2a2c30', 0.48, { metal: 0.65, det: [0, 0, 0.4, 0] }),
    glow: layer(S.colors.glow, 0.3, { emis: 3, det: [0, 0, 0, 0], cn: 0 }), leather: layer(S.colors.belt, 0.5, { det: [0, 0, 1, 0], cn: 0.06 }),
    accentL: layer(S.colors.accent, 0.55, { det: [0, 1, 0, 0], cn: 0.03 }),
    barnacle: layer('#cfc8b8', 0.9, { det: [1, 0, 1, 0], cn: 0.25, cf: 60 }), fur: layer(S.colors.fur, 0.72, { det: [0, 0, 0, 1], cn: 0.12, cf: 12 }),
    nose: layer('#1d1a19', 0.3, { det: [1, 0, 0, 0], wet: 0.6 }),
  };
  const ctx = { bone, bi, L, paints, props, anchors, regions, marks };
  if (S.plan === 'quad') quadruped(S, ctx);
  else ctx.J = biped(S, ctx);
  return { bones, bi, prims: PR, layers: L, paints, props, anchors, regions, marks, face: ctx.face || null, er: ctx.er || 0.0114, J: ctx.J || null };
}

// shared biped skeleton (people, creatures, robots): returns joint positions and frames in reference metres (1.75 m adult)
function bipedJoints(S, bone) {
  const fem = S.fem, hip = S.hips * (1 + 0.1 * fem - 0.03 + S.fat * 0.08), sh = S.shoulders * (1 - 0.13 * fem), legL = 0.9 * S.legs, h = S.hunch;
  const J = { fem, hip, sh, legL, ankY: 0.085, hs: S.head };
  J.kneeY = J.ankY + (legL - J.ankY) * 0.5;
  J.hips = V(0, legL + 0.05, 0);
  J.qs = qX(h * 0.22); J.qc = J.qs.clone().multiply(qX(h * 0.42)); J.qn = J.qc.clone().multiply(qX(h * 0.25)); J.qh = qX(h * 0.12 - 0.02);
  J.spine = J.hips.clone().add(V(0, 0.1, -0.01));
  J.chest = J.spine.clone().add(V(0, 0.2, 0).applyQuaternion(J.qs));
  J.neck = J.chest.clone().add(V(0, 0.205, -0.015).applyQuaternion(J.qc));
  J.head = J.neck.clone().add(V(0, 0.1 * (S.youth ? 0.8 : 1), 0.012).applyQuaternion(J.qn));
  const C = (x, y, z) => J.chest.clone().add(V(x, y, z).applyQuaternion(J.qc));
  bone('hips', null, J.hips); bone('spine', 'hips', J.spine); bone('chest', 'spine', J.chest); bone('neck', 'chest', J.neck); bone('head', 'neck', J.head);
  J.Hc = V(0, 0.075, 0.02);
  J.H = (x, y, z) => J.head.clone().add(V(x, y, z).add(J.Hc).multiplyScalar(J.hs).applyQuaternion(J.qh));
  bone('jaw', 'head', J.H(0, -0.022, -0.004));
  J.side = {};
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R', d = V(0.5 * s, -0.866, 0.06 * h).normalize(), al = S.arms;
    const clav = C(0.022 * s, 0.15, 0.012), shJ = C(0.172 * s * sh, 0.163, -0.022), elb = shJ.clone().addScaledVector(d, 0.29 * al), wr = elb.clone().addScaledVector(d, 0.255 * al);
    const hsz = (1 - 0.1 * fem) * (S.youth ? 0.92 : 1) * (S.monster ? 1.25 : 1), hEnd = wr.clone().addScaledVector(d, 0.19 * hsz);
    const w = V(0, 0, 1), n = new THREE.Vector3().crossVectors(d, w).multiplyScalar(s).normalize(), wv = new THREE.Vector3().crossVectors(n, d).multiplyScalar(s).normalize();
    const hipJ = V(0.088 * s * hip, legL, 0), knee = V(0.092 * s * hip, J.kneeY, 0.012), ank = V(0.094 * s * hip, J.ankY, -0.012);
    const fs = (1 - 0.1 * fem) * (S.youth ? 0.92 : 1), ball = V(0.1 * s * hip, 0.024, 0.122 * fs), toe = V(0.103 * s * hip, 0.022, 0.19 * fs);
    J.side[s] = { X, d, clav, shJ, elb, wr, hEnd, n, wv, hsz, hipJ, knee, ank, ball, toe, fs };
    bone('shoulder' + X, 'chest', clav); bone('upperArm' + X, 'shoulder' + X, shJ); bone('lowerArm' + X, 'upperArm' + X, elb); bone('hand' + X, 'lowerArm' + X, wr);
    bone('thigh' + X, 'hips', hipJ); bone('shin' + X, 'thigh' + X, knee); bone('foot' + X, 'shin' + X, ank); bone('toe' + X, 'foot' + X, ball);
  }
  return J;
}

function hand(s, sd, J, S, ctx, robot) {
  const { bone, bi, L } = ctx, X = sd.X, d = sd.d, n = sd.n, wv = sd.wv, hz = sd.hsz, lm = S.limbs * (1 - 0.08 * J.fem);
  const at = (a, b, c) => sd.wr.clone().addScaledVector(d, a * hz).addScaledVector(wv, b * hz).addScaledVector(n, c * hz);
  const basis = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(wv, d, n));
  const handW = chainW([sd.elb, sd.wr, sd.hEnd], [bi['lowerArm' + X], bi['hand' + X]], -1, -1, 0.025);
  const fat = 1 + S.fat * 0.12 + S.bloat * 0.15;
  if (robot) rbox(at(0.047, 0, 0), V(0.04 * hz, 0.045 * hz, 0.014 * hz), basis, 0.008, { w: bi['hand' + X], l: 'metal', k: 0.002, ws: 0.2, zone: 'hand', side: s });
  else rbox(at(0.047, 0, 0.001), V(0.037 * hz * lm * fat, 0.043 * hz, 0.0125 * hz * fat), basis, 0.011 * hz, { w: handW, k: 0.008, zone: 'hand', side: s });
  if (!robot) { ell(at(0.028, 0.021, 0.008), V(0.018 * hz, 0.029 * hz, 0.015 * hz), basis.clone().multiply(qE(0, 0, 0.45)), { w: handW, k: 0.01, zone: 'hand', side: s }); // thenar pad
    ell(at(0.04, -0.024, 0.006), V(0.012 * hz, 0.03 * hz, 0.011 * hz), basis, { w: handW, k: 0.01, zone: 'hand', side: s });                                     // the pinky-side heel
    ell(at(0.088, 0, -0.004), V(0.036 * hz * lm, 0.009 * hz, 0.011 * hz), basis, { w: handW, k: 0.008, zone: 'hand', side: s }); }                                  // knuckle ridge
  const F = [['index', 0.026, 0.091, [0.04, 0.025, 0.02], 0.13], ['middle', 0.008, 0.094, [0.045, 0.028, 0.021], 0.03], ['ring', -0.009, 0.091, [0.042, 0.026, 0.02], -0.07], ['pinky', -0.025, 0.084, [0.033, 0.02, 0.018], -0.2]];
  const fl = S.monster ? 1.3 : 1, low = S.detail === 'low';
  const mk = (name, base, dir0, lens, r0, curl0) => {
    let p = base.clone(), dir = dir0.clone().normalize(); const pts = [p.clone()], ids = [];
    for (let k = 0; k < 3; k++) { const c = curl0 + k * 0.12; dir.applyAxisAngle(new THREE.Vector3().crossVectors(dir, n).normalize(), -c); p = p.clone().addScaledVector(dir, lens[k] * hz * fl); pts.push(p); }
    for (let k = 0; k < 3; k++) ids.push(bone(name + (k + 1) + X, k ? name + k + X : 'hand' + X, pts[k]));
    const w = chainW(pts, ids, bi['hand' + X], -1, 0.007);
    for (let k = 0; k < 3; k++) {
      const r1 = r0 * (1 - k * 0.11) * hz * lm * fat, r2 = r0 * (1 - (k + 1) * 0.11) * hz * lm * fat;
      if (robot) { cone(pts[k], pts[k + 1], r1 * 0.9, r1 * 0.9, { w: ids[k], l: k === 1 ? 'dark' : 'metal', k: 0.001, ws: 0.15, zone: 'hand', side: s }); continue; }
      if (!low) cone(pts[k], pts[k + 1], r1, r2, { w, k: 0.0045, zone: 'hand', side: s });
    }
    if (low) cone(pts[0], pts[3], r0 * hz * lm * 1.15, r0 * hz * 0.9, { w, k: 0.006, zone: 'hand', side: s });
    const tipDir = pts[3].clone().sub(pts[2]).normalize();
    if (S.claws) cone(pts[3].clone().addScaledVector(tipDir, -0.004), pts[3].clone().addScaledVector(tipDir, 0.022).addScaledVector(n, 0.006), 0.0055, 0.0012, { w: ids[2], l: 'claw', k: 0.002, zone: 'hand', side: s });
    else if (!robot && !low && name !== 'thumb') ell(pts[3].clone().addScaledVector(tipDir, -0.009 * hz).addScaledVector(n, -0.0045 * hz * fat), V(0.0062 * hz, 0.008 * hz, 0.0022 * hz), basis, { w: ids[2], l: 'nail', k: 0.002, zone: 'hand', side: s });
  };
  for (const [name, wo, lo, lens, spl] of F) {
    const dir = d.clone().multiplyScalar(Math.cos(spl)).addScaledVector(wv, Math.sin(spl));
    mk(name, at(lo, wo, 0), dir, lens, 0.0086, 0.1);
  }
  mk('thumb', at(0.02, 0.022, 0.012), d.clone().multiplyScalar(0.86).addScaledVector(wv, 0.2).addScaledVector(n, 0.5), [0.03, 0.025, 0.02], 0.0108, 0.16);
  // the grip anchor: palm centre, +Y along the fingers, +Z thumb side
  const anchor = { bone: 'hand' + X, p: at(0.075, 0.004, 0.026), q: basis.clone() };
  return anchor;
}

function face(S, J, ctx) {
  const { bone, bi, L, paints, props } = ctx, F = S.face, fem = J.fem, hs = J.hs, H = J.H, qh = J.qh;
  const cr = S.youth ? 1.06 : 1, mon = S.monster, rot = S.rot, gaunt = S.gaunt, bl = S.bloat;
  const qW = (x, y, z) => qh.clone().multiply(qE(x, y, z));
  const Rr = (x, y, z) => V(x, y, z).multiplyScalar(hs);
  const inv = qh.clone().invert(), my = -0.0495;
  const mw0 = 0.0215 * (mon ? 1.3 : 1), local = (x, y, z) => V(x, y, z).sub(J.head).applyQuaternion(inv).divideScalar(hs).sub(J.Hc);
  // face rig: small bones under the skin (brows, mouth corners, lips, cheeks) that expressions and visemes move like blend shapes (soft gaussian weights)
  const FB = [];
  if (S.plan === 'biped' && S.kind !== 'robot' && S.kind !== 'clockwork') {
    const fb = (name, parent, c, r, band = 0) => { const i = bone(name, parent, H(c.x, c.y, c.z)); FB.push({ i, c, r2: r * r, band }); };
    for (const s of [1, -1]) { const X = s > 0 ? 'L' : 'R';
      fb('browIn' + X, 'head', V(0.015 * s, 0.027, 0.083), 0.0125); fb('browOut' + X, 'head', V(0.041 * s, 0.024, 0.075), 0.0135);
      fb('mouth' + X, 'head', V(0.0215 * s, my, 0.087), 0.0115); fb('cheek' + X, 'head', V(0.036 * s, -0.021, 0.066), 0.016); }
    fb('lipU', 'head', V(0, my + 0.0045, 0.095), 0.0085, 1); fb('lipL', 'jaw', V(0, my - 0.0055, 0.092), 0.0085, -1);
    ctx.face = { my, names: ['browInL', 'browOutL', 'mouthL', 'cheekL', 'browInR', 'browOutR', 'mouthR', 'cheekR', 'lipU', 'lipL'], jawFamily: [bi.jaw, bi.lipL] };
  }
  const headW = (x, y, z, add) => { // jaw takes the face below the mouth line: a sharp split between the lips, a soft one across the cheeks (they stretch, not tear); the neck takes the throat
    const p = local(x, y, z), side = sstep(mw0 * 0.95, mw0 * 1.8, Math.abs(p.x));
    const jw = sstep(my + 0.0006 + 0.006 * side, my - 0.0018 - 0.026 * side, p.y) * sstep(-0.045, -0.005, p.z) * (1 - sstep(-0.095, -0.13, p.y) * (1 - sstep(0.0, 0.06, p.z)));
    const nk = sstep(-0.07, -0.14, p.y) * (1 - sstep(0.02, 0.07, p.z)) * 0.9;
    let G = 0; const front = sstep(0.035, 0.06, p.z);
    if (FB.length && front > 0) for (const f of FB) { const d2 = (p.x - f.c.x) ** 2 + (p.y - f.c.y) ** 2 + (p.z - f.c.z) ** 2; if (d2 < f.r2 * 4) { const g = Math.exp(-d2 / f.r2) * front * 0.9 * (f.band ? sstep(0.0008, 0.0042, (p.y - my) * f.band) : (1 - 0.85 * (1 - sstep(0.0012, 0.005, Math.abs(p.y - my))) * (1 - sstep(mw0 * 0.6, mw0 * 1.2, Math.abs(p.x))))); if (g > 0.01) { f.g = g; G += g; } else f.g = 0; } else f.g = 0; }
    const k = G > 0.92 ? 0.92 / G : 1, rest = 1 - G * k;
    add(bi.head, (1 - jw) * (1 - nk) * rest); if (jw > 0) add(bi.jaw, jw * (1 - nk) * rest); if (nk > 0) add(bi.neck, nk);
    if (G > 0) for (const f of FB) if (f.g > 0) add(f.i, f.g * k * (1 - nk));
  };
  // where the head/jaw split is the mouth itself (between the lips, on the front): only there is it painted as the dark lip line
  if (ctx.marks) ctx.marks.mouth = (x, y, z) => { const p = local(x, y, z); return (1 - sstep(mw0 * 0.85, mw0 * 1.05, Math.abs(p.x))) * sstep(0.06, 0.078, p.z) * (1 - sstep(0.012, 0.02, Math.abs(p.y - my))); };
  const o = (x = {}) => ({ w: headW, k: 0.012, zone: 'head', ...x });
  const jaw = F.jaw * (1 - 0.14 * fem) * (S.youth ? 0.82 : 1) * (mon ? 1.2 : 1), fb = 1 + bl * 0.12;
  ell(H(0, 0.028, -0.012), Rr(0.073 * cr, 0.088 * cr, 0.097 * cr), qh, o({ k: 0.02 }));                        // cranium
  ell(H(0, 0.0, 0.026), Rr(0.06 * fb, 0.082, 0.07), qh, o({ k: 0.018 }));                                     // face plate
  for (const s of [1, -1]) {
    ell(H(0.042 * s, -0.013, 0.05), Rr(0.018 * F.cheek * fb, 0.015, 0.02), qW(0, 0.5 * s, 0), o({ k: 0.016 }));           // cheekbone
    if (gaunt > 0.2) ell(H((0.069 - 0.011 * gaunt) * s, -0.04, 0.04), Rr(0.012, 0.02, 0.018), qh, o({ sub: true, k: 0.016 }));   // hollow cheek: a dent in the side of the face under the cheekbone, deeper the gaunter
    else ell(H(0.033 * s, -0.034, 0.06), Rr(0.016 * F.cheek * fb, 0.017, 0.012), qh, o({ k: 0.02 }));                   // soft cheek
    ell(H(0.042 * s * jaw, -0.058, -0.002), Rr(0.016, 0.028, 0.024), qW(0, 0.3 * s, 0), o({ k: 0.018 }));                // jaw angle
    // brow ridge (refined human anatomy: subtle arch instead of protruding shelf)
    cone(H(0.044 * s, 0.023, 0.072), H(0.011 * s, 0.0255, 0.0815), 0.0042 * hs * (0.65 + 0.35 * F.brow) * (1.05 - 0.35 * fem), 0.005 * hs * (0.65 + 0.4 * F.brow) * (1.05 - 0.4 * fem) * (mon ? 1.7 : 1), o({ k: 0.014 }));
    // eye socket and the eye, its lids (recessed naturally into orbital cavity)
    const er = 0.0114 * hs * F.eyes * (S.youth ? 1.05 : 1), ec = H(0.0305 * s, 0.006, 0.0725);
    ell(H(0.031 * s, 0.0055, 0.0835), Rr(0.0148 * F.eyes, 0.0058 * F.eyes * (S.youth ? 1.12 : 1), 0.013), qW(0, 0.28 * s, -0.05 * s), o({ sub: true, k: rot ? 0.008 : 0.004, l: 'skin' }));
    if (rot || mon) ell(H(0.031 * s, 0.006, 0.08), Rr(0.02, 0.014, 0.014), qh, o({ sub: true, k: 0.01 }));
    cone(H(0.044 * s, 0.013, 0.075), H(0.019 * s, 0.014, 0.0825), 0.002 * hs, 0.0024 * hs, o({ k: 0.004 }));          // lid crease fold
    const eid = bone('eye' + (s > 0 ? 'L' : 'R'), 'head', ec), lid = bone('lid' + (s > 0 ? 'L' : 'R'), 'head', ec);
    eyeProps(props, ec, er, eid, lid, bi.head, S, qh); ctx.er = er;
    // ear
    const ear = H(0.073 * s, -0.004, -0.01);
    if (mon) cone(ear, H(0.11 * s, 0.035, -0.03), 0.014 * hs, 0.002, o({ k: 0.006 }));
    else { ell(ear, Rr(0.011, 0.029 * (S.age ? 1.12 : 1), 0.018), qW(-0.15, 0.35 * s, 0.15 * s), o({ k: 0.006 })); ell(H(0.08 * s, 0.0, -0.005), Rr(0.006, 0.014, 0.008), qW(0, 0.35 * s, 0), o({ sub: true, k: 0.003 })); }
    // nose wing (slimmer, natural nostril flare)
    ell(H(0.0094 * s * F.noseW, -0.0295, 0.0915), Rr(0.0056 * F.noseW, 0.0048, 0.0058), qh, o({ k: 0.0045 }));
    // brows, soft orbital shading, and natural cheek warmth
    if (!rot) paints.push({ c: H(0.03 * s, 0.0245, 0.084), r: Rr(0.02, 0.0036 + 0.0018 * (1 - fem), 0.018), q: qW(0, 0, -0.14 * s), color: new THREE.Color(S.colors.hair).multiplyScalar(0.68), amt: 0.82, l: 'skin', n: 0.35 });
    paints.push({ c: ec.clone().add(V(0, 0.003, 0.01).applyQuaternion(qh)), r: Rr(0.019, 0.012, 0.019), color: new THREE.Color(rot ? '#3a3236' : '#6c423a'), amt: rot ? 0.68 : 0.22, l: 'skin' });
    paints.push({ c: H(0.04 * s, -0.024, 0.068), r: Rr(0.024, 0.018, 0.02), color: new THREE.Color(rot ? '#55606a' : '#c86858'), amt: rot ? 0.25 : 0.04 + 0.055 * fem, l: 'skin' });
  }
  if (!rot && S.plan === 'biped') { // skin colour zones: warm nose tip, ears and cheeks, cooler beard shadow, a darker eyelid crease (amounts scale with how light the skin is)
    const lum = new THREE.Color(S.colors.skin).getHSL({}).l, k = clamp((lum - 0.2) / 0.5, 0.25, 1), warm = new THREE.Color('#c24a3c'), cool = new THREE.Color('#5a5f6a');
    paints.push({ c: H(0, -0.024, 0.104), r: Rr(0.012, 0.012, 0.014), color: warm, amt: 0.12 * k, l: 'skin' });
    for (const s of [1, -1]) paints.push({ c: H(0.075 * s, -0.004, -0.01), r: Rr(0.016, 0.03, 0.022), color: warm, amt: 0.13 * k, l: 'skin' });
    paints.push({ c: H(0, -0.088, 0.072), r: Rr(0.022, 0.016, 0.018), color: warm, amt: 0.06 * k, l: 'skin' });
    if (fem < 0.5 && !S.youth) paints.push({ c: H(0, -0.068, 0.05), r: Rr(0.056, 0.034, 0.05), color: cool, amt: 0.1 * k * (1 - fem), l: 'skin', n: 0.4 });
  }
  ell(H(0, -0.062, 0.03), Rr(0.049 * jaw * fb, 0.034, 0.062), qh, o({ k: 0.016 }));                          // jaw
  ell(H(0, -0.088, 0.071), Rr(0.02 * (1 + 0.2 * (1 - fem)), 0.017, 0.016 * F.chin), qh, o({ k: 0.014 }));     // chin
  ell(H(0, -0.045, 0.073), Rr(0.029, 0.027, 0.025), qh, o({ k: 0.014 }));                                     // muzzle
  // nose
  const nl = F.nose * (S.youth ? 0.75 : 1) * (S.age ? 1.1 : 1);
  if (!(rot && S.kind === 'undead')) {
    cone(H(0, 0.019, 0.085), H(0, -0.019 * nl, 0.085 + 0.021 * nl), 0.005 * hs, 0.0062 * hs * F.noseW, o({ k: 0.0075 }));
    ell(H(0, -0.0235 * nl, 0.0835 + 0.02 * nl), Rr(0.0076 * F.noseW, 0.0072, 0.0074), qh, o({ k: 0.0055 }));
  } else ell(H(0, -0.024, 0.1), Rr(0.009, 0.013, 0.012), qh, o({ sub: true, k: 0.005, l: 'mouth' }));
  for (const s of [1, -1]) { // nostrils: shallow dents, darkened (not holes)
    const nc = H(0.0052 * s, -0.0315 * nl, 0.091 + 0.006 * nl); ell(nc, Rr(0.0023, 0.0014, 0.0016), qh, o({ sub: true, k: 0.0022 }));
    paints.push({ c: nc, r: Rr(0.003, 0.002, 0.0036), q: qh, color: new THREE.Color('#2a1614'), amt: 0.72 });
  }
  // lips and the mouth slit (tighter closed seam so teeth show when talking, not as a resting slit)
  const lf = F.lips * (0.86 + 0.22 * fem) * (rot ? 0.55 : 1) * (S.age ? 0.85 : 1), mw = mw0;
  for (const s of [1, -1]) {
    cone(H(0.02 * s, my + 0.002, 0.086), H(0.0038 * s, my + 0.0036, 0.0955), 0.0028 * hs * lf, 0.0046 * hs * lf, o({ l: 'lips', k: 0.0036 }));
    cone(H(0.0185 * s, my - 0.0022, 0.085), H(0.003 * s, my - 0.0044, 0.094), 0.0032 * hs * lf, 0.0054 * hs * lf, o({ l: 'lips', k: 0.0036 }));
  }
  ell(H(0, my + 0.0036, 0.0965), Rr(0.0052, 0.003, 0.0032), qh, o({ l: 'lips', k: 0.0036 }));                  // upper lip bow
  ell(H(0, my, 0.089), Rr(mw * 0.94, 0.00075 + (rot ? 0.0018 : 0), 0.016), qh, o({ sub: true, k: 0.0025, l: 'mouth' }));
  teethProps(props, H, hs, my, mw, bi, S, qh);
  if (S.beard) {
    ell(H(0, -0.065, 0.042), Rr(0.053 * jaw, 0.041, 0.052), qh, o({ g: 1, l: 'hair', grow: 0.0024, noise: [0.0016, 80], clips: [plane(V(0, 1, 0).applyQuaternion(qh), H(0, -0.032, 0))] }));
    ell(H(0, -0.086, 0.066), Rr(0.028 * jaw, 0.022, 0.024), qh, o({ g: 1, l: 'hair', k: 0.012, noise: [0.0015, 85] }));
    ell(H(0, my, 0.096), Rr(0.023, 0.0105, 0.021), qh, o({ g: 1, sub: true, k: 0.007 }));
  }
  hairCap(S, J, o, H, Rr, qh, qW, bi.head);
}
const plane = (n, p, noise = 0) => [n.x, n.y, n.z, n.dot(p), noise];   // keeps the side where n.(x - p) < 0

function hairCap(S, J, o, H, Rr, qh, qW, headBone) {
  if (S.hair === 'bald') return;
  const cr = S.youth ? 1.06 : 1, hp = { g: 1, l: 'hair', k: 0.008, noise: [0.0014, 95], w: headBone }, cards = S.hairCards;
  if (S.hair === 'mohawk') { ell(H(0, 0.06, -0.01), Rr(0.022, 0.07, 0.1), qh, o({ ...hp, k: 0.012 })); return; }
  if (S.hair === 'buzz') { ell(H(0, 0.03, -0.013), Rr(0.0752 * cr, 0.0905 * cr, 0.0995 * cr), qh, o({ ...hp, noise: [0.0006, 140], clips: [plane(V(0, -1, 0.44).normalize().applyQuaternion(qh), H(0, 0.034, 0.058))] })); return; }
  if (S.hair === 'afro') { ell(H(0, 0.05, -0.016), Rr(0.098 * cr, 0.1 * cr, 0.112 * cr), qh, o({ ...hp, k: 0.02, noise: [0.004, 60], clips: [plane(V(0, -1, 0.5).normalize().applyQuaternion(qh), H(0, 0.03, 0.06))] })); }
  const n = V(0, -1, 0.44).normalize().applyQuaternion(qh);   // hairline: forehead high, nape low
  if (cards) { // strand hair lies on top: the cap is only a thin tinted scalp under it
    ell(H(0, 0.03, -0.013), Rr(0.0748 * cr, 0.0902 * cr, 0.0992 * cr), qh, o({ ...hp, noise: [0.0005, 140], clips: [plane(n, H(0, 0.032, 0.058))] }));
    for (const s of [1, -1]) ell(H(0.062 * s, 0.012, -0.014), Rr(0.012, 0.036, 0.044), qh, o({ ...hp, clips: [plane(V(0, -1, 0).applyQuaternion(qh), H(0, -0.014, 0))] }));
  } else {
  ell(H(0, 0.032, -0.014), Rr(0.078 * cr, 0.094 * cr, 0.102 * cr), qh, o({ ...hp, clips: [plane(n, H(0, 0.032, 0.058))] }));
  // subtle natural front crown volume (hugs the skull cleanly without protruding past the forehead)
  ell(H(0.006, 0.052, 0.002), Rr(0.066 * cr, 0.028 * cr, 0.054 * cr), qW(-0.08, 0.06, -0.04), o({ ...hp, k: 0.016, clips: [plane(V(0, -1, 0.42).normalize().applyQuaternion(qh), H(0, 0.036, 0.058))] }));
  for (const s of [1, -1]) ell(H(0.064 * s, 0.012, -0.014), Rr(0.015, 0.038, 0.046), qh, o({ ...hp, clips: [plane(V(0, -1, 0).applyQuaternion(qh), H(0, -0.014, 0))] }));
  }
  if (S.hair === 'long' && !cards) {
    ell(H(0, -0.048, -0.064), Rr(0.078, 0.135, 0.048), qW(-0.12, 0, 0), o({ ...hp, k: 0.018 }));
    for (const s of [1, -1]) {
      ell(H(0.062 * s, -0.028, -0.032), Rr(0.017, 0.088, 0.038), qW(0.05, 0, 0.06 * s), o({ ...hp, k: 0.016 }));
      cone(H(0.058 * s, 0.005, -0.024), H(0.052 * s, -0.115, -0.03), 0.015 * J.hs, 0.009 * J.hs, o({ ...hp, k: 0.012 }));
    }
  }
  if (S.hair === 'bun') ell(H(0, 0.068, -0.092), Rr(0.032, 0.03, 0.032), qh, o({ ...hp, k: 0.01 }));
  if (S.hair === 'ponytail' && !cards) cone(H(0, 0.042, -0.094), H(0, -0.11, -0.128), 0.02 * J.hs, 0.011 * J.hs, o({ ...hp, k: 0.012 }));
}

// eyes (iris, pupil, sclera), lids that close over them; skinned to eye / lid / head bones
function eyeProps(props, c, r, eye, lid, head, S, qh) {
  const g = new THREE.SphereGeometry(r, 40, 28); g.rotateX(Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), iris = new THREE.Color(S.colors.eyes), cc = new THREE.Color();
  const pup = S.kind === 'drowned' ? 0.12 : S.kind === 'creature' ? 0.1 : S.kind === 'quadruped' ? 0.32 : 0.2, irr = S.kind === 'quadruped' ? 1.02 : 0.5;
  for (let i = 0; i < p.count; i++) {
    const th = Math.acos(clamp(p.getZ(i) / r, -1, 1)), a = Math.atan2(p.getY(i), p.getX(i));
    if (th < pup && S.kind !== 'drowned') cc.setRGB(0.008, 0.008, 0.01);
    else if (th < irr) {
      const t = (th - pup) / Math.max(1e-4, irr - pup);
      const fiber = 0.72 + 0.36 * (1 - t) + 0.22 * Math.sin(a * 27) * Math.sin(a * 9 + 1.3);
      cc.copy(iris).multiplyScalar(fiber);
      if (t < 0.22) cc.lerp(new THREE.Color(0.65, 0.45, 0.25), 0.22 * (1 - t / 0.22)); // subtle warm inner collarette
      if (t > 0.82) cc.multiplyScalar(lerp(1, 0.26, (t - 0.82) / 0.18));               // dark limbal ring
    } else cc.setRGB(0.84, 0.82, 0.79).lerp(new THREE.Color(0.72, 0.46, 0.44), sstep(0.95, 1.75, th) * 0.48);
    col.set([cc.r, cc.g, cc.b], i * 3);
  }
  // the cornea: a clear dome over the iris, so the wet highlight sits on a bulge and slides across it as the eye turns
  for (let i = 0; i < p.count; i++) { const th = Math.acos(clamp(p.getZ(i) / r, -1, 1)), cw = irr * 1.18; if (th < cw) { const k = 1 + 0.085 * Math.cos(th / cw * Math.PI / 2) ** 2; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } }
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.applyQuaternion(qh); g.translate(c.x, c.y, c.z);
  props.push({ geo: g, bone: eye, mat: [0.03, 0, S.kind === 'creature' ? 1.4 : 0, 1], ao: 0.94 });
  // upper lid (rotates down to blink) and the lower lid — hug the eyeball tightly for natural expression
  const lidG = (t0, t1) => new THREE.SphereGeometry(r * 1.06, 32, 16, -0.25, Math.PI + 0.5, t0, t1 - t0);
  const up = lidG(0, 1.3), lo = lidG(2.02, Math.PI * 0.96), sk = new THREE.Color(S.colors.skin).multiplyScalar(0.92), lash = new THREE.Color(S.kind === 'undead' ? '#3a2d30' : '#18100d');
  for (const [geo, t0, t1, b, edge] of [[up, 0, 1.3, lid, 1.3], [lo, 2.02, Math.PI * 0.96, head, 2.02]]) {
    const q = geo.attributes.position, cl = new Float32Array(q.count * 3);
    for (let i = 0; i < q.count; i++) { const th = Math.acos(clamp(q.getY(i) / (r * 1.06), -1, 1)); const e = 1 - sstep(0, b === lid ? 0.18 : 0.1, Math.abs(th - edge)); cc.copy(sk).lerp(lash, e * (b === lid ? 0.88 : 0.4)); cl.set([cc.r, cc.g, cc.b], i * 3); }
    geo.setAttribute('color', new THREE.BufferAttribute(cl, 3)); geo.applyQuaternion(qh); geo.translate(c.x, c.y, c.z);
    props.push({ geo, bone: b, mat: [0.58, 0, 0, 0.08], ao: 0.88 });
  }
  if (S.kind !== 'robot') { // lashes: a subtle dark fringe hugging the upper lid edge
    const lg = new THREE.SphereGeometry(r * 1.11, 32, 2, -0.05, Math.PI + 0.1, 1.24, 0.11), lc = new Float32Array(lg.attributes.position.count * 3).fill(0.02);
    lg.setAttribute('color', new THREE.BufferAttribute(lc, 3)); lg.applyQuaternion(qh); lg.translate(c.x, c.y, c.z); props.push({ geo: lg, bone: lid, mat: [0.7, 0, 0, 0], ao: 0.85 });
  }
}
function arcSlab(cx, cy, cz, rx, rz, a0, a1, hgt, th, seg, q, origin, colorFn) {
  const pos = [], col = [], idx = [], cc = new THREE.Color();
  for (let i = 0; i <= seg; i++) {
    const a = lerp(a0, a1, i / seg), sx = Math.sin(a), cz2 = Math.cos(a);
    for (const [rr, yy] of [[1, hgt], [1, 0], [1 - th, 0], [1 - th, hgt]]) { pos.push(cx + sx * rx * rr, cy + yy, cz - (1 - cz2) * rz * rr - (rr < 1 ? th * rz : 0)); colorFn(cc, i / seg); col.push(cc.r, cc.g, cc.b); }
  }
  for (let i = 0; i < seg; i++) for (let f = 0; f < 4; f++) { const a = i * 4 + f, b = i * 4 + ((f + 1) % 4), c = a + 4, d = b + 4; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.translate(-origin.x, -origin.y, -origin.z); g.applyQuaternion(q); g.translate(origin.x, origin.y, origin.z); g.computeVertexNormals(); return g;
}
function teethProps(props, H, hs, my, mw, bi, S, qh) {
  const o = H(0, 0, 0), tooth = (S.rot ? '#b8ad8a' : S.kind === 'creature' ? '#d8cfa8' : '#ece5d8');
  const fn = (cc, t) => { cc.set(tooth).multiplyScalar(0.84 + 0.16 * Math.abs(Math.cos(t * Math.PI * 9))); };
  for (const [y, b, z] of [[my + 0.0028, bi.head, 0.079], [my - 0.011, bi.jaw, 0.0775]]) {
    const c = H(0, y, z);
    props.push({ geo: arcSlab(c.x, c.y, c.z, mw * 0.78 * hs, 0.019 * hs, -1.15, 1.15, 0.0078 * hs * (S.kind === 'creature' ? 1.4 : 1), 0.18, 14, qh, o, fn), bone: b, mat: [0.24, 0, 0, 0.45], ao: 0.65 });
  }
  const tg = new THREE.SphereGeometry(1, 14, 8); tg.scale(0.015 * hs, 0.0048 * hs, 0.02 * hs); const t = H(0, my - 0.008, 0.07);
  tg.applyQuaternion(qh); tg.translate(t.x, t.y, t.z); const c = new Float32Array(tg.attributes.position.count * 3).fill(0); for (let i = 0; i < c.length; i += 3) { c[i] = 0.42; c[i + 1] = 0.15; c[i + 2] = 0.16; }
  tg.setAttribute('color', new THREE.BufferAttribute(c, 3)); props.push({ geo: tg, bone: bi.jaw, mat: [0.42, 0, 0, 0.65], ao: 0.55 });
}

function biped(S, ctx) {
  const { bone, bi, L, paints, props, anchors, regions } = ctx;
  const J = bipedJoints(S, bone), robot = S.plan === 'robot', fem = J.fem, lm = S.limbs * (1 - 0.1 * fem) * (S.youth ? 0.95 : 1), fat = S.fat, bl = S.bloat, gnt = S.gaunt;
  const torsoW = chainW([J.hips, J.spine, J.chest, J.neck, J.head], [bi.hips, bi.spine, bi.chest, bi.neck], -1, bi.head, 0.07);
  const C = (x, y, z) => J.chest.clone().add(V(x, y, z).applyQuaternion(J.qc)), Sp = (x, y, z) => J.spine.clone().add(V(x, y, z).applyQuaternion(J.qs));
  const Hp = (x, y, z) => J.hips.clone().add(V(x, y, z));
  const legsW = {}, armsW = {};
  for (const s of [1, -1]) {
    const sd = J.side[s], X = sd.X;
    legsW[s] = chainW([J.hips, sd.hipJ, sd.knee, sd.ank, sd.ball, sd.toe], [bi.hips, bi['thigh' + X], bi['shin' + X], bi['foot' + X], bi['toe' + X]], -1, -1, 0.05);
    armsW[s] = chainW([C(0, 0.12, 0), sd.clav, sd.shJ, sd.elb, sd.wr, sd.hEnd], [bi.chest, bi['shoulder' + X], bi['upperArm' + X], bi['lowerArm' + X], bi['hand' + X]], bi.spine, -1, 0.045);
  }
  const pelvisW = (x, y, z, add) => {
    const wl = sstep(0.0, -0.11, y - J.legL) * 0.75, sl = sstep(-0.03, 0.03, x);
    torsoW(x, y, z, (b, w) => add(b, w * (1 - wl))); if (wl > 0) { add(bi.thighL, wl * sl); add(bi.thighR, wl * (1 - sl)); }
  };
  const sh = J.sh, hip = J.hip, f2 = fat + bl * 0.6, mus = S.muscle * (1 - fem);
  if (robot) return robotBody(S, J, ctx, torsoW, legsW, armsW);
  const T = (o) => ({ w: torsoW, k: 0.045, ...o });
  // torso
  ell(Hp(0, -0.012, -0.004), V(0.148 * hip + f2 * 0.03, 0.105, 0.104 + f2 * 0.02), null, T({ w: pelvisW, zone: 'pelvis' }));
  for (const s of [1, -1]) ell(Hp(0.068 * s * hip, -0.036, -0.056), V(0.074 * hip + f2 * 0.015, 0.085, 0.07 + f2 * 0.012), qE(0.2, 0, 0), T({ w: pelvisW, zone: 'pelvis', k: 0.03 }));
  ell(Sp(0, 0.03, 0.006), V(0.128 * (1 - 0.1 * fem) * sh + f2 * 0.05 - gnt * 0.012, 0.125, 0.093 + f2 * 0.035 - gnt * 0.012), J.qs, T({ zone: 'abdomen' }));
  if (S.belly > 0.01 || fat || bl) ell(Sp(0, 0.0, 0.035 + 0.045 * (S.belly + bl * 0.6)), V(0.11 + 0.05 * S.belly + bl * 0.02, 0.105 + 0.035 * S.belly, 0.06 + 0.075 * (S.belly + bl * 0.6)), J.qs, T({ zone: 'abdomen', k: 0.05 }));
  ell(C(0, 0.02, -0.004), V(0.142 * sh * (1 - 0.04 * fem) + f2 * 0.025, 0.162, 0.108 + f2 * 0.02 - gnt * 0.01), J.qc, T({ zone: 'chest' }));
  ell(C(0, 0.0, -0.045), V(0.148 * sh, 0.13, 0.075), J.qc, T({ zone: 'chest' }));                                           // back
  for (const s of [1, -1]) {
    const sd = J.side[s];
    if (fem > 0.5) ell(C(0.058 * s, 0.045, 0.072), V(0.058, 0.056, 0.052).multiplyScalar(0.85 + 0.3 * (S.seed % 3) / 3), J.qc.clone().multiply(qE(0.25, 0.25 * s, 0)), T({ zone: 'chest', k: 0.03 }));
    else ell(C(0.056 * s, 0.072, 0.058), V(0.068, 0.052, 0.034 + 0.012 * mus), J.qc.clone().multiply(qE(0.15, 0.2 * s, 0)), T({ zone: 'chest', k: 0.035 }));
    cone(C(0.035 * s, 0.195, -0.028), sd.shJ.clone().add(V(0, 0.014, 0)), 0.042 + 0.008 * mus, 0.038, { w: armsW[s], k: 0.045, zone: 'chest', side: s });    // trapezius
    ell(sd.shJ.clone().add(V(0.006 * s, -0.024, 0.003)), V(0.048, 0.068, 0.052).multiplyScalar(lm * (1 + 0.09 * mus) + f2 * 0.12), qAlign(sd.d), { w: armsW[s], k: 0.036, zone: 'upperArm', side: s }); // deltoid
  }
  cone(J.neck.clone().add(V(0, -0.03, 0)), J.head.clone().add(V(0, 0.015, 0.008)), 0.06 * (1 - 0.13 * fem) * (1 + fat * 0.25) * (S.youth ? 0.85 : 1), 0.05 * (1 - 0.12 * fem), { w: torsoW, k: 0.04, zone: 'neck' });
  // limbs
  for (const s of [1, -1]) {
    const sd = J.side[s], aw = armsW[s], lw = legsW[s], dU = sd.elb.clone().sub(sd.shJ).normalize(), al = sd.elb.clone().sub(sd.shJ).length();
    const A = (o) => ({ w: aw, k: 0.022, side: s, ...o });
    cone(sd.shJ, sd.elb, 0.046 * lm + f2 * 0.012, 0.035 * lm + f2 * 0.006, A({ zone: 'upperArm' }));
    ell(sd.shJ.clone().lerp(sd.elb, 0.5).add(V(0, 0, 0.012)), V(0.037, al * 0.32, 0.039).multiplyScalar(lm * (1 + 0.15 * mus) + f2 * 0.15), qAlign(dU), A({ zone: 'upperArm' }));
    cone(sd.elb, sd.wr, 0.036 * lm + f2 * 0.004, 0.0245 * lm, A({ zone: 'foreArm' }));
    ell(sd.elb.clone().lerp(sd.wr, 0.28).add(V(0, 0, 0.004)), V(0.039, 0.075, 0.034).multiplyScalar(lm * (1 + 0.1 * mus) + f2 * 0.1), qAlign(sd.wr.clone().sub(sd.elb)), A({ zone: 'foreArm' }));
    anchors[s > 0 ? 'left' : 'right'] = hand(s, sd, J, S, ctx, false);
    const LG = (o) => ({ w: lw, k: 0.03, side: s, ...o });
    cone(sd.hipJ.clone().add(V(0.004 * s, 0.02, 0)), sd.knee, 0.083 * lm + 0.012 * fem + f2 * 0.03, 0.05 * lm + f2 * 0.008, LG({ zone: 'thigh', k: 0.05 }));
    ell(sd.hipJ.clone().lerp(sd.knee, 0.42).add(V(0.006 * s, 0, 0.014)), V(0.074, 0.15, 0.074).multiplyScalar(lm * (1 + 0.08 * fem) + f2 * 0.2), null, LG({ zone: 'thigh' }));
    ell(sd.knee.clone().add(V(0, 0.005, 0.03)), V(0.03, 0.033, 0.02).multiplyScalar(lm), null, LG({ zone: 'shin', k: 0.02 }));
    cone(sd.knee, sd.ank, 0.049 * lm + f2 * 0.006, 0.031 * lm + f2 * 0.003, LG({ zone: 'shin' }));
    ell(sd.knee.clone().lerp(sd.ank, 0.3).add(V(0.004 * s, 0, -0.022)), V(0.048, 0.1, 0.05).multiplyScalar(lm * (1 + 0.1 * mus) + f2 * 0.12), null, LG({ zone: 'shin' }));
    // foot
    const fs = sd.fs, fq = qE(-0.06, 0.06 * s, 0), fw = chainW([sd.ank, sd.ball, sd.toe], [bi['foot' + sd.X], bi['toe' + sd.X]], -1, -1, 0.02), LG2 = o => LG({ ...o, w: fw });
    ell(sd.ank.clone().add(V(0, -0.038, -0.03 * fs)), V(0.033, 0.036, 0.042).multiplyScalar(fs), null, LG2({ zone: 'foot', k: 0.02 }));
    ell(sd.ank.clone().lerp(sd.ball, 0.55).add(V(0.003 * s, -0.022, 0)), V(0.042 * fs, 0.031, 0.088 * fs), fq, LG2({ zone: 'foot', k: 0.02 }));
    rbox(sd.ball.clone().lerp(sd.toe, 0.42).add(V(-0.002 * s, -0.008, 0)), V(0.04 * fs, 0.0135, 0.036 * fs), fq, 0.0125, LG2({ zone: 'foot', k: 0.015 }));
  }
  face(S, J, ctx);
  dress(S, J, ctx, { torsoW, legsW, armsW, pelvisW, C, Hp });
  // regions: fine head and hands, the body coarser; seams overlap inside the surface
  const det = S.detail, hb = det === 'low' ? 0.02 : det === 'medium' ? 0.0155 : 0.0115;
  if (det === 'low') regions.push({ all: true, h: hb });
  else {
    const hn = V(0, 1, 0).applyQuaternion(J.qn), hp0 = J.head.clone().add(V(0, -0.025, 0).applyQuaternion(J.qn));
    regions.push({ cut: [hn, hp0], c: J.H(0, 0.012, 0), r: 0.215 * J.hs, h: det === 'medium' ? 0.0058 : 0.0042, name: 'head' });
    regions.push({ sphere: true, c: J.H(0, -0.044, 0.09), r: 0.025 * J.hs, ov: 0.012, h: det === 'medium' ? 0.0027 : 0.0019, name: 'mouth', parent: 'head' });
    for (const s of [1, -1]) { const sd = J.side[s]; regions.push({ cut: [sd.d.clone(), sd.wr.clone().addScaledVector(sd.d, 0.012)], c: sd.wr.clone().addScaledVector(sd.d, 0.09 * sd.hsz), r: 0.2 * sd.hsz * (S.monster ? 1.3 : 1), h: det === 'medium' ? 0.0042 : 0.0033, thin: true, name: 'hand' + sd.X }); }
    regions.push({ body: true, h: hb });
  }
  return J;
}

// clothing and gear: every garment is a layer grown over the body shapes of its zones, clipped where it ends; hems, cuffs and folds come from that
function dress(S, J, ctx, W) {
  const { bi, props, anchors } = ctx, O = S.outfit, body = PR.slice(), rag = O.ragged || 0;
  const zones = z => body.filter(P => !P.sub && P.g === 0 && z.includes(P.zone));
  const up = V(0, 1, 0), dn = V(0, -1, 0), neckN = V(0, 1, 0).applyQuaternion(J.qc), neckP = J.neck.clone().add(V(0, -0.012, 0).applyQuaternion(J.qc));
  const wr = n => [0.0016 + 0.004 * rag, 38 - rag * 16];
  const sleeve = (P, len) => { if (!P.side) return []; const sd = J.side[P.side], end = len === 'long' ? sd.wr.clone().addScaledVector(sd.d, -0.012) : sd.shJ.clone().lerp(sd.elb, 0.55); return [plane(sd.d, end, rag * 0.03)]; };
  const legEnd = (len) => len === 'trunks' ? J.legL - 0.1 : len === 'shorts' ? J.kneeY + 0.07 : J.ankY + 0.05;
  if (O.trousers) for (const P of zones(['pelvis', 'abdomen', 'thigh', 'shin'])) {
    if ((O.trousers === 'shorts' || O.trousers === 'trunks') && P.zone === 'shin') continue;
    over(P, { g: 2, l: 'trousers', grow: 0.0045, k: P.zone === 'pelvis' || P.zone === 'thigh' ? 0.05 : 0.02, noise: wr(), clips: [plane(up, V(0, J.legL + 0.13, 0)), plane(dn, V(0, legEnd(O.trousers), 0), rag * 0.04)] });
  }
  if (O.shirt) for (const P of zones(['pelvis', 'abdomen', 'chest', 'upperArm', 'foreArm'])) {
    if (P.zone === 'foreArm' && O.shirt !== 'long') continue;
    const bare = O.shirt === 'tank' || O.shirt === 'swim'; if (bare && (P.zone === 'upperArm' || P.zone === 'foreArm')) continue;
    if (O.shirt === 'swim' && J.fem < 0.5) continue;
    over(P, { g: 3, l: 'shirt', grow: 0.0075, k: 0.025, noise: wr(), clips: [plane(neckN, neckP.clone().addScaledVector(neckN, bare ? -0.07 : 0.04)), plane(dn, V(0, J.legL + (O.trousers ? 0.06 : -0.02), 0), rag * 0.05), ...sleeve(P, O.shirt)] });
  }
  if (O.shirt && O.shirt !== 'tank' && O.shirt !== 'swim') {
    ell(neckP.clone().add(V(0, 0.01, 0.012).applyQuaternion(J.qc)), V(0.068, 0.05, 0.062), J.qc, { g: 3, sub: true, k: 0.01, l: 'shirt' });   // neckline
    // subtle crew-neck collar rim so shirt meets skin cleanly
    ell(neckP.clone().add(V(0, 0.002, -0.003).applyQuaternion(J.qc)), V(0.071, 0.018, 0.066), J.qc, { g: 3, l: 'shirt', w: W.torsoW, k: 0.008, shell: 0.005 });
  }
  if (O.jacket && !O.coat && !O.robe) {
    for (const P of zones(['pelvis', 'abdomen', 'chest', 'upperArm', 'foreArm'])) over(P, { g: 4, l: 'jacket', grow: 0.015, k: 0.026, noise: [0.0018 + 0.003 * rag, 28], clips: [plane(neckN, neckP.clone().addScaledVector(neckN, 0.042)), plane(dn, V(0, J.legL + 0.01, 0), rag * 0.04), ...sleeve(P, 'long')] });
    // padded stand-up collar (field / alpine jacket)
    ell(neckP.clone().add(V(0, 0.022, -0.006).applyQuaternion(J.qc)), V(0.082, 0.038, 0.074), J.qc, { g: 4, l: 'jacket', w: W.torsoW, k: 0.016, shell: 0.009, clips: [plane(neckN, neckP.clone().addScaledVector(neckN, 0.056))] });
    // centre zipper seam + dark chest accent strip
    cone(W.C(0, 0.16, 0.118), J.hips.clone().add(V(0, 0.02, 0.112)), 0.006, 0.006, { g: 4, l: 'dark', w: W.torsoW, k: 0.004 });
  }
  if (O.belt && O.trousers && !O.robe && !O.coat) {
    // leather belt + metal buckle at the waistline: crisp visual separation between torso and trousers
    const by = J.legL + 0.085, bw = 0.156 * J.hip + S.fat * 0.036, bd = 0.112 + S.fat * 0.024;
    ell(V(0, by, -0.002), V(bw, 0.024, bd), null, { g: 3, l: 'leather', w: W.pelvisW, k: 0.006 });
    rbox(V(0, by, bd + 0.002), V(0.024, 0.018, 0.009), null, 0.004, { g: 3, l: 'metal', w: W.pelvisW, k: 0.003 });
  }
  if (O.coat || O.robe) {
    for (const P of zones(['pelvis', 'abdomen', 'chest', 'upperArm', 'foreArm'])) over(P, { g: 4, l: 'coat', grow: 0.016, k: 0.03, noise: [0.0025 + 0.005 * rag, 22], clips: [plane(neckN, neckP.clone().addScaledVector(neckN, 0.02)), ...sleeve(P, 'long')] });
    const bot = O.robe ? J.ankY + 0.02 : O.coat === 'long' ? J.kneeY - 0.12 : J.kneeY + 0.08;
    const skirtW = (x, y, z, add) => { const t = sstep(J.legL + 0.02, J.kneeY, y) * 0.8, sl = sstep(-0.06, 0.06, x); add(bi.hips, 1 - t); add(bi.thighL, t * sl); add(bi.thighR, t * (1 - sl)); };
    cone(J.hips.clone().add(V(0, 0.06, -0.005)), V(0, bot - 0.05, -0.03), 0.17 * J.hip + S.fat * 0.04, 0.2 + (O.robe ? 0.06 : 0.04), { g: 4, l: 'coat', w: skirtW, k: 0.04, noise: [0.004 + 0.006 * rag, 16], clips: [plane(dn, V(0, bot, 0), rag * 0.06)] });
    ell(neckP.clone().add(V(0, 0.015, -0.01)), V(0.085, 0.04, 0.078), J.qc, { g: 4, l: 'coat', w: W.torsoW, k: 0.02, shell: 0.006, clips: [plane(neckN, neckP.clone().addScaledVector(neckN, 0.055))] }); // collar
  }
  if (O.backpack) {
    const bp = W.C(0, -0.02, -0.175);
    rbox(bp, V(0.135, 0.2, 0.075), J.qc, 0.038, { g: 8, l: 'leather', w: W.torsoW, k: 0.014, noise: [0.0012, 35] });
    rbox(W.C(0, 0.12, -0.185), V(0.125, 0.065, 0.072), J.qc, 0.025, { g: 8, l: 'dark', w: W.torsoW, k: 0.01 });
    for (const s of [1, -1]) cone(W.C(0.095 * s, 0.15, -0.05), W.C(0.105 * s, -0.12, 0.09), 0.018, 0.016, { g: 8, l: 'dark', w: W.torsoW, k: 0.008 });
  }
  if (O.boots) {
    for (const P of zones(['shin', 'foot'])) { if (O.boots === 'shoes' && P.zone === 'shin') continue; over(P, { g: 2, l: 'boots', grow: P.zone === 'foot' ? (O.boots === 'shoes' ? 0.007 : 0.011) : 0.009, k: 0.02, noise: [0.0008, 30], clips: [plane(up, V(0, O.boots === 'shoes' ? J.ankY + 0.012 : J.kneeY - 0.09, 0))] }); }
    for (const s of [1, -1]) { const sd = J.side[s]; rbox(V(sd.ank.x, 0.008, (sd.toe.z + sd.ank.z - 0.06) / 2), V(0.05, 0.009, (sd.toe.z - sd.ank.z + 0.08) / 2), qE(0, 0.06 * s, 0), 0.008, { g: 2, l: 'sole', w: (x, y, z, add) => add(bi['foot' + sd.X], 1), k: 0.01 }); }
  }
  const H = J.H, hs = J.hs, qh = J.qh, headO = { w: (x, y, z, add) => add(bi.head, 1), zone: 'hat' };
  if (O.gloves) for (const P of body.filter(P => !P.sub && P.g === 0 && P.zone === 'hand')) over(P, { g: 2, l: 'leather', grow: 0.0028, k: P.k, noise: [0.0004, 60] });
  if (O.scarf) { // a knitted roll round the neck and a tail down the chest
    ell(neckP.clone().add(V(0, 0.012, 0.004).applyQuaternion(J.qc)), V(0.078, 0.034, 0.072), J.qc, { g: 10, l: 'hat', w: W.torsoW, k: 0.02, noise: [0.003, 45] });
    cone(W.C(0.03, 0.17, 0.11), W.C(0.045, -0.02, 0.125), 0.024, 0.02, { g: 10, l: 'hat', w: W.torsoW, k: 0.012, noise: [0.002, 50] }); }
  if (O.tie) { const tc = W.C(0, 0.175, 0.117); rbox(tc, V(0.011, 0.009, 0.006), J.qc, 0.004, { g: 11, l: 'accentL', w: W.torsoW, k: 0.002 });
    cone(W.C(0, 0.165, 0.118), W.C(0, -0.05, 0.13), 0.009, 0.019, { g: 11, l: 'accentL', w: W.torsoW, k: 0.003, clips: [plane(V(0, 0, -1).applyQuaternion(J.qc), W.C(0, 0, 0.112))] }); }
  const pm = (geo, color, bone, mat) => { const n = geo.attributes.position.count, cc = new THREE.Color(color), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([cc.r, cc.g, cc.b], i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); geo.computeVertexNormals(); props.push({ geo, bone, mat, ao: 0.95 }); };
  const at = (g, p, q) => { if (q) g.applyQuaternion(q); g.translate(p.x, p.y, p.z); return g; };
  if (O.glasses && S.plan === 'biped') { // frames on the head bone; 'sun' adds dark wet lenses
    const fc = O.glasses === 'sun' ? '#141414' : O.glasses === 'gold' ? '#b8913f' : S.colors.metal || '#2a2a2a', mt = O.glasses === 'gold' ? [0.25, 1, 0, 0.3] : [0.35, 0.2, 0, 0.6], sq = O.glasses === 'square';
    for (const s of [1, -1]) { const c = H(0.031 * s, 0.006, 0.0985);
      const ring = sq ? new THREE.TorusGeometry(0.0158 * hs, 0.0013 * hs, 6, 4) : new THREE.TorusGeometry(0.0158 * hs, 0.0012 * hs, 6, 28); if (sq) { ring.rotateZ(Math.PI / 4); ring.scale(1.15, 0.8, 1); }
      pm(at(ring, c, qh), fc, bi.head, mt);
      if (O.glasses === 'sun') { const l = new THREE.CircleGeometry(0.0152 * hs, 24); if (sq) { l.scale(1.15, 0.8, 1); } pm(at(l, c, qh), '#0b0f14', bi.head, [0.04, 0.4, 0, 1]); }
      const t0 = H(0.047 * s, 0.008, 0.096), t1 = H(0.075 * s, 0.004, 0.005), tl = t0.distanceTo(t1), tg = new THREE.BoxGeometry(0.0016 * hs, 0.0022 * hs, tl); tg.lookAt(t1.clone().sub(t0)); pm(at(tg, t0.clone().lerp(t1, 0.5)), fc, bi.head, mt); }
    const br = new THREE.TorusGeometry(0.0062 * hs, 0.001 * hs, 5, 10, Math.PI); pm(at(br, H(0, 0.0095, 0.1005), qh), fc, bi.head, mt); }
  if (O.earrings && S.plan === 'biped') for (const s of [1, -1]) { const g = new THREE.TorusGeometry(0.0045 * hs, 0.0007 * hs, 5, 14); g.rotateY(Math.PI / 2); pm(at(g, H(0.077 * s, -0.036, -0.004), qh), '#d4af37', bi.head, [0.2, 1, 0, 0.4]); }
  if (O.necklace) { const g = new THREE.TorusGeometry(0.068, 0.0016, 5, 40); g.rotateX(Math.PI / 2 - 0.5); pm(at(g, neckP.clone().add(V(0, -0.025, 0.012).applyQuaternion(J.qc)), J.qc), '#d4af37', bi.chest, [0.2, 1, 0, 0.4]);
    const pd = new THREE.OctahedronGeometry(0.008, 0); pd.scale(0.8, 1.2, 0.5); pm(at(pd, W.C(0, 0.16, 0.12)), S.colors.accent, bi.chest, [0.15, 0.6, 0, 0.8]); }
  if (O.hood) {
    ell(H(0, 0.02, -0.012), V(0.1, 0.118, 0.12).multiplyScalar(hs), qh, { ...headO, g: 5, l: 'coat', k: 0.03, noise: [0.002, 20] });
    ell(J.neck.clone().add(V(0, -0.02, -0.02).applyQuaternion(J.qc)), V(0.16, 0.07, 0.13), J.qc, { g: 5, l: 'coat', w: W.torsoW, k: 0.05, noise: [0.003, 18] });
    ell(H(0, -0.012, 0.105), V(0.064, 0.086, 0.075).multiplyScalar(hs), qh, { g: 5, sub: true, k: 0.012, l: 'coat' });
  }
  if (O.hat) {
    const top = O.hat === 'top';
    if (O.hat === 'helmet') { ell(H(0, 0.03, -0.012), V(0.092, 0.105, 0.112).multiplyScalar(hs), qh, { ...headO, g: 6, l: 'metal', k: 0.004, clips: [plane(V(0, -1, 0).applyQuaternion(qh), H(0, -0.03, 0))] }); ell(H(0, -0.005, 0.1), V(0.06, 0.04, 0.06).multiplyScalar(hs), qh, { g: 6, sub: true, k: 0.006, l: 'metal' }); }
    else if (O.hat === 'skiHelmet') {
      ell(H(0, 0.036, -0.012), V(0.096, 0.104, 0.114).multiplyScalar(hs), qh, { ...headO, g: 6, l: 'helmet', k: 0.008, clips: [plane(V(0, -1, 0.35).normalize().applyQuaternion(qh), H(0, 0.015, 0.055))] });
      ell(H(0, 0.05, 0.07), V(0.076, 0.012, 0.045).multiplyScalar(hs), qh.clone().multiply(qE(0.12, 0, 0)), { ...headO, g: 6, l: 'helmet', k: 0.005 });
    } else if (O.hat === 'beanie') {
      ell(H(0, 0.046, -0.014), V(0.088, 0.092, 0.106).multiplyScalar(hs), qh, { ...headO, g: 6, l: 'hat', k: 0.008, noise: [0.0014, 70], clips: [plane(V(0, -1, 0.35).normalize().applyQuaternion(qh), H(0, 0.028, 0.05))] });
      ell(H(0, 0.132, -0.028), V(0.028, 0.026, 0.028).multiplyScalar(hs), qh, { ...headO, g: 6, l: 'hat', k: 0.008, noise: [0.0025, 90] });
    } else if (O.hat === 'cap') { ell(H(0, 0.05, -0.008), V(0.082, 0.07, 0.1).multiplyScalar(hs), qh, { ...headO, g: 6, l: 'hat', k: 0.006, clips: [plane(V(0, -1, 0).applyQuaternion(qh), H(0, 0.035, 0))] }); ell(H(0, 0.04, 0.09), V(0.07, 0.006, 0.05).multiplyScalar(hs), qh.clone().multiply(qE(0.15, 0, 0)), { ...headO, g: 6, l: 'hat', k: 0.004 }); }
    else { ell(H(0, 0.055, -0.006), V(top ? 0.13 : 0.155, 0.007, top ? 0.14 : 0.165).multiplyScalar(hs), qh, { ...headO, g: 6, l: 'hat', k: 0.006 });
      (top ? rbox : ell)(H(0, top ? 0.12 : 0.085, -0.008), V(0.075, top ? 0.07 : 0.055, 0.085).multiplyScalar(hs), qh, top ? 0.02 : { ...headO, g: 6, l: 'hat', k: 0.01, clips: [plane(V(0, -1, 0).applyQuaternion(qh), H(0, 0.05, 0))] }, ...(top ? [{ ...headO, g: 6, l: 'hat', k: 0.01 }] : [])); }
  }
  if (O.goggles) {
    const gy = O.goggles === 'forehead' ? 0.046 : 0.008, gz = O.goggles === 'forehead' ? 0.082 : 0.084;
    rbox(H(0, gy, gz), V(0.068, 0.024, 0.018).multiplyScalar(hs), qh, 0.01 * hs, { ...headO, g: 9, l: 'dark', k: 0.004 });
    rbox(H(0, gy, gz + 0.008), V(0.058, 0.018, 0.014).multiplyScalar(hs), qh, 0.008 * hs, { ...headO, g: 9, l: 'lens', k: 0.003 });
    ell(H(0, gy, -0.008), V(0.088, 0.014, 0.104).multiplyScalar(hs), qh, { ...headO, g: 9, l: 'dark', k: 0.004, shell: 0.004 });
  }
  if (O.armour) {
    const A = { g: 7, l: 'metal', k: 0.004, noise: [0.0005, 30] };
    if (O.armour !== 'shoulders') for (const P of zones(['chest', 'abdomen'])) over(P, { ...A, grow: 0.03, clips: [plane(neckN, neckP.clone().addScaledVector(neckN, -0.02)), plane(dn, V(0, J.legL + 0.12, 0))] });
    for (const s of [1, -1]) { const sd = J.side[s]; ell(sd.shJ.clone().add(V(0.012 * s, 0.012, 0)), V(0.075, 0.07, 0.075), qAlign(sd.d), { ...A, w: W.armsW[s], clips: [plane(sd.d, sd.shJ.clone().addScaledVector(sd.d, 0.06))] }); }
    if (O.armour === 'full') for (const P of zones(['foreArm', 'shin'])) over(P, { ...A, grow: 0.012, clips: [plane(dn, V(0, P.zone === 'shin' ? J.ankY + 0.06 : -9, 0)), ...(P.zone === 'foreArm' ? [plane(J.side[P.side].d.clone().negate(), J.side[P.side].elb.clone().lerp(J.side[P.side].wr, 0.25))] : [plane(up, V(0, J.kneeY - 0.03, 0))])] });
  }
  if (S.barnacles) { const R = rng(S.seed + 9); for (let i = 0; i < 26; i++) { const P = body[Math.floor(R() * body.length)]; if (P.t !== 0 || P.zone === 'hand' || P.zone === 'head') continue; const t = R(), a = R() * Math.PI * 2;
    const ax = V(P.ax, P.ay, P.az), b = ax.clone().add(V(P.bx, P.by, P.bz)), c = ax.clone().lerp(b, t), d = b.clone().sub(ax).normalize(), u = new THREE.Vector3().crossVectors(d, V(0.3, 0.5, 0.8)).normalize(), w = new THREE.Vector3().crossVectors(d, u);
    const r = lerp(P.r1, P.r2, t) + 0.012, pt = c.addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r);
    for (let k = 0; k < 3; k++) ell(pt.clone().add(V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(0.022)), V(1, 0.7, 1).multiplyScalar(0.006 + 0.007 * R()), null, { g: 0, l: 'barnacle', w: P.w, k: 0.004, noise: [0.002, 140] }); } }
  if (S.seaweed) seaweed(S, J, ctx);
  if (O.held) heldItem(O.held, anchors.right, S, ctx);
}

function seaweed(S, J, ctx) {
  const R = rng(S.seed + 3), { props, bi } = ctx;
  const spots = [[J.side[1].shJ, bi.shoulderL], [J.side[-1].shJ, bi.shoulderR], [J.chest.clone().add(V(0.05, 0.1, 0.1)), bi.chest], [J.hips.clone().add(V(-0.12, 0.02, 0.05)), bi.hips], [J.side[1].elb, bi.upperArmL]];
  for (const [p, b] of spots) {
    const len = 0.18 + 0.22 * R(), seg = 8, pos = [], col = [], c = new THREE.Color('#2f4a28');
    for (let i = 0; i <= seg; i++) { const t = i / seg, wv = Math.sin(t * 7 + R() * 6) * 0.02, w = 0.022 * (1 - t * 0.7);
      for (const sx of [-1, 1]) { pos.push(p.x + sx * w + wv, p.y - t * len, p.z + 0.06 + wv * 0.5 + 0.02 * t); c.set('#2f4a28').lerp(new THREE.Color('#5a5a2a'), R() * 0.5); col.push(c.r, c.g, c.b); } }
    const idx = []; for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3, a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    props.push({ geo: g, bone: b, mat: [0.4, 0, 0, 0.9] });
  }
}
function heldItem(kind, a, S, ctx) { ctx.held = kind; }   // built as a separate mesh in createFigure (it may glow / light)

function robotBody(S, J, ctx, torsoW, legsW, armsW) {
  const { bi, L, anchors, regions, props } = ctx, M = 'metal', o = (w, x = {}) => ({ w, k: 0.0025, ws: 0.2, l: M, ...x });
  const C = (x, y, z) => J.chest.clone().add(V(x, y, z).applyQuaternion(J.qc)), b = S.brass;
  rbox(J.hips.clone().add(V(0, -0.02, 0)), V(0.135 * J.hip, 0.06, 0.095), null, 0.025, o(bi.hips));
  cone(J.hips, J.spine.clone().add(V(0, 0.12, 0)), 0.06, 0.06, o(bi.spine, { l: 'dark' }));
  rbox(C(0, 0.04, 0), V(0.16 * J.sh, 0.13, 0.11), J.qc, 0.04, o(bi.chest));
  rbox(C(0, 0.05, 0.1), V(0.08, 0.06, 0.02), J.qc, 0.01, o(bi.chest, { sub: true, l: b ? 'glow' : 'dark', k: 0.004 }));       // chest panel
  if (b) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; ell(C(Math.cos(a) * 0.05, 0.05 + Math.sin(a) * 0.05, 0.11), V(0.006, 0.006, 0.006), null, o(bi.chest, { k: 0.002 })); }
  cone(J.neck, J.head.clone().add(V(0, 0.02, 0)), 0.03, 0.03, o(bi.neck, { l: 'dark' }));
  const H = J.H, qh = J.qh;
  rbox(H(0, 0.01, 0.005), V(0.078, 0.088, 0.088), qh, 0.03, o(bi.head));
  rbox(H(0, 0.012, 0.085), V(0.062, 0.016, 0.02), qh, 0.008, o(bi.head, { sub: true, l: 'glow', k: 0.003 }));                 // visor
  rbox(H(0, -0.058, 0.04), V(0.05, 0.016, 0.05), qh, 0.01, o(bi.jaw, { l: b ? M : 'dark' }));                                 // jaw grille
  for (let i = -2; i <= 2; i++) rbox(H(i * 0.016, -0.058, 0.09), V(0.004, 0.009, 0.006), qh, 0.002, o(bi.jaw, { sub: true, l: 'dark', k: 0.001 }));
  for (const s of [1, -1]) {
    const sd = J.side[s], X = sd.X, j = (p, r, w) => ell(p, V(r, r, r), null, o(w, { l: 'dark' }));
    rbox(C(0.15 * s * J.sh, 0.15, -0.02), V(0.05, 0.035, 0.06), J.qc, 0.02, o(bi['shoulder' + X]));
    j(sd.shJ, 0.045, bi['upperArm' + X]); cone(sd.shJ, sd.elb, 0.038, 0.034, o(bi['upperArm' + X]));
    j(sd.elb, 0.036, bi['lowerArm' + X]); cone(sd.elb, sd.wr, 0.034, 0.028, o(bi['lowerArm' + X]));
    j(sd.wr, 0.026, bi['hand' + X]); anchors[s > 0 ? 'left' : 'right'] = hand(s, sd, J, S, ctx, true);
    j(sd.hipJ, 0.055, bi['thigh' + X]); cone(sd.hipJ, sd.knee, 0.05, 0.042, o(bi['thigh' + X]));
    j(sd.knee, 0.044, bi['shin' + X]); cone(sd.knee, sd.ank, 0.042, 0.034, o(bi['shin' + X]));
    j(sd.ank, 0.032, bi['foot' + X]);
    rbox(sd.ank.clone().lerp(sd.ball, 0.5).add(V(0, -0.045, 0)), V(0.045, 0.03, 0.085), null, 0.012, o(bi['foot' + X]));
    rbox(sd.ball.clone().lerp(sd.toe, 0.5).add(V(0, -0.006, 0)), V(0.045, 0.016, 0.035), null, 0.01, o(bi['toe' + X]));
    const ec = H(0.03 * s, 0.012, 0.084); const eid = ctx.bone('eye' + X, 'head', ec); ctx.bone('lid' + X, 'head', ec);
    const g = new THREE.SphereGeometry(0.011, 16, 12); g.translate(ec.x, ec.y, ec.z); const cl = new Float32Array(g.attributes.position.count * 3); const gc = new THREE.Color(S.colors.glow); for (let i = 0; i < cl.length; i += 3) cl.set([gc.r, gc.g, gc.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(cl, 3)); props.push({ geo: g, bone: eid, mat: [0.2, 0, 4, 1] });
  }
  if (b) { // the wind-up key on the back
    const k = C(0, 0.04, -0.13); cone(k, k.clone().add(V(0, 0, -0.06)), 0.01, 0.01, o(bi.chest)); rbox(k.clone().add(V(0, 0, -0.07)), V(0.05, 0.03, 0.006), J.qc, 0.006, o(bi.chest));
  }
  if (S.outfit.held) heldItem(S.outfit.held, anchors.right, S, ctx);
  regions.push({ all: true, h: S.detail === 'low' ? 0.018 : S.detail === 'medium' ? 0.011 : 0.0075 });
  return J;
}

function quadruped(S, ctx) {
  const { bone, bi, L, paints, props, anchors, regions } = ctx;
  const sk = 'fur', fur = [0.003, 38];
  const hips = V(0, 0.6, -0.36), spine = V(0, 0.61, -0.08), chest = V(0, 0.62, 0.2), neck = V(0, 0.7, 0.34), head = V(0, 0.82, 0.48);
  bone('hips', null, hips); bone('spine', 'hips', spine); bone('chest', 'spine', chest); bone('neck', 'chest', neck); bone('head', 'neck', head);
  bone('jaw', 'head', V(0, 0.81, 0.52));
  const tw = chainW([V(0, 0.6, -0.5), hips, spine, chest, neck, head], [bi.hips, bi.hips, bi.spine, bi.chest, bi.neck], -1, bi.head, 0.08);
  const T = o => ({ w: tw, l: sk, k: 0.06, noise: fur, ...o });
  ell(V(0, 0.62, 0.17), V(0.13, 0.175, 0.22), null, T({ zone: 'chest' }));
  ell(V(0, 0.61, -0.1), V(0.105, 0.125, 0.25), qE(-0.08, 0, 0), T({ zone: 'abdomen' }));
  ell(V(0, 0.62, -0.36), V(0.11, 0.12, 0.13), null, T({ zone: 'pelvis' }));
  cone(V(0, 0.67, 0.3), V(0, 0.8, 0.46), 0.1, 0.066, T({ zone: 'neck', noise: [0.006, 26] }));
  // head: skull, muzzle, jaw, nose, ears, eyes
  const headW = (x, y, z, add) => { const jw = sstep(0.801, 0.795, y) * sstep(0.52, 0.56, z); add(bi.head, 1 - jw); if (jw > 0) add(bi.jaw, jw); };
  const Hd = o => ({ w: headW, l: sk, k: 0.025, zone: 'head', noise: [0.0015, 50], ...o });
  ell(V(0, 0.865, 0.515), V(0.066, 0.062, 0.08), null, Hd());
  cone(V(0, 0.85, 0.575), V(0, 0.83, 0.715), 0.036, 0.018, Hd({ k: 0.03 }));
  cone(V(0, 0.795, 0.57), V(0, 0.8, 0.695), 0.024, 0.012, Hd({ k: 0.012, w: (x, y, z, add) => add(bi.jaw, 1) }));
  ell(V(0, 0.8, 0.64), V(0.03, 0.004, 0.08), null, Hd({ sub: true, l: 'mouth', k: 0.004, noise: 0 }));
  ell(V(0, 0.836, 0.716), V(0.013, 0.01, 0.011), null, Hd({ l: 'nose', k: 0.006, noise: 0 }));
  for (const s of [1, -1]) {
    cone(V(0.045 * s, 0.9, 0.5), V(0.06 * s, 0.985, 0.47), 0.024, 0.004, Hd({ k: 0.012, noise: 0 }));
    ell(V(0.05 * s, 0.93, 0.505), V(0.012, 0.03, 0.006), qE(-0.3, 0.3 * s, -0.2 * s), Hd({ sub: true, k: 0.004, noise: 0 }));
    const ec = V(0.038 * s, 0.875, 0.585), X = s > 0 ? 'L' : 'R';
    ell(V(0.04 * s, 0.877, 0.596), V(0.014, 0.009, 0.012), qE(0, 0.5 * s, 0), Hd({ sub: true, k: 0.004, noise: 0 }));
    const eid = bone('eye' + X, 'head', ec), lid = bone('lid' + X, 'head', ec); eyeProps(props, ec, 0.0105, eid, lid, bi.head, S, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.35 * s, 0)));
  }
  // legs: front (upperArm, lowerArm, hand) and hind (thigh, shin, foot, toe)
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R';
    const sh = V(0.085 * s, 0.6, 0.24), el = V(0.085 * s, 0.38, 0.16), wr = V(0.08 * s, 0.11, 0.19), pw = V(0.08 * s, 0.03, 0.22);
    bone('upperArm' + X, 'chest', sh); bone('lowerArm' + X, 'upperArm' + X, el); bone('hand' + X, 'lowerArm' + X, wr);
    const fw = chainW([chest, sh, el, wr, pw.clone().add(V(0, 0, 0.03))], [bi.chest, bi['upperArm' + X], bi['lowerArm' + X], bi['hand' + X]], -1, -1, 0.04);
    cone(sh.clone().add(V(0, 0.04, 0)), el, 0.062, 0.036, { w: fw, l: sk, k: 0.05, noise: fur, zone: 'upperArm', side: s });
    cone(el, wr, 0.032, 0.02, { w: fw, l: sk, k: 0.02, zone: 'foreArm', side: s, noise: [0.0015, 40] });
    cone(wr, pw, 0.021, 0.022, { w: fw, l: sk, k: 0.015, zone: 'hand', side: s });
    ell(pw.clone().add(V(0, -0.008, 0.02)), V(0.026, 0.017, 0.034), null, { w: fw, l: sk, k: 0.012, zone: 'hand', side: s });
    const hp = V(0.08 * s, 0.6, -0.4), kn = V(0.09 * s, 0.37, -0.3), hk = V(0.085 * s, 0.17, -0.45), hp2 = V(0.085 * s, 0.03, -0.41);
    bone('thigh' + X, 'hips', hp); bone('shin' + X, 'thigh' + X, kn); bone('foot' + X, 'shin' + X, hk); bone('toe' + X, 'foot' + X, hp2);
    const hw = chainW([hips, hp, kn, hk, hp2, hp2.clone().add(V(0, 0, 0.05))], [bi.hips, bi['thigh' + X], bi['shin' + X], bi['foot' + X], bi['toe' + X]], -1, -1, 0.04);
    cone(hp.clone().add(V(0, 0.03, 0)), kn, 0.085, 0.045, { w: hw, l: sk, k: 0.05, noise: fur, zone: 'thigh', side: s });
    cone(kn, hk, 0.043, 0.022, { w: hw, l: sk, k: 0.025, zone: 'shin', side: s, noise: [0.002, 40] });
    cone(hk, hp2, 0.021, 0.019, { w: hw, l: sk, k: 0.015, zone: 'foot', side: s });
    ell(hp2.clone().add(V(0, -0.006, 0.025)), V(0.026, 0.017, 0.034), null, { w: hw, l: sk, k: 0.012, zone: 'foot', side: s });
  }
  // tail
  const tp = [V(0, 0.64, -0.47), V(0, 0.56, -0.66), V(0, 0.46, -0.8), V(0, 0.38, -0.9), V(0, 0.33, -0.96)];
  const tid = [bone('tail1', 'hips', tp[0]), bone('tail2', 'tail1', tp[1]), bone('tail3', 'tail2', tp[2]), bone('tail4', 'tail3', tp[3])];
  const tW = chainW(tp, tid, bi.hips, -1, 0.05);
  for (let i = 0; i < 4; i++) cone(tp[i], tp[i + 1], [0.035, 0.05, 0.048, 0.035][i], [0.05, 0.048, 0.035, 0.012][i], { w: tW, l: sk, k: 0.03, noise: [0.007, 22], zone: 'tail' });
  // coat pattern: darker saddle and muzzle top, light belly, chest and legs
  const fc = new THREE.Color(S.colors.fur);
  paints.push({ c: V(0, 0.76, -0.1), r: V(0.12, 0.08, 0.5), color: fc.clone().multiplyScalar(0.45), amt: 0.8, l: 'fur', n: 0.6 });
  paints.push({ c: V(0, 0.48, 0.0), r: V(0.12, 0.09, 0.45), color: fc.clone().lerp(new THREE.Color('#e8dfcf'), 0.7), amt: 0.85, l: 'fur', n: 0.5 });
  paints.push({ c: V(0, 0.79, 0.62), r: V(0.04, 0.03, 0.1), color: fc.clone().lerp(new THREE.Color('#efe6d6'), 0.75), amt: 0.85, l: 'fur' });
  paints.push({ c: V(0, 0.62, 0.4), r: V(0.07, 0.12, 0.08), color: fc.clone().lerp(new THREE.Color('#efe6d6'), 0.6), amt: 0.7, l: 'fur' });
  paints.push({ c: V(0, 0.32, -0.96), r: V(0.06, 0.08, 0.1), color: fc.clone().multiplyScalar(0.3), amt: 0.85, l: 'fur' });
  anchors.right = anchors.left = { bone: 'jaw', p: V(0, 0.8, 0.66), q: new THREE.Quaternion() };
  if (S.outfit.armour) for (const P of PR.filter(P => P.zone === 'chest' || P.zone === 'abdomen')) over(P, { g: 7, l: 'leather', grow: 0.02, k: 0.01, clips: [plane(V(0, -1, 0), V(0, 0.6, 0))] });
  regions.push({ all: true, h: S.detail === 'low' ? 0.016 : S.detail === 'medium' ? 0.01 : 0.007 });
}

// ---- mesh the plan -------------------------------------------------------------------------------------------------------------------------------
function meshPlan(plan, S) {
  const prims = plan.prims, ng = 1 + prims.reduce((m, P) => Math.max(m, P.g), 0);
  const all = { min: V(Infinity, Infinity, Infinity), max: V(-Infinity, -Infinity, -Infinity) };
  for (const P of prims) if (!P.sub) { all.min.min(V(P.x0, P.y0, P.z0)); all.max.max(V(P.x1, P.y1, P.z1)); }
  // regions nest: body > head > mouth, body > hands. Each finer region keeps the side of its cut (a plane inside a sphere, or a sphere) and overlaps its
  // parent by OV; there it stands E outside the parent's surface (vertices are projected onto the exact surface, so E can be a fraction of a millimetre)
  const E = 0.0012, regs = plan.regions;
  for (const R of regs) {
    R.ov = R.ov || 0.03; R.rb = (R.r || 0) + (R.sphere ? R.ov + 0.004 : 0);
    if (R.cut) { const n = R.cut[0], o = n.dot(R.cut[1]), c = R.c, r2 = R.r * R.r; R.s = (x, y, z) => ((x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 > r2 ? -1 : n.x * x + n.y * y + n.z * z - o); }
    else if (R.sphere) { const c = R.c, r = R.r; R.s = (x, y, z) => r - Math.hypot(x - c.x, y - c.y, z - c.z); }
  }
  const outPos = [], outIdx = [], vmeta = [];
  for (const R of regs) {
    const outs = regs.filter(Q => Q.s && (Q.parent || 'body') === (R.name || (R.body ? 'body' : '')) && Q !== R), sIn = R.s, ov = R.ov;
    let box = all, use = prims;
    const adj = (d, x, y, z) => {
      if (sIn) { // inside the parent at our outer edge (our clip edge hides), outside it where the parent is cut (its clip edge hides), exact further in
        const s = sIn(x, y, z), off = s <= 0 ? E * (2 * clamp((s + ov) / ov, 0, 1) - 1) : E * (1 - clamp(s / (ov * 0.5), 0, 1));
        d = Math.max(d - off, -(s + ov)); if (R.c) d = Math.max(d, Math.hypot(x - R.c.x, y - R.c.y, z - R.c.z) - R.rb);
      }
      for (const Q of outs) { const s = Q.s(x, y, z); if (s > -Q.ov) d = Math.max(d, s + Q.ov * 0.35); }
      return d;
    };
    if (R.c) {
      const c = R.c, r = R.rb;
      use = prims.filter(P => P.x1 > c.x - r && P.x0 < c.x + r && P.y1 > c.y - r && P.y0 < c.y + r && P.z1 > c.z - r && P.z0 < c.z + r);
      box = { min: V(Infinity, Infinity, Infinity), max: V(-Infinity, -Infinity, -Infinity) };
      for (const P of use) if (!P.sub) { box.min.min(V(P.x0, P.y0, P.z0)); box.max.max(V(P.x1, P.y1, P.z1)); }
      box.min.max(c.clone().subScalar(r)); box.max.min(c.clone().addScalar(r));
    }
    R.adj = adj; R.min = box.min.clone().subScalar(R.h * 2); R.max = box.max.clone().addScalar(R.h * 2);
    const t0 = Date.now(), pg = polygonize(R, use, ng), base = outPos.length / 3;
    if (globalThis.FIG_DEBUG) console.log('region', R.name || (R.body ? 'body' : 'all'), 'h', R.h, 'prims', use.length, 'tris', pg.idx.length / 3, (Date.now() - t0) + 'ms');
    for (let i = 0; i < pg.pos.length; i++) outPos.push(pg.pos[i]);
    for (const i of pg.idx) outIdx.push(i + base);
    for (let i = 0; i < pg.pos.length / 3; i++) vmeta.push(pg);
  }
  return { pos: outPos, idx: outIdx, vmeta, ng };
}

// per-vertex data: project onto the surface, normal & ambient occlusion from the field, skin weights and material from the shapes nearby
function vertexData(plan, S, M) {
  const { prims } = plan, nb = plan.bones.length, n = M.pos.length / 3, L = plan.layers, lnames = Object.keys(L);
  const pos = new Float32Array(M.pos), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n * 4), det = new Float32Array(n * 4), ao = new Float32Array(n).fill(1);
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), acc = new Float32Array(nb), lw = new Float32Array(lnames.length), lix = {};
  lnames.forEach((k, i) => (lix[k] = i));
  const touched = []; const add = (b, w) => { if (b < 0 || b >= nb || !(w > 0)) return; if (acc[b] === 0) touched.push(b); acc[b] += w; };
  const tc = new THREE.Color(), pc = new THREE.Color(), pv = V(), qi = new THREE.Quaternion();
  const lipLI = plan.bi.lipL ?? -2, neckI = plan.bi.neck ?? -2;
  const mouthAt = plan.marks && plan.marks.mouth, jawI = S.plan === 'biped' && plan.bi.jaw !== undefined ? plan.bi.jaw : -1, mouthC = new THREE.Color('#3a1416');
  const nearestBone = (x, y, z) => { let bi = 0, bd = Infinity; plan.bones.forEach((b, i) => { if (/^(eye|lid)/.test(b.name)) return; const d = (b.p.x - x) ** 2 + (b.p.y - y) ** 2 + (b.p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; };
  for (let v = 0; v < n; v++) {
    const pg = M.vmeta[v]; let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const Ls = pg.listAt(x, y, z); if (!Ls) { nor[v * 3 + 1] = 1; si[v * 4] = nearestBone(x, y, z); sw[v * 4] = 1; continue; }
    const e = 0.0004, F = pg.F;
    { const d = F(x, y, z, Ls), gx = (F(x + e, y, z, Ls) - d) / e, gy = (F(x, y + e, z, Ls) - d) / e, gz = (F(x, y, z + e, Ls) - d) / e;
      const gl = Math.hypot(gx, gy, gz) || 1, st = clamp(d / gl, -0.003, 0.003) / gl;
      x -= st * gx; y -= st * gy; z -= st * gz; }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    const df = fieldL(x, y, z, Ls, M.ng);
    // the normal of the exact surface, not of the region's offset one: where a finer region (mouth, head, hands) overlaps its parent both shade alike (no ring)
    let nx = 0, ny = 1, nz = 0;
    { const gx = fieldL(x + e, y, z, Ls, M.ng) - df, gy = fieldL(x, y + e, z, Ls, M.ng) - df, gz = fieldL(x, y, z + e, Ls, M.ng) - df, gl = Math.hypot(gx, gy, gz) || 1;
      nx = gx / gl; ny = gy / gl; nz = gz / gl;
      nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz; }
    // baked SDF ambient occlusion: 3 taps along the normal darken eye sockets, nostrils, collar creases, armpits, waist and fingers
    { const d1 = fieldL(x + nx * 0.008, y + ny * 0.008, z + nz * 0.008, Ls, M.ng);
      const d2 = fieldL(x + nx * 0.024, y + ny * 0.024, z + nz * 0.024, Ls, M.ng);
      const d3 = fieldL(x + nx * 0.055, y + ny * 0.055, z + nz * 0.055, Ls, M.ng);
      const occ = Math.max(0, (0.008 - d1) / 0.008) * 0.45 + Math.max(0, (0.024 - d2) / 0.024) * 0.35 + Math.max(0, (0.055 - d3) / 0.055) * 0.28;
      ao[v] = clamp(1 - occ * 0.78, 0.28, 1); }
    // weights + layers
    let dmin = Infinity; const ds = [];
    for (const P of Ls.a) { if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1) { ds.push(null); continue; } const d = primD(P, x, y, z); ds.push(d); if (d < dmin) dmin = d; }
    lw.fill(0); touched.length = 0;
    for (let i = 0; i < Ls.a.length; i++) {
      const d = ds[i]; if (d === null) continue; const P = Ls.a[i];
      const ew = Math.exp(-(d - dmin) / (0.005 * P.ws)); if (ew > 0.01) { if (typeof P.w === 'number') add(P.w, ew); else P.w(x, y, z, (b, w) => add(b, w * ew)); }
      const em = Math.exp(-Math.abs(d - df) / 0.0016); lw[lix[P.l]] += em * (P.g + 1);   // outer layers win ties
    }
    for (const P of Ls.s) { if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1) continue; const d = -primD(P, x, y, z); lw[lix[P.l]] += Math.exp(-Math.abs(d - df) / 0.0012) * 3; }
    // top 4 bones
    let tw = 0;
    touched.sort((a, b) => acc[b] - acc[a]);
    for (let k = 0; k < 4 && k < touched.length; k++) tw += acc[touched[k]];
    for (let k = 0; k < 4; k++) { if (k < touched.length) { si[v * 4 + k] = touched[k]; sw[v * 4 + k] = acc[touched[k]] / (tw || 1); } }
    if (!touched.length) { si[v * 4] = nearestBone(x, y, z); sw[v * 4] = 1; }
    for (const b of touched) acc[b] = 0;
    // material
    let lt = 0; for (let i = 0; i < lw.length; i++) lt += lw[i];
    tc.setRGB(0, 0, 0); let r = 0, m = 0, em = 0, wt = 0, d0 = 0, d1 = 0, d2 = 0, d3 = 0;
    for (let i = 0; i < lw.length; i++) {
      const w = lt > 0 ? lw[i] / lt : (i === 0 ? 1 : 0); if (w < 0.002) continue; const Y = L[lnames[i]];
      pc.copy(Y.c); if (Y.cn) pc.multiplyScalar(1 + Y.cn * (vnoise(x * Y.cf, y * Y.cf, z * Y.cf) + 0.5 * vnoise(x * Y.cf * 3.1, y * Y.cf * 3.1, z * Y.cf * 3.1)));
      if (lnames[i] === 'skin' && S.rot) pc.lerp(pc.clone().setRGB(0.45, 0.42, 0.35), sstep(0.2, 0.6, vnoise(x * 9, y * 9 + 3, z * 9)) * 0.5);
      tc.r += pc.r * w; tc.g += pc.g * w; tc.b += pc.b * w; r += Y.rough * w; m += Y.metal * w; em += Y.emis * w; wt += Y.wet * w; d0 += Y.det[0] * w; d1 += Y.det[1] * w; d2 += Y.det[2] * w; d3 += Y.det[3] * w;
    }
    for (const p of plan.paints) {
      if (p.l && lw[lix[p.l]] / (lt || 1) < 0.5) continue;
      if (!p.qi) p.qi = p.q ? p.q.clone().invert() : qi;
      pv.set(x - p.c.x, y - p.c.y, z - p.c.z).applyQuaternion(p.qi);
      const dd = Math.hypot(pv.x / p.r.x, pv.y / p.r.y, pv.z / p.r.z) + (p.n ? p.n * 0.5 * vnoise(x * 60, y * 60, z * 60) : 0);
      const w = (1 - sstep(0.55, 1, dd)) * p.amt; if (w > 0) tc.lerp(p.color, w);
    }
    if (jawI >= 0) { // the band split between head and jaw is the inside of the mouth: a dark lip line when closed, the open mouth when it stretches
      let wj = 0, wh = 0; for (let k = 0; k < 4; k++) { const b = si[v * 4 + k]; if (b === jawI || b === lipLI) wj += sw[v * 4 + k]; else if (b !== neckI) wh += sw[v * 4 + k]; } wj = wj / Math.max(1e-6, wj + wh);
      const at = mouthAt ? mouthAt(x, y, z) : 1; if (at > 0 && wj > 0.04 && wj < 0.96) tc.lerp(mouthC, (1 - Math.abs(2 * wj - 1)) * 0.95 * at);
    }
    col.set([tc.r, tc.g, tc.b], v * 3); mat.set([r, m, em, wt], v * 4); det.set([d0, d1, d2, d3], v * 4);
  }
  return { pos, nor, col, mat, det, ao, si, sw };
}

function makeGeometry(plan, S) {
  const t0 = Date.now(), M = meshPlan(plan, S), t1 = Date.now(), D = vertexData(plan, S, M);
  if (globalThis.FIG_DEBUG) console.log('mesh', t1 - t0, 'ms, vertex data', Date.now() - t1, 'ms');
  const g = new THREE.BufferGeometry();
  // props (eyes, lids, teeth, tongue, seaweed): rigid on their bone
  const pn = plan.props.reduce((s, p) => s + p.geo.attributes.position.count, 0), base = D.pos.length / 3, tot = base + pn;
  const A = (src, k, T = Float32Array) => { const a = new T(tot * k); a.set(src); return a; };
  const pos = A(D.pos, 3), nor = A(D.nor, 3), col = A(D.col, 3), mat = A(D.mat, 4), det = A(D.det, 4), ao = A(D.ao, 1), si = A(D.si, 4, Uint16Array), sw = A(D.sw, 4);
  let o = base; const idx = M.idx.slice();
  for (const p of plan.props) {
    const G = p.geo; if (!G.attributes.normal) G.computeVertexNormals();
    const P = G.attributes.position, N = G.attributes.normal, Cc = G.attributes.color, pao = p.ao ?? 1;
    for (let i = 0; i < P.count; i++) {
      const v = o + i; pos.set([P.getX(i), P.getY(i), P.getZ(i)], v * 3); nor.set([N.getX(i), N.getY(i), N.getZ(i)], v * 3);
      col.set(Cc ? [Cc.getX(i), Cc.getY(i), Cc.getZ(i)] : [0.5, 0.5, 0.5], v * 3); mat.set(p.mat, v * 4); det.set([0.12, 0, 0, 0], v * 4); ao[v] = pao; si[v * 4] = p.bone; sw[v * 4] = 1;
    }
    if (G.index) for (let i = 0; i < G.index.count; i++) idx.push(o + G.index.getX(i)); else for (let i = 0; i < P.count; i++) idx.push(o + i);
    o += P.count;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4)); g.setAttribute('aDet', new THREE.BufferAttribute(det, 4));
  g.setAttribute('aAO', new THREE.BufferAttribute(ao, 1));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(tot > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
  return g;
}

// ---- material: one physically based material; colour, roughness, metal, glow, wetness & SDF AO per vertex; skin SSS + vertical hair sheen + triplanar micro-detail -------------
let DETAIL = null;
function detailTexture() {
  if (DETAIL) return DETAIL;
  const N = 256, data = new Uint8Array(N * N * 4), pn = (x, y, f) => { // tileable value noise
    const X = x * f, Y = y * f, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), m = k => ((k % f) + f) % f;
    const h = (a, b) => hashI(m(a), m(b), f) * 0.5 + 0.5; return lerp(lerp(h(i, j), h(i + 1, j), su), lerp(h(i, j + 1), h(i + 1, j + 1), su), sv);
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (x + y * N) * 4;
    const pores = 0.52 + 0.2 * pn(u, v, 16) - 0.16 * Math.pow(pn(u, v, 64), 5) * 2.2 + 0.08 * pn(u, v, 128);
    const tu = u * 28, tv = v * 28, warp = ((Math.floor(tu) + Math.floor(tv)) & 1) ? Math.sin(Math.PI * (tv % 1)) : Math.sin(Math.PI * (tu % 1));
    const weave = 0.3 + 0.55 * warp + 0.15 * pn(u, v, 32);
    const grain = 1 - Math.abs(pn(u, v, 24) * 2 - 1) * 0.65 - 0.18 * pn(u, v, 64);
    // vertical flowing strands along Y (high frequency across u, long smooth streaks along v)
    const wave = 0.015 * Math.sin(v * Math.PI * 4);
    const strands = 0.24 + 0.52 * pn((u + wave + 1) % 1, v * 0.125, 64) + 0.24 * pn((u - wave + 1) % 1, v * 0.25, 32);
    data[i] = clamp(pores, 0, 1) * 255; data[i + 1] = clamp(weave, 0, 1) * 255; data[i + 2] = clamp(grain, 0, 1) * 255; data[i + 3] = clamp(strands, 0, 1) * 255;
  }
  DETAIL = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); DETAIL.wrapS = DETAIL.wrapT = THREE.RepeatWrapping; DETAIL.magFilter = THREE.LinearFilter;
  DETAIL.minFilter = THREE.LinearMipmapLinearFilter; DETAIL.generateMipmaps = true; DETAIL.needsUpdate = true;
  return DETAIL;
}
export function figureMaterial(o = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, metalness: 1, clearcoat: 0.0001, clearcoatRoughness: 0.12, sheen: o.sheen ?? 0.28, sheenRoughness: 0.58, sheenColor: new THREE.Color(0.35, 0.3, 0.28) });
  const tex = detailTexture();
  m.onBeforeCompile = sh => {
    sh.uniforms.uDet = { value: tex }; sh.uniforms.uBump = { value: o.bump ?? 0.72 }; sh.uniforms.uTexScale = { value: o.texScale ?? 20 };
    sh.vertexShader = 'attribute vec4 aMat; attribute vec4 aDet; attribute float aAO; varying vec4 vMat; varying vec4 vDet; varying float vAO; varying vec3 vTri; varying vec3 vTriN; uniform float uTexScale;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vDet = aDet; vAO = aAO; vTri = position * uTexScale; vTriN = normal;');
    sh.fragmentShader = 'varying vec4 vMat; varying vec4 vDet; varying float vAO; varying vec3 vTri; varying vec3 vTriN; uniform sampler2D uDet; uniform float uBump; float fH;\n' +
      'vec4 figTri(vec3 p, vec3 n){ vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z + 1e-5); return texture2D(uDet, vec2(p.z, p.y)) * w.x + texture2D(uDet, p.xz) * w.y + texture2D(uDet, p.xy) * w.z; }\n' +
      'vec3 figBump(vec3 sp, vec3 sn, vec2 dh, float fd){ vec3 sx = normalize(dFdx(sp)), sy = normalize(dFdy(sp)); vec3 r1 = cross(sy, sn), r2 = cross(sn, sx); float det = dot(sx, r1) * fd; vec3 g = sign(det) * (dh.x * r1 + dh.y * r2); return normalize(abs(det) * sn - g); }\n' +
      sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 tN = normalize(vTriN); fH = dot(figTri(vTri, tN), vDet); float fHx = dot(figTri(vTri + dFdx(vTri), tN), vDet), fHy = dot(figTri(vTri + dFdy(vTri), tN), vDet);\nfloat fFade = clamp(1.0 - length(fwidth(vTri)) * 4.0, 0.0, 1.0); float fSkinMask = smoothstep(0.08, 0.35, vDet.x) * (1.0 - vMat.y); diffuseColor.rgb *= 1.0 + (fH - 0.5) * mix(0.14, 0.05, fSkinMask) * (0.4 + 0.6 * fFade);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vMat.x * mix(0.84 + 0.34 * fH, 0.94 + 0.14 * fH, fSkinMask), 0.03, 1.0);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vMat.y;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = figBump(-vViewPosition, normal, vec2(fHx - fH, fHy - fH) * uBump * mix(1.0, 0.28, fSkinMask) * fFade * (1.0 - vMat.y * 0.7), faceDirection);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vMat.z;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = vMat.w;\nmaterial.clearcoatRoughness = mix(0.24, 0.025, smoothstep(0.6, 0.95, vMat.w));\n#endif\n#ifdef USE_SHEEN\nmaterial.sheenColor *= (vDet.y * 0.85 + vDet.w * 1.15);\n#endif')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{\n  float fAo = clamp(vAO, 0.25, 1.0);\n  reflectedLight.indirectDiffuse *= fAo;\n  reflectedLight.indirectSpecular *= mix(1.0, fAo, 0.65);\n  reflectedLight.directDiffuse *= mix(1.0, fAo, 0.3);\n  if (fSkinMask > 0.01) {\n    float ndv = clamp(dot(normal, geometryViewDir), 0.0, 1.0);\n    float rim = pow(1.0 - ndv, 3.0);\n    float dirL = dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722));\n    vec3 sssCol = vec3(0.92, 0.32, 0.16) * (diffuseColor.rgb * 0.85 + vec3(0.06, 0.018, 0.01));\n    float termBand = smoothstep(0.0, 0.42, dirL) * (1.0 - smoothstep(0.32, 1.15, dirL));\n    reflectedLight.directDiffuse += sssCol * (termBand * 0.3 + rim * (0.14 * dirL + 0.055)) * fSkinMask * fAo;\n    reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.05, 0.97, 0.94), fSkinMask * 0.45);\n  }\n  float fHairMask = smoothstep(0.2, 0.7, vDet.w);\n  if (fHairMask > 0.01) {\n    float ndv = clamp(dot(normal, geometryViewDir), 0.0, 1.0);\n    float kSpec = pow(clamp(1.0 - abs(ndv - 0.55) * 2.1, 0.0, 1.0), 4.5);\n    reflectedLight.directSpecular += (diffuseColor.rgb * 0.5 + vec3(0.1)) * kSpec * 0.22 * fHairMask * fAo;\n  }\n}');
  };
  m.customProgramCacheKey = () => 'lens-figure-2';
  return m;
}

// ---- held items ------------------------------------------------------------------------------------------------------------------------------------
function heldMesh(kind, S, light) {
  const g = new THREE.Group(), metal = new THREE.MeshStandardMaterial({ color: '#3a332b', metalness: 0.8, roughness: 0.45 }), wood = new THREE.MeshStandardMaterial({ color: '#5a3d24', roughness: 0.8 });
  const glowC = new THREE.Color(S.colors.glow), glow = new THREE.MeshStandardMaterial({ color: glowC, emissive: glowC, emissiveIntensity: 2.2, roughness: 0.3, transparent: true, opacity: 0.92 });
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
  let lp = null;
  if (kind === 'lantern') { // hangs from the fist by its ring
    add(new THREE.TorusGeometry(0.03, 0.004, 6, 16), metal, 0, 0, 0, 0); const hang = -0.05;
    add(new THREE.CylinderGeometry(0.045, 0.05, 0.02, 12), metal, 0, hang - 0.01, 0); add(new THREE.CylinderGeometry(0.04, 0.04, 0.11, 12, 1, true), glow, 0, hang - 0.075, 0);
    add(new THREE.CylinderGeometry(0.05, 0.055, 0.02, 12), metal, 0, hang - 0.14, 0); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; add(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 4), metal, Math.cos(a) * 0.045, hang - 0.075, Math.sin(a) * 0.045); }
    lp = V(0, hang - 0.075, 0); g.userData.hang = true;
  } else if (kind === 'torch') { add(new THREE.CylinderGeometry(0.016, 0.012, 0.5, 8), wood, 0, 0.12, 0); add(new THREE.ConeGeometry(0.035, 0.1, 8), glow, 0, 0.42, 0); lp = V(0, 0.42, 0); }
  else if (kind === 'sword') { add(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8), wood, 0, 0, 0); add(new THREE.BoxGeometry(0.16, 0.018, 0.03), metal, 0, 0.07, 0); add(new THREE.BoxGeometry(0.045, 0.75, 0.008), new THREE.MeshStandardMaterial({ color: '#c9ced3', metalness: 1, roughness: 0.25 }), 0, 0.45, 0); }
  else if (kind === 'staff') { add(new THREE.CylinderGeometry(0.016, 0.018, 1.7, 8), wood, 0, 0.35, 0); add(new THREE.IcosahedronGeometry(0.045, 1), glow, 0, 1.22, 0); lp = V(0, 1.22, 0); }
  if (light && lp) { const pl = new THREE.PointLight(glowC, 2.5, 7, 2); pl.position.copy(lp); g.add(pl); g.userData.light = pl; }
  return g;
}

// ---- hair, brows and lashes: strand clumps on a second skinned mesh (the figure's bones + spring bones), anisotropic, with secondary motion ---------
export const HAIR_STYLES = ['short', 'long', 'bob', 'wavy', 'curly', 'afro', 'ponytail', 'bun', 'braids', 'pixie', 'mohawk', 'buzz', 'bald'];
const HC0 = V(0, 0.028, -0.012), HRR = V(0.073, 0.088, 0.097);
// strands in head-local reference units (J.H maps them onto the figure); each point carries weights { key: w } over 'head' and spring-chain bones
function hairPlan(S, J, detail) {
  const st = S.hair, R = rng(S.seed * 3.7 + 11), cr = S.youth ? 1.06 : 1, RR = HRR.clone().multiplyScalar(cr), dens = detail === 'low' ? 0.22 : detail === 'medium' ? 0.5 : 1;
  const strands = [], chains = [], extra = [];
  const nrm = p => V((p.x - HC0.x) / (RR.x * RR.x), (p.y - HC0.y) / (RR.y * RR.y), (p.z - HC0.z) / (RR.z * RR.z)).normalize();
  const push = (p, off) => { const dx = (p.x - HC0.x) / (RR.x * off), dy = (p.y - HC0.y) / (RR.y * off), dz = (p.z - HC0.z) / (RR.z * off), k = Math.hypot(dx, dy, dz); if (k < 1) { p.x = HC0.x + dx / k * RR.x * off; p.y = HC0.y + dy / k * RR.y * off; p.z = HC0.z + dz / k * RR.z * off; } return p; };
  const body = p => { // neck and shoulders, so long hair rests on them; and the face stays clear
    if (p.y < -0.05) { const dx = p.x, dz = p.z + 0.012, d = Math.hypot(dx, dz); if (d < 0.062) { p.x = dx / (d || 1) * 0.062; p.z = dz / (d || 1) * 0.062 - 0.012; } }
    const ex = p.x / 0.22, ey = (p.y + 0.29) / 0.115, ez = (p.z + 0.012) / 0.135, k = Math.hypot(ex, ey, ez); if (k < 1) { p.y = -0.29 + ey / k * 0.115; p.x = ex / k * 0.22; p.z = ez / k * 0.135 - 0.012; }
    const xm = 0.083 * sstep(0.075, 0.035, p.y) * sstep(-0.17, -0.12, p.y);   // face clear, ramped so strands slope off the temples (no ledge)
    if (p.z > -0.02 && Math.abs(p.x) < xm) p.x = Math.sign(p.x || 1) * xm;
    return p;
  };
  const inFace = p => p.z > -0.005 && p.y > -0.16 && p.y < 0.06 && Math.abs(p.x) < 0.083 * sstep(0.075, 0.035, p.y) - 0.006;
  const above = (p, lift = 0) => V(0, -1, 0.44).normalize().dot(p.clone().sub(V(0, 0.032 + lift, 0.058))) < 0 && !(Math.abs(p.x) > 0.055 && p.y < 0.012 && p.z > -0.05 && p.z < 0.03);
  const root = (lift = 0, off = 1.04) => { for (let i = 0; i < 60; i++) { const u = R() * 2 - 1, a = R() * Math.PI * 2, d = V(Math.sqrt(1 - u * u) * Math.cos(a), u, Math.sqrt(1 - u * u) * Math.sin(a)); const p = V(HC0.x + d.x * RR.x * off, HC0.y + d.y * RR.y * off, HC0.z + d.z * RR.z * off); if (above(p, lift)) return p; } return null; };
  const tang = (p, a) => { const n = nrm(p); return a.clone().addScaledVector(n, -a.dot(n)).normalize(); };
  // grow one strand from a root along a flow, clinging to the head (off), sagging with gravity g, then hanging (body collisions)
  const grow = (p0, flow, len, o = {}) => {
    const K = o.K || Math.max(3, Math.round(len / 0.012)), step = len / K, pts = [p0.clone()]; let p = p0.clone(), d = tang(p0, flow);
    for (let k = 1; k <= K; k++) {
      const s = k / K, g = (o.g ?? 0.5) * sstep(o.g0 ?? 0.15, 0.7, s);
      const want = (o.flowAt ? o.flowAt(p, s) : flow).clone().normalize().lerp(V(0, -1, -0.12).normalize(), g);
      d.lerp(want, o.turn ?? 0.35).normalize(); p = p.clone().addScaledVector(d, step);
      const off = lerp(1.0, (o.off ?? 1.075) + (o.lift ?? 0) * s, sstep(0, o.rise ?? 0.3, s)); push(p, off);
      if (o.body !== false && k > 2 && inFace(p)) break;   // a fringe ends at the brow: pushed aside it piled into ledges over the forehead and horns at the temples
      if (o.body !== false) body(p); if (o.clamp && o.clamp(p, s) === false) break;   // clamp may end the strand (return false)
      if (p.y > HC0.y - RR.y * 0.25) d = tang(p, d);   // still on the head: keep tangent to it
      pts.push(p);
    }
    return pts;
  };
  const curl = (pts, r, f, ph) => { // a helix around the path (curly hair)
    const out = [pts[0]]; for (let k = 1; k < pts.length; k++) { const t = pts[Math.min(k + 1, pts.length - 1)].clone().sub(pts[k - 1]).normalize(), b1 = new THREE.Vector3().crossVectors(t, V(0.3, 1, 0.2)).normalize(), b2 = new THREE.Vector3().crossVectors(t, b1);
      const a = ph + k * f, rr = r * sstep(0, 2, k); out.push(pts[k].clone().addScaledVector(b1, Math.cos(a) * rr).addScaledVector(b2, Math.sin(a) * rr)); } return out;
  };
  const add = (pts, w, o = {}) => pts.length < 3 ? 0 : strands.push(   // a strand that ended at once (brow line) has no length to draw (and 1 point is 0 / 0)
    { pts, w, wt: o.wt || null, c: o.c ?? (R() - 0.5), flat: o.flat ?? 1, layer: o.layer || 0, axis: o.axis ? pts.map((q, k) => o.axis.getPoint(Math.min(1, k / (pts.length - 1)) * (st === 'braids' ? 0.95 : 1))) : null });
  const headOnly = () => ({ head: 1 });
  // spring chains: points in head-local units, the first one fixed on the head
  const chain = (pts, stiff = 0.12) => { chains.push({ pts, stiff }); return chains.length - 1; };
  const chainW = (ci, p, y0, y1) => { // weights of a point to chain ci from its height between the chain's ends
    const c = chains[ci].pts, n = c.length - 1; let best = 0, bd = Infinity, bu = 0;
    for (let j = 0; j < n; j++) { const a = c[j], b = c[j + 1], ab = b.clone().sub(a), u = clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1), q = a.clone().addScaledVector(ab, u), d = q.distanceToSquared(p); if (d < bd) { bd = d; best = j; bu = u; } }
    const w = {}; w['c' + ci + '_' + best] = 1 - bu * 0.5; if (best + 1 < n) w['c' + ci + '_' + (best + 1)] = bu * 0.5; else w['c' + ci + '_' + best] = 1;
    return w;
  };
  const mix = (a, b, t) => { const o = {}; for (const k in a) o[k] = (o[k] || 0) + a[k] * (1 - t); for (const k in b) o[k] = (o[k] || 0) + b[k] * t; return o; };
  // long hair: five chains round the back, weights by angle and height
  const longChains = (len) => {
    const ids = [];
    for (const th of [-1.75, -0.95, 0, 0.95, 1.75]) {
      const pts = []; let p = V(Math.sin(th) * 0.085, -0.035, -Math.cos(th) * 0.095 - 0.012); pts.push(p.clone());
      for (let k = 1; k <= 4; k++) { p = p.clone().add(V(Math.sin(th) * 0.012, -len / 4, -Math.cos(th) * 0.01)); body(push(p, 1.08)); pts.push(p.clone()); }
      ids.push(chain(pts, 0.1));
    }
    return p => { const th = Math.atan2(p.x, -(p.z + 0.012)), u = clamp((th + 1.75) / 3.5 * 4, 0, 4), i = Math.min(3, Math.floor(u)), f = u - i, hw = sstep(-0.07, -0.005, p.y);
      return mix(mix(chainW(ids[i], p), chainW(ids[i + 1], p), f), headOnly(), hw); };
  };
  const N = n => Math.max(8, Math.round(n * dens));
  if (st === 'short' || st === 'pixie' || st === 'mohawk' || (st === 'curly' && S.fem < 0.5)) {
    const W = V(0.012, 0.11, -0.055), fr = st === 'pixie' ? 0.02 : 0;
    for (let i = 0; i < N(st === 'mohawk' ? 500 : 950); i++) {
      const p = root(0, 1.035); if (!p) continue;
      if (st === 'mohawk' && Math.abs(p.x) > 0.022) continue;
      const front = sstep(0.0, 0.07, p.z), a = p.clone().sub(W).setY(0).normalize().add(V(0, st === 'mohawk' ? 1.4 : -0.15, front * (0.9 + fr * 20)));
      const len = st === 'mohawk' ? 0.05 + 0.03 * R() : (0.028 + 0.03 * R()) * (1 + front * (0.6 + fr * 25)) * (st === 'curly' ? 0.8 : 1);
      let pts = grow(p, a, len, { g: st === 'mohawk' ? 0 : 0.18 + front * 0.3, off: st === 'mohawk' ? 1.0 : 1.06, lift: st === 'mohawk' ? 0.5 : 0.02, K: 5, clamp: q => !(q.z > 0.04 && q.y < 0.052) }); // the fringe ends at the brow line (a y floor here flattened it into a visor ledge and temple horns)
      if (st === 'curly') pts = curl(pts, 0.004, 1.9, R() * 6);
      add(pts, headOnly, { flat: st === 'mohawk' ? 0.3 : 1 });
    }
  } else if (st === 'afro') {
    for (let i = 0; i < N(1500); i++) {
      const p = root(0.006, 1.0); if (!p) continue; const n = nrm(p), sh = 1.22 + 0.32 * R();
      const q = V(HC0.x + (p.x - HC0.x) * sh, HC0.y + (p.y - HC0.y) * sh * 1.04 + 0.012, HC0.z + (p.z - HC0.z) * sh);
      if (q.z > 0.05 && q.y < 0.06) continue;
      const pts = []; const b1 = new THREE.Vector3().crossVectors(n, V(0.2, 1, 0.3)).normalize(), b2 = new THREE.Vector3().crossVectors(n, b1), ph = R() * 6;
      for (let k = 0; k <= 6; k++) { const a = ph + k * 1.5; pts.push(q.clone().addScaledVector(n, k * 0.0035 - 0.01).addScaledVector(b1, Math.cos(a) * 0.006).addScaledVector(b2, Math.sin(a) * 0.006)); }
      add(pts, headOnly, { flat: 0.4 });
    }
  } else if (st === 'long' || st === 'wavy' || st === 'bob' || st === 'curly') {
    const len = st === 'bob' ? 0.15 : st === 'curly' ? 0.22 : 0.3 + 0.04 * R(), wf = st === 'bob' ? null : longChains(len * 0.85), part = (R() - 0.5) * 0.03;
    for (let i = 0; i < N(1100); i++) {
      const p = root(0, 1.04); if (!p) continue;
      const side = Math.sign(p.x - part) || 1, front = sstep(0.03, 0.075, p.z), bang = st === 'bob' && front > 0.5 && Math.abs(p.x) < 0.045;
      // hairline strands sweep back and aside over the scalp before they fall (flowing down they crossed the forehead as a band)
      const a = bang ? V(0, -0.6, 1) : V(side * (1 - front * 0.4), -0.35 + front * 0.55, -0.5 - front * 0.5);
      const L = bang ? 0.075 : len * (0.75 + 0.3 * R()) * (1 - front * (st === 'bob' ? 0.1 : 0.35));
      let pts = grow(p, a, L, { g: bang ? 0.6 : 0.85, g0: bang ? 0 : 0.05 + front * 0.3, off: 1.05 + 0.04 * R(), K: bang ? 6 : Math.round(12 * (L / 0.3)) + 4, turn: 0.4,
        clamp: bang ? (q => { if (q.y < 0.047) return false; if (q.z < 0.09 && q.y < 0.07) push(q, 1.1); }) : st === 'bob' ? (q => { if (q.y < -0.07) q.y = -0.07 + (q.y + 0.07) * 0.2; }) : null });
      if (st === 'wavy') pts = pts.map((q, k) => k < 3 ? q : q.clone().add(V(Math.sin(k * 0.9 + i) * 0.004, 0, Math.cos(k * 0.9 + i) * 0.004)));
      if (st === 'curly') pts = curl(pts, 0.007, 1.3, R() * 6);
      if (!bang && pts.some(q => q.y > p.y + 0.012 + front * 0.03)) continue;   // hairline strands may climb a little as they sweep back
      add(pts, wf || headOnly, { layer: R() < 0.4 && p.z < 0.02 ? 1 : 0 });
    }
  } else if (st === 'ponytail' || st === 'bun' || st === 'braids') {
    const gathers = st === 'braids' ? [V(0.05, -0.012, -0.075), V(-0.05, -0.012, -0.075)] : [st === 'bun' ? V(0, 0.082, -0.088) : V(0, 0.05, -0.1)];
    for (let i = 0; i < N(900); i++) {
      const p = root(0, 1.035); if (!p) continue;
      const G = st === 'braids' ? gathers[p.x >= 0 ? 0 : 1] : gathers[0], pts = [p.clone()], K = 9;
      for (let k = 1; k <= K; k++) { const s = k / K, q = p.clone().lerp(G, s); push(q, 1.06 - 0.02 * s); pts.push(q); }
      add(pts, headOnly, { flat: 1 });
    }
    for (const G of gathers) extra.push({ band: G.clone(), r: st === 'bun' ? 0.02 : 0.013, n: nrm(G) });
    if (st === 'bun') { // coiled strands round a ball
      const c = gathers[0].clone().add(V(0, 0.01, -0.022));
      for (let i = 0; i < N(260); i++) { const pts = [], a0 = R() * 6.28, tilt = R() * 3.14; for (let k = 0; k <= 14; k++) { const a = a0 + k * 0.42, r = 0.03 * (0.9 + 0.1 * Math.sin(k)); pts.push(c.clone().add(V(Math.cos(a) * r, Math.sin(a) * r * Math.cos(tilt), Math.sin(a) * r * Math.sin(tilt)))); } add(pts, headOnly, { flat: 0.7 }); }
    } else {
      for (const G of gathers) {
        const L = st === 'braids' ? 0.3 : 0.27, dirs = st === 'braids' ? V(Math.sign(G.x) * 0.25, -1, -0.2) : V(0, -0.55, -0.85), cp = [G.clone()]; let q = G.clone();
        for (let k = 1; k <= 4; k++) { q = q.clone().addScaledVector(dirs.clone().lerp(V(0, -1, -0.05), k / 4).normalize(), L / 4); push(q, 1.15); body(q); cp.push(q.clone()); }
        const ci = chain(cp, st === 'braids' ? 0.08 : 0.06), curve = new THREE.CatmullRomCurve3(cp);
        if (st === 'ponytail') for (let i = 0; i < N(220); i++) { const a = R() * 6.28, rr = Math.sqrt(R()), pts = [];
          for (let k = 0; k <= 12; k++) { const s = k / 12, c = curve.getPoint(s), bulge = 0.016 * Math.sin(Math.PI * Math.min(1, s * 1.15 + 0.1)) + 0.006; pts.push(c.add(V(Math.cos(a) * rr * bulge, 0, Math.sin(a) * rr * bulge * 0.8))); }
          add(pts, p => chainW(ci, p), { flat: 0.15, axis: curve }); }
        else for (let b = 0; b < 3; b++) for (let i = 0; i < N(14); i++) { const pts = [], jx = (R() - 0.5) * 0.004, jz = (R() - 0.5) * 0.004;
          for (let k = 0; k <= 30; k++) { const s = k / 30, c = curve.getPoint(s * 0.95), t = curve.getTangent(s * 0.95), side = new THREE.Vector3().crossVectors(t, V(0, 0, 1)).normalize(), a = s * 26 + b * 2.094, r = 0.008 * (1 - 0.35 * s);
            pts.push(c.addScaledVector(side, Math.sin(a) * r + jx).add(V(0, 0, Math.cos(a) * r * 0.6 + jz))); }
          add(pts, p => chainW(ci, p), { flat: 0.15, axis: curve }); }
        extra.push({ band: curve.getPoint(st === 'braids' ? 0.96 : 0.04), r: st === 'braids' ? 0.006 : 0.012, n: curve.getTangent(0.5) });
      }
    }
  }
  return { strands, chains, extra };
}
// brows (short hairs along the arch, on the brow bones) and lashes (a curled fan on the lid bone): figure reference coordinates
function faceHairs(S, J, er, out) {
  if (S.kind === 'robot' || S.kind === 'clockwork' || S.plan === 'quad') return;
  const R = rng(S.seed * 5.1 + 2), H = J.H, hs = J.hs, qh = J.qh, bw = (S.face.brow) * (1.05 - 0.4 * J.fem), lashL = (0.75 + 0.5 * J.fem) * (S.age ? 0.7 : 1);
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R', inner = V(0.011 * s, 0.0262, 0.0838), outer = V(0.046 * s, 0.0232, 0.0735), n0 = rng(S.seed + s * 7);
    if (!S.rot) for (let i = 0; i < Math.round(90 * (0.6 + 0.4 * bw)); i++) {
      const t = Math.pow(R(), 0.85), base = inner.clone().lerp(outer, t), arch = Math.sin(Math.PI * Math.min(1, t * 1.2)) * 0.0035 * (0.7 + 0.6 * J.fem);
      base.y += arch + (R() - 0.5) * 0.0042 * (1 - t * 0.5) * bw; base.z += 0.0028 - t * 0.0016;
      const dir = V(s * (0.25 + 0.75 * t), 1 - t * 0.85, 0.15).normalize(), len = (0.0062 + 0.003 * R()) * (1 - 0.35 * t), pts = [];
      for (let k = 0; k <= 3; k++) { const q = base.clone().addScaledVector(dir, len * k / 3); q.z += 0.0011 * Math.sin(k / 3 * Math.PI); pts.push(H(q.x, q.y, q.z)); }
      out.push({ pts, w: { ['browIn' + X]: 1 - t, ['browOut' + X]: t }, width: 0.00085 * hs, c: (R() - 0.5) * 0.4, brow: true });
    }
    // lashes: along the upper lid edge, longest in the middle, curling up and out
    const ec = H(0.0305 * s, 0.006, 0.0725), rr = er * 1.075;
    for (let i = 0; i < 46; i++) {
      const u = i / 45, phi = lerp(0.18, Math.PI - 0.18, u), th = 1.25, e = V(-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th));
      const radial = e.clone(), up = V(0, 1, 0), len = er * (0.3 + 0.32 * Math.sin(Math.PI * u)) * lashL * (s > 0 ? (u > 0.5 ? 1.1 : 0.85) : (u < 0.5 ? 1.1 : 0.85)), pts = [];
      for (let k = 0; k <= 4; k++) { const f = k / 4, d = radial.clone().multiplyScalar(0.8 - 0.2 * f).addScaledVector(up, 0.2 + 0.55 * f * f).normalize(); const q = e.clone().multiplyScalar(rr).addScaledVector(d, len * f).applyQuaternion(qh).add(ec); pts.push(q); }
      out.push({ pts, w: { ['lid' + X]: 1 }, width: 0.0003 * hs, c: -0.6, lash: true });
    }
  }
}
// spring bones: verlet points that follow the animated chain and swing behind it (hair, braids, tails); colliders are world spheres
const _sa = V(), _sb = V(), _sq = new THREE.Quaternion(), _sq2 = new THREE.Quaternion();
function springChains(list) {
  for (const c of list) { c.p = c.bones.map(() => V()); c.p.push(V()); c.o = c.p.map(() => V()); c.len = []; c.init = false; }
  return {
    update(dt, cols, o = {}) {
      const k60 = clamp(dt * 60, 0, 2), g = (o.gravity ?? 9.8) * dt * dt;
      for (const c of list) {
        const n = c.bones.length;
        for (const b of c.bones) b.quaternion.identity();
        c.bones[0].updateMatrixWorld(true);
        const T = c.T || (c.T = c.p.map(() => V()));
        for (let j = 0; j < n; j++) c.bones[j].getWorldPosition(T[j]);
        T[n].copy(c.tip).applyMatrix4(c.bones[n - 1].matrixWorld);
        if (!c.init || T[0].distanceToSquared(c.p[0]) > 1) { for (let j = 0; j <= n; j++) { c.p[j].copy(T[j]); c.o[j].copy(T[j]); } for (let j = 1; j <= n; j++) c.len[j] = T[j].distanceTo(T[j - 1]); c.init = true; }
        c.p[0].copy(T[0]); c.o[0].copy(T[0]);
        const damp = Math.pow(c.damp ?? 0.9, k60), stiff = 1 - Math.pow(1 - c.stiff, k60);
        for (let j = 1; j <= n; j++) {
          const p = c.p[j], q = c.o[j]; _sa.subVectors(p, q).multiplyScalar(damp); q.copy(p); p.add(_sa); p.y -= g * (c.grav ?? 1);
          if (o.wind) p.addScaledVector(o.wind, dt * dt);
          p.lerp(T[j], stiff * (1 - 0.5 * (j - 1) / n));
        }
        for (let it = 0; it < 2; it++) for (let j = 1; j <= n; j++) {
          const p = c.p[j];
          for (const s of cols) { _sa.subVectors(p, s.c); const d = _sa.length(); if (d < s.r) p.addScaledVector(_sa, (s.r - d) / (d || 1)); }
          _sa.subVectors(p, c.p[j - 1]); const d = _sa.length() || 1; p.copy(c.p[j - 1]).addScaledVector(_sa, c.len[j] / d);
        }
        for (let j = 0; j < n; j++) { // aim each bone at the next point
          const b = c.bones[j]; b.updateMatrixWorld(true); b.getWorldPosition(_sa);
          if (j + 1 < n) c.bones[j + 1].getWorldPosition(_sb); else _sb.copy(c.tip).applyMatrix4(b.matrixWorld);
          _sb.sub(_sa).normalize(); const want = c.p[j + 1].clone().sub(_sa).normalize();
          _sq.setFromUnitVectors(_sb, want); b.getWorldQuaternion(_sq2); _sq2.premultiply(_sq);
          b.parent.getWorldQuaternion(_sq); b.quaternion.copy(_sq.invert().multiply(_sq2));
        }
        c.bones[0].updateMatrixWorld(true);
      }
    },
  };
}
// strand ribbons -> geometry (positions in figure reference metres, scaled later), skinned to the hair skeleton's bone indices
function hairGeometry(S, J, plan, fh, boneIx, hairCol) {
  const pos = [], nor = [], tan = [], col = [], uv = [], ids = [], si = [], sw = [], idx = [], c = new THREE.Color(), base = new THREE.Color(hairCol), root = base.clone().multiplyScalar(0.55), tipC = base.clone().lerp(new THREE.Color('#f3dcb0'), S.age ? 0.08 : 0.16);
  const grey = S.age ? 0.5 : 0, Hq = J.qh;
  const ribbon = (pts, wFn, width, cj, flat, layer, opts = {}) => {
    const n = pts.length, b0 = pos.length / 3; let prev = null; if (n < 2) return;
    for (let k = 0; k < n; k++) {
      const p = pts[k], t = pts[Math.min(k + 1, n - 1)].clone().sub(pts[Math.max(k - 1, 0)]).normalize();
      let out = opts.lash || opts.brow ? p.clone().sub(J.H(0, 0.0, 0.0)).normalize() : opts.axis ? p.clone().sub(opts.axis[k]) : p.clone().sub(J.H(HC0.x, HC0.y - 0.02, HC0.z)).normalize();
      if (opts.axis) { if (out.lengthSq() < 1e-10) out.set(0, 0, -1); out.normalize(); }
      // the card's width axis: across the strand and along the scalp. Where the strand runs out from the head (a root rising, a fringe lifting) t x out
      // vanishes and its direction is noise (a fixed fallback laid those cards flat sideways: ledges over the brow, horns at the temples), so the previous
      // segment's axis is carried along (parallel transport) and wins as t x out weakens; signs stay continuous
      let side = new THREE.Vector3().crossVectors(t, out); const ls = side.length();
      if (prev) { const ps = prev.clone().addScaledVector(t, -prev.dot(t)); if (side.dot(ps) < 0) side.negate(); side.multiplyScalar(sstep(0.15, 0.6, ls)).addScaledVector(ps, 1 - sstep(0.15, 0.6, ls)); }
      if (side.lengthSq() < 1e-8) side.crossVectors(t, Math.abs(t.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)); side.normalize(); prev = side.clone();
      // scalp hair shades mostly with the head's normal (flat card normals lit each card on its own: a blocky patchwork of light and dark slabs)
      const nn = new THREE.Vector3().crossVectors(side, t).normalize().lerp(out, 1 - flat * (opts.lash || opts.brow || opts.axis ? 1 : 0.4)).normalize();
      const s = k / (n - 1), w = width * (opts.lash ? (1 - s * 0.8) : opts.brow ? (1 - s * 0.7) : (1 - 0.86 * Math.pow(s, 1.4))) * (1 + 0.2 * layer);
      const ws = typeof wFn === 'function' ? wFn(opts.local ? opts.local[k] : p) : wFn, keys = Object.keys(ws).sort((a, b) => ws[b] - ws[a]).slice(0, 4); let tw = 0; for (const kk of keys) tw += ws[kk];
      if (opts.lash || opts.brow) c.setRGB(0.03, 0.022, 0.02).lerp(base, opts.brow ? 0.5 : 0.08);
      else { c.copy(root).lerp(base, sstep(0, 0.35, s)).lerp(tipC, sstep(0.55, 1, s) * 0.5); c.multiplyScalar(1 + cj * 0.22 - layer * 0.08); if (grey) c.lerp(new THREE.Color('#d8d4cc'), grey * (0.4 + 0.6 * Math.abs(cj) * 2)); }
      for (const e of [-1, 1]) {
        ids.push(opts.id ?? 0);
        pos.push(p.x + side.x * w * e, p.y + side.y * w * e, p.z + side.z * w * e); nor.push(nn.x, nn.y, nn.z); tan.push(t.x, t.y, t.z, 1); col.push(c.r, c.g, c.b); uv.push(e, s);
        for (let q = 0; q < 4; q++) { si.push(q < keys.length ? boneIx[keys[q]] ?? 0 : 0); sw.push(q < keys.length ? ws[keys[q]] / (tw || 1) : 0); }
      }
      if (k < n - 1) { const a = b0 + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  };
  let hid = 0; const hs = J.hs, wBase = (S.hair === 'afro' ? 0.0042 : S.hair === 'curly' ? 0.0034 : 0.0046) * hs;
  for (const st of plan.strands) {
    const world = st.pts.map(p => J.H(p.x, p.y, p.z));
    ribbon(world, st.w, wBase * (st.layer ? 2.2 : 1) * (0.75 + 0.5 * Math.abs(st.c)), st.c, st.flat, st.layer, { local: st.pts, id: hid++, axis: st.axis ? st.axis.map(p => J.H(p.x, p.y, p.z)) : null });
  }
  for (const e of plan.extra) if (e.band) { // hair ties
    const bc = new THREE.Color(S.colors.accent || '#3a2b55'), n = e.n.clone().normalize(), a = new THREE.Vector3().crossVectors(n, V(0, 1, 0.3)).normalize(), b = new THREE.Vector3().crossVectors(n, a), pts = [];
    for (let k = 0; k <= 20; k++) { const t = k / 20 * Math.PI * 2; pts.push(e.band.clone().addScaledVector(a, Math.cos(t) * e.r).addScaledVector(b, Math.sin(t) * e.r)); }
    const b0 = pos.length / 3; ribbon(pts.map(p => J.H(p.x, p.y, p.z)), p => (plan.chains.length ? { ...{} } : { head: 1 }), 0.004 * hs, 0, 0, 0, { local: pts });
    for (let v = b0; v < pos.length / 3; v++) { col[v * 3] = bc.r * 0.6; col[v * 3 + 1] = bc.g * 0.6; col[v * 3 + 2] = bc.b * 0.6; }
    const wn = plan.chains.length ? closestChainW(plan, e.band) : { head: 1 }; for (let v = b0; v < pos.length / 3; v++) { const ks = Object.keys(wn); for (let q = 0; q < 4; q++) { si[v * 4 + q] = q < ks.length ? boneIx[ks[q]] ?? 0 : 0; sw[v * 4 + q] = q < ks.length ? wn[ks[q]] : 0; } }
  }
  for (const f of fh) ribbon(f.pts, f.w, f.width, f.c, 1, 0, { lash: f.lash, brow: f.brow });
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('tangent', new THREE.Float32BufferAttribute(tan, 4));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('lensFigHairId', new THREE.Float32BufferAttribute(ids, 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  return g;
}
function closestChainW(plan, p) { let best = 0, bd = Infinity; plan.chains.forEach((c, i) => { const d = c.pts[0].distanceToSquared(p); if (d < bd) { bd = d; best = i; } }); return bd < 0.0009 ? { ['c' + best + '_0']: 1 } : { head: 1 }; }
// hair material: anisotropic GGX along the strands (three's anisotropy on the strand tangent), soft sheen, fine strand streaks, soft alpha-to-coverage edges
function hairMaterial(color) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.36, metalness: 0, anisotropy: 0.85, sheen: 0.22, sheenRoughness: 0.5, sheenColor: new THREE.Color(color).multiplyScalar(0.7), side: THREE.DoubleSide, alphaToCoverage: true, specularIntensity: 0.5 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float lensFigHairId; varying float lensFigHairV;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlensFigHairV = lensFigHairId;');
    sh.fragmentShader = 'varying float lensFigHairV; float lensFigHairHash(float n){ return fract(sin(n * 91.345) * 47453.21); }\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { float e = abs(vUv.x); float st = lensFigHairHash(floor((vUv.x * 0.5 + 0.5) * 6.0) + mod(lensFigHairV, 997.0) * 7.13);
        diffuseColor.rgb *= (0.78 + 0.34 * st) * (1.0 - 0.35 * e * e);
        diffuseColor.a = (1.0 - smoothstep(0.55, 1.0, e)) * (1.0 - 0.85 * smoothstep(0.7, 1.0, vUv.y)); }`); // soft sides and soft tips (square card ends read as blocks)
  };
  m.customProgramCacheKey = () => 'lens-figure-hair-3';
  return m;
}

// ---- cloth: capes and skirts as verlet sheets pinned to the bones, colliding with capsules round the legs and torso (world-space simulation) ---------
let WEAVE = null;
function weaveTexture() {
  if (WEAVE) return WEAVE; const N = 64, d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = (x % 8) / 8, v = (y % 8) / 8, over = ((x >> 3) + (y >> 3)) & 1, h = over ? Math.sin(Math.PI * u) : Math.sin(Math.PI * v), i = (x + y * N) * 4; d[i] = d[i + 1] = d[i + 2] = 90 + 150 * h; d[i + 3] = 255; }
  WEAVE = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); WEAVE.wrapS = WEAVE.wrapT = THREE.RepeatWrapping; WEAVE.magFilter = THREE.LinearFilter; WEAVE.minFilter = THREE.LinearMipmapLinearFilter; WEAVE.generateMipmaps = true; WEAVE.needsUpdate = true; return WEAVE;
}
const _cv = V(), _cw = V(), _cm = new THREE.Matrix4();
function createCloth(type, S, plan, sc, named, color, sim) {
  const J = plan.J, bones = plan.bones, bi = plan.bi, cape = type === 'cape', long = S.outfit.skirt === 'long' || S.outfit.skirt === 'dress';
  const W = cape ? 12 : 30, Hn = cape ? 16 : (long ? 13 : 7), wrap = !cape, P = [], pin = [];
  const anchorBone = cape ? 'chest' : 'hips', ab = bi[anchorBone], abp = bones[ab].p;
  for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
    let p;
    if (cape) { const u = i / (W - 1), x = lerp(0.2, -0.2, u) * J.sh * (1 + j * 0.018);
      p = J.chest.clone().add(V(x, 0.18 - 0.025 * (1 - Math.sin(Math.PI * u)), -0.122).applyQuaternion(J.qc)).add(V(0, -j * 1.04 / (Hn - 1), -0.008 * j)); }
    else { const a = i / W * Math.PI * 2, rx = 0.16 * J.hip + S.fat * 0.04 + 0.012, rz = 0.122 + S.fat * 0.03, f = 1 + j * (long ? 0.035 : 0.075);
      p = V(Math.sin(a) * rx * f, J.legL + 0.085 - j * (long ? 0.064 : 0.05), Math.cos(a) * rz * f - 0.004); }
    P.push(p); if (j === 0) pin.push(i);
  }
  const N = P.length, pos = new Float32Array(N * 3), prev = new Float32Array(N * 3), rest = new Float32Array(N * 3), uv = new Float32Array(N * 2), idx = [];
  P.forEach((p, k) => { rest.set([(p.x - abp.x) * sc, (p.y - abp.y) * sc, (p.z - abp.z) * sc], k * 3); uv.set([(k % W) / (W - 1) * (cape ? 6 : 10), Math.floor(k / W) / (Hn - 1) * (cape ? 8 : 4)], k * 2); });
  const cols = wrap ? W : W - 1;
  for (let j = 0; j < Hn - 1; j++) for (let i = 0; i < cols; i++) { const a = j * W + i, b = j * W + (i + 1) % W, c = a + W, d = b + W; idx.push(a, c, b, b, c, d); }
  // constraints: structural, shear, bend (two apart)
  const C = [], link = (a, b) => C.push(a, b, P[a].distanceTo(P[b]) * sc);
  for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) { const a = j * W + i, r = (i + 1) % W;
    if (wrap || i < W - 1) link(a, j * W + r); if (j < Hn - 1) link(a, a + W);
    if (j < Hn - 1 && (wrap || i < W - 1)) { link(a, (j + 1) * W + r); link(j * W + r, a + W); }
    if (j < Hn - 2) link(a, a + 2 * W); if (wrap || i < W - 2) link(a, j * W + (i + 2) % W); }
  const CL = new Float32Array(C);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  const col = new THREE.Color(color), tex = weaveTexture();
  const mat = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.82, sheen: 1, sheenRoughness: 0.55, sheenColor: col.clone().lerp(new THREE.Color('#ffffff'), 0.35), side: THREE.DoubleSide, bumpMap: tex, bumpScale: 0.6 });
  const mesh = new THREE.Mesh(g, mat); mesh.name = 'figure-' + type; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.matrixWorldAutoUpdate = false;
  // colliders: capsules [boneA, boneB, radius] in the figure's metres
  const cap = cape ? [['hips', 'neck', 0.135], ['thighL', 'shinL', 0.085], ['thighR', 'shinR', 0.085], ['shinL', 'footL', 0.065], ['shinR', 'footR', 0.065]] : [['hips', 'spine', 0.13], ['thighL', 'shinL', 0.088], ['thighR', 'shinR', 0.088], ['shinL', 'footL', 0.062], ['shinR', 'footR', 0.062]];
  const capsW = cap.map(c => ({ a: named[c[0]], b: named[c[1]], r: c[2] * sc, A: V(), B: V() }));
  let init = false, acc = 0; const A = named[anchorBone], wind = V();
  const place = (k, out) => out.set(rest[k * 3], rest[k * 3 + 1], rest[k * 3 + 2]).applyMatrix4(A.matrixWorld);
  function step(h) {
    const g2 = 9.8 * h * h;
    for (let k = 0; k < N; k++) { const o = k * 3; if (k < W) { place(k, _cv); prev[o] = pos[o]; prev[o + 1] = pos[o + 1]; prev[o + 2] = pos[o + 2]; pos[o] = _cv.x; pos[o + 1] = _cv.y; pos[o + 2] = _cv.z; continue; }
      const x = pos[o], y = pos[o + 1], z = pos[o + 2]; pos[o] += (x - prev[o]) * 0.985 + wind.x * h * h; pos[o + 1] += (y - prev[o + 1]) * 0.985 - g2; pos[o + 2] += (z - prev[o + 2]) * 0.985 + wind.z * h * h; prev[o] = x; prev[o + 1] = y; prev[o + 2] = z; }
    for (let it = 0; it < 5; it++) {
      for (let c = 0; c < CL.length; c += 3) { const a = CL[c] * 3, b = CL[c + 1] * 3, L = CL[c + 2], dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const f = (d - L) / d, pa = CL[c] < W ? 0 : CL[c + 1] < W ? 1 : 0.5, pb = CL[c + 1] < W ? 0 : CL[c] < W ? 1 : 0.5;
        pos[a] += dx * f * pa; pos[a + 1] += dy * f * pa; pos[a + 2] += dz * f * pa; pos[b] -= dx * f * pb; pos[b + 1] -= dy * f * pb; pos[b + 2] -= dz * f * pb; }
      for (const cw of capsW) { const ax = cw.A.x, ay = cw.A.y, az = cw.A.z, bx = cw.B.x - ax, by = cw.B.y - ay, bz = cw.B.z - az, l2 = bx * bx + by * by + bz * bz || 1e-6, r = cw.r;
        for (let k = W; k < N; k++) { const o = k * 3, px = pos[o] - ax, py = pos[o + 1] - ay, pz = pos[o + 2] - az, t = clamp((px * bx + py * by + pz * bz) / l2, 0, 1), qx = px - bx * t, qy = py - by * t, qz = pz - bz * t, d2 = qx * qx + qy * qy + qz * qz;
          if (d2 < r * r) { const d = Math.sqrt(d2) || 1e-6, f = (r - d) / d; pos[o] += qx * f; pos[o + 1] += qy * f; pos[o + 2] += qz * f; } } }
    }
    if (sim.ground) for (let k = W; k < N; k++) { const o = k * 3, gy = sim.ground(pos[o], pos[o + 2]) + 0.01; if (pos[o + 1] < gy) { pos[o + 1] = gy; prev[o] = lerp(prev[o], pos[o], 0.5); prev[o + 2] = lerp(prev[o + 2], pos[o + 2], 0.5); } }
  }
  return {
    mesh, type,
    update(dt, t) {
      A.updateMatrixWorld(true);
      if (!init || (place(0, _cw), _cw.distanceToSquared(_cv.set(pos[0], pos[1], pos[2])) > 4)) { for (let k = 0; k < N; k++) { place(k, _cv); pos.set([_cv.x, _cv.y, _cv.z], k * 3); prev.set([_cv.x, _cv.y, _cv.z], k * 3); } init = true; for (let i = 0; i < 40; i++) { for (const cw of capsW) { cw.a.getWorldPosition(cw.A); cw.b.getWorldPosition(cw.B); } step(1 / 60); } }
      for (const cw of capsW) { cw.a.getWorldPosition(cw.A); cw.b.getWorldPosition(cw.B); }
      wind.set(Math.sin(t * 0.7) * 0.6 + Math.sin(t * 2.3) * 0.3, 0, Math.cos(t * 0.5) * 0.4).multiplyScalar(sim.wind ?? 1);
      acc += Math.min(dt, 0.05); let n = 0; while (acc >= 1 / 75 && n < 3) { step(1 / 75); acc -= 1 / 75; n++; }
      g.attributes.position.needsUpdate = true; g.computeVertexNormals();
    },
    dispose() { g.dispose(); mat.dispose(); mesh.removeFromParent(); },
  };
}

// ---- expressions and visemes: offsets of the face bones (reference metres, x for the left side; the right is mirrored), jaw opening and lid squint ---
export const EXPRESSIONS = {
  neutral: {}, smile: { mouth: [0.0035, 0.0045, -0.0025], cheek: [0.001, 0.003, 0.0015], browOut: [0, 0.0008, 0], squint: 0.12 },
  joy: { mouth: [0.0045, 0.0062, -0.003], cheek: [0.0015, 0.0048, 0.002], browIn: [0, 0.002, 0], browOut: [0, 0.0016, 0], lipU: [0, 0.0012, 0], jaw: 0.28, squint: 0.3 },
  frown: { mouth: [0.0005, -0.0042, -0.0005], browIn: [-0.0016, -0.0028, 0.001], lipL: [0, 0.0012, 0.001] },
  sad: { mouth: [0, -0.0038, -0.0005], browIn: [-0.0006, 0.0038, 0], browOut: [0, -0.0018, 0], lipL: [0, 0.001, 0.0006], squint: 0.15 },
  surprise: { browIn: [0, 0.0058, 0.001], browOut: [0, 0.0052, 0], mouth: [-0.0026, -0.0006, 0.001], lipU: [0, 0.0012, 0.0005], jaw: 0.5, squint: -0.3 },
  anger: { browIn: [-0.0022, -0.0048, 0.0016], browOut: [0, 0.0012, 0], mouth: [-0.001, -0.0026, 0], lipU: [0, 0.0016, 0.0006], cheek: [0, 0.0015, 0], squint: 0.32 },
  fear: { browIn: [-0.0012, 0.0048, 0], browOut: [0, 0.001, 0], mouth: [0.003, -0.0016, -0.002], jaw: 0.18, squint: -0.22 },
  disgust: { lipU: [0, 0.0026, 0.001], cheek: [0, 0.003, 0.001], browIn: [-0.001, -0.0022, 0.001], mouth: [0, -0.0016, 0], squint: 0.2 },
  smirk: { mouthL: [0.003, 0.0042, -0.002], cheekL: [0.001, 0.0028, 0.001], browOutR: [0, 0.0018, 0] },
  wink: { winkL: 1, mouthL: [0.0025, 0.0035, -0.002], cheekL: [0.001, 0.003, 0.001] },
};
export const VISEMES = {
  rest: {}, A: { jaw: 0.72, mouth: [-0.001, 0, 0] }, E: { jaw: 0.34, mouth: [0.003, 0.0005, -0.001] }, I: { jaw: 0.2, mouth: [0.004, 0.001, -0.0015], lipU: [0, 0.0008, 0] },
  O: { jaw: 0.52, mouth: [-0.0055, 0, 0.002], lipU: [0, 0.0005, 0.002], lipL: [0, -0.0005, 0.002] }, U: { jaw: 0.24, mouth: [-0.0066, 0, 0.0026], lipU: [0, 0, 0.0028], lipL: [0, 0, 0.0028] },
  M: { lipU: [0, -0.001, 0.0005], lipL: [0, 0.0013, 0.0005] }, F: { jaw: 0.12, lipL: [0, 0.0026, -0.002] }, L: { jaw: 0.4, mouth: [0.001, 0, 0] },
};

// ---- createFigure ---------------------------------------------------------------------------------------------------------------------------------
const CACHE = new Map();
function buildCached(S) {
  const key = JSON.stringify(S); let C = CACHE.get(key);
  if (!C) {
    const plan = build(S), geo = makeGeometry(plan, S);
    // scale to height (biped: crown; quadruped: shoulder)
    geo.computeBoundingBox(); const top = S.plan === 'quad' ? 0.62 + 0.18 : geo.boundingBox.max.y, sc = S.height / top;
    geo.scale(sc, sc, sc); geo.computeBoundingSphere();
    C = { key, plan, geo, sc, mat: figureMaterial({ sheen: S.plan === 'quad' ? 0.6 : 0.25 }), users: 0, hair: null };
    if (plan.J && S.plan === 'biped') { // strands, brows, lashes: one shared geometry, bone keys resolved per figure
      const hp = S.hairCards ? hairPlan(S, plan.J, S.detail) : { strands: [], chains: [], extra: [] }, fh = [];
      if (S.detail !== 'low') faceHairs(S, plan.J, plan.er, fh);
      const keys = ['head', 'lidL', 'lidR', 'browInL', 'browOutL', 'browInR', 'browOutR'].filter(k => plan.bi[k] !== undefined);
      hp.chains.forEach((c, ci) => { for (let k = 0; k < c.pts.length - 1; k++) keys.push('c' + ci + '_' + k); });
      const boneIx = {}; keys.forEach((k, n) => (boneIx[k] = n));
      const hg = hairGeometry(S, plan.J, hp, fh, boneIx, S.colors.hair);
      if (hg) { hg.scale(sc, sc, sc); hg.computeBoundingSphere(); C.hair = { geo: hg, keys, chains: hp.chains, mat: hairMaterial(S.colors.hair) }; }
    }
    CACHE.set(key, C);
  }
  C.users++; return C;
}
// ---- people: every adult human goes to people.js (owner 2026-12-08: "route all humans through people.js"; the sculpted humans read as mannequins) -------
// The procedural figure stays for what people.js cannot be yet: children (people are adults: a child would be a shrunk adult), creatures, undead,
// drowned, robots, clockwork, quadrupeds; and without a browser (Node checks), and when asked by name (engine: 'figure').
const PERSON_KINDS = { human: {}, heavy: { build: 1.12 }, thin: { build: 0.9 }, muscular: { build: 1.07 }, teen: { height: 1.62 }, elder: { hairColor: 'grey', gait: 'normal' } };
const RANGER = new Set(['adventurer', 'hero', 'armour', 'uniform', 'athletic', 'winter']);
const toneOf = (hex) => {   // a figure skin colour -> people's skin 0..1, matched by lightness
  const want = new THREE.Color(hex), L = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, l = L(want);
  let best = 0.5, d = Infinity; for (let t = 0; t <= 1.0001; t += 0.02) { const e = Math.abs(L(skinColor(t)) - l); if (e < d) { d = e; best = t; } } return best;
};
const PERSON_HAIR = { male: { buzz: 'buzzed', bald: 'none', mohawk: 'buzzed' }, female: { ponytail: 'buns', bun: 'buns', pixie: 'buzzedfemale', buzz: 'buzzedfemale', mohawk: 'buzzedfemale', bald: 'none' } };
function personSpec(opts) {
  const kind = opts.kind || 'human', K = PERSON_KINDS[kind];
  const name = typeof opts.outfit === 'string' ? opts.outfit : opts.outfit?.preset, P = name ? OUTFITS[name] || {} : {};
  const of = { ...P, ...(typeof opts.outfit === 'object' ? opts.outfit : {}) }, col = { ...(P.colors || {}), ...(opts.colors || {}) };
  const sex = typeof opts.build === 'number' ? (opts.build >= 0.5 ? 'female' : 'male') : opts.build === 'female' || opts.build === 'male' ? opts.build : undefined;
  const ranger = RANGER.has(name) || !!(of.hood || of.armour || of.jacket || of.coat);
  const spec = {
    scene: opts.scene, position: opts.position, heading: opts.heading, heightAt: opts.heightAt, snap: opts.snap, shadows: opts.shadows, world: opts.world,
    seed: opts.seed ?? 1, sex, height: opts.height ?? K.height, build: opts.belly > 0.5 ? 1.1 : K.build, gait: opts.gait || K.gait,
    outfit: ranger ? 'ranger' : 'peasant', hood: ranger && !!of.hood, pauldron: ranger ? of.armour === 'shoulders' || of.armour === 'full' : undefined,
    beard: opts.beard, hairColor: col.hair || K.hairColor, skin: col.skin ? toneOf(col.skin) : undefined,
    colors: { top: col.shirt || col.jacket || col.coat, bottom: col.trousers || col.skirt, feet: col.boots, hood: col.hat || col.coat },
  };
  if (opts.hair) { const s = spec.sex || 'male'; spec.hair = PERSON_HAIR[s]?.[opts.hair] ?? (s === 'female' ? 'long' : 'simpleparted'); if (!spec.sex) delete spec.hair; }
  if (of.held) { const S = resolve(opts); spec.holding = heldMesh(of.held, S, !!opts.light); }
  spec.fallback = () => buildFigure({ ...opts, scene: null, position: undefined });
  return spec;
}

export function createFigure(opts = {}) {
  if (opts.style === 'chibi' || opts.style === 'stylised' || opts.style === 'toon' || opts.kind === 'chibi') return createChibi(opts);
  if (toPeople(opts, typeof document !== 'undefined')) return createPerson(personSpec(opts));
  return buildFigure(opts);
}
const toPeople = (opts, browser) => browser && opts.engine !== 'figure' && !!PERSON_KINDS[opts.kind || 'human'] && (!opts.style || opts.style === 'realistic');
export const __people = { toPeople, personSpec, PERSON_KINDS };   // for tools/check-people.mjs

function buildFigure(opts = {}) {
  if (opts.style && opts.style !== 'realistic') console.warn(`createFigure: unknown style '${opts.style}': use 'realistic' (default) or 'chibi'`);
  const S = resolve(opts), C = buildCached(S), key = C.key;
  const { plan, geo, sc } = C;
  const object = new THREE.Group(); object.name = 'figure';
  const bones = plan.bones.map(b => { const B = new THREE.Bone(); B.name = b.name; return B; });
  plan.bones.forEach((b, i) => { const B = bones[i]; if (b.parent) { const pi = plan.bi[b.parent]; bones[pi].add(B); B.position.copy(b.p).sub(plan.bones[pi].p).multiplyScalar(sc); } else B.position.copy(b.p).multiplyScalar(sc); });
  const mesh = new THREE.SkinnedMesh(geo, C.mat); mesh.add(bones[0]); mesh.castShadow = opts.shadows !== false; mesh.receiveShadow = opts.shadows !== false;
  object.add(mesh); mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones); mesh.bind(skeleton);
  mesh.boundingSphere = new THREE.Sphere(V(0, S.height * 0.45, 0), S.height * 1.25);
  const named = {}; bones.forEach(b => (named[b.name] = b));
  // hair: a second skinned mesh on the head / lid / brow bones plus spring-bone chains that swing
  let hair = null, springs = null; const chainList = [];
  if (C.hair) {
    const H = C.hair, hb = [], J = plan.J, headP = plan.bones[plan.bi.head].p;
    for (const k of H.keys) if (!k.startsWith('c')) hb.push(named[k]);
    H.chains.forEach((c, ci) => { const w = c.pts.map(p => J.H(p.x, p.y, p.z)), list = []; let par = named.head, pp = headP;
      for (let k = 0; k < w.length - 1; k++) { const B = new THREE.Bone(); B.name = 'hair' + ci + '_' + k; B.position.copy(w[k]).sub(pp).multiplyScalar(sc); par.add(B); list.push(B); hb.push(B); par = B; pp = w[k]; }
      chainList.push({ bones: list, tip: w[w.length - 1].clone().sub(w[w.length - 2]).multiplyScalar(sc), stiff: c.stiff, damp: 0.9 }); });
    mesh.updateMatrixWorld(true);
    hair = new THREE.SkinnedMesh(H.geo, H.mat); hair.name = 'figure-hair'; hair.castShadow = opts.shadows !== false; hair.receiveShadow = opts.shadows !== false; hair.frustumCulled = false;
    object.add(hair); hair.updateMatrixWorld(true); hair.bind(new THREE.Skeleton(hb), mesh.bindMatrix);
    if (chainList.length) springs = springChains(chainList);
  }
  // cloth
  const cloths = [];
  if (S.plan === 'biped' && plan.J && S.cloth !== false) {
    const sim = { ground: opts.heightAt || null, wind: opts.wind ?? 1 };
    if (S.outfit.cape) cloths.push(createCloth('cape', S, plan, sc, named, typeof S.outfit.cape === 'string' ? S.outfit.cape : S.colors.cape, sim));
    if (S.outfit.skirt) cloths.push(createCloth('skirt', S, plan, sc, named, S.colors.skirt, sim));
    for (const c of cloths) object.add(c.mesh);
  }
  // LOD: a 'low' build of the same skeleton swapped in beyond lod.far metres from the camera passed to update
  let lodC = null; const lodFar = opts.lod ? (opts.lod.far ?? 16) : 0; let farDt = 0, farN = 0;
  if (opts.lod && S.detail !== 'low') lodC = buildCached({ ...S, detail: 'low' });
  // hand anchors
  const anchors = {};
  for (const side of ['left', 'right']) {
    const a = plan.anchors[side]; if (!a) continue; const B = named[a.bone], o = new THREE.Object3D(); o.name = 'hand-' + side;
    const bp = plan.bones[plan.bi[a.bone]].p; o.position.copy(a.p).sub(bp).multiplyScalar(sc); o.quaternion.copy(a.q); B.add(o); anchors[side] = o;
  }
  let held = null;
  if (plan.held !== undefined || S.outfit.held) { held = heldMesh(S.outfit.held, S, !!opts.light); held.scale.setScalar(sc * 1.0); anchors.right?.add(held); }
  if (opts.position) object.position.fromArray(Array.isArray(opts.position) ? (opts.position.length === 2 ? [opts.position[0], 0, opts.position[1]] : opts.position) : [opts.position.x, opts.position.y, opts.position.z]); // [x, z]: on the ground there
  object.rotation.y = opts.heading || 0;
  const heightAt = opts.heightAt || null, snap = opts.snap !== false;
  // a figure carried by a parent (a rider's moving rig, alpine leg 7) is grounded and distance-tested by where it is in the world: its local x, z are 0 there, so it was planted at the ground of (0, 0)
  // (147 m above the rider) and read as far from the camera
  const _gw = new THREE.Vector3(), _gp = new THREE.Vector3(); const carried = () => object.parent && !object.parent.isScene;
  const worldPos = () => (carried() ? object.getWorldPosition(_gw) : object.position);
  const groundY = () => groundedY(object, heightAt);
  if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
  if (opts.scene) opts.scene.add(object);
  object.updateMatrixWorld(true);
  // ~250 surface samples for the dead body to rest on (skinned on the CPU only while settling)
  const sampleIx = []; { const n = geo.attributes.position.count, st = Math.max(1, Math.floor(n / 250)); for (let i = 0; i < n; i += st) sampleIx.push(i); }
  const _sv = V(), probe = visit => { for (const i of sampleIx) { mesh.getVertexPosition(i, _sv); visit(_sv.x, _sv.y, _sv.z); } };
  const animator = createAnimator({ root: object, bones: named, probe, plan: S.plan === 'quad' ? 'quadruped' : 'biped', heightAt, gait: opts.gait || (S.kind === 'undead' || S.kind === 'creature' || S.kind === 'drowned' ? 'shamble' : 'normal'), seed: S.seed + (opts.instance || Math.random() * 100) });
  // face rig state
  const face = plan.face ? { rest: {}, cur: {}, tgt: { neutral: 1 }, vis: {}, visT: 0, mouth: 0, jaw: 0, squint: 0, wink: { L: 0, R: 0 } } : null;
  if (face) for (const n of face.names = plan.face.names) if (named[n]) face.rest[n] = named[n].position.clone();
  const fsc = sc * (plan.J ? plan.J.hs : 1), _fo = V(), _fq = new THREE.Quaternion(), XA = V(1, 0, 0);
  function applyFace(dt, t) {
    const k = 1 - Math.exp(-12 * dt), w = {};
    face.visT -= dt; if (face.visT <= 0) for (const n in face.vis) face.vis[n] = 0;
    for (const n in EXPRESSIONS) { face.cur[n] = lerp(face.cur[n] || 0, face.tgt[n] || 0, k); if (face.cur[n] > 1e-3) w['e:' + n] = face.cur[n]; }
    let talk = face.mouth; // mouth() without visemes still shapes the lips: open, round and wide in turn
    const auto = face.visT <= 0 && talk > 0.05 ? { A: talk * (0.6 + 0.4 * Math.sin(t * 9.1)), O: talk * Math.max(0, Math.sin(t * 4.3 + 1)) * 0.6, E: talk * Math.max(0, Math.sin(t * 6.7 + 2)) * 0.5 } : null;
    for (const n in VISEMES) { const target = (face.vis[n] || 0) + (auto && auto[n] ? auto[n] : 0); face['v' + n] = lerp(face['v' + n] || 0, target, 1 - Math.exp(-22 * dt)); if (face['v' + n] > 1e-3) w['v:' + n] = face['v' + n]; }
    const off = {}; let jaw = 0, squint = 0, winkL = 0, winkR = 0;
    for (const id in w) { const D = id[0] === 'e' ? EXPRESSIONS[id.slice(2)] : VISEMES[id.slice(2)], a = w[id];
      for (const key in D) { const v = D[key];
        if (key === 'jaw') { jaw = Math.max(jaw, v * a); continue; } if (key === 'squint') { squint += v * a; continue; } if (key === 'winkL') { winkL += v * a; continue; } if (key === 'winkR') { winkR += v * a; continue; }
        const sided = /[LR]$/.test(key) && key !== 'lipL', names = sided ? [key] : ['lipU', 'lipL'].includes(key) ? [key] : [key + 'L', key + 'R'];
        for (const nm of names) { const m = nm.endsWith('R') && nm !== 'lipL' ? -1 : 1, o = off[nm] || (off[nm] = [0, 0, 0]); o[0] += v[0] * a * m; o[1] += v[1] * a; o[2] += v[2] * a; } } }
    for (const n of face.names) { const B = named[n]; if (!B || !face.rest[n]) continue; const o = off[n]; B.position.copy(face.rest[n]); if (o) B.position.add(_fo.set(o[0], o[1], o[2]).multiplyScalar(fsc)); }
    animator.mouth(Math.max(face.mouth, jaw));
    for (const [n, v] of [['lidL', squint * 0.4 + winkL], ['lidR', squint * 0.4 + winkR]]) if (named[n] && Math.abs(v) > 1e-3) named[n].quaternion.multiply(_fq.setFromAxisAngle(XA, clamp(v, -0.35, 1) * 0.85));
  }
  let lookTarget = null, time = 0; const colliders = [{ c: V(), r: 0 }, { c: V(), r: 0 }, { c: V(), r: 0 }], _w = V();
  const body = {
    object, mesh, hair, cloth: cloths.map(c => c.mesh), skeleton, bones: named, animator, kind: S.kind, style: 'realistic', height: S.height, spec: S, held,
    get gait() { return animator.gait; }, set gait(g) { animator.gait = g; },
    get state() { return animator.state; }, get dead() { return animator.dead; },
    update(dt, o = {}) {
      time += dt;
      if (heightAt && snap) object.position.y = groundY();
      if (o.lookAt === undefined && lookTarget) o = { ...o, lookAt: lookTarget };
      const far = lodFar > 0 && o.camera ? o.camera.position.distanceTo(worldPos()) > lodFar : false;
      if (lodC) mesh.geometry = far ? lodC.geo : geo;
      if (far) { farDt += dt; if (++farN % 2) return; dt = farDt; farDt = 0; } else farDt = farN = 0;   // far crowd: pose at half rate, no hair springs
      animator.update(dt, o);
      if (face && !far) applyFace(dt, time);
      if (cloths.length) object.updateMatrixWorld(true); else if (springs && !far) (named.neck || named.head).updateMatrixWorld(true);   // face rig + lids moved after the animator
      if (springs && !far) { const hb = named.head; hb.localToWorld(colliders[0].c.set(0, 0.06 * sc * plan.J.hs, -0.005 * sc)); colliders[0].r = 0.103 * sc * plan.J.hs;
        named.chest.localToWorld(colliders[1].c.set(0, 0.07 * sc, -0.03 * sc)); colliders[1].r = 0.15 * sc; named.neck.localToWorld(colliders[2].c.set(0, 0, 0)); colliders[2].r = 0.065 * sc;
        springs.update(dt, colliders, { wind: o.wind }); }
      for (const c of cloths) c.update(dt, time);
      if (held && held.userData.hang) { held.updateMatrixWorld(); held.getWorldQuaternion(_q0); held.quaternion.premultiply(_q0.invert()).normalize(); }   // the lantern hangs plumb
      if (held && held.userData.light) held.userData.light.intensity = 2.2 + 0.5 * Math.sin(performance.now() * 0.013) * Math.sin(performance.now() * 0.0071);
    },
    setState: (n, o) => animator.setState(n, o), mouth: v => { if (face) face.mouth = clamp(v, 0, 1); else animator.mouth(v); }, blink: () => animator.blink(), look: p => { lookTarget = p || null; },
    expression(name, weight = 1) { if (!face) return; const t = face.tgt; for (const k in t) t[k] = 0;
      if (typeof name === 'string') { if (!EXPRESSIONS[name]) { console.warn(`figure.expression('${name}'): unknown; use ${Object.keys(EXPRESSIONS).join(', ')}`); return; } t[name] = clamp(weight, 0, 1.5); }
      else if (name) for (const k in name) if (EXPRESSIONS[k]) t[k] = name[k]; },
    viseme(name, hold = 0.35) { if (!face) return; if (!VISEMES[name]) { console.warn(`figure.viseme('${name}'): unknown; use ${Object.keys(VISEMES).join(', ')}`); return; } for (const k in face.vis) face.vis[k] = 0; face.vis[name] = 1; face.visT = hold; },
    gesture: (name, o) => animator.gesture(name, o), play: (name, o) => animator.play(name, o),
    react: (k, d, s) => animator.react(k, d, s), die: d => animator.die(d), revive: () => animator.revive(),
    hand: (side = 'right') => anchors[side === 'left' || side === 'L' ? 'left' : 'right'] || named.head,
    head: () => named.head,
    dispose() { object.removeFromParent(); skeleton.dispose(); for (const c of cloths) c.dispose();
      const drop = X => { if (--X.users <= 0) { X.geo.dispose(); X.mat.dispose(); if (X.hair) { X.hair.geo.dispose(); X.hair.mat.dispose(); } CACHE.delete(X.key); } }; drop(C); if (lodC) drop(lodC); },
  };
  return body;
}
const _q0 = new THREE.Quaternion();
