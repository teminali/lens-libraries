// Headless check of music.js and mixer.js: renders every style offline in Chromium and measures it; checks the stems follow intensity, the limiter holds,
// doppler bends pitch for a passing source, reverb zones differ, the voice cap steals, and ducking dips the music bus.
//   node tools/check-music.mjs [graphics dir]        (prints a table and ok / FAIL lines; exit code 1 on a failure)
import { chromium } from '/Users/teminali/Documents/lens/lenscode/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); if (u === '/blank.html') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<!doctype html><title>t</title>'); }
  const f = path.join(root, u); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(fs.readFileSync(f)); }).listen(0);
const port = srv.address().port;
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
await p.goto(`http://127.0.0.1:${port}/blank.html`);
if (process.argv.includes('--stems')) {   // per-stem loudness table (each stem soloed at intensity 1), for balancing styles
  const t = await p.evaluate(async () => { const M = await import('/src/music.js'); const o = {};
    for (const style of M.MUSIC_STYLES) { o[style] = {}; for (const s of M.STEMS) o[style][s] = Math.round((await M.renderMusic({ style, seed: 7, seconds: 6, intensity: 1, solo: s })).rmsDb * 10) / 10;
      o[style].all = Math.round((await M.renderMusic({ style, seed: 7, seconds: 6, intensity: 1 })).rmsDb * 10) / 10; } return o; });
  console.log('style'.padEnd(20), [...Object.keys(Object.values(t)[0])].map(k => k.padStart(7)).join(''));
  for (const [s, v] of Object.entries(t)) console.log(s.padEnd(20), Object.values(v).map(x => String(x).padStart(7)).join(''));
  await b.close(); srv.close(); process.exit(0);
}
const res = await p.evaluate(async () => {
  const M = await import('/src/music.js'), X = await import('/src/mixer.js');
  const out = { styles: {}, danger: {}, mix: {} }, f2 = v => Math.round(v * 100) / 100;
  const chroma = (buf, pcs) => {    // share of pitched energy (100..2000 Hz, 1.3 Hz bins) on the key's scale tones; 7/12 = 58% would be noise
    const N = 32768, d0 = buf.getChannelData(0), d1 = buf.getChannelData(1), sr = buf.sampleRate, E = new Float64Array(12), re = new Float64Array(N), im = new Float64Array(N);
    for (let s0 = sr; s0 + N < buf.length; s0 += N) {
      for (let i = 0; i < N; i++) { re[i] = (d0[s0 + i] + d1[s0 + i]) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
      for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
      for (let len = 2; len <= N; len <<= 1) { const a = -2 * Math.PI / len; for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(a * k), s = Math.sin(a * k), xr = re[i + k + len / 2] * c - im[i + k + len / 2] * s, xi = re[i + k + len / 2] * s + im[i + k + len / 2] * c; re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi; re[i + k] += xr; im[i + k] += xi; } }
      for (let k = 1; k < N / 2; k++) { const f = k * sr / N; if (f < 100 || f > 2000) continue; E[((Math.round(12 * Math.log2(f / 440)) + 69) % 12 + 12) % 12] += re[k] * re[k] + im[k] * im[k]; }
    }
    const tot = E.reduce((a, b) => a + b, 0); return pcs.reduce((a, p) => a + E[p], 0) / tot;
  };
  for (const style of M.MUSIC_STYLES) {
    const lo = await M.renderMusic({ style, seed: 7, seconds: 10, intensity: 0.2 }), t0 = performance.now(), hi = await M.renderMusic({ style, seed: 7, seconds: 10, intensity: 0.95 }), speed = 10 / ((performance.now() - t0) / 1000);
    const dLo = await M.renderMusic({ style, seed: 7, seconds: 6, intensity: 0.3, solo: 'danger' }), dHi = await M.renderMusic({ style, seed: 7, seconds: 6, intensity: 0.95, solo: 'danger' });
    const bars = 60 / hi.tempo * 4; // RMS per bar of the loud render: does it move like music (beats, sections) or sit flat?
    const perBar = []; for (let t = 1; t + bars <= 10; t += bars) perBar.push(f2(X.measure(hi.buffer, t, t + bars).rmsDb));
    const mid = await M.renderMusic({ style, seed: 7, seconds: 10, intensity: 0.6 });
    const pitched = await M.renderMusic({ style, seed: 7, seconds: 10, intensity: 0.6, mute: ['perc'] });
    out.styles[style] = { speed: f2(speed), inKey: f2(chroma(mid.buffer, mid.scale) * 100), inKeyPitched: f2(chroma(pitched.buffer, pitched.scale) * 100), key: hi.key, tempo: hi.tempo, chords: hi.chords.join(' '), lo: { rmsDb: f2(lo.rmsDb), peakDb: f2(lo.peakDb), nan: lo.nan }, hi: { rmsDb: f2(hi.rmsDb), peakDb: f2(hi.peakDb), nan: hi.nan }, perBar,
      dangerLo: f2(dLo.rmsDb), dangerHi: f2(dHi.rmsDb) };
  }
  // a state change mid-render lands on a bar line, and a stinger plays
  { const r = await M.renderMusic({ style: 'synthwave', seed: 3, seconds: 12, state: 'explore', events: [{ at: 4, state: 'boss' }] }); const bar = 60 / r.tempo * 4;
    out.transition = { tempo: r.tempo, before: f2(X.measure(r.buffer, 1, 4).rmsDb), after: f2(X.measure(r.buffer, 9, 12).rmsDb), bar: f2(bar) }; }
  // the limiter: 12 full-scale square waves into the sfx bus must not pass the ceiling
  { const sr = 44100, off = new OfflineAudioContext(2, sr * 2, sr), mx = X.createMixer({ context: off, autoStart: false, volumes: { master: 1, sfx: 1 } });
    for (let i = 0; i < 12; i++) { const o = off.createOscillator(); o.type = 'square'; o.frequency.value = 55 * (i + 1); o.connect(mx.bus('sfx')); o.start(0); }
    const buf = await off.startRendering(); const m = X.measure(buf); out.limiter = { peak: m.peak, peakDb: f2(m.peakDb), rmsDb: f2(m.rmsDb), nan: m.nan }; }
  // doppler: a 440 Hz tone on a source passing 3 m in front of the listener at 30 m/s; the mixer is stepped like a game loop (60 updates a second)
  async function pass(doppler) {
    const sr = 44100, secs = 4, off = new OfflineAudioContext(2, sr * secs, sr), mx = X.createMixer({ context: off, autoStart: false, reverb: null, volumes: { master: 1, sfx: 1 }, limiter: false });
    const car = { position: { x: -60, y: 0, z: -3 } }, cam = { position: { x: 0, y: 0, z: 0 } };
    const src = mx.spatial(car, { bus: 'sfx', doppler, panningModel: 'equalpower', refDistance: 5 });
    const o = off.createOscillator(); o.frequency.value = 440; o.connect(src.input); o.start(0);
    const dt = 128 * 6 / sr, ratios = [];
    for (let t = dt; t < secs; t += dt) off.suspend(t).then(() => { car.position.x = -60 + 30 * off.currentTime; mx.update(dt, cam); ratios.push([off.currentTime, src.dopplerRatio]); off.resume(); });
    const buf = await off.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1);
    const freq = (a, b) => { let n = 0, prev = 0, first = -1, last = -1; for (let i = Math.floor(a * sr); i < b * sr; i++) { const v = L[i] + R[i]; if (prev < 0 && v >= 0) { if (first < 0) first = i; last = i; n++; } prev = v; } return (n - 1) / ((last - first) / sr); };
    return { approach: f2(freq(0.6, 1.4)), recede: f2(freq(2.8, 3.6)), ratioApproach: f2(ratios.find(r => r[0] > 1)[1]), ratioRecede: f2(ratios.find(r => r[0] > 3.2)[1]) };
  }
  out.doppler = { on: await pass(1), off: await pass(0), expected: { approach: f2(440 * 343 / (343 - 30 * 0.99)), recede: f2(440 * 343 / (343 + 30 * 0.99)) } };
  // reverb zones: a click in a room, a hall, a cave; the time the tail takes to fall 40 dB below its peak
  out.reverb = {};
  for (const type of ['room', 'hall', 'cave', 'outdoors']) {
    const sr = 44100, off = new OfflineAudioContext(2, sr * 6, sr), mx = X.createMixer({ context: off, autoStart: false, reverb: type, limiter: false, volumes: { master: 1, sfx: 1 } });
    const b1 = off.createBuffer(1, 64, sr); b1.getChannelData(0)[0] = 1; const s = off.createBufferSource(); s.buffer = b1; s.connect(mx.bus('sfx')); s.start(0.1);
    const buf = await off.startRendering(), d = buf.getChannelData(0); let pk = 0, pi = 0; for (let i = Math.floor(0.11 * sr); i < d.length; i++) if (Math.abs(d[i]) > pk) { pk = Math.abs(d[i]); pi = i; }
    let lastLoud = 0; const thr = pk * 0.01; for (let i = Math.floor(0.11 * sr); i < d.length; i++) if (Math.abs(d[i]) > thr) lastLoud = i;
    out.reverb[type] = f2((lastLoud - 0.1 * sr) / sr);
  }
  // voice cap: 40 sounds into a cap of 16, half low priority; then one important sound must get in
  { const sr = 44100, off = new OfflineAudioContext(2, sr, sr), mx = X.createMixer({ context: off, autoStart: false, maxVoices: 16 });
    const make = (c, o, t) => { const s = c.createOscillator(); s.connect(o); s.start(t); s.stop(t + 0.5); return 0.5; };
    let refused = 0; for (let i = 0; i < 40; i++) if (!mx.play(make, { priority: i % 2 ? 0 : 1 })) refused++;
    const vip = mx.play(make, { priority: 5 }); out.voices = { active: mx.activeVoices(), refused, vipGotIn: !!vip }; }
  // ducking: a steady tone on the music bus, a 1 s voice line at 1 s; the music level during the line vs before
  { const sr = 44100, off = new OfflineAudioContext(2, sr * 3.5, sr), mx = X.createMixer({ context: off, autoStart: false, limiter: false, reverb: null, volumes: { master: 1, music: 1, voice: 0 } });
    const o = off.createOscillator(); o.frequency.value = 220; o.connect(mx.bus('music')); o.start(0);
    mx.play((c, dst, t) => { const s = c.createOscillator(); s.connect(dst); s.start(t); s.stop(t + 1); return 1; }, { bus: 'voice', at: 1 });
    const buf = await off.startRendering(); out.duck = { before: f2(X.measure(buf, 0.3, 0.9).rmsDb), during: f2(X.measure(buf, 1.3, 1.9).rmsDb), after: f2(X.measure(buf, 3, 3.4).rmsDb) }; }
  // WAV export
  { const r = await M.renderMusic({ style: 'chiptune', seed: 2, seconds: 2 }); const ab = r.wav(); const v = new DataView(ab); out.wav = { bytes: ab.byteLength, riff: String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)), rate: v.getUint32(24, true) }; }
  // the realtime path: createMusic on a live context runs its scheduler without errors for a moment
  { const mu = M.createMusic({ style: 'tropical', seed: 5 }); await mu.mixer.context.resume(); await new Promise(r => setTimeout(r, 1500)); mu.setState('combat'); mu.stinger('discover'); await new Promise(r => setTimeout(r, 3000));
    const amb = mu.mixer.audio({ wind: 0.6, jungle: 0 }); mu.mixer.analyser('ambience'); await new Promise(r => setTimeout(r, 800)); const ambDb = f2(20 * Math.log10(mu.mixer.levels().ambience.rms + 1e-9)); amb.dispose();
    out.live = { ambienceFromAudioJs: ambDb, state: mu.state, intensity: mu.intensity, bar: mu.position.bar, time: f2(mu.mixer.context.currentTime) }; mu.dispose(); }
  return out;
});
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
console.log('style'.padEnd(20), 'key'.padEnd(18), 'bpm', ' rms@0.2  pk@0.2 | rms@0.95 pk@0.95 | danger 0.3 -> 0.95 | rms per bar @0.95');
for (const [s, v] of Object.entries(res.styles)) console.log(s.padEnd(20), v.key.padEnd(18), String(v.tempo).padEnd(3), String(v.lo.rmsDb).padStart(7), String(v.lo.peakDb).padStart(7), '|', String(v.hi.rmsDb).padStart(7), String(v.hi.peakDb).padStart(7), '|', String(v.dangerLo).padStart(8), '->', String(v.dangerHi).padStart(7), '|', v.perBar.join(' '), '\n  chords:', v.chords, ' | in-key energy @0.6: full mix', v.inKey + '%, without drums', v.inKeyPitched + '% | offline render x' + v.speed + ' realtime @0.95');
for (const [s, v] of Object.entries(res.styles)) {
  ok(!v.lo.nan && !v.hi.nan, `${s}: no NaN`);
  ok(v.hi.rmsDb > -30 && v.lo.rmsDb > -40, `${s}: audible (rms ${v.lo.rmsDb} / ${v.hi.rmsDb} dBFS)`);
  ok(v.hi.peakDb <= 0 && v.lo.peakDb <= 0, `${s}: no clipping (peak ${v.lo.peakDb} / ${v.hi.peakDb} dBFS)`);
  ok(v.hi.rmsDb > v.lo.rmsDb + 2, `${s}: louder and fuller at high intensity (+${(v.hi.rmsDb - v.lo.rmsDb).toFixed(1)} dB)`);
  // 78%: a mistuned stem lands near the 58% noise floor; chiptune sits lowest (~81%) because pulse waves have strong out-of-scale 5th harmonics and its short low bass notes are spectrally wide
  ok(v.inKeyPitched > 78, `${s}: energy of the pitched stems on the key's scale ${v.inKeyPitched}% (full mix with drums ${v.inKey}%; noise would be 58%)`);
  ok(v.dangerHi > v.dangerLo + 20, `${s}: danger layer rises with intensity (${v.dangerLo} -> ${v.dangerHi} dBFS)`);
}
ok(res.transition.after > res.transition.before + 2, `state explore -> boss at 4 s: ${res.transition.before} -> ${res.transition.after} dBFS (bar ${res.transition.bar} s)`);
ok(res.limiter.peak <= 0.99 && !res.limiter.nan, `limiter: 12 full-scale squares peak ${res.limiter.peak.toFixed(4)} (${res.limiter.peakDb} dBFS), rms ${res.limiter.rmsDb}`);
const D = res.doppler; console.log('doppler', JSON.stringify(D));
ok(D.on.approach > 465 && D.on.recede < 415, `doppler on: approach ${D.on.approach} Hz, recede ${D.on.recede} Hz (expected ~${D.expected.approach} / ~${D.expected.recede})`);
ok(Math.abs(D.off.approach - 440) < 3 && Math.abs(D.off.recede - 440) < 3, `doppler off: ${D.off.approach} / ${D.off.recede} Hz`);
console.log('reverb tail to -40 dB (s)', JSON.stringify(res.reverb));
ok(res.reverb.cave > res.reverb.hall && res.reverb.hall > res.reverb.room, 'reverb: cave > hall > room');
ok(res.voices.active === 16 && res.voices.vipGotIn, `voice cap: ${res.voices.active} active of 16, ${res.voices.refused} refused, important sound got in: ${res.voices.vipGotIn}`);
ok(res.duck.during < res.duck.before - 6 && Math.abs(res.duck.after - res.duck.before) < 1.5, `ducking: music ${res.duck.before} -> ${res.duck.during} -> ${res.duck.after} dBFS`);
ok(res.wav.riff === 'RIFF' && res.wav.rate === 44100 && res.wav.bytes > 300000, `wav: ${res.wav.bytes} bytes, ${res.wav.riff}, ${res.wav.rate} Hz`);
ok(res.live.state === 'combat' && res.live.time > 2 && res.live.ambienceFromAudioJs > -50, `live: ${JSON.stringify(res.live)}`);
// the demo: a real click on a style (a user gesture starts the audio), intensity up, a few seconds of play, then a screenshot (--shot <file.png>)
const shot = process.argv.includes('--shot') ? process.argv[process.argv.indexOf('--shot') + 1] : null;
if (shot) {
  const b2 = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const d = await b2.newPage({ viewport: { width: 960, height: 540 } }); const derr = []; d.on('pageerror', e => derr.push(e.message)); d.on('console', m => m.type() === 'error' && derr.push(m.text()));
  await d.goto(`http://127.0.0.1:${port}/demos/music.html`); await d.waitForFunction(() => window.__frames > 3, null, { timeout: 60000 }).catch(() => derr.push('no frames'));
  await d.click('#style-synthwave'); await d.$eval('#int', el => { el.value = 0.85; el.dispatchEvent(new Event('input')); });
  await d.waitForTimeout(6000);
  const st = await d.evaluate(() => ({ ctx: window.__mixer.context.state, t: window.__mixer.context.currentTime, lv: window.__mixer.levels().master.rms, bar: window.__music().position.bar, frames: window.__frames }));
  await d.screenshot({ path: shot }); await b2.close();
  ok(!derr.length, `demo: ${shot} (audio ${st.ctx}, ${st.t.toFixed(1)} s, master rms ${(20 * Math.log10(st.lv + 1e-9)).toFixed(1)} dB, bar ${st.bar}, ${st.frames} frames)` + (derr.length ? ' ERRORS: ' + derr.join(' | ').slice(0, 500) : ''));
}
ok(!errs.length, 'no console errors' + (errs.length ? ': ' + errs.join(' | ').slice(0, 600) : ''));
await b.close(); srv.close(); process.exit(fails ? 1 : 0);
