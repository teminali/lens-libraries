// No-browser check of the sport props in props.js (slalom_pole, pennant, finish_banner): they are in the library, drawn in code, with real sizes, colliders and aliases, so a race
// game places a gate with createProp instead of a flat-coloured box. Found 2026-12-06 (alpine leg 5): gates, poles, arch and lodge were THREE.MeshStandardMaterial({ color }) boxes.
//   THREE_DIR=/path/to/node_modules/three node tools/check-props-sport.mjs          (PROPS=<file> runs it against another copy of props.js)
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const file = process.env.PROPS ? path.resolve(process.env.PROPS) : new URL('../src/props.js', import.meta.url).pathname;
const P = await import(pathToFileURL(file).href);
const names = P.propNames('sport');
ok(['slalom_pole', 'pennant', 'finish_banner'].every((k) => names.includes(k)), `the sport category lists slalom_pole, pennant and finish_banner (${names.join(', ')})`);
if (!names.includes('slalom_pole')) { console.log(`\n${n - fails}/${n} checks passed`); process.exit(1); }
const pole = P.createProp('slalom_pole', { variant: 0 });
ok(pole.size.y > 2.1 && pole.size.y < 2.6 && pole.size.x > 0.5 && pole.size.x < 1.1, `a slalom pole is about 2.3 m tall with a flag beside it (${pole.size.toArray().map((x) => x.toFixed(2)).join(' x ')})`);
ok(pole.colliders && pole.colliders.length >= 1, 'a slalom pole gives a collider hint for collide.js');
let meshes = 0, tris = 0; pole.object.traverse((m) => { if (m.isMesh) { meshes++; tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; } });
ok(meshes >= 3 && meshes <= 12 && tris > 100, `it is merged to a few meshes with real detail (${meshes} meshes, ${Math.round(tris)} triangles)`);
const red = P.createProp('slalom_pole', { variant: 0 }), blue = P.createProp('slalom_pole', { variant: 1 }), paint = P.createProp('slalom_pole', { color: 0x00ff00 });
const sig = (p) => { let s = ''; p.object.traverse((m) => { const c = m.isMesh && m.geometry.attributes.color; if (c) s += [c.getX(0), c.getY(0), c.getZ(0)].map((x) => x.toFixed(2)).join('/') + ','; }); return s; }; // part colours are vertex colours
ok(sig(red) !== sig(blue) && sig(paint) !== sig(red), 'variants 0 and 1 are red and blue, and `color` paints any colour');
ok(P.createProp('gate_pole', {}).name === 'slalom_pole' && P.createProp('flag', {}).name === 'pennant' && P.createProp('finish', {}).name === 'finish_banner', 'gate_pole, flag and finish are understood (aliases)');
const banner = P.createProp('finish_banner', { width: 12 });
const narrow = P.createProp('finish_banner', { width: 6 });
ok(narrow.size.x < 7 && banner.size.x > 11.5 && banner.size.x < 12.8 && banner.size.y > 5 && banner.size.y < 5.8, `a finish banner spans its width between two posts, 6 m and 12 m apart give different banners (${narrow.size.x.toFixed(2)} / ${banner.size.toArray().map((x) => x.toFixed(2)).join(' x ')})`);
ok(banner.colliders.length === 2, 'its two posts are colliders, the span between them is clear to ride through');
const flag = P.createProp('pennant', { variant: 0 });
ok(flag.size.y > 3.5 && flag.size.y < 4.0, `a pennant stands on a 3.6 m pole (${flag.size.y.toFixed(2)} m)`);
console.log(`\n${n - fails}/${n} checks passed`); process.exit(fails ? 1 : 0);
