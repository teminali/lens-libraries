/**
 * lens-graphics/animator.js: a procedural animation layer for ANY humanoid or four-legged skeleton (a lens-graphics figure, or a loaded glTF), for three.js r160 and later.
 *
 * Give it the skeleton's bones under standard names and it walks, runs, sneaks, shambles, marches, limps or crawls with feet planted on your ground (foot IK onto
 * heightAt, real foot locking: a stance foot stays put in the world, turning on the spot takes steps), breathes, blinks, looks at a point (neck, head, then eyes),
 * aims an arm, flinches from a blow, staggers, dies (buckles, topples away from the blow under gravity, bounces once and rests on the ground's slope), jumps,
 * falls, swims and sits. mouth(0..1) opens the jaw (feed it lens-voice's line.mouth()). It works for rest poses in A-pose or T-pose: the bind pose is measured and
 * every motion is written relative to it. You normally get one through createFigure() (figure.js) or loadModel() (model.js) as body.animator.
 *
 *   import { createAnimator } from 'lens-graphics/animator.js';
 *   const anim = createAnimator({ root: object, bones: { hips, spine, chest, neck, head, upperArmL, lowerArmL, handL, thighL, shinL, footL, ... }, heightAt });
 *   // every frame, after you moved `object` (position + rotation.y):
 *   anim.update(dt, { lookAt: camera.position });              // speed and direction come from how `object` moved (or pass { speed })
 *   anim.mouth(0.7); anim.react('hit', blowDirection, 0.6); anim.die(blowDirection); anim.gait = 'shamble';
 *   anim.gesture('wave');                                      // upper-body gesture over walking / idling; or anim.play('cheer') (gesture or state)
 *   anim.update(dt, { state: 'crouch' });                      // states: idle walk run sprint crouch land jump fall swim climb sit crawl
 *
 * Options: root (Object3D you move; required), bones ({ standardName: THREE.Bone }: required; STD_BONES lists the names, missing ones are skipped), plan
 * ('biped' | 'quadruped'), heightAt ((x, z) => world ground y; null = flat at root.position.y), gait ('normal'), canonical (false: true measures the arms against
 * a standard A-pose so T-pose rigs move the same; model.js sets it), seed (1), speeds ({ walk: 1.4, run: 4.2 } m/s at scale 1: where walk turns into run),
 * blink (true: idle blinks), breathe (true), onFace ((mouth 0..1, blink 0..1) => {}: drive morph targets), lidBones (true), probe ((visit) => calls
 * visit(x, y, z) for sample points of the posed surface in root space: a dead body rests on its real surface instead of joint spheres).
 * update(dt, opts): opts { speed (m/s: default measured from root motion), direction (Vector3 world or angle: default the motion's), state ('idle'|'walk'|'run'|
 *   'sprint'|'crouch'|'land'|'jump'|'fall'|'swim'|'climb'|'sit'|'crawl'|'glide' (skiing, snowboarding, sledding, skating: update(dt, { state: 'glide', glide: { lean: -1..1, crouch: 0..1, air: 0..1, kind: 'ski' } }), slide.js gives lean, crouch, airTime): default from speed, grounded and vertical speed; sprint leans and pumps
 *   harder, crouch lowers the hips (feet stay planted, knees bend), land is a knee dip (also automatic when grounded comes back after a fall), climb is a
 *   ladder / wall cycle paced by the vertical speed), grounded (true), vy (vertical m/s, default measured), lookAt (Vector3|
 *   null), aim (Vector3|null: right arm points there, chest turns), procedural (0..1: how much the procedural pose replaces the current bone pose; model.js lowers
 *   it while a clip plays), ik (1: foot IK weight), gait }.
 * Idle stands with a slow weight shift from foot to foot, breathing and glances. Gestures (bipeds; GESTURE_NAMES): wave cheer clap talk point shrug nod shake
 *   salute bow think victory: gesture(name, { duration, loop }) -> seconds (0 and a console.warn for an unknown name), gesture(null) ends it softly; arms are
 *   replaced, spine and head added on top, legs keep walking. play(name, opts): a gesture name plays the gesture, anything else is setState(name).
 * Returned: { bones, plan, gait, state (current state name), speed, dead, height (m), legLength, phase, gesturing (name | null), gesture(name, opts), play(name, opts),
 *   setState(name, { fade: 0.25 }), mouth(v), blink(),
 *   react(kind 'hit'|'stagger'|'flinch', dir (world Vector3 the blow travels), strength 0..1), die(dir), revive(), reset() (bones back to the bind pose),
 *   update(dt, opts), dispose() }.
 * Bone names (STD_BONES): hips spine chest neck head jaw eyeL eyeR lidL lidR shoulderL upperArmL lowerArmL handL thumb1L..3L index1L..3L middle1L..3L ring1L..3L
 *   pinky1L..3L thighL shinL footL toeL (R the same) tail1..tail4. Quadrupeds use upperArm/lowerArm/hand for the front legs and thigh/shin/foot/toe for the hind.
 */
import * as THREE from 'three';

const SIDES = ['L', 'R'], FING = ['thumb', 'index', 'middle', 'ring', 'pinky'];
export const GESTURE_NAMES = ['wave', 'cheer', 'clap', 'talk', 'point', 'shrug', 'nod', 'shake', 'salute', 'bow', 'think', 'victory'];
export const STD_BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'eyeL', 'eyeR', 'lidL', 'lidR',
  ...SIDES.flatMap(s => ['shoulder', 'upperArm', 'lowerArm', 'hand', ...FING.flatMap(f => [1, 2, 3].map(n => f + n)), 'thigh', 'shin', 'foot', 'toe'].map(b => b + s)),
  'tail1', 'tail2', 'tail3', 'tail4'];
// canonical directions (character space: +X left, +Y up, +Z forward) a standard A-pose has, used to measure T-pose rigs
const CANON = { spine: [0, 1, 0], chest: [0, 1, 0], neck: [0, 1, 0], head: [0, 1, 0], shoulder: [1, 0.08, 0], upperArm: [0.5, -0.866, 0], lowerArm: [0.5, -0.866, 0],
  hand: [0.5, -0.866, 0], thigh: [0, -1, 0], shin: [0, -1, 0] };
const CHILD = { spine: 'chest', chest: 'neck', neck: 'head', shoulder: 'upperArm', upperArm: 'lowerArm', lowerArm: 'hand', hand: 'middle1', thigh: 'shin', shin: 'foot', foot: 'toe' };

const GLIDE_SIDE = 1; // the sign that tips a pose toward the rider's right (checked by tools/check-animator.mjs)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const frac = x => x - Math.floor(x), TAU = Math.PI * 2;
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _qd = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YZX'), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function noise1(t, s) { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return lerp(hash(i + s * 17.3), hash(i + 1 + s * 17.3), u) * 2 - 1; }

// RULE (a body carried by a parent stands on the ground under where it is in the world; alpine leg 7, and 2026-12-10 the routing of every adult through people.js lost it):
// a body whose parent is not the scene (a rider's rig, a cart, a ship) has local x, z near 0, so heightAt(local x, z) is the ground of the world's (0, 0). Its local y is
// the ground under its world x, z less the parent's world y. Every body that grounds itself each frame (figure, model, people, chibi, animals) asks this.
const _gw = new THREE.Vector3(), _gp = new THREE.Vector3();
export function groundedY(object, heightAt) {
  if (!object.parent || object.parent.isScene) return heightAt(object.position.x, object.position.z);
  object.getWorldPosition(_gw); object.parent.getWorldPosition(_gp);
  return heightAt(_gw.x, _gw.z) - _gp.y;
}

export function createAnimator(opts = {}) {
  const { root, bones: given, heightAt = null, canonical = false, seed = 1, onFace = null } = opts;
  const speeds = { walk: 1.4, run: 4.2, ...(opts.speeds || {}) };
  const names = STD_BONES.filter(n => given[n] && given[n].isObject3D), nb = names.length, ix = {};
  names.forEach((n, i) => (ix[n] = i));
  const B = names.map(n => given[n]);
  const has = n => ix[n] !== undefined;
  // ---- measure the bind pose in root space ---------------------------------------------------------------------------------------------------------
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert(), rootInvQ = new THREE.Quaternion();
  const R = [], P = [], restL = B.map(b => b.quaternion.clone()), restPos = B.map(b => b.position.clone());
  for (const b of B) { _m.multiplyMatrices(rootInv, b.matrixWorld); const p = new THREE.Vector3(), q = new THREE.Quaternion(); _m.decompose(p, q, _v); R.push(q); P.push(p); }
  // order: parents before children; mapped parent and the static rotation of the unmapped bones in between
  const depth = b => { let d = 0; for (let o = b; o; o = o.parent) d++; return d; };
  const order = names.map((n, i) => i).sort((a, b) => depth(B[a]) - depth(B[b]));
  const mpar = new Int16Array(nb).fill(-1), inter = B.map(() => new THREE.Quaternion());
  for (let i = 0; i < nb; i++) {
    const chain = []; let o = B[i].parent;
    while (o && o !== root && B.indexOf(o) < 0) { chain.unshift(o); o = o.parent; }
    if (o && B.indexOf(o) >= 0) { mpar[i] = B.indexOf(o); for (const c of chain) inter[i].multiply(c.quaternion); }
    else { // top bone: root-space rotation of its parent, fixed
      if (B[i].parent && B[i].parent !== root) { _m.multiplyMatrices(rootInv, B[i].parent.matrixWorld); _m.decompose(_v, inter[i], _v2); }
    }
  }
  const hipsI = ix.hips ?? order[0];
  const hipsParentInv = new THREE.Matrix3();
  { const hp = B[hipsI].parent; if (hp && hp !== root) { _m.multiplyMatrices(rootInv, hp.matrixWorld).invert(); hipsParentInv.setFromMatrix4(_m); } }
  // the body plan, read from the bind pose as it is (front legs about as low as the hips and well ahead of the hind legs): before any correction, which
  // assumes a standing biped and would stand a horizontal spine upright (a four-legged glTF then walked like a person)
  const quad = (opts.plan || (has('thighL') && has('upperArmL') && P[ix.upperArmL].y < P[hipsI].y + 0.3 * Math.abs(P[hipsI].y) && Math.abs(P[ix.upperArmL].z - P[ix.thighL].z) > 0.25 * Math.abs(P[hipsI].y) ? 'quadruped' : 'biped')) === 'quadruped';
  // canonical corrections C (chained, absolute): rotate a T-pose arm into the standard A-pose (bipeds only)
  const C = B.map(() => new THREE.Quaternion());
  for (const i of order) {
    if (mpar[i] >= 0) C[i].copy(C[mpar[i]]);
    if (!canonical || quad) continue;
    const n = names[i], side = n.endsWith('L') ? 1 : n.endsWith('R') ? -1 : 0, base = side ? n.slice(0, -1) : n;
    const dir = CANON[base], ch = CHILD[base] && ix[CHILD[base] + (side ? n.slice(-1) : '')];
    if (!dir || ch === undefined) continue;
    _v.subVectors(P[ch], P[i]).normalize().applyQuaternion(C[i]);
    _v2.set(dir[0] * (side || 1), dir[1], dir[2]).normalize();
    C[i].premultiply(_q.setFromUnitVectors(_v, _v2));
  }
  // canonical bind positions (after C) for IK / planting
  const Pc = P.map(p => p.clone());
  for (const i of order) if (mpar[i] >= 0) { _v.subVectors(P[i], P[mpar[i]]).applyQuaternion(C[mpar[i]]); Pc[i].copy(Pc[mpar[i]]).add(_v); }
  let minY = Infinity; for (const p of Pc) minY = Math.min(minY, p.y);
  const g0 = Math.min(0, minY);
  const hipH = has('thighL') ? Pc[ix.thighL].y - g0 : 0.9, legLen = hipH, height = (has('head') ? Pc[ix.head].y - g0 : hipH * 1.9) * (quad ? 1 : 1.12);
  const scaleK = legLen / (quad ? 0.6 : 0.9);
  // limbs for planting: [upper, lower, end, pole(+Z knee forward / -Z elbow back), phase offset per gait]
  const limb = (u, l, e, pole) => has(u) && has(l) && has(e) ? { u: ix[u], l: ix[l], e: ix[e], pole, l1: Pc[ix[l]].distanceTo(Pc[ix[u]]), l2: Pc[ix[e]].distanceTo(Pc[ix[l]]),
    nom: new THREE.Vector3(Pc[ix[e]].x, 0, Pc[ix[e]].z), endH: Pc[ix[e]].y - g0, W: new THREE.Vector3(), stance: true, init: false, tgt: new THREE.Vector3(), pitch: 0, foot: ix[e] } : null;
  const legs = [limb('thighL', 'shinL', 'footL', 1), limb('thighR', 'shinR', 'footR', 1)];
  const arms = [limb('upperArmL', 'lowerArmL', 'handL', -1), limb('upperArmR', 'lowerArmR', 'handR', -1)];

  // ---- pose buffers -----------------------------------------------------------------------------------------------------------------------------------
  const mkPose = () => ({ q: Array.from({ length: nb }, () => new THREE.Quaternion()), hp: new THREE.Vector3() });
  const pose = mkPose(), tmp = mkPose();
  const clear = p => { for (const q of p.q) q.identity(); p.hp.set(0, 0, 0); };
  const rot = (p, n, x, y = 0, z = 0) => { const i = ix[n]; if (i !== undefined) p.q[i].premultiply(_q.setFromEuler(_e.set(x, y, z))); };
  const rotS = (p, n, s, x, y = 0, z = 0) => rot(p, n + (s > 0 ? 'L' : 'R'), x, y * s, z * s);   // mirrored for the right side
  const blendPose = (into, from, w) => { for (let i = 0; i < nb; i++) { const a = into.q[i], b = from.q[i]; if (a.dot(b) < 0) b.set(-b.x, -b.y, -b.z, -b.w); a.slerp(b, w); } into.hp.lerp(from.hp, w); };

  // ---- state ----------------------------------------------------------------------------------------------------------------------------------------
  const st = { idle: 1 }; let cur = 'idle', fade = 0.25;
  const self = { bones: given, plan: quad ? 'quadruped' : 'biped', gait: opts.gait || 'normal', state: 'idle', speed: 0, dead: false, height, legLength: legLen, phase: 0 };
  let time = hash(seed) * 10, Phi = hash(seed + 1), vS = 0, vy = 0, moveDir = new THREE.Vector3(0, 0, 1), first = true;
  const prevW = new THREE.Vector3(), rootQ = new THREE.Quaternion();
  let mouthT = 0, mouthV = 0, blinkT = 0, nextBlink = 1 + hash(seed + 2) * 3, lidV = 0;
  const look = { yaw: 0, pitch: 0, eyeY: 0, eyeP: 0, w: 0 }, aimW = { w: 0 };
  const hit = { x: 0, y: 0, vx: 0, vy: 0, dip: 0, vdip: 0, arms: 0, sx: 0, sz: 0 };
  const gest = { name: null, t: 0, dur: 0, w: 0, loop: false }, mods = { crouch: 0, sprint: 0, climb: 0, land: 0, vland: 0 };
  let wasGrounded = true, airVy = 0;
  const death = { t: 0, th: 0, w: 0, dv: 0, dir: new THREE.Vector3(0, 0, -1), axis: new THREE.Vector3(1, 0, 0), side: 1, landed: false, fit: 0, pitch: 0, roll: 0, hy: 0 };

  self.setState = (name, o = {}) => { cur = name; fade = o.fade ?? 0.25; if (!(name in st)) st[name] = 0; };
  self.mouth = v => { mouthT = clamp(v, 0, 1); };
  self.blink = () => { blinkT = 0.16; };
  self.react = (kind = 'hit', dir, strength = 0.6) => {
    if (self.dead) return;
    const d = toModelDir(dir || _v.set(0, 0, -1), _v4); const s = clamp(strength, 0, 1.5) * (kind === 'stagger' ? 1.6 : kind === 'flinch' ? 0.5 : 1);
    hit.vx += -d.x * 9 * s; hit.vy += d.z * 9 * s;  // roll from a side blow, pitch from a front/back blow (radians/s)
    hit.arms = Math.max(hit.arms, 0.7 * s); if (kind === 'stagger' || s > 0.9) { hit.vdip -= 2.2 * s; hit.sx += d.x * 0.12 * s; hit.sz += d.z * 0.12 * s; }
  };
  self.die = (dir) => {
    if (self.dead) return; self.dead = true; death.t = 0; death.th = 0; death.dv = 0; death.landed = false; death.fit = 0;
    const d = toModelDir(dir || _v.set(0, 0, -1), death.dir); d.y = 0; if (d.lengthSq() < 1e-4) d.set(0, 0, -1); d.normalize();
    if (quad) { death.side = d.x >= 0 ? 1 : -1; d.set(death.side, 0, 0); }
    death.axis.crossVectors(UP, d).normalize(); death.back = d.z < 0; blinkT = 0; mouthT = 0.25;
    self.setState('dead', { fade: 0.12 });
  };
  // gestures: an upper-body layer over whatever the legs do (walk, idle, crouch); returns the length in seconds (0 for an unknown name)
  self.gesture = (name, o = {}) => {
    if (!name || name === 'none' || name === 'stop') { gest.name && (gest.dur = Math.min(gest.dur, gest.t + 0.25)); gest.loop = false; return 0; }
    const d = GESTURES[name]; if (!d) { console.warn(`animator.gesture('${name}'): unknown gesture; use one of ${Object.keys(GESTURES).join(', ')}`); return 0; }
    if (quad) return 0;
    gest.name = name; gest.t = 0; gest.dur = o.duration ?? d.dur; gest.loop = !!o.loop; return gest.dur;
  };
  self.play = (name, o) => (GESTURES[name] ? self.gesture(name, o) : (self.setState(name, o), 0));
  Object.defineProperty(self, 'gesturing', { get: () => (gest.w > 0.01 ? gest.name : null) });
  self.revive = () => { self.dead = false; death.w = 0; st.dead = 0; self.setState('idle', { fade: 0.4 }); };
  self.reset = () => { for (let i = 0; i < nb; i++) { B[i].quaternion.copy(restL[i]); B[i].position.copy(restPos[i]); } };
  function toModelDir(w, out) {
    root.getWorldQuaternion(rootQ); return out.copy(w).applyQuaternion(_q3.copy(rootQ).invert()).normalize();
  }

  // ---- ground in root space ----------------------------------------------------------------------------------------------------------------------
  const rootS = new THREE.Vector3(1, 1, 1);
  function groundAt(mx, mz) { // root-space ground y under a root-space point
    if (!heightAt) return 0;
    _v3.set(mx, 0, mz).applyMatrix4(root.matrixWorld); const gy = heightAt(_v3.x, _v3.z);
    return (gy - root.matrixWorld.elements[13]) / rootS.y;
  }

  // ---- procedural poses -------------------------------------------------------------------------------------------------------------------------------
  function gaitMods(g) {
    return { normal: {}, march: { lift: 1.9, arm: 1.8, armStiff: 1, lean: -0.03, cad: 1.08 }, sneak: { crouch: 0.16, lift: 1.3, stride: 1.05, cad: 0.7, lean: 0.32, armUp: 1 },
      shamble: { crouch: 0.04, lift: 0.35, stride: 0.6, cad: 0.75, lean: 0.38, arm: 0.2, reach: 1, sway: 1, drag: 1 },
      limp: { limp: 1, stride: 0.75, cad: 0.85, lean: 0.08 }, crawl: { crawl: 1, stride: 0.55, cad: 1.0 } }[g] || {};
  }
  let gm = gaitMods(self.gait), gmName = self.gait;
  // locomotion parameters from speed (shared by FK and the planting step)
  const L = { S: 1, duty: 0.6, lift: 0.1, run: 0, w: 0 };
  function locoParams(v) {
    const vn = v / scaleK, run = quad ? sstep(1.6, 3.2, vn) : sstep(speeds.walk * 1.25, (speeds.walk + speeds.run) * 0.5, vn);
    L.run = run; L.w = sstep(0.03, 0.35, vn);
    L.S = legLen * (1.05 + 0.62 * Math.min(vn, 8)) * (gm.stride || 1) * (quad ? 1.15 : 1);
    L.duty = lerp(quad ? 0.7 : 0.62, quad ? 0.42 : 0.36, run);
    L.lift = legLen * lerp(0.11, 0.26, run) * (gm.lift ?? 1);
  }
  function locoPose(p, dt) {
    clear(p);
    const t = time, run = L.run, w = L.w, ph = Phi * TAU, cr = mods.crouch, spr = mods.sprint, lean = (gm.lean || 0) + (quad ? 0 : lerp(0.02, 0.2, run) * w + 0.14 * spr * w + 0.3 * cr + 0.5 * Math.max(0, -mods.land));
    const br = Math.sin(t * (1.3 + run)) * (opts.breathe === false ? 0 : 1), sway = gm.sway ? Math.sin(ph) : 0;
    if (quad) {
      p.hp.y = -legLen * (0.015 * w * (1 + Math.cos(2 * ph)) + (gm.crouch || 0) * 0.6);
      rot(p, 'spine', 0.04 * Math.sin(2 * ph) * w + br * 0.01, 0.05 * Math.sin(ph) * w);
      rot(p, 'chest', -0.03 * Math.sin(2 * ph + 1) * w * (1 + run), -0.05 * Math.sin(ph) * w);
      rot(p, 'neck', -0.08 * run - (gm.lean || 0) * 0.8 + 0.04 * Math.sin(2 * ph) * w + 0.05 * noise1(t * 0.3, seed));
      rot(p, 'head', 0.04 * Math.sin(2 * ph + 0.6) * w, 0.1 * noise1(t * 0.25, seed + 3));
      const wag = Math.sin(t * (2 + 6 * hash(seed + 5)) + 0.5) * (0.25 - 0.15 * run);
      for (let k = 1; k <= 4; k++) rot(p, 'tail' + k, -0.05 + 0.08 * run * k * 0.5 + (gm.crouch ? 0.25 : 0), wag * (0.6 + k * 0.25));
      return;
    }
    // hips: bob twice a cycle, crouch, side sway; spine counter-twist; lean into speed
    const bob = w * legLen * (lerp(0.018, 0.045, run) * Math.cos(2 * ph) - lerp(0.012, 0.06, run));
    const idle = 1 - w, shift = idle * (0.5 * noise1(t * 0.23, seed + 21) + 0.5 * Math.sin(t * 0.31 + seed));   // standing: the weight drifts from foot to foot
    p.hp.set(sway * 0.03 * legLen + shift * 0.022 * legLen, bob - legLen * ((gm.crouch || 0) + 0.27 * cr - mods.land * 0.3) + br * 0.002 - idle * Math.abs(shift) * 0.006 * legLen, 0);
    if (gm.limp) p.hp.y -= legLen * 0.05 * Math.max(0, Math.sin(ph + 0.8));
    const tw = 0.1 * Math.sin(ph) * w * (1 - 0.4 * run);
    rot(p, 'hips', lean * 0.35, tw + idle * 0.04 * shift, (gm.limp ? 0.06 * Math.sin(ph + 0.8) : 0.03 * Math.sin(ph) * w) + sway * 0.06 - shift * 0.05);
    rot(p, 'spine', lean * 0.4 + br * 0.012, -tw * 0.6, -sway * 0.05);
    rot(p, 'chest', lean * 0.35 + br * 0.018, -tw * 0.8 + (gm.reach ? 0.1 * Math.sin(ph) : 0));
    const hl = gm.reach ? 0.25 * noise1(t * 0.4, seed + 9) : 0;
    rot(p, 'neck', -lean * 0.45 + 0.02 * noise1(t * 0.2, seed), 0.04 * noise1(t * 0.13, seed + 2), hl);
    rot(p, 'head', -lean * 0.3 - 0.015 * Math.cos(2 * ph) * w, 0.08 * noise1(t * 0.17, seed + 4), hl * 0.6);
    // arms: hang (from the A-pose bind) and swing opposite the legs
    const amp = (gm.arm ?? 1) * lerp(0.22, 0.9, run) * w * (1 + 0.35 * spr) * (1 - 0.4 * cr), elbow = (lerp(0.18, 1.45, run) + 0.2 * spr + 0.5 * cr) * (gm.armStiff ? 0.2 : 1);
    for (const s of [1, -1]) {
      const swing = amp * Math.sin(ph + (s > 0 ? Math.PI : 0)), br2 = br * 0.02;
      if (gm.reach) { rotS(p, 'shoulder', s, 0, 0, 0.08); rotS(p, 'upperArm', s, -1.3 - lean * 1.1 + 0.12 * Math.sin(ph * 0.5 + s), -0.6 + 0.05 * Math.sin(ph + s), -0.25); rotS(p, 'lowerArm', s, -0.25); rotS(p, 'hand', s, -0.2); continue; }
      if (gm.armUp) { rotS(p, 'upperArm', s, -0.35 + swing * 0.4, 0, -0.35); rotS(p, 'lowerArm', s, -1.4); rotS(p, 'hand', s, 0.2); continue; }
      rotS(p, 'shoulder', s, 0, 0, -br2 + 0.03 * w * Math.sin(ph));
      rotS(p, 'upperArm', s, -swing - 0.05 * run - 0.35 * cr - 0.3 * Math.max(0, -mods.land), 0.12, -0.42 + 0.06 * run + br2 + 0.3 * Math.max(0, -mods.land) + idle * 0.03 * shift * s);
      rotS(p, 'lowerArm', s, -elbow - Math.max(0, -swing) * 0.6 * (gm.armStiff ? 0 : 1) - 0.12, 0.25);
      rotS(p, 'hand', s, 0.05, 0.25);
    }
    fingers(p, lerp(0.55, 0.95, run) + 0.25 * mods.crouch);
  }
  function fingers(p, curl) {
    for (const s of [1, -1]) for (const f of FING) for (let k = 1; k <= 3; k++) {
      const c = f === 'thumb' ? curl * 0.35 : curl * (0.45 + 0.1 * FING.indexOf(f)) * (k === 1 ? 0.8 : 1);
      rotS(p, f + k, s, 0, f === 'thumb' ? -c * 0.6 : 0, -c);
    }
  }
  function airPose(p, up) {
    clear(p); const k = up ? 1 : 0, fl = Math.sin(time * 9) * (1 - k);
    if (quad) { for (const s of [1, -1]) { rotS(p, 'upperArm', s, up ? -0.7 : -0.3); rotS(p, 'lowerArm', s, up ? 1.2 : 0.4); rotS(p, 'thigh', s, up ? 0.8 : 0.4); rotS(p, 'shin', s, up ? -1 : -0.3); } rot(p, 'spine', up ? -0.1 : 0.05); return; }
    rot(p, 'spine', up ? 0.15 : -0.08); rot(p, 'chest', up ? 0.05 : -0.05); rot(p, 'head', up ? -0.15 : 0.1);
    for (const s of [1, -1]) {
      rotS(p, 'upperArm', s, up ? -0.9 : -0.3 + 0.2 * fl * s, 0, up ? -0.1 : 0.55); rotS(p, 'lowerArm', s, up ? -0.7 : -0.3);
      rotS(p, 'thigh', s, up ? (s > 0 ? -0.9 : -0.3) : -0.25 + 0.15 * fl * s); rotS(p, 'shin', s, up ? (s > 0 ? 1.3 : 0.6) : 0.45);
    }
    fingers(p, 0.3);
  }
  function swimPose(p) {
    clear(p); const ph = time * 2.6;
    rot(p, 'hips', 1.25); p.hp.y = -legLen * 0.35; rot(p, 'neck', -0.6); rot(p, 'head', -0.35);
    for (const s of [1, -1]) {
      const a = ph + (s > 0 ? 0 : Math.PI);
      rotS(p, 'upperArm', s, -1.5 - 1.2 * Math.sin(a), 0, -0.2 + 0.5 * Math.cos(a)); rotS(p, 'lowerArm', s, -0.4 - 0.4 * Math.max(0, Math.cos(a)));
      rotS(p, 'thigh', s, 0.25 * Math.sin(ph * 2.2 + (s > 0 ? 0 : Math.PI))); rotS(p, 'shin', s, 0.3 + 0.2 * Math.sin(ph * 2.2 + 0.5 + (s > 0 ? 0 : Math.PI))); rotS(p, 'foot', s, 0.5);
    }
  }
  function sitPose(p) {
    clear(p); const br = Math.sin(time * 1.3);
    if (quad) { p.hp.y = -legLen * 0.32; rot(p, 'hips', -0.5); rot(p, 'spine', -0.25); for (const s of [1, -1]) { rotS(p, 'thigh', s, 1.4); rotS(p, 'shin', s, -2.2); rotS(p, 'foot', s, 1.2); rotS(p, 'upperArm', s, 0.55); rotS(p, 'lowerArm', s, -0.1); } rot(p, 'neck', -0.4); return; }
    p.hp.set(0, -legLen * 0.5, -legLen * 0.05); rot(p, 'spine', 0.05 + br * 0.01); rot(p, 'chest', 0.04 + br * 0.015); rot(p, 'head', 0.05);
    for (const s of [1, -1]) { rotS(p, 'thigh', s, -1.5, -0.08); rotS(p, 'shin', s, 1.5); rotS(p, 'upperArm', s, -0.35, 0.1, -0.35); rotS(p, 'lowerArm', s, -0.9); rotS(p, 'hand', s, 0.1); }
    fingers(p, 0.4);
  }
  // ladder / wall climb: hands reach up in turn, the opposite knee lifts; cycle from the vertical speed (or time)
  function climbPose(p) {
    clear(p); const ph = mods.cph * TAU;
    p.hp.set(0, -legLen * 0.06, -legLen * 0.06); rot(p, 'hips', 0.12); rot(p, 'spine', 0.05); rot(p, 'neck', -0.25); rot(p, 'head', -0.2);
    for (const s of [1, -1]) {
      const a = Math.sin(ph + (s > 0 ? 0 : Math.PI));
      rotS(p, 'upperArm', s, -2.5 - 0.35 * a, 0, 0.35); rotS(p, 'lowerArm', s, -0.5 - 0.5 * Math.max(0, -a)); rotS(p, 'hand', s, -0.2);
      rotS(p, 'thigh', s, -0.55 - 0.55 * Math.max(0, -a)); rotS(p, 'shin', s, 0.7 + 0.8 * Math.max(0, -a)); rotS(p, 'foot', s, -0.2);
    }
    fingers(p, 0.8);
  }
  // gestures: rotations for the upper body (u in 0..1 over the gesture, t seconds into it); bones not written keep the base pose
  const GESTURES = {
    wave: { dur: 2.4, bones: 'R', f(p, u, t) { const w = Math.sin(t * 11);
      rotS(p, 'shoulder', -1, 0, 0, 0.12); rotS(p, 'upperArm', -1, -0.35, 0.2, 2.35); rotS(p, 'lowerArm', -1, -1.25 + 0.05 * w, 0.0, 0); rotS(p, 'hand', -1, 0.15, 0, 0.35 * w); rot(p, 'chest', 0, 0.06, 0.04); rot(p, 'head', 0, -0.08, 0.06); fingersS(p, -1, 0.05); } },
    cheer: { dur: 2.6, bones: 'LR', hop: 1, f(p, u, t) { const pump = Math.sin(t * 8.5);
      rot(p, 'spine', -0.08); rot(p, 'chest', -0.1); rot(p, 'neck', -0.12); rot(p, 'head', -0.12);
      for (const s of [1, -1]) { rotS(p, 'shoulder', s, 0, 0, 0.18); rotS(p, 'upperArm', s, -0.25, 0.1, 2.55 + 0.18 * pump); rotS(p, 'lowerArm', s, -0.35 - 0.35 * Math.max(0, pump)); rotS(p, 'hand', s, 0.1); fingersS(p, s, 0.95); } } },
    clap: { dur: 2.2, bones: 'LR', f(p, u, t) { const c = 0.5 + 0.5 * Math.sin(t * 13);
      rot(p, 'chest', 0.05); for (const s of [1, -1]) { rotS(p, 'upperArm', s, -0.85, -0.2, 0.05 - 0.38 * c); rotS(p, 'lowerArm', s, -1.25, -0.5); rotS(p, 'hand', s, 0.1, 0, 0.3); fingersS(p, s, 0.1); } } },
    talk: { dur: 4, bones: 'LR', f(p, u, t) { const a = noise1(t * 1.6, 3), b = noise1(t * 1.3, 7), r = noise1(t * 2.1, 11);
      rot(p, 'chest', 0, 0.06 * a); rot(p, 'head', 0.05 * r, 0.08 * b, 0.04 * a);
      rotS(p, 'upperArm', 1, -0.35 - 0.2 * Math.max(0, a), 0.15, -0.3); rotS(p, 'lowerArm', 1, -1.1 - 0.35 * a, 0.6 + 0.3 * b); rotS(p, 'hand', 1, -0.1, 0.8, 0.2 * r);
      rotS(p, 'upperArm', -1, -0.3 - 0.25 * Math.max(0, b), 0.15, -0.32); rotS(p, 'lowerArm', -1, -1.0 - 0.4 * b, 0.6 + 0.3 * a); rotS(p, 'hand', -1, -0.1, 0.8, 0.2 * a);
      fingersS(p, 1, 0.25 + 0.2 * r); fingersS(p, -1, 0.3); } },
    point: { dur: 2.2, bones: 'R', f(p) {
      rot(p, 'chest', 0, -0.12); rot(p, 'head', 0, -0.1); rotS(p, 'shoulder', -1, 0, 0, 0.08); rotS(p, 'upperArm', -1, -1.45, 0.1, 0.25); rotS(p, 'lowerArm', -1, -0.12); rotS(p, 'hand', -1, 0, 0, 0.1);
      for (const f of FING) for (let k = 1; k <= 3; k++) rotS(p, f + k, -1, 0, f === 'thumb' ? -0.4 : 0, f === 'index' ? 0 : f === 'thumb' ? -0.35 : -1.3); } },
    shrug: { dur: 1.6, bones: 'LR', f(p, u) { const k = Math.sin(Math.PI * Math.min(1, u * 1.15));
      rot(p, 'neck', 0, 0, 0.12 * k); rot(p, 'head', -0.05 * k, 0, 0.15 * k);
      for (const s of [1, -1]) { rotS(p, 'shoulder', s, 0, 0, 0.35 * k); rotS(p, 'upperArm', s, -0.2, 0.1, -0.3); rotS(p, 'lowerArm', s, -1.35 * k - 0.15, 0.9 * k); rotS(p, 'hand', s, 0, 0.6 * k, -0.3 * k); fingersS(p, s, 0.15); } } },
    nod: { dur: 1.4, bones: '', f(p, u, t) { const k = Math.sin(Math.PI * u); rot(p, 'neck', 0.18 * Math.sin(t * 9) * k + 0.05 * k); rot(p, 'head', 0.15 * Math.sin(t * 9 + 0.4) * k); } },
    shake: { dur: 1.4, bones: '', f(p, u, t) { const k = Math.sin(Math.PI * u); rot(p, 'neck', 0, 0.22 * Math.sin(t * 10) * k); rot(p, 'head', 0, 0.2 * Math.sin(t * 10 + 0.4) * k); } },
    salute: { dur: 2, bones: 'R', f(p) { rotS(p, 'upperArm', -1, -0.6, -0.4, 1.35); rotS(p, 'lowerArm', -1, -2.25, 0.2); rotS(p, 'hand', -1, 0, 0.3, 0.1); fingersS(p, -1, 0); rot(p, 'chest', -0.04); } },
    bow: { dur: 2.2, bones: 'LR', f(p, u) { const k = Math.sin(Math.PI * Math.min(1, u * 1.1)); rot(p, 'spine', 0.35 * k); rot(p, 'chest', 0.35 * k); rot(p, 'neck', 0.2 * k);
      for (const s of [1, -1]) { rotS(p, 'upperArm', s, 0.1 * k, 0.1, -0.42); rotS(p, 'lowerArm', s, -0.2); } } },
    think: { dur: 3, bones: 'LR', f(p) { rot(p, 'head', 0.1, 0.1, 0.1); rotS(p, 'upperArm', -1, -0.55, 0.3, -0.45); rotS(p, 'lowerArm', -1, -2.35, 0.3); rotS(p, 'hand', -1, 0.3, 0, 0.2); fingersS(p, -1, 0.6);
      rotS(p, 'upperArm', 1, -0.15, 0.1, -0.55); rotS(p, 'lowerArm', 1, -1.6, 0.5); fingersS(p, 1, 0.5); } },
    victory: { dur: 2.6, bones: 'LR', hop: 0.6, f(p, u, t) { rot(p, 'chest', -0.08); rot(p, 'head', -0.1);
      rotS(p, 'upperArm', -1, -0.3, 0.1, 2.6 + 0.12 * Math.sin(t * 7)); rotS(p, 'lowerArm', -1, -0.25); fingersS(p, -1, 0.95);
      rotS(p, 'upperArm', 1, -0.3, 0.1, -0.3); rotS(p, 'lowerArm', 1, -1.4); fingersS(p, 1, 0.9); } },
  };
  function fingersS(p, s, curl) { for (const f of FING) for (let k = 1; k <= 3; k++) { const c = f === 'thumb' ? curl * 0.35 : curl * (0.45 + 0.1 * FING.indexOf(f)) * (k === 1 ? 0.8 : 1); rotS(p, f + k, s, 0, f === 'thumb' ? -c * 0.6 : 0, -c); } }
  const UPPER = { '': ['neck', 'head'] };
  UPPER.R = ['spine', 'chest', 'neck', 'head', 'shoulderR', 'upperArmR', 'lowerArmR', 'handR', ...FING.flatMap(f => [1, 2, 3].map(k => f + k + 'R'))];
  UPPER.LR = [...UPPER.R, 'shoulderL', 'upperArmL', 'lowerArmL', 'handL', ...FING.flatMap(f => [1, 2, 3].map(k => f + k + 'L'))];
  const gpose = mkPose(), gestSets = {};
  // death: knees buckle, then the body topples about the feet away from the blow, bounces once and rests; limbs flop late
  function deathPose(p, dt) {
    clear(p); const d = death; d.t += dt; const T = d.t;
    const buck = sstep(0, 0.35, T), Lc = Math.max(0.3, legLen * (quad ? 0.6 : 0.95));
    if (T > 0.18 && !d.landed) { d.dv += (9.8 / Lc) * Math.sin(d.th + 0.12) * dt * 1.15; d.th += d.dv * dt; }
    const thMax = quad ? 1.5 : 1.57;
    if (d.th >= thMax) { d.th = thMax; if (Math.abs(d.dv) > 0.6) d.dv = -d.dv * 0.22; else { d.dv = 0; d.landed = true; } }
    const th = d.th, land = sstep(thMax * 0.85, thMax, th), limp = sstep(0.2, 1.2, T);
    _q2.setFromAxisAngle(d.axis, th);
    // pivot: the feet (in front of / behind them by a foot length)
    const piv = _v2.copy(d.dir).multiplyScalar(legLen * 0.12); piv.y = 0;
    const hipsRest = Pc[hipsI], drop = legLen * (quad ? 0.25 : 0.3) * buck * (1 - land * 0.3);
    _v.set(hipsRest.x, hipsRest.y - drop, hipsRest.z).sub(piv).applyQuaternion(_q2).add(piv);
    p.hp.copy(_v).sub(hipsRest); p.hp.y -= d.hy;
    p.q[hipsI].copy(_q2);
    const curl = d.back ? -1 : 1, side = quad ? 0 : 1;
    if (quad) {
      for (const s of [1, -1]) { const l = s === d.side ? 1 : 0.6;
        rotS(p, 'upperArm', s, -0.3 * l - 0.2 * limp, 0, 0.1 * s * d.side); rotS(p, 'lowerArm', s, 0.5 * l); rotS(p, 'thigh', s, 0.4 * l + 0.2 * limp, 0, 0.1 * s * d.side); rotS(p, 'shin', s, -0.6 * l); }
      rot(p, 'neck', 0.3 * limp, 0, -0.3 * d.side * land); rot(p, 'head', 0.2, 0, -0.2 * d.side * land); for (let k = 1; k <= 4; k++) rot(p, 'tail' + k, 0.15, 0.1 * d.side);
      return;
    }
    rot(p, 'spine', curl * 0.15 * buck * (1 - land) * side + 0.1 * land); rot(p, 'chest', curl * 0.1 * buck * (1 - land) + 0.05 * land);
    rot(p, 'neck', curl * 0.35 * buck * (1 - land) - 0.15 * land, 0, 0.25 * land); rot(p, 'head', -0.1 * land, 0.35 * land, 0.1 * land);
    const fl = Math.min(1, Math.abs(d.dv) * 0.5) * (1 - land);
    for (const s of [1, -1]) {
      const a = s > 0 ? 1 : 0.7;
      rotS(p, 'thigh', s, -0.5 * buck * (1 - land * (d.back ? 0.95 : 0.3)) * a, 0.1, 0.06 + 0.1 * land);
      rotS(p, 'shin', s, (1.0 * buck * (1 - land * (d.back ? 0.97 : 0.2)) + (d.back ? (s > 0 ? 0.0 : 0.08) : (s > 0 ? 0.1 : 0.35)) * land) * a);
      rotS(p, 'foot', s, (d.back ? 0.6 : 0.4) * land);
      rotS(p, 'upperArm', s, (d.back ? -1.3 : -0.8) * fl * a + (d.back ? -0.25 : 0.4) * land * a, 0.2 * land, -0.3 + (0.55 * fl + 0.75 * land) * a);
      rotS(p, 'lowerArm', s, -0.5 * fl - 0.25 * land * a, 0.4 * land);
      rotS(p, 'hand', s, 0.2 * land);
    }
    fingers(p, 0.45 * limp);
  }
  // gliding on skis, a board, a sled or a skateboard (slide.js drives it: update(dt, { state: 'glide', glide: { lean, crouch, air, kind } })). No walk cycle and no foot planting (the IK weight is 0 in
  // this state): the legs are a pose. `crouch` 0..1 flexes knees and hips and drops the hips exactly as far as the bent legs took the feet up, so the feet stay on the snow; the torso pitches
  // forward with it and the head stays up; past 0.55 the arms tuck in front of the chin; `lean` -1..1 tips the body into the turn (+ = the rider's right); `air` 0..1 draws the knees up.
  const gl = { lean: 0, crouch: 0, air: 0, kind: 'ski' };
  function glidePose(p) {
    clear(p);
    if (quad) { p.hp.y = -legLen * (0.08 + 0.2 * gl.crouch); rot(p, 'spine', 0.05 + 0.15 * gl.crouch); return; }
    const c = clamp(gl.crouch, 0, 1), l = clamp(gl.lean, -1, 1), air = clamp(gl.air, 0, 1), br = Math.sin(time * 1.3) * 0.012, board = gl.kind === 'snowboard' || gl.kind === 'skate';
    const a = 0.3 + 0.8 * c + 0.3 * air, b = 0.6 + 1.4 * c + 0.55 * air, H = 0.1 + 0.28 * c, fl = 0.16 + 0.5 * c;   // thigh flexion, knee bend, hips pitch, torso pitch
    const l1 = legLen * 0.5, l2 = legLen * 0.5, psi = board ? 1.3 : 0, spread = board ? 0.3 : 0;                    // a board rider stands sideways: the hips turn, the legs open along the board
    // the leg's reach is shortened by the spread as well: the hips come down by the same amount again so the feet stay on the board
    const reach = l1 * Math.cos(a) + l2 * Math.cos(b - a), rise = board ? legLen * (1 - Math.cos(spread)) : 0;
    p.hp.set(-GLIDE_SIDE * l * 0.07 * legLen, -(legLen - reach) + rise + br * 0.004, -(l1 * Math.sin(a) - l2 * Math.sin(b - a)));
    // lean into a turn: a skier rolls about the travel axis; a board rider is turned sideways, so the same tip is a pitch about the hips' own x
    rot(p, 'hips', H + (board ? GLIDE_SIDE * l * -0.2 : 0), psi, board ? 0 : GLIDE_SIDE * l * 0.2);
    rot(p, 'spine', 0.35 * fl + br + (board ? GLIDE_SIDE * l * -0.1 : 0), board ? -0.55 : 0, board ? 0 : GLIDE_SIDE * l * 0.14);
    rot(p, 'chest', 0.3 * fl + br * 1.5, board ? -0.4 : 0, board ? 0 : GLIDE_SIDE * l * 0.1);
    rot(p, 'neck', -0.4 * fl, board ? -0.2 : 0, board ? 0 : -GLIDE_SIDE * l * 0.2); rot(p, 'head', -0.32 * fl, board ? -0.15 : 0, board ? 0 : -GLIDE_SIDE * l * 0.22);
    const tuck = sstep(0.55, 0.9, c);
    for (const s of [1, -1]) {
      rotS(p, 'thigh', s, -(a + H), 0, board ? spread : 0.06); rotS(p, 'shin', s, b); rotS(p, 'foot', s, a - b + 0.0);
      rotS(p, 'shoulder', s, 0, 0, 0);
      rotS(p, 'upperArm', s, -lerp(0.55 + 0.4 * c, 0.95, tuck), 0.1, -lerp(0.42, 0.1, tuck) + 0.05 * air); rotS(p, 'lowerArm', s, -lerp(0.95 + 0.3 * c, 1.55, tuck) - 0.2 * air); rotS(p, 'hand', s, 0.1, 0.2);
    }
    fingers(p, 0.7);
  }
  const POSES = { glide: glidePose, idle: locoPose, walk: locoPose, run: locoPose, move: locoPose, crawl: locoPose, jump: p => airPose(p, true), fall: p => airPose(p, false), swim: swimPose, sit: sitPose, dead: deathPose, climb: climbPose };

  // ---- write the pose into the bones: M_b = Acc_b * C_b * R_b, local = M_parent^-1 * M_b --------------------------------------------------------------
  const Acc = B.map(() => new THREE.Quaternion()), M = B.map(() => new THREE.Quaternion()), procL = B.map(() => new THREE.Quaternion());
  function writePose(p, w, only = null) {   // only: a Set of bone indices to write (the rest are computed for their children, left as they are)
    for (const i of order) {
      const pi = mpar[i];
      Acc[i].copy(pi >= 0 ? Acc[pi] : _qi.identity()).multiply(p.q[i]);
      M[i].copy(Acc[i]).multiply(C[i]).multiply(R[i]);
      _q.copy(pi >= 0 ? M[pi] : _qi.identity()).multiply(inter[i]).invert();
      procL[i].copy(_q).multiply(M[i]);
      if (only && !only.has(i)) continue;
      if (w >= 0.999) B[i].quaternion.copy(procL[i]); else { const q = B[i].quaternion; if (q.dot(procL[i]) < 0) procL[i].set(-procL[i].x, -procL[i].y, -procL[i].z, -procL[i].w); q.slerp(procL[i], w); }
    }
    if (only) return;
    _v.copy(p.hp).applyMatrix3(hipsParentInv);
    _v.add(restPos[hipsI]);
    if (w >= 0.999) B[hipsI].position.copy(_v); else B[hipsI].position.lerp(_v, w);
  }
  // helpers reading / writing a bone's root-space rotation (after matrices are current)
  function modelQ(i, out) { return B[i].getWorldQuaternion(out).premultiply(rootInvQ); }
  function setModelQ(i, q) { B[i].parent.getWorldQuaternion(_qa).premultiply(rootInvQ); B[i].quaternion.copy(_qa.invert().multiply(q)); B[i].updateMatrixWorld(true); }
  function modelPos(i, out) { return B[i].getWorldPosition(out).applyMatrix4(rootInv); }
  // canonical delta in the bone's own frame: M' = M * R^-1 * C^-1 * D * C * R  (D in character axes, as if the bone were at rest)
  function addLocalDelta(i, D) { modelQ(i, _qb); _qc.copy(C[i]).multiply(R[i]); _qd.copy(_qc).invert(); setModelQ(i, _qb.multiply(_qd).multiply(D).multiply(_qc)); }
  function addModelDelta(i, D) { modelQ(i, _qb); setModelQ(i, _qb.premultiply(D)); }

  // ---- two-bone IK onto a root-space target ---------------------------------------------------------------------------------------------------------------
  const tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), tK = new THREE.Vector3(), tT = new THREE.Vector3(), tP = new THREE.Vector3();
  function ik(lb, target, poleSign, w) {
    modelPos(lb.u, tA); modelPos(lb.l, tB); modelPos(lb.e, tC);
    tT.copy(tC).lerp(target, w);
    const d = _v.subVectors(tT, tA), dist = clamp(d.length(), 1e-4, (lb.l1 + lb.l2) * 0.9995); d.normalize();
    tT.copy(tA).addScaledVector(d, dist);
    // pole: forward (knees) or backward (elbows) in the hips' frame
    tP.set(0, 0, poleSign).applyQuaternion(modelQ(hipsI, _q2).multiply(_q3.copy(C[hipsI]).multiply(R[hipsI]).invert()));
    tP.addScaledVector(d, -tP.dot(d)); if (tP.lengthSq() < 1e-6) tP.set(0, 0, poleSign); tP.normalize();
    const ca = clamp((lb.l1 * lb.l1 + dist * dist - lb.l2 * lb.l2) / (2 * lb.l1 * dist), -1, 1), sa = Math.sqrt(1 - ca * ca);
    tK.copy(tA).addScaledVector(d, ca * lb.l1).addScaledVector(tP, sa * lb.l1);
    _v2.subVectors(tB, tA).normalize(); _v3.subVectors(tK, tA).normalize();
    const q1 = _q.setFromUnitVectors(_v2, _v3); modelQ(lb.u, _q2); setModelQ(lb.u, _q2.premultiply(q1));
    modelPos(lb.l, tB); modelPos(lb.e, tC);
    _v2.subVectors(tC, tB).normalize(); _v3.subVectors(tT, tB).normalize();
    const q2 = _q.setFromUnitVectors(_v2, _v3); modelQ(lb.l, _q2); setModelQ(lb.l, _q2.premultiply(q2));
  }

  // ---- foot planting ---------------------------------------------------------------------------------------------------------------------------
  const W2M = new THREE.Matrix4();
  function plantLimbs(list, offs, dt, vM, stepping) {
    const S = L.S, duty = (L.w < 0.05 && !stepping) ? 1 : L.duty;
    for (let k = 0; k < list.length; k++) {
      const lb = list[k]; if (!lb) continue;
      let ph = frac(Phi + offs[k]); if (gm.limp && k === 1) ph = frac(ph * 1.0 + 0.08 * Math.sin(ph * TAU));
      const stance = ph < duty;
      const nomX = lb.nom.x * (gm.crawl && list === arms ? 1.1 : 1), nomZ = lb.nom.z;
      if (!lb.init) { lb.W.set(nomX, 0, nomZ).applyMatrix4(root.matrixWorld); lb.init = true; lb.stance = true; }
      if (stance && !lb.stance) { // touch down: lock where the swing ends
        _v.set(nomX + vM.x * S * duty * 0.5, 0, nomZ + vM.z * S * duty * 0.5).applyMatrix4(root.matrixWorld); lb.W.copy(_v);
      }
      lb.stance = stance;
      const wl = _v.copy(lb.W).applyMatrix4(W2M); // locked point in root space
      if (stance) { lb.tgt.set(wl.x, 0, wl.z); lb.pitch = lerp(lb.pitch, 0, 0.3); if (ph > duty * 0.75) lb.pitch = sstep(duty * 0.75, duty, ph) * 0.45 * L.w; }
      else {
        const s = (ph - duty) / (1 - duty), e = s * s * (3 - 2 * s);
        _v2.set(nomX + vM.x * S * duty * 0.5, 0, nomZ + vM.z * S * duty * 0.5);
        lb.tgt.set(lerp(wl.x, _v2.x, e), 0, lerp(wl.z, _v2.z, e));
        lb.tgt.y = L.lift * Math.sin(Math.PI * Math.pow(s, gm.drag ? 1.6 : 0.8)) * (gm.drag && k === 1 ? 0.3 : 1) * (gm.limp && k === 1 ? 0.5 : 1);
        lb.pitch = lerp(0.45, -0.3, sstep(0.1, 0.95, s)) * L.w;
        if (s > 0.98) lb.W.set(lb.tgt.x, 0, lb.tgt.z).applyMatrix4(root.matrixWorld);
      }
      lb.gy = groundAt(lb.tgt.x, lb.tgt.z);
    }
  }

  // ---- main update -------------------------------------------------------------------------------------------------------------------------------------
  self.update = (dt, o = {}) => {
    dt = clamp(dt, 0, 0.1); time += dt;
    if (o.gait && o.gait !== self.gait) self.gait = o.gait;
    if (gmName !== self.gait) { gm = gaitMods(self.gait); gmName = self.gait; }
    root.updateWorldMatrix(true, false); rootInv.copy(root.matrixWorld).invert(); W2M.copy(rootInv);   // the root only: the pose below is rewritten and the hips subtree updated before any bone is read
    root.getWorldQuaternion(rootQ); rootInvQ.copy(rootQ).invert(); root.getWorldScale(rootS);
    // motion from the root
    _v.setFromMatrixPosition(root.matrixWorld);
    if (first) { prevW.copy(_v); first = false; }
    const vel = _v2.subVectors(_v, prevW).divideScalar(Math.max(dt, 1e-4)); prevW.copy(_v);
    if (dt > 0) vy = damp(vy, vel.y, 10, dt);
    vel.y = 0;
    const measured = vel.length() / rootS.x;
    let v = o.speed ?? measured;
    if (o.direction !== undefined && o.direction !== null) {
      if (typeof o.direction === 'number') moveDir.set(Math.sin(o.direction), 0, Math.cos(o.direction)); else toModelDir(o.direction, moveDir);
    } else if (measured > 0.05) moveDir.copy(vel).applyQuaternion(rootInvQ).normalize();
    else moveDir.lerp(_v3.set(0, 0, 1), 1 - Math.exp(-3 * dt));
    moveDir.y = 0; if (moveDir.lengthSq() < 1e-6) moveDir.set(0, 0, 1); moveDir.normalize();
    vS = damp(vS, Math.max(0, v), 8, dt); self.speed = vS;
    const grounded = o.grounded ?? true;
    if (o.vy !== undefined) vy = o.vy;
    // state
    if (!self.dead) {
      if (o.glide) for (const k in o.glide) { const v = o.glide[k]; if (typeof v === 'number' && k in gl) gl[k] = k === 'air' ? damp(gl[k], v, 14, dt) : damp(gl[k], v, k === 'crouch' ? 11 : 13, dt); else if (k === 'kind' && typeof v === 'string') gl.kind = v; }
      const want = o.state || (!grounded ? (vy > 0.3 ? 'jump' : 'fall') : self.gait === 'crawl' ? 'crawl' : 'move');
      const n = want === 'idle' || want === 'walk' || want === 'run' || want === 'sprint' || want === 'crouch' || want === 'land' ? 'move' : want;
      mods.crouch = damp(mods.crouch, want === 'crouch' ? 1 : 0, 9, dt); mods.sprint = damp(mods.sprint, want === 'sprint' ? 1 : 0, 5, dt);
      if (grounded && !wasGrounded && airVy < -2.5) mods.vland -= clamp(-airVy * 0.12, 0, 2.2);       // landing: knees soak it up
      if (want === 'land' && self._lastWant !== 'land' && wasGrounded) mods.vland -= 1.2;
      self._lastWant = want;
      if (want === 'climb') mods.cph = frac((mods.cph || 0) + dt * (0.35 + Math.abs(vy) / Math.max(0.3, legLen * 0.9)));
      if (want === 'sprint' && o.speed === undefined) vS = Math.max(vS, speeds.run * 1.35 * scaleK);
      if (n !== cur) self.setState(n, { fade: n === 'jump' || n === 'fall' ? 0.15 : 0.3 });
      if (want === 'walk' && o.speed === undefined) vS = Math.max(vS, speeds.walk * 0.8 * scaleK);
      if (want === 'run' && o.speed === undefined) vS = Math.max(vS, speeds.run * scaleK);
    }
    if (!grounded) airVy = vy; wasGrounded = grounded;
    mods.vland += (-110 * mods.land - 13 * mods.vland) * dt; mods.land = clamp(mods.land + mods.vland * dt, -0.6, 0.6);
    for (const k in st) st[k] = k === cur ? Math.min(1, st[k] + dt / fade) : Math.max(0, st[k] - dt / fade);
    if (!self.dead) self.state = cur === 'move' ? (vS < 0.1 * scaleK ? 'idle' : L.run > 0.5 ? 'run' : 'walk') : cur;
    else self.state = 'dead';
    // cycle
    locoParams(vS);
    let errMax = 0;
    for (const lb of legs) if (lb && lb.init && lb.stance) { _v.copy(lb.W).applyMatrix4(W2M); errMax = Math.max(errMax, Math.hypot(_v.x - lb.nom.x, _v.z - lb.nom.z)); }
    const stepping = errMax > legLen * 0.22 || (L.w < 0.05 && legs.some(l => l && !l.stance));
    const cad = (vS > 0.02 * scaleK ? vS / L.S : 0) * (gm.cad || 1);
    Phi = frac(Phi + dt * Math.max(cad, stepping ? 1.6 / Math.sqrt(legLen / 0.9) : 0)); self.phase = Phi;
    // blend the active procedural poses
    const pw = o.procedural ?? 1;
    clear(pose); let tw = 0;
    for (const k in st) { const w = st[k]; if (w < 1e-3) continue; (POSES[k] || locoPose)(tmp, dt); tw += w; blendPose(pose, tmp, w / tw); }
    if (death.w > 0 || self.dead) death.w = self.dead ? 1 : 0;
    if (gest.name) {   // the gesture layer: arms replaced, spine / neck / head added on top
      gest.t += dt; if (gest.loop && gest.t > gest.dur) gest.t -= gest.dur;
      const G = GESTURES[gest.name], on = gest.t < gest.dur - 0.3 && !self.dead;
      gest.w = damp(gest.w, on ? 1 : 0, on ? 9 : 7, dt);
      if (!on && gest.w < 0.01) { gest.name = null; gest.w = 0; }
      else {
        clear(gpose); G.f(gpose, clamp(gest.t / gest.dur, 0, 1), gest.t); const gw = gest.w;
        for (const n of UPPER[G.bones]) { const i = ix[n]; if (i === undefined) continue;
          if (n === 'spine' || n === 'chest' || n === 'neck' || n === 'head') pose.q[i].multiply(_q.identity().slerp(gpose.q[i], gw));
          else { if (pose.q[i].dot(gpose.q[i]) < 0) gpose.q[i].set(-gpose.q[i].x, -gpose.q[i].y, -gpose.q[i].z, -gpose.q[i].w); pose.q[i].slerp(gpose.q[i], gw); } }
        if (G.hop) pose.hp.y += G.hop * Math.abs(Math.sin(gest.t * 8.5)) * 0.035 * legLen * gw;
      }
    }
    // hit springs (additive on spine/chest/neck and the hips dip)
    const kS = 90, cS = 9;
    hit.vx += (-kS * hit.x - cS * hit.vx) * dt; hit.vy += (-kS * hit.y - cS * hit.vy) * dt; hit.x += hit.vx * dt; hit.y += hit.vy * dt;
    hit.vdip += (-60 * hit.dip - 8 * hit.vdip) * dt; hit.dip += hit.vdip * dt; hit.arms = damp(hit.arms, 0, 3, dt);
    hit.sx = damp(hit.sx, 0, 2.5, dt); hit.sz = damp(hit.sz, 0, 2.5, dt);
    if (pw > 0) writePose(pose, pw);
    // a gesture over a clip (a loaded or people.js body plays its idle, sit or walk clip: procedural 0): its arms, hands and head go on top of the clip's
    // pose, relative to the clip's own chest, so a seated fan cheers and a walking person waves (before 2026-12-08 they did nothing: the pose was never written)
    if (gest.name && gest.w > 0.01 && pw < 0.999) {
      const set = gestSets[GESTURES[gest.name].bones] || (gestSets[GESTURES[gest.name].bones] = new Set(UPPER[GESTURES[gest.name].bones].filter((n) => n !== 'spine' && n !== 'chest' && ix[n] !== undefined).map((n) => ix[n])));
      writePose(pose, gest.w * (1 - pw), set);
    }
    // hit reaction: additive on whatever pose is there (procedural or a clip)
    if (!self.dead && (Math.abs(hit.x) + Math.abs(hit.y) + Math.abs(hit.dip) + Math.abs(hit.sx) + Math.abs(hit.sz) + hit.arms > 1e-3)) {
      B[hipsI].position.add(_v.set(hit.sx * legLen, hit.dip * legLen * 0.1, hit.sz * legLen).applyMatrix3(hipsParentInv));
      B[hipsI].updateMatrixWorld(true);
      for (const [n, k] of [['spine', 0.35], ['chest', 0.35], ['neck', 0.45]]) if (has(n)) addLocalDelta(ix[n], _q.setFromEuler(_e.set(hit.y * k, 0, hit.x * k)));
      if (hit.arms > 0.02) for (const s of ['L', 'R']) { const sg = s === 'L' ? 1 : -1;
        if (has('upperArm' + s)) addLocalDelta(ix['upperArm' + s], _q.setFromEuler(_e.set(-0.9 * hit.arms, 0, 0.2 * hit.arms * sg)));
        if (has('lowerArm' + s)) addLocalDelta(ix['lowerArm' + s], _q.setFromEuler(_e.set(-1.2 * hit.arms, 0, 0))); }
    } else B[hipsI].updateMatrixWorld(true);
    // ---- overlays on the final pose -------------------------------------------------------------------------------------------------------------
    // terrain + planting (biped legs / quadruped all four / crawling biped arms too)
    const ikW = (o.ik ?? 1) * (grounded ? 1 : 0) * (st.move + (st.crawl || 0)) * (self.dead ? 0 : 1);
    if (ikW > 0.01 && legs[0] && legs[1]) {
      const crawl = !quad && gm.crawl, four = quad || crawl;
      const gw = quad ? [0, 0.5, 0.75, 0.25] : [0, 0.5];
      if (quad) { const tr = sstep(0.8, 2, vS / scaleK), ga = sstep(3, 5, vS / scaleK); gw[2] = lerp(lerp(0.75, 0.5, tr), 0.55, ga); gw[3] = lerp(lerp(0.25, 0, tr), 0.62, ga); gw[1] = lerp(0.5, 0.1, ga); }
      const list = four ? [legs[0], legs[1], arms[0], arms[1]] : legs, offs = four ? [gw[0], gw[1], crawl ? 0.5 : gw[2], crawl ? 0 : gw[3]] : gw;
      if (crawl) { // prone: hips low, torso pitched, hands to the floor
        _q.setFromAxisAngle(_v.set(1, 0, 0), 1.25 * ikW); addModelDelta(hipsI, _q);
        B[hipsI].position.add(_v.set(0, -legLen * 0.45 * ikW, 0).applyMatrix3(hipsParentInv)); B[hipsI].updateMatrixWorld(true);
        if (has('neck')) addLocalDelta(ix.neck, _q.setFromEuler(_e.set(-0.9 * ikW, 0, 0)));
      }
      plantLimbs(list, offs, dt, moveDir, stepping);
      // under a clip the ground that counts is the ground under the foot the clip has put down, not under the step this layer would have taken
      if (pw < 0.5) for (const lb of list) if (lb) { modelPos(lb.e, tC); lb.tgt.x = tC.x; lb.tgt.z = tC.z; lb.gy = groundAt(tC.x, tC.z); }
      // hips follow the lowest foot so the leg can reach downhill
      let low = Infinity; for (const lb of list) if (lb) low = Math.min(low, lb.gy);
      self._hipDrop = damp(self._hipDrop || 0, Math.min(0, low), 12, dt);
      B[hipsI].position.addScaledVector(_v.set(0, self._hipDrop, 0).applyMatrix3(hipsParentInv), ikW); B[hipsI].updateMatrixWorld(true);
      for (let k = 0; k < list.length; k++) {
        const lb = list[k]; if (!lb) continue; const isArm = list[k] === arms[0] || list[k] === arms[1];
        tT.set(lb.tgt.x, lb.gy + lb.tgt.y + lb.endH * (isArm && crawl ? 0.25 : 1), lb.tgt.z);
        if (pw < 0.999) { modelPos(lb.e, tC); tT.lerp(_v.set(tC.x, tC.y + lb.gy, tC.z), 1 - pw); }
        ik(lb, tT, isArm ? -1 : 1, ikW);
        // foot flat on the slope, toe roll from the cycle
        if (!isArm && has(names[lb.e])) {
          const gx = groundAt(lb.tgt.x + 0.15, lb.tgt.z) - groundAt(lb.tgt.x - 0.15, lb.tgt.z), gz = groundAt(lb.tgt.x, lb.tgt.z + 0.15) - groundAt(lb.tgt.x, lb.tgt.z - 0.15);
          _v.set(-gx / 0.3, 1, -gz / 0.3).normalize(); _q.setFromUnitVectors(UP, _v);
          const foot = lb.e; _q2.copy(modelQ(hipsI, _q3).multiply(_q3.copy(C[hipsI]).multiply(R[hipsI]).invert()));
          _e.set(lb.pitch * pw, 0, 0); _q3.setFromEuler(_e); _q2.premultiply(_q).multiply(_q3);   // ground tilt * hips yaw * toe pitch
          // keep only the hips' yaw: rebuild from heading
          _v.set(0, 0, 1).applyQuaternion(_q2); const yaw = Math.atan2(_v.x, _v.z);
          _q2.setFromAxisAngle(UP, yaw).premultiply(_q).multiply(_q3);
          const want = _q2.multiply(C[foot]).multiply(R[foot]); modelQ(foot, _q3);
          if (pw < 0.999) { _q4.copy(_q).multiply(_q3); if (_q4.dot(want) < 0) _q4.set(-_q4.x, -_q4.y, -_q4.z, -_q4.w); want.slerp(_q4, 1 - pw); }   // a clip's foot rolls from heel to toe and hangs in the air as it was acted: only the slope is added
          if (_q3.dot(want) < 0) want.set(-want.x, -want.y, -want.z, -want.w);
          setModelQ(foot, _q3.slerp(want, ikW));
        }
      }
    }
    // death: settle onto the ground (lowest body point touches, slope followed)
    if (self.dead && has('head')) {
      const pts = ['head', 'chest', 'hips', 'handL', 'handR', 'footL', 'footR', 'shinL', 'shinR', 'lowerArmL', 'lowerArmR'].filter(has);
      let pen = -Infinity;
      if (opts.probe) opts.probe((x, y, z) => { const e = groundAt(x, z) - y; if (e > pen) pen = e; });   // surface samples of the body (figure.js gives them)
      else for (const n of pts) { modelPos(ix[n], _v); const r = legLen * (n === 'head' ? 0.11 : n === 'chest' ? 0.14 : n === 'hips' ? 0.13 : 0.05); pen = Math.max(pen, groundAt(_v.x, _v.z) + r - _v.y); }
      if (death.th > 0.6) { death.hy = damp(death.hy, death.hy - pen, death.landed ? 6 : 20, dt); if (pen > 0) death.hy -= pen * 0.5; }
      self._deathPen = pen;
    }
    // look-at (neck, head, then eyes) and aim
    const lt = o.lookAt; look.w = damp(look.w, lt && !self.dead ? 1 : 0, 4, dt);
    if (has('head') && (lt || look.w > 0.01)) {
      if (lt) { modelPos(ix.head, _v2); _v.copy(lt).applyMatrix4(rootInv).sub(_v2); const yaw = Math.atan2(_v.x, _v.z), pit = Math.atan2(-_v.y, Math.hypot(_v.x, _v.z));
        look.yaw = damp(look.yaw, clamp(yaw, -1.3, 1.3), 6, dt); look.pitch = damp(look.pitch, clamp(pit, -0.7, 0.6), 6, dt);
        look.eyeY = damp(look.eyeY, clamp(yaw - look.yaw * 0.9, -0.45, 0.45), 18, dt); look.eyeP = damp(look.eyeP, clamp(pit - look.pitch * 0.9, -0.35, 0.35), 18, dt); }
      const w = look.w;
      if (has('neck')) addLocalDelta(ix.neck, _q.setFromEuler(_e.set(look.pitch * 0.35 * w, look.yaw * 0.4 * w, 0)));
      addLocalDelta(ix.head, _q.setFromEuler(_e.set(look.pitch * 0.55 * w, look.yaw * 0.5 * w, 0)));
      for (const n of ['eyeL', 'eyeR']) if (has(n)) addLocalDelta(ix[n], _q.setFromEuler(_e.set(look.eyeP * w, look.eyeY * w, 0)));
    }
    const at = o.aim; aimW.w = damp(aimW.w, at && !self.dead ? 1 : 0, 8, dt);
    if (aimW.w > 0.01 && has('upperArmR')) {
      if (at) aimW.p = (aimW.p || new THREE.Vector3()).copy(at);
      const w = aimW.w; modelPos(ix.chest ?? hipsI, _v2); _v.copy(aimW.p).applyMatrix4(rootInv).sub(_v2);
      const yaw = clamp(Math.atan2(_v.x, _v.z), -1, 1); if (has('chest')) addLocalDelta(ix.chest, _q.setFromEuler(_e.set(0, yaw * 0.6 * w, 0)));
      for (const n of ['upperArmR', 'lowerArmR']) { const i = ix[n], c = CHILD[n.slice(0, -1)] + 'R'; if (!has(c)) continue;
        modelPos(i, _v2); modelPos(ix[c], _v3); _v3.sub(_v2).normalize(); _v.copy(aimW.p).applyMatrix4(rootInv).sub(_v2).normalize();
        _q.setFromUnitVectors(_v3, _v); _q.slerp(_qi.identity(), 1 - w); addModelDelta(i, _q); }
    }
    // face: jaw, lids, morphs
    mouthV = damp(mouthV, mouthT, mouthT > mouthV ? 30 : 18, dt);
    if (opts.blink !== false && !self.dead) { nextBlink -= dt; if (nextBlink <= 0) { blinkT = 0.16; nextBlink = 1.5 + 4 * hash(time * 13.1 + seed); } }
    blinkT = Math.max(0, blinkT - dt); const blinkV = self.dead ? 0.85 : blinkT > 0 ? Math.sin(Math.PI * (1 - blinkT / 0.16)) : 0;
    lidV = damp(lidV, blinkV, 40, dt);
    if (has('jaw')) addLocalDelta(ix.jaw, _q.setFromEuler(_e.set(mouthV * (quad ? 0.6 : 0.32), 0, 0)));
    if (opts.lidBones !== false) for (const n of ['lidL', 'lidR']) if (has(n)) addLocalDelta(ix[n], _q.setFromEuler(_e.set(lidV * 0.85 + look.eyeP * 0.5 * look.w, 0, 0)));
    if (onFace) onFace(mouthV, lidV);
  };
  self.dispose = () => {};
  self._debug = { names, Pc, C, legs, arms, death };
  return self;
}
