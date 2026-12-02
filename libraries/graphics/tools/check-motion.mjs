// No-browser check of character.js and vehicle.js: drives their update loops for simulated seconds and asserts they move, stay on the ground and turn.
//   THREE_DIR=/path/to/node_modules/three node tools/check-motion.mjs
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
const root = new URL('../', import.meta.url);
const { createCharacter } = await import(new URL('src/character.js', root));
const { createVehicle } = await import(new URL('src/vehicle.js', root));
const { heightAt, WATER } = await import(new URL('demos/hills.js', root));
const { createFollowCamera } = await import(new URL('src/camera.js', root));
const { createAudio } = await import(new URL('src/audio.js', root));

let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const run = (secs, fn) => { for (let i = 0; i < secs * 60; i++) fn(1 / 60, i / 60); };

// ---- the character --------------------------------------------------------------------------------------------------------------------------------
{
  const scene = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 3, -6); cam.lookAt(0, 0, 10); // looking toward +Z
  const hero = createCharacter({ scene, heightAt, position: [0, 0, 0], keyboard: false, waterLevel: WATER });
  const start = hero.position.clone(); let maxGap = 0;
  hero.input.set({ forward: 1 });
  run(3, dt => { hero.update(dt, cam); maxGap = Math.max(maxGap, Math.abs(hero.position.y - heightAt(hero.position.x, hero.position.z))); });
  ok(hero.position.z - start.z > 8, `walks forward relative to the camera: dz ${(hero.position.z - start.z).toFixed(2)} m in 3 s`);
  ok(maxGap < 0.05, `stays on the ground walking: max gap ${maxGap.toFixed(3)} m`);
  ok(hero.state === 'walk', `state is walk: ${hero.state}`);
  hero.input.set({ forward: 1, run: true }); run(1.5, dt => hero.update(dt, cam));
  ok(hero.speed > 6.5 && hero.state === 'run', `runs with Shift: ${hero.speed.toFixed(2)} m/s ${hero.state}`);
  hero.input.set({ right: 1 }); const h0 = hero.heading; run(1, dt => hero.update(dt, cam));
  ok(Math.abs(Math.atan2(Math.sin(hero.heading - h0), Math.cos(hero.heading - h0))) > 1.2, `turns to face the stick (right): heading ${h0.toFixed(2)} -> ${hero.heading.toFixed(2)}`);
  ok(hero.position.x < -1, `right of a camera looking +Z is -X: x ${hero.position.x.toFixed(2)}`);
  hero.input.set({ jump: true }); let peak = 0, wasAir = false;
  run(1.2, dt => { hero.update(dt, cam); hero.input.set({}); const gap = hero.position.y - heightAt(hero.position.x, hero.position.z); peak = Math.max(peak, gap); if (!hero.grounded) wasAir = true; });
  ok(wasAir && peak > 0.8 && peak < 1.8 && hero.grounded, `jumps and lands: peak ${peak.toFixed(2)} m, grounded ${hero.grounded}`);
  // swimming: walk into the pond
  hero.teleport(45, -10); cam.position.set(45, 3, -2); cam.lookAt(45, 0, -40);
  hero.input.set({ forward: 1 }); let swam = false;
  run(10, dt => { hero.update(dt, cam); if (hero.state === 'swim') swam = true; });
  ok(swam && Math.abs(hero.position.y - (WATER - 1.3)) < 0.3, `swims in deep water, floating at the surface (y ${hero.position.y.toFixed(2)}, state ${hero.state})`);
  // a rock in the way
  const scene2 = new THREE.Scene(); const rock = new THREE.Sphere(new THREE.Vector3(0, heightAt(0, 6) + 0.5, 6), 1.5);
  const h2 = createCharacter({ scene: scene2, heightAt, position: [0, 0, 0], keyboard: false, colliders: [rock] });
  h2.input.set({ forward: 1 }); cam.position.set(0, 3, -6); cam.lookAt(0, 0, 10);
  let minD = 99; run(3, dt => { h2.update(dt, cam); minD = Math.min(minD, Math.hypot(h2.position.x - rock.center.x, h2.position.z - rock.center.z)); });
  ok(minD > 1.5 || h2.position.y > rock.center.y + 0.5, `never walks through a rock: closest ${minD.toFixed(2)} m (y ${h2.position.y.toFixed(2)})`);
  // spawning at ground height inside a raised deck places hero flush on deck top (never sunk)
  const deckY = heightAt(0, 0);
  const deck = new THREE.Box3(new THREE.Vector3(-4, deckY - 0.4, -4), new THREE.Vector3(4, deckY + 0.85, 4));
  const h3 = createCharacter({ scene: new THREE.Scene(), heightAt, position: [0, deckY, 0], keyboard: false, colliders: [deck] });
  ok(Math.abs(h3.position.y - deck.max.y) < 1e-4, `spawns flush on top of raised deck: y=${h3.position.y.toFixed(3)} vs deckTop=${deck.max.y.toFixed(3)}`);
  h3.input.set({ forward: 1 }); run(0.3, dt => h3.update(dt, cam));
  ok(Math.abs(h3.position.y - deck.max.y) < 0.05, `stays cleanly atop deck while running: y=${h3.position.y.toFixed(3)}`);
  // figure foot-IK stays atop raised deck (never pulls pelvis down to lower terrain underneath)
  const h4 = createCharacter({ scene: new THREE.Scene(), heightAt, position: [0, deckY, 0], keyboard: false, colliders: [deck], body: { kind: 'human', detail: 'low' } });
  await new Promise(r => setTimeout(r, 40));
  run(1.0, dt => h4.update(dt, cam));
  const hipWorldY = h4.body?.bones?.hips ? new THREE.Vector3().setFromMatrixPosition(h4.body.bones.hips.matrixWorld).y : h4.position.y + 0.9;
  ok(h4.body && hipWorldY > deck.max.y + 0.7, `figure hips remain cleanly above deck surface: hipY=${hipWorldY.toFixed(3)} vs deckTop=${deck.max.y.toFixed(3)}`);
}

// ---- the vehicle ----------------------------------------------------------------------------------------------------------------------------------
for (const kind of ['jeep', 'buggy', 'truck']) {
  const scene = new THREE.Scene();
  const v = createVehicle({ scene, heightAt, kind, position: [0, 0, 0], keyboard: false, dust: false });
  run(2, dt => v.update(dt));                                                   // settle on the springs, parked
  const settle = v.position.clone();
  ok(v.occupied && v.grounded && v.velocity.length() < 0.3, `${kind}: settles on its springs (speed ${v.velocity.length().toFixed(2)}, comH ${(v.position.y - heightAt(v.position.x, v.position.z)).toFixed(2)} m)`);
  v.input.set({ forward: 1 }); let minClear = 9, under = 0;
  run(5, dt => { v.update(dt); const gy = heightAt(v.position.x, v.position.z); minClear = Math.min(minClear, v.position.y - gy); v.wheels.forEach(w => { if (w.contact && w.point.y < heightAt(w.point.x, w.point.z) - 0.05) under++; }); });
  ok(v.speed > 12, `${kind}: accelerates: ${v.kmh.toFixed(0)} km/h after 5 s`);
  ok(v.position.distanceTo(settle) > 30, `${kind}: moves ${v.position.distanceTo(settle).toFixed(1)} m`);
  ok(minClear > 0.15 && under === 0, `${kind}: rides above the ground: min body clearance ${minClear.toFixed(2)} m, wheels under ground ${under}`);
  const h0 = v.heading; v.input.set({ forward: 0.6, right: 1 }); run(3, dt => v.update(dt));
  const dh = Math.atan2(Math.sin(v.heading - h0), Math.cos(v.heading - h0));
  ok(dh < -0.8, `${kind}: steers right (heading falls): ${dh.toFixed(2)} rad in 3 s`);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(v.quaternion);
  ok(up.y > 0.8, `${kind}: stays upright turning: up.y ${up.y.toFixed(2)}`);
  v.input.set({ forward: -1 }); run(4, dt => v.update(dt));
  ok(v.speed < 0.5, `${kind}: brakes then reverses: speed ${v.speed.toFixed(2)} m/s`);
  v.input.set({}); run(8, dt => v.update(dt));
  ok(Math.abs(v.speed) < 0.3, `${kind}: coasts to a stop and holds still with no input: ${v.speed.toFixed(2)} m/s`);
}
// handbrake drift and air time on the jeep, and getting in and out
{
  const scene = new THREE.Scene();
  const v = createVehicle({ scene, heightAt, kind: 'jeep', position: [0, 0, 10], keyboard: false, dust: false });
  v.input.set({ forward: 1 }); let air = 0, maxAir = 0;
  run(9, dt => { v.update(dt); if (!v.grounded) air += dt; maxAir = Math.max(maxAir, v.airTime); });
  ok(maxAir > 0.15, `jeep: leaves the ground over the crest: longest air ${maxAir.toFixed(2)} s (z ${v.position.z.toFixed(0)}, ${v.kmh.toFixed(0)} km/h)`);
  v.input.set({ forward: 1, right: 1, jump: true }); let slip = 0;
  run(1.5, dt => { v.update(dt); const lat = Math.abs(v.velocity.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(v.quaternion))); slip = Math.max(slip, lat); });
  ok(slip > 3, `jeep: handbrake drift slides sideways: ${slip.toFixed(1)} m/s lateral`);
  const hero = createCharacter({ scene, heightAt, position: [v.position.x + 2, 0, v.position.z], keyboard: false });
  v.input.set({}); run(4, dt => { v.update(dt); hero.update(dt); });
  ok(!v.occupied, 'jeep: parks once a character is in the scene');
  { const side = new THREE.Vector3(1, 0, 0).applyQuaternion(v.quaternion).setY(0).normalize(), cam = new THREE.PerspectiveCamera();
    hero.teleport(v.position.x + side.x * 5, v.position.z + side.z * 5); cam.position.copy(hero.position).addScaledVector(side, 4).setY(hero.position.y + 2); cam.lookAt(v.position);
    hero.input.set({ forward: 1 }); let minD = 99;
    run(3, dt => { v.update(dt); hero.update(dt, cam); minD = Math.min(minD, Math.hypot(hero.position.x - v.position.x, hero.position.z - v.position.z)); });
    hero.input.set({}); ok(minD > v.radius, `walking into the parked jeep stops at its side: closest ${minD.toFixed(2)} m (body radius ${v.radius.toFixed(2)})`); }
  hero.teleport(v.position.x + 1.5, v.position.z); hero.input.press('use'); hero.update(1 / 60);
  ok(hero.vehicle === v && v.driver === hero, 'E gets the hero into the jeep');
  hero.input.set({ forward: 1 }); const p0 = v.position.clone();
  run(3, dt => { v.update(dt); hero.update(dt); });
  ok(v.position.distanceTo(p0) > 10 && hero.position.distanceTo(v.position) < 2.5, `the hero drives it with the same keys: ${v.position.distanceTo(p0).toFixed(1)} m, seat ${hero.position.distanceTo(v.position).toFixed(2)} m from centre`);
  hero.input.set({}); run(4, dt => { v.update(dt); hero.update(dt); });
  hero.exit(); hero.update(1 / 60);
  ok(!hero.vehicle && !v.occupied && Math.abs(hero.position.y - heightAt(hero.position.x, hero.position.z)) < 0.3, `exit puts the hero on the ground beside it (${hero.position.distanceTo(v.position).toFixed(1)} m away)`);
}
// ---- the camera follows, stays above ground, recentres behind a vehicle; audio is a silent no-op without Web Audio ---------------------------------
{
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const v = createVehicle({ scene, heightAt, position: [0, 0, 10], keyboard: false, dust: false });
  const cam = createFollowCamera({ camera, target: v, heightAt, dom: null, yaw: 0 });   // starts in front of it
  v.input.set({ forward: 1, right: 0.2 }); let under = 0, far = 0;
  run(8, dt => { v.update(dt); cam.update(dt); if (camera.position.y < heightAt(camera.position.x, camera.position.z) + 0.3) under++; far = Math.max(far, camera.position.distanceTo(v.position)); });
  const toCam = camera.position.clone().sub(v.position).setY(0).normalize(), fwd = new THREE.Vector3(Math.sin(v.heading), 0, Math.cos(v.heading));
  ok(under === 0, 'camera never goes under the ground');
  ok(toCam.dot(fwd) < -0.8, `camera swings round behind the moving vehicle: ${toCam.dot(fwd).toFixed(2)}`);
  ok(far < 16, `camera keeps up: farthest ${far.toFixed(1)} m`);
  const a = createAudio(); a.start(); a.set('rain', 0.7); a.engine(10, 1); a.footstep('sand'); a.thunder(); a.update(0.016, camera); a.source('ocean', { x: 0, y: 0, z: 0 }).stop();
  ok(true, 'audio calls are silent no-ops without Web Audio');
}
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
