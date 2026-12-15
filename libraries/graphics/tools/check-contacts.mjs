/**
 * Physics integrity check (docs/3d/CHARTER.md, phase 0): things that should not pass into things must not, unless designed to.
 * Drives the real movers headless into walls and corners and measures, for every drawn frame:
 *   through   the mover ended on the far side of a wall it was driven into (tunnelling)
 *   pen       the deepest overlap of the mover's body with a solid on any frame, in cm (what a player would see sink in)
 *   pop       the largest one-frame move divided by the most the mover could legally move in that frame (> 1.5: it jumped)
 * Movers: the lens hero (character.js over collide.js: push-out after the move), the lens vehicle (vehicle.js over collide.js), the Rapier
 * character controller (physics.js: a swept shape cast), and fast Rapier balls with and without CCD.
 * Frame times: 1/60 (smooth), 1/20 and 1/10 (a lag spike; movers cap dt at 0.1).
 *
 *   THREE_DIR=<three@0.170 folder> RAPIER_DIR=<folder holding @dimforge/rapier3d-compat@0.14.0> node tools/check-contacts.mjs [--json]
 * The bar: through 0 everywhere; pen <= 2 cm; pop <= 1.5. Rows marked expected (an opt-out such as ccd: false) must show what they opt into.
 * Any miss exits 1, with the table.
 */
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.env.THREE_DIR, rdir = process.env.RAPIER_DIR;
if (!dir) { console.error('set THREE_DIR to a folder holding three (npm i three@0.170.0)'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  if (spec === '@dimforge/rapier3d-compat' && rdir) return { url: pathToFileURL(path.join(rdir, 'node_modules/@dimforge/rapier3d-compat/rapier.es.js')).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const { createCollisionWorld } = await import('../src/collide.js');
const { createCharacter } = await import('../src/character.js');
const { createVehicle } = await import('../src/vehicle.js');

const BAR = { pen: 2, pop: 1.5 };
const DTS = [1 / 60, 1 / 20, 1 / 10];
const ground = () => 0;
const rows = [];

// walls: { cx, cz, hx, hz, rot } boxes turned about Y; signed distance of a point (x, z) to one, in its frame
const local = (w, x, z) => { const c = Math.cos(w.rot), s = Math.sin(w.rot), dx = x - w.cx, dz = z - w.cz; return [dx * c - dz * s, dx * s + dz * c]; }; // three's Y rotation, undone
const sdf = (w, x, z) => {
  const [lx, lz] = local(w, x, z), qx = Math.abs(lx) - w.hx, qz = Math.abs(lz) - w.hz;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
};
// a straight wall across +Z at z = 6 of thickness t; a V corner opening toward the mover with its apex at z = 6
const straight = (t) => [{ cx: 0, cz: 6 + t / 2, hx: 8, hz: t / 2, rot: 0 }];
const corner = (deg, t = 0.2) => { const a = (deg / 2) * Math.PI / 180, L = 4; return [-1, 1].map((sd) => ({ cx: sd * Math.sin(a) * L / 2, cz: 6 - Math.cos(a) * L / 2, hx: t / 2, hz: L / 2, rot: -sd * a })); }; // a V opening toward the mover, apex at z = 6: arms (0,6) -> (+-sin a * L, 6 - cos a * L)

function track(name, mover, dt, walls, R, vmax, frames, step, read, expect = null) {
  const pos = () => { const v = read(); return new THREE.Vector3(v.x, v.y, v.z); };
  let pen = 0, pop = 0, through = 0; const p0 = pos().clone(); let prev = p0.clone();
  const across = (w, p) => { const l = local(w, p.x, p.z); return w.hx < w.hz ? l[0] : l[1]; }, side0 = walls.map((w) => Math.sign(across(w, p0)));  // which face of each wall the mover starts on
  for (let i = 0; i < frames; i++) {
    step(dt); const p = pos();
    for (const w of walls) pen = Math.max(pen, R - sdf(w, p.x, p.z));
    pop = Math.max(pop, Math.hypot(p.x - prev.x, p.z - prev.z) / (vmax * dt)); prev = p.clone();
  }
  const p = pos();
  walls.forEach((w, k) => { const l = local(w, p.x, p.z), thinX = w.hx < w.hz; if (Math.sign(thinX ? l[0] : l[1]) !== side0[k] && Math.abs(thinX ? l[1] : l[0]) <= (thinX ? w.hz : w.hx)) through = 1; }); // ended behind a wall (across its thin axis), within its length
  rows.push({ mover, case: name, fps: Math.round(1 / dt), through, pen: +(Math.max(0, pen) * 100).toFixed(1), pop: +pop.toFixed(2), expect });
}

function lensWorld(walls) {
  const world = createCollisionWorld({ heightAt: ground });
  for (const w of walls) world.add({ type: 'box', size: [w.hx * 2, 3, w.hz * 2], position: [w.cx, 1.5, w.cz], rotation: w.rot });
  return world;
}

// ---- the lens hero over collide.js ----
const CASES = [['wall 1 m', straight(1)], ['wall 20 cm', straight(0.2)], ['wall 5 cm', straight(0.05)], ['corner 90°', corner(90)], ['corner 30°', corner(30)]];
for (const [name, walls] of CASES) for (const dt of DTS) {
  const scene = new THREE.Scene();
  const hero = createCharacter({ scene, heightAt: ground, position: [0, 0, 0], keyboard: false, body: 'simple', world: lensWorld(walls) });
  hero.input.set({ forward: 1, run: true, sprint: true });
  track(name, 'lens hero', dt, walls, 0.32, 10.5, Math.round(3 / dt), (h) => hero.update(h), () => hero.position);
}

// ---- animals over collide.js: a galloping deer (no brain, driven) into walls and corners; the shell hands every mover the one world ----
const { createAnimal } = await import('../src/animals.js');
for (const [name, walls] of [CASES[1], CASES[2], CASES[3]]) for (const dt of DTS) {
  const scene = new THREE.Scene(), world = lensWorld(walls);
  const deer = createAnimal({ scene, species: 'deer', position: [0, 0, 0], heightAt: ground, brain: false, world, detail: 'low' });
  deer.drive(12, 0);
  const nose = () => new THREE.Vector3(Math.sin(deer.heading), 0, Math.cos(deer.heading)).multiplyScalar(deer.length * 0.32).add(deer.object.position);
  track(name, 'lens deer', dt, walls, deer.collider.r, 14, Math.round(3 / dt), (h) => deer.update(h), nose);
}
// bodies against bodies: a deer runs into a standing hero, a hero runs into a standing deer; both are in the world, neither may pass into the other
for (const dt of DTS) {
  const scene = new THREE.Scene(), world = lensWorld([]);
  const hero = createCharacter({ scene, heightAt: ground, position: [0, 0, 6], keyboard: false, body: 'simple', world });
  const deer = createAnimal({ scene, species: 'deer', position: [0, 0, 0], heightAt: ground, brain: false, world, detail: 'low' }); deer.drive(12, 0);
  let pen = 0, through = 0;
  for (let i = 0, n = Math.round(3 / dt); i < n; i++) {
    deer.update(dt); hero.update(dt);
    const c = deer.collider, ax = c.a.x, az = c.a.z, bx = c.b.x - ax, bz = c.b.z - az, L2 = bx * bx + bz * bz || 1;
    const t = Math.max(0, Math.min(1, ((hero.position.x - ax) * bx + (hero.position.z - az) * bz) / L2));
    pen = Math.max(pen, c.r + 0.32 - Math.hypot(hero.position.x - ax - bx * t, hero.position.z - az - bz * t));
  }
  if (deer.object.position.z > hero.position.z) through = 1;
  rows.push({ mover: 'lens deer', case: 'into a hero', fps: Math.round(1 / dt), through, pen: +(Math.max(0, pen) * 100).toFixed(1), pop: 0 });
}
for (const dt of DTS) {
  const scene = new THREE.Scene(), world = lensWorld([]);
  const deer = createAnimal({ scene, species: 'deer', position: [0, 0, 6], heightAt: ground, brain: false, world, detail: 'low' }); deer.object.rotation.y = deer.heading = Math.PI / 2; deer.drive(0, 0);
  const hero = createCharacter({ scene, heightAt: ground, position: [0, 0, 0], keyboard: false, body: 'simple', world }); hero.input.set({ forward: 1, run: true, sprint: true });
  let pen = 0;
  for (let i = 0, n = Math.round(3 / dt); i < n; i++) {
    deer.update(dt); hero.update(dt);
    const c = deer.collider, ax = c.a.x, az = c.a.z, bx = c.b.x - ax, bz = c.b.z - az, L2 = bx * bx + bz * bz || 1;
    const t = Math.max(0, Math.min(1, ((hero.position.x - ax) * bx + (hero.position.z - az) * bz) / L2));
    pen = Math.max(pen, c.r + 0.32 - Math.hypot(hero.position.x - ax - bx * t, hero.position.z - az - bz * t));
  }
  rows.push({ mover: 'lens hero', case: 'into a deer', fps: Math.round(1 / dt), through: hero.position.z > deer.object.position.z + 0.5 ? 1 : 0, pen: +(Math.max(0, pen) * 100).toFixed(1), pop: 0 });
}

// ---- nav agents (crowds, NPCs) over collide.js: heading for a target behind a wall or a corner, and into a standing hero ----
const { createAgents } = await import('../src/nav.js');
for (const [name, walls] of [CASES[2], CASES[3]]) for (const dt of DTS) {
  const world = lensWorld(walls), crowd = createAgents({ world, maxSpeed: 6 });
  const ag = crowd.add({ x: 0, y: 0, target: { x: 0, y: 12 } });
  track(name, 'lens agent', dt, walls, ag.radius, 6.5, Math.round(4 / dt), (h) => crowd.step(h), () => ({ x: ag.x, y: 0, z: ag.y }));
}
for (const dt of DTS) {
  const scene = new THREE.Scene(), world = lensWorld([]), crowd = createAgents({ world, maxSpeed: 6 });
  const hero = createCharacter({ scene, heightAt: ground, position: [0, 0, 6], keyboard: false, body: 'simple', world });
  const ag = crowd.add({ x: 0, y: 0, target: { x: 0, y: 12 } });
  let pen = 0;
  for (let i = 0, n = Math.round(4 / dt); i < n; i++) { crowd.step(dt); hero.update(dt); pen = Math.max(pen, ag.radius + 0.32 - Math.hypot(ag.x - hero.position.x, ag.y - hero.position.z)); }
  rows.push({ mover: 'lens agent', case: 'into a hero', fps: Math.round(1 / dt), through: ag.y > hero.position.z && Math.abs(ag.x - hero.position.x) < 0.3 ? 1 : 0, pen: +(Math.max(0, pen) * 100).toFixed(1), pop: 0 });
}

// ---- the lens vehicle over collide.js (straight walls; maxSpeed 34 m/s) ----
for (const [name, walls] of CASES.slice(0, 3)) for (const dt of DTS) {
  const shifted = walls.map((w) => ({ ...w, cz: w.cz + 40 }));
  const scene = new THREE.Scene();
  const car = createVehicle({ scene, heightAt: ground, kind: 'jeep', position: [0, 0, 0], keyboard: false, world: lensWorld(shifted) });
  car.input.set({ forward: 1 });
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(car.quaternion);
  if (facing.z < 0.9) { console.error(`the jeep faces ${facing.toArray().map((v) => v.toFixed(2))}, expected +Z`); process.exit(2); }
  // the jeep's body is circles of radius 1.11 m along its length: measure its front circle
  const front = () => new THREE.Vector3(0, 0, 0.8 * 1.25).applyQuaternion(car.quaternion).add(car.position);
  track(name, 'lens jeep', dt, shifted, 1.11, 36, Math.round(6 / dt), (h) => car.update(h), front);
}

// ---- Rapier: the character controller (swept) and fast balls ----
if (rdir) {
  const RAPIER = (await import('@dimforge/rapier3d-compat')).default; await RAPIER.init();
  const { createPhysics } = await import('../src/physics.js');
  const build = async (walls) => {
    const scene = new THREE.Scene();
    const physics = await createPhysics({ scene, RAPIER, fixedStep: 1 / 60 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(200, 1, 200)); floor.position.y = -0.5; scene.add(floor); physics.add(floor, { type: 'fixed' });
    for (const w of walls) { const m = new THREE.Mesh(new THREE.BoxGeometry(w.hx * 2, 3, w.hz * 2)); m.position.set(w.cx, 1.5, w.cz); m.rotation.y = w.rot; scene.add(m); m.updateMatrixWorld(); physics.add(m, { type: 'fixed' }); }
    return { scene, physics };
  };
  // which way does "forward" go with no camera? probe it, then aim every case down that way
  const probe = await build([]); const pc = probe.physics.character({ preset: 'platformer3d', position: [0, 0, 0], object: null });
  pc.set({ move: { x: 0, y: 1 }, sprint: true }); for (let i = 0; i < 30; i++) probe.physics.step(1 / 60);
  const fwd = new THREE.Vector3(pc.feet.x, 0, pc.feet.z).normalize(), yaw = Math.atan2(fwd.x, fwd.z);
  const turn = (walls) => walls.map((w) => { const c = Math.cos(yaw), s = Math.sin(yaw); return { ...w, cx: w.cx * c + w.cz * s, cz: -w.cx * s + w.cz * c, rot: w.rot + yaw }; });
  for (const [name, walls0] of CASES) for (const dt of DTS) {
    const walls = turn(walls0); const { physics } = await build(walls);
    const c = physics.character({ preset: 'platformer3d', position: [0, 0, 0], object: null, radius: 0.32 });
    c.set({ move: { x: 0, y: 1 }, sprint: true });
    track(name, 'rapier kcc', dt, walls, 0.32, 12, Math.round(3 / dt), (h) => physics.step(h), () => c.feet);
  }
  // fast balls (r 10 cm, 80 m/s) at a 5 cm wall
  for (const ccd of [false, true]) for (const dt of DTS) {
    const walls = [{ cx: 0, cz: 6.025, hx: 8, hz: 0.025, rot: 0 }]; const { scene, physics } = await build(walls);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.1)); ball.position.set(0, 1.5, 0); scene.add(ball);
    const e = physics.add(ball, ccd ? { type: 'dynamic' } : { type: 'dynamic', ccd: false }); e.body.setGravityScale(0, true); e.body.setLinvel({ x: 0, y: 0, z: 80 }, true);
    track(ccd ? 'ball 80 m/s' : 'ball, ccd: false', 'rapier body', dt, walls, 0.1, 81, Math.round(1 / dt), (h) => physics.step(h), () => e.body.translation(), ccd ? null : 'through');
  }
} else console.log('(RAPIER_DIR not set: the Rapier rows are skipped)');

const miss = (r) => r.expect === 'through' ? !r.through : (r.through || r.pen > BAR.pen || r.pop > BAR.pop);   // an opt-out that stops passing through is a miss too
if (process.argv.includes('--json')) console.log(JSON.stringify({ bar: BAR, rows }, null, 1));
else {
  console.log('mover        case               fps  through  pen cm   pop   verdict');
  for (const r of rows) console.log(`${r.mover.padEnd(12)} ${r.case.padEnd(18)} ${String(r.fps).padStart(3)}  ${String(r.through).padStart(7)}  ${String(r.pen).padStart(6)}  ${String(r.pop).padStart(5)}   ${miss(r) ? 'MISS' : r.expect ? `ok (expected: ${r.expect})` : 'ok'}`);
}
const misses = rows.filter(miss).length;
console.log(`\n${rows.length - misses}/${rows.length} cases meet the bar (through 0, pen <= ${BAR.pen} cm, pop <= ${BAR.pop})`);
process.exit(misses ? 1 : 0);
