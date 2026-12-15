/**
 * lens-graphics/course.js: the ground and the placement along a course (a ski run, a race track, a trail, a river slalom, a rally stage), for three.js r160 and later. No three.js needed to run.
 *
 * A game that has a way through a landscape needs three things the model used to write by hand and got wrong (a parabola for a valley: two bare slabs for walls, no bends, no variety):
 * the ground around a centre line (a groomed corridor, shoulders, then ridged hillsides that rise and fall, higher on one side, differently along the way), where things stand along that line
 * (gates, flags, kickers, the finish), and a way to ask "how far along, how far off" for any point. This part is all three, as plain functions.
 *
 *   import { createCourse } from 'lens-graphics/course.js';
 *   const course = createCourse({
 *     points: [[0, 0], [14, 160], [-18, 320], [4, 480]],     // the centre line (x, z metres), forward is the way the game goes; smoothed through every point
 *     width: 30,                                              // the groomed corridor across (metres) | (s) => metres
 *     drop: 0.2,                                              // slope along the line, metres fallen per metre | (s) => slope; 0.2 is 11 degrees; negative climbs; 0 is level
 *     top: 262, relief: 1, seed: 7,                           // height at s = 0; 0 = flat sides .. 1 = mountains .. 1.5 = gorge; the seed of the hillsides
 *     features: [{ kind: 'kicker', s: 157, height: 1.8, length: 7 }, { kind: 'bump', s: 90, height: 0.5, length: 6 }, { kind: 'bank', s: 200, to: 260, tilt: 0.18 }],
 *   });
 *   const shell = await createShell({ terrain: { preset: 'alpine', size: 900, height: course.heightAt }, foliage: { exclude: course.exclude(3) } });   // the piste is the ground
 *   const gates = course.gates({ count: 18, from: 40, spacing: 21, half: 4.5, zigzag: 7 });   // [{ id, a: [x, z], b: [x, z], y: [lo, hi], s, color }] = rules.course({ gates })
 *   const p = course.pointAt(157, 0);          // { x, y, z, heading } where a kicker is: place a prop here (props.js slalom_pole, finish_banner)
 *   course.project(rider.position.x, rider.position.z)   // { s, offset (metres off the line: + is the rider's left, - the right), distance, off (bool: outside the groomed corridor) }
 *
 * API: createCourse({ points, width: 30, shoulder: 10 (metres from the corridor's edge to where the hill starts), drop: 0.2, top: 0, relief: 1, seed: 1, side: 0 (-1 .. 1: + raises the rider's left flank, - the right),
 *   features: [] }) ->
 *   { length (metres along the line), heightAt(x, z), slopeAt(x, z) (rise over run), at(s) -> { x, y, z, heading (radians, 0 faces +z, it grows turning toward +x: the rider's left, as in slide.js and three.js rotation.y), tx, tz (the way on), nx, nz (to the rider's left),
 *   width }, pointAt(s, offset) -> { x, y, z, heading } (offset metres off the line: + the rider's left, - the right; slide.js steer +1 turns toward -), project(x, z) -> { s, offset, distance, off }, gates(opts) -> [...], exclude(margin) -> [{ minX, maxX,
 *   minZ, maxZ }...] (boxes along the corridor: foliage and props stay out of them), bounds() -> { minX, maxX, minZ, maxZ }, features }.
 * Features (s: distance along the line): 'kicker' { height, length } a ramp with a lip and a drop, 'bump' { height, length } a rounded hump, 'roll' { height, length } a long swell,
 * 'dip' { depth, length }, 'bank' { to, tilt } the corridor leans (tilt: rise per metre across), 'step' { to, rise } a ledge.
 */

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (ix, iz, seed) => { let h = (ix * 374761393 + iz * 668265263 + seed * 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
const vnoise = (x, z, seed) => { const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed), c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed); return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz; };
const fbm = (x, z, seed, oct = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f, seed + i * 17); a *= 0.5; f *= 2.03; } return s / 0.9375; };
const ridged = (x, z, seed, oct = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * (1 - Math.abs(2 * vnoise(x * f, z * f, seed + i * 31) - 1)); a *= 0.5; f *= 2.1; } return s / 0.9375; };

export function createCourse(opts = {}) {
  const o = { width: 30, shoulder: 10, drop: 0.2, top: 0, relief: 1, seed: 1, side: 0, features: [], ...opts };
  const pts = (o.points || []).map((p) => (Array.isArray(p) ? [p[0], p[1]] : [p.x, p.z]));
  if (pts.length < 2) throw new Error('createCourse needs { points: [[x, z], [x, z], ...] }: at least two');
  const seed = Math.floor(o.seed) | 0;
  const wAt = typeof o.width === 'function' ? o.width : () => o.width;
  const dropAt = typeof o.drop === 'function' ? o.drop : () => o.drop;

  // the centre line: Catmull-Rom through the points, sampled every metre
  const P = [pts[0], ...pts, pts[pts.length - 1]]; const X = [], Z = [], S = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [P[i], P[i + 1], P[i + 2], P[i + 3]]; const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]); const n = Math.max(2, Math.ceil(len));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t, f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      X.push(f(p0[0], p1[0], p2[0], p3[0])); Z.push(f(p0[1], p1[1], p2[1], p3[1]));
    }
  }
  S.push(0); for (let i = 1; i < X.length; i++) S.push(S[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]));
  const length = S[S.length - 1], N = X.length;
  // the height of the line itself: the slope integrated along it
  const Y = new Float64Array(N); Y[0] = o.top; for (let i = 1; i < N; i++) Y[i] = Y[i - 1] - dropAt((S[i] + S[i - 1]) / 2) * (S[i] - S[i - 1]);
  const along = (s) => { s = clamp(s, 0, length); let lo = 0, hi = N - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; } const u = S[hi] > S[lo] ? (s - S[lo]) / (S[hi] - S[lo]) : 0; return { i: lo, u }; };
  const tangent = (i) => { const a = Math.max(0, i - 2), b = Math.min(N - 1, i + 3); const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };

  // nearest point on the line for any (x, z): the samples in blocks of 16, each with its centre and radius. The block whose centre is nearest gives a first answer, and only a
  // block that could hold a nearer sample (its centre's distance less its radius under the best so far) is searched: exact, and about 100 steps for any point, near or far.
  // (A bucket grid searched 25 x 25 cells and then every sample for each point over 260 m from the line: a 1600 m terrain took 7.7 s to build, bench surprise-alpine leg 10.)
  const BK = 16, NB = Math.ceil(N / BK), BX = new Float64Array(NB), BZ = new Float64Array(NB), BR = new Float64Array(NB), BD = new Float64Array(NB);
  for (let k = 0; k < NB; k++) { const a = k * BK, b = Math.min(N, a + BK), c = (a + b - 1) >> 1; BX[k] = X[c]; BZ[k] = Z[c]; for (let i = a; i < b; i++) BR[k] = Math.max(BR[k], Math.hypot(X[i] - X[c], Z[i] - Z[c])); }
  const nearest = (x, z) => {
    let best = -1, bd = Infinity, first = 0;
    for (let k = 0; k < NB; k++) { BD[k] = Math.hypot(BX[k] - x, BZ[k] - z); if (BD[k] < BD[first]) first = k; }
    const scan = (k) => { for (let i = k * BK, e = Math.min(N, i + BK); i < e; i++) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } } };
    scan(first);
    for (let k = 0; k < NB; k++) if (k !== first && BD[k] - BR[k] < Math.sqrt(bd)) scan(k);
    // refine between the sample and its neighbours (the samples are a metre apart: the projection onto the segments)
    let bs = S[best], bo = 0, dist = Math.sqrt(bd);
    for (const j of [best - 1, best]) {
      if (j < 0 || j + 1 >= N) continue; const sx = X[j + 1] - X[j], sz = Z[j + 1] - Z[j], l2 = sx * sx + sz * sz || 1; const u = clamp(((x - X[j]) * sx + (z - Z[j]) * sz) / l2, 0, 1);
      const px = X[j] + sx * u, pz = Z[j] + sz * u, d = Math.hypot(x - px, z - pz); if (d <= dist + 1e-9) { dist = d; bs = S[j] + (S[j + 1] - S[j]) * u; }
    }
    const { i, u } = along(bs); const [tx, tz] = tangent(i); const cxp = X[i] + (X[Math.min(N - 1, i + 1)] - X[i]) * u, czp = Z[i] + (Z[Math.min(N - 1, i + 1)] - Z[i]) * u;
    bo = (x - cxp) * tz + (z - czp) * -tx; // + to the rider's LEFT of the way on (facing +z the left is +x: nx, nz = (tz, -tx) below)
    return { s: bs, offset: bo, distance: dist };
  };

  // the ground
  const sideFactor = (d, s) => 1 + o.side * 0.5 * Math.sign(d) + 0.25 * (fbm(s / 140, 3.1, seed + 5) - 0.5) * Math.sign(d || 1);   // one flank higher, changing along the way
  const features = (o.features || []).map((f) => ({ ...f, to: f.to ?? (f.s + (f.length ?? 0)) }));
  const featureRise = (s, d, w) => {
    let y = 0;
    for (const f of features) {
      const L = f.length ?? 6, h = f.height ?? 1;
      if (f.kind === 'kicker') { const t = s - f.s, lat = 1 - smooth(w * 0.38, w * 0.5, Math.abs(d)); if (t >= -L && t <= 0) y += h * ((t + L) / L) ** 2 * lat; else if (t > 0 && t < 0.8) y += h * (1 - t / 0.8) * lat; }
      else if (f.kind === 'bump') { const t = (s - f.s) / L; if (Math.abs(t) < 1) y += h * 0.5 * (1 + Math.cos(Math.PI * t)) * (1 - smooth(w * 0.4, w * 0.5, Math.abs(d))); }
      else if (f.kind === 'roll') { const t = (s - f.s) / L; if (Math.abs(t) < 1) y += h * 0.5 * (1 + Math.cos(Math.PI * t)); }
      else if (f.kind === 'dip') { const t = (s - f.s) / L; if (Math.abs(t) < 1) y -= (f.depth ?? h) * 0.5 * (1 + Math.cos(Math.PI * t)) * (1 - smooth(w * 0.4, w * 0.5, Math.abs(d))); }
      else if (f.kind === 'bank') { const win = smooth(f.s - 8, f.s + 8, s) * (1 - smooth(f.to - 8, f.to + 8, s)); y += (f.tilt ?? 0.15) * clamp(d, -w * 0.5, w * 0.5) * win; }
      else if (f.kind === 'step') { y += (f.rise ?? 1) * smooth(f.s - 2, f.s + 2, s) * (1 - smooth(f.to - 2, f.to + 2, s)); }
    }
    return y;
  };
  const heightAt = (x, z) => {
    const n = nearest(x, z), s = n.s, d = n.offset, w = wAt(s), ad = Math.abs(d);
    const { i, u } = along(s); const base = Y[i] + (Y[Math.min(N - 1, i + 1)] - Y[i]) * u;
    const dd = Math.max(0, ad - w / 2 - o.shoulder);                       // metres past the shoulder, on the hillside
    const sh = smooth(w / 2, w / 2 + o.shoulder, ad);                        // 0 in the corridor, 1 where the hill starts
    const edge = o.relief * (0.8 * sh * sh + 7 * Math.min(1, dd / 20) ** 2);   // the shoulder rolls up, then the bank
    const rock = ridged(x / 38, z / 38, seed + 11), mass = fbm(x / 120, z / 120, seed + 3);
    const hill = o.relief * sideFactor(d, s) * (230 * (1 - Math.exp(-dd / 150)) + dd * 0.18) * (0.55 + 0.9 * mass) ;
    const detail = o.relief * smooth(0, 40, dd) * (5.5 * (rock - 0.45) + 2.2 * (fbm(x / 9, z / 9, seed + 23) - 0.5));
    return base + edge + hill * smooth(0, 30, dd) + detail + featureRise(s, d, w);
  };
  const slopeAt = (x, z) => { const e = 0.6; return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e); };

  const at = (s) => { s = clamp(s, 0, length); const { i, u } = along(s); const j = Math.min(N - 1, i + 1); const [tx, tz] = tangent(i);
    return { x: X[i] + (X[j] - X[i]) * u, z: Z[i] + (Z[j] - Z[i]) * u, y: Y[i] + (Y[j] - Y[i]) * u, heading: Math.atan2(tx, tz), tx, tz, nx: tz, nz: -tx, width: wAt(s) }; };
  const pointAt = (s, offset = 0) => { const c = at(s); const x = c.x + c.nx * offset, z = c.z + c.nz * offset; return { x, z, y: heightAt(x, z), heading: c.heading }; };
  const project = (x, z) => { const n = nearest(x, z); return { s: n.s, offset: n.offset, distance: n.distance, off: Math.abs(n.offset) > wAt(n.s) / 2 }; };
  const gates = (g = {}) => {
    const count = g.count ?? 10, from = g.from ?? 30, spacing = g.spacing ?? (length - from - 20) / Math.max(1, count), half = g.half ?? 4, zig = g.zigzag ?? 0, out = [];
    for (let k = 0; k < count; k++) { const s = from + k * spacing, c = pointAt(s, zig ? (k % 2 ? zig : -zig) : 0), n = at(s);
      const a = [c.x - n.nx * half, c.z - n.nz * half], b = [c.x + n.nx * half, c.z + n.nz * half], ya = pointAt(s, (zig ? (k % 2 ? zig : -zig) : 0) - half).y, yb = pointAt(s, (zig ? (k % 2 ? zig : -zig) : 0) + half).y;
      out.push({ id: `gate-${k + 1}`, a, b, y: [Math.min(ya, yb, c.y) - 2, Math.max(ya, yb, c.y) + 6], s, color: k % 2 ? 'blue' : 'red' }); }
    return out;
  };
  const exclude = (margin = 2) => { const out = []; for (let s = 0; s < length; s += 30) { const a = at(s), b = at(Math.min(length, s + 30)), w = Math.max(a.width, b.width) / 2 + margin;
    out.push({ minX: Math.min(a.x, b.x) - w, maxX: Math.max(a.x, b.x) + w, minZ: Math.min(a.z, b.z) - w, maxZ: Math.max(a.z, b.z) + w }); } return out; };
  const bounds = () => ({ minX: Math.min(...X), maxX: Math.max(...X), minZ: Math.min(...Z), maxZ: Math.max(...Z) });
  return { length, heightAt, slopeAt, at, pointAt, project, gates, exclude, bounds, features, points: pts };
}
