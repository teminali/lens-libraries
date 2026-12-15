/**
 * lens-graphics/cloth.js: real clothing on any rigged figure, for three.js r160 and later. It looks at a figure's mesh (made from a picture, by hand or by code),
 * finds what is cloth on it (what is thin as a sheet: skirts, strips, sashes, capes, coat tails, wide sleeves, flags), and simulates exactly that: the cloth hangs,
 * swings, drapes over the moving legs, catches the wind, slides and folds in layers, while every triangle of the detailed mesh rides on it. A few hundred to a few
 * thousand points are solved on the CPU by a small engine of our own (cloth-core.js, Rust as WebAssembly: 1-5 ms) against the body's real skin; the mesh itself, 100 000 triangles or more, is moved by the graphics card as ordinary skinning, so shadows,
 * fog, post effects and every material go on working, on any machine that can draw a skinned mesh.
 *
 *   import { wearCloth } from 'lens-graphics/cloth.js';
 *   const cloth = wearCloth(hero.body, { fabric: 'linen' });             // a body of model.js / prop.js, a SkinnedMesh, or any object that holds them
 *   // every frame, after the body's own update:
 *   hero.update(dt); cloth.update(dt);
 *
 * Options: fabric (a name of FABRICS: silk cotton linen wool leather pelt chain banner, or { ...own numbers }), wind ({ dir: [x, z], speed: m/s, gust: 0..1 } or
 * (x, y, z, t, out) => void that writes m/s into out), detail (1: spacing of the points, 0.5 coarse for crowds, 1.5 fine for a close-up hero), steps (8 solver steps a
 * frame at 60 Hz), thin (how thick a sheet may be, in shares of the height: 0.018), skip (regex of bones whose thin parts are never cloth: hands, feet, head),
 * ground (y the cloth lies on: the body's own feet, null for none), only (regex: cloth only where these bones hold it).
 * Returned: { update(dt), points, pieces, ms (smoothed cost), wind, fabric, kick([x, y, z], radius, speed), reset(), wear(on) (false: the figure as it was, undressed for a moment), dispose() }.
 * findCloth(data, opts) alone (no three.js in it, runs in node and workers) gives the points, the links and what every vertex hangs on, for baking.
 */
import * as THREE from 'three';
import { clothCore } from './cloth-core.js';

/** What a cloth is like, one line of numbers each: stretch and bend (how much it gives: 0 not at all), weight (kg/m²: heavy cloth minds the wind less), drag (how much air it
 *  catches), keep (how much it stays in the shape it was made in, per second), damp, rub (friction on the body), slow (a thick cloth moves late). */
export const FABRICS = {
  silk: { stretch: 2e-7, bend: 9e-4, weight: 0.08, drag: 1.3, keep: 0.2, damp: 0.35, rub: 0.15 },
  cotton: { stretch: 1e-7, bend: 2e-4, weight: 0.17, drag: 1.1, keep: 0.8, damp: 0.7, rub: 0.35 },
  linen: { stretch: 5e-8, bend: 9e-5, weight: 0.24, drag: 1.1, keep: 1.4, damp: 0.8, rub: 0.4 },
  wool: { stretch: 2e-7, bend: 6e-5, weight: 0.42, drag: 1, keep: 2.2, damp: 1.2, rub: 0.6 },
  leather: { stretch: 1e-8, bend: 8e-6, weight: 0.9, drag: 0.8, keep: 4, damp: 1.6, rub: 0.5 },
  pelt: { stretch: 1e-7, bend: 2e-5, weight: 0.75, drag: 1.2, keep: 3, damp: 1.8, rub: 0.7 },
  chain: { stretch: 0, bend: 2e-3, weight: 4, drag: 0.2, keep: 0, damp: 0.5, rub: 0.25 },
  banner: { stretch: 5e-8, bend: 4e-4, weight: 0.11, drag: 1.6, keep: 0, damp: 0.3, rub: 0.2 },
};
const SKIP = /hand|finger|thumb|index|middle|ring|pinky|toe|foot|eye|jaw|head|neck|ear|tongue|teeth/i;

// ---------------------------------------------------------------- finding it

/** A heap of (cost, node) for walking over the mesh from the nearest to the farthest. */
function heap(cap) {
  const k = new Float32Array(cap), v = new Int32Array(cap); let n = 0;
  return {
    get size() { return n; }, clear() { n = 0; },
    push(c, x) { if (n >= cap) return; let i = n++; while (i) { const p = (i - 1) >> 1; if (k[p] <= c) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = c; v[i] = x; },
    pop() { const top = v[0], c = k[--n], x = v[n]; this.cost = k[0]; let i = 0; for (;;) { let j = 2 * i + 1; if (j >= n) break; if (j + 1 < n && k[j + 1] < k[j]) j++; if (k[j] >= c) break; k[i] = k[j]; v[i] = v[j]; i = j; } k[i] = c; v[i] = x; return top; },
    cost: 0,
  };
}

/**
 * data: { position (Float32Array, bind space, metres at scale `unit`), index, joints, weights (4 a vertex), bones: [{ name, parent (index or -1), head: [x, y, z] }], height }.
 * -> { n, rest (3n), hold (n: 1 held by the body), pj / pw (what bones a held or kept point follows), links, bends, ties, vertex: { id, w } (4 a vertex, -1: not cloth), cut (faces to leave out) }
 */
export function findCloth(data, { thin = 0.018, detail = 1, skip = SKIP, only = null } = {}) {
  const { position: P, index: I, joints: J, weights: W, bones, height: H } = data, nv = P.length / 3, nf = I.length / 3, T = thin * H;
  // one point for every place, though the mesh has several there (its picture's seams)
  const at = new Int32Array(nv), seen = new Map(), q = 2e4 / H; let n = 0; const first = [];
  for (let i = 0; i < nv; i++) { const key = `${Math.round(P[i * 3] * q)},${Math.round(P[i * 3 + 1] * q)},${Math.round(P[i * 3 + 2] * q)}`; let m = seen.get(key); if (m === undefined) { seen.set(key, m = n++); first.push(i); } at[i] = m; }
  seen.clear(); const X = new Float32Array(n * 3), N = new Float32Array(n * 3); for (let m = 0; m < n; m++) for (let c = 0; c < 3; c++) X[m * 3 + c] = P[first[m] * 3 + c];
  const F = new Int32Array(nf * 3), FN = new Float32Array(nf * 3);
  for (let f = 0; f < nf; f++) {
    const a = at[I[f * 3]] * 3, b = at[I[f * 3 + 1]] * 3, c = at[I[f * 3 + 2]] * 3; F[f * 3] = a / 3; F[f * 3 + 1] = b / 3; F[f * 3 + 2] = c / 3;
    const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    FN[f * 3] = x; FN[f * 3 + 1] = y; FN[f * 3 + 2] = z; for (const p of [a, b, c]) { N[p] += x; N[p + 1] += y; N[p + 2] += z; }
  }
  for (let p = 0; p < n * 3; p += 3) { const l = Math.hypot(N[p], N[p + 1], N[p + 2]) || 1; N[p] /= l; N[p + 1] /= l; N[p + 2] /= l; }
  // neighbours on the mesh
  const deg = new Int32Array(n + 1); for (let i = 0; i < F.length; i++) deg[F[i] + 1] += 2; for (let m = 0; m < n; m++) deg[m + 1] += deg[m];
  const near = new Int32Array(deg[n]), fill = deg.slice(0, n); for (let f = 0; f < nf * 3; f += 3) for (let k = 0; k < 3; k++) { const a = F[f + k]; near[fill[a]++] = F[f + ((k + 1) % 3)]; near[fill[a]++] = F[f + ((k + 2) % 3)]; }
  // how thick the figure is under each point: from it inward to the other side
  const cell = T * 0.8, lo = [0, 1, 2].map((c) => { let v = Infinity; for (let p = c; p < X.length; p += 3) if (X[p] < v) v = X[p]; return v - cell; }), cx = (v, c) => Math.floor((v - lo[c]) / cell), grid = new Map(), keyOf = (x, y, z) => x + 2048 * (y + 2048 * z);
  for (let f = 0; f < nf; f++) { const r = [0, 1, 2].map((c) => { const a = X[F[f * 3] * 3 + c], b = X[F[f * 3 + 1] * 3 + c], d = X[F[f * 3 + 2] * 3 + c]; return [cx(Math.min(a, b, d), c), cx(Math.max(a, b, d), c)]; }); for (let x = r[0][0]; x <= r[0][1]; x++) for (let y = r[1][0]; y <= r[1][1]; y++) for (let z = r[2][0]; z <= r[2][1]; z++) { const k = keyOf(x, y, z), l = grid.get(k); if (l) l.push(f); else grid.set(k, [f]); } }
  const thick = new Float32Array(n).fill(Infinity), other = new Int32Array(n).fill(-1), tried = new Int32Array(nf).fill(-1);
  for (let m = 0; m < n; m++) {
    const ox = X[m * 3], oy = X[m * 3 + 1], oz = X[m * 3 + 2], dx = -N[m * 3], dy = -N[m * 3 + 1], dz = -N[m * 3 + 2]; let best = T, hit = -1;
    for (let s = 0; s <= T + cell; s += cell * 0.5) {
      if (s > best + cell) break; const l = grid.get(keyOf(cx(ox + dx * s, 0), cx(oy + dy * s, 1), cx(oz + dz * s, 2))); if (!l) continue;
      for (const f of l) {
        if (tried[f] === m) continue; tried[f] = m; const a = F[f * 3], b = F[f * 3 + 1], c = F[f * 3 + 2]; if (a === m || b === m || c === m) continue;
        if (FN[f * 3] * dx + FN[f * 3 + 1] * dy + FN[f * 3 + 2] * dz <= 0) continue; // the other side looks the other way
        const ex = X[b * 3] - X[a * 3], ey = X[b * 3 + 1] - X[a * 3 + 1], ez = X[b * 3 + 2] - X[a * 3 + 2], gx = X[c * 3] - X[a * 3], gy = X[c * 3 + 1] - X[a * 3 + 1], gz = X[c * 3 + 2] - X[a * 3 + 2];
        const px = dy * gz - dz * gy, py = dz * gx - dx * gz, pz = dx * gy - dy * gx, det = ex * px + ey * py + ez * pz; if (Math.abs(det) < 1e-14) continue;
        const tx = ox - X[a * 3], ty = oy - X[a * 3 + 1], tz = oz - X[a * 3 + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < -0.01 || u > 1.01) continue;
        const qx = ty * ez - tz * ey, qy = tz * ex - tx * ez, qz = tx * ey - ty * ex, v = (dx * qx + dy * qy + dz * qz) / det; if (v < -0.01 || u + v > 1.01) continue;
        const t = (gx * qx + gy * qy + gz * qz) / det; if (t > 1e-5 * H && t < best) { best = t; hit = u > v ? (u > 1 - u - v ? b : a) : v > 1 - u - v ? c : a; }
      }
    }
    if (hit >= 0) { thick[m] = best; other[m] = hit; }
  }
  grid.clear();
  // cloth: thin, and not a thin part of the body; each point as most of those round it
  const mainBone = new Int32Array(n), barred = bones.map((b) => skip.test(b.name) || (only ? !only.test(b.name) : false)); for (let m = 0; m < n; m++) { const v = first[m] * 4; let b = 0; for (let k = 1; k < 4; k++) if (W[v + k] > W[v + b]) b = k; mainBone[m] = J[v + b]; }
  let loose = new Uint8Array(n); for (let m = 0; m < n; m++) loose[m] = other[m] >= 0 && !barred[mainBone[m]] ? 1 : 0;
  for (let r = 0; r < 4; r++) { const to = new Uint8Array(n); for (let m = 0; m < n; m++) { let a = loose[m] * 2, b = 2; for (let k = deg[m]; k < deg[m + 1]; k++) { a += loose[near[k]]; b++; } to[m] = a * 2 > b && !barred[mainBone[m]] ? 1 : 0; } loose = to; }
  // pieces: what hangs together, on the mesh or as the two sides of one sheet
  const piece = new Int32Array(n).fill(-1), pieces = []; for (let s = 0; s < n; s++) { if (!loose[s] || piece[s] >= 0) continue; const list = [s]; piece[s] = pieces.length; for (let i = 0; i < list.length; i++) { const m = list[i]; for (let k = deg[m]; k < deg[m + 1]; k++) { const z = near[k]; if (loose[z] && piece[z] < 0) { piece[z] = pieces.length; list.push(z); } } const o = other[m]; if (o >= 0 && loose[o] && piece[o] < 0) { piece[o] = pieces.length; list.push(o); } } pieces.push(list); }
  const gap = (0.0155 * H) / detail, kept = []; // where a piece is held: by the body it grows out of, at its top; lower down the mesh only touches it (a sheet that lay on a leg): cut loose there
  const pin = new Uint8Array(n), loosened = new Uint8Array(n);
  for (const list of pieces) {
    const edge = list.filter((m) => { for (let k = deg[m]; k < deg[m + 1]; k++) if (!loose[near[k]]) return true; return false; }), ys = list.map((m) => X[m * 3 + 1]), top = Math.max(...ys.slice(0, 1), ys.reduce((a, b) => Math.max(a, b), -Infinity)), low = ys.reduce((a, b) => Math.min(a, b), Infinity);
    if (list.length < 60 || !edge.length || top - low < gap * 1.5) { for (const m of list) loose[m] = 0; continue; }
    const e = edge.map((m) => X[m * 3 + 1]).sort((a, b) => b - a), from = e[Math.floor(e.length * 0.1)], line = from - Math.max(gap * 2, (from - low) * 0.4); let onArm = 0; for (const m of list) if (/arm|shoulder|elbow|hand/i.test(bones[mainBone[m]].name)) onArm++;
    const sleeve = onArm > list.length / 2; for (const m of edge) if (sleeve || X[m * 3 + 1] >= line) pin[m] = 1; else loosened[m] = 1; kept.push(list); // (a sleeve goes round an arm that was held out: all of its edge is sewn on)
  }
  // points: as far apart as `gap` along the sheet, never across to another layer
  const mid = new Float32Array(n * 3); for (let m = 0; m < n; m++) { const t = other[m] >= 0 ? thick[m] / 2 : 0; for (let c = 0; c < 3; c++) mid[m * 3 + c] = X[m * 3 + c] - N[m * 3 + c] * t; }
  const dist = new Float32Array(n).fill(Infinity), owner = new Int32Array(n).fill(-1), Q = heap(n * 8), span = (a, b) => Math.hypot(mid[a * 3] - mid[b * 3], mid[a * 3 + 1] - mid[b * 3 + 1], mid[a * 3 + 2] - mid[b * 3 + 2]);
  const seeds = []; const spread = (s, id, reach) => { Q.clear(); dist[s] = 0; owner[s] = id; Q.push(0, s); while (Q.size) { const m = Q.pop(), d = Q.cost; if (d > dist[m]) continue; const go = (z, c) => { const e = d + c; if (loose[z] && e < reach && e < dist[z]) { dist[z] = e; owner[z] = id; Q.push(e, z); } }; for (let k = deg[m]; k < deg[m + 1]; k++) go(near[k], span(m, near[k])); if (other[m] >= 0) go(other[m], span(m, other[m])); } };
  for (const list of kept) { list.sort((a, b) => pin[b] - pin[a] || X[b * 3 + 1] - X[a * 3 + 1]); for (const m of list) if (dist[m] > gap * 0.95) { spread(m, seeds.length, gap * 1.6); seeds.push(m); } }
  const np = seeds.length, rest = new Float32Array(np * 3), count = new Float32Array(np), hold = new Uint8Array(np);
  for (let m = 0; m < n; m++) { const o = owner[m]; if (o < 0) continue; count[o]++; for (let c = 0; c < 3; c++) rest[o * 3 + c] += mid[m * 3 + c]; if (pin[m]) hold[o] = 1; } for (let o = 0; o < np; o++) for (let c = 0; c < 3; c++) rest[o * 3 + c] /= count[o] || 1;
  // links between points whose patches touch; bends over the next one
  const nb = Array.from({ length: np }, () => new Set()), far = (a, b) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
  for (let m = 0; m < n; m++) { const o = owner[m]; if (o < 0) continue; for (let k = deg[m]; k < deg[m + 1]; k++) { const z = owner[near[k]]; if (z >= 0 && z !== o) { nb[o].add(z); nb[z].add(o); } } const z = other[m] >= 0 ? owner[other[m]] : -1; if (z >= 0 && z !== o && far(o, z) < gap * 1.8) { nb[o].add(z); nb[z].add(o); } }
  const links = [], bends = []; for (let a = 0; a < np; a++) for (const b of nb[a]) if (a < b) links.push(a, b);
  for (let j = 0; j < np; j++) { const l = [...nb[j]]; for (let x = 0; x < l.length; x++) { let best = -1, c = -0.6; for (let y = 0; y < l.length; y++) { if (x === y || nb[l[x]].has(l[y])) continue; const a = l[x] * 3, b = l[y] * 3, o = j * 3, d = ((rest[a] - rest[o]) * (rest[b] - rest[o]) + (rest[a + 1] - rest[o + 1]) * (rest[b + 1] - rest[o + 1]) + (rest[a + 2] - rest[o + 2]) * (rest[b + 2] - rest[o + 2])) / (far(l[x], j) * far(l[y], j) || 1); if (d < c) { c = d; best = l[y]; } } if (best > l[x] || (best >= 0 && best < l[x])) { const a = Math.min(l[x], best), b = Math.max(l[x], best); bends.push(a, b); } } }
  const uniq = new Set(), bend = []; for (let i = 0; i < bends.length; i += 2) { const k = bends[i] * np + bends[i + 1]; if (!uniq.has(k)) { uniq.add(k); bend.push(bends[i], bends[i + 1]); } }
  // from where it is held: how far each point may ever be from there, and whose bones its made shape goes by
  const tie = new Int32Array(np).fill(-1), len = new Float32Array(np).fill(Infinity), PQ = heap(np * 12 + 16); for (let o = 0; o < np; o++) if (hold[o]) { len[o] = 0; tie[o] = o; PQ.push(0, o); }
  while (PQ.size) { const a = PQ.pop(), d = PQ.cost; if (d > len[a]) continue; for (const b of nb[a]) { const e = d + far(a, b); if (e < len[b]) { len[b] = e; tie[b] = tie[a]; PQ.push(e, b); } } }
  const pj = new Uint16Array(np * 4), pw = new Float32Array(np * 4), sums = Array.from({ length: np }, () => new Map());
  for (let m = 0; m < n; m++) { const o = owner[m]; if (o < 0 || !hold[o]) continue; let body = m; if (!pin[m]) continue; for (let k = deg[m]; k < deg[m + 1]; k++) if (!loose[near[k]]) { body = near[k]; break; } const v = first[body] * 4; for (let k = 0; k < 4; k++) if (W[v + k] > 0) sums[o].set(J[v + k], (sums[o].get(J[v + k]) || 0) + W[v + k]); }
  for (let r = 0; r < 3; r++) for (let o = 0; o < np; o++) if (hold[o] && !sums[o].size) for (const b of nb[o]) if (sums[b].size) { sums[o] = sums[b]; break; }
  for (let o = 0; o < np; o++) { const s = [...(sums[tie[o] < 0 ? o : tie[o]] || [])].sort((a, b) => b[1] - a[1]).slice(0, 4), all = s.reduce((a, b) => a + b[1], 0) || 1; s.forEach(([b, w], k) => { pj[o * 4 + k] = b; pw[o * 4 + k] = w / all; }); if (!s.length) pw[o * 4] = 1; }
  for (let o = 0; o < np; o++) if (tie[o] < 0) hold[o] = 1; // hangs on nothing: stays where the body takes it
  // every vertex of the sheet rides on the points round it
  const id = new Int32Array(n * 4).fill(-1), w4 = new Float32Array(n * 4);
  for (let m = 0; m < n; m++) { const o = owner[m]; if (o < 0) continue; const l = [o, ...nb[o]].map((p) => [p, Math.hypot(mid[m * 3] - rest[p * 3], mid[m * 3 + 1] - rest[p * 3 + 1], mid[m * 3 + 2] - rest[p * 3 + 2])]).sort((a, b) => a[1] - b[1]).slice(0, 5), R = Math.max(gap * 1.2, (l[4] || l.at(-1))[1] * 1.001 + 1e-6); let all = 0; const s = l.slice(0, 4).map(([p, d]) => { const x = Math.max(0, 1 - d / R) ** 2 + 1e-6; all += x; return [p, x]; }); s.forEach(([p, x], k) => { id[m * 4 + k] = p; w4[m * 4 + k] = x / all; }); }
  const vid = new Int32Array(nv * 4), vw = new Float32Array(nv * 4); for (let i = 0; i < nv; i++) for (let k = 0; k < 4; k++) { vid[i * 4 + k] = id[at[i] * 4 + k]; vw[i * 4 + k] = w4[at[i] * 4 + k]; }
  const cut = []; for (let f = 0; f < nf; f++) { let a = 0, b = 0; for (let k = 0; k < 3; k++) { const m = F[f * 3 + k]; if (!loose[m]) b = 1; else if (loosened[m]) a = 1; } if (a && b) cut.push(f); }
  return { n: np, rest, hold, pj, pw, links: Int32Array.from(links), bends: Int32Array.from(bend), tie, len, gap, pieces: kept.length, vertex: { id: vid, w: vw }, cut };
}

// ---------------------------------------------------------------- moving it

/** One wind for all that moves: a steady flow, gusts that travel with it, and eddies. */
export function windField({ dir = [0.8, 0.6], speed = 2.2, gust = 0.6 } = {}) {
  const l = Math.hypot(dir[0], dir[1]) || 1, dx = dir[0] / l, dz = dir[1] / l, f = (x, y, z, t, out) => {
    const s = x * dx + z * dz, k = t - s / Math.max(1.5, f.speed), g = Math.max(0, Math.sin(k * 0.9) * 0.6 + Math.sin(k * 2.17 + 1.3) * 0.4), v = f.speed * (0.45 + f.gust * 1.5 * g * g);
    const a = Math.sin(x * 3.1 + t * 2.3 + y * 2.2) + Math.sin(z * 4.3 - t * 3.1 + y * 1.4), b = Math.sin(y * 3.7 + t * 2.9 + x * 2.6), c = v * 0.22;
    out[0] = dx * v + c * a * -dz + c * 0.5 * b * dx; out[1] = c * 0.5 * b; out[2] = dz * v + c * a * dx + c * 0.5 * b * dz;
  }; f.speed = speed; f.gust = gust; return f;
}

const G = 9.81, _m = new THREE.Matrix4(), _v = new THREE.Vector3();
export function wearCloth(target, opts = {}) {
  const root = target.object || target, meshes = []; (root.isSkinnedMesh ? [root] : (root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); }), meshes)).forEach((m) => { if (!meshes.includes(m)) meshes.push(m); });
  const fabric = { ...FABRICS.linen, ...(typeof opts.fabric === 'string' ? FABRICS[opts.fabric] : opts.fabric) }, wind = typeof opts.wind === 'function' ? opts.wind : windField(opts.wind || {}); root.updateWorldMatrix(true, true);
  const worn = meshes.map(skinOf).filter(Boolean), low = Math.min(...worn.map((q) => q.lo)), high = Math.max(...worn.map((q) => q.hi)); for (const q of worn) look(q, high - low, opts);
  const suits = worn.filter((q) => q.c.n).map((q) => suit(q, worn.filter((o) => o === q || o.sk === q.sk || (o.sk.bones.length === q.sk.bones.length && o.sk.bones.every((b, i) => b === q.sk.bones[i]))), high - low, opts)); let t = 0, ms = 0;
  return {
    fabric, wind, pieces: suits.reduce((a, s) => a + s.c.pieces, 0), points: suits.reduce((a, s) => a + s.c.n, 0), suits, get ms() { return ms; },
    update(dt) { const a = performance.now(); dt = Math.min(dt, 1 / 20); if (dt > 0) { t += dt; root.updateWorldMatrix(true, true); for (const s of suits) s.step(dt, t, fabric, wind); } ms += (performance.now() - a - ms) * 0.05; },
    kick(p, r, v) { for (const s of suits) s.kick(p, r, v); }, reset() { for (const s of suits) s.reset(); }, wear(on = true) { for (const s of suits) s.wear(on); }, dispose() { for (const s of suits) s.dispose(); },
  };
}

/** A mesh as it was when it was bound, in the space its bones were bound in. */
function skinOf(mesh) {
  const sk = mesh.skeleton, geo = mesh.geometry, a = geo.attributes; if (!sk || !geo.index || !a.skinIndex) return null;
  const P = new Float32Array(a.position.count * 3); for (let i = 0; i < a.position.count; i++) { _v.fromBufferAttribute(a.position, i).applyMatrix4(mesh.bindMatrix); _v.toArray(P, i * 3); } let lo = Infinity, hi = -Infinity; for (let i = 1; i < P.length; i += 3) { if (P[i] < lo) lo = P[i]; if (P[i] > hi) hi = P[i]; }
  const take = (at) => { const o = new Float32Array(at.count * 4); for (let i = 0; i < at.count; i++) for (let k = 0; k < 4; k++) o[i * 4 + k] = at.getComponent(i, k); return o; };
  return { mesh, sk, geo, P, lo, hi, joints: take(a.skinIndex), weights: take(a.skinWeight), c: null, F: null };
}
/** What of it is cloth; the rest of its faces are body, for its own cloth and for that of every mesh on the same bones. */
function look(q, height, opts) {
  const bones = q.sk.bones.map((b, i) => ({ name: b.name, parent: q.sk.bones.indexOf(b.parent), head: _v.setFromMatrixPosition(_m.copy(q.sk.boneInverses[i]).invert()).toArray() })), I = q.geo.index.array;
  q.c = findCloth({ position: q.P, index: I, joints: q.joints, weights: q.weights, bones, height }, opts); const id = q.c.n ? q.c.vertex.id : null; q.F = []; for (let f = 0; f < I.length; f += 3) if (!id || (id[I[f] * 4] < 0 && id[I[f + 1] * 4] < 0 && id[I[f + 2] * 4] < 0)) q.F.push(I[f], I[f + 1], I[f + 2]);
}

function suit({ mesh, sk, geo, c, weights: sw0, joints: ji0 }, body, height, opts) {
  const a = geo.attributes;
  // the cloth's points are bones after the figure's own: the card moves the mesh as it always did
  const nb = sk.bones.length, n = c.n, still = new THREE.Bone(); still.name = 'cloth'; const full = new THREE.Skeleton([...sk.bones, ...Array(n).fill(still)], [...sk.boneInverses, ...Array(n).fill(new THREE.Matrix4())]).computeBoneTexture(), M = full.boneMatrices, own = mesh.geometry; // the texture first: making it later would swap the numbers for a copy
  const g = geo.clone(), si = new Uint16Array(a.position.count * 4), sw = sw0.slice(); si.set(ji0); for (let i = 0; i < a.position.count; i++) if (c.vertex.id[i * 4] >= 0) for (let k = 0; k < 4; k++) { const p = c.vertex.id[i * 4 + k]; si[i * 4 + k] = p < 0 ? nb : nb + p; sw[i * 4 + k] = p < 0 ? 0 : c.vertex.w[i * 4 + k]; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); if (c.cut.length) { const drop = new Set(c.cut), from = geo.index.array, to = []; for (let f = 0; f < from.length / 3; f++) if (!drop.has(f)) to.push(from[f * 3], from[f * 3 + 1], from[f * 3 + 2]); g.setIndex(to); }
  mesh.geometry = g; mesh.skeleton = full; mesh.frustumCulled = false; const bindInv = mesh.bindMatrix.clone().invert();
  const rot = new Float32Array(n * 4), nor = new Float32Array(n * 3), x = new Float32Array(n * 3), v = new Float32Array(n * 3), L = c.links, R = c.rest, wv = [0, 0, 0]; for (let i = 0; i < n; i++) rot[i * 4 + 3] = 1;
  // the engine works in metres on a figure of 1.8 m whatever its size: `s` brings the made mesh there, `k` the world (set by start: the figure may be scaled)
  const E = clothCore(), s = 1.8 / (height || 1); let seenOf = 0; const F = body.flatMap((q) => { const from = seenOf; seenOf += q.P.length / 3; return q.F.map((i) => i + from); }), join = (k) => { const o = new Float32Array(body.reduce((z, q) => z + q[k].length, 0)); let at = 0; for (const q of body) { o.set(q[k], at); at += q[k].length; } return o; };
  const times = (a, m) => Float32Array.from(a, (q) => q * m), live = (l) => { const o = []; for (let e = 0; e < l.length; e += 2) if (!(c.hold[l[e]] && c.hold[l[e + 1]])) o.push(l[e], l[e + 1]); return o; }, links = live(L), bends = live(c.bends), parts = [[c.gap * s, 0.022], times(R, s), c.hold, c.pj, c.pw, links, bends, c.tie, times(c.len, s), times(join('P'), s), join('joints'), join('weights'), F], words = 5 + parts.reduce((z, q) => z + q.length, 0);
  let at = E.room(words); new Uint32Array(E.memory.buffer, at, 5).set([n, links.length / 2, bends.length / 2, seenOf, F.length / 3]); at += 20; for (const q of parts) { new Float32Array(E.memory.buffer, at, q.length).set(q); at += q.length * 4; } const worn = E.make(nb), seen = (p, m) => new Float32Array(E.memory.buffer, p, m); let scale = 1, k = 1, fresh = true;
  // round each point: its neighbours, for the way it lies
  const deg = new Int32Array(n + 1); for (const i of L) deg[i + 1]++; for (let i = 0; i < n; i++) deg[i + 1] += deg[i]; const nn = new Int32Array(L.length), fi = deg.slice(0, n); for (let e = 0; e < L.length; e += 2) { nn[fi[L[e]]++] = L[e + 1]; nn[fi[L[e + 1]]++] = L[e]; }
  const side = new Float32Array(n * 3); for (let i = 0; i < n; i++) { let X = 0, Y = 0, Z = 0; const p = i * 3; for (let k = deg[i]; k < deg[i + 1]; k++) for (let j = k + 1; j < deg[i + 1]; j++) { const a = nn[k] * 3, b = nn[j] * 3, ux = R[a] - R[p], uy = R[a + 1] - R[p + 1], uz = R[a + 2] - R[p + 2], wx = R[b] - R[p], wy = R[b + 1] - R[p + 1], wz = R[b + 2] - R[p + 2]; let cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx; if (cx * X + cy * Y + cz * Z < 0) { cx = -cx; cy = -cy; cz = -cz; } X += cx; Y += cy; Z += cz; } const l = Math.hypot(X, Y, Z) || 1; side[p] = X / l; side[p + 1] = Y / l; side[p + 2] = Z / l; }
  function turn() { // the way each point lies: the turn that brings its made neighbours to where they are (Müller 2016, from the last one on)
    for (let i = 0; i < n; i++) {
      let a0 = 0, a1 = 0, a2 = 0, b0 = 0, b1 = 0, b2 = 0, d0 = 0, d1 = 0, d2 = 0; const p = i * 3; for (let k = deg[i]; k < deg[i + 1]; k++) { const j = nn[k] * 3, X = x[j] - x[p], Y = x[j + 1] - x[p + 1], Z = x[j + 2] - x[p + 2], u = R[j] - R[p], w = R[j + 1] - R[p + 1], z = R[j + 2] - R[p + 2]; a0 += X * u; a1 += Y * u; a2 += Z * u; b0 += X * w; b1 += Y * w; b2 += Z * w; d0 += X * z; d1 += Y * z; d2 += Z * z; }
      let qx = rot[i * 4], qy = rot[i * 4 + 1], qz = rot[i * 4 + 2], qw = rot[i * 4 + 3];
      for (let it = 0; it < (fresh ? 30 : 2); it++) {
        const m0 = 1 - 2 * (qy * qy + qz * qz), m1 = 2 * (qx * qy + qz * qw), m2 = 2 * (qx * qz - qy * qw), m3 = 2 * (qx * qy - qz * qw), m4 = 1 - 2 * (qx * qx + qz * qz), m5 = 2 * (qy * qz + qx * qw), m6 = 2 * (qx * qz + qy * qw), m7 = 2 * (qy * qz - qx * qw), m8 = 1 - 2 * (qx * qx + qy * qy);
        const s = 1 / (Math.abs(m0 * a0 + m1 * a1 + m2 * a2 + m3 * b0 + m4 * b1 + m5 * b2 + m6 * d0 + m7 * d1 + m8 * d2) + 1e-9), ox = (m1 * a2 - m2 * a1 + m4 * b2 - m5 * b1 + m7 * d2 - m8 * d1) * s, oy = (m2 * a0 - m0 * a2 + m5 * b0 - m3 * b2 + m8 * d0 - m6 * d2) * s, oz = (m0 * a1 - m1 * a0 + m3 * b1 - m4 * b0 + m6 * d1 - m7 * d0) * s, w = Math.hypot(ox, oy, oz); if (w < 1e-5) break;
        const h = w / 2, sn = Math.sin(h) / w, cw = Math.cos(h), rx = ox * sn, ry = oy * sn, rz = oz * sn, X = cw * qx + rx * qw + ry * qz - rz * qy, Y = cw * qy - rx * qz + ry * qw + rz * qx, Z = cw * qz + rx * qy - ry * qx + rz * qw, U = cw * qw - rx * qx - ry * qy - rz * qz, l = 1 / Math.hypot(X, Y, Z, U); qx = X * l; qy = Y * l; qz = Z * l; qw = U * l;
      }
      rot[i * 4] = qx; rot[i * 4 + 1] = qy; rot[i * 4 + 2] = qz; rot[i * 4 + 3] = qw;
    }
  }
  function write() {
    for (let i = 0; i < n; i++) { const o = (nb + i) * 16, p = i * 3, a = rot[i * 4], b = rot[i * 4 + 1], d = rot[i * 4 + 2], w = rot[i * 4 + 3], s = scale, m0 = (1 - 2 * (b * b + d * d)) * s, m1 = 2 * (a * b + d * w) * s, m2 = 2 * (a * d - b * w) * s, m4 = 2 * (a * b - d * w) * s, m5 = (1 - 2 * (a * a + d * d)) * s, m6 = 2 * (b * d + a * w) * s, m8 = 2 * (a * d + b * w) * s, m9 = 2 * (b * d - a * w) * s, m10 = (1 - 2 * (a * a + b * b)) * s, X = R[p], Y = R[p + 1], Z = R[p + 2]; M[o] = m0; M[o + 1] = m1; M[o + 2] = m2; M[o + 4] = m4; M[o + 5] = m5; M[o + 6] = m6; M[o + 8] = m8; M[o + 9] = m9; M[o + 10] = m10; M[o + 12] = x[p] - m0 * X - m4 * Y - m8 * Z; M[o + 13] = x[p + 1] - m1 * X - m5 * Y - m9 * Z; M[o + 14] = x[p + 2] - m2 * X - m6 * Y - m10 * Z; M[o + 3] = M[o + 7] = M[o + 11] = 0; M[o + 15] = 1; }
    for (let i = 0, p = 0; i < n; i++, p += 3) { const o = (nb + i) * 16, a = side[p], b = side[p + 1], d = side[p + 2]; nor[p] = (M[o] * a + M[o + 4] * b + M[o + 8] * d) / scale; nor[p + 1] = (M[o + 1] * a + M[o + 5] * b + M[o + 9] * d) / scale; nor[p + 2] = (M[o + 2] * a + M[o + 6] * b + M[o + 10] * d) / scale; } // which way the sheet faces there
  }
  const boneUpdate = () => { for (let i = 0; i < nb; i++) { _m.multiplyMatrices(sk.bones[i].matrixWorld, sk.boneInverses[i]); _m.toArray(M, i * 16); } };
  full.update = function () { boneUpdate(); if (this.boneTexture) this.boneTexture.needsUpdate = true; };
  /** The bones as the engine wants them: without the figure's size, in its own metres. */
  const stand = () => { boneUpdate(); const B = seen(E.bones(worn), nb * 16); for (let i = 0; i < nb * 16; i += 4) { const m = i % 16 === 12 ? k : 1 / scale; B[i] = M[i] * m; B[i + 1] = M[i + 1] * m; B[i + 2] = M[i + 2] * m; } }, back = () => { const X = seen(E.points(worn), n * 3), V = seen(E.speeds(worn), n * 3); for (let i = 0; i < n * 3; i++) { x[i] = X[i] / k; v[i] = V[i] / k; } };
  const was = new Float32Array(nb * 16), now = new Float32Array(nb * 16);
  function start() { boneUpdate(); const m = c.pj[0] * 16; scale = Math.hypot(M[m], M[m + 1], M[m + 2]) || 1; k = s / scale; stand(); E.start(worn); back(); fresh = true; turn(); write(); }
  start();
  function step(dt, t, f, wind) {
    const air = (0.5 * 1.2 * f.drag) / f.weight, A = seen(E.push(worn), n * 3); // air pushes a sheet along its face, as much as it stands across it, and never faster than it blows
    for (let i = 0, q = 0; i < n; i++, q += 3) {
      if (c.hold[i]) continue; wind(x[q], x[q + 1], x[q + 2], t, wv); const rx = wv[0] - v[q], ry = wv[1] - v[q + 1], rz = wv[2] - v[q + 2], nx = nor[q], ny = nor[q + 1], nz = nor[q + 2], rn = rx * nx + ry * ny + rz * nz, l = Math.hypot(rx, ry, rz), push = rn * Math.min(air * l, 60 / (Math.abs(rn) + 1e-6), 0.7 / dt), z = Math.min(0.05 * air, 0.5 / dt);
      A[q] = (nx * push + rx * z) * k; A[q + 1] = (ny * push + ry * z) * k; A[q + 2] = (nz * push + rz * z) * k;
    }
    // a long frame (30 a second) is taken in parts, with the body on its way between them: a leg that jumps its own width at once goes through the cloth, or drags it
    was.set(seen(E.bones(worn), nb * 16)); stand(); const parts = Math.min(3, Math.max(1, Math.round(dt * 60))), h = dt / parts; now.set(seen(E.bones(worn), nb * 16)); E.fabric(worn, f.stretch, f.bend, f.keep, f.damp, Math.min(0.9, f.rub)); E.world(worn, G * k, opts.ground == null ? -1e9 : opts.ground * k); fresh = false; for (let j = 1; j <= parts; j++) { if (parts > 1) { const B = seen(E.bones(worn), nb * 16), f = j / parts; for (let i = 0; i < B.length; i++) B[i] = was[i] + (now[i] - was[i]) * f; } if (!E.step(worn, h, Math.max(4, Math.round((opts.steps || 8) * Math.min(2, h * 60))))) fresh = true; } back(); turn(); write(); if (full.boneTexture) full.boneTexture.needsUpdate = true;
  }
  return { c, mesh, x, step, reset: start, wear(on) { mesh.geometry = on ? g : own; mesh.skeleton = on ? full : sk; }, kick(p, r, u) { const V = seen(E.speeds(worn), n * 3); for (let i = 0, q = 0; i < n; i++, q += 3) { const d = Math.hypot(x[q] - p[0], x[q + 1] - p[1], x[q + 2] - p[2]); if (d < r) for (let o = 0; o < 3; o++) V[q + o] += u[o] * (1 - d / r) * k; } }, dispose() { mesh.geometry = own; mesh.skeleton = sk; g.dispose(); full.dispose(); E.drop(worn); } };
}
