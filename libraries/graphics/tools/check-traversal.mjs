/**
 * Headless runtime verification for lens-graphics/traversal.js:
 * trajectory prediction, turn banking lean, one-hand vault, ledge mantle, mid-air leap, and Verlet spring chain.
 */
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.env.THREE_DIR;
if (!dir) { console.error('set THREE_DIR to a folder holding three (npm i three@0.170.0)'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const { createCharacter } = await import('../src/character.js');
const { createTraversal, createSpringChain } = await import('../src/traversal.js');
const { retargetClip } = await import('../src/model.js');

const ok = (name, cond, info = '') => {
  if (!cond) { console.error(`FAIL ${name}: ${info}`); process.exit(1); }
  console.log(`ok   ${name}${info ? ': ' + info : ''}`);
};

const scene = new THREE.Scene();

// Mock character with standard humanoid rig bones
const mkBone = (name, y = 0) => { const b = new THREE.Bone(); b.name = name; b.position.set(0, y, 0); return b; };
const hips = mkBone('hips', 0.95);
const spine = mkBone('spine', 0.18); hips.add(spine);
const chest = mkBone('chest', 0.22); spine.add(chest);
const head = mkBone('head', 0.28); chest.add(head);
const thighL = mkBone('thighL', -0.05); hips.add(thighL);
const shinL = mkBone('shinL', -0.42); thighL.add(shinL);
const thighR = mkBone('thighR', -0.05); hips.add(thighR);
const shinR = mkBone('shinR', -0.42); thighR.add(shinR);
const upperArmL = mkBone('upperArmL', 0.16); chest.add(upperArmL);
const lowerArmL = mkBone('lowerArmL', -0.28); upperArmL.add(lowerArmL);
const upperArmR = mkBone('upperArmR', 0.16); chest.add(upperArmR);
const lowerArmR = mkBone('lowerArmR', -0.28); upperArmR.add(lowerArmR);
const rigRoot = new THREE.Group(); rigRoot.add(hips);
scene.add(rigRoot);

const hero = {
  object: new THREE.Group(),
  position: new THREE.Vector3(0, 0, 0),
  velocity: new THREE.Vector3(0, 0, 0),
  heading: 0,
  speed: 0,
  state: 'idle',
  grounded: true,
  impact: 0,
  vehicle: null,
  input: { jump: false },
  body: { object: rigRoot, bones: { hips, spine, chest, head, thighL, shinL, thighR, shinR, upperArmL, lowerArmL, upperArmR, lowerArmR } },
};
scene.add(hero.object);

const vaultBlock = new THREE.Box3(new THREE.Vector3(-1.5, 0, 0.7), new THREE.Vector3(1.5, 1.0, 1.4));
const highLedge = new THREE.Box3(new THREE.Vector3(4.0, 0, 0.7), new THREE.Vector3(7.0, 1.85, 3.8));
const trav = createTraversal({ scene, hero, obstacles: [vaultBlock, highLedge], debugTrajectory: true });

// 1. Trajectory prediction & dynamic turn banking
hero.speed = 6.5;
hero.grounded = true;
hero.velocity.set(0, 0, 6.5);
for (let i = 0; i < 15; i++) {
  hero.heading += 0.08;
  hero.velocity.set(Math.sin(hero.heading) * 6.5, 0, Math.cos(hero.heading) * 6.5);
  trav.update(1 / 60);
}
ok('dynamic turn banking leans smoothly into turn', Math.abs(trav.bankAngle) > 0.08 && Number.isFinite(trav.bankAngle), `bankAngle=${trav.bankAngle.toFixed(3)}`);
ok('future trajectory curve stays finite ahead of hero', trav.trajectory.length === 10 && trav.trajectory.every((v) => Number.isFinite(v.x) && Number.isFinite(v.z)));

// 2. Automatic one-hand parkour vault over waist-high block
hero.position.set(0, 0, 0);
hero.heading = 0;
hero.velocity.set(0, 0, 5);
const startedVault = trav.tryTraverse();
ok('vault triggers cleanly in front of 1.0 m block', startedVault && trav.state === 'vault', `state=${trav.state}`);
let peakY = 0;
for (let i = 0; i < 45; i++) { trav.update(1 / 60); peakY = Math.max(peakY, hero.position.y); }
ok('vault clears block top and lands past obstacle', peakY > 1.05 && hero.position.z > 1.5 && trav.state === 'locomotion', `peakY=${peakY.toFixed(2)}, endZ=${hero.position.z.toFixed(2)}`);

// 3. Automatic mantle onto chest-high ledge (1.85 m)
hero.position.set(5.5, 0, 0);
hero.heading = 0;
hero.velocity.set(0, 0, 4);
const startedMantle = trav.tryTraverse();
ok('mantle triggers cleanly in front of 1.85 m ledge', startedMantle && trav.state === 'mantle', `state=${trav.state}`);
for (let i = 0; i < 65; i++) trav.update(1 / 60);
ok('mantle climbs onto top of ledge', Math.abs(hero.position.y - 1.85) < 0.05 && trav.state === 'locomotion', `endY=${hero.position.y.toFixed(2)}`);

// 4. Verlet spring-bone secondary physics (coat/braid chain)
const chain = [mkBone('c0', 0), mkBone('c1', -0.25), mkBone('c2', -0.25), mkBone('c3', -0.25)];
chain[0].add(chain[1]); chain[1].add(chain[2]); chain[2].add(chain[3]);
const chainRoot = new THREE.Group(); chainRoot.add(chain[0]); scene.add(chainRoot);
const spring = createSpringChain(chain, { wind: new THREE.Vector3(4, 0, 1) });
for (let i = 0; i < 30; i++) spring.update(1 / 60);
const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
chain[0].getWorldPosition(p0); chain[1].getWorldPosition(p1);
ok('spring chain remains finite and preserves link length', Number.isFinite(p1.x) && Math.abs(p0.distanceTo(p1) - 0.25) < 0.02, `dist=${p0.distanceTo(p1).toFixed(3)}`);

// 5. Real createCharacter + createTraversal: obstacles become solid colliders and un-sink spawn onto decks
{
  const s2 = new THREE.Scene();
  const hAt = () => 10;
  const startDeck = new THREE.Box3(new THREE.Vector3(-3, 9.6, -3), new THREE.Vector3(3, 10.8, 3));
  const blockWall = new THREE.Box3(new THREE.Vector3(-2, 10.8, 4.5), new THREE.Vector3(2, 12.6, 5.5));
  const realHero = createCharacter({ scene: s2, heightAt: hAt, position: [0, 10, 0], keyboard: false, body: 'simple' });
  const t2 = createTraversal({ scene: s2, hero: realHero, obstacles: [startDeck, blockWall] });
  ok('traversal snaps sunk character spawn onto deck top', Math.abs(realHero.position.y - 10.8) < 1e-4, `y=${realHero.position.y.toFixed(3)}`);
  realHero.input.set({ forward: 1, run: true });
  for (let i = 0; i < 90; i++) { realHero.update(1 / 60); t2.update(1 / 60); }
  ok('traversal obstacles block character horizontally without pass-through', realHero.position.z < 4.55 && realHero.position.z > 3.5, `z=${realHero.position.z.toFixed(2)}`);
}

// 6. retargetClip hips.position scaling is invariant to mountain world elevation (e.g. y = 250 m)
{
  const mkRig = (yOffset) => {
    const root = new THREE.Group(); root.position.set(0, yOffset, 0);
    const hips = mkBone('hips', 0.95), spine = mkBone('spine', 0.2), head = mkBone('head', 0.45);
    const upperArmL = mkBone('upperArmL', 0.15); upperArmL.position.x = 0.2;
    const upperArmR = mkBone('upperArmR', 0.15); upperArmR.position.x = -0.2;
    const footL = mkBone('footL', -0.9);
    hips.add(spine, footL); spine.add(head, upperArmL, upperArmR); root.add(hips);
    root.updateMatrixWorld(true);
    return { root, bones: { hips, spine, head, upperArmL, upperArmR, footL } };
  };
  const src = mkRig(0), dst = mkRig(250);
  const clip = new THREE.AnimationClip('Idle', 1, [new THREE.VectorKeyframeTrack('hips.position', [0, 0.5, 1], [0, 0.95, 0, 0, 0.98, 0, 0, 0.95, 0])]);
  const out = retargetClip(clip, src.bones, dst.bones);
  const tr = out.tracks.find((t) => t.name === 'hips.position');
  const deltaY = tr ? tr.values[4] - tr.values[1] : 99;
  ok('retargetClip preserves hip bob at high mountain elevation (y=250 m)', Math.abs(deltaY - 0.03) < 0.005, `deltaY=${deltaY.toFixed(4)}`);
}

trav.dispose();
console.log('\nall passed');
