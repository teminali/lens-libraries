// Headless check of recorder.js: records a small three.js game scene in every format in Chromium, writes each file to disk and checks it with ffprobe / ffmpeg
// (codec, size, frame count, fps, duration, audio track) and measures A/V sync independently of the browser: the scene flashes white on the frames where the
// soundtrack has a click, ffmpeg decodes both, and the click must land on the flash frame. Also: alpha (transparent video), PNG sequence (+ audio.wav),
// motion blur (a fast cube smears), gameplay replay (inputs logged, re-rendered, same end state), recordClip (a page's own loop), replay buffer (last N s).
//   THREE_DIR=/path/to/node_modules/three node tools/check-recorder.mjs [out dir]     (THREE_DIR optional: three@0.170 is loaded from jsDelivr without it)
//   prints ok / FAIL lines, writes the files + extracted frames (PNG) into the out dir (default $TMPDIR/check-recorder); exit code 1 on a failure.
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { execFileSync } from 'node:child_process';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const out = process.argv[2] || path.join(os.tmpdir(), 'check-recorder'); fs.mkdirSync(out, { recursive: true });
const FF = fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/' : '';
const ff = (...a) => execFileSync(FF + 'ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 });
const probe = (f) => JSON.parse(execFileSync(FF + 'ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f]).toString());
const THREE_DIR = process.env.THREE_DIR;
const threeUrl = THREE_DIR ? '/three/build/three.module.js' : 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
const PAGE = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#000}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"${threeUrl}"}}</script><script type="module">
import * as THREE from 'three'; import * as R from '/src/recorder.js';
window.THREE = THREE; window.R = R; window.ready = true;
</script>`;
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/check.html') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end(PAGE); }
  const f = THREE_DIR && u.startsWith('/three/') ? path.join(THREE_DIR, u.slice(7)) : path.join(root, u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f));
}).listen(0);
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto(`http://127.0.0.1:${srv.address().port}/check.html`); await p.waitForFunction('window.ready', null, { timeout: 60000 });

let fails = 0; const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++; };
const save = (name, b64) => { const f = path.join(out, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
// the test scene, made in the page: a lit ground, a cube crossing the screen, a spinning knot; the background flashes white on the frames holding t in FLASH
await p.evaluate(() => {
  const THREE = window.THREE;
  window.makeScene = ({ alpha = false } = {}) => {
    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true }); renderer.setPixelRatio(1); renderer.setSize(640, 360); document.body.appendChild(renderer.domElement);
    const scene = new THREE.Scene(), bg = new THREE.Color(0x203048); if (!alpha) scene.background = bg;
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100); camera.position.set(0, 3, 9); camera.lookAt(0, 0.5, 0);
    scene.add(new THREE.HemisphereLight(0xdde8ff, 0x403020, 1.4)); const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(4, 6, 5); scene.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), new THREE.MeshStandardMaterial({ color: 0x4f7a36 })); ground.rotation.x = -Math.PI / 2; if (!alpha) scene.add(ground);
    const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xe0533a })); cube.position.y = 0.5; scene.add(cube);
    const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.7, 0.22, 160, 24), new THREE.MeshStandardMaterial({ color: 0xd8a24a, metalness: 0.5, roughness: 0.35 })); knot.position.set(0, 2.2, -1); scene.add(knot);
    const flashes = [], fps = { v: 30 };
    const render = (t) => {
      cube.position.x = -5 + 10 * (t / 3) % 10; cube.rotation.y = t * 2; knot.rotation.set(t * 0.9, t * 1.4, 0);
      if (!alpha) scene.background = flashes.some((f) => t >= f - 1e-6 && t < f + 1 / fps.v - 1e-6) ? new THREE.Color(1, 1, 1) : bg;
      renderer.render(scene, camera);
    };
    return { renderer, scene, camera, cube, render, flashes, fps, dispose() { renderer.setAnimationLoop(null); renderer.dispose(); renderer.domElement.remove(); } };
  };
  window.clicks = (seconds, at) => { const ab = new AudioBuffer({ length: Math.round(seconds * 48000), numberOfChannels: 2, sampleRate: 48000 });
    for (let c = 0; c < 2; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = 0.05 * Math.sin(2 * Math.PI * 220 * i / 48000);   // a quiet tone: the track is there all along
      for (const t of at) { const s = Math.round(t * 48000); for (let k = 0; k < 96; k++) d[s + k] = 0.9 * Math.sin(2 * Math.PI * 2000 * k / 48000) * Math.exp(-k / 30); } }
    return ab; };
  window.b64 = async (blob) => { const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
});

// per-frame mean luma of a video (ffmpeg decode), and click times in its audio
const lumas = (f, extra = []) => { const raw = ff(...extra, '-i', f, '-vf', 'scale=32:18,format=gray', '-f', 'rawvideo', '-'); const n = 32 * 18, o = []; for (let i = 0; i + n <= raw.length; i += n) { let s = 0; for (let j = 0; j < n; j++) s += raw[i + j]; o.push(s / n); } return o; };
const clickTimes = (f, expect) => { const raw = ff('-i', f, '-vn', '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'); const a = new Float32Array(raw.buffer, raw.byteOffset, raw.length >> 2);
  return expect.map((t) => { let best = 0, at = -1; for (let i = Math.max(0, Math.round((t - 0.25) * 48000)); i < Math.min(a.length, (t + 0.25) * 48000); i++) if (Math.abs(a[i]) > best) { best = Math.abs(a[i]); at = i; } return { at: at / 48000, peak: best }; }); };
const shot = (f, t, name, extra = []) => { const png = path.join(out, name); ff(...extra, '-ss', String(t), '-i', f, '-frames:v', '1', png); return png; };

// 1. formats: H.264 + AAC MP4, VP9 + Opus WebM, VP8 WebM, MediaRecorder (real-time fallback, no audio)
const FPS = 30, DUR = 3, FLASH = [0.5, 1.5, 2.5];
for (const [format, vc, ac] of [['mp4', 'h264', 'aac'], ['webm', 'vp9', 'opus'], ['webm-vp8', 'vp8', 'opus'], ['mediarecorder', null, null]]) {
  const r = await p.evaluate(async ({ format, FPS, DUR, FLASH }) => {
    const S = window.makeScene(); S.flashes.push(...FLASH); S.fps.v = FPS;
    const rec = window.R.createRecorder({ renderer: S.renderer, camera: S.camera, render: S.render, width: 640, height: 360, fps: FPS, duration: DUR, format: format === 'webm-vp8' ? 'webm' : format,
      codec: format === 'webm-vp8' ? 'vp8' : undefined, audio: format === 'mediarecorder' ? null : window.clicks(DUR, FLASH) });
    try { const blob = await rec.start(); S.dispose(); return { info: rec.info, warnings: rec.warnings, b64: await window.b64(blob) }; } catch (e) { S.dispose(); return { error: e.message, warnings: rec.warnings }; }
  }, { format, FPS, DUR, FLASH });
  if (r.error) { ok(false, `${format}: ${r.error}`); continue; }
  const f = save(`rec_${format}.${r.info.mime.includes('mp4') ? 'mp4' : 'webm'}`, r.b64), pr = probe(f);
  const v = pr.streams.find((s) => s.codec_type === 'video'), a = pr.streams.find((s) => s.codec_type === 'audio');
  const [num, den] = v.r_frame_rate.split('/').map(Number), dur = +pr.format.duration;
  ok(v.codec_name === vc || (format === 'mediarecorder' && /vp8|vp9|h264/.test(v.codec_name)), `${format}: video ${v.codec_name} ${v.width}x${v.height} (${r.info.codec})`);
  ok(v.width === 640 && v.height === 360, `${format}: size ${v.width}x${v.height}`);
  // the real-time fallback (only used without WebCodecs): Chromium's MediaRecorder drops frames under load, so it must make a playable file; exactness is reported
  const mr = format === 'mediarecorder', chk = mr ? (c, m) => console.log((c ? 'ok   ' : 'info ') + m) : ok;
  ok(+v.nb_read_frames >= FPS * DUR * (mr ? 0.75 : 1), `${format}: ${v.nb_read_frames} frames (want ${FPS * DUR})`);
  chk(Math.abs(num / den - FPS) < 0.01, `${format}: ${(num / den).toFixed(3)} fps`);
  chk(Math.abs(dur - DUR) < 0.04, `${format}: duration ${dur} s`);
  if (ac) ok(a && a.codec_name === ac, `${format}: audio ${a ? a.codec_name + ' ' + a.sample_rate + ' Hz ' + a.channels + ' ch, ' + (+a.duration || dur).toFixed(3) + ' s' : 'MISSING'}`);
  const L = lumas(f), flashF = L.map((l, i) => [l, i]).filter(([l]) => l > 200).map(([, i]) => i);
  chk(JSON.stringify(flashF) === JSON.stringify(FLASH.map((t) => Math.round(t * FPS))), `${format}: flash frames ${flashF} (want ${FLASH.map((t) => Math.round(t * FPS))}), frame luma ${L[1].toFixed(0)}`);
  if (ac && a) {
    const ct = clickTimes(f, FLASH), off = ct.map((c, i) => Math.round((c.at - flashF[i] / FPS) * 1000 * 10) / 10);
    ok(ct.every((c) => c.peak > 0.3) && off.every((o) => Math.abs(o) <= 2), `${format}: A/V sync, click minus flash frame (ms): ${off.join(', ')} (peaks ${ct.map((c) => c.peak.toFixed(2)).join(', ')})`);
  }
  for (const t of [1, 2.2]) { try { shot(f, t, `rec_${format}_${t}s.png`); ok(true, `${format}: seek to ${t} s decodes`); } catch (e) { ok(false, `${format}: seek to ${t} s: ${String(e.stderr).split("\n")[0]}`); } }
  if (r.warnings.length) console.log('     warnings:', r.warnings.join(' | '));
}

// 2. alpha: transparent background, format auto (a VP9 WebM whose alpha plane rides in BlockAdditionals, decoded by libvpx) and an explicit PNG sequence
for (const format of ['auto', 'png-sequence']) {
  const r = await p.evaluate(async ({ format }) => {
    const S = window.makeScene({ alpha: true });
    const rec = window.R.createRecorder({ renderer: S.renderer, camera: S.camera, scene: S.scene, render: S.render, transparent: true, width: 640, height: 360, fps: 30, duration: 1, supersample: 2, format });
    const blob = await rec.start(); S.dispose(); return { info: rec.info, warnings: rec.warnings, b64: await window.b64(blob) };
  }, { format });
  const isZip = r.info.format === 'png';
  const f = save(`alpha_${format}.${isZip ? 'zip' : 'webm'}`, r.b64); let png;
  if (isZip) { const d = path.join(out, 'alpha_png'); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d); execFileSync('unzip', ['-q', '-o', f, '-d', d]); png = path.join(d, 'frame_00015.png'); }
  else { const pr = probe(f), v = pr.streams[0]; ok(v.tags && (v.tags.alpha_mode === '1' || v.tags.ALPHA_MODE === '1') && +v.nb_read_frames === 30, `alpha ${format}: ${v.codec_name} alpha_mode ${v.tags && (v.tags.alpha_mode || v.tags.ALPHA_MODE)}, ${v.nb_read_frames} frames`); png = shot(f, 0.5, 'alpha_auto_frame.png', ['-c:v', v.codec_name === 'vp8' ? 'libvpx' : 'libvpx-vp9']); }
  const px = (x, y) => execFileSync('magick', [png, '-format', `%[fx:255*p{${x},${y}}.a]`, 'info:']).toString().trim();
  const fmt = execFileSync('magick', ['identify', '-format', '%[channels]', png]).toString();
  const corner = +px(4, 4), knot = Math.max(...[[320, 95], [300, 100], [340, 90], [320, 80]].map(([x, y]) => +px(x, y)));
  ok(/a/.test(fmt) && corner === 0 && knot >= 250, `alpha ${format} -> ${r.info.format} ${r.info.codec}: channels ${fmt}, corner alpha ${corner}, knot alpha ${knot}`);
  execFileSync('magick', ['-size', '640x360', 'pattern:checkerboard', png, '-composite', path.join(out, `alpha_${format}_over_checker.png`)]);
  if (r.warnings.length) console.log('     warnings:', r.warnings.join(' | '));
}

// 3. PNG sequence with a soundtrack: zip of frame_00000.png.. + audio.wav; ffmpeg reads it back as a sequence
{
  const r = await p.evaluate(async () => {
    const S = window.makeScene(); const rec = window.R.createRecorder({ renderer: S.renderer, camera: S.camera, render: S.render, width: 640, height: 360, fps: 30, duration: 2, format: 'png-sequence', audio: window.clicks(2, [1]) });
    const blob = await rec.start(); S.dispose(); return { info: rec.info, b64: await window.b64(blob) };
  });
  const f = save('seq.zip', r.b64), d = path.join(out, 'seq'); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d); execFileSync('unzip', ['-q', '-o', f, '-d', d]);
  const names = fs.readdirSync(d).sort(), pngs = names.filter((n) => n.endsWith('.png'));
  const seq = path.join(out, 'seq_from_png.mp4'); ff('-framerate', '30', '-i', path.join(d, 'frame_%05d.png'), '-i', path.join(d, 'audio.wav'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', seq);
  const pr = probe(seq), wav = probe(path.join(d, 'audio.wav')).streams[0];
  ok(pngs.length === 60 && pngs[0] === 'frame_00000.png' && names.includes('audio.wav'), `png-sequence: ${pngs.length} PNGs (${pngs[0]}..${pngs[pngs.length - 1]}) + ${names.includes('audio.wav') ? 'audio.wav' : 'NO audio'}`);
  ok(Math.abs(+wav.duration - 2) < 0.01 && +pr.streams[0].nb_read_frames === 60, `png-sequence: wav ${wav.duration} s ${wav.sample_rate} Hz, reassembled by ffmpeg: ${pr.streams[0].nb_read_frames} frames`);
}

// 4. motion blur: the cube crosses the screen at 3.3 m/s; with 8 sub-frames over a 180 degree shutter its edge smears into a ramp of in-between colours
{
  const r = await p.evaluate(async () => {
    const res = {};
    for (const mb of [0, 8]) {
      const S = window.makeScene(); const fast = (t) => S.render(t * 12);   // 40 m/s: the cube moves ~65 px per frame
      const rec = window.R.createRecorder({ renderer: S.renderer, camera: S.camera, render: fast, width: 640, height: 360, fps: 30, duration: 1, format: 'mp4', motionBlur: mb, shutter: 180 });
      res[mb] = await window.b64(await rec.start()); S.dispose();
    }
    return res;
  });
  const widths = {};
  for (const mb of [0, 8]) {
    const f = save(`mb${mb}.mp4`, r[mb]); const png = shot(f, 0.4, `mb${mb}_frame12.png`);
    // the cube's footprint on its row: pixels that are reddish (r > g + 40) at full and at partial strength
    const raw = execFileSync('magick', [png, '-crop', '640x1+0+190', '-depth', '8', 'rgb:-']); let full = 0, part = 0;
    for (let i = 0; i < raw.length; i += 3) { const d = raw[i] - raw[i + 1]; if (d > 90) full++; else if (d > 25) part++; }
    widths[mb] = { full, part };
  }
  ok(widths[0].full > 20 && widths[8].part > widths[0].part * 2 + 10, `motion blur: cube row, solid / blended px: no blur ${widths[0].full} / ${widths[0].part}, 8 sub-frames ${widths[8].full} / ${widths[8].part}`);
}

// 5. gameplay replay: a game.js game played live by synthetic keys, logged, re-rendered from the log on a paused copy: same end state, a film of it
{
  const r = await p.evaluate(async () => {
    const { createGame, createInput, createRng } = await import('/src/game.js'); const { exposeGame } = await import('/src/testhook.js');
    const make = (seed, paused) => {
      const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px'; document.body.appendChild(cv);
      const input = createInput(), rng = createRng(seed), coins = Array.from({ length: 12 }, () => ({ x: rng.float(40, 600), y: rng.float(40, 320), got: false })), s = { x: 320, y: 180, vx: 0, vy: 0, score: 0 };
      const game = createGame({ canvas: cv, input, autoStart: !paused,
        update(dt) { const v = input.vector(); s.vx = (s.vx + v.x * 900 * dt) * 0.92; s.vy = (s.vy + v.y * 900 * dt) * 0.92; s.x = Math.max(10, Math.min(630, s.x + s.vx * dt)); s.y = Math.max(10, Math.min(350, s.y + s.vy * dt));
          for (const c of coins) if (!c.got && Math.hypot(c.x - s.x, c.y - s.y) < 18) { c.got = true; s.score++; } },
        render(a, g) { const x = g.ctx; x.fillStyle = '#1d2b53'; x.fillRect(0, 0, 640, 360); for (const c of coins) if (!c.got) { x.fillStyle = '#ffd23f'; x.beginPath(); x.arc(c.x, c.y, 7, 0, 7); x.fill(); }
          x.fillStyle = '#fff'; x.beginPath(); x.arc(s.x, s.y, 11, 0, 7); x.fill(); x.font = '600 18px sans-serif'; x.fillText('score ' + s.score + '  step ' + g.steps, 12, 26); } });
      const hook = exposeGame({ game, seed, input, state: () => ({ x: +s.x.toFixed(3), y: +s.y.toFixed(3), score: s.score }) }); if (paused) hook.pause();
      return { game, hook, cv };
    };
    const A = make(4242, false), rec = window.R.recordGameplay({ hook: A.hook }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const press = async (code, ms) => { window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); await wait(ms); window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); };
    await wait(150); await press('ArrowRight', 300); await press('ArrowUp', 250); await wait(80); await press('ArrowLeft', 350); await press('ArrowDown', 200); await wait(200);
    const L = rec.stop(); A.game.stop(); const live = A.hook.state(); A.cv.remove();
    const B = make(L.seed, true);
    const vr = window.R.createRecorder({ canvas: B.cv, render: window.R.replayGameplay(L, { hook: B.hook }), width: 640, height: 360, fps: 30, frames: Math.ceil(L.frames / 2) + 1, format: 'mp4' });
    const blob = await vr.start(); const rep = B.hook.state(); B.game.stop(); B.cv.remove();
    return { live, rep, events: L.events.length, steps: L.frames, b64: await window.b64(blob) };
  });
  const f = save('replay.mp4', r.b64); shot(f, Math.max(0, r.steps / 60 - 0.1), 'replay_last.png');
  ok(JSON.stringify(r.live) === JSON.stringify(r.rep) && r.live.x !== 320, `replay: live ${JSON.stringify(r.live)} replayed ${JSON.stringify(r.rep)} (${r.events} events, ${r.steps} steps), ${probe(f).streams[0].nb_read_frames} frames`);
}

// 6. recordClip on an unchanged page loop (renderer.setAnimationLoop, dt from the frame time): the virtual clock makes dt exactly 1 / fps
{
  const r = await p.evaluate(async () => {
    const S = window.makeScene(); let t = 0, last = 0, dts = [], all = [];
    S.renderer.setAnimationLoop((now) => { const dt = last ? (now - last) / 1000 : 0; last = now; dts.push(dt); all.push(dt); t += dt; S.render(t); });
    await new Promise((r) => setTimeout(r, 300)); dts = [];
    const n0 = all.length, c = await window.R.recordClip({ seconds: 1, fps: 30 }), n1 = all.length;
    await new Promise((r) => setTimeout(r, 300)); S.dispose();
    const exact = all.slice(n0, n1).filter((d) => Math.abs(d - 1 / 30) < 1e-6).length;   // the frames run on the virtual clock get exactly 1 / fps
    return { info: c.info, warnings: c.warnings, exact, minAll: Math.min(...all), maxAfter: Math.max(...all.slice(n1)), b64: await window.b64(c.blob) };
  });
  const f = save('clip.mp4', r.b64), v = probe(f).streams[0]; shot(f, 0.5, 'clip_0.5s.png');
  ok(+v.nb_read_frames === 30 && r.exact >= 29, `recordClip: ${v.codec_name} ${v.width}x${v.height} ${v.nb_read_frames} frames, ${r.exact} page-loop frames with dt exactly 1/30 ${r.warnings.join(' | ')}`);
  ok(r.minAll >= 0 && r.maxAfter < 0.5, `recordClip: the page loop's dt never goes negative (min ${r.minAll.toFixed(4)} s) and is sane after (max ${r.maxAfter.toFixed(4)} s)`);
}

// 7. replay buffer: a live game keeps the last N seconds encoded in memory; save() writes them as a file
{
  const r = await p.evaluate(async () => {
    if (!window.R.createReplayBuffer) return { missing: true };
    const S = window.makeScene(); let t = 0; S.renderer.setAnimationLoop(() => { t += 1 / 60; S.render(t); }); const res = [];
    for (const format of ['mp4', 'webm']) {
      const rb = window.R.createReplayBuffer({ renderer: S.renderer, seconds: 2, fps: 30, format }); await rb.start();
      await new Promise((r) => setTimeout(r, 3500));
      const blob = await rb.save(); res.push({ info: rb.info, b64: await window.b64(blob) }); rb.stop();
    }
    S.dispose(); return res;
  });
  if (r.missing) console.log('skip replay buffer: createReplayBuffer not exported');
  else for (const x of r) {
    const f = save(`replaybuffer.${x.info.format}`, x.b64), pr = probe(f), v = pr.streams[0], dur = +pr.format.duration; shot(f, 0.2, `replaybuffer_${x.info.format}_start.png`); shot(f, Math.max(0, dur - 0.1), `replaybuffer_${x.info.format}_end.png`);
    ok(dur >= 1.9 && dur <= 2.6 && +v.nb_read_frames >= 45, `replay buffer: ${v.codec_name} ${v.width}x${v.height} ${dur} s, ${v.nb_read_frames} frames (asked for the last 2 s)`);
  }
}

ok(errs.length === 0, `page errors: ${errs.length ? [...new Set(errs)].slice(0, 6).join(' | ') : 'none'}`);
console.log(`files and frames in ${out}`);
await b.close(); srv.close();
process.exit(fails ? 1 : 0);
