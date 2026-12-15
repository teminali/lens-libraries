/**
 * lens-graphics/audio.js: procedural world sound with no files, for the browser's Web Audio API.
 *
 * One call gives ambience beds you mix with one number each (ocean surf, gusting wind, rain, rolling thunder, and wildlife that follows the time of day:
 * jungle, temperate forest (songbirds, cuckoo, woodpecker by day; crickets, frogs, owls at night), coast (seagulls), distant animals (crows, cows, dogs; wolves
 * at night)); animal calls are 3D one-shots placed around the listener. Engines for every vehicle (jeep, car, muscle V8, truck diesel, motorbike V-twin,
 * propeller plane, jet, boat outboard, electric) built from each engine's firing pattern and driven by speed, throttle and a gearbox; footsteps on any
 * surface (lens sfx.js recipes). With `mixer` (lens mixer.js) beds go to the ambience bus and engines / steps to the sfx bus, so one settings screen
 * (mixer.volumes) controls everything; without it, it plays by itself. Browsers allow sound only after a click or key press: start() runs on the first one.
 *
 *   import { createAudio } from 'lens-graphics/audio.js';
 *   const audio = createAudio({ mixer, wind: 0.3, forest: 0.6, time: sky.time });   // or createAudio({ wind: 0.4, jungle: 0.5 }) alone, or mixer.audio({...})
 *   audio.set('rain', 0.7); audio.set('coast', 0.5);         // 0..1, faded smoothly
 *   audio.setTime(21.5);                                     // hours: the forest turns to crickets, frogs and owls (or pass { sky } and it follows sky.time)
 *   // every frame:
 *   audio.update(dt, camera);                                // listener (with a mixer: mixer.update(dt, camera) does that; audio.update is then optional)
 *   audio.engine({ kind: 'motorbike', speed, throttle, position: bike.position });   // or engine(speed, throttle, position, rpm01); vehicle.js calls it
 *   audio.step('snow', hero.speed, hero.position);           // one footstep: louder and sharper when running
 *   const plane = audio.engineVoice('prop', { position: plane.position }); plane.set(speed, throttle);   // more vehicles at once
 *   audio.call('owl', { x: 12, y: 8, z: -30 });              // one animal call from a place
 *
 * Options (all optional): mixer (lens createMixer: routes through its buses; its context is used), volume (0.8), ocean (0), wind (0.3 when no bed is named, else 0), jungle (0), rain (0),
 * thunder (0: how often thunder rolls by itself, 0..1), forest (0), coast (0), animals (0), time (10: hours 0..24 for the wildlife), sky (a createSky: its
 * time is followed), engine ('jeep': the kind engine() uses), bus ('ambience': the beds' mixer bus), autoStart (true), dom (window), context (AudioContext).
 * Returned: { context, mixer, sfx (the lens sfx.js player it uses; there from the first line: until start() (the first click or key) its calls play nothing), start(), set(name, value) (beds above, 'thunder', 'master'; with a mixer also 'music', 'sfx',
 * 'ambience', 'ui', 'voice' set its buses), get(name), time (get/set), setTime(h), thunder(distance 0..1 = 0.5), call(name, position?, volume = 1),
 * engine(speed m/s | { kind, speed, throttle, position, rpm } | null to stop, throttle 0..1, position?, rpm 0..1?, kind?), engineVoice(kind, { position, volume })
 * -> { kind, rpm, set(speed, throttle, rpm01?, position?), silence(), stop() }, step(surface, speed m/s, position?), footstep(surface = 'grass', position?, volume = 1),
 * source(kind, position, volume = 1) -> { position, setVolume(v), setPosition(x, y, z), stop() }, update(dt, camera),
 * render(seconds?, onTick(t)) (OfflineAudioContext only: drives the beds' clock and resolves to the AudioBuffer), dispose() }.
 * Surfaces: grass, dirt, sand, rock, gravel, snow, mud, metal, wood, water (stone, concrete, tile -> rock; floor, planks -> wood; leaves -> grass; ice -> rock).
 * Exported: BEDS, ENGINE_KINDS, ENGINES (profiles: cylinders, rpm range, gears m/s, filter, extras), timeOfDay(h) -> { day, night, dawn, dusk }.
 * Without Web Audio (node, old browsers) every call is a silent no-op.
 *
 * API: createAudio({ mixer, volume: 0.8, wind, forest, jungle, ocean, rain, coast, animals, thunder (0..1 by itself), time (hours), sky, engine: 'jeep' }) -> audio (shell.audio is one)
 *   audio: start() (the first click or key does it), set(name, value) (a bed: 'wind' 'rain' 'forest' ..., 'thunder', 'master'), get(name), setTime(h), thunder(distance 0..1),
 *   call(name, position, volume), sfx (sfx.js player), engine(speed | { kind, speed, throttle, position, rpm } | null), engineVoice(kind, { position, volume }) -> { set, silence(), stop() },
 *   step(surface, speed, position), footstep(surface, position, volume), source(kind, position, volume) -> { setVolume, setPosition, stop() }, update(dt, camera), dispose()
 *   surfaces: grass dirt sand rock gravel snow mud metal wood water; timeOfDay(h) -> { day, night, dawn, dusk }
 */
import { createSfx, SURFACES } from './sfx.js';

// engine profiles: cylinders and stroke make the firing pattern (fire: crank phases of an uneven engine; cross: bank-to-bank level difference), rpm range,
// gear tops (m/s), lowpass [base, + throttle, + rpm], exhaust resonance (Hz), drive (distortion) and extras (intake roar, diesel clatter, turbo, prop, water)
export const ENGINES = {
  jeep: { cyl: 4, stroke: 4, idle: 800, max: 6000, gears: [8, 15, 23, 31, 40], lp: [300, 1700, 1400], res: 160, drive: 2.5, intake: 0.25, level: 1 },
  car: { cyl: 4, stroke: 4, idle: 850, max: 7000, gears: [9, 17, 26, 36, 47, 60], lp: [400, 2200, 1800], res: 220, drive: 2, intake: 0.2, pops: 1, level: 0.9 },
  muscle: { cyl: 8, stroke: 4, cross: 0.35, idle: 700, max: 6200, gears: [10, 19, 29, 40, 55], lp: [300, 1800, 1500], res: 110, drive: 3, intake: 0.3, pops: 1, level: 1.1 },
  truck: { cyl: 6, stroke: 4, idle: 600, max: 2500, gears: [3, 6, 9, 13, 17, 21, 25, 30], lp: [200, 900, 800], res: 90, drive: 3, intake: 0.15, clatter: 0.35, turbo: 0.12, level: 1.1 },
  motorbike: { cyl: 2, stroke: 4, fire: [0, 0.4375], idle: 1200, max: 11000, gears: [10, 18, 26, 34, 42, 52], lp: [500, 3800, 2500], res: 300, drive: 4, intake: 0.2, pops: 1, level: 0.9 },
  prop: { cyl: 9, stroke: 4, idle: 700, max: 2700, prop: 3, lp: [300, 1200, 900], res: 120, drive: 2.5, intake: 0.1, level: 1 },
  boat: { cyl: 2, stroke: 2, idle: 900, max: 6000, lp: [250, 1100, 900], res: 200, drive: 5, intake: 0.1, water: 0.5, level: 0.9 },
  jet: { jet: true, level: 1 },
  electric: { electric: true, level: 0.8 },
};
export const ENGINE_KINDS = Object.keys(ENGINES);
export const BEDS = ['ocean', 'wind', 'jungle', 'rain', 'forest', 'coast', 'animals'];
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function timeOfDay(h = 12) {
  h = ((h % 24) + 24) % 24;
  return { day: ss(5, 7, h) * (1 - ss(18.5, 20.5, h)), night: Math.min(1, 1 - ss(4.5, 6.5, h) + ss(19, 21, h)), dawn: ss(4.5, 5.5, h) * (1 - ss(7, 9, h)), dusk: ss(17.5, 19, h) * (1 - ss(20.5, 22, h)) };
}
const ALIAS = { stone: 'rock', concrete: 'rock', tile: 'rock', ice: 'rock', asphalt: 'rock', floor: 'wood', planks: 'wood', leaves: 'grass', forest: 'grass', shallow: 'water', swamp: 'mud' };
const WAVES = new WeakMap();
const TAU = Math.PI * 2;

export function createAudio(opts = {}) {
  // a bed plays only when asked: a page that names any bed gets just those (a launch film asking for wind and coast once got jungle cicadas and birds from a
  // default; rocket bench 2026-11-26); with none named, a light wind so the world is not silent
  const namedBed = ['ocean', 'wind', 'jungle', 'rain', 'thunder', 'forest', 'coast', 'animals'].some(k => opts[k] !== undefined);
  const o = { volume: 0.8, ocean: 0, wind: namedBed ? 0 : 0.3, jungle: 0, rain: 0, thunder: 0, forest: 0, coast: 0, animals: 0, time: 10, sky: null, engine: 'jeep', mixer: null, bus: 'ambience',
    autoStart: true, dom: typeof window !== 'undefined' ? window : null, context: null, ...opts };
  const mixer = o.mixer && o.mixer.context ? o.mixer : null;
  const levels = { ocean: o.ocean, wind: o.wind, jungle: o.jungle, rain: o.rain, thunder: o.thunder, forest: o.forest, coast: o.coast, animals: o.animals, master: o.volume };
  const AC = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  let ctx = null, master = null, amb = null, sfxOut = null, noise = null, timer = null, nextThunder = 0, eng = null, sfx = null, offline = false, time = o.time;
  // audio.sfx works from the first line: the real player is made by start() (on the first click or key), and before that it plays nothing instead of
  // throwing on null (alpine leg 6, 2026-12-06: `audio.sfx.play` on a page that had not been clicked yet)
  const sfxStandIn = new Proxy({}, { get: (_, k) => { if (k === 'then') return undefined; if (!sfx) return () => null; const v = sfx[k]; return typeof v === 'function' ? v.bind(sfx) : v; },
    set: (_, k, v) => { if (sfx) sfx[k] = v; return true; } });
  const beds = {}, sources = new Set(), voices = new Set(), lis = { x: 0, y: 0, z: 0, seen: false };

  const api = {
    get context() { return ctx; }, mixer, get sfx() { return sfxStandIn; }, get time() { return o.sky ? o.sky.time : time; }, set time(h) { time = +h || 0; },
    start, set, get, setTime: h => { time = +h || 0; return api; }, thunder, call, engine, engineVoice, step, footstep, source, update, render, dispose,
  };

  // ---- set up: at once with a mixer, else on the first gesture -------------------------------------------------------------------------------------
  const gesture = () => start();
  if (!mixer && !o.context && o.autoStart && o.dom && AC) for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.addEventListener(e, gesture);

  function start() {
    if (ctx) { if (ctx.state === 'suspended' && ctx.resume && !offline) ctx.resume(); return api; }
    if (!AC && !o.context && !mixer) return api;
    ctx = mixer ? mixer.context : o.context || new AC();
    offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
    if (ctx.state === 'suspended' && ctx.resume && !offline) ctx.resume();
    if (mixer) { amb = gain(o.volume); amb.connect(mixer.bus(o.bus)); sfxOut = gain(o.volume); sfxOut.connect(mixer.bus('sfx')); master = amb; }
    else {
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(ctx.destination);
      master = gain(levels.master); master.connect(comp); amb = gain(1); amb.connect(master); sfxOut = gain(1); sfxOut.connect(master);
    }
    sfx = createSfx(mixer ? { mixer } : { context: ctx, output: sfxOut });
    noise = { white: makeNoise('white'), pink: makeNoise('pink'), brown: makeNoise('brown') };
    for (const n of BEDS) if (levels[n] > 0) ensureBed(n);
    nextThunder = ctx.currentTime + 8;
    if (!offline) timer = setInterval(tick, 100);
    if (o.dom) for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.removeEventListener(e, gesture);
    return api;
  }

  function makeNoise(kind) {
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'pink') { // Paul Kellet's filter
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    }
    return buf;
  }
  const loop = (buf, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.loopStart = 0; s.start(0, Math.random() * 2.5); return s; };
  const filt = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const osc = (type, f) => { const x = ctx.createOscillator(); x.type = type; x.frequency.value = f; x.start(); return x; };
  const chain = (...nodes) => { for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]); return nodes[nodes.length - 1]; };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp01 = v => Math.max(0, Math.min(1, +v || 0));
  const tod = () => timeOfDay(api.time);
  const insects = (out, f, pulse, slow, level) => {   // a pulsed tone: crickets (fast square pulse) swelling slowly
    const g = gain(0), s = gain(level); chain(osc('sine', f), g, s, out);
    const pd = gain(0.5); chain(osc('square', pulse), pd, g.gain); const sd = gain(0.5); chain(osc('sine', slow), sd, g.gain);
    return s;
  };

  // ---- listener and 3D one-shots ---------------------------------------------------------------------------------------------------------------------
  function listenerPos() {
    if (lis.seen || !ctx) return lis; const L = ctx.listener;
    return L.positionX ? { x: L.positionX.value, y: L.positionY.value, z: L.positionZ.value } : lis;
  }
  // an animal call: around the listener (dist [min, max] m, height [min, max] m) or at a place; it lands on the ambience bus
  function fire(name, at, volume) {
    if (!sfx || !(volume > 0)) return null;
    return sfx.play(name, { at, volume, bus: o.bus, output: amb, priority: -1 });
  }
  function around(dist, h, center) {
    const c = center || listenerPos(), a = Math.random() * TAU, d = rnd(dist[0], dist[1]);
    return { x: c.x + Math.cos(a) * d, y: c.y + rnd(h[0], h[1]), z: c.z + Math.sin(a) * d };
  }
  function call(name, position, volume = 1) { if (!ctx) return null; return fire(name, position || around([15, 40], [2, 10]), volume); }

  // ---- ambience beds: each builds into `out` and has a tick(now) that schedules its events; `at` = a place (source) instead of around the listener ------
  // a bed of calls: [preset, weight(tod), distance, height, volume]; one call every ~1/(rate * weight) s
  function callBed(bedName, calls, rate, at) {
    let next = ctx.currentTime + rnd(0.2, 1.5);
    return now => {
      if (now < next) return;
      const f = tod(), w = calls.map(c => Math.max(0, c[1](f))), W = w.reduce((a, b) => a + b, 0);
      if (W < 0.02) { next = now + 1; return; }
      let u = Math.random() * W, i = 0; while (i < w.length - 1 && (u -= w[i]) > 0) i++;
      const [name, , dist, h, vol] = calls[i], lv = at ? at.volume : levels[bedName];
      fire(name, at ? around([0, 3], [0, 1], at.position) : around(dist, h), vol * lv * (mixer ? o.volume : 1));
      next = now + Math.min(6, -Math.log(1 - Math.random() * 0.95) / (rate * W));
    };
  }
  const BUILD = {
    ocean(out) {                                         // a wash under it all, then waves that swell, break and drag back over the sand
      chain(loop(noise.brown), filt('lowpass', 380), gain(0.5), out);
      const g = gain(0), f = filt('lowpass', 500, 0.5); chain(loop(noise.pink, 0.9), f, g, out);
      const hiss = gain(0), hf = filt('bandpass', 2500, 0.4); chain(loop(noise.white), hf, hiss, out);
      let next = ctx.currentTime + 0.5;
      return { tick(now) {
        if (now < next - 0.2) return;
        const t = Math.max(now, next), rise = rnd(2, 3.5), fall = rnd(3.5, 5.5), peak = rnd(0.7, 1.1);
        g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(peak, t, rise / 3); g.gain.setTargetAtTime(0.18, t + rise, fall / 3);
        f.frequency.cancelScheduledValues(t); f.frequency.setTargetAtTime(1400, t, rise / 2.5); f.frequency.setTargetAtTime(400, t + rise, fall / 3);
        hiss.gain.cancelScheduledValues(t); hiss.gain.setTargetAtTime(0, t, 0.5); hiss.gain.setTargetAtTime(0.22 * peak, t + rise * 0.9, 0.3); hiss.gain.setTargetAtTime(0, t + rise + 0.6, fall / 3);
        next = t + rise + fall * rnd(0.6, 1);
      } };
    },
    wind(out) {                                          // gusts: a breathy band that rises and falls, leaves rustling on top when it blows
      const g = gain(0.3), f = filt('bandpass', 700, 0.6); chain(loop(noise.pink), f, g, out);
      const lg = gain(0), lf = filt('highpass', 2600, 0.5), lp = filt('peaking', 5200, 1); lp.gain.value = 6; chain(loop(noise.white, 0.97), lf, lp, lg, out);
      let next = 0;
      return { tick(now) {
        if (now < next) return;
        const gust = Math.random() ** 1.5, dur = rnd(1.5, 4.5);
        g.gain.setTargetAtTime(0.2 + gust * 0.7, now, dur / 3); f.frequency.setTargetAtTime(450 + gust * 900, now, dur / 3);
        lg.gain.setTargetAtTime(gust * gust * 0.35, now, dur / 4);
        next = now + dur;
      } };
    },
    jungle(out, at) {                                    // cicadas and birds by day; crickets, frogs and tree frogs louder at night
      const ins = gain(0), am = osc('sine', 42), amG = gain(0.09); am.connect(amG); amG.connect(ins.gain);
      const insBase = ctx.createConstantSource(); insBase.offset.value = 0.1; insBase.connect(ins.gain); insBase.start();
      const cic = gain(1); chain(loop(noise.white), filt('bandpass', 6300, 9), ins, cic, out);
      const cr = insects(out, 4400, 17, 0.55, 0.6);
      const night = callBed('jungle', [['frog', f => f.night + f.dusk * 0.5, [10, 40], [0, 1], 0.6], ['tree-frog', f => f.night * 0.8, [6, 25], [1, 6], 0.45], ['owl', f => f.night * 0.08, [30, 70], [6, 15], 0.6]], 0.9, at);
      let next = 0;
      const SONGS = [
        (t, osc, g) => { for (let i = 0; i < 3; i++) { const s = t + i * 0.16; osc.frequency.setValueAtTime(2600, s); osc.frequency.exponentialRampToValueAtTime(4400, s + 0.09); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.25, s + 0.015); g.gain.linearRampToValueAtTime(0, s + 0.11); } return 0.6; },
        (t, osc, g) => { osc.frequency.setValueAtTime(1150, t); osc.frequency.setValueAtTime(1150, t + 0.28); osc.frequency.linearRampToValueAtTime(1550, t + 0.42); osc.frequency.setValueAtTime(1550, t + 0.62); // ko-el, rising
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.3, t + 0.04); g.gain.linearRampToValueAtTime(0.25, t + 0.26); g.gain.linearRampToValueAtTime(0.02, t + 0.3); g.gain.linearRampToValueAtTime(0.32, t + 0.36); g.gain.linearRampToValueAtTime(0, t + 0.68); return 0.75; },
        (t, osc, g) => { const n = 8 + (Math.random() * 6 | 0); for (let i = 0; i < n; i++) { const s = t + i * 0.055; osc.frequency.setValueAtTime(5200 - i * 120, s); osc.frequency.exponentialRampToValueAtTime(3600 - i * 80, s + 0.04); } // a falling trill
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.03); g.gain.setValueAtTime(0.18, t + n * 0.055 - 0.04); g.gain.linearRampToValueAtTime(0, t + n * 0.055); return n * 0.055 + 0.1; },
        (t, osc, g) => { osc.frequency.setValueAtTime(1900, t); osc.frequency.exponentialRampToValueAtTime(3100, t + 0.5); osc.frequency.exponentialRampToValueAtTime(2200, t + 0.75); // a long whistle
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.2, t + 0.1); g.gain.linearRampToValueAtTime(0, t + 0.8); return 0.9; },
      ];
      return { tick(now) {
        const f = tod();
        cic.gain.setTargetAtTime(0.35 + 0.65 * f.day + 0.6 * f.dusk, now, 1); cr.gain.setTargetAtTime(0.6 * (0.5 + 0.5 * f.night), now, 1);
        night(now);
        if (now < next) return;
        next = now + rnd(0.4, 3.2);
        if (Math.random() > f.day + 0.5 * f.dawn) return;   // birds sleep at night
        const t = now + 0.05, o1 = ctx.createOscillator(), g = gain(0), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
        if (pan.pan) pan.pan.value = rnd(-0.9, 0.9);
        chain(o1, g, pan, gain(rnd(0.25, 1)), out);
        const dur = SONGS[(Math.random() * SONGS.length) | 0](t, o1, g);
        o1.start(t); o1.stop(t + dur + 0.1); o1.onended = () => { o1.disconnect(); pan.disconnect(); };
      } };
    },
    forest(out, at) {                                    // temperate woodland: leaves and songbirds by day (a dawn chorus), crickets, frogs and owls at night
      const leaves = gain(0.05); chain(loop(noise.pink, 0.93), filt('highpass', 1500), filt('lowpass', 6000), leaves, out);
      chain(loop(noise.brown), filt('lowpass', 300), gain(0.06), out);
      const cr = insects(out, 4700, 14, 0.3, 0), cr2 = insects(out, 3900, 11, 0.21, 0);
      const calls = callBed('forest', [
        ['bird-robin', f => f.day * (1 + 1.5 * f.dawn), [12, 45], [3, 14], 1], ['bird-chickadee', f => f.day * (0.7 + f.dawn), [10, 40], [3, 12], 0.8],
        ['bird-cuckoo', f => f.day * 0.18, [40, 90], [5, 15], 1], ['bird-dove', f => f.day * 0.3, [15, 50], [5, 14], 0.8], ['woodpecker', f => f.day * 0.15, [25, 70], [3, 10], 0.8],
        ['owl', f => f.night * 0.3, [25, 70], [6, 16], 1], ['frog', f => f.night * 0.6 + f.dusk * 0.4, [12, 45], [0, 1], 0.8], ['cricket', f => f.night * 0.8, [3, 10], [0, 0.5], 0.5],
      ], 0.9, at);
      let gust = 0;
      return { tick(now) {
        const f = tod();
        cr.gain.setTargetAtTime(0.12 * f.night, now, 1.5); cr2.gain.setTargetAtTime(0.08 * f.night, now, 1.5);
        if (now > gust) { leaves.gain.setTargetAtTime(rnd(0.02, 0.09), now, 1); gust = now + rnd(1.5, 4); }
        calls(now);
      } };
    },
    coast(out, at) {                                     // seagulls wheeling overhead, a sea breeze (pair it with ocean)
      const br = gain(0.2); chain(loop(noise.pink, 0.8), filt('lowpass', 700), br, out);
      const calls = callBed('coast', [['gull', f => 0.1 + 0.9 * f.day, [15, 60], [8, 25], 2.2]], 0.8, at);
      return { tick(now) { calls(now); } };
    },
    animals(out, at) {                                   // far away: crows, cows, dogs by day; wolves, dogs, an owl at night
      chain(loop(noise.brown), filt('lowpass', 180), gain(0.08), out);
      const calls = callBed('animals', [['crow', f => f.day * 0.5, [60, 160], [5, 20], 3.5], ['cow', f => f.day * 0.35, [80, 220], [0, 2], 3.5], ['dog-distant', f => 0.15 + 0.2 * f.night, [100, 260], [0, 2], 3.5],
        ['wolf', f => f.night * 0.5 + f.dusk * 0.3, [150, 350], [5, 30], 3.5], ['owl', f => f.night * 0.2, [60, 140], [6, 15], 2.5]], 0.3, at);
      return { tick(now) { calls(now); } };
    },
    rain(out) {                                          // hiss and body, plus single drops close by
      chain(loop(noise.white), filt('highpass', 500), filt('lowpass', 8000), gain(0.5), out);
      chain(loop(noise.pink, 0.8), filt('lowpass', 1400), gain(0.4), out);
      const drops = gain(0.6); drops.connect(out);
      return { tick(now) {
        const n = Math.round(rnd(0.5, 4.5) * levels.rain);
        for (let i = 0; i < n; i++) {
          const t = now + Math.random() * 0.1, s = ctx.createBufferSource(); s.buffer = noise.white;
          const f = filt('bandpass', rnd(1800, 5000), 4), g = gain(0); chain(s, f, g, drops);
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(rnd(0.2, 0.7), t + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t + rnd(0.02, 0.06));
          s.start(t, Math.random() * 2); s.stop(t + 0.08); s.onended = () => s.disconnect();
        }
      } };
    },
  };
  const BED_GAIN = { ocean: 0.55, wind: 2.2, jungle: 1.6, rain: 0.8, forest: 2.4, coast: 1.6, animals: 2.5 };   // measured through mixer.js: equal settings give similar loudness
  function ensureBed(name) {
    if (!ctx || beds[name] || !BUILD[name]) return beds[name];
    const out = gain(0); out.connect(amb);
    beds[name] = { out, ...BUILD[name](out) };
    out.gain.setTargetAtTime(levels[name] * BED_GAIN[name], ctx.currentTime, 0.6);
    return beds[name];
  }

  const BUS_KEYS = { music: 1, sfx: 1, ambience: 1, ui: 1, voice: 1 };
  function set(name, v) {
    v = clamp01(v);
    if (mixer && (name === 'master' || BUS_KEYS[name])) { mixer.set(name, v); levels[name] = v; return api; }
    levels[name] = v;
    if (!ctx) return api;
    if (name === 'master') master.gain.setTargetAtTime(v, ctx.currentTime, 0.1);
    else if (name === 'thunder') nextThunder = Math.min(nextThunder, ctx.currentTime + rnd(2, 6));
    else if (BUILD[name]) { if (v > 0) ensureBed(name); if (beds[name]) beds[name].out.gain.setTargetAtTime(v * BED_GAIN[name], ctx.currentTime, 0.8); }
    return api;
  }
  function get(name) { return mixer && (name === 'master' || BUS_KEYS[name]) ? mixer.get(name) : levels[name]; }

  function tick(force) {
    if (!ctx || (ctx.state !== 'running' && force !== true)) return;
    const now = ctx.currentTime;
    for (const n in beds) if (levels[n] > 0.001) beds[n].tick(now);
    for (const s of sources) s.tick && s.tick(now);
    for (const v of voices) v.tick && v.tick(now);
    if (levels.thunder > 0 && now > nextThunder) { thunder(Math.random()); nextThunder = now + rnd(8, 40) / (0.3 + levels.thunder); }
  }

  // ---- thunder: a crack when it is close, then rumbles that roll and fade ----------------------------------------------------------------------------
  function thunder(distance = 0.5) {
    if (!ctx) return api;
    const t = ctx.currentTime + 0.05 + distance * 2.5, out = gain(0.9 * (1.1 - distance * 0.6)); out.connect(amb);
    if (distance < 0.45) {
      const s = ctx.createBufferSource(); s.buffer = noise.white; const g = gain(0); chain(s, filt('highpass', 900), g, out);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.2, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5); s.start(t, Math.random()); s.stop(t + 0.6);
    }
    const s = ctx.createBufferSource(); s.buffer = noise.brown; s.loop = true; const f = filt('lowpass', 900, 0.8), g = gain(0); chain(s, f, g, out);
    f.frequency.setValueAtTime(1100 - distance * 600, t); f.frequency.exponentialRampToValueAtTime(110, t + 5);
    g.gain.setValueAtTime(0, t); let at = t;
    for (let i = 0; i < 4; i++) { at += rnd(0.15, 1.1); g.gain.linearRampToValueAtTime(rnd(0.6, 1.4) * (1 - i * 0.18), at); at += rnd(0.3, 0.9); g.gain.linearRampToValueAtTime(rnd(0.2, 0.5), at); }
    g.gain.setTargetAtTime(0, at, 1.6);
    s.start(t, Math.random() * 2); s.stop(at + 8); s.onended = () => out.disconnect();
    return api;
  }

  // ---- 3D placement: through the mixer (doppler, occlusion, reverb zones) or a panner of its own ------------------------------------------------------
  function makePanner() {
    const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 4; p.maxDistance = 400; p.rolloffFactor = 1.1; return p;
  }
  function placePanner(p, pos) {
    if (p.positionX) { const t = ctx.currentTime; p.positionX.setTargetAtTime(pos.x, t, 0.03); p.positionY.setTargetAtTime(pos.y, t, 0.03); p.positionZ.setTargetAtTime(pos.z, t, 0.03); }
    else p.setPosition(pos.x, pos.y, pos.z);
  }
  function emitter(node, target, bus, refDistance, dest) {   // node -> 3D -> bus; target null = not spatial
    if (!target) { node.connect(mixer ? mixer.bus(bus) : dest); return { set() {}, dispose() { node.disconnect(); } }; }
    if (mixer) { const sp = mixer.spatial(target, { bus, refDistance }); node.connect(sp.input); return { set(p) { if (p && p !== sp.target) sp.setTarget(p); }, dispose() { node.disconnect(); sp.dispose(); } }; }
    const p = makePanner(); p.refDistance = refDistance; node.connect(p); p.connect(dest); placePanner(p, target.position && target.position.x !== undefined ? target.position : target);
    return { set(pos) { if (pos) placePanner(p, pos.position && pos.position.x !== undefined ? pos.position : pos); }, dispose() { node.disconnect(); p.disconnect(); } };
  }

  // ---- engines: one oscillator per firing cycle with a wave made from the engine's own firing pattern, through drive, filter and exhaust resonance -----
  function engineWave(kind, P) {
    let m = WAVES.get(ctx); if (!m) WAVES.set(ctx, m = {}); if (m[kind]) return m[kind];
    const N = 2048, cyc = new Float32Array(N), w = 0.55 / P.cyl; let seed = kind.length * 7919 + 13;
    const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let c = 0; c < P.cyl; c++) {
      const ph = P.fire ? P.fire[c] : c / P.cyl, amp = (1 + (r() - 0.5) * 0.16) * (P.cross && c % 2 ? 1 - P.cross : 1);
      for (let i = 0; i < N; i++) { let x = i / N - ph; x -= Math.floor(x); const u = x / w; if (u < 2.5) cyc[i] += amp * Math.exp(-2.2 * u) * Math.sin(TAU * 0.75 * u); }
    }
    let mean = 0; for (let i = 0; i < N; i++) mean += cyc[i] / N;
    const H = 100, re = new Float32Array(H + 1), im = new Float32Array(H + 1);
    for (let k = 1; k <= H; k++) { let a = 0, b = 0; for (let i = 0; i < N; i++) { const v = cyc[i] - mean, ang = TAU * k * i / N; a += v * Math.cos(ang); b += v * Math.sin(ang); } re[k] = a * 2 / N; im[k] = b * 2 / N; }
    return (m[kind] = ctx.createPeriodicWave(re, im));
  }
  function engineVoice(kind = o.engine, h = {}) {
    const silent = { kind, rpm: 0, set() { return silent; }, silence() {}, stop() {} };
    if (!ctx) return silent;
    if (!ENGINES[kind]) kind = 'jeep';
    const P = ENGINES[kind], out = gain(0), vol = h.volume ?? 1, srcs = [], em = emitter(out, h.position || h.object || null, 'sfx', 6, sfxOut);
    const S = (n) => { srcs.push(n); return n; };
    const v = { kind, rpm: 0.1, lastT: 0, popAt: 0, pops: 0 };
    let core, lp, ibp, ig, cg, cam, tosc, tg, bosc, bbp, bg, chopG, chopL, wg, slap, jw1, jw2, jwg, jlp, jg, hg, e1, e2, e3, eg, inv, ivg, road, rg;
    if (P.cyl) {
      core = S(ctx.createOscillator()); core.setPeriodicWave(engineWave(kind, P)); core.start();
      const wob = gain(7); chain(S(osc('sine', 0.8)), wob, core.detune); const wob2 = gain(4); chain(S(osc('triangle', 6.3)), wob2, core.detune);
      const shaper = ctx.createWaveShaper(), curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 511.5 - 1) * P.drive); shaper.curve = curve;
      lp = filt('lowpass', 600, 1.2); const res = filt('peaking', P.res, 1.4); res.gain.value = 6;
      chain(core, gain(0.8), shaper, lp, res, gain(0.55), out);
      ibp = filt('bandpass', 400, 1.2); ig = gain(0); chain(S(loop(noise.pink)), ibp, ig, out);
      if (P.clatter) { cg = gain(0); chain(S(loop(noise.white)), filt('highpass', 1800), cg, out); cam = S(osc('square', 30)); const d = gain(0); cam.connect(d); d.connect(cg.gain); v.camG = d; }
      if (P.turbo) { tg = gain(0); tosc = S(osc('sine', 2000)); chain(tosc, tg, out); }
      if (P.prop) { bg = gain(0); bosc = S(osc('sawtooth', 100)); bbp = filt('bandpass', 300, 2); chain(bosc, bbp, bg, out);
        chopG = gain(0); chain(S(loop(noise.pink, 1.1)), filt('lowpass', 1800), chopG, out); chopL = S(osc('sine', 100)); const d = gain(0); chopL.connect(d); d.connect(chopG.gain); v.chopD = d; }
      if (P.water) { wg = gain(0); chain(S(loop(noise.brown)), filt('lowpass', 500), wg, out); slap = gain(0); chain(S(loop(noise.pink, 0.9)), filt('bandpass', 900, 1), slap, out); }
    } else if (P.jet) {
      jlp = filt('lowpass', 400, 0.6); jg = gain(0); chain(S(loop(noise.brown)), jlp, jg, out); chain(S(loop(noise.pink, 0.95)), filt('lowpass', 900), gain(0.5), jg);
      hg = gain(0); chain(S(loop(noise.white, 1.03)), filt('highpass', 3000), hg, out);
      jwg = gain(0); jw1 = S(osc('sine', 2000)); jw2 = S(osc('triangle', 1240)); chain(jw1, jwg); chain(jw2, gain(0.6), jwg); jwg.connect(out);
    } else {
      eg = gain(0); e1 = S(osc('sine', 200)); e2 = S(osc('sine', 400)); e3 = S(osc('sine', 600)); chain(e1, eg); chain(e2, gain(0.35), eg); chain(e3, gain(0.12), eg); eg.connect(out);
      ivg = gain(0); inv = S(osc('sine', 600)); chain(inv, ivg, out);
      rg = gain(0); road = filt('lowpass', 300, 0.6); chain(S(loop(noise.pink, 0.9)), road, rg, out);
    }
    const pop = (t) => {   // an overrun pop in the exhaust when the throttle shuts at high rpm
      const s = ctx.createBufferSource(); s.buffer = noise.white; const g = gain(0), f = filt('bandpass', rnd(600, 1600), 1.5); chain(s, f, g, out);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(rnd(0.5, 1.2), t + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t + rnd(0.03, 0.08));
      s.start(t, Math.random() * 2); s.stop(t + 0.1); s.onended = () => s.disconnect();
    };
    const T = (param, val, tc = 0.06) => param.setTargetAtTime(val, ctx.currentTime, tc);
    v.set = (speed = 0, throttle = 0, rpm01, position) => {
      speed = Math.abs(+speed || 0); throttle = clamp01(throttle); const now = ctx.currentTime;
      if (P.jet) {
        const n = 0.25 + 0.75 * throttle, tc = throttle > v.lastT ? 1.2 : 2.2;   // the spool lags the throttle
        T(jw1.frequency, 1600 + n * 5600, tc); T(jw2.frequency, (1600 + n * 5600) * 0.62, tc); T(jwg.gain, 0.04 + 0.1 * n, tc);
        T(jlp.frequency, 300 + n * 2400 + speed * 4, tc); T(jg.gain, 0.25 + 0.75 * n, tc); T(hg.gain, n * n * 0.35, tc);
        T(out.gain, P.level * vol * 0.5, 0.3); v.rpm = n;
      } else if (P.electric) {
        const fm = 120 + speed * 55; T(e1.frequency, fm); T(e2.frequency, fm * 2); T(e3.frequency, fm * 3);
        T(eg.gain, 0.05 + throttle * 0.12 + Math.min(0.08, speed * 0.002)); T(inv.frequency, speed < 14 ? 450 + Math.floor(speed / 2.5) * 260 : 2300); T(ivg.gain, speed < 16 ? 0.035 * (0.3 + throttle) * (1 - speed / 16) : 0);
        T(road.frequency, 250 + speed * 40); T(rg.gain, Math.min(0.5, speed * 0.018));
        T(out.gain, P.level * vol * (0.35 + 0.4 * throttle), 0.1); v.rpm = Math.min(1, speed / 40);
      } else {
        let r = rpm01;
        if (r == null) {
          if (P.gears) { const g = P.gears; let lo = 0, gi = 0; while (gi < g.length - 1 && speed > g[gi]) lo = g[gi++]; r = Math.min(1, 0.12 + Math.max(0, speed - lo) / (g[gi] - lo) * 0.78 + (speed < 1 ? throttle * 0.35 : 0)); }
          else if (P.prop) r = 0.2 + 0.8 * throttle;
          else r = 0.12 + 0.85 * throttle * (0.75 + 0.25 * Math.min(1, speed / 12));
        }
        r = clamp01(r); v.rpm = r;
        const rpm = P.idle * 0.85 + r * (P.max - P.idle * 0.85), fc = rpm / 60 / (P.stroke === 4 ? 2 : 1), fire = fc * P.cyl;
        T(core.frequency, fc); T(lp.frequency, P.lp[0] + throttle * P.lp[1] + r * P.lp[2], 0.08);
        T(ibp.frequency, fire * 4, 0.08); T(ig.gain, P.intake * throttle * (0.4 + r), 0.1);
        if (cg) { T(cam.frequency, fire); const c = P.clatter * (0.3 + 0.7 * (1 - r)); T(cg.gain, c * 0.5); T(v.camG.gain, c * 0.5); }
        if (tg) { const boost = r * throttle; T(tosc.frequency, 2000 + boost * 6000, 0.4); T(tg.gain, P.turbo * boost, 0.3); }
        if (bg) { const bp = rpm / 60 * P.prop; T(bosc.frequency, bp); T(bbp.frequency, bp * 3); T(chopL.frequency, bp); T(bg.gain, 0.08 + 0.2 * throttle); T(chopG.gain, 0.15 + 0.5 * throttle); T(v.chopD.gain, 0.15 + 0.5 * throttle); }
        if (wg) { T(wg.gain, P.water * (0.15 + 0.85 * Math.min(1, speed / 15)), 0.2); if (Math.random() < 0.08 * Math.min(1, speed / 6)) { slap.gain.setTargetAtTime(rnd(0.1, 0.4) * P.water, now, 0.02); slap.gain.setTargetAtTime(0, now + 0.05, 0.12); } }
        if (P.pops && v.lastT > 0.6 && throttle < 0.1 && r > 0.45) { v.pops = 2 + (Math.random() * 4 | 0); v.popAt = now + 0.05; }
        if (v.pops > 0 && now >= v.popAt && throttle < 0.1) { pop(now + 0.01); v.pops--; v.popAt = now + rnd(0.05, 0.2); }
        T(out.gain, P.level * vol * (0.16 + throttle * 0.14 + r * 0.12), 0.1);
      }
      v.lastT = throttle;
      if (position) em.set(position);
      return v;
    };
    v.silence = () => { T(out.gain, 0, 0.25); return v; };
    v.stop = () => { v.silence(); voices.delete(v); const end = () => { for (const s of srcs) { try { s.stop(); } catch (e) { /* stopped */ } } em.dispose(); }; offline ? end() : setTimeout(end, 1500); };
    voices.add(v);
    return v;
  }
  function engine(speed, throttle = 0, position, rpm01, kind) {
    if (speed && typeof speed === 'object') ({ speed = 0, throttle = 0, position, rpm: rpm01, kind } = speed);
    if (!ctx) return api;
    if (speed == null || speed === false) { if (eng) eng.silence(); return api; }
    kind = kind || o.engine;
    if (!eng || eng.kind !== kind) { if (eng) eng.stop(); eng = engineVoice(kind, { position }); }
    eng.set(speed, throttle, rpm01, position);
    return api;
  }

  // ---- footsteps: lens sfx.js recipes per surface, a fresh variant every step ------------------------------------------------------------------------
  const surf = s => SURFACES.includes(s) ? s : ALIAS[s] || 'grass';
  function footstep(surface = 'grass', position, volume = 1) {
    if (!ctx || (ctx.state !== 'running' && !offline)) return api;
    sfx.play('step-' + surf(surface), { at: position || undefined, volume: volume * (mixer ? o.volume : 1), output: sfxOut, bus: 'sfx' });
    return api;
  }
  function step(surface = 'grass', speed = 1.5, position) {   // speed m/s: walking ~1.5, running ~5
    if (!ctx || (ctx.state !== 'running' && !offline)) return api;
    const run = clamp01((speed - 2) / 4);
    sfx.play('step-' + surf(surface), { at: position || undefined, volume: (0.4 + 0.6 * clamp01(speed / 6)) * (mixer ? o.volume : 1), pitch: 1 + 0.06 * run, output: sfxOut, bus: 'sfx' });
    return api;
  }

  // ---- a bed at a place: a beach, a pond of frogs, a rookery -------------------------------------------------------------------------------------------
  function source(kind, position = { x: 0, y: 0, z: 0 }, volume = 1) {
    const h = { position: { x: position.x, y: position.y, z: position.z }, setVolume() { return h; }, setPosition() { return h; }, stop() {} };
    if (!ctx || !BUILD[kind]) return h;
    const out = gain(0), em = emitter(out, h.position, o.bus, 8, amb), at = { position: h.position, volume };
    const bed = BUILD[kind](out, at); out.gain.setTargetAtTime(volume * (BED_GAIN[kind] || 0.6), ctx.currentTime, 0.5);
    const entry = { tick: bed.tick };
    sources.add(entry);
    h.setVolume = v => { at.volume = v; out.gain.setTargetAtTime(v * (BED_GAIN[kind] || 0.6), ctx.currentTime, 0.3); return h; };
    h.setPosition = (x, y, z) => { h.position.x = x; h.position.y = y; h.position.z = z; em.set(h.position); return h; };
    h.stop = () => { out.gain.setTargetAtTime(0, ctx.currentTime, 0.3); sources.delete(entry); setTimeout(() => em.dispose(), 1500); };
    return h;
  }

  const fwd = { x: 0, y: 0, z: -1 }, upv = { x: 0, y: 1, z: 0 };
  function update(dt, camera) {
    if (!ctx || !camera) return;
    const e = camera.matrixWorld.elements, t = ctx.currentTime;
    lis.x = e[12]; lis.y = e[13]; lis.z = e[14]; lis.seen = true;
    if (mixer) return;   // the mixer moves the listener (mixer.update)
    const L = ctx.listener;
    fwd.x = -e[8]; fwd.y = -e[9]; fwd.z = -e[10]; upv.x = e[4]; upv.y = e[5]; upv.z = e[6];
    if (L.positionX) {
      L.positionX.setTargetAtTime(lis.x, t, 0.02); L.positionY.setTargetAtTime(lis.y, t, 0.02); L.positionZ.setTargetAtTime(lis.z, t, 0.02);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.02); L.forwardY.setTargetAtTime(fwd.y, t, 0.02); L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      L.upX.setTargetAtTime(upv.x, t, 0.02); L.upY.setTargetAtTime(upv.y, t, 0.02); L.upZ.setTargetAtTime(upv.z, t, 0.02);
    } else { L.setPosition(lis.x, lis.y, lis.z); L.setOrientation(fwd.x, fwd.y, fwd.z, upv.x, upv.y, upv.z); }
  }

  // ---- offline: an OfflineAudioContext has no wall clock, so the beds' clock is driven from suspend points ------------------------------------------
  function render(seconds, onTick) {
    if (!ctx || !offline) return Promise.resolve(null);
    const dur = Math.min(seconds ?? Infinity, ctx.length / ctx.sampleRate);
    for (let t = 0.1; t < dur - 0.01; t += 0.1) { const tt = t; ctx.suspend(tt).then(() => { try { if (onTick) onTick(tt, api); tick(true); } catch (e) { console.error(e); } ctx.resume(); }); }
    return ctx.startRendering();
  }

  function dispose() {
    if (timer) clearInterval(timer);
    if (o.dom) for (const e of ['pointerdown', 'keydown', 'touchstart']) o.dom.removeEventListener(e, gesture);
    for (const v of [...voices]) v.stop();
    if (sfx) sfx.dispose();
    if (mixer) { amb && amb.disconnect(); sfxOut && sfxOut.disconnect(); }
    else if (ctx && !o.context && ctx.close) ctx.close();
    ctx = null;
  }
  if (mixer || o.context) start();   // a given context (or a mixer's) is used at once
  return api;
}
