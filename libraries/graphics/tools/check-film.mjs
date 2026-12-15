// Check of recipes/film.html (a short film told in scenes between places the world finds): it plays without errors, its places are apart and real
// (the stream's scene is not inside the cave), no walk is faster than a run, and no camera looks through the ground or the cave's rock.
//   node tools/check-film.mjs        (renders the recipe headless with swiftshader; minutes, not seconds)
// Wukong island film (2026-12-15): a 134 m walk in 14 s, the stream's scene 1 m from the cave floor, the camera of the second scene inside the hill.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const { chromium } = await import('/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs');
const root = path.resolve(new URL('..', import.meta.url).pathname);
let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 320, height: 180 } }); const errs = [];
pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && errs.push(m.text()));   // 404: the hero and voice a project adds
await pg.goto(`http://127.0.0.1:${srv.address().port}/recipes/film.html?t=16`);
await pg.waitForFunction(() => window.__frames > 2, null, { timeout: 300000 }).catch(() => errs.push('no frames'));
const f = await pg.evaluate(() => window.film || null);
ok(f && !errs.length, `plays (${f ? f.scenes.length + ' scenes, ' + f.duration.toFixed(0) + ' s' : 'no film'})${errs.length ? ': ' + errs.join(' | ').slice(0, 200) : ''}`);
if (f) {
  const P = f.places, d = (a, c) => Math.hypot(P[a][0] - P[c][0], P[a][2] - P[c][2]);
  ok(f.cave, 'the world has its cave');
  ok(d('forest', 'mouth') >= 25 && d('stream', 'mouth') >= 25, `the forest and the stream are their own places (${d('forest', 'mouth').toFixed(0)} m and ${d('stream', 'mouth').toFixed(0)} m from the cave mouth)`);
  ok(!f.streamInCave, 'the stream scene is not inside the cave');
  const veil = await pg.evaluate(() => { const v = [...document.querySelectorAll('div')].find((e) => e.style.zIndex === '50' && e.style.background.includes('0, 0, 0')); return v ? Number(v.style.opacity) : -1; });
  ok(veil >= 0 && veil < 0.05, `a still shows its moment, not the black of the fade (?t=16: the fade layer at ${veil})`);
  ok(f.fastest <= 4, `no walk faster than a run (fastest ${f.fastest} m/s)`);
  ok(f.blockedShots === 0, `every fixed camera sees its subject (${f.blockedShots} looking through ground or rock)`);
  ok(f.blockedFrames === 0, `the camera as the film plays (every shot, moving ones too, each half second) sees the figure (${f.blockedFrames} moments through ground or rock${f.blockedFrames ? ': at ' + f.blockedAt.join(', ') + ' s' : ''})`);
}
// the film as a video file (?render): the first 3 s at 480 x 270, saved as a download; a real MP4 or WebM with a video and a sound track. RENDER=0 skips it.
await pg.close();   // the still page's own loop would draw beside the recorder and starve it on a software GPU
if (process.env.RENDER !== '0') {
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 480, height: 270 } }), rp = await ctx.newPage(); const rerrs = [];
  rp.on('pageerror', (e) => rerrs.push(e.message));
  const dl = rp.waitForEvent('download', { timeout: 900000 }).catch(() => null);
  await rp.goto(`http://127.0.0.1:${srv.address().port}/recipes/film.html?render=480x270&to=3`);
  const got = await dl, file = got ? path.join(process.env.TMPDIR || '/tmp', 'check-film-' + got.suggestedFilename()) : null;
  if (got) await got.saveAs(file);
  const r = await rp.evaluate(() => window.film && window.film.render).catch(() => null);
  const bytes = file && fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0), head = bytes.subarray(0, 64).toString('latin1');
  const kind = head.includes('ftyp') ? 'mp4' : bytes[0] === 0x1a && bytes[1] === 0x45 ? 'webm' : 'none';
  ok(got && bytes.length > 20000 && kind !== 'none' && !rerrs.length, `?render saves the film as a video file (${got ? got.suggestedFilename() : 'no download'}, ${kind}, ${(bytes.length / 1024).toFixed(0)} KB)${rerrs.length ? ': ' + rerrs.join(' | ').slice(0, 200) : ''}`);
  const info = r && r.info || {};
  ok(r && r.state === 'done' && info.width === 480 && info.height === 270 && Math.abs(r.seconds - 3) < 0.01, `rendered at the asked size and length (${info.width}x${info.height}, ${r && r.seconds} s, ${info.codec || '?'})`);
  const audioIn = kind === 'mp4' ? bytes.includes(Buffer.from('mp4a')) : bytes.includes(Buffer.from('A_OPUS'));
  ok(Boolean(info.audioCodec) && audioIn, `with its soundtrack (${info.audioCodec || 'no audio codec'}, the track in the file: ${audioIn})`);
  if (file && fs.existsSync(file)) fs.rmSync(file);
  await ctx.close();
}
await b.close(); srv.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
