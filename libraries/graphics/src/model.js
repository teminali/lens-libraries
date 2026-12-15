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
 * clips ({ state: 'Clip name' } to override the automatic mapping), clipSpeeds ({ walk, run, sprint: m/s }: the ground speed of the file's clips; default measured
 * from root motion or from the planted foot, else 1.4 / 4.2 scaled by height), mouthMorph / blinkMorph (morph target names), gait ('normal': used by the procedural fallback),
 * draco (decoder path, e.g. 'https://www.gstatic.com/draco/versioned/decoders/1.5.6/' to read Draco-compressed files), meshopt (true: EXT_meshopt_compression),
 * ktx2 (transcoder path + renderer: { renderer, transcoderPath } to decode KTX2 / Basis Universal GPU-compressed textures), animations (url or array of urls of external
 * mocap GLB animation packs — e.g. Quaternius Universal Animation Library or Mixamo GLBs — automatically retargeted onto this character's skeleton),
 * cloth (true, a fabric of cloth.js or its options: what hangs on the figure is simulated), fur (a place of fur.js, a list of them, or its options: real strands of hair), loader (your own GLTFLoader), object (a Group to build into instead of a new one: its position and heading are kept unless given), bones ({ standardName: 'File bone name' } to fix a mapping by hand), plan ('biped' | 'quadruped': default read from the
 * skeleton's bind pose, so a four-legged rig walks on four legs).
 * Returned (a Promise of) the body: { object, mesh, meshes, skeleton, bones ({ standardName: Bone }), animator, mixer, clips (names), actions, gltf, height,
 *   kind: 'model', gait, state, update(dt, opts), setState(name, { fade }), play(clipName, { fade: 0.25, loop: false }) (an emote: plays once over the body, or loops until stop({ fade: 0.3 }); emote = the playing name or null; returns
 *   its length), addAnimations(urlOrGltf or a list of them) (retargets external mocap clips onto this body live), mouth(v), blink(), look(point|null), react(kind, dir, strength), die(dir), revive(), hand('left'|'right') -> Object3D, head() -> Bone, dispose(),
 *   dress({ cloth, fur }) (the same later; update() moves them after the body), cloth, fur, exam(opts) (a Promise: the body standard, standards.js: { ok, faults }) }.
 * A four-legged file (legs hanging across the spine) stands on its legs facing +Z and walks on four legs; humanoid mocap is not put on it. Clip poses that lie on
 * the body (death, sit) keep the lowest skin point on the ground (heightAt).
 * Also exported: fromGLTF(gltf, opts) (same, from a GLTF you loaded), mapBones(root) -> { standardName: Bone } (the name mapping alone), bodyPlan(bones) -> 'biped' |
 * 'quadruped' | null (read from the bind pose, whatever way the file is turned),
 * retargetClip(clip, srcBones, dstBones) -> AnimationClip (retargets any humanoid mocap clip between skeletons using bind-pose alignment).
 * Test files (CC0/MIT, three.js examples): https://threejs.org/examples/models/gltf/Soldier.glb, Xbot.glb, RobotExpressive/RobotExpressive.glb.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { createAnimator, groundedY } from './animator.js';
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
/** Starts fetching a .glb into the shared cache now, making no body, so a later loadModel / addAnimations of the same url waits only for what is left.
 *  loadModel and assets.js loadCharacter use it to fetch a body and its mocap side by side (one after the other cost the parkour showcase ~4.5 s on the web). */
export function preloadModel(url, opts = {}) {
  if (typeof url !== 'string') return Promise.resolve(url);
  let p = FILES.get(url);
  if (!p) { p = makeLoader(opts).then((l) => l.loadAsync(url)); FILES.set(url, p); p.uses = 0; p.catch(() => {}); }
  return p;
}
export async function loadModel(url, opts = {}) {
  if (opts.animations) for (const a of [].concat(opts.animations)) preloadModel(a, opts);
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
  if (opts.cloth || opts.fur) await body.dress(opts);
  return body;
}

/** Computes a canonical character-space basis (left, up, forward) from mapped humanoid bones so retargeting is invariant to rig facing or world heading. */
function rigBasis(bones) {
  const wp = (n) => bones[n] ? bones[n].getWorldPosition(new THREE.Vector3()) : null;
  const hips = wp('hips'), head = wp('head') || wp('neck');
  const aL = wp('upperArmL') || wp('thighL'), aR = wp('upperArmR') || wp('thighR');
  if (!hips || !head || !aL || !aR) return new THREE.Quaternion();
  const up = head.clone().sub(hips).normalize(), left = aL.clone().sub(aR); left.addScaledVector(up, -left.dot(up)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(square(left, up));
}
/** The frame of a body from where its left and its up are, set square to the file's own axes when it nearly is: a body that stoops, or stands with a hip out, was still made upright, and to stand its head
 *  right over its hips would lean all of it back and have it look at the floor. */
function square(left, up) {
  const near = (v) => { const a = v.toArray(), i = a.reduce((m, x, k) => (Math.abs(x) > Math.abs(a[m]) ? k : m), 0); return new THREE.Vector3().setComponent(i, Math.sign(a[i])); }, u = near(up), l = near(left);
  if (u.dot(up) > 0.77 && l.dot(left) > 0.77 && Math.abs(u.dot(l)) < 0.5) { up = u; left = l; }
  return new THREE.Matrix4().makeBasis(left, up, new THREE.Vector3().crossVectors(left, up).normalize());
}

/**
 * The collar bones follow the arms, as a person's do: an arm that comes down from where it was modelled (held out, or up) takes its shoulder down with it, about a quarter of the way, and one raised
 * above that lifts it. Without it a lowered arm leaves its shoulder standing up like a pad. What a clip moves there itself counts. undo() before the clips write, apply() after them.
 */
function collarBones(object, bones) {
  const _d = new THREE.Vector3(), _e = new THREE.Vector3(), _ax = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _w = new THREE.Quaternion();
  const high = (from, to) => { from.getWorldPosition(_d); to.getWorldPosition(_e).sub(_d); object.worldToLocal(_d.add(_e)).sub(object.worldToLocal(from.getWorldPosition(_ax))); return Math.atan2(_d.y, Math.hypot(_d.x, _d.z)); };
  object.updateMatrixWorld(true); const sides = ['L', 'R'].map((S) => ({ collar: bones['shoulder' + S], arm: bones['upperArm' + S], fore: bones['lowerArm' + S] })).filter((s) => s.collar && s.arm && s.fore && s.arm.parent === s.collar);
  for (const s of sides) { s.rest = high(s.arm, s.fore); s.lay = high(s.collar, s.arm); s.way = Math.sign(object.worldToLocal(s.arm.getWorldPosition(_d)).x) || 1; s.was = null; }
  return {
    undo() { for (const s of sides) if (s.was) { s.collar.quaternion.copy(s.was[0]); s.arm.quaternion.copy(s.was[1]); s.was = null; } },
    apply() {
      if (!sides.length) return; object.updateMatrixWorld(true);
      for (const s of sides) {
        const drop = Math.max(-0.35, Math.min(0.5, (s.rest - high(s.arm, s.fore)) * 0.3)), has = s.lay - high(s.collar, s.arm), turn = drop - Math.max(-Math.abs(drop), Math.min(Math.abs(drop), has * Math.sign(drop) > 0 ? has : 0)); if (Math.abs(turn) < 0.01) continue;
        s.was = [s.collar.quaternion.clone(), s.arm.quaternion.clone()]; s.arm.getWorldQuaternion(_w); // where the arm points stays
        _ax.set(0, 0, 1).transformDirection(object.matrixWorld); s.collar.parent.getWorldQuaternion(_p).invert(); _ax.applyQuaternion(_p); s.collar.quaternion.premultiply(_q.setFromAxisAngle(_ax, -turn * s.way)); s.collar.updateWorldMatrix(false, false);
        s.arm.quaternion.copy(s.collar.getWorldQuaternion(_p).invert().multiply(_w));
      }
    },
  };
}

/** 'quadruped' | 'biped' | null from the bind pose, whatever way the file is turned: a biped's legs point away from its shoulders (along the spine), a
 *  four-legged body's legs hang across its spine. (head minus hips cannot tell: it stands a horizontal spine up, and a horse's raised neck reads as a biped.) */
export function bodyPlan(bones) {
  const hips = bones.hips?.getWorldPosition(new THREE.Vector3()), fore = foreEnd(bones), leg = legDir(bones, false);
  if (!hips || !fore || !leg) return null;
  return fore.sub(hips).normalize().dot(leg) > -0.5 ? 'quadruped' : 'biped';
}
function foreEnd(bones) {   // where the spine meets the arms / front legs (the head only when nothing else is mapped)
  const wp = (n) => bones[n] ? bones[n].getWorldPosition(new THREE.Vector3()) : null, aL = wp('upperArmL'), aR = wp('upperArmR');
  return aL && aR ? aL.add(aR).multiplyScalar(0.5) : wp('chest') || wp('neck') || wp('head');
}
function legDir(bones, front) {   // mean root-to-foot direction (unit) of the hind legs (and the front legs with front), or null
  const d = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const legs = [['thigh', 'foot', 'shin'], ...(front ? [['upperArm', 'hand', 'lowerArm']] : [])];
  for (const [r, e, m] of legs) for (const s of ['L', 'R']) { const t = bones[r + s], f = bones[e + s] || bones[m + s]; if (t && f) d.add(f.getWorldPosition(b).sub(t.getWorldPosition(a)).normalize()); }
  return d.lengthSq() > 1e-6 ? d.normalize() : null;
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

/**
 * A person who walks or runs keeps the eyes level, however the trunk leans: what the trunk and a clip tip the head down (or up) past a few degrees is taken back by the neck and the head. Turning the
 * head is left alone, and so is a head that has something to look at. w: how much (0 in a clip that acts: a bow, a fall).
 */
function levelGaze(object, bones) {
  const { head, neck } = bones; if (!head) return () => {}; object.updateMatrixWorld(true);
  const f = new THREE.Vector3(), ax = new THREE.Vector3(), q = new THREE.Quaternion(), t = new THREE.Quaternion(), ahead = new THREE.Vector3(0, 0, 1).transformDirection(object.matrixWorld).applyQuaternion(head.getWorldQuaternion(q).invert()), FREE = 0.07, parts = neck ? [[neck, 0.4], [head, 0.6]] : [[head, 1]];
  return (w) => {
    if (w < 0.01) return; object.updateMatrixWorld(true); f.copy(ahead).applyQuaternion(head.getWorldQuaternion(q)); const up = ax.set(0, 1, 0).transformDirection(object.matrixWorld), tip = Math.asin(Math.max(-1, Math.min(1, -f.dot(up)))), over = Math.max(-0.7, Math.min(0.7, Math.sign(tip) * Math.max(0, Math.abs(tip) - FREE))) * 0.85 * w; if (Math.abs(over) < 0.005) return;
    ax.crossVectors(up.clone(), f).normalize(); for (const [b, part] of parts) { b.parent.getWorldQuaternion(q).invert(); b.quaternion.premultiply(t.setFromAxisAngle(f.copy(ax).applyQuaternion(q), -over * part)); b.updateWorldMatrix(false, false); }
  };
}

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
/** How a hand stands where its bones stand now: along the palm, across it (toward the index finger), and out of the palm. null for a hand without fingers, or with ones that say nothing. */
function palmOf(bones, S) {
  const at = (n) => bones[n + S] && bones[n + S].getWorldPosition(new THREE.Vector3()), hand = at('hand'), mid = at('middle1') || at('index1'), a = at('index1'), b = at('pinky1') || at('ring1');
  if (!hand || !mid || !a || !b) return null; const along = mid.sub(hand), across = a.sub(b); if (along.lengthSq() < 1e-8 || across.lengthSq() < 1e-8) return null;
  along.normalize(); across.addScaledVector(along, -across.dot(along)); if (across.length() < 1e-4) return null; across.normalize();
  return { along, across, out: new THREE.Vector3().crossVectors(along, across).multiplyScalar(S === 'L' ? 1 : -1) };
}

/** A palm that has far to turn goes round by the front, the only way an arm can (palm up, to the front, down): the turn, or the same one the other way about. */
const FORE = 0.6;      // how much of it is the forearm's
function wristWay(roll, out, along, front) {
  if (Math.abs(roll) < 1.9) return roll; const other = roll - Math.sign(roll) * 2 * Math.PI, by = (a) => out.clone().applyAxisAngle(along, a / 2).dot(front);
  return by(roll) >= by(other) ? roll : other;
}

/**
 * The drawn poses (idle, walk …) take a hand at rest to have its palm down with the arm held out, so an arm that comes down has its palm at the thigh and the thumb to the front. A figure may be modelled
 * with its palms to the front or the back: this turns them there, half in the forearm as a real arm does and half in the wrist. w: how much of the pose is drawn (a clip has it in its retargeting).
 */
function palmsDown(object, bones) {
  const sides = [], _q = new THREE.Quaternion(), _t = new THREE.Quaternion(); object.updateMatrixWorld(true);
  for (const S of ['L', 'R']) {
    const palm = palmOf(bones, S), fore = bones['lowerArm' + S], hand = bones['hand' + S]; if (!palm || !fore || !hand) continue;
    const want = new THREE.Vector3(0, -1, 0).transformDirection(object.matrixWorld); want.addScaledVector(palm.along, -want.dot(palm.along)); if (want.length() < 0.35) continue; want.normalize();   // (an arm modelled hanging down: its palm is where it belongs)
    const roll = wristWay(Math.atan2(new THREE.Vector3().crossVectors(palm.out, want).dot(palm.along), palm.out.dot(want)), palm.out, palm.along, new THREE.Vector3(0, 0, 1).transformDirection(object.matrixWorld)); if (Math.abs(roll) < 0.1) continue;
    const own = (b) => palm.along.clone().applyQuaternion(b.getWorldQuaternion(_q).invert()).normalize(); sides.push([fore, own(fore), roll * FORE], [hand, own(hand), roll * (1 - FORE)]);
  }
  return (w) => { if (w > 0.01) for (const [b, axis, a] of sides) b.quaternion.multiply(_t.setFromAxisAngle(axis, a * w)); };
}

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

  // hands: not only where they point but which way the palm faces (a figure made from a picture may hold its palms to the front, mocap holds them down: its
  // fingers then closed sideways). Most of that turn is the forearm's, as in a real arm; each finger goes on from its hand.
  const parentOf = { ...LIMB_PARENT }, _m = new THREE.Matrix4(), turnOf = (h, q) => new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(h.along, h.across, new THREE.Vector3().crossVectors(h.along, h.across))).premultiply(q);
  for (const S of ['L', 'R']) {
    const hs = palmOf(srcBones, S), hd = palmOf(dstBones, S); if (!hs || !hd) continue;
    const fore = limbAlign['lowerArm' + S] || new THREE.Quaternion(), full = turnOf(hs, qSrcBasisInv).multiply(turnOf(hd, qDstBasisInv).invert()), rest = full.clone().multiply(fore.clone().invert()), axis = hs.along.clone().applyQuaternion(qSrcBasisInv);
    const roll = 2 * Math.atan2(rest.x * axis.x + rest.y * axis.y + rest.z * axis.z, rest.w), r = wristWay(Math.atan2(Math.sin(roll), Math.cos(roll)), hd.out.clone().applyQuaternion(qDstBasisInv).applyQuaternion(fore), axis, new THREE.Vector3(0, 0, 1));
    limbAlign['lowerArm' + S] = new THREE.Quaternion().setFromAxisAngle(axis, r * FORE).multiply(fore); limbAlign['hand' + S] = full;
    for (const f of FINGERS) for (let k = 1; k <= 3; k++) {
      const me = f + k + S, up = k > 1 ? f + (k - 1) + S : 'hand' + S; if (!srcBones[me] || !dstBones[me]) continue; parentOf[me] = up; const before = limbAlign[up] || full, next = f + (k + 1) + S; limbAlign[me] = before;
      if (!srcBones[next] || !dstBones[next]) continue; srcBones[me].getWorldPosition(_p0); srcBones[next].getWorldPosition(_p1); _uS.subVectors(_p1, _p0).applyQuaternion(qSrcBasisInv).normalize(); dstBones[me].getWorldPosition(_p0); dstBones[next].getWorldPosition(_p1); _uD.subVectors(_p1, _p0).applyQuaternion(qDstBasisInv).normalize().applyQuaternion(full);
      if (_uS.dot(_uD) > 0.2) limbAlign[me] = new THREE.Quaternion().setFromUnitVectors(_uD, _uS).multiply(full);
    }
  }

  // A source may have more bones in its spine (or its arms: twist bones) than the standard names: what those turn belongs to the next bone that is mapped, else it is lost and a head hangs by that much
  const named = new Set(Object.values(srcBones)), turns = new Map(clip.tracks.filter((t) => t.name.endsWith('.quaternion')).map((t) => [t.name.slice(0, -11), t]));
  const between = (bone) => { const list = []; let o = bone.parent; for (; o?.isBone && !named.has(o); o = o.parent) list.unshift(o); return o?.isBone ? list.map((b) => { const t = turns.get(b.name); return { rest: b.quaternion, at: t ? t.createInterpolant(new Float32Array(4)) : null }; }) : []; };
  const q0 = new THREE.Quaternion(), _qb = new THREE.Quaternion(), qDelta = new THREE.Quaternion(), qOut = new THREE.Quaternion(), qParS = new THREE.Quaternion(), qParD = new THREE.Quaternion();
  for (const tr of clip.tracks) {
    const dot = tr.name.lastIndexOf('.'); if (dot < 0) continue;
    const boneName = tr.name.slice(0, dot), prop = tr.name.slice(dot + 1);
    const info = srcByName[boneName]; if (!info) continue;
    const dst = dstBones[info.std]; if (!dst) continue;
    if (prop === 'quaternion') {
      const vals = new Float32Array(tr.values.length);
      const rd = qDstRest[info.std], lost = between(info.bone), rs = lost.reduce((q, b) => q.multiply(b.rest), new THREE.Quaternion()).multiply(qSrcRest[info.std]); let from = info.bone.parent; for (let k = 0; k < lost.length; k++) from = from.parent;
      // Canonical character-space bind alignment (invariant to world heading & source/target rig orientation)
      const ps = (from ? from.getWorldQuaternion(qParS) : qParS.identity()).clone().premultiply(qSrcBasisInv);
      const pd = (dst.parent ? dst.parent.getWorldQuaternion(qParD) : qParD.identity()).clone().premultiply(qDstBasisInv);
      const psInv = ps.clone().invert(), pdInv = pd.clone().invert(), rsInv = rs.clone().invert();
      // The two bodies rest differently: the bone's own turn goes on first, its parent's comes off last (the other way about, a joint bends round the source's axis and not its own: a finger
      // over the back of the hand, when one body was modelled palms up and the other palms down)
      const aSelf = limbAlign[info.std] || null, aPar = limbAlign[parentOf[info.std]]?.clone().invert() || null;
      for (let i = 0; i < vals.length; i += 4) {
        q0.identity(); for (const b of lost) q0.multiply(b.at ? _qb.fromArray(b.at.evaluate(tr.times[i / 4])) : b.rest); q0.multiply(_qb.fromArray(tr.values, i));
        qDelta.copy(q0).multiply(rsInv);
        qOut.copy(ps).multiply(qDelta).multiply(psInv);
        if (aSelf) qOut.multiply(aSelf); if (aPar) qOut.premultiply(aPar);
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
      // the delta is in the hips' PARENT axes, which differ between rigs (a Z-up Blender root vs a Y-up one): take it through character space into the
      // target parent's axes, else a fall along source -Z (down) became +Y (up) on the target and every death clip floated half a metre
      const ps = (info.bone.parent ? info.bone.parent.getWorldQuaternion(qParS) : qParS.identity()).clone().premultiply(qSrcBasisInv);
      const pd = (dst.parent ? dst.parent.getWorldQuaternion(qParD) : qParD.identity()).clone().premultiply(qDstBasisInv);
      const qFrame = pd.invert().multiply(ps), dv = new THREE.Vector3();
      const vals = new Float32Array(tr.values.length);
      const s0 = info.bone.position, d0 = dst.position;
      for (let i = 0; i < vals.length; i += 3) {
        dv.set(tr.values[i] - s0.x, tr.values[i + 1] - s0.y, tr.values[i + 2] - s0.z).applyQuaternion(qFrame).multiplyScalar(ratio).add(d0);
        vals[i] = dv.x; vals[i + 1] = dv.y; vals[i + 2] = dv.z;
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
  run: [/^run(_loop|ning)?$/i, /^jog_fwd/i, /^(canter|trot)/i, /run(?!.*jump)|jog/i, /^sprint(_loop)?$/i, /^gallop$/i, /sprint|gallop/i],
  sprint: [/^sprint(_loop)?$/i, /^gallop$/i, /sprint(?!.*jump)/i],
  jump: [/^jump(_start)?$/i, /jump(?!.*land)/i],
  fall: [/fall|jump_loop/i],
  swim: [/swim/i],
  sit: [/^sit(ting)?(_idle|_loop)?$/i, /sit/i],
  crawl: [/crawl/i],
  sneak: [/sneak(?!_pose)|crouch_fwd|crouch_idle/i],
  death: [/death|dying|^die/i],
  hit: [/hit|hurt|damage|react/i],
};
const GAITS = ['walk', 'run', 'sprint'];      // slow to fast: a speed lies between two of them
const MOUTH = ['jawOpen', 'mouthOpen', 'MouthOpen', 'mouth_open', 'viseme_aa', 'viseme_AA', 'aa', 'A', 'vrc.v_aa', 'Fcl_MTH_A', 'open'];
const BLINK = ['eyeBlink', 'eyesClosed', 'blink', 'Blink', 'Fcl_EYE_Close', 'vrc.blink', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeBlink_L', 'eyeBlink_R'];

/** A point of a mesh without a normal (a file made by a program has some, where its triangles have no area) shades to no number at all: it takes the one of the points it is joined to. */
export function wholeNormals(geo) {
  const N = geo.attributes.normal, I = geo.index; if (!N || !I) return 0; const bad = []; const none = (i) => !(N.getX(i) ** 2 + N.getY(i) ** 2 + N.getZ(i) ** 2 > 0.01);
  for (let i = 0; i < N.count; i++) if (none(i)) bad.push(i); if (!bad.length) return 0;
  const sum = new Map(bad.map((i) => [i, [0, 0, 0]]));
  for (let f = 0; f < I.count; f += 3) for (let k = 0; k < 3; k++) { const s = sum.get(I.getX(f + k)); if (s) for (let j = 1; j < 3; j++) { const o = I.getX(f + ((k + j) % 3)); s[0] += N.getX(o) || 0; s[1] += N.getY(o) || 0; s[2] += N.getZ(o) || 0; } }
  for (const [i, s] of sum) { const l = Math.hypot(...s); if (l > 1e-6) N.setXYZ(i, s[0] / l, s[1] / l, s[2] / l); else N.setXYZ(i, 0, 1, 0); }
  N.needsUpdate = true; return bad.length;
}

export function fromGLTF(gltf, opts = {}) {
  // opts.object: build into a group the caller already has (people.js createPerson hands out its group at once and the body arrives in it); else a new one
  const src = gltf.scene, object = opts.object || new THREE.Group(), pivot = new THREE.Group(); object.name ||= 'model'; pivot.add(src); object.add(pivot);
  // everything below measures the body (its size, its feet, its hips) in world space: a group handed in may already stand somewhere (a person placed on a hill
  // at y 8.6 before its parts arrived), so it is set at the origin while the body is measured and put back after; else the body is shifted by where it stood
  const held = opts.object ? { p: object.position.clone(), q: object.quaternion.clone(), s: object.scale.clone(), parent: object.parent } : null;
  if (held) { held.parent?.remove(object); object.position.set(0, 0, 0); object.quaternion.identity(); object.scale.set(1, 1, 1); object.updateMatrixWorld(true); }
  const meshes = []; src.traverse(o => {
    if (!o.isMesh) return;
    meshes.push(o); wholeNormals(o.geometry);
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
  const plan = opts.plan || bodyPlan(bones) || undefined;
  const fore = plan === 'quadruped' && hips ? foreEnd(bones) : null;
  if (fore) {
    // four legs: up is against the legs, forward is hips to shoulders laid flat (head minus hips would stand the animal on its hind legs)
    const up = (legDir(bones, true) || new THREE.Vector3(0, -1, 0)).negate(), fwd = fore.sub(hips);
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
    pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(left, up, fwd).transpose());
  } else if (hips && head && aL && aR) {
    const up = head.clone().sub(hips).normalize(), left = aL.clone().sub(aR); left.addScaledVector(up, -left.dot(up)).normalize();
    pivot.quaternion.setFromRotationMatrix(square(left, up).transpose());
  }
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(pivot), size = box.max.y - box.min.y;
  const height = opts.height ?? (size > 0.3 && size < 4 ? size : 1.75), sc = height / (size || 1);
  pivot.scale.setScalar(sc); object.updateMatrixWorld(true);
  box.setFromObject(pivot); pivot.position.y -= box.min.y; pivot.position.x -= (box.min.x + box.max.x) / 2 * 0; object.updateMatrixWorld(true);
  // clips: map to states, strip root drift (the game moves object), measure ground speed
  const mixer = new THREE.AnimationMixer(src), clips = gltf.animations || [], actions = {}, byState = {}, speeds = {};
  const hipsName = bones.hips?.name;
  /** How fast a clip made on the spot walks over the ground: as fast as the ball of the foot goes back under the body while it stands (the middle of it). The ankle tells only where there are no toes: it swings low and slow just before it lands. 0 when no foot tells. */
  const groundSpeed = (clip) => {
    const feet = [...['L', 'R'].map((s) => (bones[`toe${s}`] ? `toe${s}` : `foot${s}`)), ...(plan === 'quadruped' ? ['handL', 'handR'] : [])].filter((n) => bones[n]), n = 48, dt = clip.duration / n; if (!feet.length || !(dt > 0)) return 0;
    const held = Object.values(bones).map((b) => [b, b.position.clone(), b.quaternion.clone()]), one = new THREE.AnimationMixer(src), path = [], far = [], inv = new THREE.Matrix4(); one.clipAction(clip).play();
    for (let i = 0; i <= n; i++) { one.setTime(Math.min(i * dt, clip.duration - 1e-4)); object.updateMatrixWorld(true); inv.copy(object.matrixWorld).invert(); path.push(feet.map((f) => bones[f].getWorldPosition(new THREE.Vector3()).applyMatrix4(inv))); }
    one.stopAllAction(); one.uncacheRoot(src); for (const [b, at, q] of held) { b.position.copy(at); b.quaternion.copy(q); } object.updateMatrixWorld(true);
    feet.forEach((_, f) => { const low = Math.min(...path.map((p) => p[f].y)) + 0.012 * height; for (let i = 1; i <= n; i++) if (path[i][f].y < low && path[i - 1][f].y < low) far.push((path[i - 1][f].z - path[i][f].z) / dt); });
    return far.length ? Math.max(0, far.sort((x, y) => x - y)[far.length >> 1]) : 0;
  };
  const pace = () => { for (const [s, least, usual] of [['walk', 0.3, 1.4], ['run', 1, 4.2], ['sprint', 2, 7]]) { const a = byState[s]; if (!a) { if (s !== 'sprint') speeds[s] ??= opts.clipSpeeds?.[s] ?? usual * k; continue; } const own = a.userData.drift > least * k ? a.userData.drift : (a.userData.ground ??= groundSpeed(a.getClip())); speeds[s] = opts.clipSpeeds?.[s] ?? (own > least * k ? own : usual * k); } };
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
    if (byState.sprint === byState.run) delete byState.sprint;
    for (const s of ['idle', ...GAITS]) if (byState[s] && !loco.includes(s)) { loco.push(s); byState[s].play(); byState[s].setEffectiveWeight(0); }
    for (const s of ['death', 'jump', 'sit', 'hit']) if (byState[s] && s !== 'sit') { byState[s].setLoop(THREE.LoopOnce, 1); byState[s].clampWhenFinished = true; }
    pace(); return newNames;
  };
  const names = [], loco = [], k = height / 1.75;
  registerClips(clips);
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
  if (held) { object.position.copy(held.p); object.quaternion.copy(held.q); object.scale.copy(held.s); held.parent?.add(object); object.updateMatrixWorld(true); }
  if (opts.position) object.position.fromArray(Array.isArray(opts.position) ? (opts.position.length === 2 ? [opts.position[0], 0, opts.position[1]] : opts.position) : [opts.position.x, opts.position.y, opts.position.z]); // [x, z]: on the ground there
  if (opts.heading !== undefined || !opts.object) object.rotation.y = opts.heading || 0;   // a group handed in keeps the heading it was given meanwhile
  const heightAt = opts.heightAt || null, snap = opts.snap !== false;
  if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
  if (opts.scene) opts.scene.add(object);
  object.updateMatrixWorld(true);
  const animator = createAnimator({ root: object, bones, heightAt, canonical: true, plan, gait: opts.gait, seed: opts.seed ?? Math.random() * 100, speeds: { walk: speeds.walk / k, run: speeds.run / k },
    onFace: (mo, bl) => {
      for (const h of mouthMs) h.m.morphTargetInfluences[h.i] = mo;
      for (const h of blinkMs) h.m.morphTargetInfluences[h.i] = bl;
    } });
  // Precompute natural anatomical finger curl axes in each finger phalanx's local bind space (works on any 55-bone / VRM / Mixamo-named hand!)
  const fingerBindings = [];
  const _fbDir = new THREE.Vector3(), _fbDown = new THREE.Vector3(0, -1, 0), _fbAxis = new THREE.Vector3(), _fbQ = new THREE.Quaternion(), _fbCurlQ = new THREE.Quaternion();
  const FINGER_NAMES = ['index', 'middle', 'ring', 'pinky', 'thumb']; // their order says how far each closes
  for (const S of ['L', 'R']) {
    const palm = palmOf(bones, S); if (palm) _fbDown.copy(palm.out); else _fbDown.set(0, -1, 0);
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
        const refDown = fn !== 'thumb' ? _fbDown : palm ? palm.out.clone().multiplyScalar(0.8).addScaledVector(palm.along, -0.4).addScaledVector(palm.across, -0.45).normalize() : new THREE.Vector3(S === 'L' ? -0.4 : 0.4, -0.8, -0.45).normalize();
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
  // a clip pose that rests on the body, not the feet (a death, a sit, a crawl), keeps its lowest skin point on the ground: retargeting scales the hips by
  // leg length, not by the body's thickness, so lying poses sank (the CC0 death buried the mannequin's chest and head 15 cm deep, the source rig 12 cm)
  const collars = collarBones(object, bones), palms = palmsDown(object, bones), gaze = plan === 'quadruped' ? () => {} : levelGaze(object, bones);
  const restPts = [], _rv = new THREE.Vector3();
  for (const m of skinned) { const n = m.geometry.attributes.position.count, step = Math.max(1, Math.ceil(n * skinned.length / 160)); for (let i = 0; i < n; i += step) restPts.push(m, i); }
  const restOnGround = () => {
    const hips = bones.hips; if (!hips?.parent || !restPts.length) return;
    object.updateMatrixWorld(true);
    let lift = 0;
    for (let i = 0; i < restPts.length; i += 2) {
      const m = restPts[i], vi = restPts[i + 1]; _rv.fromBufferAttribute(m.geometry.attributes.position, vi); m.applyBoneTransform(vi, _rv).applyMatrix4(m.matrixWorld);
      const g = heightAt ? heightAt(_rv.x, _rv.z) : object.position.y; if (g - _rv.y > lift) lift = g - _rv.y;
    }
    if (lift > 0.005) { hips.getWorldPosition(_rv); _rv.y += lift; hips.position.copy(hips.parent.worldToLocal(_rv)); }
  };
  // state driving
  let cur = null, emote = null, eW = 0, eT = 0, eIn = 0.25, eOut = 0.3, eStop = -1, eFrom = 0, lookTarget = null, wantState = 'move', prevSt = 'move';
  const W = { proc: 0 }; let stride = 0;
  const fadeTo = (a, d = 0.25) => { if (cur === a) return; if (a) { a.reset(); a.setEffectiveWeight(1); a.fadeIn(d); a.play(); } if (cur && !loco.includes(stateOf(cur))) cur.fadeOut(d); cur = a; };
  const stateOf = a => Object.keys(byState).find(s => byState[s] === a);
  const body = {
    cloth: null, fur: null,
    object, mesh: skinned[0] || meshes[0], meshes, skeleton: skinned[0]?.skeleton, bones, animator, mixer, clips: names, actions, gltf, height, kind: 'model', speeds, dqs, inertializer,
    get gait() { return animator.gait; }, set gait(g) { animator.gait = g; }, get state() { return animator.state; }, get dead() { return animator.dead; },
    update(dt, o = {}) {
      collars.undo();
      if (heightAt && snap) object.position.y = groundedY(object, heightAt);
      if (o.lookAt === undefined && lookTarget) o = { ...o, lookAt: lookTarget };
      // the emote's weight is set here, the same frame as the loco weights (three's own fades lag a frame: the pair summed under 1 and flashed the bind pose)
      if (emote) {
        const dur = emote.getClip().duration; eT += dt;
        // stop() fades a playing emote out from where it stands (a looping one has no end of its own)
        eW = eStop >= 0 ? Math.max(0, eFrom * (1 - (eT - eStop) / eOut)) : emote.loop === THREE.LoopRepeat ? Math.min(1, eT / eIn) : Math.max(0, Math.min(1, eT / eIn, (dur - eT) / eOut));
        if ((emote.loop !== THREE.LoopRepeat && eT >= dur) || (eStop >= 0 && eW <= 0)) { emote.stop(); emote = null; eW = 0; eStop = -1; } else emote.setEffectiveWeight(eW);
      }
      // which clip (if any) carries this frame
      const st = animator.dead ? 'death' : (o.state && o.state !== 'idle' && o.state !== 'walk' && o.state !== 'run' ? o.state : (o.grounded === false ? (animator.state === 'jump' ? 'jump' : 'fall') : 'move'));
      if (inertializer && st !== prevSt) { inertializer.trigger(); prevSt = st; }
      const v = animator.speed, clipLoco = st === 'move' && loco.length && animator.gait !== 'crawl' && !(animator.gait !== 'normal' && !byState[animator.gait]);
      let procWant = 1;
      if (clipLoco) {
        procWant = 0;
        // the gaits on either side of this speed share one stride, and that stride covers the ground the body does: the feet stay where they are put
        const on = GAITS.filter((g) => byState[g] && loco.includes(g)), wI = byState.idle ? (on.length ? 1 - Math.min(1, v / (speeds[on[0]] * 0.6)) : 1) : 0, w = {};
        let hi = on.findIndex((g) => speeds[g] >= v); if (hi < 0) hi = on.length - 1; const lo = Math.max(0, hi - 1), f = hi > lo ? Math.min(1, Math.max(0, (v - speeds[on[lo]]) / (speeds[on[hi]] - speeds[on[lo]] || 1))) : 1; if (on.length) { w[on[lo]] = 1 - f; w[on[hi]] = (w[on[hi]] || 0) + (hi > lo ? f : 1); if (hi === lo) w[on[hi]] = 1; }
        // an emote (play()) replaces the loco blend while it plays (eW + loco = 1), else the mixer averages them and a cheer plays at half strength
        const fadeL = (cur ? 1 - (cur.getEffectiveWeight?.() || 0) : 1) * (1 - eW), long = on.reduce((m, g) => m + (w[g] || 0) * speeds[g] * byState[g].getClip().duration, 0);
        if (long > 1e-4) stride = (stride + Math.max(v, wI < 1 ? speeds[on[0]] * 0.3 : 0) * dt / long) % 1;
        if (byState.idle) byState.idle.setEffectiveWeight(wI * fadeL);
        for (const g of on) { const a = byState[g]; if (a === emote) continue; a.timeScale = 0; a.time = stride * a.getClip().duration; a.setEffectiveWeight((w[g] || 0) * (1 - wI) * fadeL); }
        if (cur && !emote) { cur.fadeOut(0.25); cur = null; }
      } else if (byState[st] && !(st === 'death' && false)) { procWant = 0; fadeTo(byState[st], st === 'death' ? 0.15 : 0.25); for (const s of loco) byState[s].setEffectiveWeight(byState[s].getEffectiveWeight() * Math.exp(-dt * 8)); }
      else { procWant = 1; if (cur) { cur.fadeOut(0.3); cur = null; } }
      if (emote) { procWant = 0; emote.setEffectiveWeight(eW); }      // (last: the clip played may be one the walk above has just weighed, and an arm with no clip on it stands in the bind pose)
      W.proc += (procWant - W.proc) * (1 - Math.exp(-dt * 6));
      // the mixer only writes a bone when its value changed, so put back what it wrote last frame before the overlays touched it, then let it update
      for (let i = 0; i < mapped.length; i++) { mapped[i].quaternion.copy(baseQ[i]); mapped[i].position.copy(baseP[i]); }
      if (W.proc < 0.999) { mixer.update(dt); for (let i = 0; i < mapped.length; i++) { baseQ[i].copy(mapped[i].quaternion); baseP[i].copy(mapped[i].position); } }
      animator.update(dt, { ...o, procedural: W.proc, state: st === 'move' || st === 'death' ? o.state : st });
      palms(W.proc); gaze(st === 'move' && !o.lookAt ? 1 - eW : 0);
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
      collars.apply();
      if (W.proc < 0.5 && o.grounded !== false && (st === 'death' || st === 'sit' || st === 'crawl')) restOnGround();
      this.cloth?.update(dt); this.fur?.update(dt);
    },
    async dress({ cloth, fur } = {}) {     // the fur after the cloth: hair on a skirt rides on the skirt
      if (cloth) { this.cloth?.dispose(); this.cloth = (await import('./cloth.js')).wearCloth(this, typeof cloth === 'string' ? { fabric: cloth } : cloth === true ? {} : cloth); }
      if (fur) { this.fur?.dispose(); this.fur = (await import('./fur.js')).growFur(this, typeof fur === 'string' || Array.isArray(fur) ? { at: fur } : fur === true ? {} : fur); }
      return this;
    },
    exam: async (o) => (await import('./standards.js')).exam(body, o),
    setState: (n, o) => animator.setState(n, o),
    async addAnimations(urlOrGltf, loadOpts = {}) {
      if (Array.isArray(urlOrGltf)) { const all = []; for (const one of urlOrGltf) all.push(...await this.addAnimations(one, loadOpts)); return all; }
      let ag = urlOrGltf;
      if (typeof urlOrGltf === 'string') {
        let p = FILES.get(urlOrGltf);
        if (!p) { const loader = await makeLoader({ ...opts, ...loadOpts }); p = loader.loadAsync(urlOrGltf); FILES.set(urlOrGltf, p); p.uses = 0; }
        ag = await p;
      }
      if (!ag || !ag.animations?.length) return [];
      ag.scene.updateMatrixWorld(true);
      const srcBones = mapBones(ag.scene, loadOpts.bones);
      // humanoid mocap on a four-legged body would stand it up: it keeps its own clips and the procedural four-leg gait
      if (animator.plan === 'quadruped' && bodyPlan(srcBones) === 'biped') return [];
      return registerClips(ag.animations, Object.keys(srcBones).length ? srcBones : null);
    },
    play(name, o = {}) {
      const a = actions[name] || byState[name]; if (!a) return 0;
      // the fades fit inside the clip: a 0.33 s hit reaction with a 0.25 s fade in and a 0.3 s fade out peaked near 0.7
      const dur = a.getClip().duration, fin = Math.min(o.fade ?? 0.25, dur * 0.25), fout = Math.min(0.3, dur * 0.3);
      if (emote && emote !== a) emote.fadeOut(fin);
      a.reset(); a.setLoop(o.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !o.loop; a.timeScale = 1; a.setEffectiveWeight(0); a.play();
      emote = a; eT = 0; eW = 0; eStop = -1; eIn = Math.max(1e-3, fin); eOut = Math.max(1e-3, fout); return dur;
    },
    stop(o = {}) { if (emote && eStop < 0) { eStop = eT; eFrom = eW; eOut = Math.max(1e-3, o.fade ?? 0.3); } },
    get emote() { return emote && eStop < 0 ? emote.getClip().name : null; },
    mouth: v => animator.mouth(v), blink: () => animator.blink(), look: p => { lookTarget = p || null; },
    react: (kind, dir, s) => { animator.react(kind, dir, s); if (kind !== 'flinch' && byState.hit && !animator.dead && (s ?? 0.6) > 0.8) body.play(byState.hit.getClip().name); },
    die: dir => animator.die(dir), revive: () => { animator.revive(); if (byState.death) { byState.death.stop(); cur = null; } },
    hand: (s = 'right') => anchors[s === 'left' || s === 'L' ? 'left' : 'right'] || bones.head || object,
    head: () => bones.head || object,
    dispose() { body.cloth?.dispose(); body.fur?.dispose(); object.removeFromParent(); mixer.stopAllAction(); mixer.uncacheRoot(src); },
  };
  return body;
}
