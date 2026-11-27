/**
 * lens-graphics/vehicle.js: a drivable off-road jeep, buggy or truck, for three.js r160 and later.
 *
 * One call gives a procedural vehicle model (painted clear-coat body, roll cage, seats, a steering wheel that turns, four knobbly wheels that steer, spin and
 * ride their suspension, headlights that light the road at night, brake lights) and its physics on any terrain you describe with a height function: a
 * rigid body on four raycast springs with dampers (it pitches under braking, rolls in corners, flies off crests and lands on its springs), 4x4 engine force
 * with a power curve, brakes, reverse, a Space handbrake that locks the rear wheels for drifts, speed-sensitive steering, tyre grip with a friction circle,
 * dust from the wheels, self-righting after a roll. Same keys as lens-graphics/character.js: WASD/arrows, Shift boost, Space handbrake, E to get out.
 *
 *   import { createVehicle } from 'lens-graphics/vehicle.js';
 *   const jeep = createVehicle({ scene, heightAt, kind: 'jeep', position: [10, 0, 0] });   // sits on its springs on the ground there
 *   const cam = createFollowCamera({ camera, target: jeep, heightAt });                    // or target the hero: the camera follows what they drive
 *   // every frame:
 *   jeep.update(dt);                                       // driven by the keys when no lens character is in the scene, else parked until one gets in (E)
 *   jeep.input.set({ forward: 1, right: 0.3 });            // or drive it from code
 *   // sound: pass { audio } (lens audio.js) and the engine follows speed, throttle and rpm; crashes play 'impact-metal'
 *
 * Options (all optional except scene and heightAt): kind ('jeep' | 'buggy' | 'truck'), position ([0, ground, 0]), heading (radians, 0 faces +Z),
 * color (per kind: olive, orange, blue), occupied ('auto': self-driven when no lens character is in the scene; true; false = parked until setDriver),
 * input (a createInput() to read; default its own on the keyboard), keyboard (true), active (null: () => bool; while false the controls read as released,
 * e.g. () => ui.playing), ui (a lens ui.js createGameUI: same as active: () => ui.playing), mass, power (watts), maxSpeed (m/s), grip (1.05), steering
 * (0.6 rad at a standstill), suspension ({ stiffness: 1.6 Hz, damping: 0.45, travel: per kind }), gravity (13),
 * lights ('player': the scene holds ONE real headlight beam (a SpotLight centred between the lamps) and the player's vehicle carries it: the one a lens
 *   character drives, or the keyboard-driven one when no character exists; true: this vehicle has its own beam; false: no beam. A light costs in every lit
 *   material's shader even when dark, so traffic should be 'player' or false; the lamps themselves glow on every vehicle),
 * lightsOn ('auto': lamps on while driven at night, from the sky's sun elevation (createSky's sunDirection, found in the scene when `sky` is not given), so
 *   rain that dims the sun at noon never switches them on; true; false), sky (a createSky: its sunDirection decides night), headlightShadows (false),
 * dust (true), surfaceAt ((x, z) => surface name or 0..1 dust amount: sand, dirt, beach, desert raise dust, gravel and snow some, grass and forest little,
 *   rock, road and water none; default: the biome of a lens terrain.js in the scene, else dust everywhere), colliders ([]: THREE.Sphere / THREE.Box3 to
 *   crash into), world (null: a lens-graphics/collide.js createCollisionWorld(): trunks, rocks, walls and buildings to crash into, with speed loss, a spin
 *   from an off-centre hit and `impact` for the camera; no tunnelling at any speed; its low tops (kerbs, platforms) are driven onto), waterLevel (null),
 * audio (a createAudio(): the player's vehicle drives audio.engine({ kind, speed, throttle, position, rpm }); other driven vehicles get their own
 *   audio.engineVoice(kind, { position }), silenced when parked; crashes and hard landings play audio.sfx 'impact-metal' at the vehicle; an older audio
 *   with engine(speed, throttle, position, rpm) only, or none, also works), engine ('jeep': the engine sound kind, see audio.js ENGINE_KINDS),
 * shadows (true), raycast (null: (origin, direction, maxDistance) => distance | null replaces the height-function ray per wheel, e.g. a Rapier castRay).
 * Returned: { object, position, quaternion, velocity, angularVelocity, heading, speed (m/s, signed), kmh, rpm (0..1), throttle, brake, steer, grounded,
 * airTime, impact (landing or crash speed, one frame), occupied, driver, isPlayer (carries the player's beam and engine sound), lightsOn (lamps lit now),
 * surface (dust amount 0..1 under the wheels), seat, input, kind, isVehicle, update(dt), setDriver(character | null), setLights(on: 'auto' | true | false),
 * reset(), dispose() }.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createInput } from './character.js';

const AXLES = [[0, 1], [2, 3]];
const KINDS = {
  jeep: { mass: 1500, wheelbase: 2.5, track: 1.72, radius: 0.43, tyre: 0.33, travel: 0.38, power: 165e3, force: 12000, maxSpeed: 34, color: 0x3d5a2a, cam: 8.5 },
  buggy: { mass: 950, wheelbase: 2.4, track: 1.8, radius: 0.45, tyre: 0.38, travel: 0.45, power: 140e3, force: 9000, maxSpeed: 37, color: 0xe0861c, cam: 7.5 },
  truck: { mass: 2600, wheelbase: 3.4, track: 1.92, radius: 0.53, tyre: 0.4, travel: 0.4, power: 240e3, force: 19000, maxSpeed: 30, color: 0x2e5b86, cam: 11 },
};

const BEAM = 420;                                                     // candela of the headlight beam at full
const IDLE = { forward: 0, right: 0, run: false, jump: false };
// how much dust a surface throws (names from surfaceAt, audio.js surfaces and terrain.js / foliage biomes); unknown names 0.5
const DUST = { sand: 1, beach: 1, desert: 1, dirt: 1, dust: 1, dune: 1, gravel: 0.6, snow: 0.5, mud: 0.2, forest: 0.12, grass: 0.04, meadow: 0.04, jungle: 0.04,
  leaves: 0.04, rock: 0.02, stone: 0.02, concrete: 0, asphalt: 0, road: 0, tile: 0, metal: 0, wood: 0, water: 0 };
let RADIAL = null;                                                    // a hot centre with a soft skirt, 0 at the rim: the lamp's point + halo under bloom
function radialTexture() {
  if (RADIAL) return RADIAL;
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r = Math.hypot((i + 0.5) / n * 2 - 1, (j + 0.5) / n * 2 - 1), f = (Math.exp(-((r / 0.07) ** 2)) + 0.012 * Math.exp(-((r / 0.4) ** 2))) * Math.max(0, 1 - r) ** 0.5;
    d.fill(Math.round(255 * Math.min(1, f)), (j * n + i) * 4, (j * n + i) * 4 + 4);
  }
  RADIAL = new THREE.DataTexture(d, n, n); RADIAL.magFilter = RADIAL.minFilter = THREE.LinearFilter; RADIAL.needsUpdate = true;
  return RADIAL;
}
function coreMaterial(color) {
  const m = new THREE.MeshBasicMaterial({ color, map: radialTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  m.userData.base = new THREE.Color(color); return m;                // (material.dispose leaves the shared texture alone)
}
function makeBeam(shadows) { const l = new THREE.SpotLight(0xfff0d8, 0, 80, 0.62, 0.6, 1.4); l.castShadow = !!shadows; l.name = 'lens-headlight'; return l; }
// one beam per scene for every lights: 'player' vehicle: made with the first one (so the shader light count never changes), carried by the driven one
function sharedBeam(scene, shadows) {
  let b = scene.userData.lensHeadlight;
  if (!b) { b = scene.userData.lensHeadlight = { light: makeBeam(shadows), owner: null, users: 0 }; scene.add(b.light, b.light.target); }
  b.users++; return b;
}
function releaseBeam(scene, b, api) {
  if (b.owner === api) { b.owner = null; b.light.intensity = 0; scene.add(b.light, b.light.target); }
  if (--b.users <= 0) { scene.remove(b.light, b.light.target); b.light.dispose(); delete scene.userData.lensHeadlight; }
}

export function createVehicle(opts = {}) {
  const kind = KINDS[opts.kind] ? opts.kind : 'jeep'; const K = KINDS[kind];
  const o = {
    heading: 0, occupied: 'auto', input: null, keyboard: true, mass: K.mass, power: K.power, maxSpeed: K.maxSpeed, grip: 1.05, steering: 0.6,
    gravity: 13, lights: 'player', lightsOn: 'auto', sky: null, headlightShadows: false, dust: true, surfaceAt: null, colliders: [], world: null, waterLevel: null,
    audio: null, engine: 'jeep', active: null, ui: null, shadows: true, raycast: null, color: K.color, ...opts,
  };
  if (o.lights === 'auto') o.lights = 'player';                         // the old meaning of 'auto' (on at night) is lightsOn now
  const gate = o.active || (o.ui ? () => o.ui.playing : null);
  const sus = { stiffness: 1.6, damping: 0.45, travel: K.travel, ...(opts.suspension || {}) };
  const { scene, heightAt } = o;
  if (!scene || typeof heightAt !== 'function') throw new Error('createVehicle needs { scene, heightAt(x, z) }');
  const input = o.input || createInput({ keyboard: o.keyboard });

  // ---- physical constants ---------------------------------------------------------------------------------------------------------------------------
  const m = o.mass, r = K.radius, rest = sus.travel, g = o.gravity;
  const mw = m / 4, kSpring = mw * (2 * Math.PI * sus.stiffness) ** 2, cDamp = 2 * sus.damping * Math.sqrt(kSpring * mw);
  const comH = rest - mw * g / kSpring + r;                         // centre of mass above the ground at rest
  const hb = K.wheelbase / 2, ht = K.track / 2;
  const Ib = new THREE.Vector3(m / 12 * (1.1 ** 2 + (2 * hb + 1.2) ** 2), m / 12 * ((2 * ht) ** 2 + (2 * hb + 1.2) ** 2), m / 12 * ((2 * ht) ** 2 + 1.1 ** 2));

  // ---- the model, built with the ground at y = 0, then hung so the centre of mass is the object's origin ---------------------------------------------
  const object = new THREE.Group(); object.name = 'lens-vehicle-' + kind;
  const model = new THREE.Group(); model.position.y = -comH; object.add(model);
  const geos = [], mats = [];
  const keep = (x, list) => (list.push(x), x);
  const paint = keep(new THREE.MeshPhysicalMaterial({ color: o.color, roughness: 0.45, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.3 }), mats);
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.7, metalness: 0.2 }), mats);
  const tube = keep(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.35, metalness: 0.6 }), mats);
  const chrome = keep(new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.15, metalness: 1 }), mats);
  const seatM = keep(new THREE.MeshStandardMaterial({ color: 0x2b2722, roughness: 0.9 }), mats);
  const rubber = keep(new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.92 }), mats);
  const rimM = keep(new THREE.MeshStandardMaterial({ color: kind === 'buggy' ? 0x222222 : 0x8a8d91, roughness: 0.35, metalness: 0.85 }), mats);
  const glass = keep(new THREE.MeshPhysicalMaterial({ color: 0x223038, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false }), mats);
  const lens = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 0, roughness: 0.1 }), mats);       // lamp housings: dim
  const tail = keep(new THREE.MeshStandardMaterial({ color: 0x5a0a08, emissive: 0xff0804, emissiveIntensity: 0.06, roughness: 0.3 }), mats);
  const headCore = keep(coreMaterial(0xfff1dc), mats), tailCore = keep(coreMaterial(0xff1408), mats);                                          // lamp cores: hot points
  const coreGeo = keep(new THREE.PlaneGeometry(1, 1), geos);
  const core = (m, x, y, z, size, back) => { const c = new THREE.Mesh(coreGeo, m); c.position.set(x, y, z); c.scale.setScalar(size); if (back) c.rotation.y = Math.PI;
    c.renderOrder = 11; model.add(c); return c; };                   // always drawn (black adds nothing): no shader compiles at the first brake
  const shadow = mesh => { mesh.castShadow = o.shadows; mesh.receiveShadow = o.shadows; return mesh; };
  const box = (w, h, d, mt, x, y, z, round = 0.04, parent = model) => {
    const geo = keep(round ? new RoundedBoxGeometry(w, h, d, 2, Math.min(round, w / 2.1, h / 2.1, d / 2.1)) : new THREE.BoxGeometry(w, h, d), geos);
    const me = shadow(new THREE.Mesh(geo, mt)); me.position.set(x, y, z); parent.add(me); return me;
  };
  const up = new THREE.Vector3(0, 1, 0);
  const bar = (a, b, rad = 0.035, mt = tube) => {                  // a tube between two points
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
    const me = shadow(new THREE.Mesh(keep(new THREE.CylinderGeometry(rad, rad, len, 10), geos), mt));
    me.position.copy(A).add(B).multiplyScalar(0.5); me.quaternion.setFromUnitVectors(up, B.clone().sub(A).normalize()); model.add(me); return me;
  };

  const archGeo = keep(new THREE.CylinderGeometry(r + 0.13, r + 0.13, K.tyre + 0.14, 18, 1, true, -0.35, Math.PI + 0.7), geos); archGeo.rotateZ(Math.PI / 2); // wheel-arch flares
  const archPaint = keep(paint.clone(), mats), archDark = keep(dark.clone(), mats); archPaint.side = archDark.side = THREE.DoubleSide;
  const L = { jeep: 4.0, buggy: 3.5, truck: 5.6 }[kind], floor = r + (kind === 'buggy' ? 0.2 : 0.26), bw = K.track - K.tyre - 0.1;
  const front = L / 2 - 0.05, backZ = -L / 2 + 0.1;
  let seatY = floor + 0.33, seatZ = -0.15, wheelZ = 0.45, cageTop = floor + 1.35;
  const headY = kind === 'truck' ? floor + 0.55 : floor + 0.38;
  if (kind === 'jeep') {
    box(bw, 0.56, 2.5, paint, 0, floor + 0.28, -0.4, 0.06);                    // the tub
    box(bw, 0.36, 1.3, paint, 0, floor + 0.38, 1.3, 0.06);                     // the hood
    box(bw * 0.9, 0.36, 0.05, paint, 0, floor + 0.34, front, 0.01);            // grille with its seven slots
    for (let i = -3; i <= 3; i++) box(0.06, 0.24, 0.02, dark, i * 0.11, floor + 0.36, front + 0.03, 0);
    box(bw + 0.02, 0.06, 0.06, dark, 0, floor + 0.57, 0.62, 0);                // windscreen frame and glass, leaning back
    const ws = new THREE.Group(); ws.position.set(0, floor + 0.58, 0.64); ws.rotation.x = -0.28; model.add(ws);
    box(bw, 0.05, 0.05, dark, 0, 0.55, 0, 0, ws); box(0.05, 0.55, 0.05, dark, bw / 2 - 0.03, 0.27, 0, 0, ws); box(0.05, 0.55, 0.05, dark, -bw / 2 + 0.03, 0.27, 0, 0, ws);
    box(bw - 0.1, 0.5, 0.01, glass, 0, 0.27, 0, 0, ws);
    for (const z of [-0.55, -1.55]) for (const s of [1, -1]) bar([s * (bw / 2 - 0.06), floor + 0.56, z], [s * (bw / 2 - 0.06), cageTop, z]);
    for (const z of [-0.55, -1.55]) bar([bw / 2 - 0.06, cageTop, z], [-bw / 2 + 0.06, cageTop, z]);
    for (const s of [1, -1]) { bar([s * (bw / 2 - 0.06), cageTop, -0.55], [s * (bw / 2 - 0.06), cageTop, -1.55]); bar([s * (bw / 2 - 0.06), cageTop, -0.55], [s * (bw / 2 - 0.03), floor + 1.1, 0.5]); }
    box(0.5, 0.5, 0.5, rubber, 0, floor + 0.55, backZ - 0.28, 0.2).scale.set(1, 1, 0.5); // spare wheel
  } else if (kind === 'buggy') {
    box(bw * 0.85, 0.4, 2.1, paint, 0, floor + 0.2, -0.3, 0.08);
    const nose = box(bw * 0.8, 0.22, 1.1, paint, 0, floor + 0.22, 1.15, 0.08); nose.rotation.x = 0.12;
    box(0.7, 0.4, 0.6, dark, 0, floor + 0.45, -1.35, 0.05);                    // the engine out back, two pipes
    for (const s of [1, -1]) bar([s * 0.18, floor + 0.4, -1.6], [s * 0.22, floor + 0.75, -1.85], 0.045, chrome);
    cageTop = floor + 1.35;
    for (const s of [1, -1]) {
      const x = s * (bw * 0.42);
      bar([x, floor + 0.3, -0.75], [x, cageTop, -0.7]); bar([x, cageTop, -0.7], [x * 0.95, cageTop, 0.15]); bar([x * 0.95, cageTop, 0.15], [x * 0.9, floor + 0.35, 1.0]);
      bar([x, cageTop, -0.7], [x * 0.8, floor + 0.55, -1.7]); bar([x, floor + 0.35, -0.75], [x, floor + 0.35, 1.0]);
    }
    bar([bw * 0.42, cageTop, -0.7], [-bw * 0.42, cageTop, -0.7]); bar([bw * 0.4, cageTop, 0.15], [-bw * 0.4, cageTop, 0.15]);
    seatY = floor + 0.25; seatZ = -0.2; wheelZ = 0.38;
  } else {
    box(bw, 0.6, 1.7, paint, 0, floor + 0.45, 1.85, 0.07);                     // the long hood
    box(bw * 0.9, 0.45, 0.05, chrome, 0, floor + 0.42, front, 0.01);
    box(bw + 0.04, 0.62, 1.55, paint, 0, floor + 0.46, 0.25, 0.07);            // cab: body, glass house, roof, pillars
    box(bw - 0.04, 0.55, 1.45, glass, 0, floor + 1.04, 0.22, 0.02);
    box(bw + 0.04, 0.07, 1.5, paint, 0, floor + 1.35, 0.2, 0.03);
    for (const [x, z] of [[1, 0.94], [-1, 0.94], [1, -0.52], [-1, -0.52]]) box(0.06, 0.6, 0.07, paint, x * (bw / 2 - 0.0), floor + 1.04, z, 0);
    box(bw + 0.04, 0.12, 2.45, paint, 0, floor + 0.12, -1.75, 0.03);           // the bed
    for (const s of [1, -1]) box(0.07, 0.48, 2.45, paint, s * (bw / 2 - 0.0), floor + 0.4, -1.75, 0.03);
    box(bw + 0.04, 0.48, 0.07, paint, 0, floor + 0.4, -2.95, 0.03);
    seatY = floor + 0.36; seatZ = 0.0; wheelZ = 0.62; cageTop = floor + 1.4;
  }
  box(bw * 0.95, 0.16, 0.25, dark, 0, floor + 0.58, wheelZ + 0.18, 0.03);       // dash
  box(1.0, 0.16, Math.abs(front - backZ) * 0.9, dark, 0, floor - 0.12, (front + backZ) / 2, 0);  // frame rails
  box(K.track + 0.15, 0.17, 0.2, dark, 0, floor - 0.02, front + 0.08, 0.03);      // bumpers
  box(K.track * 0.95, 0.17, 0.2, dark, 0, floor - 0.02, backZ - 0.06, 0.03);
  for (const s of [1, -1]) {                                                     // fenders over each axle
    for (const z of [hb, -hb]) { const a = shadow(new THREE.Mesh(archGeo, kind === 'buggy' ? archDark : archPaint)); a.position.set(s * ht, r + 0.1, z); model.add(a); }
    box(0.08, 0.06, K.wheelbase - r * 2.4, dark, s * (bw / 2 + 0.06), floor + 0.02, 0, 0);   // side step
    box(0.13, 0.08, 0.04, tail, s * (bw / 2 - 0.12), floor + 0.32, backZ - 0.18, 0.01);      // tail lights: housing + hot core
    core(tailCore, s * (bw / 2 - 0.12), floor + 0.32, backZ - 0.205, 0.2, true);
    for (const sx of [0.33, -0.33]) {                                          // seats
      box(0.46, 0.12, 0.46, seatM, sx, seatY - 0.06, seatZ, 0.05);
      const back = box(0.46, 0.6, 0.12, seatM, sx, seatY + 0.28, seatZ - 0.27, 0.05); back.rotation.x = -0.15;
    }
  }
  for (const s of [1, -1]) {
    const hl = shadow(new THREE.Mesh(keep(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 20), geos), lens)); hl.rotation.x = Math.PI / 2;
    hl.position.set(s * bw * 0.36, headY, front + 0.03); model.add(hl);
    const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(0.105, 0.016, 8, 24), geos), chrome); ring.position.copy(hl.position); ring.position.z += 0.03; model.add(ring);
    core(headCore, hl.position.x, headY, front + 0.065, 0.42);
  }
  // the beam: ONE SpotLight centred between the lamps (a light costs in every lit shader all day, even dark): this vehicle's own (lights: true) or the
  // scene's shared one while this is the player's vehicle (lights: 'player'). Its intensity fades; its visibility never toggles (that recompiles materials).
  const beamPos = new THREE.Vector3(0, headY, front + 0.12), beamAim = new THREE.Vector3(0, -1.5, front + 22);
  const shared = o.lights === 'player' ? sharedBeam(scene, o.headlightShadows) : null;
  const ownBeam = o.lights === true ? makeBeam(o.headlightShadows) : null;
  if (ownBeam) { ownBeam.position.copy(beamPos); ownBeam.target.position.copy(beamAim); model.add(ownBeam, ownBeam.target); }
  const steerWheel = new THREE.Group(); steerWheel.position.set(0.33, seatY + 0.42, wheelZ); steerWheel.rotation.x = -0.5; model.add(steerWheel);
  steerWheel.add(new THREE.Mesh(keep(new THREE.TorusGeometry(0.17, 0.02, 8, 28), geos), tube));
  const spokeGeo = keep(new THREE.BoxGeometry(0.32, 0.025, 0.02), geos); steerWheel.add(new THREE.Mesh(spokeGeo, tube));
  const steerSpin = steerWheel.children[0];
  // the driver's seat: where a lens character's feet go so it sits on the cushion with its hands on the wheel
  const seat = new THREE.Object3D(); seat.position.set(0.33, seatY + 0.08 - 0.95, seatZ - 0.02); model.add(seat);

  // ---- wheels: one shared tyre geometry (rounded lathe + tread blocks), rim with spokes --------------------------------------------------------------
  const tw = K.tyre;
  const prof = []; for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + Math.PI * i / 12; prof.push(new THREE.Vector2(r * 0.66 + r * 0.3 * Math.cos(a), (tw / 2) * Math.sin(a))); }
  prof.unshift(new THREE.Vector2(r * 0.6, -tw / 2)); prof.push(new THREE.Vector2(r * 0.6, tw / 2));
  const tyreParts = [new THREE.LatheGeometry(prof, 36)];
  for (let i = 0; i < 26; i++) { const b = new THREE.BoxGeometry(0.08, tw * 0.44, 0.035); b.translate(0, (i % 2 ? 1 : -1) * tw * 0.2, r * 0.975); b.rotateY((i / 26) * Math.PI * 2); tyreParts.push(b); }
  tyreParts.forEach(p => p.deleteAttribute('uv'));
  const tyreGeo = keep(mergeGeometries(tyreParts), geos); tyreGeo.rotateZ(Math.PI / 2);
  tyreParts.forEach(p => p.dispose());
  const rimGeo = keep(new THREE.CylinderGeometry(r * 0.6, r * 0.6, tw * 0.7, 24, 1, true), geos); rimGeo.rotateZ(Math.PI / 2);
  const discGeo = keep(new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.03, 24), geos); discGeo.rotateZ(Math.PI / 2);
  const hubGeo = keep(new THREE.CylinderGeometry(r * 0.16, r * 0.18, 0.1, 12), geos); hubGeo.rotateZ(Math.PI / 2);
  const spoke = keep(new THREE.BoxGeometry(0.04, r * 1.05, 0.07), geos);
  const wheels = [];
  for (const [x, z] of [[ht, hb], [-ht, hb], [ht, -hb], [-ht, -hb]]) {
    const steer = new THREE.Group(); steer.position.set(x, 0, z); object.add(steer);
    const spin = new THREE.Group(); steer.add(spin);
    const out = Math.sign(x);
    spin.add(shadow(new THREE.Mesh(tyreGeo, rubber)), shadow(new THREE.Mesh(rimGeo, rimM)));
    const disc = new THREE.Mesh(discGeo, rimM); disc.position.x = out * tw * 0.12; spin.add(disc);
    const hub = new THREE.Mesh(hubGeo, chrome); hub.position.x = out * tw * 0.22; spin.add(hub);
    for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(spoke, rimM); sp.position.x = out * tw * 0.18; sp.rotation.x = i * Math.PI * 2 / 5; spin.add(sp); }
    wheels.push({ x, z, front: z > 0, left: x > 0, steer, spin, comp: 0, contact: false, angle: 0, spinVel: 0, point: new THREE.Vector3(), slip: 0 });
  }
  scene.add(object);

  // ---- state ----------------------------------------------------------------------------------------------------------------------------------------
  const position = object.position, quaternion = object.quaternion, velocity = new THREE.Vector3(), angularVelocity = new THREE.Vector3();
  const p0 = opts.position; position.set(Array.isArray(p0) ? p0[0] : p0?.x || 0, 0, Array.isArray(p0) ? p0[2] : p0?.z || 0);
  let driver = null, steerA = 0, airTime = 0, maxFall = 0, upsideT = 0, wasOccupied = false, sun = null, dome = null, sunLookT = 0, night = false, lampK = 0, crashT = 0, voice = null, voiceOn = false, mainEngine = false;
  const api = {
    object, position, quaternion, velocity, angularVelocity, kind, isVehicle: true, input, seat, wheels,
    heading: o.heading, speed: 0, kmh: 0, rpm: 0, throttle: 0, brake: 0, steer: 0, grounded: true, airTime: 0, impact: 0, lightsOn: false, surface: 1,
    cameraHeight: kind === 'truck' ? 1.5 : 1.2, cameraDistance: K.cam, radius: ht + 0.25, halfLength: hb * 0.8,   // two circles of radius at +-halfLength: what characters bump into
    get occupied() { return !!driver || selfDriven(); }, get driver() { return driver; }, get isPlayer() { return isPlayer(); },
    update, setDriver, setLights, reset, dispose,
  };
  (scene.userData.lensVehicles ||= []).push(api);
  function selfDriven() { return o.occupied === true || (o.occupied === 'auto' && !(scene.userData.lensCharacters && scene.userData.lensCharacters.length)); }
  function setDriver(ch) { driver = ch || null; return true; }
  function isPlayer() { return !!driver || (o.occupied === 'auto' && selfDriven()); }   // code-driven traffic (occupied: true) is not the player
  function setLights(on) { o.lightsOn = on; }
  function claimBeam() {                                              // the shared beam moves to this vehicle (re-parenting does not recompile anything)
    shared.owner = api; shared.light.intensity = 0; shared.light.position.copy(beamPos); shared.light.target.position.copy(beamAim); model.add(shared.light, shared.light.target);
  }
  function reset(x = position.x, z = position.z, heading = api.heading) {
    position.set(x, groundRay(x, z) + comH + 0.3, z); quaternion.setFromAxisAngle(up, heading);
    velocity.set(0, 0, 0); angularVelocity.set(0, 0, 0); wheels.forEach(w => { w.comp = rest - mw * g / kSpring; });
  }
  const groundRay = (x, z) => heightAt(x, z);
  reset(position.x, position.z, o.heading);

  // scratch: no allocations per frame
  const R = new THREE.Matrix3(), qInv = new THREE.Quaternion(), U = new THREE.Vector3(), F = new THREE.Vector3(), Lf = new THREE.Vector3(), Fsum = new THREE.Vector3(), Tsum = new THREE.Vector3();
  const mount = new THREE.Vector3(), cp = new THREE.Vector3(), n = new THREE.Vector3(), wf = new THREE.Vector3(), ws = new THREE.Vector3(), vp = new THREE.Vector3();
  const arm = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), down = new THREE.Vector3();
  const corners = []; { const cy0 = floor - 0.2 - comH, cy1 = cageTop - comH, cw = bw / 2, cz = L / 2; for (const y of [cy0, cy1]) for (const x of [cw, -cw]) for (const z of [cz, -cz]) corners.push(new THREE.Vector3(x, y, z)); }

  const ctl = { drive: 0, brake: 0, handbrake: false, parked: true }, comps = [0, 0, 0, 0], ends = [hb * 0.8, -hb * 0.8];
  const normalAt = (x, z, out) => { const e = 0.4; return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize(); };
  function rayDown(origin, dir, max) {                                // distance along dir (pointing down-ish) to the ground
    if (o.raycast) { const d = o.raycast(origin, dir, max); return d == null ? Infinity : d; }
    const dy = -dir.y; if (dy < 0.15) return Infinity;
    let t = (origin.y - heightAt(origin.x, origin.z)) / dy;
    for (let i = 0; i < 2; i++) { const px = origin.x + dir.x * t, pz = origin.z + dir.z * t, py = origin.y + dir.y * t; t += (py - heightAt(px, pz)) / dy; }
    if (o.world) { const hit = o.world.raycast(origin, dir, Math.min(t, max), { ground: false }); if (hit && hit.distance < t) t = hit.distance; }   // kerbs, platforms
    return t;
  }
  function addForce(f, at) { Fsum.add(f); arm.subVectors(at, position); Tsum.add(tmp.crossVectors(arm, f)); }

  function physics(h, ctl) {
    Fsum.set(0, -m * g, 0); Tsum.set(0, 0, 0);
    U.set(0, 1, 0).applyQuaternion(quaternion); F.set(0, 0, 1).applyQuaternion(quaternion); Lf.set(1, 0, 0).applyQuaternion(quaternion);
    down.copy(U).negate();
    let contacts = 0;
    comps.fill(0);
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      mount.set(w.x, 0, w.z).applyQuaternion(quaternion).add(position);
      const t = rayDown(mount, down, rest + r + 0.05);
      w.dist = t;
      if (t >= rest + r) { w.contact = false; w.comp = 0; w.slip = 0; continue; }
      contacts++; w.contact = true;
      const comp = rest + r - t, compVel = (comp - w.comp) / h; w.comp = comp; comps[i] = comp;
      let fs = kSpring * comp + cDamp * compVel;
      if (comp > rest * 0.85) fs += kSpring * 6 * (comp - rest * 0.85);          // bump stop
      fs = Math.max(0, fs);
      cp.copy(mount).addScaledVector(down, t);
      w.point.copy(cp);
      addForce(tmp2.copy(U).multiplyScalar(fs), cp);
      // tyre: forward along the wheel's heading on the ground plane, sideways across it
      normalAt(cp.x, cp.z, n);
      const a = w.front ? w.angle : 0;
      wf.copy(F).multiplyScalar(Math.cos(a)).addScaledVector(Lf, -Math.sin(a));  // a > 0 steers right (toward -X)
      wf.addScaledVector(n, -wf.dot(n)).normalize(); ws.crossVectors(n, wf);
      arm.subVectors(cp, position); vp.crossVectors(angularVelocity, arm).add(velocity);
      const vLong = vp.dot(wf), vLat = vp.dot(ws);
      const locked = ctl.parked || (ctl.handbrake && !w.front);
      let fx = 0;
      if (locked) fx = -vLong * mw / h * 0.5;
      else {
        fx += ctl.drive / 4 - vLong * 12;
        if (ctl.drive === 0 && ctl.brake === 0) fx -= Math.sign(vLong) * Math.min(m * 1.6 / 4, Math.abs(vLong) * mw / h * 0.5); // engine braking: coasts to a stop
        if (ctl.brake > 0) fx -= Math.sign(vLong) * Math.min(ctl.brake * m * 2.4, Math.abs(vLong) * mw / h * 0.5);
      }
      let fy = -vLat * mw / h * 0.5;
      const maxF = o.grip * fs * (ctl.handbrake && !w.front ? 0.42 : 1);
      const mag = Math.hypot(fx, fy);
      w.slip = mag > maxF ? Math.min(1, (mag - maxF) / (maxF + 1)) + Math.min(1, Math.abs(vLat) / 6) : Math.min(1, Math.abs(vLat) / 8);
      if (mag > maxF) { fx *= maxF / mag; fy *= maxF / mag; }
      addForce(tmp2.copy(wf).multiplyScalar(fx).addScaledVector(ws, fy), cp);
      w.spinVel = locked ? 0 : vLong / r + (w.slip > 0.5 && ctl.drive ? Math.sign(ctl.drive) * 8 : 0);
    }
    // anti-roll bars: the side that compresses more pushes back
    for (const [a, b] of AXLES) {
      if (!wheels[a].contact || !wheels[b].contact) continue;
      const f = kSpring * 0.9 * (comps[a] - comps[b]);
      mount.set(wheels[a].x, 0, wheels[a].z).applyQuaternion(quaternion).add(position); addForce(tmp2.copy(U).multiplyScalar(f), mount);
      mount.set(wheels[b].x, 0, wheels[b].z).applyQuaternion(quaternion).add(position); addForce(tmp2.copy(U).multiplyScalar(-f), mount);
    }
    // the body itself against the ground (a roll, a nose-dive into a bank)
    for (const c of corners) {
      cp.copy(c).applyQuaternion(quaternion).add(position);
      const gy = heightAt(cp.x, cp.z); if (cp.y >= gy) continue;
      normalAt(cp.x, cp.z, n); arm.subVectors(cp, position); vp.crossVectors(angularVelocity, arm).add(velocity);
      const vn = vp.dot(n), fn = Math.max(0, m * ((gy - cp.y) * 160 - vn * 14)) / 4;
      tmp2.copy(vp).addScaledVector(n, -vn); const vt = tmp2.length();
      if (vt > 1e-3) tmp2.multiplyScalar(-Math.min(m * 2, 0.7 * fn / vt));
      addForce(tmp2.addScaledVector(n, fn), cp);
    }
    // air drag, water
    const sp = velocity.length(); Fsum.addScaledVector(velocity, -0.42 * sp);
    if (o.waterLevel != null && position.y < o.waterLevel) { const depth = Math.min(1.5, o.waterLevel - position.y); Fsum.y += m * g * depth * 0.7; Fsum.addScaledVector(velocity, -m * 1.2); }
    // integrate: linear, then angular through the body-space inertia
    velocity.addScaledVector(Fsum, h / m);
    qInv.copy(quaternion).invert(); tmp.copy(Tsum).applyQuaternion(qInv); tmp.set(tmp.x / Ib.x, tmp.y / Ib.y, tmp.z / Ib.z).applyQuaternion(quaternion);
    angularVelocity.addScaledVector(tmp, h).multiplyScalar(Math.exp(-(contacts ? 0.3 : 0.8) * h));
    const x0 = position.x, z0 = position.z;
    position.addScaledVector(velocity, h);
    const ox = angularVelocity.x * h * 0.5, oy = angularVelocity.y * h * 0.5, oz = angularVelocity.z * h * 0.5, q = quaternion;
    q.set(q.x + ox * q.w + oy * q.z - oz * q.y, q.y + oy * q.w + oz * q.x - ox * q.z, q.z + oz * q.w + ox * q.y - oy * q.x, q.w - ox * q.x - oy * q.y - oz * q.z).normalize();
    collide();
    if (o.world) collideWorld(x0, z0);
    return contacts;
  }

  function collide() {                                                // two circles along the body against spheres and boxes
    for (const c of o.colliders) for (const zo of ends) {
      tmp.set(0, 0, zo).applyQuaternion(quaternion).add(position); const rad = ht + 0.25;
      let nx, nz, pen;
      if (c.min && c.max) {
        if (tmp.y - comH > c.max.y - 0.3 || tmp.y + 1.5 < c.min.y) continue;
        const cx = THREE.MathUtils.clamp(tmp.x, c.min.x, c.max.x), cz = THREE.MathUtils.clamp(tmp.z, c.min.z, c.max.z), d = Math.hypot(tmp.x - cx, tmp.z - cz);
        if (d >= rad) continue; nx = d > 1e-4 ? (tmp.x - cx) / d : 1; nz = d > 1e-4 ? (tmp.z - cz) / d : 0; pen = rad - d;
      } else if (c.center) {
        if (Math.abs(tmp.y - c.center.y) > c.radius + 1) continue;
        const dx = tmp.x - c.center.x, dz = tmp.z - c.center.z, d = Math.hypot(dx, dz);
        if (d >= rad + c.radius) continue; nx = d > 1e-4 ? dx / d : 1; nz = d > 1e-4 ? dz / d : 0; pen = rad + c.radius - d;
      } else continue;
      position.x += nx * pen; position.z += nz * pen;
      const vn = velocity.x * nx + velocity.z * nz;
      if (vn < 0) { velocity.x -= nx * vn * 1.3; velocity.z -= nz * vn * 1.3; if (-vn > 4) api.impact = Math.max(api.impact, -vn * 0.6); angularVelocity.y *= 0.6; }
    }
  }

  // the body (two circles along it, from the ground to the cage top) against the collision world: walked from where this step started in pieces no
  // longer than 40% of a circle's radius, so nothing is skipped at any speed; each contact is an impulse at the contact point (restitution 0.15,
  // friction 0.35): a head-on hit stops the vehicle dead with a small bounce, an off-centre one spins it, a glancing one scrapes along
  const wpos = new THREE.Vector3(), bodyH = cageTop + 0.1;
  function collideWorld(x0, z0) {
    const tx = position.x, tz = position.z, rad = ht + 0.25;
    const k = Math.min(24, Math.ceil(Math.hypot(tx - x0, tz - z0) / (rad * 0.4)) || 1);
    for (let i = 1; i <= k; i++) {
      if (k > 1) { position.x = x0 + (tx - x0) * i / k; position.z = z0 + (tz - z0) * i / k; }
      let hitAny = false;
      for (const zo of ends) {
        tmp.set(0, 0, zo).applyQuaternion(quaternion).add(position);
        const ex = tmp.x, ez = tmp.z;
        wpos.set(ex, tmp.y - comH, ez);
        const res = o.world.resolveCircle(wpos, rad, bodyH, { step: 0.35 });
        if (!res.hit) continue;
        hitAny = true;
        position.x += wpos.x - ex; position.z += wpos.z - ez;
        const nx = res.normal.x, nz = res.normal.z, rxx = ex - position.x - nx * rad, rzz = ez - position.z - nz * rad;   // contact point from the centre
        const wy = angularVelocity.y, vcx = velocity.x + wy * rzz, vcz = velocity.z - wy * rxx, vn = vcx * nx + vcz * nz;
        if (vn >= 0) continue;
        const rn = rzz * nx - rxx * nz, j = -(1.15 * vn) / (1 / m + rn * rn / Ib.y);
        velocity.x += nx * j / m; velocity.z += nz * j / m; angularVelocity.y += j * rn / Ib.y;
        const tvx = vcx - nx * vn, tvz = vcz - nz * vn, vt = Math.hypot(tvx, tvz);
        if (vt > 1e-3) {
          const rt = (rzz * -tvx - rxx * -tvz) / vt, jt = Math.min(0.35 * j, vt / (1 / m + rt * rt / Ib.y));
          velocity.x -= tvx / vt * jt / m; velocity.z -= tvz / vt * jt / m; angularVelocity.y += jt * rt / Ib.y;
        }
        if (-vn > 3) { api.impact = Math.max(api.impact, -vn * 0.6); angularVelocity.addScaledVector(tmp2.set(1, 0, 0).applyQuaternion(quaternion), Math.sign(zo) * Math.min(1.2, -vn * 0.04)); }   // the nose (or tail) dips
      }
      if (hitAny) break;                                                // stopped at the first contact on the way
    }
  }

  function update(dt) {
    dt = Math.min(dt, 0.1);
    api.impact = 0;
    const occupied = api.occupied;
    const live = (!gate || gate()) && !(driver && driver.active === false);   // a menu is up: the pedals read as released, the vehicle coasts to a stop
    const inp = !occupied ? null : !live ? IDLE : driver ? driver.input : input;
    // the controls, once per frame
    F.set(0, 0, 1).applyQuaternion(quaternion);
    const vLong = velocity.dot(F), aspd = Math.abs(vLong);
    const fwd = inp ? inp.forward : 0, right = inp ? inp.right : 0, boost = inp && inp.run ? 1.3 : 1;
    let throttle = 0, brake = 0;
    if (fwd > 0) { if (vLong < -1) brake = fwd; else throttle = fwd; }
    else if (fwd < 0) { if (vLong > 1) brake = -fwd; else throttle = fwd * 0.6; }
    else if (inp && aspd < 3) brake = 0.5;                       // no pedal and slow: ease to a stop and hold, even on a slope
    const limit = throttle >= 0 ? o.maxSpeed * (boost > 1 ? 1.15 : 1) : 9;
    const engine = Math.min(K.force * boost, o.power * boost / Math.max(aspd, 1)) * THREE.MathUtils.clamp((limit - aspd) / 4, 0, 1);
    const maxSteer = THREE.MathUtils.lerp(o.steering, 0.13, THREE.MathUtils.smoothstep(aspd, 2, 30));
    steerA = THREE.MathUtils.lerp(steerA, right * maxSteer, 1 - Math.exp(-(right ? 7 : 10) * dt));
    ctl.drive = throttle * engine; ctl.brake = brake; ctl.handbrake = !!(inp && inp.jump); ctl.parked = !inp || (fwd === 0 && aspd < 0.5); // held still when nobody presses
    wheels.forEach(w => { w.angle = w.front ? steerA : 0; });

    const steps = Math.ceil(dt / (1 / 120)), h = dt / steps;
    let contacts = 0;
    for (let i = 0; i < steps; i++) contacts = physics(h, ctl);

    // air time, landings, rolling over
    if (contacts === 0) { airTime += dt; maxFall = Math.max(maxFall, -velocity.y); }
    else { if (airTime > 0.25 && maxFall > 3) api.impact = Math.max(api.impact, maxFall); airTime = 0; maxFall = 0; }
    U.set(0, 1, 0).applyQuaternion(quaternion);
    upsideT = U.y < 0.35 && velocity.length() < 3 ? upsideT + dt : 0;
    if (upsideT > 2.2) { reset(position.x, position.z, api.heading); upsideT = 0; }

    // what the rest of the game reads
    F.set(0, 0, 1).applyQuaternion(quaternion);
    api.heading = Math.atan2(F.x, F.z);
    api.speed = velocity.dot(F); api.kmh = api.speed * 3.6;
    api.throttle = Math.abs(throttle); api.brake = brake; api.steer = steerA; api.grounded = contacts > 0; api.airTime = airTime;
    const gearTop = [8, 15, 23, 31, 40]; let lo = 0; let gi = 0; while (gi < 4 && aspd > gearTop[gi]) lo = gearTop[gi++];
    const rpmT = THREE.MathUtils.clamp(0.12 + (aspd - lo) / (gearTop[gi] - lo) * 0.78 + (aspd < 1 ? api.throttle * 0.35 : 0) + (contacts ? 0 : api.throttle * 0.3), 0.1, 1);
    api.rpm += (rpmT - api.rpm) * (1 - Math.exp(-8 * dt));

    // the wheels you see: steer, spin, ride the suspension
    for (const w of wheels) {
      const ext = w.contact ? THREE.MathUtils.clamp(w.dist - r, 0.04, rest) : rest;
      w.steer.position.y = THREE.MathUtils.lerp(w.steer.position.y || -ext, -ext, w.contact ? 1 : 1 - Math.exp(-12 * dt));
      w.steer.rotation.y = -w.angle;
      if (!w.contact) w.spinVel = THREE.MathUtils.lerp(w.spinVel, throttle * 30, 1 - Math.exp(-dt));
      w.spin.rotation.x = (w.spin.rotation.x + w.spinVel * dt) % (Math.PI * 2);
    }
    steerSpin.rotation.z = -steerA * 2.5; steerWheel.children[1].rotation.z = -steerA * 2.5;

    // lamps: night comes from the sun's elevation (sky time), never from light intensity (rain dims the sun at noon); everything fades, nothing toggles
    sunLookT -= dt;
    if (sunLookT <= 0) { sunLookT = 2; sun = scene.getObjectByName('lens-sun') || null; dome = o.sky ? null : scene.getObjectByName('lens-sky') || null; }
    const sunDir = o.sky ? o.sky.sunDirection : dome && dome.material.uniforms && dome.material.uniforms.uSun ? dome.material.uniforms.uSun.value : null;
    if (sunDir) night = sunDir.y < (night ? 0.1 : 0.04);                // hysteresis: dusk does not flicker them
    const player = isPlayer();
    const on = api.lightsOn = o.lightsOn === 'auto' ? night && occupied : !!o.lightsOn;
    lampK += ((on ? 1 : 0) - lampK) * (1 - Math.exp(-6 * dt));
    const braking = brake > 0 || (ctl.handbrake && aspd > 1), bright = braking ? 1 : 0.6 * lampK;
    lens.emissiveIntensity = 0.3 * lampK; headCore.color.copy(headCore.userData.base).multiplyScalar(12 * lampK);
    tail.emissiveIntensity = 0.06 + (braking ? 0.45 : 0.24 * lampK); tailCore.color.copy(tailCore.userData.base).multiplyScalar(9 * bright);
    if (shared && player && shared.owner !== api) claimBeam();
    const beam = ownBeam || (shared && shared.owner === api ? shared.light : null);
    if (beam) beam.intensity = BEAM * lampK;
    if (dust) dust.update(dt);

    // sound: the player's vehicle is THE engine (audio.engine); other driven vehicles get a voice of their own; crashes and hard landings clank
    const au = o.audio;
    if (au) {
      const spd = Math.abs(api.speed);
      if (au.engine && player && occupied) { mainEngine = true; au.engineVoice ? au.engine({ kind: o.engine, speed: spd, throttle: api.throttle, position, rpm: api.rpm }) : au.engine(spd, api.throttle, position, api.rpm); }
      else if (mainEngine && au.engine) { mainEngine = false; au.engine(null); }
      if (au.engineVoice && occupied && !player) { voice ||= au.engineVoice(o.engine, { position }); voice.set(spd, api.throttle, api.rpm, position); voiceOn = true; }
      else if (voice && voiceOn) { voice.silence(); voiceOn = false; }
      crashT -= dt;
      if (api.impact > 3 && crashT <= 0 && au.sfx && au.sfx.play) { crashT = 0.25; au.sfx.play('impact-metal', { at: position, volume: Math.min(1, api.impact / 8) }); }
    }
    wasOccupied = occupied;
    if (driver && driver.followSeat) driver.followSeat();
  }

  // ---- dust: soft lit puffs from the wheels when moving fast or sliding ---------------------------------------------------------------------------
  const dust = o.dust ? (() => {
    const N = 500, pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), age = new Float32Array(N).fill(1), life = new Float32Array(N).fill(1), size = new Float32Array(N), alpha = new Float32Array(N);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(0.6, 0.5, 0.38) }, uScale: { value: 500 }, uMaxPx: { value: 40 } }]),
      vertexShader: `attribute float aSize; attribute float aAlpha; uniform float uScale; uniform float uMaxPx; varying float vA;
        #include <fog_pars_vertex>
        void main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          float px = aSize * uScale / max(-mvPosition.z, 0.1);
          gl_PointSize = min(px, uMaxPx);                                    // never a blob bigger than 8% of the screen height
          vA = aAlpha * smoothstep(1.5, 4.5, length(mvPosition.xyz)) * min(1.0, uMaxPx / max(px, 1.0) * 1.5); // gone within ~4 m of the lens: no smear
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform vec3 uColor; varying float vA;
        #include <fog_pars_fragment>
        void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float d = dot(p, p); if (d > 1.0) discard;
          gl_FragColor = vec4(uColor * (0.85 + 0.15 * p.y), (1.0 - d) * (1.0 - d) * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 10; scene.add(pts);
    const dbs = new THREE.Vector2(), base = new THREE.Color(0.62, 0.52, 0.4), tint = new THREE.Color(), white = new THREE.Color(1, 1, 1);
    pts.onBeforeRender = (renderer, _s, camera) => { renderer.getDrawingBufferSize(dbs); mat.uniforms.uScale.value = dbs.y * 0.5 * camera.projectionMatrix.elements[5]; mat.uniforms.uMaxPx.value = dbs.y * 0.08; };
    // loose ground only: the surface under each wheel is asked a few times a second (one wheel a frame)
    const terrainOf = () => scene.userData.lensTerrain;
    const surfaceAt = (x, z) => { const t = terrainOf(), f = o.surfaceAt || (t && t.biomeAt); if (!f) return 1; const v = f(x, z); return typeof v === 'number' ? v : DUST[v] ?? 0.5; };
    let ask = 0;
    let next = 0, acc = 0;
    return {
      update(dt) {
        const day = sun ? THREE.MathUtils.clamp(sun.intensity / 3.2, 0.06, 1) : 1;
        mat.uniforms.uColor.value.copy(base).multiplyScalar(0.3 + 0.9 * day);
        if (sun) mat.uniforms.uColor.value.multiply(tint.copy(sun.color).lerp(white, 0.5));
        const aw = wheels[ask = (ask + 1) % wheels.length]; aw.loose = surfaceAt(aw.point.x, aw.point.z);
        let sum = 0; for (const w of wheels) sum += w.loose ?? 1; api.surface = sum / wheels.length;
        for (const w of wheels) {
          if (!w.contact || !(w.loose ?? 1)) continue;
          const rate = (THREE.MathUtils.clamp((Math.abs(api.speed) - 3) / 14, 0, 1) * 22 + w.slip * 45) * (w.loose ?? 1);
          acc += rate * dt;
          while (acc >= 1) {
            acc -= 1; const i = next; next = (next + 1) % N;
            pos[i * 3] = w.point.x + (Math.random() - 0.5) * 0.4; pos[i * 3 + 1] = w.point.y + 0.15; pos[i * 3 + 2] = w.point.z + (Math.random() - 0.5) * 0.4;
            vel[i * 3] = velocity.x * 0.25 + (Math.random() - 0.5) * 1.6; vel[i * 3 + 1] = 0.6 + Math.random() * 1.2; vel[i * 3 + 2] = velocity.z * 0.25 + (Math.random() - 0.5) * 1.6;
            age[i] = 0; life[i] = 1.4 + Math.random() * 1.6;
          }
        }
        for (let i = 0; i < N; i++) {
          if (age[i] >= life[i]) { alpha[i] = 0; size[i] = 0; continue; }
          age[i] += dt; const k = age[i] / life[i], drag = Math.exp(-1.6 * dt);
          vel[i * 3] *= drag; vel[i * 3 + 1] = vel[i * 3 + 1] * drag - 0.15 * dt; vel[i * 3 + 2] *= drag;
          pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
          size[i] = 0.5 + 2.4 * Math.sqrt(k); alpha[i] = 0.32 * Math.min(1, k * 8) * (1 - k);
        }
        geo.attributes.position.needsUpdate = geo.attributes.aSize.needsUpdate = geo.attributes.aAlpha.needsUpdate = true;
      },
      dispose() { scene.remove(pts); geo.dispose(); mat.dispose(); },
    };
  })() : null;

  function dispose() {
    if (shared) releaseBeam(scene, shared, api);
    if (voice) voice.stop();
    scene.remove(object); geos.forEach(x => x.dispose()); mats.forEach(x => x.dispose()); if (dust) dust.dispose();
    if (!o.input) input.dispose();
    const l = scene.userData.lensVehicles; if (l) l.splice(l.indexOf(api), 1);
    if (o.audio && o.audio.engine && mainEngine) o.audio.engine(null);
  }
  return api;
}
