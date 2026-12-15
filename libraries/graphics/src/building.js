/**
 * lens-graphics/building.js: procedural architecture you can walk into, for three.js r160 and later (runs on 0.186.1). No downloads.
 *
 * One call builds a whole house from a floor plan: storeys of rooms (rectangles), walls with real thickness split around their openings (window reveals,
 * frames, mullions, sills, glass that reflects the sky by day and shows the lit rooms at night), slabs with ceilings, stairs between floors with railings,
 * roofs (hip, gable, flat with parapet, shed, pagoda) with eaves, fascia and soffits, chimneys, decks, porches, pergolas, balconies, a roof terrace, furniture
 * made per room type (living, kitchen, dining, bedroom, bath, office, hall, shop), doors that swing or slide, warm interior and path lights at dusk, colliders
 * and room queries. Materials are lens materials.js PBR (wood grain, plaster, brick, stone, tiles, metal) at a texture size set by settings.js quality.
 * Geometry is merged per material (an average house is ~40 draw calls), interiors are hidden when far, a plain shell stands in beyond `lod.far`.
 *
 * The villa scene (a hillside house with deck, pergola, roof terrace, furnished floors, F to open doors, walls and furniture you bump into):
 *   import { createBuilding, levelGround } from 'lens-graphics/building.js';
 *   const ground = levelGround(hillHeight, { kind: 'villa', position: [0, 0, 0] });              // the hill with a flat pad under the house and its deck
 *   const terrain = createTerrain({ renderer, scene, camera, height: ground });                  // terrain, grass, hero and house all read `ground`
 *   const world = createCollisionWorld({ heightAt: ground });                                     // collide.js
 *   const house = createBuilding({ renderer, scene, sky, heightAt: ground, world, kind: 'villa', position: [0, 0, 0] });
 *   grass.exclude({ polygon: house.footprint });                                                  // no blades through the floor
 *   const hero = createCharacter({ scene, heightAt: ground, world, position: house.entrance.position.toArray(), heading: house.entrance.heading });
 *   const cam = createFollowCamera({ camera, target: hero, heightAt: ground, world, dom: renderer.domElement });   // the house is in `world`: the camera stays out of it
 *   addEventListener('keydown', (e) => { if (e.code === 'KeyF') house.doorNear(hero.position, 2)?.toggle(); });   // house.doors.front.open()
 *   // every frame: house.update(dt, camera);                                                     // doors, lights at dusk from the sky, LOD
 *   house.interiorAt(camera.position);   // { inside: true, room: 'living', type, storey, floor, ceiling } or { inside: false }: pull the camera in
 *   const town = createTown({ renderer, scene, sky, heightAt, kinds: ['cottage', 'shop', 'cabin'], count: 9, layout: 'street' });
 * The modern villa (flat floating roofs, glass walls, a pool set into the deck, pergola, roof terrace, soffit downlights and pool lamps at night) is the
 * same call with kind: 'modern' (also 'modern villa'); give levelGround the same options so it digs the pool's pit:
 *   const ground = levelGround(islandHeight, { kind: 'modern', position: [40, 0, -10], rotation: 0.6 });
 *   const villa = createBuilding({ renderer, scene, sky, heightAt: ground, world, kind: 'modern', position: [40, 0, -10], rotation: 0.6 });
 * Spawn heroes at `house.entrance` (outside the front door, off the decks, pool and pergola, with 6 m of free line behind it for a follow camera),
 * never at the house's position (that is inside the living room). Construction takes tens of milliseconds: the baked textures stream in over the next
 * frames (stand-ins of the same colour first); `house.ready` turns true when all are in (wait for it before a screenshot).
 *
 * createBuilding options (all optional except scene and renderer or materials): kind ('villa' | 'beach' | 'cabin' | 'cottage' | 'farmhouse' | 'barn' |
 *   'japanese' | 'mediterranean' | 'medieval' | 'shop' | 'apartment' | 'tower' | 'temple' | 'lighthouse' | 'modern', 'villa'; plain words like 'modern villa',
 *   'log cabin', 'beach house' work too), position ([0, 0, 0]: x, z used; y comes
 *   from heightAt), rotation (0, radians about Y; the front faces +Z before rotation), seed (1), heightAt ((x, z) => y: the building stands levelled on the
 *   highest ground under it, foundation down to the lowest, steps down at the doors, posts under decks), sky (createSky: lights come on at dusk),
 *   materials (a createMaterials, made if missing), quality (createQuality; default currentQuality(): texture size, light count, furniture detail),
 *   world (a collide.js world to join), interior (true: rooms, furniture, interior lights), furnish (true), lights ('auto': on at dusk with a sky, else off;
 *   true | false), maxLights (real PointLights for this building: by quality 2 / 4 / 6 / 8; the rest of the rooms glow through emissive lamps and windows),
 *   textures ('stream': stand-ins first, baked materials swapped in a few per frame | 'now': bake all before returning), bakeMs (4: time per frame for that),
 *   lightPool (a shared light pool from createTown), lod ({ interior: 70, far: 260 } metres; false: always full), shadows (true), name (kind),
 *   palette ({ wall, wall2, trim, frame, roof, deck, floor, paint, accent, plinth } each a material spec: a materials.js name or [name, { color, ... }]),
 *   and plan overrides: storeys (count, preset's), width / depth (metres, preset's), storeyHeight, roof ({ type: 'hip' | 'gable' | 'flat' | 'shed' |
 *   'pagoda' | 'cone', pitch (degrees), overhang (m), ridge: 'x' | 'z' }), windows ('full' | 'punched' | 'ribbon' | 'tall' | 'shoji' | 'shop', per side
 *   { front, back, left, right }), deck, pergola, porch, terrace, chimney, balcony, pool (each true/false or a spec; pool: { rect: [x0, z0, x1, z1] inside
 *   the deck, depth: 1.5 }; a flat roof with overhang > 0 floats past the walls with a soffit and downlights), or a whole plan:
 *   plan = { wall: 0.28, inner: 0.12, plinth: 0.35, slab: 0.3, storeys: [{ height: 3.2, rect: [x0, z0, x1, z1], rooms: [{ name, type, rect }], windows }],
 *            doors: [{ name, storey, side: 'front' | 'back' | 'left' | 'right', at (m along the wall, centre), width, height, kind: 'hinged' | 'sliding' }],
 *            stairs: [{ storey, rect: [x0, z0, x1, z1], dir: '+x' | '-x' | '+z' | '-z' }], roof, deck, pergola, porch, chimney, terrace, balcony,
 *            furnishStoreys (furnish only the lowest N storeys; towers use 3 so a 12-storey block stays fast) }.
 *   Room types: living, kitchen, dining, bed, bath, office, hall, landing, shop, store (types not listed get no furniture).
 * Returned: { object (Group in the scene), kind, plan, doors (array, and doors[name]: { name, kind, position (world), isOpen, open(), close(), toggle(),
 *   object }), doorNear(position, radius = 2) -> door | null, interiorAt(position) -> { inside, room, type, storey, rect, floor, ceiling },
 *   colliders (kit-style hints in object space: walls, floors, stairs as steps, furniture, railings; closed doors are in collidersNear),
 *   collidersNear(x, z, r) (world hints, for collide.js), floorAt(x, z, y) (highest walkable top at or below y + 0.55, or the ground),
 *   blocked(from, to, { radius: 0.3, height: 1.7, step: 0.55 }) (true when a body moving from -> to would hit a wall, closed door or furniture),
 *   solidAt(point, radius = 0) (camera collision), footprint ([[x, z], ...] world polygon of the house, decks and pergola: grass.exclude({ polygon })), groundAt(x, z) (the levelled pad near the house, else heightAt), colliderMeshes() (invisible boxes for
 *   physics.js), entrance (also spawn: { position (world, on the ground), heading (radians: faces the door), facing (Vector3), door (name), camera (a
 *   free spot 5 m behind and 2.2 m up) }), ready (true when every baked texture is in), setLights(on | 'auto'), lightsOn, night (0..1), rooms, bounds
 *   (world Box3), update(dt, camera), dispose() }.
 * createTown({ renderer, scene, sky, heightAt, kinds, count: 8, layout: 'street' | 'village' | 'grid', spacing (street: the gap between two buildings is spacing - 14 m, 7 m when left out; grid: metres between
 *   plot centres, 28; village: unused), radius (village: metres from the green's centre to the houses, max(24, count x 5.5)), origin: [0, 0], seed, maxLights: by
 *   quality, ...createBuilding options }) -> { buildings, doors, doorNear, interiorAt, collidersNear, floorAt, blocked, solidAt, update, dispose }.
 * levelGround(heightAt, createBuilding options + { margin: 2.5, blend: 9 }) -> (x, z) => y with a flat pad under the building (.pad = { y, polygon }).
 * levelTerrain(terrain, createBuilding options) -> pad height: the same pad cut into a lens terrain (island presets); then heightAt: terrain.heightAt.
 * placeBuildings(heightAt, { count, layout, spacing, origin, seed, seaLevel (terrain's, else 0), minAboveSea (0.8), maxSlope (3.5 m rise across a lot) }) ->
 *   [{ position: [x, y, z], rotation }] (the town's placement alone: a lot in the sea or on a slope moves to the nearest dry, level spot clear of the others).
 * BUILDING_KINDS lists the kinds. Strongest: villa, modern, cabin, cottage, shop (deepest detail), then mediterranean, japanese, farmhouse.
 * Shader patches use the prefix lbld (vLbldGlow, uLbldGlow) so they never clash with other parts' patches; their output is clamped and NaN-guarded.
 *
 * API: createBuilding({ renderer, scene (required), sky, heightAt, world, kind: 'villa' | 'beach' | 'cabin' | 'cottage' | 'farmhouse' | 'barn' | 'modern' ..., position: [x, y, z],
 *   rotation, interior: true, furnish: true, lights: 'auto' }) -> house { object, kind, doors, doorNear(pos, r) -> door | null, interiorAt(pos) -> { inside, room, storey },
 *   colliders, collidersNear(x, z, r), floorAt(x, z, y), blocked(from, to, opts) -> bool, solidAt(point, r), footprint, groundAt(x, z),
 *   entrance { position, heading, door, camera } (spawn here), setLights(on | 'auto'), bounds, update(dt, camera), dispose() }
 *   levelGround(heightAt, same options as createBuilding + { margin, blend }) -> (x, z) => y (a FUNCTION: the ground with a flat pad under the building; .pad = { y, polygon })
 *   levelTerrain(terrain, createBuilding options) -> pad height (cut into a lens terrain)
 *   placeBuildings(heightAt, { count, layout, spacing, origin, seed }) -> [{ position: [x, y, z], rotation }]
 *   createTown({ renderer, scene, sky, heightAt, kinds, count: 8, layout: 'street' | 'village' | 'grid' }) -> { buildings, doors, doorNear, interiorAt, collidersNear, floorAt, blocked, solidAt, update, dispose }
 */
import * as THREE from 'three';
import { createMaterials, materialColor } from './materials.js';
import { currentQuality, registerKnob } from './settings.js';

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// small helpers
const rng = (seed) => { let s = (Math.abs(Math.floor(seed * 9973)) ^ 0x9e3779b9) >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const col = (hex) => new THREE.Color(hex);
const WHITE = new THREE.Color(1, 1, 1);
const SIDES = ['front', 'back', 'left', 'right'];

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// the mesher: buckets of triangles per material key, written with a current transform (offset + turn about Y)
class Bucket {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.g = []; this.i = []; }
  get count() { return this.p.length / 3; }
}
class Mesher {
  constructor() { this.b = new Map(); this.x = 0; this.y = 0; this.z = 0; this.cs = 1; this.sn = 0; this.color = WHITE; this.glow = 0; this.stack = []; }
  bucket(k) { let b = this.b.get(k); if (!b) this.b.set(k, (b = new Bucket())); return b; }
  push() { this.stack.push([this.x, this.y, this.z, this.cs, this.sn, this.color, this.glow]); return this; }
  pop() { [this.x, this.y, this.z, this.cs, this.sn, this.color, this.glow] = this.stack.pop(); return this; }
  at(x, y, z, rot = 0) { // move the frame (local to the current frame)
    const wx = this.x + this.cs * x + this.sn * z, wz = this.z - this.sn * x + this.cs * z;
    const a = Math.atan2(this.sn, this.cs) + rot; this.x = wx; this.y += y; this.z = wz; this.cs = Math.cos(a); this.sn = Math.sin(a); return this;
  }
  tint(c) { this.color = c && c.isColor ? c : (c == null ? WHITE : col(c)); return this; }
  // one vertex: local position -> frame
  v(b, px, py, pz, nx, ny, nz, u, w) {
    b.p.push(this.x + this.cs * px + this.sn * pz, this.y + py, this.z - this.sn * px + this.cs * pz);
    b.n.push(this.cs * nx + this.sn * nz, ny, -this.sn * nx + this.cs * nz);
    b.uv.push(u, w); const c = this.color; b.c.push(c.r, c.g, c.b); b.g.push(this.glow);
  }
  // a quad a b c d (counter-clockwise seen from the front), normal n, uvs
  quad(k, a, b2, c, d, n, uvs) {
    const b = this.bucket(k), o = b.count, keep = this.color; if (keep === WHITE && this.kt && this.kt[k] != null) this.color = col(this.kt[k]);
    this.v(b, a[0], a[1], a[2], n[0], n[1], n[2], uvs[0], uvs[1]); this.v(b, b2[0], b2[1], b2[2], n[0], n[1], n[2], uvs[2], uvs[3]);
    this.v(b, c[0], c[1], c[2], n[0], n[1], n[2], uvs[4], uvs[5]); this.v(b, d[0], d[1], d[2], n[0], n[1], n[2], uvs[6], uvs[7]);
    b.i.push(o, o + 1, o + 2, o, o + 2, o + 3); this.color = keep;
  }
  // a planar polygon (convex or fan-able) with uvs from a function (p) -> [u, v]
  poly(k, pts, uvf, flip = false) {
    const b = this.bucket(k), o = b.count;
    const e1 = new THREE.Vector3().subVectors(new THREE.Vector3(...pts[1]), new THREE.Vector3(...pts[0]));
    const e2 = new THREE.Vector3().subVectors(new THREE.Vector3(...pts[2]), new THREE.Vector3(...pts[0]));
    const n = e1.cross(e2).normalize(); if (flip) n.negate();
    for (const p of pts) { const [u, w] = uvf(p); this.v(b, p[0], p[1], p[2], n.x, n.y, n.z, u, w); }
    for (let j = 1; j < pts.length - 1; j++) flip ? b.i.push(o, o + j + 1, o + j) : b.i.push(o, o + j, o + j + 1);
  }
  // an axis-aligned box in the frame: centre, size; mat is a key or (face) => key; faces 'px','nx','py','ny','pz','nz'; opts.swap: vertical boards (u = y)
  // uvs in metres from frame-local coordinates (continuous across neighbouring boxes); opts.skip: faces to leave out
  box(mat, cx, cy, cz, sx, sy, sz, o = {}) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const k = (f) => (typeof mat === 'function' ? mat(f) : mat), sw = o.swap, sk = o.skip || '';
    const ou = o.u || 0, ov = o.v || 0;
    const F = (f, a, b, c, d, n, uvs) => { if (sk.includes(f)) return; const key = k(f); if (key) this.quad(key, a, b, c, d, n, uvs); };
    const uvZY = (za, zb, ya, yb) => (sw ? [ya + ov, -za - ou, ya + ov, -zb - ou, yb + ov, -zb - ou, yb + ov, -za - ou] : [za + ou, ya + ov, zb + ou, ya + ov, zb + ou, yb + ov, za + ou, yb + ov]);
    F('px', [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], uvZY(-z1, -z0, y0, y1));
    F('nx', [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], uvZY(z0, z1, y0, y1));
    F('pz', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], uvZY(x0, x1, y0, y1));
    F('nz', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], uvZY(-x1, -x0, y0, y1));
    F('py', [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], o.swapY ? [-z1, -x0, -z1, -x1, -z0, -x1, -z0, -x0] : [x0 + ou, -z1, x1 + ou, -z1, x1 + ou, -z0, x0 + ou, -z0]);
    F('ny', [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [x0 + ou, z0, x1 + ou, z0, x1 + ou, z1, x0 + ou, z1]);
  }
  // a box turned about Y by a (for braces / angled parts): built in a pushed frame
  rbox(mat, cx, cy, cz, sx, sy, sz, a, o) { this.push().at(cx, cy, cz, a); this.box(mat, 0, 0, 0, sx, sy, sz, o); this.pop(); }
  // a box tilted about its local Z by t (diagonal braces, rafters): build from two end points in the frame's XY plane at depth z
  beam(mat, x0, y0, x1, y1, z, w, d) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, nx = -uy, ny = ux, hw = w / 2, hd = d / 2;
    const P = (s, t, q) => [x0 + ux * s + nx * t, y0 + uy * s + ny * t, z + q];
    const A = P(0, -hw, hd), B = P(L, -hw, hd), C = P(L, hw, hd), D = P(0, hw, hd), A2 = P(0, -hw, -hd), B2 = P(L, -hw, -hd), C2 = P(L, hw, -hd), D2 = P(0, hw, -hd);
    const uv = (l, h) => [0, 0, l, 0, l, h, 0, h];
    this.quad(mat, A, B, C, D, [0, 0, 1], uv(L, w)); this.quad(mat, B2, A2, D2, C2, [0, 0, -1], uv(L, w));
    this.quad(mat, D, C, C2, D2, [nx, ny, 0], uv(L, d)); this.quad(mat, A2, B2, B, A, [-nx, -ny, 0], uv(L, d));
  }
  // a cylinder along axis 'y' | 'x' | 'z' centred at c; uv u around (metres), v along
  cyl(mat, cx, cy, cz, r, h, seg = 12, axis = 'y', caps = true, r2 = r) {
    const b = this.bucket(mat); const map = (a, s, t) => (axis === 'y' ? [cx + a, cy + s, cz + t] : axis === 'x' ? [cx + s, cy + a, cz + t] : [cx + a, cy + t, cz + s]);
    const nm = (a, s, t) => (axis === 'y' ? [a, s, t] : axis === 'x' ? [s, a, t] : [a, t, s]);
    const o = b.count, slope = (r - r2) / h;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2, ca = Math.cos(t), sa = Math.sin(t), nl = Math.hypot(1, slope);
      const p0 = map(ca * r, -h / 2, sa * r), p1 = map(ca * r2, h / 2, sa * r2), n = nm(ca / nl, slope / nl, sa / nl);
      this.v(b, ...p0, ...n, 0, t * r); this.v(b, ...p1, ...n, h, t * r);
    }
    for (let i = 0; i < seg; i++) { const a = o + i * 2; axis !== 'y' ? b.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) : b.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    if (caps) for (const [sgn, rr] of [[-1, r], [1, r2]]) {
      if (rr <= 0) continue; const c0 = b.count; const n = nm(0, sgn, 0); const pc = map(0, sgn * h / 2, 0);
      this.v(b, ...pc, ...n, 0, 0);
      for (let i = 0; i <= seg; i++) { const t = (i / seg) * Math.PI * 2; const p = map(Math.cos(t) * rr, sgn * h / 2, Math.sin(t) * rr); this.v(b, ...p, ...n, Math.cos(t) * rr, Math.sin(t) * rr); }
      for (let i = 0; i < seg; i++) { const flip = (sgn > 0) !== (axis !== 'y'); flip ? b.i.push(c0, c0 + i + 2, c0 + i + 1) : b.i.push(c0, c0 + i + 1, c0 + i + 2); }
    }
  }
  // a lathe: profile [[r, y], ...] from bottom to top about the Y axis at (cx, cy, cz)
  lathe(mat, cx, cy, cz, prof, seg = 16) {
    const b = this.bucket(mat), o = b.count, n = prof.length;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2, ca = Math.cos(t), sa = Math.sin(t);
      for (let j = 0; j < n; j++) {
        const [r, y] = prof[j], [r0, y0] = prof[Math.max(0, j - 1)], [r1, y1] = prof[Math.min(n - 1, j + 1)];
        let dr = r1 - r0, dy = y1 - y0; const l = Math.hypot(dr, dy) || 1; dr /= l; dy /= l;
        this.v(b, cx + ca * r, cy + y, cz + sa * r, ca * dy, -dr, sa * dy, t / (Math.PI * 2), y);
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < n - 1; j++) { const a = o + i * n + j, c = a + n; b.i.push(a, a + 1, c, a + 1, c + 1, c); }
  }
  // a rounded box (cushions, mattresses): size, corner radius, rounding steps
  rounded(mat, cx, cy, cz, sx, sy, sz, r, st = 3) {
    const b = this.bucket(mat); const h = [sx / 2, sy / 2, sz / 2]; r = Math.min(r, h[0], h[1], h[2]) * 0.999;
    const ticks = (hh) => { const a = []; for (let k = 0; k <= st; k++) a.push(-hh + r - r * Math.cos((k / st) * Math.PI / 2)); a.push(0); for (let k = st; k >= 0; k--) a.push(hh - r + r * Math.cos((k / st) * Math.PI / 2)); return a.filter((v, i, arr) => i === 0 || Math.abs(v - arr[i - 1]) > 1e-5); };
    const T = h.map(ticks);
    const faces = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]]; // [axis normal, u axis, v axis, sign]
    for (const [na, ua, va, sg] of faces) {
      const o = b.count, U = T[ua], V = T[va];
      for (const vv of V) for (const uu of U) {
        const p = [0, 0, 0]; p[na] = sg * h[na]; p[ua] = uu; p[va] = vv;
        const q = p.map((c, i) => clamp(c, -h[i] + r, h[i] - r)); let d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
        const l = Math.hypot(...d); if (l < 1e-6) { d = [0, 0, 0]; d[na] = sg; } else d = d.map((c) => c / l);
        this.v(b, cx + q[0] + d[0] * r, cy + q[1] + d[1] * r, cz + q[2] + d[2] * r, d[0], d[1], d[2], (uu + h[ua]), (vv + h[va]));
      }
      const nu = U.length;
      for (let j = 0; j < V.length - 1; j++) for (let i = 0; i < nu - 1; i++) {
        const a = o + j * nu + i, c = a + nu; const flip = (sg > 0) === ((na + 1) % 3 === ua);
        flip ? b.i.push(a, a + 1, c + 1, a, c + 1, c) : b.i.push(a, c + 1, a + 1, a, c, c + 1);
      }
    }
  }
  // finish: one Mesh per bucket with the material from mat(key)
  build(matOf, group, o = {}) {
    const meshes = [];
    for (const [k, b] of this.b) {
      if (!b.i.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
      if (k === 'glass' || k === 'paper') g.setAttribute('lbldGlow', new THREE.Float32BufferAttribute(b.g, 1));
      g.setIndex(b.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(b.i, 1) : new THREE.Uint16BufferAttribute(b.i, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new THREE.Mesh(g, matOf(k)); m.name = k;
      const glassy = k === 'glass' || k === 'paper' || k === 'pool' || k === 'poolwater';
      m.castShadow = o.cast !== false && !glassy && k !== 'lamp' && k !== 'pool'; m.receiveShadow = o.receive !== false && k !== 'pool';
      if (k === 'pool' || glassy) m.renderOrder = k === 'pool' ? 3 : 2;
      group.add(m); meshes.push(m);
    }
    this.b.clear(); return meshes;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// materials: lens materials.js PBR by spec; vertex colours tint them (one texture set serves every colour of fabric, paint, books)
const MAT_SPECS = {
  plaster: ['plaster', { color: 0xf0ede6, color2: 0xd9d2c4, normalScale: 0.8 }],
  plaster_warm: ['plaster', { color: 0xeee2cc, color2: 0xd2bf9c }],
  stucco: ['plaster', { color: 0xf6f3ee, color2: 0xe2dbd0, normalScale: 1.3, scale: 0.6 }],
  cladding: ['planks', { color: 0x40352d, color2: 0x1c1612, swap: true, scale: 1.25 }],
  cladding_cedar: ['planks', { color: 0xa87a52, color2: 0x6a4428, swap: true, scale: 1.1 }],
  clapboard: ['planks', { color: 0xf2f0ea, color2: 0xcfcac0, scale: 1.4, normalScale: 1.4 }],
  boards_red: ['planks', { color: 0x8e2a1e, color2: 0x4a120c, swap: true, scale: 1.6 }],
  boards_grey: ['planks', { color: 0x8a8378, color2: 0x4a453e, swap: true, scale: 1.3 }],
  logs: ['wood', { color: 0x9a6a40, color2: 0x5a3818 }],
  brick: ['brick', {}],
  brick_red: ['brick', { color: 0x9a4a32, color2: 0xa8a090 }],
  brick_yellow: ['brick', { color: 0xb89a6a, color2: 0x8a8070 }],
  stone: ['cobble', { color: 0x9a9284, color2: 0x6e665a, scale: 0.7, normalScale: 1.4 }],
  stone_light: ['stone', { color: 0xc9bfae, color2: 0x9a907e }],
  concrete: ['concrete', { color: 0xa8a49c, color2: 0x8a867e }],
  coping: ['stone', { color: 0xe2ddd2, color2: 0xc4bcae, normalScale: 0.6, scale: 0.6 }],
  concrete_dark: ['concrete', { color: 0x6e6b66, color2: 0x55524d }],
  timber: ['wood', { color: 0x4a3524, color2: 0x24170e }],
  timber_light: ['wood', { color: 0xb08a5e, color2: 0x7a5a38 }],
  vermilion: ['wood', { color: 0xb8321e, color2: 0x7a1a0e, normalScale: 0.4 }],
  wood: ['wood', { color: 0x9a7048, color2: 0x5a3a20 }],
  oak: ['wood', { color: 0xc49a6c, color2: 0x8a6440 }],
  walnut: ['wood', { color: 0x5e3e26, color2: 0x2e1c10 }],
  deck: ['planks', { color: 0x9a7452, color2: 0x5a3e26, scale: 0.9 }],
  floor: ['planks', { color: 0xc4a07a, color2: 0x8e6a48, scale: 1.1, normalScale: 0.7 }],
  floor_dark: ['planks', { color: 0x6a4a32, color2: 0x3a2618, scale: 1.1, normalScale: 0.7 }],
  tatami: ['fabric', { color: 0xc8c08a, color2: 0x9a9060, scale: 4 }],
  tile: ['marble', { color: 0xe8e4dc, color2: 0x8a8580, scale: 0.8 }],
  marble: ['marble', { color: 0xf0eee8, color2: 0x6a6660 }],
  paint: ['plaster', { color: 0xf4f0e8, color2: 0xe6dfd2, normalScale: 0.35 }],
  ceiling: ['plaster', { color: 0xf6f4ee, color2: 0xebe6dc, normalScale: 0.25 }],
  fabric: ['fabric', { color: 0xffffff, color2: 0xc8c8c8 }],
  leather: ['leather', { color: 0xb0784e, color2: 0x5a3220 }],
  metal: ['metal_brushed', { color: 0xc8c8c8, color2: 0x9a9a9a }],
  frame: ['metal_painted', { color: 0x2a2c2f, color2: 0x55585c, wear: 0.05, roughness: 0.65 }],
  frame_white: ['metal_painted', { color: 0xf2f0ec, color2: 0xd8d4cc, wear: 0.08, roughness: 0.7, metalness: 0.0 }],
  painted: ['metal_painted', { color: 0xffffff, color2: 0xdddddd, wear: 0.15, roughness: 0.8, metalness: 0.0 }],
  roof_metal: ['corrugated', { color: 0x34373a, color2: 0x2a2c2e, wear: 0.0, scale: 2.4, roughness: 0.6 }],
  roof_tin: ['corrugated', { color: 0x9aa3a8, color2: 0x7a3a16, wear: 0.4 }],
  roof_tiles: ['roof_tiles', {}],
  roof_terracotta: ['roof_tiles', { color: 0xb8603a, color2: 0x7a6a3a }],
  roof_slate: ['roof_tiles', { color: 0x4a4e54, color2: 0x3a4a3a, scale: 0.8 }],
  roof_shingle: ['roof_tiles', { color: 0x5a4c40, color2: 0x4a5032, scale: 0.75 }],
  roof_dark: ['roof_tiles', { color: 0x3a3c3e, color2: 0x2e3234, scale: 0.9 }],
  thatch: ['bark', { color: 0x9a8050, color2: 0x5a4a2a, scale: 1.4 }],
  gravel: ['concrete', { color: 0x9a948a, color2: 0x7a756c, scale: 0.5, normalScale: 2 }],
  paving: ['cobble', { color: 0xb0aa9e, color2: 0x8a8478, scale: 1.4 }],
  plastic: ['plastic', { color: 0xffffff, color2: 0xffffff, roughness: 0.55 }],
  black: ['plastic', { color: 0x0a0a0b, color2: 0x111112, roughness: 0.12 }],
  ceramic: ['plastic', { color: 0xf6f6f4, color2: 0xffffff, roughness: 0.08 }],
  rubber: ['rubber', {}],
};
const SPECIAL_MATS = new Set(['glass', 'lamp', 'mirror', 'leaves', 'art', 'paper', 'fire', 'pool', 'water', 'sign', 'chrome', 'beam', 'pooltile', 'poolwater']);

// Lens materials bake their textures on the GPU (four passes per material). A house uses ~25 of them, so they are streamed: the house is drawn at once with
// plain stand-ins of the same colour, and update() swaps in the baked materials a few per frame, the largest surfaces first (textures: 'now' bakes them all
// up front instead). Construction itself stays a geometry job of tens of milliseconds.
function makeMatOf(ctx) {
  const { mats, res, cache } = ctx;
  ctx.pending = [];
  function lensMat(key, name, p) {
    const small = /fabric|leather|metal|plastic|black|ceramic|rubber|walnut|oak|marble|painted/.test(key);
    const m = mats.get(name, { mapping: 'meters', dirt: 0.08, grime: 0.35, ...p, res: small ? Math.max(256, res / 2) : res, lgb: 1 });
    m.vertexColors = true;
    if (/^(paint|ceiling|floor|floor_dark|tile|tatami)$/.test(key)) m.envMapIntensity = 0.55; // rooms: the sky's light reaches them only through the openings
    return m;
  }
  ctx.bake = (budgetMs = 4) => {
    if (!ctx.pending.length) return false;
    if (!ctx.sorted) { // biggest surfaces first: walls and roofs pop in before the cushions
      const use = new Map(); for (const root of ctx.roots) root.traverse((c) => { if (c.isMesh && c.material && c.material.userData.lbldStandIn) use.set(c.material, (use.get(c.material) || 0) + c.geometry.attributes.position.count); });
      ctx.pending.sort((a, b) => (use.get(b.ph) || 0) - (use.get(a.ph) || 0)); ctx.sorted = true;
    }
    const t0 = performance.now();
    do {
      const j = ctx.pending.shift(); const m = ctx.finish(lensMat(j.key, j.name, j.p)); cache.set(j.key, m);
      for (const root of ctx.roots) root.traverse((c) => { if (c.material === j.ph) c.material = m; });
      j.ph.dispose();
    } while (ctx.pending.length && performance.now() - t0 < budgetMs);
    return true;
  };
  return function matOf(key) {
    if (cache.has(key)) return cache.get(key);
    let m;
    const pal = ctx.palette[key];
    const spec = pal ? (typeof pal === 'string' ? (MAT_SPECS[pal] || [pal, {}]) : pal) : MAT_SPECS[key];
    if (!pal && SPECIAL_MATS.has(key)) m = specialMat(key, ctx);
    else if (spec) {
      const [name, p0] = spec; const p = { ...p0 }; delete p.swap;
      if (ctx.stream) { // a stand-in of the material's mean colour until its textures are baked
        const c1 = new THREE.Color(p.color ?? materialColor(name) ?? 0xcccccc), c2 = new THREE.Color(p.color2 ?? p.color ?? materialColor(name) ?? 0xcccccc);
        m = new THREE.MeshStandardMaterial({ color: c1.lerp(c2, 0.35), roughness: Math.min(1, 0.85 * (p.roughness ?? 1)), metalness: /^metal_(brushed)/.test(name) ? 0.8 : 0, vertexColors: true });
        m.userData.lbldStandIn = true; ctx.pending.push({ key, name, p, ph: m });
      } else m = lensMat(key, name, p);
    } else m = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.8, vertexColors: true });
    cache.set(key, m); return m;
  };
}

function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}
const SHARED = { tex: null };
function sharedTextures() {
  if (SHARED.tex) return SHARED.tex;
  const R = rng(5);
  // leaves: a cluster of leaf shapes on transparent ground, for cross-card shrubs and pot plants
  const leaves = canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 170; i++) {
      const x = w * (0.12 + 0.76 * R()), y = h * (0.1 + 0.8 * R()), a = R() * Math.PI * 2, l = 14 + R() * 20;
      const gg = 70 + R() * 70, rr = 30 + R() * 40, bb = 20 + R() * 30;
      g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = `rgb(${rr},${gg},${bb})`;
      g.beginPath(); g.ellipse(0, 0, l * 0.5, l * 0.2, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(20,40,10,0.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-l * 0.45, 0); g.lineTo(l * 0.45, 0); g.stroke(); g.restore();
    }
  });
  // art: four abstract paintings in one atlas (quadrants)
  const art = canvasTex(512, 512, (g) => {
    const pal = [['#e8dccb', '#c4572e', '#2e4a5a', '#d9a441'], ['#1f2a33', '#e6e1d6', '#9a7a52', '#5a7a6a'], ['#d8cfc0', '#3a3a3a', '#a84a3a', '#e0b060'], ['#2c3e50', '#c9b79c', '#6d8a96', '#e8e2d4']];
    for (let q = 0; q < 4; q++) {
      const ox = (q % 2) * 256, oy = Math.floor(q / 2) * 256, p = pal[q]; g.fillStyle = p[0]; g.fillRect(ox, oy, 256, 256);
      for (let i = 0; i < 9; i++) {
        g.fillStyle = p[1 + (i % 3)]; g.globalAlpha = 0.55 + 0.4 * R();
        if (q % 2) { g.beginPath(); g.arc(ox + 40 + R() * 176, oy + 40 + R() * 176, 14 + R() * 60, 0, Math.PI * 2); g.fill(); }
        else g.fillRect(ox + R() * 200, oy + R() * 200, 20 + R() * 120, 8 + R() * 90);
      }
      g.globalAlpha = 1;
    }
  });
  // light pool: a soft radial glow for path lights and window spill on the ground
  const pool = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  // shoji paper: soft grain
  const paper = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#f1ece0'; g.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(150,130,100,${0.05 * R()})`; g.fillRect(R() * w, R() * h, 1 + R() * 6, 1); } });
  paper.wrapS = paper.wrapT = THREE.RepeatWrapping;
  // pool mosaic: 2.5 cm glass tiles in mixed aquamarines with pale grout (one texture repeat = 0.5 m)
  const mosaic = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#d8e4e6'; g.fillRect(0, 0, w, h); const n = 20, c = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = R(); g.fillStyle = `hsl(${188 + (R() - 0.5) * 14}, ${55 + R() * 25}%, ${46 + v * 18}%)`; g.fillRect(i * c + 1, j * c + 1, c - 2, c - 2); }
  });
  mosaic.wrapS = mosaic.wrapT = THREE.RepeatWrapping; mosaic.repeat.set(2, 2);
  // water ripples: a tiling normal map from summed waves (the offset scrolls in update)
  const ripple = canvasTex(256, 256, (g, w, h) => {
    const img = g.createImageData ? g.createImageData(w, h) : null; if (!img) return;
    const W = [[1, 2, 0.6], [3, -1, 0.35], [-2, 3, 0.3], [5, 4, 0.15], [-6, 1, 0.12]], ph = W.map(() => R() * 6.283);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let dx = 0, dy = 0; W.forEach(([a, b, k], i) => { const t = ((a * x) / w + (b * y) / h) * 6.283 + ph[i], c = Math.cos(t) * k; dx += c * a; dy += c * b; });
      const nx = -dx * 0.05, ny = -dy * 0.05, nz = 1, l = Math.hypot(nx, ny, nz), o = (y * w + x) * 4;
      img.data[o] = (nx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[o + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
  ripple.wrapS = ripple.wrapT = THREE.RepeatWrapping; ripple.repeat.set(0.35, 0.35);
  SHARED.tex = { leaves, art, pool, paper, mosaic, ripple }; return SHARED.tex;
}

// glass: physically split output: the diffuse part is see-through (x opacity), reflections stay full (premultiplied blending); night glow per window
function glassMaterial(ctx, tint = 0xdfe9ec, opacity = 0.16) {
  const m = new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.03, metalness: 0, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, ior: 1.5, specularIntensity: 1, envMapIntensity: 1.25 });
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  // symbols are prefixed lbld (this part's own) so they never collide with other parts' patches; the output is clamped so a bad light value never spreads NaN
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLbldGlow = ctx.glowU; sh.uniforms.uLbldGlowColor = { value: col(0xffb870) };
    sh.vertexShader = 'attribute float lbldGlow;\nvarying float vLbldGlow;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLbldGlow = lbldGlow;');
    sh.fragmentShader = 'uniform float uLbldGlow; uniform vec3 uLbldGlowColor; varying float vLbldGlow;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
      'float lbldA = clamp(diffuseColor.a, 0.0, 1.0);\nvec3 lbldG = uLbldGlowColor * clamp(vLbldGlow, 0.0, 4.0) * max(uLbldGlow, 0.0);\nvec3 lbldC = totalDiffuse * lbldA + totalSpecular + totalEmissiveRadiance + lbldG * (1.0 - lbldA);\n' +
      'lbldC = clamp(lbldC, vec3(0.0), vec3(64.0)); if (any(isnan(lbldC))) lbldC = vec3(0.0);\ngl_FragColor = vec4(lbldC, lbldA);');
  };
  m.customProgramCacheKey = () => 'lens-building-glass';
  return m;
}

function specialMat(key, ctx) {
  const T = sharedTextures();
  switch (key) {
    case 'glass': return glassMaterial(ctx);
    case 'lamp': { const m = new THREE.MeshStandardMaterial({ color: 0xf4ead8, roughness: 0.7, emissive: 0xffc078, emissiveIntensity: 0, vertexColors: true }); ctx.emissive.push([m, 3.2]); return m; }
    case 'fire': { const m = new THREE.MeshBasicMaterial({ color: 0xff8a2a, vertexColors: true }); m.toneMapped = true; ctx.fire.push(m); return m; }
    case 'mirror': return new THREE.MeshStandardMaterial({ color: 0xf0f2f4, metalness: 1, roughness: 0.03, vertexColors: true });
    case 'chrome': return new THREE.MeshStandardMaterial({ color: 0xd8dadc, metalness: 1, roughness: 0.18, vertexColors: true });
    case 'leaves': return new THREE.MeshStandardMaterial({ map: T.leaves, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, vertexColors: true });
    case 'art': return new THREE.MeshStandardMaterial({ map: T.art, roughness: 0.85, vertexColors: true });
    case 'paper': { const m = new THREE.MeshStandardMaterial({ map: T.paper, roughness: 0.9, emissive: 0xffc890, emissiveIntensity: 0, vertexColors: true, side: THREE.DoubleSide }); ctx.emissive.push([m, 0.9]); return m; }
    case 'pool': { const m = new THREE.MeshBasicMaterial({ map: T.pool, color: 0xffb86a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, vertexColors: true }); ctx.pools.push(m); return m; }
    case 'beam': { const m = new THREE.MeshBasicMaterial({ color: 0xfff1c8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexColors: true }); ctx.beams.push(m); return m; }
    case 'water': return new THREE.MeshPhysicalMaterial({ color: 0x2a8aa0, roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.85, vertexColors: true });
    case 'pooltile': { const m = new THREE.MeshStandardMaterial({ map: T.mosaic, roughness: 0.25, emissive: 0x2fb8d8, emissiveMap: T.mosaic, emissiveIntensity: 0, vertexColors: true }); ctx.emissive.push([m, 0.55]); return m; }
    case 'poolwater': { // clear water: tinted, see-through, a mirror for the sky at grazing angles; glows from the lamps below at night
      const m = new THREE.MeshPhysicalMaterial({ color: 0x3fb4c8, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false, normalMap: T.ripple, normalScale: new THREE.Vector2(0.35, 0.35), ior: 1.33, specularIntensity: 1, envMapIntensity: 1.3, emissive: 0x2ad2f0, emissiveIntensity: 0, vertexColors: true });
      ctx.emissive.push([m, 0.35]); ctx.water.push(m); return m;
    }
    case 'sign': return new THREE.MeshStandardMaterial({ map: ctx.signTex || null, roughness: 0.6, emissive: 0xffffff, emissiveMap: ctx.signTex || null, emissiveIntensity: 0, vertexColors: true });
    default: return new THREE.MeshStandardMaterial({ color: 0xcccccc, vertexColors: true });
  }
}
// ---------------------------------------------------------------------------------------------------------------------------------------------------
// presets: a plan (storeys of rooms, doors, stairs, roof, extras) and a style (palette slots, windows, doors, details) per kind
const room = (name, type, x0, z0, x1, z1, more) => ({ name, type, rect: [x0, z0, x1, z1], ...more });
const S = (height, rect, rooms, more) => ({ height, rect, rooms, ...more });

export const BUILDING_KINDS = ['villa', 'modern', 'beach', 'cabin', 'cottage', 'farmhouse', 'barn', 'japanese', 'mediterranean', 'medieval', 'shop', 'apartment', 'tower', 'temple', 'lighthouse'];

const PRESETS = {
  villa: () => ({
    plan: {
      wall: 0.3, inner: 0.12, plinth: 0.32, slab: 0.32,
      storeys: [
        S(3.3, [-8.5, -5, 8.5, 5], [room('kitchen', 'kitchen', -8.5, 0, -2, 5), room('office', 'office', -8.5, -5, -4.6, 0), room('wc', 'bath', -4.6, -5, -2, 0),
          room('hall', 'hall', -2, -5, 0.6, 5), room('living', 'living', 0.6, -5, 8.5, 5)], { windows: { front: 'full', back: 'punched', left: 'full', right: 'full' }, ext: 'wall' }),
        S(3.1, [-8.5, -5, 4.5, 5], [room('bedroom 2', 'bed', -8.5, 0, -2, 5), room('study', 'office', -8.5, -5, -5, 0), room('bathroom', 'bath', -5, -5, -2, 0),
          room('landing', 'landing', -2, -5, 0.6, 5), room('master', 'bed', 0.6, -5, 4.5, 5)], { windows: { front: 'full', back: 'ribbon', left: 'punched', right: 'full' }, ext: 'wall2' }),
      ],
      doors: [{ name: 'front', storey: 0, side: 'back', at: -1.28, width: 1.1, height: 2.5, kind: 'hinged', style: 'modern' },
        { name: 'patio', storey: 0, side: 'front', at: 4.6, width: 3.4, height: 2.6, kind: 'sliding' },
        { name: 'kitchen', storey: 0, side: 'front', at: -5.2, width: 2.6, height: 2.6, kind: 'sliding' },
        { name: 'terrace', storey: 1, side: 'right', at: 1.6, width: 2.6, height: 2.45, kind: 'sliding' }],
      stairs: [{ storey: 0, rect: [-0.56, -4.62, 0.54, 0.9], dir: '+z' }],
      roof: { type: 'hip', pitch: 19, overhang: 1.35 },
      deck: { side: 'front', depth: 4.4, from: -8.5, to: 8.5, rail: false, steps: 3.0 },
      pergola: { rect: [-8.3, 5.2, -2.6, 9.2] },
      terrace: { rail: 'glass' },
      extras: { loungers: [[3.6, 7.2], [5.2, 7.2], [6.8, 7.2]], planters: [[-1.6, 8.9], [1.4, 8.9], [8.0, 5.6]], outdoorDining: [-5.4, 7.3], pathLights: true, band: true, roofLoungers: true },
    },
    style: { palette: { wall: 'plaster', wall2: 'cladding', band: 'plaster', trim: 'frame', frame: 'frame', roof: 'roof_metal', soffit: 'cladding_cedar', deck: 'deck', plinth: 'concrete_dark', sill: 'frame', railing: 'frame', door: 'walnut' },
      frameWidth: 0.055, mullion: 1.25, door: 'modern', railing: 'glass', stairs: 'open', lamp: 'modern', furniture: 'modern' },
  }),
  // the modern villa: two white and timber boxes under floating flat roofs, glass walls to the deck, an infinity-edge style pool set into the deck,
  // a pergola over the outdoor dining, a roof terrace on the lower box, downlights in the soffits and lamps in the pool at night
  modern: () => {
    const v = PRESETS.villa(), P = v.plan;
    P.plinth = 0.6;
    P.storeys[0].windows = { front: 'full', back: 'ribbon', left: 'full', right: 'full' };
    P.storeys[1].windows = { front: 'full', back: 'ribbon', left: 'ribbon', right: 'full' };
    P.roof = { type: 'flat', parapet: 0.1, overhang: 1.1, edge: 0.34 };
    P.deck = { side: 'front', depth: 7.2, from: -8.5, to: 10.6, rail: false, steps: -0.2 };
    P.pool = { rect: [0.6, 6.3, 8.4, 9.5], depth: 1.5 };
    P.pergola = { rect: [-8.3, 5.2, -2.6, 9.6] };
    P.extras = { loungers: [[2.2, 10.9], [4.2, 10.9], [6.2, 10.9]], planters: [[-1.4, 11.6], [9.8, 5.6], [9.8, 11.4]], outdoorDining: [-5.4, 7.4], pathLights: true, band: true, roofLoungers: true };
    v.style.palette = { ...v.style.palette, wall: 'plaster', wall2: 'cladding', band: 'plaster', roof: 'concrete_dark', soffit: 'cladding_cedar', plinth: 'concrete_dark' };
    return v;
  },
  beach: () => ({
    plan: {
      wall: 0.24, inner: 0.12, plinth: 1.5, slab: 0.25, stilts: true,
      storeys: [S(3.0, [-6.5, -4.5, 6.5, 4.5], [room('living', 'living', -6.5, -4.5, 1.5, 4.5), room('kitchen', 'kitchen', 1.5, 0.5, 6.5, 4.5),
        room('bath', 'bath', 1.5, -4.5, 3.6, 0.5), room('bedroom', 'bed', 3.6, -4.5, 6.5, 0.5)], { windows: { front: 'full', back: 'punched', left: 'full', right: 'punched' } })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: -2.5, width: 3.0, height: 2.4, kind: 'sliding' }, { name: 'back', storey: 0, side: 'back', at: -4.6, width: 1.0, height: 2.2, kind: 'hinged' }],
      roof: { type: 'gable', pitch: 16, overhang: 0.9, ridge: 'x' },
      deck: { side: 'front', depth: 3.6, from: -6.5, to: 6.5, rail: 'wood', steps: 0 },
      extras: { loungers: [[2.0, 6.0], [3.6, 6.0]], planters: [[-6.0, 5.8]], pathLights: true, cornerBoards: true },
    },
    style: { palette: { wall: 'cladding_cedar', trim: 'frame_white', frame: 'frame_white', roof: 'roof_tin', soffit: 'painted', deck: 'deck', plinth: 'timber', sill: 'frame_white', railing: 'frame_white', door: 'painted' },
      frameWidth: 0.07, mullion: 1.1, door: 'panel', railing: 'wood', stairs: 'solid', furniture: 'coastal' },
  }),
  cabin: () => ({
    plan: {
      wall: 0.3, inner: 0.12, plinth: 0.45, slab: 0.25,
      storeys: [S(2.75, [-4.2, -3.4, 4.2, 3.4], [room('living', 'living', -1.1, -3.4, 4.2, 3.4, { kitchenette: true }), room('bedroom', 'bed', -4.2, -3.4, -1.1, 0.7),
        room('bath', 'bath', -4.2, 0.7, -1.1, 3.4)], { windows: 'punched' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 1.0, width: 0.95, height: 2.1, kind: 'hinged', style: 'plank' }],
      roof: { type: 'gable', pitch: 38, overhang: 0.65, ridge: 'x' },
      porch: { side: 'front', depth: 2.3, from: -4.2, to: 4.2, rail: 'wood' },
      chimney: { x: 3.55, z: -0.4, w: 1.5, d: 1.0, fireplace: true, mat: 'stone' },
      extras: { logs: true, pathLights: false, porchLight: true, firewood: true },
    },
    style: { palette: { wall: 'logs', trim: 'timber', frame: 'timber', roof: 'roof_shingle', soffit: 'timber_light', deck: 'deck', plinth: 'stone', sill: 'timber', railing: 'timber', paint: 'timber_light', floor: 'floor_dark', door: 'timber', interiorWall: 'logs' },
      frameWidth: 0.08, muntins: [2, 2], door: 'plank', railing: 'wood', winW: 1.0, winSill: 0.85, winHead: 2.05, furniture: 'rustic', lamp: 'rustic' },
  }),
  cottage: () => ({
    plan: {
      wall: 0.42, inner: 0.14, plinth: 0.25, slab: 0.25,
      storeys: [S(2.65, [-4.6, -3.3, 4.6, 3.3], [room('living', 'living', -4.6, -3.3, 0.4, 3.3), room('hall', 'hall', 0.4, -3.3, 1.8, 3.3), room('kitchen', 'kitchen', 1.8, -3.3, 4.6, 3.3)], { windows: 'punched' }),
        S(2.45, [-4.6, -3.3, 4.6, 3.3], [room('bedroom', 'bed', -4.6, -3.3, 0.4, 3.3), room('landing', 'landing', 0.4, -3.3, 1.8, 3.3), room('bath', 'bath', 1.8, -3.3, 4.6, -0.2), room('small bedroom', 'bed', 1.8, -0.2, 4.6, 3.3)], { windows: 'punched' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 1.1, width: 0.95, height: 2.05, kind: 'hinged', style: 'panel' }, { name: 'back', storey: 0, side: 'back', at: 3.4, width: 0.85, height: 2.0, kind: 'hinged', style: 'glazed' }],
      stairs: [{ storey: 0, rect: [0.5, -2.98, 1.48, 0.85], dir: '+z' }],
      roof: { type: 'gable', pitch: 46, overhang: 0.3, ridge: 'x' },
      chimney: { x: -4.0, z: 0, w: 1.3, d: 0.9, fireplace: true, mat: 'stone' },
      extras: { quoins: true, flowerBoxes: true, canopy: true, path: true, pathLights: true, hedge: true },
    },
    style: { palette: { wall: 'stone', trim: 'frame_white', frame: 'frame_white', roof: 'roof_slate', soffit: 'painted', plinth: 'stone', sill: 'stone_light', quoin: 'stone_light', door: 'painted', railing: 'timber', floor: 'floor_dark' },
      frameWidth: 0.075, muntins: [2, 3], door: 'panel', doorColor: 0x2c4a3e, railing: 'wood', winW: 0.95, winSill: 0.85, winHead: 2.05, shutters: null, furniture: 'rustic', lamp: 'classic', stairs: 'solid' },
  }),
  farmhouse: () => ({
    plan: {
      wall: 0.26, inner: 0.12, plinth: 0.5, slab: 0.25,
      storeys: [S(2.8, [-5.5, -4, 5.5, 4], [room('living', 'living', -5.5, -4, 0, 4), room('hall', 'hall', 0, -4, 1.4, 4), room('kitchen', 'kitchen', 1.4, -4, 5.5, 4)], { windows: 'punched' }),
        S(2.6, [-5.5, -4, 5.5, 4], [room('bedroom', 'bed', -5.5, -4, 0, 4), room('landing', 'landing', 0, -4, 1.4, 4), room('bath', 'bath', 1.4, -4, 5.5, -0.5), room('kids', 'bed', 1.4, -0.5, 5.5, 4)], { windows: 'punched' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 0.7, width: 1.0, height: 2.15, kind: 'hinged', style: 'glazed' }],
      stairs: [{ storey: 0, rect: [0.12, -3.7, 1.18, 0.6], dir: '+z' }],
      roof: { type: 'gable', pitch: 40, overhang: 0.45, ridge: 'x' },
      porch: { side: 'front', depth: 2.6, from: -5.5, to: 5.5, rail: 'wood' },
      chimney: { x: -2.6, z: -3.2, w: 0.9, d: 0.7, mat: 'brick_red' },
      extras: { cornerBoards: true, porchLight: true, pathLights: false, path: true },
    },
    style: { palette: { wall: 'clapboard', trim: 'frame_white', frame: 'frame_white', roof: 'roof_metal', soffit: 'painted', plinth: 'stone', sill: 'frame_white', door: 'painted', railing: 'frame_white', deck: 'boards_grey' },
      frameWidth: 0.08, muntins: [2, 2], door: 'glazed', doorColor: 0x7a2a22, railing: 'wood', winW: 1.0, winSill: 0.75, winHead: 2.2, shutters: 0x1e2a30, furniture: 'rustic', lamp: 'classic', stairs: 'solid' },
  }),
  barn: () => ({
    plan: {
      wall: 0.22, inner: 0.12, plinth: 0.25, slab: 0.2,
      storeys: [S(5.2, [-6, -9, 6, 9], [room('barn', 'store', -6, -9, 6, 9)], { windows: { front: 'none', back: 'none', left: 'high', right: 'high' } })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 0, width: 4.0, height: 4.0, kind: 'barn' }, { name: 'side', storey: 0, side: 'left', at: 5, width: 1.0, height: 2.1, kind: 'hinged', style: 'plank' }],
      roof: { type: 'gable', pitch: 42, overhang: 0.5, ridge: 'z' },
      extras: { hay: true, xBraces: true },
    },
    style: { palette: { wall: 'boards_red', trim: 'frame_white', frame: 'frame_white', roof: 'roof_tin', soffit: 'boards_red', plinth: 'concrete', sill: 'frame_white', door: 'boards_red', floor: 'concrete' },
      frameWidth: 0.08, muntins: [2, 1], door: 'plank', railing: 'wood', furniture: 'rustic' },
  }),
  japanese: () => ({
    plan: {
      wall: 0.18, inner: 0.1, plinth: 0.7, slab: 0.2, stilts: true,
      storeys: [S(2.8, [-6, -4.5, 6, 4.5], [room('living', 'living', -6, -4.5, 1, 4.5, { tatami: true }), room('kitchen', 'kitchen', 1, 0.5, 6, 4.5), room('bath', 'bath', 1, -4.5, 3.2, 0.5), room('bedroom', 'bed', 3.2, -4.5, 6, 0.5, { tatami: true })], { windows: 'shoji' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: -2.5, width: 3.6, height: 2.2, kind: 'sliding', style: 'shoji' }, { name: 'garden', storey: 0, side: 'left', at: 0, width: 2.4, height: 2.2, kind: 'sliding', style: 'shoji' }],
      roof: { type: 'pagoda', pitch: 27, overhang: 1.5, lift: 0.55 },
      deck: { side: 'all', depth: 1.1, rail: false, steps: 0, engawa: true },
      extras: { halfTimber: 'posts', lanterns: [[-7.6, 6.4], [7.6, 6.4]], pathLights: false, gravel: true },
    },
    style: { palette: { wall: 'stucco', trim: 'timber', frame: 'timber', roof: 'roof_dark', soffit: 'timber', deck: 'timber_light', plinth: 'stone_light', sill: 'timber', door: 'timber', railing: 'timber', floor: 'tatami' },
      frameWidth: 0.06, door: 'shoji', railing: 'wood', furniture: 'japanese', lamp: 'paper' },
  }),
  mediterranean: () => ({
    plan: {
      wall: 0.4, inner: 0.14, plinth: 0.2, slab: 0.3,
      storeys: [S(3.0, [-6, -4.5, 6, 4.5], [room('living', 'living', -6, -4.5, 0, 4.5), room('hall', 'hall', 0, -4.5, 1.5, 4.5), room('kitchen', 'kitchen', 1.5, -4.5, 6, 4.5)], { windows: 'tall' }),
        S(2.8, [-6, -4.5, 6, 4.5], [room('bedroom', 'bed', -6, -4.5, 0, 4.5), room('landing', 'landing', 0, -4.5, 1.5, 4.5), room('bath', 'bath', 1.5, -4.5, 6, -0.5), room('guest', 'bed', 1.5, -0.5, 6, 4.5)], { windows: 'tall' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 0.75, width: 1.1, height: 2.3, kind: 'hinged', style: 'panel' }],
      stairs: [{ storey: 0, rect: [0.1, -4.12, 1.2, 1.0], dir: '+z' }],
      roof: { type: 'hip', pitch: 22, overhang: 0.55 },
      balcony: [{ storey: 1, side: 'front', at: 0.75, width: 2.6, depth: 1.0 }],
      pergola: { rect: [-6, 4.6, -1.2, 8.0], vines: true },
      extras: { pathLights: true, planters: [[-0.8, 5.6], [2.4, 5.6]], paving: true, juliet: true },
    },
    style: { palette: { wall: 'stucco', trim: 'timber', frame: 'painted', roof: 'roof_terracotta', soffit: 'timber', plinth: 'stone_light', sill: 'stone_light', door: 'painted', railing: 'frame', deck: 'paving' },
      frameWidth: 0.07, muntins: [2, 3], door: 'panel', doorColor: 0x2a5a8a, frameColor: 0xf4f2ee, railing: 'iron', shutters: 0x2a6a8a, winW: 1.0, winSill: 0.2, winHead: 2.3, furniture: 'coastal', lamp: 'classic', stairs: 'solid' },
  }),
  medieval: () => ({
    plan: {
      wall: 0.4, inner: 0.14, plinth: 0.2, slab: 0.3,
      storeys: [S(2.7, [-4.5, -3.5, 4.5, 3.5], [room('hall', 'living', -4.5, -3.5, 1.2, 3.5), room('stairs', 'hall', 1.2, -3.5, 2.6, 3.5), room('kitchen', 'kitchen', 2.6, -3.5, 4.5, 3.5)], { windows: 'punched', ext: 'wall' }),
        S(2.5, [-4.5, -4.0, 4.5, 4.0], [room('chamber', 'bed', -4.5, -4.0, 1.2, 4.0), room('landing', 'landing', 1.2, -4.0, 2.6, 4.0), room('store', 'office', 2.6, -4.0, 4.5, 4.0)], { windows: 'punched', ext: 'wall2' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 1.9, width: 1.0, height: 2.0, kind: 'hinged', style: 'plank' }],
      stairs: [{ storey: 0, rect: [1.32, -3.1, 2.42, 0.5], dir: '+z' }],
      roof: { type: 'gable', pitch: 52, overhang: 0.4, ridge: 'x' },
      chimney: { x: -4.0, z: 0.8, w: 1.1, d: 0.8, fireplace: true, mat: 'stone' },
      extras: { halfTimber: 'full', pathLights: false, lanterns: [[3.0, 4.4]] },
    },
    style: { palette: { wall: 'stone', wall2: 'plaster_warm', trim: 'timber', frame: 'timber', roof: 'roof_shingle', soffit: 'timber', plinth: 'stone', sill: 'timber', door: 'timber', railing: 'timber', floor: 'floor_dark' },
      frameWidth: 0.08, muntins: [3, 3], door: 'plank', railing: 'wood', winW: 0.8, winSill: 0.9, winHead: 1.95, furniture: 'rustic', lamp: 'rustic', stairs: 'solid' },
  }),
  shop: () => ({
    plan: {
      wall: 0.3, inner: 0.12, plinth: 0.15, slab: 0.32,
      storeys: [S(3.5, [-4.5, -6, 4.5, 6], [room('shop', 'shop', -4.5, -3.4, 4.5, 6), room('back', 'hall', -4.5, -6, 4.5, -3.4)], { windows: { front: 'shop', back: 'punched', left: 'none', right: 'none' }, ext: 'accent' }),
        S(3.0, [-4.5, -6, 4.5, 6], [room('flat', 'living', -4.5, 0.6, 4.5, 6), room('bedroom', 'bed', -4.5, -3.4, 0, 0.6), room('kitchen', 'kitchen', 0, -3.4, 4.5, 0.6), room('landing', 'landing', -4.5, -6, 4.5, -3.4)], { windows: { front: 'tall', back: 'punched', left: 'none', right: 'none' }, ext: 'wall' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 0, width: 1.4, height: 2.6, kind: 'hinged', style: 'shop' }, { name: 'back', storey: 0, side: 'back', at: 3.2, width: 0.95, height: 2.1, kind: 'hinged', style: 'panel' }],
      stairs: [{ storey: 0, rect: [-3.9, -5.68, 1.4, -4.6], dir: '+x' }],
      roof: { type: 'flat', parapet: 0.9 },
      extras: { awning: true, sign: 'BAKERY', cornice: true, pathLights: false, juliet: true, benches: true },
    },
    style: { palette: { wall: 'brick_red', accent: 'painted', trim: 'frame_white', frame: 'frame', roof: 'concrete_dark', soffit: 'painted', plinth: 'stone_light', sill: 'stone_light', door: 'frame', railing: 'frame', floor: 'floor' },
      accentColor: 0x1f3a34, frameWidth: 0.07, muntins: [2, 2], door: 'shop', railing: 'iron', winW: 1.0, winSill: 0.6, winHead: 2.5, furniture: 'shop', lamp: 'modern', stairs: 'solid' },
  }),
  apartment: (o) => towerPlan(o.storeys || 5, 18, 12, 'apartment'),
  tower: (o) => towerPlan(o.storeys || 10, 14, 14, 'tower'),
  temple: () => ({
    plan: {
      wall: 0.2, inner: 0.1, plinth: 1.1, slab: 0.25,
      storeys: [S(3.6, [-5, -4, 5, 4], [room('sanctuary', 'shrine', -5, -4, 5, 4)], { windows: { front: 'none', back: 'shoji', left: 'shoji', right: 'shoji' } })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: 0, width: 4.2, height: 2.8, kind: 'sliding', style: 'shoji' }],
      roof: { type: 'pagoda', pitch: 30, overhang: 1.8, lift: 0.8, tiers: 2 },
      deck: { side: 'all', depth: 1.4, rail: 'wood', steps: 0, engawa: true },
      extras: { posts: true, torii: [0, 13], lanterns: [[-3, 9], [3, 9]], pathLights: false, gravel: true, halfTimber: 'posts' },
    },
    style: { palette: { wall: 'stucco', trim: 'vermilion', frame: 'vermilion', roof: 'roof_dark', soffit: 'vermilion', deck: 'timber', plinth: 'stone_light', sill: 'vermilion', door: 'vermilion', railing: 'vermilion', floor: 'floor_dark' },
      frameWidth: 0.07, door: 'shoji', railing: 'wood', furniture: 'japanese', lamp: 'paper' },
  }),
  lighthouse: () => ({
    plan: {
      wall: 0.3, inner: 0.12, plinth: 0.3, slab: 0.25,
      storeys: [S(2.7, [-3.5, -2.8, 3.5, 2.8], [room('keeper', 'living', -3.5, -2.8, 3.5, 2.8, { kitchenette: true })], { windows: 'punched' })],
      doors: [{ name: 'front', storey: 0, side: 'front', at: -1.5, width: 0.95, height: 2.05, kind: 'hinged', style: 'panel' }],
      roof: { type: 'gable', pitch: 40, overhang: 0.35, ridge: 'x' },
      chimney: { x: -2.9, z: 0, w: 0.8, d: 0.7, mat: 'brick_red' },
      extras: { tower: { x: 6.2, z: 0, height: 19, r0: 2.6, r1: 1.75 }, pathLights: false, path: true, porchLight: true },
    },
    style: { palette: { wall: 'stucco', trim: 'frame_white', frame: 'frame_white', roof: 'roof_terracotta', soffit: 'painted', plinth: 'stone', sill: 'stone_light', door: 'painted', railing: 'frame' },
      frameWidth: 0.075, muntins: [2, 2], door: 'panel', doorColor: 0x8a2a22, railing: 'iron', winW: 0.9, winSill: 0.9, winHead: 2.0, furniture: 'coastal', lamp: 'classic' },
  }),
};

function towerPlan(n, W, D, kind) {
  const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2, H = 3.0;
  const storeys = [], stairs = [];
  for (let s = 0; s < n; s++) {
    const rooms = s === 0
      ? [room('lobby', 'hall', -1.6, z0, 1.6, z1), room('cafe', 'shop', x0, z0 + 3.4, -1.6, z1), room('office', 'office', 1.6, z0 + 3.4, x1, z1), room('store', 'store', x0, z0, -1.6, z0 + 3.4), room('wc', 'bath', 1.6, z0, x1, z0 + 3.4)]
      : [room(`core ${s}`, 'landing', -1.6, z0, 1.6, z1), room(`living ${s}a`, 'living', x0, 0, -1.6, z1, { kitchenette: true }), room(`bed ${s}a`, 'bed', x0, z0, -1.6, 0),
        room(`living ${s}b`, 'living', 1.6, 0, x1, z1, { kitchenette: true }), room(`bed ${s}b`, 'bed', 1.6, z0, x1, 0)];
    storeys.push(S(H, [x0, z0, x1, z1], rooms, { windows: s === 0 ? { front: 'shop', back: 'punched', left: 'full', right: 'full' } : { front: 'full', back: 'punched', left: 'ribbon', right: 'ribbon' } }));
    if (s < n - 1) stairs.push(s % 2 === 0 ? { storey: s, rect: [-1.38, z0 + 0.38, -0.22, z0 + 5.6], dir: '+z' } : { storey: s, rect: [0.22, z0 + 0.38, 1.38, z0 + 5.6], dir: '-z' });
  }
  return {
    plan: {
      wall: 0.32, inner: 0.14, plinth: 0.2, slab: 0.3, storeys, stairs, furnishStoreys: 3,
      doors: [{ name: 'front', storey: 0, side: 'front', at: 0, width: 2.0, height: 2.6, kind: 'sliding', style: 'shop' }],
      roof: { type: 'flat', parapet: 1.1 },
      balcony: Array.from({ length: n - 1 }, (_, i) => [{ storey: i + 1, side: 'front', at: -W / 4 - 0.4, width: 3.6, depth: 1.4 }, { storey: i + 1, side: 'front', at: W / 4 + 0.4, width: 3.6, depth: 1.4 }]).flat(),
      extras: { pathLights: true, cornice: kind === 'apartment', rooftop: true, canopy: true, planters: [[-3.4, z1 + 1.4], [3.4, z1 + 1.4]] },
    },
    style: { palette: { wall: kind === 'tower' ? 'concrete' : 'brick_yellow', trim: 'frame', frame: 'frame', roof: 'concrete_dark', soffit: 'concrete', plinth: 'stone_light', sill: 'stone_light', door: 'frame', railing: 'frame' },
      frameWidth: 0.06, mullion: 1.3, door: 'shop', railing: kind === 'tower' ? 'glass' : 'iron', winW: 1.4, winSill: 0.8, winHead: 2.4, furniture: 'modern', lamp: 'modern', stairs: 'solid' },
  };
}

// scale a preset's plan to a requested width / depth (x and z extents) and storey height
function fitPlan(plan, o) {
  const r0 = plan.storeys[0].rect, W = r0[2] - r0[0], D = r0[3] - r0[1];
  const sx = o.width ? o.width / W : 1, sz = o.depth ? o.depth / D : 1;
  if (sx !== 1 || sz !== 1) {
    const R = (r) => [r[0] * sx, r[1] * sz, r[2] * sx, r[3] * sz];
    for (const s of plan.storeys) { s.rect = R(s.rect); for (const rm of s.rooms) rm.rect = R(rm.rect); }
    for (const d of plan.doors || []) d.at *= (d.side === 'front' || d.side === 'back') ? sx : sz;
    for (const st of plan.stairs || []) { const c = [(st.rect[0] + st.rect[2]) / 2 * sx, (st.rect[1] + st.rect[3]) / 2 * sz]; const hw = (st.rect[2] - st.rect[0]) / 2, hd = (st.rect[3] - st.rect[1]) / 2; st.rect = [c[0] - hw, c[1] - hd, c[0] + hw, c[1] + hd]; }
    if (plan.pergola) plan.pergola.rect = R(plan.pergola.rect);
    if (plan.pool) plan.pool.rect = R(plan.pool.rect);
    if (plan.chimney) { plan.chimney.x *= sx; plan.chimney.z *= sz; }
    if (plan.deck && plan.deck.from != null) { plan.deck.from *= sx; plan.deck.to *= sx; }
    if (plan.porch && plan.porch.from != null) { plan.porch.from *= sx; plan.porch.to *= sx; }
  }
  if (o.storeyHeight) for (const s of plan.storeys) s.height = o.storeyHeight;
  return plan;
}
// ---------------------------------------------------------------------------------------------------------------------------------------------------
// construction: plan -> meshes in two meshers (E: exterior shell, I: interior), door specs, light spots, colliders (object-space AABBs)
const OPEN_TYPES = new Set(['living', 'kitchen', 'dining', 'hall', 'landing', 'shop']);
const PRIORITY = { hall: 0, landing: 0, living: 1, kitchen: 2, dining: 2, shop: 2, bed: 3, office: 4, bath: 5, store: 6, shrine: 6 };
const EPS = 0.02;
const near = (a, b) => Math.abs(a - b) < EPS;
// a wall's frame: along-axis sign and Y turn, so local +z is the wall's outside (or the + side for inner walls)
const SIDE_FRAME = { front: { axis: 'x', sign: 1, rot: 0 }, back: { axis: 'x', sign: -1, rot: Math.PI }, right: { axis: 'z', sign: -1, rot: Math.PI / 2 }, left: { axis: 'z', sign: 1, rot: -Math.PI / 2 } };

function construct(B) {
  const { plan, style, E, I, R } = B;
  const t = plan.wall, ti = plan.inner, slabT = plan.slab, plinth = plan.plinth;
  const ST = plan.storeys, NS = ST.length;
  const FL = [], CL = [];
  for (let s = 0; s < NS; s++) { FL[s] = s ? CL[s - 1] + slabT : 0; CL[s] = FL[s] + ST[s].height; }
  B.FL = FL; B.CL = CL;
  const fw = style.frameWidth || 0.06, fd = 0.08;
  const swap = (slot) => { const p = B.palette[slot]; const sp = Array.isArray(p) ? p : MAT_SPECS[p] || MAT_SPECS[slot]; return !!(sp && sp[1] && sp[1].swap); };
  const extKey = (s) => ST[s].ext || (s > 0 && B.palette.wall2 ? 'wall2' : 'wall');
  const rustic = style.furniture === 'rustic' || style.furniture === 'japanese';
  const intTrim = rustic ? 'trim' : 'painted';
  B.intTrim = intTrim;

  // ---- colliders (object-space axis-aligned boxes) -----------------------------------------------------------------------------------------------
  const cols = B.colliders;
  const colBox = (m, cx, cy, cz, sx, sy, sz, tag = 'wall') => {
    const wx = m.x + m.cs * cx + m.sn * cz, wz = m.z - m.sn * cx + m.cs * cz, turned = Math.abs(m.sn) > 0.5;
    cols.push({ type: 'box', size: [turned ? sz : sx, sy, turned ? sx : sz], position: [wx, m.y + cy, wz], rotation: 0, tag });
  };
  B.colBox = colBox;

  // ---- rooms ---------------------------------------------------------------------------------------------------------------------------------------
  const rooms = [];
  ST.forEach((st, s) => st.rooms.forEach((rm) => {
    const r = rm.rect, sr = st.rect;
    const inset = (v, edge, sgn) => v + sgn * (near(v, edge) ? t : ti / 2);
    const inner = [inset(r[0], sr[0], 1), inset(r[1], sr[1], 1), inset(r[2], sr[2], -1), inset(r[3], sr[3], -1)];
    const floorKey = rm.tatami ? 'tatami' : rm.type === 'bath' ? 'tile' : rm.type === 'store' ? (B.palette.floor === 'concrete' ? 'floor' : 'concrete') : rm.type === 'kitchen' && !rustic ? 'tile' : 'floor';
    const wallKey = rm.type === 'bath' ? 'tile' : B.palette.interiorWall ? 'interiorWall' : 'paint';
    rooms.push({ ...rm, storey: s, inner, floorKey, wallKey, glow: R() < 0.75 ? 0.6 + 0.4 * R() : 0.12, openings: { front: [], back: [], left: [], right: [] }, occupied: [], floor: FL[s], ceiling: CL[s], area: (r[2] - r[0]) * (r[3] - r[1]) });
  }));
  B.rooms = rooms;
  const roomAt = (s, x, z) => rooms.find((r) => r.storey === s && x >= r.rect[0] - EPS && x <= r.rect[2] + EPS && z >= r.rect[1] - EPS && z <= r.rect[3] + EPS);
  const stairs = (plan.stairs || []).map((st) => ({ ...st }));
  B.stairs = stairs;
  for (const st of stairs) { const rm = roomAt(st.storey, (st.rect[0] + st.rect[2]) / 2, (st.rect[1] + st.rect[3]) / 2); if (rm) rm.occupied.push(st.rect.slice()); const up = roomAt(st.storey + 1, (st.rect[0] + st.rect[2]) / 2, (st.rect[1] + st.rect[3]) / 2); if (up) up.occupied.push([st.rect[0] - 0.1, st.rect[1] - 0.1, st.rect[2] + 0.1, st.rect[3] + 0.1]); }

  // ---- walls -----------------------------------------------------------------------------------------------------------------------------------------
  const walls = [];
  ST.forEach((st, s) => {
    const r = st.rect;
    for (const side of SIDES) {
      const F = SIDE_FRAME[side];
      const line = side === 'front' ? r[3] - t / 2 : side === 'back' ? r[1] + t / 2 : side === 'right' ? r[2] - t / 2 : r[0] + t / 2;
      const a = F.axis === 'x' ? r[0] : r[1] + t, b = F.axis === 'x' ? r[2] : r[3] - t;
      const edge = side === 'front' ? r[3] : side === 'back' ? r[1] : side === 'right' ? r[2] : r[0];
      const along = rooms.filter((rm) => rm.storey === s && near(F.axis === 'x' ? (side === 'front' ? rm.rect[3] : rm.rect[1]) : (side === 'right' ? rm.rect[2] : rm.rect[0]), edge))
        .map((rm) => ({ a: F.axis === 'x' ? rm.rect[0] : rm.rect[1], b: F.axis === 'x' ? rm.rect[2] : rm.rect[3], room: rm }));
      walls.push({ s, ext: true, side, ...F, line, a, b, t, along, openings: [] });
    }
    // inner walls on shared room edges
    const rs = rooms.filter((rm) => rm.storey === s);
    for (let i = 0; i < rs.length; i++) for (let j = 0; j < rs.length; j++) {
      if (i === j) continue; const A = rs[i].rect, Bq = rs[j].rect;
      if (near(A[2], Bq[0])) { const a = Math.max(A[1], Bq[1], r[1] + t), b = Math.min(A[3], Bq[3], r[3] - t); if (b - a > 0.3) walls.push({ s, ext: false, axis: 'z', sign: -1, rot: Math.PI / 2, line: A[2], a, b, t: ti, neg: rs[i], pos: rs[j], openings: [] }); }
      if (near(A[3], Bq[1])) { const a = Math.max(A[0], Bq[0], r[0] + t), b = Math.min(A[2], Bq[2], r[2] - t); if (b - a > 0.3) walls.push({ s, ext: false, axis: 'x', sign: 1, rot: 0, line: A[3], a, b, t: ti, neg: rs[i], pos: rs[j], openings: [] }); }
    }
  });
  B.walls = walls;
  const sideOfRoom = (w, rm) => (w.axis === 'x' ? (Math.abs(rm.rect[3] - w.line) < Math.abs(rm.rect[1] - w.line) ? 'front' : 'back') : (Math.abs(rm.rect[2] - w.line) < Math.abs(rm.rect[0] - w.line) ? 'right' : 'left'));
  const recordOpening = (w, op) => { // into the rooms' furniture maps (world along coords)
    const rec = { a: op.c - op.w / 2, b: op.c + op.w / 2, y0: op.y0, y1: op.y1, kind: op.kind };
    if (w.ext) { for (const al of w.along) if (op.c > al.a - EPS && op.c < al.b + EPS) al.room.openings[w.side].push(rec); }
    else { w.neg.openings[sideOfRoom(w, w.neg)].push(rec); w.pos.openings[sideOfRoom(w, w.pos)].push(rec); }
  };
  const stairHit = (s, x0, z0, x1, z1) => stairs.some((st) => (st.storey === s || st.storey === s - 1) && x1 > st.rect[0] && x0 < st.rect[2] && z1 > st.rect[1] && z0 < st.rect[3]);

  // exterior doors from the plan
  for (const d of plan.doors || []) {
    const w = walls.find((q) => q.ext && q.s === d.storey && q.side === d.side); if (!w) continue;
    const op = { c: d.at, w: d.width || 1, y0: 0, y1: d.height || 2.15, kind: 'door', door: { ...d, kind: d.kind || 'hinged', style: d.style || style.door } };
    w.openings.push(op); recordOpening(w, op);
  }
  // inner doors and open passages
  const pairs = [];
  for (const w of walls) if (!w.ext) pairs.push(w);
  const chosen = new Set(), doorNames = new Set((plan.doors || []).map((d) => d.name));
  const uniqueDoor = (n) => { let k = n, i = 2; while (doorNames.has(k)) k = `${n} ${i++}`; doorNames.add(k); return k; };
  for (const rm of rooms) {
    if (OPEN_TYPES.has(rm.type)) continue;
    const cands = pairs.filter((w) => (w.neg === rm || w.pos === rm) && w.b - w.a >= 1.1);
    cands.sort((p, q) => (PRIORITY[(p.neg === rm ? p.pos : p.neg).type] ?? 9) - (PRIORITY[(q.neg === rm ? q.pos : q.neg).type] ?? 9) || (q.b - q.a) - (p.b - p.a));
    if (cands[0]) chosen.add(cands[0]);
  }
  for (const w of pairs) {
    const open = OPEN_TYPES.has(w.neg.type) && OPEN_TYPES.has(w.pos.type);
    if (!open && !chosen.has(w)) continue;
    const L = w.b - w.a;
    let width = open ? Math.min(L - 0.6, rustic ? 1.3 : 2.8) : 0.9, head = open ? (rustic ? 2.1 : Math.min(ST[w.s].height - 0.25, 2.5)) : (rustic ? 2.0 : 2.1);
    if (width < 0.8) { width = Math.min(0.9, L - 0.2); }
    const swingInto = open ? null : (OPEN_TYPES.has(w.pos.type) ? w.neg : OPEN_TYPES.has(w.neg.type) ? w.pos : (w.pos.area > w.neg.area ? w.pos : w.neg));
    const reachPos = open ? 0.7 : swingInto === w.pos ? 1.0 : 0.25, reachNeg = open ? 0.7 : swingInto === w.neg ? 1.0 : 0.25;
    const tryAt = [w.a + 0.2 + width / 2, w.b - 0.2 - width / 2, (w.a + w.b) / 2];
    let c = null;
    for (const cc of tryAt) {
      const lo = cc - width / 2, hi = cc + width / 2;
      const box = w.axis === 'x' ? [lo, w.line - reachNeg, hi, w.line + reachPos] : [w.line - reachNeg, lo, w.line + reachPos, hi];
      if (!stairHit(w.s, ...box)) { c = cc; break; }
    }
    if (c == null) continue;
    const op = { c, w: width, y0: 0, y1: head, kind: open ? 'open' : 'door', door: open ? null : { name: uniqueDoor(`${swingInto.name} door`), kind: style.door === 'shoji' ? 'sliding' : 'hinged', style: style.door === 'shoji' ? 'shoji' : style.door === 'modern' ? 'flush' : style.door === 'plank' ? 'plank' : 'panel', inner: true, into: swingInto } };
    w.openings.push(op); recordOpening(w, op);
  }
  // windows
  const winDefaults = { winW: style.winW || 1.3, winSill: style.winSill ?? 0.8, winHead: style.winHead || 2.4 };
  for (const w of walls) {
    if (!w.ext) continue;
    const H = ST[w.s].height;
    const wsSpec = ST[w.s].windows; const wsSide = typeof wsSpec === 'string' ? wsSpec : (wsSpec && wsSpec[w.side]) || 'punched';
    for (const al of w.along) {
      let ws = wsSide; const rm = al.room;
      if (ws === 'none') continue;
      if (rm.type === 'bath' && ws !== 'shoji') ws = 'small';
      if (rm.type === 'store' && ws !== 'high' && ws !== 'shop') ws = 'high';
      const m = 0.35;
      let free = [[Math.max(al.a, w.a) + m + (al.a <= w.a + EPS ? 0 : ti / 2), Math.min(al.b, w.b) - m - (al.b >= w.b - EPS ? 0 : ti / 2)]];
      for (const op of w.openings) { const lo = op.c - op.w / 2 - 0.3, hi = op.c + op.w / 2 + 0.3; free = free.flatMap(([p, q]) => (hi <= p || lo >= q ? [[p, q]] : [[p, lo], [hi, q]])); }
      // keep windows off the stair run where it climbs along this wall (a tall pane would show the stair cut through it)
      for (const st of stairs) if (st.storey === w.s) {
        const lo = w.axis === 'x' ? st.rect[0] : st.rect[1], hi = w.axis === 'x' ? st.rect[2] : st.rect[3];
        const dist = w.axis === 'x' ? Math.min(Math.abs(st.rect[1] - w.line), Math.abs(st.rect[3] - w.line)) : Math.min(Math.abs(st.rect[0] - w.line), Math.abs(st.rect[2] - w.line));
        if (dist < 0.6 && (ws === 'full' || ws === 'shop')) free = free.flatMap(([p, q]) => (hi <= p || lo >= q ? [[p, q]] : [[p, lo - 0.2], [hi + 0.2, q]]));
      }
      for (const [p, q] of free) {
        const L = q - p; if (L < 0.55) continue;
        const add = (c, wd, y0, y1) => { const op = { c, w: wd, y0, y1, kind: 'window', ws, room: rm }; w.openings.push(op); recordOpening(w, op); };
        if (ws === 'full' || ws === 'shop') { if (L >= 0.8) add((p + q) / 2, L, ws === 'shop' ? 0.55 : 0, ws === 'shop' ? Math.min(H - 0.45, 2.95) : H - 0.3); }
        else if (ws === 'ribbon') { if (L >= 1.2) add((p + q) / 2, L - 0.3, 1.0, Math.min(H - 0.3, 2.35)); }
        else if (ws === 'high') { const n = Math.max(1, Math.floor(L / 3)); for (let k = 0; k < n; k++) add(p + (k + 0.5) * (L / n), Math.min(1.3, L - 0.1), H - 1.6, H - 0.6); }
        else if (ws === 'small') add((p + q) / 2, Math.min(0.85, L - 0.05), Math.min(1.45, H - 1.0), Math.min(2.1, H - 0.35));
        else if (ws === 'shoji') { const n = Math.max(1, Math.round(L / 2.2)); const wd = L / n - 0.25; for (let k = 0; k < n; k++) add(p + (k + 0.5) * (L / n), wd, 0.75, Math.min(H - 0.4, 2.1)); }
        else { // punched / tall
          const ww = Math.min(winDefaults.winW, L - 0.05), gap = Math.max(1.1, ww * 1.1);
          const n = Math.max(1, Math.floor((L + gap) / (ww + gap)));
          const y0 = ws === 'tall' ? (w.s === 0 && style.furniture === 'shop' ? 0.6 : winDefaults.winSill) : winDefaults.winSill;
          const y1 = Math.min(H - 0.3, ws === 'tall' ? winDefaults.winHead : winDefaults.winHead);
          for (let k = 0; k < n; k++) add(p + (k + 0.5) * (L / n), ww, y0, y1);
        }
      }
    }
  }

  // ---- wall meshes ---------------------------------------------------------------------------------------------------------------------------------
  const outerT = (w) => w.t * 0.42; // outer leaf thickness: windows sit at its inner edge
  B.framePlane = (w) => w.t / 2 - outerT(w);
  for (const w of walls) {
    const M = w.ext ? E : I;
    const s = w.s, y0 = FL[s], H = ST[s].height, key = extKey(s), sw = swap(key);
    const origin = w.axis === 'x' ? [0, y0, w.line] : [w.line, y0, 0];
    M.push().at(origin[0], origin[1], origin[2], w.rot);
    const U = (v) => w.sign * v; // along -> local u
    const ops = w.openings.slice().sort((p, q) => p.c - q.c);
    const brk = new Set([w.a, w.b]);
    for (const op of ops) { brk.add(clamp(op.c - op.w / 2, w.a, w.b)); brk.add(clamp(op.c + op.w / 2, w.a, w.b)); }
    if (w.ext) for (const al of w.along) { if (al.a > w.a + EPS && al.a < w.b - EPS) brk.add(al.a); if (al.b > w.a + EPS && al.b < w.b - EPS) brk.add(al.b); }
    const xs = [...brk].sort((p, q) => p - q);
    const edgeKind = (v) => (near(v, w.a) || near(v, w.b) ? 'corner' : ops.some((op) => near(op.c - op.w / 2, v) || near(op.c + op.w / 2, v)) ? 'open' : 'join');
    for (let k = 0; k < xs.length - 1; k++) {
      const p = xs[k], q = xs[k + 1]; if (q - p < 1e-3) continue;
      const mid = (p + q) / 2, op = ops.find((o) => mid > o.c - o.w / 2 && mid < o.c + o.w / 2);
      const rm = w.ext ? (w.along.find((al) => mid >= al.a - EPS && mid <= al.b + EPS) || {}).room : null;
      const inKey = w.ext ? (rm ? rm.wallKey : 'paint') : null;
      const u0 = Math.min(U(p), U(q)), u1 = Math.max(U(p), U(q));
      const eP = edgeKind(p), eQ = edgeKind(q);
      const eLo = w.sign > 0 ? eP : eQ, eHi = w.sign > 0 ? eQ : eP; // which end is at -u (nx) / +u (px)
      const spans = op ? [[0, op.y0], [op.y1, H]] : [[0, H]];
      for (const [ya, yb] of spans) {
        if (yb - ya < 0.01) continue;
        const cy = (ya + yb) / 2, sy = yb - ya, cu = (u0 + u1) / 2, su = u1 - u0;
        const endFace = (f, kOut, kIn) => { const e = f === 'nx' ? eLo : eHi; return e === 'join' ? null : e === 'corner' ? kOut : kIn; };
        if (w.ext) {
          const to = outerT(w), zo = w.t / 2 - to / 2;
          const ti2 = w.t - to, zc = -w.t / 2 + ti2 / 2;
          M.box((f) => (f === 'nz' ? null : f === 'px' || f === 'nx' ? endFace(f, key, key) : key), cu, cy, zo, su, sy, to, { swap: sw });
          M.box((f) => (f === 'pz' ? null : f === 'nz' ? inKey : f === 'px' || f === 'nx' ? endFace(f, key, 'paint') : (f === 'py' && yb >= H - 1e-3) ? null : 'paint'), cu, cy, zc, su, sy, ti2, { swap: false });
          if (style.logs || plan.extras?.logs) logsOn(M, w, u0, u1, ya, yb, eLo, eHi);
        } else {
          const kp = w.pos.wallKey, kn = w.neg.wallKey;
          M.box((f) => (f === 'pz' ? kp : f === 'nz' ? kn : f === 'px' || f === 'nx' ? endFace(f, 'paint', 'paint') : f === 'ny' && ya > 0 ? 'paint' : null), cu, cy, 0, su, sy, w.t);
        }
        // colliders: walls are solid except door and passage openings (glass blocks too)
        if (!op || op.kind === 'window') colBox(M, cu, cy, 0, su, sy, w.t, 'wall');
        else if (ya > 0) colBox(M, cu, cy, 0, su, sy, w.t, 'wall');
      }
      if (op && op.kind === 'window') colBox(M, (u0 + u1) / 2, (op.y0 + op.y1) / 2, 0, u1 - u0, op.y1 - op.y0, w.t, 'glass');
    }
    // openings: windows, door frames, passages
    for (const op of ops) {
      const u0 = Math.min(U(op.c - op.w / 2), U(op.c + op.w / 2)), u1 = Math.max(U(op.c - op.w / 2), U(op.c + op.w / 2));
      if (op.kind === 'window') windowUnit(M, w, op, u0, u1);
      else if (op.kind === 'door') doorFrame(M, w, op, u0, u1);
      else if (op.kind === 'open') { lining(M, w, u0, u1, op.y1, intTrim); }
    }
    if (w.ext && plan.extras?.halfTimber) halfTimber(M, w, ops, H);
    M.pop();
  }

  function logsOn(M, w, u0, u1, ya, yb, eLo, eHi) {
    const r = 0.15, step = 0.28, off = w.axis === 'z' ? step / 2 : 0, z = w.t / 2 - 0.05;
    for (let y = r * 0.9 + off; y < ST[w.s].height + 0.01; y += step) {
      if (y < ya + r * 0.6 || y > yb - r * 0.4) continue;
      const ext0 = eLo === 'corner' ? 0.34 : 0, ext1 = eHi === 'corner' ? 0.34 : 0;
      const a = u0 - ext0, b = u1 + ext1; M.tint(new THREE.Color().setHSL(0.07, 0.3, 0.75 + R() * 0.25));
      M.cyl('logs', (a + b) / 2, y, z, r, b - a, 10, 'x', true); M.tint(null);
    }
  }
  function halfTimber(M, w, ops, H) {
    const mode = plan.extras.halfTimber, z = w.t / 2 + 0.015, bw = 0.17;
    if (mode === 'full' && extKey(w.s) !== 'wall2' && NS > 1) return; // stone ground floor, timbered upper
    const u0 = Math.min(w.sign * w.a, w.sign * w.b) - (w.axis === 'x' ? 0 : 0), u1 = Math.max(w.sign * w.a, w.sign * w.b);
    const ux = w.axis === 'z' ? [u0 - w.t, u1 + w.t] : [u0, u1];
    if (mode === 'full') { M.box('trim', (ux[0] + ux[1]) / 2, bw / 2, z, ux[1] - ux[0], bw, 0.05); M.box('trim', (ux[0] + ux[1]) / 2, H - bw / 2, z, ux[1] - ux[0], bw, 0.05); }
    const posts = new Set([ux[0] + bw / 2, ux[1] - bw / 2]);
    const winU = ops.map((op) => [Math.min(w.sign * (op.c - op.w / 2), w.sign * (op.c + op.w / 2)), Math.max(w.sign * (op.c - op.w / 2), w.sign * (op.c + op.w / 2)), op]);
    for (const [a, b] of winU) { posts.add(a - bw / 2 - 0.02); posts.add(b + bw / 2 + 0.02); }
    const ps = [...posts].sort((p, q) => p - q);
    const all = [ps[0]];
    for (let i = 1; i < ps.length; i++) { const gap = ps[i] - ps[i - 1]; const n = Math.floor(gap / (mode === 'full' ? 1.1 : 1.8)); for (let k = 1; k <= n; k++) { const u = ps[i - 1] + (gap * k) / (n + 1); if (!winU.some(([a, b]) => u > a - 0.1 && u < b + 0.1)) all.push(u); } all.push(ps[i]); }
    for (const u of all) M.box('trim', u, H / 2, z, bw, H, 0.05);
    if (mode === 'full') {
      for (const [a, b, op] of winU) { if (op.y0 > 0.3) M.box('trim', (a + b) / 2, op.y0 - bw / 2, z, b - a + bw * 2, bw, 0.05); M.box('trim', (a + b) / 2, op.y1 + bw / 2, z, b - a + bw * 2, bw, 0.05); }
      // braces in the corner panels
      for (const [pa, pb] of [[all[0], all[1]], [all[all.length - 2], all[all.length - 1]]]) {
        if (pb - pa < 0.6 || winU.some(([a, b]) => a < pb && b > pa)) continue;
        M.beam('trim', pa, bw, pb, H - bw, z, bw * 0.9, 0.05);
      }
    } else M.box('trim', (ux[0] + ux[1]) / 2, ST[w.s].height * 0.36, z, ux[1] - ux[0], 0.12, 0.05);
  }

  function lining(M, w, u0, u1, h, key) { // reveal boards + architraves around a passage or inner door
    const T = w.t + 0.03, a = 0.07;
    M.box(key, u0 + 0.012, h / 2, 0, 0.024, h, T); M.box(key, u1 - 0.012, h / 2, 0, 0.024, h, T); M.box(key, (u0 + u1) / 2, h - 0.012, 0, u1 - u0, 0.024, T);
    for (const sg of [1, -1]) {
      const z = sg * (w.t / 2 + 0.008);
      M.box(key, u0 - a / 2 + 0.01, (h + a) / 2, z, a, h + a, 0.016); M.box(key, u1 + a / 2 - 0.01, (h + a) / 2, z, a, h + a, 0.016); M.box(key, (u0 + u1) / 2, h + a / 2, z, u1 - u0 + a * 2 - 0.02, a, 0.016);
    }
  }

  function windowUnit(M, w, op, u0, u1) {
    const zP = B.framePlane(w), h0 = op.y0, h1 = op.y1, ws = op.ws, W = u1 - u0, Hh = h1 - h0;
    const fk = 'frame';
    const fwx = ws === 'full' || ws === 'shop' ? fw : fw * 1.1;
    M.box(fk, u0 + fwx / 2, (h0 + h1) / 2, zP, fwx, Hh, fd); M.box(fk, u1 - fwx / 2, (h0 + h1) / 2, zP, fwx, Hh, fd);
    M.box(fk, (u0 + u1) / 2, h1 - fwx / 2, zP, W - fwx * 2, fwx, fd); M.box(fk, (u0 + u1) / 2, h0 + fwx / 2, zP, W - fwx * 2, fwx, fd);
    const gu0 = u0 + fwx, gu1 = u1 - fwx, gy0 = h0 + fwx, gy1 = h1 - fwx;
    if (ws === 'shoji') { shojiPanel(M, gu0, gu1, gy0, gy1, zP, op.room ? op.room.glow : 0.5); }
    else {
      M.glow = op.room ? op.room.glow : 0.4; M.quad('glass', [gu0, gy0, zP], [gu1, gy0, zP], [gu1, gy1, zP], [gu0, gy1, zP], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); M.glow = 0;
      const mull = ws === 'full' || ws === 'shop' || ws === 'ribbon' ? (style.mullion || 1.2) : 0;
      if (mull) {
        const n = Math.max(0, Math.round((gu1 - gu0) / mull) - 1);
        for (let k = 1; k <= n; k++) M.box(fk, gu0 + ((gu1 - gu0) * k) / (n + 1), (gy0 + gy1) / 2, zP, fw * 0.8, gy1 - gy0, fd * 0.9);
        if (ws === 'shop' && Hh > 2.0) M.box(fk, (gu0 + gu1) / 2, gy1 - 0.45, zP, gu1 - gu0, fw * 0.8, fd * 0.9);
      } else if (style.muntins && ws !== 'small') {
        const [cn, rn] = style.muntins; const mt = 0.024;
        const meet = Hh > 1.1 && ws !== 'tall'; const ym = (gy0 + gy1) / 2;
        if (meet) M.box(fk, (gu0 + gu1) / 2, ym, zP, gu1 - gu0, 0.05, fd);
        if (ws === 'tall') M.box(fk, (gu0 + gu1) / 2, (gy0 + gy1) / 2, zP, 0.05, gy1 - gy0, fd);
        for (let k = 1; k < cn; k++) M.box(fk, gu0 + ((gu1 - gu0) * k) / cn, ym, zP + 0.01, mt, gy1 - gy0, 0.03);
        for (let k = 1; k < rn * (meet ? 2 : 1); k++) M.box(fk, (gu0 + gu1) / 2, gy0 + ((gy1 - gy0) * k) / (rn * (meet ? 2 : 1)), zP + 0.01, gu1 - gu0, mt, 0.03);
      } else if (ws === 'punched' && W > 1.6) M.box(fk, (gu0 + gu1) / 2, (gy0 + gy1) / 2, zP, fw * 0.8, gy1 - gy0, fd * 0.9);
    }
    if (!w.ext) return;
    // sills: outside (drips off the wall) and inside board
    if (h0 > 0.12) {
      M.box('sill', (u0 + u1) / 2, h0 - 0.03, (zP + w.t / 2 + 0.06) / 2, W + 0.1, 0.06, w.t / 2 + 0.06 - zP);
      if (h0 > 0.4) M.box(rustic ? 'trim' : 'marble', (u0 + u1) / 2, h0 - 0.02, (-w.t / 2 - 0.04 + zP) / 2, W + 0.08, 0.035, zP + w.t / 2 + 0.04);
    }
    // trim around punched windows on boarded and plastered houses
    if ((style.palette.trim === 'frame_white' || style.palette.trim === 'painted') && ws !== 'full' && ws !== 'shop' && ws !== 'ribbon') {
      const a = 0.11, z = w.t / 2 + 0.012;
      M.box('trim', u0 - a / 2, (h0 + h1) / 2, z, a, Hh + a * 2, 0.024); M.box('trim', u1 + a / 2, (h0 + h1) / 2, z, a, Hh + a * 2, 0.024);
      M.box('trim', (u0 + u1) / 2, h1 + a / 2, z, W, a, 0.024); if (h0 < 0.12) M.box('trim', (u0 + u1) / 2, h0 - a / 2, z, W, a, 0.024);
    }
    if (style.shutters && (ws === 'punched' || ws === 'tall') && W < 1.6) shutters(M, w, u0, u1, h0, h1);
    if (plan.extras?.juliet && ws === 'tall' && w.s > 0 && !plan.balcony?.some((b) => b.storey === w.s && b.side === w.side && Math.abs(b.at - op.c) < b.width / 2)) railing(M, [[u0 - 0.05, w.t / 2 + 0.12], [u1 + 0.05, w.t / 2 + 0.12]], h0, 0.95, 'iron', false);
    if (plan.extras?.flowerBoxes && w.side === 'front' && h0 > 0.5) flowerBox(M, (u0 + u1) / 2, h0 - 0.06, w.t / 2 + 0.2, W + 0.1);
  }
  function shojiPanel(M, u0, u1, y0, y1, z, glow) {
    M.glow = glow; M.quad('paper', [u0, y0, z], [u1, y0, z], [u1, y1, z], [u0, y1, z], [0, 0, 1], [0, 0, (u1 - u0) * 2, 0, (u1 - u0) * 2, (y1 - y0) * 2, 0, (y1 - y0) * 2]); M.glow = 0;
    const nx = Math.max(2, Math.round((u1 - u0) / 0.32)), ny = Math.max(3, Math.round((y1 - y0) / 0.32));
    for (let k = 1; k < nx; k++) M.box('frame', u0 + ((u1 - u0) * k) / nx, (y0 + y1) / 2, z, 0.022, y1 - y0, 0.035);
    for (let k = 1; k < ny; k++) M.box('frame', (u0 + u1) / 2, y0 + ((y1 - y0) * k) / ny, z, u1 - u0, 0.022, 0.035);
  }
  function shutters(M, w, u0, u1, h0, h1) {
    const W = (u1 - u0) / 2, z = w.t / 2 + 0.03; M.tint(style.shutters);
    for (const [a, b] of [[u0 - W - 0.03, u0 - 0.03], [u1 + 0.03, u1 + W + 0.03]]) {
      M.box('painted', a + 0.03, (h0 + h1) / 2, z, 0.06, h1 - h0, 0.04); M.box('painted', b - 0.03, (h0 + h1) / 2, z, 0.06, h1 - h0, 0.04);
      M.box('painted', (a + b) / 2, h1 - 0.04, z, b - a, 0.08, 0.04); M.box('painted', (a + b) / 2, h0 + 0.04, z, b - a, 0.08, 0.04);
      for (let y = h0 + 0.12; y < h1 - 0.1; y += 0.075) M.box('painted', (a + b) / 2, y, z, b - a - 0.1, 0.05, 0.012, { skip: 'nz' });
    }
    M.tint(null);
  }
  function flowerBox(M, u, y, z, W) {
    M.tint(0x6a4a30); M.box('wood', u, y - 0.12, z, W, 0.22, 0.24); M.tint(null);
    shrub(M, u, y + 0.05, z, W * 0.5, 0.22, 0.16, 6, [0.25, 0.55, 0.3], true);
  }

  function doorFrame(M, w, op, u0, u1) {
    const d = op.door, h = op.y1, zP = w.ext ? B.framePlane(w) : 0;
    if (d.inner) lining(M, w, u0, u1, h, intTrim);
    else if (d.kind === 'barn') { M.box('metal', (u0 + u1) / 2 + op.w / 2, h + 0.14, w.t / 2 + 0.07, op.w * 2 + 0.4, 0.07, 0.05); M.box('trim', (u0 + u1) / 2, h + 0.07, w.t / 2 + 0.01, op.w + 0.2, 0.14, 0.02); }
    else {
      const k = 'frame', f = d.kind === 'sliding' ? fw : fw * 1.2;
      M.box(k, u0 + f / 2, h / 2, zP, f, h, fd + 0.02); M.box(k, u1 - f / 2, h / 2, zP, f, h, fd + 0.02); M.box(k, (u0 + u1) / 2, h - f / 2, zP, u1 - u0, f, fd + 0.02);
      M.box('sill', (u0 + u1) / 2, -0.015, (zP + w.t / 2 + 0.05) / 2, u1 - u0 + 0.04, 0.03, w.t / 2 + 0.05 - zP);
      if ((style.palette.trim === 'frame_white' || style.palette.trim === 'painted') && d.kind !== 'sliding') {
        const a = 0.12, z = w.t / 2 + 0.012; M.box('trim', u0 - a / 2, (h + a) / 2, z, a, h + a, 0.024); M.box('trim', u1 + a / 2, (h + a) / 2, z, a, h + a, 0.024); M.box('trim', (u0 + u1) / 2, h + a / 2, z, u1 - u0 + 2 * a, a, 0.024);
      }
    }
    // the moving part: hinge / track position in object space
    const inner = d.inner;
    const inside = inner ? (d.into === w.pos ? 1 : -1) : -1; // local z sign of the room the door swings into
    // world-ish: the leaf origin in the wall frame, then to object space
    const f = d.kind === 'sliding' || inner ? 0 : fw * 1.2;
    const lu0 = u0 + f, lu1 = u1 - f, lh = h - (inner ? 0.01 : f);
    const zDoor = inner ? 0 : zP - (d.kind === 'sliding' ? 0.0 : fd / 2 + 0.03);
    const hingeLeft = R() < 0.5;
    const toObj = (u, y, z) => [M.x + M.cs * u + M.sn * z, M.y + y, M.z - M.sn * u + M.cs * z];
    const ang = Math.atan2(M.sn, M.cs);
    B.doorSpecs.push({ ...d, w: lu1 - lu0, h: lh, wallT: w.t, ext: w.ext, storey: w.s,
      origin: toObj(hingeLeft ? lu0 : lu1, 0, zDoor), centre: toObj((lu0 + lu1) / 2, lh / 2, 0), rot: ang, hingeLeft, inside, zP, side: w.side,
      outward: w.ext ? [M.sn, M.cs] : null, mid: toObj((u0 + u1) / 2, 0, 0), u0: lu0, u1: lu1, frameRot: ang, frameOrigin: [M.x, M.y, M.z], room: d.into || (w.along && (w.along.find((al) => op.c >= al.a && op.c <= al.b) || {}).room) });
  }

  // ---- slabs -----------------------------------------------------------------------------------------------------------------------------------
  const inR = (r, x, z) => x > r[0] + 1e-4 && x < r[2] - 1e-4 && z > r[1] + 1e-4 && z < r[3] - 1e-4;
  B.inR = inR;
  const terraces = [];
  for (let s = 0; s <= NS; s++) {
    const up = s < NS ? ST[s].rect : null, dn = s > 0 ? ST[s - 1].rect : null;
    const top = s === NS;
    const y0 = s === 0 ? -plinth : CL[s - 1], y1 = s === 0 ? 0 : top ? CL[s - 1] + (plan.roof?.type === 'flat' ? slabT : 0.15) : FL[s];
    const holes = stairs.filter((st) => st.storey === s - 1).map((st) => st.rect);
    const xs = new Set(), zs = new Set();
    for (const r of [up, dn, ...holes].filter(Boolean)) { xs.add(r[0]); xs.add(r[2]); zs.add(r[1]); zs.add(r[3]); }
    for (const rm of rooms) if (rm.storey === s || rm.storey === s - 1) { xs.add(rm.rect[0]); xs.add(rm.rect[2]); zs.add(rm.rect[1]); zs.add(rm.rect[3]); }
    const X = [...xs].sort((a, b) => a - b), Z = [...zs].sort((a, b) => a - b);
    const filled = (x, z) => !!((up && inR(up, x, z)) || (dn && inR(dn, x, z))) && !holes.some((h) => inR(h, x, z));
    const isHole = (x, z) => holes.some((h) => inR(h, x, z));
    for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
      const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2; if (!filled(cx, cz)) continue;
      const sx = X[i + 1] - X[i], sz = Z[j + 1] - Z[j];
      const inUp = up && inR(up, cx, cz), inDn = dn && inR(dn, cx, cz);
      const rmUp = inUp ? roomAt(s, cx, cz) : null;
      const topKey = top ? (plan.roof?.type === 'flat' ? 'roof' : null) : inUp ? (rmUp ? rmUp.floorKey : 'floor') : 'deck';
      if (!inUp && !top && s > 0) terraces.push([X[i], Z[j], X[i + 1], Z[j + 1], s]);
      const nb = { px: [X[i + 1] + 1e-3, cz], nx: [X[i] - 1e-3, cz], pz: [cx, Z[j + 1] + 1e-3], nz: [cx, Z[j] - 1e-3] };
      const M = E;
      M.box((f) => {
        if (f === 'py') return topKey; if (f === 'ny') return s === 0 ? null : inDn ? 'ceiling' : 'soffit';
        const [qx, qz] = nb[f]; if (filled(qx, qz)) return null; if (isHole(qx, qz)) return 'ceiling';
        return s === 0 ? 'plinth' : top ? extKey(NS - 1) : (B.palette.band ? 'band' : (inUp ? extKey(s) : extKey(s - 1)));
      }, cx, (y0 + y1) / 2, cz, sx, y1 - y0, sz, { swap: swap(top ? extKey(NS - 1) : extKey(Math.max(0, s - 1))) });
      if (!top || plan.roof?.type === 'flat') cols.push({ type: 'box', size: [sx, y1 - y0, sz], position: [cx, (y0 + y1) / 2, cz], rotation: 0, tag: 'floor' });
    }
  }
  B.terraces = terraces;

  // ---- stairs ----------------------------------------------------------------------------------------------------------------------------------
  for (const st of stairs) {
    const s = st.storey; if (s >= NS - 1 + (plan.roof?.type === 'flat' && plan.extras?.rooftop ? 1 : 0)) continue;
    const r = st.rect, rise = FL[s + 1] - FL[s], n = Math.ceil(rise / 0.185), rh = rise / n;
    const alongX = st.dir === '+x' || st.dir === '-x', sgn = st.dir[0] === '+' ? 1 : -1;
    const L = alongX ? r[2] - r[0] : r[3] - r[1], Wd = alongX ? r[3] - r[1] : r[2] - r[0], g = L / (n - 1);
    // frame: local x along the climb, local z across; origin at the stair's foot centre
    const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
    const foot = alongX ? [sgn > 0 ? r[0] : r[2], cz] : [cx, sgn > 0 ? r[1] : r[3]];
    const rot = alongX ? (sgn > 0 ? 0 : Math.PI) : (sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
    I.push().at(foot[0], FL[s], foot[1], rot);
    const open = style.stairs === 'open';
    for (let i = 1; i < n; i++) {
      const x0 = (i - 1) * g, top = i * rh;
      if (open) { I.box('oak', x0 + g / 2, top - 0.03, 0, g + 0.03, 0.06, Wd - 0.04); }
      else { I.box((f) => (f === 'py' ? 'floor' : 'paint'), x0 + g / 2, top - (rh + 0.16) / 2, 0, g, rh + 0.16, Wd); }
      colBox(I, x0 + g / 2, top / 2, 0, g, top, Wd, 'stairs');
    }
    if (open) for (const zz of [-Wd / 2 + 0.03, Wd / 2 - 0.03]) I.beam('frame', -0.05, -0.12, L + 0.02, rise - 0.12, zz, 0.26, 0.05);
    else { I.beam('paint', 0, -0.12, L, rise - 0.2, 0, 0.12, Wd); }
    // which long sides are open (no wall within 15 cm): rails there
    const rm = roomAt(s, cx, cz);
    const sidesOpen = [-1, 1].filter((sd) => {
      if (!rm) return true;
      const edgeCoord = alongX ? (sd * (rot === 0 ? 1 : -1) > 0 ? r[3] : r[1]) : (sd * (rot === -Math.PI / 2 ? 1 : -1) > 0 ? r[0] : r[2]);
      const wallCoords = alongX ? [rm.inner[1], rm.inner[3]] : [rm.inner[0], rm.inner[2]];
      return !wallCoords.some((wc) => Math.abs(wc - edgeCoord) < 0.15);
    });
    for (const sd of sidesOpen) {
      const z = sd * (Wd / 2 - 0.03);
      stairRail(I, z, L, rise, g, rh, n);
    }
    I.pop();
    // rails round the hole upstairs: every hole edge not against a wall and not the arrival edge
    const upRm = roomAt(s + 1, cx, cz);
    const edges = [[[r[0], r[1]], [r[2], r[1]]], [[r[2], r[1]], [r[2], r[3]]], [[r[2], r[3]], [r[0], r[3]]], [[r[0], r[3]], [r[0], r[1]]]];
    for (const [p, q] of edges) {
      const horiz = near(p[1], q[1]); const coord = horiz ? p[1] : p[0];
      const arrival = alongX ? (!horiz && near(coord, sgn > 0 ? r[2] : r[0])) : (horiz && near(coord, sgn > 0 ? r[3] : r[1]));
      if (arrival) continue;
      if (upRm) { const wc = horiz ? [upRm.inner[1], upRm.inner[3]] : [upRm.inner[0], upRm.inner[2]]; if (wc.some((c) => Math.abs(c - coord) < 0.2)) continue; }
      I.push().at(0, FL[s + 1], 0); railing(I, [p, q], 0, 0.95, style.railing || 'glass', true); I.pop();
    }
  }
  function stairRail(M, z, L, rise, g, rh, n) {
    const kind = style.railing || 'glass', hgt = 0.92;
    if (kind === 'glass') {
      M.quad('glass', [0, 0.05, z], [L, rise + 0.05 - rh, z], [L, rise + hgt - rh, z], [0, hgt, z], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
      M.beam('frame', -0.05, hgt + 0.02, L + 0.05, rise + hgt - rh + 0.02, z, 0.045, 0.05);
    } else {
      M.beam(kind === 'iron' ? 'frame' : 'trim', -0.05, hgt, L + 0.05, rise + hgt - rh, z, 0.06, 0.06);
      for (let i = 1; i < n; i++) { const x = (i - 0.5) * g, y = i * rh; M.box(kind === 'iron' ? 'frame' : 'trim', x, y + hgt / 2 - 0.02, z, kind === 'iron' ? 0.018 : 0.04, hgt, kind === 'iron' ? 0.018 : 0.04); }
      M.box(kind === 'iron' ? 'frame' : 'trim', 0.05, hgt / 2 + 0.05, z, 0.09, hgt + 0.1, 0.09);
    }
  }

  // ---- railings: along a polyline [[x, z], ...] in the current frame, from y0 up `h`; kinds glass | wood | iron | parapet ---------------------
  function railing(M, pts, y0, h, kind, collide) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) continue;
      const a = Math.atan2(-(z1 - z0), x1 - x0); // local x along the segment
      M.push().at(x0, y0, z0, a);
      if (kind === 'glass') {
        M.quad('glass', [0.03, 0.06, 0], [L - 0.03, 0.06, 0], [L - 0.03, h - 0.04, 0], [0.03, h - 0.04, 0], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
        M.box('frame', L / 2, h - 0.02, 0, L, 0.045, 0.05); M.box('frame', L / 2, 0.03, 0, L, 0.05, 0.04);
        for (const x of [0.02, L - 0.02]) M.box('frame', x, h / 2, 0, 0.04, h, 0.04);
      } else if (kind === 'iron') {
        M.box('frame', L / 2, h - 0.02, 0, L, 0.04, 0.05); M.box('frame', L / 2, 0.1, 0, L, 0.025, 0.025);
        const n = Math.max(1, Math.round(L / 0.12)); for (let k = 0; k <= n; k++) M.box('frame', (L * k) / n, h / 2, 0, 0.016, h, 0.016);
      } else { // wood: posts, top and bottom rails, square balusters
        const key = 'railing'; M.box(key, L / 2, h - 0.03, 0, L, 0.06, 0.1); M.box(key, L / 2, 0.1, 0, L, 0.05, 0.06);
        for (const x of [0.05, L - 0.05]) M.box(key, x, h / 2 + 0.03, 0, 0.1, h + 0.06, 0.1);
        const n = Math.max(1, Math.round(L / 0.13)); for (let k = 1; k < n; k++) M.box(key, (L * k) / n, h / 2, 0, 0.04, h - 0.1, 0.04);
      }
      if (collide) colBox(M, L / 2, h / 2, 0, L, h, 0.08, 'rail');
      M.pop();
    }
  }
  B.railing = railing;

  // terraces on lower roofs: deck surface comes from the slab; rails on their open edges
  for (const [x0, z0, x1, z1, s] of terraces) {
    const r = ST[s].rect, dn = ST[s - 1].rect;
    const kind = plan.terrace?.rail || style.railing || 'glass';
    const edges = [[[x0, z1], [x1, z1], 'pz'], [[x1, z0], [x0, z0], 'nz'], [[x1, z1], [x1, z0], 'px'], [[x0, z0], [x0, z1], 'nx']];
    for (const [p, q, f] of edges) {
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, o = { pz: [0, 0.05], nz: [0, -0.05], px: [0.05, 0], nx: [-0.05, 0] }[f];
      const ox = mx + o[0], oz = mz + o[1];
      if (inR(r, ox, oz) || inR(dn, ox, oz)) continue; // neighbouring cell or the upper storey's wall
      const ins = { pz: [0, -0.08], nz: [0, 0.08], px: [-0.08, 0], nx: [0.08, 0] }[f];
      E.push().at(0, FL[s], 0); railing(E, [[p[0] + ins[0], p[1] + ins[1]], [q[0] + ins[0], q[1] + ins[1]]], 0, 1.0, kind, true); E.pop();
    }
  }
  // the last storey's edge is the eaves line: keep (for roof)
  roof(B);
}
// ---------------------------------------------------------------------------------------------------------------------------------------------------
// roofs: a slab with thickness over the top storey (soffit under, fascia round the edge), gable / shed fills in the wall material
function roof(B) {
  const { plan, style, E } = B; const ST = plan.storeys, NS = ST.length, top = NS - 1, r = ST[top].rect;
  const rf = { type: 'hip', pitch: 25, overhang: 0.6, ...(plan.roof || {}) };
  const wallKey = ST[top].ext || (top > 0 && B.palette.wall2 ? 'wall2' : 'wall');
  const swapW = (() => { const p = B.palette[wallKey]; const sp = Array.isArray(p) ? p : MAT_SPECS[p]; return !!(sp && sp[1] && sp[1].swap); })();
  if (rf.type === 'flat') {
    const yb = B.CL[top] + plan.slab, ph = rf.parapet ?? 0.9, tp = plan.wall * 0.7;
    B.roofTopAt = () => yb + ph;
    const segs = [[r[0], r[3] - tp, r[2], r[3]], [r[0], r[1], r[2], r[1] + tp], [r[0], r[1] + tp, r[0] + tp, r[3] - tp], [r[2] - tp, r[1] + tp, r[2], r[3] - tp]];
    for (const [x0, z0, x1, z1] of segs) {
      E.box((f) => (f === 'py' ? null : f === 'ny' ? null : wallKey), (x0 + x1) / 2, yb + ph / 2, (z0 + z1) / 2, x1 - x0, ph, z1 - z0, { swap: swapW });
      E.box('sill', (x0 + x1) / 2, yb + ph + 0.03, (z0 + z1) / 2, x1 - x0 + 0.08, 0.06, z1 - z0 + 0.08);
      B.colliders.push({ type: 'box', size: [x1 - x0, ph, z1 - z0], position: [(x0 + x1) / 2, yb + ph / 2, (z0 + z1) / 2], rotation: 0, tag: 'wall' });
    }
    if (plan.roof?.overhang > 0) { // a floating roof: a thin slab that runs out past the walls, a crisp fascia, a timber soffit with downlights
      const ov = rf.overhang, et = rf.edge ?? 0.34, ytop = yb + 0.08, y0 = ytop - et, X0 = r[0] - ov, X1 = r[2] + ov, Z0 = r[1] - ov, Z1 = r[3] + ov;
      for (const [a0, b0, a1, b1] of cutRect([X0, Z0, X1, Z1], r)) {
        E.box((f) => (f === 'py' ? 'roof' : f === 'ny' ? 'soffit' : 'band'), (a0 + a1) / 2, (y0 + ytop) / 2, (b0 + b1) / 2, a1 - a0, et, b1 - b0, { swapY: true });
        B.colliders.push({ type: 'box', size: [a1 - a0, et, b1 - b0], position: [(a0 + a1) / 2, (y0 + ytop) / 2, (b0 + b1) / 2], rotation: 0, tag: 'roof' });
      }
      const down = (x, z) => { E.cyl('frame', x, y0 - 0.004, z, 0.075, 0.008, 16); E.cyl('lamp', x, y0 - 0.009, z, 0.055, 0.004, 16); };
      let n = 0; for (const [ax, az, bx, bz] of [[X0 + 0.8, r[3] + ov / 2, X1 - 0.8, r[3] + ov / 2], [r[2] + ov / 2, r[1] + 0.8, r[2] + ov / 2, r[3] - 0.8], [r[0] - ov / 2, r[1] + 0.8, r[0] - ov / 2, r[3] - 0.8]]) {
        const L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(L / 2.2));
        for (let k = 0; k <= m; k++) { const x = ax + ((bx - ax) * k) / m, z = az + ((bz - az) * k) / m; down(x, z); if (n++ % 2 === 0) B.lightSpots.push({ p: [x, y0 - 0.3, z], color: 0xffc27a, intensity: 4, distance: 6, kind: 'out' }); }
      }
      B.roofTopAt = () => ytop;
    }
    if (plan.extras?.cornice) for (const [k, dz, h] of [[0, 0.07, 0.12], [1, 0.15, 0.1], [2, 0.24, 0.08]]) {
      const y = yb - 0.32 + k * 0.11 + h / 2;
      E.box('sill', 0, y, r[3] + dz / 2 - 0.001, r[2] - r[0] + dz * 2, h, dz);
      E.box('sill', r[0] - dz / 2, y, (r[1] + r[3]) / 2, dz, h, r[3] - r[1]); E.box('sill', r[2] + dz / 2, y, (r[1] + r[3]) / 2, dz, h, r[3] - r[1]);
    }
    if (plan.extras?.rooftop) { // plant on the roof: condensers, a water tank, a vent stack
      const R = B.R;
      for (let k = 0; k < 3; k++) { const x = r[0] + 2 + R() * (r[2] - r[0] - 4), z = r[1] + 1.5 + k * 1.6; E.box('metal', x, yb + 0.45, z, 1.1, 0.9, 1.0); E.tint(0x222222); E.cyl('black', x, yb + 0.91, z, 0.36, 0.02, 16); E.tint(null); }
      E.cyl('metal', r[2] - 2.4, yb + 1.2, r[1] + 2.4, 0.9, 2.4, 20); E.box('frame', r[2] - 2.4, yb + 0.1, r[1] + 2.4, 2.0, 0.2, 2.0);
    }
    return;
  }
  const p = (rf.pitch * Math.PI) / 180, tp = Math.tan(p), o = rf.overhang;
  const yb = B.CL[top] + 0.15, th = rf.type === 'pagoda' ? 0.32 : 0.2, dv = th / Math.cos(p);
  const Ex = [r[0] - o, r[1] - o, r[2] + o, r[3] + o];
  const ye = yb - o * tp;
  const ridgeX = rf.type === 'gable' ? (rf.ridge ? rf.ridge === 'x' : (r[2] - r[0]) >= (r[3] - r[1])) : true;
  const fascia = 'fascia', soffit = 'soffit', roofK = 'roof';
  // a plane: bottom corners A B (eave, from left to right seen from outside) C D (top: C over B, D over A); s along the eave, t up the slope
  const planes = [];
  const P = (x, y, z) => [x, y, z];
  const lift = rf.type === 'pagoda' ? (rf.lift ?? 0.5) : 0;
  const tiers = rf.type === 'pagoda' ? (rf.tiers || 1) : 1;
  function hipPlanes(Ex, ye, wantRidgeX) {
    const w = Ex[2] - Ex[0], d = Ex[3] - Ex[1], cx = (Ex[0] + Ex[2]) / 2, cz = (Ex[1] + Ex[3]) / 2;
    if (w >= d || !wantRidgeX) {
      const h = Math.min(w, d) / 2, yr = ye + h * tp;
      if (w >= d) {
        planes.push({ A: P(Ex[0], ye, Ex[3]), B: P(Ex[2], ye, Ex[3]), C: P(Ex[2] - h, yr, cz), D: P(Ex[0] + h, yr, cz), run: h, u: [1, 0] });
        planes.push({ A: P(Ex[2], ye, Ex[1]), B: P(Ex[0], ye, Ex[1]), C: P(Ex[0] + h, yr, cz), D: P(Ex[2] - h, yr, cz), run: h, u: [-1, 0] });
        planes.push({ A: P(Ex[2], ye, Ex[3]), B: P(Ex[2], ye, Ex[1]), C: P(Ex[2] - h, yr, cz), D: P(Ex[2] - h, yr, cz), run: h, u: [0, -1] });
        planes.push({ A: P(Ex[0], ye, Ex[1]), B: P(Ex[0], ye, Ex[3]), C: P(Ex[0] + h, yr, cz), D: P(Ex[0] + h, yr, cz), run: h, u: [0, 1] });
      } else {
        planes.push({ A: P(Ex[2], ye, Ex[3]), B: P(Ex[2], ye, Ex[1]), C: P(cx, yr, Ex[1] + h), D: P(cx, yr, Ex[3] - h), run: h, u: [0, -1] });
        planes.push({ A: P(Ex[0], ye, Ex[1]), B: P(Ex[0], ye, Ex[3]), C: P(cx, yr, Ex[3] - h), D: P(cx, yr, Ex[1] + h), run: h, u: [0, 1] });
        planes.push({ A: P(Ex[0], ye, Ex[3]), B: P(Ex[2], ye, Ex[3]), C: P(cx, yr, Ex[3] - h), D: P(cx, yr, Ex[3] - h), run: h, u: [1, 0] });
        planes.push({ A: P(Ex[2], ye, Ex[1]), B: P(Ex[0], ye, Ex[1]), C: P(cx, yr, Ex[1] + h), D: P(cx, yr, Ex[1] + h), run: h, u: [-1, 0] });
      }
      return { yr, h };
    }
  }
  let ridge = null;
  if (rf.type === 'hip' || rf.type === 'pagoda') {
    const { yr, h } = hipPlanes(Ex, ye, true);
    ridge = (Ex[2] - Ex[0]) >= (Ex[3] - Ex[1]) ? [[Ex[0] + h, Ex[2] - h, 'x'], yr] : [[Ex[1] + h, Ex[3] - h, 'z'], yr];
    B.roofTopAt = (x, z) => ye + Math.max(0, Math.min(x - Ex[0], Ex[2] - x, z - Ex[1], Ex[3] - z)) * tp + dv;
  } else if (rf.type === 'gable') {
    if (ridgeX) {
      const h = (Ex[3] - Ex[1]) / 2, yr = ye + h * tp, cz = (Ex[1] + Ex[3]) / 2;
      planes.push({ A: P(Ex[0], ye, Ex[3]), B: P(Ex[2], ye, Ex[3]), C: P(Ex[2], yr, cz), D: P(Ex[0], yr, cz), run: h, u: [1, 0], rake: true });
      planes.push({ A: P(Ex[2], ye, Ex[1]), B: P(Ex[0], ye, Ex[1]), C: P(Ex[0], yr, cz), D: P(Ex[2], yr, cz), run: h, u: [-1, 0], rake: true });
      ridge = [[Ex[0], Ex[2], 'x'], yr];
      B.roofTopAt = (x, z) => ye + Math.max(0, Math.min(z - Ex[1], Ex[3] - z)) * tp + dv;
    } else {
      const h = (Ex[2] - Ex[0]) / 2, yr = ye + h * tp, cx = (Ex[0] + Ex[2]) / 2;
      planes.push({ A: P(Ex[2], ye, Ex[3]), B: P(Ex[2], ye, Ex[1]), C: P(cx, yr, Ex[1]), D: P(cx, yr, Ex[3]), run: h, u: [0, -1], rake: true });
      planes.push({ A: P(Ex[0], ye, Ex[1]), B: P(Ex[0], ye, Ex[3]), C: P(cx, yr, Ex[3]), D: P(cx, yr, Ex[1]), run: h, u: [0, 1], rake: true });
      ridge = [[Ex[1], Ex[3], 'z'], yr];
      B.roofTopAt = (x, z) => ye + Math.max(0, Math.min(x - Ex[0], Ex[2] - x)) * tp + dv;
    }
  } else if (rf.type === 'shed') {
    const run = Ex[3] - Ex[1], yr = ye + run * tp;
    planes.push({ A: P(Ex[0], ye, Ex[3]), B: P(Ex[2], ye, Ex[3]), C: P(Ex[2], yr, Ex[1]), D: P(Ex[0], yr, Ex[1]), run, u: [1, 0], rake: true, back: true });
    B.roofTopAt = (x, z) => ye + clamp(Ex[3] - z, 0, run) * tp + dv;
  }
  // emit the planes: top (roof), bottom (soffit), fascia on eaves and rakes
  const ns = lift ? 10 : 1, nt = lift ? 8 : 1;
  const liftAt = (s, t) => (lift ? lift * Math.pow(1 - t, 2.2) * (1 + 1.6 * Math.pow(Math.abs(2 * s - 1), 6)) : 0);
  function emitPlane(pl, tMax = 1) {
    const { A, B: Bp, C, D } = pl;
    const pt = (s, t) => { const a = [A[0] + (Bp[0] - A[0]) * s, A[1] + (Bp[1] - A[1]) * s, A[2] + (Bp[2] - A[2]) * s], b = [D[0] + (C[0] - D[0]) * s, D[1] + (C[1] - D[1]) * s, D[2] + (C[2] - D[2]) * s]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + liftAt(s, t), a[2] + (b[2] - a[2]) * t]; };
    const uvOf = (q) => [q[0] * pl.u[0] + q[2] * pl.u[1], 0]; // u along the eave
    const vOf = (s, t) => (t * pl.run) / Math.cos(p);
    const grid = (key, off, flip) => {
      const b = E.bucket(key), o0 = b.count;
      for (let j = 0; j <= nt; j++) for (let i = 0; i <= ns; i++) {
        const s = i / ns, t = (j / nt) * tMax, q = pt(s, t), e = 0.01;
        const qs = pt(Math.min(1, s + e), t), qs0 = pt(Math.max(0, s - e), t), qt = pt(s, Math.min(1, t + e)), qt0 = pt(s, Math.max(0, t - e));
        let ds = [qs[0] - qs0[0], qs[1] - qs0[1], qs[2] - qs0[2]], dt = [qt[0] - qt0[0], qt[1] - qt0[1], qt[2] - qt0[2]];
        if (Math.hypot(...ds) < 1e-6) { const qa = pt(Math.min(1, s + e), Math.max(0, t - 0.05)), qb = pt(Math.max(0, s - e), Math.max(0, t - 0.05)); ds = [qa[0] - qb[0], qa[1] - qb[1], qa[2] - qb[2]]; }
        const n = new THREE.Vector3(...ds).cross(new THREE.Vector3(...dt)).normalize(); if (flip) n.negate();
        E.v(b, q[0], q[1] + off, q[2], n.x, n.y, n.z, uvOf(q)[0], vOf(s, t));
      }
      for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) { const a = o0 + j * (ns + 1) + i, c = a + ns + 1; flip ? b.i.push(a, c, a + 1, a + 1, c, c + 1) : b.i.push(a, a + 1, c, a + 1, c + 1, c); }
    };
    grid(roofK, dv, false); grid(soffit, 0, true);
    // fascia along the eave (t = 0) and on rakes (s = 0, s = 1) and the high edge of a shed
    const band = (pa, pb, outN) => { E.quad(fascia, [pa[0], pa[1], pa[2]], [pb[0], pb[1], pb[2]], [pb[0], pb[1] + dv, pb[2]], [pa[0], pa[1] + dv, pa[2]], outN, [0, 0, Math.hypot(pb[0] - pa[0], pb[2] - pa[2]), 0, Math.hypot(pb[0] - pa[0], pb[2] - pa[2]), dv, 0, dv]); };
    const eN = [-pl.u[1], 0, pl.u[0]]; // outward from the eave: the eave direction turned
    for (let i = 0; i < ns; i++) band(pt(i / ns, 0), pt((i + 1) / ns, 0), [-pl.u[1], 0, pl.u[0]]);
    if (!lift && rf.type !== 'pagoda') { // gutter
      const a = pt(0, 0), b2 = pt(1, 0), L = Math.hypot(b2[0] - a[0], b2[2] - a[2]);
      E.push().at((a[0] + b2[0]) / 2 + eN[0] * 0.07, a[1] + 0.02, (a[2] + b2[2]) / 2 + eN[2] * 0.07, Math.atan2(-pl.u[1], pl.u[0])); E.box('frame', 0, 0, 0, L, 0.09, 0.11); E.pop();
    }
    if (pl.rake) for (const [s, sg] of [[0, -1], [1, 1]]) for (let j = 0; j < nt; j++) {
      const a = pt(s, j / nt), b2 = pt(s, (j + 1) / nt), n = [pl.u[0] * sg, 0, pl.u[1] * sg];
      sg > 0 ? band(a, b2, n) : band(b2, a, n);
    }
    if (pl.back) { const a = pt(1, 1), b2 = pt(0, 1); band(a, b2, [pl.u[1], 0, -pl.u[0]]); }
    return pt;
  }
  const pts = planes.map((pl) => emitPlane(pl, tiers > 1 ? 0.48 : 1));
  // ridge and hip caps
  if (ridge && rf.type !== 'shed' && tiers === 1) {
    const [[a, b, ax], yr] = ridge, y = yr + dv + 0.03 + (lift ? liftAt(0.5, 1) : 0);
    if (b - a > 0.05) { if (ax === 'x') E.box('ridge', (a + b) / 2, y, (Ex[1] + Ex[3]) / 2, b - a + 0.1, 0.1, 0.22); else E.box('ridge', (Ex[0] + Ex[2]) / 2, y, (a + b) / 2, 0.22, 0.1, b - a + 0.1); }
    if (rf.type !== 'gable') for (const pl of planes) if (pl.C === pl.D || (pl.C[0] === pl.D[0] && pl.C[2] === pl.D[2])) {
      for (const [A] of [[pl.A], [pl.B]]) { const L = Math.hypot(pl.C[0] - A[0], pl.C[2] - A[2]); E.push().at(A[0], 0, A[2], Math.atan2(-(pl.C[2] - A[2]), pl.C[0] - A[0])); E.beam('ridge', 0, A[1] + dv + 0.03 + liftAt(A === pl.A ? 0 : 1, 0), L, pl.C[1] + dv + 0.03, 0, 0.16, 0.1); E.pop(); }
    }
  }
  // gable / shed fills: the wall carried up to the roof's underside
  const fill = (poly2, axis, coord, outward) => { // poly2: [[along, y], ...] in the wall plane at coord, outward sign
    const tW = plan.wall;
    for (const [c, sgn] of [[coord, outward], [coord - outward * tW, -outward]]) {
      const pts3 = poly2.map(([a, y]) => (axis === 'x' ? [c, y, a] : [a, y, c]));
      const flip = (axis === 'x' ? sgn < 0 : sgn > 0);
      E.poly(sgn === outward ? wallKey : 'paint', pts3, (q) => { const hz = axis === 'x' ? q[2] * sgn : -q[0] * sgn * -1; return swapW && sgn === outward ? [q[1], -hz] : [hz, q[1]]; }, flip);
    }
  };
  if (rf.type === 'gable') {
    if (ridgeX) { const cz = (r[1] + r[3]) / 2, yA = yb + ((r[3] - r[1]) / 2) * tp; fill([[r[1], yb], [r[3], yb], [cz, yA]], 'x', r[2], 1); fill([[r[3], yb], [r[1], yb], [cz, yA]], 'x', r[0], -1); }
    else { const cx = (r[0] + r[2]) / 2, yA = yb + ((r[2] - r[0]) / 2) * tp; fill([[r[2], yb], [r[0], yb], [cx, yA]], 'z', r[3], 1); fill([[r[0], yb], [r[2], yb], [cx, yA]], 'z', r[1], -1); }
  } else if (rf.type === 'shed') {
    const yB = yb + (r[3] - r[1]) * tp;
    fill([[r[1], yb], [r[3], yb], [r[3], yb], [r[1], yB]].filter((v, i) => i !== 2), 'x', r[2], 1); fill([[r[3], yb], [r[1], yb], [r[1], yB]], 'x', r[0], -1);
    fill([[r[0], yb], [r[2], yb], [r[2], yB], [r[0], yB]], 'z', r[1], -1);
  }
  // a second tier: a short storey on the lower roof ring, then a roof over it
  if (tiers > 1) {
    const sh = 0.45, inset = (Math.min(r[2] - r[0], r[3] - r[1]) / 2 + o) * 0.48 - o + 0.2;
    const r2 = [r[0] + inset, r[1] + inset, r[2] - inset, r[3] - inset];
    const y0 = ye + (o + inset) * tp + liftAt(0.5, 0.48) - 0.1, y1 = y0 + 1.5;
    E.box((f) => (f === 'py' || f === 'ny' ? null : wallKey), (r2[0] + r2[2]) / 2, (y0 + y1) / 2, (r2[1] + r2[3]) / 2, r2[2] - r2[0], y1 - y0, r2[3] - r2[1]);
    for (const [x, z] of [[r2[0], r2[1]], [r2[2], r2[1]], [r2[0], r2[3]], [r2[2], r2[3]], [(r2[0] + r2[2]) / 2, r2[3]], [(r2[0] + r2[2]) / 2, r2[1]]]) E.box('trim', x, (y0 + y1) / 2, z, 0.2, y1 - y0, 0.2);
    E.box('trim', (r2[0] + r2[2]) / 2, y1 - 0.12, (r2[1] + r2[3]) / 2, r2[2] - r2[0] + 0.1, 0.22, r2[3] - r2[1] + 0.1);
    const o2 = o * 0.85, Ex2 = [r2[0] - o2, r2[1] - o2, r2[2] + o2, r2[3] + o2], ye2 = y1 - o2 * tp;
    planes.length = 0; const { yr } = hipPlanes(Ex2, ye2, true); for (const pl of planes) emitPlane(pl, 1);
    void sh; void yr;
    B.roofTopAt = (x, z) => ye2 + Math.max(0, Math.min(x - Ex2[0], Ex2[2] - x, z - Ex2[1], Ex2[3] - z)) * tp + dv;
  }
  void pts; void style;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// a rectangle minus a hole (both [x0, z0, x1, z1]): up to four strips
function cutRect(rc, hole) {
  if (!hole || hole[0] >= rc[2] || hole[2] <= rc[0] || hole[1] >= rc[3] || hole[3] <= rc[1]) return [rc];
  const h = [Math.max(rc[0], hole[0]), Math.max(rc[1], hole[1]), Math.min(rc[2], hole[2]), Math.min(rc[3], hole[3])], out = [];
  if (h[1] > rc[1] + 1e-3) out.push([rc[0], rc[1], rc[2], h[1]]);
  if (h[3] < rc[3] - 1e-3) out.push([rc[0], h[3], rc[2], rc[3]]);
  if (h[0] > rc[0] + 1e-3) out.push([rc[0], h[1], h[0], h[3]]);
  if (h[2] < rc[2] - 1e-3) out.push([h[2], h[1], rc[2], h[3]]);
  return out;
}

// the swimming pool, set into the deck: stone coping flush with the boards, a mosaic basin, water that ripples and mirrors the sky, two lamps under water
// that light it turquoise at night, a ladder. Its water is a collider (you walk round it, not into it). levelGround digs the ground under it.
function swimmingPool(B, deckTop, lightOut) {
  const { plan, E } = B, P = plan.pool, [x0, z0, x1, z1] = P.rect, cp = 0.32, wl = deckTop - 0.1;
  let gmin = Infinity; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) gmin = Math.min(gmin, B.ground(x0 + ((x1 - x0) * i) / 4, z0 + ((z1 - z0) * j) / 4));
  const bottom = Math.max(deckTop - (P.depth ?? 1.5), gmin + 0.05), ix0 = x0 + cp, iz0 = z0 + cp, ix1 = x1 - cp, iz1 = z1 - cp;
  // coping (a ring of pale stone slabs) and the outer shell down to the ground
  for (const [a0, b0, a1, b1] of cutRect([x0, z0, x1, z1], [ix0, iz0, ix1, iz1])) E.box('coping', (a0 + a1) / 2, deckTop - 0.03, (b0 + b1) / 2, a1 - a0, 0.08, b1 - b0);
  E.box((f) => (f === 'py' || f === 'ny' ? null : 'plinth'), (x0 + x1) / 2, (gmin - 0.3 + deckTop - 0.07) / 2, (z0 + z1) / 2, x1 - x0 - 0.02, deckTop - 0.07 - gmin + 0.3, z1 - z0 - 0.02);
  // the basin: walls and floor in mosaic, a darker tile band at the waterline
  const yb = bottom, yt = deckTop - 0.07;
  const wall = (a, b, n) => { E.quad('pooltile', [a[0], yb, a[1]], [b[0], yb, b[1]], [b[0], yt, b[1]], [a[0], yt, a[1]], n, [0, 0, Math.hypot(b[0] - a[0], b[1] - a[1]), 0, Math.hypot(b[0] - a[0], b[1] - a[1]), yt - yb, 0, yt - yb]); };
  wall([ix0, iz1], [ix1, iz1], [0, 0, -1]); wall([ix1, iz0], [ix0, iz0], [0, 0, 1]); wall([ix0, iz0], [ix0, iz1], [1, 0, 0]); wall([ix1, iz1], [ix1, iz0], [-1, 0, 0]);
  E.quad('pooltile', [ix0, yb, iz1], [ix1, yb, iz1], [ix1, yb, iz0], [ix0, yb, iz0], [0, 1, 0], [ix0, iz1, ix1, iz1, ix1, iz0, ix0, iz0]);
  E.tint(0x1d4f66); for (const [a, b, n] of [[[ix0, iz1 - 0.002], [ix1, iz1 - 0.002], [0, 0, -1]], [[ix1, iz0 + 0.002], [ix0, iz0 + 0.002], [0, 0, 1]], [[ix0 + 0.002, iz0], [ix0 + 0.002, iz1], [1, 0, 0]], [[ix1 - 0.002, iz1], [ix1 - 0.002, iz0], [-1, 0, 0]]])
    E.quad('pooltile', [a[0], wl - 0.1, a[1]], [b[0], wl - 0.1, b[1]], [b[0], yt, b[1]], [a[0], yt, a[1]], n, [0, 0, 1, 0, 1, 1, 0, 1]); E.tint(null);
  // the water surface
  E.quad('poolwater', [ix0, wl, iz1], [ix1, wl, iz1], [ix1, wl, iz0], [ix0, wl, iz0], [0, 1, 0], [ix0, iz1, ix1, iz1, ix1, iz0, ix0, iz0]);
  // lamps under water on the long wall nearest the house, and their light
  const lz = iz0 + 0.01, ly = Math.max(yb + 0.2, wl - 0.45);
  for (const f of [0.3, 0.7]) { const lx = ix0 + (ix1 - ix0) * f; E.push().at(lx, ly, lz, 0); E.cyl('lamp', 0, 0, 0.01, 0.11, 0.02, 16, 'z', true); E.pop(); B.lightSpots.push({ p: [lx, wl + 0.25, (iz0 + iz1) / 2], color: 0x5fe0ff, intensity: 5, distance: 7, kind: 'out' }); }
  // a ladder at the far end
  const lx = ix1 - 0.6;
  for (const sx of [-0.25, 0.25]) { E.cyl('chrome', lx + sx, deckTop + 0.35, iz1 - 0.12, 0.022, 0.5, 10); E.cyl('chrome', lx + sx, deckTop + 0.62, iz1 - 0.3, 0.022, 0.4, 10, 'z'); E.cyl('chrome', lx + sx, (wl - 0.9 + deckTop + 0.4) / 2, iz1 - 0.48, 0.022, deckTop + 0.4 - wl + 0.9, 10); }
  for (let k = 1; k <= 3; k++) E.box('chrome', lx, wl - k * 0.28, iz1 - 0.44, 0.5, 0.03, 0.09);
  B.colliders.push({ type: 'box', size: [ix1 - ix0, deckTop + 0.55 - yb, iz1 - iz0], position: [(ix0 + ix1) / 2, (yb + deckTop + 0.55) / 2, (iz0 + iz1) / 2], rotation: 0, tag: 'pool' });
  B.poolWater = { rect: [ix0, iz0, ix1, iz1], y: wl, bottom };
}

// exterior extras: decks, porches, pergolas, balconies, chimneys, paths and lights, awnings and signs, quoins, towers
function shrub(M, x, y, z, rx, ry, rz, n, hsl = [0.27, 0.45, 0.3], low = false) {
  const R = Mesher.R || Math.random;
  for (let k = 0; k < n; k++) {
    const a = R() * Math.PI * 2, b = (R() - 0.5) * (low ? 0.8 : 1.6), sz = Math.max(rx, ry, rz) * (0.9 + R() * 0.6);
    const px = x + (R() - 0.5) * rx * 1.2, py = y + (R() - 0.3) * ry * (low ? 0.6 : 1.1), pz = z + (R() - 0.5) * rz * 1.2;
    M.push().at(px, py, pz, a); M.tint(new THREE.Color().setHSL(hsl[0] + (R() - 0.5) * 0.06, hsl[1] + (R() - 0.5) * 0.15, hsl[2] * (0.75 + R() * 0.5)));
    const c = Math.cos(b), s = Math.sin(b), h = sz / 2;
    M.quad('leaves', [-h, -h * c, -h * s], [h, -h * c, -h * s], [h, h * c, h * s], [-h, h * c, h * s], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
    M.tint(null); M.pop();
  }
}

function extras(B) {
  const { plan, style, E, R } = B; const ST = plan.storeys, r0 = ST[0].rect, t = plan.wall, X = plan.extras || {};
  const ground = B.ground;
  const deckTop = -0.05;
  const lightOut = (x, y, z, k = 1, dist = 7) => B.lightSpots.push({ p: [x, y, z], color: 0xffb46a, intensity: 6 * k, distance: dist, kind: 'out' });
  const pool = (x, z, rad, k = 1) => { const y = ground(x, z) + 0.03; E.tint(new THREE.Color(k, k, k)); E.quad('pool', [x - rad, y, z + rad], [x + rad, y, z + rad], [x + rad, y, z - rad], [x - rad, y, z - rad], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1]); E.tint(null); };
  const poolAt = (x, y, z, rad, k = 1) => { E.tint(new THREE.Color(k, k, k)); E.quad('pool', [x - rad, y, z + rad], [x + rad, y, z + rad], [x + rad, y, z - rad], [x - rad, y, z - rad], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1]); E.tint(null); };
  B.pool = pool;
  const sideRect = (side, depth, from, to) => {
    const f = from ?? (side === 'front' || side === 'back' ? r0[0] : r0[1]), tt = to ?? (side === 'front' || side === 'back' ? r0[2] : r0[3]);
    return side === 'front' ? [f, r0[3], tt, r0[3] + depth] : side === 'back' ? [f, r0[1] - depth, tt, r0[1]] : side === 'right' ? [r0[2], f, r0[2] + depth, tt] : [r0[0] - depth, f, r0[0], tt];
  };
  const decks = [];
  function deckRect(rc, side, o = {}) {
    const [x0, z0, x1, z1] = rc, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = x1 - x0, sz = z1 - z0, th = 0.22, top = o.top ?? deckTop;
    const along = side === 'left' || side === 'right';
    for (const [a0, b0, a1, b1] of cutRect(rc, plan.pool && plan.pool.rect)) { // the deck boards run round the swimming pool
      const qx = (a0 + a1) / 2, qz = (b0 + b1) / 2, qsx = a1 - a0, qsz = b1 - b0;
      E.box((f) => (f === 'ny' ? null : 'deck'), qx, top - th / 2, qz, qsx, th, qsz, { swapY: along });
      B.colliders.push({ type: 'box', size: [qsx, th + 0.3, qsz], position: [qx, top - (th + 0.3) / 2, qz], rotation: 0, tag: 'deck' });
    }
    // posts down to the ground along the outer edge and the middle
    const out = side === 'front' ? [[x0, z1], [x1, z1]] : side === 'back' ? [[x0, z0], [x1, z0]] : side === 'right' ? [[x1, z0], [x1, z1]] : [[x0, z0], [x0, z1]];
    const L = Math.hypot(out[1][0] - out[0][0], out[1][1] - out[0][1]), n = Math.max(1, Math.ceil(L / 2.2));
    for (let k = 0; k <= n; k++) {
      const f = k / n, px = out[0][0] + (out[1][0] - out[0][0]) * f, pz = out[0][1] + (out[1][1] - out[0][1]) * f;
      const qx = px + (side === 'right' ? -0.12 : side === 'left' ? 0.12 : 0) * 1, qz = pz + (side === 'front' ? -0.12 : side === 'back' ? 0.12 : 0);
      const g = ground(qx, qz); if (top - th - g > 0.08) E.box('plinth' === B.palette.deckPosts ? 'plinth' : 'trim', qx, (top - th + g - 0.2) / 2, qz, 0.14, top - th - g + 0.2, 0.14);
    }
    decks.push({ rc, side, top });
    return out;
  }
  function steps(x, z, dir, width, top, key = 'deck') { // dir: [dx, dz] outward; from the edge (x, z) down to the ground
    const g = ground(x + dir[0] * 0.6, z + dir[1] * 0.6), h = top - g; if (h < 0.12) return 0;
    const n = Math.max(1, Math.round(h / 0.17)), rh = h / n, go = 0.3;
    const rot = Math.atan2(dir[0], dir[1]);
    E.push().at(x, top, z, rot);
    for (let i = 1; i <= n; i++) { const y = -i * rh, zz = (i - 0.5) * go; const bot = -h - 0.25; E.box(key, 0, (y + bot) / 2, zz, width, y - bot, go + 0.02); B.colBox(E, 0, (y + bot) / 2, zz, width, y - bot, go, 'stairs'); }
    E.pop(); return n * go;
  }
  B.steps = steps;
  // decks (and the engawa, a veranda on every side)
  if (plan.deck) {
    const d = plan.deck, sides = d.side === 'all' ? SIDES : [d.side || 'front'];
    for (const side of sides) {
      let rc = sideRect(side, d.depth, d.from, d.to);
      if (d.side === 'all' && (side === 'front' || side === 'back')) rc = side === 'front' ? [r0[0] - d.depth, r0[3], r0[2] + d.depth, r0[3] + d.depth] : [r0[0] - d.depth, r0[1] - d.depth, r0[2] + d.depth, r0[1]];
      const out = deckRect(rc, side);
      const dir = { front: [0, 1], back: [0, -1], right: [1, 0], left: [-1, 0] }[side];
      let stepAt = null;
      if (side === (d.side === 'all' ? 'front' : side)) {
        const along = d.steps != null && d.side !== 'all' ? d.steps : (side === 'front' || side === 'back' ? (rc[0] + rc[2]) / 2 : (rc[1] + rc[3]) / 2);
        const sx = side === 'front' || side === 'back' ? along : out[0][0], sz = side === 'front' || side === 'back' ? out[0][1] : along;
        if (steps(sx, sz, dir, d.engawa ? 2.4 : 1.8, deckTop, d.engawa ? 'plinth' : 'deck')) stepAt = along;
      }
      if (d.rail) {
        const kind = d.rail === true ? style.railing : d.rail;
        const [p, q] = out, horiz = near(p[1], q[1]);
        const ins = { front: [0, -0.06], back: [0, 0.06], right: [-0.06, 0], left: [0.06, 0] }[side];
        const pts = [[p[0] + ins[0], p[1] + ins[1]], [q[0] + ins[0], q[1] + ins[1]]];
        const segs = stepAt == null ? [pts] : horiz ? [[pts[0], [stepAt - 1.0, pts[0][1]]], [[stepAt + 1.0, pts[0][1]], pts[1]]] : [[pts[0], [pts[0][0], stepAt - 1.0]], [[pts[0][0], stepAt + 1.0], pts[1]]];
        for (const sg of segs) { E.push().at(0, deckTop, 0); B.railing(E, sg, 0, 0.95, kind, true); E.pop(); }
        if (d.side !== 'all') { // the deck's short ends
          const ends = horiz ? [[[rc[0] + 0.06, rc[1]], [rc[0] + 0.06, rc[3]]], [[rc[2] - 0.06, rc[1]], [rc[2] - 0.06, rc[3]]]] : [[[rc[0], rc[1] + 0.06], [rc[2], rc[1] + 0.06]], [[rc[0], rc[3] - 0.06], [rc[2], rc[3] - 0.06]]];
          for (const e of ends) { if (e.some(([x, z]) => B.inR(r0, x, z))) continue; E.push().at(0, deckTop, 0); B.railing(E, e, 0, 0.95, kind, true); E.pop(); }
        }
      }
      if (d.engawa && plan.extras?.posts) {
        const [p, q] = out, L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(L / 2.4));
        const top = B.roofTopAt ? B.CL[0] + 0.15 : B.CL[0];
        for (let k = 0; k <= n; k++) { const x = p[0] + (q[0] - p[0]) * k / n - dir[0] * 0.2, z = p[1] + (q[1] - p[1]) * k / n - dir[1] * 0.2; E.cyl('trim', x, (deckTop + top) / 2, z, 0.13, top - deckTop, 14); B.colliders.push({ type: 'box', size: [0.26, top - deckTop, 0.26], position: [x, (top + deckTop) / 2, z], rotation: 0, tag: 'post' }); }
      }
    }
  }
  B.decks = decks;
  // porch: a deck with posts and its own lean-to roof
  if (plan.porch) {
    const pc = plan.porch, rc = sideRect(pc.side || 'front', pc.depth, pc.from, pc.to), side = pc.side || 'front';
    const out = deckRect(rc, side);
    const dir = { front: [0, 1], back: [0, -1], right: [1, 0], left: [-1, 0] }[side];
    const one = ST.length === 1, rf = plan.roof || {}, pr = ((rf.pitch || 30) * Math.PI) / 180;
    const yWall = one ? B.CL[0] + 0.15 - (rf.overhang || 0.5) * Math.tan(pr) - 0.08 : B.CL[0] + 0.2;
    const startOut = one ? (rf.overhang || 0.5) - 0.05 : 0;
    const pp = (12 * Math.PI) / 180, yOut = yWall - (pc.depth - startOut) * Math.tan(pp);
    const [p, q] = out, L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(L / 2.6));
    const postK = 'trim';
    for (let k = 0; k <= n; k++) {
      const x = p[0] + ((q[0] - p[0]) * k) / n - dir[0] * 0.18 + (k === 0 ? 1 : k === n ? -1 : 0) * (near(p[1], q[1]) ? Math.sign(q[0] - p[0]) * 0.12 : 0);
      const z = p[1] + ((q[1] - p[1]) * k) / n - dir[1] * 0.18 + (k === 0 ? 1 : k === n ? -1 : 0) * (near(p[1], q[1]) ? 0 : Math.sign(q[1] - p[1]) * 0.12);
      E.box(postK, x, (deckTop + yOut) / 2, z, 0.16, yOut - deckTop, 0.16);
      B.colliders.push({ type: 'box', size: [0.16, yOut - deckTop, 0.16], position: [x, (yOut + deckTop) / 2, z], rotation: 0, tag: 'post' });
    }
    // beam on the posts and the lean-to roof (a slab with fascia), a soffit under it
    const horiz = near(p[1], q[1]);
    const L2 = (horiz ? rc[2] - rc[0] : rc[3] - rc[1]) + 0.3;
    const rot = { front: 0, back: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 }[side];
    const wallLine = { front: r0[3], back: -r0[1], right: r0[2], left: -r0[0] }[side];
    const c = horiz ? (rc[0] + rc[2]) / 2 : (rc[1] + rc[3]) / 2;
    E.push().at(0, 0, 0, rot);
    const uC = side === 'front' ? c : side === 'back' ? -c : side === 'right' ? -c : c;
    E.box('trim', uC, yOut - 0.1, wallLine + pc.depth - 0.18, L2 - 0.2, 0.2, 0.18);
    const z0 = wallLine + startOut, z1 = wallLine + pc.depth + 0.25, ya = yWall, yb2 = yOut - (0.25 * Math.tan(pp)), th = 0.12;
    const u0 = uC - L2 / 2, u1 = uC + L2 / 2;
    E.quad('roof', [u0, yb2 + th, z1], [u1, yb2 + th, z1], [u1, ya + th, z0], [u0, ya + th, z0], [0, Math.cos(pp), Math.sin(pp)], [u0, 0, u1, 0, u1, (z1 - z0) / Math.cos(pp), u0, (z1 - z0) / Math.cos(pp)]);
    E.quad('soffit', [u0, ya, z0], [u1, ya, z0], [u1, yb2, z1], [u0, yb2, z1], [0, -1, 0], [u0, z0, u1, z0, u1, z1, u0, z1]);
    E.quad('fascia', [u0, yb2, z1], [u1, yb2, z1], [u1, yb2 + th, z1], [u0, yb2 + th, z1], [0, 0, 1], [u0, 0, u1, 0, u1, th, u0, th]);
    for (const [uu, sg] of [[u0, -1], [u1, 1]]) E.quad('fascia', sg > 0 ? [uu, yb2, z1] : [uu, ya, z0], sg > 0 ? [uu, ya, z0] : [uu, yb2, z1], sg > 0 ? [uu, ya + th, z0] : [uu, yb2 + th, z1], sg > 0 ? [uu, yb2 + th, z1] : [uu, ya + th, z0], [sg, 0, 0], [0, 0, 1, 0, 1, th, 0, th]);
    if (!one) E.box('fascia', uC, ya + 0.06, wallLine + 0.04, L2, 0.12, 0.08);
    E.pop();
    if (pc.rail) {
      const ins = { front: [0, -0.18], back: [0, 0.18], right: [-0.18, 0], left: [0.18, 0] }[side];
      const door = (plan.doors || []).find((d) => d.side === side && d.storey === 0);
      const at = door ? door.at : c;
      const pts = [[p[0] + ins[0], p[1] + ins[1]], [q[0] + ins[0], q[1] + ins[1]]];
      const segs = horiz ? [[pts[0], [at - 0.8, pts[0][1]]], [[at + 0.8, pts[0][1]], pts[1]]] : [[pts[0], [pts[0][0], at - 0.8]], [[pts[0][0], at + 0.8], pts[1]]];
      for (const sg of segs) { E.push().at(0, deckTop, 0); B.railing(E, sg, 0, 0.9, 'wood', true); E.pop(); }
      steps(horiz ? at : p[0], horiz ? p[1] : at, dir, 1.5, deckTop);
    }
    lightOut(...(side === 'front' ? [(plan.doors?.[0]?.at ?? 0), yOut - 0.3, rc[3] - 0.4] : [0, yOut - 0.3, 0]), 1.2, 8);
    E.cyl('lamp', side === 'front' ? (plan.doors?.[0]?.at ?? 0) : 0, yOut - 0.32, rc[3] - 0.4, 0.09, 0.14, 12, 'y', true, 0.06);
  }
  if (plan.pool) swimmingPool(B, deckTop, lightOut);
  // pergola
  if (plan.pergola) {
    const [x0, z0, x1, z1] = plan.pergola.rect, h = 2.75, base = deckTop, postK = style.furniture === 'modern' ? 'frame' : 'timber';
    const posts = [[x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1], [x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]];
    if (x1 - x0 > 5) posts.push([(x0 + x1) / 2, z1 - 0.1]);
    for (const [x, z] of posts) { if (B.inR(r0, x, z)) continue; const g = Math.min(base, ground(x, z)); E.box(postK, x, (g + base + h) / 2, z, 0.14, base + h - g, 0.14); B.colliders.push({ type: 'box', size: [0.14, h, 0.14], position: [x, base + h / 2, z], rotation: 0, tag: 'post' }); }
    for (const z of [z0 + 0.1, z1 - 0.1]) E.box(postK, (x0 + x1) / 2, base + h + 0.1, z, x1 - x0 + 0.3, 0.2, 0.1);
    for (let x = x0; x <= x1 + 1e-3; x += 0.32) E.box(style.furniture === 'modern' ? 'cladding_cedar' : 'timber', x, base + h + 0.26, (z0 + z1) / 2, 0.05, 0.16, z1 - z0 + 0.4);
    if (plan.pergola.vines) for (let k = 0; k < 10; k++) shrub(E, x0 + R() * (x1 - x0), base + h + 0.35, z0 + R() * (z1 - z0), 0.7, 0.2, 0.7, 5, [0.28, 0.5, 0.28], true);
    lightOut((x0 + x1) / 2, base + h - 0.2, (z0 + z1) / 2, 1.4, 8);
    E.cyl('lamp', (x0 + x1) / 2, base + h - 0.1, (z0 + z1) / 2, 0.22, 0.12, 20, 'y', true, 0.16);
  }
  // balconies
  for (const b of plan.balcony || []) {
    const s = b.storey, F = SIDE_FRAME[b.side], rr = ST[s].rect, y = B.FL[s];
    const line = { front: rr[3], back: -rr[1], right: rr[2], left: -rr[0] }[b.side];
    E.push().at(0, y, 0, F.rot);
    const u = F.sign * b.at;
    E.box((f) => (f === 'py' ? 'deck' : 'band'), u, -0.11, line + b.depth / 2, b.width, 0.22, b.depth);
    B.colBox(E, u, -0.11, line + b.depth / 2, b.width, 0.22, b.depth, 'floor');
    B.railing(E, [[u - b.width / 2 + 0.04, line + 0.02], [u - b.width / 2 + 0.04, line + b.depth - 0.04], [u + b.width / 2 - 0.04, line + b.depth - 0.04], [u + b.width / 2 - 0.04, line + 0.02]], 0, 1.0, style.railing, true);
    E.pop();
  }
  // chimney (with a fireplace inside when asked)
  if (plan.chimney) {
    const c = plan.chimney, key = 'chimney'; B.palette.chimney = B.palette.chimney || c.mat || 'brick';
    const topY = Math.max(...[[c.x - c.w / 2, c.z - c.d / 2], [c.x + c.w / 2, c.z + c.d / 2], [c.x - c.w / 2, c.z + c.d / 2], [c.x + c.w / 2, c.z - c.d / 2]].map(([x, z]) => B.roofTopAt ? B.roofTopAt(x, z) : B.CL[ST.length - 1])) + 0.7;
    const base = c.fireplace ? 0 : B.CL[ST.length - 1] - 0.3;
    E.box(key, c.x, (base + topY) / 2, c.z, c.w, topY - base, c.d);
    E.box('sill', c.x, topY + 0.05, c.z, c.w + 0.1, 0.1, c.d + 0.1);
    for (const k of [-1, 1]) { E.tint(0x9a5a3a); E.cyl('ceramic', c.x + k * c.w * 0.22, topY + 0.28, c.z, 0.11, 0.36, 12, 'y', true, 0.085); E.tint(null); }
    B.colliders.push({ type: 'box', size: [c.w, topY - base, c.d], position: [c.x, (base + topY) / 2, c.z], rotation: 0, tag: 'wall' });
    if (c.fireplace) {
      const rm = B.rooms.find((q) => q.storey === 0 && c.x >= q.rect[0] && c.x <= q.rect[2] && c.z >= q.rect[1] && c.z <= q.rect[3]) || B.rooms[0];
      const mx = (rm.inner[0] + rm.inner[2]) / 2, mz = (rm.inner[1] + rm.inner[3]) / 2;
      const dx = mx - c.x, dz = mz - c.z, ax = Math.abs(dx) > Math.abs(dz);
      const dir = ax ? [Math.sign(dx), 0] : [0, Math.sign(dz)], face = ax ? c.x + dir[0] * c.w / 2 : c.z + dir[1] * c.d / 2;
      const rot = Math.atan2(dir[0], dir[1]);
      const fx = ax ? face : c.x, fz = ax ? c.z : face;
      B.I.push().at(fx, 0, fz, rot);
      B.I.box('black', 0, 0.45, -0.01, 0.9, 0.7, 0.02); B.I.box('sill', 0, 0.06, 0.3, 1.5, 0.12, 0.6); B.I.box('sill', 0, 0.9, 0.08, 1.3, 0.08, 0.2);
      for (const k of [-0.18, 0, 0.18]) { B.I.tint(0x5a3a22); B.I.cyl('wood', k, 0.18, 0.15, 0.05, 0.5, 8, 'x'); B.I.tint(null); }
      for (const a of [0, Math.PI / 2]) { B.I.push().at(0, 0.38, 0.17, a); B.I.quad('fire', [-0.2, -0.16, 0], [0.2, -0.16, 0], [0.12, 0.2, 0], [-0.12, 0.2, 0], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); B.I.pop(); }
      B.I.pop();
      rm.occupied.push([fx + dir[0] * 0.6 - 0.9, fz + dir[1] * 0.6 - 0.9, fx + dir[0] * 0.6 + 0.9, fz + dir[1] * 0.6 + 0.9].map((v, i) => v));
      B.lightSpots.push({ p: [fx + dir[0] * 0.6, 0.6, fz + dir[1] * 0.6], color: 0xff7a2a, intensity: 4, distance: 6, kind: 'in', room: rm, fire: true, prio: 2 });
    }
  }
  // exterior doors on the ground: a landing with steps unless a deck or porch is there; sconce lights and a path
  for (const d of B.doorSpecs) {
    if (!d.ext || d.storey !== 0) continue;
    const [ox, oz] = d.outward, mx = d.mid[0] + ox * (t / 2 + 0.02), mz = d.mid[2] + oz * (t / 2 + 0.02);
    const onDeck = decks.some((dk) => mx + ox * 0.4 >= dk.rc[0] - 0.05 && mx + ox * 0.4 <= dk.rc[2] + 0.05 && mz + oz * 0.4 >= dk.rc[1] - 0.05 && mz + oz * 0.4 <= dk.rc[3] + 0.05);
    if (!onDeck) {
      const rot = Math.atan2(ox, oz), wd = d.w + 0.8;
      const g = ground(mx + ox * 0.6, mz + oz * 0.6);
      E.push().at(mx, 0, mz, rot);
      E.box('plinth', 0, (-0.03 + g - 0.3) / 2, 0.55, wd, -0.03 - (g - 0.3), 1.1); B.colBox(E, 0, (-0.03 + g - 0.3) / 2, 0.55, wd, -0.03 - (g - 0.3), 1.1, 'stairs');
      E.pop();
      const run = steps(mx + ox * 1.1, mz + oz * 1.1, [ox, oz], wd, -0.03, 'plinth');
      if (X.path || X.pathLights) { // stepping slabs out from the door
        const x0 = mx + ox * (1.3 + run), z0 = mz + oz * (1.3 + run);
        for (let k = 0; k < 7; k++) { const x = x0 + ox * k * 0.95 + (R() - 0.5) * 0.08, z = z0 + oz * k * 0.95; const g2 = ground(x, z); E.push().at(x, g2 + 0.02, z, rot + (R() - 0.5) * 0.06); E.box('paving', 0, 0, 0, 1.3, 0.08, 0.7); E.pop(); }
        if (X.pathLights) for (let k = 1; k <= 3; k++) for (const sd of [-1, 1]) {
          const x = x0 + ox * k * 2.0 + oz * sd * 1.1, z = z0 + oz * k * 2.0 - ox * sd * 1.1, g2 = ground(x, z);
          bollard(x, g2, z); if (k === 1 && sd === 1) lightOut(x, g2 + 0.9, z, 0.6, 5);
        }
      }
    }
    if (d.style !== 'shoji') { // a wall light beside the door
      const sx = d.mid[0] + ox * (t / 2 + 0.06) + oz * (d.w / 2 + 0.35), sz = d.mid[2] + oz * (t / 2 + 0.06) - ox * (d.w / 2 + 0.35);
      E.push().at(sx, 2.0, sz, Math.atan2(ox, oz)); E.box('frame', 0, 0, -0.03, 0.12, 0.26, 0.06); E.box('lamp', 0, 0, 0.02, 0.08, 0.2, 0.05); E.pop();
      lightOut(sx + ox * 0.3, 2.1, sz + oz * 0.3, 0.8, 6); poolAt(sx + ox * 0.2, Math.max(ground(sx, sz) + 0.03, -0.0) + 0.0, sz + oz * 0.2, 1.6, 0.35);
    }
  }
  function bollard(x, g, z) {
    E.cyl('frame', x, g + 0.35, z, 0.07, 0.7, 12); E.cyl('lamp', x, g + 0.62, z, 0.072, 0.1, 12, 'y', false); E.cyl('frame', x, g + 0.71, z, 0.085, 0.03, 12);
    pool(x, z, 1.4, 0.6); B.colliders.push({ type: 'box', size: [0.15, 0.7, 0.15], position: [x, g + 0.35, z], rotation: 0, tag: 'post' });
  }
  // deck edge lights (villa / beach)
  if (X.pathLights && plan.deck && plan.deck.side !== 'all') for (const dk of decks) {
    const [x0, z0, x1, z1] = dk.rc; if (dk.side !== 'front') continue;
    for (let x = x0 + 0.6; x < x1; x += 3.2) { E.box('lamp', x, deckTop - 0.11, z1 + 0.005, 0.18, 0.04, 0.01); pool(x, z1 + 0.6, 1.0, 0.45); }
  }
  // corner boards, quoins, slab band
  for (let s = 0; s < ST.length; s++) {
    const r = ST[s].rect, y0 = B.FL[s], y1 = B.CL[s], corners = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]];
    if (X.cornerBoards) for (const [x, z] of corners) E.box('trim', x + Math.sign(x) * 0.012, (y0 + y1) / 2, z + Math.sign(z) * 0.012, 0.16, y1 - y0, 0.16);
    if (X.quoins) for (const [x, z] of corners) {
      let k = 0; for (let y = y0 + 0.05; y < y1 - 0.2; y += 0.3, k++) {
        const long = k % 2 === 0, a = long ? 0.55 : 0.32, b = long ? 0.32 : 0.55;
        E.box('quoin', x - Math.sign(x) * (a / 2 - 0.02), y + 0.13, z + Math.sign(z) * 0.02, a, 0.26, 0.06);
        E.box('quoin', x + Math.sign(x) * 0.02, y + 0.13, z - Math.sign(z) * (b / 2 - 0.02), 0.06, 0.26, b);
      }
    }
  }
  // cottage door canopy (a little gable on brackets), apartment entrance canopy
  if (X.canopy) for (const d of B.doorSpecs) {
    if (!d.ext || d.storey !== 0 || d.side !== 'front') continue;
    const [ox, oz] = d.outward, w = d.w + 0.9, y = d.h + 0.25;
    E.push().at(d.mid[0] + ox * t / 2, 0, d.mid[2] + oz * t / 2, Math.atan2(ox, oz));
    if (ST.length > 2) { E.box('frame', 0, y + 0.1, 0.9, w + 1.2, 0.18, 1.8); E.box('lamp', 0, y, 1.4, 0.4, 0.02, 0.4); }
    else {
      const hp = 0.45, dd = 0.9;
      E.poly('roof', [[-w / 2, y, dd], [0, y + hp, dd], [0, y + hp, 0], [-w / 2, y, 0]], (q) => [q[2], q[0]]);
      E.poly('roof', [[0, y + hp, dd], [w / 2, y, dd], [w / 2, y, 0], [0, y + hp, 0]], (q) => [q[2], -q[0]]);
      E.poly('trim', [[-w / 2, y - 0.08, dd], [w / 2, y - 0.08, dd], [0, y + hp - 0.04, dd]], (q) => [q[0], q[1]]);
      for (const sg of [-1, 1]) E.beam('trim', sg * (w / 2 - 0.1), y - 0.5, sg * (w / 2 - 0.1), y, 0.06, 0.08, 0.08), E.beam('trim', sg * (w / 2 - 0.1), y - 0.45, sg * (w / 2 - 0.1), y - 0.05, 0.4, 0.06, 0.06);
    }
    E.pop();
  }
  // shop: awning, sign, benches
  if (X.awning || X.sign) {
    const r = r0, y = B.CL[0] - 0.55, W = r[2] - r[0] - 0.8, z = r[3];
    if (X.awning) {
      const d = 1.5, drop = 0.75, n = Math.round(W / 0.3);
      for (let k = 0; k < n; k++) {
        const a = -W / 2 + (k * W) / n, b = a + W / n; E.tint(k % 2 ? 0xf2efe6 : 0x2f6a4e);
        E.quad('fabric', [a, y - drop, z + d], [b, y - drop, z + d], [b, y, z + 0.02], [a, y, z + 0.02], [0, 0.89, 0.45], [a, 0, b, 0, b, 1.6, a, 1.6]);
        E.quad('fabric', [b, y - drop, z + d], [a, y - drop, z + d], [a, y - drop - 0.22, z + d], [b, y - drop - 0.22, z + d], [0, 0, 1], [b, 0, a, 0, a, 0.22, b, 0.22]);
        E.quad('fabric', [a, y - drop - 0.22, z + d], [b, y - drop - 0.22, z + d], [b, y - drop, z + d], [a, y - drop, z + d], [0, 0, 1], [a, 0, b, 0, b, 0.22, a, 0.22]);
        E.tint(null);
      }
      for (const sg of [-1, 1]) { E.push().at(sg * W / 2, 0, z, -Math.PI / 2); E.beam('frame', 0, y - 0.05, d, y - drop, 0, 0.03, 0.03); E.pop(); }
    }
    if (X.sign) {
      E.box('frame', 0, B.CL[0] - 0.05, z + 0.06, W + 0.4, 0.62, 0.1);
      E.quad('sign', [-W / 2 + 0.2, B.CL[0] - 0.3, z + 0.115], [W / 2 - 0.2, B.CL[0] - 0.3, z + 0.115], [W / 2 - 0.2, B.CL[0] + 0.2, z + 0.115], [-W / 2 + 0.2, B.CL[0] + 0.2, z + 0.115], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
      for (const sg of [-1, 1]) { E.box('frame', sg * W * 0.3, B.CL[0] + 0.45, z + 0.35, 0.03, 0.03, 0.6); E.cyl('lamp', sg * W * 0.3, B.CL[0] + 0.4, z + 0.62, 0.08, 0.08, 12, 'y', true, 0.12); }
      lightOut(0, B.CL[0] - 0.9, z + 1.2, 1.2, 7);
    }
    if (X.benches) for (const sg of [-1, 1]) { const x = sg * (W / 2 - 0.4), zz = z + 1.6, g = ground(x, zz); E.push().at(x, g, zz, 0); E.box('timber_light', 0, 0.45, 0, 1.4, 0.05, 0.42); E.box('timber_light', 0, 0.75, -0.2, 1.4, 0.3, 0.04); for (const k of [-0.6, 0.6]) E.box('frame', k, 0.22, 0, 0.05, 0.45, 0.4); E.pop(); }
  }
  // planters, loungers, outdoor dining
  for (const [x, z] of X.planters || []) {
    const y = decks.some((dk) => x >= dk.rc[0] && x <= dk.rc[2] && z >= dk.rc[1] && z <= dk.rc[3]) ? deckTop : ground(x, z);
    E.box('concrete', x, y + 0.3, z, 1.1, 0.6, 0.55); E.tint(0x3a2a1e); E.box('concrete', x, y + 0.59, z, 1.0, 0.02, 0.45); E.tint(null);
    shrub(E, x, y + 0.85, z, 0.5, 0.35, 0.25, 9, [0.25, 0.45, 0.28]);
    B.colliders.push({ type: 'box', size: [1.1, 0.6, 0.55], position: [x, y + 0.3, z], rotation: 0, tag: 'furniture' });
  }
  const F = B.furn;
  for (const [x, z] of X.loungers || []) F.lounger(E, x, deckTop, z, Math.PI);
  if (X.outdoorDining) { const [x, z] = X.outdoorDining; F.diningSet(E, x, deckTop, z, 0, 6, true); }
  if (X.roofLoungers) for (const [x0, z0, x1, z1, s] of B.terraces) { if (x1 - x0 < 2.5 || z1 - z0 < 2.5) continue; F.lounger(E, (x0 + x1) / 2 - 0.5, B.FL[s], (z0 + z1) / 2 + 0.6, Math.PI / 2); F.lounger(E, (x0 + x1) / 2 - 0.5, B.FL[s], (z0 + z1) / 2 - 0.8, Math.PI / 2); shrub(E, x1 - 0.6, B.FL[s] + 0.8, z1 - 0.6, 0.4, 0.4, 0.4, 8); E.box('concrete', x1 - 0.6, B.FL[s] + 0.3, z1 - 0.6, 0.6, 0.6, 0.6); break; }
  // firewood stack (cabin)
  if (X.firewood) { const x = r0[0] + 0.7, z = r0[3] + 0.5; for (let row = 0; row < 4; row++) for (let k = 0; k < 6 - (row % 2); k++) { E.tint(new THREE.Color().setHSL(0.07, 0.4, 0.35 + R() * 0.2)); E.cyl('wood', x + k * 0.2 + (row % 2) * 0.1, deckTop + 0.1 + row * 0.18, z, 0.09, 0.6, 7, 'z'); E.tint(null); } }
  // hay bales (barn)
  if (X.hay) { for (let k = 0; k < 7; k++) { const x = r0[0] + 1.2 + (k % 3) * 1.25, z = r0[1] + 1.3 + Math.floor(k / 3) * 0.9, y = 0.25 + (k > 5 ? 0.5 : 0); B.I.tint(0xd8c080); B.I.rounded('thatch', x, y, z, 1.1, 0.5, 0.75, 0.06, 2); B.I.tint(null); B.colliders.push({ type: 'box', size: [1.1, 0.5, 0.75], position: [x, y, z], rotation: 0, tag: 'furniture' }); } }
  // lanterns: stone toro (japanese) or post lanterns
  for (const [x, z] of X.lanterns || []) {
    const g = ground(x, z);
    if (style.furniture === 'japanese') {
      E.box('stone_light', x, g + 0.1, z, 0.6, 0.2, 0.6); E.cyl('stone_light', x, g + 0.55, z, 0.1, 0.7, 10); E.box('stone_light', x, g + 0.95, z, 0.5, 0.1, 0.5);
      E.box('lamp', x, g + 1.15, z, 0.3, 0.3, 0.3); E.box('stone_light', x, g + 1.15, z, 0.36, 0.3, 0.12); E.box('stone_light', x, g + 1.15, z, 0.12, 0.3, 0.36);
      E.lathe('stone_light', x, g + 1.3, z, [[0.45, 0], [0.4, 0.06], [0.12, 0.25], [0.05, 0.32], [0, 0.34]], 4);
    } else { E.cyl('frame', x, g + 1.2, z, 0.05, 2.4, 10); E.box('lamp', x, g + 2.5, z, 0.22, 0.32, 0.22); E.box('frame', x, g + 2.7, z, 0.3, 0.06, 0.3); }
    pool(x, z, 2.0, 0.6); lightOut(x, g + 1.4, z, 0.8, 6); B.colliders.push({ type: 'box', size: [0.5, 1.6, 0.5], position: [x, g + 0.8, z], rotation: 0, tag: 'post' });
  }
  // torii gate
  if (X.torii) {
    const [x, z] = X.torii, g = ground(x, z), w = 4.4, h = 4.4;
    for (const sg of [-1, 1]) { E.cyl('trim', x + sg * w / 2, g + h / 2, z, 0.2, h, 16, 'y', true, 0.17); E.box('black', x + sg * w / 2, g + 0.25, z, 0.48, 0.5, 0.48); B.colliders.push({ type: 'box', size: [0.4, h, 0.4], position: [x + sg * w / 2, g + h / 2, z], rotation: 0, tag: 'post' }); }
    E.box('trim', x, g + h - 0.75, z, w + 0.9, 0.22, 0.22); E.box('trim', x, g + h - 0.15, z, w + 1.8, 0.24, 0.32); E.box('black', x, g + h + 0.04, z, w + 2.1, 0.14, 0.38); E.box('trim', x, g + h - 0.45, z, 0.25, 0.5, 0.15);
  }
  // gravel / paving apron round the house
  if (X.gravel || X.paving) {
    const key = X.paving ? 'paving' : 'gravel', m = X.paving ? 2.2 : 3.0;
    drape(E, key, [r0[0] - m - (plan.deck ? plan.deck.depth : 0), r0[1] - m, r0[2] + m + (plan.deck ? plan.deck.depth : 0), r0[3] + m + (plan.deck ? plan.deck.depth : 0) + (X.torii ? 6 : 0)], ground, 0.025);
  }
  // the lighthouse tower
  if (X.tower) tower(B, X.tower);
}

// a ground-hugging patch (gravel, paving) draped on the height function, local frame
function drape(M, key, rc, ground, lift = 0.02) {
  const [x0, z0, x1, z1] = rc, nx = Math.max(2, Math.ceil((x1 - x0) / 1.5)), nz = Math.max(2, Math.ceil((z1 - z0) / 1.5));
  const b = M.bucket(key), o = b.count;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz; M.v(b, x, ground(x, z) + lift, z, 0, 1, 0, x, -z); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = o + j * (nx + 1) + i, c = a + nx + 1; b.i.push(a, c, a + 1, a + 1, c, c + 1); }
}

function tower(B, T) {
  const { E } = B, g = B.ground(T.x, T.z), h = T.height, seg = 28;
  // the shaft: banded white and red (vertex tint on painted plaster), a stone base
  E.cyl('plinth', T.x, g + 0.6, T.z, T.r0 + 0.35, 1.6, seg);
  const bands = 6;
  for (let k = 0; k < bands; k++) {
    const y0 = g + 1.4 + (k * (h - 1.4)) / bands, y1 = g + 1.4 + ((k + 1) * (h - 1.4)) / bands, f0 = (y0 - g) / h, f1 = (y1 - g) / h;
    E.tint(k % 2 ? 0xb8281e : 0xf4f2ee); E.cyl('stucco', T.x, (y0 + y1) / 2, T.z, T.r0 + (T.r1 - T.r0) * f0, y1 - y0, seg, 'y', false, T.r0 + (T.r1 - T.r0) * f1); E.tint(null);
  }
  // door at the base facing the house, small windows up the shaft
  const toHouse = Math.atan2(-T.x, -T.z);
  for (let k = 1; k < 4; k++) { const y = g + (k * h) / 4.2, rr = T.r0 + (T.r1 - T.r0) * ((y - g) / h); E.push().at(T.x, y, T.z, toHouse + k * 1.7); E.box('frame', 0, 0, rr - 0.02, 0.5, 0.8, 0.1); E.glow = 0.7; E.quad('glass', [-0.2, -0.35, rr + 0.04], [0.2, -0.35, rr + 0.04], [0.2, 0.35, rr + 0.04], [-0.2, 0.35, rr + 0.04], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); E.glow = 0; E.pop(); }
  E.push().at(T.x, g + 1.4, T.z, toHouse); E.box('frame', 0, 1.1, T.r0 - 0.05, 1.2, 2.3, 0.2); E.tint(0x8a2a22); E.box('painted', 0, 1.05, T.r0 + 0.06, 0.95, 2.05, 0.06); E.tint(null); E.pop();
  // gallery, lantern room, dome
  const top = g + h; E.cyl('frame', T.x, top + 0.1, T.z, T.r1 + 0.75, 0.2, seg);
  const rail = []; for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; rail.push([T.x + Math.cos(a) * (T.r1 + 0.7), T.z + Math.sin(a) * (T.r1 + 0.7)]); }
  E.push().at(0, top + 0.2, 0); B.railing(E, rail, 0, 1.0, 'iron', true); E.pop();
  const lr = T.r1 * 0.75; E.cyl('frame', T.x, top + 0.45, T.z, lr, 0.5, seg);
  E.glow = 1; for (let k = 0; k < 10; k++) { const a0 = (k / 10) * Math.PI * 2, a1 = ((k + 1) / 10) * Math.PI * 2; E.quad('glass', [T.x + Math.cos(a0) * lr, top + 0.7, T.z + Math.sin(a0) * lr], [T.x + Math.cos(a1) * lr, top + 0.7, T.z + Math.sin(a1) * lr], [T.x + Math.cos(a1) * lr, top + 2.2, T.z + Math.sin(a1) * lr], [T.x + Math.cos(a0) * lr, top + 2.2, T.z + Math.sin(a0) * lr], [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)], [0, 0, 1, 0, 1, 1, 0, 1]); E.box('frame', T.x + Math.cos(a0) * lr, top + 1.45, T.z + Math.sin(a0) * lr, 0.06, 1.5, 0.06); } E.glow = 0;
  E.lathe('frame', T.x, top + 2.2, T.z, [[lr + 0.15, 0], [lr * 0.9, 0.35], [lr * 0.5, 0.85], [0.15, 1.1], [0.08, 1.45], [0, 1.5]], seg);
  E.cyl('lamp', T.x, top + 1.3, T.z, 0.35, 0.7, 16);
  B.colliders.push({ type: 'cylinder', radius: T.r0, height: h, position: [T.x, g + h / 2, T.z], tag: 'tower' });
  B.colliders.push({ type: 'box', size: [T.r0 * 1.7, h, T.r0 * 1.7], position: [T.x, g + h / 2, T.z], rotation: 0, tag: 'tower' });
  B.beacon = { x: T.x, y: top + 1.3, z: T.z };
  B.lightSpots.push({ p: [T.x, top + 1.3, T.z], color: 0xfff0c8, intensity: 30, distance: 40, kind: 'out', prio: 3 });
}
// ---------------------------------------------------------------------------------------------------------------------------------------------------
// furniture: each piece is built in its own frame (origin on the floor at its centre, front facing +z) and adds a collider box
const FABRICS = {
  modern: { main: [0xb8b2a8, 0x6b6e70, 0xd8d2c6, 0x3e4246], accent: [0xb5653e, 0x6d7a4a, 0x2f4660, 0xc9a24a], wood: 'walnut', cab: 0xf0eee8, rug: [0xcfc6b6, 0x8a8f8c, 0x5a5550] },
  rustic: { main: [0x8a3a2a, 0x5a6a3a, 0x9a7a5a, 0x3a4a5a], accent: [0xc9a24a, 0x8a2a1e, 0x2e5a4a, 0xd8c8a8], wood: 'oak', cab: 0x6e8a6a, rug: [0x8a3a2a, 0x6a5a3a, 0x3a4a5a] },
  coastal: { main: [0xe8e4da, 0x8aa6b8, 0xd8ccb0, 0x4a6a8a], accent: [0x2a5a8a, 0xd89a5a, 0x5a8a7a, 0xe8d8a8], wood: 'oak', cab: 0xf4f2ec, rug: [0xd8ccb0, 0x8aa6b8, 0xe8e4da] },
  japanese: { main: [0x2c3a5a, 0xc8b89a, 0x6a5a4a, 0x3a3a3a], accent: [0xb83a2a, 0x2c3a5a, 0xd8c8a0, 0x5a6a4a], wood: 'walnut', cab: 0x5a4030, rug: [0xc8c08a] },
  shop: { main: [0x6a5040, 0x3a4a4a, 0xb8a888, 0x8a3a2a], accent: [0xd8a040, 0x9a3a2a, 0x3a6a4a, 0xe8d8b0], wood: 'oak', cab: 0x1f3a34, rug: [0x6a5040] },
};

function makeFurniture(B) {
  const R = B.R, fab = FABRICS[B.style.furniture] || FABRICS.modern;
  const pick = (a) => a[Math.floor(R() * a.length)];
  const wood = fab.wood, modern = B.style.furniture === 'modern' || B.style.furniture === 'shop' || B.style.furniture === 'coastal';
  const col = (M, cx, cy, cz, sx, sy, sz, tag = 'furniture') => B.colBox(M, cx, cy, cz, sx, sy, sz, tag);
  const leg = (M, k, x, z, h, r = 0.02) => (modern ? M.cyl(k, x, h / 2, z, r, h, 8) : M.box(k, x, h / 2, z, r * 2.2, h, r * 2.2));
  const F = {
    sofa(M, w = 2.2, d = 0.95, c = pick(fab.main)) {
      const leg0 = 0.12; M.tint(c);
      M.box('fabric', 0, leg0 + 0.15, -0.02, w, 0.3, d - 0.06);
      M.rounded('fabric', 0, leg0 + 0.42, -d / 2 + 0.12, w, 0.62, 0.22, 0.07);
      for (const sg of [-1, 1]) M.rounded('fabric', sg * (w / 2 - 0.1), leg0 + 0.32, 0, 0.2, 0.4, d, 0.07);
      const n = Math.max(1, Math.round((w - 0.4) / 0.72)), cw = (w - 0.42) / n;
      for (let k = 0; k < n; k++) { const x = -w / 2 + 0.21 + cw * (k + 0.5); M.rounded('fabric', x, leg0 + 0.38, 0.06, cw - 0.02, 0.17, d - 0.32, 0.06); M.rounded('fabric', x, leg0 + 0.62, -d / 2 + 0.3, cw - 0.03, 0.42, 0.18, 0.08); }
      M.tint(pick(fab.accent)); M.push().at(-w / 2 + 0.42, leg0 + 0.66, -d / 2 + 0.42, 0.25); M.rounded('fabric', 0, 0, 0, 0.42, 0.4, 0.13, 0.06); M.pop();
      M.tint(pick(fab.accent)); M.push().at(w / 2 - 0.42, leg0 + 0.66, -d / 2 + 0.42, -0.2); M.rounded('fabric', 0, 0, 0, 0.42, 0.4, 0.13, 0.06); M.pop(); M.tint(null);
      for (const [x, z] of [[-w / 2 + 0.1, -d / 2 + 0.1], [w / 2 - 0.1, -d / 2 + 0.1], [-w / 2 + 0.1, d / 2 - 0.1], [w / 2 - 0.1, d / 2 - 0.1]]) leg(M, wood, x, z, leg0, 0.025);
      col(M, 0, 0.42, 0, w, 0.84, d);
    },
    armchair(M, c = pick(fab.main)) { F.sofa(M, 0.95, 0.9, c); },
    coffeeTable(M, w = 1.2, d = 0.65) {
      M.box(modern ? 'marble' : wood, 0, 0.4, 0, w, 0.04, d); M.box(wood, 0, 0.12, 0, w - 0.1, 0.02, d - 0.1);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) leg(M, modern ? 'frame' : wood, x * (w / 2 - 0.06), z * (d / 2 - 0.06), 0.38, 0.015);
      for (let k = 0; k < 3; k++) { M.tint(pick(fab.accent)); M.box('fabric', -w / 4, 0.43 + k * 0.032, 0, 0.3 - k * 0.03, 0.03, 0.22 - k * 0.02); } M.tint(null);
      M.tint(0xe8e2d4); M.lathe('ceramic', w / 4, 0.42, 0, [[0.05, 0], [0.08, 0.06], [0.07, 0.16], [0.035, 0.24], [0.04, 0.27]], 14); M.tint(null);
      col(M, 0, 0.21, 0, w, 0.42, d);
    },
    rug(M, w, d, c = pick(fab.rug)) { M.tint(c); M.box('fabric', 0, 0.006, 0, w, 0.012, d); M.tint(new THREE.Color(c).multiplyScalar(0.7)); M.box('fabric', 0, 0.0125, 0, w - 0.25, 0.001, d - 0.25, { skip: 'nxpxnzpzny' }); M.tint(new THREE.Color(c)); M.box('fabric', 0, 0.013, 0, w - 0.4, 0.001, d - 0.4, { skip: 'nxpxnzpzny' }); M.tint(null); },
    floorLamp(M, spots, room) {
      M.cyl('frame', 0, 0.012, 0, 0.16, 0.024, 16); M.cyl('frame', 0, 0.78, 0, 0.012, 1.5, 8);
      M.cyl('lamp', 0, 1.58, 0, 0.23, 0.32, 20, 'y', false, 0.19); M.cyl('lamp', 0, 1.43, 0, 0.21, 0.01, 16);
      spots.push(M, 0, 1.45, 0, room, 0.5);
      col(M, 0, 0.8, 0, 0.35, 1.6, 0.35);
    },
    tableLamp(M, y, spots, room) {
      M.tint(pick([0xe8e2d4, 0x3a3a3a, 0xb5653e])); M.lathe('ceramic', 0, y, 0, [[0.06, 0], [0.09, 0.05], [0.08, 0.18], [0.03, 0.26], [0.012, 0.3]], 14); M.tint(null);
      M.cyl('lamp', 0, y + 0.42, 0, 0.16, 0.2, 18, 'y', false, 0.12); spots.push(M, 0, y + 0.4, 0, room, 0.25);
    },
    pendant(M, ceiling, spots, room, k = 1) {
      M.cyl('black', 0, ceiling - 0.35, 0, 0.004, 0.7, 4);
      if (modern) { M.lathe('frame', 0, ceiling - 0.95, 0, [[0.26, 0], [0.24, 0.06], [0.16, 0.18], [0.04, 0.26], [0.02, 0.3]], 20); M.cyl('lamp', 0, ceiling - 0.94, 0, 0.22, 0.01, 18); }
      else { M.lathe('lamp', 0, ceiling - 0.95, 0, [[0.2, 0], [0.18, 0.12], [0.08, 0.26], [0.02, 0.3]], 16); }
      if (spots) spots.push(M, 0, ceiling - 1.0, 0, room, 0.6 * k);
    },
    ceilingLight(M, ceiling) { M.cyl('lamp', 0, ceiling - 0.02, 0, 0.22, 0.04, 20); },
    tv(M, w = 1.8) {
      M.box(wood, 0, 0.24, 0, w, 0.42, 0.42); M.box('black', 0, 0.25, 0.212, w - 0.04, 0.005, 0.005);
      for (const x of [-w / 3, w / 3]) M.box(wood, x, 0.24, 0.212, 0.005, 0.36, 0.005);
      M.box('black', 0, 1.25, -0.1, Math.min(1.45, w - 0.2), 0.83, 0.035); M.box('frame', 0, 0.47, -0.1, 0.25, 0.02, 0.15);
      col(M, 0, 0.25, 0, w, 0.5, 0.42);
    },
    shelf(M, w = 1.2, h = 1.9, d = 0.34) {
      const k = modern ? wood : 'oak', n = Math.max(3, Math.round(h / 0.38));
      M.box(k, -w / 2 + 0.015, h / 2, 0, 0.03, h, d); M.box(k, w / 2 - 0.015, h / 2, 0, 0.03, h, d); M.box(k, 0, h / 2, -d / 2 + 0.01, w, h, 0.02);
      for (let i = 0; i <= n; i++) {
        const y = 0.05 + ((h - 0.08) * i) / n; M.box(k, 0, y, 0, w - 0.03, 0.025, d);
        if (i === n) break;
        let x = -w / 2 + 0.05; const top = ((h - 0.08) / n) - 0.06;
        while (x < w / 2 - 0.12) {
          if (R() < 0.15) { x += 0.12 + R() * 0.15; continue; }
          const bw = 0.025 + R() * 0.03, bh = top * (0.6 + R() * 0.35);
          M.tint(new THREE.Color().setHSL(R(), 0.25 + R() * 0.3, 0.25 + R() * 0.35)); M.box('fabric', x + bw / 2, y + 0.012 + bh / 2, 0.02, bw, bh, d * 0.75 - R() * 0.05); x += bw + 0.003;
          if (R() < 0.06) { M.tint(0xe8e2d4); M.lathe('ceramic', x + 0.08, y + 0.012, 0, [[0.04, 0], [0.06, 0.05], [0.05, 0.14], [0.03, 0.18]], 10); x += 0.18; }
        }
        M.tint(null);
      }
      col(M, 0, h / 2, 0, w, h, d);
    },
    chair(M, k = wood, seat = pick(fab.main), outdoor = false) {
      const s = 0.46;
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) leg(M, outdoor || modern ? 'frame' : k, x * 0.2, z * 0.2, 0.45, 0.013);
      if (outdoor) { M.box('timber_light', 0, 0.465, 0, s, 0.03, s); for (let i = 0; i < 4; i++) M.box('timber_light', 0, 0.58 + i * 0.09, -0.21, s, 0.06, 0.02); for (const x of [-0.21, 0.21]) M.box('frame', x, 0.68, -0.22, 0.02, 0.45, 0.02); }
      else { M.box(k, 0, 0.455, 0, s, 0.03, s); M.tint(seat); M.rounded('fabric', 0, 0.49, 0.01, s - 0.04, 0.05, s - 0.06, 0.02, 2); M.tint(null); M.box(k, 0, 0.72, -0.21, s - 0.02, 0.32, 0.025); for (const x of [-0.2, 0.2]) M.box(k, x, 0.6, -0.21, 0.035, 0.3, 0.03); }
    },
    diningSet(M, x, y, z, rot, seats = 6, outdoor = false) {
      M.push().at(x, y, z, rot);
      const L = seats > 4 ? 1.9 : 1.2, D = 0.95, k = outdoor ? 'timber_light' : modern ? 'oak' : wood;
      M.box(k, 0, 0.74, 0, L, 0.05, D);
      if (modern || outdoor) { for (const sx of [-1, 1]) { M.box('frame', sx * (L / 2 - 0.12), 0.36, 0, 0.05, 0.72, D - 0.15); } }
      else for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(k, sx * (L / 2 - 0.08), 0.36, sz * (D / 2 - 0.08), 0.07, 0.72, 0.07);
      const per = Math.max(1, Math.floor((seats - 2) / 2)), seat = pick(fab.main);
      for (let i = 0; i < per; i++) { const cx = -L / 2 + ((i + 0.5) * L) / per; for (const sg of [-1, 1]) { M.push().at(cx, 0, sg * (D / 2 + 0.12), sg > 0 ? Math.PI : 0); F.chair(M, k, seat, outdoor); M.pop(); } }
      if (seats > 4) for (const sg of [-1, 1]) { M.push().at(sg * (L / 2 + 0.2), 0, 0, sg > 0 ? -Math.PI / 2 : Math.PI / 2); F.chair(M, k, seat, outdoor); M.pop(); }
      M.tint(0xe8e2d4); M.lathe('ceramic', 0.1, 0.765, 0, [[0.07, 0], [0.11, 0.05], [0.1, 0.1], [0.05, 0.14]], 16); M.tint(null);
      if (!outdoor) shrub(M, 0.1, 0.9, 0, 0.12, 0.08, 0.12, 4, [0.25, 0.5, 0.35]);
      col(M, 0, 0.4, 0, L + 0.6, 0.8, D + 0.7);
      M.pop();
    },
    bed(M, w = 1.6, L = 2.05) {
      const c = pick(fab.main), fk = modern ? 'fabric' : wood;
      if (modern) M.tint(new THREE.Color(c).multiplyScalar(0.8));
      M.box(fk, 0, 0.17, 0, w + 0.08, 0.26, L + 0.04); M.tint(null);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box(wood, x * (w / 2 - 0.05), 0.03, z * (L / 2 - 0.05), 0.06, 0.06, 0.06);
      M.tint(0xf4f2ee); M.rounded('fabric', 0, 0.4, 0.02, w, 0.22, L - 0.04, 0.06);
      M.tint(c); M.rounded('fabric', 0, 0.5, 0.25, w + 0.12, 0.08, L - 0.5, 0.04); M.tint(0xf6f4f0); M.rounded('fabric', 0, 0.515, -L / 2 + 0.58, w + 0.1, 0.06, 0.32, 0.03);
      M.tint(pick(fab.accent)); M.rounded('fabric', 0, 0.55, L / 2 - 0.35, w + 0.14, 0.04, 0.5, 0.02);
      M.tint(0xf8f6f2); for (const sg of w > 1.2 ? [-1, 1] : [0]) { M.push().at(sg * (w / 4), 0.6, -L / 2 + 0.3, 0); M.rounded('fabric', 0, 0, 0, w > 1.2 ? w / 2 - 0.08 : w - 0.2, 0.15, 0.36, 0.06); M.pop(); }
      M.tint(modern ? c : null); M.rounded(modern ? 'fabric' : wood, 0, 0.62, -L / 2 - 0.02, w + 0.14, 1.0, 0.1, modern ? 0.04 : 0.01); M.tint(null);
      col(M, 0, 0.3, 0, w + 0.1, 0.6, L + 0.1);
    },
    nightstand(M, spots, room) { M.box(wood, 0, 0.27, 0, 0.46, 0.5, 0.4); M.box('black', 0, 0.36, 0.201, 0.38, 0.004, 0.004); M.box('metal', 0, 0.42, 0.205, 0.12, 0.015, 0.012); F.tableLamp(M, 0.52, spots, room); col(M, 0, 0.27, 0, 0.46, 0.54, 0.4); },
    wardrobe(M, w = 1.6, h = 2.15) {
      const k = modern ? 'painted' : wood; if (modern) M.tint(0xece8e0);
      M.box(k, 0, h / 2, 0, w, h, 0.6); M.tint(null);
      const n = Math.max(2, Math.round(w / 0.5));
      for (let i = 1; i < n; i++) M.box('black', -w / 2 + (w * i) / n, h / 2 + 0.02, 0.301, 0.006, h - 0.1, 0.004);
      for (let i = 0; i < n; i++) M.box('metal', -w / 2 + (w * (i + (i % 2 ? 0.12 : 0.88))) / n, 1.05, 0.31, 0.015, 0.3, 0.02);
      col(M, 0, h / 2, 0, w, h, 0.6);
    },
    desk(M, spots, room) {
      M.box(modern ? 'oak' : wood, 0, 0.74, 0, 1.4, 0.04, 0.7);
      for (const sx of [-1, 1]) M.box(modern ? 'frame' : wood, sx * 0.65, 0.36, 0, 0.04, 0.72, 0.64);
      M.box('black', 0.1, 1.07, -0.2, 0.62, 0.38, 0.025); M.box('frame', 0.1, 0.82, -0.2, 0.05, 0.16, 0.05); M.box('black', 0.1, 0.765, 0.05, 0.45, 0.012, 0.15);
      M.push().at(-0.5, 0, -0.15, 0); F.tableLamp(M, 0.76, spots, room); M.pop();
      M.push().at(0, 0, 0.6, Math.PI); // task chair
      M.cyl('frame', 0, 0.06, 0, 0.3, 0.04, 5); M.cyl('frame', 0, 0.28, 0, 0.025, 0.4, 8); M.tint(0x2a2c30); M.rounded('fabric', 0, 0.5, 0, 0.5, 0.08, 0.48, 0.03); M.rounded('fabric', 0, 0.82, -0.23, 0.46, 0.52, 0.06, 0.03); M.tint(null);
      M.pop();
      col(M, 0, 0.38, 0.1, 1.4, 0.76, 0.9);
    },
    plant(M, h = 1.4) {
      M.tint(pick([0xe8e2d4, 0x3a3a3a, 0xb5653e, 0x8a8a84])); M.lathe('ceramic', 0, 0, 0, [[0.14, 0], [0.19, 0.04], [0.21, 0.32], [0.2, 0.36], [0, 0.36]], 16); M.tint(null);
      M.cyl('wood', 0, 0.36 + h * 0.3, 0, 0.015, h * 0.6, 5);
      shrub(M, 0, 0.36 + h * 0.62, 0, 0.32, h * 0.32, 0.32, 14, [0.27, 0.5, 0.26]);
      col(M, 0, 0.5, 0, 0.42, 1.0, 0.42);
    },
    art(M, w, h) { M.box('black', 0, 0, -0.012, w + 0.05, h + 0.05, 0.025); const q = Math.floor(R() * 4), u0 = (q % 2) * 0.5, v0 = q < 2 ? 0.5 : 0; M.quad('art', [-w / 2, -h / 2, 0.002], [w / 2, -h / 2, 0.002], [w / 2, h / 2, 0.002], [-w / 2, h / 2, 0.002], [0, 0, 1], [u0, v0, u0 + 0.5, v0, u0 + 0.5, v0 + 0.5, u0, v0 + 0.5]); },
    mirror(M, w, h) { M.box('frame', 0, 0, -0.012, w + 0.04, h + 0.04, 0.02); M.box('mirror', 0, 0, 0.0, w, h, 0.005); },
    console(M) { M.box(wood, 0, 0.8, 0, 1.1, 0.04, 0.35); for (const x of [-0.5, 0.5]) M.box(modern ? 'frame' : wood, x, 0.39, 0, 0.03, 0.78, 0.3); M.tint(0xe8e2d4); M.lathe('ceramic', 0.3, 0.82, 0, [[0.06, 0], [0.09, 0.08], [0.05, 0.25], [0.06, 0.3]], 14); M.tint(null); col(M, 0, 0.4, 0, 1.1, 0.82, 0.35); },
    counterRun(M, L, opts = {}) { // base units along local x (back to the wall at z = -0.3), worktop, fronts, sink / hob, upper cabinets where allowed
      const cab = opts.cab ?? fab.cab, h = 0.9, d = 0.62;
      M.tint(cab); M.box('painted', 0, 0.05, -0.02, L, 0.1, d - 0.08); M.box('painted', 0, 0.48, 0, L, 0.76, d - 0.04); M.tint(null);
      M.box(opts.top || (modern ? 'marble' : 'oak'), 0, h - 0.02, 0.01, L + 0.02, 0.04, d);
      const n = Math.max(1, Math.round(L / 0.6)), uw = L / n;
      for (let i = 0; i < n; i++) { const x = -L / 2 + uw * (i + 0.5); M.tint(cab); M.box('painted', x, 0.49, d / 2 - 0.01, uw - 0.006, 0.74, 0.02); M.tint(null); M.box(modern ? 'metal' : 'black', x, 0.79, d / 2 + 0.012, uw * 0.5, 0.015, 0.015); }
      const sinkX = opts.sinkX ?? -L * 0.25, hobX = opts.hobX ?? L * 0.22;
      M.box('metal', sinkX, h, 0.03, 0.55, 0.012, 0.42); M.box('black', sinkX, h + 0.002, 0.03, 0.5, 0.004, 0.37);
      M.cyl('chrome', sinkX, h + 0.15, -0.22, 0.015, 0.3, 8); M.box('chrome', sinkX, h + 0.3, -0.12, 0.03, 0.03, 0.2);
      if (L > 1.5) { M.box('black', hobX, h + 0.005, 0.02, 0.6, 0.008, 0.5); for (const [dx, dz] of [[-0.14, -0.1], [0.14, -0.1], [-0.14, 0.12], [0.14, 0.12]]) M.cyl('frame', hobX + dx, h + 0.012, 0.02 + dz, 0.08, 0.004, 14); M.box('black', hobX, 0.45, d / 2 + 0.005, 0.58, 0.55, 0.01); M.box('metal', hobX, 0.77, d / 2 + 0.03, 0.5, 0.02, 0.02); }
      if (opts.upper !== false) {
        const segs = opts.upperSegs || [[-L / 2, L / 2]];
        for (const [a, b] of segs) { if (b - a < 0.4) continue; M.tint(cab); M.box('painted', (a + b) / 2, 1.82, -d / 2 + 0.2, b - a, 0.72, 0.36); M.tint(null); const m = Math.max(1, Math.round((b - a) / 0.6)); for (let i = 1; i < m; i++) M.box('black', a + ((b - a) * i) / m, 1.82, -d / 2 + 0.381, 0.005, 0.68, 0.004); }
        if (L > 1.5 && modern) { M.box('metal', hobX, 1.65, -0.12, 0.62, 0.12, 0.4); M.box('metal', hobX, 2.0, -0.2, 0.25, 0.6, 0.22); }
        M.tint(0xf2f0ea); M.box('tile', 0, 1.18, -d / 2 + 0.005, L, 0.56, 0.01, { skip: 'nz' }); M.tint(null);
      }
      col(M, 0, h / 2, 0, L, h, d);
    },
    fridge(M) { M.box('metal', 0, 1.0, 0, 0.72, 2.0, 0.66); M.box('black', 0, 1.3, 0.331, 0.7, 0.006, 0.004); for (const y of [0.9, 1.6]) M.box('chrome', 0.3, y, 0.35, 0.02, 0.35, 0.03); col(M, 0, 1.0, 0, 0.72, 2.0, 0.66); },
    island(M, L = 2.0, D = 0.95, cab = fab.cab) {
      M.tint(cab); M.box('painted', 0, 0.45, 0, L, 0.9, D - 0.25); M.tint(null); M.box(modern ? 'marble' : 'oak', 0, 0.92, 0.1, L + 0.08, 0.05, D);
      const n = Math.max(2, Math.floor(L / 0.6)); for (let i = 0; i < n; i++) { const x = -L / 2 + ((i + 0.5) * L) / n; M.cyl('frame', x, 0.34, D / 2 + 0.35, 0.02, 0.66, 8); M.cyl('frame', x, 0.02, D / 2 + 0.35, 0.2, 0.02, 14); M.tint(pick(fab.main)); M.rounded('leather', x, 0.7, D / 2 + 0.35, 0.38, 0.07, 0.38, 0.03, 2); M.tint(null); M.cyl('frame', x, 0.25, D / 2 + 0.35, 0.16, 0.015, 12); }
      col(M, 0, 0.45, 0.15, L, 0.9, D + 0.6);
    },
    vanity(M, w = 1.0) {
      M.box(wood, 0, 0.6, -0.02, w, 0.45, 0.48); M.box('marble', 0, 0.84, 0, w + 0.02, 0.03, 0.5);
      M.tint(0xf8f8f6); M.rounded('ceramic', 0, 0.9, 0.02, 0.5, 0.12, 0.38, 0.05); M.tint(0x2a2a2a); M.box('ceramic', 0, 0.962, 0.02, 0.4, 0.002, 0.28); M.tint(null);
      M.cyl('chrome', 0, 1.02, -0.17, 0.014, 0.2, 8); M.box('chrome', 0, 1.11, -0.11, 0.025, 0.025, 0.13);
      M.push().at(0, 1.62, -0.24, 0); F.mirror(M, Math.min(0.9, w - 0.1), 0.9); M.pop();
      M.box('lamp', 0, 2.14, -0.2, Math.min(0.8, w - 0.2), 0.04, 0.06);
      col(M, 0, 0.45, 0, w, 0.9, 0.5);
    },
    toilet(M) {
      M.tint(0xf8f8f6); M.lathe('ceramic', 0, 0, 0.08, [[0.12, 0], [0.15, 0.08], [0.19, 0.3], [0.2, 0.4], [0.17, 0.41], [0, 0.41]], 18);
      M.rounded('ceramic', 0, 0.42, 0.08, 0.38, 0.03, 0.44, 0.015); M.rounded('ceramic', 0, 0.65, -0.2, 0.42, 0.42, 0.18, 0.04); M.tint(null);
      M.box('chrome', 0, 0.87, -0.2, 0.1, 0.01, 0.05);
      col(M, 0, 0.4, 0, 0.45, 0.8, 0.7);
    },
    shower(M, w = 0.95) {
      M.tint(0xf4f4f2); M.box('ceramic', 0, 0.03, 0, w, 0.06, w); M.tint(null);
      M.quad('glass', [-w / 2, 0.06, w / 2], [w / 2, 0.06, w / 2], [w / 2, 2.0, w / 2], [-w / 2, 2.0, w / 2], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
      M.box('chrome', w / 2 - 0.01, 1.03, w / 2, 0.02, 1.95, 0.02); M.box('chrome', 0, 2.0, w / 2, w, 0.02, 0.02);
      M.cyl('chrome', 0, 2.05, -w / 2 + 0.25, 0.1, 0.015, 16); M.box('chrome', 0, 2.08, -w / 2 + 0.12, 0.02, 0.02, 0.25);
      col(M, 0, 1.0, 0, w, 2.0, w, 'furniture');
    },
    tub(M, L = 1.7) {
      M.tint(0xf8f8f6); M.rounded('ceramic', 0, 0.29, 0, L, 0.58, 0.78, 0.08); M.tint(0xdfe4e6); M.rounded('ceramic', 0, 0.5, 0, L - 0.16, 0.18, 0.62, 0.08); M.tint(null);
      M.cyl('chrome', L / 2 - 0.15, 0.68, -0.3, 0.015, 0.2, 8);
      col(M, 0, 0.29, 0, L, 0.58, 0.78);
    },
    towel(M) { M.box('chrome', 0, 1.2, 0.04, 0.6, 0.02, 0.02); M.tint(pick(fab.accent)); M.rounded('fabric', 0, 0.98, 0.05, 0.5, 0.48, 0.04, 0.015); M.tint(null); },
    lounger(M, x, y, z, rot) {
      M.push().at(x, y, z, rot + Math.PI / 2);
      M.box('frame', 0, 0.2, 0, 1.95, 0.04, 0.68); for (const [lx, lz] of [[-0.9, -0.3], [0.9, -0.3], [-0.9, 0.3], [0.9, 0.3]]) M.box('frame', lx, 0.1, lz, 0.04, 0.2, 0.04);
      M.tint(0xf0ece2); M.rounded('fabric', -0.25, 0.27, 0, 1.3, 0.09, 0.64, 0.04); M.beam('fabric', 0.42, 0.28, 0.98, 0.8, 0, 0.09, 0.64); M.tint(null);
      M.beam('frame', 0.4, 0.22, 0.98, 0.74, -0.34, 0.03, 0.03); M.beam('frame', 0.4, 0.22, 0.98, 0.74, 0.34, 0.03, 0.03);
      col(M, 0, 0.3, 0, 1.95, 0.6, 0.7);
      M.pop();
    },
    curtains(M, w, h, c) { M.tint(c); for (const sg of [-1, 1]) { const cw = 0.35; M.push().at(sg * (w / 2 + cw / 2 - 0.05), h / 2, 0.06, 0); for (let k = 0; k < 4; k++) M.cyl('fabric', -cw / 2 + (k + 0.5) * cw / 4, 0, 0, 0.05, h, 8); M.pop(); } M.tint(null); M.cyl('frame', 0, h + 0.05, 0.06, 0.012, w + 0.9, 8, 'x'); },
    lowTable(M) { M.box('walnut', 0, 0.33, 0, 1.2, 0.05, 0.8); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box('walnut', x * 0.52, 0.16, z * 0.32, 0.07, 0.32, 0.07); for (const [x, z] of [[0, 0.75], [0, -0.75], [-0.95, 0], [0.95, 0]]) { M.tint(pick(fab.main)); M.rounded('fabric', x, 0.04, z, 0.55, 0.08, 0.55, 0.03); } M.tint(null); col(M, 0, 0.18, 0, 1.2, 0.36, 0.8); },
    andon(M, spots, room) { M.box('walnut', 0, 0.02, 0, 0.36, 0.04, 0.36); M.glow = 0.9; for (const [x, z, r] of [[0, 0.15, 0], [0, -0.15, Math.PI], [0.15, 0, Math.PI / 2], [-0.15, 0, -Math.PI / 2]]) { M.push().at(x, 0, z, r); M.quad('paper', [-0.15, 0.1, 0], [0.15, 0.1, 0], [0.15, 0.75, 0], [-0.15, 0.75, 0], [0, 0, 1], [0, 0, 0.3, 0, 0.3, 0.65, 0, 0.65]); M.pop(); } M.glow = 0; for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.box('walnut', x * 0.15, 0.4, z * 0.15, 0.025, 0.8, 0.025); spots.push(M, 0, 0.5, 0, room, 0.35); },
    futon(M) { M.tint(0xf4f2ee); M.rounded('fabric', 0, 0.06, 0, 1.0, 0.12, 2.0, 0.04); M.tint(pick(fab.main)); M.rounded('fabric', 0, 0.13, 0.25, 1.05, 0.06, 1.45, 0.03); M.tint(0xf8f6f2); M.rounded('fabric', 0, 0.16, -0.8, 0.5, 0.1, 0.3, 0.04); M.tint(null); col(M, 0, 0.1, 0, 1.0, 0.2, 2.0); },
    gondola(M, L = 1.2, h = 1.6) { // shop shelving with goods
      M.tint(fab.cab); M.box('painted', 0, h / 2, -0.21, L, h, 0.04); M.box('painted', 0, 0.06, 0, L, 0.12, 0.46); M.tint(null);
      for (let i = 0; i < 4; i++) { const y = 0.14 + i * ((h - 0.2) / 3.4); M.box('painted', 0, y, 0, L, 0.02, 0.44); let x = -L / 2 + 0.05; while (x < L / 2 - 0.1) { const w = 0.08 + R() * 0.12, hh = 0.1 + R() * 0.18; if (B.style.palette && R() < 0.45) { M.tint(new THREE.Color().setHSL(0.08, 0.55, 0.38 + R() * 0.2)); M.rounded('fabric', x + w / 2, y + 0.06, 0.02, w, 0.1, 0.24, 0.04, 2); } else { M.tint(new THREE.Color().setHSL(R(), 0.4 + R() * 0.3, 0.4 + R() * 0.3)); M.box('plastic', x + w / 2, y + 0.01 + hh / 2, 0.02, w - 0.01, hh, 0.22); } x += w + 0.01; } }
      M.tint(null); col(M, 0, h / 2, 0, L, h, 0.46);
    },
    counter(M, L = 2.0) {
      M.tint(fab.cab); M.box('painted', 0, 0.48, 0, L, 0.96, 0.6); M.tint(null); M.box('oak', 0, 0.98, 0, L + 0.06, 0.04, 0.66);
      M.quad('glass', [-L / 2 + 0.05, 1.0, 0.3], [L / 2 - 0.55, 1.0, 0.3], [L / 2 - 0.55, 1.35, 0.15], [-L / 2 + 0.05, 1.35, 0.15], [0, 0.4, 0.9], [0, 0, 1, 0, 1, 1, 0, 1]);
      for (let k = 0; k < 6; k++) { M.tint(new THREE.Color().setHSL(0.08, 0.55, 0.35 + R() * 0.2)); M.rounded('fabric', -L / 2 + 0.25 + k * 0.22, 1.05, 0.05, 0.18, 0.08, 0.12, 0.035, 2); } M.tint(null);
      M.box('black', L / 2 - 0.3, 1.1, -0.05, 0.35, 0.2, 0.3); M.box('black', L / 2 - 0.3, 1.28, -0.12, 0.3, 0.18, 0.02);
      col(M, 0, 0.5, 0, L, 1.0, 0.66);
    },
    altar(M) { M.box('trim', 0, 0.45, 0, 2.2, 0.9, 0.8); M.box('walnut', 0, 0.92, 0, 2.3, 0.06, 0.9); M.box('walnut', 0, 1.4, -0.25, 1.2, 0.9, 0.3); M.cyl('chrome', 0, 1.6, -0.08, 0.22, 0.02, 24, 'z'); for (const x of [-0.8, 0.8]) { M.cyl('ceramic', x, 1.05, 0.15, 0.03, 0.2, 8); M.box('fire', x, 1.19, 0.15, 0.025, 0.06, 0.002); } col(M, 0, 0.6, 0, 2.3, 1.2, 0.9); },
  };
  return F;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// furnishing rooms: walls are scanned for free runs (no openings, no stair, nothing placed), pieces stand against them facing in
function furnish(B) {
  const { I, R } = B; const F = B.furn, fab = FABRICS[B.style.furniture] || FABRICS.modern;
  const spots = { push: (M, x, y, z, room, k) => { const p = [M.x + M.cs * x + M.sn * z, M.y + y, M.z - M.sn * x + M.cs * z]; B.lightSpots.push({ p, color: 0xffb46a, intensity: 4.5 * k, distance: 4 + 3 * k, kind: 'in', room, prio: 0 }); } };
  for (const rm of B.rooms) {
    const [x0, z0, x1, z1] = rm.inner, y = rm.floor, ceil = rm.ceiling, W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (W < 1.2 || D < 1.2 || rm.storey >= (B.plan.furnishStoreys ?? Infinity)) continue;
    const occ = rm.occupied;
    // door swing zones are kept clear
    for (const side of SIDES) for (const op of rm.openings[side]) if (op.kind !== 'window') {
      const a = op.a - 0.1, b = op.b + 0.1, dd = 1.1;
      occ.push(side === 'front' ? [a, z1 - dd, b, z1] : side === 'back' ? [a, z0, b, z0 + dd] : side === 'right' ? [x1 - dd, a, x1, b] : [x0, a, x0 + dd, b]);
    }
    const overlaps = (r) => occ.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]);
    const wallLen = (side) => (side === 'front' || side === 'back' ? W : D);
    const wallLo = (side) => (side === 'front' || side === 'back' ? x0 : z0);
    // footprint rect of an item of width w, depth d against `side` centred at along-coordinate c
    const rectOn = (side, c, w, d, gap = 0) => (side === 'front' ? [c - w / 2, z1 - d - gap, c + w / 2, z1 - gap] : side === 'back' ? [c - w / 2, z0 + gap, c + w / 2, z0 + d + gap] : side === 'right' ? [x1 - d - gap, c - w / 2, x1 - gap, c + w / 2] : [x0 + gap, c - w / 2, x0 + d + gap, c + w / 2]);
    const blockedBy = (side, a, b, h) => rm.openings[side].some((op) => op.a < b && op.b > a && (op.kind !== 'window' || op.y0 < h));
    // find a free run of length w against side for an item of height h, depth d; pref 'centre' | 'corner'
    const slot = (side, w, d, h, pref = 'centre') => {
      const L = wallLen(side), lo = wallLo(side); if (w > L - 0.05) return null;
      const cands = []; for (let s = w / 2 + 0.03; s <= L - w / 2 - 0.03 + 1e-6; s += 0.1) cands.push(lo + s);
      cands.sort((p, q) => (pref === 'centre' ? Math.abs(p - (lo + L / 2)) - Math.abs(q - (lo + L / 2)) : Math.min(p - lo, lo + L - p) - Math.min(q - lo, lo + L - q)));
      for (const c of cands) { if (blockedBy(side, c - w / 2, c + w / 2, h)) continue; if (overlaps(rectOn(side, c, w, d))) continue; return c; }
      return null;
    };
    const ROT = { back: 0, front: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };
    const place = (side, c, d, build, w = 0.5, gap = 0) => { // build(M) in the item's frame
      const r = rectOn(side, c, w, d, gap), px = (r[0] + r[2]) / 2, pz = (r[1] + r[3]) / 2;
      I.push().at(px, y, pz, ROT[side]); build(I); I.pop(); occ.push([r[0] - 0.05, r[1] - 0.05, r[2] + 0.05, r[3] + 0.05]);
      return [px, pz];
    };
    const freeSides = (h) => SIDES.map((s) => { let best = 0; const L = wallLen(s), lo = wallLo(s); let run = 0; for (let k = 0; k <= L; k += 0.1) { if (blockedBy(s, lo + k - 0.05, lo + k + 0.05, h)) run = 0; else run += 0.1; best = Math.max(best, run); } return [s, best]; }).sort((p, q) => q[1] - p[1]);
    const artOn = (side, wantH = 1.55, w = 0.9, h = 0.65) => { const c = slot(side, w + 0.2, 0.02, 3); if (c == null) return; const r = rectOn(side, c, w, 0.02); const px = (r[0] + r[2]) / 2, pz = (r[1] + r[3]) / 2; I.push().at(px, y + wantH, pz, ROT[side]); F.art(I, w, h); I.pop(); };
    const centreLight = () => { I.push().at(cx, y, cz, 0); B.lightSpots.push({ p: [cx, ceil - 0.35, cz], color: 0xffbf80, intensity: 8 + rm.area * 0.5, distance: Math.hypot(W, D) * 1.15 + 1, kind: 'in', room: rm, prio: 1 }); if (rm.type !== 'living' && rm.type !== 'kitchen' && rm.type !== 'dining') F.ceilingLight(I, ceil - y); I.pop(); };
    const curtains = () => { if (B.style.furniture === 'modern' || B.style.furniture === 'japanese') return; for (const side of SIDES) for (const op of rm.openings[side]) if (op.kind === 'window' && op.y1 - op.y0 > 0.8) { const c = (op.a + op.b) / 2, w = op.b - op.a; const r = rectOn(side, c, w, 0.12); I.push().at((r[0] + r[2]) / 2, y, (r[1] + r[3]) / 2, ROT[side]); F.curtains(I, w, Math.min(op.y1 + 0.15, ceil - y - 0.05), pick(fab.main)); I.pop(); } };
    function pick(a) { return a[Math.floor(R() * a.length)]; }
    centreLight();
    switch (rm.type) {
      case 'living': {
        const sides = freeSides(1.2);
        const tvSide = sides[0][0];
        const opp = { front: 'back', back: 'front', left: 'right', right: 'left' }[tvSide];
        const depthPerp = tvSide === 'front' || tvSide === 'back' ? D : W;
        if (rm.kitchenette) { const ks = sides.find(([s, l]) => s !== tvSide && l > 2.2); if (ks) { const L = Math.min(ks[1] - 0.2, 2.6), c = slot(ks[0], L, 0.62, 0.95, 'corner'); if (c != null) place(ks[0], c, 0.62, (M) => F.counterRun(M, L, { upper: true }), L); } }
        let tvC = slot(tvSide, 2.0, 0.45, 1.8);
        if (tvC != null && depthPerp > 3.2) {
          const [tx, tz] = place(tvSide, tvC, 0.45, (M) => F.tv(M, 1.8), 1.8);
          const dist = Math.min(3.3, depthPerp - 1.3), n = { back: [0, 1], front: [0, -1], left: [1, 0], right: [-1, 0] }[tvSide];
          const sx = tx + n[0] * dist, sz = tz + n[1] * dist, rot = ROT[opp];
          const sw = Math.min(2.4, (tvSide === 'front' || tvSide === 'back' ? W : D) - 1.4);
          I.push().at(tx + n[0] * dist * 0.55, y, tz + n[1] * dist * 0.55, ROT[tvSide]); F.rug(I, sw + 0.6, dist + 0.6); I.pop();
          I.push().at(sx, y, sz, rot); F.sofa(I, sw, 0.95); I.pop();
          I.push().at(tx + n[0] * dist * 0.55, y, tz + n[1] * dist * 0.55, ROT[tvSide]); F.coffeeTable(I); I.pop();
          const side2 = [n[1], -n[0]];
          I.push().at(tx + n[0] * dist * 0.5 + side2[0] * (sw / 2 + 0.75), y, tz + n[1] * dist * 0.5 + side2[1] * (sw / 2 + 0.75), ROT[tvSide] + Math.PI / 2 * (tvSide === 'left' || tvSide === 'right' ? -1 : 1) * 0 - Math.PI / 2); F.armchair(I); I.pop();
          I.push().at(sx - side2[0] * (sw / 2 + 0.35), y, sz - side2[1] * (sw / 2 + 0.35), 0); F.floorLamp(I, spots, rm); I.pop();
          const sofaR = [Math.min(sx, tx) - sw / 2 - 1.1, Math.min(sz, tz) - sw / 2 - 1.1, Math.max(sx, tx) + sw / 2 + 1.1, Math.max(sz, tz) + sw / 2 + 1.1];
          occ.push([Math.min(tx, sx) - Math.abs(side2[0]) * (sw / 2 + 1.2) - Math.abs(n[0]) * 0.6, Math.min(tz, sz) - Math.abs(side2[1]) * (sw / 2 + 1.2) - Math.abs(n[1]) * 0.6, Math.max(tx, sx) + Math.abs(side2[0]) * (sw / 2 + 1.2) + Math.abs(n[0]) * 0.6, Math.max(tz, sz) + Math.abs(side2[1]) * (sw / 2 + 1.2) + Math.abs(n[1]) * 0.6]);
          void sofaR;
          artOn(tvSide === 'back' || tvSide === 'front' ? (W > D ? 'left' : opp) : opp);
        } else {
          I.push().at(cx, y, cz, 0); F.rug(I, Math.min(2.6, W - 1), Math.min(2.0, D - 1)); F.coffeeTable(I, 0.9, 0.55); I.pop();
          const s = sides[0][0], c = slot(s, 2.2, 0.95, 1.0); if (c != null) place(s, c, 0.95, (M) => F.sofa(M, 2.0), 2.0);
        }
        // big rooms: a dining table in the free half, under a pendant
        if (rm.area > 38 && !rm.kitchenette) {
          const tries = [[x0 + 2.2, cz], [x1 - 2.2, cz], [cx, z0 + 2.0], [cx, z1 - 2.0]];
          for (const [tx, tz] of tries) { const r = [tx - 1.5, tz - 1.2, tx + 1.5, tz + 1.2]; if (r[0] < x0 || r[2] > x1 || r[1] < z0 || r[3] > z1 || overlaps(r)) continue; F.diningSet(I, tx, y, tz, W > D ? Math.PI / 2 : 0, 6); occ.push(r); I.push().at(tx, y, tz, 0); F.pendant(I, ceil - y, spots, rm, 1.2); I.pop(); break; }
        }
        const ss = freeSides(2.0); const shS = ss.find(([s, l]) => l > 1.4 && s !== tvSide); if (shS) { const c = slot(shS[0], 1.2, 0.35, 2.0, 'corner'); if (c != null) place(shS[0], c, 0.35, (M) => F.shelf(M, 1.2, 1.95), 1.2); }
        for (const [px, pz] of [[x0 + 0.35, z0 + 0.35], [x1 - 0.35, z0 + 0.35], [x0 + 0.35, z1 - 0.35], [x1 - 0.35, z1 - 0.35]]) { const r = [px - 0.25, pz - 0.25, px + 0.25, pz + 0.25]; if (overlaps(r)) continue; I.push().at(px, y, pz, R() * 6); F.plant(I, 1.3 + R() * 0.5); I.pop(); occ.push(r); break; }
        if (B.style.furniture === 'japanese' || rm.tatami) { I.push().at(cx, y, cz, 0); F.lowTable(I); I.pop(); I.push().at(x0 + 0.4, y, z0 + 0.4, 0); F.andon(I, spots, rm); I.pop(); }
        curtains();
        break;
      }
      case 'kitchen': {
        const sides = freeSides(0.95).filter(([, l]) => l > 1.6);
        const used = [];
        for (const [s, l] of sides.slice(0, 2)) {
          const L = Math.min(l - 0.1, 4.2); const c = slot(s, L, 0.62, 0.95, used.length ? 'corner' : 'centre'); if (c == null) continue;
          const segs = []; const lo = c - L / 2; let a = null; // upper cabinets only where the wall has no opening up there
          for (let k = 0; k <= L + 1e-6; k += 0.1) { const free = !blockedBy(s, lo + k - 0.05, lo + k + 0.05, 2.3); if (free && a == null) a = k; if ((!free || k + 0.1 > L) && a != null) { segs.push([a - L / 2, (free ? k : k - 0.1) - L / 2]); a = null; } }
          const flip = s === 'front' || s === 'left' ? -1 : 1;
          place(s, c, 0.62, (M) => F.counterRun(M, L, { upperSegs: segs.map(([p, q]) => (flip > 0 ? [p, q] : [-q, -p])) }), L);
          used.push(s);
          if (used.length === 1 && l - L > 0.8) { const fc = slot(s, 0.75, 0.66, 2.1, 'corner'); if (fc != null) place(s, fc, 0.66, (M) => F.fridge(M), 0.72); }
        }
        if (Math.min(W, D) > 3.4) { const along = W > D; const r = along ? [cx - 1.2, cz - 0.9, cx + 1.2, cz + 0.9] : [cx - 0.9, cz - 1.2, cx + 0.9, cz + 1.2]; if (!overlaps(r)) { I.push().at(cx, y, cz, along ? 0 : Math.PI / 2); F.island(I, Math.min(2.4, (along ? W : D) - 2.4)); I.pop(); occ.push(r); for (const k of [-0.6, 0.6]) { I.push().at(cx + (along ? k : 0), y, cz + (along ? 0 : k), 0); F.pendant(I, ceil - y, k < 0 ? spots : null, rm, 0.8); I.pop(); } } }
        if (rm.area > 18) { const tries = [[x0 + 1.6, z1 - 1.5], [x1 - 1.6, z1 - 1.5], [x0 + 1.6, z0 + 1.5], [x1 - 1.6, z0 + 1.5], [cx, z1 - 1.4]]; for (const [tx, tz] of tries) { const r = [tx - 1.4, tz - 1.1, tx + 1.4, tz + 1.1]; if (r[0] < x0 || r[2] > x1 || r[1] < z0 || r[3] > z1 || overlaps(r)) continue; F.diningSet(I, tx, y, tz, 0, 6); occ.push(r); I.push().at(tx, y, tz, 0); F.pendant(I, ceil - y, spots, rm, 1); I.pop(); break; } }
        else if (rm.area > 9) { const r = [cx - 0.8, cz - 0.8, cx + 0.8, cz + 0.8]; if (!overlaps(r)) { F.diningSet(I, cx, y, cz, 0, 4); occ.push(r); } }
        break;
      }
      case 'bed': {
        if (B.style.furniture === 'japanese' || rm.tatami) { I.push().at(cx, y, cz, 0); F.futon(I); I.pop(); I.push().at(x0 + 0.4, y, z0 + 0.4, 0); F.andon(I, spots, rm); I.pop(); break; }
        const big = W > 2.9 && D > 2.9, bw = big ? 1.6 : 0.95;
        const sides = freeSides(1.2);
        let placed = false;
        for (const [s] of sides) {
          const c = slot(s, bw + (big ? 1.1 : 0.55), 2.1, 1.1); if (c == null) continue;
          place(s, c, 2.1, (M) => F.bed(M, bw, 2.05), bw);
          const n = { back: [0, 1], front: [0, -1], left: [1, 0], right: [-1, 0] }[s], t = [n[1], -n[0]];
          const r = rectOn(s, c, bw, 0.4), hx = (r[0] + r[2]) / 2, hz = (r[1] + r[3]) / 2;
          for (const sg of big ? [-1, 1] : [1]) { const px = hx + t[0] * sg * (bw / 2 + 0.32), pz = hz + t[1] * sg * (bw / 2 + 0.32); const rr = [px - 0.25, pz - 0.25, px + 0.25, pz + 0.25]; I.push().at(px, y, pz, ROT[s]); F.nightstand(I, spots, rm); I.pop(); occ.push(rr); }
          I.push().at(hx + n[0] * 1.05, y, hz + n[1] * 1.05, ROT[s]); F.rug(I, bw + 1.0, 2.4); I.pop();
          const ar = rectOn(s, c, 1.0, 0.02); I.push().at((ar[0] + ar[2]) / 2, y + 1.55, (ar[1] + ar[3]) / 2, ROT[s]); F.art(I, big ? 1.1 : 0.7, 0.55); I.pop();
          placed = true; break;
        }
        if (!placed) { I.push().at(cx, y, cz, 0); F.bed(I, 0.9, 1.95); I.pop(); }
        const ws = freeSides(2.2).find(([, l]) => l > 1.3);
        if (ws) { const L = Math.min(2.0, ws[1] - 0.2), c = slot(ws[0], L, 0.6, 2.2, 'corner'); if (c != null) place(ws[0], c, 0.6, (M) => F.wardrobe(M, L), L); }
        curtains();
        break;
      }
      case 'bath': {
        const sides = freeSides(1.0);
        const [s1] = sides[0]; const c1 = slot(s1, 1.0, 0.5, 2.2); if (c1 != null) place(s1, c1, 0.5, (M) => F.vanity(M, 1.0), 1.0);
        const c2 = slot(s1, 0.5, 0.7, 1.0, 'corner') ?? (sides[1] && slot(sides[1][0], 0.5, 0.7, 1.0, 'corner'));
        if (c2 != null) place(c2 === slot(s1, 0.5, 0.7, 1.0, 'corner') ? s1 : sides[1][0], c2, 0.7, (M) => F.toilet(M), 0.5);
        const tubSide = sides.find(([s, l]) => l >= 1.75 && rm.area > 6.5);
        let wet = false;
        if (tubSide) { const c = slot(tubSide[0], 1.72, 0.8, 0.8, 'corner'); if (c != null) { place(tubSide[0], c, 0.8, (M) => F.tub(M, 1.7), 1.72); wet = true; } }
        if (!wet) for (const [s] of sides) { const c = slot(s, 0.95, 0.95, 2.1, 'corner'); if (c != null) { place(s, c, 0.95, (M) => F.shower(M, 0.95), 0.95); break; } }
        for (const [s] of sides) { const c = slot(s, 0.6, 0.1, 1.6); if (c != null) { place(s, c, 0.08, (M) => F.towel(M), 0.6); break; } }
        break;
      }
      case 'office': {
        const winSide = SIDES.find((s) => rm.openings[s].some((op) => op.kind === 'window' && op.y0 >= 0.7));
        const s = winSide || freeSides(1.0)[0][0];
        const c = slot(s, 1.45, 0.9, winSide ? 0.75 : 1.0); if (c != null) place(s, c, 0.9, (M) => F.desk(M, spots, rm), 1.45);
        const sh = freeSides(2.0).find(([q, l]) => q !== s && l > 1.3); if (sh) { const c2 = slot(sh[0], 1.2, 0.35, 2.0, 'corner'); if (c2 != null) place(sh[0], c2, 0.35, (M) => F.shelf(M, 1.2, 1.95), 1.2); }
        const pr = [x1 - 0.55, z1 - 0.55, x1 - 0.05, z1 - 0.05]; if (!overlaps(pr)) { I.push().at(x1 - 0.32, y, z1 - 0.32, 0); F.plant(I, 1.1); I.pop(); }
        curtains();
        break;
      }
      case 'hall': case 'landing': {
        const sides = freeSides(1.0);
        for (const [s, l] of sides) { if (l < 1.3) continue; const c = slot(s, 1.15, 0.36, 1.0); if (c == null) continue; place(s, c, 0.36, (M) => { F.console(M); M.push().at(0, 1.55, -0.17, 0); if (R() < 0.5) F.mirror(M, 0.8, 0.9); else F.art(M, 0.9, 0.65); M.pop(); }, 1.15); break; }
        for (const [px, pz] of [[x1 - 0.32, z1 - 0.32], [x0 + 0.32, z1 - 0.32], [x1 - 0.32, z0 + 0.32], [x0 + 0.32, z0 + 0.32]]) { const r = [px - 0.25, pz - 0.25, px + 0.25, pz + 0.25]; if (overlaps(r)) continue; I.push().at(px, y, pz, R() * 6); F.plant(I, 1.2 + R() * 0.4); I.pop(); occ.push(r); break; }
        break;
      }
      case 'shop': {
        const sides = freeSides(1.8);
        for (const s of ['left', 'right', 'back']) { const L = wallLen(s); let k = 0; for (let c = wallLo(s) + 0.8; c < wallLo(s) + L - 0.7; c += 1.25) { if (blockedBy(s, c - 0.6, c + 0.6, 1.8) || overlaps(rectOn(s, c, 1.2, 0.46))) continue; place(s, c, 0.46, (M) => F.gondola(M, 1.2, 1.7), 1.2); k++; } }
        const front = 'front'; void sides; void front;
        I.push().at(x0 + 1.6, y, z1 - 2.6, Math.PI / 2); F.counter(I, 2.0); I.pop(); occ.push([x0 + 1.2, z1 - 3.7, x0 + 2.0, z1 - 1.5]);
        for (const k of [-1, 1]) { const tx = cx + k * 0.0, tz = cz + k * 1.4; const r = [tx - 0.7, tz - 0.5, tx + 0.7, tz + 0.5]; if (overlaps(r)) continue; I.push().at(tx, y, tz, 0); I.box('oak', 0, 0.8, 0, 1.3, 0.05, 0.8); I.tint(FABRICS.shop.cab); I.box('painted', 0, 0.39, 0, 1.15, 0.78, 0.65); I.tint(null); for (let q = 0; q < 8; q++) { I.tint(new THREE.Color().setHSL(0.08, 0.6, 0.35 + R() * 0.2)); I.rounded('fabric', -0.5 + (q % 4) * 0.33, 0.87, -0.2 + Math.floor(q / 4) * 0.38, 0.26, 0.1, 0.16, 0.05, 2); } I.tint(null); B.colBox(I, 0, 0.4, 0, 1.3, 0.8, 0.8); I.pop(); occ.push(r); }
        for (let k = -1; k <= 1; k++) { I.push().at(cx, y, cz + k * 2.4, 0); F.pendant(I, ceil - y, k === 0 ? spots : null, rm, 1.2); I.pop(); }
        break;
      }
      case 'shrine': { const c = slot('back', 2.4, 0.9, 1.5); if (c != null) place('back', c, 0.9, (M) => F.altar(M), 2.3); for (const k of [-1, 1]) { I.push().at(cx + k * 2.6, y, z0 + 1.2, 0); F.andon(I, spots, rm); I.pop(); } I.push().at(cx, y, cz + 0.5, 0); F.rug(I, 3, 3.6, 0xb83a2a); I.pop(); break; }
      case 'store': break;
      default: break;
    }
  }
}
// ---------------------------------------------------------------------------------------------------------------------------------------------------
// door leaves: one small group per door (2-3 draw calls), hinged (swing into the room) or sliding (glass, shoji, barn)
function buildDoor(B, d, matOf) {
  const M = new Mesher(); const st = d.style || 'panel', w = d.w, h = d.h, T = st === 'modern' ? 0.065 : 0.045;
  const outer = new THREE.Group(); outer.position.set(...d.frameOrigin); outer.rotation.y = d.frameRot;
  const pivot = new THREE.Group(); outer.add(pivot);
  const leaf = (x0, M2, z = 0) => { // a leaf from x0 to x0 + w (local), thickness T, centred on z
    const cx = x0 + w / 2, key = st === 'modern' ? 'door' : st === 'flush' ? 'painted' : st === 'plank' ? 'door' : st === 'shop' ? 'frame' : 'painted';
    if (st === 'shop') { const f = 0.07; M2.box('frame', x0 + f / 2, h / 2, z, f, h, T); M2.box('frame', x0 + w - f / 2, h / 2, z, f, h, T); M2.box('frame', cx, h - f / 2, z, w, f, T); M2.box('frame', cx, 0.12, z, w, 0.24, T); M2.glow = 0.3; M2.quad('glass', [x0 + f, 0.24, z], [x0 + w - f, 0.24, z], [x0 + w - f, h - f, z], [x0 + f, h - f, z], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); M2.glow = 0; for (const sg of [-1, 1]) M2.box('chrome', cx, 1.05, z + sg * 0.07, w - 0.3, 0.03, 0.03); return; }
    if (st === 'panel' || st === 'glazed') { M2.tint(B.style.doorColor ?? (d.inner ? 0xf2f0ea : 0xf2f0ea)); }
    M2.box(key, cx, h / 2, z, w, h, T, { swap: st === 'plank' });
    if (st === 'panel' || st === 'glazed') {
      const pw = (w - 0.3) / 2;
      for (const sg of [-1, 1]) {
        const zz = z + sg * (T / 2 + 0.006);
        if (st === 'glazed') { M2.box(key, cx, h * 0.3, zz, w - 0.24, h * 0.42, 0.012); }
        else for (const [px, py, ph] of [[-1, h * 0.27, h * 0.36], [1, h * 0.27, h * 0.36], [-1, h * 0.72, h * 0.4], [1, h * 0.72, h * 0.4]]) M2.box(key, cx + px * (pw / 2 + 0.04), py, zz, pw - 0.04, ph, 0.012);
      }
      M2.tint(null);
      if (st === 'glazed') { M2.glow = 0.4; M2.quad('glass', [x0 + 0.12, h * 0.55, z], [x0 + w - 0.12, h * 0.55, z], [x0 + w - 0.12, h - 0.12, z], [x0 + 0.12, h - 0.12, z], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); M2.glow = 0; M2.box('painted', cx, (h * 0.55 + h - 0.12) / 2, z, 0.025, h * 0.45 - 0.12, T + 0.01); M2.box('painted', cx, (h * 0.55 + h - 0.12) / 2, z, w - 0.24, 0.025, T + 0.01); }
    }
    if (st === 'plank') { for (const sg of [-1, 1]) { const zz = z + sg * (T / 2 + 0.015); for (const y of [0.3, h - 0.3]) M2.box('door', cx, y, zz, w - 0.08, 0.13, 0.03); M2.beam('door', x0 + 0.08, 0.32, x0 + w - 0.08, h - 0.32, zz, 0.12, 0.03); for (const y of [0.3, h - 0.3]) M2.box('frame', x0 + 0.25, y, zz + sg * 0.018, 0.5, 0.05, 0.006); } }
    if (st === 'modern') { M2.glow = 0.3; M2.quad('glass', [x0 + w - 0.22, 0.3, z + T / 2 + 0.001], [x0 + w - 0.12, 0.3, z + T / 2 + 0.001], [x0 + w - 0.12, h - 0.3, z + T / 2 + 0.001], [x0 + w - 0.22, h - 0.3, z + T / 2 + 0.001], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); M2.glow = 0; }
  };
  const handle = (x, z, side) => { // lever or bar at x (local), both faces
    for (const sg of [-1, 1]) {
      const zz = z + sg * (T / 2 + 0.03);
      if (st === 'modern') { M.box('black', x, 1.1, zz, 0.03, 1.1, 0.03); M.box('black', x, 0.62, z + sg * (T / 2 + 0.015), 0.03, 0.03, 0.03); M.box('black', x, 1.58, z + sg * (T / 2 + 0.015), 0.03, 0.03, 0.03); }
      else if (st === 'plank') { M.cyl('frame', x, 1.0, zz, 0.05, 0.01, 12, 'z'); }
      else if (st !== 'shoji' && st !== 'shop') { M.cyl(st === 'panel' && !d.inner ? 'brass' : 'chrome', x, 1.0, z + sg * (T / 2 + 0.01), 0.025, 0.02, 10, 'z'); M.box(st === 'panel' && !d.inner ? 'brass' : 'chrome', x - side * 0.06, 1.0, zz - sg * 0.005, 0.13, 0.018, 0.018); }
    }
  };
  let slide = 0;
  if (d.kind === 'hinged') {
    pivot.position.set(d.hingeLeft ? d.u0 : d.u1, 0, d.zDoor ?? (d.inner ? 0 : d.zP - 0.07));
    const x0 = d.hingeLeft ? 0 : -w;
    leaf(x0, M); handle(d.hingeLeft ? w - 0.08 : -w + 0.08, 0, d.hingeLeft ? 1 : -1);
  } else if (d.kind === 'barn') {
    pivot.position.set(d.u0, 0, d.wallT / 2 + 0.04); slide = w + 0.05;
    M.box('door', w / 2, (h + 0.12) / 2, 0, w + 0.2, h + 0.12, 0.06, { swap: true });
    for (const sg of [-1, 1]) { const zz = sg * 0.04; M.box('trim', w / 2, 0.12, zz, w + 0.2, 0.16, 0.02); M.box('trim', w / 2, h, zz, w + 0.2, 0.16, 0.02); M.box('trim', 0, h / 2, zz, 0.16, h, 0.02); M.box('trim', w, h / 2, zz, 0.16, h, 0.02); M.beam('trim', 0.05, 0.2, w - 0.05, h - 0.08, zz, 0.14, 0.02); M.beam('trim', w - 0.05, 0.2, 0.05, h - 0.08, zz, 0.14, 0.02); }
    for (const x of [0.25, w - 0.25]) M.cyl('frame', x, h + 0.12, 0.05, 0.06, 0.04, 12, 'z');
  } else { // sliding: fixed half + moving half on a parallel track
    const half = w / 2, zf = (d.inner ? 0.02 : d.zP + 0.02), zm = zf - 0.05;
    const panel = (x0, z, M2) => {
      if (st === 'shoji') { const f = 0.05; M2.box('frame', x0 + f / 2, h / 2, z, f, h, 0.04); M2.box('frame', x0 + half - f / 2, h / 2, z, f, h, 0.04); M2.box('frame', x0 + half / 2, h - f / 2, z, half, f, 0.04); M2.box('frame', x0 + half / 2, 0.15, z, half, 0.3, 0.04); B.shoji(M2, x0 + f, x0 + half - f, 0.3, h - f, z, 0.7); return; }
      const f = 0.06; M2.box('frame', x0 + f / 2, h / 2, z, f, h, 0.05); M2.box('frame', x0 + half - f / 2, h / 2, z, f, h, 0.05); M2.box('frame', x0 + half / 2, h - f / 2, z, half, f, 0.05); M2.box('frame', x0 + half / 2, f / 2, z, half, f, 0.05);
      M2.glow = d.room ? d.room.glow : 0.4; M2.quad('glass', [x0 + f, f, z], [x0 + half - f, f, z], [x0 + half - f, h - f, z], [x0 + f, h - f, z], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); M2.glow = 0;
    };
    const fixed = new Mesher(); panel(d.u0 + half, zf, fixed); fixed.build(matOf, outer, { cast: false });
    pivot.position.set(d.u0, 0, 0); panel(0, zm, M); if (st !== 'shoji') M.box('black', half - 0.1, 1.05, zm - 0.04, 0.025, 0.4, 0.025);
    slide = half - 0.06;
  }
  M.build(matOf, pivot, { cast: true });
  const door = {
    name: d.name || 'door', kind: d.kind, style: st, isOpen: false, t: 0, target: 0, object: outer, spec: d, slide,
    position: new THREE.Vector3(), open() { this.target = 1; this.isOpen = true; B.onDoor(this); return this; }, close() { this.target = 0; this.isOpen = false; B.onDoor(this); return this; },
    toggle() { return this.isOpen ? this.close() : this.open(); },
    apply() {
      const e = this.t * this.t * (3 - 2 * this.t);
      if (d.kind === 'hinged') pivot.rotation.y = (d.hingeLeft ? -d.inside : d.inside) * 1.5 * e * (d.hingeLeft ? 1 : 1);
      else pivot.position.x = d.u0 + e * slide;
    },
  };
  return door;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// light pool: a fixed number of real PointLights handed to the light spots nearest the camera (no shader recompiles: lights never come or go)
function createLightPool(scene, count) {
  const lights = []; const group = new THREE.Group(); group.name = 'lens-building-lights'; scene.add(group);
  for (let i = 0; i < count; i++) { const l = new THREE.PointLight(0xffb46a, 0, 8, 2); l.castShadow = false; group.add(l); lights.push({ light: l, spot: null, k: 0 }); }
  let acc = 1, active = count;
  const tmp = [];
  return {
    lights, group, get active() { return active; }, setActive(n) { active = clamp(Math.round(n), 0, count); },
    update(dt, buildings, camera) {
      acc += dt;
      if (acc > 0.3 && camera) { // re-pick the nearest spots
        acc = 0; tmp.length = 0;
        for (const b of buildings) { if (b._lightsK <= 0.001) continue; for (const s of b._spots) { if (s.kind === 'in' && !b._interiorShown) continue; const dd = s.world.distanceTo(camera.position) - (s.prio || 0) * 3; tmp.push([dd, s, b]); } }
        tmp.sort((a, b) => a[0] - b[0]);
        const keep = new Set(tmp.slice(0, active).map((e) => e[1]));
        for (const L of lights) if (L.spot && !keep.has(L.spot)) L.spot = null;
        for (const [, s, b] of tmp.slice(0, active)) { if (lights.some((L) => L.spot === s)) continue; const L = lights.find((q) => !q.spot); if (!L) break; L.spot = s; L.b = b; L.k = 0; L.light.position.copy(s.world); L.light.color.set(s.color); L.light.distance = s.distance; }
      }
      const t = performance.now() / 1000;
      for (const L of lights) {
        const want = L.spot ? L.spot.intensity * L.b._lightsK * (L.spot.fire ? 0.75 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7.3 + 1) : 1) : 0;
        L.k += (want - L.k) * Math.min(1, dt * 6); L.light.intensity = L.k;
      }
    },
    dispose() { scene.remove(group); lights.forEach((L) => L.light.dispose && L.light.dispose()); },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
const MATS_BY_RENDERER = new WeakMap();
const TIER_RES = { low: 256, medium: 512, high: 1024, ultra: 2048 };
const TIER_LIGHTS = { low: 2, medium: 4, high: 6, ultra: 8 };
const DEFAULT_PALETTE = { paint: 'paint', ceiling: 'ceiling', floor: 'floor', tile: 'tile', wall: 'plaster', trim: 'frame_white', frame: 'frame', roof: 'roof_tiles', soffit: 'painted', deck: 'deck', plinth: 'concrete', sill: 'stone_light', quoin: 'stone_light', railing: 'timber', door: 'wood', brass: ['metal_brushed', { color: 0xc8a050, color2: 0x9a7a3a }] };

// the plan and style a set of options resolves to (shared by createBuilding and levelGround)
const KIND_ALIASES = { 'modern villa': 'modern', 'villa modern': 'modern', 'contemporary': 'modern', 'pool house': 'modern', 'house': 'villa', 'hip villa': 'villa', 'beach house': 'beach',
  'log cabin': 'cabin', 'stone cottage': 'cottage', 'farm': 'farmhouse', 'japanese house': 'japanese', 'minka': 'japanese', 'shrine': 'temple', 'store': 'shop', 'flats': 'apartment', 'skyscraper': 'tower' };
function resolvePlan(o) {
  const want = o.kind && (PRESETS[o.kind] ? o.kind : KIND_ALIASES[String(o.kind).toLowerCase().replace(/[\s_-]+/g, ' ').trim()]);
  if (o.kind && !want) console.warn(`lens building: unknown kind '${o.kind}', building a villa. Kinds: ${BUILDING_KINDS.join(', ')}`);
  const kind = want || 'villa';
  const preset = PRESETS[kind](o);
  let plan = o.plan ? JSON.parse(JSON.stringify(o.plan)) : preset.plan;
  if (o.plan) { plan = { wall: 0.28, inner: 0.12, plinth: 0.35, slab: 0.3, ...plan }; plan.storeys = plan.storeys.map((s) => ({ height: 3, ...s, rooms: s.rooms || [{ name: 'room', type: 'living', rect: s.rect }] })); }
  plan = fitPlan(plan, o);
  if (typeof o.storeys === 'number' && kind !== 'apartment' && kind !== 'tower' && !o.plan) {
    while (plan.storeys.length > o.storeys && plan.storeys.length > 1) plan.storeys.pop();
    while (plan.storeys.length < o.storeys) { const last = plan.storeys[plan.storeys.length - 1], n = plan.storeys.length; plan.storeys.push({ ...last, rooms: last.rooms.map((r) => ({ ...r, name: `${r.name} ${n + 1}` })) }); }
    plan.stairs = (plan.stairs || []).filter((s) => s.storey < plan.storeys.length - 1);
    plan.doors = (plan.doors || []).filter((d) => d.storey < plan.storeys.length);
    plan.balcony = (plan.balcony || []).filter((b) => b.storey < plan.storeys.length);
  }
  if (o.roof) plan.roof = { ...(plan.roof || {}), ...o.roof };
  if (o.windows) for (const s of plan.storeys) s.windows = o.windows;
  for (const k of ['deck', 'pergola', 'porch', 'terrace', 'chimney', 'balcony', 'pool']) if (o[k] !== undefined && !(o[k] && o[k].setActive)) { if (o[k] === false) delete plan[k]; else if (o[k] !== true) plan[k] = o[k]; }
  const style = { ...preset.style, ...(o.style || {}) };
  const palette = { ...DEFAULT_PALETTE, ...style.palette, ...(o.palette || {}) };
  palette.fascia = palette.fascia || palette.trim; palette.ridge = palette.ridge || (/metal|tin/.test(String(palette.roof)) ? palette.trim : palette.roof);
  if (style.frameColor) palette.frame = ['metal_painted', { color: style.frameColor, color2: 0xdddddd, wear: 0.1, roughness: 0.7, metalness: 0 }];
  style.palette = palette;
  return { kind, plan, style, palette };
}
// the building's whole footprint in its own frame: the storeys, decks, porches, pergola and a lighthouse tower
function footprintRect(plan) {
  const r = plan.storeys.reduce((a, s) => [Math.min(a[0], s.rect[0]), Math.min(a[1], s.rect[1]), Math.max(a[2], s.rect[2]), Math.max(a[3], s.rect[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  for (const d of [plan.deck, plan.porch]) if (d) { const k = d.depth || 0, sd = d.side || 'front'; if (sd === 'all') { r[0] -= k; r[1] -= k; r[2] += k; r[3] += k; } else if (sd === 'front') r[3] += k; else if (sd === 'back') r[1] -= k; else if (sd === 'right') r[2] += k; else r[0] -= k; }
  for (const x of [plan.pergola, plan.pool]) if (x) { const p = x.rect; r[0] = Math.min(r[0], p[0]); r[1] = Math.min(r[1], p[1]); r[2] = Math.max(r[2], p[2]); r[3] = Math.max(r[3], p[3]); }
  const T = plan.extras?.tower; if (T) { r[2] = Math.max(r[2], T.x + T.r0 + 1); r[0] = Math.min(r[0], T.x - T.r0 - 1); }
  return r;
}
const posOf = (p) => (!p ? [0, 0, 0] : p.isVector3 ? p.toArray() : Array.isArray(p) ? (p.length === 2 ? [p[0], 0, p[1]] : p) : [p.x, p.y || 0, p.z]); // [x, z]: y comes from the ground anyway
/**
 * levelGround(heightAt, options) -> (x, z) => y: the same ground with a flat pad where the building stands (its storeys, decks, porch, pergola, plus
 * `margin` 2.5 m), blending back to heightAt over `blend` 9 m. Give it the createBuilding options (kind, position, rotation, width, depth ...) and use the
 * returned function for the terrain, the grass, the character and the building, so they all agree. The function has .pad = { y, polygon: [[x, z], ...] }.
 */
/** levelTerrain(terrain, createBuilding options + { margin: 2.5, blend: 6 }) -> pad height: flattens a lens terrain (terrain.js flatten) under the
 * building's whole footprint, so the terrain mesh, its grass and the house agree. Then pass heightAt: terrain.heightAt. (A terrain built from your own
 * height function can use levelGround instead, which also digs the pool's pit.) */
export function levelTerrain(terrain, o = {}) {
  if (!terrain || typeof terrain.flatten !== 'function') { console.warn('lens building: levelTerrain needs a lens terrain (createTerrain); use levelGround(heightAt, options) for a height function.'); return null; }
  const { plan } = resolvePlan(o), pos = posOf(o.position), rot = o.rotation || 0, c = Math.cos(rot), s = Math.sin(rot), m = o.margin ?? 2.5;
  const r = footprintRect(plan), cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
  return terrain.flatten(pos[0] + c * cx + s * cz, pos[2] - s * cx + c * cz, r[2] - r[0] + 2 * m, r[3] - r[1] + 2 * m, -rot, o.blend ?? 6, o.padY);
}
export function levelGround(heightAt, o = {}) {
  const { plan } = resolvePlan(o), pos = posOf(o.position), rot = o.rotation || 0, c = Math.cos(rot), s = Math.sin(rot), m = o.margin ?? 2.5, bl = o.blend ?? 9;
  const r = footprintRect(plan); r[0] -= m; r[1] -= m; r[2] += m; r[3] += m;
  const toW = (x, z) => [pos[0] + c * x + s * z, pos[2] - s * x + c * z];
  let y = -Infinity; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const [wx, wz] = toW(r[0] + ((r[2] - r[0]) * i) / 8, r[1] + ((r[3] - r[1]) * j) / 8); y = Math.max(y, heightAt(wx, wz)); }
  y = o.padY ?? (o.level === 'mean' ? y - 0.5 : y);
  // a pit under the swimming pool, wider than the basin so the slope stays hidden under the deck
  const pit = plan.pool ? plan.pool.rect : null, pitY = pit ? y + plan.plinth - 0.05 - (plan.pool.depth ?? 1.5) - 0.12 : 0;
  const pitAt = (lx, lz) => { const ox = Math.max(pit[0] - 1.0 - lx, 0, lx - pit[2] - 1.0), oz = Math.max(pit[1] - 1.0 - lz, 0, lz - pit[3] - 1.0), e = Math.min(1, Math.hypot(ox, oz) / 0.8); return pitY + (y - pitY) * e * e * (3 - 2 * e); };
  const f = (x, z) => {
    const dx = x - pos[0], dz = z - pos[2], lx = c * dx - s * dz, lz = s * dx + c * dz;
    const ox = Math.max(r[0] - lx, 0, lx - r[2]), oz = Math.max(r[1] - lz, 0, lz - r[3]), d = Math.hypot(ox, oz);
    if (d <= 0) return pit ? pitAt(lx, lz) : y; const h = heightAt(x, z); if (d >= bl) return h; const t = d / bl; return y + (h - y) * t * t * (3 - 2 * t);
  };
  f.pad = { y, polygon: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([x, z]) => toW(x, z)) };
  return f;
}

export function createBuilding(opts = {}) {
  const o = { kind: 'villa', seed: 1, interior: true, furnish: true, lights: 'auto', shadows: true, position: [0, 0, 0], rotation: 0, ...opts };
  const { scene } = o; if (!scene) throw new Error('createBuilding needs { scene }: createBuilding({ renderer, scene, sky, heightAt, kind: \'villa\' })');
  const quality = o.quality || currentQuality(); const tier = (quality && quality.tier) || 'high';
  let mats = o.materials;
  if (!mats) { if (!o.renderer) throw new Error('createBuilding needs { renderer } (or { materials }): createBuilding({ renderer, scene, sky, heightAt })'); mats = MATS_BY_RENDERER.get(o.renderer); if (!mats) { mats = createMaterials({ renderer: o.renderer }); MATS_BY_RENDERER.set(o.renderer, mats); } }
  if (!o.sky && o.lights === 'auto') console.warn('lens building: no sky given, so the lights cannot follow dusk; pass { sky } (createSky) or call building.setLights(true) at night.');
  if (o.renderer && !o.renderer.shadowMap.enabled && o.shadows) console.warn('lens building: renderer.shadowMap.enabled is false, so the house casts no shadows; set renderer.shadowMap.enabled = true (createSky with shadows does it).');
  if (!o.heightAt) console.warn('lens building: no heightAt given, so it stands on y = position[1]; pass { heightAt } (best: levelGround(terrainHeight, sameOptions), also given to the terrain) to sit it on the ground.');
  const { kind, plan, style, palette } = resolvePlan(o);

  const R = rng(o.seed * 7 + kind.length);
  const ctx = { mats, res: TIER_RES[tier] || 1024, cache: new Map(), palette, glowU: { value: 0 }, emissive: [], fire: [], pools: [], beams: [], water: [], signTex: null, stream: o.textures !== 'now', roots: [], finish: (m) => m };
  if (plan.extras?.sign) ctx.signTex = canvasTex(1024, 192, (g, w, h) => { g.fillStyle = '#1f3a34'; g.fillRect(0, 0, w, h); g.strokeStyle = '#d9b46a'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20); g.fillStyle = '#f2e2b8'; g.font = 'bold 120px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(plan.extras.sign), w / 2, h / 2 + 6); });
  const matOf0 = makeMatOf(ctx);
  ctx.finish = (m) => { if (o.sky && o.sky.setupMaterial && !m.userData.lgbCsm) { m.userData.lgbCsm = true; o.sky.setupMaterial(m); } return m; };
  const matOf = (key) => ctx.finish(matOf0(key));
  if (palette.door && ['panel', 'glazed'].includes(style.door)) { /* painted doors tint the white 'painted' leaf */ }

  // placement on the ground
  const object = new THREE.Group(); object.name = `lens-building-${kind}`;
  ctx.roots.push(object);
  const pos = posOf(o.position);
  const rot = o.rotation || 0, cR = Math.cos(rot), sR = Math.sin(rot);
  const toWorldXZ = (x, z) => [pos[0] + cR * x + sR * z, pos[2] - sR * x + cR * z];
  const r0 = plan.storeys[0].rect;
  let baseY = (pos[1] || 0) + plan.plinth;
  if (o.heightAt) { let mx = -Infinity; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) { const [wx, wz] = toWorldXZ(r0[0] + ((r0[2] - r0[0]) * i) / 6, r0[1] + ((r0[3] - r0[1]) * j) / 6); mx = Math.max(mx, o.heightAt(wx, wz)); } baseY = mx + plan.plinth; }
  object.position.set(pos[0], baseY, pos[2]); object.rotation.y = rot;
  const ground = o.heightAt ? (x, z) => { const [wx, wz] = toWorldXZ(x, z); return o.heightAt(wx, wz) - baseY; } : () => -plan.plinth;

  const B = { plan, style, palette, R, E: new Mesher(), I: new Mesher(), colliders: [], doorSpecs: [], lightSpots: [], ground, onDoor: () => {} };
  Mesher.R = R;
  if (style.accentColor != null) B.E.kt = B.I.kt = { accent: style.accentColor };
  B.furn = makeFurniture(B);
  construct(B);
  // foundation below the plinth down to the lowest ground, posts for raised houses
  {
    let mn = Infinity; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) mn = Math.min(mn, ground(r0[0] + ((r0[2] - r0[0]) * i) / 6, r0[1] + ((r0[3] - r0[1]) * j) / 6));
    if (plan.stilts) {
      const nx = Math.max(2, Math.ceil((r0[2] - r0[0]) / 2.6)), nz = Math.max(2, Math.ceil((r0[3] - r0[1]) / 2.6));
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { const x = r0[0] + 0.15 + ((r0[2] - r0[0] - 0.3) * i) / nx, z = r0[1] + 0.15 + ((r0[3] - r0[1] - 0.3) * j) / nz, g = ground(x, z); B.E.box('plinth', x, (g - 0.3 - plan.plinth * 0.1) / 2 - 0.05, z, 0.2, -g + 0.3, 0.2); B.colliders.push({ type: 'box', size: [0.2, -g, 0.2], position: [x, g / 2, z], rotation: 0, tag: 'post' }); }
      B.E.box('plinth', 0, -plan.plinth * 0.2 - 0.2, (r0[1] + r0[3]) / 2, r0[2] - r0[0] - 0.2, 0.25, 0.2); // a beam under the floor
    } else if (mn < -plan.plinth + 0.02) {
      B.E.box((f) => (f === 'py' ? null : 'plinth'), (r0[0] + r0[2]) / 2, (-plan.plinth + mn - 0.4) / 2, (r0[1] + r0[3]) / 2, r0[2] - r0[0] + 0.03, -plan.plinth - mn + 0.4, r0[3] - r0[1] + 0.03);
      B.colliders.push({ type: 'box', size: [r0[2] - r0[0], -plan.plinth - mn + 0.4, r0[3] - r0[1]], position: [(r0[0] + r0[2]) / 2, (-plan.plinth + mn - 0.4) / 2, (r0[1] + r0[3]) / 2], rotation: 0, tag: 'wall' });
    }
  }
  B.shoji = (M, u0, u1, y0, y1, z, glow) => { M.glow = glow; M.quad('paper', [u0, y0, z], [u1, y0, z], [u1, y1, z], [u0, y1, z], [0, 0, 1], [0, 0, (u1 - u0) * 2, 0, (u1 - u0) * 2, (y1 - y0) * 2, 0, (y1 - y0) * 2]); M.glow = 0; const nx = Math.max(2, Math.round((u1 - u0) / 0.3)), ny = Math.max(3, Math.round((y1 - y0) / 0.3)); for (let k = 1; k < nx; k++) M.box('frame', u0 + ((u1 - u0) * k) / nx, (y0 + y1) / 2, z, 0.02, y1 - y0, 0.03); for (let k = 1; k < ny; k++) M.box('frame', (u0 + u1) / 2, y0 + ((y1 - y0) * k) / ny, z, u1 - u0, 0.02, 0.03); };
  extras(B);
  if (o.interior && o.furnish) furnish(B);

  // meshes
  const ext = new THREE.Group(); ext.name = 'exterior'; const int = new THREE.Group(); int.name = 'interior'; const far = new THREE.Group(); far.name = 'far'; far.visible = false;
  object.add(ext, int, far);
  B.E.build(matOf, ext, { cast: o.shadows }); B.I.build(matOf, int, { cast: o.shadows });
  if (!o.interior) int.visible = false;
  // a plain stand-in for far away: storey boxes with glowing windows, the same roof
  {
    const Fm = new Mesher(), keepCols = B.colliders.length, keepTop = B.roofTopAt;
    plan.storeys.forEach((st, s) => { const r = st.rect, y0 = s === 0 ? -plan.plinth : B.FL[s] - plan.slab, y1 = B.CL[s]; const k = st.ext || (s > 0 && palette.wall2 ? 'wall2' : 'wall'); Fm.box((f) => (f === 'ny' ? null : k), (r[0] + r[2]) / 2, (y0 + y1) / 2, (r[1] + r[3]) / 2, r[2] - r[0], y1 - y0, r[3] - r[1]); });
    for (const w of B.walls) if (w.ext) for (const op of w.openings) {
      if (op.kind !== 'window' && !(op.door && op.door.kind === 'sliding')) continue;
      Fm.push().at(w.axis === 'x' ? 0 : w.line, B.FL[w.s], w.axis === 'x' ? w.line : 0, w.rot);
      const u0 = Math.min(w.sign * (op.c - op.w / 2), w.sign * (op.c + op.w / 2)), u1 = Math.max(w.sign * (op.c - op.w / 2), w.sign * (op.c + op.w / 2)), z = w.t / 2 + 0.01;
      Fm.glow = op.room ? op.room.glow : 0.5; Fm.tint(0x404850); Fm.quad('glass', [u0, op.y0, z], [u1, op.y0, z], [u1, op.y1, z], [u0, op.y1, z], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1]); Fm.tint(null); Fm.glow = 0;
      Fm.pop();
    }
    const saveE = B.E; B.E = Fm; roof(B); B.E = saveE; B.colliders.length = keepCols; B.roofTopAt = keepTop;
    Fm.build(matOf, far, { cast: o.shadows });
  }
  // doors
  const doors = [];
  B.onDoor = (d) => { refreshDoorCols(); if (o.world && o.world.refresh) o.world.refresh(); void d; };
  for (const ds of B.doorSpecs) { ds.zDoor = ds.inner ? 0 : ds.zP - 0.07; const d = buildDoor(B, { ...ds, name: ds.name }, matOf); (ds.inner ? int : ext).add(d.object); doors.push(d); }
  // lighthouse beam
  let beam = null;
  if (B.beacon) {
    beam = new THREE.Group(); beam.position.set(B.beacon.x, B.beacon.y, B.beacon.z);
    const g = new THREE.ConeGeometry(2.2, 34, 24, 1, true); g.translate(0, -17, 0); g.rotateZ(Math.PI / 2);
    const bm = matOf('beam'); for (const a of [0, Math.PI]) { const m = new THREE.Mesh(g, bm); m.rotation.y = a; m.renderOrder = 4; beam.add(m); }
    object.add(beam);
  }
  scene.add(object); object.updateMatrixWorld(true);

  // colliders: object-space boxes -> world hints and a local grid for the building's own queries
  const statics = B.colliders;
  let doorCols = [];
  const doorCol = (d) => {
    const s = d.spec, c = Math.cos(s.frameRot), sn = Math.sin(s.frameRot), fo = s.frameOrigin;
    const toObj = (u, y, z) => [fo[0] + c * u + sn * z, fo[1] + y, fo[2] - sn * u + c * z], turned = Math.abs(sn) > 0.5;
    const box = (u, y, z, su, sy, sz) => ({ type: 'box', size: [turned ? sz : su, sy, turned ? su : sz], position: toObj(u, y, z), rotation: 0, tag: 'door', door: d });
    if (!d.isOpen) return [box((s.u0 + s.u1) / 2, s.h / 2, 0, s.u1 - s.u0, s.h, Math.max(0.1, s.wallT))];
    if (d.kind === 'hinged') { const sign = s.inside, hu = s.hingeLeft ? s.u0 : s.u1; return [box(hu + (s.hingeLeft ? 0.04 : -0.04), s.h / 2, sign * (s.w / 2 + s.wallT / 2), 0.06, s.h, s.w)]; }
    return [];
  };
  function refreshDoorCols() { doorCols = doors.flatMap(doorCol); rebuildGrid(); }
  const CELL = 3; let grid = new Map();
  const gkey = (i, j) => i * 73856093 ^ j * 19349663;
  function rebuildGrid() {
    grid = new Map();
    for (const c of statics.concat(doorCols)) {
      if (c.type !== 'box') continue;
      const hx = c.size[0] / 2, hz = c.size[2] / 2, x0 = Math.floor((c.position[0] - hx) / CELL), x1 = Math.floor((c.position[0] + hx) / CELL), z0 = Math.floor((c.position[2] - hz) / CELL), z1 = Math.floor((c.position[2] + hz) / CELL);
      c._b = [c.position[0] - hx, c.position[1] - c.size[1] / 2, c.position[2] - hz, c.position[0] + hx, c.position[1] + c.size[1] / 2, c.position[2] + hz];
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = gkey(i, j); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(c); }
    }
  }
  refreshDoorCols();
  const inv = new THREE.Matrix4(), _v = new THREE.Vector3();
  const local = (p) => { inv.copy(object.matrixWorld).invert(); return _v.set(p.x, p.y ?? 0, p.z).applyMatrix4(inv); };
  const nearCells = (x, z, r, out) => { out.length = 0; const seen = new Set(); for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) { const l = grid.get(gkey(i, j)); if (l) for (const c of l) if (!seen.has(c)) { seen.add(c); out.push(c); } } return out; };
  const _list = [];
  const worldHint = (c) => { const p = c.position; const [wx, wz] = toWorldXZ(p[0], p[2]); return { type: c.type, size: c.size, radius: c.radius, height: c.height, position: [wx, p[1] + baseY, wz], rotation: (c.rotation || 0) + rot, tag: c.tag }; };
  let worldStatics = null;

  // lights
  const lightPoolIn = o.lightPool || (o.pool && o.pool.setActive ? o.pool : null), ownPool = !lightPoolIn;
  const maxLights = o.maxLights ?? TIER_LIGHTS[tier] ?? 6;
  const pool = lightPoolIn || createLightPool(scene, maxLights);
  const spots = B.lightSpots.map((s) => ({ ...s, world: new THREE.Vector3(...s.p).applyMatrix4(object.matrixWorld) }));
  const lod = o.lod === false ? { interior: Infinity, far: Infinity } : { interior: 70, far: 260, ...(o.lod || {}) };
  let lodK = 1, lightMode = o.lights, interiorShown = int.visible, farShown = false;
  const knob = o.knob === false ? null : registerKnob({ name: 'building', order: 35, levels: [1, 0.7, 0.45], apply: (v) => { lodK = v; if (ownPool) pool.setActive(maxLights * v); } });
  const bounds = new THREE.Box3().setFromObject(ext);
  const centre = bounds.getCenter(new THREE.Vector3());

  const api = {
    object, kind, plan, doors, rooms: B.rooms.map((r) => ({ name: r.name, type: r.type, storey: r.storey, rect: r.rect, floor: r.floor + baseY, ceiling: r.ceiling + baseY })),
    colliders: statics, bounds, footprint: (() => { const r = footprintRect(plan); return [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([x, z]) => toWorldXZ(x, z)); })(), lightsOn: false, night: 0, _spots: spots, _lightsK: 0, _interiorShown: interiorShown, pool,
    doorNear(p, radius = 2) {
      let best = null, bd = radius;
      for (const d of doors) { const dd = Math.hypot(d.position.x - p.x, d.position.z - p.z); if (dd < bd && Math.abs((p.y ?? d.position.y) - d.position.y) < 2.2) { bd = dd; best = d; } }
      return best;
    },
    interiorAt(p) {
      const q = local(p);
      for (const rm of B.rooms) { const r = rm.rect; if (q.y >= rm.floor - 0.4 && q.y < rm.ceiling + plan.slab * 0.5 && q.x >= r[0] && q.x <= r[2] && q.z >= r[1] && q.z <= r[3]) return { inside: true, room: rm.name, type: rm.type, storey: rm.storey, rect: r, floor: rm.floor + baseY, ceiling: rm.ceiling + baseY }; }
      return { inside: false };
    },
    collidersNear(x, z, r) {
      if (!worldStatics) worldStatics = statics.map(worldHint);
      const out = []; for (let i = 0; i < statics.length; i++) { const h = worldStatics[i]; if (Math.hypot(h.position[0] - x, h.position[2] - z) < r + Math.hypot(h.size?.[0] || 1, h.size?.[2] || 1) / 2 + (h.radius || 0)) out.push(h); }
      for (const c of doorCols) out.push(worldHint(c));
      return out;
    },
    floorAt(x, z, y = Infinity) {
      const q = local({ x, y: y === Infinity ? 1e5 : y, z }), ly = q.y; let best = -Infinity;
      for (const c of nearCells(q.x, q.z, 0, _list)) { const b = c._b; if (q.x >= b[0] && q.x <= b[3] && q.z >= b[2] && q.z <= b[5] && b[4] <= ly + 0.55 && b[4] > best) best = b[4]; }
      const gy = o.heightAt ? o.heightAt(x, z) : (pos[1] || 0);
      return Math.max(best === -Infinity ? -Infinity : best + baseY, gy);
    },
    groundAt(x, z) { return api.floorAt(x, z, baseY + 0.1); },
    blocked(from, to, opt = {}) {
      const rad = opt.radius ?? 0.3, hgt = opt.height ?? 1.7, step = opt.step ?? 0.55;
      const a = local(from).clone(), b = local(to).clone(); const feet = a.y;
      const n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.15));
      for (let k = 1; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
        for (const c of nearCells(x, z, rad, _list)) { const bb = c._b; if (bb[4] <= feet + step || bb[1] >= feet + hgt) continue; const dx = Math.max(bb[0] - x, 0, x - bb[3]), dz = Math.max(bb[2] - z, 0, z - bb[5]); if (dx * dx + dz * dz < rad * rad) return true; }
      }
      return false;
    },
    solidAt(p, rad = 0) {
      const q = local(p);
      for (const c of nearCells(q.x, q.z, rad, _list)) { const bb = c._b; if (q.x > bb[0] - rad && q.x < bb[3] + rad && q.y > bb[1] - rad && q.y < bb[4] + rad && q.z > bb[2] - rad && q.z < bb[5] + rad) return true; }
      return false;
    },
    colliderMeshes() {
      const g = new THREE.Group(); g.position.copy(object.position); g.rotation.copy(object.rotation);
      const mat = new THREE.MeshBasicMaterial({ visible: false });
      for (const c of statics) { if (c.type !== 'box') continue; const m = new THREE.Mesh(new THREE.BoxGeometry(...c.size), mat); m.position.set(...c.position); m.userData.tag = c.tag; g.add(m); }
      g.updateMatrixWorld(true); return g;
    },
    setLights(on) { lightMode = on; return api; },
    get ready() { return ctx.pending.length === 0; },
    update(dt, camera) {
      if (dt > 0 || camera) ctx.bake(o.bakeMs ?? 4); // stream the baked lens materials in (see makeMatOf)
      // doors
      for (const d of doors) if (d.t !== d.target) { d.t = d.target > d.t ? Math.min(d.target, d.t + dt / 0.6) : Math.max(d.target, d.t - dt / 0.6); d.apply(); }
      // night and lights
      const sunY = o.sky && o.sky.sunDirection ? o.sky.sunDirection.y : 1;
      api.night = o.sky ? smooth(0.14, -0.04, sunY) : 0;
      const k = lightMode === 'auto' ? api.night : lightMode ? 1 : 0;
      api._lightsK = k; api.lightsOn = k > 0.5;
      // LOD
      if (camera && o.lod !== false) {
        const dist = camera.position.distanceTo(centre);
        const wantInt = o.interior && dist < lod.interior * lodK * (interiorShown ? 1.1 : 1);
        if (wantInt !== interiorShown) { interiorShown = wantInt; int.visible = wantInt; }
        const wantFar = dist > lod.far * lodK * (farShown ? 0.95 : 1);
        if (wantFar !== farShown) { farShown = wantFar; far.visible = wantFar; ext.visible = !wantFar; if (wantFar) int.visible = false; }
      }
      api._interiorShown = interiorShown && !farShown;
      ctx.glowU.value = k * (api._interiorShown ? 0.55 : 1.15);
      for (const [m, base] of ctx.emissive) m.emissiveIntensity = base * k;
      for (const m of ctx.pools) m.opacity = 0.55 * k;
      const tt = performance.now() / 1000;
      for (const m of ctx.fire) m.color.setRGB(1.0, 0.45 + 0.12 * Math.sin(tt * 11) * Math.sin(tt * 5.3), 0.12).multiplyScalar(2.2 + 0.6 * Math.sin(tt * 17));
      for (const m of ctx.beams) m.opacity = 0.16 * k;
      for (const m of ctx.water) m.normalMap.offset.set(tt * 0.013, tt * 0.009);
      const sm = ctx.cache.get('sign'); if (sm) sm.emissiveIntensity = 0.9 * k;
      if (beam) beam.rotation.y += dt * 0.9;
      if (ownPool) pool.update(dt, [api], camera);
    },
    dispose() {
      scene.remove(object); knob && knob.off(); if (ownPool) pool.dispose();
      object.traverse((c) => { if (c.isMesh) c.geometry.dispose(); });
      for (const [key, m] of ctx.cache) if (SPECIAL_MATS.has(key) || !m.userData.lens) m.dispose();
      ctx.pending.length = 0;
      if (ctx.signTex) ctx.signTex.dispose();
    },
  };
  for (const d of doors) { const c = d.spec.centre; d.position.set(c[0], c[1], c[2]).applyMatrix4(object.matrixWorld); if (!(d.name in doors)) doors[d.name] = d; }
  // the entrance: where to spawn a hero and park a follow camera. Walk out from the front door until the spot is off the footprint (decks, pergola, pool),
  // has 1 m of room around the feet, and a 6 m line behind it (where the camera sits) is clear of every collider at head height.
  api.entrance = api.spawn = (() => {
    const fd = doors.front || doors.find((d) => d.spec.outward) || null, fr = footprintRect(plan);
    const od = fd && fd.spec.outward ? fd.spec.outward : [0, 1], c = fd ? fd.spec.centre : [0, 0, r0[3]];
    const clear = (x, z, y, rad) => { for (const cc of nearCells(x, z, rad, _list)) { const b = cc._b; if (b[4] < y + 0.36 || b[1] > y + 2.2) continue; const dx = Math.max(b[0] - x, 0, x - b[3]), dz = Math.max(b[2] - z, 0, z - b[5]); if (dx * dx + dz * dz < rad * rad) return false; } return true; };
    const offSite = (x, z) => x < fr[0] - 1 || x > fr[2] + 1 || z < fr[1] - 1 || z > fr[3] + 1;
    let best = null;
    for (let dd = 1.6; dd < 40 && !best; dd += 0.5) for (const sw of [0, 1.5, -1.5, 3, -3]) { // straight out first, then a little to either side
      const x = c[0] + od[0] * dd - od[1] * sw, z = c[2] + od[1] * dd + od[0] * sw, y = ground(x, z);
      if (!offSite(x, z) || !clear(x, z, y, 1.0)) continue;
      let camOk = true; for (let k = 1; k <= 12 && camOk; k++) { const cx = x + od[0] * k * 0.5, cz = z + od[1] * k * 0.5; camOk = clear(cx, cz, ground(cx, cz) + 1.2, 0.5); }
      if (camOk) { best = [x, y, z]; break; }
    }
    if (!best) best = [c[0] + od[0] * 6, ground(c[0] + od[0] * 6, c[2] + od[1] * 6), c[2] + od[1] * 6];
    const position = new THREE.Vector3(best[0], best[1], best[2]).applyMatrix4(object.matrixWorld);
    if (o.heightAt) position.y = o.heightAt(position.x, position.z);
    const ow = new THREE.Vector3(od[0], 0, od[1]).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot);
    return { position, heading: Math.atan2(-ow.x, -ow.z), facing: ow.clone().negate(), door: fd ? fd.name : null, camera: position.clone().addScaledVector(ow, 5).setY(position.y + 2.2) };
  })();
  if (o.world && o.world.add) o.world.add(api);
  api.update(0, null);
  return api;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// towns: placements along a street, round a village green, or on a grid; one shared material set and one light pool
const footprint = (kind) => { const p = PRESETS[kind] ? PRESETS[kind]({}) : PRESETS.villa(); const r = p.plan.storeys[0].rect; const extra = (p.plan.deck ? p.plan.deck.depth : 0) + (p.plan.porch ? p.plan.porch.depth : 0); return { w: r[2] - r[0] + (p.plan.extras?.tower ? 8 : 0) + 2, d: r[3] - r[1] + extra + 2 }; };
export function placeBuildings(heightAt, o = {}) {
  const n = o.count ?? 8, layout = o.layout || 'street', R = rng((o.seed ?? 3) * 13), [ox, oz] = o.origin || [0, 0], kinds = o.kinds || ['cottage', 'shop', 'farmhouse', 'cabin'];
  const out = []; const gap = o.spacing ? o.spacing - 14 : 7;
  if (layout === 'street') {
    let xL = 0, xR = 0; const road = 9;
    for (let i = 0; i < n; i++) {
      const kind = kinds[i % kinds.length], f = footprint(kind), side = i % 2 ? 1 : -1;
      const x = side < 0 ? xL + f.w / 2 : xR + f.w / 2; if (side < 0) xL += f.w + gap; else xR += f.w + gap;
      out.push({ kind, position: [ox + x - (n * 9) / 2, 0, oz + side * (road / 2 + f.d / 2 + 1)], rotation: side > 0 ? Math.PI : 0 });
    }
  } else if (layout === 'grid') {
    const cols = Math.ceil(Math.sqrt(n)), sp = o.spacing || 28;
    for (let i = 0; i < n; i++) out.push({ kind: kinds[i % kinds.length], position: [ox + ((i % cols) - (cols - 1) / 2) * sp, 0, oz + (Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2) * sp], rotation: Math.floor(i / cols) % 2 ? Math.PI : 0 });
  } else { // village: round a green, facing in
    const rad = o.radius || Math.max(24, n * 5.5);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + (R() - 0.5) * 0.25, rr = rad * (0.9 + R() * 0.25); out.push({ kind: kinds[i % kinds.length], position: [ox + Math.cos(a) * rr, 0, oz + Math.sin(a) * rr], rotation: Math.atan2(-Math.cos(a), -Math.sin(a)) }); }
  }
  if (heightAt) siteOnLand(heightAt, out, o);
  return out;
}
// every lot must stand on dry, fairly level ground: a lot in the sea or on a cliff moves to the nearest good spot (a spiral search) clear of the other lots
function siteOnLand(heightAt, out, o) {
  const sea = (o.seaLevel ?? o.terrain?.seaLevel ?? o.scene?.userData?.lensTerrain?.seaLevel ?? 0) + (o.minAboveSea ?? 0.8), maxRise = o.maxSlope ?? 3.5;
  const ok = (x, z, f, i) => {
    const hw = f.w / 2, hd = f.d / 2; let lo = Infinity, hi = -Infinity;
    for (const [dx, dz] of [[0, 0], [-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [0, -hd], [0, hd], [-hw, 0], [hw, 0]]) { const y = heightAt(x + dx, z + dz); if (!Number.isFinite(y)) return false; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (lo < sea || hi - lo > maxRise) return false;
    const r = Math.hypot(hw, hd); return out.every((q, j) => j >= i || Math.hypot(q.position[0] - x, q.position[2] - z) > r + q.r + 2);
  };
  for (const p of out) { const f = footprint(p.kind); p.r = Math.hypot(f.w, f.d) / 2; }
  // first move the whole layout as one block (a street keeps its line and its road), then single lots
  const all = (dx, dz) => out.every((p) => ok(p.position[0] + dx, p.position[2] + dz, footprint(p.kind), 0));
  out.origin = o.origin || [0, 0];
  for (let k = 0; k < 400; k++) { const a = k * 2.39996, rr = 8 * Math.sqrt(k); const dx = Math.cos(a) * rr, dz = Math.sin(a) * rr;
    if (all(dx, dz)) { for (const p of out) { p.position[0] += dx; p.position[2] += dz; } out.origin = [out.origin[0] + dx, out.origin[1] + dz]; break; } }
  out.forEach((p, i) => {
    const f = footprint(p.kind); const [x0, , z0] = p.position;
    let best = ok(x0, z0, f, i) ? [x0, z0] : null;
    for (let k = 1; !best && k < 900; k++) { const a = k * 2.39996, rr = 3 * Math.sqrt(k) * 2.2; const x = x0 + Math.cos(a) * rr, z = z0 + Math.sin(a) * rr; if (ok(x, z, f, i)) best = [x, z]; }
    if (best) { p.position[0] = best[0]; p.position[2] = best[1]; } else p.unsited = true;   // no dry, level spot within ~200 m: left where it was
    p.position[1] = heightAt(p.position[0], p.position[2]);
  });
  for (const p of out) delete p.r;
}

export function createTown(opts = {}) {
  const o = { count: 8, layout: 'street', seed: 3, ...opts };
  const quality = o.quality || currentQuality(); const tier = (quality && quality.tier) || 'high';
  let mats = o.materials; if (!mats) { mats = MATS_BY_RENDERER.get(o.renderer); if (!mats) { mats = createMaterials({ renderer: o.renderer }); MATS_BY_RENDERER.set(o.renderer, mats); } }
  const maxLights = o.maxLights ?? { low: 3, medium: 6, high: 8, ultra: 12 }[tier];
  const pool = createLightPool(o.scene, maxLights);
  const places = placeBuildings(o.heightAt, o);
  const { kinds, count, layout, spacing, origin, ...rest } = o; void kinds; void count; void layout; void spacing; void origin;
  const buildings = places.map((p, i) => createBuilding({ ...rest, materials: mats, lightPool: pool, knob: false, kind: p.kind, position: p.position, rotation: p.rotation, seed: (o.seed || 1) * 31 + i }));
  let road = null;
  if (o.layout === 'street') { // the street itself: asphalt draped on the ground, kerbs
    const [ox, oz] = places.origin || o.origin || [0, 0], len = Math.max(...places.map((p) => Math.abs(p.position[0] - ox))) * 2 + 30, M = new Mesher();
    drape(M, 'asphalt', [ox - len / 2, oz - 4, ox + len / 2, oz + 4], o.heightAt || (() => 0), 0.04);
    road = new THREE.Group(); M.build((k) => mats.get(k === 'asphalt' ? 'asphalt' : 'concrete', { mapping: 'meters', lgb: 1 }), road); o.scene.add(road);
  }
  const knob = registerKnob({ name: 'building', order: 35, levels: [1, 0.7, 0.45], apply: (v) => pool.setActive(maxLights * v) });
  const first = (fn) => { for (const b of buildings) { const r = fn(b); if (r) return r; } return null; };
  return {
    buildings, pool, road, get doors() { return buildings.flatMap((b) => b.doors); },
    doorNear: (p, r = 2) => { let best = null, bd = Infinity; for (const b of buildings) { const d = b.doorNear(p, r); if (d) { const dd = d.position.distanceTo(p); if (dd < bd) { bd = dd; best = d; } } } return best; },
    interiorAt: (p) => first((b) => { const q = b.interiorAt(p); return q.inside ? { ...q, building: b } : null; }) || { inside: false },
    collidersNear: (x, z, r) => buildings.flatMap((b) => (b.bounds.distanceToPoint(new THREE.Vector3(x, b.bounds.min.y, z)) < r + 2 ? b.collidersNear(x, z, r) : [])),
    floorAt: (x, z, y) => Math.max(...buildings.map((b) => b.floorAt(x, z, y))),
    blocked: (a, b, opt) => buildings.some((q) => q.bounds.distanceToPoint(a) < 30 && q.blocked(a, b, opt)),
    solidAt: (p, r) => buildings.some((q) => q.bounds.distanceToPoint(p) < 3 && q.solidAt(p, r)),
    get ready() { return buildings.every((b) => b.ready); },
    update(dt, camera) { for (const b of buildings) b.update(dt, camera); pool.update(dt, buildings, camera); },
    dispose() { for (const b of buildings) b.dispose(); pool.dispose(); knob.off(); if (road) { o.scene.remove(road); road.traverse((c) => c.isMesh && c.geometry.dispose()); } },
  };
}
