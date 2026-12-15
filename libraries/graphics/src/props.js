/**
 * lens-graphics/props.js: a large library of procedural world props, room furniture and world-dressing (80+ kinds, 3-6 variants each), for three.js r160 and later.
 *
 * Everything is built in code with lens materials (procedural PBR wood, painted / rusted / brushed metal, stone, marble, fabric... with wear, grime and
 * normal detail, triplanar so nothing stretches) and believable real-world sizes: crates, barrels, sacks, pallets, chests that open, lanterns and street
 * lights that come on at dusk (they read the sky), benches, market stalls with goods, carts, signs with lettering, boats that float on ocean.js, a campfire
 * with flames, smoke (particles.js) and flickering light, windmills that turn, fountains with running water, ruins, gravestones, tools, food, books, and
 * room furniture (sofas, beds, wardrobes, kitchens, bathrooms, lamps, rugs). createFurnitureSet furnishes a whole room or terrace in one call.
 * Each prop is merged to one mesh per material; createProps scatters thousands as InstancedMeshes (two levels of detail: full near, one-draw-call far,
 * culled beyond viewDistance). Line tools drape on terrain: paths and roads (with a mask grass can read), fences and walls, bridges, docks, stairs.
 *
 *   import { createProp, createProps, createPath, createFence, createBridge, propNames } from 'lens-graphics/props.js';
 *   const chest = createProp('chest', { renderer, sky, variant: 0 }); scene.add(chest.object); chest.open();   // world.add(chest) for collide.js
 *   const props = createProps({ renderer, scene, sky, heightAt, items: [
 *     { name: 'crate', count: 40, area: { x: 0, z: 0, radius: 30 } },                      // random variants, sizes, turns, on the ground
 *     { name: 'street_light', positions: [[4, 0], [4, 20]], rotation: Math.PI / 2 },
 *     { name: 'barrel', count: 200, area: 120, where: (x, z, y) => y > 1 } ] });
 *   const road = createPath({ scene, heightAt, points: [[0, 0], [40, 10], [90, 0]], width: 7, kind: 'road' });   // road.maskAt(x, z): 1 on it
 *   const fence = createFence({ scene, heightAt, points: [[0, 6], [40, 14]], kind: 'picket' });
 *   const lounge = createFurnitureSet({ renderer, scene, sky, kind: 'living', position: [4, 3.2, -2], rotation: 0, width: 5, depth: 4.2 });  // a room on a floor at y 3.2
 *   const pool = createFurnitureSet({ renderer, scene, sky, heightAt, kind: 'poolside', position: [0, 12], width: 10, depth: 3.5 });  // [x, z] + heightAt: on the ground
 *   world.add(props); world.add(lounge); world.add(chest);   // collide.js: sets and scatters are sources (collidersNear), a prop gives hints in its frame
 *   // every frame: props.update(dt, camera); lounge.update(dt, camera); pool.update(dt, camera); chest.update(dt);
 *
 * Kinds (propNames(category?) lists them; PROP_CATEGORIES maps category -> names): containers crate, barrel, sack, pallet, box, chest, bucket, pottery,
 *   basket, woodpile, haybale; lights lantern, lamp_post, street_light, torch; furniture bench, picnic_table, sun_lounger, parasol, chair, table, stool;
 *   sport slalom_pole (red / blue / green / yellow, two make a gate), pennant, finish_banner (chequered; `width` between its posts);
 *   market market_stall, cart, wheelbarrow, food, books; street sign, signpost, billboard, mailbox, bin, hydrant, traffic_cone, barrier, bollard;
 *   camp campfire, tent, fishing_gear, tool, weapon, weapon_rack; beach towel, surfboard, buoy, lifeguard_tower, beach_ball; boats rowboat, canoe,
 *   sailboat, motorboat; harbour mooring_bollard, anchor, rope_coil; landmarks well, windmill, water_tower, statue, fountain, column, arch,
 *   ruin_wall, gravestone; garden potted_plant, planter; interior sofa (3-seat, chesterfield, L corner, teak outdoor), armchair, coffee_table, bed, nightstand,
 *   wardrobe, bookshelf, desk, office_chair, kitchen_counter (sink run, cooker run with hood, island), fridge, tv, rug, floor_lamp, table_lamp, bathtub, toilet, sink.
 *   Common other words work (couch, lounger, umbrella, plant, lamp, bookcase, carpet, refrigerator, bath, basin...); an unknown name warns with the closest kinds.
 *   propInfo(name) -> { category, variants, size: [x, y, z] metres, interactive, dynamic }.
 *
 * createProp(name, opts) opts (all optional): renderer (gives lens PBR materials; once given it is remembered, without one plain materials are used),
 *   sky (createSky result: lamps glow and light at night), night (0..1 when no sky), seed (1), variant (seeded pick), scale (1), color (the variant's main
 *   colour: paint, fabric, hull), colors ({ wood, paint, fabric, stone, metal... } tint per material key), swap ({ wood: 'planks' }: a material key drawn with another
 *   lens name), materials (a createMaterials object to share; made once per renderer otherwise), pattern (0-15: cloth stripes of parasols, towels,
 *   awnings), text (lettering index: shop boards 0-7, finger posts, billboards 0-3), material ('marble' | 'stone' | 'bronze': statues; 'marble' | 'wood' | 'concrete' | 'stone': worktops), wear (0..1 baked wear), detail (1; 0.3 = the light far model), lights (true: real PointLights on lamps and fires),
 *   fire (true: campfire / torch particles), ocean (ocean.js result: boats and buoys float on it), shadows (true).
 * Returned: { object (Group), name, variant, colliders (collide.js hints in the object's frame: world.add(prop) works), mass (kg), body ({ shape: 'box' |
 *   'cylinder' | 'sphere', size, center }), size (Vector3), interactive ('open' | 'toggle' | null), open(), close(), toggle(), isOpen, setLit(on) (lamps),
 *   addToPhysics(physics, { type: 'dynamic' }) (physics.js: an invisible box/cylinder body that carries the prop, density from mass), update(dt), dispose() }.
 *
 * createProps({ scene, renderer, sky, heightAt ((x, z) => y, 0), items, seed (1), viewDistance (260 m), lodDistance (40 m: full model inside, one draw call
 *   beyond), shadows (true), maxLights (8: the nearest lit lamps / fires get real lights, the rest only glow), ocean, alignToSlope (false) }).
 *   An item: { name, count (when area), area (number = square side at 0,0 | { x, z, radius } | { minX, maxX, minZ, maxZ }), positions ([[x, z] | [x, y, z] |
 *   { x, z, y?, rotation?, scale?, variant? }]), where ((x, z, y) => bool), variant (number or array to pick from; default all), scale (number or [min, max]),
 *   rotation (radians; random when missing), spacing (0.6 m: minimum gap), y (height offset 0), align (lean with the slope), ...createProp options }.
 *   Returned: { object (Group), colliders (world hints: world.add(props)), collidersNear(x, z, r), instances ([{ name, variant, position, rotation, scale }]),
 *   dynamic (createProp results that animate: campfires, windmills, boats...), add(item), update(dt, camera), stats() -> { types, instances, near, far,
 *   drawCalls }, dispose() }.
 *
 * createFurnitureSet({ renderer, scene, sky, kind, position, rotation, width, depth, ... }) -> a createProps result (object, colliders, collidersNear, instances, update,
 *   stats, dispose) + kind, size [width, depth]. kind (FURNITURE_SETS): indoors 'living' | 'bedroom' | 'kitchen' | 'dining' | 'office' | 'bathroom', outdoors
 *   'patio' | 'poolside' | 'garden' | 'cafe' (also lounge, terrace, deck, pool, yard...). position: the area's centre, [x, floorY, z] on a floor (any storey) or
 *   [x, z] with heightAt (each piece on the ground). rotation (0: the back wall is at -Z, the open / door side at +Z). width, depth (metres; living 5 x 4.2, bedroom
 *   4 x 3.8, kitchen 4.4 x 4.4, dining 4.4 x 3.8, office 3.8 x 3.4, bathroom 3 x 2.6, patio 6 x 4.4, poolside 9 x 3.4, garden 6 x 5, cafe 7 x 5): pieces that do not
 *   fit are left out. door ('front' indoors, none outdoors | 'back' | 'left' | 'right' | an array | false: that wall's middle is kept clear), style ('classic': a
 *   chesterfield living room), color (sofa / duvet / cabinet / cushion colour), material (kitchen worktop), pattern (0-15 cushions), seed (another layout and
 *   palette), world (a collide.js world: the set adds itself), floorY, maxLights (2 indoors, 3 outdoors: real lights for the lamps at night), lodDistance (30).
 *   furnitureItems(kind, sameOptions) -> createProps items: many rooms in one createProps (one draw call per piece kind for a whole house):
 *   createProps({ renderer, scene, sky, items: [...furnitureItems('living', { position: [0, 0, 0] }), ...furnitureItems('bedroom', { position: [0, 3.2, 0] })] }).
 *   building.js createBuilding furnishes its own rooms; use sets for terraces, your own rooms, or a building made with furnish: false.
 * Quality: registers the settings.js knob 'props' (order 22): the full-model and view distances of every scatter shrink a step at a time when the game runs slow.
 * Mistakes warn once in the console with the fix: no renderer (plain colours), unknown prop or set names (closest ones listed), no scene, no heightAt, update
 *   without the camera, lamps with no sky.
 * Line tools (each returns { object, colliders, update?, dispose() } plus what is listed; scene: added to it; heightAt: ground, default y = 0):
 *   createPath({ points ([[x, z], ...] smoothed) | from, to, width (3 m; road 7), kind ('dirt' | 'gravel' | 'stone' | 'cobblestone' | 'boardwalk' | 'road'),
 *     heightAt, lift (0.03 m), markings (true on road), kerb (false) }) -> + maskAt(x, z) (1 on the path, 0 off: feed grass / foliage `where`),
 *     distanceTo(x, z), flatten(heightAt) (a ground function levelled under the path: give it to a terrain built afterwards), heightAt(x, z) (path surface).
 *   createFence({ points, kind ('picket' | 'rail' | 'stone' | 'hedge' | 'iron' | 'barbed' | 'wall'), height (by kind), heightAt, closed (false), color }).
 *   createBridge({ from, to ([x, z] or [x, y, z]), kind ('wooden' | 'rope' | 'stone' | 'steel'), width (3), heightAt }) -> + deckAt(x, z) (y or null).
 *   createDock({ position ([x, z]), heading (radians: the way it reaches out), length (18), width (3.2), heightAt, waterLevel (0), kind ('wood' | 'stone') }).
 *   createStairs({ from, to ([x, y, z]), width (1.6), kind ('stone' | 'wood' | 'log'), heightAt }).
 *   createRetainingWall({ points, height (1.6), kind ('stone' | 'concrete' | 'timber' | 'gabion'), heightAt }).
 *
 * API: createProp(name, { renderer, sky, materials: shell.mats, variant, seed, scale, color, colors, lights }) -> prop (a WRAPPER: place and add prop.object, not prop)
 *   prop: object (Group: prop.object.position.set(x, y, z); scene.add(prop.object)), name, variant, colliders (world.add(prop) works), mass, size (Vector3),
 *   open() / close() / toggle() (chests, doors), setLit(on), update(dt), dispose()
 *   createProps({ scene, renderer, sky, heightAt, items: [{ name, variant, position: [x, z] | [x, y, z], rotation, scale }] }) ->
 *   { object, colliders, collidersNear(x, z, r), instances, dynamic, add(item), update(dt, camera), stats(), dispose() }
 *   propNames(category?) -> [names]; propInfo(name) -> { category, variants, size, interactive, dynamic }; clearPropCache() -> undefined
 *   createFurnitureSet({ renderer, scene, sky, kind, position, rotation, width, depth }) -> a createProps result; furnitureItems(kind, opts) -> createProps items
 *   line tools -> line { object, colliders, dispose() } plus: createPath({ points: [[x, z]...], width, kind: 'dirt' | 'road' ..., heightAt })
 *   -> + maskAt(x, z), distanceTo(x, z), flatten(heightAt), heightAt(x, z); createFence({ points, kind, height, heightAt }) -> line;
 *   createBridge({ from, to, kind, width, heightAt }) -> + deckAt(x, z); createDock({ position: [x, z], heading, length, heightAt, waterLevel }) -> line;
 *   createStairs({ from, to, width, kind, heightAt }) -> line; createRetainingWall({ points, height, kind, heightAt }) -> line
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createMaterials } from './materials.js';
import { registerKnob } from './settings.js';

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng32(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hashStr = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

// ---------------------------------------------------------------- geometry helpers
function place(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx || 0, ry || 0, rz || 0, 'YXZ'); _q.setFromEuler(_e); _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz)); g.applyMatrix4(_m); return g;
}
function prep(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  const n = g.attributes.position.count;
  if (!g.index) { const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
/** A box from a to b (points) of width w and height h (local up stays as close to world up as it can). */
function beamGeo(a, b, w, h) {   // (a fresh matrix below: lookAt writes only the rotation, so a shared one would carry an old translation)
  const A = _v.set(...a), B = _v2.set(...b), len = A.distanceTo(B);
  const g = new THREE.BoxGeometry(w, h, len);
  const up = Math.abs(B.clone().sub(A).normalize().y) > 0.98 ? new THREE.Vector3(1, 0, 0) : UP;
  g.applyMatrix4(new THREE.Matrix4().lookAt(B, A, up)); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return g;
}
function rodGeo(a, b, r, seg = 8, r2 = r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r2, r, len, seg, 1); g.translate(0, len / 2, 0);
  g.applyQuaternion(_q.setFromUnitVectors(UP, d.normalize())); g.translate(a[0], a[1], a[2]); return g;
}
/** Merge prepared parts into one geometry; vertex colours from part colour x jitter x optional per-vertex function, a soft contact darkening near y = 0. */
function mergeParts(parts, o = {}) {
  let nv = 0, ni = 0; for (const p of parts) { nv += p.g.attributes.position.count; ni += p.g.index.count; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0; const c = new THREE.Color(), cc = new THREE.Color();
  for (const p of parts) {
    const g = p.g, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, I = g.index, n = P.count;
    c.set(p.color); if (p.tint) c.multiply(p.tint);
    if (p.j) { const k = 1 + (p.rnd() * 2 - 1) * p.j; c.multiplyScalar(k); }
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = ov + i;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      nrm[k * 3] = N.getX(i); nrm[k * 3 + 1] = N.getY(i); nrm[k * 3 + 2] = N.getZ(i);
      uv[k * 2] = U.getX(i); uv[k * 2 + 1] = U.getY(i);
      cc.copy(c); if (p.vc) p.vc(x, y, z, cc);
      if (o.contact && !p.noContact) { const f = 0.62 + 0.38 * smooth(o.base - 0.02, o.base + o.contact, y); cc.multiplyScalar(f); }
      col[k * 3] = cc.r; col[k * 3 + 1] = cc.g; col[k * 3 + 2] = cc.b;
    }
    for (let i = 0; i < I.count; i++) idx[oi + i] = I.getX(i) + ov;
    ov += n; oi += I.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}

// ---------------------------------------------------------------- canvas atlases: printed signs and patterned cloth
const SIGN_W = 2048, SIGN_H = 2048; let signAtlas = null, signRects = {}; let patAtlas = null;
const FONT = (px, w = 'bold', f = 'Georgia, "Times New Roman", serif') => `${w} ${px}px ${f}`;
function grainCanvas(g, x, y, w, h, base, amt, rnd, lines = true) {
  g.fillStyle = base; g.fillRect(x, y, w, h);
  if (lines) for (let i = 0; i < h; i += 2) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,240,220'},${(rnd() * amt).toFixed(3)})`; g.fillRect(x, y + i, w, 1 + rnd() * 2); }
  for (let i = 0; i < w * h / 60; i++) { g.fillStyle = `rgba(0,0,0,${(rnd() * amt * 0.8).toFixed(3)})`; g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 3, 1); }
}
function getSignAtlas() {
  if (signAtlas || typeof document === 'undefined') return signAtlas;
  const cv = document.createElement('canvas'); cv.width = SIGN_W; cv.height = SIGN_H; const g = cv.getContext('2d'); const rnd = rng32(77);
  let cx = 0, cy = 0, rowH = 0;
  const cell = (name, w, h, draw) => { if (cx + w > SIGN_W) { cx = 0; cy += rowH; rowH = 0; } g.save(); g.beginPath(); g.rect(cx, cy, w, h); g.clip(); draw(cx, cy, w, h); g.restore();
    signRects[name] = [(cx + 2) / SIGN_W, 1 - (cy + h - 2) / SIGN_H, (cx + w - 2) / SIGN_W, 1 - (cy + 2) / SIGN_H]; cx += w; rowH = Math.max(rowH, h); };
  const text = (s, x, y, px, col, font, stroke) => { g.font = font || FONT(px); g.textAlign = 'center'; g.textBaseline = 'middle'; if (stroke) { g.lineWidth = px * 0.08; g.strokeStyle = stroke; g.strokeText(s, x, y); } g.fillStyle = col; g.fillText(s, x, y); };
  // shop boards: carved and painted on wood
  const shops = [['BAKERY', '#e8c070', '#3a2412', 'bread'], ['THE OLD INN', '#e9d9b0', '#20301e', 'mug'], ['FISH MARKET', '#f2efe6', '#1f3a52', 'fish'], ['BLACKSMITH', '#d0a050', '#2a2622', 'anvil'],
    ['APOTHECARY', '#e6dcc0', '#3b2346', 'bottle'], ['TAVERN', '#f0c860', '#5a1e16', 'mug'], ['GENERAL STORE', '#f0e8d0', '#24402e', 'none'], ['CAFE', '#fff4dc', '#7a2a24', 'cup']];
  shops.forEach(([s, fg, bg], i) => cell('shop' + i, 512, 192, (x, y, w, h) => {
    grainCanvas(g, x, y, w, h, bg, 0.12, rnd); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(x + 14, y + 14, w - 28, h - 28); g.lineWidth = 2; g.strokeRect(x + 24, y + 24, w - 48, h - 48);
    text(s, x + w / 2 + 2, y + h / 2 + 3, s.length > 10 ? 52 : 70, 'rgba(0,0,0,0.45)'); text(s, x + w / 2, y + h / 2, s.length > 10 ? 52 : 70, fg);
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * 0.12})`; g.fillRect(x + rnd() * w, y + rnd() * h, 2 + rnd() * 6, 1 + rnd() * 2); }
  }));
  // finger posts
  ['HARBOUR', 'VILLAGE', 'BEACH', 'CAMPSITE', 'OLD MILL', 'CHURCH', 'MARKET', 'LIGHTHOUSE'].forEach((s, i) => cell('finger' + i, 512, 112, (x, y, w, h) => {
    grainCanvas(g, x, y, w, h, i % 2 ? '#e8e0cc' : '#f1ead6', 0.08, rnd); text(s, x + w / 2 - 20, y + h / 2 + 4, 58, '#1d1a16', FONT(58, 'bold', '"Gill Sans", "Trebuchet MS", sans-serif'));
    text(['1/2', '1', '3/4', '2', '1 1/4', '1/4', '1/2', '3'][i] + ' mi', x + w - 64, y + h / 2 + 6, 28, '#3a342c', FONT(28, 'bold', 'sans-serif'));
  }));
  // road signs
  cell('stop', 256, 256, (x, y, w, h) => { g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = '#b5121b'; g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * TAU; g.lineTo(x + w / 2 + Math.cos(a) * 124, y + h / 2 + Math.sin(a) * 124); } g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * TAU; g.lineTo(x + w / 2 + Math.cos(a) * 112, y + h / 2 + Math.sin(a) * 112); } g.closePath(); g.stroke(); text('STOP', x + w / 2, y + h / 2 + 4, 76, '#fff', FONT(76, 'bold', 'Arial, sans-serif')); });
  cell('speed', 256, 256, (x, y, w, h) => { g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = '#c41a1a'; g.beginPath(); g.arc(x + w / 2, y + h / 2, 124, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w / 2, y + h / 2, 96, 0, TAU); g.fill(); text('30', x + w / 2, y + h / 2 + 6, 110, '#111', FONT(110, 'bold', 'Arial, sans-serif')); });
  cell('yield', 256, 256, (x, y, w, h) => { g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = '#c41a1a'; g.beginPath(); g.moveTo(x + 6, y + 20); g.lineTo(x + w - 6, y + 20); g.lineTo(x + w / 2, y + h - 10); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x + 50, y + 44); g.lineTo(x + w - 50, y + 44); g.lineTo(x + w / 2, y + h - 62); g.fill(); });
  cell('arrow', 256, 256, (x, y, w, h) => { g.fillStyle = '#1652a8'; g.fillRect(x, y, w, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(x + w / 2, y + h / 2, 118, 0, TAU); g.fill(); g.fillStyle = '#1652a8'; g.beginPath(); g.arc(x + w / 2, y + h / 2, 108, 0, TAU); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x + 60, y + 112); g.lineTo(x + 150, y + 112); g.lineTo(x + 150, y + 74); g.lineTo(x + 206, y + 128); g.lineTo(x + 150, y + 182); g.lineTo(x + 150, y + 144); g.lineTo(x + 60, y + 144); g.fill(); });
  // billboards: painted adverts
  const ads = [['SUNNY COLA', 'Taste the summer', '#d8252b', '#ffe9a8'], ['VISIT THE COAST', 'Sun - Sea - Sand', '#1b6fa8', '#fff6e0'], ['LUMEN MOTORS', 'Drive further', '#20262e', '#f2b632'], ['FRESH MILK', 'From local farms', '#3d8a3f', '#ffffff']];
  ads.forEach(([s, sub, bg, fg], i) => cell('ad' + i, 1024, 384, (x, y, w, h) => {
    const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, bg); gr.addColorStop(1, '#000'); g.fillStyle = bg; g.fillRect(x, y, w, h); g.globalAlpha = 0.35; g.fillStyle = gr; g.fillRect(x, y, w, h); g.globalAlpha = 1;
    g.fillStyle = fg; g.globalAlpha = 0.18; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + w * 0.82, y + h * 0.5, 40 + k * 40, 0, TAU); g.fill(); } g.globalAlpha = 1;
    g.fillStyle = fg; g.beginPath(); g.arc(x + w * 0.82, y + h * 0.5, 120, 0, TAU); g.fill(); g.fillStyle = bg; g.beginPath(); g.arc(x + w * 0.82, y + h * 0.5, 86, 0, TAU); g.fill();
    text(s, x + w * 0.38, y + h * 0.42, 92, fg, FONT(92, '900', '"Arial Black", Impact, sans-serif'), 'rgba(0,0,0,0.35)'); text(sub, x + w * 0.38, y + h * 0.7, 44, fg, FONT(44, 'italic bold', 'Georgia, serif'));
    for (let k = 0; k < 4000; k++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.06})`; g.fillRect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 3, 1); }
    for (let k = 0; k < 18; k++) { g.fillStyle = `rgba(30,20,10,${0.04 + rnd() * 0.08})`; g.fillRect(x + rnd() * w, y, 2 + rnd() * 6, h * (0.2 + rnd() * 0.8)); }
  }));
  // notice-board posters and a chalk menu
  for (let i = 0; i < 4; i++) cell('poster' + i, 192, 256, (x, y, w, h) => { const hue = i * 83 + 20; g.fillStyle = `hsl(${hue},40%,82%)`; g.fillRect(x, y, w, h); g.fillStyle = `hsl(${hue},55%,30%)`; g.fillRect(x + 12, y + 12, w - 24, 70);
    text(['FAIR', 'LOST CAT', 'DANCE', 'NOTICE'][i], x + w / 2, y + 48, 34, '#fff', FONT(34, 'bold', 'Impact, sans-serif')); g.fillStyle = 'rgba(30,25,20,0.7)'; for (let k = 0; k < 8; k++) g.fillRect(x + 18, y + 100 + k * 17, (w - 36) * (0.5 + rnd() * 0.5), 6); });
  cell('chalk', 256, 384, (x, y, w, h) => { g.fillStyle = '#1e2420'; g.fillRect(x, y, w, h); for (let k = 0; k < 3000; k++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.05})`; g.fillRect(x + rnd() * w, y + rnd() * h, 2, 2); }
    text('TODAY', x + w / 2, y + 48, 44, '#f4f0e0', FONT(44, 'bold', '"Comic Sans MS", "Marker Felt", cursive')); ['Fish stew  4', 'Bread  1', 'Apple pie  2', 'Cider  3'].forEach((s, k) => text(s, x + w / 2, y + 120 + k * 56, 28, ['#f4f0e0', '#f5d36a', '#9fd8f0', '#f4a0a0'][k], FONT(28, 'bold', '"Comic Sans MS", cursive'))); });
  cell('grave', 256, 320, (x, y, w, h) => { g.fillStyle = '#808080'; g.fillRect(x, y, w, h); g.fillStyle = '#3a3a3a'; ['HERE LIES', 'J. MORROW', '1803 - 1871', 'R.I.P.'].forEach((s, k) => text(s, x + w / 2, y + 70 + k * 56, k === 1 ? 34 : 26, '#4a4a4a', FONT(k === 1 ? 34 : 26, 'bold', 'Georgia, serif'))); });
  cell('lifeguard', 512, 128, (x, y, w, h) => { g.fillStyle = '#c8202a'; g.fillRect(x, y, w, h); text('LIFEGUARD', x + w / 2, y + h / 2 + 4, 74, '#fff', FONT(74, '900', '"Arial Black", sans-serif')); });
  cell('crate', 256, 256, (x, y, w, h) => { g.clearRect(x, y, w, h); g.fillStyle = 'rgba(20,20,18,0.85)'; g.font = FONT(44, 'bold', '"Courier New", monospace'); g.textAlign = 'center'; g.fillText('FRAGILE', x + w / 2, y + 80); g.fillText('THIS SIDE UP', x + w / 2, y + 190); g.font = FONT(60, 'bold', 'Arial'); g.fillText('↑↑', x + w / 2, y + 140); });
  cell('blank', 64, 64, (x, y, w, h) => { g.fillStyle = '#fff'; g.fillRect(x, y, w, h); });
  signAtlas = new THREE.CanvasTexture(cv); signAtlas.colorSpace = THREE.SRGBColorSpace; signAtlas.anisotropy = 8; signAtlas.generateMipmaps = true; signAtlas.minFilter = THREE.LinearMipmapLinearFilter;
  return signAtlas;
}
// patterned cloth: 4 x 4 cells, each tiling horizontally (stripes run along v)
const PATTERNS = [['#c8202a', '#f4efe6'], ['#1d5fa0', '#f4efe6'], ['#2a7a4a', '#f2e8c8'], ['#e8a020', '#f6f1e4'], ['#e04070', '#ffffff'], ['#18a0a8', '#fff6dc'], ['#6a3a8a', '#f0e6f0'], ['#d84a1a', '#2a2a40'],
  ['#f0d040', '#3060a0'], ['#ffffff', '#20262e'], ['#8a5a2a', '#e8dcc0'], ['#4a8ac8', '#ffffff'], ['#c83a3a', '#ffd84a'], ['#2a4a6a', '#e8d8b0'], ['#ff7a4a', '#30c0b0'], ['#7a8a3a', '#e8e0c8']];
function getPatternAtlas() {
  if (patAtlas || typeof document === 'undefined') return patAtlas;
  const N = 1024, C = N / 4; const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'); const rnd = rng32(9);
  PATTERNS.forEach(([a, b], i) => {
    const x = (i % 4) * C, y = Math.floor(i / 4) * C, k = i % 3; g.fillStyle = b; g.fillRect(x, y, C, C); g.fillStyle = a;
    const n = [8, 4, 12][k]; for (let s = 0; s < n; s++) if (s % 2 === 0) g.fillRect(x + (s / n) * C, y, C / n, C);
    if (k === 2) { g.globalAlpha = 0.5; g.fillStyle = b; for (let s = 0; s < n; s++) if (s % 4 === 1) g.fillRect(x + (s / n) * C + C / n * 0.4, y, C / n * 0.2, C); g.globalAlpha = 1; }
    for (let t = 0; t < 2600; t++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * 0.07})`; g.fillRect(x + rnd() * C, y + rnd() * C, 1, 1 + rnd() * 3); }
    for (let t = 0; t < C; t += 2) { g.fillStyle = 'rgba(0,0,0,0.035)'; g.fillRect(x, y + t, C, 1); }
  });
  patAtlas = new THREE.CanvasTexture(cv); patAtlas.colorSpace = THREE.SRGBColorSpace; patAtlas.anisotropy = 8; return patAtlas;
}
function atlasUV(g, rect) { const U = g.attributes.uv; if (!U) return g; for (let i = 0; i < U.count; i++) U.setXY(i, lerp(rect[0], rect[2], U.getX(i)), lerp(rect[1], rect[3], U.getY(i))); return g; }
const patRect = (i) => { const c = ((i % 16) + 16) % 16, x = c % 4, y = Math.floor(c / 4); return [x / 4 + 0.004, 1 - (y + 1) / 4 + 0.004, (x + 1) / 4 - 0.004, 1 - y / 4 - 0.004]; };

// ---------------------------------------------------------------- materials (one per key per context)
// key -> [lens name, lens options, far-model albedo]
const MAT = {
  wood: ['wood', { color: 0xc89c6c, color2: 0x6a4626, wear: 0.45, edgeWear: 0.35 }, 0x8a6a48],
  planks: ['planks', { color: 0xb88e62, color2: 0x4e3420, wear: 0.5 }, 0x7a5a3c],
  paintwood: ['wood', { color: 0xf0ece4, color2: 0xb8b0a4, wear: 0.35, edgeWear: 0.5, roughness: 0.85 }, 0xd8d2c8],
  paint: ['metal_painted', { color: 0xeeeeee, color2: 0x8a8580, wear: 0.4, edgeWear: 0.6, roughness: 1.25 }, 0xd0d0d0],
  iron: ['metal_painted', { color: 0x2c2e30, color2: 0x5a4a3a, wear: 0.45, edgeWear: 0.5, roughness: 0.9 }, 0x2a2b2c],
  steel: ['metal_brushed', { color: 0xc4c2be, color2: 0x96948f, roughness: 1.9 }, 0xa8aaac],
  rust: ['metal_rusted', { wear: 0.6 }, 0x6a4a36],
  brass: ['metal_brushed', { color: 0xe0b868, color2: 0xa88440, roughness: 0.7 }, 0xb89048],
  plastic: ['plastic', { color: 0xf2f2f2, color2: 0xffffff }, 0xe0e0e0],
  rubber: ['rubber', {}, 0x1c1c1c],
  fabric: ['fabric', { color: 0xece8e0, color2: 0xc4beb4, side: THREE.DoubleSide }, 0xd8d2c8],
  burlap: ['fabric', { color: 0xc8aa78, color2: 0x8a7048, scale: 1.6, side: THREE.DoubleSide }, 0xa88c60],
  leather: ['leather', { color: 0x8a5a38 }, 0x6a4028],
  stone: ['stone', { color: 0xb8b0a2, color2: 0x7c766c, edgeWear: 0.3 }, 0x9a9488],
  marble: ['marble', {}, 0xe0dcd4],
  linen: ['fabric', { color: 0xf6f4f0, color2: 0xe4e0d8, scale: 0.7, side: THREE.DoubleSide }, 0xe8e4dc],
  ceramic: ['plastic', { color: 0xf8f8f5, color2: 0xffffff, roughness: 0.35 }, 0xf0f0ec],
  concrete: ['concrete', {}, 0x8f8b84],
  brick: ['brick', {}, 0x8a4a34],
  plaster: ['plaster', { color: 0xe8e0d0, color2: 0xb8ac98 }, 0xd8cfbf],
  card: ['plaster', { color: 0xc89c68, color2: 0xa47a4a, variation: 0.15 }, 0xb08860],
  terracotta: ['plaster', { color: 0xc06a42, color2: 0x8a4428, variation: 0.3 }, 0xa85a3a],
  straw: ['planks', { color: 0xd8b860, color2: 0x9a7a30, scale: 0.35 }, 0xc0a050],
  sand: ['sand', {}, 0xc9b48a],
  bark: ['bark', {}, 0x4a3a2c],
  char: ['bark', { color: 0x2a2420, color2: 0x0a0806 }, 0x1a1612],
  bronze: ['metal_brushed', { color: 0x9a8a5a, color2: 0x4a7a64, roughness: 0.8 }, 0x6a7a5a],
  mud: ['mud', {}, 0x4a3828],
  cobble: ['cobble', {}, 0x6e695f],
};
const SPECIAL = new Set(['glass', 'glow', 'organic', 'leaf', 'pattern', 'print', 'water', 'flame', 'ice', 'gold', 'flat', 'rug', 'mirror']);
const FAR_ALBEDO = { rug: 0x9a6a5a, mirror: 0x8a9298, glass: 0x9ab0b8, glow: 0xfff0c8, organic: 0xffffff, leaf: 0xffffff, pattern: 0xd8c8b8, print: 0xc8b8a8, water: 0x3a6a7a, flame: 0xffa040, ice: 0xd8f0ff, gold: 0xd8a830, flat: 0xffffff };

const CTX = new Map(); let lastCtx = null;
function context(o = {}) {
  const r = o.renderer || null;
  let ctx = r ? CTX.get(r) : lastCtx;
  if (!ctx) {
    ctx = { renderer: r, mats: (o.materials && o.materials.get ? o.materials : null) || (r ? createMaterials({ renderer: r }) : null), cache: new Map(), night: { value: 0 }, time: { value: 0 }, sky: o.sky || null, glow: [], last: -1 };
    if (r) CTX.set(r, ctx);
  }
  if (o.sky) ctx.sky = o.sky;
  if (!ctx.mats) warnOnce('renderer', 'lens props: no renderer was given, so props use plain colours instead of lens PBR materials (wood grain, metal, fabric). Pass { renderer } (your THREE.WebGLRenderer) or { materials: createMaterials({ renderer }) }.');
  lastCtx = ctx; return ctx;
}
const WARNED = new Set();
function warnOnce(k, msg) { if (WARNED.has(k)) return; WARNED.add(k); console.warn(msg); }
const ALIAS = { gate_pole: 'slalom_pole', slalom_gate: 'slalom_pole', gate: 'slalom_pole', flag: 'pennant', banner: 'finish_banner', finish: 'finish_banner', finish_arch: 'finish_banner', couch: 'sofa', settee: 'sofa', lounger: 'sun_lounger', deckchair: 'sun_lounger', deck_chair: 'sun_lounger', umbrella: 'parasol', beach_umbrella: 'parasol', plant: 'potted_plant', pot: 'pottery',
  lamp: 'floor_lamp', standing_lamp: 'floor_lamp', desk_lamp: 'table_lamp', streetlight: 'street_light', streetlamp: 'street_light', street_lamp: 'street_light', trash: 'bin', trash_can: 'bin', trashcan: 'bin', garbage: 'bin',
  cone: 'traffic_cone', bookcase: 'bookshelf', shelf: 'bookshelf', shelves: 'bookshelf', carpet: 'rug', mat: 'rug', television: 'tv', refrigerator: 'fridge', counter: 'kitchen_counter', kitchen: 'kitchen_counter', island: 'kitchen_counter',
  bath: 'bathtub', tub: 'bathtub', basin: 'sink', vanity: 'sink', wc: 'toilet', boat: 'rowboat', dinghy: 'rowboat', kayak: 'canoe', yacht: 'sailboat', lamppost: 'lamp_post', fire: 'campfire', bonfire: 'campfire', dresser: 'nightstand', side_table: 'nightstand',
  bedside_table: 'nightstand', closet: 'wardrobe', cupboard: 'wardrobe', seat: 'chair', dining_table: 'table', crates: 'crate', barrels: 'barrel', flower_pot: 'potted_plant', flowerbed: 'planter', post_box: 'mailbox', letterbox: 'mailbox' };
function editDist(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
/** A prop name as the library knows it: exact, an alias (couch -> sofa), or null with a console.warn naming the closest kinds. */
function resolveName(name, where = 'createProp') {
  if (BUILD[name]) return name; const n = String(name ?? '').toLowerCase().trim().replace(/[\s-]+/g, '_'); if (BUILD[n]) return n; if (ALIAS[n]) return ALIAS[n]; if (n.endsWith('s') && BUILD[n.slice(0, -1)]) return n.slice(0, -1);
  const near = Object.keys(BUILD).map((k) => [k, editDist(n, k) - (k.includes(n) || n.includes(k) ? 3 : 0)]).sort((a, b) => a[1] - b[1]).slice(0, 4).map((x) => x[0]);
  warnOnce('name:' + name, `lens props ${where}: no prop called '${name}'. Closest: ${near.join(', ')}. propNames() lists all ${Object.keys(BUILD).length}; furniture for a whole room is createFurnitureSet({ kind }).`); return null;
}
function tick(ctx, dt, o) {
  const now = performance.now(); if (now === ctx.last) return; ctx.last = now; ctx.time.value += dt;
  const sky = o?.sky || ctx.sky; const n = sky && sky.sunDirection ? smooth(0.1, -0.06, sky.sunDirection.y) : (o?.night ?? ctx.nightFixed ?? 0);
  ctx.night.value = n;
}
function glowMaterial(ctx) {
  const m = new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.3, metalness: 0, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 1 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLprpNight = ctx.night; sh.uniforms.uLprpT = ctx.time;
    sh.fragmentShader = 'uniform float uLprpNight, uLprpT;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vColor.rgb * (0.04 + uLprpNight * 7.0 * (0.94 + 0.06 * sin(uLprpT * 9.0 + vViewPosition.x * 3.0)));');
  };
  m.customProgramCacheKey = () => 'lens-props-glow'; return m;
}
function flameMaterial(ctx) {
  const m = new THREE.ShaderMaterial({ uniforms: { uLprpT: ctx.time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vLprpU; varying vec3 vLprpP; uniform float uLprpT; void main(){ vLprpU = uv; vec3 p = position; float h = clamp(uv.y, 0., 1.); p.x += sin(uLprpT * 7.0 + position.y * 9.0) * 0.012 * h; p.z += cos(uLprpT * 6.0 + position.y * 8.0) * 0.012 * h; vLprpP = p; vec4 q = vec4(p, 1.);\n#ifdef USE_INSTANCING\n q = instanceMatrix * q;\n#endif\n gl_Position = projectionMatrix * modelViewMatrix * q; }',
    fragmentShader: 'varying vec2 vLprpU; uniform float uLprpT; void main(){ float h = vLprpU.y; float f = (1.0 - h) * (0.75 + 0.25 * sin(uLprpT * 13.0 + h * 7.0)); vec3 c = mix(vec3(4.0, 1.4, 0.3), vec3(5.0, 3.6, 1.6), 1.0 - h); gl_FragColor = vec4(c * f, f); }' });
  return m;
}
function waterMaterial(ctx) {
  const m = new THREE.MeshStandardMaterial({ color: 0x2a5a66, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.85, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLprpT = ctx.time;
    sh.vertexShader = 'varying vec3 vLprpWP;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vLprpWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#ifdef USE_INSTANCING\n vLprpWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
    sh.fragmentShader = 'uniform float uLprpT; varying vec3 vLprpWP;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec2 p = vLprpWP.xz * 6.0; float t = uLprpT; vec3 wn = vec3(0.0);
        for (int i = 0; i < 4; i++) { float fi = float(i); vec2 d = vec2(cos(fi * 2.1 + 0.3), sin(fi * 2.1 + 0.3)); float k = 1.0 + fi * 0.7; float ph = dot(d, p) * k - t * (2.0 + fi);
          wn.xz += d * cos(ph) * 0.05 / k; }
        float r = length(vLprpWP.xz - floor(vLprpWP.xz / 1.5 + 0.5) * 1.5); wn.xz += normalize(vLprpWP.xz + 1e-3) * sin(r * 22.0 - t * 5.0) * 0.015;
        vec3 n2 = normalize(vec3(-wn.x, 1.0, -wn.z)); if (abs(vNormal.y) > 0.5) normal = normalize((viewMatrix * vec4(n2, 0.0)).xyz); }`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n');
  };
  m.customProgramCacheKey = () => 'lens-props-water'; return m;
}
function fallStreamMaterial(ctx) {
  const m = new THREE.ShaderMaterial({ uniforms: { uLprpT: ctx.time }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vLprpU; void main(){ vLprpU = uv; vec4 p = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n p = instanceMatrix * p;\n#endif\n gl_Position = projectionMatrix * modelViewMatrix * p; }',
    fragmentShader: 'varying vec2 vLprpU; uniform float uLprpT; float h(float x){ return fract(sin(x * 127.1) * 43758.5); } void main(){ float u = vLprpU.x * 18.0; float c = floor(u); float s = h(c); float v = fract(vLprpU.y * (2.0 + s * 2.0) + uLprpT * (1.6 + s));\n float a = smoothstep(0.0, 0.3, v) * (1.0 - smoothstep(0.55, 1.0, v)) * (0.35 + 0.65 * s) * smoothstep(0.0, 0.25, fract(u)) * smoothstep(1.0, 0.75, fract(u)); gl_FragColor = vec4(vec3(0.82, 0.9, 0.96) * (0.9 + a), 0.18 + a * 0.55); }' });
  return m;
}
/** The material for a key in a context (cached): a lens material with vertex colours, or a plain one without a renderer. */
function material(ctx, key, o = {}) {
  const remap = o.swap && o.swap[key];
  const ck = key + '|' + (remap || '') + '|' + (o.wear ?? '');
  if (ctx.cache.has(ck)) return ctx.cache.get(ck);
  let m;
  if (key === 'glow') m = glowMaterial(ctx);
  else if (key === 'flame') m = flameMaterial(ctx);
  else if (key === 'water') m = waterMaterial(ctx);
  else if (key === 'stream') m = fallStreamMaterial(ctx);
  else if (key === 'net') m = new THREE.MeshStandardMaterial({ map: netTexture(), alphaTest: 0.5, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true });
  else if (key === 'glass') m = new THREE.MeshStandardMaterial({ color: 0xc8dce4, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.32, vertexColors: true, depthWrite: false, envMapIntensity: 1.6 });
  else if (key === 'ice') m = new THREE.MeshStandardMaterial({ color: 0xe8f6ff, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.8, vertexColors: true });
  else if (key === 'gold') m = new THREE.MeshStandardMaterial({ color: 0xffc860, roughness: 0.28, metalness: 1, vertexColors: true });
  else if (key === 'mirror') m = new THREE.MeshStandardMaterial({ color: 0xe8eef2, roughness: 0.04, metalness: 1, vertexColors: true, envMapIntensity: 1.2 });
  else if (key === 'rug') { m = new THREE.MeshStandardMaterial({ map: getRugAtlas(), roughness: 0.97, metalness: 0, vertexColors: true }); if (ctx.mats) ctx.mats.enhance(m, { grime: 0.15, variation: 0.2, dirt: 0.05 }); }
  else if (key === 'flat') m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, vertexColors: true });
  else if (key === 'leaf') m = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
  else if (key === 'cloth') m = new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0, vertexColors: true, side: THREE.DoubleSide, flatShading: false });   // flags and banners: plain dyed cloth, its colour is the part's colour (the lens fabric weave washed a flag out to beige)
  else if (key === 'organic') { m = new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, vertexColors: true, clearcoat: 0.25, clearcoatRoughness: 0.4 }); if (ctx.mats) ctx.mats.enhance(m, { grime: 0.3, variation: 0.25, dirt: 0 }); }
  else if (key === 'pattern') { m = new THREE.MeshStandardMaterial({ map: getPatternAtlas(), roughness: 0.92, metalness: 0, vertexColors: true, side: THREE.DoubleSide }); if (ctx.mats) ctx.mats.enhance(m, { grime: 0.2, variation: 0.25, dirt: 0.1 }); }
  else if (key === 'print') { m = new THREE.MeshStandardMaterial({ map: getSignAtlas(), roughness: 0.8, metalness: 0, vertexColors: true, transparent: false, alphaTest: 0.3 }); if (ctx.mats) ctx.mats.enhance(m, { grime: 0.4, variation: 0.2, dirt: 0.15 }); }
  else {
    const spec = MAT[key] || MAT.wood; const lensName = remap || spec[0]; const opts = { ...(remap ? {} : spec[1]), mapping: 'object', props: 1 };
    if (o.wear != null) opts.wear = o.wear;
    if (ctx.mats) { m = ctx.mats.get(lensName, opts); m.vertexColors = true; m.needsUpdate = true; }
    else { m = new THREE.MeshStandardMaterial({ color: spec[1].color ?? 0xcccccc, roughness: key === 'steel' || key === 'brass' ? 0.4 : 0.8, metalness: ['steel', 'brass', 'iron', 'paint', 'rust'].includes(key) ? 0.6 : 0, vertexColors: true, side: spec[1].side ?? THREE.FrontSide }); }
  }
  m.userData.propsKey = key; ctx.cache.set(ck, m); return m;
}
let netTex = null;
function netTexture() {
  if (netTex || typeof document === 'undefined') return netTex;
  const N = 128, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'); g.clearRect(0, 0, N, N);
  g.strokeStyle = '#d8d0b8'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(N, N); g.moveTo(N, 0); g.lineTo(0, N); g.stroke();
  g.fillStyle = '#c8bea0'; for (const [x, y] of [[N / 2, N / 2], [0, 0], [N, 0], [0, N], [N, N]]) { g.beginPath(); g.arc(x, y, 5, 0, TAU); g.fill(); }
  netTex = new THREE.CanvasTexture(cv); netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.colorSpace = THREE.SRGBColorSpace; return netTex;
}

// ---------------------------------------------------------------- CPU noise and shape helpers
function h3(x, y, z) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function noise3(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(h3(i, j, k), h3(i + 1, j, k), u), L(h3(i, j + 1, k), h3(i + 1, j + 1, k), u), v), L(L(h3(i, j, k + 1), h3(i + 1, j, k + 1), u), L(h3(i, j + 1, k + 1), h3(i + 1, j + 1, k + 1), u), v), w);
}
const fbm3 = (x, y, z) => noise3(x, y, z) * 0.55 + noise3(x * 2.1 + 5, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3 + 9, z * 4.3) * 0.15;
function deform(g, fn) { const P = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); fn(v, i); P.setXYZ(i, v.x, v.y, v.z); } g.deleteAttribute('normal'); g.computeVertexNormals(); return g; }
/** Weld duplicate vertices by position (seams of spheres and lathes) so deformed shapes shade without creases. */
function weld(g) {
  const P = g.attributes.position, map = new Map(), remap = new Int32Array(P.count), keep = [];
  for (let i = 0; i < P.count; i++) { const k = `${Math.round(P.getX(i) * 1e4)},${Math.round(P.getY(i) * 1e4)},${Math.round(P.getZ(i) * 1e4)}`; let j = map.get(k); if (j === undefined) { j = keep.length; map.set(k, j); keep.push(i); } remap[i] = j; }
  const pos = new Float32Array(keep.length * 3), uv = new Float32Array(keep.length * 2), U = g.attributes.uv;
  keep.forEach((i, j) => { pos[j * 3] = P.getX(i); pos[j * 3 + 1] = P.getY(i); pos[j * 3 + 2] = P.getZ(i); if (U) { uv[j * 2] = U.getX(i); uv[j * 2 + 1] = U.getY(i); } });
  const src = g.index ? Array.from(g.index.array) : [...Array(P.count).keys()]; const idx = new Uint32Array(src.length); for (let i = 0; i < src.length; i++) idx[i] = remap[src[i]];
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); o.setIndex(new THREE.BufferAttribute(idx, 1)); o.computeVertexNormals(); g.dispose(); return o;
}
function flip(g) { prep(g); const I = g.index; for (let i = 0; i < I.count; i += 3) { const a = I.getX(i + 1); I.setX(i + 1, I.getX(i + 2)); I.setX(i + 2, a); } const N = g.attributes.normal; for (let i = 0; i < N.count; i++) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i)); return g; }
const mulHex = (hex, k) => { _c.set(hex).multiplyScalar(k); return _c.getHex(); };
const mixHex = (a, b, t) => { const c = new THREE.Color(a); c.lerp(new THREE.Color(b), t); return c.getHex(); };

/** A boat hull: outer skin, inner skin and (stern 'transom') a flat transom, as separate geometries. Length along z (bow +z), keel at y = -D, sheer at y = 0
 *  rising toward the ends; e shapes the section (0.6 flat bottom .. 2 deep V). Returns { outer, inner, cap, hw(t), top(t), keel(t), tMin } with t = 2z / L. */
function hullGeo({ L = 3.6, W = 1.3, D = 0.55, sheer = 0.14, stern = 'transom', e = 0.8, thick = 0.035, rings = 22, pts = 14, bowP = 1.7, sternP = 3.2 }) {
  const tMin = stern === 'transom' ? -0.9 : -1;
  const hw = (t) => W / 2 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), t > 0 ? bowP : sternP)), 0.5);
  const top = (t) => sheer * t * t * (t > 0 ? 1.15 : 0.7);
  const keel = (t) => -D * (1 - 0.35 * Math.pow(Math.abs(t), 3)) + (t > 0 ? D * 0.25 * Math.pow(t, 6) : 0);
  const ring = (t, inner) => { const out = []; const w = Math.max(hw(t) - (inner ? thick : 0), 0.0005), y0 = top(t), y1 = keel(t) + (inner ? thick * 1.5 : 0);
    for (let k = 0; k <= pts; k++) { const a = -Math.PI / 2 + Math.PI * k / pts, s = Math.sin(a), c = Math.cos(a); out.push([w * Math.sign(s) * Math.pow(Math.abs(s), 0.9), y0 - (y0 - y1) * Math.pow(c, e)]); } return out; };
  const grid = (inner) => { const pos = [], uv = [], idx = [];
    for (let r = 0; r <= rings; r++) { const t = lerp(tMin, 1, r / rings), z = t * L / 2; ring(t, inner).forEach(([x, y], k) => { pos.push(x, y, z); uv.push(k / pts, r / rings); }); }
    for (let r = 0; r < rings; r++) for (let k = 0; k < pts; k++) { const a = r * (pts + 1) + k, b = a + 1, c = a + pts + 1, d = c + 1; if (inner) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  let cap = null;
  if (stern === 'transom') { const o = ring(tMin, false), z = tMin * L / 2, pos = [], idx = []; let cy = 0; o.forEach(([, y]) => (cy += y)); cy /= o.length;
    pos.push(0, cy, z); o.forEach(([x, y]) => pos.push(x, y, z)); for (let k = 0; k < pts; k++) idx.push(0, k + 1, k + 2);
    const n = pos.length / 3; pos.push(0, cy, z + thick); o.forEach(([x, y]) => pos.push(x * 0.96, y, z + thick)); for (let k = 0; k < pts; k++) idx.push(n, n + k + 2, n + k + 1);
    cap = new THREE.BufferGeometry(); cap.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cap.setIndex(idx); cap.computeVertexNormals(); }
  return { outer: grid(false), inner: grid(true), cap, hw, top, keel, tMin };
}
/** A deck over a hull from t0 to t1 (a crowned surface at the sheer). */
function deckGeo(H, L, t0, t1, crown = 0.04, rings = 16, n = 8) {
  const pos = [], idx = [];
  for (let r = 0; r <= rings; r++) { const t = lerp(t0, t1, r / rings), w = H.hw(t) * 0.995, z = t * L / 2; for (let k = 0; k <= n; k++) { const u = k / n * 2 - 1; pos.push(u * w, H.top(t) + crown * (1 - u * u) * Math.min(1, w * 3), z); } }
  for (let r = 0; r < rings; r++) for (let k = 0; k < n; k++) { const a = r * (n + 1) + k, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------- the builder each prop recipe draws with
function maker(rng, detail, o) {
  const parts = [], pivots = {}; const hi = detail >= 0.6;
  const S = (k) => Math.max(3, Math.round(k * (hi ? 1 : 0.42)));
  const fin = (g, x, y, z, op, mat, color) => b.add(place(g, x, y, z, op.rx, op.ry, op.rz, op.sx ?? 1, op.sy ?? op.sx ?? 1, op.sz ?? op.sx ?? 1), mat, color, op);
  const b = {
    rng, hi, detail, o, S,
    R: (a, c) => a + (c - a) * rng(), I: (n) => Math.floor(rng() * n), pick: (a) => a[Math.floor(rng() * a.length)],
    pivot(name, x = 0, y = 0, z = 0) { pivots[name] = [x, y, z]; return name; },
    add(g, mat, color = 0xffffff, op = {}) {
      if (op.fine && !hi) { g.dispose(); return null; }
      if (op.atlas) atlasUV(g, op.atlas);
      if (op.M) g.applyMatrix4(op.M);
      if (op.pv) { const p = pivots[op.pv]; g.translate(-p[0], -p[1], -p[2]); }
      parts.push({ g: prep(g), mat, color, j: op.j ?? 0, vc: op.vc, rnd: rng, pv: op.pv || '', noContact: op.noContact }); return g;
    },
    box(w, h, d, x, y, z, mat, color, op = {}) {
      const r = Math.min(op.r ?? Math.min(w, h, d) * 0.12, w / 2, h / 2, d / 2) * 0.98;
      const g = r > 0.003 && hi ? new RoundedBoxGeometry(w, h, d, op.seg ?? 1, r) : new THREE.BoxGeometry(w, h, d);
      return fin(g, x, y, z, op, mat, color);
    },
    cyl(rt, rb, h, x, y, z, mat, color, op = {}) { return fin(new THREE.CylinderGeometry(rt, rb, h, S(op.seg ?? 16), op.hs ?? 1, !!op.open, op.ts ?? 0, op.tl ?? TAU), x, y, z, op, mat, color); },
    sphere(r, x, y, z, mat, color, op = {}) { return fin(new THREE.SphereGeometry(r, S(op.seg ?? 16), S((op.seg ?? 16) * 0.65), 0, TAU, op.ts ?? 0, op.tl ?? Math.PI), x, y, z, op, mat, color); },
    lathe(prof, x, y, z, mat, color, op = {}) { return fin(new THREE.LatheGeometry(prof.map(([r, yy]) => new THREE.Vector2(Math.max(r, 0.0001), yy)), S(op.seg ?? 24), op.phi ?? 0, op.len ?? TAU), x, y, z, op, mat, color); },
    torus(R, r, x, y, z, mat, color, op = {}) { return fin(new THREE.TorusGeometry(R, r, S(op.radial ?? 8), S(op.seg ?? 32), op.arc ?? TAU), x, y, z, op, mat, color); },
    tube(pts, r, mat, color, op = {}) { const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), !!op.closed, 'catmullrom', op.tension ?? 0.5);
      return fin(new THREE.TubeGeometry(c, S(op.seg ?? pts.length * 8), r, S(op.radial ?? 8), !!op.closed), 0, 0, 0, op, mat, color); },
    extrude(pts, depth, x, y, z, mat, color, op = {}) { const sh = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1]))); if (op.holes) op.holes.forEach((h) => sh.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p[0], p[1])))));
      const bv = hi ? (op.bevel ?? 0) : 0; const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bv > 0, bevelSize: bv, bevelThickness: bv, bevelSegments: 1, curveSegments: S(op.curve ?? 10) }); g.translate(0, 0, -depth / 2); return fin(g, x, y, z, op, mat, color); },
    plane(w, h, x, y, z, mat, color, op = {}) { return fin(new THREE.PlaneGeometry(w, h, op.ws ?? 1, op.hs ?? 1), x, y, z, op, mat, color); },
    geo(g, x, y, z, mat, color, op = {}) { return fin(g, x, y, z, op, mat, color); },
    beam(a, c, w, h, mat, color, op = {}) { return b.add(beamGeo(a, c, w, h), mat, color, op); },
    rod(a, c, r, mat, color, op = {}) { return b.add(rodGeo(a, c, r, S(op.seg ?? 8), op.r2 ?? r), mat, color, op); },
    /** A lumpy rock: icosphere pushed by noise, flattened underneath. */
    rock(r, x, y, z, mat = 'stone', color = 0xffffff, op = {}) {
      const s = rng() * 100; const g = weld(new THREE.IcosahedronGeometry(1, hi ? 3 : 1));
      deform(g, (v) => { const n = fbm3(v.x * 1.4 + s, v.y * 1.4, v.z * 1.4); v.multiplyScalar(r * (0.78 + n * 0.45)); v.y *= op.flat ?? 0.7; if (v.y < -r * 0.25) v.y = -r * 0.25 + (v.y + r * 0.25) * 0.15; });
      return fin(g, x, y, z, op, mat, color);
    },
    /** A log: bark tube with sawn light end discs. */
    log(r, len, x, y, z, op = {}) {
      const bark = op.bark ?? 'bark', seg = S(op.seg ?? 12);
      const g = new THREE.CylinderGeometry(r, r * 0.96, len, seg, 1, true); deform(g, (v) => { const a = Math.atan2(v.z, v.x); const k = 1 + 0.06 * Math.sin(a * 5 + v.y * 3) + 0.04 * Math.sin(a * 11); v.x *= k; v.z *= k; });
      const E = (yy) => { const d = new THREE.CircleGeometry(r * 0.97, seg); d.rotateX(yy > 0 ? -Math.PI / 2 : Math.PI / 2); d.translate(0, yy, 0); return d; };
      const M = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(op.rx || 0, op.ry || 0, op.rz ?? Math.PI / 2, 'YXZ')), new THREE.Vector3(1, 1, 1));
      const ringVc = (vx, vy, vz, c) => { const rr = Math.hypot(vx - x, vz - z, vy - y); c.multiplyScalar(0.85 + 0.15 * Math.sin(rr * 160)); };
      b.add(g.applyMatrix4(M), bark, op.color ?? 0xffffff, { j: 0.12, ...op, rx: 0, ry: 0, rz: 0, M: op.M });
      b.add(E(len / 2).applyMatrix4(M), op.end ?? 'wood', op.endColor ?? 0xf0d8b0, { M: op.M, pv: op.pv }); b.add(E(-len / 2).applyMatrix4(M), op.end ?? 'wood', op.endColor ?? 0xf0d8b0, { M: op.M, pv: op.pv, vc: op.charred ? ringVc : undefined });
    },
    /** A row of planks across a face: they run along local x, stack along local y, the face looks along local +z; M places the face. */
    slats(w, h, n, gap, t, M, mat, color, op = {}) {
      const ph = (h - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) { const ly = -h / 2 + ph / 2 + i * (ph + gap); const g = hi ? new RoundedBoxGeometry(w * (op.wj ? 1 - rng() * op.wj : 1), ph, t, 1, Math.min(t, ph) * 0.3) : new THREE.BoxGeometry(w, ph, t);
        g.translate(op.shift ? (rng() - 0.5) * op.shift : 0, ly, 0); if (op.tilt) g.rotateZ((rng() - 0.5) * op.tilt); g.applyMatrix4(M); b.add(g, mat, color, { j: op.j ?? 0.1, pv: op.pv, vc: op.vc }); }
    },
    /** A spoked wagon wheel standing in the x = const plane, axle along x. */
    wheel(r, w, x, y, z, op = {}) {
      const spokes = op.spokes ?? 10, mat = op.mat ?? 'wood', col = op.color ?? 0xffffff, pv = op.pv, M = op.M;
      b.torus(r - w * 0.18, w * 0.22, x, y, z, op.tire ?? 'iron', 0x9a9a9a, { ry: Math.PI / 2, radial: 6, seg: 36, pv, M });
      b.torus(r - w * 0.42, w * 0.28, x, y, z, mat, col, { ry: Math.PI / 2, radial: 6, seg: 36, pv, M });
      b.cyl(r * 0.16, r * 0.16, w * 1.3, x, y, z, mat, mulHex(col, 0.85), { rz: Math.PI / 2, seg: 12, pv, M });
      b.cyl(r * 0.07, r * 0.07, w * 1.6, x, y, z, 'iron', 0xffffff, { rz: Math.PI / 2, seg: 8, pv, M, fine: true });
      for (let i = 0; i < spokes; i++) { const a = i / spokes * TAU; b.rod([x, y + Math.sin(a) * r * 0.14, z + Math.cos(a) * r * 0.14], [x, y + Math.sin(a) * (r - w * 0.5), z + Math.cos(a) * (r - w * 0.5)], w * 0.13, mat, col, { pv, M, seg: 6, r2: w * 0.09 }); }
    },
    /** A small solid rubber wheel (barrows, bins, loungers), axle along x. */
    tyre(r, w, x, y, z, op = {}) { b.torus(r * 0.72, r * 0.28, x, y, z, 'rubber', 0xffffff, { ry: Math.PI / 2, radial: 8, seg: 24, pv: op.pv, M: op.M, sz: w / (r * 0.56) });
      b.cyl(r * 0.5, r * 0.5, w * 0.8, x, y, z, op.hub ?? 'paint', op.hubColor ?? 0xc8c8c8, { rz: Math.PI / 2, seg: 16, pv: op.pv, M: op.M }); },
    print(rect, w, h, x, y, z, color = 0xffffff, op = {}) { return fin(new THREE.PlaneGeometry(w, h), x, y, z, { ...op, atlas: rect }, 'print', color); },
  };
  return { b, parts, pivots };
}
const sign = (name) => { getSignAtlas(); return signRects[name] || [0, 0, 1, 1]; };

// ---------------------------------------------------------------- the recipes
// make(b, v) adds parts and returns meta: { col: [hints], mass (kg), lights: [{ p, color, intensity, distance, flicker }], fire: { p, scale },
//   spin: [{ pv, axis, speed }], open: { pv, axis, angle }, float: { draft }, dynamic, contact (false: no ground darkening), water }
const PAINTS = [0x8a2a22, 0x2e4c6e, 0x3a5a3a, 0xd8ccb0, 0xa07a2a, 0x2a2c2e, 0x4a7a8a, 0xb84a2a, 0x6a3a5a, 0xe8e4da];
const WOODT = [0xffffff, 0xe8d0b0, 0xc8a888, 0xa89a8a, 0x8a6a50];
const FABRIC = [0xd8c8a0, 0x8a2a2a, 0x2e5a3a, 0x2a4a7a, 0xc87a2a, 0x6a6a5a, 0xe8e0d0];
const RX = (a) => new THREE.Matrix4().makeRotationX(a), RY = (a) => new THREE.Matrix4().makeRotationY(a), RZ = (a) => new THREE.Matrix4().makeRotationZ(a);
const TR = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const MM = (...ms) => ms.reduce((a, m) => a.multiply(m), new THREE.Matrix4());
const boxCol = (w, h, d, x = 0, y = h / 2, z = 0, rotation = 0) => ({ type: 'box', size: [w, h, d], position: [x, y, z], rotation });
const cylCol = (r, h, x = 0, y = h / 2, z = 0) => ({ type: 'cylinder', radius: r, height: h, position: [x, y, z] });

function barrelParts(b, H, R0, bulge, M, op = {}) {
  const n = b.hi ? 18 : 10, r = (y) => R0 + bulge * Math.sin(Math.PI * y / H), steps = b.hi ? 8 : 4, th = 0.022;
  const prof = []; for (let i = 0; i <= steps; i++) { const y = H * i / steps; prof.push([r(y), y]); } for (let i = steps; i >= 0; i--) { const y = H * i / steps; prof.push([r(y) - th, y]); } prof.push(prof[0]);
  const tint = op.color ?? 0xffffff;
  for (let i = 0; i < n; i++) b.add(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), b.hi ? 2 : 1, i / n * TAU + 0.004, TAU / n - 0.008), op.mat ?? 'wood', tint, { M, j: 0.14, pv: op.pv });
  const hoop = op.hoop ?? 'iron';
  for (const f of op.hoops ?? [0.07, 0.24, 0.76, 0.93]) { const y = H * f, rr = r(y); b.add(new THREE.LatheGeometry([[rr - 0.004, y - 0.026], [rr + 0.006, y - 0.022], [rr + 0.007, y + 0.022], [rr - 0.004, y + 0.026]].map(([x, yy]) => new THREE.Vector2(x, yy)), b.S(36)), hoop, 0xffffff, { M, pv: op.pv }); }
  const lid = new THREE.CylinderGeometry(r(H) - th * 0.6, r(H) - th * 0.6, 0.025, b.S(24)); lid.translate(0, H - 0.04, 0); b.add(lid, op.mat ?? 'wood', mulHex(tint, 0.82), { M, pv: op.pv });
  const bot = new THREE.CylinderGeometry(R0 - th * 0.6, R0 - th * 0.6, 0.025, b.S(16)); bot.translate(0, 0.04, 0); b.add(bot, op.mat ?? 'wood', mulHex(tint, 0.7), { M, pv: op.pv });
}
function frustum(b, w0, d0, w1, d1, h, x, y, z, mat, color, op = {}) {   // an open-topped tray / tub with walls of thickness t (bottom w0 x d0, top w1 x d1)
  const t = op.t ?? 0.012, mk = (s) => { const g = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true, Math.PI / 4); const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const top = P.getY(i) > 0; P.setXYZ(i, P.getX(i) * (top ? w1 : w0) * s, P.getY(i) * h, P.getZ(i) * (top ? d1 : d0) * s); } g.computeVertexNormals(); return g; };
  b.geo(mk(1), x, y, z, mat, color, op); b.geo(flip(mk(1 - t * 2 / Math.max(w0, 0.1))), x, y + t * 0.5, z, mat, mulHex(color, 0.8), op);
  b.box(w0, t, d0, x, y - h / 2 + t / 2, z, mat, color, { ...op, r: 0 });
}

const BUILD = {
  // ================= containers
  crate: { cat: 'containers', n: 4, make(b, v) {
    const s = [0.78, 0.9, 1.0, 0.55][v] * b.R(0.94, 1.06), W = v === 2 ? s * 1.7 : s, H = v === 3 ? s * 0.5 : v === 2 ? s * 0.75 : s, D = v === 2 ? s * 0.8 : s;
    const painted = v === 2, mat = painted ? 'paintwood' : 'wood', col = painted ? (b.o.color ?? b.pick([0x4a5a34, 0x3e4a3c, 0x5a5236])) : (b.o.colors?.wood ?? b.pick(WOODT));
    const t = 0.022, gap = v === 0 || v === 3 ? 0.035 : 0.006, n = v === 3 ? 2 : v === 0 ? 4 : 5;
    b.box(W - t * 2.2, H - t * 2.2, D - t * 2.2, 0, H / 2, 0, mat, mulHex(col, v === 0 || v === 3 ? 0.3 : 0.55), { r: 0 });
    const faces = [[0, D / 2, W], [Math.PI, D / 2, W], [Math.PI / 2, W / 2, D], [-Math.PI / 2, W / 2, D]];
    for (const [ry, off, w] of faces) b.slats(w - 0.004, H - 0.01, n, gap, t, MM(TR(0, H / 2, 0), RY(ry), TR(0, 0, off - t / 2)), mat, col, { j: 0.12 });
    if (v !== 3) b.slats(W - 0.004, D - 0.004, v === 0 ? 4 : 5, gap, t, MM(TR(0, H - t / 2, 0), RX(-Math.PI / 2)), mat, col, { j: 0.12 });
    else for (let i = 0; i < 6; i++) b.sphere(0.045, b.R(-W / 2 + 0.1, W / 2 - 0.1), H - 0.04 + b.R(0, 0.03), b.R(-D / 2 + 0.1, D / 2 - 0.1), 'organic', b.pick([0xb82a1a, 0x8aa82a, 0xd88a1a]), { seg: 10 });
    const bw = 0.07, bt = 0.026;   // battens framing each face
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { b.box(bw, H, bt, sx * (W / 2 - bw / 2), H / 2, sz * (D / 2 + bt / 2 - 0.004), mat, mulHex(col, 0.9), { j: 0.08 }); b.box(bt, H, bw, sx * (W / 2 + bt / 2 - 0.004), H / 2, sz * (D / 2 - bw / 2 - 0.004), mat, mulHex(col, 0.9), { j: 0.08 }); }
    if (v === 1 || v === 2) for (const sz of [-1, 1]) { b.box(W - bw * 2, bw, bt, 0, H - bw / 2, sz * (D / 2 + bt / 2 - 0.004), mat, mulHex(col, 0.92)); b.box(W - bw * 2, bw, bt, 0, bw / 2, sz * (D / 2 + bt / 2 - 0.004), mat, mulHex(col, 0.92));
      const L = Math.hypot(W - bw * 2, H - bw * 2), a = Math.atan2(H - bw * 2, W - bw * 2); b.box(L - 0.04, bw * 0.9, bt, 0, H / 2, sz * (D / 2 + bt / 2 - 0.002), mat, mulHex(col, 0.95), { rz: sz * a }); }
    if (v === 1) b.print(sign('crate'), Math.min(W, H) * 0.5, Math.min(W, H) * 0.5, W / 2 + 0.03, H / 2, 0, 0x1a1a1a, { ry: Math.PI / 2 });
    if (v === 2) { b.print(sign('blank'), W * 0.25, 0.08, -W * 0.22, H * 0.62, D / 2 + 0.029, 0xe8e0c0); for (const sx of [-1, 1]) b.box(0.14, 0.03, 0.05, sx * W * 0.32, H * 0.55, D / 2 + 0.04, 'iron', 0xffffff, { fine: true }); }
    if (b.hi) for (const [ry, off, w] of faces) for (let i = 0; i < n; i++) for (const sx of [-1, 1]) b.cyl(0.006, 0.006, 0.006, sx * (w / 2 - bw / 2), (i + 0.5) * H / n, off + 0.026, 'iron', 0xffffff, { rx: Math.PI / 2, seg: 5, M: RY(ry), fine: true });
    return { col: [boxCol(W + 0.05, H, D + 0.05)], mass: W * H * D * 140 };
  } },
  barrel: { cat: 'containers', n: 4, make(b, v) {
    if (v === 0) { barrelParts(b, 0.92 * b.R(0.95, 1.05), 0.27, 0.055, null, { color: b.o.colors?.wood ?? b.pick(WOODT) }); return { col: [cylCol(0.33, 0.92)], mass: 60, body: 'cylinder' }; }
    if (v === 3) { const M = MM(TR(0, 0.36, -0.3), RX(Math.PI / 2)); barrelParts(b, 0.6, 0.2, 0.04, M, { color: b.pick(WOODT), hoops: [0.1, 0.3, 0.7, 0.9], hoop: 'brass' });
      for (const z of [-0.18, 0.18]) b.extrude([[-0.3, 0], [0.3, 0], [0.3, 0.12], [0.2, 0.12], [0.16, 0.2], [-0.16, 0.2], [-0.2, 0.12], [-0.3, 0.12]], 0.06, 0, 0, z, 'wood', 0xa88868, { bevel: 0.006 });
      b.cyl(0.018, 0.018, 0.1, 0, 0.3, 0.33, 'brass', 0xffffff, { rx: Math.PI / 2, seg: 10 }); b.box(0.02, 0.05, 0.02, 0, 0.33, 0.37, 'brass', 0xffffff);
      return { col: [boxCol(0.6, 0.6, 0.7)], mass: 30 }; }
    const H = 0.88, R = v === 2 ? 0.3 : 0.29, col = b.o.color ?? (v === 2 ? b.pick([0x1f4fa0, 0x2a6ab8, 0x1a7a5a, 0xe8e8e0]) : b.pick([0x2a4f8a, 0x8a1e1a, 0xc89a1a, 0x2e5a3a, 0x1a1a1a, 0xb8501a]));
    if (v === 1) { const prof = [[0.001, 0.005], [R - 0.01, 0.005], [R, 0.02], [R, H - 0.02], [R - 0.01, H - 0.004], [0.001, H - 0.004]]; b.lathe(prof, 0, 0, 0, b.rng() < 0.3 ? 'rust' : 'paint', col, { seg: 32 });
      for (const y of [0.012, H * 0.33, H * 0.66, H - 0.012]) b.torus(R + 0.002, 0.011, 0, y, 0, 'paint', mulHex(col, 0.9), { rx: Math.PI / 2, seg: 40 });
      b.cyl(0.03, 0.03, 0.015, R * 0.55, H, 0.05, 'steel', 0xffffff, { seg: 10 }); b.cyl(0.018, 0.018, 0.012, -R * 0.6, H, -0.04, 'steel', 0xffffff, { seg: 8 });
      if (b.rng() < 0.5) b.print(sign('blank'), 0.24, 0.16, 0, H * 0.5, R + 0.004, 0xf0e8c8, { });
      return { col: [cylCol(R, H)], mass: 25, body: 'cylinder' }; }
    const prof = [[0.001, 0.0], [R - 0.04, 0], [R, 0.04], [R, H - 0.06], [R - 0.03, H - 0.01], [R * 0.6, H], [0.001, H]]; b.lathe(prof, 0, 0, 0, 'plastic', col, { seg: 32 });
    for (const y of [H * 0.3, H * 0.62]) b.torus(R + 0.003, 0.014, 0, y, 0, 'plastic', mulHex(col, 0.92), { rx: Math.PI / 2, seg: 40 });
    for (const x of [-0.12, 0.12]) b.cyl(0.04, 0.04, 0.03, x, H + 0.01, 0, 'plastic', mulHex(col, 0.85), { seg: 12 });
    return { col: [cylCol(R, H)], mass: 12, body: 'cylinder' };
  } },
  sack: { cat: 'containers', n: 4, make(b, v) {
    const col = b.o.color ?? b.pick([0xffffff, 0xe8dcc4, 0xc8b49a, 0xd8d0b8]), seed = b.rng() * 50;
    const sack = (x, y, z, ry, up, L) => {
      const g = weld(new THREE.SphereGeometry(1, b.S(22), b.S(16)));
      if (up) deform(g, (p) => { const yy = p.y; const w = yy > 0.55 ? lerp(1, 0.18, smooth(0.55, 0.92, yy)) : 1; const n = fbm3(p.x * 2 + seed, p.y * 2, p.z * 2);
        p.x *= 0.28 * w * (1 + 0.16 * (n - 0.5)) * (yy < -0.6 ? 1.08 : 1); p.z *= 0.22 * w * (1 + 0.16 * (n - 0.5)); p.y = (Math.max(yy, -0.85) + 0.85) * 0.42 + (yy > 0.92 ? (yy - 0.92) * 1.5 : 0); p.y += Math.sin(p.x * 30) * 0.004; });
      else deform(g, (p) => { const n = fbm3(p.x * 2 + seed, p.y * 2 + x, p.z * 2); const sg = (a, e) => Math.sign(a) * Math.pow(Math.abs(a), e);
        p.set(sg(p.x, 0.55) * L * 0.5, sg(p.y, 0.8) * 0.13 * (1 + 0.25 * (n - 0.5)) + 0.13, sg(p.z, 0.6) * 0.3 * (1 + 0.1 * (n - 0.5))); if (p.y < 0.01) p.y = 0.01; });
      b.geo(g, x, y, z, 'burlap', mulHex(col, b.R(0.85, 1.05)), { ry, j: 0.06 });
      if (up) { b.cyl(0.04, 0.05, 0.035, x, y + 0.72, z, 'burlap', mulHex(col, 0.8), { seg: 10 }); b.torus(0.042, 0.008, x, y + 0.7, z, 'burlap', 0xb89a6a, { rx: Math.PI / 2, seg: 16 }); }
    };
    if (v === 0) { sack(0, 0, 0, b.R(0, TAU), true); return { col: [cylCol(0.3, 0.75)], mass: 40, body: 'cylinder' }; }
    if (v === 1) { sack(0, 0, 0, 0, false, 0.95); return { col: [boxCol(0.95, 0.26, 0.6)], mass: 45 }; }
    if (v === 2) { for (let i = 0; i < 3; i++) sack((i - 1) * 0.62, 0, b.R(-0.04, 0.04), b.R(-0.1, 0.1) + Math.PI / 2, false, 0.9); for (let i = 0; i < 2; i++) sack((i - 0.5) * 0.62, 0.22, 0, b.R(-0.1, 0.1) + Math.PI / 2, false, 0.9); sack(0, 0.44, 0, Math.PI / 2 + b.R(-0.2, 0.2), false, 0.9);
      return { col: [boxCol(1.9, 0.7, 0.95)], mass: 270 }; }
    sack(-0.2, 0, 0, 0.3, true); sack(0.25, 0, 0.1, 1.2, true); return { col: [boxCol(1.0, 0.75, 0.6)], mass: 80 };
  } },
  pallet: { cat: 'containers', n: 3, make(b, v) {
    const L = 1.2, W = 0.8, col = v === 2 ? 0x9a9488 : b.pick(WOODT), t = 0.022;
    for (let i = 0; i < 5; i++) { if (v === 2 && i === 3) continue; const z = -W / 2 + 0.05 + i * (W - 0.1) / 4; b.box(L, t, i % 4 === 0 ? 0.145 : 0.1, 0, 0.144 - t / 2, z, 'wood', col, { j: 0.15, rz: v === 2 && i === 1 ? 0.03 : 0 }); }
    for (const x of [-L / 2 + 0.05, 0, L / 2 - 0.05]) { b.box(0.1, t, W, x, 0.144 - t * 1.5, 0, 'wood', mulHex(col, 0.9), { j: 0.12 }); for (const z of [-W / 2 + 0.05, 0, W / 2 - 0.05]) b.box(0.1, 0.078, z === 0 ? 0.1 : 0.145, x, 0.022 + 0.039, z, 'wood', mulHex(col, 0.8), { j: 0.15 }); }
    for (const z of [-W / 2 + 0.07, 0, W / 2 - 0.07]) b.box(L, t, z === 0 ? 0.1 : 0.145, 0, t / 2, z, 'wood', mulHex(col, 0.92), { j: 0.15 });
    if (v === 1) { const h = b.pick([0.5, 0.75, 0.9]); for (let i = 0; i < 4; i++) b.box(0.56, h / 2, 0.38, (i % 2 - 0.5) * 0.58, 0.144 + h / 4 + Math.floor(i / 2) * 0 , (Math.floor(i / 2) - 0.5) * 0.39, 'card', 0xffffff, { j: 0.06, r: 0.008 });
      for (let i = 0; i < 4; i++) b.box(0.56, h / 2, 0.38, (i % 2 - 0.5) * 0.58, 0.144 + h * 0.75, (Math.floor(i / 2) - 0.5) * 0.39, 'card', 0xffffff, { j: 0.06, r: 0.008 });
      b.box(1.19, h * 0.98, 0.79, 0, 0.144 + h / 2, 0, 'glass', 0xe8f0f0, { r: 0.02 }); return { col: [boxCol(L, 0.15 + h, W)], mass: 25 + h * 120 }; }
    return { col: [boxCol(L, 0.144, W)], mass: 22 };
  } },
  box: { cat: 'containers', n: 4, make(b, v) {
    const cb = (w, h, d, x, y, z, ry, open) => { const M = MM(TR(x, y, z), RY(ry));
      if (!open) { b.box(w, h, d, 0, h / 2, 0, 'card', 0xffffff, { r: 0.006, j: 0.05, M }); b.box(0.05, 0.002, d + 0.004, 0, h + 0.001, 0, 'plastic', 0xc8a868, { r: 0, M }); b.box(0.05, h * 0.3, 0.002, 0, h * 0.85, d / 2 + 0.001, 'plastic', 0xc8a868, { r: 0, M }); b.box(0.05, h * 0.3, 0.002, 0, h * 0.85, -d / 2 - 0.001, 'plastic', 0xc8a868, { r: 0, M }); return; }
      frustum(b, w, d, w, d, h, 0, h / 2, 0, 'card', 0xffffff, { M, t: 0.006 });
      for (const [a, ox, oz, fw] of [[0, 0, d / 2, w], [Math.PI, 0, -d / 2, w], [Math.PI / 2, w / 2, 0, d], [-Math.PI / 2, -w / 2, 0, d]]) b.box(fw, d / 2 * 0.95, 0.005, 0, 0, 0, 'card', 0xe8e0d0, { r: 0, M: MM(M, TR(ox, h, oz), RY(a), RX(-b.R(0.3, 0.9)), TR(0, d / 4 * 0.95, 0)) });
    };
    if (v === 0) { cb(0.5, 0.36, 0.38, 0, 0, 0, 0, false); return { col: [boxCol(0.5, 0.36, 0.38)], mass: 6 }; }
    if (v === 1) { cb(0.55, 0.4, 0.42, 0, 0, 0, 0, true); return { col: [boxCol(0.55, 0.4, 0.42)], mass: 2 }; }
    if (v === 2) { cb(0.6, 0.42, 0.45, 0, 0, 0, 0, false); cb(0.5, 0.36, 0.4, b.R(-0.04, 0.04), 0.42, 0, b.R(-0.2, 0.2), false); cb(0.36, 0.28, 0.3, b.R(-0.05, 0.05), 0.78, 0, b.R(-0.3, 0.3), false); return { col: [boxCol(0.6, 1.06, 0.45)], mass: 14 }; }
    cb(0.32, 0.22, 0.26, 0, 0, 0, 0, false); return { col: [boxCol(0.32, 0.22, 0.26)], mass: 3 };
  } },
  chest: { cat: 'containers', n: 3, interactive: 'open', make(b, v) {
    const W = [0.9, 0.82, 1.0][v], D = [0.52, 0.48, 0.56][v], H = [0.42, 0.42, 0.46][v], col = v === 1 ? (b.o.color ?? b.pick([0x2e4c6e, 0x6a2a22, 0x3a5a3a])) : (b.o.colors?.wood ?? b.pick([0xc8a888, 0xa88870, 0xe0c8a8]));
    const mat = v === 1 ? 'paintwood' : 'wood', band = v === 2 ? 'brass' : 'iron', t = 0.025;
    for (const [ry, off, w] of [[0, D / 2, W], [Math.PI, D / 2, W], [Math.PI / 2, W / 2, D], [-Math.PI / 2, W / 2, D]]) b.slats(w, H, 3, 0.004, t, MM(TR(0, H / 2, 0), RY(ry), TR(0, 0, off - t / 2)), mat, col, { j: 0.1 });
    b.box(W - t * 2, 0.02, D - t * 2, 0, 0.03, 0, mat, mulHex(col, 0.6), { r: 0 }); b.box(W - t * 2, H - 0.05, D - t * 2, 0, H / 2, 0, 'fabric', v === 2 ? 0x6a1a22 : 0x2a1e18, { r: 0, rx: 0, sy: 1 });
    for (const x of [-W * 0.33, W * 0.33]) { b.box(0.05, H + 0.004, D + 0.012, x, H / 2, 0, band, 0xffffff, { r: 0.004 }); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.07, H * 0.35, 0.07, sx * (W / 2 - 0.03), H * 0.17, sz * (D / 2 - 0.03), band, 0xffffff, { r: 0.005, fine: true });
    if (v !== 1) { const coin = (x, y, z) => b.cyl(0.018, 0.018, 0.004, x, y, z, 'gold', 0xffffff, { seg: 10, rx: b.R(-0.4, 0.4), rz: b.R(-0.4, 0.4), fine: true });
      const g = new THREE.SphereGeometry(1, b.S(16), b.S(8), 0, TAU, 0, Math.PI / 2); g.scale(W * 0.44, 0.1, D * 0.42); b.geo(g, 0, H - 0.05, 0, 'gold', 0xe8b848, {}); for (let i = 0; i < (b.hi ? 60 : 0); i++) { const a = b.R(0, TAU), r = Math.sqrt(b.rng()); coin(Math.cos(a) * r * W * 0.4, H - 0.05 + 0.1 * Math.sqrt(1 - r * r) + 0.004, Math.sin(a) * r * D * 0.38); }
      if (v === 2) b.sphere(0.035, 0.08, H + 0.05, 0.02, 'glass', 0xff2040, { seg: 8 }); }
    b.pivot('lid', 0, H, -D / 2);
    if (v === 1) { b.slats(W + 0.01, D + 0.01, 4, 0.003, t, MM(TR(0, H + t / 2, 0), RX(-Math.PI / 2)), mat, col, { pv: 'lid' }); b.box(W + 0.02, 0.05, 0.02, 0, H + 0.02, D / 2 + 0.006, mat, mulHex(col, 0.9), { pv: 'lid' });
      for (const x of [-W * 0.33, W * 0.33]) b.box(0.05, 0.03, D + 0.03, x, H + 0.03, 0, band, 0xffffff, { pv: 'lid' }); }
    else { const R = D / 2 + 0.002, n = 6; for (let i = 0; i < n; i++) { const a0 = i / n * Math.PI, g = new THREE.CylinderGeometry(R, R, W, 2, 1, false, a0 + 0.005, Math.PI / n - 0.01); g.rotateZ(Math.PI / 2); g.scale(1, 0.62, 1); g.translate(0, H, 0); b.add(g, mat, col, { j: 0.12, pv: 'lid' }); }
      for (const x of [-W * 0.33, W * 0.33]) { const g = new THREE.CylinderGeometry(R + 0.008, R + 0.008, 0.05, b.S(16), 1, true, 0, Math.PI); g.rotateZ(Math.PI / 2); g.scale(1, 0.62, 1); g.translate(x, H, 0); b.add(g, band, 0xffffff, { pv: 'lid' }); }
    }
    b.box(0.1, 0.12, 0.02, 0, H - 0.02, D / 2 + 0.012, band, 0xffffff, { r: 0.008 }); b.box(0.03, 0.04, 0.01, 0, H - 0.04, D / 2 + 0.024, 'iron', 0x222222, { fine: true });
    return { col: [boxCol(W, H + (v === 1 ? 0.03 : D * 0.32), D)], mass: 35, open: { pv: 'lid', axis: 'x', angle: -1.9 } };
  } },
  bucket: { cat: 'containers', n: 3, make(b, v) {
    if (v === 0) { const prof = [[0.12, 0], [0.155, 0.3], [0.14, 0.3], [0.107, 0.02], [0.001, 0.02]]; b.lathe([[0.001, 0], ...prof], 0, 0, 0, 'wood', b.pick(WOODT), { seg: 16, j: 0.1 }); for (const y of [0.06, 0.25]) b.torus(0.125 + y * 0.1, 0.006, 0, y, 0, 'iron', 0xffffff, { rx: Math.PI / 2 }); b.tube([[-0.15, 0.29, 0], [0, 0.48, 0], [0.15, 0.29, 0]], 0.008, 'burlap', 0xc8b088, {}); return { col: [cylCol(0.16, 0.32)], mass: 3 }; }
    const prof = [[0.001, 0], [0.11, 0], [0.145, 0.3], [0.152, 0.305], [0.14, 0.3], [0.103, 0.008], [0.001, 0.008]];
    b.lathe(prof, 0, 0, 0, v === 1 ? 'steel' : 'paint', v === 1 ? 0xffffff : (b.o.color ?? b.pick([0xc83a2a, 0x2a5aa8, 0xe8c02a])), { seg: 28 }); for (const y of [0.1, 0.2]) b.torus(0.124 + y * 0.11, 0.004, 0, y, 0, 'steel', 0xdddddd, { rx: Math.PI / 2, seg: 32 });
    b.tube([[-0.148, 0.28, 0], [-0.1, 0.42, 0], [0.1, 0.42, 0], [0.148, 0.28, 0]], 0.004, 'steel', 0xffffff, {});
    if (v === 2) b.cyl(0.14, 0.14, 0.004, 0, 0.24, 0, 'water', 0xffffff, { seg: 24 });
    return { col: [cylCol(0.15, 0.31)], mass: 2 };
  } },
  pottery: { cat: 'containers', n: 5, make(b, v) {
    const col = b.o.color ?? b.pick([0xffffff, 0xe8c8b0, 0xd8a888, 0xb87858]); const mat = b.rng() < 0.3 && v !== 3 ? 'stone' : 'terracotta';
    const P = [[[0.001, 0], [0.04, 0.02], [0.16, 0.25], [0.19, 0.42], [0.14, 0.6], [0.06, 0.7], [0.05, 0.82], [0.075, 0.86], [0.05, 0.87]],   // amphora
      [[0.001, 0], [0.09, 0], [0.11, 0.08], [0.16, 0.22], [0.12, 0.38], [0.08, 0.46], [0.11, 0.52], [0.1, 0.53]],                              // vase
      [[0.001, 0], [0.09, 0], [0.13, 0.1], [0.13, 0.2], [0.08, 0.3], [0.07, 0.34], [0.09, 0.37], [0.085, 0.375]],                                // jug
      [[0.001, 0], [0.14, 0], [0.2, 0.08], [0.21, 0.18], [0.19, 0.24], [0.205, 0.26], [0.2, 0.265]],                                            // cooking pot
      [[0.001, 0], [0.16, 0], [0.26, 0.25], [0.28, 0.5], [0.22, 0.72], [0.16, 0.78], [0.18, 0.82], [0.17, 0.83]]][v];                           // storage jar
    const inner = P.slice(1).reverse().map(([r, y]) => [Math.max(r - 0.012, 0.001), Math.max(y, 0.03)]).slice(0, 3);
    b.lathe([...P, ...inner], 0, 0, 0, v === 3 ? 'iron' : mat, v === 3 ? 0xffffff : col, { seg: 28, vc: (x, y, z, c) => { if (v !== 3 && Math.abs(y - P[Math.floor(P.length / 2)][1]) < 0.02) c.multiplyScalar(0.55); } });
    if (v === 0) for (const s of [-1, 1]) b.tube([[s * 0.06, 0.78, 0], [s * 0.15, 0.78, 0], [s * 0.15, 0.6, 0]], 0.014, mat, col, {});
    if (v === 2) b.tube([[0.07, 0.33, 0], [0.17, 0.3, 0], [0.13, 0.12, 0]], 0.012, mat, col, {});
    if (v === 3) { for (const s of [-1, 1]) b.torus(0.03, 0.006, s * 0.215, 0.22, 0, 'iron', 0xffffff, { ry: Math.PI / 2, seg: 12 }); }
    const top = P[P.length - 1][1], rmax = Math.max(...P.map((p) => p[0]));
    return { col: [cylCol(rmax, top)], mass: 4 + top * 12, body: 'cylinder' };
  } },
  basket: { cat: 'containers', n: 4, make(b, v) {
    const R = 0.22, H = 0.2, n = b.hi ? 28 : 12;
    b.lathe([[0.001, 0], [R * 0.8, 0], [R, H], [R - 0.015, H], [R * 0.8 - 0.015, 0.015], [0.001, 0.015]], 0, 0, 0, 'straw', 0xffffff, { seg: n, vc: (x, y, z, c) => { const a = Math.atan2(z, x); c.multiplyScalar(0.82 + 0.18 * Math.sign(Math.sin(a * 14 + Math.floor(y * 40) * 1.6))); } });
    b.torus(R, 0.012, 0, H, 0, 'straw', 0xc8a868, { rx: Math.PI / 2, seg: 32 }); b.tube([[-R, H, 0], [-R * 0.6, H + 0.2, 0], [R * 0.6, H + 0.2, 0], [R, H, 0]], 0.011, 'straw', 0xd8b878, {});
    const fill = [[0xb82a1a, 0x8aa82a, 0xc84a1a], [0xe88a1a, 0xf0a020], [0xc89048, 0xa87030], null][v];
    if (fill) for (let i = 0; i < (b.hi ? 14 : 6); i++) { const a = b.R(0, TAU), r = b.R(0, R * 0.7); if (v === 2) b.sphere(0.06, Math.cos(a) * r, H - 0.02, Math.sin(a) * r, 'organic', b.pick(fill), { sx: 1.6, sy: 0.7, ry: b.R(0, 3), seg: 10 }); else b.sphere(0.042, Math.cos(a) * r, H - 0.03 + b.R(0, 0.04), Math.sin(a) * r, 'organic', b.pick(fill), { seg: 10 }); }
    return { col: [cylCol(R, H + 0.2)], mass: 3 };
  } },
  woodpile: { cat: 'containers', n: 3, make(b, v) {
    if (v === 1) { for (let r = 0; r < 4; r++) for (let i = 0; i < 6 - r; i++) b.log(0.11 * b.R(0.85, 1.1), b.R(1.7, 2.1), 0, 0.11 + r * 0.19, (i - (5 - r) / 2) * 0.22 + b.R(-0.02, 0.02), { rz: 0, rx: Math.PI / 2, ry: Math.PI / 2 + b.R(-0.05, 0.05) });
      return { col: [boxCol(2, 0.8, 1.4)], mass: 300 }; }
    if (v === 2) { for (let i = 0; i < 7; i++) b.log(b.R(0.12, 0.2), b.R(1.2, 3.2), b.R(-0.3, 0.3), 0.15 + (i > 3 ? 0.3 : 0), (i % 4 - 1.5) * 0.36, { rz: 0, rx: Math.PI / 2, ry: Math.PI / 2 + b.R(-0.15, 0.15) }); return { col: [boxCol(3, 0.7, 1.4)], mass: 400 }; }
    const W = 1.6, Hh = 1.0; for (let x = -W / 2 + 0.08; x < W / 2; x += 0.13) for (let y = 0.07; y < Hh; y += 0.12) { if (b.rng() < 0.06) continue;
      const split = b.rng() < 0.6, g = new THREE.CylinderGeometry(0.065, 0.065, 0.45, split ? 3 : b.S(7), 1); g.rotateX(Math.PI / 2); g.rotateZ(b.R(0, TAU)); g.translate(x + b.R(-0.015, 0.015), y, b.R(-0.03, 0.03)); b.add(g, 'wood', b.pick(WOODT), { j: 0.2 }); }
    for (const x of [-W / 2 - 0.05, W / 2 + 0.05]) b.box(0.08, Hh + 0.2, 0.08, x, (Hh + 0.2) / 2, 0, 'wood', 0x8a7a6a);
    return { col: [boxCol(W + 0.2, Hh, 0.5)], mass: 250 };
  } },
  haybale: { cat: 'containers', n: 3, make(b, v) {
    const straw = (y) => (x, yy, z, c) => c.multiplyScalar(0.82 + 0.25 * fbm3(x * 9, yy * 30, z * 9));
    if (v === 1) { const R = 0.75, L = 1.2; b.cyl(R, R, L, 0, R, 0, 'straw', 0xffffff, { rz: Math.PI / 2, seg: 28, vc: straw() }); const sp = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU * 5, r = R * (i / 40); sp.push([L / 2 + 0.005, R + Math.sin(a) * r, Math.cos(a) * r]); } b.tube(sp, 0.01, 'straw', 0xb89848, { seg: 200, radial: 4, fine: true }); b.tube(sp.map(([x, y, z]) => [-x, y, z]), 0.01, 'straw', 0xb89848, { seg: 200, radial: 4, fine: true }); return { col: [{ type: 'cylinder', radius: R, height: L, position: [0, R, 0] }], mass: 300 }; }
    const bale = (x, y, z, ry) => { b.box(1.0, 0.4, 0.5, x, y + 0.2, z, 'straw', 0xffffff, { r: 0.07, seg: 2, ry, vc: straw() }); for (const o of [-0.25, 0.25]) b.box(0.012, 0.42, 0.52, x + Math.cos(ry) * o, y + 0.2, z - Math.sin(ry) * o, 'burlap', 0xd8c090, { r: 0.004, ry, fine: true }); };
    if (v === 0) { bale(0, 0, 0, 0); return { col: [boxCol(1, 0.4, 0.5)], mass: 25 }; }
    bale(0, 0, -0.27, 0); bale(0, 0, 0.27, 0.04); bale(0.05, 0.4, 0, Math.PI / 2 + 0.1); bale(-0.3, 0, 0.9, 1.2);
    return { col: [boxCol(1.1, 0.8, 1.1)], mass: 100 };
  } },
};

// ================= lights
Object.assign(BUILD, {
  lantern: { cat: 'lights', n: 4, interactive: 'toggle', make(b, v) {
    const warm = 0xffb45a;
    if (v === 0) { const M = 'iron', c = 0xffffff;
      b.cyl(0.09, 0.1, 0.035, 0, 0.0175, 0, M, c, { seg: 16 }); b.cyl(0.07, 0.07, 0.17, 0, 0.12, 0, 'glass', 0xfff0d8, { seg: 16, open: true });
      for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4; b.cyl(0.006, 0.006, 0.19, Math.cos(a) * 0.075, 0.125, Math.sin(a) * 0.075, M, c, { seg: 5 }); }
      b.lathe([[0.09, 0.21], [0.085, 0.225], [0.05, 0.27], [0.025, 0.29], [0.022, 0.31]], 0, 0, 0, M, c, { seg: 16 }); b.torus(0.04, 0.005, 0, 0.345, 0, M, c, { seg: 16 });
      b.cyl(0.02, 0.025, 0.04, 0, 0.055, 0, 'brass', 0xffffff, { seg: 10 }); b.lathe([[0.001, 0.075], [0.013, 0.09], [0.01, 0.12], [0.001, 0.135]], 0, 0, 0, 'glow', warm, { seg: 8 });
      return { col: [cylCol(0.1, 0.36)], mass: 1.2, lights: [{ p: [0, 0.12, 0], color: 0xffa040, intensity: 1.6, distance: 6 }] }; }
    if (v === 1) { const col = b.o.color ?? b.pick([0xd8281a, 0xe8781a, 0xf0e0b0]); const prof = []; for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI; prof.push([Math.sin(a) * 0.17 + 0.03, 0.02 + (1 - Math.cos(a)) * 0.17]); }
      b.lathe(prof, 0, 0, 0, 'glow', col, { seg: 20, vc: (x, y, z, c) => { const a = Math.atan2(z, x); c.multiplyScalar(0.8 + 0.2 * Math.abs(Math.cos(a * 10))); } });
      for (let i = 1; i < 10; i++) { const a = i / 10 * Math.PI; b.torus(Math.sin(a) * 0.17 + 0.03, 0.002, 0, 0.02 + (1 - Math.cos(a)) * 0.17, 0, 'iron', 0x3a2a1a, { rx: Math.PI / 2, seg: 24, radial: 3, fine: true }); }
      for (const y of [0.01, 0.37]) b.cyl(0.05, 0.05, 0.03, 0, y, 0, 'paint', 0x1a1a1a, { seg: 12 }); b.cyl(0.002, 0.002, 0.3, 0, 0.53, 0, 'burlap', 0x2a2a2a, { seg: 3 });
      return { col: [cylCol(0.2, 0.4)], mass: 0.3, lights: [{ p: [0, 0.2, 0], color: col === 0xf0e0b0 ? 0xffd090 : 0xff6a3a, intensity: 1.2, distance: 5 }], contact: false }; }
    if (v === 2) { const col = b.o.color ?? b.pick([0xc82a1a, 0x2a4a7a, 0x3a5a3a, 0x8a8a7a]);
      b.lathe([[0.001, 0], [0.09, 0], [0.1, 0.02], [0.1, 0.06], [0.07, 0.08], [0.001, 0.08]], 0, 0, 0, 'paint', col, { seg: 20 });
      b.lathe([[0.04, 0.08], [0.075, 0.12], [0.085, 0.17], [0.07, 0.24], [0.04, 0.27]], 0, 0, 0, 'glass', 0xfff4e4, { seg: 20 });
      for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; b.tube([[Math.cos(a) * 0.08, 0.08, Math.sin(a) * 0.08], [Math.cos(a) * 0.1, 0.17, Math.sin(a) * 0.1], [Math.cos(a) * 0.065, 0.27, Math.sin(a) * 0.065]], 0.004, 'paint', col, { seg: 12, radial: 4 }); }
      b.lathe([[0.075, 0.27], [0.08, 0.28], [0.05, 0.31], [0.015, 0.33]], 0, 0, 0, 'paint', col, { seg: 16 }); b.tube([[-0.1, 0.06, 0], [-0.11, 0.3, 0], [0, 0.4, 0], [0.11, 0.3, 0], [0.1, 0.06, 0]], 0.0035, 'steel', 0xffffff, { seg: 30, radial: 4 });
      b.lathe([[0.001, 0.12], [0.012, 0.14], [0.006, 0.18], [0.001, 0.19]], 0, 0, 0, 'glow', warm, { seg: 8 });
      return { col: [cylCol(0.1, 0.4)], mass: 1.5, lights: [{ p: [0, 0.16, 0], color: 0xffa040, intensity: 1.4, distance: 6 }] }; }
    const st = 'stone', sc = b.pick([0xffffff, 0xd8d4c8, 0xb8b8a8]);   // a stone garden lantern
    b.lathe([[0.001, 0], [0.32, 0], [0.33, 0.05], [0.26, 0.12], [0.1, 0.14], [0.08, 0.5], [0.16, 0.56], [0.26, 0.6], [0.26, 0.66], [0.001, 0.66]], 0, 0, 0, st, sc, { seg: 6 });
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4; b.box(0.07, 0.3, 0.07, Math.cos(a) * 0.17, 0.81, Math.sin(a) * 0.17, st, sc); }
    b.box(0.24, 0.24, 0.24, 0, 0.81, 0, 'glow', 0xffd8a0, { r: 0.01 }); b.box(0.36, 0.04, 0.36, 0, 0.98, 0, st, sc, { ry: Math.PI / 4 });
    const roof = new THREE.ConeGeometry(0.42, 0.22, 6); roof.translate(0, 1.11, 0); b.add(roof, st, mulHex(sc, 0.95)); b.sphere(0.06, 0, 1.25, 0, st, sc, { seg: 10 });
    return { col: [cylCol(0.33, 1.3)], mass: 160, lights: [{ p: [0, 0.81, 0], color: 0xffb060, intensity: 2, distance: 7 }] };
  } },
  lamp_post: { cat: 'lights', n: 4, interactive: 'toggle', make(b, v) {
    const M = v === 2 ? 'wood' : 'iron', col = v === 2 ? 0xa08a70 : (b.o.color ?? b.pick([0x1c1e20, 0x1c2a22, 0x22262c]));
    const head = (x, y, z, s = 1) => {   // a four-sided Victorian lantern head
      b.lathe([[0.04, 0], [0.06, 0.03], [0.14, 0.06], [0.15, 0.08]].map(([r, yy]) => [r * s, yy * s]), x, y, z, 'iron', col, { seg: 4, phi: Math.PI / 4 });
      b.lathe([[0.15, 0.08], [0.2, 0.42], [0.001, 0.42]].map(([r, yy]) => [r * s, yy * s]), x, y, z, 'glass', 0xfff4e0, { seg: 4, phi: Math.PI / 4 });
      for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; b.rod([x + Math.cos(a) * 0.15 * s, y + 0.08 * s, z + Math.sin(a) * 0.15 * s], [x + Math.cos(a) * 0.2 * s, y + 0.42 * s, z + Math.sin(a) * 0.2 * s], 0.01 * s, 'iron', col, { seg: 5 }); }
      b.lathe([[0.22, 0.42], [0.24, 0.44], [0.12, 0.55], [0.04, 0.6], [0.05, 0.64], [0.001, 0.7]].map(([r, yy]) => [r * s, yy * s]), x, y, z, 'iron', col, { seg: 4, phi: Math.PI / 4 });
      b.sphere(0.03 * s, x, y + 0.72 * s, z, 'iron', col, { seg: 8 }); b.lathe([[0.001, 0.12], [0.04, 0.18], [0.04, 0.26], [0.001, 0.32]].map(([r, yy]) => [r * s, yy * s]), x, y, z, 'glow', 0xfff0d0, { seg: 10 });
      return [x, y + 0.24 * s, z];
    };
    if (v === 0 || v === 1) {
      const H = 3.2;
      b.lathe([[0.001, 0], [0.2, 0], [0.2, 0.08], [0.16, 0.12], [0.15, 0.4], [0.12, 0.45], [0.1, 0.6], [0.075, 0.7]], 0, 0, 0, 'iron', col, { seg: 20, vc: (x, y, z, c) => { if (y > 0.12 && y < 0.4) c.multiplyScalar(0.75 + 0.25 * Math.abs(Math.cos(Math.atan2(z, x) * 8))); } });
      const shaft = new THREE.CylinderGeometry(0.05, 0.065, H - 0.7, b.S(24), 1, true); deform(shaft, (p) => { const a = Math.atan2(p.z, p.x), k = 1 + 0.08 * Math.max(0, Math.cos(a * 12)); p.x *= k; p.z *= k; }); b.geo(shaft, 0, 0.7 + (H - 0.7) / 2, 0, 'iron', col);
      b.lathe([[0.05, H - 0.05], [0.08, H], [0.08, H + 0.04], [0.06, H + 0.06]], 0, 0, 0, 'iron', col, { seg: 16 }); b.box(0.5, 0.03, 0.03, 0, H - 0.25, 0, 'iron', col, { r: 0.008 });
      for (const s of [-1, 1]) b.sphere(0.022, s * 0.25, H - 0.25, 0, 'iron', col, { seg: 8 });
      const lights = [];
      if (v === 0) lights.push(head(0, H + 0.06, 0));
      else { for (const s of [-1, 1]) { b.tube([[0, H - 0.1, 0], [s * 0.25, H + 0.05, 0], [s * 0.5, H + 0.1, 0], [s * 0.62, H + 0.02, 0]], 0.022, 'iron', col, { seg: 24 }); b.tube([[s * 0.1, H - 0.2, 0], [s * 0.35, H - 0.05, 0], [s * 0.5, H + 0.08, 0]], 0.012, 'iron', col, { seg: 16 }); lights.push(head(s * 0.62, H - 0.04, 0, 0.8)); }
        b.sphere(0.05, 0, H + 0.15, 0, 'iron', col, { seg: 10 }); }
      return { col: [cylCol(0.2, H + 0.8)], mass: 180, lights: lights.map((p) => ({ p, color: 0xffc070, intensity: 6, distance: 14 })) };
    }
    if (v === 2) { const H = 2.8; b.box(0.14, H, 0.14, 0, H / 2, 0, 'wood', col, { r: 0.015, j: 0.05 }); b.beam([0, H - 0.1, 0], [0.62, H - 0.1, 0], 0.08, 0.1, 'wood', col); b.beam([0, H - 0.6, 0], [0.45, H - 0.12, 0], 0.06, 0.06, 'wood', col);
      b.cyl(0.004, 0.004, 0.18, 0.58, H - 0.24, 0, 'iron', 0xffffff, { seg: 3 }); const L = [0.58, H - 0.72, 0];
      b.cyl(0.09, 0.1, 0.035, L[0], L[1], 0, 'iron', 0x2a2a2a, { seg: 12 }); b.cyl(0.07, 0.07, 0.17, L[0], L[1] + 0.1, 0, 'glass', 0xfff0d8, { seg: 12, open: true });
      for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + 0.78; b.cyl(0.006, 0.006, 0.19, L[0] + Math.cos(a) * 0.075, L[1] + 0.1, Math.sin(a) * 0.075, 'iron', 0x2a2a2a, { seg: 4 }); }
      b.lathe([[0.09, 0.19], [0.05, 0.25], [0.02, 0.29]], L[0], L[1], 0, 'iron', 0x2a2a2a, { seg: 12 }); b.sphere(0.022, L[0], L[1] + 0.1, 0, 'glow', 0xffb050, { seg: 8, sy: 1.6 });
      b.rock(0.2, 0.1, 0.05, 0.12, 'stone', 0xffffff, {}); b.rock(0.16, -0.12, 0.04, -0.06, 'stone', 0xffffff, {});
      return { col: [boxCol(0.2, H, 0.2, 0, H / 2, 0)], mass: 60, lights: [{ p: [L[0], L[1] + 0.1, 0], color: 0xffa050, intensity: 2.5, distance: 9 }] }; }
    const H = 3.4; b.cyl(0.06, 0.08, H, 0, H / 2, 0, 'paint', b.o.color ?? 0x2a3a3a, { seg: 16 }); b.cyl(0.12, 0.13, 0.25, 0, 0.125, 0, 'paint', b.o.color ?? 0x2a3a3a, { seg: 16 });
    b.cyl(0.09, 0.07, 0.06, 0, H + 0.02, 0, 'steel', 0xffffff, { seg: 16 }); b.sphere(0.24, 0, H + 0.26, 0, 'glow', 0xfff6e8, { seg: 24 });
    return { col: [cylCol(0.12, H + 0.5)], mass: 90, lights: [{ p: [0, H + 0.26, 0], color: 0xfff0d8, intensity: 6, distance: 14 }] };
  } },
  street_light: { cat: 'lights', n: 3, interactive: 'toggle', make(b, v) {
    const H = [8, 7, 9][v], M = 'steel', col = v === 1 ? (b.o.color ?? 0x3a3e44) : 0xc8c8c8, mat = v === 1 ? 'paint' : M;
    b.cyl(0.07, 0.12, H, 0, H / 2, 0, mat, col, { seg: 16 }); b.cyl(0.18, 0.2, 0.5, 0, 0.25, 0, mat, mulHex(col, 0.9), { seg: 16 }); b.box(0.42, 0.04, 0.42, 0, 0.02, 0, 'concrete', 0xffffff, { r: 0.01 });
    b.box(0.1, 0.22, 0.02, 0, 0.9, 0.18, mat, mulHex(col, 0.9), { r: 0.005, fine: true });
    const arm = (s) => { const L = v === 1 ? 1.4 : 2.0;
      if (v === 1) { b.box(L, 0.07, 0.07, s * L / 2, H + 0.02, 0, mat, col, { r: 0.01 }); b.box(0.7, 0.07, 0.3, s * (L - 0.2), H - 0.02, 0, mat, mulHex(col, 0.85), { r: 0.02 }); b.box(0.6, 0.012, 0.22, s * (L - 0.2), H - 0.06, 0, 'glow', 0xf0f6ff, { r: 0.004 }); return [s * (L - 0.2), H - 0.15, 0]; }
      b.tube([[0, H - 0.6, 0], [s * 0.1, H - 0.1, 0], [s * 0.6, H + 0.25, 0], [s * L * 0.8, H + 0.32, 0], [s * L, H + 0.3, 0]], 0.045, M, col, { seg: 30 });
      const hd = new THREE.SphereGeometry(1, b.S(16), b.S(10)); hd.scale(0.42, 0.11, 0.2); b.geo(hd, s * (L + 0.25), H + 0.25, 0, 'paint', 0x9aa0a4, { rz: s * 0.08 });
      const lens = new THREE.SphereGeometry(1, b.S(14), b.S(6), 0, TAU, Math.PI / 2, Math.PI / 2); lens.scale(0.34, 0.06, 0.15); b.geo(lens, s * (L + 0.25), H + 0.235, 0, 'glow', 0xffd8a0, { rz: s * 0.08 }); return [s * (L + 0.25), H + 0.12, 0]; };
    const lights = v === 2 ? [arm(1), arm(-1)] : [arm(1)];
    return { col: [cylCol(0.2, H)], mass: 300, lights: lights.map((p) => ({ p, color: v === 1 ? 0xeef4ff : 0xffc888, intensity: 40, distance: 26 })) };
  } },
  torch: { cat: 'lights', n: 3, make(b, v) {
    if (v === 0) { const H = 1.7; b.cyl(0.025, 0.03, H, 0, H / 2, 0, 'straw', 0xc8a868, { seg: 8, vc: (x, y, z, c) => { if (Math.abs((y % 0.35) - 0.17) < 0.012) c.multiplyScalar(0.6); } }); b.lathe([[0.03, H - 0.05], [0.07, H + 0.08], [0.06, H + 0.1], [0.025, H - 0.02]], 0, 0, 0, 'straw', 0x8a6a3a, { seg: 10 });
      b.sphere(0.05, 0, H + 0.08, 0, 'char', 0xffffff, { seg: 8 }); return { col: [cylCol(0.08, H + 0.2)], mass: 2, fire: { p: [0, H + 0.08, 0], scale: 0.14, smoke: false }, lights: [{ p: [0, H + 0.3, 0], color: 0xff8a3a, intensity: 3, distance: 8, flicker: true, always: true }] }; }
    if (v === 1) { b.box(0.04, 0.2, 0.12, 0, 1.6, -0.06, 'iron', 0x2a2a2a, { r: 0.01 }); b.rod([0, 1.55, 0], [0, 1.62, 0.18], 0.012, 'iron', 0x2a2a2a); b.torus(0.04, 0.007, 0, 1.64, 0.2, 'iron', 0x2a2a2a, { rx: Math.PI / 2, seg: 12 });
      b.rod([0, 1.42, 0.13], [0, 1.85, 0.24], 0.025, 'wood', 0x8a6a4a, { r2: 0.03 }); b.sphere(0.045, 0, 1.86, 0.24, 'burlap', 0x3a2a1a, { seg: 8, sy: 1.4 });
      return { col: [boxCol(0.15, 0.5, 0.35, 0, 1.6, 0.1)], mass: 2, contact: false, fire: { p: [0, 1.88, 0.24], scale: 0.12, smoke: false }, lights: [{ p: [0, 2.05, 0.3], color: 0xff8a3a, intensity: 3, distance: 8, flicker: true, always: true }] }; }
    b.tube([[0, 0, 0], [0, 1.2, 0]], 0.03, 'iron', 0x2a2a2a, { seg: 2 }); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; b.rod([0, 0.3, 0], [Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3], 0.018, 'iron', 0x2a2a2a); }
    b.lathe([[0.03, 1.2], [0.14, 1.32], [0.15, 1.38], [0.13, 1.38], [0.02, 1.25]], 0, 0, 0, 'iron', 0x2a2a2a, { seg: 12 }); for (let i = 0; i < 5; i++) b.log(0.03, 0.2, b.R(-0.05, 0.05), 1.36, b.R(-0.05, 0.05), { ry: b.R(0, 3), rz: Math.PI / 2 + b.R(-0.3, 0.3), charred: true });
    return { col: [cylCol(0.3, 1.4)], mass: 15, fire: { p: [0, 1.36, 0], scale: 0.2 }, lights: [{ p: [0, 1.7, 0], color: 0xff8a3a, intensity: 5, distance: 10, flicker: true, always: true }] };
  } },
});
// ================= furniture
Object.assign(BUILD, {
  bench: { cat: 'furniture', n: 4, make(b, v) {
    const L = [1.8, 1.6, 1.7, 1.8][v];
    if (v === 0 || v === 3) { const fc = v === 0 ? (b.o.colors?.iron ?? 0x1e2420) : 0x5a5e62, fm = v === 0 ? 'iron' : 'steel', wc = b.o.colors?.wood ?? b.pick(WOODT), wm = v === 3 ? b.pick(['wood', 'paint']) : 'wood', wcol = wm === 'paint' ? (b.o.color ?? b.pick([0x2e5a3a, 0x3a5a7a, 0x8a2a22])) : wc;
      for (const x of [-L / 2 + 0.12, L / 2 - 0.12]) { if (v === 0) b.extrude([[-0.28, 0], [-0.22, 0], [-0.18, 0.4], [0.2, 0.4], [0.24, 0], [0.3, 0], [0.26, 0.45], [0.25, 0.48], [0.31, 0.62], [0.27, 0.66], [0.2, 0.5], [-0.12, 0.44], [-0.2, 0.86], [-0.27, 0.88], [-0.24, 0.45]], 0.035, x, 0, 0, fm, fc, { ry: Math.PI / 2, bevel: 0.006 });
        else { b.tube([[x, 0, 0.25], [x, 0.42, 0.22], [x, 0.43, -0.2], [x, 0.85, -0.28]], 0.02, fm, fc, { seg: 20, tension: 0.2 }); b.tube([[x, 0, -0.22], [x, 0.42, -0.2]], 0.02, fm, fc, { seg: 4 }); } }
      for (let i = 0; i < 4; i++) b.box(L, 0.035, 0.08, 0, 0.44, 0.17 - i * 0.105, wm, wcol, { r: 0.008, j: 0.1 });
      for (let i = 0; i < 3; i++) { const y = 0.56 + i * 0.11, z = -0.2 - i * 0.03; b.box(L, 0.08, 0.03, 0, y, z, wm, wcol, { r: 0.008, rx: -0.25, j: 0.1 }); }
      return { col: [boxCol(L, 0.45, 0.6, 0, 0.225, 0), boxCol(L, 0.45, 0.1, 0, 0.67, -0.25)], mass: 45 }; }
    if (v === 1) { const wc = b.pick(WOODT); b.box(L, 0.07, 0.36, 0, 0.42, 0, 'wood', wc, { r: 0.015, j: 0.05 }); for (const x of [-L / 2 + 0.25, L / 2 - 0.25]) b.log(0.13, 0.39, x, 0.195, 0, { rz: 0, ry: b.R(0, 3) });
      return { col: [boxCol(L, 0.46, 0.4)], mass: 40 }; }
    const sc = b.pick([0xffffff, 0xd8d0c0, 0xc8c0b8]); b.box(L, 0.1, 0.45, 0, 0.42, 0, 'stone', sc, { r: 0.02 }); for (const x of [-L / 2 + 0.25, L / 2 - 0.25]) b.box(0.18, 0.37, 0.38, x, 0.185, 0, 'stone', mulHex(sc, 0.92), { r: 0.02 });
    return { col: [boxCol(L, 0.47, 0.45)], mass: 400 };
  } },
  picnic_table: { cat: 'furniture', n: 3, make(b, v) {
    if (v === 2) { const wc = b.pick(WOODT); b.cyl(0.42, 0.42, 0.04, 0, 0.74, 0, 'wood', wc, { seg: 24 }); b.cyl(0.04, 0.05, 0.72, 0, 0.36, 0, 'iron', 0x222222, { seg: 10 }); b.cyl(0.24, 0.26, 0.03, 0, 0.015, 0, 'iron', 0x222222, { seg: 16 });
      for (const a of [0.4, 0.4 + Math.PI]) { const M = MM(TR(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62), RY(-a - Math.PI / 2)); for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) b.cyl(0.015, 0.015, 0.45, x, 0.225, z, 'iron', 0x222222, { seg: 6, M });
        b.box(0.42, 0.03, 0.42, 0, 0.46, 0, 'wood', wc, { M }); b.box(0.42, 0.3, 0.025, 0, 0.62, -0.2, 'wood', wc, { M, rx: -0.12 }); for (const x of [-0.19, 0.19]) b.cyl(0.012, 0.012, 0.36, x, 0.63, -0.21, 'iron', 0x222222, { seg: 6, M, rx: -0.12 }); }
      return { col: [cylCol(0.45, 0.76)], mass: 30 }; }
    const L = 1.8, painted = v === 1, m = painted ? 'paintwood' : 'wood', col = painted ? (b.o.color ?? b.pick([0x2e5a3a, 0x8a2a22, 0x3a5a7a])) : (b.o.colors?.wood ?? b.pick(WOODT));
    for (let i = 0; i < 5; i++) b.box(L, 0.04, 0.14, 0, 0.74, (i - 2) * 0.15, m, col, { r: 0.008, j: 0.1 });
    for (const s of [-1, 1]) { for (let i = 0; i < 2; i++) b.box(L, 0.04, 0.12, 0, 0.44, s * (0.55 + i * 0.13), m, col, { r: 0.008, j: 0.1 }); }
    for (const x of [-L / 2 + 0.25, L / 2 - 0.25]) { for (const s of [-1, 1]) b.beam([x, 0, s * 0.62], [x, 0.72, s * 0.05], 0.05, 0.1, m, mulHex(col, 0.9)); b.box(0.05, 0.09, 1.5, x, 0.38, 0, m, mulHex(col, 0.9), { r: 0.01 }); b.box(0.05, 0.06, 0.72, x, 0.7, 0, m, mulHex(col, 0.9), { r: 0.01 }); }
    b.beam([-L / 2 + 0.25, 0.4, 0], [0, 0.71, 0], 0.05, 0.08, m, mulHex(col, 0.85)); b.beam([L / 2 - 0.25, 0.4, 0], [0, 0.71, 0], 0.05, 0.08, m, mulHex(col, 0.85));
    return { col: [boxCol(L, 0.76, 1.5)], mass: 70 };
  } },
  sun_lounger: { cat: 'furniture', n: 3, make(b, v) {
    if (v === 2) { const wc = 0xc8a070, pat = b.I(16); for (const s of [-1, 1]) { b.rod([s * 0.3, 0, 0.45], [s * 0.3, 0.95, -0.35], 0.018, 'wood', wc); b.rod([s * 0.32, 0, -0.4], [s * 0.32, 0.55, 0.3], 0.018, 'wood', wc); b.rod([s * 0.33, 0.28, -0.05], [s * 0.33, 0.5, 0.55], 0.016, 'wood', wc); }
      b.rod([-0.3, 0.95, -0.35], [0.3, 0.95, -0.35], 0.018, 'wood', wc); b.rod([-0.33, 0.5, 0.55], [0.33, 0.5, 0.55], 0.018, 'wood', wc); b.rod([-0.32, 0.03, 0.45], [0.32, 0.03, 0.45], 0.016, 'wood', wc);
      const sl = new THREE.PlaneGeometry(0.56, 1.3, 1, 16); deform(sl, (p) => { const t = (p.y + 0.65) / 1.3; const y = lerp(0.48, 0.95, t), z = lerp(0.5, -0.35, t); p.set(p.x, y - Math.sin(t * Math.PI) * 0.22, z - Math.sin(t * Math.PI) * 0.1); }); b.add(sl, 'pattern', 0xffffff, { atlas: patRect(pat) });
      return { col: [boxCol(0.7, 0.95, 1.0)], mass: 6 }; }
    if (v === 1) { const c = 0xf2f2ee; for (const s of [-1, 1]) { b.box(0.04, 0.05, 1.5, s * 0.33, 0.32, 0.1, 'plastic', c, { r: 0.015 }); for (const z of [-0.5, 0.75]) b.box(0.05, 0.3, 0.05, s * 0.33, 0.15, z, 'plastic', c, { r: 0.015 }); }
      for (let i = 0; i < 11; i++) b.box(0.62, 0.025, 0.09, 0, 0.34, 0.8 - i * 0.12, 'plastic', c, { r: 0.008 });
      const M = MM(TR(0, 0.35, -0.55), RX(-0.95)); for (let i = 0; i < 6; i++) b.box(0.62, 0.025, 0.09, 0, 0, -i * 0.12 - 0.06, 'plastic', c, { r: 0.008, M }); for (const s of [-1, 1]) b.box(0.04, 0.05, 0.7, s * 0.33, 0, -0.35, 'plastic', c, { M, r: 0.015 });
      b.tyre(0.06, 0.04, 0.36, 0.06, 0.82, {}); b.tyre(0.06, 0.04, -0.36, 0.06, 0.82, {});
      return { col: [boxCol(0.7, 0.4, 1.9, 0, 0.2, 0.05)], mass: 9 }; }
    const wc = b.pick(WOODT); for (const s of [-1, 1]) { b.box(0.05, 0.07, 1.9, s * 0.32, 0.3, 0, 'wood', wc, { r: 0.012 }); for (const z of [-0.8, 0.85]) b.box(0.06, 0.3, 0.06, s * 0.32, 0.15, z, 'wood', wc, { r: 0.012 }); }
    for (let i = 0; i < 10; i++) b.box(0.6, 0.022, 0.08, 0, 0.33, 0.9 - i * 0.1, 'wood', wc, { r: 0.006, j: 0.1 });
    const M = MM(TR(0, 0.34, -0.15), RX(-0.7)); for (let i = 0; i < 7; i++) b.box(0.6, 0.022, 0.08, 0, 0, -i * 0.1 - 0.05, 'wood', wc, { r: 0.006, M, j: 0.1 });
    const cu = b.I(16); b.box(0.56, 0.06, 1.0, 0, 0.375, 0.42, 'pattern', 0xffffff, { r: 0.025, seg: 2, atlas: patRect(cu) }); b.box(0.56, 0.06, 0.72, 0, 0.04, -0.37, 'pattern', 0xffffff, { r: 0.025, seg: 2, M, atlas: patRect(cu) });
    return { col: [boxCol(0.7, 0.45, 1.9)], mass: 18 };
  } },
  parasol: { cat: 'furniture', n: 4, make(b, v) {
    const H = [2.3, 2.4, 2.6, 2.3][v], tilt = v === 0 ? b.R(-0.12, 0.12) : 0, top = [Math.sin(tilt) * H, H * Math.cos(tilt), 0];
    const pole = v === 2 ? 'wood' : 'steel'; b.rod([0, 0, 0], top, v === 2 ? 0.045 : 0.022, pole, v === 2 ? 0x8a6a4a : 0xe8e8e8, { seg: 10 });
    const M = MM(TR(...top), RZ(-tilt));
    if (v === 2) { const c = new THREE.ConeGeometry(1.5, 0.75, b.S(24), 3, true); deform(c, (p) => { p.y += Math.sin(Math.atan2(p.z, p.x) * 23) * 0.012; }); c.translate(0, -0.25, 0); b.add(c, 'straw', 0xffffff, { M, vc: (x, y, z, cc) => cc.multiplyScalar(0.8 + 0.25 * fbm3(Math.atan2(z, x) * 20, y * 6, 0)) });
      const f = new THREE.CylinderGeometry(1.5, 1.56, 0.28, b.S(48), 1, true); deform(f, (p) => { const a = Math.atan2(p.z, p.x); if (p.y < 0) p.y += Math.abs(Math.sin(a * 40)) * 0.08; }); f.translate(0, -0.76, 0); b.add(f, 'straw', 0xd8c890, { M });
      return { col: [cylCol(0.06, H)], mass: 25 }; }
    const R = [1.1, 1.3, 0, 1.4][v], seg = v === 1 ? 4 : 8, pal = PATTERNS[b.o.pattern ?? b.I(16)], c1 = b.o.color ?? new THREE.Color(pal[0]).getHex(), c2 = v === 1 ? c1 : new THREE.Color(pal[1]).getHex();
    for (let i = 0; i < seg; i++) {   // panels: each its own wedge, sagging between the ribs, alternating colours
      const c = new THREE.ConeGeometry(R, R * 0.32, 1, 5, true, (v === 1 ? Math.PI / 4 : 0) + i / seg * TAU, TAU / seg); const cw = new THREE.ConeGeometry(R, R * 0.32, b.S(6), 5, true, (v === 1 ? Math.PI / 4 : 0) + i / seg * TAU, TAU / seg);
      c.dispose(); deform(cw, (p) => { const a = Math.atan2(p.x, p.z) - ((v === 1 ? Math.PI / 4 : 0) + i / seg * TAU); const fr = ((a % (TAU / seg)) + TAU / seg) % (TAU / seg) / (TAU / seg), r = Math.hypot(p.x, p.z) / R; p.y -= Math.sin(fr * Math.PI) * 0.06 * r; const k = 1 - Math.sin(fr * Math.PI) * 0.03 * r; p.x *= k; p.z *= k; });
      cw.translate(0, -R * 0.16 + 0.02, 0); b.add(cw, 'fabric', i % 2 ? c2 : c1, { M });
    }
    for (let i = 0; i < seg; i++) { const a = i / seg * TAU + (v === 1 ? Math.PI / 4 : 0); b.rod([0, -0.05, 0], [Math.cos(a) * R * 0.97, -R * 0.32 + 0.04, Math.sin(a) * R * 0.97], 0.006, 'steel', 0xdddddd, { M, seg: 4, fine: true }); b.rod([0, -0.55, 0], [Math.cos(a) * R * 0.5, -R * 0.16 - 0.02, Math.sin(a) * R * 0.5], 0.005, 'steel', 0xdddddd, { M, seg: 4, fine: true }); }
    if (v === 1) for (let i = 0; i < 4; i++) { const a = i / 4 * TAU, d = R * Math.SQRT1_2 * 0.98; b.plane(R * 1.38, 0.16, Math.cos(a) * d, -R * 0.32 - 0.04, Math.sin(a) * d, 'fabric', b.o.color ?? 0xe8e0d0, { M, ry: -a + Math.PI / 2 }); }
    b.cyl(0.035, 0.035, 0.12, 0, 0.02, 0, 'plastic', 0xe8e8e8, { M, seg: 10 });
    if (v === 3) b.cyl(0.28, 0.3, 0.12, 0, 0.06, 0, 'concrete', 0xffffff, { seg: 20 }); else b.cyl(0.05, 0.05, 0.06, 0, 0.03, 0, 'plastic', 0xe8e8e8, { seg: 10 });
    return { col: [cylCol(v === 3 ? 0.3 : 0.05, H)], mass: v === 3 ? 30 : 5 };
  } },
  chair: { cat: 'furniture', n: 3, make(b, v) {
    if (v === 2) { const c = 0x5a5e62; b.box(0.42, 0.02, 0.4, 0, 0.45, 0, 'paint', c, { r: 0.008 }); b.box(0.42, 0.22, 0.02, 0, 0.72, -0.2, 'paint', c, { r: 0.008, rx: -0.1 });
      for (const s of [-1, 1]) { b.rod([s * 0.2, 0, 0.22], [s * 0.2, 0.86, -0.22], 0.012, 'steel', 0xcccccc); b.rod([s * 0.2, 0, -0.22], [s * 0.2, 0.45, 0.18], 0.012, 'steel', 0xcccccc); } return { col: [boxCol(0.44, 0.86, 0.46)], mass: 4 }; }
    const wc = b.o.colors?.wood ?? b.pick(WOODT), m = 'wood', st = v === 1;
    b.box(0.44, 0.04, 0.42, 0, 0.45, 0, m, wc, { r: 0.01 }); for (const [x, z] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) b.cyl(0.022, 0.018, 0.45, x, 0.225, z, m, mulHex(wc, 0.9), { seg: 8 });
    for (const z of [-0.18, 0.18]) b.box(0.36, 0.03, 0.025, 0, 0.18, z, m, mulHex(wc, 0.9), { r: 0.006 });
    if (!st) { for (const x of [-0.19, 0.19]) b.box(0.035, 0.5, 0.035, x, 0.72, -0.19, m, wc, { r: 0.008, rx: -0.08 }); b.box(0.38, 0.09, 0.025, 0, 0.92, -0.21, m, wc, { r: 0.008, rx: -0.08 }); for (let i = 0; i < 3; i++) b.box(0.03, 0.36, 0.018, (i - 1) * 0.09, 0.69, -0.2, m, wc, { r: 0.005, rx: -0.08 }); }
    return { col: [boxCol(0.44, st ? 0.47 : 0.97, 0.44, 0, st ? 0.235 : 0.485, 0)], mass: st ? 4 : 6 };
  } },
  stool: { cat: 'furniture', n: 3, make(b, v) {
    const wc = b.pick(WOODT);
    if (v === 2) { b.log(0.2, 0.45, 0, 0.225, 0, { rz: 0 }); return { col: [cylCol(0.2, 0.45)], mass: 15, body: 'cylinder' }; }
    const H = v === 0 ? 0.45 : 0.75; b.cyl(0.17, 0.17, 0.04, 0, H, 0, 'wood', wc, { seg: 20 }); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; b.rod([Math.cos(a) * 0.1, H, Math.sin(a) * 0.1], [Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17], 0.018, 'wood', mulHex(wc, 0.9)); }
    b.torus(0.12, 0.01, 0, H * 0.4, 0, v === 1 ? 'steel' : 'wood', wc, { rx: Math.PI / 2, seg: 20 }); return { col: [cylCol(0.18, H)], mass: 3, body: 'cylinder' };
  } },
  table: { cat: 'furniture', n: 3, make(b, v) {
    const wc = b.o.colors?.wood ?? b.pick(WOODT);
    if (v === 1) { b.cyl(0.38, 0.38, 0.025, 0, 0.73, 0, 'steel', 0xdddddd, { seg: 28 }); b.cyl(0.03, 0.03, 0.7, 0, 0.36, 0, 'iron', 0x222222, { seg: 10 }); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; b.rod([0, 0.05, 0], [Math.cos(a) * 0.3, 0.01, Math.sin(a) * 0.3], 0.018, 'iron', 0x222222); } return { col: [cylCol(0.38, 0.75)], mass: 12 }; }
    const L = v === 0 ? 1.4 : 2.0, W = v === 0 ? 0.8 : 0.85; b.slats(L, W, v === 0 ? 4 : 5, 0.004, 0.04, MM(TR(0, 0.74, 0), RX(-Math.PI / 2)), 'wood', wc, { j: 0.1 });
    if (v === 0) { for (const [x, z] of [[-L / 2 + 0.06, -W / 2 + 0.06], [L / 2 - 0.06, -W / 2 + 0.06], [-L / 2 + 0.06, W / 2 - 0.06], [L / 2 - 0.06, W / 2 - 0.06]]) b.box(0.06, 0.72, 0.06, x, 0.36, z, 'wood', mulHex(wc, 0.9), { r: 0.01 }); b.box(L - 0.14, 0.08, 0.025, 0, 0.67, W / 2 - 0.06, 'wood', wc); b.box(L - 0.14, 0.08, 0.025, 0, 0.67, -W / 2 + 0.06, 'wood', wc); }
    else for (const x of [-L / 2 + 0.25, L / 2 - 0.25]) { for (const s of [-1, 1]) b.beam([x, 0, s * 0.38], [x, 0.72, -s * 0.1], 0.05, 0.08, 'wood', mulHex(wc, 0.9)); b.box(0.06, 0.06, W, x, 0.69, 0, 'wood', wc); }
    return { col: [boxCol(L, 0.76, W)], mass: 30 };
  } },
});

// ================= market and food
function foodItem(b, v, x, y, z, s = 1, ry = 0) {
  const M = MM(TR(x, y, z), RY(ry), new THREE.Matrix4().makeScale(s, s, s));
  const fruit = (r, col, sy = 0.92, stem = true) => { const g = weld(new THREE.SphereGeometry(r, b.S(14), b.S(10))); deform(g, (p) => { const t = p.y / r; p.y *= sy; const k = 1 - 0.18 * Math.exp(-((t - 1) ** 2) * 12) - 0.12 * Math.exp(-((t + 1) ** 2) * 12); p.x *= k; p.z *= k; p.y += r * sy; });
    b.add(g, 'organic', col, { M, vc: (px, py, pz, c) => c.multiplyScalar(0.85 + 0.25 * noise3(px * 60, py * 60, pz * 60)) }); if (stem) b.rod([0, r * sy * 1.9, 0], [0.004, r * sy * 2.3, 0.002], r * 0.07, 'wood', 0x4a3420, { M, seg: 4, fine: true }); };
  switch (v) {
    case 0: fruit(0.04, b.pick([0xb82a1a, 0x9a1a10, 0x8ab82a, 0xd8a020])); return [0.08, 0.09];
    case 1: { const g = weld(new THREE.SphereGeometry(0.035, b.S(14), b.S(10))); deform(g, (p) => { const t = (p.y / 0.035 + 1) / 2; const k = lerp(1.1, 0.6, t); p.x *= k; p.z *= k; p.y = t * 0.1; }); b.add(g, 'organic', 0xa8b83a, { M }); b.rod([0, 0.1, 0], [0.005, 0.12, 0], 0.003, 'wood', 0x4a3420, { M, seg: 4, fine: true }); return [0.08, 0.12]; }
    case 2: fruit(0.042, 0xe8801a, 0.97, false); return [0.085, 0.08];
    case 3: { const g = weld(new THREE.SphereGeometry(1, b.S(18), b.S(12))); deform(g, (p) => { const cut = Math.sin(p.x * 9) * 0.06 * Math.max(0, p.y); p.set(p.x * 0.16, Math.max(p.y, -0.2) * 0.07 + 0.014 - cut * 0.2, p.z * 0.07); }); b.add(g, 'organic', 0xc8843a, { M, vc: (px, py, pz, c) => c.multiplyScalar(py > 0.05 ? 0.78 : 1.1) }); return [0.32, 0.09]; }
    case 4: { b.cyl(0.16, 0.16, 0.1, 0, 0.05, 0, 'organic', 0xe8c050, { M, seg: 28, ts: 0.6, tl: TAU - 0.6 }); const w = new THREE.CylinderGeometry(0.16, 0.16, 0.1, 2, 1, false, 0, 0.6); w.translate(0, 0.05, 0); w.applyMatrix4(TR(0.04, 0, 0.03)); b.add(w, 'organic', 0xf0d870, { M }); return [0.36, 0.1]; }
    case 5: { const g = weld(new THREE.SphereGeometry(1, b.S(18), b.S(10))); deform(g, (p) => { const t = p.x; const w = Math.max(0.02, 1 - t * t) ** 0.6; p.set(t * 0.17, p.y * 0.035 * w + 0.03, p.z * 0.012 * w + 0); }); b.add(g, 'steel', 0x9ab0b8, { M, vc: (px, py, pz, c) => { if (py < 0.03) c.multiplyScalar(1.15); else c.multiplyScalar(0.55); } });
      const t = new THREE.ConeGeometry(0.035, 0.07, 4); t.rotateZ(Math.PI / 2); t.scale(1, 1, 0.25); t.translate(-0.2, 0.03, 0); b.add(t, 'steel', 0x7a8a90, { M }); return [0.42, 0.07]; }
    case 6: { const g = weld(new THREE.SphereGeometry(0.15, b.S(20), b.S(14))); g.scale(1.25, 0.95, 1); g.translate(0, 0.14, 0); b.add(g, 'organic', 0x3a6a2a, { M, vc: (px, py, pz, c) => { if (Math.sin(Math.atan2(pz, px) * 9 + py * 6) > 0.3) c.multiplyScalar(0.55); } }); return [0.38, 0.28]; }
    case 7: { const g = weld(new THREE.SphereGeometry(0.2, b.S(24), b.S(14))); deform(g, (p) => { const a = Math.atan2(p.z, p.x), k = 1 + 0.07 * Math.abs(Math.cos(a * 5)); p.x *= k; p.z *= k; p.y *= 0.72; p.y += 0.145; }); b.add(g, 'organic', 0xe8701a, { M });
      b.rod([0, 0.28, 0], [0.02, 0.36, 0.01], 0.018, 'wood', 0x5a6a2a, { M, seg: 6 }); return [0.45, 0.36]; }
    case 8: { b.lathe([[0.001, 0], [0.036, 0], [0.037, 0.2], [0.03, 0.24], [0.013, 0.27], [0.013, 0.31], [0.001, 0.31]], 0, 0, 0, 'glass', b.pick([0x2a6a2a, 0x6a3a1a, 0x8ab0a0]), { M, seg: 14 });
      b.cyl(0.0145, 0.0145, 0.03, 0, 0.3, 0, 'wood', 0xc8a070, { M, seg: 8 }); b.cyl(0.0372, 0.0372, 0.08, 0, 0.11, 0, 'print', 0xf0e8d0, { M, seg: 14, open: true, atlas: sign('blank') }); b.cyl(0.03, 0.03, 0.17, 0, 0.1, 0, 'flat', b.pick([0x3a0a0a, 0x6a4a10]), { M, seg: 10 }); return [0.08, 0.31]; }
    default: { const g = weld(new THREE.SphereGeometry(0.1, b.S(16), b.S(10))); deform(g, (p) => { p.x *= 1.5; p.z *= 0.9; p.y *= 0.8; p.y += 0.08; }); b.add(g, 'organic', 0x8a3a24, { M }); b.rod([0.14, 0.08, 0], [0.3, 0.06, 0], 0.016, 'organic', 0xf0e8d8, { M, seg: 8 }); return [0.5, 0.17]; }
  }
}
Object.assign(BUILD, {
  food: { cat: 'market', n: 10, make(b, v) { const [w, h] = foodItem(b, v, 0, 0, 0); return { col: [boxCol(w, h, w)], mass: w * h * 30 + 0.1 }; } },
  market_stall: { cat: 'market', n: 4, make(b, v) {
    const W = 2.6, D = 1.4, wc = b.pick(WOODT), pat = b.o.pattern ?? b.I(16);
    for (const [x, z, h] of [[-W / 2, D / 2, 2.25], [W / 2, D / 2, 2.25], [-W / 2, -D / 2, 2.45], [W / 2, -D / 2, 2.45]]) b.box(0.09, h, 0.09, x, h / 2, z, 'wood', wc, { r: 0.012, j: 0.08 });
    b.slats(W + 0.1, D * 0.7, 5, 0.006, 0.035, MM(TR(0, 0.95, D * 0.12), RX(-Math.PI / 2)), 'wood', wc, { j: 0.12 }); b.slats(W + 0.1, 0.88, 5, 0.008, 0.025, MM(TR(0, 0.47, D / 2 - 0.02)), 'wood', mulHex(wc, 0.92), { j: 0.12 });
    b.box(W + 0.1, 0.06, 0.06, 0, 0.92, D / 2, 'wood', mulHex(wc, 0.85)); b.box(W, 0.05, 0.05, 0, 2.2, D / 2, 'wood', wc); b.box(W, 0.05, 0.05, 0, 2.4, -D / 2, 'wood', wc);
    const aw = new THREE.PlaneGeometry(W + 0.5, D + 0.5, 1, 8); deform(aw, (p) => { const t = (p.y / (D + 0.5)) + 0.5; p.set(p.x, lerp(2.18, 2.5, t) + Math.sin(t * Math.PI) * 0.04, lerp(D / 2 + 0.3, -D / 2 - 0.2, t)); });
    const uv = aw.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 3 % 1.0001);
    b.add(aw, 'pattern', 0xffffff, { atlas: patRect(pat) });
    const n = b.hi ? 13 : 7; for (let i = 0; i < n; i++) { const x0 = -W / 2 - 0.25 + (i + 0.5) * (W + 0.5) / n, sh = new THREE.CircleGeometry((W + 0.5) / n / 2, b.S(10), Math.PI, Math.PI); sh.scale(1, 1.4, 1); const p2 = new THREE.PlaneGeometry((W + 0.5) / n, 0.12); p2.translate(0, 0.06, 0); for (const g of [sh, p2]) { g.translate(x0, 2.06, D / 2 + 0.3); b.add(g, 'pattern', 0xffffff, { atlas: patRect(pat), sx: 1 }); } }
    b.print(sign('shop' + (b.o.text ?? b.I(8))), 1.3, 0.48, 0, 1.9, D / 2 + 0.06, 0xffffff, {}); b.box(1.36, 0.54, 0.03, 0, 1.9, D / 2 + 0.035, 'wood', 0x6a4a30, { r: 0.01 });
    const top = 0.97 + 0.02;
    const crateRow = (items, z) => { for (let i = 0; i < 4; i++) { const x = -W / 2 + 0.38 + i * 0.62; b.box(0.5, 0.14, 0.36, x, top + 0.07, z, 'wood', b.pick(WOODT), { r: 0.01, j: 0.1 }); const it = items[i % items.length];
      for (let k = 0; k < (b.hi ? 9 : 4); k++) foodItem(b, it, x + ((k % 3) - 1) * 0.13 + b.R(-0.02, 0.02), top + 0.1 + (k > 5 ? 0.05 : 0), z + (Math.floor(k / 3) % 3 - 1) * 0.1, 1, b.R(0, TAU)); } };
    if (v === 0) { crateRow([0, 2, 1, 0], D * 0.25); crateRow([6, 7], -D * 0.1); }
    else if (v === 1) { b.box(W - 0.2, 0.08, D * 0.55, 0, top + 0.04, D * 0.1, 'ice', 0xffffff, { r: 0.02 }); for (let k = 0; k < (b.hi ? 14 : 6); k++) foodItem(b, 5, b.R(-W / 2 + 0.4, W / 2 - 0.4), top + 0.08, b.R(-0.1, D * 0.35), 1, b.R(-0.4, 0.4) + (k % 2) * Math.PI); }
    else if (v === 2) { for (let k = 0; k < (b.hi ? 10 : 5); k++) foodItem(b, 3, b.R(-W / 2 + 0.3, W / 2 - 0.3), top, b.R(-0.05, D * 0.35), 1, b.R(-0.5, 0.5)); for (let k = 0; k < 3; k++) foodItem(b, 4, -0.6 + k * 0.6, top, -0.15, 1, b.R(0, 3)); }
    else { for (let k = 0; k < 7; k++) { const x = -W / 2 + 0.3 + k * 0.33; const g = new THREE.CylinderGeometry(0.11, 0.11, 0.5, b.S(14)); g.rotateX(Math.PI / 2); g.translate(x, top + 0.11, D * 0.15); b.add(g, 'fabric', b.pick(FABRIC), {}); }
      for (let k = 0; k < 4; k++) { const x = -W / 2 + 0.5 + k * 0.6; b.lathe([[0.001, 0], [0.08, 0], [0.12, 0.12], [0.09, 0.24], [0.05, 0.28], [0.06, 0.3]], x, top, -0.2, 'terracotta', 0xffffff, { seg: 16 }); } }
    for (let i = 0; i < 2; i++) b.box(0.5, 0.36, 0.36, -W / 2 + 0.3 + i * 0.6, 0.18, -D / 2 - 0.25, 'wood', b.pick(WOODT), { r: 0.01, j: 0.1, ry: b.R(-0.2, 0.2) });
    return { col: [boxCol(W + 0.2, 1.0, D * 0.8, 0, 0.5, D * 0.15), cylCol(0.06, 2.3, -W / 2, 1.15, -D / 2), cylCol(0.06, 2.3, W / 2, 1.15, -D / 2)], mass: 180 };
  } },
  cart: { cat: 'market', n: 4, make(b, v) {
    const wc = b.o.colors?.wood ?? b.pick(WOODT), L = v === 0 ? 1.4 : 2.6, W = v === 0 ? 0.9 : 1.3, y0 = v === 0 ? 0.55 : 0.75, R = v === 0 ? 0.5 : 0.48;
    b.slats(L, W, 6, 0.01, 0.04, MM(TR(0, y0, 0), RX(-Math.PI / 2), RZ(Math.PI / 2)), 'planks', wc, { j: 0.12 });
    for (const s of [-1, 1]) { b.slats(L, 0.36, 3, 0.02, 0.03, MM(TR(0, y0 + 0.2, s * W / 2)), 'planks', wc, { j: 0.12 }); b.box(0.06, 0.45, 0.06, L / 2 - 0.03, y0 + 0.2, s * W / 2, 'wood', mulHex(wc, 0.85)); b.box(0.06, 0.45, 0.06, -L / 2 + 0.03, y0 + 0.2, s * W / 2, 'wood', mulHex(wc, 0.85)); }
    b.slats(W, 0.36, 3, 0.02, 0.03, MM(TR(-L / 2, y0 + 0.2, 0), RY(Math.PI / 2)), 'planks', wc, { j: 0.12 });
    if (v !== 0) b.slats(W, 0.36, 3, 0.02, 0.03, MM(TR(L / 2, y0 + 0.2, 0), RY(Math.PI / 2)), 'planks', wc, { j: 0.12 });
    for (const s of [-1, 1]) b.box(L + (v === 0 ? 1.1 : 0.2), 0.08, 0.08, v === 0 ? 0.55 : 0, y0 - 0.06, s * (W / 2 - 0.1), 'wood', mulHex(wc, 0.8), { r: 0.01 });
    const ax = v === 0 ? [0] : [-L / 2 + 0.55, L / 2 - 0.55];
    for (const x of ax) { b.cyl(0.04, 0.04, W + 0.3, x, R, 0, 'iron', 0xffffff, { rx: Math.PI / 2, seg: 8 }); for (const s of [-1, 1]) b.wheel(R, 0.09, 0, R, 0, { M: MM(TR(x, 0, s * (W / 2 + 0.1)), RY(Math.PI / 2)), color: wc }); }
    if (v === 0) { b.box(0.08, 0.5, 0.08, -L / 2 + 0.1, y0 - 0.3, 0, 'wood', wc); }
    else b.beam([L / 2, y0 - 0.06, 0], [L / 2 + 1.6, 0.35, 0], 0.08, 0.08, 'wood', mulHex(wc, 0.8));
    if (v === 2) { const g = weld(new THREE.SphereGeometry(1, b.S(20), b.S(12))); deform(g, (p) => { const n = fbm3(p.x * 3, p.y * 3, p.z * 3); p.set(p.x * L * 0.55, Math.max(p.y, -0.2) * 0.75 * (0.85 + n * 0.3) + 0.15, p.z * W * 0.58); });
      b.geo(g, 0, y0, 0, 'straw', 0xffffff, { vc: (x, y, z, c) => c.multiplyScalar(0.75 + 0.35 * fbm3(x * 14, y * 30, z * 14)) }); }
    if (v === 3) { const g = new THREE.CylinderGeometry(W / 2 + 0.06, W / 2 + 0.06, L - 0.1, b.S(16), 1, true, -Math.PI / 2, Math.PI); g.rotateZ(Math.PI / 2); g.scale(1, 1.5, 1); deform(g, (p) => { p.y += Math.sin(p.x * 5) * 0.02; }); b.geo(g, 0, y0 + 0.4, 0, 'fabric', b.o.color ?? 0xe8dcc0, {});
      for (let i = 0; i < 5; i++) { const x = -L / 2 + 0.1 + i * (L - 0.2) / 4; b.torus(W / 2 + 0.07, 0.015, x, y0 + 0.4, 0, 'wood', wc, { ry: Math.PI / 2, arc: Math.PI, rz: 0, sy: 1.5, M: null }); } }
    return { col: [boxCol(L + (v === 0 ? 1.1 : 1.8), y0 + (v >= 2 ? 1.2 : 0.42), W + 0.4, v === 0 ? 0.4 : 0.8, (y0 + 0.42) / 2, 0)], mass: v === 0 ? 80 : 300 };
  } },
  wheelbarrow: { cat: 'market', n: 3, make(b, v) {
    const col = b.o.color ?? b.pick([0x2a5a8a, 0xc83a2a, 0x3a6a3a, 0xe8b020]);
    if (v === 1) { const wc = b.pick(WOODT); for (const [ry, off, w, h] of [[0, 0.3, 0.9, 0.3], [Math.PI, 0.3, 0.9, 0.3]]) b.slats(w, h, 3, 0.01, 0.025, MM(TR(0.05, 0.55, 0), RY(ry), TR(0, 0, off)), 'wood', wc);
      b.slats(0.6, 0.3, 3, 0.01, 0.025, MM(TR(-0.4, 0.55, 0), RY(Math.PI / 2)), 'wood', wc); b.slats(0.6, 0.36, 3, 0.01, 0.025, MM(TR(0.52, 0.6, 0), RY(Math.PI / 2), RX(0.4)), 'wood', wc); b.box(0.9, 0.025, 0.6, 0.05, 0.41, 0, 'wood', mulHex(wc, 0.8)); }
    else frustum(b, 0.7, 0.5, 0.95, 0.72, 0.3, 0.08, 0.56, 0, 'paint', col, { t: 0.01 });
    for (const s of [-1, 1]) { b.tube([[0.55, 0.28, s * 0.12], [0.2, 0.42, s * 0.2], [-0.4, 0.48, s * 0.26], [-0.95, 0.58, s * 0.28]], 0.018, v === 1 ? 'wood' : 'steel', v === 1 ? 0x8a6a4a : 0xcccccc, { seg: 20 }); b.rod([-0.25, 0.46, s * 0.24], [-0.32, 0, s * 0.26], 0.016, 'steel', 0xcccccc); b.cyl(0.022, 0.022, 0.14, -0.88, 0.57, s * 0.28, 'rubber', 0xffffff, { rz: Math.PI / 2 - 0.15, seg: 8 }); }
    if (v === 1) b.wheel(0.22, 0.06, 0, 0.22, 0, { M: MM(TR(0.58, 0, 0), RY(Math.PI / 2)), spokes: 8 }); else b.tyre(0.2, 0.09, 0, 0.2, 0, { hubColor: col, M: MM(TR(0.58, 0, 0), RY(Math.PI / 2)) });
    if (v === 2) { const g = weld(new THREE.SphereGeometry(1, b.S(16), b.S(10))); deform(g, (p) => { const n = fbm3(p.x * 3, p.y * 3, p.z * 3); p.set(p.x * 0.42, Math.max(p.y, 0) * 0.18 * (0.7 + n * 0.6), p.z * 0.31); }); b.geo(g, 0.08, 0.66, 0, 'mud', 0xffffff, {}); }
    return { col: [boxCol(1.6, 0.7, 0.75, -0.15, 0.35, 0)], mass: 25 };
  } },
  books: { cat: 'market', n: 4, make(b, v) {
    const book = (w, h, t, M, col) => { b.box(w, h, t, 0, 0, 0, 'leather', col, { r: 0.004, M }); b.box(w - 0.01, h - 0.012, t - 0.008, 0.006, 0, 0, 'flat', 0xe8dcc0, { r: 0.001, M, vc: (x, y, z, c) => c.multiplyScalar(0.9 + 0.1 * Math.sin(z * 900)) });
      if (b.hi) for (const yy of [-h * 0.35, h * 0.35]) b.box(0.002, 0.006, t * 0.9, -w / 2 - 0.001, yy, 0, 'gold', 0xffffff, { r: 0, M }); };
    const cols = [0x6a1a1a, 0x1a3a5a, 0x2a4a2a, 0x5a3a1a, 0x3a1a3a, 0x8a6a2a, 0x1a1a1a];
    if (v === 0) { let y = 0; for (let i = 0; i < 6; i++) { const w = b.R(0.15, 0.24), h = b.R(0.2, 0.3), t = b.R(0.025, 0.06); book(w, h, t, MM(TR(0, y + t / 2, 0), RY(b.R(-0.25, 0.25)), RX(-Math.PI / 2), RZ(Math.PI / 2)), b.pick(cols)); y += t; } return { col: [boxCol(0.3, y, 0.3)], mass: 4 }; }
    if (v === 1) { let x = -0.25; for (let i = 0; i < 11; i++) { const w = b.R(0.15, 0.2), h = b.R(0.2, 0.28), t = b.R(0.025, 0.05); book(w, h, t, MM(TR(x + t / 2, h / 2, 0), RY(Math.PI / 2), RZ(i === 9 ? 0.25 : 0)), b.pick(cols)); x += t + 0.002; }
      for (const s of [-1, 1]) b.extrude([[0, 0], [0.12, 0], [0.12, 0.012], [0.012, 0.012], [0.012, 0.16], [0, 0.16]], 0.1, s * 0.3, 0, 0, 'iron', 0x2a2a2a, { ry: s > 0 ? Math.PI : 0, M: RY(Math.PI / 2) }); return { col: [boxCol(0.65, 0.28, 0.22)], mass: 6 }; }
    if (v === 2) { const col = b.pick(cols); b.box(0.42, 0.01, 0.3, 0, 0.005, 0, 'leather', col, { r: 0.003 }); for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(0.2, 0.28, 8, 1); deform(g, (p) => { const t = (p.x * s + 0.1) / 0.2; p.set(s * t * 0.2 + s * 0.002, Math.sin(t * Math.PI * 0.8) * 0.03 + 0.012 + (1 - t) * 0.008, p.y); }); g.rotateX(0); b.geo(g, 0, 0, 0, 'flat', 0xf0e6cc, { rx: -Math.PI / 2 * 0, M: RX(0) });
        const g2 = g.clone(); b.geo(flip(g2), 0, -0.004, 0, 'flat', 0xe0d4b8, {}); } b.cyl(0.01, 0.01, 0.28, 0, 0.012, 0, 'flat', 0xd8ccb0, { rx: Math.PI / 2, seg: 6 }); return { col: [boxCol(0.42, 0.05, 0.3)], mass: 1 }; }
    book(0.17, 0.24, 0.05, MM(TR(0, 0.025, 0), RX(-Math.PI / 2), RZ(Math.PI / 2 + b.R(-0.3, 0.3))), b.pick(cols)); return { col: [boxCol(0.25, 0.05, 0.25)], mass: 1 };
  } },
});
// ================= street furniture
Object.assign(BUILD, {
  sign: { cat: 'street', n: 3, make(b, v) {
    const k = b.o.text ?? b.I(8);
    if (v === 0) { const ic = 0x1e1e1e; b.box(0.08, 0.3, 0.04, 0, 2.6, 0, 'iron', ic, { r: 0.01 }); b.tube([[0, 2.72, 0.02], [0, 2.75, 0.4], [0, 2.74, 0.9], [0, 2.7, 1.05]], 0.018, 'iron', ic, { seg: 20 }); b.tube([[0, 2.5, 0.02], [0, 2.6, 0.35], [0, 2.73, 0.6]], 0.012, 'iron', ic, { seg: 16 });
      for (const z of [0.25, 0.85]) b.rod([0, 2.74, z], [0, 2.52, z], 0.006, 'iron', ic, { seg: 4 }); const M = MM(TR(0, 2.28, 0.55), RY(Math.PI / 2));
      b.box(0.8, 0.5, 0.04, 0, 0, 0, 'wood', 0x5a3a24, { r: 0.012, M }); b.print(sign('shop' + k), 0.76, 0.3, 0, 0, 0.022, 0xffffff, { M }); b.print(sign('shop' + k), 0.76, 0.3, 0, 0, -0.022, 0xffffff, { M: MM(M, RY(Math.PI)) });
      return { col: [boxCol(0.2, 0.5, 0.2, 0, 2.6, 0)], mass: 12, contact: false }; }
    if (v === 1) { const wc = b.pick(WOODT); for (const s of [-1, 1]) { const M = MM(TR(0, 0, 0), RX(s * 0.2)); const M2 = MM(M, TR(0, 0.5, s * 0.02), RY(s > 0 ? 0 : Math.PI));
        b.box(0.62, 0.98, 0.03, 0, 0.5, s * 0.1, 'wood', wc, { r: 0.008, M }); b.print(sign('chalk'), 0.52, 0.82, 0, 0, s * 0.1 + 0.017 * 1, 0xffffff, { M: MM(M, TR(0, 0.5, 0), RY(s > 0 ? 0 : Math.PI), TR(0, 0, s > 0 ? 0 : -0.2)) }); }
      b.rod([-0.28, 0.42, -0.08], [-0.28, 0.42, 0.08], 0.006, 'steel', 0xdddddd); b.rod([0.28, 0.42, -0.08], [0.28, 0.42, 0.08], 0.006, 'steel', 0xdddddd); return { col: [boxCol(0.65, 1.0, 0.45)], mass: 8 }; }
    const wc = b.pick(WOODT); for (const x of [-0.6, 0.6]) b.box(0.09, 1.9, 0.09, x, 0.95, 0, 'wood', wc, { r: 0.012 }); b.box(1.4, 0.55, 0.05, 0, 1.55, 0, 'wood', 0x5a3a24, { r: 0.012 }); b.print(sign('shop' + k), 1.3, 0.48, 0, 1.55, 0.027, 0xffffff, {}); b.box(1.5, 0.05, 0.12, 0, 1.86, 0, 'wood', wc, { r: 0.01 });
    return { col: [boxCol(1.4, 1.9, 0.15)], mass: 30 };
  } },
  signpost: { cat: 'street', n: 5, make(b, v) {
    if (v === 0) { const wc = b.pick([0xe8e0d0, 0xffffff, 0xa89a8a]); b.box(0.1, 2.5, 0.1, 0, 1.25, 0, 'paintwood', wc, { r: 0.012 }); b.lathe([[0.07, 2.5], [0.08, 2.52], [0.06, 2.56], [0.001, 2.64]], 0, 0, 0, 'paintwood', wc, { seg: 4, phi: Math.PI / 4 });
      for (let i = 0; i < 3; i++) { const a = b.R(0, TAU) + i * 2.1, y = 2.25 - i * 0.24, M = MM(TR(0, y, 0), RY(a)); const L = 0.95; b.extrude([[0.05, -0.08], [L - 0.1, -0.08], [L, 0], [L - 0.1, 0.08], [0.05, 0.08]], 0.035, 0, 0, 0, 'paintwood', 0xf0ead8, { M, bevel: 0.004 });
        b.print(sign('finger' + ((b.o.text ?? 0) + i) % 8), L * 0.82, 0.14, L * 0.47, 0, 0.022, 0xffffff, { M }); b.print(sign('finger' + ((b.o.text ?? 0) + i) % 8), L * 0.82, 0.14, L * 0.47, 0, -0.022, 0xffffff, { M: MM(M, TR(L * 0.94, 0, 0), RY(Math.PI)) }); }
      return { col: [cylCol(0.08, 2.6)], mass: 25 }; }
    if (v <= 2 || v === 4) { const nm = ['', 'stop', 'speed', '', 'yield'][v]; b.cyl(0.03, 0.03, 2.4, 0, 1.2, 0, 'steel', 0xcccccc, { seg: 10 }); b.cyl(0.032, 0.032, 0.02, 0, 2.4, 0, 'steel', 0xaaaaaa, { seg: 10 });
      b.cyl(0.33, 0.33, 0.012, 0, 2.05, -0.035, 'steel', 0xb0b0b0, { rx: Math.PI / 2, seg: v === 1 ? 8 : v === 4 ? 3 : 28, ry: 0, rz: v === 1 ? Math.PI / 8 : v === 4 ? Math.PI : 0 }); b.print(sign(nm), 0.66, 0.66, 0, 2.05, -0.026, 0xffffff, { });
      for (const y of [1.9, 2.2]) b.box(0.08, 0.025, 0.04, 0, y, -0.02, 'steel', 0x888888, { fine: true }); return { col: [cylCol(0.05, 2.4)], mass: 15 }; }
    const wc = 0x7a5a3a; for (const x of [-0.75, 0.75]) b.box(0.1, 2.2, 0.1, x, 1.1, 0, 'wood', wc, { r: 0.012 }); b.box(1.4, 0.9, 0.04, 0, 1.45, 0, 'wood', 0x4a3a2a, { r: 0.01 }); b.box(1.32, 0.82, 0.01, 0, 1.45, 0.022, 'fabric', 0x8a6a4a, { r: 0 });
    for (let i = 0; i < 4; i++) b.print(sign('poster' + i), 0.26, 0.34, -0.48 + i * 0.32 + b.R(-0.03, 0.03), 1.45 + b.R(-0.15, 0.15), 0.03 + i * 0.001, 0xffffff, { rz: b.R(-0.08, 0.08) });
    const roof = new THREE.BufferGeometry(); b.box(1.8, 0.03, 0.4, 0, 2.03, 0.12, 'wood', 0x5a4030, { rx: 0.3 }); b.box(1.8, 0.03, 0.4, 0, 2.03, -0.12, 'wood', 0x5a4030, { rx: -0.3 }); roof.dispose();
    return { col: [boxCol(1.7, 2.2, 0.2)], mass: 60 };
  } },
  billboard: { cat: 'street', n: 3, make(b, v) {
    const ad = sign('ad' + ((b.o.text ?? b.I(4)) % 4));
    if (v === 1) { const H = 7; b.cyl(0.3, 0.35, H, 0, H / 2, 0, 'paint', 0x8a8e92, { seg: 16 }); b.box(6.2, 2.4, 0.3, 0, H + 1.2, 0, 'paint', 0x5a5e62, { r: 0.04 }); b.print(ad, 6, 2.25, 0, H + 1.2, 0.152, 0xffffff, {}); b.print(ad, 6, 2.25, 0, H + 1.2, -0.152, 0xffffff, { ry: Math.PI });
      b.box(6, 0.06, 0.8, 0, H - 0.05, 0.5, 'steel', 0xaaaaaa, { r: 0 }); for (let i = 0; i < 6; i++) b.rod([0, 0, 0], [0, 0.5, 0], 0.005, 'steel', 0x999999, { M: TR(-2.5 + i, H, 0.85), fine: true });
      const lights = []; for (const x of [-2, 0, 2]) { b.rod([x, H + 2.45, 0.15], [x, H + 2.6, 0.6], 0.02, 'steel', 0xbbbbbb); b.box(0.3, 0.08, 0.15, x, H + 2.6, 0.65, 'paint', 0x3a3a3a, { r: 0.01, rx: 0.6 }); b.box(0.26, 0.01, 0.12, x, H + 2.565, 0.65, 'glow', 0xfff4e0, { rx: 0.6 }); lights.push({ p: [x, H + 2.4, 0.9], color: 0xfff0e0, intensity: 8, distance: 6 }); }
      return { col: [cylCol(0.35, H)], mass: 2000, lights }; }
    const wc = v === 0 ? 0x8a7a68 : 0xa08a70, W = v === 0 ? 4.4 : 2.6, H = v === 0 ? 1.8 : 1.1, y = v === 0 ? 3.2 : 1.8;
    for (const x of [-W * 0.32, W * 0.32]) { b.box(0.16, y + H / 2, 0.16, x, (y + H / 2) / 2, -0.12, 'wood', wc, { r: 0.015 }); b.beam([x, 0, -1.0], [x, y - 0.2, -0.15], 0.1, 0.1, 'wood', wc); }
    b.box(W + 0.12, H + 0.12, 0.06, 0, y, 0, 'wood', mulHex(wc, 0.8), { r: 0.015 }); b.print(ad, W, H, 0, y, 0.032, 0xffffff, {});
    if (v === 0) { b.box(W, 0.04, 0.5, 0, y - H / 2 - 0.12, 0.2, 'wood', wc); for (let i = 0; i < 5; i++) b.rod([-W / 2 + i * W / 4, y - H / 2 - 0.12, 0.44], [-W / 2 + i * W / 4, y - H / 2 + 0.5, 0.44], 0.01, 'wood', wc, { fine: true }); }
    return { col: [boxCol(W, y + H / 2, 0.3, 0, (y + H / 2) / 2, -0.1)], mass: 300 };
  } },
  mailbox: { cat: 'street', n: 3, make(b, v) {
    if (v === 1) { const c = 0xb81414; b.lathe([[0.001, 0], [0.28, 0], [0.28, 0.08], [0.23, 0.1], [0.23, 1.2], [0.26, 1.24], [0.27, 1.3], [0.22, 1.42], [0.12, 1.48], [0.001, 1.5]], 0, 0, 0, 'paint', c, { seg: 32 });
      b.box(0.24, 0.025, 0.06, 0, 1.15, 0.22, 'iron', 0x111111, { r: 0.006 }); b.box(0.18, 0.12, 0.02, 0, 0.95, 0.23, 'paint', 0xe8d8a0, { r: 0.005 }); b.torus(0.235, 0.012, 0, 1.25, 0, 'paint', c, { rx: Math.PI / 2, seg: 32 });
      return { col: [cylCol(0.28, 1.5)], mass: 300, body: 'cylinder' }; }
    if (v === 0) { const c = b.o.color ?? b.pick([0x2a2a2a, 0xd8d8d0, 0x2a4a3a]); b.box(0.09, 1.1, 0.09, 0, 0.55, 0, 'wood', 0xc8b8a0, { r: 0.01 }); b.box(0.24, 0.04, 0.5, 0, 1.12, 0, 'wood', 0xb8a890, { r: 0.008 });
      b.box(0.2, 0.12, 0.46, 0, 1.2, 0, 'paint', c, { r: 0.005 }); b.cyl(0.1, 0.1, 0.46, 0, 1.26, 0, 'paint', c, { rx: Math.PI / 2, seg: 20, ts: -Math.PI / 2, tl: Math.PI });
      b.box(0.005, 0.2, 0.04, 0.105, 1.36, -0.12, 'paint', 0xc81a1a, { r: 0.002 }); b.box(0.005, 0.06, 0.1, 0.105, 1.44, -0.08, 'paint', 0xc81a1a, { r: 0.002 }); b.cyl(0.012, 0.012, 0.03, 0, 1.28, 0.24, 'steel', 0xffffff, { rx: Math.PI / 2, seg: 8 });
      return { col: [boxCol(0.25, 1.4, 0.5)], mass: 15 }; }
    const wc = b.pick(WOODT); b.box(0.1, 1.0, 0.1, 0, 0.5, 0, 'wood', wc); b.box(0.38, 0.42, 0.26, 0, 1.2, 0, 'wood', wc, { r: 0.012 }); b.box(0.44, 0.04, 0.32, 0, 1.43, 0, 'wood', mulHex(wc, 0.8)); b.box(0.2, 0.02, 0.01, 0, 1.3, 0.131, 'iron', 0x111111, { r: 0 });
    b.box(0.08, 0.04, 0.012, 0, 1.08, 0.135, 'brass', 0xffffff, { fine: true }); return { col: [boxCol(0.4, 1.45, 0.3)], mass: 20 };
  } },
  bin: { cat: 'street', n: 4, make(b, v) {
    if (v === 0) { const c = b.o.color ?? b.pick([0x1e3a2a, 0x1a1a1a, 0x2a3a5a]); const g = new THREE.CylinderGeometry(0.27, 0.25, 0.85, b.S(32), 1, true); deform(g, (p) => { const a = Math.atan2(p.z, p.x), k = 1 + 0.035 * Math.max(0, Math.cos(a * 16)); p.x *= k; p.z *= k; }); b.geo(g, 0, 0.45, 0, 'paint', c);
      b.cyl(0.24, 0.24, 0.04, 0, 0.06, 0, 'paint', c, { seg: 24 }); b.lathe([[0.29, 0.86], [0.29, 0.92], [0.22, 0.98], [0.12, 1.0], [0.001, 1.0]], 0, 0, 0, 'paint', c, { seg: 32 }); b.box(0.22, 0.08, 0.06, 0, 0.88, 0.26, 'paint', 0x111111, { r: 0.01 });
      b.lathe([[0.26, 0.9], [0.24, 0.3], [0.001, 0.3]], 0, 0, 0, 'flat', 0x0a0a0a, { seg: 16 }); return { col: [cylCol(0.29, 1.0)], mass: 25, body: 'cylinder' }; }
    if (v === 1) { const c = b.o.color ?? b.pick([0x2a5a2a, 0x2a2a2a, 0x2a4a8a, 0x6a4a2a]); frustum(b, 0.5, 0.52, 0.58, 0.72, 0.95, 0, 0.5, 0, 'plastic', c, { t: 0.02 }); b.box(0.62, 0.05, 0.8, 0, 1.0, 0.02, 'plastic', mulHex(c, 0.9), { r: 0.02 });
      b.box(0.54, 0.04, 0.04, 0, 0.98, -0.42, 'plastic', mulHex(c, 0.8), { r: 0.015 }); for (const s of [-1, 1]) b.tyre(0.1, 0.06, s * 0.27, 0.1, -0.33, {}); for (let i = 0; i < 3; i++) b.box(0.4, 0.015, 0.012, 0, 0.3 + i * 0.25, 0.32 + i * 0.015, 'plastic', mulHex(c, 0.85), { r: 0.004 });
      return { col: [boxCol(0.6, 1.02, 0.8)], mass: 15 }; }
    if (v === 2) { const c = b.o.color ?? b.pick([0x2a5a3a, 0x1a3a6a, 0x6a2a1a, 0x8a7a2a]); b.box(1.8, 1.1, 1.1, 0, 0.65, 0, 'paint', c, { r: 0.03, M: null }); b.box(1.9, 0.08, 1.2, 0, 1.22, 0, 'paint', mulHex(c, 0.9), { r: 0.015 });
      for (const s of [-0.45, 0.45]) b.box(0.88, 0.05, 1.16, s, 1.29, 0.02, 'plastic', 0x1a1a1a, { r: 0.015, rx: -0.03 }); for (let i = 0; i < 5; i++) b.box(0.06, 1.0, 0.04, -0.8 + i * 0.4, 0.65, 0.56, 'paint', mulHex(c, 0.9), { r: 0.01 });
      for (const sx of [-0.75, 0.75]) for (const sz of [-0.45, 0.45]) b.tyre(0.07, 0.05, sx, 0.07, sz, {}); for (const s of [-1, 1]) b.box(0.08, 0.1, 0.5, s * 0.95, 0.9, 0, 'iron', 0x222222, { r: 0.01 });
      return { col: [boxCol(1.9, 1.32, 1.2)], mass: 300 }; }
    barrelParts(b, 0.9, 0.3, 0.02, null, { color: b.pick(WOODT), hoops: [0.1, 0.5, 0.9] }); return { col: [cylCol(0.32, 0.9)], mass: 30, body: 'cylinder' };
  } },
  hydrant: { cat: 'street', n: 3, make(b, v) {
    const c = b.o.color ?? [0xc81a14, 0xe8b818, 0x3a8a4a][v], m = 'paint';
    b.lathe([[0.001, 0], [0.16, 0], [0.16, 0.04], [0.12, 0.06], [0.11, 0.08], [0.1, 0.5], [0.13, 0.52], [0.13, 0.56], [0.11, 0.58], [0.1, 0.62], [0.06, 0.7], [0.02, 0.72]], 0, 0, 0, m, c, { seg: 28 });
    b.cyl(0.025, 0.03, 0.04, 0, 0.73, 0, m, v === 2 ? 0xcccccc : c, { seg: 5 }); for (const s of [-1, 1]) { b.cyl(0.05, 0.05, 0.08, s * 0.13, 0.38, 0, m, c, { rz: Math.PI / 2, seg: 16 }); b.cyl(0.06, 0.06, 0.03, s * 0.18, 0.38, 0, m, v === 2 ? 0xdddddd : mulHex(c, 0.9), { rz: Math.PI / 2, seg: 6 }); }
    b.cyl(0.07, 0.07, 0.07, 0, 0.36, 0.12, m, c, { rx: Math.PI / 2, seg: 16 }); b.cyl(0.08, 0.08, 0.03, 0, 0.36, 0.17, m, v === 2 ? 0xdddddd : mulHex(c, 0.9), { rx: Math.PI / 2, seg: 6 });
    if (b.hi) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; b.cyl(0.01, 0.01, 0.03, Math.cos(a) * 0.12, 0.535, Math.sin(a) * 0.12, 'steel', 0xffffff, { seg: 6 }); }
    return { col: [cylCol(0.2, 0.75)], mass: 90, body: 'cylinder' };
  } },
  traffic_cone: { cat: 'street', n: 3, make(b, v) {
    const or = 0xe85010, bands = (lo, hi) => (x, y, z, c) => { if ((y > lo[0] && y < lo[1]) || (y > hi[0] && y < hi[1])) c.setRGB(0.92, 0.92, 0.9); };
    if (v === 0) { b.box(0.38, 0.03, 0.38, 0, 0.015, 0, 'plastic', 0x1a1a1a, { r: 0.012 }); b.lathe([[0.15, 0.03], [0.14, 0.05], [0.035, 0.7], [0.025, 0.72], [0.001, 0.72]], 0, 0, 0, 'plastic', or, { seg: 24, vc: bands([0.22, 0.32], [0.42, 0.5]) }); return { col: [cylCol(0.19, 0.72)], mass: 3, body: 'cylinder' }; }
    if (v === 1) { b.cyl(0.18, 0.2, 0.06, 0, 0.03, 0, 'rubber', 0xffffff, { seg: 16 }); b.cyl(0.04, 0.05, 1.1, 0, 0.6, 0, 'plastic', or, { seg: 12, vc: bands([0.75, 0.85], [0.95, 1.05]) }); b.cyl(0.05, 0.05, 0.02, 0, 1.16, 0, 'plastic', or, { seg: 12 }); return { col: [cylCol(0.2, 1.17)], mass: 5, body: 'cylinder' }; }
    b.lathe([[0.001, 0], [0.32, 0], [0.32, 0.06], [0.29, 0.1], [0.29, 0.9], [0.27, 0.95], [0.27, 1.0], [0.001, 1.0]], 0, 0, 0, 'plastic', or, { seg: 28, vc: bands([0.35, 0.47], [0.65, 0.77]) }); b.cyl(0.4, 0.4, 0.08, 0, 0.04, 0, 'rubber', 0xffffff, { seg: 20 });
    return { col: [cylCol(0.4, 1.0)], mass: 20, body: 'cylinder' };
  } },
  barrier: { cat: 'street', n: 4, make(b, v) {
    if (v === 0) { const stripes = (x, y, z, c) => { if (Math.sin((x + y) * 9) > 0) c.setRGB(0.9, 0.9, 0.88); };
      for (const y of [0.55, 0.85]) b.box(1.6, 0.16, 0.03, 0, y, 0, 'paint', 0xc81a14, { r: 0.008, vc: stripes }); for (const x of [-0.65, 0.65]) for (const s of [-1, 1]) b.beam([x, 1.0, 0], [x, 0, s * 0.35], 0.06, 0.04, 'paint', 0xe8e8e8);
      b.sphere(0.05, -0.65, 1.02, 0, 'glow', 0xff8a1a, { seg: 10 }); return { col: [boxCol(1.6, 1.0, 0.7)], mass: 15, lights: [{ p: [-0.65, 1.1, 0], color: 0xff7a1a, intensity: 0.6, distance: 3 }] }; }
    if (v === 1) { b.extrude([[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.18, 0.26], [0.1, 0.8], [-0.1, 0.8], [-0.18, 0.26], [-0.3, 0.08]], 3.0, 0, 0, 0, 'concrete', 0xffffff, { ry: Math.PI / 2, bevel: 0.01 }); for (const x of [-1.2, 1.2]) b.box(0.2, 0.06, 0.62, x, 0.03, 0, 'flat', 0x111111, { r: 0 }); return { col: [boxCol(3, 0.8, 0.5)], mass: 1800 }; }
    if (v === 2) { const c = b.pick([0xc81a14, 0xe8e8e8]); b.box(1.6, 0.7, 0.4, 0, 0.45, 0, 'plastic', c, { r: 0.08, seg: 2 }); b.box(1.5, 0.22, 0.42, 0, 0.11, 0, 'plastic', c, { r: 0.05 }); for (const x of [-0.5, 0, 0.5]) b.cyl(0.07, 0.07, 0.04, x, 0.82, 0, 'plastic', mulHex(c, 0.9), { seg: 12 });
      for (const x of [-0.82, 0.82]) b.box(0.08, 0.3, 0.2, x, 0.6, 0, 'plastic', mulHex(c, 0.85), { r: 0.03 }); return { col: [boxCol(1.7, 0.85, 0.42)], mass: 40 }; }
    const st = 'steel', sc = 0xd8d8d8; b.tube([[-1.1, 0, 0], [-1.1, 1.1, 0], [1.1, 1.1, 0], [1.1, 0, 0]], 0.022, st, sc, { seg: 30, tension: 0.05 }); b.rod([-1.1, 0.2, 0], [1.1, 0.2, 0], 0.018, st, sc); for (let i = 0; i < 14; i++) b.rod([-1.0 + i * 2 / 13, 0.2, 0], [-1.0 + i * 2 / 13, 1.1, 0], 0.009, st, sc, { seg: 5 });
    for (const x of [-1.1, 1.1]) b.beam([x - 0.0, 0.02, -0.35], [x, 0.02, 0.35], 0.05, 0.03, st, sc); return { col: [boxCol(2.3, 1.1, 0.12)], mass: 18 };
  } },
  bollard: { cat: 'street', n: 4, make(b, v) {
    if (v === 0) { b.lathe([[0.001, 0], [0.13, 0], [0.13, 0.05], [0.1, 0.08], [0.09, 0.7], [0.12, 0.74], [0.12, 0.8], [0.06, 0.92], [0.001, 0.95]], 0, 0, 0, 'iron', 0x1a1a1a, { seg: 24 }); return { col: [cylCol(0.13, 0.95)], mass: 80, body: 'cylinder' }; }
    if (v === 1) { b.cyl(0.1, 0.1, 0.9, 0, 0.45, 0, 'steel', 0xffffff, { seg: 24 }); b.sphere(0.1, 0, 0.9, 0, 'steel', 0xffffff, { tl: Math.PI / 2, seg: 20 }); b.cyl(0.102, 0.102, 0.06, 0, 0.75, 0, 'plastic', 0xe8e0d0, { seg: 24 }); return { col: [cylCol(0.1, 1.0)], mass: 40, body: 'cylinder' }; }
    if (v === 2) { b.box(0.45, 0.6, 0.45, 0, 0.3, 0, 'concrete', 0xffffff, { r: 0.04 }); return { col: [boxCol(0.45, 0.6, 0.45)], mass: 300 }; }
    b.cyl(0.09, 0.1, 0.9, 0, 0.45, 0, 'wood', b.pick(WOODT), { seg: 10 }); b.cone ? 0 : b.lathe([[0.09, 0.9], [0.001, 0.98]], 0, 0, 0, 'wood', b.pick(WOODT), { seg: 10 }); return { col: [cylCol(0.1, 1.0)], mass: 20, body: 'cylinder' };
  } },
});

// ================= sport (course furniture for races: slalom gates, flags, banners; owner 2026-12-06, alpine leg 5 drew them as flat-coloured boxes)
Object.assign(BUILD, {
  // one flexible slalom pole with a panel flag, red / blue / green / yellow (`color` paints it any colour); a gate is two of them across the course
  slalom_pole: { cat: 'sport', n: 4, make(b, v) {
    const col = b.o.color ?? [0xd7322b, 0x2a6fd6, 0x2f9e4f, 0xf2c230][v % 4];
    b.cyl(0.032, 0.036, 2.3, 0, 1.15, 0, 'plastic', mulHex(col, 0.7), { seg: 10 });               // the pole, painted plastic
    b.cyl(0.055, 0.065, 0.14, 0, 0.07, 0, 'rubber', 0xffffff, { seg: 10 });                         // the hinge at the snow
    b.cyl(0.036, 0.036, 0.05, 0, 2.3, 0, 'plastic', 0xffffff, { seg: 10 });                         // the white cap
    const g = new THREE.PlaneGeometry(0.64, 0.42, 6, 4); deform(g, (p) => { const t = (p.x + 0.32) / 0.64; p.z = Math.sin(t * 5 + p.y * 3) * 0.03 * t; });
    b.geo(g, 0.35, 1.98, 0, 'cloth', col, { j: 0.02 });                                           // the panel flag, hung from the pole and rippling
    return { col: [cylCol(0.06, 2.3)], mass: 2, body: 'cylinder' };
  } },
  // a flag on a tall pole: a swallow-tailed pennant (v0), a rectangle (v1), a triangle (v2), `color` paints it
  pennant: { cat: 'sport', n: 3, make(b, v) {
    const col = b.o.color ?? b.pick([0xd7322b, 0x2a6fd6, 0xf2c230, 0x2f9e4f, 0xf0ece4]);
    b.cyl(0.028, 0.036, 3.6, 0, 1.8, 0, 'steel', 0xffffff, { seg: 8 }); b.sphere(0.05, 0, 3.64, 0, 'brass', 0xffffff, { seg: 10 });
    const pts = v === 0 ? [[0, 0], [1.2, 0], [0.95, 0.3], [1.2, 0.6], [0, 0.6]] : v === 1 ? [[0, 0], [1.1, 0], [1.1, 0.7], [0, 0.7]] : [[0, 0], [1.3, 0.3], [0, 0.6]];
    const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map((q) => new THREE.Vector2(q[0], q[1]))), 4); deform(g, (p) => { p.z = Math.sin(p.x * 4.2) * 0.07 * p.x; });
    b.geo(g, 0.04, 2.95, 0, 'cloth', col, { j: 0.02 });
    return { col: [cylCol(0.05, 3.6)], mass: 5, body: 'cylinder' };
  } },
  // a banner hung across two wooden posts: a chequered finish (v0), a plain colour with a stripe for a start (v1); `width` metres between the posts (10)
  finish_banner: { cat: 'sport', n: 2, make(b, v) {
    const W = b.o.width ?? 10, H = 5.2, col = b.o.color ?? 0xd7322b;
    for (const sx of [-1, 1]) { b.cyl(0.14, 0.17, H, sx * W / 2, H / 2, 0, 'wood', 0xffffff, { seg: 10 }); b.cyl(0.2, 0.2, 0.06, sx * W / 2, H + 0.03, 0, 'iron', 0xffffff, { seg: 10 }); }
    b.rod([-W / 2, H - 0.1, 0], [W / 2, H - 0.1, 0], 0.025, 'burlap', 0xffffff, { seg: 4 });          // the rope it hangs from
    const by = H - 0.7, bh = 1.1;
    if (v === 0) { const n = Math.round(W / 0.5), rows = 2, cw = W / n, ch = bh / rows; for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) b.plane(cw * 0.98, ch * 0.98, -W / 2 + cw * (i + 0.5), by + bh / 2 - ch * (r + 0.5), 0, 'cloth', (i + r) % 2 ? 0x1a1a1a : 0xf4f4f0, { j: 0.01 }); }
    else { b.plane(W, bh, 0, by, 0, 'cloth', col, { j: 0.01 }); b.plane(W, bh * 0.18, 0, by, 0.004, 'cloth', 0xf4f4f0, { j: 0.01 }); }
    return { col: [cylCol(0.17, H, -W / 2), cylCol(0.17, H, W / 2)], mass: 80 };
  } },
});

// ================= camp
function toolParts(b, v, M) {
  const hw = 0xb08a5a, steel = 'steel', iron = 'iron';
  const handle = (L, r = 0.016) => b.cyl(r, r * 1.1, L, L / 2, r * 1.2, 0, 'wood', hw, { rz: Math.PI / 2, seg: 8, M, j: 0.05 });
  switch (v % 6) {
    case 0: { handle(0.95); b.box(0.06, 0.03, 0.04, 0.95, 0.02, 0, iron, 0xffffff, { M }); const g = new THREE.PlaneGeometry(0.28, 0.22, 4, 4); deform(g, (p) => { const t = (p.x + 0.14) / 0.28; p.z = -Math.abs(p.y) * 0.4 * 0.22 + 0; p.y *= lerp(1, 0.7, t * t); }); g.rotateX(-Math.PI / 2); g.rotateZ(-0.0); b.geo(g, 1.12, 0.02, 0, steel, 0xd0d0c8, { M, ry: 0 }); b.geo(flip(g.clone()), 1.12, 0.018, 0, steel, 0xa0a098, { M });
      b.tube([[-0.02, 0.02, -0.06], [-0.08, 0.02, 0], [-0.02, 0.02, 0.06]], 0.012, 'wood', hw, { M }); return [1.3, 0.05]; }
    case 1: { handle(0.9, 0.018); b.tube([[0.9, 0.03, -0.32], [0.92, 0.03, -0.12], [0.92, 0.03, 0.12], [0.9, 0.03, 0.32]], 0.022, iron, 0xffffff, { M, seg: 20, radial: 6 }); b.box(0.07, 0.07, 0.07, 0.9, 0.03, 0, iron, 0xffffff, { M, r: 0.01 }); return [1.0, 0.07]; }
    case 2: { handle(0.75, 0.017); b.extrude([[0, -0.04], [0.09, -0.03], [0.17, -0.09], [0.19, 0.06], [0.09, 0.03], [0, 0.04]], 0.025, 0.74, 0.025, 0, steel, 0xc8c8c0, { M, rx: Math.PI / 2, bevel: 0.004 }); return [0.95, 0.05]; }
    case 3: { handle(1.5, 0.014); b.box(0.04, 0.03, 0.42, 1.5, 0.03, 0, iron, 0xffffff, { M, r: 0.005 }); for (let i = 0; i < 12; i++) b.cyl(0.005, 0.004, 0.08, 1.54, 0.03, -0.19 + i * 0.035, iron, 0xffffff, { M, rz: Math.PI / 2, seg: 4 }); return [1.6, 0.04]; }
    case 4: { handle(1.3, 0.016); b.box(0.05, 0.03, 0.06, 1.3, 0.02, 0, iron, 0xffffff, { M, r: 0.008 }); for (const z of [-0.05, 0, 0.05]) b.tube([[1.32, 0.02, z * 0.4], [1.42, 0.03, z], [1.6, 0.05, z]], 0.007, steel, 0xc8c8c0, { M, seg: 8, radial: 5 }); return [1.62, 0.06]; }
    default: { handle(0.34, 0.014); b.box(0.035, 0.035, 0.14, 0.35, 0.02, 0, iron, 0xffffff, { M, r: 0.006 }); b.cyl(0.02, 0.02, 0.05, 0.35, 0.02, 0.08, iron, 0xffffff, { M, rx: Math.PI / 2, seg: 10 }); return [0.42, 0.05]; }
  }
}
function weaponParts(b, v, M) {
  const steel = 'steel';
  switch (v % 6) {
    case 0: { b.extrude([[0, -0.025], [0.75, -0.02], [0.82, 0], [0.75, 0.02], [0, 0.025]], 0.006, 0.12, 0.025, 0, steel, 0xe0e0dc, { M, rx: Math.PI / 2, bevel: 0.002 }); b.box(0.025, 0.02, 0.2, 0.12, 0.025, 0, 'brass', 0xffffff, { M, r: 0.006 });
      b.cyl(0.014, 0.014, 0.14, 0.05, 0.025, 0, 'leather', 0x3a2418, { M, rz: Math.PI / 2, seg: 8 }); b.sphere(0.022, -0.03, 0.025, 0, 'brass', 0xffffff, { M, seg: 8 }); return [1.0, 0.05]; }
    case 1: { b.cyl(0.015, 0.016, 1.9, 0.95, 0.016, 0, 'wood', 0x9a7a52, { M, rz: Math.PI / 2, seg: 8 }); const h = new THREE.ConeGeometry(0.03, 0.22, 4); h.rotateZ(-Math.PI / 2); h.scale(1, 1, 0.3); h.translate(2.0, 0.016, 0); b.add(h, steel, 0xd8d8d0, { M }); b.cyl(0.02, 0.016, 0.06, 1.88, 0.016, 0, 'iron', 0xffffff, { M, rz: Math.PI / 2, seg: 8 }); return [2.1, 0.04]; }
    case 2: { b.cyl(0.018, 0.02, 0.85, 0.42, 0.02, 0, 'wood', 0x7a5a3a, { M, rz: Math.PI / 2, seg: 8 }); for (const s of [-1, 1]) b.extrude([[0, 0], [0.06, 0.02], [0.2, 0.12 * s > 0 ? 0.13 : 0.13], [0.22, 0], [0.2, -0.13], [0.06, -0.02]].map(([x, y]) => [x, y]), 0.012, 0.8, 0.02, s * 0.02, steel, 0xc8c8c0, { M, ry: s > 0 ? 0 : Math.PI, rx: Math.PI / 2, bevel: 0.003 }); return [1.05, 0.05]; }
    case 3: { b.lathe([[0.001, 0.03], [0.3, 0.008], [0.32, 0], [0.3, -0.004], [0.001, 0.008]], 0, 0.04, 0, 'wood', 0x8a3a24, { M, seg: 28, vc: (x, y, z, c) => { if (Math.abs(Math.atan2(z, x) % (TAU / 6)) < 0.05) c.multiplyScalar(0.6); } });
      b.torus(0.31, 0.015, 0, 0.042, 0, 'iron', 0xffffff, { M, rx: Math.PI / 2, seg: 40 }); b.sphere(0.07, 0, 0.065, 0, 'iron', 0xffffff, { M, tl: Math.PI / 2, seg: 14 }); return [0.64, 0.12]; }
    case 4: { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12 - 0.5; pts.push([t * 1.4, 0.02, Math.cos(t * Math.PI) * 0.28 - 0.08 + Math.abs(t) ** 3 * -0.3]); } b.tube(pts, 0.014, 'wood', 0x6a4a2a, { M, seg: 40 }); b.rod([pts[0][0], 0.02, pts[0][2]], [pts[12][0], 0.02, pts[12][2]], 0.002, 'flat', 0xe8e0d0, { M, seg: 3 }); return [1.45, 0.04]; }
    default: { b.cyl(0.018, 0.02, 0.6, 0.3, 0.02, 0, 'wood', 0x6a4a2a, { M, rz: Math.PI / 2, seg: 8 }); b.sphere(0.07, 0.65, 0.07, 0, 'iron', 0xffffff, { M, seg: 12 }); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; const c = new THREE.ConeGeometry(0.018, 0.05, 5); c.translate(0, 0.085, 0); c.rotateX(Math.cos(a) * 1.4); c.rotateZ(Math.sin(a) * 1.4); c.translate(0.65, 0.07, 0); b.add(c, 'iron', 0xffffff, { M }); } return [0.75, 0.15]; }
  }
}
Object.assign(BUILD, {
  campfire: { cat: 'camp', n: 3, make(b, v) {
    const ash = new THREE.CircleGeometry(0.5, b.S(20)); ash.rotateX(-Math.PI / 2); deform(ash, (p) => { p.y = 0.01 + 0.02 * fbm3(p.x * 6, 0, p.z * 6); }); b.add(ash, 'char', 0x8a8480, { noContact: true });
    if (v === 2) { b.lathe([[0.001, 0.25], [0.5, 0.35], [0.56, 0.5], [0.54, 0.52], [0.48, 0.38], [0.001, 0.28]], 0, 0, 0, 'rust', 0xffffff, { seg: 28 }); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; b.rod([Math.cos(a) * 0.3, 0.3, Math.sin(a) * 0.3], [Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48], 0.02, 'iron', 0xffffff); }
      for (let i = 0; i < 5; i++) b.log(0.05, 0.4, b.R(-0.1, 0.1), 0.42, b.R(-0.1, 0.1), { ry: i * 1.2, rz: Math.PI / 2 + b.R(-0.2, 0.2), charred: true }); for (let i = 0; i < 8; i++) b.sphere(0.04, b.R(-0.25, 0.25), 0.36, b.R(-0.25, 0.25), 'glow', 0xff5a1a, { seg: 6 });
      return { col: [cylCol(0.56, 0.52)], mass: 40, fire: { p: [0, 0.4, 0], scale: 0.5 }, lights: [{ p: [0, 1.0, 0], color: 0xff8a3a, intensity: 18, distance: 12, flicker: true, always: true }] }; }
    const n = 13; for (let i = 0; i < n; i++) { const a = i / n * TAU + b.R(-0.1, 0.1), r = 0.62; b.rock(b.R(0.11, 0.16), Math.cos(a) * r, 0.05, Math.sin(a) * r, 'stone', b.pick([0xffffff, 0xd8d0c8, 0xb8b0a8]), { flat: 0.75, vc: (x, y, z, c) => { const d = Math.hypot(x, z); if (d < r - 0.03) c.multiplyScalar(0.35 + 0.65 * smooth(0.05, 0.2, y)); } }); }
    if (v === 0) { for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + 0.3; const L = 0.75; const top = [0, 0.55, 0], bot = [Math.cos(a) * 0.32, 0.02, Math.sin(a) * 0.32]; const g = new THREE.CylinderGeometry(0.04, 0.05, L, b.S(8), 1); g.translate(0, L / 2, 0);
        g.applyQuaternion(_q.setFromUnitVectors(UP, _v.set(top[0] - bot[0], top[1] - bot[1], top[2] - bot[2]).normalize())); g.translate(...bot); b.add(g, 'char', 0xffffff, { vc: (x, y, z, c) => { if (y > 0.12) c.setRGB(0.35, 0.25, 0.18); } }); } }
    else { for (let i = 0; i < 4; i++) b.log(0.06, 0.8, 0, 0.08 + (i > 1 ? 0.1 : 0), 0, { ry: i * Math.PI / 2 + (i > 1 ? 0.6 : 0), rz: Math.PI / 2, charred: true });
      const pot = [0, 0.95, 0]; for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; b.rod([Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75], [0, 1.45, 0], 0.025, 'wood', 0x7a5a3a); } b.rod([0, 1.45, 0], [0, 1.15, 0], 0.004, 'iron', 0x333333, { seg: 3 });
      b.lathe([[0.001, 0], [0.12, 0.01], [0.17, 0.08], [0.18, 0.2], [0.165, 0.22]], pot[0], pot[1], pot[2], 'iron', 0xffffff, { seg: 20 }); b.tube([[-0.17, 0.2 + pot[1], 0], [0, 0.42 + pot[1], 0], [0.17, 0.2 + pot[1], 0]], 0.005, 'iron', 0x333333, {}); }
    for (let i = 0; i < 10; i++) b.sphere(0.035, b.R(-0.2, 0.2), 0.03, b.R(-0.2, 0.2), 'glow', b.pick([0xff4a10, 0xff7a20, 0xaa2a08]), { seg: 6, sy: 0.6 });
    return { col: [cylCol(0.75, 0.3)], mass: 200, fire: { p: [0, 0.12, 0], scale: v === 0 ? 0.55 : 0.45 }, lights: [{ p: [0, 0.8, 0], color: 0xff8a3a, intensity: 22, distance: 14, flicker: true, always: true }] };
  } },
  tent: { cat: 'camp', n: 4, make(b, v) {
    const col = b.o.color ?? b.pick(v === 1 ? [0xd8701a, 0x2a6a3a, 0x2a5a9a, 0xc8302a] : [0xc8b890, 0x7a7a5a, 0x5a6a4a, 0xd8d0b8]);
    const peg = (x, z, ax, ay, az) => { b.rod([x, 0.08, z], [x, -0.05, z], 0.008, 'steel', 0xdddddd, { seg: 4, fine: true }); b.rod([ax, ay, az], [x, 0.04, z], 0.003, 'burlap', 0xe8e0c0, { seg: 3 }); };
    if (v === 0) { const L = 2.2, W = 1.7, H = 1.25; const side = (s) => { const g = new THREE.PlaneGeometry(L, Math.hypot(W / 2, H), 8, 6); deform(g, (p) => { const t = p.y / Math.hypot(W / 2, H) + 0.5; const sag = Math.sin(t * Math.PI) * 0.05 * (1 - Math.abs(p.x / L * 2) ** 4); p.set(p.x, t * H, s * (1 - t) * W / 2 - s * sag); }); b.geo(g, 0, 0, 0, 'fabric', col, {}); };
      side(1); side(-1); for (const s of [-1, 1]) { const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([s * L / 2, 0, -W / 2, s * L / 2, 0, W / 2, s * L / 2, H, 0], 3)); tri.setIndex([0, 1, 2]); tri.computeVertexNormals(); if (s > 0) { b.geo(tri, 0, 0, 0, 'fabric', mulHex(col, 0.9), {}); } else { const fl = new THREE.BufferGeometry(); fl.setAttribute('position', new THREE.Float32BufferAttribute([s * L / 2, 0, -W / 2, s * L / 2 - 0.25, 0, -0.05, s * L / 2, H, 0, s * L / 2, 0, W / 2], 3)); fl.setIndex([0, 1, 2, 3, 2, 1]); fl.computeVertexNormals(); b.geo(fl, 0, 0, 0, 'fabric', mulHex(col, 0.85), {}); } }
      for (const s of [-1, 1]) { b.rod([s * L / 2, 0, 0], [s * L / 2, H + 0.12, 0], 0.012, 'wood', 0x8a6a4a, { seg: 6 }); peg(s * (L / 2 + 0.7), 0, s * L / 2, H + 0.08, 0); peg(s * (L / 2 - 0.2), W / 2 + 0.5, s * (L / 2 - 0.2), H * 0.45, W * 0.27); peg(s * (L / 2 - 0.2), -W / 2 - 0.5, s * (L / 2 - 0.2), H * 0.45, -W * 0.27); }
      b.rod([-L / 2 - 0.02, H, 0], [L / 2 + 0.02, H, 0], 0.01, 'wood', 0x8a6a4a, { seg: 6 }); b.box(L * 0.9, 0.01, W * 0.9, 0, 0.005, 0, 'flat', 0x2a2a24, { r: 0, noContact: true });
      return { col: [boxCol(L, H, W)], mass: 8 }; }
    if (v === 1) { const R = 1.15, H = 1.2; const g = weld(new THREE.SphereGeometry(1, b.S(24), b.S(12), 0, TAU, 0, Math.PI / 2)); deform(g, (p) => { const a = Math.atan2(p.z, p.x), sag = 1 - 0.06 * Math.abs(Math.sin(a * 2)) * (1 - p.y); p.set(p.x * R * sag, p.y * H, p.z * R * 0.9 * sag); }); b.geo(g, 0, 0, 0, 'fabric', col, {});
      const door = new THREE.SphereGeometry(1.01, b.S(12), b.S(8), -0.6, 1.2, Math.PI * 0.18, Math.PI * 0.32); door.scale(R, H, R * 0.9); b.geo(door, 0, 0, 0, 'fabric', mulHex(col, 0.45), {});
      for (const a of [Math.PI / 4, -Math.PI / 4]) { const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12 * Math.PI; pts.push([Math.cos(a) * Math.cos(t) * R * 1.01, Math.sin(t) * H * 1.01, Math.sin(a) * Math.cos(t) * R * 0.91]); } b.tube(pts, 0.01, 'plastic', 0x2a2a2a, { seg: 40, radial: 5 }); }
      const fly = new THREE.SphereGeometry(1.04, b.S(16), b.S(4), 0, TAU, 0, 0.5); fly.scale(R, H, R * 0.9); b.geo(fly, 0, 0, 0, 'fabric', 0x3a3a3a, {}); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + 0.78; peg(Math.cos(a) * (R + 0.6), Math.sin(a) * (R + 0.5), Math.cos(a) * R * 0.75, H * 0.65, Math.sin(a) * R * 0.68); }
      return { col: [cylCol(R, H)], mass: 5 }; }
    if (v === 2) { const R = 1.5, H = 3.2; const g = new THREE.ConeGeometry(R, H, b.S(14), 4, true); deform(g, (p) => { p.x *= 1 + 0.02 * Math.sin(p.y * 9); }); g.translate(0, H / 2, 0); b.geo(g, 0, 0, 0, 'pattern', 0xffffff, { atlas: patRect(b.o.pattern ?? 10) });
      for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; b.rod([Math.cos(a) * R * 1.02, 0, Math.sin(a) * R * 1.02], [-Math.cos(a) * 0.15, H + 0.6, -Math.sin(a) * 0.15], 0.025, 'wood', 0x9a7a5a, { seg: 6 }); }
      const d = new THREE.PlaneGeometry(0.7, 1.2); b.geo(d, 0, 0.6, R * 0.62 + 0.03, 'flat', 0x1a1410, { rx: -0.42 }); return { col: [cylCol(R, H)], mass: 30 }; }
    const R = 2.0, Hw = 1.0, H = 3.0; const wall = new THREE.CylinderGeometry(R, R, Hw, b.S(28), 2, true); deform(wall, (p) => { const a = Math.atan2(p.z, p.x); p.x *= 1 + 0.02 * Math.cos(a * 14); p.z *= 1 + 0.02 * Math.cos(a * 14); }); b.geo(wall, 0, Hw / 2, 0, 'fabric', col, {});
    const roof = new THREE.ConeGeometry(R * 1.04, H - Hw, b.S(28), 3, true); deform(roof, (p) => { const t = (p.y + (H - Hw) / 2) / (H - Hw); p.y -= Math.sin(t * Math.PI) * 0.08; }); b.geo(roof, 0, Hw + (H - Hw) / 2, 0, 'fabric', mulHex(col, 1.05), {});
    b.cyl(0.04, 0.04, H + 0.15, 0, (H + 0.15) / 2, 0, 'wood', 0x9a7a5a, { seg: 8 }); const d = new THREE.CylinderGeometry(R + 0.005, R + 0.005, Hw * 0.95, 6, 1, true, -0.35, 0.7); b.geo(d, 0, Hw * 0.47, 0, 'flat', 0x18140f, {});
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; peg(Math.cos(a) * (R + 1.0), Math.sin(a) * (R + 1.0), Math.cos(a) * R * 1.03, Hw + 0.05, Math.sin(a) * R * 1.03); }
    return { col: [cylCol(R, H)], mass: 40 };
  } },
  fishing_gear: { cat: 'camp', n: 4, make(b, v) {
    if (v === 0) { const L = 0.8, W = 0.55; b.box(L, 0.03, W, 0, 0.015, 0, 'wood', 0x9a8a72, { r: 0.006 }); for (let i = 0; i < 4; i++) { const x = -L / 2 + 0.05 + i * (L - 0.1) / 3; b.torus(W / 2, 0.012, x, 0.03, 0, 'wood', 0x8a7a62, { ry: Math.PI / 2, arc: Math.PI, sx: 1, sy: 1.3, M: null }); }
      const net = new THREE.CylinderGeometry(W / 2, W / 2, L, b.S(16), 1, true, -Math.PI / 2, Math.PI); net.rotateZ(Math.PI / 2); net.scale(1, 1.3, 1); net.translate(0, 0.03, 0); const uv = net.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 9, uv.getY(i) * 7); b.add(net, 'net', 0xd8c8a0, {});
      const end = new THREE.CircleGeometry(W / 2, b.S(12), 0, Math.PI); end.scale(1, 1.3, 1); end.rotateY(Math.PI / 2); for (const s of [-1, 1]) { const e2 = end.clone(); e2.translate(s * L / 2, 0.03, 0); const u2 = e2.attributes.uv; for (let i = 0; i < u2.count; i++) u2.setXY(i, u2.getX(i) * 5, u2.getY(i) * 5); b.add(e2, 'net', 0xd8c8a0, {}); }
      b.sphere(0.06, L / 2 - 0.05, W * 0.75, 0, 'plastic', 0xe8601a, { seg: 10 }); return { col: [boxCol(L, W * 0.7, W)], mass: 12 }; }
    if (v === 1) { const g = weld(new THREE.SphereGeometry(1, b.S(18), b.S(10), 0, TAU, 0, Math.PI / 2)); deform(g, (p) => { const n = fbm3(p.x * 3, p.y * 3, p.z * 3); p.set(p.x * 0.9 * (0.8 + n * 0.4), p.y * 0.35 * (0.6 + n * 0.8), p.z * 0.7 * (0.8 + n * 0.4)); });
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 40, uv.getY(i) * 12); b.add(g, 'net', 0x6a8a7a, {}); b.geo(g.clone().scale(0.97, 0.95, 0.97), 0, 0, 0, 'fabric', 0x3a4a40, {});
      for (let i = 0; i < 9; i++) { const a = b.R(0, TAU), r = b.R(0.2, 0.75); b.sphere(0.05, Math.cos(a) * r, 0.05 + (1 - r) * 0.25, Math.sin(a) * r * 0.75, 'plastic', b.pick([0xe8601a, 0xe8c01a]), { seg: 8 }); } return { col: [boxCol(1.8, 0.35, 1.4)], mass: 20 }; }
    if (v === 2) { b.rod([-0.6, 0.04, 0], [1.6, 0.06, 0.1], 0.012, 'plastic', 0x2a2a2a, { r2: 0.003, seg: 6 }); b.cyl(0.035, 0.035, 0.05, -0.35, 0.06, 0.01, 'steel', 0x888888, { rx: Math.PI / 2, seg: 12 }); b.cyl(0.016, 0.016, 0.3, -0.48, 0.04, 0, 'rubber', 0xffffff, { rz: Math.PI / 2 + 0.01, seg: 8 });
      b.box(0.4, 0.2, 0.24, 0.1, 0.1, -0.35, 'plastic', 0x2a5a3a, { r: 0.02 }); b.box(0.4, 0.04, 0.24, 0.1, 0.22, -0.35, 'plastic', 0x22482e, { r: 0.015 }); b.box(0.14, 0.03, 0.03, 0.1, 0.25, -0.35, 'plastic', 0x1a1a1a, { r: 0.01 });
      b.lathe([[0.001, 0], [0.14, 0], [0.16, 0.25], [0.15, 0.26], [0.13, 0.01], [0.001, 0.01]], 0.4, 0, 0.35, 'plastic', 0xe8e0d0, { seg: 20 }); return { col: [boxCol(2.2, 0.26, 1.0, 0.5, 0.13, 0)], mass: 5 }; }
    b.lathe([[0.001, 0], [0.25, 0], [0.3, 0.22], [0.29, 0.22], [0.24, 0.015], [0.001, 0.015]], 0, 0, 0, 'straw', 0xffffff, { seg: 24, vc: (x, y, z, c) => c.multiplyScalar(0.8 + 0.2 * Math.sign(Math.sin(Math.atan2(z, x) * 16 + Math.floor(y * 40)))) });
    for (let i = 0; i < 5; i++) foodItem(b, 5, b.R(-0.1, 0.1), 0.12 + i * 0.02, b.R(-0.1, 0.1), 0.8, b.R(0, TAU)); return { col: [cylCol(0.3, 0.25)], mass: 6 };
  } },
  tool: { cat: 'camp', n: 6, make(b, v) { const [L, h] = toolParts(b, v, MM(TR(-0.6, 0, 0), RY(0))); return { col: [boxCol(L, h, 0.4, L / 2 - 0.6, h / 2, 0)], mass: 2 }; } },
  weapon: { cat: 'camp', n: 6, make(b, v) { const [L, h] = weaponParts(b, v, MM(TR(v === 3 ? 0 : -0.5, 0, 0))); return { col: [boxCol(L, h, v === 3 ? 0.64 : 0.3, v === 3 ? 0 : L / 2 - 0.5, h / 2, 0)], mass: 3 }; } },
  weapon_rack: { cat: 'camp', n: 3, make(b, v) {
    const wc = b.pick(WOODT);
    if (v === 2) { barrelParts(b, 0.75, 0.25, 0.03, null, { color: wc, hoops: [0.1, 0.5, 0.9] }); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; weaponParts(b, 1, MM(TR(Math.cos(a) * 0.12, 0.2, Math.sin(a) * 0.12), RZ(Math.PI / 2 - 0.08), RY(a))); } return { col: [cylCol(0.3, 2.2)], mass: 50 }; }
    const W = 1.6; for (const x of [-W / 2, W / 2]) { b.box(0.08, 1.7, 0.08, x, 0.85, 0, 'wood', wc, { r: 0.01 }); b.box(0.08, 0.06, 0.6, x, 0.03, 0, 'wood', mulHex(wc, 0.9), { r: 0.01 }); }
    b.box(W + 0.08, 0.08, 0.08, 0, 1.65, 0, 'wood', wc, { r: 0.01 }); b.box(W, 0.06, 0.24, 0, 0.3, 0, 'wood', wc, { r: 0.01 });
    if (v === 0) { b.box(W, 0.04, 0.1, 0, 1.25, 0.06, 'wood', mulHex(wc, 0.9)); for (let i = 0; i < 5; i++) { const x = -W / 2 + 0.2 + i * 0.3; weaponParts(b, i % 2 ? 0 : 1, MM(TR(x, 0.34, 0), RZ(Math.PI / 2))); } }
    else for (let i = 0; i < 3; i++) weaponParts(b, 3, MM(TR(-W / 2 + 0.3 + i * 0.5, 0.95, 0.08), RX(Math.PI / 2 - 0.1)));
    return { col: [boxCol(W + 0.1, 1.7, 0.6)], mass: 60 };
  } },
});
// ================= beach
Object.assign(BUILD, {
  towel: { cat: 'beach', n: 4, make(b, v) {
    const L = v === 3 ? 1.8 : 1.6, W = v === 3 ? 0.9 : 0.8, g = new THREE.PlaneGeometry(L, W, b.S(16), b.S(8)); g.rotateX(-Math.PI / 2); const s = b.rng() * 9;
    deform(g, (p) => { const e = Math.min(1, (L / 2 - Math.abs(p.x)) * 6, (W / 2 - Math.abs(p.z)) * 6); p.y = 0.006 + Math.max(0, fbm3(p.x * 2 + s, 0, p.z * 2) - 0.45) * 0.08 * e; });
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
    b.add(g, v === 3 ? 'straw' : 'pattern', 0xffffff, { atlas: v === 3 ? null : patRect(b.o.pattern ?? b.I(16)), noContact: true }); return { col: [], mass: 1, contact: false };
  } },
  surfboard: { cat: 'beach', n: 4, make(b, v) {
    const L = [1.9, 2.8, 1.1, 2.0][v], W = [0.5, 0.58, 0.55, 0.52][v], T = [0.06, 0.075, 0.05, 0.065][v], col = b.o.color ?? b.pick([0xf2f0e8, 0x2a8ac8, 0xe8501a, 0xf0c020, 0x30b0a0]), stripe = b.pick([0xc82a1a, 0x1a3a6a, 0x1a1a1a, 0xffffff]);
    const g = weld(new THREE.SphereGeometry(1, b.S(28), b.S(14))); deform(g, (p) => { const t = p.x; const w = v === 2 ? Math.max(0.05, 1 - Math.abs(t) ** 4) ** 0.5 : (t > 0 ? Math.max(0.0, 1 - t ** 2) ** 0.62 : Math.max(0.04, 1 - Math.abs(t) ** 3.2) ** 0.5);
      p.set(t * L / 2, p.y * T / 2 * Math.max(0.25, w) + Math.max(0, t) ** 3 * 0.12 + 0.0, p.z * W / 2 * w); });
    const M = v === 3 ? MM(TR(0, 0.95, 0), RZ(Math.PI / 2 - 0.2), RX(Math.PI / 2)) : TR(0, T / 2 + 0.002, 0);
    b.add(g, 'plastic', col, { M, vc: (x, y, z, c) => { if (Math.abs(z) < 0.02 && y > 0) c.set(stripe); } }); if (v !== 2) { const f = new THREE.ConeGeometry(0.06, 0.13, 4); f.scale(1, 1, 0.12); f.rotateZ(Math.PI); f.translate(-L / 2 + 0.15, -T / 2 - 0.05, 0); b.add(f, 'plastic', 0x1a1a1a, { M }); }
    return { col: [boxCol(v === 3 ? 0.4 : L, v === 3 ? 1.9 : T + 0.1, v === 3 ? 0.4 : W)], mass: 4, contact: v === 3 };
  } },
  buoy: { cat: 'beach', n: 4, make(b, v) {
    if (v === 0) { b.torus(0.3, 0.075, 0, 0.075, 0, 'plastic', 0xf2f0e8, { rx: Math.PI / 2, radial: 14, seg: 40, vc: (x, y, z, c) => { if (Math.floor((Math.atan2(z, x) + TAU) / (TAU / 8)) % 2 === 0) c.set(0xd8201a); } });
      const r = []; for (let i = 0; i <= 32; i++) { const a = i / 32 * TAU; r.push([Math.cos(a) * 0.3, 0.075 + Math.sin(a * 4) * 0.05 * 0 + 0.0, Math.sin(a) * 0.3]); } for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + 0.4; b.torus(0.08, 0.008, Math.cos(a) * 0.3, 0.075, Math.sin(a) * 0.3, 'burlap', 0xe8e0c0, { ry: -a, seg: 12, radial: 4 }); }
      return { col: [cylCol(0.38, 0.15)], mass: 2.5, float: { draft: 0.06 }, contact: false }; }
    if (v === 1) { b.sphere(0.32, 0, 0.32, 0, 'plastic', b.o.color ?? b.pick([0xe8501a, 0xd8201a, 0xe8c01a]), { seg: 24 }); b.torus(0.06, 0.015, 0, 0.66, 0, 'plastic', 0x333333, { seg: 16 }); b.cyl(0.04, 0.04, 0.04, 0, 0.64, 0, 'plastic', 0x333333, { seg: 10 }); return { col: [{ type: 'sphere', radius: 0.32, position: [0, 0.32, 0] }], mass: 10, float: { draft: 0.25 }, body: 'sphere', contact: false }; }
    if (v === 2) { const c = b.o.color ?? b.pick([0xc81a14, 0x1a8a3a, 0xe8b81a]); b.lathe([[0.001, -0.3], [0.5, -0.1], [0.55, 0.2], [0.5, 0.35], [0.001, 0.35]], 0, 0, 0, 'paint', c, { seg: 28 }); b.torus(0.56, 0.05, 0, 0.12, 0, 'rubber', 0xffffff, { rx: Math.PI / 2, seg: 32 });
      for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; b.rod([Math.cos(a) * 0.4, 0.35, Math.sin(a) * 0.4], [Math.cos(a) * 0.12, 1.9, Math.sin(a) * 0.12], 0.025, 'paint', c); } for (const y of [0.9, 1.45]) b.torus(0.4 - (y - 0.35) * 0.18, 0.015, 0, y, 0, 'paint', c, { rx: Math.PI / 2, seg: 24 });
      b.cyl(0.1, 0.1, 0.18, 0, 2.0, 0, 'glow', c === 0x1a8a3a ? 0x40ff60 : 0xff4030, { seg: 12 }); b.cyl(0.12, 0.12, 0.03, 0, 2.1, 0, 'paint', 0x222222, { seg: 12 });
      return { col: [cylCol(0.56, 2.1)], mass: 300, float: { draft: 0.2 }, contact: false, lights: [{ p: [0, 2.0, 0], color: c === 0x1a8a3a ? 0x40ff60 : 0xff3020, intensity: 3, distance: 10 }] }; }
    b.cyl(0.07, 0.09, 2.4, 0, 0.9, 0, 'paint', b.pick([0x1a7a3a, 0xc81a14]), { seg: 12, vc: (x, y, z, c) => { if (y > 1.6 && y < 1.8) c.setRGB(0.9, 0.9, 0.88); } }); b.cone; return { col: [cylCol(0.09, 2.4, 0, 0.9)], mass: 40, float: { draft: 0.3 }, contact: false };
  } },
  beach_ball: { cat: 'beach', n: 3, make(b, v) { const cols = [[0xd8201a, 0xf0f0e8, 0x1a5ac8, 0xf0f0e8, 0xf0c01a, 0xf0f0e8], [0xe8501a, 0x30b0a0, 0xf0c020, 0xe04070, 0x4a8ac8, 0x8ac83a], [0xffffff, 0x1a1a1a]][v]; const r = 0.2;
    b.sphere(r, 0, r, 0, 'plastic', 0xffffff, { seg: 24, vc: (x, y, z, c) => { const a = Math.atan2(z, x); c.set(cols[Math.floor((a + Math.PI) / TAU * cols.length) % cols.length]); if (Math.abs(y - r) > r * 0.9) c.setRGB(0.9, 0.9, 0.9); } }); return { col: [{ type: 'sphere', radius: r, position: [0, r, 0] }], mass: 0.3, body: 'sphere' }; } },
  lifeguard_tower: { cat: 'beach', n: 3, make(b, v) {
    const col = b.o.color ?? [0xf2efe6, 0xf2efe6, b.pick([0x2a8ac8, 0xe8b020, 0xe04070, 0x30b0a0])][v], wc = 0xe8e0d0;
    if (v === 1) { const H = 1.9; for (const sx of [-1, 1]) { b.rod([sx * 0.55, 0, 0.5], [sx * 0.35, H, 0.1], 0.04, 'paintwood', wc); b.rod([sx * 0.55, 0, -0.6], [sx * 0.35, H, -0.15], 0.04, 'paintwood', wc); }
      for (let i = 1; i < 6; i++) b.box(0.9 - i * 0.04, 0.04, 0.08, 0, i * H / 6, 0.5 - i * 0.07, 'paintwood', wc, { r: 0.01 }); b.box(0.85, 0.06, 0.55, 0, H, 0, 'paintwood', wc, { r: 0.01 }); b.box(0.85, 0.7, 0.05, 0, H + 0.4, -0.27, 'paintwood', wc, { r: 0.01, rx: -0.15 });
      for (const sx of [-1, 1]) b.box(0.05, 0.3, 0.5, sx * 0.42, H + 0.2, 0, 'paintwood', wc, { r: 0.01 }); b.print(sign('lifeguard'), 0.8, 0.2, 0, H + 0.5, -0.24, 0xffffff, { rx: -0.15 });
      const um = MM(TR(0.45, H + 0.2, -0.3)); b.rod([0, 0, 0], [0, 1.6, 0], 0.02, 'steel', 0xdddddd, { M: um }); const c = new THREE.ConeGeometry(1.0, 0.3, b.S(8), 1, true); c.translate(0, 1.5, 0); b.add(c, 'fabric', 0xd8201a, { M: um });
      return { col: [boxCol(1.2, H + 0.8, 1.3)], mass: 120 }; }
    const H = 2.0; for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.12, H, 0.12, sx * 0.95, H / 2, sz * 0.95, 'paintwood', wc, { r: 0.015 });
    for (const sx of [-1, 1]) { b.beam([sx * 0.95, 0.2, -0.95], [sx * 0.95, H - 0.1, 0.95], 0.06, 0.1, 'paintwood', wc); b.beam([-0.95, 0.2, sx * 0.95], [0.95, H - 0.1, sx * 0.95], 0.06, 0.1, 'paintwood', wc); }
    b.slats(2.6, 2.6, 13, 0.01, 0.04, MM(TR(0, H + 0.02, 0.1), RX(-Math.PI / 2)), 'planks', 0xd8d0c0, { j: 0.08 });
    const hw = 1.8, hh = 1.6; for (const [ry, off] of [[0, hw / 2], [Math.PI, hw / 2], [Math.PI / 2, hw / 2], [-Math.PI / 2, hw / 2]]) { const M = MM(TR(0, H + 0.04, -0.15), RY(ry), TR(0, 0, off));
      if (ry === 0) { b.box(hw, 0.7, 0.05, 0, 0.35, 0, 'paintwood', col, { M, r: 0.01 }); for (const x of [-hw / 2 + 0.05, hw / 2 - 0.05]) b.box(0.08, hh, 0.08, x, hh / 2, 0, 'paintwood', col, { M, r: 0.01 }); b.box(hw - 0.1, 0.62, 0.02, 0, 1.0, 0, 'glass', 0xffffff, { M, r: 0 }); }
      else { b.box(hw, hh, 0.05, 0, hh / 2, 0, 'paintwood', col, { M, r: 0.01, vc: (x, y, z, c) => { if (Math.abs(y - (H + 1.1)) < 0.25 && Math.abs(Math.sin(x * 12 + z * 12)) > 2) c.multiplyScalar(0.5); } }); if (ry !== Math.PI) b.box(0.7, 0.5, 0.06, 0, 1.1, 0.01, 'glass', 0xffffff, { M, r: 0 }); } }
    const rf = MM(TR(0, H + hh + 0.04, -0.15)); b.box(hw + 0.5, 0.06, hw + 0.5, 0, 0.03, 0, 'paintwood', 0xd8d0c0, { M: rf, r: 0.01 }); const roof = new THREE.ConeGeometry((hw + 0.6) * 0.75, 0.5, 4, 1); roof.rotateY(Math.PI / 4); roof.translate(0, 0.3, 0); b.add(roof, 'paintwood', v === 2 ? 0xf2efe6 : 0xd8201a, { M: rf });
    b.print(sign('lifeguard'), 1.5, 0.37, 0, H + 0.42, -0.15 + hw / 2 + 0.03, 0xffffff, {});
    for (let i = 0; i < 9; i++) { const y = H - i * H / 9 - 0.12; b.box(0.75, 0.04, 0.24, 0, y, 1.35 + i * 0.26, 'planks', 0xd8d0c0, { r: 0.008 }); } for (const sx of [-0.4, 0.4]) b.beam([sx, H + 0.02, 1.15], [sx, 0, 3.8], 0.06, 0.12, 'paintwood', wc);
    for (const sx of [-0.4, 0.4]) b.beam([sx, H + 0.95, 1.15], [sx, 0.9, 3.8], 0.04, 0.04, 'paintwood', wc);
    for (const sz of [-1.25, 1.25]) b.box(2.6, 0.05, 0.05, 0, H + 0.95, sz + 0.1, 'paintwood', wc, { r: 0.01 }); b.box(0.05, 0.05, 2.5, 1.28, H + 0.95, 0.1, 'paintwood', wc); b.box(0.05, 0.05, 2.5, -1.28, H + 0.95, 0.1, 'paintwood', wc);
    return { col: [boxCol(2.6, H + hh + 0.6, 2.6, 0, (H + hh + 0.6) / 2, 0.1), boxCol(0.9, 1.2, 2.6, 0, 0.6, 2.5)], mass: 900 };
  } },
});

// ================= boats (they float on ocean.js when given one: createProp(name, { ocean }) or createProps({ ocean }))
function hullParts(b, H, L, o) {
  const wl = o.waterline ?? -o.D * 0.45, top = o.topColor, bottom = o.bottomColor, stripe = o.stripe;
  b.add(H.outer, o.outerMat ?? 'paintwood', 0xffffff, { vc: (x, y, z, c) => { const ty = y - H.top(z * 2 / L); if (y < wl) c.set(bottom); else if (stripe != null && ty > -0.09 && ty < -0.05) c.set(stripe); else c.set(top); } });
  b.add(H.inner, o.innerMat ?? 'wood', o.innerColor ?? 0xffffff, { j: 0 }); if (H.cap) b.add(H.cap, o.outerMat ?? 'paintwood', top, {});
  for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 24; i++) { const t = lerp(H.tMin, 1, i / 24); pts.push([s * (H.hw(t) - 0.01), H.top(t) + 0.012, t * L / 2]); } b.tube(pts, o.rail ?? 0.025, o.railMat ?? 'wood', o.railColor ?? 0xc8a070, { seg: 48, radial: 6 }); }
  if (o.keelStrip !== false) { const pts = []; for (let i = 0; i <= 16; i++) { const t = lerp(H.tMin + 0.02, 0.999, i / 16); pts.push([0, H.keel(t) - 0.01, t * L / 2]); } b.tube(pts, 0.025, o.outerMat ?? 'paintwood', bottom, { seg: 32, radial: 5 }); }
}
const thwart = (b, H, L, t, h, mat, col, d = 0.22) => { const y = H.top(t) - h, w = H.hw(t) * 2 * (1 - h * 0.35) - 0.04; b.box(w, 0.03, d, 0, y, t * L / 2, mat, col, { r: 0.008 }); };
Object.assign(BUILD, {
  rowboat: { cat: 'boats', n: 3, make(b, v) {
    const L = 3.6, W = 1.35, D = 0.5, H = hullGeo({ L, W, D, sheer: 0.16, stern: 'transom', e: 0.7, thick: 0.03, rings: b.S(26), pts: b.S(16) });
    const scheme = [[0xf2efe6, 0x2a4a7a, 0x2a4a7a], [0x2e5a3a, 0x8a2a1a, 0xe8e0d0], [0xc89a6a, 0x5a3a24, null]][v], wood = v === 2;
    hullParts(b, H, L, { D, topColor: b.o.color ?? scheme[0], bottomColor: scheme[1], stripe: scheme[2], outerMat: wood ? 'wood' : 'paintwood', waterline: -0.28 });
    if (wood) for (let i = 1; i < 6; i++) { const pts = []; for (let k = 0; k <= 20; k++) { const t = lerp(H.tMin, 0.98, k / 20), y = H.top(t) - i * 0.085; const yy = Math.max(y, H.keel(t) + 0.05); const w = H.hw(t) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs((yy - H.top(t)) / (H.keel(t) - H.top(t))), 1 / 0.7)), 0.9) + 0.002; pts.push([w, yy, t * L / 2]); }
      b.tube(pts, 0.006, 'wood', 0x4a3020, { seg: 40, radial: 3, fine: true }); b.tube(pts.map(([x, y, z]) => [-x, y, z]), 0.006, 'wood', 0x4a3020, { seg: 40, radial: 3, fine: true }); }
    const wc = 0xc89a6a; thwart(b, H, L, 0.42, 0.2, 'wood', wc); thwart(b, H, L, -0.05, 0.2, 'wood', wc); thwart(b, H, L, -0.72, 0.2, 'wood', wc, 0.3);
    b.slats(L * 0.75, 0.5, 4, 0.03, 0.02, MM(TR(0, -D + 0.08, -0.15), RX(-Math.PI / 2), RZ(Math.PI / 2)), 'wood', 0xa88060, { j: 0.1 });
    for (const s of [-1, 1]) { const t = 0.05; b.torus(0.03, 0.006, s * H.hw(t), H.top(t) + 0.05, t * L / 2, 'brass', 0xffffff, { ry: Math.PI / 2, seg: 10 });
      const a = [s * 0.35, -0.18, -1.2], c = [s * 0.3, -0.05, 1.15]; b.rod(a, c, 0.02, 'wood', 0xd8b080); const bl = new THREE.BoxGeometry(0.012, 0.14, 0.5); bl.translate(0, 0, 0); b.geo(bl, c[0], c[1] + 0.01, c[2] + 0.2, 'wood', 0xc89a6a, { rz: Math.PI / 2 * 0.9 }); }
    b.torus(0.04, 0.008, 0, H.top(1) - 0.05, L / 2 - 0.04, 'iron', 0xffffff, { seg: 10 });
    return { col: [boxCol(W, D + 0.25, L, 0, -D / 2 + 0.05, 0)], mass: 120, float: { draft: 0.25 }, lift: 0.53, contact: false };
  } },
  canoe: { cat: 'boats', n: 3, make(b, v) {
    const L = 4.8, W = 0.86, D = 0.36, H = hullGeo({ L, W, D, sheer: 0.22, stern: 'point', e: 1.05, thick: 0.012, rings: b.S(32), pts: b.S(14), bowP: 1.8, sternP: 1.8 });
    const col = b.o.color ?? [0xc8301a, 0x2e6a3a, 0xd8a020][v]; hullParts(b, H, L, { D, topColor: col, bottomColor: col, stripe: null, outerMat: v === 2 ? 'wood' : 'paint', innerMat: 'wood', innerColor: 0xd8b080, rail: 0.018, railColor: 0xb88a5a, waterline: -1 });
    for (const t of [0.18, -0.25]) thwart(b, H, L, t, 0.04, 'wood', 0xc89a6a, 0.06); for (const t of [0.62, -0.68]) { const y = H.top(t) - 0.12, w = H.hw(t) * 1.6; b.box(w, 0.025, 0.3, 0, y, t * L / 2, 'straw', 0xffffff, { r: 0.008 }); }
    const pd = MM(TR(0.1, -D + 0.12, 0.2), RY(0.1)); b.rod([0, 0, -0.7], [0, 0, 0.55], 0.015, 'wood', 0xd8b080, { M: pd }); const bl = new THREE.SphereGeometry(1, b.S(12), b.S(6)); bl.scale(0.1, 0.012, 0.25); bl.translate(0, 0, 0.75); b.add(bl, 'wood', 0xc89a6a, { M: pd });
    return { col: [boxCol(W, D + 0.25, L, 0, -D / 2 + 0.1, 0)], mass: 30, float: { draft: 0.2 }, lift: 0.39, contact: false };
  } },
  sailboat: { cat: 'boats', n: 3, make(b, v) {
    const L = 6.6, W = 2.3, D = 0.8, H = hullGeo({ L, W, D, sheer: 0.18, stern: 'transom', e: 1.25, thick: 0.04, rings: b.S(28), pts: b.S(16), sternP: 4 });
    const scheme = [[0xf2f0ea, 0x1a2e5a, 0x1a2e5a], [0x1a3a5a, 0x8a1a1a, 0xf2f0ea], [0xf2f0ea, 0x8a1a1a, 0xc82a1a]][v];
    hullParts(b, H, L, { D, topColor: b.o.color ?? scheme[0], bottomColor: scheme[1], stripe: scheme[2], outerMat: 'paint', waterline: -0.42, rail: 0.03, railColor: 0xb88a5a });
    b.add(deckGeo(H, L, -0.9, 0.995, 0.06, b.S(20)), 'planks', 0xd8c09a, {}); const ck = MM(TR(0, H.top(-0.5) + 0.02, -L * 0.28)); b.box(1.3, 0.4, 1.6, 0, 0.0, 0, 'flat', 0x3a3028, { M: ck, r: 0 }); b.box(1.4, 0.12, 1.7, 0, 0.12, 0, 'paint', 0xf2f0ea, { M: ck, r: 0.03 });
    const cab = MM(TR(0, H.top(0) + 0.06, 0.15)); b.box(1.5, 0.45, 1.9, 0, 0.2, 0, 'paint', 0xf2f0ea, { M: cab, r: 0.1, seg: 2 }); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b.box(0.02, 0.12, 0.28, s * 0.75, 0.25, -0.6 + i * 0.6, 'glass', 0x1a2a3a, { M: cab, r: 0.01 });
    const mz = 0.5, mh = 9.5, by = H.top(0) + 1.1; b.cyl(0.07, 0.085, mh, 0, H.top(0) + mh / 2, mz, 'steel', 0xffffff, { seg: 12 }); b.cyl(0.05, 0.05, 2.9, 0, by, mz - 1.45, 'steel', 0xffffff, { rx: Math.PI / 2, seg: 10 });
    const sail = (pa, pb, pc, camber, col) => { const g = new THREE.BufferGeometry(), n = b.hi ? 10 : 4, pos = [], idx = []; const A = new THREE.Vector3(...pa), B = new THREE.Vector3(...pb), C = new THREE.Vector3(...pc);
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, w = j / n; const p = A.clone().multiplyScalar(1 - u - w).add(B.clone().multiplyScalar(u)).add(C.clone().multiplyScalar(w)); p.x += camber * Math.sin(Math.PI * Math.min(1, (u + w))) * (1 - u) * 4 * w * (1 - w) * 1.5; pos.push(p.x, p.y, p.z); }
      const id = (i, j) => { let k = 0; for (let q = 0; q < i; q++) k += n - q + 1; return k + j; }; for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) { idx.push(id(i, j), id(i + 1, j), id(i, j + 1)); if (j < n - i - 1) idx.push(id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); b.add(g, 'fabric', col, {}); };
    const sc = v === 2 ? 0xe8d8b0 : 0xf4f2ec; sail([0, by + 0.08, mz - 0.08], [0, by + 0.08, mz - 2.85], [0, H.top(0) + mh - 0.3, mz - 0.1], 0.35, sc); sail([0, H.top(0.95) + 0.25, L / 2 - 0.3], [0, H.top(0) + mh - 1.2, mz + 0.1], [0, by - 0.1, mz + 0.25], -0.3, sc);
    const top = [0, H.top(0) + mh, mz]; for (const p of [[0, H.top(1), L / 2 - 0.05], [0, H.top(-0.9) + 0.1, -L * 0.45], [H.hw(0.1) - 0.05, H.top(0.1), mz - 0.1], [-H.hw(0.1) + 0.05, H.top(0.1), mz - 0.1]]) b.rod(top, p, 0.006, 'steel', 0x888888, { seg: 3 });
    for (const s of [-1, 1]) b.rod([0, H.top(0) + mh * 0.55, mz], [s * 0.6, H.top(0) + mh * 0.55, mz], 0.015, 'steel', 0xffffff, { seg: 4 });
    b.extrude([[-0.5, 0], [0.5, 0], [0.3, -1.2], [-0.1, -1.25]], 0.12, 0, -D + 0.02, 0.1, 'iron', 0x222222, { ry: Math.PI / 2, bevel: 0.02 }); b.box(0.06, 0.9, 0.4, 0, -D + 0.1, -L * 0.45 + 0.1, 'paint', 0xf2f0ea, { r: 0.02 });
    return { col: [boxCol(W, D + 1.4, L, 0, 0, 0), cylCol(0.1, mh, 0, H.top(0) + mh / 2, mz)], mass: 1600, float: { draft: 0.41 }, lift: 0.83, contact: false };
  } },
  motorboat: { cat: 'boats', n: 3, make(b, v) {
    const L = 5.6, W = 2.15, D = 0.75, H = hullGeo({ L, W, D, sheer: 0.12, stern: 'transom', e: 1.9, thick: 0.04, rings: b.S(28), pts: b.S(16), bowP: 1.5, sternP: 6 });
    const scheme = [[0xf4f2ee, 0x1a3a6a, 0x1a3a6a], [0xc8201a, 0xf4f2ee, 0xf4f2ee], [0x2a2e34, 0x8a1a1a, 0xe8b020]][v];
    hullParts(b, H, L, { D, topColor: b.o.color ?? scheme[0], bottomColor: scheme[1], stripe: scheme[2], outerMat: 'paint', innerMat: 'plastic', innerColor: 0xe8e6e0, waterline: -0.45, rail: 0.035, railMat: 'steel', railColor: 0xffffff });
    b.add(deckGeo(H, L, 0.3, 0.995, 0.08, b.S(12)), 'plastic', 0xf0eee8, {}); b.slats(W * 0.8, L * 0.55, 10, 0.012, 0.02, MM(TR(0, -D + 0.18, -L * 0.17), RX(-Math.PI / 2), RZ(Math.PI / 2)), 'planks', 0xd8b890, { j: 0.08 });
    const con = MM(TR(0.3, -D + 0.2, 0.15)); b.box(0.7, 0.85, 0.6, 0, 0.42, 0, 'plastic', 0xf4f2ee, { M: con, r: 0.06, seg: 2 }); b.torus(0.15, 0.02, 0, 0.92, -0.2, 'plastic', 0x1a1a1a, { M: con, rx: -0.6, seg: 20 });
    const ws = new THREE.CylinderGeometry(W * 0.45, W * 0.45, 0.42, b.S(20), 1, true, -1.0, 2.0); ws.translate(0, H.top(0.3) + 0.25, L * 0.12); deform(ws, (p) => { p.z += (p.y - H.top(0.3)) * -0.35; }); b.add(ws, 'glass', 0xa8c8d8, {});
    for (const x of [-0.45, 0.45]) { const st = MM(TR(x, -D + 0.25, -L * 0.22)); b.box(0.55, 0.32, 0.55, 0, 0.16, 0, 'plastic', 0xf0ece4, { M: st, r: 0.08, seg: 2 }); b.box(0.55, 0.5, 0.12, 0, 0.5, -0.24, 'plastic', 0xf0ece4, { M: st, r: 0.05, seg: 2, rx: -0.15 }); }
    const ob = MM(TR(0, H.top(-0.9) - 0.05, -L * 0.45 - 0.28)); b.box(0.42, 0.48, 0.55, 0, 0.2, 0, 'plastic', 0x2a2a2e, { M: ob, r: 0.12, seg: 2 }); b.box(0.16, 0.85, 0.22, 0, -0.42, -0.05, 'plastic', 0x3a3a40, { M: ob, r: 0.05 }); b.box(0.12, 0.08, 0.3, 0, -0.82, -0.05, 'plastic', 0x3a3a40, { M: ob, r: 0.03 });
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; b.box(0.02, 0.18, 0.08, 0, -0.82 + Math.sin(a) * 0.09, -0.24 + Math.cos(a) * 0.0, 'steel', 0xffffff, { M: ob, rx: a, r: 0.005, fine: true }); }
    b.print(sign('blank'), 0.6, 0.06, 0, H.top(-0.9) - 0.15, -L * 0.45 + 0.002, 0x1a1a1a, { ry: Math.PI });
    return { col: [boxCol(W, D + 0.8, L, 0, -D / 2 + 0.3, 0)], mass: 900, float: { draft: 0.33 }, lift: 0.78, contact: false };
  } },
});
// ================= harbour dressing
Object.assign(BUILD, {
  mooring_bollard: { cat: 'harbour', n: 3, make(b, v) {
    if (v === 0) { b.lathe([[0.001, 0], [0.28, 0], [0.28, 0.04], [0.16, 0.08], [0.14, 0.42], [0.2, 0.5], [0.24, 0.58], [0.22, 0.62], [0.001, 0.64]], 0, 0, 0, 'iron', 0x1e1e1e, { seg: 24 }); return { col: [cylCol(0.28, 0.64)], mass: 200, body: 'cylinder' }; }
    if (v === 1) { b.box(1.0, 0.06, 0.45, 0, 0.03, 0, 'iron', 0x222222, { r: 0.015 }); for (const x of [-0.3, 0.3]) b.lathe([[0.001, 0.06], [0.12, 0.06], [0.1, 0.4], [0.14, 0.46], [0.001, 0.48]], x, 0, 0, 'iron', 0x222222, { seg: 18 }); b.cyl(0.035, 0.035, 0.7, 0, 0.3, 0, 'iron', 0x222222, { rz: Math.PI / 2, seg: 10 }); return { col: [boxCol(1.0, 0.48, 0.45)], mass: 250 }; }
    b.log(0.17, 1.2, 0, 0.6, 0, { rz: 0, bark: 'wood', color: 0x8a7a68 }); const sp = []; for (let i = 0; i <= 50; i++) { const a = i / 50 * TAU * 4; sp.push([Math.cos(a) * 0.19, 0.55 + i * 0.004, Math.sin(a) * 0.19]); } b.tube(sp, 0.02, 'burlap', 0xd8c8a0, { seg: 160, radial: 5 });
    return { col: [cylCol(0.2, 1.2)], mass: 80, body: 'cylinder' };
  } },
  anchor: { cat: 'harbour', n: 3, make(b, v) {
    const mat = v === 2 ? 'rust' : 'iron', col = v === 2 ? 0xffffff : 0x2a2a2a;
    const M = v === 0 ? TR(0, 0, 0) : MM(TR(0, 0.07, 0), RX(-Math.PI / 2));
    b.cyl(0.045, 0.055, 1.6, 0, 0.85, 0, mat, col, { seg: 10, M }); b.torus(0.12, 0.025, 0, 1.75, 0, mat, col, { seg: 20, M }); b.box(1.1, 0.07, 0.07, 0, 1.5, 0, v === 0 ? 'wood' : mat, v === 0 ? 0x6a4a2a : col, { r: 0.02, M });
    for (const s of [-1, 1]) { b.tube([[0, 0.12, 0], [s * 0.35, 0.12, 0], [s * 0.62, 0.42, 0]], 0.045, mat, col, { seg: 16, M }); b.extrude([[-0.13, -0.12], [0.13, -0.12], [0, 0.18]], 0.03, s * 0.6, 0.4, 0, mat, col, { rz: s * -0.7, bevel: 0.01, M }); }
    if (v === 0) b.cyl(0.4, 0.45, 0.06, 0, -0.0, 0, 'stone', 0xffffff, { seg: 20 });
    return { col: v === 0 ? [boxCol(1.3, 1.9, 0.3, 0, 0.95, 0)] : [boxCol(1.3, 0.3, 1.9, 0, 0.12, -0.9)], mass: 180 };
  } },
  rope_coil: { cat: 'harbour', n: 3, make(b, v) {
    const col = b.o.color ?? b.pick([0xd8c8a0, 0xc8b080, 0x5a8aa8]), mat = col === 0x5a8aa8 ? 'plastic' : 'burlap', r = 0.018;
    const pts = []; if (v === 0) { for (let i = 0; i <= 140; i++) { const t = i / 140, a = t * TAU * 7; pts.push([Math.cos(a) * (0.06 + t * 0.26), r + (t > 0.97 ? 0.02 : 0), Math.sin(a) * (0.06 + t * 0.26)]); } }
    else if (v === 1) { for (let i = 0; i <= 160; i++) { const t = i / 160, a = t * TAU * 9; pts.push([Math.cos(a) * 0.24, r + t * 0.3, Math.sin(a) * 0.24]); } }
    else { for (let i = 0; i <= 100; i++) { const t = i / 100, a = t * TAU * 5; pts.push([Math.cos(a) * 0.28 * (1 + 0.1 * Math.sin(t * 13)), r + Math.abs(Math.sin(a)) * 0.04, Math.sin(a) * 0.18 * (1 + 0.1 * Math.cos(t * 9))]); } pts.push([0.4, r, 0.1], [0.7, r, 0.3]); }
    b.tube(pts, r, mat, col, { seg: b.hi ? pts.length * 3 : pts.length, radial: 6, vc: (x, y, z, c) => c.multiplyScalar(0.85 + 0.15 * Math.sin((x + z) * 300)) });
    return { col: [cylCol(0.33, v === 1 ? 0.34 : 0.06)], mass: 10 };
  } },
});

// ================= masonry and leaves (shared by landmarks, fences, walls, bridges)
/** Dressed stone blocks in running bond along a polyline [[x, z], ...] (closed: a ring). top(u) (0..1 along) gives a ragged height for ruins; skip(u, y) leaves holes. */
function masonry(b, pts, o = {}) {
  const y0 = o.y0 ?? 0, h = o.h ?? 1, t = o.t ?? 0.4, bl = o.bl ?? 0.45, bh = o.bh ?? 0.24, mat = o.mat ?? 'stone', color = o.color ?? 0xffffff, M = o.M;
  const P = o.closed ? [...pts, pts[0]] : pts, segs = []; let total = 0;
  for (let i = 0; i < P.length - 1; i++) { const len = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); segs.push({ a: P[i], b: P[i + 1], len, s0: total }); total += len; }
  const at = (s) => { let sg = segs[segs.length - 1]; for (const q of segs) if (s <= q.s0 + q.len) { sg = q; break; } const f = clamp((s - sg.s0) / Math.max(sg.len, 1e-6), 0, 1); return [lerp(sg.a[0], sg.b[0], f), lerp(sg.a[1], sg.b[1], f), Math.atan2(sg.b[1] - sg.a[1], sg.b[0] - sg.a[0])]; };
  const rows = Math.ceil(h / bh - 0.01), yb = o.yAt;
  for (let r = 0; r < rows; r++) {
    let s = o.closed ? b.R(0, bl) : -(r % 2) * bl * 0.5;
    while (s < total - 0.02) { const L = bl * b.R(0.7, 1.3); const s0 = Math.max(0, s), s1 = Math.min(total, s + L); s += L; if (s1 - s0 < 0.08) continue;
      const mid = (s0 + s1) / 2, u = mid / total, hTop = o.top ? o.top(u) : h, base = yb ? yb(u) : y0, y = base + r * bh; if (r * bh >= hTop) continue;
      if (o.skip && o.skip(u, r * bh)) continue; const hh = Math.min(bh, hTop - r * bh); if (hh < 0.05) continue;
      const [x, z, ang] = at(mid), k = b.R(0.9, 1.06);
      b.box(s1 - s0 - (o.gap ?? 0.014), hh - (o.gap ?? 0.014), t * k, x, y + hh / 2, z, mat, color, { ry: -ang, r: o.r ?? 0.035, seg: 1, j: o.j ?? 0.16, M, rz: b.R(-0.01, 0.01) });
    }
  }
  if (o.core !== false) for (const q of segs) { const mx = (q.a[0] + q.b[0]) / 2, mz = (q.a[1] + q.b[1]) / 2, base = yb ? yb((q.s0 + q.len / 2) / total) : y0, hc = (o.top ? Math.min(o.top((q.s0 + q.len / 2) / total), h) : h) * 0.97;
    if (hc > 0.05) b.box(q.len + t * 0.4, hc, t * 0.82, mx, base + hc / 2, mz, 'concrete', 0x5a5650, { ry: -Math.atan2(q.b[1] - q.a[1], q.b[0] - q.a[0]), r: 0, M }); }
}
/** A leafy mass: an inner dark blob plus outward-facing leaf cards on an ellipsoid shell. */
function leafMass(b, cx, cy, cz, rx, ry, rz, o = {}) {
  const col = o.color ?? 0x4a7a2a, n = Math.round((o.n ?? 90) * (b.hi ? 1 : 0.3)), size = o.size ?? 0.09, M = o.M;
  const blob = weld(new THREE.IcosahedronGeometry(1, b.hi ? 2 : 1)); deform(blob, (p) => { const k = 0.85 + 0.25 * fbm3(p.x * 2 + cx, p.y * 2, p.z * 2); p.set(p.x * rx * k * 0.88, p.y * ry * k * 0.88, p.z * rz * k * 0.88); });
  b.geo(blob, cx, cy, cz, 'leaf', mulHex(col, 0.55), { M });
  for (let i = 0; i < n; i++) { const u = b.rng() * 2 - 1, a = b.rng() * TAU, up = Math.sqrt(1 - u * u), d = new THREE.Vector3(Math.cos(a) * up, u * 0.8 + 0.2, Math.sin(a) * up).normalize();
    if (d.y < -0.3 && o.bottom === false) continue; const k = b.R(0.85, 1.05);
    const g = new THREE.PlaneGeometry(size * b.R(0.7, 1.3), size * b.R(1.3, 1.9), 1, 2); deform(g, (p) => { p.z = -Math.abs(p.x) * 0.5 - (p.y * p.y) * 1.2; p.x *= 1 - Math.abs(p.y) / size * 0.5; });
    _m.lookAt(new THREE.Vector3(), d, Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : UP); g.applyMatrix4(_m2.makeRotationZ(b.R(0, TAU))); g.applyMatrix4(_m); g.rotateX(0);
    g.translate(cx + d.x * rx * k, cy + d.y * ry * k, cz + d.z * rz * k); b.add(g, 'leaf', mulHex(col, b.R(0.75, 1.2)), { M, noContact: true }); }
}
function flowersOn(b, cx, cy, cz, rx, ry, rz, n, cols, M) { for (let i = 0; i < Math.round(n * (b.hi ? 1 : 0.3)); i++) { const a = b.R(0, TAU), u = b.R(0.1, 1), up = Math.sqrt(1 - u * u); const c = b.pick(cols);
  const x = cx + Math.cos(a) * up * rx * 1.02, y = cy + u * ry * 1.02, z = cz + Math.sin(a) * up * rz * 1.02; for (let k = 0; k < 5; k++) { const pa = k / 5 * TAU; b.sphere(0.014, x + Math.cos(pa) * 0.016, y, z + Math.sin(pa) * 0.016, 'organic', c, { seg: 5, sy: 0.5, M }); } b.sphere(0.01, x, y + 0.004, z, 'organic', 0xf0c020, { seg: 5, M }); } }
Object.assign(BUILD, {
  well: { cat: 'landmarks', n: 3, make(b, v) {
    const R = 0.75, ring = []; for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; ring.push([Math.cos(a) * R, Math.sin(a) * R]); }
    if (v === 2) { const wc = b.pick(WOODT); for (const [ry, off] of [[0, 0.7], [Math.PI, 0.7], [Math.PI / 2, 0.7], [-Math.PI / 2, 0.7]]) b.slats(1.5, 0.8, 5, 0.006, 0.06, MM(TR(0, 0.4, 0), RY(ry), TR(0, 0, off)), 'wood', wc, { j: 0.15 }); }
    else { masonry(b, ring, { closed: true, h: 0.8, t: 0.3, bl: 0.38, bh: 0.2, color: b.pick([0xffffff, 0xd8d0c0, 0xc0b8a8]) }); b.torus(R, 0.17, 0, 0.82, 0, 'stone', 0xd8d0c0, { rx: Math.PI / 2, radial: 6, seg: 24, sz: 0.45 }); }
    b.cyl(R - 0.12, R - 0.12, 0.02, 0, 0.15, 0, 'water', 0x1a2a2a, { seg: 20 }); b.cyl(R - 0.1, R - 0.1, 0.62, 0, 0.47, 0, 'flat', 0x141210, { seg: 20, open: true, M: null }); 
    if (v === 0 || v === 2) { const wc = 0x8a6a4a; for (const s of [-1, 1]) b.box(0.12, 1.9, 0.12, s * (R + 0.08), 0.95, 0, 'wood', wc, { r: 0.015 });
      for (const s of [-1, 1]) { const M = MM(TR(0, 2.05, s * 0.48), RX(s * 0.72)); b.slats(2.0, 0.92, 5, 0.004, 0.03, MM(M, RX(-Math.PI / 2)), 'planks', 0x7a5a40, { j: 0.15 }); }
      b.box(0.1, 0.12, 2.0, 0, 2.4, 0, 'wood', wc, { ry: Math.PI / 2, r: 0.01 }); b.pivot('crank', 0, 1.45, 0); b.cyl(0.07, 0.07, R * 2 + 0.25, 0, 1.45, 0, 'wood', 0x9a7a5a, { rz: Math.PI / 2, seg: 10, pv: 'crank' });
      for (let i = 0; i < 6; i++) b.torus(0.09, 0.012, -0.2 + i * 0.03, 1.45, 0, 'burlap', 0xc8b080, { ry: Math.PI / 2, seg: 12, radial: 4, pv: 'crank' }); b.beam([R + 0.2, 1.45, 0], [R + 0.2, 1.2, 0], 0.03, 0.03, 'iron', 0x333333, { pv: 'crank' }); b.beam([R + 0.2, 1.2, 0], [R + 0.38, 1.2, 0], 0.03, 0.03, 'wood', 0x9a7a5a, { pv: 'crank' });
      b.rod([0, 1.38, 0], [0, 0.98, 0], 0.008, 'burlap', 0xc8b080, { seg: 4 }); b.lathe([[0.001, 0], [0.12, 0], [0.14, 0.22], [0.12, 0.22], [0.105, 0.015], [0.001, 0.015]], 0, 0.72, 0, 'wood', 0x9a7a5a, { seg: 14 }); b.torus(0.13, 0.006, 0, 0.88, 0, 'iron', 0xffffff, { rx: Math.PI / 2, seg: 16 }); b.tube([[-0.14, 0.92, 0], [0, 1.0, 0], [0.14, 0.92, 0]], 0.005, 'iron', 0x333333, {}); }
    else { b.tube([[-R, 0.9, 0], [-R * 0.9, 1.8, 0], [0, 2.2, 0], [R * 0.9, 1.8, 0], [R, 0.9, 0]], 0.03, 'iron', 0x222222, { seg: 40 }); b.torus(0.1, 0.02, 0, 2.05, 0, 'iron', 0x222222, { seg: 16 }); b.rod([0, 2.0, 0], [0, 1.0, 0], 0.008, 'burlap', 0xc8b080, { seg: 4 }); }
    return { col: [cylCol(R + 0.2, 0.95)], mass: 3000 };
  } },
  windmill: { cat: 'landmarks', n: 3, make(b, v) {
    if (v === 1) { const H = 9; for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4; b.rod([Math.cos(a) * 1.4, 0, Math.sin(a) * 1.4], [Math.cos(a) * 0.25, H, Math.sin(a) * 0.25], 0.04, 'steel', 0xb8b8b0, { seg: 6 }); }
      for (let k = 0; k < 6; k++) { const y0 = k * H / 6, y1 = (k + 1) * H / 6, r0 = lerp(1.4, 0.25, y0 / H), r1 = lerp(1.4, 0.25, y1 / H); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4, c = (i + 1) / 4 * TAU + Math.PI / 4; b.rod([Math.cos(a) * r0, y0, Math.sin(a) * r0], [Math.cos(c) * r1, y1, Math.sin(c) * r1], 0.012, 'steel', 0xb8b8b0, { seg: 4 }); b.rod([Math.cos(a) * r1, y1, Math.sin(a) * r1], [Math.cos(c) * r1, y1, Math.sin(c) * r1], 0.014, 'steel', 0xb8b8b0, { seg: 4 }); } }
      b.box(0.3, 0.3, 0.6, 0, H + 0.15, 0, 'paint', 0x8a2a1a, { r: 0.03 }); b.box(0.04, 1.0, 1.6, 0, H + 0.3, -1.2, 'paint', 0xe8e0d0, { r: 0.01 }); b.rod([0, H + 0.15, 0], [0, H + 0.15, -0.5], 0.03, 'steel', 0xaaaaaa);
      b.pivot('rotor', 0, H + 0.15, 0.4); b.cyl(0.18, 0.18, 0.15, 0, H + 0.15, 0.4, 'paint', 0x8a2a1a, { rx: Math.PI / 2, seg: 16, pv: 'rotor' });
      for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; const g = new THREE.BoxGeometry(0.22, 1.25, 0.012); g.translate(0, 0.85, 0); g.rotateY(0.45); g.rotateZ(a); g.translate(0, H + 0.15, 0.42); b.add(g, 'paint', 0xe8e4dc, { pv: 'rotor' }); }
      b.torus(1.45, 0.015, 0, H + 0.15, 0.42, 'steel', 0xaaaaaa, { seg: 40, pv: 'rotor' }); b.torus(0.8, 0.012, 0, H + 0.15, 0.42, 'steel', 0xaaaaaa, { seg: 30, pv: 'rotor' });
      return { col: [cylCol(1.4, H)], mass: 800, spin: [{ pv: 'rotor', axis: 'z', speed: 2.2 }] }; }
    const post = v === 2, H = post ? 5 : 9.5, hubY = post ? 6.2 : H + 1.0, hubZ = post ? 2.0 : 2.15;
    if (!post) { const tw = new THREE.CylinderGeometry(2.0, 3.0, H, 8, 6, true); b.geo(tw, 0, H / 2, 0, 'plaster', 0xe8e0d0, {}); b.cyl(3.1, 3.15, 0.6, 0, 0.3, 0, 'stone', 0xffffff, { seg: 8 });
      const cap = new THREE.SphereGeometry(2.25, b.S(16), b.S(8), 0, TAU, 0, Math.PI / 2); cap.scale(1, 0.9, 1.15); b.geo(cap, 0, H, 0, 'planks', 0x5a4a3a, {}); b.cyl(2.25, 2.25, 0.25, 0, H + 0.05, 0, 'wood', 0x6a5a48, { seg: 16 });
      b.box(1.0, 2.0, 0.2, 0, 1.0, 2.85, 'wood', 0x5a3a24, { r: 0.04 }); for (let i = 0; i < 3; i++) { const y = 3 + i * 2.2, a = i * 2.1; b.box(0.6, 0.8, 0.12, Math.sin(a) * 2.75 * (1 - y / H * 0.33), y, Math.cos(a) * 2.75 * (1 - y / H * 0.33), 'flat', 0x2a2a2a, { ry: a, r: 0.02 }); }
      b.box(4.5, 0.15, 1.2, 0, 3.5, 2.65, 'wood', 0x6a5a48, { r: 0.02 }); for (let i = 0; i < 9; i++) b.rod([-2.2 + i * 0.55, 3.5, 3.2], [-2.2 + i * 0.55, 4.4, 3.2], 0.02, 'wood', 0x6a5a48, { seg: 4 }); b.box(4.5, 0.05, 0.06, 0, 4.4, 3.2, 'wood', 0x6a5a48); }
    else { b.box(0.5, H, 0.5, 0, H / 2, 0, 'wood', 0x7a6048, { r: 0.04 }); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; b.beam([Math.cos(a) * 2.2, 0.2, Math.sin(a) * 2.2], [0, 2.5, 0], 0.22, 0.22, 'wood', 0x7a6048); b.box(4.6, 0.3, 0.3, 0, 0.15, 0, 'wood', 0x6a5040, { ry: a, r: 0.03 }); }
      b.box(3.2, 4.0, 3.6, 0, 6.0, 0, 'planks', 0x9a8068, { r: 0.04 }); const rf = new THREE.CylinderGeometry(1.9, 1.9, 3.8, b.S(12), 1, false, -Math.PI / 2, Math.PI); rf.rotateX(Math.PI / 2); rf.rotateZ(Math.PI / 2); rf.scale(0.9, 0.5, 1); b.geo(rf, 0, 8.0, 0, 'planks', 0x5a4a3a, { ry: 0 }); b.beam([0, 4.1, -1.8], [0, 0.4, -5], 0.3, 0.12, 'wood', 0x7a6048);
      for (let i = 0; i < 6; i++) b.box(0.6, 0.04, 0.2, 0, 4.0 - i * 0.62, -1.8 - (i + 0.5) * 0.53, 'wood', 0x6a5040); }
    b.pivot('rotor', 0, hubY, hubZ); b.cyl(0.3, 0.38, 0.6, 0, hubY, hubZ, 'wood', 0x5a4030, { rx: Math.PI / 2, seg: 12, pv: 'rotor' }); b.cyl(0.18, 0.18, 1.6, 0, hubY, hubZ - 0.6, 'wood', 0x5a4030, { rx: Math.PI / 2, seg: 10 });
    const SL = post ? 6.0 : 8.5;
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + 0.3, M = MM(TR(0, hubY, hubZ + 0.32), RZ(a)); b.box(0.26, SL, 0.22, 0, SL / 2, 0, 'wood', 0x6a5040, { M, pv: 'rotor', r: 0.03 });
      const fw = SL * 0.2, n = Math.round(SL / 0.45); for (let k = 0; k < n; k++) { const y = 1.2 + k * (SL - 1.4) / (n - 1); b.box(fw, 0.05, 0.05, fw / 2 + 0.13, y, 0.06, 'wood', 0x7a6048, { M, pv: 'rotor', r: 0.01 }); }
      for (const x of [0.13 + fw * 0.33, 0.13 + fw * 0.66, 0.13 + fw]) b.box(0.04, SL - 1.2, 0.04, x, 0.6 + (SL - 1.2) / 2 + 0.6, 0.08, 'wood', 0x7a6048, { M, pv: 'rotor', r: 0.01 });
      const cl = new THREE.PlaneGeometry(fw * (v === 0 ? 1 : 0.95), SL - 1.5, 2, 6); deform(cl, (p) => { p.z = Math.sin((p.x / fw + 0.5) * Math.PI) * 0.08; }); cl.translate(fw / 2 + 0.13, 0.75 + (SL - 1.5) / 2 + 0.6, 0.1); b.add(cl, 'fabric', 0xe8dcc0, { M, pv: 'rotor' }); }
    return { col: post ? [cylCol(2.2, 8.5)] : [cylCol(3.1, H + 2)], mass: 30000, spin: [{ pv: 'rotor', axis: 'z', speed: 0.7 }] };
  } },
  water_tower: { cat: 'landmarks', n: 3, make(b, v) {
    if (v === 0) { const H = 6, R = 1.9; for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4; b.beam([Math.cos(a) * 2.0, 0, Math.sin(a) * 2.0], [Math.cos(a) * 1.4, H, Math.sin(a) * 1.4], 0.25, 0.25, 'wood', 0x8a7058); }
      for (const y of [1.5, 3.2, 4.8]) for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4, c = a + Math.PI / 2, r = lerp(2.0, 1.4, y / H); b.beam([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(c) * r, y, Math.sin(c) * r], 0.12, 0.16, 'wood', 0x7a6048); b.beam([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(c) * lerp(2.0, 1.4, (y + 1.6) / H), Math.min(H, y + 1.6), Math.sin(c) * lerp(2.0, 1.4, (y + 1.6) / H)], 0.08, 0.1, 'wood', 0x7a6048); }
      b.box(4.4, 0.25, 4.4, 0, H + 0.1, 0, 'planks', 0x7a6048, { r: 0.02 }); barrelParts(b, 3.0, R, 0.0, TR(0, H + 0.22, 0), { color: 0xc8a888, hoops: [0.08, 0.3, 0.55, 0.8, 0.95] });
      const rf = new THREE.ConeGeometry(R + 0.25, 1.3, b.S(20), 1, true); rf.translate(0, H + 3.85, 0); b.add(rf, 'planks', 0x6a5848, {}); b.sphere(0.15, 0, H + 4.55, 0, 'iron', 0x333333, { seg: 8 });
      for (let i = 0; i < 18; i++) b.box(0.45, 0.04, 0.05, 2.1, 0.2 + i * 0.34, 0, 'wood', 0x8a7058); for (const z of [-0.22, 0.22]) b.box(0.05, H + 0.3, 0.05, 2.1, (H + 0.3) / 2, z, 'wood', 0x8a7058);
      return { col: [cylCol(2.1, H + 4.6)], mass: 20000 }; }
    if (v === 1) { const H = 12, R = 3.2, c = b.o.color ?? 0xd8dcd8; for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; b.rod([Math.cos(a) * 3.2, 0, Math.sin(a) * 3.2], [Math.cos(a) * 2.4, H + 1.5, Math.sin(a) * 2.4], 0.18, 'paint', c, { seg: 10 }); }
      for (const y of [3, 7, 10.5]) for (let i = 0; i < 4; i++) { const a = i / 4 * TAU, cc = a + Math.PI / 2, r = lerp(3.2, 2.4, y / (H + 1.5)); b.rod([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(cc) * r, y, Math.sin(cc) * r], 0.06, 'paint', c, { seg: 6 }); }
      b.cyl(0.35, 0.35, H, 0, H / 2, 0, 'paint', c, { seg: 14 }); const prof = []; for (let i = 0; i <= 16; i++) { const a = -Math.PI / 2 + i / 16 * Math.PI; prof.push([Math.cos(a) * R, Math.sin(a) * R * 0.85]); } b.lathe(prof, 0, H + R * 0.85, 0, 'paint', c, { seg: 32 });
      b.torus(R + 0.4, 0.04, 0, H + R * 0.85 - 0.3, 0, 'paint', c, { rx: Math.PI / 2, seg: 48 }); b.torus(R + 0.4, 0.15, 0, H + R * 0.85 - 1.2, 0, 'paint', mulHex(c, 0.9), { rx: Math.PI / 2, seg: 48, sz: 0.2 });
      b.print(sign('blank'), 2.2, 0.6, 0, H + R * 0.85, R + 0.01, 0x2a4a8a, { }); return { col: [cylCol(3.2, H + R * 1.7)], mass: 50000 }; }
    const H = 10, R = 2.2, c = 0x9aa0a0; for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4; b.rod([Math.cos(a) * 2.6, 0, Math.sin(a) * 2.6], [Math.cos(a) * 1.6, H, Math.sin(a) * 1.6], 0.09, 'steel', c, { seg: 6 }); }
    for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4, cc = a + Math.PI / 2, y0 = k * H / 4, y1 = (k + 1) * H / 4, r0 = lerp(2.6, 1.6, y0 / H), r1 = lerp(2.6, 1.6, y1 / H); b.rod([Math.cos(a) * r0, y0, Math.sin(a) * r0], [Math.cos(cc) * r1, y1, Math.sin(cc) * r1], 0.03, 'steel', c, { seg: 4 }); b.rod([Math.cos(cc) * r0, y0, Math.sin(cc) * r0], [Math.cos(a) * r1, y1, Math.sin(a) * r1], 0.03, 'steel', c, { seg: 4 }); }
    b.cyl(R, R, 3.5, 0, H + 1.75, 0, 'rust', 0xffffff, { seg: 28 }); b.cyl(R + 0.05, R + 0.3, 0.6, 0, H + 3.8, 0, 'rust', 0xd8c0b0, { seg: 28 }); b.cyl(0.3, R + 0.05, 0.5, 0, H + 4.35, 0, 'rust', 0xd8c0b0, { seg: 28 });
    for (let i = 0; i < 40; i++) b.box(0.4, 0.03, 0.04, R + 0.25, 1 + i * 0.32, 0, 'steel', c, { fine: true }); return { col: [cylCol(2.6, H + 4.6)], mass: 30000 };
  } },
  statue: { cat: 'landmarks', n: 4, make(b, v) {
    const mat = b.o.material ?? (v === 1 ? 'bronze' : b.pick(['marble', 'stone', 'bronze'])), sc = mat === 'bronze' ? 0xffffff : 0xffffff, ped = mat === 'bronze' ? 'stone' : mat;
    const plinth = (w, h) => { b.box(w + 0.3, 0.2, w + 0.3, 0, 0.1, 0, ped, 0xd8d0c0, { r: 0.02 }); b.box(w, h, w, 0, 0.2 + h / 2, 0, ped, 0xe8e0d0, { r: 0.02 }); b.box(w + 0.16, 0.14, w + 0.16, 0, 0.2 + h + 0.07, 0, ped, 0xd8d0c0, { r: 0.03 }); b.box(w * 0.6, h * 0.2, 0.02, 0, 0.2 + h * 0.6, w / 2 + 0.005, 'brass', 0xffffff, { r: 0.005 }); return 0.2 + h + 0.14; };
    if (v === 0) { const y = plinth(1.4, 1.2); b.box(1.0, 0.2, 1.0, 0, y + 0.1, 0, ped, 0xd8d0c0, { r: 0.02 }); const ob = new THREE.CylinderGeometry(0.22 * Math.SQRT2, 0.38 * Math.SQRT2, 5.5, 4, 1); ob.rotateY(Math.PI / 4); ob.translate(0, y + 0.2 + 2.75, 0); b.add(ob, ped, 0xe8e0d0, {}); const py = new THREE.ConeGeometry(0.22 * Math.SQRT2, 0.45, 4); py.rotateY(Math.PI / 4); py.translate(0, y + 5.92, 0); b.add(py, 'brass', 0xffffff, {}); return { col: [boxCol(1.7, y + 6.2, 1.7, 0, (y + 6.2) / 2, 0)], mass: 40000 }; }
    if (v === 3) { const y = plinth(0.7, 1.0); b.lathe([[0.001, 0], [0.18, 0], [0.12, 0.08], [0.12, 0.14], [0.3, 0.3], [0.34, 0.48], [0.26, 0.66], [0.18, 0.72], [0.22, 0.78], [0.2, 0.8]], 0, y, 0, mat, sc, { seg: 32 }); for (const s of [-1, 1]) b.tube([[s * 0.24, y + 0.68, 0], [s * 0.42, y + 0.66, 0], [s * 0.36, y + 0.42, 0]], 0.025, mat, sc, {}); return { col: [boxCol(1.0, y + 0.8, 1.0, 0, (y + 0.8) / 2, 0)], mass: 2500 }; }
    if (v === 1) { const y = plinth(0.55, 1.1); b.lathe([[0.001, 0], [0.18, 0], [0.16, 0.06], [0.1, 0.12], [0.09, 0.2]], 0, y, 0, ped, 0xd8d0c0, { seg: 20 });
      const sh = weld(new THREE.SphereGeometry(1, b.S(24), b.S(14))); deform(sh, (p) => { const yy = p.y; p.set(p.x * 0.3, Math.max(yy, -0.4) * 0.16, p.z * 0.16 * (yy > 0 ? 1 : 0.9)); }); b.geo(sh, 0, y + 0.3, 0, mat, sc, {});
      b.cyl(0.06, 0.07, 0.16, 0, y + 0.46, 0, mat, sc, { seg: 14 }); const hd = weld(new THREE.SphereGeometry(1, b.S(24), b.S(16))); deform(hd, (p) => { p.set(p.x * 0.1, p.y * 0.13, p.z * 0.115); if (p.z > 0.07 && Math.abs(p.x) < 0.02 && p.y > -0.03 && p.y < 0.03) p.z += 0.018 * (1 - Math.abs(p.x) / 0.02); if (p.y < -0.06) p.z *= 0.85; });
      b.geo(hd, 0, y + 0.62, 0.01, mat, sc, {}); const hair = new THREE.SphereGeometry(0.108, b.S(18), b.S(10), 0, TAU, 0, Math.PI * 0.55); hair.scale(1, 1.0, 1.1); b.geo(hair, 0, y + 0.645, -0.008, mat, mulHex(sc, 0.95), { rx: -0.25 });
      return { col: [boxCol(0.9, y + 0.8, 0.9, 0, (y + 0.8) / 2, 0)], mass: 1500 }; }
    const y = plinth(0.9, 1.0); const robe = []; for (let i = 0; i <= 10; i++) { const t = i / 10; robe.push([lerp(0.36, 0.17, Math.pow(t, 0.8)) + 0.02 * Math.sin(t * 9), t * 1.35]); }
    const rg = new THREE.LatheGeometry(robe.map(([r, yy]) => new THREE.Vector2(r, yy)), b.S(28)); deform(rg, (p) => { const a = Math.atan2(p.z, p.x); const k = 1 + 0.06 * Math.sin(a * 9 + p.y * 2) * (1 - p.y / 1.4); p.x *= k; p.z *= k * 0.8; }); b.geo(rg, 0, y, 0, mat, sc, {});
    const ch = weld(new THREE.SphereGeometry(1, b.S(20), b.S(12))); deform(ch, (p) => p.set(p.x * 0.24, p.y * 0.3, p.z * 0.15)); b.geo(ch, 0, y + 1.42, 0, mat, sc, {}); b.cyl(0.05, 0.06, 0.12, 0, y + 1.74, 0, mat, sc, { seg: 12 });
    const hd = weld(new THREE.SphereGeometry(1, b.S(20), b.S(14))); deform(hd, (p) => { p.set(p.x * 0.1, p.y * 0.125, p.z * 0.11); if (p.z > 0.07 && Math.abs(p.x) < 0.02) p.z += 0.012; }); b.geo(hd, 0, y + 1.9, 0.01, mat, sc, {});
    for (const s of [-1, 1]) b.tube([[s * 0.22, y + 1.6, 0], [s * 0.28, y + 1.32, 0.04], [s * 0.12, y + 1.2, 0.17], [s * 0.02, y + 1.24, 0.2]], 0.055, mat, sc, { seg: 20, radial: 10 });
    b.box(0.26, 0.05, 0.2, 0, y + 1.26, 0.24, mat, sc, { rx: -0.6, r: 0.01 }); return { col: [boxCol(1.2, y + 2.05, 1.2, 0, (y + 2.05) / 2, 0)], mass: 4000 };
  } },
  fountain: { cat: 'landmarks', n: 3, make(b, v) {
    const st = 'stone', sc = b.pick([0xffffff, 0xe8e0d0, 0xd8d4c8]);
    if (v === 1) { const W = 3.2; for (const [ry, off] of [[0, W / 2], [Math.PI, W / 2], [Math.PI / 2, W / 2], [-Math.PI / 2, W / 2]]) { b.box(W + 0.35, 0.55, 0.35, 0, 0.275, 0, st, sc, { r: 0.03, M: MM(RY(ry), TR(0, 0, off)) }); b.box(W + 0.45, 0.1, 0.45, 0, 0.58, 0, st, mulHex(sc, 0.95), { r: 0.03, M: MM(RY(ry), TR(0, 0, off)) }); }
      b.box(W, 0.02, W, 0, 0.42, 0, 'water', 0xffffff, { r: 0 }); b.box(W, 0.1, W, 0, 0.05, 0, st, 0x8a8478, { r: 0 }); b.box(0.6, 2.0, 0.6, 0, 1.0, 0, st, sc, { r: 0.03 }); b.box(0.75, 0.15, 0.75, 0, 2.05, 0, st, mulHex(sc, 0.95), { r: 0.03 }); b.sphere(0.3, 0, 2.4, 0, st, sc, { seg: 16 });
      for (let i = 0; i < 4; i++) { const a = i / 4 * TAU, M = RY(a); b.lathe([[0.001, 0], [0.12, 0.0], [0.1, 0.12], [0.06, 0.16], [0.001, 0.17]], 0, 1.35, 0.3, 'bronze', 0xffffff, { M, rx: Math.PI / 2, seg: 12 }); b.cyl(0.025, 0.025, 0.2, 0, 1.35, 0.42, 'bronze', 0xffffff, { M, rx: Math.PI / 2, seg: 8 });
        const arc = []; for (let k = 0; k <= 10; k++) { const t = k / 10; arc.push([0, 1.35 - t * t * 0.95, 0.5 + t * 0.55]); } b.tube(arc, 0.03, 'stream', 0xffffff, { M, seg: 20, radial: 6 }); }
      return { col: [boxCol(W + 0.5, 0.6, W + 0.5), boxCol(0.75, 2.7, 0.75, 0, 1.35, 0)], mass: 40000, water: true }; }
    const R = v === 2 ? 1.4 : 2.4; b.lathe([[R - 0.3, 0.12], [R - 0.3, 0.5], [R - 0.25, 0.58], [R + 0.1, 0.62], [R + 0.15, 0.55], [R + 0.08, 0.5], [R + 0.08, 0.1], [R + 0.18, 0.05], [R + 0.18, 0], [0.001, 0]], 0, 0, 0, st, sc, { seg: 48 });
    b.cyl(R - 0.29, R - 0.29, 0.02, 0, 0.44, 0, 'water', 0xffffff, { seg: 40 });
    if (v === 2) { b.lathe([[0.001, 0.4], [0.28, 0.45], [0.18, 0.6], [0.14, 1.0], [0.22, 1.1], [0.001, 1.12]], 0, 0, 0, st, sc, { seg: 20 }); b.cyl(0.04, 0.02, 0.5, 0, 1.36, 0, 'stream', 0xffffff, { seg: 8, open: true }); b.cyl(0.16, 0.6, 0.66, 0, 0.78, 0, 'stream', 0xffffff, { seg: 20, open: true });
      return { col: [cylCol(R + 0.18, 0.62)], mass: 15000, water: true }; }
    b.lathe([[0.001, 0.4], [0.45, 0.45], [0.42, 0.55], [0.28, 0.7], [0.22, 1.2], [0.3, 1.3], [0.85, 1.38], [0.95, 1.5], [0.9, 1.52], [0.001, 1.46]], 0, 0, 0, st, sc, { seg: 32, vc: (x, y, z, c) => { if (y > 0.7 && y < 1.2) c.multiplyScalar(0.8 + 0.2 * Math.abs(Math.cos(Math.atan2(z, x) * 8))); } });
    b.cyl(0.86, 0.86, 0.02, 0, 1.48, 0, 'water', 0xffffff, { seg: 28 }); b.lathe([[0.001, 1.48], [0.14, 1.5], [0.1, 1.7], [0.12, 2.0], [0.4, 2.08], [0.44, 2.18], [0.001, 2.14]], 0, 0, 0, st, sc, { seg: 24 }); b.cyl(0.4, 0.4, 0.02, 0, 2.16, 0, 'water', 0xffffff, { seg: 20 });
    b.lathe([[0.001, 2.16], [0.08, 2.18], [0.05, 2.35], [0.09, 2.45], [0.001, 2.6]], 0, 0, 0, st, sc, { seg: 16 });
    b.cyl(0.95, 1.08, 1.04, 0, 0.97, 0, 'stream', 0xffffff, { seg: 40, open: true }); b.cyl(0.44, 0.55, 0.68, 0, 1.83, 0, 'stream', 0xffffff, { seg: 28, open: true }); b.cyl(0.035, 0.02, 0.45, 0, 2.82, 0, 'stream', 0xffffff, { seg: 8, open: true });
    return { col: [cylCol(R + 0.18, 0.62), cylCol(0.95, 2.6)], mass: 40000, water: true };
  } },
  column: { cat: 'landmarks', n: 3, make(b, v) {
    const mat = b.pick(['marble', 'stone']), sc = mat === 'marble' ? 0xf0ece4 : 0xe8e0d0, R = 0.36, H = v === 1 ? b.R(1.6, 2.6) : 4.6;
    const shaft = (h, y, broken, M) => { const g = new THREE.CylinderGeometry(R * 0.86, R, h, b.S(40), b.S(10), false); const s = b.rng() * 9; deform(g, (p) => { const a = Math.atan2(p.z, p.x), r = Math.hypot(p.x, p.z); if (r > 0.01) { const k = 1 - 0.05 * Math.pow(Math.max(0, Math.cos(a * 20)), 0.6) - 0.02 * fbm3(p.x * 6 + s, p.y * 2, p.z * 6); p.x *= k; p.z *= k; } if (broken && p.y > h / 2 - 0.01) p.y -= fbm3(p.x * 4 + s, 0, p.z * 4) * 0.45; }); b.geo(g, 0, y + h / 2, 0, mat, sc, { M, vc: (x, yy, z, c) => { if (Math.cos(Math.atan2(z, x) * 20) > 0.6) c.multiplyScalar(0.92); } }); };
    if (v === 2) { b.box(1.1, 0.3, 1.1, 0.9, 0.15, -0.2, mat, sc, { r: 0.03, ry: 0.3 }); for (let i = 0; i < 3; i++) shaft(1.1, 0, i === 2, MM(TR(-1.2 + i * 1.18, R, b.R(-0.2, 0.2)), RY(b.R(-0.2, 0.2)), RZ(Math.PI / 2), TR(0, -0.55, 0)));
      b.lathe([[0.001, 0], [R * 0.86, 0], [R * 1.2, 0.18], [R * 1.25, 0.22], [0.001, 0.22]], 0, 0, 0, mat, sc, { seg: 28, M: MM(TR(2.1, 0.45, 0.6), RX(1.7)) }); b.box(1.0, 0.25, 1.0, 2.1, 0.12, 0.6, mat, sc, { r: 0.02, ry: 0.5, rx: 0.1 });
      return { col: [boxCol(3.6, 0.8, 1.4, 0.2, 0.4, 0)], mass: 6000 }; }
    b.box(1.0, 0.25, 1.0, 0, 0.125, 0, mat, sc, { r: 0.02 }); b.torus(R * 1.05, 0.07, 0, 0.32, 0, mat, sc, { rx: Math.PI / 2, seg: 32 }); b.cyl(R * 1.1, R * 1.1, 0.12, 0, 0.3, 0, mat, sc, { seg: 32 });
    shaft(H, 0.38, v === 1);
    if (v === 0) { b.lathe([[R * 0.86, 0], [R * 0.92, 0.04], [R * 1.4, 0.24], [R * 1.42, 0.3], [0.001, 0.3]], 0, H + 0.38, 0, mat, sc, { seg: 32 }); b.box(1.1, 0.22, 1.1, 0, H + 0.79, 0, mat, sc, { r: 0.02 }); }
    return { col: [cylCol(R * 1.1, H + (v === 0 ? 0.9 : 0.4))], mass: 8000 };
  } },
  arch: { cat: 'landmarks', n: 3, make(b, v) {
    const sc = b.pick([0xffffff, 0xe8dcc8, 0xd0c8b8]), span = 2.6, ph = 2.6, pw = 0.8, d = 0.8, R = span / 2, broken = v === 1;
    for (const s of broken ? [-1] : [-1, 1]) masonry(b, [[s * (R + pw / 2), -d / 2], [s * (R + pw / 2), d / 2]], { h: ph, t: pw, bl: d / 2 + 0.01, bh: 0.3, color: sc, core: false });
    if (broken) masonry(b, [[R + pw / 2, -d / 2], [R + pw / 2, d / 2]], { h: 1.1, t: pw, bl: d / 2 + 0.01, bh: 0.3, color: sc, core: false, top: (u) => 0.6 + u * 0.6 });
    const n = 13; for (let i = 0; i < n; i++) { if (broken && i > 5) continue; const a0 = Math.PI - i / n * Math.PI, a1 = Math.PI - (i + 1) / n * Math.PI, ri = R, ro = R + (i === 6 ? 0.62 : 0.5);
      const shp = [[Math.cos(a0) * ri, Math.sin(a0) * ri], [Math.cos(a1) * ri, Math.sin(a1) * ri], [Math.cos(a1) * ro, Math.sin(a1) * ro], [Math.cos(a0) * ro, Math.sin(a0) * ro]].map(([x, y]) => [x * 0.985 + (x > 0 ? 0 : 0), y]);
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(shp.map((p) => new THREE.Vector2(p[0], p[1]))), { depth: d * (i === 6 ? 1.06 : 1), bevelEnabled: b.hi, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }); g.translate(0, ph, -d / 2 * (i === 6 ? 1.06 : 1)); b.add(g, 'stone', mulHex(sc, b.R(0.88, 1.05)), {}); }
    if (!broken) { masonry(b, [[-R - pw, 0], [R + pw, 0]], { y0: ph, h: R + 0.75, t: d, bl: 0.5, bh: 0.3, color: sc, core: false, skip: (u, y) => { const x = (u - 0.5) * (span + pw * 2); return Math.hypot(x, y) < R + 0.55; } }); b.box(span + pw * 2 + 0.2, 0.18, d + 0.12, 0, ph + R + 0.84, 0, 'stone', sc, { r: 0.03 }); }
    else for (let i = 0; i < 6; i++) b.box(b.R(0.3, 0.6), b.R(0.2, 0.3), b.R(0.3, 0.5), b.R(0, 2), 0.12, b.R(-1, 1), 'stone', sc, { r: 0.04, ry: b.R(0, 3), rz: b.R(-0.3, 0.3) });
    return { col: [boxCol(pw, ph + R, d, -(R + pw / 2), (ph + R) / 2, 0), boxCol(pw, broken ? 1.2 : ph + R, d, R + pw / 2, (broken ? 1.2 : ph + R) / 2, 0)], mass: 50000 };
  } },
  ruin_wall: { cat: 'landmarks', n: 3, make(b, v) {
    const sc = b.pick([0xffffff, 0xe0d8c8, 0xc8c0b0]), s = b.rng() * 9, moss = (x, y, z, c) => { if (fbm3(x * 2 + s, y * 3, z * 2) > 0.55 && y > 0.3) c.lerp(_c.setRGB(0.35, 0.42, 0.2), 0.5); };
    const pts = v === 1 ? [[-2.5, 0], [0, 0], [0, 2.2]] : [[-3, 0], [3, 0]], h = v === 2 ? 3.6 : 2.2;
    masonry(b, pts, { h, t: 0.55, bl: 0.48, bh: 0.26, color: sc, top: (u) => h * (0.35 + 0.65 * fbm3(u * 5 + s, 0, 0) ** 1.5 * (v === 2 ? 1.3 : 1)), skip: (u, y) => (v === 2 && Math.abs(u - 0.5) < 0.09 && y > 1.0 && y < 2.2) || b.rng() < 0.03 });
    for (let i = 0; i < 9; i++) b.box(b.R(0.25, 0.5), b.R(0.18, 0.26), b.R(0.25, 0.4), b.R(-3, 3), 0.1, b.R(0.5, 1.4) * (b.rng() < 0.5 ? 1 : -1), 'stone', sc, { r: 0.04, ry: b.R(0, 3), rz: b.R(-0.4, 0.4), vc: moss });
    return { col: v === 1 ? [boxCol(2.5, h, 0.6, -1.25, h / 2, 0), boxCol(0.6, h, 2.2, 0, h / 2, 1.1)] : [boxCol(6, h, 0.6)], mass: 30000 };
  } },
  gravestone: { cat: 'landmarks', n: 4, make(b, v) {
    const sc = b.pick([0xd8d4cc, 0xb8b4ac, 0x9a968e, 0xe8e4dc]), tilt = b.R(-0.06, 0.06), lean = b.R(-0.08, 0.04), M = MM(RZ(tilt), RX(lean)), s = b.rng() * 9;
    const moss = (x, y, z, c) => { const n = fbm3(x * 6 + s, y * 6, z * 6); if (n > 0.5 + y * 0.2) c.lerp(_c.setRGB(0.3, 0.38, 0.18), 0.6); if (y < 0.15) c.multiplyScalar(0.7); };
    if (v === 0) { const sh = [[-0.3, 0], [0.3, 0], [0.3, 0.75]]; for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI; sh.push([Math.cos(a) * 0.3, 0.75 + Math.sin(a) * 0.18]); } sh.push([-0.3, 0.75]); b.extrude(sh, 0.1, 0, -0.1, 0, 'stone', sc, { M, bevel: 0.012, vc: moss }); b.print(sign('grave'), 0.4, 0.5, 0, 0.52, 0.062, mulHex(sc, 1.0), { M }); return { col: [boxCol(0.62, 0.95, 0.15, 0, 0.47, 0)], mass: 200 }; }
    if (v === 1) { b.box(0.14, 1.2, 0.12, 0, 0.5, 0, 'stone', sc, { M, r: 0.015, vc: moss }); b.box(0.62, 0.14, 0.12, 0, 0.82, 0, 'stone', sc, { M, r: 0.015, vc: moss }); b.box(0.4, 0.18, 0.3, 0, 0.09, 0, 'stone', mulHex(sc, 0.9), { r: 0.02 }); return { col: [boxCol(0.62, 1.1, 0.3, 0, 0.55, 0)], mass: 150 }; }
    if (v === 2) { b.box(0.5, 0.2, 0.5, 0, 0.1, 0, 'stone', sc, { r: 0.02, vc: moss }); b.box(0.4, 0.3, 0.4, 0, 0.35, 0, 'stone', sc, { r: 0.02, vc: moss }); const ob = new THREE.CylinderGeometry(0.1, 0.16, 1.3, 4, 1); ob.rotateY(Math.PI / 4); ob.translate(0, 1.15, 0); b.add(ob, 'stone', sc, { vc: moss }); const p = new THREE.ConeGeometry(0.1, 0.14, 4); p.rotateY(Math.PI / 4); p.translate(0, 1.87, 0); b.add(p, 'stone', sc, {}); return { col: [boxCol(0.5, 1.95, 0.5, 0, 0.97, 0)], mass: 500 }; }
    b.box(0.7, 0.14, 1.9, 0, 0.07, 0, 'stone', sc, { r: 0.03, rx: b.R(-0.04, 0.04), rz: b.R(-0.04, 0.04), vc: moss }); b.box(0.55, 0.75, 0.12, 0, 0.42, -0.95, 'stone', sc, { M, r: 0.04, vc: moss }); return { col: [boxCol(0.7, 0.8, 2.0, 0, 0.4, -0.1)], mass: 600 };
  } },
});
// ================= garden
Object.assign(BUILD, {
  potted_plant: { cat: 'garden', n: 4, make(b, v) {
    const pot = b.pick([0xffffff, 0xe0c0a8, 0xc89878]), R = v === 1 ? 0.22 : 0.18, H = v === 1 ? 0.38 : 0.3;
    b.lathe([[0.001, 0], [R * 0.72, 0], [R, H * 0.85], [R * 1.12, H * 0.88], [R * 1.12, H], [R * 0.95, H], [R * 0.9, H * 0.9], [0.001, H * 0.9]], 0, 0, 0, 'terracotta', pot, { seg: 24 }); b.cyl(R * 0.88, R * 0.88, 0.01, 0, H * 0.88, 0, 'mud', 0xffffff, { seg: 16 });
    if (v === 0) { leafMass(b, 0, H + 0.2, 0, 0.24, 0.22, 0.24, { n: 120, size: 0.07, color: 0x3a6a24 }); return { col: [cylCol(R * 1.12, H + 0.44)], mass: 8 }; }
    if (v === 1) { for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + b.R(-0.2, 0.2), L = b.R(0.6, 1.0), g = new THREE.PlaneGeometry(0.11, L, 1, 8); deform(g, (p) => { const t = (p.y + L / 2) / L; p.x *= Math.max(0, Math.sin(t * Math.PI)) ** 0.5 * 1.1 + 0.05; p.z = -Math.pow(t, 2) * L * 0.45; p.y = t * L * 0.85; });
        g.rotateY(-a + Math.PI / 2); g.translate(Math.cos(a) * 0.04, H * 0.9, Math.sin(a) * 0.04); b.add(g, 'leaf', mulHex(0x3a7a2a, b.R(0.8, 1.2)), { noContact: true }); } return { col: [cylCol(R * 1.12, H + 0.8)], mass: 10 }; }
    if (v === 2) { leafMass(b, 0, H + 0.12, 0, 0.2, 0.14, 0.2, { n: 80, size: 0.06, color: 0x3a6a24 }); flowersOn(b, 0, H + 0.12, 0, 0.2, 0.14, 0.2, 24, b.pick([[0xd8202a, 0xf0e0e0], [0xe8c020, 0xf08020], [0xa040c0, 0xf0f0f0]])); return { col: [cylCol(R * 1.12, H + 0.3)], mass: 6 }; }
    const cac = (x, y, z, r, h, M) => { const g = new THREE.CylinderGeometry(r, r, h, b.S(16), b.S(6)); deform(g, (p) => { const a = Math.atan2(p.z, p.x), k = 1 + 0.12 * Math.cos(a * 8); p.x *= k; p.z *= k; if (p.y > h / 2 - r) { const t = (p.y - (h / 2 - r)) / r; p.x *= Math.sqrt(Math.max(0, 1 - t * t)); p.z *= Math.sqrt(Math.max(0, 1 - t * t)); } }); b.geo(g, x, y + h / 2, z, 'organic', 0x4a7a3a, { M }); };
    cac(0, H * 0.88, 0, 0.07, 0.5); cac(0.1, H * 0.88 + 0.18, 0, 0.045, 0.22); b.rod([0.03, H + 0.18, 0], [0.1, H + 0.18, 0], 0.04, 'organic', 0x4a7a3a, { seg: 8 }); return { col: [cylCol(R * 1.12, H + 0.55)], mass: 6 };
  } },
  planter: { cat: 'garden', n: 3, make(b, v) {
    if (v === 0) { const wc = b.pick(WOODT), W = 1.2, D = 0.45, H = 0.45; for (const [ry, off, w] of [[0, D / 2, W], [Math.PI, D / 2, W], [Math.PI / 2, W / 2, D], [-Math.PI / 2, W / 2, D]]) b.slats(w, H, 3, 0.005, 0.03, MM(TR(0, H / 2, 0), RY(ry), TR(0, 0, off)), 'wood', wc, { j: 0.12 });
      b.box(W - 0.05, 0.02, D - 0.05, 0, H - 0.04, 0, 'mud', 0xffffff, { r: 0 }); for (let i = 0; i < 3; i++) { leafMass(b, -0.4 + i * 0.4, H + 0.1, 0, 0.2, 0.14, 0.17, { n: 50, size: 0.05, color: 0x3a6a24 }); flowersOn(b, -0.4 + i * 0.4, H + 0.1, 0, 0.2, 0.14, 0.17, 12, [b.pick([0xd8202a, 0xf0e0f0, 0xe8c020, 0xa040c0, 0xf06090])]); }
      return { col: [boxCol(W, H + 0.2, D)], mass: 60 }; }
    if (v === 1) { b.box(0.55, 0.12, 0.55, 0, 0.06, 0, 'stone', 0xe8e0d0, { r: 0.02 }); b.lathe([[0.001, 0.12], [0.12, 0.12], [0.08, 0.3], [0.1, 0.34], [0.3, 0.55], [0.34, 0.72], [0.36, 0.76], [0.31, 0.76], [0.001, 0.72]], 0, 0, 0, 'stone', 0xe8e0d0, { seg: 28 });
      leafMass(b, 0, 0.95, 0, 0.36, 0.3, 0.36, { n: 140, size: 0.08, color: 0x2e5a22 }); return { col: [cylCol(0.36, 1.25)], mass: 300 }; }
    b.box(2.2, 0.5, 0.6, 0, 0.25, 0, 'concrete', 0xffffff, { r: 0.03 }); const hg = weld(new THREE.BoxGeometry(2.1, 0.6, 0.5, b.S(12), b.S(4), b.S(4))); const s = b.rng() * 9; deform(hg, (p) => { const n = fbm3(p.x * 5 + s, p.y * 5, p.z * 5); const k = 0.92 + n * 0.16; p.x *= k * 0.98; p.y *= k; p.z *= k; p.y += 0.0; });
    b.geo(hg, 0, 0.82, 0, 'leaf', 0x2a4a1e, {}); for (let i = 0; i < (b.hi ? 160 : 40); i++) { const x = b.R(-1.05, 1.05), y = b.R(0.55, 1.12), side = b.pick([-1, 1]), top = b.rng() < 0.35; const g = new THREE.PlaneGeometry(0.08, 0.12); if (top) { g.rotateX(-Math.PI / 2 + b.R(-0.5, 0.5)); g.rotateY(b.R(0, TAU)); g.translate(x, 1.12, b.R(-0.24, 0.24)); } else { g.rotateY(side > 0 ? 0 : Math.PI); g.rotateZ(b.R(0, TAU)); g.rotateX(b.R(-0.5, 0.5)); g.translate(x, y, side * 0.26); } b.add(g, 'leaf', mulHex(0x3a6a28, b.R(0.75, 1.2)), { noContact: true }); }
    return { col: [boxCol(2.2, 1.15, 0.6)], mass: 500 };
  } },
});

// ---------------------------------------------------------------- prototypes: recipe -> merged geometry per material (+ pivots), cached
const PROTOS = new Map();
// ================= rooms: interior pieces (living, bedroom, kitchen, dining, office, bathroom) and outdoor lounge pieces; createFurnitureSet lays them out
let rugAtlas = null; const RUG_W = 1024, RUG_H = 716;
const rugRect = (i) => { const x = i % 2, y = Math.floor(i / 2) % 2; return [x / 2 + 0.002, 1 - (y + 1) / 2 + 0.003, (x + 1) / 2 - 0.002, 1 - y / 2 - 0.003]; };
function getRugAtlas() {
  if (rugAtlas || typeof document === 'undefined') return rugAtlas;
  const CW = RUG_W, CH = RUG_H, cv = document.createElement('canvas'); cv.width = CW * 2; cv.height = CH * 2; const g = cv.getContext('2d'), rnd = rng32(31);
  const fibre = (x, y, n = 30000) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rnd() * 0.09})`; g.fillRect(x + rnd() * CW, y + rnd() * CH, 1 + rnd() * 2.5, 1); } };
  const lobed = (cx, cy, rx, ry, lobes, depth, fill) => { g.beginPath(); for (let i = 0; i <= 256; i++) { const a = i / 256 * TAU, k = 1 + depth * Math.cos(a * lobes); g.lineTo(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k); } g.fillStyle = fill; g.fill(); };
  const flower = (cx, cy, r, c1, c2) => { g.fillStyle = c1; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; g.beginPath(); g.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.8, r * 0.45, a, 0, TAU); g.fill(); } g.fillStyle = c2; g.beginPath(); g.arc(cx, cy, r * 0.5, 0, TAU); g.fill(); };
  g.save(); // 0: a Persian rug: madder field, indigo border with a gold vine, a lobed medallion, corner pieces and scattered flowers
  { const x = 0, y = 0; g.beginPath(); g.rect(x, y, CW, CH); g.clip(); g.fillStyle = '#6e1a1c'; g.fillRect(x, y, CW, CH);
    g.fillStyle = '#1c2848'; g.fillRect(x + 22, y + 22, CW - 44, CH - 44); g.fillStyle = '#7a1e20'; g.fillRect(x + 92, y + 92, CW - 184, CH - 184);
    g.strokeStyle = '#d8b062'; for (const [i, w] of [[22, 4], [34, 2], [90, 4], [80, 2]]) { g.lineWidth = w; g.strokeRect(x + i, y + i, CW - 2 * i, CH - 2 * i); }
    g.strokeStyle = '#d8b062'; g.lineWidth = 3; const P = 2 * (CW + CH - 228); g.beginPath();
    for (let t = 0; t <= P; t += 2) { let px, py, nx, ny; const a = CW - 114, c = CH - 114; if (t < a) { px = 57 + t; py = 57; nx = 0; ny = 1; } else if (t < a + c) { px = 57 + a; py = 57 + t - a; nx = 1; ny = 0; } else if (t < 2 * a + c) { px = 57 + a - (t - a - c); py = 57 + c; nx = 0; ny = 1; } else { px = 57; py = 57 + c - (t - 2 * a - c); nx = 1; ny = 0; }
      const w = Math.sin(t / 22) * 13; g.lineTo(x + px + nx * w, y + py + ny * w); }
    g.stroke(); for (let t = 0; t < 120; t++) { const u = t / 120; const side = Math.floor(u * 4), f = (u * 4) % 1; const px = side === 0 ? 57 + f * (CW - 114) : side === 1 ? CW - 57 : side === 2 ? CW - 57 - f * (CW - 114) : 57, py = side === 0 ? 57 : side === 1 ? 57 + f * (CH - 114) : side === 2 ? CH - 57 : CH - 57 - f * (CH - 114); flower(x + px, y + py, 7, '#e8d8b8', '#a02a2a'); }
    const cx = x + CW / 2, cy = y + CH / 2;
    for (const [r, c, l, d] of [[250, '#d8b062', 12, 0.12], [236, '#1c2848', 12, 0.12], [190, '#e8dcc0', 16, 0.08], [176, '#7a1e20', 16, 0.08], [120, '#1c2848', 8, 0.18], [70, '#d8b062', 8, 0.2], [34, '#7a1e20', 6, 0.25]]) lobed(cx, cy, r * 1.25, r * 0.72, l, d, c);
    for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; flower(cx + Math.cos(a) * 150 * 1.25, cy + Math.sin(a) * 150 * 0.72, 9, '#d8b062', '#1c2848'); }
    for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const qx = x + 92 + sx * (CW - 184), qy = y + 92 + sy * (CH - 184); lobed(qx, qy, 150, 110, 10, 0.12, '#1c2848'); lobed(qx, qy, 110, 80, 10, 0.12, '#e8dcc0'); lobed(qx, qy, 70, 50, 8, 0.15, '#7a1e20'); }
    for (let i = 0; i < 70; i++) { const fx = x + 110 + rnd() * (CW - 220), fy = y + 110 + rnd() * (CH - 220); if (((fx - cx) / 320) ** 2 + ((fy - cy) / 190) ** 2 < 1) continue; flower(fx, fy, 5 + rnd() * 5, rnd() < 0.5 ? '#e8dcc0' : '#d8b062', '#1c2848'); }
    fibre(x, y); }
  g.restore(); g.save(); // 1: modern: warm grey wool with charcoal, ochre and rust strokes
  { const x = CW, y = 0; g.beginPath(); g.rect(x, y, CW, CH); g.clip(); g.fillStyle = '#b8b0a4'; g.fillRect(x, y, CW, CH); g.lineCap = 'round';
    for (let i = 0; i < 38; i++) { g.strokeStyle = ['#2c2a28', '#2c2a28', '#c8902a', '#a84a2a', '#e8e2d6'][i % 5]; g.globalAlpha = 0.85; g.lineWidth = 4 + rnd() * 18; g.beginPath(); const sx = x + rnd() * CW, sy = y + rnd() * CH; g.moveTo(sx, sy);
      g.bezierCurveTo(sx + (rnd() - 0.5) * 500, sy + (rnd() - 0.5) * 300, sx + (rnd() - 0.5) * 500, sy + (rnd() - 0.5) * 300, sx + (rnd() - 0.5) * 600, sy + (rnd() - 0.5) * 360); g.stroke(); }
    g.globalAlpha = 1; g.strokeStyle = '#3a3632'; g.lineWidth = 10; g.strokeRect(x + 5, y + 5, CW - 10, CH - 10); fibre(x, y, 40000); }
  g.restore(); g.save(); // 2: a kilim: woven bands with stepped diamonds and zigzags across the short side
  { const x = 0, y = CH; g.beginPath(); g.rect(x, y, CW, CH); g.clip(); g.fillStyle = '#b8562e'; g.fillRect(x, y, CW, CH); const cols = ['#2a2422', '#e8dcc4', '#d8a032', '#1e3a4a', '#e8dcc4'];
    for (let b = 0; b < 9; b++) { const bx = x + 30 + b * (CW - 60) / 9, bw = (CW - 60) / 9; const c = cols[b % cols.length]; g.fillStyle = c; g.fillRect(bx + bw * 0.42, y, bw * 0.16, CH);
      const st = 14; for (let k = 0; k < CH / 80; k++) { const cy = y + 40 + k * 80; g.fillStyle = cols[(b + k) % cols.length]; for (let s = 0; s < 4; s++) g.fillRect(bx + bw / 2 - (4 - s) * st / 1.4, cy - s * st, (4 - s) * st * 1.43, st * 2 * s + st); }
      g.fillStyle = '#2a2422'; for (let k = 0; k < CH / 24; k++) { const yy = y + k * 24; g.beginPath(); g.moveTo(bx, yy); g.lineTo(bx + 10, yy + 12); g.lineTo(bx, yy + 24); g.fill(); } }
    g.fillStyle = '#2a2422'; g.fillRect(x, y, 26, CH); g.fillRect(x + CW - 26, y, 26, CH); fibre(x, y); }
  g.restore(); g.save(); // 3: a Beni Ourain: cream wool with a hand-drawn dark diamond lattice
  { const x = CW, y = CH; g.beginPath(); g.rect(x, y, CW, CH); g.clip(); g.fillStyle = '#ece4d4'; g.fillRect(x, y, CW, CH); for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '120,100,80' : '255,255,255'},${rnd() * 0.12})`; g.beginPath(); g.arc(x + rnd() * CW, y + rnd() * CH, 1 + rnd() * 3, 0, TAU); g.fill(); }
    g.strokeStyle = '#2e2824'; g.lineWidth = 9; g.lineJoin = 'round'; const n = 6, dx = CW / n;
    for (let k = -1; k <= n; k++) for (const s of [-1, 1]) { g.beginPath(); for (let j = 0; j <= 8; j++) { const t = j / 8; g.lineTo(x + k * dx + dx / 2 + s * (Math.abs(((t * 4) % 2) - 1) - 0.5) * dx + (rnd() - 0.5) * 10, y + t * CH + (rnd() - 0.5) * 8); } g.stroke(); }
    fibre(x, y, 20000); }
  g.restore();
  rugAtlas = new THREE.CanvasTexture(cv); rugAtlas.colorSpace = THREE.SRGBColorSpace; rugAtlas.anisotropy = 8; return rugAtlas;
}
const sgn = (v, e) => Math.sign(v) * Math.abs(v) ** e;
/** A soft block: a superellipsoid with flat sides and a puffed top (ex squares the plan, ey rounds the profile); its bottom sits at y. */
function cushion(b, w, h, d, x, y, z, mat, color, op = {}) {
  const s = op.seg ?? 20, g = weld(new THREE.SphereGeometry(1, b.S(s), b.S(s * 0.6))), ex = op.ex ?? 0.2, ey = op.ey ?? 0.4;
  deform(g, (p) => p.set(sgn(p.x, ex) * w / 2, sgn(p.y, ey) * h / 2 + h / 2, sgn(p.z, ex) * d / 2));
  return b.geo(g, x, y, z, mat, color, op);
}
/** A lathe profile [[r 0..1, y metres]] (outer bottom -> up the outside -> rim -> down the inside -> centre) stretched to L x W and squared by e (1 oval, 0.25 rounded box). */
function tub(b, L, W, prof, e, x, y, z, mat, color, op = {}) {
  const g = weld(new THREE.LatheGeometry(prof.map(([r, yy]) => new THREE.Vector2(Math.max(r, 0.0001), yy)), b.S(op.seg ?? 40)));
  deform(g, (p) => { const r = Math.hypot(p.x, p.z); if (r < 1e-6) return; const c = p.x / r, s = p.z / r; p.x = sgn(c, e) * r * L / 2; p.z = sgn(s, e) * r * W / 2; });
  return b.geo(g, x, y, z, mat, color, op);
}
const SOFA_C = [0xb8b2a8, 0x6a6e72, 0x3a4a5a, 0x5a6a4a, 0xa8784a, 0xd8d0c4, 0x8a3a32, 0x2e3a4e], LEGS = [0x3a2a1e, 0x1c1c1c, 0x8a6a48];
const BOOKC = [0x8a2a22, 0x2e4c6e, 0x3a5a3a, 0xd8ccb0, 0xa07a2a, 0x2a2c2e, 0x6a3a5a, 0xc8b898, 0x4a6a7a, 0xb85a2a, 0xe8e0d0, 0x1e3a2e];
const VASES = [0xf0ece4, 0x2a3a4a, 0xb86a42, 0x6a8a7a, 0x1e1e1e];
function deco(b, x, y, z, k = 0) {   // a few small things on a top: a book stack and a vase
  if (!b.hi) return; let h = y;
  for (let i = 0, n = 1 + b.I(3); i < n; i++) { const t = b.R(0.02, 0.045); b.box(b.R(0.18, 0.26), t, b.R(0.13, 0.19), x, h + t / 2, z, 'card', b.pick(BOOKC), { r: 0.002, ry: b.R(-0.2, 0.2) }); h += t; }
  const vh = b.R(0.12, 0.26), vx = x + (k ? -0.16 : 0.25);
  b.lathe([[0.001, 0], [0.04, 0], [0.06, vh * 0.35], [0.045, vh * 0.8], [0.025, vh], [0.03, vh * 1.02], [0.001, vh * 1.02]], vx, y, z + 0.02, 'ceramic', b.pick(VASES), { seg: 18 });
}
function booksRow(b, x0, x1, y, dMax, zb, hMax) {   // books standing on a shelf from x0 to x1, backs at zb, spines to +z
  if (!b.hi) { b.box(x1 - x0, hMax * 0.8, dMax * 0.9, (x0 + x1) / 2, y + hMax * 0.4, zb + dMax * 0.45, 'card', b.pick(BOOKC), { r: 0 }); return; }
  let x = x0 + b.R(0, 0.05);
  while (x < x1 - 0.03) {
    if (b.rng() < 0.06) { x += b.R(0.08, 0.2); continue; }
    if (b.rng() < 0.05 && x1 - x > 0.3) { let h = y; for (let i = 0; i < 3; i++) { const t = b.R(0.025, 0.04); b.box(b.R(0.2, 0.26), t, Math.min(dMax, 0.17), x + 0.13, h + t / 2, zb + 0.09, 'card', b.pick(BOOKC), { r: 0 }); h += t; } x += 0.3; continue; }
    const w = b.R(0.018, 0.05), h = Math.min(hMax, b.R(0.17, 0.29)), d = Math.min(dMax, b.R(0.14, 0.22)); if (x + w > x1) break;
    b.box(w, h, d, x + w / 2, y + h / 2, zb + d / 2, 'card', b.pick(BOOKC), { r: 0, j: 0.12 }); x += w + 0.0015;
  }
}
function modernSofa(b, seats, ch = 0) {   // ch: depth of a chaise on the +x end (an L sofa)
  const sw = 0.64, arm = 0.17, W = seats * sw + arm * 2, D = 0.95, z0 = -D / 2, L = Math.max(D, ch), col = b.o.color ?? b.pick(SOFA_C), dk = mulHex(col, 0.84), leg = b.o.colors?.legs ?? b.pick(LEGS);
  b.box(W, 0.2, D - 0.04, 0, 0.18, 0.02, 'fabric', dk, { r: 0.04 });
  if (L > D) b.box(sw + arm, 0.2, L - D + 0.04, W / 2 - (sw + arm) / 2, 0.18, z0 + D + (L - D) / 2 - 0.02, 'fabric', dk, { r: 0.04 });
  for (const [x, z] of [[-W / 2 + 0.08, z0 + 0.08], [W / 2 - 0.08, z0 + 0.08], [-W / 2 + 0.08, D / 2 - 0.08], [W / 2 - 0.08, z0 + L - 0.08]].concat(L > D ? [[W / 2 - sw - arm + 0.08, z0 + L - 0.08]] : [])) b.cyl(0.022, 0.015, 0.08, x, 0.04, z, 'wood', leg, { seg: 8 });
  b.box(W, 0.72, 0.18, 0, 0.44, z0 + 0.09, 'fabric', dk, { r: 0.06, seg: 2 });
  b.box(arm, 0.56, D, -W / 2 + arm / 2, 0.36, 0, 'fabric', col, { r: 0.07, seg: 2 }); b.box(arm, 0.56, L, W / 2 - arm / 2, 0.36, z0 + L / 2, 'fabric', col, { r: 0.07, seg: 2 });
  for (let i = 0; i < seats; i++) { const x = -W / 2 + arm + sw * (i + 0.5), dd = (L > D && i === seats - 1 ? L : D) - 0.38;
    cushion(b, sw - 0.012, 0.17, dd, x, 0.27, z0 + 0.36 + dd / 2, 'fabric', col, { ey: 0.28, ex: 0.16 });
    cushion(b, sw - 0.012, 0.2, 0.52, x, 0.71, z0 + 0.38, 'fabric', mulHex(col, 0.97), { ey: 0.4, ex: 0.18, rx: -1.79 }); }
  const pat = patRect(b.o.pattern ?? b.I(16));
  for (const s of seats === 1 ? [0] : [-1, 1]) cushion(b, 0.42, 0.13, 0.42, s * (W / 2 - arm - 0.26), 0.66, z0 + 0.5, 'pattern', 0xffffff, { atlas: pat, ey: 0.5, ex: 0.3, rx: -1.85, ry: -s * 0.25, fine: true });
  return { col: [boxCol(W, 0.8, D, 0, 0.4, 0)].concat(L > D ? [boxCol(sw + arm, 0.64, L - D, W / 2 - (sw + arm) / 2, 0.32, z0 + D + (L - D) / 2)] : []), mass: 35 * seats + 10, seat: 0.44 };
}
function chesterSofa(b, seats) {
  const sw = 0.66, arm = 0.2, W = seats * sw + arm * 2, D = 0.9, z0 = -D / 2, col = b.o.color ?? b.pick([0x5a3020, 0x7a4a2a, 0x2e1e18, 0x2a3a2e, 0x6a1e1e]), wc = 0x3a2416;
  b.box(W - 0.04, 0.3, D - 0.04, 0, 0.27, 0, 'leather', mulHex(col, 0.9), { r: 0.05, seg: 2 });
  for (const s of [-1, 1]) { b.box(arm, 0.52, D, s * (W / 2 - arm / 2), 0.38, 0, 'leather', col, { r: 0.05, seg: 2 }); b.cyl(0.115, 0.115, D + 0.02, s * (W / 2 - arm / 2 + 0.02), 0.64, 0, 'leather', col, { rx: Math.PI / 2, seg: 18 }); }
  b.box(W - 0.1, 0.46, 0.2, 0, 0.6, z0 + 0.1, 'leather', col, { r: 0.05, seg: 2 }); b.cyl(0.11, 0.11, W - 0.08, 0, 0.82, z0 + 0.12, 'leather', col, { rz: Math.PI / 2, seg: 18 });
  if (b.hi) for (let r = 0; r < 2; r++) for (let x = -W / 2 + arm + 0.08 + r * 0.09; x < W / 2 - arm - 0.04; x += 0.18) b.sphere(0.013, x, 0.6 + r * 0.12, z0 + 0.2, 'leather', mulHex(col, 0.55), { seg: 6 });
  for (let i = 0; i < seats; i++) cushion(b, sw - 0.01, 0.13, D - 0.34, -W / 2 + arm + sw * (i + 0.5), 0.41, z0 + 0.21 + (D - 0.34) / 2, 'leather', col, { ey: 0.3, ex: 0.18 });
  for (const [x, z] of [[-W / 2 + 0.07, z0 + 0.07], [W / 2 - 0.07, z0 + 0.07], [-W / 2 + 0.07, D / 2 - 0.07], [W / 2 - 0.07, D / 2 - 0.07]]) b.lathe([[0.001, 0], [0.03, 0], [0.045, 0.05], [0.035, 0.1], [0.045, 0.12], [0.001, 0.12]], x, 0, z, 'wood', wc, { seg: 12 });
  return { col: [boxCol(W, 0.9, D, 0, 0.45, 0)], mass: 45 * seats, seat: 0.54 };
}
function teakSofa(b, seats) {
  const sw = 0.72, W = seats * sw + 0.2, D = 0.86, z0 = -D / 2, wc = b.o.colors?.wood ?? b.pick([0xc8a070, 0xa88050, 0x9a948a]), cc = b.o.color ?? b.pick([0xece6da, 0xd8ccb4, 0xb8b2a8, 0x3a4a5a, 0x5a6a5a]);
  for (const s of [-1, 1]) { const x = s * (W / 2 - 0.05);
    for (const z of [z0 + 0.05, D / 2 - 0.05]) b.box(0.06, 0.6, 0.06, x, 0.3, z, 'wood', wc, { r: 0.01 });
    b.box(0.12, 0.04, D + 0.02, x, 0.62, 0, 'wood', wc, { r: 0.012 }); for (let i = 0; i < 4; i++) b.box(0.03, 0.05, D - 0.1, x, 0.14 + i * 0.12, 0, 'wood', mulHex(wc, 0.95), { r: 0.008 }); }
  b.box(W - 0.1, 0.05, D - 0.06, 0, 0.3, 0, 'wood', wc, { r: 0.01 }); b.box(W - 0.1, 0.08, 0.04, 0, 0.24, D / 2 - 0.05, 'wood', wc, { r: 0.01 });
  b.slats(W - 0.1, 0.42, 5, 0.025, 0.025, MM(TR(0, 0.56, z0 + 0.06), RX(-0.14)), 'wood', wc, { j: 0.08 });
  for (let i = 0; i < seats; i++) { const x = -W / 2 + 0.1 + sw * (i + 0.5);
    cushion(b, sw - 0.02, 0.14, D - 0.3, x, 0.325, z0 + 0.24 + (D - 0.3) / 2, 'fabric', cc, { ey: 0.25, ex: 0.15 });
    cushion(b, sw - 0.04, 0.16, 0.48, x, 0.68, z0 + 0.25, 'fabric', mulHex(cc, 0.97), { ey: 0.4, ex: 0.18, rx: -1.86 }); }
  return { col: [boxCol(W, 0.82, D, 0, 0.41, 0)], mass: 20 * seats, seat: 0.465 };
}
function screen(b, w, h, x, y, z, op = {}) { b.box(w, h, 0.004, x, y, z, 'mirror', 0x0c0e12, { r: 0, ...op }); }
function knob(b, x, y, z, c = 0xc8a050, m = 'brass') { b.sphere(0.014, x, y, z, m, c, { seg: 8, fine: true }); }
const tapGoose = (b, x, y, z, h = 0.3, reach = 0.14, m = 'steel') => { b.cyl(0.022, 0.025, 0.05, x, y + 0.025, z, m, 0xffffff, { seg: 12 }); b.tube([[x, y, z], [x, y + h, z], [x, y + h + 0.05, z + reach * 0.6], [x, y + h - 0.05, z + reach]], 0.011, m, 0xffffff, { seg: 24 }); b.box(0.012, 0.012, 0.07, x + 0.03, y + 0.07, z, m, 0xffffff, { r: 0, rx: 0.4 }); };
const BATH_PROF = [[0.001, 0], [0.8, 0], [0.92, 0.1], [0.99, 0.48], [1.0, 0.57], [0.98, 0.6], [0.93, 0.59], [0.91, 0.5], [0.84, 0.18], [0.72, 0.12], [0.001, 0.12]];
const BOX_BATH_PROF = [[0.001, 0], [0.97, 0], [1.0, 0.03], [1.0, 0.56], [0.99, 0.58], [0.92, 0.58], [0.9, 0.5], [0.86, 0.14], [0.78, 0.1], [0.001, 0.1]];
const VESSEL = [[0.001, 0], [0.55, 0], [0.82, 0.04], [0.97, 0.11], [1.0, 0.14], [0.95, 0.145], [0.91, 0.11], [0.75, 0.05], [0.4, 0.03], [0.001, 0.028]];

Object.assign(BUILD, {
  sofa: { cat: 'interior', n: 4, make(b, v) { return v === 0 ? modernSofa(b, 3) : v === 1 ? chesterSofa(b, 2) : v === 2 ? modernSofa(b, 3, 1.62) : teakSofa(b, 3); } },
  armchair: { cat: 'interior', n: 3, make(b, v) { return v === 0 ? modernSofa(b, 1) : v === 1 ? chesterSofa(b, 1) : teakSofa(b, 1); } },
  coffee_table: { cat: 'interior', n: 3, make(b, v) {
    if (v === 1) { const R = 0.42, bc = 0xc8a050; b.cyl(R, R, 0.03, 0, 0.405, 0, 'marble', b.o.color ?? 0xffffff, { seg: 40 }); b.torus(R * 0.8, 0.008, 0, 0.385, 0, 'brass', bc, { rx: Math.PI / 2, seg: 40 });
      for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; b.rod([Math.cos(a) * R * 0.8, 0.39, Math.sin(a) * R * 0.8], [Math.cos(a) * R * 0.62, 0, Math.sin(a) * R * 0.62], 0.012, 'brass', bc, { seg: 8 }); }
      deco(b, -0.05, 0.42, -0.05, 1); return { col: [cylCol(R, 0.42)], mass: 35, top: 0.42 }; }
    if (v === 2) { const L = 1.1, W = 0.6, H = 0.4, t = 0.025, ic = 0x1e1e20;
      for (const s of [-1, 1]) { const x = s * (L / 2 - t / 2); for (const z of [-1, 1]) b.box(t, H - 0.012, t, x, (H - 0.012) / 2, z * (W / 2 - t / 2), 'iron', ic, { r: 0.003 }); b.box(t, t, W, x, t / 2, 0, 'iron', ic, { r: 0.003 }); b.box(t, t, W, x, H - 0.012 - t / 2, 0, 'iron', ic, { r: 0.003 }); }
      for (const z of [-1, 1]) b.box(L, t, t, 0, H - 0.012 - t / 2, z * (W / 2 - t / 2), 'iron', ic, { r: 0.003 });
      b.box(L - 0.06, 0.02, W - 0.06, 0, 0.12, 0, 'wood', b.o.colors?.wood ?? b.pick(WOODT), { r: 0.005 }); b.box(L + 0.02, 0.012, W + 0.02, 0, H - 0.006, 0, 'glass', 0xd8e8e4, { r: 0 });
      deco(b, 0.15, 0.13, 0); return { col: [boxCol(L, H, W)], mass: 25, top: H }; }
    const wc = b.o.colors?.wood ?? b.pick(WOODT); b.box(1.2, 0.05, 0.62, 0, 0.395, 0, 'wood', wc, { r: 0.012 });
    for (const [x, z] of [[-0.55, -0.26], [0.55, -0.26], [-0.55, 0.26], [0.55, 0.26]]) b.box(0.05, 0.37, 0.05, x, 0.185, z, 'wood', mulHex(wc, 0.92), { r: 0.008 });
    b.box(1.08, 0.025, 0.5, 0, 0.1, 0, 'wood', mulHex(wc, 0.95), { r: 0.006 }); deco(b, -0.22, 0.42, 0.02);
    if (b.hi) { let h = 0.1125; for (let i = 0; i < 3; i++) { const t = b.R(0.006, 0.015); b.box(0.3, t, 0.22, 0.25, h + t / 2, 0, 'card', b.pick(BOOKC), { r: 0, ry: b.R(-0.2, 0.2) }); h += t; } }
    return { col: [boxCol(1.2, 0.42, 0.62)], mass: 30, top: 0.42 };
  } },
  bed: { cat: 'interior', n: 3, make(b, v) {
    const W = [1.6, 0.95, 1.85][v], L = [2.1, 2.0, 2.15][v], z0 = -L / 2, wc = b.o.colors?.wood ?? b.pick([0x8a6a48, 0xc8a070, 0x4a3426, 0xe8e0d0]);
    const linen = b.o.colors?.linen ?? b.pick([0xf4f2ee, 0xece6da, 0xdfe2e6]), duvet = b.o.color ?? b.pick([0xf2f0ea, 0xd8d0c0, 0x8a9aa8, 0x6a7a6a, 0xc8a890, 0x3a4a5a]); let hb = 1.0;
    if (v === 1) { const ic = b.o.colors?.iron ?? 0x2a2c2e; hb = 0.95;
      for (const [z, h] of [[z0 + 0.02, 0.95], [L / 2 - 0.02, 0.65]]) { for (const s of [-1, 1]) { b.cyl(0.022, 0.022, h, s * (W / 2 + 0.02), h / 2, z, 'iron', ic, { seg: 10 }); b.sphere(0.03, s * (W / 2 + 0.02), h, z, 'brass', 0xc8a050, { seg: 10 }); }
        for (const y of [h - 0.04, 0.3]) b.cyl(0.016, 0.016, W + 0.04, 0, y, z, 'iron', ic, { rz: Math.PI / 2, seg: 8 }); for (let i = 1; i < 8; i++) b.cyl(0.008, 0.008, h - 0.34, -W / 2 + i * W / 8, 0.3 + (h - 0.34) / 2, z, 'iron', ic, { seg: 6 }); }
      for (const s of [-1, 1]) b.box(0.035, 0.06, L, s * (W / 2 + 0.02), 0.3, 0, 'iron', ic, { r: 0.004 });
      cushion(b, W, 0.2, L - 0.06, 0, 0.3, 0, 'linen', linen, { ey: 0.18, ex: 0.12 });
    } else {
      const fm = v === 2 ? 'fabric' : 'wood', fc = v === 2 ? (b.o.colors?.fabric ?? b.pick([0x8a8680, 0x5a5e62, 0xb8ae9e, 0x3a4a5a])) : wc;
      b.box(W + 0.08, 0.26, L + 0.04, 0, 0.18, 0, fm, fc, { r: 0.025, seg: 2 }); for (const [x, z] of [[-W / 2, z0 + 0.06], [W / 2, z0 + 0.06], [-W / 2, L / 2 - 0.06], [W / 2, L / 2 - 0.06]]) b.box(0.06, 0.06, 0.06, x, 0.03, z, 'wood', 0x3a2a1e, { r: 0.008 });
      if (v === 0) { hb = 1.0; b.box(W + 0.14, 0.95, 0.06, 0, 0.525, z0 - 0.02, 'wood', wc, { r: 0.015 }); for (let i = 0; i < 6; i++) b.box((W + 0.02) / 6 - 0.02, 0.5, 0.012, -W / 2 + (i + 0.5) * (W + 0.02) / 6 - 0.01, 0.7, z0 + 0.012, 'wood', mulHex(wc, 0.93), { r: 0.004 }); }
      else { hb = 1.25; b.box(W + 0.24, 1.2, 0.06, 0, 0.6, z0 - 0.05, 'fabric', mulHex(fc, 0.85), { r: 0.02 }); const n = 7, cw = (W + 0.24) / n; for (let i = 0; i < n; i++) cushion(b, cw - 0.01, 0.09, 0.95, -(W + 0.24) / 2 + cw * (i + 0.5), 0.78, z0 + 0.06, 'fabric', fc, { rx: -Math.PI / 2, ey: 0.45, ex: 0.3 }); }
      cushion(b, W, 0.22, L - 0.04, 0, 0.31, 0.01, 'linen', linen, { ey: 0.18, ex: 0.12 });
    }
    const top = v === 1 ? 0.5 : 0.53, dl = L - 0.5; cushion(b, W + 0.07, 0.3, dl, 0, top - 0.26, L / 2 + 0.02 - dl / 2, 'linen', duvet, { ey: 0.22, ex: 0.1, seg: 26 });
    cushion(b, W + 0.08, 0.08, 0.26, 0, top + 0.0, L / 2 + 0.02 - dl + 0.12, 'linen', linen, { ey: 0.4, ex: 0.12 });
    const np = W > 1.2 ? 2 : 1, pw = Math.min(0.72, (W - 0.12) / np); for (let i = 0; i < np; i++) cushion(b, pw, 0.17, 0.44, (i - (np - 1) / 2) * (pw + 0.04), top - 0.02, z0 + 0.3, 'linen', linen, { ey: 0.55, ex: 0.3, rx: 0.32 });
    if (v !== 1) { const pat = patRect(b.o.pattern ?? b.I(16)); for (let i = 0; i < np; i++) cushion(b, 0.42, 0.12, 0.42, (i - (np - 1) / 2) * 0.5, top + 0.04, z0 + 0.58, 'pattern', 0xffffff, { atlas: pat, ey: 0.5, ex: 0.3, rx: 1.0, fine: true }); }
    const tc = patRect(b.o.pattern != null ? b.o.pattern + 3 : b.I(16)); b.box(W + 0.12, 0.022, 0.5, 0, top + 0.05, L / 2 - 0.36, 'pattern', 0xffffff, { r: 0.006, atlas: tc });
    for (const s of [-1, 1]) b.box(0.022, 0.24, 0.5, s * (W / 2 + 0.06), top - 0.07, L / 2 - 0.36, 'pattern', 0xffffff, { r: 0.006, atlas: tc });
    return { col: [boxCol(W + 0.1, top + 0.06, L + 0.04, 0, (top + 0.06) / 2, 0), boxCol(W + 0.2, hb, 0.1, 0, hb / 2, z0 - 0.02)], mass: 80 };
  } },
  nightstand: { cat: 'interior', n: 3, make(b, v) {
    if (v === 2) { const mc = b.o.color ?? 0xffffff, bc = 0xc8a050; b.cyl(0.24, 0.24, 0.03, 0, 0.565, 0, 'marble', mc, { seg: 32 }); b.cyl(0.03, 0.03, 0.53, 0, 0.29, 0, 'brass', bc, { seg: 12 }); b.cyl(0.16, 0.18, 0.025, 0, 0.0125, 0, 'brass', bc, { seg: 24 });
      return { col: [cylCol(0.24, 0.58)], mass: 12, top: 0.58 }; }
    const W = 0.5, D = 0.4, H = 0.56, m = v === 1 ? 'paintwood' : 'wood', wc = b.o.color ?? b.pick(v === 1 ? [0xf2efe8, 0xd8d0c4, 0x3a4a5a, 0x8a9a8a] : [0x8a6a48, 0xc8a070, 0x4a3426]), fc = mulHex(wc, 1.05);
    if (v === 0) { b.box(W, H - 0.06, D, 0, 0.06 + (H - 0.06) / 2, 0, m, wc, { r: 0.01 }); for (const [x, z] of [[-0.21, -0.16], [0.21, -0.16], [-0.21, 0.16], [0.21, 0.16]]) b.box(0.04, 0.06, 0.04, x, 0.03, z, m, mulHex(wc, 0.8), { r: 0.005 });
      for (let i = 0; i < 2; i++) { const y = 0.09 + 0.115 + i * 0.235; b.box(W - 0.04, 0.215, 0.02, 0, y, D / 2 + 0.006, m, fc, { r: 0.004 }); knob(b, 0, y, D / 2 + 0.025); }
      deco(b, 0.05, H, 0.02, 1); return { col: [boxCol(W, H, D)], mass: 15, top: H }; }
    for (const [x, z] of [[-0.2, -0.15], [0.2, -0.15], [-0.2, 0.15], [0.2, 0.15]]) b.cyl(0.018, 0.012, 0.36, x * 1.05, 0.18, z * 1.05, 'wood', 0xc8a070, { seg: 8, rz: x * 0.15, rx: -z * 0.15 });
    b.box(W, 0.2, D, 0, H - 0.1, 0, m, wc, { r: 0.012 }); b.box(W - 0.05, 0.14, 0.02, 0, H - 0.1, D / 2 + 0.002, m, fc, { r: 0.005 }); knob(b, 0, H - 0.1, D / 2 + 0.02);
    b.box(W - 0.04, 0.02, D - 0.04, 0, 0.17, 0, m, wc, { r: 0.004 }); if (b.hi) booksRow(b, -0.2, 0.05, 0.18, 0.18, -0.12, 0.16);
    return { col: [boxCol(W, H, D)], mass: 10, top: H };
  } },
  wardrobe: { cat: 'interior', n: 3, make(b, v) {
    const doors = [2, 3, 2][v], W = [1.0, 1.5, 1.2][v], H = [2.0, 2.1, 2.05][v], D = 0.6, z1 = D / 2 - 0.015, m = v === 1 ? 'paintwood' : 'wood';
    const wc = b.o.color ?? (v === 1 ? b.pick([0xf2efe8, 0xd8d4cc, 0x8a9a9a]) : b.pick([0x8a6a48, 0x5a3e2a, 0xc8a070])), hc = v === 1 ? 0xc8c8c8 : 0xc8a050, hm = v === 1 ? 'steel' : 'brass';
    b.box(W - 0.02, 0.08, D - 0.06, 0, 0.04, -0.02, m, mulHex(wc, 0.7), { r: 0.005 }); b.box(W, H - 0.13, D - 0.03, 0, 0.08 + (H - 0.13) / 2, -0.015, m, mulHex(wc, 0.9), { r: 0.006 });
    b.box(W + 0.05, 0.05, D + 0.02, 0, H - 0.025, 0, m, wc, { r: 0.01 }); const dw = (W - 0.02) / doors;
    for (let i = 0; i < doors; i++) { const x = -W / 2 + 0.01 + dw * (i + 0.5), dh = H - 0.22, dy = 0.1 + dh / 2;
      b.box(dw - 0.008, dh, 0.022, x, dy, z1, m, wc, { r: 0.004 });
      if (v === 0) for (const [y0, y1] of [[0.24, H * 0.42], [H * 0.47, H - 0.24]]) { b.box(dw - 0.14, y1 - y0, 0.008, x, (y0 + y1) / 2, z1 + 0.014, m, mulHex(wc, 0.93), { r: 0.003 }); }
      if (v === 2 && i === 0) { b.box(dw - 0.12, dh - 0.3, 0.012, x, dy, z1 + 0.012, m, mulHex(wc, 0.8), { r: 0 }); b.box(dw - 0.15, dh - 0.33, 0.004, x, dy, z1 + 0.02, 'mirror', 0xffffff, { r: 0 }); }
      const hx = x + ((doors === 3 ? i === 2 : i === 1) ? -dw / 2 + 0.06 : dw / 2 - 0.06);
      b.box(0.014, v === 1 ? 0.3 : 0.18, 0.014, hx, H * 0.5, z1 + 0.04, hm, hc, { r: 0 }); for (const s of [-1, 1]) b.cyl(0.005, 0.005, 0.03, hx, H * 0.5 + s * (v === 1 ? 0.13 : 0.07), z1 + 0.025, hm, hc, { rx: Math.PI / 2, seg: 6, fine: true }); }
    return { col: [boxCol(W, H, D)], mass: 50 + W * 40 };
  } },
  bookshelf: { cat: 'interior', n: 3, make(b, v) {
    const wc = b.o.color ?? (v === 1 ? b.pick([0xf2efe8, 0x2a2c2e, 0xd8d0c4]) : b.pick([0x8a6a48, 0xc8a070, 0x5a3e2a])), m = v === 1 ? 'paintwood' : 'wood';
    if (v === 2) { const W = 0.8, H = 1.85, D = 0.42, t = 0.035, n = 5;
      for (const s of [-1, 1]) b.beam([s * (W / 2 - 0.02), 0, D / 2 - 0.02], [s * (W / 2 - 0.02), H, -D / 2 + 0.02], t, 0.05, m, wc);
      for (let i = 0; i < n; i++) { const y = 0.15 + i * (H - 0.3) / (n - 1), f = y / H, zf = lerp(D / 2 - 0.04, -D / 2 + 0.04, f), dd = (D - 0.06) * (1 - f) + 0.12, zc = zf - dd / 2 + 0.01;
        b.box(W - 0.06, 0.022, dd, 0, y, zc, m, wc, { r: 0.005 }); if (i % 2 === 0 || !b.hi) booksRow(b, -W / 2 + 0.05, W / 2 - 0.25, y + 0.011, dd - 0.04, zc - dd / 2 + 0.02, 0.3); else deco(b, -0.12, y + 0.011, zc, 0); }
      return { col: [boxCol(W, H, D)], mass: 25 }; }
    const W = v === 1 ? 1.6 : 0.9, H = v === 1 ? 0.8 : 1.9, D = v === 1 ? 0.4 : 0.32, n = v === 1 ? 2 : 5, t = 0.025;
    for (const s of [-1, 1]) b.box(t, H, D, s * (W / 2 - t / 2), H / 2, 0, m, wc, { r: 0.004 });
    if (v === 1) b.box(t, H - 0.1, D - 0.01, 0, H / 2 + 0.03, 0, m, wc, { r: 0.003 });
    b.box(W, t, D, 0, H - t / 2, 0, m, wc, { r: 0.004 }); b.box(W - 2 * t, 0.07, D - 0.02, 0, 0.035, 0.005, m, mulHex(wc, 0.85), { r: 0.003 }); b.box(W - 0.01, H - 0.01, 0.01, 0, H / 2, -D / 2 + 0.005, m, mulHex(wc, 0.8), { r: 0 });
    const sp = (H - 0.07 - t) / n; for (let i = 0; i < n; i++) { const y = 0.07 + i * sp; if (i > 0) b.box(W - 2 * t, 0.022, D - 0.02, 0, y, 0.005, m, wc, { r: 0.003 });
      const y0 = y + 0.011, hm = sp - 0.05, half = v === 1;
      if (half) { booksRow(b, -W / 2 + t + 0.01, -t, y0, D - 0.06, -D / 2 + 0.02, hm); if (i === 0) booksRow(b, t, W / 2 - t - 0.01, y0, D - 0.06, -D / 2 + 0.02, hm); else deco(b, W / 4 - 0.1, y0, 0, 0); }
      else if (i === 2 && b.hi) { booksRow(b, -W / 2 + t + 0.01, 0.05, y0, D - 0.04, -D / 2 + 0.02, hm); deco(b, 0.22, y0, 0, 1); }
      else booksRow(b, -W / 2 + t + 0.01, W / 2 - t - 0.01, y0, D - 0.04, -D / 2 + 0.02, hm); }
    if (v === 1) deco(b, -0.4, H, 0, 0);
    return { col: [boxCol(W, H, D)], mass: v === 1 ? 35 : 45, top: H };
  } },
  desk: { cat: 'interior', n: 3, make(b, v) {
    const L = [1.4, 1.4, 1.1][v], D = [0.7, 0.7, 0.55][v], H = 0.75, wc = b.o.color ?? b.pick(v === 1 ? [0xf2efe8, 0x2a2c2e] : [0x8a6a48, 0xc8a070, 0x5a3e2a]), m = v === 1 ? 'paintwood' : 'wood';
    b.box(L, 0.035, D, 0, H - 0.0175, 0, m, wc, { r: 0.008 });
    if (v === 0) { b.box(0.44, H - 0.06, D - 0.06, L / 2 - 0.24, (H - 0.035) / 2 - 0.0, 0, m, mulHex(wc, 0.94), { r: 0.006 }); for (let i = 0; i < 3; i++) { const y = 0.13 + i * 0.2; b.box(0.4, 0.18, 0.02, L / 2 - 0.24, y, D / 2 - 0.02, m, wc, { r: 0.004 }); knob(b, L / 2 - 0.24, y, D / 2 - 0.0); }
      for (const z of [-1, 1]) b.box(0.05, H - 0.035, 0.05, -L / 2 + 0.05, (H - 0.035) / 2, z * (D / 2 - 0.05), m, mulHex(wc, 0.92), { r: 0.006 }); b.box(L - 0.5, 0.4, 0.02, -0.2, H - 0.25, -D / 2 + 0.04, m, mulHex(wc, 0.9), { r: 0.003 });
      if (b.hi) { b.box(0.33, 0.016, 0.23, -0.15, H + 0.008, 0.05, 'steel', 0x9a9ca0, { r: 0.004 }); b.box(0.33, 0.22, 0.008, -0.15, H + 0.11, -0.07, 'steel', 0x9a9ca0, { r: 0.003, rx: -0.25 }); screen(b, 0.3, 0.19, -0.15, H + 0.112, -0.064, { rx: -0.25 }); }
      deco(b, 0.4, H, -0.12, 1); }
    else if (v === 1) { const sc = 0x2a2a2c; for (const s of [-1, 1]) { const x = s * (L / 2 - 0.08); b.box(0.04, H - 0.035, 0.04, x, (H - 0.035) / 2, -D / 2 + 0.08, 'steel', sc, { r: 0.004 }); b.box(0.04, H - 0.035, 0.04, x, (H - 0.035) / 2, D / 2 - 0.08, 'steel', sc, { r: 0.004 }); b.box(0.04, 0.04, D - 0.12, x, 0.02, 0, 'steel', sc, { r: 0.004 }); b.box(0.04, 0.04, D - 0.12, x, H - 0.055, 0, 'steel', sc, { r: 0.004 }); }
      b.box(0.24, 0.012, 0.18, 0, H + 0.006, -0.18, 'steel', 0x3a3a3c, { r: 0.004 }); b.box(0.04, 0.22, 0.03, 0, H + 0.12, -0.2, 'steel', 0x3a3a3c, { r: 0.004 }); b.box(0.64, 0.38, 0.025, 0, H + 0.36, -0.18, 'paint', 0x1a1a1c, { r: 0.006 }); screen(b, 0.61, 0.35, 0, H + 0.365, -0.166);
      b.box(0.42, 0.016, 0.13, -0.02, H + 0.008, 0.12, 'plastic', 0xe0e0dc, { r: 0.005 }); b.box(0.06, 0.02, 0.1, 0.3, H + 0.01, 0.13, 'plastic', 0xe0e0dc, { r: 0.01 }); deco(b, -0.5, H, -0.1, 0); }
    else { for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.cyl(0.025, 0.016, H - 0.035, x * (L / 2 - 0.05), (H - 0.035) / 2, z * (D / 2 - 0.05), 'wood', mulHex(wc, 0.92), { seg: 8 });
      b.box(L - 0.08, 0.1, D - 0.08, 0, H - 0.085, 0, m, mulHex(wc, 0.94), { r: 0.004 }); b.box(0.5, 0.075, 0.02, 0, H - 0.085, D / 2 - 0.035, m, wc, { r: 0.004 }); knob(b, 0, H - 0.085, D / 2 - 0.015);
      deco(b, 0.3, H, -0.1, 1); if (b.hi) { b.box(0.21, 0.004, 0.3, -0.15, H + 0.002, 0.05, 'linen', 0xf2ece0, { r: 0, ry: 0.2 }); b.rod([-0.05, H + 0.006, 0.0], [-0.1, H + 0.006, 0.12], 0.004, 'paint', 0x1a1a1a, { seg: 6 }); } }
    return { col: [boxCol(L, H, D)], mass: 35, top: H };
  } },
  office_chair: { cat: 'interior', n: 3, make(b, v) {
    const c = b.o.color ?? [0x1e1e20, 0x3a2418, 0x5a6a7a][v], m = v === 1 ? 'leather' : 'fabric', bm = v === 1 ? 'steel' : 'plastic', bc = v === 1 ? 0xe8e8e8 : 0x222224;
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + 0.3; b.rod([0, 0.1, 0], [Math.cos(a) * 0.3, 0.06, Math.sin(a) * 0.3], 0.02, bm, bc, { seg: 8, r2: 0.013 }); b.sphere(0.028, Math.cos(a) * 0.3, 0.028, Math.sin(a) * 0.3, 'plastic', 0x1a1a1a, { seg: 8 }); }
    b.cyl(0.04, 0.045, 0.14, 0, 0.13, 0, bm, bc, { seg: 12 }); b.cyl(0.022, 0.022, 0.26, 0, 0.3, 0, 'steel', 0xe0e0e0, { seg: 10 }); b.box(0.26, 0.04, 0.26, 0, 0.42, 0, 'plastic', 0x222224, { r: 0.01 });
    cushion(b, 0.5, 0.09, 0.48, 0, 0.43, 0.02, m, c, { ey: 0.3, ex: 0.25 }); const bh = v === 1 ? 0.78 : 0.55;
    b.beam([0, 0.44, -0.12], [0, 0.6, -0.27], 0.06, 0.02, 'plastic', 0x222224); cushion(b, v === 1 ? 0.5 : 0.46, 0.08, bh, 0, 0.58 + bh / 2, -0.2, m, c, { ey: 0.35, ex: 0.3, rx: -1.72 });
    if (v !== 2) for (const s of [-1, 1]) { b.rod([s * 0.27, 0.44, -0.02], [s * 0.27, 0.64, -0.02], 0.014, bm, bc, { seg: 8 }); b.box(0.06, 0.03, 0.26, s * 0.27, 0.655, 0.0, v === 1 ? 'leather' : 'plastic', v === 1 ? c : 0x222224, { r: 0.012 }); }
    return { col: [cylCol(0.32, 0.58 + bh)], mass: 14, body: 'cylinder', seat: 0.52 };
  } },
  kitchen_counter: { cat: 'interior', n: 3, make(b, v) {
    const L = [2.4, 2.4, 1.8][v], isl = v === 2, D = isl ? 0.92 : 0.62, H = 0.9, cd = 0.6, cz = isl ? -D / 2 + cd / 2 : 0, f = isl ? -1 : 1, zf = cz + f * cd / 2;
    const cc = b.o.color ?? b.pick([0xf2efe8, 0x3a4a5a, 0x5a6a5a, 0xd8d0c4, 0x2a2c2e, 0x7a8a7a]), tm = MAT[b.o.material] ? b.o.material : b.pick(['marble', 'marble', 'wood', 'concrete']), tc = b.o.colors?.top ?? (tm === 'wood' ? 0xc8a070 : tm === 'concrete' ? 0xb8b4ac : 0xffffff), hc = 0xc8c8c8;
    b.box(L - 0.02, 0.1, cd - 0.08, 0, 0.05, cz - f * 0.04, 'paint', 0x2a2a2a, { r: 0 }); b.box(L, 0.76, cd - 0.03, 0, 0.48, cz - f * 0.015, 'paintwood', mulHex(cc, 0.85), { r: 0.004 });
    const n = Math.round(L / 0.6), dw = L / n, ov = v === 1 ? Math.floor(n / 2) : -1;
    for (let i = 0; i < n; i++) { const x = -L / 2 + dw * (i + 0.5), z = zf + f * 0.01, ry = isl ? Math.PI : 0;
      if (i === ov) { b.box(dw - 0.006, 0.12, 0.02, x, 0.79, z, 'steel', 0xb8b8b8, { r: 0.003, ry }); for (let k = 0; k < 4; k++) b.cyl(0.018, 0.018, 0.02, x - 0.18 + k * 0.12, 0.79, z + f * 0.015, 'steel', 0x404040, { rx: Math.PI / 2, seg: 10, fine: true });
        b.box(dw - 0.006, 0.56, 0.025, x, 0.43, z, 'paint', 0x1c1c1e, { r: 0.004, ry }); screen(b, dw - 0.12, 0.3, x, 0.42, z + f * 0.014, { ry }); b.rod([x - 0.22, 0.66, z + f * 0.045], [x + 0.22, 0.66, z + f * 0.045], 0.009, 'steel', hc, { seg: 8 }); continue; }
      b.box(dw - 0.006, 0.16, 0.02, x, 0.79, z, 'paintwood', cc, { r: 0.003, ry }); b.box(dw - 0.006, 0.54, 0.02, x, 0.42, z, 'paintwood', cc, { r: 0.003, ry });
      b.box(dw - 0.1, 0.42, 0.006, x, 0.42, z + f * 0.012, 'paintwood', mulHex(cc, 0.95), { r: 0, ry });
      b.rod([x - 0.08, 0.81, z + f * 0.03], [x + 0.08, 0.81, z + f * 0.03], 0.006, 'steel', hc, { seg: 6 }); b.rod([x + (i % 2 ? -1 : 1) * (dw / 2 - 0.06), 0.56, z + f * 0.03], [x + (i % 2 ? -1 : 1) * (dw / 2 - 0.06), 0.66, z + f * 0.03], 0.006, 'steel', hc, { seg: 6 }); }
    const ty = H + 0.0, sx = v === 0 ? 0.35 : 0;
    if (v === 0) { const hw = 0.28, hd = 0.2; b.box(L / 2 + sx - hw + 0.01, 0.04, D + 0.02, (-L / 2 - 0.01 + sx - hw) / 2, ty, 0, tm, tc, { r: 0.004 }); b.box(L / 2 - sx - hw + 0.01, 0.04, D + 0.02, (L / 2 + 0.01 + sx + hw) / 2, ty, 0, tm, tc, { r: 0.004 });
      b.box(2 * hw, 0.04, D / 2 + 0.01 - hd, sx, ty, -(D / 2 + 0.01 + hd) / 2, tm, tc, { r: 0 }); b.box(2 * hw, 0.04, D / 2 + 0.01 - hd, sx, ty, (D / 2 + 0.01 + hd) / 2, tm, tc, { r: 0 });
      tub(b, 2 * hw + 0.02, 2 * hd + 0.02, [[0.001, 0], [0.9, 0], [0.98, 0.03], [1.0, 0.19], [1.04, 0.2], [1.04, 0.21], [0.97, 0.21], [0.95, 0.05], [0.88, 0.012], [0.001, 0.012]], 0.22, sx, ty + 0.02 - 0.205, 0, 'steel', 0xd8d8d8, { seg: 32 });
      tapGoose(b, sx, ty + 0.02, -D / 2 + 0.07, 0.3, 0.2); }
    else { b.box(L + 0.02, 0.04, D + 0.02, 0, ty, 0, tm, tc, { r: 0.004 }); if (isl) for (const s of [-1, 1]) b.box(0.04, H + 0.02, D + 0.02, s * (L / 2 + 0.03), (H + 0.02) / 2, 0, tm, tc, { r: 0.004 }); }
    if (v === 1) { b.box(0.6, 0.006, 0.52, 0, ty + 0.023, 0, 'mirror', 0x101012, { r: 0 }); for (const [x, z, r] of [[-0.15, -0.12, 0.09], [0.15, -0.12, 0.07], [-0.15, 0.13, 0.07], [0.15, 0.13, 0.1]]) b.torus(r, 0.004, x, ty + 0.027, z, 'steel', 0x5a5a5a, { rx: Math.PI / 2, seg: 24, fine: true });
      b.cyl(0.1, 0.1, 0.14, -0.15, ty + 0.096, -0.12, 'steel', 0xe0e0e0, { seg: 20 }); b.box(0.75, 0.08, 0.5, 0, 1.62, -D / 2 + 0.25, 'steel', 0xd8d8d8, { r: 0.01 }); b.geo(new THREE.CylinderGeometry(0.17, 0.4, 0.2, 4, 1, false, Math.PI / 4).scale(1.3, 1, 0.8), 0, 1.76, -D / 2 + 0.2, 'steel', 0xd8d8d8);
      b.box(0.28, 0.72, 0.24, 0, 2.22, -D / 2 + 0.14, 'steel', 0xd8d8d8, { r: 0.005 }); }
    if (!isl) { const uw = v === 1 ? (L - 0.8) / 2 : L, xs = v === 1 ? [-(L / 2 - uw / 2), L / 2 - uw / 2] : [0], ud = 0.34, uz = -D / 2 + ud / 2;
      for (const ux of xs) { b.box(uw, 0.7, ud, ux, 1.85, uz, 'paintwood', mulHex(cc, 0.85), { r: 0.004 }); const un = Math.max(1, Math.round(uw / 0.5)), udw = uw / un;
        for (let i = 0; i < un; i++) { const x = ux - uw / 2 + udw * (i + 0.5); b.box(udw - 0.006, 0.68, 0.02, x, 1.85, uz + ud / 2 + 0.01, 'paintwood', cc, { r: 0.003 }); b.box(udw - 0.1, 0.56, 0.006, x, 1.85, uz + ud / 2 + 0.022, 'paintwood', mulHex(cc, 0.95), { r: 0 }); b.rod([x + (i % 2 ? -1 : 1) * (udw / 2 - 0.06), 1.54, uz + ud / 2 + 0.04], [x + (i % 2 ? -1 : 1) * (udw / 2 - 0.06), 1.64, uz + ud / 2 + 0.04], 0.006, 'steel', hc, { seg: 6 }); } } }
    if (isl && b.hi) { tub(b, 0.32, 0.32, VESSEL, 1, 0.3, ty + 0.02, 0.05, 'ceramic', 0x2a3a4a, { seg: 28 }); for (let i = 0; i < 5; i++) b.sphere(0.04, 0.3 + Math.cos(i * 1.3) * 0.06, ty + 0.07 + (i > 2 ? 0.04 : 0), 0.05 + Math.sin(i * 1.3) * 0.06, 'organic', i % 2 ? 0xe8801a : 0xb82a1a, { seg: 12 }); }
    if (v === 0 && b.hi) deco(b, -0.8, ty + 0.02, -0.12, 0);
    return { col: [boxCol(L, H + 0.02, D, 0, (H + 0.02) / 2, 0)], mass: 150, top: H + 0.02 };
  } },
  fridge: { cat: 'interior', n: 3, make(b, v) {
    if (v === 2) { const c = b.o.color ?? b.pick([0xa8d8c8, 0xf0e6cc, 0xc8302a, 0x9ac0d8]); cushion(b, 0.68, 1.46, 0.66, 0, 0.06, 0, 'paint', c, { ex: 0.12, ey: 0.08, seg: 24 });
      for (const [x, z] of [[-0.28, -0.26], [0.28, -0.26], [-0.28, 0.26], [0.28, 0.26]]) b.cyl(0.025, 0.02, 0.07, x, 0.035, z, 'steel', 0xe0e0e0, { seg: 8 });
      b.box(0.66, 0.008, 0.01, 0, 1.08, 0.335, 'paint', mulHex(c, 0.6), { r: 0 }); b.tube([[0.25, 1.0, 0.33], [0.27, 1.0, 0.37], [0.27, 1.22, 0.37], [0.25, 1.22, 0.33]], 0.012, 'steel', 0xffffff, { seg: 16, tension: 0.2 });
      b.box(0.16, 0.03, 0.005, 0, 1.4, 0.335, 'steel', 0xe0e0e0, { r: 0 }); return { col: [boxCol(0.68, 1.52, 0.66)], mass: 70 }; }
    const W = v === 0 ? 0.9 : 0.6, H = v === 0 ? 1.85 : 1.75, D = 0.68, m = v === 0 ? 'steel' : 'paint', c = v === 0 ? 0xe4e4e4 : (b.o.color ?? 0xf4f4f2);
    b.box(W, H - 0.02, D - 0.05, 0, 0.01 + (H - 0.02) / 2, -0.025, m, mulHex(c, 0.9), { r: 0.015 });
    if (v === 0) { for (const s of [-1, 1]) { b.box(W / 2 - 0.006, H - 0.06, 0.045, s * W / 4, 0.03 + (H - 0.06) / 2, D / 2 - 0.045, m, c, { r: 0.01 }); b.rod([-s * 0.03, 0.75, D / 2 + 0.02], [-s * 0.03, 1.45, D / 2 + 0.02], 0.012, 'steel', 0xffffff, { seg: 10 }); }
      b.box(0.17, 0.3, 0.006, -W / 4, 1.2, D / 2 - 0.02, 'mirror', 0x1a1c1e, { r: 0 }); }
    else { const split = 1.25; b.box(W - 0.01, split - 0.04, 0.045, 0, 0.03 + (split - 0.04) / 2, D / 2 - 0.045, m, c, { r: 0.012 }); b.box(W - 0.01, H - split - 0.03, 0.045, 0, split + (H - split - 0.03) / 2, D / 2 - 0.045, m, c, { r: 0.012 });
      b.box(0.025, 0.3, 0.03, W / 2 - 0.06, split - 0.25, D / 2 - 0.0, 'plastic', 0xb8b8b8, { r: 0.008 }); b.box(0.025, 0.2, 0.03, W / 2 - 0.06, split + 0.15, D / 2 - 0.0, 'plastic', 0xb8b8b8, { r: 0.008 }); }
    return { col: [boxCol(W, H, D)], mass: 90 };
  } },
  tv: { cat: 'interior', n: 3, make(b, v) {
    if (v === 2) { const wc = b.o.colors?.wood ?? 0x6a4a30; b.box(0.8, 0.62, 0.52, 0, 0.47, 0, 'wood', wc, { r: 0.03 }); for (const [x, z] of [[-0.33, -0.2], [0.33, -0.2], [-0.33, 0.2], [0.33, 0.2]]) b.cyl(0.02, 0.014, 0.18, x, 0.09, z, 'wood', wc, { seg: 8, rz: x * 0.3, rx: -z * 0.3 });
      b.box(0.56, 0.44, 0.02, -0.08, 0.5, 0.26, 'paint', 0x1a1a1a, { r: 0.04 }); const g = new THREE.SphereGeometry(0.6, b.S(20), b.S(14), Math.PI / 2 - 0.42, 0.84, Math.PI / 2 - 0.33, 0.66); g.translate(0, 0, -0.6); g.scale(1, 1, 0.35); b.geo(g, -0.08, 0.5, 0.27, 'mirror', 0x3a4440);
      for (let i = 0; i < 2; i++) b.cyl(0.025, 0.025, 0.02, 0.3, 0.6 - i * 0.12, 0.265, 'plastic', 0xd8d0c0, { rx: Math.PI / 2, seg: 12 }); if (b.hi) for (let i = 0; i < 8; i++) b.box(0.1, 0.006, 0.004, 0.3, 0.38 - i * 0.012, 0.262, 'paint', 0x2a2a2a, { r: 0 });
      return { col: [boxCol(0.8, 0.8, 0.52, 0, 0.4, 0)], mass: 40 }; }
    const L = v === 0 ? 1.6 : 1.8, wc = b.o.color ?? (v === 0 ? b.pick([0x8a6a48, 0x5a3e2a, 0xc8a070]) : b.pick([0xf2efe8, 0x2a2c2e])), m = v === 0 ? 'wood' : 'paintwood', ch = 0.42;
    b.box(L, 0.36, 0.44, 0, 0.06 + 0.18, 0, m, wc, { r: 0.008 }); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.cyl(0.02, 0.014, 0.06, x * (L / 2 - 0.06), 0.03, z * 0.16, 'wood', 0x3a2a1e, { seg: 8 });
    const nd = 3, dw = (L - 0.02) / nd; for (let i = 0; i < nd; i++) { const x = -L / 2 + 0.01 + dw * (i + 0.5); if (v === 0 && i === 1) { b.box(dw - 0.01, 0.32, 0.01, x, 0.24, 0.17, m, mulHex(wc, 0.7), { r: 0 }); if (b.hi) booksRow(b, x - dw / 2 + 0.03, x + dw / 2 - 0.03, 0.08, 0.3, -0.18, 0.3); continue; }
      if (v === 0) for (let k = 0; k < 12; k++) b.box((dw - 0.02) / 12 - 0.006, 0.32, 0.012, x - dw / 2 + 0.01 + (k + 0.5) * (dw - 0.02) / 12, 0.24, 0.225, m, mulHex(wc, k % 2 ? 1 : 0.92), { r: 0 });
      else b.box(dw - 0.008, 0.32, 0.02, x, 0.24, 0.22, m, mulHex(wc, 1.04), { r: 0.004 }); }
    const tw = 1.23, th = 0.71, ty = ch + 0.07 + th / 2; b.box(0.34, 0.012, 0.22, 0, ch + 0.006, -0.02, 'steel', 0x2a2a2c, { r: 0.004 }); b.box(0.06, 0.08, 0.03, 0, ch + 0.05, -0.06, 'steel', 0x2a2a2c, { r: 0.004 });
    b.box(tw, th, 0.03, 0, ty, -0.05, 'paint', 0x161618, { r: 0.006 }); screen(b, tw - 0.02, th - 0.02, 0, ty, -0.034);
    if (v === 1) b.box(0.9, 0.065, 0.09, 0, ch + 0.035, 0.12, 'fabric', 0x2a2a2c, { r: 0.02 }); else deco(b, 0.55, ch, 0.05, 1);
    return { col: [boxCol(L, ch, 0.44, 0, ch / 2, 0), boxCol(tw, th + 0.07, 0.22, 0, ch + (th + 0.07) / 2, -0.04)], mass: 45 };
  } },
  rug: { cat: 'interior', n: 4, make(b, v) {
    const [w, d] = [[2.4, 1.7], [2.0, 1.4], [3.0, 2.1], [1.6, 1.12]][v]; b.box(w, 0.012, d, 0, 0.006, 0, 'rug', b.o.color ?? 0xffffff, { r: 0, atlas: rugRect(v), noContact: true });
    if (v === 0 && b.hi) for (const s of [-1, 1]) for (let i = 0; i < 60; i++) { const z = -d / 2 + 0.04 + i * (d - 0.08) / 59; b.box(0.07, 0.003, 0.006, s * (w / 2 + 0.034), 0.002, z, 'linen', 0xece2cc, { r: 0, noContact: true, ry: (Math.sin(i * 7.1) * 0.12) }); }
    return { col: [], mass: 8, contact: false };
  } },
  floor_lamp: { cat: 'interior', n: 3, interactive: 'toggle', make(b, v) {
    const lc = 0xffd2a0, sc = b.o.color;
    const inner = (g, x, y, z) => b.add(flip(place(g, x, y, z)), 'glow', 0xfff0d8, {});
    if (v === 0) { b.cyl(0.16, 0.17, 0.05, 0, 0.025, 0, 'marble', 0xffffff, { seg: 28 }); b.tube([[0, 0.05, 0], [0, 1.2, 0], [0.1, 1.78, 0], [0.55, 2.06, 0], [1.05, 1.92, 0], [1.3, 1.66, 0]], 0.012, 'steel', 0xe8e8e8, { seg: 48 });
      b.sphere(0.22, 1.32, 1.5, 0, 'paint', sc ?? 0x1c1c1c, { tl: Math.PI / 2, seg: 24 }); inner(new THREE.SphereGeometry(0.215, b.S(24), b.S(12), 0, TAU, 0, Math.PI / 2), 1.32, 1.5, 0); b.sphere(0.05, 1.32, 1.47, 0, 'glow', 0xfff4e0, { seg: 10 });
      return { col: [cylCol(0.17, 0.1), cylCol(0.02, 2.0)], mass: 25, lights: [{ p: [1.32, 1.4, 0], color: lc, intensity: 4, distance: 7 }] }; }
    if (v === 1) { const wc = b.o.colors?.wood ?? 0x8a6a48; for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + 0.5; b.rod([Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32], [Math.cos(a) * 0.03, 1.15, Math.sin(a) * 0.03], 0.016, 'wood', wc, { seg: 8 }); }
      b.cyl(0.012, 0.012, 0.3, 0, 1.3, 0, 'brass', 0xc8a050, { seg: 8 }); b.cyl(0.24, 0.26, 0.32, 0, 1.5, 0, 'glow', sc ?? 0xf0e4cc, { open: true, seg: 36 }); inner(new THREE.CylinderGeometry(0.235, 0.255, 0.32, b.S(36), 1, true), 0, 1.5, 0);
      return { col: [cylCol(0.3, 1.66)], mass: 6, lights: [{ p: [0, 1.48, 0], color: lc, intensity: 3.5, distance: 7 }] }; }
    const bc = 0xc8a050; b.cyl(0.15, 0.16, 0.03, 0, 0.015, 0, 'brass', bc, { seg: 28 }); b.cyl(0.012, 0.012, 1.7, 0, 0.88, 0, 'brass', bc, { seg: 10 }); b.cyl(0.26, 0.05, 0.13, 0, 1.79, 0, 'glow', sc ?? 0xf6ead4, { open: true, seg: 36 }); inner(new THREE.CylinderGeometry(0.255, 0.048, 0.13, b.S(36), 1, true), 0, 1.79, 0);
    return { col: [cylCol(0.16, 1.86)], mass: 8, lights: [{ p: [0, 1.95, 0], color: lc, intensity: 3.5, distance: 8 }] };
  } },
  table_lamp: { cat: 'interior', n: 3, interactive: 'toggle', make(b, v) {
    const lc = 0xffd2a0, inner = (g, x, y, z) => b.add(flip(place(g, x, y, z)), 'glow', 0xfff0d8, {});
    if (v === 1) { const bc = 0xc8a050; b.box(0.22, 0.03, 0.14, 0, 0.015, 0, 'brass', bc, { r: 0.01 }); b.cyl(0.01, 0.01, 0.3, 0, 0.18, -0.03, 'brass', bc, { seg: 8 }); const g = new THREE.CylinderGeometry(0.1, 0.1, 0.32, b.S(24), 1, true, -Math.PI / 2, Math.PI); g.rotateZ(Math.PI / 2); g.scale(1, 0.75, 1); b.geo(g, 0, 0.36, 0.02, 'glow', b.o.color ?? 0x2a7a4a, {}); inner(g.clone().scale(0.97, 0.97, 0.97), 0, 0.36, 0.02);
      return { col: [boxCol(0.32, 0.45, 0.2)], mass: 3, lights: [{ p: [0, 0.3, 0.02], color: lc, intensity: 1.4, distance: 4 }] }; }
    if (v === 2) { const c = b.o.color ?? b.pick([0x1a1a1a, 0xe8e4dc, 0x2e5a7a]); b.cyl(0.08, 0.09, 0.03, 0, 0.015, 0, 'paint', c, { seg: 20 }); b.rod([0, 0.03, 0], [0.05, 0.3, 0], 0.008, 'steel', 0xdddddd, { seg: 6 }); b.rod([0.05, 0.3, 0], [0.22, 0.42, 0], 0.008, 'steel', 0xdddddd, { seg: 6 });
      b.cyl(0.03, 0.08, 0.13, 0.25, 0.37, 0, 'paint', c, { open: true, seg: 20, rz: 0.6 }); inner(new THREE.CylinderGeometry(0.028, 0.077, 0.13, b.S(20), 1, true).rotateZ(0.6), 0.25, 0.37, 0);
      return { col: [boxCol(0.3, 0.45, 0.18, 0.1, 0.225, 0)], mass: 2, lights: [{ p: [0.28, 0.3, 0], color: lc, intensity: 1.2, distance: 3.5 }] }; }
    const c = b.o.color ?? b.pick(VASES); b.lathe([[0.001, 0], [0.06, 0], [0.09, 0.08], [0.095, 0.17], [0.05, 0.26], [0.02, 0.28], [0.001, 0.28]], 0, 0, 0, 'ceramic', c, { seg: 24 }); b.cyl(0.008, 0.008, 0.12, 0, 0.34, 0, 'brass', 0xc8a050, { seg: 6 });
    b.cyl(0.14, 0.18, 0.22, 0, 0.48, 0, 'glow', 0xf2e8d4, { open: true, seg: 32 }); inner(new THREE.CylinderGeometry(0.137, 0.177, 0.22, b.S(32), 1, true), 0, 0.48, 0);
    return { col: [cylCol(0.18, 0.6)], mass: 4, lights: [{ p: [0, 0.44, 0], color: lc, intensity: 1.6, distance: 4.5 }] };
  } },
  bathtub: { cat: 'interior', n: 3, make(b, v) {
    const L = [1.65, 1.7, 1.72][v], W = [0.78, 0.76, 0.82][v], y0 = v === 0 ? 0.16 : 0.0, c = b.o.color ?? 0xffffff;
    tub(b, L, W, v === 1 ? BOX_BATH_PROF : BATH_PROF, [0.8, 0.26, 1][v], 0, y0, 0, 'ceramic', c, { seg: 48 });
    if (v === 0) { const fc = 0xc8a050; for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = sx * L * 0.34, z = sz * W * 0.3; b.lathe([[0.001, 0], [0.045, 0], [0.03, 0.04], [0.02, 0.12], [0.04, 0.18], [0.001, 0.18]], x, 0, z, 'brass', fc, { seg: 12 }); b.sphere(0.03, x + sx * 0.02, 0.025, z + sz * 0.02, 'brass', fc, { seg: 8 }); }
      for (const s of [-1, 1]) { b.cyl(0.012, 0.012, 0.12, -L / 2 + 0.06, 0.82, s * 0.07, 'brass', fc, { seg: 8 }); b.cyl(0.025, 0.025, 0.02, -L / 2 + 0.06, 0.89, s * 0.07, 'ceramic', 0xffffff, { seg: 10 }); }
      b.tube([[-L / 2 + 0.06, 0.82, 0], [-L / 2 + 0.06, 0.92, 0], [-L / 2 + 0.16, 0.9, 0]], 0.014, 'brass', fc, { seg: 12 }); }
    else if (v === 1) { b.box(L + 0.04, 0.05, W + 0.04, 0, 0.025, 0, 'concrete', 0xd8d4cc, { r: 0.01 }); tapGoose(b, 0, 0.58, -W / 2 + 0.035, 0.12, 0.12); }
    else { b.tube([[L / 2 + 0.14, 0, -0.0], [L / 2 + 0.14, 0.95, 0], [L / 2 + 0.1, 1.02, 0], [L / 2 - 0.06, 0.95, 0]], 0.016, 'steel', 0xffffff, { seg: 24 }); b.cyl(0.05, 0.05, 0.02, L / 2 + 0.14, 0.01, 0, 'steel', 0xffffff, { seg: 14 }); }
    if (b.hi) { const tc = b.pick([0xf2f0ea, 0x8a9aa8, 0xc8a890]); b.box(0.05, 0.3, 0.35, L / 2 - 0.02, y0 + 0.45, 0.0, 'linen', tc, { r: 0.02, rz: -0.05 }); }
    return { col: [boxCol(L, y0 + 0.6, W, 0, (y0 + 0.6) / 2, 0)], mass: v === 0 ? 150 : 60 };
  } },
  toilet: { cat: 'interior', n: 3, make(b, v) {
    const c = b.o.color ?? 0xffffff, by = v === 1 ? 0.18 : 0, sm = v === 2 ? 'wood' : 'plastic', scol = v === 2 ? 0x5a3a22 : 0xffffff;
    if (v !== 1) tub(b, 0.26, 0.36, [[0.001, 0], [1, 0], [0.82, 0.1], [0.76, 0.2], [0.001, 0.2]], 1, 0, 0, 0.02, 'ceramic', c, { seg: 28 });
    tub(b, 0.36, 0.48, [[0.001, 0], [0.55, 0], [0.7, 0.06], [0.9, 0.14], [1.0, 0.2], [1.0, 0.215], [0.84, 0.215], [0.72, 0.15], [0.45, 0.07], [0.001, 0.06]], 0.9, 0, by + 0.19, 0.05, 'ceramic', c, { seg: 36 });
    b.torus(0.15, 0.022, 0, by + 0.42, 0.05, sm, scol, { rx: Math.PI / 2, sy: 1.3, seg: 32 }); b.cyl(0.17, 0.17, 0.018, 0, by + 0.6, -0.15, sm, scol, { rx: -1.42, sz: 1.3, seg: 28 });
    if (v === 0) { b.box(0.38, 0.38, 0.17, 0, 0.6, -0.2, 'ceramic', c, { r: 0.03 }); b.box(0.4, 0.03, 0.19, 0, 0.805, -0.2, 'ceramic', c, { r: 0.012 }); b.cyl(0.025, 0.025, 0.01, 0, 0.823, -0.2, 'steel', 0xffffff, { seg: 14 }); b.box(0.2, 0.2, 0.12, 0, 0.36, -0.2, 'ceramic', c, { r: 0.02 }); }
    else if (v === 1) { b.box(0.52, 1.1, 0.14, 0, 0.55, -0.29, 'concrete', 0xd8d4cc, { r: 0.01 }); b.box(0.22, 0.15, 0.012, 0, 0.98, -0.214, 'steel', 0xe0e0e0, { r: 0.004 }); b.box(0.24, 0.18, 0.1, 0, by + 0.22, -0.2, 'ceramic', c, { r: 0.03 }); }
    else { const pc = 0xc8a050; b.box(0.46, 0.26, 0.2, 0, 1.95, -0.3, 'paint', b.o.colors?.paint ?? 0x2a3a2e, { r: 0.02 }); for (const s of [-1, 1]) b.beam([s * 0.18, 1.82, -0.38], [s * 0.18, 1.82, -0.24], 0.03, 0.05, 'iron', 0x2a2a2a);
      b.tube([[0.12, 1.82, -0.3], [0.12, 0.7, -0.33], [0.05, 0.42, -0.25], [0, 0.3, -0.15]], 0.02, 'brass', pc, { seg: 24 }); b.rod([-0.16, 1.84, -0.22], [-0.16, 1.3, -0.2], 0.004, 'brass', pc, { seg: 4 }); b.cyl(0.015, 0.012, 0.08, -0.16, 1.26, -0.2, 'wood', 0x5a3a22, { seg: 8 }); b.box(0.2, 0.18, 0.1, 0, 0.3, -0.2, 'ceramic', c, { r: 0.02 }); }
    return { col: [boxCol(0.42, 0.82, 0.66, 0, 0.41, -0.05)], mass: 35 };
  } },
  sink: { cat: 'interior', n: 3, make(b, v) {
    const c = 0xffffff, wc = b.o.color ?? b.pick(v === 2 ? [0xf2efe8, 0x3a4a5a, 0x5a6a5a] : [0x8a6a48, 0x5a3e2a, 0xc8a070]), m = v === 2 ? 'paintwood' : 'wood';
    const mirror = (w, h, y, z, frame) => { b.box(w + 0.05, h + 0.05, 0.02, 0, y, z, frame ? 'brass' : m, frame ? 0xc8a050 : wc, { r: 0.008 }); b.box(w, h, 0.004, 0, y, z + 0.012, 'mirror', 0xffffff, { r: 0 }); };
    if (v === 1) { b.lathe([[0.001, 0], [0.14, 0], [0.1, 0.05], [0.075, 0.4], [0.13, 0.68], [0.001, 0.68]], 0, 0, -0.1, 'ceramic', c, { seg: 24 }); tub(b, 0.56, 0.42, [[0.001, 0], [0.5, 0], [0.85, 0.06], [1.0, 0.15], [1.0, 0.17], [0.88, 0.17], [0.8, 0.1], [0.45, 0.04], [0.001, 0.035]], 0.6, 0, 0.68, -0.02, 'ceramic', c, { seg: 32 });
      tapGoose(b, 0, 0.85, -0.18, 0.16, 0.1); b.cyl(0.3, 0.3, 0.015, 0, 1.5, -0.23, 'mirror', 0xffffff, { rx: Math.PI / 2, seg: 36 }); b.torus(0.305, 0.012, 0, 1.5, -0.225, 'brass', 0xc8a050, { seg: 40 });
      return { col: [boxCol(0.56, 0.85, 0.45, 0, 0.425, -0.02)], mass: 30 }; }
    const W = v === 2 ? 1.4 : 0.8, D = 0.5, z0 = -D / 2; b.box(W, 0.48, D - 0.02, 0, 0.6, -0.01, m, mulHex(wc, 0.92), { r: 0.006 });
    const nd = v === 2 ? 4 : 2, dw = W / nd; for (let i = 0; i < nd; i++) { const x = -W / 2 + dw * (i + 0.5); b.box(dw - 0.008, 0.44, 0.02, x, 0.6, D / 2 - 0.01, m, wc, { r: 0.004 }); b.box(0.12, 0.012, 0.014, x, 0.79, D / 2 + 0.008, 'steel', 0xd0d0d0, { r: 0 }); }
    b.box(W + 0.02, 0.03, D + 0.01, 0, 0.855, 0, 'marble', 0xffffff, { r: 0.004 });
    const xs = v === 2 ? [-0.36, 0.36] : [0]; for (const x of xs) { tub(b, 0.42, 0.34, VESSEL, 0.55, x, 0.87, 0.03, 'ceramic', c, { seg: 32 }); tapGoose(b, x, 0.87, z0 + 0.06, 0.24, 0.12); }
    mirror(W - 0.12, 0.8, 1.55, z0 + 0.01, v === 0); if (b.hi) b.box(0.05, 0.3, 0.14, W / 2 + 0.04, 0.6, D / 2 - 0.04, 'linen', b.pick([0xf2f0ea, 0x8a9aa8]), { r: 0.015 });
    return { col: [boxCol(W, 0.95, D)], mass: 40 };
  } },
});

function variantOf(name, o, rnd) { const n = BUILD[name].n; if (o.variant != null && !Array.isArray(o.variant)) return ((o.variant | 0) % n + n) % n; if (Array.isArray(o.variant)) return ((o.variant[Math.floor(rnd() * o.variant.length)] | 0) % n + n) % n; return Math.floor(rnd() * n); }
function proto(name, v, seed, detail, o = {}) {
  const key = `${name}|${v}|${seed}|${detail}|${o.color ?? ''}|${o.colors ? JSON.stringify(o.colors) : ''}|${o.pattern ?? ''}|${o.text ?? ''}|${o.material ?? ''}|${o.width ?? ''}`;
  if (PROTOS.has(key)) return PROTOS.get(key);
  const rng = rng32(hashStr(name) ^ Math.imul(seed | 0, 7919) ^ Math.imul(v + 1, 104729));
  const { b, parts, pivots } = maker(rng, detail, o);
  const meta = BUILD[name].make(b, v) || {};
  if (meta.lift) { for (const p of parts) if (!p.pv) p.g.translate(0, meta.lift, 0); for (const k in pivots) pivots[k][1] += meta.lift; if (meta.col) meta.col = meta.col.map((h) => ({ ...h, position: [h.position[0], h.position[1] + meta.lift, h.position[2]] })); if (meta.lights) meta.lights.forEach((L) => { L.p = [L.p[0], L.p[1] + meta.lift, L.p[2]]; }); }
  if (o.colors) for (const p of parts) if (o.colors[p.mat] != null) p.color = o.colors[p.mat];
  const box = new THREE.Box3(), tb = new THREE.Box3();
  for (const p of parts) { p.g.computeBoundingBox(); tb.copy(p.g.boundingBox); if (p.pv) tb.translate(_v.set(...pivots[p.pv])); box.union(tb); }
  const size = box.getSize(new THREE.Vector3());
  const contact = meta.contact === false ? 0 : Math.min(0.16, size.y * 0.22);
  const groups = new Map();
  for (const p of parts) { const k = p.pv + '|' + p.mat; if (!groups.has(k)) groups.set(k, { pv: p.pv, mat: p.mat, parts: [] }); groups.get(k).parts.push(p); }
  const meshes = [...groups.values()].map((gr) => ({ pv: gr.pv, mat: gr.mat, geo: mergeParts(gr.parts, { contact: gr.pv ? 0 : contact, base: box.min.y }) }));
  let flat = null;
  if (detail < 0.6) {   // the far model: everything in one geometry, colours times each material's albedo (one draw call)
    const fp = parts.filter((p) => !['flame', 'stream', 'water', 'glass', 'net'].includes(p.mat)).map((p) => { const tint = new THREE.Color(FAR_ALBEDO[p.mat] ?? (MAT[p.mat] ? MAT[p.mat][2] : 0xffffff)); if (p.pv) p.g.translate(...pivots[p.pv]); return { ...p, tint }; });
    flat = mergeParts(fp, { contact, base: box.min.y });
  }
  for (const p of parts) p.g.dispose();
  const P = { name, v, meta, meshes, flat, pivots, box, size, seed };
  PROTOS.set(key, P); return P;
}
const isTransparent = (k) => k === 'glass' || k === 'flame' || k === 'stream' || k === 'water';

/** Every prop name, or those of one category. */
export function propNames(category) { return Object.keys(BUILD).filter((k) => !category || BUILD[k].cat === category); }
export const PROP_CATEGORIES = new Proxy({}, { get: (t, k) => propNames(k), ownKeys: () => [...new Set(Object.values(BUILD).map((r) => r.cat))], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
/** What a prop is: category, variant count, size of variant 0 (metres), interactive kind, whether it animates. */
export function propInfo(name) {
  name = resolveName(name, 'propInfo'); const R = name && BUILD[name]; if (!R) return null; const P = proto(name, 0, 1, 0.3, {});
  return { name, category: R.cat, variants: R.n, size: P.size.toArray().map((x) => +x.toFixed(2)), interactive: R.interactive || (P.meta.lights ? 'toggle' : null), dynamic: !!(P.meta.spin || P.meta.fire || P.meta.float || P.meta.water || P.meta.open || P.meta.dynamic) };
}
/** Forget cached prop geometry (after building a world, or to free memory). */
export function clearPropCache() { PROTOS.forEach((P) => { P.meshes.forEach((m) => m.geo.dispose()); P.flat?.dispose(); }); PROTOS.clear(); }

let particlesMod = null, particlesLoading = null;
function loadParticles() { if (particlesMod || particlesLoading) return particlesLoading; particlesLoading = import('./particles.js').then((m) => (particlesMod = m)).catch(() => null); return particlesLoading; }

// ---------------------------------------------------------------- one prop
export function createProp(name, o = {}) {
  name = resolveName(name) || 'crate'; const R = BUILD[name];
  const ctx = context(o); if (o.night != null && !o.sky) ctx.nightFixed = o.night;
  const seed = o.seed ?? 1, v = variantOf(name, o, rng32(seed * 31 + hashStr(name)));
  const P = proto(name, v, seed, o.detail ?? 1, o), meta = P.meta;
  const object = new THREE.Group(); object.name = 'prop:' + name; object.userData.prop = name;
  const piv = {};
  for (const [pv, p] of Object.entries(P.pivots)) { const g = new THREE.Group(); g.position.set(...p); g.name = pv; object.add(g); piv[pv] = g; }
  const shadows = o.shadows !== false;
  for (const m of P.meshes) { const mesh = new THREE.Mesh(m.geo, material(ctx, m.mat, o)); mesh.castShadow = shadows && !isTransparent(m.mat); mesh.receiveShadow = !isTransparent(m.mat); if (isTransparent(m.mat)) mesh.renderOrder = 2; (m.pv ? piv[m.pv] : object).add(mesh); }
  const scale = o.scale ?? 1; object.scale.setScalar(scale);
  const lights = [];
  if (o.lights !== false && meta.lights) for (const L of meta.lights) { const pl = new THREE.PointLight(L.color ?? 0xffc880, 0, (L.distance ?? 8), 2); pl.position.set(...L.p); pl.userData.spec = L; object.add(pl); lights.push(pl); }
  let fx = [];
  if (o.fire !== false && meta.fire && typeof document !== 'undefined') loadParticles().then((m) => { if (!m || disposed) return; const F = meta.fire;
    fx.push(m.createParticles({ scene: object, preset: 'fire', position: F.p, scale: F.scale ?? 0.5, rate: F.rate ?? 1 }));
    if (F.smoke !== false) fx.push(m.createParticles({ scene: object, preset: 'smoke', position: [F.p[0], F.p[1] + (F.scale ?? 0.5) * 1.6, F.p[2]], scale: (F.scale ?? 0.5) * 0.8, rate: 0.5 }));
    if (F.embers !== false) fx.push(m.createParticles({ scene: object, preset: 'embers', position: F.p, scale: (F.scale ?? 0.5) * 0.8, rate: 0.6 })); });
  let disposed = false, lit = null, openT = 0, openGoal = 0, t = 0;
  const box = P.box, size = P.size.clone().multiplyScalar(scale), center = box.getCenter(new THREE.Vector3());
  const applyOpen = () => { if (!meta.open) return; const p = piv[meta.open.pv]; if (p) p.rotation[meta.open.axis] = meta.open.angle * (openT * openT * (3 - 2 * openT)); };
  const api = {
    object, name, variant: v, category: R.cat, meta, size,
    colliders: meta.col || [boxCol(P.size.x, P.size.y, P.size.z, center.x, center.y, center.z)],
    mass: Math.round((meta.mass ?? P.size.x * P.size.y * P.size.z * 200) * scale ** 3 * 10) / 10,
    body: { shape: meta.body || 'box', size: P.size.toArray(), center: center.toArray() },
    interactive: R.interactive || (meta.lights && !meta.fire ? 'toggle' : null), lights,
    get isOpen() { return openGoal > 0.5; },
    open(instant) { openGoal = 1; if (instant === true) { openT = 1; applyOpen(); } },
    close(instant) { openGoal = 0; if (instant === true) { openT = 0; applyOpen(); } },
    toggle() { if (meta.open) { openGoal > 0.5 ? api.close() : api.open(); } else api.setLit(!(lit ?? ctx.night.value > 0.5)); return api; },
    setLit(on) { lit = on == null ? null : !!on; return api; },
    addToPhysics(physics, po = {}) {
      const s = P.size, shape = api.body.shape, geo = shape === 'cylinder' ? new THREE.CylinderGeometry(Math.max(s.x, s.z) / 2, Math.max(s.x, s.z) / 2, s.y, 12) : shape === 'sphere' ? new THREE.SphereGeometry(Math.max(s.x, s.y, s.z) / 2, 12, 8) : new THREE.BoxGeometry(s.x, s.y, s.z);
      const proxy = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false })); proxy.name = 'prop-body:' + name;
      object.updateWorldMatrix(true, false); proxy.position.copy(center).applyMatrix4(object.matrixWorld); object.getWorldQuaternion(proxy.quaternion); proxy.scale.setScalar(scale);
      (object.parent || o.scene).add(proxy); proxy.updateWorldMatrix(true, false);
      const vol = geo.type === 'BoxGeometry' ? s.x * s.y * s.z : shape === 'sphere' ? 4.19 * (Math.max(s.x, s.y, s.z) / 2) ** 3 : Math.PI * (Math.max(s.x, s.z) / 2) ** 2 * s.y;
      const entry = physics.add(proxy, { type: po.type || 'dynamic', shape: 'auto', density: api.mass / Math.max(vol * scale ** 3, 1e-4), friction: po.friction ?? 0.6, restitution: po.restitution ?? 0.05 });
      proxy.attach(object); api.physicsEntry = entry; return entry;
    },
    update(dt = 1 / 60, camera) {
      tick(ctx, dt, o); t += dt;
      const on = lit ?? (ctx.night.value > 0.02); const nk = lit == null ? ctx.night.value : lit ? 1 : 0;
      for (const pl of lights) { const L = pl.userData.spec; const f = L.flicker ? 0.75 + 0.25 * (Math.sin(t * 11.3) * 0.5 + Math.sin(t * 17.1 + 1.3) * 0.3 + Math.sin(t * 5.3) * 0.2) : 1; pl.intensity = (L.always ? 1 : nk) * (L.intensity ?? 4) * f * scale * scale; pl.visible = on || L.always; }
      if (meta.open && Math.abs(openT - openGoal) > 1e-3) { openT += Math.sign(openGoal - openT) * Math.min(Math.abs(openGoal - openT), dt * 1.6); applyOpen(); }
      if (meta.spin) for (const s of meta.spin) if (piv[s.pv]) piv[s.pv].rotation[s.axis] += s.speed * dt;
      if (meta.float && o.ocean) { const x = object.position.x, z = object.position.z; object.position.y = o.ocean.heightAt(x, z) - (meta.float.draft ?? 0) * scale;
        const n = o.ocean.normalAt(x, z); _q.setFromUnitVectors(UP, _v.set(n.x * 0.6, 1, n.z * 0.6).normalize()); const yaw = object.userData.yaw ?? (object.userData.yaw = object.rotation.y); _q.multiply(_q2.setFromAxisAngle(UP, yaw)); object.quaternion.slerp(_q, Math.min(1, dt * 4)); }
      for (const f of fx) f.update(dt, camera);
    },
    dispose() { disposed = true; object.removeFromParent(); for (const f of fx) f.dispose(); lights.forEach((l) => l.dispose()); },
  };
  if (o.open) api.open(true);
  return api;
}
const _q2 = new THREE.Quaternion();

// ---------------------------------------------------------------- many props: instanced by type, two levels of detail, a light pool
function areaPoint(area, rnd) {
  if (area == null) area = 40;
  if (typeof area === 'number') return [(rnd() - 0.5) * area, (rnd() - 0.5) * area];
  if (area.radius != null) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * area.radius; return [(area.x ?? 0) + Math.cos(a) * r, (area.z ?? 0) + Math.sin(a) * r]; }
  return [lerp(area.minX, area.maxX, rnd()), lerp(area.minZ, area.maxZ, rnd())];
}
function hintToWorld(h, m, yaw, s) {
  const p = h.position || [0, 0, 0]; _v.set(p[0], p[1], p[2]).applyMatrix4(m);
  const o = { type: h.type, position: [_v.x, _v.y, _v.z], rotation: (h.rotation || 0) + yaw };
  if (h.size) o.size = h.size.map((x) => x * s); if (h.radius != null) o.radius = h.radius * s; if (h.height != null) o.height = h.height * s; return o;
}
// one quality knob for every scatter (settings.js createQuality steps it): the near-model and view distances shrink when the frame rate is low
const LOD = { k: 1, knob: null, users: 0, sets: new Set() };
function lodKnob(on, mark) { if (on) { LOD.sets.add(mark); if (!LOD.knob) LOD.knob = registerKnob({ name: 'props', order: 22, levels: [1, 0.75, 0.55, 0.4], apply: (v) => { LOD.k = v; LOD.sets.forEach((f) => f()); } }); }
  else { LOD.sets.delete(mark); if (!LOD.sets.size && LOD.knob) { LOD.knob.off(); LOD.knob = null; LOD.k = 1; } } }
export function createProps(o = {}) {
  const ctx = context(o); if (o.night != null && !o.sky) ctx.nightFixed = o.night;
  const heightAt = o.heightAt || (() => 0), rnd = rng32(o.seed ?? 1);
  const viewDistance = o.viewDistance ?? 260, lodDistance = o.lodDistance ?? 40, shadows = o.shadows !== false, maxLights = o.maxLights ?? 8;
  const group = new THREE.Group(); group.name = 'lens-props'; if (o.scene) o.scene.add(group); else if (!o.quiet) warnOnce('props-scene', 'lens props createProps: no scene was given, so nothing is shown. Pass { scene } or add props.object to your scene.');
  const types = new Map(), dynamic = [], colliders = [], instances = [], spots = [], grid = new Map(), cgrid = new Map();
  const pool = []; for (let i = 0; i < maxLights; i++) { const l = new THREE.PointLight(0xffc880, 0, 12, 2); l.visible = false; group.add(l); pool.push(l); }
  const gkey = (x, z) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
  const free = (x, z, r, gap) => { const i0 = Math.floor(x / 2), j0 = Math.floor(z / 2), k = Math.ceil((r + gap + 2) / 2);
    for (let i = i0 - k; i <= i0 + k; i++) for (let j = j0 - k; j <= j0 + k; j++) { const c = grid.get(`${i},${j}`); if (c) for (const q of c) if (Math.hypot(q[0] - x, q[1] - z) < q[2] + r + gap) return false; } return true; };
  const occupy = (x, z, r) => { const k = gkey(x, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([x, z, r]); };
  const slopeQ = (x, z) => { const e = 0.5, n = _v2.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize(); return _q2.setFromUnitVectors(UP, n).clone(); };
  let dirty = true; const markDirty = () => { dirty = true; }; lodKnob(true, markDirty);
  function typeOf(name, v, item) {
    const seed = item.seed ?? 1, key = `${name}|${v}|${seed}|${item.color ?? ''}|${item.colors ? JSON.stringify(item.colors) : ''}|${item.pattern ?? ''}|${item.text ?? ''}|${item.material ?? ''}`;
    if (types.has(key)) return types.get(key);
    const hi = proto(name, v, seed, 1, item), lo = proto(name, v, seed, 0.3, item);
    const T = { key, name, v, hi, lo, list: [], meshes: [], far: null, radius: Math.max(hi.size.x, hi.size.y, hi.size.z) / 2, item, cap: 0 };
    types.set(key, T); return T;
  }
  function add(item) {
    if (typeof item === 'string') item = { name: item };
    const nm = resolveName(item.name, 'createProps'); if (!nm) return []; if (nm !== item.name) item = { ...item, name: nm }; const R = BUILD[nm];
    if (!item.positions && !o.heightAt && !o.quiet) warnOnce('props-height', `lens props createProps: '${item.name}' is scattered over an area but no heightAt was given, so it stands on y = 0. Pass heightAt: terrain.heightAt (or (x, z) => y).`);
    if (!item.positions && item.area == null && !o.quiet) warnOnce('props-area:' + item.name, `lens props createProps: '${item.name}' has neither positions nor area, so ${item.count ?? 10} were scattered over a 40 m square at the origin. Give positions: [[x, z], ...] or area: { x, z, radius }.`);
    const list = item.positions ? item.positions.map((p) => Array.isArray(p) ? (p.length === 3 ? { x: p[0], y: p[1], z: p[2] } : { x: p[0], z: p[1] }) : p) : [];
    const want = item.positions ? list.length : (item.count ?? 10), out = [];
    if (!item.positions) for (let a = 0; a < want * 12; a++) { const [x, z] = areaPoint(item.area, rnd); out.push({ x, z, probe: true }); }
    const placed = [];
    for (const p of item.positions ? list : out) {
      if (placed.length >= want) break;
      const v = p.variant != null ? p.variant : variantOf(item.name, item, rnd), T = typeOf(item.name, v, item);
      const sc = p.scale ?? (Array.isArray(item.scale) ? lerp(item.scale[0], item.scale[1], rnd()) : (item.scale ?? (item.positions ? 1 : lerp(0.92, 1.08, rnd()))));
      const y = p.y ?? heightAt(p.x, p.z); if (item.where && !item.where(p.x, p.z, y)) continue;
      const r = Math.max(T.hi.size.x, T.hi.size.z) / 2 * sc;
      if (p.probe && !free(p.x, p.z, r, item.spacing ?? 0.6)) continue;
      occupy(p.x, p.z, r);
      const yaw = p.rotation ?? (item.rotation != null ? item.rotation + (item.jitter ?? 0) * (rnd() - 0.5) : rnd() * TAU);
      const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw); if (item.align ?? o.alignToSlope) q.premultiply(slopeQ(p.x, p.z));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, y + (item.y ?? 0), p.z), q, new THREE.Vector3(sc, sc, sc));
      const meta = T.hi.meta, inst = { name: item.name, variant: v, position: [p.x, y + (item.y ?? 0), p.z], rotation: yaw, scale: sc };
      instances.push(inst); placed.push(inst);
      const dyn = meta.spin || meta.fire || (meta.float && (item.ocean || o.ocean)) || item.interactive;
      if (dyn) { const pr = createProp(item.name, { ...item, renderer: ctx.renderer, sky: o.sky, variant: v, scale: sc, ocean: item.ocean || o.ocean, lights: true });
        pr.object.position.set(p.x, y + (item.y ?? 0), p.z); pr.object.quaternion.copy(q); group.add(pr.object); dynamic.push(pr); inst.prop = pr; }
      else { T.list.push({ e: m.elements.slice(), x: p.x, y, z: p.z }); dirty = true;
        if (meta.lights) for (const L of meta.lights) { _v.set(...L.p).applyMatrix4(m); spots.push({ x: _v.x, y: _v.y, z: _v.z, s: sc, L }); } }
      for (const h of (meta.col || [boxCol(T.hi.size.x, T.hi.size.y, T.hi.size.z, ...T.hi.box.getCenter(new THREE.Vector3()).toArray())])) {
        const w = hintToWorld(h, m, yaw, sc); w.tag = item.name; colliders.push(w); const k = `${Math.floor(w.position[0] / 16)},${Math.floor(w.position[2] / 16)}`; if (!cgrid.has(k)) cgrid.set(k, []); cgrid.get(k).push(w); }
    }
    return placed;
  }
  function buildMeshes(T) {
    const n = T.list.length; if (n <= T.cap) return; T.cap = Math.ceil(n * 1.25) + 4;
    for (const m of T.meshes) { group.remove(m); m.dispose(); } T.meshes.length = 0; if (T.far) { group.remove(T.far); T.far.dispose(); }
    for (const pm of T.hi.meshes) {
      let geo = pm.geo; if (pm.pv) { geo = pm.geo.clone(); geo.translate(...T.hi.pivots[pm.pv]); }
      const im = new THREE.InstancedMesh(geo, material(ctx, pm.mat, T.item), T.cap); im.count = 0; im.castShadow = shadows && !isTransparent(pm.mat); im.receiveShadow = !isTransparent(pm.mat);
      if (isTransparent(pm.mat)) im.renderOrder = 2; im.name = `props:${T.name}:${pm.mat}`; group.add(im); T.meshes.push(im);
    }
    T.far = new THREE.InstancedMesh(T.lo.flat, material(ctx, 'flat'), T.cap); T.far.count = 0; T.far.castShadow = shadows; T.far.receiveShadow = true; T.far.name = `props:${T.name}:far`; group.add(T.far);
  }
  (o.items || []).forEach(add);
  if (spots.length && !o.sky && o.night == null) warnOnce('props-sky', 'lens props: lamps were placed but no sky was given, so they stay dark. Pass sky (createSky) to light them at dusk, or night: 1 to light them now.');
  const lastCam = new THREE.Vector3(1e9, 0, 0); let timer = 0, near = 0, far = 0;
  function relod(cam) {
    near = 0; far = 0;
    for (const T of types.values()) {
      buildMeshes(T); if (!T.list.length) continue;
      const k = clamp(T.radius / 0.8, 0.5, 4), nd = lodDistance * k * LOD.k, fd = viewDistance * clamp(T.radius / 1.2, 0.35, 2.5) * (0.4 + 0.6 * LOD.k), nd2 = nd * nd, fd2 = fd * fd;
      let a = 0, c = 0; const hiArr = T.meshes.length ? T.meshes[0].instanceMatrix.array : null, loArr = T.far.instanceMatrix.array;
      for (const it of T.list) { const dx = it.x - cam.x, dz = it.z - cam.z, dy = it.y - cam.y, d2 = dx * dx + dz * dz + dy * dy;
        if (d2 < nd2 && hiArr) { hiArr.set(it.e, a * 16); a++; } else if (d2 < fd2) { loArr.set(it.e, c * 16); c++; } }
      for (let i = 0; i < T.meshes.length; i++) { const im = T.meshes[i]; if (i > 0) im.instanceMatrix.array.set(hiArr.subarray(0, a * 16)); im.count = a; im.instanceMatrix.needsUpdate = true; im.boundingSphere = null; im.visible = a > 0; }
      T.far.count = c; T.far.instanceMatrix.needsUpdate = true; T.far.boundingSphere = null; T.far.visible = c > 0; near += a; far += c;
    }
    // the light pool: nearest lit spots get the real lights
    const nk = ctx.night.value; spots.sort((p, q) => ((p.x - cam.x) ** 2 + (p.z - cam.z) ** 2) - ((q.x - cam.x) ** 2 + (q.z - cam.z) ** 2));
    pool.forEach((l, i) => { const s = spots[i]; if (!s || (nk < 0.02 && !s.L.always)) { l.visible = false; return; } l.visible = true; l.position.set(s.x, s.y, s.z); l.color.set(s.L.color ?? 0xffc880); l.distance = (s.L.distance ?? 10) * s.s; l.intensity = (s.L.always ? 1 : nk) * (s.L.intensity ?? 4) * s.s * s.s; });
  }
  const api = {
    object: group, colliders, instances, dynamic, add(item) { const r = add(item); dirty = true; return r; },
    collidersNear(x, z, r) { const out = [], k = Math.ceil(r / 16) + 1, i0 = Math.floor(x / 16), j0 = Math.floor(z / 16); for (let i = i0 - k; i <= i0 + k; i++) for (let j = j0 - k; j <= j0 + k; j++) { const c = cgrid.get(`${i},${j}`); if (c) for (const h of c) if (Math.hypot(h.position[0] - x, h.position[2] - z) < r + 4) out.push(h); } return out; },
    update(dt = 1 / 60, camera) {
      tick(ctx, dt, o); for (const d of dynamic) d.update(dt, camera);
      if (!camera) { warnOnce('props-cam', 'lens props: update(dt) was called without the camera, so the level of detail is fixed as seen from the origin. Call props.update(dt, camera) every frame.'); if (dirty) { relod(lastCam.set(0, 0, 0)); dirty = false; } return; }
      timer += dt; const moved = camera.position.distanceToSquared(lastCam);
      if (dirty || moved > 4 || timer > 0.5) { lastCam.copy(camera.position); timer = 0; dirty = false; relod(camera.position); }
    },
    stats() { let dc = 0; for (const T of types.values()) { dc += T.meshes.filter((m) => m.visible).length + (T.far && T.far.visible ? 1 : 0); } return { types: types.size, instances: instances.length, near, far, dynamic: dynamic.length, drawCalls: dc, lights: pool.filter((l) => l.visible).length }; },
    dispose() { lodKnob(false, markDirty); for (const T of types.values()) { T.meshes.forEach((m) => m.dispose()); T.far?.dispose(); } dynamic.forEach((d) => d.dispose()); group.removeFromParent(); },
  };
  return api;
}
// ---------------------------------------------------------------- furniture sets: a furnished room or terrace in one call
export const FURNITURE_SETS = ['living', 'bedroom', 'kitchen', 'dining', 'office', 'bathroom', 'patio', 'poolside', 'garden', 'cafe'];
const INDOOR_SETS = new Set(['living', 'bedroom', 'kitchen', 'dining', 'office', 'bathroom']);
const SET_SIZE = { living: [5, 4.2], bedroom: [4, 3.8], kitchen: [4.4, 4.4], dining: [4.4, 3.8], office: [3.8, 3.4], bathroom: [3, 2.6], patio: [6, 4.4], poolside: [9, 3.4], garden: [6, 5], cafe: [7, 5] };
const SET_ALIAS = { lounge: 'living', living_room: 'living', livingroom: 'living', bed: 'bedroom', bath: 'bathroom', wc: 'bathroom', study: 'office', dining_room: 'dining', terrace: 'patio', deck: 'patio', balcony: 'patio', pool: 'poolside', beach: 'poolside', yard: 'garden', backyard: 'garden', restaurant: 'cafe', bistro: 'cafe' };
function planSet(kind, W, D, rnd, o) {
  const out = [], rects = [], seed = o.seed ?? 1, pick = (a) => a[Math.floor(rnd() * a.length)], R = (a, b) => a + (b - a) * rnd();
  const doors = o.door === false || o.door === null ? [] : [].concat(o.door ?? (INDOOR_SETS.has(kind) ? 'front' : []));
  for (const s of doors) { const w = 1.2, d = 1.0; rects.push(s === 'front' ? [-w / 2, D / 2 - d, w / 2, D / 2] : s === 'back' ? [-w / 2, -D / 2, w / 2, -D / 2 + d] : s === 'left' ? [-W / 2, -w / 2, -W / 2 + d, w / 2] : [W / 2 - d, -w / 2, W / 2, w / 2]); }
  const hit = (r) => rects.some((q) => r[0] < q[2] - 0.005 && r[2] > q[0] + 0.005 && r[1] < q[3] - 0.005 && r[3] > q[1] + 0.005);
  const inside = (r) => r[0] >= -W / 2 - 0.02 && r[2] <= W / 2 + 0.02 && r[1] >= -D / 2 - 0.02 && r[3] <= D / 2 + 0.02;
  const foot = (bx, x, z, ry, k = 1) => { const c = Math.cos(ry), s = Math.sin(ry); let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [px, pz] of [[bx.min.x, bx.min.z], [bx.max.x, bx.min.z], [bx.min.x, bx.max.z], [bx.max.x, bx.max.z]]) { const wx = x + (c * px + s * pz) * k, wz = z + (-s * px + c * pz) * k; x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz); }
    return [x0, z0, x1, z1]; };
  const put = (name, v, x, z, ry = 0, op = {}) => {
    const bx = proto(name, v, seed, 1, op).box, k = op.scale ?? 1, r = foot(bx, x, z, ry, k);
    if ((!op.over && !inside(r)) || (!op.free && hit(r))) return null; if (!op.free) rects.push(r);
    const it = { name, variant: v, x, z, ry, y: op.y ?? 0, scale: k, color: op.color, colors: op.colors, pattern: op.pattern, material: op.material, box: bx, parent: op.parent }; out.push(it); return it; };
  const WALL = { back: [0, -1, 0], front: [0, 1, Math.PI], left: [-1, 0, Math.PI / 2], right: [1, 0, -Math.PI / 2] };
  const wall = (side, name, v, along = 0, op = {}) => { const bx = proto(name, v, seed, 1, op).box, [sx, sz, ry] = WALL[side], off = (op.gap ?? 0.03) - bx.min.z * (op.scale ?? 1);
    return put(name, v, sx ? sx * (W / 2 - off) : along, sz ? sz * (D / 2 - off) : along, ry, op); };
  const tryWall = (side, name, v, alongs, op) => { for (const a of alongs) { const it = wall(side, name, v, a, op); if (it) return it; } return null; };
  const onTop = (p, name, v, dx = 0, dz = 0, ry = 0, op = {}) => { if (!p) return null; const c = Math.cos(p.ry), s = Math.sin(p.ry);
    return put(name, v, p.x + c * dx + s * dz, p.z - s * dx + c * dz, p.ry + ry, { ...op, free: true, y: p.y + p.box.max.y * p.scale, parent: p }); };
  const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);
  const widthOf = (it) => (it ? (it.box.max.x - it.box.min.x) * it.scale : 0), depthOf = (it) => (it ? (it.box.max.z - it.box.min.z) * it.scale : 0);
  const corners = (name, vs, list) => { for (const [cx, cz] of list) put(name, pick(vs), cx * (W / 2 - 0.35), cz * (D / 2 - 0.35), rnd() * TAU); };
  const rugFit = (v, ry, x, z, ax, az) => { const bx = proto('rug', v, seed, 1).box, rw = bx.max.x - bx.min.x, rd = bx.max.z - bx.min.z, turned = Math.abs(Math.sin(ry)) > 0.5;
    const k = clamp(Math.min(ax / (turned ? rd : rw), az / (turned ? rw : rd)), 0.45, 1.2); return put('rug', v, x, z, ry, { free: true, scale: k }); };
  const pat = o.pattern ?? Math.floor(rnd() * 16);
  switch (kind) {
    case 'living': {
      const classic = o.style === 'classic' || (o.style == null && rnd() < 0.25), sv = classic ? 1 : (W >= 4.6 && D >= 3.8 && rnd() < 0.5 ? 2 : 0);
      const col = o.color ?? (classic ? pick([0x5a3020, 0x7a4a2a, 0x2a3a2e]) : pick(SOFA_C));
      const sofa = wall('left', 'sofa', sv, sv === 2 ? 0.35 : 0, { color: col, pattern: pat }), tv = wall('right', 'tv', classic ? 0 : pick([0, 1]), 0);
      const sf = -W / 2 + 0.03 + (sofa ? depthOf(sofa) : 0) - (sv === 2 ? 0.65 : 0), tf = W / 2 - (tv ? 0.5 : 0.1), cx = sofa && sv !== 2 ? sf + 0.45 + 0.31 : (sf + tf) / 2;
      const ct = put('coffee_table', classic ? 0 : pick([0, 1, 2]), cx, 0, Math.PI / 2);
      rugFit(classic ? 0 : pick([1, 2, 3]), Math.PI / 2, (sf + tf) / 2 - 0.1, 0, tf - sf + 0.3, D - 1.1);
      const ax = ct ? ct.x + 0.25 : cx, az = -D / 2 + 0.75; put('armchair', classic ? 1 : 0, ax, az, face(ax, az, cx, 0), { color: classic ? col : pick(SOFA_C.filter((c) => c !== col)), pattern: (pat + 5) % 16 }) ||
        put('armchair', classic ? 1 : 0, ax, -az, face(ax, -az, cx, 0), { color: classic ? col : undefined, pattern: (pat + 5) % 16 });
      if (sofa) { const sl = widthOf(sofa) / 2, st = put('nightstand', 2, -W / 2 + 0.3, sofa.z + sl + 0.3, 0); onTop(st, 'table_lamp', 0, 0, 0, 0) ; }
      put('floor_lamp', pick([1, 2]), -W / 2 + 0.3, -D / 2 + 0.3, 0) || put('floor_lamp', 2, W / 2 - 0.3, -D / 2 + 0.3, 0);
      wall('back', 'bookshelf', classic ? 0 : pick([0, 2]), W / 2 - 0.65); corners('potted_plant', [0, 1, 2], [[1, 1], [-1, 1], [1, -1]]);
      break; }
    case 'bedroom': {
      const bv = W < 2.9 ? 1 : (W >= 4 && D >= 4 ? 2 : 0), bed = wall('back', 'bed', bv, bv === 1 ? -W / 2 + 0.6 : 0, { color: o.color ?? pick([0xf2f0ea, 0xd8d0c0, 0x8a9aa8, 0x6a7a6a, 0xc8a890, 0x3a4a5a]), pattern: pat });
      const nv = pick([0, 1, 2]), bw = widthOf(bed), bx = bed ? bed.x : 0;
      for (const s of bv === 1 ? [1] : [-1, 1]) { const ns = wall('back', 'nightstand', nv, bx + s * (bw / 2 + 0.32)); onTop(ns, 'table_lamp', 0, 0.04 * s, -0.02, 0); }
      tryWall('left', 'wardrobe', pick([0, 1, 2]), [D / 2 - 0.85, D / 2 - 1.2, 0.2]) || tryWall('right', 'wardrobe', pick([0, 1]), [D / 2 - 0.85, 0.2]);
      if (bed) rugFit(pick([1, 3, 0]), 0, bx, bed.z + depthOf(bed) * 0.28, Math.min(W - 0.8, bw + 1.2), depthOf(bed) * 0.7);
      const desk = W >= 3.4 ? tryWall('right', 'desk', 2, [0.1, -0.4, 0.6]) : null; if (desk) { put('chair', 0, desk.x - 0.62, desk.z, Math.PI / 2, { free: true }); onTop(desk, 'table_lamp', 2, -0.35, -0.1, 0); }
      else put('armchair', 0, W / 2 - 0.65, D / 2 - 0.9, -Math.PI * 0.75, { pattern: pat });
      corners('potted_plant', [0, 2], [[1, 1], [-1, 1]]); break; }
    case 'kitchen': {
      const cc = o.color ?? pick([0xf2efe8, 0x3a4a5a, 0x5a6a5a, 0xd8d0c4, 0x2a2c2e, 0x7a8a7a]), top = o.material ?? pick(['marble', 'marble', 'wood', 'concrete']), op = { color: cc, material: top };
      let x = -W / 2 + 0.03; const fv = pick([0, 1, 2]), fw = [0.9, 0.6, 0.68][fv];
      if (W >= 3.0 + fw) { wall('back', 'fridge', fv, x + fw / 2); x += fw + 0.02; }
      for (const v of W - (x + W / 2) >= 4.8 ? [1, 0] : [0]) { if (x + 2.4 <= W / 2 - 0.02) { wall('back', 'kitchen_counter', v, x + 1.2, op); x += 2.4; } }
      if (D >= 4 && W >= 3.2) { const iz = -D / 2 + 0.62 + 1.1 + 0.46, isl = put('kitchen_counter', 2, 0, iz, 0, op); if (isl) for (let i = 0; i < 3; i++) put('stool', 1, (i - 1) * 0.58, iz + 0.6, rnd() * TAU, { free: true }); }
      else { const tz = D / 2 - 1.1; if (put('table', 1, 0.6, tz, 0)) for (const s of [-1, 1]) put('chair', 2, 0.6 + s * 0.6, tz, -s * Math.PI / 2, { free: true }); }
      corners('potted_plant', [1, 2], [[1, 1], [-1, 1]]); break; }
    case 'dining': {
      const tv = W >= 4.3 ? 2 : 0, wood = pick(WOODT), table = put('table', tv, 0, 0, 0, { colors: { wood } }); const L = widthOf(table), TW = depthOf(table), cv = pick([0, 0, 2]);
      if (table) { const n = Math.max(1, Math.floor(L / 0.62)); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * (L / n); put('chair', cv, x, -(TW / 2 + 0.1), 0, { free: true, colors: { wood } }); put('chair', cv, x, TW / 2 + 0.1, Math.PI, { free: true, colors: { wood } }); }
        if (W - L > 1.7) for (const s of [-1, 1]) put('chair', cv, s * (L / 2 + 0.12), 0, -s * Math.PI / 2, { free: true, colors: { wood } }); }
      rugFit(pick([2, 0, 1]), 0, 0, 0, Math.min(W - 0.6, L + 1.5), Math.min(D - 0.6, TW + 1.5));
      const sb = wall('back', 'bookshelf', 1, 0); onTop(sb, 'table_lamp', 0, 0.55, 0, 0); put('floor_lamp', 2, -W / 2 + 0.3, -D / 2 + 0.3, 0);
      corners('potted_plant', [0, 1, 2], [[1, 1], [-1, 1], [1, -1]]); break; }
    case 'office': {
      const dv = pick([0, 1]), desk = wall('back', 'desk', dv, W > 3.4 ? 0.4 : 0); if (desk) { put('office_chair', pick([0, 1, 2]), desk.x, desk.z + 0.55, Math.PI + R(-0.3, 0.3), { free: true }); onTop(desk, 'table_lamp', dv === 1 ? 2 : 1, dv === 1 ? 0.5 : -0.5, -0.15, 0); }
      wall('left', 'bookshelf', 0, -0.48); wall('left', 'bookshelf', 0, 0.45);
      const ax = W / 2 - 0.75, az = D / 2 - 0.85; put('armchair', 1, ax, az, face(ax, az, 0, 0)) || put('armchair', 1, ax, -0.2, -Math.PI / 2);
      put('floor_lamp', 2, W / 2 - 0.25, D / 2 - 0.25, 0) || put('floor_lamp', 2, W / 2 - 0.25, -D / 2 + 0.25, 0);
      rugFit(pick([1, 3, 0]), 0, 0, 0.2, W - 1.4, D - 1.6); corners('potted_plant', [0, 2], [[-1, 1], [1, -1]]); break; }
    case 'bathroom': {
      const tv = pick([0, 1, 2]), tub = wall('back', 'bathtub', tv, -W / 2 + 0.03 + [1.65, 1.7, 1.72][tv] / 2 + (tv === 2 ? 0.18 : 0));
      tryWall('right', 'toilet', pick([0, 1, 2]), [-D / 2 + 0.5, -D / 2 + 0.8, 0]) || tryWall('left', 'toilet', 0, [D / 2 - 0.6]);
      tryWall('right', 'sink', pick([0, 1, 2]), [D / 2 - 0.65, D / 2 - 0.9, 0.3]) || tryWall('left', 'sink', 1, [D / 2 - 0.6, 0.2]) || tryWall('front', 'sink', 1, [W / 2 - 0.5, -W / 2 + 0.5]);
      if (tub) put('rug', 3, tub.x, tub.z + depthOf(tub) / 2 + 0.32, 0, { free: true, scale: 0.55 }); corners('potted_plant', [2], [[-1, 1]]); break; }
    case 'patio': {
      const cc = o.color ?? pick([0xece6da, 0xd8ccb4, 0xb8b2a8, 0x3a4a5a, 0x5a6a5a]), wood = pick([0xc8a070, 0xa88050, 0x9a948a]), cz = -D / 2 + 1.75;
      const sofa = wall('back', 'sofa', 3, 0, { color: cc, colors: { wood }, gap: 0.5 }); put('coffee_table', 0, 0, cz, 0, { colors: { wood } });
      for (const s of [-1, 1]) { const x = s * (widthOf(sofa) / 2 + 0.75), z = cz + 0.35; put('armchair', 2, x, z, face(x, z, 0, cz), { color: cc, colors: { wood } }); }
      rugFit(2, 0, 0, cz - 0.25, Math.min(W - 0.6, 4.2), Math.min(D - 0.4, 3.2));
      put('parasol', 3, -W / 2 + 0.75, cz + 0.2, 0, { pattern: pat, free: true, over: true }); for (const s of [-1, 1]) wall('back', 'planter', pick([0, 1, 2]), s * (W / 2 - 0.45), { gap: 0.1 });
      if (sofa) for (const s of [-1, 1]) put('lantern', 2, s * (widthOf(sofa) / 2 + 0.3), sofa.z, 0); corners('potted_plant', [0, 1, 2, 3], [[1, 1], [-1, 1]]);
      if (D >= 6) { const tz = D / 2 - 1.3, t = put('table', 0, 0, tz, 0, { colors: { wood } }); if (t) for (const [x, z, ry] of [[-0.35, -0.62, 0], [0.35, -0.62, 0], [-0.35, 0.62, Math.PI], [0.35, 0.62, Math.PI]]) put('chair', 0, x, tz + z, ry, { free: true, colors: { wood } }); }
      break; }
    case 'poolside': {
      const lv = pick([0, 1]), n = Math.max(1, Math.floor((W - 0.4) / 1.15)), z = -D / 2 + 1.1, step = (W - 0.4) / n;
      for (let i = 0; i < n; i++) { const x = -W / 2 + 0.2 + step * (i + 0.5); put('sun_lounger', lv, x, z, 0, { pattern: pat }); if (i % 2 === 1) put('parasol', pick([0, 3]), x - step / 2, -D / 2 + 0.35, 0, { pattern: pat, free: true, over: true }); }
      for (const s of [-1, 1]) { put('planter', pick([0, 1, 2]), s * (W / 2 - 0.35), D / 2 - 0.4, 0, { free: true }); put('lantern', 2, s * (W / 2 - 0.25), -D / 2 + 0.3, 0, { free: true }); }
      break; }
    case 'garden': {
      const bench = wall('back', 'bench', pick([0, 1, 3]), 0, { gap: 0.3 }); for (const s of [-1, 1]) wall('back', 'planter', pick([0, 1, 2]), s * (widthOf(bench) / 2 + 0.7), { gap: 0.2 });
      if (D >= 4.5) put('picnic_table', pick([0, 1, 2]), 0, 0.5, R(-0.2, 0.2)); put('lantern', 2, (widthOf(bench) / 2 + 0.25), -D / 2 + 0.45, 0);
      corners('potted_plant', [0, 1, 2, 3], [[1, 1], [-1, 1], [1, -1], [-1, -1]]); put('wheelbarrow', pick([0, 1, 2]), -W / 2 + 0.9, D / 2 - 1.2, R(0, TAU)); break; }
    case 'cafe': {
      const cols = Math.max(1, Math.floor((W - 0.4) / 2.0)), rows = Math.max(1, Math.floor((D - 1.0) / 2.0)), cw = (W - 0.4) / cols, ch = (D - 1.0) / rows, cv = pick([2, 0]);
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const x = -W / 2 + 0.2 + cw * (i + 0.5), z = -D / 2 + 0.2 + ch * (j + 0.5), a = R(-0.4, 0.4); if (!put('table', 1, x, z, a)) continue;
        for (const s of [-1, 1]) put('chair', cv, x + Math.cos(a) * s * 0.58, z - Math.sin(a) * s * 0.58, a - s * Math.PI / 2, { free: true });
        if ((i + j) % 2 === 0) put('parasol', pick([0, 1]), x, z, 0, { pattern: pat, free: true, over: true }); }
      for (let i = 0, n = Math.max(2, Math.floor(W / 2.2)); i < n; i++) put('planter', 0, -W / 2 + 0.6 + i * (W - 1.2) / (n - 1), D / 2 - 0.5, 0, { free: true, over: true });
      break; }
  }
  return out;
}
/** createProps items for a furnished room or terrace (merge several rooms into one createProps call: one draw call per kind of piece). */
export function furnitureItems(kind, o = {}) {
  const k = setKind(kind), [W, D] = [o.width ?? SET_SIZE[k][0], o.depth ?? SET_SIZE[k][1]], P = o.position || [0, 0, 0], px = P[0] ?? 0, pz = (P.length >= 3 ? P[2] : P[1]) ?? 0;
  const fy = o.floorY ?? o.y ?? (P.length >= 3 ? P[1] : (o.heightAt ? null : 0)), th = o.rotation ?? 0, c = Math.cos(th), s = Math.sin(th), seed = o.seed ?? 1;
  const plan = planSet(k, W, D, rng32(seed * 977 + hashStr(k)), o), groups = new Map(), world = new Map();
  for (const it of plan) {
    const key = `${it.name}|${it.color ?? ''}|${it.colors ? JSON.stringify(it.colors) : ''}|${it.pattern ?? ''}|${it.material ?? ''}`;
    if (!groups.has(key)) groups.set(key, { name: it.name, seed, color: it.color, colors: it.colors, pattern: it.pattern, material: it.material, positions: [] });
    const wx = px + c * it.x + s * it.z, wz = pz - s * it.x + c * it.z, base = it.parent ? world.get(it.parent) : (fy ?? o.heightAt(wx, wz)); world.set(it, base);
    groups.get(key).positions.push({ x: wx, z: wz, y: base + it.y, rotation: th + it.ry, variant: it.variant, scale: it.scale });
  }
  return [...groups.values()];
}
function setKind(kind) {
  const k = SET_ALIAS[kind] || kind; if (FURNITURE_SETS.includes(k)) return k;
  warnOnce('set:' + kind, `lens props: unknown furniture set '${kind}', so a 'living' set was made. Use one of: ${FURNITURE_SETS.join(', ')}.`); return 'living';
}
/** A furnished room or outdoor area in one call: pieces laid out against the walls with the door kept clear, colliders for collide.js, lamps lit at night. */
export function createFurnitureSet(o = {}) {
  const kind = setKind(o.kind ?? 'living'), W = o.width ?? SET_SIZE[kind][0], D = o.depth ?? SET_SIZE[kind][1];
  if (!o.scene) warnOnce('set-scene', 'lens props createFurnitureSet: no scene was given, so the set is not shown. Pass { scene } or add set.object to your scene.');
  if (!o.position && !o.heightAt && o.floorY == null) warnOnce('set-pos', "lens props createFurnitureSet: no position, so the set stands at the origin on y = 0. Pass position: [x, floorY, z] (the room's centre on its floor) and rotation (radians; the back wall is at -Z before turning, the door side at +Z).");
  const set = createProps({ ...o, items: furnitureItems(kind, o), maxLights: o.maxLights ?? (INDOOR_SETS.has(kind) ? 2 : 3), lodDistance: o.lodDistance ?? 30, viewDistance: o.viewDistance ?? 140, heightAt: o.heightAt, quiet: true });
  set.kind = kind; set.size = [W, D]; set.object.name = 'lens-furniture:' + kind;
  if (o.world) o.world.add(set);
  return set;
}

// ---------------------------------------------------------------- line tools: paths, fences, bridges, docks, stairs, retaining walls
function lineWarn(f, o) {
  if (!o.scene) warnOnce(f + '-scene', `lens props ${f}: no scene was given, so it is not shown. Pass { scene } or add .object to your scene.`);
  if (!o.heightAt && f !== 'createDock') warnOnce(f + '-h', `lens props ${f}: no heightAt was given, so it lies on flat ground at y = 0. Pass heightAt: terrain.heightAt so it drapes on the terrain.`);
}
function bake(ctx, parts, o = {}) {
  const group = new THREE.Group(); group.name = o.name || 'lens-props-line'; const by = new Map();
  for (const p of parts) { if (!by.has(p.mat)) by.set(p.mat, []); by.get(p.mat).push(p); }
  for (const [mat, list] of by) { const geo = mergeParts(list, {}); for (const p of list) p.g.dispose(); const mesh = new THREE.Mesh(geo, o.mats?.[mat] || material(ctx, mat, o)); mesh.castShadow = o.shadows !== false && !isTransparent(mat); mesh.receiveShadow = true; if (isTransparent(mat)) mesh.renderOrder = 2; group.add(mesh); }
  if (o.scene) o.scene.add(group); return group;
}
const disposeGroup = (g) => { g.removeFromParent(); g.traverse((m) => m.geometry?.dispose()); };
const P2 = (p) => (Array.isArray(p) ? (p.length >= 3 ? [p[0], p[2], p[1]] : [p[0], p[1], null]) : [p.x, p.z, p.y ?? null]);   // -> [x, z, y | null]
/** Samples a smoothed polyline every `step` metres: [{ x, z, tx, tz (unit tangent), nx, nz (left normal), s (distance) }]. */
function samplePath(points, step = 0.75, smoothIt = true, closed = false) {
  const pts = points.map(P2); if (pts.length < 2) throw new Error('lens props: a line needs at least two points');
  const curve = smoothIt && pts.length > 2 ? new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, 'centripetal') : new THREE.CurvePath();
  if (!(smoothIt && pts.length > 2)) { const arr = closed ? [...pts, pts[0]] : pts; for (let i = 0; i < arr.length - 1; i++) curve.add(new THREE.LineCurve3(new THREE.Vector3(arr[i][0], 0, arr[i][1]), new THREE.Vector3(arr[i + 1][0], 0, arr[i + 1][1]))); }
  const L = curve.getLength(), n = Math.max(2, Math.ceil(L / step)), out = [];
  for (let i = 0; i <= n; i++) { const u = i / n, p = curve.getPointAt(u), t = curve.getTangentAt(u); const tl = Math.hypot(t.x, t.z) || 1; out.push({ x: p.x, z: p.z, tx: t.x / tl, tz: t.z / tl, nx: -t.z / tl, nz: t.x / tl, s: u * L }); }
  out.length_ = L; return out;
}
function nearIndex(samples, cell = 8) {
  const grid = new Map(); samples.forEach((p, i) => { const k = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  return (x, z, r) => { let best = Infinity, bi = -1; const k = Math.ceil(r / cell), i0 = Math.floor(x / cell), j0 = Math.floor(z / cell);
    for (let i = i0 - k; i <= i0 + k; i++) for (let j = j0 - k; j <= j0 + k; j++) { const c = grid.get(`${i},${j}`); if (c) for (const q of c) { const p = samples[q], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bi = q; } } }
    if (bi < 0) return { d: Infinity, i: -1 };
    const p = samples[bi]; return { d: Math.abs((x - p.x) * p.nx + (z - p.z) * p.nz) + Math.max(0, Math.abs((x - p.x) * p.tx + (z - p.z) * p.tz) - 0.6), i: bi }; };
}
const PATH_MATS = { dirt: ['mud', { color: 0x8a7050, color2: 0x5e4a34, scale: 1.4 }], gravel: ['asphalt', { color: 0xa49a8a, color2: 0x6e665a, scale: 0.45, normalScale: 1.6 }], stone: ['cobble', { color: 0xb8b0a0, color2: 0x8a8070, scale: 2.4 }],
  cobblestone: ['cobble', { color: 0x9a948a, scale: 0.9 }], road: ['asphalt', { color: 0x3a3a3a, color2: 0x5a5855 }], boardwalk: ['planks', {}] };
export function createPath(o = {}) {
  lineWarn('createPath', o);
  const ctx = context(o), heightAt = o.heightAt || (() => 0), kind = o.kind === 'asphalt' ? 'road' : (o.kind || 'dirt'), W = o.width ?? (kind === 'road' ? 7 : kind === 'boardwalk' ? 2 : 3), lift = o.lift ?? (kind === 'road' ? 0.05 : 0.03);
  const pts = o.points || [o.from, o.to]; const S = samplePath(pts, Math.min(1, W / 4), o.smooth !== false), n = S.length;
  // centre height: the ground averaged across the width, smoothed along the way (roads level out bumps, dirt follows the ground more)
  const raw = S.map((p) => { let s = 0; for (const f of [-0.5, -0.25, 0, 0.25, 0.5]) s += heightAt(p.x + p.nx * W * f, p.z + p.nz * W * f); return s / 5; });
  const win = kind === 'road' ? 4 : 2; const hc = raw.map((_, i) => { let s = 0, c = 0; for (let k = -win; k <= win; k++) { const j = clamp(i + k, 0, n - 1); s += raw[j]; c++; } return s / c; });
  const follow = kind === 'road' ? 0.15 : kind === 'dirt' ? 0.6 : 0.35, cols = kind === 'road' ? 10 : 6, sh = kind === 'dirt' || kind === 'gravel' ? 0.7 : 0.4;
  const group = new THREE.Group(); group.name = 'lens-path:' + kind; const parts = [];
  const surfY = (p, i, f) => { const g = heightAt(p.x + p.nx * W * f, p.z + p.nz * W * f); return Math.max(lerp(hc[i], g, follow), g + lift * 0.4) + lift; };
  const ribbon = (f0, f1, cc, yfn, alphaFn, matKey) => {   // a strip from f0 to f1 (fractions of the width across) with its own height and alpha
    const pos = [], col = [], uv = [], idx = [];
    for (let i = 0; i < n; i++) { const p = S[i]; for (let k = 0; k <= cc; k++) { const f = lerp(f0, f1, k / cc), x = p.x + p.nx * W * f, z = p.z + p.nz * W * f; pos.push(x, yfn(p, i, f, x, z), z); const a = alphaFn(f, i); col.push(1, 1, 1, a); uv.push(k / cc, p.s / W); } }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < cc; k++) { const a = i * (cc + 1) + k, b2 = a + 1, c = a + cc + 1, d = c + 1; idx.push(a, b2, c, b2, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, matKey); mesh.receiveShadow = true; group.add(mesh); return mesh; };
  const pathMat = (k, fade) => { const [ln, op] = PATH_MATS[k]; let m; if (ctx.mats) { m = ctx.mats.get(ln, { ...op, mapping: 'world', pathFade: fade ? 1 : 0 }); } else m = new THREE.MeshStandardMaterial({ color: op.color ?? 0x777777, roughness: 0.95 }); m.vertexColors = true; if (fade) m.alphaHash = true; m.needsUpdate = true; return m; };
  const edgeFade = (f) => smooth(0.5 + sh / W, 0.5 - 0.1, Math.abs(f));
  if (kind === 'boardwalk') {
    const { b, parts: bp } = maker(rng32(o.seed ?? 3), 1, o); const deckY = hc.map((h) => h + 0.35);
    for (let i = 0; i < n; i++) { const p = S[i]; }
    const L = S.length_, m = Math.ceil(L / 0.17);
    for (let k = 0; k <= m; k++) { const s = k / m * L, i = Math.min(n - 2, Math.floor(s / L * (n - 1))), f = s / L * (n - 1) - i, p = S[i], q = S[i + 1]; const x = lerp(p.x, q.x, f), z = lerp(p.z, q.z, f), y = lerp(deckY[i], deckY[i + 1], f) + 0.0, ang = Math.atan2(p.tz, p.tx);
      b.box(0.15, 0.035, W * b.R(0.97, 1.0), x, y, z, 'planks', b.pick(WOODT), { ry: -ang, r: 0.006, j: 0.12 }); }
    for (let i = 0; i < n - 1; i++) { const p = S[i], q = S[i + 1]; for (const f of [-0.42, 0, 0.42]) b.beam([p.x + p.nx * W * f, deckY[i] - 0.09, p.z + p.nz * W * f], [q.x + q.nx * W * f, deckY[i + 1] - 0.09, q.z + q.nz * W * f], 0.08, 0.14, 'wood', 0x9a8070); }
    for (let i = 0; i < n; i += Math.max(1, Math.round(2.2 / (S.length_ / (n - 1))))) { const p = S[i]; for (const f of [-0.45, 0.45]) { const x = p.x + p.nx * W * f, z = p.z + p.nz * W * f, g = heightAt(x, z); b.box(0.12, deckY[i] - g + 0.3, 0.12, x, (deckY[i] + g - 0.3) / 2 - 0.08, z, 'wood', 0x8a7060, { r: 0.012 }); } }
    group.add(bake(ctx, bp, { ...o, scene: null }));
  } else {
    ribbon(-0.5, 0.5, cols, surfY, kind === 'dirt' || kind === 'gravel' ? edgeFade : () => 1, pathMat(kind, kind === 'dirt' || kind === 'gravel'));
    const vy = (p, i, f, x, z) => { const g = heightAt(x, z); const t = smooth(0.5, 0.5 + sh / W, Math.abs(f)); return lerp(surfY(p, i, Math.sign(f) * 0.5) - 0.01, g + 0.01, t); };
    if (kind === 'dirt' || kind === 'gravel') { ribbon(0.5, 0.5 + sh / W, 2, vy, (f) => 1 - smooth(0.5, 0.5 + sh / W, Math.abs(f)), pathMat(kind, true)); ribbon(-0.5 - sh / W, -0.5, 2, vy, (f) => 1 - smooth(0.5, 0.5 + sh / W, Math.abs(f)), pathMat(kind, true)); }
    else { const vf = (f) => 1 - smooth(0.5 + 0.05, 0.5 + 0.9 / W + 0.05, Math.abs(f)); const vg = (p, i, f, x, z) => Math.max(heightAt(x, z) + 0.02, surfY(p, i, Math.sign(f) * 0.5) - 0.03 - (Math.abs(f) - 0.5) * W * 0.15);
      ribbon(0.49, 0.5 + 0.9 / W, 2, vg, vf, pathMat('gravel', true)); ribbon(-0.5 - 0.9 / W, -0.49, 2, vg, vf, pathMat('gravel', true)); }
    if (kind === 'road' && o.markings !== false) {   // white edge lines and a dashed centre line
      const paint = new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.55, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); if (ctx.mats) ctx.mats.enhance(paint, { grime: 0.4, variation: 0.3, dirt: 0.2 });
      const lw = 0.12 / W, my = (p, i, f) => surfY(p, i, f) + 0.004;
      ribbon(0.5 - 0.35 / W - lw, 0.5 - 0.35 / W, 1, my, () => 1, paint); ribbon(-0.5 + 0.35 / W, -0.5 + 0.35 / W + lw, 1, my, () => 1, paint);
      const yellow = paint.clone(); yellow.color.set(0xe8b820); const dm = ribbon(-lw / 2, lw / 2, 1, my, (f, i) => ((S[i].s % 6) < 3 ? 1 : 0), yellow); yellow.alphaTest = 0.5; dm.material = yellow;
    }
    if (o.kerb) { const { b, parts: kp } = maker(rng32(5), 1, o); for (let i = 0; i < n - 1; i++) for (const s of [-1, 1]) { const p = S[i], q = S[i + 1]; b.beam([p.x + p.nx * W * 0.5 * s, surfY(p, i, 0.5 * s) + 0.04, p.z + p.nz * W * 0.5 * s], [q.x + q.nx * W * 0.5 * s, surfY(q, i + 1, 0.5 * s) + 0.04, q.z + q.nz * W * 0.5 * s], 0.18, 0.22, 'concrete', 0xd8d4cc); } group.add(bake(ctx, kp, { ...o, scene: null })); }
  }
  const near = nearIndex(S);
  const api = {
    object: group, colliders: [], kind, width: W, samples: S, length: S.length_,
    distanceTo(x, z) { return near(x, z, W + 8).d; },
    maskAt(x, z) { const d = near(x, z, W + 8).d; return 1 - smooth(W / 2 - 0.1, W / 2 + (kind === 'dirt' ? 0.6 : 0.3), d); },
    heightAt(x, z) { const r = near(x, z, W + 8); if (r.d > W / 2 + 0.3) return null; return kind === 'boardwalk' ? hc[r.i] + 0.37 : surfY(S[r.i], r.i, 0); },
    flatten(h) { return (x, z) => { const g = h(x, z), r = near(x, z, W + 12); if (r.i < 0) return g; const k = smooth(W / 2 + 3, W / 2, r.d); return k > 0 ? lerp(g, hc[r.i], k * (kind === 'road' ? 1 : 0.7)) : g; }; },
    dispose() { disposeGroup(group); },
  };
  if (o.scene) o.scene.add(group); return api;
}

function postsAlong(points, spacing, heightAt, closed) {
  const pts = points.map(P2), arr = closed ? [...pts, pts[0]] : pts, out = [];
  for (let i = 0; i < arr.length - 1; i++) { const [x0, z0] = arr[i], [x1, z1] = arr[i + 1], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / spacing));
    for (let k = (i === 0 ? 0 : 1); k <= n; k++) { const f = k / n, x = lerp(x0, x1, f), z = lerp(z0, z1, f); out.push({ x, z, y: heightAt(x, z), ang: Math.atan2(z1 - z0, x1 - x0), corner: k === 0 || k === n }); } }
  return out;
}
export function createFence(o = {}) {
  lineWarn('createFence', o);
  const ctx = context(o), heightAt = o.heightAt || (() => 0), kind = o.kind || 'picket', rnd = rng32(o.seed ?? 7);
  const H = o.height ?? { picket: 1.0, rail: 1.2, stone: 1.1, wall: 1.8, hedge: 1.5, iron: 1.6, barbed: 1.3 }[kind] ?? 1.2;
  const { b, parts } = maker(rnd, 1, o); const colliders = []; const pts = (o.points || []).map(P2);
  const segLine = (P) => { for (let i = 0; i < P.length - 1; i++) { const a = P[i], c = P[i + 1], L = Math.hypot(c.x - a.x, c.z - a.z); colliders.push({ type: 'box', size: [L, H, 0.3], position: [(a.x + c.x) / 2, (a.y + c.y) / 2 + H / 2, (a.z + c.z) / 2], rotation: -Math.atan2(c.z - a.z, c.x - a.x), tag: 'fence' }); } };
  if (kind === 'stone' || kind === 'wall') {
    const P = o.closed ? [...pts, pts[0]] : pts, lens = []; let tot = 0; for (let i = 0; i < P.length - 1; i++) { const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); lens.push(L); tot += L; }
    const at = (u) => { let s = u * tot; for (let i = 0; i < lens.length; i++) { if (s <= lens[i] || i === lens.length - 1) { const f = clamp(s / lens[i], 0, 1); return [lerp(P[i][0], P[i + 1][0], f), lerp(P[i][1], P[i + 1][1], f)]; } s -= lens[i]; } return P[0]; };
    const stone = kind === 'stone';
    masonry(b, pts.map(([x, z]) => [x, z]), { closed: o.closed, h: H, t: stone ? 0.55 : 0.4, bl: stone ? 0.42 : 0.3, bh: stone ? 0.2 : 0.09, mat: stone ? 'stone' : 'brick', color: o.color ?? (stone ? 0xffffff : 0xffffff), r: stone ? 0.05 : 0.01, gap: stone ? 0.03 : 0.012, j: stone ? 0.22 : 0.12, yAt: (u) => { const [x, z] = at(u); return heightAt(x, z) - 0.15; } });
    if (!stone) for (let i = 0; i < P.length - 1; i++) { const a = P[i], c = P[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.ceil(L / 1.2)); for (let k = 0; k < n; k++) { const f = (k + 0.5) / n, x = lerp(a[0], c[0], f), z = lerp(a[1], c[1], f); b.box(L / n + 0.01, 0.08, 0.5, x, heightAt(x, z) - 0.15 + H + 0.04, z, 'stone', 0xd8d0c0, { ry: -Math.atan2(c[1] - a[1], c[0] - a[0]), r: 0.02 }); } }
    segLine(postsAlong(o.points, 2, heightAt, o.closed));
  } else if (kind === 'hedge') {
    const P = o.closed ? [...pts, pts[0]] : pts, s0 = rnd() * 9;
    for (let i = 0; i < P.length - 1; i++) { const a = P[i], c = P[i + 1], L = Math.hypot(c[0] - a[0], c[1] - a[1]), ang = Math.atan2(c[1] - a[1], c[0] - a[0]), n = Math.max(1, Math.ceil(L / 4));
      for (let k = 0; k < n; k++) { const f0 = k / n, f1 = (k + 1) / n, l = L / n + 0.3, cx = lerp(a[0], c[0], (f0 + f1) / 2), cz = lerp(a[1], c[1], (f0 + f1) / 2);
        const g = new THREE.BoxGeometry(l, H, 0.9, Math.ceil(l * 3), 5, 3); deform(g, (p) => { const nn = fbm3(p.x * 2.5 + s0 + cx, p.y * 2.5, p.z * 2.5 + cz); const kk = 0.9 + nn * 0.22; p.z *= kk; p.y = (p.y + H / 2) * (0.95 + nn * 0.1); p.x *= 1; });
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(-ang)); g.translate(cx, 0, cz); deform(g, (p) => { p.y += heightAt(p.x, p.z) - 0.1; }); b.add(g, 'leaf', 0x2e5222, {});
        for (let q = 0; q < l * 45; q++) { const lx = (rnd() - 0.5) * l, top = rnd() < 0.3, side = rnd() < 0.5 ? 1 : -1, ly = top ? H * 0.98 : rnd() * H * 0.95, lz = top ? (rnd() - 0.5) * 0.85 : side * 0.47; const lg = new THREE.PlaneGeometry(0.09, 0.13);
          if (top) lg.rotateX(-Math.PI / 2 + (rnd() - 0.5)); else { lg.rotateY(side > 0 ? 0 : Math.PI); lg.rotateX((rnd() - 0.5) * 0.9); } lg.rotateZ(rnd() * 3); lg.translate(lx, ly, lz); lg.applyMatrix4(new THREE.Matrix4().makeRotationY(-ang)); lg.translate(cx, 0, cz);
          const gy = heightAt(cx + Math.cos(ang) * lx, cz + Math.sin(ang) * lx) - 0.1; lg.translate(0, gy, 0); b.add(lg, 'leaf', mulHex(0x3e6e2c, 0.75 + rnd() * 0.5), {}); } } }
    segLine(postsAlong(o.points, 3, heightAt, o.closed));
  } else {
    const spacing = o.spacing ?? { picket: 2.0, rail: 2.6, iron: 2.2, barbed: 3.0 }[kind] ?? 2.2, P = postsAlong(o.points, spacing, heightAt, o.closed);
    const col = o.color ?? { picket: 0xf2efe8, iron: 0x1e1e1e }[kind] ?? 0xffffff;
    for (let i = 0; i < P.length; i++) { const p = P[i];
      if (kind === 'picket') { b.box(0.09, H + 0.25, 0.09, p.x, p.y + (H + 0.25) / 2 - 0.2, p.z, 'paintwood', col, { ry: -p.ang, r: 0.01 }); const cap = new THREE.ConeGeometry(0.075, 0.08, 4); cap.rotateY(Math.PI / 4 - p.ang); cap.translate(p.x, p.y + H + 0.09, p.z); b.add(cap, 'paintwood', col, {}); }
      else if (kind === 'rail') b.log(0.075, H + 0.35, p.x, p.y + (H + 0.35) / 2 - 0.3, p.z, { rz: 0, ry: rnd() * 3, bark: 'wood', color: 0xa89a88, endColor: 0xc8b8a0 });
      else if (kind === 'iron') { b.box(0.08, H + 0.2, 0.08, p.x, p.y + (H + 0.2) / 2 - 0.15, p.z, 'iron', col, { ry: -p.ang, r: 0.008 }); b.sphere(0.055, p.x, p.y + H + 0.1, p.z, 'iron', col, { seg: 10 }); }
      else b.box(0.1, H + 0.4, 0.1, p.x, p.y + (H + 0.4) / 2 - 0.35, p.z, 'wood', 0x9a8a78, { ry: -p.ang + rnd() * 0.3, r: 0.02, rz: (rnd() - 0.5) * 0.06 });
      if (i === P.length - 1) break; const q = P[i + 1];
      const rail = (h, w, t, mat, c) => b.beam([p.x, p.y + h, p.z], [q.x, q.y + h, q.z], t, w, mat, c);
      if (kind === 'picket') { rail(0.28, 0.08, 0.025, 'paintwood', col); rail(H - 0.22, 0.08, 0.025, 'paintwood', col); const L = Math.hypot(q.x - p.x, q.z - p.z), m = Math.floor(L / 0.13);
        for (let k = 1; k < m; k++) { const f = k / m, x = lerp(p.x, q.x, f), z = lerp(p.z, q.z, f), y = lerp(p.y, q.y, f) - 0.05, ht = H - 0.02 + (rnd() - 0.5) * 0.02; b.extrude([[-0.04, 0], [0.04, 0], [0.04, ht], [0, ht + 0.06], [-0.04, ht]], 0.02, x + Math.sin(p.ang) * 0.035, y, z - Math.cos(p.ang) * 0.035, 'paintwood', col, { ry: -p.ang, bevel: 0.003, j: 0.04 }); } }
      else if (kind === 'rail') { for (const h of [0.35, 0.75, H - 0.05]) { const sag = (rnd() - 0.5) * 0.05; b.tube([[p.x, p.y + h, p.z], [(p.x + q.x) / 2, (p.y + q.y) / 2 + h + sag, (p.z + q.z) / 2], [q.x, q.y + h + (rnd() - 0.5) * 0.04, q.z]], 0.045 + rnd() * 0.015, 'wood', 0xb8a890, { seg: 8, radial: 7 }); } }
      else if (kind === 'iron') { rail(0.12, 0.04, 0.04, 'iron', col); rail(H - 0.15, 0.04, 0.04, 'iron', col); const L = Math.hypot(q.x - p.x, q.z - p.z), m = Math.floor(L / 0.13);
        for (let k = 1; k < m; k++) { const f = k / m, x = lerp(p.x, q.x, f), z = lerp(p.z, q.z, f), y = lerp(p.y, q.y, f); b.cyl(0.011, 0.011, H, x, y + H / 2, z, 'iron', col, { seg: 6 }); const tip = new THREE.ConeGeometry(0.025, 0.09, 4); tip.translate(x, y + H + 0.04, z); b.add(tip, 'iron', col, {}); } }
      else { for (const h of [0.35, 0.7, 1.05]) { const A = [p.x, p.y + h, p.z], C = [q.x, q.y + h - 0.03, q.z], mid = [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2 - 0.04, (A[2] + C[2]) / 2]; b.tube([A, mid, C], 0.0035, 'steel', 0x8a8a84, { seg: 10, radial: 3 });
          const L = Math.hypot(q.x - p.x, q.z - p.z); for (let s = 0.3; s < L - 0.1; s += 0.35) { const f = s / L, x = lerp(p.x, q.x, f), z = lerp(p.z, q.z, f), y = lerp(A[1], C[1], f) - Math.sin(f * Math.PI) * 0.04; b.rod([x - 0.03, y - 0.03, z], [x + 0.03, y + 0.03, z], 0.002, 'steel', 0x8a8a84, { seg: 3, fine: true }); b.rod([x, y - 0.03, z - 0.03], [x, y + 0.03, z + 0.03], 0.002, 'steel', 0x8a8a84, { seg: 3, fine: true }); } } }
    }
    segLine(P);
  }
  const group = bake(ctx, parts, { ...o, name: 'lens-fence:' + kind });
  return { object: group, colliders, kind, dispose() { disposeGroup(group); } };
}

export function createBridge(o = {}) {
  lineWarn('createBridge', o);
  const ctx = context(o), heightAt = o.heightAt || (() => 0), kind = o.kind || 'wooden', W = o.width ?? (kind === 'rope' ? 1.4 : kind === 'steel' ? 6 : 3.2), rnd = rng32(o.seed ?? 11);
  const [ax, az, ay0] = P2(o.from), [bx, bz, by0] = P2(o.to), ay = ay0 ?? heightAt(ax, az) + 0.1, byy = by0 ?? heightAt(bx, bz) + 0.1;
  const L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx, ang = Math.atan2(tz, tx);
  const sag = kind === 'rope' ? L * 0.07 : 0, arch = kind === 'stone' ? Math.min(1.2, L * 0.04) : kind === 'wooden' ? L * 0.025 : 0;
  const deckY = (t) => lerp(ay, byy, t) - sag * Math.sin(Math.PI * t) + arch * Math.sin(Math.PI * t);
  const P = (t, f, dy = 0) => [ax + tx * L * t + nx * W * f, deckY(t) + dy, az + tz * L * t + nz * W * f];
  const { b, parts } = maker(rnd, 1, o); const wood = 0x9a8068, colliders = [];
  const n = Math.max(2, Math.ceil(L / 0.2));
  if (kind === 'wooden' || kind === 'rope') {
    for (let i = 0; i <= n; i++) { const t = i / n; if (kind === 'rope' && rnd() < 0.04 && i > 2 && i < n - 2) continue; const [x, y, z] = P(t, 0); const t2 = Math.min(1, t + 0.01), slope = Math.atan2(deckY(t2) - deckY(t), L * 0.01);
      b.box(0.17, 0.045, W * (kind === 'rope' ? rnd() * 0.08 + 0.92 : 1), x, y, z, 'planks', b.pick(WOODT), { ry: -ang, rz: slope, r: 0.008, j: 0.14 }); }
    if (kind === 'wooden') {
      for (const f of [-0.45, 0.45]) { const pts = []; for (let i = 0; i <= 16; i++) pts.push(P(i / 16, f, -0.12)); for (let i = 0; i < 16; i++) b.beam(pts[i], pts[i + 1], 0.12, 0.22, 'wood', wood); }
      const np = Math.max(2, Math.round(L / 1.6)); for (let i = 0; i <= np; i++) { const t = i / np; for (const s of [-1, 1]) { const [x, y, z] = P(t, s * 0.5); b.box(0.1, 1.1, 0.1, x, y + 0.53, z, 'wood', wood, { ry: -ang, r: 0.012 }); } }
      for (const s of [-1, 1]) for (const h of [0.5, 1.05]) { for (let i = 0; i < np; i++) b.beam(P(i / np, s * 0.5, h), P((i + 1) / np, s * 0.5, h), 0.07, 0.1, 'wood', wood); }
      const nPier = Math.max(0, Math.round(L / 5) - 1); for (let i = 1; i <= nPier; i++) { const t = i / (nPier + 1); for (const s of [-0.42, 0.42]) { const [x, y, z] = P(t, s); const g = heightAt(x, z); if (y - g < 0.5) continue; b.log(0.13, y - g + 0.6, x, (y + g - 0.6) / 2 - 0.15, z, { rz: 0, bark: 'wood', color: 0x8a7a68 }); }
        const [x1, y1, z1] = P(t, -0.42), [x2, , z2] = P(t, 0.42), g = Math.max(heightAt(x1, z1), heightAt(x2, z2)); if (y1 - g > 1.5) { b.beam([x1, y1 - 0.3, z1], [x2, g + 0.3, z2], 0.08, 0.12, 'wood', wood); b.beam([x2, y1 - 0.3, z2], [x1, g + 0.3, z1], 0.08, 0.12, 'wood', wood); } }
    } else {
      const rope = 0xc8b490, m = 24; for (const s of [-1, 1]) { for (const h of [0, 1.0]) { const pts = []; for (let i = 0; i <= m; i++) { const t = i / m; const p = P(t, s * 0.52, h); if (h > 0) p[1] = lerp(ay, byy, t) + 1.15 - sag * 0.8 * Math.sin(Math.PI * t); pts.push(p); } b.tube(pts, 0.022, 'burlap', rope, { seg: 80, radial: 6 }); }
        for (let i = 1; i < m; i++) { const t = i / m, A = P(t, s * 0.52, 0), top = lerp(ay, byy, t) + 1.15 - sag * 0.8 * Math.sin(Math.PI * t); b.rod(A, [A[0], top, A[2]], 0.008, 'burlap', rope, { seg: 4 }); } }
      for (const t of [0, 1]) for (const s of [-1, 1]) { const [x, y, z] = P(t + (t ? 0.01 : -0.01), s * 0.62); b.log(0.11, 1.9, x, y + 0.55, z, { rz: 0, bark: 'bark' }); }
    }
  } else if (kind === 'stone') {
    const sc = o.color ?? 0xd8d0c0, spans = Math.max(1, Math.round(L / 9)), pierW = 1.2, spanL = (L - pierW * (spans - 1)) / spans, top = Math.max(ay, byy) + arch;
    const base = (x, z) => heightAt(x, z) - 0.5;
    for (let k = 0; k < spans; k++) { const t0 = (k * (spanL + pierW)) / L, t1 = t0 + spanL / L, tm = (t0 + t1) / 2, R = spanL / 2, cx = ax + tx * L * tm, cz = az + tz * L * tm, spring = Math.max(base(cx, cz) + 0.6, top - R - 0.7);
      const nv = Math.max(9, Math.round(Math.PI * R / 0.45)); for (let i = 0; i < nv; i++) { const a0 = Math.PI - i / nv * Math.PI, a1 = Math.PI - (i + 1) / nv * Math.PI, ro = R + 0.55;
        const shp = [[Math.cos(a0) * R, Math.sin(a0) * R], [Math.cos(a1) * R, Math.sin(a1) * R], [Math.cos(a1) * ro, Math.sin(a1) * ro], [Math.cos(a0) * ro, Math.sin(a0) * ro]];
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(shp.map((p) => new THREE.Vector2(p[0], p[1]))), { depth: W, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }); g.translate(0, 0, -W / 2); g.rotateY(-ang); g.translate(cx, spring, cz); b.add(g, 'stone', mulHex(sc, 0.85 + rnd() * 0.2), {}); }
      for (const s of [-1, 1]) { const shp = [[-R - 0.01, 0], [-R - 0.01, top - spring + 0.05], [R + 0.01, top - spring + 0.05], [R + 0.01, 0]]; const hole = []; for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI; hole.push([Math.cos(a) * (R + 0.5), Math.sin(a) * (R + 0.5)]); }
        const sh = new THREE.Shape([...shp.map((p) => new THREE.Vector2(p[0], p[1]))]); const fill = new THREE.Shape([new THREE.Vector2(-R - 0.01, 0), ...hole.reverse().map((p) => new THREE.Vector2(p[0], p[1])), new THREE.Vector2(R + 0.01, 0), new THREE.Vector2(R + 0.01, top - spring + 0.05), new THREE.Vector2(-R - 0.01, top - spring + 0.05)]); sh.curves.length = 0;
        const g = new THREE.ExtrudeGeometry(fill, { depth: 0.5, bevelEnabled: false, curveSegments: 4 }); g.translate(0, 0, s > 0 ? W / 2 - 0.5 : -W / 2); g.rotateY(-ang); g.translate(cx, spring, cz); b.add(g, 'stone', sc, {}); }
      if (k < spans - 1) { const tp = t1 + pierW / L / 2, px = ax + tx * L * tp, pz = az + tz * L * tp, g0 = base(px, pz); b.box(pierW + 0.3, top - g0, W + 0.4, px, (top + g0) / 2, pz, 'stone', mulHex(sc, 0.92), { ry: -ang, r: 0.04 }); const cw = new THREE.CylinderGeometry(0.01, (W + 0.4) / 2, 1.2, 4, 1); }
    }
    for (const t of [0, 1]) { const px = ax + tx * L * (t ? 1.02 : -0.02), pz = az + tz * L * (t ? 1.02 : -0.02), g0 = base(px, pz); b.box(1.6, top - g0, W + 0.6, px, (top + g0) / 2, pz, 'stone', mulHex(sc, 0.92), { ry: -ang, r: 0.04 }); }
    const deck = []; for (let i = 0; i <= 12; i++) deck.push([ax + tx * L * i / 12, az + tz * L * i / 12]);
    b.box(L + 1.6, 0.25, W, ax + tx * L / 2, top - 0.0, az + tz * L / 2, 'cobble', 0xffffff, { ry: -ang, r: 0.02 });
    for (const s of [-1, 1]) masonry(b, [[ax - tx * 0.8 + nx * (W / 2 - 0.2) * s, az - tz * 0.8 + nz * (W / 2 - 0.2) * s], [bx + tx * 0.8 + nx * (W / 2 - 0.2) * s, bz + tz * 0.8 + nz * (W / 2 - 0.2) * s]], { y0: top + 0.12, h: 0.75, t: 0.4, bl: 0.5, bh: 0.25, color: sc, core: true });
    for (const s of [-1, 1]) b.box(L + 1.6, 0.1, 0.5, ax + tx * L / 2 + nx * (W / 2 - 0.2) * s, top + 0.92, az + tz * L / 2 + nz * (W / 2 - 0.2) * s, 'stone', mulHex(sc, 1.05), { ry: -ang, r: 0.03 });
    colliders.push({ type: 'box', size: [L + 1.6, 0.3, W], position: [ax + tx * L / 2, top - 0.05, az + tz * L / 2], rotation: -ang, tag: 'bridge' });
    for (const s of [-1, 1]) colliders.push({ type: 'box', size: [L + 1.6, 1, 0.45], position: [ax + tx * L / 2 + nx * (W / 2 - 0.2) * s, top + 0.6, az + tz * L / 2 + nz * (W / 2 - 0.2) * s], rotation: -ang, tag: 'bridge' });
    const group = bake(ctx, parts, { ...o, name: 'lens-bridge:stone' });
    return { object: group, colliders, kind, deckAt: (x, z) => { const u = ((x - ax) * tx + (z - az) * tz) / L, v = (x - ax) * nx + (z - az) * nz; return u >= -0.03 && u <= 1.03 && Math.abs(v) < W / 2 ? top + 0.125 : null; }, dispose() { disposeGroup(group); } };
  } else {
    const c = o.color ?? 0x5a6a78, H = Math.min(4.5, Math.max(2.5, L * 0.12)), panels = Math.max(3, Math.round(L / 4));
    b.box(L, 0.3, W, ax + tx * L / 2, (ay + byy) / 2 - 0.15, az + tz * L / 2, 'concrete', 0xffffff, { ry: -ang, rz: Math.atan2(byy - ay, L), r: 0.02 }); b.box(L, 0.02, W - 1.2, ax + tx * L / 2, (ay + byy) / 2 + 0.01, az + tz * L / 2, 'flat', 0x2e2e2e, { ry: -ang, rz: Math.atan2(byy - ay, L), r: 0 });
    for (const s of [-1, 1]) { const f = s * 0.5; b.beam(P(0, f, -0.2), P(1, f, -0.2), 0.3, 0.5, 'paint', c); b.beam(P(0.5 / panels, f, H), P(1 - 0.5 / panels, f, H), 0.3, 0.35, 'paint', c);
      for (let i = 0; i <= panels; i++) { const t = i / panels, tt = clamp(t, 0.5 / panels, 1 - 0.5 / panels); b.beam(P(t, f, 0.05), P(tt, f, H), 0.2, 0.2, 'paint', c); if (i < panels) { const t2 = (i + 1) / panels; b.beam(P(i % 2 ? t : t2, f, 0.05), P(clamp(i % 2 ? t2 : t, 0.5 / panels, 1 - 0.5 / panels), f, H), 0.14, 0.14, 'paint', c); } }
      b.beam(P(0, f * 0.92, 1.0), P(1, f * 0.92, 1.0), 0.06, 0.06, 'steel', 0xcccccc); }
    for (let i = 1; i < panels; i++) b.beam(P(i / panels, -0.5, H), P(i / panels, 0.5, H), 0.16, 0.16, 'paint', c);
    for (const t of [0, 1]) { const px = ax + tx * L * (t ? 1 : 0), pz = az + tz * L * (t ? 1 : 0), y = t ? byy : ay; b.box(1.6, y - heightAt(px, pz) + 1.0, W + 1, px, (y + heightAt(px, pz) - 1.0) / 2 - 0.15, pz, 'concrete', 0xffffff, { ry: -ang, r: 0.03 }); }
  }
  const group = bake(ctx, parts, { ...o, name: 'lens-bridge:' + kind });
  for (let i = 0; i < 8; i++) { const t0 = i / 8, t1 = (i + 1) / 8, A = P(t0, 0), B = P(t1, 0); colliders.push({ type: 'box', size: [L / 8 + 0.05, 0.25, W], position: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2 - 0.1, (A[2] + B[2]) / 2], rotation: -ang, tag: 'bridge' }); }
  for (const s of [-1, 1]) { const A = P(0, s * 0.5), B = P(1, s * 0.5); colliders.push({ type: 'box', size: [L, 1.2, 0.12], position: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2 + 0.6, (A[2] + B[2]) / 2], rotation: -ang, tag: 'bridge-rail' }); }
  return { object: group, colliders, kind, deckAt: (x, z) => { const u = ((x - ax) * tx + (z - az) * tz) / L, v = (x - ax) * nx + (z - az) * nz; return u >= 0 && u <= 1 && Math.abs(v) < W / 2 ? deckY(u) + 0.03 : null; }, dispose() { disposeGroup(group); } };
}

export function createDock(o = {}) {
  const ctx = context(o), heightAt = o.heightAt || (() => -3), rnd = rng32(o.seed ?? 13), kind = o.kind || 'wood';
  const [px, pz] = P2(o.position || [0, 0]), hd = o.heading ?? 0, L = o.length ?? 18, W = o.width ?? 3.2, wl = o.waterLevel ?? 0;
  const tx = Math.cos(hd), tz = Math.sin(hd), nx = -tz, nz = tx, deck = Math.max(wl + 1.1, heightAt(px, pz) + 0.25);
  const at = (s, f) => [px + tx * s + nx * W * f, pz + tz * s + nz * W * f];
  const { b, parts } = maker(rnd, 1, o); const extras = [];
  if (kind === 'stone') { const pts = [at(0, -0.5), at(L, -0.5), at(L, 0.5), at(0, 0.5)]; masonry(b, pts, { y0: Math.min(...pts.map(([x, z]) => heightAt(x, z))) - 0.3, h: deck - Math.min(...pts.map(([x, z]) => heightAt(x, z))) + 0.3, t: 0.6, bl: 0.6, bh: 0.32, color: 0xd8d0c0, core: false });
    b.box(L, 0.2, W, px + tx * L / 2, deck + 0.1, pz + tz * L / 2, 'cobble', 0xffffff, { ry: -hd, r: 0.02 }); b.box(L, 2, W - 0.8, px + tx * L / 2, deck - 1, pz + tz * L / 2, 'stone', 0x8a8478, { ry: -hd, r: 0 }); }
  else {
    const m = Math.ceil(L / 0.18); for (let i = 0; i < m; i++) { const s = (i + 0.5) * L / m, [x, z] = at(s, 0); b.box(0.16, 0.045, W * (0.98 + rnd() * 0.04), x, deck, z, 'planks', b.pick(WOODT), { ry: -hd, r: 0.006, j: 0.14 }); }
    for (const f of [-0.42, 0, 0.42]) { const [x0, z0] = at(0, f), [x1, z1] = at(L, f); b.beam([x0, deck - 0.12, z0], [x1, deck - 0.12, z1], 0.12, 0.2, 'wood', 0x7a6858); }
    const np = Math.max(2, Math.round(L / 2.6)); for (let i = 0; i <= np; i++) { const s = i / np * L; for (const f of [-0.52, 0.52]) { const [x, z] = at(s, f), g = Math.min(heightAt(x, z), wl - 0.5), h = deck - g + 0.5; b.log(0.15, h + 0.3, x, g - 0.3 + h / 2 + 0.15, z, { rz: 0, bark: 'wood', color: 0x7a6a5a, ry: rnd() * 3, vc: undefined });
        if (wl > g) b.cyl(0.162, 0.162, 0.35, x, wl + 0.05, z, 'mud', 0x3a4a2a, { seg: 10, open: true }); }
      const [x1, z1] = at(s, -0.52), [x2, z2] = at(s, 0.52); b.beam([x1, deck - 0.25, z1], [x2, wl - 0.2, z2], 0.08, 0.14, 'wood', 0x6a5a4a); b.beam([x1, deck - 0.22, z1], [x2, deck - 0.22, z2], 0.1, 0.16, 'wood', 0x6a5a4a); }
    for (let k = 0; k < 6; k++) { const [x, z] = at(L - 0.4 - k * 0.0, 0.53); b.box(0.5, 0.04, 0.05, x + nx * 0.02, deck - 0.4 - k * 0.32, z + nz * 0.02, 'steel', 0xb8b8b0, { ry: -hd + Math.PI / 2, r: 0.01 }); } for (const s of [-0.3, 0.3]) { const [x, z] = at(L - 0.4 + s * 0, 0.54); b.rod([x + tx * s, deck + 0.9, z + tz * s], [x + tx * s, deck - 2.2, z + tz * s], 0.02, 'steel', 0xb8b8b0); }
  }
  for (const [s, f] of [[L * 0.25, 0.46], [L * 0.6, -0.46], [L * 0.95, 0.46], [L * 0.95, -0.46]]) { const pr = createProp('mooring_bollard', { ...o, renderer: ctx.renderer, variant: kind === 'stone' ? 0 : 0, lights: false }); const [x, z] = at(s, f); pr.object.position.set(x, deck + 0.02, z); pr.object.rotation.y = -hd; extras.push(pr); }
  if (o.lamps !== false) { const pr = createProp('lamp_post', { ...o, renderer: ctx.renderer, variant: 2 }); const [x, z] = at(L - 0.3, -0.42); pr.object.position.set(x, deck + 0.02, z); pr.object.rotation.y = -hd + Math.PI; extras.push(pr); }
  if (o.dressing !== false) { const rc = createProp('rope_coil', { ...o, renderer: ctx.renderer, variant: 0, seed: 2 }); const [x, z] = at(L * 0.4, 0.3); rc.object.position.set(x, deck + 0.03, z); extras.push(rc);
    for (let i = 0; i < 2; i++) { const cr = createProp(i ? 'barrel' : 'crate', { ...o, renderer: ctx.renderer, seed: 4 + i }); const [x2, z2] = at(L * 0.15 + i * 0.9, -0.3); cr.object.position.set(x2, deck + 0.03, z2); cr.object.rotation.y = rnd() * 3; extras.push(cr); } }
  const group = bake(ctx, parts, { ...o, scene: null, name: 'lens-dock' }); for (const e of extras) group.add(e.object); if (o.scene) o.scene.add(group);
  const colliders = [{ type: 'box', size: [L, 0.3, W], position: [px + tx * L / 2, deck - 0.1, pz + tz * L / 2], rotation: -hd, tag: 'dock' }]; for (const e of extras) { e.object.updateMatrixWorld(true); for (const h of e.colliders) colliders.push(hintToWorld(h, e.object.matrixWorld, e.object.rotation.y, 1)); }
  return { object: group, colliders, deckHeight: deck, props: extras, deckAt: (x, z) => { const u = (x - px) * tx + (z - pz) * tz, v = (x - px) * nx + (z - pz) * nz; return u >= 0 && u <= L && Math.abs(v) < W / 2 ? deck + 0.03 : null; },
    update(dt, camera) { for (const e of extras) e.update(dt, camera); }, dispose() { extras.forEach((e) => e.dispose()); disposeGroup(group); } };
}

export function createStairs(o = {}) {
  lineWarn('createStairs', o);
  const ctx = context(o), heightAt = o.heightAt || (() => 0), kind = o.kind || 'stone', W = o.width ?? 1.6, rnd = rng32(o.seed ?? 17);
  const [ax, az, ay0] = P2(o.from), [bx, bz, by0] = P2(o.to), ay = ay0 ?? heightAt(ax, az), byy = by0 ?? heightAt(bx, bz);
  const run = Math.hypot(bx - ax, bz - az), rise = byy - ay, n = Math.max(1, Math.ceil(Math.abs(rise) / (o.riser ?? 0.17))), tx = (bx - ax) / run, tz = (bz - az) / run, nx = -tz, nz = tx, ang = Math.atan2(tz, tx), step = run / n;
  const { b, parts } = maker(rnd, 1, o); const colliders = [];
  for (let i = 0; i < n; i++) { const s = (i + 0.5) * step, x = ax + tx * s, z = az + tz * s, top = ay + rise * (i + 1) / n, g = Math.min(heightAt(x, z), heightAt(x + nx * W / 2, z + nz * W / 2), heightAt(x - nx * W / 2, z - nz * W / 2)) - 0.25;
    if (kind === 'stone') { b.box(step + 0.06, top - g, W * (0.98 + rnd() * 0.04), x, (top + g) / 2, z, 'stone', mulHex(0xe0d8c8, 0.85 + rnd() * 0.2), { ry: -ang, r: 0.03, j: 0.08 }); }
    else if (kind === 'wood') { b.box(step + 0.04, 0.05, W, x, top - 0.025, z, 'planks', b.pick(WOODT), { ry: -ang, r: 0.008, j: 0.1 }); }
    else { b.log(0.08, W, x + tx * step * 0.5, top - 0.08, z + tz * step * 0.5, { ry: -ang + Math.PI / 2, rz: Math.PI / 2, bark: 'bark' }); b.box(step, top - g - 0.1, W * 0.95, x, (top + g) / 2 - 0.05, z, 'mud', 0xffffff, { ry: -ang, r: 0.02 }); }
    colliders.push({ type: 'box', size: [step + 0.02, Math.max(0.1, top - g), W], position: [x, (top + g) / 2, z], rotation: -ang, tag: 'stairs' }); }
  if (kind === 'wood') { for (const s of [-1, 1]) { const A = [ax + nx * W * 0.5 * s, ay - 0.05, az + nz * W * 0.5 * s], B = [bx + nx * W * 0.5 * s, byy - 0.05, bz + nz * W * 0.5 * s]; b.beam(A, B, 0.06, 0.25, 'wood', 0x8a7058);
      const np = Math.max(1, Math.round(run / 1.8)); for (let i = 0; i <= np; i++) { const f = i / np, x = lerp(A[0], B[0], f), z = lerp(A[2], B[2], f), y = lerp(A[1], B[1], f); b.box(0.09, 1.05, 0.09, x, y + 0.5, z, 'wood', 0x8a7058, { ry: -ang, r: 0.01 }); const gy = heightAt(x, z); if (y - gy > 0.4) b.box(0.09, y - gy + 0.2, 0.09, x, (y + gy) / 2 - 0.1, z, 'wood', 0x7a6048, { ry: -ang, r: 0.01 }); }
      b.beam([A[0], A[1] + 1.0, A[2]], [B[0], B[1] + 1.0, B[2]], 0.07, 0.07, 'wood', 0x9a8068); } }
  if (kind === 'stone' && o.walls !== false) for (const s of [-1, 1]) { for (let i = 0; i < n; i++) { const s0 = (i + 0.5) * step, x = ax + tx * s0 + nx * (W / 2 + 0.18) * s, z = az + tz * s0 + nz * (W / 2 + 0.18) * s, top = ay + rise * (i + 1) / n + 0.45, g = heightAt(x, z) - 0.25; b.box(step + 0.02, top - g, 0.36, x, (top + g) / 2, z, 'stone', 0xd8d0c0, { ry: -ang, r: 0.03, j: 0.1 }); } }
  const group = bake(ctx, parts, { ...o, name: 'lens-stairs:' + kind });
  return { object: group, colliders, steps: n, dispose() { disposeGroup(group); } };
}

export function createRetainingWall(o = {}) {
  lineWarn('createRetainingWall', o);
  const ctx = context(o), heightAt = o.heightAt || (() => 0), kind = o.kind || 'stone', H = o.height ?? 1.6, rnd = rng32(o.seed ?? 19);
  const pts = (o.points || []).map(P2), { b, parts } = maker(rnd, 1, o), colliders = []; let tot = 0; const lens = [];
  for (let i = 0; i < pts.length - 1; i++) { const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); lens.push(L); tot += L; }
  const at = (u) => { let s = u * tot; for (let i = 0; i < lens.length; i++) { if (s <= lens[i] || i === lens.length - 1) { const f = clamp(s / lens[i], 0, 1); return [lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)]; } s -= lens[i]; } return pts[0]; };
  if (kind === 'stone') masonry(b, pts.map(([x, z]) => [x, z]), { h: H + 0.3, t: 0.6, bl: 0.5, bh: 0.28, mat: 'stone', color: o.color ?? 0xffffff, r: 0.05, gap: 0.03, j: 0.2, yAt: (u) => { const [x, z] = at(u); return heightAt(x, z) - 0.3; } });
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], c = pts[i + 1], L = lens[i], ang = Math.atan2(c[1] - a[1], c[0] - a[0]), n = Math.max(1, Math.ceil(L / (kind === 'concrete' ? 2.5 : 1.2)));
    for (let k = 0; k < n; k++) { const f = (k + 0.5) / n, x = lerp(a[0], c[0], f), z = lerp(a[1], c[1], f), g = heightAt(x, z), l = L / n;
      if (kind === 'concrete') { b.box(l - 0.02, H + 0.4, 0.35, x, g + H / 2 - 0.2, z, 'concrete', 0xffffff, { ry: -ang, r: 0.01 }); b.box(l, 0.1, 0.45, x, g + H + 0.05, z, 'concrete', 0xe8e4dc, { ry: -ang, r: 0.02 }); }
      else if (kind === 'timber') { for (let r = 0; r * 0.2 < H + 0.2; r++) b.box(l + 0.02, 0.19, 0.22, x, g - 0.2 + r * 0.2 + 0.1, z, 'wood', b.pick([0x8a7058, 0x7a6048, 0x9a8068]), { ry: -ang, r: 0.02, j: 0.1 }); for (const e of [-0.5, 0.5]) b.box(0.15, H + 0.5, 0.15, x + Math.cos(ang) * l * e, g + H / 2 - 0.1, z + Math.sin(ang) * l * e, 'wood', 0x6a5040, { ry: -ang, r: 0.02 }); }
      else if (kind === 'gabion') { for (let r = 0; r * 0.5 < H; r++) { const y = g - 0.1 + r * 0.5 + 0.25; b.box(l - 0.02, 0.48, 0.5, x, y, z, 'net', 0xb8b8b0, { ry: -ang, r: 0, atlas: [0, 0, l * 6, 3] }); for (let q = 0; q < l * 9; q++) b.rock(0.09 + rnd() * 0.06, x + Math.cos(ang) * (rnd() - 0.5) * (l - 0.15) + Math.sin(ang) * 0.23, y + (rnd() - 0.5) * 0.36, z + Math.sin(ang) * (rnd() - 0.5) * (l - 0.15) - Math.cos(ang) * 0.23, 'stone', mulHex(0xd8d0c0, 0.7 + rnd() * 0.4), { flat: 0.8 }); b.box(l - 0.06, 0.44, 0.44, x, y, z, 'stone', 0x6a6458, { ry: -ang, r: 0.05 }); } }
      else if (kind === 'stone') { const [cx, cz] = [x, z]; b.box(l + 0.02, 0.12, 0.7, cx, heightAt(cx, cz) - 0.3 + H + 0.3 + 0.06, cz, 'stone', 0xd8d0c0, { ry: -ang, r: 0.03 }); }
      colliders.push({ type: 'box', size: [l, H + 0.4, 0.6], position: [x, g + H / 2 - 0.1, z], rotation: -ang, tag: 'wall' }); } }
  const group = bake(ctx, parts, { ...o, name: 'lens-retaining:' + kind });
  return { object: group, colliders, kind, dispose() { disposeGroup(group); } };
}
