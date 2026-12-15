// No-browser check of gear.js (skis and ski poles on a figure): real watertight geometry, the boots over the bindings, poles that point down and back from the fists whatever the arm does,
// colours that can change, materials from shell.mats when given, a clean dispose. Found 2026-12-06 (alpine leg 5): the skier stood with no skis and the model drew boxes.
//   THREE_DIR=/path/to/node_modules/three node tools/check-gear.mjs          (SRC=<folder> runs it against another copy of src/)
import { registerHooks } from 'node:module'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
const dir = process.env.THREE_DIR; if (!dir) { console.error('set THREE_DIR to a folder holding three'); process.exit(2); }
registerHooks({ resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(path.join(dir, 'build/three.module.js')).href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(path.join(dir, 'examples/jsm', spec.slice(13))).href, shortCircuit: true };
  return next(spec, ctx);
} });
const THREE = await import('three');
const src = process.env.SRC ? pathToFileURL(path.resolve(process.env.SRC) + '/').href : new URL('../src/', import.meta.url).href;
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
let G = null; try { G = await import(new URL('gear.js', src)); } catch (e) { console.log('FAIL gear.js is not there: ' + (e.code || e.message)); process.exit(1); }
const { createGear } = G;
// a stand-in figure: an object, a height, and two hand anchors parented to arm bones that hang at the sides
const mkFigure = () => { const object = new THREE.Group(); const arms = {}; const hands = {};
  for (const side of ['left', 'right']) { const arm = new THREE.Group(); arm.position.set(side === 'left' ? 0.25 : -0.25, 1.0, 0.1); arm.rotation.x = -0.9; object.add(arm); arms[side] = arm; hands[side] = new THREE.Object3D(); hands[side].position.y = -0.5; arm.add(hands[side]); }
  object.updateMatrixWorld(true); return { object, height: 1.78, hand: (s) => hands[s], arms }; };
const fig = mkFigure(); const gear = createGear(fig, { kind: 'skis', poles: true });
ok(gear.skis.length === 2 && gear.poles.length === 2 && gear.object.parent === fig.object, 'two skis and two poles, the skis a child of the figure');
const box = (m) => new THREE.Box3().setFromObject(m);
const b0 = new THREE.Box3().setFromBufferAttribute(gear.skis[0].geometry.attributes.position);
ok(Math.abs((b0.max.z - b0.min.z) - 1.55) < 0.02 && Math.abs((b0.max.x - b0.min.x) - 0.085) < 0.004, `a ski is 1.55 m long and 8.5 cm wide (${(b0.max.z - b0.min.z).toFixed(3)} x ${(b0.max.x - b0.min.x).toFixed(3)})`);
ok(b0.max.y > 0.05 && b0.max.y < 0.12, `the tip is turned up (${b0.max.y.toFixed(3)} m above the sole)`);
// watertight: every edge is shared by exactly two triangles
const edges = new Map(); const idx = gear.skis[0].geometry.index.array; for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) { const a = idx[i + k], b = idx[i + (k + 1) % 3]; const key = a < b ? `${a}_${b}` : `${b}_${a}`; edges.set(key, (edges.get(key) || 0) + 1); }
ok([...edges.values()].every((c) => c === 2), `the ski is a closed surface (${edges.size} edges, each shared by two triangles)`);
const nrm = gear.skis[0].geometry.attributes.normal; let bad = 0; for (let i = 0; i < nrm.count; i++) if (Math.abs(Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i)) - 1) > 1e-3) bad++; ok(bad === 0, 'every normal is a unit vector');
const sx = gear.skis.map((s) => s.position.x).sort((a, b) => a - b); ok(Math.abs(sx[0] + 0.115) < 1e-9 && Math.abs(sx[1] - 0.115) < 1e-9, 'the skis stand 11.5 cm either side of the middle (under the boots)');
let top = 0; for (const s of gear.skis) for (const c of s.children) top = Math.max(top, c.position.y + 0.02); ok(top > 0.035 && top < 0.07, `the bindings lift the boots about ${(top * 100).toFixed(0)} cm`);
// poles
const dirOf = (pole) => { pole.updateWorldMatrix(true, false); return new THREE.Vector3(0, -1, 0).applyQuaternion(pole.getWorldQuaternion(new THREE.Quaternion())); };
const fwd = () => new THREE.Vector3(0, 0, 1).applyQuaternion(fig.object.getWorldQuaternion(new THREE.Quaternion()));
for (let i = 0; i < 40; i++) { gear.update(1 / 60, { crouch: 0.3, air: 0 }); fig.object.updateMatrixWorld(true); }
let d = dirOf(gear.poles[0]); ok(d.y < -0.8 && d.dot(fwd()) < -0.2, `a pole points down and back from the fist (down ${d.y.toFixed(2)}, back ${(-d.dot(fwd())).toFixed(2)})`);
fig.arms.left.rotation.x = 1.2; fig.arms.left.rotation.z = 0.8; fig.object.updateMatrixWorld(true); gear.update(1 / 60, { crouch: 0.3, air: 0 }); fig.object.updateMatrixWorld(true);
d = dirOf(gear.poles[0]); ok(d.y < -0.8, `and still does when the arm swings about (down ${d.y.toFixed(2)})`);
fig.object.rotation.y = 1.0; fig.object.updateMatrixWorld(true); gear.update(1 / 60, {}); fig.object.updateMatrixWorld(true); d = dirOf(gear.poles[1]); ok(d.y < -0.8 && d.dot(fwd()) < -0.2, 'and when the rider turns');
const tuck = (() => { for (let i = 0; i < 40; i++) { gear.update(1 / 60, { crouch: 1, air: 0 }); fig.object.updateMatrixWorld(true); } return dirOf(gear.poles[1]); })(); const calm = (() => { for (let i = 0; i < 40; i++) { gear.update(1 / 60, { crouch: 0, air: 0 }); fig.object.updateMatrixWorld(true); } return dirOf(gear.poles[1]); })();
ok(tuck.dot(fwd()) < calm.dot(fwd()) - 0.1, 'in a tuck the poles lie further back');
// colours, materials, dispose, errors
gear.setColors({ ski: '#2a6fd6' }); ok(gear.skis[0].material.color && gear.skis[0].material.color.getHexString() === '2a6fd6', 'setColors repaints the skis');
const got = []; const g2 = createGear(mkFigure(), { materials: { get: (name, o) => { got.push(name); return new THREE.MeshStandardMaterial({ color: o && o.color }); } } }); ok(got.includes('plastic') && got.includes('metal_painted'), `PBR materials come from the materials object when given (${[...new Set(got)].join(', ')})`);
const f3 = mkFigure(); const g3 = createGear(f3, { poles: false }); ok(g3.poles.length === 0, 'poles: false leaves the hands empty'); g3.dispose(); ok(g3.object.parent === null, 'dispose takes the gear out of the figure');
let thrown = false; try { createGear(mkFigure(), { kind: 'unicycle' }); } catch (e) { thrown = /skis, snowboard, skateboard/.test(e.message); } ok(thrown, 'an unknown kind throws and names the kinds');
let thrown2 = false; try { createGear(null); } catch (_) { thrown2 = true; } ok(thrown2, 'no figure: throws a clear error');
// a wipeout: the gear comes off, flies on, tumbles, rests on the snow; reset puts it back
{
  const scene = new THREE.Scene(); const f = mkFigure(); scene.add(f.object); f.object.position.set(0, 5, 0); const g = createGear(f, { heightAt: () => 2 });
  f.object.updateMatrixWorld(true); const world0 = g.skis[0].getWorldPosition(new THREE.Vector3()).clone();
  ok(!g.released, 'the gear starts on the rider'); g.release({ x: 3, z: 12 }); ok(g.released && g.skis[0].parent === scene && g.poles[0].parent === scene, 'release(): the skis and poles leave the rider for the scene');
  ok(g.skis[0].getWorldPosition(new THREE.Vector3()).distanceTo(world0) < 1e-6, 'and start where they were (no jump)');
  let z0 = g.skis[0].position.z; for (let i = 0; i < 30; i++) g.update(1 / 60, {}); ok(g.skis[0].position.z > z0 + 1, `they keep the rider's speed for a while (${(g.skis[0].position.z - z0).toFixed(1)} m in half a second)`);
  for (let i = 0; i < 600; i++) g.update(1 / 60, {});
  const y = g.skis.map((s) => s.position.y); ok(y.every((v) => v >= 2 - 1e-6 && v < 2.3), `after ten seconds they lie on the ground (heightAt 2): y ${y.map((v) => v.toFixed(2)).join(', ')}`);
  const v0 = g.skis[0].position.clone(); g.update(1 / 60, {}); ok(g.skis[0].position.distanceTo(v0) < 1e-3, 'and are at rest');
  g.reset(); ok(!g.released && g.skis[0].parent === g.object && g.poles[0].parent !== scene && g.skis[0].position.x !== 0, 'reset(): back on the rider, in their places'); 
  g.release({ x: 0, z: 5 }); g.dispose(); ok(g.skis.every((s) => s.parent !== scene) && g.object.parent === null, 'dispose after a release leaves nothing in the scene');
}
// boards
{
  const closed = (geo) => { const e = new Map(); const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) for (let k = 0; k < 3; k++) { const a = ix[i + k], b = ix[i + (k + 1) % 3]; const key = a < b ? `${a}_${b}` : `${b}_${a}`; e.set(key, (e.get(key) || 0) + 1); } return [...e.values()].every((c) => c === 2); };
  const sb = createGear(mkFigure(), { kind: 'snowboard' }), sk = createGear(mkFigure(), { kind: 'skateboard' });
  ok(sb.kind === 'snowboard' && sb.skis.length === 1 && sb.poles.length === 0 && sk.kind === 'skateboard' && sk.skis.length === 1 && sk.poles.length === 0, 'a snowboard and a skateboard are one board each, no poles');
  const bb = new THREE.Box3().setFromBufferAttribute(sb.skis[0].geometry.attributes.position), kb = new THREE.Box3().setFromBufferAttribute(sk.skis[0].geometry.attributes.position);
  ok(Math.abs((bb.max.z - bb.min.z) - 1.52) < 0.02 && Math.abs((bb.max.x - bb.min.x) - 0.27) < 0.01, `a snowboard is 1.52 m by 27 cm (${(bb.max.z - bb.min.z).toFixed(2)} x ${(bb.max.x - bb.min.x).toFixed(2)})`);
  ok(Math.abs((kb.max.z - kb.min.z) - 0.82) < 0.02 && Math.abs((kb.max.x - kb.min.x) - 0.21) < 0.01 && kb.max.y > 0.06, `a skateboard deck is 82 cm by 21 cm with kicked ends (${(kb.max.z - kb.min.z).toFixed(2)} x ${(kb.max.x - kb.min.x).toFixed(2)}, tail ${kb.max.y.toFixed(2)} m up)`);
  ok(closed(sb.skis[0].geometry) && closed(sk.skis[0].geometry), 'both boards are closed surfaces');
  ok(sb.stack > 0.05 && sb.stack < 0.1 && sk.stack > 0.08 && sk.stack < 0.14 && createGear(mkFigure(), { kind: 'skis' }).stack > 0.03, `the gear says how far it lifts the feet (skis ${createGear(mkFigure(), { kind: 'skis' }).stack}, snowboard ${sb.stack}, skateboard ${sk.stack} m)`);
  let wheels = 0; sk.skis[0].traverse((m) => { if (m.isMesh && m.geometry.type === 'CylinderGeometry' && Math.abs(m.geometry.parameters.radiusTop - 0.03) < 1e-6) wheels++; }); ok(wheels === 4, `a skateboard has four wheels (${wheels})`);
  sb.setColors({ ski: '#2a6fd6', binding: '#d7322b' }); let blue = 0, red = 0; sb.skis[0].traverse((m) => { if (m.isMesh) { const h = m.material.color && m.material.color.getHexString(); if (h === '2a6fd6') blue++; if (h === 'd7322b') red++; } }); ok(blue >= 1 && red >= 4, `setColors repaints a board and its bindings by role (${blue} board, ${red} binding parts)`);
  const sc = new THREE.Scene(); const f = mkFigure(); sc.add(f.object); const g = createGear(f, { kind: 'skateboard' }); g.release({ x: 0, z: 6 }); for (let i = 0; i < 300; i++) g.update(1 / 60, {}); ok(g.skis[0].parent === sc, 'a board comes off in a wipeout too'); g.reset(); ok(g.skis[0].parent === g.object, 'and goes back on');
}
// release takes the rider's VELOCITY: a page that passes the rider or its position must not throw the skis at hundreds of m/s, and gear carried by a moving rig
// lands in the scene, not on the rig (found 2026-12-07: alpine leg 8 called gear.release({ x: rider.position.x, z: rider.position.z }); leg 7's skier rode a rig)
{
  const fly = (arg, setup) => { const scene = new THREE.Scene(); const rig = new THREE.Group(); scene.add(rig); const f = mkFigure(); (setup ? rig : scene).add(f.object); scene.updateMatrixWorld(true);
    const g = createGear(f, { heightAt: () => -50 }); const p0 = g.skis[0].getWorldPosition(new THREE.Vector3()); g.release(arg); for (let i = 0; i < 6; i++) g.update(1 / 60, {});
    if (setup) { rig.position.z += 100; scene.updateMatrixWorld(true); }
    return { g, scene, rig, moved: g.skis[0].getWorldPosition(new THREE.Vector3()).distanceTo(p0) }; };
  let r = fly({ x: 30, z: 900 }); ok(r.moved < 6, `a position passed by mistake ({ x: 30, z: 900 }) does not fire the skis off: ${r.moved.toFixed(1)} m in 0.1 s (a skier tops out near 45 m/s)`);
  r = fly({ velocity: { x: 0, y: 0, z: 12 }, position: { x: 500, y: 0, z: 900 } }); ok(r.moved > 0.5 && r.moved < 3, `release(rider) uses rider.velocity, not its position (${r.moved.toFixed(2)} m in 0.1 s at 12 m/s)`);
  r = fly({ x: 0, z: 10 }, true); ok(r.g.skis[0].parent === r.scene, 'a figure carried by a moving rig drops its gear into the scene, not onto the rig');
  ok(r.moved < 5, `and the dropped skis stay where they fell when the rig moves on 100 m (${r.moved.toFixed(1)} m from where they came off)`);
}
console.log(`\n${n - fails}/${n} checks passed`); process.exit(fails ? 1 : 0);
