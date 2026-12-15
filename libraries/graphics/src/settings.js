/**
 * lens-graphics/settings.js: a ready settings screen, an automatic quality manager (FPS governor) and a performance overlay. Plain DOM, no three.js import.
 *
 * createSettings gives a full options screen (tabs Controls / Video / Audio / Accessibility: mouse sensitivity, invert Y, rumble, key remapping, quality tier,
 * resolution scale, field of view, shadows, post effects, stats overlay, master / music / sfx volume, reduced motion, colour-blind palette, subtitles), saved
 * through game.js createSave, emitting change events, and wiring itself to what you pass (camera FOV, a createQuality, lens audio, game.js input bindings).
 * createQuality is the quality manager: it measures frame time and, when the game runs slow, steps the parts' knobs down (cheapest loss first; one at a time just under the target, two or three at once and sooner far below it), then
 * steps them back when there is room, with hysteresis so it never flickers. Only when every knob is spent does it drop the whole tier.
 *
 *   import { createSettings, createQuality, createStats } from 'lens-graphics/settings.js';
 *   const quality = createQuality({ renderer, target: 60 });              // THE TWO LINES: make it (before or after the parts, any order) ...
 *   renderer.setAnimationLoop(() => { quality.update(); ... });           // ... and tick it once a frame. sky, weather, post (and any part that registers) follow.
 *   const stats = createStats({ renderer, quality });                     // F3 (or `) shows fps, frame ms p50/p95, draw calls, triangles, memory
 *   const settings = createSettings({ input, quality, camera, audio, stats });  // Esc-free: open it from your pause menu
 *   settings.on('change', (key, value, all) => { if (key === 'music') music.volume = value; });
 *   pauseMenuItem === 'Settings' && settings.open();
 *   // every frame: quality.update(); ...render...; stats.update();     (both measure real time themselves)
 *
 * KNOBS (how a part says what it can give up): registerKnob({ name, order, levels, start: 0, apply(value, index) }) -> knob { name, order, level, value,
 *   set(index), off() }. `levels` run from best to cheapest (any values: counts, scales, objects); apply() is called with the new value when the governor moves it.
 *   `order` is when it is shed: lower goes first. The governor picks the knob with the smallest order + spread x (steps it already gave), so it takes one step
 *   from each cheap knob before a second, and coming back up it undoes its last step first. Register in the part's factory, call knob.off() in dispose().
 *   Orders used by lens-graphics: rain / particle count 10, foliage density and distance 20, shadow map size and distance 30, ambient occlusion 40,
 *   other post passes 45, ocean / reflection quality 50, resolution scale 60. Registered today: weather.js 'rain' (10), foliage.js 'foliage' (20), terrain.js
 *   'terrain' (25: LOD distance, shadow-casting chunks), sky.js 'shadows' (30), post.js 'ao' (40),
 *   'post' (45), 'resolution' (60); createQuality adds a fallback 'resolution' (renderer pixel ratio) when no part owns one. qualityKnobs() lists them all.
 *
 * THE TIER CONVENTION (older, still supported): accept an optional `quality` option (a createQuality object, or use
 * currentQuality() when none is passed), read `quality.tier` ('low' | 'medium' | 'high' | 'ultra') and `quality.params` (TIER_PARAMS row: pixelRatio, shadows,
 * shadowMapSize, post, postTier (for post.js setQuality), particles (count scale), drawDistance (scale), msaa, anisotropy) when it builds, and call
 * `const off = quality.on((tier, params) => ...)` to rebuild cheaply on a change; call off() in dispose(). Pages without modules can listen to the window event
 * 'lens-quality' (detail { tier, params }). Example: quality.on((t, p) => post.setQuality(p.postTier)); quality.on((t, p) => (sky.sunLight.castShadow = p.shadows)).
 *
 * createQuality({ renderer, target: 60 (fps), tier: 'high' (start), auto: true, min: 'low', max: 'ultra', resolutionScale: 1 (x the tier's pixel ratio),
 *   setPixelRatio: true (false when post.js owns the pixel ratio), scene (optional: materials refresh when shadows switch), slack: 0.9 (below target x slack is slow),
 *   downAfter: 1.5 (s slow before a step down), upAfter: 6 (s at target before a step up), warmup: 2 (s ignored after start and after a tier change),
 *   settle: 1 (s ignored after a knob step), spread: 20 (order points one step costs), tiers: TIER_PARAMS })
 *   -> { tier, level (0..3), params, knobs [{ name, order, level, levels, value }], fps, p50, p95 (frame ms over the last ~240 frames), auto, history [{ t, from,
 *        to, fps, why }] (knob steps read 'rain:0' -> 'rain:1'), update(dt?), set(tier) (fixes it, auto off, knobs go where the tier means), setAuto(on),
 *        setResolutionScale(s), on(fn(tier, params)) -> off, dispose() }.
 *   Hysteresis: stepping back up into a step it had to leave needs upAfter x 2^(times it failed there) seconds at target (capped at 120 s), so a game on an
 *   edge settles instead of flickering.
 * currentQuality() -> the last createQuality made (or null). QUALITY_TIERS = ['low', 'medium', 'high', 'ultra']. registerKnob(spec), qualityKnobs() (above).
 * createSettings({ key: 'lens-settings', defaults: {} (override SETTINGS_DEFAULTS), extra: [{ section, key, label, type: 'range' | 'bool' | 'choice', min, max, step,
 *   options, default, format }] (your own rows), hide: [] (keys left off the screen), input (game.js: lists and rebinds actions), actions: ['up', 'down', 'left', 'right',
 *   'jump', 'action', 'alt', 'pause'], quality, camera (fov), audio (lens audio.js: master volume), stats, juice (reduced motion), parent: document.body, title: 'Settings',
 *   theme: 'auto' (the panel takes the look of a lens ui.js game UI on the page: its --u-* tokens (accent, onAccent, fg, muted, panel, line, font, display, title,
 *     radius, trough, scrim, blur, shadow) are read each time it opens; or a tokens object like ui.js UI_THEMES.fantasy; null: the default dark violet panel;
 *     the panel's look is the CSS variables --lgs-a (accent), --lgs-on, --lgs-fg, --lgs-mu, --lgs-panel, --lgs-line, --lgs-font, --lgs-radius, --lgs-trough... on .lgs),
 *   accent: '#ffd23f' when no theme gives one (passed explicitly, it wins over the theme's), onClose })
 *   -> { values, get(k), set(k, v), reset(), on('change', fn(key, value, values)) -> off, palette (PALETTES[colorblind]: ally enemy good bad warn accent neutral),
 *        open(section?) ('Controls' | 'Video' | 'Audio' | 'Accessibility'), close(), toggle(), isOpen, element, setTheme(tokens) (ui.js token names, as above;
 *        stops the 'auto' reading), setAccent(color), menuItems() -> ['Music: 70%', ...] and cycle(item, dir = 1) (drive it from game.js hud.menu instead of DOM), dispose() }.
 *   Remapping: click a key chip, press the new key (Esc cancels); pad and mouse bindings are kept. Bindings save with the rest.
 * createStats({ renderer, quality, key: 'F3' (also Backquote), visible: false, parent, corner: 'top-right', resetInfo: true (counts every render call of a frame:
 *   renderer.info.autoReset off, reset in update) }) -> { update(dt?) (call after rendering), show(), hide(), toggle(), visible, values { fps, p50, p95, calls,
 *   triangles, geometries, textures, memory (MB, Chrome only), tier }, element, dispose() }
 */
import { createSave } from './game.js';
import { rumble } from './juice.js';

const hasDom = typeof document !== 'undefined';
const nowS = () => performance.now() / 1000;
const hidden = () => hasDom && document.hidden;

// ---------------------------------------------------------------- quality
export const QUALITY_TIERS = ['low', 'medium', 'high', 'ultra'];
export const TIER_PARAMS = {
  low: { pixelRatio: 0.75, shadows: false, shadowMapSize: 512, post: false, postTier: 'low', particles: 0.35, drawDistance: 0.6, msaa: 0, anisotropy: 1 },
  medium: { pixelRatio: 1, shadows: true, shadowMapSize: 1024, post: true, postTier: 'medium', particles: 0.6, drawDistance: 0.8, msaa: 0, anisotropy: 4 },
  high: { pixelRatio: 1.5, shadows: true, shadowMapSize: 2048, post: true, postTier: 'high', particles: 1, drawDistance: 1, msaa: 4, anisotropy: 8 },
  ultra: { pixelRatio: 2, shadows: true, shadowMapSize: 4096, post: true, postTier: 'high', particles: 1.5, drawDistance: 1.4, msaa: 8, anisotropy: 16 },
};
let lastQuality = null;
export const currentQuality = () => lastQuality;

function frameRing(n = 240) {
  const buf = new Float32Array(n); let i = 0, len = 0;
  return {
    push(ms) { buf[i] = ms; i = (i + 1) % n; len = Math.min(n, len + 1); },
    pct(p) { if (!len) return 0; const a = Array.from(buf.subarray(0, len)).sort((x, y) => x - y); return a[Math.min(len - 1, Math.floor(p * len))]; },
    get len() { return len; },
  };
}

// knobs: what each part can give up for speed. Parts register here at creation (with or without a governor alive); every createQuality steers them all.
const KNOBS = new Set(); const knobSubs = new Set();
export function registerKnob(spec) {
  const levels = spec.levels && spec.levels.length ? spec.levels : [1];
  const start = Math.max(0, Math.min(levels.length - 1, spec.start | 0));
  const k = { name: spec.name || 'knob', order: spec.order ?? 50, levels, start, level: start, fallback: !!spec.fallback, apply: spec.apply || (() => {}) };
  Object.defineProperty(k, 'value', { get: () => k.levels[k.level], enumerable: true });
  k.set = (i) => { i = Math.max(0, Math.min(k.levels.length - 1, i | 0)); if (i === k.level) return k; k.level = i; k.apply(k.value, i); for (const f of knobSubs) f('set', k); return k; };
  k.off = () => { if (KNOBS.delete(k)) for (const f of knobSubs) f('off', k); };
  KNOBS.add(k); for (const f of knobSubs) f('add', k);
  return k;
}
export const qualityKnobs = () => [...KNOBS];

export function createQuality(opts = {}) {
  const o = { renderer: null, target: 60, tier: 'high', auto: true, min: 'low', max: 'ultra', resolutionScale: 1, setPixelRatio: true, scene: null, slack: 0.9,
    downAfter: 1.5, upAfter: 6, warmup: 2, settle: 1, spread: 20, tiers: TIER_PARAMS, ...opts };
  const subs = new Set(), ring = frameRing(), fails = {}, stack = [];
  const lo = QUALITY_TIERS.indexOf(o.min), hi = QUALITY_TIERS.indexOf(o.max);
  let level = Math.max(lo, Math.min(hi, QUALITY_TIERS.indexOf(o.tier))), clock = 0, quiet = o.warmup, slow = 0, fast = 0, ema = 0, last = 0;
  const q = { auto: o.auto, history: [], fps: 0, p50: 0, p95: 0, resolutionScale: o.resolutionScale, target: o.target };
  Object.defineProperties(q, { tier: { get: () => QUALITY_TIERS[level] }, level: { get: () => level }, params: { get: () => o.tiers[QUALITY_TIERS[level]] },
    knobs: { get: () => live().map((k) => ({ name: k.name, order: k.order, level: k.level, levels: k.levels.length, value: k.value })) } });
  // the knobs in charge: a part's knob wins over a fallback of the same name (post.js owns 'resolution' when it is there)
  const live = () => { const all = [...KNOBS]; return all.filter((k) => !k.fallback || !all.some((x) => x !== k && !x.fallback && x.name === k.name)); };
  const res = o.renderer && o.setPixelRatio ? registerKnob({ name: 'resolution', order: 60, fallback: true, levels: [1, 0.85, 0.72, 0.6, 0.5], apply: () => applyPR() }) : null;
  const applyPR = () => { const r = o.renderer; if (r && o.setPixelRatio && r.setPixelRatio) r.setPixelRatio(Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, q.params.pixelRatio) * q.resolutionScale * (res ? res.value : 1)); };

  let shadowsWere = null;
  const apply = () => {
    const r = o.renderer, p = q.params;
    applyPR();
    if (r && r.shadowMap && shadowsWere !== p.shadows) {
      r.shadowMap.enabled = p.shadows;
      if (shadowsWere !== null && o.scene) o.scene.traverse((m) => { if (m.material) for (const x of [].concat(m.material)) x.needsUpdate = true; });
      shadowsWere = p.shadows;
    }
    for (const f of subs) f(q.tier, p);
    if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent !== 'undefined') window.dispatchEvent(new CustomEvent('lens-quality', { detail: { tier: q.tier, params: p } }));
  };
  const log = (from, to, why) => { q.history.push({ t: +clock.toFixed(2), from, to, fps: Math.round(ema), why }); if (q.history.length > 20) q.history.shift(); };
  const go = (to, why) => {
    to = Math.max(lo, Math.min(hi, to)); if (to === level) return;
    log(q.tier, QUALITY_TIERS[to], why);
    level = to; quiet = o.warmup; slow = fast = 0; apply();
  };
  // a tier picked by hand puts every knob where that tier means: ultra and high at the knob's start, low at its cheapest, medium half way
  const knobsForTier = () => { const f = { ultra: 0, high: 0, medium: 0.5, low: 1 }[q.tier] ?? 0; stack.length = 0; for (const k of live()) k.set(Math.round(k.start + (k.levels.length - 1 - k.start) * f)); };
  // one step down: the knob whose next loss costs least (its order, plus `spread` for each step it has already given), so the cheap things go first and no knob is drained alone
  const stepDown = () => {
    let best = null, bs = Infinity;
    for (const k of live()) { if (k.level >= k.levels.length - 1) continue; const sc = k.order + (k.level - k.start) * o.spread; if (sc < bs) { bs = sc; best = k; } }
    if (!best) return false;
    const from = best.level; best.set(from + 1); stack.push({ k: best, from });
    log(`${best.name}:${from}`, `${best.name}:${best.level}`, 'slow'); return true;
  };
  const stepUp = () => {
    while (stack.length && !KNOBS.has(stack[stack.length - 1].k)) stack.pop();
    const s = stack.pop(); if (!s) return false;
    const now = s.k.level; s.k.set(s.from); log(`${s.k.name}:${now}`, `${s.k.name}:${s.from}`, 'room'); return true;
  };
  q.on = (fn) => { subs.add(fn); return () => subs.delete(fn); };
  q.set = (tier) => { q.auto = false; go(QUALITY_TIERS.indexOf(tier), 'set'); knobsForTier(); };
  q.setAuto = (on) => { q.auto = !!on; quiet = o.warmup; slow = fast = 0; };
  q.setResolutionScale = (s) => { q.resolutionScale = s; apply(); };
  q.update = (dt) => {
    const t = nowS(); if (dt == null) dt = last ? t - last : 0; last = t;
    if (!(dt > 0) || dt > 1 || hidden()) return; // first frame, or the tab was hidden: not a measurement (a 2 fps machine still counts)
    clock += dt; ring.push(dt * 1000);
    ema = ema ? ema + (1 / dt - ema) * Math.min(1, dt * 2) : 1 / dt; // ~0.5 s average
    q.fps = ema; q.p50 = ring.pct(0.5); q.p95 = ring.pct(0.95);
    if (!q.auto) return;
    if (quiet > 0) { quiet -= dt; return; }
    const target = o.target;
    // the pace follows the shortfall: `far` is how many times too slow the frames are (1 just under the target). Slowness builds that much faster, and a page far
    // below its target sheds 2 or 3 knobs a step (alpine leg 15: at 20 of 60 fps, one knob every 2.5 s left the first 15 s of the run at 20 fps)
    const far = Math.min(3, (target * o.slack) / Math.max(ema, 1));
    if (ema < target * o.slack) { slow += dt * far; fast = 0; } else if (ema >= target * 0.97) { fast += dt; slow = 0; } else { slow = Math.max(0, slow - dt); fast = 0; }
    const depth = stack.length;
    if (slow > o.downAfter) {
      // knobs first (one small step, a short settle), the whole tier only when every knob is spent
      let took = 0; while (took < (far >= 2 ? 3 : far >= 1.4 ? 2 : 1) && stepDown()) took++;
      if (took) { fails[depth] = (fails[depth] || 0) + 1; quiet = o.settle; slow = fast = 0; }
      else if (level > lo) { fails['t' + level] = (fails['t' + level] || 0) + 1; go(level - 1, 'slow'); }
    } else if (fast > Math.min(120, o.upAfter * 2 ** (fails[depth - 1] || 0)) && depth) { stepUp(); quiet = o.settle; slow = fast = 0; }
    else if (!depth && level < hi && fast > Math.min(120, o.upAfter * 2 ** (fails['t' + (level + 1)] || 0))) go(level + 1, 'room');
  };
  q.dispose = () => { subs.clear(); if (res) res.off(); if (lastQuality === q) lastQuality = null; };
  lastQuality = q;
  apply();
  return q;
}

// ---------------------------------------------------------------- stats overlay
export function createStats(opts = {}) {
  const o = { renderer: null, quality: null, key: 'F3', visible: false, parent: hasDom ? document.body : null, corner: 'top-right', resetInfo: true, ...opts };
  const ring = frameRing(120), hist = new Float32Array(90);
  let hi = 0, last = 0, acc = 0, frames = 0;
  const s = { visible: false, values: { fps: 0, p50: 0, p95: 0, calls: 0, triangles: 0, geometries: 0, textures: 0, memory: 0, tier: '' } };
  if (o.renderer && o.resetInfo && o.renderer.info) o.renderer.info.autoReset = false;
  let el = null, txt = null, cv = null;
  if (o.parent) {
    const [v, h] = o.corner.split('-');
    el = document.createElement('div');
    el.style.cssText = `position:fixed;${v}:10px;${h}:10px;z-index:60;pointer-events:none;background:rgba(10,12,18,.82);color:#e8ecf2;font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.12);width:158px;display:none;backdrop-filter:blur(6px)`;
    txt = document.createElement('div'); cv = document.createElement('canvas'); cv.width = 180; cv.height = 34; cv.style.cssText = 'display:block;width:158px;height:30px;margin-top:5px';
    el.append(txt, cv); o.parent.appendChild(el);
  }
  const onKey = (e) => { if (e.code === o.key || e.code === 'Backquote') { s.toggle(); e.preventDefault(); } };
  if (hasDom) window.addEventListener('keydown', onKey);
  s.show = () => { s.visible = true; if (el) el.style.display = 'block'; };
  s.hide = () => { s.visible = false; if (el) el.style.display = 'none'; };
  s.toggle = () => (s.visible ? s.hide() : s.show());
  const draw = () => {
    const ms = (v) => (v < 100 ? v.toFixed(1) : v.toFixed(0));
    const V = s.values, row = (k, v, c = '') => `<div style="display:flex;justify-content:space-between;gap:12px"><span style="opacity:.6">${k}</span><b style="${c}">${v}</b></div>`;
    const fc = V.fps >= 55 ? 'color:#5be38a' : V.fps >= 30 ? 'color:#f5c451' : 'color:#ff6b6b';
    txt.innerHTML = row('FPS', V.fps.toFixed(0), fc) + row('ms p50/p95', `${ms(V.p50)} / ${ms(V.p95)}`) + row('draw calls', V.calls) +
      row('triangles', V.triangles >= 1e6 ? (V.triangles / 1e6).toFixed(2) + 'M' : V.triangles >= 1e3 ? (V.triangles / 1e3).toFixed(1) + 'k' : V.triangles) +
      row('geo / tex', `${V.geometries} / ${V.textures}`) + (V.memory ? row('JS heap', V.memory.toFixed(0) + ' MB') : '') + (V.tier ? row('quality', V.tier + (o.quality && o.quality.auto ? ' (auto)' : '')) : '');
    const c = cv.getContext('2d'); c.clearRect(0, 0, 180, 34);
    const top = Math.max(34, ...hist); c.strokeStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.moveTo(0, 34 - 16.7 / top * 32); c.lineTo(180, 34 - 16.7 / top * 32); c.stroke();
    for (let i = 0; i < 90; i++) { const v = hist[(hi + i) % 90]; c.fillStyle = v > 33 ? '#ff6b6b' : v > 17.5 ? '#f5c451' : '#5be38a'; const h = v / top * 32; c.fillRect(i * 2, 34 - h, 1.5, h); }
  };
  s.update = (dt) => {
    const t = nowS(); if (dt == null) dt = last ? t - last : 0; last = t;
    const r = o.renderer, V = s.values;
    if (r && r.info) { V.calls = r.info.render.calls; V.triangles = r.info.render.triangles; V.geometries = r.info.memory.geometries; V.textures = r.info.memory.textures; if (o.resetInfo) r.info.reset(); }
    if (!(dt > 0) || dt > 1 || hidden()) return;
    ring.push(dt * 1000); hist[hi] = dt * 1000; hi = (hi + 1) % 90; acc += dt; frames++;
    if (acc >= 0.25) {
      V.fps = frames / acc; acc = 0; frames = 0; V.p50 = ring.pct(0.5); V.p95 = ring.pct(0.95);
      V.memory = typeof performance !== 'undefined' && performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0;
      V.tier = o.quality ? o.quality.tier : '';
      if (el && s.visible) draw();
    }
  };
  s.element = el;
  s.dispose = () => { if (hasDom) window.removeEventListener('keydown', onKey); if (el) el.remove(); if (r0()) o.renderer.info.autoReset = true; };
  const r0 = () => o.renderer && o.resetInfo && o.renderer.info;
  if (o.visible) s.show();
  return s;
}

// ---------------------------------------------------------------- settings
export const PALETTES = {
  none: { ally: '#3fa7ff', enemy: '#ff4d4d', good: '#46d16a', bad: '#ff4d4d', warn: '#ffb020', accent: '#ffd23f', neutral: '#c8ccd4' },
  deuteranopia: { ally: '#3f8cff', enemy: '#ff9a1f', good: '#2fb6ff', bad: '#ff8a00', warn: '#ffe14d', accent: '#ffd23f', neutral: '#c8ccd4' },
  protanopia: { ally: '#3f8cff', enemy: '#ffc21f', good: '#29c3ff', bad: '#e8b400', warn: '#fff27a', accent: '#ffe066', neutral: '#c8ccd4' },
  tritanopia: { ally: '#00b3a4', enemy: '#ff3d7f', good: '#2ec4b6', bad: '#ff3d7f', warn: '#ff8fa3', accent: '#ff6f91', neutral: '#c8ccd4' },
};
const prefersReduced = () => hasDom && typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const SETTINGS_DEFAULTS = { sensitivity: 1, invertY: false, rumble: true, quality: 'auto', resolutionScale: 1, fov: 70, shadows: true, post: true, showStats: false,
  master: 0.8, music: 0.6, sfx: 0.9, reducedMotion: false, colorblind: 'none', subtitles: true, bindings: {} };

const pct = (v) => Math.round(v * 100) + '%';
const SPEC = [
  { section: 'Controls', key: 'sensitivity', label: 'Mouse sensitivity', type: 'range', min: 0.1, max: 3, step: 0.05, format: (v) => v.toFixed(2) + 'x' },
  { section: 'Controls', key: 'invertY', label: 'Invert Y axis', type: 'bool' },
  { section: 'Controls', key: 'rumble', label: 'Controller rumble', type: 'bool' },
  { section: 'Video', key: 'quality', label: 'Quality', type: 'choice', options: ['auto', 'low', 'medium', 'high', 'ultra'] },
  { section: 'Video', key: 'resolutionScale', label: 'Resolution scale', type: 'range', min: 0.5, max: 1, step: 0.05, format: pct },
  { section: 'Video', key: 'fov', label: 'Field of view', type: 'range', min: 50, max: 110, step: 1, format: (v) => v + '°' },
  { section: 'Video', key: 'shadows', label: 'Shadows', type: 'bool' },
  { section: 'Video', key: 'post', label: 'Post effects', type: 'bool' },
  { section: 'Video', key: 'showStats', label: 'Performance stats', type: 'bool' },
  { section: 'Audio', key: 'master', label: 'Master volume', type: 'range', min: 0, max: 1, step: 0.01, format: pct },
  { section: 'Audio', key: 'music', label: 'Music', type: 'range', min: 0, max: 1, step: 0.01, format: pct },
  { section: 'Audio', key: 'sfx', label: 'Sound effects', type: 'range', min: 0, max: 1, step: 0.01, format: pct },
  { section: 'Accessibility', key: 'reducedMotion', label: 'Reduced motion', type: 'bool' },
  { section: 'Accessibility', key: 'colorblind', label: 'Colour-blind palette', type: 'choice', options: ['none', 'deuteranopia', 'protanopia', 'tritanopia'] },
  { section: 'Accessibility', key: 'subtitles', label: 'Subtitles', type: 'bool' },
];
const KEYS = { ArrowLeft: '\u2190', ArrowRight: '\u2192', ArrowUp: '\u2191', ArrowDown: '\u2193', Backquote: '`', Escape: 'Esc', Backspace: 'Bksp', Space: 'Space' };
const keyName = (c) => KEYS[c] || c.replace(/^Key|^Digit/, '').replace(/(Left|Right)$/, (m) => ' ' + m[0]);

const THEME_VARS = { accent: 'a', onAccent: 'on', fg: 'fg', muted: 'mu', panel: 'panel', line: 'line', font: 'font', display: 'display', title: 'title', radius: 'radius',
  trough: 'trough', scrim: 'scrim', blur: 'blur', shadow: 'shadow', case: 'case', tracking: 'tracking' };
let cssDone = false;
function css() {
  if (cssDone || !hasDom) return; cssDone = true;
  const s = document.createElement('style');
  // every colour, font and radius is a --lgs-* variable (setTheme / setAccent / the ui.js --u-* tokens set them); the defaults are the dark violet panel
  s.textContent = `.lgs{--lgs-a:#ffd23f;position:fixed;inset:0;z-index:50;display:none;align-items:center;justify-content:center;background:var(--lgs-scrim,rgba(6,6,14,.55));backdrop-filter:blur(3px);font:14px/1.3 var(--lgs-font,"Avenir Next","Segoe UI",system-ui,sans-serif);color:var(--lgs-fg,#eef0f6)}
.lgs.open{display:flex}.lgs *{box-sizing:border-box}
.lgs-p{width:min(560px,calc(100vw - 32px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:var(--lgs-panel,linear-gradient(180deg,rgba(28,26,46,.96),rgba(16,15,28,.97)));-webkit-backdrop-filter:blur(var(--lgs-blur,0px));backdrop-filter:blur(var(--lgs-blur,0px));border:1px solid var(--lgs-line,rgba(255,255,255,.12));border-radius:var(--lgs-radius,16px);box-shadow:var(--lgs-shadow,0 24px 60px rgba(0,0,0,.5))}
.lgs-h{display:flex;align-items:center;justify-content:space-between;padding:16px 20px 10px}.lgs-h h2{margin:0;font:800 22px/1.2 var(--lgs-display,inherit);text-transform:var(--lgs-case,none);letter-spacing:var(--lgs-tracking,normal);color:var(--lgs-title,var(--lgs-a))}
.lgs-t{display:flex;gap:4px;padding:0 16px;border-bottom:1px solid var(--lgs-line,rgba(255,255,255,.08));overflow-x:auto}
.lgs-t button{all:unset;cursor:pointer;padding:9px 12px;font-weight:700;font-size:13px;opacity:.6;border-bottom:2px solid transparent;white-space:nowrap}.lgs-t button.on{opacity:1;border-color:var(--lgs-a)}
.lgs-b{padding:8px 20px 14px;overflow-y:auto}.lgs-r{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px solid var(--lgs-line,rgba(255,255,255,.05))}
.lgs-r label{font-weight:600}.lgs-c{display:flex;align-items:center;gap:10px}.lgs-v{min-width:48px;text-align:right;font-variant-numeric:tabular-nums;color:var(--lgs-mu,inherit);opacity:.85;font-size:13px}
.lgs input[type=range]{width:170px;accent-color:var(--lgs-a)}
.lgs-sw{all:unset;cursor:pointer;width:40px;height:22px;border-radius:11px;background:var(--lgs-trough,rgba(255,255,255,.18));position:relative;transition:background .15s}.lgs-sw::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:var(--lgs-fg,#fff);transition:left .15s}
.lgs-sw.on{background:var(--lgs-a)}.lgs-sw.on::after{left:21px;background:var(--lgs-on,#fff)}
.lgs-seg{display:flex;background:var(--lgs-trough,rgba(255,255,255,.08));border-radius:8px;padding:2px;flex-wrap:wrap}.lgs-seg button{all:unset;cursor:pointer;padding:5px 9px;border-radius:6px;font-size:12px;font-weight:700;opacity:.7;text-transform:capitalize}
.lgs-seg button.on{background:var(--lgs-a);color:var(--lgs-on,#1a1424);opacity:1}
.lgs-k{all:unset;cursor:pointer;min-width:34px;text-align:center;padding:4px 8px;border-radius:6px;background:var(--lgs-trough,rgba(255,255,255,.1));border:1px solid var(--lgs-line,rgba(255,255,255,.16));font:700 12px ui-monospace,Menlo,monospace}.lgs-k.wait{background:var(--lgs-a);color:var(--lgs-on,#1a1424)}
.lgs-f{display:flex;justify-content:space-between;padding:12px 20px;border-top:1px solid var(--lgs-line,rgba(255,255,255,.08))}
.lgs-btn{all:unset;cursor:pointer;padding:8px 16px;border-radius:calc(var(--lgs-radius,16px) * .6);font-weight:800;background:var(--lgs-trough,rgba(255,255,255,.1))}.lgs-btn.pri{background:var(--lgs-a);color:var(--lgs-on,#1a1424)}
.lgs button:focus-visible{outline:2px solid var(--lgs-a);outline-offset:2px}
@media (max-width:480px){.lgs input[type=range]{width:110px}.lgs-r{flex-wrap:wrap}}`;
  document.head.appendChild(s);
}

export function createSettings(opts = {}) {
  const o = { key: 'lens-settings', defaults: {}, extra: [], hide: [], input: null, actions: ['up', 'down', 'left', 'right', 'jump', 'action', 'alt', 'pause'], quality: null,
    camera: null, audio: null, stats: null, juice: null, parent: hasDom ? document.body : null, title: 'Settings', theme: 'auto', accent: null, onClose: null, ...opts };
  const spec = [...SPEC, ...o.extra].filter((r) => !o.hide.includes(r.key));
  const defaults = { ...SETTINGS_DEFAULTS, reducedMotion: prefersReduced(), ...Object.fromEntries(o.extra.map((r) => [r.key, r.default])), ...o.defaults };
  const save = createSave(o.key, { version: 1, defaults });
  const subs = new Set();
  const st = { isOpen: false, values: save.data, element: null };
  Object.defineProperty(st, 'palette', { get: () => PALETTES[st.values.colorblind] || PALETTES.none });
  const baseBind = o.input ? Object.fromEntries(o.actions.map((a) => [a, [...(o.input.bindings[a] || [])]])) : {};

  // wire the value to the things we were given
  const wire = (k, v) => {
    const V = st.values;
    if (k === 'fov' && o.camera) { o.camera.fov = v; o.camera.updateProjectionMatrix && o.camera.updateProjectionMatrix(); }
    if (k === 'quality' && o.quality) v === 'auto' ? o.quality.setAuto(true) : o.quality.set(v);
    if (k === 'resolutionScale' && o.quality) o.quality.setResolutionScale(v);
    if (k === 'master' && o.audio && o.audio.set) o.audio.set('master', v);
    if (k === 'rumble') rumble.enabled = !!v;
    if (k === 'showStats' && o.stats) v ? o.stats.show() : o.stats.hide();
    if (k === 'reducedMotion' && o.juice) o.juice.setReduced(v);
    if (k === 'bindings' && o.input) for (const a of o.actions) o.input.bind(a, (V.bindings && V.bindings[a]) || baseBind[a] || []);
  };
  const emit = (k, v) => { for (const f of subs) f(k, v, st.values); };
  st.get = (k) => st.values[k];
  st.set = (k, v) => { if (st.values[k] === v && k !== 'bindings') return; save.set(k, v); st.values = save.data; wire(k, v); emit(k, v); render(); };
  st.reset = () => { save.reset(); st.values = save.data; for (const k in st.values) { wire(k, st.values[k]); emit(k, st.values[k]); } render(); };
  st.on = (ev, fn) => { if (ev !== 'change') return () => {}; subs.add(fn); return () => subs.delete(fn); };
  for (const k in st.values) wire(k, st.values[k]);

  // game.js hud.menu driving: items are 'Label: value'
  const fmt = (r) => { const v = st.values[r.key]; return r.type === 'bool' ? (v ? 'On' : 'Off') : r.format ? r.format(v) : String(v); };
  st.menuItems = () => [...spec.map((r) => `${r.label}: ${fmt(r)}`), 'Back'];
  st.cycle = (item, dir = 1) => {
    const r = spec.find((x) => item.startsWith(x.label + ':')); if (!r) return false;
    const v = st.values[r.key];
    if (r.type === 'bool') st.set(r.key, !v);
    else if (r.type === 'choice') { const i = r.options.indexOf(v); st.set(r.key, r.options[(i + dir + r.options.length) % r.options.length]); }
    else { const n = Math.round(((v + dir * (r.max - r.min) / 10) - r.min) / r.step) * r.step + r.min; st.set(r.key, +(n > r.max + 1e-9 ? r.min : n < r.min - 1e-9 ? r.max : n).toFixed(4)); }
    return true;
  };

  // ------------------------------------------------ DOM screen
  let root = null, body = null, tab = spec[0]?.section || 'Controls', waiting = null;
  const sections = [...new Set([...spec.map((r) => r.section), ...(o.input ? ['Controls'] : [])])];
  const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  function render() {
    if (!root || !st.isOpen) return;
    const tabs = root.querySelector('.lgs-t'); tabs.innerHTML = '';
    for (const s of sections) { const b = h('button', s === tab ? 'on' : '', s); b.onclick = () => { tab = s; render(); }; tabs.appendChild(b); }
    body.innerHTML = '';
    for (const r of spec.filter((x) => x.section === tab)) {
      const row = h('div', 'lgs-r'), c = h('div', 'lgs-c'), v = st.values[r.key];
      row.appendChild(h('label', '', r.label));
      if (r.type === 'bool') { const b = h('button', 'lgs-sw' + (v ? ' on' : '')); b.setAttribute('aria-pressed', !!v); b.setAttribute('aria-label', r.label); b.onclick = () => st.set(r.key, !v); c.appendChild(b); }
      else if (r.type === 'choice') { const seg = h('div', 'lgs-seg'); for (const opt of r.options) { const b = h('button', opt === v ? 'on' : '', opt); b.onclick = () => st.set(r.key, opt); seg.appendChild(b); } c.appendChild(seg); }
      else {
        const inp = h('input'); Object.assign(inp, { type: 'range', min: r.min, max: r.max, step: r.step, value: v }); inp.setAttribute('aria-label', r.label);
        const out = h('span', 'lgs-v', fmt(r));
        inp.oninput = () => { const n = +inp.value; save.set(r.key, n); st.values = save.data; wire(r.key, n); emit(r.key, n); out.textContent = fmt(r); };
        c.append(inp, out);
      }
      row.appendChild(c); body.appendChild(row);
    }
    if (tab === 'Controls' && o.input) {
      body.appendChild(h('div', '', 'Keys')).style.cssText = 'margin:14px 0 2px;font-weight:800;font-size:12px;letter-spacing:.08em;opacity:.55;text-transform:uppercase';
      for (const a of o.actions) {
        const row = h('div', 'lgs-r'), c = h('div', 'lgs-c'); row.appendChild(h('label', '', a[0].toUpperCase() + a.slice(1)));
        const codes = (o.input.bindings[a] || []).filter((x) => !/^(Pad|Mouse)/.test(x));
        codes.slice(0, 3).forEach((code, i) => { const k = h('button', 'lgs-k' + (waiting && waiting.a === a && waiting.i === i ? ' wait' : ''), waiting && waiting.a === a && waiting.i === i ? '...' : keyName(code)); k.title = 'Click, then press a key'; k.onclick = () => { waiting = { a, i, code }; render(); }; c.appendChild(k); });
        const add = h('button', 'lgs-k' + (waiting && waiting.a === a && waiting.i === -1 ? ' wait' : ''), waiting && waiting.a === a && waiting.i === -1 ? '...' : '+'); add.onclick = () => { waiting = { a, i: -1 }; render(); }; c.appendChild(add);
        row.appendChild(c); body.appendChild(row);
      }
    }
  }
  const onKey = (e) => {
    if (!st.isOpen) return;
    if (waiting) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.code !== 'Escape') {
        const cur = [...(o.input.bindings[waiting.a] || [])];
        if (waiting.i === -1) cur.push(e.code); else cur[cur.indexOf(waiting.code)] = e.code;
        st.set('bindings', { ...(st.values.bindings || {}), [waiting.a]: [...new Set(cur)] });
      }
      waiting = null; render(); return;
    }
    if (e.code === 'Escape') { e.stopImmediatePropagation(); st.close(); }
  };
  if (o.parent) {
    css();
    root = h('div', 'lgs'); if (o.accent) root.style.setProperty('--lgs-a', o.accent);
    const p = h('div', 'lgs-p'), head = h('div', 'lgs-h'), foot = h('div', 'lgs-f');
    head.appendChild(h('h2', '', o.title));
    const reset = h('button', 'lgs-btn', 'Reset to defaults'), done = h('button', 'lgs-btn pri', 'Done');
    reset.onclick = () => st.reset(); done.onclick = () => st.close();
    foot.append(reset, done); body = h('div', 'lgs-b');
    p.append(head, h('div', 'lgs-t'), body, foot); root.appendChild(p);
    root.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.target === root) st.close(); });
    root.addEventListener('keydown', (e) => e.stopPropagation());
    o.parent.appendChild(root); window.addEventListener('keydown', onKey, true);
    st.element = root;
  }
  // theme: ui.js token names -> the panel's --lgs-* variables
  let themed = false;
  const paint = (t) => { if (!root || !t) return; for (const k in THEME_VARS) if (t[k] != null && t[k] !== '') root.style.setProperty('--lgs-' + THEME_VARS[k], String(t[k])); if (o.accent) root.style.setProperty('--lgs-a', o.accent); };
  st.setTheme = (tokens) => { themed = true; paint(tokens); return st; };
  st.setAccent = (color) => { o.accent = color; if (root) root.style.setProperty('--lgs-a', color); return st; };
  const readUI = () => { const u = hasDom && document.querySelector('.lgu'); if (!u) return null; const cs = getComputedStyle(u), t = {}; for (const k in THEME_VARS) t[k] = cs.getPropertyValue('--u-' + k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())).trim(); return t; };
  if (o.theme && typeof o.theme === 'object') st.setTheme(o.theme);
  st.open = (section) => { if (section && sections.includes(section)) tab = section; if (o.theme === 'auto' && !themed) paint(readUI()); st.isOpen = true; if (root) root.classList.add('open'); render(); };
  st.close = () => { if (!st.isOpen) return; st.isOpen = false; waiting = null; if (root) root.classList.remove('open'); o.onClose && o.onClose(); };
  st.toggle = () => (st.isOpen ? st.close() : st.open());
  st.dispose = () => { if (root) root.remove(); if (hasDom) window.removeEventListener('keydown', onKey, true); subs.clear(); };
  return st;
}
