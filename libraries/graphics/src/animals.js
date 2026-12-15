/**
 * lens-graphics/animals.js: HD procedural animals and creatures with behaviour, for open worlds, for three.js r160 and later.
 *
 * Every animal is sculpted like clay from an anatomical body plan (soft blended shapes on a real skeleton: spine, neck, skull, jaw, ears, eyes, tail, four
 * legs with shoulder, elbow, carpus, fetlock / hip, stifle, hock), meshed into ONE watertight skinned surface (smooth normals from the shape field, baked
 * crease AO), weighted from the same shapes, and coated per vertex (countershading, saddles, socks, blazes, masks, stripes, spots, rosettes, giraffe patches,
 * dapples, tabby, patches, scutes). Fur is a sheen + strand-bump material along the hair flow, plus fur shells (one instanced draw of 8-20 combed shells) on
 * furry species near the camera. Eyes have iris, limbal ring and the species' pupil (round, slit, horizontal bar) and look around; ears and tails are springs.
 * Motion is procedural: per-species gaits with real footfall phases (walk, trot, canter, transverse / rotary gallop, pace, bound/hop), speed blending,
 * foot IK on the ground, body pitch on slopes, leaning into turns, nods; poses: graze, drink, sniff, sit, lie (folded or sphinx), sleep, scratch, howl, rear,
 * beg, alert. Behaviour: wander, graze, herd after a leader, flee the player inside a radius, drink at water, sleep at night, predators hunt prey, pets follow.
 * Birds (seagull, eagle, duck, swan, chicken) have real feathers and perch / walk / swim / take off / flap / glide / bank / land. Snakes slither on their own
 * trail; dolphins, whales and sharks swim with a travelling body wave (dolphins leap). createSwarm adds bees, dragonflies and fireflies (flock.js has flocks
 * of birds, bats, fish and butterflies). Animals of one species and variant share their mesh; three LODs swap by distance; far animals update less often.
 *
 *   import { createAnimal, createWildlife } from 'lens-graphics/animals.js';
 *   // after createTerrain({ scene, ... }) the animals find the ground and the sea by themselves (scene.userData.lensTerrain); else pass heightAt + waterLevel
 *   const world = createWildlife({ scene, sky, player: () => hero.position, area: { center: [0, 0], radius: 150 },
 *     groups: [{ species: 'horse', count: 6 }, { species: 'cow', count: 12 }, { species: 'deer', count: 5 }, { species: 'wolf', count: 3 },
 *              { species: 'seagull', count: 8, center: [shore.x, shore.z], radius: 30, altitude: 12 }] });   // gulls circling the shore: one line
 *   const dog = createAnimal({ scene, species: 'dog', breed: 'shepherd', position: [2, 0, 0], brain: 'pet', player: () => hero.position });
 *   const horse = createAnimal({ scene, species: 'horse', breed: 'bay', position: [6, 0, 0], brain: false });   // ridden: you steer it
 *   horse.mount('saddle').add(rider.object); horse.drive(13, 0.2);                                       // m/s (gallop) and turn rad/s; drive(null) hands back
 *   // every frame (camera drives LOD and fur; without it everything stays at full detail):
 *   world.update(dt, camera); dog.update(dt, camera); horse.update(dt, camera);
 *   world.collide(hero.position, 0.4);                                  // keeps the player out of the animals
 * Without a terrain: createAnimal({ scene, species: 'deer', heightAt: (x, z) => myGround(x, z) }); a missing scene, heightAt or camera console.warns the fix.
 * update(dt, camera) or update(dt, { camera, player, time, sky }). Unknown species warn and fall back to a dog.
 *
 * world (a collide.js world, e.g. shell.world; createWildlife passes its own): the animal is a body in it and moves through it swept, so walls, trunks,
 *   heroes and other animals are never passed into, and heroes bump into it.
 * createAnimal(options) (all optional but scene): species (ANIMAL_SPECIES: dog cat horse zebra cow deer wolf fox lion bear sheep goat pig boar rabbit elephant giraffe
 *   crocodile turtle frog dragon seagull eagle duck swan chicken snake python dolphin whale shark donkey alpaca; aliases pony stag doe fawn puppy kitten lioness bull calf husky
 *   shiba llama burro labrador...), engine ('procedural': the sculpted body even where the pack has the animal),
 *   breed / variant (animalVariants(species): dog shepherd labrador blacklab husky beagle dalmatian corgi retriever; cat tabby orange black tuxedo siamese grey;
 *   horse bay chestnut black grey palomino pinto buckskin pony; cow holstein angus hereford jersey highland; deer stag doe fawn whitetail; wolf grey timber arctic black;
 *   bear brown black polar; lion male female; sheep white blackface black; goat white brown pied; pig pink spotted black; default picked by seed),
 *   seed (1), position ([x, y, z]), heading (radians, 0 faces +Z), heightAt ((x, z) => ground y: feet plant on it), size (x the species size, default seeded +-4%),
 *   colors / coat ({ base, belly, back, points, muzzle, face, ears, tailTip, pattern, pColor, ... } overrides), detail ('auto' (LOD by distance) | 'high' (~50-80k
 *   triangles, fur shells on) | 'medium' (~10-20k) | 'low' (~3-5k)), fur (true: shells near the camera), shells (count: by quality tier 8 | 14 | 20), shadows (true),
 *   brain ('auto' wander/graze/herd/flee/sleep | 'pet' (follows options.player) | false: you drive it), player (Vector3 or () => Vector3), tame (false: never flees),
 *   fleeRadius (species: deer 22, horse 7, cow 3, dog 0...), wanderRadius, walkable ((x, z) => bool: props and water to avoid), water ((pos) => shore point to drink at),
 *   waterLevel (swimmers and water birds; land animals stop at the shore), sky (createSky(): sleep at night) or time (hours), quality (settings.js createQuality),
 *   birds: perches ([Vector3]), perch (start on it), flying (false), altitude, flyRadius, home ([x, z] the flight circles: flying birds without perches circle it); swimmers: depth, area ({ center: [x, z], radius }).
 * Returned: { object (Group: position on the ground, rotation.y = heading), mesh (SkinnedMesh), skeleton, bones ({ name: Bone }), species, variant, spec, height,
 *   length, radius, speed, velocity, heading, state (brain state), gait ('stand' | 'walk' | 'trot' | 'canter' | 'gallop'), collider ({ a, b (capsule ends), r, y0, y1 }),
 *   update(dt, { camera, player, time, sky }), drive(speed, turn) (manual control, e.g. riding; drive(null) hands back to the brain), goTo(x, z, speed), follow(target | null),
 *   flee(fromPoint), play(pose, seconds) ('sit' | 'lie' | 'sleep' | 'graze' | 'drink' | 'sniff' | 'scratch' | 'howl' | 'rear' | 'beg' | 'alert'), look(point | null),
 *   mount('saddle' | 'rider' | 'back' | 'head' | 'mouth' | 'stirrupL' | 'stirrupR') -> Object3D riding on the bones, head() -> Bone, setLOD(0 | 1 | 2), dispose() }.
 *   Birds add mode ('perch' | 'walk' | 'swim' | 'fly' | 'land'), takeOff(), land(point?), play('preen' | 'stretch' | 'call' | 'peck' | 'dabble').
 * createWildlife({ scene, heightAt, area ({ center: [x, z], radius } | { min: [x, z], max: [x, z] }), groups ([{ species, breed?, count, spread?, onWater?, perches?,
 *   flying?, center? ([x, z] where this group lives), radius? (its spread; birds circle it), altitude? (birds), options? }]: herd and pack species follow their first animal), player, sky | time, waterLevel or rules.waterAt(x, z), rules ({ walkable, maxSlope: 0.7,
 *   predators: true (wolves, lions, foxes hunt smaller prey), fleeScale: 1 }), detail, seed }) -> { animals, herds, add(species, options), colliders,
 *   update(dt, camera), collide(pos, radius) -> bool (pushes pos out of every animal), nearest(pos, maxDist, filter), remove(animal), dispose() }.
 *   Bodies are capsules nose to tail: each is placed clear of the others, steers off its neighbours, is pushed out of any it overlaps (resting too), and
 *   steps off when it stands pressed against another; with opts.world the world's swept move keeps them apart instead.
 * createHerd({ scene, species, breed, count: 12, heightAt, area, player, ... }) -> the same, with .leader.
 * createSwarm({ scene, kind: 'bees' | 'dragonflies' | 'fireflies', count (40 | 12 | 80), center, radius (4 | 8), heightAt, targets ([Vector3] flowers bees visit),
 *   size }) -> { mesh, positions, update(dt, camera), dispose() }.
 * Cost: a species variant builds once (~0.3-0.9 s for the 'high' mesh, ~0.1 s 'medium'); 30 herd animals + 10 heroes draw ~45 skinned calls with shadows.
 * Strongest (closest to AAA): dog, wolf, horse, deer, cat, bear, cow, seagull/eagle; solid: the other mammals, swan/duck/chicken, dolphin/shark/whale, snake.
 * Pack bodies (animal-pack.js): in a browser, horse (bay grey chestnut black palomino buckskin pinto), donkey, cow (hereford jersey angus holstein), bull, deer
 *   (stag doe fawn whitetail), alpaca / llama, wolf (grey timber arctic black), fox, husky and shiba wear HD animated models (Quaternius, CC0, in assets/animals/):
 *   clips blended by speed and pose, sit / lie / sleep / crouch folded onto them, breeds tinted (patches for pinto and holstein), a fur or hide coat (coat.js).
 *   Brain, steering, collider, mounts and update() are the same. The model loads: animal.ready resolves when it is on; read mesh / skeleton / bones after it
 *   (bones keep the sculpted names hips spine1 spine2 neck head jaw tail beside the model's own). animal.act('attack' | 'kick' | 'hit' | 'death' | 'jump')
 *   plays a one-shot (death holds). Other breeds (highland, shepherd, dalmatian ...) and other species keep the sculpted body; so does node (no document) and
 *   engine: 'procedural' (createAnimal or createWildlife). No breed asked: the seeded pick is one the pack has. If the model fails to load the sculpted body
 *   takes its place (riders on the mounts move over). animal.engine says which body it wears.
 */
import * as THREE from 'three';
import { groundedY } from './animator.js';
import { currentQuality } from './settings.js';
import { PACK, packBody } from './animal-pack.js';

// ---- small math -----------------------------------------------------------------------------------------------------------------------------------
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t, TAU = Math.PI * 2;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const frac = x => x - Math.floor(x);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const qE = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
function mulberry(seed) { let a = (Math.floor(seed * 2654435761) ^ 0x9e3779b9) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hashI = (i, j, k) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) & 0xffff) / 32767.5 - 1; };
function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = lerp(hashI(i, j, k), hashI(i + 1, j, k), u), b = lerp(hashI(i, j + 1, k), hashI(i + 1, j + 1, k), u);
  const c = lerp(hashI(i, j, k + 1), hashI(i + 1, j, k + 1), u), d = lerp(hashI(i, j + 1, k + 1), hashI(i + 1, j + 1, k + 1), u);
  return lerp(lerp(a, b, v), lerp(c, d, v), w);
}
const fbm = (x, y, z) => vnoise(x, y, z) * 0.6 + vnoise(x * 2.1 + 5, y * 2.1, z * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3 + 9, z * 4.3) * 0.1;
// cellular (worley) distance: F1 and F2 for spots, rosettes and giraffe patches
function worley(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let f1 = 9, f2 = 9;
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const I = i + a, J = j + b, K = k + c, px = I + 0.5 + 0.45 * hashI(I, J, K), py = J + 0.5 + 0.45 * hashI(J, K, I), pz = K + 0.5 + 0.45 * hashI(K, I, J);
    const d = Math.hypot(px - x, py - y, pz - z); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return [f1, f2];
}
const smin = (a, b, k) => { if (k <= 0) return a < b ? a : b; const h = Math.max(k - Math.abs(a - b), 0) / k; return (a < b ? a : b) - h * h * k * 0.25; };
const C3 = c => (c && c.isColor ? c.clone() : new THREE.Color(c));

// ---- SDF primitives (metres, animal space: +Z forward, +Y up, +X the animal's left) -------------------------------------------------------------------
// t 0 round cone a->b radii r1 r2, 1 ellipsoid c r q, 2 round box. o: k blend, sub, l layer, w (bone index | (x,y,z,add) => {}), clips [[nx,ny,nz,off]],
// noise [amp, freq], zone, fd (fur direction: default the cone's axis a->b, or toward the tail for ellipsoids), fl (fur length x), ws (weight softness x)
let PR = null;
class Prim {
  constructor() {
    this.t = 0; this.ax = 0; this.ay = 0; this.az = 0; this.bx = 0; this.by = 0; this.bz = 0; this.l2 = 1; this.rr = 0; this.a2 = 0; this.il2 = 1; this.r1 = 0; this.r2 = 0;
    this.cx = 0; this.cy = 0; this.cz = 0; this.m = null; this.rx = 1; this.ry = 1; this.rz = 1; this.rad = 0;
    this.k = 0.01; this.sub = false; this.l = 'fur'; this.w = 0; this.ws = 1; this.clips = null; this.na = 0; this.nf = 0; this.zone = ''; this.fd = null; this.fl = 1;
    this.x0 = 0; this.y0 = 0; this.z0 = 0; this.x1 = 0; this.y1 = 0; this.z1 = 0;
  }
}
function fin(fields, o, ext) {
  const P = Object.assign(new Prim(), fields);
  P.k = o.k ?? 0.01; P.sub = !!o.sub; P.l = o.l || 'fur'; P.w = o.w ?? 0; P.ws = o.ws ?? 1; P.clips = o.clips && o.clips.length ? o.clips : null;
  P.na = o.noise ? o.noise[0] : 0; P.nf = o.noise ? o.noise[1] : 0; P.zone = o.zone || ''; P.fl = o.fl ?? 1;
  P.fd = o.fd ? o.fd.clone().normalize() : (fields.t === 0 ? V(fields.bx, fields.by, fields.bz).normalize() : V(0, -0.25, -1).normalize());
  const m = P.na + Math.max(P.k, 0) + 0.002;
  P.x0 = ext[0] - m; P.y0 = ext[1] - m; P.z0 = ext[2] - m; P.x1 = ext[3] + m; P.y1 = ext[4] + m; P.z1 = ext[5] + m;
  PR.push(P); return P;
}
function cone(a, b, r1, r2, o = {}) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, l2 = Math.max(1e-10, bx * bx + by * by + bz * bz), rr = r1 - r2;
  return fin({ t: 0, ax: a.x, ay: a.y, az: a.z, bx, by, bz, l2, rr, a2: l2 - rr * rr, il2: 1 / l2, r1, r2 }, o,
    [Math.min(a.x - r1, b.x - r2), Math.min(a.y - r1, b.y - r2), Math.min(a.z - r1, b.z - r2), Math.max(a.x + r1, b.x + r2), Math.max(a.y + r1, b.y + r2), Math.max(a.z + r1, b.z + r2)]);
}
function rotM(q) { if (!q) return null; const m = new THREE.Matrix4().makeRotationFromQuaternion(q).elements; return [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]; }
function oriented(t, c, r, q, o, extra) {
  const m = rotM(q), ext = [0, 0, 0];
  for (let i = 0; i < 3; i++) ext[i] = m ? Math.abs(m[i] * r.x) + Math.abs(m[i + 3] * r.y) + Math.abs(m[i + 6] * r.z) : [r.x, r.y, r.z][i];
  return fin({ t, cx: c.x, cy: c.y, cz: c.z, m, rx: r.x, ry: r.y, rz: r.z, ...extra }, o, [c.x - ext[0], c.y - ext[1], c.z - ext[2], c.x + ext[0], c.y + ext[1], c.z + ext[2]]);
}
const ell = (c, r, q, o = {}) => oriented(1, c, V(Math.max(r.x, 1e-4), Math.max(r.y, 1e-4), Math.max(r.z, 1e-4)), q, o, {});
const rbox = (c, half, q, rad, o = {}) => oriented(2, c, half, q, o, { rad });
function primD(P, x, y, z, lazy) {
  let d;
  if (P.t === 0) {
    const pax = x - P.ax, pay = y - P.ay, paz = z - P.az, yy = pax * P.bx + pay * P.by + paz * P.bz, zz = yy - P.l2;
    const qx = pax * P.l2 - P.bx * yy, qy = pay * P.l2 - P.by * yy, qz = paz * P.l2 - P.bz * yy, x2 = qx * qx + qy * qy + qz * qz;
    const y2 = yy * yy * P.l2, z2 = zz * zz * P.l2, k = (P.rr > 0 ? 1 : P.rr < 0 ? -1 : 0) * P.rr * P.rr * x2;
    if ((zz > 0 ? 1 : zz < 0 ? -1 : 0) * P.a2 * z2 > k) d = Math.sqrt(x2 + z2) * P.il2 - P.r2;
    else if ((yy > 0 ? 1 : yy < 0 ? -1 : 0) * P.a2 * y2 < k) d = Math.sqrt(x2 + y2) * P.il2 - P.r1;
    else d = (Math.sqrt(x2 * P.a2 * P.il2) + yy * P.rr) * P.il2 - P.r1;
  } else {
    let lx = x - P.cx, ly = y - P.cy, lz = z - P.cz; const m = P.m;
    if (m) { const tx = m[0] * lx + m[1] * ly + m[2] * lz, ty = m[3] * lx + m[4] * ly + m[5] * lz, tz = m[6] * lx + m[7] * ly + m[8] * lz; lx = tx; ly = ty; lz = tz; }
    if (P.t === 1) {
      const ax = lx / P.rx, ay = ly / P.ry, az = lz / P.rz, k0 = Math.sqrt(ax * ax + ay * ay + az * az);
      const bx = ax / P.rx, by = ay / P.ry, bz = az / P.rz, k1 = Math.sqrt(bx * bx + by * by + bz * bz) || 1e-9;
      d = k0 * (k0 - 1) / k1;
    } else {
      const r = P.rad, qx = Math.abs(lx) - P.rx + r, qy = Math.abs(ly) - P.ry + r, qz = Math.abs(lz) - P.rz + r;
      const mx = Math.max(qx, 0), my = Math.max(qy, 0), mz = Math.max(qz, 0);
      d = Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(qx, qy, qz), 0) - r;
    }
  }
  if (P.na && !lazy) d += P.na * vnoise(x * P.nf, y * P.nf, z * P.nf);
  const cl = P.clips; if (cl !== null) for (let i = 0; i < cl.length; i++) { const c = cl[i], e = c[0] * x + c[1] * y + c[2] * z - c[3]; if (e > d) d = e; }
  return d;
}
const plane = (n, p) => { n = n.clone().normalize(); return [n.x, n.y, n.z, n.dot(p)]; };   // keeps the side where n.(x - p) < 0

// ---- the field: smooth union of the shapes, smooth subtractions after ---------------------------------------------------------------------------
function fieldL(x, y, z, L) {
  let d = 1e9; const A = L.a, S = L.s;
  for (let i = 0; i < A.length; i++) {
    const P = A[i]; if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1) continue;
    let pd = primD(P, x, y, z, true);
    if (pd - P.na > d + P.k) continue;
    if (P.na) pd += P.na * vnoise(x * P.nf, y * P.nf, z * P.nf);
    d = d === 1e9 ? pd : smin(d, pd, P.k);
  }
  for (let i = 0; i < S.length; i++) {
    const P = S[i]; if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1) continue;
    const pd = -primD(P, x, y, z, false); d = -smin(-d, -pd, P.k);
  }
  return d;
}

// ---- sparse surface nets: a coarse pass finds the surface, fine cells only near it ---------------------------------------------------------------------
function polygonize(min, max, h, prims) {
  const cs = 4, x0 = min.x, y0 = min.y, z0 = min.z;
  const cx = Math.max(1, Math.ceil((max.x - x0) / (h * cs))), cy = Math.max(1, Math.ceil((max.y - y0) / (h * cs))), cz = Math.max(1, Math.ceil((max.z - z0) / (h * cs)));
  const nx = cx * cs + 1, ny = cy * cs + 1, nz = cz * cs + 1, marg = h * cs * 1.8;
  const lists = new Array(cx * cy * cz).fill(null);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    const bx0 = x0 + i * cs * h - marg, by0 = y0 + j * cs * h - marg, bz0 = z0 + k * cs * h - marg, bx1 = bx0 + cs * h + 2 * marg, by1 = by0 + cs * h + 2 * marg, bz1 = bz0 + cs * h + 2 * marg;
    const a = [], s = [];
    for (const P of prims) if (P.x1 > bx0 && P.x0 < bx1 && P.y1 > by0 && P.y0 < by1 && P.z1 > bz0 && P.z0 < bz1) (P.sub ? s : a).push(P);
    if (a.length) lists[i + cx * (j + cy * k)] = { a, s };
  }
  const listAt = (x, y, z) => lists[clamp(Math.floor((x - x0) / (h * cs)), 0, cx - 1) + cx * (clamp(Math.floor((y - y0) / (h * cs)), 0, cy - 1) + cy * clamp(Math.floor((z - z0) / (h * cs)), 0, cz - 1))];
  const CX = cx + 1, CY = cy + 1, cv = new Float32Array(CX * CY * (cz + 1));
  for (let k = 0; k <= cz; k++) for (let j = 0; j <= cy; j++) for (let i = 0; i <= cx; i++) {
    const L = lists[Math.min(i, cx - 1) + cx * (Math.min(j, cy - 1) + cy * Math.min(k, cz - 1))];
    cv[i + CX * (j + CY * k)] = L ? fieldL(x0 + i * cs * h, y0 + j * cs * h, z0 + k * cs * h, L) : 1;
  }
  const NX = nx, NXY = nx * ny, val = new Float32Array(nx * ny * nz), thr = cs * h * 1.2, near = [];
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    let mn = Infinity, pos = 0, neg = 0;
    for (let c = 0; c < 8; c++) { const v = cv[(i + (c & 1)) + CX * ((j + ((c >> 1) & 1)) + CY * (k + (c >> 2)))]; mn = Math.min(mn, Math.abs(v)); if (v > 0) pos++; else neg++; }
    const ci = i + cx * (j + cy * k);
    if (lists[ci] && (mn < thr || (pos && neg))) near.push(ci);
    else { const s = neg > pos ? -thr : thr; for (let c = 0; c <= cs; c++) for (let b = 0; b <= cs; b++) { const row = (i * cs) + NX * (j * cs + b) + NXY * (k * cs + c); for (let a = 0; a <= cs; a++) val[row + a] = s; } }
  }
  for (const ci of near) {
    const i = ci % cx, j = Math.floor(ci / cx) % cy, k = Math.floor(ci / (cx * cy)), L = lists[ci];
    for (let c = 0; c <= cs; c++) for (let b = 0; b <= cs; b++) for (let a = 0; a <= cs; a++) {
      const gi = i * cs + a, gj = j * cs + b, gk = k * cs + c; val[gi + NX * gj + NXY * gk] = fieldL(x0 + gi * h, y0 + gj * h, z0 + gk * h, L);
    }
  }
  const MX = nx - 1, MXY = (nx - 1) * (ny - 1), cell = new Int32Array(MXY * (nz - 1)).fill(-1), pos = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], cvv = new Float32Array(8);
  for (const ci of near) {
    const I = ci % cx, J = Math.floor(ci / cx) % cy, K = Math.floor(ci / (cx * cy));
    for (let c = 0; c < cs; c++) for (let b = 0; b < cs; b++) for (let a = 0; a < cs; a++) {
      const i = I * cs + a, j = J * cs + b, k = K * cs + c; let mask = 0;
      for (let q = 0; q < 8; q++) { const v = val[(i + (q & 1)) + NX * (j + ((q >> 1) & 1)) + NXY * (k + (q >> 2))]; cvv[q] = v; if (v < 0) mask |= 1 << q; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [e0, e1] of EDGES) {
        const v0 = cvv[e0], v1 = cvv[e1]; if ((v0 < 0) === (v1 < 0)) continue;
        const t = v0 / (v0 - v1);
        sx += (e0 & 1) + ((e1 & 1) - (e0 & 1)) * t; sy += ((e0 >> 1) & 1) + (((e1 >> 1) & 1) - ((e0 >> 1) & 1)) * t; sz += (e0 >> 2) + ((e1 >> 2) - (e0 >> 2)) * t; n++;
      }
      cell[i + MX * j + MXY * k] = pos.length / 3;
      pos.push(x0 + (i + sx / n) * h, y0 + (j + sy / n) * h, z0 + (k + sz / n) * h);
    }
  }
  const idx = [], P3 = pos;
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const dac = (P3[a * 3] - P3[c * 3]) ** 2 + (P3[a * 3 + 1] - P3[c * 3 + 1]) ** 2 + (P3[a * 3 + 2] - P3[c * 3 + 2]) ** 2;
    const dbd = (P3[b * 3] - P3[d * 3]) ** 2 + (P3[b * 3 + 1] - P3[d * 3 + 1]) ** 2 + (P3[b * 3 + 2] - P3[d * 3 + 2]) ** 2;
    if (flip) { const t = b; b = d; d = t; }
    if (dac < dbd) idx.push(a, b, c, a, c, d); else idx.push(a, b, d, b, c, d);
  };
  const C = (i, j, k) => (i < 0 || j < 0 || k < 0 || i >= MX || j >= ny - 1 || k >= nz - 1) ? -1 : cell[i + MX * j + MXY * k];
  for (const ci of near) {
    const I = ci % cx, J = Math.floor(ci / cx) % cy, K = Math.floor(ci / (cx * cy));
    for (let c = 0; c < cs; c++) for (let b = 0; b < cs; b++) for (let a = 0; a < cs; a++) {
      const i = I * cs + a, j = J * cs + b, k = K * cs + c, in0 = val[i + NX * j + NXY * k] < 0;
      if (in0 !== (val[i + 1 + NX * j + NXY * k] < 0)) quad(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !in0);
      if (in0 !== (val[i + NX * (j + 1) + NXY * k] < 0)) quad(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !in0);
      if (in0 !== (val[i + NX * j + NXY * (k + 1)] < 0)) quad(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !in0);
    }
  }
  return { pos: new Float32Array(pos), idx, listAt };
}

// skin weights along a chain of joints: each segment belongs to a bone, cross-fading half way at every joint over `bl` metres
function chainW(pts, bones, par = -1, child = -1, bl = 0.04) {
  const segs = [];
  for (let i = 0; i < bones.length; i++) { const a = pts[i], d = pts[i + 1].clone().sub(a), len = d.length(); segs.push({ a, d: d.divideScalar(len || 1), len }); }
  return (x, y, z, add) => {
    let best = 0, bd = Infinity, bu = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i], px = x - s.a.x, py = y - s.a.y, pz = z - s.a.z, u = px * s.d.x + py * s.d.y + pz * s.d.z, uc = clamp(u, 0, s.len);
      const ex = px - s.d.x * uc, ey = py - s.d.y * uc, ez = pz - s.d.z * uc, dd = ex * ex + ey * ey + ez * ez;
      if (dd < bd) { bd = dd; best = i; bu = u; }
    }
    const s = segs[best], prev = best > 0 ? bones[best - 1] : par, next = best < bones.length - 1 ? bones[best + 1] : child;
    const wp = prev >= 0 ? 0.5 * (1 - sstep(-bl, bl, bu)) : 0, wn = next >= 0 ? 0.5 * sstep(s.len - bl, s.len + bl, bu) : 0;
    add(bones[best], 1 - wp - wn); if (wp > 0) add(prev, wp); if (wn > 0) add(next, wn);
  };
}

// ---- layers: material as vertex data (colour, roughness, sheen (fur), strand bump, wet (clearcoat), fur length for the shells) ----------------------
function layer(color, rough, o = {}) { return { c: C3(color), rough, sheen: o.sheen ?? 0, bump: o.bump ?? 0, wet: o.wet ?? 0, fur: o.fur ?? 0, cn: o.cn ?? 0.05, cf: o.cf ?? 30 }; }

// per-vertex data: project onto the surface, normal & AO from the field, skin weights, layers, zones, fur direction/length and the coat colour
function vertexData(plan, M, h) {
  const nb = plan.bones.length, n = M.pos.length / 3, L = plan.layers, lnames = Object.keys(L), lix = {}; lnames.forEach((k, i) => (lix[k] = i));
  const zones = [...new Set(plan.prims.map(P => P.zone))], zix = {}; zones.forEach((z, i) => (zix[z] = i));
  const pos = new Float32Array(M.pos), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n * 4), fur = new Float32Array(n * 4), ao = new Float32Array(n).fill(1);
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), acc = new Float32Array(nb), lw = new Float32Array(lnames.length), zw = new Float32Array(zones.length);
  const touched = []; const add = (b, w) => { if (b < 0 || b >= nb || !(w > 0)) return; if (acc[b] === 0) touched.push(b); acc[b] += w; };
  const tc = new THREE.Color(), pc = new THREE.Color(), coatC = new THREE.Color();
  const wb = plan.wb, lb = Math.max(h * 0.35, plan.size * 0.0012), aoR = plan.size * 0.012;
  let ztot = 1; const Z = name => { const i = zix[name]; return i === undefined ? 0 : zw[i] / ztot; };
  const nearestBone = (x, y, z) => { let b = 0, bd = Infinity; plan.bones.forEach((B, i) => { if (/^eye/.test(B.name)) return; const d = (B.p.x - x) ** 2 + (B.p.y - y) ** 2 + (B.p.z - z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
  for (let v = 0; v < n; v++) {
    let x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const Ls = M.listAt(x, y, z); if (!Ls) { nor[v * 3 + 1] = 1; si[v * 4] = nearestBone(x, y, z); sw[v * 4] = 1; continue; }
    const e = h * 0.05;
    { const d = fieldL(x, y, z, Ls), gx = (fieldL(x + e, y, z, Ls) - d) / e, gy = (fieldL(x, y + e, z, Ls) - d) / e, gz = (fieldL(x, y, z + e, Ls) - d) / e;
      const gl = Math.hypot(gx, gy, gz) || 1, st = clamp(d / gl, -h * 0.5, h * 0.5) / gl; x -= st * gx; y -= st * gy; z -= st * gz; }
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    const df = fieldL(x, y, z, Ls); let nx, ny, nz;
    { const gx = fieldL(x + e, y, z, Ls) - df, gy = fieldL(x, y + e, z, Ls) - df, gz = fieldL(x, y, z + e, Ls) - df, gl = Math.hypot(gx, gy, gz) || 1; nx = gx / gl; ny = gy / gl; nz = gz / gl; }
    nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
    { const r1 = aoR, r2 = aoR * 3, r3 = aoR * 7;
      const d1 = fieldL(x + nx * r1, y + ny * r1, z + nz * r1, Ls), d2 = fieldL(x + nx * r2, y + ny * r2, z + nz * r2, Ls), d3 = fieldL(x + nx * r3, y + ny * r3, z + nz * r3, Ls);
      const occ = Math.max(0, (r1 - d1) / r1) * 0.4 + Math.max(0, (r2 - d2) / r2) * 0.35 + Math.max(0, (r3 - d3) / r3) * 0.3;
      ao[v] = clamp(1 - occ * 0.8, 0.25, 1) * (ny < 0 ? 1 + ny * 0.18 : 1); }
    let dmin = Infinity; const ds = [];
    for (const P of Ls.a) { if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1) { ds.push(null); continue; } const d = primD(P, x, y, z); ds.push(d); if (d < dmin) dmin = d; }
    lw.fill(0); zw.fill(0); touched.length = 0; let fdx = 0, fdy = 0, fdz = 0, flw = 0, fls = 0;
    for (let i = 0; i < Ls.a.length; i++) {
      const d = ds[i]; if (d === null) continue; const P = Ls.a[i];
      const ew = Math.exp(-(d - dmin) / (wb * P.ws)); if (ew > 0.01) { if (typeof P.w === 'number') add(P.w, ew); else P.w(x, y, z, (b, w) => add(b, w * ew)); }
      const em = Math.exp(-Math.abs(d - df) / lb); lw[lix[P.l]] += em; zw[zix[P.zone]] += em;
      fdx += P.fd.x * em; fdy += P.fd.y * em; fdz += P.fd.z * em; fls += P.fl * em; flw += em;
    }
    for (const P of Ls.s) { if (x < P.x0 || x > P.x1 || y < P.y0 || y > P.y1 || z < P.z0 || z > P.z1) continue; const d = -primD(P, x, y, z); const em = Math.exp(-Math.abs(d - df) / (lb * 0.8)) * 2; lw[lix[P.l]] += em; }
    let tw = 0; touched.sort((a, b) => acc[b] - acc[a]);
    for (let k = 0; k < 4 && k < touched.length; k++) tw += acc[touched[k]];
    for (let k = 0; k < 4; k++) if (k < touched.length) { si[v * 4 + k] = touched[k]; sw[v * 4 + k] = acc[touched[k]] / (tw || 1); }
    if (!touched.length) { si[v * 4] = nearestBone(x, y, z); sw[v * 4] = 1; }
    for (const b of touched) acc[b] = 0;
    ztot = 0; for (let i = 0; i < zw.length; i++) ztot += zw[i]; ztot = ztot || 1;
    // fur flows along the surface
    { const dd = fdx * nx + fdy * ny + fdz * nz; fdx -= dd * nx; fdy -= dd * ny; fdz -= dd * nz; const fl = Math.hypot(fdx, fdy, fdz) || 1; fur[v * 4] = fdx / fl; fur[v * 4 + 1] = fdy / fl; fur[v * 4 + 2] = fdz / fl; }
    let lt = 0; for (let i = 0; i < lw.length; i++) lt += lw[i];
    plan.coat(x, y, z, nx, ny, nz, Z, coatC);
    tc.setRGB(0, 0, 0); let r = 0, sh = 0, bp = 0, wt = 0, fu = 0;
    for (let i = 0; i < lw.length; i++) {
      const w = lt > 0 ? lw[i] / lt : (i === 0 ? 1 : 0); if (w < 0.002) continue; const Y = L[lnames[i]];
      pc.copy(Y.fur > 0 || lnames[i] === 'fur' ? coatC : Y.c); if (Y.cn) pc.multiplyScalar(1 + Y.cn * (vnoise(x * Y.cf, y * Y.cf, z * Y.cf) + 0.5 * vnoise(x * Y.cf * 3.1, y * Y.cf * 3.1, z * Y.cf * 3.1)));
      tc.r += pc.r * w; tc.g += pc.g * w; tc.b += pc.b * w; r += Y.rough * w; sh += Y.sheen * w; bp += Y.bump * w; wt += Y.wet * w; fu += Y.fur * w;
    }
    fur[v * 4 + 3] = fu * (fls / (flw || 1)) * plan.furLen;
    col.set([tc.r, tc.g, tc.b], v * 3); mat.set([r, sh, bp, wt], v * 4);
  }
  return { pos, nor, col, mat, fur, ao, si, sw };
}

// ---- props: rigid or skinned extra pieces (eyes, horns, antlers, tusks, teeth, claws, whiskers, feathers) built in bind space -----------------------
// prop: { geo (position, normal, color), bone | skin: (x, y, z, add) => {}, mat: [rough, sheen, bump, wet], eye: pupil code, ao, lod: 0 | 1 | 2 (drop at LOD > lod) }
function tubeGeo(pts, radii, seg = 8, colorFn = null, cap = true, flat = 1) {
  const n = pts.length, pos = [], nor = [], col = [], idx = []; const T = [], N = [], B = [];
  for (let i = 0; i < n; i++) T.push(pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize());
  let nn = Math.abs(T[0].y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); nn = nn.sub(T[0].clone().multiplyScalar(nn.dot(T[0]))).normalize();
  for (let i = 0; i < n; i++) { if (i > 0) { const t = T[i]; nn = nn.sub(t.clone().multiplyScalar(nn.dot(t))).normalize(); } N.push(nn.clone()); B.push(T[i].clone().cross(nn)); }
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) for (let s = 0; s <= seg; s++) {
    const a = s / seg * TAU, ca = Math.cos(a), sa = Math.sin(a) * flat, r = radii[i];
    const d = N[i].clone().multiplyScalar(ca).add(B[i].clone().multiplyScalar(sa));
    pos.push(pts[i].x + d.x * r, pts[i].y + d.y * r, pts[i].z + d.z * r); d.normalize(); nor.push(d.x, d.y, d.z);
    if (colorFn) colorFn(i / (n - 1), s / seg, c); else c.set(0.5, 0.5, 0.5); col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < seg; s++) { const a = i * (seg + 1) + s, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  if (cap) { const e = n - 1, ci = pos.length / 3; pos.push(pts[e].x + T[e].x * radii[e] * 0.5, pts[e].y + T[e].y * radii[e] * 0.5, pts[e].z + T[e].z * radii[e] * 0.5); nor.push(T[e].x, T[e].y, T[e].z);
    if (colorFn) colorFn(1, 0, c); col.push(c.r, c.g, c.b); for (let s = 0; s < seg; s++) idx.push(e * (seg + 1) + s, ci, e * (seg + 1) + s + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g;
}
const curvePts = (ctrl, n) => { const c = new THREE.CatmullRomCurve3(ctrl); return c.getPoints(n - 1); };
// an eye: sphere looking along `dir`; aEye carries its local unit coordinates (z = gaze) and the pupil kind, the fragment shader paints iris and pupil
function eyeProp(c, r, dir, iris, pupil, bone, lod = 2) {
  const g = new THREE.SphereGeometry(r, lod > 0 ? 36 : 14, lod > 0 ? 24 : 10); g.rotateX(Math.PI / 2);   // poles on z
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir.clone().normalize());
  const P = g.attributes.position, eye = new Float32Array(P.count * 4), cc = C3(iris), col = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { eye.set([P.getX(i) / r, P.getY(i) / r, P.getZ(i) / r, pupil], i * 4); col.set([cc.r, cc.g, cc.b], i * 3); }
  g.applyQuaternion(q); g.translate(c.x, c.y, c.z); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aEye', new THREE.BufferAttribute(eye, 4));
  return { geo: g, bone, mat: [0.06, 0, 0, 1], ao: 1 };
}
const PUPIL = { round: 1, slit: 2, bar: 3, bird: 4 };

function makeGeometry(plan, h, lod) {
  const pr = plan.prims, mn = V(Infinity, Infinity, Infinity), mx = V(-Infinity, -Infinity, -Infinity);
  for (const P of pr) if (!P.sub) { mn.min(V(P.x0, P.y0, P.z0)); mx.max(V(P.x1, P.y1, P.z1)); }
  mn.subScalar(h * 2); mx.addScalar(h * 2);
  const M = polygonize(mn, mx, h, pr), D = vertexData(plan, M, h);
  const props = plan.props.filter(p => (p.lod ?? 2) >= lod);
  const pn = props.reduce((s, p) => s + p.geo.attributes.position.count, 0), base = D.pos.length / 3, tot = base + pn;
  const A = (src, k, T = Float32Array) => { const a = new T(tot * k); if (src) a.set(src); return a; };
  const pos = A(D.pos, 3), nor = A(D.nor, 3), col = A(D.col, 3), mat = A(D.mat, 4), fur = A(D.fur, 4), ao = A(D.ao, 1), si = A(D.si, 4, Uint16Array), sw = A(D.sw, 4), eye = A(null, 4);
  let o = base; const idx = M.idx.slice(), acc = new Map(), PC = new THREE.Color(), PI = new THREE.Color(), PK = new THREE.Color(0.62, 0.42, 0.38);
  for (const p of props) {
    const G = p.geo; if (!G.attributes.normal) G.computeVertexNormals();
    const P = G.attributes.position, N = G.attributes.normal, Cc = G.attributes.color, E = G.attributes.aEye, F = G.attributes.aFur;
    for (let i = 0; i < P.count; i++) {
      const v = o + i, x = P.getX(i), y = P.getY(i), z = P.getZ(i); pos.set([x, y, z], v * 3); nor.set([N.getX(i), N.getY(i), N.getZ(i)], v * 3);
      col.set(Cc ? [Cc.getX(i), Cc.getY(i), Cc.getZ(i)] : [0.5, 0.5, 0.5], v * 3); mat.set(p.mat, v * 4); ao[v] = G.attributes.aAO ? G.attributes.aAO.getX(i) : p.ao ?? 1;
      if (p.coat && plan.coat) { plan.coat(x, y, z, N.getX(i), N.getY(i), N.getZ(i), k => (k === p.coat ? 1 : 0), PC); const ai = G.attributes.aIn ? G.attributes.aIn.getX(i) : 0;
        if (ai > 0) PC.lerp(plan.inner || PI.copy(PC).multiplyScalar(0.55).lerp(PK, 0.3), ai * 0.9); col.set([PC.r, PC.g, PC.b], v * 3); }
      if (E) eye.set([E.getX(i), E.getY(i), E.getZ(i), E.getW(i)], v * 4);
      if (F) fur.set([F.getX(i), F.getY(i), F.getZ(i), F.getW(i)], v * 4);
      if (p.skin) { acc.clear(); p.skin(x, y, z, (b, w) => acc.set(b, (acc.get(b) || 0) + w)); const l = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), t = l.reduce((s, e) => s + e[1], 0) || 1; l.forEach((e, k) => { si[v * 4 + k] = e[0]; sw[v * 4 + k] = e[1] / t; }); }
      else { si[v * 4] = p.bone; sw[v * 4] = 1; }
    }
    if (G.index) for (let i = 0; i < G.index.count; i++) idx.push(o + G.index.getX(i)); else for (let i = 0; i < P.count; i++) idx.push(o + i);
    o += P.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4)); g.setAttribute('aFur', new THREE.BufferAttribute(fur, 4)); g.setAttribute('aEye', new THREE.BufferAttribute(eye, 4));
  g.setAttribute('aAO', new THREE.BufferAttribute(ao, 1)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(tot > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
  g.userData.furIdx = furIndex(g, base, idx);
  return g;
}
// triangles that grow fur (the shells draw only these)
function furIndex(g, base, idx) {
  const f = g.attributes.aFur.array, out = [];
  for (let i = 0; i < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; if (a < base && (f[a * 4 + 3] > 0 || f[b * 4 + 3] > 0 || f[c * 4 + 3] > 0)) out.push(a, b, c); }
  return out.length ? (g.attributes.position.count > 65535 ? new Uint32Array(out) : new Uint16Array(out)) : null;
}

// ---- materials ------------------------------------------------------------------------------------------------------------------------------------
let STRAND = null;
function strandTexture() {   // tileable: R fine strands, G coarser clumps, B soft value noise
  if (STRAND) return STRAND;
  const N = 256, data = new Uint8Array(N * N * 4), pn = (x, y, f, s) => { const X = x * f, Y = y * f, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), m = k => ((k % f) + f) % f;
    const hh = (a, b) => hashI(m(a), m(b), s) * 0.5 + 0.5; return lerp(lerp(hh(i, j), hh(i + 1, j), su), lerp(hh(i, j + 1), hh(i + 1, j + 1), su), sv); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (x + y * N) * 4;
    const a = pn(u, v, 128, 1) * 0.6 + pn(u, v, 64, 2) * 0.4, b = pn(u, v, 32, 3) * 0.7 + pn(u, v, 16, 4) * 0.3, c = pn(u, v, 8, 5);
    data[i] = clamp(Math.pow(a, 1.4) * 1.3, 0, 1) * 255; data[i + 1] = b * 255; data[i + 2] = c * 255; data[i + 3] = 255;
  }
  STRAND = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); STRAND.wrapS = STRAND.wrapT = THREE.RepeatWrapping; STRAND.magFilter = THREE.LinearFilter;
  STRAND.minFilter = THREE.LinearMipmapLinearFilter; STRAND.generateMipmaps = true; STRAND.needsUpdate = true; return STRAND;
}
const EYE_GLSL = `
vec3 laniAnimalEye(vec4 e, vec3 iris, float dil) {
  vec2 p = e.xy; float r = length(p), front = smoothstep(-0.2, 0.35, e.z);
  float ang = atan(p.y, p.x), fib = 0.5 + 0.5 * sin(ang * 37.0 + sin(ang * 11.0) * 2.0) * 0.6 + 0.2 * sin(ang * 83.0 + r * 30.0);
  float irisR = e.w > 3.5 ? 0.62 : 0.8;
  vec3 c = iris * (0.65 + 0.55 * fib * smoothstep(0.0, irisR, r)) * mix(1.25, 0.8, smoothstep(0.1, irisR, r));
  c = mix(c, iris * 1.6 + 0.04, smoothstep(0.3, 0.12, abs(r - 0.42)) * 0.25);
  c *= 1.0 - 0.75 * smoothstep(irisR - 0.12, irisR, r);                                     // limbal ring
  c = mix(c, vec3(0.32, 0.26, 0.22), smoothstep(irisR, irisR + 0.05, r) * (e.w > 3.5 ? 0.0 : 1.0));   // the little sclera an animal shows
  float pd;
  if (e.w < 1.5) pd = r / (0.36 * dil);
  else if (e.w < 2.5) pd = length(vec2(p.x / (0.09 + 0.3 * dil * dil), p.y / 0.62));
  else if (e.w < 3.5) { vec2 q = abs(vec2(p.x / (0.5 * dil + 0.06), p.y / (0.2 * dil + 0.04))); pd = pow(pow(q.x, 3.0) + pow(q.y, 3.0), 1.0 / 3.0); }
  else pd = r / (0.3 * dil);
  c = mix(vec3(0.004), c, smoothstep(0.92, 1.08, pd));
  return mix(vec3(0.05, 0.035, 0.03), c, front);
}`;
function bodyMaterial(o = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, metalness: 0, clearcoat: 0.0001, clearcoatRoughness: 0.08, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(1, 1, 1) });
  const tex = strandTexture();
  m.userData.uniforms = { uLaniStr: { value: tex }, uLaniFq: { value: o.fq ?? 7 }, uLaniBumpK: { value: o.bump ?? 1.4 }, uLaniDil: { value: 1 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = 'attribute vec4 aMat; attribute vec4 aFur; attribute vec4 aEye; attribute float aAO; varying vec4 vLaniMat; varying vec4 vLaniEye; varying float vLaniAO; varying vec2 vLaniSUV; uniform float uLaniFq;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vLaniMat = aMat; vLaniEye = aEye; vLaniAO = aAO;
{ vec3 nB = normalize(normal); vec3 Bt = cross(nB, aFur.xyz); float bl = length(Bt); Bt = bl > 1e-4 ? Bt / bl : normalize(cross(nB, vec3(0.0001, 1.0, 0.0002))); vec3 Tt = cross(Bt, nB);
  vLaniSUV = vec2(dot(position, Bt), dot(position, Tt) * 0.085) * uLaniFq; }`);
    sh.fragmentShader = 'varying vec4 vLaniMat; varying vec4 vLaniEye; varying float vLaniAO; varying vec2 vLaniSUV; uniform sampler2D uLaniStr; uniform float uLaniBumpK; uniform float uLaniDil; float laniAHt;\n' + EYE_GLSL +
      '\nvec3 laniAniBump(vec3 sp, vec3 sn, vec2 dh, float fd){ vec3 sx = dFdx(sp), sy = dFdy(sp); vec3 r1 = cross(sy, sn), r2 = cross(sn, sx); float det = dot(sx, r1) * fd; vec3 g = sign(det) * (dh.x * r1 + dh.y * r2); return normalize(abs(det) * sn - g); }\n' +
      sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
{ vec4 s1 = texture2D(uLaniStr, vLaniSUV), s2 = texture2D(uLaniStr, vLaniSUV * 0.37 + 0.29); float fw = length(fwidth(vLaniSUV));
  float fF = 1.0 - smoothstep(0.15, 0.5, fw * 128.0), fC = 1.0 - smoothstep(0.15, 0.5, fw * 12.0);   // strands fade out before they go under a pixel (else dFdx makes 2x2 blocks)
  laniAHt = 0.5 + (s1.r - 0.5) * 0.62 * fF + (s2.g - 0.5) * 0.38 * fC;
  diffuseColor.rgb *= mix(1.0, 0.7 + 0.6 * laniAHt, vLaniMat.z) * mix(1.0, 0.85 + 0.3 * s2.b, vLaniMat.y * 0.6);
  if (vLaniEye.w > 0.5) diffuseColor.rgb = laniAnimalEye(vLaniEye, diffuseColor.rgb, uLaniDil); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vLaniMat.x * (0.9 + 0.2 * laniAHt), 0.03, 1.0);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = 0.0;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (vLaniEye.w < 0.5) normal = laniAniBump(-vViewPosition, normal, vec2(dFdx(laniAHt), dFdy(laniAHt)) * uLaniBumpK * vLaniMat.z, faceDirection);')
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_SHEEN
material.sheenColor = (diffuseColor.rgb * 1.5 + 0.03) * vLaniMat.y; material.sheenRoughness = 0.42;
#endif
#ifdef USE_CLEARCOAT
material.clearcoat = vLaniMat.w; material.clearcoatRoughness = vLaniEye.w > 0.5 ? 0.02 : 0.12;
#endif`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ float a = clamp(vLaniAO, 0.2, 1.0); reflectedLight.indirectDiffuse *= a; reflectedLight.indirectSpecular *= mix(1.0, a, 0.7); reflectedLight.directDiffuse *= mix(1.0, a, 0.3); }`);
  };
  m.customProgramCacheKey = () => 'lens-animal-1';
  return m;
}
// fur shells: the skinned body drawn again N times (one instanced draw), each pushed out along the normal and combed along the fur; strands are cells of a
// 3D hash grid in bind space, so every shell cuts the same strand and they stack into hairs. Only near the camera.
function shellMaterial(o = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, transparent: true, depthWrite: false });
  const U = m.userData.uniforms = { uLaniLen: { value: o.len ?? 1 }, uLaniSFq: { value: o.sfq ?? 900 }, uLaniOpacity: { value: 1 }, uLaniDroop: { value: o.droop ?? 0.4 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute float aShell; attribute vec4 aFur; attribute float aAO; uniform float uLaniLen; uniform float uLaniSFq; uniform float uLaniDroop; varying vec3 vLaniBase; varying float vLaniSt; varying float vLaniFl; varying float vLaniAOs;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float fl = aFur.w * uLaniLen; float st = aShell; vLaniBase = position * uLaniSFq; vLaniSt = st; vLaniFl = fl; vLaniAOs = aAO;
transformed += normal * fl * st + aFur.xyz * fl * st * st * 0.85 + vec3(0.0, -1.0, 0.0) * fl * st * st * uLaniDroop;`);
    sh.fragmentShader = 'uniform float uLaniOpacity; varying vec3 vLaniBase; varying float vLaniSt; varying float vLaniFl; varying float vLaniAOs;\nfloat laniH31(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 id = floor(vLaniBase), f = fract(vLaniBase); vec3 c = vec3(laniH31(id), laniH31(id + 17.1), laniH31(id + 41.7)) * 0.5 + 0.25; float d = length(f - c);
  float len = 0.4 + 0.6 * laniH31(id + 5.3); float r = mix(0.5, 0.08, vLaniSt / len) * (0.8 + 0.4 * laniH31(id + 9.1));
  float aa = fwidth(d) + 0.02; float a = (1.0 - smoothstep(r - aa, r + aa, d)) * step(vLaniSt, len);
  float px = length(fwidth(vLaniBase)); a = mix(a, 0.5 * (1.0 - vLaniSt), clamp(px * 1.2 - 0.35, 0.0, 1.0));
  if (vLaniFl < 1e-5 || a < 0.02) discard;
  float tone = 0.78 + 0.44 * laniH31(id + 23.7);                                  // every hair its own shade: what makes fur read as hair, not velvet
  diffuseColor.a = a * uLaniOpacity; diffuseColor.rgb *= mix(0.42, 1.15, vLaniSt) * mix(1.0, tone, 1.0 - clamp(px * 1.2 - 0.35, 0.0, 1.0)) * mix(0.55, 1.0, vLaniAOs); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = 0.8;');
  };
  m.customProgramCacheKey = () => 'lens-animal-shell-1';
  return m;
}

// ---- coats: colour as a function of the place on the body (zones blend smoothly), with patterns ---------------------------------------------------------
// cfg: { base, belly, bellyAmt, back, backAmt, points (legs/ears/muzzle/tail colour), pointsH (sock height in H), muzzle, mask, face, ears, tailTip, chest, blaze,
//   socks [lf, rf, lh, rh] heights (white), pattern: 'stripes' | 'tabby' | 'spots' | 'patches' | 'rosettes' | 'giraffe' | 'dapple' | 'fawn' | 'brindle' | 'saddle' | 'tan',
//   pColor, pScale, pAmt, var (noise amount) }
function makeCoat(S, cfg, J) {
  const H = S.H, base = C3(cfg.base), c2 = new THREE.Color(), pc = cfg.pColor ? C3(cfg.pColor) : base.clone().multiplyScalar(0.25);
  const col = k => (cfg[k] ? C3(cfg[k]) : null), belly = col('belly'), back = col('back'), points = col('points'), muzzle = col('muzzle'), mask = col('mask'), ears = col('ears'),
    tailTip = col('tailTip'), chest = col('chest'), blaze = col('blaze'), face = col('face'), white = new THREE.Color('#f2eee6');
  const ps = (cfg.pScale || 1) / H, seed = S.seed * 7.31;
  return (x, y, z, nx, ny, nz, Z, out) => {
    out.copy(base);
    const v = cfg.var ?? 0.08; if (v) out.multiplyScalar(1 + v * fbm(x * 3 / H + seed, y * 3 / H, z * 3 / H));
    const leg = Z('leg'), head = Z('head') + Z('muzzle') + Z('ear') + Z('jaw'), tail = Z('tail'), body = 1 - leg - head - tail;
    if (back) out.lerp(back, (cfg.backAmt ?? 0.6) * sstep(0.1, 0.85, ny) * sstep(H * 0.7, H * 0.95, y) * clamp(body + Z('neck') * 0.5, 0, 1));
    if (belly) out.lerp(belly, (cfg.bellyAmt ?? 0.85) * sstep(0.05, -0.75, ny) * clamp(body + Z('neck') * 0.8 + Z('jaw'), 0, 1));
    if (chest) out.lerp(chest, sstep(0.3, 0.8, nz) * sstep(H * 0.45, H * 0.75, y) * Z('chest') * 0.9);
    // patterns
    const pat = cfg.pattern, pa = cfg.pAmt ?? 1;
    if (pat === 'stripes') {            // zebra: vertical on the body, diagonal on the quarters, rings on legs, along the neck, thin on the face
      const w = fbm(x * 2 / H, y * 2 / H, z * 2 / H) * 0.6;
      const sb = Math.sin(TAU * (z * ps * 4.2 + w) + Math.max(0, J.zH + 0.2 * H - z) * ps * 9 * (y / H)), sl = Math.sin(TAU * (y * ps * 7 + w * 0.5)), sh = Math.sin(TAU * (y * ps * 9 + z * ps * 2 + w));
      const s = sb * clamp(body + Z('neck') + tail, 0, 1) + sl * leg + sh * head;
      out.lerp(pc, sstep(-0.15, 0.15, s) * pa * (1 - sstep(-0.3, -0.85, ny) * 0.8 * body));
    } else if (pat === 'tabby') {
      const w = fbm(x * 2.5 / H, y * 2.5 / H, z * 2.5 / H);
      const s = Math.sin(TAU * (z * ps * 3.5 + w * 0.8) + Math.abs(x) * ps * 2) * clamp(body + Z('neck') + Z('tail') * 1.5, 0, 1) + Math.sin(TAU * (y * ps * 6 + w)) * (leg + head * 0.7);
      out.lerp(pc, sstep(0.1, 0.55, s) * pa * (1 - sstep(-0.1, -0.7, ny) * 0.9));
    } else if (pat === 'spots' || pat === 'fawn' || pat === 'rosettes' || pat === 'giraffe' || pat === 'dapple') {
      const sc = pat === 'giraffe' ? 4.2 : pat === 'fawn' ? 11 : pat === 'dapple' ? 9 : pat === 'rosettes' ? 9 : 7;
      const [f1, f2] = worley(x * ps * sc + seed, y * ps * sc, z * ps * sc), wn = fbm(x * 9 / H, y * 9 / H, z * 9 / H) * 0.08;
      let m = 0;
      if (pat === 'giraffe') { m = sstep(0.05, 0.12, f2 - f1 + wn); out.copy(cfg.lines ? C3(cfg.lines) : white).lerp(pc, m * (1 - leg * 0.6 * sstep(H * 0.5, H * 0.2, y))); return finish(); }
      if (pat === 'spots') m = 1 - sstep(0.22, 0.3, f1 + wn);
      if (pat === 'fawn') m = (1 - sstep(0.12, 0.18, f1 + wn)) * sstep(0.2, 0.7, ny) * body;
      if (pat === 'rosettes') m = sstep(0.12, 0.2, f2 - f1 + wn) < 0.5 ? 0.8 * (1 - sstep(0.16, 0.26, f1)) * 0 + (1 - sstep(0.06, 0.1, f2 - f1 + wn)) : 0;
      if (pat === 'dapple') m = sstep(0.15, 0.4, f1 + wn) * 0.6;
      out.lerp(pc, m * pa);
    } else if (pat === 'patches') {
      const n = fbm(x * ps * 1.6 + seed, y * ps * 1.6, z * ps * 1.6) + (cfg.pBias ?? 0);
      out.lerp(pc, sstep(-0.02, 0.04, n) * pa);
    } else if (pat === 'brindle') {
      const w = fbm(x * 3 / H, y * 3 / H, z * 3 / H); out.lerp(pc, sstep(0.2, 0.7, Math.sin(TAU * (y * ps * 9 + z * ps * 3 + w * 2))) * 0.6 * pa);
    } else if (pat === 'saddle') {        // shepherd: black saddle and back, tan elsewhere
      const sad = sstep(H * 0.62, H * 0.86, y + fbm(x * 4 / H, y * 4 / H, z * 4 / H) * 0.08 * H) * sstep(-0.2, 0.5, ny) * clamp(body + Z('neck') * 0.6 + tail * 0.8, 0, 1);
      out.lerp(pc, sad * pa);
    }
    function finish() { return out; }
    if (cfg.scutes) { const sc = cfg.scutes * ps, [f1, f2] = worley(x * sc, y * sc * 0.4, z * sc); out.multiplyScalar(1 - sstep(0.06, 0.0, f2 - f1) * 0.45 - Z('shell') * 0.15 * f1); }
    if (cfg.dorsal) { const r = Math.abs(x) / H; out.lerp(C3(cfg.dorsal), sstep(0.5, 0.9, ny) * (1 - sstep(0.15, 0.3, r)) * 0.5); }
    if (points) { const ph = (cfg.pointsH ?? 0.35) * H; out.lerp(points, leg * sstep(ph * 1.15, ph * 0.75, y) + tail * (cfg.pointsTail ?? 1) * 0.92 + Z('mane') * (cfg.pointsMane ?? 1)); }
    if (cfg.socks) { const k = (x > 0 ? 0 : 1) + (z < J.zM ? 2 : 0), sh = cfg.socks[k] * H; if (sh > 0) out.lerp(white, leg * sstep(sh * 1.05, sh * 0.85, y + fbm(x * 30 / H, y * 30 / H, z * 30 / H) * 0.02 * H)); }
    if (ears) out.lerp(ears, Z('ear') * (cfg.earsAmt ?? 1));
    if (face) out.lerp(face, (Z('head') + Z('muzzle') + Z('jaw')) * (cfg.faceAmt ?? 1));
    if (muzzle) out.lerp(muzzle, clamp(Z('muzzle') * 1.2 + Z('jaw') * 0.9, 0, 1) * (cfg.muzzleAmt ?? 1));
    if (mask) { const m = J.mask ? J.mask(x, y, z) : 0; out.lerp(mask, m); }
    if (blaze) { const b = J.blaze ? J.blaze(x, y, z) : 0; out.lerp(blaze, b); }
    if (tailTip) out.lerp(tailTip, tail * sstep(0.65, 0.9, J.tailT ? J.tailT(x, y, z) : 0));
    if (cfg.inner) { const ie = Z('ear') * sstep(0.2, 0.7, J.earIn ? J.earIn(x, y, z, nx, ny, nz) : 0); out.lerp(C3(cfg.inner), ie * 0.85); }
    return out;
  };
}

// ---- quadruped plan: skeleton from anatomy fractions, body sculpted on it -------------------------------------------------------------------------
// leg joints [z, y] in withers heights (z from the leg column): front shoulder, elbow, wrist (carpus), fetlock (ball), tip; hind hip, stifle, hock, fetlock, tip
const LEGS = {
  hoof: { F: [[0.09, 0.62], [-0.045, 0.47], [-0.01, 0.265], [0, 0.075], [0.06, 0]], R: [[0, 0.64], [0.11, 0.445], [-0.11, 0.3], [-0.088, 0.075], [-0.03, 0]],
    rF: [0.085, 0.062, 0.05, 0.028, 0.022, 0.02, 0.022], rR: [0.105, 0.06, 0.058, 0.028, 0.024, 0.021, 0.022] },
  paw: { F: [[0.085, 0.63], [-0.05, 0.45], [0.0, 0.125], [0.035, 0.04], [0.09, 0]], R: [[0, 0.65], [0.1, 0.43], [-0.135, 0.2], [-0.09, 0.04], [-0.035, 0]],
    rF: [0.085, 0.058, 0.046, 0.033, 0.031, 0.03, 0.032], rR: [0.105, 0.058, 0.052, 0.031, 0.03, 0.028, 0.032] },
  feline: { F: [[0.075, 0.6], [-0.05, 0.42], [0.0, 0.12], [0.035, 0.036], [0.09, 0]], R: [[0, 0.62], [0.12, 0.41], [-0.16, 0.22], [-0.095, 0.036], [-0.03, 0]],
    rF: [0.09, 0.064, 0.056, 0.04, 0.036, 0.034, 0.04], rR: [0.11, 0.064, 0.058, 0.034, 0.032, 0.03, 0.038] },
  plant: { F: [[0.06, 0.6], [-0.04, 0.38], [0.0, 0.1], [0.06, 0.03], [0.17, 0]], R: [[0, 0.58], [0.08, 0.34], [-0.06, 0.075], [0.07, 0.03], [0.14, 0]],
    rF: [0.11, 0.085, 0.08, 0.06, 0.058, 0.055, 0.05], rR: [0.13, 0.085, 0.08, 0.06, 0.055, 0.05, 0.05] },
  column: { F: [[0.05, 0.64], [-0.03, 0.42], [0.0, 0.13], [0.02, 0.04], [0.07, 0]], R: [[0, 0.66], [0.04, 0.38], [-0.03, 0.12], [0.0, 0.04], [0.05, 0]],
    rF: [0.12, 0.1, 0.09, 0.08, 0.078, 0.082, 0.09], rR: [0.13, 0.1, 0.09, 0.08, 0.078, 0.082, 0.09] },
  sprawl: { F: [[0.05, 0.75], [-0.03, 0.55], [0.05, 0.12], [0.08, 0.04], [0.16, 0]], R: [[0, 0.75], [0.12, 0.5], [-0.06, 0.12], [0.02, 0.04], [0.14, 0]],
    rF: [0.14, 0.1, 0.09, 0.06, 0.05, 0.045, 0.04], rR: [0.17, 0.11, 0.1, 0.06, 0.05, 0.045, 0.04] },
};

function quadPlan(S, ctx) {
  const { bone, bi, props, L } = ctx, H = S.H, B = S.B, D = S.D, W = S.W, LG = LEGS[S.leg], lr = S.legR || 1;
  const fz = S.fz ?? B * 0.5 - 0.06 * H, hz = S.hz ?? -B * 0.5 + 0.13 * H, zM = (fz + hz) / 2, croupY = (S.croup ?? 1) * H, sprawl = S.leg === 'sprawl';
  const J = { fz, hz, zM, zH: hz, H };
  const backY = z => lerp(croupY, H, sstep(hz, fz, z));
  const wb = H * 0.03;
  // spine
  const pHips = V(0, croupY - D * 0.32, hz), pS1 = V(0, backY(lerp(hz, fz, 0.36)) - D * 0.34, lerp(hz, fz, 0.36)), pS2 = V(0, backY(lerp(hz, fz, 0.68)) - D * 0.34, lerp(hz, fz, 0.68));
  const pChest = V(0, H - D * 0.36, fz - 0.04 * H);
  bone('hips', null, pHips); bone('spine1', 'hips', pS1); bone('spine2', 'spine1', pS2); bone('chest', 'spine2', pChest);
  // neck: from the base in front of the withers up to the poll
  const na = (S.neck.ang ?? 40) * Math.PI / 180, nl = S.neck.len * H, nBase = V(0, H - D * (S.neck.base ?? 0.3), fz + 0.06 * H);
  const nDir = V(0, Math.sin(na), Math.cos(na)), poll = nBase.clone().addScaledVector(nDir, nl);
  if (S.neck.arch) poll.y += S.neck.arch * nl * 0.1;
  const nMid1 = nBase.clone().lerp(poll, 0.36).add(V(0, (S.neck.arch || 0) * nl * 0.08, 0)), nMid2 = nBase.clone().lerp(poll, 0.7).add(V(0, (S.neck.arch || 0) * nl * 0.1, 0));
  bone('neck1', 'chest', nBase); bone('neck2', 'neck1', nMid1); bone('neck3', 'neck2', nMid2); bone('head', 'neck3', poll);
  const tw = chainW([V(0, pHips.y, hz - 0.22 * B), pHips, pS1, pS2, pChest, nBase], [bi.hips, bi.hips, bi.spine1, bi.spine2, bi.chest], -1, bi.neck1, wb * 1.5);
  const nw = chainW([nBase, nMid1, nMid2, poll], [bi.neck1, bi.neck2, bi.neck3], bi.chest, bi.head, wb);
  const fur = S.furNoise ?? [0.004 * H, 22 / H], T = o => ({ w: tw, k: 0.09 * H, noise: fur, zone: 'body', ...o });
  // torso
  const bar = S.barrel ?? 1, sag = S.sag ?? 0, tuck = S.tuck ?? 0;
  ell(V(0, H - D * 0.5, fz - 0.13 * H), V(W, D * 0.53, 0.3 * B), null, T({ zone: 'chest' }));
  ell(V(0, H - D * (0.55 + sag * 0.12) + tuck * D * 0.12, zM + 0.02 * B), V(W * 1.05 * bar, D * (0.5 + sag * 0.08 - tuck * 0.14), 0.34 * B), qE(tuck * 0.12, 0, 0), T({ zone: 'belly' }));
  ell(V(0, croupY - D * 0.44, hz + 0.01 * B), V(W * 0.95, D * 0.45, 0.22 * B), null, T({ zone: 'rump' }));
  cone(V(0, croupY - D * 0.12, hz - 0.05 * B), V(0, H - D * 0.12, fz - 0.12 * H), D * 0.2, D * 0.22, T({ zone: 'back', fd: V(0, 0, -1) }));   // the top line
  ell(V(0, H - D * 0.68, fz + 0.03 * H), V(W * 0.8, D * 0.32, 0.12 * B), null, T({ zone: 'chest' }));                                          // brisket
  if (S.hump) ell(V(0, H + D * 0.05, fz - 0.05 * H), V(W * 0.8, D * 0.3 * S.hump, 0.2 * B), null, T({ zone: 'back', fl: 1.6 }));
  if (S.shell) {
    ell(V(0, H - D * 0.35, zM), V(W * 1.5, D * 0.75, B * 0.62), null, { w: tw, k: 0.02 * H, zone: 'shell', l: 'shell', noise: [0.004 * H, 20 / H], fl: 0 });
    ell(V(0, H - D * 0.95, zM), V(W * 1.45, D * 0.18, B * 0.58), null, { w: tw, k: 0.03 * H, zone: 'shell', l: 'plastron', fl: 0 });
  }
  if (S.udder) { ell(V(0, H - D * 1.02, hz + 0.12 * B), V(W * 0.45, D * 0.18, 0.12 * B), null, T({ l: 'skin', zone: 'belly', k: 0.05 * H })); }
  // neck
  const nr0 = D * (S.neck.r0 ?? 0.4), nr1 = (S.neck.r1 ?? 0.55) * nr0, nfl = S.neck.flat ?? 0.7;
  const qN = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), nDir);
  for (let i = 0; i < 4; i++) {
    const t = i / 3, c = nBase.clone().lerp(poll, 0.1 + t * 0.72).add(V(0, (S.neck.arch || 0) * nl * 0.09 * Math.sin(t * Math.PI), 0)), r = lerp(nr0, nr1, t);
    ell(c, V(r * nfl, r, nl * 0.3), qN, { w: nw, k: 0.07 * H, noise: fur, zone: 'neck', fd: V(0, -0.6, -0.8), fl: S.neck.ruff ? lerp(2.2, 1.4, t) : 1 });
  }
  if (S.dewlap) ell(nBase.clone().lerp(poll, 0.45).add(V(0, -nr0 * 0.75, 0)), V(nr0 * 0.25, nr0 * 0.55 * S.dewlap, nl * 0.35), qN, { w: nw, k: 0.05 * H, zone: 'neck', l: 'fur' });
  // head
  ctx.neckBase = nBase; ctx.neckDir = nDir.clone(); ctx.neckLen = nl;
  ctx.neckTop = t => { const c = nBase.clone().lerp(poll, 0.08 + t * 0.86); c.y += (S.neck.arch || 0) * nl * 0.09 * Math.sin(t * Math.PI) + lerp(nr0, nr1, t) * 0.92; return c; };
  const head = headPlan(S, ctx, poll, J, nw);
  // legs
  const legX = S.legX ?? W * 0.62;
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R', sp = sprawl ? 1 : 0;
    // front
    const F = LG.F.map(([z, y], i) => V(s * legX * (1 + sp * i * 0.5), y * H * (S.legLenF ?? 1) + (i === 0 ? H * (1 - (S.legLenF ?? 1)) * 0.62 : 0), fz + z * H));
    if (S.legLenF && S.legLenF !== 1) for (let i = 1; i < 5; i++) F[i].y = LG.F[i][1] * H * S.legLenF;
    const scapTop = V(s * W * 0.55, H * 0.94, fz - 0.14 * H);
    bone('scap' + X, 'chest', scapTop); bone('upperArm' + X, 'scap' + X, F[0]); bone('foreArm' + X, 'upperArm' + X, F[1]); bone('hand' + X, 'foreArm' + X, F[2]); bone('toeF' + X, 'hand' + X, F[3]);
    const fw = chainW([pChest, scapTop, F[0], F[1], F[2], F[3], F[4]], [bi.chest, bi['scap' + X], bi['upperArm' + X], bi['foreArm' + X], bi['hand' + X], bi['toeF' + X]], -1, -1, wb * 0.8);
    const rF = LG.rF.map(r => r * H * lr);
    ell(scapTop.clone().lerp(F[0], 0.5).add(V(s * W * 0.18, 0, 0)), V(W * 0.36, D * 0.4, 0.11 * B), qE(-0.35, 0, 0), { w: fw, k: 0.08 * H, noise: fur, zone: 'body', fd: V(0, -1, 0) });
    cone(F[0], F[1], rF[0], rF[1], { w: fw, k: 0.07 * H, noise: fur, zone: 'body', fd: V(0, -1, 0) });
    cone(F[1].clone().add(V(0, 0.02 * H, -0.01 * H)), F[2], rF[2], rF[3], { w: fw, k: 0.035 * H, zone: 'leg', fd: V(0, -1, 0), noise: [fur[0] * 0.4, fur[1] * 1.5], fl: 0.6 });
    cone(F[2], F[3], rF[4], rF[5], { w: fw, k: 0.02 * H, zone: 'leg', fd: V(0, -1, 0), fl: 0.4 });
    if (S.leg === 'hoof') ell(F[2].clone().add(V(0, 0.005 * H, 0.006 * H)), V(rF[3] * 1.15, rF[3] * 1.3, rF[3] * 1.1), null, { w: fw, k: 0.02 * H, zone: 'leg', fl: 0.4 });   // knee
    foot(S, F, s, fw, rF, 'F', ctx, J);
    // hind
    const R = LG.R.map(([z, y]) => V(s * legX * 0.97, y * H * (S.legLenR ?? 1), hz + z * H)); R[0].y = Math.min(R[0].y, croupY - D * 0.3);
    if (sprawl) for (let i = 1; i < 5; i++) R[i].x *= 1 + i * 0.45;
    bone('thigh' + X, 'hips', R[0]); bone('shin' + X, 'thigh' + X, R[1]); bone('foot' + X, 'shin' + X, R[2]); bone('toeH' + X, 'foot' + X, R[3]);
    const hw = chainW([V(s * legX * 0.6, croupY - D * 0.12, hz), R[0], R[1], R[2], R[3], R[4]], [bi.hips, bi['thigh' + X], bi['shin' + X], bi['foot' + X], bi['toeH' + X]], -1, -1, wb * 0.8);
    const rR = LG.rR.map(r => r * H * lr);
    ell(R[0].clone().lerp(R[1], 0.42).add(V(s * W * 0.08, 0.02 * H, -0.03 * B)), V(W * 0.5, D * 0.55, 0.16 * B), qE(0.25, 0, 0), { w: hw, k: 0.08 * H, noise: fur, zone: 'body', fd: V(0, -1, -0.3) });   // quarters
    cone(R[0], R[1], rR[0], rR[1], { w: hw, k: 0.07 * H, noise: fur, zone: 'body', fd: V(0, -1, 0) });
    cone(R[1], R[2], rR[2], rR[3], { w: hw, k: 0.04 * H, zone: 'leg', fd: V(0, -1, 0), noise: [fur[0] * 0.5, fur[1] * 1.5], fl: 0.7 });
    ell(R[1].clone().lerp(R[2], 0.3).add(V(0, 0, -0.02 * H)), V(rR[2] * 0.9, (R[1].y - R[2].y) * 0.35, rR[2] * 1.15), qE(-0.5, 0, 0), { w: hw, k: 0.04 * H, zone: 'leg', fd: V(0, -1, 0) });   // gaskin
    if (S.leg !== 'plant') ell(R[2].clone().add(V(0, 0.01 * H, -0.012 * H)), V(rR[3] * 0.9, rR[3] * 1.3, rR[3] * 1.4), null, { w: hw, k: 0.02 * H, zone: 'leg', fl: 0.5 });   // hock point
    cone(R[2], R[3], rR[4], rR[5], { w: hw, k: 0.02 * H, zone: 'leg', fd: V(0, -1, 0), fl: 0.4 });
    foot(S, R, s, hw, rR, 'H', ctx, J);
  }
  // tail
  tailPlan(S, ctx, V(0, croupY - D * 0.12, hz - 0.2 * B - (S.tailBack ?? 0) * H), J);
  if (S.spikes) { const sp = [...[0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map(t => [nBase.clone().lerp(poll, t), nw]), ...[0.1, 0.35, 0.6, 0.85].map(t => [V(0, backY(lerp(hz, fz, t)), lerp(hz, fz, t)), tw])];
    if (J.tailPts) J.tailPts.slice(0, -1).forEach(p => sp.push([p.clone(), null]));
    sp.forEach(([p, w], i) => { const top = p.clone(); const r = H * (w === nw ? 0.03 : w ? 0.05 : 0.04); top.y += (w === tw ? 0.0 : w === nw ? D * 0.38 * (S.neck.r0 ?? 0.4) : S.tail.r * 0.8);
      cone(top.clone().add(V(0, -r * 0.5, 0)), top.clone().add(V(0, r * 2.4, -r * 1.2)), r, r * 0.08, { w: w || ((x, y, z, add) => { let b = 0, bd = 1e9; J.tailPts.forEach((q, k) => { const d = q.distanceToSquared(V(x, y, z)); if (d < bd && k < J.tailPts.length - 1) { bd = d; b = k; } }); add(bi['tail' + (b + 1)], 1); }), k: r * 0.4, l: 'horn', zone: 'spike', fl: 0 }); }); }
  if (S.wings) dragonWings(S, ctx, J, pChest);
  return { J, head };
}

// bat-like wings: arm (wingA humerus, wingB forearm, wingC hand) + three finger bones, membrane skinned across the fingers and down to the flank
function dragonWings(S, ctx, J, pChest) {
  const { bone, bi, props } = ctx, H = S.H, half = S.wings.span / 2, col = C3(S.coat.base).multiplyScalar(0.7), mcol = C3(S.coat.dorsal || S.coat.base);
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R', p0 = V(s * S.W * 0.7, H * 1.02, J.fz - 0.12 * H), p1 = p0.clone().add(V(s * half * 0.28, H * 0.22, -half * 0.06)), p2 = p1.clone().add(V(s * half * 0.32, -H * 0.05, half * 0.04));
    bone('wingA' + X, 'chest', p0); bone('wingB' + X, 'wingA' + X, p1); bone('wingC' + X, 'wingB' + X, p2);
    const tips = [[0.42, 0.15, -0.05], [0.4, -0.25, -0.3], [0.25, -0.55, -0.55]].map(([a, b, c]) => p2.clone().add(V(s * half * a, H * b, half * c)));
    const fid = tips.map((t, i) => bone('finger' + (i + 1) + X, 'wingC' + X, p2.clone().lerp(t, 0.03)));
    const aw = chainW([p0, p1, p2, tips[0]], [bi['wingA' + X], bi['wingB' + X], bi['wingC' + X]], bi.chest, -1, H * 0.05);
    cone(p0, p1, H * 0.07, H * 0.045, { w: aw, k: H * 0.06, zone: 'wing', l: 'skin', fl: 0 }); cone(p1, p2, H * 0.045, H * 0.03, { w: aw, k: H * 0.03, zone: 'wing', l: 'skin', fl: 0 });
    ell(p1, V(H * 0.06, H * 0.06, H * 0.06), null, { w: aw, k: H * 0.03, zone: 'wing', l: 'skin' });
    tips.forEach((t, i) => props.push({ geo: tubeGeo(curvePts([p2, p2.clone().lerp(t, 0.5).add(V(0, H * 0.04, 0)), t], 6), [0.028, 0.024, 0.02, 0.015, 0.01, 0.004].map(r => r * H), 6, (u, v, c) => c.copy(col)), bone: fid[i], mat: [0.5, 0, 0.3, 0.1], lod: 1 }));
    const claw = clawProp(p2.clone().add(V(0, H * 0.03, H * 0.03)), H * 0.12, '#1a1612', bi['wingC' + X]); props.push(claw);
    // membrane: rows from the leading edge to the trailing edge between fingers, last panel down to the flank
    const edges = [p1.clone().lerp(p0, 0.2), ...tips, V(s * S.W * 0.9, H * 0.85, J.hz + 0.1 * H)], boneAt = [bi['wingB' + X], ...fid, bi.spine1];
    const pos = [], cc = [], idx = [], nr = 8, cl = new THREE.Color();
    for (let e = 0; e < edges.length - 1; e++) {
      const A = edges[e], Bq = edges[e + 1], base = pos.length / 3;
      for (let i = 0; i <= nr; i++) { const t = i / nr; for (let j = 0; j <= 4; j++) { const u = j / 4, root = p2.clone().lerp(e === edges.length - 2 ? p0 : p2, u * 0.0); const a = root.clone().lerp(A, t), b = root.clone().lerp(Bq, t), m = a.clone().lerp(b, u);
          const sag = Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, t * 1.2)) * H * 0.06; m.y -= sag; m.z += sag * 0.4; pos.push(m.x, m.y, m.z); cl.copy(mcol).lerp(new THREE.Color('#c07040'), 0.25 * Math.sin(Math.PI * u) * t).multiplyScalar(0.8 + 0.2 * Math.sin(t * 30) * 0.2); cc.push(cl.r, cl.g, cl.b); } }
      for (let i = 0; i < nr; i++) for (let j = 0; j < 4; j++) { const a = base + i * 5 + j, b = a + 5; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
    // two-sided: duplicate flipped
    const n0 = pos.length / 3; for (let i = 0; i < n0; i++) { pos.push(pos[i * 3], pos[i * 3 + 1] - 0.004 * H, pos[i * 3 + 2]); cc.push(cc[i * 3] * 0.8, cc[i * 3 + 1] * 0.8, cc[i * 3 + 2] * 0.8); }
    const m0 = idx.length; for (let i = 0; i < m0; i += 3) idx.push(idx[i] + n0, idx[i + 2] + n0, idx[i + 1] + n0);
    if (s < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3)); g.setIndex(idx); g.computeVertexNormals();
    const segs = edges.map((e, i) => [p2, e, boneAt[i]]);
    props.push({ geo: g, skin: (x, y, z, add) => { const P = V(x, y, z); const ws = segs.map(([a, b, bn]) => { const d = b.clone().sub(a), t = clamp(P.clone().sub(a).dot(d) / d.lengthSq(), 0, 1); return [bn, 1 / (a.clone().addScaledVector(d, t).distanceToSquared(P) + H * H * 0.002)]; }).sort((a, b) => b[1] - a[1]); add(ws[0][0], ws[0][1]); add(ws[1][0], ws[1][1]); }, mat: [0.55, 0.2, 0.4, 0.05], lod: 1 });
  }
}
function foot(S, P, s, w, r, end, ctx, J) {
  const props = ctx.props, H = S.H, k = S.leg, fl = P[3], tp = P[4];
  if (k === 'hoof') {
    cone(fl, V(fl.x, 0.045 * H, tp.z - 0.012 * H), r[5] * 1.15, r[6] * 1.1, { w, k: 0.015 * H, zone: 'leg', fd: V(0, -1, 0.3), fl: 0.3 });                      // fetlock + pastern
    ell(fl.clone().add(V(0, 0.004 * H, -0.01 * H * (end === 'F' ? 1 : -1))), V(r[5] * 1.35, r[5] * 1.3, r[5] * 1.4), null, { w, k: 0.015 * H, zone: 'leg', fl: S.feather ? 4 : 0.5 });
    const hc = V(fl.x, 0, tp.z - 0.004 * H), hr = r[6] * (S.hoofR ?? 1.45);
    cone(V(hc.x, 0.05 * H, hc.z - 0.012 * H), V(hc.x, 0.0, hc.z + 0.012 * H), hr * 0.82, hr * 1.06, { w, k: 0.006 * H, l: 'hoof', zone: 'hoof', clips: [plane(V(0, -1, 0), V(0, 0.002 * H, 0))], fd: V(0, -1, 0) });
    if (S.cloven) cone(V(hc.x, -0.01 * H, hc.z + hr * 1.3), V(hc.x, 0.06 * H, hc.z + hr * 0.2), hr * 0.12, hr * 0.06, { sub: true, k: 0.004 * H, l: 'hoof', zone: 'hoof' });
  } else if (k === 'column') {
    cone(fl, V(fl.x, 0.02 * H, fl.z), r[5], r[6] * 1.1, { w, k: 0.03 * H, zone: 'leg', l: 'skin', fd: V(0, -1, 0) });
    cone(V(fl.x, 0.05 * H, fl.z + 0.01 * H), V(fl.x, 0, fl.z + 0.015 * H), r[6] * 1.05, r[6] * 1.15, { w, k: 0.02 * H, zone: 'leg', l: 'skin', clips: [plane(V(0, -1, 0), V(0, 0.002 * H, 0))] });
    for (let t = -1; t <= 1; t++) ell(V(fl.x + t * r[6] * 0.55, 0.02 * H, fl.z + r[6] * 1.0), V(r[6] * 0.28, 0.025 * H, r[6] * 0.2), null, { w, k: 0.008 * H, l: 'nail', zone: 'hoof' });
  } else {
    // paw: pad mass + toes; plantigrade: long sole
    const plant = k === 'plant', pr = r[6], c = fl.clone().lerp(tp, plant ? 0.45 : 0.4); c.y = pr * 0.62;
    cone(fl, c, r[5], pr * 0.85, { w, k: 0.02 * H, zone: 'leg', fd: V(0, -0.5, 1), fl: 0.5 });
    ell(c, V(pr * (plant ? 1.15 : 1.05), pr * 0.7, Math.abs(tp.z - fl.z) * 0.5 + pr * 0.3), null, { w, k: 0.02 * H, zone: 'paw', fd: V(0, 0, 1), fl: 0.5 });
    const toes = plant ? 5 : 4, tz = tp.z - pr * 0.25;
    for (let i = 0; i < toes; i++) {
      const a = (i / (toes - 1) - 0.5) * (plant ? 1.5 : 1.25), tx = fl.x + Math.sin(a) * pr * 0.75, tzz = tz - (1 - Math.cos(a)) * pr * 0.9;
      ell(V(tx, pr * 0.45, tzz), V(pr * (plant ? 0.3 : 0.34), pr * 0.42, pr * 0.42), null, { w, k: 0.012 * H, zone: 'paw', fd: V(0, 0, 1), fl: 0.4 });
      if (S.claws) props.push(clawProp(V(tx, pr * 0.42, tzz + pr * 0.35), pr * (plant ? 0.65 : 0.4), S.claws, bi_(ctx, (end === 'F' ? 'toeF' : 'toeH') + (s > 0 ? 'L' : 'R'))));
    }
    ell(V(c.x, 0.004 * H, c.z), V(pr * 0.7, pr * 0.16, pr * 0.65), null, { w, k: 0.01 * H, l: 'pad', zone: 'paw' });
  }
  function bi_(c, n) { return c.bi[n]; }
}
function clawProp(p, len, color, bone) {
  const pts = curvePts([p, p.clone().add(V(0, -len * 0.25, len * 0.55)), p.clone().add(V(0, -len * 0.75, len * 0.85))], 5);
  return { geo: tubeGeo(pts, [len * 0.16, len * 0.13, len * 0.1, len * 0.06, len * 0.015], 6, (t, s, c) => c.set(color).multiplyScalar(1 - t * 0.3)), bone, mat: [0.35, 0, 0, 0.3], lod: 1 };
}

function tailPlan(S, ctx, base, J) {
  const { bone, bi } = ctx, T = S.tail, H = S.H; if (!T || T.kind === 'none') return;
  const n = T.kind === 'stub' ? 2 : 5, len = T.len, ang = (T.ang ?? 50) * Math.PI / 180, pts = [base.clone()], curl = T.curl ?? 0;
  let dir = V(0, -Math.sin(ang), -Math.cos(ang)); const seg = len / n;
  for (let i = 0; i < n; i++) { const p = pts[i].clone().addScaledVector(dir, seg); pts.push(p); dir.applyAxisAngle(V(1, 0, 0), (T.bend ?? 0.12) + curl); }
  const ids = []; for (let i = 0; i < n; i++) ids.push(bone('tail' + (i + 1), i ? 'tail' + i : 'hips', pts[i]));
  const w = chainW(pts, ids, bi.hips, -1, seg * 0.35), r = T.r, k = T.kind;
  J.tailT = (x, y, z) => { let best = 0, bd = 1e9; for (let i = 0; i <= n; i++) { const d = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2 + (pts[i].z - z) ** 2; if (d < bd) { bd = d; best = i; } } return best / n; };
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    let r0, r1, fl = 1, l = 'fur', noise = [r * 0.06, 9 / r];
    if (k === 'bushy') { r0 = r * (0.55 + 0.8 * Math.sin(Math.PI * Math.min(1, t0 * 1.15 + 0.12))); r1 = r * (0.55 + 0.8 * Math.sin(Math.PI * Math.min(1, t1 * 1.15 + 0.12))); if (i === n - 1) r1 = r * 0.25; fl = 2.2; noise = [r * 0.1, 6 / r]; }
    else if (k === 'thin' || k === 'tuft' || k === 'croc') { r0 = r * (1 - t0 * 0.75); r1 = r * (1 - t1 * 0.75); fl = 0.6; if (k === 'croc') { l = 'skin'; noise = [r * 0.03, 14 / r]; } }
    else if (k === 'horse') { r0 = r * (i === 0 ? 0.8 : 1.0 + t0 * 0.4); r1 = r * (1.0 + t1 * 0.45); if (i === n - 1) r1 = r * 0.7; l = 'hair'; fl = 0; noise = [r * 0.18, 5 / r]; }
    else if (k === 'short' || k === 'stub') { r0 = r * (1 - t0 * 0.4); r1 = r * (1 - t1 * 0.4) * (i === n - 1 ? 0.7 : 1); fl = 1.6; }
    else { r0 = r * (1 - t0 * 0.6); r1 = r * (1 - t1 * 0.6); }
    cone(pts[i], pts[i + 1], r0, r1, { w, k: r * 0.5, zone: 'tail', l, fl, noise, fd: pts[i + 1].clone().sub(pts[i]) });
  }
  if (k === 'tuft') ell(pts[n].clone().lerp(pts[n - 1], 0.3), V(r * 1.4, r * 1.4, seg * 0.7), new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), pts[n].clone().sub(pts[n - 1]).normalize()), { w, k: r * 0.6, zone: 'tail', l: 'hair', noise: [r * 0.3, 4 / r], fl: 0 });
  J.tailPts = pts;
}

// ---- heads: built in the head frame (f forward along the face, u up, s side; units of head length HL from the poll) --------------------------------------
// skull [f, u, rs, ru, rf], cheek [f, u, s, rs, ru, rf], muz [[f, u, r] base .. tip], flat (muzzle width/height), nose [f, u, rs, ru, rf], jaw [[f, u, r] tmj .. chin],
// eye [f, u, s, r, yaw deg], ear { kind, at [f, u, s], len, w, tilt deg out, fwd deg }, brow
const HEADS = {
  canine: { skull: [0.2, 0.06, 0.25, 0.24, 0.27], cheek: [0.36, -0.06, 0.13, 0.1, 0.13, 0.15], muz: [[0.44, 0.0, 0.15], [0.7, -0.015, 0.12], [0.92, -0.02, 0.085]], flat: 0.92,
    nose: [0.97, 0.0, 0.07, 0.055, 0.045], jaw: [[0.3, -0.1, 0.085], [0.62, -0.12, 0.07], [0.9, -0.1, 0.05]], eye: [0.43, 0.11, 0.115, 0.048, 32], stop: 0.12,
    ear: { kind: 'point', at: [0.12, 0.2, 0.12], len: 0.36, w: 0.2, tilt: 18, fwd: -8 } },
  feline: { skull: [0.32, 0.08, 0.3, 0.29, 0.31], cheek: [0.48, -0.06, 0.18, 0.15, 0.16, 0.17], muz: [[0.6, 0.02, 0.13], [0.8, -0.04, 0.1]], flat: 1.25,
    nose: [0.88, 0.0, 0.05, 0.035, 0.03], jaw: [[0.42, -0.16, 0.08], [0.76, -0.2, 0.065]], eye: [0.63, 0.12, 0.135, 0.1, 22], stop: 0.06, whiskers: true, pads: true,
    ear: { kind: 'point', at: [0.22, 0.3, 0.16], len: 0.34, w: 0.26, tilt: 22, fwd: 5 } },
  equine: { skull: [0.14, 0.03, 0.15, 0.15, 0.17], cheek: [0.26, -0.15, 0.085, 0.065, 0.16, 0.17], muz: [[0.32, 0.02, 0.12], [0.6, 0.0, 0.095], [0.86, -0.06, 0.09]], flat: 0.78,
    nose: [0.91, -0.09, 0.08, 0.095, 0.08, 'skin'], jaw: [[0.3, -0.2, 0.06], [0.62, -0.18, 0.05], [0.86, -0.17, 0.05]], eye: [0.27, 0.06, 0.115, 0.042, 62], stop: 0.02, nostrils: 'horse',
    ear: { kind: 'horse', at: [0.03, 0.15, 0.06], len: 0.24, w: 0.08, tilt: 12, fwd: 12 } },
  bovine: { skull: [0.12, 0.05, 0.19, 0.15, 0.15], cheek: [0.3, -0.08, 0.1, 0.07, 0.13, 0.14], muz: [[0.32, 0.0, 0.15], [0.62, -0.04, 0.135], [0.84, -0.08, 0.135]], flat: 0.95,
    nose: [0.9, -0.08, 0.13, 0.1, 0.09, 'nose'], jaw: [[0.3, -0.18, 0.07], [0.65, -0.18, 0.07], [0.86, -0.2, 0.07]], eye: [0.27, 0.1, 0.165, 0.05, 66], nostrils: 'cow',
    ear: { kind: 'side', at: [0.1, 0.06, 0.18], len: 0.3, w: 0.13, tilt: 80, fwd: -10 } },
  cervid: { skull: [0.16, 0.05, 0.17, 0.16, 0.19], cheek: [0.3, -0.1, 0.09, 0.07, 0.1, 0.14], muz: [[0.36, 0.0, 0.12], [0.66, -0.03, 0.085], [0.9, -0.06, 0.06]], flat: 0.85,
    nose: [0.95, -0.05, 0.05, 0.05, 0.045, 'nose'], jaw: [[0.3, -0.15, 0.06], [0.62, -0.14, 0.045], [0.9, -0.12, 0.035]], eye: [0.33, 0.08, 0.13, 0.058, 60], nostrils: 'dog',
    ear: { kind: 'leaf', at: [0.06, 0.17, 0.1], len: 0.45, w: 0.22, tilt: 38, fwd: 5 } },
  ursine: { skull: [0.22, 0.08, 0.3, 0.26, 0.28], cheek: [0.34, -0.04, 0.2, 0.15, 0.17, 0.17], muz: [[0.48, 0.0, 0.19], [0.72, -0.01, 0.15], [0.9, -0.02, 0.11]], flat: 0.95,
    nose: [0.96, 0.0, 0.075, 0.06, 0.05], jaw: [[0.32, -0.12, 0.1], [0.62, -0.14, 0.085], [0.88, -0.12, 0.06]], eye: [0.48, 0.13, 0.12, 0.033, 25], stop: 0.1,
    ear: { kind: 'round', at: [0.12, 0.26, 0.2], len: 0.15, w: 0.13, tilt: 30, fwd: 0 } },
  ovine: { skull: [0.16, 0.06, 0.17, 0.16, 0.18], cheek: [0.3, -0.1, 0.09, 0.08, 0.1, 0.13], muz: [[0.36, 0.0, 0.13], [0.65, -0.04, 0.1], [0.88, -0.08, 0.08]], flat: 0.85,
    nose: [0.92, -0.06, 0.07, 0.06, 0.05, 'skin'], jaw: [[0.3, -0.14, 0.06], [0.62, -0.14, 0.05], [0.88, -0.14, 0.045]], eye: [0.32, 0.1, 0.14, 0.05, 66], nostrils: 'dog',
    ear: { kind: 'side', at: [0.1, 0.1, 0.13], len: 0.3, w: 0.1, tilt: 70, fwd: 0 } },
  suid: { skull: [0.2, 0.06, 0.22, 0.22, 0.24], cheek: [0.34, -0.08, 0.14, 0.12, 0.16, 0.18], muz: [[0.44, -0.01, 0.15], [0.7, -0.04, 0.11], [0.92, -0.05, 0.09]], flat: 1.0,
    nose: [0.98, -0.05, 0.1, 0.085, 0.04, 'skin'], jaw: [[0.3, -0.15, 0.09], [0.65, -0.16, 0.07], [0.88, -0.14, 0.05]], eye: [0.4, 0.13, 0.15, 0.032, 50], nostrils: 'pig',
    ear: { kind: 'leaf', at: [0.1, 0.22, 0.14], len: 0.3, w: 0.2, tilt: 35, fwd: 30 } },
  leporid: { skull: [0.3, 0.06, 0.28, 0.28, 0.32], cheek: [0.45, -0.1, 0.17, 0.14, 0.16, 0.18], muz: [[0.6, -0.02, 0.17], [0.82, -0.08, 0.13]], flat: 1.05,
    nose: [0.9, -0.04, 0.05, 0.04, 0.035, 'skin'], jaw: [[0.4, -0.18, 0.08], [0.78, -0.2, 0.06]], eye: [0.48, 0.12, 0.2, 0.085, 75], pads: true, nostrils: 'dog',
    ear: { kind: 'long', at: [0.18, 0.3, 0.08], len: 0.95, w: 0.22, tilt: 12, fwd: -12 } },
  elephant: { skull: [0.2, 0.15, 0.27, 0.34, 0.3], cheek: [0.38, -0.05, 0.16, 0.12, 0.18, 0.2], muz: [[0.5, 0.0, 0.2], [0.7, -0.1, 0.17]], flat: 1.0,
    nose: null, jaw: [[0.3, -0.25, 0.12], [0.6, -0.3, 0.1]], eye: [0.42, 0.06, 0.25, 0.028, 70], trunk: true,
    ear: { kind: 'elephant', at: [0.12, 0.12, 0.24], len: 0.85, w: 0.75, tilt: 70, fwd: -25 } },
  croc: { skull: [0.12, 0.06, 0.24, 0.13, 0.2], cheek: [0.24, -0.02, 0.17, 0.09, 0.08, 0.16], muz: [[0.36, 0.01, 0.13], [0.66, -0.0, 0.1], [0.93, 0.0, 0.085]], flat: 1.75,
    nose: [0.97, 0.05, 0.07, 0.045, 0.045, 'skin'], jaw: [[0.12, -0.09, 0.11], [0.6, -0.08, 0.075], [0.94, -0.06, 0.06]], eye: [0.17, 0.16, 0.1, 0.05, 55], nostrils: 'pig', ear: { kind: 'none' } },
  turtle: { skull: [0.25, 0.05, 0.26, 0.24, 0.32], cheek: [0.38, -0.05, 0.16, 0.13, 0.13, 0.16], muz: [[0.55, 0.0, 0.2], [0.82, -0.05, 0.15]], flat: 1.05,
    nose: [0.9, 0.0, 0.05, 0.04, 0.03, 'skin'], jaw: [[0.3, -0.13, 0.13], [0.82, -0.15, 0.1]], eye: [0.5, 0.1, 0.19, 0.075, 62], ear: { kind: 'none' } },
  frog: { skull: [0.32, 0.05, 0.45, 0.24, 0.42], cheek: [0.42, -0.06, 0.3, 0.15, 0.15, 0.3], muz: [[0.62, 0.0, 0.3], [0.86, -0.03, 0.2]], flat: 1.45,
    nose: null, jaw: [[0.2, -0.13, 0.16], [0.86, -0.1, 0.12]], eye: [0.42, 0.27, 0.26, 0.15, 55], ear: { kind: 'none' } },
  giraffe: { skull: [0.14, 0.04, 0.14, 0.13, 0.16], cheek: [0.28, -0.1, 0.08, 0.06, 0.1, 0.14], muz: [[0.32, 0.0, 0.11], [0.62, -0.03, 0.085], [0.88, -0.07, 0.08]], flat: 0.8,
    nose: [0.92, -0.07, 0.07, 0.07, 0.06, 'skin'], jaw: [[0.28, -0.14, 0.055], [0.62, -0.14, 0.045], [0.88, -0.14, 0.045]], eye: [0.27, 0.07, 0.12, 0.048, 62], nostrils: 'horse',
    ear: { kind: 'leaf', at: [0.02, 0.1, 0.11], len: 0.32, w: 0.1, tilt: 70, fwd: -10 }, ossicones: true },
};

function headPlan(S, ctx, poll, J, nw) {
  const { bone, bi, props } = ctx, Hd = { ...HEADS[S.head.style], ...S.head }, HL = Hd.len, a = (Hd.ang ?? 30) * Math.PI / 180, H = S.H;
  const f = V(0, -Math.sin(a), Math.cos(a)), u = V(0, Math.cos(a), Math.sin(a)), qh = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a);
  const hp = (F, U, Sd = 0) => poll.clone().addScaledVector(f, F * HL).addScaledVector(u, U * HL).add(V(Sd * HL, 0, 0));
  const R = (rs, ru, rf) => V(rs * HL, ru * HL, rf * HL);
  const hb = bi.head, hn = [0.0012 * HL / 0.25, 60 / HL * 0.25], back = f.clone().negate();
  const O = o => ({ w: hb, k: 0.05 * HL, zone: 'head', noise: hn, fd: back, ...o });
  const tmj = hp(Hd.jaw[0][0], Hd.jaw[0][1]); bone('jaw', 'head', tmj);
  const jw = (x, y, z, add) => add(bi.jaw, 1);
  // skull, cheeks, muzzle, jaw
  const sk = Hd.skull; ell(hp(sk[0], sk[1]), R(sk[2], sk[3], sk[4]), qh, O({ fl: 0.7 }));
  if (Hd.stop) ell(hp(Hd.eye[0] - 0.02, Hd.eye[1] + 0.03), R(Hd.eye[2] * 0.75, 0.07, 0.1), qh, O({ k: 0.06 * HL }));   // brow / stop
  const ch = Hd.cheek; for (const s of [1, -1]) ell(hp(ch[0], ch[1], ch[2] * s), R(ch[3], ch[4], ch[5]), qh, O({ zone: 'head', fl: S.head.ruff ? 2 : 0.8 }));
  const mz = Hd.muz, fl = Hd.flat;
  for (let i = 0; i < mz.length; i++) {
    const [F, U, r] = mz[i], rn = i < mz.length - 1 ? mz[i + 1] : null;
    ell(hp(F, U), R(r * fl, r, rn ? (rn[0] - F) * 0.7 + r * 0.3 : r * 0.9), qh, O({ zone: 'muzzle', k: 0.06 * HL, fl: 0.45 }));
  }
  const jl = Hd.jaw; for (let i = 0; i < jl.length - 1; i++) cone(hp(jl[i][0], jl[i][1]), hp(jl[i + 1][0], jl[i + 1][1]), jl[i][2] * HL, jl[i + 1][2] * HL, O({ w: jw, zone: 'jaw', k: 0.04 * HL, fl: 0.5, fd: back }));
  // mouth line, lips
  const mEnd = jl[jl.length - 1], mStart = jl.length > 2 ? jl[1] : jl[0];
  const mc = hp((mStart[0] + mEnd[0]) * 0.5 + 0.06, (mStart[1] + mEnd[1]) * 0.5 + mEnd[2] * 0.75);
  ell(mc, R(fl * mz[mz.length - 1][2] * 1.12, 0.009, (mEnd[0] - mStart[0]) * 0.55), qh, { sub: true, k: 0.012 * HL, l: 'lip', zone: 'muzzle' });
  if (Hd.flews) for (const s of [1, -1]) ell(hp(mEnd[0] - 0.12, mEnd[1] + 0.02, s * mz[mz.length - 1][2] * fl * 0.85), R(0.05, 0.08, 0.16), qh, O({ zone: 'muzzle', fl: 0.4 }));
  // nose
  if (Hd.nose) {
    const nz = Hd.nose, nl = nz[5] || 'nose'; ell(hp(nz[0], nz[1]), R(nz[2], nz[3], nz[4]), qh, O({ l: nl, zone: 'muzzle', k: 0.02 * HL, noise: [0.0015 * HL, 300 / HL], fl: 0 }));
    const kind = Hd.nostrils || 'dog';
    for (const s of [1, -1]) {
      if (kind === 'horse') ell(hp(nz[0] + 0.02, nz[1] + 0.035, s * nz[2] * 0.62), R(0.022, 0.045, 0.03), qh.clone().multiply(qE(0.3, 0, s * 0.25)), { sub: true, k: 0.02 * HL, l: 'nostril', zone: 'muzzle' });
      else if (kind === 'cow') ell(hp(nz[0] + nz[4] * 0.8, nz[1] + 0.02, s * nz[2] * 0.55), R(0.03, 0.022, 0.03), qh, { sub: true, k: 0.012 * HL, l: 'nostril', zone: 'muzzle' });
      else if (kind === 'pig') ell(hp(nz[0] + nz[4] * 0.95, nz[1], s * nz[2] * 0.38), R(0.025, 0.03, 0.03), qh, { sub: true, k: 0.008 * HL, l: 'nostril', zone: 'muzzle' });
      else ell(hp(nz[0] + nz[4] * 0.75, nz[1] - nz[3] * 0.05, s * nz[2] * 0.42), R(nz[2] * 0.26, nz[3] * 0.2, nz[4] * 0.4), qh.clone().multiply(qE(0, 0, s * 0.5)), { sub: true, k: 0.006 * HL, l: 'nostril', zone: 'muzzle' });
    }
    if (kind === 'dog') cone(hp(nz[0] + nz[4] * 0.9, nz[1] - nz[3] * 0.3), hp(nz[0] + nz[4] * 0.4, nz[1] - nz[3] - 0.03), 0.006 * HL, 0.006 * HL, { sub: true, k: 0.004 * HL, l: 'nostril', zone: 'muzzle' });   // philtrum
  }
  if (Hd.pads) for (const s of [1, -1]) ell(hp(mz[mz.length - 1][0] - 0.02, mz[mz.length - 1][1] - 0.04, s * 0.075), R(0.085, 0.07, 0.075), qh, O({ zone: 'muzzle', fl: 0.5 }));
  // eyes
  const [eF, eU, eS, eR, eY] = Hd.eye;
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R', yaw = eY * Math.PI / 180, c = hp(eF, eU, s * eS);
    const dir = f.clone().multiplyScalar(Math.cos(yaw)).add(V(s * Math.sin(yaw), 0, 0)).addScaledVector(u, 0.08).normalize();
    const ec = c.clone().addScaledVector(dir, -eR * HL * 0.35);
    ell(c.clone().addScaledVector(dir, eR * HL * 0.1), R(eR * 1.05, eR * 0.95, eR * 1.05), qh, { sub: true, k: 0.012 * HL, l: 'lid', zone: 'head' });
    ell(c.clone().addScaledVector(u, eR * HL * 0.9).addScaledVector(dir, -eR * HL * 0.25), R(eR * 1.3, eR * 0.55, eR * 1.1), qh, O({ k: 0.03 * HL, fl: 0.5 }));   // upper lid / brow
    const eid = bone('eye' + X, 'head', ec);
    props.push(eyeProp(ec, eR * HL, dir, S.iris || '#5a3a1c', PUPIL[S.pupil || 'round'], eid));
    J['eye' + X] = { c: ec, dir };
  }
  // ears
  const E = Hd.ear;
  for (const s of [1, -1]) {
    if (E.kind === 'none') break;
    const X = s > 0 ? 'L' : 'R', base = hp(E.at[0], E.at[1], s * E.at[2]), eid = bone('ear' + X, 'head', base);
    const tilt = E.tilt * Math.PI / 180, fwd = E.fwd * Math.PI / 180;
    const ed = u.clone().multiplyScalar(Math.cos(tilt)).add(V(s * Math.sin(tilt), 0, 0)).applyAxisAngle(V(1, 0, 0), -fwd).normalize();   // up the ear
    const en = f.clone().applyAxisAngle(V(0, 1, 0), s * 0.35).normalize();                                                         // the ear opening faces forward-out
    const el = E.len * HL, ew = E.w * HL, th = Math.max(ew * 0.18, S.minThick || 0);
    const ew_ = (x, y, z, add) => { const t = sstep(-0.05 * el, 0.25 * el, (x - base.x) * ed.x + (y - base.y) * ed.y + (z - base.z) * ed.z); add(eid, t); if (t < 1) add(hb, 1 - t); };
    const qEar = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(en.clone().cross(ed).normalize(), ed, en.clone().sub(ed.clone().multiplyScalar(en.dot(ed))).normalize()));
    const EO = o => ({ w: ew_, k: 0.025 * HL, zone: 'ear', fd: ed, fl: 0.6, ...o });
    if (E.kind === 'flop') {
      const pts = [base, base.clone().addScaledVector(ed, el * 0.25).add(V(s * ew * 0.4, 0, 0)), base.clone().add(V(s * ew * 0.6, -el * 0.55, f.z * el * 0.15)), base.clone().add(V(s * ew * 0.55, -el * 0.85, f.z * el * 0.2))];
      for (let i = 0; i < 3; i++) { const c = pts[i].clone().lerp(pts[i + 1], 0.5), d = pts[i + 1].clone().sub(pts[i]); const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
        ell(c, V(th * 1.3, d.length() * 0.62, ew * (0.42 + i * 0.08)), q.multiply(qE(0, s * 0.4, 0)), EO({ fd: d, fl: 0.9 })); }
      J['ear' + X] = { base, dir: V(0, -1, 0), len: el };
    } else if (E.kind === 'round') {
      ell(base.clone().addScaledVector(ed, el * 0.45), V(ew * 0.55, el * 0.55, th * 1.6), qEar, EO({ fl: 1.4 }));
      ell(base.clone().addScaledVector(ed, el * 0.5).addScaledVector(en, th * 1.3), V(ew * 0.33, el * 0.33, th * 0.9), qEar, { sub: true, k: 0.02 * HL, zone: 'ear', l: 'fur' });
      J['ear' + X] = { base, dir: ed, len: el };
    } else if (E.kind === 'elephant') {
      const c = base.clone().add(V(s * ew * 0.25, -el * 0.25, -ew * 0.35));
      ell(c, V(Math.max(th, 0.035 * H) * 0.6, el * 0.55, ew * 0.55), qE(0, s * 0.35, s * 0.1), { w: (x, y, z, add) => { const t = sstep(0, ew * 0.35, Math.abs(x - base.x) + Math.abs(z - base.z) * 0.5); add(eid, t); if (t < 1) add(hb, 1 - t); }, k: 0.04 * H, zone: 'ear', l: 'skin', noise: [0.004 * H, 30 / H] });
      J['ear' + X] = { base, dir: V(s, 0, -0.4), len: el };
    } else {
      // pointed / leaf / horse / long / side: a thin cupped leaf (its own mesh: an SDF this thin would need a far finer grid), rim rolled forward,
      // coat colour on the back, the inner colour inside; a small SDF bulge where it roots into the head
      const wid = t => ew * (E.kind === 'leaf' || E.kind === 'long' || E.kind === 'side' ? Math.sin(Math.PI * (0.12 + t * 0.86)) * 0.55 + 0.04 * (1 - t) : E.kind === 'horse' ? Math.pow(Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.8)), 0.8) * (1 - t * 0.35) * 0.6 : Math.pow(1 - t, 0.85) * 0.58);
      ell(base.clone().addScaledVector(ed, el * 0.06), V(wid(0.05) * 0.9, el * 0.16, th * 1.5), qEar, EO({}));
      const en2 = en.clone().sub(ed.clone().multiplyScalar(en.dot(ed))).normalize(), sd = en2.clone().cross(ed).normalize();
      const NS = 10, SG = 16, pos = [], col = [], ain = [], aao = [], idx = [], lean = E.kind === 'side' ? -0.12 : E.kind === 'horse' ? 0.06 : 0;
      for (let i = 0; i <= NS; i++) {
        const t = i / NS, w = Math.max(wid(t), ew * 0.012), cup = w * (E.kind === 'horse' ? 0.75 : 0.6) * (1 - t * 0.6), tk = Math.max(th * 0.42 * (1 - t * 0.7), HL * 0.0025);
        const c = base.clone().addScaledVector(ed, el * (0.04 + t * 0.98)).addScaledVector(en2, -cup * 0.35 + el * t * t * 0.05).add(V(0, el * lean * t, 0));
        for (let k = 0; k <= SG; k++) {
          const ang = k / SG * TAU, cv = Math.cos(ang), sv = Math.sin(ang), rim = Math.pow(Math.abs(cv), 3);
          const P = c.clone().addScaledVector(sd, s * cv * w).addScaledVector(en2, cv * cv * cup + sv * tk * (1 - rim * 0.6) + rim * tk * 0.3);
          pos.push(P.x, P.y, P.z); const front = sstep(0.05, 0.4, sv) * (1 - sstep(0.62, 0.86, Math.abs(cv))) * (1 - sstep(0.8, 0.98, t));
          ain.push(front); aao.push(1 - front * (1 - Math.abs(cv)) * 0.55 * (1 - t * 0.5)); col.push(0.5, 0.5, 0.5);
        }
      }
      for (let i = 0; i < NS; i++) for (let k = 0; k < SG; k++) { const a0 = i * (SG + 1) + k, b0 = a0 + SG + 1; if (s > 0) idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1); else idx.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aIn', new THREE.Float32BufferAttribute(ain, 1)); g.setAttribute('aAO', new THREE.Float32BufferAttribute(aao, 1)); g.setIndex(idx); g.computeVertexNormals();
      const fa = new Float32Array((NS + 1) * (SG + 1) * 4); for (let i = 0; i < fa.length; i += 4) { fa[i] = ed.x; fa[i + 1] = ed.y; fa[i + 2] = ed.z; } g.setAttribute('aFur', new THREE.BufferAttribute(fa, 4));
      props.push({ geo: g, skin: ew_, coat: 'ear', mat: [0.8, 0.55, 0.7, 0], lod: 2 });
      J['ear' + X] = { base, dir: ed, len: el };
    }
  }
  J.earIn = (x, y, z, nx, ny, nz) => { const e = x > 0 ? J.earL : J.earR; if (!e) return 0; return clamp(nz * f.z + ny * f.y, 0, 1) * 1.2; };
  // markings in head space
  J.mask = (x, y, z) => { const p = V(x, y, z).sub(poll), F = p.dot(f) / HL, U = p.dot(u) / HL; return sstep(0.25, 0.4, F) * sstep(-0.02, 0.08, U) * (1 - sstep(0.7, 0.85, F)) * 0.0; };
  J.blaze = (x, y, z) => { const p = V(x, y, z).sub(poll), F = p.dot(f) / HL, U = p.dot(u) / HL; if (F < 0.1 || F > 1.1 || U < 0) return 0; const w = (S.blazeW ?? 0.05) * (1 + F * 0.6); return (1 - sstep(w * 0.8, w * 1.2, Math.abs(x) / HL)) * sstep(0.1, 0.18, F); };
  // style extras
  if (Hd.whiskers) for (const s of [1, -1]) for (let i = 0; i < 6; i++) {
    const r0 = hp(mz[mz.length - 1][0] - 0.02, mz[mz.length - 1][1] - 0.02 - i * 0.012, s * 0.11), d = V(s * 0.9, 0.12 - i * 0.07, 0.35 + i * 0.05).normalize();
    const pts = curvePts([r0, r0.clone().addScaledVector(d, 0.45 * HL).add(V(0, -0.02 * HL, 0)), r0.clone().addScaledVector(d, 0.85 * HL).add(V(0, -0.09 * HL, -0.05 * HL))], 5);
    props.push({ geo: tubeGeo(pts, [0.006, 0.005, 0.004, 0.003, 0.0015].map(r => r * HL), 3, (t, ss, c) => c.set('#f4f0e6')), bone: hb, mat: [0.3, 0, 0, 0.2], lod: 0 });
  }
  if (Hd.trunk) {
    const n = 6, tl = S.head.trunkLen * H, pts = [hp(0.72, -0.08)]; let d = f.clone().applyAxisAngle(V(1, 0, 0), 0.5);
    for (let i = 0; i < n; i++) { pts.push(pts[i].clone().addScaledVector(d, tl / n)); d.applyAxisAngle(V(1, 0, 0), 0.08); }
    const ids = []; for (let i = 0; i < n; i++) ids.push(bone('trunk' + (i + 1), i ? 'trunk' + i : 'head', pts[i]));
    const tw = chainW(pts, ids, hb, -1, tl / n * 0.3);
    for (let i = 0; i < n; i++) cone(pts[i], pts[i + 1], HL * lerp(0.17, 0.06, i / n), HL * lerp(0.17, 0.06, (i + 1) / n), { w: tw, k: 0.05 * HL, zone: 'muzzle', l: 'skin', noise: [0.004 * HL, 40 / HL], fd: back });
    ell(pts[n], R(0.07, 0.07, 0.04), qh, { w: ids[n - 1], k: 0.02 * HL, l: 'skin', zone: 'muzzle' });
    ell(pts[n].clone().addScaledVector(d, 0.03 * HL), R(0.04, 0.04, 0.03), qh, { sub: true, k: 0.01 * HL, l: 'nostril', zone: 'muzzle' });
    J.trunk = ids;
  }
  if (Hd.ossicones) for (const s of [1, -1]) {
    const b = hp(0.06, 0.16, s * 0.06), t = b.clone().addScaledVector(u, 0.2 * HL).add(V(s * 0.03 * HL, 0, 0));
    cone(b, t, 0.04 * HL, 0.03 * HL, O({ zone: 'horn', fl: 0.3 })); ell(t, R(0.045, 0.04, 0.045), qh, O({ zone: 'horn', l: 'tuft', fl: 0 }));
  }
  if (S.mane) {   // a crest of hair along the top of the neck and a forelock
    const p0 = J.neckTop0 || poll.clone().add(V(0, 0, 0)), n = 6;
    for (let i = 0; i < n; i++) { const t = i / (n - 1); const c = ctx.neckTop(t); ell(c, V(0.022 * H * S.mane, 0.05 * H * S.mane, ctx.neckLen / n * 0.75), new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), ctx.neckDir), { w: nw, k: 0.03 * H, zone: 'mane', l: 'hair', noise: [0.008 * H * S.mane, 12 / H], fd: V(S.maneSide ?? 0.6, -1, 0), fl: 0 }); }
    ell(hp(0.08, 0.12), R(0.05, 0.1, 0.07), qh.clone().multiply(qE(0.7, 0, 0)), { w: hb, k: 0.03 * HL, zone: 'mane', l: 'hair', noise: [0.012 * HL, 30 / HL], fl: 0 });
  }
  if (S.lionMane) for (let i = 0; i < 9; i++) {
    const t = i / 8, c = poll.clone().lerp(ctx.neckBase, t * 0.85), r = HL * (0.55 - t * 0.12) * S.lionMane;
    ell(c.clone().add(V(0, -t * HL * 0.2, 0)), V(r, r * 1.05, r * 0.6), null, { w: (x, y, z, add) => (i < 3 ? add(hb, 1) : nw(x, y, z, add)), k: 0.12 * HL, zone: 'mane', noise: [0.05 * HL, 9 / HL], fd: V(0, -0.5, -1), fl: 3 });
  }
  if (Hd.beard) ell(hp(jl[jl.length - 1][0] - 0.1, jl[jl.length - 1][1] - 0.15), R(0.05, 0.18, 0.06), qh.clone().multiply(qE(-0.3, 0, 0)), { w: jw, k: 0.03 * HL, zone: 'mane', l: 'hair', noise: [0.015 * HL, 20 / HL], fl: 0 });
  if (S.horns) props.push(...hornProps(S, hp, HL, hb, f, u));
  if (S.antlers) props.push(...antlerProps(S, hp, HL, hb, f, u));
  if (S.tusks) for (const s of [1, -1]) {
    const k = S.tusks, b = hp(k.at[0], k.at[1], s * k.at[2]), pts = curvePts([b, b.clone().addScaledVector(f, k.len * 0.45).addScaledVector(u, -k.len * 0.15 * k.down).add(V(s * k.len * 0.08, 0, 0)), b.clone().addScaledVector(f, k.len * 0.85).addScaledVector(u, k.len * 0.35 * k.up).add(V(s * k.len * 0.12, 0, 0))], 9);
    props.push({ geo: tubeGeo(pts, pts.map((p, i) => k.r * (1 - (i / 8) ** 1.6 * 0.9)), 10, (t, ss, c) => c.set(k.color || '#e9dfc8').multiplyScalar(1 - (1 - t) * 0.25)), bone: k.jaw ? bi.jaw : hb, mat: [0.3, 0, 0, 0.35], lod: 1 });
  }
  if (S.teeth) teethProps(S, hp, HL, ctx, Hd);
  return { f, u, HL, hp, qh, poll };
}
function hornProps(S, hp, HL, hb, f, u) {
  const k = S.horns, out = [];
  for (const s of [1, -1]) {
    const b = hp(k.at[0], k.at[1], s * k.at[2]), L = k.len * HL, pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12; let p;
      if (k.kind === 'curl') { const a = t * k.turns * TAU, r = L * 0.35 * (1 - t * 0.5); p = b.clone().add(V(s * (L * 0.15 * t + r * 0.3), 0, 0)).addScaledVector(u, Math.sin(a) * r).addScaledVector(f, (Math.cos(a) - 1) * -r); }
      else if (k.kind === 'back') p = b.clone().addScaledVector(u, L * Math.sin(t * 1.4) * 0.6).addScaledVector(f, -L * t * 0.7).add(V(s * L * t * 0.15, 0, 0));
      else p = b.clone().add(V(s * L * t * 0.8, 0, 0)).addScaledVector(u, L * (t * t * 0.55 * k.up - t * 0.1)).addScaledVector(f, L * t * t * 0.35 * k.fwd);
      pts.push(p);
    }
    const rings = k.ridged ? 1 : 0;
    out.push({ geo: tubeGeo(pts, pts.map((p, i) => k.r * HL * (1 - (i / 12) ** 1.3 * 0.92) * (1 + rings * 0.06 * Math.sin(i * 5))), 12, (t, ss, c) => c.set(k.color || '#d8cbb0').lerp(new THREE.Color(k.tip || '#2a241e'), sstep(0.55, 1, t))), bone: hb, mat: [0.38, 0, 0, 0.2], lod: 1 });
  }
  return out;
}
function antlerProps(S, hp, HL, hb, f, u) {
  const k = S.antlers, out = [], L = k.len * HL, col = (t, ss, c) => c.set('#6b5238').lerp(new THREE.Color('#e8dcc4'), sstep(0.75, 1, t)).multiplyScalar(0.85 + 0.15 * Math.sin(ss * 40));
  for (const s of [1, -1]) {
    const b = hp(0.04, 0.17, s * 0.07), main = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; main.push(b.clone().add(V(s * L * (0.25 * Math.sin(t * 2.2)), 0, 0)).addScaledVector(u, L * t * 0.95).addScaledVector(f, -L * (0.35 * Math.sin(t * 2.6) - t * t * 0.2))); }
    out.push({ geo: tubeGeo(main, main.map((p, i) => HL * 0.035 * (1 - i / 10 * 0.6)), 8, col), bone: hb, mat: [0.6, 0, 0, 0], lod: 1 });
    out.push({ geo: tubeGeo([b.clone().addScaledVector(u, -0.01 * HL), b.clone().addScaledVector(u, 0.035 * HL)], [HL * 0.05, HL * 0.048], 10, (t, ss, c) => c.set('#5a4430')), bone: hb, mat: [0.8, 0, 0, 0], lod: 1 });
    for (let j = 0; j < k.tines; j++) {
      const t0 = 0.12 + j * (0.82 / k.tines), i0 = Math.round(t0 * 10), p0 = main[i0], tl = L * (j === 0 ? 0.42 : 0.32 - j * 0.02);
      const d = f.clone().multiplyScalar(j % 2 === 0 ? 0.9 : 0.4).addScaledVector(u, 0.6).add(V(s * (j % 2 ? 0.5 : 0.1), 0, 0)).normalize();
      const pts = curvePts([p0, p0.clone().addScaledVector(d, tl * 0.5), p0.clone().addScaledVector(d, tl).addScaledVector(u, tl * 0.25)], 6);
      out.push({ geo: tubeGeo(pts, pts.map((p, i) => HL * 0.025 * (1 - i / 5 * 0.8)), 6, col), bone: hb, mat: [0.6, 0, 0, 0], lod: 1 });
    }
  }
  return out;
}
function teethProps(S, hp, HL, ctx, Hd) {
  const { props, bi } = ctx, jl = Hd.jaw, mz = Hd.muz, tip = mz[mz.length - 1], c = new THREE.Color('#ece4d0');
  for (const s of [1, -1]) for (const up of [1, 0]) {
    const n = S.teeth.n || 6;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), F = lerp(tip[0] + 0.04, jl[1][0], t), wd = tip[2] * Hd.flat * lerp(0.75, 1.0, t), Uu = up ? tip[1] - tip[2] * 0.62 : jl[jl.length - 1][1] + 0.06;
      const big = i === 1 ? S.teeth.fang || 1.6 : 1, p = hp(F, Uu, s * wd), len = 0.05 * HL * big * (S.teeth.len || 1);
      const q = up ? -1 : 1, pts = [p, p.clone().add(V(0, q * len, 0))];
      props.push({ geo: tubeGeo(pts, [0.016 * HL * big, 0.003 * HL], 5, (tt, ss, cc) => cc.copy(c)), bone: up ? bi.head : bi.jaw, mat: [0.25, 0, 0, 0.5], lod: 0 });
    }
  }
}

// ---- species ----------------------------------------------------------------------------------------------------------------------------------------
// gaits: speeds m/s where each gait is fully in; gallop: 'transverse' | 'rotary' | 'bound'; lie: 'fold' (ungulates) | 'sphinx' (carnivores); diet: 'graze' |
// 'browse' | 'hunt' | 'omni'; social: 'herd' | 'pack' | 'solo'; flee: metres the player may come before it runs (0 = never)
const QUAD = {
  horse: { H: 1.6, B: 1.62, D: 0.7, W: 0.25, croup: 1.0, leg: 'hoof', legR: 1, neck: { len: 0.52, ang: 52, r0: 0.44, r1: 0.5, flat: 0.62, arch: 1, base: 0.36 }, head: { style: 'equine', len: 0.6, ang: 56 },
    tail: { kind: 'horse', len: 0.85, r: 0.06, ang: 40, bend: 0.2 }, mane: 1, furLen: 0.004, shells: false, iris: '#3a2414', pupil: 'bar', hoofC: '#3a3430', sheen: 0.55,
    gaits: { walk: 1.7, trot: 3.8, canter: 6.5, gallop: 13 }, gallop: 'transverse', lie: 'fold', diet: 'graze', social: 'herd', flee: 7, mass: 500,
    variants: { bay: { coat: { base: '#5c3018', points: '#14100d', pointsH: 0.32, belly: '#6e4026', bellyAmt: 0.3 }, hair: '#120e0c' },
      chestnut: { coat: { base: '#8a4520', belly: '#9a5a30', bellyAmt: 0.3 }, hair: '#7a3a18', blazeW: 0.06, socks: [0.12, 0, 0.18, 0] },
      black: { coat: { base: '#1b1613', var: 0.05 }, hair: '#0d0b0a' }, grey: { coat: { base: '#c9c5bd', pattern: 'dapple', pColor: '#8e8a84', points: '#5a5650', pointsH: 0.25 }, hair: '#e2ddd5' },
      palomino: { coat: { base: '#c99e5c', belly: '#dcc08a', bellyAmt: 0.4 }, hair: '#efe3c6', blazeW: 0.05 },
      pinto: { coat: { base: '#5c3420', pattern: 'patches', pColor: '#f1ece2', pScale: 0.8, points: null }, hair: '#2a1d14', socks: [0.25, 0.3, 0.3, 0.25] },
      buckskin: { coat: { base: '#b98d56', points: '#1a1410', pointsH: 0.32 }, hair: '#15100c' } } },
  zebra: { H: 1.32, B: 1.38, D: 0.62, W: 0.22, croup: 1.0, leg: 'hoof', legR: 0.95, neck: { len: 0.48, ang: 46, r0: 0.44, r1: 0.5, flat: 0.62, arch: 0.6, base: 0.36 }, head: { style: 'equine', len: 0.52, ang: 55, ear: { kind: 'leaf', at: [0.04, 0.16, 0.07], len: 0.3, w: 0.14, tilt: 15, fwd: 10 } },
    tail: { kind: 'tuft', len: 0.55, r: 0.025, ang: 55 }, mane: 0.8, maneSide: 0, furLen: 0.004, shells: false, iris: '#2a1a10', pupil: 'bar', hoofC: '#232020', sheen: 0.4,
    coat: { base: '#f0ebe0', pattern: 'stripes', pColor: '#141210', pScale: 1.0, muzzle: '#1a1614', muzzleAmt: 0.9, var: 0.03 }, hair: '#1a1715',
    gaits: { walk: 1.6, trot: 3.6, canter: 6, gallop: 14 }, gallop: 'transverse', lie: 'fold', diet: 'graze', social: 'herd', flee: 14, mass: 350 },
  cow: { H: 1.4, B: 1.7, D: 0.74, W: 0.3, croup: 1.02, leg: 'hoof', legR: 1.05, cloven: true, neck: { len: 0.36, ang: 18, r0: 0.5, r1: 0.55, flat: 0.68, base: 0.42 }, dewlap: 1, udder: true, sag: 0.4, barrel: 1.12,
    head: { style: 'bovine', len: 0.52, ang: 58 }, tail: { kind: 'tuft', len: 0.9, r: 0.03, ang: 85, bend: 0.02 }, furLen: 0.006, shells: false, iris: '#2a1a10', pupil: 'bar', hoofC: '#2a2622', sheen: 0.35,
    gaits: { walk: 1.2, trot: 2.6, canter: 4.5, gallop: 8 }, gallop: 'transverse', lie: 'fold', diet: 'graze', social: 'herd', flee: 3, mass: 650,
    variants: { holstein: { coat: { base: '#f0ece4', pattern: 'patches', pColor: '#16130f', pScale: 1.1, pBias: 0.05, var: 0.04 }, noseC: '#c99a94' },
      angus: { coat: { base: '#191513', var: 0.05 }, noseC: '#1e1a18' }, hereford: { coat: { base: '#7a3a1c', face: '#f2ece0', faceAmt: 0.95, belly: '#efe8dc', bellyAmt: 0.5 }, noseC: '#d4a8a0', horns: null },
      jersey: { coat: { base: '#a87442', muzzle: '#e8dcc6', muzzleAmt: 0.5, back: '#6e4628', backAmt: 0.3 }, noseC: '#2a2420' },
      highland: { coat: { base: '#a8622c', var: 0.15 }, noseC: '#3a2a22', furLen: 0.09, shells: true, horns: { kind: 'up', at: [0.04, 0.16, 0.16], len: 0.95, r: 0.09, up: 1.1, fwd: 0.4, color: '#e4d8bc', tip: '#4a3e30' } } } },
  deer: { H: 1.15, B: 1.12, D: 0.47, W: 0.16, croup: 1.04, leg: 'hoof', legR: 0.72, cloven: true, hoofR: 1.25, tuck: 0.6, neck: { len: 0.56, ang: 56, r0: 0.38, r1: 0.5, flat: 0.72, base: 0.34 },
    head: { style: 'cervid', len: 0.36, ang: 42 }, tail: { kind: 'short', len: 0.15, r: 0.045, ang: 25 }, furLen: 0.01, shells: true, iris: '#24160c', pupil: 'bar', hoofC: '#26201c', sheen: 0.5,
    coat: { base: '#8a5a34', belly: '#e9dcc6', bellyAmt: 0.8, back: '#5e3e24', backAmt: 0.35, muzzle: '#f0e6d4', muzzleAmt: 0.25, tailTip: '#f4efe6', inner: '#e8d8c8', var: 0.1 }, noseC: '#161210',
    gaits: { walk: 1.3, trot: 3.2, canter: 6, gallop: 13 }, gallop: 'rotary', lie: 'fold', diet: 'browse', social: 'herd', flee: 22, mass: 110,
    variants: { stag: { antlers: { len: 1.5, tines: 4 }, H: 1.2, neck: { len: 0.55, ang: 54, r0: 0.44, r1: 0.5, flat: 0.72, base: 0.34, ruff: true } }, doe: {}, fawn: { H: 0.62, coat: { pattern: 'fawn', pColor: '#f3ead8' }, head: { style: 'cervid', len: 0.24, ang: 35 } },
      whitetail: { coat: { base: '#9a6a40', belly: '#f4ece0', bellyAmt: 0.9, tailTip: '#f8f4ee' }, antlers: { len: 1.1, tines: 4 } } } },
  dog: { H: 0.6, B: 0.7, D: 0.29, W: 0.11, croup: 0.97, leg: 'paw', legR: 1, tuck: 0.8, neck: { len: 0.42, ang: 40, r0: 0.42, r1: 0.62, flat: 0.85, base: 0.3 }, head: { style: 'canine', len: 0.25, ang: 12 },
    tail: { kind: 'bushy', len: 0.42, r: 0.032, ang: 62, bend: 0.1 }, furLen: 0.022, shells: true, iris: '#5a3412', pupil: 'round', claws: '#2a2420', sheen: 0.6,
    gaits: { walk: 1.1, trot: 2.6, canter: 4.5, gallop: 9 }, gallop: 'rotary', lie: 'sphinx', diet: 'omni', social: 'pet', flee: 0, mass: 30,
    variants: { shepherd: { coat: { base: '#a8743c', pattern: 'saddle', pColor: '#17120e', muzzle: '#1d1712', muzzleAmt: 0.85, ears: '#2a2018', belly: '#c9a06a', bellyAmt: 0.5 } },
      labrador: { coat: { base: '#d9b47a', belly: '#e6caa0', bellyAmt: 0.4, var: 0.05 }, head: { style: 'canine', len: 0.25, ang: 12, flews: true, muz: [[0.44, 0.0, 0.16], [0.7, -0.02, 0.14], [0.92, -0.03, 0.11]], ear: { kind: 'flop', at: [0.12, 0.17, 0.13], len: 0.36, w: 0.2, tilt: 0, fwd: 0 } }, tail: { kind: 'thin', len: 0.4, r: 0.03, ang: 40 }, furLen: 0.01, noseC: '#3a2a22' },
      blacklab: { coat: { base: '#151311', var: 0.04 }, head: { style: 'canine', len: 0.25, ang: 12, flews: true, muz: [[0.44, 0.0, 0.16], [0.7, -0.02, 0.14], [0.92, -0.03, 0.11]], ear: { kind: 'flop', at: [0.12, 0.17, 0.13], len: 0.36, w: 0.2, tilt: 0, fwd: 0 } }, tail: { kind: 'thin', len: 0.4, r: 0.03, ang: 40 }, furLen: 0.01 },
      husky: { coat: { base: '#5d5d62', belly: '#f2efea', bellyAmt: 0.95, face: '#f2efea', faceAmt: 0.0, muzzle: '#f2efea', muzzleAmt: 1, back: '#2e2e32', backAmt: 0.5, mask: '#f2efea', inner: '#e8e2dc' }, iris: '#6aa0d0', tail: { kind: 'bushy', len: 0.4, r: 0.04, ang: -40, bend: 0.45 }, furLen: 0.03, mask: true },
      beagle: { H: 0.38, B: 0.44, coat: { base: '#b8783a', pattern: 'saddle', pColor: '#1a1410', belly: '#f2ede4', bellyAmt: 0.95, muzzle: '#f2ede4', muzzleAmt: 0.8, tailTip: '#f4f0e8' }, head: { style: 'canine', len: 0.2, ang: 10, flews: true, ear: { kind: 'flop', at: [0.12, 0.15, 0.14], len: 0.5, w: 0.24, tilt: 0, fwd: 0 } }, tail: { kind: 'thin', len: 0.26, r: 0.022, ang: -30, bend: 0.2 }, furLen: 0.008 },
      dalmatian: { coat: { base: '#f1ede6', pattern: 'spots', pColor: '#141210', pScale: 1.4, var: 0.03 }, head: { style: 'canine', len: 0.25, ang: 12, ear: { kind: 'flop', at: [0.12, 0.17, 0.13], len: 0.32, w: 0.2, tilt: 0, fwd: 0 } }, tail: { kind: 'thin', len: 0.42, r: 0.025, ang: 30 }, furLen: 0.006 },
      corgi: { H: 0.28, B: 0.55, legR: 1.3, coat: { base: '#c7782f', belly: '#f4eee4', bellyAmt: 1, muzzle: '#f4eee4', muzzleAmt: 0.8, chest: '#f4eee4' }, head: { style: 'canine', len: 0.2, ang: 10, ear: { kind: 'point', at: [0.12, 0.2, 0.12], len: 0.45, w: 0.27, tilt: 20, fwd: -5 } }, tail: { kind: 'stub', len: 0.06, r: 0.03 }, furLen: 0.02 },
      retriever: { coat: { base: '#c58a44', belly: '#d9a868', bellyAmt: 0.4, var: 0.08 }, head: { style: 'canine', len: 0.25, ang: 12, ear: { kind: 'flop', at: [0.12, 0.17, 0.13], len: 0.34, w: 0.22, tilt: 0, fwd: 0 } }, tail: { kind: 'bushy', len: 0.42, r: 0.03, ang: 30 }, furLen: 0.04 },
      shiba: { H: 0.4, B: 0.48, coat: { base: '#c4743a', belly: '#f4ece0', bellyAmt: 1, muzzle: '#f4ece0', muzzleAmt: 0.8, chest: '#f4ece0' }, tail: { kind: 'bushy', len: 0.3, r: 0.035, ang: 95, bend: 0.5 } } } },
  wolf: { H: 0.8, B: 0.98, D: 0.36, W: 0.12, croup: 0.95, leg: 'paw', legR: 0.95, tuck: 0.7, neck: { len: 0.4, ang: 28, r0: 0.46, r1: 0.62, flat: 0.85, base: 0.3, ruff: true },
    head: { style: 'canine', len: 0.29, ang: 10, muz: [[0.44, 0.0, 0.14], [0.7, -0.015, 0.11], [0.93, -0.02, 0.078]], ruff: true }, tail: { kind: 'bushy', len: 0.46, r: 0.048, ang: 72, bend: 0.06 }, furLen: 0.04, shells: true, iris: '#c09030', pupil: 'round', claws: '#2a2420', sheen: 0.55,
    coat: { base: '#8a8073', back: '#3a332c', backAmt: 0.7, belly: '#e6ddd0', bellyAmt: 0.9, muzzle: '#e8e0d4', muzzleAmt: 0.55, tailTip: '#1e1a16', inner: '#e8e0d4', var: 0.14 },
    gaits: { walk: 1.3, trot: 3.2, canter: 6, gallop: 13 }, gallop: 'rotary', lie: 'sphinx', diet: 'hunt', social: 'pack', flee: 16, mass: 45,
    variants: { grey: {}, timber: { coat: { base: '#7a5e44', back: '#2e241c' } }, arctic: { coat: { base: '#e8e4dc', back: '#c8c0b4', backAmt: 0.4, belly: '#f4f2ee', tailTip: '#d8d0c4', muzzle: '#f4f2ee' } }, black: { coat: { base: '#1e1c1a', back: '#121110', belly: '#3a3633', muzzle: '#3a3633', tailTip: '#121110' } } } },
  fox: { H: 0.38, B: 0.56, D: 0.16, W: 0.06, croup: 0.96, leg: 'paw', legR: 0.85, tuck: 0.6, neck: { len: 0.42, ang: 30, r0: 0.42, r1: 0.62, flat: 0.85, base: 0.3 },
    head: { style: 'canine', len: 0.15, ang: 8, muz: [[0.44, 0.0, 0.13], [0.7, -0.02, 0.095], [0.94, -0.03, 0.06]], nose: [0.98, -0.02, 0.05, 0.045, 0.04], ear: { kind: 'point', at: [0.12, 0.21, 0.13], len: 0.5, w: 0.28, tilt: 22, fwd: -5 } },
    tail: { kind: 'bushy', len: 0.42, r: 0.06, ang: 55, bend: 0.0 }, furLen: 0.03, shells: true, iris: '#c88a20', pupil: 'slit', claws: '#2a2420', sheen: 0.6,
    coat: { base: '#c45a1c', belly: '#f2ece2', bellyAmt: 1, muzzle: '#f2ece2', muzzleAmt: 0.75, points: '#1c1410', pointsH: 0.3, pointsTail: 0, ears: '#2a1c14', earsAmt: 0.6, tailTip: '#f4efe8', inner: '#f0e6da', var: 0.12 },
    gaits: { walk: 1.0, trot: 2.6, canter: 5, gallop: 11 }, gallop: 'rotary', lie: 'sphinx', diet: 'hunt', social: 'solo', flee: 14, mass: 7 },
  cat: { H: 0.26, B: 0.42, D: 0.12, W: 0.052, croup: 1.03, leg: 'feline', legR: 1, tuck: 0.5, neck: { len: 0.3, ang: 32, r0: 0.5, r1: 0.7, flat: 0.9, base: 0.3 },
    head: { style: 'feline', len: 0.1, ang: 6 }, tail: { kind: 'thin', len: 0.3, r: 0.014, ang: 75, bend: -0.3 }, furLen: 0.012, shells: true, iris: '#b8a030', pupil: 'slit', sheen: 0.6, minThick: 0.004,
    gaits: { walk: 0.7, trot: 1.6, canter: 3, gallop: 8 }, gallop: 'rotary', lie: 'sphinx', diet: 'hunt', social: 'pet', flee: 0, mass: 4.5,
    variants: { tabby: { coat: { base: '#8a7258', pattern: 'tabby', pColor: '#2e241c', belly: '#d8c8b0', bellyAmt: 0.6, muzzle: '#e0d4c0', muzzleAmt: 0.6, inner: '#e8c8c0' }, noseC: '#c87a78' },
      orange: { coat: { base: '#d0843c', pattern: 'tabby', pColor: '#9a5420', pAmt: 0.6, belly: '#f0dcc0', bellyAmt: 0.6, muzzle: '#f4e6d0', muzzleAmt: 0.6, inner: '#f0c8c0' }, noseC: '#d88a80' },
      black: { coat: { base: '#141312', var: 0.04 }, iris: '#d0b020', noseC: '#1a1818' }, tuxedo: { coat: { base: '#141312', belly: '#f2efe8', bellyAmt: 1, muzzle: '#f2efe8', muzzleAmt: 1, chest: '#f2efe8', socks: [0.12, 0.12, 0.16, 0.16] }, noseC: '#d89090' },
      siamese: { coat: { base: '#e6dccb', points: '#3a2a20', pointsH: 0.5, face: '#4a362a', faceAmt: 0.5, ears: '#2e2018', muzzle: '#2e2018', muzzleAmt: 0.9 }, iris: '#5a9ad8', noseC: '#3a2a26' },
      grey: { coat: { base: '#7c7c80', var: 0.06, belly: '#9a9a9e', bellyAmt: 0.3 }, iris: '#c8a838', noseC: '#6a5a5e' } } },
  lion: { H: 1.1, B: 1.45, D: 0.5, W: 0.2, croup: 1.0, leg: 'feline', legR: 1.05, tuck: 0.5, neck: { len: 0.32, ang: 24, r0: 0.5, r1: 0.62, flat: 0.85, base: 0.3 },
    head: { style: 'feline', len: 0.4, ang: 12, muz: [[0.5, 0.01, 0.15], [0.72, -0.03, 0.13], [0.88, -0.05, 0.11]], nose: [0.94, -0.0, 0.06, 0.04, 0.04], eye: [0.5, 0.12, 0.13, 0.05, 22], skull: [0.28, 0.05, 0.28, 0.26, 0.32] },
    tail: { kind: 'tuft', len: 0.85, r: 0.03, ang: 70, bend: -0.1 }, furLen: 0.012, shells: true, iris: '#b08030', pupil: 'round', claws: null, sheen: 0.5,
    coat: { base: '#c49a5c', belly: '#e6d4b4', bellyAmt: 0.6, muzzle: '#efe4d0', muzzleAmt: 0.6, back: '#a87c44', backAmt: 0.3, ears: '#3a2a1c', earsAmt: 0.5, tailTip: '#2a1e14' }, hair: '#3a2614',
    gaits: { walk: 1.2, trot: 3, canter: 6, gallop: 14 }, gallop: 'rotary', lie: 'sphinx', diet: 'hunt', social: 'pack', flee: 0, mass: 190,
    variants: { male: { lionMane: 1, coat: { base: '#c49a5c' } }, female: { H: 1.0 } } },
  bear: { H: 1.1, B: 1.55, D: 0.62, W: 0.3, croup: 0.98, hump: 0.55, leg: 'plant', legR: 1.0, neck: { len: 0.32, ang: 12, r0: 0.55, r1: 0.62, flat: 0.95, base: 0.32 },
    head: { style: 'ursine', len: 0.4, ang: 18 }, tail: { kind: 'stub', len: 0.1, r: 0.05 }, furLen: 0.06, shells: true, iris: '#3a2410', pupil: 'round', claws: '#d8ccb8', sheen: 0.55, furNoise: [0.012, 14],
    gaits: { walk: 1.2, trot: 3, canter: 6, gallop: 12 }, gallop: 'rotary', lie: 'sphinx', diet: 'omni', social: 'solo', flee: 0, mass: 300,
    variants: { brown: { coat: { base: '#5e3e24', back: '#7e5a36', backAmt: 0.35, muzzle: '#8a6a48', muzzleAmt: 0.6, points: '#2e2014', pointsH: 0.35, var: 0.16 } },
      black: { H: 0.9, B: 1.3, hump: 0, coat: { base: '#141210', muzzle: '#9a7a58', muzzleAmt: 0.9, var: 0.06 }, furLen: 0.045 },
      polar: { H: 1.3, B: 1.85, hump: 0, neck: { len: 0.45, ang: 18, r0: 0.5, r1: 0.6, flat: 0.95, base: 0.32 }, coat: { base: '#ece6d8', var: 0.06, belly: '#ddd4c2', bellyAmt: 0.3 }, claws: '#2a2420', noseC: '#141210' } } },
  sheep: { H: 0.75, B: 0.85, D: 0.42, W: 0.22, croup: 1.0, leg: 'hoof', legR: 0.62, cloven: true, hoofR: 1.3, neck: { len: 0.32, ang: 30, r0: 0.5, r1: 0.6, flat: 0.9, base: 0.35 }, head: { style: 'ovine', len: 0.24, ang: 50 },
    tail: { kind: 'short', len: 0.14, r: 0.045, ang: 60 }, furLen: 0.03, shells: true, wool: true, furNoise: [0.025, 12], iris: '#8a6a20', pupil: 'bar', hoofC: '#2a2622', sheen: 0.3, barrel: 1.15,
    coat: { base: '#e8e0cc', var: 0.1 }, skinC: '#e0c8b4', faceC: '#f0e8dc',
    gaits: { walk: 1.0, trot: 2.4, canter: 4, gallop: 8 }, gallop: 'transverse', lie: 'fold', diet: 'graze', social: 'herd', flee: 8, mass: 70,
    variants: { white: {}, blackface: { faceC: '#1e1a18' }, black: { coat: { base: '#2a2622' }, faceC: '#1e1a18' } } },
  goat: { H: 0.7, B: 0.78, D: 0.33, W: 0.13, croup: 1.02, leg: 'hoof', legR: 0.7, cloven: true, neck: { len: 0.4, ang: 50, r0: 0.42, r1: 0.55, flat: 0.8, base: 0.34 }, head: { style: 'ovine', len: 0.24, ang: 48, beard: true, ear: { kind: 'side', at: [0.08, 0.12, 0.12], len: 0.38, w: 0.12, tilt: 85, fwd: -20 } },
    tail: { kind: 'short', len: 0.12, r: 0.03, ang: -40 }, furLen: 0.012, shells: true, iris: '#c0a040', pupil: 'bar', hoofC: '#2a2622', sheen: 0.45,
    horns: { kind: 'back', at: [0.06, 0.17, 0.05], len: 0.9, r: 0.06, ridged: true, color: '#7a6a58', tip: '#4a4036' }, hair: '#d8d0c4',
    gaits: { walk: 1.0, trot: 2.4, canter: 4, gallop: 9 }, gallop: 'transverse', lie: 'fold', diet: 'browse', social: 'herd', flee: 5, mass: 50,
    variants: { white: { coat: { base: '#ece6dc', var: 0.06 } }, brown: { coat: { base: '#6e4a30', points: '#1e1612', pointsH: 0.3, face: '#1e1612', faceAmt: 0.3, belly: '#8a6448', bellyAmt: 0.4 } }, pied: { coat: { base: '#ece6dc', pattern: 'patches', pColor: '#2a2018' } } } },
  pig: { H: 0.72, B: 1.1, D: 0.46, W: 0.25, croup: 1.04, leg: 'hoof', legR: 0.85, legLenF: 1, cloven: true, hoofR: 1.35, sag: 0.3, barrel: 1.1, neck: { len: 0.2, ang: 15, r0: 0.62, r1: 0.65, flat: 0.95, base: 0.4 },
    head: { style: 'suid', len: 0.34, ang: 22, ear: { kind: 'leaf', at: [0.1, 0.22, 0.14], len: 0.36, w: 0.26, tilt: 35, fwd: 50 } }, tail: { kind: 'thin', len: 0.16, r: 0.012, ang: -20, curl: 0.9 }, furLen: 0, shells: false, iris: '#4a3018', pupil: 'round', hoofC: '#7a6458', sheen: 0.15,
    coat: { base: '#e8b4a4', var: 0.06 }, furRough: 0.55, skin: true,
    gaits: { walk: 0.9, trot: 2.2, canter: 3.6, gallop: 6.5 }, gallop: 'transverse', lie: 'fold', diet: 'omni', social: 'herd', flee: 3, mass: 120,
    variants: { pink: {}, spotted: { coat: { base: '#e8b4a4', pattern: 'patches', pColor: '#2a2220', pScale: 0.9 } }, black: { coat: { base: '#2a2422' } } } },
  boar: { H: 0.85, B: 1.2, D: 0.52, W: 0.2, croup: 0.92, hump: 0.5, leg: 'hoof', legR: 0.8, cloven: true, neck: { len: 0.24, ang: 8, r0: 0.6, r1: 0.65, flat: 0.95, base: 0.36 },
    head: { style: 'suid', len: 0.42, ang: 30 }, tail: { kind: 'tuft', len: 0.25, r: 0.015, ang: 75 }, furLen: 0.03, shells: true, iris: '#2a1a10', pupil: 'round', hoofC: '#1e1a18', sheen: 0.35, furNoise: [0.01, 18],
    coat: { base: '#4a3a2c', back: '#2a2018', backAmt: 0.6, var: 0.18 }, tusks: { at: [0.84, -0.1, 0.07], len: 0.2, r: 0.016, up: 1, down: 0.2, jaw: true },
    gaits: { walk: 1.0, trot: 2.6, canter: 5, gallop: 11 }, gallop: 'transverse', lie: 'fold', diet: 'omni', social: 'herd', flee: 10, mass: 100 },
  rabbit: { H: 0.17, B: 0.26, D: 0.1, W: 0.06, croup: 1.35, leg: 'paw', legsR: 'plant', legR: 0.9, legLenF: 0.9, neck: { len: 0.2, ang: 40, r0: 0.6, r1: 0.75, flat: 0.95, base: 0.3 },
    head: { style: 'leporid', len: 0.085, ang: 25 }, tail: { kind: 'short', len: 0.04, r: 0.02, ang: -30 }, furLen: 0.012, shells: true, iris: '#2a1810', pupil: 'round', sheen: 0.6, minThick: 0.003,
    coat: { base: '#8a7058', belly: '#ece4d8', bellyAmt: 0.9, back: '#5e4a38', backAmt: 0.3, tailTip: '#f4f0ea', inner: '#e8c8bc', var: 0.15 },
    gaits: { walk: 0.4, trot: 1.2, canter: 3, gallop: 9 }, gallop: 'bound', hop: true, lie: 'sphinx', diet: 'graze', social: 'solo', flee: 9, mass: 2 },
  elephant: { H: 2.9, B: 2.9, D: 1.35, W: 0.7, croup: 0.92, leg: 'column', legR: 1, neck: { len: 0.12, ang: 5, r0: 0.62, r1: 0.7, flat: 0.95, base: 0.4 }, sag: 0.3, barrel: 1.05,
    head: { style: 'elephant', len: 1.05, ang: 25, trunkLen: 0.62 }, tail: { kind: 'tuft', len: 1.1, r: 0.06, ang: 80, bend: 0.0 }, furLen: 0, shells: false, iris: '#3a2412', pupil: 'round', sheen: 0.05, skin: true, furNoise: [0.025, 7],
    coat: { base: '#6e6a66', var: 0.12 }, tusks: { at: [0.62, -0.18, 0.15], len: 1.0, r: 0.07, up: 1, down: 0.3 }, skinC: '#6e6a66', furRough: 0.85,
    gaits: { walk: 1.4, trot: 3.5, canter: 5, gallop: 6.5 }, gallop: 'amble', lie: 'fold', diet: 'browse', social: 'herd', flee: 0, mass: 5000 },
  giraffe: { H: 2.9, B: 1.65, D: 0.95, W: 0.3, croup: 0.74, leg: 'hoof', legR: 0.62, cloven: true, hoofR: 1.5, neck: { len: 0.8, ang: 64, r0: 0.3, r1: 0.48, flat: 0.62, base: 0.3 }, mane: 0.5, maneSide: 0,
    head: { style: 'giraffe', len: 0.62, ang: 40 }, tail: { kind: 'tuft', len: 0.95, r: 0.035, ang: 80, bend: 0.0 }, furLen: 0.004, shells: false, iris: '#2a1a0c', pupil: 'bar', hoofC: '#2a2420', sheen: 0.3,
    coat: { base: '#b46a2c', pattern: 'giraffe', pColor: '#8a4a1e', lines: '#efe2c8', pScale: 1.0, var: 0.06 }, hair: '#4a2a14',
    gaits: { walk: 1.6, trot: 3, canter: 7, gallop: 13 }, gallop: 'pace', lie: 'fold', diet: 'browse', social: 'herd', flee: 25, mass: 1100 },
  crocodile: { H: 0.34, B: 1.5, D: 0.26, W: 0.26, croup: 1.0, leg: 'sprawl', legR: 0.85, legX: 0.25, neck: { len: 0.45, ang: 4, r0: 0.62, r1: 0.62, flat: 1.4, base: 0.55 }, head: { style: 'croc', len: 0.58, ang: 0 },
    tail: { kind: 'croc', len: 1.8, r: 0.14, ang: 6, bend: -0.02 }, furLen: 0, shells: false, skin: true, iris: '#c8a838', pupil: 'slit', furRough: 0.6, furNoise: [0.006, 30], teeth: { n: 9, fang: 1.3, len: 0.9 },
    coat: { base: '#4a5034', belly: '#d0c8a0', bellyAmt: 1, scutes: 9, dorsal: '#2a3020', var: 0.18 },
    gaits: { walk: 0.5, trot: 1.4, canter: 2.5, gallop: 3.5 }, gallop: 'transverse', lie: 'sphinx', diet: 'hunt', social: 'solo', flee: 0, mass: 400 },
  turtle: { H: 0.2, B: 0.3, D: 0.14, W: 0.12, croup: 1.0, leg: 'sprawl', legR: 1.25, legX: 0.15, shell: true, neck: { len: 0.45, ang: 12, r0: 0.35, r1: 0.6, flat: 1.0, base: 0.5 }, head: { style: 'turtle', len: 0.075, ang: 5 },
    tail: { kind: 'thin', len: 0.06, r: 0.015, ang: 30 }, furLen: 0, shells: false, skin: true, iris: '#2a2010', pupil: 'round', skinC: '#6a6a48', furNoise: [0.002, 60],
    coat: { base: '#7a7652', belly: '#c8c098', scutes: 5, var: 0.15 }, shellC: '#5a4a2a',
    gaits: { walk: 0.12, trot: 0.2, canter: 0.3, gallop: 0.35 }, gallop: 'amble', lie: 'sphinx', diet: 'graze', social: 'solo', flee: 0, mass: 3, sleeps: false },
  frog: { H: 0.05, B: 0.06, D: 0.035, W: 0.03, croup: 1.25, leg: 'sprawl', legsR: 'plant', legR: 1.1, legLenR: 1.3, legX: 0.03, neck: { len: 0.2, ang: 20, r0: 0.9, r1: 1.0, flat: 1.2, base: 0.4 }, head: { style: 'frog', len: 0.045, ang: -5 },
    tail: null, furLen: 0, shells: false, skin: true, wet: 0.55, iris: '#c8a030', pupil: 'bar', minThick: 0.0012, furNoise: [0.0005, 400],
    coat: { base: '#4a7a2c', pattern: 'spots', pColor: '#1e3a14', pScale: 0.8, belly: '#e8e0b8', bellyAmt: 1, var: 0.1 },
    gaits: { walk: 0.1, trot: 0.4, canter: 0.8, gallop: 1.5 }, gallop: 'bound', hop: true, lie: 'sphinx', diet: 'hunt', social: 'solo', flee: 1.5, mass: 0.05, sleeps: false },
  dragon: { H: 1.7, B: 2.5, D: 0.78, W: 0.32, croup: 0.96, leg: 'feline', legR: 1.25, claws: '#1a1612', neck: { len: 0.95, ang: 38, r0: 0.4, r1: 0.48, flat: 0.85, base: 0.34, arch: 1.2 },
    head: { style: 'croc', len: 0.62, ang: 18, muz: [[0.36, 0.02, 0.15], [0.66, 0.0, 0.12], [0.92, -0.01, 0.1]], flat: 1.25, eye: [0.2, 0.16, 0.11, 0.055, 45] }, tail: { kind: 'croc', len: 2.8, r: 0.17, ang: 14, bend: 0.0 },
    horns: { kind: 'back', at: [0.04, 0.15, 0.09], len: 0.9, r: 0.065, ridged: true, color: '#2e2620', tip: '#e2d6bc' }, teeth: { n: 8, fang: 1.6, len: 1.1 }, spikes: true, wings: { span: 6.2 },
    furLen: 0, shells: false, skin: true, iris: '#ffb020', pupil: 'slit', furRough: 0.5, furNoise: [0.006, 26],
    coat: { base: '#5a1a14', belly: '#d0a060', bellyAmt: 1, scutes: 10, dorsal: '#24080a', var: 0.2 },
    gaits: { walk: 1.4, trot: 3.5, canter: 7, gallop: 12 }, gallop: 'rotary', lie: 'sphinx', diet: 'hunt', social: 'solo', flee: 0, mass: 2000,
    variants: { red: {}, green: { coat: { base: '#2a4a24', belly: '#c8b870', dorsal: '#0e1e0c' }, iris: '#e8e040' }, black: { coat: { base: '#1a1818', belly: '#5a4a3a', dorsal: '#060606' }, iris: '#ff5020' }, gold: { coat: { base: '#a8782c', belly: '#ecd9a0', dorsal: '#5a3a10' }, iris: '#40c0ff' } } },
};
QUAD.horse.variants.pony = { H: 1.25, B: 1.3, coat: { base: '#7a5a3c' }, hair: '#e8dcc4', legR: 1.15, mane: 1.4, feather: true };
const SPECIES_ALIASES = { pony: ['horse', 'pony'], stag: ['deer', 'stag'], fawn: ['deer', 'fawn'], doe: ['deer', 'doe'], puppy: ['dog', 'shepherd'], kitten: ['cat', 'tabby'], lioness: ['lion', 'female'], bull: ['cow', 'angus'], calf: ['cow', 'holstein'], ram: ['sheep', 'white'], hog: ['boar'], bunny: ['rabbit'], husky: ['dog', 'husky'], shiba: ['dog', 'shiba'], shibainu: ['dog', 'shiba'], llama: ['alpaca'], burro: ['donkey'], labrador: ['dog', 'labrador'], beagle: ['dog', 'beagle'], corgi: ['dog', 'corgi'] };

const deepMerge = (a, b) => { const o = { ...a }; for (const k in b) { const v = b[k]; o[k] = v && typeof v === 'object' && !Array.isArray(v) && !v.isColor && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? deepMerge(a[k], v) : v; } return o; };
function resolveSpec(opts) {
  let sp = (opts.species || 'dog').toLowerCase(), variant = opts.breed || opts.variant;
  if (SPECIES_ALIASES[sp]) { const [s2, v2] = SPECIES_ALIASES[sp]; if (!variant) variant = v2; sp = s2; }
  const base = QUAD[sp] || OTHER[sp]; if (!base) { console.warn('animals.js: unknown species "' + sp + '"; use one of ' + ANIMAL_SPECIES.join(', ') + '. Using a dog.'); return resolveSpec({ ...opts, species: 'dog', breed: undefined }); }
  const R = mulberry((opts.seed ?? 1) * 13.7 + sp.length);
  const vs = base.variants ? Object.keys(base.variants) : [];
  if (vs.length && !vs.includes(variant)) variant = vs[Math.floor(R() * vs.length)];
  let S = { ...base }; delete S.variants;
  if (variant && base.variants) S = deepMerge(S, base.variants[variant]);
  if (opts.colors) S = deepMerge(S, { coat: opts.colors });
  if (opts.coat) S = deepMerge(S, { coat: opts.coat });
  S.species = sp; S.variant = variant || null; S.seed = opts.seed ?? 1; S.plan = S.plan || 'quad';
  const sz = opts.size ?? (1 + (R() - 0.5) * 0.08); S.scale = sz;
  if (opts.age === 'young' || sp === 'deer' && variant === 'fawn') S.young = true;
  S.coat = { ...(S.coat || { base: '#7a6a58' }) };
  return S;
}
const OTHER = {};
{ const { variants, ...h } = QUAD.horse;
  QUAD.donkey = deepMerge(h, { H: 1.2, B: 1.22, D: 0.55, W: 0.21, mane: 0.6, coat: { base: '#7e7a74', belly: '#d9d4cb', bellyAmt: 0.6, muzzle: '#e2ddd4', muzzleAmt: 0.7 }, hair: '#2c2a27',
    gaits: { walk: 1.3, trot: 3, canter: 5, gallop: 10 }, flee: 5, mass: 250 });
  QUAD.alpaca = deepMerge(h, { H: 0.95, B: 0.95, D: 0.42, W: 0.17, mane: 0, neck: { len: 0.8, ang: 76 }, head: { style: 'equine', len: 0.32, ang: 60 }, coat: { base: '#9a6a40', belly: '#b88a5c', bellyAmt: 0.4 }, furLen: 0.03,
    gaits: { walk: 1.1, trot: 2.6, canter: 4.5, gallop: 9 }, flee: 6, mass: 65 }); }
export const __debug = { resolveSpec: o => resolveSpec(o), buildPlan: S => buildPlan(S), packFor: (o, browser = true) => packFor(o, resolveSpec(o), browser), capsGap: (...g) => capsGap(...g) };

// ---- build a plan (skeleton + shapes + props + coat) ------------------------------------------------------------------------------------------------
function buildPlan(S) {
  PR = [];
  const bones = [], bi = {}, props = [];
  const bone = (name, parent, p) => { bi[name] = bones.length; bones.push({ name, parent, p: p.clone() }); return bones.length - 1; };
  const hairC = S.hair || (S.coat.points) || S.coat.base, skinC = S.skinC || C3(S.coat.base).lerp(new THREE.Color('#d8a898'), 0.4).getStyle();
  const fr = S.furRough ?? 0.78, shell = S.shells ? 1 : 0;
  const L = {
    fur: layer(S.coat.base, fr, { sheen: S.skin ? 0.1 : (S.sheen ?? 0.5), bump: S.skin ? 0.35 : 1, fur: shell, cn: 0.04, cf: 20 / S.H }),
    skin: layer(skinC, S.skin ? fr : 0.55, { sheen: 0.1, bump: 0.3, cn: 0.06, cf: 30 / S.H }),
    hair: layer(hairC, 0.5, { sheen: 0.8, bump: 1.6, cn: 0.08, cf: 12 / S.H }),
    hoof: layer(S.hoofC || '#2e2a26', 0.42, { bump: 0.2, wet: 0.15, cn: 0.08, cf: 40 / S.H }),
    nose: layer(S.noseC || '#151312', 0.32, { bump: 0.5, wet: 0.7, cn: 0.06, cf: 80 / S.H }),
    nostril: layer('#0a0808', 0.6, { wet: 0.4 }), lip: layer('#1c1514', 0.5, { wet: 0.4 }), lid: layer(S.lidC || '#1a1412', 0.4, { wet: 0.5 }),
    pad: layer(S.padC || '#1e1a19', 0.75, { bump: 0.5, cn: 0.1, cf: 60 / S.H }), nail: layer('#cfc4b0', 0.45, { wet: 0.2 }),
    tuft: layer('#1e1612', 0.7, { sheen: 0.6, bump: 1.4 }), horn: layer('#4a3e34', 0.5, {}), mouth: layer('#5a2224', 0.5, { wet: 0.6 }),
    scale: layer(S.coat.base, 0.55, { bump: 0.8, wet: 0.15, cn: 0.1, cf: 25 / S.H }),
  };
  if (S.faceC) L.face = layer(S.faceC, 0.6, { sheen: 0.4, bump: 0.6 });
  if (S.shell) { L.shell = layer(S.shellC || '#4a4028', 0.45, { bump: 0.4, wet: 0.3, fur: 0, cn: 0.12, cf: 30 / S.H }); L.plastron = layer('#c8b882', 0.6, { bump: 0.3 }); }
  if (S.wet) { L.skin.wet = S.wet; L.fur.wet = S.wet; L.fur.rough = 0.35; }
  if (S.beak) { L.beak = layer(S.beak.c, 0.38, { wet: 0.25, cn: 0.08, cf: 200 }); L.feet = layer(S.feet || '#d0a080', 0.62, { bump: 0.7, cn: 0.1, cf: 300 }); L.comb = layer('#c41e1a', 0.5, { bump: 0.6, wet: 0.15 }); L.fur.fur = 0; L.fur.bump = 0.7; L.fur.sheen = 0.35; }
  const ctx = { bone, bi, props, L, S };
  let r;
  if (S.plan === 'quad') r = quadPlan(S, ctx);
  else r = OTHER_PLANS[S.plan](S, ctx);
  const J = r.J;
  if (S.wool) for (const P of PR) if (P.zone === 'body' || P.zone === 'chest' || P.zone === 'belly' || P.zone === 'rump' || P.zone === 'back' || P.zone === 'neck') { P.na = Math.max(P.na, 0.018 * S.H); P.nf = 14 / S.H; P.fl = 1.4; }
  if (S.faceC) for (const P of PR) if ((P.zone === 'head' || P.zone === 'muzzle' || P.zone === 'jaw' || P.zone === 'ear') && P.l === 'fur') P.l = 'face';
  const cfg = { ...S.coat }; if (S.mask && !cfg.mask) cfg.mask = '#f2efea';
  if (S.mask) J.mask = maskFn(r.head);
  const coatS = { ...S, seed: (S.variant || 'x').length * 3.1 + S.species.length };
  const coat = S.coatFn ? S.coatFn(S, J) : makeCoat(coatS, cfg, J);
  let mn = V(Infinity, Infinity, Infinity), mx = V(-Infinity, -Infinity, -Infinity);
  for (const P of PR) if (!P.sub) { mn.min(V(P.x0, P.y0, P.z0)); mx.max(V(P.x1, P.y1, P.z1)); }
  const size = mx.clone().sub(mn); const big = Math.max(size.x, size.y, size.z);
  return { bones, bi, prims: PR, props, layers: L, coat, inner: cfg.inner ? C3(cfg.inner) : null, J, head: r.head, wb: S.H * 0.03, size: big, ext: size, min: mn, max: mx, furLen: S.furLen || 0 };
}
function maskFn(hd) {   // husky / raccoon mask: light face with dark cap and eye patches
  return (x, y, z) => { const p = V(x, y, z).sub(hd.poll), F = p.dot(hd.f) / hd.HL, U = p.dot(hd.u) / hd.HL, Sd = Math.abs(x) / hd.HL;
    const cap = sstep(0.1, 0.22, U - (F - 0.42) * 0.25) * (1 - sstep(0.02, 0.08, Sd - 0.08)) * sstep(0.2, 0.5, F); const brow = (1 - sstep(0.03, 0.06, Math.hypot(F - 0.4, U - 0.17, Sd - 0.08)));
    return clamp(sstep(0.25, 0.45, F) * (1 - cap) + brow * 0.9, 0, 1) * (U < 0.3 ? 1 : 0); };
}
const OTHER_PLANS = {};

// ---- the rig: model-space FK, analytic IK, footfall gaits, poses, secondary motion --------------------------------------------------------------
const _v1 = V(), _v2 = V(), _v3 = V(), _v4 = V(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m1 = new THREE.Matrix4(), _e1 = new THREE.Euler(0, 0, 0, 'YXZ');
function basisQ(dir, pole, out) {   // rotation whose +Y is dir and +X lies toward pole (orthogonalised)
  const y = _v1.copy(dir).normalize(), x = _v2.copy(pole).addScaledVector(y, -pole.dot(y)); if (x.lengthSq() < 1e-10) x.set(1, 0, 0).addScaledVector(y, -y.x); x.normalize();
  const z = _v3.crossVectors(x, y); _m1.makeBasis(x, y, z); return out.setFromRotationMatrix(_m1);
}
// gait footfalls: offsets (fraction of the cycle at which each foot strikes) for [LF, RF, LH, RH], duty factor, freq at withers height 1.5 m
const GAITS = {
  walk: { off: [0.25, 0.75, 0.0, 0.5], duty: 0.68, f: 0.9, lift: 0.07, bob: 0.012 },
  trot: { off: [0.5, 0.0, 0.0, 0.5], duty: 0.44, f: 1.35, lift: 0.14, bob: 0.025 },
  pace: { off: [0.08, 0.58, 0.0, 0.5], duty: 0.55, f: 1.0, lift: 0.1, bob: 0.015 },
  canter: { off: [0.3, 0.58, 0.0, 0.3], duty: 0.38, f: 1.6, lift: 0.2, bob: 0.03 },
  transverse: { off: [0.42, 0.52, 0.0, 0.1], duty: 0.27, f: 2.1, lift: 0.26, bob: 0.03 },
  rotary: { off: [0.55, 0.45, 0.0, 0.1], duty: 0.26, f: 2.2, lift: 0.28, bob: 0.03 },
  bound: { off: [0.5, 0.56, 0.0, 0.04], duty: 0.25, f: 2.4, lift: 0.3, bob: 0.06 },
  amble: { off: [0.25, 0.75, 0.0, 0.5], duty: 0.5, f: 1.2, lift: 0.08, bob: 0.012 },
};
const circLerp = (a, b, t) => { let d = b - a; d -= Math.round(d); return a + d * t; };

function createQuadRig(plan, S, mesh, bones) {
  const nb = plan.bones.length, P0 = plan.bones.map(b => b.p), par = plan.bones.map(b => (b.parent ? plan.bi[b.parent] : -1)), bi = plan.bi;
  const restOff = plan.bones.map((b, i) => (par[i] >= 0 ? b.p.clone().sub(P0[par[i]]) : b.p.clone()));
  const MQ = plan.bones.map(() => new THREE.Quaternion()), MP = plan.bones.map(b => b.p.clone()), LQ = plan.bones.map(() => new THREE.Quaternion());
  const kids = plan.bones.map(() => []); par.forEach((p, i) => p >= 0 && kids[p].push(i));
  const H = S.H, J = plan.J, hd = plan.head, earKind = (S.head.ear || HEADS[S.head.style].ear).kind;
  const has = n => bi[n] !== undefined;
  // FK from bone i down its subtree (model space)
  const fk = (i) => { const p = par[i]; if (p >= 0) { MQ[i].copy(MQ[p]).multiply(LQ[i]); MP[i].copy(restOff[i]).applyQuaternion(MQ[p]).add(MP[p]); } else { MQ[i].copy(LQ[i]); } for (const k of kids[i]) fk(k); };
  const setModelQ = (i, q) => { const p = par[i]; LQ[i].copy(p >= 0 ? _q2.copy(MQ[p]).invert().multiply(q) : q); fk(i); };
  const rotLocal = (i, x, y, z) => { if (i === undefined) return; LQ[i].multiply(_q1.setFromEuler(_e1.set(x, y, z))); };
  // legs
  const legs = [];
  for (const [end, s] of [['F', 1], ['F', -1], ['H', 1], ['H', -1]]) {
    const X = s > 0 ? 'L' : 'R', ch = end === 'F' ? ['upperArm', 'foreArm', 'hand', 'toeF'].map(n => bi[n + X]) : ['thigh', 'shin', 'foot', 'toeH'].map(n => bi[n + X]);
    const tip = end === 'F' ? LEGS[S.leg].F[4] : LEGS[S.legsR || S.leg].R[4];
    const p = ch.map(i => P0[i].clone()); const t0 = V(P0[ch[3]].x, 0, end === 'F' ? J.fz + tip[0] * H : J.hz + tip[0] * H);
    const segs = [p[1].distanceTo(p[0]), p[2].distanceTo(p[1])], can = p[3].clone().sub(p[2]), toe = t0.clone().sub(p[3]);
    const plane = (a, b, c) => _v4.copy(b).sub(a).cross(V().copy(c).sub(b)).normalize().clone();
    const restN = plane(p[0], p[1], p[2]);
    const leg = { end, s, ch, rest: p, tip0: t0, segs, can, toe, restN, restDirs: [p[1].clone().sub(p[0]), p[2].clone().sub(p[1]), can.clone(), toe.clone()], foot: V(), plant: V(), lift: 0, curl: 0, phase: 0, stance: true, wpos: V(), locked: false };
    leg.restQ = leg.restDirs.map(d => basisQ(d, restN, new THREE.Quaternion()).invert());
    legs.push(leg);
  }
  const reach = legs.map(l => l.segs[0] + l.segs[1]);
  const _a = V(), _b = V(), _c = V(), _d = V(), _n = V(), _t = V(), _k = V();
  function solveLeg(l, tipM, curl, toeCurl, poseFlex) {
    // tipM: ground contact in model space. curl: extra flexion of cannon (rad, +folds back), toeCurl: of the toe
    const front = l.end === 'F', ax = V(1, 0, 0);
    const toeV = _t.copy(l.toe).applyAxisAngle(ax, toeCurl + curl * 0.3);
    const fet = _a.copy(tipM).sub(toeV);
    const canV = _k.copy(l.can).applyAxisAngle(ax, front ? curl : -curl * 0.55 + poseFlex);
    const wrist = _b.copy(fet).sub(canV);
    const root = MP[l.ch[0]];
    // two-bone: root -> knee -> wrist; the knee bends forward on hind legs (stifle), back on front legs (elbow)
    const d = _c.copy(wrist).sub(root); let dl = d.length(); const l1 = l.segs[0], l2 = l.segs[1];
    dl = clamp(dl, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4); d.normalize();
    const ca = clamp((l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const pole = _d.set(0, 0, front ? -1 : 1).applyQuaternion(MQ[0]); pole.addScaledVector(d, -pole.dot(d)).normalize();
    const knee = V().copy(root).addScaledVector(d, l1 * ca).addScaledVector(pole, l1 * sa);
    const wr = V().copy(root).addScaledVector(d, dl);
    const n = _n.copy(knee).sub(root).cross(V().copy(wr).sub(knee)).normalize(); if (n.dot(l.restN) < 0) n.negate();
    const aim = (k, dir) => { const q = basisQ(dir, n, _q1).multiply(l.restQ[k]); setModelQ(l.ch[k], q); };
    aim(0, V().copy(knee).sub(root)); aim(1, V().copy(wr).sub(knee)); aim(2, V().copy(fet).sub(wr)); aim(3, V().copy(tipM).sub(fet));
  }
  // state
  const st = { phase: 0, gw: { walk: 1 }, speed: 0, yawRate: 0, pose: { lie: 0, sit: 0, sleep: 0, graze: 0, sniff: 0, howl: 0, rear: 0, scratch: 0, drink: 0, alert: 0, crouch: 0, beg: 0 },
    look: null, lookW: 0, headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, sacc: 0, blink: 0, blinkT: 2, chew: 0, mouth: 0, wag: 0, tailUp: 0, tuck: 0, earBack: 0,
    tail: [], ears: [{ y: 0, p: 0, vy: 0, vp: 0 }, { y: 0, p: 0, vy: 0, vp: 0 }], twitch: 0, time: Math.random() * 100, pitch: 0, roll: 0, bodyY: 0, lastYaw: null, swish: 0, swishT: 3, scratchT: 0, flex: 0 };
  const nTail = [1, 2, 3, 4, 5].filter(i => has('tail' + i)).length; for (let i = 0; i < nTail; i++) st.tail.push({ y: 0, p: 0, vy: 0, vp: 0 });
  const speeds = S.gaits, gNames = ['walk', 'trot', 'canter', S.gallop || 'transverse'];
  function gaitWeights(v) {
    const sp = [speeds.walk, speeds.trot, speeds.canter, speeds.gallop], w = [0, 0, 0, 0];
    if (S.gallop === 'amble') { w[0] = 1 - sstep(sp[0], sp[1], v); w[3] = 1 - w[0]; return w; }
    if (S.gallop === 'pace') { w[0] = 1 - sstep(sp[0] * 1.1, sp[2], v); w[3] = 1 - w[0]; return w; }
    if (S.hop) { w[3] = sstep(0.05, sp[0] * 1.2, v); w[0] = 1 - w[3]; return w; }
    if (v <= sp[0]) { w[0] = 1; return w; }
    for (let i = 0; i < 3; i++) if (v <= sp[i + 1]) { const t = sstep(sp[i] + (sp[i + 1] - sp[i]) * 0.35, sp[i] + (sp[i + 1] - sp[i]) * 0.75, v); w[i] = 1 - t; w[i + 1] = t; return w; }
    w[3] = 1; return w;
  }
  const _wm = new THREE.Matrix4(), _wmi = new THREE.Matrix4(), _wp = V();
  function update(dt, o) {
    st.time += dt; const t = st.time, v = o.speed, P = st.pose, heightAt = o.heightAt, waterY = o.waterY;
    for (const k in P) P[k] = damp(P[k], o.pose[k] || 0, k === 'scratch' ? 8 : 3.2, dt);
    st.yawRate = damp(st.yawRate, o.yawRate || 0, 6, dt);
    // gait
    const gw = gaitWeights(v), sc = Math.sqrt(1.5 / H), move = sstep(0.03, 0.25, v + Math.abs(st.yawRate) * H * 0.5);
    let f = 0, duty = 0, lift = 0, bob = 0; const off = [0, 0, 0, 0];
    gw.forEach((w, i) => { if (!w) return; const G = GAITS[gNames[i]]; f += w * G.f * sc; duty += w * G.duty; lift += w * G.lift; bob += w * G.bob; });
    for (let k = 0; k < 4; k++) { let a = 0, tw = 0; gw.forEach((w, i) => { if (!w) return; const G = GAITS[gNames[i]]; a = tw === 0 ? G.off[k] : circLerp(a, G.off[k], w / (tw + w)); tw += w; }); off[k] = a; }
    const ev = Math.max(v, Math.abs(st.yawRate) * H * 0.45 * move);
    f *= Math.pow(clamp(ev / Math.max(0.05, speeds.walk * 0.6), 0.55, 1.8), 0.35);
    st.phase = frac(st.phase + f * dt * move);
    const stride = ev / Math.max(f, 0.1), gal = gw[3] + gw[2] * 0.7, run = gw[1] + gal;
    // body pose targets
    const lie = P.lie, sit = P.sit * (1 - lie), rest = clamp(lie + sit, 0, 1), sprawl = S.leg === 'sprawl';
    // ground under the body
    _wm.copy(mesh.matrixWorld); _wmi.copy(_wm).invert();
    const gY = (x, z) => { _wp.set(x, 0, z).applyMatrix4(_wm); let y = heightAt ? heightAt(_wp.x, _wp.z) : mesh.parent ? mesh.parent.position.y : 0; if (waterY !== undefined && waterY !== null && y < waterY - H * 0.6) y = waterY - H * 0.6; _wp.y = y; _wp.applyMatrix4(_wmi); return _wp.y; };
    const yF = gY(0, J.fz), yH = gY(0, J.hz), yC = (yF + yH) / 2;
    const pitchT = Math.atan2(yF - yH, J.fz - J.hz) * (1 - rest * 0.7) - sit * (S.leg === 'feline' ? 0.6 : 0.5) - P.rear * 0.9 + P.beg * -0.8;
    st.pitch = damp(st.pitch, clamp(pitchT, -0.6, 0.6) * (1 - P.rear) - P.rear * 0.95, 6, dt);
    st.roll = damp(st.roll, clamp(-st.yawRate * v * 0.04, -0.25, 0.25), 4, dt);
    // hips: height bob per gait, crouch for lie/sit
    const ph = st.phase * TAU;
    const bobY = move * H * (gw[0] * 0.012 * Math.cos(ph * 2) + gw[1] * 0.025 * Math.cos(ph * 2 - 0.5) + gal * 0.035 * Math.cos(ph - 1.0) + (S.hop ? gw[3] * 0.1 * Math.max(0, Math.sin(ph)) : 0));
    const lieDrop = (P0[0].y - H * (S.leg === 'hoof' ? 0.3 : S.leg === 'plant' || S.leg === 'column' ? 0.35 : 0.25)) * lie, sitDrop = (P0[0].y - H * 0.14) * sit;
    const hipY = P0[0].y + yC - lieDrop - sitDrop + bobY - P.crouch * H * 0.18 - (sprawl ? 0 : 0) + P.rear * H * 0.25;
    LQ[0].setFromEuler(_e1.set(-st.pitch + move * gal * 0.06 * Math.sin(ph - 0.6), 0, st.roll + move * gw[0] * 0.02 * Math.sin(ph)));
    MP[0].set(0, hipY, P0[0].z + P.rear * -0.05 * H);
    // spine flexion (rotary gallop extends and flexes the back), sitting lifts the chest
    const flex = move * (S.gallop === 'rotary' || S.gallop === 'bound' ? gal * 0.22 : gal * 0.06) * Math.sin(ph - 1.6);
    const turnBend = clamp(st.yawRate * 0.12, -0.25, 0.25);
    for (const n of ['spine1', 'spine2', 'chest']) LQ[bi[n]].setFromEuler(_e1.set(flex + (n === 'chest' ? -sit * 0.1 : 0), turnBend, 0));
    // neck & head: carriage, graze, look, nods
    const lk = o.look, hy = st.headYaw, hpch = st.headPitch;
    let lookYaw = 0, lookPitch = 0;
    if (lk) { _v1.copy(lk).applyMatrix4(_wmi).sub(MP[bi.head]); lookYaw = clamp(Math.atan2(_v1.x, _v1.z), -1.3, 1.3); lookPitch = clamp(Math.atan2(_v1.y, Math.hypot(_v1.x, _v1.z)), -0.6, 0.5); if (Math.abs(Math.atan2(_v1.x, _v1.z)) > 2.2) { lookYaw *= 0.3; lookPitch = 0; } }
    st.lookW = damp(st.lookW, lk ? 1 : 0, 3, dt);
    st.headYaw = damp(hy, lookYaw * st.lookW + turnBend * 1.6 + Math.sin(t * 0.3) * 0.1 * (1 - st.lookW) * (1 - move), 4, dt);
    st.headPitch = damp(hpch, lookPitch * st.lookW, 4, dt);
    const nod = move * (gw[0] * (S.leg === 'hoof' ? 0.07 : 0.02) * Math.sin(ph * 2 + 0.8) + gw[1] * 0.02 * Math.sin(ph * 2) + gal * 0.1 * Math.sin(ph - 0.2));
    const graze = Math.max(P.graze, P.drink, P.sniff * 0.8) * (1 - lie * 0.7), howl = P.howl, sleep = P.sleep;
    const nAng = Math.asin(clamp(plan.J.neckDirY ?? 0.6, -1, 1));
    const grazeDown = graze * (S.neck.ang * Math.PI / 180 + (S.leg === 'hoof' ? 0.75 : 0.55));
    const neckP = grazeDown / 3 - nod * 0.5 - st.headPitch * 0.35 + run * 0.08 + lie * 0.15 - howl * 0.45 + sleep * 0.25 - sit * 0.05 + P.alert * -0.12;
    for (const n of ['neck1', 'neck2', 'neck3']) LQ[bi[n]].setFromEuler(_e1.set(neckP, st.headYaw * 0.22, 0));
    const chew = P.graze * (0.5 + 0.5 * Math.sin(t * 9)) * 0.15 + st.mouth;
    LQ[bi.head].setFromEuler(_e1.set(-st.headPitch * 0.5 + nod + graze * 0.35 - howl * 0.6 + sleep * 0.35 - sit * 0.25 + P.sniff * 0.25 * Math.sin(t * 13) * 0.2 + st.pitch * 0.4, st.headYaw * 0.34, Math.sin(t * 0.7) * 0.03 * (1 - move)));
    if (has('jaw')) LQ[bi.jaw].setFromEuler(_e1.set(Math.max(0, chew + howl * 0.35 + run * gal * 0.18 + P.alert * 0) * (S.head.style === 'equine' ? 0.6 : 1), 0, P.graze * Math.sin(t * 9 + 1) * 0.04));
    fk(0);
    // eyes: look target, saccades when idle, blink
    st.blinkT -= dt; if (st.blinkT < 0) { st.blink = 1; st.blinkT = 2 + Math.random() * 5; }
    st.blink = Math.max(0, st.blink - dt * 7);
    st.sacc -= dt; if (st.sacc < 0) { st.sacc = 0.6 + Math.random() * 2.5; st.eyeTY = (Math.random() - 0.5) * 0.5; st.eyeTP = (Math.random() - 0.5) * 0.2; }
    const ey = (lookYaw - st.headYaw * 1.0) * st.lookW * 0.8 + (1 - st.lookW) * (st.eyeTY || 0), ep = (lookPitch - st.headPitch) * st.lookW * 0.5 + (1 - st.lookW) * (st.eyeTP || 0);
    st.eyeYaw = damp(st.eyeYaw, clamp(ey, -0.45, 0.45), 18, dt); st.eyePitch = damp(st.eyePitch, clamp(ep, -0.25, 0.25), 18, dt);
    const closed = Math.max(sleep, st.blink > 0.5 ? 1 - Math.abs(st.blink - 0.75) * 4 : 0);
    for (const X of ['L', 'R']) if (has('eye' + X)) { const i = bi['eye' + X]; LQ[i].setFromEuler(_e1.set(-st.eyePitch, st.eyeYaw, 0)); bones[i].scale.set(1, 1 - 0.85 * clamp(closed, 0, 1), 1); }
    // ears: springs + twitches + toward what they hear + pinned back when running or afraid
    st.twitch -= dt; let tw = -1; if (st.twitch < 0) { st.twitch = 1 + Math.random() * 4; tw = Math.random() < 0.5 ? 0 : 1; }
    st.ears.forEach((e, k) => {
      const s = k === 0 ? 1 : -1, ty = lookYaw * st.lookW * 0.6 * s * 0.5 - (P.alert ? 0 : 0) + st.earBack * -0.9 * s + run * -0.4 * s * (S.leg === 'hoof' ? 0.6 : 0.3) + sleep * -0.3 * s, tp = st.earBack * 0.5 + sleep * 0.3 - P.alert * 0.2;
      e.vy += ((ty - e.y) * 90 - e.vy * 12) * dt; e.vp += ((tp - e.p) * 90 - e.vp * 12) * dt;
      if (tw === k) { e.vy += (Math.random() - 0.5) * 18; e.vp += (Math.random() - 0.2) * 14; }
      e.vp += -st.pitch * 0 + bobY / H * 30 * dt * 60 * 0.02 * (earKind === 'flop' || earKind === 'long' ? 1 : 0.2);
      e.y += e.vy * dt; e.p += e.vp * dt;
      const i = bi['ear' + (k === 0 ? 'L' : 'R')]; if (i !== undefined) LQ[i].setFromEuler(_e1.set(e.p, e.y, 0));
    });
    // tail: chain springs driven by turning, speed, wag, swish, mood
    st.swishT -= dt; if (st.swishT < 0) { st.swishT = 2 + Math.random() * 6; st.swish = 1; } st.swish = Math.max(0, st.swish - dt * 0.8);
    const swishA = (S.tail?.kind === 'tuft' || S.tail?.kind === 'horse') ? st.swish * 0.5 * Math.sin(t * 7) : 0;
    const wag = st.wag * Math.sin(t * 13) * 0.55;
    st.tail.forEach((e, k) => {
      const ty = wag + swishA - st.yawRate * 0.15 * (k + 1) * 0.5, tp = -st.tailUp * (k === 0 ? 0.6 : 0.15) + st.tuck * 0.35 + run * (S.leg === 'hoof' ? -0.25 : -0.12) * (k === 0 ? 1 : 0.3) + sit * 0.3 + lie * 0.25 - P.alert * 0.1;
      e.vy += ((ty - e.y) * 60 - e.vy * 9) * dt; e.vp += ((tp - e.p) * 60 - e.vp * 9) * dt + bobY / H * (k + 1) * 4;
      e.y += e.vy * dt; e.p += e.vp * dt;
      const i = bi['tail' + (k + 1)]; LQ[i].setFromEuler(_e1.set(e.p + (sleep ? 0.2 : 0), e.y + sleep * 0.35 * (k ? 1 : 0), 0));
    });
    if (has('wingAL')) for (const [X, sg] of [['L', 1], ['R', -1]]) {
      const open = clamp(gal * 1.2 + P.rear + P.howl, 0, 1), fl = open * Math.sin(t * 5) * 0.6, fold = 1 - open;
      LQ[bi['wingA' + X]].setFromEuler(_e1.set(fold * 0.3, sg * fold * 1.0, sg * (fl - fold * 0.7)));
      LQ[bi['wingB' + X]].setFromEuler(_e1.set(0, sg * -fold * 2.2, sg * -fl * 0.4));
      LQ[bi['wingC' + X]].setFromEuler(_e1.set(fold * 0.4, sg * fold * 2.0, sg * -fl * 0.5));
      for (let f = 1; f <= 3; f++) LQ[bi['finger' + f + X]].setFromEuler(_e1.set(fold * 0.2 * f, sg * fold * 0.35 * f, 0));
    }
    if (J.trunk) J.trunk.forEach((i, k) => LQ[i].setFromEuler(_e1.set(Math.sin(t * 0.8 + k * 0.6) * 0.06 - graze * 0.12 + run * 0.05, Math.sin(t * 0.5 + k * 0.4) * 0.08, 0)));
    fk(0);
    // legs
    const lieStyle = S.lie || 'fold';
    for (let k = 0; k < 4; k++) {
      const l = legs[k], front = l.end === 'F';
      const lp = frac(st.phase - off[k]); let z = 0, lifted = 0, curl = 0, toeC = 0;
      if (lp < duty) { const u = lp / duty; z = stride * (0.5 - u); toeC = -sstep(0.75, 1, u) * 0.5 * move; curl = sstep(0.85, 1, u) * 0.4 * move; }
      else { const s = (lp - duty) / (1 - duty), e = s * s * (3 - 2 * s); z = stride * (-0.5 + e); lifted = Math.sin(Math.PI * Math.min(1, s * 1.1)) * move; curl = Math.sin(Math.PI * Math.pow(s, 0.8)) * move * (front ? 1.1 + gal * 0.9 : 0.8 + gal * 0.6); toeC = -lifted * 0.9; }
      // turning on the spot: feet swing round the body centre
      const tx = l.tip0.x, tz = l.tip0.z + z;
      let gx = tx, gz = tz, liftY = lifted * lift * H * (front ? 1 : 0.85);
      // rest poses
      let poseFlex = 0;
      if (rest > 0.001) {
        let px = tx, pz = l.tip0.z, py = 0, pc = 0, pt = 0;
        if (lie > 0.01) {
          if (lieStyle === 'sphinx') { if (front) { pz = J.fz + H * 0.34; pc = -1.45; pt = 0.25; } else { px = tx * 1.9; pz = J.hz + H * 0.3; pc = 0; pt = 0.2; poseFlex = -1.45; } }
          else { if (front) { pz = J.fz - H * 0.1; px = tx * (k === 0 ? 0.8 : 1.1); pc = 1.65; pt = 0.4; } else { px = tx * 1.7; pz = J.hz + H * 0.36; pc = 0; pt = 0.3; poseFlex = -1.5; } }
        }
        if (sit > 0.01 && lie < 0.99) { if (front) { pz = J.fz + H * 0.03; } else { px = tx * 1.25; pz = J.hz + H * 0.4; pt = 0.2; poseFlex = -1.45; } }
        gx = lerp(gx, px, rest); gz = lerp(gz, pz, rest); liftY = lerp(liftY, py, rest); curl = lerp(curl, pc, rest); toeC = lerp(toeC, pt, rest);
      }
      if (P.scratch > 0.01 && k === 3) { const sw = Math.sin(t * 22) * 0.5 + 0.5; gx = lerp(gx, tx * 2.2, P.scratch); gz = lerp(gz, J.fz + H * 0.15, P.scratch); liftY = lerp(liftY, H * (0.45 + sw * 0.1), P.scratch); curl = lerp(curl, 0.6, P.scratch); }
      if (P.rear > 0.01 && front) { gz = lerp(gz, J.fz + H * 0.25, P.rear); liftY = lerp(liftY, H * 0.9, P.rear); curl = lerp(curl, 2.0, P.rear); }
      if (P.beg > 0.01 && front) { gz = lerp(gz, J.fz + H * 0.05, P.beg); liftY = lerp(liftY, H * 0.75, P.beg); curl = lerp(curl, 1.8, P.beg); }
      const gy = gY(gx, gz);
      l.foot.set(gx, gy + liftY, gz);
      solveLeg(l, l.foot, curl, toeC, poseFlex);
    }
    for (let i = 0; i < nb; i++) bones[i].quaternion.copy(LQ[i]);
    bones[0].position.copy(MP[0]);
    st.speed = v;
  }
  return { update, st, legs, MP, MQ, bi };
}

// ---- behaviour: a small utility brain per animal (data only: picks a goal, a speed and a pose; the body does the rest) ----------------------------------
const P2 = (v) => (v ? (v.isVector3 ? v : typeof v === 'function' ? v() : v) : null);
function createBrain(a, S, o) {
  const R = mulberry((o.seed ?? 1) * 7.7 + 3), rnd = () => R();
  const b = { state: 'idle', t: 0, dur: 2, goal: null, speed: 0, pose: {}, look: null, home: a.object.position.clone(), leader: null, follow: o.follow || null, target: null, mood: 0, fear: 0, wanderR: o.wanderRadius ?? S.H * 12 };
  const H = S.H; let sp = S.gaits;   // read again each update: a pack body sets the gaits its clips were made for once it loads
  const pick = (ctx) => {
    const night = ctx.night, social = S.social, diet = S.diet;
    const r = rnd();
    if (night && S.sleeps !== false && r < 0.7) return ['sleep', 20 + rnd() * 30];
    if (b.follow) return ['follow', 3];
    if (b.leader && (b.leader.speed > b.leader.spec.gaits.walk * 0.4 || rnd() < 0.55)) return ['herd', 4 + rnd() * 4];   // the herd goes where its leader goes
    if (diet === 'graze' && r < 0.5) return ['graze', 5 + rnd() * 9];
    if (diet === 'browse' && r < 0.35) return ['graze', 4 + rnd() * 6];
    if ((diet === 'hunt' || diet === 'omni') && r < 0.2) return ['sniff', 2 + rnd() * 3];
    if (r < 0.62 && !b.leader) return ['wander', 5 + rnd() * 8];   // a herd member does not stray off on its own
    if (r < 0.74) return [S.lie === 'sphinx' && rnd() < 0.5 ? 'sit' : 'idle', 3 + rnd() * 5];
    if (r < 0.84 && ctx.water && S.drinks !== false) return ['drink', 12];
    if (r < 0.9 && S.lie === 'sphinx' && S.species === 'dog') return ['scratch', 1.6];
    if (r < 0.95) return ['rest', 10 + rnd() * 15];
    return ['idle', 2 + rnd() * 3];
  };
  function go(state, dur, goal) { b.state = state; b.t = 0; b.dur = dur; b.goal = goal || null; }
  b.go = go;
  b.update = (dt, ctx) => {
    b.t += dt; sp = S.gaits; const pos = a.object.position, player = ctx.player;
    let want = 0; b.pose = {}; b.look = null; a.mood = { wag: 0, earBack: 0, tuck: 0, tailUp: 0 };
    // perception: the player, predators, prey
    const dp = player ? Math.hypot(player.x - pos.x, player.z - pos.z) : 1e9;
    const fr = (o.fleeRadius ?? S.flee) * (ctx.fleeScale ?? 1);
    let threat = null;
    if (fr > 0 && dp < fr && !a.tame) threat = player;
    if (ctx.predators) for (const q of ctx.predators) { if (q === a || q.spec.diet !== 'hunt' || q.spec.mass < S.mass * 0.25 || q.spec.species === S.species) continue; const d = q.object.position.distanceTo(pos); if (d < Math.max(fr, H * 15) * 1.2) { threat = q.object.position; break; } }
    if (threat && b.state !== 'flee' && !(b.state === 'sleep' && rnd() < 0.5 && dp > fr * 0.6)) { go('flee', 4 + rnd() * 3); b.target = threat; }
    if (b.state === 'flee' && threat) b.target = threat;
    // the leader walks off: grazing, idling or resting members follow, each after a moment of its own (they do not all rise at once)
    const Ld = b.leader; if (Ld && !Ld.dead && FOLLOWS.has(b.state) && Ld.speed > Ld.spec.gaits.walk * 0.4) { b.lagT = (b.lagT ?? rnd() * (b.state === 'rest' ? 4 : 2)) - dt; if (b.lagT < 0) { b.lagT = undefined; go('herd', 6 + rnd() * 4); } } else b.lagT = undefined;
    // the wildlife may assign: hunt a prey
    if (b.state !== 'flee' && b.prey && b.state !== 'hunt' && !ctx.night) go('hunt', 15);
    if (b.t > b.dur && b.state !== 'goto') { const [s, d] = pick(ctx); go(s, d); }
    switch (b.state) {
      case 'idle': b.speed = 0; if (dp < H * 10 && rnd() < 0.02 * dt * 60) b.lookPlayer = 3; break;
      case 'sit': b.speed = 0; b.pose.sit = 1; break;
      case 'rest': b.speed = 0; b.pose.lie = 1; break;
      case 'sleep': b.speed = 0; b.pose.lie = 1; b.pose.sleep = b.t > 2 ? 1 : 0; if (!ctx.night && b.t > 5) go('idle', 2); break;
      case 'scratch': b.speed = 0; b.pose.sit = 1; b.pose.scratch = b.t > 0.4 && b.t < b.dur - 0.2 ? 1 : 0; break;
      case 'sniff': b.pose.sniff = 1; want = sp.walk * 0.45; if (!b.goal) b.goal = wanderPoint(H * 3); break;
      case 'graze': b.pose.graze = 1; want = (Math.floor(b.t / 3) % 3 === 2) ? sp.walk * 0.3 : 0; if (!b.goal || want === 0) b.goal = b.goal || wanderPoint(H * 2); break;
      case 'wander': want = sp.walk * (0.75 + 0.3 * Math.sin(b.t * 0.3)); if (!b.goal) b.goal = wanderPoint(b.wanderR); break;
      case 'herd': { const L = b.leader; if (!L || L.dead) { go('idle', 1); break; }
        // its own place in the herd: a sunflower spiral round the leader, a body length or so apart (the herd's area grows with its size). Walking, the
        // places trail behind the leader and stretch along the way; it keeps pace there instead of stopping short and running to catch up
        const n = b.herdN || 8, k = b.slot ??= 1 + Math.floor(rnd() * (n - 1)), c = Math.max((a.length || H * 1.6) * 0.75, H * 1.2), lp = L.object.position;
        if (!b.slotJ || b.t % 30 < dt) b.slotJ = [(rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7];   // it wanders off its place a little now and then
        const mv = clamp(L.speed / Math.max(0.1, sp.walk), 0, 1); if (b.hd === undefined || mv > 0.3) b.hd = b.hd === undefined ? L.heading : b.hd + Math.atan2(Math.sin(L.heading - b.hd), Math.cos(L.heading - b.hd)) * Math.min(1, dt * 1.5);
        const r = c * Math.sqrt(k + 0.5), ang = k * 2.39996, R0 = c * Math.sqrt(n);
        const sx = (Math.sin(ang) * r * (1 - 0.3 * mv) + b.slotJ[0] * c), sz = Math.cos(ang) * r * (1 + 0.5 * mv) - mv * (R0 * 1.3 + c) + b.slotJ[1] * c;
        const fx = Math.sin(b.hd), fz = Math.cos(b.hd), px = lp.x + fz * sx + fx * sz, pz = lp.z - fx * sx + fz * sz, ds = Math.hypot(px - pos.x, pz - pos.z);
        (b.goal ||= V()).set(px + fx * L.speed * 2, 0, pz + fz * L.speed * 2);   // steer two seconds ahead of the place: arriving slows an animal, keeping pace must not
        want = L.speed < 0.1 && ds < c * 0.8 ? 0 : ds < c * 0.5 ? L.speed : clamp(L.speed + (ds - c * 0.5) * 0.5, sp.walk * 0.5, ds > c * 8 ? sp.canter : sp.trot);
        if (want === 0) b.pose.graze = S.diet === 'graze' ? 1 : 0; break; }
      case 'follow': { const f = P2(b.follow); if (!f) { go('idle', 1); break; } const d = Math.hypot(f.x - pos.x, f.z - pos.z), near = o.followDistance ?? H * 2.5 + 1;
        b.goal = V(f.x, 0, f.z); want = d > near * 8 ? sp.gallop * 0.8 : d > near * 4 ? sp.canter * 0.9 : d > near * 1.6 ? sp.trot * 0.9 : d > near ? sp.walk : 0; b.look = player || f;
        a.mood.wag = d < near * 2 ? 1 : 0.5; if (want === 0 && b.t > 6 && S.lie === 'sphinx') b.pose.sit = 1; /* a dog sits by you; a horse stands */ if (b.t > 18 && want === 0) b.t = 6; b.dur = 1e9; break; }
      case 'flee': { const T = b.target || player; if (!T) { go('idle', 1); break; } const dx = pos.x - T.x, dz = pos.z - T.z, d = Math.hypot(dx, dz) || 1;
        b.goal = V(pos.x + dx / d * H * 20 + (rnd() - 0.5) * H * 4, 0, pos.z + dz / d * H * 20); want = d < fr * 0.6 ? sp.gallop * 0.9 : sp.canter; a.mood.earBack = 1; a.mood.tuck = S.species === 'dog' || S.species === 'wolf' ? 1 : 0; a.mood.tailUp = S.species === 'deer' ? 1 : 0;
        if (d > fr * 1.8) go('alert', 3); else b.dur = b.t + 1; break; }
      case 'alert': b.speed = 0; b.pose.alert = 1; b.look = player; if (b.t > b.dur) go('graze', 3); break;
      case 'drink': { const w = ctx.water; if (!w) { go('idle', 1); break; } if (!b.goal) b.goal = w(pos); const d = b.goal ? Math.hypot(b.goal.x - pos.x, b.goal.z - pos.z) : 0; want = d > H * 0.6 ? sp.walk : 0; if (want === 0) b.pose.drink = 1; if (!b.goal) go('idle', 1); break; }
      case 'hunt': { const pr = b.prey; if (!pr || pr.dead) { b.prey = null; go('idle', 2); break; } const pp = pr.object.position, d = pp.distanceTo(pos); b.goal = pp.clone().addScaledVector(pr.velocity || V(), 0.6);
        want = d > H * 25 ? sp.trot * 0.8 : d > H * 8 ? sp.walk * 0.6 : sp.gallop; b.pose.crouch = d > H * 8 && d < H * 25 ? 0.6 : 0; b.look = pp; if (d < H * 1.6) { b.prey = null; go('idle', 4); } break; }
      case 'goto': { want = b.gotoSpeed ?? sp.walk; if (!b.goal || Math.hypot(b.goal.x - pos.x, b.goal.z - pos.z) < H * 0.6) go('idle', 2); break; }
    }
    // personal space: standing still pressed against another body (idling, grazing, with the herd), it steps off about a body length; one lying stays
    if (b.shift) { b.goal = b.shift.goal; want = sp.walk * 0.6; b.pose = {}; b.shift.t += dt; if (b.shift.t > 4 || Math.hypot(b.goal.x - pos.x, b.goal.z - pos.z) < H * 0.5) { b.shift = null; b.goal = null; } }
    else if (want === 0 && ROOMY.has(b.state) && ctx.predators && (b.roomT = (b.roomT ?? rnd()) - dt) < 0) { b.roomT = 1 + rnd() * 0.5;
      const c = a.collider; let fx = 0, fz = 0;
      for (const q of ctx.predators) { const e = q.collider, qp = q.object.position; if (q === a || !e || q.dead || Math.abs(qp.x - pos.x) > H * 5 || Math.abs(qp.z - pos.z) > H * 5 || !(c.y0 < e.y1 && e.y0 < c.y1)) continue;
        if (capsGap(c.a, c.b, e.a, e.b, _cn) - c.r - e.r < H * 0.3) { fx += _cn.x; fz += _cn.z; } }
      if (fx || fz) { const ang = Math.atan2(fx, fz) + (rnd() - 0.5) * 0.8, x = pos.x + Math.sin(ang) * H * 1.8, z = pos.z + Math.cos(ang) * H * 1.8;
        if (!o.walkable || o.walkable(x, z)) b.shift = { goal: V(x, 0, z), t: 0 }; } }
    if (b.lookPlayer > 0) { b.lookPlayer -= dt; b.look = player; }
    if (!b.look && player && dp < H * 8 && b.state !== 'flee' && b.state !== 'sleep') b.look = player;
    return want;
  };
  function wanderPoint(r) {
    for (let i = 0; i < 6; i++) {
      const ang = rnd() * TAU, d = r * (0.3 + rnd() * 0.7), x = b.home.x + Math.cos(ang) * d, z = b.home.z + Math.sin(ang) * d;
      if (!o.walkable || o.walkable(x, z)) return V(x, 0, z);
    }
    return b.home.clone();
  }
  return b;
}

// ---- createAnimal ---------------------------------------------------------------------------------------------------------------------------------
const CACHE = new Map();
const LOD_V = [52000, 10000, 2400];   // target vertex counts per LOD
function speciesEntry(S) {
  const key = JSON.stringify([S.species, S.variant, S.coat, S.hair, S.horns, S.antlers, S.H, S.B, S.furLen]);
  let C = CACHE.get(key);
  if (!C) {
    const t0 = performance.now(), plan = buildPlan(S);
    C = { key, plan, geos: [null, null, null], mat: bodyMaterial({ fq: S.strandFq ?? 6.5 }), users: 0, buildMs: performance.now() - t0 };
    CACHE.set(key, C);
  }
  return C;
}
function geoFor(C, lod) {
  if (!C.geos[lod]) { const t0 = performance.now(); const e = C.plan.ext, area = (e.x * e.y + e.y * e.z + e.z * e.x) * 1.1; C.geos[lod] = makeGeometry(C.plan, Math.sqrt(area / LOD_V[lod]), lod); C.geos[lod].userData.ms = performance.now() - t0; }
  return C.geos[lod];
}
// defaults a weak caller gets right without knowing: ground and sea from a lens terrain in the scene, warnings that name the fix
const WARNED = new Set(); const warnOnce = (k, msg) => { if (!WARNED.has(k)) { WARNED.add(k); console.warn('animals.js: ' + msg); } };
function normOpts(o) {
  o = { ...o };
  const T = o.terrain || (o.scene && o.scene.userData && o.scene.userData.lensTerrain);
  if (!o.heightAt && T && T.heightAt) o.heightAt = (x, z) => T.heightAt(x, z);
  if (o.waterLevel === undefined && T && T.water && T.seaLevel !== undefined) o.waterLevel = T.seaLevel;
  if (!o.scene) warnOnce('scene', 'createAnimal({ scene, ... }): no scene given, the animal is not added; call scene.add(animal.object) yourself.');
  if (!o.heightAt) warnOnce('height', 'no heightAt: animals stand on y = ' + (o.position ? (Array.isArray(o.position) ? o.position[1] : o.position.y) || 0 : 0) + '. Pass heightAt: (x, z) => terrain.heightAt(x, z) (a lens terrain in the scene is found by itself).');
  if (typeof o.player === 'object' && o.player && !o.player.isVector3 && o.player.position) o.player = o.player.position;
  return o;
}
function ctxOf(c, a) {
  if (!c) c = {};
  if (c.isCamera) c = { camera: c };
  if (!c.camera && !a._warnCam) { a._warnCam = true; warnOnce('cam', 'update(dt, { camera }) without a camera: no LOD and no fur shells. Call animal.update(dt, { camera }) (or update(dt, camera)).'); }
  if (c.player && !c.player.isVector3 && c.player.position) c = { ...c, player: c.player.position };
  return c;
}
// ---- the sculpted body (every species; the pack body in animal-pack.js replaces it where the pack has the animal) ----------------------------
function sculptBody(S, opts, object) {
  const C = speciesEntry(S); C.users++;
  const plan = C.plan, quality = opts.quality || currentQuality();
  const detail = opts.detail || 'auto', fixed = detail === 'high' ? 0 : detail === 'medium' ? 1 : detail === 'low' ? 2 : -1;
  let lod = fixed >= 0 ? fixed : 1;
  const bones = plan.bones.map(b => { const B = new THREE.Bone(); B.name = b.name; return B; });
  plan.bones.forEach((b, i) => { const B = bones[i]; if (b.parent) { const pi = plan.bi[b.parent]; bones[pi].add(B); B.position.copy(b.p).sub(plan.bones[pi].p); } else B.position.copy(b.p); });
  const geo = geoFor(C, lod);
  const mesh = new THREE.SkinnedMesh(geo, C.mat); mesh.add(bones[0]); mesh.scale.setScalar(S.scale);
  const shadows = opts.shadows !== false; mesh.castShadow = shadows; mesh.receiveShadow = shadows;
  object.add(mesh); mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones); mesh.bind(skeleton);
  const ext = plan.ext; mesh.boundingSphere = new THREE.Sphere(V(0, S.H * 0.6, 0), Math.max(ext.x, ext.y, ext.z) * 0.75);
  const named = {}; bones.forEach(b => (named[b.name] = b));
  // fur shells
  let shell = null, shellMat = null;
  const wantShells = opts.fur !== false && S.shells && plan.furLen > 0;
  const shellCount = () => (quality ? { low: 0, medium: 8, high: 14, ultra: 20 }[quality.tier] ?? 14 : 14);
  function makeShell() {
    const g0 = geoFor(C, 0), fi = g0.userData.furIdx; if (!fi) return;
    const n = opts.shells ?? shellCount(); if (!n) return;
    const g = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'color', 'aFur', 'aAO', 'skinIndex', 'skinWeight']) g.setAttribute(k, g0.attributes[k]);
    g.setIndex(new THREE.BufferAttribute(fi, 1)); const sh = new Float32Array(n); for (let i = 0; i < n; i++) sh[i] = (i + 1) / n;
    g.setAttribute('aShell', new THREE.InstancedBufferAttribute(sh, 1)); g.instanceCount = n;
    shellMat = shellMaterial({ len: 1, sfq: S.strandCells ?? (S.H < 0.5 ? 1500 : S.H < 1 ? 1100 : 850), droop: S.wool ? 0.1 : 0.45 });
    shell = new THREE.SkinnedMesh(g, shellMat); shell.bind(skeleton, mesh.bindMatrix); shell.boundingSphere = mesh.boundingSphere; shell.renderOrder = 1; shell.castShadow = false; shell.receiveShadow = true;
    shell.frustumCulled = true; mesh.add(shell);
  }
  // mount points
  const mounts = {};
  const mountAt = (name, boneName, p) => { const o = new THREE.Object3D(); o.name = name; const bp = plan.bones[plan.bi[boneName]].p; o.position.copy(p).sub(bp); named[boneName].add(o); mounts[name] = o; return o; };
  { const J = plan.J, top = S.H * (S.croup ?? 1);
    mountAt('saddle', 'spine2', V(0, lerp(top, S.H, 0.75) + S.H * 0.015, lerp(J.hz, J.fz, 0.62)));
    mountAt('back', 'spine1', V(0, lerp(top, S.H, 0.5), J.zM));
    const hd = plan.head; mountAt('head', 'head', hd.hp(0.3, 0.3)); mountAt('mouth', 'jaw', hd.hp(0.85, -0.12));
    mountAt('rider', 'spine2', V(0, lerp(top, S.H, 0.75) + S.H * 0.06, lerp(J.hz, J.fz, 0.55)));
    for (const s of ['L', 'R']) mountAt('stirrup' + s, 'spine2', V((s === 'L' ? 1 : -1) * S.W * 1.25, S.H * 0.55, lerp(J.hz, J.fz, 0.62))); }
  const rig = createQuadRig(plan, S, mesh, bones);
  const body = { mesh, skeleton, named, mounts, rig, lod, length: plan.ext.z * S.scale, loaded: true };
  body.setLOD = (l) => { const g = geoFor(C, l); if (mesh.geometry !== g) mesh.geometry = g; body.lod = lod = l; };
  body.tick = (rel) => {   // LOD and shells by distance (in body heights)
    if (fixed < 0) { const want = rel < 9 ? 0 : rel < 35 ? 1 : 2; if (want !== lod && (want > lod || rel < (want === 0 ? 8 : 32))) body.setLOD(want); }
    const shellOn = wantShells && (fixed === 0 || (fixed < 0 && rel < 7)) && (!quality || quality.tier !== 'low');
    if (shellOn && !shell) makeShell(); if (shell) { shell.visible = shellOn; if (shellMat) shellMat.userData.uniforms.uLaniOpacity.value = clamp((8 - rel) / 2, 0, 1) * (fixed === 0 ? 1 : 1) + (fixed === 0 ? 1 : 0); }
    mesh.castShadow = shadows && rel < 60;
  };
  body.dispose = () => { mesh.removeFromParent(); skeleton.dispose(); if (shell) { shell.geometry.dispose(); shellMat.dispose(); } if (--C.users <= 0) { C.geos.forEach(g => g && g.dispose()); C.mat.dispose(); CACHE.delete(C.key); } };
  if (fixed === 0 && wantShells) makeShell();
  return body;
}
// a pack body where the pack has the species and breed (PACK in animal-pack.js), in a browser, unless engine: 'procedural'. A breed asked for that the pack
// has not got keeps the sculpted body; with no breed asked the seeded pick is one the pack has, so a herd looks like one kind of animal.
function packFor(opts, S, browser = typeof document !== 'undefined') {
  if (!browser || opts.engine === 'procedural') return null;
  const asked = String(opts.species || '').toLowerCase(), named = opts.breed || opts.variant, row = PACK[S.species], tint = !!(opts.colors || opts.coat);
  if (asked === 'bull' && !named) return { S, file: 'bull', tint };
  if (!row) return null;
  let v = S.variant || '';
  if (!(v in row)) {
    if (named || SPECIES_ALIASES[asked]) return null;
    const keys = Object.keys(row); v = keys[Math.floor(mulberry((opts.seed ?? 1) * 5.3 + 1)() * keys.length)];
    S = resolveSpec({ ...opts, breed: v || undefined });
  }
  const f = row[v]; return { S, file: f.replace('*', ''), tint: f.endsWith('*') || tint };
}

export function createAnimal(opts = {}) {
  opts = normOpts(opts);
  let S = resolveSpec(opts);
  if (S.plan !== 'quad') return attachWorld(createOther(S, opts), opts);
  const pk = packFor(opts, S); if (pk) S = pk.S;
  const object = new THREE.Group(); object.name = 'animal-' + S.species;
  let body = pk ? packBody(pk.file, S, opts, object, { tint: pk.tint }) : sculptBody(S, opts, object);
  if (opts.position) object.position.fromArray(Array.isArray(opts.position) ? (opts.position.length === 2 ? [opts.position[0], 0, opts.position[1]] : opts.position) : [opts.position.x, opts.position.y ?? 0, opts.position.z]); // [x, z]: on the ground there
  object.rotation.y = opts.heading ?? 0;
  const heightAt = opts.heightAt || null;
  if (heightAt) object.position.y = heightAt(object.position.x, object.position.z);
  if (opts.scene) opts.scene.add(object);
  object.updateMatrixWorld(true);
  const radius = Math.max(S.W * 1.3, S.H * 0.3) * S.scale;
  const early = (w) => { if (!body.loaded && !early.said) { early.said = true; console.warn(`animals.js: the ${S.species} read .${w} before its body loaded; await animal.ready first (a pack body loads its model)`); } };
  const a = {
    object, get mesh() { early('mesh'); return body.mesh; }, get skeleton() { early('skeleton'); return body.skeleton; }, get bones() { early('bones'); return body.named; },
    species: S.species, variant: S.variant, spec: S, height: S.H * S.scale, length: body.length || (S.B || S.H) * S.scale * 1.6, radius, engine: pk ? 'pack' : 'procedural',
    speed: 0, velocity: V(), heading: object.rotation.y, tame: !!opts.tame, mood: {}, control: null, get lod() { return body.lod ?? 0; }, dead: false,
    collider: { a: V(), b: V(), r: radius, y0: 0, y1: S.H * S.scale },
    get state() { return a.brain ? a.brain.state : 'manual'; }, get gait() { return a.speed < 0.05 ? 'stand' : a.speed < S.gaits.walk * 1.4 ? 'walk' : a.speed < (S.gaits.trot + S.gaits.canter) / 2 ? 'trot' : a.speed < (S.gaits.canter + S.gaits.gallop) / 2 ? 'canter' : 'gallop'; },
    pose: {}, lookTarget: undefined,
    mount: (name = 'saddle') => body.mounts[name] || null, get mounts() { return body.mounts; },
    head: () => body.named.head, get rig() { return body.rig; },
  };
  a.brain = opts.brain === false || opts.brain === 'none' ? null : createBrain(a, S, { ...opts, follow: opts.follow || (opts.brain === 'pet' ? opts.player : null) });
  if (opts.tame && a.brain && opts.brain === 'pet') a.brain.go('follow', 1e9);
  a.walkable = opts.walkable || null;
  // ---- motion: steer toward the brain's goal (or the manual control) with species turn rate and acceleration
  let desired = 0;
  a.follow = t => { if (!a.brain) a.brain = createBrain(a, S, opts); a.brain.follow = t; a.tame = !!t; a.brain.go(t ? 'follow' : 'idle', t ? 1e9 : 1); return a; };
  a.goTo = (x, z, speed) => { if (!a.brain) a.brain = createBrain(a, S, opts); a.brain.goal = V(x, 0, z); a.brain.gotoSpeed = speed; a.brain.go('goto', 1e9, V(x, 0, z)); return a; };
  a.drive = (speed, turn = 0) => { a.control = { speed, turn }; return a; };           // manual (riding): m/s and rad/s; drive(null) back to the brain
  a.play = (pose, seconds = 3) => { a.pose = { [pose]: 1 }; a.poseT = seconds; if (a.brain) a.brain.go('idle', seconds); return a; };   // 'sit' | 'lie' | 'sleep' | 'graze' | 'sniff' | 'scratch' | 'howl' | 'rear' | 'beg' | 'drink' | 'alert'
  a.look = p => { a.lookTarget = p || null; return a; };
  a.flee = from => { if (a.brain) { a.brain.go('flee', 5); a.brain.target = from; } return a; };
  a.setLOD = l => { if (body.setLOD) body.setLOD(l); };
  a.act = (name) => { const ok = !!(body.act && body.act(name)); if (ok && name === 'death') a.dead = true; return ok; };   // pack bodies: 'attack' | 'kick' | 'hit' | 'death' | 'jump'
  a.ready = Promise.resolve(body.ready).then(() => { if (body.length) a.length = body.length; return a; }, () => {
    // the model did not load: the sculpted body takes its place, riders and props on the mounts move over
    const old = body; body = sculptBody(S, opts, object); for (const n in old.mounts) for (const c of [...old.mounts[n].children]) body.mounts[n] && body.mounts[n].add(c); old.dispose(); a.length = body.length; return a;
  });
  const _fw = V(), _prev = object.position.clone();
  a.update = (dt, ctx = {}) => {
    ctx = ctxOf(ctx, a);
    if (dt <= 0) return; dt = Math.min(dt, 0.1);
    const cam = ctx.camera, player = P2(ctx.player) || (cam ? cam.position : null);
    // detail by distance (in body heights)
    const dCam = cam ? cam.position.distanceTo(object.position) : 0, rel = dCam / (S.H * S.scale);
    body.tick(rel);
    // far animals think and animate at a lower rate
    a._acc = (a._acc || 0) + dt; const every = rel > 80 ? 4 : rel > 40 ? 2 : 1; a._f = ((a._f || 0) + 1) % every; if (a._f !== 0) return; dt = a._acc; a._acc = 0;
    const sky = ctx.sky || opts.sky, hour = ctx.time ?? (sky ? sky.time : opts.time ?? 12), night = hour < 5.5 || hour > 20.5;
    const bctx = { player, night, water: ctx.water || opts.water || null, predators: ctx.animals || null, fleeScale: ctx.fleeScale };
    let yawRate = 0;
    if (a.control) { desired = a.control.speed; yawRate = a.control.turn; }
    else if (a.brain) {
      desired = a.brain.update(dt, bctx);
      const g = a.brain.goal; if (g && desired > 0) {
        let dx = g.x - object.position.x, dz = g.z - object.position.z; const d = Math.hypot(dx, dz);
        if (d < S.H * 0.4) desired = 0; else {
          // avoid what is not walkable (props, water, steep ground) with a few probes
          let want = Math.atan2(dx, dz); const look = Math.max(S.H * 1.5, a.speed * 0.8);
          if (a.walkable || ctx.walkable) { const wk = a.walkable || ctx.walkable; for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) { const h = want + off; if (wk(object.position.x + Math.sin(h) * look, object.position.z + Math.cos(h) * look)) { want = h; break; } } }
          if (ctx.avoid) { const f = ctx.avoid(a); if (f) want = Math.atan2(Math.sin(want) + f.x, Math.cos(want) + f.z); }
          let dh = want - a.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          // the legs carry the turn: from a standstill an animal steps round slowly, at a walk it turns quickest, at a gallop it swings wide; fear wheels it
          const gw = S.gaits.walk, turnV = a.speed < gw ? lerp(1.1, 2.4, a.speed / gw) : lerp(2.4, 0.9, clamp((a.speed - gw) / Math.max(0.01, S.gaits.gallop - gw), 0, 1));
          const maxTurn = turnV * (a.brain.state === 'flee' ? 1.8 : 1) * Math.sqrt(1.2 / Math.max(0.3, S.H));
          yawRate = clamp(dh * 3, -maxTurn, maxTurn); desired *= clamp(1.2 - Math.abs(dh) / 2.2, 0.15, 1);
          if (d < S.H * 2) desired *= d / (S.H * 2) + 0.2;
        }
      } else if (a.brain.look === undefined) yawRate = 0;
      a.lookAtNow = a.brain.look;
    }
    const acc = (desired > a.speed ? 1.6 : 2.6) * Math.sqrt(S.H) * 3;
    a.speed = desired > a.speed ? Math.min(desired, a.speed + acc * dt) : Math.max(desired, a.speed - acc * dt);
    a.heading += yawRate * dt; object.rotation.y = a.heading;
    _fw.set(Math.sin(a.heading), 0, Math.cos(a.heading));
    stepAnimal(a, object.position, _fw.x * a.speed * dt, _fw.z * a.speed * dt);
    if (heightAt) object.position.y = groundedY(object, heightAt);
    a.velocity.copy(object.position).sub(_prev).divideScalar(dt); _prev.copy(object.position);
    // pose: explicit play() wins, then the brain's
    if (a.poseT > 0) a.poseT -= dt; const pose = a.poseT > 0 ? a.pose : a.brain ? a.brain.pose : a.pose || {};
    const m = a.mood || {}; body.rig.st.wag = damp(body.rig.st.wag, m.wag || (pose.sit && S.social === 'pet' ? 0.4 : 0), 3, dt); body.rig.st.earBack = damp(body.rig.st.earBack, m.earBack || 0, 4, dt);
    body.rig.st.tuck = damp(body.rig.st.tuck, m.tuck || 0, 3, dt); body.rig.st.tailUp = damp(body.rig.st.tailUp, m.tailUp || (S.species === 'cat' && a.speed > 0.1 ? 1 : 0), 3, dt);
    const look = a.lookTarget !== undefined ? a.lookTarget : a.lookAtNow || null;
    object.updateMatrixWorld(true);
    body.rig.update(dt, { speed: a.speed, yawRate, pose, look, heightAt, waterY: ctx.waterLevel ?? opts.waterLevel });
    // capsule collider along the body
    const half = a.length * 0.32; a.collider.a.set(object.position.x + _fw.x * half, 0, object.position.z + _fw.z * half); a.collider.b.set(object.position.x - _fw.x * half, 0, object.position.z - _fw.z * half);
    a.collider.y0 = object.position.y; a.collider.y1 = object.position.y + a.height;
  };
  a.dispose = () => { object.removeFromParent(); body.dispose(); };
  return attachWorld(a, opts);
}
// ---- the collision world: every animal given opts.world (createWildlife passes its own) is a body in it and moves through it ----------------------
// Swept: walls, trunks, rocks, heroes and other animals are never passed into. The body's front circle is moved with world.move, the back one settled after;
// what the world takes off the step comes off the speed too, so the gait slows instead of running on the spot.
const ROOMY = new Set(['idle', 'graze', 'herd', 'wander']), FOLLOWS = new Set(['idle', 'graze', 'rest', 'wander', 'sit', 'sniff']), _cn = { x: 0, z: 0 };
// closest distance between two capsule axes in xz (segments a0-a1 and b0-b1, the colliders' ends); n gets the unit direction from b to a
function capsGap(a0, a1, b0, b1, n) {
  const ux = a1.x - a0.x, uz = a1.z - a0.z, vx = b1.x - b0.x, vz = b1.z - b0.z, wx = a0.x - b0.x, wz = a0.z - b0.z;
  const A = ux * ux + uz * uz, B = ux * vx + uz * vz, C = vx * vx + vz * vz, D = ux * wx + uz * wz, E = vx * wx + vz * wz, den = A * C - B * B;
  let s = den > 1e-9 ? clamp((B * E - C * D) / den, 0, 1) : 0, t = C > 1e-9 ? (B * s + E) / C : 0;
  if (t < 0) { t = 0; s = A > 1e-9 ? clamp(-D / A, 0, 1) : 0; } else if (t > 1) { t = 1; s = A > 1e-9 ? clamp((B - D) / A, 0, 1) : 0; }
  let dx = wx + ux * s - vx * t, dz = wz + uz * s - vz * t; const d = Math.hypot(dx, dz);
  if (d < 1e-5) { dx = (a0.x + a1.x - b0.x - b1.x) || 1; dz = a0.z + a1.z - b0.z - b1.z; }   // axes cross: part along the centres
  const l = Math.hypot(dx, dz); n.x = dx / l; n.z = dz / l; return d;
}
const _fc = V(), _bc = V();
function stepAnimal(a, p, dx, dz) {
  const W = a.world; if (!W || !W.move) { p.x += dx; p.z += dz; return; }
  const r = a.collider.r, half = Math.max(0, (a.length || 0) * 0.32), fx = Math.sin(a.heading), fz = Math.cos(a.heading), h = a.height || 1;
  const o = a._move || (a._move = { self: a.bodyThing, step: Math.min(0.35, h * 0.25) });
  _fc.set(p.x + fx * half, p.y, p.z + fz * half); const x0 = _fc.x, z0 = _fc.z;
  const res = W.move(_fc, dx, dz, r, h, o); const mx = _fc.x - x0, mz = _fc.z - z0;
  p.x += mx; p.z += mz;
  if (half > 0) { _bc.set(p.x - fx * half, p.y, p.z - fz * half); const bx = _bc.x, bz = _bc.z; W.resolveCircle(_bc, r, h, o); p.x += _bc.x - bx; p.z += _bc.z - bz; }
  const want = Math.hypot(dx, dz);
  if (res.hit && want > 1e-6) a.speed *= Math.max(0, Math.min(1, (mx * dx + mz * dz) / (want * want)));
}
function attachWorld(a, opts) {
  const W = opts.world; if (!W || !W.add || !a || !a.collider) return a;
  a.world = W;
  const body = a.bodyThing = { start: V(), end: V(), radius: a.collider.r, get active() { return !a.dead; } };
  const sync = () => { const c = a.collider, y = a.object.position.y + Math.max(c.r, (a.height || 1) * 0.5); body.start.set(c.a.x, y, c.a.z); body.end.set(c.b.x, y, c.b.z); };
  const handle = W.add(body, { body: true, tag: 'animal' });
  const update = a.update; a.update = function (...args) { const r = update.apply(this, args); sync(); return r; };
  const dispose = a.dispose; a.dispose = function (...args) { W.remove(handle); return dispose && dispose.apply(this, args); };
  const c = a.collider; if (c.a.lengthSq() === 0 && c.b.lengthSq() === 0) { c.a.copy(a.object.position); c.b.copy(a.object.position); }
  sync();
  return a;
}
function createOther(S, opts) { const f = OTHER_CREATE[S.plan]; if (!f) throw new Error('animals.js: no body for ' + S.species); return f(S, opts); }
const OTHER_CREATE = {};

// ---- hero birds: one skinned body (SDF) + real feathers (primaries, secondaries, tail fan) on wing and tail bones --------------------------------------
// bind pose: standing, wings spread flat along +-X. Folding, flapping and gliding are bone rotations.
const BIRDS = {
  seagull: { L: 0.3, R: 0.075, legH: 0.1, neck: 0.07, headR: 0.034, beak: { len: 0.055, d: 0.014, hook: 0.25, c: '#e8c22c', spot: '#c8281c' }, span: 1.3, chord: 0.17, prim: 10, sec: 13, tail: 0.11, tailW: 0.11,
    col: { body: '#f4f4f2', back: '#9aa6b0', wing: '#9aa6b0', tip: '#141414', head: '#f6f6f4' }, iris: '#e8dc8a', feet: '#e8a890', flap: 2.6, cruise: 9, glide: 0.65, swims: true, walks: true, flee: 6 },
  eagle: { L: 0.5, R: 0.13, legH: 0.16, neck: 0.1, headR: 0.055, beak: { len: 0.075, d: 0.032, hook: 1, c: '#e8b830' }, span: 2.0, chord: 0.3, prim: 10, sec: 14, tail: 0.25, tailW: 0.17, fingers: true,
    col: { body: '#3a2818', back: '#33241a', wing: '#2e2016', tip: '#1e160f', head: '#f2efe8', tailC: '#f2efe8' }, iris: '#f0d040', feet: '#e8c040', flap: 1.8, cruise: 12, glide: 0.88, walks: false, flee: 25, talons: true },
  duck: { L: 0.3, R: 0.09, legH: 0.06, neck: 0.08, headR: 0.034, beak: { len: 0.055, d: 0.016, flat: 1.7, hook: 0, c: '#d8c040' }, span: 0.85, chord: 0.14, prim: 10, sec: 12, tail: 0.07, tailW: 0.1,
    col: { body: '#a8a49c', breast: '#6a3a24', head: '#1e5a3a', back: '#5e5044', wing: '#7a6e60', tip: '#4a4036', ring: '#f4f4f0', speculum: '#2a44a0' }, iris: '#2a1a10', feet: '#e88a30', flap: 6, cruise: 14, glide: 0.1, swims: true, walks: true, flee: 7 },
  swan: { L: 0.6, R: 0.17, legH: 0.12, neck: 0.55, neckN: 5, headR: 0.05, beak: { len: 0.1, d: 0.026, flat: 1.3, hook: 0, c: '#e8702c', knob: true }, span: 2.2, chord: 0.32, prim: 10, sec: 16, tail: 0.14, tailW: 0.18,
    col: { body: '#f6f6f2', head: '#f6f6f2', back: '#f2f2ee', wing: '#f2f2ee', tip: '#ebebe6' }, iris: '#1e1410', feet: '#1e1c1a', flap: 2.2, cruise: 16, glide: 0.2, swims: true, walks: true, flee: 5 },
  chicken: { L: 0.26, R: 0.1, legH: 0.13, neck: 0.1, headR: 0.034, beak: { len: 0.028, d: 0.014, hook: 0.3, c: '#e0b850' }, span: 0.55, chord: 0.12, prim: 9, sec: 10, tail: 0.18, tailW: 0.12, tailUp: 1.1, comb: true,
    col: { body: '#a8501e', breast: '#6a2a12', head: '#c86a28', back: '#8a3a16', wing: '#6a2a12', tip: '#1e1410', tailC: '#1a2a24' }, iris: '#e08a20', feet: '#e8c050', flap: 9, cruise: 4, glide: 0, walks: true, flier: false, flee: 3, peck: true },
};
OTHER.seagull = { plan: 'bird', ...BIRDS.seagull }; OTHER.gull = OTHER.seagull; OTHER.eagle = { plan: 'bird', ...BIRDS.eagle }; OTHER.duck = { plan: 'bird', ...BIRDS.duck }; OTHER.swan = { plan: 'bird', ...BIRDS.swan }; OTHER.chicken = { plan: 'bird', ...BIRDS.chicken };
for (const k of ['seagull', 'eagle', 'duck', 'swan', 'chicken']) { const o = OTHER[k]; o.coatFn = (S, J) => birdCoat(S, J); o.shells = false; o.H = o.legH + o.R * 2 + o.neck * 0.6; o.coat = { base: o.col.body }; o.gaits = { walk: 0.5, trot: 1.0, canter: 1.6, gallop: 2.2 }; o.head = { style: 'bird', len: o.headR * 2 }; o.mass = o.L * 10; o.diet = 'omni'; }

function featherGeo(len, w, color, tip, n = 6, curve = 0.08, spots = 0) {   // a two-sided feather blade along +Y, vane toward +X, shaft at x = 0
  const pos = [], col = [], idx = [], c = new THREE.Color(), cs = C3(color), ct = C3(tip || color);
  for (let side = 0; side < 2; side++) for (let i = 0; i <= n; i++) {
    const t = i / n, half = w * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95)) * (1 - t * 0.35), y = t * len, zc = Math.sin(t * Math.PI) * curve * len, off = side ? -0.0006 : 0.0006;
    for (const x of [-half * 0.32, 0, half]) { pos.push(x, y, zc + off - Math.abs(x) * 0.08); c.copy(cs).lerp(ct, sstep(0.55, 0.85, t)); if (spots && t > 0.8 && t < 0.92 && x > 0) c.set('#f4f4f0'); if (x === 0) c.multiplyScalar(0.8); col.push(c.r, c.g, c.b); }
  }
  const row = 3, base1 = (n + 1) * row;
  for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const a = i * row + k, b = a + row; idx.push(a, a + 1, b, a + 1, b + 1, b); const a2 = base1 + a, b2 = base1 + b; idx.push(a2, b2, a2 + 1, a2 + 1, b2, b2 + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal; for (let i = 0; i < N.count; i++) { const up = i >= base1 ? -1 : 1; if (N.getZ(i) * up < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i)); }
  return g;
}
OTHER_PLANS.bird = (S, ctx) => {
  const { bone, bi, props, L } = ctx, R = S.R, Lb = S.L, y0 = S.legH + R * 0.9, C = S.col;
  const J = { H: S.H, fz: Lb * 0.3, hz: -Lb * 0.3, zM: 0, zH: -Lb * 0.3 };
  bone('hips', null, V(0, y0, -Lb * 0.12)); bone('chest', 'hips', V(0, y0 + R * 0.15, Lb * 0.22));
  const nN = S.neckN || 3, nb = V(0, y0 + R * 0.6, Lb * 0.38), nt = nb.clone().add(V(0, S.neck * 0.95, S.neck * 0.3));
  const neckPts = [nb]; for (let i = 1; i <= nN; i++) { const t = i / nN; neckPts.push(V(0, nb.y + (nt.y - nb.y) * t, nb.z + (nt.z - nb.z) * t + Math.sin(t * Math.PI) * S.neck * (nN > 3 ? 0.25 : 0.05))); }
  for (let i = 0; i < nN; i++) bone('neck' + (i + 1), i ? 'neck' + i : 'chest', neckPts[i]);
  const hc = neckPts[nN].clone().add(V(0, S.headR * 0.4, S.headR * 0.3)); bone('head', 'neck' + nN, neckPts[nN]);
  const bw = chainW([V(0, y0, -Lb * 0.55), V(0, y0, -Lb * 0.12), V(0, y0 + R * 0.15, Lb * 0.22), nb], [bi.hips, bi.hips, bi.chest], -1, bi.neck1, R * 0.4);
  const B = o => ({ w: bw, k: R * 0.5, zone: 'body', noise: [R * 0.01, 30 / R], fd: V(0, 0, -1), fl: 0.3, l: 'fur', ...o });
  ell(V(0, y0, 0), V(R * 0.95, R * 0.92, Lb * 0.5), qE(-0.1, 0, 0), B({}));
  ell(V(0, y0 + R * 0.05, Lb * 0.18), V(R * 0.9, R * 0.95, Lb * 0.32), null, B({ zone: 'breast' }));
  ell(V(0, y0 + R * 0.1, -Lb * 0.42), V(R * 0.5, R * 0.42, Lb * 0.25), qE(-0.25, 0, 0), B({ zone: 'tail' }));
  const nw = chainW(neckPts, Array.from({ length: nN }, (_, i) => bi['neck' + (i + 1)]), bi.chest, bi.head, S.neck * 0.15);
  for (let i = 0; i < nN; i++) cone(neckPts[i], neckPts[i + 1], lerp(R * 0.62, S.headR * 0.75, i / nN), lerp(R * 0.62, S.headR * 0.75, (i + 1) / nN), { w: nw, k: R * 0.3, zone: 'neck', fd: V(0, -1, 0), fl: 0.3 });
  // head + beak
  const hb = bi.head, Hd = o => ({ w: hb, k: S.headR * 0.3, zone: 'head', fd: V(0, 0, -1), fl: 0.2, ...o });
  ell(hc, V(S.headR * 0.85, S.headR * 0.92, S.headR * 1.1), null, Hd());
  const bk = S.beak, b0 = hc.clone().add(V(0, -S.headR * 0.15, S.headR * 0.85)), b1 = b0.clone().add(V(0, -bk.len * 0.12 - bk.hook * bk.len * 0.25, bk.len));
  bone('jaw', 'head', b0.clone().add(V(0, -bk.d * 0.4, -bk.len * 0.1)));
  const bfl = bk.flat || 1;
  ell(b0.clone().lerp(b1, 0.45), V(bk.d * 0.5 * bfl, bk.d * 0.42, bk.len * 0.55), qE(0.12 + bk.hook * 0.12, 0, 0), Hd({ l: 'beak', zone: 'beak', k: S.headR * 0.12, fl: 0 }));
  if (bk.hook) cone(b0.clone().lerp(b1, 0.75), b1.clone().add(V(0, -bk.d * 0.5 * bk.hook, 0)), bk.d * 0.3, bk.d * 0.08, Hd({ l: 'beak', zone: 'beak', k: bk.d * 0.15, fl: 0 }));
  ell(b0.clone().lerp(b1, 0.5).add(V(0, -bk.d * 0.42, -bk.len * 0.05)), V(bk.d * 0.42 * bfl, bk.d * 0.25, bk.len * 0.45), qE(0.05, 0, 0), { w: bi.jaw, k: bk.d * 0.15, l: 'beak', zone: 'beak', fl: 0 });
  ell(b0.clone().lerp(b1, 0.55).add(V(0, -bk.d * 0.15, 0)), V(bk.d * 0.6 * bfl, bk.d * 0.03, bk.len * 0.48), null, { sub: true, k: bk.d * 0.05, l: 'lip', zone: 'beak' });
  for (const s of [1, -1]) ell(b0.clone().lerp(b1, 0.22).add(V(s * bk.d * 0.3 * bfl, bk.d * 0.12, 0)), V(bk.d * 0.08, bk.d * 0.05, bk.len * 0.08), null, { sub: true, k: bk.d * 0.04, l: 'nostril', zone: 'beak' });
  if (bk.knob) ell(b0.clone().add(V(0, bk.d * 0.35, 0)), V(bk.d * 0.4, bk.d * 0.45, bk.len * 0.18), null, Hd({ l: 'tuft', zone: 'beak', fl: 0 }));
  if (S.comb) { for (let i = 0; i < 5; i++) ell(hc.clone().add(V(0, S.headR * (0.9 + Math.sin(i / 4 * Math.PI) * 0.35), S.headR * (0.6 - i * 0.32))), V(S.headR * 0.12, S.headR * 0.35, S.headR * 0.2), null, Hd({ l: 'comb', zone: 'comb', fl: 0, k: S.headR * 0.15 }));
    for (const s of [1, -1]) ell(b0.clone().add(V(s * S.headR * 0.18, -S.headR * 0.6, -S.headR * 0.1)), V(S.headR * 0.12, S.headR * 0.32, S.headR * 0.2), null, { w: bi.jaw, k: S.headR * 0.15, l: 'comb', zone: 'comb', fl: 0 }); }
  for (const s of [1, -1]) { const X = s > 0 ? 'L' : 'R', ec = hc.clone().add(V(s * S.headR * 0.7, S.headR * 0.18, S.headR * 0.32)), dir = V(s * 0.85, 0.05, 0.5).normalize();
    ell(ec.clone().addScaledVector(dir, S.headR * 0.12), V(S.headR * 0.3, S.headR * 0.3, S.headR * 0.3), null, { sub: true, k: S.headR * 0.05, l: 'lid', zone: 'head' });
    const eid = bone('eye' + X, 'head', ec); props.push(eyeProp(ec.clone().addScaledVector(dir, -S.headR * 0.05), S.headR * 0.27, dir, S.iris, PUPIL.bird, eid)); J['eye' + X] = { c: ec, dir }; }
  // legs (tibia feathered, tarsus scaly, toes)
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R', hp = V(s * R * 0.45, y0 - R * 0.1, -Lb * 0.05), kn = V(s * R * 0.5, y0 - R * 0.55, Lb * 0.06), an = V(s * R * 0.42, S.legH * 0.55, -Lb * 0.02), ft = V(s * R * 0.4, S.legH * 0.06, Lb * 0.0);
    bone('thigh' + X, 'hips', hp); bone('shin' + X, 'thigh' + X, kn); bone('foot' + X, 'shin' + X, an); bone('toe' + X, 'foot' + X, ft);
    const lw = chainW([hp, kn, an, ft, ft.clone().add(V(0, 0, 0.05))], [bi['thigh' + X], bi['shin' + X], bi['foot' + X], bi['toe' + X]], bi.hips, -1, R * 0.08);
    cone(kn, an, R * 0.2, R * 0.1, { w: lw, k: R * 0.12, zone: 'leg', fl: 0.2 });
    cone(an, ft, R * 0.07, R * 0.065, { w: lw, k: R * 0.04, zone: 'foot', l: 'feet', fl: 0 });
    for (const a of [-0.5, 0, 0.5, Math.PI]) { const tl = a === Math.PI ? R * 0.35 : R * (S.swims && S.L < 0.5 ? 0.75 : 0.6), d = V(Math.sin(a), 0, Math.cos(a));
      cone(ft, ft.clone().addScaledVector(d, tl).add(V(0, -S.legH * 0.04, 0)), R * 0.05, R * 0.03, { w: bi['toe' + X], k: R * 0.03, zone: 'foot', l: 'feet', fl: 0 });
      if (S.talons) props.push(clawProp(ft.clone().addScaledVector(d, tl), R * 0.28, '#1a1612', bi['toe' + X])); }
    if (S.swims && S.L < 1) ell(ft.clone().add(V(0, -S.legH * 0.03, R * 0.35)), V(R * 0.4, R * 0.02, R * 0.32), null, { w: bi['toe' + X], k: R * 0.02, l: 'feet', zone: 'foot', fl: 0 });
  }
  // wings: arm bones spread along X; covert mass in SDF, flight feathers as props
  const half = S.span / 2, sh = V(R * 0.62, y0 + R * 0.55, Lb * 0.18);
  for (const s of [1, -1]) {
    const X = s > 0 ? 'L' : 'R', p0 = V(s * sh.x, sh.y, sh.z), p1 = V(s * (sh.x + half * 0.26), sh.y, sh.z - 0.01), p2 = V(s * (sh.x + half * 0.52), sh.y, sh.z + 0.01), p3 = V(s * (half), sh.y, sh.z - 0.02);
    bone('wingA' + X, 'chest', p0); bone('wingB' + X, 'wingA' + X, p1); bone('wingC' + X, 'wingB' + X, p2);
    const ww = chainW([p0, p1, p2, p3], [bi['wingA' + X], bi['wingB' + X], bi['wingC' + X]], bi.chest, -1, half * 0.04);
    const ch = S.chord;
    ell(p0.clone().lerp(p1, 0.5).add(V(0, 0, -ch * 0.2)), V(half * 0.15, R * 0.12, ch * 0.42), null, { w: ww, k: R * 0.25, zone: 'wing', fd: V(s, 0, -1), fl: 0.2 });
    ell(p1.clone().lerp(p2, 0.5).add(V(0, 0, -ch * 0.18)), V(half * 0.15, R * 0.08, ch * 0.32), null, { w: ww, k: R * 0.2, zone: 'wing', fd: V(s, 0, -1), fl: 0.2 });
    ell(p2.clone().lerp(p3, 0.25).add(V(0, 0, -ch * 0.05)), V(half * 0.1, R * 0.06, ch * 0.16), null, { w: ww, k: R * 0.1, zone: 'wing', fd: V(s, 0, -1), fl: 0.2 });
    // secondaries along the forearm, primaries fanned from the hand
    const wc = C3(C.wing), tc = C3(C.tip);
    for (let i = 0; i < S.sec; i++) {
      const t = i / (S.sec - 1), root = p1.clone().lerp(p2, t).add(V(0, -0.002, -ch * 0.05)), fl = ch * (0.95 - t * 0.1), g = featherGeo(fl, fl * 0.2, C.speculum && t > 0.3 && t < 0.8 ? C.speculum : wc, S.species === 'seagull' ? '#f4f4f2' : wc.clone().multiplyScalar(0.8), 5, 0.04);
      g.rotateX(-Math.PI / 2); g.rotateY(s * (0.08 - t * 0.12) + (s < 0 ? Math.PI : 0)); if (s < 0) g.rotateZ(Math.PI); g.translate(root.x, root.y - i * 0.0004, root.z);
      props.push({ geo: g, skin: (x, y, z, add) => { add(bi['wingB' + X], 1 - t * 0.3); add(bi['wingC' + X], t * 0.3); }, mat: [0.6, 0.4, 0, 0], lod: 1 });
    }
    for (let i = 0; i < S.prim; i++) {
      const t = i / (S.prim - 1), root = p2.clone().lerp(p3, t * 0.55).add(V(0, -0.001, -ch * 0.04)), fl = ch * (1.0 + t * 0.55) * (S.fingers ? 1.1 : 1), ang = lerp(-0.15, S.fingers ? 1.05 : 0.95, t);
      const g = featherGeo(fl, fl * (S.fingers ? 0.11 : 0.15), wc, tc, 6, 0.06, S.species === 'seagull' && i > S.prim - 4 ? 1 : 0);
      g.rotateX(-Math.PI / 2); g.rotateY(s * -ang + (s < 0 ? Math.PI : 0)); if (s < 0) g.rotateZ(Math.PI); g.translate(root.x, root.y - i * 0.0005, root.z);
      props.push({ geo: g, bone: bi['wingC' + X], mat: [0.55, 0.4, 0, 0], lod: 1 });
    }
  }
  // tail fan
  bone('tail1', 'hips', V(0, y0 + R * 0.2, -Lb * 0.5));
  const tcol = C.tailC || C.back, tl = S.tail;
  for (let i = 0; i < 10; i++) {
    const t = i / 9 - 0.5, g = featherGeo(tl * (1 - Math.abs(t) * 0.12), S.tailW * 0.2, tcol, C.tailC || C.tip, 5, 0.03);
    g.rotateX(Math.PI / 2 + (S.tailUp ? -S.tailUp : 0)); g.rotateY(t * 0.9); g.translate(t * S.tailW * 0.3, y0 + R * 0.25 - i * 0.0003, -Lb * 0.48);
    props.push({ geo: g, bone: bi.tail1, mat: [0.6, 0.4, 0, 0], lod: 1 });
  }
  return { J, head: { poll: neckPts[nN], f: V(0, 0, 1), u: V(0, 1, 0), HL: S.headR * 2, hp: (F, U) => hc.clone().add(V(0, U * S.headR * 2, F * S.headR * 2)) } };
};
function birdCoat(S, J) {
  const C = S.col, c = k => (C[k] ? C3(C[k]) : null), body = c('body'), back = c('back'), head = c('head'), breast = c('breast'), wing = c('wing'), ring = c('ring'), tailC = c('tailC');
  return (x, y, z, nx, ny, nz, Z, out) => {
    out.copy(body).multiplyScalar(1 + 0.05 * fbm(x * 60, y * 60, z * 60));
    if (back) out.lerp(back, sstep(0.2, 0.7, ny) * clamp(Z('body') + Z('tail'), 0, 1) * 0.9);
    if (breast) out.lerp(breast, Z('breast') * sstep(0.3, -0.1, ny) * sstep(-0.3, 0.4, nz));
    if (wing) out.lerp(wing, Z('wing'));
    if (head) out.lerp(head, clamp(Z('head') + Z('neck') * (S.species === 'duck' ? 0.75 : S.species === 'eagle' ? 1 : 0.5), 0, 1));
    if (ring) out.lerp(ring, Z('neck') * (1 - sstep(0.012, 0.02, Math.abs(y - (J.ringY || 0)))));
    if (tailC) out.lerp(tailC, Z('tail') * 0.8);
    return out;
  };
}

// bird runtime: perch / walk / swim / take off / fly (flap + glide, banking) / land
function createBirdRig(plan, S, mesh, bones) {
  const bi = plan.bi, P0 = plan.bones.map(b => b.p), LQ = plan.bones.map(() => new THREE.Quaternion());
  const st = { time: Math.random() * 10, flap: 0, fold: 1, legTuck: 0, headYaw: 0, headT: 0, headTY: 0, peck: 0, preen: 0, bob: 0, walkPh: 0, blinkT: 2, blink: 0, swim: 0 };
  const set = (n, x, y, z) => { const i = bi[n]; if (i !== undefined) LQ[i].setFromEuler(_e1.set(x, y, z)); };
  function update(dt, o) {
    st.time += dt; const t = st.time;
    st.fold = damp(st.fold, o.flying ? 0 : 1, o.flying ? 7 : 4, dt); st.legTuck = damp(st.legTuck, o.flying ? 1 : 0, 3, dt); st.swim = damp(st.swim, o.swimming ? 1 : 0, 3, dt);
    const flapW = o.flying ? o.flapW ?? 1 : 0; st.flap += dt * S.flap * TAU * (0.6 + 0.4 * flapW) * (o.flying ? 1 : 0);
    const fa = Math.sin(st.flap) * flapW, fold = st.fold;
    // body pitch / roll from flight
    set('hips', -(o.pitch || 0) - st.swim * 0.05, 0, o.roll || 0);
    bones[0].position.set(P0[0].x, P0[0].y - st.swim * (S.legH + S.R * 0.6) + (o.flying ? 0 : 0) + st.bob, P0[0].z);
    set('chest', -fa * 0.05, 0, 0);
    // wings: fold = 1 tucked against the body, 0 spread; flap rotates the arm about the body axis
    for (const [X, s] of [['L', 1], ['R', -1]]) {
      const spreadUp = (fa * 0.7 + (o.flying ? 0.08 : 0) + (o.landing ? 0.5 * Math.sin(t * 14) : 0)) * (1 - fold), stretch = o.stretch || 0;
      set('wingA' + X, 0, s * lerp(0, 1.25, fold) * (1 - stretch), s * lerp(spreadUp, -0.35, fold) * (1 - stretch) + s * stretch * 0.9);
      set('wingB' + X, 0, s * lerp(-fa * 0.12, -2.6, fold) * (1 - stretch * 0.8), s * (-Math.max(0, -fa) * 0.25 * (1 - fold)) + s * fold * 0.15);
      set('wingC' + X, 0, s * lerp(-fa * 0.25 + (o.flying ? 0 : 0), 2.5, fold) * (1 - stretch * 0.8), s * (-fa * 0.3 * (1 - fold)));
    }
    // legs: stand / walk (alternate steps) / tuck back in flight / paddle when swimming
    st.walkPh += dt * (o.speed || 0) / Math.max(0.05, S.legH * 0.9) * (o.flying ? 0 : 1);
    for (const [X, s] of [['L', 1], ['R', -1]]) {
      const ph = st.walkPh * Math.PI + (s > 0 ? 0 : Math.PI), w = clamp((o.speed || 0) * 4, 0, 1) * (1 - st.legTuck), paddle = st.swim * Math.sin(t * 5 + (s > 0 ? 0 : Math.PI)) * clamp((o.speed || 0.2) * 3, 0.2, 1);
      set('thigh' + X, 0.3 * w * Math.sin(ph) + st.legTuck * 0.9 + paddle * 0.4, 0, 0);
      set('shin' + X, -st.legTuck * 1.6 + Math.max(0, Math.cos(ph)) * 0.6 * w - paddle * 0.3, 0, 0);
      set('foot' + X, st.legTuck * 1.2 + Math.max(0, Math.cos(ph)) * -0.5 * w + paddle * 0.5, 0, 0);
      set('toe' + X, st.legTuck * 1.2 + paddle * 0.4, 0, 0);
    }
    st.bob = (o.speed && !o.flying && !o.swimming ? Math.abs(Math.sin(st.walkPh * Math.PI)) * S.legH * 0.05 : 0);
    // head: jerky look-around (birds saccade the whole head), look at target, peck / dabble, chicken head-bob while walking
    st.headT -= dt; if (st.headT < 0) { st.headT = 0.4 + Math.random() * 1.6; st.headTY = (Math.random() - 0.5) * 2.0; }
    let ty = st.headTY, tp = 0;
    if (o.look) { _v1.copy(o.look); mesh.worldToLocal(_v1); _v1.sub(P0[bi.head]); ty = clamp(Math.atan2(_v1.x, _v1.z), -1.6, 1.6); tp = clamp(Math.atan2(_v1.y, Math.hypot(_v1.x, _v1.z)), -0.6, 0.6); }
    if (o.flying) { ty = (o.roll || 0) * -0.5; tp = 0; }
    st.headYaw = damp(st.headYaw, ty, o.flying ? 4 : 22, dt);
    const peck = o.peck ? Math.max(0, Math.sin(t * 6)) : 0, dabble = o.dabble || 0, preen = o.preen || 0;
    const nN = S.neckN || 3;
    for (let i = 1; i <= nN; i++) set('neck' + i, (peck * 1.1 + dabble * 0.9) / nN * 1.6 - (o.flying ? 0.5 / nN : 0) + preen * 0.5 / nN, st.headYaw / (nN + 1) + preen * 0.9 / nN, preen * 0.2);
    set('head', peck * 0.6 - tp + dabble * 0.6, st.headYaw / (nN + 1), 0);
    set('jaw', (o.call ? Math.max(0, Math.sin(t * 8)) * 0.5 : 0) + (o.peck ? peck * 0.2 : 0), 0, 0);
    set('tail1', (o.flying ? -0.1 : 0.1) + dabble * -0.6 + (o.tailFlick ? Math.sin(t * 20) * 0.1 : 0), 0, o.roll ? o.roll * 0.3 : 0);
    st.blinkT -= dt; if (st.blinkT < 0) { st.blink = 1; st.blinkT = 1.5 + Math.random() * 4; } st.blink = Math.max(0, st.blink - dt * 8);
    for (const X of ['L', 'R']) { const i = bi['eye' + X]; if (i !== undefined) bones[i].scale.set(1, 1 - 0.85 * (st.blink > 0.5 ? 1 : 0), 1); }
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(LQ[i]);
  }
  return { update, st };
}

// ---- shared body for the non-quadruped plans (birds, swimmers, snakes) ------------------------------------------------------------------------------
function makeBody(S, opts) {
  const C = speciesEntry(S); C.users++;
  const plan = C.plan, detail = opts.detail || 'auto', fixed = detail === 'high' ? 0 : detail === 'medium' ? 1 : detail === 'low' ? 2 : -1;
  let lod = fixed >= 0 ? fixed : 1;
  const object = new THREE.Group(); object.name = 'animal-' + S.species;
  const bones = plan.bones.map(b => { const B = new THREE.Bone(); B.name = b.name; return B; });
  plan.bones.forEach((b, i) => { const B = bones[i]; if (b.parent) { const pi = plan.bi[b.parent]; bones[pi].add(B); B.position.copy(b.p).sub(plan.bones[pi].p); } else B.position.copy(b.p); });
  const mesh = new THREE.SkinnedMesh(geoFor(C, lod), C.mat); mesh.add(bones[0]); mesh.scale.setScalar(S.scale);
  const shadows = opts.shadows !== false; mesh.castShadow = shadows; mesh.receiveShadow = shadows; object.add(mesh); mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones); mesh.bind(skeleton);
  const e = plan.ext; mesh.boundingSphere = new THREE.Sphere(plan.min.clone().add(plan.max).multiplyScalar(0.5), Math.max(e.x, e.y, e.z) * 0.8);
  const named = {}; bones.forEach(b => (named[b.name] = b));
  if (opts.position) object.position.fromArray(Array.isArray(opts.position) ? (opts.position.length === 2 ? [opts.position[0], 0, opts.position[1]] : opts.position) : [opts.position.x, opts.position.y ?? 0, opts.position.z]); // [x, z]: on the ground there
  object.rotation.y = opts.heading ?? 0;
  if (opts.scene) opts.scene.add(object);
  const size = Math.max(e.x, e.y, e.z) * S.scale;
  const lodUpdate = cam => {
    const rel = cam ? cam.position.distanceTo(object.position) / size : 0;
    if (fixed < 0) { const want = rel < 6 ? 0 : rel < 25 ? 1 : 2; if (want !== lod) { lod = want; mesh.geometry = geoFor(C, lod); } }
    mesh.castShadow = shadows && rel < 50; return rel;
  };
  const dispose = () => { object.removeFromParent(); skeleton.dispose(); if (--C.users <= 0) { C.geos.forEach(g => g && g.dispose()); C.mat.dispose(); CACHE.delete(C.key); } };
  return { C, plan, object, mesh, skeleton, bones, named, lodUpdate, dispose, size };
}

OTHER_CREATE.bird = (S, opts) => {
  const body = makeBody(S, opts), { object, mesh, bones, named, plan } = body;
  const rig = createBirdRig(plan, S, mesh, bones), R = mulberry((opts.seed ?? 1) * 3.3 + 1);
  const heightAt = opts.heightAt || (() => 0), water = opts.waterLevel ?? null;
  const home = opts.home ? opts.home.clone() : object.position.clone(), perches = (opts.perches || []).map(p => (p.isVector3 ? p.clone() : V(p[0], p[1], p[2])));
  const flier = S.flier !== false;
  const a = { object, mesh, bones: named, species: S.species, spec: S, height: S.H * S.scale, radius: S.R * 1.5 * S.scale, speed: 0, velocity: V(), heading: object.rotation.y, mode: 'perch',
    collider: { a: V(), b: V(), r: S.R * S.scale, y0: 0, y1: S.H }, head: () => named.head, rig, dead: false };
  let vel = V(), pitch = 0, roll = 0, t = 0, modeT = 0, target = null, perchAt = null, groundY = 0, flapW = 1, landing = false, action = {}, actionT = 0, lookP = null;
  const startMode = opts.flying ? 'fly' : (water !== null && heightAt(object.position.x, object.position.z) < water - 0.05 && S.swims) ? 'swim' : 'perch';
  const surfaceY = (x, z) => { const g = heightAt(x, z); return water !== null && g < water ? (S.swims ? water : g) : g; };
  if (opts.perch) { perchAt = opts.perch.isVector3 ? opts.perch.clone() : V(...opts.perch); object.position.copy(perchAt); }
  else object.position.y = surfaceY(object.position.x, object.position.z);
  const setMode = m => { a.mode = m; modeT = 0; landing = false; if (m === 'fly') { const sp = S.cruise; vel.set(Math.sin(a.heading) * sp * 0.5, sp * 0.35, Math.cos(a.heading) * sp * 0.5); target = null; } };
  setMode(startMode); if (startMode === 'fly') object.position.y = Math.max(object.position.y, surfaceY(object.position.x, object.position.z) + (opts.altitude ?? 18));
  const flyR = opts.flyRadius ?? (S.species === 'eagle' ? 60 : 35), alt = opts.altitude ?? (S.species === 'eagle' ? 40 : 15), orbit = opts.orbit ?? (opts.flying && !perches.length), orbitDir = (opts.seed ?? 1) % 2 ? 1 : -1;
  a.takeOff = () => { if (flier) setMode('fly'); return a; };
  a.land = p => { perchAt = p ? (p.isVector3 ? p.clone() : V(...p)) : null; if (a.mode === 'fly') { a.mode = 'land'; modeT = 0; } return a; };
  a.look = p => { lookP = p || null; return a; };
  a.play = (k, s = 2) => { action = { [k]: 1 }; actionT = s; return a; };   // 'preen' | 'stretch' | 'call' | 'peck' | 'dabble'
  const _f = V();
  a.update = (dt, ctx = {}) => {
    ctx = ctxOf(ctx, a);
    if (dt <= 0) return; dt = Math.min(dt, 0.1); t += dt; modeT += dt;
    const cam = ctx.camera, player = P2(ctx.player) || (cam ? cam.position : null); body.lodUpdate(cam);
    const p = object.position, dp = player ? Math.hypot(player.x - p.x, player.z - p.z) : 1e9;
    const flee = (opts.fleeRadius ?? S.flee) * (ctx.fleeScale ?? 1);
    if (actionT > 0) actionT -= dt; else action = {};
    let o = { flying: false, speed: 0, look: lookP || (dp < 12 ? player : null) };
    if (a.mode === 'perch' || a.mode === 'walk') {
      if (dp < flee && flier && !opts.tame) setMode('fly');
      else if (dp < flee && !flier) { a.mode = 'walk'; target = V(p.x + (p.x - player.x) * 2, 0, p.z + (p.z - player.z) * 2); }
      else if (modeT > 4 + R() * 8 && !perchAt) { if (S.walks && R() < 0.6) { a.mode = 'walk'; modeT = 0; target = V(p.x + (R() - 0.5) * 4, 0, p.z + (R() - 0.5) * 4); } else if (flier && R() < 0.25 && !opts.stay) setMode('fly'); else modeT = 0; }
      if (a.mode === 'walk' && target) {
        const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz), sp = dp < flee ? S.gaits.trot : S.gaits.walk * 0.6;
        if (d < 0.1) { a.mode = 'perch'; modeT = 0; } else { let dh = Math.atan2(dx, dz) - a.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); a.heading += clamp(dh * 6, -5, 5) * dt; a.speed = damp(a.speed, sp, 6, dt); }
      } else a.speed = damp(a.speed, 0, 8, dt);
      stepAnimal(a, p, Math.sin(a.heading) * a.speed * dt, Math.cos(a.heading) * a.speed * dt);
      if (perchAt) p.copy(perchAt); else p.y = surfaceY(p.x, p.z);
      o.speed = a.speed; o.peck = (S.peck || S.species === 'seagull') && a.mode === 'perch' && Math.sin(t * 0.4) > 0.6 || action.peck; o.preen = action.preen || (a.mode === 'perch' && Math.sin(t * 0.13 + 2) > 0.92 ? 1 : 0);
      o.stretch = action.stretch || 0; o.call = action.call; o.tailFlick = Math.sin(t * 0.7) > 0.95;
      if (water !== null && heightAt(p.x, p.z) < water - 0.05 && S.swims && !perchAt) { a.mode = 'swim'; modeT = 0; }
      pitch = damp(pitch, 0, 6, dt); roll = damp(roll, 0, 6, dt);
    } else if (a.mode === 'swim') {
      if (dp < flee * 0.7 && flier && S.species !== 'swan' && !opts.tame) setMode('fly');
      if (!target || modeT > 8) { modeT = 0; const away = dp < flee * 1.5 && player ? Math.atan2(p.x - player.x, p.z - player.z) : R() * TAU; target = V(p.x + Math.sin(away) * 6, 0, p.z + Math.cos(away) * 6); if (heightAt(target.x, target.z) > water - 0.1) target.set(home.x + (R() - 0.5) * 8, 0, home.z + (R() - 0.5) * 8); }
      const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz); let dh = Math.atan2(dx, dz) - a.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      a.heading += clamp(dh * 1.5, -1.2, 1.2) * dt; a.speed = damp(a.speed, d > 0.4 ? (dp < flee ? 0.9 : 0.35) * Math.sqrt(S.L / 0.3) : 0, 2, dt);
      const nx = p.x + Math.sin(a.heading) * a.speed * dt, nz = p.z + Math.cos(a.heading) * a.speed * dt; if (heightAt(nx, nz) < water - 0.08) { p.x = nx; p.z = nz; } else target = null;
      p.y = water + Math.sin(t * 1.3) * 0.005; o.swimming = true; o.speed = a.speed; o.dabble = S.species === 'duck' && Math.sin(t * 0.3 + 1) > 0.85 ? 1 : action.dabble || 0;
      pitch = damp(pitch, 0, 4, dt); roll = damp(roll, Math.sin(t * 1.1) * 0.03, 4, dt);
    } else {  // fly / land
      const sp = S.cruise, g = surfaceY(p.x, p.z);
      if (a.mode === 'fly') {
        if (orbit) { const ang = Math.atan2(p.z - home.z, p.x - home.x) + orbitDir * 0.45, rr = flyR * (0.85 + 0.15 * Math.sin(t * 0.1 + orbitDir));
          target = V(home.x + Math.cos(ang) * rr, 0, home.z + Math.sin(ang) * rr); target.y = Math.max(surfaceY(target.x, target.z), water ?? -1e9) + alt * (0.8 + 0.25 * Math.sin(t * 0.07 + (opts.seed || 0))); }
        else if (!target || p.distanceTo(target) < 4 || modeT > 25) { const ang = R() * TAU, r = flyR * (0.4 + R() * 0.6); target = V(home.x + Math.cos(ang) * r, 0, home.z + Math.sin(ang) * r); target.y = surfaceY(target.x, target.z) + alt * (0.6 + R() * 0.6); if (modeT > 25 && (perches.length || !opts.flying)) { a.mode = 'land'; modeT = 0; perchAt = perches.length ? perches[Math.floor(R() * perches.length)] : null; } }
      }
      let goal = target;
      if (a.mode === 'land') { goal = perchAt || V(p.x + Math.sin(a.heading) * 8, 0, p.z + Math.cos(a.heading) * 8); if (!perchAt) { goal.y = surfaceY(goal.x, goal.z); perchAt = goal.clone(); } }
      _f.copy(goal).sub(p); const d = _f.length(); const want = _f.clone().normalize().multiplyScalar(a.mode === 'land' ? Math.min(sp, d * 1.2 + 0.5) : sp);
      if (p.y - g < 3 && a.mode !== 'land') want.y = Math.max(want.y, 3);
      vel.lerp(want, 1 - Math.exp(-dt * (a.mode === 'land' ? 2.5 : 1.0)));
      const prevH = a.heading; a.heading = Math.atan2(vel.x, vel.z); let turn = a.heading - prevH; turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
      p.addScaledVector(vel, dt); if (p.y < g + 0.05) p.y = g + 0.05;
      roll = damp(roll, clamp(-turn * vel.length() * 0.06, -0.9, 0.9), 3, dt); pitch = damp(pitch, clamp(Math.atan2(vel.y, Math.hypot(vel.x, vel.z)) * 0.7, -0.5, 0.6), 3, dt);
      const climbing = vel.y > 0.5 || modeT < 2 || a.mode === 'land' && d < 3;
      flapW = damp(flapW, climbing ? 1 : (Math.sin(t * 0.25 + (opts.seed || 0)) > 1 - 2 * S.glide ? 0.05 : 0.9), 2, dt);
      o.flying = true; o.flapW = flapW; o.landing = a.mode === 'land' && d < 2.5; o.speed = vel.length();
      if (a.mode === 'land' && d < 0.12) { p.copy(perchAt); vel.set(0, 0, 0); a.mode = water !== null && heightAt(p.x, p.z) < water - 0.05 && S.swims ? 'swim' : 'perch'; modeT = 0; if (!perches.length || !perches.some(q => q.distanceTo(perchAt) < 0.01)) perchAt = null; target = null; }
    }
    o.pitch = pitch; o.roll = roll; object.rotation.set(0, a.heading, 0);
    a.velocity.copy(vel); a.speed = o.speed;
    object.updateMatrixWorld(true); rig.update(dt, o);
    a.collider.a.copy(p); a.collider.b.copy(p); a.collider.y0 = p.y; a.collider.y1 = p.y + a.height;
  };
  a.dispose = body.dispose;
  return a;
};

// ---- chain bodies: snakes slither along their own trail; dolphins, whales and sharks swim with a travelling body wave ------------------------------
const CHAINS = {
  snake: { plan: 'chain', len: 1.6, r: 0.028, n: 22, head: 0.045, H: 0.06, coat: { base: '#6a6a3a', pattern: 'diamond', pColor: '#2a2414', belly: '#d8cc9a' }, iris: '#c8a030', pupil: 'slit', speed: 0.6, wave: 'lateral', flee: 3, scales: true },
  python: { plan: 'chain', len: 3.2, r: 0.07, n: 26, head: 0.09, H: 0.14, coat: { base: '#8a6a3a', pattern: 'blotch', pColor: '#3a2a16', belly: '#e0d4b0' }, iris: '#c8a030', pupil: 'slit', speed: 0.4, wave: 'lateral', flee: 2, scales: true },
  dolphin: { plan: 'swim', len: 2.4, r: 0.22, n: 9, head: 0.28, H: 0.5, coat: { base: '#5e6a76', belly: '#e4e6e8' }, iris: '#1a1410', pupil: 'round', speed: 5, wave: 'vertical', fins: 'dolphin', leaps: true, flee: 0 },
  whale: { plan: 'swim', len: 13, r: 1.5, n: 10, head: 2.4, H: 3, coat: { base: '#2a2e34', belly: '#d8dadc', pattern: 'grooves' }, iris: '#1a1410', pupil: 'round', speed: 2.2, wave: 'vertical', fins: 'whale', flee: 0, breach: true },
  shark: { plan: 'swim', len: 3.2, r: 0.32, n: 9, head: 0.42, H: 0.7, coat: { base: '#6a737c', belly: '#eceae6' }, iris: '#0a0a0a', pupil: 'round', speed: 2.4, wave: 'lateral', fins: 'shark', flee: 0 },
};
for (const k in CHAINS) { const c = CHAINS[k]; c.gaits = { walk: c.speed, trot: c.speed * 1.6, canter: c.speed * 2, gallop: c.speed * 2.5 }; c.head = { style: 'chain', len: c.head }; c.mass = c.r * c.r * c.len * 1000; c.diet = 'hunt'; c.shells = false; c.furLen = 0; c.skin = true; c.coatFn = (S, J) => chainCoat(S, J); OTHER[k] = c; }
function chainCoat(S, J) {
  const C = S.coat, base = C3(C.base), belly = C3(C.belly || C.base), pc = C3(C.pColor || '#222');
  return (x, y, z, nx, ny, nz, Z, out) => {
    const s = J.arc ? J.arc(z) : 0; out.copy(base).multiplyScalar(1 + 0.06 * fbm(x * 20 / S.r, y * 20 / S.r, z * 4 / S.r));
    if (C.pattern === 'diamond') { const u = s / (S.r * 5), v = Math.atan2(x, y - J.cy(z)) / Math.PI; const d = Math.abs(frac(u + Math.abs(v) * 0.7) - 0.5) + Math.abs(v) * 0.3; out.lerp(pc, sstep(0.22, 0.17, d) * sstep(-0.3, 0.3, ny)); }
    if (C.pattern === 'blotch') { const [f1, f2] = worley(x / (S.r * 1.6), y / (S.r * 1.6), z / (S.r * 2.4)); out.lerp(pc, sstep(0.08, 0.14, f2 - f1) * sstep(-0.4, 0.2, ny)); }
    if (C.pattern === 'grooves') out.lerp(belly.clone().multiplyScalar(0.75), sstep(-0.3, -0.7, ny) * (0.5 + 0.5 * Math.sin(x / S.r * 40)) * sstep(J.len * -0.45, J.len * -0.1, z));
    out.lerp(belly, sstep(-0.15, -0.7, ny) * 0.95);
    if (S.fins === 'dolphin' || S.fins === 'shark') out.lerp(base.clone().multiplyScalar(0.75), sstep(0.6, 0.95, ny) * 0.6);
    return out;
  };
}
OTHER_PLANS.chain = OTHER_PLANS.swim = (S, ctx) => {
  const { bone, bi, props } = ctx, n = S.n, seg = S.len / n, swim = S.plan === 'swim', r = S.r, J = { H: S.H, fz: 0, hz: -S.len, zM: -S.len / 2, zH: -S.len, len: S.len };
  const cy = z => (swim ? 0 : r);   // snakes lie on the ground, swimmers are centred on y = 0
  J.cy = cy; J.arc = z => -z;
  const pts = []; for (let i = 0; i <= n; i++) pts.push(V(0, cy(0), -i * seg));
  for (let i = 0; i < n; i++) bone(i === 0 ? 'head' : 'seg' + i, i === 0 ? null : i === 1 ? 'head' : 'seg' + (i - 1), pts[i]);
  const ids = pts.slice(0, n).map((_, i) => i), w = chainW(pts, ids, -1, -1, seg * 0.4);
  const prof = t => swim ? (S.fins === 'whale' ? Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + t * 1.0)), 0.6) * (1 - t * 0.55) : Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + t * 1.05)), 0.7) * (1 - t * 0.6)) : (t < 0.04 ? 0.8 : t > 0.75 ? 1 - (t - 0.75) / 0.25 * 0.9 : 1);
  for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; cone(pts[i], pts[i + 1], r * Math.max(0.08, prof(t0)), r * Math.max(0.06, prof(t1)), { w, k: r * 0.5, zone: i < 2 ? 'head' : 'body', l: 'skin', noise: S.scales ? [r * 0.015, 30 / r] : 0, fd: V(0, 0, -1) }); }
  // head shape
  const hl = S.head.len, hc = V(0, cy(0) + (swim ? 0 : r * 0.1), hl * 0.3);
  if (swim) {
    ell(hc.clone().add(V(0, 0, -hl * 0.2)), V(r * 0.85, r * 0.85, hl * 0.7), null, { w: 0, k: r * 0.4, zone: 'head', l: 'skin' });
    if (S.fins === 'dolphin') cone(hc.clone().add(V(0, -r * 0.15, hl * 0.3)), hc.clone().add(V(0, -r * 0.2, hl * 0.95)), r * 0.32, r * 0.2, { w: 0, k: r * 0.2, zone: 'head', l: 'skin' });   // rostrum
    if (S.fins === 'shark') { ell(hc.clone().add(V(0, -r * 0.1, hl * 0.35)), V(r * 0.7, r * 0.5, hl * 0.55), null, { w: 0, k: r * 0.3, zone: 'head', l: 'skin' }); for (const s of [1, -1]) for (let g = 0; g < 5; g++) ell(V(s * r * 0.72, cy(0) - r * 0.05, -hl * 0.35 - g * r * 0.18), V(r * 0.03, r * 0.35, r * 0.02), null, { sub: true, k: r * 0.02, l: 'nostril', zone: 'head' }); }
    if (S.fins === 'whale') ell(hc.clone().add(V(0, -r * 0.35, -hl * 0.1)), V(r * 0.9, r * 0.55, hl * 0.9), null, { w: 0, k: r * 0.5, zone: 'head', l: 'skin' });
    const mouthZ = S.fins === 'shark' ? hl * 0.3 : hl * 0.55; ell(hc.clone().add(V(0, -r * (S.fins === 'shark' ? 0.45 : 0.28), mouthZ * 0.6)), V(r * 0.75, r * 0.02, mouthZ * 0.7), null, { sub: true, k: r * 0.02, l: 'lip', zone: 'head' });
    // fins
    const F = (c, rr, q, b, l = 'skin') => ell(c, rr, q, { w: b, k: r * 0.15, zone: 'fin', l });
    const dI = Math.round(n * 0.38), dp = pts[dI];
    if (S.fins !== 'whale') { const tall = S.fins === 'shark' ? 1.25 : 0.85; cone(dp.clone().add(V(0, r * 0.6, seg * 0.4)), dp.clone().add(V(0, r * (0.75 + tall), -seg * 0.6)), r * 0.28, r * 0.03, { w: dI, k: r * 0.25, zone: 'fin', l: 'skin' }); F(dp.clone().add(V(0, r * 0.9, 0)), V(r * 0.07, r * 0.5 * tall, seg * 0.55), qE(0.5, 0, 0), dI); }
    const pI = Math.round(n * 0.18), pp = pts[pI], pl = S.fins === 'whale' ? S.len * 0.3 : r * 1.4;
    for (const s of [1, -1]) F(pp.clone().add(V(s * (r * 0.8 + pl * 0.4), -r * 0.45 - pl * 0.15, -pl * 0.1)), V(pl * 0.5, r * 0.06 + pl * 0.02, r * (S.fins === 'whale' ? 0.5 : 0.35)), qE(0, s * 0.5, s * -0.45), pI);
    const tI = n - 1, tp = pts[n], fl = S.fins === 'whale' ? r * 2.2 : r * 1.6;
    for (const s of [1, -1]) { if (S.fins === 'shark') F(tp.clone().add(V(0, s > 0 ? fl * 0.55 : -fl * 0.3, -fl * 0.15)), V(r * 0.05, fl * (s > 0 ? 0.6 : 0.35), fl * 0.22), qE(s > 0 ? 0.6 : -0.5, 0, 0), tI);
      else F(tp.clone().add(V(s * fl * 0.45, 0, -fl * 0.15)), V(fl * 0.5, r * 0.05, fl * 0.24), qE(0, s * 0.6, 0), tI); }
    if (S.fins === 'dolphin') ell(hc.clone().add(V(0, r * 0.75, -hl * 0.45)), V(r * 0.06, r * 0.03, r * 0.06), null, { sub: true, k: r * 0.02, l: 'nostril', zone: 'head' });   // blowhole
  } else {
    ell(hc, V(S.head.len * 0.42, S.head.len * 0.26, S.head.len * 0.6), null, { w: 0, k: r * 0.4, zone: 'head', l: 'skin', noise: [r * 0.01, 30 / r] });
    ell(hc.clone().add(V(0, -S.head.len * 0.12, S.head.len * 0.15)), V(S.head.len * 0.36, S.head.len * 0.012, S.head.len * 0.42), null, { sub: true, k: r * 0.03, l: 'lip', zone: 'head' });
  }
  // eyes
  for (const s of [1, -1]) { const X = s > 0 ? 'L' : 'R', er = swim ? r * 0.07 : S.head.len * 0.09, ec = swim ? hc.clone().add(V(s * r * 0.72, -r * 0.12, hl * 0.05)) : hc.clone().add(V(s * S.head.len * 0.3, S.head.len * 0.1, S.head.len * 0.15));
    const dir = V(s, swim ? -0.05 : 0.25, swim ? 0.3 : 0.6).normalize(); ell(ec, V(er * 1.05, er * 1.05, er * 1.05), null, { sub: true, k: er * 0.3, l: 'lid', zone: 'head' });
    const eid = bone('eye' + X, 'head', ec); props.push(eyeProp(ec.clone().addScaledVector(dir, -er * 0.3), er, dir, S.iris, PUPIL[S.pupil], eid)); }
  if (!swim) { const tg = curvePts([hc.clone().add(V(0, -S.head.len * 0.1, S.head.len * 0.5)), hc.clone().add(V(0, -S.head.len * 0.1, S.head.len * 0.9))], 4); bone('jaw', 'head', hc); J.tongue = props.length;
    props.push({ geo: tubeGeo(tg, [r * 0.06, r * 0.05, r * 0.04, r * 0.02], 4, (t, ss, c) => c.set('#8a1a2a')), bone: bi.jaw, mat: [0.4, 0, 0, 0.6], lod: 0 }); }
  J.pts = pts; J.seg = seg;
  return { J, head: { poll: pts[0], f: V(0, 0, 1), u: V(0, 1, 0), HL: hl, hp: (F, U) => hc.clone().add(V(0, U * hl, F * hl)) } };
};
OTHER_CREATE.chain = OTHER_CREATE.swim = (S, opts) => {
  const body = makeBody(S, opts), { object, mesh, bones, named, plan } = body, n = S.n, seg = plan.J.seg, swim = S.plan === 'swim';
  const heightAt = opts.heightAt || (() => 0), water = opts.waterLevel ?? 0, R = mulberry((opts.seed ?? 1) * 5.1);
  const depth = opts.depth ?? (S.fins === 'whale' ? 4 : 1.2), area = opts.area || { center: [object.position.x, object.position.z], radius: swim ? S.len * 12 : 6 };
  const trail = []; const pushTrail = p => { trail.unshift(p.clone()); if (trail.length > n * 6 + 10) trail.pop(); };
  const p = object.position; if (swim) p.y = water - depth; else p.y = heightAt(p.x, p.z);
  for (let i = 0; i <= n * 4; i++) trail.push(V(p.x - Math.sin(object.rotation.y) * i * seg / 4, p.y, p.z - Math.cos(object.rotation.y) * i * seg / 4));
  const a = { object, mesh, bones: named, species: S.species, spec: S, height: S.H, radius: S.r * 2, speed: 0, velocity: V(), heading: object.rotation.y, collider: { a: V(), b: V(), r: S.r * 1.3, y0: 0, y1: S.H }, head: () => named.head, dead: false };
  let t = 0, goal = null, ph = 0, vy = 0, leap = 0, pitch = 0, tongue = 0, tongueT = 1;
  const pick = () => { const c = area.center, ang = R() * TAU, rr = area.radius * Math.sqrt(R()); goal = V(c[0] + Math.cos(ang) * rr, 0, c[1] + Math.sin(ang) * rr); };
  a.goTo = (x, z) => { goal = V(x, 0, z); return a; };
  const _m = new THREE.Matrix4(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), mq = bones.map(() => new THREE.Quaternion()), _d = V(), back = V(0, 0, -1);
  a.update = (dt, ctx = {}) => {
    ctx = ctxOf(ctx, a);
    if (dt <= 0) return; dt = Math.min(dt, 0.1); t += dt; body.lodUpdate(ctx.camera);
    const player = P2(ctx.player) || (ctx.camera ? ctx.camera.position : null), dp = player ? Math.hypot(player.x - p.x, player.z - p.z) : 1e9;
    if (!goal || Math.hypot(goal.x - p.x, goal.z - p.z) < S.len * 0.5) pick();
    let sp = S.speed * (S.flee && dp < S.flee ? 2.2 : 1); if (!swim && Math.sin(t * 0.15 + (opts.seed || 0)) > 0.6 && dp > S.flee) sp *= 0.05;
    if (S.flee && dp < S.flee) goal = V(p.x + (p.x - player.x), 0, p.z + (p.z - player.z));
    a.speed = damp(a.speed, sp, 2, dt);
    let dh = Math.atan2(goal.x - p.x, goal.z - p.z) - a.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    ph += dt * (swim ? a.speed / S.len * 1.6 + 0.5 : a.speed / (S.len * 0.32)) * TAU;
    const wig = swim ? (S.wave === 'lateral' ? Math.sin(ph) * 0.35 : 0) : Math.sin(ph) * 0.9;   // the head steers in a serpentine: the body follows the path, no sliding
    a.heading += (clamp(dh * 1.2, -1, 1) + wig * (swim ? 1 : 2.2) * (a.speed > 0.02 ? 1 : 0)) * dt * (swim ? 1 : 1.6);
    const step = a.speed * dt; stepAnimal(a, p, Math.sin(a.heading) * step, Math.cos(a.heading) * step);
    if (swim) {   // depth: cruise, dolphins porpoise, whales surface to breathe
      let ty = water - depth + Math.sin(t * 0.3) * depth * 0.2;
      if (S.leaps && Math.sin(t * 0.5 + (opts.seed || 0)) > 0.7) ty = water + 0.6;
      if (S.breach && Math.sin(t * 0.12) > 0.9) ty = water - S.r * 0.4;
      const floor = heightAt(p.x, p.z) + S.r * 1.5; ty = Math.max(ty, floor);
      if (p.y > water) vy -= 9.8 * dt; else vy = damp(vy, (ty - p.y) * 1.5, 2, dt);
      p.y += vy * dt; pitch = Math.atan2(vy, Math.max(0.5, a.speed));
    } else p.y = heightAt(p.x, p.z);
    const last = trail[0]; if (last.distanceTo(p) > seg / 4) pushTrail(p);
    object.rotation.set(0, a.heading, 0); object.updateMatrixWorld(true);
    // place the chain along the trail (+ a travelling wave for swimmers)
    const inv = _m.copy(mesh.matrixWorld).invert(); let ti = 0, acc = 0; const pts = [];
    pts.push(V(0, plan.bones[0].p.y, 0));
    let prev = p.clone();
    for (let i = 1; i <= n; i++) {
      const want = i * seg; let q = null;
      while (ti < trail.length - 1) { const a0 = ti === 0 ? p : trail[ti], b0 = trail[ti + 1], l = a0.distanceTo(b0); if (acc + l >= want) { q = a0.clone().lerp(b0, (want - acc) / Math.max(l, 1e-6)); break; } acc += l; ti++; }
      if (!q) q = trail[trail.length - 1].clone();
      const lp = q.clone().applyMatrix4(inv); if (!swim) lp.y = (heightAt(q.x, q.z) - p.y) / S.scale + plan.bones[0].p.y;
      if (swim) { const amp = S.r * 0.6 * Math.pow(i / n, 1.6) * clamp(a.speed / S.speed, 0.3, 1.5), wv = Math.sin(ph - i / n * 4); if (S.wave === 'vertical') lp.y += amp * wv; else lp.x += amp * wv; }
      pts.push(lp);
    }
    for (let i = 0; i < n; i++) {
      _d.copy(pts[i + 1]).sub(pts[i]).normalize(); _qa.setFromUnitVectors(back, _d);
      if (i === 0) { _qb.setFromUnitVectors(back, _d); const qq = _qb.clone(); if (swim) qq.premultiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -pitch * 0.5)); mq[0].copy(qq); bones[0].quaternion.copy(qq); bones[0].position.copy(pts[0]); }
      else { mq[i].copy(_qa); bones[i].quaternion.copy(mq[i - 1]).invert().multiply(_qa); }
    }
    // head look ahead (the first bone points back along the body; turn the head to the heading)
    bones[0].quaternion.premultiply(_qb.setFromAxisAngle(V(0, 1, 0), 0));
    tongueT -= dt; if (tongueT < 0) { tongue = 1; tongueT = 1.5 + R() * 3; } tongue = Math.max(0, tongue - dt * 3);
    if (named.jaw && plan.J.tongue !== undefined) named.jaw.scale.setScalar(0.2 + 0.8 * Math.sin(Math.min(1, tongue) * Math.PI));
    a.velocity.set(Math.sin(a.heading) * a.speed, vy, Math.cos(a.heading) * a.speed);
    a.collider.a.copy(p); a.collider.b.copy(trail[Math.min(trail.length - 1, n * 2)]); a.collider.y0 = p.y - S.r; a.collider.y1 = p.y + S.r;
  };
  a.dispose = body.dispose;
  return a;
};

// ---- populating a world --------------------------------------------------------------------------------------------------------------------------
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
export function createWildlife(opts = {}) {
  opts = normOpts(opts);
  const { scene, heightAt = () => 0 } = opts, R = mulberry((opts.seed ?? 1) * 11.3 + 7);
  const area = opts.area || { center: [0, 0], radius: 60 }, cx = area.center ? area.center[0] : (area.min[0] + area.max[0]) / 2, cz = area.center ? area.center[1] : (area.min[1] + area.max[1]) / 2;
  const rad = area.radius ?? Math.min(area.max[0] - area.min[0], area.max[1] - area.min[1]) / 2;
  const rules = { ...(opts.rules || {}) }, waterLevel = rules.waterLevel ?? opts.waterLevel ?? null;
  const waterAt = rules.waterAt || (waterLevel !== null ? (x, z) => heightAt(x, z) < waterLevel : null);
  const userWalk = rules.walkable || opts.walkable || null, maxSlope = rules.maxSlope ?? 0.7;
  const walkable = (x, z) => { if (Math.hypot(x - cx, z - cz) > rad * 1.15) return false; if (waterAt && waterAt(x, z)) return false; if (userWalk && !userWalk(x, z)) return false;
    const e = 0.6, s = Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e); return s < maxSlope; };
  // nearest shore point (for drinking)
  const shore = waterAt ? pos => { for (let r = 2; r < 60; r *= 1.4) for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r; if (waterAt(x, z)) { let lo = 0, hi = 1; for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (waterAt(pos.x + (x - pos.x) * m, pos.z + (z - pos.z) * m)) hi = m; else lo = m; } return V(pos.x + (x - pos.x) * lo * 0.97, 0, pos.z + (z - pos.z) * lo * 0.97); } } return null; } : null;
  const animals = [], herds = [];
  const randomPoint = (near, r) => { for (let i = 0; i < 30; i++) { const a = R() * TAU, d = Math.sqrt(R()) * r, x = (near ? near.x : cx) + Math.cos(a) * d, z = (near ? near.z : cz) + Math.sin(a) * d; if (walkable(x, z)) return V(x, 0, z); } return V(near ? near.x : cx, 0, near ? near.z : cz); };
  const waterPoint = (r) => { for (let i = 0; i < 60; i++) { const a = R() * TAU, d = Math.sqrt(R()) * r, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (waterAt && waterAt(x, z)) return V(x, 0, z); } return null; };
  function add(species, o = {}) {
    const S0 = (QUAD[species] || OTHER[species] || QUAD[(SPECIES_ALIASES[species] || [])[0]]) || {};
    const plan = S0.plan || 'quad', inWater = plan === 'swim' || (o.onWater && S0.swims);
    let pos = o.position ? (o.position.isVector3 ? o.position : o.position.length === 2 ? V(o.position[0], 0, o.position[1]) : V(...o.position)) : inWater ? waterPoint(rad) || randomPoint(null, rad) : randomPoint(o.near, o.spread ?? rad);
    if (!o.position && !inWater) {   // a free spot: clear of the animals already placed (half a body length each, nose to tail)
      const reach = (S0.B || S0.H || 1) * 0.85, clear = (q) => animals.every((b) => { const bp = b.object.position; return Math.hypot(q.x - bp.x, q.z - bp.z) > reach + Math.max(b.collider.r, (b.length || 0) * 0.5); });
      for (let i = 0; i < 16 && !clear(pos); i++) pos = randomPoint(o.near, (o.spread ?? rad) * (1 + i * 0.06)); }
    const a = createAnimal({ scene, heightAt, world: opts.world, seed: Math.floor(R() * 1e6), detail: opts.detail, engine: opts.engine, sky: opts.sky, quality: opts.quality, shadows: opts.shadows, waterLevel: waterLevel ?? undefined, walkable, water: shore,
      position: [pos.x, 0, pos.z], heading: R() * TAU, area: plan === 'swim' ? { center: [pos.x, pos.z], radius: o.range ?? 30 } : undefined, wanderRadius: o.wanderRadius, ...defined(o), species });   // defined(): a group's unset option (position: undefined) must not wipe the placement
    animals.push(a); return a;
  }
  for (const g of opts.groups || []) {
    const S0 = QUAD[g.species] || OTHER[g.species] || {}, social = S0.social, list = [], bird = S0.plan === 'bird';
    const centre = g.center ? V(g.center[0] ?? g.center.x, 0, g.center[1] ?? g.center.z) : randomPoint(null, rad * 0.8);
    if (bird && g.flying === undefined && !g.onWater && !g.perches) g.flying = S0.flier !== false;
    const spread = g.spread ?? (S0.H || 1) * 6 + Math.sqrt(g.count || 1) * (S0.H || 1) * 1.5;
    for (let i = 0; i < (g.count || 1); i++) { const a = add(g.species, { breed: g.breed, near: centre, spread, onWater: g.onWater, perches: g.perches, flying: g.flying ?? false, altitude: g.altitude, flyRadius: g.radius, home: bird ? centre : undefined, position: bird && g.flying ? [centre.x + (R() - 0.5) * 10, 0, centre.z + (R() - 0.5) * 10] : undefined, wanderRadius: g.wanderRadius ?? spread * 2, ...(g.options || {}) }); list.push(a); }
    if ((social === 'herd' || social === 'pack') && list.length > 1 && list[0].brain) { list.slice(1).forEach((a, i) => { if (a.brain) { a.brain.leader = list[0]; a.brain.slot = i + 1; a.brain.herdN = list.length; } }); list[0].brain.wanderR = rad * 0.6; }
    herds.push({ species: g.species, animals: list, leader: list[0] });
  }
  // separation (spatial grid): bodies are capsules nose to tail, so spacing is measured between the capsules, not the centres. A walking animal steers
  // off its neighbours (avoid); every animal on the ground, walking or lying, is pushed out of the ones it overlaps (separate). With a collision world
  // (opts.world) the world's swept move keeps them apart instead.
  let cell = 4; const grid = new Map(), key = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell), _n = { x: 0, z: 0 };
  const near = (a, fn) => { const p = a.object.position, i0 = Math.floor(p.x / cell), j0 = Math.floor(p.z / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = grid.get((i0 + i) + ',' + (j0 + j)); if (l) for (const b of l) if (b !== a) fn(b); } };
  const sameLevel = (c, d) => c.y0 < d.y1 && d.y0 < c.y1;   // a gull overhead is not in the way
  const avoid = a => { const c = a.collider; let fx = 0, fz = 0;
    near(a, b => { const e = b.collider; if (!sameLevel(c, e)) return; const room = (c.r + e.r) * 1.8, d = capsGap(c.a, c.b, e.a, e.b, _n); if (d < room) { const k = (room - d) / room; fx += _n.x * k; fz += _n.z * k; } });
    return fx || fz ? { x: fx * 1.5, z: fz * 1.5 } : null; };
  const separate = (dt) => { const k = Math.min(1, dt * 6);
    animals.forEach((a, i) => { a._si = i; });
    for (const a of animals) { if (a.world) continue; const c = a.collider;
      near(a, b => { if (b._si < a._si || b.world) return; const e = b.collider; if (!sameLevel(c, e)) return;
        const over = c.r + e.r - capsGap(c.a, c.b, e.a, e.b, _n); if (over <= 0) return;
        const ma = a.spec.mass || 1, mb = b.spec.mass || 1, wa = mb / (ma + mb);   // the lighter one gives way more
        for (const [t, sgn, w] of [[a, 1, wa], [b, -1, 1 - wa]]) { const p = t.object.position, mx = _n.x * over * w * k * sgn, mz = _n.z * over * w * k * sgn;
          if (walkable && !walkable(p.x + mx, p.z + mz)) continue;
          p.x += mx; p.z += mz; t.collider.a.x += mx; t.collider.a.z += mz; t.collider.b.x += mx; t.collider.b.z += mz; if (heightAt) p.y = heightAt(p.x, p.z); } }); } };
  let huntT = 3;
  const w = {
    animals, herds, add,
    colliders: animals.map(a => a.collider),
    update(dt, camera) {
      if (camera && !camera.isCamera && camera.camera) camera = camera.camera;
      if (!camera) warnOnce('wcam', 'wildlife.update(dt, camera): pass the camera (LOD, fur, what the animals see).');
      cell = 4; for (const a of animals) cell = Math.max(cell, ((a.length || 0) * 0.32 + a.collider.r) * 2.2);
      grid.clear(); for (const a of animals) { const k = key(a.object.position.x, a.object.position.z); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(a); }
      const player = P2(opts.player || rules.player) || (camera ? camera.position : null);
      const hour = opts.sky ? opts.sky.time : opts.time ?? rules.time ?? 12;
      // predators pick prey now and then (wolves, lions, foxes take what is a fraction of their size or smaller)
      huntT -= dt; if (huntT < 0 && rules.predators !== false) { huntT = 6 + R() * 8;
        for (const p of animals) { if (!p.brain || p.spec.diet !== 'hunt' || p.brain.prey || p.spec.plan !== 'quad') continue; let best = null, bd = 50;
          for (const q of animals) { if (q === p || q.spec.species === p.spec.species || q.spec.diet === 'hunt' || q.spec.mass > p.spec.mass * (p.spec.social === 'pack' ? 4 : 1.2) || q.spec.plan !== 'quad') continue; const d = q.object.position.distanceTo(p.object.position); if (d < bd) { bd = d; best = q; } }
          if (best && R() < 0.5) p.brain.prey = best; } }
      for (const a of animals) a.update(dt, { camera, player, time: hour, animals, avoid, walkable, waterLevel: waterLevel ?? undefined, fleeScale: rules.fleeScale });
      if (dt > 0) separate(Math.min(dt, 0.1));
      w.colliders.length = 0; for (const a of animals) w.colliders.push(a.collider);
    },
    // push a point (the player, a prop) out of every animal; returns true when it moved
    collide(pos, r = 0.4) {
      let hit = false;
      for (const a of animals) { const c = a.collider; if (pos.y !== undefined && (pos.y > c.y1 + r || pos.y < c.y0 - 2)) continue;
        const ax = c.a.x, az = c.a.z, bx = c.b.x - ax, bz = c.b.z - az, l2 = bx * bx + bz * bz || 1e-9, t = clamp(((pos.x - ax) * bx + (pos.z - az) * bz) / l2, 0, 1);
        const qx = ax + bx * t, qz = az + bz * t, dx = pos.x - qx, dz = pos.z - qz, d = Math.hypot(dx, dz), rr = c.r + r;
        if (d < rr) { const k = (rr - d) / (d || 1); pos.x += dx * k; pos.z += dz * k; hit = true; } }
      return hit;
    },
    nearest(pos, maxDist = Infinity, filter) { let best = null, bd = maxDist; for (const a of animals) { if (filter && !filter(a)) continue; const d = a.object.position.distanceTo(pos); if (d < bd) { bd = d; best = a; } } return best; },
    remove(a) { const i = animals.indexOf(a); if (i >= 0) { animals.splice(i, 1); a.dispose(); } },
    dispose() { for (const a of animals) a.dispose(); animals.length = 0; },
  };
  return w;
}
export function createHerd(opts = {}) {
  const w = createWildlife({ ...opts, groups: [{ species: opts.species || 'cow', breed: opts.breed, count: opts.count ?? 12, spread: opts.spread }] });
  w.leader = w.herds[0] ? w.herds[0].leader : null; return w;
}

// ---- insects: bees around flowers, dragonflies over water, fireflies at dusk (one instanced draw, wings flutter in the vertex shader) ------------------
export function createSwarm(opts = {}) {
  const kind = opts.kind || 'bees', n = opts.count ?? (kind === 'bees' ? 40 : kind === 'dragonflies' ? 12 : 80), R = mulberry((opts.seed ?? 1) * 4.7);
  const c0 = opts.center ? (opts.center.isVector3 ? opts.center.clone() : V(...opts.center)) : V(), rad = opts.radius ?? (kind === 'dragonflies' ? 8 : 4), heightAt = opts.heightAt || (() => c0.y);
  const sz = opts.size ?? (kind === 'bees' ? 0.014 : kind === 'dragonflies' ? 0.07 : 0.012);
  // body + 2 or 4 wings, wings marked with aWing (1 left, -1 right) for the flutter
  const parts = [], body = new THREE.CapsuleGeometry(sz * 0.32, sz * (kind === 'dragonflies' ? 1.6 : 0.7), 3, 8); body.rotateX(Math.PI / 2); parts.push([body, 0]);
  if (kind === 'dragonflies') { const tail = new THREE.CylinderGeometry(sz * 0.08, sz * 0.12, sz * 1.6, 5); tail.rotateX(Math.PI / 2); tail.translate(0, 0, -sz * 1.4); parts.push([tail, 0]); }
  for (const s of [1, -1]) for (const k of kind === 'dragonflies' ? [0.15, -0.25] : [0]) { const wg = new THREE.PlaneGeometry(sz * (kind === 'dragonflies' ? 1.8 : 0.9), sz * (kind === 'dragonflies' ? 0.35 : 0.5)); wg.rotateX(-Math.PI / 2); wg.translate(s * sz * (kind === 'dragonflies' ? 0.95 : 0.5), sz * 0.25, k * sz); parts.push([wg, s]); }
  const pos = [], nor = [], col = [], wing = [], idx = []; let off = 0;
  const bc = C3(kind === 'bees' ? '#d8a020' : kind === 'dragonflies' ? '#2a8a9a' : '#3a3420');
  for (const [g, s] of parts) { const P = g.attributes.position, N = g.attributes.normal; for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i));
      const c = s ? new THREE.Color(0.85, 0.9, 0.95) : kind === 'bees' && Math.sin(P.getZ(i) / sz * 9) > 0.2 ? new THREE.Color('#1a1408') : bc; col.push(c.r, c.g, c.b); wing.push(s); }
    for (let i = 0; i < g.index.count; i++) idx.push(off + g.index.getX(i)); off += P.count; }
  const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1)); geo.setIndex(idx);
  const mesh = new THREE.InstancedMesh(geo, null, n);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: kind === 'dragonflies' ? 0.5 : 0, side: THREE.DoubleSide, transparent: true, emissive: kind === 'fireflies' ? new THREE.Color('#c8ff60') : new THREE.Color(0), emissiveIntensity: kind === 'fireflies' ? 2.5 : 0 });
  const U = { uLaniT: { value: 0 } };
  mat.onBeforeCompile = sh => { sh.uniforms.uLaniT = U.uLaniT; sh.vertexShader = 'attribute float aWing; uniform float uLaniT; varying float vLaniWing;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
vLaniWing = aWing; if (aWing != 0.0) { float fr = ${kind === 'bees' ? '190.0' : kind === 'dragonflies' ? '70.0' : '40.0'}; float a = sin(uLaniT * fr + float(gl_InstanceID) * 1.7) * 0.9 * aWing; float c = cos(a), s = sin(a); transformed.xy = vec2(transformed.x * c - transformed.y * s * aWing, transformed.x * s * aWing + transformed.y * c); }`);
    sh.fragmentShader = 'varying float vLaniWing;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (vLaniWing != 0.0) diffuseColor.a = 0.35;'); };
  mat.customProgramCacheKey = () => 'lens-swarm-' + kind;
  mesh.material = mat; mesh.frustumCulled = false; mesh.castShadow = false;
  if (opts.scene) opts.scene.add(mesh);
  const P = [], Vv = [], T = [], flowers = (opts.targets || []).map(p => (p.isVector3 ? p : V(...p)));
  for (let i = 0; i < n; i++) { const a = R() * TAU, r = Math.sqrt(R()) * rad, x = c0.x + Math.cos(a) * r, z = c0.z + Math.sin(a) * r; P.push(V(x, heightAt(x, z) + 0.4 + R() * 0.8, z)); Vv.push(V()); T.push({ goal: null, t: 0, hover: 0 }); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = V(1, 1, 1), up = V(0, 1, 0);
  let time = 0;
  return {
    mesh, kind, count: n, positions: P,
    update(dt, camera) {
      time += dt; U.uLaniT.value = time;
      for (let i = 0; i < n; i++) {
        const p = P[i], v = Vv[i], s = T[i]; s.t -= dt;
        if (!s.goal || s.t < 0) { s.t = kind === 'dragonflies' ? 0.6 + R() * 1.6 : 1 + R() * 3; const f = flowers.length && R() < 0.7 ? flowers[Math.floor(R() * flowers.length)] : null; const a = R() * TAU, r = Math.sqrt(R()) * rad;
          s.goal = f ? f.clone().add(V((R() - 0.5) * 0.1, 0.05, (R() - 0.5) * 0.1)) : V(c0.x + Math.cos(a) * r, 0, c0.z + Math.sin(a) * r); if (!f) s.goal.y = heightAt(s.goal.x, s.goal.z) + (kind === 'dragonflies' ? 0.5 + R() * 1.2 : 0.3 + R() * 1.2); }
        const d = s.goal.clone().sub(p), dl = d.length(), spd = kind === 'dragonflies' ? 5 : kind === 'bees' ? 1.6 : 0.4;
        if (kind === 'dragonflies') { if (dl > 0.2) v.lerp(d.multiplyScalar(spd / dl), 1 - Math.exp(-dt * 6)); else v.multiplyScalar(Math.exp(-dt * 10)); }
        else { v.addScaledVector(d, dt * 6 / Math.max(0.3, dl)).add(V((R() - 0.5) * dt * 8, (R() - 0.5) * dt * 6, (R() - 0.5) * dt * 8)); const sl = v.length(); if (sl > spd) v.multiplyScalar(spd / sl); }
        p.addScaledVector(v, dt);
        if (v.lengthSq() > 1e-4) q.setFromRotationMatrix(m4.lookAt(V(), v.clone().setY(v.y * 0.3).negate(), up)); m4.compose(p, q, sc); mesh.setMatrixAt(i, m4);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (kind === 'fireflies') { const glow = 0.5 + 0.5 * Math.sin(time * 2.3); mat.emissiveIntensity = 1.5 + glow * 2; }
    },
    dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); },
  };
}

export const ANIMAL_SPECIES = [...Object.keys(QUAD), ...Object.keys(OTHER).filter(k => k !== 'gull')];
export function animalVariants(species) { const s = QUAD[species] || OTHER[species]; return s && s.variants ? Object.keys(s.variants) : []; }
