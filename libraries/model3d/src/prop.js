/**
 * lens-model3d/prop.js: a model made by make3d.mjs, placed in a scene with its colliders and simple interactivity by kind, for three.js r160 and later.
 *
 * Loads <name>.glb with its <name>.json, adds its colliders to a collide.js world (or a physics.js world), and lets it be handled: light props (mass up to
 * carryMax) are picked up, carried and thrown; heavy things are pushed and slide to a stop; vehicles give a seat to sit in (driving stays vehicle.js);
 * characters and creatures load through lens-graphics model.js on their automatic skeleton (prop.body walks, hits, dies and talks like any body).
 *
 *   import { createProp } from './assets/models/prop.js';
 *   const crate = await createProp({ scene, url: 'assets/models/crate.glb', world, position: [2, 0, -3] });
 *   const wolf = await createProp({ scene, url: 'assets/models/wolf.glb', world, heightAt });   // rigged: wolf.body
 *   // on the use key:  const what = crate.interact(camera)   -> 'pickUp' | 'drop' | 'push' | 'enter' | null
 *   crate.throw(camera.getWorldDirection(v), 9);              // while held; crate.push(dir, 300) for heavy ones (impulse, N s)
 *   // every frame:
 *   crate.update(dt); wolf.body.update(dt, { speed: 1.2 });
 *
 * Options: scene (required), url (.glb; its .json is fetched beside it), info (the json object, to skip the fetch), world (collide.js world: colliders are added
 * there and thrown props bounce off it), physics (physics.js: a Rapier body instead of the built-in motion; the page's import map must name Rapier), position
 * ([x, y, z]: default on the ground at 0), heading (radians), heightAt ((x, z) => ground y, default 0), showColliders (false: orange wireframes), carryMax (25 kg),
 * carryOffset ([0, -0.3, -1.4]: where a carried prop sits in the holder's frame), shadows (true), loadModel (model.js loadModel for rigged files: default
 * import('lens-graphics/model.js')), loader (a GLTFLoader).
 * Returned (a Promise of): { object (move or place this), info, kind, mass, colliders (Group of collider meshes), canCarry, heavy, held (holder or null),
 *   velocity (Vector3), body (rigged models: the model.js body), seat () -> world Vector3 (vehicles), interact(holder) -> what it did, pickUp(holder),
 *   drop(), throw(dir, speed = 8), push(dir, impulse), update(dt), dispose() }.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const G = 9.81, UP = new THREE.Vector3(0, 1, 0);
let ids = 0;
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

function colliderMesh(c, mat) {
  let g, m;
  if (c.type === 'box') g = new THREE.BoxGeometry(...c.size);
  else if (c.type === 'cylinder') g = new THREE.CylinderGeometry(c.radius, c.radius, c.height, 16);
  else if (c.type === 'sphere') g = new THREE.SphereGeometry(c.radius, 12, 8);
  else if (c.type === 'capsule' && c.start) {
    const a = new THREE.Vector3(...c.start), b = new THREE.Vector3(...c.end);
    m = new THREE.Mesh(new THREE.CapsuleGeometry(c.radius, a.distanceTo(b), 4, 12), mat);
    m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, b.sub(a).normalize()); return m;
  } else g = new THREE.CapsuleGeometry(c.radius, Math.max(0.01, c.height - 2 * c.radius), 4, 12);
  m = new THREE.Mesh(g, mat); m.position.fromArray(c.position); m.rotation.y = c.rotation || 0; return m;
}

// A four-legged rig: model.js measures every file against a standing A-pose, so a horizontal spine is driven by animator.js directly with plan 'quadruped'.
async function quadruped(url, info, opts) {
  const [{ mapBones }, { createAnimator }] = await Promise.all([import('lens-graphics/model.js'), import('lens-graphics/animator.js')]);
  const gltf = await (opts.loader || new GLTFLoader()).loadAsync(url);
  const object = new THREE.Group(); object.add(gltf.scene); object.name = info.name;
  let mesh = null; gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = opts.shadows !== false; o.frustumCulled = false; mesh = mesh || o; } });
  const p = opts.position || [0, 0, 0]; object.position.set(p[0], 0, p[2]); object.rotation.y = opts.heading || 0;
  if (opts.heightAt) object.position.y = opts.heightAt(p[0], p[2]);
  opts.scene.add(object); object.updateMatrixWorld(true);
  const bones = mapBones(gltf.scene, info.rig.boneMap);
  const animator = createAnimator({ root: object, bones, plan: 'quadruped', heightAt: opts.heightAt || null, seed: opts.seed ?? 1 });
  return { object, mesh, skeleton: mesh?.skeleton, bones, animator, kind: 'model', height: info.size[1], get state() { return animator.state; }, get dead() { return animator.dead; },
    update: (dt, o) => animator.update(dt, o), setState: (n, o) => animator.setState(n, o), mouth: (v) => animator.mouth(v), blink: () => animator.blink(),
    react: (k, d, s) => animator.react(k, d, s), die: (d) => animator.die(d), revive: () => animator.revive(), head: () => bones.head, dispose: () => animator.dispose?.() };
}

export async function createProp(opts = {}) {
  const { scene, world, physics } = opts;
  const url = opts.url, info = opts.info || await (await fetch(url.replace(/\.glb$/i, '.json'))).json();
  const heightAt = opts.heightAt || (() => 0), carryMax = opts.carryMax ?? 25, tag = `prop${++ids}`;
  const kind = info.kind, mass = info.mass || 50, rigged = Boolean(info.rig);
  let object, body = null;
  if (rigged && info.rig.plan !== 'quadruped') {
    const loadModel = opts.loadModel || (await import('lens-graphics/model.js')).loadModel;
    body = await loadModel(url, { scene, height: info.size[1], heightAt: opts.heightAt, bones: info.rig.boneMap, position: opts.position, heading: opts.heading, shadows: opts.shadows });
    object = body.object;
  } else if (rigged) body = await quadruped(url, info, opts), object = body.object;
  else {
    const gltf = await (opts.loader || new GLTFLoader()).loadAsync(url);
    object = new THREE.Group(); object.add(gltf.scene); object.name = info.name;
    gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = opts.shadows !== false; } });
    const p = opts.position || [0, 0, 0];
    object.position.set(p[0], p[1] ?? heightAt(p[0], p[2]), p[2]); object.rotation.y = opts.heading || 0;
    scene.add(object);
  }
  // colliders: meshes in the model's frame, children of the object so they move with it (collide.js re-reads dynamic ones at every query)
  const mat = new THREE.MeshBasicMaterial({ color: 0xff7700, wireframe: true, transparent: true, opacity: 0.6 });
  const colliders = new THREE.Group(); colliders.visible = Boolean(opts.showColliders); object.add(colliders);
  for (const c of info.colliders || []) colliders.add(colliderMesh(c, mat));
  object.updateMatrixWorld(true);
  const canCarry = !rigged && mass <= carryMax && kind !== 'building' && kind !== 'vehicle', heavy = !rigged && !canCarry && kind !== 'building';
  const movable = canCarry || heavy;
  let handles = [];
  const addToWorld = () => { if (world && !handles.length) handles = colliders.children.map((m) => world.add(m, { tag, dynamic: movable || rigged })); };
  const removeFromWorld = () => { if (world) handles.forEach((h) => world.remove(h)); handles = []; };
  addToWorld();
  // physics.js route: a compound body on a hidden twin of the colliders, copied onto the object every frame
  let entry = null, twin = null;
  if (physics && !rigged) {
    twin = colliders.clone(); twin.visible = false; twin.position.copy(object.position); twin.quaternion.copy(object.quaternion); scene.add(twin);
    const vol = (info.size[0] * info.size[1] * info.size[2]) || 1;
    entry = physics.add(twin, { type: movable ? 'dynamic' : 'fixed', density: mass / vol / 2, friction: 0.7 });
  }
  const self = {
    object, info, kind, mass, colliders, canCarry, heavy, held: null, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), body, airborne: false,
    seat() { return info.seat ? object.localToWorld(new THREE.Vector3(...info.seat)) : null; },
    interact(holder) {
      if (self.held) { self.drop(); return 'drop'; }
      if (canCarry) { self.pickUp(holder); return 'pickUp'; }
      if (kind === 'vehicle' && info.seat) return 'enter';
      if (heavy && holder) { holder.getWorldDirection(_v); _v.y = 0; self.push(_v.normalize(), mass * 1.2); return 'push'; }
      return null;
    },
    pickUp(holder) {
      if (!canCarry || !holder) return false;
      self.held = holder; removeFromWorld(); self.velocity.set(0, 0, 0); self.spin.set(0, 0, 0);
      if (entry) entry.body.setBodyType(physics.RAPIER.RigidBodyType.KinematicPositionBased, true);
      return true;
    },
    drop() { if (!self.held) return; self.held = null; self.airborne = true; addToWorld(); if (entry) entry.body.setBodyType(physics.RAPIER.RigidBodyType.Dynamic, true); },
    throw(dir, speed = 8) {
      if (!self.held) return;
      self.drop(); self.velocity.copy(dir).normalize().multiplyScalar(speed); self.velocity.y += speed * 0.25;
      self.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6);
      if (entry) entry.body.setLinvel(self.velocity, true), entry.body.setAngvel(self.spin, true);
    },
    push(dir, impulse) {
      if (!movable) return;
      self.velocity.addScaledVector(_v.copy(dir).setY(0).normalize(), impulse / mass);
      if (entry) entry.body.applyImpulse(_v.multiplyScalar(impulse), true);
    },
    update(dt) {
      if (rigged) return;
      dt = Math.min(dt, 0.05);
      if (self.held) {
        const o = opts.carryOffset || [0, -0.3, -1.4];
        self.held.updateMatrixWorld(); object.position.copy(_v.set(o[0], o[1], o[2]).applyMatrix4(self.held.matrixWorld));
        self.held.getWorldQuaternion(_q); _e.setFromQuaternion(_q, 'YXZ'); object.rotation.set(0, _e.y, 0);
        if (entry) entry.body.setNextKinematicTranslation(object.position);
        return;
      }
      if (entry) { object.position.copy(twin.position); object.quaternion.copy(twin.quaternion); return; }
      const v = self.velocity, p = object.position, ground = heightAt(p.x, p.z);
      if (!self.airborne && v.lengthSq() < 1e-6 && p.y <= ground + 1e-3) return;
      v.y -= G * dt; p.addScaledVector(v, dt);
      if (self.spin.lengthSq() > 1e-4) { _q.setFromAxisAngle(_v.copy(self.spin).normalize(), self.spin.length() * dt); object.quaternion.premultiply(_q); }
      if (world) {
        const r = Math.max(0.1, Math.min(info.size[0], info.size[2]) / 2);
        const res = world.resolveCircle(p, r, info.size[1], { velocity: v, filter: (s) => s.tag !== tag });
        if (res.hit) { v.x *= 0.5; v.z *= 0.5; self.spin.multiplyScalar(0.6); }
      }
      if (p.y <= ground) {                                        // land: bounce a little, slide with friction, settle upright
        p.y = ground; if (v.y < -1.5) v.y *= -0.25; else v.y = 0;
        const sp = Math.hypot(v.x, v.z), f = Math.max(0, sp - 0.6 * G * dt);
        if (sp > 0) { v.x *= f / sp; v.z *= f / sp; }
        self.spin.multiplyScalar(0.8);
        _e.setFromQuaternion(object.quaternion, 'YXZ'); _q.setFromEuler(_e.set(0, _e.y, 0)); object.quaternion.slerp(_q, Math.min(1, dt * 10));
        if (v.y === 0 && f === 0 && self.spin.lengthSq() < 0.01) { self.airborne = false; self.spin.set(0, 0, 0); object.quaternion.copy(_q); }
      } else self.airborne = true;
    },
    dispose() { removeFromWorld(); if (entry) physics.remove(entry); twin?.removeFromParent(); body?.dispose?.(); object.removeFromParent(); mat.dispose(); },
  };
  return self;
}
