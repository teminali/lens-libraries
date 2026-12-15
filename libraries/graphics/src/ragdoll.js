/**
 * lens-graphics/ragdoll.js: physics on character bodies, for three.js r160 and later: a real ragdoll (limp bodies that fall, tumble and rest on slopes and
 * props, hit springs, a procedural get-up), an older active ragdoll (PD motors, optional Rapier) and analytical two-bone IK.
 *
 * Works on any lens-graphics body with standard bone names (createFigure, loadModel / loadCharacter, hyperrig: { object, mesh, bones: { hips, spine, chest,
 * neck, head, upperArmL, lowerArmL, handL, thighL, shinL, footL, ... R }, animator }). character.js makes one for its hero by itself (hero.die / hit / knockdown).
 *
 *   import { createRagdoll } from 'lens-graphics/ragdoll.js';
 *   const rag = createRagdoll({ body: guard, heightAt, world, colliders });    // world: a collide.js world, colliders: Box3 / Sphere list (both optional)
 *   // every frame, right AFTER guard.update(dt, ...) (the animator poses the bones, the ragdoll then overrides them):
 *   rag.update(dt);
 *   rag.hit(bulletPoint, bulletDir.clone().multiplyScalar(4));                 // a flinch: the struck chain is pushed and springs back
 *   rag.start(shoveDir.clone().multiplyScalar(5), chestPoint, { velocity });   // limp now (death, a hard fall); falls with its momentum
 *   if (rag.mode === 'ragdoll' && rag.resting > 1) { const s = rag.getUp(); guard.object.position.copy(s.position); guard.object.rotation.y = s.heading; }
 *
 * createRagdoll options: body (required), heightAt ((x, z) => ground y; the body rests on its slope), world (null: a collide.js world: trunks, walls, crates,
 *   re-read around the body every 10 steps), colliders (null: an array of THREE.Box3 / THREE.Sphere, read live), gravity (14 m/s^2), friction (0.8: static
 *   below ~39 degrees, sliding above), iterations (8 solver passes a step), drag (0.012 a step), stiffness (1: hit-spring strength), getUpSpeed (1), onGetUp (null:
 *   called when the get-up hands back to the animator).
 * How: 27 Verlet particles at the joints plus virtual points (head top, face, chest and pelvis fronts, finger tips, heels, toes), ~85 constraints (rigid
 *   pelvis, rib cage and head; the spine and neck bend in ranges; knees and elbows hinge one way; hips do not swing far back; limbs stay out of the body),
 *   ground / collider / world contacts with Coulomb friction; bones are written from particle frames relative to the pose they started from. Under 0.05 ms
 *   a frame for one body, no per-frame allocations.
 * Returned: { mode ('off' | 'active' (hit springs) | 'ragdoll' (limp) | 'getup'), resting (seconds it has lain still), time (seconds limp), faceUp, getUpProgress
 *   (0..1), energy, cost (ms of the last update), pelvis (Vector3, world), particles (names), count, constraints,
 *   start(impulse (m/s at point), point? (world; default the chest), { velocity } (the body's own m/s)), hit(point, impulse (m/s)) -> struck part name
 *   (limp: a kick; standing: springs back), getUp() -> { position, heading, faceUp } (where the body will stand: move its object there now) | null,
 *   stop() (straight back to the animator), point(name, out) -> Vector3 (a particle: 'hips', 'chest', 'head', 'wrL', 'anR'...), update(dt), dispose() }.
 *   Get-up: face down it pushes up on its arms, gets a knee under, steps up and stands; face up it sits up, rolls onto a knee and stands; it ends facing
 *   the way its head (face down) or feet (face up) pointed, cross-fading into the animator's idle so nothing pops.
 *
 * Older parts, unchanged:
 *   solveTwoBoneIK(rootBone, midBone, endBone, targetWorld, poleWorld?, weight?) -> boolean: exact law-of-cosines 2-bone IK with a pole (hand plants on
 *     ledges, foot locks, grabs; character.js uses it for the push lean).
 *   createActiveRagdoll({ body, physics?, heightAt?, stiffness: 185, damping: 20, blend: 1, maxTorque: 120, gravity: -20 }): rigid parts tracking the
 *     animated pose through quaternion PD motors, live Rapier capsules + joints when `physics` (physics.js createPhysics()) is given, else a built-in PD solver.
 *     -> { parts, mode ('rapier' | 'pd'), blend, activeBlend, setBlend(v, limb?), impulse(boneOrAll, vec), hit(worldPoint, impulseVec), knockdown(seconds?),
 *     recover(speed?), syncPose(), update(dt), dispose() }
 *       const rag = createActiveRagdoll({ body: hero.body, physics, heightAt }); rag.update(dt);   // after hero.update
 *       rag.impulse('chest', new THREE.Vector3(0, 2, -14)); rag.knockdown(1.6);
 */
import * as THREE from 'three';

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _poleDir = new THREE.Vector3();
const _bendAxis = new THREE.Vector3();
const _midTarget = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qPar = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/**
 * Exact analytical Law-of-Cosines Two-Bone IK with pole vector alignment (e.g. shoulder->elbow->hand or hip->knee->ankle).
 * Operates cleanly in world space and writes back to local bone quaternions, with smooth blend `weight` (0..1).
 */
export function solveTwoBoneIK(rootBone, midBone, endBone, targetWorld, poleWorld = null, weight = 1.0) {
  if (!rootBone || !midBone || !endBone || !targetWorld || weight <= 1e-4) return false;
  weight = clamp(weight, 0, 1);

  rootBone.updateWorldMatrix(true, true);
  rootBone.getWorldPosition(_pA);
  midBone.getWorldPosition(_pB);
  endBone.getWorldPosition(_pC);

  const L1 = _pA.distanceTo(_pB);
  const L2 = _pB.distanceTo(_pC);
  if (L1 < 1e-4 || L2 < 1e-4) return false;

  _v1.subVectors(targetWorld, _pA);
  const rawDist = _v1.length();
  const minD = Math.abs(L1 - L2) + 0.005;
  const maxD = L1 + L2 - 0.005;
  const dist = clamp(rawDist, minD, maxD);
  if (rawDist < 1e-6) _v1.set(0, -1, 0);
  else _v1.divideScalar(rawDist);

  // Law of cosines: angle between root->target and root->mid
  const cosA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Determine bend plane from poleWorld (or preserve current natural bend direction)
  if (poleWorld) {
    _poleDir.subVectors(poleWorld, _pA);
  } else {
    _poleDir.subVectors(_pB, _pA);
  }
  // Project pole perpendicular to root->target
  _poleDir.addScaledVector(_v1, -_poleDir.dot(_v1));
  if (_poleDir.lengthSq() < 1e-6) {
    _poleDir.set(0, 0, 1).addScaledVector(_v1, -_v1.z);
    if (_poleDir.lengthSq() < 1e-6) _poleDir.set(1, 0, 0);
  }
  _poleDir.normalize();

  // Desired world position of the mid joint (elbow / knee)
  _midTarget.copy(_pA).addScaledVector(_v1, L1 * cosA).addScaledVector(_poleDir, L1 * sinA);

  // Rotate rootBone so root->mid aligns with root->midTarget
  _v2.subVectors(_pB, _pA).normalize();
  _v3.subVectors(_midTarget, _pA).normalize();
  _qDelta.setFromUnitVectors(_v2, _v3);

  rootBone.getWorldQuaternion(_qA);
  _qB.copy(_qDelta).multiply(_qA);
  if (weight < 0.999) _qB.slerp(_qA, 1 - weight);
  if (rootBone.parent) {
    rootBone.parent.getWorldQuaternion(_qPar).invert();
    rootBone.quaternion.copy(_qPar).multiply(_qB).normalize();
  } else {
    rootBone.quaternion.copy(_qB).normalize();
  }

  // Recompute mid->end after root rotation, then align mid->end toward targetWorld
  rootBone.updateWorldMatrix(true, true);
  midBone.getWorldPosition(_pB);
  endBone.getWorldPosition(_pC);
  _v2.subVectors(_pC, _pB).normalize();
  _v3.subVectors(targetWorld, _pB).normalize();
  _qDelta.setFromUnitVectors(_v2, _v3);

  midBone.getWorldQuaternion(_qA);
  _qB.copy(_qDelta).multiply(_qA);
  if (weight < 0.999) _qB.slerp(_qA, 1 - weight);
  if (midBone.parent) {
    midBone.parent.getWorldQuaternion(_qPar).invert();
    midBone.quaternion.copy(_qPar).multiply(_qB).normalize();
  } else {
    midBone.quaternion.copy(_qB).normalize();
  }
  midBone.updateWorldMatrix(true, true);
  return true;
}

// Anatomical bone specs: [stdName, parentStd, childHint, massKg, radiusM, maxConeRad, group]
const PART_SPECS = [
  ['hips', null, 'spine', 16, 0.14, 1.4, 'core'],
  ['spine', 'hips', 'chest', 12, 0.13, 0.55, 'core'],
  ['chest', 'spine', 'neck', 16, 0.15, 0.55, 'core'],
  ['head', 'chest', null, 5.0, 0.11, 0.72, 'head'],
  ['upperArmL', 'chest', 'lowerArmL', 3.0, 0.06, 1.35, 'armL'],
  ['lowerArmL', 'upperArmL', 'handL', 2.0, 0.05, 1.25, 'armL'],
  ['upperArmR', 'chest', 'lowerArmR', 3.0, 0.06, 1.35, 'armR'],
  ['lowerArmR', 'upperArmR', 'handR', 2.0, 0.05, 1.25, 'armR'],
  ['thighL', 'hips', 'shinL', 8.0, 0.08, 1.15, 'legL'],
  ['shinL', 'thighL', 'footL', 4.5, 0.06, 1.25, 'legL'],
  ['thighR', 'hips', 'shinR', 8.0, 0.08, 1.15, 'legR'],
  ['shinR', 'thighR', 'footR', 4.5, 0.06, 1.25, 'legR'],
];

/**
 * Creates an Active Ragdoll + Quaternion PD Torque Controller bound to any rigged lens-graphics body.
 */
export function createActiveRagdoll(opts = {}) {
  const o = {
    body: null,
    physics: null,     // optional lens-graphics/physics.js world ({ RAPIER, world })
    heightAt: null,
    stiffness: 185,    // PD proportional angular gain (N*m / rad)
    damping: 20,       // PD derivative angular damping
    blend: 1.0,        // 1.0 = active muscular tracking with physical micro-response; 0.0 = limp ragdoll
    maxTorque: 120,
    gravity: -20,
    ...opts,
  };
  const body = o.body;
  if (!body || !body.bones || body.loaded === false) throw new Error(body && body.ready && body.loaded === false ? 'the body is a people.js person whose parts have not arrived: await body.ready before making its ragdoll' : 'createActiveRagdoll needs { body } with mapped bones');

  const bones = body.bones;
  const RAPIER = o.physics?.RAPIER || null;
  const rWorld = o.physics?.world || null;
  const useRapier = !!(RAPIER && rWorld);

  if (body.object) body.object.updateMatrixWorld(true);

  const parts = [];
  const byName = new Map();
  const rapierJoints = [];
  const rapierBodies = [];

  // Collision group: membership bit 0x0002, filter bit ~0x0002 (collides with world/crates/beams, never self-limb)
  const RAGDOLL_GROUPS = (0x0002 << 16) | (0xFFFF ^ 0x0002);

  for (const [std, parStd, childStd, mass, radius, maxCone, group] of PART_SPECS) {
    const bone = bones[std];
    if (!bone) continue;
    const wPos = bone.getWorldPosition(new THREE.Vector3());
    const wQuat = bone.getWorldQuaternion(new THREE.Quaternion());
    const childBone = childStd ? bones[childStd] : null;
    let segLen = 0.28;
    const localMid = new THREE.Vector3(0, 0.14, 0);
    if (childBone) {
      const cPos = childBone.getWorldPosition(new THREE.Vector3());
      segLen = clamp(wPos.distanceTo(cPos), 0.12, 0.65);
      localMid.subVectors(cPos, wPos).multiplyScalar(0.5).applyQuaternion(wQuat.clone().invert());
    } else if (std === 'head') {
      segLen = 0.22;
      localMid.set(0, 0.11, 0);
    }

    const inertia = Math.max(0.02, mass * (0.25 * radius * radius + (segLen * segLen) / 12));
    const part = {
      name: std,
      parentName: parStd,
      group,
      bone,
      restLocalPos: bone.position.clone(),
      lastAnimPos: bone.position.clone(),
      lastWrittenPos: null,
      mass,
      inertia,
      radius,
      length: segLen,
      maxCone,
      blend: o.blend,
      localMid,
      // World-space dynamic simulation state (used directly by PD solver or synced from Rapier)
      pos: wPos.clone(),
      vel: new THREE.Vector3(),
      quat: wQuat.clone(),
      angVel: new THREE.Vector3(),
      // Target kinematic pose sampled from mocap/IK each frame
      targetPos: wPos.clone(),
      targetQuat: wQuat.clone(),
      // Persistent physical offset in world rotation applied smoothly over mocap during active mode
      physOffset: new THREE.Quaternion(),
      rapierBody: null,
      rapierCollider: null,
    };

    if (useRapier) {
      const rbDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(wPos.x, wPos.y, wPos.z)
        .setRotation({ x: wQuat.x, y: wQuat.y, z: wQuat.z, w: wQuat.w })
        .setLinearDamping(1.2)
        .setAngularDamping(2.0);
      const rb = rWorld.createRigidBody(rbDesc);
      const halfH = Math.max(0.02, segLen * 0.5 - radius);
      const colDesc = RAPIER.ColliderDesc.capsule(halfH, radius)
        .setMass(mass)
        .setFriction(0.65)
        .setRestitution(0.08)
        .setCollisionGroups(RAGDOLL_GROUPS);
      const col = rWorld.createCollider(colDesc, rb);
      part.rapierBody = rb;
      part.rapierCollider = col;
      rapierBodies.push(rb);
    }

    parts.push(part);
    byName.set(std, part);
  }

  // Link parent-child Rapier spherical impulse joints at exact joint anchor positions
  if (useRapier) {
    for (const p of parts) {
      const par = p.parentName ? byName.get(p.parentName) : null;
      if (!par || !par.rapierBody || !p.rapierBody) continue;
      const anchorInParent = p.pos.clone().sub(par.pos).applyQuaternion(par.quat.clone().invert());
      const jData = RAPIER.JointData.spherical(
        { x: anchorInParent.x, y: anchorInParent.y, z: anchorInParent.z },
        { x: 0, y: 0, z: 0 }
      );
      const joint = rWorld.createImpulseJoint(jData, par.rapierBody, p.rapierBody, true);
      rapierJoints.push(joint);
    }
  }

  let globalBlend = o.blend;
  let knockdownTimer = 0;
  let recoverRate = 0;

  const _errQ = new THREE.Quaternion();
  const _invQ = new THREE.Quaternion();
  const _torque = new THREE.Vector3();
  const _stepQ = new THREE.Quaternion();
  const _force = new THREE.Vector3();
  const _parW = new THREE.Quaternion();

  function quatErrorRotVec(targetQ, curQ, out) {
    _invQ.copy(curQ).invert();
    _errQ.copy(targetQ).multiply(_invQ);
    let w = _errQ.w, x = _errQ.x, y = _errQ.y, z = _errQ.z;
    if (w < 0) { w = -w; x = -x; y = -y; z = -z; }
    const s = Math.hypot(x, y, z);
    if (s < 1e-6) return out.set(0, 0, 0);
    const angle = 2 * Math.atan2(s, Math.min(1, w));
    return out.set(x / s, y / s, z / s).multiplyScalar(angle);
  }

  function syncPose() {
    if (body.object) body.object.updateMatrixWorld(true);
    for (const p of parts) {
      p.bone.getWorldPosition(p.pos);
      p.bone.getWorldQuaternion(p.quat);
      p.targetPos.copy(p.pos);
      p.targetQuat.copy(p.quat);
      p.vel.set(0, 0, 0);
      p.angVel.set(0, 0, 0);
      p.physOffset.identity();
      if (p.rapierBody) {
        p.rapierBody.setTranslation({ x: p.pos.x, y: p.pos.y, z: p.pos.z }, true);
        p.rapierBody.setRotation({ x: p.quat.x, y: p.quat.y, z: p.quat.z, w: p.quat.w }, true);
        p.rapierBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
        p.rapierBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
  }

  function setBlend(v, limbOrGroup = null) {
    const val = clamp(Number(v) || 0, 0, 1);
    if (!limbOrGroup) {
      globalBlend = val;
      for (const p of parts) p.blend = val;
    } else {
      for (const p of parts) {
        if (p.name === limbOrGroup || p.group === limbOrGroup) p.blend = val;
      }
    }
  }

  /** Applies a realistic physical linear + rotational impulse to a bone (or 'all' for blast waves). */
  function impulse(boneOrAll, vec) {
    const imp = vec.isVector3 ? vec : new THREE.Vector3(vec[0] || 0, vec[1] || 0, vec[2] || 0);
    const list = boneOrAll === 'all' ? parts : [byName.get(boneOrAll) || byName.get('chest') || parts[0]].filter(Boolean);
    for (const p of list) {
      const dv = imp.clone().divideScalar(Math.max(p.mass, 1));
      p.vel.add(dv);
      // Induce natural off-center torque whip perpendicular to bone up axis
      _axis.set(0, 1, 0).applyQuaternion(p.quat);
      _torque.crossVectors(_axis, dv).multiplyScalar(3.2);
      p.angVel.add(_torque);
      // Temporarily loosen muscular stiffness on the hit limb so impact momentum reads visibly before snapping back
      p.blend = Math.min(p.blend, Math.max(0.28, globalBlend * 0.55));
      if (p.rapierBody) {
        p.rapierBody.applyImpulse({ x: imp.x, y: imp.y, z: imp.z }, true);
        p.rapierBody.applyTorqueImpulse({ x: _torque.x * p.mass * 0.15, y: _torque.y * p.mass * 0.15, z: _torque.z * p.mass * 0.15 }, true);
      }
    }
    recoverRate = Math.max(recoverRate, 1.4);
  }

  /** Applies an impact at a 3D world point to the nearest anatomical bone. */
  function hit(worldPoint, impulseVec) {
    const pt = worldPoint.isVector3 ? worldPoint : new THREE.Vector3(worldPoint[0] || 0, worldPoint[1] || 0, worldPoint[2] || 0);
    let best = parts[0], bd = Infinity;
    for (const p of parts) {
      const d = p.pos.distanceToSquared(pt);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) impulse(best.name, impulseVec);
    return best?.name || null;
  }

  function knockdown(seconds = 1.4) {
    knockdownTimer = Math.max(0.2, seconds);
    recoverRate = 0;
    for (const p of parts) p.blend = 0.06;
  }

  function recover(speed = 1.8) {
    knockdownTimer = 0;
    recoverRate = Math.max(0.4, speed);
  }

  function update(dt) {
    dt = clamp(dt, 1e-4, 0.04);
    if (!parts.length) return;
    if (body.object) body.object.updateMatrixWorld(true);

    // Handle knockdown countdown & muscular blend recovery
    if (knockdownTimer > 0) {
      knockdownTimer -= dt;
      if (knockdownTimer <= 0) recoverRate = 1.6;
    }
    if (recoverRate > 0) {
      let allRecovered = true;
      for (const p of parts) {
        if (p.blend < globalBlend - 1e-3) {
          p.blend = Math.min(globalBlend, p.blend + recoverRate * dt);
          allRecovered = false;
        }
      }
      if (allRecovered) recoverRate = 0;
    }

    // 1. Sample kinematic target world poses produced by mocap + IK this frame
    for (const p of parts) {
      if (p.name === 'hips' && p.bone.parent) {
        // Only undo ragdoll's own previous knockdown drop if AnimationMixer didn't overwrite hips.position this frame
        if (p.lastWrittenPos && p.bone.position.distanceToSquared(p.lastWrittenPos) < 1e-6) {
          p.bone.position.copy(p.lastAnimPos);
          p.bone.updateWorldMatrix(true, false);
        } else {
          p.lastAnimPos.copy(p.bone.position);
        }
        p.lastWrittenPos = null;
      }
      p.bone.getWorldPosition(p.targetPos);
      p.bone.getWorldQuaternion(p.targetQuat);
    }

    // Re-sync cleanly if character teleported far in a single frame
    const hipsPart = byName.get('hips');
    if (hipsPart && hipsPart.blend > 0.5 && hipsPart.pos.distanceToSquared(hipsPart.targetPos) > 9.0) {
      syncPose();
      return;
    }

    // 2. Step Quaternion PD Torque Controllers (Rapier WASM OR built-in symplectic PD solver)
    for (const p of parts) {
      const b = p.blend;
      const kp = o.stiffness * (0.04 + 0.96 * b * b);
      const kd = o.damping * (0.15 + 0.85 * b);

      if (useRapier && p.rapierBody) {
        const rb = p.rapierBody;
        const rt = rb.translation();
        const rr = rb.rotation();
        const rv = rb.linvel();
        const rw = rb.angvel();
        p.pos.set(rt.x, rt.y, rt.z);
        p.quat.set(rr.x, rr.y, rr.z, rr.w).normalize();
        p.vel.set(rv.x, rv.y, rv.z);
        p.angVel.set(rw.x, rw.y, rw.z);

        // Exact capsule-inertia Quaternion PD torque toward target mocap orientation
        quatErrorRotVec(p.targetQuat, p.quat, _torque);
        _torque.multiplyScalar(kp * p.inertia).addScaledVector(p.angVel, -kd * p.inertia);
        if (_torque.length() > o.maxTorque) _torque.setLength(o.maxTorque);
        rb.applyTorqueImpulse({ x: _torque.x * dt, y: _torque.y * dt, z: _torque.z * dt }, true);

        // Active root pelvis support force (keeps upright hero tracking controller capsule when blend > 0.2)
        if (p.name === 'hips' && b > 0.2) {
          _force.subVectors(p.targetPos, p.pos).multiplyScalar(kp * 0.75 * p.mass).addScaledVector(p.vel, -kd * 0.85 * p.mass);
          const fMax = p.mass * 220;
          if (_force.length() > fMax) _force.setLength(fMax);
          rb.applyImpulse({ x: _force.x * dt, y: _force.y * dt, z: _force.z * dt }, true);
        }
      } else {
        // Built-in fast symplectic Quaternion PD controller + ground collision
        quatErrorRotVec(p.targetQuat, p.quat, _torque);
        _torque.multiplyScalar(kp).addScaledVector(p.angVel, -kd);
        if (_torque.length() > o.maxTorque * 4) _torque.setLength(o.maxTorque * 4);
        p.angVel.addScaledVector(_torque, dt);
        const wLen = p.angVel.length();
        if (wLen > 1e-5) {
          const angle = Math.min(wLen * dt, 0.85);
          _stepQ.setFromAxisAngle(_axis.copy(p.angVel).divideScalar(wLen), angle);
          p.quat.premultiply(_stepQ).normalize();
        }
        // Linear tracking (hips follow character capsule when active, fall under gravity when knocked down)
        if (b > 0.25) {
          _force.subVectors(p.targetPos, p.pos).multiplyScalar(kp * 0.9).addScaledVector(p.vel, -kd * 0.8);
          p.vel.addScaledVector(_force, dt);
        } else {
          p.vel.y += o.gravity * dt;
          p.vel.multiplyScalar(Math.exp(-1.5 * dt));
        }
        p.pos.addScaledVector(p.vel, dt);
        if (o.heightAt) {
          const floorY = o.heightAt(p.pos.x, p.pos.z) + p.radius;
          if (p.pos.y < floorY) {
            p.pos.y = floorY;
            if (p.vel.y < 0) p.vel.y *= -0.15;
            p.vel.x *= 0.82; p.vel.z *= 0.82;
            p.angVel.multiplyScalar(0.85);
          }
        }
      }

      // Clamp joint swing relative to target orientation during active muscular play to prevent anatomical inversions
      if (b > 0.35) {
        quatErrorRotVec(p.quat, p.targetQuat, _axis);
        const ang = _axis.length();
        const limit = p.maxCone * (1.25 - 0.55 * b);
        if (ang > limit) {
          _stepQ.setFromAxisAngle(_axis.divideScalar(ang), limit);
          p.quat.copy(_stepQ).multiply(p.targetQuat).normalize();
        }
      }
    }

    // 3. Write physically simulated orientations back into the Three.js skeleton hierarchy (top-down!)
    for (const p of parts) {
      if (p.name === 'hips' && body.object) {
        const dropW = clamp(1 - p.blend, 0, 1);
        if (dropW > 0.01) {
          const parPos = p.bone.parent ? p.bone.parent.worldToLocal(p.pos.clone()) : p.pos;
          p.bone.position.copy(p.lastAnimPos).lerp(parPos, dropW);
          p.lastWrittenPos = p.bone.position.clone();
        }
      }
      if (p.bone.parent) {
        p.bone.parent.updateWorldMatrix(true, false);
        p.bone.parent.getWorldQuaternion(_parW).invert();
        p.bone.quaternion.copy(_parW).multiply(p.quat).normalize();
      } else {
        p.bone.quaternion.copy(p.quat).normalize();
      }
      p.bone.updateWorldMatrix(true, false);
    }
  }

  return {
    parts,
    mode: useRapier ? 'rapier' : 'pd',
    get blend() { return globalBlend; },
    get activeBlend() { return parts.length ? parts.reduce((s, p) => s + p.blend, 0) / parts.length : globalBlend; },
    setBlend,
    impulse,
    hit,
    knockdown,
    recover,
    syncPose,
    update,
    dispose() {
      if (useRapier) {
        for (const j of rapierJoints) { try { rWorld.removeImpulseJoint(j, true); } catch (_) {} }
        for (const rb of rapierBodies) { try { rWorld.removeRigidBody(rb); } catch (_) {} }
      }
      rapierJoints.length = 0;
      rapierBodies.length = 0;
      parts.length = 0;
      byName.clear();
    },
  };
}

// =====================================================================================================================================================
// createRagdoll: a position-based (Verlet) ragdoll for any body with standard bone names, with hit springs and a procedural get-up.
// Particles sit at the joints (plus a few virtual points: head top, face, chest front, pelvis front, finger tips, heels, toes); distance constraints
// keep the bones rigid, range constraints bend the spine and neck within limits, hinges keep knees and elbows bending one way only, and every particle
// collides (with friction) with the ground's slope, Box3 / Sphere colliders and a collide.js world. Bones are written from the particles AFTER the
// animator ran, so the physics overrides the pose, and blend back to the animator without a pop.
// =====================================================================================================================================================
const _rv = new THREE.Vector3(), _rv2 = new THREE.Vector3(), _rv3 = new THREE.Vector3(), _rv4 = new THREE.Vector3(), _rv5 = new THREE.Vector3();
const _rq = new THREE.Quaternion(), _rq2 = new THREE.Quaternion(), _rm = new THREE.Matrix4(), _rm2 = new THREE.Matrix4(), _rs = new THREE.Vector3();
const D2R = Math.PI / 180;
const sstep01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// get-up key poses (character space: +Z the way the hero ends up facing). y/z: pelvis height and offset (m); lean: torso tilt from upright (deg, + forward);
// nod: head (+ chin down); thigh*/arm*: limb angle from straight down in the side view (deg, + forward), knee*/elbow*: bend (deg); t: seconds.
const GETUP = {
  prone: { zEnd: -0.1, keys: [
    { t: 0.62, y: 0.2, z: -0.05, lean: 52, nod: -18, thighL: -86, kneeL: 8, thighR: -82, kneeR: 14, armL: 2, elbowL: 18, armR: 0, elbowR: 14 },
    { t: 1.25, y: 0.63, z: -0.3, lean: 30, nod: -8, thighL: -5, kneeL: 100, thighR: 84, kneeR: 86, armL: 12, elbowL: 25, armR: 18, elbowR: 32 },
    { t: 1.82, y: 0.86, z: -0.12, lean: 16, nod: 0, thighL: -12, kneeL: 34, thighR: 28, kneeR: 46, armL: 6, elbowL: 16, armR: 22, elbowR: 34 }], end: 2.35 },
  supine: { zEnd: 0.25, keys: [
    { t: 0.66, y: 0.2, z: -0.12, lean: -34, nod: 22, thighL: 128, kneeL: 112, thighR: 96, kneeR: 42, armL: -42, elbowL: 6, armR: -36, elbowR: 10 },
    { t: 1.32, y: 0.63, z: 0.22, lean: 26, nod: 6, thighL: 82, kneeL: 88, thighR: -8, kneeR: 100, armL: 38, elbowL: 40, armR: 20, elbowR: 10 },
    { t: 1.9, y: 0.86, z: 0.12, lean: 16, nod: 0, thighL: 28, kneeL: 46, thighR: -12, kneeR: 34, armL: 22, elbowL: 34, armR: 6, elbowR: 16 }], end: 2.45 },
};

/**
 * createRagdoll({ body, heightAt, world, colliders, ... }): a full ragdoll on a createFigure / loadModel body (see the file's doc comment for the API).
 */
export function createRagdoll(opts = {}) {
  const o = { body: null, heightAt: null, world: null, colliders: null, gravity: 14, friction: 0.8, iterations: 8, drag: 0.012, stiffness: 1,
    getUpSpeed: 1, onGetUp: null, ...opts };
  const body = o.body;
  if (!body || !body.bones || !body.object || body.loaded === false) throw new Error(body && body.ready && body.loaded === false ? 'the body is a people.js person whose parts have not arrived: await body.ready before making its ragdoll' : 'createRagdoll needs { body } with standard bones (createFigure / loadModel)');
  const bn = body.bones, obj = body.object;
  for (const k of ['hips', 'chest', 'head', 'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'])
    if (!bn[k]) throw new Error('createRagdoll: the body has no ' + k + ' bone');
  const heightAt = o.heightAt || (() => -1e9);

  // ---- the bind pose in character space (metres, +X left, +Y up, +Z forward, origin at the feet) ----------------------------------------------------
  obj.updateMatrixWorld(true);
  const objInv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const objScale = obj.getWorldScale(new THREE.Vector3()).x || 1;
  const mesh = body.mesh && body.mesh.isSkinnedMesh ? body.mesh : null, sk = body.skeleton || (mesh && mesh.skeleton);
  const bindObj = (bone, out) => {                                            // bone matrix in object space at bind time (else as posed now)
    const i = sk ? sk.bones.indexOf(bone) : -1;
    if (i >= 0 && mesh && sk.boneInverses[i]) {
      out.copy(sk.boneInverses[i]).invert().premultiply(_rm2.copy(mesh.bindMatrix).invert()).premultiply(_rm2.multiplyMatrices(objInv, mesh.matrixWorld));
    } else out.multiplyMatrices(objInv, bone.matrixWorld);
    return out;
  };
  const N = [], BONE = [], OFF = [], RAD = [], MASS = [], KS = [], B = [];       // per particle: name, bone, local offset (virtual), radius, mass, spring, bind pos
  const I = {};
  const bindPos = bone => new THREE.Vector3().setFromMatrixPosition(bindObj(bone, _rm)).multiplyScalar(objScale);
  function add(name, bone, r, m, k, virtualAt) {
    I[name] = N.length; N.push(name); RAD.push(r); MASS.push(m); KS.push(k);
    if (virtualAt) {                                                           // a point fixed to `bone`, given in character space at bind
      BONE.push(bone); B.push(virtualAt.clone());
      OFF.push(virtualAt.clone().divideScalar(objScale).applyMatrix4(bindObj(bone, _rm).invert()));
    } else { BONE.push(bone); B.push(bindPos(bone)); OFF.push(null); }
  }
  const has = k => I[k] !== undefined;
  const bH = bindPos(bn.hips), bC = bindPos(bn.chest), bHd = bindPos(bn.head);
  const s = clamp(bindPos(bn.thighL).distanceTo(bindPos(bn.shinL)) / 0.44, 0.3, 4);   // body scale against a 1.8 m adult
  add('hips', bn.hips, 0.12 * s, 12, 150);
  add('pelvF', bn.hips, 0.1 * s, 3, 150, bH.clone().add(_rv.set(0, -0.02 * s, 0.11 * s)));
  if (bn.spine) add('spine', bn.spine, 0.115 * s, 8, 90);
  add('chest', bn.chest, 0.125 * s, 12, 70);
  add('chestF', bn.chest, 0.1 * s, 4, 70, bC.clone().add(_rv.set(0, 0.02 * s, 0.12 * s)));
  if (bn.neck) add('neck', bn.neck, 0.06 * s, 2, 110);
  add('head', bn.head, 0.09 * s, 3.5, 120);
  add('headTop', bn.head, 0.095 * s, 1, 120, bHd.clone().add(_rv.set(0, 0.19 * s, -0.01 * s)));
  add('face', bn.head, 0.085 * s, 1, 120, bHd.clone().add(_rv.set(0, 0.09 * s, 0.09 * s)));
  for (const X of ['L', 'R']) {
    add('sh' + X, bn['upperArm' + X], 0.06 * s, 2.5, 60);
    add('el' + X, bn['lowerArm' + X], 0.05 * s, 1.6, 45);
    add('wr' + X, bn['hand' + X], 0.04 * s, 0.8, 35);
    const bw = bindPos(bn['hand' + X]), be = bindPos(bn['lowerArm' + X]);
    add('tip' + X, bn['hand' + X], 0.035 * s, 0.4, 35, bw.clone().add(_rv.subVectors(bw, be).normalize().multiplyScalar(0.17 * s)));
    add('hip' + X, bn['thigh' + X], 0.09 * s, 6, 200);
    add('kn' + X, bn['shin' + X], 0.065 * s, 4, 300);
    add('an' + X, bn['foot' + X], 0.05 * s, 1.5, 600);
    const ba = bindPos(bn['foot' + X]);
    add('he' + X, bn['foot' + X], 0.04 * s, 0.5, 600, _rv.set(ba.x, 0.04 * s, ba.z - 0.06 * s).clone());
    add('to' + X, bn['foot' + X], 0.035 * s, 0.5, 600, _rv.set(ba.x, 0.035 * s, ba.z + 0.16 * s).clone());
  }
  const n = N.length;
  const IM = new Float32Array(n); for (let i = 0; i < n; i++) IM[i] = 1 / MASS[i];
  // hit springs act on each part relative to its parent part (so a struck chest turns the whole upper body), feet and knees against the world
  const PARENT = { pelvF: 'hips', spine: 'hips', chest: has('spine') ? 'spine' : 'hips', chestF: 'chest', neck: 'chest', head: has('neck') ? 'neck' : 'chest',
    headTop: 'head', face: 'head', shL: 'chest', elL: 'shL', wrL: 'elL', tipL: 'wrL', shR: 'chest', elR: 'shR', wrR: 'elR', tipR: 'wrR', hipL: 'hips', hipR: 'hips' };
  const PAR = Int16Array.from(N.map(nm => (PARENT[nm] && has(PARENT[nm]) ? I[PARENT[nm]] : -1)));

  // ---- constraints: [a, b, lo, hi] in metres (lo = hi: rigid; hi = Infinity: keep apart) ------------------------------------------------------------
  const CA = [], CB = [], LO = [], HI = [], RIGID = [];
  const bd = (a, b) => B[I[a]].distanceTo(B[I[b]]);
  const con = (a, b, lo, hi, rigid) => { if (!has(a) || !has(b)) return; CA.push(I[a]); CB.push(I[b]); LO.push(lo); HI.push(hi); RIGID.push(rigid ? 1 : 0); };
  const rigid = (a, b) => has(a) && has(b) && con(a, b, bd(a, b), bd(a, b), true);
  const range = (a, b, lo, hi) => has(a) && has(b) && con(a, b, bd(a, b) * lo, bd(a, b) * hi, false);
  const apart = (a, b, d) => con(a, b, d * s, Infinity, false);
  const tet = (list) => { for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) rigid(list[i], list[j]); };
  tet(['hips', 'pelvF', 'hipL', 'hipR', 'spine']);                              // the pelvis is one rigid body
  tet(['chest', 'chestF', 'shL', 'shR', 'neck']);                               // so is the rib cage
  tet(['head', 'headTop', 'face']);
  if (has('neck')) rigid('neck', 'head'); else { rigid('chest', 'head'); }
  if (has('spine')) rigid('spine', 'chest');
  range('hips', 'chest', 0.86, 1.0); range('pelvF', 'chestF', 0.8, 1.08);       // the spine bends (forward more than back) and twists a little
  range('hipL', 'shL', 0.86, 1.04); range('hipR', 'shR', 0.86, 1.04); range('hipL', 'shR', 0.9, 1.04); range('hipR', 'shL', 0.9, 1.04);
  range('chest', 'headTop', 0.9, 1.02); range('chestF', 'face', 0.8, 1.14);     // the neck: a cone, chin to chest but not further
  range('shL', 'face', 0.86, 1.12); range('shR', 'face', 0.86, 1.12); range('shL', 'headTop', 0.9, 1.06); range('shR', 'headTop', 0.9, 1.06);
  for (const X of ['L', 'R']) {
    rigid('sh' + X, 'el' + X); rigid('el' + X, 'wr' + X); rigid('wr' + X, 'tip' + X);
    range('sh' + X, 'wr' + X, 0.28, 1.0); range('el' + X, 'tip' + X, 0.84, 1.0);
    rigid('hip' + X, 'kn' + X); rigid('kn' + X, 'an' + X); tet(['an' + X, 'he' + X, 'to' + X]);
    range('hip' + X, 'an' + X, 0.42, 1.0); range('kn' + X, 'to' + X, 0.92, 1.05); range('kn' + X, 'he' + X, 0.95, 1.04);
    for (const t of ['chest', 'spine', 'hips']) { apart('el' + X, t, 0.15); apart('wr' + X, t, 0.14); }   // arms stay out of the body
    apart('tip' + X, 'hips', 0.12); apart('wr' + X, 'kn' + X, 0.09);
  }
  apart('knL', 'knR', 0.13); apart('anL', 'anR', 0.12); apart('toL', 'toR', 0.1); apart('wrL', 'wrR', 0.08); apart('knL', 'anR', 0.1); apart('knR', 'anL', 0.1);
  const nc = CA.length;
  const ca = Int16Array.from(CA), cb = Int16Array.from(CB), lo = Float32Array.from(LO), hi = Float32Array.from(HI), rg = Uint8Array.from(RIGID);
  const legLen = bd('hipL', 'knL'), armLen = bd('shL', 'elL');
  const LIMB = [['hipL', 'knL', 'anL', 1], ['hipR', 'knR', 'anR', -1], ['shL', 'elL', 'wrL', 1], ['shR', 'elR', 'wrR', -1]].map(([a, j, c, side], k) => ({ a: I[a], j: I[j], c: I[c], side, knee: k < 2 }));

  // ---- the bones it writes: a frame from particles (primary axis, hint axis) per bone, top-down --------------------------------------------------------
  // hint kinds: 0 vector h1 - h0, 1 pelvis+chest lateral, 2 head lateral, 3 leg hinge, 4 arm hinge, 5 foot lateral, 6 chest+head lateral
  const DR = [];
  const drive = (name, o0, p1, hint, h0, h1, X) => { const bone = bn[name]; if (!bone || !has(o0) || !has(p1)) return;
    DR.push({ bone, o: I[o0], p: I[p1], hint, h0: h0 ? I[h0] : -1, h1: h1 ? I[h1] : -1, limb: X, D: new THREE.Quaternion(), Qa: new THREE.Quaternion(), Qw: new THREE.Quaternion(), anc: -1, inter: [] }); };
  drive('hips', 'hips', 'pelvF', 0, 'hipR', 'hipL');
  if (has('spine')) drive('spine', 'spine', 'chest', 1);
  drive('chest', 'chest', 'chestF', 0, 'shR', 'shL');
  if (has('neck')) drive('neck', 'neck', 'head', 6);
  drive('head', 'head', 'headTop', 2);
  for (const X of ['L', 'R']) {
    const al = X === 'L' ? 2 : 3, ll = X === 'L' ? 0 : 1;
    drive('upperArm' + X, 'sh' + X, 'el' + X, 4, null, null, al); drive('lowerArm' + X, 'el' + X, 'wr' + X, 4, null, null, al); drive('hand' + X, 'wr' + X, 'tip' + X, 4, null, null, al);
    drive('thigh' + X, 'hip' + X, 'kn' + X, 3, null, null, ll); drive('shin' + X, 'kn' + X, 'an' + X, 3, null, null, ll);
    DR.push({ bone: bn['foot' + X], o: I['he' + X], p: I['to' + X], hint: 5, h0: I['an' + X], h1: -1, limb: ll, D: new THREE.Quaternion(), Qa: new THREE.Quaternion(), Qw: new THREE.Quaternion(), anc: -1, inter: [] });
  }
  for (let i = 0; i < DR.length; i++) {                                        // nearest driven ancestor and the bones in between (clavicles)
    let p = DR[i].bone.parent; const inter = [];
    while (p) { const k = DR.findIndex(d => d.bone === p); if (k >= 0) { DR[i].anc = k; break; } inter.unshift(p); p = p.parent; }
    DR[i].inter = DR[i].anc >= 0 ? inter : [];
  }
  const nd = DR.length;

  // ---- state ---------------------------------------------------------------------------------------------------------------------------------------
  const X = new Float32Array(n * 3), P = new Float32Array(n * 3), T = new Float32Array(n * 3), TP = new Float32Array(n * 3), XS = new Float32Array(n * 3), VS = new Float32Array(n * 3);
  const K0 = new Float32Array(n * 3), KA = new Float32Array(n * 3), KB = new Float32Array(n * 3), KC = new Float32Array(n * 3);
  const CT = new Uint8Array(n), CN = new Float32Array(n * 3), CD = new Float32Array(n);
  const hipsAnim = new THREE.Vector3(), up = { L: new THREE.Vector3(), U: new THREE.Vector3(), F: new THREE.Vector3(), Lc: new THREE.Vector3(), Uc: new THREE.Vector3(), Fc: new THREE.Vector3(), Lh: new THREE.Vector3() };
  let mode = 'off', hitEnergy = 0, hitQuiet = 0, restT = 0, life = 0, gt = 0, seq = null, pending = null, faceUp = false, tPrimed = false, wShapes = [], wAge = 99;
  const pelvis = new THREE.Vector3(), endPos = new THREE.Vector3(), getUpRes = { position: endPos, heading: 0, faceUp: false };
  let endHeading = 0, groundY = 0, cost = 0;
  const v = (A, i, out) => out.set(A[i * 3], A[i * 3 + 1], A[i * 3 + 2]);
  const setv = (A, i, w) => { A[i * 3] = w.x; A[i * 3 + 1] = w.y; A[i * 3 + 2] = w.z; };

  // the animator's pose this frame -> T (particle targets), Qa (bone world rotations), hipsAnim
  function readAnim() {
    obj.updateMatrixWorld(true);
    for (let i = 0; i < n; i++) {
      if (OFF[i]) _rv.copy(OFF[i]).applyMatrix4(BONE[i].matrixWorld); else _rv.setFromMatrixPosition(BONE[i].matrixWorld);
      setv(T, i, _rv);
    }
    for (let k = 0; k < nd; k++) DR[k].bone.matrixWorld.decompose(_rv, DR[k].Qa, _rs);
    hipsAnim.setFromMatrixPosition(bn.hips.matrixWorld);
  }
  // body axes from particles: pelvis (L left, U up, F forward), chest (Lc, Uc, Fc), head lateral Lh
  function axes(A) {
    const L = up.L, U = up.U, F = up.F;
    L.set(A[I.hipL * 3] - A[I.hipR * 3], A[I.hipL * 3 + 1] - A[I.hipR * 3 + 1], A[I.hipL * 3 + 2] - A[I.hipR * 3 + 2]).normalize();
    F.set(A[I.pelvF * 3] - A[I.hips * 3], A[I.pelvF * 3 + 1] - A[I.hips * 3 + 1], A[I.pelvF * 3 + 2] - A[I.hips * 3 + 2]);
    F.addScaledVector(L, -F.dot(L)).normalize(); U.crossVectors(F, L);
    up.Lc.set(A[I.shL * 3] - A[I.shR * 3], A[I.shL * 3 + 1] - A[I.shR * 3 + 1], A[I.shL * 3 + 2] - A[I.shR * 3 + 2]).normalize();
    up.Fc.set(A[I.chestF * 3] - A[I.chest * 3], A[I.chestF * 3 + 1] - A[I.chest * 3 + 1], A[I.chestF * 3 + 2] - A[I.chest * 3 + 2]);
    up.Fc.addScaledVector(up.Lc, -up.Fc.dot(up.Lc)).normalize(); up.Uc.crossVectors(up.Fc, up.Lc);
    v(A, I.headTop, _rv).sub(v(A, I.head, _rv2)); v(A, I.face, _rv3).sub(_rv2); up.Lh.crossVectors(_rv, _rv3).normalize();
  }
  // the world rotation of a frame built from particles: Y = primary axis, X = hint made perpendicular
  const _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3(), _ha = new THREE.Vector3(), _hb = new THREE.Vector3();
  function frame(d, A, out) {
    v(A, d.p, _by).sub(v(A, d.o, _rv)); _by.normalize();
    const h = _bx;
    switch (d.hint) {
      case 0: v(A, d.h1, h).sub(v(A, d.h0, _rv)); break;
      case 1: h.copy(up.L).add(up.Lc); break;
      case 2: h.copy(up.Lh); break;
      case 6: h.copy(up.Lc).add(up.Lh); break;
      case 5: v(A, d.h0, _ha).sub(v(A, d.o, _rv)); v(A, d.p, _hb).sub(_rv); h.crossVectors(_ha, _hb); break;
      default: {                                                               // limb hinge: the bend axis, with a fallback for a straight limb
        const lb = LIMB[d.limb]; v(A, lb.j, _ha).sub(v(A, lb.a, _rv)).normalize(); v(A, lb.c, _hb).sub(v(A, lb.j, _rv)).normalize(); h.crossVectors(_ha, _hb);
        if (lb.knee) h.addScaledVector(up.L, 0.3); else h.addScaledVector(up.Lc, -0.3).addScaledVector(up.Uc, -0.15);
      }
    }
    h.addScaledVector(_by, -h.dot(_by));
    if (h.lengthSq() < 1e-10) h.set(1, 0, 0).addScaledVector(_by, -_by.x);
    h.normalize(); _bz.crossVectors(h, _by);
    return out.setFromRotationMatrix(_rm.makeBasis(h, _by, _bz));
  }
  // write the bones: world rotation = frame(particles) * D (D = frame(reference)^-1 * reference rotation), mixed with the animator's by w
  function writeBones(w, live) {
    if (live) captureRef();
    axes(X);
    for (let k = 0; k < nd; k++) {
      const d = DR[k];
      frame(d, X, d.Qw).multiply(d.D);
      if (w < 1) d.Qw.slerp(d.Qa, 1 - w);                                        // Qw = slerp(Qw, Qa, 1 - w)
      if (d.anc >= 0) { _rq.copy(DR[d.anc].Qw); for (const b of d.inter) _rq.multiply(b.quaternion); }
      else { d.bone.parent.updateWorldMatrix(true, false); d.bone.parent.matrixWorld.decompose(_rv, _rq, _rs); }
      d.bone.quaternion.copy(_rq.invert()).multiply(d.Qw).normalize();
    }
    const par = bn.hips.parent;
    if (par) { v(X, I.hips, _rv).lerp(hipsAnim, 1 - w); par.updateWorldMatrix(true, false); bn.hips.position.copy(par.worldToLocal(_rv)); }
  }
  function captureRef() { axes(T); for (let k = 0; k < nd; k++) frame(DR[k], T, DR[k].D).invert().multiply(DR[k].Qa); }

  // ---- collisions ----------------------------------------------------------------------------------------------------------------------------------
  function contact(i, nx, ny, nz, depth) { CT[i] = 1; CN[i * 3] = nx; CN[i * 3 + 1] = ny; CN[i * 3 + 2] = nz; CD[i] += depth; }
  function collide(i) {
    const j = i * 3, r = RAD[i]; let x = X[j], y = X[j + 1], z = X[j + 2];
    const g = heightAt(x, z);
    if (y - r < g) {
      const e = 0.25, gx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), gz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
      contact(i, -gx / l, 1 / l, -gz / l, (g + r - y) / l); y = g + r;
    }
    const cs = o.colliders;
    if (cs) for (let c = 0; c < cs.length; c++) {
      const C = cs[c];
      if (C.min && C.max) {
        const qx = clamp(x, C.min.x, C.max.x), qy = clamp(y, C.min.y, C.max.y), qz = clamp(z, C.min.z, C.max.z);
        let dx = x - qx, dy = y - qy, dz = z - qz; const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-12) { const d = Math.sqrt(d2); dx /= d; dy /= d; dz /= d; x = qx + dx * r; y = qy + dy * r; z = qz + dz * r; contact(i, dx, dy, dz, r - d); }
        else {
          const f0 = x - C.min.x, f1 = C.max.x - x, f2 = y - C.min.y, f3 = C.max.y - y, f4 = z - C.min.z, f5 = C.max.z - z, m = Math.min(f0, f1, f2, f3, f4, f5);
          if (m === f3) { y = C.max.y + r; contact(i, 0, 1, 0, 0.01); } else if (m === f0) { x = C.min.x - r; contact(i, -1, 0, 0, 0.01); } else if (m === f1) { x = C.max.x + r; contact(i, 1, 0, 0, 0.01); }
          else if (m === f4) { z = C.min.z - r; contact(i, 0, 0, -1, 0.01); } else if (m === f5) { z = C.max.z + r; contact(i, 0, 0, 1, 0.01); } else { y = C.min.y - r; contact(i, 0, -1, 0, 0.01); }
        }
      } else if (C.center && C.radius) {
        const dx = x - C.center.x, dy = y - C.center.y, dz = z - C.center.z, d = Math.hypot(dx, dy, dz), rr = C.radius + r;
        if (d < rr && d > 1e-6) { x = C.center.x + dx / d * rr; y = C.center.y + dy / d * rr; z = C.center.z + dz / d * rr; contact(i, dx / d, dy / d, dz / d, rr - d); }
      }
    }
    for (let c = 0; c < wShapes.length; c++) {
      const S = wShapes[c];
      if (y - r > S.top || y + r < S.bottom) continue;
      let qx, qy, qz;
      if (S.type === 'cylinder') {
        const dx = x - S.x, dz = z - S.z, dh = Math.hypot(dx, dz);
        const k = dh > S.r ? S.r / dh : 1; qx = S.x + dx * k; qz = S.z + dz * k; qy = clamp(y, S.y0, S.y1);
        if (dh <= S.r && y >= S.y0 && y <= S.y1) { if (S.y1 - y < S.r - dh) { y = S.y1 + r; contact(i, 0, 1, 0, 0.01); } else { const l = dh || 1; x = S.x + dx / l * (S.r + r); z = S.z + dz / l * (S.r + r); contact(i, dx / l, 0, dz / l, 0.01); } continue; }
      } else if (S.type === 'box') {
        const dx = x - S.x, dz = z - S.z, lx = dx * S.c - dz * S.s, lz = dx * S.s + dz * S.c, ly = y - S.y;
        const cx = clamp(lx, -S.hx, S.hx), cy = clamp(ly, -S.hy, S.hy), cz = clamp(lz, -S.hz, S.hz);
        if (cx === lx && cy === ly && cz === lz) {                             // inside: out through the nearest face
          const fx = S.hx - Math.abs(lx), fy = S.hy - Math.abs(ly), fz = S.hz - Math.abs(lz);
          if (fy <= fx && fy <= fz) { y = S.y + Math.sign(ly || 1) * (S.hy + r); contact(i, 0, Math.sign(ly || 1), 0, 0.01); continue; }
          let nlx = 0, nlz = 0; if (fx < fz) nlx = Math.sign(lx || 1); else nlz = Math.sign(lz || 1);
          const wx = nlx * S.c + nlz * S.s, wz = -nlx * S.s + nlz * S.c, pen = (fx < fz ? fx : fz) + r; x += wx * pen; z += wz * pen; contact(i, wx, 0, wz, 0.01); continue;
        }
        qx = S.x + cx * S.c + cz * S.s; qz = S.z - cx * S.s + cz * S.c; qy = S.y + cy;
      } else {
        const ax = S.ax, ay = S.ay, az = S.az, ex = S.bx - ax, ey = S.by - ay, ez = S.bz - az, ll = ex * ex + ey * ey + ez * ez;
        const t = ll > 1e-9 ? clamp(((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / ll, 0, 1) : 0;
        const px = ax + ex * t, py = ay + ey * t, pz = az + ez * t, dx = x - px, dy = y - py, dz = z - pz, d = Math.hypot(dx, dy, dz), rr = S.r + r;
        if (d < rr && d > 1e-6) { x = px + dx / d * rr; y = py + dy / d * rr; z = pz + dz / d * rr; contact(i, dx / d, dy / d, dz / d, rr - d); }
        continue;
      }
      const dx = x - qx, dy = y - qy, dz = z - qz, d = Math.hypot(dx, dy, dz);
      if (d < r && d > 1e-6) { x = qx + dx / d * r; y = qy + dy / d * r; z = qz + dz / d * r; contact(i, dx / d, dy / d, dz / d, r - d); }
    }
    X[j] = x; X[j + 1] = y; X[j + 2] = z;
  }

  // ---- the solver ----------------------------------------------------------------------------------------------------------------------------------
  function project(onlyRigid) {
    for (let c = 0; c < nc; c++) {
      if (onlyRigid && !rg[c]) continue;
      const a = ca[c] * 3, b = cb[c] * 3;
      const dx = X[b] - X[a], dy = X[b + 1] - X[a + 1], dz = X[b + 2] - X[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const tgt = d < lo[c] ? lo[c] : d > hi[c] ? hi[c] : -1;
      if (tgt < 0 || d < 1e-9) continue;
      const wa = IM[ca[c]], wb = IM[cb[c]], k = (d - tgt) / (d * (wa + wb));
      X[a] += dx * k * wa; X[a + 1] += dy * k * wa; X[a + 2] += dz * k * wa;
      X[b] -= dx * k * wb; X[b + 1] -= dy * k * wb; X[b + 2] -= dz * k * wb;
    }
  }
  // knees and elbows bend one way only; thighs do not swing far back or across; elbows do not go far behind the back
  function joints() {
    axes(X);
    for (let k = 0; k < 4; k++) {
      const lb = LIMB[k], a = lb.a * 3, j = lb.j * 3, c = lb.c * 3, len = lb.knee ? legLen : armLen;
      const ux = X[c] - X[a], uy = X[c + 1] - X[a + 1], uz = X[c + 2] - X[a + 2], ul = Math.hypot(ux, uy, uz); if (ul < 1e-6) continue;
      _rv.set(ux / ul, uy / ul, uz / ul);
      const t = (X[j] - X[a]) * _rv.x + (X[j + 1] - X[a + 1]) * _rv.y + (X[j + 2] - X[a + 2]) * _rv.z;
      _rv2.set(X[j] - X[a] - _rv.x * t, X[j + 1] - X[a + 1] - _rv.y * t, X[j + 2] - X[a + 2] - _rv.z * t);   // the joint's offset from the root-end line
      if (lb.knee) _rv3.crossVectors(_rv, up.L);                               // a knee points forward
      else { _rv3.copy(up.Fc).negate().addScaledVector(_rv, up.Fc.dot(_rv)); if (_rv3.lengthSq() < 0.09) _rv3.addScaledVector(up.Uc, -1).addScaledVector(_rv, up.Uc.dot(_rv)); }  // an elbow backward
      _rv3.normalize();
      const dn = _rv2.dot(_rv3), min = 0.03 * len;
      if (dn < min) { X[j] += _rv3.x * (min - dn); X[j + 1] += _rv3.y * (min - dn); X[j + 2] += _rv3.z * (min - dn); }
      if (lb.knee) { const dl = _rv2.dot(up.L) * 0.5; X[j] -= up.L.x * dl; X[j + 1] -= up.L.y * dl; X[j + 2] -= up.L.z * dl; }
      // the root joint's own range (hip / shoulder), against the pelvis or chest frame
      const F = lb.knee ? up.F : up.Fc, L = lb.knee ? up.L : up.Lc;
      _rv4.set(X[j] - X[a], X[j + 1] - X[a + 1], X[j + 2] - X[a + 2]);
      const f = _rv4.dot(F), fmin = (lb.knee ? -0.42 : -0.7) * len;
      if (f < fmin) { X[j] += F.x * (fmin - f); X[j + 1] += F.y * (fmin - f); X[j + 2] += F.z * (fmin - f); }
      if (lb.knee) {
        const sd = _rv4.dot(L) * lb.side, smin = -0.18 * len, smax = 0.8 * len;
        const fix = sd < smin ? smin - sd : sd > smax ? smax - sd : 0;
        if (fix) { X[j] += L.x * fix * lb.side; X[j + 1] += L.y * fix * lb.side; X[j + 2] += L.z * fix * lb.side; }
      }
    }
  }
  function refreshWorld() {
    if (!o.world || !o.world.near) return;
    if (wAge++ < 10) return; wAge = 0;
    wShapes = o.world.near(X[I.hips * 3], X[I.hips * 3 + 2], 2.6 * s);          // re-read every 10 steps around the body
  }
  function ragStep(h) {
    const g = o.gravity * h * h, dr = 1 - o.drag;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      for (let a = 0; a < 3; a++) { const x = X[j + a], vv = (x - P[j + a]) * dr; P[j + a] = x; X[j + a] = x + vv; }
      X[j + 1] -= g; CT[i] = 0; CD[i] = 0;
    }
    refreshWorld();
    const it = o.iterations;
    for (let k = 0; k < it; k++) {
      project(false); joints();
      if (k === (it >> 1) || k === it - 1) for (let i = 0; i < n; i++) collide(i);
    }
    // friction and no bounce on every particle that touched something; how much it still moves
    let motion = 0;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      if (CT[i]) {
        const nx = CN[j], ny = CN[j + 1], nz = CN[j + 2];
        let vx = X[j] - P[j], vy = X[j + 1] - P[j + 1], vz = X[j + 2] - P[j + 2];
        const vn = vx * nx + vy * ny + vz * nz;
        if (vn < 0) { P[j] += nx * vn; P[j + 1] += ny * vn; P[j + 2] += nz * vn; vx -= nx * vn; vy -= ny * vn; vz -= nz * vn; }
        const vn2 = Math.max(0, vn), tx = vx - nx * vn2, ty = vy - ny * vn2, tz = vz - nz * vn2, tl = Math.hypot(tx, ty, tz);
        // Coulomb friction from how deep it was pressed in this step: static (stuck) below friction x depth, else sliding friction, plus a little drag
        const kf = tl <= o.friction * CD[i] ? 1 : Math.min(1, (o.friction * 0.85 * CD[i]) / tl + 0.12);
        P[j] += tx * kf; P[j + 1] += ty * kf; P[j + 2] += tz * kf;
      }
      motion += Math.abs(X[j] - P[j]) + Math.abs(X[j + 1] - P[j + 1]) + Math.abs(X[j + 2] - P[j + 2]);
    }
    return motion / (n * h);                                                    // mean speed, m/s (roughly)
  }
  // the hit layer: particles sprung to the animator's pose; a blow kicks them and they spring back
  function hitStep(h) {
    const st = o.stiffness;
    let e = 0;
    XS.set(X); for (let i = 0; i < n * 3; i++) VS[i] = X[i] - P[i];
    for (let i = 0; i < n; i++) {
      const j = i * 3, k = KS[i] * st, c = 2 * 0.72 * Math.sqrt(k), q = PAR[i] * 3;
      for (let a = 0; a < 3; a++) {
        const x = X[j + a], vv = VS[j + a], vt = T[j + a] - TP[j + a];
        const acc = q < 0 ? k * (T[j + a] - x) - c * (vv - vt) / h
          : k * ((T[j + a] - T[q + a]) - (x - XS[q + a])) - c * ((vv - VS[q + a]) - (vt - (T[q + a] - TP[q + a]))) / h;
        P[j + a] = x; X[j + a] = x + vv + acc * h * h;
        e += Math.abs(T[j + a] - X[j + a]) + Math.abs(vv - vt) / h * 0.1;
      }
    }
    project(true); project(true);
    return e / (3 * n);                                                          // mean offset (m) + a tenth of the mean speed (m/s)
  }

  // ---- get-up: a spline through the lying pose, three key poses and the animator's standing pose -------------------------------------------------------
  // rotate p about the X axis through piv (side view): + swings a downward limb forward
  const swing = (out, p, piv, ang) => { const yy = p.y - piv.y, zz = p.z - piv.z, c = Math.cos(ang), sn = Math.sin(ang); return out.set(p.x, piv.y + yy * c + zz * sn, piv.z - yy * sn + zz * c); };
  const _kp = new THREE.Vector3(), _o0 = new THREE.Vector3();
  function keyPose(K, out) {
    const lean = K.lean * D2R, ch = Math.cos(endHeading), sh = Math.sin(endHeading);
    for (let i = 0; i < n; i++) {
      const nm = N[i], side = nm[nm.length - 1];
      _rv.copy(B[i]);
      if ((side === 'L' || side === 'R') && /^(kn|an|he|to)/.test(nm)) {      // leg: about the hip, then the shin about the knee
        const th = (K['thigh' + side] + K.lean) * D2R, hp = B[I['hip' + side]];
        swing(_rv, B[i], hp, th);
        if (nm[0] !== 'k') { swing(_kp, B[I['kn' + side]], hp, th); swing(_rv, _rv, _kp, -K['knee' + side] * D2R); }
      } else if ((side === 'L' || side === 'R') && /^(el|wr|tip)/.test(nm)) {  // arm: about the shoulder, then the forearm about the elbow
        const th = (K['arm' + side] + K.lean) * D2R, sp = B[I['sh' + side]];
        swing(_rv, B[i], sp, th);
        if (nm[0] !== 'e') { swing(_kp, B[I['el' + side]], sp, th); swing(_rv, _rv, _kp, K['elbow' + side] * D2R); }
      } else if (nm === 'headTop' || nm === 'face' || (nm === 'head' && has('neck'))) swing(_rv, B[i], B[has('neck') ? I.neck : I.head], -K.nod * D2R);
      _rv.sub(bH); swing(_rv, _rv, _o0, -lean); _rv.y += K.y; _rv.z += K.z;  // the whole body about the pelvis, pelvis placed at (0, y, z)
      const wx = _rv.x * ch + _rv.z * sh, wz = -_rv.x * sh + _rv.z * ch;       // end frame -> world
      out[i * 3] = endPos.x + wx; out[i * 3 + 1] = groundY + _rv.y; out[i * 3 + 2] = endPos.z + wz;
    }
  }
  const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };
  function getUpPose(t) {
    const ks = seq.keys, times = [0, ks[0].t, ks[1].t, ks[2].t, seq.end], arr = [K0, KA, KB, KC, T];
    let sgi = 3; for (let q = 0; q < 4; q++) if (t < times[q + 1]) { sgi = q; break; }
    const u = clamp((t - times[sgi]) / (times[sgi + 1] - times[sgi]), 0, 1);
    const A0 = arr[Math.max(0, sgi - 1)], A1 = arr[sgi], A2 = arr[sgi + 1], A3 = arr[Math.min(4, sgi + 2)];
    for (let i = 0; i < n * 3; i++) X[i] = cr(A0[i], A1[i], A2[i], A3[i], u);
    project(true); project(true);
    for (let i = 0; i < n; i++) { const j = i * 3, g = heightAt(X[j], X[j + 2]) + RAD[i]; if (X[j + 1] < g) X[j + 1] = g; }
  }

  // ---- public ----------------------------------------------------------------------------------------------------------------------------------------
  const _imp = new THREE.Vector3(), _pt = new THREE.Vector3(), _vel = new THREE.Vector3();
  const vec = (a, out) => (a && a.isVector3 ? out.copy(a) : Array.isArray(a) ? out.set(a[0] || 0, a[1] || 0, a[2] || 0) : a ? out.set(a.x || 0, a.y || 0, a.z || 0) : out.set(0, 0, 0));
  /** Go limp now: impulse (m/s velocity change at point, falling off over ~0.5 m), point (world; default the chest), velocity (the body's own, m/s). */
  function start(impulse, point, o2 = {}) {
    pending = { imp: vec(impulse, new THREE.Vector3()), pt: point ? vec(point, new THREE.Vector3()) : null, vel: vec(o2.velocity, new THREE.Vector3()) };
    mode = 'ragdoll'; restT = 0; life = 0; wAge = 99; tPrimed = false;
  }
  function begin() {
    readAnim(); X.set(T); captureRef();
    const h = 1 / 60, p = pending; pending = null;
    if (!p.pt) v(T, I.chest, p.pt = new THREE.Vector3());
    for (let i = 0; i < n; i++) {
      v(T, i, _rv); const d = _rv.distanceTo(p.pt), w = Math.max(0, 1 - d / (0.55 * s)) ** 1.5;
      _vel.copy(p.vel).addScaledVector(p.imp, w + 0.15);
      P[i * 3] = X[i * 3] - _vel.x * h; P[i * 3 + 1] = X[i * 3 + 1] - _vel.y * h; P[i * 3 + 2] = X[i * 3 + 2] - _vel.z * h;
    }
  }
  /** A blow at a world point: pushes the struck part (and its neighbours) physically, it springs back. Limp: a kick. Returns the part's name. */
  function hit(point, impulse) {
    vec(point, _pt); vec(impulse, _imp);
    const A = mode === 'off' ? null : X;
    if (!A || mode === 'getup') { readAnim(); if (mode === 'off') { X.set(T); P.set(T); TP.set(T); mode = 'active'; } }
    let best = 0, bdist = Infinity;
    for (let i = 0; i < n; i++) { v(X, i, _rv); const d = _rv.distanceToSquared(_pt); if (d < bdist) { bdist = d; best = i; } }
    if (mode === 'getup') return N[best];
    const h = 1 / 60;
    for (let i = 0; i < n; i++) {
      v(X, i, _rv); const d = _rv.distanceTo(_pt), w = mode === 'ragdoll' ? Math.max(0, 1 - d / (0.5 * s)) : Math.max(0, 1 - d / (0.45 * s)) ** 2;
      if (w <= 0) continue;
      P[i * 3] -= _imp.x * w * h; P[i * 3 + 1] -= _imp.y * w * h; P[i * 3 + 2] -= _imp.z * w * h;
    }
    hitQuiet = 0; restT = 0;
    return N[best];
  }
  /** Stand up from lying: a procedural roll / push-up, knee, stand, then the animator again. Returns { position, heading, faceUp } where the hero will
   *  stand (move your character there now) or null when not lying. */
  function getUp() {
    if (mode !== 'ragdoll' || pending) return null;
    axes(X);
    faceUp = up.Fc.y > 0;
    seq = faceUp ? GETUP.supine : GETUP.prone;
    v(X, I.hips, pelvis); v(X, I.headTop, _rv);
    let dx = _rv.x - pelvis.x, dz = _rv.z - pelvis.z; if (faceUp) { dx = -dx; dz = -dz; }
    if (dx * dx + dz * dz < 1e-6) { dx = up.F.x; dz = up.F.z; }
    endHeading = Math.atan2(dx, dz);
    const fx = Math.sin(endHeading), fz = Math.cos(endHeading);
    groundY = heightAt(pelvis.x, pelvis.z);
    endPos.set(pelvis.x, groundY, pelvis.z);                                  // key poses are placed from the lying pelvis ...
    K0.set(X); keyPose(seq.keys[0], KA); keyPose(seq.keys[1], KB); keyPose(seq.keys[2], KC);
    endPos.set(pelvis.x + fx * seq.zEnd, 0, pelvis.z + fz * seq.zEnd); endPos.y = heightAt(endPos.x, endPos.z);   // ... the hero stands here
    mode = 'getup'; gt = 0;
    getUpRes.heading = endHeading; getUpRes.faceUp = faceUp;
    return getUpRes;
  }
  /** Hand the body straight back to the animator (no get-up). */
  function stop() { mode = 'off'; pending = null; seq = null; }

  function update(dt) {
    if (mode === 'off') return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    dt = clamp(dt, 0, 0.1);
    if (mode === 'ragdoll') {
      if (pending) begin();
      const steps = Math.max(1, Math.ceil(dt * 60 - 1e-6)), h = dt / steps || 1 / 60;
      let sp = 0; for (let k = 0; k < steps; k++) sp = ragStep(h);
      life += dt; restT = sp < 0.18 ? restT + dt : 0;
      v(X, I.hips, pelvis);
      obj.updateMatrixWorld(true); writeBones(1, false);
    } else if (mode === 'active') {
      TP.set(T); readAnim(); if (!tPrimed) { TP.set(T); tPrimed = true; }
      if (Math.abs(X[I.hips * 3] - T[I.hips * 3]) + Math.abs(X[I.hips * 3 + 2] - T[I.hips * 3 + 2]) > 2) { X.set(T); P.set(T); }   // teleported
      const steps = Math.max(1, Math.ceil(dt * 60 - 1e-6)), h = dt / steps || 1 / 60;
      let e = 0; for (let k = 0; k < steps; k++) e = hitStep(h);
      hitEnergy = e; hitQuiet = e < 0.0025 ? hitQuiet + dt : 0;
      writeBones(1, true);
      if (hitQuiet > 0.25) { mode = 'off'; tPrimed = false; }
    } else if (mode === 'getup') {
      readAnim(); gt += dt * o.getUpSpeed;
      getUpPose(Math.min(gt, seq.end));
      const w = 1 - sstep01(seq.end - 0.4, seq.end + 0.2, gt);
      writeBones(w, false);
      v(X, I.hips, pelvis);
      if (gt >= seq.end + 0.2) { mode = 'off'; seq = null; if (o.onGetUp) o.onGetUp(); }
    }
    cost = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
  }
  return {
    get mode() { return mode; }, get resting() { return restT; }, get time() { return life; }, get faceUp() { return faceUp; }, get cost() { return cost; },
    get getUpProgress() { return seq ? clamp(gt / seq.end, 0, 1) : 0; }, get energy() { return hitEnergy; },
    pelvis, particles: N, count: n, constraints: nc,
    start, hit, getUp, stop, update,
    /** Particle position by name (world, copied into out). */
    point(name, out = new THREE.Vector3()) { const i = I[name]; if (i === undefined) return null; if (mode === 'off') { readAnim(); return v(T, i, out); } return v(X, i, out); },
    dispose() { mode = 'off'; wShapes = []; },
  };
}
