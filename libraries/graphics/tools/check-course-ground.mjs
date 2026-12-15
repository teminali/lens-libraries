// Browser check that a course's ground is not under the sea (headless Chromium, software GL). Needs the lenslet checkout's playwright.
//   node tools/check-course-ground.mjs
// Alpine leg 7 laid its run at top: 150 and the default alpine rules (trees below the snow line + 40 m = 44 m) planted no pine along it.
// Alpine leg 6 wrote top: 0 with a 0.2 drop, so the run fell 160 m below the terrain's sea level (0) and was painted as black sea floor from 10 s in. createShell puts the sea under the ground now.
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = new URL('..', import.meta.url).pathname;
const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/","lens-graphics/":"/src/"}}</script><body><script type="module">
import { createShell } from 'lens-graphics/shell.js';
import { createCourse } from 'lens-graphics/course.js';
import { SNOW_SURE } from 'lens-graphics/terrain.js';
const run = async (top, sea, trees, extra = {}) => {
  const course = createCourse({ points: [[0, 0], [10, 150], [-10, 300], [0, 450]], width: 24, shoulder: 12, drop: 0.2, top, relief: 1, seed: 3 });
  const shell = await createShell({ course, sky: { time: 17.3 }, hdri: false, post: false, audio: false, foliage: trees ? { viewDistance: 260 } : false, weather: false, quality: { tier: 'low', auto: false }, terrain: { preset: 'alpine', size: 900, erosion: 0, ...(sea === undefined ? {} : { seaLevel: sea }), ...extra } });
  const end = course.at(course.length), start = course.at(0), t = shell.terrain;
  const out = { sea: t.seaLevel, startY: Math.round(start.y), endY: Math.round(end.y), endBiome: t.biomeAt(end.x, end.z), startBiome: t.biomeAt(start.x, start.z), snowLine: t.snowLine };
  out.run = []; out.low = Infinity; for (let d = 0; d <= course.length; d += 5) { const c = course.at(d); if (d % 45 === 0) out.run.push(t.biomeAt(c.x, c.z)); out.low = Math.min(out.low, c.y); } out.sure = SNOW_SURE;
  if (trees) { const mid = course.at(120); shell.camera.position.set(mid.x, mid.y + 3, mid.z); shell.camera.updateMatrixWorld(true); for (let i = 0; i < 120 && (i < 3 || shell.foliage.stats().pending); i++) shell.foliage.update(0.05, shell.camera); out.pines = shell.foliage.collidersNear(mid.x, mid.z, 220).filter((c) => /pine|spruce/.test(c.species)).length; }
  return out;
};
window.result = { dropsBelowZero: await run(0), staysHigh: await run(330), chosen: await run(0, -3), forest: await run(150, undefined, true),
  // alpine leg 15 (2026-12-08): the page set snowLine 230 over a run from 262 m down to ~170 m, and the lower half of the ski run was grass and dirt
  pisteBelowSnow: await run(262, undefined, true, { snowLine: 230, treeLine: 150 }), track: await run(262, undefined, false, { preset: 'mountains', snowLine: 230 }) };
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
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message + ' ' + String(e.stack).split('\n').slice(1, 3).join(' | ')));
await p.goto(`http://127.0.0.1:${srv.address().port}/__check.html`);
await p.waitForFunction(() => window.done, null, { timeout: 240000 }).catch(() => errs.push('no result'));
const r = await p.evaluate(() => window.result);
console.log(JSON.stringify(r));
ok(r && r.dropsBelowZero.endY < 0 && r.dropsBelowZero.sea < r.dropsBelowZero.endY, `a run that falls below 0 (end ${r && r.dropsBelowZero.endY} m) has the sea under all of it (sea ${r && r.dropsBelowZero.sea})`);
ok(r && r.dropsBelowZero.endBiome !== 'water' && r.dropsBelowZero.startBiome !== 'water', `its ground is not water at either end (${r && r.dropsBelowZero.startBiome} / ${r && r.dropsBelowZero.endBiome})`);
ok(r && r.staysHigh.sea === 0, `a run that stays high keeps the default sea (${r && r.staysHigh.sea})`);
ok(r && r.chosen.sea === -3, `a sea level the page chose is left alone (${r && r.chosen.sea})`);
ok(r && r.forest.pines > 0, `default alpine rules plant pines along a run laid at top 150 (above the terrain's own treeline): ${r && r.forest.pines} within 220 m of the course`);
ok(r && r.pisteBelowSnow.run.every((b) => b === 'snow'), `an alpine run whose page set the snow line (230 m) above its lower half is snow all the way down: ${r && r.pisteBelowSnow.run.join(' ')}`);
ok(r && r.pisteBelowSnow.snowLine + r.pisteBelowSnow.sure <= r.pisteBelowSnow.low + 0.5, `and DRAWN as snow: the line (${r && Math.round(r.pisteBelowSnow.snowLine)} m) is the shader's sure-snow band (${r && r.pisteBelowSnow.sure} m) under the run's foot (${r && Math.round(r.pisteBelowSnow.low)} m)`);
ok(r && r.pisteBelowSnow.pines > 0, `and pines still line it: ${r && r.pisteBelowSnow.pines} within 220 m`);
ok(r && r.track.snowLine === 230, `a course on a mountains terrain (a track, not a piste) keeps the page's snow line (${r && r.track.snowLine})`);
ok(errs.length === 0, 'no script errors ' + JSON.stringify(errs.slice(0, 3)));
await b.close(); srv.close();
console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
