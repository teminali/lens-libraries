// No-browser check of terrain regions: one world made of several landscapes (createHeightfield / createTerrain { regions: [{ preset, at, radius, blend }] }).
//   THREE_DIR=/path/to/node_modules/three node tools/check-regions.mjs
// Owner, 2026-12-15: "scale the graphics engines to cover much broader landscape environments for fully flex open world"; a world was one preset.
import { registerHooks } from 'node:module'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  return next(spec, ctx);
} });
const { createHeightfield } = await import(new URL('../src/terrain.js', import.meta.url).href);
let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const opts = { preset: 'temperate', size: 6000, seed: 3 };
const ALP = [0, -1300], DES = [1300, 900], FARM = [-1300, 800];
const base = createHeightfield(opts);
const world = createHeightfield({ ...opts, regions: [{ preset: 'alpine', at: ALP, radius: 800 }, { preset: 'desert', at: DES, radius: 700 }, { preset: 'farmland', at: FARM, radius: 600 }] });
ok(Array.isArray(world.regions) && world.regions.length === 3, `three regions (${world.regions ? world.regions.map((r) => r.preset).join(', ') : 'none'})`);
const count = (c, r, f) => { const n = {}; for (let k = 0; k < 400; k++) { const a = k * 2.399963, d = r * Math.sqrt((k + 0.5) / 400), b = f(c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d); n[b] = (n[b] || 0) + 1; } return n; };
const land = (n) => Object.entries(n).filter(([b]) => b !== 'water').reduce((s, [, v]) => s + v, 0) || 1;
const des = count(DES, 350, world.biomeAt), alp = count(ALP, 400, world.biomeAt), baseDes = count(DES, 350, base.biomeAt);
ok((des.desert || 0) / land(des) > 0.5 && !(baseDes.desert), `the desert region is desert (${JSON.stringify(des)}; the plain world there: ${JSON.stringify(baseDes)})`);
{ const ar = world.regions[0], high = [], low = []; for (let k = 0; k < 600; k++) { const a = k * 2.399963, d = 1600 * Math.sqrt((k + 0.5) / 600), x = ALP[0] + Math.cos(a) * d, z = ALP[1] + Math.sin(a) * d, h = world.heightAt(x, z); (h > ar.snowLine + 25 && world.slopeAt(x, z) < 0.38 ? high : h < ar.snowLine - 40 ? low : []).push(world.biomeAt(x, z)); }   // high: where snow can lie (rock faces stay rock)
  const frac = (l, f) => l.filter(f).length / Math.max(1, l.length);
  ok(high.length >= 10 && frac(high, (b) => b === 'snow') > 0.8, `the alpine range wears a snowcap, out through its border: where snow can lie above its snow line (${ar.snowLine.toFixed(0)} m), ${(frac(high, (b) => b === 'snow') * 100).toFixed(0)}% of ${high.length} points are snow`);
  ok(frac(low, (b) => b === 'snow') < 0.05, `below its snow line the snow follows the ground, not the border (${(frac(low, (b) => b === 'snow') * 100).toFixed(0)}% of ${low.length} low points snowed)`); }
let maxHere = -Infinity; for (let k = 0; k < 400; k++) { const a = k * 2.4, d = 500 * Math.sqrt(k / 400); maxHere = Math.max(maxHere, world.heightAt(ALP[0] + Math.cos(a) * d, ALP[1] + Math.sin(a) * d)); }
ok(maxHere > base.maxHeight * 1.2, `the alpine range stands higher than the plain world's top (${maxHere.toFixed(0)} m vs ${base.maxHeight.toFixed(0)} m)`);
// far from every region the world is the plain preset, exactly
let same = 0; for (const [x, z] of [[2200, -2200], [-2300, -1900], [0, 2600], [2600, -400]]) if (Math.abs(world.heightAt(x, z) - base.heightAt(x, z)) < 1e-6 && world.biomeAt(x, z) === base.biomeAt(x, z)) same++;
ok(same === 4, `away from the regions the world is the base preset (${same}/4 points identical)`);
// weights: a partition of one everywhere, full inside, none far away; borders without cliffs (no step over 1.5 m across 1 m anywhere on a crossing)
let sumOk = true; for (let k = 0; k < 300; k++) { const w = world.regionWeights((k * 37) % 6000 - 3000, (k * 91) % 6000 - 3000); if (Math.abs(w.reduce((a, b) => a + b, 0) - 1) > 1e-6 || w.some((v) => v < 0 || v > 1)) sumOk = false; }
ok(sumOk, 'region weights sum to 1 everywhere');
ok(world.regionWeights(...DES)[2] > 0.99 && world.regionWeights(2600, -400)[0] > 0.99, 'a region is whole at its centre, absent far away');
let jump = 0, at = null; const step = (f, x, z) => Math.abs(f.heightAt(x - 1, z) - f.heightAt(x, z));
world.regions.forEach((rg, i) => { const [cx, cz] = rg.at; for (let d = 0; d < rg.radius * 2.4; d += 1) { const x = cx - d, z = cz;   // walking out of the region: the slope the blend adds beyond both landscapes' own
  const s = step(world, x, z) - Math.max(step(base, x, z), step(rg.heightfield, x, z)); if (s > jump) { jump = s; at = [x, z]; } } });
ok(jump < 0.45, `borders blend into a long rise, no ring of cliffs: the steepest extra slope a border adds is ${jump.toFixed(2)} m per m${at ? ' at ' + at.map((v) => v.toFixed(0)) : ''}`);
const t0 = performance.now(); for (let k = 0; k < 20000; k++) world.heightAt((k % 200) * 30 - 3000, Math.floor(k / 200) * 30 - 3000); const per = (performance.now() - t0) / 20000 * 1000;
ok(per < 60, `heightAt costs ${per.toFixed(1)} us a call`);
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
