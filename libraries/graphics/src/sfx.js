/**
 * lens-graphics/sfx.js: a procedural sound-effect designer for any game (no files, no network). Every sound is a recipe of layers rendered in code:
 * oscillators (sine, triangle, saw, square/pulse, all band-limited), filtered noise (white, pink, brown, crackle), modal partials (wood, metal, glass),
 * envelopes, pitch and filter sweeps or glides, FM, vibrato, tremolo, retriggers (rattles, debris, trills), distortion, echo and a reverb send. Each
 * play picks a seeded variant (pitch, timing, tone, grain differ), so repeats never sound identical; renders are cached. Spatial when `at` is given:
 * through lens mixer.js 3D sources (HRTF, doppler, occlusion, reverb zones, voice cap) when a mixer is passed, else a panner of its own.
 *
 *   import { createSfx } from 'lens-graphics/sfx.js';
 *   const sfx = createSfx({ mixer });                         // or createSfx() alone (starts on the first click / key press), or mixer.sfx()
 *   sfx.play('gun-rifle');                                    // a preset, never twice the same
 *   sfx.play('impact-metal', { at: crate, volume: 0.8 });     // from a three Object3D / Vector3 / {x,y,z}: 3D, follows the object
 *   sfx.play('coin', { pitch: 1 + combo * 0.06 });            // pitch = playback-rate ratio
 *   sfx.define('blaster', { ...sfx.presets['gun-laser'], pitch: 0.7, echo: { time: 0.12, feedback: 0.4, wet: 0.3 } });
 *   sfx.play({ layers: [{ src: 'square', freq: 880, to: 220, env: { a: 0.001, d: 0.2 } }] });   // or any recipe directly
 *   const buf = sfx.render('explosion-large', 3);             // AudioBuffer of seed 3 (cached)
 *
 * Options (all optional): mixer (a createMixer: buses, limiter, 3D), context (AudioContext without a mixer; default a new one), output (an AudioNode to play into
 * instead of the speakers, no mixer), bus ('sfx'; a preset's own bus wins, e.g. UI sounds use 'ui'), volume (1), variants (6 seeded variants per sound,
 * 3 for sounds over 1.5 s), maxVoices (24, without a mixer), autoStart (true), dom (window).
 * Returned: { context, presets (name -> recipe; add with define), names (preset names), volume (get/set), play(nameOrRecipe, { at, volume 1, pitch 1, seed,
 *   when (audio-clock time), bus, priority, refDistance, duck, output }) -> { stop(fade) } | null, define(name, recipe), render(nameOrRecipe, seed = 1) -> AudioBuffer,
 *   preload(names = all, variants = 2) -> Promise, update(dt, camera) (no mixer only: listener + followed objects; with a mixer call mixer.update), dispose() }.
 * Recipe: { layers: [layer...], level (peak after normalising, 0.8), volume (play gain, 1), pitch (ratio, 1), duration (auto from envelopes), drive (soft clip, 0),
 *   lowpass / highpass (Hz), echo { time, feedback 0.35, wet 0.3, tone 3000 }, reverb (wet) or { wet, size 0.5, damp 0.5 }, bus, priority (0), refDistance (4), duck (music + ambience dip to this gain while it plays, mixer only),
 *   vary { pitch 0.5 semitones, time 0.1, tone 0.12, gain 0.12 } (how far seeds differ) }.
 * Layer: { src: 'sine'|'triangle'|'saw'|'square'|'pulse'|'noise'|'pink'|'brown'|'crackle'|'modes', freq (440), to (end freq), sweep (s, the layer's length),
 *   glide [[t, Hz], ...] | notes [Hz...] with noteTime (0.08), duty (0.5), jitter (per-cycle period wobble, 0..0.5), fm { ratio, index, to }, vibrato [Hz, semitones],
 *   tremolo [Hz, depth], density (crackle impulses/s, 2000), modes [[ratio, gain, decay s]...], filter { type: lowpass|highpass|bandpass|notch|peaking, freq, q,
 *   to, time, glide, gain dB } or [filters], env { a 0.002, h 0, d 0.3, s 0, len, r 0.1 } (d = time to -60 dB; s > 0 holds until len then releases over r),
 *   gain (1), delay (s), pan (-1..1), drive, repeat { n, every, jitter 0..1, decay (gain per hit), pitch (± semitones), spread (± pan) } }.
 * Also exported: renderSfx(recipe, { seed = 1, sampleRate = 44100 }) -> { left, right, sampleRate, duration, peak } (pure JS, works in node), PRESETS, SURFACES.
 * Presets: impact-wood|metal|flesh|stone, step-grass|dirt|sand|rock|gravel|snow|mud|metal|wood|water, explosion-small|large|distant, gun-pistol|rifle|shotgun|laser,
 *   reload, click, swoosh, sword-hit, sword-draw, whoosh, magic-cast|heal|fire|ice, zap, coin, gem, powerup, jump, land, hurt, death, ui-hover|click|confirm|back|error,
 *   door-wood|metal|sliding, splash, drip, glass-break, and wildlife calls: bird-robin|chickadee|cuckoo|dove, woodpecker, cricket, frog, tree-frog, owl, gull, crow,
 *   wolf, dog-distant, cow.
 *
 * API: createSfx({ mixer, context, volume: 1 }) -> sfx (shell.sfx is one): play(nameOrRecipe, { at (Object3D | {x,y,z}: 3D), volume, pitch, seed }) -> { stop(fade) } | null,
 *   define(name, recipe), render(nameOrRecipe, seed) -> AudioBuffer, preload(names) -> Promise, presets, names, volume, update(dt, camera), dispose()
 *   renderSfx(recipe, { seed, sampleRate }) -> { left, right, sampleRate, duration, peak } (pure JS)
 *   presets: impact-wood|metal|flesh|stone, step-grass|dirt|sand|rock|gravel|snow|mud|metal|wood|water, explosion-small|large|distant, gun-pistol|rifle|shotgun|laser,
 *   reload, click, swoosh, sword-hit, sword-draw, whoosh, magic-cast|heal|fire|ice, zap, coin, gem, powerup, jump, land, hurt, death, ui-hover|click|confirm|back|error,
 *   door-wood|metal|sliding, splash, drip, glass-break, bird-robin|chickadee|cuckoo|dove, woodpecker, cricket, frog, tree-frog, owl, gull, crow, wolf, dog-distant, cow
 */

const TAU = Math.PI * 2;
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const bpv = (pts, t) => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const [t0, v0] = pts[i - 1], [t1, v1] = pts[i]; return v0 * Math.pow(v1 / v0, (t - t0) / (t1 - t0)); } return pts[pts.length - 1][1]; };
const blep = (t, dt) => t < dt ? (t /= dt, t + t - t * t - 1) : t > 1 - dt ? (t = (t - 1) / dt, t * t + t + t + 1) : 0;
const ENV = { a: 0.002, h: 0, d: 0.3, s: 0, r: 0.1 };
const envLen = e => e.s > 0 ? (e.len ?? e.a + e.h + e.d) + e.r : e.a + e.h + e.d;
const FT = { lp: 'lowpass', hp: 'highpass', bp: 'bandpass', peak: 'peaking' };

function coefs(c, type, f, q, g, sr) {   // RBJ biquad, normalised
  f = Math.max(10, Math.min(sr * 0.45, f)); const w = TAU * f / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * Math.max(0.05, q)), A = Math.pow(10, (g || 0) / 40);
  let b0, b1, b2, a0, a1 = -2 * cs, a2;
  if (type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a2 = 1 - al; }
  else if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a2 = 1 - al; }
  else if (type === 'notch') { b0 = 1; b1 = -2 * cs; b2 = 1; a0 = 1 + al; a2 = 1 - al; }
  else if (type === 'peaking') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  else { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a2 = 1 - al; }
  c.b0 = b0 / a0; c.b1 = b1 / a0; c.b2 = b2 / a0; c.a1 = a1 / a0; c.a2 = a2 / a0;
}

// ---- the renderer: a recipe + a seed -> two Float32Arrays, deterministic ------------------------------------------------------------------------------------
export function renderSfx(def, { seed = 1, sampleRate: sr = 44100 } = {}) {
  const r = rng((seed * 2654435761) ^ (def._h ??= hashStr(JSON.stringify(def.layers || []).slice(0, 400)))), rv = () => r() * 2 - 1;
  const V = { pitch: 0.5, time: 0.1, tone: 0.12, gain: 0.12, ...(def.vary === 0 ? { pitch: 0, time: 0, tone: 0, gain: 0 } : def.vary || {}) };
  const P = (def.pitch || 1) * Math.pow(2, rv() * V.pitch / 12), T = 1 + rv() * V.time, K = 1 + rv() * V.tone;
  const layers = def.layers || [];
  // plan every hit first (repeats, jitter), so the length is known
  const hits = []; let end = 0;
  for (const L of layers) {
    const env = { ...ENV, ...(L.env || {}) }; for (const k of ['a', 'h', 'd', 'r']) env[k] *= T; if (env.len != null) env.len *= T;
    const len = envLen(env), rp = L.repeat || { n: 1 }, n = Math.max(1, Math.round((rp.n || 1) + (rp.nJitter ? rv() * rp.nJitter : 0)));
    const g0 = (L.gain ?? 1) * (1 + rv() * V.gain), pl = Math.pow(2, rv() * V.pitch * 0.3 / 12);
    let at = (L.delay || 0) * T;
    for (let k = 0; k < n; k++) {
      if (k) at += (rp.every || 0.1) * T * (1 + (rp.jitter || 0) * rv() * 0.5);
      hits.push({ L, env, len, start: at, amp: g0 * Math.pow(rp.decay ?? 1, k), pm: P * pl * (rp.pitch ? Math.pow(2, rv() * rp.pitch / 12) : 1),
        pan: Math.max(-1, Math.min(1, (L.pan || 0) + (rp.spread ? rv() * rp.spread : 0))), seed: (r() * 4294967296) >>> 0 });
      end = Math.max(end, at + len);
    }
  }
  const rvb = typeof def.reverb === 'number' ? { wet: def.reverb } : def.reverb, ec = def.echo;
  if (rvb && rvb.wet > 0) end += 0.4 + 2.6 * (rvb.size ?? 0.5);
  if (ec && ec.wet > 0) end += ec.time * Math.min(12, Math.log(0.002) / Math.log(Math.max(0.05, ec.feedback ?? 0.35)));
  const N = Math.max(64, Math.ceil(Math.min(12, def.duration ?? end + 0.02) * sr)), left = new Float32Array(N), right = new Float32Array(N);
  for (const h of hits) voice(h, left, right, sr, K);
  // master: filters, drive, echo, reverb, normalise, trim the silent tail
  for (const [type, f] of [['lowpass', def.lowpass], ['highpass', def.highpass]]) if (f) for (const d of [left, right]) { const c = {}; coefs(c, type, f, 0.707, 0, sr); let z1 = 0, z2 = 0; for (let i = 0; i < N; i++) { const x = d[i], y = c.b0 * x + z1; z1 = c.b1 * x - c.a1 * y + z2; z2 = c.b2 * x - c.a2 * y; d[i] = y; } }
  for (const d of [left, right]) { let x1 = 0, y1 = 0; for (let i = 0; i < N; i++) { const x = d[i]; y1 = x - x1 + 0.9985 * y1; x1 = x; d[i] = y1; } }   // DC blocker (~10 Hz)
  if (def.drive) { let pk = 1e-9; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(left[i]), Math.abs(right[i])); const k = def.drive, nk = Math.tanh(k); for (const d of [left, right]) for (let i = 0; i < N; i++) d[i] = Math.tanh(k * d[i] / pk) / nk; }
  if (ec && ec.wet > 0) echo(left, right, sr, ec.time * T, ec.feedback ?? 0.35, ec.wet, ec.tone ?? 3000);
  if (rvb && rvb.wet > 0) freeverb(left, right, sr, rvb.wet, rvb.size ?? 0.5, rvb.damp ?? 0.5);
  let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(left[i]), Math.abs(right[i]));
  const lv = (def.level ?? 0.8) / (pk || 1), floor = pk * 5e-4; let last = 0;
  for (let i = 0; i < N; i++) { left[i] *= lv; right[i] *= lv; if (Math.abs(left[i]) > floor * lv || Math.abs(right[i]) > floor * lv) last = i; }
  const n2 = Math.min(N, last + Math.ceil(0.01 * sr)), fade = Math.ceil(0.008 * sr);
  for (let i = Math.max(0, n2 - fade); i < n2; i++) { const g = (n2 - i) / fade; left[i] *= g; right[i] *= g; }
  return { left: left.subarray(0, n2), right: right.subarray(0, n2), sampleRate: sr, duration: n2 / sr, peak: pk ? def.level ?? 0.8 : 0 };
}

function voice({ L, env, len, start, amp, pm, pan, seed }, left, right, sr, K) {
  const r = rng(seed), rv = () => r() * 2 - 1, n0 = Math.floor(start * sr), n = Math.min(Math.ceil(len * sr), left.length - n0);
  if (n <= 0) return;
  const src = L.src || 'sine', f0 = (L.freq ?? 440) * pm, f1 = (L.to ?? L.freq ?? 440) * pm, sweep = (L.sweep ?? len), glide = L.glide && L.glide.map(([t, f]) => [t, f * pm]);
  const notes = L.notes && L.notes.map(f => f * pm), nt = L.noteTime ?? 0.08, vib = L.vibrato, trem = L.tremolo, fm = L.fm, jit = L.jitter || 0, duty = L.duty ?? 0.5;
  const filters = (Array.isArray(L.filter) ? L.filter : L.filter ? [L.filter] : []).map(f => ({ type: FT[f.type] || f.type || 'lowpass', f0: f.freq * K, f1: (f.to ?? f.freq) * K, ft: f.time ?? len,
    glide: f.glide && f.glide.map(([t, v]) => [t, v * K]), q: f.q ?? 0.7, g: f.gain || 0, z1: 0, z2: 0, c: {} }));
  const modes = src === 'modes' ? (L.modes || [[1, 1, 0.3]]).map(([ra, g, d]) => ({ ra: ra * (1 + rv() * 0.015), g, k: Math.exp(-6.9 / (Math.max(0.005, d * (1 + rv() * 0.2)) * sr)), e: 1, ph: r() })) : null;
  const { a, h, d, s } = env, sl = env.len ?? a + h + d, kd = Math.exp(-6.9 / (Math.max(1e-4, d) * sr)), kr = Math.exp(-6.9 / (Math.max(1e-4, env.r) * sr));
  const gl = Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2, gr = Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2, dens = (L.density ?? 2000) / sr, drv = L.drive, ndrv = drv ? Math.tanh(drv) : 1;
  let ph = r(), mph = 0, f = f0, jf = 1, dec = 1, rel = 1, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if ((i & 7) === 0) {
      f = glide ? bpv(glide, t) : notes ? notes[Math.min(notes.length - 1, Math.floor(t / nt))] : f0 === f1 ? f0 : f0 * Math.pow(f1 / f0, Math.min(1, t / sweep));
      if (vib) f *= Math.pow(2, vib[1] * Math.sin(TAU * vib[0] * t) / 12);
      if ((i & 31) === 0) for (const F of filters) coefs(F.c, F.type, F.glide ? bpv(F.glide, t) : F.f0 === F.f1 ? F.f0 : F.f0 * Math.pow(F.f1 / F.f0, Math.min(1, t / F.ft)), F.q, F.g, sr);
    }
    const dt = Math.min(0.49, f * jf / sr);
    let x;
    switch (src) {
      case 'sine': case 'triangle': {
        const p = fm ? ph + (fm.index + ((fm.to ?? fm.index) - fm.index) * Math.min(1, t / len)) * Math.sin(TAU * mph) / TAU : ph;
        x = src === 'sine' ? Math.sin(TAU * p) : 4 * Math.abs(p - Math.floor(p) - 0.5) - 1; if (fm) mph = (mph + f * fm.ratio / sr) % 1; break; }
      case 'saw': x = 2 * ph - 1 - blep(ph, dt); break;
      case 'square': case 'pulse': x = (ph < duty ? 1 : -1) + blep(ph, dt) - blep((ph + 1 - duty) % 1, dt) + 1 - 2 * duty; break;   // minus its DC
      case 'pink': { const w = rv(); b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; x = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.2; b6 = w * 0.115926; break; }
      case 'brown': br = (br + 0.02 * rv()) / 1.02; x = br * 6; break;
      case 'crackle': x = r() < dens ? rv() * 4 : 0; break;
      case 'modes': { x = 0; for (const m of modes) { x += m.g * m.e * Math.sin(TAU * m.ph); m.ph = (m.ph + f * m.ra / sr) % 1; m.e *= m.k; } break; }
      default: x = rv();
    }
    if (src !== 'modes') { ph += dt; if (ph >= 1) { ph -= 1; if (jit) jf = 1 + rv() * jit; } }
    for (const F of filters) { const c = F.c, y = c.b0 * x + F.z1; F.z1 = c.b1 * x - c.a1 * y + F.z2; F.z2 = c.b2 * x - c.a2 * y; x = y; }
    let e;
    if (t < a) e = t / a; else if (t < a + h) e = 1; else { dec *= kd; e = s + (1 - s) * dec; if (s > 0 && t > sl) { rel *= kr; e *= rel; } }
    if (trem) e *= 1 - trem[1] * (0.5 + 0.5 * Math.sin(TAU * trem[0] * t));
    let y = x * e * amp; if (drv) y = Math.tanh(drv * y) / ndrv;
    left[n0 + i] += y * gl; right[n0 + i] += y * gr;
  }
}

function echo(L, R, sr, time, fb, wet, tone) {
  for (const [d, k] of [[L, 1], [R, 1.13]]) {
    const n = Math.max(1, Math.round(time * k * sr)), buf = new Float32Array(n), a = 1 - Math.exp(-TAU * tone / sr); let i0 = 0, lp = 0;
    for (let i = 0; i < d.length; i++) { const y = buf[i0]; lp += a * (y - lp); buf[i0] = d[i] + lp * fb; d[i] += y * wet; i0 = (i0 + 1) % n; }
  }
}
function freeverb(L, R, sr, wet, size, damp) {   // Jezar's Freeverb: 8 combs + 4 allpasses per side, tuned for 44.1 kHz and scaled
  const sc = sr / 44100, room = 0.7 + 0.28 * Math.min(1, size), dm = 0.2 + 0.6 * damp, d1 = 1 - dm, w = wet * 3, n = L.length;
  const side = sp => { const cb = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(c => new Float32Array(Math.round((c + sp) * sc))), ab = [556, 441, 341, 225].map(c => new Float32Array(Math.round((c + sp) * sc)));
    return { cb, ab, ci: new Int32Array(8), cf: new Float32Array(8), ai: new Int32Array(4), out: new Float32Array(n) }; };
  const inp = new Float32Array(n); for (let i = 0; i < n; i++) inp[i] = (L[i] + R[i]) * 0.015;
  const sides = [side(0), side(23)];
  for (const S of sides) {
    for (let k = 0; k < 8; k++) { const b = S.cb[k], len = b.length, o = S.out; let j = 0, f = 0;
      for (let i = 0; i < n; i++) { const y = b[j]; f = y * d1 + f * dm; b[j] = inp[i] + f * room; if (++j >= len) j = 0; o[i] += y; } }
    for (let k = 0; k < 4; k++) { const b = S.ab[k], len = b.length, o = S.out; let j = 0;
      for (let i = 0; i < n; i++) { const x = o[i], y = b[j]; b[j] = x + y * 0.5; o[i] = y - x; if (++j >= len) j = 0; } }
  }
  const oL = sides[0].out, oR = sides[1].out;
  for (let i = 0; i < n; i++) { L[i] += w * (oL[i] * 0.85 + oR[i] * 0.15); R[i] += w * (oR[i] * 0.85 + oL[i] * 0.15); }
}

// ---- presets ------------------------------------------------------------------------------------------------------------------------------------------------
const E = (a, d, h = 0, s = 0, len, r = 0.1) => ({ a, d, h, s, len, r });
const Fl = (type, freq, q = 0.7, to, time) => ({ type, freq, q, to, time });
const nz = (filter, env, o = {}) => ({ src: 'noise', filter, env, ...o });
const thump = (f0, f1, d, gain = 1, delay = 0) => ({ src: 'sine', freq: f0, to: f1, sweep: d * 0.6, env: E(0.001, d), gain, delay });
const tick = (f, d, gain = 1, delay = 0) => nz(Fl('highpass', f), E(0.0003, d), { gain, delay });
const clk = (f, d, delay = 0, gain = 1) => [tick(f * 1.5, 0.006, 0.8 * gain, delay), { src: 'modes', freq: f, modes: [[1, 1, d], [1.53, 0.6, d * 0.7], [2.37, 0.4, d * 0.5]], env: E(0.0002, d), gain: 0.5 * gain, delay }];
const step = (heel, gap, toe, x = {}) => ({ level: 0.55, vary: { pitch: 0.8, time: 0.15, tone: 0.18, gain: 0.2 }, refDistance: 3, ...x,
  layers: [...heel, ...heel.map(l => ({ ...l, delay: (l.delay || 0) + gap, gain: (l.gain ?? 1) * toe }))] });
const crk = (density, filter, env, gain = 1, o = {}) => ({ src: 'crackle', density, filter, env, gain, ...o });
const UIV = { pitch: 0.12, time: 0.03, tone: 0.04, gain: 0.05 };
const call = (o) => ({ level: 0.6, refDistance: 12, priority: -1, vary: { pitch: 1, time: 0.12, tone: 0.1, gain: 0.15 }, ...o });

export const SURFACES = ['grass', 'dirt', 'sand', 'rock', 'gravel', 'snow', 'mud', 'metal', 'wood', 'water'];
export const PRESETS = {
  // impacts
  'impact-wood': { level: 0.75, layers: [tick(2500, 0.012, 0.6), { src: 'modes', freq: 190, modes: [[1, 1, 0.16], [2.27, 0.55, 0.1], [3.9, 0.35, 0.07], [5.6, 0.2, 0.05]], env: E(0.0008, 0.25) },
    nz(Fl('bandpass', 900, 1.2), E(0.001, 0.06), { gain: 0.5 }), thump(120, 70, 0.08, 0.5)], reverb: { wet: 0.12, size: 0.3 } },
  'impact-metal': { level: 0.75, layers: [tick(3500, 0.01, 0.7), { src: 'modes', freq: 420, modes: [[1, 1, 1.1], [1.5, 0.3, 0.5], [2.76, 0.7, 0.8], [5.4, 0.5, 0.6], [8.93, 0.35, 0.4], [13.3, 0.2, 0.25]], env: E(0.0005, 1.4) },
    nz(Fl('bandpass', 2800, 2), E(0.0005, 0.05), { gain: 0.4 })], reverb: { wet: 0.18, size: 0.45 } },
  'impact-flesh': { level: 0.75, layers: [thump(110, 45, 0.16), nz(Fl('lowpass', 700, 0.8), E(0.001, 0.09), { src: 'pink', gain: 0.8 }), nz(Fl('bandpass', 1600, 1.5), E(0.0005, 0.035), { gain: 0.45 })], drive: 1.5, reverb: { wet: 0.08, size: 0.2 } },
  'impact-stone': { level: 0.78, layers: [thump(130, 55, 0.2, 0.9), nz(Fl('lowpass', 1300), E(0.001, 0.22), { src: 'brown' }), tick(3000, 0.015, 0.5),
    crk(900, Fl('bandpass', 3200, 1.5), E(0.001, 0.25), 1.2, { repeat: { n: 3, every: 0.07, jitter: 0.6, decay: 0.6 } })], reverb: { wet: 0.15, size: 0.35 } },
  // footsteps: a heel strike, then the toe
  'step-grass': step([nz(Fl('bandpass', 3000, 0.8), E(0.004, 0.07), { gain: 0.7 }), crk(2500, Fl('highpass', 2500), E(0.003, 0.08)), thump(85, 55, 0.05, 0.35)], 0.05, 0.6),
  'step-dirt': step([nz(Fl('lowpass', 1000), E(0.002, 0.06), { src: 'pink', gain: 0.9 }), thump(80, 50, 0.06, 0.6), crk(700, Fl('bandpass', 2200, 1), E(0.002, 0.06), 0.8)], 0.045, 0.45),
  'step-sand': step([nz(Fl('bandpass', 1500, 0.6), E(0.015, 0.12), { gain: 0.9 }), crk(4000, Fl('bandpass', 2500, 0.8), E(0.01, 0.12)), thump(70, 45, 0.07, 0.3)], 0.06, 0.7),
  'step-rock': step([tick(2800, 0.012, 0.9), thump(140, 80, 0.04, 0.5), { src: 'modes', freq: 1700, modes: [[1, 1, 0.04], [1.7, 0.5, 0.03]], env: E(0.0005, 0.05), gain: 0.25 }, nz(Fl('bandpass', 1200, 1), E(0.001, 0.03), { gain: 0.4 })], 0.04, 0.5),
  'step-gravel': step([crk(3500, Fl('bandpass', 3000, 0.8), E(0.003, 0.12), 1.4), nz(Fl('bandpass', 1800, 0.7), E(0.003, 0.08), { gain: 0.5 }), thump(90, 55, 0.05, 0.4)], 0.05, 0.75),
  'step-snow': step([crk(6000, Fl('lowpass', 3500), E(0.025, 0.12), 1.3), nz(Fl('lowpass', 1800, 0.6), E(0.02, 0.1), { src: 'pink', gain: 0.6 }), thump(70, 45, 0.06, 0.25)], 0.08, 0.8),
  'step-mud': step([nz(Fl('lowpass', 550, 1.5, 300), E(0.01, 0.14), { src: 'pink' }), { src: 'sine', freq: 260, to: 140, env: E(0.01, 0.08), gain: 0.3 }, crk(400, Fl('bandpass', 900, 2), E(0.02, 0.12))], 0.07, 0.6),
  'step-metal': step([tick(3500, 0.008, 0.8), { src: 'modes', freq: 380, modes: [[1, 1, 0.25], [2.6, 0.7, 0.2], [4.9, 0.5, 0.14], [7.3, 0.3, 0.1]], env: E(0.0005, 0.3), gain: 0.6 }, thump(110, 70, 0.05, 0.5)], 0.045, 0.5, { reverb: { wet: 0.15, size: 0.3 } }),
  'step-wood': step([tick(2000, 0.01, 0.5), { src: 'modes', freq: 150, modes: [[1, 1, 0.09], [2.4, 0.6, 0.07], [4.1, 0.3, 0.05]], env: E(0.0008, 0.1), gain: 0.8 }, nz(Fl('bandpass', 650, 1.2), E(0.001, 0.05), { gain: 0.6 })], 0.05, 0.55, { reverb: { wet: 0.1, size: 0.25 } }),
  'step-water': step([nz(Fl('bandpass', 900, 0.8, 1600), E(0.006, 0.16), { gain: 0.9 }), { src: 'sine', freq: 500, to: 1300, env: E(0.002, 0.03), gain: 0.25, delay: 0.03, repeat: { n: 3, every: 0.035, jitter: 0.7, pitch: 5, decay: 0.7 } },
    nz(Fl('lowpass', 400), E(0.004, 0.1), { src: 'brown', gain: 0.6 })], 0.08, 0.6),
  // explosions
  'explosion-small': { level: 0.85, priority: 3, refDistance: 10, duck: 0.7, layers: [nz(Fl('highpass', 900), E(0.0005, 0.04)), nz(Fl('lowpass', 2200, 0.7, 180, 1), E(0.002, 1.1), { src: 'brown', gain: 1.6 }), thump(75, 30, 0.6, 1.1),
    crk(300, Fl('bandpass', 2600, 1), E(0.05, 0.9), 1.2, { delay: 0.05 })], drive: 2, reverb: { wet: 0.25, size: 0.5 } },
  'explosion-large': { level: 0.9, priority: 4, refDistance: 25, duck: 0.45, vary: { pitch: 0.8, time: 0.12, tone: 0.15, gain: 0.15 }, layers: [nz(Fl('highpass', 600), E(0.0005, 0.08), { gain: 1.1 }), nz(Fl('lowpass', 1800, 0.7, 70, 3.2), E(0.003, 3.6), { src: 'brown', gain: 2 }),
    nz(Fl('lowpass', 500, 0.9, 60, 2.5), E(0.05, 2), { src: 'brown', gain: 1.2, delay: 0.15, repeat: { n: 3, every: 0.5, jitter: 0.6, decay: 0.7 } }), thump(55, 22, 1.4, 1.4),
    crk(220, Fl('bandpass', 2000, 0.9), E(0.1, 2.2), 1.4, { delay: 0.1 })], drive: 3, reverb: { wet: 0.35, size: 0.85 } },
  'explosion-distant': { level: 0.7, refDistance: 60, layers: [nz(Fl('lowpass', 420, 0.8, 90, 2.5), E(0.03, 2.8), { src: 'brown', gain: 2 }), { ...thump(48, 26, 1.6, 0.9), env: E(0.02, 1.6) }],
    lowpass: 900, echo: { time: 0.42, feedback: 0.42, wet: 0.45, tone: 600 }, reverb: { wet: 0.3, size: 0.9 } },
  // guns
  'gun-pistol': { level: 0.85, priority: 3, refDistance: 8, layers: [nz(Fl('highpass', 2000), E(0.0002, 0.012), { gain: 1.2 }), nz(Fl('bandpass', 1100, 0.9), E(0.0005, 0.09), { gain: 1.2 }), thump(160, 60, 0.07),
    { src: 'modes', freq: 3200, modes: [[1, 1, 0.03], [1.6, 0.6, 0.02]], env: E(0.0003, 0.04), gain: 0.2, delay: 0.045 }], drive: 4, reverb: { wet: 0.22, size: 0.5 } },
  'gun-rifle': { level: 0.88, priority: 3, refDistance: 12, layers: [nz(Fl('highpass', 3000), E(0.0002, 0.008), { gain: 1.5 }), nz(Fl('bandpass', 750, 0.8), E(0.0005, 0.16), { gain: 1.3 }), thump(100, 40, 0.2, 1.2),
    nz(Fl('lowpass', 1200, 0.7, 300, 0.8), E(0.01, 0.9), { src: 'pink', gain: 0.35, delay: 0.02 })], drive: 5, echo: { time: 0.14, feedback: 0.3, wet: 0.25, tone: 1800 }, reverb: { wet: 0.28, size: 0.6 } },
  'gun-shotgun': { level: 0.9, priority: 3, refDistance: 12, layers: [nz(Fl('highpass', 1500), E(0.0003, 0.02), { gain: 1.2 }), nz(Fl('lowpass', 2800, 0.7, 500, 0.3), E(0.001, 0.3), { src: 'pink', gain: 1.6 }), thump(80, 32, 0.32, 1.4)],
    drive: 5, reverb: { wet: 0.3, size: 0.65 } },
  'gun-laser': { level: 0.7, vary: { pitch: 1.5, time: 0.1, tone: 0.1, gain: 0.1 }, layers: [{ src: 'square', duty: 0.35, freq: 1900, to: 240, sweep: 0.16, vibrato: [40, 0.2], filter: Fl('lowpass', 7000, 1, 1500, 0.16), env: E(0.001, 0.12, 0.09), gain: 0.7 },
    { src: 'sine', freq: 3800, to: 480, sweep: 0.16, env: E(0.001, 0.1, 0.06), gain: 0.25 }, tick(4000, 0.004, 0.3)], echo: { time: 0.07, feedback: 0.2, wet: 0.08 } },
  'reload': { level: 0.6, layers: [...clk(2400, 0.04), nz(Fl('bandpass', 2500, 1.5), E(0.03, 0.12), { gain: 0.25, delay: 0.12 }), ...clk(1300, 0.06, 0.45, 1.2), thump(140, 90, 0.04, 0.4, 0.45),
    ...clk(2000, 0.035, 0.72), nz(Fl('bandpass', 3000, 1), E(0.01, 0.05), { gain: 0.3, delay: 0.74 }), ...clk(1700, 0.05, 0.82, 1.1)], reverb: { wet: 0.08, size: 0.2 } },
  'click': { level: 0.45, layers: clk(2600, 0.03) },
  // blades and air
  'swoosh': { level: 0.6, layers: [nz(Fl('bandpass', 500, 1.8, 2600, 0.12), E(0.09, 0.18), { src: 'pink' }), { src: 'sine', freq: 700, to: 1100, sweep: 0.12, env: E(0.08, 0.12), gain: 0.06 }] },
  'sword-hit': { level: 0.75, layers: [tick(4000, 0.01, 0.8), { src: 'modes', freq: 1450, modes: [[1, 1, 0.9], [1.47, 0.7, 0.7], [2.31, 0.6, 0.6], [3.6, 0.4, 0.4], [5.3, 0.25, 0.3]], env: E(0.0005, 1) },
    nz(Fl('bandpass', 3500, 1.5), E(0.0005, 0.08), { gain: 0.5 }), { src: 'sine', freq: 2900, fm: { ratio: 1.41, index: 2.5, to: 0 }, env: E(0.0005, 0.6), gain: 0.3 }], reverb: { wet: 0.2, size: 0.5 } },
  'sword-draw': { level: 0.6, layers: [nz(Fl('bandpass', 3000, 6, 6500, 0.5), E(0.05, 0.4, 0.15), { gain: 0.8 }), { src: 'sine', freq: 2400, to: 3400, vibrato: [9, 0.3], env: E(0.05, 0.5), gain: 0.15 },
    { src: 'modes', freq: 3000, modes: [[1, 1, 0.6], [1.6, 0.5, 0.4]], env: E(0.001, 0.6), gain: 0.4, delay: 0.45 }], reverb: { wet: 0.15, size: 0.4 } },
  'whoosh': { level: 0.6, layers: [nz({ type: 'bandpass', freq: 250, q: 1.2, glide: [[0, 250], [0.25, 1300], [0.55, 300]] }, E(0.22, 0.35), { src: 'pink' })] },
  // magic
  'magic-cast': { level: 0.65, layers: [nz(Fl('bandpass', 400, 1.5, 3500, 0.5), E(0.25, 0.4), { src: 'pink', gain: 0.7 }), { src: 'sine', freq: 600, to: 2400, sweep: 0.5, fm: { ratio: 3.01, index: 1.5 }, vibrato: [7, 0.3], env: E(0.15, 0.5), gain: 0.35 },
    { src: 'sine', freq: 1200, fm: { ratio: 2, index: 1 }, env: E(0.002, 0.25), gain: 0.25, delay: 0.1, repeat: { n: 8, every: 0.05, jitter: 0.3, pitch: 12, decay: 0.92, spread: 0.8 } }], reverb: { wet: 0.4, size: 0.7 } },
  'magic-heal': { level: 0.6, vary: { pitch: 0.2, time: 0.05, tone: 0.08, gain: 0.1 }, layers: [...[523, 659, 784, 1047].map((f, i) => ({ src: 'sine', freq: f, fm: { ratio: 2, index: 0.6, to: 0 }, env: E(0.01, 0.9), gain: 0.5, delay: i * 0.09, tremolo: [6, 0.2] })),
    { src: 'triangle', freq: 1047, vibrato: [5, 0.15], env: E(0.3, 0.8), gain: 0.2 }], reverb: { wet: 0.5, size: 0.8 } },
  'magic-fire': { level: 0.75, layers: [nz(Fl('lowpass', 300, 0.8, 2200, 0.35), E(0.06, 0.8), { src: 'brown', gain: 1.6 }), nz(Fl('bandpass', 800, 0.7, 2000, 0.3), E(0.08, 0.5), { src: 'pink', gain: 0.6 }),
    crk(600, Fl('highpass', 1500), E(0.05, 0.9), 1.2), thump(90, 50, 0.25, 0.5)], drive: 1.8, reverb: { wet: 0.2, size: 0.5 } },
  'magic-ice': { level: 0.65, layers: [tick(5000, 0.02, 0.7), { src: 'modes', freq: 2900, modes: [[1, 1, 0.6], [2.17, 0.6, 0.4], [3.41, 0.4, 0.3]], env: E(0.0005, 0.6), gain: 0.5, repeat: { n: 7, every: 0.06, jitter: 0.6, pitch: 9, decay: 0.85, spread: 0.9 } },
    nz(Fl('highpass', 6000), E(0.1, 0.5), { gain: 0.25 })], reverb: { wet: 0.45, size: 0.75 } },
  'zap': { level: 0.7, layers: [crk(1500, Fl('highpass', 2000), E(0.002, 0.35), 1.2), { src: 'sine', freq: 180, fm: { ratio: 7.3, index: 6, to: 2 }, env: E(0.002, 0.3), gain: 0.6 }, { src: 'saw', freq: 95, jitter: 0.3, filter: Fl('bandpass', 1200, 1.5), env: E(0.002, 0.3), gain: 0.5 }], drive: 3 },
  // pickups and moves
  'coin': { level: 0.55, vary: { pitch: 0.2, time: 0.05, tone: 0.05, gain: 0.08 }, layers: [{ src: 'square', notes: [988, 1319], noteTime: 0.075, filter: Fl('lowpass', 5000), env: E(0.002, 0.4), gain: 0.5 },
    { src: 'sine', notes: [1976, 2637], noteTime: 0.075, env: E(0.002, 0.3), gain: 0.25 }] },
  'gem': { level: 0.55, vary: { pitch: 0.3, time: 0.05, tone: 0.05, gain: 0.08 }, layers: [{ src: 'sine', notes: [1319, 1661, 1976, 2637], noteTime: 0.05, fm: { ratio: 3, index: 1, to: 0.2 }, env: E(0.002, 0.6), gain: 0.6 },
    { src: 'modes', freq: 5200, modes: [[1, 1, 0.2], [1.5, 0.5, 0.15]], env: E(0.001, 0.2), gain: 0.15, delay: 0.15, repeat: { n: 4, every: 0.05, jitter: 0.5, pitch: 7, decay: 0.8, spread: 0.7 } }], reverb: { wet: 0.25, size: 0.5 } },
  'powerup': { level: 0.55, vary: { pitch: 0.2, time: 0.05, tone: 0.05, gain: 0.08 }, layers: [{ src: 'square', freq: 260, to: 1040, sweep: 0.55, tremolo: [16, 0.6], filter: Fl('lowpass', 3000), env: E(0.01, 0.3, 0.5), gain: 0.5 },
    { src: 'triangle', freq: 520, to: 2080, sweep: 0.55, env: E(0.01, 0.3, 0.5), gain: 0.4 }], reverb: { wet: 0.15, size: 0.4 } },
  'jump': { level: 0.5, layers: [{ src: 'triangle', freq: 260, to: 620, sweep: 0.14, env: E(0.004, 0.18), gain: 0.7 }, nz(Fl('bandpass', 900, 1, 2200, 0.15), E(0.02, 0.12), { src: 'pink', gain: 0.35 })] },
  'land': { level: 0.6, layers: [thump(95, 50, 0.12), nz(Fl('lowpass', 600), E(0.002, 0.09), { src: 'pink', gain: 0.7 }), crk(1200, Fl('bandpass', 2500, 1), E(0.003, 0.07), 0.5)] },
  'hurt': { level: 0.7, layers: [thump(130, 60, 0.12), nz(Fl('bandpass', 1400, 1.2), E(0.001, 0.06), { gain: 0.6 }), { src: 'square', freq: 520, to: 260, sweep: 0.15, filter: Fl('lowpass', 2000), env: E(0.002, 0.17), gain: 0.3 }], drive: 2 },
  'death': { level: 0.65, layers: [{ src: 'saw', freq: 440, to: 55, sweep: 1, vibrato: [6, 0.6], filter: Fl('lowpass', 2400, 1, 300, 1.1), env: E(0.005, 0.4, 0, 0.6, 0.9, 0.3), gain: 0.6 }, thump(90, 40, 0.3, 0.9, 0.9),
    nz(Fl('lowpass', 500), E(0.05, 1), { src: 'brown', gain: 0.4 })], reverb: { wet: 0.3, size: 0.6 } },
  // UI (on the ui bus)
  'ui-hover': { bus: 'ui', level: 0.25, vary: UIV, layers: [{ src: 'sine', freq: 2200, env: E(0.002, 0.03) }, tick(6000, 0.004, 0.3)] },
  'ui-click': { bus: 'ui', level: 0.4, vary: UIV, layers: [tick(3000, 0.006, 0.8), { src: 'sine', freq: 1500, to: 1100, env: E(0.0005, 0.05), gain: 0.6 }] },
  'ui-confirm': { bus: 'ui', level: 0.4, vary: UIV, layers: [{ src: 'sine', notes: [784, 1175], noteTime: 0.07, fm: { ratio: 2, index: 0.8, to: 0 }, env: E(0.003, 0.3) }, { src: 'triangle', notes: [392, 587], noteTime: 0.07, env: E(0.003, 0.25), gain: 0.3 }], reverb: { wet: 0.12, size: 0.3 } },
  'ui-back': { bus: 'ui', level: 0.4, vary: UIV, layers: [{ src: 'sine', notes: [880, 587], noteTime: 0.07, fm: { ratio: 2, index: 0.8, to: 0 }, env: E(0.003, 0.25) }, { src: 'triangle', notes: [440, 294], noteTime: 0.07, env: E(0.003, 0.2), gain: 0.3 }], reverb: { wet: 0.12, size: 0.3 } },
  'ui-error': { bus: 'ui', level: 0.4, vary: UIV, layers: [180, 191].map(f => ({ src: 'square', freq: f, filter: Fl('lowpass', 1400), env: E(0.004, 0.06, 0.07), gain: 0.6, repeat: { n: 2, every: 0.13 } })) },
  // doors
  'door-wood': { level: 0.7, layers: [{ src: 'saw', glide: [[0, 70], [0.25, 130], [0.55, 95], [0.7, 120]], jitter: 0.25, filter: Fl('bandpass', 1100, 4), env: E(0.05, 0.25, 0.45), gain: 0.5 },
    { src: 'modes', freq: 95, modes: [[1, 1, 0.25], [2.1, 0.6, 0.15], [3.4, 0.4, 0.1]], env: E(0.001, 0.3), delay: 0.85 }, thump(80, 45, 0.2, 0.8, 0.85), ...clk(2200, 0.03, 0.88, 0.7)], reverb: { wet: 0.2, size: 0.4 } },
  'door-metal': { level: 0.75, layers: [{ src: 'sine', glide: [[0, 620], [0.4, 760], [0.7, 690]], jitter: 0.05, vibrato: [5, 0.4], filter: Fl('bandpass', 700, 2), env: E(0.08, 0.3, 0.5), gain: 0.3 },
    { src: 'saw', freq: 140, jitter: 0.3, filter: Fl('bandpass', 500, 2), env: E(0.08, 0.3, 0.5), gain: 0.3 },
    { src: 'modes', freq: 160, modes: [[1, 1, 1.2], [2.7, 0.7, 0.9], [5.1, 0.5, 0.6], [8.2, 0.3, 0.4]], env: E(0.0005, 1.3), delay: 0.9 }, thump(70, 40, 0.3, 1, 0.9), ...clk(1800, 0.04, 0.93)], reverb: { wet: 0.3, size: 0.6 } },
  'door-sliding': { level: 0.65, layers: [nz(Fl('bandpass', 1800, 1, 900, 0.5), E(0.01, 0.4, 0.05), { gain: 0.6 }), { src: 'saw', freq: 85, to: 110, filter: Fl('lowpass', 500), env: E(0.05, 0.2, 0.35), gain: 0.4 },
    thump(110, 60, 0.1, 0.8, 0.55), tick(2500, 0.01, 0.4, 0.55)], reverb: { wet: 0.15, size: 0.4 } },
  // water and glass
  'splash': { level: 0.7, layers: [nz(Fl('lowpass', 4000, 0.7, 500, 0.5), E(0.003, 0.55)), thump(120, 60, 0.12, 0.6),
    { src: 'sine', freq: 350, to: 1100, sweep: 0.04, env: E(0.002, 0.04), gain: 0.35, delay: 0.06, repeat: { n: 10, every: 0.05, jitter: 0.8, pitch: 7, decay: 0.85, spread: 0.7 } }], reverb: { wet: 0.1, size: 0.3 } },
  'drip': { level: 0.5, layers: [{ src: 'sine', freq: 900, to: 2000, sweep: 0.02, env: E(0.001, 0.07) }, { src: 'sine', freq: 1400, to: 1700, env: E(0.001, 0.03), gain: 0.3 }], echo: { time: 0.18, feedback: 0.35, wet: 0.3 }, reverb: { wet: 0.3, size: 0.6 } },
  'glass-break': { level: 0.75, layers: [nz(Fl('highpass', 2500), E(0.0005, 0.08)), { src: 'modes', freq: 3200, modes: [[1, 1, 0.25], [1.73, 0.6, 0.2], [2.41, 0.5, 0.15], [3.3, 0.3, 0.1]], env: E(0.0005, 0.3), gain: 0.5, repeat: { n: 14, every: 0.035, jitter: 0.9, pitch: 10, decay: 0.88, spread: 0.9 } },
    { src: 'modes', freq: 4200, modes: [[1, 1, 0.2], [1.6, 0.5, 0.15]], env: E(0.0005, 0.25), gain: 0.3, delay: 0.3, repeat: { n: 6, every: 0.08, jitter: 0.8, pitch: 8, decay: 0.8, spread: 0.9 } }, nz(Fl('highpass', 4000), E(0.01, 0.4), { gain: 0.3 })], reverb: { wet: 0.2, size: 0.4 } },
  // wildlife (what audio.js beds play around the listener; usable alone: sfx.play('owl', { at: tree }))
  'bird-robin': call({ layers: [{ src: 'sine', glide: [[0, 2600], [0.05, 3400], [0.09, 2900]], vibrato: [30, 0.6], env: E(0.008, 0.1), repeat: { n: 6, every: 0.13, jitter: 0.25, pitch: 5, decay: 0.95, nJitter: 2 } }] }),
  'bird-chickadee': call({ layers: [{ src: 'sine', glide: [[0, 3950], [0.25, 3900]], env: E(0.03, 0.15, 0.1) }, { src: 'sine', glide: [[0, 3350], [0.3, 3250]], env: E(0.03, 0.2, 0.1), delay: 0.32 }] }),
  'bird-cuckoo': call({ lowpass: 2500, reverb: { wet: 0.3, size: 0.7 }, layers: [650, 520].map((f, i) => ({ src: 'sine', freq: f, to: f * 0.97, fm: { ratio: 1, index: 0.3 }, env: E(0.02, 0.15, 0.08), delay: i * 0.3 })) }),
  'bird-dove': call({ layers: [{ src: 'sine', glide: [[0, 380], [0.15, 460], [0.5, 420]], tremolo: [7, 0.5], filter: Fl('lowpass', 1200), env: E(0.05, 0.25, 0.25), repeat: { n: 3, every: 0.75, jitter: 0.1, decay: 0.9 } }] }),
  'woodpecker': call({ reverb: { wet: 0.3, size: 0.6 }, layers: [{ src: 'modes', freq: 900, modes: [[1, 1, 0.02], [2.3, 0.5, 0.015]], env: E(0.0003, 0.02), repeat: { n: 18, every: 0.045, jitter: 0.05, decay: 0.97 } },
    nz(Fl('bandpass', 1100, 3), E(0.0003, 0.015), { gain: 0.5, repeat: { n: 18, every: 0.045, jitter: 0.05, decay: 0.97 } })] }),
  'cricket': call({ level: 0.4, refDistance: 4, layers: [{ src: 'sine', freq: 4400, env: E(0.002, 0.012), repeat: { n: 4, every: 0.025 } }] }),
  'frog': call({ layers: [{ src: 'saw', freq: 220, jitter: 0.1, filter: [Fl('bandpass', 650, 3), Fl('peaking', 1300, 2)], tremolo: [32, 0.9], env: E(0.02, 0.15, 0.1), repeat: { n: 3, every: 0.35, jitter: 0.2, pitch: 1 } }] }),
  'tree-frog': call({ layers: [{ src: 'square', freq: 1900, duty: 0.3, filter: Fl('bandpass', 2200, 2), tremolo: [60, 1], env: E(0.005, 0.06, 0.03), repeat: { n: 2, every: 0.12, decay: 0.9 } }] }),
  'owl': call({ lowpass: 1200, reverb: { wet: 0.35, size: 0.7 }, layers: [[0, 0.2], [0.6, 0.12], [0.85, 0.12], [1.1, 0.4]].map(([t, h]) => ({ src: 'sine', glide: [[0, 380], [0.08, 410], [0.35, 390]], fm: { ratio: 1, index: 0.3 }, env: E(0.04, 0.2, h), delay: t })) }),
  'gull': call({ layers: [{ src: 'saw', glide: [[0, 1300], [0.12, 1900], [0.35, 1100]], vibrato: [22, 0.8], jitter: 0.04, filter: [Fl('bandpass', 2000, 2), { type: 'peaking', freq: 3200, q: 3, gain: 8 }], env: E(0.02, 0.15, 0.25), gain: 0.7 },
    { src: 'saw', glide: [[0, 1500], [0.1, 1200]], jitter: 0.04, filter: Fl('bandpass', 1800, 2), env: E(0.01, 0.08, 0.04), delay: 0.5, gain: 0.5, repeat: { n: 4, every: 0.16, jitter: 0.2, decay: 0.9, nJitter: 1 } }] }),
  'crow': call({ drive: 2, layers: [{ src: 'saw', glide: [[0, 600], [0.2, 480]], jitter: 0.15, filter: Fl('bandpass', 1100, 2), env: E(0.01, 0.12, 0.12), repeat: { n: 3, every: 0.35, jitter: 0.15, decay: 0.9, nJitter: 1 } }] }),
  'wolf': call({ level: 0.55, refDistance: 40, reverb: { wet: 0.45, size: 0.9 }, echo: { time: 0.5, feedback: 0.3, wet: 0.25, tone: 1500 }, layers: [
    { src: 'sine', glide: [[0, 330], [0.35, 560], [1.6, 600], [2.4, 470]], vibrato: [5, 0.25], fm: { ratio: 2, index: 0.4 }, env: E(0.3, 0.6, 1.5), filter: Fl('lowpass', 1500) },
    { src: 'triangle', glide: [[0, 660], [0.35, 1120], [1.6, 1200], [2.4, 940]], vibrato: [5, 0.25], env: E(0.3, 0.6, 1.5), gain: 0.12 }] }),
  'dog-distant': call({ refDistance: 30, lowpass: 1200, reverb: { wet: 0.4, size: 0.7 }, echo: { time: 0.35, feedback: 0.25, wet: 0.2, tone: 1000 }, layers: [
    { src: 'saw', freq: 350, to: 250, jitter: 0.2, filter: Fl('bandpass', 700, 1.5), env: E(0.005, 0.12), repeat: { n: 2, every: 0.28, jitter: 0.2, nJitter: 1 } }, nz(Fl('bandpass', 800, 1), E(0.005, 0.08), { gain: 0.4, repeat: { n: 2, every: 0.28, jitter: 0.2 } })] }),
  'cow': call({ refDistance: 30, lowpass: 1800, reverb: { wet: 0.3, size: 0.6 }, layers: [{ src: 'saw', glide: [[0, 140], [0.4, 165], [1.2, 120]], jitter: 0.02, vibrato: [4, 0.15],
    filter: { type: 'bandpass', freq: 400, q: 2.5, glide: [[0, 400], [0.4, 700], [1.2, 400]] }, env: E(0.15, 0.4, 0.8) }] }),
};
for (const s of SURFACES) PRESETS['step-' + s].surface = s;

// ---- playback -------------------------------------------------------------------------------------------------------------------------------------------
export function createSfx(opts = {}) {
  const o = { mixer: null, context: null, output: null, bus: 'sfx', volume: 1, variants: 6, maxVoices: 24, autoStart: true, dom: typeof window !== 'undefined' ? window : null, ...opts };
  const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  const mixer = o.mixer, ctx = mixer ? mixer.context : o.context || (AC ? new AC() : null), sr = ctx ? ctx.sampleRate : 44100;
  const presets = { ...PRESETS }, cache = new Map(), keys = new WeakMap(), lastSeed = new Map(), durOf = new Map(), voices = [];
  let volume = o.volume, cached = 0, uid = 0, out = null;
  const api = { context: ctx, presets, get names() { return Object.keys(presets); }, get volume() { return volume; }, set volume(v) { volume = Math.max(0, +v || 0); },
    play, define, render, preload, update, dispose };
  if (ctx && !mixer) {
    if (o.output) out = o.output;
    else { out = ctx.createDynamicsCompressor(); out.threshold.value = -6; out.knee.value = 4; out.ratio.value = 12; out.attack.value = 0.002; out.release.value = 0.15; out.connect(ctx.destination); }
  }
  const offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
  const resume = () => { if (ctx && !offline && ctx.state === 'suspended' && ctx.resume) ctx.resume(); };
  const gesture = () => { resume(); for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.removeEventListener(e, gesture); };
  if (ctx && !mixer && !o.output && o.autoStart && o.dom) for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.addEventListener(e, gesture);

  function define(name, recipe) { presets[name] = recipe; for (const k of [...cache.keys()]) if (k.startsWith(name + '#')) { cached -= cache.get(k).length; cache.delete(k); } return api; }
  const keyOf = def => { let k = keys.get(def); if (!k) keys.set(def, k = '~' + (++uid)); return k; };
  function resolve(x) { if (typeof x === 'string') { const d = presets[x]; return d ? [d, x] : [null]; } return x && x.layers ? [x, keyOf(x)] : [null]; }
  function render(x, seed = 1) {
    const [def, key] = resolve(x); if (!def) return null;
    const ck = key + '#' + seed; let buf = cache.get(ck);
    if (buf) { cache.delete(ck); cache.set(ck, buf); return buf; }   // most recently used last
    const r = renderSfx(def, { seed, sampleRate: sr }), n = r.left.length;
    buf = ctx ? ctx.createBuffer(2, n, sr) : typeof AudioBuffer !== 'undefined' ? new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: sr }) : null;
    if (!buf) return null;
    buf.copyToChannel(r.left, 0); buf.copyToChannel(r.right, 1);
    cache.set(ck, buf); cached += n; durOf.set(key, n / sr);
    for (const [k, b] of cache) { if (cached < 6e6) break; cache.delete(k); cached -= b.length; }   // ~6M frames (48 MB) at most
    return buf;
  }
  function preload(names = Object.keys(presets), variants = 2) {
    const jobs = []; for (const n of names) for (let s = 1; s <= variants; s++) jobs.push([n, s]);
    return new Promise(res => { const go = () => { const t = Date.now(); while (jobs.length && Date.now() - t < 8) render(...jobs.shift()); jobs.length ? setTimeout(go, 0) : res(api); }; go(); });
  }

  const pos = (t, into) => { const e = t && t.isObject3D && t.matrixWorld && t.parent ? t.matrixWorld.elements : null, s = e ? null : t && t.position && t.position.x !== undefined ? t.position : t;
    if (e) { into.x = e[12]; into.y = e[13]; into.z = e[14]; } else { into.x = s.x || 0; into.y = s.y || 0; into.z = s.z || 0; } return into; };
  function play(x, p = {}) {
    const [def, key] = resolve(x);
    if (!def) { if (typeof x === 'string') console.warn('lens sfx: no preset "' + x + '"'); return null; }
    if (!ctx) return null;
    resume();
    let seed = p.seed, jit = seed == null;
    if (jit) { const nv = Math.max(1, (durOf.get(key) ?? 0) > 1.5 ? Math.min(3, o.variants) : o.variants), last = lastSeed.get(key); let s;
      do s = 1 + Math.floor(Math.random() * nv); while (nv > 1 && s === last); lastSeed.set(key, s); seed = s; }
    const buf = render(def === presets[key] ? key : def, seed); if (!buf) return null;
    const rate = (p.pitch ?? 1) * (jit ? Math.pow(2, (Math.random() * 2 - 1) * 0.15 * ((def.vary && def.vary.pitch) ?? 0.5) / 12) : 1);
    const vol = (p.volume ?? 1) * (def.volume ?? 1) * volume * (jit ? 1 + (Math.random() * 2 - 1) * 0.08 : 1), bus = p.bus || def.bus || o.bus, t = p.when ?? ctx.currentTime + 0.005;
    const make = (c, dest, when) => { const s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; s.connect(dest); s.start(when); return { duration: buf.duration / rate, stop: tt => { try { s.stop(tt); } catch (e) { /* already stopped */ } } }; };
    if (mixer) return mixer.play(make, { bus, priority: p.priority ?? def.priority ?? 0, volume: vol, at: t, duck: p.duck ?? def.duck, position: p.at || undefined, spatial: { refDistance: p.refDistance ?? def.refDistance ?? 4 } });
    // no mixer: own voice cap and panner
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i].end <= ctx.currentTime) voices.splice(i, 1);
    if (voices.length >= o.maxVoices) { let w = 0; for (let i = 1; i < voices.length; i++) if (voices[i].pr < voices[w].pr || (voices[i].pr === voices[w].pr && voices[i].start < voices[w].start)) w = i; voices[w].stop(0.02); }
    const g = ctx.createGain(); g.gain.value = vol; let pan = null;
    if (p.at) { pan = ctx.createPanner(); pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = p.refDistance ?? def.refDistance ?? 4; pan.maxDistance = 500; g.connect(pan); pan.connect(p.output || out); }
    else g.connect(p.output || out);
    const v = make(ctx, g, t), dur = v.duration;
    const h = { pr: p.priority ?? def.priority ?? 0, start: t, end: t + dur + 0.05, at: p.at, pan, p: { x: 0, y: 0, z: 0 },
      stop(fade = 0.05) { const n = ctx.currentTime; g.gain.setTargetAtTime(0, n, fade / 3); v.stop(n + fade * 3); const i = voices.indexOf(h); if (i >= 0) voices.splice(i, 1); } };
    if (pan) place(h, true);
    voices.push(h);
    return h;
  }
  function place(h, snap) { pos(h.at, h.p); const P = h.pan, t = ctx.currentTime; if (P.positionX) for (const [k, v] of [['positionX', h.p.x], ['positionY', h.p.y], ['positionZ', h.p.z]]) snap ? P[k].setValueAtTime(v, t) : P[k].setTargetAtTime(v, t, 0.02); else P.setPosition(h.p.x, h.p.y, h.p.z); }
  function update(dt, camera) {
    if (!ctx || mixer) return;
    for (const h of voices) if (h.pan && h.at && (h.at.isObject3D || h.at.isVector3)) place(h, false);
    if (!camera) return;
    const L = ctx.listener, e = camera.matrixWorld.elements, t = ctx.currentTime, v = [['positionX', e[12]], ['positionY', e[13]], ['positionZ', e[14]], ['forwardX', -e[8]], ['forwardY', -e[9]], ['forwardZ', -e[10]], ['upX', e[4]], ['upY', e[5]], ['upZ', e[6]]];
    if (L.positionX) for (const [k, x] of v) L[k].setTargetAtTime(x, t, 0.02); else { L.setPosition(e[12], e[13], e[14]); L.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]); }
  }
  function dispose() {
    for (const h of [...voices]) h.stop(0.02);
    if (o.dom) for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.removeEventListener(e, gesture);
    cache.clear(); if (ctx && !mixer && !o.context && !o.output && ctx.close) ctx.close();
  }
  return api;
}
