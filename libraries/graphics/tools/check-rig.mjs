// No-browser check of rig.js: builds every kind and style, plays every clip, and measures what the eye judges: hitboxes stay on the mesh they stand for,
// planted feet do not slide, feet stand on sloped ground, dead bodies lie on it, and the crowd bake is finite.
//   THREE_DIR=/path/to/node_modules/three node tools/check-rig.mjs
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three (npm i three@0.170.0)'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const { createRig, createRigCrowd, RIG_KINDS, RIG_CLIPS } = await import(new URL('../src/rig.js', import.meta.url));

let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const slope = (x, z) => 0.35 * Math.sin(x * 0.21) * Math.cos(z * 0.17) + 0.08 * x;
const flat = () => 0;
const v = new THREE.Vector3();
// skinned world positions of the vertices bound mostly to `boneName` (all vertices if null)
function skinned(rig, boneName, minW = 0.99) {
  rig.object.updateMatrixWorld(true); const out = [];
  for (const mesh of rig.meshes) {
    mesh.skeleton.update(); const g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bi = boneName ? mesh.skeleton.bones.findIndex(b => b.name === boneName) : -1;
    for (let i = 0; i < g.attributes.position.count; i++) {
      if (bi >= 0 && !(si.getX(i) === bi && sw.getX(i) >= minW)) continue;
      mesh.getVertexPosition(i, v); out.push(v.clone().applyMatrix4(mesh.matrixWorld));
    }
  }
  return out;
}
const minClear = (pts, h) => pts.reduce((m, p) => Math.min(m, p.y - h(p.x, p.z)), Infinity);

// 1. every kind and style builds, plays every clip, and stays finite
{
  let t0 = performance.now(), n = 0, verts = {};
  for (const kind of RIG_KINDS) for (const style of ['realistic', 'stylised', 'toon']) for (const variant of [1, 2, 3]) {
    const rig = createRig({ kind, style, variant, heightAt: slope }); n++;
    verts[kind] = Math.max(verts[kind] || 0, rig.meshes.reduce((a, m) => a + m.geometry.attributes.position.count, 0));
    for (const c of RIG_CLIPS) { rig.play(c); for (let i = 0; i < 40; i++) rig.update(1 / 60); }
    rig.setMove(rig.speeds.run, 0); for (let i = 0; i < 60; i++) { rig.object.position.z += rig.speed / 60; rig.update(1 / 60); }
    let bad = false; rig.object.traverse(o => { if (o.isBone && !(Number.isFinite(o.quaternion.x) && Number.isFinite(o.position.y))) bad = true; });
    for (const h of rig.hitboxes) if (!Number.isFinite(h.center.x)) bad = true;
    if (bad) ok(false, `${kind}/${style}/${variant}: NaN in bones or hitboxes`);
    rig.dispose();
  }
  ok(true, `built ${n} rigs (6 kinds x 3 styles x 3 variants) and played all ${RIG_CLIPS.length} clips each in ${((performance.now() - t0) / 1000).toFixed(1)} s; max vertices per kind ${JSON.stringify(verts)}`);
}

// 2. hitboxes follow the bones: during the run the head box stays on the head mesh while the head moves
for (const kind of ['humanoid', 'giant', 'quadruped', 'spider']) {
  const rig = createRig({ kind, variant: 4, heightAt: slope });
  rig.setMove(rig.speeds.run, 0);
  const head = rig.hitboxes.find(h => h.name === 'head'); let maxOff = 0, minP = new THREE.Vector3(Infinity, Infinity, Infinity), maxP = minP.clone().negate(), rel = new THREE.Vector3(), relMin = Infinity, relMax = 0;
  for (let i = 0; i < 90; i++) {
    rig.object.position.z += rig.speed / 60; rig.update(1 / 60);
    if (i < 30 || i % 6) continue;
    const pts = skinned(rig, 'head'); const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length);
    maxOff = Math.max(maxOff, c.distanceTo(head.center) / head.radius);
    rel.copy(head.center).sub(rig.object.position); minP.min(rel); maxP.max(rel);
    const hb = rig.bones.head.getWorldPosition(new THREE.Vector3()); const d = hb.distanceTo(head.center); relMin = Math.min(relMin, d); relMax = Math.max(relMax, d);
  }
  const travel = maxP.clone().sub(minP);
  ok(maxOff < 0.6 && travel.length() > 0.03 * rig.size && relMax - relMin < 1e-4, `${kind}: head hitbox on the head mesh while running (centroid off by <= ${(maxOff * 100).toFixed(0)}% of its radius), moves ${(travel.length() * 100).toFixed(1)} cm relative to the root, bone-to-box distance constant (${((relMax - relMin) * 1000).toFixed(3)} mm spread)`);
  rig.dispose();
}

// 3. planted feet do not slide (walk and run, straight and turning) and land on the slope
for (const kind of ['humanoid', 'giant', 'quadruped', 'spider']) for (const gait of ['walk', 'run']) for (const turn of [0, 0.6]) {
  const rig = createRig({ kind, variant: 2, heightAt: slope });
  const feet = Object.keys(rig.bones).filter(n => /^(foot[LR]|paw[FH][LR])$/.test(n));   // spiders are judged by their tips on the slope below
  const speed = rig.speeds[gait]; let heading = 0, slide = 0, slideN = 0, gap = 0, contacts = 0; const prev = {};
  for (let i = 0; i < 240; i++) {
    const dt = 1 / 60; heading += turn * dt; rig.object.rotation.y = heading;
    rig.object.position.x += Math.sin(heading) * speed * dt; rig.object.position.z += Math.cos(heading) * speed * dt;
    rig.setMove(speed, 0); rig.update(dt);
    if (i < 60) continue;
    for (const n of feet) {
      const p = rig.bones[n].getWorldPosition(new THREE.Vector3());
      const gy = slope(p.x, p.z), h = p.y - gy;
      if (prev[n] && prev[n].h < 0.012 * rig.size + (n.startsWith('foot') ? 0.085 * rig.size : n.startsWith('pawH') ? 0.2 * rig.size : n.startsWith('pawF') ? 0.075 * rig.size : 0.4) && Math.abs(h - prev[n].h) < 0.002 * rig.size) {
        slide += Math.hypot(p.x - prev[n].x, p.z - prev[n].z) / dt; slideN++;
      }
      prev[n] = { x: p.x, z: p.z, h };
    }
  }
  const sole = skinned(rig, null).filter(p => p.y - rig.object.position.y < 0.05 * rig.size);
  gap = sole.length ? minClear(sole, slope) : 0;
  const meanSlide = slideN ? slide / slideN : 0;
  if (kind !== 'spider') ok(meanSlide < 0.08 * speed + 0.03, `${kind} ${gait}${turn ? ' turning' : ''} at ${speed.toFixed(2)} m/s: planted feet move ${meanSlide.toFixed(3)} m/s on average (${slideN} contact samples); lowest sole ${(gap * 100).toFixed(1)} cm from the slope`);
  else ok(Math.abs(gap) < 0.05, `spider ${gait}${turn ? ' turning' : ''}: lowest leg tip ${(gap * 100).toFixed(1)} cm from the slope`);
  rig.dispose();
}

// 4. standing on a slope: soles touch the ground (no floating, no sinking)
for (const kind of ['humanoid', 'giant', 'quadruped', 'spider', 'slime']) {
  const rig = createRig({ kind, variant: 5, heightAt: slope, position: [6, 0, 3] });
  for (let i = 0; i < 90; i++) rig.update(1 / 60);
  const low = skinned(rig, null).filter(p => p.y - rig.object.position.y < 0.12 * rig.size);
  const clear = minClear(low, slope);
  ok(Math.abs(clear) < 0.025 * rig.size, `${kind} idle on a ${((0.08) * 100).toFixed(0)}% slope: lowest vertex ${(clear * 100).toFixed(1)} cm from the ground`);
  rig.dispose();
}

// 5. death lands on the ground, for every kind, falling both ways
for (const kind of RIG_KINDS) for (const from of [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)]) {
  const rig = createRig({ kind, variant: 6, heightAt: slope, position: [-4, 0, 2] });
  const h0 = rig.height; for (let i = 0; i < 30; i++) rig.update(1 / 60);
  const torsoUp = () => Math.max(...rig.hitboxes.filter(h => h.part === 'torso').map(h => h.center.y - slope(h.center.x, h.center.z))), standing = torsoUp();
  rig.die(from); for (let i = 0; i < 200; i++) rig.update(1 / 60);
  const pts = skinned(rig, null), clear = minClear(pts, slope), top = pts.reduce((m, p) => Math.max(m, p.y - slope(p.x, p.z)), -Infinity);
  const torso = torsoUp();
  ok(Math.abs(clear) < 0.03 * rig.size && torso < 0.75 * standing, `${kind} death (hit from ${from.z > 0 ? 'front' : 'behind'}): lowest vertex ${(clear * 100).toFixed(1)} cm from the ground, torso centre ${torso.toFixed(2)} m up (standing ${standing.toFixed(2)}), highest point ${top.toFixed(2)} m (standing ${h0.toFixed(2)} m), state ${rig.state}`);
  rig.dispose();
}

// 6. a direction-aware hit leans away from the attacker; a strong one staggers
{
  const rig = createRig({ kind: 'humanoid', variant: 3 });
  for (let i = 0; i < 20; i++) rig.update(1 / 60);
  const chest = () => rig.bones.chest.getWorldPosition(new THREE.Vector3());
  const c0 = chest(); rig.hit(new THREE.Vector3(0, 0, 1), 0.5); for (let i = 0; i < 6; i++) rig.update(1 / 60); const c1 = chest();
  ok(c1.z < c0.z - 0.01, `hit from the front pushes the chest back: dz ${((c1.z - c0.z) * 100).toFixed(1)} cm`);
  for (let i = 0; i < 60; i++) rig.update(1 / 60);
  const c2 = chest(); rig.hit(new THREE.Vector3(1, 0, 0), 0.5); for (let i = 0; i < 6; i++) rig.update(1 / 60); const c3 = chest();
  ok(c3.x < c2.x - 0.01, `hit from its left (+X) pushes the chest right: dx ${((c3.x - c2.x) * 100).toFixed(1)} cm`);
  rig.hit(new THREE.Vector3(0, 0, 1), 0.9); for (let i = 0; i < 12; i++) rig.update(1 / 60);
  ok(rig.state === 'stagger', `a strong hit staggers: state ${rig.state}`);
  // raycast hits the head box
  for (let i = 0; i < 60; i++) rig.update(1 / 60);
  const head = rig.hitboxes.find(h => h.name === 'head'), ray = new THREE.Ray(head.center.clone().add(new THREE.Vector3(0, 0, 5)), new THREE.Vector3(0, 0, -1));
  const hit = rig.raycast(ray); ok(hit && hit.hitbox.name === 'head', `raycast at the face hits '${hit && hit.hitbox.name}' at ${hit && hit.distance.toFixed(2)} m`);
  const nape = rig.hitboxes.find(h => h.weakPoint); ok(nape && nape.center.z < rig.bones.neck.getWorldPosition(new THREE.Vector3()).z, `weak point '${nape.name}' sits behind the neck`);
  rig.dispose();
}

// 7. update cost and crowd bake
{
  const rigs = []; for (let i = 0; i < 20; i++) { const r = createRig({ kind: RIG_KINDS[i % 6], variant: i, heightAt: slope, position: [i * 3, 0, 0] }); r.setMove(r.speeds.walk, 0); rigs.push(r); }
  for (let k = 0; k < 30; k++) for (const r of rigs) r.update(1 / 60);
  const t0 = performance.now(); for (let k = 0; k < 120; k++) for (const r of rigs) { r.object.position.z += r.speed / 60; r.update(1 / 60); }
  const per = (performance.now() - t0) / 120 / 20;
  ok(per < 0.5, `rig.update costs ${per.toFixed(3)} ms per rig per frame (mixed kinds, walking with foot IK on a slope)`);
  const t1 = performance.now(); const crowd = createRigCrowd({ count: 300, kind: 'humanoid', heightAt: slope }); const bake = performance.now() - t1;
  for (let i = 0; i < 300; i++) crowd.set(i, { position: [i % 20, 0, Math.floor(i / 20)], heading: i, clip: i % 3 ? 'walk' : 'run' });
  const t2 = performance.now(); for (let k = 0; k < 60; k++) crowd.update(1 / 60); const upd = (performance.now() - t2) / 60;
  ok(crowd.meshes.length === 4 && upd < 1.5, `crowd of 300: baked 4 variants x ${crowd.clips.length} clips in ${bake.toFixed(0)} ms, ${crowd.meshes.length} instanced meshes, update ${upd.toFixed(3)} ms/frame; cycle ${JSON.stringify(Object.fromEntries(Object.entries(crowd.cycle).map(([k, x]) => [k, +x.toFixed(2)])))}`);
  const sc = createRigCrowd({ count: 20, kind: 'slime', variants: 2 });
  ok(sc.meshes.length === 4, `slime crowd bakes both the opaque and the glass mesh: ${sc.meshes.length} meshes for 2 variants`);
}
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
