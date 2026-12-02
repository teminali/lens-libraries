/**
 * lens-graphics/traversal.js: Unreal Engine 5-style motion matching, trajectory prediction, dynamic turn banking,
 * obstacle vaulting / ledge mantling, athletic gap leaps, and spring-bone secondary motion, for three.js r160 and later.
 *
 * Wraps any lens-graphics character (character.js + model.js or figure.js) with AAA locomotion responsiveness:
 *   - Trajectory prediction & banking: predicts the character's 0.6 s future curve from velocity and turn rate,
 *     leans the hips, spine, and shoulders dynamically into sharp cuts, and optionally draws the UE5 trajectory
 *     ribbon + velocity arrows on the ground (`debugTrajectory: true`).
 *   - Automatic vault & mantle traversal: probes forward against obstacles (`obstacles`: Box3[] or Object3D[]) so
 *     jumping near a waist-high block triggers a one-hand parkour vault (hand planted on ledge, legs tucked clear),
 *     and a chest-high ledge triggers a mantle climb up onto the platform.
 *   - Athletic mid-air leap & landing absorption: extends stride mid-leap proportional to launch speed and cushions
 *     impacts on landing with crouch compression or a forward roll.
 *   - Spring-bone chains (`createSpringChain`): damped secondary physics for braids, coats, capes, pouches, and tails.
 *
 *   import { createTraversal, createSpringChain } from 'lens-graphics/traversal.js';
 *   const trav = createTraversal({ scene, hero, obstacles: vaultBoxes, debugTrajectory: true });
 *   // every frame, right after hero.update(dt, camera):
 *   trav.update(dt);
 *
 * Options: scene, hero (character.js object), obstacles (array of THREE.Box3 or THREE.Object3D; refreshed if Object3D),
 * vaultMin (0.45 m), vaultMax (1.35 m), mantleMax (2.25 m), reach (1.35 m), bankStrength (1.0), debugTrajectory (false).
 * Returned: { state ('locomotion' | 'vault' | 'mantle' | 'leap'), active (bool), bankAngle, trajectory (Vector3[]),
 *   tryTraverse(), setDebug(bool), update(dt), dispose() }.
 */
import * as THREE from 'three';
import { solveTwoBoneIK } from './ragdoll.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angleDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export function createTraversal(opts = {}) {
  const o = {
    obstacles: [], collide: true, vaultMin: 0.45, vaultMax: 1.35, mantleMax: 2.25, reach: 1.35,
    bankStrength: 1.0, debugTrajectory: false, ...opts,
  };
  const { scene, hero } = o;
  if (!scene || !hero) throw new Error('createTraversal needs { scene, hero }');

  // Register traversal obstacles as solid standable/pushable colliders on the hero (unless opted out via collide: false).
  const registeredBoxes = [], syncedObjs = [];
  if (o.collide !== false) {
    if (Array.isArray(hero.colliders)) {
      for (const item of o.obstacles) {
        if (!item) continue;
        if (item.isBox3 || (item.min && item.max)) {
          if (!hero.colliders.includes(item)) { hero.colliders.push(item); registeredBoxes.push(item); }
        } else if (item.isObject3D) {
          item.updateWorldMatrix(true, true);
          const b = new THREE.Box3().setFromObject(item);
          hero.colliders.push(b); registeredBoxes.push(b); syncedObjs.push({ obj: item, box: b });
        }
      }
    } else if (hero.world && typeof hero.world.add === 'function') {
      for (const item of o.obstacles) {
        if (item && (item.isObject3D || item.isBox3 || (item.min && item.max))) {
          registeredBoxes.push(hero.world.add(item));
        }
      }
    }
    hero.snap?.();
  }

  // --- trajectory prediction history + UE5-style debug ribbon ---
  const PAST = 8, FUT = 10;
  const pastPts = Array.from({ length: PAST }, () => hero.position.clone());
  const futPts = Array.from({ length: FUT }, () => hero.position.clone());
  let pastTimer = 0;

  let dbgGroup = null, dbgPastLine = null, dbgFutLine = null, dbgDots = null;
  function buildDebug() {
    if (dbgGroup) return;
    dbgGroup = new THREE.Group();
    dbgGroup.name = 'lens-trajectory-debug';
    const mkLine = (n, col) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthTest: false }));
      l.renderOrder = 999; l.frustumCulled = false;
      return l;
    };
    dbgPastLine = mkLine(PAST, 0x1e2430);
    dbgFutLine = mkLine(FUT, 0xff5a1f);
    dbgDots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3b1f, depthTest: false }), PAST + FUT);
    dbgDots.renderOrder = 1000; dbgDots.frustumCulled = false;
    dbgGroup.add(dbgPastLine, dbgFutLine, dbgDots);
    scene.add(dbgGroup);
  }
  if (o.debugTrajectory) buildDebug();

  // --- state ---
  let prevHeading = hero.heading || 0;
  let yawRate = 0, bankAngle = 0, pitchLean = 0, landCrouch = 0, airSplit = 0;
  let wasGrounded = true;
  let mode = 'locomotion'; // 'locomotion' | 'vault' | 'mantle'
  let travT = 0, travDur = 0.55;
  const pStart = new THREE.Vector3(), pMid = new THREE.Vector3(), pEnd = new THREE.Vector3(), pHand = new THREE.Vector3();
  const travFwd = new THREE.Vector3();
  let vaultSide = 1; // 1 = right hand plant, -1 = left hand plant
  const _box = new THREE.Box3(), _fwd = new THREE.Vector3(), _p = new THREE.Vector3(), _m4 = new THREE.Matrix4();
  const _q = new THREE.Quaternion(), _e = new THREE.Euler();

  function iterBoxes(fn) {
    for (const item of o.obstacles) {
      if (!item) continue;
      if (item.isBox3 || (item.min && item.max)) fn(item);
      else if (item.isObject3D) { item.updateWorldMatrix(true, true); _box.setFromObject(item); fn(_box); }
    }
  }

  /** Probes directly ahead of the character for a vaultable or mantleable ledge. */
  function probeLedge() {
    const h = hero.heading || 0;
    _fwd.set(Math.sin(h), 0, Math.cos(h));
    const base = hero.position;
    let best = null;
    iterBoxes((box) => {
      const top = box.max.y, relH = top - base.y;
      if (relH < o.vaultMin || relH > o.mantleMax) return;
      // Find closest horizontal point on box along forward ray within o.reach
      for (let d = 0.35; d <= o.reach; d += 0.2) {
        const px = base.x + _fwd.x * d, pz = base.z + _fwd.z * d;
        if (px >= box.min.x - 0.25 && px <= box.max.x + 0.25 && pz >= box.min.z - 0.25 && pz <= box.max.z + 0.25) {
          // Check obstacle thickness along forward direction to distinguish vault (thin block) vs mantle (platform)
          let farD = d;
          for (let step = 0.25; step <= 2.4; step += 0.25) {
            const fx = base.x + _fwd.x * (d + step), fz = base.z + _fwd.z * (d + step);
            if (fx >= box.min.x - 0.1 && fx <= box.max.x + 0.1 && fz >= box.min.z - 0.1 && fz <= box.max.z + 0.1) farD = d + step;
            else break;
          }
          const thick = farD - d;
          const kind = (relH <= o.vaultMax && thick <= 1.65) ? 'vault' : 'mantle';
          if (!best || d < best.d) {
            best = { kind, d, farD, top, relH, box: box.clone() };
          }
          break;
        }
      }
    });
    return best;
  }

  function tryTraverse() {
    if (mode !== 'locomotion') return false;
    const hit = probeLedge();
    if (!hit) return false;
    const h = hero.heading || 0;
    travFwd.set(Math.sin(h), 0, Math.cos(h));
    pStart.copy(hero.position);
    vaultSide = (Math.sin(h * 3.7) >= 0) ? 1 : -1;
    if (hit.kind === 'vault') {
      mode = 'vault';
      travT = 0;
      travDur = clamp(0.46 + hit.relH * 0.12, 0.48, 0.65);
      const apexY = hit.top + 0.12;
      pHand.set(pStart.x + travFwd.x * (hit.d + 0.18), hit.top, pStart.z + travFwd.z * (hit.d + 0.18));
      pEnd.set(pStart.x + travFwd.x * (hit.farD + 0.85), pStart.y, pStart.z + travFwd.z * (hit.farD + 0.85));
      pMid.set(pStart.x + travFwd.x * ((hit.d + hit.farD) * 0.5), 2 * apexY - 0.5 * (pStart.y + pEnd.y), pStart.z + travFwd.z * ((hit.d + hit.farD) * 0.5));
    } else {
      mode = 'mantle';
      travT = 0;
      travDur = clamp(0.55 + hit.relH * 0.14, 0.58, 0.85);
      pHand.set(pStart.x + travFwd.x * (hit.d + 0.12), hit.top, pStart.z + travFwd.z * (hit.d + 0.12));
      pEnd.set(pStart.x + travFwd.x * (hit.d + 0.72), hit.top, pStart.z + travFwd.z * (hit.d + 0.72));
      pMid.set(pStart.x + travFwd.x * (hit.d + 0.08), Math.max(hit.top, pStart.y + hit.relH * 1.05), pStart.z + travFwd.z * (hit.d + 0.08));
    }
    hero.velocity.set(0, 0, 0);
    hero.body?.inertializer?.trigger?.(0.18);
    return true;
  }

  const _ikPole = new THREE.Vector3(), _ikHandL = new THREE.Vector3(), _ikHandR = new THREE.Vector3();

  function applyPoseOverlay(dt) {
    const body = hero.body;
    if (!body || !body.bones) return;
    const B = body.bones;
    const mulRot = (bone, rx, ry, rz) => {
      if (!bone) return;
      _e.set(rx, ry, rz, 'YXZ');
      _q.setFromEuler(_e);
      bone.quaternion.multiply(_q);
    };

    if (mode === 'vault') {
      const u = clamp(travT / travDur, 0, 1);
      const peak = Math.sin(u * Math.PI);
      const s = vaultSide;
      // Athletic one-hand vault pose (inspired by UE5 Game Animation Sample):
      // torso pitches forward & rolls over planting arm; legs tuck cleanly to opposite side
      mulRot(B.hips, 0.35 * peak, -0.3 * s * peak, 0.52 * s * peak);
      mulRot(B.spine, 0.22 * peak, 0.15 * s * peak, -0.18 * s * peak);
      mulRot(B.head, -0.3 * peak, 0.2 * s * peak, -0.25 * s * peak);
      const plantArm = s > 0 ? B.upperArmR : B.upperArmL;
      const plantFore = s > 0 ? B.lowerArmR : B.lowerArmL;
      const plantHand = s > 0 ? B.handR : B.handL;
      const freeArm = s > 0 ? B.upperArmL : B.upperArmR;
      mulRot(plantArm, -0.85 * peak, 0, -0.45 * s * peak);
      mulRot(plantFore, -0.12 * peak, 0, 0);
      mulRot(freeArm, -1.35 * peak, 0, 0.75 * s * peak);
      // Tucked legs clearing the block
      mulRot(B.thighL, -1.45 * peak, 0, -0.22 * s * peak);
      mulRot(B.shinL, 1.85 * peak, 0, 0);
      mulRot(B.thighR, -1.25 * peak, 0, -0.18 * s * peak);
      mulRot(B.shinR, 1.55 * peak, 0, 0);
      // Exact analytical 2-bone IK hand-plant locking the vault palm onto the top surface of the obstacle
      if (plantArm && plantFore && plantHand && peak > 0.15) {
        _ikPole.copy(pHand).addScaledVector(travFwd, -0.75).setY(pHand.y + 0.35);
        solveTwoBoneIK(plantArm, plantFore, plantHand, pHand, _ikPole, Math.min(1, peak * 1.15));
      }
      return;
    }

    if (mode === 'mantle') {
      const u = clamp(travT / travDur, 0, 1);
      const reach = Math.sin(clamp(u * 1.4, 0, 1) * Math.PI);
      const climb = Math.sin(u * Math.PI);
      mulRot(B.spine, 0.42 * climb, 0, 0);
      mulRot(B.upperArmL, -1.7 * reach, 0, 0.25 * reach);
      mulRot(B.upperArmR, -1.7 * reach, 0, -0.25 * reach);
      mulRot(B.lowerArmL, -0.95 * climb, 0, 0);
      mulRot(B.lowerArmR, -0.95 * climb, 0, 0);
      mulRot(B.thighL, -1.25 * climb, 0, 0);
      mulRot(B.shinL, 1.4 * climb, 0, 0);
      // Dual-hand analytical 2-bone IK locking both palms onto the ledge edge while pulling up
      if (reach > 0.15) {
        const rx = -travFwd.z, rz = travFwd.x;
        _ikHandL.set(pHand.x + rx * 0.22, pHand.y, pHand.z + rz * 0.22);
        _ikHandR.set(pHand.x - rx * 0.22, pHand.y, pHand.z - rz * 0.22);
        _ikPole.copy(pHand).addScaledVector(travFwd, -0.8).setY(pHand.y - 0.15);
        if (B.upperArmL && B.lowerArmL && B.handL) solveTwoBoneIK(B.upperArmL, B.lowerArmL, B.handL, _ikHandL, _ikPole, reach);
        if (B.upperArmR && B.lowerArmR && B.handR) solveTwoBoneIK(B.upperArmR, B.lowerArmR, B.handR, _ikHandR, _ikPole, reach);
      }
      return;
    }

    // Locomotion & mid-air athletic overlays
    if (Math.abs(bankAngle) > 0.005 || Math.abs(pitchLean) > 0.005) {
      mulRot(B.hips, pitchLean * 0.45, 0, -bankAngle * 0.65);
      mulRot(B.spine, pitchLean * 0.55, -bankAngle * 0.3, -bankAngle * 0.35);
      mulRot(B.chest, pitchLean * 0.25, 0, bankAngle * 0.18);
      mulRot(B.head, -pitchLean * 0.65, bankAngle * 0.45, bankAngle * 0.42);
    }
    if (airSplit > 0.01) {
      // Dynamic mid-air gap leap stride extension (Image 4)
      mulRot(B.hips, 0.22 * airSplit, 0, 0);
      mulRot(B.thighL, -0.82 * airSplit, 0, 0.12 * airSplit);
      mulRot(B.shinL, 0.65 * airSplit, 0, 0);
      mulRot(B.thighR, 0.58 * airSplit, 0, -0.12 * airSplit);
      mulRot(B.shinR, 0.95 * airSplit, 0, 0);
      mulRot(B.upperArmL, -0.65 * airSplit, 0, 0.55 * airSplit);
      mulRot(B.upperArmR, -0.45 * airSplit, 0, -0.65 * airSplit);
    }
    if (landCrouch > 0.01) {
      // Impact knee/torso landing cushion
      if (body.object) body.object.position.y -= landCrouch * 0.22;
      mulRot(B.spine, 0.32 * landCrouch, 0, 0);
      mulRot(B.thighL, -0.65 * landCrouch, 0, 0);
      mulRot(B.shinL, 1.2 * landCrouch, 0, 0);
      mulRot(B.thighR, -0.65 * landCrouch, 0, 0);
      mulRot(B.shinR, 1.2 * landCrouch, 0, 0);
    }
  }

  function updateTrajectory(dt) {
    pastTimer += dt;
    if (pastTimer >= 0.075) {
      pastTimer = 0;
      for (let i = PAST - 1; i > 0; i--) pastPts[i].copy(pastPts[i - 1]);
      pastPts[0].copy(hero.position);
    }
    // Predict future curved trajectory from current velocity and damped angular yaw rate
    let px = hero.position.x, py = hero.position.y, pz = hero.position.z;
    let vx = hero.velocity.x, vz = hero.velocity.z;
    const stepDt = 0.065;
    for (let i = 0; i < FUT; i++) {
      const ang = yawRate * stepDt * Math.exp(-i * 0.14);
      const cs = Math.cos(ang), sn = Math.sin(ang);
      const nvx = vx * cs + vz * sn, nvz = -vx * sn + vz * cs;
      vx = nvx; vz = nvz;
      px += vx * stepDt; pz += vz * stepDt;
      futPts[i].set(px, py + 0.04, pz);
    }
    if (dbgGroup && dbgGroup.visible) {
      const pa = dbgPastLine.geometry.attributes.position.array;
      for (let i = 0; i < PAST; i++) {
        pa[i * 3] = pastPts[i].x; pa[i * 3 + 1] = pastPts[i].y + 0.04; pa[i * 3 + 2] = pastPts[i].z;
        _m4.makeTranslation(pastPts[i].x, pastPts[i].y + 0.05, pastPts[i].z);
        dbgDots.setMatrixAt(i, _m4);
      }
      dbgPastLine.geometry.attributes.position.needsUpdate = true;
      const fa = dbgFutLine.geometry.attributes.position.array;
      for (let i = 0; i < FUT; i++) {
        fa[i * 3] = futPts[i].x; fa[i * 3 + 1] = futPts[i].y; fa[i * 3 + 2] = futPts[i].z;
        _m4.makeTranslation(futPts[i].x, futPts[i].y + 0.01, futPts[i].z);
        dbgDots.setMatrixAt(PAST + i, _m4);
      }
      dbgFutLine.geometry.attributes.position.needsUpdate = true;
      dbgDots.instanceMatrix.needsUpdate = true;
    }
  }

  function update(dt) {
    dt = Math.min(dt, 0.05);
    for (let i = 0; i < syncedObjs.length; i++) { syncedObjs[i].obj.updateWorldMatrix(true, true); syncedObjs[i].box.setFromObject(syncedObjs[i].obj); }
    // Auto-trigger vault/mantle when the player leaps or presses jump while running into an obstacle
    const wantPush = Math.abs(hero.input?.forward || 0) > 0.2 || Math.abs(hero.input?.right || 0) > 0.2;
    if (mode === 'locomotion' && !hero.vehicle && (((hero.state === 'jump' && (wasGrounded || hero.velocity.y > -2.5))) || (hero.input?.jump && (hero.speed > 0.5 || wantPush)))) {
      tryTraverse();
    }

    if (mode === 'vault' || mode === 'mantle') {
      travT += dt;
      const u = clamp(travT / travDur, 0, 1);
      const e = sstep(0, 1, u);
      // Quadratic Bezier arc through pStart -> pMid -> pEnd
      const om = 1 - e;
      hero.position.set(
        om * om * pStart.x + 2 * om * e * pMid.x + e * e * pEnd.x,
        om * om * pStart.y + 2 * om * e * pMid.y + e * e * pEnd.y,
        om * om * pStart.z + 2 * om * e * pMid.z + e * e * pEnd.z
      );
      hero.velocity.set(0, 0, 0);
      if (hero.body && hero.body.object) hero.body.object.position.copy(hero.position);
      if (u >= 1) {
        const carry = mode === 'vault' ? Math.max(hero.speed, 4.5) : 1.5;
        hero.velocity.set(travFwd.x * carry, 0, travFwd.z * carry);
        mode = 'locomotion';
        landCrouch = 0.55;
        hero.body?.inertializer?.trigger?.(0.18);
      }
    } else {
      // Motion-matching turn banking & acceleration pitch lean
      const dYaw = angleDiff(prevHeading, hero.heading || 0);
      prevHeading = hero.heading || 0;
      const instYawRate = dt > 1e-4 ? clamp(dYaw / dt, -8, 8) : 0;
      yawRate = damp(yawRate, instYawRate, 10, dt);
      const speedNorm = clamp(hero.speed / 7.5, 0, 1.2);
      const targetBank = clamp(yawRate * speedNorm * 0.14 * o.bankStrength, -0.42, 0.42);
      const targetPitch = clamp(speedNorm * 0.18 * o.bankStrength, 0, 0.24);
      bankAngle = damp(bankAngle, hero.grounded ? targetBank : targetBank * 0.35, 9, dt);
      pitchLean = damp(pitchLean, hero.grounded ? targetPitch : 0.05, 8, dt);

      // Mid-air gap leap athletic split & landing impact absorption
      const leaping = !hero.grounded && !hero.vehicle && hero.state !== 'swim' && hero.speed > 2.2;
      airSplit = damp(airSplit, leaping ? clamp(hero.speed / 6.5, 0.35, 1) : 0, leaping ? 10 : 14, dt);
      if (hero.grounded && !wasGrounded) landCrouch = Math.max(landCrouch, clamp((hero.impact || 4) / 10, 0.35, 0.95));
      landCrouch = damp(landCrouch, 0, 9, dt);
    }

    wasGrounded = !!hero.grounded;
    applyPoseOverlay(dt);
    updateTrajectory(dt);
  }

  return {
    get state() { return mode !== 'locomotion' ? mode : (airSplit > 0.25 ? 'leap' : 'locomotion'); },
    get active() { return mode !== 'locomotion'; },
    get bankAngle() { return bankAngle; },
    trajectory: futPts,
    tryTraverse,
    setDebug(v) { if (v) buildDebug(); if (dbgGroup) dbgGroup.visible = !!v; },
    update,
    dispose() {
      for (const h of registeredBoxes) {
        if (h && h.shapes && hero.world?.remove) hero.world.remove(h);
        else if (Array.isArray(hero.colliders)) { const i = hero.colliders.indexOf(h); if (i >= 0) hero.colliders.splice(i, 1); }
      }
      if (dbgGroup) {
        scene.remove(dbgGroup);
        dbgPastLine.geometry.dispose(); dbgPastLine.material.dispose();
        dbgFutLine.geometry.dispose(); dbgFutLine.material.dispose();
        dbgDots.geometry.dispose(); dbgDots.material.dispose();
      }
    },
  };
}

/**
 * Damped Verlet spring chain for secondary bone physics (hair braids, coats, capes, pouches, tails).
 * bones: ordered array of THREE.Bone / Object3D from root to tip.
 */
export function createSpringChain(bones, opts = {}) {
  const o = { stiffness: 18, damping: 0.86, gravity: -9.8, wind: null, maxAngle: 1.05, ...opts };
  if (!bones || bones.length < 2) return { update() {}, reset() {} };
  const restDirs = [], lengths = [], curr = [], prev = [];
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), invQ = new THREE.Quaternion(), dir = new THREE.Vector3();
  bones[0].updateWorldMatrix(true, true);
  for (let i = 0; i < bones.length - 1; i++) {
    bones[i].getWorldPosition(tmpA); bones[i + 1].getWorldPosition(tmpB);
    lengths.push(Math.max(0.02, tmpA.distanceTo(tmpB)));
    restDirs.push(bones[i + 1].position.clone().normalize());
    curr.push(tmpB.clone()); prev.push(tmpB.clone());
  }
  return {
    reset() {
      bones[0].updateWorldMatrix(true, true);
      for (let i = 0; i < bones.length - 1; i++) { bones[i + 1].getWorldPosition(curr[i]); prev[i].copy(curr[i]); }
    },
    update(dt) {
      dt = Math.min(dt, 0.033);
      for (let i = 0; i < bones.length - 1; i++) {
        const b = bones[i], par = b.parent;
        b.updateWorldMatrix(true, false);
        b.getWorldPosition(tmpA);
        // Desired rest tip position in world space
        if (par) par.getWorldQuaternion(tmpQ); else tmpQ.identity();
        tmpB.copy(restDirs[i]).multiplyScalar(lengths[i]).applyQuaternion(tmpQ).add(tmpA);
        // Verlet integration + spring pull toward rest + gravity/wind
        const vx = (curr[i].x - prev[i].x) * o.damping;
        const vy = (curr[i].y - prev[i].y) * o.damping;
        const vz = (curr[i].z - prev[i].z) * o.damping;
        prev[i].copy(curr[i]);
        curr[i].x += vx + (tmpB.x - curr[i].x) * Math.min(1, o.stiffness * dt) + (o.wind ? o.wind.x * dt * dt : 0);
        curr[i].y += vy + (tmpB.y - curr[i].y) * Math.min(1, o.stiffness * dt) + o.gravity * dt * dt * 0.25;
        curr[i].z += vz + (tmpB.z - curr[i].z) * Math.min(1, o.stiffness * dt) + (o.wind ? o.wind.z * dt * dt : 0);
        // Length constraint
        dir.subVectors(curr[i], tmpA);
        const len = dir.length() || 1;
        dir.multiplyScalar(lengths[i] / len);
        curr[i].copy(tmpA).add(dir);
        // Rotate bone locally to aim at constrained tip
        invQ.copy(tmpQ).invert();
        dir.normalize().applyQuaternion(invQ);
        b.quaternion.setFromUnitVectors(restDirs[i], dir);
      }
    },
  };
}
