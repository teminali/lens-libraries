/**
 * End-to-end headless verification of the Hyper 3D AI Rigging & Physics Animation stack:
 *   1. libraries/hyperrig CLI (Taubin smooth + Loop subdiv + Geodesic Heat-Diffusion Sparse Laplacian skinning -> rigged .glb + .rig.json)
 *   2. GPU Dual Quaternion Skinning (skinning.js enableDualQuaternionSkinning + CSM shader chaining)
 *   3. UE5-style Critically Damped Pose Inertialization (skinning.js createInertializer)
 *   4. Analytical Two-Bone IK with Pole Vector (ragdoll.js solveTwoBoneIK)
 *   5. Active Ragdoll Quaternion PD Torque Controller (ragdoll.js createActiveRagdoll: impulse recoil, knockdown floor contact, recovery)
 */
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = process.env.THREE_DIR;
if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });

const THREE = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { enableDualQuaternionSkinning, createInertializer } = await import('../src/skinning.js');
const { solveTwoBoneIK, createActiveRagdoll } = await import('../src/ragdoll.js');
const { fromGLTF } = await import('../src/model.js');

const ok = (name, cond, info = '') => {
  if (!cond) { console.error(`FAIL ${name}: ${info}`); process.exit(1); }
  console.log(`ok   ${name}${info ? ': ' + info : ''}`);
};

// ---- 1. Real HyperRig CLI end-to-end (subdiv + Taubin smooth + geodesic heat-diffusion skinning) ----
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-hyperrig-test-'));
try {
  // Synthesize a clean multi-limb humanoid OBJ (torso, head, left/right A-pose arms, left/right legs)
  const verts = [], faces = [];
  const addBox = (cx, cy, cz, sx, sy, sz, nx = 4, ny = 6, nz = 4) => {
    const g = new THREE.BoxGeometry(sx, sy, sz, nx, ny, nz);
    const pos = g.attributes.position, idx = g.index;
    const base = verts.length;
    for (let i = 0; i < pos.count; i++) verts.push([pos.getX(i) + cx, pos.getY(i) + cy, pos.getZ(i) + cz]);
    for (let i = 0; i < idx.count; i += 3) faces.push([base + idx.getX(i) + 1, base + idx.getX(i + 1) + 1, base + idx.getX(i + 2) + 1]);
    g.dispose();
  };
  addBox(0, 1.18, 0, 0.34, 0.56, 0.22);       // torso
  addBox(0, 1.62, 0, 0.20, 0.26, 0.22);       // head
  addBox(0.36, 1.24, 0, 0.42, 0.11, 0.11);    // left arm (+X)
  addBox(-0.36, 1.24, 0, 0.42, 0.11, 0.11);   // right arm (-X)
  addBox(0.11, 0.45, 0, 0.13, 0.90, 0.14);    // left leg (+X)
  addBox(-0.11, 0.45, 0, 0.13, 0.90, 0.14);   // right leg (-X)

  const objPath = path.join(tmpDir, 'test_humanoid.obj');
  const glbOut = path.join(tmpDir, 'test_humanoid_rigged.glb');
  fs.writeFileSync(objPath, verts.map((v) => `v ${v[0].toFixed(4)} ${v[1].toFixed(4)} ${v[2].toFixed(4)}`).join('\n') + '\n' + faces.map((f) => `f ${f[0]} ${f[1]} ${f[2]}`).join('\n') + '\n');

  const cliPath = path.resolve(new URL('../../hyperrig/bin/hyperrig.mjs', import.meta.url).pathname);
  const runStatus = spawnSync('node', [cliPath, '--status'], { encoding: 'utf8' });
  ok('hyperrig --status prints valid backend JSON', runStatus.status === 0 && JSON.parse(runStatus.stdout).geodesic?.installed === true);

  const runRig = spawnSync('node', [cliPath, objPath, '--out', glbOut, '--plan', 'biped', '--subdiv', '1', '--smooth', '3', '--height', '1.80'], { encoding: 'utf8' });
  ok('hyperrig CLI rigs + Loop-subdivides humanoid cleanly', runRig.status === 0 && fs.existsSync(glbOut), runRig.stderr || runRig.stdout.trim());

  const metaPath = glbOut.replace(/\.glb$/, '.rig.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  ok('hyperrig metadata reports geodesic Laplacian solver & anatomical capsules', meta.solver === 'geodesic-cotangent-laplacian-heat' && meta.joints.length >= 20 && meta.capsules.length === meta.joints.length && meta.faces > faces.length * 3, `verts=${meta.vertices}, faces=${meta.faces}, joints=${meta.joints.length}`);

  // Parse the emitted rigged .glb directly with Three.js GLTFLoader
  const buf = fs.readFileSync(glbOut);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader();
  const gltf = await new Promise((res, rej) => loader.parse(ab, '', res, rej));
  const body = fromGLTF(gltf, { height: 1.80, dqs: true, inertialize: true });
  ok('hyperrig .glb loads into model.js with full mapped humanoid skeleton & DQS', body.mesh?.isSkinnedMesh && body.bones.hips && body.bones.upperArmL && body.bones.thighR && body.dqs && body.inertializer, `bones=${Object.keys(body.bones).length}`);

  // Verify exact partition of unity on WEIGHTS_0 & zero cross-midline limb bleed
  const posAttr = body.mesh.geometry.attributes.position;
  const wAttr = body.mesh.geometry.attributes.skinWeight;
  const jAttr = body.mesh.geometry.attributes.skinIndex;
  const boneNames = body.skeleton.bones.map((b) => b.name);
  let maxSumErr = 0, leftArmVerts = 0, leftArmBleed = 0;
  for (let i = 0; i < wAttr.count; i++) {
    const sum = wAttr.getX(i) + wAttr.getY(i) + wAttr.getZ(i) + wAttr.getW(i);
    maxSumErr = Math.max(maxSumErr, Math.abs(sum - 1));
    if (posAttr.getX(i) > 0.35 && posAttr.getY(i) > 1.1) {
      leftArmVerts++;
      const js = [jAttr.getX(i), jAttr.getY(i), jAttr.getZ(i), jAttr.getW(i)];
      const ws = [wAttr.getX(i), wAttr.getY(i), wAttr.getZ(i), wAttr.getW(i)];
      let rightW = 0;
      for (let k = 0; k < 4; k++) if (/^Right/.test(boneNames[js[k]] || '')) rightW += ws[k];
      if (rightW > 0.01) leftArmBleed++;
    }
  }
  ok('geodesic heat weights satisfy partition of unity (sum=1.000)', maxSumErr < 1e-3, `maxErr=${maxSumErr.toExponential(2)}`);
  ok('zero cross-midline skinning bleed on far left arm', leftArmVerts > 20 && leftArmBleed === 0, `checked=${leftArmVerts}, bleed=${leftArmBleed}`);

  // ---- 2. GPU Dual Quaternion Skinning shader injection & chaining ----
  let priorCalled = false;
  const mat = new THREE.MeshStandardMaterial();
  mat.onBeforeCompile = () => { priorCalled = true; };
  const mesh2 = new THREE.SkinnedMesh(body.mesh.geometry, mat);
  mesh2.bind(body.skeleton);
  const dqs = enableDualQuaternionSkinning(mesh2, { weight: 1.0 });
  const fakeShader = { uniforms: {}, vertexShader: '#include <skinning_pars_vertex>\n#include <skinnormal_vertex>\n#include <skinning_vertex>' };
  mat.onBeforeCompile(fakeShader, {});
  ok('DQS chains prior onBeforeCompile and injects dual quaternion GLSL', priorCalled && fakeShader.vertexShader.includes('lensMat4ToDQ') && fakeShader.uniforms.uLensDqsWeight.value === 1.0);
  dqs.setWeight(0.5);
  ok('DQS weight updates live', dqs.weight === 0.5 && fakeShader.uniforms.uLensDqsWeight.value === 0.5);

  // ---- 3. Pose Inertialization (C1 critically damped spring decay) ----
  const bTest = new THREE.Bone();
  const inert = createInertializer([bTest], { duration: 0.25 });
  inert.update(1 / 60);
  bTest.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5); // abrupt 90 deg cut
  inert.trigger(0.25);
  inert.update(1 / 60);
  const angStart = bTest.quaternion.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5));
  for (let i = 0; i < 45; i++) {
    bTest.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5);
    inert.update(1 / 60);
  }
  const angEnd = bTest.quaternion.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5));
  ok('pose inertialization absorbs hard 90 deg cut and settles cleanly', angStart > 1.0 && angEnd < 0.02, `errStart=${angStart.toFixed(3)} rad -> errEnd=${angEnd.toFixed(4)} rad`);

  // ---- 4. Analytical Two-Bone IK with Pole Vector ----
  const root = new THREE.Group();
  const sh = new THREE.Bone(); sh.position.set(0, 1.4, 0);
  const el = new THREE.Bone(); el.position.set(0, -0.32, 0); sh.add(el);
  const ha = new THREE.Bone(); ha.position.set(0, -0.30, 0); el.add(ha);
  root.add(sh); root.updateMatrixWorld(true);
  const target = new THREE.Vector3(0.12, 1.15, 0.42);
  const pole = new THREE.Vector3(0.0, 1.15, -0.4); // elbow behind
  solveTwoBoneIK(sh, el, ha, target, pole, 1.0);
  const haW = ha.getWorldPosition(new THREE.Vector3());
  const elW = el.getWorldPosition(new THREE.Vector3());
  ok('2-bone IK locks hand onto 3D ledge target within 1.5 cm', haW.distanceTo(target) < 0.015, `err=${(haW.distanceTo(target) * 100).toFixed(2)} cm`);
  ok('2-bone IK aims elbow cleanly toward pole vector', elW.z < haW.z, `elbowZ=${elW.z.toFixed(2)} < handZ=${haW.z.toFixed(2)}`);

  // ---- 5. Active Ragdoll Quaternion PD Controller (impulse recoil + knockdown floor contact + recovery) ----
  const rag = createActiveRagdoll({ body, heightAt: () => 0, stiffness: 185, damping: 20 });
  for (let i = 0; i < 10; i++) { body.update(1 / 60, { speed: 0, grounded: true }); rag.update(1 / 60); }
  const chestBefore = body.bones.chest.getWorldQuaternion(new THREE.Quaternion());
  rag.impulse('chest', new THREE.Vector3(0, 4, -85));
  let maxRecoil = 0;
  for (let i = 0; i < 18; i++) {
    body.update(1 / 60, { speed: 0, grounded: true });
    rag.update(1 / 60);
    maxRecoil = Math.max(maxRecoil, chestBefore.angleTo(body.bones.chest.getWorldQuaternion(new THREE.Quaternion())));
  }
  ok('active ragdoll physically recoils on chest impulse', maxRecoil > 0.12, `peakRecoil=${(maxRecoil * 57.3).toFixed(1)} deg`);

  rag.knockdown(0.5);
  let minHipsY = 99;
  for (let i = 0; i < 45; i++) {
    body.update(1 / 60, { speed: 0, grounded: true });
    rag.update(1 / 60);
    minHipsY = Math.min(minHipsY, rag.parts[0].pos.y);
  }
  ok('ragdoll knockdown drops toward ground without sinking below floor', minHipsY < 0.85 && minHipsY >= 0.10, `minHipsY=${minHipsY.toFixed(3)} m`);

  for (let i = 0; i < 90; i++) { body.update(1 / 60, { speed: 0, grounded: true }); rag.update(1 / 60); }
  const recErr = Math.abs(rag.parts[0].pos.y - rag.parts[0].targetPos.y);
  ok('ragdoll recovers upright muscular blend automatically', rag.parts[0].blend > 0.95 && recErr < 0.04 && rag.parts[0].pos.y > 0.65, `blend=${rag.parts[0].blend.toFixed(2)}, hipsY=${rag.parts[0].pos.y.toFixed(3)}, targetY=${rag.parts[0].targetPos.y.toFixed(3)}`);
  rag.dispose();
  console.log('\nall passed');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
