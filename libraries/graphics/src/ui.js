/**
 * lens-graphics/ui.js: a themeable game UI kit for any game (open world, shooter, racing, platformer, puzzle). Plain DOM, no three.js import, one stylesheet.
 *
 * Gives a title screen (Play / Continue / Settings), a loading screen with REAL progress, a pause menu (Esc, P, gamepad Start: Resume / Settings / Controls /
 * Quit to title), HUD slots that never overlap, key-hint chips that fade once each control is used, world-anchored prompts ("E  Enter jeep"), toasts, objectives,
 * a hurt vignette, a crosshair, bars (health / stamina / ammo) and a speedometer gauge, touch controls on phones and gamepad navigation of every menu.
 * Settings opens settings.js createSettings (made for you, or yours). Themes: glass, tactical, fantasy, arcade, minimal (CSS custom properties --u-*).
 *
 *   import { createGameUI } from 'lens-graphics/ui.js';
 *   const ui = createGameUI({ theme: 'glass', title: 'ISLAND', subtitle: 'Find the lighthouse', camera, game,   // game: game.js, paused while the menu is up
 *     controls: [{ action: 'move', label: 'Move', keys: 'WASD', pad: 'LS', touch: 'stick' }, { action: 'look', label: 'Look', keys: 'Mouse', pad: 'RS', touch: 'drag' },
 *                { action: 'jump', label: 'Jump', keys: 'Space', pad: 'A', touch: 'button' }, { action: 'use', label: 'Interact', keys: 'E', pad: 'X', touch: 'button' }] });
 *   ui.loading.track(terrainReady, 'Terrain');  ui.loading.track((report) => buildTrees(report), 'Forest');   // the title shows the bar; Play waits for it
 *   ui.hud.add('top-right', map.element);                            // minimap.js (or any element) sits in a slot instead of floating
 *   const hp = ui.bar({ label: 'Health', value: 100, color: 'good' }), speed = ui.gauge({ max: 160, unit: 'km/h' });
 *   const enter = ui.prompt({ action: 'use', text: 'Enter jeep', at: jeep.position, range: 8 });
 *   ui.on('play', () => start()); ui.on('pause', () => music.duck());  if (ui.playing) movePlayer(dt);   // gate gameplay input on ui.playing
 *   hp.set(62); ui.hurt(0.5); speed.set(jeep.speed * 3.6); ui.toast('Checkpoint', { kind: 'good' }); ui.objective('Reach the tower').done();
 *
 * createGameUI({ theme: 'glass' (name or { ...tokens }; UI_THEMES lists them), tokens: {} (override any token, e.g. { accent: '#f0a' }), title: '', subtitle: '',
 *   controls: [] ({ action, label, keys ('WASD' | 'Space' | 'E' | 'Shift' | 'Mouse' | 'Mouse0' | ['KeyW', ...]: names or KeyboardEvent.code), pad ('A' 'B' 'X' 'Y'
 *     'LB' 'RB' 'LT' 'RT' 'LS' 'RS' 'Start' 'Up'...), touch ('stick' | 'drag' | 'button' | text), hint: true (chip), uses: hintUses }; keys/pad come from
 *     input.bindings[action] when missing), start: 'title' ('loading': loading screen first, then title; 'play': straight in after loading; 'none'),
 *   continue: false (true shows Continue; 'play' then gets { continued: true }), playLabel: 'Play', extra: null (element or HTML under the title buttons),
 *   tips: [] (lines rotated on the loading screen), settings: undefined (a createSettings object; undefined makes one with the options below; 'mini' a small
 *     built-in screen (theme, volume, reduced motion, hints) saved under 'lens-ui'; false hides Settings), input (game.js: bindings, hold() for touch),
 *   quality, camera, audio, stats, juice (passed to the createSettings it makes; it wears this UI's theme through settings.setTheme), sfx (a lens sfx.js
 *   player) or mixer (lens mixer.js: its mixer.sfx() is used): ui-hover / ui-click / ui-confirm / ui-back / ui-error on the ui bus (hover and keyboard / pad
 *   moves, clicks, Play / Resume, Back / Quit / closing, a 'bad' toast or a failed loading task); silent without either, game (game.js: game.paused follows the pause menu), onPause(paused),
 *   pointerLock: null (element: locked on Play / Resume, losing the lock opens the pause menu), pauseOnHidden: true (tab hidden -> pause), hints: true,
 *   hintTime: 20 (s of play before all chips fade), hintUses: 1, touch: 'auto' (on a coarse pointer or the first touch; true; false), crosshair: false
 *   ('dot' | 'cross' | 'circle'), canvas: null (prompts project into its rect; else the window), maxToasts: 4, parent: document.body })
 * -> ui { state ('title' | 'loading' | 'hud' | 'pause'), playing (in the HUD, not paused), paused, device ('keys' | 'pad' | 'touch'), root, settings,
 *   play(), pause(), resume(), quit() (to title), show(screen), openSettings(), openControls(), setTitle(title, subtitle), setTheme(name | tokens, overrides),
 *   sound(name) ('hover' | 'click' | 'confirm' | 'back' | 'error': plays ui-<name>),
 *   on(event, fn) -> off (events: play ({ continued }), pause, resume, quit, settings, loaded, device (name), change (key, value: mini settings / theme),
 *     action (action, down: touch buttons), look (dx, dy: touch drag)), update(dt, camera) (optional: prompts follow this camera now; a frame loop runs anyway),
 *   loading { track(promise | (report(0..1)) => promise, label, weight = 1) -> the promise, set(0..1, label) (manual progress), progress, done, ready() -> Promise,
 *     show(), hide() },
 *   hud { add(slot, element | text, { order }) -> element, slot(name) -> element }   slots: top-left top-center top-right center bottom-left bottom-center
 *     bottom-right; a grid, so widgets never overlap; on phones top-center drops below the corners and the bottom row rises above the touch controls,
 *   hints { show() (all chips again), hide(), used(action) }, prompt({ text, action | key, pad, at (Vector3 | Object3D | { x, y } screen px | () => any),
 *     camera, range: Infinity (m from `from`; fades out over its last 20%), from: camera (Vector3 | Object3D: the player, for 'near the jeep'), offset: [0, -8], occlude ((worldPoint, camera) => bool, checked every 6th frame), onPress })
 *     -> { set({ text, at, ... }), show(), hide(), remove(), element }   (tappable on touch: onPress or the action's key),
 *   toast(text, { kind: 'info' | 'good' | 'warn' | 'bad', icon, time: 3 }) -> { close() }, objective(text, { label: 'Objective', detail })
 *     -> { set(text, detail), done() (ticks, fades after 2.5 s), remove() }, hurt(amount 0.5) (red flash), vignette(level 0..1) (lasting, e.g. low health),
 *   crosshair(style 'cross' | 'dot' | 'circle' | false, { color, gap }) -> { set(style), spread(px), hit() }, bar({ label, value: 100, max: 100, color: 'good'
 *     ('good' | 'warn' | 'bad' | 'accent' | CSS), slot: 'bottom-left', segments: 0 (ammo pips), format: (v, max) => text, low: 0.25, width: 220 })
 *     -> { set(value, max?), value, remove() }, gauge({ max: 200, unit: 'km/h', label, redline: 0.8, ticks: 11, size: 150, slot: 'bottom-right' })
 *     -> { set(value), gear(text), remove() }, touch { enabled, vector { x, y } (stick -1..1), look() -> { x, y } (drag px since last call), down(action), show(on) },
 *   destroy() }
 * Touch buttons and the stick press the control's first key (synthetic keydown/keyup that carry .code) or input.hold(action) when an input is given, so a page
 * that reads keys works on a phone unchanged. Esc is the UI's: a page that also opens its own menu on Esc should stop doing so.
 *
 * API: createGameUI({ theme: 'glass', tokens, title, subtitle, playLabel, controls: [{ action, label, keys, pad, touch }], start: 'title' | 'play', pointerLock, camera, audio, quality }) -> ui
 *   (createShell makes one: shell.ui) ui: state 'title' | 'loading' | 'hud' | 'pause', playing, paused, device, on('play' | 'pause' | 'resume' | 'quit', fn) -> off,
 *   loading.track(promise, label) -> promise, hud.add(slot, element | text) -> element (slots: top-left top-center top-right center bottom-left bottom-center),
 *   toast(text, { kind: 'info' | 'good' | 'warn' | 'bad', time: 3 }) -> { close() }, objective(text, { detail }) -> { set(text, detail), done(), remove() },
 *   bar({ label, value, max, color, segments, slot }) -> { set(value, max), remove() }, gauge({ max, unit: 'km/h', label, slot }) -> { set(value), gear(text), remove() },
 *   crosshair(style) -> { set, spread, hit() }, hurt(amount), vignette(level), touch { vector, down(action) }
 */
import { createSettings } from './settings.js';

const hasDom = typeof document !== 'undefined';
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const COND = `"Bahnschrift", "DIN Alternate", "DIN Condensed", "Roboto Condensed", "Arial Narrow", ${SANS}`;
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
const MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

// Every theme sets every token; text pairs (fg / muted on panel and scrim, onAccent on accent, keyFg on keyBg) are WCAG AA over any backdrop.
export const UI_THEMES = {
  glass: { font: SANS, display: SANS, displayWeight: 800, case: 'none', tracking: '-0.02em', btnTracking: '0', fg: '#f6f8fc', muted: '#cdd5e0', title: '#ffffff',
    panel: 'rgba(12,16,26,.82)', line: 'rgba(255,255,255,.18)', accent: '#86ccff', onAccent: '#04121f', good: '#5be38d', warn: '#ffc24d', bad: '#ff6363',
    radius: '14px', blur: '18px', shadow: '0 12px 40px rgba(0,0,0,.35)', scrim: 'rgba(4,8,14,.72)', keyBg: '#f6f8fc', keyFg: '#0a0e16', trough: 'rgba(255,255,255,.14)',
    loadBg: 'radial-gradient(ellipse at 50% 40%, #17263d 0%, #070b12 70%)', titleShadow: '0 4px 30px rgba(0,0,0,.45)', btnShadow: 'none', menuAccent: '#86ccff' },
  tactical: { font: COND, display: COND, displayWeight: 700, case: 'uppercase', tracking: '0.06em', btnTracking: '0.1em', fg: '#eaeedd', muted: '#bcc4a9', title: '#f2f6e4',
    panel: 'rgba(11,14,9,.88)', line: 'rgba(196,220,140,.34)', accent: '#c6ef4e', onAccent: '#0c1204', good: '#9be15d', warn: '#f2b632', bad: '#ff5a4a',
    radius: '2px', blur: '6px', shadow: '0 8px 30px rgba(0,0,0,.5)', scrim: 'rgba(5,7,4,.76)', keyBg: '#eaeedd', keyFg: '#10140a', trough: 'rgba(198,239,78,.16)',
    loadBg: 'repeating-linear-gradient(0deg, rgba(198,239,78,.05) 0 1px, transparent 1px 4px), #0a0d08', titleShadow: '0 2px 0 rgba(0,0,0,.6)', btnShadow: 'none', menuAccent: '#c6ef4e' },
  fantasy: { font: SERIF, display: SERIF, displayWeight: 700, case: 'none', tracking: '0.02em', btnTracking: '0.02em', fg: '#f8efdc', muted: '#e0d0ab', title: '#f6d58e',
    panel: 'rgba(30,20,12,.88)', line: 'rgba(232,190,110,.46)', accent: '#e9b95c', onAccent: '#2a1906', good: '#8fd27a', warn: '#f0b44a', bad: '#ef6a55',
    radius: '6px', blur: '8px', shadow: '0 12px 40px rgba(0,0,0,.5)', scrim: 'rgba(16,9,3,.72)', keyBg: '#f2e4c4', keyFg: '#2a1906', trough: 'rgba(232,190,110,.2)',
    loadBg: 'radial-gradient(ellipse at 50% 35%, #3a2614 0%, #120a05 75%)', titleShadow: '0 2px 0 #4a2d0e, 0 6px 30px rgba(0,0,0,.6)', btnShadow: 'inset 0 0 0 1px rgba(255,220,150,.08)', menuAccent: '#e9b95c' },
  arcade: { font: MONO, display: MONO, displayWeight: 800, case: 'uppercase', tracking: '0.04em', btnTracking: '0.08em', fg: '#ffffff', muted: '#dcd6ff', title: '#ffe14d',
    panel: 'rgba(22,10,44,.92)', line: '#ff4fae', accent: '#ffe14d', onAccent: '#1d0838', good: '#4dffa6', warn: '#ffb84d', bad: '#ff4f6d',
    radius: '0px', blur: '0px', shadow: '6px 6px 0 rgba(0,0,0,.45)', scrim: 'rgba(14,4,30,.72)', keyBg: '#ffe14d', keyFg: '#1d0838', trough: 'rgba(255,255,255,.16)',
    loadBg: '#12062a', titleShadow: '4px 4px 0 #ff4fae, 8px 8px 0 rgba(0,0,0,.35)', btnShadow: '4px 4px 0 #ff4fae', menuAccent: '#ffe14d' },
  minimal: { font: SANS, display: SANS, displayWeight: 650, case: 'none', tracking: '-0.03em', btnTracking: '0', fg: '#14171c', muted: '#454c58', title: '#0d0f12',
    panel: 'rgba(255,255,255,.92)', line: 'rgba(0,0,0,.12)', accent: '#14171c', onAccent: '#ffffff', good: '#1f8a4c', warn: '#b86b00', bad: '#c62828',
    radius: '10px', blur: '14px', shadow: '0 8px 30px rgba(0,0,0,.14)', scrim: 'rgba(246,247,249,.84)', keyBg: '#14171c', keyFg: '#ffffff', trough: 'rgba(0,0,0,.1)',
    loadBg: '#f3f4f6', titleShadow: 'none', btnShadow: 'none', menuAccent: '#f2f3f5' },
};
const SLOTS = ['top-left', 'top-center', 'top-right', 'center', 'bottom-left', 'bottom-center', 'bottom-right'];
const KEYNAME = { Space: 'Space', Shift: 'Shift', ShiftLeft: 'Shift', ShiftRight: 'Shift', Control: 'Ctrl', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', Alt: 'Alt', AltLeft: 'Alt',
  AltRight: 'Alt', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', Escape: 'Esc', Tab: 'Tab', Backspace: '⌫', Wheel: 'Wheel' };
const ALIAS = { space: 'Space', shift: 'Shift', ctrl: 'Control', control: 'Control', alt: 'Alt', enter: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab', up: 'ArrowUp',
  down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', lmb: 'Mouse0', click: 'Mouse0', rmb: 'Mouse2', mmb: 'Mouse1', mouse: 'Mouse', wheel: 'Wheel', scroll: 'Wheel', backspace: 'Backspace' };
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right'];
const PAD_ALIAS = { L1: 'LB', R1: 'RB', L2: 'LT', R2: 'RT', L3: 'LS', R3: 'RS', Cross: 'A', Circle: 'B', Square: 'X', Triangle: 'Y', Back: 'Select', Menu: 'Start', Options: 'Start' };
const PS = { A: '✕', B: '○', X: '□', Y: '△', LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', Start: 'Options', Select: 'Share' };
const ICON = {
  mouse: (b) => `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="1.5" width="9" height="13" rx="4.5" fill="none" stroke="currentColor" stroke-width="1.5"/>${b === 0 ? '<path d="M8 1.5A4.5 4.5 0 0 0 3.5 6v1H8z" fill="currentColor"/>' : b === 2 ? '<path d="M8 1.5A4.5 4.5 0 0 1 12.5 6v1H8z" fill="currentColor"/>' : '<path d="M8 3.5v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'}</svg>`,
  stick: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.4" fill="currentColor"/><path d="M8 .8l2 2.4H6zM8 15.2l2-2.4H6zM.8 8l2.4-2v4zM15.2 8l-2.4-2v4z" fill="currentColor"/></svg>',
  drag: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h12M2 8l2.5-2.5M2 8l2.5 2.5M14 8l-2.5-2.5M14 8l-2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  tap: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="9" r="2.6" fill="currentColor"/><path d="M3.6 6.2a5 5 0 0 1 8.8 0M1.6 4.6a7.6 7.6 0 0 1 12.8 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="3" width="2.6" height="10" rx="1" fill="currentColor"/><rect x="9.4" y="3" width="2.6" height="10" rx="1" fill="currentColor"/></svg>',
};

const normKey = (k) => {
  k = String(k);
  if (ALIAS[k.toLowerCase()]) return ALIAS[k.toLowerCase()];
  if (k.length === 1 && /[a-z]/i.test(k)) return 'Key' + k.toUpperCase();
  if (k.length === 1 && /\d/.test(k)) return 'Digit' + k;
  return k;
};
const normKeys = (x) => (x == null ? [] : (Array.isArray(x) ? x : String(x).split(/[\s,/]+/)).filter(Boolean).flatMap((k) =>
  k === 'WASD' ? ['KeyW', 'KeyA', 'KeyS', 'KeyD'] : /^arrows$/i.test(k) ? ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'] : [normKey(k)]));
const keyMatch = (code, k) => code === k || (/^(Shift|Control|Alt|Meta)$/.test(k) && code.startsWith(k));
const keyName = (c) => KEYNAME[c] || c.replace(/^(Key|Digit|Numpad)/, '');
const keyChar = (c) => (/^Key/.test(c) ? c.slice(3).toLowerCase() : /^Digit/.test(c) ? c.slice(5) : c === 'Space' ? ' ' : /^(Shift|Control|Alt)/.test(c) ? c.replace(/(Left|Right)$/, '') : c);
const normPad = (x) => (x == null ? [] : Array.isArray(x) ? x : String(x).split(/[\s,/]+/)).filter(Boolean).map((p) => { p = String(p).replace(/^Pad/, ''); return PAD_ALIAS[p] || p; });
const kebab = (s) => s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());

let cssDone = false;
function css() {
  if (cssDone || !hasDom) return; cssDone = true;
  const s = document.createElement('style'); s.id = 'lgu-css';
  s.textContent = `.lgu{position:fixed;inset:0;z-index:30;pointer-events:none;font-family:var(--u-font);color:var(--u-fg);line-height:1.3;-webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;--u-pad:clamp(12px,2.2vw,24px)}
.lgu *{box-sizing:border-box}.lgu button{font:inherit;color:inherit}
.lgu-hud,.lgu-touch{isolation:isolate}.lgu-hud{position:absolute;inset:0;transition:opacity .4s}.lgu:not([data-screen=hud]):not([data-screen=pause]) .lgu-hud{opacity:0;visibility:hidden}
.lgu-grid{position:absolute;inset:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto) minmax(0,1fr);grid-template-rows:auto 1fr auto;gap:12px;
 padding:max(var(--u-pad),env(safe-area-inset-top)) max(var(--u-pad),env(safe-area-inset-right)) max(var(--u-pad),env(safe-area-inset-bottom)) max(var(--u-pad),env(safe-area-inset-left))}
.lgu-s{display:flex;flex-direction:column;gap:10px;min-width:0}.lgu-s:empty{display:none}
.lgu-s[data-slot=top-left]{grid-area:1/1;align-items:flex-start;align-self:start}.lgu-s[data-slot=top-center]{grid-area:1/2;align-items:center;align-self:start}
.lgu-s[data-slot=top-right]{grid-area:1/3;align-items:flex-end;align-self:start}.lgu-s[data-slot=center]{grid-area:2/2;align-items:center;align-self:center;padding-top:16vh}
.lgu-s[data-slot=bottom-left]{grid-area:3/1;align-items:flex-start;align-self:end}.lgu-s[data-slot=bottom-center]{grid-area:3/2;align-items:center;align-self:end}
.lgu-s[data-slot=bottom-right]{grid-area:3/3;align-items:flex-end;align-self:end}
.lgu.touch-on .lgu-grid{padding-bottom:calc(max(var(--u-pad),env(safe-area-inset-bottom)) + 196px)}
@media (max-width:640px){.lgu-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-rows:auto auto 1fr auto auto;gap:8px}
 .lgu-s[data-slot=top-left]{grid-area:1/1}.lgu-s[data-slot=top-right]{grid-area:1/2}.lgu-s[data-slot=top-center]{grid-area:2/1/3/3}.lgu-s[data-slot=center]{grid-area:3/1/4/3}
 .lgu-s[data-slot=bottom-center]{grid-area:4/1/5/3}.lgu-s[data-slot=bottom-left]{grid-area:5/1}.lgu-s[data-slot=bottom-right]{grid-area:5/2}}
.lgu-card,.lgu-obj,.lgu-bar,.lgu-toast,.lgu-chip,.lgu-pr,.lgu-panel,.lgu-btn,.lgu-gauge{background:var(--u-panel);border:1px solid var(--u-line);-webkit-backdrop-filter:blur(var(--u-blur));backdrop-filter:blur(var(--u-blur))}
.lgu-card{padding:8px 12px;border-radius:var(--u-radius);font-size:14px;font-weight:600}
.lgu-scr{position:absolute;inset:0;pointer-events:auto;opacity:0;visibility:hidden;transition:opacity .45s ease,visibility 0s linear .45s}.lgu-scr.on{opacity:1;visibility:visible;transition:opacity .45s ease}
.lgu-title{display:flex;align-items:center;background:linear-gradient(90deg,var(--u-scrim) 0,var(--u-scrim) 34%,transparent 78%)}
.lgu-title-in{padding:var(--u-pad) clamp(20px,7vw,110px);width:min(680px,100%);display:flex;flex-direction:column;gap:10px}
.lgu-h1{margin:0;font:var(--u-display-weight) clamp(40px,7.5vw,96px)/.95 var(--u-display);text-transform:var(--u-case);letter-spacing:var(--u-tracking);color:var(--u-title);text-shadow:var(--u-title-shadow);overflow-wrap:anywhere}
.lgu-sub{margin:4px 0 18px;font-size:clamp(15px,1.6vw,19px);line-height:1.45;color:var(--u-muted);max-width:42ch}
.lgu-menu{display:flex;flex-direction:column;gap:10px;width:min(320px,100%)}
.lgu-btn{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:48px;padding:12px 18px;border-radius:var(--u-radius);font-size:17px;font-weight:650;text-align:left;cursor:pointer;
 text-transform:var(--u-case);letter-spacing:var(--u-btn-tracking);box-shadow:var(--u-btn-shadow);transition:transform .15s,border-color .15s,background .15s}
.lgu-btn.pri{background:var(--u-accent);color:var(--u-on-accent);border-color:transparent}.lgu-btn:hover{border-color:var(--u-accent);transform:translateX(3px)}
.lgu-btn:focus{outline:none}.lgu-btn:focus-visible,.lgu-kb .lgu-btn:focus,.lgu-kb .lgu-seg button:focus,.lgu-seg button:focus-visible,.lgu-sw:focus-visible,.lgu-kb .lgu-sw:focus,.lgu-range:focus-visible{outline:3px solid var(--u-accent);outline-offset:3px}
.lgu-chev{opacity:.7;font-size:20px;line-height:1}
.lgu-extra{margin-top:12px;color:var(--u-muted);font-size:13px}
.lgu-tload{position:absolute;left:clamp(20px,7vw,110px);right:clamp(20px,7vw,110px);bottom:max(var(--u-pad),env(safe-area-inset-bottom));display:flex;align-items:center;gap:12px;font-size:13px;color:var(--u-muted);transition:opacity .4s}
.lgu-tload .lgu-track{flex:1;max-width:320px;height:4px}.lgu-tload.done{opacity:0}
.lgu-track{position:relative;overflow:hidden;border-radius:99px;background:var(--u-trough)}.lgu-track>i{position:absolute;inset:0;background:var(--u-accent);transform-origin:left;transform:scaleX(0)}
.lgu-load{display:grid;place-items:center;background:var(--u-load-bg)}.lgu-load-in{width:min(520px,calc(100% - 48px));display:flex;flex-direction:column;gap:12px}
.lgu-load-t{font:var(--u-display-weight) clamp(22px,4vw,34px)/1.1 var(--u-display);text-transform:var(--u-case);letter-spacing:var(--u-tracking);color:var(--u-title)}
.lgu-load .lgu-track{height:8px}.lgu-load-r{display:flex;justify-content:space-between;gap:12px;font-size:14px;color:var(--u-muted);font-variant-numeric:tabular-nums}
.lgu-load-tip{margin-top:18px;font-size:14px;line-height:1.5;color:var(--u-muted);min-height:3em}
.lgu-pause{display:grid;place-items:center;background:var(--u-scrim);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.lgu-pause.sub .lgu-panel{visibility:hidden}
.lgu-panel{width:min(440px,calc(100% - 32px));max-height:calc(100% - 32px);overflow:auto;padding:24px;border-radius:calc(var(--u-radius) + 4px);box-shadow:var(--u-shadow)}
.lgu-h2{margin:0 0 18px;font:var(--u-display-weight) 28px/1.1 var(--u-display);text-transform:var(--u-case);letter-spacing:var(--u-tracking);color:var(--u-title)}
.lgu-panel .lgu-menu{width:100%}.lgu-panel .lgu-back{margin-top:16px}
.lgu-rows{display:flex;flex-direction:column}.lgu-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid var(--u-line);font-size:15px;font-weight:600}
.lgu-row:last-child{border-bottom:0}.lgu-row .lgu-none{color:var(--u-muted)}
.lgu-seg{display:flex;flex-wrap:wrap;gap:4px;padding:3px;border-radius:calc(var(--u-radius) * .7 + 2px);background:var(--u-trough);margin-bottom:10px}
.lgu-seg button{flex:1;border:0;background:none;padding:7px 10px;border-radius:calc(var(--u-radius) * .7);font-size:13px;font-weight:700;cursor:pointer;color:var(--u-fg);text-transform:var(--u-case);letter-spacing:var(--u-btn-tracking)}
.lgu-seg button[aria-pressed=true]{background:var(--u-accent);color:var(--u-on-accent)}.lgu-row .lgu-seg{margin:0;flex:0 1 auto}
.lgu-sw{width:46px;height:26px;border-radius:13px;border:0;background:var(--u-trough);position:relative;cursor:pointer;flex:none}.lgu-sw::after{content:"";position:absolute;left:3px;top:3px;width:20px;height:20px;border-radius:50%;background:var(--u-fg);transition:left .15s}
.lgu-sw[aria-checked=true]{background:var(--u-accent)}.lgu-sw[aria-checked=true]::after{left:23px;background:var(--u-on-accent)}.lgu-range{accent-color:var(--u-accent);width:150px}
.lgu-g{display:inline-flex;align-items:center;gap:4px;flex:none}
.lgu-k{display:inline-grid;place-items:center;min-width:26px;height:26px;padding:0 7px;border-radius:6px;background:var(--u-key-bg);color:var(--u-key-fg);font:700 12px/1 ${SANS};letter-spacing:0;text-transform:none;box-shadow:0 2px 0 rgba(0,0,0,.3);white-space:nowrap}
.lgu-k svg{width:16px;height:16px}.lgu-k.ic{padding:0 5px}.lgu-k.pad{width:26px;padding:0;border-radius:50%;color:#fff;font-size:12px}.lgu-k.pill{border-radius:13px}
.lgu-k[data-b=A]{background:#1e7d32}.lgu-k[data-b=B]{background:#c62828}.lgu-k[data-b=X]{background:#1f5fbf}.lgu-k[data-b=Y]{background:#f2c12e;color:#1b1400}
.lgu-k.ps[data-b=A]{background:#2f5fb8;color:#fff}.lgu-k.ps[data-b=B]{background:#c62828}.lgu-k.ps[data-b=X]{background:#a8327a}.lgu-k.ps[data-b=Y]{background:#18766a;color:#fff}
.lgu-k.stick{border-radius:50%;width:26px;padding:0;box-shadow:inset 0 0 0 2px var(--u-key-fg),0 2px 0 rgba(0,0,0,.3)}
.lgu-hints{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:min(760px,100%)}
.lgu-chip{display:inline-flex;align-items:center;gap:8px;padding:5px 12px 5px 5px;border-radius:calc(var(--u-radius) * 2);font-size:13px;font-weight:650;letter-spacing:var(--u-btn-tracking);text-transform:var(--u-case);transition:opacity .6s,transform .6s,border-color .2s}
.lgu-chip.used{border-color:var(--u-good)}.lgu-chip.used .lgu-chip-l::after{content:" \\2713";color:var(--u-good)}.lgu-chip.gone{opacity:0;transform:translateY(8px) scale(.96)}
.lgu-toasts{display:flex;flex-direction:column;align-items:center;gap:8px;width:100%}
.lgu-toast{--c:var(--u-accent);display:flex;align-items:center;gap:10px;max-width:min(420px,100%);padding:10px 16px;border-radius:var(--u-radius);border-left:4px solid var(--c);font-size:14px;font-weight:600;box-shadow:var(--u-shadow);animation:lgu-in .3s ease both;transition:opacity .4s,transform .4s}
.lgu-toast[data-kind=good]{--c:var(--u-good)}.lgu-toast[data-kind=warn]{--c:var(--u-warn)}.lgu-toast[data-kind=bad]{--c:var(--u-bad)}.lgu-toast.out{opacity:0;transform:translateY(-6px)}
.lgu-toast-i{font-size:18px;line-height:1}@keyframes lgu-in{from{opacity:0;transform:translateY(-8px)}}
.lgu-objs{display:flex;flex-direction:column;gap:8px}.lgu-objs:empty{display:none}
.lgu-obj{padding:9px 14px 10px;border-radius:var(--u-radius);max-width:min(300px,100%);transition:opacity .5s}.lgu-obj-t{font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--u-accent)}
.lgu-obj-x{margin-top:3px;font-size:15px;font-weight:650}.lgu-obj-d{margin-top:2px;font-size:12px;color:var(--u-muted)}.lgu-obj.done .lgu-obj-x{text-decoration:line-through;color:var(--u-muted)}
.lgu-obj.done .lgu-obj-t::after{content:" \\2713 done";color:var(--u-good)}.lgu-obj.out{opacity:0}
.lgu-bar{width:var(--w,220px);max-width:100%;padding:7px 10px 9px;border-radius:var(--u-radius)}.lgu-bar-h{display:flex;justify-content:space-between;gap:8px;margin-bottom:5px;font-size:12px;font-weight:700;letter-spacing:var(--u-btn-tracking);text-transform:var(--u-case)}
.lgu-bar-v{font-variant-numeric:tabular-nums;color:var(--u-muted)}.lgu-bar-t{position:relative;height:10px;border-radius:calc(var(--u-radius) * .35);background:var(--u-trough);overflow:hidden}
.lgu-bar-t>i{position:absolute;inset:0;transform-origin:left}.lgu-bar-lag{background:var(--u-fg);opacity:.45;transition:transform .5s ease .35s}.lgu-bar-f{background:var(--c);transition:transform .12s}
.lgu-bar-t.seg::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0 calc(100% / var(--n) - 2px),rgba(0,0,0,.55) calc(100% / var(--n) - 2px) calc(100% / var(--n)))}
.lgu-bar.low .lgu-bar-f{animation:lgu-pulse 1s ease-in-out infinite}@keyframes lgu-pulse{50%{opacity:.45}}
.lgu-gauge{position:relative;width:var(--s);height:var(--s);border-radius:50%;max-width:38vw;max-height:38vw}.lgu-gauge svg{display:block;width:100%;height:100%;overflow:visible}
.lgu-gauge .tk{stroke:var(--u-muted);stroke-width:1.2}.lgu-gauge .tl{fill:var(--u-muted);font:600 6.5px ${SANS};text-anchor:middle;dominant-baseline:middle}
.lgu-ga0{fill:none;stroke:var(--u-trough);stroke-width:5}.lgu-ga{fill:none;stroke:var(--u-accent);stroke-width:5;transition:stroke-dashoffset .1s}.lgu-gr{fill:none;stroke:var(--u-bad);stroke-width:5}
.lgu-gauge.red .lgu-ga{stroke:var(--u-bad)}.lgu-gn{transform-origin:50px 50px;transform-box:view-box;transition:transform .1s}.lgu-gn line{stroke:var(--u-bad);stroke-width:2;stroke-linecap:round}.lgu-gn circle{fill:var(--u-fg)}
.lgu-gv{fill:var(--u-fg);font:800 17px ${SANS};text-anchor:middle;font-variant-numeric:tabular-nums}.lgu-gu{fill:var(--u-muted);font:700 6.5px ${SANS};text-anchor:middle;letter-spacing:.06em}
.lgu-gg{fill:var(--u-accent);font:800 9px ${SANS};text-anchor:middle}
.lgu-prompts{position:absolute;inset:0;overflow:hidden}.lgu-pr{position:absolute;left:0;top:0;display:flex;align-items:center;gap:8px;padding:5px 12px 5px 5px;border-radius:var(--u-radius);font-size:14px;font-weight:650;white-space:nowrap;
 opacity:0;transition:opacity .2s;will-change:transform;letter-spacing:var(--u-btn-tracking);text-transform:var(--u-case);box-shadow:var(--u-shadow)}.lgu.touch-on .lgu-pr{pointer-events:auto;cursor:pointer}
.lgu-vig{position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,transparent 42%,rgba(150,0,8,.35) 68%,rgba(150,0,8,.9) 100%)}
.lgu-x{position:absolute;left:50%;top:50%;width:0;height:0;--gap:6px;--len:8px;--xc:#fff}.lgu-x>i{position:absolute;display:none;background:var(--xc);box-shadow:0 0 0 1px rgba(0,0,0,.55)}
.lgu-x[data-style=dot] .d,.lgu-x[data-style=cross] .d,.lgu-x[data-style=cross] .l,.lgu-x[data-style=circle] .r,.lgu-x[data-style=circle] .d{display:block}
.lgu-x .d{width:4px;height:4px;left:-2px;top:-2px;border-radius:50%}.lgu-x .l{width:2px;height:var(--len);left:-1px}
.lgu-x .l1{bottom:var(--gap)}.lgu-x .l2{top:var(--gap)}.lgu-x .l3,.lgu-x .l4{width:var(--len);height:2px;top:-1px;left:auto}.lgu-x .l3{right:var(--gap)}.lgu-x .l4{left:var(--gap)}
.lgu-x .r{width:calc(var(--gap) * 4);height:calc(var(--gap) * 4);left:calc(var(--gap) * -2);top:calc(var(--gap) * -2);border-radius:50%;background:none;border:2px solid var(--xc);box-shadow:0 0 0 1px rgba(0,0,0,.4),inset 0 0 0 1px rgba(0,0,0,.4)}
.lgu-x .h{display:block;width:16px;height:16px;left:-8px;top:-8px;background:none;box-shadow:none;opacity:0;border:0;
 background:linear-gradient(45deg,transparent 45%,#fff 45% 55%,transparent 55%),linear-gradient(-45deg,transparent 45%,#fff 45% 55%,transparent 55%);-webkit-mask:radial-gradient(circle,transparent 4px,#000 4.5px);mask:radial-gradient(circle,transparent 4px,#000 4.5px)}
.lgu-x.hit .h{animation:lgu-hit .25s ease-out}@keyframes lgu-hit{0%{opacity:1;transform:scale(1.4)}100%{opacity:0;transform:scale(1)}}
.lgu-touch{position:absolute;inset:0;display:none}.lgu.touch-on[data-screen=hud] .lgu-touch{display:block}
.lgu-zs{position:absolute;left:0;bottom:0;width:45%;height:60%;pointer-events:auto;touch-action:none}.lgu-zl{position:absolute;right:0;top:0;width:55%;height:100%;pointer-events:auto;touch-action:none}
.lgu-stick{position:absolute;left:calc(max(16px,env(safe-area-inset-left)) + 66px);bottom:calc(max(16px,env(safe-area-inset-bottom)) + 66px);width:128px;height:128px;transform:translate(-50%,50%);border-radius:50%;background:rgba(0,0,0,.3);border:2px solid rgba(255,255,255,.45)}
.lgu-stick>i{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 2px 8px rgba(0,0,0,.35)}
.lgu-tbs{position:absolute;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));width:180px;height:180px}
.lgu-tb{position:absolute;width:64px;height:64px;border-radius:50%;border:2px solid rgba(255,255,255,.55);background:rgba(0,0,0,.4);color:#fff;font:700 12px/1.1 var(--u-font);text-transform:var(--u-case);letter-spacing:0;pointer-events:auto;touch-action:none;display:grid;place-items:center;text-align:center;padding:4px}
.lgu-tb.big{width:78px;height:78px;font-size:13px}.lgu-tb.on{background:var(--u-accent);color:var(--u-on-accent);border-color:transparent}
.lgu-tpause{display:none;width:44px;height:44px;border-radius:50%;place-items:center;pointer-events:auto;cursor:pointer;color:var(--u-fg)}.lgu.touch-on .lgu-tpause{display:grid}.lgu-tpause svg{width:18px;height:18px}
body.lgu-kb .lgs :focus{outline:2px solid var(--lgs-a);outline-offset:2px}
.lgu.lgu-rm,.lgu.lgu-rm *{animation:none;transition-property:opacity,visibility}.lgu.lgu-rm .lgu-btn:hover{transform:none}
@media (prefers-reduced-motion:reduce){.lgu.lgu,.lgu.lgu *{animation:none;transition-property:opacity,visibility}.lgu-btn:hover{transform:none}}
@media (max-width:640px){.lgu-title{align-items:flex-end;background:linear-gradient(0deg,var(--u-scrim) 0,var(--u-scrim) 58%,transparent 100%)}.lgu-title-in{padding-bottom:64px}.lgu-btn{font-size:16px;min-height:46px}.lgu-panel{padding:18px}.lgu-chip{font-size:12px}.lgu-gauge{width:min(var(--s),118px);height:min(var(--s),118px)}.lgu-bar{width:min(var(--w,220px),190px,44vw);padding:5px 9px 7px}.lgu-bar-h{font-size:11px;margin-bottom:4px}.lgu-bar-t{height:7px}.lgu-pr{font-size:13px}}
.lgu [hidden],.lgu *[hidden]{display:none}`;
  document.head.appendChild(s);
}

export function createGameUI(opts = {}) {
  if (!hasDom) throw new Error('createGameUI needs a browser document');
  const o = { theme: 'glass', tokens: {}, title: '', subtitle: '', controls: [], start: 'title', continue: false, playLabel: 'Play', extra: null, tips: [], settings: undefined,
    input: null, quality: null, camera: null, audio: null, stats: null, juice: null, game: null, onPause: null, pointerLock: null, pauseOnHidden: true, hints: true,
    hintTime: 20, hintUses: 1, touch: 'auto', crosshair: false, canvas: null, maxToasts: 4, parent: document.body, sfx: null, mixer: null, ...opts };
  css();
  // ---- sound: sfx.js UI presets (they play on the ui bus); one sound per action (a click that also confirms plays only the confirm)
  const sfx = o.sfx || (o.mixer && o.mixer.sfx && o.mixer.sfx()) || null;
  const RANK = { hover: 0, click: 1, confirm: 2, back: 2, error: 3 }; let sndT = -1, sndR = -1;
  const sound = (n) => {                                              // within 40 ms only a weightier sound plays (a click's own confirm beats its hover)
    if (!sfx || !sfx.play) return; const t = performance.now(), r = RANK[n] ?? 1; if (t - sndT < 40 && r <= sndR) return;
    sndT = t; sndR = r; try { sfx.play('ui-' + n); } catch (e) { /* audio not ready */ } };
  const subs = {}, emit = (ev, ...a) => { for (const f of [...(subs[ev] || [])]) f(...a); };
  const L = [], listen = (t, ev, fn, op) => { t.addEventListener(ev, fn, op); L.push([t, ev, fn, op]); };
  const timers = new Set(), later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };
  const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (label, cls, fn) => { const b = h('button', 'lgu-btn' + (cls ? ' ' + cls : '')); b.type = 'button'; b.append(h('span', '', label)); const c = h('span', 'lgu-chev', '›'); c.setAttribute('aria-hidden', 'true'); b.append(c); b.onclick = fn; return b; };
  const mq = (q) => typeof matchMedia !== 'undefined' && matchMedia(q).matches;

  // ---- controls: normalised once
  const binds = (a) => (o.input && o.input.bindings && o.input.bindings[a]) || [];
  const norm = (c) => {
    const keys = c.keys != null ? normKeys(c.keys) : binds(c.action).filter((k) => !/^Pad/.test(k)).slice(0, 2);
    const pad = c.pad != null ? normPad(c.pad) : normPad(binds(c.action).filter((k) => /^Pad/.test(k)).slice(0, 1));
    return { ...c, label: c.label || c.action || '', _keys: keys, _pad: pad, _uses: 0, _gone: false, _el: null };
  };
  const ctl = (o.controls || []).map(norm);

  // ---- DOM
  const root = h('div', 'lgu'); root.dataset.screen = 'none';
  const touchL = h('div', 'lgu-touch'), hud = h('div', 'lgu-hud'), grid = h('div', 'lgu-grid'), slots = {};
  for (const s of SLOTS) { const e = h('div', 'lgu-s'); e.dataset.slot = s; grid.appendChild(e); slots[s] = e; }
  const promptL = h('div', 'lgu-prompts'), vig = h('div', 'lgu-vig'), xh = h('div', 'lgu-x');
  for (const c of ['d', 'l l1', 'l l2', 'l l3', 'l l4', 'r', 'h']) xh.appendChild(h('i', c));
  xh.dataset.style = o.crosshair || 'none';
  hud.append(vig, promptL, xh, grid);
  const objBox = h('div', 'lgu-objs'), toastBox = h('div', 'lgu-toasts'), hintBox = h('div', 'lgu-hints');
  toastBox.setAttribute('aria-live', 'polite');
  const tpause = h('button', 'lgu-tpause lgu-card'); tpause.type = 'button'; tpause.innerHTML = ICON.pause; tpause.setAttribute('aria-label', 'Pause'); tpause.onclick = () => pause();
  tpause.style.padding = '0';
  slots['top-left'].appendChild(objBox); slots['top-center'].append(tpause, toastBox); slots['bottom-center'].appendChild(hintBox);

  // title
  const titleS = h('section', 'lgu-scr lgu-title'), tIn = h('div', 'lgu-title-in'), h1 = h('h1', 'lgu-h1', o.title), sub = h('p', 'lgu-sub', o.subtitle), tMenu = h('div', 'lgu-menu');
  const bCont = btn('Continue', 'pri', () => play(true)), bPlay = btn(o.playLabel, o.continue ? '' : 'pri', () => play(false)), bSetT = btn('Settings', '', () => openSettings());
  bCont.hidden = !o.continue; bSetT.hidden = o.settings === false; sub.hidden = !o.subtitle;
  tMenu.append(bCont, bPlay, bSetT); tIn.append(h1, sub, tMenu);
  if (o.extra) { const x = h('div', 'lgu-extra'); typeof o.extra === 'string' ? (x.innerHTML = o.extra) : x.appendChild(o.extra); tIn.appendChild(x); }
  const tLoad = h('div', 'lgu-tload'), tTrack = h('div', 'lgu-track'), tFill = h('i'), tLabel = h('span', '', 'Loading');
  tTrack.appendChild(tFill); tLoad.append(tTrack, tLabel); titleS.append(tIn, tLoad);
  // loading
  const loadS = h('section', 'lgu-scr lgu-load'), lIn = h('div', 'lgu-load-in'), lTitle = h('div', 'lgu-load-t', o.title || 'Loading'), lTrack = h('div', 'lgu-track'), lFill = h('i');
  const lRow = h('div', 'lgu-load-r'), lLabel = h('span', '', 'Loading'), lPct = h('span', '', '0%'), lTip = h('div', 'lgu-load-tip', o.tips[0] || '');
  lTrack.appendChild(lFill); lRow.append(lLabel, lPct); lIn.append(lTitle, lTrack, lRow, lTip); loadS.appendChild(lIn);
  lTrack.setAttribute('role', 'progressbar'); lTrack.setAttribute('aria-valuemin', '0'); lTrack.setAttribute('aria-valuemax', '100');
  // pause
  const pauseS = h('section', 'lgu-scr lgu-pause'), panel = h('div', 'lgu-panel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
  const pMain = h('div'), pCtl = h('div'), pMini = h('div');
  const bResume = btn('Resume', 'pri', () => resume()), bSetP = btn('Settings', '', () => openSettings()), bCtl = btn('Controls', '', () => openControls()), bQuit = btn('Quit to title', '', () => quit());
  bSetP.hidden = o.settings === false; bCtl.hidden = !ctl.length;
  const pm = h('div', 'lgu-menu'); pm.append(bResume, bSetP, bCtl, bQuit); pMain.append(h('h2', 'lgu-h2', 'Paused'), pm);
  const backBtn = () => { const b = btn('Back', 'lgu-back', () => back()); b.style.justifyContent = 'flex-start'; b.prepend(b.lastChild); b.firstChild.textContent = '‹'; return b; };
  const ctlSeg = h('div', 'lgu-seg'), ctlRows = h('div', 'lgu-rows'), bBackC = backBtn();
  pCtl.append(h('h2', 'lgu-h2', 'Controls'), ctlSeg, ctlRows, bBackC);
  const miniRows = h('div', 'lgu-rows'), bBackM = backBtn();
  pMini.append(h('h2', 'lgu-h2', 'Settings'), miniRows, bBackM);
  panel.append(pMain, pCtl, pMini); pauseS.appendChild(panel);
  root.append(touchL, hud, titleS, loadS, pauseS);
  (o.parent || document.body).appendChild(root);

  // ---- theme
  let themeName = 'glass', theme = UI_THEMES.glass, settingsObj = null, ownSettings = false, offSet = null;
  function setTheme(t, over = {}) {
    if (typeof t === 'string') { themeName = UI_THEMES[t] ? t : 'glass'; theme = { ...UI_THEMES[themeName], ...over }; } else { themeName = 'custom'; theme = { ...UI_THEMES.glass, ...(t || {}), ...over }; }
    root.dataset.theme = themeName;
    for (const k in theme) root.style.setProperty('--u-' + kebab(k), String(theme[k]));
    if (settingsObj && ownSettings && settingsObj.setTheme) settingsObj.setTheme(theme);   // settings.js's documented hook: the panel wears this theme
    emit('change', 'theme', themeName);
  }
  setTheme(o.theme, o.tokens);

  // ---- settings: settings.js createSettings (made here unless passed), or the mini screen
  const MINI_KEY = 'lens-ui';
  const mini = { theme: null, volume: 1, reducedMotion: mq('(prefers-reduced-motion: reduce)'), hints: true };
  if (o.settings && typeof o.settings === 'object') settingsObj = o.settings;
  else if (o.settings === undefined || o.settings === true) {
    const pass = {}; for (const k of ['input', 'quality', 'camera', 'audio', 'stats', 'juice']) if (o[k]) pass[k] = o[k];
    settingsObj = createSettings({ ...pass, theme, onClose: () => overlay === 'settings' && closeOverlay() });
    ownSettings = true;
  } else if (o.settings === 'mini') {
    try { Object.assign(mini, JSON.parse(localStorage.getItem(MINI_KEY) || '{}')); } catch (e) { /* storage blocked: defaults */ }
    if (mini.theme && UI_THEMES[mini.theme]) setTheme(mini.theme, o.tokens);
  }
  const setRM = (on) => root.classList.toggle('lgu-rm', !!on);
  if (settingsObj) { setRM(settingsObj.values && settingsObj.values.reducedMotion); offSet = settingsObj.on('change', (k, v) => k === 'reducedMotion' && setRM(v)); }
  else setRM(mini.reducedMotion);

  // ---- glyphs (device aware)
  let device = o.touch === true || (o.touch === 'auto' && mq('(pointer: coarse)') && !mq('(pointer: fine)')) ? 'touch' : 'keys', padStyle = 'xbox';
  const keyGlyph = (k) => {
    const m = /^Mouse(\d)?$/.exec(k);
    const e = h('span', 'lgu-k' + (m || k === 'Wheel' ? ' ic' : ''));
    if (m) { e.innerHTML = ICON.mouse(m[1] == null ? -1 : +m[1]); e.setAttribute('aria-label', m[1] == null ? 'Mouse' : ['Left click', 'Middle click', 'Right click'][+m[1]]); }
    else e.textContent = keyName(k);
    return e;
  };
  const padGlyph = (p) => {
    const face = /^[ABXY]$/.test(p), stick = /^[LR]S$/.test(p), dir = /^(Up|Down|Left|Right)$/.test(p);
    const e = h('span', 'lgu-k' + (face ? ' pad' : stick ? ' stick' : ' pill') + (padStyle === 'ps' ? ' ps' : ''));
    e.dataset.b = p; e.textContent = dir ? { Up: '↑', Down: '↓', Left: '←', Right: '→' }[p] : stick ? p[0] : padStyle === 'ps' && PS[p] ? PS[p] : p;
    e.setAttribute('aria-label', stick ? (p[0] === 'L' ? 'Left stick' : 'Right stick') : dir ? 'D-pad ' + p : p);
    return e;
  };
  const touchGlyph = (t) => { const e = h('span', 'lgu-k ic'); if (ICON[t]) { e.innerHTML = ICON[t]; e.setAttribute('aria-label', t); } else if (t === 'button' || t === true) { e.innerHTML = ICON.tap; e.setAttribute('aria-label', 'Tap'); } else { e.textContent = String(t); e.classList.remove('ic'); } return e; };
  function glyphs(c, dev = device) {
    const g = h('span', 'lgu-g');
    if (dev === 'touch' && c.touch) g.appendChild(touchGlyph(c.touch));
    else if (dev === 'pad' && c._pad.length) for (const p of c._pad.slice(0, 2)) g.appendChild(padGlyph(p));
    else for (const k of c._keys.slice(0, 4)) g.appendChild(keyGlyph(k));
    return g;
  }
  const shows = (c, dev = device) => (dev === 'touch' ? !!c.touch : dev === 'pad' ? c._pad.length > 0 || c._keys.length > 0 : c._keys.length > 0);

  // ---- hints
  let hintT = 0, hintsOn = false;
  function renderHints() {
    hintBox.textContent = '';
    if (!hintsOn) return;
    for (const c of ctl) {
      c._el = null;
      if (c.hint === false || c._gone || !shows(c) || (device === 'touch' && (c.touch === 'button' || c.touch === true))) continue;
      const chip = h('div', 'lgu-chip'); chip.append(glyphs(c), h('span', 'lgu-chip-l', c.label)); hintBox.appendChild(chip); c._el = chip;
    }
  }
  function retire(c, fast) {
    if (c._gone) return; c._gone = true; const el = c._el; if (!el) return;
    if (!fast) el.classList.add('used');
    later(() => el.classList.add('gone'), fast ? 0 : 700); later(() => { el.hidden = true; }, fast ? 650 : 1400);
  }
  function used(pred) { if (screen !== 'hud') return; for (const c of ctl) if (!c._gone && pred(c) && ++c._uses >= (c.uses ?? o.hintUses)) retire(c); }
  const hintsApi = {
    show() { for (const c of ctl) { c._gone = false; c._uses = 0; } hintT = 0; hintsOn = o.hints && (o.settings !== 'mini' || mini.hints); renderHints(); },
    hide() { for (const c of ctl) retire(c, true); },
    used(action) { used((c) => c.action === action); },
  };

  // ---- controls page
  let ctlDev = device;
  function renderControls() {
    ctlSeg.textContent = '';
    for (const [d, label] of [['keys', 'Keyboard'], ['pad', 'Gamepad'], ['touch', 'Touch']]) {
      const b = h('button', '', label); b.type = 'button'; b.setAttribute('aria-pressed', String(d === ctlDev)); b.onclick = () => { ctlDev = d; renderControls(); ctlSeg.querySelector('[aria-pressed=true]').focus(); };
      ctlSeg.appendChild(b);
    }
    ctlRows.textContent = '';
    for (const c of ctl) { const r = h('div', 'lgu-row'); r.append(h('span', '', c.label), shows(c, ctlDev) ? glyphs(c, ctlDev) : h('span', 'lgu-none', '—')); ctlRows.appendChild(r); }
    const pr = h('div', 'lgu-row'); pr.append(h('span', '', 'Pause'), glyphs(norm({ keys: 'Esc', pad: 'Start', touch: 'pause' }), ctlDev)); ctlRows.appendChild(pr);
  }

  // ---- mini settings
  function saveMini() { try { localStorage.setItem(MINI_KEY, JSON.stringify(mini)); } catch (e) { /* storage blocked */ } }
  function renderMini() {
    miniRows.textContent = '';
    const row = (label, ctrl) => { const r = h('div', 'lgu-row'); r.append(h('span', '', label), ctrl); miniRows.appendChild(r); };
    const seg = h('div', 'lgu-seg');
    for (const t of Object.keys(UI_THEMES)) { const b = h('button', '', t); b.type = 'button'; b.setAttribute('aria-pressed', String(t === themeName)); b.onclick = () => { mini.theme = t; saveMini(); setTheme(t, o.tokens); renderMini(); miniRows.querySelector('[aria-pressed=true]').focus(); }; seg.appendChild(b); }
    row('Theme', seg);
    const vol = h('input', 'lgu-range'); Object.assign(vol, { type: 'range', min: 0, max: 1, step: 0.05, value: mini.volume }); vol.setAttribute('aria-label', 'Volume');
    vol.oninput = () => { mini.volume = +vol.value; saveMini(); emit('change', 'volume', mini.volume); }; row('Volume', vol);
    const sw = (key, label, apply) => { const b = h('button', 'lgu-sw'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-label', label); b.setAttribute('aria-checked', String(!!mini[key]));
      b.onclick = () => { mini[key] = !mini[key]; saveMini(); b.setAttribute('aria-checked', String(mini[key])); apply && apply(mini[key]); emit('change', key, mini[key]); }; row(label, b); };
    sw('reducedMotion', 'Reduced motion', setRM); sw('hints', 'Key hints', (on) => { if (!on) hintsApi.hide(); });
  }

  // ---- screens
  let screen = 'none', overlay = null, pendingPlay = null, afterLoad = null, locked = false;
  const sections = { title: titleS, loading: loadS, pause: pauseS };
  const blurInside = () => { const a = document.activeElement; if (a && root.contains(a)) a.blur(); };
  const focusables = (c) => (c ? [...c.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])')].filter((e) => !e.disabled && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden') : []);
  const focusFirst = (c) => { const f = focusables(c); if (f[0]) f[0].focus({ preventScroll: true }); };
  function setPage(p) { pMain.hidden = p !== 'main'; pCtl.hidden = p !== 'controls'; pMini.hidden = p !== 'mini'; page = p; }
  let page = 'main'; setPage('main');
  function show(name) {
    screen = name; root.dataset.screen = name;
    for (const k in sections) sections[k].classList.toggle('on', k === name || (k === 'pause' && overlay === 'mini'));
    if (name === 'pause') setPage('main');
    if (name === 'title' || name === 'pause') focusFirst(sections[name]); else blurInside();
  }
  const setPaused = (p) => { if (o.game) o.game.paused = p; if (o.onPause) o.onPause(p); };
  const lock = () => { const el = o.pointerLock; if (!el || !el.requestPointerLock) return; try { const r = el.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* needs a gesture */ } };
  const unlock = () => { if (o.pointerLock && document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); };
  function play(continued = false) { sound('confirm'); pendingPlay = { continued }; if (!loading.done) { show('loading'); return; } startPlay(); }
  function startPlay() {
    const p = pendingPlay || { continued: false }; pendingPlay = null;
    show('hud'); setPaused(false); hintsApi.show(); lock(); emit('play', { continued: p.continued });
  }
  function pause() { if (screen !== 'hud') return; sound('click'); show('pause'); setPaused(true); unlock(); emit('pause'); }
  function resume() { if (screen !== 'pause') return; sound('confirm'); if (overlay) closeOverlay(true); show('hud'); setPaused(false); lock(); emit('resume'); }
  function quit() { sound('back'); if (overlay) closeOverlay(true); show('title'); setPaused(false); unlock(); hintsOn = false; renderHints(); emit('quit'); }
  function openSettings() {
    if (o.settings === false) return;
    if (settingsObj) { overlay = 'settings'; pauseS.classList.add('sub'); settingsObj.open(); if (settingsObj.element) focusFirst(settingsObj.element); }
    else { overlay = 'mini'; renderMini(); pauseS.classList.add('on'); setPage('mini'); focusFirst(pMini); }
    emit('settings');
  }
  function closeOverlay(silent) {
    const was = overlay; overlay = null; pauseS.classList.remove('sub');
    if (was === 'settings' && settingsObj && settingsObj.isOpen) settingsObj.close();
    if (was === 'mini' && screen === 'title') pauseS.classList.remove('on');
    if (silent) return;
    sound('back');
    if (screen === 'pause') { setPage('main'); bSetP.focus({ preventScroll: true }); } else if (screen === 'title') bSetT.focus({ preventScroll: true });
  }
  function openControls() { if (screen !== 'pause') return; ctlDev = device; renderControls(); setPage('controls'); focusFirst(pCtl); }
  function back() {
    sound('back');
    if (overlay) return closeOverlay();
    if (screen === 'pause' && page !== 'main') { const from = page; setPage('main'); (from === 'controls' ? bCtl : bSetP).focus({ preventScroll: true }); return; }
    if (screen === 'pause') resume();
  }
  const menuOpen = () => !!overlay || screen === 'title' || screen === 'pause';
  const navRoot = () => (overlay === 'settings' ? settingsObj && settingsObj.element : overlay === 'mini' ? pMini : screen === 'pause' ? ({ main: pMain, controls: pCtl, mini: pMini })[page] : sections[screen]);
  function navigate(dir) {
    const f = focusables(navRoot()); if (!f.length) return;
    const i = f.indexOf(document.activeElement); f[i < 0 ? 0 : (i + dir + f.length) % f.length].focus({ preventScroll: true }); sound('hover');
    document.body.classList.add('lgu-kb'); root.classList.add('lgu-kb');
  }

  // ---- device
  function setDevice(d) {
    if (d === device) return; device = d; root.dataset.device = d; renderHints(); for (const p of prompts) drawPromptGlyph(p);
    if (screen === 'pause' && page === 'controls') { ctlDev = d; renderControls(); }
    emit('device', d);
  }
  root.dataset.device = device;

  // ---- keyboard + mouse
  let moveAcc = 0;
  listen(window, 'keydown', (e) => {
    if (e.lguSynthetic) { used((c) => c._keys.some((k) => keyMatch(e.code, k))); return; }
    setDevice('keys');
    if (screen === 'hud' && !e.repeat) used((c) => c._keys.some((k) => keyMatch(e.code, k)));
    if (overlay === 'settings' && settingsObj && settingsObj.isOpen) return; // settings.js owns keys while open (its Esc closes it)
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') && e.target.type !== 'range';
    if (e.code === 'Escape' || (e.code === 'KeyP' && !typing)) {
      if (screen === 'hud') { e.preventDefault(); pause(); } else if (screen === 'pause' || overlay) { e.preventDefault(); if (e.code === 'KeyP' && !overlay) resume(); else back(); }
      return;
    }
    if (!menuOpen()) return;
    if (e.code === 'Backspace' && !typing && (overlay || screen === 'pause')) { e.preventDefault(); back(); return; }
    if ((e.code === 'ArrowDown' || e.code === 'ArrowUp') && !(e.target && e.target.type === 'range')) { e.preventDefault(); navigate(e.code === 'ArrowDown' ? 1 : -1); return; }
    if (e.code === 'Tab') {
      document.body.classList.add('lgu-kb'); root.classList.add('lgu-kb');
      const f = focusables(navRoot()); if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? (i < 0 ? f.length - 1 : f.length - 1) : 0].focus({ preventScroll: true }); }
    }
  });
  // menu sounds: hover a new control, click any button (actions above play their own, which wins); the settings panel too
  if (sfx) {
    let over = null;
    const onOver = (e) => { const b = e.target.closest && e.target.closest('button, input'); if (b !== over) { over = b; if (b && !b.disabled) sound('hover'); } };
    const onClick = (e) => { const b = e.target.closest && e.target.closest('button'); if (b && !b.disabled) sound('click'); };
    for (const el of [root, settingsObj && settingsObj.element].filter(Boolean)) { listen(el, 'pointerover', onOver); listen(el, 'click', onClick); }
  }
  listen(window, 'pointerdown', (e) => {
    if (e.pointerType === 'touch') { setDevice('touch'); if (o.touch === 'auto') setTouch(true); }
    else { if (device !== 'keys') setDevice('keys'); document.body.classList.remove('lgu-kb'); root.classList.remove('lgu-kb'); }
  }, true);
  listen(window, 'mousedown', (e) => { if (!e.lguSynthetic) used((c) => c._keys.includes('Mouse' + e.button)); }, true);
  listen(window, 'wheel', () => used((c) => c._keys.includes('Wheel')), { passive: true });
  listen(window, 'mousemove', (e) => {
    if (screen !== 'hud') return;
    moveAcc += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
    if (moveAcc > 150) { moveAcc = 0; used((c) => c._keys.includes('Mouse')); }
  }, { passive: true });
  listen(document, 'visibilitychange', () => { if (document.hidden && o.pauseOnHidden) pause(); });
  listen(document, 'pointerlockchange', () => { const now = !!document.pointerLockElement && document.pointerLockElement === o.pointerLock; if (locked && !now && screen === 'hud') pause(); locked = now; });
  listen(window, 'gamepadconnected', (e) => { padStyle = /054c|dualshock|dualsense|playstation|wireless controller/i.test(e.gamepad.id) ? 'ps' : 'xbox'; });

  // ---- touch controls: stick + buttons press the same keys (or input.hold), right half drags to look
  const touch = { enabled: false, vector: { x: 0, y: 0 }, look: () => { const r = { x: lookAcc.x, y: lookAcc.y }; lookAcc.x = lookAcc.y = 0; return r; }, down: (a) => heldActs.has(a), show: (on) => setTouch(on) };
  const lookAcc = { x: 0, y: 0 }, heldActs = new Set(), heldKeys = new Set();
  let touchBuilt = false;
  const canvasEl = () => o.canvas || document.querySelector('canvas');
  function fireKey(code, down) {
    if (!code) return;
    if (/^Mouse\d$/.test(code)) { const t = canvasEl() || document.body, b = +code[5], init = { bubbles: true, cancelable: true, button: b, buttons: down ? 1 << b : 0, clientX: innerWidth / 2, clientY: innerHeight / 2 };
      for (const [T, ty] of [[window.PointerEvent || MouseEvent, down ? 'pointerdown' : 'pointerup'], [MouseEvent, down ? 'mousedown' : 'mouseup']]) { const ev = new T(ty, { ...init, pointerId: 1, isPrimary: true }); ev.lguSynthetic = true; t.dispatchEvent(ev); }
      return; }
    if (down) heldKeys.add(code); else heldKeys.delete(code);
    const ev = new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: keyChar(code), bubbles: true, cancelable: true }); ev.lguSynthetic = true;
    (document.activeElement && document.activeElement !== document.body && !root.contains(document.activeElement) ? document.activeElement : document.body).dispatchEvent(ev);
  }
  const firstKey = (c) => c._keys.find((k) => !/^(Mouse|Wheel)$/.test(k)) || '';
  function act(c, down) {
    if (down ? heldActs.has(c.action) : !heldActs.has(c.action)) return;
    down ? heldActs.add(c.action) : heldActs.delete(c.action);
    if (o.input && o.input.hold && c.action) o.input.hold(c.action, down); else fireKey(firstKey(c), down);
    emit('action', c.action, down); if (down) used((x) => x === c);
  }
  function buildTouch() {
    touchBuilt = true;
    const stickC = ctl.find((c) => c.touch === 'stick'), dragC = ctl.find((c) => c.touch === 'drag'), btnC = ctl.filter((c) => c.touch === 'button' || c.touch === true).slice(0, 4);
    if (stickC) {
      const zone = h('div', 'lgu-zs'), base = h('div', 'lgu-stick'), knob = h('i'); base.appendChild(knob); zone.appendChild(base); touchL.appendChild(zone);
      const keys = stickC._keys.length === 4 ? stickC._keys : ['KeyW', 'KeyA', 'KeyS', 'KeyD'], dirs = ['up', 'left', 'down', 'right'], on = [false, false, false, false];
      let id = null, cx = 0, cy = 0;
      const setDir = (i, v) => { if (on[i] === v) return; on[i] = v; if (o.input && o.input.hold) o.input.hold(dirs[i], v); else fireKey(keys[i], v); };
      const upd = () => { const v = touch.vector; setDir(0, v.y < -0.35); setDir(1, v.x < -0.35); setDir(2, v.y > 0.35); setDir(3, v.x > 0.35); };
      zone.addEventListener('pointerdown', (e) => {
        if (id != null) return; id = e.pointerId; zone.setPointerCapture(e.pointerId);
        const r = zone.getBoundingClientRect(); cx = e.clientX; cy = e.clientY;
        Object.assign(base.style, { left: cx - r.left + 'px', top: cy - r.top + 'px', bottom: 'auto', transform: 'translate(-50%,-50%)' }); used((c) => c === stickC);
      });
      zone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== id) return; let x = (e.clientX - cx) / 56, y = (e.clientY - cy) / 56; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
        touch.vector.x = x; touch.vector.y = y; knob.style.transform = `translate(${x * 36}px,${y * 36}px)`; upd();
      });
      const end = (e) => { if (e.pointerId !== id) return; id = null; touch.vector.x = touch.vector.y = 0; knob.style.transform = ''; base.removeAttribute('style'); upd(); };
      zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    }
    if (dragC) {
      const zone = h('div', 'lgu-zl'); touchL.appendChild(zone); let id = null, lx = 0, ly = 0;
      zone.addEventListener('pointerdown', (e) => { if (id != null) return; id = e.pointerId; zone.setPointerCapture(id); lx = e.clientX; ly = e.clientY; });
      zone.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY; lookAcc.x += dx; lookAcc.y += dy; emit('look', dx, dy); if (Math.abs(dx) + Math.abs(dy) > 2) used((c) => c === dragC); });
      const end = (e) => { if (e.pointerId === id) id = null; }; zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    }
    if (btnC.length) {
      const box = h('div', 'lgu-tbs'), POS = [[0, 30], [90, 0], [96, 92], [8, 118]];
      btnC.forEach((c, i) => {
        const b = h('button', 'lgu-tb' + (i === 0 ? ' big' : ''), c.short || c.label); b.type = 'button'; b.setAttribute('aria-label', c.label);
        b.style.right = POS[i][0] + 'px'; b.style.bottom = POS[i][1] + 'px';
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on'); act(c, true); });
        const up = () => { b.classList.remove('on'); act(c, false); };
        b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
        box.appendChild(b);
      });
      touchL.appendChild(box);
    }
  }
  function setTouch(on) { touch.enabled = !!on; root.classList.toggle('touch-on', !!on); if (on && !touchBuilt) buildTouch(); }
  if (o.touch === true || (o.touch === 'auto' && device === 'touch')) setTouch(true);

  // ---- gamepad
  const padPrev = new Array(16).fill(false); let navDir = 0, navHold = 0, axisUsed = 0;
  function padButton(name) {
    setDevice('pad');
    if (screen === 'hud') used((c) => c._pad.includes(name));
    if (name === 'Start') { if (screen === 'hud') pause(); else if (overlay) back(); else if (screen === 'pause') resume(); return; }
    if (!menuOpen()) return;
    const a = document.activeElement;
    if (name === 'Up' || name === 'Down') navigate(name === 'Up' ? -1 : 1);
    else if ((name === 'Left' || name === 'Right') && a && a.type === 'range') { name === 'Left' ? a.stepDown() : a.stepUp(); a.dispatchEvent(new Event('input', { bubbles: true })); }
    else if (name === 'Left' || name === 'Right') { const seg = a && a.parentElement && a.parentElement.classList.contains('lgu-seg') ? a.parentElement : null; if (seg) { const f = [...seg.children], i = f.indexOf(a); const n = f[(i + (name === 'Left' ? -1 : 1) + f.length) % f.length]; n.focus(); n.click(); } }
    else if (name === 'A') { if (a && a !== document.body && (navRoot() || root).contains(a)) a.click(); else navigate(1); }
    else if (name === 'B') { if (screen === 'pause' || overlay) back(); }
  }
  function pollPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : null; if (!pads) return;
    let gp = null; for (const g of pads) if (g && g.connected) { gp = g; break; }
    if (!gp) return;
    for (let i = 0; i < 16; i++) { const b = gp.buttons[i], d = !!b && (b.pressed || b.value > 0.5); if (d && !padPrev[i]) padButton(PAD_NAMES[i]); padPrev[i] = d; }
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
    if (screen === 'hud') {
      if (Math.abs(ax) > 0.5 || Math.abs(ay) > 0.5) { setDevice('pad'); if ((axisUsed += dt) > 0.25) used((c) => c._pad.includes('LS')); }
      if (Math.abs(rx) > 0.5 || Math.abs(ry) > 0.5) { setDevice('pad'); used((c) => c._pad.includes('RS')); }
    }
    const dir = ay < -0.6 ? -1 : ay > 0.6 ? 1 : 0;
    if (dir && menuOpen()) { if (dir !== navDir) { navigate(dir); navHold = 0.4; setDevice('pad'); } else if ((navHold -= dt) <= 0) { navigate(dir); navHold = 0.12; } }
    navDir = dir;
  }

  // ---- loading
  const items = []; let shown = 0, wasDone = true, readyWaiters = [], tipI = 0, tipT = 0, manual = null;
  const loading = {
    track(task, label = 'Loading', weight = 1) {
      fresh(); const it = { label, weight, p: 0, done: false }; items.push(it); wasDone = false;
      let pr; try { pr = typeof task === 'function' ? task((p) => { it.p = clamp01(+p || 0); }) : task; } catch (e) { it.done = true; it.p = 1; throw e; }
      Promise.resolve(pr).then(() => { it.p = 1; it.done = true; }, () => { it.p = 1; it.done = true; it.failed = true; sound('error'); });
      return pr;
    },
    set(p, label) { if (!manual || manual.done) fresh(); if (!manual) { manual = { label: label || 'Loading', weight: 1, p: 0, done: false }; items.push(manual); wasDone = false; } manual.p = clamp01(+p || 0); if (label) manual.label = label; manual.done = manual.p >= 1; },
    get progress() { let w = 0, s = 0; for (const it of items) { w += it.weight; s += it.weight * it.p; } return w ? s / w : 1; },
    get done() { return items.every((it) => it.done); },
    get label() { const it = items.find((x) => !x.done); return it ? it.label : 'Ready'; },
    ready() { return loading.done ? Promise.resolve() : new Promise((r) => readyWaiters.push(r)); },
    show() { show('loading'); }, hide() { if (screen === 'loading') show(afterLoad || 'title'); },
  };
  function fresh() { if (items.length && items.every((it) => it.done)) { items.length = 0; manual = null; shown = 0; paintLoad.last = -1; } }
  function paintLoad(dt) {
    const target = loading.progress, done = loading.done;
    shown = Math.max(shown, rmOn() ? target : shown + (target - shown) * Math.min(1, dt * 7));
    if (done && target - shown < 0.01) shown = 1;
    if (shown !== paintLoad.last) { paintLoad.last = shown; const s = `scaleX(${shown.toFixed(4)})`; tFill.style.transform = s; lFill.style.transform = s; const pc = Math.floor(shown * 100) + '%'; lPct.textContent = pc; lTrack.setAttribute('aria-valuenow', String(Math.floor(shown * 100))); tLabel.textContent = done ? 'Ready' : `${loading.label}… ${pc}`; }
    if (lLabel.textContent !== loading.label) lLabel.textContent = loading.label;
    tLoad.classList.toggle('done', done && shown >= 1);
    if (done && !wasDone) { wasDone = true; emit('loaded'); const w = readyWaiters; readyWaiters = []; w.forEach((r) => r()); }
    if (!done) wasDone = false;
    if (screen === 'loading' && o.tips.length > 1 && (tipT += dt) > 5) { tipT = 0; lTip.textContent = o.tips[(tipI = (tipI + 1) % o.tips.length)]; }
    if (done && shown >= 1 && screen === 'loading') { if (pendingPlay) startPlay(); else if (afterLoad) { const a = afterLoad; afterLoad = null; a === 'play' ? play() : show(a); } }
  }
  const rmOn = () => root.classList.contains('lgu-rm') || mq('(prefers-reduced-motion: reduce)');

  // ---- prompts
  const prompts = new Set();
  let vw = innerWidth, vh = innerHeight, vx = 0, vy = 0, lastCam = o.camera;
  const measure = () => { const c = o.canvas; if (c) { const r = c.getBoundingClientRect(); vx = r.left; vy = r.top; vw = r.width; vh = r.height; } else { vx = vy = 0; vw = innerWidth; vh = innerHeight; } };
  listen(window, 'resize', measure);
  function drawPromptGlyph(p) { const g = glyphs(p.entry, device === 'touch' ? 'touch' : device); p.g.replaceWith(g); p.g = g; }
  function prompt(spec = {}) {
    const el = h('div', 'lgu-pr'), t = h('span', 'lgu-pr-t', spec.text || ''), g = h('span');
    el.append(g, t); promptL.appendChild(el);
    const src = spec.action ? ctl.find((c) => c.action === spec.action) : null;
    const p = { el, t, g, at: spec.at, camera: spec.camera, from: spec.from, range: spec.range ?? Infinity, offset: spec.offset || [0, -8], occlude: spec.occlude, onPress: spec.onPress, visible: spec.visible !== false,
      entry: norm({ keys: spec.key ?? spec.keys ?? (src ? src._keys.slice(0, 1) : 'E'), pad: spec.pad ?? (src ? src._pad.slice(0, 1) : 'X'), touch: spec.touch ?? 'tap', action: spec.action }),
      op: -1, x: NaN, y: NaN, k: 0, occ: false, tmp: null, src };
    drawPromptGlyph(p);
    el.addEventListener('click', () => { if (p.onPress) p.onPress(); else { const c = p.src || p.entry; act(c, true); later(() => act(c, false), 120); } });
    prompts.add(p);
    return {
      element: el,
      set(s = {}) { if (s.text != null) t.textContent = s.text; for (const k of ['at', 'range', 'offset', 'occlude', 'onPress', 'camera', 'from']) if (s[k] !== undefined) p[k] = s[k]; if (s.visible != null) p.visible = s.visible; if (s.key || s.pad) { p.entry = norm({ keys: s.key ?? p.entry._keys, pad: s.pad ?? p.entry._pad, touch: 'tap' }); drawPromptGlyph(p); } },
      show() { p.visible = true; }, hide() { p.visible = false; },
      get visible() { return p.visible; },
      remove() { prompts.delete(p); el.remove(); },
    };
  }
  function placePrompt(p, cam) {
    let a = p.visible && screen === 'hud' ? 1 : 0, x = 0, y = 0;
    const at = typeof p.at === 'function' ? p.at() : p.at;
    if (!at) a = 0;
    else if (a && (at.isVector3 || at.isObject3D)) {
      if (!cam) a = 0;
      else {
        const v = p.tmp || (p.tmp = cam.position.clone());
        if (at.isObject3D) at.getWorldPosition(v); else v.copy(at);
        const f = p.from && (p.from.isObject3D ? p.from.position : p.from), m = cam.matrixWorld.elements;
        const d = f ? Math.hypot(v.x - f.x, v.y - f.y, v.z - f.z) : Math.hypot(v.x - m[12], v.y - m[13], v.z - m[14]);
        if (d > p.range) a = 0; else if (d > p.range * 0.8) a = (p.range - d) / (p.range * 0.2);
        if (a > 0 && p.occlude && p.k++ % 6 === 0) p.occ = !!p.occlude(v, cam);
        if (p.occ) a = 0;
        v.project(cam);
        if (v.z > 1 || v.z < -1) a = 0;
        x = vx + (v.x + 1) * 0.5 * vw; y = vy + (1 - v.y) * 0.5 * vh;
        if (x < -40 || y < -40 || x > innerWidth + 40 || y > innerHeight + 40) a = 0;
      }
    } else if (a) { x = at.x; y = at.y; }
    x = Math.round(x + p.offset[0]); y = Math.round(y + p.offset[1]);
    if (a > 0 && (x !== p.x || y !== p.y)) { p.x = x; p.y = y; p.el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-100%)`; }
    const q = Math.round(a * 20) / 20; if (q !== p.op) { p.op = q; p.el.style.opacity = String(q); p.el.style.visibility = q ? '' : 'hidden'; }
  }

  // ---- widgets
  function toast(text, t = {}) {
    if (t.kind === 'bad') sound('error');
    const el = h('div', 'lgu-toast'); el.dataset.kind = t.kind || 'info'; el.setAttribute('role', 'status');
    if (t.icon) el.appendChild(h('span', 'lgu-toast-i', t.icon)); el.appendChild(h('span', '', text));
    toastBox.appendChild(el); while (toastBox.children.length > o.maxToasts) toastBox.firstChild.remove();
    const close = () => { if (!el.isConnected || el.classList.contains('out')) return; el.classList.add('out'); later(() => el.remove(), 420); };
    later(close, (t.time ?? 3) * 1000);
    return { element: el, close };
  }
  function objective(text, ob = {}) {
    const el = h('div', 'lgu-obj'), x = h('div', 'lgu-obj-x', text), d = h('div', 'lgu-obj-d', ob.detail || ''); d.hidden = !ob.detail;
    el.append(h('div', 'lgu-obj-t', ob.label ?? 'Objective'), x, d); objBox.appendChild(el);
    const api = { element: el,
      set(t2, det) { if (t2 != null) x.textContent = t2; if (det !== undefined) { d.textContent = det || ''; d.hidden = !det; } return api; },
      done() { el.classList.add('done'); later(() => el.classList.add('out'), 2500); later(() => el.remove(), 3100); return api; },
      remove() { el.remove(); } };
    return api;
  }
  const colour = (c) => (['good', 'warn', 'bad', 'accent'].includes(c) ? `var(--u-${c})` : c);
  function bar(b = {}) {
    let value = b.value ?? 100, max = b.max ?? 100, last = -1;
    const el = h('div', 'lgu-bar'), hd = h('div', 'lgu-bar-h'), val = h('span', 'lgu-bar-v'), tr = h('div', 'lgu-bar-t'), lag = h('i', 'lgu-bar-lag'), fill = h('i', 'lgu-bar-f');
    el.style.setProperty('--c', colour(b.color || 'good')); if (b.width) el.style.setProperty('--w', b.width + 'px');
    if (b.segments) { tr.classList.add('seg'); tr.style.setProperty('--n', String(b.segments)); }
    hd.append(h('span', '', b.label || ''), val); tr.append(lag, fill); el.append(hd, tr); hd.hidden = !b.label && b.showValue === false;
    tr.setAttribute('role', 'meter'); tr.setAttribute('aria-label', b.label || 'bar');
    (slots[b.slot] || slots['bottom-left']).appendChild(el);
    const api = { element: el,
      set(v, m) {
        value = v; if (m != null) max = m; const t = clamp01(max ? v / max : 0);
        val.textContent = b.format ? b.format(v, max) : String(Math.round(v)); tr.setAttribute('aria-valuenow', String(Math.round(v)));
        if (t === last) return api;
        lag.style.transitionDuration = t > last ? '0s' : ''; fill.style.transform = lag.style.transform = `scaleX(${t})`;
        el.classList.toggle('low', t <= (b.low ?? 0.25) && t > 0); last = t; return api;
      },
      get value() { return value; }, remove() { el.remove(); } };
    return api.set(value, max);
  }
  function gauge(gs = {}) {
    const max = gs.max ?? 200, red = gs.redline ?? 0.8, n = gs.ticks ?? 11, R = 42, Lr = R * 1.5 * Math.PI;
    const P = (deg, r) => { const a = deg * Math.PI / 180; return `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`; };
    let ticks = '';
    for (let i = 0; i < n; i++) { const deg = 135 + 270 * i / (n - 1), major = i % 2 === 0; ticks += `<path class="tk" d="M${P(deg, major ? 33 : 35)}L${P(deg, 38)}"/>`; if (major) ticks += `<text class="tl" x="${P(deg, 27).split(' ')[0]}" y="${P(deg, 27).split(' ')[1]}">${Math.round(max * i / (n - 1))}</text>`; }
    const el = h('div', 'lgu-gauge'); el.style.setProperty('--s', (gs.size ?? 150) + 'px');
    el.innerHTML = `<svg viewBox="0 0 100 100" role="meter" aria-label="${gs.label || 'Speed'}"><path class="lgu-ga0" d="M${P(135, R)}A${R} ${R} 0 1 1 ${P(45, R)}"/>`
      + `<path class="lgu-gr" d="M${P(135 + 270 * red, R + 4.5)}A${R + 4.5} ${R + 4.5} 0 0 1 ${P(45, R + 4.5)}" style="stroke-width:2"/>`
      + `<path class="lgu-ga" d="M${P(135, R)}A${R} ${R} 0 1 1 ${P(45, R)}" stroke-dasharray="${Lr.toFixed(2)}" stroke-dashoffset="${Lr.toFixed(2)}"/>${ticks}`
      + `<g class="lgu-gn"><line x1="50" y1="50" x2="50" y2="17"/><circle cx="50" cy="50" r="3.2"/></g>`
      + `<text class="lgu-gv" x="50" y="74">0</text><text class="lgu-gu" x="50" y="82">${(gs.unit ?? 'km/h').toUpperCase()}</text><text class="lgu-gg" x="50" y="93"></text></svg>`;
    (slots[gs.slot] || slots['bottom-right']).appendChild(el);
    const needle = el.querySelector('.lgu-gn'), arc = el.querySelector('.lgu-ga'), num = el.querySelector('.lgu-gv'), gearT = el.querySelector('.lgu-gg'), svg = el.firstChild;
    let lastV = NaN;
    const api = { element: el,
      set(v) { const r = Math.round(v); if (r === lastV) return api; lastV = r; const t = clamp01(v / max); needle.style.transform = `rotate(${(-135 + 270 * t).toFixed(1)}deg)`; arc.style.strokeDashoffset = (Lr * (1 - t)).toFixed(2); num.textContent = String(Math.max(0, r)); svg.setAttribute('aria-valuenow', String(r)); el.classList.toggle('red', t >= red); return api; },
      gear(g) { gearT.textContent = g == null ? '' : String(g); return api; }, remove() { el.remove(); } };
    return api.set(gs.value ?? 0);
  }
  function crosshair(style = 'cross', c = {}) {
    const api = { set(s) { xh.dataset.style = s || 'none'; return api; }, spread(px) { xh.style.setProperty('--gap', (c.gap ?? 6) + px + 'px'); return api; },
      hit() { xh.classList.remove('hit'); void xh.offsetWidth; xh.classList.add('hit'); return api; } };
    if (c.color) xh.style.setProperty('--xc', c.color); if (c.gap != null) xh.style.setProperty('--gap', c.gap + 'px');
    return api.set(style);
  }
  let hurtL = 0, vigBase = 0, vigLast = -1;
  const hudApi = {
    add(slot, content, a = {}) {
      const el = typeof content === 'string' ? h('div', 'lgu-card', content) : content;
      if (el.style.position === 'fixed' || el.style.position === 'absolute') Object.assign(el.style, { position: 'relative', top: '', right: '', bottom: '', left: '', margin: '0', zIndex: '' });
      el.style.pointerEvents = el.style.pointerEvents || 'none'; if (a.order != null) el.style.order = String(a.order);
      (slots[slot] || slots[slot + '-center'] || slots.center).appendChild(el); return el;
    },
    slot: (name) => slots[name] || slots[name + '-center'] || null,
  };

  // ---- frame loop
  let raf = 0, lastT = performance.now();
  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000)); lastT = now;
    pollPad(dt); paintLoad(dt);
    if (overlay === 'settings' && settingsObj && !settingsObj.isOpen) closeOverlay();
    if (screen === 'hud' && hintsOn && (hintT += dt) > o.hintTime) { hintsOn = false; for (const c of ctl) retire(c, true); }
    hurtL = Math.max(0, hurtL - dt * 1.6); const vo = Math.min(1, vigBase + hurtL);
    if (Math.abs(vo - vigLast) > 0.005) { vigLast = vo; vig.style.opacity = vo.toFixed(3); }
    const cam = lastCam || o.camera; for (const p of prompts) placePrompt(p, p.camera || cam);
  }
  raf = requestAnimationFrame(tick);

  // ---- start
  if (o.start === 'loading' || o.start === 'play') { afterLoad = o.start === 'play' ? 'play' : 'title'; show('loading'); }
  else if (o.start === 'title') show('title');

  const ui = {
    get state() { return screen; }, get playing() { return screen === 'hud'; }, get paused() { return screen === 'pause'; }, get device() { return device; },
    root, slots, settings: settingsObj, loading, hud: hudApi, hints: hintsApi, touch,
    play, pause, resume, quit, show(s) { if (s === 'hud') { pendingPlay = pendingPlay || { continued: false }; startPlay(); } else if (s === 'pause') { if (screen !== 'hud') show('hud'); pause(); } else show(s); },
    openSettings, openControls,
    setTitle(t, s) { if (t != null) { h1.textContent = t; lTitle.textContent = t; } if (s != null) { sub.textContent = s; sub.hidden = !s; } },
    setTheme, sound, on(ev, fn) { (subs[ev] || (subs[ev] = new Set())).add(fn); return () => subs[ev].delete(fn); },
    update(dt, camera) { if (camera) lastCam = camera; for (const p of prompts) placePrompt(p, p.camera || lastCam); },
    prompt, toast, objective, bar, gauge, crosshair,
    hurt(amount = 0.5) { hurtL = Math.min(1, hurtL + amount * (rmOn() ? 0.6 : 1)); },
    vignette(level = 0) { vigBase = clamp01(level) * 0.7; },
    destroy() {
      cancelAnimationFrame(raf); for (const [t, ev, fn, op] of L) t.removeEventListener(ev, fn, op); for (const id of timers) clearTimeout(id);
      for (const c of heldKeys) fireKey(c, false); if (o.input && o.input.hold) for (const a of heldActs) o.input.hold(a, false);
      if (typeof offSet === 'function') offSet(); if (ownSettings && settingsObj) settingsObj.dispose();
      root.remove(); document.body.classList.remove('lgu-kb'); for (const k in subs) subs[k].clear();
    },
  };
  if (o.crosshair) crosshair(o.crosshair);
  return ui;
}
