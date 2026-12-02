/**
 * lens-graphics/figure.js: HD procedural characters as ONE smooth skinned body (people, heavies, children, elders, creatures, undead, drowned, robots, wolves), for three.js r160 and later.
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
 *   guard.update(dt, { lookAt: camera.position });            // speed comes from how object moved (or pass { speed, state, grounded, aim })
 *   guard.mouth(line.mouth());  ghoul.react('hit', bulletDir, 0.7);  ghoul.die(bulletDir);
 *
 * Options (all optional): scene (adds figure.object), position ([x, y, z]), heading (radians, 0 faces +Z), heightAt ((x, z) => ground y: feet plant on it and
 * object.y follows it unless snap is false), snap (true), kind ('human' | 'heavy' | 'thin' | 'child' | 'elder' | 'creature' | 'undead' | 'drowned' | 'robot' |
 * 'clockwork' | 'quadruped'), build ('male' | 'female' | 'neutral' | 0..1 femininity: default seeded), seed (1: face, proportions and colours vary with it),
 * height (m: kind default, e.g. human 1.78 / 1.66, child 1.2, quadruped 0.8 at the shoulder), shoulders, hips, head, limbs (thickness), arms, legs (length),
 * belly (0..1), muscle (0..1), hunch (0..1), bloat (0..1) (all multipliers default 1 except the 0..1 ones), hair ('short' | 'long' | 'bun' | 'ponytail' | 'bald'), beard (bool),
 * outfit ({ shirt: 'long' | 'short' | false, trousers: 'long' | 'shorts' | false, jacket: bool, coat: bool | 'long', robe: bool, belt: bool, boots: bool, backpack: bool, hood: bool,
 * hat: 'brim' | 'cap' | 'top' | 'helmet' | 'beanie' | 'skiHelmet' | false, goggles: bool, armour: 'chest' | 'shoulders' | 'full' | false, held: 'lantern' | 'torch' | 'sword' | 'staff' | false (right hand), ragged: 0..1 }:
 * unset parts follow the kind), colors ({ skin, hair, eyes, lips, shirt, jacket, coat, trousers, boots, hat, belt, metal, accent, fur, glow }), wet (0..1 sheen, drowned 0.8),
 * detail ('high' (~90-110k triangles: fine face, mouth and fingers; ~0.6 s to build) | 'medium' (~55-70k, ~0.3 s) | 'low' (~15-20k, mitten hands, ~0.1 s: crowds)), gait ('normal' | 'shamble' | 'sneak' | 'march' | 'limp' |
 * 'crawl'), shadows (true), light (false: the held lantern/torch casts a point light).
 * Returned (the body interface character.js and model.js share): { object (move this), mesh (SkinnedMesh), skeleton, bones ({ standardName: Bone }), animator,
 *   kind, height, gait (get/set), state, update(dt, { speed, direction, state, grounded, vy, lookAt, aim }), setState(name, { fade }), mouth(0..1), blink(),
 *   look(point | null) (kept until changed), react('hit' | 'stagger' | 'flinch', dir, strength), die(dir), revive(), hand('left' | 'right') -> Object3D,
 *   head() -> head Bone (for portraits), dispose() }.
 * Crowds: figures with equal options share geometry and material (built once); 20 'high' figures render in ~8 ms a frame with shadows on an M4 Pro; use 'medium' for
 * groups, 'low' beyond ~15 m and for more than ~30 on
 * screen; for hundreds, bake with rig.js createRigCrowd (vertex-animation instancing). FIGURE_KINDS lists the kinds.
 */
import * as THREE from 'three';
import { createAnimator } from './animator.js';

export const FIGURE_KINDS = ['human', 'heavy', 'thin', 'child', 'elder', 'creature', 'undead', 'drowned', 'robot', 'clockwork', 'quadruped'];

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
const SKINS = ['#f1c7a6', '#e0ac87', '#c68863', '#a76c47', '#7f4d2f', '#5c3720'];
const HAIRS = ['#1d1510', '#3b2716', '#5e3d22', '#8a6136', '#b98d55', '#2a2a2a', '#6b2f1a'];
const CLOTH = ['#3d4a5c', '#5a4632', '#6b2e2e', '#2f4a3a', '#4b4b52', '#7a6a4f', '#283040', '#5c5045'];
const EYES = ['#4a3220', '#2f5d7a', '#3f6b3a', '#6b5a2a', '#2a2a2a', '#5d7d8c'];

function resolve(o) {
  const kind = FIGURE_KINDS.includes(o.kind) ? o.kind : (o.kind === 'zombie' ? 'undead' : o.kind === 'dog' || o.kind === 'wolf' ? 'quadruped' : 'human');
  const seed = o.seed ?? 1, R = rng(seed * 7.13 + kind.length * 31), pick = a => a[Math.floor(R() * a.length) % a.length];
  let fem = typeof o.build === 'number' ? o.build : o.build === 'female' ? 1 : o.build === 'male' ? 0 : o.build === 'neutral' ? 0.5 : (R() < 0.5 ? 1 : 0);
  const K = {
    human: {}, heavy: { belly: 1, limbs: 1.12, shoulders: 1.06, hips: 1.14, fat: 1 }, thin: { limbs: 0.74, shoulders: 0.92, hips: 0.92, gaunt: 0.4 },
    child: { height: 1.22, head: 1.3, limbs: 0.86, shoulders: 0.84, hips: 0.86, legs: 0.9, youth: 1 },
    elder: { hunch: 0.42, limbs: 0.86, age: 1, belly: 0.25, gaunt: 0.3 },
    creature: { hunch: 0.85, arms: 1.32, limbs: 0.8, gaunt: 0.9, claws: 1, monster: 1, height: 1.9 },
    undead: { hunch: 0.35, arms: 1.06, limbs: 0.82, gaunt: 1, rot: 1 }, drowned: { bloat: 1, wet: 0.85, barnacles: 1, seaweed: 1, rot: 0.4 },
    robot: { plan: 'robot' }, clockwork: { plan: 'robot', brass: 1 }, quadruped: { plan: 'quad', height: 0.8 },
  }[kind];
  if (kind === 'creature' || kind === 'robot' || kind === 'clockwork') fem = Math.min(fem, 0.3);
  const g = (n, d) => o[n] ?? K[n] ?? d;
  const S = {
    kind, seed, plan: K.plan || 'biped', fem, detail: o.detail || 'high',
    height: o.height ?? K.height ?? (K.plan === 'quad' ? 0.8 : lerp(1.79, 1.66, fem) * (0.96 + 0.08 * R())),
    shoulders: g('shoulders', 1) * (0.96 + 0.08 * R()), hips: g('hips', 1) * (0.96 + 0.08 * R()), head: g('head', 1), limbs: g('limbs', 1) * (0.95 + 0.1 * R()),
    arms: g('arms', 1), legs: g('legs', 1), belly: g('belly', R() < 0.25 ? 0.3 * R() : 0), muscle: g('muscle', 0.3 + 0.4 * R()), hunch: g('hunch', 0), bloat: g('bloat', 0),
    fat: K.fat || 0, gaunt: K.gaunt || 0, youth: K.youth || 0, age: K.age || 0, claws: K.claws || 0, monster: K.monster || 0, rot: K.rot || 0, brass: K.brass || 0,
    barnacles: K.barnacles || 0, seaweed: K.seaweed || 0, wet: o.wet ?? K.wet ?? 0,
    face: { nose: 0.85 + 0.3 * R(), noseW: 0.85 + 0.3 * R(), jaw: 0.9 + 0.2 * R(), cheek: 0.85 + 0.3 * R(), brow: 0.8 + 0.4 * R(), lips: 0.85 + 0.3 * R(), eyes: 0.95 + 0.1 * R(), chin: 0.8 + 0.4 * R() },
    hair: o.hair ?? (kind === 'robot' || kind === 'clockwork' || kind === 'quadruped' ? 'bald' : kind === 'undead' || kind === 'creature' ? (R() < 0.5 ? 'bald' : 'short') : fem > 0.5 ? pick(['long', 'long', 'bun']) : kind === 'child' ? 'short' : pick(['short', 'short', 'bald'])),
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
  } : { held: of.held ?? false, ragged: 0, hat: kind !== 'quadruped' ? of.hat ?? false : false, armour: of.armour ?? false };
  const c = o.colors || {}, skin0 = kind === 'undead' ? pick(['#9aa38a', '#8e9a8a', '#a7a08a']) : kind === 'drowned' ? '#a9b8bb' : kind === 'creature' ? pick(['#6f7a5c', '#5d6b6e', '#7a6458']) : pick(SKINS);
  S.colors = {
    skin: c.skin || skin0, hair: c.hair || (S.age ? pick(['#bdb8b0', '#d6d2cb', '#8d8a85']) : pick(HAIRS)), eyes: c.eyes || (kind === 'creature' ? '#e8c020' : kind === 'drowned' ? '#c9d4d0' : pick(EYES)),
    lips: c.lips || null, shirt: c.shirt || pick(['#d9d2c3', '#8a9bb0', '#a33c32', '#e3e0d5', '#5a6b4e', '#c4a46a']), coat: c.coat || pick(CLOTH), trousers: c.trousers || pick(['#2e3440', '#4a3d2f', '#3b4a3a', '#55504a', '#22262e']),
    boots: c.boots || pick(['#2b1f17', '#3d2b1d', '#1e1e1e']), hat: c.hat || pick(['#2a241e', '#3b3026', '#5a4a35']), metal: c.metal || (S.brass ? '#b5893f' : '#9ba2a8'),
    accent: c.accent || '#a8802e', fur: c.fur || pick(['#6d655c', '#4a4038', '#8a7a66', '#2f2b28']), glow: c.glow || (kind === 'robot' ? '#4fd8ff' : '#ffb347'),
    jacket: c.jacket || c.coat || pick(['#27496d', '#9e2a2b', '#2d4739', '#b86b28', '#343a40', '#4a3b2c']), belt: c.belt || '#382518',
  };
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
    claw: layer('#2a2420', 0.35, { det: [0, 0, 1, 0] }), hair: layer(S.colors.hair, 0.54, { det: [0, 0, 0, 1], cn: 0.12, cf: 42 }),
    shirt: layer(S.colors.shirt, 0.88, { det: [0, 1, 0, 0], cn: 0.04 }), trousers: layer(S.colors.trousers, 0.86, { det: [0, 1, 0, 0], cn: 0.045 }),
    jacket: layer(S.colors.jacket, 0.64, { det: [0, 0.75, 0.25, 0], cn: 0.035, wet: 0.08 }),
    coat: layer(S.colors.coat, 0.82, { det: [0, 0.7, 0.3, 0], cn: 0.04 }),
    boots: layer(S.colors.boots, 0.44, { det: [0, 0, 1, 0], cn: 0.07 }), sole: layer('#151210', 0.82, { det: [0, 0, 1, 0] }),
    hat: layer(S.colors.hat, 0.8, { det: [0, 0.45, 0.35, 0] }), helmet: layer(S.colors.hat, 0.26, { det: [0, 0, 0.15, 0], wet: 0.55 }),
    lens: layer('#1b2e44', 0.06, { metal: 0.35, det: [0, 0, 0, 0], wet: 0.95, cn: 0 }),
    metal: layer(S.colors.metal, 0.3, { metal: 1, det: [0, 0, 0.25, 0], cn: 0.08, cf: 9 }), dark: layer('#2a2c30', 0.48, { metal: 0.65, det: [0, 0, 0.4, 0] }),
    glow: layer(S.colors.glow, 0.3, { emis: 3, det: [0, 0, 0, 0], cn: 0 }), leather: layer(S.colors.belt, 0.5, { det: [0, 0, 1, 0], cn: 0.06 }),
    barnacle: layer('#cfc8b8', 0.9, { det: [1, 0, 1, 0], cn: 0.25, cf: 60 }), fur: layer(S.colors.fur, 0.72, { det: [0, 0, 0, 1], cn: 0.12, cf: 12 }),
    nose: layer('#1d1a19', 0.3, { det: [1, 0, 0, 0], wet: 0.6 }),
  };
  if (S.plan === 'quad') quadruped(S, { bone, bi, L, paints, props, anchors, regions, marks });
  else biped(S, { bone, bi, L, paints, props, anchors, regions, marks });
  return { bones, bi, prims: PR, layers: L, paints, props, anchors, regions, marks };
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
  if (!robot) ell(at(0.03, 0.022, 0.006), V(0.016 * hz, 0.026 * hz, 0.013 * hz), basis.clone().multiply(qE(0, 0, 0.4)), { w: handW, k: 0.008, zone: 'hand', side: s }); // thumb pad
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
  mk('thumb', at(0.022, 0.022, 0.008), d.clone().multiplyScalar(0.85).addScaledVector(wv, 0.42).addScaledVector(n, 0.32), [0.03, 0.027, 0.022], 0.0105, 0.12);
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
  const headW = (x, y, z, add) => { // jaw takes the face below the mouth line: a sharp split between the lips, a soft one across the cheeks (they stretch, not tear); the neck takes the throat
    const p = local(x, y, z), side = sstep(mw0 * 0.95, mw0 * 1.8, Math.abs(p.x));
    const jw = sstep(my + 0.0006 + 0.006 * side, my - 0.0018 - 0.026 * side, p.y) * sstep(-0.045, -0.005, p.z) * (1 - sstep(-0.095, -0.13, p.y) * (1 - sstep(0.0, 0.06, p.z)));
    const nk = sstep(-0.07, -0.14, p.y) * (1 - sstep(0.02, 0.07, p.z)) * 0.9;
    add(bi.head, (1 - jw) * (1 - nk)); if (jw > 0) add(bi.jaw, jw * (1 - nk)); if (nk > 0) add(bi.neck, nk);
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
    eyeProps(props, ec, er, eid, lid, bi.head, S, qh);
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
  const cr = S.youth ? 1.06 : 1, hp = { g: 1, l: 'hair', k: 0.008, noise: [0.0014, 95], w: headBone };
  const n = V(0, -1, 0.44).normalize().applyQuaternion(qh);   // hairline: forehead high, nape low
  ell(H(0, 0.032, -0.014), Rr(0.078 * cr, 0.094 * cr, 0.102 * cr), qh, o({ ...hp, clips: [plane(n, H(0, 0.032, 0.058))] }));
  // subtle natural front crown volume (hugs the skull cleanly without protruding past the forehead)
  ell(H(0.006, 0.052, 0.002), Rr(0.066 * cr, 0.028 * cr, 0.054 * cr), qW(-0.08, 0.06, -0.04), o({ ...hp, k: 0.016, clips: [plane(V(0, -1, 0.42).normalize().applyQuaternion(qh), H(0, 0.036, 0.058))] }));
  for (const s of [1, -1]) ell(H(0.064 * s, 0.012, -0.014), Rr(0.015, 0.038, 0.046), qh, o({ ...hp, clips: [plane(V(0, -1, 0).applyQuaternion(qh), H(0, -0.014, 0))] }));
  if (S.hair === 'long') {
    ell(H(0, -0.048, -0.064), Rr(0.078, 0.135, 0.048), qW(-0.12, 0, 0), o({ ...hp, k: 0.018 }));
    for (const s of [1, -1]) {
      ell(H(0.062 * s, -0.028, -0.032), Rr(0.017, 0.088, 0.038), qW(0.05, 0, 0.06 * s), o({ ...hp, k: 0.016 }));
      cone(H(0.058 * s, 0.005, -0.024), H(0.052 * s, -0.115, -0.03), 0.015 * J.hs, 0.009 * J.hs, o({ ...hp, k: 0.012 }));
    }
  }
  if (S.hair === 'bun') ell(H(0, 0.068, -0.092), Rr(0.032, 0.03, 0.032), qh, o({ ...hp, k: 0.01 }));
  if (S.hair === 'ponytail') cone(H(0, 0.042, -0.094), H(0, -0.11, -0.128), 0.02 * J.hs, 0.011 * J.hs, o({ ...hp, k: 0.012 }));
}

// eyes (iris, pupil, sclera), lids that close over them; skinned to eye / lid / head bones
function eyeProps(props, c, r, eye, lid, head, S, qh) {
  const g = new THREE.SphereGeometry(r, 40, 28); g.rotateX(Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), iris = new THREE.Color(S.colors.eyes), cc = new THREE.Color();
  const pup = S.kind === 'drowned' ? 0.12 : S.kind === 'creature' ? 0.1 : S.kind === 'quadruped' ? 0.32 : 0.19, irr = S.kind === 'quadruped' ? 1.02 : 0.46;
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
  const legEnd = (len) => len === 'shorts' ? J.kneeY + 0.07 : J.ankY + 0.05;
  if (O.trousers) for (const P of zones(['pelvis', 'abdomen', 'thigh', 'shin'])) {
    if (O.trousers === 'shorts' && P.zone === 'shin') continue;
    over(P, { g: 2, l: 'trousers', grow: 0.0045, k: P.zone === 'pelvis' || P.zone === 'thigh' ? 0.05 : 0.02, noise: wr(), clips: [plane(up, V(0, J.legL + 0.13, 0)), plane(dn, V(0, legEnd(O.trousers), 0), rag * 0.04)] });
  }
  if (O.shirt) for (const P of zones(['pelvis', 'abdomen', 'chest', 'upperArm', 'foreArm'])) {
    if (P.zone === 'foreArm' && O.shirt !== 'long') continue;
    over(P, { g: 3, l: 'shirt', grow: 0.0075, k: 0.025, noise: wr(), clips: [plane(neckN, neckP.clone().addScaledVector(neckN, 0.04)), plane(dn, V(0, J.legL + (O.trousers ? 0.06 : -0.02), 0), rag * 0.05), ...sleeve(P, O.shirt)] });
  }
  if (O.shirt) {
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
    for (const P of zones(['shin', 'foot'])) over(P, { g: 2, l: 'boots', grow: P.zone === 'foot' ? 0.011 : 0.009, k: 0.02, noise: [0.0008, 30], clips: [plane(up, V(0, J.kneeY - 0.09, 0))] });
    for (const s of [1, -1]) { const sd = J.side[s]; rbox(V(sd.ank.x, 0.008, (sd.toe.z + sd.ank.z - 0.06) / 2), V(0.05, 0.009, (sd.toe.z - sd.ank.z + 0.08) / 2), qE(0, 0.06 * s, 0), 0.008, { g: 2, l: 'sole', w: (x, y, z, add) => add(bi['foot' + sd.X], 1), k: 0.01 }); }
  }
  const H = J.H, hs = J.hs, qh = J.qh, headO = { w: (x, y, z, add) => add(bi.head, 1), zone: 'hat' };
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
      let wj = 0; for (let k = 0; k < 4; k++) if (si[v * 4 + k] === jawI) wj += sw[v * 4 + k];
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

// ---- createFigure ---------------------------------------------------------------------------------------------------------------------------------
const CACHE = new Map();
export function createFigure(opts = {}) {
  const S = resolve(opts), key = JSON.stringify(S);
  let C = CACHE.get(key);
  if (!C) {
    const plan = build(S), geo = makeGeometry(plan, S);
    // scale to height (biped: crown; quadruped: shoulder)
    geo.computeBoundingBox(); const top = S.plan === 'quad' ? 0.62 + 0.18 : geo.boundingBox.max.y, sc = S.height / top;
    geo.scale(sc, sc, sc); geo.computeBoundingSphere();
    C = { plan, geo, sc, mat: figureMaterial({ sheen: S.plan === 'quad' ? 0.6 : 0.25 }), users: 0 };
    CACHE.set(key, C);
  }
  C.users++;
  const { plan, geo, sc } = C;
  const object = new THREE.Group(); object.name = 'figure';
  const bones = plan.bones.map(b => { const B = new THREE.Bone(); B.name = b.name; return B; });
  plan.bones.forEach((b, i) => { const B = bones[i]; if (b.parent) { const pi = plan.bi[b.parent]; bones[pi].add(B); B.position.copy(b.p).sub(plan.bones[pi].p).multiplyScalar(sc); } else B.position.copy(b.p).multiplyScalar(sc); });
  const mesh = new THREE.SkinnedMesh(geo, C.mat); mesh.add(bones[0]); mesh.castShadow = opts.shadows !== false; mesh.receiveShadow = opts.shadows !== false;
  object.add(mesh); mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones); mesh.bind(skeleton);
  mesh.boundingSphere = new THREE.Sphere(V(0, S.height * 0.45, 0), S.height * 1.25);
  const named = {}; bones.forEach(b => (named[b.name] = b));
  // hand anchors
  const anchors = {};
  for (const side of ['left', 'right']) {
    const a = plan.anchors[side]; if (!a) continue; const B = named[a.bone], o = new THREE.Object3D(); o.name = 'hand-' + side;
    const bp = plan.bones[plan.bi[a.bone]].p; o.position.copy(a.p).sub(bp).multiplyScalar(sc); o.quaternion.copy(a.q); B.add(o); anchors[side] = o;
  }
  let held = null;
  if (plan.held !== undefined || S.outfit.held) { held = heldMesh(S.outfit.held, S, !!opts.light); held.scale.setScalar(sc * 1.0); anchors.right?.add(held); }
  if (opts.position) object.position.fromArray(Array.isArray(opts.position) ? opts.position : [opts.position.x, opts.position.y, opts.position.z]);
  object.rotation.y = opts.heading || 0;
  const heightAt = opts.heightAt || null, snap = opts.snap !== false;
  if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
  if (opts.scene) opts.scene.add(object);
  object.updateMatrixWorld(true);
  // ~250 surface samples for the dead body to rest on (skinned on the CPU only while settling)
  const sampleIx = []; { const n = geo.attributes.position.count, st = Math.max(1, Math.floor(n / 250)); for (let i = 0; i < n; i += st) sampleIx.push(i); }
  const _sv = V(), probe = visit => { for (const i of sampleIx) { mesh.getVertexPosition(i, _sv); visit(_sv.x, _sv.y, _sv.z); } };
  const animator = createAnimator({ root: object, bones: named, probe, plan: S.plan === 'quad' ? 'quadruped' : 'biped', heightAt, gait: opts.gait || (S.kind === 'undead' || S.kind === 'creature' || S.kind === 'drowned' ? 'shamble' : 'normal'), seed: S.seed + (opts.instance || Math.random() * 100) });
  let lookTarget = null; const _w = V();
  const body = {
    object, mesh, skeleton, bones: named, animator, kind: S.kind, height: S.height, spec: S, held,
    get gait() { return animator.gait; }, set gait(g) { animator.gait = g; },
    get state() { return animator.state; }, get dead() { return animator.dead; },
    update(dt, o = {}) {
      if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
      if (o.lookAt === undefined && lookTarget) o = { ...o, lookAt: lookTarget };
      animator.update(dt, o);
      if (held && held.userData.hang) { held.updateMatrixWorld(); held.getWorldQuaternion(_q0); held.quaternion.premultiply(_q0.invert()).normalize(); }   // the lantern hangs plumb
      if (held && held.userData.light) held.userData.light.intensity = 2.2 + 0.5 * Math.sin(performance.now() * 0.013) * Math.sin(performance.now() * 0.0071);
    },
    setState: (n, o) => animator.setState(n, o), mouth: v => animator.mouth(v), blink: () => animator.blink(), look: p => { lookTarget = p || null; },
    react: (k, d, s) => animator.react(k, d, s), die: d => animator.die(d), revive: () => animator.revive(),
    hand: (side = 'right') => anchors[side === 'left' || side === 'L' ? 'left' : 'right'] || named.head,
    head: () => named.head,
    dispose() { object.removeFromParent(); skeleton.dispose(); if (--C.users <= 0) { geo.dispose(); C.mat.dispose(); CACHE.delete(key); } },
  };
  return body;
}
const _q0 = new THREE.Quaternion();
