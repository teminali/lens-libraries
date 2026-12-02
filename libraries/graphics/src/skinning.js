/**
 * lens-graphics/skinning.js: Pixar-clean GPU Dual Quaternion Skinning (DQS) & UE5-style Pose Inertialization, for three.js r160 and later.
 *
 * Replaces Three.js Linear Blend Skinning (LBS) in-place via shader chunk injection (reading Three.js's existing
 * `getBoneMatrix` bone texture so any bone count works with zero extra CPU uploads and full CSM shadow compatibility),
 * eliminating "candy-wrapper" volume collapse when wrists, shoulders, waists, and hips twist.
 *
 * Also provides `createInertializer(bones, opts)`: critically damped spring pose-difference decay (Gears 5 / UE5
 * Inertialization) that eliminates animation pops across abrupt transitions (sprint -> vault -> mantle -> hit -> sprint)
 * with C1 velocity continuity.
 *
 *   import { enableDualQuaternionSkinning, createInertializer } from 'lens-graphics/skinning.js';
 *   const dqs = enableDualQuaternionSkinning(hero.body);        // works on loadModel/loadCharacter/createFigure body or any Object3D/SkinnedMesh
 *   const inert = createInertializer(hero.body.bones, { duration: 0.22 });
 *   // when changing animation state abruptly: inert.trigger();
 *   // every frame right after body.update(dt): inert.update(dt);
 *
 * Exports:
 *   enableDualQuaternionSkinning(target, opts?: { weight?: 1.0 }) -> { meshes, setWeight(0..1), dispose() }
 *   createInertializer(bones, opts?: { duration?: 0.22, maxAngle?: 2.4, trackHips?: true }) -> { trigger(duration?), update(dt), active, reset() }
 */
import * as THREE from 'three';

const DQS_PARS = /* glsl */`
uniform float uLensDqsWeight;

vec4 lensMat3ToQuat(mat3 m) {
  float tr = m[0][0] + m[1][1] + m[2][2];
  vec4 q;
  if (tr > 0.0) {
    float s = sqrt(tr + 1.0) * 2.0;
    q = vec4((m[1][2] - m[2][1]) / s, (m[2][0] - m[0][2]) / s, (m[0][1] - m[1][0]) / s, 0.25 * s);
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    float s = sqrt(max(1.0 + m[0][0] - m[1][1] - m[2][2], 1e-8)) * 2.0;
    q = vec4(0.25 * s, (m[0][1] + m[1][0]) / s, (m[2][0] + m[0][2]) / s, (m[1][2] - m[2][1]) / s);
  } else if (m[1][1] > m[2][2]) {
    float s = sqrt(max(1.0 + m[1][1] - m[0][0] - m[2][2], 1e-8)) * 2.0;
    q = vec4((m[0][1] + m[1][0]) / s, 0.25 * s, (m[1][2] + m[2][1]) / s, (m[2][0] - m[0][2]) / s);
  } else {
    float s = sqrt(max(1.0 + m[2][2] - m[0][0] - m[1][1], 1e-8)) * 2.0;
    q = vec4((m[2][0] + m[0][2]) / s, (m[1][2] + m[2][1]) / s, 0.25 * s, (m[0][1] - m[1][0]) / s);
  }
  return normalize(q);
}

void lensMat4ToDQ(mat4 M, out vec4 qR, out vec4 qD, out float uniScale) {
  float sx = length(M[0].xyz);
  float sy = length(M[1].xyz);
  float sz = length(M[2].xyz);
  uniScale = (sx + sy + sz) * 0.3333333;
  mat3 R = mat3(M[0].xyz / max(sx, 1e-6), M[1].xyz / max(sy, 1e-6), M[2].xyz / max(sz, 1e-6));
  qR = lensMat3ToQuat(R);
  vec3 t = M[3].xyz;
  qD = 0.5 * vec4(
     t.x * qR.w + t.y * qR.z - t.z * qR.y,
    -t.x * qR.z + t.y * qR.w + t.z * qR.x,
     t.x * qR.y - t.y * qR.x + t.z * qR.w,
    -t.x * qR.x - t.y * qR.y - t.z * qR.z
  );
}

vec3 lensQuatRot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
`;

const DQS_BASE = /* glsl */`
#ifdef USE_SKINNING
  vec4 lensQR0, lensQD0, lensQR1, lensQD1, lensQR2, lensQD2, lensQR3, lensQD3;
  float lensS0, lensS1, lensS2, lensS3;
  lensMat4ToDQ(boneMatX, lensQR0, lensQD0, lensS0);
  lensMat4ToDQ(boneMatY, lensQR1, lensQD1, lensS1);
  lensMat4ToDQ(boneMatZ, lensQR2, lensQD2, lensS2);
  lensMat4ToDQ(boneMatW, lensQR3, lensQD3, lensS3);

  // Antipodality neighborhood enforcement: shortest-arc quaternion blending
  if (dot(lensQR0, lensQR1) < 0.0) { lensQR1 = -lensQR1; lensQD1 = -lensQD1; }
  if (dot(lensQR0, lensQR2) < 0.0) { lensQR2 = -lensQR2; lensQD2 = -lensQD2; }
  if (dot(lensQR0, lensQR3) < 0.0) { lensQR3 = -lensQR3; lensQD3 = -lensQD3; }

  vec4 lensBR = lensQR0 * skinWeight.x + lensQR1 * skinWeight.y + lensQR2 * skinWeight.z + lensQR3 * skinWeight.w;
  vec4 lensBD = lensQD0 * skinWeight.x + lensQD1 * skinWeight.y + lensQD2 * skinWeight.z + lensQD3 * skinWeight.w;
  float lensScale = lensS0 * skinWeight.x + lensS1 * skinWeight.y + lensS2 * skinWeight.z + lensS3 * skinWeight.w;
  float lensInvL = 1.0 / max(length(lensBR), 1e-6);
  lensBR *= lensInvL;
  lensBD = (lensBD - lensBR * dot(lensBR, lensBD)) * lensInvL;
#endif
`;

const DQS_NORMAL = /* glsl */`
#ifdef USE_SKINNING
  vec3 lensDqsNormal = lensQuatRot(lensBR, mat3(bindMatrix) * objectNormal);
  vec3 lensDqsNormalOut = normalize(mat3(bindMatrixInverse) * lensDqsNormal);

  // Standard LBS normal for smooth live blending via uLensDqsWeight
  mat4 skinMatrix = mat4( 0.0 );
  skinMatrix += skinWeight.x * boneMatX;
  skinMatrix += skinWeight.y * boneMatY;
  skinMatrix += skinWeight.z * boneMatZ;
  skinMatrix += skinWeight.w * boneMatW;
  skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
  vec3 lensLbsNormalOut = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
  objectNormal = normalize(mix(lensLbsNormalOut, lensDqsNormalOut, uLensDqsWeight));
  #ifdef USE_TANGENT
    vec3 lensDqsTan = mat3(bindMatrixInverse) * lensQuatRot(lensBR, mat3(bindMatrix) * objectTangent);
    vec3 lensLbsTan = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
    objectTangent = normalize(mix(lensLbsTan, lensDqsTan, uLensDqsWeight));
  #endif
#endif
`;

const DQS_VERTEX = /* glsl */`
#ifdef USE_SKINNING
  vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
  vec3 lensP = skinVertex.xyz * lensScale;
  vec3 lensTrans = 2.0 * (lensBR.w * lensBD.xyz - lensBD.w * lensBR.xyz + cross(lensBR.xyz, lensBD.xyz));
  vec4 lensDqsPos = bindMatrixInverse * vec4(lensQuatRot(lensBR, lensP) + lensTrans, 1.0);

  vec4 skinned = vec4( 0.0 );
  skinned += boneMatX * skinVertex * skinWeight.x;
  skinned += boneMatY * skinVertex * skinWeight.y;
  skinned += boneMatZ * skinVertex * skinWeight.z;
  skinned += boneMatW * skinVertex * skinWeight.w;
  vec4 lensLbsPos = bindMatrixInverse * skinned;

  transformed = mix(lensLbsPos.xyz, lensDqsPos.xyz, uLensDqsWeight);
#endif
`;

function patchMaterialDQS(mat, weightUniform) {
  if (!mat) return null;
  if (mat.userData?.__lensDqsUniform) {
    mat.userData.__lensDqsUniform.value = weightUniform.value;
    return mat.userData.__lensDqsUniform;
  }
  const u = { value: weightUniform.value };
  (mat.userData ||= {}).__lensDqs = true;
  mat.userData.__lensDqsUniform = u;
  const prevCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey;

  mat.customProgramCacheKey = () => `${prevCacheKey ? prevCacheKey.call(mat) : ''}|lens-dqs-v2`;
  mat.onBeforeCompile = function (shader, renderer) {
    if (typeof prevCompile === 'function') prevCompile.call(this, shader, renderer);
    shader.uniforms.uLensDqsWeight = u;
    if (!shader.vertexShader.includes('lensMat4ToDQ')) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${DQS_PARS}`)
        .replace('#include <skinbase_vertex>', `#include <skinbase_vertex>\n${DQS_BASE}`)
        .replace('#include <skinnormal_vertex>', DQS_NORMAL)
        .replace('#include <skinning_vertex>', DQS_VERTEX);
    }
  };
  mat.needsUpdate = true;
  return u;
}

/**
 * Enables Pixar-clean GPU Dual Quaternion Skinning on every SkinnedMesh inside a body, Group, or SkinnedMesh.
 * Chains cleanly with sky.js CSM shadows and custom materials.
 */
export function enableDualQuaternionSkinning(target, opts = {}) {
  const weightUniform = { value: opts.weight ?? 1.0 };
  const root = target?.object || target;
  const meshes = [];
  const uniforms = [];
  if (root && typeof root.traverse === 'function') {
    root.traverse((obj) => {
      if (!obj.isSkinnedMesh) return;
      meshes.push(obj);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        const u = patchMaterialDQS(m, weightUniform);
        if (u && !uniforms.includes(u)) uniforms.push(u);
      }
    });
  }
  return {
    meshes,
    uniform: weightUniform,
    setWeight(w) {
      const v = THREE.MathUtils.clamp(Number(w) || 0, 0, 1);
      weightUniform.value = v;
      for (const u of uniforms) u.value = v;
    },
    get weight() { return weightUniform.value; },
    dispose() {
      weightUniform.value = 0;
      for (const u of uniforms) u.value = 0;
    },
  };
}

/**
 * UE5 / Gears 5 Critically Damped Spring Pose Inertialization.
 * Smooths abrupt animation transitions (sprint -> vault -> mantle -> hit -> idle) by decaying
 * the exact quaternion rotation & hip-position deltas with C1 velocity continuity instead of popping.
 */
export function createInertializer(bones, opts = {}) {
  const defaultDuration = opts.duration ?? 0.22;
  const maxAngle = opts.maxAngle ?? 2.4;
  const trackHips = opts.trackHips !== false;

  const list = Array.isArray(bones)
    ? bones.filter((b) => b && b.isObject3D)
    : Object.entries(bones || {}).filter(([, b]) => b && b.isObject3D).map(([, b]) => b);

  const hipsBone = (!Array.isArray(bones) && bones?.hips) || list[0] || null;

  const states = list.map((bone) => ({
    bone,
    prevQ: bone.quaternion.clone(),
    vel: new THREE.Vector3(),    // angular velocity (rad/s in bone local space)
    off: new THREE.Vector3(),    // active inertialization rotation vector offset
    offVel: new THREE.Vector3(), // offset decay velocity
    prevPos: bone.position.clone(),
    posVel: new THREE.Vector3(),
    posOff: new THREE.Vector3(),
    posOffVel: new THREE.Vector3(),
    isHips: trackHips && bone === hipsBone,
  }));

  let omega0 = 4.0 / Math.max(defaultDuration, 0.04);
  let pendingCapture = false;
  let initialized = false;
  let active = false;

  const _qInv = new THREE.Quaternion();
  const _qDiff = new THREE.Quaternion();
  const _qOff = new THREE.Quaternion();
  const _axis = new THREE.Vector3();
  const _curV = new THREE.Vector3();

  function quatToRotVec(q, out) {
    let w = q.w, x = q.x, y = q.y, z = q.z;
    if (w < 0) { w = -w; x = -x; y = -y; z = -z; }
    const sinHalf = Math.hypot(x, y, z);
    if (sinHalf < 1e-6) return out.set(0, 0, 0);
    const angle = 2 * Math.atan2(sinHalf, Math.min(1, w));
    const clamped = Math.min(angle, maxAngle);
    return out.set(x / sinHalf, y / sinHalf, z / sinHalf).multiplyScalar(clamped);
  }

  function rotVecToQuat(v, out) {
    const a = v.length();
    if (a < 1e-6) return out.identity();
    const s = Math.sin(a * 0.5) / a;
    return out.set(v.x * s, v.y * s, v.z * s, Math.cos(a * 0.5));
  }

  function dampSpringVec(x, v, w, dt) {
    const e = Math.exp(-w * dt);
    const nx = (x.x + (v.x + w * x.x) * dt) * e;
    const ny = (x.y + (v.y + w * x.y) * dt) * e;
    const nz = (x.z + (v.z + w * x.z) * dt) * e;
    const nvx = (v.x - w * (v.x + w * x.x) * dt) * e;
    const nvy = (v.y - w * (v.y + w * x.y) * dt) * e;
    const nvz = (v.z - w * (v.z + w * x.z) * dt) * e;
    x.set(nx, ny, nz);
    v.set(nvx, nvy, nvz);
  }

  return {
    get active() { return active; },
    /** Call when switching animation states/clips abruptly to start a velocity-continuous inertial blend. */
    trigger(duration = defaultDuration) {
      omega0 = 4.0 / Math.max(duration, 0.04);
      pendingCapture = true;
    },
    reset() {
      pendingCapture = false;
      active = false;
      for (const s of states) {
        s.prevQ.copy(s.bone.quaternion);
        s.vel.set(0, 0, 0);
        s.off.set(0, 0, 0);
        s.offVel.set(0, 0, 0);
        s.prevPos.copy(s.bone.position);
        s.posVel.set(0, 0, 0);
        s.posOff.set(0, 0, 0);
        s.posOffVel.set(0, 0, 0);
      }
      initialized = true;
    },
    /** Call every frame right after mixer/animator/body.update(dt). */
    update(dt) {
      dt = Math.min(Math.max(dt, 1e-4), 0.05);
      if (!initialized) { this.reset(); return; }

      if (pendingCapture) {
        pendingCapture = false;
        active = true;
        for (const s of states) {
          // Capture exact offset from previous visual pose -> new target pose
          _qInv.copy(s.bone.quaternion).invert();
          _qDiff.copy(s.prevQ).multiply(_qInv);
          quatToRotVec(_qDiff, s.off);
          s.offVel.copy(s.vel);
          if (s.isHips) {
            s.posOff.subVectors(s.prevPos, s.bone.position);
            if (s.posOff.length() > 0.6) s.posOff.setLength(0.6);
            s.posOffVel.copy(s.posVel);
          }
        }
      }

      let maxMag = 0;
      for (const s of states) {
        const curQ = s.bone.quaternion;
        if (active) {
          dampSpringVec(s.off, s.offVel, omega0, dt);
          const mag = s.off.length();
          if (mag > maxMag) maxMag = mag;
          if (mag > 1e-4) {
            rotVecToQuat(s.off, _qOff);
            curQ.premultiply(_qOff).normalize();
          }
          if (s.isHips) {
            dampSpringVec(s.posOff, s.posOffVel, omega0, dt);
            const pm = s.posOff.length();
            if (pm > maxMag) maxMag = pm;
            if (pm > 1e-4) s.bone.position.add(s.posOff);
          }
        }
        // Track continuous visual angular velocity for the next transition capture
        _qInv.copy(s.prevQ).invert();
        _qDiff.copy(curQ).multiply(_qInv);
        quatToRotVec(_qDiff, _curV).multiplyScalar(1 / dt);
        s.vel.lerp(_curV, 0.5);
        s.prevQ.copy(curQ);
        if (s.isHips) {
          _axis.subVectors(s.bone.position, s.prevPos).multiplyScalar(1 / dt);
          s.posVel.lerp(_axis, 0.5);
          s.prevPos.copy(s.bone.position);
        }
      }
      if (active && maxMag < 5e-4) active = false;
    },
  };
}
