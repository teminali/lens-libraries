// Check of sequence.js's spring arm (blocked option): no shot of any kind looks through what is solid; with nothing in the way the shot is untouched.
//   THREE_DIR=/path/to/node_modules/three node tools/check-sequence.mjs
// Wukong island film (2026-12-15): the follow camera trailed into the hill behind the figure leaving the cave (the film's check had tested fixed shots only).
import { registerHooks } from 'node:module'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const { createSequence } = await import(pathToFileURL(path.join(root, 'src/sequence.js')).href);
let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };

// a wall at z = -3 (from x -20 to 20, 10 m high) and ground at y = 0; the subject walks along x at z = 0, 1 m up
const solid = (p) => p.y < 0 || (p.z < -3 && p.z > -5 && Math.abs(p.x) < 20 && p.y < 10);
const subject = (t) => new THREE.Vector3(t - 5, 1, 0);
const shots = [
  { at: 0, type: 'track', offset: [0, 2, -8], target: subject, lag: 0 },              // a chase from behind the wall
  { at: 2, type: 'orbit', target: [0, 1, 0], radius: 8, height: 1, sweep: Math.PI },    // an orbit through the wall's side
  { at: 4, type: 'static', position: [0, -3, 6], target: [0, 1, 0] },                  // a fixed place under the ground
  { at: 6, type: 'static', position: [0, 3, 8], target: [0, 1, 0] },                   // clear: untouched
];
const run = (blocked) => { const seq = createSequence({ shots, duration: 8, overlay: false, autoplay: false, blocked }), cam = new THREE.PerspectiveCamera(); const out = [];
  for (let t = 0.1; t < 8; t += 0.2) { seq.seek(t); seq.update(0, cam); const look = t < 2 ? subject(t) : new THREE.Vector3(0, 1, 0); let hit = false;
    for (let i = 1; i < 40; i++) if (solid(look.clone().lerp(cam.position, i / 40))) hit = true; out.push({ t, hit, pos: cam.position.clone() }); }
  return out; };
const bare = run(null), armed = run(solid);
ok(bare.filter((f) => f.hit).length > 5, `the test is real: without blocked, ${bare.filter((f) => f.hit).length} of ${bare.length} moments look through the wall or ground`);
ok(armed.every((f) => !f.hit), `with blocked: every moment sees its subject (${armed.filter((f) => f.hit).length} blocked)`);
const clear = armed.filter((f) => f.t > 6.05), clear0 = bare.filter((f) => f.t > 6.05);
ok(clear.every((f, i) => f.pos.distanceTo(clear0[i].pos) < 1e-6), 'a clear shot is not moved');
ok(armed.filter((f) => f.t < 2).every((f) => f.pos.distanceTo(subject(f.t)) >= 0.8), 'the arm never comes nearer than 0.8 m');
// a blend between two clear places whose way between crosses a pillar
const pillar = (p) => p.y < 0 || (Math.abs(p.x) < 1 && p.z > 3 && p.z < 5 && p.y < 10);
const bshots = [{ at: 0, type: 'static', position: [-6, 2, 4], target: [0, 1, 0] }, { at: 1, blend: 2, type: 'static', position: [6, 2, 4], target: [0, 1, 0] }];
const brun = (blocked) => { const seq = createSequence({ shots: bshots, duration: 4, overlay: false, autoplay: false, blocked }), cam = new THREE.PerspectiveCamera(); let n = 0;
  for (let t = 0.05; t < 4; t += 0.1) { seq.seek(t); seq.update(0, cam); let hit = false; for (let i = 1; i < 40; i++) if (pillar(new THREE.Vector3(0, 1, 0).lerp(cam.position, i / 40))) hit = true; if (hit) n++; }
  return n; };
const b0 = brun(null), b1 = brun(pillar);
ok(b0 > 0 && b1 === 0, `a blend between two clear places: ${b0} moments through the pillar without blocked, ${b1} with it`);
process.exit(fails ? 1 : 0);
