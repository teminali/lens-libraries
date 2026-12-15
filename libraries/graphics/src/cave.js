/**
 * lens-graphics/cave.js: a cave in a hillside or a mountain's rock face, for three.js r160 and later: a real hollow in 3D (a mouth you walk through, a chamber
 * with a floor, walls and a roof), not a dark decal on the ground.
 *
 * It cuts a level floor into the slope (terrain.flatten), then builds the rock that covers it as one mesh: a signed distance field of the hillside's own height
 * (so the rock meets the slope behind and around it) minus a chamber and a mouth, roughened by 3D noise into ledges and bulges, turned into triangles (surface
 * nets) with rock colours, strata and moss on the top faces. Inside it is dark as a cave is: every vertex knows how open it is to the sky (a few rays through the
 * field), which dims the sky's light there, and the rock casts shadows, so the sun lights the mouth and fades into the chamber.
 *
 *   import { createCave, findCaveSite } from 'lens-graphics/cave.js';
 *   const at = findCaveSite(terrain, { near: [0, 0], minHeight: 40 });               // a slope that rises behind it enough to hold a cave, facing out
 *   const cave = createCave({ scene, terrain, at });                                  // faces downhill; or facing: angle (radians, 0 = +z), or a point to face
 *   hero.position.copy(cave.inside);                                                  // the middle of the chamber's floor; cave.mouth: the threshold
 *   const y = cave.heightAt(x, z, yNow);                                              // where a walker at yNow stands: the floor inside, the roof's top
 *                                                                                     // when it came over the hill, the rock or the land outside
 *   mixer.reverbZone({ type: 'cave', position: cave.inside, radius: cave.depth });   // lens mixer.js: voices and steps echo inside
 *   const glow = new THREE.PointLight(0xff9a50, 8, 12); glow.position.copy(cave.inside).y += 1; scene.add(glow);   // a fire inside, if you want one
 *
 * Options: scene, terrain (a createTerrain result: flatten cuts the floor, heightAt shapes the rock) or heightAt ((x, z) => y; then the floor is not cut and the
 * rock sits on the ground), at ([x, z] or { x, z } or Vector3: where the mouth is), facing (radians or [x, z]: the way the mouth looks out; default downhill),
 * width (mouth width, m, 6), height (mouth height, m, 4.5), depth (how far the chamber goes in, m, 14), chamber (how much wider and taller the chamber is
 * than the mouth, 1.5), thickness (rock above the roof and beside the walls, m, 3), seed (1), cell (m per field cell, 0.4; smaller is finer and slower),
 * color (rock, 0x6b665e), color2 (strata, 0x857d70), moss (0x4f6a32, or null), dark (how dark the deep chamber gets under the sky's light, 0..1, 0.92),
 * shadows (true).
 * findCaveSite(terrain or heightAt, { near ([x, z]: the closest good site to it; default the highest), minHeight, maxHeight (metres), height (4.5),
 *   depth (14), thickness (3), radius (how far to look, m; default half the terrain), seaLevel (0) }) -> [x, z] where the ground rises behind by at least the
 *   cave's height and roof and is open in front, or null when the land has no such slope.
 * Returned: { object (Mesh), mouth (Vector3 on the floor at the threshold), inside (Vector3 on the floor at the chamber's middle), facing (Vector3, out of the
 * mouth), floorY, width, height, depth, heightAt(x, z, y?), contains(x, z) (inside the cave's floor), solid(x, y, z) (inside its rock), dispose() }.
 */
import * as THREE from 'three';

// value noise in 3D, -1..1, and a few octaves of it
function hash3(x, y, z, s) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function noise3(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const c = (a, b, d) => hash3(ix + a, iy + b, iz + d, s);
  const x00 = c(0, 0, 0) + (c(1, 0, 0) - c(0, 0, 0)) * u, x10 = c(0, 1, 0) + (c(1, 1, 0) - c(0, 1, 0)) * u;
  const x01 = c(0, 0, 1) + (c(1, 0, 1) - c(0, 0, 1)) * u, x11 = c(0, 1, 1) + (c(1, 1, 1) - c(0, 1, 1)) * u;
  return ((x00 + (x10 - x00) * v) + ((x01 + (x11 - x01) * v) - (x00 + (x10 - x00) * v)) * w) * 2 - 1;
}
const fbm3 = (x, y, z, s, oct = 3) => { let a = 0, f = 1, amp = 0.5; for (let i = 0; i < oct; i++) { a += amp * noise3(x * f, y * f, z * f, s + i * 31); f *= 2.03; amp *= 0.5; } return a; };
const sdEllipsoid = (x, y, z, rx, ry, rz) => { const k0 = Math.hypot(x / rx, y / ry, z / rz), k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz)); return k1 > 0 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry, rz); };
const smin = (a, b, k) => { const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k)); return b + (a - b) * h - k * h * (1 - h); };
const xz = (p) => (Array.isArray(p) ? [p[0], p.length > 2 ? p[2] : p[1]] : [p.x, p.z]);

/** A place for a cave: a slope that rises behind it by the cave's height and roof within its depth, open in front, above the sea (see the header). */
export function findCaveSite(terrain, opts = {}) {
  const ground = typeof terrain === 'function' ? terrain : terrain.heightAt.bind(terrain);
  const o = { height: 4.5, depth: 14, thickness: 3, seaLevel: terrain.seaLevel ?? 0, ...opts };
  const R = o.radius ?? (terrain.size ? terrain.size * 0.45 : 400), need = o.height * 1.5 + o.thickness;
  const [nx, nz] = o.near ? xz(o.near) : [0, 0];
  // the strictest hillside first (a rock face that rises over the whole chamber); a gentler world takes the best of a softer slope (the shell then
  // builds the rest of the hill over the chamber), so a world with land always gets its cave
  for (const soft of [1, 0.6, 0.3, 0]) { const r = scan(soft); if (r) return r; }
  return null;
  function scan(soft) {
  const need2 = need * soft - (1 - soft) * o.thickness, minFall = 0.45 * soft + 0.15;   // softest: any slope that rises at all behind the mouth
  let best = null;
  for (let i = 0; i < 6000; i++) {
    const a = i * 2.399963, r = R * Math.sqrt((i + 0.5) / 6000), x = nx + Math.cos(a) * r, z = nz + Math.sin(a) * r, h = ground(x, z);
    if (h < o.seaLevel + 3 || (o.minHeight != null && h < o.minHeight) || (o.maxHeight != null && h > o.maxHeight)) continue;
    let fx = ground(x - 3, z) - ground(x + 3, z), fz = ground(x, z - 3) - ground(x, z + 3); const fl = Math.hypot(fx, fz); if (fl < minFall) continue; fx /= fl; fz /= fl;
    const rise = Math.min(ground(x - fx * o.depth * 0.5, z - fz * o.depth * 0.5), ground(x - fx * o.depth, z - fz * o.depth) - o.thickness) - h;
    const front = ground(x + fx * 5, z + fz * 5) - h, side = Math.max(Math.abs(ground(x + fz * 6, z - fx * 6) - h), Math.abs(ground(x - fz * 6, z + fx * 6) - h));
    if (rise < need2 || front > 0.5 + (1 - soft) * 2 || side > need * (2 - soft)) continue;
    const score = -Math.hypot(x - nx, z - nz) * (o.near ? 1 : 0) + (o.near ? 0 : h) + Math.min(rise, need * 2) * 0.5;
    if (!best || score > best.score) best = { x, z, score };
  }
  return best ? [best.x, best.z] : null;
  }
}

export function createCave(opts = {}) {
  const o = { width: 6, height: 4.5, depth: 14, chamber: 1.5, thickness: 3, seed: 1, cell: 0.4, color: 0x6b665e, color2: 0x857d70, moss: 0x4f6a32, dark: 0.92, shadows: true, ...opts };
  const terrain = o.terrain || null, ground = terrain ? terrain.heightAt.bind(terrain) : o.heightAt;
  if (!ground) throw new Error('cave.js: give terrain (a createTerrain result) or heightAt');
  const [ax, az] = xz(o.at || [0, 0]);
  // the way out of the mouth: downhill by default (the gradient over a few metres), so the cave opens toward the valley
  let fx, fz;
  if (typeof o.facing === 'number') { fx = Math.sin(o.facing); fz = Math.cos(o.facing); }
  else if (o.facing) { const [px, pz] = xz(o.facing); fx = px - ax; fz = pz - az; }
  else { const e = 3; fx = ground(ax - e, az) - ground(ax + e, az); fz = ground(ax, az - e) - ground(ax, az + e); }
  const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  const W = o.width / 2, H = o.height, D = o.depth, T = o.thickness, CW = W * o.chamber, CH = H * o.chamber, s = o.seed | 0;
  // local frame: u across the mouth, w into the hill (w = 0 at the mouth), y up
  const ux = fz, uz = -fx, toWorld = (u, w) => [ax + ux * u - fx * w, az + uz * u - fz * w];
  const reach = CW + T + 5, back = D + T + 5;
  // the hillside as it was, read before the floor is cut
  const n = 48, orig = new Float32Array(n * n), gx = (i) => -reach + (2 * reach * i) / (n - 1), gw = (j) => -3 + ((back + 3) * j) / (n - 1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [x, z] = toWorld(gx(i), gw(j)); orig[j * n + i] = ground(x, z); }
  const hillAt = (u, w) => {
    const fi = Math.max(0, Math.min(n - 1.001, ((u + reach) / (2 * reach)) * (n - 1))), fj = Math.max(0, Math.min(n - 1.001, ((w + 3) / (back + 3)) * (n - 1)));
    const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j, q = (ii, jj) => orig[jj * n + ii];
    return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
  };
  // the floor: level, at the ground of the mouth, cut into the slope when there is a terrain to cut
  const angle = Math.atan2(fx, fz);
  const [cx, cz] = toWorld(0, D / 2 - 1);
  const floorY = terrain && typeof terrain.flatten === 'function' ? terrain.flatten(cx, cz, CW * 2 + 2, D + 4, -angle, 3, hillAt(0, 0), true) : hillAt(0, 0);

  // the rock: a rounded outcrop around the chamber and the mouth, grown out of the hillside with a smooth fillet (a skin just under the old ground near it,
  // which sinks out of sight farther away), minus the air of the chamber and the mouth over a flat floor; roughened into ledges, bulges and strata
  const SR = CW + T, SY = CH * 0.62 + T, SD = D * 0.52 + 1, sc = D * 0.52, padW = CW + 1 + 3, padD = (D + 4) / 2 + 3, padC = D / 2 - 1;
  function airDist(u, y, w) { // the air of the chamber (its bottom below the floor) and of the mouth (a tunnel from the front into it), over a flat floor
    const ch = sdEllipsoid(u, y - floorY - CH * 0.42, w - D * 0.55, CW, CH * 0.62, D * 0.52), mo = sdEllipsoid(u, y - floorY - H * 0.38, w + 0.5, W, H * 0.64, D * 0.42);
    return Math.max(smin(ch, mo, 1.6), floorY + 0.04 - y);
  }
  function field(u, y, w) {
    // where the floor was cut (the pad and its blend), the skin lies on the old ground and fills the cut; outside it sinks just under the ground, out of sight
    const edge = 1.2 * fbm3(u * 0.25, 0, w * 0.25, s + 17, 2);
    const dp = Math.hypot(Math.max(Math.abs(u) - padW + 2, 0), Math.max(Math.abs(w - padC) - padD + 2, 0)) - 2 + edge;
    const cover = Math.max(0, Math.min(1, (1.2 - dp) / 1.6));
    const skin = y - hillAt(u, w) - (cover * 0.58 - 0.5);
    const shell = sdEllipsoid(u, y - (floorY + CH * 0.42), w - sc, SR, SY, SD);           // the roof and walls round the air, mostly inside the hill
    let rock = smin(shell, skin, 2.2);
    const face = Math.max(0, Math.min(1, (2.5 - Math.max(shell, 0)) / 2.5)) * cover;     // rough rock only on the face round the cave
    const rough = 0.7 * fbm3(u * 0.3, y * 0.3, w * 0.3, s, 3) + 0.18 * fbm3(u * 1.3, y * 1.3, w * 1.3, s + 7, 2) + 0.12 * Math.sin(y * 2.6 + fbm3(u * 0.15, y * 0.15, w * 0.15, s + 13, 2) * 3);
    const air = airDist(u, y, w);
    rock = Math.max(rock + rough * face * 0.9, -air - rough * 0.35);
    return rock;
  }
  // sample the field on a grid and draw its zero surface (surface nets: one vertex per cell the surface crosses, quads across the crossing edges)
  const c = o.cell, u0 = -reach - 1, w0 = -4;
  let yTop = floorY, yLow = floorY; for (let k = 0; k < orig.length; k++) { yTop = Math.max(yTop, orig[k]); yLow = Math.min(yLow, orig[k]); }
  yTop = Math.max(yTop + 2, floorY + CH * 0.42 + SY + 2.5); const y0 = Math.max(yLow - 2, floorY - SY - 3);
  const NX = Math.ceil((2 * reach + 2) / c) + 1, NY = Math.ceil((yTop - y0) / c) + 1, NW = Math.ceil((back + 5) / c) + 1;
  const F = new Float32Array(NX * NY * NW), at3 = (i, j, k) => (k * NY + j) * NX + i;
  for (let k = 0; k < NW; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) F[at3(i, j, k)] = field(u0 + i * c, y0 + j * c, w0 + k * c);
  const vid = new Int32Array((NX - 1) * (NY - 1) * (NW - 1)).fill(-1), cid = (i, j, k) => (k * (NY - 1) + j) * (NX - 1) + i;
  const pos = [], loc = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < NW - 1; k++) for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
    let mask = 0; const v = corners.map(([a, b, d], q) => { const f = F[at3(i + a, j + b, k + d)]; if (f < 0) mask |= 1 << q; return f; });
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [p, q] of edges) { if ((v[p] < 0) === (v[q] < 0)) continue; const t = v[p] / (v[p] - v[q]); sx += corners[p][0] + (corners[q][0] - corners[p][0]) * t; sy += corners[p][1] + (corners[q][1] - corners[p][1]) * t; sz += corners[p][2] + (corners[q][2] - corners[p][2]) * t; cnt++; }
    const lu = u0 + (i + sx / cnt) * c, ly = y0 + (j + sy / cnt) * c, lw = w0 + (k + sz / cnt) * c;
    vid[cid(i, j, k)] = loc.length / 3; loc.push(lu, ly, lw);
  }
  const idx = [];
  const quad = (a, b, cc, d, flip) => { if (a < 0 || b < 0 || cc < 0 || d < 0) return; if (flip) idx.push(a, cc, b, a, d, cc); else idx.push(a, b, cc, a, cc, d); };
  for (let k = 1; k < NW - 1; k++) for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) {
    const inside = F[at3(i, j, k)] < 0;
    if (inside !== (F[at3(i + 1, j, k)] < 0)) quad(vid[cid(i, j - 1, k - 1)], vid[cid(i, j, k - 1)], vid[cid(i, j, k)], vid[cid(i, j - 1, k)], inside);
    if (inside !== (F[at3(i, j + 1, k)] < 0)) quad(vid[cid(i - 1, j, k - 1)], vid[cid(i - 1, j, k)], vid[cid(i, j, k)], vid[cid(i, j, k - 1)], inside);
    if (inside !== (F[at3(i, j, k + 1)] < 0)) quad(vid[cid(i - 1, j - 1, k)], vid[cid(i, j - 1, k)], vid[cid(i, j, k)], vid[cid(i - 1, j, k)], inside);
  }
  // world positions, colours (rock, strata, moss on faces that look up and get the sky) and how open each vertex is to the sky
  const nv = loc.length / 3, col = new Float32Array(nv * 3), ao = new Float32Array(nv), airAt = new Float32Array(nv);
  const rock = new THREE.Color(o.color), rock2 = new THREE.Color(o.color2), moss = o.moss == null ? null : new THREE.Color(o.moss), tmp = new THREE.Color();
  const dirs = []; for (let q = 0; q < 10; q++) { const a = q * 2.399963, y = 0.15 + 0.85 * ((q + 0.5) / 10); const r = Math.sqrt(1 - y * y); dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  for (let q = 0; q < nv; q++) {
    const u = loc[q * 3], y = loc[q * 3 + 1], w = loc[q * 3 + 2];
    let open = 0;
    for (const [du, dy, dw] of dirs) { let hit = false; for (let t = 0.6; t < 9; t *= 1.45) if (field(u + du * t, y + dy * t, w + dw * t) < -0.05) { hit = true; break; } if (!hit) open++; }
    ao[q] = open / dirs.length; airAt[q] = airDist(u, y, w);
    const band = 0.5 + 0.5 * Math.sin(y * 2.3 + 1.7 * fbm3(u * 0.2, y * 0.2, w * 0.2, s + 3, 2));
    tmp.copy(rock).lerp(rock2, band * 0.55 + 0.15 * fbm3(u * 0.8, y * 0.8, w * 0.8, s + 5, 2));
    tmp.multiplyScalar(0.82 + 0.3 * fbm3(u * 2.2, y * 2.2, w * 2.2, s + 9, 2));
    col[q * 3] = tmp.r; col[q * 3 + 1] = tmp.g; col[q * 3 + 2] = tmp.b;
    const [x, z] = toWorld(u, w); loc[q * 3] = x; loc[q * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(loc, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  if (moss) { // moss on the faces that look up and see the sky
    const nrm = geo.getAttribute('normal');
    for (let q = 0; q < nv; q++) { const m = Math.max(0, (nrm.getY(q) - 0.55) / 0.45) * ao[q] * (0.6 + 0.4 * fbm3(loc[q * 3] * 0.5, loc[q * 3 + 1] * 0.5, loc[q * 3 + 2] * 0.5, s + 11, 2)); tmp.setRGB(col[q * 3], col[q * 3 + 1], col[q * 3 + 2]).lerp(moss, Math.min(1, m * 1.4)); col[q * 3] = tmp.r; col[q * 3 + 1] = tmp.g; col[q * 3 + 2] = tmp.b; }
  }
  for (let q = 0; q < nv; q++) { const dim = 0.35 + 0.65 * ao[q]; col[q * 3] *= dim; col[q * 3 + 1] *= dim; col[q * 3 + 2] *= dim; }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('openness', new THREE.Float32BufferAttribute(ao, 1));
  geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, flatShading: false });
  // the sky's light (scene.environment) reaches a vertex only as far as it is open: the chamber goes dark, the mouth keeps its daylight
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.caveDark = { value: o.dark };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float openness;\nvarying float vOpen;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpen = openness;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOpen;\nuniform float caveDark;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nfloat caveK = 1.0 - caveDark * (1.0 - smoothstep(0.0, 0.7, vOpen));\nreflectedLight.indirectDiffuse *= caveK; reflectedLight.indirectSpecular *= caveK;');
  };
  mat.customProgramCacheKey = () => 'lens-cave';
  // with a terrain, the outside of the rock wears the terrain's own material (grass on the tops, its rock on the faces, the same light), so the cave grows out
  // of the hill with no seam; the inside, where the sky barely reaches, keeps the cave's darkened rock
  let materials = mat;
  if (terrain && terrain.material && terrain.heightfield && typeof terrain.heightfield.sample === 'function') {
    const data = new Float32Array(nv * 2), out = {};
    for (let q = 0; q < nv; q++) { terrain.heightfield.sample(loc[q * 3], loc[q * 3 + 2], out); data[q * 2] = out.moisture || 0; data[q * 2 + 1] = out.flow || 0; }
    geo.setAttribute('lensTerrainData', new THREE.Float32BufferAttribute(data, 2));
    const outer = [], inner = [];
    const deep = (q) => ao[q] < 0.5 && airAt[q] < 1.2;   // inside: little sky, and next to the air of the chamber or the mouth (a hollow on the outer face stays outside)
    for (let t = 0; t < idx.length; t += 3) (deep(idx[t]) && deep(idx[t + 1]) && deep(idx[t + 2]) ? inner : outer).push(idx[t], idx[t + 1], idx[t + 2]);
    geo.setIndex([...outer, ...inner]); geo.clearGroups(); geo.addGroup(0, outer.length, 0); geo.addGroup(outer.length, inner.length, 1);
    materials = [terrain.material, mat];
  }
  const mesh = new THREE.Mesh(geo, materials);
  mesh.castShadow = mesh.receiveShadow = o.shadows !== false;
  mesh.name = 'cave';
  if (o.scene) o.scene.add(mesh);

  const [mx, mz] = toWorld(0, 0), [ix, iz] = toWorld(0, D * 0.55);
  const contains = (x, z) => { const dx = x - ax, dz = z - az, u = dx * ux + dz * uz, w = -(dx * fx + dz * fz); return w > -0.5 && w < D * 1.05 && Math.abs(u) < (w < D * 0.15 ? W : CW) * 0.95; };
  // where a walker stands: the ground here has layers (the chamber's floor, the roof's top over it, the rock skin over the cut floor's edge), read from the
  // same field the rock is drawn from, with the land itself solid under its height. A walker at height y stands on the highest top it can step up to (1.5 m),
  // so one who climbs over the roof stays on it and one inside stays on the floor; with no y: the cave's floor inside, else the lowest top a body fits on
  // whether a point is inside the cave's rock (a camera or a thrown thing asks): the same field, between its samples
  function solid(x, y, z) {
    const dx = x - ax, dz = z - az, fi = (dx * ux + dz * uz - u0) / c, fj = (y - y0) / c, fk = (-(dx * fx + dz * fz) - w0) / c;
    if (fi < 0 || fj < 0 || fk < 0 || fi > NX - 1.001 || fj > NY - 1.001 || fk > NW - 1.001) return false;
    const i = Math.floor(fi), j = Math.floor(fj), k = Math.floor(fk), a = fi - i, b = fj - j, e = fk - k;
    const L = (jj, kk) => F[at3(i, jj, kk)] * (1 - a) + F[at3(i + 1, jj, kk)] * a;
    return ((L(j, k) * (1 - b) + L(j + 1, k) * b) * (1 - e) + (L(j, k + 1) * (1 - b) + L(j + 1, k + 1) * b) * e) < 0;
  }
  const STEP = 1.5, ROOM = 1.6;
  function standAt(x, z, y) {
    const g = ground(x, z), dx = x - ax, dz = z - az, u = dx * ux + dz * uz, w = -(dx * fx + dz * fz);
    const fi = (u - u0) / c, fk = (w - w0) / c;
    if (fi < 0 || fk < 0 || fi > NX - 1.001 || fk > NW - 1.001) return g;
    if (y === undefined && contains(x, z)) return floorY + 0.04;
    const i = Math.floor(fi), k = Math.floor(fk), a = fi - i, b = fk - k, tops = [];
    let below = null, prevV = 0, prevY = 0;
    for (let j = 0; j < NY; j++) {
      const yy = y0 + j * c, f = (F[at3(i, j, k)] * (1 - a) + F[at3(i + 1, j, k)] * a) * (1 - b) + (F[at3(i, j, k + 1)] * (1 - a) + F[at3(i + 1, j, k + 1)] * a) * b;
      const v = Math.min(f, yy - g);                                                       // solid where the rock is or under the land
      if (j > 0 && (prevV < 0) !== (v < 0)) { const t = prevY + (c * prevV) / (prevV - v);
        if (prevV < 0) below = t; else if (below !== null) { if (t - below >= ROOM) tops.push(below); below = null; } }
      prevV = v; prevY = yy;
    }
    if (below !== null) tops.push(below);
    if (prevV < 0) tops.push(Math.max(g, prevY));
    if (!tops.length) return g;
    if (y === undefined) return tops[0];
    let best = null; for (const t of tops) if (t <= y + STEP) best = t;
    return best === null ? tops[0] : best;
  }
  return {
    object: mesh, mouth: new THREE.Vector3(mx, floorY, mz), inside: new THREE.Vector3(ix, floorY, iz), facing: new THREE.Vector3(fx, 0, fz),
    floorY, width: o.width, height: H, depth: D,
    heightAt: standAt,
    contains, solid,
    dispose() { if (mesh.parent) mesh.parent.remove(mesh); geo.dispose(); mat.dispose(); },   // the terrain's material stays: it is the terrain's
  };
}
