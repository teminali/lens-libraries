// Check of cave.js: a walkable cave cut into a hillside (shell, chamber, mouth, floor), its place found on any world with land, and the floor cut without fill.
//   THREE_DIR=/path/to/node_modules/three node tools/check-cave.mjs           (BROWSER=0 skips the real-terrain part, which renders demos/cave.html headless)
// Wukong island film (2026-12-15): the island had no cave (open-world.html's "cave" was a point); then a gentle world got no site at all (seed 4), and on a steep
// coast (seed 9) the floor pad filled the slope before the mouth into a wedge with stretched sides.
import { registerHooks } from 'node:module'; import { pathToFileURL } from 'node:url'; import path from 'node:path'; import http from 'node:http'; import fs from 'node:fs';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const { createCave, findCaveSite } = await import(pathToFileURL(path.join(root, 'src/cave.js')).href);
let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };

// a hillside rising toward -z (downhill is +z), with a ripple across it
const hill = (x, z) => Math.max(0, 0.55 * (40 - z)) + 2 * Math.sin(x * 0.1);
const t0 = performance.now(), cave = createCave({ heightAt: hill, at: [0, 20] }), ms = performance.now() - t0;
const mesh = cave.object, g = mesh.geometry, ray = new THREE.Raycaster(); mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
ok(ms < 4000, `built in ${Math.round(ms)} ms (${g.getAttribute('position').count} vertices)`);
ok(cave.facing.z > 0.9, `the mouth faces downhill (facing ${cave.facing.toArray().map((v) => v.toFixed(2))})`);
const from = cave.mouth.clone().addScaledVector(cave.facing, 3).setY(cave.floorY + 1.6), dir2 = cave.facing.clone().negate();
ray.set(from, dir2); const walk = ray.intersectObject(mesh)[0];
ok(walk && walk.distance > cave.depth, `walking in at head height: rock first at ${walk ? walk.distance.toFixed(1) : 'none'} m (the chamber reaches ${(3 + cave.depth).toFixed(1)})`);
ok(walk && walk.face.normal.clone().transformDirection(mesh.matrixWorld).dot(dir2) < -0.3, 'the back wall faces the one walking in');
ray.set(cave.inside.clone().setY(cave.floorY + 1), new THREE.Vector3(0, 1, 0)); const roof = ray.intersectObject(mesh)[0];
ok(roof && roof.distance > 2 && roof.distance < cave.height * 2 && roof.face.normal.y < -0.5, `a roof over the chamber at ${roof ? roof.distance.toFixed(1) : 'NONE'} m, facing down into it`);
const p = g.getAttribute('position'), op = g.getAttribute('openness'); const inn = [], out = [];
for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (cave.contains(x, z) && y < cave.floorY + 3 && z < cave.inside.z + 1) inn.push(op.getX(i)); else if (y > cave.floorY + 8) out.push(op.getX(i)); }
const avg = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
ok(avg(inn) < 0.35 && avg(out) > 0.7, `dark inside, open outside (openness ${avg(inn).toFixed(2)} vs ${avg(out).toFixed(2)})`);
ok(Math.abs(cave.heightAt(cave.inside.x, cave.inside.z) - cave.floorY) < 0.2 && Math.abs(cave.heightAt(30, 60) - hill(30, 60)) < 1e-6, 'heightAt: the cave floor inside, the hill outside');
ok(cave.contains(cave.inside.x, cave.inside.z) && !cave.contains(cave.mouth.x + cave.facing.x * 4, cave.mouth.z + cave.facing.z * 4), 'contains: the chamber yes, the ground before the mouth no');
// a walker carries its height: one who comes over the hill from behind stays on the rock's top over the chamber (and meets the drawn rock there); one who
// walks out of the chamber stays on its floor to the mouth; neither ever steps more than a stair
const walkLine = (a, b, y) => { let top = 0, step = 0; const ys = []; for (let k = 0; k <= 200; k++) { const x = a.x + (b.x - a.x) * k / 200, z = a.z + (b.z - a.z) * k / 200, ny = cave.heightAt(x, z, y);
  if (k) step = Math.max(step, Math.abs(ny - y)); y = ny; ys.push(y); } return { ys, step }; };
const behind = cave.inside.clone().addScaledVector(cave.facing, -(cave.depth + 14)), before = cave.mouth.clone().addScaledVector(cave.facing, 8), brow = cave.mouth.clone().addScaledVector(cave.facing, -0.5);
const over = walkLine(behind, brow, cave.heightAt(behind.x, behind.z)), mid = over.ys[Math.round(200 * behind.distanceTo(cave.inside) / behind.distanceTo(brow))];
ray.set(cave.inside.clone().setY(cave.floorY + 80), new THREE.Vector3(0, -1, 0)); const rockTop = ray.intersectObject(mesh)[0];
ok(mid > cave.floorY + cave.height && rockTop && Math.abs(mid - rockTop.point.y) < 0.8, `over the hill from behind: on the roof above the chamber (${mid.toFixed(1)} m; the drawn rock's top ${rockTop ? rockTop.point.y.toFixed(1) : '?'}, the floor ${cave.floorY.toFixed(1)})`);
const out1 = walkLine(cave.inside, before, cave.heightAt(cave.inside.x, cave.inside.z)), out1Mouth = out1.ys[Math.round(200 * cave.inside.distanceTo(cave.mouth) / cave.inside.distanceTo(before)) - 2];
ok(Math.abs(out1Mouth - cave.floorY) < 0.2 && out1.step < 1.5, `out of the chamber: on the floor to the mouth (${out1Mouth.toFixed(2)} vs ${cave.floorY.toFixed(2)}), steps at most ${out1.step.toFixed(2)} m`);
const inRoof = roof && rockTop ? (cave.floorY + 1 + roof.distance + rockTop.point.y) / 2 : null;
ok(!cave.solid(cave.inside.x, cave.floorY + 1.5, cave.inside.z) && inRoof !== null && cave.solid(cave.inside.x, inRoof, cave.inside.z) && !cave.solid(cave.inside.x, rockTop.point.y + 1, cave.inside.z),
  `solid: the chamber's air no, the roof's rock (${inRoof ? inRoof.toFixed(1) : '?'} m) yes, the sky above it no`);
ok(over.step < 1.6, `over the hill and the roof to the brow over the mouth: steps at most ${over.step.toFixed(2)} m`);
cave.dispose();

// a place on any world with land: a cliff first, a gentle slope when that is all there is, none on a flat plain or under the sea
const cliff = (x, z) => Math.max(-5, 60 - Math.hypot(x, z) * 0.9), gentle = (x, z) => 8 + 0.18 * x, plain = () => 5, sea = () => -4;
const sc = findCaveSite(cliff, { radius: 120 }), sg = findCaveSite(gentle, { radius: 120 });
ok(sc && cliff(...sc) > 3, `a steep island: a site at ${sc ? sc.map((v) => v.toFixed(0)) : 'none'}`);
ok(Boolean(sg), 'a gentle slope still gets a site (the shell builds the hill over the chamber)');
ok(!findCaveSite(plain, { radius: 120 }) && !findCaveSite(sea, { radius: 120 }), 'no site on a flat plain or under the sea');
const near = findCaveSite(cliff, { radius: 120, near: [30, 0] });
ok(near && Math.hypot(near[0] - 30, near[1]) < 25, `near: the site closest to the asked point (${near ? near.map((v) => v.toFixed(0)) : 'none'})`);

// the real terrain (eroded, flattened pads): the floor cut lowers the ground inside, never raises the slope before the mouth
if (process.env.BROWSER !== '0') {
  const { chromium } = await import('/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs').catch(() => ({}));
  if (!chromium) ok(false, 'playwright not found: BROWSER=0 skips this part');
  else {
    const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0);
    const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    for (const [seed, at] of [[4, ''], [9, ''], [9, '-3.1,300.5']]) {   // the last: a steep coast (30 m down over 8 m), where a filled pad shows as a wedge
      const pg = await b.newPage({ viewport: { width: 320, height: 180 } }); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.goto(`http://127.0.0.1:${srv.address().port}/demos/cave.html?seed=${seed}${at ? '&at=' + at : ''}`);
      await pg.waitForFunction(() => window.__frames > 1 || window.cave, null, { timeout: 240000 }).catch(() => errs.push('no frames'));
      const c = await pg.evaluate(() => window.cave || null);
      ok(c && !errs.length, `temperate seed ${seed}${at ? ' at ' + at : ''}: a cave (${c ? c.tris + ' triangles' : errs.join(' | ').slice(0, 200)})`);
      ok(c && c.raised < 0.01, `temperate seed ${seed}${at ? ' at ' + at : ''}: the floor cut raised no ground around it (most ${c ? c.raised : '?'} m)`);
      await pg.close();
    }
    await b.close(); srv.close();
  }
}
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
