// Browser check of shell.js (demos/shell.html in headless Chromium, software GL: slow but faithful). Needs the lenslet checkout's playwright.
//   node tools/check-shell.mjs [out-prefix]      writes <prefix>_title.png, <prefix>_play.png, <prefix>_over.png
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = new URL('..', import.meta.url).pathname; const out = process.argv[2] || '/tmp/shell';
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0);
const port = srv.address().port;
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }); const errs = []; const warns = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'warning') warns.push(m.text()); }); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto(`http://127.0.0.1:${port}/demos/shell.html`);
await p.waitForFunction(() => window.__frames > 3, null, { timeout: 90000 }).catch(() => errs.push('no frames'));
ok(await p.evaluate(() => window.game && window.game.ready === true), 'window.game exists and is ready (test hook)');
let st = await p.evaluate(() => window.game.state()); ok(st.scene === 'title' || st.scene === 'loading', `starts on the title (${st.scene})`);
await p.waitForFunction(() => window.game.state().scene === 'title', null, { timeout: 60000 }).catch(() => {});
await p.screenshot({ path: out + '_title.png' });
await p.getByRole('button', { name: /play/i }).first().click({ timeout: 20000 }).catch((e) => errs.push('click failed: ' + String(e).slice(0, 80)));
await p.waitForFunction(() => window.game.state().scene === 'playing', null, { timeout: 20000 }).catch(() => {});
st = await p.evaluate(() => window.game.state()); ok(st.scene === 'playing' && st.time === 0, `Play starts a run (${st.scene}, time ${st.time})`);
await p.evaluate(() => { window.game.hold('up', true); });
const t0 = await p.evaluate(() => window.game.state());
await p.evaluate(() => window.game.step(90)); st = await p.evaluate(() => window.game.state());
ok(st.time > t0.time + 1.2 && st.time < t0.time + 1.8, `step(90) advances 1.5 s of fixed steps (${t0.time} -> ${st.time})`);
ok(st.player.z > t0.player.z + 3, `holding up moves the runner forward (z ${t0.player.z} -> ${st.player.z})`);
await p.screenshot({ path: out + '_play.png' });
await p.evaluate(() => window.game.hold('up', false)); await p.evaluate(() => window.game.pause());
const paused = await p.evaluate(() => window.game.state().time); await p.waitForTimeout(500); const still = await p.evaluate(() => window.game.state().time);
ok(paused === still, 'pause holds the clock');
await p.evaluate(() => window.game.resume());
await p.evaluate(() => { window.game.act('teleportToPost'); window.game.hold('up', true); window.game.step(60); });
st = await p.evaluate(() => window.game.state()); ok(st.over === true && st.scene === 'over', `reaching the post ends the run (${st.scene})`);
ok(await p.locator('.lgs-result').isVisible(), 'the results screen shows');
await p.screenshot({ path: out + '_over.png' });
await p.locator('[data-again]').click(); st = await p.evaluate(() => window.game.state());
ok(st.over === false && st.time === 0 && st.scene === 'playing', `Play again starts a fresh run (${st.scene}, time ${st.time})`);
await p.keyboard.press('KeyR'); st = await p.evaluate(() => window.game.state()); ok(st.time === 0, 'R restarts');
// 2026-12-06 (alpine legs 4 and 5): tone mapping is on from the shell's first line (the terrain and the sky warned about it before the post stack made its own) and shell.mats carries textured PBR
ok(await p.evaluate(() => window.game.debug.renderer.toneMapping !== 0), 'the renderer has tone mapping on (not NoToneMapping)');
ok(await p.evaluate(() => { const { mats, THREE } = window.game.debug; const m = mats.get('wood'); return Boolean(m && m.isMaterial) && typeof mats.names === 'object' && mats.names.includes('snow'); }), 'shell.mats.get(name) gives a lens PBR material and lists its names (wood, snow ...)');
ok(!warns.some((w) => /toneMapping/i.test(w)), 'no console warning about tone mapping' + (warns.length ? ': ' + warns.filter((w) => /toneMapping/i.test(w)).slice(0, 2).join(' | ').slice(0, 200) : ''));
// 2026-12-07 (alpine leg 6): shell.sfx was null until the first click started the sound, so `const { sfx } = shell` held null for the whole run and every sfx.play threw
ok(await p.evaluate(() => { const { shell } = window.game.debug; try { return Boolean(shell.sfx) && typeof shell.sfx.play === 'function' && (shell.sfx.play('coin'), true); } catch (e) { return false; } }), 'shell.sfx is a usable player (play does not throw) for the whole run, not null');
// W and Up are forward / tuck / throttle in a 3D game, never also jump (found 2026-12-07, alpine leg 9: the page tucked on input.down('up') and jumped on input.down('jump'),
// both held by W because game.js's platformer defaults bind jump to W and Up too; the shell's own slalom demo did the same)
await p.keyboard.down('KeyW'); let wj = await p.evaluate(() => { const i = window.game.debug.shell.input; return { up: i.down('up'), jump: i.down('jump') }; }); await p.keyboard.up('KeyW');
ok(wj.up && !wj.jump, `W held: up, not jump (up ${wj.up}, jump ${wj.jump})`);
await p.keyboard.down('ArrowUp'); wj = await p.evaluate(() => window.game.debug.shell.input.down('jump')); await p.keyboard.up('ArrowUp'); ok(!wj, 'the Up arrow is not jump either');
await p.keyboard.down('Space'); wj = await p.evaluate(() => window.game.debug.shell.input.down('jump')); await p.keyboard.up('Space'); ok(wj, 'Space is jump');
// 2026-12-07 (alpine leg 12): the page awaited a prop download between createShell and shell.onPlay; Play pressed at "Ready" started a run its handler never reset
// (no HUD, the camera at the origin, for good). A handler added while a run is on runs at once; added on the title or the results screen it waits for Play.
const late = await p.evaluate(() => { const { shell } = window.game.debug; let n = 0; const state = shell.state; const off = shell.onPlay(() => { n++; }); const now = n; off(); return { state, now }; });
ok(late.state === 'playing' && late.now === 1, `an onPlay handler added while a run is on runs at once (${late.state}, ran ${late.now})`);
const early = await p.evaluate(() => { const { shell } = window.game.debug; shell.finish({ heading: 'Done' }); let n = 0; const off = shell.onPlay(() => { n++; }); const now = n; shell.restart(); const after = n; off(); return { state: shell.state, now, after }; });
ok(early.now === 0 && early.after === 1, `one added on the results screen waits for Play, then runs (${early.now} -> ${early.after})`);
ok(errs.length === 0, 'no console errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ').slice(0, 300) : ''));
console.log(`\n${n - fails}/${n} checks passed`); await b.close(); srv.close(); process.exit(fails ? 1 : 0);
