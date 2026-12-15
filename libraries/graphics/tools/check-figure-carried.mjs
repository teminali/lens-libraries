// Browser check that a figure carried by a parent stands on the ground under it (headless Chromium, software GL). Needs the lenslet checkout's playwright.
//   node tools/check-figure-carried.mjs
// Alpine leg 7 parented its skier to a rig that rides the slope (createFigure({ heightAt }) then rig.add(skier.object)): the figure planted itself by its LOCAL x, z, so it stood on the ground of
// (0, 0), 147 m above the rider, and the picture had no skier in it. A carried figure is grounded where it is in the world now.
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = new URL('..', import.meta.url).pathname;
const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/","lens-graphics/":"/src/"}}</script><body><script type="module">
import * as THREE from 'three';
import { createFigure } from 'lens-graphics/figure.js';
import { createAnimal } from 'lens-graphics/animals.js';
const ground = (x, z) => 150 - 0.2 * z;
const scene = new THREE.Scene();
const worldY = (o) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return v.y; };
// a figure on the scene, as always
const free = createFigure({ scene, position: [10, 0, 20], heightAt: ground }); free.update(0.016);
// a figure carried by a rig that moves down the slope
const rig = new THREE.Group(); scene.add(rig); rig.position.set(5, ground(5, 51.7), 51.7);
const carried = createFigure({ scene, position: [0, 0, 0], heightAt: ground }); rig.add(carried.object); carried.update(0.016);
const first = { world: worldY(carried.object), rig: rig.position.y, local: carried.object.position.y };
rig.position.set(-3, ground(-3, 200), 200); rig.updateMatrixWorld(true); carried.update(0.016);
const later = { world: worldY(carried.object), rig: rig.position.y, local: carried.object.position.y };
// the same class for every body that grounds itself each frame: a chibi and an animal carried by a second rig (a cart, a ship deck)
const rig2 = new THREE.Group(); scene.add(rig2); rig2.position.set(-8, ground(-8, 90), 90); rig2.updateMatrixWorld(true);
const chib = createFigure({ style: 'chibi', scene, position: [0, 0, 0], heightAt: ground }); rig2.add(chib.object); chib.update(0.016);
const beast = createAnimal({ species: 'dog', scene, position: [0, 0, 0], heightAt: ground }); rig2.add(beast.object); beast.update(0.016);
const others = { rig: rig2.position.y, chibi: worldY(chib.object), animal: worldY(beast.object) };
window.result = { free: { world: worldY(free.object), ground: ground(10, 20) }, first, later, others };
window.done = true;
</script>`;
const srv = http.createServer((q, r) => {
  if (q.url === '/__check.html') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(PAGE); }
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.glb') ? 'model/gltf-binary' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0);
await new Promise((r) => srv.on('listening', r));
let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message + ' ' + String(e.stack).split('\n').slice(1, 3).join(' | ')));
await p.goto(`http://127.0.0.1:${srv.address().port}/__check.html`);
await p.waitForFunction(() => window.done, null, { timeout: 120000 }).catch(() => errs.push('no result'));
const r = await p.evaluate(() => window.result);
console.log(JSON.stringify(r));
const near = (a, b, t = 0.05) => Math.abs(a - b) <= t;
ok(r && near(r.free.world, r.free.ground), `a figure on the scene stands on the ground (${r && r.free.world.toFixed(2)} for ${r && r.free.ground})`);
ok(r && near(r.first.world, r.first.rig), `a figure carried by a rig stands where the rig is, not on the ground of (0, 0) (world y ${r && r.first.world.toFixed(2)}, rig ${r && r.first.rig.toFixed(2)}, local ${r && r.first.local.toFixed(2)})`);
ok(r && near(r.later.world, r.later.rig) && Math.abs(r.later.local) < 0.05, `and it keeps to the rig as the rig moves down the slope (world y ${r && r.later.world.toFixed(2)}, rig ${r && r.later.rig.toFixed(2)}, local ${r && r.later.local.toFixed(2)})`);
ok(r && near(r.others.chibi, r.others.rig), `a carried chibi stands where its rig is (world y ${r && r.others.chibi.toFixed(2)}, rig ${r && r.others.rig.toFixed(2)})`);
ok(r && near(r.others.animal, r.others.rig), `a carried animal stands where its rig is (world y ${r && r.others.animal.toFixed(2)}, rig ${r && r.others.rig.toFixed(2)})`);
ok(errs.length === 0, 'no script errors ' + JSON.stringify(errs.slice(0, 3)));
await b.close(); srv.close();
console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
