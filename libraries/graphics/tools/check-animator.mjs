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
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
