// Browser check of minimap.js's heading (headless Chromium; three from the CDN). Found 2026-12-07 (library header audit): a bare number to update() is a COMPASS
// bearing (0 = north = -Z), while every lens mover's heading (slide.js, figure.js, course.js) is 0 = +Z, growing toward +X; the obvious
// map.update(rider.position, rider.heading) showed the player 180 degrees off for a rider going +Z. The rule: a mover passed as itself is turned for the page.
//   node tools/check-minimap.mjs          (SRC=<folder> runs it against another copy of src/)
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const src = process.env.SRC ? path.resolve(process.env.SRC) : new URL('../src', import.meta.url).pathname;
const page = `<!doctype html><html><head><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"}}</script></head><body>
<script type="module">
import { createMinimap } from '/src/minimap.js';
const map = createMinimap({ height: (x, z) => 10 + 0.02 * x, size: 2000, pixels: 128 });
const read = () => map.element.textContent.replace(/\\s+/g, ' ').trim();
const out = {};
map.update({ x: 0, z: 0 }, Math.PI); out.bearingSouth = read();
map.update({ x: 1, z: 0 }, { heading: 0 }); out.moverPlusZ = read();
map.update({ x: 2, z: 0 }, { heading: Math.PI / 2 }); out.moverPlusX = read();
map.update({ x: 3, z: 0 }, Math.PI / 2); out.bearingEast = read();
map.update({ x: 4, z: 0 }, { heading: NaN }); out.moverNaN = read();
window.__out = out;
</script></body></html>`;
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(page); }
  const f = path.join(src, u.replace(/^\/src\//, '')); if (!u.startsWith('/src/') || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': 'text/javascript' }); fs.createReadStream(f).pipe(r);
}).listen(0);
await new Promise((res) => srv.on('listening', res));
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const b = await chromium.launch(); const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/`);
const o = await p.waitForFunction(() => window.__out, null, { timeout: 60000 }).then((h) => h.jsonValue()).catch(() => null);
ok(Boolean(o), 'the map builds and answers update()' + (errs.length ? ': ' + errs.join(' | ').slice(0, 200) : ''));
if (o) {
  ok(/^S\s*180°/.test(o.bearingSouth) && /^E\s*090°/.test(o.bearingEast), `a bare number is a compass bearing (PI -> "${o.bearingSouth}", PI/2 -> "${o.bearingEast}")`);
  ok(/^S\s*180°/.test(o.moverPlusZ), `a mover heading 0 (facing +Z) shows south, 180 ("${o.moverPlusZ}")`);
  ok(/^E\s*090°/.test(o.moverPlusX), `a mover heading PI/2 (facing +X) shows east, 090 ("${o.moverPlusX}")`);
  ok(!/NaN/.test(o.moverNaN), `a mover with no heading yet draws no NaN ("${o.moverNaN}")`);
}
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 2).join(' | ') : ''));
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} checks passed`); process.exit(fails ? 1 : 0);
