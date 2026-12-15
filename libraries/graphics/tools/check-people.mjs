// No-browser check of people.js and its parts (assets/people/): every look it can make points at files that exist, parts that bind to the head's skeleton,
// materials its tints find, and clips clips.glb has; looks are the same for the same seed and spread over sexes, outfits, skin and height.
//   THREE_DIR=/path/to/node_modules/three node tools/check-people.mjs          (SRC=<folder> runs it against another copy of src/, ASSETS=<folder> another people folder)
// Why: spawn() leaves out a part whose bones the head lacks and a tint finds its material by name, so a wrong file name, a part on another skeleton or a
// renamed material would quietly give a person without boots or with grey hair. This makes each of those a red line.
import { registerHooks } from 'node:module'; import { pathToFileURL, fileURLToPath } from 'node:url'; import path from 'node:path'; import fs from 'node:fs';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const here = path.dirname(fileURLToPath(import.meta.url));
const src = process.env.SRC ? pathToFileURL(path.resolve(process.env.SRC) + '/').href : new URL('../src/', import.meta.url).href;
const assets = path.resolve(process.env.ASSETS || path.join(here, '..', 'assets', 'people'));
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };

const P = await import(new URL('people.js', src));
const { resolveLook, partsOf, PARTS, LOCO, STATE_CLIPS } = P.__debug;

// the files: each .gltf, its .bin, its textures, its skeleton and material names
const gltfCache = new Map();
const gltf = (name) => {
  if (gltfCache.has(name)) return gltfCache.get(name);
  let doc = null; try { doc = JSON.parse(fs.readFileSync(path.join(assets, name + '.gltf'), 'utf8')); } catch (_) { doc = null; }
  gltfCache.set(name, doc); return doc;
};
const joints = (doc) => new Set((doc?.skins || []).flatMap((s) => s.joints.map((j) => doc.nodes[j].name)));
const materials = (doc) => (doc?.materials || []).map((m) => m.name);
const named = new Set([...Object.values(PARTS).flatMap((S) => [S.head, S.brows, S.beard, ...['peasant', 'ranger'].flatMap((o) => Object.values(S[o]))]),
  ...[...P.HAIR.male, ...P.HAIR.female].filter((h) => h !== 'none').map((h) => `hair_hair_${h}`)].filter(Boolean));
const missingFiles = [], badTex = [];
for (const name of named) {
  const doc = gltf(name);
  if (!doc) { missingFiles.push(`${name}.gltf`); continue; }
  for (const b of doc.buffers || []) if (b.uri && !fs.existsSync(path.join(assets, b.uri))) missingFiles.push(b.uri);
  for (const im of doc.images || []) if (im.uri && !fs.existsSync(path.join(assets, decodeURIComponent(im.uri)))) missingFiles.push(im.uri);
  for (const [i, t] of (doc.textures || []).entries()) { const s = t.source ?? Object.values(t.extensions || {}).find((e) => e && e.source !== undefined)?.source; if (s === undefined || !doc.images?.[s]) badTex.push(`${name} texture ${i}`); }
}
ok(named.size >= 30 && !missingFiles.length, `every part people.js names is in ${path.relative(process.cwd(), assets) || assets} with its .bin and textures (${named.size} parts)${missingFiles.length ? ': missing ' + missingFiles.slice(0, 6).join(', ') : ''}`);
ok(!badTex.length, `no part has a texture without an image (three.js cannot load such a file)${badTex.length ? ': ' + badTex.slice(0, 4).join(', ') : ''}`);

const lightNo = Object.values(P.__debug.LIGHT_SKIN).filter((f) => !fs.existsSync(path.join(assets, f)));
ok(!lightNo.length, `the light skin textures fair faces start from are there${lightNo.length ? ': missing ' + lightNo.join(', ') : ''}`);
// binding: spawn() drops a part with a bone the head does not have
for (const sex of ['male', 'female']) {
  const head = joints(gltf(PARTS[sex].head));
  const lost = [...named].filter((nm) => nm !== PARTS[sex].head && (nm.includes(`_${sex}_`) || nm.startsWith('hair_')) && gltf(nm)).map((nm) => [nm, [...joints(gltf(nm))].filter((j) => !head.has(j))]).filter(([, m]) => m.length);
  ok(head.size >= 60 && !lost.length, `every ${sex} part and every hair piece binds to the ${sex} head's ${head.size} bones${lost.length ? ': ' + lost.slice(0, 3).map(([nm, m]) => `${nm} lacks ${m.slice(0, 3).join(' ')}`).join('; ') : ''}`);
}
// fit: a hair piece is shaped for one head. Its inverse bind matrices for the bones it rides (Head, neck_01) must be the head's, or it sits off the skull
// (2026-12-08: male-fitted hair listed for women sat 17.6 cm off at the neck). Read from the files, not trusted from the lists.
const ibm = (name) => {
  const d = gltf(name), sk = d?.skins?.[0]; if (!sk) return {};
  const acc = d.accessors[sk.inverseBindMatrices], bv = d.bufferViews[acc.bufferView], raw = fs.readFileSync(path.join(assets, d.buffers[bv.buffer].uri));
  const f = new Float32Array(raw.buffer.slice(raw.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0), raw.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0) + 64 * acc.count));
  return Object.fromEntries(sk.joints.map((j, i) => [d.nodes[j].name, f.subarray(16 * i, 16 * i + 16)]));
};
const off = (a, b, bonesList) => Math.max(0, ...bonesList.filter((k) => a[k] && b[k]).map((k) => Math.max(...a[k].map((v, i) => Math.abs(v - b[k][i])))));
for (const sex of ['male', 'female']) {
  const head = ibm(PARTS[sex].head), pieces = [...P.HAIR[sex].filter((h) => h !== 'none').map((h) => `hair_hair_${h}`), PARTS[sex].brows, PARTS[sex].beard].filter(Boolean);
  const misfit = pieces.map((nm) => [nm, off(ibm(nm), head, ['Head', 'neck_01'])]).filter(([, d]) => d > 1e-3);
  ok(!misfit.length, `every hair, brow and beard piece offered to ${sex} people is fitted to the ${sex} head${misfit.length ? ': ' + misfit.map(([nm, d]) => `${nm} ${(d * 100).toFixed(1)} cm off`).join(', ') : ''}`);
}
// tints find their materials by name
const skinRx = /^MI_(Superhero|Regular)_(Male|Female)/, hairRx = /^MI_Hair/;
ok(['male', 'female'].every((s) => materials(gltf(PARTS[s].head)).some((m) => skinRx.test(m))), 'each head has a skin material the skin tone finds');
const hairNoTint = [...named].filter((nm) => nm.startsWith('hair_') && gltf(nm) && !materials(gltf(nm)).some((m) => hairRx.test(m)));
ok(!hairNoTint.length, `every hair, brow and beard piece has a hair material the colour finds${hairNoTint.length ? ': ' + hairNoTint.join(', ') : ''}`);
const armsSkin = Object.values(PARTS).flatMap((S) => ['peasant', 'ranger'].map((o) => S[o].arms)).filter((nm) => materials(gltf(nm)).some((m) => /Regular|Superhero/.test(m) && !skinRx.test(m)));
ok(!armsSkin.length, `skin on the outfit parts (hands) is named so the skin tone finds it too${armsSkin.length ? ': ' + armsSkin.join(', ') : ''}`);

// clips: every name people.js asks for is in clips.glb
const glb = fs.readFileSync(path.join(assets, 'clips.glb'));
const clipNames = new Set((JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()).animations || []).map((a) => a.name));
const asked = [...new Set([...LOCO, ...P.ACTIVITIES, ...Object.values(STATE_CLIPS)])];
const noClip = asked.filter((c) => !clipNames.has(c));
ok(clipNames.size >= 80 && !noClip.length, `clips.glb has every clip people.js asks for (${asked.length} of ${clipNames.size})${noClip.length ? ': missing ' + noClip.join(', ') : ''}`);

// looks: same seed, same person; seeds spread; a spec wins over the seed; every look's parts exist
const same = JSON.stringify(resolveLook({ seed: 7 })) === JSON.stringify(resolveLook({ seed: 7 })) && JSON.stringify(resolveLook({ seed: 7 })) !== JSON.stringify(resolveLook({ seed: 8 }));
ok(same, 'the same seed gives the same person, another seed another');
const looks = Array.from({ length: 600 }, (_, i) => resolveLook({ seed: i + 1 }));
const count = (f) => looks.filter(f).length;
const unbuilt = looks.map((l) => partsOf(l).filter((p) => !gltf(p))).filter((m) => m.length);
ok(!unbuilt.length, `600 seeded looks: every part each one needs exists${unbuilt.length ? ': ' + unbuilt[0].join(', ') : ''}`);
ok(count((l) => l.sex === 'female') > 200 && count((l) => l.sex === 'male') > 200, `both sexes (${count((l) => l.sex === 'male')} men, ${count((l) => l.sex === 'female')} women)`);
ok(count((l) => l.outfit.body === 'ranger') > 100 && count((l) => l.outfit.body === 'peasant') > 100 && count((l) => new Set(Object.values(l.outfit)).size > 1) > 30, 'both outfits, and some mixed ones');
const skins = looks.map((l) => l.skin), hs = looks.map((l) => l.height);
ok(Math.min(...skins) < 0.05 && Math.max(...skins) > 0.95 && [0, 0.25, 0.5, 0.75].every((a) => skins.some((s) => s >= a && s < a + 0.25)), 'skin tones cover the whole range');
ok(looks.every((l) => (l.sex === 'male' ? l.height >= 1.69 && l.height <= 1.89 : l.height >= 1.57 && l.height <= 1.75)) && Math.max(...hs) - Math.min(...hs) > 0.25, `heights vary inside each sex's range (${Math.min(...hs).toFixed(2)}-${Math.max(...hs).toFixed(2)} m)`);
ok(looks.every((l) => !(l.hood && l.hair === 'buns')) && looks.every((l) => l.sex === 'male' || !l.beard) && looks.every((l) => (l.hood || l.pauldron) ? l.outfit.body === 'ranger' : true), 'no buns under a hood, no beard on a woman, hood and pauldron only with the ranger body');
const spec = resolveLook({ seed: 3, sex: 'female', outfit: { body: 'ranger', legs: 'peasant' }, hair: 'buns', hairColor: '#ff0000', skin: 0.9, height: 1.61, build: 1.05, hood: false });
ok(spec.sex === 'female' && spec.outfit.body === 'ranger' && spec.outfit.legs === 'peasant' && spec.hair === 'buns' && spec.hairColor === '#ff0000' && spec.skin === 0.9 && spec.height === 1.61 && spec.build === 1.05 && !spec.hood, 'every field given in the spec wins over the seed');
// skin ramp: from fair to deep, getting darker all the way
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const ramp = Array.from({ length: 21 }, (_, i) => lum(P.skinColor(i / 20)));
ok(ramp.every((v, i) => i === 0 || v < ramp[i - 1]) && ramp[0] / ramp[20] > 8, `skinColor gets darker all the way from 0 to 1 (light ${ramp[0].toFixed(3)} to deep ${ramp[20].toFixed(3)} linear)`);

// model.js builds a person into the group createPerson already placed (on a hill, turned, scaled): the body must stand in that group, not be shifted by where it stood
{
  const THREE = await import('three'), { fromGLTF } = await import(new URL('model.js', src));
  const mk = () => {
    const B = (n, x, y, z, par) => { const b = new THREE.Bone(); b.name = n; b.position.set(x, y, z); par?.add(b); return b; };
    const hips = B('Hips', 0, 1, 0), spine = B('Spine', 0, 0.2, 0, hips), neck = B('Neck', 0, 0.35, 0, spine), head = B('Head', 0, 0.1, 0, neck);
    const arm = (s, n) => { const u = B(n + 'Arm', s * 0.2, 0.3, 0, spine), f = B(n + 'ForeArm', s * 0.28, 0, 0, u); B(n + 'Hand', s * 0.25, 0, 0, f); };
    const leg = (s, n) => { const u = B(n + 'UpLeg', s * 0.1, -0.05, 0, hips), l = B(n + 'Leg', 0, -0.45, 0, u); B(n + 'Foot', 0, -0.45, 0.05, l); };
    arm(1, 'Left'); arm(-1, 'Right'); leg(1, 'Left'); leg(-1, 'Right');
    const bones = []; hips.traverse((b) => bones.push(b));
    const g = new THREE.BoxGeometry(0.4, 1.8, 0.3, 1, 8, 1).translate(0, 0.9, 0), n = g.attributes.position.count;
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
    const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial()), root = new THREE.Group(); root.add(hips, m); m.bind(new THREE.Skeleton(bones)); return root;
  };
  const at = new THREE.Group(); at.position.set(3, 8.6, -2); at.rotation.y = 0.7; const world = new THREE.Scene(); world.add(at);
  fromGLTF({ scene: mk(), animations: [] }, { object: at, height: 1.8, snap: false });
  world.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(at, true);
  ok(Math.abs(box.min.y - 8.6) < 0.05 && Math.abs(box.max.y - 10.4) < 0.08 && at.parent === world && Math.abs(at.rotation.y - 0.7) < 1e-6,
    `a body built into a group standing at y 8.6 stands there (feet ${box.min.y.toFixed(2)}, crown ${box.max.y.toFixed(2)}), the group keeps its place and heading`);
}

// every adult human createFigure makes in a browser is a people.js person, its figure options carried over; children, creatures, robots and the rest stay figures
{
  const F = await import(new URL('figure.js', src)), R = F.__people;
  ok(!!R, 'figure.js routes humans to people.js (exports __people)');
  if (R) {
    const kinds = ['human', 'heavy', 'thin', 'muscular', 'teen', 'elder'], stay = ['child', 'creature', 'undead', 'drowned', 'robot', 'clockwork', 'quadruped'];
    ok(kinds.every((k) => R.toPeople({ kind: k }, true)) && !R.toPeople({ kind: 'human' }, false) && !R.toPeople({ kind: 'human', engine: 'figure' }, true) && !R.toPeople({ kind: 'human', style: 'chibi' }, true) && stay.every((k) => !R.toPeople({ kind: k }, true)),
      'adult kinds go to people.js in a browser; children, creatures, robots, Node and engine: "figure" stay figures');
    const sp = R.personSpec({ kind: 'human', build: 'female', seed: 9, hair: 'ponytail', colors: { skin: '#5b3a29', hair: '#aa2211', shirt: '#123456', trousers: '#222222', boots: '#111111' }, outfit: { preset: 'adventurer', held: 'torch' } }), lk = resolveLook(sp);
    ok(lk.sex === 'female' && lk.hair === 'buns' && lk.outfit.body === 'ranger' && sp.skin > 0.6 && sp.colors.top === '#123456' && sp.colors.bottom === '#222222' && sp.colors.feet === '#111111' && !!sp.holding && typeof sp.fallback === 'function',
      `figure options carry over (sex ${lk.sex}, hair ${lk.hair}, outfit ${lk.outfit.body}, skin ${sp.skin?.toFixed(2)}, dyes, held torch, fallback)`);
    const fair = R.personSpec({ colors: { skin: '#f0c8b0' } }).skin, deep = R.personSpec({ colors: { skin: '#3a2418' } }).skin;
    ok(fair < 0.25 && deep > 0.8 && R.personSpec({ kind: 'elder' }).hairColor === 'grey' && R.personSpec({ kind: 'heavy' }).build > 1, `skin colours map by lightness (fair ${fair.toFixed(2)}, deep ${deep.toFixed(2)}), elders grey, heavies broad`);
  }
}

console.log(`\ncheck-people: ${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
