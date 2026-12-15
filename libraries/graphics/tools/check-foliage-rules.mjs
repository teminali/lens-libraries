// Browser check of foliage.js rules (headless Chromium, software GL). Needs the lenslet checkout's playwright.
//   node tools/check-foliage-rules.mjs
// A rule with no `where` used to plant nothing, silently: alpine leg 6 wrote rules without it and ran through a bare, treeless valley. It means "wherever it can stand" now.
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = new URL('..', import.meta.url).pathname;
const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/","lens-graphics/":"/src/"}}</script><body><script type="module">
import * as THREE from 'three';
import { createFoliage } from 'lens-graphics/foliage.js';
const renderer = new THREE.WebGLRenderer(); const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000); camera.position.set(0, 4, 0); camera.lookAt(0, 4, -10); camera.updateMatrixWorld();
const grow = (heightAt, rules) => { const f = createFoliage({ renderer, scene: new THREE.Scene(), heightAt, rules, area: 120, viewDistance: 120, seed: 5 }); for (let i = 0; i < 400 && (i < 3 || f.stats().pending > 0); i++) f.update(0.05, camera); return { drawn: f.stats().instances, near: f.collidersNear(0, 0, 150).length, species: f.collidersNear(0, 0, 150).map((c) => c.species) }; };
const flat = () => 0, steep = (x) => x * 2;
window.result = {
  noWhereFlat: grow(flat, [{ species: 'pine', density: 0.6, clump: 0 }, { species: 'rock', density: 0.4, clump: 0 }]),
  noWhereSteep: grow(steep, [{ species: 'pine', density: 0.6, clump: 0 }]),
  rockSteep: grow(steep, [{ species: 'rock', density: 0.6, clump: 0 }]),
  whereFalse: grow(flat, [{ species: 'pine', density: 0.6, clump: 0, where: () => false }]),
};
window.done = true;
</script>`;
const srv = http.createServer((q, r) => {
  if (q.url === '/__check.html') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(PAGE); }
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(0);
await new Promise((r) => srv.on('listening', r));
let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/__check.html`);
await p.waitForFunction(() => window.done || window.result, null, { timeout: 120000 }).catch(() => errs.push('no result'));
const r = await p.evaluate(() => window.result);
console.log(JSON.stringify(r));
ok(r && r.noWhereFlat.drawn > 0 && r.noWhereFlat.near > 0, 'rules with no where plant on level ground (pine and rock)');
ok(r && r.noWhereSteep.near === 0, 'a tree rule with no where keeps off a steep slope');
ok(r && r.rockSteep.near > 0, 'a rock rule with no where goes on a steep slope too');
ok(r && r.whereFalse.drawn === 0 && r.whereFalse.near === 0, 'an explicit where that is never true still plants nothing');
ok(errs.length === 0, 'no script errors ' + JSON.stringify(errs.slice(0, 3)));
await b.close(); srv.close();
console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
