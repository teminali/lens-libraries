/**
 * lens-graphics/game.js: the game core every lens-graphics game shares, 2D or 3D. Plain browser JS: no three.js, no dependency.
 *
 * Gives a fixed-timestep loop with interpolation (pauses itself on a hidden tab), input by named actions (keyboard, mouse, touch with an on-screen stick, gamepad),
 * scenes (title / play / pause / game over), a versioned save, tweens and timers, a seeded random generator with noise, and a HUD drawn crisp at the device pixel ratio.
 *
 *   import { createGame, createInput, createScenes, createHud } from 'lens-graphics/game.js';
 *   const input = createInput();                                   // left right up down jump action alt pause confirm back: already bound (keys, pad, touch)
 *   const game = createGame({ input, update: (dt) => scenes.update(dt), render: (alpha) => scenes.render(alpha) });
 *   const hud = createHud(game);
 *   const scenes = createScenes({
 *     title: { update() { if (input.pressed('confirm')) scenes.go('play'); }, render() { hud.title('MY GAME', 'press enter'); } },
 *     play:  { enter() { coins = 0; }, update(dt) { if (input.pressed('pause')) scenes.push('pause'); }, render(a) { hud.counter('coin', 12); } },
 *     pause: { update() { if (input.pressed('pause')) scenes.pop(); }, render() { if (hud.menu('Paused', ['Resume', 'Quit'], input) === 'Resume') scenes.pop(); } },
 *   }, 'title');
 *
 * createGame({ update(dt, game), render(alpha, game), canvas, parent, input, fixedStep: 1/60, maxSteps: 8, context: '2d' (or null when three.js owns the canvas),
 *   background: null (CSS colour to clear with; null = transparent clear), maxPixelRatio: 2, pauseOnHidden: true, onHide(), autoStart: true })
 *   -> game { canvas, ctx (2D context already scaled to CSS pixels, or null), width, height (CSS px), dpr, time, frame, alpha, paused, timeScale, tweens,
 *             start(), stop(), step() (one fixed update), advance(seconds) (run updates now: tests, ?auto=1 shots), hitStop(seconds) (freeze updates, keep drawing),
 *             overlay() (a 2D canvas over a WebGL canvas, cleared each frame, for the HUD), dispose() }
 *   update runs exactly every fixedStep seconds; render runs every display frame with alpha (0..1) = how far between the last two updates, for smooth drawing.
 *   Without a canvas it makes one that fills the window. game.tweens is updated for you each step.
 *
 * createInput({ bindings, deadzone: 0.25, touchButtons: ['jump', 'action'], touch: 'auto' (on-screen controls show after the first touch; true / false) })
 *   -> input { down(a), pressed(a) (true for the one update after it went down), released(a), value(a) 0..1, axis(neg, pos) -1..1, vector(l, r, u, d) {x, y},
 *              mouse { x, y, down, pressed, released, wheel } (CSS px on the game canvas), bind(action, codes), hold(action, on) / press(action) (scripted or AI input),
 *              lastDevice ('keys' | 'pad' | 'touch' | 'mouse'), update() (createGame calls it), dispose() }
 *   Codes: KeyboardEvent.code ('Space', 'KeyA', 'ArrowLeft'), 'Mouse0'..'Mouse2', 'PadA' 'PadB' 'PadX' 'PadY' 'PadL' 'PadR' 'PadStart' 'PadSelect' 'PadUp' 'PadDown'
 *   'PadLeft' 'PadRight' (the left stick drives the Pad directions as analog values). Default bindings are in DEFAULT_BINDINGS.
 * createScenes({ name: { enter(data), exit(), update(dt), render(alpha) } }, first) -> { go(name, data), push(name, data) (overlay: the scenes under it still
 *   render but do not update), pop(), update(dt), render(alpha), current (name), is(name) }
 * createSave(key, { version: 1, defaults: {}, migrate(oldData, oldVersion) }) -> { data, get(k), set(k, v) (saves), best(k, v) (keeps the max, true on a new record),
 *   save(), reset(), clear() }   (localStorage; falls back to memory when storage is blocked)
 * createTweens() -> { to(obj, props, seconds, ease | { ease, delay, yoyo, repeat, onDone }), after(seconds, fn), every(seconds, fn), update(dt), clear() };
 *   ease.<name>: linear inQuad outQuad inOutQuad inCubic outCubic inOutCubic outQuart inBack outBack inOutBack outElastic outBounce inSine outSine inOutSine outExpo.
 * createRng(seed number | string) -> { next() [0,1), float(a, b), int(a, b) (inclusive), pick(arr), chance(p), sign(), shuffle(arr), weighted({ item: weight }), fork() }
 * noise2(x, y, seed) smooth value noise 0..1, fbm2(x, y, octaves: 4, seed), hash2(ix, iy, seed) 0..1; clamp lerp damp(a, b, rate, dt) approach(v, target, step) smoothstep.
 * createHud(game, { font, color: '#fff', accent: '#ffd23f', scale: 1 }) -> immediate-mode drawing in CSS px, call inside render:
 *   text(str, x, y, { size: 18, align, baseline: 'top', color, weight: 800, outline: true, alpha }), icon(kind, x, y, size) (coin gem heart star skull key),
 *   counter(kind, value, x?, y?) (icon + number, pops when it changes; stacks down the top-left), score(value) (top right), bar(x, y, w, h, value, max, { color, id, label })
 *   (health bar with a trailing damage chunk), hearts(x, y, hp, max), panel(x, y, w, h), message(text, { time: 1.8, color, size }) (centre toast, queued),
 *   title(big, small), menu(title, items, input) (draws a menu, returns the chosen item on confirm or click, else null). Messages and touch controls draw themselves.
 *
 * API: createGame({ update(dt, game), render(alpha, game), canvas, input, fixedStep: 1/60, context: '2d' | null (three.js owns the canvas), autoStart: true }) ->
 *   game { canvas, ctx, width, height, time, frame, alpha, paused, timeScale, tweens, start(), stop(), step(), advance(seconds), hitStop(seconds), overlay(), dispose() }
 *   createInput({ bindings, deadzone: 0.25, touch: 'auto' }) -> input { down(a), pressed(a) (the one update after it went down), released(a), value(a), axis(neg, pos) -1..1,
 *   vector(l, r, u, d) -> { x, y }, mouse, bind(action, codes), hold(action, on), press(action) } (bound already: left right up down jump action alt pause confirm back;
 *   codes are KeyboardEvent.code 'Space' 'KeyA' 'ArrowLeft', 'PadA' ...)
 *   createScenes({ name: { enter(data), exit(), update(dt), render(alpha) } }, first) -> { go(name, data), push(name, data), pop(), update(dt), render(alpha), current, is(name) }
 *   createSave(key, { version, defaults, migrate }) -> { data, get(k), set(k, v), best(k, v) (true on a record), save(), reset(), clear() }
 *   createTweens() -> { to(obj, props, seconds, ease), after(seconds, fn), every(seconds, fn), update(dt), clear() }
 *   createRng(seed) -> { next() [0, 1), float(a, b), int(a, b), pick(arr), chance(p), sign(), shuffle(arr), weighted({ item: weight }), fork() }
 *   createHud(game, { font, color, accent, scale }) -> { text, icon, counter, score, bar, hearts, panel, message, title, menu(title, items, input) -> item | null }
 *   noise2(x, y, seed) -> 0..1, fbm2(x, y, octaves, seed) -> 0..1, hash2(ix, iy, seed) -> 0..1, clamp(v, a, b) -> number, lerp(a, b, t) -> number,
 *   damp(a, b, rate, dt) -> number, approach(v, target, step) -> number, smoothstep(a, b, x) -> 0..1
 */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
export const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- loop
export function createGame(opts = {}) {
  const { update = () => {}, render = () => {}, fixedStep = 1 / 60, maxSteps = 8, pauseOnHidden = true, autoStart = true, context = '2d', maxPixelRatio = 2 } = opts;
  let canvas = opts.canvas;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;display:block;touch-action:none;outline:none';
    (opts.parent || document.body).appendChild(canvas);
  }
  const ctx = context === '2d' ? canvas.getContext('2d') : null;
  const game = { canvas, ctx, width: 0, height: 0, dpr: 1, time: 0, frame: 0, steps: 0, alpha: 0, paused: false, timeScale: 1, fixedStep, input: opts.input || null, background: opts.background || null };
  game.tweens = createTweens();
  const post = []; game._post = post; // drawn after render (HUD messages, touch controls)
  let overlay = null, octx = null;

  function resize() {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, r.width || innerWidth), h = Math.max(1, r.height || innerHeight);
    const dpr = Math.min(maxPixelRatio, window.devicePixelRatio || 1);
    if (w === game.width && h === game.height && dpr === game.dpr) return;
    game.width = w; game.height = h; game.dpr = dpr;
    if (ctx) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    if (overlay) { overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr); placeOverlay(); }
  }
  function placeOverlay() { const r = canvas.getBoundingClientRect(); overlay.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;pointer-events:none`; }
  game.overlay = () => {
    if (ctx) return ctx;
    if (!octx) { overlay = document.createElement('canvas'); document.body.appendChild(overlay); octx = overlay.getContext('2d'); game.width = 0; resize(); }
    return octx;
  };
  if (game.input) game.input.element = canvas;

  let hit = 0;
  game.hitStop = (s) => { hit = Math.max(hit, s); };
  game.step = () => {
    if (hit > 0) { hit -= fixedStep; return; }            // input is not consumed during a hit-stop, so a press is not lost
    if (game.input) game.input.update();
    game.time += fixedStep; game.steps++;
    update(fixedStep, game);
    game.tweens.update(fixedStep);
  };
  game.advance = (seconds) => { const n = Math.round(seconds / fixedStep); for (let i = 0; i < n; i++) game.step(); };

  function draw() {
    resize();
    if (ctx) {
      ctx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (game.background) { ctx.fillStyle = game.background; ctx.fillRect(0, 0, game.width, game.height); } else ctx.clearRect(0, 0, game.width, game.height);
    }
    if (octx) { octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, overlay.width, overlay.height); octx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0); }
    render(game.alpha, game);
    const c = ctx || octx;
    if (c) { c.setTransform(game.dpr, 0, 0, game.dpr, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; for (const f of post) f(c); }
    game.frame++;
  }
  game.draw = draw;

  let acc = 0, last = 0, raf = 0, running = false;
  function tick(now) {
    raf = requestAnimationFrame(tick);
    let dt = last ? (now - last) / 1000 : 0; last = now;
    if (dt > 0.25) dt = 0.25;
    if (!game.paused) {
      acc += dt * game.timeScale;
      let n = 0;
      while (acc >= fixedStep && n < maxSteps) { game.step(); acc -= fixedStep; n++; }
      if (n === maxSteps) acc = 0;
    }
    game.alpha = game.paused || hit > 0 ? 1 : acc / fixedStep;
    draw();
  }
  game.start = () => { if (running) return; running = true; last = 0; raf = requestAnimationFrame(tick); };
  game.stop = () => { running = false; cancelAnimationFrame(raf); };
  const onVis = () => {
    if (!pauseOnHidden) return;
    if (document.hidden) { if (running) { game.stop(); game._hid = true; opts.onHide && opts.onHide(); } } else if (game._hid) { game._hid = false; game.start(); }
  };
  document.addEventListener('visibilitychange', onVis);
  game.dispose = () => { game.stop(); document.removeEventListener('visibilitychange', onVis); if (overlay) overlay.remove(); if (game.input) game.input.dispose(); };
  resize();
  if (autoStart) game.start();
  return game;
}

// ---------------------------------------------------------------- input
export const DEFAULT_BINDINGS = {
  left: ['ArrowLeft', 'KeyA', 'PadLeft'], right: ['ArrowRight', 'KeyD', 'PadRight'], up: ['ArrowUp', 'KeyW', 'PadUp'], down: ['ArrowDown', 'KeyS', 'PadDown'],
  jump: ['Space', 'KeyZ', 'KeyK', 'ArrowUp', 'KeyW', 'PadA'], action: ['KeyX', 'KeyJ', 'Mouse0', 'PadX'], alt: ['KeyC', 'KeyL', 'ShiftLeft', 'Mouse2', 'PadB'],
  pause: ['Escape', 'KeyP', 'PadStart'], confirm: ['Enter', 'Space', 'KeyZ', 'PadA'], back: ['Escape', 'Backspace', 'PadB'],
};
const PAD = ['PadA', 'PadB', 'PadX', 'PadY', 'PadL', 'PadR', 'PadL2', 'PadR2', 'PadSelect', 'PadStart', 'PadL3', 'PadR3', 'PadUp', 'PadDown', 'PadLeft', 'PadRight'];
const NO_SCROLL = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export function createInput(opts = {}) {
  const bindings = {};
  for (const [a, k] of Object.entries({ ...DEFAULT_BINDINGS, ...(opts.bindings || {}) })) bindings[a] = [...k];
  const dead = opts.deadzone ?? 0.25;
  const keys = new Set(), pad = new Map(), tvals = new Map();
  const pend = new Set(), pendUp = new Set();
  let pressedC = new Set(), releasedC = new Set(), padPrev = new Map();
  const vHeld = new Set(), vPend = new Set(), vPendUp = new Set();
  let vPressed = new Set(), vReleased = new Set();
  const mouse = { x: 0, y: 0, down: false, pressed: false, released: false, wheel: 0 };
  let mp = false, mr = false, mw = 0;
  const touch = { enabled: opts.touch ?? 'auto', used: opts.touch === true, stick: null, btn: new Map(), buttons: opts.touchButtons || ['jump', 'action'] };
  const input = { mouse, element: null, frame: 0, lastDevice: 'keys', bindings, touch };

  const val = (code) => Math.max(keys.has(code) ? 1 : 0, pad.get(code) || 0, tvals.get(code) || 0);
  input.value = (a) => { if (vHeld.has(a)) return 1; let m = 0; for (const c of bindings[a] || []) m = Math.max(m, val(c)); return m; };
  input.down = (a) => input.value(a) > 0.5 || vPressed.has(a) || (bindings[a] || []).some((c) => pressedC.has(c));
  input.pressed = (a) => vPressed.has(a) || (bindings[a] || []).some((c) => pressedC.has(c));
  input.released = (a) => vReleased.has(a) || (bindings[a] || []).some((c) => releasedC.has(c));
  input.axis = (neg, pos) => clamp(input.value(pos) - input.value(neg), -1, 1);
  input.vector = (l = 'left', r = 'right', u = 'up', d = 'down') => {
    let x = input.axis(l, r), y = input.axis(u, d); const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    return { x, y };
  };
  input.bind = (a, codes) => { bindings[a] = [...codes]; };
  input.hold = (a, on = true) => { if (on && !vHeld.has(a)) vPend.add(a); if (!on && vHeld.has(a)) vPendUp.add(a); on ? vHeld.add(a) : vHeld.delete(a); };
  input.press = (a) => { vPend.add(a); vPendUp.add(a); };

  input.update = () => {
    pad.clear();
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const g of pads || []) {
      if (!g) continue;
      g.buttons.forEach((b, i) => { if (PAD[i] && (b.pressed || b.value > 0.5)) pad.set(PAD[i], Math.max(pad.get(PAD[i]) || 0, b.value || 1)); });
      const ax = g.axes[0] || 0, ay = g.axes[1] || 0, m = Math.hypot(ax, ay);
      if (m > dead) {
        const s = Math.min(1, (m - dead) / (1 - dead)) / m;
        if (ax < 0) pad.set('PadLeft', Math.max(pad.get('PadLeft') || 0, -ax * s)); else pad.set('PadRight', Math.max(pad.get('PadRight') || 0, ax * s));
        if (ay < 0) pad.set('PadUp', Math.max(pad.get('PadUp') || 0, -ay * s)); else pad.set('PadDown', Math.max(pad.get('PadDown') || 0, ay * s));
      }
    }
    pressedC = new Set(pend); releasedC = new Set(pendUp); pend.clear(); pendUp.clear();
    for (const [c, v] of pad) if (v > 0.5 && !((padPrev.get(c) || 0) > 0.5)) { pressedC.add(c); input.lastDevice = 'pad'; }
    for (const [c, v] of padPrev) if (v > 0.5 && !((pad.get(c) || 0) > 0.5)) releasedC.add(c);
    padPrev = new Map(pad);
    vPressed = new Set(vPend); vReleased = new Set(vPendUp); vPend.clear(); vPendUp.clear();
    mouse.pressed = mp; mouse.released = mr; mouse.wheel = mw; mp = mr = false; mw = 0;
    input.frame++;
  };

  const els = [];
  const on = (t, ev, fn, o) => { if (!t) return; t.addEventListener(ev, fn, o); els.push([t, ev, fn, o]); };
  const w = typeof window !== 'undefined' ? window : null;
  const bound = () => { const s = new Set(); for (const k of Object.values(bindings)) k.forEach((c) => s.add(c)); return s; };
  on(w, 'keydown', (e) => {
    if (NO_SCROLL.has(e.code) && bound().has(e.code)) e.preventDefault();
    if (!keys.has(e.code)) pend.add(e.code);
    keys.add(e.code); input.lastDevice = 'keys';
  });
  on(w, 'keyup', (e) => { keys.delete(e.code); pendUp.add(e.code); });
  on(w, 'blur', () => { for (const k of keys) pendUp.add(k); keys.clear(); });
  const local = (e) => { const r = input.element ? input.element.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight }; return [e.clientX - r.left, e.clientY - r.top, r.width, r.height]; };
  const btnPos = (i, W, H) => [W - 70 - i * 92, H - 78 - (i % 2) * 34];
  on(w, 'pointerdown', (e) => {
    const [x, y, W, H] = local(e);
    if (e.pointerType === 'touch' && touch.enabled !== false) {
      touch.used = true; input.lastDevice = 'touch';
      if (x < W * 0.45 && !touch.stick) { touch.stick = { id: e.pointerId, ox: x, oy: y, x, y }; return; }
      let best = 0, bd = 1e9;
      touch.buttons.forEach((b, i) => { const [bx, by] = btnPos(i, W, H); const d = Math.hypot(x - bx, y - by); if (d < bd) { bd = d; best = i; } });
      const a = touch.buttons[best]; touch.btn.set(e.pointerId, a); input.hold(a, true); return;
    }
    mouse.x = x; mouse.y = y; mouse.down = true; mp = true; input.lastDevice = 'mouse';
    const c = 'Mouse' + e.button; if (!keys.has(c)) pend.add(c); keys.add(c);
  });
  on(w, 'pointermove', (e) => {
    const [x, y] = local(e);
    if (touch.stick && touch.stick.id === e.pointerId) {
      const s = touch.stick; s.x = x; s.y = y;
      const dx = (x - s.ox) / 44, dy = (y - s.oy) / 44;
      tvals.set('PadLeft', clamp(-dx, 0, 1)); tvals.set('PadRight', clamp(dx, 0, 1)); tvals.set('PadUp', clamp(-dy, 0, 1)); tvals.set('PadDown', clamp(dy, 0, 1));
      return;
    }
    if (e.pointerType !== 'touch') { mouse.x = x; mouse.y = y; }
  });
  const up = (e) => {
    if (touch.stick && touch.stick.id === e.pointerId) { touch.stick = null; tvals.clear(); return; }
    if (touch.btn.has(e.pointerId)) { input.hold(touch.btn.get(e.pointerId), false); touch.btn.delete(e.pointerId); return; }
    if (e.pointerType === 'touch') return;
    mouse.down = false; mr = true; const c = 'Mouse' + e.button; keys.delete(c); pendUp.add(c);
  };
  on(w, 'pointerup', up); on(w, 'pointercancel', up);
  on(w, 'wheel', (e) => { mw += Math.sign(e.deltaY); }, { passive: true });
  on(w, 'contextmenu', (e) => { if (input.element && e.target === input.element) e.preventDefault(); });

  input.drawTouch = (c, W, H) => {
    if (!touch.used || touch.enabled === false) return;
    c.save();
    const s = touch.stick, ox = s ? s.ox : 90, oy = s ? s.oy : H - 90;
    c.globalAlpha = 0.35; c.fillStyle = '#000'; c.beginPath(); c.arc(ox, oy, 50, 0, 7); c.fill();
    c.globalAlpha = 0.6; c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
    const kx = s ? ox + clamp(s.x - ox, -44, 44) : ox, ky = s ? oy + clamp(s.y - oy, -44, 44) : oy;
    c.fillStyle = '#fff'; c.globalAlpha = 0.55; c.beginPath(); c.arc(kx, ky, 22, 0, 7); c.fill();
    touch.buttons.forEach((b, i) => {
      const [bx, by] = btnPos(i, W, H), held = [...touch.btn.values()].includes(b);
      c.globalAlpha = held ? 0.6 : 0.35; c.fillStyle = '#000'; c.beginPath(); c.arc(bx, by, 36, 0, 7); c.fill();
      c.globalAlpha = 0.8; c.strokeStyle = '#fff'; c.stroke();
      c.fillStyle = '#fff'; c.font = '800 13px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(b.toUpperCase(), bx, by);
    });
    c.restore();
  };
  input.dispose = () => { for (const [t, ev, fn, o] of els) t.removeEventListener(ev, fn, o); els.length = 0; };
  return input;
}

// ---------------------------------------------------------------- scenes
export function createScenes(scenes, first) {
  const stack = [];
  const get = (n) => { const s = scenes[n]; if (!s) throw new Error(`createScenes: no scene "${n}"`); return s; };
  const api = {
    get current() { return stack[stack.length - 1]; },
    is: (n) => stack[stack.length - 1] === n,
    go(n, data) { while (stack.length) { const s = scenes[stack.pop()]; s.exit && s.exit(); } stack.push(n); const s = get(n); s.enter && s.enter(data); },
    push(n, data) { stack.push(n); const s = get(n); s.enter && s.enter(data); },
    pop() { const s = scenes[stack.pop()]; s && s.exit && s.exit(); const t = scenes[stack[stack.length - 1]]; t && t.resume && t.resume(); },
    update(dt) { const s = scenes[stack[stack.length - 1]]; s && s.update && s.update(dt); },
    render(alpha) { for (const n of [...stack]) { const s = scenes[n]; s && s.render && s.render(alpha); } },
  };
  if (first) api.go(first);
  return api;
}

// ---------------------------------------------------------------- save
export function createSave(key, { version = 1, defaults = {}, migrate } = {}) {
  const mem = {};
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { mem[k] = v; } }, del: (k) => { try { localStorage.removeItem(k); } catch { delete mem[k]; } } };
  const fresh = () => JSON.parse(JSON.stringify(defaults));
  let data = fresh();
  try {
    const raw = JSON.parse(store.get(key) || 'null');
    if (raw && typeof raw === 'object') {
      if (raw.v === version) data = { ...fresh(), ...raw.data };
      else if (migrate) data = { ...fresh(), ...(migrate(raw.data, raw.v) || {}) };
    }
  } catch { /* corrupt save: start fresh */ }
  const api = {
    get data() { return data; },
    get: (k) => data[k],
    set(k, v) { data[k] = v; api.save(); },
    best(k, v) { if (data[k] == null || v > data[k]) { data[k] = v; api.save(); return true; } return false; },
    save() { store.set(key, JSON.stringify({ v: version, data })); },
    reset() { data = fresh(); api.save(); },
    clear() { data = fresh(); store.del(key); },
  };
  return api;
}

// ---------------------------------------------------------------- tweens
const PI = Math.PI;
export const ease = {
  linear: (t) => t, inQuad: (t) => t * t, outQuad: (t) => t * (2 - t), inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  inCubic: (t) => t * t * t, outCubic: (t) => 1 - (1 - t) ** 3, inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), outQuart: (t) => 1 - (1 - t) ** 4,
  inBack: (t) => 2.70158 * t * t * t - 1.70158 * t * t, outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  inOutBack: (t) => { const c = 2.5949095; return t < 0.5 ? ((2 * t) ** 2 * ((c + 1) * 2 * t - c)) / 2 : ((2 * t - 2) ** 2 * ((c + 1) * (t * 2 - 2) + c) + 2) / 2; },
  outElastic: (t) => (t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * PI) / 3)) + 1),
  outBounce: (t) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; },
  inSine: (t) => 1 - Math.cos((t * PI) / 2), outSine: (t) => Math.sin((t * PI) / 2), inOutSine: (t) => -(Math.cos(PI * t) - 1) / 2, outExpo: (t) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
};

export function createTweens() {
  let list = [];
  const api = {
    to(obj, props, seconds = 0.3, o = {}) {
      if (typeof o === 'string' || typeof o === 'function') o = { ease: o };
      const e = typeof o.ease === 'function' ? o.ease : ease[o.ease || 'outQuad'];
      const t = { obj, props, from: null, d: Math.max(1e-6, seconds), t: -(o.delay || 0), e, yoyo: !!o.yoyo, repeat: o.repeat || (o.yoyo ? 1 : 0), onDone: o.onDone, dead: false, cancel() { t.dead = true; } };
      list.push(t); return t;
    },
    after(seconds, fn) { const t = { timer: seconds, fn, dead: false, cancel() { t.dead = true; } }; list.push(t); return t; },
    every(seconds, fn) { const t = { timer: seconds, period: seconds, fn, dead: false, cancel() { t.dead = true; } }; list.push(t); return t; },
    update(dt) {
      for (const t of list) {
        if (t.dead) continue;
        if (t.fn) { t.timer -= dt; if (t.timer <= 0) { t.fn(); if (t.period) t.timer += t.period; else t.dead = true; } continue; }
        t.t += dt; if (t.t < 0) continue;
        if (!t.from) { t.from = {}; for (const k in t.props) t.from[k] = t.obj[k]; }
        const p = Math.min(1, t.t / t.d), k = t.e(p);
        for (const n in t.props) t.obj[n] = t.from[n] + (t.props[n] - t.from[n]) * k;
        if (p >= 1) {
          if (t.repeat !== 0) {
            if (t.repeat > 0) t.repeat--;
            if (t.yoyo) { const f = t.from; t.from = { ...t.props }; t.props = f; } else for (const n in t.props) t.obj[n] = t.from[n];
            t.t = 0;
          } else { t.dead = true; t.onDone && t.onDone(); }
        }
      }
      list = list.filter((t) => !t.dead);
    },
    clear() { list = []; },
    get count() { return list.length; },
  };
  return api;
}

// ---------------------------------------------------------------- random + noise
export function createRng(seed = 1) {
  if (typeof seed === 'string') { let h = 2166136261; for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619); seed = h >>> 0; }
  let s = seed >>> 0 || 1;
  const next = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const r = {
    next, float: (a = 0, b = 1) => a + (b - a) * next(), int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p, sign: () => (next() < 0.5 ? -1 : 1),
    shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; },
    weighted(w) { let tot = 0; for (const k in w) tot += w[k]; let x = next() * tot; for (const k in w) { x -= w[k]; if (x <= 0) return k; } return Object.keys(w)[0]; },
    fork: () => createRng((next() * 4294967296) >>> 0),
  };
  return r;
}
export function hash2(ix, iy, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function noise2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed), c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm2(x, y, octaves = 4, seed = 0) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < octaves; i++) { s += a * noise2(x, y, seed + i * 31); n += a; x *= 2.03; y *= 2.03; a *= 0.5; }
  return s / n;
}

// ---------------------------------------------------------------- HUD
export function createHud(game, opts = {}) {
  const font = opts.font || '"Avenir Next", "Segoe UI", "Trebuchet MS", system-ui, sans-serif';
  const color = opts.color || '#fff', accent = opts.accent || '#ffd23f', S = opts.scale || 1;
  const cx = () => game.ctx || game.overlay();
  const now = () => performance.now() / 1000;
  const msgs = [], pops = new Map(), bars = new Map(), menus = new Map();
  let stackY = 0, stackFrame = -1;

  const hud = {
    get ctx() { return cx(); },
    text(str, x, y, o = {}) {
      const c = cx(), size = (o.size || 18) * S;
      c.save(); c.globalAlpha = o.alpha ?? 1;
      c.font = `${o.weight || 800} ${size}px ${o.font || font}`; c.textAlign = o.align || 'left'; c.textBaseline = o.baseline || 'top';
      if (o.outline !== false) {
        c.lineJoin = 'round'; c.strokeStyle = o.outlineColor || 'rgba(12,8,24,0.85)'; c.lineWidth = Math.max(2, size * 0.2);
        c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowOffsetY = size * 0.08; c.shadowBlur = size * 0.15; c.strokeText(str, x, y); c.shadowColor = 'transparent';
      }
      c.fillStyle = o.color || color; c.fillText(str, x, y);
      const w = c.measureText(str).width; c.restore(); return w;
    },
    icon(kind, x, y, size = 22) {
      const c = cx(), r = (size * S) / 2; c.save(); c.translate(x + r, y + r);
      c.lineJoin = 'round'; c.lineWidth = Math.max(1.5, r * 0.16); c.strokeStyle = 'rgba(20,10,30,0.9)';
      if (kind === 'coin') {
        const g = c.createLinearGradient(0, -r, 0, r); g.addColorStop(0, '#fff3a8'); g.addColorStop(0.5, '#ffc93c'); g.addColorStop(1, '#d9861c');
        c.fillStyle = g; c.beginPath(); c.arc(0, 0, r * 0.92, 0, 7); c.fill(); c.stroke();
        c.strokeStyle = 'rgba(160,90,10,0.7)'; c.lineWidth = r * 0.12; c.beginPath(); c.arc(0, 0, r * 0.6, 0, 7); c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.ellipse(-r * 0.3, -r * 0.35, r * 0.18, r * 0.3, -0.6, 0, 7); c.fill();
      } else if (kind === 'gem') {
        c.beginPath(); c.moveTo(-r * 0.9, -r * 0.25); c.lineTo(-r * 0.45, -r * 0.8); c.lineTo(r * 0.45, -r * 0.8); c.lineTo(r * 0.9, -r * 0.25); c.lineTo(0, r * 0.9); c.closePath();
        const g = c.createLinearGradient(-r, -r, r, r); g.addColorStop(0, '#a8f4ff'); g.addColorStop(0.5, '#3fb7ff'); g.addColorStop(1, '#2a4fd6'); c.fillStyle = g; c.fill(); c.stroke();
        c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.moveTo(-r * 0.45, -r * 0.8); c.lineTo(0, -r * 0.25); c.lineTo(-r * 0.9, -r * 0.25); c.closePath(); c.fill();
      } else if (kind === 'heart' || kind === 'heart-empty') {
        c.beginPath(); c.moveTo(0, r * 0.85); c.bezierCurveTo(-r * 1.25, -r * 0.05, -r * 0.6, -r * 1.05, 0, -r * 0.4); c.bezierCurveTo(r * 0.6, -r * 1.05, r * 1.25, -r * 0.05, 0, r * 0.85); c.closePath();
        if (kind === 'heart') { const g = c.createLinearGradient(0, -r, 0, r); g.addColorStop(0, '#ff7a8a'); g.addColorStop(1, '#d42a4a'); c.fillStyle = g; } else c.fillStyle = 'rgba(40,20,50,0.6)';
        c.fill(); c.stroke();
        if (kind === 'heart') { c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.ellipse(-r * 0.42, -r * 0.35, r * 0.16, r * 0.24, -0.7, 0, 7); c.fill(); }
      } else if (kind === 'star') {
        c.beginPath(); for (let i = 0; i < 10; i++) { const a = -PI / 2 + (i * PI) / 5, q = i % 2 ? r * 0.45 : r; c.lineTo(Math.cos(a) * q, Math.sin(a) * q); } c.closePath();
        c.fillStyle = accent; c.fill(); c.stroke();
      } else if (kind === 'skull') {
        c.fillStyle = '#eee'; c.beginPath(); c.arc(0, -r * 0.15, r * 0.75, 0, 7); c.fill(); c.fillRect(-r * 0.4, r * 0.3, r * 0.8, r * 0.5); c.stroke();
        c.fillStyle = '#222'; c.beginPath(); c.arc(-r * 0.3, -r * 0.15, r * 0.2, 0, 7); c.arc(r * 0.3, -r * 0.15, r * 0.2, 0, 7); c.fill();
      } else if (kind === 'key') {
        c.fillStyle = accent; c.beginPath(); c.arc(-r * 0.4, 0, r * 0.45, 0, 7); c.fill(); c.stroke(); c.fillRect(-r * 0.1, -r * 0.12, r, r * 0.26); c.fillRect(r * 0.55, 0, r * 0.18, r * 0.4);
      }
      c.restore();
    },
    counter(kind, value, x, y, o = {}) {
      if (stackFrame !== game.frame) { stackFrame = game.frame; stackY = 0; }
      if (x == null) { x = 16; y = 14 + stackY; stackY += 34 * S; }
      let p = pops.get(kind); if (!p) { p = { v: value, t: -9 }; pops.set(kind, p); }
      if (p.v !== value) { p.v = value; p.t = now(); }
      const k = Math.max(0, 1 - (now() - p.t) / 0.35), s = 1 + 0.35 * k * k;
      hud.icon(kind, x, y, 24);
      const c = cx(); c.save(); c.translate(x + 32 * S, y + 12 * S); c.scale(s, s);
      hud.text(String(o.pad ? String(value).padStart(o.pad, '0') : value), 0, 0, { size: 22, baseline: 'middle', color: k > 0.2 ? accent : color });
      c.restore();
    },
    score(value, o = {}) { hud.text(o.label ?? 'SCORE', game.width - 16, 12, { size: 12, align: 'right', color: 'rgba(255,255,255,0.75)' }); hud.text(String(value).padStart(o.pad ?? 6, '0'), game.width - 16, 26, { size: 26, align: 'right' }); },
    panel(x, y, w, h, o = {}) {
      const c = cx(); c.save(); c.fillStyle = o.color || 'rgba(14,10,28,0.72)'; c.strokeStyle = o.border || 'rgba(255,255,255,0.14)'; c.lineWidth = 1.5;
      c.beginPath(); c.roundRect(x, y, w, h, o.radius ?? 12); c.fill(); c.stroke(); c.restore();
    },
    bar(x, y, w, h, value, max = 1, o = {}) {
      const c = cx(), id = o.id || `${x},${y}`, f = clamp(value / max, 0, 1);
      let b = bars.get(id); if (!b) { b = { lag: f, t: now() }; bars.set(id, b); }
      const t = now(), dt = Math.min(0.1, t - b.t); b.t = t; b.lag = b.lag > f ? Math.max(f, b.lag - dt * 0.6) : f;
      c.save(); c.fillStyle = 'rgba(12,8,24,0.85)'; c.beginPath(); c.roundRect(x - 2, y - 2, w + 4, h + 4, (h + 4) / 2); c.fill();
      c.beginPath(); c.roundRect(x, y, w, h, h / 2); c.clip();
      c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x, y, w, h);
      c.fillStyle = '#fff'; c.fillRect(x, y, w * b.lag, h);
      const col = o.color || (f > 0.5 ? '#47d16c' : f > 0.25 ? '#f0b429' : '#e5484d');
      const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#ffffff66'); g.addColorStop(0.45, '#ffffff00'); g.addColorStop(1, '#00000040');
      c.fillStyle = col; c.fillRect(x, y, w * f, h); c.fillStyle = g; c.fillRect(x, y, w * f, h);
      c.restore();
      if (o.label) hud.text(o.label, x + w / 2, y + h / 2, { size: Math.max(10, h * 0.7), align: 'center', baseline: 'middle' });
    },
    hearts(x, y, hp, max, o = {}) { const s = o.size || 24; for (let i = 0; i < max; i++) hud.icon(hp >= i + 1 ? 'heart' : 'heart-empty', x + i * (s + 4) * S, y, s); },
    message(text, o = {}) { if (msgs.some((m) => m.text === text)) return; if (msgs.length > 3) msgs.shift(); msgs.push({ text, time: o.time || 1.8, color: o.color || color, size: o.size || 30, t0: null }); },
    title(big, small, o = {}) {
      const c = cx(), y = o.y ?? game.height * 0.38;
      c.save(); c.fillStyle = 'rgba(8,4,20,0.35)'; c.fillRect(0, 0, game.width, game.height); c.restore();
      const size = o.size || Math.min(72, game.width / 9);
      hud.text(big, game.width / 2, y, { size, align: 'center', baseline: 'middle', color: o.color || accent });
      if (small) hud.text(small, game.width / 2, y + size * 0.9, { size: 18, align: 'center', baseline: 'middle', alpha: 0.55 + 0.45 * Math.abs(Math.sin(now() * 2.5)) });
    },
    menu(title, items, input, o = {}) {
      let m = menus.get(title); if (!m) { m = { i: 0, f: -1 }; menus.set(title, m); }
      const c = cx(), lh = 40 * S, w = Math.min(game.width - 32, 300 * S), h = 70 * S + items.length * lh, x = (game.width - w) / 2, y = (game.height - h) / 2;
      let chosen = null;
      if (input && input.frame !== m.f) {
        m.f = input.frame;
        if (input.pressed('up')) m.i = (m.i + items.length - 1) % items.length;
        if (input.pressed('down')) m.i = (m.i + 1) % items.length;
        const mx = input.mouse.x, my = input.mouse.y;
        const over = mx > x && mx < x + w ? Math.floor((my - y - 58 * S) / lh) : -1;
        if (over >= 0 && over < items.length && (input.mouse.pressed || input.mouse.wheel === 0 && input.lastDevice === 'mouse')) m.i = over;
        if (input.pressed('confirm') || (input.mouse.pressed && over >= 0 && over < items.length)) chosen = items[m.i];
      }
      c.save(); c.fillStyle = 'rgba(8,4,20,0.45)'; c.fillRect(0, 0, game.width, game.height); c.restore();
      hud.panel(x, y, w, h, { radius: 16 });
      hud.text(title, game.width / 2, y + 30 * S, { size: 28, align: 'center', baseline: 'middle', color: accent });
      items.forEach((it, i) => {
        const iy = y + 58 * S + i * lh, sel = i === m.i;
        if (sel) { c.save(); c.fillStyle = 'rgba(255,255,255,0.12)'; c.beginPath(); c.roundRect(x + 14, iy + 3, w - 28, lh - 6, 10); c.fill(); c.restore(); }
        hud.text((sel ? '▸ ' : '') + it, game.width / 2, iy + lh / 2, { size: 20, align: 'center', baseline: 'middle', color: sel ? '#fff' : 'rgba(255,255,255,0.6)', outline: false });
      });
      return chosen;
    },
  };
  game._post.push((c) => {
    const t = now(); let y = game.height * 0.24;
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i]; if (m.t0 == null) m.t0 = t;
      const a = (t - m.t0) / m.time; if (a >= 1) { msgs.splice(i--, 1); continue; }
      const inK = Math.min(1, a * m.time / 0.25), outK = Math.min(1, (1 - a) * m.time / 0.35);
      c.save(); c.translate(game.width / 2, y); const s = 0.6 + 0.4 * ease.outBack(inK); c.scale(s, s);
      hud.text(m.text, 0, 0, { size: m.size, align: 'center', baseline: 'middle', color: m.color, alpha: outK });
      c.restore(); y += m.size * 1.3;
    }
    if (game.input && game.input.drawTouch) game.input.drawTouch(c, game.width, game.height);
  });
  return hud;
}
