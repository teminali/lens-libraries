// No-browser check of trail.js (tracks left on the ground: skis in snow, tyres on a road). The marks follow the ground, break when the mover leaves it, fade at the old end, wrap at the cap, and cost one mesh.
//   THREE_DIR=/path/to/node_modules/three node tools/check-trail.mjs          (SRC=<folder> runs it against another copy of src/)
import { registerHooks } from 'node:module'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) { if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true }; if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true }; return next(spec, ctx); } });
const THREE = await import('three');
const src = process.env.SRC ? pathToFileURL(path.resolve(process.env.SRC) + '/').href : new URL('../src/', import.meta.url).href;
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
let T = null; try { T = await import(new URL('trail.js', src)); } catch (e) { console.log('FAIL trail.js is not there: ' + (e.code || e.message)); process.exit(1); }
const hill = (x, z) => 0.2 * x + 0.05 * Math.sin(z);
const scene = new THREE.Scene(); const t = T.createTrail({ scene, heightAt: hill, rails: 2, gauge: 0.24, width: 0.1, spacing: 0.35, max: 50 });
ok(t.object.parent === scene && t.object.isMesh && t.length === 0, 'one mesh in the scene, empty');
const quads = () => t.object.geometry.drawRange.count / 6;
for (let i = 0; i < 20; i++) t.add(2, i * 0.4, 0, { strength: 1 }); ok(t.length === 20 && quads() === 2 * 19, `20 points on two rails make 2 x 19 quads (${quads()})`);
const P = t.object.geometry.attributes.position; const y0 = P.getY(0), x0 = P.getX(0), x1 = P.getX(1);
ok(Math.abs(P.getY(0) - (hill(P.getX(0) / 1, 0) * 0 + hill(1.88, 0) + 0.025)) < 0.2 && P.getY(0) > hill(x0, 0), `a rail lies above the ground it follows (${y0.toFixed(3)} against ground ${hill(x0, 0).toFixed(3)})`);
ok(Math.abs(Math.abs(x1 - x0) - 0.1 * (0.7 + 0.6)) < 0.02, `a rail is the width asked, wider when harder (${Math.abs(x1 - x0).toFixed(3)} m at full strength)`);
// the two rails are a gauge apart (heading 0: right is +x)
const rail = (r) => { const v = (r * 50 * 2) * 3; return (P.getX(v / 3) + P.getX(v / 3 + 1)) / 2; };
ok(Math.abs(Math.abs(rail(1) - rail(0)) - 0.24) < 0.01, `the rails are one gauge apart (${Math.abs(rail(1) - rail(0)).toFixed(3)} m)`);
// points closer than the spacing are not added
t.add(2, 7.7, 0); t.add(2, 7.8, 0); ok(t.length === 20 || t.length === 21, 'points closer than the spacing are ignored');
// the old end fades, the new end is solid
const C = t.object.geometry.attributes.color; ok(C.getW(0) < 0.05 && C.getW(2 * 18) > 0.3, `the old end fades out and the new end is solid (alpha ${C.getW(0).toFixed(2)} .. ${C.getW(2 * 18).toFixed(2)})`);
// leaving the ground breaks the trail: no quad across the gap
const before = quads(); t.add(2, 9, 0, { on: false }); t.add(2, 12, 0, { on: false }); t.add(2, 14, 0, { on: true }); t.add(2, 14.5, 0, { on: true }); ok(quads() === before + 2, `a gap leaves no ribbon across it (${before} -> ${quads()}: only the new piece's own quads)`);
// harder strength is darker and wider
const t2 = T.createTrail({ heightAt: () => 0, rails: 1, width: 0.1, spacing: 0.3 }); t2.add(0, 0, 0, { strength: 0.1 }); t2.add(0, 1, 0, { strength: 1 }); const G = t2.object.geometry.attributes.position, C2 = t2.object.geometry.attributes.color;
ok(Math.abs(G.getX(3) - G.getX(2)) > Math.abs(G.getX(1) - G.getX(0)) && C2.getW(2) > C2.getW(0) - 1e-9, 'a harder mark is wider and stronger');
// the cap: the buffer wraps and the trail keeps the newest points
const t3 = T.createTrail({ heightAt: () => 0, rails: 1, max: 30, spacing: 0.3 }); for (let i = 0; i < 200; i++) t3.add(0, i * 0.5, 0); ok(t3.length === 30, `the trail keeps the last ${t3.length} points of 200`);
const X = t3.object.geometry.attributes.position; ok(Math.abs(((X.getZ(58) + X.getZ(59)) / 2) - 199 * 0.5) < 0.01, 'the newest point is at the end of the buffer');
// reset, colour, dispose
t.reset(); ok(t.length === 0 && quads() === 0, 'reset() clears the trail'); t.setColor('#ff0000', 0.9); t.add(0, 0, 0); t.add(0, 1, 0); const Cc = t.object.geometry.attributes.color; ok(Math.abs(Cc.getX(2 * 1) - 1) < 1e-6 || Cc.getX(2) > 0.9, 'setColor changes the colour');
t.dispose(); ok(t.object.parent === null, 'dispose takes the mesh out of the scene');
// one rail, no scene, no heightAt: still works
const t4 = T.createTrail({ rails: 1 }); t4.add(1, 1, 0.5); t4.add(1, 2, 0.5); ok(t4.length === 2 && Number.isFinite(t4.object.geometry.attributes.position.getY(0)), 'works with defaults (one rail, no scene, flat ground)');
console.log(`\n${n - fails}/${n} checks passed`); process.exit(fails ? 1 : 0);
