// Browser playtest of demos/slalom.html (headless Chromium, software GL: slow but faithful): the skier is driven by a small autopilot through window.game (the library's test hook),
// the whole course is run, and what a person would see is photographed. Needs the lenslet checkout's playwright.
//   node tools/check-slalom.mjs [out-prefix]      writes <prefix>_start.png, _mid.png, _air.png, _end.png
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = new URL('..', import.meta.url).pathname; const out = process.argv[2] || '/tmp/slalom';
const mime = (f) => (f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : f.endsWith('.png') ? 'image/png' : f.endsWith('.glb') ? 'model/gltf-binary' : 'text/html');
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': mime(f) }); r.end(fs.readFileSync(f)); }).listen(0);
const port = srv.address().port;
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; const warns = []; p.on('console', (m) => { if (m.type() === 'warning') warns.push(m.text()); }); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()) && errs.push(m.text()));
const t0 = Date.now();
await p.goto(`http://127.0.0.1:${port}/demos/slalom.html?play=1&nohdri=1&tier=low&nopost=1`);
await p.waitForFunction(() => window.game && window.game.ready && window.__frames > 2, null, { timeout: 420000 }).catch(() => errs.push('the page did not boot'));
ok(!errs.some((e) => /boot/.test(e)), `the page boots (${((Date.now() - t0) / 1000).toFixed(0)} s with the terrain bake)`);
await p.waitForFunction(() => window.game.state().scene === 'playing', null, { timeout: 120000 }).catch(() => {});
await p.evaluate(() => { window.game.debug.shell.game.stop(); });   // the real-time loop off: the run below advances only by the steps this script takes, and nothing is drawn between photographs
let st = await p.evaluate(() => window.game.state());
ok(st.scene === 'playing' && st.rules.state === 'running' && st.rules.gatesTotal === 18, `a run starts: ${st.scene}, rules ${st.rules.state}, ${st.rules.gatesTotal} gates`);
const photo = async (name) => { await p.evaluate(() => window.game.debug.shell.game.draw && window.game.debug.shell.game.draw()); await p.screenshot({ path: out + '_' + name + '.png', timeout: 180000 }); };
await photo('start');

// the autopilot: pure pursuit of the next gate's centre; steer +1 turns right (heading falls), so a heading error e = bearing - heading needs steer = -k e
const drive = async (maxSeconds, snaps) => {
  let airFrames = 0, air = false, maxKmh = 0, shot = new Set(); const simStart = (await p.evaluate(() => window.game.state())).time;
  for (let i = 0; i < 4000; i++) {
    const s = await p.evaluate(() => window.game.state()); if (s.rules.state !== 'running') return { s, airFrames, maxKmh, air };
    if (s.time - simStart > maxSeconds) return { s, airFrames, maxKmh, air };
    const g = s.nextGate; const tx = g ? g.x : 0, tz = g ? g.z : s.player.z + 40; const look = Math.hypot(tx - s.player.x, tz - s.player.z);
    const aimX = look < 14 ? tx : tx * Math.min(1, 14 / look + 0.3), bearing = Math.atan2(aimX - s.player.x, tz - s.player.z), e = bearing - s.heading, steer = -Math.max(-1, Math.min(1, 1.6 * e));
    await p.evaluate(({ l, r, t }) => { window.game.hold('left', l); window.game.hold('right', r); window.game.hold('up', t); }, { l: steer < -0.15, r: steer > 0.15, t: Math.abs(e) < 0.12 && s.kmh < 85 });
    await p.evaluate(() => { const g = window.game.debug.shell.game; for (let k = 0; k < 8; k++) g.step(); });
    if (!s.grounded) { airFrames++; air = true; if (!shot.has('air')) { shot.add('air'); await photo('air'); } }
    maxKmh = Math.max(maxKmh, s.kmh);
    const frac = (s.s - 20) / 770; for (const [k, f] of snaps) if (!shot.has(k) && frac > f) { shot.add(k); await photo(k); }
  }
  return { s: await p.evaluate(() => window.game.state()), airFrames, maxKmh, air };
};
const res = await drive(120, [['mid', 0.5]]);
const r = res.s.rules; console.log('run:', JSON.stringify(r), 'max', res.maxKmh, 'km/h, air frames', res.airFrames);
ok(res.s.scene === 'over' || r.state === 'won' || r.state === 'lost', `the run ends (${r.state} at ${r.time} s)`);
ok(r.state === 'won', `the autopilot finishes the course (${r.state}; ${r.gatesHit} gates hit, ${r.gatesMissed} missed, ${r.penaltyTime} s of penalty)`);
ok(r.gatesHit >= 13, `it carves through most of the 18 gates (${r.gatesHit})`);
ok(res.air && res.airFrames >= 2, `it leaves the ground on the kickers (${res.airFrames} sampled flights)`);
ok(res.maxKmh > 45 && res.maxKmh < 140, `speeds are a skier's (top ${res.maxKmh} km/h)`);
ok(r.state !== 'won' || (r.medal !== null || r.time > 90), `a finish gets a medal when the time is good (${r.medal}, ${r.time} s)`);
await photo('end');
{ const tl = await p.evaluate(() => window.game.debug.trail.length); ok(tl > 60, `the skis left tracks in the snow on the way down (${tl} points)`); }
const shown = await p.locator('.lgs-result').isVisible(); ok(shown, 'the results screen shows (medal, time, penalties, gates, score, Play again)');
// retry: a new run starts clean
await p.locator('[data-again]').click(); st = await p.evaluate(() => window.game.state());
ok(st.rules.state === 'running' && st.rules.time === 0 && st.rules.gatesHit === 0 && st.s < 40, `Play again: a fresh run (${st.s.toFixed(0)} m along, time ${st.rules.time})`);
{ const c = await p.evaluate(() => window.game.debug.shell.course === window.game.debug.course); ok(c, 'createShell({ course }) keeps the course on shell.course (and the corridor free of trees by itself)'); }
// the skier is posed for skiing (glide state, skis on, poles in hand), not walking
{ const sk = await p.evaluate(() => ({ state: window.game.debug.skier.state, skis: window.game.debug.gear.skis.length, poles: window.game.debug.gear.poles.length, released: window.game.debug.gear.released }));
  ok(sk.state === 'glide' && sk.skis === 2 && sk.poles === 2 && sk.released === false, `the skier is in the glide pose on two skis with two poles (${JSON.stringify(sk)})`); }
// the flank: ride straight at a pine in the forest beside the run: the world wrecks the rider by itself (no collision loop in the page), the body falls and the skis come off
const tree = await p.evaluate(() => { const d = window.game.debug, c = d.course.pointAt(150, 38); const t = d.world.near(c.x, c.z, 30).find((o) => o.type === 'cylinder' && o.tag === 'pine'); return t ? { x: t.x, z: t.z, h: c.heading } : null; });
ok(tree !== null, 'the forest beside the run holds a pine the world knows about');
await p.evaluate((t) => window.game.act('teleport', t.x - 14 * Math.sin(t.h), t.z - 14 * Math.cos(t.h), t.h), tree || { x: 0, z: 0, h: 0 });
let crashed = null; for (let i = 0; i < 40 && !crashed; i++) { await p.evaluate(() => { const g = window.game.debug.shell.game; for (let k = 0; k < 8; k++) g.step(); }); const s = await p.evaluate(() => window.game.state()); if (s.rules.state === 'lost' || s.rider === 'crashed') crashed = s; }
ok(crashed && (crashed.rules.state === 'lost'), `riding straight into a pine ends in a wipeout (${crashed ? crashed.rules.state + ', ' + crashed.rider : 'no crash within 5 s'})`);
await photo('crash');
{ const w = await p.evaluate(() => ({ released: window.game.debug.gear.released, dead: window.game.debug.skier.dead, hit: window.game.debug.rider.hit && window.game.debug.rider.hit.reason }));
  ok(w.released === true && w.dead === true && /tree|boulder|wall|obstacle|rock|pine|spruce/.test(String(w.hit)), `a wipeout throws the skis and poles off, the body falls, and the rider knows what it hit (${JSON.stringify(w)})`); }
ok(!warns.some((w) => /toneMapping/i.test(w)), 'no console warning about tone mapping (the terrain and the sky ask before the post stack has made its own)' + (warns.some((w) => /toneMapping/i.test(w)) ? ': ' + warns.filter((w) => /toneMapping/i.test(w))[0].slice(0, 160) : ''));
ok(errs.length === 0, 'no console errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ').slice(0, 400) : ''));
console.log(`\n${n - fails}/${n} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
