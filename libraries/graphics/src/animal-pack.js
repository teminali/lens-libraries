/**
 * lens-graphics/animal-pack.js: the HD pack bodies animals.js wears for horse, donkey, cow, bull, deer, stag, alpaca, wolf, fox, husky and shiba.
 *
 * Models and clips: Quaternius "Ultimate Animated Animals" (CC0), smoothed by tools/3d/packs/quaternius_web.py (animals_hd: welded, one Catmull-Clark
 * level, creased hooves, horns and antlers) into assets/animals/<file>.glb. Every file has the same skeleton and clips (Idle, Idle_2, Idle_Headlow,
 * Eating, Walk, Gallop, Gallop_Jump, Attack, Idle_HitReact1, Death). animals.js keeps the brain, the steering, the collider and the world; this module
 * is only the body: clips blended by speed and pose, sit / lie / sleep / crouch folded onto the clips (the pack has none), the head turned to look,
 * mount points on the back, a fur or hide coat (coat.js) and breed colours tinted onto the coat materials. Each animal is ONE draw (one skinned mesh,
 * one material): the file's parts are merged once into a geometry every animal of that file shares, a palette material per breed colours it.
 *
 * You do not call this: createAnimal({ species: 'horse' }) picks it in a browser when the pack can show the species and breed (PACK below), and
 * createAnimal({ ..., engine: 'procedural' }) keeps the sculpted body. The animal is returned at once; its body arrives with animal.ready.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { paletteCoat } from './coat.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

// species -> breed -> file ('*': the file tinted to the breed's colours, patches too: pinto, holstein). A breed missing here keeps the sculpted body
// (highland, shepherd, labrador, dalmatian ...); '' is a species without breeds. The 'bull' species word is the bull file (animals.js reads it before its cow alias).
export const PACK = {
  horse: { bay: 'horse', grey: 'horse_white', chestnut: 'horse*', black: 'horse*', palomino: 'horse*', buckskin: 'horse*', pinto: 'horse*' },
  donkey: { '': 'donkey' }, alpaca: { '': 'alpaca' },
  cow: { hereford: 'cow', jersey: 'cow*', angus: 'cow*', holstein: 'cow*' },
  deer: { stag: 'stag', doe: 'deer', fawn: 'deer', whitetail: 'deer' },
  wolf: { grey: 'wolf', timber: 'wolf*', arctic: 'wolf*', black: 'wolf*' }, fox: { '': 'fox' },
  dog: { husky: 'husky', shiba: 'shibainu' },
};
const LONG = new Set(['wolf', 'husky', 'fox', 'alpaca']);
const LOOPS = /^(Idle|Idle_2|Idle_?2?_Head_?low|Eating|Walk|Gallop)$/i;   // the clips that stand on the ground the whole cycle   // long fur; the rest wear a sleek hide

function localAsset(rel) {
  try { if (typeof import.meta?.url === 'string' && !import.meta.url.startsWith('data:')) return new URL(rel, import.meta.url).href; } catch (_) { /* relative */ }
  return rel.replace(/^\.\.\//, './');
}

// ---- one load per file: the glTF plus what the body needs measured once (model units, the file's rest pose) ---------------------------------------
const LOADS = new Map();
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
function loadPack(file, base) {
  const url = (base || localAsset('../assets/animals/')).replace(/\/?$/, '/') + file + '.glb';
  if (!LOADS.has(url)) LOADS.set(url, new GLTFLoader().loadAsync(url).then((g) => ({ gltf: g, ...measure(g), merged: merge(g.scene) })));
  return LOADS.get(url);
}
function measure(g) {
  const scene = g.scene; scene.updateMatrixWorld(true);
  const skins = []; scene.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
  const bone = (n) => skins[0].skeleton.bones.find((b) => b.name === n);
  const pts = [];
  for (const m of skins) { const n = m.geometry.attributes.position.count; for (let i = 0; i < n; i++) { m.getVertexPosition(i, _v); _v.applyMatrix4(m.matrixWorld); pts.push(_v.x, _v.y, _v.z); } }
  let minY = Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < pts.length; i += 3) { minY = Math.min(minY, pts[i + 1]); minZ = Math.min(minZ, pts[i + 2]); maxZ = Math.max(maxZ, pts[i + 2]); }
  // a profile along the body: top of the back and half width per slice (mounts sit on it), the withers above the front shoulder
  const N = 40, len = maxZ - minZ, top = new Float32Array(N).fill(-Infinity), half = new Float32Array(N);
  const slice = (z) => clamp(Math.floor((z - minZ) / len * N), 0, N - 1);
  // three drops the '.' from bone names on load (PropertyBinding.sanitizeNodeName): FrontShoulder.L is FrontShoulderL
  const zH = bone('BackShoulderL').getWorldPosition(_w).z, zF = bone('FrontShoulderL').getWorldPosition(_w).z, yF = _w.y;
  const yNeck = bone('Neck1').getWorldPosition(_w).y;
  for (let i = 0; i < pts.length; i += 3) { const k = slice(pts[i + 2]); top[k] = Math.max(top[k], pts[i + 1]); if (pts[i + 1] > minY + (yF - minY) * 0.5) half[k] = Math.max(half[k], Math.abs(pts[i])); }
  const topAt = (z) => top[slice(z)] - minY, halfAt = (z) => half[slice(z)];
  const withers = Math.max(topAt(lerp(zH, zF, 0.75)), topAt(lerp(zH, zF, 0.8)));   // the shoulder joint's own slice holds the neck rising: measure just behind it
  let nose = null; for (let i = 0; i < pts.length; i += 3) if (pts[i + 2] > maxZ - len * 0.02 && pts[i + 1] > yNeck * 0.5) { nose = [0, pts[i + 1] - minY, pts[i + 2]]; break; }
  // each gait's own speed, from its front hoof: on the ground the hoof is still in the world, so it slides back under the body at the body's speed
  // the four hooves: the lowest point of each quarter of the body at rest (left / right of the spine, in front of / behind the middle). Over every loop
  // clip they give the clip's lift (some clips hold the body up off the ground they were made on: the body is put back down by it) and, for Walk and
  // Gallop, the clip's own speed: the hoof's sweep along the body over the share of the cycle it is on the ground
  // (every skinned part: the loader makes one per material, and hooves or white socks are parts of their own)
  const mixer = new THREE.AnimationMixer(scene), zMid = lerp(zH, zF, 0.5);
  const feet = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => { let best = null, by = Infinity;
    for (const m of skins) for (let i = 0, n = m.geometry.attributes.position.count; i < n; i++) { m.getVertexPosition(i, _v); _v.applyMatrix4(m.matrixWorld); if (_v.x * sx > 0 && (_v.z - zMid) * sz * Math.sign(zF - zH) > 0 && _v.y < by) { by = _v.y; best = [m, i]; } }
    return best; }).filter(Boolean);
  const speed = {}, lift = {};
  for (const clip of feet.length ? g.animations : []) {
    if (!LOOPS.test(clip.name)) continue;
    const act = mixer.clipAction(clip).play(), K = 48, ys = [], zs = []; let low = Infinity;
    for (let k = 0; k < K; k++) { mixer.setTime(clip.duration * k / K); scene.updateMatrixWorld(true);
      feet.forEach(([m, f], n) => { m.getVertexPosition(f, _v); _v.applyMatrix4(m.matrixWorld); low = Math.min(low, _v.y); if (n === 0) { ys.push(_v.y); zs.push(_v.z); } }); }
    act.stop(); lift[clip.name] = Math.max(0, low - minY);
    if (clip.name === 'Walk' || clip.name === 'Gallop') {
      const lo = Math.min(...ys); let on = 0; for (const y of ys) if (y < lo + withers * 0.04) on++;
      speed[clip.name] = (Math.max(...zs) - Math.min(...zs)) / (clamp(on / K, 0.25, 0.7) * clip.duration);
    }
  }
  // Eating is one whole bite (head down, chew, head up): the head-down stretch is what a grazing animal loops, lifting its head now and then
  let eatSpan = null; const ec = g.animations.find((c) => c.name === 'Eating'), head = bone('Head');
  if (ec && head) { const act = mixer.clipAction(ec).play(), K = 60, hy = [];
    for (let k = 0; k < K; k++) { mixer.setTime(ec.duration * k / K); scene.updateMatrixWorld(true); hy.push(head.getWorldPosition(_v).y); }
    act.stop(); const lo = Math.min(...hy), hi = Math.max(...hy), down = hy.map((y) => y < lo + (hi - lo) * 0.2);
    const a = down.indexOf(true), b = down.lastIndexOf(true); if (a >= 0 && b > a) eatSpan = [ec.duration * a / K, ec.duration * b / K]; }
  mixer.stopAllAction(); mixer.uncacheRoot(scene); for (const m of skins) m.skeleton.pose(); scene.updateMatrixWorld(true);
  return { ground: minY, withers, zF, zH, topAt, halfAt, nose, speed, lift, eatSpan, len };
}

// ---- one draw per animal: the loader makes a skinned part per material (7-9 per animal) and the stag's antlers ride a bone as a mesh of their own.
// They are merged once per file into ONE skinned geometry on the first part's skeleton (antlers bound fully to their bone), each vertex carrying its
// palette entry (aCoatPal); one paletteCoat material per breed colours it. Every animal of a file shares the geometry.
function merge(scene) {
  scene.updateMatrixWorld(true);
  const skins = [], rigid = []; scene.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); else if (o.isMesh) rigid.push(o); });
  const host = skins[0], hb = host.skeleton.bones, inv = host.matrixWorld.clone().invert(), M = new THREE.Matrix4(), NM = new THREE.Matrix3();
  const pal = [], palOf = (m) => { let i = pal.findIndex((p) => p.src === m); if (i < 0) { i = pal.length; pal.push({ src: m, name: m.name, color: m.color.clone(), roughness: m.roughness }); } return i; };
  const pos = [], nor = [], si = [], sw = [], pi = [], idx = [];
  for (const m of [...skins, ...rigid]) {
    let bone = m.parent; while (bone && !bone.isBone) bone = bone.parent;
    const rb = m.isSkinnedMesh ? -1 : hb.indexOf(bone); if (!m.isSkinnedMesh && rb < 0) continue;   // a mesh on no bone is no part of the animal
    const g = m.geometry, P = g.attributes.position, N = g.attributes.normal, n0 = pos.length / 3;
    M.multiplyMatrices(inv, m.matrixWorld); NM.getNormalMatrix(M);
    const map = m.isSkinnedMesh ? m.skeleton.bones.map((b) => hb.indexOf(b)) : null;
    const mats = [].concat(m.material), groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : P.count, materialIndex: 0 }];
    const entry = new Int32Array(P.count).fill(palOf(mats[0]));
    for (const gr of groups) { const e = palOf(mats[gr.materialIndex] || mats[0]); for (let k = gr.start; k < gr.start + gr.count; k++) entry[g.index ? g.index.getX(k) : k] = e; }
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(M); pos.push(_v.x, _v.y, _v.z);
      if (N) { _w.fromBufferAttribute(N, i).applyMatrix3(NM).normalize(); nor.push(_w.x, _w.y, _w.z); } else nor.push(0, 1, 0);
      if (map) { const I = g.attributes.skinIndex, W = g.attributes.skinWeight; for (let c = 0; c < 4; c++) { si.push(Math.max(0, map[I.getComponent(i, c)])); sw.push(W.getComponent(i, c)); } }
      else { si.push(rb, 0, 0, 0); sw.push(1, 0, 0, 0); }
      pi.push(entry[i]);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) idx.push(n0 + g.index.getX(k)); else for (let k = 0; k < P.count; k++) idx.push(n0 + k);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setAttribute('aCoatPal', new THREE.Float32BufferAttribute(pi, 1)); geo.setIndex(idx);
  geo.computeBoundingSphere(); const sphere = geo.boundingSphere.clone(); sphere.radius *= 1.6;   // room for folds and gallops
  return { geometry: geo, palette: pal.map(({ src, ...p }) => p), sphere, parts: skins.length + rigid.length };
}

// the breed's material: the breed's own colour where it names one, else the base colour at each entry's lightness against the file's Main
const COATS = new Map();
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
function paletteFor(info, file, S, tint, scale) {
  const key = `${file}|${tint ? JSON.stringify([S.coat, S.hair]) : ''}`;
  if (COATS.has(key)) return COATS.get(key);
  const P = info.merged.palette, c = S.coat || {}, base = new THREE.Color(c.base || '#7a6a58'), main = (P.find((p) => p.name === 'Main') || { color: new THREE.Color(1, 1, 1) }).color;
  const rel = (col) => base.clone().multiplyScalar(clamp(lum(col) / Math.max(1e-3, lum(main)), 0.15, 3));
  const palette = P.map((p) => { let col = p.color;
    if (tint) { if (/^Main$/.test(p.name)) col = base; else if (/^Main_Dark/.test(p.name)) col = c.back ? new THREE.Color(c.back) : rel(p.color);
      else if (/^Main_Light/.test(p.name)) col = c.belly ? new THREE.Color(c.belly) : rel(p.color); else if (/^Hair/.test(p.name) && S.hair) col = new THREE.Color(S.hair); }
    return { name: p.name, color: col, roughness: p.roughness }; });
  const patches = tint && c.pattern === 'patches' ? { color: c.pColor || '#f1ece2', size: 0.42 * (c.pScale || 1), share: 0.42 + (c.pBias || 0) } : null;
  const out = paletteCoat({ palette, length: LONG.has(file) ? 'long' : 'short', scale, patches });
  COATS.set(key, out); return out;
}

// ---- sit, lie, sleep and crouch: folded onto whatever clip plays (the pack has no such clips) -----------------------------------------------------
// Each leg segment is swung about the animal's side axis from its clip pose (+ swings the lower end back), the hind legs splay out; the body drops by a
// share of the withers height and pitches (- lifts the chest). 'fold' (hoofed: legs tucked under) and 'sphinx' (dogs: forelegs out in front).
const FOLDS = {   // drop: share of the withers the body sinks; pitch: - lifts the chest. F (forefoot) and hock: where they go, from the shoulder / hip (z) and the ground (y)
  fold: { drop: 0.56, pitch: 0, F: (sh, g, tip, H) => [-0.02 * H, 0], hock: (hp, H) => [-0.04 * H, 0.05 * H] },          // hoofed: forefeet tucked under the chest, hind cannons flat forward
  sphinx: { drop: 0.6, pitch: 0, F: (sh, g, tip, H) => [0.85 * H, 0], hock: (hp, H) => [-0.08 * H, 0.04 * H] },          // dogs: forelegs straight out in front
  sit: { drop: 0, pitch: -0.5, pivot: 'FrontUpperLeg', F: (sh, g, tip, H) => [0.05 * H, 0], hock: (hp, H) => [-0.18 * H, 0.04 * H] },         // dogs: forelegs straight down, hocks on the ground
  crouch: { drop: 0.16, pitch: 0.04, F: null, hock: null },                                                              // the feet stay where the clip planted them
};
const DOGGY = new Set(['sit', 'scratch', 'beg', 'howl', 'crouch']);   // dog and cat poses (crouch: a stalking predator)
const FEET = [['FFL', 'FrontLowerLegL'], ['FFR', 'FrontLowerLegR'], ['FFBL', 'BackLowerLegL'], ['FFBR', 'BackLowerLegR']];   // IK foot bone -> the leg it ends
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const LEGS = { F: ['FrontUpperLeg', 'FrontLowerLeg'], H: ['BackLeg', 'BackUpperLeg', 'BackLowerLeg'] };
const _o = new THREE.Vector3(), _t = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _ax = new THREE.Vector3(), _fw = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function setWorldQ(b, q) { b.parent.getWorldQuaternion(_qp); b.quaternion.copy(_qp.invert().multiply(q)); b.updateMatrixWorld(true); }

/** The pack body for one animal: { mesh, skeleton, named, mounts, rig: { update, st }, ready, act, tick, setLOD, dispose }. */
export function packBody(file, S, opts, object, { tint = false } = {}) {
  const inner = new THREE.Group(); inner.name = 'pack-' + file; object.add(inner);
  const shadows = opts.shadows !== false;
  // mount points exist at once (where the sculpted body would put them); when the model arrives they move onto its bones, children and all
  const mounts = {}, H = S.H * S.scale, Lb = (S.B || S.H) * S.scale;
  for (const [n, y, z, x] of [['saddle', 1.0, 0.08, 0], ['rider', 1.06, 0.1, 0], ['back', 0.98, 0, 0], ['head', 1.25, 0.6, 0], ['mouth', 1.1, 0.7, 0],
    ['stirrupL', 0.55, 0.08, 1], ['stirrupR', 0.55, 0.08, -1]]) { const o = new THREE.Object3D(); o.name = n; o.position.set(x * S.W * 1.25 * S.scale, y * H, z * Lb); object.add(o); mounts[n] = o; }
  const body = { mesh: null, skeleton: null, named: {}, mounts, loaded: false, st: { wag: 0, earBack: 0, tuck: 0, tailUp: 0, speed: 0 } };
  let info = null, mixer = null, A = {}, s = 1, root = null, rest = []; const meshes = [];
  const P = {}, grz = { on: false, bites: 0 }, fid = { next: 6 + ((S.seed ?? 1) * 3.7) % 8, w: 0, t: 0 }, shot = { a: null, w: 0 }, look = { yaw: 0 };
  body.ready = loadPack(file, opts.assetBase).then((inf) => {
    info = inf; s = H / info.withers; body.length = info.len * s;   // nose to tail as modelled: the collider and the spacing use it
    root = cloneSkinned(info.gltf.scene); root.position.y = -info.ground; inner.add(root); inner.scale.setScalar(s);
    const parts = []; root.traverse((o) => { if (o.isBone) body.named[o.name] = o; if (o.isMesh) parts.push(o); });
    const host = parts.find((o) => o.isSkinnedMesh);   // the merged body goes on the first part (its skeleton is the one the merge used); the rest leave
    for (const o of parts) if (o !== host) o.removeFromParent();
    host.geometry = info.merged.geometry; host.material = paletteFor(info, file, S, tint, s); host.boundingSphere = info.merged.sphere.clone();
    host.castShadow = shadows; host.receiveShadow = shadows; meshes.push(host); body.mesh = host; body.skeleton = host.skeleton;
    // every bone the folds and the look write: back to its rest pose before each frame's clips (a bone no clip keys, like the IK feet, would keep
    // what was written last frame and the next fold would add to it: hooves flung metres away)
    rest = [...new Set([...FEET.flat(), 'Body', 'Neck1', 'Neck2', 'Neck3', 'Head', ...['L', 'R'].flatMap((sd) => [...LEGS.F, ...LEGS.H].map((n) => n + sd))])]
      .map((n) => body.named[n]).filter(Boolean).map((b) => [b, b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
    const B = body.named; Object.assign(B, { hips: B.Body, spine1: B.Torso, spine2: B.Torso2, chest: B.Torso3, neck: B.Neck2, head: B.Head, jaw: B.Head, tail: B.Tail1 });
    // mounts onto the bones, on the measured back (model units -> the animal's space: * s, ground at 0)
    object.updateMatrixWorld(true);
    const at = (z, dy) => [z, info.topAt(z) + dy];
    const zs = lerp(info.zH, info.zF, 0.62), zr = lerp(info.zH, info.zF, 0.55), zb = lerp(info.zH, info.zF, 0.5), hw = info.halfAt(zs);
    const put = (n, boneName, x, y, z) => { const o = mounts[n]; o.position.set(x * s, y * s, z * s); o.quaternion.identity(); o.scale.setScalar(1); o.updateMatrixWorld(true); B[boneName].attach(o); };
    const [z1, y1] = at(zs, info.withers * 0.015), [z2, y2] = at(zr, info.withers * 0.06), [z3, y3] = at(zb, 0);
    put('saddle', 'Torso2', 0, y1, z1); put('rider', 'Torso2', 0, y2, z2); put('back', 'Torso', 0, y3, z3);
    const hp = B.Head.getWorldPosition(new THREE.Vector3()); object.worldToLocal(hp); put('head', 'Head', 0, hp.y / s + info.withers * 0.06, hp.z / s);
    if (info.nose) put('mouth', 'Head', 0, info.nose[1] - info.withers * 0.04, info.nose[2] - info.len * 0.03);
    for (const [n, sx] of [['stirrupL', 1], ['stirrupR', -1]]) put(n, 'Torso2', sx * hw * 1.05, info.withers * 0.55, zs);
    // clips: every loop plays at weight 0 and update() sets the weights
    mixer = new THREE.AnimationMixer(root);
    const clip = (re) => info.gltf.animations.find((c) => re.test(c.name));
    const K = { idle: /^Idle$/, idle2: /^Idle_2$/, low: /^Idle_?2?_Head_?low$/i, eat: /^Eating$/, walk: /^Walk$/, gallop: /^Gallop$/,
      attack: /^Attack(_Headbutt)?$/, kick: /^Attack_Kick$/, hit: /^Idle_HitReact1$/, death: /^Death$/, jump: /^Gallop_Jump$/ };
    for (const k in K) { const c = clip(K[k]); if (!c) continue; const a = mixer.clipAction(c); A[k] = a; if (!['attack', 'kick', 'hit', 'death', 'jump'].includes(k)) { a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0); a.time = ((S.seed ?? 1) * 0.37) % c.duration; } }
    // the brain walks and runs at the speeds the clips were made for (no trot clip: a walk at 3x reads frantic, a gallop at 0.4x slides); the top gallop
    // keeps up to 2x the clip so a pet still keeps up with its player
    const ws = info.speed.Walk * s, gs = info.speed.Gallop * s;
    if (ws > 0 && gs > ws) S.gaits = { walk: ws * 1.05, trot: ws * 1.6, canter: gs * 0.85, gallop: clamp(S.gaits.gallop, gs * 1.15, gs * 2) };
    body.loaded = true; return body;
  }, (e) => { console.warn(`animals.js: the ${file} model did not load (${e && e.message}); assets/animals/${file}.glb missing? createAnimal({ engine: 'procedural' }) uses the sculpted body.`); throw e; });

  // one-shot clips: 'attack' | 'kick' | 'hit' | 'death' | 'jump' (death holds its last frame)
  body.act = (name) => {
    const a = A[name] || (name === 'kick' ? A.attack : null); if (!a) return false;
    if (shot.a && shot.a !== a) shot.a.stop();
    a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = name === 'death'; a.play(); shot.a = a; shot.hold = name === 'death'; shot.w = 0;
    return true;
  };
  const W = (k, w) => { if (A[k]) A[k].setEffectiveWeight(w); };
  let turn = 0;
  const update = (dt, { speed = 0, yawRate = 0, pose = {}, look: target = null } = {}) => {
    body.st.speed = speed; turn = damp(turn, yawRate, 6, dt);
    if (!mixer) return;
    // sit, scratch, beg, howl and crouch are dog and cat poses: a horse or a cow asked for one stands (it would sit like a dog)
    const canid = S.lie === 'sphinx';
    for (const k of ['sit', 'lie', 'sleep', 'graze', 'drink', 'sniff', 'alert', 'crouch', 'howl', 'rear', 'beg', 'scratch']) P[k] = damp(P[k] || 0, (canid || !DOGGY.has(k)) ? +(pose[k] || 0) : 0, 3, dt);
    // locomotion: idle -> walk -> gallop by speed, each clip at the rate its hoof meets the ground
    const ws = (info.speed.Walk || S.gaits.walk / s) * s, gs = (info.speed.Gallop || S.gaits.gallop / s) * s;
    // turning on the spot is stepped round, not pivoted on planted feet: the hooves sweep an arc of about a third of the body length
    const step = Math.max(speed, Math.abs(turn) * (body.length || H) * 0.35);
    const move = sstep(0.03, Math.min(ws * 0.45, 0.5), step), gal = sstep(ws * 1.7, gs * 0.75, speed);   // the brain's trot (walk clip x1.6) and canter (gallop clip x0.85) sit either side
    if (A.walk) A.walk.timeScale = clamp(step / ws, 0.55, 4); if (A.gallop) A.gallop.timeScale = clamp(speed / gs, 0.55, 2.5);   // small animals step faster, not slide
    const lie = Math.max(P.lie, P.sleep), sit = P.sit * (1 - lie), still = 1 - move, folded = clamp(lie + sit, 0, 1);
    const eat = clamp(P.graze + P.drink, 0, 1) * (1 - folded), low = clamp(P.sniff + P.crouch, 0, 1) * (1 - eat) * (1 - folded);
    // an idle animal shifts its weight now and then (Idle_2)
    fid.t += dt; if (fid.w <= 0 && fid.t > fid.next && still > 0.95 && !folded && A.idle2) { fid.w = A.idle2.getClip().duration; fid.t = 0; fid.next = 7 + Math.random() * 9; A.idle2.time = 0; }
    if (fid.w > 0) fid.w -= dt;
    const i2 = clamp(Math.max(fid.w > 0 ? Math.min(1, fid.w * 2, (A.idle2 ? A.idle2.getClip().duration - fid.w : 0) * 2) : 0, P.alert * 0.5, P.howl, P.rear, P.beg, P.scratch), 0, 1) * (1 - eat - low) * (1 - folded);
    // a one-shot fades in over the loops and out at its end (death stays)
    if (shot.a) { const d = shot.a.getClip().duration, t = shot.a.time; shot.w = shot.hold || t < d - 0.25 ? Math.min(1, shot.w + dt * 6) : Math.max(0, shot.w - dt * 4); if (!shot.hold && (!shot.a.isRunning() || t >= d) && shot.w <= 0) { shot.a.stop(); shot.a = null; } else shot.a.setEffectiveWeight(shot.w); }
    const k1 = 1 - (shot.a ? shot.w : 0);
    if (A.eat && info.eatSpan) { const [e0, e1] = info.eatSpan, want = (pose.graze || pose.drink) && !folded;
      if (want && !grz.on) { A.eat.time = 0; grz.bites = 0; } grz.on = want;
      if (want && A.eat.time > e1 && A.eat.time < e1 + 0.2 && ++grz.bites % 4) A.eat.time = e0 + (A.eat.time - e1); }   // 3 bites down, then the head comes up
    W('walk', move * (1 - gal) * k1); W('gallop', move * gal * k1);
    W('eat', still * eat * k1); W('low', still * low * k1); W('idle2', still * i2 * k1); W('idle', Math.max(0, still * (1 - eat - low - i2)) * k1);
    let lw = 0, lsum = 0; for (const k in A) { const w = A[k].getEffectiveWeight(), l = info.lift[A[k].getClip().name]; if (w > 0 && l !== undefined) { lw += w; lsum += w * l; } }
    root.position.y = -info.ground - (lw > 0 ? lsum / lw : 0);   // hooves on the ground in every clip
    for (const [b, p, q, sc] of rest) { b.position.copy(p); b.quaternion.copy(q); b.scale.copy(sc); }
    mixer.update(dt);
    inner.updateMatrixWorld(true);
    // folds over the clip pose: the body sinks (and pitches), each foot is placed, and the legs are solved to reach it (planar two-bone IK in the
    // animal's side plane, joints bending forward as carpus and stifle do); the IK feet ride their lower legs. Weight w blends each foot from where
    // the clip planted it to the pose's place, so the fold grows and melts with the pose.
    const fw = [[FOLDS[S.lie === 'sphinx' ? 'sphinx' : 'fold'], lie * still], [FOLDS.sit, sit * still], [FOLDS.crouch, P.crouch * (1 - folded) * (1 - move * 0.5)]];
    const [fold, w] = fw.reduce((m, x) => (x[1] > m[1] ? x : m)), B = body.named;
    if (w > 0.003) {
      object.getWorldQuaternion(_qa); _ax.set(1, 0, 0).applyQuaternion(_qa);
      const L = (b, out = new THREE.Vector3()) => object.worldToLocal(b.getWorldPosition(out));
      const legs = [];
      for (const sd of ['L', 'R']) for (const [e, foot] of [['F', 'FF'], ['H', 'FFB']]) {
        const ch = LEGS[e].map((n) => B[n + sd]), ff = B[foot + sd]; if (ch.some((b) => !b) || !ff) continue;
        const end = ch[ch.length - 1], rel = _m1.copy(end.matrixWorld).invert().multiply(ff.matrixWorld).clone();
        legs.push({ e, ch, ff, rel, foot0: L(ff), hock0: e === 'H' ? L(end) : null });
      }
      const tip = (g) => object.worldToLocal(_w.setFromMatrixPosition(_m1.multiplyMatrices(g.ch[g.ch.length - 1].matrixWorld, g.rel))).clone();
      const hb = B.Body, wp = hb.getWorldPosition(_v); wp.y -= fold.drop * H * w; hb.position.copy(hb.parent.worldToLocal(wp));
      hb.updateMatrixWorld(true);
      const pv = fold.pivot && B[fold.pivot + 'L'] && B[fold.pivot + 'R'] ? () => B[fold.pivot + 'L'].getWorldPosition(new THREE.Vector3()).add(B[fold.pivot + 'R'].getWorldPosition(_o)).multiplyScalar(0.5) : null;
      const p0 = pv && pv();   // sit: the body tips about the shoulders (they stay where they stand, the hips go down), not about its middle
      setWorldQ(hb, _qb.setFromAxisAngle(_ax, fold.pitch * w).multiply(hb.getWorldQuaternion(_qp.clone())));
      if (p0) { const d = p0.sub(pv()); hb.position.copy(hb.parent.worldToLocal(hb.getWorldPosition(_v).add(d))); hb.updateMatrixWorld(true); }
      // turn bone b about the side axis so the point p (object space, carried by b) heads for t
      const aim = (b, p, t) => { const o = L(b, _o), cur = Math.atan2(p.y - o.y, p.z - o.z), want = Math.atan2(t.y - o.y, t.z - o.z);
        setWorldQ(b, _qb.setFromAxisAngle(_ax, cur - want).multiply(b.getWorldQuaternion(_qp.clone()))); };
      const two = (b0, b1, endOf, t) => { const r = L(b0), j0 = L(b1), e0 = endOf(), a = Math.hypot(j0.y - r.y, j0.z - r.z), c = Math.hypot(e0.y - j0.y, e0.z - j0.z);
        const d = clamp(Math.hypot(t.y - r.y, t.z - r.z), Math.abs(a - c) + 1e-4, a + c - 1e-4), th = Math.atan2(t.y - r.y, t.z - r.z), al = Math.acos(clamp((a * a + d * d - c * c) / (2 * a * d), -1, 1));
        const ph = Math.cos(th + al) > Math.cos(th - al) ? th + al : th - al;   // the joint forward of the line
        aim(b0, j0, _t.set(j0.x, r.y + Math.sin(ph) * a, r.z + Math.cos(ph) * a)); aim(b1, endOf(), t); };
      for (const g of legs) {
        const root = L(g.ch[0]), lift = g.foot0.y;   // the foot bone's height above the ground where the clip planted it
        if (g.e === 'F') {
          const t = g.foot0.clone(); if (fold.F) { const [dz, dy] = fold.F(root, g, tip, H); t.lerp(_t.set(t.x, lift + dy, root.z + dz), w); }
          two(g.ch[0], g.ch[1], () => tip(g), t);
        } else {
          const c = g.foot0.distanceTo(g.hock0); let hk = g.hock0.clone(), ft = g.foot0.clone();
          if (fold.hock) { const [hz, hy] = fold.hock(root, H); const hp = _t.set(hk.x, hy, root.z + hz); const fz = hp.z + Math.sqrt(Math.max(0, c * c - (lift - hy) ** 2));
            hk.lerp(hp, w); ft.lerp(new THREE.Vector3(ft.x, lift, fz), w); }
          two(g.ch[0], g.ch[1], () => L(g.ch[2]), hk); aim(g.ch[2], tip(g), ft);
        }
        _m1.multiplyMatrices(g.ch[g.ch.length - 1].matrixWorld, g.rel); _m2.copy(g.ff.parent.matrixWorld).invert().multiply(_m1).decompose(g.ff.position, g.ff.quaternion, g.ff.scale); g.ff.updateMatrixWorld(true);
      }
      const sl = P.sleep * still; if (sl > 0.01) for (const n of ['Neck1', 'Neck2', 'Neck3', 'Head']) setWorldQ(B[n], _qb.setFromAxisAngle(_ax, 0.22 * sl).multiply(B[n].getWorldQuaternion(_qp.clone())));
    }
    // the head turns to look (neck and head share it), not while eating or lying
    let want = 0;
    // only what is in front: up to ~43 degrees, fading out as the target goes past the shoulder (behind, the atan2 flips side: the head would swing across)
    if (target && B.Head) { object.worldToLocal(_v.copy(target)); const ang = Math.atan2(_v.x, _v.z); want = clamp(ang, -0.75, 0.75) * sstep(2.0, 1.2, Math.abs(ang)) * (1 - eat) * (1 - lie) * (1 - move); }
    look.yaw = damp(look.yaw, want, 2.5, dt);
    if (Math.abs(look.yaw) > 0.003) for (const [n, k] of [['Neck2', 0.35], ['Neck3', 0.35], ['Head', 0.3]]) setWorldQ(B[n], _qb.setFromAxisAngle(_up, look.yaw * k).multiply(B[n].getWorldQuaternion(_qp.clone())));
  };
  body.rig = { update, st: body.st, weights: () => Object.fromEntries(Object.entries(A).map(([k, x]) => [k, +x.getEffectiveWeight().toFixed(2)])) };   // the clip mix, for a look while tuning
  body.tick = (rel) => { for (const o of meshes) o.castShadow = shadows && rel < 60; };
  body.setLOD = () => {};
  body.dispose = () => { if (mixer) { mixer.stopAllAction(); mixer.uncacheRoot(root); } inner.removeFromParent(); };
  return body;
}
export const __measure = measure, __merge = merge;
