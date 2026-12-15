/**
 * lens-graphics/people.js: real people for three.js r160 and later. Each person is a head, hair, brows and outfit parts on one 65-bone skeleton, with a skin tone
 * anywhere from very fair to very deep, hair in any colour, a height and a build, and 86 motion-captured clips (walk, jog, sprint, talk, sit, farm, fight, swim...).
 * A person is a model.js body: idle / walk / run blended by speed, foot IK on your ground, look-at, play(clip), react, die. With a collide.js world a
 * person is a solid body others bump into, and person.move(dx, dz) never walks them through walls.
 * Parts are CC0 (Quaternius) in assets/people/; they share one texture folder, so a crowd loads each texture once.
 *
 *   import { createPeople } from 'lens-graphics/people.js';
 *   const people = createPeople({ scene, world, heightAt });
 *   const ana = await people.spawn({ sex: 'female', outfit: 'ranger', hair: 'long', hairColor: 'auburn', skin: 0.7, height: 1.68, position: [2, 0] });
 *   const crowd = await Promise.all([1, 2, 3, 4, 5, 6].map((seed, i) => people.spawn({ seed, position: [i * 1.5, 4] })));   // varied looks from a seed
 *   // every frame: person.move(dx, dz) (or set person.object.position yourself), then person.update(dt, { lookAt: camera.position })
 *   ana.play('Farm_Harvest', { loop: true });  ...  ana.stop();          // an activity over the body, faded in and out
 *
 * createPeople({ scene?, world? (collide.js: people become bodies), heightAt?, sky? (sky.setupMaterial on every material), base? (folder url of the parts,
 *   default ../assets/people/ beside this file), clips? (extra clip names each body carries; default: the locomotion set + ACTIVITIES), loader? (a GLTFLoader) })
 * -> { spawn(spec) -> Promise<Person>, look(seedOrSpec) -> the resolved look (no loading), preload(spec?) -> Promise, people (live list), clipNames -> Promise<string[]>, dispose() }
 * spec (all optional; a missing field comes from the seed): seed (any number), sex ('male' | 'female'), outfit ('peasant' | 'ranger' | { body, legs, arms, feet }
 *   each 'peasant' | 'ranger'), hood (bool, ranger body only), pauldron (bool), hair (HAIR name or 'none'), hairColor (HAIR_COLORS name or any colour),
 *   beard (bool, male), skin (0 very fair .. 1 very deep), height (m, crown of the head; default 1.70-1.88 male, 1.58-1.74 female), build (0.92 slim .. 1.08 broad),
 *   position, heading, scene, shadows, plus any model.js option (snap, gait, ...).
 * Person = the model.js body (object, update, play, stop, emote, react, die, look, mouth...) plus look (the resolved spec), radius, move(dx, dz) -> { blocked },
 *   solid (set false to leave the world), dispose().
 *   colors ({ top, bottom, feet, hood, armour }: dyes the lighter fabric of those parts, dark leather and buckles stay; team kits, uniforms).
 * createPerson(spec) -> a Person at once (sync, the createFigure way): the body arrives in the same group a moment later; hand(side) / head() are anchors that
 *   move onto the real bones then; await person.ready for bones. createFigure sends every adult human here.
 * Exported: createPeople, createPerson, HAIR, HAIR_COLORS, ACTIVITIES, SKIN_TONES, skinColor(t) -> THREE.Color.
 */
import * as THREE from 'three';
import { groundedY } from './animator.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { fromGLTF } from './model.js';

function localAsset(rel) {
  try { if (typeof import.meta?.url === 'string' && !import.meta.url.startsWith('data:')) return new URL(rel, import.meta.url).href; } catch (_) { /* relative */ }
  return rel.replace(/^\.\.\//, './');
}

// each hair piece is shaped for one head (its bind pose is that head's: tools/check-people.mjs measures it); another head would wear it 17.6 cm off
export const HAIR = { male: ['simpleparted', 'buzzed', 'none'], female: ['long', 'buns', 'buzzedfemale'] };
export const HAIR_COLORS = { black: '#17120f', espresso: '#2c1c14', brown: '#4a301e', chestnut: '#6b3f22', auburn: '#7e3519', copper: '#a5532a', honey: '#a9814c', blonde: '#cfb07a', ash: '#8d877d', grey: '#a8a39b', white: '#dcd8d0' };
// skin albedo (sRGB) from very fair to very deep, as measured skin reflectance spreads (Fitzpatrick I-VI); skin: 0..1 runs along it
// warm, not chalky: a fair skin keeps its red under strong light and AgX tone mapping (the first ramp, #f3d6c2, read grey-white in sun, 2026-12-08)
export const SKIN_TONES = ['#e8bba0', '#dba68a', '#c78c6c', '#a96d4e', '#875239', '#613a28', '#40261a'];
export const ACTIVITIES = ['Idle_Talking_Loop', 'Idle_FoldArms_Loop', 'Idle_TalkingPhone_Loop', 'Idle_Lantern_Loop', 'Idle_Torch_Loop', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop',
  'Farm_Harvest', 'Farm_PlantSeed', 'Farm_Watering', 'TreeChopping_Loop', 'Fixing_Kneeling', 'Dance_Loop', 'Walk_Carry_Loop', 'Push_Loop', 'Yes', 'Idle_No_Loop', 'Interact', 'PickUp_Table'];
const LOCO = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Walk_Formal_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Death01', 'Hit_Chest', 'Hit_Head',
  'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Swim_Idle_Loop', 'Swim_Fwd_Loop', 'Sitting_Enter', 'Sitting_Exit', 'Roll'];
// model.js finds states by name; these files have several candidates, so the people pick: a jog for run (townsfolk), the sit loop, one death
const STATE_CLIPS = { idle: 'Idle_Loop', walk: 'Walk_Loop', run: 'Jog_Fwd_Loop', jump: 'Jump_Start', fall: 'Jump_Loop', sit: 'Sitting_Idle_Loop', death: 'Death01', hit: 'Hit_Chest', sneak: 'Crouch_Fwd_Loop', swim: 'Swim_Fwd_Loop' };
const PARTS = {
  male: { head: 'head_male', brows: 'hair_eyebrows_regular', beard: 'hair_hair_beard',
    peasant: { body: 'part_male_peasant_body', legs: 'part_male_peasant_legs', arms: 'part_male_peasant_arms', feet: 'part_male_peasant_feet' },
    ranger: { body: 'part_male_ranger_body', legs: 'part_male_ranger_legs', arms: 'part_male_ranger_arms', feet: 'part_male_ranger_feet_boots', hood: 'part_male_ranger_head_hood', pauldron: 'part_male_ranger_acc_pauldron' } },
  female: { head: 'head_female', brows: 'hair_eyebrows_female',
    peasant: { body: 'part_female_peasant_body', legs: 'part_female_peasant_legs', arms: 'part_female_peasant_arms', feet: 'part_female_peasant_feet' },
    ranger: { body: 'part_female_ranger_body', legs: 'part_female_ranger_legs', arms: 'part_female_ranger_arms', feet: 'part_female_ranger_feet', hood: 'part_female_ranger_head_hood', pauldron: 'part_female_ranger_acc_pauldrons' } },
};
const SKIN_RX = /^MI_(Superhero|Regular)_(Male|Female)/, HAIR_RX = /^MI_Hair/;
// the heads come with a light skin texture beside the tan one: fair faces start from it, so cheeks, lips and veins keep their own colour instead of tan pushed up
const LIGHT_SKIN = { MI_Superhero_Male: 'textures/T_Superhero_Male_Light.webp', MI_Superhero_Female: 'textures/T_Superhero_Female_Light.webp' }, LIGHT_BELOW = 0.4;
const SLOTS = ['body', 'legs', 'arms', 'feet'];

function rng(seed) { let a = (Math.floor(Number(seed) * 9973) ^ 0x9e3779b9) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

/** The skin albedo (linear THREE.Color) at t (0 very fair .. 1 very deep), blended between SKIN_TONES in linear light. */
export function skinColor(t) {
  const x = Math.min(1, Math.max(0, Number(t) || 0)) * (SKIN_TONES.length - 1), i = Math.min(SKIN_TONES.length - 2, Math.floor(x));
  return new THREE.Color(SKIN_TONES[i]).lerp(new THREE.Color(SKIN_TONES[i + 1]), x - i);
}

/** Resolves a spec into a full look: every field the spec leaves out comes from its seed (the same seed always gives the same person). */
function resolveLook(spec = {}) {
  const r = rng(spec.seed ?? Math.random() * 1e6);
  const sex = spec.sex === 'female' || spec.sex === 'male' ? spec.sex : (r() < 0.5 ? 'male' : 'female');
  const base = typeof spec.outfit === 'string' && PARTS[sex][spec.outfit] ? spec.outfit : (r() < 0.55 ? 'peasant' : 'ranger');
  const mix = typeof spec.outfit === 'object' && spec.outfit ? spec.outfit : null;
  const outfit = Object.fromEntries(SLOTS.map((s) => [s, mix?.[s] && PARTS[sex][mix[s]] ? mix[s] : (mix ? base : (r() < 0.12 ? (base === 'peasant' ? 'ranger' : 'peasant') : base))]));
  const ranger = outfit.body === 'ranger';
  const hood = ranger && (spec.hood ?? r() < 0.35), pauldron = ranger && (spec.pauldron ?? r() < 0.5);
  const hairList = HAIR[sex].filter((h) => !(hood && h === 'buns'));
  if (spec.hair && spec.hair !== 'none' && !HAIR[sex].includes(spec.hair)) console.warn(`people.js: hair '${spec.hair}' is not made for the ${sex} head (${sex} hair: ${HAIR[sex].join(', ')}); a fitting one is used`);
  const hair = spec.hair && (spec.hair === 'none' || HAIR[sex].includes(spec.hair)) ? spec.hair : pick(r, hairList);
  const skin = spec.skin ?? r();
  // darker skin goes with darker hair more often, as in people; any colour can be asked for
  const natural = skin > 0.55 ? ['black', 'black', 'espresso', 'espresso', 'brown'] : ['black', 'espresso', 'brown', 'brown', 'chestnut', 'auburn', 'honey', 'blonde', 'ash'];
  const hairColor = spec.hairColor ?? (r() < 0.08 ? pick(r, ['grey', 'white']) : pick(r, natural));
  const beard = sex === 'male' && (spec.beard ?? r() < 0.4);
  const height = spec.height ?? (sex === 'male' ? 1.70 + r() * 0.18 : 1.58 + r() * 0.16);
  const build = Math.min(1.12, Math.max(0.88, spec.build ?? 0.93 + r() * 0.14));
  return { seed: spec.seed, sex, outfit, hood, pauldron, hair, hairColor, beard, skin: Math.min(1, Math.max(0, skin)), height, build, colors: spec.colors || null };
}

// which colour of `colors` a part takes: the body and arms carry the top, legs the bottom, feet the shoes, the hood its own
const slotOf = (name) => (/_(body|arms)$/.test(name) ? 'top' : /_legs$/.test(name) ? 'bottom' : /_feet/.test(name) ? 'feet' : /_hood$/.test(name) ? 'hood' : /_acc_/.test(name) ? 'armour' : null);
function partsOf(look) {
  const P = PARTS[look.sex], list = SLOTS.map((s) => P[look.outfit[s]][s]);
  if (look.hood) list.push(P.ranger.hood);
  if (look.pauldron) list.push(P.ranger.pauldron);
  if (look.hair !== 'none') list.push(`hair_hair_${look.hair}`);
  list.push(P.brows);
  if (look.beard && P.beard) list.push(P.beard);
  return list;
}

// the median colour of a texture (linear), read once per image from a 64 px copy: a tint is then "make this texture's median that colour". For skin only
// skin-coloured pixels count (warm hue, some saturation): a head atlas also holds scalp, lips and the inside of the mouth, a hand atlas nails, and those
// moved the two medians apart, so a face and its hands came out different shades of the same tone (2026-12-08 faces shot)
const MEDIANS = new Map();
const isSkin = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx < 40 || mx === mn || mx !== r) return false; const h = 60 * ((g - b) / (mx - mn)); return h >= 5 && h <= 50 && (mx - mn) / mx > 0.12; };
function medianOf(tex, skin = false) {
  const img = tex?.image; if (!img) return null;
  const key = img; let byKind = MEDIANS.get(key); if (!byKind) MEDIANS.set(key, byKind = {});
  if (skin in byKind) return byKind[skin];
  let out = null;
  try {
    const N = 64, cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(N, N) : Object.assign(document.createElement('canvas'), { width: N, height: N });
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data, ch = [[], [], []];
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128 || d[i] + d[i + 1] + d[i + 2] < 24 || (skin && !isSkin(d[i], d[i + 1], d[i + 2]))) continue; for (let c = 0; c < 3; c++) ch[c].push(d[i + c]); }
    if (skin && ch[0].length < (N * N) / 50) { byKind[skin] = medianOf(tex, false); return byKind[skin]; }   // too little warm skin to read: the whole texture
    if (ch[0].length) { const med = (a) => a.sort((x, y) => x - y)[a.length >> 1] / 255; out = new THREE.Color().setRGB(med(ch[0]), med(ch[1]), med(ch[2]), THREE.SRGBColorSpace); }
  } catch (_) { out = null; }
  byKind[skin] = out; return out;
}
/**
 * Skin of any tone from one texture: the colour comes from `target` (linear) and the texture gives its light and dark detail (pores, freckles, shading) and
 * a capped share of its own hue changes (redder lips and cheeks). A per-channel multiply could not do this: taking the tan texture to fair skin multiplied
 * blue by 4.4, and the texture's small blue variations came out as chalky blue-white patches (2026-12-08 faces shot, colour 2.0 / 2.9 / 4.4).
 */
const SKIN_FRAG = `#ifdef USE_MAP
	vec4 skinTex = texture2D( map, vMapUv );
	float skinL = dot( skinTex.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ), skinML = max( dot( uSkinMedian, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-4 );
	vec3 skinHue = clamp( ( skinTex.rgb / max( skinL, 1e-4 ) ) / ( uSkinMedian / skinML ), 0.7, 1.45 );
	vec3 skinDyed = uSkinTarget * min( skinL / skinML, 2.2 ) * mix( vec3( 1.0 ), skinHue, 0.55 );
	float skinW = mix( 1.0, smoothstep( 0.06, 0.3, skinL ), uSkinMask );   // cloth: the lighter fabric takes the dye, dark leather and buckles stay
	diffuseColor.rgb *= mix( skinTex.rgb, skinDyed, skinW );
	diffuseColor.a *= skinTex.a;
#endif`;
function skinTo(mat, target, cloth = false) {
  const med = medianOf(mat.map, !cloth);
  if (!med) { mat.color.copy(target); return mat; }
  mat.color.set(1, 1, 1);
  const uT = { value: target.clone() }, uM = { value: med.clone() }, uK = { value: cloth ? 1 : 0 };
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = function (shader, r) {
    if (typeof prev === 'function') prev.call(this, shader, r);
    shader.uniforms.uSkinTarget = uT; shader.uniforms.uSkinMedian = uM; shader.uniforms.uSkinMask = uK;
    if (!shader.fragmentShader.includes('uSkinTarget')) shader.fragmentShader = `uniform vec3 uSkinTarget;\nuniform vec3 uSkinMedian;\nuniform float uSkinMask;\n${shader.fragmentShader.replace('#include <map_fragment>', SKIN_FRAG)}`;
  };
  mat.customProgramCacheKey = () => `${prevKey ? prevKey.call(mat) : ''}|lens-people-skin`;
  mat.userData.skin = { target: uT.value, median: uM.value };
  mat.needsUpdate = true;
  return mat;
}
/** Sets material.color so the median of its map lands on `target` (linear), keeping every detail of the texture (strands, shading): for hair, which is grey. */
function tintTo(mat, target, skin = false) {
  const m = medianOf(mat.map, skin);
  if (!m) { mat.color.copy(target); return mat; }
  mat.color.setRGB(target.r / Math.max(m.r, 1e-3), target.g / Math.max(m.g, 1e-3), target.b / Math.max(m.b, 1e-3));
  return mat;
}

const nearly = (a, b) => a.elements.every((v, i) => Math.abs(v - b.elements[i]) < 1e-4);
// a part's geometry with its skin indices pointing into the head's bone order; made once per geometry and head order (the same for every person of a sex)
const REMAPPED = new WeakMap();
function remapped(geo, map, key) {
  let byKey = REMAPPED.get(geo); if (!byKey) REMAPPED.set(geo, byKey = {});
  const k = key + ':' + map.join(','); if (byKey[k]) return byKey[k];
  const g = geo.clone(), si = g.attributes.skinIndex, a = si.array;
  for (let i = 0; i < a.length; i++) a[i] = map[a[i]] ?? 0;
  si.needsUpdate = true; byKey[k] = g; return g;
}

export function createPeople(opts = {}) {
  const base = (opts.base || localAsset('../assets/people/')).replace(/\/?$/, '/');
  const loader = opts.loader || new GLTFLoader();
  const files = new Map(), canon = new Map(), variants = new Map(), live = [];
  const file = (n) => { if (!files.has(n)) files.set(n, loader.loadAsync(base + n + (n === 'clips' ? '.glb' : '.gltf'))); return files.get(n); };
  const lightMaps = new Map();
  const lightMap = (name) => { if (!lightMaps.has(name)) lightMaps.set(name, new THREE.TextureLoader().loadAsync(base + LIGHT_SKIN[name]).then((t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t; }, () => null)); return lightMaps.get(name); };
  const lightReady = new Map();   // name -> loaded texture (or null), filled before dress() runs
  const wanted = new Set([...LOCO, ...ACTIVITIES, ...(opts.clips || [])]);
  let clipSet = null;
  const clips = () => clipSet || (clipSet = file('clips').then((g) => g.animations.filter((c) => wanted.has(c.name))));
  // one material per name across every part and person (each part file carries its own copy), and one per skin tone / hair colour on top
  // shared only when truly the same: one name can carry other maps or flags in another file (a material reading vertex colours on a mesh without them is black)
  const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'];
  const keyOf = (m) => [m.name, m.type, m.vertexColors, m.transparent, m.alphaTest, m.side, m.color?.getHexString(), m.roughness, m.metalness,
    ...MAPS.map((k) => (m[k] ? `${m[k].name || m[k].source?.data?.src || m[k].uuid}:${m[k].channel}` : '-'))].join('|');
  const shared = (m) => { const k = keyOf(m); if (!canon.has(k)) { canon.set(k, m); m.userData.peopleKey = k; } return canon.get(k); };
  const variant = (m, key, make) => { const k = `${m.userData.peopleKey}|${key}`; if (!variants.has(k)) { const v = make(m.clone()); v.name = m.name; variants.set(k, v); if (opts.sky?.setupMaterial) opts.sky.setupMaterial(v); } return variants.get(k); };
  function dress(mat, look, slot = null) {
    const m = shared(mat);
    const dye = slot && look.colors?.[slot];
    if (dye && !SKIN_RX.test(m.name) && !HAIR_RX.test(m.name)) return variant(m, `dye${slot}${dye}`, (v) => skinTo(v, new THREE.Color(dye), true));
    if (SKIN_RX.test(m.name)) return variant(m, `skin${look.skin.toFixed(2)}`, (v) => {
      const light = look.skin < LIGHT_BELOW ? lightReady.get(m.name) : null;
      if (light && v.map) { const t = light.clone(); t.wrapS = v.map.wrapS; t.wrapT = v.map.wrapT; t.channel = v.map.channel; t.anisotropy = v.map.anisotropy; t.needsUpdate = true; v.map = t; }
      return skinTo(v, skinColor(look.skin));
    });
    if (HAIR_RX.test(m.name)) { const c = HAIR_COLORS[look.hairColor] || look.hairColor; return variant(m, `hair${c}`, (v) => tintTo(v, new THREE.Color(c))); }
    if (opts.sky?.setupMaterial && !m.userData.skySet) { opts.sky.setupMaterial(m); m.userData.skySet = true; }
    return m;
  }

  async function spawn(spec = {}) {
    const look = resolveLook(spec), P = PARTS[look.sex];
    const lightName = look.sex === 'male' ? 'MI_Superhero_Male' : 'MI_Superhero_Female';
    const [head, parts, anims, light] = await Promise.all([file(P.head), Promise.all(partsOf(look).map(file)), clips(), look.skin < LIGHT_BELOW ? lightMap(lightName) : null]);
    if (light) lightReady.set(lightName, light);
    const root = cloneSkinned(head.scene), bones = {}, byName = {};
    root.traverse((o) => { if (o.isBone) bones[o.name] = o; if (o.name) byName[o.name] ||= o; });
    const headMeshes = []; root.traverse((o) => { if (o.isSkinnedMesh) headMeshes.push(o); });
    // one skeleton per bind pose, not per part: a Skeleton per part over the same bones made each person compute and upload its bone matrices ~12 times
    // a frame (12 people: 179 GPU textures, 2026-12-08). Parts whose bind pose matches share one Skeleton in the head's bone order (skin indices remapped
    // once per geometry); a part rigged in another rest pose (the male outfits' thumbs differ from the male head's by 35 cm) gets the next one: 1-3 a person.
    const main = headMeshes.reduce((a, m) => (m.skeleton.bones.length > (a?.skeleton.bones.length || 0) ? m : a), null);
    const order = new Map(main.skeleton.bones.map((b, i) => [b.name, i])), headBones = main.skeleton.bones;
    const pool = [main.skeleton];
    const join = (m, src) => {
      const map = src.bones.map((b) => order.get(b.name));
      if (map.some((i) => i === undefined)) return false;
      const fits = (sk) => src.boneInverses.every((inv, i) => nearly(inv, sk.boneInverses[map[i]]));
      let sk = pool.find(fits);
      if (!sk) { const inv = headBones.map((_, i) => main.skeleton.boneInverses[i].clone()); src.boneInverses.forEach((m4, i) => inv[map[i]].copy(m4)); sk = new THREE.Skeleton(headBones, inv); pool.push(sk); }
      m.geometry = remapped(m.geometry, map, look.sex); m.bind(sk, m.bindMatrix); return true;
    };
    for (const m of headMeshes) if (m !== main) join(m, m.skeleton);
    const names = partsOf(look);
    for (const [pi, g] of parts.entries()) {
      const slot = slotOf(names[pi]);
      const meshes = []; g.scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
      for (const m of meshes) {
        const mapped = m.skeleton.bones.map((b) => bones[b.name]);
        if (mapped.some((b) => !b)) continue;   // a part on another skeleton: left out rather than bent
        const c = m.clone(); if (!join(c, m.skeleton)) c.bind(new THREE.Skeleton(mapped, m.skeleton.boneInverses), m.bindMatrix); c.userData.slot = slot;
        (byName[m.parent?.name] || root).add(c);
      }
    }
    root.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((x) => dress(x, look, o.userData.slot)) : dress(o.material, look, o.userData.slot); });
    // model.js scales the whole box to `height`; a person's height is to the crown of the head, not the top of a hood or a bun
    root.updateMatrixWorld(true);
    const all = new THREE.Box3().setFromObject(root), crown = new THREE.Box3(); for (const m of headMeshes) crown.expandByObject(m);
    const full = all.max.y - all.min.y, toCrown = crown.max.y - all.min.y;
    const body = fromGLTF({ scene: root, animations: anims }, { ...opts, ...spec, scene: spec.scene || opts.scene, heightAt: spec.heightAt || opts.heightAt,
      height: look.height * (toCrown > 0 ? full / toCrown : 1), plan: 'biped', clips: { ...STATE_CLIPS, ...(spec.clips || {}) } });
    // the build lives on an inner group: body.object's own scale is the game's (a tower-defence enemy scaled 1.3, a hero scaled 0.9) and must not erase it
    const shape = new THREE.Group(); shape.name = 'build'; shape.scale.set(look.build, 1, look.build); shape.add(...body.object.children); body.object.add(shape);
    body.look = look; body.radius = 0.26 * look.build * look.height / 1.75; body.solid = true;
    const W = spec.world !== undefined ? spec.world : opts.world, pos = body.object.position;
    const thing = W?.add ? { get x() { return pos.x; }, get z() { return pos.z; }, get y() { return pos.y; }, radius: body.radius, height: look.height, get active() { return body.solid !== false && !body.dead; } } : null;
    const handle = thing ? W.add(thing, { body: true, tag: 'person' }) : null;
    const moveOpts = { self: thing, step: 0.35 };
    body.move = (dx, dz) => {
      if (!W?.move) { pos.x += dx; pos.z += dz; return { blocked: false }; }
      const x0 = pos.x, z0 = pos.z; W.move(pos, dx, dz, body.radius, look.height, moveOpts);
      const want = Math.hypot(dx, dz), got = Math.hypot(pos.x - x0, pos.z - z0);
      return { blocked: want > 1e-6 && got < want * 0.5 };
    };
    const dispose = body.dispose; body.dispose = () => { if (handle != null) W.remove(handle); const i = live.indexOf(body); if (i >= 0) live.splice(i, 1); dispose?.(); };
    live.push(body);
    return body;
  }

  return {
    spawn, people: live, look: (s) => resolveLook(typeof s === 'object' ? s : { seed: s }),
    preload: (spec) => Promise.all([clips(), ...(spec ? [file(PARTS[resolveLook(spec).sex].head), ...partsOf(resolveLook(spec)).map(file)] : [file('head_male'), file('head_female')])]),
    get clipNames() { return clips().then((c) => c.map((x) => x.name)); },
    dispose() { for (const p of [...live]) p.dispose(); for (const m of variants.values()) m.dispose(); variants.clear(); },
  };
}

// ---- createPerson: a person at once, like createFigure; the body arrives in the same group a moment later ------------------------------------------
let SHARED = null;
const sharedPeople = () => SHARED || (SHARED = createPeople({}));
const toPos = (p, out) => { if (!p) return out; if (Array.isArray(p)) return p.length === 2 ? out.set(p[0], 0, p[1]) : out.set(p[0], p[1] ?? 0, p[2] ?? 0); return out.set(p.x ?? 0, p.y ?? 0, p.z ?? 0); };
/**
 * createPerson(spec) -> Person now (sync). spec: everything spawn takes plus scene, position, heading, heightAt, world, people (a createPeople result to share;
 * default one per page), holding (an Object3D for the right hand), fallback (() => body: what to show if the parts cannot load; createFigure passes its own).
 * The Person has the model.js body interface from the first frame: object (move and turn it), update, play, stop, gesture, react, die, revive, look, mouth,
 * hand(side) and head() (anchors: what you attach now moves onto the real hand / head when the body arrives), move(dx, dz); bones, mesh, animator, clips are
 * filled when it arrives. ready -> Promise<Person>. A person that cannot load says so in the console (an error a gate sees) and shows the fallback.
 */
export function createPerson(spec = {}) {
  const people = spec.people || sharedPeople(), look = people.look(spec);
  const object = new THREE.Group(); object.name = 'person';
  toPos(spec.position, object.position); object.rotation.y = spec.heading || 0;
  const heightAt = spec.heightAt || null, snap = spec.snap !== false;
  if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
  if (spec.scene) spec.scene.add(object);
  const H = look.height, anchors = { left: new THREE.Group(), right: new THREE.Group(), head: new THREE.Group() };
  anchors.left.position.set(0.24, H * 0.47, 0.02); anchors.right.position.set(-0.24, H * 0.47, 0.02); anchors.head.position.set(0, H * 0.93, 0);
  for (const a of Object.values(anchors)) object.add(a);
  if (spec.holding) anchors.right.add(spec.holding);
  let body = null, gait = spec.gait || 'normal';
  const pending = [];   // calls that need the body, played in order when it arrives
  const later = (fn) => { if (body) return fn(body); pending.push(fn); return 0; };
  // code that reads the skeleton or meshes before the parts arrive gets nothing; say so once, with the fix (await person.ready), not a TypeError later
  let told = false; const early = (what) => { if (!body && !told) { told = true; console.warn(`lens-graphics people.js: ${what} read before the person's parts arrived; await person.ready (or figure.ready) first`); } };
  const person = {
    object, look, kind: 'person', height: H, gaitName: gait,
    get loaded() { return !!body; }, get body() { return body; },
    get bones() { early('bones'); return body ? body.bones : {}; }, get mesh() { early('mesh'); return body?.mesh; }, get meshes() { return body?.meshes || []; }, get skeleton() { early('skeleton'); return body?.skeleton; },
    get animator() { return body?.animator; }, get mixer() { return body?.mixer; }, get clips() { return body?.clips || []; }, get actions() { return body?.actions || {}; },
    get state() { return body ? body.state : 'idle'; }, get dead() { return body ? body.dead : false; }, get emote() { return body?.emote ?? null; },
    get gait() { return body ? body.gait : gait; }, set gait(g) { gait = g; if (body) body.gait = g; },
    get radius() { return body?.radius ?? 0.26 * look.build * H / 1.75; },
    get solid() { return body ? body.solid : true; }, set solid(v) { later((b) => { b.solid = v; }); },
    update(dt, o) { if (body) return body.update(dt, o); if (heightAt && snap) object.position.y = groundedY(object, heightAt); return undefined; },
    setState: (n, o) => later((b) => b.setState?.(n, o)),
    play: (n, o) => later((b) => b.play(n, o)), stop: (o) => later((b) => b.stop?.(o)),
    gesture: (n, o) => later((b) => (b.animator?.gesture ? b.animator.gesture(n, o) : b.play(n, o))),
    react: (k, d, s) => later((b) => b.react(k, d, s)), die: (d) => later((b) => b.die(d)), revive: () => later((b) => b.revive()),
    look: (p) => later((b) => b.look(p)), mouth: (v) => (body ? body.mouth(v) : 0), blink: () => (body ? body.blink() : 0),
    expression: (n, w) => (body?.expression ? body.expression(n, w) : 0), viseme: (n, h) => (body?.viseme ? body.viseme(n, h) : 0),
    move: (dx, dz) => (body ? body.move(dx, dz) : (object.position.x += dx, object.position.z += dz, { blocked: false })),
    hand: (s = 'right') => anchors[s === 'left' || s === 'L' ? 'left' : 'right'], head: () => (body ? body.head() : anchors.head),
    dispose() { disposed = true; if (body) body.dispose(); object.removeFromParent(); },
  };
  let disposed = false;
  const settle = (b) => {
    body = b; if (gait !== 'normal') b.gait = gait;
    for (const side of ['left', 'right']) { const a = anchors[side], h = b.hand(side); if (h && h !== b.object) { h.add(a); a.position.set(0, 0, 0); a.quaternion.identity(); a.scale.setScalar(1); } }
    const hb = b.head(); if (hb && hb !== b.object) { hb.add(anchors.head); anchors.head.position.set(0, 0, 0); }
    for (const fn of pending.splice(0)) fn(b);
    return person;
  };
  const sp = { ...spec, object, scene: null, position: undefined, heading: undefined, holding: undefined };
  person.ready = people.spawn(sp).then((b) => (disposed ? (b.dispose(), person) : settle(b)), (err) => {
    console.error(`lens-graphics people.js: the people parts did not load (${err && err.message ? err.message : err}). Copy assets/people/ beside the game (the app does this for every page that imports people.js).`);
    if (typeof spec.fallback !== 'function' || disposed) return person;
    // the fallback body moves with this group: it stands beside it in the scene and follows it each update
    const f = spec.fallback(); const fo = f.object; (object.parent || spec.scene)?.add(fo);
    const fUpdate = f.update.bind(f);
    f.update = (dt, o) => { fo.position.copy(object.position); fo.rotation.copy(object.rotation); return fUpdate(dt, o); };
    f.move = (dx, dz) => (object.position.x += dx, object.position.z += dz, { blocked: false }); f.head = f.head || (() => fo);
    const fDispose = f.dispose?.bind(f); f.dispose = () => { fo.removeFromParent(); fDispose?.(); };
    return settle(f);
  });
  return person;
}

export const __debug = { resolveLook, partsOf, PARTS, LOCO, STATE_CLIPS, SLOTS, LIGHT_SKIN, LIGHT_BELOW, SKIN_RX, HAIR_RX };
