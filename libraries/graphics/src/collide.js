/**
 * lens-graphics/collide.js: one collision world that every part can feed and every mover can ask, for three.js r160 and later. No physics engine.
 *
 * Static shapes go into a spatial hash (vertical cylinders for trunks and posts, boxes turned about Y for walls, crates and buildings, spheres, capsules);
 * "sources" answer near-queries lazily, so a world of millions of trees costs only what is near (lens foliage's collidersNear, or any (x, z, r) => items).
 * lens characters and vehicles take it as `world` and slide along / crash into everything in it; the follow camera ray-casts it to stay out of walls.
 *
 *   import { createCollisionWorld } from 'lens-graphics/collide.js';
 *   const world = createCollisionWorld({ heightAt });                 // heightAt: where a source's trunks stand, and the ground for raycasts
 *   world.add(foliage);                                                // anything with collidersNear(x, z, r): trunks and rocks, queried only near movers
 *   const house = kit.building({ floors: 2 }); house.object.position.set(20, 0, 5); scene.add(house.object);
 *   world.add(house);                                                  // a kit generator result: its collider hints, placed by its object
 *   world.add(crateMesh); world.add(new THREE.Sphere(c, 2));           // a mesh (its box/cylinder/sphere shape, else its bounding box), Sphere, Box3
 *   const hero = createCharacter({ scene, heightAt, world });          // also createVehicle({ ..., world }), createFollowCamera({ ..., world })
 *   const hit = world.raycast(from, dir, 30);                          // { distance, point, normal, collider, ground } | null (line of sight)
 *
 * createCollisionWorld options: heightAt ((x, z) => y; optional), cellSize (8 m: hash cell).
 * add(thing, { tag, dynamic: false }) -> handle. thing is any of: THREE.Sphere; THREE.Box3; { center, radius }; { min, max }; a kit hint
 *   { type: 'box' | 'cylinder' | 'sphere' | 'capsule', size: [x, y, z], radius, height, position: [x, y, z] (the shape's centre), rotation (about Y) };
 *   { start, end, radius } (a capsule, e.g. THREE Capsule); { x, z, radius, y?, height? } (a vertical cylinder standing on heightAt, unbounded up when no
 *   height); a Mesh (BoxGeometry / CylinderGeometry / SphereGeometry / CapsuleGeometry -> that shape, anything else -> its bounding box; an InstancedMesh
 *   -> one per instance); a Group (each mesh under it: give merged scenery as hints, not meshes, or its box covers everything); { object, colliders }
 *   (a kit result: hints in the object's frame); a source (an object with collidersNear(x, z, r), or a function (x, z, r) => items); or an array of these.
 *   dynamic: true re-reads the thing (a moving mesh, a Sphere you move) at every query. Source items are cached around the query, so call refresh() if a
 *   source's contents change.
 * Returned: { add, remove(handle), clear(), near(x, z, r) -> shapes, resolveCircle(pos, radius, height, opts) -> result, raycast(origin, dir, max, opts) -> hit,
 *   groundAt(x, z, feet, step = 0.35) -> y of the highest top under (x, z) no higher than a step above the feet (-Infinity: none), refresh(), stats() }.
 * resolveCircle pushes a standing body (a vertical capsule: feet at pos, radius, height) sideways out of everything, in place. opts: step (0.35 m: shapes
 *   whose top is within a step above the feet are stepped onto, not pushed against), velocity (Vector3: its part into a wall is removed), filter (shape =>
 *   bool), self (a thing added with { body: true }: its own shape is skipped), iterations (8: rounds until nothing moves). Result (reused): { hit, count,
 *   normal (Vector3, summed push direction, unit), depth (largest push, m), collider }.
 * move(pos, dx, dz, radius, height, opts) moves a standing body without passing into anything (a swept move: pieces no longer than half its radius, each
 *   resolved; same opts and result as resolveCircle). Every mover given a world uses it: heroes, animals, agents.
 * Bodies: add(thing, { body: true }) puts a mover in the world (re-read every query; thing.active === false leaves it out, e.g. a hero in a car). Bodies block
 *   resolveCircle and move (other movers bump into them, both ways) but rays and groundAt skip them unless raycast opts.bodies is true.
 * raycast opts: radius (0: a sphere of this radius is cast, for cameras), ground (true when heightAt is given), filter (shape => bool). The hit (reused) has
 *   distance, point, normal, collider (the shape: type, tag, data = the item it came from) and ground (true when the terrain was hit). A shape the ray starts
 *   inside is not hit. Shapes: { type: 'cylinder' | 'box' | 'sphere' | 'capsule', tag, data, thickness (smallest width, m), top (highest y) }.
 *
 * API: createCollisionWorld({ heightAt, cellSize: 8 }) -> world (shell.world is one)
 *   world.add(thing, { tag, dynamic: false }) -> handle (thing: a Mesh, Group, Sphere, Box3, { x, z, radius, height } (a trunk), a kit hint { type, size, radius, position },
 *   { object, colliders } (a kit / prop result), anything with collidersNear(x, z, r) (foliage)); remove(handle), clear(), refresh(), stats()
 *   near(x, z, r) -> shapes; resolveCircle(pos, radius, height, opts) -> { hit, count, normal, depth, collider };
 *   raycast(origin, dir, max) -> { distance, point, normal, collider, ground } | null; groundAt(x, z, feet, step) -> y
 */
import * as THREE from 'three';

const INF = Infinity;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _box = new THREE.Box3(), _e = new THREE.Euler();

export function createCollisionWorld(opts = {}) {
  const heightAt = opts.heightAt || null, cs = opts.cellSize || 8;
  const cells = new Map(), big = [], dynamic = [], sources = [];
  let stamp = 0, count = 0;
  const key = (ix, iz) => (ix + 32768) * 65536 + (iz + 32768);

  // ---- shapes ------------------------------------------------------------------------------------------------------------------------------------
  function finish(s, tag, data) {
    s.tag = tag; s.data = data; s.mark = 0;
    if (s.type === 'cylinder') { s.minX = s.x - s.r; s.maxX = s.x + s.r; s.minZ = s.z - s.r; s.maxZ = s.z + s.r; s.thickness = 2 * s.r; s.top = s.y1; s.bottom = s.y0; }
    else if (s.type === 'box') {
      const ex = Math.abs(s.c) * s.hx + Math.abs(s.s) * s.hz, ez = Math.abs(s.s) * s.hx + Math.abs(s.c) * s.hz;
      s.minX = s.x - ex; s.maxX = s.x + ex; s.minZ = s.z - ez; s.maxZ = s.z + ez; s.thickness = 2 * Math.min(s.hx, s.hz); s.top = s.y + s.hy; s.bottom = s.y - s.hy;
    } else {                                                                     // capsule (a sphere is a capsule with a = b)
      s.minX = Math.min(s.ax, s.bx) - s.r; s.maxX = Math.max(s.ax, s.bx) + s.r; s.minZ = Math.min(s.az, s.bz) - s.r; s.maxZ = Math.max(s.az, s.bz) + s.r;
      s.thickness = 2 * s.r; s.top = Math.max(s.ay, s.by) + s.r; s.bottom = Math.min(s.ay, s.by) - s.r;
    }
    return s;
  }
  const cyl = (x, z, r, y0, y1, tag, data) => finish({ type: 'cylinder', x, z, r, y0, y1 }, tag, data);
  const box = (x, y, z, hx, hy, hz, rot, tag, data) => finish({ type: 'box', x, y, z, hx, hy, hz, rot, c: Math.cos(rot), s: Math.sin(rot) }, tag, data);
  const cap = (ax, ay, az, bx, by, bz, r, tag, data) => finish({ type: rx(ax, ay, az, bx, by, bz) ? 'sphere' : 'capsule', ax, ay, az, bx, by, bz, r }, tag, data);
  const rx = (ax, ay, az, bx, by, bz) => ax === bx && ay === by && az === bz;
  const yawOf = q => { _e.setFromQuaternion(q, 'YXZ'); return _e.y; };
  const upright = q => Math.abs(_v2.set(0, 1, 0).applyQuaternion(q).y) > 0.999;

  // a kit-style hint (and the duck-typed plain shapes) -> shape, optionally placed by a world matrix
  function fromHint(h, mat, tag) {
    let px = 0, py = 0, pz = 0, rot = h.rotation || 0, sx = 1, sy = 1, sz = 1;
    if (h.position) { const p = h.position; px = p.x ?? p[0] ?? 0; py = p.y ?? p[1] ?? 0; pz = p.z ?? p[2] ?? 0; }
    if (mat) { _v.set(px, py, pz).applyMatrix4(mat); px = _v.x; py = _v.y; pz = _v.z; mat.decompose(_v2, _q, _s); rot += yawOf(_q); sx = _s.x; sy = _s.y; sz = _s.z; }
    const t = h.type;
    if (t === 'box') { const z = h.size || [1, 1, 1]; return box(px, py, pz, z[0] * sx / 2, z[1] * sy / 2, z[2] * sz / 2, rot, tag, h); }
    if (t === 'cylinder') { const r = (h.radius ?? 0.5) * Math.max(sx, sz), hh = (h.height ?? 1) * sy / 2; return cyl(px, pz, r, py - hh, py + hh, tag, h); }
    if (t === 'sphere') { const r = (h.radius ?? 0.5) * Math.max(sx, sy, sz); return cap(px, py, pz, px, py, pz, r, tag, h); }
    if (t === 'capsule') { const r = (h.radius ?? 0.5) * Math.max(sx, sz), hh = Math.max(0, (h.height ?? 2) * sy / 2 - r); return cap(px, py - hh, pz, px, py + hh, pz, r, tag, h); }
    return null;
  }
  function fromMesh(m, out, tag) {
    m.updateWorldMatrix(true, false);
    const g = m.geometry; if (!g) return;
    if (m.isInstancedMesh) {
      if (!g.boundingBox) g.computeBoundingBox();
      for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, _m); _m.premultiply(m.matrixWorld); const s = boxOf(g, _m, tag, m); if (s) { s.instance = i; out.push(s); } }
      return;
    }
    const p = g.parameters || {}, t = g.type, w = m.matrixWorld;
    w.decompose(_v, _q, _s);
    if (upright(_q)) {
      const rot = yawOf(_q);
      if (t === 'BoxGeometry') return void out.push(box(_v.x, _v.y, _v.z, p.width * _s.x / 2, p.height * _s.y / 2, p.depth * _s.z / 2, rot, tag, m));
      if (t === 'CylinderGeometry') { const r = Math.max(p.radiusTop, p.radiusBottom) * Math.max(_s.x, _s.z), hh = p.height * _s.y / 2; return void out.push(cyl(_v.x, _v.z, r, _v.y - hh, _v.y + hh, tag, m)); }
      if (t === 'CapsuleGeometry') { const r = p.radius * Math.max(_s.x, _s.z), hh = (p.length ?? p.height ?? 0) * _s.y / 2; return void out.push(cap(_v.x, _v.y - hh, _v.z, _v.x, _v.y + hh, _v.z, r, tag, m)); }
    }
    if (t === 'SphereGeometry' || t === 'IcosahedronGeometry') { const r = (p.radius ?? 1) * Math.max(_s.x, _s.y, _s.z); return void out.push(cap(_v.x, _v.y, _v.z, _v.x, _v.y, _v.z, r, tag, m)); }
    if (!g.boundingBox) g.computeBoundingBox();
    const s = boxOf(g, w, tag, m); if (s) out.push(s);
  }
  function boxOf(g, w, tag, data) {                                             // the geometry's box placed by w: turned about Y when w is upright, else world-aligned
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox; if (b.isEmpty()) return null;
    w.decompose(_v, _q, _s);
    if (upright(_q)) {
      b.getCenter(_v2).applyMatrix4(w);
      return box(_v2.x, _v2.y, _v2.z, (b.max.x - b.min.x) * _s.x / 2, (b.max.y - b.min.y) * _s.y / 2, (b.max.z - b.min.z) * _s.z / 2, yawOf(_q), tag, data);
    }
    _box.copy(b).applyMatrix4(w); _box.getCenter(_v2); _box.getSize(_s);
    return box(_v2.x, _v2.y, _v2.z, _s.x / 2, _s.y / 2, _s.z / 2, 0, tag, data);
  }
  // anything add() takes -> shapes pushed onto out (sources and arrays are handled by add)
  function shapesOf(t, out, tag) {
    if (!t) return out;
    if (t.isObject3D) { if (t.isMesh) fromMesh(t, out, tag); else t.traverse(c => { if (c.isMesh) fromMesh(c, out, tag); }); return out; }
    if (t.isSphere || (t.center && t.radius !== undefined && !t.type)) { const c = t.center; out.push(cap(c.x, c.y, c.z, c.x, c.y, c.z, t.radius, tag, t)); return out; }
    if (t.isBox3 || (t.min && t.max)) { const a = t.min, b = t.max; if (!(b.x >= a.x)) return out; out.push(box((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, (b.x - a.x) / 2, (b.y - a.y) / 2, (b.z - a.z) / 2, 0, tag, t)); return out; }
    if (t.start && t.end && t.radius !== undefined) { out.push(cap(t.start.x, t.start.y, t.start.z, t.end.x, t.end.y, t.end.z, t.radius, tag, t)); return out; }
    if (t.type) { const s = fromHint(t, null, tag); if (s) out.push(s); return out; }
    if (t.x !== undefined && t.z !== undefined && t.radius !== undefined) {      // a trunk: { x, z, radius, y?, height? }
      const y0 = t.y ?? (heightAt ? heightAt(t.x, t.z) - 0.5 : -INF);
      out.push(cyl(t.x, t.z, t.radius, y0, t.height != null ? y0 + t.height : INF, tag ?? t.species, t));
    }
    return out;
  }

  // ---- the hash ----------------------------------------------------------------------------------------------------------------------------------
  function insert(s) {
    const x0 = Math.floor(s.minX / cs), x1 = Math.floor(s.maxX / cs), z0 = Math.floor(s.minZ / cs), z1 = Math.floor(s.maxZ / cs);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 256 || !isFinite(x0 + x1 + z0 + z1)) { big.push(s); return; }
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) { const k = key(ix, iz); let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(s); }
  }
  function unhash(s) {
    const i = big.indexOf(s); if (i >= 0) { big.splice(i, 1); return; }
    const x0 = Math.floor(s.minX / cs), x1 = Math.floor(s.maxX / cs), z0 = Math.floor(s.minZ / cs), z1 = Math.floor(s.maxZ / cs);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) { const l = cells.get(key(ix, iz)); if (!l) continue; const j = l.indexOf(s); if (j >= 0) l.splice(j, 1); if (!l.length) cells.delete(key(ix, iz)); }
  }

  function add(thing, o = {}) {
    const handle = { shapes: [], dynamic: null, source: null };
    if (Array.isArray(thing)) { handle.children = thing.map(t => add(t, o)); return handle; }
    if (thing && (typeof thing === 'function' || typeof thing.collidersNear === 'function')) {
      handle.source = { fn: typeof thing === 'function' ? thing : (x, z, r) => thing.collidersNear(x, z, r), tag: o.tag, cache: [], next: 0 };
      sources.push(handle.source); return handle;
    }
    if (thing && Array.isArray(thing.colliders) && thing.object && thing.object.isObject3D) {      // a kit generator result
      thing.object.updateWorldMatrix(true, false);
      for (const h of thing.colliders) { const s = fromHint(h, thing.object.matrixWorld, o.tag); if (s) handle.shapes.push(s); }
    } else if (o.dynamic || o.body) { handle.dynamic = { thing, tag: o.tag, shapes: [], body: !!o.body }; dynamic.push(handle.dynamic); return handle; }
    else shapesOf(thing, handle.shapes, o.tag);
    for (const s of handle.shapes) insert(s);
    count += handle.shapes.length;
    return handle;
  }
  function remove(h) {
    if (!h) return;
    if (h.children) h.children.forEach(remove);
    for (const s of h.shapes) unhash(s); count -= h.shapes.length; h.shapes.length = 0;
    if (h.source) { const i = sources.indexOf(h.source); if (i >= 0) sources.splice(i, 1); h.source = null; }
    if (h.dynamic) { const i = dynamic.indexOf(h.dynamic); if (i >= 0) dynamic.splice(i, 1); h.dynamic = null; }
  }
  function clear() { cells.clear(); big.length = 0; dynamic.length = 0; sources.length = 0; count = 0; }
  function refresh() { for (const src of sources) src.cache.length = 0; }

  // ---- queries -----------------------------------------------------------------------------------------------------------------------------------
  const overlaps = (s, x0, x1, z0, z1) => s.maxX >= x0 && s.minX <= x1 && s.maxZ >= z0 && s.minZ <= z1;
  // every shape whose footprint box meets the rectangle [x0, x1] x [z0, z1] -> out (reused by callers)
  function gather(x0, x1, z0, z1, out) {
    out.length = 0; stamp++;
    const ix0 = Math.floor(x0 / cs), ix1 = Math.floor(x1 / cs), iz0 = Math.floor(z0 / cs), iz1 = Math.floor(z1 / cs);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const l = cells.get(key(ix, iz)); if (!l) continue;
      for (const s of l) if (s.mark !== stamp) { s.mark = stamp; if (overlaps(s, x0, x1, z0, z1)) out.push(s); }
    }
    for (const s of big) if (overlaps(s, x0, x1, z0, z1)) out.push(s);
    for (const d of dynamic) { d.shapes.length = 0; if (d.thing.active === false) continue; shapesOf(d.thing, d.shapes, d.tag); for (const s of d.shapes) { s.body = d.body; if (overlaps(s, x0, x1, z0, z1)) out.push(s); } }
    if (sources.length) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rq = Math.hypot(x1 - x0, z1 - z0) / 2;
      for (const src of sources) {
        let c = null;
        for (const e of src.cache) if (Math.hypot(cx - e.x, cz - e.z) + rq <= e.r) { c = e; break; }
        if (!c) {                                                                // fetch a wider circle once; the next queries nearby filter it
          const r = Math.max(rq * 2, rq + 24), items = src.fn(cx, cz, r) || [], shapes = [];
          for (const it of items) shapesOf(it, shapes, src.tag);
          c = { x: cx, z: cz, r, shapes };
          if (src.cache.length < 4) src.cache.push(c); else { src.cache[src.next] = c; src.next = (src.next + 1) % 4; }
        }
        for (const s of c.shapes) if (overlaps(s, x0, x1, z0, z1)) out.push(s);
      }
    }
    return out;
  }
  function near(x, z, r) { return gather(x - r, x + r, z - r, z + r, []).slice(); }

  // horizontal push (out.x, out.z = direction, returns distance) that takes a vertical capsule out of shape s, 0 when apart
  const push = { x: 0, z: 0 };
  function penetration(s, x, z, feet, r, height, step) {
    if (feet >= s.top - step || feet + height <= s.bottom) return 0;
    if (s.type === 'cylinder') {
      const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), min = r + s.r;
      if (d >= min) return 0;
      if (d > 1e-6) { push.x = dx / d; push.z = dz / d; } else { push.x = 1; push.z = 0; }
      return min - d;
    }
    if (s.type === 'box') {
      const dx = x - s.x, dz = z - s.z, lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c;
      const qx = Math.max(-s.hx, Math.min(s.hx, lx)), qz = Math.max(-s.hz, Math.min(s.hz, lz));
      let nx = lx - qx, nz = lz - qz, d = Math.hypot(nx, nz), pen;
      if (d > 1e-6) { if (d >= r) return 0; nx /= d; nz /= d; pen = r - d; }
      else {                                                                     // centre inside: leave by the nearest face
        const fx = s.hx - Math.abs(lx), fz = s.hz - Math.abs(lz);
        if (fx < fz) { nx = Math.sign(lx) || 1; nz = 0; pen = fx + r; } else { nx = 0; nz = Math.sign(lz) || 1; pen = fz + r; }
      }
      push.x = nx * s.c + nz * s.s; push.z = -nx * s.s + nz * s.c;              // back to world (rotation about Y)
      return pen;
    }
    // sphere / capsule: closest points between the body axis and the shape's segment
    segSeg(x, feet + Math.min(r, height / 2), z, x, feet + Math.max(height - r, height / 2), z, s.ax, s.ay, s.az, s.bx, s.by, s.bz);
    const dx = cp.px - cp.qx, dy = cp.py - cp.qy, dz = cp.pz - cp.qz, rr = r + s.r;
    if (dx * dx + dy * dy + dz * dz >= rr * rr) return 0;
    if (cp.qy + s.r <= feet + step) return 0;                                    // low enough to stand on
    const dh = Math.hypot(dx, dz);
    if (dh > 1e-6) { push.x = dx / dh; push.z = dz / dh; } else { push.x = 1; push.z = 0; }
    return Math.sqrt(Math.max(0, rr * rr - dy * dy)) - dh;
  }
  const cp = { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0 };
  function segSeg(p1x, p1y, p1z, q1x, q1y, q1z, p2x, p2y, p2z, q2x, q2y, q2z) {     // closest points of two segments (Ericson 5.1.9)
    const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z, d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z, rx_ = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
    const a = d1x * d1x + d1y * d1y + d1z * d1z, e = d2x * d2x + d2y * d2y + d2z * d2z, f = d2x * rx_ + d2y * ry + d2z * rz;
    let s = 0, t = 0;
    if (a <= 1e-9 && e <= 1e-9) { s = t = 0; }
    else if (a <= 1e-9) { t = clamp01(f / e); }
    else {
      const c = d1x * rx_ + d1y * ry + d1z * rz;
      if (e <= 1e-9) { s = clamp01(-c / a); }
      else {
        const b = d1x * d2x + d1y * d2y + d1z * d2z, den = a * e - b * b;
        s = den > 1e-9 ? clamp01((b * f - c * e) / den) : 0;
        t = (b * s + f) / e;
        if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
      }
    }
    cp.px = p1x + d1x * s; cp.py = p1y + d1y * s; cp.pz = p1z + d1z * s; cp.qx = p2x + d2x * t; cp.qy = p2y + d2y * t; cp.qz = p2z + d2z * t;
  }
  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

  const list = [], res = { hit: false, count: 0, normal: new THREE.Vector3(), depth: 0, collider: null };
  function resolveCircle(pos, radius, height = 1.8, o = {}) {
    const step = o.step ?? 0.35, iters = o.iterations ?? 8, vel = o.velocity, filter = o.filter, self = o.self;
    res.hit = false; res.count = 0; res.depth = 0; res.collider = null; res.normal.set(0, 0, 0);
    gather(pos.x - radius - 0.05, pos.x + radius + 0.05, pos.z - radius - 0.05, pos.z + radius + 0.05, list);
    if (!list.length) return res;
    for (let it = 0; it < iters; it++) {
      let moved = false;
      for (const s of list) {
        if ((self && s.data === self) || (filter && !filter(s))) continue;
        const pen = penetration(s, pos.x, pos.z, pos.y, radius, height, s.body ? 0 : step); // a body is never stepped onto
        if (pen <= 1e-5) continue;
        pos.x += push.x * pen; pos.z += push.z * pen; moved = true;
        res.hit = true; res.count++; res.collider = s; res.normal.x += push.x; res.normal.z += push.z; if (pen > res.depth) res.depth = pen;
        if (vel) { const vn = vel.x * push.x + vel.z * push.z; if (vn < 0) { vel.x -= push.x * vn; vel.z -= push.z * vn; } }
      }
      if (!moved) break;
    }
    if (res.hit) { const l = Math.hypot(res.normal.x, res.normal.z); if (l > 1e-6) res.normal.multiplyScalar(1 / l); }
    return res;
  }

  // move a standing body by (dx, dz) without passing into anything: the move is cut into pieces no longer than half its radius, each one resolved
  const mres = { hit: false, count: 0, normal: new THREE.Vector3(), depth: 0, collider: null };
  function move(pos, dx, dz, radius, height = 1.8, o = {}) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / Math.max(0.02, radius * 0.5)));
    mres.hit = false; mres.count = 0; mres.depth = 0; mres.collider = null; mres.normal.set(0, 0, 0);
    for (let i = 0; i < n; i++) {
      pos.x += dx / n; pos.z += dz / n;
      const r = resolveCircle(pos, radius, height, o);
      if (r.hit) { mres.hit = true; mres.count += r.count; mres.collider = r.collider; mres.normal.add(r.normal); if (r.depth > mres.depth) mres.depth = r.depth; }
    }
    if (mres.hit) { const l = Math.hypot(mres.normal.x, mres.normal.z); if (l > 1e-6) mres.normal.multiplyScalar(1 / l); }
    return mres;
  }

  function groundAt(x, z, feet, step = 0.35) {
    let g = -INF;
    gather(x, x, z, z, list);
    for (const s of list) {
      if (s.body || !(s.top <= feet + step) || s.top <= g) continue;
      if (s.type === 'cylinder') { if (Math.hypot(x - s.x, z - s.z) < s.r) g = s.top; }
      else if (s.type === 'box') { const dx = x - s.x, dz = z - s.z, lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c; if (Math.abs(lx) < s.hx && Math.abs(lz) < s.hz) g = s.top; }
      else {
        segSeg(x, s.top + 1, z, x, s.bottom - 1, z, s.ax, s.ay, s.az, s.bx, s.by, s.bz);
        const dh2 = (cp.px - cp.qx) ** 2 + (cp.pz - cp.qz) ** 2;
        if (dh2 < s.r * s.r * 0.8) { const top = cp.qy + Math.sqrt(s.r * s.r - dh2); if (top <= feet + step && top > g) g = top; }
      }
    }
    return g;
  }

  // ---- rays --------------------------------------------------------------------------------------------------------------------------------------
  const hit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), collider: null, ground: false };
  const rn = new THREE.Vector3();
  // distance along the ray to shape s grown by rad (rn = the normal there); INF when missed or when the ray starts inside
  function rayShape(s, ox, oy, oz, dx, dy, dz, max, rad) {
    if (s.type === 'cylinder') {
      const R = s.r + rad, y0 = s.y0 - rad, y1 = s.y1 + rad, fx = ox - s.x, fz = oz - s.z;
      const inside = fx * fx + fz * fz < R * R;
      if (inside && oy > y0 && oy < y1) return INF;
      let best = INF;
      const a = dx * dx + dz * dz;
      if (a > 1e-12 && !inside) {
        const b = fx * dx + fz * dz, c = fx * fx + fz * fz - R * R, h = b * b - a * c;
        if (h >= 0) { const t = (-b - Math.sqrt(h)) / a, y = oy + dy * t; if (t >= 0 && t <= max && y >= y0 && y <= y1) { best = t; rn.set((fx + dx * t) / R, 0, (fz + dz * t) / R); } }
      }
      if (Math.abs(dy) > 1e-9) for (const py of [y0, y1]) {                    // the flat ends
        if (!isFinite(py)) continue;
        const t = (py - oy) / dy; if (t < 0 || t >= best || t > max) continue;
        const hx = fx + dx * t, hz = fz + dz * t; if (hx * hx + hz * hz <= R * R) { best = t; rn.set(0, py === y0 ? -1 : 1, 0); }
      }
      return best;
    }
    if (s.type === 'box') {
      const fx = ox - s.x, fz = oz - s.z, lox = fx * s.c - fz * s.s, loz = fx * s.s + fz * s.c, loy = oy - s.y;
      const ldx = dx * s.c - dz * s.s, ldz = dx * s.s + dz * s.c;
      const hx = s.hx + rad, hy = s.hy + rad, hz = s.hz + rad;
      if (Math.abs(lox) < hx && Math.abs(loy) < hy && Math.abs(loz) < hz) return INF;
      let t0 = 0, t1 = max, axis = -1, sign = 0;
      const o3 = [lox, loy, loz], d3 = [ldx, dy, ldz], h3 = [hx, hy, hz];
      for (let i = 0; i < 3; i++) {
        if (Math.abs(d3[i]) < 1e-12) { if (Math.abs(o3[i]) > h3[i]) return INF; continue; }
        let a = (-h3[i] - o3[i]) / d3[i], b = (h3[i] - o3[i]) / d3[i], sg = -1;
        if (a > b) { const tt = a; a = b; b = tt; sg = 1; }
        if (a > t0) { t0 = a; axis = i; sign = sg; }
        if (b < t1) t1 = b;
        if (t0 > t1) return INF;
      }
      if (axis < 0) return INF;
      const ln = [0, 0, 0]; ln[axis] = sign;
      rn.set(ln[0] * s.c + ln[2] * s.s, ln[1], -ln[0] * s.s + ln[2] * s.c);
      return t0;
    }
    // sphere / capsule (grown by rad)
    const R = s.r + rad;
    const bax = s.bx - s.ax, bay = s.by - s.ay, baz = s.bz - s.az, oax = ox - s.ax, oay = oy - s.ay, oaz = oz - s.az;
    const baba = bax * bax + bay * bay + baz * baz;
    { const tt = baba > 1e-12 ? clamp01((oax * bax + oay * bay + oaz * baz) / baba) : 0, qx = oax - bax * tt, qy = oay - bay * tt, qz = oaz - baz * tt; if (qx * qx + qy * qy + qz * qz < R * R) return INF; }
    let t = INF;
    if (baba > 1e-12) {
      const bard = bax * dx + bay * dy + baz * dz, baoa = bax * oax + bay * oay + baz * oaz, rdoa = dx * oax + dy * oay + dz * oaz, oaoa = oax * oax + oay * oay + oaz * oaz;
      const a = baba - bard * bard, b = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - R * R * baba;
      if (Math.abs(a) > 1e-12) { const h = b * b - a * c; if (h >= 0) { const tc = (-b - Math.sqrt(h)) / a, y = baoa + tc * bard; if (tc >= 0 && y > 0 && y < baba) t = tc; } }
    }
    if (t === INF) for (const e of [0, 1]) {                                     // the round ends (the whole of a sphere)
      const cx = e ? s.bx : s.ax, cy = e ? s.by : s.ay, cz = e ? s.bz : s.az, px = ox - cx, py = oy - cy, pz = oz - cz;
      const b = px * dx + py * dy + pz * dz, c = px * px + py * py + pz * pz - R * R, h = b * b - c;
      if (h >= 0) { const tc = -b - Math.sqrt(h); if (tc >= 0 && tc < t) t = tc; }
    }
    if (t > max) return INF;
    const hx = ox + dx * t - s.ax, hy = oy + dy * t - s.ay, hz = oz + dz * t - s.az, tt = baba > 1e-12 ? clamp01((hx * bax + hy * bay + hz * baz) / baba) : 0;
    rn.set(hx - bax * tt, hy - bay * tt, hz - baz * tt).normalize();
    return t;
  }
  function raycast(origin, dir, max = 100, o = {}) {
    const rad = o.radius || 0, filter = o.filter, useGround = (o.ground ?? true) && heightAt;
    const l = Math.hypot(dir.x, dir.y, dir.z) || 1, dx = dir.x / l, dy = dir.y / l, dz = dir.z / l, ox = origin.x, oy = origin.y, oz = origin.z;
    const ex = ox + dx * max, ez = oz + dz * max;
    gather(Math.min(ox, ex) - rad, Math.max(ox, ex) + rad, Math.min(oz, ez) - rad, Math.max(oz, ez) + rad, list);
    let best = max, found = null; const n = _v2;
    for (const s of list) {
      if ((s.body && !o.bodies) || (filter && !filter(s))) continue;
      const t = rayShape(s, ox, oy, oz, dx, dy, dz, best, rad);
      if (t !== INF && (t < best || !found)) { best = t; found = s; n.copy(rn); }
    }
    let ground = false;
    if (useGround) {                                                             // march the terrain, then refine by halving
      const above = t => oy + dy * t - (heightAt(ox + dx * t, oz + dz * t) + rad);
      if (above(0) > 0) {
        const stepL = Math.max(0.25, Math.min(2, best / 24)); let a = 0;
        for (let t = stepL; t <= best + 1e-6; t += stepL) {
          if (above(Math.min(t, best)) <= 0) { let b = Math.min(t, best); for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (above(m) > 0) a = m; else b = m; } best = a; ground = true; found = null; break; }
          a = t;
        }
      }
    }
    if (!found && !ground) return null;
    hit.distance = best; hit.point.set(ox + dx * best, oy + dy * best, oz + dz * best); hit.collider = found; hit.ground = ground;
    if (ground) { const e = 0.4, x = hit.point.x, z = hit.point.z; hit.normal.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize(); }
    else hit.normal.copy(n);
    return hit;
  }

  function stats() { let c = 0; for (const s of sources) c += s.cache.reduce((a, e) => a + e.shapes.length, 0); return { shapes: count, cells: cells.size, big: big.length, dynamic: dynamic.length, sources: sources.length, cachedSourceShapes: c }; }

  return { add, remove, clear, near, resolveCircle, move, raycast, groundAt, refresh, stats, heightAt };
}
