/**
 * lens-graphics/gear.js: what a rider stands on and holds, fitted to a figure: skis with bindings and ski poles with baskets, for three.js r160 and later.
 *
 * The gear is real geometry (a ski has a camber-free flat body, an up-turned tip and tail, a binding plate with a toe piece and a heel piece, a stripe; a pole has a grip, a strap, a shaft and a basket)
 * with lens PBR materials when you give a materials object (shell.mats), plain colours when you do not. It is a child of the figure's object, so it moves, leans and tilts with the rider;
 * the poles hang from the figure's hands. Use it with figure.js and its 'glide' pose (state 'glide', driven by slide.js). Skis come with poles; a snowboard has bindings with straps; a skateboard has a deck with grip tape, trucks and four wheels.
 *
 *   import { createGear } from 'lens-graphics/gear.js';
 *   const skier = createFigure({ scene, kind: 'human', outfit: { jacket: true, trousers: true, boots: true, hat: 'skiHelmet', goggles: true } });
 *   const gear = createGear(skier, { kind: 'skis', poles: true, colors: { ski: '#d7322b', stripe: '#f4f4f0' }, materials: shell.mats });
 *   // every frame: skier.update(dt, { state: 'glide', glide: { lean: rider.lean, crouch: rider.crouch, air: rider.grounded ? 0 : 1, kind: 'ski' } }); gear.update(dt, { crouch: rider.crouch, air: rider.grounded ? 0 : 1 });
 *
 * API: createGear(figure, { kind: 'skis' | 'snowboard' | 'skateboard' (the board kinds stand the figure sideways: give the figure's glide pose kind 'snowboard' | 'skate'), poles: true, length: 1.55 (metres: skis; poles follow the figure's height), width: 0.085, stance: 0.115 (metres from the middle to each foot),
 *   colors: { ski: '#d7322b', stripe: '#f4f4f0', binding: '#1c1f24', pole: '#2b3138', basket: '#d7322b', grip: '#1c1f24' }, materials (createMaterials object: PBR plastic and metal), lift: 0.016 (metres the boot sits above the snow: ski thickness plus binding) })
 *   heightAt ((x, z) => y: where released gear comes to rest; the figure's own height when missing) ->
 *   { object (Group), skis ([Mesh, Mesh]), poles ([Group, Group] | []), update(dt, { crouch, air }) (the poles swing back as the rider tucks, tip up in the air), setColors(colors),
 *   release(rider) or release(rider.velocity) (a wipeout: skis and poles come off with the rider's VELOCITY { x, z } in m/s (capped at 45), never its position, fly on, tumble and slide to rest on the snow of the top scene), reset() (back on the rider: call it with the restart), released (bool), dispose() }.
 */
import * as THREE from 'three';

const _qf = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _d = new THREE.Vector3(), _y = new THREE.Vector3(0, -1, 0);
const COLORS = { ski: '#d7322b', stripe: '#f4f4f0', binding: '#1c1f24', pole: '#2b3138', basket: '#d7322b', grip: '#1c1f24', wheel: '#f2eadb', truck: '#a9aeb5' };
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** A ski lofted from rows along its length: half-width with a sidecut, lift for the up-turned tip and tail, a flat top and bottom, closed sides and ends (watertight, smooth normals along the length). */
function skiGeometry(L, W, T, o = {}) {
  const rows = 48, tipL = L * (o.tip ?? 0.12), tailL = L * (o.tail ?? 0.06), pos = [], idx = [], rise = o.rise ?? 0.05, tailRise = o.tailRise ?? 0.022, waist = o.waist ?? 0.15;
  for (let i = 0; i <= rows; i++) {
    const u = i / rows, z = -L / 2 + u * L, mid = 1 - Math.min(1, Math.abs(z) / (L * 0.42)) ** 2;
    const half = (W / 2) * (1 - waist * mid) * (u > 0.97 ? 1 - (u - 0.97) / 0.03 * 0.5 : u < 0.03 ? 1 - (0.03 - u) / 0.03 * 0.5 : 1);                // narrower at the waist, rounded at the ends
    const front = z - (L / 2 - tipL), back = -z - (L / 2 - tailL), lift = front > 0 ? (front / tipL) ** 2 * L * rise : back > 0 ? (back / tailL) ** 2 * L * tailRise : 0;
    const camber = 0.012 * (1 - (z / (L * 0.5)) ** 2) * 0.0;
    pos.push(-half, lift + camber, z, half, lift + camber, z, -half, lift + camber + T, z, half, lift + camber + T, z);   // bottom-left, bottom-right, top-left, top-right
  }
  for (let i = 0; i < rows; i++) { const a = i * 4, b = (i + 1) * 4;
    idx.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);   // top
    idx.push(a + 1, b + 1, a, a, b + 1, b);              // bottom
    idx.push(a, b, a + 2, a + 2, b, b + 2);              // left side
    idx.push(a + 3, b + 3, a + 1, a + 1, b + 3, b + 1);  // right side
  }
  idx.push(0, 2, 1, 1, 2, 3); const e = rows * 4; idx.push(e + 1, e + 3, e, e, e + 3, e + 2);  // end caps
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function createGear(figure, opts = {}) {
  if (!figure || !figure.object) throw new Error('createGear needs a figure (createFigure result)');
  const kind = opts.kind || 'skis'; if (!['skis', 'snowboard', 'skateboard'].includes(kind)) throw new Error(`createGear: unknown kind "${kind}" (kinds: skis, snowboard, skateboard)`);
  const D = { skis: { poles: true, length: 1.55, width: 0.085, stance: 0.115 }, snowboard: { poles: false, length: 1.52, width: 0.27, stance: 0 }, skateboard: { poles: false, length: 0.82, width: 0.21, stance: 0 } }[kind];
  const o = { ...D, lift: 0.016, ...opts }; const colors = { ...COLORS, ...(opts.colors || {}) };
  const mats = opts.materials && typeof opts.materials.get === 'function' ? opts.materials : null;
  const mk = (name, hex, rough = 0.5, metal = 0) => { let m = null; try { m = mats ? mats.get(name, { color: new THREE.Color(hex).getHex() }) : null; } catch (_) { m = null; } if (!m) m = new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal }); return m; };
  const M = {};
  const build = () => { M.ski = mk('plastic', colors.ski, 0.35); M.stripe = new THREE.MeshStandardMaterial({ color: colors.stripe, roughness: 0.4 }); M.binding = mk('plastic', colors.binding, 0.55);
    M.pole = mk('metal_painted', colors.pole, 0.4, 0.5); M.basket = mk('plastic', colors.basket, 0.6); M.grip = mk('rubber', colors.grip, 0.9);
    M.wheel = mk('plastic', colors.wheel, 0.45); M.truck = mk('metal_painted', colors.truck, 0.35, 0.7); };
  build();
  const object = new THREE.Group(); object.name = 'gear:skis'; figure.object.add(object);
  const geo = []; const own = (g) => { geo.push(g); return g; };
  const skis = []; let stack = 0.06;
  if (kind === 'skis') {
    for (const s of [1, -1]) {
      const ski = new THREE.Mesh(own(skiGeometry(o.length, o.width, 0.014)), M.ski); ski.castShadow = true; ski.position.set(s * o.stance, 0.0, o.length * 0.08); ski.name = s > 0 ? 'ski:left' : 'ski:right';
      const stripe = new THREE.Mesh(own(new THREE.BoxGeometry(o.width * 0.28, 0.003, o.length * 0.6)), M.stripe); stripe.position.set(0, 0.0155, o.length * 0.04); ski.add(stripe);
      const plate = new THREE.Mesh(own(new THREE.BoxGeometry(o.width * 0.95, 0.012, 0.3)), M.binding); plate.position.set(0, 0.020, -o.length * 0.08); ski.add(plate);
      const toe = new THREE.Mesh(own(new THREE.BoxGeometry(o.width * 0.8, 0.03, 0.06)), M.binding); toe.position.set(0, 0.036, -o.length * 0.08 + 0.13); ski.add(toe);
      const heel = new THREE.Mesh(own(new THREE.BoxGeometry(o.width * 0.8, 0.034, 0.05)), M.binding); heel.position.set(0, 0.038, -o.length * 0.08 - 0.15); ski.add(heel);
      object.add(ski); skis.push(ski);
    }
  } else if (kind === 'snowboard') {
    stack = 0.075;
    const board = new THREE.Mesh(own(skiGeometry(o.length, o.width, 0.02, { tip: 0.1, tail: 0.1, rise: 0.045, tailRise: 0.04, waist: 0.1 })), M.ski); board.castShadow = true; board.name = 'snowboard'; board.position.set(0, 0, 0);
    const stripe = new THREE.Mesh(own(new THREE.BoxGeometry(o.width * 0.5, 0.003, o.length * 0.55)), M.stripe); stripe.position.set(0, 0.0215, 0); board.add(stripe);
    for (const [z, yaw] of [[0.27, 0.26], [-0.27, -0.12]]) {                                                   // the bindings, turned a little from straight across
      const bind = new THREE.Group(); bind.position.set(0, 0.02, z); bind.rotation.y = yaw; board.add(bind);
      const base = new THREE.Mesh(own(new THREE.BoxGeometry(0.2, 0.025, 0.18)), M.binding); base.position.y = 0.0125; bind.add(base);
      for (const sx of [-1, 1]) { const wing = new THREE.Mesh(own(new THREE.BoxGeometry(0.02, 0.07, 0.17)), M.binding); wing.position.set(sx * 0.1, 0.045, 0); bind.add(wing); }
      const strap = new THREE.Mesh(own(new THREE.BoxGeometry(0.21, 0.018, 0.045)), M.grip); strap.position.set(0, 0.072, 0.03); bind.add(strap);
      const back = new THREE.Mesh(own(new THREE.BoxGeometry(0.17, 0.14, 0.02)), M.binding); back.position.set(0, 0.095, -0.085); back.rotation.x = -0.18; bind.add(back);
    }
    object.add(board); skis.push(board);
  } else {
    stack = 0.1;
    const deck = new THREE.Mesh(own(skiGeometry(o.length, o.width, 0.014, { tip: 0.16, tail: 0.16, rise: 0.09, tailRise: 0.08, waist: 0 })), M.ski); deck.castShadow = true; deck.name = 'skateboard'; deck.position.set(0, 0.075, 0);
    const tape = new THREE.Mesh(own(new THREE.BoxGeometry(o.width * 0.96, 0.003, o.length * 0.68)), M.grip); tape.position.set(0, 0.0155, 0); deck.add(tape);
    for (const z of [0.25, -0.25]) {
      const truck = new THREE.Mesh(own(new THREE.BoxGeometry(0.13, 0.025, 0.05)), M.truck); truck.position.set(0, -0.03, z); deck.add(truck);
      const axle = new THREE.Mesh(own(new THREE.CylinderGeometry(0.007, 0.007, 0.19, 8)), M.truck); axle.rotation.z = Math.PI / 2; axle.position.set(0, -0.045, z); deck.add(axle);
      for (const sx of [-1, 1]) { const wheel = new THREE.Mesh(own(new THREE.CylinderGeometry(0.03, 0.03, 0.036, 20)), M.wheel); wheel.rotation.z = Math.PI / 2; wheel.position.set(sx * 0.1, -0.045, z); deck.add(wheel); }
    }
    object.add(deck); skis.push(deck);
  }
  // the boots must stand on the bindings: the figure's feet are at y 0, the skis put them 0.03 m up
  const poles = [];
  if (o.poles) for (const side of ['left', 'right']) {
    const hand = typeof figure.hand === 'function' ? figure.hand(side) : null; if (!hand) continue;
    const h = (figure.height || 1.75) * 0.63, pole = new THREE.Group(); pole.name = 'pole:' + side;
    const shaft = new THREE.Mesh(own(new THREE.CylinderGeometry(0.0085, 0.0095, h, 8)), M.pole); shaft.position.y = -h / 2 + 0.1; shaft.castShadow = true; pole.add(shaft);
    const grip = new THREE.Mesh(own(new THREE.CylinderGeometry(0.0165, 0.0155, 0.15, 10)), M.grip); grip.position.y = 0.04; pole.add(grip);
    const basket = new THREE.Mesh(own(new THREE.CylinderGeometry(0.04, 0.012, 0.012, 14)), M.basket); basket.position.y = -h + 0.18; pole.add(basket);
    const tip = new THREE.Mesh(own(new THREE.ConeGeometry(0.009, 0.05, 6)), M.pole); tip.position.y = -h + 0.1 - 0.02; tip.rotation.x = Math.PI; pole.add(tip);
    pole.userData.side = side === 'left' ? 1 : -1; hand.add(pole); poles.push(pole);
  }
  // a wipeout: the gear leaves the rider, keeps its speed, tumbles and slides to rest (reset() puts it back)
  const loose = []; let released = false; const home = new Map();
  const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
  // release(rider | rider.velocity): the rider's velocity, capped at what a rider reaches (a position passed by mistake must not fire the skis off at hundreds of m/s: alpine leg 8,
  // 2026-12-07), and the gear lands in the top scene, not on a rig the figure rides (leg 7's skier rode one: the "loose" skis would have ridden along).
  const MAX_V = 45;
  const release = (arg = {}) => {
    if (released) return; released = true;
    let scene = figure.object.parent; if (!scene) return; while (scene.parent) scene = scene.parent;
    const src = arg && arg.velocity && typeof arg.velocity === 'object' ? arg.velocity : (arg || {});
    let vx = Number(src.x) || 0, vz = Number(src.z) || 0; const sp0 = Math.hypot(vx, vz); if (sp0 > MAX_V) { vx *= MAX_V / sp0; vz *= MAX_V / sp0; }
    const v = { x: vx, z: vz };
    const parts = [...skis, ...poles]; let k = 0;
    for (const m of parts) {
      home.set(m, { parent: m.parent, position: m.position.clone(), quaternion: m.quaternion.clone(), scale: m.scale.clone() });
      m.updateWorldMatrix(true, false); m.matrixWorld.decompose(wp, wq, ws); m.removeFromParent(); m.position.copy(wp); m.quaternion.copy(wq); m.scale.copy(ws); scene.add(m);
      const sgn = (k++ % 2 ? 1 : -1), sp = 0.55 + 0.1 * k;
      loose.push({ m, vx: (v.x || 0) * sp + sgn * 1.6, vy: 2.2 + (k % 3) * 0.8, vz: (v.z || 0) * sp, wx: sgn * (3 + k), wy: sgn * 2, wz: (k % 3 - 1) * 4, rest: false, pole: poles.includes(m) });
    }
  };
  const reset = () => { for (const [m, h] of home) { m.removeFromParent(); h.parent.add(m); m.position.copy(h.position); m.quaternion.copy(h.quaternion); m.scale.copy(h.scale); } home.clear(); loose.length = 0; released = false; };
  const _e = new THREE.Euler(), _qq = new THREE.Quaternion(), _ax = new THREE.Vector3();
  const tumble = (dt) => {
    for (const L of loose) {
      if (L.rest) continue; const m = L.m; const ground = typeof o.heightAt === 'function' ? o.heightAt(m.position.x, m.position.z) : 0;
      L.vy -= 9.81 * dt; m.position.x += L.vx * dt; m.position.y += L.vy * dt; m.position.z += L.vz * dt;
      _ax.set(L.wx, L.wy, L.wz); const w = _ax.length(); if (w > 1e-4) { _qq.setFromAxisAngle(_ax.multiplyScalar(1 / w), w * dt); m.quaternion.premultiply(_qq); }
      const low = ground + (L.pole ? 0.02 : 0.02);
      if (m.position.y < low) { m.position.y = low; if (L.vy < -1) { L.vy = -L.vy * 0.22; L.wx *= 0.5; L.wy *= 0.5; L.wz *= 0.5; } else L.vy = 0; const f = Math.exp(-3.2 * dt); L.vx *= f; L.vz *= f; L.wx *= Math.exp(-6 * dt); L.wy *= Math.exp(-6 * dt); L.wz *= Math.exp(-6 * dt); if (Math.hypot(L.vx, L.vz) < 0.05 && Math.abs(L.vy) < 0.3) L.rest = true; }
    }
  };
  let tuck = 0, air = 0;
  const update = (dt, s = {}) => {
    if (released) { tumble(Math.min(0.05, Math.max(0, dt || 0))); return; }
    const k = 1 - Math.exp(-10 * Math.max(0, dt || 0)); tuck += (clamp(s.crouch ?? 0, 0, 1) - tuck) * k; air += (clamp(s.air ?? 0, 0, 1) - air) * k;
    if (poles.length) {
      figure.object.getWorldQuaternion(_qf); _f.set(0, 0, 1).applyQuaternion(_qf); _r.set(1, 0, 0).applyQuaternion(_qf); _u.set(0, 1, 0).applyQuaternion(_qf);
      for (const p of poles) {                                                                                       // each pole points down and back from the fist whatever the arm does (the anchor's own frame is not trusted)
        const sgn = p.userData.side, back = 0.32 + 0.3 * tuck + 0.4 * air, down = 1 - 0.35 * air;
        _d.copy(_f).multiplyScalar(-back).addScaledVector(_u, -down).addScaledVector(_r, sgn * 0.16).normalize();
        _qd.setFromUnitVectors(_y, _d); p.parent.getWorldQuaternion(_qp).invert(); p.quaternion.copy(_qp).multiply(_qd);
      }
    }
    if (kind === 'skis') for (const ski of skis) ski.rotation.x = -0.08 * air;                                                                     // the tips drop a little in flight
  };
  const setColors = (c = {}) => {                                                                                  // every mesh keeps its role (ski, stripe, binding, pole ...) and gets that role's new material
    const role = new Map(Object.entries(M).map(([k, v]) => [v, k])); Object.assign(colors, c); build();
    const all = [...skis, ...poles]; for (const root of all) root.traverse((m) => { if (m.isMesh) { const k = role.get(m.material); if (k && M[k]) m.material = M[k]; } });
  };
  const dispose = () => { if (released) reset(); object.removeFromParent(); poles.forEach((p) => p.removeFromParent()); geo.forEach((g) => g.dispose()); };
  return { object, kind, stack, skis, poles, update, setColors, release, reset, get released() { return released; }, dispose, colors };
}
