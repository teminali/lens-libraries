/**
 * lens-graphics/testhook.js: the test-hook convention. Every lens game puts one stable `window.game` on the page so automated playtests and bench scorers can
 * read its state, drive it, and advance time deterministically, without knowing how the game is written. Plain browser JS, no dependency.
 *
 *   import { exposeGame, testSeed } from 'lens-graphics/testhook.js';
 *   const seed = testSeed(1234);                      // ?seed=N in the URL wins, so a scorer can replay a run; else the fallback
 *   const rng = createRng(seed);                      // every random thing in the game comes from this rng
 *   exposeGame({ game, seed, input,                   // game: a game.js createGame (pause/step wiring), input: game.js input (press/hold)
 *     state: () => ({ scene: scenes.current, player: { x: hero.x, y: hero.y }, health: hero.hp, score: score.score, wave }),
 *     actions: { restart: () => scenes.go('play'), teleport: (x, y) => { hero.x = x; hero.y = y; } } });
 *
 * THE CONVENTION. state() returns plain JSON: numbers, strings, booleans, arrays, plain objects (three Vector3s become { x, y, z }); numbers are rounded to 3
 * decimals and NaN / Infinity become null, so two runs compare equal. Use these keys when the game has the thing (add any others):
 *   scene (string: 'title' | 'play' | 'pause' | 'gameover' | ...), player ({ x, y, z? } or null), health, maxHealth, score, wave, level, lives, enemies (count alive),
 *   coins, time (seconds of play), over (true once the run has ended), won (true on a win).
 * A scorer reads window.game.state(), drives the game with window.game.press('jump') / hold('right', true) / act('restart'), and for a deterministic check does
 * window.game.pause(); window.game.step(120); window.game.state() -- step(n) calls game.js game.step() n times (fixedStep, 1/60 s each) and redraws; steps that fall
 * in a hit-stop freeze the game as they do in play, so game.time can advance less than n / 60. Same seed + same steps + same inputs = the same state.
 * The page also sets window.game.ready = true once exposeGame ran, and collects uncaught errors in window.game.errors.
 * DEBUG HANDLES. A three.js game also passes debug: { renderer, scene, camera, THREE, ...any (sky, post, hero) }: they are kept as they are (not cleaned) on
 * window.game.debug, so a look run reads and changes the live scene (window.game.debug.sky.setTime(12), .scene.environment, .renderer.info) with no TEMP edit and no
 * reload, and the look tool's render check of a dark shot can probe-render it (THREE lets it build an unlit and a lit probe material). Bench island-world 2026-12-05:
 * 5 TEMP `window.__dbg = ...` edits and 18 reloads of 25 s each, all to reach objects the page already had.
 *
 * API: exposeGame({ state: () => ({}), actions: {}, seed, game (game.js), input (game.js; defaults to game.input), name: document.title, step: (n, dt) => {} (your own
 *   stepper when there is no game.js game), pauseOnLoad: ?paused=1 in the URL, global: 'game',
 *   debug: { renderer, scene, camera, THREE, ... } (three.js games: live handles for debugging, see DEBUG HANDLES) })
 *   -> window.game = { version: 1, name, seed, ready, errors [], debug ({} when none was passed), state(), actions [names], act(name, ...args), press(action), hold(action, on = true),
 *        pause(), resume(), paused, step(n = 1) -> state(), time (game seconds), frame, log [] (game.log(name, data) to record events a scorer can read) }
 * testSeed(fallback) -> number: ?seed= from the URL, else window.__seed, else fallback (default: a time-based seed).
 * clean(value) -> the JSON-safe copy state() returns (exported for scorers and tests).
 */

export function clean(v, depth = 0) {
  if (v == null || depth > 8) return v ?? null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'function' || typeof v === 'symbol') return undefined;
  if (Array.isArray(v) || ArrayBuffer.isView(v)) return Array.from(v, (x) => clean(x, depth + 1) ?? null);
  if (v.isVector3 || v.isVector2) return v.isVector3 ? { x: clean(v.x), y: clean(v.y), z: clean(v.z) } : { x: clean(v.x), y: clean(v.y) };
  if (v.isObject3D) return { x: clean(v.position.x), y: clean(v.position.y), z: clean(v.position.z) };
  const out = {};
  for (const k of Object.keys(v)) { const c = clean(v[k], depth + 1); if (c !== undefined) out[k] = c; }
  return out;
}

export function testSeed(fallback) {
  const w = typeof window !== 'undefined' ? window : {};
  const q = w.location ? new URLSearchParams(w.location.search).get('seed') : null;
  if (q != null && q !== '' && Number.isFinite(+q)) return +q;
  if (w.__seed != null) return +w.__seed;
  return fallback ?? (Date.now() % 1e9);
}

export function exposeGame(opts = {}) {
  const w = typeof window !== 'undefined' ? window : globalThis;
  const { state = () => ({}), actions = {}, game = null, name = typeof document !== 'undefined' ? document.title : 'game', global = 'game' } = opts;
  const input = opts.input || (game && game.input) || null;
  const pauseOnLoad = opts.pauseOnLoad ?? (w.location ? new URLSearchParams(w.location.search).get('paused') === '1' : false);
  let manualPaused = false, frame = 0, time = 0;
  const errors = [];
  const g = {
    version: 1, name, seed: opts.seed ?? null, ready: false, errors, log: [],
    debug: opts.debug && typeof opts.debug === 'object' ? opts.debug : {}, // live handles, never cleaned: { renderer, scene, camera, THREE, ... }
    actions: Object.keys(actions),
    state: () => clean(state()),
    act(n, ...args) { if (!actions[n]) throw new Error(`window.game.act: no action "${n}" (have: ${Object.keys(actions).join(', ')})`); const r = actions[n](...args); return r === undefined ? g.state() : clean(r); },
    press(a) { if (!input) throw new Error('window.game.press: no game.js input given to exposeGame'); input.press(a); },
    hold(a, on = true) { if (!input) throw new Error('window.game.hold: no game.js input given to exposeGame'); input.hold(a, on); },
    get paused() { return game ? game.paused : manualPaused; },
    pause() { if (game) game.paused = true; else manualPaused = true; },
    resume() { if (game) game.paused = false; else manualPaused = false; },
    get time() { return game ? game.time : time; },
    get frame() { return game ? game.steps : frame; },
    step(n = 1) {
      n = Math.max(0, n | 0);
      if (game) { for (let i = 0; i < n; i++) game.step(); if (game.draw) game.draw(); }
      else if (opts.step) { const dt = opts.fixedStep || 1 / 60; for (let i = 0; i < n; i++) { opts.step(1, dt); frame++; time += dt; } }
      else throw new Error('window.game.step: pass a game.js game or a step(n, dt) function to exposeGame');
      return g.state();
    },
  };
  if (game) game.log = (ev, data) => { g.log.push(clean({ t: game.time, ev, data })); if (g.log.length > 500) g.log.shift(); };
  if (w.addEventListener) {
    w.addEventListener('error', (e) => errors.push(String(e.message || e)));
    w.addEventListener('unhandledrejection', (e) => errors.push('unhandled: ' + String(e.reason && e.reason.message || e.reason)));
  }
  if (pauseOnLoad) g.pause();
  w[global] = g;
  g.ready = true;
  return g;
}
