// No-browser check of kit.js's material names: a name the kit has no preset for is understood (its first known word, a material word such as brass or oak,
// a tone or colour word) and drawn close to what was meant, with one warning that lists the kit's own names, instead of an error that stopped the game.
// Found 2026-11-26 (typing leg 1, Gemini 3.5 Flash Lite): "lens kit: no material 'brass'", then 'wood_dark', each a page error, guessed one at a time.
//   THREE_DIR=/path/to/node_modules/three node tools/check-kit.mjs          (KIT=<file> runs it against another copy of kit.js beside its imports)
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three (npm i three@0.170.0)'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
// the kit paints a few canvas textures when made: a canvas that takes every call
const sink = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'width' || k === 'height' ? 256 : sink()), apply: () => sink(), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => sink(), style: {} }) };
const THREE = await import('three');
const { createKit } = await import(process.env.KIT ? pathToFileURL(path.resolve(process.env.KIT)).href : new URL('../src/kit.js', import.meta.url));

let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const warns = []; console.warn = (m) => warns.push(String(m));
const kit = createKit({ materials: { get: (kind, o) => ({ kind, color: o.color }), enhance() {} } });
const get = (k) => { try { return kit.material(k); } catch (e) { return { error: e.message }; } };
const hsl = (hex) => new THREE.Color(hex).getHSL({});

const brass = get('brass');
ok(!brass.error && brass.kind === 'metal_brushed' && hsl(brass.color).h > 0.08 && hsl(brass.color).h < 0.15, `"brass" is a warm metal, not an error (${brass.error || brass.kind + ' #' + (brass.color || 0).toString(16)})`);
const wood = get('wood_dark'), plain = get('wood');
ok(!wood.error && wood.kind === 'wood' && hsl(wood.color).l < 0.3 && hsl(wood.color).s > 0.2, `"wood_dark" is wood, darker and still brown (${wood.error || '#' + (wood.color || 0).toString(16)})`);
const brick = get('old brick');
ok(!brick.error && brick.kind === 'brick' && hsl(brick.color).h < 0.08, `"old brick" is brick, its red kept (${brick.error || '#' + (brick.color || 0).toString(16)})`);
ok(!get('red plastic').error && get('red plastic').kind === 'plastic', 'a colour word with a known kind ("red plastic") is that kind in that colour');
ok(!get('qwerty').error, 'a name with no known word at all still draws (a plain surface) instead of stopping the game');
ok(plain.kind === 'wood' && plain.color === undefined && get('steel').kind === 'metal_brushed', 'the kit\'s own names are unchanged');
get('brass');
ok(warns.filter((w) => w.includes("'brass'")).length === 1 && /The kit's materials: brick,/.test(warns[0] || ''), `one warning per unknown name, listing the kit's names (${warns.length} for 5 names asked 6 times)`);
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
