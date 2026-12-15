/**
 * lens-graphics/fur.js: real hair and fur on any rigged figure, for three.js r160 and later. Strands grow out of the figure's own skin, where its picture shows hair, in the colours
 * its picture has there; they are combed as hair lies (back from the face, down the neck, a beard down and out), stand in locks, and swing with the head, the body and the wind.
 * The graphics card draws every strand as a ribbon that faces the eye: 40 000 of them are one draw call for each place, and they ride on the figure's bones, or on its cloth
 * (cloth.js) when it was dressed first.
 *
 *   import { growFur } from 'lens-graphics/fur.js';
 *   const fur = growFur(hero.body, { at: ['head', { at: 'waist', color: '#b98d55', length: 0.05 }] });
 *   // every frame, after the body's own update (and its cloth's):
 *   hero.update(dt); cloth.update(dt); fur.update(dt);
 *
 * at: places to grow it: 'head' (hair and beard: what has the hair's colour, never the face), 'hands', 'arms', 'feet', 'legs', 'tail', 'waist', 'shoulders', 'body', or
 * { at, color (only where the picture has about this colour), near (how close: 0.09), bare (a list of the colours around it that stay bare, skin or leather:
 * each point goes with the colour it is nearest to; it takes the place of near), length (metres on a figure 1.8 m tall), density (1), lift (0 lies flat, 1 stands up), lock (0..1:
 * how much it gathers in locks), curl (0..1), stiff (0..1), width (mm) }. Options for all: wind ({ dir, speed, gust } as cloth.js has it, or none), limit (strands in all: 90 000).
 * Returned: { update(dt), strands, places: [{ at, strands, mesh }], wind, dispose() }.
 */
import * as THREE from 'three';
import { mapBones } from './model.js';
import { windField } from './cloth.js';

/** Where a place is: the bones that hold it, and how its hair lies there. */
const PLACES = {
  head: { bones: /^(head|jaw|neck|eye[lr]?)\d*$/i, length: 0.052, density: 1.3, lift: 0.46, lock: 0.6, spikes: 0.62, curl: 0.06, stiff: 0.62, width: 0.4 },
  hands: { bones: /hand(?!.*[34]$)/i, length: 0.02, density: 0.9, lift: 0.25, lock: 0.35, curl: 0.1, stiff: 0.8, width: 0.3 },
  arms: { bones: /arm/i, length: 0.028, density: 0.8, lift: 0.25, lock: 0.4, curl: 0.1, stiff: 0.8, width: 0.3 },
  feet: { bones: /foot|toe/i, length: 0.022, density: 0.9, lift: 0.3, lock: 0.35, curl: 0.1, stiff: 0.8, width: 0.3 },
  legs: { bones: /thigh|shin|leg$/i, length: 0.03, density: 0.7, lift: 0.25, lock: 0.45, curl: 0.12, stiff: 0.75, width: 0.32 },
  tail: { bones: /tail/i, length: 0.045, density: 1, lift: 0.4, lock: 0.4, curl: 0.15, stiff: 0.6, width: 0.34 },
  waist: { bones: /hips|^spine$/i, length: 0.045, density: 1.1, lift: 0.45, lock: 0.55, curl: 0.2, stiff: 0.6, width: 0.4 },
  shoulders: { bones: /shoulder|spine_?0?[23]$|chest|neck/i, length: 0.05, density: 1, lift: 0.45, lock: 0.5, curl: 0.18, stiff: 0.6, width: 0.4 },
  body: { bones: /hips|spine|chest|shoulder|neck/i, length: 0.035, density: 0.7, lift: 0.3, lock: 0.45, curl: 0.12, stiff: 0.7, width: 0.34 },
};
const SEGMENTS = 7, PER_M2 = 260000; // strands a square metre of skin at density 1, on a figure of 1.8 m
const { sqrt, min, max, abs, floor, exp, hypot, PI } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a || 1e-9)); return t * t * (3 - 2 * t); };
const chance = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const line = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** Oklab of a linear colour: distances in it are distances to the eye. */
function lab(r, g, b) { const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0815 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b); return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s]; }
const apart = (p, q) => hypot((p[0] - q[0]) * 0.45, p[1] - q[1], p[2] - q[2]); // how light it is counts less: the same hair lies in light and in shade
const middle = (list) => [0, 1, 2].map((c) => { const v = list.map((x) => x[c]).sort((a, b) => a - b); return v[v.length >> 1] || 0; });

/** The figure's picture, small enough that a texel is a few hairs wide: (u, v) -> linear r, g, b. */
function pictureOf(material) {
  const map = material && material.map, im = map && (map.image || map.source?.data), tint = material && material.color ? material.color : new THREE.Color(1, 1, 1);
  if (!im || !im.width) return () => [tint.r, tint.g, tint.b];
  const s = min(1, 1024 / max(im.width, im.height)), w = max(1, floor(im.width * s)), h = max(1, floor(im.height * s)), c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h); const px = x.getImageData(0, 0, w, h).data, lin = Float32Array.from({ length: 256 }, (_, i) => line(i / 255));
  return (u, v) => { if (map.flipY) v = 1 - v; const o = (clamp(floor((v - floor(v)) * h), 0, h - 1) * w + clamp(floor((u - floor(u)) * w), 0, w - 1)) * 4; return [lin[px[o]] * tint.r, lin[px[o + 1]] * tint.g, lin[px[o + 2]] * tint.b]; };
}

/** A mesh as it was bound, one point for every place though its picture's seams cut it in several, with what lies round each. */
function skinOf(mesh, names) {
  const g = mesh.geometry, a = g.attributes, sk = mesh.skeleton; if (!sk || !a.skinIndex) return null;
  const nv = a.position.count, I = g.index ? g.index.array : Uint32Array.from({ length: nv }, (_, i) => i), v = new THREE.Vector3(), V = new Float32Array(nv * 3); let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < nv; i++) { v.fromBufferAttribute(a.position, i).applyMatrix4(mesh.bindMatrix).toArray(V, i * 3); lo = min(lo, v.y); hi = max(hi, v.y); }
  const at = new Int32Array(nv), seen = new Map(), q = 2e4 / (hi - lo || 1), first = []; for (let i = 0; i < nv; i++) { const k = `${Math.round(V[i * 3] * q)},${Math.round(V[i * 3 + 1] * q)},${Math.round(V[i * 3 + 2] * q)}`; let m = seen.get(k); if (m === undefined) { seen.set(k, m = first.length); first.push(i); } at[i] = m; }
  const n = first.length, N = new Float32Array(n * 3), near = Array.from({ length: n }, () => new Set()), P = new Float32Array(n * 3); for (let m = 0; m < n; m++) P.set(V.subarray(first[m] * 3, first[m] * 3 + 3), m * 3);
  for (let f = 0; f < I.length; f += 3) {
    const [x, y, z] = [at[I[f]], at[I[f + 1]], at[I[f + 2]]]; if (x === y || y === z || z === x) continue; near[x].add(y).add(z); near[y].add(x).add(z); near[z].add(x).add(y);
    const e = [0, 1, 2].map((c) => P[y * 3 + c] - P[x * 3 + c]), d = [0, 1, 2].map((c) => P[z * 3 + c] - P[x * 3 + c]), t = [e[1] * d[2] - e[2] * d[1], e[2] * d[0] - e[0] * d[2], e[0] * d[1] - e[1] * d[0]]; for (const m of [x, y, z]) for (let c = 0; c < 3; c++) N[m * 3 + c] += t[c];
  }
  // whose each point is: the name of the bone that holds it most (a cloth's own points, bones past the figure's, count as the place they hang at: their weight is none of a name's)
  const held = new Array(nv); for (let i = 0; i < nv; i++) { let best = 0, name = ''; for (let k = 0; k < 4; k++) { const w = a.skinWeight.getComponent(i, k), b = names[a.skinIndex.getComponent(i, k)]; if (w > best) { best = w; name = b || ''; } } held[i] = name; }
  return { mesh, I, V, at, n, P, N, near, held, height: hi - lo, lo, uv: a.uv, skinIndex: a.skinIndex, skinWeight: a.skinWeight, picture: pictureOf(Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) };
}

/** A value of every point, evened out over its neighbours a few times. */
function even(s, x, rounds, width = 1) {
  let a = x; for (let r = 0; r < rounds; r++) { const b = new Float32Array(a.length); for (let m = 0; m < s.n; m++) { const l = s.near[m]; for (let c = 0; c < width; c++) { let t = a[m * width + c], n = 1; for (const o of l) { t += a[o * width + c]; n++; } b[m * width + c] = t / n; } } a = b; } return a;
}

/** How much hair each point has, 0 to 1, how long it is there, and which way it is combed. */
function coat(s, place, H, bones) {
  const own = new Float32Array(s.n), tone = new Array(s.n); for (let i = 0; i < s.held.length; i++) { const m = s.at[i]; if (place.bones.test(s.held[i])) own[m] = 1; if (!tone[m]) { const c = s.uv ? s.picture(s.uv.getX(i), s.uv.getY(i)) : s.picture(0, 0); tone[m] = lab(c[0], c[1], c[2]); } }
  const points = []; for (let m = 0; m < s.n; m++) if (own[m]) points.push(m); if (!points.length) return null;
  const y = (m) => s.P[m * 3 + 1], x = (m) => s.P[m * 3], z = (m) => s.P[m * 3 + 2], flow = new Float32Array(s.n * 3), long = new Float32Array(s.n).fill(1); let mask = own;
  if (place.at === 'head') {
    // the hair's colour is the crown's, the face's is that of the nose and cheeks: every point of the head goes with the one it is nearer to
    const head = points, top = max(...[0].concat(points.reduce((t, m) => (y(m) > t ? y(m) : t), -Infinity))), e = ['eyeL', 'eyeR'].map((n) => bones[n]).filter(Boolean).map((b) => b.rest), base = bones.head ? bones.head.rest : [0, top - 0.14 * H, 0], tall = max(0.05 * H, top - base[1]);
    let front = points.reduce((t, m) => (abs(x(m) - base[0]) < tall * 0.3 && y(m) > base[1] ? max(t, z(m)) : t), -Infinity); const eyes = e.length === 2 ? [(e[0][0] + e[1][0]) / 2, (e[0][1] + e[1][1]) / 2, (e[0][2] + e[1][2]) / 2] : [base[0], base[1] + tall * 0.42, front], gap = e.length === 2 ? abs(e[0][0] - e[1][0]) : tall * 0.3;
    const face = [eyes[0], eyes[1] - gap * 0.75, max(eyes[2], front - gap * 0.6)], far = (m, c) => hypot(x(m) - c[0], y(m) - c[1], z(m) - c[2]);
    const hair = middle(head.filter((m) => y(m) > top - tall * 0.22).map((m) => tone[m])), skin = middle(head.filter((m) => far(m, face) < gap * 0.55).map((m) => tone[m]));
    const split = max(0.012, apart(hair, skin)); mask = new Float32Array(s.n); for (const m of head) { const h = apart(tone[m], hair), k = apart(tone[m], skin), toFace = far(m, face) / gap; const chin = smooth(-gap * 0.5, -gap * 0.9, y(m) - face[1]); mask[m] = clamp(0.5 + ((k - h) / split) * 0.6 + (toFace - 1.5) * 0.4 * (1 - chin) + chin * 0.12 + 0.4 * smooth(gap * 0.35, gap, eyes[2] - z(m))) * smooth(4, 2.4, h / split); if (z(m) < eyes[2] - gap * 1.6) mask[m] = 1; for (const q of e) if (far(m, q) < gap * 0.42) mask[m] = 0; }
    mask = even(s, mask, 3); for (let m = 0; m < s.n; m++) mask[m] = own[m] * smooth(0.4, 0.62, mask[m]);
    for (const m of points) {
      const d = [x(m) - face[0], y(m) - face[1], z(m) - face[2]], l = hypot(...d) || 1, back = smooth(0.2, 1.3, (face[2] - z(m)) / (tall * 1.1)), low = smooth(0, -gap * 0.9, y(m) - face[1]) * smooth(-gap * 2.2, -gap * 0.4, z(m) - face[2]), up = smooth(0.35, 0.95, (y(m) - base[1]) / tall);
      flow[m * 3] = d[0] / l * (0.55 + low * 0.5); flow[m * 3 + 1] = d[1] / l * (1 - back) * (1 - low) - back * 1.15 - low * 1.1 + up * 0.35 * (1 - back); flow[m * 3 + 2] = d[2] / l * (1 - low) - up * 0.6 + low * 0.3;
      long[m] = (0.52 + 0.48 * up) * (1 - 0.35 * low) * (1 + 0.25 * back * (1 - up)); // longest on the crown and down the neck, shorter at the cheeks and the chin
    }
  } else {
    if (place.color) { const of = (x) => { const c = new THREE.Color(x); return lab(c.r, c.g, c.b); }, want = of(place.color), bare = [].concat(place.bare || []).map(of); mask = new Float32Array(s.n); for (const m of points) { const d = apart(tone[m], want); mask[m] = bare.length ? smooth(1.15, 0.85, d / (min(...bare.map((b) => apart(tone[m], b))) + 1e-6)) : smooth(place.near * 1.35, place.near * 0.7, d); } mask = even(s, mask, 2); for (let m = 0; m < s.n; m++) mask[m] = own[m] * smooth(0.35, 0.65, mask[m]); }
    for (const m of points) flow[m * 3 + 1] = -1; // it hangs; along an arm held out it lies toward the hand
    if (/arm|hand/.test(place.at)) for (const m of points) { flow[m * 3] = x(m) < 0 ? -1 : 1; flow[m * 3 + 1] = -0.35; }
  }
  return { mask, long, flow: even(s, flow, 2, 3), N: even(s, s.N, 5, 3), tone };
}

/** Hair that was modelled as one solid piece goes down under the strands: its spikes are smoothed away and it lies a little deeper. */
function settle(s, c, k) {
  const flat = even(s, s.P, 8, 3), g = s.mesh.geometry.clone(), p = g.attributes.position, back = s.mesh.bindMatrix.clone().invert(), v = new THREE.Vector3();
  for (let i = 0; i < s.at.length; i++) { const m = s.at[i], w = smooth(0.35, 0.9, c.mask[m]); if (!w) continue; const l = hypot(c.N[m * 3], c.N[m * 3 + 1], c.N[m * 3 + 2]) || 1; const to = [0, 1, 2].map((q) => s.V[i * 3 + q] + (flat[m * 3 + q] - (c.N[m * 3 + q] / l) * 0.0035 * k - s.V[i * 3 + q]) * w); to.forEach((q, j) => { s.V[i * 3 + j] = q; }); v.fromArray(to).applyMatrix4(back); p.setXYZ(i, v.x, v.y, v.z); }
  for (let i = 0; i < s.at.length; i++) s.P.set(s.V.subarray(i * 3, i * 3 + 3), s.at[i] * 3);
  p.needsUpdate = true; s.mesh.geometry = g;
}

/** The strands of one place: sown over the skin, each with its root, the bend and the tip of its curve, its colour and what it rides on. */
function sow(s, place, c, H, room, seed) {
  const k = H / 1.8, rnd = chance(seed), faces = [], sums = []; let all = 0, held = 0;
  for (let f = 0; f < s.I.length; f += 3) {
    const t = [s.at[s.I[f]], s.at[s.I[f + 1]], s.at[s.I[f + 2]]], m = (c.mask[t[0]] + c.mask[t[1]] + c.mask[t[2]]) / 3; if (m < 0.06) continue;
    const p = t.map((q) => [s.P[q * 3], s.P[q * 3 + 1], s.P[q * 3 + 2]]), e = p[1].map((v, i) => v - p[0][i]), d = p[2].map((v, i) => v - p[0][i]), area = hypot(e[1] * d[2] - e[2] * d[1], e[2] * d[0] - e[0] * d[2], e[0] * d[1] - e[1] * d[0]) / 2;
    if (!area) continue; held += area; faces.push(f); sums.push(all += area * m);
  }
  const n = min(room, Math.round((all / (k * k)) * PER_M2 * place.density)); if (!n) return null;
  const root = new Float32Array(n * 3), bend = new Float32Array(n * 3), tip = new Float32Array(n * 3), color = new Float32Array(n * 3), up = new Float32Array(n * 3), more = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), usual = middle([...Array(400)].map(() => { const i = s.I[faces[floor(rnd() * faces.length)]]; return s.uv ? s.picture(s.uv.getX(i), s.uv.getY(i)) : s.picture(0, 0); }));
  for (let j = 0; j < n; j++) {
    const want = rnd() * all; let a = 0, b = sums.length - 1; while (a < b) { const h = (a + b) >> 1; if (sums[h] < want) a = h + 1; else b = h; } const f = faces[a], v = [s.I[f], s.I[f + 1], s.I[f + 2]], t = v.map((i) => s.at[i]); let r1 = sqrt(rnd()), r2 = rnd(); const w = [1 - r1, r1 * (1 - r2), r1 * r2];
    const mix = (arr, wide, l = t) => Array.from({ length: wide }, (_, q) => l.reduce((o, i, h) => o + arr[i * wide + q] * w[h], 0)), P = mix(s.P, 3), nn = mix(c.N, 3), l = hypot(...nn) || 1, N = nn.map((q) => q / l), m = mix(c.mask, 1)[0];
    let F = mix(c.flow, 3).map((q) => q + (rnd() - 0.5) * 0.35); const dot = F[0] * N[0] + F[1] * N[1] + F[2] * N[2]; F = F.map((q, i) => q - N[i] * dot); const fl = hypot(...F) || 1; F = F.map((q) => q / fl); // along the skin
    const L = place.length * k * mix(c.long, 1)[0] * (0.35 + 0.65 * m) * (0.72 + 0.5 * rnd()), stand = clamp(place.lift + (rnd() - 0.5) * 0.3, 0.04, 1);
    for (let q = 0; q < 3; q++) { root[j * 3 + q] = P[q] - N[q] * 0.002 * k; bend[j * 3 + q] = (N[q] * (0.35 + stand) + F[q] * (1 - stand * 0.6)) * L * 0.42; tip[j * 3 + q] = bend[j * 3 + q] + (N[q] * stand * 0.35 + F[q]) * L * 0.58; up[j * 3 + q] = N[q]; }
    const i = v[w.indexOf(max(...w))], tex = s.uv ? s.picture(w.reduce((o, g, h) => o + s.uv.getX(v[h]) * g, 0), w.reduce((o, g, h) => o + s.uv.getY(v[h]) * g, 0)) : usual, shade = 0.82 + 0.36 * rnd(), warm = (rnd() - 0.5) * 0.12;
    for (let q = 0; q < 3; q++) color[j * 3 + q] = (tex[q] * 0.5 + usual[q] * 0.5) * shade * (1 + (q === 0 ? warm : q === 2 ? -warm : 0)); more[j * 2] = rnd(); more[j * 2 + 1] = L;
    // it rides on what holds the skin there: the weights of all three corners, the four that count most
    const sum = new Map(); v.forEach((q, h) => { for (let g = 0; g < 4; g++) { const ww = s.skinWeight.getComponent(q, g) * w[h]; if (ww) { const id = s.skinIndex.getComponent(q, g); sum.set(id, (sum.get(id) || 0) + ww); } } });
    const top = [...sum].sort((o, q) => q[1] - o[1]).slice(0, 4), total = top.reduce((o, q) => o + q[1], 0) || 1; top.forEach(([id, ww], g) => { si[j * 4 + g] = id; sw[j * 4 + g] = ww / total; }); void i;
  }
  // locks: the strands nearest to each other lean to one tip, small ones first and then the great ones they make up; what lies at a lock's side lies in its shade
  for (const [wide, pull, gap] of place.lock ? [[0.011, place.lock, 0.1], ...(place.spikes ? [[0.023, place.spikes, 0.42]] : [])] : []) {
    const cell = wide * k * (0.7 + place.length * 8), cells = new Map(); for (let j = 0; j < n; j++) { const o = [0, 1, 2].map((q) => floor(root[j * 3 + q] / cell + 0.37 + wide * 13 * q)).join(); (cells.get(o) || cells.set(o, []).get(o)).push(j); }
    const heads = [...cells.values()].filter((l) => l.length > 2).map((l) => l[floor(rnd() * l.length)]), near = new Map(), at = (j, o) => [0, 1, 2].map((q) => floor(root[j * 3 + q] / cell) + o[q]).join(); heads.forEach((h) => { const o = at(h, [0, 0, 0]); (near.get(o) || near.set(o, []).get(o)).push(h); });
    const ways = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z]))), long = new Map(heads.map((h) => [h, 0.95 + 0.35 * rnd()])), had = tip.slice(), was = bend.slice();
    for (let j = 0; j < n; j++) {
      let g = -1, d1 = Infinity, d2 = Infinity; for (const o of ways) for (const h of near.get(at(j, o)) || []) { const d = hypot(root[h * 3] - root[j * 3], root[h * 3 + 1] - root[j * 3 + 1], root[h * 3 + 2] - root[j * 3 + 2]); if (d < d1) { d2 = d1; d1 = d; g = h; } else if (d < d2) d2 = d; } if (g < 0) continue;
      const edge = d2 < Infinity ? clamp(d1 / d2) : 0, p = pull * (0.75 + 0.25 * rnd()), up1 = long.get(g) * (1 - 0.25 * edge); // the strands at a lock's side are the shorter ones: it ends in a point
      for (let q = 0; q < 3; q++) { const want = root[g * 3 + q] + had[g * 3 + q] * up1 - root[j * 3 + q]; tip[j * 3 + q] += (want - tip[j * 3 + q]) * p; bend[j * 3 + q] += (was[g * 3 + q] - bend[j * 3 + q]) * p * 0.45; color[j * 3 + q] *= 1 - gap * smooth(0.55, 1, edge); }
    }
  }
  for (let j = 0; j < n; j++) more[j * 2 + 1] = hypot(tip[j * 3], tip[j * 3 + 1], tip[j * 3 + 2]);
  return { n, root, bend, tip, color, up, more, si, sw };
}

const HEAD = /* glsl */`
attribute vec3 fRoot; attribute vec3 fBend; attribute vec3 fTip; attribute vec3 fColor; attribute vec3 fUp; attribute vec2 fMore;
uniform vec3 furSway; uniform vec3 furWind; uniform float furTime, furWidth, furCurl, furGive, furPixel; varying vec3 vFur; varying float vAlong;
`;
// the strand, set down before anything else of the shader asks for its place or its normal
const STRAND = /* glsl */`
  mat4 furSkin = bindMatrixInverse * (boneMatX * skinWeight.x + boneMatY * skinWeight.y + boneMatZ * skinWeight.z + boneMatW * skinWeight.w) * bindMatrix; mat3 furTurn = mat3(furSkin);
  float t = position.y, s = fMore.x * 6.2831; vec3 r0 = (furSkin * vec4(fRoot, 1.)).xyz, r1 = furTurn * fBend, r2 = furTurn * fTip, n0 = normalize(furTurn * fUp);
  float give = furGive * fMore.y; r2 += (furSway + furWind * (.55 + .45 * sin(furTime * 2.3 + dot(fRoot, vec3(23., 17., 29.)) + s * .35))) * give; r1 += furSway * give * .35;
  r2 *= fMore.y * 1.02 / max(length(r2), fMore.y * .6); // a strand bends, it does not grow
  vec3 p = 2. * (1. - t) * t * r1 + t * t * r2, d = normalize(2. * (1. - t) * r1 + 2. * t * (r2 - r1) + 1e-6); vec3 c1 = normalize(cross(d, n0 + vec3(.01, .02, .03))), c2 = cross(d, c1); float w = t * fMore.y * furCurl;
  p += (c1 * sin(s + t * 9.) + c2 * cos(s * 1.7 + t * 7.)) * w * .5; vec3 transformed = r0 + p;
  vec3 eye = normalize(cameraPosition - (modelMatrix * vec4(transformed, 1.)).xyz), dw = normalize(mat3(modelMatrix) * d), side = normalize(cross(dw, eye)); float far = length(cameraPosition - (modelMatrix * vec4(transformed, 1.)).xyz);
  float wide = max(furWidth * (1. - .82 * t * t), far * furPixel * (1. - .5 * t)); vec3 acrossObject = normalize(inverse(mat3(modelMatrix)) * side) * wide * .5; transformed += acrossObject * position.x;
  vec3 furNormal = normalize(mat3(modelMatrix) * n0 * .75 + (eye - dw * dot(eye, dw)) * .45 + side * position.x * .55); // round across, and lit as the coat it is part of
  vFur = fColor; vAlong = t;
`;
function furMaterial(place, uniforms, k) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, side: THREE.DoubleSide }); Object.assign(uniforms, { furSway: { value: new THREE.Vector3() }, furWind: { value: new THREE.Vector3() }, furTime: { value: 0 }, furPixel: { value: 0.0006 }, furWidth: { value: place.width * 0.001 * k * 1.6 }, furCurl: { value: place.curl }, furGive: { value: 1.25 - place.stiff } });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${HEAD}`).replace('#include <beginnormal_vertex>', '#include <skinbase_vertex>\n' + STRAND + 'vec3 objectNormal = normalize(inverse(mat3(modelMatrix)) * furNormal);')
      .replace('#include <skinnormal_vertex>', '').replace('#include <begin_vertex>', '').replace('#include <skinning_vertex>', '').replace(/(#include <morphnormal_vertex>[\s\S]*?)#include <skinbase_vertex>/, '$1').replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalize(mat3(viewMatrix) * furNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFur; varying float vAlong;').replace('#include <color_fragment>', 'float deep = smoothstep(0., .75, vAlong); diffuseColor.rgb = vFur * mix(.28, 1.22, deep);') // dark at the roots, where no light comes; light at the tips
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= deep; reflectedLight.indirectSpecular *= deep * .6;');
  };
  m.customProgramCacheKey = () => 'lens-fur-1'; return m;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _size = new THREE.Vector2();
export function growFur(target, opts = {}) {
  const root = target.object || target, meshes = []; root.traverse((o) => { if (o.isSkinnedMesh && !o.userData.fur) meshes.push(o); }); root.updateWorldMatrix(true, true);
  const named = mapBones(root), nameOf = new Map(Object.entries(named).map(([n, b]) => [b, n])), wind = typeof opts.wind === 'function' ? opts.wind : windField(opts.wind || { speed: 1.4 }), asked = [].concat(opts.at || 'head'), places = [];
  const skins = meshes.map((mesh) => skinOf(mesh, mesh.skeleton.bones.map((b) => nameOf.get(b) || b.name))).filter(Boolean), H = skins.length ? max(...skins.map((s) => s.lo + s.height)) - min(...skins.map((s) => s.lo)) : 1.8, k = H / 1.8; let room = opts.limit || 90000, t = 0;
  for (const ask of asked) {
    const given = typeof ask === 'string' ? { at: ask } : ask, kind = PLACES[given.at]; if (!kind) throw new Error(`fur.js: no place "${given.at}": ${Object.keys(PLACES).join(', ')}`); const place = { near: 0.09, ...kind, ...given, bones: kind.bones };
    for (const s of skins) {
      const bones = Object.fromEntries(s.mesh.skeleton.bones.map((b, i) => [nameOf.get(b) || b.name, { bone: b, rest: _a.setFromMatrixPosition(new THREE.Matrix4().copy(s.mesh.skeleton.boneInverses[i]).invert()).toArray() }]).reverse()), c = coat(s, place, H, bones); if (c && place.at === 'head') settle(s, c, k); const l = c && sow(s, place, c, H, room, 7 + places.length * 31); if (!l) continue; room -= l.n;
      const g = new THREE.InstancedBufferGeometry(), pos = [], idx = []; for (let i = 0; i <= SEGMENTS; i++) for (const x of [-1, 1]) pos.push(x, i / SEGMENTS, 0); for (let i = 0; i < SEGMENTS; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); /* the shader makes its own; without one three 0.18x draws the mesh flat and declares no vNormal */ g.setIndex(idx); g.instanceCount = l.n; const put = (n, a, w) => g.setAttribute(n, new THREE.InstancedBufferAttribute(a, w));
      put('fRoot', inMesh(s.mesh, l.root, 1), 3); put('fBend', inMesh(s.mesh, l.bend, 0), 3); put('fTip', inMesh(s.mesh, l.tip, 0), 3); put('fUp', inMesh(s.mesh, l.up, 0), 3); put('fColor', l.color, 3); put('fMore', l.more, 2); put('skinIndex', l.si, 4); put('skinWeight', l.sw, 4);
      const uniforms = {}, mesh = new THREE.SkinnedMesh(g, furMaterial(place, uniforms, k)); mesh.name = `fur ${place.at}`; mesh.userData.fur = true; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; s.mesh.parent.add(mesh); mesh.position.copy(s.mesh.position); mesh.quaternion.copy(s.mesh.quaternion); mesh.scale.copy(s.mesh.scale); mesh.bind(s.mesh.skeleton, s.mesh.bindMatrix);
      mesh.onBeforeRender = (r, _s, cam) => { r.getDrawingBufferSize(_size); uniforms.furPixel.value = cam.isPerspectiveCamera ? 1.1 * 2 * Math.tan(cam.fov * PI / 360) / _size.y : 0; };
      const lead = s.mesh.skeleton.bones.find((b) => place.bones.test(nameOf.get(b) || b.name)) || s.mesh.skeleton.bones[0]; places.push({ at: place.at, strands: l.n, mesh, uniforms, lead, held: s.mesh, was: null, sway: new THREE.Vector3(), speed: new THREE.Vector3(), stiff: place.stiff });
    }
  }
  return {
    places, wind, strands: places.reduce((a, p) => a + p.strands, 0),
    update(dt) {
      dt = min(dt, 1 / 20); if (!(dt > 0)) return; t += dt; const w = [0, 0, 0];
      for (const p of places) {
        if (p.mesh.skeleton !== p.held.skeleton) p.mesh.skeleton = p.held.skeleton; p.lead.getWorldPosition(_a); if (!p.was) p.was = _a.clone(); _b.copy(_a).sub(p.was).divideScalar(dt); p.was.copy(_a); if (_b.lengthSq() > 900) _b.set(0, 0, 0); // a figure put elsewhere is no wind
        // the coat trails what moves it, swings past and settles (a spring of its own, about 2 to 4 swings a second)
        const pull = 160 + 340 * p.stiff, drag = 9 + 14 * p.stiff; p.speed.addScaledVector(_b.multiplyScalar(-0.16).clampLength(0, 1.1).sub(p.sway), pull * dt).multiplyScalar(exp(-drag * dt)); p.sway.addScaledVector(p.speed, dt);
        wind(_a.x, _a.y, _a.z, t, w); p.mesh.getWorldQuaternion(_q).invert(); p.uniforms.furSway.value.copy(p.sway).applyQuaternion(_q); p.uniforms.furWind.value.set(w[0], w[1], w[2]).multiplyScalar(0.11).applyQuaternion(_q); p.uniforms.furTime.value = t;
      }
    },
    dispose() { for (const p of places) { p.mesh.removeFromParent(); p.mesh.geometry.dispose(); p.mesh.material.dispose(); } places.length = 0; },
  };
}

/** Places (1) or directions (0) of the space the figure was bound in, as the mesh keeps them. */
function inMesh(mesh, list, w) { const m = mesh.bindMatrix.clone().invert(), v = new THREE.Vector4(), o = new Float32Array(list.length); for (let i = 0; i < list.length; i += 3) { v.set(list[i], list[i + 1], list[i + 2], w).applyMatrix4(m); o[i] = v.x; o[i + 1] = v.y; o[i + 2] = v.z; } return o; }
