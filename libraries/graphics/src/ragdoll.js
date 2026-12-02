/**
 * lens-graphics/ragdoll.js: Real-time physics-driven character animation — Analytical Two-Bone IK with pole vectors,
 * Active Ragdoll Quaternion PD Torque Controllers (Rapier3D WASM or built-in symplectic PD solver), partial-body
 * physical hit flinches, full knockdowns, and smooth inertialized recovery, for three.js r160 and later.
 *
 * Works on any lens-graphics rigged body (`loadCharacter`, `loadModel`, `createFigure`, or `hyperrig` output):
 *   - `solveTwoBoneIK(rootBone, midBone, endBone, targetWorld, poleWorld, weight)`: exact analytical law-of-cosines
 *     2-bone IK with pole alignment for ledge hand-plants during parkour vaults/mantles, stair/slope foot locks, and grabs.
 *   - `createActiveRagdoll({ body, physics?, heightAt?, stiffness?, damping?, blend? })`:
 *     Builds an articulated anatomical rigid-body rig tracking the body's mocap/IK pose through Quaternion PD torque motors.
 *     When `physics` (from `physics.js` `createPhysics()`) is passed, creates live Rapier WASM capsule bodies & spherical
 *     impulse joints that collide physically with crates, walls, swinging beams, and terrain; when omitted, runs a fast
 *     built-in symplectic PD spring-body + floor/obstacle solver with the exact same API.
 *
 *   import { createActiveRagdoll, solveTwoBoneIK } from 'lens-graphics/ragdoll.js';
 *   const rag = createActiveRagdoll({ body: hero.body, physics, heightAt, stiffness: 190, damping: 20 });
 *   // every frame, right after hero.update(dt) & trav.update(dt):
 *   rag.update(dt);
 *   // physical hit / shove / explosion:
 *   rag.impulse('chest', new THREE.Vector3(0, 2, -14));   // upper body whips back naturally while legs recover
 *   rag.knockdown(1.6);                                   // drops blend to full physical ragdoll, then stands back up
 *
 * Exports:
 *   solveTwoBoneIK(rootBone, midBone, endBone, targetWorld, poleWorld?, weight?) -> boolean
 *   createActiveRagdoll(opts) -> { parts, mode ('rapier' | 'pd'), blend, setBlend(v, limb?), impulse(boneOrAll, vec),
 *     hit(worldPoint, impulseVec), knockdown(seconds?), recover(speed?), syncPose(), update(dt), dispose() }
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
  if (!body || !body.bones) throw new Error('createActiveRagdoll needs { body } with mapped bones');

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
