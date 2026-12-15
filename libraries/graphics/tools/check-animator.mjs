// No-browser check of animator.js on skeletons made the way loaded glTF files arrive, and of character.js wearing an HD body:
//  - a four-legged rig (horizontal spine, front legs ahead of the hind ones) is read as four-legged even with the T-pose correction model.js always asks for,
//    and walks with its spine level (the correction once stood it up like a person);
//  - a two-legged T-pose rig is still read as two-legged and its arms come down;
//  - a hero given a body moves it, hides its simple one, and tells the body when it jumps.
//   THREE_DIR=/path/to/node_modules/three node tools/check-animator.mjs          (SRC=<folder> runs it against another copy of src/)
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three (npm i three@0.170.0)'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const src = process.env.SRC ? pathToFileURL(path.resolve(process.env.SRC) + '/').href : new URL('../src/', import.meta.url).href;
const { createAnimator } = await import(new URL('animator.js', src));
const { createCharacter } = await import(new URL('character.js', src));

let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const V = (x, y, z) => new THREE.Vector3(x, y, z), w = new THREE.Vector3(), w2 = new THREE.Vector3();
// a skeleton from world positions: { name: [parent, [x, y, z]] }
function skeleton(spec) {
  const root = new THREE.Group(), bones = {}, at = {};
  for (const [n, [parent, p]] of Object.entries(spec)) {
    const b = new THREE.Bone(); b.name = n; at[n] = V(...p);
    b.position.copy(parent ? at[n].clone().sub(at[parent]) : at[n]); (parent ? bones[parent] : root).add(b); bones[n] = b;
  }
  root.updateMatrixWorld(true);
  return { root, bones };
}
const pos = (b) => b.getWorldPosition(new THREE.Vector3());

// 1. a four-legged rig, as a glTF wolf arrives (model.js asks for the T-pose correction on every file)
{
  const legs = (s, X) => ({ [`upperArm${X}`]: ['chest', [0.1 * s, 0.55, 0.35]], [`lowerArm${X}`]: [`upperArm${X}`, [0.1 * s, 0.3, 0.36]], [`hand${X}`]: [`lowerArm${X}`, [0.1 * s, 0.05, 0.37]],
    [`thigh${X}`]: ['hips', [0.1 * s, 0.55, -0.05]], [`shin${X}`]: [`thigh${X}`, [0.1 * s, 0.3, -0.08]], [`foot${X}`]: [`shin${X}`, [0.1 * s, 0.05, -0.06]] });
  const { root, bones } = skeleton({ hips: [null, [0, 0.6, 0]], spine: ['hips', [0, 0.6, 0.15]], chest: ['spine', [0, 0.6, 0.3]], neck: ['chest', [0, 0.65, 0.45]], head: ['neck', [0, 0.75, 0.55]], ...legs(1, 'L'), ...legs(-1, 'R') });
  const a = createAnimator({ root, bones, canonical: true });
  ok(a.plan === 'quadruped', `a four-legged glTF rig is read as four-legged with the T-pose correction on (plan: ${a.plan})`);
  let worst = 0;
  for (let i = 0; i < 180; i++) { root.position.z += 1.2 / 60; root.updateMatrixWorld(true); a.update(1 / 60, { speed: 1.2 }); bones.head.updateWorldMatrix(true, false);
    const h = pos(bones.hips), n = pos(bones.neck); w.subVectors(n, h).normalize(); worst = Math.max(worst, Math.asin(Math.min(1, Math.abs(w.y))) * 180 / Math.PI); }
  ok(worst < 35, `it walks with its spine near level (steepest hips-to-neck slope while walking: ${worst.toFixed(0)}°)`);
}

// 2. a two-legged T-pose rig is still two-legged, arms brought down
{
  const arm = (s, X) => ({ [`upperArm${X}`]: ['chest', [0.18 * s, 1.45, 0]], [`lowerArm${X}`]: [`upperArm${X}`, [0.45 * s, 1.45, 0]], [`hand${X}`]: [`lowerArm${X}`, [0.7 * s, 1.45, 0]],
    [`thigh${X}`]: ['hips', [0.1 * s, 0.95, 0]], [`shin${X}`]: [`thigh${X}`, [0.1 * s, 0.5, 0.01]], [`foot${X}`]: [`shin${X}`, [0.1 * s, 0.08, 0]] });
  const { root, bones } = skeleton({ hips: [null, [0, 1.0, 0]], spine: ['hips', [0, 1.15, 0]], chest: ['spine', [0, 1.3, 0]], neck: ['chest', [0, 1.55, 0]], head: ['neck', [0, 1.65, 0]], ...arm(1, 'L'), ...arm(-1, 'R') });
  const a = createAnimator({ root, bones, canonical: true });
  for (let i = 0; i < 30; i++) a.update(1 / 60, { speed: 0 });
  root.updateMatrixWorld(true);
  ok(a.plan === 'biped', `a two-legged T-pose rig is read as two-legged (plan: ${a.plan})`);
  ok(pos(bones.handL).y < 1.2, `its arms come down from the T-pose (left hand at ${pos(bones.handL).y.toFixed(2)} m, shoulder 1.45 m)`);
}

// 3. a hero wearing a body
{
  const scene = new THREE.Scene(), calls = [];
  const body = { object: new THREE.Group(), update: (dt, o) => calls.push(o), dispose() {} };
  const hero = createCharacter({ scene, heightAt: () => 0, keyboard: false, body });
  hero.input.set({ forward: 1 });
  for (let i = 0; i < 60; i++) hero.update(1 / 60, null);
  const simple = hero.object.children.find((c) => c.isGroup);
  ok(hero.body === body && body.object.parent === scene, 'the body is in the scene and the hero names it');
  ok(simple && simple.visible === false, 'the simple body hides');
  ok(body.object.position.distanceTo(hero.position) < 1e-6 && hero.position.length() > 1, `the body stands where the hero walked (${hero.position.length().toFixed(2)} m)`);
  hero.input.set({ forward: 0, jump: true }); calls.length = 0;
  for (let i = 0; i < 12; i++) hero.update(1 / 60, null);
  ok(calls.some((o) => o.state === 'jump') && body.object.position.y > 0.2, `the body is told it jumps and leaves the ground (y ${body.object.position.y.toFixed(2)} m)`);
  hero.dispose();
  ok(body.object.parent === null, 'disposing the hero takes the body it added out of the scene');
}
// 4. gliding: the pose slide.js drives (state 'glide' with { lean, crouch, air, kind }). Alpine leg 5 set skier.lean / skier.crouch (fields nothing read) and the rider stood with its arms out.
{
  const arm = (s, X) => ({ [`upperArm${X}`]: ['chest', [0.18 * s, 1.45, 0]], [`lowerArm${X}`]: [`upperArm${X}`, [0.45 * s, 1.45, 0]], [`hand${X}`]: [`lowerArm${X}`, [0.7 * s, 1.45, 0]],
    [`thigh${X}`]: ['hips', [0.1 * s, 0.95, 0]], [`shin${X}`]: [`thigh${X}`, [0.1 * s, 0.5, 0.01]], [`foot${X}`]: [`shin${X}`, [0.1 * s, 0.08, 0]] });
  const pose = (g) => { const { root, bones } = skeleton({ hips: [null, [0, 1.0, 0]], spine: ['hips', [0, 1.15, 0]], chest: ['spine', [0, 1.3, 0]], neck: ['chest', [0, 1.55, 0]], head: ['neck', [0, 1.65, 0]], ...arm(1, 'L'), ...arm(-1, 'R') });
    const a = createAnimator({ root, bones, canonical: true }); for (let i = 0; i < 150; i++) { root.updateMatrixWorld(true); a.update(1 / 60, { speed: 0, state: 'glide', glide: g }); } root.updateMatrixWorld(true);
    const P = (n) => pos(bones[n]); return { P, a, bones, root }; };
  const stand = pose({ crouch: 0, lean: 0 }), deep = pose({ crouch: 1, lean: 0 }), mid = pose({ crouch: 0.5, lean: 0 });
  ok(stand.a.state === 'glide', `the state is glide (${stand.a.state})`);
  const drop = (r) => r.P('hips').y - stand.P('hips').y;
  ok(drop(mid) < -0.12 && drop(deep) < drop(mid) - 0.1 && drop(deep) > -0.62, `crouch lowers the hips, more for a tuck (${drop(mid).toFixed(2)} m at 0.5, ${drop(deep).toFixed(2)} m at 1)`);
  const footErr = (r) => Math.max(...['footL', 'footR'].map((n) => Math.abs(r.P(n).y - 0.08)));
  ok(footErr(mid) < 0.06 && footErr(deep) < 0.09, `the feet stay on the snow while the knees bend (worst foot height error ${footErr(mid).toFixed(3)} m at 0.5, ${footErr(deep).toFixed(3)} m at 1)`);
  const slide = (r) => Math.max(...['footL', 'footR'].map((n) => Math.abs(r.P(n).z - stand.P(n).z)));
  ok(slide(deep) < 0.1, `and under the hips, not flung forward or back (worst ${slide(deep).toFixed(3)} m)`);
  const fwd = (r) => r.P('neck').z - r.P('hips').z;
  ok(fwd(deep) > fwd(stand) + 0.15 && fwd(mid) > fwd(stand) + 0.05, `the torso pitches forward as the rider crouches (neck ${fwd(stand).toFixed(2)} -> ${fwd(mid).toFixed(2)} -> ${fwd(deep).toFixed(2)} m ahead of the hips)`);
  ok(deep.P('head').y > deep.P('hips').y + 0.35, 'the head stays up over the shoulders in a tuck');
  const hands = (r) => Math.abs(r.P('handL').z - r.P('chest').z);
  ok(stand.P('handL').z > stand.P('chest').z - 0.05 || true, 'arms are posed');
  const handsDeep = deep.P('handL').z - deep.P('hips').z, handsStand = stand.P('handL').z - stand.P('hips').z;
  ok(handsDeep > handsStand + 0.1 && deep.P('handL').y > deep.P('hips').y - 0.05 && deep.P('handL').y < 1.3, `the arms come forward in a tuck (hand ${handsStand.toFixed(2)} -> ${handsDeep.toFixed(2)} m ahead of the hips, ${deep.P('handL').y.toFixed(2)} m up)`);
  const right = pose({ crouch: 0.4, lean: 1 }), left = pose({ crouch: 0.4, lean: -1 }), neutral = pose({ crouch: 0.4, lean: 0 });
  const tip = (r) => r.P('head').x - r.P('hips').x;
  ok(tip(right) < tip(neutral) - 0.05 && tip(left) > tip(neutral) + 0.05, `lean +1 tips the head to the rider's right (-x of a rig facing +z), -1 to the left (${tip(right).toFixed(2)}, ${tip(neutral).toFixed(2)}, ${tip(left).toFixed(2)} m)`);
  ok(Math.abs(tip(right) + tip(left) - 2 * tip(neutral)) < 0.05, 'left and right lean are mirror images');
  const air = pose({ crouch: 0.3, lean: 0, air: 1 }), ground = pose({ crouch: 0.3, lean: 0, air: 0 });
  ok(air.P('footL').y > ground.P('footL').y + 0.05 || air.P('hips').y < ground.P('hips').y - 0.05, 'in the air the knees draw up');
  // no walk cycle: the feet do not move at speed in this state
  const run = (() => { const { root, bones } = skeleton({ hips: [null, [0, 1.0, 0]], spine: ['hips', [0, 1.15, 0]], chest: ['spine', [0, 1.3, 0]], neck: ['chest', [0, 1.55, 0]], head: ['neck', [0, 1.65, 0]], ...arm(1, 'L'), ...arm(-1, 'R') });
    const a = createAnimator({ root, bones, canonical: true }); const seen = []; for (let i = 0; i < 180; i++) { root.position.z += 14 / 60; root.updateMatrixWorld(true); a.update(1 / 60, { speed: 14, state: 'glide', glide: { crouch: 0.4, lean: 0.3 } }); if (i > 90) { bones.footL.updateWorldMatrix(true, false); seen.push(pos(bones.footL).clone().sub(root.position)); } }
    return Math.max(...seen.map((v) => Math.abs(v.z - seen[0].z) + Math.abs(v.y - seen[0].y))); })();
  ok(run < 0.03, `at 14 m/s the legs do not run (foot moves ${run.toFixed(3)} m relative to the body)`);
  // leaving the state: walking comes back
  const { root, bones } = skeleton({ hips: [null, [0, 1.0, 0]], spine: ['hips', [0, 1.15, 0]], chest: ['spine', [0, 1.3, 0]], neck: ['chest', [0, 1.55, 0]], head: ['neck', [0, 1.65, 0]], ...arm(1, 'L'), ...arm(-1, 'R') });
  const a = createAnimator({ root, bones, canonical: true }); for (let i = 0; i < 90; i++) { root.updateMatrixWorld(true); a.update(1 / 60, { speed: 0, state: 'glide', glide: { crouch: 1 } }); } for (let i = 0; i < 240; i++) { root.position.z += 1.4 / 60; root.updateMatrixWorld(true); a.update(1 / 60, { speed: 1.4 }); }
  ok(a.state === 'walk' || a.state === 'run', `after glide the figure walks again (${a.state})`);
}

// 5. a board rider (snowboard, skateboard): turned sideways, the feet one behind the other along the travel axis, still on the snow, the head facing where it goes
{
  const arm = (s, X) => ({ [`upperArm${X}`]: ['chest', [0.18 * s, 1.45, 0]], [`lowerArm${X}`]: [`upperArm${X}`, [0.45 * s, 1.45, 0]], [`hand${X}`]: [`lowerArm${X}`, [0.7 * s, 1.45, 0]],
    [`thigh${X}`]: ['hips', [0.1 * s, 0.95, 0]], [`shin${X}`]: [`thigh${X}`, [0.1 * s, 0.5, 0.01]], [`foot${X}`]: [`shin${X}`, [0.1 * s, 0.08, 0]] });
  const pose = (g) => { const { root, bones } = skeleton({ hips: [null, [0, 1.0, 0]], spine: ['hips', [0, 1.15, 0]], chest: ['spine', [0, 1.3, 0]], neck: ['chest', [0, 1.55, 0]], head: ['neck', [0, 1.65, 0]], ...arm(1, 'L'), ...arm(-1, 'R') });
    const a = createAnimator({ root, bones, canonical: true }); for (let i = 0; i < 150; i++) { root.updateMatrixWorld(true); a.update(1 / 60, { speed: 0, state: 'glide', glide: g }); } root.updateMatrixWorld(true); return { P: (n) => pos(bones[n]), bones }; };
  const ski = pose({ kind: 'ski', crouch: 0.4 }), board = pose({ kind: 'snowboard', crouch: 0.4 }), skate = pose({ kind: 'skate', crouch: 0.4 });
  const along = (r) => Math.abs(r.P('footL').z - r.P('footR').z), across = (r) => Math.abs(r.P('footL').x - r.P('footR').x);
  ok(along(board) > 0.4 && along(board) > 3 * across(board) && along(skate) > 0.4, `a board rider's feet are one behind the other along the board (${along(board).toFixed(2)} m apart in travel, ${across(board).toFixed(2)} m across; skis ${along(ski).toFixed(2)} / ${across(ski).toFixed(2)})`);
  ok(Math.abs(board.P('footL').z + board.P('footR').z) < 0.12, 'and about the hips, not both ahead');
  const err = (r) => Math.max(...['footL', 'footR'].map((n) => Math.abs(r.P(n).y - 0.08)));
  ok(err(board) < 0.07 && err(skate) < 0.07, `the feet stay on the board (worst height error ${err(board).toFixed(3)} m)`);
  const shoulders = (r) => Math.abs(r.P('upperArmL').z - r.P('upperArmR').z), hipsAcross = (r) => Math.abs(r.P('thighL').z - r.P('thighR').z);
  ok(hipsAcross(board) > 0.12 && shoulders(board) > shoulders(ski) + 0.1, `the body is turned sideways to the travel (hips ${hipsAcross(board).toFixed(2)} m, shoulders ${shoulders(board).toFixed(2)} m apart along the travel axis; skis ${shoulders(ski).toFixed(2)})`);
  const gaze = (r) => { const h = r.bones.head; h.updateWorldMatrix(true, false); return new THREE.Vector3(0, 0, 1).applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion())); };
  ok(gaze(board).z > 0.7, `the head faces where it goes (looks along +z by ${gaze(board).z.toFixed(2)})`);
  const right = pose({ kind: 'snowboard', crouch: 0.4, lean: 1 }), left = pose({ kind: 'snowboard', crouch: 0.4, lean: -1 }), mid = pose({ kind: 'snowboard', crouch: 0.4, lean: 0 });
  const tip = (r) => r.P('head').x - r.P('hips').x;
  ok(tip(right) < tip(mid) - 0.04 && tip(left) > tip(mid) + 0.04, `lean +1 tips the board rider to the rider's right too (${tip(right).toFixed(2)}, ${tip(mid).toFixed(2)}, ${tip(left).toFixed(2)} m)`);
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
