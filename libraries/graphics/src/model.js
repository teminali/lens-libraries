/**
 * lens-graphics/model.js: any rigged glTF / GLB character as a lens-graphics body (same interface as figure.js), for three.js r160 and later.
 *
 * Loads the file, finds its skeleton and maps the bone names of common rigs (Mixamo "mixamorig:LeftArm", Quaternius / Kenney "UpperArm.L", Blender rigify-lite
 * "upper_arm.L" / "DEF-thigh.L", VRM "J_Bip_L_UpperArm", Unreal "upperarm_l", Bip01 "Bip01 L Thigh") onto the standard names animator.js uses. It faces the
 * model +Z, scales it to `height` and stands its feet on y = 0. The file's own clips play through an AnimationMixer by state name (idle / walk / run blended by
 * speed with matched timing, jump, fall, sit, swim, death, hit...), crossfaded; any state the file has no clip for (often swim, crawl, sneak, death, hit) falls
 * back to the procedural layer, and the procedural overlays always run on top: foot IK on your ground, look-at, aim, hit flinch, blinks, mouth. mouth(0..1)
 * opens a jaw bone or drives morph targets ('jawOpen', 'mouthOpen', 'viseme_aa', 'A', ... or `mouthMorph`); blinks use 'eyeBlink' / 'blink' style morphs.
 * Many loads of one url share the file (each body is a SkeletonUtils clone).
 *
 *   import { loadModel } from 'lens-graphics/model.js';
 *   const soldier = await loadModel('models/Soldier.glb', { scene, height: 1.8, heightAt });
 *   soldier.object.position.set(2, 0, 0);
 *   // every frame: move soldier.object, then
 *   soldier.update(dt, { lookAt: camera.position });          // speed from the motion, or { speed, state: 'jump', grounded, aim }
 *   soldier.play('Wave'); soldier.react('hit', dir, 0.6); soldier.die(dir); soldier.mouth(line.mouth());
 *
 * Options: scene, position, heading, height (m: default the file's own size when it is between 0.3 and 4 m, else 1.75), heightAt, snap (true), shadows (true),
 * clips ({ state: 'Clip name' } to override the automatic mapping), clipSpeeds ({ walk: m/s, run: m/s }: the ground speed of the file's clips; default measured
 * from root motion, else 1.4 / 4.2 scaled by height), mouthMorph / blinkMorph (morph target names), gait ('normal': used by the procedural fallback),
 * draco (decoder path, e.g. 'https://www.gstatic.com/draco/versioned/decoders/1.5.6/' to read Draco-compressed files), meshopt (true: EXT_meshopt_compression),
 * ktx2 (transcoder path + renderer: { renderer, transcoderPath } to decode KTX2 / Basis Universal GPU-compressed textures), animations (url or array of urls of external
 * mocap GLB animation packs — e.g. Quaternius Universal Animation Library or Mixamo GLBs — automatically retargeted onto this character's skeleton),
 * loader (your own GLTFLoader), bones ({ standardName: 'File bone name' } to fix a mapping by hand), plan ('biped' | 'quadruped': default read from the
 * skeleton's bind pose, so a four-legged rig walks on four legs).
 * Returned (a Promise of) the body: { object, mesh, meshes, skeleton, bones ({ standardName: Bone }), animator, mixer, clips (names), actions, gltf, height,
 *   kind: 'model', gait, state, update(dt, opts), setState(name, { fade }), play(clipName, { fade: 0.25, loop: false }) (an emote: plays once over the body, returns
 *   its length), addAnimations(urlOrGltf) (retargets external mocap clips onto this body live), mouth(v), blink(), look(point|null), react(kind, dir, strength), die(dir), revive(), hand('left'|'right') -> Object3D, head() -> Bone, dispose() }.
 * Also exported: fromGLTF(gltf, opts) (same, from a GLTF you loaded), mapBones(root) -> { standardName: Bone } (the name mapping alone),
 * retargetClip(clip, srcBones, dstBones) -> AnimationClip (retargets any humanoid mocap clip between skeletons using bind-pose alignment).
 * Test files (CC0/MIT, three.js examples): https://threejs.org/examples/models/gltf/Soldier.glb, Xbot.glb, RobotExpressive/RobotExpressive.glb.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createAnimator } from './animator.js';
import { enableDualQuaternionSkinning, createInertializer } from './skinning.js';

const FILES = new Map();
async function makeLoader(opts = {}) {
  const loader = opts.loader || new GLTFLoader();
  if (opts.draco) { const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js'); const d = new DRACOLoader(); d.setDecoderPath(typeof opts.draco === 'string' ? opts.draco : 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/'); loader.setDRACOLoader(d); }
  if (opts.meshopt) { const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js'); loader.setMeshoptDecoder(MeshoptDecoder); }
  if (opts.ktx2 && opts.ktx2.renderer) {
    const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js');
    const k = new KTX2Loader().setTranscoderPath(opts.ktx2.transcoderPath || 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/basis/').detectSupport(opts.ktx2.renderer);
    loader.setKTX2Loader(k);
  }
  return loader;
}
export async function loadModel(url, opts = {}) {
  let p = FILES.get(url);
  if (!p) {
    const loader = await makeLoader(opts);
    p = loader.loadAsync(url); FILES.set(url, p); p.uses = 0;
  }
  const gltf = await p;
  const body = fromGLTF(p.uses++ ? { ...gltf, scene: cloneSkinned(gltf.scene) } : gltf, opts);
  if (opts.animations) {
    const list = Array.isArray(opts.animations) ? opts.animations : [opts.animations];
    for (const a of list) await body.addAnimations(a, opts);
  }
  return body;
}

/** Computes a canonical character-space basis (left, up, forward) from mapped humanoid bones so retargeting is invariant to rig facing or world heading. */
function rigBasis(bones) {
  const wp = (n) => bones[n] ? bones[n].getWorldPosition(new THREE.Vector3()) : null;
  const hips = wp('hips'), head = wp('head') || wp('neck');
  const aL = wp('upperArmL') || wp('thighL'), aR = wp('upperArmR') || wp('thighR');
  if (!hips || !head || !aL || !aR) return new THREE.Quaternion();
  const up = head.clone().sub(hips).normalize();
  const left = aL.clone().sub(aR); left.addScaledVector(up, -left.dot(up)).normalize();
  const fwd = new THREE.Vector3().crossVectors(left, up).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, fwd));
}

const LIMB_CHILD = {
  upperArmL: 'lowerArmL', lowerArmL: 'handL',
  upperArmR: 'lowerArmR', lowerArmR: 'handR',
  thighL: 'shinL', shinL: 'footL',
  thighR: 'shinR', shinR: 'footR',
};
const LIMB_PARENT = {
  lowerArmL: 'upperArmL', handL: 'lowerArmL',
  lowerArmR: 'upperArmR', handR: 'lowerArmR',
  shinL: 'thighL', footL: 'shinL',
  shinR: 'thighR', footR: 'shinR',
};

/** Retargets a humanoid AnimationClip from a source rig (e.g. Mixamo / Quaternius Universal Animation Library) onto any target rig using canonical bind-pose & A-pose/T-pose limb alignment. */
export function retargetClip(clip, srcBones, dstBones) {
  const tracks = [], srcByName = {};
  for (const [std, b] of Object.entries(srcBones)) if (b) srcByName[b.name] = { std, bone: b };
  const qSrcBasisInv = rigBasis(srcBones).invert();
  const qDstBasisInv = rigBasis(dstBones).invert();
  const qSrcRest = {}, qDstRest = {};
  for (const [std, b] of Object.entries(srcBones)) if (b) qSrcRest[std] = b.quaternion.clone();
  for (const [std, b] of Object.entries(dstBones)) if (b) qDstRest[std] = b.quaternion.clone();

  // Compute canonical rest-pose limb direction alignment A[std]: rotates target bind limb direction -> source bind limb direction (resolves A-pose <-> T-pose!)
  const limbAlign = {};
  const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _uS = new THREE.Vector3(), _uD = new THREE.Vector3();
  for (const [std, childStd] of Object.entries(LIMB_CHILD)) {
    const sb = srcBones[std], sc = srcBones[childStd], db = dstBones[std], dc = dstBones[childStd];
    if (!sb || !sc || !db || !dc) continue;
    sb.getWorldPosition(_p0); sc.getWorldPosition(_p1); _uS.subVectors(_p1, _p0).applyQuaternion(qSrcBasisInv);
    db.getWorldPosition(_p0); dc.getWorldPosition(_p1); _uD.subVectors(_p1, _p0).applyQuaternion(qDstBasisInv);
    if (_uS.lengthSq() > 1e-6 && _uD.lengthSq() > 1e-6) {
      _uS.normalize(); _uD.normalize();
      if (_uD.dot(_uS) < 0.998) {
        const qa = new THREE.Quaternion().setFromUnitVectors(_uD, _uS);
        // Clamp extreme anomalous rest angles to safe anatomical range (<= 75 deg)
        const ang = 2 * Math.acos(THREE.MathUtils.clamp(Math.abs(qa.w), 0, 1));
        if (ang > 1.32) qa.slerp(new THREE.Quaternion(), 1 - 1.32 / ang);
        limbAlign[std] = qa;
      }
    }
  }

  const q0 = new THREE.Quaternion(), qDelta = new THREE.Quaternion(), qOut = new THREE.Quaternion(), qParS = new THREE.Quaternion(), qParD = new THREE.Quaternion();
  const qAlignLocal = new THREE.Quaternion();
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.'); if (dot < 0) continue;
    const boneName = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
    const info = srcByName[boneName]; if (!info) continue;
    const dst = dstBones[info.std]; if (!dst) continue;
    if (prop === 'quaternion') {
      const vals = new Float32Array(tr.values.length);
      const rs = qSrcRest[info.std], rd = qDstRest[info.std];
      // Canonical character-space bind alignment (invariant to world heading & source/target rig orientation)
      const ps = (info.bone.parent ? info.bone.parent.getWorldQuaternion(qParS) : qParS.identity()).clone().premultiply(qSrcBasisInv);
      const pd = (dst.parent ? dst.parent.getWorldQuaternion(qParD) : qParD.identity()).clone().premultiply(qDstBasisInv);
      const psInv = ps.clone().invert(), pdInv = pd.clone().invert(), rsInv = rs.clone().invert();
      // Local rest-pose compensation C = A_parent^{-1} * A_self (identity when rigs share the same T/A bind pose)
      const aSelf = limbAlign[info.std] || null;
      const aPar = limbAlign[LIMB_PARENT[info.std]] || null;
      qAlignLocal.identity();
      if (aPar) qAlignLocal.copy(aPar).invert();
      if (aSelf) qAlignLocal.multiply(aSelf);
      const hasAlign = !!(aSelf || aPar);
      for (let i = 0; i < vals.length; i += 4) {
        q0.set(tr.values[i], tr.values[i + 1], tr.values[i + 2], tr.values[i + 3]);
        qDelta.copy(q0).multiply(rsInv);
        qOut.copy(ps).multiply(qDelta).multiply(psInv);
        if (hasAlign) qOut.multiply(qAlignLocal);
        qOut.premultiply(pdInv).multiply(pd).multiply(rd).normalize();
        vals[i] = qOut.x; vals[i + 1] = qOut.y; vals[i + 2] = qOut.z; vals[i + 3] = qOut.w;
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${dst.name}.quaternion`, tr.times.slice(), vals));
    } else if (prop === 'position' && info.std === 'hips') {
      // preserve hip motion relative to character feet (invariant to world elevation & armature unit scale)
      const sHipsW = info.bone.getWorldPosition(new THREE.Vector3());
      const dHipsW = dst.getWorldPosition(new THREE.Vector3());
      const sFootW = (srcBones.footL || srcBones.footR)?.getWorldPosition(new THREE.Vector3());
      const dFootW = (dstBones.footL || dstBones.footR)?.getWorldPosition(new THREE.Vector3());
      const sLegH = Math.max(0.15, sFootW ? Math.abs(sHipsW.y - sFootW.y) : Math.abs(sHipsW.y));
      const dLegH = Math.max(0.15, dFootW ? Math.abs(dHipsW.y - dFootW.y) : Math.abs(dHipsW.y));
      const sParS = info.bone.parent ? Math.abs(info.bone.parent.getWorldScale(new THREE.Vector3()).y) || 1 : 1;
      const dParS = dst.parent ? Math.abs(dst.parent.getWorldScale(new THREE.Vector3()).y) || 1 : 1;
      const ratio = (dLegH / sLegH) * (sParS / dParS);
      const vals = new Float32Array(tr.values.length);
      const s0 = info.bone.position, d0 = dst.position;
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = d0.x + (tr.values[i] - s0.x) * ratio;
        vals[i + 1] = d0.y + (tr.values[i + 1] - s0.y) * ratio;
        vals[i + 2] = d0.z + (tr.values[i + 2] - s0.z) * ratio;
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${dst.name}.position`, tr.times.slice(), vals));
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

// ---- bone names -------------------------------------------------------------------------------------------------------------------------------------
const PREFIX = /^(mixamorig\d*[:_]?|armature[|_:]|def[-_]|org[-_]|j_bip_[lrc]_|j_|bip0?1[ _]?|cc_base_|b_|bn_|bone_|valvebiped\.bip01_)/i;
function side(n) {
  if (/left/i.test(n) || /([._ \-]l$)|(^l[._ \-])|([._\-]l[._\-])|(\bl\b)/i.test(n) || /[a-z0-9]L$/.test(n) || /_L_/.test(n) || /^J_Bip_L/.test(n)) return 'L';
  if (/right/i.test(n) || /([._ \-]r$)|(^r[._ \-])|([._\-]r[._\-])|(\br\b)/i.test(n) || /[a-z0-9]R$/.test(n) || /_R_/.test(n) || /^J_Bip_R/.test(n)) return 'R';
  return '';
}
function base(n) {
  let s = n.replace(PREFIX, '').replace(PREFIX, '');
  s = s.replace(/left|right/ig, '').replace(/([._ \-])[lr]$/i, '').replace(/^[lr]([._ \-])/i, '').replace(/([._\-])[lr]([._\-])/ig, '$1').replace(/(?<=[a-z0-9])[LR]$/, '');
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}
const PAT = [
  ['hips', /^(hips?|pelvis|cog|hip)$/], ['neck', /^neck\d*$/], ['head', /^head$/], ['jaw', /^(jaw|chin|lowerjaw)$/], ['eye', /^eye(ball)?$/],
  ['shoulder', /^(shoulder|clavicle|collar(bone)?)$/], ['upperArm', /^(upperarm|arm|uparm|humerus|upperarm01)$/], ['lowerArm', /^(forearm|lowerarm|loarm|elbow|radius)$/],
  ['hand', /^(hand|wrist)$/], ['thigh', /^(upleg|upperleg|thigh|femur|uleg)$/], ['shin', /^(leg|lowerleg|calf|shin|knee|loleg|lleg)$/], ['foot', /^(foot|ankle)$/],
  ['toe', /^(toe|toebase|toes|ball|toe0)$/],
];
/** Standard name -> Bone for any humanoid skeleton under root. */
export function mapBones(root, manual = {}) {
  const all = []; root.traverse(o => { if (o.isBone) all.push(o); });
  const out = {}, isDesc = (a, b) => { for (let o = a?.parent; o; o = o.parent) if (o === b) return true; return false; };
  for (const [std, name] of Object.entries(manual)) { const b = all.find(x => x.name === name); if (b) out[std] = b; }
  for (const b of all) {
    const s = side(b.name), n = base(b.name);
    for (const [std, re] of PAT) {
      if (!re.test(n)) continue; const key = std === 'hips' || std === 'neck' || std === 'head' || std === 'jaw' ? std : std + s;
      if ((std === 'eye' || std === 'shoulder' || std === 'upperArm' || std === 'lowerArm' || std === 'hand' || std === 'thigh' || std === 'shin' || std === 'foot' || std === 'toe') && !s) break;
      if (!out[key]) out[key] = b; break;
    }
    const f = /(thumb|index|middle|ring|pinky|little)0*(\d?)/.exec(n.replace(/^hand/, ''));
    if (f && s) { const fn = f[1] === 'little' ? 'pinky' : f[1], k = Math.min(3, Math.max(1, +(f[2] || 1))); const key = fn + k + s; if (!out[key]) out[key] = b; }
  }
  // structure: limbs must hang off each other; spine and chest come from the chain between hips and neck
  const chain = (a, b) => { const c = []; for (let o = b?.parent; o && o !== a; o = o.parent) c.unshift(o); return c; };
  for (const s of ['L', 'R']) {
    const seq = [['upperArm', 'lowerArm'], ['lowerArm', 'hand'], ['thigh', 'shin'], ['shin', 'foot'], ['foot', 'toe']];
    for (const [p, c] of seq) {
      const P = out[p + s], Cb = out[c + s];
      if (P && Cb && !isDesc(Cb, P)) delete out[c + s];
      if (P && !out[c + s]) { const kids = P.children.filter(k => k.isBone); if (kids.length) out[c + s] = kids.reduce((a, k) => (count(k) > count(a) ? k : a)); }
    }
  }
  if (!out.hips) { const t = out.thighL?.parent; if (t?.isBone) out.hips = t; }
  if (out.hips && out.neck && isDesc(out.neck, out.hips)) {
    const c = chain(out.hips, out.neck), shoulderParent = (out.shoulderL || out.upperArmL)?.parent;
    if (c.length) { out.spine = c[0]; const ch = c.includes(shoulderParent) ? shoulderParent : c[c.length - 1]; if (ch !== c[0]) out.chest = ch; }
  } else if (out.hips && !out.neck && out.head) { const c = chain(out.hips, out.head); if (c.length) { out.spine = c[0]; if (c.length > 1) out.chest = c[c.length - 1]; } }
  return out;
}
function count(o) { let n = 0; o.traverse(() => n++); return n; }

// ---- clips ---------------------------------------------------------------------------------------------------------------------------------------------
const STATES = {
  idle: [/^idle(_loop)?$/i, /idle/i, /breath/i, /^stand(ing)?$/i],
  walk: [/^walk(_loop|ing)?$/i, /walk(?!.*jump)/i],
  run: [/^run(_loop|ning)?$/i, /^sprint(_loop)?$/i, /^jog_fwd/i, /run|jog|sprint/i],
  jump: [/^jump(_start)?$/i, /jump(?!.*land)/i],
  fall: [/fall|jump_loop/i],
  swim: [/swim/i],
  sit: [/^sit(ting)?(_idle|_loop)?$/i, /sit/i],
  crawl: [/crawl/i],
  sneak: [/sneak(?!_pose)|crouch_fwd|crouch_idle/i],
  death: [/death|dying|^die/i],
  hit: [/hit|hurt|damage|react/i],
};
const MOUTH = ['jawOpen', 'mouthOpen', 'MouthOpen', 'mouth_open', 'viseme_aa', 'viseme_AA', 'aa', 'A', 'vrc.v_aa', 'Fcl_MTH_A', 'open'];
const BLINK = ['eyeBlink', 'eyesClosed', 'blink', 'Blink', 'Fcl_EYE_Close', 'vrc.blink', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeBlink_L', 'eyeBlink_R'];

export function fromGLTF(gltf, opts = {}) {
  const src = gltf.scene, object = new THREE.Group(), pivot = new THREE.Group(); object.name = 'model'; pivot.add(src); object.add(pivot);
  const meshes = []; src.traverse(o => {
    if (!o.isMesh) return;
    meshes.push(o);
    o.castShadow = opts.shadows !== false;
    o.receiveShadow = opts.shadows !== false;
    o.frustumCulled = false;
    // Photoreal PBR material refinement for studio human / VRM / MakeHuman GLBs
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    const tag = `${o.name || ''} ${ms[0]?.name || ''}`.toLowerCase();
    for (const mat of ms) {
      if (!mat || !mat.isMeshStandardMaterial) continue;
      if (/\beyes?\b|cornea|iris/.test(tag)) {
        mat.roughness = Math.min(mat.roughness ?? 0.5, 0.08);
        mat.metalness = 0.04;
        mat.envMapIntensity = 1.25;
      } else if (/eyelash|eyebrow|brow|hair|beard|ponytail|bangs|afro|braid|bob/.test(tag)) {
        mat.roughness = Math.max(mat.roughness ?? 0.72, 0.68);
        mat.metalness = 0.02;
        mat.envMapIntensity = 0.75;
        mat.side = THREE.DoubleSide;
        if (mat.alphaTest === 0 && (mat.transparent || /lash|brow|hair|beard|ponytail/.test(tag))) {
          mat.alphaTest = 0.35;
          mat.transparent = false;
          mat.depthWrite = true;
        }
      } else if (/\bbody\b|skin|face|head/.test(tag)) {
        mat.roughness = Math.max(mat.roughness ?? 0.56, 0.54);
        mat.metalness = 0.0;
        mat.envMapIntensity = 0.72;
      } else {
        if (mat.envMapIntensity === undefined || mat.envMapIntensity > 0.88) mat.envMapIntensity = 0.82;
      }
      mat.needsUpdate = true;
    }
  });
  const skinned = meshes.filter(m => m.isSkinnedMesh), bones = mapBones(src, opts.bones);
  object.updateMatrixWorld(true);
  // face +Z, +X to the character's left, +Y up
  const wp = n => bones[n] ? bones[n].getWorldPosition(new THREE.Vector3()) : null;
  const hips = wp('hips'), head = wp('head') || wp('neck'), aL = wp('upperArmL') || wp('thighL'), aR = wp('upperArmR') || wp('thighR');
  if (hips && head && aL && aR) {
    const up = head.clone().sub(hips).normalize(), left = aL.clone().sub(aR); left.addScaledVector(up, -left.dot(up)).normalize();
    const fwd = new THREE.Vector3().crossVectors(left, up);
    pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, fwd).transpose());
  }
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(pivot), size = box.max.y - box.min.y;
  const height = opts.height ?? (size > 0.3 && size < 4 ? size : 1.75), sc = height / (size || 1);
  pivot.scale.setScalar(sc); object.updateMatrixWorld(true);
  box.setFromObject(pivot); pivot.position.y -= box.min.y; pivot.position.x -= (box.min.x + box.max.x) / 2 * 0; object.updateMatrixWorld(true);
  // clips: map to states, strip root drift (the game moves object), measure ground speed
  const mixer = new THREE.AnimationMixer(src), clips = gltf.animations || [], actions = {}, byState = {}, speeds = {};
  const hipsName = bones.hips?.name;
  const registerClips = (clipList, srcBones = null) => {
    const newNames = [];
    for (const c0 of clipList) {
      const c = srcBones ? retargetClip(c0, srcBones, bones) : c0.clone();
      if (!c.tracks.length) continue;
      let drift = 0;
      const tr = hipsName && c.tracks.find(t => t.name === hipsName + '.position');
      if (tr && tr.values.length >= 6) {
        const par = bones.hips.parent, upL = new THREE.Vector3(0, 1, 0).applyQuaternion(par.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
        const v = tr.values, n = v.length / 3, p0 = new THREE.Vector3(v[0], v[1], v[2]), d = new THREE.Vector3();
        for (let i = 0; i < n; i++) { d.set(v[i * 3] - p0.x, v[i * 3 + 1] - p0.y, v[i * 3 + 2] - p0.z); d.addScaledVector(upL, -d.dot(upL)); if (i === n - 1) drift = d.length(); v[i * 3] -= d.x; v[i * 3 + 1] -= d.y; v[i * 3 + 2] -= d.z; }
        const ws = new THREE.Vector3(); par.getWorldScale(ws); drift *= ws.x * sc;
      }
      const a = mixer.clipAction(c); actions[c.name] = a; a.userData = { drift: drift / Math.max(c.duration, 1e-3) };
      if (!names.includes(c.name)) names.push(c.name);
      newNames.push(c.name);
    }
    for (const [st, res] of Object.entries(STATES)) {
      if (byState[st] && !opts.clips?.[st]) continue;
      if (opts.clips?.[st]) { if (actions[opts.clips[st]]) byState[st] = actions[opts.clips[st]]; continue; }
      for (const re of res) { const n = names.find(n => re.test(n) && !/_pose$|tpose/i.test(n)); if (n) { byState[st] = actions[n]; break; } }
    }
    for (const s of ['idle', 'walk', 'run']) if (byState[s] && !loco.includes(s)) { loco.push(s); byState[s].play(); byState[s].setEffectiveWeight(0); }
    for (const s of ['death', 'jump', 'sit', 'hit']) if (byState[s] && s !== 'sit') { byState[s].setLoop(THREE.LoopOnce, 1); byState[s].clampWhenFinished = true; }
    return newNames;
  };
  const names = [], loco = [];
  registerClips(clips);
  const k = height / 1.75;
  speeds.walk = opts.clipSpeeds?.walk ?? (byState.walk?.userData.drift > 0.3 * k ? byState.walk.userData.drift : 1.4 * k);
  speeds.run = opts.clipSpeeds?.run ?? (byState.run?.userData.drift > 1 * k ? byState.run.userData.drift : 4.2 * k);
  // morphs: collect all matching mouth & dual-eye blink targets (so body + eyelashes blink in sync!) + subtle lifelike expression
  const morphAll = (list, want) => {
    const hits = [];
    for (const m of meshes) {
      const d = m.morphTargetDictionary; if (!d) continue;
      for (const n of (want ? [want] : list)) if (d[n] !== undefined) hits.push({ m, i: d[n] });
    }
    return hits;
  };
  const mouthMs = morphAll(MOUTH, opts.mouthMorph);
  const blinkMs = morphAll(BLINK, opts.blinkMorph);
  const smileMs = morphAll(['mouthSmileLeft', 'mouthSmileRight', 'happy']);
  const squintMs = morphAll(['eyeSquintLeft', 'eyeSquintRight']);
  for (const h of smileMs) h.m.morphTargetInfluences[h.i] = 0.09;
  for (const h of squintMs) h.m.morphTargetInfluences[h.i] = 0.05;
  // the procedural layer and overlays
  if (opts.position) object.position.fromArray(Array.isArray(opts.position) ? opts.position : [opts.position.x, opts.position.y, opts.position.z]);
  object.rotation.y = opts.heading || 0;
  const heightAt = opts.heightAt || null, snap = opts.snap !== false;
  if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
  if (opts.scene) opts.scene.add(object);
  object.updateMatrixWorld(true);
  const animator = createAnimator({ root: object, bones, heightAt, canonical: true, plan: opts.plan, gait: opts.gait, seed: opts.seed ?? Math.random() * 100, speeds: { walk: speeds.walk / k, run: speeds.run / k },
    onFace: (mo, bl) => {
      for (const h of mouthMs) h.m.morphTargetInfluences[h.i] = mo;
      for (const h of blinkMs) h.m.morphTargetInfluences[h.i] = bl;
    } });
  // Precompute natural anatomical finger curl axes in each finger phalanx's local bind space (works on any 55-bone / VRM / UE5 / Mixamo hand!)
  const fingerBindings = [];
  const _fbDir = new THREE.Vector3(), _fbDown = new THREE.Vector3(0, -1, 0), _fbAxis = new THREE.Vector3(), _fbQ = new THREE.Quaternion(), _fbCurlQ = new THREE.Quaternion();
  const FINGER_NAMES = ['index', 'middle', 'ring', 'pinky', 'thumb'];
  for (const S of ['L', 'R']) {
    for (let fi = 0; fi < FINGER_NAMES.length; fi++) {
      const fn = FINGER_NAMES[fi];
      for (let seg = 1; seg <= 3; seg++) {
        const b = bones[`${fn}${seg}${S}`];
        if (!b) continue;
        const child = bones[`${fn}${seg + 1}${S}`] || b.children.find(c => c.isBone);
        if (child) {
          const p0 = b.getWorldPosition(new THREE.Vector3());
          const p1 = child.getWorldPosition(new THREE.Vector3());
          _fbDir.subVectors(p1, p0);
        } else {
          _fbDir.set(S === 'L' ? 1 : -1, 0, 0);
        }
        if (_fbDir.lengthSq() < 1e-8) continue;
        _fbDir.normalize();
        // Curl axis = fingerDir x palmDown (right-hand rule curls finger tip toward -Y palm; thumb curls inward toward palm center)
        const refDown = fn === 'thumb' ? new THREE.Vector3(S === 'L' ? -0.4 : 0.4, -0.8, -0.45).normalize() : _fbDown;
        _fbAxis.crossVectors(_fbDir, refDown);
        if (_fbAxis.lengthSq() < 1e-6) _fbAxis.set(0, 0, S === 'L' ? -1 : 1);
        _fbAxis.normalize();
        // Transform curl axis into bone local space
        b.getWorldQuaternion(_fbQ).invert();
        _fbAxis.applyQuaternion(_fbQ).normalize();
        const weight = fn === 'thumb' ? (seg === 1 ? 0.25 : 0.35) : (seg === 1 ? 0.55 : seg === 2 ? 0.85 : 0.65) * (0.9 + fi * 0.08);
        fingerBindings.push({ bone: b, axis: _fbAxis.clone(), weight, restQ: b.quaternion.clone() });
      }
    }
  }
  // hand anchors: palm centre, +Y toward the fingers
  const anchors = {};
  for (const [sd, S] of [['left', 'L'], ['right', 'R']]) {
    const h = bones['hand' + S]; if (!h) continue; const o = new THREE.Object3D(); o.name = 'hand-' + sd; h.add(o);
    const f = bones['middle1' + S] || h.children.find(c => c.isBone);
    if (f) { const d = f.position.clone(); o.position.copy(d).multiplyScalar(0.55); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); }
    const s = new THREE.Vector3(); h.getWorldScale(s); o.scale.setScalar(1 / (s.x || 1)); anchors[sd] = o;
  }
  const mapped = Object.values(bones), baseQ = mapped.map(b => b.quaternion.clone()), baseP = mapped.map(b => b.position.clone());
  const dqs = opts.dqs !== false && skinned.length ? enableDualQuaternionSkinning(object) : null;
  const inertializer = opts.inertialize !== false ? createInertializer(bones, { duration: opts.inertializeDuration ?? 0.22 }) : null;
  // state driving
  let cur = null, emote = null, lookTarget = null, wantState = 'move', prevSt = 'move';
  const W = { proc: 0 };
  const fadeTo = (a, d = 0.25) => { if (cur === a) return; if (a) { a.reset(); a.setEffectiveWeight(1); a.fadeIn(d); a.play(); } if (cur && !loco.includes(stateOf(cur))) cur.fadeOut(d); cur = a; };
  const stateOf = a => Object.keys(byState).find(s => byState[s] === a);
  const body = {
    object, mesh: skinned[0] || meshes[0], meshes, skeleton: skinned[0]?.skeleton, bones, animator, mixer, clips: names, actions, gltf, height, kind: 'model', speeds, dqs, inertializer,
    get gait() { return animator.gait; }, set gait(g) { animator.gait = g; }, get state() { return animator.state; }, get dead() { return animator.dead; },
    update(dt, o = {}) {
      if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
      if (o.lookAt === undefined && lookTarget) o = { ...o, lookAt: lookTarget };
      // which clip (if any) carries this frame
      const st = animator.dead ? 'death' : (o.state && o.state !== 'idle' && o.state !== 'walk' && o.state !== 'run' ? o.state : (o.grounded === false ? (animator.state === 'jump' ? 'jump' : 'fall') : 'move'));
      if (inertializer && st !== prevSt) { inertializer.trigger(); prevSt = st; }
      const v = animator.speed, clipLoco = st === 'move' && loco.length && animator.gait !== 'crawl' && !(animator.gait !== 'normal' && !byState[animator.gait]);
      let procWant = 1;
      if (clipLoco) {
        procWant = 0;
        const wI = byState.idle ? 1 - Math.min(1, v / (speeds.walk * 0.6)) : 0, wR = byState.run ? Math.min(1, Math.max(0, (v - speeds.walk) / (speeds.run - speeds.walk))) : 0, wW = byState.walk ? Math.max(0, 1 - wI - wR) : 0;
        const tot = (wI + wW + wR) || 1, fadeL = cur ? 1 - (cur.getEffectiveWeight?.() || 0) : 1;
        if (byState.idle) byState.idle.setEffectiveWeight(wI / tot * fadeL);
        if (byState.walk) { byState.walk.setEffectiveWeight(wW / tot * fadeL); byState.walk.timeScale = Math.max(0.3, v / speeds.walk); }
        if (byState.run) { byState.run.setEffectiveWeight(wR / tot * fadeL); byState.run.timeScale = Math.max(0.5, v / speeds.run); if (byState.walk) byState.run.time = byState.walk.time / byState.walk.getClip().duration * byState.run.getClip().duration; }
        if (cur && !emote) { cur.fadeOut(0.25); cur = null; }
      } else if (byState[st] && !(st === 'death' && false)) { procWant = 0; fadeTo(byState[st], st === 'death' ? 0.15 : 0.25); for (const s of loco) byState[s].setEffectiveWeight(byState[s].getEffectiveWeight() * Math.exp(-dt * 8)); }
      else { procWant = 1; if (cur) { cur.fadeOut(0.3); cur = null; } }
      if (emote && !emote.isRunning()) emote = null;
      if (emote) procWant = 0;
      W.proc += (procWant - W.proc) * (1 - Math.exp(-dt * 6));
      // the mixer only writes a bone when its value changed, so put back what it wrote last frame before the overlays touched it, then let it update
      for (let i = 0; i < mapped.length; i++) { mapped[i].quaternion.copy(baseQ[i]); mapped[i].position.copy(baseP[i]); }
      if (W.proc < 0.999) { mixer.update(dt); for (let i = 0; i < mapped.length; i++) { baseQ[i].copy(mapped[i].quaternion); baseP[i].copy(mapped[i].position); } }
      animator.update(dt, { ...o, procedural: W.proc, state: st === 'move' || st === 'death' ? o.state : st });
      // Natural articulated 5-finger hand pose (relaxed curve at idle, athletic grip at sprint, open reach mid-air) when clip doesn't drive fingers
      if (fingerBindings.length) {
        const grip = o.grounded === false ? 0.14 : (0.34 + Math.min(0.46, v * 0.08));
        for (let i = 0; i < fingerBindings.length; i++) {
          const fb = fingerBindings[i];
          if (fb.bone.quaternion.angleTo(fb.restQ) < 0.02) {
            _fbCurlQ.setFromAxisAngle(fb.axis, grip * fb.weight);
            fb.bone.quaternion.multiply(_fbCurlQ).normalize();
          }
        }
      }
      if (inertializer) inertializer.update(dt);
    },
    setState: (n, o) => animator.setState(n, o),
    async addAnimations(urlOrGltf, loadOpts = {}) {
      let ag = urlOrGltf;
      if (typeof urlOrGltf === 'string') {
        let p = FILES.get(urlOrGltf);
        if (!p) { const loader = await makeLoader({ ...opts, ...loadOpts }); p = loader.loadAsync(urlOrGltf); FILES.set(urlOrGltf, p); p.uses = 0; }
        ag = await p;
      }
      if (!ag || !ag.animations?.length) return [];
      ag.scene.updateMatrixWorld(true);
      const srcBones = mapBones(ag.scene, loadOpts.bones);
      return registerClips(ag.animations, Object.keys(srcBones).length ? srcBones : null);
    },
    play(name, o = {}) { const a = actions[name] || byState[name]; if (!a) return 0; a.reset(); a.setLoop(o.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !o.loop; a.setEffectiveWeight(1); a.fadeIn(o.fade ?? 0.25).play(); emote = a; if (!o.loop) setTimeout(() => a.fadeOut(0.3), Math.max(0, (a.getClip().duration - 0.3) * 1000)); return a.getClip().duration; },
    mouth: v => animator.mouth(v), blink: () => animator.blink(), look: p => { lookTarget = p || null; },
    react: (kind, dir, s) => { animator.react(kind, dir, s); if (kind !== 'flinch' && byState.hit && !animator.dead && (s ?? 0.6) > 0.8) body.play(byState.hit.getClip().name); },
    die: dir => animator.die(dir), revive: () => { animator.revive(); if (byState.death) { byState.death.stop(); cur = null; } },
    hand: (s = 'right') => anchors[s === 'left' || s === 'L' ? 'left' : 'right'] || bones.head || object,
    head: () => bones.head || object,
    dispose() { object.removeFromParent(); mixer.stopAllAction(); mixer.uncacheRoot(src); },
  };
  return body;
}
