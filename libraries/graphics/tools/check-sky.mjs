// Checks the sky never leaves PBR materials black: renders demos/sky.html headless and reads a MeshStandard sphere, a white box and a mirror-metal sphere off
// the screen under every time of day x aurora on/off x tone mapping (none, aces) and under every post.js preset; fails (exit 1) on a black or NaN-dark one.
//   node tools/check-sky.mjs [graphics dir]          (QUICK=1 for three probes; GL=soft for SwiftShader; also fails on any non-finite texel in scene.environment)
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = process.argv[2] || path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const srv = http.createServer((q, r) => { if (q.url.startsWith('/favicon')) { r.writeHead(204); return r.end(); } const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0);
// GL=gpu (default on macOS: the real GPU through Chrome + Metal, where atan(0, 0) and friends really give NaN, as in the players' browsers) or GL=soft
// (SwiftShader: runs anywhere but forgives some NaN cases, so it alone missed the daytime-aurora black scene)
const gpu = (process.env.GL || (process.platform === 'darwin' ? 'gpu' : 'soft')) === 'gpu';
const b = gpu ? await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
  : await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
console.log(`GL: ${gpu ? 'gpu (chrome + metal)' : 'soft (swiftshader)'}`);
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
let fails = 0, runs = 0;
const pages = [{ q: '', sets: [] }, ...['cinematic', 'photoreal', 'clean', 'stylised', 'performance'].map((p) => ({ q: `post=${p}`, sets: [] }))];
for (const t of [6.5, 10, 13, 17.8, 18.5, 22]) for (const a of [0, 1]) { for (const tm of ['aces', 'none']) pages[0].sets.push({ t, a, tm }); }
for (const pg of pages.slice(1)) for (const t of [10, 18, 22]) for (const a of [0, 1]) pg.sets.push({ t, a });
const run = process.env.QUICK ? [{ q: '', sets: [{ t: 10, a: 0, tm: 'aces' }, { t: 10, a: 1, tm: 'aces' }, { t: 22, a: 1, tm: 'aces' }] }] : pages;   // QUICK=1: three probes
for (const pg of run) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(`http://127.0.0.1:${srv.address().port}/demos/sky.html?c=0.45&${pg.q}`);
  await p.waitForFunction(() => window.__frames > 3 && window.__set, null, { timeout: 120000 }).catch(() => errs.push('no frames'));
  if (errs.length) { console.log(`FAIL ${pg.q || 'plain'}: ${errs.join(' | ').slice(0, 300)}`); fails++; await p.close(); continue; }
  for (const s of pg.sets) {
    const r = await p.evaluate((s) => window.__set(s), s); runs++;
    const day = r.sunY > 0.08, ls = lum(r.sphere), lb = lum(r.box), lm = lum(r.metal);
    const bad = r.envBad > 0 || (day ? (ls < 18 || lb < 30 || lm < 8 || lum(r.sky) < 30) : (lb < 1 && ls < 1 && lm < 1));
    const line = `${bad ? 'FAIL' : 'ok  '} ${(pg.q || 'renderer').padEnd(16)} t=${String(s.t).padEnd(4)} aurora=${s.a} ${s.tm || ''}  sphere ${r.sphere} box ${r.box} metal ${r.metal} sky ${r.sky} envNaN ${r.envBad}${r.problems.length ? '  [' + r.problems.join('; ') + ']' : ''}`;
    console.log(line); if (bad) fails++;
  }
  await p.close();
}
await b.close(); srv.close();
console.log(fails ? `${fails} of ${runs} FAILED` : `all ${runs} passed`); process.exit(fails ? 1 : 0);
