/**
 * lens-graphics/music.js: adaptive game music from code, for the browser's Web Audio API (no samples, no network).
 *
 * One line gives a game a looping score in a chosen style, written from a seed (key, scale, tempo, two chord progressions, motifs, bass and drum patterns),
 * played as six stems (pad, bass, perc, arp, lead, danger) that fade in and out with one `intensity` number and with named states (explore, combat, boss,
 * victory, defeat, calm). State changes land on the next bar line; stingers land on the next beat. Inside: a polyphonic synth (oscillator stacks, unison
 * detune, ADSR, filter envelope, LFO), FM bells, Karplus-Strong plucked strings, pads, drum synthesis (kick, snare, clap, hats, ride, crash, toms, taiko
 * boom, heartbeat, chip noise), and a look-ahead sequencer on the audio clock (tempo, swing, 16th steps). Output goes through lens mixer.js (music bus,
 * limiter). render() makes a WAV offline.
 *
 *   import { createMusic } from 'lens-graphics/music.js';
 *   const music = createMusic({ style: 'synthwave', seed: 42 });   // plays from the first click / key press; or pass { mixer } to share one mixer
 *   music.intensity = 0.8;                                         // 0..1: pad -> +bass -> +perc -> +arp -> +lead -> +danger, faded smoothly
 *   music.setState('boss');                                        // on the next bar: explore | combat | boss | victory | defeat | calm
 *   music.stinger('discover');                                     // on the next beat: victory | defeat | hit | discover | danger | levelup
 *   const { wav, rmsDb, peakDb } = await music.render(30);          // offline: wav() -> ArrayBuffer of a 16-bit WAV
 *   music.analyser.getByteFrequencyData(bins);                     // for a visualiser
 *
 * Options (all optional): style ('synthwave'; MUSIC_STYLES: tropical, orchestral-tension, synthwave, chiptune, ambient-space, eastern (pentatonic: plucked zither, bamboo flute, strings, taiko; calm films and legends), horror, action-rock), seed (1),
 * mixer (a createMixer; default: a new one), context (AudioContext for that new mixer), bus ('music'), volume (0.85), state ('explore'), intensity (the state's:
 * explore 0.38, combat 0.78, boss 1, victory 0.3, defeat 0.12 (muffled), calm 0.15), tempo (the style's, from the seed), autoPlay (true), autoStart (true: resume audio on the first gesture).
 * Returned: { mixer, context, style, seed, key ('D minor'), tempo, chords (['Dm', 'Bb', ...]), intensity (get/set), state, play(), stop(fade = 1),
 *   setIntensity(v, seconds = 2), setState(name), stinger(name), setStyle(style, seed?) (cross-fades on the next bar), stemLevels() -> { stem: 0..1 target },
 *   position { bar, beat, section }, on('bar' | 'beat' | 'state', fn) -> off, analyser (AnalyserNode), render(seconds, { intensity, state, solo, mute, events }),
 *   dispose() }.
 * Also exported: renderMusic({ style, seed, seconds, intensity, state, solo (one stem), mute (['perc', ...]), events [{ at, intensity?, state?, stinger? }], sampleRate })
 *   -> Promise<{ buffer, rms, peak, rmsDb, peakDb, nan, key, tempo, wav() }>, createSynth(ctx, out, preset | SYNTH_PRESETS key, { reverb, delay })
 *   -> { note(midi, time, dur, vel), chord(midis, time, dur, vel) }, createDrums(ctx, out, kit) -> { hit(name, time, vel) }, createSequencer({ context, tempo,
 *   swing, onStep(step, time, stepDur) }) -> { start(at), stop(), scheduleUntil(t), nextBeat(), nextBar() }, SYNTH_PRESETS, MUSIC_STYLES, STEMS.
 */
import { createMixer, impulseResponse, measure, encodeWAV } from './mixer.js';

export const STEMS = ['pad', 'bass', 'perc', 'arp', 'lead', 'danger'];
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const mod = (a, n) => ((a % n) + n) % n;
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], locrian: [0, 1, 3, 5, 6, 8, 10] };
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], NOTE_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const REL_MAJOR = { major: 0, minor: 3, harmonicMinor: 3, dorian: 10, phrygian: 8, lydian: 7, mixolydian: 5, locrian: 1 };   // semitones up to the relative major: picks sharps or flats

// ---- shared buffers per context: white noise, a metallic bank (six square waves, as in a classic drum machine) and plucked strings --------------------------
const CACHE = new WeakMap();
function bank(ctx) {
  let c = CACHE.get(ctx); if (c) return c;
  const sr = ctx.sampleRate, len = sr * 2, white = ctx.createBuffer(1, len, sr), metal = ctx.createBuffer(1, len, sr), w = white.getChannelData(0), m = metal.getChannelData(0);
  let s = 98765; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
  const F = [205.3, 304.4, 369.6, 522.7, 540, 800];
  for (let i = 0; i < len; i++) { w[i] = r() * 0.7; let x = 0; for (const f of F) x += ((i * f / sr) % 1) < 0.5 ? 1 : -1; m[i] = x / 6 * 0.6 + w[i] * 0.25; }
  c = { white, metal, ks: new Map(), waves: {} }; CACHE.set(ctx, c); return c;
}
function pulseWave(ctx, duty) {
  const b = bank(ctx); if (b.waves[duty]) return b.waves[duty];
  const N = 48, re = new Float32Array(N), im = new Float32Array(N);
  for (let n = 1; n < N; n++) re[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
  return (b.waves[duty] = ctx.createPeriodicWave(re, im));
}
function ksBuffer(ctx, midi, decay, bright) {   // Karplus-Strong: a burst of noise circulating in a delay line one period long, averaged each pass
  const b = bank(ctx), key = midi + ':' + decay + ':' + bright; if (b.ks.has(key)) return b.ks.get(key);
  const sr = ctx.sampleRate, f = mtof(midi), N = Math.max(2, Math.round(sr / f - 0.5)), len = Math.floor(sr * 2.2), buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0), line = new Float32Array(N);
  let s = 4242 + midi * 31; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
  let prev = 0; for (let i = 0; i < N; i++) { prev = prev + bright * (r() - prev); line[i] = prev; }
  let idx = 0, pk = 1e-6, dc = 0; for (let i = 0; i < len; i++) { const nx = idx + 1 === N ? 0 : idx + 1, v = line[idx]; dc += 0.001 * (v - dc); d[i] = v - dc; line[idx] = decay * 0.5 * (v + line[nx]); idx = nx; if (Math.abs(d[i]) > pk) pk = Math.abs(d[i]); }
  for (let i = 0; i < len; i++) d[i] *= 0.9 / pk;
  const out = { buf, rate: f / (sr / (N + 0.5)) }; b.ks.set(key, out); return out;
}

// ---- synth -------------------------------------------------------------------------------------------------------------------------------------------------
// a: attack, d: decay, s: sustain (0..1), r: release (s); filter.env is Hz added at the peak; lfo.pitch in cents, lfo.filter in Hz, lfo.amp 0..1 (tremolo)
export const SYNTH_PRESETS = {
  pad: { osc: ['sawtooth', 'sawtooth'], ratios: [1, 0.5], unison: 3, detune: 14, gain: 0.05, a: 0.8, d: 1, s: 0.85, r: 1.4, filter: { freq: 700, q: 0.7, env: 900, a: 1, d: 2, s: 0.5 }, lfo: { rate: 0.17, filter: 300 }, send: 0.6, max: 8 },
  warmPad: { osc: ['triangle', 'sawtooth'], unison: 2, detune: 9, gain: 0.06, a: 1.6, d: 1, s: 0.9, r: 2.4, filter: { freq: 900, q: 0.5, env: 600, a: 2, d: 2, s: 0.6 }, lfo: { rate: 0.11, filter: 250, pitch: 4 }, send: 0.8, max: 10 },
  strings: { osc: ['sawtooth'], unison: 4, detune: 11, gain: 0.05, a: 0.4, d: 0.5, s: 0.85, r: 0.7, filter: { freq: 1600, q: 0.6, env: 900, a: 0.5, d: 1, s: 0.5 }, lfo: { rate: 5.2, pitch: 6 }, send: 0.6, max: 12 },
  lowStrings: { osc: ['sawtooth'], unison: 3, detune: 9, gain: 0.07, a: 0.08, d: 0.3, s: 0.7, r: 0.25, filter: { freq: 500, q: 0.8, env: 900, a: 0.06, d: 0.3, s: 0.3 }, send: 0.4, max: 6 },
  spiccato: { osc: ['sawtooth'], unison: 3, detune: 10, gain: 0.07, a: 0.008, d: 0.11, s: 0, r: 0.07, filter: { freq: 900, q: 1, env: 1800, a: 0.008, d: 0.1, s: 0 }, send: 0.45, max: 8 },
  tremolo: { osc: ['sawtooth'], unison: 3, detune: 28, gain: 0.04, a: 0.6, d: 0.5, s: 0.9, r: 0.8, filter: { freq: 1800, q: 1.5, env: 600, a: 0.5, d: 1, s: 0.5 }, lfo: { rate: 13, amp: 0.8 }, send: 0.8, max: 9 },
  brass: { osc: ['sawtooth', 'sawtooth'], unison: 2, detune: 6, gain: 0.06, a: 0.07, d: 0.3, s: 0.75, r: 0.35, filter: { freq: 400, q: 1.2, env: 2400, a: 0.09, d: 0.4, s: 0.45 }, lfo: { rate: 5, pitch: 5 }, send: 0.5, max: 8 },
  synthBass: { osc: ['sawtooth', 'square'], ratios: [1, 0.5], gain: 0.11, a: 0.004, d: 0.22, s: 0.35, r: 0.07, filter: { freq: 180, q: 5, env: 1300, a: 0.004, d: 0.16, s: 0.12 }, max: 2 },
  subBass: { osc: ['sine', 'triangle'], gain: 0.2, a: 0.01, d: 0.3, s: 0.8, r: 0.15, max: 2 },
  rockBass: { osc: ['sawtooth'], gain: 0.12, a: 0.004, d: 0.2, s: 0.6, r: 0.06, filter: { freq: 400, q: 1, env: 900, a: 0.005, d: 0.1, s: 0.2 }, drive: 2, max: 2 },
  leadSaw: { osc: ['sawtooth', 'square'], unison: 2, detune: 8, gain: 0.045, a: 0.01, d: 0.3, s: 0.7, r: 0.25, filter: { freq: 1100, q: 2, env: 2400, a: 0.01, d: 0.35, s: 0.4 }, lfo: { rate: 5.5, pitch: 9 }, send: 0.35, delay: 0.35, max: 3 },
  arpSaw: { osc: ['sawtooth'], gain: 0.05, a: 0.003, d: 0.13, s: 0, r: 0.08, filter: { freq: 600, q: 6, env: 2400, a: 0.003, d: 0.11, s: 0 }, send: 0.3, delay: 0.4, max: 6 },
  square: { osc: ['pulse25'], gain: 0.05, a: 0.002, d: 0.08, s: 0.75, r: 0.04, lfo: { rate: 6, pitch: 14 }, max: 3 },
  chipArp: { osc: ['pulse12'], gain: 0.04, a: 0.001, d: 0.05, s: 0.6, r: 0.02, max: 4 },
  triBass: { osc: ['triangle'], gain: 0.19, a: 0.001, d: 0.05, s: 0.9, r: 0.02, max: 1 },
  pluck: { kind: 'pluck', gain: 0.22, decay: 0.996, bright: 0.55, r: 0.3, send: 0.3, delay: 0.3, max: 8 },
  pizz: { kind: 'pluck', gain: 0.3, decay: 0.982, bright: 0.3, r: 0.15, send: 0.55, max: 8 },
  bell: { kind: 'fm', ratio: 3.5, index: 2.4, gain: 0.07, decay: 2.6, send: 0.6, delay: 0.4, max: 8 },
  musicBox: { kind: 'fm', ratio: 5, index: 1.2, gain: 0.06, decay: 1.4, send: 0.8, max: 8 },
  marimba: { kind: 'fm', ratio: 4, index: 1.1, gain: 0.11, decay: 0.32, send: 0.3, max: 8 },
  steelPan: { kind: 'fm', ratio: 2, index: 0.9, gain: 0.08, decay: 0.9, send: 0.35, delay: 0.3, max: 6 },
  flute: { osc: ['triangle', 'sine'], ratios: [1, 2], gain: 0.07, a: 0.06, d: 0.2, s: 0.8, r: 0.2, lfo: { rate: 5, pitch: 9 }, send: 0.5, delay: 0.3, max: 2 },
  guitar: { osc: ['sawtooth', 'sawtooth'], unison: 2, detune: 12, gain: 0.04, a: 0.003, d: 0.15, s: 0.55, r: 0.06, filter: { freq: 2200, q: 0.7 }, drive: 6, max: 6 },
  drone: { osc: ['sine', 'triangle'], unison: 3, detune: 24, gain: 0.08, a: 3, d: 1, s: 1, r: 3, filter: { freq: 500, q: 2, env: 200, a: 3, d: 2, s: 1 }, lfo: { rate: 0.07, filter: 220 }, send: 0.8, max: 8 },
  theremin: { osc: ['sine'], gain: 0.06, a: 0.25, d: 0.1, s: 0.9, r: 0.6, lfo: { rate: 6.3, pitch: 32 }, send: 0.7, delay: 0.5, max: 1 },
};
export function createSynth(ctx, dest, preset = 'pad', sends = {}) {
  const P = typeof preset === 'string' ? (SYNTH_PRESETS[preset] || SYNTH_PRESETS.pad) : preset;
  const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const out = g(P.gain ?? 0.1);
  if (P.drive) { const sh = ctx.createWaveShaper(), c = new Float32Array(1024), k = P.drive; for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); } sh.curve = c; out.connect(sh); sh.connect(dest); }
  else out.connect(dest);
  if (P.send && sends.reverb) { const s = g(P.send); out.connect(s); s.connect(sends.reverb); }
  if (P.delay && sends.delay) { const s = g(P.delay); out.connect(s); s.connect(sends.delay); }
  let lfo = null, lp = null, lf = null, la = null;
  if (P.lfo) { lfo = ctx.createOscillator(); lfo.frequency.value = P.lfo.rate; lfo.start(); if (P.lfo.pitch) { lp = g(P.lfo.pitch); lfo.connect(lp); } if (P.lfo.filter) { lf = g(P.lfo.filter); lfo.connect(lf); } if (P.lfo.amp) { la = g(P.lfo.amp / 2); lfo.connect(la); } }
  const active = [];
  const setType = (o, t) => { if (t === 'pulse25') o.setPeriodicWave(pulseWave(ctx, 0.25)); else if (t === 'pulse12') o.setPeriodicWave(pulseWave(ctx, 0.125)); else o.type = t; };
  function steal(t) {
    for (let i = active.length - 1; i >= 0; i--) if (active[i].end <= t) active.splice(i, 1);
    while (active.length >= (P.max || 8)) { const v = active.shift(); v.vca.gain.cancelScheduledValues(t); v.vca.gain.setTargetAtTime(0, t, 0.01); }
  }
  function note(midi, t, dur = 0.25, vel = 0.8) {
    steal(t);
    const f = mtof(midi), vca = g(0), end = t + dur;
    let tail = vca, stopAt;
    if (P.kind === 'pluck') {
      const ks = ksBuffer(ctx, Math.round(midi), P.decay ?? 0.996, P.bright ?? 0.5), src = ctx.createBufferSource(); src.buffer = ks.buf; src.playbackRate.value = ks.rate * mtof(midi) / mtof(Math.round(midi));
      src.connect(vca); vca.gain.setValueAtTime(vel, t); vca.gain.setTargetAtTime(0, end, (P.r ?? 0.3) / 3);
      stopAt = Math.min(t + 2.2, end + (P.r ?? 0.3) * 2); src.start(t); src.stop(stopAt); src.onended = () => vca.disconnect();
    } else if (P.kind === 'fm') {
      const car = ctx.createOscillator(), mo = ctx.createOscillator(), mg = g(0), dev = Math.min(9000, P.index * f * vel);
      car.frequency.value = f; mo.frequency.value = f * P.ratio; mo.connect(mg); mg.connect(car.frequency); car.connect(vca);
      mg.gain.setValueAtTime(dev, t); mg.gain.setTargetAtTime(dev * 0.12, t, P.decay * 0.2);
      vca.gain.setValueAtTime(0, t); vca.gain.linearRampToValueAtTime(vel, t + 0.002); vca.gain.setTargetAtTime(0, t + 0.002, P.decay / 4);
      stopAt = t + Math.max(P.decay * 1.6, dur) + 0.05; car.start(t); mo.start(t); car.stop(stopAt); mo.stop(stopAt); car.onended = () => { vca.disconnect(); mg.disconnect(); };
    } else {
      const a = Math.min(P.a ?? 0.01, dur * 0.9), d = P.d ?? 0.2, s = P.s ?? 0.7, r = P.r ?? 0.2;
      stopAt = end + r * 1.8 + 0.05;
      let trem = null; if (la) { trem = g(1 - P.lfo.amp / 2); la.connect(trem.gain); vca.connect(trem); tail = trem; }
      let flt = null, into = vca;
      if (P.filter) {
        const F = P.filter; flt = ctx.createBiquadFilter(); flt.type = F.type || 'lowpass'; flt.Q.value = F.q ?? 1;
        const base = Math.min(18000, F.freq * (1 + (F.keytrack ?? 0.3) * (f / 262 - 1))), env = (F.env || 0) * vel, fa = Math.min(F.a ?? 0.01, dur * 0.9);
        flt.frequency.setValueAtTime(base, t); if (env) { flt.frequency.linearRampToValueAtTime(base + env, t + fa); flt.frequency.setTargetAtTime(base + env * (F.s ?? 0.5), t + fa, (F.d ?? 0.3) / 3); flt.frequency.setTargetAtTime(base, end, r / 3); }
        if (lf) lf.connect(flt.frequency);
        flt.connect(vca); into = flt;
      }
      const types = P.osc || ['sawtooth'], ratios = P.ratios || [], uni = P.unison || 1, mix = g(1 / Math.sqrt(types.length * uni)), oscs = [];
      mix.connect(into);
      for (let i = 0; i < types.length; i++) for (let u = 0; u < uni; u++) {
        const o = ctx.createOscillator(); setType(o, types[i]); o.frequency.value = f * (ratios[i] || 1);
        o.detune.value = uni > 1 ? (u / (uni - 1) - 0.5) * 2 * (P.detune || 0) : 0;
        if (lp) lp.connect(o.detune);
        o.connect(mix); o.start(t); o.stop(stopAt); oscs.push(o);
      }
      vca.gain.setValueAtTime(0, t); vca.gain.linearRampToValueAtTime(vel, t + a); vca.gain.setTargetAtTime(vel * s, t + a, d / 3); vca.gain.setTargetAtTime(0, end, r / 3);
      oscs[0].onended = () => { if (lp) for (const o of oscs) lp.disconnect(o.detune); if (lf && flt) lf.disconnect(flt.frequency); if (trem) la.disconnect(trem.gain); tail.disconnect(); mix.disconnect(); };
    }
    tail.connect(out);
    active.push({ start: t, end: stopAt, vca });
  }
  return { out, preset: P, note, chord(ms, t, dur, vel = 0.7) { for (const m of ms) note(m, t, dur, vel); }, dispose() { if (lfo) lfo.stop(); out.disconnect(); } };
}

// ---- drums -------------------------------------------------------------------------------------------------------------------------------------------------
const KITS = {
  electro: { kick: [155, 44, 0.09, 0.42, 0.2], snare: [190, 0.22, 1100], hat: 0.045, gain: 1, send: { snare: 0.4, clap: 0.4, tom: 0.3 } },
  rock: { kick: [130, 48, 0.05, 0.32, 0.6], snare: [210, 0.17, 800], hat: 0.05, gain: 1, send: { snare: 0.25, tom: 0.2, crash: 0.2 } },
  orchestral: { kick: [95, 40, 0.15, 0.9, 0.1], snare: [240, 0.12, 1500], hat: 0.04, gain: 1, send: { boom: 0.6, tom: 0.5, snare: 0.4, crash: 0.5 } },
  soft: { kick: [110, 48, 0.07, 0.3, 0.05], snare: [200, 0.12, 1800], hat: 0.035, gain: 0.7, send: { snare: 0.5, shaker: 0.3, tom: 0.4 } },
  tropical: { kick: [140, 46, 0.07, 0.36, 0.25], snare: [220, 0.14, 1400], hat: 0.035, gain: 1, send: { clap: 0.35, rim: 0.3, tom: 0.3 } },
  chip: { chip: true, kick: [220, 55, 0.05, 0.14, 0], snare: [0, 0.11, 0], hat: 0.025, gain: 0.8, send: {} },
};
export function createDrums(ctx, dest, kit = 'electro', sends = {}) {
  const K = KITS[kit] || KITS.electro, B = bank(ctx), out = ctx.createGain(); out.gain.value = K.gain; out.connect(dest);
  const rev = {}; if (sends.reverb) for (const k in K.send) { rev[k] = ctx.createGain(); rev[k].gain.value = K.send[k]; rev[k].connect(sends.reverb); }
  const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const env = (node, t, v, a, dec) => { node.gain.setValueAtTime(0, t); node.gain.linearRampToValueAtTime(v, t + a); node.gain.setTargetAtTime(0, t + a, dec / 4); };
  const done = (src, stop, ...nodes) => { src.stop(stop); src.onended = () => { for (const n of nodes) n.disconnect(); }; };
  const route = (n, name) => { n.connect(out); if (rev[name]) n.connect(rev[name]); };
  function noise(t, v, type, f, q, a, dec, name, buf = B.white) {
    const s = ctx.createBufferSource(); s.buffer = buf; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const e = g(0);
    s.connect(fl); fl.connect(e); route(e, name); env(e, t, v, a, dec); s.start(t, (t * 7.31) % 1.5); done(s, t + a + dec * 1.3 + 0.02, e, fl);
  }
  function tone(t, v, type, f0, f1, sweep, dec, name, lpf) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + sweep); const e = g(0);
    if (lpf) { const fl = ctx.createBiquadFilter(); fl.frequency.value = lpf; o.connect(fl); fl.connect(e); } else o.connect(e);
    route(e, name); env(e, t, v, 0.002, dec); o.start(t); done(o, t + dec * 1.3 + 0.03, e);
  }
  const HIT = {
    kick(t, v) { const [f0, f1, sw, dec, click] = K.kick; tone(t, v, K.chip ? 'square' : 'sine', f0, f1, sw, dec, 'kick', K.chip ? 1800 : 0); if (click) noise(t, v * click, 'highpass', 2500, 0.7, 0.001, 0.012, 'kick'); },
    snare(t, v) { const [f, dec, hp] = K.snare; if (K.chip) return noise(t, v * 0.6, 'lowpass', 7000, 0.5, 0.001, dec, 'snare'); noise(t, v * 0.7, 'highpass', hp, 0.7, 0.001, dec, 'snare'); tone(t, v * 0.55, 'triangle', f, f * 0.8, 0.05, 0.09, 'snare'); },
    clap(t, v) { for (let i = 0; i < 3; i++) noise(t + i * 0.011, v * 0.5, 'bandpass', 1150, 1.3, 0.001, 0.012, 'clap'); noise(t + 0.033, v * 0.55, 'bandpass', 1150, 1.1, 0.001, 0.14, 'clap'); },
    hat(t, v) { K.chip ? noise(t, v * 0.35, 'highpass', 9000, 0.7, 0.001, K.hat, 'hat') : noise(t, v * 0.42, 'highpass', 7500, 0.8, 0.001, K.hat, 'hat', B.metal); },
    openhat(t, v) { noise(t, v * 0.34, 'highpass', 7000, 0.8, 0.002, 0.3, 'hat', K.chip ? B.white : B.metal); },
    ride(t, v) { noise(t, v * 0.22, 'bandpass', 5200, 0.6, 0.002, 0.9, 'ride', B.metal); },
    crash(t, v) { noise(t, v * 0.36, 'highpass', 3600, 0.5, 0.003, 1.7, 'crash', B.metal); noise(t, v * 0.18, 'highpass', 5000, 0.5, 0.003, 1.2, 'crash'); },
    tomLow(t, v) { tone(t, v * 0.9, 'sine', 140, 82, 0.09, 0.42, 'tom'); }, tomMid(t, v) { tone(t, v * 0.85, 'sine', 190, 118, 0.08, 0.34, 'tom'); }, tomHigh(t, v) { tone(t, v * 0.8, 'sine', 250, 160, 0.07, 0.28, 'tom'); },
    rim(t, v) { tone(t, v * 0.35, 'triangle', 1700, 1500, 0.01, 0.03, 'rim'); noise(t, v * 0.25, 'bandpass', 2200, 3, 0.001, 0.02, 'rim'); },
    shaker(t, v) { noise(t, v * 0.3, 'bandpass', 6500, 1, 0.012, 0.05, 'shaker'); },
    boom(t, v) { tone(t, v * 1.1, 'sine', 68, 34, 0.5, 1.5, 'boom'); noise(t, v * 0.5, 'lowpass', 260, 0.8, 0.004, 0.55, 'boom'); },
    heart(t, v) { tone(t, v, 'sine', 70, 42, 0.06, 0.16, 'heart', 220); tone(t + 0.19, v * 0.7, 'sine', 64, 40, 0.06, 0.14, 'heart', 220); },
  };
  return { hit(name, t, v = 0.8) { const h = HIT[name]; if (h) h(t, v); }, out, names: Object.keys(HIT) };
}

// ---- sequencer: schedules 16th steps a little ahead on the audio clock (setInterval only wakes it; timing comes from context.currentTime) ------------------
export function createSequencer({ context: ctx, tempo = 120, swing = 0, stepsPerBeat = 4, lookahead = 0.15, interval = 25, onStep = () => {} } = {}) {
  let step = 0, nextTime = 0, timer = null, playing = false;
  const seq = { tempo, swing, get step() { return step; }, get playing() { return playing; }, get nextTime() { return nextTime; }, start, stop, scheduleUntil, stepDur, nextBeat, nextBar };
  function stepDur() { return 60 / seq.tempo / stepsPerBeat; }
  function scheduleUntil(until) { while (playing && nextTime < until) { const d = stepDur(); onStep(step, nextTime + (step % 2 ? seq.swing * d * 0.5 : 0), d); nextTime += d; step++; } }
  function start(at = ctx.currentTime + 0.06, offline = false) {
    playing = true; step = 0; nextTime = at;
    if (!offline && !timer) { timer = setInterval(() => scheduleUntil(ctx.currentTime + (typeof document !== 'undefined' && document.hidden ? 1.2 : lookahead)), interval); scheduleUntil(ctx.currentTime + lookahead); }
    return seq;
  }
  function stop() { playing = false; if (timer) clearInterval(timer); timer = null; return seq; }
  function nextAligned(k) { const d = stepDur(), n = ctx.currentTime + 0.02; let s = step + mod(-step, k), t = nextTime + (s - step) * d; while (t < n) { t += k * d; s += k; } return { t, step: s }; }
  function nextBeat() { return nextAligned(stepsPerBeat); }
  function nextBar() { return nextAligned(stepsPerBeat * 4); }
  return seq;
}

// ---- styles: data a generic player reads. pats: 16 steps; drum 'X' accent, 'x' hit, 'o' ghost; bass 'R' root, 'O' octave, '5' fifth, '3' third, '-' hold ----
const STYLES = {
  'synthwave': { mix: [10, 6, 0, 16, 8, 0], gain: 0, tempo: [92, 108], swing: 0, scales: ['minor', 'dorian'], roots: [2, 4, 5, 7, 9], bpc: 1, sevenths: false,
    progs: [[0, 5, 2, 6], [0, 5, 3, 4], [0, 3, 5, 6], [5, 3, 0, 6], [0, 6, 5, 6], [0, 2, 5, 6]],
    pad: { inst: 'pad', mode: 'sustain', lo: 53 }, bass: { inst: 'synthBass', oct: 2, gate: 0.6, pats: ['RORORORORORORORO', 'R.R.R.R.R.R.R.R.', 'R.ROR.ROR.ROR.RO'] },
    arp: { inst: 'arpSaw', oct: 4, rate: 1, modes: ['up', 'updown', 'broken'], span: 2 },
    lead: { inst: 'leadSaw', oct: 5, cells: ['x...', 'x.x.', 'x...', '..x.', 'x..x', 'x---', 'x.x.'], range: [-2, 9], maxLen: 8 },
    kit: 'electro', drums: { light: { kick: 'x.......x.......', hat: '..x...x...x...x.' }, full: { kick: 'x...x...x...x...', snare: '....X.......X...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' } }, fill: 'toms',
    danger: { type: 'pulse', inst: 'arpSaw' }, reverb: 'hall', wet: 0.32, delayBeats: 0.75 },
  'tropical': { mix: [9, 0, -1, 12, 9, -4], gain: 0, tempo: [100, 112], swing: 0.12, scales: ['major', 'mixolydian'], roots: [0, 2, 5, 7, 9], bpc: 1, sevenths: false,
    progs: [[0, 4, 5, 3], [0, 3, 4, 3], [5, 3, 0, 4], [0, 6, 3, 0], [3, 4, 0, 5], [0, 5, 3, 4]],
    pad: { inst: 'marimba', mode: 'stabs', pat: '..x...x...x..xx.', lo: 57 }, bass: { inst: 'subBass', oct: 2, gate: 0.8, pats: ['R..R..R.R..R..5.', 'R...R..OR...R.5.', 'R..5..R.R..5..O.'] },
    arp: { inst: 'pluck', oct: 4, rate: 2, modes: ['updown', 'broken', 'up'], span: 2 },
    lead: { inst: 'steelPan', oct: 5, cells: ['x.x.', 'x..x', '..x.', 'x.xx', 'x...', '.x.x'], range: [-2, 9], maxLen: 4 },
    kit: 'tropical', drums: { light: { kick: 'x.......x.......', shaker: 'x.xxx.xxx.xxx.xx', rim: '...x..x....x..x.' }, full: { kick: 'x...x...x...x...', clap: '....x.......x...', shaker: 'x.xxx.xxx.xxx.xx', rim: '...x..x....x..x.', openhat: '..x...x...x...x.' } }, fill: 'toms',
    danger: { type: 'toms', inst: 'brass' }, reverb: 'room', wet: 0.25, delayBeats: 0.75 },
  'orchestral-tension': { mix: [9, 9, -6, 11, 9, -5], gain: -1.5, allowDim: true, tempo: [84, 100], swing: 0, scales: ['harmonicMinor', 'minor'], roots: [0, 2, 4, 7, 9], bpc: 1, sevenths: false,
    progs: [[0, 5, 3, 4], [0, 0, 5, 4], [0, 3, 0, 4], [0, 5, 1, 4], [3, 4, 0, 0], [0, 6, 5, 4]],
    pad: { inst: 'strings', mode: 'sustain', lo: 50 }, bass: { inst: 'lowStrings', oct: 2, gate: 0.85, pats: ['R.R.R.R.R.R.R.R.', 'RRR.RRR.RRR.R.R.', 'R-R-R-R-R.RRR.RR'] },
    arp: { inst: 'pizz', oct: 4, rate: 2, modes: ['up', 'broken', 'updown'], span: 2 },
    lead: { inst: 'brass', oct: 4, cells: ['x---', 'x-x-', 'x...', 'x--x', '..x-'], range: [-1, 8], maxLen: 12 },
    kit: 'orchestral', drums: { light: { boom: 'x...............', tomLow: '........x.......' }, full: { boom: 'x.......x.......', tomLow: '....x..x....x.x.', tomMid: '..x.......x.....', snare: 'o.o.o.o.o.o.o.o.' } }, fill: 'toms',
    danger: { type: 'ostinato', inst: 'spiccato' }, reverb: 'hall', wet: 0.45, delayBeats: 0 },
  'chiptune': { mix: [26, 2, 2, 18, 14, 15], gain: 1, tempo: [132, 152], swing: 0, scales: ['major', 'minor', 'dorian'], roots: [0, 2, 4, 5, 7, 9], bpc: 1, sevenths: false,
    progs: [[0, 5, 3, 4], [0, 3, 4, 0], [5, 3, 0, 4], [0, 4, 5, 3], [0, 6, 5, 4], [3, 4, 2, 5]],
    pad: { inst: 'chipArp', mode: 'stabs', pat: 'x.x.x.x.x.x.x.x.', lo: 55, short: true }, bass: { inst: 'triBass', oct: 2, gate: 0.7, pats: ['R.O.R.O.R.O.R.O.', 'R.R.O.R.R.R.O.5.', 'RORO5O5ORORO5O3O'] },
    arp: { inst: 'chipArp', oct: 5, rate: 1, modes: ['up', 'updown'], span: 1 },
    lead: { inst: 'square', oct: 5, cells: ['x.x.', 'xxx.', 'x.xx', 'x...', 'x-x.', '.xx.'], range: [-2, 10], maxLen: 4 },
    kit: 'chip', drums: { light: { kick: 'x.......x.......', hat: 'x.x.x.x.x.x.x.x.' }, full: { kick: 'x...x...x...x...', snare: '....x.......x..x', hat: 'xxxxxxxxxxxxxxxx' } }, fill: 'snare',
    danger: { type: 'chip', inst: 'square' }, reverb: 'room', wet: 0.08, delayBeats: 0 },
  'ambient-space': { mix: [2, -4, 5, 10, 7, 3], gain: 0, tempo: [68, 80], swing: 0, scales: ['lydian', 'major', 'dorian'], roots: [0, 2, 4, 5, 7], bpc: 2, sevenths: true,
    progs: [[0, 1, 0, 4], [0, 4, 5, 3], [3, 4, 0, 0], [0, 2, 3, 1], [5, 3, 0, 4]],
    pad: { inst: 'warmPad', mode: 'sustain', lo: 52 }, bass: { inst: 'subBass', oct: 2, gate: 1, pats: ['R---------------', 'R-------5-------', 'R-------R---O---'] },
    arp: { inst: 'bell', oct: 5, rate: 4, modes: ['random', 'updown'], span: 2, sparse: 0.55 },
    lead: { inst: 'flute', oct: 5, cells: ['x---', 'x-..', '....', 'x-x-', '..x-'], range: [0, 9], maxLen: 16 },
    kit: 'soft', drums: { light: { shaker: '..x...x...x...x.' }, full: { kick: 'x.........x.....', shaker: 'x.x.x.x.x.x.x.x.', rim: '....x.......x...' } }, fill: 'none',
    danger: { type: 'space', inst: 'drone' }, reverb: 'cave', wet: 0.6, delayBeats: 1.5 },
  'eastern': { mix: [4, -2, 0, 9, 8, -4], gain: 0, tempo: [62, 74], swing: 0, scales: ['major'], avoid: [3, 6], roots: [0, 2, 5, 7], bpc: 2, sevenths: false,
    progs: [[0, 5, 3, 0], [0, 3, 0, 4], [5, 3, 0, 0], [0, 1, 5, 4], [3, 0, 5, 0]],
    pad: { inst: 'strings', mode: 'sustain', lo: 50 }, bass: { inst: 'subBass', oct: 2, gate: 1, pats: ['R-------R-------', 'R-------5-------'] },
    arp: { inst: 'pluck', oct: 4, rate: 2, modes: ['updown', 'broken', 'random'], span: 2, sparse: 0.35 },
    lead: { inst: 'flute', oct: 5, cells: ['x---', 'x-x-', 'x...', '..x-', 'x-..', '....'], range: [0, 9], maxLen: 12 },
    kit: 'orchestral', drums: { light: { boom: 'x...............' }, full: { boom: 'x.......x.......', tomLow: '......x.......x.', tomMid: '..........x.....' } }, fill: 'toms',
    danger: { type: 'toms', inst: 'spiccato' }, reverb: 'hall', wet: 0.45, delayBeats: 1 },
  'horror': { mix: [-1, -4, -1, 12, 7, 1], gain: 0, allowDim: true, tempo: [60, 72], swing: 0, scales: ['phrygian', 'locrian', 'harmonicMinor'], roots: [1, 3, 4, 6, 8], bpc: 2, sevenths: false,
    progs: [[0, 1, 0, 1], [0, 0, 6, 1], [0, 5, 1, 0], [0, 3, 1, 0]],
    pad: { inst: 'drone', mode: 'sustain', lo: 43 }, bass: { inst: 'subBass', oct: 1, gate: 1, pats: ['R-------R-------', 'R---------------'] },
    arp: { inst: 'musicBox', oct: 5, rate: 2, modes: ['random', 'down'], span: 2, sparse: 0.45 },
    lead: { inst: 'theremin', oct: 5, cells: ['x---', '....', 'x-x-', '..x-', '....'], range: [-3, 6], maxLen: 16 },
    kit: 'orchestral', drums: { light: { heart: 'x...............' }, full: { heart: 'x.......x.......', boom: 'x...............', ride: '......x.......x.' } }, fill: 'none',
    danger: { type: 'cluster', inst: 'tremolo' }, reverb: 'cave', wet: 0.55, delayBeats: 1 },
  'action-rock': { mix: [-3, 1, -1, 2, 8, -8], gain: 0, tempo: [138, 158], swing: 0, scales: ['minor', 'dorian'], roots: [2, 4, 7, 9], bpc: 1, sevenths: false,
    progs: [[0, 5, 6, 0], [0, 6, 5, 6], [0, 3, 5, 6], [0, 2, 3, 6], [5, 6, 0, 0]],
    pad: { inst: 'guitar', mode: 'power', pat: 'x.xxx.xxx.xxx.xx', lo: 40 }, bass: { inst: 'rockBass', oct: 1, gate: 0.8, pats: ['R.R.R.R.R.R.R.R.', 'RRRRRRRRRRRRRRRR', 'R.RRR.RRR.RRR.R5'] },
    arp: { inst: 'guitar', oct: 4, rate: 2, modes: ['up', 'broken'], span: 1 },
    lead: { inst: 'leadSaw', oct: 5, cells: ['x-x-', 'x.xx', 'x---', 'x.x.', '..xx'], range: [-2, 9], maxLen: 6 },
    kit: 'rock', drums: { light: { kick: 'x.......x.......', hat: 'x.x.x.x.x.x.x.x.' }, full: { kick: 'x.....x.x.......', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', crash: 'x...............' } }, fill: 'snare',
    danger: { type: 'rock', inst: 'guitar' }, reverb: 'room', wet: 0.18, delayBeats: 0 },
};
export const MUSIC_STYLES = Object.keys(STYLES);
const LAYERS = { pad: i => 0.85 + 0.15 * ss(0, 0.4, i), bass: i => ss(0.1, 0.3, i), perc: i => ss(0.3, 0.5, i), arp: i => ss(0.24, 0.44, i), lead: i => ss(0.5, 0.68, i), danger: i => ss(0.72, 0.93, i) };
const STATES = { explore: { intensity: 0.38 }, combat: { intensity: 0.78 }, boss: { intensity: 1 }, victory: { intensity: 0.3, stinger: 'victory' },
  defeat: { intensity: 0.12, stinger: 'defeat', muffle: 1100 }, calm: { intensity: 0.15 } };

function compose(style, seed) {
  const S = STYLES[style], r = rng(seed * 7919 + hashStr(style));
  const scaleName = pick(r, S.scales), scale = SCALES[scaleName], root = pick(r, S.roots), tempo = Math.round(S.tempo[0] + r() * (S.tempo[1] - S.tempo[0]));
  const isDim = d => mod(scale[mod(d + 4, 7)] - scale[mod(d, 7)], 12) === 6;                // a diminished triad on this degree of this scale
  let progs = S.allowDim ? S.progs : S.progs.filter(p => !p.some(isDim)); if (!progs.length) progs = [[0, 3, 4, 0]];
  const progA = pick(r, progs); let progB = pick(r, progs); for (let i = 0; i < 4 && progB === progA; i++) progB = pick(r, progs);
  const flats = [1, 3, 5, 6, 8, 10].includes(mod(root + REL_MAJOR[scaleName], 12)), NAMES = flats ? NOTE_FLAT : NOTE;
  const motif = () => {               // two bars: rhythm cells per beat, a mostly stepwise walk; the second bar often repeats the first bar's rhythm
    const L = S.lead, notes = [], cells = []; let deg = pick(r, [0, 2, 4, 4, 7]);
    for (let b = 0; b < 8; b++) cells.push(b === 0 ? pick(r, L.cells.filter(c => c[0] === 'x')) : b >= 4 && r() < 0.5 ? cells[b - 4] : pick(r, L.cells));
    if (r() < 0.6) cells[7] = '....';
    for (let b = 0; b < 8; b++) for (let k = 0; k < 4; k++) {
      if (cells[b][k] !== 'x') continue;
      if (notes.length) deg += pick(r, [-2, -1, -1, -1, 0, 1, 1, 1, 2, 2, -3, 3, 4]);
      deg = Math.max(L.range[0], Math.min(L.range[1], deg));
      if (S.avoid) for (let n = 0; n < 3 && S.avoid.includes(mod(deg, 7)); n++) deg += deg < L.range[1] ? 1 : -1;   // a pentatonic tune steps over the degrees its style leaves out
      notes.push({ step: b * 4 + k, deg });
    }
    for (let i = 0; i < notes.length; i++) { let end = i + 1 < notes.length ? notes[i + 1].step : 32; const s = notes[i].step; let held = 1; const c = cells[s >> 2]; for (let k = (s & 3) + 1; k < 4 && c[k] === '-'; k++) held++; notes[i].len = Math.min(end - s, Math.max(held, L.maxLen >= 8 ? end - s : held + 1), L.maxLen); }
    return notes;
  };
  const sec = (prog) => ({ prog, m1: motif(), m2: motif(), bass: pick(r, S.bass.pats), arpMode: pick(r, S.arp.modes) });
  const sections = { A: sec(progA), B: sec(progB) };
  const chordName = d => { const pcs = [0, 2, 4].map(k => scale[mod(d + k, 7)] + 12 * Math.floor((d + k) / 7)), third = pcs[1] - pcs[0], fifth = pcs[2] - pcs[0];
    return NAMES[mod(root + scale[mod(d, 7)], 12)] + (third === 3 ? (fifth === 6 ? 'dim' : 'm') : fifth === 8 ? '+' : ''); };
  return { S, scaleName, scale, root, tempo, sections, form: ['A', 'A', 'B', 'A'], key: NAMES[root] + ' ' + scaleName.replace('harmonicMinor', 'harmonic minor'),
    chords: [...progA, ...progB].map(chordName), seedRand: rng(seed * 104729 + 17) };
}

// ---- the engine: one style playing on one context into one node -------------------------------------------------------------------------------------------
function buildEngine(ctx, dest, cfg) {
  const song = compose(cfg.style, cfg.seed), S = song.S, hr = song.seedRand, sc = song.scale;
  const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const out = g(0); out.connect(dest);
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 20000; tone.Q.value = 0.5; tone.connect(out);
  const bed = g(1); bed.connect(tone); const sting = g(1); sting.connect(tone);
  const rev = ctx.createConvolver(); rev.buffer = impulseResponse(ctx, S.reverb); const revIn = g(S.wet); revIn.connect(rev); rev.connect(tone);
  let dlyIn = null;
  if (S.delayBeats) { const dl = ctx.createDelay(3), fb = g(0.32), lp = ctx.createBiquadFilter(); lp.frequency.value = 2800; dlyIn = g(0.5); dl.delayTime.value = 60 / (cfg.tempo || song.tempo) * S.delayBeats; dlyIn.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(tone); lp.connect(revIn); }
  const sends = { reverb: revIn, delay: dlyIn };
  const stems = {}; for (const n of STEMS) { stems[n] = g(0); stems[n].connect(bed); }
  const inst = { pad: createSynth(ctx, stems.pad, S.pad.inst, sends), bass: createSynth(ctx, stems.bass, S.bass.inst, sends), arp: createSynth(ctx, stems.arp, S.arp.inst, sends),
    lead: createSynth(ctx, stems.lead, S.lead.inst, sends), danger: createSynth(ctx, stems.danger, S.danger.inst, sends) };
  const drums = createDrums(ctx, stems.perc, S.kit, sends), ddrums = createDrums(ctx, stems.danger, S.kit, sends);
  let stingKit = null; const stingInst = {};
  const sInst = n => stingInst[n] || (stingInst[n] = createSynth(ctx, sting, n, sends));
  const deg2midi = (d, oct) => 12 * (oct + 1) + song.root + sc[mod(d, 7)] + 12 * Math.floor(d / 7);
  const inWindow = (m, lo) => lo + mod(m - lo, 12);
  const chordDegs = c => S.sevenths ? [c, c + 2, c + 4, c + 6] : [c, c + 2, c + 4];
  const snap = (d, c) => { let best = d, bd = 99; for (let k = -3; k <= 3; k++) { const x = d + k; if ([0, 2, 4].includes(mod(x - c, 7)) && Math.abs(k) < bd) { bd = Math.abs(k); best = x; } } return best; };

  const st = { intensity: cfg.intensity ?? 0.35, state: cfg.state || 'explore', targets: {}, lastOn: {}, pending: null, bar: 0, section: 'A', chord: 0, nextChord: 0, arpI: 0, solo: cfg.solo || null, mute: cfg.mute || [], events: (cfg.events || []).slice().sort((a, b) => a.at - b.at), subs: {} };
  const seq = createSequencer({ context: ctx, tempo: cfg.tempo || song.tempo, swing: S.swing, onStep });
  function levels(t, tc = 1.2) {
    for (const n of STEMS) {
      const v = ((st.solo && st.solo !== n) || st.mute.includes(n) ? 0 : 1) * LAYERS[n](st.intensity);
      st.targets[n] = v; const trim = Math.pow(10, (S.mix[STEMS.indexOf(n)] || 0) / 20); if (v > 0.001) st.lastOn[n] = Math.max(st.lastOn[n] || 0, t + tc * 4);
      stems[n].gain.setTargetAtTime(v * trim, t, tc);
    }
  }
  const live = (n, t) => st.targets[n] > 0.001 || t < (st.lastOn[n] || 0);
  function applyState(name, t) {
    const s = STATES[name] || STATES.explore; st.state = name; st.intensity = s.intensity; levels(t, 0.6);
    tone.frequency.setTargetAtTime(s.muffle || 20000, t, 0.8);
    if (s.stinger) stinger(s.stinger, t);
    emit('state', name, t);
  }
  function emit(ev, a, t) { const L = st.subs[ev]; if (!L || !L.length || cfg.offline) return; setTimeout(() => { for (const f of L) f(a, st); }, Math.max(0, (t - ctx.currentTime) * 1000)); }

  function onStep(step, t, d) {
    while (st.events.length && st.events[0].at <= t) { const e = st.events.shift(); if (e.intensity != null) { st.intensity = e.intensity; levels(t, e.fade ?? 1.2); } if (e.state) st.pending = e.state; if (e.stinger) stinger(e.stinger, t); }
    const s16 = step % 16, bar = Math.floor(step / 16);
    if (s16 === 0) {
      if (st.pending) { applyState(st.pending, t); st.pending = null; }
      const fi = Math.floor(bar / 8) % song.form.length, inSec = bar % 8;
      st.bar = bar; st.section = song.form[fi]; st.inSec = inSec; const sec = song.sections[st.section];
      st.sec = sec; st.chord = sec.prog[Math.floor(inSec / S.bpc) % sec.prog.length];
      const nb = bar + 1, nsec = song.sections[song.form[Math.floor(nb / 8) % song.form.length]]; st.nextChord = nsec.prog[Math.floor((nb % 8) / S.bpc) % nsec.prog.length];
      st.fill = inSec === 7; st.sectionStart = inSec === 0;
      emit('bar', bar, t);
    }
    if (s16 % 4 === 0) emit('beat', step >> 2, t);
    const c = st.chord, hum = () => 0.88 + hr() * 0.12;
    // pad / chords
    if (live('pad', t)) {
      const P = S.pad;
      if (P.mode === 'sustain') { if (s16 === 0 && st.inSec % S.bpc === 0) { const ms = chordDegs(c).map(x => inWindow(deg2midi(x, 4), P.lo)); inst.pad.chord(ms, t, d * 16 * S.bpc - 0.05, 0.75); } }
      else if (P.pat[s16] === 'x') {
        const ms = P.mode === 'power' ? (() => { const r0 = inWindow(deg2midi(c, 3), P.lo); return [r0, r0 + 7, r0 + 12]; })() : chordDegs(c).map(x => inWindow(deg2midi(x, 4), P.lo));
        if (P.short) inst.pad.note(ms[(s16 >> 1) % ms.length], t, d * 0.9, 0.6 * hum()); else inst.pad.chord(ms, t, d * (P.mode === 'power' ? 0.9 : 1.6), 0.65 * hum());
      }
    }
    // bass
    if (live('bass', t)) {
      const pat = st.sec.bass, ch = pat[s16];
      if (ch !== '.' && ch !== '-') {
        let len = 1; while (s16 + len < 16 && pat[s16 + len] === '-') len++;
        const rootM = deg2midi(c, S.bass.oct), m = ch === 'O' ? rootM + 12 : ch === '5' ? deg2midi(c + 4, S.bass.oct) : ch === '3' ? deg2midi(c + 2, S.bass.oct) : rootM;
        inst.bass.note(m, t, d * len * S.bass.gate, (s16 % 4 === 0 ? 0.9 : 0.75));
      }
    }
    // perc
    if (live('perc', t)) {
      const D = st.intensity > 0.62 ? S.drums.full : S.drums.light, fillZone = st.fill && s16 >= 12 && S.fill !== 'none' && st.intensity > 0.45;
      if (fillZone) {
        if (S.fill === 'toms') drums.hit(['tomHigh', 'tomHigh', 'tomMid', 'tomLow'][s16 - 12], t, 0.8);
        else drums.hit('snare', t, 0.5 + (s16 - 12) * 0.15);
        if (s16 === 12 && D.kick) drums.hit('kick', t, 0.9);
      } else for (const k in D) { const v = D[k][s16]; if (v !== '.') drums.hit(k, t, (v === 'X' ? 1 : v === 'x' ? 0.78 : 0.4) * hum()); }
      if (st.sectionStart && s16 === 0 && st.intensity > 0.62 && S.fill !== 'none') drums.hit(S.kit === 'orchestral' ? 'boom' : 'crash', t, 0.8);
    }
    // arp
    if (live('arp', t) && s16 % S.arp.rate === 0) {
      const A = S.arp, tones = []; for (let o = 0; o < A.span; o++) for (const x of chordDegs(c)) tones.push(deg2midi(x, A.oct) + 12 * o);
      const n = tones.length, i = st.arpI++;
      let m = A.modes && st.sec.arpMode === 'updown' ? tones[(() => { const p = mod(i, 2 * n - 2 || 1); return p < n ? p : 2 * n - 2 - p; })()] : st.sec.arpMode === 'down' ? tones[n - 1 - mod(i, n)]
        : st.sec.arpMode === 'broken' ? tones[[0, 2, 1, 3, 2, 4, 3, 5][mod(i, 8)] % n] : st.sec.arpMode === 'random' ? tones[Math.floor(hr() * n)] : tones[mod(i, n)];
      if (!A.sparse || hr() > A.sparse) inst.arp.note(m, t, d * A.rate * 0.9, 0.55 * hum());
    }
    // lead: motif A, A, B, A with a cadence on the tonic; strong beats snap to the chord
    if (live('lead', t)) {
      const ph = st.inSec, m = (ph >> 1) === 2 ? st.sec.m2 : st.sec.m1, local = (ph & 1) * 16 + s16;
      for (const nt of m) if (nt.step === local) {
        let dg = nt.deg + ((ph >> 1) === 1 && nt.step >= 24 && !S.avoid ? 1 : 0);
        const last = ph >= 6 && nt === m[m.length - 1];
        if (last) dg = snap(Math.round(dg / 7) * 7, c);
        else if (s16 % 8 === 0) dg = snap(dg, c);
        inst.lead.note(deg2midi(dg, S.lead.oct), t, d * (last ? Math.max(nt.len, 6) : nt.len) * 0.95, (s16 % 4 === 0 ? 0.85 : 0.7) * hum());
      }
    }
    // danger layer
    if (live('danger', t)) dangerStep(s16, t, d, c);
  }
  function dangerStep(s16, t, d, c) {
    const T = S.danger.type, I = inst.danger, r0 = deg2midi(c, 3);
    if (T === 'pulse') { I.note(s16 % 2 ? r0 + 12 : r0, t, d * 0.6, 0.7); if (s16 % 2 === 0) ddrums.hit('hat', t, 0.6); if (s16 % 4 === 2) ddrums.hit('kick', t, 0.5); }
    else if (T === 'ostinato') { I.note(deg2midi(c + [0, 0, 1, 0, 0, 0, -1, 0][s16 % 8], 4), t, d * 0.7, s16 % 4 ? 0.6 : 0.9); if ('x..x..x.x..x..x.'[s16] === 'x') ddrums.hit(s16 === 0 ? 'boom' : 'tomLow', t, 0.75); }
    else if (T === 'cluster') { if (s16 === 0 && st.inSec % 2 === 0) I.chord([r0 + 24, r0 + 25, r0 + 30], t, d * 32 - 0.1, 0.6); if (s16 % 4 === 0) ddrums.hit('heart', t, 0.8); if (s16 === 10 && hr() < 0.5) ddrums.hit('crash', t, 0.25); }
    else if (T === 'chip') { I.note(r0 + 12 + (s16 % 2 ? 1 : 0), t, d * 0.8, 0.5); ddrums.hit(s16 % 4 === 2 ? 'snare' : 'hat', t, 0.5); }
    else if (T === 'toms') { if ('x.xx..x.x.x..xx.'[s16] === 'x') ddrums.hit(s16 % 8 === 0 ? 'tomLow' : s16 % 2 ? 'tomHigh' : 'tomMid', t, 0.8); if (s16 === 0) I.chord([r0, r0 + 3, r0 + 8].map(m => m + 12), t, d * 3, 0.7); }
    else if (T === 'space') { if (s16 % 2 === 0) I.note(r0 - 12, t, d * 1.6, 0.6); if (s16 === 0) I.chord([r0 + 12, r0 + 18], t, d * 15, 0.5); if (s16 === 0 && st.inSec % 4 === 0) ddrums.hit('boom', t, 0.6); }
    else if (T === 'rock') { ddrums.hit('kick', t, 0.65); if (s16 % 2 === 0) I.chord([r0 - 12, r0 - 5], t, d * 0.7, 0.7); if (s16 === 0) ddrums.hit('crash', t, 0.7); }
  }

  // ---- stingers: short scored phrases over the top; the stems dip under them ---------------------------------------------------------------------------
  function stinger(name, at) {
    const tt = at ?? seq.nextBeat().t, beat = 60 / seq.tempo, R = 12 * 5 + song.root;
    stingKit = stingKit || createDrums(ctx, sting, S.kit === 'chip' ? 'chip' : 'orchestral', sends);
    let len = 2;
    const play = (instName, notes, step, dur, vel = 0.8, base = R) => notes.forEach((n, i) => sInst(instName).note(base + n, tt + i * step, dur, vel));
    if (name === 'victory') { play(S.kit === 'chip' ? 'square' : 'brass', [0, 4, 7], beat / 3, beat / 3); sInst(S.kit === 'chip' ? 'square' : 'brass').chord([0, 4, 7, 12].map(n => R + n), tt + beat, beat * 2.5, 0.85); play('bell', [12, 16, 19, 24], beat / 4, beat * 2, 0.6); stingKit.hit('crash', tt + beat, 0.8); stingKit.hit('boom', tt + beat, 0.7); len = beat * 4; }
    else if (name === 'defeat') { play('brass', [7, 6, 3, 0], beat, beat * 0.95, 0.75, R - 12); sInst('strings').chord([0, 3, 7].map(n => R - 12 + n), tt + beat * 3, beat * 3, 0.7); stingKit.hit('boom', tt + beat * 3, 0.9); len = beat * 6; }
    else if (name === 'hit') { stingKit.hit('boom', tt, 1); sInst('brass').chord([0, 1, 6].map(n => R - 12 + n), tt, beat * 0.6, 0.9); len = beat * 1.5; }
    else if (name === 'discover') { play('bell', [0, 7, 12, 16, 19, 24, 28], beat / 4, beat * 2.5, 0.6); len = beat * 3; }
    else if (name === 'levelup') { play('square', [0, 4, 7, 12, 16, 19, 24], beat / 8, beat / 8, 0.6); sInst('square').note(R + 24, tt + beat * 7 / 8, beat, 0.6); len = beat * 2; }
    else if (name === 'danger') { // a noise riser over one beat then a hit
      const B = bank(ctx), s = ctx.createBufferSource(); s.buffer = B.white; s.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2; const e = g(0);
      s.connect(bp); bp.connect(e); e.connect(sting); bp.frequency.setValueAtTime(300, tt); bp.frequency.exponentialRampToValueAtTime(6000, tt + beat * 2); e.gain.setValueAtTime(0, tt); e.gain.linearRampToValueAtTime(0.5, tt + beat * 2); e.gain.setValueAtTime(0, tt + beat * 2);
      s.start(tt); s.stop(tt + beat * 2 + 0.05); s.onended = () => e.disconnect(); stingKit.hit('boom', tt + beat * 2, 1); sInst('brass').chord([0, 1].map(n => R - 12 + n), tt + beat * 2, beat, 0.9); len = beat * 3.5;
    } else return;
    bed.gain.cancelScheduledValues(tt); bed.gain.setTargetAtTime(0.45, tt, 0.05); bed.gain.setTargetAtTime(1, tt + len, 0.6);
  }

  return {
    song, seq, stems, st, out,
    start(at = ctx.currentTime + 0.06, offline = false) { out.gain.setValueAtTime(0, at); out.gain.linearRampToValueAtTime(Math.pow(10, S.gain / 20), at + 0.08); levels(at, 0.01); if (STATES[st.state] && cfg.intensity == null) { st.intensity = STATES[st.state].intensity; levels(at, 0.01); } tone.frequency.setValueAtTime((STATES[st.state] || {}).muffle || 20000, at); seq.start(at, offline); },
    scheduleUntil: t => seq.scheduleUntil(t),
    setIntensity(v, sec = 2) { st.intensity = Math.max(0, Math.min(1, v)); levels(ctx.currentTime, Math.max(0.01, sec / 3)); },
    setState(n, now) { if (now) applyState(n, ctx.currentTime + 0.02); else st.pending = n; },
    stinger,
    stop(at = ctx.currentTime, fade = 1) { out.gain.cancelScheduledValues(at); out.gain.setTargetAtTime(0, at, fade / 3); const end = at + fade * 2; if (!cfg.offline) setTimeout(() => { seq.stop(); for (const k in inst) inst[k].dispose(); out.disconnect(); }, Math.max(0, (end - ctx.currentTime) * 1000)); },
  };
}

// ---- offline render (WAV export, tests) -----------------------------------------------------------------------------------------------------------------------
export async function renderMusic(r = {}) {
  const sr = r.sampleRate || 44100, secs = r.seconds || 8, style = STYLES[r.style] ? r.style : 'synthwave';
  const off = new OfflineAudioContext(2, Math.ceil(sr * secs), sr);
  const mixer = createMixer({ context: off, autoStart: false, reverb: null, volumes: { master: 0.9, music: 0.7, ...(r.volumes || {}) } });
  const out = off.createGain(); out.gain.value = r.volume ?? 0.85; out.connect(mixer.bus('music'));
  const eng = buildEngine(off, out, { style, seed: r.seed ?? 1, intensity: r.intensity, state: r.state || 'explore', solo: r.solo, mute: r.mute, events: r.events, tempo: r.tempo, offline: true });
  eng.start(0.02, true); eng.scheduleUntil(secs);
  const buffer = await off.startRendering();
  return { buffer, ...measure(buffer), key: eng.song.key, scale: eng.song.scale.map(x => mod(eng.song.root + x, 12)), tempo: eng.song.tempo, chords: eng.song.chords, wav: () => encodeWAV(buffer) };
}

// ---- the game-facing object ------------------------------------------------------------------------------------------------------------------------------------
export function createMusic(opts = {}) {
  const o = { style: 'synthwave', seed: 1, mixer: null, context: null, bus: 'music', volume: 0.85, intensity: undefined, state: 'explore', tempo: undefined, autoPlay: true, autoStart: true, ...opts };
  if (!STYLES[o.style]) o.style = 'synthwave';
  const mixer = o.mixer || createMixer({ context: o.context, autoStart: o.autoStart });
  const ctx = mixer.context, subs = {};
  const silent = { mixer, context: null, style: o.style, seed: o.seed, key: '', tempo: 0, chords: [], intensity: 0, state: o.state, play() {}, stop() {}, setIntensity() {}, setState() {}, stinger() {}, setStyle() {}, stemLevels: () => ({}), position: {}, on: () => () => {}, analyser: null, render: async () => null, dispose() {} };
  if (!ctx) return silent;
  const out = ctx.createGain(); out.gain.value = o.volume; out.connect(mixer.bus(o.bus));
  const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.8; out.connect(analyser);
  let eng = null, playing = false;
  const cfg = () => ({ style: o.style, seed: o.seed, intensity: o.intensity, state: o.state, tempo: o.tempo });
  const make = () => { const e = buildEngine(ctx, out, cfg()); e.st.subs = subs; return e; };
  const api = {
    mixer, context: ctx, analyser,
    get style() { return o.style; }, get seed() { return o.seed; }, get key() { return eng ? eng.song.key : compose(o.style, o.seed).key; },
    get tempo() { return eng ? eng.seq.tempo : o.tempo || compose(o.style, o.seed).tempo; }, get chords() { return (eng ? eng.song : compose(o.style, o.seed)).chords; },
    get intensity() { return eng ? eng.st.intensity : o.intensity ?? STATES[o.state].intensity; }, set intensity(v) { api.setIntensity(v); },
    get state() { return eng ? eng.st.state : o.state; },
    get position() { return eng ? { bar: eng.st.bar, beat: eng.seq.step >> 2, section: eng.st.section } : { bar: 0, beat: 0, section: 'A' }; },
    play() { if (playing) return api; if (!eng) eng = make(); eng.start(ctx.currentTime + 0.08); playing = true; return api; },
    stop(fade = 1) { if (eng) { eng.stop(ctx.currentTime, fade); eng = null; } playing = false; return api; },
    setIntensity(v, sec = 2) { o.intensity = Math.max(0, Math.min(1, +v || 0)); if (eng) eng.setIntensity(o.intensity, sec); return api; },
    setState(name, now = false) { if (!STATES[name]) return api; o.state = name; o.intensity = undefined; if (eng) eng.setState(name, now); return api; },
    stinger(name) { if (eng) eng.stinger(name); return api; },
    setStyle(style, seed = o.seed) {
      if (!STYLES[style]) return api; o.style = style; o.seed = seed;
      if (!eng) return api;
      const old = eng, at = old.seq.nextBar().t, keep = old.st.intensity, state = old.st.state; old.stop(at, 0.6);
      eng = buildEngine(ctx, out, { ...cfg(), intensity: keep, state }); eng.st.subs = subs; eng.start(at); return api;
    },
    stemLevels() { return eng ? { ...eng.st.targets } : {}; },
    on(ev, fn) { (subs[ev] = subs[ev] || []).push(fn); return () => { const L = subs[ev]; const i = L.indexOf(fn); if (i >= 0) L.splice(i, 1); }; },
    render(seconds = 30, ro = {}) { return renderMusic({ style: o.style, seed: o.seed, intensity: o.intensity, state: o.state, tempo: o.tempo, seconds, ...ro }); },
    dispose() { api.stop(0.2); out.disconnect(); if (!o.mixer) mixer.dispose(); },
  };
  if (o.autoPlay) api.play();
  return api;
}
