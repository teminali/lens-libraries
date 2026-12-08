// No-browser check of the pack animals (animal-pack.js + assets/animals/): which species and breeds wear the pack body, that every file the table names
// exists with the clips, bones and coat materials the body uses, that the measured size and gait speeds are sane, and that the sculpted body still builds
// where the pack is not used (node, engine: 'procedural', breeds the pack has not got, donkey / alpaca / shiba fallbacks).
//   THREE_DIR=/path/to/node_modules/three node tools/check-animals-pack.mjs
// Why: the body finds clips, bones and materials by name and the router reads breed names from QUAD; a renamed clip, a missing file or a breed that
// drifted would give a frozen, untinted or invisible animal with no error. This makes each of those a red line.
import { registerHooks } from 'node:module'; import { pathToFileURL, fileURLToPath } from 'node:url'; import path from 'node:path'; import fs from 'node:fs';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const here = path.dirname(fileURLToPath(import.meta.url)), assets = path.join(here, '..', 'assets', 'animals');
const src = process.env.SRC ? pathToFileURL(path.resolve(process.env.SRC) + '/').href : new URL('../src/', import.meta.url).href;
const ANI = await import(src + 'animals.js'); const PK = await import(src + 'animal-pack.js').catch(() => ({ PACK: {}, __measure: null }));
const { GLTFLoader } = await import(pathToFileURL(path.join(dir, 'examples/jsm/loaders/GLTFLoader.js')).href);
let red = 0; const ok = (c, m) => { console.log(`${c ? 'ok ' : 'RED'} ${m}`); if (!c) red++; };
ok(Object.keys(PK.PACK).length > 0 && PK.__measure, 'animal-pack.js: the pack table and body exist');
const pf = (o, b = true) => ANI.__debug.packFor(o, b);
// routing
ok(typeof ANI.__debug.packFor === 'function', 'animals.js routes to a pack body (__debug.packFor)');
if (ANI.__debug.packFor) {
  ok(pf({ species: 'horse', breed: 'bay' }).file === 'horse' && pf({ species: 'horse', breed: 'grey' }).file === 'horse_white', 'horse bay -> horse, grey -> horse_white');
  ok(pf({ species: 'horse', breed: 'chestnut' }).tint === true && pf({ species: 'horse', breed: 'bay' }).tint === false, 'chestnut is the horse tinted, bay as modelled');
  ok(pf({ species: 'horse', breed: 'bay', colors: { base: '#222' } }).tint === true, 'colors asked for tint the pack body');
  ok(pf({ species: 'cow', breed: 'highland' }) === null && pf({ species: 'dog', breed: 'dalmatian' }) === null && pf({ species: 'dog', breed: 'shepherd' }) === null, 'breeds the pack has not got keep the sculpted body');
  ok(pf({ species: 'horse', breed: 'pinto' }).tint && pf({ species: 'cow', breed: 'holstein' }).tint, 'patched breeds (pinto, holstein) wear the pack, tinted with patches');
  ok(pf({ species: 'labrador' }) === null, 'an alias that names a breed (labrador) is not re-picked');
  ok(pf({ species: 'bull' }).file === 'bull' && pf({ species: 'stag' }).file === 'stag' && pf({ species: 'husky' }).file === 'husky' && pf({ species: 'shiba' }).file === 'shibainu', 'bull, stag, husky, shiba by their own word');
  ok(['donkey', 'alpaca', 'llama', 'fox', 'wolf'].every((s) => pf({ species: s })), 'donkey, alpaca (llama), fox, wolf wear the pack');
  ok([1, 2, 3, 4, 5, 6, 7, 8].every((seed) => pf({ species: 'horse', seed }) && pf({ species: 'cow', seed }) && pf({ species: 'dog', seed })), 'no breed asked: the seeded pick is one the pack has');
  ok(pf({ species: 'horse' }, false) === null && pf({ species: 'horse', engine: 'procedural' }) === null, 'node and engine: procedural keep the sculpted body');
  ok(pf({ species: 'cat' }) === null && pf({ species: 'zebra' }) === null, 'species outside the pack keep the sculpted body');
}
// the table against QUAD and the files
for (const sp in PK.PACK) for (const v in PK.PACK[sp]) {
  const f = PK.PACK[sp][v].replace('*', '');
  ok(fs.existsSync(path.join(assets, f + '.glb')), `${sp}${v ? '/' + v : ''} -> assets/animals/${f}.glb exists`);
  if (v) ok(ANI.animalVariants(sp).includes(v), `${sp} has a breed '${v}' (the table and QUAD agree)`);
}
// every file: clips, bones, coat materials; size and gait speeds measured
const NEED_CLIPS = [/^Idle$/, /^Walk$/, /^Gallop$/, /^Eating$/, /^Idle_2$/, /Head_?low/i, /^Death$/];
const NEED_BONES = ['Body', 'Torso', 'Torso2', 'Neck1', 'Neck2', 'Neck3', 'Head', 'FrontShoulderL', 'BackShoulderL', 'Tail1', ...['FrontUpperLeg', 'FrontLowerLeg', 'BackLeg', 'BackUpperLeg', 'BackLowerLeg'].flatMap((n) => [n + 'L', n + 'R'])];
for (const f of [...new Set(Object.values(PK.PACK).flatMap((r) => Object.values(r).map((x) => x.replace('*', '')))), 'bull']) {
  const buf = fs.readFileSync(path.join(assets, f + '.glb')); const g = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const clips = g.animations.map((c) => c.name), bones = new Set(), mats = new Set(); let helper = false;
  g.scene.traverse((o) => { if (o.isBone) bones.add(o.name); if (o.isMesh) { [].concat(o.material).forEach((m) => mats.add(m.name)); if (!o.isSkinnedMesh && !o.parent?.isBone && !/horn|antler/i.test(o.name)) helper = true; } });
  ok(NEED_CLIPS.every((re) => clips.some((c) => re.test(c))), `${f}: clips Idle Walk Gallop Eating Idle_2 HeadLow Death`);
  ok(NEED_BONES.every((b) => bones.has(b)), `${f}: the bones the body drives`);
  ok(mats.has('Main') && ![...mats].some((m) => /^Material(\.\d+)?$/.test(m)), `${f}: a Main coat material and no generic names (${[...mats].join(' ')})`);
  ok(!helper, `${f}: no helper meshes`);
  const m = PK.__measure(g), H = { horse: 1.6, horse_white: 1.6, cow: 1.4, bull: 1.4, deer: 1.15, stag: 1.2, wolf: 0.8, fox: 0.38, husky: 0.6, shibainu: 0.4, donkey: 1.2, alpaca: 0.95 }[f], s = H / m.withers;
  const walk = m.speed.Walk * s, gallop = m.speed.Gallop * s;
  ok(m.withers > 0 && walk > 0.35 * Math.sqrt(H) && walk < 3 * Math.sqrt(H) && gallop > walk * 2, `${f}: withers ${m.withers.toFixed(2)} model units; at ${H} m the walk clip runs ${walk.toFixed(2)} m/s, gallop ${gallop.toFixed(2)} m/s; clip lift ${Object.entries(m.lift).filter(([, l]) => l > m.withers * 0.01).map(([k, l]) => k + " " + (l * s).toFixed(2) + " m").join(", ") || "none"}`);
}
// one draw per animal: the merged body moves exactly as the parts did (same skinned vertex, posed mid-gallop), antlers too
{ const THREE = await import(pathToFileURL(path.join(dir, 'build/three.module.js')).href); const { clone } = await import(pathToFileURL(path.join(dir, 'examples/jsm/utils/SkeletonUtils.js')).href);
  for (const f of ['horse', 'stag', 'husky', 'cow']) {
    const buf = fs.readFileSync(path.join(assets, f + '.glb')); const g = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    const M = PK.__merge ? PK.__merge(g.scene) : null; if (!M) { ok(false, `${f}: animal-pack.js merges the parts (__merge)`); continue; }
    const parts = []; g.scene.traverse((o) => { if (o.isMesh) parts.push(o); });
    const names = new Set(parts.flatMap((o) => [].concat(o.material).map((m) => m.name)));
    const nv = parts.reduce((n, o) => n + o.geometry.attributes.position.count, 0);
    ok(M.geometry.attributes.position.count === nv && M.palette.length === names.size, `${f}: ${parts.length} parts -> 1 geometry (${nv} vertices, ${M.palette.length} palette entries)`);
    const host = parts.find((o) => o.isSkinnedMesh), merged = new THREE.SkinnedMesh(M.geometry, new THREE.MeshBasicMaterial());
    host.parent.add(merged); merged.position.copy(host.position); merged.quaternion.copy(host.quaternion); merged.scale.copy(host.scale); g.scene.updateMatrixWorld(true); merged.bind(host.skeleton, host.bindMatrix);
    const mixer = new THREE.AnimationMixer(g.scene); mixer.clipAction(g.animations.find((c) => c.name === 'Gallop')).play(); mixer.setTime(0.3); g.scene.updateMatrixWorld(true);
    const a = new THREE.Vector3(), b = new THREE.Vector3(); let n0 = 0, worst = 0;
    for (const o of parts) { const n = o.geometry.attributes.position.count; for (let i = 0; i < n; i += 7) {
      if (o.isSkinnedMesh) o.getVertexPosition(i, a); else a.fromBufferAttribute(o.geometry.attributes.position, i); a.applyMatrix4(o.matrixWorld);
      merged.getVertexPosition(n0 + i, b); b.applyMatrix4(merged.matrixWorld); worst = Math.max(worst, a.distanceTo(b)); } n0 += n; }
    ok(worst < 1e-3, `${f}: merged body posed mid-gallop matches its parts (worst ${worst.toExponential(1)} model units)`);
  } }
// the sculpted body still builds where the pack is not used (node: every species is sculpted)
for (const species of ['horse', 'donkey', 'alpaca', 'shiba', 'bull', 'stag']) {
  try { const a = ANI.createAnimal({ species, seed: 2 }); a.update(0.016); ok(a.engine === 'procedural' && a.mesh && a.mesh.isSkinnedMesh && a.mount('saddle'), `${species}: sculpted body in node (${a.species}/${a.variant})`); a.dispose(); }
  catch (e) { ok(false, `${species}: sculpted body threw ${e.message}`); }
}
// herds keep their bodies apart: placed clear of each other, and pushed out of each other while resting (the capsules, nose to tail, not the centres)
{ const worstOverlap = (list) => { let w = 0; const n = { x: 0, z: 0 };
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const c = list[i].collider, e = list[j].collider;
      const d = ANI.__debug.capsGap ? ANI.__debug.capsGap(c.a, c.b, e.a, e.b, n) : Math.hypot(c.a.x + c.b.x - e.a.x - e.b.x, c.a.z + c.b.z - e.a.z - e.b.z) / 2; w = Math.max(w, c.r + e.r - d); } return w; };
  const W = ANI.createWildlife({ seed: 3, groups: [{ species: 'horse', count: 14 }, { species: 'cow', count: 12 }] }); for (let i = 0; i < 3; i++) W.update(0.016);
  const sp = worstOverlap(W.animals); ok(sp < 0.05, `a herd of 14 horses and 12 cows is placed clear: worst capsule overlap ${(sp * 100).toFixed(0)} cm`);
  const R2 = ANI.createWildlife({ seed: 4 }), h1 = R2.add('horse', { position: [0, 0], heading: 0 }), h2 = R2.add('horse', { position: [0.6, 0.9], heading: 0.4 });
  for (const h of [h1, h2]) h.play('lie', 100); for (let i = 0; i < 180; i++) R2.update(1 / 60);
  const lo = worstOverlap([h1, h2]); ok(lo < 0.05, `two horses lying on top of each other part within 3 s: overlap ${(lo * 100).toFixed(0)} cm`);
  const f = ANI.createAnimal({ species: 'horse', seed: 5, brain: 'pet', tame: true, player: { x: 0, y: 0, z: 1 } }); let sat = 0; for (let i = 0; i < 600; i++) { f.update(1 / 30, { player: { x: 0, y: 0, z: 1 } }); sat = Math.max(sat, f.brain.pose.sit || 0); }
  ok(sat === 0, 'a horse following its owner stands; only dogs sit by you');
  // a turn is carried by the legs: from a standstill an animal steps round slowly, it does not spin on planted feet
  const cw = ANI.createWildlife({ seed: 6 }), cow = cw.add('cow', { position: [0, 0], heading: 0 }); cow.goTo(0, -12, 1);
  let spin = 0, h0 = cow.heading; for (let i = 0; i < 60; i++) { cw.update(1 / 30); if (cow.speed < cow.spec.gaits.walk * 0.25) spin = Math.max(spin, Math.abs(cow.heading - h0) * 30); h0 = cow.heading; }
  // personal space: in a grazing herd no two cows stand still pressed against each other for long (separation only stops them passing through)
  const hw = ANI.createWildlife({ seed: 8, groups: [{ species: 'cow', count: 9, center: [0, 0] }] }), held = new Map(), nn = { x: 0, z: 0 }; let jam = 0;
  for (let i = 0; i < 90 * 15; i++) { hw.update(1 / 15); const L = hw.animals;
    for (let m = 0; m < L.length; m++) for (let n = m + 1; n < L.length; n++) { const c = L[m].collider, e = L[n].collider, k = m * 99 + n, lying = (x) => x.brain.pose.lie || x.brain.pose.sleep;
      const still = L[m].speed < 0.1 && L[n].speed < 0.1 && !(lying(L[m]) && lying(L[n])), t = still && ANI.__debug.capsGap(c.a, c.b, e.a, e.b, nn) - c.r - e.r < 0.1 ? (held.get(k) || 0) + 1 / 15 : 0;
      held.set(k, t); jam = Math.max(jam, t); } }
  ok(jam < 4, `a grazing herd of 9 cows keeps its room: no two stand pressed together longer than ${jam.toFixed(1)} s (bar 4 s)`);
  // a walking herd moves together with room: each member keeps its own place behind the leader instead of all aiming at the leader and stopping short
  const wh = ANI.createWildlife({ seed: 5, area: { center: [0, 0], radius: 200 }, groups: [{ species: 'cow', count: 20, center: [0, 0] }] }), WL = wh.herds[0].leader;
  for (let i = 0; i < 20 * 15; i++) wh.update(1 / 15); WL.goTo(0, -150, 1.0); let wp = 0, wn = 0, ext = 0, mov = 1;
  for (let i = 1; i <= 60 * 15; i++) { wh.update(1 / 15); if (i % 15 || i < 20 * 15) continue; const A = wh.animals; wn++;
    for (let m = 0; m < A.length; m++) for (let n = m + 1; n < A.length; n++) { const c = A[m].collider, e = A[n].collider; if (ANI.__debug.capsGap(c.a, c.b, e.a, e.b, nn) - c.r - e.r < 0.35) wp++; }
    ext = Math.max(ext, ...A.map((x) => x.object.position.distanceTo(WL.object.position))); mov = Math.min(mov, A.filter((x) => x.speed > 0.3).length / A.length); }
  ok(wp / wn < 1 && ext < 40 && mov > 0.85, `a herd of 20 cows walking after its leader: ${(wp / wn).toFixed(1)} pairs touching per second (bar < 1), spread ${ext.toFixed(0)} m (bar < 40), ${(mov * 100).toFixed(0)}% moving at the least (bar > 85%)`);
  ok(spin < 1.4, `a cow turning round from a standstill turns at ${spin.toFixed(2)} rad/s while barely moving (no spin on the spot)`); }
console.log(red ? `${red} RED` : 'all green'); process.exit(red ? 1 : 0);
