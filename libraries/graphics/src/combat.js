/**
 * lens-graphics/combat.js: weapons, damage and destruction for any shooter, brawler or twin-stick game, for three.js r160 and later.
 *
 * Weapons are data: hitscan rifles, pellet shotguns with spread, projectiles with speed and a ballistic arc (and leadTarget() to hit a moving target), beams,
 * chain lightning that jumps to the N nearest enemies, and melee swings with wind-up / active / recovery frames. Every gun has a fire rate, a magazine with a reload
 * state machine, a recoil pattern and spread bloom. Entities carry health, armour and regenerating shields, hit zones (head x2, a nape weak point x3, any mesh or
 * sphere), teams; explosions fall off with distance, are stopped by cover (a ray from the centre) and knock things back; destructible crates break into pieces and
 * explosive barrels chain. Cheap good visuals: soft HDR tracers, muzzle flash sprite + light, impact sparks, bullet-hole decals, floating damage numbers, explosions
 * through particles.js. Uses physics.js (Rapier) for world hits and cover when given, else raycasts the `obstacles` meshes.
 *
 *   import { createCombat } from 'lens-graphics/combat.js';
 *   const combat = createCombat({ scene, camera, physics });                     // physics from physics.js (optional)
 *   const dummy = combat.addEntity(dummyMesh, { health: 100, zones: [{ name: 'head', mult: 2, object: headMesh }] });
 *   combat.addDestructible(barrelMesh, { health: 20, explode: { radius: 5, damage: 120 } });
 *   const gun = combat.weapon('rifle', { team: 'player', recoilTarget: player });  // aims down the camera; player = an fps controller (recoil kicks its yaw/pitch)
 *   combat.on('hit', (e) => console.log(e.amount, e.zone)); combat.on('kill', (e) => score++);
 *   // every frame:
 *   gun.trigger(mouseDown); if (rKey) gun.reload();
 *   combat.update(dt, camera);
 *
 * createCombat({ scene, camera, physics: null, obstacles: [] (meshes that stop shots without physics), friendlyFire: false, damageNumbers: true, decals: true,
 *   light: true (muzzle and explosion lights), explosionScale: 1.4 (particles.js fireball size), shake: fn(amount) (called on explosions near the camera) })
 *   -> combat { weapons (WEAPONS), entities, addEntity(object, opts), addDestructible(object, opts), weapon(nameOrDef, opts), explode(position, opts), melee(opts),
 *      raycast(origin, dir, range, { team, ignore }) -> { point, normal, distance, entity, zone, object } | null, hostile(teamA, teamB), leadTarget, on(evt, fn), off(evt, fn),
 *      update(dt, camera) (camera: the one you render with, for facing tracers and numbers), stats() (live lines, projectiles, debris), dispose() }
 *   events: 'fire' 'hit' ({ entity, amount, health, zone, mult, crit, shield, point, dir, weapon, source, type, impulse, killed }) 'kill' 'explode' 'break' 'reload' 'empty'
 * addEntity(object, { health: 100, armour: 0, armourAbsorb: 0.6, shields: 0, shieldRegen: 25 (per s), shieldDelay: 3 (s after a hit), team: 'enemy', zones: [{ name, mult,
 *   object (a mesh or group of it) | sphere: [x, y, z, r] (local to the entity) }] (everything else is 'body' x1), body (a physics.js entry: knockback impulses),
 *   controller (a physics.js character: knockback pushes it), onDeath(entity, info), respawn: 0 (s, 0 = stay dead) })
 *   -> entity { object, health, maxHealth, armour, shields, team, alive, center(out), damage(amount, info) -> dealt, heal(n), kill(), revive(), remove() }
 * addDestructible(object, { health: 30, pieces: 3 (cells per axis), explode: null | { radius: 5, damage: 110, impulse: 12, delay: 0.15 }, body, debrisLife: 5 })
 *   -> entity (team null: everyone can break it; breaking shatters each mesh into flying chunks; an explosive one blows up and sets off others nearby)
 * weapon(name | def, { team, owner (entity, never hit by its own shots), aim: () => ({ origin, dir }) (default: the camera), muzzle (Object3D: where flash and tracers
 *   start; default: below-right of the camera), recoilTarget (anything with yaw / pitch, e.g. a physics.js fps controller), ...def overrides })
 *   -> gun { def, ammo, reserve, state ('ready' | 'cooldown' | 'reloading' | 'empty'), spread (deg now), trigger(down), fire() -> bool, reload(), dispose() }
 * Weapon def fields (WEAPONS has rifle, pistol, shotgun, launcher, grenade, beam, lightning, sword): kind ('hitscan' | 'projectile' | 'beam' | 'chain' | 'melee'),
 *   damage, rpm, auto, mag, reserve (Infinity), reload (s), range, pellets, spread (deg), bloom (deg per shot), maxBloom, bloomRecover (deg/s), recoil ([[yaw, pitch] deg per
 *   shot, ...] repeating), recoilRecover (1/s), falloff ([full until m, min at m, min scale]), speed / gravity (x9.81: aimed on the low arc that lands on the crosshair) / life
 *   (projectiles), tracerSpeed (m/s, hitscan streaks), explode ({ radius, damage, impulse }),
 *   dps / ammoPerSecond (beam), chains / chainRange / chainFalloff (chain), arc (deg) / windup / active / recovery / knockback (melee), knockback, color ([r, g, b] HDR).
 * explode(position, { radius: 5, damage: 100, impulse: 10, falloff: 1, cover: 0 (damage scale behind cover), team: null, owner, selfDamage: 0.35 }) -> hits [{ entity, amount }]
 * melee({ origin: Vector3 | fn, dir: Vector3 | fn, owner, team, range: 2.2, arc: 110, damage: 50, windup: 0.08, active: 0.14, recovery: 0.25, knockback: 5 })
 *   -> swing { phase ('windup' | 'active' | 'recovery' | 'done'), hits (Set of entities) }
 * leadTarget(from, targetPos, targetVel, speed, gravity = 0 (m/s²)) -> { point (aim here), dir, time } | null   (also exported on its own)
 */
import * as THREE from 'three';
import { createParticles } from './particles.js';

const D2R = Math.PI / 180;
export const WEAPONS = {
  rifle: { kind: 'hitscan', damage: 22, rpm: 620, auto: true, mag: 30, reload: 1.9, range: 300, spread: 0.35, bloom: 0.32, maxBloom: 3.5, bloomRecover: 9,
    recoil: [[0, 0.9], [0.15, 0.95], [-0.2, 1], [0.35, 0.8], [-0.4, 0.8], [0.25, 0.7]], recoilRecover: 6, falloff: [50, 200, 0.6], knockback: 1.2, color: [10, 6, 2.2] },
  pistol: { kind: 'hitscan', damage: 30, rpm: 360, auto: false, mag: 12, reload: 1.3, range: 150, spread: 0.25, bloom: 0.8, maxBloom: 3, bloomRecover: 7, recoil: [[0, 2.2]],
    recoilRecover: 8, falloff: [25, 90, 0.55], knockback: 1.5, color: [6, 4, 2] },
  shotgun: { kind: 'hitscan', damage: 11, pellets: 9, rpm: 80, auto: false, mag: 6, reload: 2.4, range: 60, spread: 5.5, bloom: 0, recoil: [[0, 5]], recoilRecover: 5,
    falloff: [8, 35, 0.25], knockback: 1.2, color: [6, 3, 1.2] },
  launcher: { kind: 'projectile', damage: 25, rpm: 70, auto: false, mag: 4, reload: 2.6, speed: 40, gravity: 0.35, life: 6, range: 250, spread: 0.2, recoil: [[0, 3.5]],
    recoilRecover: 4, explode: { radius: 5, damage: 110, impulse: 12 }, size: 0.13, color: [8, 3, 0.8] },
  grenade: { kind: 'projectile', damage: 10, rpm: 60, auto: false, mag: 3, reload: 2.2, speed: 18, gravity: 1, life: 4, range: 80, spread: 0, recoil: [[0, 1]], recoilRecover: 6,
    explode: { radius: 6, damage: 120, impulse: 14 }, size: 0.11, color: [2, 6, 1.5] },
  beam: { kind: 'beam', dps: 75, ammoPerSecond: 12, auto: true, mag: 100, reload: 2.2, range: 45, recoil: [[0, 0.04]], recoilRecover: 10, knockback: 0.4, color: [1.2, 3.5, 9] },
  lightning: { kind: 'chain', damage: 34, chains: 4, chainRange: 9, chainFalloff: 0.75, rpm: 100, auto: false, mag: 12, reload: 2, range: 45, recoil: [[0, 1.2]],
    recoilRecover: 6, knockback: 1, color: [3, 4, 12] },
  sword: { kind: 'melee', damage: 55, rpm: 100, auto: true, mag: Infinity, range: 2.4, arc: 110, windup: 0.08, active: 0.14, recovery: 0.3, knockback: 6, color: [4, 4, 6] },
};

export function leadTarget(from, target, vel, speed, gravity = 0) {
  let t = from.distanceTo(target) / speed; const p = new THREE.Vector3();
  for (let i = 0; i < 6; i++) { p.copy(target).addScaledVector(vel, t); t = from.distanceTo(p) / speed; }
  if (!isFinite(t)) return null;
  p.y += 0.5 * gravity * t * t;                                         // aim above by the drop over the flight time
  return { point: p, dir: p.clone().sub(from).normalize(), time: t };
}

// soft textures drawn once
let TEX = null;
function textures() {
  if (TEX) return TEX;
  const mk = (s, draw) => { const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d'), s); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  TEX = {
    streak: mk(64, (g, s) => { const gr = g.createLinearGradient(0, 0, s, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); }),
    flash: mk(128, (g, s) => {
      g.translate(s / 2, s / 2); const gr = g.createRadialGradient(0, 0, 0, 0, 0, s / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,220,150,0.8)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
      g.fillStyle = gr; for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, -s * 0.07); g.lineTo(s * 0.5, 0); g.lineTo(0, s * 0.07); g.fill(); }
      g.beginPath(); g.arc(0, 0, s * 0.2, 0, 7); g.fill();
    }),
    hole: mk(64, (g, s) => { const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); gr.addColorStop(0, 'rgba(10,8,6,1)'); gr.addColorStop(0.35, 'rgba(20,16,12,0.9)'); gr.addColorStop(0.6, 'rgba(40,32,26,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); }),
  };
  return TEX;
}

export function createCombat(opts = {}) {
  const o = { physics: null, obstacles: [], friendlyFire: false, damageNumbers: true, decals: true, light: true, ...opts };
  const { scene } = o; if (!scene) throw new Error('createCombat needs { scene }');
  const physics = o.physics, entities = [], guns = [], projectiles = [], swings = [], debris = [], pending = [], listeners = {};
  let camera = o.camera || null;
  const emit = (n, d) => { for (const f of listeners[n] || []) f(d); };
  const hostile = (a, b) => o.friendlyFire || a == null || b == null || a !== b;
  const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion(), _ray = new THREE.Raycaster();
  const C = {
    weapons: WEAPONS, entities, hostile, leadTarget,
    on: (n, f) => { (listeners[n] ||= []).push(f); return C; },
    off: (n, f) => { const l = listeners[n]; if (l) l.splice(l.indexOf(f) >>> 0, 1); return C; },
  };

  // ---- visuals: one additive ribbon mesh for tracers, beams, bolts and sparks --------------------------------------------------------------------
  const T = textures(), MAXL = 384;
  const lgeo = new THREE.BufferGeometry();
  const lpos = new Float32Array(MAXL * 12), lcol = new Float32Array(MAXL * 12), luv = new Float32Array(MAXL * 8), lidx = new Uint32Array(MAXL * 6);
  for (let i = 0; i < MAXL; i++) { luv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); lidx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6); }
  lgeo.setAttribute('position', new THREE.BufferAttribute(lpos, 3).setUsage(THREE.DynamicDrawUsage));
  lgeo.setAttribute('color', new THREE.BufferAttribute(lcol, 3).setUsage(THREE.DynamicDrawUsage));
  lgeo.setAttribute('uv', new THREE.BufferAttribute(luv, 2)); lgeo.setIndex(new THREE.BufferAttribute(lidx, 1));
  const lmesh = new THREE.Mesh(lgeo, new THREE.MeshBasicMaterial({ map: T.streak, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  lmesh.frustumCulled = false; lmesh.renderOrder = 10; scene.add(lmesh);
  const lines = [], NOLINE = {};                                                      // { a, b, w, c:[r,g,b], life, max, v (spark velocity) }
  const pool = [];
  function line(a, b, w, c, life, v = null) {
    if (lines.length >= MAXL) return NOLINE;
    const l = pool.pop() || { a: new THREE.Vector3(), b: new THREE.Vector3(), v: new THREE.Vector3(), c: [1, 1, 1] };
    l.a.copy(a); l.b.copy(b); l.w = w; l.c[0] = c[0]; l.c[1] = c[1]; l.c[2] = c[2]; l.life = l.max = life; l.spark = !!v; if (v) l.v.copy(v); l.tail = 0.25; l.speed = 0; l.px = v ? 0.003 : 0.0025;
    lines.push(l); return l;
  }
  function sparks(p, n, dir, c = [6, 3.2, 1.2], speed = 7) {
    for (let i = 0; i < n; i++) {
      _w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.6).add(dir || _u.set(0, 1, 0)).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      line(p, p, 0.025, c, 0.25 + Math.random() * 0.3, _w);
    }
  }
  function tracer(a, b, w, c, speed, len) {                            // a short bright streak flying from a to b at bullet speed
    const d = a.distanceTo(b), l = line(a, b, w, c, d / speed + 0.2); if (l === NOLINE) return;
    l.speed = speed; l.len = len; l.s = Math.min(d, speed / 120); l.dist = d; l.tail = 0.15; l.px = 0.0055;
  }
  const _A = new THREE.Vector3(), _B = new THREE.Vector3();
  function drawLines(dt, cam) {
    const cp = cam ? cam.position : _u.set(0, 0, 0);
    let n = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i]; l.life -= dt;
      if (l.life <= 0) { lines[i] = lines[lines.length - 1]; lines.pop(); pool.push(l); continue; }
      let f = l.life / l.max;
      if (l.spark) { l.v.y -= 9.8 * dt; l.v.multiplyScalar(1 - 1.5 * dt); l.a.addScaledVector(l.v, dt); l.b.copy(l.a).addScaledVector(l.v, -0.035); _A.copy(l.a); _B.copy(l.b); }
      else if (l.speed) {
        const t0 = Math.max(0, l.s - l.len) / l.dist, t1 = Math.min(1, l.s / l.dist); l.s += l.speed * dt;
        if (t0 >= 1) { l.life = 0; f = 0; }
        _A.lerpVectors(l.a, l.b, t0); _B.lerpVectors(l.a, l.b, t1); f = f > 0 ? 1 : 0;
      } else { _A.copy(l.a); _B.copy(l.b); }
      _v.subVectors(_B, _A); _w.addVectors(_A, _B).multiplyScalar(0.5).sub(cp); _w.crossVectors(_v, _w); const s = _w.length();
      if (s < 1e-6 || f <= 0) continue;
      _w.divideScalar(s);                                                 // never thinner than a couple of pixels, however far
      const wa = Math.max(l.w, _A.distanceTo(cp) * l.px) * 0.5, wb = Math.max(l.w, _B.distanceTo(cp) * l.px) * 0.5, k = n * 12;
      lpos[k] = _A.x - _w.x * wa; lpos[k + 1] = _A.y - _w.y * wa; lpos[k + 2] = _A.z - _w.z * wa; lpos[k + 3] = _A.x + _w.x * wa; lpos[k + 4] = _A.y + _w.y * wa; lpos[k + 5] = _A.z + _w.z * wa;
      lpos[k + 6] = _B.x - _w.x * wb; lpos[k + 7] = _B.y - _w.y * wb; lpos[k + 8] = _B.z - _w.z * wb; lpos[k + 9] = _B.x + _w.x * wb; lpos[k + 10] = _B.y + _w.y * wb; lpos[k + 11] = _B.z + _w.z * wb;
      const fa = (l.spark ? 1 : l.tail) * f, fb = f;                    // tracers fade toward the shooter
      for (let j = 0; j < 3; j++) { lcol[k + j] = lcol[k + 3 + j] = l.c[j] * fa; lcol[k + 6 + j] = lcol[k + 9 + j] = l.c[j] * fb; }
      n++;
    }
    lgeo.setDrawRange(0, n * 6); lgeo.attributes.position.needsUpdate = true; lgeo.attributes.color.needsUpdate = true;
  }
  // muzzle flash sprite + light, explosion light
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.flash, color: new THREE.Color(5, 3.6, 2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  flash.visible = false; flash.renderOrder = 11; scene.add(flash);
  let flashT = 0;
  const mLight = o.light ? new THREE.PointLight(0xffb060, 0, 9, 2) : null, xLight = o.light ? new THREE.PointLight(0xff8a3a, 0, 30, 2) : null;
  if (mLight) scene.add(mLight, xLight);
  let boom = null;
  try { boom = createParticles({ scene, preset: 'explosion', emitting: false, scale: o.explosionScale ?? 1.4 }); } catch { boom = null; }
  // decals
  const decals = []; let decalI = 0;
  const decalGeo = new THREE.PlaneGeometry(1, 1), decalMat = new THREE.MeshBasicMaterial({ map: T.hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, color: 0x888888 });
  function decal(hit, size = 0.16) {
    if (!o.decals || !hit.normal) return;
    let d = decals[decalI];
    if (!d) { d = new THREE.Mesh(decalGeo, decalMat); d.renderOrder = 2; decals[decalI] = d; }
    decalI = (decalI + 1) % 96;
    scene.add(d); d.scale.setScalar(size * (0.8 + Math.random() * 0.4)); d.position.copy(hit.point).addScaledVector(hit.normal, 0.012);
    d.lookAt(_v.copy(d.position).add(hit.normal)); d.rotateZ(Math.random() * 6.28);
    if (hit.object && hit.object !== scene) hit.object.attach(d);       // moves with what it is on
  }
  // damage numbers: a pool of canvas sprites
  const nums = [];
  function number(p, amount, kind) {
    if (!o.damageNumbers || amount < 0.5) return;
    let s = nums.find((x) => x.t <= 0);
    if (!s) { if (nums.length > 40) return; const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      s = { sp: new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false })), cv, tex, t: 0 }; s.sp.renderOrder = 20; nums.push(s); }
    const g = s.cv.getContext('2d'); g.clearRect(0, 0, 128, 64);
    g.font = `900 ${kind === 'crit' ? 46 : 38}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.fillStyle = kind === 'crit' ? '#ffd23f' : kind === 'shield' ? '#7fd4ff' : '#ffffff'; const txt = String(Math.round(amount)); g.strokeText(txt, 64, 34); g.fillText(txt, 64, 34);
    s.tex.needsUpdate = true; s.sp.position.copy(p).add(_w.set((Math.random() - 0.5) * 0.4, 0.2, (Math.random() - 0.5) * 0.4)); s.t = 0.9; s.vy = 1.6;
    s.sp.scale.set(kind === 'crit' ? 1.1 : 0.8, kind === 'crit' ? 0.55 : 0.4, 1); scene.add(s.sp);
  }

  // ---- entities, zones, hits ------------------------------------------------------------------------------------------------------------------------
  const zoneGeo = new THREE.IcosahedronGeometry(1, 1);
  function entityOf(obj) { for (let x = obj; x; x = x.parent) if (x.userData.__combat) return x.userData.__combat; return null; }
  function zoneOf(obj, ent) { for (let x = obj; x && x !== ent.object.parent; x = x.parent) if (x.userData.__zone) return x.userData.__zone; return ent.zones.body; }
  C.addEntity = (object, a = {}) => {
    object.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(object), inv = object.matrixWorld.clone().invert();
    const e = {
      object, team: a.team === undefined ? 'enemy' : a.team, maxHealth: a.health ?? 100, health: a.health ?? 100, armour: a.armour ?? 0, maxArmour: a.armour ?? 0, armourAbsorb: a.armourAbsorb ?? 0.6,
      shields: a.shields ?? 0, maxShields: a.shields ?? 0, shieldRegen: a.shieldRegen ?? 25, shieldDelay: a.shieldDelay ?? 3, shieldT: 0, alive: true, opts: a,
      local: box.getCenter(new THREE.Vector3()).applyMatrix4(inv), radius: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2, height: box.max.y - box.min.y,
      zones: { body: { name: 'body', mult: 1 } }, quiet: 0, quietT: 0, deadT: 0,
    };
    object.userData.__combat = e;
    for (const z of a.zones || []) {
      const zone = { name: z.name, mult: z.mult ?? 1 }; e.zones[z.name] = zone;
      let target = z.object;
      if (!target && z.sphere) { target = new THREE.Mesh(zoneGeo, new THREE.MeshBasicMaterial({ visible: false })); target.position.fromArray(z.sphere); target.scale.setScalar(z.sphere[3]); object.add(target); }
      if (target) target.userData.__zone = zone;
    }
    e.center = (out = new THREE.Vector3()) => out.copy(e.local).applyMatrix4(object.matrixWorld);
    e.damage = (amount, info = {}) => {
      if (!e.alive || amount <= 0) return 0;
      const zone = info.zone || e.zones.body, mult = info.mult ?? zone.mult;
      let amt = amount * mult; const total = amt; let shield = 0;
      if (e.shields > 0) { shield = Math.min(e.shields, amt); e.shields -= shield; amt -= shield; }
      if (e.armour > 0 && amt > 0) { const ab = Math.min(e.armour, amt * e.armourAbsorb); e.armour -= ab; amt -= ab; }
      e.health -= amt; e.shieldT = e.shieldDelay;
      const killed = e.health <= 0;
      const ev = { entity: e, amount: total, health: Math.max(0, e.health), zone: zone.name, mult, crit: mult > 1, shield, point: info.point || e.center(), dir: info.dir || null,
        weapon: info.weapon || null, source: info.source || null, type: info.type || 'bullet', impulse: info.impulse || null, killed };
      if (info.quiet) { e.quiet += total; e.quietCrit = e.quietCrit || mult > 1; } else number(ev.point, total, mult > 1 ? 'crit' : shield >= total ? 'shield' : 'hit');
      emit('hit', ev);
      if (killed) die(e, ev);
      return total;
    };
    e.heal = (n) => { if (e.alive) e.health = Math.min(e.maxHealth, e.health + n); return e; };
    e.kill = (info = {}) => e.damage(e.health + e.armour + e.shields + 1, { ...info, mult: 1 });
    e.revive = () => { e.alive = true; e.health = e.maxHealth; e.armour = e.maxArmour; e.shields = e.maxShields; object.visible = true; return e; };
    e.knockback = (v) => {
      if (a.body?.body?.isDynamic?.()) { const m = a.body.body.mass(); a.body.body.applyImpulse({ x: v.x * m, y: v.y * m, z: v.z * m }, true); }
      else if (a.controller) a.controller.push(v);
      a.onKnockback?.(v, e);
    };
    e.remove = () => { const i = entities.indexOf(e); if (i >= 0) entities.splice(i, 1); delete object.userData.__combat; };
    entities.push(e); return e;
  };
  function die(e, ev) {
    e.alive = false; e.health = 0; e.deadT = e.opts.respawn || 0;
    emit('kill', ev); e.opts.onDeath?.(e, ev);
  }
  // nearest thing a ray meets: the world (physics or obstacle meshes) or a live, hostile entity's zone
  const targets = [];
  // world colliders only: characters and entities are hit through their meshes (zones), and a shot never stops inside the shooter's own capsule
  const worldOnly = { filter: (en) => !en || (en.type !== 'character' && !(en.object && entityOf(en.object))) };
  C.raycast = (origin, dir, range = 1000, q = {}) => {
    let best = null;
    if (physics) {
      const h = physics.raycast(origin, dir, range, worldOnly);
      if (h) best = { point: h.point, normal: h.normal, distance: h.distance, entity: null, zone: null, object: h.object, entry: h.entry };
    }
    _ray.set(origin, _v.copy(dir).normalize()); _ray.far = best ? best.distance : range;
    if (!physics && o.obstacles.length) { const h = _ray.intersectObjects(o.obstacles, true)[0]; if (h) { best = { point: h.point, normal: faceNormal(h), distance: h.distance, entity: null, zone: null, object: h.object }; _ray.far = h.distance; } }
    targets.length = 0;
    for (const e of entities) if (e.alive && e !== q.ignore && hostile(q.team, e.team) && e.object.visible) targets.push(e.object);
    const h = targets.length ? _ray.intersectObjects(targets, true)[0] : null;
    if (h) { const e = entityOf(h.object); best = { point: h.point, normal: faceNormal(h), distance: h.distance, entity: e, zone: zoneOf(h.object, e), object: h.object }; }
    return best;
  };
  function faceNormal(h) { return h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : _ray.ray.direction.clone().negate(); }

  // ---- explosions, destructibles ------------------------------------------------------------------------------------------------------------
  C.explode = (pos, a = {}) => {
    const r = a.radius ?? 5, dmg = a.damage ?? 100, imp = a.impulse ?? 10, fo = a.falloff ?? 1, cover = a.cover ?? 0, p = pos.clone(), hits = [];
    for (const e of [...entities]) {
      if (!e.alive || !hostile(a.team, e.team) && e !== a.owner) continue;
      const c = e.center(new THREE.Vector3()), d = Math.max(0, c.distanceTo(p) - e.radius * 0.5);
      if (d > r) continue;
      let f = Math.pow(1 - d / r, fo) * (e === a.owner ? a.selfDamage ?? 0.35 : 1);
      if (covered(p, e, c)) f *= cover;
      if (f <= 0) continue;
      const dir = c.clone().sub(p); dir.y = Math.max(dir.y, 0) + 0.5; dir.normalize();
      const amount = e.damage(dmg * f, { type: 'explosion', point: c.clone().setY(c.y + e.height * 0.3), dir, source: a.owner, impulse: dir.clone().multiplyScalar(imp * f) });
      e.knockback(dir.multiplyScalar(imp * f)); hits.push({ entity: e, amount });
    }
    if (physics) for (const en of physics.overlap({ ball: r }, p)) {                         // loose physics bodies get thrown too
      if (en.type !== 'dynamic' || !en.body || (en.object && entityOf(en.object))) continue;
      const t = en.body.translation(); _v.set(t.x - p.x, t.y - p.y + 0.5, t.z - p.z); const f = (1 - Math.min(1, _v.length() / r)) * (en.debris ? 0.35 : 1); _v.normalize().multiplyScalar(imp * f * en.body.mass());
      en.body.applyImpulse({ x: _v.x, y: _v.y, z: _v.z }, true);
    }
    // the look: particles, a light, sparks, a ring of hot streaks
    if (boom) { boom.moveTo(p); boom.burst(); }
    if (xLight) { xLight.position.copy(p).y += 1; xLight.intensity = 260 * (r / 5); xLight.distance = r * 6; }
    sparks(p, 26, null, [9, 4, 1.2], 14);
    if (camera && o.shake) o.shake(Math.max(0, 1 - camera.position.distanceTo(p) / (r * 5)));
    emit('explode', { position: p, radius: r, owner: a.owner || null, hits });
    return hits;
  };
  function covered(p, e, c) {
    for (const yo of [0, e.height * 0.35]) {
      _w.copy(c); _w.y += yo; _v.subVectors(_w, p); const d = _v.length(); if (d < 0.3) return false;
      let blocked = false;
      if (physics) blocked = !!physics.raycast(p, _v, d - 0.2, worldOnly);
      else if (o.obstacles.length) { _ray.set(p, _v.normalize()); _ray.far = d - 0.2; blocked = _ray.intersectObjects(o.obstacles, true).length > 0; }
      if (!blocked) return false;
    }
    return true;
  }
  C.addDestructible = (object, a = {}) => {
    const e = C.addEntity(object, { team: null, health: 30, ...a, onDeath: (en, ev) => { a.onDeath?.(en, ev); shatter(en, a, ev); } });
    e.destructible = true; return e;
  };
  function shatter(e, a, ev) {
    const obj = e.object, n = a.pieces ?? 3, life = a.debrisLife ?? 5, from = ev.point || e.center();
    obj.updateWorldMatrix(true, true);
    obj.traverse((m) => {
      if (!m.isMesh || !m.visible || m.userData.__zone) return;
      const bb = new THREE.Box3().setFromObject(m), size = bb.getSize(new THREE.Vector3()).divideScalar(n);
      const geo = new THREE.BoxGeometry(size.x * 0.92, size.y * 0.92, size.z * 0.92);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) {
        if (debris.length > 240) break;
        const piece = new THREE.Mesh(geo, m.material); piece.castShadow = true;
        piece.position.set(bb.min.x + size.x * (i + 0.5), bb.min.y + size.y * (j + 0.5), bb.min.z + size.z * (k + 0.5));
        piece.scale.setScalar(0.6 + Math.random() * 0.5); scene.add(piece);
        const v = piece.position.clone().sub(from).setY(0).normalize().multiplyScalar(2 + Math.random() * 4); v.y = 2 + Math.random() * 4;
        if (a.explode) v.multiplyScalar(1.8);
        const d = { mesh: piece, v, spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(12), t: life, floor: bb.min.y, entry: null };
        if (physics) { d.entry = physics.add(piece, { type: 'dynamic', shape: 'box', density: 0.6 }); d.entry.debris = true; d.entry.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true); d.entry.body.setAngvel({ x: d.spin.x, y: d.spin.y, z: d.spin.z }, true); }
        debris.push(d);
      }
    });
    obj.visible = false;
    if (a.body && physics) physics.remove(a.body);
    e.remove();
    emit('break', { entity: e, position: from });
    if (a.explode) pending.push({ t: a.explode.delay ?? 0.15, fn: () => C.explode(e.center(new THREE.Vector3()), { ...a.explode, owner: ev.source, team: null }) });
  }

  // ---- melee -----------------------------------------------------------------------------------------------------------------------------------
  const arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  C.melee = (a = {}) => {
    const s = { a, t: 0, phase: 'windup', hits: new Set(), windup: a.windup ?? 0.08, active: a.active ?? 0.14, recovery: a.recovery ?? 0.25, range: a.range ?? 2.2, arc: (a.arc ?? 110) * D2R };
    s.mesh = new THREE.Mesh(new THREE.RingGeometry(s.range * 0.55, s.range, 24, 1, -s.arc / 2 + Math.PI / 2, s.arc).rotateX(-Math.PI / 2), arcMat.clone());
    s.mesh.renderOrder = 12; scene.add(s.mesh);
    swings.push(s); return s;
  };
  const val = (x) => (typeof x === 'function' ? x() : x);
  function updateSwing(s, dt) {
    s.t += dt;
    const { a } = s, org = val(a.origin), dir = _u.copy(val(a.dir)); dir.y = 0; dir.normalize();
    s.phase = s.t < s.windup ? 'windup' : s.t < s.windup + s.active ? 'active' : s.t < s.windup + s.active + s.recovery ? 'recovery' : 'done';
    s.mesh.position.copy(org); s.mesh.rotation.y = Math.atan2(-dir.x, -dir.z);       // the arc mesh opens toward its local -Z
    s.mesh.material.opacity = s.phase === 'active' ? 0.55 : s.phase === 'recovery' ? 0.55 * (1 - (s.t - s.windup - s.active) / s.recovery) : 0;
    if (s.phase !== 'active') return s.phase === 'done';
    for (const e of entities) {
      if (!e.alive || s.hits.has(e) || e === a.owner || !hostile(a.team, e.team)) continue;
      const c = e.center(_w); _v.subVectors(c, org); const dy = _v.y; _v.y = 0; const d = _v.length();
      if (d - e.radius > s.range || Math.abs(dy) > e.height * 0.5 + 1.2) continue;
      if (d > 0.05 && Math.acos(Math.min(1, _v.dot(dir) / d)) > s.arc / 2) continue;
      s.hits.add(e);
      const pt = c.clone().addScaledVector(_v.normalize(), -e.radius * 0.8), kb = dir.clone().multiplyScalar(a.knockback ?? 5); kb.y = 1.5;
      e.damage(a.damage ?? 50, { type: 'melee', point: pt, dir: dir.clone(), source: a.owner, weapon: a.weapon, impulse: kb }); e.knockback(kb);
      sparks(pt, 10, _v.clone().negate(), [8, 7, 5], 6);
    }
    return false;
  }

  // ---- weapons -------------------------------------------------------------------------------------------------------------------------------
  const projGeo = new THREE.SphereGeometry(1, 10, 8);
  C.weapon = (nameOrDef, a = {}) => {
    const base = typeof nameOrDef === 'string' ? WEAPONS[nameOrDef] : nameOrDef;
    if (!base) throw new Error(`combat.weapon: unknown weapon "${nameOrDef}" (${Object.keys(WEAPONS).join(', ')})`);
    const def = { rpm: 300, auto: false, mag: Infinity, reserve: Infinity, reload: 1.5, range: 200, spread: 0, bloom: 0, maxBloom: 0, bloomRecover: 6, recoil: [[0, 0]], recoilRecover: 6,
      pellets: 1, knockback: 0, color: [6, 3.6, 1.4], ...base, ...(a.def || {}) };
    for (const k of Object.keys(a)) if (k in def && !['team', 'owner'].includes(k)) def[k] = a[k];
    const g = { def, name: typeof nameOrDef === 'string' ? nameOrDef : def.name || def.kind, ammo: def.mag, reserve: def.reserve, state: 'ready', spread: def.spread, team: a.team ?? a.owner?.team ?? null,
      owner: a.owner || null, held: false, cool: 0, reloadT: 0, shot: 0, bloomV: 0, kick: { yaw: 0, pitch: 0 }, beam: null, beamTick: 0, ammoAcc: 0 };
    const aim = a.aim || (() => { const cam = camera; cam.updateMatrixWorld(); cam.getWorldDirection(_aimD); return { origin: _aimO.copy(cam.position), dir: _aimD }; });
    const muzzle = (out) => { if (a.muzzle) return a.muzzle.getWorldPosition(out); if (camera) return camera.localToWorld(out.set(0.22, -0.2, -0.6)); return out.copy(aim().origin); };
    g.trigger = (down) => { if (down && !g.held && !def.auto) g.semi = true; g.held = !!down; return g; };
    g.reload = () => {
      if (g.state === 'reloading' || g.ammo >= def.mag || g.reserve <= 0 || def.mag === Infinity) return false;
      g.state = 'reloading'; g.reloadT = def.reload; emit('reload', { weapon: g }); return true;
    };
    g.fire = () => {
      if (g.state === 'reloading' || g.cool > 0) return false;
      if (g.ammo <= 0) { if (!g.reload()) { g.state = 'empty'; emit('empty', { weapon: g }); } return false; }
      if (def.kind !== 'beam') { g.ammo--; g.cool = 60 / def.rpm; }
      const { origin, dir } = aim(); const mz = muzzle(new THREE.Vector3());
      if (def.kind === 'melee') C.melee({ origin: () => (a.aim ? aim().origin : (camera ? _mo.copy(camera.position).add(_mv.set(0, -0.6, 0)) : origin)), dir: () => aim().dir, owner: g.owner, team: g.team, weapon: g, ...def });
      else if (def.kind === 'hitscan') for (let i = 0; i < def.pellets; i++) hitscan(g, origin, spreadDir(dir, g.spread), mz);
      else if (def.kind === 'projectile') launch(g, origin, spreadDir(dir, g.spread), mz);
      else if (def.kind === 'chain') chain(g, origin, dir, mz);
      if (def.kind !== 'melee' && def.kind !== 'beam') muzzleFlash(mz, def.kind === 'chain' ? [2, 3, 9] : null);
      // recoil and bloom
      const rk = def.recoil[g.shot % def.recoil.length]; g.shot++;
      const ky = (rk[0] + (Math.random() - 0.5) * 0.2 * rk[1]) * D2R, kp = rk[1] * D2R;
      if (a.recoilTarget) { a.recoilTarget.yaw -= ky; a.recoilTarget.pitch += kp; g.kick.yaw += ky; g.kick.pitch += kp; }
      g.bloomV = Math.min(def.maxBloom, g.bloomV + def.bloom);
      emit('fire', { weapon: g, origin, dir });
      return true;
    };
    g.update = (dt) => {
      if (g.state === 'reloading') { g.reloadT -= dt; if (g.reloadT <= 0) { const n = Math.min(def.mag - g.ammo, g.reserve); g.ammo += n; if (g.reserve !== Infinity) g.reserve -= n; g.state = 'ready'; } }
      g.cool -= dt;
      g.bloomV = Math.max(0, g.bloomV - def.bloomRecover * dt); g.spread = def.spread + g.bloomV;
      if (a.recoilTarget && (g.kick.pitch || g.kick.yaw)) {                                // recover toward where you aimed, not past it
        const k = Math.min(1, def.recoilRecover * dt) * (g.held ? 0.3 : 1), dp = g.kick.pitch * k, dy = g.kick.yaw * k;
        a.recoilTarget.pitch -= dp; a.recoilTarget.yaw += dy; g.kick.pitch -= dp; g.kick.yaw -= dy;
      }
      if (def.kind === 'beam') return beamUpdate(g, dt, aim, muzzle);
      if ((g.held && def.auto) || g.semi) { if (g.fire() || g.state !== 'cooldown') g.semi = false; }
      if (g.state !== 'reloading') g.state = g.ammo <= 0 && g.reserve <= 0 ? 'empty' : g.cool > 0 ? 'cooldown' : 'ready';
      if (g.ammo <= 0 && g.reserve > 0 && g.state !== 'reloading' && g.cool <= 0) g.reload();
    };
    g.dispose = () => { const i = guns.indexOf(g); if (i >= 0) guns.splice(i, 1); };
    guns.push(g); return g;
  };
  const _aimO = new THREE.Vector3(), _aimD = new THREE.Vector3(), _mo = new THREE.Vector3(), _mv = new THREE.Vector3();
  function spreadDir(dir, deg) {
    const d = dir.clone().normalize(); if (!deg) return d;
    const r = Math.sqrt(Math.random()) * deg * D2R, t = Math.random() * Math.PI * 2;
    const side = _u.set(0, 1, 0).cross(d); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize(); const up = _w.crossVectors(d, side);
    return d.addScaledVector(side, Math.cos(t) * Math.tan(r)).addScaledVector(up, Math.sin(t) * Math.tan(r)).normalize();
  }
  function falloffScale(def, d) { const f = def.falloff; if (!f) return 1; return d <= f[0] ? 1 : d >= f[1] ? f[2] : 1 - (1 - f[2]) * (d - f[0]) / (f[1] - f[0]); }
  function muzzleFlash(p, color) {
    flash.position.copy(p); flash.visible = true; flashT = 0.05; flash.material.rotation = Math.random() * 6.28; flash.scale.setScalar((0.16 + Math.random() * 0.08) * (camera ? Math.min(1, Math.max(0.35, p.distanceTo(camera.position))) / 0.6 : 1));
    flash.material.color.setRGB(...(color || [5, 3.6, 2]));
    if (mLight) { mLight.position.copy(p); mLight.intensity = 30; mLight.color.setRGB(...(color ? [0.5, 0.7, 1] : [1, 0.7, 0.4])); }
  }
  function impact(hit, dir, def, g, amount, type = 'bullet') {
    if (hit.entity) {
      const dealt = hit.entity.damage(amount, { zone: hit.zone, point: hit.point, dir, weapon: g, source: g?.owner, type, quiet: def.pellets > 1, impulse: def.knockback ? dir.clone().multiplyScalar(def.knockback) : null });
      if (def.knockback) hit.entity.knockback(_v.copy(dir).multiplyScalar(def.knockback));
      sparks(hit.point, 7, hit.normal, hit.zone && hit.zone.mult > 1 ? [9, 7, 2] : [7, 5, 3], 5);
      if (hit.entity.destructible || type === 'bullet') decal(hit, 0.11);
      return dealt;
    }
    sparks(hit.point, 6, hit.normal, def.color, 6); decal(hit);
    if (hit.entry?.type === 'dynamic' && hit.entry.body) hit.entry.body.applyImpulseAtPoint({ x: dir.x * 0.8, y: dir.y * 0.8, z: dir.z * 0.8 }, hit.point, true);
    return 0;
  }
  function hitscan(g, origin, dir, mz) {
    const def = g.def, hit = C.raycast(origin, dir, def.range, { team: g.team, ignore: g.owner });
    const end = hit ? hit.point : _v.copy(origin).addScaledVector(dir, def.range);
    tracer(mz, end, def.pellets > 1 ? 0.01 : 0.012, def.color, def.tracerSpeed ?? (def.pellets > 1 ? 160 : 220), def.pellets > 1 ? 3 : 7);
    if (hit) impact(hit, dir, def, g, def.damage * falloffScale(def, hit.distance));
  }
  function launch(g, origin, dir, mz) {
    const def = g.def, m = new THREE.Mesh(projGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...def.color), fog: false }));
    m.scale.setScalar(def.size ?? 0.1); m.position.copy(mz); scene.add(m);
    // fly from the muzzle toward the point the aim ray would hit, so the shot lands where the crosshair is
    const aimHit = C.raycast(origin, dir, def.range, { team: g.team, ignore: g.owner });
    const target = aimHit ? aimHit.point : origin.clone().addScaledVector(dir, Math.min(def.range, 60));
    const v = ballistic(mz, target, def.speed, 9.81 * (def.gravity ?? 0));
    projectiles.push({ g, def, m, v, life: def.life ?? 5, prev: mz.clone() });
  }
  const _seg = new THREE.Vector3();
  function ballistic(from, to, speed, g) {                             // the low arc that lands on `to` (45 degrees when out of reach)
    const d = to.clone().sub(from), dy = d.y; d.y = 0; const dx = d.length();
    if (g <= 0 || dx < 0.01) return to.clone().sub(from).normalize().multiplyScalar(speed);
    const v2 = speed * speed, disc = v2 * v2 - g * (g * dx * dx + 2 * dy * v2);
    const th = disc < 0 ? Math.PI / 4 : Math.atan2(v2 - Math.sqrt(disc), g * dx);
    return d.divideScalar(dx).multiplyScalar(Math.cos(th) * speed).setY(Math.sin(th) * speed);
  }
  function updateProjectile(p, dt) {
    p.life -= dt; p.prev.copy(p.m.position);
    p.v.y -= 9.81 * (p.def.gravity ?? 0) * dt; p.m.position.addScaledVector(p.v, dt);
    const seg = _seg.subVectors(p.m.position, p.prev), len = seg.length();
    const hit = len > 0 ? C.raycast(p.prev, seg, len, { team: p.g.team, ignore: p.g.owner }) : null;
    line(p.prev, p.m.position, (p.def.size ?? 0.1) * 1.4, p.def.color, 0.12).tail = 0;
    if (!hit && p.life > 0) return false;
    const at = hit ? hit.point.clone().addScaledVector(seg.normalize(), -0.1) : p.m.position.clone();
    if (hit) impact(hit, seg.clone().normalize(), p.def, p.g, p.def.damage, 'projectile');
    if (p.def.explode) C.explode(at, { ...p.def.explode, owner: p.g.owner, team: p.g.team });
    scene.remove(p.m); p.m.material.dispose();
    return true;
  }
  function beamUpdate(g, dt, aim, muzzle) {
    const def = g.def;
    const on = g.held && g.state !== 'reloading' && g.ammo > 0;
    if (g.state === 'reloading') return;
    if (!on) { if (g.ammo <= 0 && g.reserve > 0) g.reload(); g.state = g.ammo > 0 ? 'ready' : 'empty'; return; }
    g.state = 'firing';
    g.ammoAcc += def.ammoPerSecond * dt; const used = Math.floor(g.ammoAcc); g.ammo -= used; g.ammoAcc -= used; if (g.ammo < 0) g.ammo = 0;
    const { origin, dir } = aim(), mz = muzzle(new THREE.Vector3());
    const hit = C.raycast(origin, dir, def.range, { team: g.team, ignore: g.owner }), end = hit ? hit.point : origin.clone().addScaledVector(dir, def.range);
    const fl = 0.8 + Math.random() * 0.4;
    const b1 = line(mz, end, 0.07 * fl, def.color.map((x) => x * 0.35), dt * 1.5), b2 = line(mz, end, 0.022 * fl, def.color.map((x) => x * 1.4), dt * 1.5); b1.tail = b2.tail = 1; b1.px = 0.014; b2.px = 0.005;
    if (mLight) { mLight.position.copy(mz); mLight.intensity = 18 * fl; mLight.color.setRGB(0.5, 0.8, 1); }
    flash.position.copy(mz); flash.visible = true; flashT = 0.03; flash.scale.setScalar(0.12 * fl); flash.material.color.setRGB(1.5, 3, 8);
    if (hit) {
      if (hit.entity) { hit.entity.damage(def.dps * dt, { zone: hit.zone, point: hit.point, dir, weapon: g, source: g.owner, type: 'beam', quiet: true }); if (def.knockback) hit.entity.knockback(_v.copy(dir).multiplyScalar(def.knockback * dt)); }
      if ((g.beamTick -= dt) <= 0) { g.beamTick = 0.05; sparks(hit.point, 3, hit.normal, def.color, 5); }
    }
  }
  function bolt(a, b, color, w = 0.012) {
    const n = Math.max(3, Math.ceil(a.distanceTo(b) / 1.2)); let p = a.clone();
    const dir = _u.subVectors(b, a), len = dir.length(); dir.normalize();
    for (let i = 1; i <= n; i++) {
      const q = a.clone().addScaledVector(dir, (len * i) / n);
      if (i < n) q.add(_w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(Math.min(0.9, len / n * 0.5) * Math.min(1, (len * i) / n / 3))); // calm near the hand
      const c1 = line(p, q, w, color, 0.18), c2 = line(p, q, w * 2.5, color.map((x) => x * 0.2), 0.18); c1.tail = c2.tail = 1; c1.px = 0.004; c2.px = 0.012; p = q;
    }
  }
  function chain(g, origin, dir, mz) {
    const def = g.def, hit = C.raycast(origin, dir, def.range, { team: g.team, ignore: g.owner });
    const first = hit ? hit.point : origin.clone().addScaledVector(dir, def.range);
    bolt(mz, first, def.color);
    if (!hit) return;
    if (!hit.entity) { impact(hit, dir, def, g, 0); return; }
    let cur = hit.entity, from = hit.point, dmg = def.damage; const done = new Set([cur]);
    impact(hit, dir, def, g, dmg, 'chain');
    for (let k = 0; k < (def.chains ?? 3); k++) {
      dmg *= def.chainFalloff ?? 0.75; const cc = cur.center(new THREE.Vector3());
      let best = null, bd = def.chainRange ?? 8;
      for (const e of entities) {
        if (!e.alive || done.has(e) || e === g.owner || !hostile(g.team, e.team)) continue;
        const d = e.center(_v).distanceTo(cc); if (d < bd && !covered(cc, e, e.center(new THREE.Vector3()))) { bd = d; best = e; }
      }
      if (!best) break;
      const to = best.center(new THREE.Vector3()); bolt(from, to, def.color, 0.012);
      best.damage(dmg, { point: to, dir: to.clone().sub(from).normalize(), weapon: g, source: g.owner, type: 'chain' }); sparks(to, 6, null, def.color, 4);
      done.add(best); cur = best; from = to;
    }
  }

  // ---- the frame -------------------------------------------------------------------------------------------------------------------------------
  C.update = (dt, cam) => {
    if (cam) camera = cam;
    camera?.updateMatrixWorld();
    for (const g of guns) g.update(dt);
    for (let i = projectiles.length - 1; i >= 0; i--) if (updateProjectile(projectiles[i], dt)) projectiles.splice(i, 1);
    for (let i = swings.length - 1; i >= 0; i--) if (updateSwing(swings[i], dt)) { const s = swings[i]; scene.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose(); swings.splice(i, 1); }
    for (let i = pending.length - 1; i >= 0; i--) if ((pending[i].t -= dt) <= 0) { const f = pending[i].fn; pending.splice(i, 1); f(); }
    for (const e of entities) {
      if (e.alive && e.maxShields && (e.shieldT -= dt) <= 0) e.shields = Math.min(e.maxShields, e.shields + e.shieldRegen * dt);
      if (e.quiet && (e.quietT -= dt) <= 0) { number(e.center(_v).setY(_v.y + e.height * 0.3), e.quiet, e.quietCrit ? 'crit' : 'hit'); e.quiet = 0; e.quietCrit = false; e.quietT = 0.25; } else if (!e.quiet) e.quietT -= dt;
      if (!e.alive && e.deadT > 0 && (e.deadT -= dt) <= 0) e.revive();
    }
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i]; d.t -= dt;
      if (!d.entry) {
        d.v.y -= 9.81 * dt; d.mesh.position.addScaledVector(d.v, dt); d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt; d.mesh.rotation.z += d.spin.z * dt;
        if (d.mesh.position.y < d.floor + 0.05) { d.mesh.position.y = d.floor + 0.05; d.v.y *= -0.3; d.v.x *= 0.6; d.v.z *= 0.6; d.spin.multiplyScalar(0.6); }
      }
      if (d.t < 0.6) d.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 4));
      if (d.t <= 0) { scene.remove(d.mesh); if (d.entry) physics.remove(d.entry); debris.splice(i, 1); }
    }
    for (const s of nums) if (s.t > 0) { s.t -= dt; s.sp.position.y += s.vy * dt; s.vy *= 1 - 2 * dt; s.sp.material.opacity = Math.min(1, s.t * 3); if (s.t <= 0) scene.remove(s.sp); }
    if (flashT > 0 && (flashT -= dt) <= 0) flash.visible = false;
    if (mLight) { mLight.intensity *= Math.exp(-dt * 30); xLight.intensity *= Math.exp(-dt * 5); }
    if (boom) boom.update(dt, camera);
    drawLines(dt, camera);
  };
  C.stats = () => ({ lines: lines.length, projectiles: projectiles.length, debris: debris.length, entities: entities.length, numbers: nums.filter((n) => n.t > 0).length });
  C.dispose = () => {
    for (const m of [lmesh, flash, mLight, xLight, ...decals, ...nums.map((n) => n.sp), ...projectiles.map((p) => p.m), ...debris.map((d) => d.mesh)]) if (m) m.removeFromParent();
    lgeo.dispose(); lmesh.material.dispose(); flash.material.dispose(); decalGeo.dispose(); decalMat.dispose(); projGeo.dispose(); zoneGeo.dispose(); boom?.dispose();
    for (const n of nums) { n.tex.dispose(); n.sp.material.dispose(); }
    guns.length = entities.length = projectiles.length = debris.length = 0;
  };
  return C;
}
