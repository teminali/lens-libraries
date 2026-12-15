/**
 * Browser check of recipes/parkour.html as a player meets it (bench surprise-parkour leg 1, 2026-12-06):
 *  1. Play pressed as soon as the title shows reaches the run in a few seconds: only what the run cannot start without (the runner's body) holds it;
 *     streamed HDRI, PBR maps and props arrive while the run goes (they have a frame-0 stand-in). The leg's page held Play ~8 s on a bar stuck at 16%.
 *  2. Quitting to the title mid-run and pressing Play starts a NEW run (checkpoints 0, clock 0). The recipe reset only after a finish.
 *  4. The runner's body and its mocap download side by side (one after the other cost ~4.5 s on the hosted showcase).
 *  3. A plain 'barrel' prop is a weathered wooden barrel (the prompt's "weathered wooden barrels"), not Poly Haven's red explosive drum.
 * Run: node tools/check-parkour-recipe.mjs   (needs network for three from the CDN; playwright from the lenscode checkout or PLAYWRIGHT=<path to index.mjs>)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = process.env.GRAPHICS_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // GRAPHICS_DIR: check another copy (an older one, to see it red)
const PW = process.env.PLAYWRIGHT || '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(ROOT)) { r.writeHead(403); r.end(); return; }
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
}).listen(0);
const base = `http://localhost:${srv.address().port}`;
let failed = 0;
const ok = (name, cond, info = '') => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${info ? `: ${info}` : ''}`); };
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(`${base}/recipes/parkour.html`);
  await page.waitForFunction(() => window.game?.ready, null, { timeout: 90000 });
  const play = page.locator('button:visible', { hasText: /^(play|start)/i }).first();
  await play.waitFor({ timeout: 30000 });
  const t0 = Date.now(); await play.click();
  await page.waitForFunction(() => window.game.state().scene === 'hud', null, { timeout: 30000 }).catch(() => {});
  const secs = (Date.now() - t0) / 1000;
  ok('Play pressed at the title reaches the run within 4 s (streamed looks do not hold it)', secs <= 4, `${secs.toFixed(1)} s`);

  await page.evaluate(() => { const g = window.game, cp = g.debug.checkpoints[0]; g.debug.hero.teleport(cp.spawn.x, cp.spawn.z, cp.spawn.y); });
  await page.waitForFunction(() => window.game.state().checkpoints >= 1, null, { timeout: 5000 }).catch(() => {});
  const mid = await page.evaluate(() => window.game.state());
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await page.locator('button:visible', { hasText: /quit to title/i }).first().click(); await page.waitForTimeout(400);
  await page.locator('button:visible', { hasText: /^(play|start)/i }).first().click(); await page.waitForTimeout(800);
  const again = await page.evaluate(() => window.game.state());
  ok('quitting to the title mid-run and pressing Play starts a new run', mid.checkpoints >= 1 && again.checkpoints === 0 && again.time < 2, `mid ${mid.checkpoints} cp, after Play ${again.checkpoints} cp at ${again.time} s`);

  const files = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('resource').filter((e) => /\.glb$/.test(e.name)).map((e) => [e.name.split('/').pop(), { start: e.startTime, end: e.responseEnd }])));
  const body = files['human_explorer.glb'] || Object.entries(files).find(([n]) => /^human_|^mech/.test(n))?.[1], anim = files['universal_mocap.glb'];
  ok("the runner's mocap starts downloading before its body has finished", body && anim && anim.start < body.end, body && anim ? `body ${body.start.toFixed(0)}-${body.end.toFixed(0)} ms, mocap from ${anim.start.toFixed(0)} ms` : JSON.stringify(Object.keys(files)));
  const barrel = await page.evaluate(async () => (await import('/src/assets.js')).PROP_PRESETS.barrel.id);
  ok("a plain 'barrel' prop is a wooden barrel, not the red explosive drum", barrel !== 'Barrel_01', barrel);
  ok('no script errors', errors.length === 0, errors.join(' | '));
} finally { await browser.close(); srv.close(); }
console.log(failed ? `\ncheck-parkour-recipe: ${failed} failed` : '\ncheck-parkour-recipe: all passed');
process.exit(failed ? 1 : 0);
