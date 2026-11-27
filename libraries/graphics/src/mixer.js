/**
 * lens-graphics/mixer.js: a game sound mixer with 3D sound, for the browser's Web Audio API (no files, no network).
 *
 * One call gives six buses (master, music, sfx, ambience, voice, ui) with volume and mute, ducking (music and ambience dip under voice lines and explosions),
 * a glue compressor, a limiter and a hard ceiling on the master (the output never passes -0.1 dBFS), a voice cap with priorities that steals the least
 * important sound, 3D sources tied to three.js objects (HRTF panner, distance roll-off, doppler from the real per-frame velocity, an occlusion low-pass hook),
 * reverb zones with procedural impulse responses (room, hall, cave, outdoors), and a listener that follows the camera. `volumes` is a plain object a settings
 * screen binds to directly. The AudioContext is made at once (suspended) and resumed on the first click / key press.
 *
 *   import { createMixer } from 'lens-graphics/mixer.js';
 *   const mixer = createMixer();                                    // or createMixer({ volumes: saved.volumes })
 *   mixer.volumes.music = 0.6;                                      // live; JSON.stringify(mixer.volumes) to save; or mixer.bindSettings(settings)
 *   const engine = mixer.spatial(car, { bus: 'sfx', refDistance: 6 }); // a three Object3D (or {x,y,z}); connect any node to engine.input
 *   mixer.play((ctx, out, t) => { const o = ctx.createOscillator(); o.connect(out); o.start(t); o.stop(t + 0.3); return 0.3; }, { bus: 'sfx', priority: 2, position: { x: 3, y: 0, z: -5 } });
 *   mixer.reverbZone({ type: 'cave', position: { x: 0, y: 0, z: -80 }, radius: 25 });
 *   mixer.duck(0.3, { hold: 1.2 });                                 // an explosion: music and ambience dip, then come back
 *   const sfx = mixer.sfx(), world = mixer.audio({ forest: 0.6 });  // effects + world sound through these buses
 *   // every frame:
 *   mixer.update(dt, camera);                                       // listener, doppler, occlusion, reverb zones, voice-bus ducking
 *
 * Options (all optional): context (an AudioContext or OfflineAudioContext; default a new AudioContext), volumes ({ master: 0.9, music: 0.7, sfx: 1, ambience: 0.8,
 * voice: 1, ui: 0.8 }), muted ({}), maxVoices (32), limiter (true), ceiling (-0.1 dBFS), autoStart (true: resume on the first gesture), dom (window),
 * ducking ({ voice: { music: 0.35, ambience: 0.5 } }: when a bus is busy, these buses drop to these gains), reverb ('outdoors': the reverb outside every zone),
 * reverbSends ({ sfx: 0.6, ambience: 0.35, voice: 0.25, ui: 0, music: 0 }), speedOfSound (343 m/s). Doppler is a delay line of distance / speedOfSound per source, so the
 * pitch bends exactly as in air for any sound, and a far source is also heard late (100 m: 0.29 s); doppler: 0 turns both off for that source.
 * Returned: { context, buses { name: GainNode input }, bus(name) -> AudioNode, volumes (plain object: setting a key applies it), muted (same), set(name, v),
 *   get(name), mute(name, on = true), setVolumes(obj), getVolumes() -> copy, bindSettings(settings), duck(gain, { buses, attack, hold, release, at }),
 *   play(make(ctx, out, time) -> duration | { duration, stop(t) }, { bus, priority, position, object, volume, at, duck }) -> handle | null,
 *   spatial(objectOrPosition, { bus, volume, refDistance 4, maxDistance 500, rolloff 1, distanceModel 'inverse', doppler 1, occlusion fn(src, listener) -> 0..1,
 *     coneInner, coneOuter }) -> { input, panner, position, velocity, dopplerRatio, setOcclusion(0..1), setTarget(obj), setVolume(v), dispose() },
 *   reverbZone({ type, position, radius 20, wet 1 }) -> { remove() }, setReverb(type, wet), analyser(bus = 'master') -> AnalyserNode, levels() -> { bus: { rms, peak } },
 *   activeVoices(), audio(opts) (lens audio.js on this mixer: beds on the ambience bus, engines and footsteps on sfx), sfx(opts) (lens sfx.js effects on the sfx bus,
 *   UI presets on ui), start(), update(dt, camera), dispose() }. Every sound made through it obeys `volumes`, so one settings screen controls the whole game.
 * Helpers: impulseResponse(ctx, type) -> AudioBuffer, measure(audioBuffer, from?, to?) -> { rms, peak, rmsDb, peakDb, nan }, encodeWAV(audioBuffer) -> ArrayBuffer.
 */
import { createAudio } from './audio.js';
import { createSfx } from './sfx.js';

export const BUSES = ['master', 'music', 'sfx', 'ambience', 'voice', 'ui'];
const DEF_VOL = { master: 0.9, music: 0.7, sfx: 1, ambience: 0.8, voice: 1, ui: 0.8 };
const clamp01 = v => Math.max(0, Math.min(1, +v || 0));

export function createMixer(opts = {}) {
  const o = { context: null, volumes: {}, muted: {}, maxVoices: 32, limiter: true, ceiling: -0.1, autoStart: true, dom: typeof window !== 'undefined' ? window : null,
    ducking: { voice: { music: 0.35, ambience: 0.5 } }, reverb: 'outdoors', reverbSends: { sfx: 0.6, ambience: 0.35, voice: 0.25, ui: 0, music: 0 }, speedOfSound: 343, ...opts };
  const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  const ctx = o.context || (AC ? new AC() : null);
  const vol = { ...DEF_VOL, ...o.volumes }, mut = {};
  const volumes = {}, muted = {}, buses = {}, nodes = {};
  const voices = [], spatials = new Set(), zones = new Set(), analysers = {}, subs = [];
  const listener = { x: 0, y: 0, z: 0 };
  let reverbIn = null, revTypes = {}, baseReverb = { type: o.reverb, wet: 1 };

  const api = { context: ctx, buses, volumes, muted, bus: n => buses[n] || buses.sfx, set, get: n => vol[n], mute, setVolumes, getVolumes: () => ({ ...vol }), bindSettings,
    duck, play, spatial, reverbZone, setReverb, analyser, levels, activeVoices: () => voices.length, audio, sfx, start, update, dispose };
  for (const n of BUSES) {
    Object.defineProperty(volumes, n, { enumerable: true, get: () => vol[n], set: v => set(n, v) });
    Object.defineProperty(muted, n, { enumerable: true, get: () => !!mut[n], set: v => mute(n, v) });
  }
  if (!ctx) { // no Web Audio: every call is a harmless no-op
    Object.assign(api, { play: () => null, spatial: () => ({ input: null, setOcclusion() {}, setTarget() {}, setVolume() {}, dispose() {}, position: listener, velocity: listener, dopplerRatio: 1 }),
      reverbZone: () => ({ remove() {} }), analyser: () => null, levels: () => ({}), update() {}, duck: () => api, audio: () => null });
    return api;
  }
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const now = () => ctx.currentTime;

  // ---- master chain: volume -> glue compressor -> limiter -> ceiling (a bounded wave shaper: nothing gets past it) -> destination -------------------------
  const out = gain(1);
  let tail = out;
  if (o.limiter) {
    const glue = ctx.createDynamicsCompressor(); glue.threshold.value = -16; glue.knee.value = 8; glue.ratio.value = 3; glue.attack.value = 0.01; glue.release.value = 0.25;
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
    const ceil = Math.pow(10, o.ceiling / 20), pre = gain(0.5), shaper = ctx.createWaveShaper(), N = 4097, c = new Float32Array(N), knee = 0.8 * ceil;
    for (let i = 0; i < N; i++) { const u = (i / (N - 1) * 2 - 1) * 2, a = Math.abs(u); c[i] = Math.sign(u) * (a < knee ? a : knee + (ceil - knee) * Math.tanh((a - knee) / (ceil - knee))); }
    shaper.curve = c; shaper.oversample = 'none';
    out.connect(glue); glue.connect(lim); lim.connect(pre); pre.connect(shaper); tail = shaper;
  }
  tail.connect(ctx.destination); nodes.post = tail;

  // each bus: input -> volume -> mute -> duck -> (master | out); sends to the reverb from the duck stage
  reverbIn = gain(1);
  for (const n of BUSES) {
    const input = gain(1), v = gain(vol[n]), m = gain(mut[n] ? 0 : 1), d = gain(1);
    input.connect(v); v.connect(m); m.connect(d);
    nodes[n] = { input, v, m, d };
    buses[n] = input;
  }
  for (const n of BUSES) if (n !== 'master') { nodes[n].d.connect(buses.master); const s = o.reverbSends[n] || 0; nodes[n].send = gain(s); nodes[n].d.connect(nodes[n].send); nodes[n].send.connect(reverbIn); }
  nodes.master.d.connect(out);
  for (const k in o.muted) mute(k, o.muted[k]);

  // ---- volumes / settings -------------------------------------------------------------------------------------------------------------------------------
  function set(n, v) { if (!(n in DEF_VOL)) return api; vol[n] = clamp01(v); nodes[n].v.gain.setTargetAtTime(vol[n], now(), 0.05); for (const f of subs) f(n, vol[n]); return api; }
  function mute(n, on = true) { if (!(n in DEF_VOL)) return api; mut[n] = !!on; nodes[n].m.gain.setTargetAtTime(on ? 0 : 1, now(), 0.03); return api; }
  function setVolumes(obj = {}) { for (const k in obj) set(k, obj[k]); return api; }
  function bindSettings(settings) { // lens settings.js (or anything with get(key) and on('change', fn(key, value)))
    if (!settings) return api;
    for (const n of BUSES) { const v = settings.get && settings.get(n); if (typeof v === 'number') set(n, v); }
    settings.on && settings.on('change', (k, v) => { if (k in DEF_VOL && typeof v === 'number') set(k, v); });
    return api;
  }

  // ---- ducking -------------------------------------------------------------------------------------------------------------------------------------------
  const duckUntil = {};  // bus -> { until, depth }
  function duck(depth = 0.4, d = {}) {
    const list = d.buses || ['music', 'ambience'], t = d.at ?? now(), a = d.attack ?? 0.06, h = d.hold ?? 0.6, r = d.release ?? 0.8;
    for (const n of list) {
      const g = nodes[n] && nodes[n].d.gain; if (!g) continue;
      const cur = duckUntil[n], end = t + a + h;
      const dep = cur && cur.until > t ? Math.min(cur.depth, depth) : depth;
      g.cancelScheduledValues(t); g.setTargetAtTime(dep, t, a / 3); g.setTargetAtTime(1, Math.max(end, cur && cur.until > t ? cur.until : 0), r / 3);
      duckUntil[n] = { until: Math.max(end, cur && cur.until > t ? cur.until : 0), depth: dep };
    }
    return api;
  }

  // ---- voices: a cap with priorities; a new sound steals the lowest-priority, oldest one when the cap is reached -----------------------------------------
  function play(make, p = {}) {
    if (typeof make !== 'function') return null;
    const pr = p.priority ?? 0, t = p.at ?? now() + 0.005;
    for (let i = voices.length - 1; i >= 0; i--) if (voices[i].end <= now()) voices.splice(i, 1);
    if (voices.length >= o.maxVoices) {
      let w = -1; for (let i = 0; i < voices.length; i++) if (voices[i].priority <= pr && (w < 0 || voices[i].priority < voices[w].priority || (voices[i].priority === voices[w].priority && voices[i].start < voices[w].start))) w = i;
      if (w < 0) return null;            // everything playing matters more
      voices[w].stop(0.03);
    }
    const bus = p.bus || 'sfx', vg = gain(p.volume ?? 1);
    let sp = null;
    if (p.position || p.object) { sp = spatial(p.object || p.position, { bus, ...(p.spatial || {}) }); vg.connect(sp.input); } else vg.connect(api.bus(bus));
    const r = make(ctx, vg, t);
    const dur = typeof r === 'number' ? r : r && r.duration != null ? r.duration : 2;
    const h = { priority: pr, start: t, end: t + dur + 0.1, playing: true, spatial: sp,
      stop(fade = 0.05) {
        if (!h.playing) return; h.playing = false; const s = now();
        vg.gain.cancelScheduledValues(s); vg.gain.setTargetAtTime(0, s, fade / 3);
        if (r && r.stop) r.stop(s + fade * 2);
        const i = voices.indexOf(h); if (i >= 0) voices.splice(i, 1);
        later(fade * 2 + 0.1, () => { vg.disconnect(); sp && sp.dispose(); });
      } };
    voices.push(h);
    later(dur + 0.3, () => { if (h.playing) { h.playing = false; const i = voices.indexOf(h); if (i >= 0) voices.splice(i, 1); vg.disconnect(); sp && sp.dispose(); } });
    const dk = p.duck ?? (bus === 'voice' ? o.ducking.voice : null);
    if (typeof dk === 'number') duck(dk, { at: t, hold: dur });
    else if (dk) for (const n in dk) duck(dk[n], { buses: [n], at: t, hold: dur });
    return h;
  }
  const isOffline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
  function later(sec, fn) { if (!isOffline) setTimeout(fn, sec * 1000); }

  // ---- 3D sources ------------------------------------------------------------------------------------------------------------------------------------------
  function worldPos(target, into) {   // a three Object3D (world position; a top-level object's own position), anything with .position, or {x, y, z}
    if (!target) return into;
    const e = target.isObject3D && target.parent && target.matrixWorld.elements, src = e ? null : target.position && target.position.x !== undefined ? target.position : target;
    if (e) { into.x = e[12]; into.y = e[13]; into.z = e[14]; } else { into.x = src.x || 0; into.y = src.y || 0; into.z = src.z || 0; }
    return into;
  }
  function spatial(target, s = {}) {
    const p = ctx.createPanner();
    p.panningModel = s.panningModel || 'HRTF'; p.distanceModel = s.distanceModel || 'inverse'; p.refDistance = s.refDistance ?? 4; p.maxDistance = s.maxDistance ?? 500; p.rolloffFactor = s.rolloff ?? 1;
    if (s.coneInner != null) { p.coneInnerAngle = s.coneInner; p.coneOuterAngle = s.coneOuter ?? 360; p.coneOuterGain = s.coneOuterGain ?? 0.3; }
    const input = gain(1), lp = ctx.createBiquadFilter(), occG = gain(1), vg = gain(s.volume ?? 1), dop = s.doppler ?? 1;
    lp.type = 'lowpass'; lp.frequency.value = 22000; lp.Q.value = 0.5;
    const maxDelay = Math.min(179, Math.max(1, (p.maxDistance * 1.5 * Math.max(dop, 0.01)) / o.speedOfSound));
    const delay = dop > 0 ? ctx.createDelay(maxDelay) : null;
    input.connect(lp); lp.connect(occG); if (delay) { occG.connect(delay); delay.connect(p); } else occG.connect(p); p.connect(vg); vg.connect(api.bus(s.bus || 'sfx'));
    const h = { input, panner: p, position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, dopplerRatio: 1, occlusion: 0, target, frame: 0, first: true,
      setOcclusion(a) { a = clamp01(a); h.occlusion = a; const t = now(); lp.frequency.setTargetAtTime(22000 * Math.pow(500 / 22000, a), t, 0.06); occG.gain.setTargetAtTime(1 - 0.55 * a, t, 0.06); return h; },
      setTarget(obj) { h.target = obj; return h; }, setVolume(v) { vg.gain.setTargetAtTime(v, now(), 0.05); return h; },
      dispose() { spatials.delete(h); input.disconnect(); p.disconnect(); vg.disconnect(); } };
    h.occlusionFn = s.occlusion || null; h.occEvery = s.occlusionEvery ?? 3; h.dop = dop; h.delay = delay; h.last = { x: 0, y: 0, z: 0 };
    spatials.add(h); place(h, 0, true);
    return h;
  }
  function place(h, dt, snap) {
    const pos = worldPos(h.target, h.position), t = now(), p = h.panner;
    if (!snap && dt > 0 && !h.first) { h.velocity.x = (pos.x - h.last.x) / dt; h.velocity.y = (pos.y - h.last.y) / dt; h.velocity.z = (pos.z - h.last.z) / dt; }
    h.first = false; h.last.x = pos.x; h.last.y = pos.y; h.last.z = pos.z;
    if (p.positionX) {
      if (snap) { p.positionX.setValueAtTime(pos.x, t); p.positionY.setValueAtTime(pos.y, t); p.positionZ.setValueAtTime(pos.z, t); }
      else { p.positionX.setTargetAtTime(pos.x, t, 0.02); p.positionY.setTargetAtTime(pos.y, t, 0.02); p.positionZ.setTargetAtTime(pos.z, t, 0.02); }
    } else p.setPosition(pos.x, pos.y, pos.z);
    // doppler: the sound travels to the listener through a delay line of distance / c; a changing distance bends the pitch exactly as in air
    const dx = pos.x - listener.x, dy = pos.y - listener.y, dz = pos.z - listener.z, dist = Math.hypot(dx, dy, dz) || 1e-6;
    if (h.delay) { const d = Math.min(h.delay.delayTime.maxValue || 1, dist * h.dop / o.speedOfSound); snap ? h.delay.delayTime.setValueAtTime(d, t) : h.delay.delayTime.setTargetAtTime(d, t, 0.03); }
    const lv = listener.v || listener, vr = ((h.velocity.x - (lv.vx || 0)) * dx + (h.velocity.y - (lv.vy || 0)) * dy + (h.velocity.z - (lv.vz || 0)) * dz) / dist;   // + = moving away
    h.dopplerRatio = h.dop > 0 ? o.speedOfSound / (o.speedOfSound + vr * h.dop) : 1;
    if (h.occlusionFn && (++h.frame % h.occEvery === 0)) h.setOcclusion(h.occlusionFn(pos, listener, h));
  }

  // ---- reverb zones ---------------------------------------------------------------------------------------------------------------------------------------
  function revType(type) {
    if (!REVERBS[type]) type = 'room';
    if (!revTypes[type]) { const c = ctx.createConvolver(); c.buffer = impulseResponse(ctx, type); const g = gain(0); reverbIn.connect(c); c.connect(g); g.connect(buses.master); revTypes[type] = { c, g, w: 0 }; }
    return revTypes[type];
  }
  function reverbZone(z = {}) {
    const zone = { type: z.type || 'room', position: { x: 0, y: 0, z: 0, ...(z.position || {}) }, radius: z.radius ?? 20, wet: z.wet ?? 1, remove() { zones.delete(zone); applyReverb(); } };
    revType(zone.type); zones.add(zone); applyReverb(); return zone;
  }
  function setReverb(type, wet = 1) { baseReverb = { type, wet }; if (type) revType(type); applyReverb(); return api; }
  function applyReverb(tc = 0.4) {
    for (const k in revTypes) revTypes[k].w = 0;
    let inside = 0;
    for (const z of zones) {   // full inside 80% of the radius, fading to nothing at the edge
      const d = Math.hypot(listener.x - z.position.x, listener.y - z.position.y, listener.z - z.position.z), k = Math.max(0, Math.min(1, (z.radius - d) / (z.radius * 0.2)));
      if (k > 0) { revTypes[z.type].w = Math.max(revTypes[z.type].w, k * z.wet); inside = Math.max(inside, k); }
    }
    if (baseReverb.type) revType(baseReverb.type).w = Math.max(revTypes[baseReverb.type].w, (1 - inside) * baseReverb.wet);
    for (const k in revTypes) revTypes[k].g.gain.setTargetAtTime(revTypes[k].w * (REVERBS[k].level || 1), now(), tc);
  }
  if (baseReverb.type) applyReverb(0.01);

  // ---- analysers / meters ------------------------------------------------------------------------------------------------------------------------------
  function analyser(n = 'master') {
    if (analysers[n]) return analysers[n].node;
    const a = ctx.createAnalyser(); a.fftSize = 2048; a.smoothingTimeConstant = 0.75;
    (n === 'master' ? nodes.post : nodes[n] ? nodes[n].d : nodes.post).connect(a);
    analysers[n] = { node: a, buf: new Float32Array(a.fftSize), out: { rms: 0, peak: 0 } };
    return a;
  }
  const res = {};
  function levels() {   // the same object every call: no per-frame garbage
    for (const n in analysers) { const A = analysers[n]; A.node.getFloatTimeDomainData(A.buf); let s = 0, pk = 0; for (let i = 0; i < A.buf.length; i++) { const v = A.buf[i]; s += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; } A.out.rms = Math.sqrt(s / A.buf.length); A.out.peak = pk; res[n] = A.out; }
    return res;
  }

  // ---- lens audio.js / sfx.js on this mixer: beds on the ambience bus (or aopts.bus), engines, footsteps and effects on sfx, UI sounds on ui ------------
  function audio(aopts = {}) { return createAudio({ ...aopts, mixer: api, autoStart: false, dom: null }); }
  function sfx(sopts = {}) { return createSfx({ ...sopts, mixer: api }); }

  // ---- start on the first gesture ------------------------------------------------------------------------------------------------------------------------
  const gesture = () => start();
  if (!isOffline && o.autoStart && o.dom && ctx.state !== 'running') for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.addEventListener(e, gesture);
  function start() {
    if (!isOffline && ctx.state === 'suspended' && ctx.resume) ctx.resume();
    if (o.dom) for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.removeEventListener(e, gesture);
    return api;
  }

  // ---- per frame -----------------------------------------------------------------------------------------------------------------------------------------
  const fwd = { x: 0, y: 0, z: -1 }, upv = { x: 0, y: 1, z: 0 }, lvel = { vx: 0, vy: 0, vz: 0 };
  let voiceBuf = null, voiceHot = 0, revTimer = 0;
  listener.v = lvel;
  function update(dt = 1 / 60, camera) {
    const t = now();
    if (camera) {
      const L = ctx.listener, e = camera.matrixWorld ? camera.matrixWorld.elements : null, p = camera.position || camera;
      const px = e ? e[12] : p.x, py = e ? e[13] : p.y, pz = e ? e[14] : p.z;
      if (dt > 0) { lvel.vx = (px - listener.x) / dt; lvel.vy = (py - listener.y) / dt; lvel.vz = (pz - listener.z) / dt; }
      listener.x = px; listener.y = py; listener.z = pz;
      if (e) { fwd.x = -e[8]; fwd.y = -e[9]; fwd.z = -e[10]; upv.x = e[4]; upv.y = e[5]; upv.z = e[6]; }
      if (L.positionX) {
        L.positionX.setTargetAtTime(px, t, 0.02); L.positionY.setTargetAtTime(py, t, 0.02); L.positionZ.setTargetAtTime(pz, t, 0.02);
        L.forwardX.setTargetAtTime(fwd.x, t, 0.02); L.forwardY.setTargetAtTime(fwd.y, t, 0.02); L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
        L.upX.setTargetAtTime(upv.x, t, 0.02); L.upY.setTargetAtTime(upv.y, t, 0.02); L.upZ.setTargetAtTime(upv.z, t, 0.02);
      } else { L.setPosition(px, py, pz); L.setOrientation(fwd.x, fwd.y, fwd.z, upv.x, upv.y, upv.z); }
    }
    for (const h of spatials) place(h, dt, false);
    if ((revTimer += dt) > 0.1 && (zones.size || camera)) { revTimer = 0; applyReverb(); }
    // the voice bus ducks music while anything plays on it (a speech clip or media element connected to buses.voice too, not only play())
    if (o.ducking.voice && !isOffline) {
      if (!voiceBuf) { analyser('voice'); voiceBuf = analysers.voice.buf; }
      analysers.voice.node.getFloatTimeDomainData(voiceBuf); let s = 0; for (let i = 0; i < voiceBuf.length; i += 4) s += voiceBuf[i] * voiceBuf[i];
      if (Math.sqrt(s / (voiceBuf.length / 4)) > 0.01) { if (voiceHot <= 0) for (const n in o.ducking.voice) duck(o.ducking.voice[n], { buses: [n], hold: 0.4 }); voiceHot = 0.3; }
      else voiceHot -= dt;
    }
  }

  function dispose() {
    if (o.dom) for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.removeEventListener(e, gesture);
    for (const h of [...spatials]) h.dispose();
    if (!o.context && ctx.close) ctx.close();
  }
  return api;
}

// ---- procedural impulse responses: decaying stereo noise, darker as it fades, with early reflections; each space has its own shape ---------------------------
const REVERBS = {
  room: { dur: 0.9, pre: 0.004, damp0: 9000, damp1: 2500, early: [[0.011, 0.5], [0.017, 0.4], [0.023, 0.35], [0.031, 0.3]], density: 1, level: 0.9 },
  hall: { dur: 2.9, pre: 0.022, damp0: 8000, damp1: 1600, early: [[0.024, 0.35], [0.037, 0.3], [0.051, 0.28], [0.067, 0.22], [0.083, 0.18]], density: 1, level: 1 },
  cave: { dur: 4.8, pre: 0.035, damp0: 4200, damp1: 700, early: [[0.06, 0.55], [0.11, 0.45], [0.17, 0.4], [0.26, 0.3], [0.38, 0.22]], density: 0.9, level: 1.1 },
  outdoors: { dur: 0.7, pre: 0.002, damp0: 7000, damp1: 3000, early: [[0.09, 0.22], [0.21, 0.12], [0.43, 0.06]], density: 0.12, level: 0.5 },
};
export function impulseResponse(ctx, type = 'room') {
  const R = REVERBS[type] || REVERBS.room, sr = ctx.sampleRate, len = Math.ceil(sr * (R.dur + R.pre + 0.05)), buf = ctx.createBuffer(2, len, sr);
  let seed = 1234567 + type.length * 977;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch), pre = Math.floor(R.pre * sr); let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr, k = Math.min(1, t / R.dur), fc = R.damp0 * Math.pow(R.damp1 / R.damp0, k), a = 1 - Math.exp(-2 * Math.PI * fc / sr);
      const n = Math.abs(rnd()) < R.density ? rnd() : 0;
      lp += a * (n - lp);
      d[i] = lp * Math.exp(-6.9 * t / R.dur) * Math.min(1, t / 0.004);
    }
    for (const [tt, g] of R.early) { const i = Math.floor((R.pre + tt * (ch ? 1.07 : 1)) * sr); if (i < len) d[i] += g * (ch ? -1 : 1) * 0.8; }
  }
  return buf;
}

// ---- measuring and exporting ------------------------------------------------------------------------------------------------------------------------------
export function measure(buffer, from = 0, to) {
  const sr = buffer.sampleRate, a = Math.max(0, Math.floor(from * sr)), b = Math.min(buffer.length, to == null ? buffer.length : Math.floor(to * sr));
  let s = 0, pk = 0, nan = false, n = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) { const d = buffer.getChannelData(ch); for (let i = a; i < b; i++) { const v = d[i]; if (v !== v) { nan = true; continue; } s += v * v; n++; const x = v < 0 ? -v : v; if (x > pk) pk = x; } }
  const rms = Math.sqrt(s / Math.max(1, n)), db = v => v > 0 ? 20 * Math.log10(v) : -Infinity;
  return { rms, peak: pk, rmsDb: db(rms), peakDb: db(pk), nan };
}
export function encodeWAV(buffer) {
  const ch = buffer.numberOfChannels, sr = buffer.sampleRate, n = buffer.length, ab = new ArrayBuffer(44 + n * ch * 2), v = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buffer.getChannelData(c));
  let off = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, data[c][i] || 0)); v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true); off += 2; }
  return ab;
}
