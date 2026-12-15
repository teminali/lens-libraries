/**
 * lens-graphics/foliage.js: procedural plants, trees and rocks, scattered by the million, for three.js r160 and later.
 *
 * One call fills a landscape: a jungle that meets a palm beach, forest higher up, rocks on the steep ground. Every species is built in code (trunks, branches,
 * alpha-tested leaf cards with leaf textures drawn on a canvas, procedural bark) and drawn with InstancedMesh: wind bends trunks and flutters leaves with gust waves
 * running across the field, sunlit leaves glow from behind, three levels of detail (full mesh near, light mesh mid, a baked picture far) and cells around the
 * camera keep it fast. Plants near the camera cast shadows; everything is fog-aware and lit by scene.environment (createSky gives both).
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   import { createFoliage } from 'lens-graphics/foliage.js';
 *   const sky = createSky({ renderer, scene, time: 10 });
 *   const foliage = createFoliage({ renderer, scene, heightAt: (x, z) => myHeight(x, z) });   // default rules: beach palms, jungle, forest, rocks
 *   // every frame:
 *   foliage.update(dt, camera);
 *   // your own mix: [...defaultRules(), { species: 'flowers', density: 8, where: (x, z, h, slope, biome) => h > 5 && slope < 0.3 }]
 *   const trees = foliage.collidersNear(player.x, player.z, 6);                   // [{ x, z, y, height, radius, species }] trunks and rocks to collide with (y: base, height: how tall)
 *   world.add(foliage);                                                           // or let a lens collide.js world ask it (leaning palms come as capsules)
 *
 * createFoliage options (heightAt is the only one you need): renderer (bakes the far pictures; without it far trees stay light meshes), scene, heightAt(x, z) (ground
 * height), slopeAt(x, z) (rise over run: 0 flat, 1 = 45 degrees; default from heightAt. NOT terrain.js slopeAt, whose 0.5 is 45 degrees: leave it out with lens terrain), biomeAt(x, z) (any name: 'beach', 'jungle', 'forest', 'meadow', 'rock',
 * 'snow'... the default rules read it when given), area (unbounded: plants grow wherever the camera goes, cell by cell; a number = square side centred on 0, or { minX, maxX, minZ, maxZ }), exclude ([]: nothing grows in these: { x, z, radius }, { minX, maxX, minZ, maxZ }, a Box3, a building.js result; excludeMargin 1.5 m round boxes), rules (defaultRules(opts)), seed (1),
 * density (1: multiplies every rule), variants (2: shapes of each tree and rock), viewDistance (360 m: trees fade out there), lodScale (1: multiplies the near/mid distances), cellSize (32 m),
 * waterLevel (0), beachHeight (2.6 m above water), highland (45 m: jungle turns to pine and oak above this), shadows (true), wind ({ x: 1, z: 0.35, strength: 1 }),
 * translucency (1: how much backlit leaves glow), buildBudgetMs (2.5: CPU per frame for planting new cells; walking never hitches, the nearest cells come
 * first and the first view is planted at once), nearFade (1.5 m: leaf cards closer than this to the camera dissolve, so a camera inside a bush is not a
 * wall of leaves; 0 = off). Quality: registers the knob 'foliage' (order 20, levels 1, 0.8, 0.65, 0.5) with settings.js createQuality: it scales the
 * density of the small plants (trunks and rocks stay: their colliders never change), the draw and LOD distances, and from the second step only the nearest
 * band casts shadows.
 * rules (the plantings: default defaultRules(o) (beach palms, jungle, forest, rocks); on a lens terrain with preset 'alpine' (scene.userData.lensTerrain) alpineRules({ treeline:
 *   terrain snowLine + 40, ...o }): snow-dusted spruce and pine, boulders, rocks; shell.js with a course puts treeline above the course's highest ground), treeline (alpine: metres above
 *   which no tree grows; alpineRules' own default 220), clearCenter (alpine: half-width in metres of a STRAIGHT clear band along x = 0; 0. With a course.js
 *   course leave it out: the shell keeps the bending piste clear itself, course.exclude(3), and this band would only cut a treeless stripe), exclude (above).
 *   Exported: defaultRules(opts), alpineRules({ waterLevel, treeline, clearCenter }), createSpecies, SPECIES.
 * A rule: { species (a name below or a createSpecies() object), density (per 100 m2 where `where` is true), where (x, z, h, slope, biome) => bool (left out: wherever it can stand, plants off slopes steeper than 0.72 and rocks anywhere; it used to plant nothing),
 * scale ([min, max], species default), clump (0..1: patches instead of an even spread, 0.4), faceDownhill (palms lean toward the sea), tint ([r, g, b]) }.
 * Returned: { group, species (name -> species), update(dt, camera), setWind(x, z, strength), collidersNear(x, z, r) (a leaning trunk (palms, pandanus) also has
 * start and end ({ x, y, z }: its lower half as a capsule, which collide.js uses instead of the upright cylinder)), refresh(camera?) (camera: rebuild now,
 * planting everything in view), stats() -> { instances, cells, species, pending (cells still to plant) }, dispose() }.
 *
 * createSpecies(name, { seed, tint, variant }) gives { name, height, radius, lods, ... } for: coconutPalm, fanPalm, banana, treeFern, monstera, alocasia, heliconia,
 * beachGrass, pandanus, bamboo, banyan, kapok, rainforestTree, oak, pine, spruce, shrub, fern, grass, flowers, rock, boulder, log, and the Hawaiian-style koa (broad
 * grey-green crown), ohia (gnarled, red lehua pom-poms), ti (strap-leaf tufts on canes; variant 1 red), hibiscus (variant 1 yellow flowers), birdOfParadise,
 * ginger (red torch ginger; variant 1 shampoo ginger), taro (huge heart leaves, wet ground). SPECIES lists them. The default rules plant both forms of each.
 *
 * API: createFoliage({ renderer, scene, heightAt (the one you need), seed, area (a number: square side around 0 | { minX, maxX, minZ, maxZ }), viewDistance: 210,
 *   exclude: [{ x, z, radius } | { minX, maxX, minZ, maxZ } | a building] (course.exclude(margin) gives these), rules, clearCenter }) ->
 *   { group, species, update(dt, camera) (every frame), setWind(x, z, strength), collidersNear(x, z, r) (world.add(foliage): trunks and rocks), stats(), dispose() }
 *   alpineRules({ treeline: 220 (m), waterLevel: 0, clearCenter: 0 }) -> rules (firs, pines, rocks, snow grass); defaultRules({ waterLevel, beachHeight, highland }) -> rules
 *   (beach palms, jungle, forest, rocks); a rule: { species, density, where: (x, z, h, slope, biome) => bool }; createSpecies(name, { seed, tint, variant }) -> { name, height, radius, lods }
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { registerKnob } from './settings.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) { let s = (seed >>> 0) || 1; const f = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f.r = (a, b) => a + (b - a) * f(); return f; }
function ihash(a, b, c = 0) { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; }
const h01 = (a, b, c) => ihash(a, b, c) / 4294967296;
function vnoise(x, y, seed) { const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = h01(xi, yi, seed), b = h01(xi + 1, yi, seed), c = h01(xi, yi + 1, seed), d = h01(xi + 1, yi + 1, seed); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; }
// periodic value noise (tileable textures): period px, py lattice cells
function pn(x, y, px, py, seed) { const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const w = (i, j) => h01(((i % px) + px) % px, ((j % py) + py) % py, seed); const a = w(xi, yi), b = w(xi + 1, yi), c = w(xi, yi + 1), d = w(xi + 1, yi + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; }
function pfbm(x, y, px, py, oct, seed) { let s = 0, a = 0.5, f = 1, n = 0; for (let o = 0; o < oct; o++) { s += a * pn(x * f, y * f, px * f, py * f, seed + o * 17); n += a; a *= 0.5; f *= 2; } return s / n; }
function perp(d) { const a = Math.abs(d.y) < 0.95 ? UP : V(1, 0, 0); return V().crossVectors(d, a).normalize(); }
const dirAE = (az, el) => V(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
function inSphere(R) { for (;;) { const v = V(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1); if (v.lengthSq() <= 1) return v; } }

// ---------------------------------------------------------------- textures (drawn once, shared by every species)
const T = { broad: 0, jungle: 1, pinnate: 2, fan: 3, banana: 4, fern: 5, monstera: 6, heliconia: 7, grass: 8, beachGrass: 9, needles: 10, spruce: 11, strap: 12, flowers: 13, bamboo: 14, alocasia: 15,
  koa: 16, ohia: 17, ti: 18, tiRed: 19, hibiscus: 20, hibiscusRed: 21, hibiscusYellow: 22, strelitzia: 23, strelitziaFlower: 24, torchGinger: 25, taro: 26, shampooGinger: 27 };
const AR = 7; // leaf atlas: 4 tiles across, AR rows
const B = { oak: 0, smooth: 1, palm: 2, fernTrunk: 3, stem: 4, bamboo: 5, pine: 6, wood: 7 };
function tileUV(i) { const c = i % 4, r = Math.floor(i / 4), pv = 0.016 / AR; return { u0: c / 4 + 0.004, v0: 1 - (r + 1) / AR + pv, tw: 0.25 - 0.008, th: 1 / AR - 2 * pv }; }
const stripU = (i, s) => (i + 0.03 + 0.94 * s) / 8;
let TEX = null;
function textures() {
  if (TEX) return TEX;
  TEX = { leaf: leafAtlas(), ...barkAtlas(), ...rockTexture() };
  return TEX;
}
function dataTex(data, w, h, srgb) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true; return t;
}
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
function leafPath(ctx, len, wid, sh = 0.4, tipX = 0) {
  const w = wid / 2; ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(w * 1.25, -len * sh * 0.5, w * 1.15, -len * (sh + 0.32), tipX, -len);
  ctx.bezierCurveTo(-w * 1.15, -len * (sh + 0.32), -w * 1.25, -len * sh * 0.5, 0, 0); ctx.closePath();
}
function leaf(ctx, x, y, ang, len, wid, c0, c1, o = {}) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  leafPath(ctx, len, wid, o.sh ?? 0.4, o.tipX ?? 0);
  const g = ctx.createLinearGradient(-wid / 2, 0, wid / 2, -len); g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.fillStyle = 'rgba(0,18,0,0.16)'; ctx.fillRect(0, -len, wid, len);                       // one half in the shade of the midrib
  if (o.gloss) { const s = ctx.createLinearGradient(-wid / 2, -len * 0.2, wid / 2, -len * 0.7); s.addColorStop(0.3, 'rgba(255,255,255,0)'); s.addColorStop(0.45, `rgba(230,255,220,${o.gloss})`); s.addColorStop(0.6, 'rgba(255,255,255,0)'); ctx.fillStyle = s; ctx.fillRect(-wid, -len, wid * 2, len); }
  if (o.veins !== 0) {
    ctx.strokeStyle = 'rgba(225,255,170,0.42)'; ctx.lineWidth = Math.max(1, wid * 0.05); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo((o.tipX ?? 0) * 0.9, -len * 0.95); ctx.stroke();
    ctx.strokeStyle = 'rgba(220,255,170,0.16)'; ctx.lineWidth = Math.max(0.7, wid * 0.025); const n = o.veins ?? 6;
    for (let i = 1; i <= n; i++) { const t = i / (n + 1); for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -len * t); ctx.quadraticCurveTo(sd * wid * 0.25, -len * (t + 0.05), sd * wid * 0.5, -len * (t + 0.12)); ctx.stroke(); } }
  }
  ctx.restore(); ctx.restore();
}
function blade(ctx, x0, y0, x1, y1, cx, cy, w0, col) {          // a tapered grass blade along a quadratic curve
  ctx.beginPath(); const N = 8; const L = [], Rr = [];
  for (let i = 0; i <= N; i++) { const t = i / N; const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1, y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1; const dx = 2 * (1 - t) * (cx - x0) + 2 * t * (x1 - cx), dy = 2 * (1 - t) * (cy - y0) + 2 * t * (y1 - cy); const l = Math.hypot(dx, dy) || 1; const w = w0 * (1 - t * 0.95) / 2; L.push([x - dy / l * w, y + dx / l * w]); Rr.push([x + dy / l * w, y - dx / l * w]); }
  ctx.moveTo(L[0][0], L[0][1]); for (const p of L) ctx.lineTo(p[0], p[1]); for (let i = Rr.length - 1; i >= 0; i--) ctx.lineTo(Rr[i][0], Rr[i][1]); ctx.closePath(); ctx.fillStyle = col; ctx.fill();
}
function sickle(ctx, x, y, ang, len, wid, bend, c0, c1) {    // a curved phyllode (koa): a crescent from (x, y), bowed sideways by bend
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); const bx = bend * len, tx = bend * len * 0.6;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(bx + wid * 1.1, -len * 0.5, tx, -len); ctx.quadraticCurveTo(bx - wid * 0.7, -len * 0.5, 0, 0); ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, tx, -len); g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(225,235,200,0.22)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(bx + wid * 0.2, -len * 0.5, tx, -len); ctx.stroke(); ctx.restore();
}
function pompom(ctx, x, y, r) {                               // a lehua blossom: a ball of red stamens with pale anthers
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 0.7); g.addColorStop(0, '#5a0a10'); g.addColorStop(1, 'rgba(150,10,20,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 0.7, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 90; i++) { const a = i * 2.39996, l = r * (0.55 + 0.45 * ((i * 0.618) % 1)), ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l * 0.92; ctx.strokeStyle = i % 3 ? '#e0182c' : '#ff3a3a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 0.12, y + Math.sin(a) * r * 0.12); ctx.lineTo(ex, ey); ctx.stroke(); if (i % 2) { ctx.fillStyle = '#ffd860'; ctx.beginPath(); ctx.arc(ex, ey, 2.4, 0, Math.PI * 2); ctx.fill(); } }
}
function lance(ctx, c0, c1, vein, rim) {                        // a long smooth strap leaf (ti), filling the tile's height
  const S = 512, L = S * 0.97, w = S * 0.34; ctx.save(); ctx.translate(S / 2, S * 0.995);
  const path = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(w * 0.2, -L * 0.04, w * 0.85, -L * 0.18, w, -L * 0.42); ctx.bezierCurveTo(w * 1.02, -L * 0.66, w * 0.4, -L * 0.88, 0, -L); ctx.bezierCurveTo(-w * 0.4, -L * 0.88, -w * 1.02, -L * 0.66, -w, -L * 0.42); ctx.bezierCurveTo(-w * 0.85, -L * 0.18, -w * 0.2, -L * 0.04, 0, 0); ctx.closePath(); };
  path(); const g = ctx.createLinearGradient(-w, 0, w, -L * 0.6); g.addColorStop(0, c0); g.addColorStop(1, c1); ctx.fillStyle = g; ctx.fill(); ctx.save(); ctx.clip();
  ctx.fillStyle = 'rgba(0,10,0,0.18)'; ctx.fillRect(0, -L, w * 1.1, L);
  const s = ctx.createLinearGradient(-w, -L * 0.2, w, -L * 0.6); s.addColorStop(0.3, 'rgba(255,255,255,0)'); s.addColorStop(0.45, 'rgba(255,255,255,0.14)'); s.addColorStop(0.6, 'rgba(255,255,255,0)'); ctx.fillStyle = s; ctx.fillRect(-w * 1.2, -L, w * 2.4, L);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1.2; for (let i = 0; i < 50; i++) { const y = -L * (0.05 + 0.9 * i / 50); for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(sd * w * 1.1, y - 40); ctx.stroke(); } }
  if (rim) { path(); ctx.strokeStyle = rim; ctx.lineWidth = 16; ctx.stroke(); }
  ctx.restore(); ctx.strokeStyle = vein; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -L * 0.96); ctx.stroke(); ctx.restore();
}
function hibiscus(ctx, petal, eye, pollen) {                    // a hibiscus flower face-on: five broad crinkled petals, a dark eye, the long stamen column
  const S = 512, cx = S / 2, cy = S / 2, r = S * 0.46; ctx.save(); ctx.translate(cx, cy);
  for (let i = 0; i < 5; i++) { ctx.save(); ctx.rotate(i * Math.PI * 0.4 + 0.3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(r * 0.55, -r * 0.15, r * 0.75, -r * 0.95, r * 0.05, -r); ctx.bezierCurveTo(-r * 0.4, -r * 1.02, -r * 0.6, -r * 0.5, -r * 0.08, -r * 0.05); ctx.closePath();
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, eye); g.addColorStop(0.22, petal[0]); g.addColorStop(0.55, petal[1]); g.addColorStop(1, petal[2]); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 2; for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(0, -r * 0.1); ctx.quadraticCurveTo(k * r * 0.08, -r * 0.5, k * r * 0.14 + r * 0.02, -r * 0.95); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-r * 0.08, -r * 0.05); ctx.bezierCurveTo(-r * 0.6, -r * 0.5, -r * 0.4, -r * 1.02, r * 0.05, -r); ctx.stroke(); ctx.restore(); }
  ctx.strokeStyle = petal[1]; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(r * 0.25, -r * 0.2, r * 0.52, -r * 0.55); ctx.stroke();
  ctx.fillStyle = pollen; for (let i = 0; i < 26; i++) { const t = 0.45 + 0.4 * (i / 26), x = r * 0.52 * t + Math.sin(i * 2.4) * 10, y = -r * 0.55 * t * t * 1.2 + Math.cos(i * 2.4) * 10; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = eye; for (let i = 0; i < 5; i++) { const a = i * 1.2566; ctx.beginPath(); ctx.arc(r * 0.55 + Math.cos(a) * 12, -r * 0.6 + Math.sin(a) * 12, 6, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}
function leafAtlas() {
  const S = 512, cv = document.createElement('canvas'); cv.width = S * 4; cv.height = S * AR;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const R = rng(7);
  const tiles = [
    () => { // 0 broadleaf twig cluster (oak, shrubs)
      ctx.strokeStyle = '#4a3a28'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.quadraticCurveTo(S * 0.45, S * 0.55, S * 0.52, S * 0.12); ctx.stroke();
      for (let i = 0; i < 26; i++) { const t = 0.12 + 0.88 * (i / 26); const y = S - t * S * 0.86, x = S / 2 + Math.sin(t * 3) * 10; const sd = i % 2 ? 1 : -1; leaf(ctx, x, y, sd * R.r(0.5, 1.3) - 0.1, S * R.r(0.17, 0.25), S * R.r(0.1, 0.14), hsl(R.r(82, 104), R.r(38, 52), R.r(20, 28)), hsl(R.r(78, 96), R.r(45, 58), R.r(30, 40)), { veins: 5 }); }
    },
    () => { // 1 big glossy rainforest leaves
      ctx.strokeStyle = '#3d3424'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(S / 2, S * 0.3); ctx.stroke();
      for (let i = 0; i < 13; i++) { const t = i / 12; const sd = i % 2 ? 1 : -1; leaf(ctx, S / 2, S - t * S * 0.55, sd * (1.25 - t * 1.0) + R.r(-0.15, 0.15), S * R.r(0.3, 0.42), S * R.r(0.13, 0.18), hsl(R.r(92, 112), R.r(50, 62), R.r(14, 20)), hsl(R.r(85, 102), R.r(52, 62), R.r(24, 33)), { gloss: 0.18, veins: 7, sh: 0.45 }); }
    },
    () => { // 2 pinnate palm frond: leaflets nearly across the tile (the card stretches it 3.5x along its length)
      for (let i = 0; i < 46; i++) { const t = i / 46; const y = S * (0.99 - t * 0.97); const L = S * 0.49 * Math.pow(Math.sin(Math.PI * (0.06 + 0.94 * t)), 0.55) * (1 - t * 0.25);
        for (const sd of [-1, 1]) { if (R() < 0.06) continue; leaf(ctx, S / 2, y, sd * R.r(1.25, 1.42), L, R.r(9, 13), hsl(R.r(82, 96), R.r(45, 58), R.r(24, 30)), hsl(R.r(76, 90), R.r(50, 62), R.r(34, 42)), { veins: 0, sh: 0.3 }); } }
      ctx.strokeStyle = '#a8a048'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(S / 2, S * 0.02); ctx.stroke();
    },
    () => { // 3 palmate fan leaf, pleated segments from a point at the bottom
      for (let i = 0; i < 30; i++) { const a = -1.5 + 3.0 * i / 29; const L = S * R.r(0.43, 0.48); const w = 2 * L * Math.sin(1.5 / 29) * 1.25; leaf(ctx, S / 2, S * 0.97, a, L, w, hsl(R.r(96, 112), 32, i % 2 ? 24 : 30), hsl(R.r(92, 106), 38, i % 2 ? 34 : 41), { veins: 0, sh: 0.55, tipX: R.r(-4, 4) }); }
      ctx.fillStyle = '#6b6a3a'; ctx.beginPath(); ctx.arc(S / 2, S * 0.97, S * 0.05, 0, Math.PI * 2); ctx.fill();
    },
    () => { // 4 banana leaf: oblong paddle, thick pale midrib, fine side veins, wind tears
      const L = S * 0.97, w = S * 0.33; ctx.save(); ctx.translate(S / 2, S * 0.995);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(w * 0.9, -L * 0.02, w, -L * 0.12, w, -L * 0.45); ctx.bezierCurveTo(w, -L * 0.8, w * 0.6, -L * 0.98, 0, -L); ctx.bezierCurveTo(-w * 0.6, -L * 0.98, -w, -L * 0.8, -w, -L * 0.45); ctx.bezierCurveTo(-w, -L * 0.12, -w * 0.9, -L * 0.02, 0, 0); ctx.closePath();
      const g = ctx.createLinearGradient(0, 0, 0, -L); g.addColorStop(0, hsl(92, 52, 30)); g.addColorStop(1, hsl(84, 55, 40)); ctx.fillStyle = g; ctx.fill(); ctx.save(); ctx.clip();
      ctx.fillStyle = 'rgba(0,20,0,0.14)'; ctx.fillRect(0, -L, w, L);
      ctx.strokeStyle = 'rgba(210,240,150,0.2)'; ctx.lineWidth = 1.2; for (let i = 0; i < 70; i++) { const y = -L * (0.03 + 0.94 * i / 70); for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.quadraticCurveTo(sd * w * 0.5, y - 8, sd * w * 1.05, y - 24); ctx.stroke(); } }
      ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = 3.5;
      for (let i = 0; i < 12; i++) { const y = -L * R.r(0.15, 0.9), sd = R() < 0.5 ? -1 : 1, d = R.r(0.25, 0.85); ctx.beginPath(); ctx.moveTo(sd * w * 1.1, y - 26); ctx.quadraticCurveTo(sd * w * (1.05 - d * 0.5), y - 12, sd * w * (1.05 - d), y - 4); ctx.stroke(); }
      ctx.restore(); ctx.strokeStyle = '#c5d48a'; ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -L * 0.97); ctx.stroke(); ctx.restore();
    },
    () => { // 5 fern frond: pinnae of little pinnules
      for (let i = 0; i < 30; i++) { const t = i / 30; const y = S * (0.97 - t * 0.94); const L = S * 0.46 * Math.pow(Math.sin(Math.PI * (0.04 + 0.96 * t)), 0.8) * (1 - 0.45 * t);
        for (const sd of [-1, 1]) { const a = sd * (1.15 - 0.35 * t); const n = Math.max(3, Math.round(L / 9)); for (let k = 0; k < n; k++) { const s = k / n; const px = S / 2 + Math.sin(a) * L * s, py = y - Math.cos(a) * L * s; const pl = (1 - s * 0.7) * L * 0.2 + 3; leaf(ctx, px, py, a - 0.9, pl, pl * 0.7, hsl(R.r(95, 108), 55, R.r(24, 30)), hsl(92, 60, R.r(34, 42)), { veins: 0 }); leaf(ctx, px, py, a + 0.9, pl, pl * 0.7, hsl(R.r(95, 108), 55, R.r(22, 28)), hsl(92, 60, R.r(32, 40)), { veins: 0 }); } } }
      ctx.strokeStyle = '#5a6b2a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(S / 2, S * 0.03); ctx.stroke();
    },
    () => { // 6 monstera: heart leaf with splits and holes
      ctx.save(); ctx.translate(S / 2, S * 0.97); const L = S * 0.92, w = S * 0.46;
      ctx.beginPath(); ctx.moveTo(0, -L * 0.06); ctx.bezierCurveTo(w * 0.6, L * 0.06, w * 1.08, -L * 0.25, w * 0.95, -L * 0.55); ctx.bezierCurveTo(w * 0.8, -L * 0.85, w * 0.3, -L, 0, -L); ctx.bezierCurveTo(-w * 0.3, -L, -w * 0.8, -L * 0.85, -w * 0.95, -L * 0.55); ctx.bezierCurveTo(-w * 1.08, -L * 0.25, -w * 0.6, L * 0.06, 0, -L * 0.06); ctx.closePath();
      const g = ctx.createLinearGradient(-w, 0, w, -L); g.addColorStop(0, hsl(132, 55, 13)); g.addColorStop(1, hsl(118, 50, 24)); ctx.fillStyle = g; ctx.fill();
      ctx.save(); ctx.clip(); const s = ctx.createLinearGradient(-w, -L * 0.3, w, -L * 0.7); s.addColorStop(0.35, 'rgba(255,255,255,0)'); s.addColorStop(0.5, 'rgba(220,255,220,0.16)'); s.addColorStop(0.65, 'rgba(255,255,255,0)'); ctx.fillStyle = s; ctx.fillRect(-w * 1.2, -L, w * 2.4, L * 1.1);
      ctx.strokeStyle = 'rgba(200,240,160,0.3)'; ctx.lineWidth = 2; for (let i = 0; i < 9; i++) { const t = 0.12 + i * 0.095; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -L * t); ctx.quadraticCurveTo(sd * w * 0.5, -L * (t + 0.02), sd * w * 1.1, -L * (t + 0.1)); ctx.stroke(); } }
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 8; i++) { const t = 0.17 + i * 0.1; for (const sd of [-1, 1]) { const y = -L * (t + 0.05); ctx.beginPath(); ctx.moveTo(sd * w * 1.2, y - L * 0.06); ctx.lineTo(sd * w * R.r(0.3, 0.5), y + L * 0.005); ctx.lineTo(sd * w * 1.2, y - L * 0.03); ctx.fill(); if (i % 2 === 0 && i < 7) { ctx.beginPath(); ctx.ellipse(sd * w * 0.18, -L * (t + 0.08), w * 0.035, L * 0.022, sd * 0.4, 0, Math.PI * 2); ctx.fill(); } } }
      ctx.restore(); ctx.strokeStyle = 'rgba(190,230,140,0.55)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(0, -L * 0.05); ctx.lineTo(0, -L * 0.95); ctx.stroke(); ctx.restore();
    },
    () => { // 7 heliconia: zig-zag red bracts with yellow lips (hangs from the bottom of the tile)
      ctx.strokeStyle = '#b8a030'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(S / 2, S); for (let i = 0; i <= 8; i++) ctx.lineTo(S / 2 + (i % 2 ? 14 : -14), S - i * S * 0.115); ctx.stroke();
      for (let i = 0; i < 8; i++) { const sd = i % 2 ? 1 : -1; const y = S * (0.93 - i * 0.112); const L = S * (0.36 - i * 0.026);
        ctx.save(); ctx.translate(S / 2 + sd * 10, y); ctx.rotate(sd * 1.0); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(L * 0.42, -L * 0.25, 0, -L); ctx.quadraticCurveTo(-L * 0.12, -L * 0.3, 0, 0); ctx.closePath();
        const g = ctx.createLinearGradient(0, 0, 0, -L); g.addColorStop(0, '#c4122a'); g.addColorStop(0.65, '#e8283a'); g.addColorStop(0.9, '#ffc93a'); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(60,140,40,0.85)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-L * 0.12, -L * 0.3, 0, -L); ctx.stroke(); ctx.restore(); }
    },
    () => { // 8 grass blades
      for (let i = 0; i < 70; i++) { const x0 = S / 2 + R.r(-0.2, 0.2) * S, x1 = x0 + R.r(-0.42, 0.42) * S, y1 = S * R.r(0.02, 0.45); blade(ctx, x0, S, x1, y1, (x0 + x1) / 2 + R.r(-30, 30), S * 0.5, R.r(8, 15), hsl(R.r(78, 108), R.r(38, 58), R.r(20, 40))); }
    },
    () => { // 9 beach grass: straw and sea green
      for (let i = 0; i < 60; i++) { const x0 = S / 2 + R.r(-0.18, 0.18) * S, x1 = x0 + R.r(-0.45, 0.45) * S, y1 = S * R.r(0.02, 0.4); const dry = R() < 0.3; blade(ctx, x0, S, x1, y1, (x0 + x1) / 2 + R.r(-20, 20), S * 0.45, R.r(6, 11), dry ? hsl(R.r(38, 48), R.r(35, 45), R.r(52, 64)) : hsl(R.r(60, 85), R.r(30, 45), R.r(36, 52))); }
    },
    () => { // 10 pine needles: tufts along a few twigs
      for (let b = 0; b < 5; b++) { const a = -0.7 + b * 0.35; const L = S * R.r(0.75, 0.95); const x0 = S / 2, y0 = S;
        for (let k = 0; k < 90; k++) { const t = 0.15 + 0.85 * k / 90; const x = x0 + Math.sin(a) * L * t, y = y0 - Math.cos(a) * L * t; ctx.strokeStyle = hsl(R.r(105, 135), R.r(30, 42), R.r(15, 28)); ctx.lineWidth = 2.6; for (const sd of [-1, 1]) { const na = a + sd * R.r(0.35, 0.8); const nl = S * R.r(0.08, 0.14) * (1 - t * 0.3); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(na) * nl, y - Math.cos(na) * nl); ctx.stroke(); } }
        ctx.strokeStyle = '#4b3524'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + Math.sin(a) * L * 0.9, y0 - Math.cos(a) * L * 0.9); ctx.stroke(); }
    },
    () => { // 11 spruce spray: flat pinnate twigs dense with short needles, light new growth at the tips
      const twig = (x, y, a, L, lw) => { for (let k = 0; k < L / 3; k++) { const t = k / (L / 3); const px = x + Math.sin(a) * L * t, py = y - Math.cos(a) * L * t; const tip = t > 0.82; ctx.strokeStyle = tip ? hsl(R.r(90, 105), 45, R.r(36, 44)) : hsl(R.r(148, 165), R.r(26, 34), R.r(14, 24)); ctx.lineWidth = 2.2; for (const sd of [-1, 1]) { const na = a + sd * 1.0; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.sin(na) * 16, py - Math.cos(na) * 16); ctx.stroke(); } } ctx.strokeStyle = '#4a3828'; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(a) * L, y - Math.cos(a) * L); ctx.stroke(); };
      for (let i = 0; i < 9; i++) { const t = 0.08 + i * 0.1; const y = S * (1 - t * 0.98); const L = S * 0.36 * (1 - t * 0.55); twig(S / 2, y, -1.0, L, 3); twig(S / 2, y, 1.0, L, 3); }
      twig(S / 2, S, 0, S * 0.98, 5);
    },
    () => { // 12 pandanus strap leaf: long, toothed edges, faint stripes
      ctx.save(); ctx.translate(S / 2, S); const L = S * 0.98, w = S * 0.12;
      ctx.beginPath(); ctx.moveTo(-w * 0.8, 0); for (let i = 0; i <= 40; i++) { const t = i / 40; ctx.lineTo(-w * (1 - t * 0.92) - (i % 2 ? 5 : 0), -L * t); } for (let i = 40; i >= 0; i--) { const t = i / 40; ctx.lineTo(w * (1 - t * 0.92) + (i % 2 ? 5 : 0), -L * t); } ctx.closePath();
      const g = ctx.createLinearGradient(-w, 0, w, 0); g.addColorStop(0, hsl(95, 45, 26)); g.addColorStop(0.5, hsl(88, 50, 36)); g.addColorStop(1, hsl(98, 45, 24)); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(230,240,150,0.25)'; ctx.lineWidth = 2; for (const f of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.moveTo(w * f, 0); ctx.lineTo(w * f * 0.08, -L); ctx.stroke(); } ctx.restore();
    },
    () => { // 13 wildflowers: stems, small leaves and blossoms of many colours
      const cols = ['#e8384f', '#f6c445', '#f8f4ec', '#a35bd6', '#ff7a2e', '#ff5fa2', '#f6f08a', '#5b7bf0'];
      for (let i = 0; i < 12; i++) { const x0 = S / 2 + R.r(-0.15, 0.15) * S, x1 = x0 + R.r(-0.35, 0.35) * S, y1 = S * R.r(0.08, 0.45); blade(ctx, x0, S, x1, y1, (x0 + x1) / 2, S * 0.6, 6, hsl(R.r(90, 110), 45, 28));
        for (let k = 0; k < 3; k++) leaf(ctx, x0 + (x1 - x0) * (0.3 + k * 0.15), S - (S - y1) * (0.3 + k * 0.15), R.r(-1.2, 1.2), S * 0.08, S * 0.035, hsl(100, 45, 24), hsl(95, 50, 34), { veins: 0 });
        const c = cols[Math.floor(R() * cols.length)]; const r = R.r(16, 30); ctx.fillStyle = c; for (let p = 0; p < 5; p++) { const a = p / 5 * Math.PI * 2; ctx.beginPath(); ctx.ellipse(x1 + Math.cos(a) * r * 0.55, y1 + Math.sin(a) * r * 0.55, r * 0.52, r * 0.3, a, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = R() < 0.5 ? '#ffd23a' : '#5a3a18'; ctx.beginPath(); ctx.arc(x1, y1, r * 0.22, 0, Math.PI * 2); ctx.fill(); }
    },
    () => { // 14 bamboo leaves: narrow lances in drooping fans
      for (let b = 0; b < 4; b++) { const x0 = S * (0.2 + b * 0.2), y0 = S * R.r(0.75, 1.0); ctx.strokeStyle = '#6b7a2a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(x0, y0 - S * 0.25); ctx.stroke();
        for (let k = 0; k < 6; k++) leaf(ctx, x0, y0 - S * 0.25, R.r(-1.3, 1.3), S * R.r(0.28, 0.4), S * R.r(0.05, 0.07), hsl(R.r(82, 98), R.r(42, 52), R.r(26, 32)), hsl(R.r(78, 90), R.r(48, 58), R.r(38, 46)), { veins: 0, sh: 0.25 }); }
    },
    () => { // 15 alocasia (elephant ear): arrow-shaped, pale radiating veins
      ctx.save(); ctx.translate(S / 2, S * 0.99); const L = S * 0.95, w = S * 0.44;
      ctx.beginPath(); ctx.moveTo(0, -L * 0.1); ctx.bezierCurveTo(w * 0.5, L * 0.02, w * 1.1, -L * 0.05, w * 0.95, -L * 0.35); ctx.bezierCurveTo(w * 0.8, -L * 0.62, w * 0.25, -L * 0.9, 0, -L); ctx.bezierCurveTo(-w * 0.25, -L * 0.9, -w * 0.8, -L * 0.62, -w * 0.95, -L * 0.35); ctx.bezierCurveTo(-w * 1.1, -L * 0.05, -w * 0.5, L * 0.02, 0, -L * 0.1); ctx.closePath();
      const g = ctx.createLinearGradient(-w, 0, w, -L); g.addColorStop(0, hsl(118, 42, 17)); g.addColorStop(1, hsl(108, 42, 28)); ctx.fillStyle = g; ctx.fill();
      ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(200,235,170,0.55)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, -L * 0.12); ctx.lineTo(0, -L * 0.98); ctx.stroke(); ctx.lineWidth = 2.5;
      for (let i = 0; i < 6; i++) { const t = 0.15 + i * 0.12; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -L * t); ctx.quadraticCurveTo(sd * w * 0.5, -L * (t + 0.04), sd * w * 1.0, -L * (t + 0.2)); ctx.stroke(); } }
      ctx.fillStyle = 'rgba(0,20,0,0.12)'; ctx.fillRect(0, -L, w * 1.2, L); ctx.restore(); ctx.restore();
    },    () => { // 16 koa: sprays of sickle-shaped grey-green phyllodes
      for (let b = 0; b < 3; b++) { const a = -0.55 + b * 0.55 + R.r(-0.1, 0.1), L = S * R.r(0.7, 0.9); ctx.strokeStyle = '#5a4a36'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.lineTo(S / 2 + Math.sin(a) * L, S - Math.cos(a) * L); ctx.stroke();
        for (let k = 0; k < 9; k++) { const t = 0.25 + 0.75 * k / 9, x = S / 2 + Math.sin(a) * L * t, y = S - Math.cos(a) * L * t, sd = k % 2 ? 1 : -1;
          sickle(ctx, x, y, a + sd * R.r(0.35, 0.8), S * R.r(0.22, 0.3), S * R.r(0.045, 0.06), sd * R.r(0.45, 0.6), hsl(R.r(68, 82), R.r(18, 26), R.r(23, 29)), hsl(R.r(70, 86), R.r(20, 28), R.r(35, 43))); } }
    },
    () => { // 17 ohia: twigs of small rounded grey-green leaves, red lehua pom-poms at the tips
      const tips = [];
      for (let b = 0; b < 5; b++) { const a = -0.7 + b * 0.35 + R.r(-0.08, 0.08), L = S * R.r(0.55, 0.72), x1 = S / 2 + Math.sin(a) * L, y1 = S - Math.cos(a) * L; ctx.strokeStyle = '#4b4038'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.quadraticCurveTo(S / 2 + Math.sin(a) * L * 0.3 + 18, S - Math.cos(a) * L * 0.5, x1, y1); ctx.stroke();
        for (let k = 0; k < 12; k++) { const t = 0.3 + 0.68 * k / 12, x = S / 2 + Math.sin(a) * L * t, y = S - Math.cos(a) * L * t; leaf(ctx, x, y, a + (k % 2 ? 1 : -1) * R.r(0.6, 1.3), S * R.r(0.09, 0.13), S * R.r(0.06, 0.08), hsl(R.r(88, 104), R.r(18, 26), R.r(20, 27)), hsl(R.r(84, 98), R.r(18, 28), R.r(32, 40)), { veins: 0, sh: 0.5 }); }
        if (b % 2 === 0) tips.push([x1, y1]); }
      for (const [x, y] of tips) pompom(ctx, x, y, S * R.r(0.075, 0.095));
    },
    () => { lance(ctx, hsl(112, 46, 20), hsl(100, 52, 34), 'rgba(215,245,170,0.5)', null); },                           // 18 ti, green
    () => { lance(ctx, hsl(342, 58, 17), hsl(326, 60, 30), 'rgba(255,140,170,0.55)', 'rgba(255,90,150,0.75)'); },        // 19 ti, red with pink margins
    () => { // 20 hibiscus foliage: glossy ovate leaves with toothed edges on a twig
      ctx.strokeStyle = '#4a4028'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(S / 2, S); ctx.quadraticCurveTo(S * 0.47, S * 0.5, S * 0.52, S * 0.1); ctx.stroke();
      for (let i = 0; i < 12; i++) { const t = 0.1 + 0.85 * i / 12, y = S - t * S * 0.86, x = S / 2 + Math.sin(t * 3) * 8, sd = i % 2 ? 1 : -1, len = S * R.r(0.24, 0.3), wid = S * R.r(0.17, 0.21);
        leaf(ctx, x, y, sd * R.r(0.6, 1.2), len, wid, hsl(R.r(112, 124), R.r(48, 58), R.r(13, 17)), hsl(R.r(104, 116), R.r(50, 60), R.r(24, 30)), { gloss: 0.22, veins: 5, sh: 0.32 }); }
    },
    () => { hibiscus(ctx, ['#7a0414', '#d8102a', '#ff4a4e'], '#5a0010', '#ffe08a'); },                                    // 21 hibiscus flower, red
    () => { hibiscus(ctx, ['#e8a000', '#ffd21f', '#fff07a'], '#9a1a20', '#fff4c0'); },                                    // 22 hibiscus flower, yellow with a red eye
    () => { // 23 strelitzia leaf: leathery blue-green paddle, pale midrib, no tears
      const L = S * 0.97, w = S * 0.36; ctx.save(); ctx.translate(S / 2, S * 0.995);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(w * 0.5, -L * 0.04, w, -L * 0.18, w, -L * 0.5); ctx.bezierCurveTo(w, -L * 0.82, w * 0.5, -L * 0.98, 0, -L); ctx.bezierCurveTo(-w * 0.5, -L * 0.98, -w, -L * 0.82, -w, -L * 0.5); ctx.bezierCurveTo(-w, -L * 0.18, -w * 0.5, -L * 0.04, 0, 0); ctx.closePath();
      const g = ctx.createLinearGradient(-w, 0, w, -L); g.addColorStop(0, hsl(158, 22, 20)); g.addColorStop(1, hsl(146, 24, 34)); ctx.fillStyle = g; ctx.fill(); ctx.save(); ctx.clip();
      ctx.fillStyle = 'rgba(0,15,10,0.16)'; ctx.fillRect(0, -L, w, L); ctx.strokeStyle = 'rgba(200,230,200,0.14)'; ctx.lineWidth = 1.5; for (let i = 0; i < 40; i++) { const y = -L * (0.06 + 0.9 * i / 40); for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.quadraticCurveTo(sd * w * 0.5, y - 10, sd * w * 1.05, y - 30); ctx.stroke(); } }
      ctx.strokeStyle = 'rgba(120,40,40,0.5)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-w, -L * 0.5); ctx.bezierCurveTo(-w, -L * 0.82, -w * 0.5, -L * 0.98, 0, -L); ctx.bezierCurveTo(w * 0.5, -L * 0.98, w, -L * 0.82, w, -L * 0.5); ctx.stroke();
      ctx.restore(); ctx.strokeStyle = '#d8dca0'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -L * 0.97); ctx.stroke(); ctx.restore();
    },
    () => { // 24 strelitzia flower, side view: a grey-green beak with a crest of orange sepals and blue tongues (stalk end at the bottom middle)
      ctx.save(); ctx.translate(S * 0.5, S * 0.9);
      ctx.strokeStyle = '#5f7a52'; ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(0, S * 0.12); ctx.quadraticCurveTo(0, -S * 0.05, S * 0.12, -S * 0.12); ctx.stroke();
      const crest = [[-0.25, 0.42, '#ff8a10'], [-0.05, 0.47, '#ff9a1c'], [0.18, 0.44, '#ffa828'], [0.38, 0.36, '#f07a08']];
      for (const [a, l, c] of crest) { ctx.save(); ctx.translate(S * 0.02, -S * 0.2); ctx.rotate(a - 0.25); ctx.beginPath(); ctx.moveTo(-10, 0); ctx.quadraticCurveTo(-S * 0.06, -S * l * 0.5, 0, -S * l); ctx.quadraticCurveTo(S * 0.05, -S * l * 0.5, 10, 0); ctx.closePath(); const g = ctx.createLinearGradient(0, 0, 0, -S * l); g.addColorStop(0, '#e05a00'); g.addColorStop(1, c); ctx.fillStyle = g; ctx.fill(); ctx.restore(); }
      for (const a of [-0.15, 0.25]) { ctx.save(); ctx.translate(S * 0.03, -S * 0.2); ctx.rotate(a - 0.3); ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-S * 0.03, -S * 0.22); ctx.lineTo(0, -S * 0.3); ctx.lineTo(S * 0.03, -S * 0.22); ctx.lineTo(6, 0); ctx.closePath(); ctx.fillStyle = '#2a3fd0'; ctx.fill(); ctx.strokeStyle = '#8fa0ff'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore(); }
      ctx.beginPath(); ctx.moveTo(S * 0.2, -S * 0.1); ctx.bezierCurveTo(S * 0.05, -S * 0.27, -S * 0.25, -S * 0.25, -S * 0.46, -S * 0.2); ctx.bezierCurveTo(-S * 0.25, -S * 0.15, S * 0.0, -S * 0.04, S * 0.2, -S * 0.1); ctx.closePath();
      const g = ctx.createLinearGradient(0, -S * 0.27, 0, -S * 0.05); g.addColorStop(0, '#8a3c6a'); g.addColorStop(0.35, '#5f7458'); g.addColorStop(1, '#3e5a40'); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(190,80,110,0.8)'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
    },
    () => { // 25 torch ginger: a waxy red torch, flared outer bracts round a tight cone with pale rims (stalk end at the bottom middle)
      ctx.save(); ctx.translate(S / 2, S * 0.97); ctx.fillStyle = '#4c6a2a'; ctx.fillRect(-7, -S * 0.3, 14, S * 0.3);
      for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.6; ctx.save(); ctx.translate(0, -S * 0.32); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(-S * 0.04, 0); ctx.quadraticCurveTo(-S * 0.1, -S * 0.22, 0, -S * 0.3); ctx.quadraticCurveTo(S * 0.1, -S * 0.22, S * 0.04, 0); ctx.closePath();
        const g = ctx.createLinearGradient(0, 0, 0, -S * 0.3); g.addColorStop(0, '#8a0820'); g.addColorStop(0.7, '#d8102e'); g.addColorStop(1, '#ff4a62'); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(255,120,130,0.6)'; ctx.lineWidth = 3; ctx.stroke(); ctx.restore(); }
      ctx.beginPath(); ctx.ellipse(0, -S * 0.5, S * 0.15, S * 0.21, 0, 0, Math.PI * 2); const gc = ctx.createRadialGradient(-S * 0.05, -S * 0.55, 0, 0, -S * 0.5, S * 0.22); gc.addColorStop(0, '#ff3a50'); gc.addColorStop(1, '#a0081e'); ctx.fillStyle = gc; ctx.fill();
      for (let r = 0; r < 6; r++) { const y = -S * (0.36 + r * 0.055), w = S * 0.15 * Math.sqrt(Math.max(0.05, 1 - Math.pow((y + S * 0.5) / (S * 0.21), 2))); for (let k = -2; k <= 2; k++) { const x = (k + (r % 2) * 0.5) * w * 0.55; if (Math.abs(x) > w * 0.9) continue;
        ctx.beginPath(); ctx.moveTo(x - w * 0.3, y); ctx.quadraticCurveTo(x, y - S * 0.1, x + w * 0.3, y); ctx.strokeStyle = 'rgba(255,170,180,0.75)'; ctx.lineWidth = 2.5; ctx.stroke(); } }
      ctx.restore();
    },
    () => { // 26 taro: huge heart-shaped matte leaf, veins radiating from where the stalk meets it (40% of its length up the tile)
      ctx.save(); ctx.translate(S / 2, S * 0.94); const L = S * 0.92, w = S * 0.46;
      ctx.beginPath(); ctx.moveTo(0, -L * 0.2); ctx.bezierCurveTo(w * 0.15, -L * 0.06, w * 0.5, L * 0.04, w * 0.8, -L * 0.07); ctx.bezierCurveTo(w * 1.08, -L * 0.2, w * 1.02, -L * 0.48, w * 0.66, -L * 0.7); ctx.bezierCurveTo(w * 0.38, -L * 0.86, w * 0.12, -L * 0.94, 0, -L);
      ctx.bezierCurveTo(-w * 0.12, -L * 0.94, -w * 0.38, -L * 0.86, -w * 0.66, -L * 0.7); ctx.bezierCurveTo(-w * 1.02, -L * 0.48, -w * 1.08, -L * 0.2, -w * 0.8, -L * 0.07); ctx.bezierCurveTo(-w * 0.5, L * 0.04, -w * 0.15, -L * 0.06, 0, -L * 0.2); ctx.closePath();
      const g = ctx.createLinearGradient(-w, 0, w, -L); g.addColorStop(0, hsl(122, 30, 22)); g.addColorStop(1, hsl(108, 34, 36)); ctx.fillStyle = g; ctx.fill(); ctx.save(); ctx.clip();
      const c = [0, -L * 0.3]; ctx.strokeStyle = 'rgba(215,240,190,0.6)'; ctx.lineWidth = 4.5;
      for (const [x, y] of [[0, -L], [w * 0.75, -L * 0.04], [-w * 0.75, -L * 0.04]]) { ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(x, y); ctx.stroke(); }
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(215,240,190,0.38)'; for (let i = 0; i < 5; i++) { const t = 0.38 + i * 0.12; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -L * t); ctx.quadraticCurveTo(sd * w * 0.45, -L * (t + 0.02), sd * w * 0.95, -L * (t + 0.12 - i * 0.03)); ctx.stroke(); } }
      ctx.fillStyle = 'rgba(0,25,10,0.12)'; ctx.fillRect(0, -L, w * 1.2, L * 1.1); ctx.fillStyle = 'rgba(120,60,110,0.55)'; ctx.beginPath(); ctx.arc(c[0], c[1], 9, 0, Math.PI * 2); ctx.fill(); ctx.restore(); ctx.restore();
    },
    () => { // 27 shampoo ginger: a red pine-cone of overlapping bracts (stalk end at the bottom middle)
      ctx.save(); ctx.translate(S / 2, S * 0.97); ctx.fillStyle = '#4c6a2a'; ctx.fillRect(-8, -S * 0.12, 16, S * 0.12);
      for (let r = 0; r < 10; r++) { const t = r / 9, y = -S * (0.16 + t * 0.7), w = S * 0.26 * Math.sin(Math.PI * (0.12 + 0.8 * t)) + 8; for (let k = -2; k <= 2; k++) { const x = (k + (r % 2) * 0.5) * w * 0.45; if (Math.abs(x) > w * 0.95) continue;
        ctx.beginPath(); ctx.ellipse(x, y, w * 0.3, S * 0.06, 0, 0, Math.PI); ctx.closePath(); const g = ctx.createLinearGradient(0, y, 0, y + S * 0.06); g.addColorStop(0, '#e8303a'); g.addColorStop(1, '#a00c1e'); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = '#6a0614'; ctx.lineWidth = 2; ctx.stroke(); } }
      ctx.restore();
    },
  ];
  tiles.forEach((draw, i) => { ctx.save(); ctx.translate((i % 4) * S, Math.floor(i / 4) * S); ctx.beginPath(); ctx.rect(4, 4, S - 8, S - 8); ctx.clip(); draw(); ctx.restore(); });
  // rows flipped (v up) and the leaf colour carried into the clear texels, so far mip levels do not grow dark outlines
  const W = S * 4, HH = S * AR, src = ctx.getImageData(0, 0, W, HH).data, out = new Uint8Array(W * HH * 4);
  for (let t = 0; t < tiles.length; t++) {
    const x0 = (t % 4) * S, y0 = Math.floor(t / 4) * S; let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y0 + S; y += 2) for (let x = x0; x < x0 + S; x += 2) { const k = (y * W + x) * 4; if (src[k + 3] > 200) { r += src[k]; g += src[k + 1]; b += src[k + 2]; n++; } }
    n = Math.max(n, 1); r /= n; g /= n; b /= n;
    for (let y = y0; y < y0 + S; y++) for (let x = x0; x < x0 + S; x++) { const k = (y * W + x) * 4, o = ((HH - 1 - y) * W + x) * 4; const a = src[k + 3]; if (a > 8) { out[o] = Math.round(src[k] * 255 / a); out[o + 1] = Math.round(src[k + 1] * 255 / a); out[o + 2] = Math.round(src[k + 2] * 255 / a); } else { out[o] = r; out[o + 1] = g; out[o + 2] = b; } out[o + 3] = a; }
  }
  return dataTex(out, W, HH, true);
}
function heightToNormal(h, w, hh, strength, stripW) {
  const n = new Uint8Array(w * hh * 4);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const s0 = stripW ? Math.floor(x / stripW) * stripW : 0, sw = stripW || w;
    const xl = s0 + ((x - s0 - 1 + sw) % sw), xr = s0 + ((x - s0 + 1) % sw), yd = (y - 1 + hh) % hh, yu = (y + 1) % hh;
    const dx = (h[y * w + xr] - h[y * w + xl]) * strength, dy = (h[yu * w + x] - h[yd * w + x]) * strength;
    const l = Math.hypot(dx, dy, 1); const k = (y * w + x) * 4;
    n[k] = (-dx / l * 0.5 + 0.5) * 255; n[k + 1] = (-dy / l * 0.5 + 0.5) * 255; n[k + 2] = (1 / l * 0.5 + 0.5) * 255; n[k + 3] = 255;
  }
  return n;
}
function barkAtlas() {
  const SW = 128, W = SW * 8, H = 1024; const col = new Uint8Array(W * H * 4), hgt = new Float32Array(W * H);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const strips = [
    (u, v) => { const n = pfbm(u * 4, v * 8, 4, 8, 3, 11); const r = 1 - Math.abs(pn(u * 9 + n * 1.2, v * 2.5, 9, 3, 12) * 2 - 1); const hh = Math.pow(r, 1.6) * 0.7 + n * 0.3; const li = pn(u * 12, v * 36, 12, 36, 13) > 0.72 ? 0.25 : 0; return [mix(mix([0.07, 0.055, 0.04], [0.4, 0.34, 0.28], hh), [0.42, 0.48, 0.32], li), hh]; },
    (u, v) => { const n = pfbm(u * 3, v * 12, 3, 12, 3, 21); const li = sstep(0.55, 0.68, pfbm(u * 8, v * 32, 8, 32, 2, 22)); const len = sstep(0.7, 0.9, pn(u * 10, v * 150, 10, 150, 23)) * 0.2; const hh = n * 0.6 + li * 0.25 - len; let c = mix([0.26, 0.21, 0.15], [0.5, 0.42, 0.32], n); c = mix(c, pn(u * 5, v * 20, 5, 20, 24) > 0.5 ? [0.55, 0.55, 0.45] : [0.32, 0.4, 0.22], li * 0.5); return [mix(c, [0.15, 0.13, 0.1], len), hh]; },
    (u, v) => { const n = pn(u * 4, v * 28, 4, 28, 31); const ring = (v * 26 + n * 0.35) % 1; const rh = sstep(0, 0.18, ring) * sstep(1, 0.7, ring); const fib = pn(u * 26, v * 6, 26, 6, 32); const hh = rh * 0.7 + fib * 0.3; return [mix([0.14, 0.12, 0.1], [0.5, 0.46, 0.4], hh * (0.8 + 0.4 * pfbm(u * 2, v * 6, 2, 6, 2, 33))), hh]; },
    (u, v) => { const fib = pn(u * 34, v * 5, 34, 5, 41) * 0.6 + pn(u * 70, v * 9, 70, 9, 42) * 0.4; const cu = (u * 5 + Math.floor(v * 14) * 0.5) % 1, cvv = (v * 14) % 1; const sc = sstep(0.32, 0.18, Math.hypot(cu - 0.5, (cvv - 0.5) * 0.8)); const hh = fib * 0.7 - sc * 0.4 + 0.3; return [mix(mix([0.08, 0.06, 0.04], [0.3, 0.22, 0.14], fib), [0.36, 0.3, 0.2], sc), hh]; },
    (u, v) => { const st = pn(u * 22, v * 2, 22, 2, 51); const bl = sstep(0.58, 0.7, pfbm(u * 3, v * 8, 3, 8, 3, 52)); const hh = st * 0.5 + bl * 0.2; return [mix(mix([0.22, 0.36, 0.12], [0.48, 0.6, 0.26], st), [0.42, 0.32, 0.18], bl), hh]; },
    (u, v) => { const node = (v * 5) % 1; const nd = sstep(0.04, 0, node) + sstep(0.96, 1, node); const st = pn(u * 40, v * 3, 40, 3, 61); const ye = pfbm(u * 2, v * 4, 2, 4, 2, 62); const hh = nd * 0.8 + st * 0.15; return [mix(mix([0.28, 0.42, 0.1], [0.62, 0.6, 0.22], ye * 0.6), [0.32, 0.3, 0.14], nd), hh]; },
    (u, v) => { const n = pfbm(u * 3, v * 6, 3, 6, 3, 71); const c = 1 - Math.abs(pn(u * 6 + n * 2, v * 4 + n * 2, 6, 4, 72) * 2 - 1); const gap = sstep(0.82, 0.95, c); const hh = (1 - gap) * (0.6 + n * 0.4); return [mix(mix([0.5, 0.26, 0.15], [0.42, 0.38, 0.34], n * 0.8), [0.08, 0.05, 0.04], gap), hh]; },
    (u, v) => { const g = pn(u * 3, v * 50, 3, 50, 81) * 0.6 + pn(u * 8, v * 90, 8, 90, 82) * 0.4; return [mix([0.5, 0.36, 0.22], [0.75, 0.6, 0.42], g), g * 0.4]; },
  ];
  for (let s = 0; s < 8; s++) for (let y = 0; y < H; y++) for (let x = 0; x < SW; x++) {
    const [c0, hh] = strips[s](x / SW, y / H); const dk = [0.3, 0.26, 0.3, 0.4, 0.5, 0.55, 0.32, 0.4][s]; const c = [c0[0] * dk * 1.1, c0[1] * dk * 0.97, c0[2] * dk * 0.8]; const X = s * SW + x, k = (y * W + X) * 4;
    col[k] = Math.min(255, Math.pow(c[0], 1 / 2.2) * 255); col[k + 1] = Math.min(255, Math.pow(c[1], 1 / 2.2) * 255); col[k + 2] = Math.min(255, Math.pow(c[2], 1 / 2.2) * 255); col[k + 3] = 255; hgt[y * W + X] = hh;
  }
  return { bark: dataTex(col, W, H, true), barkN: dataTex(heightToNormal(hgt, W, H, 3.5, SW), W, H, false) };
}
function rockTexture() {
  const S = 256, col = new Uint8Array(S * S * 4), hgt = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S; const n = pfbm(u * 6, v * 6, 6, 6, 4, 91); const cr = 1 - Math.abs(pn(u * 5 + n, v * 5 + n, 5, 5, 92) * 2 - 1); const crack = sstep(0.9, 0.98, cr); const sp = h01(x, y, 93) > 0.93 ? 0.12 : 0;
    const l = (0.32 + 0.3 * n + sp) * (1 - crack * 0.6) * 0.4; const k = (y * S + x) * 4;
    col[k] = Math.pow(l * 1.08, 1 / 2.2) * 255; col[k + 1] = Math.pow(l, 1 / 2.2) * 255; col[k + 2] = Math.pow(l * 0.85, 1 / 2.2) * 255; col[k + 3] = 255; hgt[y * S + x] = n - crack * 0.5;
  }
  return { rock: dataTex(col, S, S, true), rockN: dataTex(heightToNormal(hgt, S, S, 5, 0), S, S, false) };
}

// ---------------------------------------------------------------- geometry builder: one per material, wind data baked per vertex
class Part {
  constructor(kind) { this.kind = kind; this.p = []; this.n = []; this.u = []; this.c = []; this.w = []; this.b = []; this.i = []; }
  get count() { return this.p.length / 3; }
  v(p, n, u, v, c, fl = 0, ph = 0, bend = 0) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(u, v); if (typeof c === 'number') this.c.push(c, c, c); else this.c.push(c[0], c[1], c[2]); this.w.push(fl, ph); this.b.push(bend); return this.count - 1; }
  face(a, b, c) { // winding set from the vertex normals, so FrontSide always faces out
    const P = this.p, N = this.n; const ax = P[b * 3] - P[a * 3], ay = P[b * 3 + 1] - P[a * 3 + 1], az = P[b * 3 + 2] - P[a * 3 + 2], bx = P[c * 3] - P[a * 3], by = P[c * 3 + 1] - P[a * 3 + 1], bz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const d = nx * (N[a * 3] + N[b * 3] + N[c * 3]) + ny * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + nz * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
    if (d >= 0) this.i.push(a, b, c); else this.i.push(a, c, b);
  }
  quad(a, b, c, d) { this.face(a, b, c); this.face(a, c, d); }
  geometry(H, stiff) {
    const n = this.count; if (!n) return null; const wind = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { const y = this.p[k * 3 + 1]; wind[k * 3] = stiff * H * Math.pow(clamp(y / H, 0, 1.3), 1.8) + this.b[k]; wind[k * 3 + 1] = this.w[k * 2]; wind[k * 3 + 2] = this.w[k * 2 + 1]; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aWind', new THREE.BufferAttribute(wind, 3)); g.setIndex(this.i); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}
// a generalised cylinder along a polyline (parallel-transport frames), bark UVs keep square texels
function tube(m, pts, radii, segs, strip, o = {}) {
  if (pts.length < 2) return;
  let L = 0, rAvg = 0; const lens = [0]; for (let i = 1; i < pts.length; i++) { L += pts[i].distanceTo(pts[i - 1]); lens.push(L); } for (const r of radii) rAvg += r / radii.length;
  const vs = (o.vScale ?? 1) / (8 * 2 * Math.PI * Math.max(rAvg, 0.02));
  // thick trunks wrap the strip several times around, so texels stay small up close
  const wraps = Math.max(1, Math.min(4, Math.round(2 * Math.PI * rAvg / 1.4))); const per = Math.max(3, Math.round(segs / wraps)); segs = per * wraps;
  let N = null; const rings = [];
  for (let i = 0; i < pts.length; i++) {
    const t = V().subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
    N = N ? N.sub(t.clone().multiplyScalar(N.dot(t))).normalize() : perp(t); const Bv = V().crossVectors(t, N);
    const ring = []; const tint = typeof o.tint === 'function' ? o.tint(i / (pts.length - 1)) : (o.tint ?? 1);
    for (let w = 0; w < wraps; w++) for (let jj = 0; jj <= per; jj++) { const j = w * per + jj; const a = j / segs * Math.PI * 2; const d = N.clone().multiplyScalar(Math.cos(a)).addScaledVector(Bv, Math.sin(a)); const p = pts[i].clone().addScaledVector(d, radii[i]);
      let c = tint; if (o.moss) { const mo = sstep(0.2, 0.8, d.y) * o.moss; const tc = typeof tint === 'number' ? [tint, tint, tint] : tint; c = [tc[0] * (1 - mo * 0.45), tc[1] * (1 - mo * 0.05), tc[2] * (1 - mo * 0.6)]; }
      ring.push(m.v(p, d, stripU(strip, jj / per), lens[i] * vs * wraps + (o.v0 ?? 0), c, 0, 0, o.flex ? o.flex * Math.pow(lens[i] / L, 2) : 0)); }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let w = 0; w < wraps; w++) for (let jj = 0; jj < per; jj++) { const j = w * (per + 1) + jj; m.quad(rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]); }
  if (o.cap) { for (const [ri, sgn] of [[0, -1], [rings.length - 1, 1]]) { const t = V().subVectors(pts[Math.min(ri + 1, pts.length - 1)], pts[Math.max(ri - 1, 0)]).normalize().multiplyScalar(sgn); const c = m.v(pts[ri], t, stripU(B.wood, 0.5), 0.5, o.capTint ?? [1.1, 1, 0.85]); const ring = []; for (let j = 0; j < rings[ri].length; j++) { const a = j / (rings[ri].length - 1) * Math.PI * 2; ring.push(m.v(V(m.p[rings[ri][j] * 3], m.p[rings[ri][j] * 3 + 1], m.p[rings[ri][j] * 3 + 2]), t, stripU(B.wood, 0.5 + 0.45 * Math.cos(a)), 0.5 + 0.06 * Math.sin(a), o.capTint ?? [1.1, 1, 0.85])); } for (let j = 0; j < ring.length - 1; j++) m.face(c, ring[j], ring[j + 1]); } }
}
// a leaf card: a strip bent by gravity, optionally V-folded along its midrib; normals lean out from the crown so the canopy shades like one volume
function card(m, o, dir, side, len, wid, tile, q = {}) {
  const segs = q.segs ?? 2, droop = q.droop ?? 0, fold = q.fold ?? 0, cols = fold ? 3 : 2, U = tileUV(tile);
  const d0 = dir.clone().normalize(), sd = side.clone().normalize(); let nC = V().crossVectors(sd, d0).normalize(); if (nC.y < 0) nC.negate();
  const ph = q.phase ?? 0, fl = q.flutter ?? 0.04, flex = q.flex ?? 0.1, tint = q.tint ?? [1, 1, 1];
  const base = m.count;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; const c = o.clone().addScaledVector(d0, len * t); c.y -= droop * len * t * t;
    for (let k = 0; k < cols; k++) {
      const s = cols === 3 ? k / 2 : k; const p = c.clone().addScaledVector(sd, (s - 0.5) * wid);
      if (cols === 3 && k === 1) p.addScaledVector(nC, fold * wid);
      let n = nC.clone(); let ao = (q.ao0 ?? 0.7) + ((q.ao1 ?? 1) - (q.ao0 ?? 0.7)) * t;
      if (q.crown) { const cr = q.crown; const e = V((p.x - cr.c.x) / cr.r.x, (p.y - cr.c.y) / cr.r.y, (p.z - cr.c.z) / cr.r.z); const el = e.length(); n.lerp(V(e.x / cr.r.x, e.y / cr.r.y, e.z / cr.r.z).normalize(), q.out ?? 0.7).normalize();
        if (q.aoCrown !== false) ao *= clamp(0.28 + 0.72 * Math.pow(Math.min(el, 1.15), 1.4) + 0.12 * e.y / Math.max(el, 0.01), 0.22, 1.12); }
      m.v(p, n, U.u0 + s * U.tw, U.v0 + t * U.th, [ao * tint[0], ao * tint[1], ao * tint[2]], fl * t, ph, flex * len * t * t);
    }
  }
  for (let i = 0; i < segs; i++) for (let k = 0; k < cols - 1; k++) { const a = base + i * cols + k; m.i.push(a, a + 1, a + cols + 1, a, a + cols + 1, a + cols); }
}
// a clump of leaf cards filling a ball around c (broadleaf crowns)
function clump(m, R, c, rad, n, size, tile, crown, q = {}) {
  for (let k = 0; k < n; k++) {
    const off = inSphere(R).multiplyScalar(rad * 0.8); off.y *= q.flat ?? 0.75; const p = c.clone().add(off);
    const out = V((p.x - crown.c.x) / crown.r.x, (p.y - crown.c.y) / crown.r.y * 0.6, (p.z - crown.c.z) / crown.r.z).normalize();
    const dir = V(R() - 0.5, R() * 0.8 - 0.3, R() - 0.5).normalize().lerp(out, 0.5).normalize();
    const side = perp(dir).applyAxisAngle(dir, R() * Math.PI);
    const s = size * R.r(0.8, 1.15);
    card(m, p.clone().addScaledVector(dir, -s * 0.45), dir, side, s, s, tile, { segs: q.segs ?? 1, droop: q.droop ?? 0.08, crown, out: 0.75, ao0: 0.8, ao1: 1, flutter: 0.035 * s, phase: R(), flex: 0.03, tint: q.tint });
  }
}
// recursive branches: returns the tips and every branch segment (for roots and clumps)
function grow(m, R, start, dir, len, rad, depth, P, out, minRad) {
  const n = Math.max(2, Math.round(len / (P.step ?? 1.0))); const pts = [start.clone()], radii = [rad]; let d = dir.clone(), p = start.clone();
  for (let i = 1; i <= n; i++) { d.add(V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(P.gnarl ?? 0.3)).addScaledVector(UP, P.up ?? 0.1).normalize(); p = p.clone().addScaledVector(d, len / n); pts.push(p); radii.push(rad * (1 - 0.45 * i / n)); }
  if (rad >= minRad) tube(m, pts, radii, rad > 0.25 ? 8 : rad > 0.08 ? 5 : 3, P.strip, { tint: P.tint });
  out.segs.push({ pts, rad, depth });
  if (depth >= P.depth) { out.tips.push({ p, d, depth }); return; }
  const k = P.kids ?? 3;
  for (let c = 0; c < k; c++) {
    const t = c === k - 1 ? 1 : R.r(0.35, 0.9); const i = Math.min(pts.length - 1, Math.round(t * n)); const ax = perp(d).applyAxisAngle(d, R() * Math.PI * 2);
    const cd = d.clone().applyAxisAngle(ax, (c === k - 1 ? 0.25 : 1) * (P.angle ?? 0.7) * R.r(0.7, 1.2));
    grow(m, R, pts[i], cd, len * (P.decay ?? 0.65) * R.r(0.8, 1.1), radii[i] * (P.radDecay ?? 0.6), depth + 1, P, out, minRad);
  }
}
function fanLeaf(m, c, dir, rad, crown, q) {  // palmate fan, pleated
  const side = perp(dir), nrm = V().crossVectors(side, dir).normalize(), U = tileUV(T.fan); const K = q.k ?? 12; const ph = q.phase ?? 0;
  const vc = m.v(c, nrm.clone().lerp(V().subVectors(c, crown.c).normalize(), 0.5).normalize(), U.u0 + 0.5 * U.tw, U.v0 + 0.04 * U.th, q.ao ?? 1, 0, ph);
  const rings = [[], []];
  for (let r = 0; r < 2; r++) for (let k = 0; k <= K; k++) {
    const f = r ? 1 : 0.5, th = (k / K - 0.5) * Math.PI * 0.98, phi = th * 1.15; const p = c.clone().addScaledVector(dir, Math.cos(phi) * rad * f).addScaledVector(side, Math.sin(phi) * rad * f);
    p.addScaledVector(nrm, (k % 2 ? 0.07 : -0.07) * rad * f); p.y -= rad * 0.22 * f * f * (q.droop ?? 1);
    const n = nrm.clone().lerp(V().subVectors(p, crown.c).normalize(), 0.5).normalize(); const ao = (q.ao ?? 1) * (0.75 + 0.25 * f);
    rings[r].push(m.v(p, n, U.u0 + (0.5 + 0.46 * f * Math.sin(th)) * U.tw, U.v0 + (0.04 + 0.92 * f * Math.cos(th)) * U.th, q.tint ? [ao * q.tint[0], ao * q.tint[1], ao * q.tint[2]] : ao, 0.05 * rad * f, ph, 0.12 * rad * f));
  }
  for (let k = 0; k < K; k++) { m.i.push(vc, rings[0][k], rings[0][k + 1]); m.i.push(rings[0][k], rings[1][k], rings[1][k + 1], rings[0][k], rings[1][k + 1], rings[0][k + 1]); }
}
function addGeo(m, g, tintFn, uvFn) {  // copy a BufferGeometry (rocks) into a part
  const P = g.attributes.position, N = g.attributes.normal, base = m.count;
  for (let k = 0; k < P.count; k++) { const p = V(P.getX(k), P.getY(k), P.getZ(k)), n = V(N.getX(k), N.getY(k), N.getZ(k)); const uv = uvFn(p, n); m.v(p, n, uv[0], uv[1], tintFn(p, n)); }
  if (g.index) { const I = g.index.array; for (let k = 0; k < I.length; k += 3) m.i.push(base + I[k], base + I[k + 1], base + I[k + 2]); } else for (let k = 0; k < P.count; k++) m.i.push(base + k);
}
function rockGeo(R, rad, detail, flat, seed) {
  let g = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g);
  const P = g.attributes.position;
  for (let k = 0; k < P.count; k++) { const p = V(P.getX(k), P.getY(k), P.getZ(k)); const n = vnoise(p.x * 1.6 + seed, p.z * 1.6 + p.y * 1.3, seed) * 0.5 + vnoise(p.x * 3.7, p.y * 3.7 + p.z * 2.1 + seed, seed + 1) * 0.25 + vnoise(p.x * 8, p.y * 8 + p.z * 7, seed + 2) * 0.1;
    const facet = 1 + 0.18 * Math.sign(Math.sin(p.x * 3 + seed) * Math.cos(p.z * 3.3 - seed)) * Math.abs(Math.sin(p.y * 4)); p.multiplyScalar(rad * (0.72 + n * 0.55) * (0.94 + 0.06 * facet)); p.y *= flat; if (p.y < -rad * 0.25 * flat) p.y = -rad * 0.25 * flat + (p.y + rad * 0.25 * flat) * 0.15; P.setXYZ(k, p.x, p.y, p.z); }
  g.computeVertexNormals(); return g;
}
const triUV = (s) => (p, n) => { const a = Math.abs(n.x), b = Math.abs(n.y), c = Math.abs(n.z); return a > b && a > c ? [p.z * s, p.y * s] : b > c ? [p.x * s, p.z * s] : [p.x * s, p.y * s]; };

// ---------------------------------------------------------------- the species
// each builder gets (d detail 1 near | 0.35 mid, R seeded random) and fills parts; returns { H, R (crown radius), trunk (collider radius) }
const BUILD = {
  coconutPalm(d, R, P) {
    const H = R.r(9, 11.5), lean = R.r(0.55, 1.0), n = 12, pts = [], radii = [];
    for (let i = 0; i < n; i++) { const t = i / (n - 1); pts.push(V(H * 0.3 * lean * (t - 0.42 * t * t), H * t * (1 - 0.05 * lean), 0.25 * Math.sin(t * 2.5) * lean)); radii.push(0.15 + 0.13 * Math.exp(-t * 14) - 0.03 * t); }
    tube(P.bark, pts, radii, d > 0.5 ? 9 : 5, B.palm, { tint: (t) => 0.8 + 0.25 * t });
    const top = pts[n - 1], crown = { c: top.clone().add(V(0, 0.4, 0)), r: V(4, 2, 4) }; const N = d > 0.5 ? 17 : 9;
    for (let i = 0; i < N; i++) { const age = i / (N - 1); const az = i * 2.39996 + R.r(-0.2, 0.2), el = 1.05 - age * 1.35 + R.r(-0.12, 0.12); const dir = dirAE(az, el);
      card(P.leaf, top.clone().addScaledVector(dir, 0.2), dir, V().crossVectors(dir, UP).normalize(), R.r(3.8, 4.8) * (1 - 0.2 * (1 - age)), d > 0.5 ? 1.6 : 1.85, T.pinnate, { segs: d > 0.5 ? 6 : 3, droop: 0.28 + age * 0.4, fold: 0.2, crown, out: 0.45, ao0: 0.5, ao1: 1, flutter: 0.07, flex: 0.09, phase: R(), aoCrown: false, tint: [1, 1, 1].map((x, j) => x * (0.85 + 0.15 * age) * (j === 2 ? 0.9 : 1)) }); }
    if (d > 0.5) {
      for (let i = 0; i < 2; i++) { const dir = dirAE(R() * 6.28, -1.2); card(P.leaf, top.clone(), dir, V().crossVectors(dir, UP).normalize(), 3.2, 1.0, T.pinnate, { segs: 3, droop: 0.1, fold: 0.1, ao0: 0.45, ao1: 0.8, tint: [1.0, 0.6, 0.28], flutter: 0.03, phase: R() }); }
      const ico = new THREE.IcosahedronGeometry(0.15, 1); for (let i = 0; i < 6; i++) { const a = i * 1.1; const c = top.clone().add(V(Math.cos(a) * 0.28, -0.35 - (i % 2) * 0.15, Math.sin(a) * 0.28)); const g = ico.clone().translate(c.x, c.y, c.z); addGeo(P.bark, g, () => [0.65, 0.55, 0.25], (p) => [stripU(B.stem, 0.5 + 0.4 * Math.sin(p.x * 9)), p.y]); }
    }
    return { H: H + 2, R: 5, trunk: 0.25, axis: pts[6] };            // axis: a point on the leaning trunk (its collider runs base -> axis)
  },
  fanPalm(d, R, P) {
    const H = R.r(6, 8.5), n = 9, pts = [], radii = []; for (let i = 0; i < n; i++) { const t = i / (n - 1); pts.push(V(0.3 * Math.sin(t * 2), H * t, 0.2 * t * t)); radii.push(0.22 - 0.04 * t + 0.1 * Math.exp(-t * 10)); }
    tube(P.bark, pts, radii, d > 0.5 ? 9 : 5, B.palm, { tint: 0.85 });
    const top = pts[n - 1], crown = { c: top.clone().add(V(0, 0.8, 0)), r: V(3, 2, 3) }; const N = d > 0.5 ? 22 : 11;
    for (let i = 0; i < N; i++) { const age = i / (N - 1); const az = i * 2.39996, el = 1.25 - age * 1.6 + R.r(-0.1, 0.1); const dir = dirAE(az, el); const pl = R.r(1.0, 1.5); const end = top.clone().addScaledVector(dir, pl); end.y -= 0.1 * pl;
      if (d > 0.5) tube(P.bark, [top.clone(), top.clone().addScaledVector(dir, pl * 0.5), end], [0.035, 0.03, 0.02], 3, B.stem, { tint: 0.8 });
      const ld = dir.clone(); ld.y = ld.y * 0.5 + 0.25; ld.normalize(); fanLeaf(P.leaf, end, ld, R.r(1.3, 1.6), crown, { k: d > 0.5 ? 14 : 8, phase: R(), ao: 0.7 + 0.3 * (1 - Math.abs(age - 0.4)) }); }
    if (d > 0.5) for (let i = 0; i < 6; i++) { const az = i * 1.05 + R(); fanLeaf(P.leaf, top.clone().add(V(Math.cos(az) * 0.3, -0.6 - R() * 0.8, Math.sin(az) * 0.3)), dirAE(az, -1.35), 1.2, crown, { k: 8, droop: 0.3, ao: 0.55, tint: [1.05, 0.62, 0.3] }); }
    return { H: H + 2.5, R: 3, trunk: 0.3 };
  },
  banana(d, R, P) {
    const stems = d > 0.5 ? 3 : 2; let H = 0;
    for (let s = 0; s < stems; s++) { const off = s ? V(Math.cos(s * 2.3) * 0.55, 0, Math.sin(s * 2.3) * 0.55) : V(); const h = s ? R.r(1.4, 2.2) : R.r(2.6, 3.2); H = Math.max(H, h);
      tube(P.bark, [off.clone(), off.clone().add(V(0.05, h * 0.5, 0)), off.clone().add(V(0.08, h, 0.03))], [0.14, 0.11, 0.085], d > 0.5 ? 7 : 4, B.stem, { tint: 0.9 });
      const top = off.clone().add(V(0.08, h, 0.03)), crown = { c: top.clone(), r: V(2, 1.5, 2) }; const N = Math.round((d > 0.5 ? 9 : 5) * (s ? 0.6 : 1));
      for (let i = 0; i < N; i++) { const age = i / Math.max(1, N - 1); const az = i * 2.39996 + s, el = 1.35 - age * 1.0; const dir = dirAE(az, el); const L = (s ? 1.4 : 2.3) * R.r(0.85, 1.1);
        card(P.leaf, top.clone().addScaledVector(dir, 0.35), dir, V().crossVectors(dir, UP).normalize(), L, L * 0.34, T.banana, { segs: d > 0.5 ? 5 : 3, droop: 0.35 + age * 0.45, fold: 0.1, crown, out: 0.35, ao0: 0.55, ao1: 1, flutter: 0.06, flex: 0.1, phase: R(), aoCrown: false }); }
      if (d > 0.5 && !s) for (let i = 0; i < 2; i++) { const dir = dirAE(R() * 6.28, -1.3); card(P.leaf, top.clone().add(V(0, -0.3, 0)), dir, V().crossVectors(dir, UP).normalize(), 1.6, 0.45, T.banana, { segs: 2, droop: 0.05, fold: 0.15, ao0: 0.5, ao1: 0.8, tint: [0.95, 0.62, 0.3], phase: R() }); }
    }
    return { H: H + 1.5, R: 2.5, trunk: 0.15 };
  },
  treeFern(d, R, P) {
    const H = R.r(3, 4.8), pts = [V(), V(0.15, H * 0.5, 0.05), V(0.1, H, 0.2)]; tube(P.bark, pts, [0.17, 0.13, 0.12], d > 0.5 ? 7 : 4, B.fernTrunk, { tint: 0.9 });
    const top = pts[2], crown = { c: top.clone(), r: V(2.5, 1.2, 2.5) }; const N = d > 0.5 ? 15 : 8;
    for (let i = 0; i < N; i++) { const age = i / (N - 1); const dir = dirAE(i * 2.39996, 0.95 - age * 1.15 + R.r(-0.1, 0.1)); const L = R.r(2.3, 2.9);
      card(P.leaf, top.clone(), dir, V().crossVectors(dir, UP).normalize(), L, L * 0.38, T.fern, { segs: d > 0.5 ? 5 : 3, droop: 0.32 + age * 0.3, fold: 0.08, crown, out: 0.4, ao0: 0.45, ao1: 1, flutter: 0.05, flex: 0.1, phase: R(), aoCrown: false }); }
    return { H: H + 1, R: 2.8, trunk: 0.15 };
  },
  monstera(d, R, P) { return aroid(d, R, P, T.monstera, 0.75, 1.3, -0.25); },
  alocasia(d, R, P) { return aroid(d, R, P, T.alocasia, 0.95, 1.6, -0.55); },
  heliconia(d, R, P) {
    const N = d > 0.5 ? 8 : 5; const crown = { c: V(0, 1.2, 0), r: V(1, 1.2, 1) };
    for (let s = 0; s < N; s++) { const a = s * 2.39996, r = R.r(0.05, 0.4); const b = V(Math.cos(a) * r, 0, Math.sin(a) * r), h = R.r(1.4, 2.3), lean = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.25); const top = b.clone().add(V(0, h, 0)).add(lean);
      if (d > 0.5) tube(P.bark, [b, b.clone().lerp(top, 0.5), top], [0.025, 0.02, 0.015], 3, B.stem, { tint: 0.85 });
      if (s % 3 === 0) { const dir = V(Math.cos(a) * 0.25, -1, Math.sin(a) * 0.25).normalize(); card(P.leaf, top.clone(), dir, V(-Math.sin(a), 0, Math.cos(a)), 0.6, 0.3, T.heliconia, { segs: 2, ao0: 1, ao1: 1, flutter: 0.01, phase: R() }); }
      for (let k = 0; k < 2; k++) { const dir = dirAE(a + (k ? 2.6 : -0.4) + R.r(-0.3, 0.3), R.r(0.9, 1.25)); const L = R.r(0.9, 1.3); card(P.leaf, b.clone().lerp(top, 0.55 + k * 0.25), dir, V().crossVectors(dir, UP).normalize(), L, L * 0.32, T.banana, { segs: 3, droop: 0.25, fold: 0.1, crown, out: 0.4, ao0: 0.5, ao1: 1, flutter: 0.04, flex: 0.1, phase: R() }); }
    }
    return { H: 2.6, R: 1, trunk: 0 };
  },
  beachGrass(d, R, P) { tuft(P.leaf, R, T.beachGrass, d > 0.5 ? 6 : 3, 0.85, 0.9, 0.45); return { H: 0.9, R: 0.6, trunk: 0 }; },
  grass(d, R, P) { tuft(P.leaf, R, T.grass, d > 0.5 ? 5 : 3, 0.55, 0.75, 0.3); return { H: 0.6, R: 0.5, trunk: 0 }; },
  flowers(d, R, P) { tuft(P.leaf, R, T.flowers, d > 0.5 ? 5 : 3, 0.55, 0.6, 0.3, 1.1); return { H: 0.6, R: 0.4, trunk: 0 }; },
  fern(d, R, P) {
    const N = d > 0.5 ? 11 : 6, crown = { c: V(0, -0.3, 0), r: V(1.2, 1, 1.2) };
    for (let i = 0; i < N; i++) { const dir = dirAE(i * 2.39996, R.r(0.45, 1.05)); const L = R.r(0.8, 1.15); card(P.leaf, V(0, -0.02, 0), dir, V().crossVectors(dir, UP).normalize(), L, L * 0.42, T.fern, { segs: d > 0.5 ? 3 : 2, droop: 0.45, fold: 0.06, crown, out: 0.5, ao0: 0.35, ao1: 1.05, flutter: 0.04, flex: 0.15, phase: R(), aoCrown: false }); }
    return { H: 0.9, R: 1, trunk: 0 };
  },
  pandanus(d, R, P) {
    const H = R.r(4.5, 6), lean = V(R.r(-0.6, 0.6), 0, R.r(-0.6, 0.6)); const base = V(0, 1.1, 0), top = V(lean.x, H, lean.z);
    tube(P.bark, [base, base.clone().lerp(top, 0.5).add(V(0.1, 0, 0)), top], [0.14, 0.12, 0.1], d > 0.5 ? 7 : 4, B.palm, { tint: 0.75 });
    const roots = d > 0.5 ? 6 : 3; for (let i = 0; i < roots; i++) { const a = i / roots * 6.28 + R(); const s = base.clone().lerp(top, R.r(0.05, 0.3)); const e = V(Math.cos(a) * R.r(0.7, 1.1), -0.1, Math.sin(a) * R.r(0.7, 1.1)); tube(P.bark, [s, s.clone().lerp(e, 0.5).add(V(0, 0.15, 0)), e], [0.05, 0.045, 0.04], 4, B.fernTrunk, { tint: 0.9 }); }
    const crown = { c: top.clone().add(V(0, 0.8, 0)), r: V(2.5, 1.5, 2.5) };
    for (let b = 0; b < 3; b++) { const a = b * 2.1 + R(); const e = top.clone().add(V(Math.cos(a) * 1.1, R.r(0.6, 1.2), Math.sin(a) * 1.1)); tube(P.bark, [top, top.clone().lerp(e, 0.5).add(V(0, 0.2, 0)), e], [0.09, 0.07, 0.05], d > 0.5 ? 5 : 3, B.palm, { tint: 0.75 });
      const N = d > 0.5 ? 18 : 8; for (let i = 0; i < N; i++) { const dir = dirAE(i * 2.39996, 1.25 - (i / N) * 1.8); card(P.leaf, e.clone(), dir, V().crossVectors(dir, UP).normalize(), R.r(1.3, 1.7), 0.3, T.strap, { segs: d > 0.5 ? 4 : 2, droop: 0.5, fold: 0.04, crown, out: 0.4, ao0: 0.5, ao1: 1, flutter: 0.04, flex: 0.1, phase: R() }); } }
    return { H: H + 2, R: 3, trunk: 0.15, axis: base.clone().lerp(top, 0.6) };
  },
  bamboo(d, R, P) {
    const N = d > 0.5 ? 11 : 6; const crown = { c: V(0, 6, 0), r: V(2.5, 4, 2.5) };
    for (let s = 0; s < N; s++) { const a = s * 2.39996, r = R.r(0.1, 0.7); const b = V(Math.cos(a) * r, 0, Math.sin(a) * r); const h = R.r(7, 10.5), lean = R.r(0.8, 2.2); const pts = []; for (let i = 0; i <= 5; i++) { const t = i / 5; pts.push(b.clone().add(V(Math.cos(a) * lean * t * t, h * t, Math.sin(a) * lean * t * t))); }
      tube(P.bark, pts, pts.map((_, i) => 0.055 - i * 0.006), d > 0.5 ? 6 : 3, B.bamboo, { vScale: 0.6 });
      const sprays = d > 0.5 ? 9 : 4; for (let k = 0; k < sprays; k++) { const t = 0.4 + 0.6 * k / sprays; const i = Math.floor(t * 5), f = t * 5 - i; const p = pts[Math.min(i, 4)].clone().lerp(pts[Math.min(i + 1, 5)], f); const dir = dirAE(a + R.r(-1.4, 1.4), R.r(-0.4, 0.3)); card(P.leaf, p, dir, V().crossVectors(dir, UP).normalize(), R.r(0.9, 1.2), 0.85, T.bamboo, { segs: 2, droop: 0.3, crown, out: 0.5, ao0: 0.7, ao1: 1, flutter: 0.05, flex: 0.1, phase: R() }); }
    }
    return { H: 11, R: 2.5, trunk: 0.5 };
  },
  banyan(d, R, P) { return broadleaf(d, R, P, { H: 15, trunkH: 4.8, trunkR: 0.95, limbs: 8, limbLen: [7, 10], el: [0.12, 0.35], depth: 2, kids: 3, angle: 0.65, clumpR: 2.4, cards: 16, size: 2.0, tile: T.jungle, strip: B.smooth, crownR: V(11, 4.5, 11), crownY: 9.5, roots: 18, fluted: true, tint: 0.85 }); },
  kapok(d, R, P) { return broadleaf(d, R, P, { H: 33, trunkH: 23, trunkR: 0.75, limbs: 6, limbLen: [7, 10], el: [0.28, 0.5], depth: 2, kids: 3, angle: 0.6, clumpR: 2.6, cards: 16, size: 2.1, tile: T.jungle, strip: B.smooth, crownR: V(10, 4, 10), crownY: 27.5, buttress: 5, flat: 0.5, tint: 1.0 }); },
  rainforestTree(d, R, P) { return broadleaf(d, R, P, { H: 20, trunkH: 11, trunkR: 0.42, limbs: 5, limbLen: [4, 6.5], el: [0.5, 0.85], depth: 2, kids: 3, angle: 0.65, clumpR: 2.5, cards: 19, size: 2.1, tile: T.jungle, strip: B.smooth, crownR: V(6, 5.5, 6), crownY: 15.5, buttress: 3, lianas: 3, tint: 0.95 }); },
  oak(d, R, P) { return broadleaf(d, R, P, { H: 13, trunkH: 3.4, trunkR: 0.45, limbs: 4, limbLen: [4.5, 6], el: [0.5, 0.85], depth: 3, kids: 3, angle: 0.7, clumpR: 1.7, cards: 13, size: 1.5, tile: T.broad, strip: B.oak, crownR: V(6, 4.5, 6), crownY: 8, tint: 1.0 }); },
  shrub(d, R, P) {
    const crown = { c: V(0, 0.55, 0), r: V(1, 0.75, 1) }; const N = d > 0.5 ? 7 : 4, tile = R() < 0.5 ? T.broad : T.jungle;
    for (let i = 0; i < N; i++) { const a = i * 2.39996, r = R.r(0.1, 0.55); const c = V(Math.cos(a) * r, R.r(0.35, 0.9), Math.sin(a) * r); if (d > 0.5) tube(P.bark, [V(c.x * 0.2, 0, c.z * 0.2), c], [0.03, 0.015], 3, B.oak); clump(P.leaf, R, c, 0.55, d > 0.5 ? 9 : 5, d > 0.5 ? 0.75 : 0.95, tile, crown); }
    return { H: 1.5, R: 1.1, trunk: 0 };
  },
  pine(d, R, P) {
    const H = R.r(15, 19), pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(V(0.3 * Math.sin(t * 3), H * t, 0.2 * Math.sin(t * 2))); }
    tube(P.bark, pts, pts.map((_, i) => 0.34 * (1 - i / 8 * 0.85) + 0.04), d > 0.5 ? 8 : 5, B.pine);
    const crown = { c: V(0, H * 0.8, 0), r: V(4, 3.5, 4) };
    for (let y = H * 0.55; y < H; y += d > 0.5 ? 0.9 : 1.6) { const t = (y - H * 0.55) / (H * 0.45); const L = 3.6 * (1 - t * 0.75) + 0.3; const k = 5; const tp = pts[Math.min(8, Math.round(y / H * 8))];
      for (let b = 0; b < k; b++) { const az = b / k * 6.28 + y * 1.7, dir = dirAE(az, R.r(0.05, 0.4)); const s = V(tp.x, y, tp.z), e = s.clone().addScaledVector(dir, L);
        if (d > 0.5) tube(P.bark, [s, s.clone().lerp(e, 0.5).add(V(0, 0.15, 0)), e], [0.07, 0.045, 0.02], 3, B.pine);
        clump(P.leaf, R, e.clone().add(V(0, 0.25, 0)), 1.0, d > 0.5 ? 6 : 3, d > 0.5 ? 1.2 : 1.5, T.needles, crown, { flat: 0.6 }); clump(P.leaf, R, s.clone().lerp(e, 0.55).add(V(0, 0.3, 0)), 0.7, d > 0.5 ? 3 : 1, 1.0, T.needles, crown, { flat: 0.6 }); } }
    return { H: H + 1, R: 4.5, trunk: 0.35 };
  },
  spruce(d, R, P) {
    const H = R.r(17, 22); tube(P.bark, [V(), V(0, H * 0.5, 0), V(0, H, 0)], [0.38, 0.22, 0.04], d > 0.5 ? 7 : 4, B.oak, { tint: 0.7 });
    const step = d > 0.5 ? 0.55 : 1.0;
    for (let y = 1.6; y < H - 0.3; y += step) { const t = y / H; const L = 3.4 * Math.pow(1 - t, 0.95) + 0.35; const k = d > 0.5 ? 6 : 4; const crown = { c: V(0, y + 0.3, 0), r: V(L + 0.5, 1.2, L + 0.5) };
      for (let b = 0; b < k; b++) { const az = b / k * 6.28 + y * 2.3 + R.r(-0.2, 0.2), dir = dirAE(az, R.r(-0.35, -0.05)); const side = V().crossVectors(dir, UP).normalize(); const o = V(0, y, 0).addScaledVector(dir, 0.1);
        card(P.leaf, o, dir, side, L, L * (d > 0.5 ? 0.62 : 0.8), T.spruce, { segs: d > 0.5 ? 3 : 2, droop: 0.18, crown, out: 0.55, ao0: 0.35 + 0.4 * t, ao1: 0.75 + 0.3 * t, flutter: 0.02, flex: 0.06, phase: R(), aoCrown: false });
        if (d > 0.5) card(P.leaf, o, dir, V().crossVectors(dir, side).normalize(), L * 0.9, L * 0.35, T.spruce, { segs: 2, droop: 0.18, crown, out: 0.55, ao0: 0.3 + 0.4 * t, ao1: 0.7 + 0.3 * t, flutter: 0.02, flex: 0.06, phase: R(), aoCrown: false }); } }
    const tipC = { c: V(0, H - 1, 0), r: V(1, 1, 1) }; for (let k = 0; k < 2; k++) { const side = k ? V(1, 0, 0) : V(0, 0, 1); card(P.leaf, V(0, H - 1.6, 0), UP, side, 1.8, 0.6, T.spruce, { segs: 1, crown: tipC, out: 0.5, ao0: 0.8, ao1: 1.05 }); }
    return { H: H + 0.5, R: 3.8, trunk: 0.4 };
  },
  rock(d, R, P) { const seed = Math.floor(R() * 1000); addGeo(P.rock, rockGeo(R, 0.6, d > 0.5 ? 3 : 1, 0.7, seed), mossTint(0.45, seed), triUV(0.9)); return { H: 0.6, R: 0.6, trunk: 0.45 }; },
  boulder(d, R, P) { const seed = Math.floor(R() * 1000); addGeo(P.rock, rockGeo(R, 2.2, d > 0.5 ? 4 : 2, 0.62, seed), mossTint(0.85, seed), triUV(0.35)); return { H: 2, R: 2.2, trunk: 1.8 }; },
  log(d, R, P) {
    const L = R.r(4, 6), pts = []; for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(V((t - 0.5) * L, 0.26 + 0.05 * Math.sin(t * 3), 0.25 * Math.sin(t * 2.2))); }
    tube(P.bark, pts, pts.map((_, i) => 0.3 - i * 0.012), d > 0.5 ? 10 : 6, B.oak, { moss: 1, cap: true, tint: 0.85 });
    if (d > 0.5) for (let k = 0; k < 2; k++) { const s = pts[2 + k * 2].clone(); const e = s.clone().add(V(R.r(-0.3, 0.3), 0.5, k ? 0.6 : -0.6)); tube(P.bark, [s, e], [0.09, 0.05], 5, B.oak, { moss: 1, cap: true, tint: 0.85 }); }
    return { H: 0.6, R: L / 2, trunk: 0 };
  },
  koa(d, R, P) { return broadleaf(d, R, P, { H: 17, trunkH: 4.2, trunkR: 0.55, limbs: 6, limbLen: [6.5, 9], el: [0.18, 0.45], depth: 2, kids: 3, angle: 0.7, clumpR: 2.4, cards: 17, size: 1.9, tile: T.koa, strip: B.oak, crownR: V(11, 3.8, 11), crownY: 10.5, flat: 0.5, gnarl: 0.34, tint: 0.8 }); },
  ohia(d, R, P) { return broadleaf(d, R, P, { H: 12, trunkH: 3.2, trunkR: 0.3, limbs: 4, limbLen: [3.5, 5.5], el: [0.45, 0.95], depth: 3, kids: 2, angle: 0.85, clumpR: 1.3, cards: 11, size: 1.25, tile: T.ohia, strip: B.oak, crownR: V(5, 4, 5), crownY: 8, gnarl: 0.65, bend: 0.8, tint: 0.7 }); },
  ti(d, R, P, variant) {   // variant 1: the red-leaved form
    const canes = d > 0.5 ? R.r(2, 4.99) | 0 : 2, tile = variant % 2 ? T.tiRed : T.ti; let H = 0;
    for (let c = 0; c < canes; c++) { const a = c * 2.39996 + R(), h = (c ? R.r(1.1, 2.0) : R.r(1.8, 2.6)), lean = R.r(0.1, 0.35), pts = []; H = Math.max(H, h);
      for (let i = 0; i <= 4; i++) { const t = i / 4; pts.push(V(Math.cos(a) * (0.06 + lean * t * t), h * t, Math.sin(a) * (0.06 + lean * t * t))); }
      tube(P.bark, pts, [0.03, 0.026, 0.022, 0.02, 0.018], d > 0.5 ? 5 : 3, B.palm, { tint: [0.62, 0.56, 0.5], vScale: 3 });
      const top = pts[4], crown = { c: top.clone(), r: V(0.7, 0.6, 0.7) }; const N = d > 0.5 ? 20 : 9;
      for (let i = 0; i < N; i++) { const age = i / (N - 1), dir = dirAE(i * 2.39996 + c, 1.3 - age * 1.45 + R.r(-0.1, 0.1)), L = R.r(0.5, 0.7) * (1 - 0.25 * (1 - age));
        card(P.leaf, top.clone().addScaledVector(dir, 0.03).add(V(0, -age * 0.12, 0)), dir, V().crossVectors(dir, UP).normalize(), L, L * 0.3, tile, { segs: d > 0.5 ? 3 : 2, droop: 0.15 + age * 0.4, fold: 0.12, crown, out: 0.35, ao0: 0.6, ao1: 1, flutter: 0.04, flex: 0.1, phase: R(), aoCrown: false }); } }
    return { H: H + 0.6, R: 0.8, trunk: 0 };
  },
  hibiscus(d, R, P, variant) {   // variant 1: yellow flowers
    const crown = { c: V(0, 1.1, 0), r: V(1.1, 1.0, 1.1) }, N = d > 0.5 ? 9 : 5;
    for (let i = 0; i < N; i++) { const a = i * 2.39996, r = R.r(0.15, 0.6); const c = V(Math.cos(a) * r, R.r(0.55, 1.6), Math.sin(a) * r); if (d > 0.5) tube(P.bark, [V(c.x * 0.15, 0, c.z * 0.15), c.clone().multiplyScalar(0.6), c], [0.035, 0.025, 0.015], 3, B.oak); clump(P.leaf, R, c, 0.5, d > 0.5 ? 9 : 5, d > 0.5 ? 0.55 : 0.75, T.hibiscus, crown, { flat: 0.8 }); }
    const F = d > 0.5 ? 18 : 10, tile = variant % 2 ? T.hibiscusYellow : T.hibiscusRed, fs = d > 0.5 ? 0.32 : 0.42;
    for (let i = 0; i < F; i++) { const n = dirAE(i * 2.39996 + R(), R.r(-0.25, 0.75)); const p = crown.c.clone().add(V(n.x * crown.r.x * 0.85, n.y * crown.r.y * 0.8, n.z * crown.r.z * 0.85)); if (p.y < 0.4) continue;
      const up = UP.clone().addScaledVector(n, -n.y).normalize(), side = V().crossVectors(up, n).normalize(); const s = fs * R.r(0.85, 1.15);
      card(P.leaf, p.clone().addScaledVector(n, 0.02).addScaledVector(up, -s * 0.5), up, side, s, s, tile, { segs: 1, ao0: 1.05, ao1: 1.05, flutter: 0.01, flex: 0.02, phase: R() }); }
    return { H: 2.2, R: 1.2, trunk: 0 };
  },
  birdOfParadise(d, R, P) {
    const N = d > 0.5 ? 12 : 7, crown = { c: V(0, 0.6, 0), r: V(0.8, 0.8, 0.8) };
    for (let i = 0; i < N; i++) { const a = i * 2.39996 + R.r(-0.2, 0.2), h = R.r(0.55, 1.0), lean = R.r(0.15, 0.4); const b = V(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08), e = b.clone().add(V(Math.cos(a) * lean, h, Math.sin(a) * lean));
      tube(P.bark, [b, b.clone().lerp(e, 0.5).add(V(0, 0.02, 0)), e], [0.016, 0.013, 0.01], 3, B.stem, { tint: [0.62, 0.75, 0.58] });
      const dir = V(Math.cos(a) * lean, h, Math.sin(a) * lean).normalize().lerp(V(Math.cos(a), 0.2, Math.sin(a)), 0.35).normalize(), L = R.r(0.45, 0.6);
      card(P.leaf, e, dir, V().crossVectors(dir, UP).normalize(), L, L * 0.42, T.strelitzia, { segs: d > 0.5 ? 3 : 2, droop: 0.12, fold: 0.14, crown, out: 0.3, ao0: 0.65, ao1: 1, flutter: 0.025, flex: 0.06, phase: R(), aoCrown: false }); }
    const FL = d > 0.5 ? 4 : 3;
    for (let i = 0; i < FL; i++) { const a = i * 2.2 + R(), h = R.r(0.95, 1.25); const b = V(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1), e = b.clone().add(V(Math.cos(a) * 0.18, h, Math.sin(a) * 0.18));
      tube(P.bark, [b, b.clone().lerp(e, 0.5), e], [0.012, 0.01, 0.009], 3, B.stem, { tint: [0.6, 0.72, 0.55] });
      const side = V(Math.cos(a), 0, Math.sin(a)), s = d > 0.5 ? 0.5 : 0.6; card(P.leaf, e.clone().add(V(0, -s * 0.12, 0)), UP, side, s, s, T.strelitziaFlower, { segs: 1, ao0: 1, ao1: 1.05, flutter: 0.01, flex: 0.03, phase: R() }); }
    return { H: 1.5, R: 0.9, trunk: 0 };
  },
  ginger(d, R, P, variant) {   // variant 0: red torch ginger (tall canes, torches on their own stalks); 1: shampoo ginger (short canes, red cones)
    const shampoo = variant % 2 === 1, canes = d > 0.5 ? (shampoo ? 7 : 10) : 5, ch = shampoo ? [0.9, 1.4] : [2.2, 3.4]; let H = 0;
    const crown = { c: V(0, ch[1] * 0.6, 0), r: V(1, ch[1] * 0.5, 1) };
    for (let c = 0; c < canes; c++) { const a = c * 2.39996 + R(), r = R.r(0.05, 0.45), h = R.r(ch[0], ch[1]); H = Math.max(H, h); const b = V(Math.cos(a) * r, 0, Math.sin(a) * r), lean = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(h * 0.12), top = b.clone().add(V(0, h, 0)).add(lean);
      tube(P.bark, [b, b.clone().lerp(top, 0.5), top], [0.022, 0.018, 0.012], 3, B.stem, { tint: 0.6 });
      const plane = R() * Math.PI, nl = d > 0.5 ? 12 : 6;   // two ranks of leaves in one plane up the cane
      for (let k = 0; k < nl; k++) { const t = 0.35 + 0.65 * k / nl, sd = k % 2 ? 1 : -1, dir = dirAE(plane + (sd > 0 ? 0 : Math.PI), R.r(0.35, 0.75)), L = (shampoo ? 0.4 : 0.85) * R.r(0.85, 1.15);
        card(P.leaf, b.clone().lerp(top, t), dir, V().crossVectors(dir, UP).normalize(), L, L * 0.32, T.ti, { segs: 3, droop: 0.42, fold: 0.1, crown, out: 0.35, ao0: 0.55, ao1: 1, flutter: 0.04, flex: 0.1, phase: R(), tint: [0.85, 1.05, 0.8] }); } }
    const FL = d > 0.5 ? (shampoo ? 5 : 3) : 2, fh = shampoo ? [0.25, 0.45] : [0.9, 1.5], fs = (shampoo ? 0.32 : 0.7) * (d > 0.5 ? 1 : 1.3);
    for (let i = 0; i < FL; i++) { const a = i * 2.39996 + R(), r = R.r(0.25, 0.6), h = R.r(fh[0], fh[1]); const b = V(Math.cos(a) * r, 0, Math.sin(a) * r), e = b.clone().add(V(Math.cos(a) * 0.1, h, Math.sin(a) * 0.1));
      tube(P.bark, [b, b.clone().lerp(e, 0.5), e], [0.012, 0.01, 0.009], 3, B.stem, { tint: 0.75 });
      for (let k = 0; k < 2; k++) { const side = dirAE(a + k * Math.PI / 2, 0); card(P.leaf, e, UP, side, fs, fs, shampoo ? T.shampooGinger : T.torchGinger, { segs: 1, ao0: 0.9, ao1: 1.05, flutter: 0.01, flex: 0.02, phase: R() }); } }
    return { H: H + 0.3, R: 0.9, trunk: 0 };
  },
  taro(d, R, P) {   // stalks rise from the clump; each blade hangs tip-down, the stalk meeting it 30% in (peltate)
    const N = d > 0.5 ? 7 : 4, crown = { c: V(0, 0.6, 0), r: V(1.2, 1, 1.2) };
    for (let i = 0; i < N; i++) { const a = i * 2.39996 + R.r(-0.2, 0.2), h = R.r(0.7, 1.25), out = V(Math.cos(a), 0, Math.sin(a)); const e = out.clone().multiplyScalar(h * 0.35).add(V(0, h, 0));
      if (d > 0.5) tube(P.bark, [V(), out.clone().multiplyScalar(h * 0.08).add(V(0, h * 0.55, 0)), e], [0.03, 0.022, 0.016], 4, B.stem, { tint: [0.75, 0.82, 0.62] });
      const L = R.r(0.75, 1.05), dir = out.clone().add(V(0, R.r(-0.75, -0.45), 0)).normalize();
      card(P.leaf, e.clone().addScaledVector(dir, -L * 0.3), dir, V().crossVectors(dir, UP).normalize(), L, L, T.taro, { segs: d > 0.5 ? 3 : 2, droop: 0.12, fold: -0.08, crown, out: 0.3, ao0: 0.6, ao1: 1, flutter: 0.03, flex: 0.06, phase: R(), aoCrown: false }); }
    return { H: 1.5, R: 1.2, trunk: 0 };
  },
};
function mossTint(amount, seed) { return (p, n) => { const m = sstep(0.35, 0.85, n.y) * amount * sstep(0.3, 0.6, vnoise(p.x * 2 + seed, p.z * 2, seed + 5) + 0.2); const g = 0.85 + 0.25 * vnoise(p.x * 3, p.y * 3 + p.z, seed + 7); return [g * (1 - m * 0.5), g * (1 - m * 0.1), g * (1 - m * 0.65)]; }; }
function aroid(d, R, P, tile, size, height, hang) {
  const N = d > 0.5 ? 11 : 6, crown = { c: V(0, 0.3, 0), r: V(1.3, 1.2, 1.3) };
  for (let i = 0; i < N; i++) { const a = i * 2.39996 + R.r(-0.2, 0.2), L = height * R.r(0.55, 1.0); const out = V(Math.cos(a), 0, Math.sin(a)); const end = out.clone().multiplyScalar(L * 0.5).add(V(0, L, 0));
    if (d > 0.5) tube(P.bark, [V(0, 0, 0), out.clone().multiplyScalar(L * 0.12).add(V(0, L * 0.6, 0)), end], [0.022, 0.018, 0.013], 3, B.stem, { tint: 0.85 });
    const dir = out.clone().add(V(0, hang + R.r(-0.2, 0.2), 0)).normalize(); const s = size * R.r(0.75, 1.1);
    card(P.leaf, end.clone(), dir, V().crossVectors(dir, UP).normalize(), s, s, tile, { segs: d > 0.5 ? 2 : 1, droop: 0.12, fold: 0.06, crown, out: 0.35, ao0: 0.55, ao1: 1, flutter: 0.03, flex: 0.06, phase: R(), aoCrown: false }); }
  return { H: height + 0.4, R: 1.3, trunk: 0 };
}
function tuft(m, R, tile, n, h, w, spread, aoB = 0.4) {
  const crown = { c: V(0, -h * 0.8, 0), r: V(1, 1, 1) };
  for (let k = 0; k < n; k++) { const az = k / n * Math.PI + R.r(-0.25, 0.25); const side = V(Math.cos(az), 0, Math.sin(az)); const lean = V(-Math.sin(az), 0, Math.cos(az)).multiplyScalar((R() - 0.5) * spread * 2); const dir = UP.clone().add(lean).normalize();
    card(m, V(R.r(-0.08, 0.08), -0.04, R.r(-0.08, 0.08)), dir, side, h * R.r(0.75, 1.2), w * R.r(0.85, 1.15), tile, { segs: 2, droop: 0.12, crown, out: 0.65, ao0: aoB, ao1: 1.05, flutter: 0.03, flex: 0.25, phase: R(), aoCrown: false }); }
}
function broadleaf(d, R, P, o0) {
  const k0 = R.r(0.72, 1.12), o = { ...o0, trunkH: o0.trunkH * k0, crownY: o0.crownY - o0.trunkH * (1 - k0), H: o0.H - o0.trunkH * (1 - k0), limbs: o0.limbs + Math.floor(R() * 2), crownR: o0.crownR.clone().multiplyScalar(R.r(0.9, 1.15)) };
  const trunkPts = []; const n = 7; for (let i = 0; i <= n; i++) { const t = i / n; const bd = o.bend ?? 0.25; trunkPts.push(V(bd * Math.sin(t * 2.2 + R()), o.trunkH * t, bd * Math.sin(t * 1.7))); }
  const flare = (t) => o.trunkR * (1 - 0.3 * t) + o.trunkR * 0.8 * Math.exp(-t * 9);
  tube(P.bark, trunkPts, trunkPts.map((_, i) => flare(i / n)), d > 0.5 ? 12 : 6, o.strip, { tint: o.tint });
  if (o.fluted && d > 0.5) for (let k = 0; k < 4; k++) { const a = k * 1.57 + 0.4; tube(P.bark, trunkPts.map((p, i) => p.clone().add(V(Math.cos(a + i * 0.25), 0, Math.sin(a + i * 0.25)).multiplyScalar(o.trunkR * 0.75))), trunkPts.map((_, i) => o.trunkR * 0.45 * (1 - 0.3 * i / n)), 6, o.strip, { tint: o.tint * 0.9 }); }
  if (o.buttress) for (let k = 0; k < o.buttress; k++) { const a = k / o.buttress * 6.28 + R() * 0.5; buttress(P.bark, a, o.trunkR, o.trunkH * 0.16 + 1.5, o.trunkR * 3.6, o.strip, o.tint, d); }
  const out = { tips: [], segs: [] }; const top = trunkPts[n]; const minRad = d > 0.5 ? 0.035 : 0.12;
  for (let l = 0; l < o.limbs; l++) { const az = l / o.limbs * 6.28 + R.r(-0.3, 0.3); const s = trunkPts[n - (l % 2)].clone(); grow(P.bark, R, s, dirAE(az, R.r(o.el[0], o.el[1])), R.r(o.limbLen[0], o.limbLen[1]), o.trunkR * 0.55, 0, { depth: o.depth, kids: o.kids, angle: o.angle, strip: o.strip, tint: o.tint, decay: 0.62, radDecay: 0.6, up: 0.08, gnarl: o.gnarl ?? 0.28, step: 1.2 }, out, minRad); }
  const crown = { c: V(0, o.crownY, 0), r: o.crownR };
  const nc = Math.max(3, Math.round(o.cards * (d > 0.5 ? 1 : 0.42))), sz = o.size * (d > 0.5 ? 1 : 1.4);
  for (const t of out.tips) clump(P.leaf, R, t.p.clone().add(V(0, 0.5, 0)), o.clumpR, nc, sz, o.tile, crown, { flat: o.flat ?? 0.75 });
  for (const sg of out.segs) if (sg.depth === o.depth - 1) { const p = sg.pts[Math.floor(sg.pts.length * 0.6)]; clump(P.leaf, R, p.clone().add(V(0, 0.6, 0)), o.clumpR * 0.85, Math.max(2, Math.round(nc * 0.6)), sz, o.tile, crown, { flat: o.flat ?? 0.75 }); }
  if (o.roots) { const cand = out.segs.filter((s) => s.depth <= 1); const nr = d > 0.5 ? o.roots : Math.round(o.roots / 3);
    for (let k = 0; k < nr; k++) { const sg = cand[Math.floor(R() * cand.length)]; const p = sg.pts[1 + Math.floor(R() * (sg.pts.length - 1))]; const h = Math.hypot(p.x, p.z); if (h < 1.5) continue; const r = h < 4 && k % 3 === 0 ? R.r(0.18, 0.3) : R.r(0.03, 0.08); const pts = []; for (let i = 0; i <= 4; i++) pts.push(V(p.x + Math.sin(i * 1.3 + k) * 0.1, p.y * (1 - i / 4) - 0.15 * (i / 4), p.z + Math.cos(i * 1.1 + k) * 0.1)); tube(P.bark, pts, pts.map((_, i) => r * (1 + i * 0.15)), r > 0.1 ? 6 : 3, o.strip, { tint: o.tint * 0.85 }); } }
  if (o.lianas && d > 0.5) for (let k = 0; k < o.lianas; k++) { const sg = out.segs[Math.floor(R() * out.segs.length)]; const p = sg.pts[sg.pts.length - 1]; const pts = []; const drop = R.r(3, 7); for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push(V(p.x + Math.sin(t * 3 + k) * 0.3, p.y - drop * t, p.z + Math.cos(t * 2) * 0.3)); } tube(P.bark, pts, pts.map(() => 0.025), 3, B.stem, { tint: 0.6 }); }
  return { H: o.H, R: Math.max(o.crownR.x, o.crownR.z), trunk: o.trunkR * 1.1 };
}
function buttress(m, a, r0, h, reach, strip, tint, d) {   // a thin root fin from the trunk down to the ground
  const dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)); const N = d > 0.5 ? 7 : 3; const th = Math.max(0.08, r0 * 0.18);
  for (const s of [-1, 1]) { const rows = []; for (let i = 0; i <= N; i++) { const t = i / N; const y = h * t; const outR = r0 * 0.8 + (reach - r0) * Math.pow(1 - t, 2.2); const w = th * (1 - 0.5 * t); const n = side.clone().multiplyScalar(s);
      rows.push([m.v(dir.clone().multiplyScalar(r0 * 0.7).addScaledVector(n, w).setY(y), n, stripU(strip, 0.2), y * 0.12, tint * 0.9), m.v(dir.clone().multiplyScalar(outR).addScaledVector(n, w * 0.6).setY(y - 0.1), n, stripU(strip, 0.8), y * 0.12 + (outR - r0) * 0.12, tint)]); }
    for (let i = 0; i < N; i++) m.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]); }
  const edge = []; for (let i = 0; i <= N; i++) { const t = i / N; const y = h * t; const outR = r0 * 0.8 + (reach - r0) * Math.pow(1 - t, 2.2); const w = th * (1 - 0.5 * t) * 0.6; const nn = dir.clone().add(V(0, 0.5, 0)).normalize(); edge.push([m.v(dir.clone().multiplyScalar(outR).addScaledVector(side, -w).setY(y - 0.1), nn, stripU(strip, 0.1), y * 0.12, tint), m.v(dir.clone().multiplyScalar(outR).addScaledVector(side, w).setY(y - 0.1), nn, stripU(strip, 0.3), y * 0.12, tint)]); }
  for (let i = 0; i < N; i++) m.quad(edge[i][0], edge[i][1], edge[i + 1][1], edge[i + 1][0]);
}

// per-species drawing defaults: size class sets the LOD distances, the scale range, how stiff it is in the wind and whether it gets a far picture
const META = {
  coconutPalm: { cls: 'tree', stiff: 0.022, scale: [0.8, 1.2] }, fanPalm: { cls: 'tree', stiff: 0.015, scale: [0.8, 1.15] }, banana: { cls: 'mid', stiff: 0.03, scale: [0.8, 1.2] },
  treeFern: { cls: 'tree', stiff: 0.02, scale: [0.8, 1.2] }, monstera: { cls: 'small', stiff: 0.02, scale: [0.7, 1.3] }, alocasia: { cls: 'small', stiff: 0.02, scale: [0.7, 1.3] },
  heliconia: { cls: 'small', stiff: 0.03, scale: [0.8, 1.2] }, beachGrass: { cls: 'tiny', stiff: 0.12, scale: [0.7, 1.4] }, grass: { cls: 'tiny', stiff: 0.15, scale: [0.6, 1.4] },
  flowers: { cls: 'tiny', stiff: 0.12, scale: [0.7, 1.3] }, fern: { cls: 'small', stiff: 0.05, scale: [0.6, 1.4] }, pandanus: { cls: 'tree', stiff: 0.015, scale: [0.8, 1.2] },
  bamboo: { cls: 'tree', stiff: 0.03, scale: [0.8, 1.2] }, banyan: { cls: 'tree', stiff: 0.004, scale: [0.8, 1.2] }, kapok: { cls: 'tree', stiff: 0.005, scale: [0.85, 1.15] },
  rainforestTree: { cls: 'tree', stiff: 0.007, scale: [0.75, 1.25] }, oak: { cls: 'tree', stiff: 0.007, scale: [0.75, 1.25] }, pine: { cls: 'tree', stiff: 0.008, scale: [0.8, 1.2] },
  spruce: { cls: 'tree', stiff: 0.008, scale: [0.75, 1.2] }, shrub: { cls: 'small', stiff: 0.03, scale: [0.6, 1.5] }, rock: { cls: 'rock', stiff: 0, scale: [0.4, 2.2] },
  boulder: { cls: 'boulder', stiff: 0, scale: [0.6, 1.6] }, log: { cls: 'rock', stiff: 0, scale: [0.8, 1.2] },
  koa: { cls: 'tree', stiff: 0.006, scale: [0.75, 1.25] }, ohia: { cls: 'tree', stiff: 0.008, scale: [0.7, 1.25] }, ti: { cls: 'mid', stiff: 0.04, scale: [0.8, 1.25], variants: 2 },
  hibiscus: { cls: 'mid', stiff: 0.03, scale: [0.7, 1.2], variants: 2 }, birdOfParadise: { cls: 'small', stiff: 0.03, scale: [0.8, 1.2] }, ginger: { cls: 'mid', stiff: 0.035, scale: [0.8, 1.2], variants: 2 },
  taro: { cls: 'small', stiff: 0.03, scale: [0.8, 1.3] },
};
const CLASS = { tree: [45, 150, true], mid: [28, 90, false], small: [22, 70, false], tiny: [16, 38, false], rock: [30, 90, false], boulder: [60, 260, false] };
export const SPECIES = Object.keys(BUILD);

/** Build one species: geometry for a near and a mid level of detail. name from SPECIES; opts { seed (1), tint ([r,g,b] on the leaves), variant (0: ti 1 = red leaves, hibiscus 1 = yellow flowers, ginger 1 = shampoo ginger) }. */
export function createSpecies(name, opts = {}) {
  if (!BUILD[name]) throw new Error(`createSpecies: unknown "${name}"; one of ${SPECIES.join(', ')}`);
  const meta = META[name]; const lods = []; let info;
  for (const d of [1, 0.35]) {
    const P = { bark: new Part('bark'), leaf: new Part('leaf'), rock: new Part('rock') };
    info = BUILD[name](d, rng(ihash(opts.seed ?? 1, name.length * 977 + name.charCodeAt(0))), P, opts.variant ?? 0);
    if (opts.tint) for (let k = 0; k < P.leaf.c.length; k++) P.leaf.c[k] *= opts.tint[k % 3];
    lods.push(['bark', 'leaf', 'rock'].map((k) => ({ kind: k, geometry: P[k].geometry(info.H, meta.stiff) })).filter((x) => x.geometry));
  }
  const [near, mid, bill] = CLASS[meta.cls];
  return { name, height: info.H, radius: info.R, trunk: info.trunk, axis: info.axis || null, scale: meta.scale, near, mid, billboard: bill, lods, isSpecies: true };
}

// ---------------------------------------------------------------- default rules: beach, jungle edge, jungle, highland forest, rocky slopes
/** Rules for a tropical coast that climbs into forest. opts { waterLevel (0), beachHeight (2.6), highland (45) }. Each where gets (x, z, h, slope, biome). */
export function defaultRules(opts = {}) {
  const W = opts.waterLevel ?? 0, Bt = W + (opts.beachHeight ?? 2.6), F = W + (opts.highland ?? 45);
  const zone = (x, z, h, s, b) => {
    if (h < W + 0.2) return 'water';
    if (b != null) { const n = String(b).toLowerCase();
      if (/snow|ice|water|ocean|sea|lake|river/.test(n)) return 'none'; if (/sand|beach|shore|coast|dune/.test(n)) return 'beach'; if (/rock|cliff|mount|stone|scree/.test(n)) return 'rock';
      if (/jungle|rain|trop|swamp|mangrove/.test(n)) return 'jungle'; if (/grass|meadow|plain|savann|field/.test(n)) return 'meadow'; if (/forest|wood|taiga|temperate|alpine|pine|conifer/.test(n)) return 'forest'; if (/desert/.test(n)) return 'desert'; }
    if (s > 1.1) return 'rock'; if (h < Bt) return 'beach'; return h < F ? 'jungle' : 'forest';
  };
  const In = (...zs) => (x, z, h, s, b) => zs.includes(zone(x, z, h, s, b));
  const edge = (x, z, h, s, b) => zone(x, z, h, s, b) === 'jungle' && h < Bt + 3.5;
  const flat = (k) => (x, z, h, s, b) => s < k;
  const and = (...f) => (...a) => f.every((g) => g(...a));
  const deep = (a, b) => (x, z, h) => { const t = (h - Bt) / Math.max(1, F - Bt); return t >= a && t <= b; };   // 0 at the jungle's sea edge, 1 where highland forest starts
  const wet = (x, z, h, s, b) => h > W + 0.3 && ((b != null && /swamp|marsh|wet|bog|taro|paddy/i.test(String(b))) || (zone(x, z, h, s, b) === 'jungle' && s < 0.12 && h < Bt + 9));
  return [
    { species: 'coconutPalm', density: 0.45, clump: 0.6, faceDownhill: true, where: (x, z, h, s, b) => (zone(x, z, h, s, b) === 'beach' && h > W + 0.7) || (edge(x, z, h, s, b)) },
    { species: 'coconutPalm', density: 0.04, where: In('jungle') },
    { species: 'pandanus', density: 0.06, clump: 0.5, faceDownhill: true, where: (x, z, h, s, b) => zone(x, z, h, s, b) === 'beach' && h > W + 1.2 },
    { species: 'beachGrass', density: 5, clump: 0.7, where: (x, z, h, s, b) => zone(x, z, h, s, b) === 'beach' && h > W + 1.0 },
    { species: 'log', density: 0.02, where: (x, z, h, s, b) => zone(x, z, h, s, b) === 'beach' && h > W + 0.6 },
    { species: 'rock', density: 0.2, clump: 0.6, where: In('beach', 'jungle', 'meadow') },
    { species: 'shrub', density: 3, clump: 0.4, where: edge }, { species: 'heliconia', density: 1.0, clump: 0.6, where: edge }, { species: 'banana', density: 0.45, clump: 0.6, where: edge }, { species: 'fanPalm', density: 0.15, clump: 0.5, where: edge },
    { species: 'kapok', density: 0.035, where: and(In('jungle'), flat(0.6)) }, { species: 'banyan', density: 0.03, where: and(In('jungle'), flat(0.5)) },
    { species: 'rainforestTree', density: 0.42, clump: 0.3, where: In('jungle') }, { species: 'fanPalm', density: 0.16, clump: 0.5, where: In('jungle') }, { species: 'rainforestTree', density: 0.35, scale: [0.35, 0.6], clump: 0.4, where: In('jungle') },
    { species: 'treeFern', density: 0.5, clump: 0.6, where: In('jungle') }, { species: 'banana', density: 0.12, clump: 0.7, where: In('jungle') }, { species: 'bamboo', density: 0.025, clump: 0.8, where: In('jungle') },
    { species: 'monstera', density: 1.0, clump: 0.6, where: In('jungle') }, { species: 'alocasia', density: 0.8, clump: 0.6, where: In('jungle') }, { species: 'heliconia', density: 0.4, clump: 0.7, where: In('jungle') },
    { species: 'shrub', density: 2.2, clump: 0.4, where: In('jungle', 'forest') }, { species: 'fern', density: 9, clump: 0.5, where: In('jungle', 'forest') },
    { species: 'grass', density: 9, clump: 0.5, where: In('jungle', 'forest', 'rock') }, { species: 'flowers', density: 0.6, clump: 0.8, where: In('jungle', 'forest') },
    { species: 'log', density: 0.04, where: In('jungle', 'forest') }, { species: 'boulder', density: 0.02, where: In('jungle', 'forest') },
    { species: 'oak', density: 0.2, clump: 0.4, where: In('forest', 'meadow') }, { species: 'pine', density: 0.2, clump: 0.5, where: In('forest') }, { species: 'spruce', density: 0.25, clump: 0.5, where: In('forest') },
    { species: 'grass', density: 12, clump: 0.3, where: In('meadow') }, { species: 'flowers', density: 2, clump: 0.7, where: In('meadow') }, { species: 'shrub', density: 0.15, where: In('meadow') },
    { species: 'rock', density: 1.4, clump: 0.5, where: In('rock', 'desert') }, { species: 'boulder', density: 0.12, where: In('rock') },
    // more tropical kinds, more of them the deeper the jungle runs inland: flowers at the coast edge, canes and gingers inside, koa and ohia uphill, taro on low wet flats
    { species: 'hibiscus', density: 0.3, clump: 0.6, where: edge }, { species: 'birdOfParadise', density: 0.25, clump: 0.7, where: edge }, { species: 'ti', density: 0.3, clump: 0.6, where: edge },
    { species: 'hibiscus', density: 0.06, clump: 0.6, where: and(In('jungle', 'meadow'), deep(0, 0.35)) }, { species: 'ti', density: 0.35, clump: 0.6, where: and(In('jungle'), deep(0.05, 1)) },
    { species: 'ginger', density: 0.4, clump: 0.7, where: and(In('jungle'), deep(0.12, 1)) }, { species: 'taro', density: 1.2, clump: 0.75, where: wet },
    { species: 'ohia', density: 0.06, clump: 0.4, where: and(In('jungle'), deep(0.3, 1)) }, { species: 'koa', density: 0.05, clump: 0.3, where: and(In('jungle'), deep(0.45, 1), flat(0.7)) },
    { species: 'ohia', density: 0.1, clump: 0.4, where: In('forest') }, { species: 'koa', density: 0.08, clump: 0.3, where: and(In('forest', 'meadow'), flat(0.7)) },
  ];
}

/** Rules for a snowy alpine / mountain conifer landscape (snow-dusted spruce, pine, boulders & rocks). opts { waterLevel (0), treeline (220: no tree above it), clearCenter (0: optional ski-run corridor half-width) }. */
export function alpineRules(opts = {}) {
  const W = opts.waterLevel ?? 0, treeMax = opts.treeline ?? 220, corridor = opts.clearCenter ?? 0;
  const okRun = (x, z) => (corridor <= 0 ? true : Math.abs(x) > corridor);
  const forest = (x, z, h, s, b) => h > W + 1 && h < treeMax && s < 0.72 && okRun(x, z) && (!b || !/water|rock/i.test(String(b)));
  const highRock = (x, z, h, s, b) => h > W + 1 && (s > 0.32 || (b && /rock/i.test(String(b))));
  return [
    { species: 'spruce', density: 0.42, clump: 0.55, scale: [0.8, 1.35], where: forest },
    { species: 'pine', density: 0.24, clump: 0.5, scale: [0.75, 1.25], where: forest },
    { species: 'boulder', density: 0.08, clump: 0.5, where: (x, z, h, s, b) => okRun(x, z) && (highRock(x, z, h, s, b) || (forest(x, z, h, s, b) && s > 0.18)) },
    { species: 'rock', density: 0.45, clump: 0.6, where: (x, z, h, s, b) => okRun(x, z) && h > W + 1 && s > 0.12 },
    { species: 'log', density: 0.02, where: (x, z, h, s, b) => forest(x, z, h, s, b) && s < 0.25 },
  ];
}

// ---------------------------------------------------------------- shaders: wind, distance fade, leaf translucency, snow dusting, two-tone leaves, alpha that holds up at distance
const VERT_HEAD = /* glsl */`
attribute vec3 aWind;
uniform float uLfolTime; uniform vec2 uLfolWindDir; uniform float uLfolWind; uniform vec3 uLfolEye; uniform vec2 uLfolFade;
varying vec3 vLfolW; varying float vLfolUp;
float lfolHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lfolNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lfolHash(i), lfolHash(i + vec2(1.0, 0.0)), f.x), mix(lfolHash(i + vec2(0.0, 1.0)), lfolHash(i + vec2(1.0, 1.0)), f.x), f.y); }`;
const VERT_WIND = /* glsl */`
#ifdef USE_INSTANCING
  mat4 lfolM = modelMatrix * instanceMatrix;
#else
  mat4 lfolM = modelMatrix;
#endif
vec3 lfolP = lfolM[3].xyz;
float lfolPh = lfolHash(lfolP.xz * 0.37);
vec2 lfolFlow = lfolP.xz * 0.022 - uLfolWindDir * uLfolTime * 0.32;                       // the gust field rides on the wind: waves run across the forest
float lfolG = smoothstep(0.25, 0.85, lfolNoise(lfolFlow) * 0.65 + lfolNoise(lfolFlow * 2.3 + 7.0) * 0.35);
float lfolS = sin(uLfolTime * (1.1 + lfolPh * 0.5) + lfolPh * 6.2831 + dot(lfolP.xz, uLfolWindDir) * 0.07);
float lfolA = uLfolWind * (0.3 + lfolG * 1.2 + lfolS * (0.22 + 0.35 * lfolG));
vec3 lfolWL = normalize(transpose(mat3(lfolM)) * vec3(uLfolWindDir.x, 0.0, uLfolWindDir.y) + vec3(1e-5));
transformed += lfolWL * aWind.x * lfolA;
transformed.y -= aWind.x * aWind.x * lfolA * lfolA * 0.06;
float lfolF = sin(uLfolTime * (6.5 + lfolPh * 4.0) + aWind.z * 6.2831 + lfolP.x * 0.3) * (0.45 + lfolG) + sin(uLfolTime * 13.0 + aWind.z * 19.0) * 0.25;
transformed += normal * aWind.y * lfolF * uLfolWind;
transformed *= 1.0 - smoothstep(uLfolFade.x, uLfolFade.y, distance(lfolP, uLfolEye));
vLfolW = (lfolM * vec4(transformed, 1.0)).xyz;
vLfolUp = normalize(mat3(lfolM) * normal).y;`;
const BARK_COLOR = /* glsl */`
#if defined(LENS_BARK) && defined(USE_INSTANCING_COLOR) && defined(USE_COLOR)
  vColor.xyz = color.xyz * mix(vec3(dot(instanceColor, vec3(0.3333))), instanceColor, 0.3);
#endif`;
const FRAG_HEAD = /* glsl */`
uniform vec3 uLfolBounce; uniform float uLfolSnow;
varying vec3 vLfolW; varying float vLfolUp;
#ifdef LENS_NEAR
uniform vec3 uLfolEye; uniform float uLfolNear;
#endif
#ifdef LENS_LEAF
uniform vec3 uLfolTrans;
vec3 lfolTrans(IncidentLight L, vec3 n, vec3 v) {
  float back = pow(saturate(dot(v, -L.direction)), 4.0);
  float thru = saturate(dot(-n, L.direction));
  return L.color * uLfolTrans * (back * 1.6 + thru * 0.55) * RECIPROCAL_PI;
}
#endif`;
const ALPHA_MIP = /* glsl */`
#ifdef LENS_NEAR
  // leaf cards right at the camera dissolve (dithered: no sorting), so a camera inside a bush sees through it
  if (smoothstep(uLfolNear * 0.35, uLfolNear, distance(vLfolW, uLfolEye)) < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
#endif
#if defined(LENS_LEAF) && defined(USE_MAP)
  { vec2 lfolTs = vec2(textureSize(map, 0)); vec2 lfolDx = dFdx(vMapUv * lfolTs), lfolDy = dFdy(vMapUv * lfolTs);
    diffuseColor.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(lfolDx, lfolDx), dot(lfolDy, lfolDy)))) * 0.3; }
#endif
#include <alphatest_fragment>`;
let CHUNKS = null;
function chunks() {
  if (CHUNKS) return CHUNKS;
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  CHUNKS = {
    lights: THREE.ShaderChunk.lights_fragment_begin.split(call).join(call + '\n#ifdef LENS_LEAF\nreflectedLight.directDiffuse += lfolTrans( directLight, geometryNormal, geometryViewDir ) * material.diffuseColor;\n#endif\n'),
    normal: THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '#ifndef LENS_LEAF\nnormal *= faceDirection;\n#endif'),
  };
  return CHUNKS;
}
function patchShader(shader) {  // shared by every foliage material (one program per kind); `this` is the material
  Object.assign(shader.uniforms, this.userData.u); const C = chunks();
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_WIND).replace('#include <color_vertex>', '#include <color_vertex>\n' + BARK_COLOR);
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + FRAG_HEAD).replace('#include <lights_fragment_begin>', C.lights)
    .replace('#include <normal_fragment_begin>', C.normal).replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= uLfolBounce;\n#include <aomap_fragment>').replace('#include <alphatest_fragment>', ALPHA_MIP)
    .replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef LENS_LEAF\n if (!gl_FrontFacing) diffuseColor.rgb *= vec3(1.1, 1.12, 0.78);\n#endif\nif (uLfolSnow > 0.001) { float snN = fract(sin(dot(floor(vLfolW.xz * 2.5 + vLfolW.y * 1.3), vec2(12.9898, 78.233))) * 43758.5453); float snM = smoothstep(0.18, 0.68, vLfolUp + (snN - 0.5) * 0.35 + (uLfolSnow - 0.5) * 0.8) * uLfolSnow; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.97), snM * 0.92); }');
}
function makeMaterial(kind, tex, shared, fade, map) {
  const u = { ...shared, uLfolFade: { value: new THREE.Vector2(fade[0], fade[1]) } };
  const leafy = kind === 'leaf' || kind === 'billboard';
  const m = leafy ? new THREE.MeshStandardMaterial({ map: map || tex.leaf, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.75, metalness: 0, envMapIntensity: 0.45 })
    : new THREE.MeshStandardMaterial({ map: kind === 'rock' ? tex.rock : tex.bark, normalMap: kind === 'rock' ? tex.rockN : tex.barkN, normalScale: new THREE.Vector2(1, 1), vertexColors: true, roughness: 0.92, metalness: 0 });
  m.defines = leafy ? { LENS_LEAF: '' } : { LENS_BARK: '' }; m.userData.u = u; m.onBeforeCompile = patchShader;
  const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafy ? m.map : null, alphaTest: leafy ? 0.5 : 0, side: leafy ? THREE.DoubleSide : THREE.FrontSide });
  dm.defines = { ...m.defines }; dm.userData.u = u; dm.onBeforeCompile = patchShader;
  if (kind === 'leaf' && shared.uLfolNear.value > 0) m.defines.LENS_NEAR = '';   // the colour pass only: leaves near the camera still cast their shadow
  return { m, dm, u };
}

// far pictures: every tree's mid mesh rendered once (albedo only) into a shared atlas, shown on two crossed cards
function bakeImpostors(renderer, list, tex) {
  const trees = list.filter((s) => s.billboard); if (!trees.length || !renderer) return null;
  const G = Math.ceil(Math.sqrt(trees.length)), TS = 256, size = G * TS;
  const rt = new THREE.WebGLRenderTarget(size, size, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.SRGBColorSpace });
  const scene = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const prev = { target: renderer.getRenderTarget(), auto: renderer.autoClear, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), shadow: renderer.shadowMap.enabled };
  renderer.setRenderTarget(rt); renderer.setClearColor(0x0c1408, 0); renderer.clear(); renderer.autoClear = false; renderer.shadowMap.enabled = false;
  const mats = { bark: new THREE.MeshBasicMaterial({ map: tex.bark, vertexColors: true }), leaf: new THREE.MeshBasicMaterial({ map: tex.leaf, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }), rock: new THREE.MeshBasicMaterial({ map: tex.rock, vertexColors: true }) };
  const out = new Map();
  trees.forEach((s, i) => {
    const parts = s.lods[1]; const box = new THREE.Box3(); for (const p of parts) box.union(p.geometry.boundingBox);
    const w = Math.max(box.max.x - box.min.x, box.max.z - box.min.z, 0.1) * 1.02, h = (box.max.y - Math.max(box.min.y, -0.5)) * 1.02, half = Math.max(w / 2, h / 2);
    const cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2, cy = Math.max(box.min.y, -0.5) + h / 2;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half; cam.position.set(cx, cy, box.max.z + 50); cam.lookAt(cx, cy, cz); cam.updateProjectionMatrix();
    const meshes = parts.map((p) => new THREE.Mesh(p.geometry, mats[p.kind])); scene.add(...meshes);
    const tx = i % G, ty = Math.floor(i / G); rt.viewport.set(tx * TS, ty * TS, TS, TS); rt.scissor.set(tx * TS, ty * TS, TS, TS); rt.scissorTest = true; renderer.setRenderTarget(rt);
    renderer.render(scene, cam); scene.remove(...meshes);
    // two crossed cards in the same square, the picture's uv cell
    const m = new Part('billboard'); const U = { u0: tx / G, v0: ty / G, tw: 1 / G, th: 1 / G }; const ctr = V(0, cy + h * 0.1, 0);
    for (const ax of [V(1, 0, 0), V(0, 0, 1)]) { const b = m.count; for (const [sx, sy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = ax.clone().multiplyScalar((sx - 0.5) * 2 * half).add(V(0, cy - half + sy * 2 * half, 0)); if (ax.x) p.x += cx; else p.z += cz; const n = V().subVectors(p, ctr).normalize().lerp(UP, 0.35).normalize(); m.v(p, n, U.u0 + sx * U.tw, U.v0 + sy * U.th, sy ? 1 : 0.75, 0, 0, 0); } m.i.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    out.set(s, m.geometry(s.height, META[s.name] ? META[s.name].stiff * 0.5 : 0.005));
  });
  rt.scissorTest = false; renderer.setRenderTarget(prev.target); renderer.autoClear = prev.auto; renderer.setClearColor(prev.color, prev.alpha); renderer.shadowMap.enabled = prev.shadow;
  Object.values(mats).forEach((m) => m.dispose());
  return { rt, geos: out };
}

/** Scatter species over the ground with LOD, culling, wind and shadows. See the options at the top of this file. */
export function createFoliage(opts = {}) {
  const o = { area: Infinity, seed: 1, variants: 2, density: 1, viewDistance: 360, lodScale: 1, cellSize: 32, waterLevel: 0, beachHeight: 2.6, highland: 45, shadows: true, translucency: 1,
    buildBudgetMs: 2.5, nearFade: 1.5, ...opts };
  const { scene, renderer, heightAt } = o; if (!scene || !heightAt) throw new Error('createFoliage needs { scene, heightAt(x, z) }');
  const area = typeof o.area === 'number' ? { minX: -o.area / 2, maxX: o.area / 2, minZ: -o.area / 2, maxZ: o.area / 2 } : o.area;
  const slopeOf = o.slopeAt || ((x, z) => Math.hypot(heightAt(x + 0.75, z) - heightAt(x - 0.75, z), heightAt(x, z + 0.75) - heightAt(x, z - 0.75)) / 1.5);
  const terrain = scene.userData?.lensTerrain;
  const biomeOf = o.biomeAt || (terrain && terrain.biomeAt ? terrain.biomeAt : null);
  // exclude: places nothing grows (a house plot, a road): { x, z, radius } | { minX, maxX, minZ, maxZ } | a Box3 | anything with .bounds (a building.js result)
  const exTests = (o.exclude || []).map((e) => { const b = e.isBox3 ? e : e.bounds && e.bounds.isBox3 ? e.bounds : null; const m = o.excludeMargin ?? 1.5;
    if (b) return (x, z) => x > b.min.x - m && x < b.max.x + m && z > b.min.z - m && z < b.max.z + m;
    if (e.radius !== undefined) return (x, z) => Math.hypot(x - (e.x ?? 0), z - (e.z ?? 0)) < e.radius;
    return (x, z) => x > (e.minX ?? -Infinity) && x < (e.maxX ?? Infinity) && z > (e.minZ ?? -Infinity) && z < (e.maxZ ?? Infinity); });
  const excluded = (x, z) => exTests.some((f) => f(x, z));
  const isAlpine = !o.rules && terrain && terrain.preset === 'alpine';
  const rules = o.rules || (isAlpine ? alpineRules({ treeline: (terrain.snowLine ?? 180) + 40, ...o }) : defaultRules(o));
  const tex = textures();
  const group = new THREE.Group(); group.name = 'lens-foliage'; scene.add(group);
  const wind = o.wind || {}; const shared = { uLfolTime: { value: 0 }, uLfolWindDir: { value: new THREE.Vector2(wind.x ?? 1, wind.z ?? 0.35).normalize() }, uLfolWind: { value: wind.strength ?? 1 }, uLfolEye: { value: new THREE.Vector3() }, uLfolTrans: { value: new THREE.Vector3(0.9, 1.0, 0.35).multiplyScalar(o.translucency) }, uLfolBounce: { value: new THREE.Vector3(1.0, 1.0, 0.7) }, uLfolNear: { value: o.nearFade || 0 }, uLfolSnow: { value: o.snow ?? (isAlpine ? 0.55 : 0) } };

  // species used by the rules, built once each
  const byName = new Map(); const spList = [];
  rules.forEach((r, ri) => {
    const mt = typeof r.species === 'string' ? META[r.species] : null;   // a few shapes of each tree and rock; species with colour forms (ti, hibiscus, ginger) get each form
    const nv = mt?.variants ?? (mt && ['tree', 'rock', 'boulder'].includes(mt.cls) ? Math.max(1, o.variants) : 1);
    for (let v = 0; v < nv; v++) {
      const key = typeof r.species === 'string' ? r.species + (v ? '#' + v : '') : r.species.name;
      let e = spList.find((x) => x.key === key);
      if (!e) { const s = typeof r.species === 'string' ? createSpecies(r.species, { seed: o.seed + v * 101, variant: v }) : r.species; byName.set(key, s); e = { key, s, rules: [] }; spList.push(e); }
      e.rules.push({ ...r, where: r.where || (mt && (mt.cls === 'rock' || mt.cls === 'boulder') ? () => true : (x, z, h, sl) => sl < 0.72), density: r.density / nv, index: ri * 16 + v, cseed: ri });
    }
  });
  const imp = bakeImpostors(renderer, spList.map((e) => e.s), tex);
  const cs = o.cellSize; let maxFar = 0;
  for (const e of spList) { const s = e.s; e.near = s.near * o.lodScale; e.mid = s.mid * o.lodScale; e.bill = !!(s.billboard && imp && imp.geos.get(s)); e.far = e.bill ? o.viewDistance : e.mid;
    e.base = [e.near, e.mid, e.far]; e.thin = !(s.trunk > 0); maxFar = Math.max(maxFar, e.far);   // e.thin: no collider, so the quality knob may thin it
    const lodDefs = [[s.lods[0], [e.far * 0.9, e.far]], [s.lods[1], [e.far * 0.9, e.far]]]; if (e.bill) lodDefs.push([[{ kind: 'billboard', geometry: imp.geos.get(s) }], [e.far * 0.88, e.far]]);
    e.lods = lodDefs.map(([parts, fade], li) => { const cap = 64; const attrM = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16), attrC = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); attrM.setUsage(THREE.DynamicDrawUsage); attrC.setUsage(THREE.DynamicDrawUsage);
      const meshes = parts.map((p) => { const mat = makeMaterial(p.kind, tex, shared, fade, p.kind === 'billboard' ? imp.rt.texture : null); const mesh = new THREE.InstancedMesh(p.geometry, mat.m, cap); mesh.instanceMatrix = attrM; mesh.instanceColor = attrC; mesh.customDepthMaterial = mat.dm; mesh.count = 0; mesh.frustumCulled = false;
        mesh.castShadow = mesh.userData.shadow = o.shadows && li === 0 && p.kind !== 'billboard' && s.near > 20; mesh.receiveShadow = true; mesh.name = `${s.name}:${li}:${p.kind}`; group.add(mesh); return { mesh, mat }; });
      return { meshes, attrM, attrC, cap, list: [], count: 0, fadeK: fade[0] / e.far }; }); }

  // the quality knob: density of the small plants, draw / LOD distances, and (from the second step) shadows from the nearest band only
  let densK = 1, rebuild = false;
  const knob = registerKnob({ name: 'foliage', order: 20, levels: [1, 0.75, 0.5, 0.3], apply: (v, i) => {
    densK = v; maxFar = 0;
    for (const e of spList) {
      [e.near, e.mid, e.far] = e.base.map((d) => d * v); maxFar = Math.max(maxFar, e.far);
      e.lods.forEach((l, li) => { for (const { mesh, mat } of l.meshes) { mat.u.uLfolFade.value.set(e.far * l.fadeK, e.far); mesh.castShadow = mesh.userData.shadow && (i === 0 || li === 0); } });
    }
    rebuild = true;                                                     // the lists are rebuilt on the next update
  } });

  // cells: generated on demand, per species, from a seed of their own (the same place always grows the same plants)
  const cells = new Map(); let frame = 0; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  function cellAt(ix, iz) { const key = ix * 100003 + iz; let c = cells.get(key); if (c) return c; const x0 = ix * cs, z0 = iz * cs; let lo = Infinity, hi = -Infinity; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]) { const h = heightAt(x0 + a * cs, z0 + b * cs); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    c = { ix, iz, x0, z0, box: new THREE.Box3(V(x0 - 14, lo - 4, z0 - 14), V(x0 + cs + 14, hi + 42, z0 + cs + 14)), data: new Array(spList.length), used: 0 }; cells.set(key, c); return c; }
  function generate(c, si) {
    const e = spList[si], mats = [], cols = [];
    for (const r of e.rules) {
      const R = rng(ihash(c.ix * 7 + 3, c.iz * 13 + 5, r.index * 31 + o.seed * 977)); const expect = r.density * o.density * cs * cs / 100; let n = Math.floor(expect); if (R() < expect - n) n++;
      const sc = r.scale || e.s.scale, clumpK = r.clump ?? 0.4;
      for (let k = 0; k < n; k++) {
        const x = c.x0 + R() * cs, z = c.z0 + R() * cs, rs = R(), rr = R(), rt = R(), rc = R(), rk = R(), rd = R();
        if (x < area.minX || x > area.maxX || z < area.minZ || z > area.maxZ) continue;
        if (excluded(x, z)) continue;
        if (clumpK > 0) { const cn = vnoise(x / (e.s.radius * 6 + 8), z / (e.s.radius * 6 + 8), r.cseed + 101) * 0.7 + vnoise(x / 9, z / 9, r.cseed + 202) * 0.3; if (rk > (1 - clumpK) + clumpK * sstep(0.35, 0.62, cn) * 1.6) continue; }
        const h = heightAt(x, z); const slope = slopeOf(x, z); const biome = biomeOf ? biomeOf(x, z) : undefined;
        if (!r.where || !r.where(x, z, h, slope, biome)) continue;
        const s = sc[0] + (sc[1] - sc[0]) * rs * rs; let yaw = rr * Math.PI * 2;
        if (r.faceDownhill) { const gx = heightAt(x + 1.5, z) - heightAt(x - 1.5, z), gz = heightAt(x, z + 1.5) - heightAt(x, z - 1.5); if (gx * gx + gz * gz > 1e-6) yaw = Math.atan2(gz, -gx) + (rr - 0.5) * 1.4; }
        const tilt = e.s.trunk > 0 && META[e.s.name]?.cls === 'tree' ? 0.06 : META[e.s.name]?.stiff === 0 ? 0.25 : 0.12;
        eul.set((rt - 0.5) * tilt, yaw, (rd - 0.5) * tilt, 'YXZ'); q.setFromEuler(eul); pos.set(x, h - 0.12 * s - slope * 0.25 * Math.min(s, 2), z); scl.set(s, s, s); m4.compose(pos, q, scl); mats.push(...m4.elements);
        const v = 0.85 + rc * 0.3, hue = (rd - 0.5) * 0.22, dry = rk < 0.12 ? 0.15 : 0; const tn = r.tint || [1, 1, 1];
        cols.push(v * (1 + hue + dry) * tn[0], v * (1 + dry * 0.4) * tn[1], v * (1 - hue * 1.5 - dry * 0.8) * tn[2]);
      }
    }
    // a random order (from the cell's seed), so drawing the first k of them thins the patch evenly
    const n = mats.length / 16, ord = Array.from({ length: n }, (_, k) => k), rank = ord.map((k) => ihash(k, c.ix * 31 + si, c.iz * 17 + o.seed));
    ord.sort((a, b) => rank[a] - rank[b]);
    const M = new Float32Array(n * 16), Cc = new Float32Array(n * 3);
    ord.forEach((k, j) => { for (let t = 0; t < 16; t++) M[j * 16 + t] = mats[k * 16 + t]; for (let t = 0; t < 3; t++) Cc[j * 3 + t] = cols[k * 3 + t]; });
    return (c.data[si] = { n, m: M, c: Cc });
  }

  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(); const lastPos = new THREE.Vector3(1e9, 0, 0), lastDir = new THREE.Vector3(), dir = new THREE.Vector3(); let drawn = 0;
  const pending = []; let nPending = 0, more = false;                    // cells still to plant, nearest first (time-sliced: buildBudgetMs a frame)
  const use = (e, li, d) => { const k = e.thin && densK < 1 ? Math.ceil(d.n * densK) : d.n; if (!k) return; const l = e.lods[li]; l.list.push(d, k); l.count += k; };
  function refresh(camera, all = false, budgetMs = o.buildBudgetMs) {
    rebuild = false;
    frame++; camera.updateMatrixWorld(); pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pv);
    const cx = camera.position.x, cz = camera.position.z; for (const e of spList) for (const l of e.lods) { l.list.length = 0; l.count = 0; }
    const i0 = Math.floor((Math.max(area.minX, cx - maxFar)) / cs), i1 = Math.floor((Math.min(area.maxX, cx + maxFar)) / cs), j0 = Math.floor((Math.max(area.minZ, cz - maxFar)) / cs), j1 = Math.floor((Math.min(area.maxZ, cz + maxFar)) / cs);
    for (let ix = i0; ix <= i1; ix++) for (let iz = j0; iz <= j1; iz++) {
      const dx = Math.max(ix * cs - cx, 0, cx - (ix + 1) * cs), dz = Math.max(iz * cs - cz, 0, cz - (iz + 1) * cs); const dist = Math.hypot(dx, dz); if (dist > maxFar) continue;
      const c = cellAt(ix, iz); if (dist > cs * 1.5 && !frustum.intersectsBox(c.box)) continue; c.used = frame;
      for (let si = 0; si < spList.length; si++) { const e = spList[si]; if (dist > e.far) continue; const li = dist < e.near ? 0 : (dist < e.mid || !e.bill) ? 1 : 2;
        const d = c.data[si]; if (d) { use(e, li, d); continue; }
        const p = pending[nPending] || (pending[nPending] = {}); nPending++; p.c = c; p.si = si; p.li = li; p.dist = dist; }
    }
    if (nPending) {                                                       // plant the nearest missing cells within the frame's budget
      const list = pending.slice(0, nPending).sort((a, b) => a.dist - b.dist), end = performance.now() + budgetMs; let k = 0;
      for (; k < list.length && (all || k === 0 || performance.now() < end); k++) { const p = list[k]; use(spList[p.si], p.li, generate(p.c, p.si)); }
      more = k < list.length; nPending = 0;
    } else more = false;
    drawn = 0;
    for (const e of spList) for (const l of e.lods) {
      if (l.count > l.cap) { l.cap = Math.ceil(l.count * 1.5); l.attrM = new THREE.InstancedBufferAttribute(new Float32Array(l.cap * 16), 16); l.attrC = new THREE.InstancedBufferAttribute(new Float32Array(l.cap * 3), 3); l.attrM.setUsage(THREE.DynamicDrawUsage); l.attrC.setUsage(THREE.DynamicDrawUsage); for (const { mesh } of l.meshes) { mesh.instanceMatrix = l.attrM; mesh.instanceColor = l.attrC; } }
      let off = 0; for (let j = 0; j < l.list.length; j += 2) { const d = l.list[j], k = l.list[j + 1]; l.attrM.array.set(k < d.n ? d.m.subarray(0, k * 16) : d.m, off * 16); l.attrC.array.set(k < d.n ? d.c.subarray(0, k * 3) : d.c, off * 3); off += k; }
      l.attrM.clearUpdateRanges(); l.attrM.addUpdateRange(0, off * 16); l.attrM.needsUpdate = true; l.attrC.clearUpdateRanges(); l.attrC.addUpdateRange(0, off * 3); l.attrC.needsUpdate = true;
      for (const { mesh } of l.meshes) mesh.count = off; drawn += off;
    }
    if (cells.size > 6000) for (const [k, c] of cells) if (frame - c.used > 120) cells.delete(k);
    lastPos.copy(camera.position); camera.getWorldDirection(lastDir);
  }

  return {
    group, species: Object.fromEntries(byName),
    /** Every frame: wind time, and the instance lists when the camera has moved or turned enough. */
    update(dt, camera) {
      shared.uLfolTime.value += dt; if (!camera) return; shared.uLfolEye.value.copy(camera.position);
      camera.getWorldDirection(dir); if (more || rebuild || camera.position.distanceToSquared(lastPos) > 4 || dir.dot(lastDir) < 0.9985) refresh(camera, false, frame === 0 ? Math.max(o.buildBudgetMs, 10) : o.buildBudgetMs);
    },
    setWind(x, z, strength = shared.uLfolWind.value) { shared.uLfolWindDir.value.set(x, z).normalize(); shared.uLfolWind.value = strength; },
    setSnow(amount) { shared.uLfolSnow.value = clamp(amount, 0, 1); },
    /** Trunks and rocks around (x, z) within r: [{ x, z, radius, species }]. */
    collidersNear(x, z, r) {
      const out = []; for (let ix = Math.floor((x - r - 4) / cs); ix <= Math.floor((x + r + 4) / cs); ix++) for (let iz = Math.floor((z - r - 4) / cs); iz <= Math.floor((z + r + 4) / cs); iz++) {
        const c = cellAt(ix, iz); spList.forEach((e, si) => { if (!(e.s.trunk > 0)) return; const d = c.data[si] || generate(c, si); for (let k = 0; k < d.n; k++) { const m = d.m, b = k * 16; const s = Math.hypot(m[b], m[b + 1], m[b + 2]); const px = m[b + 12], pz = m[b + 14]; if (Math.hypot(px - x, pz - z) < r + e.s.trunk * s + (e.s.axis ? Math.hypot(e.s.axis.x, e.s.axis.z) * s : 0)) {
          const it = { x: px, z: pz, y: m[b + 13], height: (e.s.height || 10) * s, radius: e.s.trunk * s, species: e.s.name }, ax = e.s.axis;
          if (ax) { it.start = { x: px, y: m[b + 13], z: pz }; it.end = { x: m[b] * ax.x + m[b + 4] * ax.y + m[b + 8] * ax.z + px, y: m[b + 1] * ax.x + m[b + 5] * ax.y + m[b + 9] * ax.z + m[b + 13], z: m[b + 2] * ax.x + m[b + 6] * ax.y + m[b + 10] * ax.z + pz }; }
          out.push(it); } } }); }
      return out;
    },
    refresh(camera) { if (camera) refresh(camera, true); else lastPos.set(1e9, 0, 0); },
    stats() { return { instances: drawn, cells: cells.size, species: spList.length, pending: more }; },
    dispose() { knob.off(); scene.remove(group); for (const e of spList) for (const l of e.lods) for (const { mesh, mat } of l.meshes) { mesh.dispose(); mat.m.dispose(); mat.dm.dispose(); } for (const s of byName.values()) for (const lod of s.lods) for (const p of lod) p.geometry.dispose(); if (imp) { imp.rt.dispose(); imp.geos.forEach((g) => g.dispose()); } cells.clear(); },
  };
}
