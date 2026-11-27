// No-browser check of figure.js: builds every kind, and measures the face faults the eye catches first:
//  - where a finer mesh region (mouth, head, hands) overlaps its parent the two shade alike (no ring of tilted normals around the mouth);
//  - the dark lip line is painted only between the lips, not along the head/jaw weight split across the cheeks, hair and throat.
//   THREE_DIR=/path/to/node_modules/three node tools/check-figure.mjs
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three (npm i three@0.170.0)'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const { createFigure, FIGURE_KINDS } = await import(new URL(process.env.FIGURE_JS ? pathToFileURL(path.resolve(process.env.FIGURE_JS)).href : '../src/figure.js', import.meta.url));

let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const lum = (c, i) => 0.2126 * c.getX(i) + 0.7152 * c.getY(i) + 0.0722 * c.getZ(i);

// the body's rest-pose vertices in the figure's space, with what each is bound to
function body(f) {
  f.object.updateMatrixWorld(true);
  const m = f.mesh, g = m.geometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const bone = (name) => m.skeleton.bones.findIndex((b) => b.name === name), at = (name) => { const v = new THREE.Vector3(); m.skeleton.bones[bone(name)].getWorldPosition(v); return v; };
  const wOf = (i, b) => { let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === b) w += sw.getComponent(i, k); return w; };
  return { g, P, N, C, n: P.count, bone, at, wOf };
}

// 1. every kind builds at every detail, finite
{
  const t0 = performance.now(); let n = 0, bad = 0;
  for (const kind of FIGURE_KINDS) for (const detail of ['low', 'medium', 'high']) {
    if (detail === 'high' && !['human', 'elder', 'creature'].includes(kind)) continue;
    const f = createFigure({ kind, seed: 3, detail }); n++;
    const a = f.mesh.geometry.attributes; for (const k of ['position', 'normal', 'color']) if (!a[k].array.every(Number.isFinite)) bad++;
  }
  ok(bad === 0, `every kind builds finite (${n} builds, ${Math.round((performance.now() - t0) / n)} ms each)`);
}

// 2. overlap seams shade alike: vertices of different mesh pieces lying within 0.6 mm of each other face the same way
{
  const f = createFigure({ kind: 'human', seed: 3, detail: 'high' }), B = body(f), { g, P, N, n } = B;
  const idx = g.index.array, par = new Int32Array(n).map((_, i) => i), find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]), b = find(idx[t + 1]), c = find(idx[t + 2]); par[b] = a; par[find(c)] = a; }
  const eyes = ['eyeL', 'eyeR'].map(B.at), jaw = B.bone('jaw'), mouth = new THREE.Vector3(); let mc = 0;
  for (let i = 0; i < n; i++) { const w = B.wOf(i, jaw); if (w > 0.3 && w < 0.7 && Math.abs(P.getX(i) - eyes[0].x * 0.5 - eyes[1].x * 0.5) < 0.006 && N.getZ(i) > 0.5) { mouth.x += P.getX(i); mouth.y += P.getY(i); mouth.z += P.getZ(i); mc++; } }
  mouth.divideScalar(mc || 1);
  const skip = (x, y, z) => eyes.some((e) => Math.hypot(x - e.x, y - e.y, z - e.z) < 0.025) || (Math.abs(y - mouth.y) < 0.012 && Math.abs(x - mouth.x) < 0.03 && z > mouth.z - 0.03);
  const cell = 0.0006, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < n; i++) { const k = key(P.getX(i), P.getY(i), P.getZ(i)); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
  let pairs = 0, tilted = 0;
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i); if (skip(x, y, z)) continue;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell), ri = find(i);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const j of grid.get(`${cx + a},${cy + b},${cz + c}`) || []) {
      if (j <= i || find(j) === ri) continue;
      if (Math.hypot(P.getX(j) - x, P.getY(j) - y, P.getZ(j) - z) > cell) continue;
      const dot = N.getX(i) * N.getX(j) + N.getY(i) * N.getY(j) + N.getZ(i) * N.getZ(j); if (dot < 0.5) continue;   // opposite sheets (lips, lids) are not a seam
      pairs++; if (dot < Math.cos(6 * Math.PI / 180)) tilted++;
    }
  }
  ok(pairs > 50 && tilted / pairs < 0.03, `overlapping region meshes shade alike: ${tilted} of ${pairs} close pairs from different pieces differ by more than 6°`);

  // 3. the dark lip line stays between the lips
  const C = B.C, skinL = (() => { const ls = []; for (let i = 0; i < n; i++) if (Math.abs(P.getY(i) - mouth.y - 0.03) < 0.01 && Math.abs(P.getX(i) - mouth.x) > 0.03 && N.getZ(i) > 0.3) ls.push(lum(C, i)); ls.sort((p, q) => p - q); return ls[ls.length >> 1] || 0.5; })();
  let off = 0;
  for (let i = 0; i < n; i++) { const w = B.wOf(i, jaw); if (w > 0.04 && w < 0.96 && Math.abs(P.getX(i) - mouth.x) > 0.032 && lum(C, i) < skinL * 0.55) off++; }
  ok(off < 20, `no dark lip paint beyond the mouth corners (${off} dark vertices on the head/jaw split away from the mouth)`);
}

console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
