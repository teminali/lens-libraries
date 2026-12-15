/**
 * lens-graphics/character.js: a third-person hero that walks, runs, sprints, crouches, jumps, swims, drives, shoves props, falls limp and gets up again,
 * for three.js r160 and later.
 *
 * One call gives an HD body (figure.js; a primitive one only for headless tests) and a character controller on any terrain you describe with a height
 * function: WASD or arrows relative to the camera, Shift runs, Shift tapped twice and held sprints, C or Ctrl crouches (a lower capsule; stays down under a
 * low ceiling), Space jumps (coyote time after an edge, buffered before landing, higher while held), air control, slopes (too steep slides you down), steps
 * and stairs up to 0.55 m that the body rises over smoothly, ground snapping down hills and stairs, swimming below a water level with a surface bob, hard
 * landings that slow you, and falls too hard to land that drop the body into a ragdoll (ragdoll.js) that gets up by itself. die / hit / knockdown use the
 * same ragdoll. Props ({ object, mass }) are shoved with a lean and both hands on them. E (or F) gets into the nearest lens-graphics vehicle within 4 m and
 * out again. No physics engine needed (the `move` hook lets Rapier take over the feet).
 *
 *   import { createCharacter } from 'lens-graphics/character.js';
 *   import { createFollowCamera } from 'lens-graphics/camera.js';
 *   const heightAt = (x, z) => 4 * Math.sin(x * 0.05) * Math.cos(z * 0.04);   // your ground height, metres (or terrain.heightAt)
 *   const stairs = [0, 1, 2, 3, 4].map(i => new THREE.Box3(new THREE.Vector3(-1, -5, 4 + i * 0.4), new THREE.Vector3(1, heightAt(0, 4) + 0.2 * (i + 1), 12)));
 *   const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()); crate.position.set(3, heightAt(3, 3) + 0.5, 3); scene.add(crate);
 *   const hero = createCharacter({ scene, heightAt, position: [0, 0, 0], colliders: stairs, props: [{ object: crate, mass: 40 }] });
 *   const cam = createFollowCamera({ camera, target: hero, heightAt, dom: renderer.domElement });
 *   // every frame (vehicles first, then the hero, then the camera, then the view):
 *   hero.update(dt, camera);  cam.update(dt);  hero.updateView(dt, camera, cam);
 *   hero.input.set({ forward: 1, run: true, sprint: true });                  // or drive it from code (set(null) gives the keys back)
 *   hero.gesture('wave'); hero.play('cheer'); hero.setView('first');           // gestures; 'third' | 'first' | 'free' (V cycles)
 *   hero.hit(bulletDir, 0.5); hero.knockdown(blastDir, 1.5); hero.die(dir); hero.revive();   // flinch / fall over and get up / limp until revived
 * Stairs and steps need nothing special: any Box3 / world top up to stepHeight (0.55 m) above the feet is walked onto (the body rises smoothly), and walking
 * down snaps to the next step; taller boxes are walls (jump onto them). Stairs = a list of Box3 steps, each rise <= 0.55 m (0.15-0.25 m looks right).
 *
 * Options (all optional except scene and heightAt): position ([0, ground, 0]; a Vector3, [x, y, z] or {x, y, z}; snapped up onto the ground), heading
 * (radians, 0 faces +Z), walkSpeed (3.2 m/s), runSpeed (7.5), sprintSpeed (10), crouchSpeed (1.7), swimSpeed (2.6), jumpSpeed (7.5 m/s up), gravity (24),
 * jumpHold (0.85: gravity while Space is held rising), jumpCut (1.9: gravity once released, after 0.1 s), fallGravity (1.12), coyoteTime (0.12 s), jumpBuffer
 * (0.15 s), acceleration (12: how fast speed follows the stick), airControl (0.3), turnSpeed (12; x0.3 swimming), maxSlope (46 degrees), stepHeight (0.55 m),
 * stepSmoothing (16: how fast the body catches up with a step, 1/s), crouchHeight (1.15 m capsule), hardLanding (11 m/s: a heavier landing slows you for
 * landTime 0.42 s), fallRagdoll (16 m/s: landing faster goes limp and gets up; null never), ragdoll (true: a ragdoll for an HD body with standard bones;
 * false none; or createRagdoll options { gravity, friction, stiffness... }), getUpDelay (0.9 s still before it gets up), knockdownAt (1: hit strength that
 * knocks down), props ([]: things to shove, read live: { object (a Mesh / Object3D standing on the ground), mass (40 kg), radius (a ball / barrel: rolls) |
 * box ([x, y, z] m; default the object's bounding box), friction (5), static } or a physics.js entry { object, body } that gets impulses), mass (80 kg: the
 * hero's, against props), waterLevel (null: no water; a y to swim below), colliders ([]: THREE.Sphere {center, radius} and THREE.Box3 {min, max} you bump
 * into and can stand on; the array is read every frame), world (null: a lens-graphics/collide.js createCollisionWorld(); the hero is a body in it (solid: false
 * leaves it out) and slides along its trunks and
 * walls and stands on its low tops), input (a createInput() to share; default: its own, listening to the keyboard), keyboard (true), active (null: () => bool;
 * while false the hero ignores its input and stands, e.g. () => !menuOpen), ui (a lens ui.js createGameUI: the same as active: () => ui.playing), scale (1),
 * colors ({ skin, shirt, pants, shoes, hair }), shadows (true),
 * body (an HD body in place of the simple one: defaults to an HD sculpted figure.js explorer in browsers; pass a studio-rigged GLB preset string
 * 'mech' | 'mech_slim' | 'training_dummy' | 'soldier' | 'michelle' | 'xbot' | 'robot' (or a .glb URL) to load
 * a rigged .glb + 46-clip CC0 mocap via assets.js with automatic figure.js fallback; or figure options { kind: 'elder', seed: 4, outfit: {...} }, a body
 * createFigure() made, or a loadModel() Promise; pass 'simple' or false only for headless tests),
 * audio (a createAudio(): footsteps through audio.step(surface, speed, position) (or an older audio's footstep(surface, position, volume)), a 'land' thud
 * through audio.sfx after a fall), surfaceAt ((x, z) => surface name for the footsteps: 'grass', 'sand', 'rock'...; default: the biome of a lens terrain.js
 * in the scene, else 'grass'), onStep ((foot, speed) => {}), move (null: a function (position, delta, dt) => ({ grounded }) that moves the feet position
 * itself, e.g. Rapier's KinematicCharacterController; it replaces the built-in ground, collider and prop resolution).
 * The body is told the state each frame: body.update(dt, { state: 'sprint' | 'crouch' | 'land' | 'swim' | 'jump' | 'fall' | 'sit' | undefined (idle / walk /
 * run from the speed), speed, grounded, vy }); while limp or getting up the ragdoll overrides the bones after it.
 * Returned: { object, position, velocity, heading, speed, state ('idle'|'walk'|'run'|'sprint'|'crouch'|'jump'|'fall'|'land'|'swim'|'drive'|'ragdoll'|'getup'|
 * 'dead'), grounded, crouched, sprinting, pushing (0..1), dead, impact (landing speed, one frame), body (the HD body once it is there, else undefined),
 * ragdoll (its createRagdoll, once the body is there), ready (Promise: the body is there), vehicle, input, props, active (false while `active` / `ui` holds
 * it), update(dt, camera), enter(vehicle), exit(), teleport(x, z, y?), snap(), die(dir?, strength = 1), revive(), hit(dir, strength = 0.5, point?) -> part
 * name | 'knockdown', knockdown(dir?, strength = 1) -> bool, getUp() (stand up now), gesture(name | null, { duration, loop }) -> seconds ('wave' 'cheer'
 * 'clap' 'talk' 'point' 'shrug' 'nod' 'shake' 'salute' 'bow' 'think' 'victory': upper body over the legs' motion; queued while the body loads), play(name, opts)
 * -> seconds (a gesture, else the animator state or a loaded body's clip), view ('third' | 'first' | 'free'), setView(mode), updateView(dt, camera, followCam)
 * (call after followCam.update(dt): 'first' puts the camera at the eyes, 'free' flies it with WASD, Space up, C down, Shift fast while the hero waits, a
 * 0.3 m sphere that stops at world walls and colliders and stays above the ground; the follow camera's drag still aims both; 'third' is camera.js
 * createFollowCamera: give it the same world (createFollowCamera({ camera, target: hero, heightAt, world })) so it pulls in at walls), dispose() }. A wrong setup (colliders not an array, a prop without object, a heightAt that gives NaN, a
 * stepHeight in centimetres, setView without updateView) logs a console.warn naming the fix.
 *
 * Also exported: createInput({ dom, keyboard, mouse }) -> { forward, right, run, sprint, crouch, jump, use, fire, set(state|null), press(name), consume(name),
 * dispose() }: the shared WASD/arrows + Shift + C/Ctrl + Space + E + mouse button scheme that vehicles read too, so walking and driving feel the same.
 */
import * as THREE from 'three';
import { createRagdoll, solveTwoBoneIK } from './ragdoll.js';

const KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump', KeyE: 'use', KeyF: 'use',
  KeyC: 'crouch', ControlLeft: 'crouch', ControlRight: 'crouch' };
const EDGES = ['jump', 'use', 'fire'];

/** Keyboard + mouse state, or values set from code. forward/right are -1..1; run/jump/use/fire/crouch/sprint are held flags; consume('jump') is true once
 *  per press. Sprint from the keys: tap Shift twice and hold it. */
export function createInput({ dom, keyboard = true, mouse = true } = {}) {
  const held = new Set(); const pressed = new Set(); let manual = null, lastShift = -1, sprintLatch = false;
  const el = dom || (typeof window !== 'undefined' ? window : null);
  const typing = e => e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
  const kd = e => {
    const k = KEYS[e.code]; if (!k || typing(e)) return;
    if (k === 'run' && !held.has('run')) { const t = now(); if (t - lastShift < 0.32) sprintLatch = true; lastShift = t; }
    if (!held.has(k)) pressed.add(k); held.add(k); if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  };
  const ku = e => { const k = KEYS[e.code]; if (k) held.delete(k); if (k === 'run') sprintLatch = false; };
  const md = e => { if (e.button === 0) { if (!held.has('fire')) pressed.add('fire'); held.add('fire'); } };
  const mu = e => { if (e.button === 0) held.delete('fire'); };
  const blur = () => { held.clear(); sprintLatch = false; };
  const win = typeof window !== 'undefined' ? window : null;
  if (el && keyboard) { el.addEventListener('keydown', kd); el.addEventListener('keyup', ku); }
  if (el && mouse) { el.addEventListener('mousedown', md); el.addEventListener('mouseup', mu); }
  if (win) win.addEventListener('blur', blur);
  const flag = k => (manual ? !!manual[k] : held.has(k));
  return {
    get forward() { return manual ? THREE.MathUtils.clamp(manual.forward || 0, -1, 1) : (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0); },
    get right() { return manual ? THREE.MathUtils.clamp(manual.right || 0, -1, 1) : (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0); },
    get run() { return flag('run') || (manual ? !!manual.sprint : false); }, get jump() { return flag('jump'); }, get use() { return flag('use'); }, get fire() { return flag('fire'); },
    get crouch() { return flag('crouch'); }, get sprint() { return manual ? !!manual.sprint : sprintLatch && held.has('run'); },
    /** Drive from code: { forward, right, run, sprint, crouch, jump, use, fire }. A flag turning true counts as a press. null hands control back to the keys. */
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
const toVec3 = (p, out) => (Array.isArray(p) ? (p.length === 2 ? out.set(p[0] || 0, NaN, p[1] || 0) : out.set(p[0] || 0, p[1] ?? NaN, p[2] || 0)) : p ? out.set(p.x || 0, p.y ?? NaN, p.z || 0) : out.set(0, NaN, 0));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const angleDamp = (a, b, k, dt) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * (1 - Math.exp(-k * dt)); };

// pose channels, blended as plain numbers
const C = { bodyY: 0, pitch: 1, roll: 2, spine: 3, twist: 4, head: 5, lThigh: 6, lKnee: 7, lFoot: 8, rThigh: 9, rKnee: 10, rFoot: 11, lArm: 12, lArmOut: 13, lElbow: 14, rArm: 15, rArmOut: 16, rElbow: 17 };
const NCH = 18;
const SIDES = [1, 0, -1];

export function createCharacter(opts = {}) {
  const o = {
    heading: 0, walkSpeed: 3.2, runSpeed: 7.5, sprintSpeed: 10, crouchSpeed: 1.7, swimSpeed: 2.6, jumpSpeed: 7.5, gravity: 24, acceleration: 12, airControl: 0.3,
    turnSpeed: 12, maxSlope: 46, stepHeight: 0.55, stepSmoothing: 16, crouchHeight: 1.15, coyoteTime: 0.12, jumpBuffer: 0.15, jumpHold: 0.85, jumpCut: 1.9,
    fallGravity: 1.12, hardLanding: 11, landTime: 0.42, fallRagdoll: 16, ragdoll: true, getUpDelay: 0.9, knockdownAt: 1, props: [], mass: 80,
    waterLevel: null, colliders: [], world: null, input: null, keyboard: true, scale: 1, shadows: true,
    audio: null, surfaceAt: null, onStep: null, move: null, active: null, ui: null, ...opts,
  };
  const gate = o.active || (o.ui ? () => o.ui.playing : null);
  const surfaceAt = (x, z) => { if (o.surfaceAt) return o.surfaceAt(x, z); const t = scene.userData.lensTerrain; const b = t && t.biomeAt ? t.biomeAt(x, z) : 'grass'; return BIOME_SURFACE[b] || b; };
  const colors = { skin: 0xc68e6a, shirt: 0x2f6f8f, pants: 0x3b3f4a, shoes: 0x2a211c, hair: 0x2b1d14, ...(opts.colors || {}) };
  const { scene, heightAt } = o;
  if (!scene || typeof heightAt !== 'function') throw new Error('createCharacter needs { scene, heightAt(x, z) }');
  const input = o.input || createInput({ keyboard: o.keyboard });
  // a wrong setup says how to fix it (and keeps working where it can)
  if (!Array.isArray(o.colliders)) { console.warn('createCharacter: colliders must be an array of THREE.Box3 / THREE.Sphere, e.g. colliders: [new THREE.Box3(min, max)]'); o.colliders = o.colliders ? [o.colliders] : []; }
  if (!Array.isArray(o.props)) { console.warn('createCharacter: props must be an array like [{ object: crateMesh, mass: 40 }]'); o.props = o.props ? [o.props] : []; }
  if (o.props.some(p => !p || !p.object)) console.warn('createCharacter: every prop needs { object } (a Mesh standing on the ground), e.g. props: [{ object: crateMesh, mass: 40 }]');
  if (!('forward' in input) || !('right' in input)) console.warn('createCharacter: input must be a character.js createInput() (forward, right, run, jump, consume)');
  { const h0 = heightAt(0, 0); if (!Number.isFinite(h0)) console.warn('createCharacter: heightAt(0, 0) returned ' + h0 + '; heightAt must be (x, z) => ground height in metres (e.g. terrain.heightAt)'); }
  if (o.stepHeight > 1) console.warn('createCharacter: stepHeight is in metres (0.55 climbs stairs); ' + o.stepHeight + ' lets the hero walk up walls');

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
  const R = 0.32 * o.scale, HS = 1.8 * o.scale, HC = o.crouchHeight * o.scale;
  // the hero is a body in the world: animals, agents and other heroes bump into it, it never collides with itself, and it leaves the world while driving
  const bodyThing = o.world && o.world.add && o.solid !== false ? { get x() { return position.x; }, get z() { return position.z; }, get y() { return position.y; }, radius: R, height: HS, get active() { return !api.vehicle; } } : null;
  const bodyHandle = bodyThing ? o.world.add(bodyThing, { body: true, tag: 'hero' }) : null;
  let H = HS;
  let grounded = true, coyote = 0, jumpBuf = 0, phase = 0, t = 0, lastStepSide = 0, swimming = false;
  let crouched = false, sprinting = false, jumping = false, jumpT = 0, landT = 0, visY = 0, visV = 0, onTerrain = true;
  let viewKey = null;
  let rag = null, ragState = null, dead = false, pushW = 0, pushT = 0, pushProp = null;   // ragState: null | 'ragdoll' | 'getup'
  const pushAt = new THREE.Vector3(), pushN = new THREE.Vector3(), propStates = new Map(), rayO = new THREE.Vector3(), rayD = new THREE.Vector3(0, 1, 0);
  const rayOpts = { radius: R * 0.8, ground: false }, propFoot = new THREE.Vector3(), propVel = new THREE.Vector3(), propRes = { step: 0.2, velocity: propVel, self: bodyThing };
  const pose = new Float32Array(NCH), target = new Float32Array(NCH), tmpPose = new Float32Array(NCH);
  const w = { move: 0, run: 0, air: 0, swim: 0, sit: 0, crouch: 0 };
  const v3 = new THREE.Vector3(), camF = new THREE.Vector3(), wish = new THREE.Vector3(), delta = new THREE.Vector3(), seatQ = new THREE.Quaternion(), yQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

  const api = {
    object: root, position, velocity, input, heading: o.heading, speed: 0, state: 'idle', grounded: true, impact: 0, vehicle: null, active: true,
    colliders: o.colliders, world: o.world, props: o.props, crouched: false, sprinting: false, pushing: 0, dead: false, ragdoll: null,
    cameraHeight: 1.55 * o.scale, cameraDistance: 5.5 * o.scale,
    update, enter, exit, teleport, snap, dispose, die, hit, knockdown, revive, getUp, play, gesture, setView, updateView, view: 'third',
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
  const resOpts = { step: o.stepHeight, velocity, self: bodyThing };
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
    if (o.world) o.world.resolveCircle(position, R, H, resOpts);                 // slides: the velocity into a wall is removed
  }

  // room to stand up from a crouch: nothing between the crouched head and the standing head
  function canStand() {
    const lo = position.y + HC - 0.05, hi = position.y + HS, rr = R * 0.9;
    for (const c of o.colliders) {
      if (c.min && c.max) { if (c.min.y > position.y + 0.3 && c.min.y < hi && position.x > c.min.x - rr && position.x < c.max.x + rr && position.z > c.min.z - rr && position.z < c.max.z + rr) return false; }
      else if (c.center) { const b = c.center.y - c.radius; if (b > position.y + 0.3 && b < hi && Math.hypot(position.x - c.center.x, position.z - c.center.z) < c.radius + rr) return false; }
    }
    if (o.world && o.world.raycast) { rayO.set(position.x, lo, position.z); const h = o.world.raycast(rayO, rayD, hi - lo, rayOpts); if (h && !h.ground) return false; }
    return true;
  }

  function step(dt, camera) {
    // where the stick points, relative to the camera's view (or the world: forward = +Z when there is no camera)
    const live = api.active && api.view !== 'free', f = live ? input.forward : 0, r = live ? input.right : 0;
    if (camera) { camera.getWorldDirection(camF); camF.y = 0; if (camF.lengthSq() < 1e-6) camF.set(0, 0, 1); camF.normalize(); } else camF.set(0, 0, 1);
    wish.set(camF.x * f - camF.z * r, 0, camF.z * f + camF.x * r);    // right = forward x up
    if (wish.lengthSq() > 1) wish.normalize();
    const moving = wish.lengthSq() > 0.0025;

    const ground = heightAt(position.x, position.z);
    swimming = o.waterLevel != null && ground < o.waterLevel - 1.3 * o.scale && position.y < o.waterLevel - (swimming ? 1.05 : 1.25) * o.scale;   // (hysteresis: the bob never drops you out)
    // crouch (held; stays down under a low ceiling), sprint (only on the ground, moving, not crouched), the slow-down after a hard landing
    if (live && input.crouch && !swimming) crouched = true; else if (crouched && canStand()) crouched = false;
    H = crouched ? HC : HS;
    sprinting = live && !!input.sprint && grounded && !crouched && !swimming && moving;
    landT = Math.max(0, landT - dt);
    let spd = swimming ? o.swimSpeed : crouched ? o.crouchSpeed : sprinting ? o.sprintSpeed : live && input.run ? o.runSpeed : o.walkSpeed;
    if (landT > 0) spd *= 0.3 + 0.7 * (1 - landT / o.landTime) ** 2;
    if (pushW > 0.05 && pushProp) spd = Math.min(spd, pushProp.pushSpeed);

    // slope: uphill direction and steepness under the feet
    const e = 0.35, gx = (heightAt(position.x + e, position.z) - heightAt(position.x - e, position.z)) / (2 * e), gz = (heightAt(position.x, position.z + e) - heightAt(position.x, position.z - e)) / (2 * e);
    const steep = Math.hypot(gx, gz);
    let slow = 1;
    if (moving && grounded && steep > 0.05) slow = 1 - THREE.MathUtils.clamp(((wish.x * gx + wish.z * gz) / Math.max(steep, 1e-4)) * steep * 0.35, 0, 0.45);

    const k = grounded || swimming ? o.acceleration : o.acceleration * o.airControl;
    velocity.x = damp(velocity.x, wish.x * spd * slow, k, dt);
    velocity.z = damp(velocity.z, wish.z * spd * slow, k, dt);
    if (moving) api.heading = angleDamp(api.heading, Math.atan2(wish.x, wish.z), o.turnSpeed * (swimming ? 0.3 : sprinting ? 0.75 : 1), dt);

    // too steep: no climbing it, and it slides you down
    const onFloor = grounded && onTerrain && Math.abs(position.y - ground) < 0.05;
    if (onFloor && steep > maxTan) {
      const ux = gx / steep, uz = gz / steep, up = velocity.x * ux + velocity.z * uz;
      if (up > 0) { velocity.x -= ux * up; velocity.z -= uz * up; }
      velocity.x -= ux * o.gravity * 0.6 * dt; velocity.z -= uz * o.gravity * 0.6 * dt;
    }

    // jump: buffered a moment before landing, allowed a moment after leaving an edge (coyote time), higher while Space is held (variable height)
    if (input.consume('jump')) jumpBuf = o.jumpBuffer;
    jumpBuf -= dt; coyote = grounded ? o.coyoteTime : coyote - dt; jumpT += dt;
    if (swimming) {
      const floatY = o.waterLevel - 1.3 * o.scale + 0.05 * o.scale * Math.sin(t * 1.7) + 0.02 * o.scale * Math.sin(t * 3.1 + 1);   // the surface bob
      velocity.y += ((floatY - position.y) * 6 - velocity.y * 3) * dt;
      if (live && input.jump && position.y > floatY - 0.2) velocity.y = Math.max(velocity.y, 1.6);  // a stroke up: climbs out at the shore
      grounded = false; jumpBuf = 0; jumping = false;
    } else if (jumpBuf > 0 && coyote > 0 && landT < o.landTime * 0.5 && !(onFloor && steep > maxTan * 1.2)) {
      velocity.y = o.jumpSpeed; grounded = false; coyote = 0; jumpBuf = 0; jumping = true; jumpT = 0;
      if (crouched && canStand()) crouched = false;
    } else {
      const g = velocity.y > 0 && jumping ? (live && input.jump ? o.jumpHold : jumpT > 0.1 ? o.jumpCut : 1) : velocity.y < 0 ? o.fallGravity : 1;
      velocity.y -= o.gravity * g * dt;
    }

    delta.copy(velocity).multiplyScalar(dt);
    const wasGrounded = grounded, wasTerrain = onTerrain, fallSpeed = -velocity.y, y0 = position.y;
    if (o.move) {
      const res = o.move(position, delta, dt) || {};
      grounded = !!res.grounded; if (grounded && velocity.y < 0) velocity.y = 0;
    } else {
      position.add(delta);
      pushOut();
      if (o.props && o.props.length) pushProps(dt);
      const g = supportAt(position.x, position.z, position.y);
      const snap = wasGrounded && velocity.y <= 0 && !swimming ? o.stepHeight : 0;   // stick to the ground walking downhill and down stairs
      if (position.y <= g + snap) {
        position.y = g; if (velocity.y < 0) velocity.y = 0; grounded = true;
      } else grounded = false;
      onTerrain = Math.abs(position.y - heightAt(position.x, position.z)) < 1e-3;
      // a step up or down moved the feet at once: the body follows smoothly (visual only)
      if (grounded && wasGrounded && !(onTerrain && wasTerrain)) { const dy = position.y - y0 - delta.y; if (Math.abs(dy) > 0.02) visY = THREE.MathUtils.clamp(visY - dy, -0.8, 0.8); }
    }
    if (grounded) jumping = false;
    if (grounded && !wasGrounded && fallSpeed > 5) {
      api.impact = Math.max(api.impact, fallSpeed);
      if (o.fallRagdoll != null && fallSpeed > o.fallRagdoll && rag) {          // a fall too hard to land: the body goes limp, then gets up
        knockdown(v3.set(Math.sin(api.heading), 0, Math.cos(api.heading)), 0.35 + (fallSpeed - o.fallRagdoll) * 0.04, { fall: fallSpeed });
        return;
      }
      if (fallSpeed > o.hardLanding) landT = o.landTime * Math.min(1.6, fallSpeed / o.hardLanding);
    }
    api.speed = Math.hypot(velocity.x, velocity.z);
    api.grounded = grounded;
    api.state = swimming ? 'swim' : !grounded ? (velocity.y > 0 ? 'jump' : 'fall') : landT > o.landTime * 0.35 ? 'land' : crouched ? 'crouch' : api.speed < 0.3 ? 'idle'
      : sprinting && api.speed > (o.runSpeed + o.sprintSpeed) / 2 - 0.4 ? 'sprint' : api.speed > (o.walkSpeed + o.runSpeed) / 2 ? 'run' : 'walk';
  }

  // ---- props you shove: { object, mass, radius | box: [x, y, z] } moved here, or a physics.js entry ({ body }) given impulses ---------------------------
  function propState(p) {
    let st = propStates.get(p);
    if (st) return st;
    const ob = p.object, box = p.box || p.size;
    let hx = 0.5, hy = 0.5, hz = 0.5, radius = p.radius || 0;
    if (box) { hx = box[0] / 2; hy = box[1] / 2; hz = box[2] / 2; }
    else if (!radius && ob) { const bb = new THREE.Box3().setFromObject(ob), sz = bb.getSize(new THREE.Vector3()); hx = sz.x / 2; hy = sz.y / 2; hz = sz.z / 2; if (p.body) radius = Math.max(hx, hz); }
    if (radius && !box) hy = p.height ? p.height / 2 : radius;
    const mass = p.mass ?? 40;
    st = { hx, hy, hz, radius, mass, vx: 0, vz: 0, wy: 0, yaw: ob ? ob.rotation.y : 0, roll: 0, pushSpeed: o.walkSpeed * THREE.MathUtils.clamp(1.6 * o.mass / (o.mass + mass), 0.2, 0.85), physics: !!(p.body && p.body.applyImpulse) };
    propStates.set(p, st);
    return st;
  }
  // the hero's circle against a prop's footprint: fills pushN (prop -> hero) and pushAt (the touching point), returns the overlap in metres
  function propOverlap(p, st) {
    const ob = p.object, dx = position.x - ob.position.x, dz = position.z - ob.position.z;
    if (st.radius) { const d = Math.hypot(dx, dz), pen = st.radius + R - d; if (pen <= 0) return 0; pushN.set(dx / (d || 1), 0, dz / (d || 1)); pushAt.set(ob.position.x + pushN.x * st.radius, 0, ob.position.z + pushN.z * st.radius); return pen; }
    const c = Math.cos(st.yaw), s = Math.sin(st.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c;
    const qx = THREE.MathUtils.clamp(lx, -st.hx, st.hx), qz = THREE.MathUtils.clamp(lz, -st.hz, st.hz);
    let nx = lx - qx, nz = lz - qz, d = Math.hypot(nx, nz), pen;
    if (d > 1e-6) { if (d >= R) return 0; nx /= d; nz /= d; pen = R - d; }
    else { const fx = st.hx - Math.abs(lx), fz = st.hz - Math.abs(lz); if (fx < fz) { nx = Math.sign(lx) || 1; nz = 0; pen = fx + R; } else { nx = 0; nz = Math.sign(lz) || 1; pen = fz + R; } }
    pushN.set(nx * c + nz * s, 0, -nx * s + nz * c);
    pushAt.set(ob.position.x + qx * c + qz * s, 0, ob.position.z - qx * s + qz * c);
    return pen;
  }
  function pushProps(dt) {
    let touching = null;
    for (const p of o.props) {
      if (!p || !p.object) continue;
      const st = propState(p), ob = p.object;
      if (position.y >= ob.position.y + st.hy - o.stepHeight || position.y + H < ob.position.y - st.hy) continue;   // on top of it, or under it
      const pen = propOverlap(p, st); if (pen <= 0) continue;
      const into = -(velocity.x * pushN.x + velocity.z * pushN.z);
      if (st.physics) {                                                           // a Rapier body: stop at it and shove it
        position.x += pushN.x * pen; position.z += pushN.z * pen;
        if (into > 0) { velocity.x += pushN.x * into; velocity.z += pushN.z * into; const j = o.mass * into * 0.5; p.body.applyImpulse({ x: -pushN.x * j, y: 0, z: -pushN.z * j }, true); }
      } else {
        const share = st.mass >= 2000 || p.static ? 0 : o.mass / (o.mass + st.mass) * (into > 0 ? 1 : 0.3);
        ob.position.x -= pushN.x * pen * share; ob.position.z -= pushN.z * pen * share;
        position.x += pushN.x * pen * (1 - share); position.z += pushN.z * pen * (1 - share);
        if (into > 0) {
          velocity.x += pushN.x * into * (1 - share); velocity.z += pushN.z * into * (1 - share);
          const pv = into * share; st.vx = -pushN.x * pv; st.vz = -pushN.z * pv;
          if (!st.radius) { const ax = pushAt.x - ob.position.x, az = pushAt.z - ob.position.z; st.wy += (ax * -pushN.z - az * -pushN.x) * pv * 1.2 / (st.hx * st.hx + st.hz * st.hz + 0.1) * dt * 8; }
        }
      }
      if (into > 0.2 || pen > 0.02) touching = p;
    }
    pushProp = touching ? propStates.get(touching) : pushProp;
    if (touching) { pushT = 0.15; pushProp.at = pushProp.at || new THREE.Vector3(); pushProp.at.copy(pushAt); pushProp.n = pushProp.n || new THREE.Vector3(); pushProp.n.copy(pushN); pushProp.top = touching.object.position.y + propStates.get(touching).hy; }
  }
  // every prop coasts, slows by friction, sits on the ground, rolls (spheres) or turns (boxes), and is kept out of colliders, the world and other props
  function moveProps(dt) {
    const props = o.props; if (!props || !props.length) return;
    for (let i = 0; i < props.length; i++) {
      const p = props[i]; if (!p || !p.object) continue;
      const st = propState(p); if (st.physics) continue;
      const ob = p.object, fr = Math.exp(-(p.friction ?? 5) * dt);
      ob.position.x += st.vx * dt; ob.position.z += st.vz * dt; st.vx *= fr; st.vz *= fr;
      if (!st.radius) { st.yaw += st.wy * dt; st.wy *= Math.exp(-6 * dt); ob.rotation.y = st.yaw; }
      for (let j = i + 1; j < props.length; j++) {                                // props against each other (circles)
        const q = props[j]; if (!q || !q.object) continue; const sq = propState(q); if (sq.physics) continue;
        const ra = st.radius || Math.min(st.hx, st.hz) * 1.15, rb = sq.radius || Math.min(sq.hx, sq.hz) * 1.15;
        const dx = q.object.position.x - ob.position.x, dz = q.object.position.z - ob.position.z, d = Math.hypot(dx, dz), pen = ra + rb - d;
        if (pen > 0 && d > 1e-5) { const wa = sq.mass / (st.mass + sq.mass), nx = dx / d, nz = dz / d; ob.position.x -= nx * pen * wa; ob.position.z -= nz * pen * wa; q.object.position.x += nx * pen * (1 - wa); q.object.position.z += nz * pen * (1 - wa);
          const rv = (st.vx - sq.vx) * nx + (st.vz - sq.vz) * nz; if (rv > 0) { st.vx -= nx * rv * wa; st.vz -= nz * rv * wa; sq.vx += nx * rv * (1 - wa); sq.vz += nz * rv * (1 - wa); } }
      }
      const rr = st.radius || Math.min(st.hx, st.hz);
      if (o.world) { propFoot.set(ob.position.x, ob.position.y - st.hy, ob.position.z); propVel.set(st.vx, 0, st.vz); o.world.resolveCircle(propFoot, rr, st.hy * 2, propRes); ob.position.x = propFoot.x; ob.position.z = propFoot.z; st.vx = propVel.x; st.vz = propVel.z; }
      for (const c of o.colliders) {
        if (!c.center || c === p) continue;
        const dx = ob.position.x - c.center.x, dz = ob.position.z - c.center.z, d = Math.hypot(dx, dz), min = c.radius * 0.9 + rr;
        if (d < min && d > 1e-5 && Math.abs(c.center.y - ob.position.y) < c.radius + st.hy) { ob.position.x = c.center.x + dx / d * min; ob.position.z = c.center.z + dz / d * min; st.vx *= 0.3; st.vz *= 0.3; }
      }
      const gy = heightAt(ob.position.x, ob.position.z);
      ob.position.y = gy + st.hy - 0.01;
      if (st.radius && !p.box) {                                                // a ball rolls: turn about the axis across its motion
        const sp = Math.hypot(st.vx, st.vz); if (sp > 1e-3) { v3.set(st.vz / sp, 0, -st.vx / sp); yQ.setFromAxisAngle(v3, sp * dt / st.radius); ob.quaternion.premultiply(yQ); }
      }
    }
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
    w.air = damp(w.air, !seated && !grounded && !swimming ? 1 : 0, 10, dt); w.crouch = damp(w.crouch, crouched && !seated ? 1 : 0, 10, dt);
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
    if (w.crouch > 0.001) { const c = w.crouch; target[C.bodyY] -= 0.32 * c; target[C.pitch] += 0.3 * c; target[C.lThigh] -= 0.75 * c; target[C.rThigh] -= 0.75 * c; target[C.lKnee] += 1.2 * c; target[C.rKnee] += 1.2 * c; target[C.lFoot] -= 0.4 * c; target[C.rFoot] -= 0.4 * c; }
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

  // ---- ragdoll: limp on death, a knockdown or a fall too hard to land; a procedural get-up hands the body back to the animator ------------------------
  const _imp = new THREE.Vector3(), _hp = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _ax = new THREE.Vector3();
  const _hl = new THREE.Vector3(), _hr = new THREE.Vector3(), _pl = new THREE.Vector3(), _pr = new THREE.Vector3(), _sh = new THREE.Vector3(), _hf = new THREE.Vector3();
  const dirOf = (d, out) => (d && d.isVector3 ? out.copy(d) : Array.isArray(d) ? out.set(d[0] || 0, d[1] || 0, d[2] || 0) : out.set(-Math.sin(api.heading), 0, -Math.cos(api.heading)));
  /** Knock the hero over: dir (world, the way the blow travels; default from the front), strength (1 = a hard shove). Gets up by itself unless dead. */
  function knockdown(dir, strength = 1, ko = {}) {
    if (!rag || api.vehicle) return false;
    dirOf(dir, _imp); _imp.y = 0; if (_imp.lengthSq() < 1e-6) _imp.set(0, 0, -1); _imp.normalize().multiplyScalar(2.5 + 3 * strength); _imp.y = 0.6 + 0.4 * strength;
    if (rag.mode === 'ragdoll') { rag.hit(rag.point('chest', _hp), _imp); return true; }
    v3.copy(velocity); if (ko.fall) v3.y = -Math.min(ko.fall, 30) * 0.18; else v3.y = Math.min(0, velocity.y);
    rag.start(_imp, null, { velocity: v3 });
    ragState = 'ragdoll'; velocity.set(0, 0, 0); api.speed = 0; jumping = false; crouched = false; H = HS; visY = 0; visV = 0;
    api.state = dead ? 'dead' : 'ragdoll';
    return true;
  }
  /** Die: the body goes limp, pushed along dir. Without a ragdoll-able body the body's own death plays. revive() stands it up again. */
  function die(dir, strength = 1) {
    if (dead) return; dead = true; api.dead = true;
    if (api.vehicle) exit();
    if (!knockdown(dir, strength) && skin && skin.die) { dirOf(dir, _imp); skin.die(_imp); }
    api.state = 'dead';
  }
  function revive() {
    if (!dead) return; dead = false; api.dead = false;
    if (!rag && skin && skin.revive) skin.revive();
    if (!ragState) api.state = 'idle';
  }
  /** A blow: dir (world, the way it travels), strength (0..1 a flinch; at knockdownAt (1) and over the hero goes down), point (world; default the chest). */
  function hit(dir, strength = 0.5, point) {
    if (dead) return null;
    if (rag && strength >= o.knockdownAt) { knockdown(dir, strength); return 'knockdown'; }
    dirOf(dir, _imp); if (_imp.lengthSq() < 1e-6) return null; _imp.normalize();
    if (rag) { _imp.multiplyScalar(4.2 * strength); return rag.hit(point || skin.bones.chest.getWorldPosition(_hp), _imp) || 'hit'; }
    if (skin && skin.react) skin.react('hit', _imp, strength);
    return 'hit';
  }
  /** Stand up now from a ragdoll (normally automatic after getUpDelay at rest; after die(), call revive() first). */
  function getUp() {
    if (!rag || ragState !== 'ragdoll' || dead) return false;
    const res = rag.getUp(); if (!res) return false;
    position.copy(res.position); api.heading = res.heading; ragState = 'getup'; api.state = 'getup';
    return true;
  }
  function ragdollTick(dt) {
    if (ragState === 'ragdoll') {
      if (rag.mode === 'ragdoll' && rag.time > 0) { position.x = rag.pelvis.x; position.z = rag.pelvis.z; position.y = Math.min(rag.pelvis.y, supportAt(position.x, position.z, rag.pelvis.y)); }
      if (!dead && (rag.resting > o.getUpDelay || rag.time > 6)) getUp();
    } else if (ragState === 'getup' && rag.mode === 'off') { ragState = null; grounded = true; }
    velocity.set(0, 0, 0); api.speed = 0; api.grounded = true;
    api.state = dead ? 'dead' : ragState || 'idle';
  }

  // ---- gestures and clips: forwarded to the body's animator ---------------------------------------------------------------------------------------------
  /** hero.gesture('wave' | 'cheer' | 'clap' | 'talk' | 'point' | 'shrug' | 'nod' | 'shake' | 'salute' | 'bow' | 'think' | 'victory', { duration, loop }): an
   *  upper-body gesture over whatever the legs do; gesture(null) ends it. Returns its length in seconds (0 when unknown or no animated body). */
  function gesture(name, opts) {
    if (!skin) { pendingPlay = ['gesture', name, opts]; return 0; }                // the body is still loading: played when it arrives
    const a = skin.animator;
    if (a && a.gesture) return a.gesture(name, opts) || 0;
    if (skin.play) return skin.play(name, opts) || 0;
    console.warn(`hero.gesture('${name}'): this body has no gesture layer (use the default figure.js body or a loadModel body with an animator)`); return 0;
  }
  /** hero.play(name, opts): a gesture name plays the gesture; another name sets the animator state (or plays a loaded body's clip). */
  function play(name, opts) {
    if (!skin) { pendingPlay = ['play', name, opts]; return 0; }
    const a = skin.animator;
    if (a && a.play) return a.play(name, opts) || 0;
    if (skin.play) return skin.play(name, opts) || 0;
    if (a && a.setState) { a.setState(name, opts); return 0; }
    console.warn(`hero.play('${name}'): this body cannot play animations`); return 0;
  }
  // ---- views: 'third' (the follow camera), 'first' (the hero's eyes), 'free' (fly the camera; the hero waits) -----------------------------------------------
  const VIEWS = ['third', 'first', 'free'], eye = new THREE.Vector3(), lookDir = new THREE.Vector3(), flyPos = new THREE.Vector3(), flyR = new THREE.Vector3();
  let viewCalled = -1, viewWarned = false, viewMiss = 0, savedNear = 0, flyInit = false;
  /** setView('third' | 'first' | 'free') (V cycles them with the keyboard on). Needs hero.updateView(dt, camera, followCam) after followCam.update(dt). */
  function setView(mode) {
    if (!VIEWS.includes(mode)) { console.warn(`hero.setView('${mode}'): use 'third', 'first' or 'free'`); return api.view; }
    if (mode === 'free' && api.view !== 'free') flyInit = false;
    api.view = mode; viewCalled = Math.min(viewCalled, 0);
    return mode;
  }
  function updateView(dt, camera, follow) {
    viewCalled = 1;
    if (!camera) return;
    if (api.view === 'third') { if (savedNear) { camera.near = savedNear; savedNear = 0; camera.updateProjectionMatrix(); } return; }
    const yaw = follow ? follow.yaw : Math.atan2(-camera.getWorldDirection(lookDir).x, -lookDir.z);
    const pitch = follow ? (api.view === 'first' ? follow.pitch - 0.32 : follow.pitch) : 0;
    lookDir.set(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    if (api.view === 'first') {
      if (!savedNear && camera.near > 0.05) { savedNear = camera.near; camera.near = 0.05; camera.updateProjectionMatrix(); }
      const hb = skin && skin.bones && skin.bones.head;
      if (hb) { hb.updateWorldMatrix(true, false); eye.setFromMatrixPosition(hb.matrixWorld); eye.y += 0.09 * o.scale; }
      else eye.set(position.x, position.y + visY + 1.62 * o.scale, position.z);
      eye.x += Math.sin(api.heading) * 0.13 * o.scale; eye.z += Math.cos(api.heading) * 0.13 * o.scale;   // in front of the face
      camera.position.copy(eye);
    } else {
      if (!flyInit) { flyPos.copy(camera.position); flyInit = true; }
      const live = api.active, sp = (live && input.run ? 24 : 8) * dt;
      flyR.set(-lookDir.z, 0, lookDir.x).normalize();
      eye.copy(flyPos);
      if (live) flyPos.addScaledVector(lookDir, input.forward * sp).addScaledVector(flyR, input.right * sp).y += ((input.jump ? 1 : 0) - (input.crouch ? 1 : 0)) * sp;
      flyCollide(eye);
      camera.position.copy(flyPos);
    }
    camera.lookAt(eye.copy(camera.position).add(lookDir));
    camera.updateMatrixWorld();
  }
  // the flying camera is a 0.3 m sphere: it stops at the world's walls (swept), slides out of Box3 / Sphere colliders and stays above the ground
  const FLY_R = 0.3, flyD = new THREE.Vector3(), flyOpts = { radius: FLY_R, ground: false };
  function flyCollide(from) {
    if (o.world && o.world.raycast) {
      flyD.subVectors(flyPos, from); const len = flyD.length();
      if (len > 1e-5) { flyD.divideScalar(len); const h = o.world.raycast(from, flyD, len, flyOpts); if (h && Number.isFinite(h.distance)) flyPos.copy(from).addScaledVector(flyD, Math.max(0, h.distance - 0.02)); }
    }
    for (const c of o.colliders) {
      if (c.min && c.max) {
        const qx = THREE.MathUtils.clamp(flyPos.x, c.min.x, c.max.x), qy = THREE.MathUtils.clamp(flyPos.y, c.min.y, c.max.y), qz = THREE.MathUtils.clamp(flyPos.z, c.min.z, c.max.z);
        const dx = flyPos.x - qx, dy = flyPos.y - qy, dz = flyPos.z - qz, d = Math.hypot(dx, dy, dz);
        if (d >= FLY_R) continue;
        if (d > 1e-6) flyPos.set(qx + dx / d * FLY_R, qy + dy / d * FLY_R, qz + dz / d * FLY_R);
        else {                                                                       // inside: out through the nearest face
          const f = [flyPos.x - c.min.x, c.max.x - flyPos.x, flyPos.y - c.min.y, c.max.y - flyPos.y, flyPos.z - c.min.z, c.max.z - flyPos.z]; let k = 0; for (let i = 1; i < 6; i++) if (f[i] < f[k]) k = i;
          if (k === 0) flyPos.x = c.min.x - FLY_R; else if (k === 1) flyPos.x = c.max.x + FLY_R; else if (k === 2) flyPos.y = c.min.y - FLY_R; else if (k === 3) flyPos.y = c.max.y + FLY_R; else if (k === 4) flyPos.z = c.min.z - FLY_R; else flyPos.z = c.max.z + FLY_R;
        }
      } else if (c.center && c.radius) {
        const d = flyPos.distanceTo(c.center), min = c.radius + FLY_R;
        if (d < min) { if (d > 1e-6) flyPos.sub(c.center).multiplyScalar(min / d).add(c.center); else flyPos.y = c.center.y + min; }
      }
    }
    flyPos.y = Math.max(flyPos.y, heightAt(flyPos.x, flyPos.z) + 0.4);
  }
  if (o.keyboard !== false && typeof window !== 'undefined') {
    viewKey = e => { if (e.code === 'KeyV' && !(e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) setView(VIEWS[(VIEWS.indexOf(api.view) + 1) % 3]); };
    window.addEventListener('keydown', viewKey);
  }

  function update(dt, camera) {
    viewMiss = api.view !== 'third' && viewCalled === 0 ? viewMiss + 1 : 0;
    if (viewMiss > 30 && !viewWarned && (viewWarned = true)) console.warn("hero.setView('" + api.view + "') needs hero.updateView(dt, camera, followCam) every frame, after followCam.update(dt)");
    if (viewCalled > 0) viewCalled = 0;
    dt = Math.min(dt, 0.1);
    api.impact = 0;
    api.active = !gate || !!gate();
    if (!api.active || ragState || dead || api.view === 'free') { input.consume('use'); input.consume('jump'); }   // presses made in a menu (or lying down) do not fire later
    if (input.consume('use')) { if (api.vehicle) exit(); else { const v = nearestVehicle(); if (v) enter(v); } }
    if (api.vehicle) { input.consume('jump'); followSeat(); animate(dt); syncSkin(dt); return; }
    if (ragState || (dead && rag)) ragdollTick(dt);
    else if (!dead) {
      const n = Math.ceil(dt / (1 / 60) - 1e-6) || 1; const h = dt / n;
      for (let i = 0; i < n && !ragState; i++) step(h, camera);
    }
    moveProps(dt);
    pushT -= dt; pushW = damp(pushW, pushT > 0 && !ragState ? 1 : 0, 9, dt); api.pushing = pushW;
    visV += (-o.stepSmoothing * o.stepSmoothing * visY - 2 * o.stepSmoothing * visV) * dt; visY += visV * dt;   // critically damped back to the feet
    if (Math.abs(visY) < 1e-4 && Math.abs(visV) < 1e-3) { visY = 0; visV = 0; }
    api.crouched = crouched; api.sprinting = sprinting && api.state === 'sprint';
    if (api.impact > 0 && o.audio && o.audio.sfx && o.audio.sfx.play) o.audio.sfx.play('land', { at: position, volume: Math.min(1, 0.25 + api.impact / 16) });
    yQ.setFromAxisAngle(UP, api.heading); root.quaternion.copy(yQ);
    animate(dt); syncSkin(dt);
  }
  // the HD body stands where the hero is, turned as it is, in its state (sit / swim / jump / fall / land / crouch / sprint, idle / walk / run read from the
  // speed). Its own ground snapping is undone, so it leaves the ground when the hero jumps even if it was made with snap on. Then the ragdoll layer (limp
  // body, get-up, hit springs) and the push lean override the pose.
  const ANIM_STATE = { jump: 'jump', fall: 'fall', swim: 'swim', land: 'land', crouch: 'crouch', sprint: 'sprint' };
  function syncSkin(dt) {
    if (!skin) return;
    const st = api.vehicle ? 'sit' : ragState || dead ? 'idle' : ANIM_STATE[api.state];
    skin.object.position.copy(position); skin.object.position.y += visY; skin.object.quaternion.copy(root.quaternion);
    skin.update(dt, { speed: api.vehicle || ragState ? 0 : api.speed, state: st, grounded: !!api.vehicle || !!ragState || grounded, vy: api.vehicle || ragState ? 0 : velocity.y });
    skin.object.position.copy(position); skin.object.position.y += visY;
    if (rag && dt > 0) rag.update(dt);
    if (pushW > 0.01 && pushProp && pushProp.at && skin.bones && !ragState) pushLean();
  }
  function leanBone(bone, ang) {                                                 // turn a bone about the hero's left axis (_ax), in world terms
    if (!bone || !bone.parent) return;
    bone.parent.updateWorldMatrix(true, false); bone.parent.getWorldQuaternion(_q1);
    _hf.copy(_ax).applyQuaternion(_q2.copy(_q1).invert());
    bone.quaternion.premultiply(_q2.setFromAxisAngle(_hf, ang));
  }
  // leaning into a prop: spine and chest tip forward, both hands reach for the face being pushed (two-bone IK)
  function pushLean() {
    const b = skin.bones, wgt = pushW;
    if (!b.upperArmL || !b.lowerArmL || !b.handL || !b.upperArmR || !b.lowerArmR || !b.handR) return;
    const fx = Math.sin(api.heading), fz = Math.cos(api.heading);
    _ax.set(fz, 0, -fx);                                                        // the hero's left: lean about it (+ tips forward)
    leanBone(b.spine, 0.16 * wgt); leanBone(b.chest, 0.14 * wgt);
    const top = pushProp.top, at = pushProp.at, n = pushProp.n;
    const hy = Math.min(position.y + 1.12 * o.scale, top - 0.06 * o.scale);
    _hl.set(at.x + n.x * 0.04 + fz * 0.2 * o.scale, hy, at.z + n.z * 0.04 - fx * 0.2 * o.scale);
    _hr.set(at.x + n.x * 0.04 - fz * 0.2 * o.scale, hy, at.z + n.z * 0.04 + fx * 0.2 * o.scale);
    b.upperArmL.getWorldPosition(_sh); _pl.copy(_sh).addScaledVector(_ax, 0.35 * o.scale).add(_hp.set(-fx * 0.25, -0.35, -fz * 0.25));
    solveTwoBoneIK(b.upperArmL, b.lowerArmL, b.handL, _hl, _pl, wgt);
    b.upperArmR.getWorldPosition(_sh); _pr.copy(_sh).addScaledVector(_ax, -0.35 * o.scale).add(_hp.set(-fx * 0.25, -0.35, -fz * 0.25));
    solveTwoBoneIK(b.upperArmR, b.lowerArmR, b.handR, _hr, _pr, wgt);
  }
  function dispose() {
    disposed = true;
    if (bodyHandle) o.world.remove(bodyHandle);
    if (rag) { rag.dispose(); rag = null; }
    if (viewKey) window.removeEventListener('keydown', viewKey);
    if (skin) { if (ownSkin) { skin.object.removeFromParent(); skin.dispose?.(); } else if (addedSkin) skin.object.removeFromParent(); }
    scene.remove(root); geos.forEach(g => g.dispose()); Object.values(M).forEach(m => m.dispose());
    if (!o.input) input.dispose();
    const l = scene.userData.lensCharacters; if (l) l.splice(l.indexOf(api), 1);
  }
  // ---- an HD body in place of the simple one: a figure.js body, a model.js glTF (or the Promise loadModel gives), or figure options ({ kind, seed, ... },
  // figure.js loaded only then). The hero moves it and tells it what it is doing; it animates itself (foot IK, look, blinks, mouth). The simple one hides.
  let skin = null, ownSkin = false, addedSkin = false, disposed = false, pendingPlay = null;
  let resolveReady = null;
  api.ready = new Promise((r) => { resolveReady = r; });
  const useBody = (b) => {
    if (!b || !b.object || disposed) { if (b && ownSkin && disposed) b.dispose?.(); resolveReady?.(api); return; }
    skin = b; api.body = b; body.visible = false;
    if (o.ragdoll !== false && b.bones && b.bones.hips && b.object) {
      try { rag = createRagdoll({ heightAt, world: o.world, colliders: o.colliders, ...(typeof o.ragdoll === 'object' ? o.ragdoll : {}), body: b }); api.ragdoll = rag; }
      catch (e) { rag = null; }                                                    // a body without the standard bones: no ragdoll, die() plays its own death
    }
    if (!b.object.parent) { scene.add(b.object); addedSkin = true; }
    b.object.scale.multiplyScalar(o.scale); syncSkin(0);   // multiply: a people.js body carries its build in its scale
    if (pendingPlay) { const [k, n2, op] = pendingPlay; pendingPlay = null; (k === 'gesture' ? gesture : play)(n2, op); }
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
    mech: 'mech', mech_slim: 'mech_slim', training_dummy: 'training_dummy',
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
      const f = createFigure({ seed: 7, detail: 'medium', shadows: o.shadows, ...figOpts, heightAt: footGroundAt, snap: false, position: [root.position.x, root.position.y, root.position.z] });
      // a people.js body (every adult human in a browser) has its bones only when its parts arrive: the ragdoll and the clips need them, so wait
      return f.ready ? f.ready.then(() => useBody(f)) : useBody(f);
    }).catch(keepSimple);
  } else {
    resolveReady?.(api);
  }

  animate(0);
  return api;
}
