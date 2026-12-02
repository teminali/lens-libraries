/**
 * lens-graphics/character.js: a third-person hero that walks, runs, jumps, swims and drives, for three.js r160 and later.
 *
 * One call gives a procedural humanoid (made of primitives, casts shadows) with a blended idle / walk / run / jump / swim / seated animation (swinging limbs,
 * bobbing, leaning into speed), and its movement on any terrain you describe with a height function: WASD or arrows relative to the camera, Shift runs,
 * Space jumps, gravity, a slope limit, smooth acceleration, jump buffering, swimming below a water level, spheres and boxes to bump into or stand on.
 * E (or F) gets into the nearest lens-graphics vehicle within 4 m and out again. No physics engine needed (the `move` hook lets Rapier take over later).
 *
 *   import { createCharacter } from 'lens-graphics/character.js';
 *   const heightAt = (x, z) => 4 * Math.sin(x * 0.05) * Math.cos(z * 0.04);   // your ground height, metres
 *   const hero = createCharacter({ scene, heightAt, position: [0, 0, 0] });   // stands on the ground at x 0, z 0
 *   const cam = createFollowCamera({ camera, target: hero, heightAt });        // from lens-graphics/camera.js
 *   // every frame (update vehicles first, then the hero, then the camera):
 *   hero.update(dt, camera);                                                  // reads the keys, moves relative to where the camera looks
 *   hero.input.set({ forward: 1, right: 0, run: true });                       // or drive it from code (set(null) gives the keys back)
 *
 * Options (all optional except scene and heightAt): position ([0, ground, 0]; a Vector3, [x, y, z] or {x, y, z}; snapped up onto the ground), heading
 * (radians, 0 faces +Z), walkSpeed (3.2 m/s), runSpeed (7.5), swimSpeed (2.6), jumpSpeed (7.5 m/s up), gravity (24), acceleration (12: how fast speed follows
 * the stick), airControl (0.3), turnSpeed (12), maxSlope (46 degrees: steeper ground can't be climbed and slides you down), stepHeight (0.35 m),
 * waterLevel (null: no water; a y to swim below), colliders ([]: THREE.Sphere {center, radius} and THREE.Box3 {min, max} you bump into and can stand on;
 * the array is read every frame), world (null: a lens-graphics/collide.js createCollisionWorld(); the hero slides along its trunks and walls and stands on
 * its low tops, e.g. createCharacter({ scene, heightAt, world })), input (a createInput() to share; default: its own, listening to the keyboard), keyboard (true),
 * active (null: () => bool; while false the hero ignores its input (keys and set()) and stands, e.g. () => !menuOpen), ui (a lens ui.js createGameUI: the same
 * as active: () => ui.playing, so the title, pause and settings screens stop movement), scale (1), colors ({ skin, shirt, pants, shoes, hair }), shadows (true),
 * body (an HD body in place of the simple one: defaults to an HD sculpted figure.js explorer in browsers; pass a studio-rigged GLB preset string
 * 'ue5_manny' | 'ue5_quinn' | 'ue5_training' | 'soldier' | 'michelle' | 'xbot' | 'robot' (or aliases 'manny', 'quinn', 'training', or a .glb URL) to load
 * a rigged .glb + 46-clip CC0 mocap via assets.js with automatic figure.js fallback; or figure options { kind: 'elder', seed: 4, outfit: {...} }, a body
 * createFigure() made, or a loadModel() Promise; pass 'simple' or false only for headless tests),
 * audio (a createAudio(): footsteps through audio.step(surface, speed, position) (or an older audio's footstep(surface, position, volume)), a 'land' thud
 * through audio.sfx after a fall), surfaceAt ((x, z) => surface name for the footsteps: 'grass', 'sand', 'rock'...; default: the biome of a lens terrain.js
 * in the scene (beach -> sand, forest -> grass...), else 'grass'), onStep ((foot, speed) => {}), move (null: a function (position, delta, dt) => ({ grounded }) that moves the feet position itself, e.g. Rapier's
 * KinematicCharacterController; it replaces the built-in ground and collider resolution).
 * Returned: { object, position, velocity, heading, speed, state ('idle'|'walk'|'run'|'jump'|'fall'|'swim'|'drive'), grounded, impact (landing speed, one frame),
 * body (the HD body once it is there, else undefined), vehicle, input, active (false while `active` / `ui` holds it: a vehicle it drives reads its pedals as released too), update(dt, camera), enter(vehicle), exit(), teleport(x, z, y?), dispose() }.
 *
 * Also exported: createInput({ dom, keyboard, mouse }) -> { forward, right, run, jump, use, fire, set(state|null), press(name), consume(name), dispose() }:
 * the shared WASD/arrows + Shift + Space + E + mouse button scheme that vehicles read too, so walking and driving feel the same.
 */
import * as THREE from 'three';

const KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump', KeyE: 'use', KeyF: 'use' };
const EDGES = ['jump', 'use', 'fire'];

/** Keyboard + mouse state, or values set from code. forward/right are -1..1; run/jump/use/fire are held flags; consume('jump') is true once per press. */
export function createInput({ dom, keyboard = true, mouse = true } = {}) {
  const held = new Set(); const pressed = new Set(); let manual = null;
  const el = dom || (typeof window !== 'undefined' ? window : null);
  const typing = e => e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  const kd = e => { const k = KEYS[e.code]; if (!k || typing(e)) return; if (!held.has(k)) pressed.add(k); held.add(k); if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); };
  const ku = e => { const k = KEYS[e.code]; if (k) held.delete(k); };
  const md = e => { if (e.button === 0) { if (!held.has('fire')) pressed.add('fire'); held.add('fire'); } };
  const mu = e => { if (e.button === 0) held.delete('fire'); };
  const blur = () => held.clear();
  const win = typeof window !== 'undefined' ? window : null;
  if (el && keyboard) { el.addEventListener('keydown', kd); el.addEventListener('keyup', ku); }
  if (el && mouse) { el.addEventListener('mousedown', md); el.addEventListener('mouseup', mu); }
  if (win) win.addEventListener('blur', blur);
  const flag = k => (manual ? !!manual[k] : held.has(k));
  return {
    get forward() { return manual ? THREE.MathUtils.clamp(manual.forward || 0, -1, 1) : (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0); },
    get right() { return manual ? THREE.MathUtils.clamp(manual.right || 0, -1, 1) : (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0); },
    get run() { return flag('run'); }, get jump() { return flag('jump'); }, get use() { return flag('use'); }, get fire() { return flag('fire'); },
    /** Drive from code: { forward, right, run, jump, use, fire }. A flag turning true counts as a press. null hands control back to the keys. */
    set(s) { for (const k of EDGES) if (s && s[k] && !(manual && manual[k])) pressed.add(k); manual = s ? { ...s } : null; },
    press(name) { pressed.add(name); },
    consume(name) { return pressed.delete(name); },
    dispose() {
      if (el) { el.removeEventListener('keydown', kd); el.removeEventListener('keyup', ku); el.removeEventListener('mousedown', md); el.removeEventListener('mouseup', mu); }
      if (win) win.removeEventListener('blur', blur);
    },
  };
}

const BIOME_SURFACE = { beach: 'sand', desert: 'sand', forest: 'grass', jungle: 'grass', meadow: 'grass', grass: 'grass', rock: 'rock', snow: 'snow', water: 'water' };
const toVec3 = (p, out) => (Array.isArray(p) ? out.set(p[0] || 0, p[1] ?? NaN, p[2] || 0) : p ? out.set(p.x || 0, p.y ?? NaN, p.z || 0) : out.set(0, NaN, 0));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const angleDamp = (a, b, k, dt) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * (1 - Math.exp(-k * dt)); };

// pose channels, blended as plain numbers
const C = { bodyY: 0, pitch: 1, roll: 2, spine: 3, twist: 4, head: 5, lThigh: 6, lKnee: 7, lFoot: 8, rThigh: 9, rKnee: 10, rFoot: 11, lArm: 12, lArmOut: 13, lElbow: 14, rArm: 15, rArmOut: 16, rElbow: 17 };
const NCH = 18;
const SIDES = [1, 0, -1];

export function createCharacter(opts = {}) {
  const o = {
    heading: 0, walkSpeed: 3.2, runSpeed: 7.5, swimSpeed: 2.6, jumpSpeed: 7.5, gravity: 24, acceleration: 12, airControl: 0.3, turnSpeed: 12,
    maxSlope: 46, stepHeight: 0.35, waterLevel: null, colliders: [], world: null, input: null, keyboard: true, scale: 1, shadows: true,
    audio: null, surfaceAt: null, onStep: null, move: null, active: null, ui: null, ...opts,
  };
  const gate = o.active || (o.ui ? () => o.ui.playing : null);
  const surfaceAt = (x, z) => { if (o.surfaceAt) return o.surfaceAt(x, z); const t = scene.userData.lensTerrain; const b = t && t.biomeAt ? t.biomeAt(x, z) : 'grass'; return BIOME_SURFACE[b] || b; };
  const colors = { skin: 0xc68e6a, shirt: 0x2f6f8f, pants: 0x3b3f4a, shoes: 0x2a211c, hair: 0x2b1d14, ...(opts.colors || {}) };
  const { scene, heightAt } = o;
  if (!scene || typeof heightAt !== 'function') throw new Error('createCharacter needs { scene, heightAt(x, z) }');
  const input = o.input || createInput({ keyboard: o.keyboard });

  // ---- the model: feet at the root's origin, facing +Z, 1.83 m tall --------------------------------------------------------------------------------
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0 });
  const M = { skin: mat(colors.skin), shirt: mat(colors.shirt), pants: mat(colors.pants), shoes: mat(colors.shoes), hair: mat(colors.hair), eye: mat(0x111111) };
  M.shirt.roughness = 0.85; M.shoes.roughness = 0.6;
  const geos = [];
  const part = (geo, m, parent, x = 0, y = 0, z = 0) => { geos.push(geo); const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = o.shadows; mesh.receiveShadow = o.shadows; parent.add(mesh); return mesh; };
  const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const cap = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 10);

  const root = new THREE.Group(); root.name = 'lens-character'; root.scale.setScalar(o.scale);
  const body = pivot(root, 0, 0.95, 0);                                  // the pelvis: bob, lean, swim tilt
  part(new THREE.BoxGeometry(0.34, 0.2, 0.21), M.pants, body, 0, 0.02, 0);
  const spine = pivot(body, 0, 0.08, 0);
  const torso = part(cap(0.17, 0.3), M.shirt, spine, 0, 0.27, 0); torso.scale.set(1.2, 1, 0.75);
  part(new THREE.CylinderGeometry(0.2, 0.17, 0.08, 14), M.pants, spine, 0, 0.0, 0).scale.set(1, 1, 0.75); // belt line
  part(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), M.skin, spine, 0, 0.56, 0);
  const head = pivot(spine, 0, 0.6, 0);
  part(new THREE.SphereGeometry(0.115, 20, 14), M.skin, head, 0, 0.12, 0.005).scale.set(0.95, 1.1, 1);
  part(new THREE.SphereGeometry(0.122, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hair, head, 0, 0.14, -0.012).scale.set(0.98, 1.05, 1.02);
  part(new THREE.SphereGeometry(0.016, 8, 6), M.eye, head, 0.04, 0.135, 0.105);
  part(new THREE.SphereGeometry(0.016, 8, 6), M.eye, head, -0.04, 0.135, 0.105);
  part(new THREE.ConeGeometry(0.018, 0.04, 6), M.skin, head, 0, 0.1, 0.12).rotation.x = Math.PI / 2;
  const limbs = {};
  for (const [side, sx] of [['l', 1], ['r', -1]]) {                    // the character's left is +X (it faces +Z)
    const sh = pivot(spine, 0.235 * sx, 0.47, 0);
    part(new THREE.SphereGeometry(0.07, 12, 8), M.shirt, sh, 0, 0, 0);
    part(cap(0.058, 0.2), M.shirt, sh, 0, -0.14, 0);
    const el = pivot(sh, 0, -0.29, 0);
    part(cap(0.05, 0.19), M.skin, el, 0, -0.13, 0);
    part(new THREE.SphereGeometry(0.055, 10, 8), M.skin, el, 0, -0.29, 0.01).scale.set(0.8, 1, 1.1);
    const hip = pivot(body, 0.1 * sx, -0.02, 0);
    part(cap(0.078, 0.28), M.pants, hip, 0, -0.22, 0);
    const kn = pivot(hip, 0, -0.44, 0);
    part(new THREE.SphereGeometry(0.066, 10, 8), M.pants, kn, 0, 0, 0);
    part(cap(0.062, 0.3), M.pants, kn, 0, -0.21, 0);
    const ft = pivot(kn, 0, -0.44, 0);
    part(new THREE.BoxGeometry(0.11, 0.08, 0.25), M.shoes, ft, 0, -0.035, 0.05);
    limbs[side] = { sh, el, hip, kn, ft };
  }
  scene.add(root);

  // ---- state --------------------------------------------------------------------------------------------------------------------------------------
  const position = root.position; const velocity = new THREE.Vector3();
  toVec3(o.position, position);
  const maxTan = Math.tan(THREE.MathUtils.degToRad(o.maxSlope));
  const R = 0.32 * o.scale, H = 1.8 * o.scale;
  let grounded = true, coyote = 0, jumpBuf = 0, phase = 0, t = 0, lastStepSide = 0, swimming = false;
  const pose = new Float32Array(NCH), target = new Float32Array(NCH), tmpPose = new Float32Array(NCH);
  const w = { move: 0, run: 0, air: 0, swim: 0, sit: 0 };
  const v3 = new THREE.Vector3(), camF = new THREE.Vector3(), wish = new THREE.Vector3(), delta = new THREE.Vector3(), seatQ = new THREE.Quaternion(), yQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

  const api = {
    object: root, position, velocity, input, heading: o.heading, speed: 0, state: 'idle', grounded: true, impact: 0, vehicle: null, active: true,
    colliders: o.colliders, world: o.world,
    cameraHeight: 1.55 * o.scale, cameraDistance: 5.5 * o.scale,
    update, enter, exit, teleport, snap, dispose,
    /** Called by the vehicle each step it moves, so a seated driver never lags a frame. */
    followSeat,
  };
  (scene.userData.lensCharacters ||= []).push(api);

  // ground + what you can stand on: the terrain, the tops of boxes and spheres no higher than a step above the feet
  function supportAt(x, z, feet) {
    let g = heightAt(x, z);
    const sr = R * 0.45;
    for (const c of o.colliders) {
      if (c.min && c.max) { if (x > c.min.x - sr && x < c.max.x + sr && z > c.min.z - sr && z < c.max.z + sr && feet >= c.max.y - o.stepHeight && c.max.y > g) g = c.max.y; }
      else if (c.center) {
        const dx = x - c.center.x, dz = z - c.center.z, d2 = dx * dx + dz * dz, r2 = c.radius * c.radius * 0.85;
        if (d2 < r2) { const top = c.center.y + Math.sqrt(Math.max(0, c.radius * c.radius - d2)); if (feet >= top - o.stepHeight && top > g) g = top; }
      }
    }
    if (o.world) { const w = o.world.groundAt(x, z, feet, o.stepHeight); if (w > g) g = w; }
    return g;
  }
  function topAt(x, z) {
    let g = heightAt(x, z);
    const sr = R * 0.45;
    for (const c of o.colliders) {
      if (c.min && c.max) { if (x > c.min.x - sr && x < c.max.x + sr && z > c.min.z - sr && z < c.max.z + sr && c.max.y > g) g = c.max.y; }
      else if (c.center) {
        const dx = x - c.center.x, dz = z - c.center.z, d2 = dx * dx + dz * dz, r2 = c.radius * c.radius * 0.85;
        if (d2 < r2) { const top = c.center.y + Math.sqrt(Math.max(0, c.radius * c.radius - d2)); if (top > g) g = top; }
      }
    }
    if (o.world) { const w = o.world.groundAt(x, z, 1e9, 0); if (w > g) g = w; }
    return g;
  }
  // lift feet cleanly onto the top of any solid deck/platform enclosing the feet (without climbing under overhead bridges)
  function unembedAt(x, z, feet) {
    let y = Math.max(feet, heightAt(x, z));
    const sr = R * 0.45;
    for (let iter = 0; iter < 4; iter++) {
      let raised = false;
      for (const c of o.colliders) {
        if (c.min && c.max) {
          if (x > c.min.x - sr && x < c.max.x + sr && z > c.min.z - sr && z < c.max.z + sr && y < c.max.y - 1e-4 && c.min.y < y + H - 0.15 && c.max.y > y) {
            y = c.max.y; raised = true;
          }
        } else if (c.center) {
          const dx = x - c.center.x, dz = z - c.center.z, d2 = dx * dx + dz * dz;
          if (d2 < c.radius * c.radius * 0.85) {
            const top = c.center.y + Math.sqrt(Math.max(0, c.radius * c.radius - d2));
            if (y < top - 1e-4 && c.center.y - c.radius < y + H - 0.15 && top > y) { y = top; raised = true; }
          }
        }
      }
      if (o.world && o.world.near) {
        for (const s of o.world.near(x, z, sr)) {
          if (y >= s.top - 1e-4 || s.bottom >= y + H - 0.15 || s.top <= y) continue;
          if (s.type === 'box') {
            const dx = x - s.x, dz = z - s.z, lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c;
            if (Math.abs(lx) < s.hx + sr && Math.abs(lz) < s.hz + sr) { y = s.top; raised = true; }
          } else if (s.type === 'cylinder') {
            if (Math.hypot(x - s.x, z - s.z) < s.r + sr) { y = s.top; raised = true; }
          } else {
            y = s.top; raised = true;
          }
        }
      }
      if (!raised) break;
    }
    return y;
  }
  position.y = Number.isFinite(position.y) ? unembedAt(position.x, position.z, position.y) : topAt(position.x, position.z);
  // push the body (a vertical capsule of radius R) out of colliders it overlaps sideways
  function pushOut() {
    for (const v of scene.userData.lensVehicles || []) {           // parked or moving vehicles: two circles along the body
      if (!v.radius || Math.abs(v.position.y - position.y) > 2.5) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      for (const s of SIDES) {
        const cx = v.position.x + fx * v.halfLength * s, cz = v.position.z + fz * v.halfLength * s, dx = position.x - cx, dz = position.z - cz, d = Math.hypot(dx, dz), min = v.radius + R;
        if (d >= min || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d; position.x = cx + nx * min; position.z = cz + nz * min;
        const vn = velocity.x * nx + velocity.z * nz; if (vn < 0) { velocity.x -= nx * vn; velocity.z -= nz * vn; }
      }
    }
    for (const c of o.colliders) {
      if (c.min && c.max) {
        if (position.y >= c.max.y - o.stepHeight || position.y + H <= c.min.y) continue;
        const cx = THREE.MathUtils.clamp(position.x, c.min.x, c.max.x), cz = THREE.MathUtils.clamp(position.z, c.min.z, c.max.z);
        let dx = position.x - cx, dz = position.z - cz, d = Math.hypot(dx, dz);
        if (d === 0) { // inside: pop onto deck top if deeply centered vertically within body, else push out nearest side
          const f = [position.x - c.min.x, c.max.x - position.x, position.z - c.min.z, c.max.z - position.z];
          const minEdge = Math.min(...f);
          if (minEdge > R * 2 && c.max.y - position.y <= H * 0.72) { position.y = c.max.y; if (velocity.y < 0) velocity.y = 0; continue; }
          const i = f.indexOf(minEdge);
          dx = [-1, 1, 0, 0][i]; dz = [0, 0, -1, 1][i]; d = 0; position.x += dx * (f[i] + R); position.z += dz * (f[i] + R);
        } else if (d < R) { dx /= d; dz /= d; position.x += dx * (R - d); position.z += dz * (R - d); }
        else continue;
        const vn = velocity.x * dx + velocity.z * dz; if (vn < 0) { velocity.x -= dx * vn; velocity.z -= dz * vn; }
      } else if (c.center) {
        const lowY = Math.max(position.y + 0.1, Math.min(position.y + H, c.center.y)); // the capsule point nearest the sphere's centre height
        const dy = lowY - c.center.y; const rr2 = c.radius * c.radius - dy * dy; if (rr2 <= 0) continue;
        const dx = position.x - c.center.x, dz = position.z - c.center.z, d = Math.hypot(dx, dz), min = Math.sqrt(rr2) + R;
        const top = c.center.y + Math.sqrt(Math.max(0, c.radius * c.radius - d * d));
        if (d >= min || (d < c.radius * 0.9 && position.y >= top - o.stepHeight)) continue;
        const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
        position.x = c.center.x + nx * min; position.z = c.center.z + nz * min;
        const vn = velocity.x * nx + velocity.z * nz; if (vn < 0) { velocity.x -= nx * vn; velocity.z -= nz * vn; }
      }
    }
    if (o.world) o.world.resolveCircle(position, R, H, { step: o.stepHeight, velocity });   // slides: the velocity into a wall is removed
  }

  function step(dt, camera) {
    // where the stick points, relative to the camera's view (or the world: forward = +Z when there is no camera)
    const live = api.active, f = live ? input.forward : 0, r = live ? input.right : 0;
    if (camera) { camera.getWorldDirection(camF); camF.y = 0; if (camF.lengthSq() < 1e-6) camF.set(0, 0, 1); camF.normalize(); } else camF.set(0, 0, 1);
    wish.set(camF.x * f - camF.z * r, 0, camF.z * f + camF.x * r);    // right = forward x up
    if (wish.lengthSq() > 1) wish.normalize();
    const moving = wish.lengthSq() > 0.0025;

    const ground = heightAt(position.x, position.z);
    swimming = o.waterLevel != null && ground < o.waterLevel - 1.3 * o.scale && position.y < o.waterLevel - 1.25 * o.scale;
    const spd = swimming ? o.swimSpeed : live && input.run ? o.runSpeed : o.walkSpeed;

    // slope: uphill direction and steepness under the feet
    const e = 0.35, gx = (heightAt(position.x + e, position.z) - heightAt(position.x - e, position.z)) / (2 * e), gz = (heightAt(position.x, position.z + e) - heightAt(position.x, position.z - e)) / (2 * e);
    const steep = Math.hypot(gx, gz);
    let slow = 1;
    if (moving && grounded && steep > 0.05) slow = 1 - THREE.MathUtils.clamp(((wish.x * gx + wish.z * gz) / Math.max(steep, 1e-4)) * steep * 0.35, 0, 0.45);

    const k = grounded || swimming ? o.acceleration : o.acceleration * o.airControl;
    velocity.x = damp(velocity.x, wish.x * spd * slow, k, dt);
    velocity.z = damp(velocity.z, wish.z * spd * slow, k, dt);
    if (moving) api.heading = angleDamp(api.heading, Math.atan2(wish.x, wish.z), o.turnSpeed, dt);

    // too steep: no climbing it, and it slides you down
    const onFloor = grounded && Math.abs(position.y - ground) < 0.05;
    if (onFloor && steep > maxTan) {
      const ux = gx / steep, uz = gz / steep, up = velocity.x * ux + velocity.z * uz;
      if (up > 0) { velocity.x -= ux * up; velocity.z -= uz * up; }
      velocity.x -= ux * o.gravity * 0.6 * dt; velocity.z -= uz * o.gravity * 0.6 * dt;
    }

    // jump (buffered a moment before landing, allowed a moment after leaving an edge), gravity, swimming
    if (input.consume('jump')) jumpBuf = 0.15;
    jumpBuf -= dt; coyote = grounded ? 0.12 : coyote - dt;
    if (swimming) {
      const floatY = o.waterLevel - 1.3 * o.scale;
      velocity.y += ((floatY - position.y) * 6 - velocity.y * 3) * dt;
      if (live && input.jump && position.y > floatY - 0.2) velocity.y = Math.max(velocity.y, 1.6);  // a stroke up: climbs out at the shore
      grounded = false; jumpBuf = 0;
    } else if (jumpBuf > 0 && coyote > 0 && !(onFloor && steep > maxTan * 1.2)) {
      velocity.y = o.jumpSpeed; grounded = false; coyote = 0; jumpBuf = 0;
    } else velocity.y -= o.gravity * dt;

    delta.copy(velocity).multiplyScalar(dt);
    const wasGrounded = grounded; const fallSpeed = -velocity.y;
    if (o.move) {
      const res = o.move(position, delta, dt) || {};
      grounded = !!res.grounded; if (grounded && velocity.y < 0) velocity.y = 0;
    } else {
      position.add(delta);
      pushOut();
      const g = supportAt(position.x, position.z, position.y);
      const snap = wasGrounded && velocity.y <= 0 && !swimming ? o.stepHeight : 0;   // stick to the ground walking downhill
      if (position.y <= g + snap) {
        position.y = g; if (velocity.y < 0) velocity.y = 0; grounded = true;
      } else grounded = false;
    }
    if (grounded && !wasGrounded && fallSpeed > 5) api.impact = Math.max(api.impact, fallSpeed);
    api.speed = Math.hypot(velocity.x, velocity.z);
    api.grounded = grounded;
    api.state = swimming ? 'swim' : !grounded ? (velocity.y > 0 ? 'jump' : 'fall') : api.speed < 0.3 ? 'idle' : api.speed > (o.walkSpeed + o.runSpeed) / 2 ? 'run' : 'walk';
  }

  // ---- animation: poses as channel arrays, blended by weights, then smoothed ---------------------------------------------------------------------
  function locomotion(out, move, run, ph) {
    const s = Math.sin(ph), c = Math.cos(ph);
    const A = (0.42 + 0.45 * run) * move, K = 0.65 + 0.75 * run;
    const breathe = Math.sin(t * 2.1) * 0.012 * (1 - move);
    out[C.bodyY] = 0.95 - 0.05 * run * move + move * (0.035 + 0.045 * run) * (Math.abs(c) - 0.5) + breathe * 0.5;
    out[C.pitch] = 0.06 * move + 0.16 * run * move; out[C.roll] = 0;
    out[C.spine] = 0.04 * run * move + breathe; out[C.twist] = -0.12 * s * A; out[C.head] = -0.1 * run * move;
    out[C.lThigh] = -A * s - 0.05 * run * move; out[C.lKnee] = move * (0.1 + K * Math.max(0, c)) + 0.04;
    out[C.rThigh] = A * s - 0.05 * run * move; out[C.rKnee] = move * (0.1 + K * Math.max(0, -c)) + 0.04;
    out[C.lFoot] = -0.35 * out[C.lThigh] - 0.45 * out[C.lKnee] + 0.08 * move; out[C.rFoot] = -0.35 * out[C.rThigh] - 0.45 * out[C.rKnee] + 0.08 * move;
    const a = (0.75 + 0.2 * run) * A;
    out[C.lArm] = a * s + 0.03; out[C.rArm] = -a * s + 0.03;
    out[C.lArmOut] = 0.07 + 0.06 * (1 - move) + Math.sin(t * 2.1) * 0.01 * (1 - move); out[C.rArmOut] = -out[C.lArmOut];
    out[C.lElbow] = -(0.2 + 1.15 * run * move + 0.25 * move) - Math.max(0, -s) * 0.3 * move; out[C.rElbow] = -(0.2 + 1.15 * run * move + 0.25 * move) - Math.max(0, s) * 0.3 * move;
  }
  function airPose(out, rising) {
    out[C.bodyY] = 0.95; out[C.pitch] = 0.05; out[C.roll] = 0; out[C.spine] = -0.05; out[C.twist] = 0; out[C.head] = 0.1;
    out[C.lThigh] = -0.75; out[C.lKnee] = 1.1; out[C.lFoot] = -0.2; out[C.rThigh] = rising ? 0.15 : -0.3; out[C.rKnee] = rising ? 0.5 : 0.8; out[C.rFoot] = 0;
    out[C.lArm] = -0.5; out[C.rArm] = -0.3; out[C.lArmOut] = 0.55; out[C.rArmOut] = -0.55; out[C.lElbow] = -0.5; out[C.rElbow] = -0.6;
  }
  function swimPose(out, ph, move) {
    const s = Math.sin(ph), c = Math.cos(ph);
    out[C.bodyY] = 1.0; out[C.pitch] = 0.35 + 0.95 * move; out[C.roll] = 0.12 * s * move; out[C.spine] = -0.1; out[C.twist] = 0.15 * s; out[C.head] = -0.25 - 0.6 * move;
    out[C.lThigh] = 0.25 * Math.sin(ph * 2) - 0.1; out[C.rThigh] = -0.25 * Math.sin(ph * 2) - 0.1; out[C.lKnee] = 0.3; out[C.rKnee] = 0.3; out[C.lFoot] = 0.6; out[C.rFoot] = 0.6;
    out[C.lArm] = -Math.PI * 0.5 - 1.6 * s * (0.4 + move); out[C.rArm] = -Math.PI * 0.5 + 1.6 * s * (0.4 + move);   // crawl: arms over and through
    out[C.lArmOut] = 0.25 + 0.2 * c; out[C.rArmOut] = -0.25 + 0.2 * c; out[C.lElbow] = -0.3 - 0.3 * Math.max(0, c); out[C.rElbow] = -0.3 - 0.3 * Math.max(0, -c);
  }
  function sitPose(out) {
    out[C.bodyY] = 0.95; out[C.pitch] = -0.1; out[C.roll] = 0; out[C.spine] = 0.05; out[C.twist] = 0; out[C.head] = 0.05;
    out[C.lThigh] = -1.45; out[C.rThigh] = -1.45; out[C.lKnee] = 1.35; out[C.rKnee] = 1.35; out[C.lFoot] = -0.1; out[C.rFoot] = -0.1;
    out[C.lArm] = -0.95; out[C.rArm] = -0.95; out[C.lArmOut] = 0.15; out[C.rArmOut] = -0.15; out[C.lElbow] = -0.55; out[C.rElbow] = -0.55;
  }
  const mix = (a, b, k) => { for (let i = 0; i < NCH; i++) a[i] += (b[i] - a[i]) * k; };

  function animate(dt) {
    t += dt;
    const seated = !!api.vehicle;
    const moveT = seated ? 0 : THREE.MathUtils.clamp(api.speed / o.walkSpeed, 0, 1);
    const runT = seated ? 0 : THREE.MathUtils.clamp((api.speed - o.walkSpeed) / (o.runSpeed - o.walkSpeed), 0, 1);
    w.move = damp(w.move, moveT, 8, dt); w.run = damp(w.run, runT, 6, dt);
    w.air = damp(w.air, !seated && !grounded && !swimming ? 1 : 0, 10, dt);
    w.swim = damp(w.swim, swimming && !seated ? 1 : 0, 5, dt); w.sit = seated ? 1 : damp(w.sit, 0, 10, dt);
    const stride = swimming ? 2.2 : 1.45 + 1.1 * w.run;                           // metres per full cycle (two steps)
    const prev = phase;
    phase += (Math.max(api.speed, swimming ? 0.8 : 0) * dt / stride) * Math.PI * 2;
    // a footstep each time a foot passes under the body
    if (grounded && !seated && api.speed > 0.6 && Math.floor(phase / Math.PI) !== Math.floor(prev / Math.PI)) {
      lastStepSide ^= 1;
      if (o.onStep) o.onStep(lastStepSide ? 'left' : 'right', api.speed);
      const au = o.audio;
      if (au && (au.step || au.footstep)) {
        const sf = o.waterLevel != null && position.y < o.waterLevel ? 'water' : surfaceAt(position.x, position.z);
        au.step ? au.step(sf, api.speed, position) : au.footstep(sf, position, 0.45 + 0.4 * w.run);
      }
    }
    locomotion(target, w.move, w.run, phase);
    if (w.air > 0.001) { airPose(tmpPose, velocity.y > 0); mix(target, tmpPose, w.air); }
    if (w.swim > 0.001) { swimPose(tmpPose, phase, THREE.MathUtils.clamp(api.speed / o.swimSpeed, 0, 1)); mix(target, tmpPose, w.swim); }
    if (w.sit > 0.001) { sitPose(tmpPose); mix(target, tmpPose, w.sit); }
    for (let i = 0; i < NCH; i++) pose[i] = damp(pose[i], target[i], 26, dt);
    body.position.y = pose[C.bodyY]; body.rotation.set(pose[C.pitch], 0, pose[C.roll]);
    spine.rotation.set(pose[C.spine], pose[C.twist], 0); head.rotation.x = pose[C.head];
    const L = limbs.l, Rr = limbs.r;
    L.hip.rotation.x = pose[C.lThigh]; L.kn.rotation.x = pose[C.lKnee]; L.ft.rotation.x = pose[C.lFoot];
    Rr.hip.rotation.x = pose[C.rThigh]; Rr.kn.rotation.x = pose[C.rKnee]; Rr.ft.rotation.x = pose[C.rFoot];
    L.sh.rotation.set(pose[C.lArm], 0, pose[C.lArmOut]); L.el.rotation.x = pose[C.lElbow];
    Rr.sh.rotation.set(pose[C.rArm], 0, pose[C.rArmOut]); Rr.el.rotation.x = pose[C.rElbow];
  }

  // ---- vehicles -----------------------------------------------------------------------------------------------------------------------------------
  function followSeat() {
    const v = api.vehicle; if (!v || !v.seat) return;
    v.seat.updateWorldMatrix(true, false);
    v.seat.matrixWorld.decompose(position, seatQ, v3);
    root.quaternion.copy(seatQ);
    api.heading = v.heading;
  }
  function enter(v) {
    if (!v || api.vehicle || (v.driver && v.driver !== api)) return false;
    if (v.setDriver && v.setDriver(api) === false) return false;
    api.vehicle = v; velocity.set(0, 0, 0); api.speed = 0; api.state = 'drive'; grounded = true;
    followSeat();
    return true;
  }
  function exit() {
    const v = api.vehicle; if (!v) return false;
    if (v.setDriver) v.setDriver(null);
    api.vehicle = null;
    v3.set(1.9, 0, 0.2);                                                  // out of the driver's door, the vehicle's left
    (v.object || root).localToWorld(v3);
    teleport(v3.x, v3.z);
    api.heading = v.heading || 0;
    return true;
  }
  function teleport(x, z, y) {
    position.set(x, Number.isFinite(y) ? y : heightAt(x, z), z);
    position.y = Number.isFinite(y) ? unembedAt(x, z, y) : topAt(x, z);
    velocity.set(0, 0, 0); grounded = true; syncSkin(0);
  }
  function snap() {
    position.y = Number.isFinite(position.y) ? unembedAt(position.x, position.z, position.y) : topAt(position.x, position.z);
    if (velocity.y < 0) velocity.y = 0;
    grounded = true;
    syncSkin(0);
  }
  function nearestVehicle() {
    let best = null, bd = 4.2;
    for (const v of scene.userData.lensVehicles || []) { if (v.driver) continue; const d = v.position.distanceTo(position); if (d < bd) { bd = d; best = v; } }
    return best;
  }

  function update(dt, camera) {
    dt = Math.min(dt, 0.1);
    api.impact = 0;
    api.active = !gate || !!gate();
    if (!api.active) { input.consume('use'); input.consume('jump'); }   // presses made in a menu do not fire when play resumes
    if (input.consume('use')) { if (api.vehicle) exit(); else { const v = nearestVehicle(); if (v) enter(v); } }
    if (api.vehicle) { input.consume('jump'); followSeat(); animate(dt); syncSkin(dt); return; }
    const n = Math.ceil(dt / (1 / 60)); const h = dt / n;
    for (let i = 0; i < n; i++) step(h, camera);
    if (api.impact > 0 && o.audio && o.audio.sfx && o.audio.sfx.play) o.audio.sfx.play('land', { at: position, volume: Math.min(1, 0.25 + api.impact / 16) });
    yQ.setFromAxisAngle(UP, api.heading); root.quaternion.copy(yQ);
    animate(dt); syncSkin(dt);
  }
  // the HD body stands where the hero is, turned as it is, in its state ('sit' in a vehicle; idle / walk / run it reads from the speed). Its own ground
  // snapping is undone, so it leaves the ground when the hero jumps even if it was made with snap on.
  function syncSkin(dt) {
    if (!skin) return;
    const air = api.state === 'jump' || api.state === 'fall' || api.state === 'swim';
    skin.object.position.copy(position); skin.object.quaternion.copy(root.quaternion);
    skin.update(dt, { speed: api.vehicle ? 0 : api.speed, state: api.vehicle ? 'sit' : air ? api.state : undefined, grounded: !!api.vehicle || grounded, vy: api.vehicle ? 0 : velocity.y });
    skin.object.position.copy(position);
  }
  function dispose() {
    disposed = true;
    if (skin) { if (ownSkin) { skin.object.removeFromParent(); skin.dispose?.(); } else if (addedSkin) skin.object.removeFromParent(); }
    scene.remove(root); geos.forEach(g => g.dispose()); Object.values(M).forEach(m => m.dispose());
    if (!o.input) input.dispose();
    const l = scene.userData.lensCharacters; if (l) l.splice(l.indexOf(api), 1);
  }
  // ---- an HD body in place of the simple one: a figure.js body, a model.js glTF (or the Promise loadModel gives), or figure options ({ kind, seed, ... },
  // figure.js loaded only then). The hero moves it and tells it what it is doing; it animates itself (foot IK, look, blinks, mouth). The simple one hides.
  let skin = null, ownSkin = false, addedSkin = false, disposed = false;
  let resolveReady = null;
  api.ready = new Promise((r) => { resolveReady = r; });
  const useBody = (b) => {
    if (!b || !b.object || disposed) { if (b && ownSkin && disposed) b.dispose?.(); resolveReady?.(api); return; }
    skin = b; api.body = b; body.visible = false;
    if (!b.object.parent) { scene.add(b.object); addedSkin = true; }
    b.object.scale.setScalar(o.scale); syncSkin(0);
    resolveReady?.(api);
  };
  const keepSimple = (e) => {
    body.visible = true;
    console.warn('lens-character: the body did not load; keeping the simple one', e);
    resolveReady?.(api);
  };
  const GLB_PRESETS = {
    human_explorer: 'human_explorer', explorer: 'human_explorer', human_male: 'human_explorer', human: 'human_explorer',
    human_runner: 'human_runner', runner: 'human_runner', human_female: 'human_runner',
    human_guardian: 'human_guardian', warrior: 'human_guardian', guardian: 'human_guardian',
    ue5_manny: 'ue5_manny', manny: 'ue5_manny',
    ue5_quinn: 'ue5_quinn', quinn: 'ue5_quinn',
    ue5_training: 'ue5_training', training: 'ue5_training',
    hyperrig_guardian: 'hyperrig_guardian',
    universal_mannequin: 'universal_mannequin',
    soldier: 'soldier', michelle: 'michelle', xbot: 'xbot', robot: 'robot',
  };
  const glbSpec = typeof o.body === 'string' && (GLB_PRESETS[o.body] || (/\.gl(b|tf)(\?|$)/i.test(o.body) || /^https?:\/\//i.test(o.body) ? o.body : null));
  const wantHD = o.body === undefined ? (typeof window !== 'undefined') : (o.body !== false && o.body !== 'simple');
  const footGroundAt = (x, z) => Math.max(supportAt(x, z, position.y), position.y - o.stepHeight);
  const hex = (v) => (typeof v === 'number' ? '#' + v.toString(16).padStart(6, '0') : v);
  // Hide legacy primitive capsule doll from frame 0 while the HD character loads so there is never a low-poly flash-then-pop-in
  if ((o.body && typeof o.body.then === 'function') || (o.body && o.body.object) || glbSpec || wantHD) body.visible = false;
  if (o.body && typeof o.body.then === 'function') o.body.then(useBody, keepSimple);
  else if (o.body && o.body.object) useBody(o.body);
  else if (glbSpec) {
    import('./assets.js').then(({ loadCharacter }) => {
      if (disposed) return;
      ownSkin = true;
      return loadCharacter(glbSpec, {
        scene, height: 1.8, heightAt: footGroundAt, snap: false, shadows: o.shadows,
        sky: scene.userData.lensSky, position: [root.position.x, root.position.y, root.position.z],
      });
    }).then(useBody, keepSimple);
  } else if (wantHD) {
    const figOpts = (o.body && typeof o.body === 'object') ? o.body : {
      kind: 'human', seed: 7, detail: 'medium',
      outfit: { shirt: 'short', trousers: 'long', belt: true, boots: true },
      colors: { skin: hex(colors.skin), shirt: hex(colors.shirt), trousers: hex(colors.pants), boots: hex(colors.shoes), hair: hex(colors.hair) },
    };
    import('./figure.js').then(({ createFigure }) => {
      if (disposed) return;
      ownSkin = true;
      useBody(createFigure({ seed: 7, detail: 'medium', shadows: o.shadows, ...figOpts, heightAt: footGroundAt, snap: false, position: [root.position.x, root.position.y, root.position.z] }));
    }, keepSimple);
  } else {
    resolveReady?.(api);
  }

  animate(0);
  return api;
}
