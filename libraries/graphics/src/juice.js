/**
 * lens-graphics/juice.js: game feel in small parts, for 2D canvas games and three.js games alike. No dependency (three objects are used through their own methods).
 *
 * Trauma camera shake (a three camera or a 2D canvas offset), hit flash (material emissive pulse, or a 0..1 value plus mixColor for canvas sprites), squash and
 * stretch on a spring, floating damage / score numbers (canvas or DOM, pooled, follow a 3D point), screen flashes, hurt vignette pulses, impact frames (one
 * inverted frame), slow motion over game.js timeScale, gamepad rumble. Everything runs on REAL time (measured inside update), so effects keep moving through
 * a game.js hitStop and slow motion. Reduced motion (the OS setting, or setReduced) cuts shake to a quarter, halves flashes and drops impact frames.
 *
 *   import { createJuice } from 'lens-graphics/juice.js';
 *   const juice = createJuice({ game, camera });                         // camera: a three camera (omit for 2D)
 *   juice.hit({ shake: 0.5, flash: enemyMesh, squash: enemyMesh, number: ['-12', enemy.position], hitStop: 0.05, rumble: 0.5 });
 *   juice.screen.vignette('#ff2030');  juice.slowmo.trigger(0.25, 0.6);  // hurt; a last-enemy kill
 *   // every display frame, after your camera is placed and before drawing:
 *   juice.update();                                                     // shakes the camera, runs flashes, squash, numbers, slow-mo
 *   // 2D: inside game.js render: juice.shake.ctx(ctx, game.width, game.height) before drawing the world, then juice.draw(ctx) after (numbers + canvas screen fx)
 *
 * createJuice({ game (game.js; for hitStop, slow-mo and the HUD canvas), camera, parent: document.body, numbers: 'canvas' | 'dom' ('canvas' when game has a 2D ctx or
 *   overlay), reducedMotion: the OS setting, shake / flash / squash / numbersOpts: options for those parts, screenDom: true (false: screen fx paint in draw()) }) -> { shake, flash, squash, numbers, screen, slowmo, rumble,
 *   hit({ shake, flash: target | [targets], squash: target, squashAmount: 0.3, number: [text, x, y?, z?] | [text, {x,y,z}], numberOpts, hitStop, rumble, impact, slowmo: [scale, s] }),
 *   update(dt?, camera?) (real seconds; measured when omitted), draw(ctx, w?, h?), setReduced(on), reduced, dispose() }
 * createShake({ max: 0.35 (offset at full trauma: world units for 3D, use ~18 for 2D px), maxAngle: 0.05 rad, decay: 1.3 (trauma lost per second), frequency: 18, seed: 1 })
 *   -> { trauma (0..1), add(amount), update(dt) -> offset { x, y, angle } (scales with trauma^2), offset, scale (1; 0.25 when reduced), apply(camera) (moves a three
 *        camera along its own right/up axes and rolls it; the previous frame's offset is taken back if nothing else moved the camera), ctx(c, w, h) (2D: translate +
 *        roll around the centre; wrap in c.save()/restore()) }
 * createFlash({ color: '#ffffff', time: 0.12, intensity: 1.6, own: true (clone a mesh's material on its first flash, so enemies that share one do not all flash) })
 *   -> { hit(target, { color, time, intensity }), update(dt), value(target) 0..1 }. A three Object3D: emissive (or color on unlit materials) pulses and restores.
 *   Any other object gets target.flash = 0..1 each update: draw it with mixColor(base, '#fff', target.flash).
 * createSquash({ stiffness: 320, damping: 16 }) -> { kick(target, amount = 0.3 (+ squash flat, - stretch tall), axis: 'y'), update(dt), get(target) -> { x, y, z } }.
 *   A target with .scale (three) is scaled about its own base scale (volume kept); others get target.sx / target.sy.
 * createNumbers({ mode: 'canvas' | 'dom', parent, camera, max: 48, time: 0.9, rise: 56 (px), size: 22, color: '#fff', critColor: '#ffd23f', font })
 *   -> { spawn(text, x, y, opts) or spawn(text, {x,y,z}) (screen CSS px; with a camera and a z / {x,y,z} it is a world point, re-projected every frame),
 *        opts { color, size, crit (bigger, gold, wobble), time, dx (sideways drift px) }, update(dt), draw(ctx, w, h) (canvas mode), count, clear(), dispose() }
 * createScreenFx({ parent: document.body, z: 40 }) -> { flash(color = '#fff', time = 0.14, alpha = 0.55), vignette(color = '#d0102a', time = 0.6, strength = 0.85),
 *   impact(time = 0.06) (an inverted frame), update(dt), draw(ctx, w, h) (paint the same into a canvas instead: pass { dom: false }), dispose() }
 * createSlowmo(game) -> { trigger(scale = 0.3, time = 0.5 real s, out = 0.25 s ease back), update(dt), active }. It owns game.timeScale while active, then restores it.
 * rumble(strong = 0.6, weak = 0.3, ms = 160) plays on every connected gamepad that can (no-op elsewhere); rumble.enabled = false turns it off (settings.js does).
 * mixColor(a, b, k) -> '#rrggbb' between two hex colours. project(camera, x, y, z, w, h) -> [sx, sy, inFront] (world point to CSS px).
 */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
const hasDom = typeof document !== 'undefined';

// smooth 1D value noise in -1..1, one channel per seed
function noise1(x, seed) {
  const h = (i) => { let n = Math.imul((i | 0) ^ Math.imul(seed, 0x9e3779b1), 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16; return (n >>> 0) / 2147483648 - 1; };
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return h(i) + (h(i + 1) - h(i)) * u;
}
// rotate (x, y, z) by quaternion q
function qrot(q, x, y, z) {
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
}

export function mixColor(a, b, k) {
  const p = (c) => { c = c.replace('#', ''); if (c.length === 3) c = c.replace(/./g, '$&$&'); const n = parseInt(c, 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const x = p(a), y = p(b); k = clamp(k, 0, 1);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('');
}

export function project(camera, x, y, z, w, h) {
  const v = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
  const vx = v[0] * x + v[4] * y + v[8] * z + v[12], vy = v[1] * x + v[5] * y + v[9] * z + v[13], vz = v[2] * x + v[6] * y + v[10] * z + v[14];
  const cx = p[0] * vx + p[4] * vy + p[8] * vz + p[12], cy = p[1] * vx + p[5] * vy + p[9] * vz + p[13], cw = p[3] * vx + p[7] * vy + p[11] * vz + p[15];
  return [(cx / cw * 0.5 + 0.5) * w, (0.5 - cy / cw * 0.5) * h, cw > 0];
}

// ---------------------------------------------------------------- shake
export function createShake(o = {}) {
  const { max = 0.35, maxAngle = 0.05, decay = 1.3, frequency = 18, seed = 1 } = o;
  let t = 0, last = null;
  const s = { trauma: 0, scale: 1, offset: { x: 0, y: 0, angle: 0 } };
  s.add = (a) => { s.trauma = clamp(s.trauma + a, 0, 1); };
  s.update = (dt) => {
    t += dt; s.trauma = Math.max(0, s.trauma - decay * dt);
    const k = s.trauma * s.trauma * s.scale, f = t * frequency;
    s.offset.x = max * k * noise1(f, seed); s.offset.y = max * k * noise1(f, seed + 1); s.offset.angle = maxAngle * k * noise1(f, seed + 2);
    return s.offset;
  };
  s.apply = (cam) => {
    const P = cam.position, Q = cam.quaternion;
    if (last && P.x === last.px && P.y === last.py && P.z === last.pz) { P.x -= last.ox; P.y -= last.oy; P.z -= last.oz; }
    if (last && Q.x === last.qx && Q.y === last.qy && Q.z === last.qz && Q.w === last.qw) cam.rotateZ(-last.a);
    const { x, y, angle } = s.offset, r = qrot(Q, 1, 0, 0), u = qrot(Q, 0, 1, 0);
    const ox = r[0] * x + u[0] * y, oy = r[1] * x + u[1] * y, oz = r[2] * x + u[2] * y;
    P.x += ox; P.y += oy; P.z += oz; cam.rotateZ(angle);
    last = { px: P.x, py: P.y, pz: P.z, ox, oy, oz, qx: Q.x, qy: Q.y, qz: Q.z, qw: Q.w, a: angle };
  };
  s.ctx = (c, w, h) => { const { x, y, angle } = s.offset; c.translate(w / 2 + x, h / 2 + y); c.rotate(angle); c.translate(-w / 2, -h / 2); };
  return s;
}

// ---------------------------------------------------------------- hit flash
export function createFlash(o = {}) {
  const def = { color: '#ffffff', time: 0.12, intensity: 1.6, own: true, ...o };
  const live = new Map(); // target -> { t, time, color, intensity, mats: [{ m, key, base, baseI, fc }] }
  const owned = new WeakSet();
  const grab = (target, e) => {
    const mats = [];
    target.traverse((obj) => {
      if (!obj.material) return;
      if (e.own && !owned.has(obj)) { obj.material = Array.isArray(obj.material) ? obj.material.map((m) => m.clone()) : obj.material.clone(); owned.add(obj); }
      for (const m of [].concat(obj.material)) {
        const key = m.emissive ? 'emissive' : m.color ? 'color' : null; if (!key) continue;
        mats.push({ m, key, base: m[key].clone(), baseI: m.emissiveIntensity ?? 1, fc: m[key].clone().set(e.color) });
      }
    });
    return mats;
  };
  const paint = (L, k) => {
    for (const x of L.mats) {
      x.m[x.key].copy(x.base).lerp(x.fc, k);
      if (x.key === 'emissive') x.m.emissiveIntensity = x.baseI + (L.intensity - x.baseI) * k;
    }
  };
  const f = {
    hit(target, opts = {}) {
      if (!target) return;
      const e = { ...def, ...opts }, cur = live.get(target);
      if (cur) { cur.t = 0; cur.time = e.time; return; }
      const L = { t: 0, time: e.time, intensity: e.intensity, mats: target.isObject3D ? grab(target, e) : null };
      live.set(target, L);
    },
    value: (target) => { const L = live.get(target); return L ? 1 - L.t / L.time : 0; },
    update(dt) {
      for (const [target, L] of live) {
        L.t += dt; const k = clamp(1 - L.t / L.time, 0, 1), kk = k * k;
        if (L.mats) paint(L, kk); else target.flash = kk;
        if (k <= 0) { if (L.mats) paint(L, 0); else target.flash = 0; live.delete(target); }
      }
    },
  };
  return f;
}

// ---------------------------------------------------------------- squash and stretch
export function createSquash({ stiffness = 320, damping = 16 } = {}) {
  const live = new Map(); // target -> { s, v, axis, base }
  const sq = {
    kick(target, amount = 0.3, axis = 'y') {
      let L = live.get(target);
      if (!L) { L = { s: 0, v: 0, axis, base: target.scale ? { x: target.scale.x, y: target.scale.y, z: target.scale.z } : null }; live.set(target, L); }
      L.v -= amount * 14; L.s = clamp(L.s + amount * 0.5, -0.6, 0.6);
    },
    get(target) {
      const L = live.get(target); if (!L) return { x: 1, y: 1, z: 1 };
      const a = 1 - L.s, b = 1 / Math.sqrt(Math.max(0.2, a));
      return L.axis === 'x' ? { x: a, y: b, z: b } : L.axis === 'z' ? { x: b, y: b, z: a } : { x: b, y: a, z: b };
    },
    update(dt) {
      for (const [target, L] of live) {
        const h = Math.min(dt, 1 / 30), n = Math.ceil(dt / h);
        for (let i = 0; i < n; i++) { L.v += (-stiffness * L.s - damping * L.v) * (dt / n); L.s = clamp(L.s + L.v * (dt / n), -0.6, 0.6); }
        const done = Math.abs(L.s) < 1e-3 && Math.abs(L.v) < 1e-2; if (done) L.s = 0;
        const g = sq.get(target);
        if (L.base) target.scale.set(L.base.x * g.x, L.base.y * g.y, L.base.z * g.z); else { target.sx = g.x; target.sy = g.y; }
        if (done) live.delete(target);
      }
    },
  };
  return sq;
}

// ---------------------------------------------------------------- floating numbers
export function createNumbers(o = {}) {
  const cfg = { mode: 'canvas', parent: hasDom ? document.body : null, camera: null, max: 48, time: 0.9, rise: 56, size: 22, color: '#ffffff', critColor: '#ffd23f',
    font: '"Avenir Next", "Segoe UI", system-ui, sans-serif', ...o };
  const pool = Array.from({ length: cfg.max }, () => ({ live: false, t: 0 }));
  let root = null, W = 0, H = 0;
  if (cfg.mode === 'dom' && hasDom) {
    root = document.createElement('div'); root.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:30';
    cfg.parent.appendChild(root);
    for (const p of pool) { p.el = document.createElement('div'); p.el.style.cssText = `position:absolute;left:0;top:0;font:900 ${cfg.size}px ${cfg.font};white-space:nowrap;display:none;-webkit-text-stroke:4px rgba(12,8,24,.85);paint-order:stroke fill;will-change:transform,opacity`; root.appendChild(p.el); }
  }
  const where = (p) => {
    if (p.world && cfg.camera) { const [x, y, ok] = project(cfg.camera, p.x, p.y, p.z, W, H); return [x, y, ok]; }
    return [p.x, p.y, true];
  };
  const look = (p) => {
    const a = clamp(p.t / p.time, 0, 1), pop = a < 0.12 ? 0.5 + 0.9 * (a / 0.12) : 1.4 - 0.4 * Math.min(1, (a - 0.12) / 0.15);
    return { a, scale: pop * (p.crit ? 1.45 : 1), alpha: a > 0.65 ? 1 - (a - 0.65) / 0.35 : 1, dy: -cfg.rise * (1 - (1 - a) ** 3), dx: p.dx * a, wob: p.crit ? Math.sin(p.t * 40) * 0.08 * (1 - a) : 0 };
  };
  const n = {
    get count() { return pool.filter((p) => p.live).length; },
    spawn(text, x, y, opts = {}) {
      let world = false, z = 0;
      if (typeof x === 'object' && x) { opts = y || {}; ({ x, y, z = 0 } = x); world = true; } else if (opts.z != null) { z = opts.z; world = true; }
      let p = pool.find((q) => !q.live); if (!p) p = pool.reduce((a, b) => (a.t / a.time > b.t / b.time ? a : b));
      Object.assign(p, { live: true, t: 0, text: String(text), x, y, z, world: world && !!cfg.camera, crit: !!opts.crit, time: opts.time || cfg.time * (opts.crit ? 1.25 : 1),
        color: opts.color || (opts.crit ? cfg.critColor : cfg.color), size: opts.size || cfg.size, dx: opts.dx ?? (Math.random() - 0.5) * 30 });
      if (p.el) { p.el.textContent = p.text; p.el.style.color = p.color; p.el.style.fontSize = p.size + 'px'; p.el.style.display = 'block'; }
      return p;
    },
    update(dt) {
      if (root) { W = root.clientWidth; H = root.clientHeight; }
      for (const p of pool) {
        if (!p.live) continue;
        p.t += dt; if (p.t >= p.time) { p.live = false; if (p.el) p.el.style.display = 'none'; continue; }
        if (p.el) { const [x, y, ok] = where(p), L = look(p); p.el.style.opacity = ok ? L.alpha : 0; p.el.style.transform = `translate(${x + L.dx}px,${y + L.dy}px) translate(-50%,-50%) scale(${L.scale}) rotate(${L.wob}rad)`; }
      }
    },
    draw(c, w, h) {
      W = w ?? c.canvas.clientWidth; H = h ?? c.canvas.clientHeight;
      for (const p of pool) {
        if (!p.live) continue;
        const [x, y, ok] = where(p); if (!ok) continue;
        const L = look(p);
        c.save(); c.globalAlpha = L.alpha; c.translate(x + L.dx, y + L.dy); c.rotate(L.wob); c.scale(L.scale, L.scale);
        c.font = `900 ${p.size}px ${cfg.font}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
        c.lineWidth = p.size * 0.22; c.strokeStyle = 'rgba(12,8,24,0.85)'; c.strokeText(p.text, 0, 0); c.fillStyle = p.color; c.fillText(p.text, 0, 0);
        c.restore();
      }
    },
    clear() { for (const p of pool) { p.live = false; if (p.el) p.el.style.display = 'none'; } },
    dispose() { if (root) root.remove(); },
    set camera(c) { cfg.camera = c; }, get camera() { return cfg.camera; },
  };
  return n;
}

// ---------------------------------------------------------------- screen flash, vignette, impact frame
export function createScreenFx(o = {}) {
  const cfg = { parent: hasDom ? document.body : null, z: 40, dom: hasDom, ...o };
  const fx = { reduced: false }, st = { flash: null, vig: null, imp: 0 };
  let els = null;
  if (cfg.dom && cfg.parent) {
    const mk = (css) => { const d = document.createElement('div'); d.style.cssText = `position:fixed;inset:0;pointer-events:none;opacity:0;z-index:${cfg.z};${css}`; cfg.parent.appendChild(d); return d; };
    els = { flash: mk(''), vig: mk(''), imp: mk('background:#fff;mix-blend-mode:difference') };
  }
  fx.flash = (color = '#fff', time = 0.14, alpha = 0.55) => { st.flash = { color, time, alpha: fx.reduced ? alpha * 0.5 : alpha, t: 0 }; if (els) els.flash.style.background = color; };
  fx.vignette = (color = '#d0102a', time = 0.6, strength = 0.85) => {
    st.vig = { color, time, alpha: fx.reduced ? strength * 0.6 : strength, t: 0 };
    if (els) els.vig.style.background = `radial-gradient(ellipse at center, transparent 45%, ${color} 130%)`;
  };
  fx.impact = (time = 0.06) => { if (!fx.reduced) st.imp = time; };
  const k = (e) => (e ? Math.max(0, 1 - e.t / e.time) : 0);
  fx.update = (dt) => {
    for (const e of [st.flash, st.vig]) if (e) e.t += dt;
    st.imp = Math.max(0, st.imp - dt);
    if (els) {
      els.flash.style.opacity = k(st.flash) ** 2 * (st.flash?.alpha || 0);
      els.vig.style.opacity = Math.sin(Math.PI * Math.min(1, (st.vig?.t || 0) / (st.vig?.time || 1)) ** 0.5) * (st.vig?.alpha || 0) * (st.vig && st.vig.t < st.vig.time ? 1 : 0);
      els.imp.style.opacity = st.imp > 0 ? 1 : 0;
    }
  };
  fx.draw = (c, w, h) => {
    if (els) return;
    c.save();
    const v = st.vig; if (v && v.t < v.time) {
      const a = Math.sin(Math.PI * Math.min(1, v.t / v.time) ** 0.5) * v.alpha, g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.65);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, v.color); c.globalAlpha = a; c.fillStyle = g; c.fillRect(0, 0, w, h);
    }
    const f = st.flash; if (f && k(f) > 0) { c.globalAlpha = k(f) ** 2 * f.alpha; c.fillStyle = f.color; c.fillRect(0, 0, w, h); }
    if (st.imp > 0) { c.globalAlpha = 1; c.globalCompositeOperation = 'difference'; c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); }
    c.restore();
  };
  fx.dispose = () => { if (els) for (const e of Object.values(els)) e.remove(); };
  return fx;
}

// ---------------------------------------------------------------- slow motion
export function createSlowmo(game) {
  let base = 1, scale = 1, left = 0, out = 0.25, back = 0;
  const s = {
    get active() { return left > 0 || back > 0; },
    trigger(sc = 0.3, time = 0.5, o = 0.25) { if (!s.active) base = game.timeScale; scale = left > 0 ? Math.min(scale, sc) : sc; left = Math.max(left, time); out = o; back = 0; game.timeScale = scale; },
    update(dt) {
      if (left > 0) { left -= dt; game.timeScale = scale; if (left <= 0) back = out; return; }
      if (back > 0) { back = Math.max(0, back - dt); const t = 1 - back / out; game.timeScale = scale + (base - scale) * t * t * (3 - 2 * t); if (!back) game.timeScale = base; }
    },
  };
  return s;
}

// ---------------------------------------------------------------- rumble
export const rumble = Object.assign((strong = 0.6, weak = 0.3, ms = 160) => {
  if (!rumble.enabled || typeof navigator === 'undefined' || !navigator.getGamepads) return 0;
  let n = 0;
  for (const g of navigator.getGamepads() || []) {
    const a = g && g.vibrationActuator; if (!a) continue;
    try { a.playEffect ? a.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }).catch(() => {}) : a.pulse && a.pulse(strong, ms); n++; } catch { /* unsupported */ }
  }
  return n;
}, { enabled: true });

// ---------------------------------------------------------------- bundle
export function createJuice(o = {}) {
  const { game = null, parent = hasDom ? document.body : null } = o;
  let camera = o.camera || null;
  const canvasHud = !!(game && (game.ctx || game.overlay));
  const mode = o.numbers || (canvasHud ? 'canvas' : 'dom');
  const j = {
    shake: createShake(o.shake),
    flash: createFlash(o.flash),
    squash: createSquash(o.squash),
    numbers: createNumbers({ mode, parent, camera, ...(o.numbersOpts || {}) }),
    screen: createScreenFx({ parent, dom: o.screenDom ?? true }),
    slowmo: game ? createSlowmo(game) : { trigger() {}, update() {}, active: false },
    rumble, reduced: false,
  };
  j.setReduced = (on) => { j.reduced = !!on; j.shake.scale = on ? 0.25 : 1; j.screen.reduced = !!on; };
  j.setReduced(o.reducedMotion ?? (hasDom && typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches));
  j.hit = (h = {}) => {
    if (h.shake) j.shake.add(h.shake);
    for (const t of [].concat(h.flash || [])) j.flash.hit(t, h.flashOpts);
    if (h.squash) j.squash.kick(h.squash, h.squashAmount ?? 0.3);
    if (h.number) { const [text, a, b, c] = h.number; typeof a === 'object' ? j.numbers.spawn(text, a, h.numberOpts) : j.numbers.spawn(text, a, b, { ...(h.numberOpts || {}), ...(c != null ? { z: c } : {}) }); }
    if (h.hitStop && game) game.hitStop(h.hitStop);
    if (h.rumble) rumble(h.rumble, h.rumble * 0.5, 120 + 200 * h.rumble);
    if (h.impact) j.screen.impact(typeof h.impact === 'number' ? h.impact : undefined);
    if (h.slowmo) j.slowmo.trigger(...[].concat(h.slowmo));
  };
  let last = 0;
  j.update = (dt, cam) => {
    const t = now(); if (dt == null) dt = last ? Math.min(0.1, t - last) : 0; last = t;
    if (cam) { camera = cam; j.numbers.camera = cam; }
    j.slowmo.update(dt); j.shake.update(dt); j.flash.update(dt); j.squash.update(dt); j.numbers.update(dt); j.screen.update(dt);
    if (camera && camera.isCamera) j.shake.apply(camera);
  };
  j.draw = (c, w, h) => { w ??= game ? game.width : c.canvas.clientWidth; h ??= game ? game.height : c.canvas.clientHeight; j.numbers.draw(c, w, h); j.screen.draw(c, w, h); };
  j.dispose = () => { j.numbers.dispose(); j.screen.dispose(); };
  return j;
}
