/**
 * lens-graphics/game2d.js: everything a polished 2D game draws and plays with, on plain Canvas 2D (no three.js, no images: every sprite is drawn by code).
 *
 * Camera (follow, deadzone, zoom, shake, flash), procedural pixel-art and vector sprites (heroes, enemies, coins, gems, trees, props) in any colours, tilemaps with
 * autotiled themes and chunk caching, level generators (platformer, cave, dungeon, overworld), parallax skies, tile physics (AABB, circles, one-way platforms, rays),
 * a platformer controller that feels good (coyote time, jump buffer, variable jump, wall slide and jump, corner correction), a top-down controller with a dash,
 * a patrolling enemy, particles (dust, sparks, explosions, trails, embers, fireflies...), dynamic lighting with soft shadows over the tiles plus glow, and juice
 * (squash and stretch, flash, vignette). Pairs with game.js (loop, input, HUD). World units are pixels of the tile art (tile = 16 by default).
 *
 *   import { createGame, createInput } from 'lens-graphics/game.js';
 *   import { generateLevel, createCamera, createParallax, createPlatformer, createLighting, createParticles, makeSprite, drawSprite } from 'lens-graphics/game2d.js';
 *   const input = createInput(), lvl = generateLevel('platformer', { seed: 7 }), map = lvl.map;
 *   const hero = makeSprite('hero'), fx = createParticles();
 *   const p = createPlatformer(map, { x: lvl.spawn.x, y: lvl.spawn.y, onLand: (p, v) => fx.emit('land', p.x, p.bottom) });
 *   const game = createGame({ input, update(dt) { p.update(dt, input); cam.update(dt); fx.update(dt, map); }, render() {
 *     sky.draw(game.ctx, cam);
 *     light.render(game.ctx, cam, (c) => { map.draw(c, cam); drawSprite(c, hero, p.x, p.bottom, { anim: p.state, time: p.stateTime, flip: p.facing < 0 }); fx.draw(c); });
 *   } });
 *   const cam = createCamera(game, { follow: p, fitHeight: 240, bounds: map.bounds }), sky = createParallax(game, { preset: 'dusk' });
 *   const light = createLighting(game, { map, ambient: '#6a5a8a' }); lvl.lights.forEach((l) => light.add({ x: l.x, y: l.y }));
 *
 * createCamera(game, { x, y, zoom: 2, fitHeight: 0 (world px visible vertically; wins over zoom), pixelPerfect: true (whole device pixels per world pixel), follow: null
 *   (anything with x, y; uses vx for lookahead), deadzone: { w: 24, h: 32 }, smooth: 7, lookahead: 0 (world px ahead of the motion), bounds: null ({ x, y, w, h }),
 *   maxShake: 8 }) -> { x, y, zoom, view { l, t, r, b, w, h }, scale (device px per world px), follow(t, snap), update(dt), shake(0..1), flash(color, seconds),
 *   begin(ctx, parallax = 1) (draw in world units after this), end(ctx) (back to CSS px; draws the flash), toWorld(sx, sy), toScreen(wx, wy) }
 * makeSprite(kind, { style: 'pixel' | 'vector', palette, colors {...}, seed }) -> sprite { frames, w, h, ax, ay (anchor), anims { name: [frames] }, fps } (cached).
 *   kinds: hero (anims idle run jump fall wall hurt; colors body legs skin hair accent boots), slime, bat, ghost (anims idle), coin (spin), gem, heart, key, chest
 *   (closed / open), flame (emissive torch fire), torch, lantern (post, anchor at its foot, light at y - 23), flag (goal), spikes, tree, pine, bush, rock, grass,
 *   flower, mushroom, cloud. Vector style (smooth, glossy): hero slime coin gem heart tree cloud. palette: one of PALETTES names or { main, accent, skin }.
 * drawSprite(ctx, sprite, x, y, { anim, time, frame, fps, flip, sx, sy (squash), rot, alpha, flash (0..1 white) }): x, y = the anchor (bottom centre for
 *   characters and props, centre for pickups).
 * createTilemap({ cols, rows, tile: 16, theme: 'grass' | 'cave' | 'snow' | 'dungeon' | 'overworld' or { base, ...colours }, seed, walls: true (outside left/right is solid) })
 *   -> map { cols, rows, tile, data, back (background wall layer), get(tx, ty), set(tx, ty, v), isSolid(tx, ty), fill(x, y, w, h, v), fromStrings(rows, legend),
 *   tileAt(wx, wy), bounds, draw(ctx, camera) (cached chunks), edges() }. Tile values: TILE.EMPTY SOLID ONEWAY HAZARD WATER SAND TREE.
 * generateLevel('platformer' | 'cave' | 'dungeon' | 'overworld', { cols, rows, seed, tile: 16, theme }) -> { map, spawn {x, y}, goal {x, y}, coins [{x, y}], gems,
 *   enemies [{ type, x, y }], lights [{ type, x, y }], decor [{ kind, x, y }], chests, rooms }
 * createParallax(game, { preset: 'dusk' | 'day' | 'night' | 'city' | 'cave', seed: 1, sun: true, stars }) -> { draw(ctx, camera) } (sky, sun, clouds, layered hills).
 * Physics: moveBody(body, map, dx, dy) -> { x: -1|0|1, y: -1|0|1, hazard } (body = { x, y, w, h } centred; one-way tiles when falling, body.dropThrough to pass),
 *   overlaps(a, b), circlesHit(a, b) ({x, y, r}), rectSolid(map, x, y, w, h), raycast(map, x0, y0, x1, y1) -> { x, y, tx, ty } | null, pushApart(a, b).
 * createPlatformer(map, { x, y, w: 10, h: 14, maxSpeed: 7.5, accel: 75, decel: 70, airAccel: 50, jumpHeight: 3.4, jumpTime: 0.36 (tiles and seconds), fallGravity: 1.8,
 *   jumpCutGravity: 2.6, maxFall: 21, coyote: 0.1, buffer: 0.12, wallSlide: 3.2, wallJump: true, wallJumpX: 8, wallJumpTime: 0.16, cornerCorrection: 5,
 *   onJump(p), onLand(p, speed), onWallJump(p, dir) }) -> player { x, y, vx, vy, w, h, bottom, facing, onGround, onWall, state (idle run jump fall wall), stateTime,
 *   justJumped, justLanded, update(dt, controls), lerp(alpha) } ; controls = a game.js input (left right jump down) or { x: -1..1, jump, jumpPressed, down }.
 * createTopdown(map, { x, y, size: 10, speed: 5.5, accel: 60, friction: 45, dash: true, dashSpeed: 15, dashTime: 0.14 }) -> { x, y, vx, vy, facing {x, y}, state
 *   (idle walk dash), dashing, update(dt, controls) } ; controls = input (left right up down, alt = dash) or { x, y, dash }.
 * createWalker(map, { x, y, w: 12, h: 10, speed: 1.6, dir: -1, gravity: true, turnAtLedges: true }) -> { x, y, dir, alive, update(dt) } (patrol enemy).
 * createParticles({ max: 4000 }) -> { emit(type, x, y, { n, color [from, to], angle, spread, speed [a, b], life [a, b], size [a, b], gravity, ... }), update(dt, map?),
 *   draw(ctx, 'all' | 'normal' | 'add'), count }. Types: dust land jump sparks explosion smoke trail coin hit embers magic leaves firefly goo snow rain.
 * createLighting(game, { map, ambient: '#3a3352', resolution: 0.5 (light-map px per world px), softness: 3, glow: 0.45, bleed: 5 side view, 3/4 tile top-down (px a light reaches into a wall: lit faces and rims) })
 *   -> { add({ x, y, radius: 96, color: '#ffbf73', intensity: 1, flicker: 0, shadows: true, glow: 1 }) -> light, remove(light), clear(), lights, ambient,
 *   render(ctx, camera, drawWorld(c)) (draws the world lit and shadowed, then the glow) }. Draw emissive things (flames, coins) after it, unlit.
 * Juice: createSquash({ stiffness: 420, damping: 14 }) -> { sx, sy, punch(amount) (+ stretch tall, - squash), update(dt) }; drawGlow(ctx, x, y, r, color, a);
 *   drawShadow(ctx, x, y, w); vignette(ctx, game, strength: 0.5, color); game.hitStop(s) and camera.shake/flash; PALETTES; shade(color, amount).
 */
import { clamp, lerp, damp, approach, createRng, noise2, hash2 } from './game.js';

const PI = Math.PI, TAU = PI * 2;
export const TILE = { EMPTY: 0, SOLID: 1, ONEWAY: 2, HAZARD: 3, WATER: 4, SAND: 5, TREE: 6 };

// ---------------------------------------------------------------- canvas + colour
export function makeCanvas(w, h) {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(1, 1);
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
const rgbCache = new Map();
function rgb(c) {
  if (Array.isArray(c)) return c;
  let v = rgbCache.get(c); if (v) return v;
  let h = c.replace('#', ''); if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16); v = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; rgbCache.set(c, v); return v;
}
const hex = ([r, g, b]) => '#' + ((1 << 24) | (clamp(Math.round(r), 0, 255) << 16) | (clamp(Math.round(g), 0, 255) << 8) | clamp(Math.round(b), 0, 255)).toString(16).slice(1);
export function mix(a, b, t) { const x = rgb(a), y = rgb(b); return hex([lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)]); }
function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
}
function fromHsl(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360; if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
/** shade(color, amount): amount > 0 lightens toward warm, < 0 darkens toward cool (hue-shifted, like a pixel artist would). */
export function shade(color, amt) {
  const [h, s, l] = toHsl(rgb(color)), target = amt > 0 ? 50 : 250;
  let d = ((target - h + 540) % 360) - 180; d = clamp(d, -Math.abs(amt) * 70, Math.abs(amt) * 70);
  return hex(fromHsl(h + d, clamp(s + (amt > 0 ? -0.04 : 0.06) * Math.sign(Math.abs(amt)), 0, 1), clamp(l + amt, 0, 1)));
}
const INK = '#160c22';
export const PALETTES = {
  hero: { main: '#3d7bf2', accent: '#ff4f5e', skin: '#ffcfa0', hair: '#5a3424', legs: '#2d3561', boots: '#6b3d2a' },
  forest: { main: '#4caf50', accent: '#ffd23f', skin: '#ffcfa0' }, fire: { main: '#ff6b35', accent: '#ffd23f', skin: '#ffe0b0' },
  ice: { main: '#5fd3ff', accent: '#ffffff', skin: '#e8f6ff' }, royal: { main: '#8a4fff', accent: '#ffd23f', skin: '#ffcfa0' },
  toxic: { main: '#9be22d', accent: '#e94fff', skin: '#e8ffd0' }, gold: { main: '#ffc93c', accent: '#fff3a8', skin: '#ffe0b0' },
  shadow: { main: '#5a4a7a', accent: '#ff3b6b', skin: '#c8b8e8' }, candy: { main: '#ff7ac8', accent: '#7af0ff', skin: '#ffe0f0' },
  blood: { main: '#d8344a', accent: '#ffcf4a', skin: '#ffd0b0' }, ocean: { main: '#2f9df4', accent: '#7af7d0', skin: '#e0f4ff' },
};

// ---------------------------------------------------------------- pixel grid (index colours, auto shading + outline)
class Grid {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Int16Array(w * h).fill(-1); }
  set(x, y, c) { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : -1; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  ellipse(cx, cy, rx, ry, c, fn) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) this.set(x, y, fn ? fn(dx, dy, x, y) : c);
    }
  }
  line(x0, y0, x1, y1, c, t = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
    for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n), y = lerp(y0, y1, i / n); this.rect(Math.round(x - (t - 1) / 2 - 0.01), Math.round(y - (t - 1) / 2 - 0.01), t, t, c); }
  }
  poly(pts, c) {
    let y0 = Infinity, y1 = -Infinity; for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
      const yc = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; if ((a[1] <= yc) !== (b[1] <= yc)) xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) this.set(x, y, c);
    }
  }
}
// palette: each colour k gives indices 4k (base) 4k+1 (light) 4k+2 (dark) 4k+3 (outline)
function pal(list) {
  const out = [];
  for (const e of list) { const flat = typeof e === 'object', c = flat ? e.c : e; out.push(rgb(c), rgb(flat ? c : shade(c, 0.13)), rgb(flat ? c : shade(c, -0.15)), rgb(mix(c, INK, 0.8))); }
  return out;
}
function bake(g, P, { outline = true, shading = true } = {}) {
  const { w, h, d } = g, o = new Int16Array(d);
  if (shading) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = d[i]; if (v < 0 || (v & 3) !== 0) continue;
    if (g.get(x, y - 1) < 0) o[i] = v + 1; else if (g.get(x, y + 1) < 0) o[i] = v + 2;
  }
  if (outline) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (d[i] >= 0) continue;
    const n = [g.get(x, y + 1), g.get(x, y - 1), g.get(x - 1, y), g.get(x + 1, y)].find((v) => v >= 0);
    if (n !== undefined) o[i] = (n & ~3) | 3;
  }
  const c = makeCanvas(w, h), cx = c.getContext('2d'), img = cx.createImageData(w, h);
  for (let i = 0; i < o.length; i++) { const v = o[i]; if (v < 0) continue; const p = P[v]; img.data.set([p[0], p[1], p[2], 255], i * 4); }
  cx.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------- sprite generators (pixel)
function heroPoses() {
  const P = [], scarf = (droop, len, ph) => ({ droop, len, ph });
  P.push({ bob: 0, fl: [10.5, 18], bl: [7.5, 18], fa: [0.5, 3.5], ba: [-0.5, 3.5], sc: scarf(0.9, 0.7, 0) });
  P.push({ bob: 1, fl: [10.5, 18], bl: [7.5, 18], fa: [0.5, 3], ba: [-0.5, 3], sc: scarf(0.9, 0.7, 1.5) });
  for (let i = 0; i < 6; i++) {
    const ph = (i / 6) * TAU, s = Math.sin(ph);
    P.push({ bob: i % 3 === 0 ? 0 : -1, fl: [9.5 + 3.4 * s, 18 - 2.4 * Math.max(0, Math.cos(ph))], bl: [8.5 - 3.4 * s, 18 - 2.4 * Math.max(0, -Math.cos(ph))],
      fa: [0.5 - 2.6 * s, 3], ba: [-0.5 + 2.6 * s, 3], sc: scarf(0.15, 1.15, ph * 2), lean: 1 });
  }
  P.push({ bob: -1, fl: [12, 15.5], bl: [7, 17], fa: [2.5, -2.5], ba: [-2, -2], sc: scarf(1.1, 0.9, 0.5) });   // jump
  P.push({ bob: 0, fl: [11, 18], bl: [7, 17.5], fa: [3, -1.5], ba: [-2.5, -1], sc: scarf(-0.7, 1, 2) });        // fall
  P.push({ bob: 0, fl: [11.5, 17], bl: [8.5, 18], fa: [2.5, -3], ba: [1.5, -1], sc: scarf(-0.3, 0.9, 1) });     // wall
  P.push({ bob: 0, fl: [11.5, 17], bl: [6.5, 18], fa: [3, -3], ba: [-3, -3], sc: scarf(0.2, 1, 3), hurt: 1, lean: -1 }); // hurt
  return P;
}
function drawHero(g, p) {
  const SK = 0, HA = 4, BO = 8, LE = 12, BT = 16, AC = 20, EYE = 24, b = p.bob, lx = p.lean || 0;
  const leg = (f, cl, cb) => { g.line(9 + lx * 0.3, 13 + b, f[0], f[1] - 1.5, cl, 2); g.rect(Math.round(f[0] - 1), Math.round(f[1] - 1), 3, 2, cb); };
  g.line(8 + lx, 9 + b, 8 + lx + p.ba[0], 9 + b + p.ba[1], BO + 2, 1); g.set(8 + lx + p.ba[0], 9 + b + p.ba[1], SK + 2);
  leg(p.bl, LE + 2, BT + 2);
  let px = 7 + lx, py = 8 + b;
  for (let k = 1; k <= 4; k++) {
    const nx = 7 + lx - k * 1.25 * p.sc.len, ny = 8 + b + p.sc.droop * k + Math.sin(p.sc.ph + k * 1.3) * 0.6 * (k / 4);
    g.line(px, py, nx, ny, AC, k < 2 ? 2 : 1); px = nx; py = ny;
  }
  g.rect(6 + lx, 8 + b, 6, 5, BO); g.rect(6 + lx, 12 + b, 6, 1, BT);
  g.rect(6 + lx, 8 + b, 3, 1, AC);
  leg(p.fl, LE, BT);
  const hx = 9.5 + lx, hy = 5 + b;
  g.ellipse(hx, hy, 3.9, 3.6, SK, (dx, dy, x, y) => (dy < -0.25 || dx < -0.42 || (dy < 0.1 && dx < -0.1) ? HA : SK));
  g.set(hx + 3, hy - 2, HA); g.set(hx - 4, hy, HA); g.set(hx - 4, hy + 1, HA);
  if (p.hurt) { g.set(hx + 1, hy - 0.5, EYE); g.set(hx + 2, hy + 0.5, EYE); g.set(hx + 2, hy - 0.5, EYE); g.set(hx + 1, hy + 0.5, EYE); }
  else { g.set(hx + 1.5, hy - 0.5, EYE); g.set(hx + 1.5, hy + 0.5, EYE); }
  g.line(10 + lx, 9 + b, 10 + lx + p.fa[0], 9 + b + p.fa[1], BO, 1); g.set(10 + lx + p.fa[0], 9 + b + p.fa[1], SK);
}
function colorsFor(o, defs) {
  const P = typeof o.palette === 'string' ? PALETTES[o.palette] || {} : o.palette || {};
  return { ...defs, ...P, ...(o.colors || {}) };
}
const GEN = {
  hero(o) {
    const c = colorsFor(o, PALETTES.hero), P = pal([c.skin, c.hair, c.main, c.legs || mix(c.main, INK, 0.5), c.boots || '#6b3d2a', c.accent, { c: INK }]);
    const frames = heroPoses().map((p) => { const g = new Grid(18, 20); drawHero(g, p); return bake(g, P); });
    return { frames, w: 18, h: 20, ax: 9, ay: 19, fps: 12, anims: { idle: [0, 1], run: [2, 3, 4, 5, 6, 7], jump: [8], fall: [9], wall: [10], hurt: [11], walk: [2, 3, 4, 5, 6, 7] }, animFps: { idle: 2.5 } };
  },
  slime(o) {
    const c = colorsFor(o, { main: '#5ad35a', accent: '#ffffff' }), P = pal([c.main, { c: INK }, { c: '#ffffff' }, shade(c.main, 0.25)]);
    const sq = [[6, 4.6], [6.6, 4], [5.6, 5.3], [6.2, 4.4]];
    const frames = sq.map(([rx, ry]) => {
      const g = new Grid(17, 13), cx = 8.5, cy = 12 - ry;
      g.ellipse(cx, cy, rx, ry, 0); g.rect(Math.ceil(cx - rx + 0.6), Math.floor(cy), Math.floor(rx * 2 - 1.2), 12 - Math.floor(cy), 0);
      g.ellipse(cx - 1, cy + 1.5, rx * 0.55, ry * 0.45, 12);
      g.set(cx + 0.5, cy - 0.5, 4); g.set(cx + 0.5, cy + 0.5, 4); g.set(cx + 3, cy - 0.5, 4); g.set(cx + 3, cy + 0.5, 4);
      g.set(cx - rx + 2, cy - ry + 1.8, 8); g.set(cx - rx + 3, cy - ry + 1.2, 8);
      return bake(g, P);
    });
    return { frames, w: 17, h: 13, ax: 8.5, ay: 12, fps: 6, anims: { idle: [0, 1, 2, 3] } };
  },
  bat(o) {
    const c = colorsFor(o, { main: '#6a4a9a', accent: '#ffdd44' }), P = pal([c.main, { c: c.accent }, mix(c.main, '#000', 0.25)]);
    const frames = [-3, 0, 3, 0].map((t) => {
      const g = new Grid(20, 14), cx = 10, cy = 7;
      for (const s of [-1, 1]) g.poly([[cx + s * 1.5, cy - 1], [cx + s * 9, cy - 1 + t], [cx + s * 8, cy + 1.5 + t * 0.6], [cx + s * 6, cy + 0.5 + t * 0.3], [cx + s * 4.5, cy + 2.5], [cx + s * 1.5, cy + 2]], 8);
      g.ellipse(cx, cy + 0.5, 2.8, 3.2, 0); g.set(cx - 2, cy - 3, 0); g.set(cx + 1, cy - 3, 0);
      g.set(cx - 1.5, cy, 4); g.set(cx + 0.5, cy, 4);
      return bake(g, P);
    });
    return { frames, w: 20, h: 14, ax: 10, ay: 7, fps: 10, anims: { idle: [0, 1, 2, 3] } };
  },
  ghost(o) {
    const c = colorsFor(o, { main: '#dfe8ff' }), P = pal([c.main, { c: INK }, mix(c.main, '#7a8ad8', 0.45)]);
    const frames = [0, 1, 2, 3].map((f) => {
      const g = new Grid(16, 18), cx = 8;
      g.ellipse(cx, 7, 5.5, 5.5, 0); g.rect(3, 7, 11, 7, 0);
      for (let x = 3; x < 14; x++) { const k = Math.sin(x * 1.6 + f * 1.57); if (k > 0) g.set(x, 14, 0); if (k > 0.6) g.set(x, 15, 0); }
      g.rect(5, 6, 2, 3, 4); g.rect(9, 6, 2, 3, 4); g.rect(7, 10, 2, 1, 8);
      return bake(g, P);
    });
    return { frames, w: 16, h: 18, ax: 8, ay: 16, fps: 6, anims: { idle: [0, 1, 2, 3] } };
  },
  coin(o) {
    const c = colorsFor(o, { main: '#ffc83a' }), P = pal([c.main, shade(c.main, -0.12), { c: '#fffbe0' }]);
    const frames = [0, 1, 2, 3, 4, 5].map((i) => {
      const g = new Grid(12, 12), rx = Math.max(0.7, 4.6 * Math.abs(Math.cos((i / 6) * PI)));
      g.ellipse(6, 6, rx, 4.8, 0);
      if (rx > 2.2) { g.ellipse(6, 6, rx * 0.55, 2.7, 4); g.rect(6 - 0.5, 4, 1, 4, 0); }
      if (rx > 1.5) g.set(6 - rx * 0.5, 3.5, 8);
      return bake(g, P);
    });
    return { frames, w: 12, h: 12, ax: 6, ay: 6, fps: 10, anims: { idle: [0, 0, 0, 0, 0, 1, 2, 3, 4, 5], spin: [0, 1, 2, 3, 4, 5] } };
  },
  gem(o) {
    const c = colorsFor(o, { main: '#3fc8ff' }), P = pal([c.main, { c: shade(c.main, 0.3) }, { c: shade(c.main, -0.2) }, { c: '#ffffff' }]);
    const g = new Grid(12, 12);
    g.poly([[1.5, 4.5], [4, 1.5], [8, 1.5], [10.5, 4.5], [6, 11]], 0);
    g.poly([[1.5, 4.5], [4, 1.5], [6, 4.5]], 4); g.poly([[6, 4.5], [10.5, 4.5], [6, 11]], 8); g.set(4, 3, 12); g.set(5, 2, 12);
    return { frames: [bake(g, P)], w: 12, h: 12, ax: 6, ay: 6, fps: 1, anims: { idle: [0] } };
  },
  heart(o) {
    const c = colorsFor(o, { main: '#ff4d6a' }), P = pal([c.main, { c: '#ffffff' }]), g = new Grid(13, 12);
    g.ellipse(4, 4.2, 2.8, 2.8, 0); g.ellipse(9, 4.2, 2.8, 2.8, 0); g.poly([[1.3, 5], [11.7, 5], [6.5, 10.6]], 0); g.set(3, 3, 4);
    return { frames: [bake(g, P)], w: 13, h: 12, ax: 6.5, ay: 6, fps: 1, anims: { idle: [0] } };
  },
  key(o) {
    const c = colorsFor(o, { main: '#ffcf3a' }), P = pal([c.main]), g = new Grid(14, 9);
    g.ellipse(4, 4.5, 3, 3, 0); g.set(4, 4, -1); g.rect(6, 4, 7, 2, 0); g.rect(10, 6, 1, 2, 0); g.rect(12, 6, 1, 2, 0);
    return { frames: [bake(g, P)], w: 14, h: 9, ax: 7, ay: 4.5, fps: 1, anims: { idle: [0] } };
  },
  chest(o) {
    const c = colorsFor(o, { main: '#a8643a', accent: '#ffcf3a' }), P = pal([c.main, c.accent, { c: '#1a0f14' }, { c: '#fff2a0' }]);
    const frames = [0, 1].map((open) => {
      const g = new Grid(18, 16);
      g.rect(2, 7, 14, 8, 0); g.rect(2, 10, 14, 1, 4); g.rect(8, 9, 2, 3, 4);
      if (open) { g.rect(2, 2, 14, 3, 0); g.rect(3, 5, 12, 2, 8); g.rect(5, 5, 8, 1, 12); } else { g.rect(2, 3, 14, 4, 0); g.rect(2, 6, 14, 1, 4); }
      g.rect(2, 3 - open, 1, 12, 4); g.rect(15, 3 - open, 1, 12, 4);
      return bake(g, P);
    });
    return { frames, w: 18, h: 16, ax: 9, ay: 15, fps: 1, anims: { closed: [0], open: [1] } };
  },
  flame() {
    const P = pal([{ c: '#ff3d1f' }, { c: '#ff8a1f' }, { c: '#ffd34a' }, { c: '#fff8d0' }]);
    const frames = [0, 1, 2, 3].map((f) => {
      const g = new Grid(9, 14), w = [0, 0.6, -0.5, 0.3][f], h = [0, 1, 0.4, 1.4][f];
      g.ellipse(4.5, 9.5, 3.4, 3.6, 0); g.poly([[1.4, 9], [4.5 + w * 2, 1 - h], [7.6, 9]], 0);
      g.ellipse(4.5, 10, 2.5, 2.6, 4); g.poly([[2.3, 10], [4.5 + w * 1.5, 4 - h], [6.7, 10]], 4);
      g.ellipse(4.5, 10.5, 1.5, 1.8, 8); g.poly([[3.2, 10.5], [4.5 + w, 7 - h * 0.5], [5.8, 10.5]], 8); g.set(4.5, 11, 12);
      return bake(g, P, { outline: false, shading: false });
    });
    return { frames, w: 9, h: 14, ax: 4.5, ay: 13, fps: 12, anims: { idle: [0, 1, 2, 3] } };
  },
  torch() {
    const P = pal(['#7a4a2a', '#5a5a6a']), g = new Grid(8, 12);
    g.rect(3, 2, 2, 9, 0); g.rect(1, 6, 6, 2, 4); g.rect(2, 1, 4, 2, 4);
    return { frames: [bake(g, P)], w: 8, h: 12, ax: 4, ay: 11, fps: 1, anims: { idle: [0] } };
  },
  lantern(o) {
    const c = colorsFor(o, { main: '#2e2a3a', accent: '#ffe08a' }), P = pal([c.main, { c: c.accent }, { c: '#fffbe8' }]), g = new Grid(12, 30);
    g.rect(5, 8, 2, 20, 0); g.rect(3, 27, 6, 2, 0); g.rect(4, 26, 4, 1, 0);
    g.rect(2, 1, 8, 2, 0); g.rect(3, 3, 6, 5, 4); g.rect(3, 8, 6, 1, 0); g.rect(5, 3, 2, 5, 0); g.rect(3, 4, 1, 3, 8); g.set(6, 0, 0);
    return { frames: [bake(g, P)], w: 12, h: 30, ax: 6, ay: 29, fps: 1, anims: { idle: [0] }, light: [0, -23] };
  },
  flag(o) {
    const c = colorsFor(o, { main: '#ff4f5e', accent: '#d8d8e8' }), P = pal([c.accent, c.main]);
    const frames = [0, 1, 2].map((f) => {
      const g = new Grid(18, 30); g.rect(2, 2, 2, 27, 0); g.ellipse(3, 2, 1.6, 1.6, 0);
      for (let x = 0; x < 11; x++) { const y = Math.sin(x * 0.7 - f * 2.1) * 1.2 * (x / 10); g.rect(4 + x, 4 + y, 1, 7, 4); }
      return bake(g, P);
    });
    return { frames, w: 18, h: 30, ax: 3, ay: 29, fps: 6, anims: { idle: [0, 1, 2] } };
  },
  spikes() {
    const P = pal(['#b8c0d8']), g = new Grid(16, 9);
    for (let i = 0; i < 3; i++) g.poly([[1 + i * 5, 8.5], [3.5 + i * 5, 1], [6 + i * 5, 8.5]], 0);
    return { frames: [bake(g, P)], w: 16, h: 9, ax: 8, ay: 8.5, fps: 1, anims: { idle: [0] } };
  },
  tree(o) {
    const c = colorsFor(o, { main: '#4fae4a', accent: '#7a4e36' }), r = createRng(o.seed ?? 3), P = pal([c.main, c.accent]), W = 36, H = 48, g = new Grid(W, H);
    g.line(18, 46, 18, 26, 4, 4); g.line(18, 33, 12, 25, 4, 2); g.line(18, 30, 25, 23, 4, 2); g.rect(15, 45, 7, 1, 4); g.set(14, 46, 4); g.set(22, 46, 4);
    const blobs = [[18, 14, 10], [10, 21, 7.5], [26, 20, 8], [14, 9, 6.5], [23, 10, 6.5], [18, 23, 7]].map(([x, y, rr]) => [x + r.float(-1, 1), y + r.float(-1, 1), rr * r.float(0.92, 1.08)]);
    for (const [bx, by, br] of blobs) g.ellipse(bx, by, br, br * 0.92, 0, (dx, dy, x, y) => {
      const l = -dx * 0.55 - dy * 0.8 + (hash2(x, y, 7) - 0.5) * 0.35;
      return l > 0.45 ? 1 : l < -0.35 ? 2 : 0;
    });
    return { frames: [bake(g, P, { shading: false })], w: W, h: H, ax: 18, ay: 47, fps: 1, anims: { idle: [0] } };
  },
  pine(o) {
    const c = colorsFor(o, { main: '#2f8a5a', accent: '#6a4030' }), P = pal([c.main, c.accent]), g = new Grid(26, 44);
    g.rect(12, 34, 3, 9, 4);
    for (let t = 0; t < 4; t++) { const y = 6 + t * 8, w = 6 + t * 2.6; g.poly([[13 - w, y + 10], [13, y - 4], [13 + w, y + 10]], 0); }
    for (let y = 0; y < 44; y++) for (let x = 0; x < 26; x++) { const v = g.get(x, y); if (v === 0 && x < 12 && hash2(x, y, 3) < 0.55) g.set(x, y, 1); if (v === 0 && x > 14) g.set(x, y, 2); }
    return { frames: [bake(g, P, { shading: false })], w: 26, h: 44, ax: 13, ay: 43, fps: 1, anims: { idle: [0] } };
  },
  bush(o) {
    const c = colorsFor(o, { main: '#4caf50' }), P = pal([c.main, { c: '#ff6b8a' }]), g = new Grid(24, 14);
    for (const [x, y, rr] of [[7, 8, 5], [16, 8, 5.5], [11.5, 5.5, 5]]) g.ellipse(x, y, rr, rr * 0.85, 0, (dx, dy) => (-dx * 0.5 - dy * 0.8 > 0.4 ? 1 : dy > 0.5 ? 2 : 0));
    g.rect(2, 12, 20, 1, 2); if (o.flowers !== false) { g.set(8, 5, 4); g.set(15, 6, 4); g.set(12, 3, 4); }
    return { frames: [bake(g, P, { shading: false })], w: 24, h: 14, ax: 12, ay: 13, fps: 1, anims: { idle: [0] } };
  },
  rock(o) {
    const c = colorsFor(o, { main: '#8a8aa0' }), P = pal([c.main, { c: '#5a9a4a' }]), g = new Grid(14, 9);
    g.ellipse(7, 6, 6, 4, 0, (dx, dy) => (-dx * 0.5 - dy > 0.5 ? 1 : dy > 0.4 || dx > 0.6 ? 2 : 0)); g.rect(2, 8, 10, 1, 0); g.rect(4, 2, 3, 1, 4);
    return { frames: [bake(g, P, { shading: false })], w: 14, h: 9, ax: 7, ay: 8.5, fps: 1, anims: { idle: [0] } };
  },
  grass(o) {
    const c = colorsFor(o, { main: '#6cc24a' }), P = pal([c.main]);
    const frames = [0, 1, 2].map((f) => { const g = new Grid(10, 8); [[2, 3, -1], [4, 1, 0], [6, 2, 1], [8, 4, 1.5]].forEach(([x, y, l]) => g.line(x, 7, x + l + (f - 1) * 0.6, y, 0, 1)); return bake(g, P, { outline: false }); });
    return { frames, w: 10, h: 8, ax: 5, ay: 7.5, fps: 3, anims: { idle: [0, 1, 2, 1] } };
  },
  flower(o) {
    const c = colorsFor(o, { main: '#ff7ac8', accent: '#ffe14a' }), P = pal(['#4caf50', c.main, { c: c.accent }]), g = new Grid(8, 10);
    g.line(4, 9, 4, 4, 0, 1); g.set(5, 7, 0); g.set(3, 2, 4); g.set(5, 2, 4); g.set(3, 4, 4); g.set(5, 4, 4); g.set(4, 3, 8);
    return { frames: [bake(g, P)], w: 8, h: 10, ax: 4, ay: 9.5, fps: 1, anims: { idle: [0] } };
  },
  mushroom(o) {
    const c = colorsFor(o, { main: '#e8443a' }), P = pal([c.main, '#f0e0c8', { c: '#ffffff' }]), g = new Grid(12, 11);
    g.rect(4, 5, 4, 5, 4); g.ellipse(6, 4.5, 5, 3.5, 0); g.rect(1, 5, 10, 1, 0); g.set(4, 3, 8); g.set(7, 2, 8); g.set(8, 4, 8);
    return { frames: [bake(g, P)], w: 12, h: 11, ax: 6, ay: 10.5, fps: 1, anims: { idle: [0] } };
  },
  cloud(o) {
    const c = colorsFor(o, { main: '#ffffff' }), P = pal([c.main, mix(c.main, '#9a9ac8', 0.35)]), g = new Grid(48, 20), r = createRng(o.seed ?? 5);
    for (let i = 0; i < 6; i++) { const x = 8 + i * 6.5 + r.float(-2, 2), y = 12 - r.float(0, 5), rr = r.float(4, 7.5); g.ellipse(x, y, rr, rr * 0.85, 0); }
    g.rect(6, 12, 36, 5, 0);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 48; x++) if (g.get(x, y) === 0 && y >= 15) g.set(x, y, 4);
    return { frames: [bake(g, P, { outline: false })], w: 48, h: 20, ax: 24, ay: 17, fps: 1, anims: { idle: [0] } };
  },
};

// ---------------------------------------------------------------- sprite generators (vector: smooth, glossy)
function vec(w, h, frames, R, draw) {
  const out = [];
  for (let f = 0; f < frames; f++) { const c = makeCanvas(w * R, h * R), x = c.getContext('2d'); x.scale(R, R); x.lineJoin = 'round'; x.lineCap = 'round'; draw(x, f); out.push(c); }
  return out;
}
function grad(x, y0, y1, a, b) { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; }
const VEC = {
  hero(o) {
    const c = colorsFor(o, PALETTES.hero), poses = heroPoses();
    const frames = vec(20, 22, poses.length, 6, (x, f) => {
      const p = poses[f], b = p.bob, ol = mix(c.main, INK, 0.8);
      x.translate(1, 1); x.strokeStyle = ol; x.lineWidth = 1;
      const foot = (q, col) => { x.fillStyle = col; x.beginPath(); x.ellipse(q[0], q[1] - 0.8, 1.9, 1.1, 0, 0, TAU); x.fill(); x.stroke(); };
      foot(p.bl, shade(c.boots, -0.15));
      x.strokeStyle = c.accent; x.lineWidth = 1.8; x.beginPath(); x.moveTo(7, 8.5 + b);
      x.quadraticCurveTo(7 - 2.5 * p.sc.len, 8.5 + b + p.sc.droop * 2 + Math.sin(p.sc.ph) * 0.7, 7 - 5 * p.sc.len, 8.5 + b + p.sc.droop * 4); x.stroke();
      x.strokeStyle = ol; x.lineWidth = 1;
      x.fillStyle = grad(x, 2 + b, 15 + b, shade(c.main, 0.12), shade(c.main, -0.12));
      x.beginPath(); x.roundRect(4.2, 1.6 + b, 10, 12.6, 4.8); x.fill(); x.stroke();
      x.fillStyle = grad(x, 2 + b, 9 + b, shade(c.skin, 0.06), c.skin); x.beginPath(); x.roundRect(6.2, 3 + b, 7.6, 5.8, 2.6); x.fill();
      x.fillStyle = c.hair; x.beginPath(); x.ellipse(9.2, 2.6 + b, 5, 2.2, 0, PI, TAU); x.fill();
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(11.3, 5.8 + b, 1.3, 1.6, 0, 0, TAU); x.fill();
      x.fillStyle = INK; x.beginPath(); x.ellipse(11.8, p.hurt ? 6.2 + b : 5.9 + b, 0.75, p.hurt ? 0.3 : 1, 0, 0, TAU); x.fill();
      x.fillStyle = c.accent; x.fillRect(4.6, 10.5 + b, 9.2, 1.4);
      foot(p.fl, c.boots);
      x.fillStyle = 'rgba(255,255,255,0.45)'; x.beginPath(); x.ellipse(6.6, 4.4 + b, 0.8, 1.6, 0.3, 0, TAU); x.fill();
      x.fillStyle = c.main; x.beginPath(); x.ellipse(10 + p.fa[0] * 0.8, 10 + b + p.fa[1] * 0.6, 1.3, 1.3, 0, 0, TAU); x.fill(); x.stroke();
    });
    return { frames, w: 20, h: 22, ax: 10, ay: 20, fps: 12, smooth: true, anims: { idle: [0, 1], run: [2, 3, 4, 5, 6, 7], jump: [8], fall: [9], wall: [10], hurt: [11], walk: [2, 3, 4, 5, 6, 7] }, animFps: { idle: 2.5 } };
  },
  slime(o) {
    const c = colorsFor(o, { main: '#5ad35a' }), sq = [[7, 5], [7.6, 4.4], [6.4, 5.8], [7.2, 4.8]];
    const frames = vec(18, 14, 4, 6, (x, f) => {
      const [rx, ry] = sq[f], cx = 9, by = 13;
      x.fillStyle = grad(x, by - ry * 2, by, shade(c.main, 0.15), shade(c.main, -0.18)); x.strokeStyle = mix(c.main, INK, 0.8); x.lineWidth = 1;
      x.beginPath(); x.moveTo(cx - rx, by); x.bezierCurveTo(cx - rx, by - ry * 2.2, cx + rx, by - ry * 2.2, cx + rx, by); x.closePath(); x.fill(); x.stroke();
      x.fillStyle = INK; for (const e of [0.4, 3]) { x.beginPath(); x.ellipse(cx + e, by - ry * 0.9, 0.8, 1.2, 0, 0, TAU); x.fill(); }
      x.fillStyle = 'rgba(255,255,255,0.75)'; x.beginPath(); x.ellipse(cx - rx * 0.5, by - ry * 1.3, 1.2, 0.8, -0.5, 0, TAU); x.fill();
    });
    return { frames, w: 18, h: 14, ax: 9, ay: 13, fps: 6, smooth: true, anims: { idle: [0, 1, 2, 3] } };
  },
  coin(o) {
    const c = colorsFor(o, { main: '#ffc83a' });
    const frames = vec(12, 12, 8, 6, (x, f) => {
      const k = Math.max(0.12, Math.abs(Math.cos((f / 8) * PI)));
      x.translate(6, 6); x.scale(k, 1);
      x.fillStyle = grad(x, -5, 5, shade(c.main, 0.2), shade(c.main, -0.2)); x.strokeStyle = mix(c.main, INK, 0.7); x.lineWidth = 0.8 / k;
      x.beginPath(); x.arc(0, 0, 5, 0, TAU); x.fill(); x.stroke();
      x.strokeStyle = shade(c.main, -0.2); x.beginPath(); x.arc(0, 0, 3.3, 0, TAU); x.stroke();
      x.fillStyle = 'rgba(255,255,255,0.8)'; x.beginPath(); x.ellipse(-1.6, -2, 0.8, 1.4, -0.5, 0, TAU); x.fill();
    });
    return { frames, w: 12, h: 12, ax: 6, ay: 6, fps: 12, smooth: true, anims: { idle: [0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7], spin: [0, 1, 2, 3, 4, 5, 6, 7] } };
  },
  gem(o) {
    const c = colorsFor(o, { main: '#3fc8ff' });
    const frames = vec(12, 12, 1, 6, (x) => {
      x.strokeStyle = mix(c.main, INK, 0.75); x.lineWidth = 0.8;
      const pts = [[1.5, 4.5], [4, 1.5], [8, 1.5], [10.5, 4.5], [6, 11]];
      x.fillStyle = c.main; x.beginPath(); pts.forEach((p) => x.lineTo(p[0], p[1])); x.closePath(); x.fill();
      x.fillStyle = shade(c.main, 0.3); x.beginPath(); x.moveTo(1.5, 4.5); x.lineTo(4, 1.5); x.lineTo(6, 4.5); x.fill();
      x.fillStyle = shade(c.main, -0.2); x.beginPath(); x.moveTo(6, 4.5); x.lineTo(10.5, 4.5); x.lineTo(6, 11); x.fill();
      x.beginPath(); pts.forEach((p) => x.lineTo(p[0], p[1])); x.closePath(); x.stroke();
      x.fillStyle = '#fff'; x.beginPath(); x.arc(4.2, 3, 0.7, 0, TAU); x.fill();
    });
    return { frames, w: 12, h: 12, ax: 6, ay: 6, fps: 1, smooth: true, anims: { idle: [0] } };
  },
  heart(o) {
    const c = colorsFor(o, { main: '#ff4d6a' });
    const frames = vec(13, 12, 1, 6, (x) => {
      x.fillStyle = grad(x, 1, 11, shade(c.main, 0.15), shade(c.main, -0.15)); x.strokeStyle = mix(c.main, INK, 0.75); x.lineWidth = 0.8;
      x.beginPath(); x.moveTo(6.5, 11); x.bezierCurveTo(-1, 5.5, 2.5, -1, 6.5, 3); x.bezierCurveTo(10.5, -1, 14, 5.5, 6.5, 11); x.fill(); x.stroke();
      x.fillStyle = 'rgba(255,255,255,0.7)'; x.beginPath(); x.ellipse(4, 4, 0.9, 1.4, -0.6, 0, TAU); x.fill();
    });
    return { frames, w: 13, h: 12, ax: 6.5, ay: 6, fps: 1, smooth: true, anims: { idle: [0] } };
  },
  tree(o) {
    const c = colorsFor(o, { main: '#4fae4a', accent: '#7a4e36' }), r = createRng(o.seed ?? 3);
    const frames = vec(36, 48, 1, 4, (x) => {
      x.fillStyle = grad(x, 24, 48, c.accent, shade(c.accent, -0.2)); x.beginPath(); x.moveTo(15.5, 47); x.lineTo(17, 22); x.lineTo(19, 22); x.lineTo(20.5, 47); x.fill();
      const blobs = [[18, 15, 10], [10, 22, 7.5], [26, 21, 8], [14, 10, 6.5], [23, 10, 6.5]];
      for (const pass of [0, 1]) for (const [bx, by, br] of blobs) {
        const g = x.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.1, bx, by, br * 1.05);
        g.addColorStop(0, shade(c.main, 0.18)); g.addColorStop(0.6, c.main); g.addColorStop(1, shade(c.main, -0.2));
        x.fillStyle = pass ? g : mix(c.main, INK, 0.75); x.beginPath(); x.arc(bx + r.float(-0.2, 0.2), by, pass ? br : br + 0.8, 0, TAU); x.fill();
      }
    });
    return { frames, w: 36, h: 48, ax: 18, ay: 47, fps: 1, smooth: true, anims: { idle: [0] } };
  },
  cloud(o) {
    const c = colorsFor(o, { main: '#ffffff' });
    const frames = vec(48, 20, 1, 4, (x) => {
      x.fillStyle = grad(x, 2, 18, c.main, mix(c.main, '#a8a8d8', 0.35));
      x.beginPath(); for (const [bx, by, br] of [[12, 12, 6], [20, 9, 7.5], [29, 8, 8], [37, 12, 6]]) { x.moveTo(bx + br, by); x.arc(bx, by, br, 0, TAU); } x.rect(10, 11, 28, 6.5); x.fill();
    });
    return { frames, w: 48, h: 20, ax: 24, ay: 17, fps: 1, smooth: true, anims: { idle: [0] } };
  },
};

const spriteCache = new Map();
export function makeSprite(kind, o = {}) {
  const key = kind + JSON.stringify(o);
  let s = spriteCache.get(key); if (s) return s;
  const style = o.style || 'pixel', gen = (style === 'vector' && VEC[kind]) || GEN[kind];
  if (!gen) throw new Error(`makeSprite: unknown kind "${kind}" (${Object.keys(GEN).join(', ')})`);
  s = { smooth: false, ...gen(o), kind }; s.anims = s.anims || { idle: [0] };
  spriteCache.set(key, s); return s;
}
export const SPRITE_KINDS = Object.keys(GEN);
function whiteFrames(s) {
  if (s._white) return s._white;
  return (s._white = s.frames.map((f) => { const c = makeCanvas(f.width, f.height), x = c.getContext('2d'); x.drawImage(f, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return c; }));
}
export function drawSprite(ctx, s, x, y, o = {}) {
  let f = o.frame || 0;
  if (o.anim) { const a = s.anims[o.anim] || s.anims.idle || [0], fps = o.fps || (s.animFps && s.animFps[o.anim]) || s.fps; f = a[Math.floor((o.time || 0) * fps) % a.length]; }
  const img = s.frames[clamp(f | 0, 0, s.frames.length - 1)];
  const sx = (o.flip ? -1 : 1) * (o.sx ?? 1), sy = o.sy ?? 1;
  ctx.save(); ctx.translate(x, y); if (o.rot) ctx.rotate(o.rot); if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
  if (o.alpha != null) ctx.globalAlpha *= o.alpha;
  ctx.imageSmoothingEnabled = !!s.smooth;
  ctx.drawImage(img, -s.ax, -s.ay, s.w, s.h);
  if (o.flash > 0) { ctx.globalAlpha *= clamp(o.flash, 0, 1); ctx.drawImage(whiteFrames(s)[clamp(f | 0, 0, s.frames.length - 1)], -s.ax, -s.ay, s.w, s.h); }
  ctx.restore();
}

// ---------------------------------------------------------------- camera
export function createCamera(game, o = {}) {
  const cam = { x: o.x || 0, y: o.y || 0, px: o.x || 0, py: o.y || 0, zoom: o.zoom || 2, fitHeight: o.fitHeight || 0, pixelPerfect: o.pixelPerfect ?? true,
    target: o.follow || null, deadzone: o.deadzone || { w: 24, h: 32 }, smooth: o.smooth ?? 7, lookahead: o.lookahead || 0, bounds: o.bounds || null,
    maxShake: o.maxShake ?? 8, trauma: 0, look: 0, flashA: 0, flashT: 0, flashC: '#fff', view: { l: 0, t: 0, r: 0, b: 0, w: 0, h: 0 }, scale: 1, tx: 0, ty: 0 };
  cam.effZoom = () => { let z = cam.fitHeight ? game.height / cam.fitHeight : cam.zoom; if (cam.pixelPerfect) z = Math.max(1, Math.round(z * game.dpr)) / game.dpr; return z; };
  const clampB = () => {
    if (!cam.bounds) return; const z = cam.effZoom(), hw = game.width / z / 2, hh = game.height / z / 2, B = cam.bounds;
    cam.x = B.w < hw * 2 ? B.x + B.w / 2 : clamp(cam.x, B.x + hw, B.x + B.w - hw);
    cam.y = B.h < hh * 2 ? B.y + B.h / 2 : clamp(cam.y, B.y + hh, B.y + B.h - hh);
  };
  cam.follow = (t, snap = true) => { cam.target = t; if (t && snap) { cam.x = cam.px = t.x; cam.y = cam.py = t.y; clampB(); cam.px = cam.x; cam.py = cam.y; } };
  cam.update = (dt) => {
    cam.px = cam.x; cam.py = cam.y;
    const t = cam.target;
    if (t) {
      if (cam.lookahead && Math.abs(t.vx || 0) > 5) cam.look = damp(cam.look, Math.sign(t.vx) * cam.lookahead, 2.5, dt);
      const tx = t.x + cam.look, ty = t.y, dz = cam.deadzone;
      let gx = cam.x, gy = cam.y;
      if (tx > cam.x + dz.w / 2) gx = tx - dz.w / 2; else if (tx < cam.x - dz.w / 2) gx = tx + dz.w / 2;
      if (ty > cam.y + dz.h / 2) gy = ty - dz.h / 2; else if (ty < cam.y - dz.h / 2) gy = ty + dz.h / 2;
      cam.x = damp(cam.x, gx, cam.smooth, dt); cam.y = damp(cam.y, gy, cam.smooth, dt);
    }
    clampB();
    cam.trauma = Math.max(0, cam.trauma - dt * 1.6);
  };
  cam.shake = (a = 0.4) => { cam.trauma = Math.min(1, cam.trauma + a); };
  cam.flash = (color = '#fff', t = 0.12) => { cam.flashC = color; cam.flashA = 1; cam.flashT = t; cam.flash0 = performance.now(); };  // fades in real time, even while paused
  cam.begin = (ctx, f = 1) => {
    const z = cam.effZoom(), s = z * game.dpr, a = game.alpha ?? 1;
    let cx = lerp(cam.px, cam.x, a), cy = lerp(cam.py, cam.y, a);
    const sh = cam.maxShake * cam.trauma * cam.trauma, tt = (game.time || 0) * 28;
    cx += sh * (noise2(tt, 3.7) * 2 - 1); cy += sh * (noise2(tt, 9.1) * 2 - 1);
    const w = game.width / z, h = game.height / z;
    if (f === 1) { const v = cam.view; v.w = w; v.h = h; v.l = cx - w / 2; v.t = cy - h / 2; v.r = v.l + w; v.b = v.t + h; }
    cam.scale = s; cam.tx = Math.round((game.width * game.dpr) / 2 - cx * f * s); cam.ty = Math.round((game.height * game.dpr) / 2 - cy * f * s);
    ctx.setTransform(s, 0, 0, s, cam.tx, cam.ty); ctx.imageSmoothingEnabled = false;
  };
  cam.end = (ctx) => {
    ctx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0);
    if (cam.flashA > 0) cam.flashA = Math.max(0, 1 - (performance.now() - cam.flash0) / 1000 / cam.flashT);
    if (cam.flashA > 0) { ctx.save(); ctx.globalAlpha = cam.flashA * 0.8; ctx.fillStyle = cam.flashC; ctx.fillRect(0, 0, game.width, game.height); ctx.restore(); }
  };
  cam.toScreen = (wx, wy) => ({ x: (wx * cam.scale + cam.tx) / game.dpr, y: (wy * cam.scale + cam.ty) / game.dpr });
  cam.toWorld = (sx, sy) => ({ x: (sx * game.dpr - cam.tx) / cam.scale, y: (sy * game.dpr - cam.ty) / cam.scale });
  if (cam.target) cam.follow(cam.target);
  return cam;
}

// ---------------------------------------------------------------- tilemap
const THEMES = {
  grass: { kind: 'side', dirt: '#8a5236', deep: '#3a1e2c', top: '#5cbf4a', topLight: '#b4ec5e', topDark: '#2f8a4a', stone: '#a29aa8', back: '#3b2433', plank: '#b0703c', ink: '#22101c' },
  cave: { kind: 'side', dirt: '#55557a', deep: '#201c36', top: '#3fae8e', topLight: '#8af0c0', topDark: '#287068', stone: '#8a8cab', back: '#262140', plank: '#86603f', ink: '#110d20', drip: true },
  snow: { kind: 'side', dirt: '#5e6ea4', deep: '#232a5c', top: '#e4f2ff', topLight: '#ffffff', topDark: '#a2bce6', stone: '#a4b0d0', back: '#2a3058', plank: '#8a6a50', ink: '#141a3a' },
  desert: { kind: 'side', dirt: '#d08a4a', deep: '#6a2e2a', top: '#f0c870', topLight: '#fff0a8', topDark: '#c08a40', stone: '#b87a5a', back: '#5a2e2e', plank: '#8a5a3a', ink: '#2a1214' },
  dungeon: { kind: 'top', floor: '#4b4459', floor2: '#544b62', mortar: '#2f2839', top: '#29243a', topLight: '#5a5078', face: '#8c7b98', faceDark: '#4a3d5c', brick: '#3a2e48', ink: '#100b19', moss: '#5a7a4a' },
  overworld: { kind: 'top', grass: '#5ca84c', grass2: '#4f9a44', grassLight: '#8ccf5e', sand: '#e6cf8f', water: '#3b7fd6', waterLight: '#86c4f6', rock: '#8a7f78', rockTop: '#a89e94', face: '#6e625c', faceDark: '#4c423e', ink: '#1a1420', tree: '#3f8f46', trunk: '#6a4630' },
};
export function createTilemap(o = {}) {
  const cols = o.cols || 64, rows = o.rows || 32, T = o.tile || 16, seed = o.seed ?? 1;
  const th = typeof o.theme === 'object' ? { ...THEMES[o.theme.base || 'grass'], ...o.theme } : { ...THEMES[o.theme || 'grass'] };
  const data = new Uint8Array(cols * rows), back = new Uint8Array(cols * rows), walls = o.walls ?? true;
  const CH = 16, chunks = new Map();
  const map = { cols, rows, tile: T, data, back, theme: th, seed, version: 0, bounds: { x: 0, y: 0, w: cols * T, h: rows * T } };
  map.get = (x, y) => (x < 0 || x >= cols ? (walls ? TILE.SOLID : TILE.EMPTY) : y < 0 || y >= rows ? (th.kind === 'top' ? TILE.SOLID : TILE.EMPTY) : data[y * cols + x]);
  map.isSolid = (x, y) => { const v = map.get(x, y); return v === TILE.SOLID || v === TILE.WATER || v === TILE.TREE; };
  map.isWall = (x, y) => map.get(x, y) === TILE.SOLID;
  const dirty = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = `${Math.floor((x + dx) / CH)},${Math.floor((y + dy * 4) / CH)}`; const c = chunks.get(k); if (c) c.dirty = true; } };
  map.set = (x, y, v) => { if (x < 0 || y < 0 || x >= cols || y >= rows) return; data[y * cols + x] = v; map.version++; dirty(x, y); };
  map.fill = (x, y, w, h, v) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < cols && j < rows) data[j * cols + i] = v; map.version++; chunks.clear(); };
  map.fromStrings = (lines, legend = { '#': TILE.SOLID, '=': TILE.ONEWAY, '^': TILE.HAZARD, '~': TILE.WATER }) => { lines.forEach((l, y) => [...l].forEach((ch, x) => { if (x < cols && y < rows) data[y * cols + x] = legend[ch] ?? 0; })); map.version++; chunks.clear(); return map; };
  map.tileAt = (wx, wy) => map.get(Math.floor(wx / T), Math.floor(wy / T));
  map.invalidate = () => { map.version++; chunks.clear(); };

  // merged boundary edges of SOLID tiles, normal pointing into the open side (for light shadows)
  let edgeV = -1, edgeList = [];
  map.edges = () => {
    if (edgeV === map.version) return edgeList;
    edgeV = map.version; edgeList = [];
    const W = (x, y) => map.isWall(x, y);
    for (let y = 0; y <= rows; y++) for (const up of [true, false]) {
      let run = -1;
      for (let x = 0; x <= cols; x++) {
        const e = x < cols && (up ? W(x, y) && y > 0 && !W(x, y - 1) : y < rows && W(x, y) && !W(x, y + 1));
        if (e && run < 0) run = x;
        if (!e && run >= 0) { const yy = (up ? y : y + 1) * T; edgeList.push({ x1: run * T, y1: yy, x2: x * T, y2: yy, nx: 0, ny: up ? -1 : 1 }); run = -1; }
      }
    }
    for (let x = 0; x <= cols; x++) for (const left of [true, false]) {
      let run = -1;
      for (let y = 0; y <= rows; y++) {
        const e = y < rows && x < cols && (left ? W(x, y) && x > 0 && !W(x - 1, y) : W(x, y) && x < cols - 1 && !W(x + 1, y));
        if (e && run < 0) run = y;
        if (!e && run >= 0) { const xx = (left ? x : x + 1) * T; edgeList.push({ x1: xx, y1: run * T, x2: xx, y2: y * T, nx: left ? -1 : 1, ny: 0 }); run = -1; }
      }
    }
    return edgeList;
  };

  function buildChunk(cx, cy) {
    let ch = chunks.get(`${cx},${cy}`);
    if (!ch) { ch = { canvas: makeCanvas(CH * T, CH * T + T), dirty: true }; chunks.set(`${cx},${cy}`, ch); }
    if (!ch.dirty) return ch;
    const c = ch.canvas.getContext('2d'); c.clearRect(0, 0, ch.canvas.width, ch.canvas.height); c.imageSmoothingEnabled = false;
    const paint = th.kind === 'top' ? (o.theme === 'overworld' || th.grass ? paintOver : paintTop) : paintSide;
    for (let pass = 0; pass < 2; pass++) for (let ty = cy * CH; ty < cy * CH + CH; ty++) for (let tx = cx * CH; tx < cx * CH + CH; tx++) {
      if (tx >= cols || ty >= rows) continue;
      paint(c, map, tx, ty, (tx - cx * CH) * T, (ty - cy * CH) * T + T, th, pass);
    }
    ch.dirty = false; return ch;
  }
  map.draw = (ctx, cam) => {
    const v = cam.view, x0 = Math.max(0, Math.floor(v.l / (CH * T))), x1 = Math.min(Math.ceil(cols / CH) - 1, Math.floor(v.r / (CH * T)));
    const y0 = Math.max(0, Math.floor((v.t - T) / (CH * T))), y1 = Math.min(Math.ceil(rows / CH) - 1, Math.floor(v.b / (CH * T)));
    const sm = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) { const ch = buildChunk(cx, cy); ctx.drawImage(ch.canvas, cx * CH * T, cy * CH * T - T); }
    ctx.imageSmoothingEnabled = sm;
  };
  return map;
}

// tile painters: (ctx, map, tx, ty, X, Y, theme, pass) - pass 0 = base, pass 1 = overhangs (grass blades, drips) drawn above neighbours
const R = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
const shadeCache = new Map();
const sh = (col, a) => { const k = col + a; let v = shadeCache.get(k); if (!v) { v = a === 0 ? col : shade(col, a); shadeCache.set(k, v); } return v; };
const mx = (a, b, t) => { const k = a + b + t; let v = shadeCache.get(k); if (!v) { v = mix(a, b, t); shadeCache.set(k, v); } return v; };
function paintSide(c, m, tx, ty, X, Y, th, pass) {
  const T = m.tile, v = m.get(tx, ty), W = (x, y) => m.isWall(x, y), h = (k) => hash2(tx, ty, m.seed * 131 + k);
  if (pass === 1) {
    if (v === TILE.SOLID && !W(tx, ty - 1)) {   // grass blades poking above the tile, outlined
      for (let x = 0; x < T; x++) {
        const k = hash2(tx * T + x, 7, m.seed);
        if (k > 0.55) { R(c, X + x, Y - 1, 1, 1, th.top); R(c, X + x, Y - 2, 1, 1, th.ink); }
        if (k > 0.86) { R(c, X + x, Y - 2, 1, 1, th.topLight); R(c, X + x, Y - 3, 1, 1, th.ink); }
        if (k <= 0.55) R(c, X + x, Y - 1, 1, 1, th.ink);
      }
    }
    if (v === TILE.SOLID && !W(tx, ty + 1) && ty + 1 < m.rows) {
      if (th.drip && h(40) < 0.4) { const x = 3 + Math.floor(h(41) * (T - 6)), l = 3 + Math.floor(h(42) * 5); for (let i = 0; i < l; i++) { const w = Math.max(1, Math.round((1 - i / l) * 3)); R(c, X + x - (w >> 1), Y + T + i, w, 1, i === l - 1 ? th.ink : sh(th.dirt, -0.12)); } }
      else if (!th.drip && h(43) < 0.45) { const x = 2 + Math.floor(h(44) * (T - 4)), l = 2 + Math.floor(h(45) * 4); R(c, X + x, Y + T, 1, l, sh(th.deep, 0.05)); R(c, X + x, Y + T + l, 1, 1, th.ink); }
    }
    return;
  }
  if (m.back[ty * m.cols + tx] && v !== TILE.SOLID) {
    R(c, X, Y, T, T, th.back);
    for (let k = 0; k < 5; k++) R(c, X + Math.floor(h(60 + k) * T), Y + Math.floor(h(70 + k) * T), 2, 1, sh(th.back, h(80 + k) > 0.5 ? 0.04 : -0.05));
    if (W(tx, ty - 1)) for (let i = 0; i < 5; i++) R(c, X, Y + i, T, 1, `rgba(0,0,0,${0.35 * (1 - i / 5)})`);
  }
  if (v === TILE.SOLID) {
    let depth = 0; while (depth < 5 && W(tx, ty - 1 - depth)) depth++;
    const base = mx(th.dirt, th.deep, Math.min(1, depth / 5) * 0.85), up = W(tx, ty - 1), dn = W(tx, ty + 1), lf = W(tx - 1, ty), rt = W(tx + 1, ty);
    R(c, X, Y, T, T, base);
    for (let k = 0; k < 9; k++) { const l = h(k) > 0.5; R(c, X + Math.floor(h(k + 10) * T), Y + Math.floor(h(k + 20) * T), h(k + 30) > 0.6 ? 2 : 1, 1, sh(base, l ? 0.06 : -0.07)); }
    if (h(50) < 0.22) { const sx = 2 + Math.floor(h(51) * (T - 7)), sy = 5 + Math.floor(h(52) * (T - 9)), s = mx(th.stone, base, 0.35 + Math.min(0.5, depth * 0.12));
      R(c, X + sx, Y + sy, 4, 3, s); R(c, X + sx + 1, Y + sy - 1, 2, 1, s); R(c, X + sx, Y + sy, 2, 1, sh(s, 0.12)); R(c, X + sx, Y + sy + 3, 4, 1, sh(base, -0.12)); }
    if (!up) {
      for (let x = 0; x < T; x++) {
        const gh = 4 + Math.floor(hash2(tx * T + x, 3, m.seed) * 2.6) + (x % 5 === 0 ? 1 : 0);
        R(c, X + x, Y, 1, gh, th.top); R(c, X + x, Y, 1, 1, th.topLight); R(c, X + x, Y + gh - 1, 1, 1, th.topDark); R(c, X + x, Y + gh, 1, 1, sh(base, -0.12));
        if (hash2(tx * T + x, 5, m.seed) > 0.8) R(c, X + x, Y + 1, 1, 1, th.topLight);
      }
    } else if (depth < 2) for (let x = 0; x < T; x++) if (hash2(tx * T + x, 9, m.seed) > 0.75) R(c, X + x, Y, 1, 1, sh(base, 0.05));
    if (!lf) { R(c, X, Y, 1, T, th.ink); R(c, X + 1, Y + (up ? 0 : 5), 1, T - (up ? 0 : 5), sh(base, 0.07)); }
    if (!rt) { R(c, X + T - 1, Y, 1, T, th.ink); R(c, X + T - 2, Y + (up ? 0 : 5), 1, T - (up ? 0 : 5), sh(base, -0.1)); }
    if (!dn) { R(c, X, Y + T - 3, T, 2, sh(base, -0.12)); R(c, X, Y + T - 1, T, 1, th.ink); }
    if (!up && !lf) { c.clearRect(X, Y, 1, 1); R(c, X + 1, Y, 1, 1, th.ink); }
    if (!up && !rt) { c.clearRect(X + T - 1, Y, 1, 1); R(c, X + T - 2, Y, 1, 1, th.ink); }
    if (!dn && !lf) c.clearRect(X, Y + T - 1, 1, 1);
    if (!dn && !rt) c.clearRect(X + T - 1, Y + T - 1, 1, 1);
  } else if (v === TILE.ONEWAY) {
    const p = th.plank;
    R(c, X, Y, T, 5, th.ink); R(c, X, Y + 1, T, 3, p); R(c, X, Y + 1, T, 1, sh(p, 0.12)); R(c, X, Y + 4, T, 1, sh(p, -0.2));
    if ((tx & 1) === 0) R(c, X + T - 1, Y + 1, 1, 3, sh(p, -0.25));
    R(c, X + 3, Y + 2, 1, 1, sh(p, -0.3)); R(c, X + 11, Y + 2, 1, 1, sh(p, -0.3));
    if (m.get(tx - 1, ty) !== TILE.ONEWAY) { R(c, X + 2, Y + 5, 2, 3, sh(p, -0.25)); R(c, X + 4, Y + 7, 2, 2, sh(p, -0.25)); }
    if (m.get(tx + 1, ty) !== TILE.ONEWAY) { R(c, X + T - 4, Y + 5, 2, 3, sh(p, -0.25)); R(c, X + T - 6, Y + 7, 2, 2, sh(p, -0.25)); }
  } else if (v === TILE.HAZARD) {
    for (let i = 0; i < 3; i++) for (let y = 0; y < 10; y++) {
      const hw = Math.round((y / 9) * 2.4), cx = X + 3 + i * 5, top = Y + T - 10 + y;
      R(c, cx - hw - 1, top, hw * 2 + 3, 1, th.ink);
      if (y > 0 && y < 9) { R(c, cx - hw, top, hw + 1, 1, '#eef2ff'); if (hw) R(c, cx + 1, top, hw, 1, '#8a92b8'); }
    }
    R(c, X, Y + T - 2, T, 2, th.ink); for (let i = 0; i < 3; i++) R(c, X + 3 + i * 5, Y + T - 9, 1, 1, '#ffffff');
  }
}
function paintTop(c, m, tx, ty, X, Y, th, pass) {
  if (pass) return;
  const T = m.tile, v = m.get(tx, ty), W = (x, y) => m.isWall(x, y), h = (k) => hash2(tx, ty, m.seed * 97 + k);
  if (v !== TILE.SOLID) {
    R(c, X, Y, T, T, th.mortar);
    const s = T / 16, stain = noise2(tx * 0.3, ty * 0.3, m.seed + 5) * 0.16, quad = h(1) < 0.3;
    const stones = quad ? [[0, 0, 8, 8], [8, 0, 8, 8], [0, 8, 8, 8], [8, 8, 8, 8]] : [[0, 0, 16, 16]];
    stones.forEach(([sx, sy, sw, sh2], i) => {
      const col = mx(mx(h(10 + i) > 0.5 ? th.floor : th.floor2, '#000000', h(20 + i) * 0.07 + stain), th.mortar, 0);
      const x = X + sx * s, y = Y + sy * s, w = sw * s - 1, hh = sh2 * s - 1;
      R(c, x, y, w, hh, col); R(c, x + 1, y, w - 2, 1, sh(col, 0.05)); R(c, x, y + 1, 1, hh - 2, sh(col, 0.03)); R(c, x + 1, y + hh - 1, w - 1, 1, sh(col, -0.05));
      for (let k = 0; k < 3; k++) R(c, x + 1 + Math.floor(h(30 + i * 3 + k) * (w - 2)), y + 1 + Math.floor(h(40 + i * 3 + k) * (hh - 2)), 1, 1, sh(col, -0.06));
    });
    if (h(50) < 0.14) { let x = X + 3 + Math.floor(h(51) * 9), y = Y + 3 + Math.floor(h(52) * 6); for (let k = 0; k < 5; k++) { R(c, x, y, 1, 1, th.mortar); x += h(53 + k) > 0.5 ? 1 : 0; y += 1; } }
    if (h(60) < 0.1) for (let k = 0; k < 5; k++) R(c, X + Math.floor(h(61 + k) * T), Y + Math.floor(h(66 + k) * T), 1, 1, th.moss);
    if (W(tx, ty - 1)) for (let i = 0; i < 7; i++) R(c, X, Y + i, T, 1, `rgba(8,4,16,${0.55 * (1 - i / 7) ** 1.5})`);
    if (W(tx - 1, ty)) for (let i = 0; i < 4; i++) R(c, X + i, Y, 1, T, `rgba(8,4,16,${0.35 * (1 - i / 4)})`);
    if (W(tx + 1, ty)) for (let i = 0; i < 4; i++) R(c, X + T - 1 - i, Y, 1, T, `rgba(8,4,16,${0.35 * (1 - i / 4)})`);
    if (v === TILE.HAZARD) for (let k = 0; k < 4; k++) { const x = X + 2 + (k & 1) * 7, y = Y + 2 + (k >> 1) * 7; R(c, x, y, 4, 4, th.ink); R(c, x + 1, y, 2, 3, '#b8c0d8'); }
    return;
  }
  const below = W(tx, ty + 1);
  if (!below) {
    R(c, X, Y, T, 5, th.top); R(c, X, Y + 4, T, 1, th.topLight);
    R(c, X, Y + 5, T, T - 5, th.face);
    for (let row = 0; row < 3; row++) {
      const y = Y + 5 + row * 4, off = row & 1 ? 4 : 0;
      R(c, X, y + 3, T, 1, th.brick);
      for (let x = 0; x < T; x++) if (((tx * T + x + off) & 7) === 0) R(c, X + x, y, 1, 3, th.brick);
      for (let b = 0; b < 2; b++) if (hash2(tx * 2 + b, ty * 3 + row, m.seed) < 0.3) R(c, X + b * 8 + ((off + 1) & 7), y, 6, 1, sh(th.face, 0.06));
    }
    R(c, X, Y + 5, T, 1, sh(th.face, 0.1));
    for (let i = 0; i < 4; i++) R(c, X, Y + T - 4 + i, T, 1, `rgba(10,6,20,${0.12 + i * 0.1})`);
  } else {
    R(c, X, Y, T, T, th.top);
    for (let k = 0; k < 4; k++) R(c, X + Math.floor(h(k) * T), Y + Math.floor(h(k + 9) * T), 2, 1, sh(th.top, 0.025));
    if (!W(tx, ty - 1)) R(c, X, Y, T, 1, th.topLight);
    if (!W(tx - 1, ty)) R(c, X, Y, 1, T, th.topLight);
    if (!W(tx + 1, ty)) R(c, X + T - 1, Y, 1, T, th.topLight);
  }
}
function paintOver(c, m, tx, ty, X, Y, th, pass) {
  if (pass) return;
  const T = m.tile, v = m.get(tx, ty), h = (k) => hash2(tx, ty, m.seed * 59 + k), is = (x, y, t) => m.get(x, y) === t;
  const n = noise2(tx * 0.25, ty * 0.25, m.seed);
  const g = mx(th.grass, th.grass2, n);
  R(c, X, Y, T, T, g);
  for (let k = 0; k < 6; k++) { const x = X + Math.floor(h(k) * T), y = Y + Math.floor(h(k + 6) * T); R(c, x, y, 1, 2, sh(g, -0.06)); R(c, x, y, 1, 1, th.grassLight); }
  if (v === TILE.EMPTY && h(20) < 0.06) { const x = X + 4 + Math.floor(h(21) * 8), y = Y + 4 + Math.floor(h(22) * 8), col = ['#ff7ac8', '#ffe14a', '#ffffff', '#8ad0ff'][Math.floor(h(23) * 4)]; R(c, x - 1, y, 3, 1, col); R(c, x, y - 1, 1, 3, col); R(c, x, y, 1, 1, '#ffe14a'); }
  if (v === TILE.SAND) {
    R(c, X, Y, T, T, th.sand); for (let k = 0; k < 6; k++) R(c, X + Math.floor(h(30 + k) * T), Y + Math.floor(h(40 + k) * T), 1, 1, sh(th.sand, h(50 + k) > 0.5 ? 0.06 : -0.08));
  } else if (v === TILE.WATER) {
    R(c, X, Y, T, T, th.water);
    for (let k = 0; k < 3; k++) { const y = Y + 3 + k * 5, x = X + Math.floor(h(60 + k) * 8); R(c, x, y, 5, 1, th.waterLight); }
    if (!is(tx, ty - 1, TILE.WATER)) { R(c, X, Y, T, 2, '#e8f6ff'); R(c, X, Y + 2, T, 1, th.waterLight); }
    if (!is(tx - 1, ty, TILE.WATER)) R(c, X, Y, 2, T, '#cfeaff');
    if (!is(tx + 1, ty, TILE.WATER)) R(c, X + T - 2, Y, 2, T, '#cfeaff');
    if (!is(tx, ty + 1, TILE.WATER)) R(c, X, Y + T - 2, T, 2, sh(th.water, -0.12));
  } else if (v === TILE.SOLID) {
    const below = m.get(tx, ty + 1) === TILE.SOLID;
    R(c, X, Y, T, T, below ? th.rockTop : th.face);
    if (!below) { R(c, X, Y, T, 4, th.rockTop); R(c, X, Y + 4, T, 1, sh(th.rockTop, 0.08)); for (let x = 0; x < T; x += 4) R(c, X + x + Math.floor(h(70 + x) * 3), Y + 5, 1, T - 6, th.faceDark); R(c, X, Y + T - 1, T, 1, th.ink); }
    else for (let k = 0; k < 4; k++) R(c, X + Math.floor(h(80 + k) * T), Y + Math.floor(h(90 + k) * T), 2, 1, sh(th.rockTop, -0.07));
  } else if (v === TILE.TREE) {
    R(c, X + 6, Y + 10, 4, 6, th.trunk); R(c, X + 2, Y + 14, 12, 2, 'rgba(0,0,0,0.25)');
    for (let y = 0; y < 13; y++) for (let x = 0; x < 16; x++) { const dx = (x - 7.5) / 7.5, dy = (y - 6.5) / 6.5; if (dx * dx + dy * dy > 1) continue; const l = -dx * 0.5 - dy * 0.8; R(c, X + x, Y + y - 1, 1, 1, l > 0.4 ? sh(th.tree, 0.12) : l < -0.4 ? sh(th.tree, -0.14) : th.tree); }
  }
}

// ---------------------------------------------------------------- level generation
export function generateLevel(kind = 'platformer', o = {}) {
  const G = { platformer: genPlatformer, cave: genCave, dungeon: genDungeon, overworld: genOverworld }[kind];
  if (!G) throw new Error(`generateLevel: unknown kind "${kind}"`);
  return G({ seed: 1, tile: 16, ...o });
}
function genPlatformer(o) {
  const cols = o.cols || 140, rows = o.rows || 24, T = o.tile, r = createRng(o.seed);
  const map = createTilemap({ cols, rows, tile: T, theme: o.theme || 'grass', seed: o.seed });
  const L = { map, coins: [], gems: [], enemies: [], lights: [], decor: [], chests: [], rooms: [] };
  const hs = new Array(cols).fill(-1), base = rows - 6;
  let h = base, x = 0;
  while (x < cols) {
    if (x < 8) { for (; x < 8; x++) hs[x] = base; continue; }
    if (x > cols - 14) { for (; x < cols; x++) hs[x] = h; continue; }
    if (r.chance(0.2)) { const g = r.int(2, 3); x += g; if (r.chance(0.5)) { const py = h - r.int(2, 3); for (let i = -1; i <= g - 2 + 1; i++) if (x - g + i >= 0) map.set(x - g + i, py, TILE.ONEWAY); } h = clamp(h + r.int(-1, 1), rows - 11, rows - 4); continue; }
    const seg = r.int(4, 9); h = clamp(h + r.pick([-2, -1, -1, 0, 1, 1, 2]), rows - 11, rows - 4);
    for (let i = 0; i < seg && x < cols - 13; i++, x++) hs[x] = h;
  }
  for (let i = 0; i < cols; i++) if (hs[i] >= 0) for (let y = hs[i]; y < rows; y++) map.set(i, y, TILE.SOLID);
  const top = (i) => hs[i];
  const flat = (i, n) => { for (let k = 0; k < n; k++) if (top(i + k) !== top(i) || top(i) < 0) return false; return true; };
  let lastLight = -9, lastEnemy = 6, lastPlat = 0;
  for (let i = 2; i < cols - 4; i++) {
    const t = top(i); if (t < 0) { if (top(i - 1) >= 0 && top(i + 3) >= 0) { for (let k = 0; k < 3; k++) L.coins.push({ x: (i + k + 0.5) * T, y: (Math.min(top(i - 1), top(i + 3) < 0 ? top(i - 1) : top(i + 3)) - 2.2 - Math.sin(((k + 0.5) / 3) * PI) * 1.4) * T }); } continue; }
    const gy = t * T;
    if (i - lastLight > 11 && flat(i - 1, 3) && i < cols - 8) { L.lights.push({ type: 'lantern', x: (i + 0.5) * T, y: gy - 23 }); L.decor.push({ kind: 'lantern', x: (i + 0.5) * T, y: gy }); lastLight = i; continue; }
    if (i > 12 && i - lastEnemy > 14 && flat(i, 5)) { L.enemies.push({ type: r.chance(0.75) ? 'slime' : 'bat', x: (i + 2.5) * T, y: gy - (r.chance(0.75) ? 6 : 44) }); lastEnemy = i; }
    if (i > 9 && i - lastPlat > 9 && flat(i, 4) && r.chance(0.35) && t - 4 > 3) {
      const py = t - r.int(3, 4); for (let k = 0; k < 4; k++) { map.set(i + k, py, TILE.ONEWAY); L.coins.push({ x: (i + k + 0.5) * T, y: (py - 0.9) * T }); } lastPlat = i;
      if (r.chance(0.4)) L.gems.push({ x: (i + 2) * T, y: (py - 2.4) * T });
    } else if (r.chance(0.12) && flat(i, 3)) for (let k = 0; k < 3; k++) L.coins.push({ x: (i + k + 0.5) * T, y: gy - 1.4 * T });
    if (i > 16 && i < cols - 16 && r.chance(0.05) && flat(i - 1, 4) && i - lastLight > 2) { map.set(i, t - 1, TILE.HAZARD); map.set(i + 1, t - 1, TILE.HAZARD); i += 2; continue; }
    const d = r.next();
    if (d < 0.16) L.decor.push({ kind: r.chance(0.7) ? 'tree' : 'pine', x: (i + 0.5) * T + r.float(-4, 4), y: gy + 1, back: true, seed: r.int(1, 99) });
    else if (d < 0.28) L.decor.push({ kind: 'bush', x: (i + 0.5) * T, y: gy + 1 });
    else if (d < 0.52) L.decor.push({ kind: 'grass', x: (i + r.next()) * T, y: gy + 1 });
    else if (d < 0.6) L.decor.push({ kind: r.pick(['flower', 'rock', 'mushroom']), x: (i + r.next()) * T, y: gy + 1 });
  }
  L.spawn = { x: 3.5 * T, y: base * T - 8 };
  L.goal = { x: (cols - 5) * T, y: top(cols - 5) * T };
  return L;
}
function cells(cols, rows) { return new Uint8Array(cols * rows); }
function largestRegion(open, cols, rows) {
  const lab = new Int32Array(cols * rows).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let i = 0; i < open.length; i++) {
    if (!open[i] || lab[i] >= 0) continue;
    const st = [i]; lab[i] = id; let n = 0;
    while (st.length) { const j = st.pop(); n++; const x = j % cols, y = (j / cols) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue; const k = ny * cols + nx; if (open[k] && lab[k] < 0) { lab[k] = id; st.push(k); } } }
    if (n > bestN) { bestN = n; best = id; } id++;
  }
  return (i) => lab[i] === best;
}
function genCave(o) {
  const cols = o.cols || 90, rows = o.rows || 50, T = o.tile, r = createRng(o.seed);
  const map = createTilemap({ cols, rows, tile: T, theme: o.theme || 'cave', seed: o.seed });
  let g = cells(cols, rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) g[y * cols + x] = x < 2 || y < 2 || x >= cols - 2 || y >= rows - 2 || r.chance(o.fill ?? 0.43) ? 1 : 0;
  for (let it = 0; it < 5; it++) {
    const n = cells(cols, rows);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      let c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; c += X < 0 || Y < 0 || X >= cols || Y >= rows ? 1 : g[Y * cols + X]; }
      n[y * cols + x] = c >= 5 ? 1 : 0;
    }
    g = n;
  }
  const keep = largestRegion(g.map((v) => 1 - v), cols, rows);
  const L = { map, coins: [], gems: [], enemies: [], lights: [], decor: [], chests: [], rooms: [] };
  for (let i = 0; i < g.length; i++) { map.data[i] = g[i] || !keep(i) ? TILE.SOLID : TILE.EMPTY; map.back[i] = 1; }
  map.invalidate();
  const floors = [];
  for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) if (!map.isSolid(x, y) && !map.isSolid(x, y - 1) && map.isSolid(x, y + 1)) floors.push([x, y]);
  r.shuffle(floors);
  floors.sort((a, b) => a[0] - b[0]);
  const sp = floors[Math.min(3, floors.length - 1)] || [cols >> 1, rows >> 1];
  L.spawn = { x: (sp[0] + 0.5) * T, y: (sp[1] + 1) * T - 8 };
  const gl = floors[floors.length - 1] || sp; L.goal = { x: (gl[0] + 0.5) * T, y: (gl[1] + 1) * T };
  for (const [x, y] of floors) {
    const d = r.next(), gy = (y + 1) * T;
    if (Math.abs(x - sp[0]) < 4) continue;
    if (d < 0.06) L.lights.push({ type: 'crystal', x: (x + 0.5) * T, y: gy - 6 });
    else if (d < 0.12) L.coins.push({ x: (x + 0.5) * T, y: gy - 10 });
    else if (d < 0.14) L.gems.push({ x: (x + 0.5) * T, y: gy - 10 });
    else if (d < 0.17) L.enemies.push({ type: r.chance(0.6) ? 'slime' : 'bat', x: (x + 0.5) * T, y: gy - 6 });
    else if (d < 0.3) L.decor.push({ kind: r.pick(['mushroom', 'rock', 'grass']), x: (x + 0.5) * T, y: gy + 1 });
  }
  return L;
}
function genDungeon(o) {
  const cols = o.cols || 64, rows = o.rows || 44, T = o.tile, r = createRng(o.seed);
  const map = createTilemap({ cols, rows, tile: T, theme: o.theme || 'dungeon', seed: o.seed });
  map.data.fill(TILE.SOLID);
  const rooms = [];
  for (let a = 0; a < 300 && rooms.length < (o.rooms || 10); a++) {
    const w = r.int(6, 12), h = r.int(5, 9), x = r.int(2, cols - w - 3), y = r.int(3, rows - h - 3);
    if (rooms.some((q) => x < q.x + q.w + 3 && x + w + 3 > q.x && y < q.y + q.h + 3 && y + h + 3 > q.y)) continue;
    rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
  }
  const carve = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i > 0 && j > 1 && i < cols - 1 && j < rows - 1) map.data[j * cols + i] = TILE.EMPTY; };
  rooms.forEach((q) => carve(q.x, q.y, q.w, q.h));
  const order = [rooms[0]], left = rooms.slice(1);
  while (left.length) { const last = order[order.length - 1]; left.sort((a, b) => Math.hypot(a.cx - last.cx, a.cy - last.cy) - Math.hypot(b.cx - last.cx, b.cy - last.cy)); order.push(left.shift()); }
  const link = (a, b) => { if (r.chance(0.5)) { carve(Math.min(a.cx, b.cx), a.cy, Math.abs(a.cx - b.cx) + 2, 2); carve(b.cx, Math.min(a.cy, b.cy), 2, Math.abs(a.cy - b.cy) + 2); } else { carve(a.cx, Math.min(a.cy, b.cy), 2, Math.abs(a.cy - b.cy) + 2); carve(Math.min(a.cx, b.cx), b.cy, Math.abs(a.cx - b.cx) + 2, 2); } };
  for (let i = 1; i < order.length; i++) link(order[i - 1], order[i]);
  for (let k = 0; k < 2 && order.length > 3; k++) link(r.pick(order), r.pick(order));
  map.invalidate();
  const L = { map, coins: [], gems: [], enemies: [], lights: [], decor: [], chests: [], rooms: order };
  order.forEach((q, i) => {
    for (let x = q.x + 1; x < q.x + q.w - 1; x += 4) if (map.isWall(x, q.y - 1) && !map.isWall(x, q.y)) { L.lights.push({ type: 'torch', x: (x + 0.5) * T, y: q.y * T + 3 }); L.decor.push({ kind: 'torch', x: (x + 0.5) * T, y: q.y * T - 1 }); }
    if (i === 0) return;
    const n = r.int(1, 3);
    for (let k = 0; k < n; k++) L.enemies.push({ type: r.pick(['slime', 'ghost', 'slime', 'bat']), x: (r.int(q.x + 1, q.x + q.w - 2) + 0.5) * T, y: (r.int(q.y + 1, q.y + q.h - 2) + 0.5) * T });
    for (let k = 0; k < r.int(1, 3); k++) L.gems.push({ x: (r.int(q.x, q.x + q.w - 1) + 0.5) * T, y: (r.int(q.y, q.y + q.h - 1) + 0.5) * T });
    if (r.chance(0.45)) L.chests.push({ x: (q.x + q.w - 2 + 0.5) * T, y: (q.y + 1) * T + 14 });
    if (r.chance(0.4)) L.decor.push({ kind: r.pick(['rock', 'mushroom']), x: (q.x + 0.5) * T, y: (q.y + q.h) * T - 2 });
  });
  const a = order[0], z = order[order.length - 1];
  L.spawn = { x: (a.cx + 0.5) * T, y: (a.cy + 0.5) * T }; L.goal = { x: (z.cx + 0.5) * T, y: (z.cy + 0.5) * T };
  return L;
}
function genOverworld(o) {
  const cols = o.cols || 80, rows = o.rows || 60, T = o.tile, r = createRng(o.seed), s = o.seed * 7;
  const map = createTilemap({ cols, rows, tile: T, theme: o.theme || 'overworld', seed: o.seed });
  const L = { map, coins: [], gems: [], enemies: [], lights: [], decor: [], chests: [], rooms: [] };
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const e = (noise2(x * 0.07, y * 0.07, s) * 0.65 + noise2(x * 0.18, y * 0.18, s + 1) * 0.35) - Math.hypot(x / cols - 0.5, y / rows - 0.5) * 0.5, f = noise2(x * 0.15, y * 0.15, s + 2);
    let v = TILE.EMPTY;
    if (e < 0.3) v = TILE.WATER; else if (e < 0.34) v = TILE.SAND; else if (e > 0.62) v = TILE.SOLID; else if (f > 0.68 && r.chance(0.7)) v = TILE.TREE;
    map.data[y * cols + x] = v;
  }
  map.invalidate();
  const open = [];
  for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) if (map.get(x, y) === TILE.EMPTY) open.push([x, y]);
  open.sort((a, b) => Math.hypot(a[0] - cols / 2, a[1] - rows / 2) - Math.hypot(b[0] - cols / 2, b[1] - rows / 2));
  const sp = open[0] || [cols >> 1, rows >> 1]; L.spawn = { x: (sp[0] + 0.5) * T, y: (sp[1] + 0.5) * T };
  const far = open[open.length - 1] || sp; L.goal = { x: (far[0] + 0.5) * T, y: (far[1] + 0.5) * T };
  for (const [x, y] of open) { const d = r.next(); if (d < 0.015) L.coins.push({ x: (x + 0.5) * T, y: (y + 0.5) * T }); else if (d < 0.02) L.enemies.push({ type: 'slime', x: (x + 0.5) * T, y: (y + 0.5) * T }); else if (d < 0.05) L.decor.push({ kind: r.pick(['bush', 'rock', 'flower', 'grass']), x: (x + 0.5) * T, y: (y + 1) * T }); }
  return L;
}

// ---------------------------------------------------------------- parallax sky
const SKIES = {
  dusk: { sky: ['#1f1840', '#4b2c66', '#a8466a', '#f07a5a', '#ffc078'], sun: { x: 0.68, y: 0.6, r: 40, core: '#fff1c8', glow: '#ff9a5a' }, stars: 0.5,
    layers: [{ type: 'clouds', color: '#ff9e8a', y: 0.16, h: 0.3, f: 0.03, alpha: 0.55 }, { type: 'mountains', color: '#7a4a7e', haze: '#d8706e', y: 0.42, h: 0.34, f: 0.06, peaks: 3, snow: '#f2b0a0' },
      { type: 'mountains', color: '#4e3466', haze: '#a8507a', y: 0.52, h: 0.3, f: 0.12, peaks: 5 }, { type: 'hills', color: '#32244c', haze: '#6a3a6a', y: 0.64, h: 0.3, f: 0.22, trees: true },
      { type: 'forest', color: '#1e1630', haze: '#3e2650', y: 0.74, h: 0.3, f: 0.38 }] },
  day: { sky: ['#3a8ae8', '#6ab0f4', '#a8d8ff', '#e0f4ff'], sun: { x: 0.78, y: 0.18, r: 30, core: '#ffffff', glow: '#fff4c0' }, stars: 0,
    layers: [{ type: 'clouds', color: '#ffffff', y: 0.1, h: 0.32, f: 0.04, alpha: 0.9 }, { type: 'mountains', color: '#8aa8d8', haze: '#cfe6ff', y: 0.42, h: 0.34, f: 0.06, peaks: 3, snow: '#ffffff' },
      { type: 'mountains', color: '#6a90c0', haze: '#b0d4f4', y: 0.52, h: 0.3, f: 0.12, peaks: 5 }, { type: 'hills', color: '#4f9a5a', haze: '#9ad0b0', y: 0.64, h: 0.3, f: 0.22, trees: true },
      { type: 'forest', color: '#2f7048', haze: '#5a9a70', y: 0.74, h: 0.3, f: 0.38 }] },
  night: { sky: ['#05060f', '#0b1030', '#1a2350', '#2e3a6a'], sun: { x: 0.25, y: 0.2, r: 18, core: '#f4f6ff', glow: '#8aa0ff', moon: true }, stars: 1,
    layers: [{ type: 'clouds', color: '#4a5a8a', y: 0.14, h: 0.3, f: 0.03, alpha: 0.35 }, { type: 'mountains', color: '#1e2650', haze: '#2e3a6a', y: 0.45, h: 0.32, f: 0.06, peaks: 3, snow: '#8a9ad0' },
      { type: 'hills', color: '#141a3a', haze: '#222c58', y: 0.6, h: 0.3, f: 0.18, trees: true }, { type: 'forest', color: '#0a0e22', haze: '#161c40', y: 0.72, h: 0.3, f: 0.34 }] },
  city: { sky: ['#140c2a', '#3a1a5a', '#8a2a6a', '#ff6a5a', '#ffb070'], sun: { x: 0.5, y: 0.66, r: 70, core: '#ffe0a0', glow: '#ff5a7a', bands: true }, stars: 0.6,
    layers: [{ type: 'city', color: '#4a2a6a', haze: '#8a3a7a', y: 0.46, h: 0.42, f: 0.08, windows: 0.15 }, { type: 'city', color: '#2a1a46', haze: '#5a2a66', y: 0.56, h: 0.4, f: 0.18, windows: 0.3 },
      { type: 'city', color: '#140c26', haze: '#2a1640', y: 0.68, h: 0.36, f: 0.35, windows: 0.45 }] },
  cave: { sky: ['#0a0814', '#141026', '#1c1834'], stars: 0, sun: null,
    layers: [{ type: 'mountains', color: '#221c3a', haze: '#1c1834', y: 0.0, h: 0.4, f: 0.08, peaks: 9, flip: true }, { type: 'mountains', color: '#2a2446', haze: '#201a3a', y: 0.55, h: 0.45, f: 0.12, peaks: 7 },
      { type: 'mountains', color: '#181428', haze: '#1c1834', y: 0.0, h: 0.3, f: 0.2, peaks: 13, flip: true }] },
};
export function createParallax(game, o = {}) {
  const P = typeof o.preset === 'object' ? o.preset : SKIES[o.preset || 'dusk'], seed = o.seed ?? 1, strips = new Map();
  const SW = 1024;
  function strip(L, i, H) {
    const key = i + ':' + H; let s = strips.get(key); if (s) return s;
    const dpr = game.dpr, h = Math.ceil(L.h * H), c = makeCanvas(SW * dpr, h * dpr), x = c.getContext('2d'), r = createRng(seed * 31 + i);
    x.scale(dpr, dpr);
    const ph = Array.from({ length: 9 }, () => r.float(0, TAU));
    const prof = (u) => {
      if (L.type === 'mountains') { let v = 0, a = 1; for (let k = 1; k <= 7; k++) { v += a * (1 - Math.abs(Math.sin(PI * (L.peaks || 4) * k * u * 0.5 + ph[k]))); a *= 0.5; } return 1 - v / 1.6; }
      let v = 0; for (let k = 1; k <= 4; k++) v += Math.sin(TAU * k * 2 * u + ph[k]) / (k * 1.6); return 0.55 + v * 0.18;
    };
    const fill = x.createLinearGradient(0, 0, 0, h); fill.addColorStop(0, shade(L.color, 0.05)); fill.addColorStop(0.55, L.color); fill.addColorStop(1, mix(L.color, L.haze || L.color, 0.85));
    if (L.type === 'mountains' || L.type === 'hills') {
      x.beginPath(); x.moveTo(0, h);
      for (let px = 0; px <= SW; px += 2) x.lineTo(px, prof(px / SW) * h * 0.85 + h * 0.08);
      x.lineTo(SW, h); x.closePath(); x.fillStyle = fill; x.fill();
      if (L.snow) { x.save(); x.clip(); x.fillStyle = L.snow; x.globalAlpha = 0.55; x.beginPath(); for (let px = 0; px <= SW; px += 2) { const y = prof(px / SW) * h * 0.85 + h * 0.08; x.rect(px, y, 2, Math.max(0, h * 0.2 - y) * 0.9); } x.fill(); x.restore(); }
      x.save(); x.globalAlpha = 0.25; x.strokeStyle = shade(L.color, 0.25); x.lineWidth = 1.5; x.beginPath(); for (let px = 0; px <= SW; px += 2) { const y = prof(px / SW) * h * 0.85 + h * 0.08; px ? x.lineTo(px, y + 1) : x.moveTo(px, y + 1); } x.stroke(); x.restore();
      if (L.trees) { x.fillStyle = shade(L.color, -0.03); for (let k = 0; k < 140; k++) { const px = r.float(0, SW), y = prof(px / SW) * h * 0.85 + h * 0.08, s = r.float(5, 11); x.beginPath(); x.moveTo(px - s * 0.45, y + 3); x.lineTo(px, y - s * 1.3); x.lineTo(px + s * 0.45, y + 3); x.fill(); } }
    } else if (L.type === 'forest') {
      x.fillStyle = fill; x.fillRect(0, h * 0.42, SW, h);
      for (let k = 0; k < 220; k++) {
        const px = (k / 220) * SW + r.float(-3, 3), s = r.float(10, 22), y = h * 0.45 + r.float(-6, 8);
        x.fillStyle = mix(L.color, L.haze, r.float(0, 0.25));
        if (r.chance(0.6)) { x.beginPath(); x.moveTo(px - s * 0.5, y + 6); for (let t = 0; t < 3; t++) { x.lineTo(px - s * (0.45 - t * 0.1), y - t * s * 0.5); x.lineTo(px - s * (0.2 - t * 0.04), y - t * s * 0.5 - s * 0.1); } x.lineTo(px, y - s * 1.7); for (let t = 2; t >= 0; t--) { x.lineTo(px + s * (0.2 - t * 0.04), y - t * s * 0.5 - s * 0.1); x.lineTo(px + s * (0.45 - t * 0.1), y - t * s * 0.5); } x.lineTo(px + s * 0.5, y + 6); x.fill(); }
        else { x.beginPath(); x.arc(px, y - s * 0.5, s * 0.55, 0, TAU); x.arc(px + s * 0.35, y - s * 0.2, s * 0.4, 0, TAU); x.arc(px - s * 0.35, y - s * 0.15, s * 0.4, 0, TAU); x.fill(); }
      }
    } else if (L.type === 'city') {
      let px = 0;
      while (px < SW) {
        const bw = r.float(18, 52), bh = r.float(0.25, 0.95) * h * 0.85, y = h - bh;
        x.fillStyle = fill; x.fillRect(px, y, bw, h);
        if (r.chance(0.3)) { x.fillRect(px + bw * 0.4, y - r.float(6, 18), 2, 20); }
        if (r.chance(0.3)) x.fillRect(px + bw * 0.15, y - 6, bw * 0.7, 6);
        x.fillStyle = shade(L.color, 0.08); x.fillRect(px, y, 2, h);
        for (let wy = y + 6; wy < h - 4; wy += 7) for (let wx = px + 4; wx < px + bw - 5; wx += 6) if (r.chance(L.windows || 0.25)) { x.fillStyle = r.pick(['#ffd88a', '#ffb86a', '#fff0c0', '#8ad8ff']); x.globalAlpha = r.float(0.5, 1); x.fillRect(wx, wy, 3, 3); x.globalAlpha = 1; }
        px += bw + r.float(0, 6);
      }
    } else if (L.type === 'clouds') {
      for (let k = 0; k < 9; k++) {
        const cx = (k / 9) * SW + r.float(0, 60), cy = r.float(0.25, 0.8) * h, w = r.float(80, 180);
        for (let b = 0; b < 7; b++) {
          const bx = cx + r.float(-w / 2, w / 2), by = cy + r.float(-8, 6), br = r.float(12, 30);
          const g = x.createRadialGradient(bx, by - br * 0.3, 0, bx, by, br); g.addColorStop(0, mix(L.color, '#ffffff', 0.35)); g.addColorStop(0.7, L.color); g.addColorStop(1, 'rgba(0,0,0,0)');
          x.globalAlpha = L.alpha ?? 0.7; x.fillStyle = g; x.beginPath(); x.ellipse(bx, by, br * 1.6, br * 0.8, 0, 0, TAU); x.fill();
          for (const q of [-1, 1]) { const qx = bx + q * SW; if (qx > -br * 2 && qx < SW + br * 2) { x.beginPath(); x.ellipse(qx, by, br * 1.6, br * 0.8, 0, 0, TAU); x.fill(); } }
        }
      }
      x.globalAlpha = 1;
    }
    s = { c, h }; strips.set(key, s); return s;
  }
  let ref = null, skyG = null, skyH = 0, starPts = null;
  return {
    draw(ctx, cam) {
      const W = game.width, H = game.height, z = cam.effZoom ? cam.effZoom() : 1, t = game.time || 0;
      ctx.save(); ctx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0);
      if (!skyG || skyH !== H) { skyH = H; skyG = ctx.createLinearGradient(0, 0, 0, H); P.sky.forEach((c, i) => skyG.addColorStop(i / (P.sky.length - 1), c)); }
      ctx.fillStyle = skyG; ctx.fillRect(0, 0, W, H);
      const camx = cam.view ? (cam.view.l + cam.view.r) / 2 : cam.x, camy = cam.view ? (cam.view.t + cam.view.b) / 2 : cam.y;
      if (ref === null) ref = camy;
      const stars = o.stars ?? P.stars;
      if (stars) {
        if (!starPts) { const r = createRng(seed); starPts = Array.from({ length: 160 }, () => [r.next(), r.next() ** 1.6, r.float(0.5, 1.6), r.float(0, TAU)]); }
        ctx.fillStyle = '#fff';
        for (const [u, v, s, p] of starPts) { ctx.globalAlpha = stars * (1 - v) * (0.55 + 0.45 * Math.sin(t * 2 + p)); ctx.fillRect(((u * W - camx * 0.01 * z) % W + W) % W, v * H * 0.6, s, s); }
        ctx.globalAlpha = 1;
      }
      const S = P.sun;
      if (S && o.sun !== false) {
        const sx = S.x * W, sy = S.y * H + (camy - ref) * -0.02 * z;
        let g = ctx.createRadialGradient(sx, sy, 0, sx, sy, S.r * 6); g.addColorStop(0, S.glow + 'aa'); g.addColorStop(0.3, S.glow + '33'); g.addColorStop(1, S.glow + '00');
        ctx.fillStyle = g; ctx.fillRect(sx - S.r * 6, sy - S.r * 6, S.r * 12, S.r * 12);
        g = ctx.createRadialGradient(sx, sy - S.r * 0.3, 0, sx, sy, S.r); g.addColorStop(0, S.core); g.addColorStop(1, mix(S.core, S.glow, 0.5));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, S.r, 0, TAU); ctx.fill();
        if (S.moon) { ctx.fillStyle = 'rgba(120,130,170,0.35)'; for (const [a, b, c] of [[-0.3, -0.2, 0.25], [0.35, 0.1, 0.18], [0, 0.4, 0.15]]) { ctx.beginPath(); ctx.arc(sx + a * S.r, sy + b * S.r, c * S.r, 0, TAU); ctx.fill(); } }
        if (S.bands) { ctx.fillStyle = P.sky[2]; for (let k = 0; k < 6; k++) ctx.fillRect(sx - S.r, sy + k * k * 1.6 + 4, S.r * 2, 1.5 + k * 0.7); }
      }
      P.layers.forEach((L, i) => {
        const s = strip(L, i, H), off = (((camx * L.f * z) + t * (L.type === 'clouds' ? 6 : 0)) % SW + SW) % SW;
        let y = L.y * H - (camy - ref) * L.f * z * 0.5;
        y = clamp(y, L.y * H - H * 0.15, L.y * H + H * 0.15);
        ctx.save();
        if (L.flip) { ctx.translate(0, y * 2 + s.h); ctx.scale(1, -1); }
        for (let x = -off; x < W; x += SW) ctx.drawImage(s.c, x, y, SW, s.h);
        if (L.type !== 'clouds' && y + s.h < H) { ctx.fillStyle = mix(L.color, L.haze || L.color, 0.85); ctx.fillRect(0, y + s.h - 1, W, H - y - s.h + 1); }
        ctx.restore();
      });
      ctx.restore();
    },
  };
}

// ---------------------------------------------------------------- physics
export function rectSolid(map, x, y, w, h) {
  const T = map.tile, x0 = Math.floor((x - w / 2) / T), x1 = Math.floor((x + w / 2 - 1e-4) / T), y0 = Math.floor((y - h / 2) / T), y1 = Math.floor((y + h / 2 - 1e-4) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (map.isSolid(tx, ty)) return true;
  return false;
}
function moveX(b, map, d) {
  const T = map.tile, hw = b.w / 2, hh = b.h / 2, nx = b.x + d, r0 = Math.floor((b.y - hh + 1e-3) / T), r1 = Math.floor((b.y + hh - 1e-3) / T);
  const col = d > 0 ? Math.floor((nx + hw - 1e-6) / T) : Math.floor((nx - hw) / T);
  for (let r = r0; r <= r1; r++) if (map.isSolid(col, r)) { b.x = d > 0 ? col * T - hw : (col + 1) * T + hw; return d > 0 ? 1 : -1; }
  b.x = nx; return 0;
}
function moveY(b, map, d) {
  const T = map.tile, hw = b.w / 2, hh = b.h / 2, ny = b.y + d, c0 = Math.floor((b.x - hw + 1e-3) / T), c1 = Math.floor((b.x + hw - 1e-3) / T);
  const row = d > 0 ? Math.floor((ny + hh - 1e-6) / T) : Math.floor((ny - hh) / T);
  for (let c = c0; c <= c1; c++) {
    const v = map.get(c, row);
    if (map.isSolid(c, row) || (d > 0 && v === TILE.ONEWAY && !b.dropThrough && b.y + hh <= row * T + 0.01)) { b.y = d > 0 ? row * T - hh : (row + 1) * T + hh; return d > 0 ? 1 : -1; }
  }
  b.y = ny; return 0;
}
export function moveBody(b, map, dx, dy) {
  const res = { x: 0, y: 0, hazard: false }, T = map.tile;
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (T * 0.45)));
  let sx = dx / n, sy = dy / n;
  for (let i = 0; i < n; i++) {
    if (sx) { const h = moveX(b, map, sx); if (h) { res.x = h; sx = 0; } }
    if (sy) { const h = moveY(b, map, sy); if (h) { res.y = h; sy = 0; } }
  }
  const x0 = Math.floor((b.x - b.w / 2 + 2) / T), x1 = Math.floor((b.x + b.w / 2 - 2) / T), y0 = Math.floor((b.y - b.h / 2 + 2) / T), y1 = Math.floor((b.y + b.h / 2 - 1) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (map.get(tx, ty) === TILE.HAZARD) {
    if (map.theme.kind === 'top' || b.y + b.h / 2 > ty * T + T - 7) res.hazard = true;
  }
  return res;
}
export const overlaps = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
export const circlesHit = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (a.r + b.r) ** 2;
export function pushApart(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, ox = (a.w + b.w) / 2 - Math.abs(dx), oy = (a.h + b.h) / 2 - Math.abs(dy);
  if (ox <= 0 || oy <= 0) return false;
  if (ox < oy) { const s = Math.sign(dx) || 1; a.x -= (s * ox) / 2; b.x += (s * ox) / 2; } else { const s = Math.sign(dy) || 1; a.y -= (s * oy) / 2; b.y += (s * oy) / 2; }
  return true;
}
export function raycast(map, x0, y0, x1, y1) {
  const T = map.tile, dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy); if (len === 0) return null;
  const ux = dx / len, uy = dy / len; let tx = Math.floor(x0 / T), ty = Math.floor(y0 / T);
  const stX = Math.sign(ux), stY = Math.sign(uy), dX = Math.abs(T / ux), dY = Math.abs(T / uy);
  let mX = ux > 0 ? ((tx + 1) * T - x0) / ux : ux < 0 ? (tx * T - x0) / ux : Infinity, mY = uy > 0 ? ((ty + 1) * T - y0) / uy : uy < 0 ? (ty * T - y0) / uy : Infinity, d = 0;
  while (d <= len) {
    if (map.isSolid(tx, ty)) return { x: x0 + ux * d, y: y0 + uy * d, tx, ty, dist: d };
    if (mX < mY) { d = mX; mX += dX; tx += stX; } else { d = mY; mY += dY; ty += stY; }
  }
  return null;
}

// ---------------------------------------------------------------- controllers
function readPlat(c) {
  if (!c) return { x: 0, jump: false, jumpPressed: false, down: false };
  if (typeof c.down === 'function') return { x: c.axis('left', 'right'), jump: c.down('jump'), jumpPressed: c.pressed('jump'), down: c.down('down') };
  return { x: c.x || 0, jump: !!c.jump, jumpPressed: !!c.jumpPressed, down: !!c.down };
}
export function createPlatformer(map, o = {}) {
  const T = map.tile, k = { maxSpeed: 7.5, accel: 75, decel: 70, airAccel: 50, airDecel: 22, turn: 1.6, jumpHeight: 3.4, jumpTime: 0.36, fallGravity: 1.8, jumpCutGravity: 2.6,
    apexHang: 0.55, apexSpeed: 2.2, maxFall: 21, coyote: 0.1, buffer: 0.12, wallSlide: 3.2, wallJump: true, wallJumpX: 8, wallJumpTime: 0.16, cornerCorrection: 5, ...o };
  const g0 = (2 * k.jumpHeight * T) / (k.jumpTime * k.jumpTime), v0 = (2 * k.jumpHeight * T) / k.jumpTime;
  const p = { x: o.x ?? T * 2, y: o.y ?? T * 2, w: o.w ?? 10, h: o.h ?? 14, vx: 0, vy: 0, px: 0, py: 0, facing: 1, onGround: false, onWall: 0, state: 'fall', stateTime: 0,
    justJumped: false, justLanded: false, justWallJumped: false, dropThrough: false, tuning: k, gravity: g0, jumpSpeed: v0, alive: true };
  p.px = p.x; p.py = p.y;
  let coyoteT = 0, bufferT = 0, lockT = 0, dropT = 0, cut = false;
  Object.defineProperty(p, 'bottom', { get: () => p.y + p.h / 2 });
  const probe = (dx, dy) => {
    if (rectSolid(map, p.x + dx, p.y + dy, p.w, p.h)) return true;
    if (dy <= 0 || p.dropThrough) return false;
    const b = p.y + p.h / 2, row = Math.round(b / T);
    if (Math.abs(b - row * T) > 0.05) return false;
    for (let c = Math.floor((p.x - p.w / 2 + 1e-3) / T); c <= Math.floor((p.x + p.w / 2 - 1e-3) / T); c++) if (map.get(c, row) === TILE.ONEWAY) return true;
    return false;
  };
  p.lerp = (a) => ({ x: lerp(p.px, p.x, a), y: lerp(p.py, p.y, a) });
  p.update = (dt, ctl) => {
    const c = readPlat(ctl); p.px = p.x; p.py = p.y; p.justJumped = p.justLanded = p.justWallJumped = false;
    coyoteT = p.onGround ? k.coyote : coyoteT - dt;
    bufferT = c.jumpPressed ? k.buffer : bufferT - dt;
    lockT -= dt; dropT -= dt; p.dropThrough = dropT > 0;
    if (c.down && c.jumpPressed && p.onGround && map.get(Math.floor(p.x / T), Math.floor((p.y + p.h / 2 + 1) / T)) === TILE.ONEWAY) { dropT = 0.2; p.dropThrough = true; bufferT = 0; p.onGround = false; coyoteT = 0; }
    const target = c.x * k.maxSpeed * T;
    if (lockT <= 0) {
      let a = p.onGround ? (target ? k.accel : k.decel) : target ? k.airAccel : k.airDecel;
      if (target && Math.sign(target) !== Math.sign(p.vx) && p.vx) a *= k.turn;
      p.vx = approach(p.vx, target, a * T * dt);
    }
    if (c.x) p.facing = Math.sign(c.x);
    if (bufferT > 0 && coyoteT > 0) {
      p.vy = -(v0 + g0 * dt * 0.5); p.onGround = false; coyoteT = bufferT = 0; cut = false; p.justJumped = true; o.onJump && o.onJump(p);
    } else if (bufferT > 0 && k.wallJump && !p.onGround) {
      const wd = probe(1, 0) ? 1 : probe(-1, 0) ? -1 : probe(3, 0) ? 1 : probe(-3, 0) ? -1 : 0;
      if (wd) { p.vx = -wd * k.wallJumpX * T; p.vy = -v0 * 0.92; p.facing = -wd; lockT = k.wallJumpTime; bufferT = 0; cut = false; p.justWallJumped = true; o.onWallJump && o.onWallJump(p, -wd); }
    }
    let g = g0;
    if (p.vy > 0) g *= k.fallGravity;
    else if (p.vy < 0 && !c.jump) { g *= k.jumpCutGravity; cut = true; }
    if (Math.abs(p.vy) < k.apexSpeed * T && c.jump && !cut) g *= k.apexHang;
    p.vy += g * dt;
    const sliding = !p.onGround && p.onWall && c.x && Math.sign(c.x) === p.onWall && p.vy > 0;
    if (sliding) p.vy = Math.min(p.vy, k.wallSlide * T);
    p.vy = Math.min(p.vy, k.maxFall * T);
    const vy0 = p.vy, wasGround = p.onGround;
    let hit = moveBody(p, map, p.vx * dt, p.vy * dt);
    if (hit.y < 0 && vy0 < 0 && k.cornerCorrection) {
      for (let d = 1; d <= k.cornerCorrection; d++) {
        const s = [-1, 1].find((s) => !rectSolid(map, p.x + s * d, p.y - 1, p.w, p.h));
        if (s) { p.x += s * d; p.vy = vy0; hit = moveBody(p, map, 0, p.vy * dt); break; }
      }
    }
    if (hit.x) p.vx = 0;
    if (hit.y < 0) p.vy = Math.max(0, p.vy) * 0;
    p.hitHazard = hit.hazard;
    p.onGround = p.vy >= 0 && probe(0, 1);
    if (p.onGround && p.vy > 0) p.vy = 0;
    if (p.onGround && !wasGround) { p.justLanded = true; o.onLand && o.onLand(p, vy0); }
    p.onWall = probe(1, 0) ? 1 : probe(-1, 0) ? -1 : 0;
    const st = p.onGround ? (Math.abs(p.vx) > 8 ? 'run' : 'idle') : sliding ? 'wall' : p.vy < 0 ? 'jump' : 'fall';
    if (st !== p.state) { p.state = st; p.stateTime = 0; } else p.stateTime += dt;
    if (p.state === 'run') p.stateTime += dt * (Math.abs(p.vx) / (k.maxSpeed * T) - 1);
  };
  return p;
}
function readTop(c) {
  if (!c) return { x: 0, y: 0, dash: false };
  if (typeof c.down === 'function') { const v = c.vector(); return { x: v.x, y: v.y, dash: c.pressed('alt') }; }
  return { x: c.x || 0, y: c.y || 0, dash: !!c.dash };
}
export function createTopdown(map, o = {}) {
  const T = map.tile, k = { speed: 5.5, accel: 60, friction: 45, dash: true, dashSpeed: 15, dashTime: 0.14, dashCooldown: 0.45, ...o };
  const p = { x: o.x ?? T * 2, y: o.y ?? T * 2, w: o.size ?? 10, h: o.size ?? 10, vx: 0, vy: 0, px: 0, py: 0, facing: { x: 0, y: 1 }, state: 'idle', stateTime: 0, dashing: 0, justDashed: false, tuning: k };
  p.px = p.x; p.py = p.y;
  let cd = 0;
  p.lerp = (a) => ({ x: lerp(p.px, p.x, a), y: lerp(p.py, p.y, a) });
  p.update = (dt, ctl) => {
    const c = readTop(ctl); p.px = p.x; p.py = p.y; p.justDashed = false; cd -= dt;
    const m = Math.hypot(c.x, c.y);
    if (m > 0.1) { p.facing.x = c.x / m; p.facing.y = c.y / m; }
    if (c.dash && k.dash && cd <= 0) { p.dashing = k.dashTime; cd = k.dashCooldown; p.justDashed = true; p.vx = p.facing.x * k.dashSpeed * T; p.vy = p.facing.y * k.dashSpeed * T; }
    if (p.dashing > 0) p.dashing -= dt;
    else {
      const tx = c.x * k.speed * T, ty = c.y * k.speed * T, dx = tx - p.vx, dy = ty - p.vy, d = Math.hypot(dx, dy), a = (m > 0.1 ? k.accel : k.friction) * T * dt;
      if (d <= a) { p.vx = tx; p.vy = ty; } else { p.vx += (dx / d) * a; p.vy += (dy / d) * a; }
    }
    const hit = moveBody(p, map, p.vx * dt, p.vy * dt);
    if (hit.x) p.vx = 0; if (hit.y) p.vy = 0;
    p.hitHazard = hit.hazard;
    const st = p.dashing > 0 ? 'dash' : Math.hypot(p.vx, p.vy) > 6 ? 'walk' : 'idle';
    if (st !== p.state) { p.state = st; p.stateTime = 0; } else p.stateTime += dt;
  };
  return p;
}
export function createWalker(map, o = {}) {
  const T = map.tile, e = { x: o.x ?? 0, y: o.y ?? 0, w: o.w ?? 12, h: o.h ?? 10, vx: 0, vy: 0, px: 0, py: 0, dir: o.dir ?? -1, speed: (o.speed ?? 1.6) * T, alive: true, onGround: false, time: 0 };
  e.px = e.x; e.py = e.y;
  e.lerp = (a) => ({ x: lerp(e.px, e.x, a), y: lerp(e.py, e.y, a) });
  e.update = (dt) => {
    e.px = e.x; e.py = e.y; e.time += dt;
    e.vx = e.dir * e.speed;
    if (o.gravity !== false) e.vy = Math.min(e.vy + 60 * T * dt, 20 * T);
    const hit = moveBody(e, map, e.vx * dt, (o.gravity !== false ? e.vy : 0) * dt);
    if (hit.y > 0) { e.vy = 0; e.onGround = true; } else if (o.gravity !== false) e.onGround = false;
    if (hit.x) e.dir *= -1;
    else if (e.onGround && o.turnAtLedges !== false) {
      const fx = Math.floor((e.x + e.dir * (e.w / 2 + 1)) / T), fy = Math.floor((e.y + e.h / 2 + 2) / T);
      if (!map.isSolid(fx, fy) && map.get(fx, fy) !== TILE.ONEWAY) e.dir *= -1;
    }
  };
  return e;
}

// ---------------------------------------------------------------- particles
const PFX = {
  dust: { n: 6, speed: [8, 36], angle: -PI / 2, spread: PI * 0.9, life: [0.35, 0.7], size: [2, 4], end: 0.2, color: ['#e8dcc8', '#b8a898'], alpha: 0.75, gravity: -12, drag: 3.5, shape: 'circle' },
  land: { n: 10, speed: [30, 80], angle: 0, spread: 0, sides: true, life: [0.3, 0.55], size: [2, 4.5], end: 0.1, color: ['#efe4d0', '#a89888'], alpha: 0.8, gravity: -20, drag: 5, shape: 'circle', jitterY: 1 },
  jump: { n: 6, speed: [15, 45], angle: PI / 2, spread: PI * 0.8, life: [0.2, 0.4], size: [1.5, 3], end: 0, color: ['#ffffff', '#c8c0b8'], alpha: 0.7, gravity: 0, drag: 4, shape: 'circle' },
  sparks: { n: 14, speed: [60, 200], angle: 0, spread: TAU, life: [0.2, 0.55], size: [1, 2], end: 0.3, color: ['#fffbe0', '#ff8a2a'], alpha: 1, gravity: 320, drag: 1.5, shape: 'streak', add: true, bounce: 0.45 },
  explosion: { sub: [['fire', 1], ['smoke', 1], ['sparks', 1.4], ['flash', 1]] },
  fire: { n: 18, speed: [20, 110], angle: 0, spread: TAU, life: [0.25, 0.6], size: [4, 9], end: 0.1, color: ['#ffe9a0', '#ff3a1a'], alpha: 0.9, gravity: -60, drag: 3, shape: 'glow', add: true },
  flash: { n: 1, speed: [0, 0], life: [0.12, 0.12], size: [34, 34], end: 1.6, color: ['#ffffff', '#ffb050'], alpha: 0.9, shape: 'glow', add: true },
  smoke: { n: 10, speed: [10, 50], angle: -PI / 2, spread: TAU, life: [0.7, 1.4], size: [5, 9], end: 2.2, color: ['#5a5068', '#2a2436'], alpha: 0.55, gravity: -30, drag: 2, shape: 'circle' },
  trail: { n: 1, speed: [0, 6], angle: 0, spread: TAU, life: [0.25, 0.4], size: [3, 4], end: 0, color: ['#ffffff', '#7ad8ff'], alpha: 0.6, gravity: 0, drag: 0, shape: 'glow', add: true },
  coin: { n: 10, speed: [30, 90], angle: 0, spread: TAU, life: [0.3, 0.6], size: [2, 3.5], end: 0, color: ['#fffbe0', '#ffc83a'], alpha: 1, gravity: 60, drag: 3, shape: 'star', add: true },
  hit: { n: 10, speed: [80, 180], angle: 0, spread: TAU, life: [0.1, 0.25], size: [2, 4], end: 0, color: ['#ffffff', '#ffe0a0'], alpha: 1, gravity: 0, drag: 6, shape: 'streak', add: true, ring: true },
  embers: { n: 1, speed: [6, 20], angle: -PI / 2, spread: 0.8, life: [0.8, 1.6], size: [1, 2], end: 0, color: ['#ffd06a', '#ff4a1a'], alpha: 1, gravity: -25, drag: 0.5, shape: 'glow', add: true, wobble: 14 },
  magic: { n: 12, speed: [10, 60], angle: 0, spread: TAU, life: [0.4, 0.9], size: [1.5, 3], end: 0, color: ['#e0d0ff', '#7a5aff'], alpha: 1, gravity: -20, drag: 2, shape: 'star', add: true },
  leaves: { n: 4, speed: [10, 40], angle: PI / 2, spread: 1.2, life: [1.5, 2.5], size: [2, 3], end: 1, color: ['#8ad05a', '#4a9a3a'], alpha: 1, gravity: 25, drag: 1.5, shape: 'square', wobble: 20, spin: 6 },
  firefly: { n: 1, speed: [2, 10], angle: 0, spread: TAU, life: [2.5, 5], size: [1.6, 2.6], end: 1, color: ['#f4ff8a', '#a0ff6a'], alpha: 1, gravity: 0, drag: 0.2, shape: 'glow', add: true, wobble: 10, pulse: true },
  goo: { n: 14, speed: [40, 130], angle: -PI / 2, spread: PI * 1.2, life: [0.35, 0.7], size: [2, 3.5], end: 0.4, color: ['#8af08a', '#3a9a4a'], alpha: 1, gravity: 420, drag: 1, shape: 'square', bounce: 0.3 },
  snow: { n: 1, speed: [5, 15], angle: PI / 2, spread: 0.6, life: [4, 7], size: [1, 2], end: 1, color: ['#ffffff', '#dfefff'], alpha: 0.9, gravity: 8, drag: 0.5, shape: 'circle', wobble: 12 },
  rain: { n: 1, speed: [280, 340], angle: PI / 2 + 0.15, spread: 0.05, life: [0.6, 0.9], size: [1, 1], end: 1, color: ['#a8c8ff', '#7aa0e0'], alpha: 0.5, gravity: 0, drag: 0, shape: 'streak' },
};
const colStr = new Map();
const cstr = (r, g, b) => { const k = ((r & 0xf8) << 16) | ((g & 0xf8) << 8) | (b & 0xf8); let s = colStr.get(k); if (!s) { s = `rgb(${r & 0xf8},${g & 0xf8},${b & 0xf8})`; colStr.set(k, s); } return s; };
const glowCache = new Map();
function glowSprite(r, g, b) {
  const k = ((r & 0xf0) << 16) | ((g & 0xf0) << 8) | (b & 0xf0); let c = glowCache.get(k); if (c) return c;
  c = makeCanvas(32, 32); const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, `rgba(255,255,255,1)`); gr.addColorStop(0.2, `rgba(${r},${g},${b},0.9)`); gr.addColorStop(0.5, `rgba(${r},${g},${b},0.3)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 32, 32); glowCache.set(k, c); return c;
}
export function createParticles(o = {}) {
  const max = o.max || 4000, ps = [];
  const rnd = (a) => (Array.isArray(a) ? a[0] + Math.random() * (a[1] - a[0]) : a);
  const api = {
    get count() { return ps.length; },
    emit(type, x, y, ov = {}) {
      const base = typeof type === 'object' ? type : PFX[type]; if (!base) throw new Error(`particles: unknown type "${type}"`);
      if (base.sub) { for (const [t, s] of base.sub) api.emit(t, x, y, { ...ov, n: ov.n ? Math.round(ov.n * s) : undefined }); return; }
      const d = { ...base, ...ov }, n = Math.round(d.n * (ov.scale || 1)), c0 = rgb(d.color[0]), c1 = rgb(d.color[1] || d.color[0]);
      if (d.ring) for (let i = 0; i < 1; i++) ps.length < max && ps.push({ x, y, vx: 0, vy: 0, life: 0.18, max: 0.18, s0: 2, s1: 22, c0: rgb('#ffffff'), c1: c1, a: 0.9, g: 0, drag: 0, shape: 'ring', add: true });
      for (let i = 0; i < n && ps.length < max; i++) {
        let ang = d.angle + (Math.random() - 0.5) * d.spread; if (d.sides) ang = Math.random() < 0.5 ? PI + (Math.random() - 0.5) * 0.5 : (Math.random() - 0.5) * 0.5;
        const sp = rnd(d.speed), life = rnd(d.life), s = rnd(d.size);
        ps.push({ x: x + (d.jitter ? (Math.random() - 0.5) * d.jitter : 0), y: y + (d.jitterY ? (Math.random() - 0.5) * d.jitterY : 0), vx: Math.cos(ang) * sp + (d.vx || 0), vy: Math.sin(ang) * sp + (d.vy || 0),
          life, max: life, s0: s, s1: s * d.end, c0, c1, a: d.alpha, g: d.gravity || 0, drag: d.drag || 0, shape: d.shape, add: !!d.add, bounce: d.bounce || 0, wob: d.wobble || 0, ph: Math.random() * TAU, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * (d.spin || 0), pulse: d.pulse });
      }
    },
    update(dt, map) {
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i]; p.life -= dt;
        if (p.life <= 0) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
        const dr = Math.exp(-p.drag * dt); p.vx *= dr; p.vy = p.vy * dr + p.g * dt;
        if (p.wob) p.vx += Math.sin(p.life * 3 + p.ph) * p.wob * dt * 3;
        const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
        if (p.bounce && map && map.isSolid(Math.floor(nx / map.tile), Math.floor(ny / map.tile))) {
          if (map.isSolid(Math.floor(p.x / map.tile), Math.floor(ny / map.tile))) p.vy *= -p.bounce; else p.vx *= -p.bounce;
          p.vx *= 0.7;
        } else { p.x = nx; p.y = ny; }
        p.rot += p.spin * dt;
      }
    },
    draw(ctx, which = 'all') {
      const ga = ctx.globalAlpha, op = ctx.globalCompositeOperation;
      for (const pass of [false, true]) {
        if ((which === 'normal' && pass) || (which === 'add' && !pass)) continue;
        ctx.globalCompositeOperation = pass ? 'lighter' : op;
        for (const p of ps) {
          if (p.add !== pass) continue;
          const t = 1 - p.life / p.max, s = lerp(p.s0, p.s1, t), r = lerp(p.c0[0], p.c1[0], t) | 0, g = lerp(p.c0[1], p.c1[1], t) | 0, b = lerp(p.c0[2], p.c1[2], t) | 0;
          let a = p.a * Math.min(1, (1 - t) * 3) * Math.min(1, t * 12 + 0.3); if (p.pulse) a *= 0.5 + 0.5 * Math.sin(p.ph + p.life * 5);
          ctx.globalAlpha = ga * clamp(a, 0, 1);
          if (p.shape === 'glow') { ctx.drawImage(glowSprite(r, g, b), p.x - s * 2, p.y - s * 2, s * 4, s * 4); continue; }
          ctx.fillStyle = ctx.strokeStyle = cstr(r, g, b);
          if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(p.x, p.y, s / 2, 0, TAU); ctx.fill(); }
          else if (p.shape === 'streak') { ctx.lineWidth = s; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke(); }
          else if (p.shape === 'star') { ctx.fillRect(p.x - s, p.y - 0.5, s * 2, 1); ctx.fillRect(p.x - 0.5, p.y - s, 1, s * 2); ctx.fillRect(p.x - 1, p.y - 1, 2, 2); }
          else if (p.shape === 'ring') { ctx.lineWidth = 2 * (1 - t) + 0.5; ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, TAU); ctx.stroke(); }
          else if (p.spin) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-s / 2, -s / 4, s, s / 2); ctx.restore(); }
          else ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
        }
      }
      ctx.globalAlpha = ga; ctx.globalCompositeOperation = op;
    },
    clear() { ps.length = 0; },
  };
  return api;
}

// ---------------------------------------------------------------- lighting
export function createLighting(game, o = {}) {
  const canFilter = typeof document !== 'undefined' && 'filter' in (makeCanvas(1, 1).getContext('2d') || {});
  const W = makeCanvas(1, 1), M = makeCanvas(1, 1), LM = makeCanvas(1, 1), TM = makeCanvas(1, 1), BL = makeCanvas(1, 1);
  const size = (c, w, h) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c.getContext('2d'); };
  const L = { ambient: o.ambient || '#3a3352', resolution: o.resolution ?? 0.5, softness: o.softness ?? 3, glow: o.glow ?? 0.45, bleed: o.bleed ?? (o.map && o.map.theme.kind === 'top' ? o.map.tile * 0.75 : 5), map: o.map || null, lights: [], enabled: true };
  L.add = (l) => { const n = { x: 0, y: 0, radius: 96, color: '#ffbf73', intensity: 1, flicker: 0, shadows: true, glow: 1, on: true, seed: Math.random() * 100, ...l }; L.lights.push(n); return n; };
  L.remove = (l) => { const i = L.lights.indexOf(l); if (i >= 0) L.lights.splice(i, 1); };
  L.clear = () => { L.lights.length = 0; };
  const flick = (l, t) => (l.flicker ? 1 - l.flicker * (0.6 * noise2(t * 7 + l.seed, l.seed) + 0.4 * noise2(t * 19, l.seed + 5)) : 1);
  L.render = (ctx, cam, drawWorld) => {
    const cw = ctx.canvas.width, ch = ctx.canvas.height, w = size(W, cw, ch);
    w.setTransform(1, 0, 0, 1, 0, 0); w.globalCompositeOperation = 'source-over'; w.globalAlpha = 1; w.clearRect(0, 0, cw, ch);
    cam.begin(w); drawWorld(w); w.setTransform(1, 0, 0, 1, 0, 0); w.globalAlpha = 1; w.globalCompositeOperation = 'source-over';
    const t = game.time || 0;
    if (L.enabled) {
      const m = size(M, cw, ch); m.globalCompositeOperation = 'copy'; m.drawImage(W, 0, 0);
      const v = cam.view, res = L.resolution, lw = Math.ceil(v.w * res) + 2, lh = Math.ceil(v.h * res) + 2;
      const lm = size(LM, lw, lh), tm = size(TM, lw, lh);
      lm.setTransform(1, 0, 0, 1, 0, 0); lm.globalCompositeOperation = 'source-over'; lm.fillStyle = L.ambient; lm.fillRect(0, 0, lw, lh); lm.globalCompositeOperation = 'lighter';
      const edges = L.map ? L.map.edges() : [], ox = v.l, oy = v.t;
      for (const l of L.lights) {
        if (!l.on) continue;
        const f = flick(l, t), r = l.radius * (1 + (f - 1) * 0.25);
        if (l.x + r < v.l || l.x - r > v.r || l.y + r < v.t || l.y - r > v.b) continue;
        tm.setTransform(1, 0, 0, 1, 0, 0); tm.globalCompositeOperation = 'source-over'; tm.clearRect(0, 0, lw, lh);
        tm.setTransform(res, 0, 0, res, -ox * res, -oy * res);
        const [cr, cg, cb] = rgb(l.color), I = l.intensity * f, gr = tm.createRadialGradient(l.x, l.y, 0, l.x, l.y, r);
        for (let s = 0; s <= 1.0001; s += 0.125) { const k = I * (1 - s * s) ** 2; gr.addColorStop(Math.min(1, s), `rgba(${Math.min(255, cr * k) | 0},${Math.min(255, cg * k) | 0},${Math.min(255, cb * k) | 0},1)`); }
        tm.fillStyle = gr; tm.fillRect(l.x - r, l.y - r, r * 2, r * 2);
        if (l.shadows && edges.length) {
          tm.globalCompositeOperation = 'destination-out'; tm.fillStyle = '#000'; tm.beginPath();
          const B = L.bleed, far = r * 3;
          for (const e of edges) {
            if (Math.max(e.x1, e.x2) < l.x - r || Math.min(e.x1, e.x2) > l.x + r || Math.max(e.y1, e.y2) < l.y - r || Math.min(e.y1, e.y2) > l.y + r) continue;
            const mxp = (e.x1 + e.x2) / 2, myp = (e.y1 + e.y2) / 2;
            if ((l.x - mxp) * e.nx + (l.y - myp) * e.ny <= 0) continue;
            // start each quad B px further along its own light ray: corners shared by two edges get the same point, so no light leaks between quads
            const da = Math.hypot(e.x1 - l.x, e.y1 - l.y) || 1, db = Math.hypot(e.x2 - l.x, e.y2 - l.y) || 1;
            const ux = (e.x1 - l.x) / da, uy = (e.y1 - l.y) / da, vx = (e.x2 - l.x) / db, vy = (e.y2 - l.y) / db;
            const ax = e.x1 + ux * B, ay = e.y1 + uy * B, bx = e.x2 + vx * B, by = e.y2 + vy * B;
            const a2x = e.x1 + ux * far, a2y = e.y1 + uy * far, b2x = e.x2 + vx * far, b2y = e.y2 + vy * far;
            const cross = (bx - ax) * (a2y - ay) - (by - ay) * (a2x - ax);
            if (cross > 0) { tm.moveTo(ax, ay); tm.lineTo(bx, by); tm.lineTo(b2x, b2y); tm.lineTo(a2x, a2y); }
            else { tm.moveTo(ax, ay); tm.lineTo(a2x, a2y); tm.lineTo(b2x, b2y); tm.lineTo(bx, by); }
            tm.closePath();
          }
          tm.fill();
        }
        lm.drawImage(TM, 0, 0);
      }
      let src = LM;
      if (L.softness > 0 && canFilter) { const b = size(BL, lw, lh); b.filter = 'none'; b.clearRect(0, 0, lw, lh); b.filter = `blur(${L.softness * res}px)`; b.drawImage(LM, 0, 0); b.filter = 'none'; src = BL; }
      const k = cam.scale / res, dx = (ox * cam.scale + cam.tx), dy = (oy * cam.scale + cam.ty);
      w.imageSmoothingEnabled = true; w.globalCompositeOperation = 'multiply'; w.drawImage(src, dx, dy, lw * k, lh * k);
      w.globalCompositeOperation = 'destination-in'; w.drawImage(M, 0, 0); w.globalCompositeOperation = 'source-over';
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(W, 0, 0);
    if (L.glow > 0 && L.enabled) {
      ctx.globalCompositeOperation = 'lighter';
      for (const l of L.lights) {
        if (!l.on || !l.glow) continue;
        const f = flick(l, t), sx = l.x * cam.scale + cam.tx, sy = l.y * cam.scale + cam.ty, r = l.radius * cam.scale * 0.7 * (0.9 + 0.1 * f);
        if (sx + r < 0 || sy + r < 0 || sx - r > cw || sy - r > ch) continue;
        const [cr, cg, cb] = rgb(l.color), a = L.glow * l.glow * l.intensity * f, g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
        g.addColorStop(0, `rgba(${cr},${cg},${cb},${0.55 * a})`); g.addColorStop(0.12, `rgba(${cr},${cg},${cb},${0.22 * a})`); g.addColorStop(0.45, `rgba(${cr},${cg},${cb},${0.06 * a})`); g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        ctx.fillStyle = g; ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      }
    }
    ctx.restore();
  };
  return L;
}

// ---------------------------------------------------------------- juice
export function createSquash(o = {}) {
  const k = o.stiffness ?? 420, d = o.damping ?? 14, s = { v: 0, vel: 0, sx: 1, sy: 1 };
  s.punch = (a) => { s.v = a; s.vel = 0; };
  s.update = (dt) => { s.vel += (-k * s.v - d * s.vel) * dt; s.v += s.vel * dt; s.sy = 1 + s.v; s.sx = 1 / Math.max(0.3, s.sy); };
  return s;
}
export function drawGlow(ctx, x, y, r, color = '#ffd27a', a = 1) {
  const [cr, cg, cb] = rgb(color), op = ctx.globalCompositeOperation, ga = ctx.globalAlpha;
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = ga * a;
  ctx.drawImage(glowSprite(cr, cg, cb), x - r, y - r, r * 2, r * 2);
  ctx.globalCompositeOperation = op; ctx.globalAlpha = ga;
}
export function drawShadow(ctx, x, y, w, a = 0.35) { ctx.save(); ctx.fillStyle = `rgba(10,5,20,${a})`; ctx.beginPath(); ctx.ellipse(x, y, w / 2, w / 5, 0, 0, TAU); ctx.fill(); ctx.restore(); }
export function vignette(ctx, game, strength = 0.5, color = '#0a0614') {
  const W = game.width, H = game.height, [r, g, b] = rgb(color);
  ctx.save(); ctx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0);
  const gr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  gr.addColorStop(0, `rgba(${r},${g},${b},0)`); gr.addColorStop(1, `rgba(${r},${g},${b},${strength})`);
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); ctx.restore();
}
