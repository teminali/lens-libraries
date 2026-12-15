/**
 * lens-graphics/standards.js: the body standard, what a body of any kind may do and how it must look doing it, and the exam that tries a body on it.
 *
 * Every rule is one row of STANDARD: a part, the bodies it speaks for, a measure and its limit. exam(body) stands the body, walks it, runs it, sits it and plays its clips, takes every
 * measure on every frame, and says what broke which rule, worst first. A new kind of body, or a better number, is a row: add() one and every figure examined afterwards is held to it.
 *
 *   import { exam } from 'lens-graphics/standards.js';
 *   const r = exam(body);            // { ok, faults: [{ part, side, move, value, limit, frames, say }], moves, tried }
 *   if (!r.ok) console.warn(r.faults.map((f) => f.say).join('\n'));
 *   add({ part: 'wing', when: (b) => b.has('wingL'), sides: true, limit: [0, 80], unit: '°', measure: (b, S) => b.swing('wing' + S), say: 'the wing folds past its shoulder' });
 *
 * A row: part; when(b) (default: every bone in `bones` is there); bones; plans (['biped', 'quadruped']; default both); moves (default all); dressed (true: measured with the simulated clothes on, cloth.js; the others on the body under them); sides (true: measured for L and R); limit [least, most];
 * unit; keep ('each': every frame counts, with `spare` the part of the frames that may break it; 'mean', 'middle', 'worst': one number for the move); say: what is wrong, in words.
 * What a measure may ask (b): has(n), at(n) (where it is now, in the body's own space: +Z ahead, +Y up, metres), rest(n), dir(a, b), bend(a, b, c) (degrees from straight), hinge(a, b, c, way) (how the joint
 * bends, -1 the wrong way to 1 the right way; null while it is nearly straight), swing(n), twist(n, child) (degrees from how it was modelled), tip(n) (degrees its front looks down), palm(S), speed, height, floor, skin() (stretch), foot(S), dt.
 * Nothing here moves the body for good: its place, pose and clips are put back.
 */
import * as THREE from 'three';

const DEG = 180 / Math.PI, V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const FINGERS = ['index', 'middle', 'ring', 'pinky'], ONFOOT = ['stand', 'walk', 'run', 'sprint'];

export const STANDARD = [
  // limbs
  { part: 'elbow', bones: ['upperArm', 'lowerArm', 'hand'], sides: true, limit: [-0.55, 1], spare: 0.04, measure: (b, S) => b.hinge('upperArm' + S, 'lowerArm' + S, 'hand' + S, 'front'), say: 'the elbow bends backwards' },
  { part: 'elbow', bones: ['upperArm', 'lowerArm', 'hand'], sides: true, limit: [0, 155], unit: '°', spare: 0.02, measure: (b, S) => b.bend('upperArm' + S, 'lowerArm' + S, 'hand' + S), say: 'the forearm folds into the upper arm' },
  { part: 'knee', bones: ['thigh', 'shin', 'foot'], sides: true, limit: [-0.2, 1], spare: 0.04, measure: (b, S) => b.hinge('thigh' + S, 'shin' + S, 'foot' + S, 'back'), say: 'the knee bends forwards' },
  { part: 'knee', bones: ['thigh', 'shin', 'foot'], sides: true, limit: [0, 155], unit: '°', spare: 0.02, measure: (b, S) => b.bend('thigh' + S, 'shin' + S, 'foot' + S), say: 'the shin folds into the thigh' },
  { part: 'forearm', bones: ['lowerArm', 'hand'], sides: true, plans: ['biped'], limit: [0, 130], unit: '°', spare: 0.04, measure: (b, S) => b.twist('lowerArm' + S, 'hand' + S), say: 'the forearm is wrung like a cloth' },
  { part: 'wrist', bones: ['lowerArm', 'hand'], sides: true, plans: ['biped'], limit: [0, 105], unit: '°', spare: 0.04, measure: (b, S) => b.swing('hand' + S), say: 'the wrist is bent past what a wrist does' },
  { part: 'ankle', bones: ['shin', 'foot'], sides: true, plans: ['biped'], limit: [0, 75], unit: '°', spare: 0.04, measure: (b, S) => b.swing('foot' + S), say: 'the ankle is bent past what an ankle does' },
  { part: 'shin', bones: ['shin', 'foot'], sides: true, limit: [0, 60], unit: '°', spare: 0.04, measure: (b, S) => b.twist('shin' + S, 'foot' + S), say: 'the shin is turned out of the knee' },
  // hands
  { part: 'fingers', bones: ['hand', 'middle1'], sides: true, limit: [-38, 115], unit: '°', spare: 0.04, measure: (b, S) => b.curl(S), say: 'a finger bends to the back of the hand' },
  { part: 'palm', bones: ['hand', 'middle1', 'index1'], sides: true, plans: ['biped'], moves: ['stand'], limit: [-0.25, 1], keep: 'mean', measure: (b, S) => { const p = b.palm(S), low = b.at('hand' + S).y < b.at('chest').y; return p && low ? p.out.x * (S === 'L' ? -1 : 1) : null; }, say: 'the palm of a hanging arm is turned away from the thigh' },
  // head and eyes
  { part: 'head', bones: ['head'], moves: ONFOOT, limit: [0, 35], unit: '°', spare: 0.05, measure: (b) => b.off('head', 'front'), say: 'the head does not look where the body goes' },
  { part: 'gaze', bones: ['head'], plans: ['biped'], moves: ONFOOT, limit: [-12, 12], unit: '°', keep: 'mean', measure: (b) => b.tip('head'), say: 'the eyes are on the floor or in the sky, not where the body goes' },
  { part: 'head', bones: ['head'], moves: ['stand'], plans: ['biped'], limit: [0, 25], unit: '°', keep: 'mean', measure: (b) => b.off('head', 'up'), say: 'the head hangs to one side' },
  { part: 'eyes', bones: ['eye'], sides: true, limit: [0, 40], unit: '°', spare: 0.02, measure: (b, S) => b.swing('eye' + S), say: 'an eye is turned out of its socket' },
  // the trunk
  { part: 'trunk', bones: ['hips', 'neck'], plans: ['biped'], moves: ['stand', 'walk'], limit: [0, 22], unit: '°', keep: 'mean', measure: (b) => Math.acos(Math.min(1, b.dir('hips', 'neck').y)) * DEG, say: 'the body leans as if falling' },
  // proportions, as made
  { part: 'arms', bones: ['upperArm', 'lowerArm', 'hand'], sides: 'both', moves: ['stand'], limit: [0.87, 1.15], keep: 'mean', measure: (b) => b.long('upperArmL', 'lowerArmL', 'handL') / b.long('upperArmR', 'lowerArmR', 'handR'), say: 'one arm is longer than the other' },
  { part: 'legs', bones: ['thigh', 'shin', 'foot'], sides: 'both', moves: ['stand'], limit: [0.87, 1.15], keep: 'mean', measure: (b) => b.long('thighL', 'shinL', 'footL') / b.long('thighR', 'shinR', 'footR'), say: 'one leg is longer than the other' },
  { part: 'legs', bones: ['thigh', 'shin', 'foot'], sides: true, moves: ['stand'], limit: [0.55, 1.8], keep: 'mean', measure: (b, S) => b.long('thigh' + S, 'shin' + S) / b.long('shin' + S, 'foot' + S), say: 'the knee is not in the middle of the leg' },
  // feet on the ground
  { part: 'feet', bones: ['foot'], sides: 'both', plans: ['biped'], moves: ONFOOT, limit: [0, 0.35], keep: 'middle', measure: (b) => b.slide(), say: 'the planted foot slides over the ground' },
  { part: 'feet', moves: [...ONFOOT, 'sit'], limit: [-0.03, 0.06], keep: 'mean', measure: (b) => (b.speed > 2 ? Math.min(0, b.floor()) : b.floor()) / b.height, say: 'the body is sunk in the ground or hangs over it' },
  // skin and clothes
  { part: 'skin', when: (b) => b.skin(), limit: [0, 2.6], keep: 'worst', spare: 0.05, measure: (b) => b.skin().stretch, where: (b) => b.skin().where, say: 'the skin or the clothes are torn long' },
  { part: 'clothes', dressed: true, moves: ['stand', 'walk', 'run'], limit: [0, 2], keep: 'worst', spare: 0.05, measure: (b) => b.clothes().stretch, say: 'the cloth is pulled out of its size' },
  { part: 'clothes', dressed: true, moves: ['stand', 'walk'], limit: [0, 0.3], keep: 'mean', measure: (b) => b.clothes().up, say: 'the cloth stands in the air and does not hang' },
  // whatever else hangs on the skeleton: tails, ears, wings, hair
  { part: 'chain', when: (b) => b.chains.length, limit: [0, 75], unit: '°', keep: 'worst', spare: 0.02, measure: (b) => b.kink().by, where: (b) => b.kink().where, say: 'a tail, an ear or a wing is broken at a joint' },
];
/** One more rule for every body examined from here on. */
export function add(...rows) { STANDARD.push(...rows); return STANDARD; }

/** What the rules measure with: the body as it stands now against how it was modelled. */
function measures(body) {
  const { object, bones } = body, inv = new THREE.Matrix4(), from = new Map(), all = [...new Set(Object.values(bones))], mapped = new Set(all);
  const here = (o, t = V()) => o.getWorldPosition(t).applyMatrix4(inv), turn = (o) => Q().setFromRotationMatrix(new THREE.Matrix4().extractRotation(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
  // how it was modelled: the bones' own bind pose, read off the skin (a clip or a drawn pose may have the body elsewhere by now)
  const bind = new Map(); for (const m of body.meshes) if (m.isSkinnedMesh) m.skeleton.bones.forEach((bone, i) => bind.has(bone) || bind.set(bone, new THREE.Matrix4().copy(m.skeleton.boneInverses[i]).invert().premultiply(new THREE.Matrix4().copy(m.bindMatrix).invert())));
  const meshW = body.meshes.find((m) => m.isSkinnedMesh); object.updateMatrixWorld(true); inv.copy(object.matrixWorld).invert(); const toObj = meshW ? new THREE.Matrix4().multiplyMatrices(inv, meshW.matrixWorld) : new THREE.Matrix4();
  const restM = (o) => { const b = bind.get(o); if (b) return new THREE.Matrix4().multiplyMatrices(toObj, b); return new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); };
  for (const b of [...bind.keys(), ...all]) if (!from.has(b)) { const M = restM(b); from.set(b, { p: V().setFromMatrixPosition(M), q: Q().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M)) }); }
  const AX = { front: V().set(0, 0, 1), back: V().set(0, 0, -1), up: V().set(0, 1, 0) };
  const palmAt = (S, at) => { const h = at('hand' + S), m = at('middle1' + S) || at('index1' + S), a = at('index1' + S), c = at('pinky1' + S) || at('ring1' + S); if (!h || !m || !a || !c) return null; const along = m.clone().sub(h).normalize(), across = a.clone().sub(c); across.addScaledVector(along, -across.dot(along)).normalize(); return { along, across, out: V().crossVectors(along, across).multiplyScalar(S === 'L' ? 1 : -1) }; };
  // the turn of a joint away from how it was modelled, in its parent's frame
  const since = (o) => { const p = o.parent, r = from.get(o), rp = from.get(p) || { q: turn(p) }; const was = rp.q.clone().invert().multiply(r.q), now = turn(p).invert().multiply(turn(o)); return was.invert().multiply(now); };
  const split = (o, child) => { const d = since(o), c = child && from.get(child), axis = c ? c.p.clone().sub(from.get(o).p).applyQuaternion(from.get(o).q.clone().invert()).normalize() : V().set(0, 1, 0), k = axis.x * d.x + axis.y * d.y + axis.z * d.z, tw = new THREE.Quaternion(axis.x * k, axis.y * k, axis.z * k, d.w); if (tw.lengthSq() < 1e-9) tw.set(0, 0, 0, 1); tw.normalize(); const deg = (q) => 2 * Math.acos(Math.min(1, Math.abs(q.w))) * DEG; return { twist: deg(tw), swing: deg(d.clone().multiply(tw.clone().invert())) }; };
  // skin: how long its edges are against how they were made, on a spread of them
  const edges = []; for (const m of body.meshes) { if (!m.isSkinnedMesh || !m.geometry.index || m.userData.fur) continue; const ix = m.geometry.index, n = ix.count / 3, step = Math.max(1, Math.floor(n * body.meshes.length / 2500)); for (let t = 0; t < n; t += step) edges.push([m, ix.getX(t * 3), ix.getX(t * 3 + 1)]); }
  const raw = (m, i) => m.applyBoneTransform(i, V().fromBufferAttribute(m.geometry.attributes.position, i)).applyMatrix4(m.matrixWorld), bare = (m, i) => V().fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.bindMatrix);
  const size = meshW ? new THREE.Vector3().setFromMatrixScale(toObj).x : 1;
  for (const e of edges) e.push(bare(e[0], e[1]).distanceTo(bare(e[0], e[2])) * size);
  const chains = []; for (const o of bind.keys()) if (!mapped.has(o) && o.parent?.isBone && !mapped.has(o.parent) && !/finger|thumb|index|middle|ring|pinky|toe|twist|roll|end|jaw|eye|lid|brow|lip|cheek|tongue|metacarpal/i.test(o.name)) chains.push(o);
  const made = new Map((body.cloth?.suits || []).map((s) => [s.x, s.x.slice()]));
  let frame = 0, skinAt = -1, skinIs = null, feet = {};
  const b = {
    plan: body.animator?.plan || 'biped', height: body.height, speed: 0, dt: 0, move: '', chains, has: (n) => !!bones[n], at: (n) => (bones[n] ? here(bones[n]) : null), rest: (n) => from.get(bones[n])?.p.clone(),
    dir: (a, c) => b.at(c).sub(b.at(a)).normalize(), bend: (a, j, c) => b.dir(a, j).angleTo(b.dir(j, c)) * DEG,
    hinge(a, j, c, way) { const up = b.dir(a, j), low = b.dir(j, c), k = up.dot(low); if (k > Math.cos(25 / DEG)) return null; low.addScaledVector(up, -k).normalize(); const r = from.get(bones[a]), ahead = AX[way].clone().applyQuaternion(r.q.clone().invert()).applyQuaternion(turn(bones[a])); ahead.addScaledVector(up, -ahead.dot(up)).normalize(); return low.dot(ahead); },
    swing: (n) => split(bones[n], bones[n].children.find((c) => c.isBone)).swing, twist: (n, child) => split(bones[n], bones[child]).twist,
    off: (n, way) => AX[way].clone().applyQuaternion(from.get(bones[n]).q.clone().invert()).applyQuaternion(turn(bones[n])).angleTo(AX[way]) * DEG,
    tip: (n) => Math.asin(Math.max(-1, Math.min(1, -AX.front.clone().applyQuaternion(from.get(bones[n]).q.clone().invert()).applyQuaternion(turn(bones[n])).y))) * DEG,
    long: (...n) => n.slice(1).reduce((s, x, i) => s + b.rest(n[i]).distanceTo(b.rest(x)), 0), palm: (S) => palmAt(S, b.at),
    curl(S) { let worst = null; const made = palmAt(S, b.rest), away = (v) => Math.abs(v - 45); if (!made) return null; for (const f of FINGERS) for (const k of [1, 2, 3]) { const o = bones[f + k + S], next = bones[f + (k + 1) + S]; if (!o || !next) continue; const p = from.get(o.parent), along = b.rest(f + (k + 1) + S).sub(b.rest(f + k + S)).normalize(), axis = V().crossVectors(along, made.out).normalize(), now = b.dir(f + k + S, f + (k + 1) + S).applyQuaternion(turn(o.parent).invert()).applyQuaternion(p ? p.q : Q()); const v = Math.atan2(V().crossVectors(along, now).dot(axis), along.dot(now)) * DEG; if (worst === null || away(v) > away(worst)) worst = v; } return worst; },
    // the heel or the toe nearest the ground carries the body: over the ground it should not move
    slide() { const now = {}; for (const n of ['footL', 'toeL', 'footR', 'toeR']) if (bones[n]) { const p = bones[n].getWorldPosition(V()); now[n] = { p, up: p.y - object.position.y - b.rest(n).y }; } const low = Object.keys(now).sort((x, y) => now[x].up - now[y].up)[0], was = feet; feet = now; now.f = frame; now.low = low; if (was.f !== frame - 1 || was.low !== low || now[low].up > 0.015 * b.height) return null; return Math.hypot(now[low].p.x - was[low].p.x, now[low].p.z - was[low].p.z) / b.dt / Math.max(b.speed, 0.6); },
    floor() { let low = Infinity; const p = V(); for (const [m, i] of edges) { low = Math.min(low, p.copy(raw(m, i)).applyMatrix4(inv).y); } return edges.length ? low : 0; },
    skin() { if (!edges.length) return null; if (skinAt === frame) return skinIs; const s = []; for (const [m, i, j, was] of edges) if (was > 0.002 * body.height) s.push([raw(m, i).distanceTo(raw(m, j)) / was, m, i]); s.sort((x, y) => y[0] - x[0]); const k = s[Math.floor(s.length * 0.004)] || s[0]; skinAt = frame; return (skinIs = { stretch: k ? k[0] : 1, where: k ? nearest(raw(k[1], k[2]).applyMatrix4(inv)) : '' }); },
    kink() { let by = 0, where = ''; for (const o of chains) { const v = split(o, o.children.find((c) => c.isBone)).swing; if (v > by) { by = v; where = o.name; } } return { by, where }; },
    // how far its threads are pulled past their size (all but the worst three in a hundred), and how much of what hangs has risen over where it was made
    clothes() { const gap = (q, i, j) => Math.hypot(q[i] - q[j], q[i + 1] - q[j + 1], q[i + 2] - q[j + 2]); let worst = 1, up = 0, n = 0; for (const { c, x } of body.cloth.suits) { const pull = []; for (let i = 0; i < c.links.length; i += 2) { if (c.hold[c.links[i]] && c.hold[c.links[i + 1]]) continue; const p = c.links[i] * 3, q = c.links[i + 1] * 3, own = gap(c.rest, p, q); if (own > 1e-5) pull.push(gap(x, p, q) / own); } pull.sort((p, q) => p - q); const of = (f) => pull[Math.floor((pull.length - 1) * f)]; if (pull.length > 100) worst = Math.max(worst, of(0.97) / of(0.5)); for (let i = 1; i < x.length; i += 3, n++) if (x[i] - object.position.y - made.get(x)[i] > 0.12 * b.height) up++; } return { stretch: worst, up: n ? up / n : 0 }; },
    next(dt, speed, move) { object.updateMatrixWorld(true); inv.copy(object.matrixWorld).invert(); frame++; b.dt = dt; b.speed = speed; b.move = move; },
  };
  const nearest = (p) => { let best = '', d = Infinity; for (const [n, o] of Object.entries(bones)) { const k = here(o).distanceTo(p); if (k < d) { d = k; best = n; } } return best; };
  return b;
}

const fits = (row, b) => (!row.plans || row.plans.includes(b.plan)) && (row.when ? !!row.when(b) : true) && (row.bones || []).every((n) => (row.sides ? b.has(n + 'L') && b.has(n + 'R') : b.has(n)));
const out = (v, [least, most]) => Math.max(least - v, v - most, 0) / (most - least);

/** Tries a body on the standard. opts: moves (['stand', 'walk', 'run', 'sprint', 'sit', 'clips'], or the names of clips), seconds (1.6 of each), rules (STANDARD), table (true: every measure taken, in words). */
export function exam(body, { moves = ['stand', 'walk', 'run', 'sprint', 'sit', 'clips'], seconds = 1.6, fps = 30, rules = STANDARD, table = false } = {}) {
  const { object, cloth, fur } = body, held = { p: object.position.clone(), q: object.quaternion.clone() }; object.position.set(0, 0, 0); object.quaternion.identity(); cloth?.reset(); cloth?.wear(false);
  const b = measures(body), rows = rules.filter((r) => (!r.dressed || cloth) && fits(r, b)), faults = [], seen = [], dt = 1 / fps, k = body.height / 1.75;
  const list = moves.flatMap((m) => (m === 'clips' ? (body.clips || []).filter((c) => !/pose$|tpose|idle|walk|run|jog|sprint/i.test(c)).slice(0, 24) : [m])).filter((m) => m !== 'sprint' || body.speeds?.sprint);
  const speeds = { stand: 0, walk: body.speeds?.walk || 1.4 * k, run: body.speeds?.run || 4.2 * k, sprint: body.speeds?.sprint || 0, sit: 0 }, ahead = V();
  for (const [worn, move] of [...list.map((m) => [false, m]), ...(cloth ? list.filter((m) => rows.some((r) => r.dressed && r.moves?.includes(m))).map((m) => [true, m]) : [])]) {
    cloth?.wear(worn); body.cloth = worn ? cloth : null; body.fur = null;
    const own = move in speeds, speed = speeds[move] || 0, kept = new Map(); body.stop?.({ fade: 0.01 }); object.position.set(0, 0, 0); body.update(dt, { speed: 0 }); if (worn) cloth.reset(); if (!own && !body.play?.(move, { loop: true })) continue;
    const settle = Math.round(0.7 * fps), n = settle + Math.round(seconds * fps);
    for (let i = 0; i < n; i++) {
      object.position.addScaledVector(ahead.set(0, 0, 1).applyQuaternion(object.quaternion), speed * dt); body.update(dt, { speed, ...(move === 'sit' ? { state: 'sit' } : {}) }); if (i < settle) continue; b.next(dt, speed, move);
      for (const r of rows) { if (!!r.dressed !== worn || (r.moves && !r.moves.includes(move))) continue; for (const S of r.sides === true ? ['L', 'R'] : ['']) { const v = r.measure(b, S); if (v === null || !Number.isFinite(v)) continue; const key = rules.indexOf(r) + S, at = kept.get(key) || { r, S, v: [] }; at.v.push(v); if (r.where && out(v, r.limit) > (at.by || 0)) { at.by = out(v, r.limit); at.where = r.where(b); } kept.set(key, at); } }
    }
    for (const { r, S, v, where } of kept.values()) {
      const mean = v.reduce((s, x) => s + x, 0) / v.length, sorted = [...v].sort((x, y) => out(y, r.limit) - out(x, r.limit)), value = r.keep === 'mean' ? mean : r.keep === 'middle' ? [...v].sort((x, y) => x - y)[v.length >> 1] : sorted[Math.floor(v.length * (r.spare || 0))], by = out(value, r.limit); if (table) seen.push(`${move} ${r.part}${S}: ${value.toFixed(2)} of ${r.limit.join('..')}${where ? ' ' + where : ''}`); if (by <= 0) continue;
      const num = Math.abs(value) < 10 ? Math.round(value * 100) / 100 : Math.round(value), side = S === 'L' ? 'left ' : S === 'R' ? 'right ' : '';
      faults.push({ part: r.part, side: S, move, value: num, limit: r.limit, by, frames: v.filter((x) => out(x, r.limit) > 0).length, of: v.length, where, say: `${side}${r.part}, ${own ? `at ${move === 'stand' ? 'rest' : `a ${move}`}` : `in "${move}"`}: ${r.say} (${num}${r.unit || ''}, the standard is ${r.limit.join(' to ')}${r.unit || ''}${where ? `; by the ${where}` : ''})` });
    }
  }
  body.stop?.({ fade: 0.01 }); object.position.copy(held.p); object.quaternion.copy(held.q); Object.assign(body, { cloth, fur }); cloth?.wear(true); body.update(dt, { speed: 0 }); cloth?.reset(); faults.sort((x, y) => y.by - x.by);
  return { ok: !faults.length, faults, moves: list, tried: rows.length, ...(table ? { table: seen } : {}) };
}
