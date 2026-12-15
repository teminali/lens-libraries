/**
 * lens-graphics/shell.js: the 3D game shell. One call boots the page every 3D game needs, so a game is only what is different about it.
 * It wires the renderer, scene, camera, quality governor, sky (with cascaded shadows), terrain, foliage, weather, collision world, post-processing, audio, input, the
 * fixed-step loop, the title / loading / pause / settings UI, the results screen and the test hook, and hands every piece back. Nothing is hidden: each part is the
 * real lens-graphics part, returned on the shell, and any option you do not give is a good default. Use it with the parts that carry the game: slide.js (a rider on a
 * slope), rules.js (gates, clock, score, medals), character.js, vehicle.js, traversal.js, particles.js, figure.js ... the shell never decides the game.
 *
 *   import { createShell } from 'lens-graphics/shell.js';
 *   const shell = await createShell({
 *     title: 'ALPINE SLALOM', subtitle: 'Carve 18 gates to the lodge', theme: 'glass',
 *     sky: { time: 17.3, clouds: 0.55 }, hdri: 'golden_hour',
 *     terrain: { preset: 'alpine', size: 1800, height: (x, z) => myPiste(x, z) }, foliage: { area: 280, clearCenter: 9 }, weather: { type: 'snow', intensity: 0.35 },
 *     controls: [ { action: 'move', label: 'Carve', keys: 'A D', pad: 'LS', touch: 'stick' }, { action: 'tuck', label: 'Tuck', keys: 'W' }, { action: 'jump', label: 'Jump', keys: 'Space', pad: 'A' } ],
 *   });
 *   const { THREE, scene, camera, heightAt, world, input, ui, sfx } = shell;                    // add your own meshes to scene, collide with world
 *   shell.follow(riderRoot, { distance: 6, height: 2.2 });                                      // camera.js third-person follow camera
 *   shell.onUpdate((dt) => { ...step the game... });                                            // fixed step, only while playing
 *   shell.onFrame((dt, shell, alpha) => { rider.applyTo(body, alpha); ...visual-only work... });    // every drawn frame; alpha 0..1 = how far between the last two fixed steps (smooth at any refresh rate)
 *   shell.onPlay(() => { ...a new run: reset the rider, rules.restart()... });                  // Play, and R
 *   shell.finish({ heading: 'Gold', medal: 'gold', rows: [['Time', '1:02.4'], ['Gates', '18 / 18']] });   // the results screen with Play again; shell.over = true
 *   shell.expose({ state: () => ({ time: rules.time }), actions: { restart: () => shell.restart() } });  // window.game for playtests and scorers (testhook.js)
 *
 * createShell({ course (a course.js createCourse result: terrain.height, heightAt and foliage.exclude default to it, so the bending piste stays clear: leave foliage.clearCenter
 *   out, it is a straight band along x = 0; a course below 8 m gets the sea under it, and alpine trees grow up to above the course's highest ground; on an alpine terrain the run is snow all the way down (a snowLine above its lowest ground is put under it); shell.course), title: '', subtitle: '', theme: 'glass' (ui.js themes), seed (?seed=N in the URL wins), fov: 58, near: 0.1, far: 4500, fixedStep: 1/60,
 *   sky: {} (createSky options; defaults golden hour: time 17.3, no day cycle, clouds 0.55, cascaded shadows) | false,
 *   hdri: false (a Poly Haven preset name: 'golden_hour', ... streamed in the background; the sky is lit without it) ,
 *   terrain: false | { ...createTerrainAsync options } (the shell awaits it; { height: (x, z) => y } makes your own ground), heightAt: (x, z) => y (ground without a terrain part),
 *   foliage: false | { ...createFoliage options }, weather: false | { ...createWeather options: type 'rain' | 'snow', intensity },
 *   post: {} (createPost options; default the 'photoreal' preset, no depth of field, no god rays) | 'cinematic' (a preset name) | false (plain renderer.render),
 *   audio: true | { ...createAudio options } | false, sfx: true (a sfx.js player; with audio it is audio.sfx), quality: { target: 60 },
 *   controls: [] (ui.js controls: the help screen, the key-hint chips and the touch controls), bindings: {} (game.js input actions, merged with the defaults; 'restart' is bound to R; 'jump' is Space, Z, K and pad A, NOT W or Up: those are forward / tuck here),
 *   input (your own game.js createInput), ui: {} (more createGameUI options), start: 'title' | 'play' ('?play=1' in the URL starts in the game) })
 * -> shell { THREE, renderer, scene, camera, quality, sky, terrain (or null), heightAt, world (collide.js), foliage, weather, post, audio, sfx, input, game (game.js: pause, step, time), ui, rng, seed,
 *   mats (materials.js createMaterials: textured PBR for everything you add: new THREE.Mesh(geo, shell.mats.get('wood')) instead of a flat MeshStandardMaterial({ color }); also createProp(name, { renderer, sky, materials: shell.mats })),
 *   cam (the follow camera, after follow()), state ('loading' | 'title' | 'playing' | 'paused' | 'over'), playing, over (bool),
 *   follow(target, opts) -> cam (createFollowCamera options: distance, height, pitch, ...), onUpdate(fn(dt, shell), { always: false }) -> off, onFrame(fn(dt, shell, alpha)) -> off, alpha (the last frame's position between fixed steps), onPlay(fn) -> off,
 *   restart() (a new run: hides the results, runs the onPlay handlers; one added while a run is on runs at once), finish(result) / result(result) (the results screen), track(promise, label) (the title's loading bar waits for it),
 *   warm() (compile shaders off the main thread: call it after adding big objects; frames are skipped meanwhile), expose({ state, actions, debug }) (the test hook), dispose() }
 * Defaults on every page: P and Esc pause (ui.js), R restarts, the loop pauses on a hidden tab, resize is handled, shaders warm before the first frame is drawn.
 *
 * API: createShell({ title, subtitle, theme: 'glass', course (a createCourse result: the ground, heightAt and foliage.exclude come from it), sky: {} | false, hdri: 'golden_hour' | false,
 *   terrain: { preset, size, height: (x, z) => y } | false, heightAt, foliage: {} | false, weather: { type: 'rain' | 'snow', intensity } | false, post: {} | 'cinematic' | false,
 *   controls: [{ action, label, keys, pad, touch }], bindings (game.js actions: jump is Space Z K pad A, R restarts), start: 'title' | 'play' }) -> Promise<shell>
 *   shell: THREE, renderer, scene, camera, heightAt, world (collide.js), sky, terrain, foliage, weather, post, audio, sfx, input (game.js createInput: down, pressed, axis by action), game, ui, rng, seed,
 *   mats (mats.get('wood' | 'snow' | 'stone'): textured PBR), course, cam, state ('loading' | 'title' | 'playing' | 'paused' | 'over'), playing, over
 *   shell.follow(target, { distance, height }) -> cam; onUpdate(fn(dt, shell)) -> off (fixed step, while playing); onFrame(fn(dt, shell, alpha)) -> off (every drawn frame);
 *   onPlay(fn) -> off (Play and R: reset the run); restart(); finish({ heading, medal, rows: [[label, value]] }) (results screen); track(promise, label);
 *   warm(); expose({ state, actions, debug }) (window.game: state, act, press, hold, pause, step, time: testhook.js); dispose()
 */
import * as THREE from 'three';
import { createSky } from './sky.js';
import { createMaterials } from './materials.js';
import { createPost } from './post.js';
import { createQuality } from './settings.js';
import { createGame, createInput, createRng, DEFAULT_BINDINGS } from './game.js';
import { createGameUI } from './ui.js';
import { exposeGame, testSeed } from './testhook.js';
import { createCollisionWorld } from './collide.js';
import { createFollowCamera } from './camera.js';
import { createAudio } from './audio.js';
import { createSfx } from './sfx.js';

const PAGE_CSS = 'html,body{margin:0;height:100%;overflow:hidden;background:#0d131c}canvas{display:block}';
const RESULT_CSS = `.lgs-result{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:var(--u-scrim,rgba(4,8,14,.6));z-index:60;font-family:var(--u-font,system-ui,sans-serif);color:var(--u-fg,#fff)}
.lgs-result[data-on="1"]{display:flex;pointer-events:auto}.lgs-card{min-width:min(420px,88vw);max-width:92vw;padding:28px 32px;border-radius:var(--u-radius,14px);background:var(--u-panel,rgba(12,16,26,.88));border:1px solid var(--u-line,rgba(255,255,255,.18));
box-shadow:var(--u-shadow,0 12px 40px rgba(0,0,0,.35));backdrop-filter:blur(var(--u-blur,12px));text-align:center}.lgs-card h2{margin:0 0 4px;font-size:34px;letter-spacing:var(--u-tracking,0);font-weight:var(--u-display-weight,800);color:var(--u-title,#fff)}
.lgs-card p{margin:0 0 16px;color:var(--u-muted,#cdd5e0)}.lgs-medal{display:inline-block;margin:6px 0 12px;padding:4px 14px;border-radius:999px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;background:var(--u-accent,#86ccff);color:var(--u-on-accent,#04121f)}
.lgs-medal[data-m="gold"]{background:#f5c542;color:#2a1e00}.lgs-medal[data-m="silver"]{background:#cfd6df;color:#1a2029}.lgs-medal[data-m="bronze"]{background:#c9803d;color:#241100}
.lgs-rows{display:grid;grid-template-columns:auto auto;gap:6px 24px;justify-content:center;margin:0 0 20px;text-align:left}.lgs-rows b{font-weight:700;text-align:right}.lgs-card button{font:inherit;font-weight:700;padding:10px 22px;border-radius:var(--u-radius,10px);border:0;cursor:pointer;background:var(--u-accent,#86ccff);color:var(--u-on-accent,#04121f)}`;

export async function createShell(opts = {}) {
  const o = { theme: 'glass', title: '', subtitle: '', seed: 1, fov: 58, near: 0.1, far: 4500, fixedStep: 1 / 60, sky: {}, hdri: false, terrain: false, foliage: false, weather: false, post: {}, audio: true, sfx: true,
    quality: {}, controls: [], bindings: {}, ui: {}, start: null, ...opts };
  // a course (course.js) is the ground, and the corridor kept clear of trees: given, it fills in what you did not say (terrain.height, heightAt, foliage.exclude) and stays on shell.course
  const course = o.course && typeof o.course.heightAt === 'function' ? o.course : null;
  if (course) {
    if (o.terrain && typeof o.terrain === 'object' && !o.terrain.height) o.terrain = { ...o.terrain, height: course.heightAt };
    if (typeof o.heightAt !== 'function') o.heightAt = course.heightAt;
    // a run that drops below the terrain's sea level (the default 0: course.js `top` 0 and a 0.2 drop is 160 m under it) was painted as sea floor, black, from 10 s into the run (alpine leg 6):
    // the sea goes under all of the ground, as terrain.js says a land with no sea should have it. And the alpine rules plant trees only below the terrain's treeline (its snow line + 40 m, the valley
    // floor: 44 m with the default sea), so a run laid at `top: 150` had no pine anywhere along it (alpine leg 7): with a course the treeline is above the course's highest ground
    let lo = Infinity, hi = -Infinity; for (let d = 0; d <= course.length + 10; d += 10) { const y = course.at(Math.min(d, course.length)).y; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (o.terrain && typeof o.terrain === 'object' && o.terrain.seaLevel === undefined && lo < 8) o.terrain = { ...o.terrain, seaLevel: lo - 40 };
    if (o.foliage && typeof o.foliage === 'object' && !o.foliage.rules && o.foliage.treeline === undefined && !(o.terrain && typeof o.terrain === 'object' && o.terrain.treeLine !== undefined)) o.foliage = { ...o.foliage, treeline: hi + 40 };
    if (o.foliage && typeof o.foliage === 'object' && !o.foliage.exclude) o.foliage = { ...o.foliage, exclude: course.exclude(3) };
    // an alpine terrain is snow down to its valley floor (terrain.js), so a course on it is a ski run, and a run is snow all the way down: a snow line the page set above the
    // run's lowest ground made the lower half grass and dirt (alpine leg 15: snowLine 230 over a run from 262 m to ~131 m). It goes SNOW_SURE under the run's foot (the drawn
    // snow fades in over a noisy band above the line, terrain.js); the pines keep growing to above the run's top (alpine rules plant up to the snow line + 40 m). Other presets
    // (a track, a trail) keep their snow line.
    const T = o.terrain && typeof o.terrain === 'object' ? o.terrain : null;
    const { SNOW_SURE } = T && T.preset === 'alpine' ? await import('./terrain.js') : { SNOW_SURE: 0 };
    if (T && T.preset === 'alpine' && Number.isFinite(T.snowLine) && T.snowLine > lo - SNOW_SURE) {
      console.info(`lens-shell: snowLine ${T.snowLine} m would leave part of the ski run bare (its lowest ground is ${Math.round(lo)} m): put at ${Math.round(lo - SNOW_SURE)} m so the whole run is drawn as snow`);
      o.terrain = { ...T, snowLine: lo - SNOW_SURE };
      if (o.foliage && typeof o.foliage === 'object' && !o.foliage.rules && o.foliage.treeline === undefined) o.foliage = { ...o.foliage, treeline: Math.max(hi, T.snowLine) + 40 };
    }
  }
  const q = new URLSearchParams(location.search);
  const seed = testSeed(o.seed); const rng = createRng(seed);
  const style = document.createElement('style'); style.textContent = PAGE_CSS + RESULT_CSS; document.head.appendChild(style);

  // the renderer, scene and camera
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true;
  // filmic tone mapping from the first line, before the sky and the terrain look at it (each warns when it is off and the picture would clip to white). The post stack, made below,
  // takes it over with its own preset and exposure; `post: false` keeps this one (exposure 0.6, sky.js's own advice for a plain renderer).
  renderer.toneMapping = o.toneMapping === false ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = o.post === false ? 0.6 : 1;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(o.fov, innerWidth / innerHeight, o.near, o.far);
  const quality = createQuality({ renderer, target: 60, setPixelRatio: false, ...(o.quality || {}) });
  const onResize = () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); };
  addEventListener('resize', onResize);

  // the sky and its light
  let sky = null;
  if (o.sky !== false) {
    const so = { time: 17.3, dayLength: 0, autoTime: false, clouds: 0.55, csm: true, ...o.sky };
    if (so.csm === true) so.csm = { camera, cascades: 3, maxFar: 180 }; else if (so.csm && !so.csm.camera) so.csm = { camera, ...so.csm };
    sky = createSky({ renderer, scene, ...so });
  }
  let hdriReady = Promise.resolve();
  if (o.hdri && sky) { const { loadHDRI } = await import('./assets.js'); hdriReady = loadHDRI(o.hdri, { renderer, scene, sky, resolution: '2k' }).catch(() => {}); }

  // sound (audio.js carries its own sfx player)
  const audio = o.audio === false ? null : createAudio({ sky, ...(o.audio && o.audio !== true ? o.audio : {}) });
  // audio.sfx only exists once the first click has started the sound, so `const { sfx } = shell` used to hold null for the whole run and every sfx.play threw (alpine leg 6):
  // shell.sfx is a stand-in that plays through audio.sfx when it exists and does nothing before
  const sfx = audio ? new Proxy({}, { get: (_, k) => { const s = audio.sfx; if (k === 'then') return undefined; if (!s) return () => null; const v = s[k]; return typeof v === 'function' ? v.bind(s) : v; } }) : (o.sfx ? createSfx() : null);

  // the ground, what grows on it, what falls on it
  let terrain = null, heightAt = typeof o.heightAt === 'function' ? o.heightAt : () => 0;
  if (o.terrain) { const { createTerrainAsync } = await import('./terrain.js'); terrain = await createTerrainAsync({ renderer, scene, camera, seed, water: false, ...o.terrain }); heightAt = (x, z) => terrain.heightAt(x, z); }
  const world = createCollisionWorld({ heightAt });
  let foliage = null;
  if (o.foliage) { const { createFoliage } = await import('./foliage.js'); foliage = createFoliage({ renderer, scene, heightAt, seed, ...(o.foliage === true ? {} : o.foliage) }); world.add(foliage); }
  let weather = null;
  if (o.weather) { const { createWeather } = await import('./weather.js'); weather = createWeather({ scene, camera, sky, heightAt, audio, ...(o.weather === true ? {} : o.weather) }); }

  // the picture
  const postOpts = typeof o.post === 'string' ? { preset: o.post } : o.post;
  const post = o.post === false ? null : createPost({ renderer, scene, camera, sky, preset: 'photoreal', dof: false, godRays: 0, ...postOpts });

  // input, loop, UI
  // jump without W and Up: in a 3D game those are forward / tuck / throttle (game.js's platformer defaults put jump on them too, so W tucked AND jumped: alpine leg 9, 2026-12-07)
  const input = o.input || createInput({ bindings: { restart: ['KeyR'], jump: DEFAULT_BINDINGS.jump.filter((k) => k !== 'KeyW' && k !== 'ArrowUp'), ...(o.bindings || {}) } });
  const updaters = [], always = [], frames = [], plays = [];
  const mats = createMaterials({ renderer }); // procedural PBR (textures are drawn the first time a name is asked for): mats.get('wood'), mats.get('snow', { mapping: 'world' }) ...
  const shell = { THREE, renderer, scene, camera, quality, sky, terrain, heightAt, world, foliage, weather, post, audio, sfx, input, mats, rng, seed, cam: null, over: false, ui: null, game: null, alpha: 0, course };
  const tick = (dt) => {
    for (const f of always) f(dt, shell);
    if (!shell.ui.playing || shell.over) return;
    if (input.pressed('restart')) { shell.restart(); return; }
    for (const f of updaters) f(dt, shell);
  };
  let last = performance.now(), compiling = null;
  const draw = (alpha = 0) => {
    shell.alpha = alpha;
    const now = performance.now(); const dt = Math.min(Math.max((now - last) * 0.001, 0), 1 / 25); last = now;
    quality.update();
    if (compiling) return;
    const live = shell.ui && !shell.ui.paused, fdt = live ? dt : 0;
    if (live) for (const f of frames) f(dt, shell, alpha);
    if (shell.cam) shell.cam.update(fdt);
    if (sky) sky.update(fdt, camera);
    if (terrain) terrain.update(fdt, camera);
    if (foliage) foliage.update(fdt, camera);
    if (weather) weather.update(fdt, camera);
    if (audio) audio.update(fdt, camera);
    if (post) post.render(fdt); else renderer.render(scene, camera);
    window.__frames = (window.__frames || 0) + 1;
  };
  const game = createGame({ canvas: renderer.domElement, context: null, input, fixedStep: o.fixedStep, update: tick, render: draw });
  const ui = createGameUI({ theme: o.theme, title: o.title, subtitle: o.subtitle, camera, game, quality, audio, sfx, controls: o.controls, start: o.start || (q.has('play') ? 'play' : 'title'), ...(o.ui || {}) });
  shell.ui = ui; shell.game = game;

  // the results screen
  const overlay = document.createElement('div'); overlay.className = 'lgs-result'; (ui.root || document.body).appendChild(overlay);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  shell.finish = shell.result = (r = {}) => {
    shell.over = true;
    overlay.innerHTML = `<div class="lgs-card" role="dialog" aria-label="${esc(r.heading || 'Results')}"><h2>${esc(r.heading || 'Finished')}</h2>${r.subtitle ? `<p>${esc(r.subtitle)}</p>` : ''}` +
      (r.medal ? `<div class="lgs-medal" data-m="${esc(r.medal)}">${esc(r.medal)}</div>` : '') +
      `<div class="lgs-rows">${(r.rows || []).map(([k, v]) => `<span>${esc(k)}</span><b>${esc(v)}</b>`).join('')}</div><button type="button" data-again>${esc(r.again || 'Play again')}</button></div>`;
    overlay.dataset.on = '1'; overlay.querySelector('[data-again]').addEventListener('click', () => shell.restart());
    return shell;
  };
  shell.restart = () => { shell.over = false; overlay.dataset.on = '0'; overlay.innerHTML = ''; for (const f of plays) f(shell); return shell; };

  // the public surface
  const on = (list, fn) => { list.push(fn); return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }; };
  shell.onUpdate = (fn, { always: al = false } = {}) => on(al ? always : updaters, fn);
  shell.onFrame = (fn) => on(frames, fn);
  // a handler added while a run is on (a page still awaiting a download when Play was pressed: alpine leg 12) runs at once, so that run is reset too; on the title or the results it waits for Play
  shell.onPlay = (fn) => { const off = on(plays, fn); if (shell.state === 'playing' || shell.state === 'paused') fn(shell); return off; };
  shell.follow = (target, fo = {}) => { shell.cam = createFollowCamera({ camera, target, heightAt, dom: renderer.domElement, world, ...fo }); if (post && post.setFocus) post.setFocus(shell.cam); shell.cam.update(0); return shell.cam; };
  shell.track = (p, label) => ui.loading.track(p, label);
  shell.warm = () => { const p = renderer.compileAsync(scene, camera).catch(() => {}); compiling = p; p.then(() => { if (compiling === p) compiling = null; }); return p; };
  Object.defineProperty(shell, 'playing', { get: () => ui.playing && !shell.over, enumerable: true });
  Object.defineProperty(shell, 'state', { get: () => (shell.over ? 'over' : ui.paused ? 'paused' : ui.state === 'hud' ? 'playing' : ui.state === 'loading' ? 'loading' : 'title'), enumerable: true });
  ui.on('play', () => { if (audio) audio.start(); shell.restart(); });
  Promise.resolve(hdriReady).then(() => shell.warm());
  shell.warm();

  // the test hook: window.game (state, press, hold, step, pause ...) with the shell's own keys merged into what the game gives
  let extra = { state: () => ({}), actions: {}, debug: {} };
  const hook = () => exposeGame({ game, seed, input, name: o.title || document.title, debug: { renderer, scene, camera, sky, post, THREE, shell, ...extra.debug },
    state: () => ({ scene: shell.state, over: shell.over, ...extra.state() }), actions: { restart: () => shell.restart(), ...extra.actions } });
  hook();
  shell.expose = (e = {}) => { extra = { state: e.state || extra.state, actions: e.actions || extra.actions, debug: e.debug || extra.debug }; hook(); return shell; };

  shell.dispose = () => { removeEventListener('resize', onResize); game.stop && game.stop(); renderer.setAnimationLoop(null); renderer.dispose(); overlay.remove(); style.remove(); };
  return shell;
}
