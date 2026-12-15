// No-browser check: a position given as TWO numbers is [x, z] on the ground there, in every part that takes a position (lens movers, course points and gates are [x, z]).
//   THREE_DIR=/path/to/node_modules/three node tools/check-position-xz.mjs          (SRC=<folder> runs it against another copy of src/)
// Bench surprise-alpine leg 10 (2026-12-07): createBuilding({ position: [lodge.x, lodge.z] }) read z as y and NaN as z, and three logged NaN geometry; the model spent a look and a hunt on it.
import { registerHooks } from 'node:module'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const src = process.env.SRC ? pathToFileURL(path.resolve(process.env.SRC) + '/').href : new URL('../src/', import.meta.url).href;
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const at = (p) => `(${[p.x, p.y, p.z].map((v) => Number(v).toFixed(2)).join(', ')})`;
const ground = (x, z) => 0.5 * x + 0.25 * z + 10;
const tryPart = async (name, fn) => { try { await fn(); } catch (e) { ok(false, `${name}: ${String(e && e.message || e).slice(0, 160)}`); } };

await tryPart('figure', async () => {
  const { createFigure } = await import(new URL('figure.js', src));
  const f = createFigure({ kind: 'human', position: [4, 9], heightAt: ground });
  ok(Math.abs(f.object.position.x - 4) < 1e-9 && Math.abs(f.object.position.z - 9) < 1e-9 && Math.abs(f.object.position.y - ground(4, 9)) < 1e-6, `createFigure position [4, 9] stands at x 4, z 9 on the ground ${at(f.object.position)}`);
  const g = createFigure({ kind: 'human', position: [1, 2, 3] });
  ok(g.object.position.x === 1 && g.object.position.y === 2 && g.object.position.z === 3, `[x, y, z] keeps its three numbers ${at(g.object.position)}`);
});
await tryPart('chibi', async () => {
  const { createChibi } = await import(new URL('chibi.js', src));
  const c = createChibi({ position: [4, 9], heightAt: ground });
  ok(Math.abs(c.object.position.z - 9) < 1e-9 && Number.isFinite(c.object.position.y), `createChibi position [4, 9] stands at z 9 ${at(c.object.position)}`);
});
await tryPart('animals', async () => {
  const { createAnimal } = await import(new URL('animals.js', src));
  const a = createAnimal({ species: 'dog', position: [4, 9], heightAt: ground });
  ok(Math.abs(a.object.position.z - 9) < 1e-9 && Number.isFinite(a.object.position.y), `createAnimal position [4, 9] stands at z 9 ${at(a.object.position)}`);
});
await tryPart('building', async () => {
  const { levelGround } = await import(new URL('building.js', src));
  const h = levelGround(ground, { kind: 'cabin', position: [40, 60] });
  const y = h(40, 60), far = h(400, 600);
  ok(Number.isFinite(y) && Math.abs(far - ground(400, 600)) < 1e-6 && Math.abs(h(40.5, 60.5) - y) < 1e-6, `levelGround position [40, 60] flattens a pad at x 40, z 60 (y ${Number(y).toFixed(2)}) and leaves the far ground alone`);
});
console.log(`\n${n - fails}/${n} checks passed`); process.exit(fails ? 1 : 0);
