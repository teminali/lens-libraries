/**
 * lens-graphics/physics.js: Rapier physics for games, with character controllers, for three.js r160 and later.
 *
 * One call gives a Rapier world on a fixed step with smooth interpolation, colliders made from three meshes (box, sphere, capsule, cylinder, convex hull, triangle
 * mesh, or a heightfield from a terrain's heightAt), ray / shape casts and overlap queries, trigger volumes with enter and exit callbacks, moving and spinning platforms
 * that carry whatever stands on them, one-way platforms, wind / force volumes, and four character controllers on Rapier's KinematicCharacterController:
 * 'fps' (walk, sprint with stamina, crouch that will not stand up under a low ceiling, jump, slides along walls, steps up stairs, slope limit), 'platformer3d' (variable
 * jump, coyote time, jump buffer, double / triple jump, wall slide + wall jump, ground pound, momentum), 'twinstick' (top-down move, aim at a ground reticle from the
 * pointer or the right stick, dash) and 'grapple' (fps movement plus a hook: rope swing, reel in, thrust).
 * Rapier is not bundled: the page's import map must name it, e.g. "@dimforge/rapier3d-compat": "https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.14.0/rapier.es.js".
 *
 *   import { createPhysics } from 'lens-graphics/physics.js';
 *   const physics = await createPhysics({ scene });                       // gravity -9.81, 60 Hz
 *   physics.add(groundMesh);                                              // fixed collider shaped like the mesh ('auto')
 *   physics.add(crateMesh, { type: 'dynamic', shape: 'box' });            // the mesh now follows its body
 *   physics.platform(liftMesh, { to: [0, 6, 0], speed: 2 });              // a lift; physics.trigger({ position, size, onEnter: e => openDoor() })
 *   const player = physics.character({ preset: 'fps', position: [0, 0, 5], camera, input, dom: renderer.domElement });
 *   // every frame:
 *   physics.step(dt);                                                     // fixed steps + interpolation; the fps camera sits at the player's eyes
 *   // (inside a game.js update: physics.step(dt) there, and physics.interpolate(alpha) in render for smooth drawing)
 *
 * createPhysics({ gravity: [0,-9.81,0], scene (for debug lines, rope, reticle and default character bodies), fixedStep: 1/60, maxSteps: 5, debug: false, RAPIER,
 *   contactFrequency: 120 (contact stiffness in Hz; Rapier's 30 lets bodies rest visibly inside walls and stacks) })
 *   -> physics { RAPIER, world, alpha, time, debug (set true to draw every collider), step(dt), interpolate(alpha), add(object, opts) -> entry,
 *      addHeightfield(heightAt, { size: 200, segments: 128, center: [0,0], friction }) -> entry, remove(entry), entryOf(collider),
 *      raycast(origin, dir, maxDist = 1000, { exclude, filter(entry) }) -> { point, normal, distance, entry, object, collider } | null,
 *      shapeCast(shape, from, dir, maxDist, opts) -> { distance, position (shape centre at impact), normal, entry, object } | null,
 *      overlap(shape, position, opts) -> [entry]     (shape: { ball: r } | { box: [hx,hy,hz] } | { capsule: [halfHeight, r] })
 *      trigger({ position, size: [2,2,2] | radius, onEnter(entry), onExit(entry), once: false, filter(entry) }) -> { inside: Set, remove() }  (entry.controller is set
 *        when a character walks in),
 *      platform(object, { to | path: [[x,y,z],...], speed: 2, wait: 0.6, loop: false (ping-pong), spin: 0 rad/s about Y, oneWay, shape }) -> entry,
 *      volume({ position, size | radius, force: [0,12,0] (m/s² on characters and dynamic bodies), wind: null ([x,y,z] air speed: drags things toward it) }) -> { remove() },
 *      character(opts) -> controller, dispose() }
 * add(object, { type: 'fixed' | 'dynamic' | 'kinematic', shape: 'auto' | 'box' | 'sphere' | 'capsule' | 'cylinder' | 'hull' | 'trimesh', friction: 0.7, restitution: 0,
 *   density: 1, oneWay: false (characters pass up through it and land on top), sensor: false, ccd: true for dynamic bodies (false: may tunnel when fast), userData }) -> entry { body, colliders, object, type, remove() }.
 *   A Group gets one collider per child mesh. Meshes must sit in world space (parent = scene) when dynamic. 'auto' reads the geometry type; trimesh only for fixed.
 * character({ preset: 'fps' | 'platformer3d' | 'twinstick' | 'grapple', position: [0,0,0] (feet), radius: 0.35, height: 1.8, crouchHeight: 1.0, stepHeight: 0.4,
 *   maxSlope: 46 (degrees), input (game.js createInput: actions left right up down + 'leap' Space/pad A, 'sprint' Shift, 'crouch' C/Ctrl, 'hook' Mouse2/Q,
 *   'reel' E, 'boost' F, bound for you when missing; game.js 'jump' is also W so it is not used), camera (fps / grapple: placed at the eyes; platformer3d / twinstick:
 *   moves are relative to its view; twinstick: follows overhead unless follow: false), dom (pointer lock + mouse look, twinstick pointer aim), sensitivity: 0.0022,
 *   object (a mesh to move with it; platformer3d / twinstick get a default capsule figure), and per preset tuning (defaults in PRESET_DEFAULTS:
 *   walkSpeed sprintSpeed crouchSpeed jumpHeight stamina ... airJumps (1 = double, 2 = triple) wallJump coyote buffer poundSpeed ... dashSpeed ... range reelSpeed thrust fuel) })
 *   -> controller { position (interpolated feet, eased up steps), feet (simulated), velocity, speed, grounded, touchingWall, crouched, yaw, pitch, heading, stamina, fuel,
 *      hooked, anchor, rope, aimPoint, aimDir, state ('idle' 'walk' 'sprint' 'run' 'crouch' 'air' 'wallslide' 'pound' 'dash' 'swing'), impact (0..1 on hard landings), entry,
 *      set({ move: {x, y} (x right, y forward), look: {x, y} (radians this step), jump, sprint, crouch, hook, reel, boost, aim: Vector3 }) (plain values, or with input),
 *      lookDir(out) (unit view vector), teleport(feet), push(v) (add velocity), dropThrough() (fall through a one-way ledge), on('jump' | 'land' | 'walljump' | 'pound' | 'hook' | 'unhook', fn), dispose() }
 */
import * as THREE from 'three';

let RAPIER_READY = null;
const p3 = (a, d) => v3(Array.isArray(a) && a.length === 2 ? [a[0], 0, a[1]] : a, d); // a position: [x, z] is on y 0 there
const v3 = (a, d = [0, 0, 0]) => (a == null ? new THREE.Vector3(...d) : a.isVector3 ? a.clone() : new THREE.Vector3(a[0] ?? a.x, a[1] ?? a.y, a[2] ?? a.z));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

export const PRESET_DEFAULTS = {
  fps: { walkSpeed: 4.6, sprintSpeed: 7.6, crouchSpeed: 2.2, jumpHeight: 1.15, groundAccel: 14, airAccel: 2.5, stamina: 100, staminaDrain: 22, staminaRegen: 16, coyote: 0.1, buffer: 0.12 },
  platformer3d: { walkSpeed: 7, sprintSpeed: 10.5, jumpHeight: 2.6, groundAccel: 45, groundDecel: 38, airAccel: 22, airDecel: 6, fallGravity: 1.7, jumpCut: 0.45, coyote: 0.12,
    buffer: 0.14, airJumps: 1, wallJump: true, wallSlide: 2.5, wallPush: 7, poundSpeed: 26, poundHang: 0.16, turnRate: 14 },
  twinstick: { walkSpeed: 6.5, groundAccel: 50, groundDecel: 40, airAccel: 12, airDecel: 4, dashSpeed: 20, dashTime: 0.16, dashCooldown: 0.6, aimHeight: 1.0, follow: true,
    followOffset: [0, 15, 10], jumpHeight: 0 },
  grapple: { walkSpeed: 5, sprintSpeed: 8, crouchSpeed: 2.4, jumpHeight: 1.2, groundAccel: 14, airAccel: 3, stamina: 100, staminaDrain: 22, staminaRegen: 16, coyote: 0.1,
    buffer: 0.12, range: 45, reelSpeed: 9, minRope: 2, swingControl: 6, thrust: 14, boostImpulse: 7, fuel: 100, fuelDrain: 35, fuelRegen: 20 },
};
const CTRL_BINDINGS = { leap: ['Space', 'PadA'], sprint: ['ShiftLeft', 'ShiftRight', 'PadL3'], crouch: ['KeyC', 'ControlLeft', 'PadB'], hook: ['Mouse2', 'KeyQ', 'PadL'],
  reel: ['KeyE', 'PadY'], boost: ['KeyF', 'PadR'] };

export async function createPhysics(opts = {}) {
  const o = { gravity: [0, -9.81, 0], fixedStep: 1 / 60, maxSteps: 5, debug: false, contactFrequency: 120, ...opts };
  let R = o.RAPIER;
  if (!R) { const m = await import('@dimforge/rapier3d-compat'); R = m.default || m; }
  if (!RAPIER_READY) RAPIER_READY = R.init();
  await RAPIER_READY;
  const g = v3(o.gravity);
  const world = new R.World({ x: g.x, y: g.y, z: g.z });
  world.timestep = o.fixedStep;
  // stiff contacts: Rapier's soft default (30) let a CCD-stopped ball rest 2.9 cm in a wall and a 6-box stack sink 1.6 cm; 120 keeps both under 1 cm, stacks still sleep
  try { world.integrationParameters.contact_natural_frequency = o.contactFrequency; } catch (_) {}
  const scene = o.scene || null;
  const entries = new Map();                       // collider handle -> entry
  const moving = [], platforms = [], triggers = [], volumes = [], controllers = [];
  const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  const IDQ = { x: 0, y: 0, z: 0, w: 1 };
  let acc = 0, debugLines = null, dirty = true;
  const fresh = () => { if (dirty) { world.propagateModifiedBodyPositionsToColliders(); world.updateSceneQueries(); dirty = false; } }; // new colliders join the query tree before anyone asks
  const P = { RAPIER: R, world, scene, gravity: g, alpha: 0, time: 0, fixedStep: o.fixedStep, debug: o.debug, entries, controllers, _vols: volumes };

  // ---- colliders from meshes ----------------------------------------------------------------------------------------------------------------
  const _t = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _b = new THREE.Box3(), _c = new THREE.Vector3(), _h = new THREE.Vector3();
  function shapeDesc(geo, rel, shape, type) {
    if (shape === 'auto') shape = { SphereGeometry: 'sphere', IcosahedronGeometry: 'sphere', CapsuleGeometry: 'capsule', BoxGeometry: 'box', CylinderGeometry: 'cylinder' }[geo.type]
      || (type === 'fixed' ? 'trimesh' : 'hull');
    rel.decompose(_t, _q, _s);
    if (!geo.boundingBox) geo.computeBoundingBox();
    _b.copy(geo.boundingBox); _b.getCenter(_c).multiply(_s).applyQuaternion(_q).add(_t); _b.getSize(_h).multiply(_s).multiplyScalar(0.5); _h.set(Math.abs(_h.x), Math.abs(_h.y), Math.abs(_h.z));
    let d;
    if (shape === 'hull' || shape === 'trimesh') {
      const p = geo.attributes.position, pts = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { _c.fromBufferAttribute(p, i).applyMatrix4(rel); pts[i * 3] = _c.x; pts[i * 3 + 1] = _c.y; pts[i * 3 + 2] = _c.z; }
      if (shape === 'hull') d = R.ColliderDesc.convexHull(pts);
      else { const idx = geo.index ? new Uint32Array(geo.index.array) : Uint32Array.from({ length: p.count }, (_, i) => i); d = R.ColliderDesc.trimesh(pts, idx); }
      return d;
    }
    if (shape === 'sphere') d = R.ColliderDesc.ball(Math.max(_h.x, _h.y, _h.z));
    else if (shape === 'capsule') { const r = Math.max(_h.x, _h.z); d = R.ColliderDesc.capsule(Math.max(0.01, _h.y - r), r); }
    else if (shape === 'cylinder') d = R.ColliderDesc.cylinder(_h.y, Math.max(_h.x, _h.z));
    else d = R.ColliderDesc.cuboid(Math.max(_h.x, 0.005), Math.max(_h.y, 0.005), Math.max(_h.z, 0.005));
    return d.setTranslation(_c.x, _c.y, _c.z).setRotation(_q);
  }
  function makeEntry(body, object, type, a) {
    const p = body.translation(), q = body.rotation();
    const e = { body, colliders: [], object, type, userData: a.userData ?? object?.userData, oneWay: !!a.oneWay, top: 0,
      p0: new THREE.Vector3(p.x, p.y, p.z), p1: new THREE.Vector3(p.x, p.y, p.z), q0: new THREE.Quaternion(q.x, q.y, q.z, q.w), q1: new THREE.Quaternion(q.x, q.y, q.z, q.w),
      remove: () => P.remove(e) };
    return e;
  }
  function attach(e, desc, a) {
    desc.setFriction(a.friction ?? 0.7).setRestitution(a.restitution ?? 0).setDensity(a.density ?? 1);
    if (a.sensor) desc.setSensor(true);
    const c = world.createCollider(desc, e.body); e.colliders.push(c); entries.set(c.handle, e); dirty = true; return c;
  }
  P.add = (object, a = {}) => {
    const type = a.type || 'fixed';
    object.updateWorldMatrix(true, true);
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(); object.matrixWorld.decompose(pos, quat, new THREE.Vector3());
    const bd = type === 'dynamic' ? R.RigidBodyDesc.dynamic() : type === 'kinematic' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
    bd.setTranslation(pos.x, pos.y, pos.z).setRotation(quat);
    if (type === 'dynamic' && a.ccd !== false) bd.setCcdEnabled(true); // fast bodies (bullets, thrown balls) never pass through thin walls; ccd: false opts out
    const e = makeEntry(world.createRigidBody(bd), object, type, a);
    const inv = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1)).invert();
    let top = -Infinity;
    object.traverse((m) => {
      if (!m.isMesh) return;
      const d = shapeDesc(m.geometry, _m.multiplyMatrices(inv, m.matrixWorld), a.shape || 'auto', type);
      if (d) attach(e, d, a);
      _b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld); top = Math.max(top, _b.max.y);
    });
    e.top = top - pos.y;
    if (type !== 'fixed') moving.push(e);
    return e;
  };
  P.addHeightfield = (heightAt, a = {}) => {
    const n = a.segments ?? 128, size = a.size ?? 200, [cx, cz] = a.center ?? [0, 0], h = new Float32Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) h[j * (n + 1) + i] = heightAt(cx - size / 2 + j * size / n, cz - size / 2 + i * size / n); // column-major: rows along z, columns along x
    const e = makeEntry(world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(cx, 0, cz)), null, 'fixed', a);
    attach(e, R.ColliderDesc.heightfield(n, n, h, { x: size, y: 1, z: size }), a);
    return e;
  };
  P.remove = (e) => {
    if (!e || !e.body) return;
    for (const c of e.colliders) entries.delete(c.handle);
    world.removeRigidBody(e.body); e.body = null; dirty = true;
    for (const list of [moving, platforms]) { const i = list.indexOf(e); if (i >= 0) list.splice(i, 1); }
  };
  P.entryOf = (collider) => (collider ? entries.get(collider.handle) : null);

  // ---- queries --------------------------------------------------------------------------------------------------------------------------------
  const exclusion = (q = {}) => {
    const ex = q.exclude ? (q.exclude.colliders ? q.exclude : entries.get(q.exclude.handle)) : null;
    return q.filter || ex ? (c) => { const e = entries.get(c.handle); return e !== ex && (!q.filter || q.filter(e, c)); } : undefined;
  };
  P.raycast = (origin, dir, maxDist = 1000, q = {}) => {
    fresh();
    ray.origin.x = origin.x; ray.origin.y = origin.y; ray.origin.z = origin.z;
    const l = Math.hypot(dir.x, dir.y, dir.z) || 1; ray.dir.x = dir.x / l; ray.dir.y = dir.y / l; ray.dir.z = dir.z / l;
    const hit = world.castRayAndGetNormal(ray, maxDist, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, exclusion(q));
    if (!hit) return null;
    const e = entries.get(hit.collider.handle), t = hit.timeOfImpact;
    return { distance: t, point: new THREE.Vector3(origin.x + ray.dir.x * t, origin.y + ray.dir.y * t, origin.z + ray.dir.z * t),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), collider: hit.collider, entry: e, object: e?.object ?? null };
  };
  const toShape = (s) => (s.ball != null ? new R.Ball(s.ball) : s.box ? new R.Cuboid(...s.box) : s.capsule ? new R.Capsule(...s.capsule) : s instanceof R.Shape ? s : new R.Ball(0.5));
  P.shapeCast = (shape, from, dir, maxDist = 100, q = {}) => {
    fresh();
    const l = Math.hypot(dir.x, dir.y, dir.z) || 1, d = { x: dir.x / l, y: dir.y / l, z: dir.z / l };
    const hit = world.castShape(from, q.rotation || IDQ, d, toShape(shape), 0, maxDist, true, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, exclusion(q));
    if (!hit) return null;
    const e = entries.get(hit.collider.handle), t = hit.time_of_impact;
    return { distance: t, position: new THREE.Vector3(from.x + d.x * t, from.y + d.y * t, from.z + d.z * t), normal: new THREE.Vector3(hit.normal1.x, hit.normal1.y, hit.normal1.z),
      collider: hit.collider, entry: e, object: e?.object ?? null };
  };
  P.overlap = (shape, position, q = {}) => {
    fresh();
    const out = new Set(), f = exclusion(q);
    world.intersectionsWithShape(position, q.rotation || IDQ, toShape(shape), (c) => { const e = entries.get(c.handle); if (e) out.add(e); return true; },
      q.sensors ? undefined : R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, f);
    return [...out];
  };

  // ---- triggers, force volumes, platforms ---------------------------------------------------------------------------------------------------
  P.trigger = (a = {}) => {
    const t = { position: p3(a.position), shape: a.radius ? { ball: a.radius } : { box: (a.size || [2, 2, 2]).map((s) => s / 2) }, inside: new Set(), now: new Set(), a, done: false };
    t.rs = toShape(t.shape);
    t.remove = () => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); };
    triggers.push(t); return t;
  };
  function runTriggers() {
    for (const t of triggers) {
      if (t.done) continue;
      t.now.clear();
      world.intersectionsWithShape(t.position, IDQ, t.rs, (c) => { const e = entries.get(c.handle); if (e && (!t.a.filter || t.a.filter(e))) t.now.add(e); return true; });
      for (const e of t.now) if (!t.inside.has(e)) { t.inside.add(e); t.a.onEnter?.(e, t); if (t.a.once) t.done = true; }
      for (const e of t.inside) if (!t.now.has(e)) { t.inside.delete(e); t.a.onExit?.(e, t); }
    }
  }
  P.volume = (a = {}) => {
    const half = a.radius ? null : v3((a.size || [4, 4, 4]).map((s) => s / 2));
    const vol = { center: p3(a.position), half, radius: a.radius || 0, force: v3(a.force ?? (a.wind ? [0, 0, 0] : [0, 12, 0])), wind: a.wind ? v3(a.wind) : null, drag: a.drag ?? 2 };
    vol.contains = (p) => (vol.half ? Math.abs(p.x - vol.center.x) <= vol.half.x && Math.abs(p.y - vol.center.y) <= vol.half.y && Math.abs(p.z - vol.center.z) <= vol.half.z
      : p.distanceTo(vol.center) <= vol.radius);
    vol.accel = (vel, out) => { out.copy(vol.force); if (vol.wind) out.addScaledVector(_w.subVectors(vol.wind, vel), vol.drag); return out; };
    vol.remove = () => { const i = volumes.indexOf(vol); if (i >= 0) volumes.splice(i, 1); };
    volumes.push(vol); return vol;
  };
  const _w = new THREE.Vector3(), _a = new THREE.Vector3(), _bp = new THREE.Vector3(), _bv = new THREE.Vector3();
  function runVolumes(dt) {
    if (!volumes.length) return;
    for (const e of moving) {
      if (e.type !== 'dynamic' || !e.body) continue;
      const t = e.body.translation(); _bp.set(t.x, t.y, t.z);
      for (const vol of volumes) if (vol.contains(_bp)) {
        const lv = e.body.linvel(); vol.accel(_bv.set(lv.x, lv.y, lv.z), _a).multiplyScalar(e.body.mass() * dt);
        e.body.applyImpulse({ x: _a.x, y: _a.y, z: _a.z }, true);
      }
    }
  }
  P.platform = (object, a = {}) => {
    const e = P.add(object, { ...a, type: 'kinematic' });
    const start = e.p1.clone();
    const pts = (a.path || [start, a.to || start]).map((p) => p3(p));
    let L = 0; const seg = []; for (let i = 1; i < pts.length + (a.loop ? 1 : 0); i++) { const l = pts[i % pts.length].distanceTo(pts[i - 1]); seg.push(l); L += l; }
    e.platform = { pts, seg, L, s: 0, dir: 1, wait: 0, speed: a.speed ?? 2, pause: a.wait ?? 0.6, loop: !!a.loop, spin: a.spin ?? 0, center: start.clone(), dp: new THREE.Vector3(),
      dq: new THREE.Quaternion(), angle: 0, next: new THREE.Vector3(), prevCenter: start.clone() };
    platforms.push(e); return e;
  };
  const _up = new THREE.Vector3(0, 1, 0);
  function movePlatforms(dt) {
    for (const e of platforms) {
      const m = e.platform;
      if (m.L > 0) {
        if (m.wait > 0) m.wait -= dt;
        else {
          m.s += m.dir * m.speed * dt;
          if (m.loop) m.s = ((m.s % m.L) + m.L) % m.L;
          else if (m.s >= m.L) { m.s = m.L; m.dir = -1; m.wait = m.pause; } else if (m.s <= 0) { m.s = 0; m.dir = 1; m.wait = m.pause; }
        }
        let s = m.s, i = 0; while (i < m.seg.length - 1 && s > m.seg[i]) { s -= m.seg[i]; i++; }
        m.next.lerpVectors(m.pts[i], m.pts[(i + 1) % m.pts.length], m.seg[i] ? clamp(s / m.seg[i], 0, 1) : 0);
      } else m.next.copy(m.center);
      m.dp.subVectors(m.next, m.center);
      m.dq.setFromAxisAngle(_up, m.spin * dt); m.angle = m.spin * dt;
      m.prevCenter.copy(m.center); m.center.copy(m.next);
      // dynamic bodies resting on top ride along too
      world.contactPairsWith(e.colliders[0], (other) => {
        const b = other.parent(); if (!b || !b.isDynamic()) return;
        const t = b.translation(); if (t.y < m.prevCenter.y + e.top - 0.05) return;
        _bp.set(t.x, t.y, t.z).sub(m.prevCenter).applyQuaternion(m.dq).add(m.center); b.setTranslation({ x: _bp.x, y: _bp.y, z: _bp.z }, true);
        if (m.spin) { const r = b.rotation(); _q.set(r.x, r.y, r.z, r.w).premultiply(m.dq); b.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true); }
      });
      e.body.setTranslation({ x: m.next.x, y: m.next.y, z: m.next.z }, true);
      if (m.spin) { const r = e.body.rotation(); _q.set(r.x, r.y, r.z, r.w).premultiply(m.dq); e.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true); }
    }
  }

  // ---- stepping and interpolation ---------------------------------------------------------------------------------------------------------
  function substep(dt) {
    movePlatforms(dt);                                                       // platforms teleport (no velocity, so the KCC's approximate platform friction stays out)
    runVolumes(dt);
    if (platforms.length) dirty = true;
    fresh();
    for (const c of controllers) c._step(dt);                                // characters ride their platform by its exact move, then walk
    world.step();
    runTriggers();
    for (const e of moving) {
      if (!e.body) continue;
      const p = e.body.translation(), q = e.body.rotation();
      e.p0.copy(e.p1); e.q0.copy(e.q1); e.p1.set(p.x, p.y, p.z); e.q1.set(q.x, q.y, q.z, q.w);
    }
    P.time += dt;
  }
  P.step = (dt) => {
    acc += Math.min(dt, 0.25);
    let n = 0;
    while (acc >= o.fixedStep - 1e-9 && n < o.maxSteps) { substep(o.fixedStep); acc -= o.fixedStep; n++; }
    if (n === o.maxSteps) acc = 0;
    P.interpolate(clamp(acc / o.fixedStep, 0, 1));
  };
  P.interpolate = (alpha) => {
    P.alpha = alpha;
    for (const e of moving) if (e.object && e.body) { e.object.position.lerpVectors(e.p0, e.p1, alpha); e.object.quaternion.slerpQuaternions(e.q0, e.q1, alpha); }
    for (const c of controllers) c._sync(alpha);
    if (P.debug && scene) {
      const { vertices, colors } = world.debugRender();
      if (!debugLines) { debugLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true })); debugLines.renderOrder = 999; debugLines.frustumCulled = false; scene.add(debugLines); }
      debugLines.geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
      debugLines.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
      debugLines.visible = true;
    } else if (debugLines) debugLines.visible = false;
  };
  P.character = (a) => { dirty = true; return createController(P, a); };
  P.dispose = () => {
    for (const c of [...controllers]) c.dispose();
    if (debugLines) { scene.remove(debugLines); debugLines.geometry.dispose(); debugLines.material.dispose(); }
    world.free();
  };
  return P;
}

// ---- character controllers ----------------------------------------------------------------------------------------------------------------------
function createController(P, opts = {}) {
  const R = P.RAPIER, world = P.world, preset = opts.preset || 'fps';
  if (!PRESET_DEFAULTS[preset]) throw new Error(`physics.character: unknown preset "${preset}" (${Object.keys(PRESET_DEFAULTS).join(', ')})`);
  const o = { radius: 0.35, height: 1.8, crouchHeight: 1.0, stepHeight: 0.4, maxSlope: 46, sensitivity: 0.0022, ...PRESET_DEFAULTS[preset], ...opts };
  const g = -P.gravity.y || 9.81, rad = o.radius;
  const halfOf = (h) => Math.max(0.01, h / 2 - rad);
  const feet = p3(opts.position), prev = feet.clone();
  feet.y += 0.03; prev.y += 0.03;                                     // start clear of the floor: the KCC cannot see a surface it already touches
  const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(feet.x, feet.y + o.height / 2, feet.z));
  const col = world.createCollider(R.ColliderDesc.capsule(halfOf(o.height), rad).setFriction(0), body);
  const kcc = world.createCharacterController(0.02);
  kcc.setUp({ x: 0, y: 1, z: 0 }); kcc.setSlideEnabled(true); kcc.setMaxSlopeClimbAngle(o.maxSlope * Math.PI / 180); kcc.setMinSlopeSlideAngle(o.maxSlope * Math.PI / 180);
  kcc.setApplyImpulsesToDynamicBodies(true); kcc.setCharacterMass(o.mass ?? 80);
  const listeners = {};
  const c = {
    preset, position: feet.clone(), velocity: new THREE.Vector3(), grounded: false, crouched: false, height: o.height, eye: o.height - 0.12, yaw: o.yaw ?? 0, pitch: 0,
    heading: o.yaw ?? 0, stamina: o.stamina ?? 0, fuel: o.fuel ?? 0, hooked: false, anchor: new THREE.Vector3(), rope: 0, aimPoint: new THREE.Vector3(), aimDir: new THREE.Vector3(0, 0, -1),
    state: 'idle', impact: 0, speed: 0, wallNormal: new THREE.Vector3(), feet, body, collider: col, object: null, options: o, values: {},
  };
  c.entry = { body, colliders: [col], object: null, type: 'character', controller: c, userData: o.userData, p0: feet, p1: feet, q0: new THREE.Quaternion(), q1: new THREE.Quaternion() };
  P.entries.set(col.handle, c.entry);
  const emit = (n, d) => (listeners[n] || []).forEach((f) => f(d, c));
  c.on = (n, f) => { (listeners[n] ||= []).push(f); return c; };
  c.set = (v) => { Object.assign(c.values, v); return c; };
  c.push = (v) => { c.velocity.add(v); if (v.y > 0) c.grounded = false; return c; };

  // the body that shows it (platformer / twinstick default: a capsule with a visor that faces the heading)
  if (opts.object) c.object = opts.object;
  else if ((preset === 'platformer3d' || preset === 'twinstick') && P.scene && opts.object !== null) {
    const grp = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: o.color ?? 0x3d7bff, roughness: 0.45, metalness: 0.1 });
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(rad, o.height - rad * 2, 6, 14), mat); b.position.y = o.height / 2; b.castShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(rad * 1.3, 0.16, 0.12), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2, emissive: 0x66ccff, emissiveIntensity: 1.5 }));
    visor.position.set(0, o.height - 0.38, rad * 0.88); grp.add(b, visor); P.scene.add(grp); c.object = grp; c._ownObject = true;
  }
  c.entry.object = c.object;

  // input: game.js actions (bound if missing) or plain values from set()
  const inp = o.input, A = { left: 'left', right: 'right', up: 'up', down: 'down', jump: 'leap', sprint: 'sprint', crouch: 'crouch', hook: 'hook', reel: 'reel', boost: 'boost', ...o.actions };
  if (inp?.bindings) for (const [act, codes] of Object.entries(CTRL_BINDINGS)) if (!inp.bindings[act]) inp.bind(act, codes);
  const r = { x: 0, y: 0, lx: 0, ly: 0, jump: false, sprint: false, crouch: false, hook: false, reel: false, boost: false }, was = { ...r };
  let mdx = 0, mdy = 0, pointer = null;
  const dom = o.dom && typeof window !== 'undefined' ? o.dom : null;
  const onMove = (e) => {
    if (document.pointerLockElement === dom || (o.pointerLock === false && e.buttons)) { mdx += e.movementX || 0; mdy += e.movementY || 0; }
    const b = dom.getBoundingClientRect(); pointer = { x: ((e.clientX - b.left) / b.width) * 2 - 1, y: -((e.clientY - b.top) / b.height) * 2 + 1 };
  };
  const onClick = () => { if ((preset === 'fps' || preset === 'grapple') && o.pointerLock !== false && document.pointerLockElement !== dom) dom.requestPointerLock?.()?.catch?.(() => {}); }; // a refused lock (just after Esc, or a headless page) rejects: not a page error
  if (dom) { dom.addEventListener('pointermove', onMove); dom.addEventListener('mousedown', onClick); }
  const pad = () => { const p = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null; return p && p.axes.length >= 4 ? p.axes : null; };
  function read(dt) {
    const v = c.values;
    for (const k in r) was[k] = r[k];
    r.x = 0; r.y = 0;
    if (inp) { const m = inp.vector(A.left, A.right, A.up, A.down); r.x = m.x; r.y = -m.y; }
    if (v.move) { r.x += v.move.x || 0; r.y += v.move.y || 0; }
    const l = Math.hypot(r.x, r.y); if (l > 1) { r.x /= l; r.y /= l; }
    for (const k of ['jump', 'sprint', 'crouch', 'hook', 'reel', 'boost']) r[k] = !!v[k] || (inp ? inp.down(A[k]) : false);
    r.lx = mdx * o.sensitivity + (v.look?.x || 0); r.ly = mdy * o.sensitivity + (v.look?.y || 0); mdx = mdy = 0;
    if (v.look) v.look = null;
    const ax = pad(); r.sx = 0; r.sy = 0;
    if (ax) { const sx = Math.abs(ax[2]) > 0.2 ? ax[2] : 0, sy = Math.abs(ax[3]) > 0.2 ? ax[3] : 0; r.sx = sx; r.sy = sy; if (preset !== 'twinstick') { r.lx += sx * 2.6 * dt; r.ly += sy * 2.0 * dt; } }
  }
  const pressed = (k) => r[k] && !was[k];

  // movement core: carry by the platform underfoot, then the KCC move with one-way filtering, then velocity clipped against what was hit
  const DOWN = { x: 0, y: -1, z: 0 }, cosSlope = Math.cos(o.maxSlope * Math.PI / 180);
  const desired = { x: 0, y: 0, z: 0 }, _n = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _ctr = new THREE.Vector3();
  let groundEntry = null, dropT = 0, wallT = 0;
  const pred = (cl) => {
    const e = P.entries.get(cl.handle);
    if (!e) return true;
    if (e === c.entry) return false;
    if (e.oneWay) { if (c.velocity.y > 0.01 || dropT > 0) return false; return feet.y >= e.body.translation().y + e.top - 0.08; }
    return true;
  };
  function center() { const t = body.translation(); return _ctr.set(t.x, t.y, t.z); }
  function setFeetFromCenter() { const t = body.translation(); feet.set(t.x, t.y - c.height / 2, t.z); }
  function carry() {
    const m = groundEntry?.platform;
    if (!c.grounded || !m || !groundEntry.body) return;
    _p.copy(feet).sub(m.prevCenter).applyQuaternion(m.dq).add(m.center).sub(feet);
    if (_p.lengthSq() < 1e-12 && !m.angle) return;
    const t = body.translation(); body.setTranslation({ x: t.x + _p.x, y: t.y + _p.y, z: t.z + _p.z }, true);
    feet.add(_p); prev.add(_p); c.yaw += m.angle; c.heading += m.angle;
    world.propagateModifiedBodyPositionsToColliders();
  }
  function move(dt) {
    carry();
    desired.x = c.velocity.x * dt; desired.y = c.velocity.y * dt; desired.z = c.velocity.z * dt;
    const hd = Math.hypot(desired.x, desired.z);
    if (c.grounded && c.velocity.y <= 0) kcc.enableSnapToGround(o.stepHeight + 0.1); else kcc.disableSnapToGround();
    kcc.computeColliderMovement(col, desired, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, pred);
    const mv = kcc.computedMovement(), wasGrounded = c.grounded, fall = c.velocity.y;
    let stepped = false;
    if (desired.y <= 0) {
      // Rapier lets a sideways push slide the capsule up any slope, and its autostep stalls a round capsule on a stair edge: so a slope steeper than
      // maxSlope (or a stair edge) never lifts us here, and stepUp() climbs real steps (a flat top within stepHeight) in one clean move instead
      let steep = false, wall = false;
      for (let i = 0, n = kcc.numComputedCollisions(); i < n; i++) {
        const h = kcc.computedCollision(i); if (!h) continue;
        _n.set(h.normal1.x, h.normal1.y, h.normal1.z); if (_n.x * desired.x + _n.y * desired.y + _n.z * desired.z > 0) _n.negate();
        if (_n.y < cosSlope) wall = true;
        if (_n.y > 0.05 && _n.y < cosSlope) { steep = true; _n.y = 0; _n.normalize();
          const d = mv.x * _n.x + mv.z * _n.z; if (d < 0) { mv.x -= _n.x * d; mv.z -= _n.z * d; } }
      }
      if (steep && mv.y > 0) mv.y = 0;
      if (wall && c.grounded && hd > 1e-5 && Math.hypot(mv.x, mv.z) < hd * 0.7) stepped = stepUp(desired.x, desired.z);
    }
    if (stepped) { mv.x = mv.y = mv.z = 0; }
    const t = body.translation(); body.setTranslation({ x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z }, true);
    feet.x += mv.x; feet.y += mv.y; feet.z += mv.z;
    c.grounded = kcc.computedGrounded();
    groundEntry = null;                                                     // Rapier's grounded flag flickers on flat ground: a short ray under the feet settles it
    if (c.velocity.y <= 0.01) {
      const h = P.raycast({ x: feet.x, y: feet.y + 0.3, z: feet.z }, DOWN, c.grounded ? 0.6 + o.stepHeight : 0.37, castQ);
      if (h && (c.grounded || h.normal.y >= cosSlope)) { c.grounded = true; groundEntry = h.entry || null; }
    }
    if (desired.y > 0 && mv.y < desired.y * 0.5) c.velocity.y = Math.min(c.velocity.y, 0);   // head hit a ceiling
    if (c.grounded && c.velocity.y < 0) c.velocity.y = 0;
    wallT -= dt;
    if (!stepped && hd > 1e-5 && Math.hypot(mv.x, mv.z) < hd * 0.98) {                // blocked sideways (not a step we climbed): lose the speed going into what stopped us
      for (let i = 0, n = kcc.numComputedCollisions(); i < n; i++) {
        const h = kcc.computedCollision(i); if (!h || Math.abs(h.normal1.y) > 0.75) continue;
        _n.set(h.normal1.x, 0, h.normal1.z).normalize();
        if (_n.x * desired.x + _n.z * desired.z > 0) _n.negate();                             // face the character
        const vn = c.velocity.x * _n.x + c.velocity.z * _n.z; if (vn < 0 && !c.grounded) { c.velocity.x -= _n.x * vn; c.velocity.z -= _n.z * vn; } // on the ground keep it: the next step may climb a stair
        if (Math.abs(h.normal1.y) < 0.3) { c.wallNormal.copy(_n); wallT = 0.12; }
      }
    }
    c.touchingWall = wallT > 0;
    // what we stand on (for platforms)
    if (c.grounded && !wasGrounded) { c.impact = clamp(-fall / 18, 0, 1); emit('land', { speed: -fall }); }
  }
  let capShape = null, capH = 0, stepOffset = 0;
  const UP = { x: 0, y: 1, z: 0 }, castQ = { filter: (e, cl) => pred(cl) }, _s1 = new THREE.Vector3(), _fw = { x: 0, y: 0, z: 0 };
  function stepUp(dx, dz) {                                            // lift onto a step: room above, a flat top ahead within stepHeight
    const l = Math.hypot(dx, dz); if (l < 1e-5 || !(o.stepHeight > 0)) return false;
    if (capH !== c.height) { capShape = new R.Capsule(halfOf(c.height), rad - 0.01); capH = c.height; }
    const h = o.stepHeight + 0.02, t = body.translation();
    _s1.set(t.x, t.y, t.z);
    if (P.shapeCast(capShape, _s1, UP, h, castQ)) return false;
    _s1.y += h; _fw.x = dx / l; _fw.z = dz / l;
    const fwd = Math.max(l, rad * 0.7);
    if (P.shapeCast(capShape, _s1, _fw, fwd, castQ)) return false;
    _s1.x += _fw.x * fwd; _s1.z += _fw.z * fwd;
    const down = P.shapeCast(capShape, _s1, DOWN, h + 0.05, castQ);
    if (!down || down.normal.y < cosSlope || down.distance > h - 0.04) return false;
    const rise = h - down.distance;
    body.setTranslation({ x: down.position.x, y: down.position.y + 0.01, z: down.position.z }, true);
    feet.set(down.position.x, down.position.y + 0.01 - c.height / 2, down.position.z);
    stepOffset -= rise; prev.y += rise; world.propagateModifiedBodyPositionsToColliders();   // the camera eases up the step
    return true;
  }
  function setHeight(h) {
    const t = body.translation(); col.setHalfHeight(halfOf(h)); body.setTranslation({ x: t.x, y: feet.y + h / 2, z: t.z }, true); c.height = h;
    world.propagateModifiedBodyPositionsToColliders();
  }
  const standShape = new R.Capsule(halfOf(o.height), rad - 0.03);
  function canStand() {
    let free = true;
    world.intersectionsWithShape({ x: feet.x, y: feet.y + o.height / 2 + 0.03, z: feet.z }, { x: 0, y: 0, z: 0, w: 1 }, standShape, (cl) => { if (pred(cl)) { free = false; return false; } return true; },
      R.QueryFilterFlags.EXCLUDE_SENSORS);
    return free;
  }
  function gravityAndVolumes(dt, scale = 1) {
    c.velocity.y -= g * scale * dt;
    if (c.velocity.y < -55) c.velocity.y = -55;
    for (const vol of P._vols) if (vol.contains(_p.set(feet.x, feet.y + c.height / 2, feet.z))) { c.velocity.addScaledVector(vol.accel(c.velocity, _d), dt); c.grounded = c.grounded && vol.force.y <= 0; }
  }
  function camYaw() {
    if (!o.camera) return c.yaw;
    o.camera.getWorldDirection(_d); return Math.atan2(-_d.x, -_d.z);
  }
  function wish(yaw, out) {                                           // input (x right, y forward) turned by yaw into a world XZ vector
    const s = Math.sin(yaw), co = Math.cos(yaw);
    return out.set(r.x * co - r.y * s, 0, -r.x * s - r.y * co);
  }
  function accelerate(target, up, down, dt) {                          // momentum: approach the target horizontal velocity at a limited rate
    _p.set(target.x - c.velocity.x, 0, target.z - c.velocity.z);
    const rate = target.lengthSq() > 0.01 ? up : down, l = _p.length(), step = rate * dt;
    if (l > step) _p.multiplyScalar(step / l);
    c.velocity.x += _p.x; c.velocity.z += _p.z;
  }
  c.lookDir = (out = new THREE.Vector3()) => out.set(-Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch));
  const jumpV = () => Math.sqrt(2 * g * o.jumpHeight);
  const landingSoon = () => c.velocity.y < 0 && !!P.raycast({ x: feet.x, y: feet.y + 0.05, z: feet.z }, { x: 0, y: -1, z: 0 }, Math.max(0.15, -c.velocity.y * buffer) + 0.05, { filter: (e) => e !== c.entry });
  let coyote = 0, buffer = 0, airJumps = 0, jumping = false, pound = 0, dashT = 0, dashCd = 0, staminaWait = 0, exhausted = false;
  const tw = new THREE.Vector3();

  // fps walk (shared by grapple)
  function fpsStep(dt) {
    c.yaw -= r.lx; c.pitch = clamp(c.pitch - r.ly, -1.5, 1.5);
    if (r.crouch && !c.crouched) { setHeight(o.crouchHeight); c.crouched = true; }
    else if (!r.crouch && c.crouched && canStand()) { setHeight(o.height); c.crouched = false; }
    const moving = Math.hypot(r.x, r.y) > 0.1;
    const sprint = r.sprint && moving && r.y > 0.2 && !c.crouched && !exhausted && c.stamina > 0;
    if (sprint) { c.stamina = Math.max(0, c.stamina - o.staminaDrain * dt); staminaWait = 0.8; if (c.stamina === 0) exhausted = true; }
    else if ((staminaWait -= dt) <= 0) c.stamina = Math.min(o.stamina, c.stamina + o.staminaRegen * dt);
    if (exhausted && c.stamina > o.stamina * 0.3) exhausted = false;
    const speed = c.crouched ? o.crouchSpeed : sprint ? o.sprintSpeed : o.walkSpeed;
    wish(c.yaw, tw).multiplyScalar(speed);
    const k = 1 - Math.exp(-(c.grounded ? o.groundAccel : o.airAccel) * dt);
    if (c.grounded || moving) { c.velocity.x += (tw.x - c.velocity.x) * k; c.velocity.z += (tw.z - c.velocity.z) * k; }
    coyote = c.grounded ? o.coyote : coyote - dt;
    buffer = pressed('jump') ? o.buffer : buffer - dt;
    if (buffer > 0 && coyote > 0 && !c.crouched) { c.velocity.y = jumpV(); c.grounded = false; coyote = buffer = 0; emit('jump'); }
    return sprint;
  }

  const fpsState = (sprint) => { c.state = !c.grounded ? 'air' : c.crouched ? 'crouch' : sprint ? 'sprint' : Math.hypot(r.x, r.y) > 0.1 ? 'walk' : 'idle'; };
  const S = {
    fps(dt) { const sp = fpsStep(dt); gravityAndVolumes(dt); move(dt); fpsState(sp); },
    platformer3d(dt) {
      const yaw = camYaw(); wish(yaw, tw);
      const moving = tw.lengthSq() > 0.01, speed = r.sprint ? o.sprintSpeed : o.walkSpeed;
      if (moving) { const dh = Math.atan2(tw.x, tw.z) - c.heading; c.heading += Math.atan2(Math.sin(dh), Math.cos(dh)) * Math.min(1, o.turnRate * dt); }
      if (pound > 0) { c.velocity.set(0, 0, 0); pound -= dt; if (pound <= 0) c.velocity.y = -o.poundSpeed; move(dt); return; }
      if (c.state !== 'pound') accelerate(tw.multiplyScalar(speed), c.grounded ? o.groundAccel : o.airAccel, c.grounded ? o.groundDecel : o.airDecel, dt);
      if (c.grounded) { coyote = o.coyote; airJumps = o.airJumps; if (c.velocity.y <= 0) jumping = false; } else coyote -= dt;
      buffer = pressed('jump') ? o.buffer : buffer - dt;
      if (buffer > 0 && c.state !== 'pound') {
        if (coyote > 0) { c.velocity.y = jumpV(); jumping = true; coyote = buffer = 0; c.grounded = false; emit('jump', { kind: 'ground' }); }
        else if (o.wallJump && c.touchingWall) {
          c.velocity.y = jumpV() * 0.95; c.velocity.x = c.wallNormal.x * o.wallPush; c.velocity.z = c.wallNormal.z * o.wallPush; c.heading = Math.atan2(c.wallNormal.x, c.wallNormal.z);
          jumping = true; buffer = 0; airJumps = o.airJumps; emit('walljump');
        } else if (airJumps > 0 && !landingSoon()) { c.velocity.y = jumpV() * 0.9; jumping = true; buffer = 0; airJumps--; emit('jump', { kind: 'air', left: airJumps }); }
      }
      if (jumping && !r.jump && c.velocity.y > 0) { c.velocity.y *= o.jumpCut; jumping = false; }                 // variable height: let go early, jump lower
      if (!c.grounded && pressed('crouch') && c.state !== 'pound') { pound = o.poundHang; c.state = 'pound'; move(dt); return; }
      const sliding = !c.grounded && c.touchingWall && c.velocity.y < 0 && (tw.x * c.wallNormal.x + tw.z * c.wallNormal.z) < 0;
      gravityAndVolumes(dt, c.velocity.y < 0 ? o.fallGravity : 1);
      if (sliding) c.velocity.y = Math.max(c.velocity.y, -o.wallSlide);
      const wasPound = c.state === 'pound';
      move(dt);
      if (wasPound && c.grounded) { c.impact = 1; emit('pound', { position: feet.clone() }); c.state = 'idle'; }
      else if (!wasPound) c.state = c.grounded ? (moving ? (r.sprint ? 'run' : 'walk') : 'idle') : sliding ? 'wallslide' : 'air';
    },
    twinstick(dt) {
      const yaw = o.camera && o.follow ? Math.atan2(o.followOffset[0], o.followOffset[2]) : o.camera ? camYaw() : 0; wish(yaw, tw); // our own rig: its fixed angle, so a lagging camera never bends the walk
      const moving = tw.lengthSq() > 0.01;
      // aim: right stick, then the pointer on the ground plane, then a plain value
      const aimY = feet.y + o.aimHeight;
      if (r.sx || r.sy) { _d.set(r.sx, 0, r.sy); _d.applyAxisAngle(_up, yaw); c.aimDir.copy(_d.normalize()); c.aimPoint.copy(feet).addScaledVector(c.aimDir, 6); c.aimPoint.y = aimY; }
      else if (pointer && o.camera) {
        _ray.setFromCamera(pointer, o.camera); const dy = _ray.ray.direction.y;
        if (dy < -1e-3) { const t = (aimY - _ray.ray.origin.y) / dy; c.aimPoint.copy(_ray.ray.origin).addScaledVector(_ray.ray.direction, t); }
      } else if (c.values.aim) { const a = c.values.aim; if (a.isVector3) c.aimPoint.copy(a); else c.aimPoint.set(feet.x + a.x * 6, aimY, feet.z - a.y * 6); }
      else if (moving) c.aimPoint.set(feet.x + tw.x * 6, aimY, feet.z + tw.z * 6);
      _d.set(c.aimPoint.x - feet.x, 0, c.aimPoint.z - feet.z); if (_d.lengthSq() > 1e-4) { c.aimDir.copy(_d.normalize()); c.heading = Math.atan2(_d.x, _d.z); }
      if (reticle) { const h = P.raycast({ x: c.aimPoint.x, y: feet.y + 4, z: c.aimPoint.z }, DOWN, 12, castQ); reticleY = h ? h.point.y + 0.04 : feet.y + 0.04; } // the ring lies on what is under it
      dashCd -= dt;
      if (pressed('jump') && dashCd <= 0) { dashT = o.dashTime; dashCd = o.dashCooldown; const dd = moving ? tw : c.aimDir; _p.copy(dd).normalize(); c.velocity.x = _p.x * o.dashSpeed; c.velocity.z = _p.z * o.dashSpeed; emit('jump', { kind: 'dash' }); }
      if (dashT > 0) dashT -= dt; else accelerate(tw.multiplyScalar(o.walkSpeed), c.grounded ? o.groundAccel : o.airAccel, c.grounded ? o.groundDecel : o.airDecel, dt);
      gravityAndVolumes(dt); move(dt);
      c.state = dashT > 0 ? 'dash' : moving ? 'walk' : 'idle';
    },
    grapple(dt) {
      let sp = false; if (!c.hooked) { sp = fpsStep(dt); if (r.hook && !was.hook) tryHook(); }
      else {
        c.yaw -= r.lx; c.pitch = clamp(c.pitch - r.ly, -1.5, 1.5);
        if (!r.hook || pressed('jump')) { unhook(); if (pressed('jump')) c.velocity.y += jumpV() * 0.6; }
      }
      c.fuel = Math.min(o.fuel, c.fuel + (r.boost ? 0 : o.fuelRegen * dt));
      if (r.boost && c.fuel > 0) {                                      // thrust where you look, a kick on the first frame
        c.lookDir(_d); if (!was.boost && c.fuel > 20) { c.velocity.addScaledVector(_d, o.boostImpulse); c.fuel -= 20; }
        c.velocity.addScaledVector(_d, o.thrust * dt); c.fuel = Math.max(0, c.fuel - o.fuelDrain * dt); c.grounded = false;
      }
      gravityAndVolumes(dt);
      if (c.hooked) {
        if (anchorEntry && anchorEntry.body) { const t = anchorEntry.body.translation(), q = anchorEntry.body.rotation(); c.anchor.copy(anchorLocal).applyQuaternion(_q.set(q.x, q.y, q.z, q.w)).add(_p.set(t.x, t.y, t.z)); }
        wish(c.yaw, tw); c.velocity.addScaledVector(tw, o.swingControl * dt);
        if (r.reel || o.autoReel) c.rope = Math.max(o.minRope, c.rope - o.reelSpeed * dt);
        center(); _d.subVectors(_ctr, c.anchor); const dist = _d.length(); _d.divideScalar(dist || 1);
        if (dist >= c.rope) { const vn = c.velocity.dot(_d); if (vn > 0) c.velocity.addScaledVector(_d, -vn); c.velocity.addScaledVector(_d, -(dist - c.rope) / dt * 0.5); }
      }
      move(dt); if (c.hooked) c.state = 'swing'; else fpsState(sp);
    },
  };
  const _ray = new THREE.Raycaster(), anchorLocal = new THREE.Vector3(); let anchorEntry = null;
  function tryHook() {
    const eye = _p.set(feet.x, feet.y + c.eye, feet.z), dir = c.lookDir(new THREE.Vector3());
    const h = P.raycast(eye, dir, o.range, { filter: (e) => e !== c.entry });
    if (!h) return;
    c.hooked = true; c.anchor.copy(h.point); c.rope = Math.max(o.minRope, h.distance); anchorEntry = h.entry?.type !== 'fixed' ? h.entry : null;
    if (anchorEntry?.body) { const t = anchorEntry.body.translation(), q = anchorEntry.body.rotation(); anchorLocal.copy(h.point).sub(_d.set(t.x, t.y, t.z)).applyQuaternion(_q.set(q.x, q.y, q.z, q.w).invert()); }
    emit('hook', { point: h.point.clone(), entry: h.entry });
  }
  function unhook() { if (!c.hooked) return; c.hooked = false; anchorEntry = null; emit('unhook'); }
  const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

  // visuals: grapple rope, twinstick reticle
  let rope = null, reticle = null, reticleY = 0;
  if (P.scene && preset === 'grapple') {
    rope = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 5, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6, metalness: 0.6 }));
    rope.visible = false; rope.frustumCulled = false; P.scene.add(rope);
  }
  if (P.scene && preset === 'twinstick' && o.reticle !== false) {
    reticle = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5533, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
    reticle.renderOrder = 5; P.scene.add(reticle);
  }

  c._step = (dt) => {
    prev.copy(feet);
    read(dt);
    dropT -= dt; c.impact = Math.max(0, c.impact - dt * 2); stepOffset = damp(stepOffset, 0, 12, dt);
    S[preset](dt);
    c.speed = Math.hypot(c.velocity.x, c.velocity.z);
  };
  const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _h = new THREE.Vector3();
  c._sync = (alpha) => {
    c.position.lerpVectors(prev, feet, alpha); c.position.y += stepOffset;
    c.eye = damp(c.eye, c.height - 0.12, 14, 1 / 60);
    if (c.object) { c.object.position.copy(c.position); c.object.rotation.y = preset === 'fps' || preset === 'grapple' ? c.yaw : c.heading; }
    const cam = o.camera;
    if (cam && (preset === 'fps' || preset === 'grapple')) { cam.position.set(c.position.x, c.position.y + c.eye, c.position.z); cam.quaternion.setFromEuler(_e.set(c.pitch, c.yaw, 0)); }
    if (cam && preset === 'twinstick' && o.follow) {
      _h.set(...o.followOffset).add(c.position); cam.position.lerp(_h, 1 - Math.exp(-8 / 60)); cam.lookAt(c.position.x, c.position.y + 0.5, c.position.z);
    }
    if (rope) {
      rope.visible = c.hooked;
      if (c.hooked) { cam ? cam.localToWorld(_h.set(0.25, -0.25, -0.3)) : _h.set(c.position.x, c.position.y + c.eye - 0.3, c.position.z); rope.position.copy(_h); rope.lookAt(c.anchor); rope.scale.set(1, 1, _h.distanceTo(c.anchor)); }
    }
    if (reticle) reticle.position.set(c.aimPoint.x, reticleY, c.aimPoint.z);
  };
  c.teleport = (p) => { const t = p3(p); t.y += 0.03; feet.copy(t); prev.copy(t); body.setTranslation({ x: t.x, y: t.y + c.height / 2, z: t.z }, true); c.velocity.set(0, 0, 0); world.propagateModifiedBodyPositionsToColliders(); return c; };
  c.dropThrough = () => { dropT = 0.3; c.grounded = false; };
  c.dispose = () => {
    const i = P.controllers.indexOf(c); if (i >= 0) P.controllers.splice(i, 1);
    P.entries.delete(col.handle); world.removeCharacterController(kcc); world.removeRigidBody(body);
    if (dom) { dom.removeEventListener('pointermove', onMove); dom.removeEventListener('mousedown', onClick); }
    for (const m of [rope, reticle, c._ownObject ? c.object : null]) if (m) { P.scene.remove(m); m.traverse((x) => { x.geometry?.dispose(); x.material?.dispose(); }); }
  };
  P.controllers.push(c);
  c._sync(0);
  return c;
}
