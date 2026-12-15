/**
 * lens-graphics/kit.js: believable hard-surface objects, props, buildings and whole towns built from code, for three.js r160 and later.
 *
 * Shape helpers (lathe, bevelled extrude, rounded box, pipe along a curve; all with UVs in metres so textures keep real scale), detail helpers (greebles: bolts,
 * vents, hatches, ports, cables, plates scattered on any surface by density, instanced; panel seams with rivets; metal edge trims) and generators: buildings in
 * four styles with lit windows at night, towns on a grid or organic street plan (roads, kerbs, markings, street lamps with light pools, parked cars, props),
 * walls with a gate, fences, crates, barrels, containers, cars, lamp posts, noise-displaced rocks and cliffs, a pier, buoys, a lighthouse with a turning lamp,
 * tanks, scaffolds and lattice towers / gantries. Everything is merged or instanced (a whole town is about 60-100 meshes; a street view measured 279 draw calls with shadows and post effects) and every generator also returns
 * collider hints for physics. Materials come from materials.js (procedural PBR, soot, dirt, weather).
 *
 *   import { createKit } from 'lens-graphics/kit.js';
 *   const kit = createKit({ renderer, scene, sky });                 // sky (optional) drives the night factor: windows and lamps come on at dusk
 *   const town = kit.town({ area: 160, roads: 'grid', density: 0.7 }); scene.add(town.object);
 *   physics.addStatic(town.colliders);                                // [{ type: 'box', size: [x,y,z], position: [x,y,z], rotation: yRadians }, ...]
 *   const lh = kit.lighthouse({ height: 22 }); lh.object.position.set(80, 0, -40); scene.add(lh.object);
 *   const hull = new THREE.Mesh(kit.roundedBox(3, 1, 2, 0.08), kit.material('hull'));
 *   hull.add(kit.greebles(hull, { density: 30 }).object); kit.panelLines(hull, { size: 0.5 }); hull.add(kit.trim(hull).object);
 *   // every frame:
 *   kit.update(dt);                                                    // turns lighthouse lamps, blinks buoys, follows the sky's night
 *
 * createKit options: renderer (required unless materials given), scene (optional: lights from town/lighthouse go there), materials (a createMaterials object,
 *   made if missing), sky (createSky result: night follows the sun), seed (1), night (0..1 when no sky, 0).
 * Shape helpers -> BufferGeometry: lathe(profile [[r, y], ...], { segments: 32 }), extrude(shape | [[x, y], ...], { depth: 0.2, bevel: 0.02, segments: 3 }),
 *   roundedBox(w, h, d, radius = 0.03, segments = 3), pipe(points | Curve, { radius: 0.05, segments: 64, radial: 10 }), box(w, h, d) (metre UVs), meters(geometry, su, sv).
 * Detail: greebles(mesh, { density: items per m² 20, size: 0.1, kinds: ['bolt','vent','hatch','port','cable','plate','box'], seed, normalFilter: null | (n) => bool })
 *   -> { object } (child-ready, local to the mesh); panelLines(mesh, { size: 0.5, rivets: true }) swaps in the same lens material with seams;
 *   trim(mesh, { width: 0.025, angle: 30, material: 'steel' }) -> { object } edge strips.
 * Generators (each -> { object, colliders, update?(dt) }): building({ width: 12, depth: 10, floors: 4, style: 'modern' | 'brick' | 'medieval' | 'industrial', lit: 0.35, seed }),
 *   town({ area: 160 (or [w, d]), roads: 'grid' | 'organic', density: 0.6, styles, block: 46, lamps: true, cars: true, props: true, maxLights: 8, focus: Vector3, lod: { chunk: 100, distance: 220 } | false, seed }),
 *   wall(points [[x,z],...], { height: 6, thickness: 1.6, crenellations: true, gate: segment index | -1 }), fence(points, { height: 1.2, style: 'picket' | 'rail' | 'iron' }),
 *   props(kind, placements [{ position: [x,y,z], rotation: y, scale, color }], opts) for kind crate | barrel | container | car | lamp | bollard | ac,
 *   rocks({ count: 20, area: 30 | positions, size: [0.4, 2.2], seed }), rock({ size: 1, seed, detail: 4 }) -> geometry, cliff({ width: 40, height: 16, depth: 10, seed }),
 *   pier({ length: 30, width: 4, height: 1.6 }), buoy({ color }), lighthouse({ height: 22 }), tank({ radius: 4, height: 8 }), scaffold({ width: 8, height: 10, depth: 1.4 }),
 *   tower({ height: 30, base: 6, top: 1.6 }), gantry({ span: 24, height: 14, depth: 6 }).
 * Collider hints are in the returned object's own frame (a town at the origin: world); colliderMeshes(colliders) -> Group of invisible box/cylinder/sphere meshes
 *   to parent beside the object and hand to physics.add(group).
 * Also: material(key) (the kit's tuned lens materials: hull, brick, plaster, concrete, stone, timber, planks, corrugated, steel, metal_dark, rubber, glass ...;
 *   another name is understood with a warning: 'brass', 'wood_dark', 'old brick', 'red plastic'),
 *   setNight(k), update(dt), night, materials, dispose().
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { createMaterials, materialColor } from './materials.js';

// ---------- small tools ----------
function rng(seed) { let a = (seed * 2654435761) >>> 0 || 1; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function h3(x, y, z, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(s | 0, 1911520717); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn3(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t; const H = (i, j, k) => h3(xi + i, yi + j, zi + k, s);
  return L(L(L(H(0, 0, 0), H(1, 0, 0), fx), L(H(0, 1, 0), H(1, 1, 0), fx), fy), L(L(H(0, 0, 1), H(1, 0, 1), fx), L(H(0, 1, 1), H(1, 1, 1), fx), fy), fz);
}
function fbm3(x, y, z, s, oct = 4) { let t = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { t += a * vn3(x, y, z, s + i * 17); n += a; x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; } return t / n; }
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const M4 = () => new THREE.Matrix4();
const UP = V(0, 1, 0);
function place(x, y, z, ry = 0, sx = 1, sy = sx, sz = sx) { return M4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, ry), V(sx, sy, sz)); }
function meters(g, su, sv) { const uv = g.attributes.uv; if (!uv) return g; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); uv.needsUpdate = true; return g; }
function box(w, h, d) { // BoxGeometry with UVs in metres on every face (faces: +x, -x, +y, -y, +z, -z)
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv; const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  return g;
}
function cyl(rt, rb, h, seg = 16, open = false) { const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); return meters(g, Math.PI * 2 * Math.max(rt, rb), h); }
function clean(g) { // position + normal + uv, non-indexed: every bucket merges
  let o = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv'].includes(k)) o.deleteAttribute(k);
  if (!o.attributes.normal) o.computeVertexNormals();
  if (!o.attributes.uv) o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(o.attributes.position.count * 2), 2));
  o.clearGroups(); return o;
}
function at(g, m) { const o = clean(g); if (m) o.applyMatrix4(m); return o; }
function between(a, b, r) { // a unit cylinder's matrix stretched from a to b
  const d = V().subVectors(b, a); const len = d.length();
  return M4().compose(V().addVectors(a, b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), V(r, len, r));
}

// a bag of geometries keyed by material, merged into one mesh per material
class Bucket {
  constructor() { this.m = new Map(); }
  add(key, g, m) { if (!this.m.has(key)) this.m.set(key, []); this.m.get(key).push(at(g, m)); return this; }
  build(mat, shadows = true) {
    const grp = new THREE.Group();
    for (const [k, list] of this.m) { if (!list.length) continue; const g = mergeGeometries(list, false); list.forEach((x) => x.dispose()); g.computeBoundingSphere(); const mesh = new THREE.Mesh(g, mat(k)); mesh.castShadow = shadows; mesh.receiveShadow = true; mesh.name = k; grp.add(mesh); }
    this.m.clear(); return grp;
  }
}

export function createKit(opts = {}) {
  const o = { seed: 1, night: 0, ...opts };
  const mats = o.materials || createMaterials({ renderer: o.renderer });
  const animated = new Set(); const nightU = { value: o.night };
  const nightListeners = [];

  // ---------- materials tuned for the kit (all lens materials: real-scale textures, soot, dirt, weather) ----------
  const MK = {
    brick: ['brick', { mapping: 'meters', soot: 0.55, dirt: 0.45, grime: 0.6 }], brick_dark: ['brick', { mapping: 'meters', color: 0x5e3326, soot: 0.6, dirt: 0.4, seed: 3 }],
    plaster: ['plaster', { mapping: 'meters', soot: 0.6, dirt: 0.5 }], plaster_warm: ['plaster', { mapping: 'meters', color: 0xd9c49a, soot: 0.55, dirt: 0.5, seed: 2 }],
    concrete: ['concrete', { mapping: 'meters', soot: 0.5, dirt: 0.5 }], concrete_light: ['concrete', { mapping: 'meters', color: 0xb9b4aa, soot: 0.45, dirt: 0.4, seed: 5 }],
    stone: ['stone', { mapping: 'meters', dirt: 0.5, soot: 0.3, scale: 0.5 }], stone_world: ['stone', { mapping: 'world', dirt: 0.35, grime: 0.7 }], cliff: ['stone', { mapping: 'world', scale: 4, grime: 0.8, dirt: 0.2, seed: 4, color: 0x8a8070, color2: 0x4a443c }],
    timber: ['wood', { mapping: 'meters', color: 0x3a281a, color2: 0x140c06, dirt: 0.3 }], wood: ['wood', { mapping: 'meters', dirt: 0.3 }], wood_wet: ['wood', { mapping: 'meters', color: 0x4a3a2a, color2: 0x1a140c, dirt: 0.8, groundY: 0.3 }],
    planks: ['planks', { mapping: 'meters', dirt: 0.4 }], crate: ['wood', { mapping: 'meters', color: 0xa8875a, color2: 0x5a4028, dirt: 0.5, seed: 13 }], door: ['wood', { mapping: 'meters', color: 0x4a2a18, color2: 0x1c0e06, dirt: 0.4, seed: 14 }],
    roof_tiles: ['roof_tiles', { mapping: 'meters', soot: 0.3, dirt: 0.1 }], roof_slate: ['roof_tiles', { mapping: 'meters', color: 0x3a3e44, color2: 0x4a5a2a, seed: 6 }],
    roof_flat: ['asphalt', { mapping: 'meters', dirt: 0.3, grime: 0.6 }], corrugated: ['corrugated', { mapping: 'meters', wear: 0.55, soot: 0.35, dirt: 0.5 }],
    corrugated_white: ['corrugated', { mapping: 'meters', color: 0xe6e3dc, wear: 0.45, dirt: 0.4, seed: 7 }],
    steel: ['metal_brushed', { mapping: 'meters', dirt: 0.2 }], metal_dark: ['metal_painted', { mapping: 'meters', color: 0x24272a, wear: 0.4, dirt: 0.3 }],
    metal_white: ['metal_painted', { mapping: 'meters', color: 0xd8d6cf, wear: 0.3, dirt: 0.4, soot: 0.3 }], metal_red: ['metal_painted', { mapping: 'meters', color: 0x8e1f16, wear: 0.4, soot: 0.3 }],
    metal_green: ['metal_painted', { mapping: 'meters', color: 0x23402e, wear: 0.4 }], metal_tint: ['metal_painted', { mapping: 'meters', color: 0xffffff, wear: 0.35, dirt: 0.35, seed: 8 }],
    hull: ['metal_painted', { mapping: 'object', color: 0x8a8f94, wear: 0.45, edgeWear: 0.7, dirt: 0.15, grime: 0.7, groundY: -100 }],
    hull_dark: ['metal_painted', { mapping: 'object', color: 0x2c3036, wear: 0.4, edgeWear: 0.6, groundY: -100, seed: 9 }],
    rust: ['metal_rusted', { mapping: 'meters', wear: 0.7 }], rubber: ['rubber', { mapping: 'meters' }], plastic_black: ['plastic', { mapping: 'meters', color: 0x151515 }],
    plastic_white: ['plastic', { mapping: 'meters', color: 0xe8e4da }], plastic_red: ['plastic', { mapping: 'meters', color: 0x9a1208 }], fabric: ['fabric', { mapping: 'meters', color: 0xffffff }],
    glass: ['glass', { mapping: 'meters' }], asphalt: ['asphalt', { mapping: 'world', dirt: 0.15, grime: 0.6, variation: 0.5 }], sidewalk: ['concrete', { mapping: 'world', scale: 0.5, dirt: 0.5, seed: 11 }],
    cobble: ['cobble', { mapping: 'world', dirt: 0.3 }], ground: ['concrete', { mapping: 'world', color: 0x7d786e, dirt: 0.7, seed: 12, variation: 0.6 }],
  };
  const custom = new Map();
  // A name the kit has no preset for ("brass", "wood_dark", "old brick") is understood rather than refused (a refusal stopped the whole game, and a model guessed
  // names one at a time): its first known word picks the preset, a material word (brass, oak, marble...) a preset and a tint, a tone word (dark, light, old,
  // a colour) shifts the colour. It warns once, with the kit's own names.
  const ALIAS = { brass: ['steel', 0xb5893f], bronze: ['steel', 0x8c6a3a], copper: ['steel', 0xb06a3c], gold: ['steel', 0xd4a640], silver: ['steel', 0xd0d0d4], chrome: ['steel', 0xe0e0e4],
    iron: ['metal_dark'], metal: ['steel'], tin: ['steel', 0xa8acb0], oak: ['wood', 0x8a6a42], pine: ['wood', 0xb08a5a], walnut: ['wood', 0x5a3a22], mahogany: ['wood', 0x6a2e1e],
    log: ['timber'], bark: ['timber'], plank: ['planks'], board: ['planks'], marble: ['stone', 0xe8e4dc], granite: ['stone', 0x8a8580], rock: ['stone'], slate: ['roof_slate'],
    tile: ['roof_tiles'], tiles: ['roof_tiles'], cement: ['concrete'], leather: ['fabric', 0x5a3a22], cloth: ['fabric'], canvas: ['fabric', 0xc8b890], sail: ['fabric', 0xe8e0cc],
    rope: ['fabric', 0xa88a5a], sand: ['ground', 0xc9b38a], dirt: ['ground'], mud: ['ground', 0x4a3a28], grass: ['ground', 0x46612a], road: ['asphalt'], paint: ['metal_tint'] };
  const TONE = { dark: 0.45, darker: 0.3, black: 0.12, light: 1.45, pale: 1.6, white: 2.4, old: 0.78, worn: 0.85, dirty: 0.7, weathered: 0.8, aged: 0.8, wet: 0.75 };
  const HUE = { red: 0x9a2a1e, green: 0x2f5a32, blue: 0x2a4a7a, yellow: 0xc8a030, orange: 0xc06a28, brown: 0x6a4a2e, grey: 0x7a7a7a, gray: 0x7a7a7a, teal: 0x2a6a6a, purple: 0x5a3a6a };
  const warned = new Set();
  function resolve(key) {
    const words = String(key).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    let base = MK[words.join('_')] ? words.join('_') : null, tint = null;
    for (const w of words) { if (base) break; if (MK[w]) base = w; else if (ALIAS[w]) { base = ALIAS[w][0]; tint = ALIAS[w][1] ?? null; } }
    if (!base) { let best = 0; for (const k of Object.keys(MK)) { const n = k.split('_').filter((w) => words.includes(w)).length; if (n > best) { best = n; base = k; } } }
    base = base || 'concrete';
    const [kind, o0] = MK[base], o = { ...o0 };
    const own = o0.color ?? materialColor(kind) ?? 0x9a948a; let c = new THREE.Color(tint ?? own);
    for (const w of words) { if (HUE[w]) c = new THREE.Color(HUE[w]); if (TONE[w]) c.multiplyScalar(TONE[w]); }
    if (tint != null || words.some((w) => HUE[w] || TONE[w])) { o.color = c.getHex(); if (o.color2 != null) o.color2 = new THREE.Color(o.color2).multiplyScalar(c.getHSL({}).l / Math.max(0.05, new THREE.Color(own).getHSL({}).l)).getHex(); }
    if (!warned.has(key)) { warned.add(key); console.warn(`lens kit: no material '${key}', so it is drawn as '${base}'${o.color !== o0.color ? ' recoloured' : ''}. The kit's materials: ${Object.keys(MK).join(', ')} (or a three.js material of your own).`); }
    return [kind, o];
  }
  function material(key) {
    if (custom.has(key)) return custom.get(key);
    const d = MK[key] || (MK[key] = resolve(key));
    return mats.get(d[0], d[1]);
  }
  // window glass: reflective when dark, an interior glow behind curtains when lit (instance colour = room light)
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.06, metalness: 0.2 });
  glassMat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightU;
    sh.fragmentShader = 'uniform float uNight;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_COLOR
      { vec2 u = vWinUv; float s = fract(sin(dot(vColor.rgb, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float cw = 0.12 + 0.3 * s; float curtain = smoothstep(cw, cw + 0.03, u.x) * smoothstep(cw, cw + 0.03, 1.0 - u.x);
        curtain = mix(0.35, 1.0, curtain); float room = (0.55 + 0.45 * u.y) * (0.75 + 0.25 * smoothstep(0.1, 0.5, u.y));
        if (s > 0.7) curtain = mix(curtain, 0.6, step(0.5, fract(u.y * 7.0)) * 0.6);                        // blinds
        totalEmissiveRadiance += pow(vColor.rgb, vec3(1.4)) * curtain * room * uNight * 1.1; }
      #endif`);
    sh.vertexShader = 'varying vec2 vWinUv;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vWinUv = uv;');
    sh.fragmentShader = 'varying vec2 vWinUv;\n' + sh.fragmentShader;
  };
  mats.enhance(glassMat, { dirt: 0, grime: 0, variation: 0.15 });
  custom.set('window_glass', glassMat);
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0x222018, emissive: 0xffc27a, emissiveIntensity: 0.2, roughness: 0.3 }); custom.set('bulb', bulbMat);
  const paintMat = mats.enhance(new THREE.MeshStandardMaterial({ color: 0xd9d4c6, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { dirt: 0.6, variation: 0.8, grime: 0 });
  custom.set('road_paint', paintMat);
  const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,190,120,1)'); r.addColorStop(0.35, 'rgba(255,170,100,0.45)'); r.addColorStop(1, 'rgba(255,150,80,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); custom.set('pool', poolMat);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uNight: nightU }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uNight; varying vec2 vUv; varying vec3 vN, vV; void main(){ float along = vUv.y; float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.5); gl_FragColor = vec4(vec3(1.0, 0.92, 0.75) * pow(1.0 - along, 1.6) * edge * 0.5 * (0.25 + 0.75 * uNight), 1.0); }',
  });

  // ---------- shape helpers ----------
  function lathe(profile, p = {}) {
    const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)); const seg = p.segments ?? 32;
    let len = 0; for (let i = 1; i < pts.length; i++) len += pts[i].distanceTo(pts[i - 1]);
    const maxR = Math.max(...pts.map((v) => v.x));
    const g = new THREE.LatheGeometry(pts, seg); return meters(g, Math.PI * 2 * maxR, len);
  }
  function extrude(shape, p = {}) {
    const s = shape instanceof THREE.Shape ? shape : new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y)));
    const bevel = p.bevel ?? 0.02;
    const g = new THREE.ExtrudeGeometry(s, { depth: p.depth ?? 0.2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: p.segments ?? 3, curveSegments: p.curveSegments ?? 16 });
    g.computeVertexNormals(); return g;
  }
  function roundedBox(w, h, d, r = 0.03, seg = 3) {
    const g = new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
    // UVs: project each vertex on its dominant axis, in metres
    const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) { const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i)); const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (ax >= ay && ax >= az) uv.setXY(i, z * Math.sign(nrm.getX(i)), y); else if (ay >= az) uv.setXY(i, x, z * Math.sign(nrm.getY(i))); else uv.setXY(i, -x * Math.sign(nrm.getZ(i)), y); }
    return g;
  }
  function pipe(points, p = {}) {
    const curve = points.isCurve ? points : new THREE.CatmullRomCurve3(points.map((q) => (q.isVector3 ? q : V(...q))));
    const r = p.radius ?? 0.05; const g = new THREE.TubeGeometry(curve, p.segments ?? 64, r, p.radial ?? 10, false);
    return meters(g, curve.getLength(), Math.PI * 2 * r);
  }

  // ---------- prototypes for instancing: name -> [{ geo, mat, tint }] ----------
  const protos = new Map();
  function proto(kind) {
    if (protos.has(kind)) return protos.get(kind);
    const B = (list) => mergeGeometries(list.map(([g, m]) => at(g, m)), false);
    let parts;
    switch (kind) {
      case 'crate': { // 1 m wooden crate: boards, edge battens, a brace
        const bat = []; const t = 0.07, s = 0.5 - t / 2 + 0.012;
        for (const a of [-1, 1]) for (const b of [-1, 1]) { bat.push([box(t, 1.02, t), place(a * s, 0.5, b * s)]); bat.push([box(1.02, t, t), place(0, 0.5 + a * s, b * s)]); bat.push([box(t, t, 1.02), place(a * s, 0.5 + b * s, 0)]); }
        for (const z of [-1, 1]) { const m = M4().makeRotationZ(Math.PI / 4).premultiply(place(0, 0.5, z * 0.512)); bat.push([box(1.25, t * 0.9, 0.025), m]); }
        const boards = [[box(0.94, 0.94, 0.94), place(0, 0.5, 0)]]; // dark core seen through the gaps, then 5 boards a face
        for (let k = 0; k < 5; k++) { const y = 0.1 + k * 0.195; for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) boards.push([box(0.98, 0.175, 0.025), place(0, y, 0, r).multiply(place(0, 0, 0.478))]); boards.push([box(0.175, 0.025, 0.98), place(-0.39 + k * 0.195, 0.978, 0)]); }
        parts = [{ geo: B(boards), mat: 'crate' }, { geo: B(bat), mat: 'timber' }]; break;
      }
      case 'barrel': { // 200 l steel drum with rolling hoops and chimes
        const r = 0.29, h = 0.88; const prof = [[0, 0.004], [r - 0.02, 0], [r, 0.02], [r - 0.006, 0.035], [r - 0.004, 0.27], [r + 0.012, 0.29], [r - 0.004, 0.31], [r - 0.004, 0.57], [r + 0.012, 0.59], [r - 0.004, 0.61], [r - 0.006, h - 0.035], [r, h - 0.02], [r - 0.02, h], [r - 0.03, h - 0.012], [0, h - 0.012]];
        parts = [{ geo: B([[lathe(prof, { segments: 28 })], [cyl(0.03, 0.03, 0.015, 10), place(0.15, h - 0.005, 0)]]), mat: 'metal_tint', tint: true }]; break;
      }
      case 'container': { // 20 ft shipping container: corrugated body, frame, door bars
        const L = 6.06, H = 2.59, W = 2.44; const fr = [];
        for (const a of [-1, 1]) for (const b of [-1, 1]) { fr.push([box(0.16, H, 0.16), place(a * (L / 2 - 0.08), H / 2, b * (W / 2 - 0.08))]); fr.push([box(L, 0.16, 0.14), place(0, a > 0 ? H - 0.08 : 0.08, b * (W / 2 - 0.07))]); }
        for (let i = 0; i < 4; i++) fr.push([cyl(0.025, 0.025, H - 0.3, 8), place(L / 2 + 0.04, H / 2, -0.9 + i * 0.6)]);
        parts = [{ geo: B([[box(L - 0.1, H - 0.1, W - 0.04), place(0, H / 2, 0)]]), mat: 'corrugated_white', tint: true }, { geo: B(fr), mat: 'metal_dark' }]; break;
      }
      case 'car': { // a parked hatchback: bevelled body from a side profile, glasshouse, wheels, lamps
        const s = new THREE.Shape(); s.moveTo(-2.1, 0.32); s.lineTo(-2.12, 0.78); s.quadraticCurveTo(-2.1, 0.95, -1.85, 0.98); s.lineTo(1.2, 0.98); s.quadraticCurveTo(1.95, 0.9, 2.12, 0.72);
        s.lineTo(2.14, 0.4); s.lineTo(2.05, 0.32); s.lineTo(1.72, 0.32); s.absarc(1.32, 0.34, 0.4, 0, Math.PI, false); s.lineTo(-0.92, 0.32); s.absarc(-1.32, 0.34, 0.4, 0, Math.PI, false); s.lineTo(-2.1, 0.32);
        const body = extrude(s, { depth: 1.5, bevel: 0.12, segments: 3 }); body.translate(0, 0, -0.75);
        const c = new THREE.Shape(); c.moveTo(-1.75, 0.96); c.lineTo(-1.45, 1.38); c.lineTo(0.35, 1.42); c.lineTo(1.15, 0.96); c.lineTo(-1.75, 0.96);
        const cab = extrude(c, { depth: 1.22, bevel: 0.07, segments: 2 }); cab.translate(0, 0, -0.61);
        const roof = extrude([[-1.42, 1.36], [0.33, 1.4], [0.31, 1.47], [-1.4, 1.44]], { depth: 1.3, bevel: 0.03, segments: 1 }); roof.translate(0, 0, -0.65);
        const pill = []; for (const z of [-1, 1]) { pill.push([box(0.09, 0.42, 0.04), M4().makeRotationZ(-0.05).premultiply(place(-0.45, 1.17, z * 0.66))]); }
        const wheels = [], rims = [];
        for (const x of [-1.32, 1.32]) for (const z of [-0.74, 0.74]) { const m = M4().makeRotationX(Math.PI / 2).premultiply(place(x, 0.34, z)); wheels.push([cyl(0.34, 0.34, 0.24, 24), m]); rims.push([cyl(0.21, 0.21, 0.25, 16), m]); }
        const lf = [], lr = [], trim = [];
        for (const z of [-0.55, 0.55]) { lf.push([box(0.08, 0.12, 0.34), place(2.13, 0.72, z)]); lr.push([box(0.06, 0.14, 0.3), place(-2.17, 0.8, z)]); }
        trim.push([box(0.14, 0.18, 1.74), place(2.16, 0.42, 0)], [box(0.12, 0.2, 1.74), place(-2.18, 0.42, 0)], [box(3.0, 0.08, 0.04), place(0.05, 0.42, 0.88)], [box(3.0, 0.08, 0.04), place(0.05, 0.42, -0.88)]);
        parts = [{ geo: B([[body], [roof], ...pill]), mat: 'metal_tint', tint: true }, { geo: B([[cab]]), mat: 'window_glass' }, { geo: B(wheels), mat: 'rubber' }, { geo: B(rims), mat: 'steel' },
          { geo: B(lf), mat: 'plastic_white' }, { geo: B(lr), mat: 'plastic_red' }, { geo: B(trim), mat: 'plastic_black' }]; break;
      }
      case 'lamp': { // street lamp: fluted pole, curved arm, shade, bulb (arm points +z)
        const pole = lathe([[0.16, 0], [0.16, 0.05], [0.12, 0.1], [0.11, 0.6], [0.075, 0.7], [0.06, 5.6], [0.07, 5.65], [0, 5.7]], { segments: 14 });
        const arm = pipe([V(0, 5.3, 0), V(0, 5.75, 0.25), V(0, 5.85, 0.9), V(0, 5.8, 1.35)], { radius: 0.04, segments: 20, radial: 8 });
        const shade = lathe([[0, 0.14], [0.08, 0.14], [0.26, 0.0], [0.27, -0.03], [0.0, -0.02]], { segments: 18 });
        parts = [{ geo: B([[pole], [arm], [shade, place(0, 5.72, 1.4)]]), mat: 'metal_dark' }, { geo: B([[new THREE.SphereGeometry(0.11, 14, 8), place(0, 5.66, 1.4)]]), mat: 'bulb' }]; break;
      }
      case 'bollard': parts = [{ geo: B([[lathe([[0.12, 0], [0.12, 0.05], [0.1, 0.08], [0.09, 0.62], [0.11, 0.66], [0.11, 0.72], [0.06, 0.8], [0, 0.82]], { segments: 16 })]]), mat: 'metal_dark' }]; break;
      case 'ac': { // rooftop condenser: louvred box with a fan
        const sl = []; for (let i = 0; i < 6; i++) sl.push([box(1.02, 0.03, 0.05), M4().makeRotationX(0.5).premultiply(place(0, 0.15 + i * 0.1, 0.36))]);
        parts = [{ geo: B([[roundedBox(1.0, 0.8, 0.7, 0.03, 2), place(0, 0.4, 0)], ...sl]), mat: 'metal_white' }, { geo: B([[cyl(0.28, 0.28, 0.04, 20), place(0, 0.81, 0)]]), mat: 'metal_dark' }]; break;
      }
      case 'window': parts = [{ geo: B([[new THREE.PlaneGeometry(1, 1)]]), mat: 'window_glass', tint: true, noShadow: true }]; break; // unit glass, scaled per window
      case 'frame': case 'frame_cross': { // 1 x 1 frame, 0.06 bars, 0.1 deep
        const t = 0.06, list = [[box(1 + t, t, 0.1), place(0, 0.5, 0)], [box(1 + t, t, 0.1), place(0, -0.5, 0)], [box(t, 1, 0.1), place(0.5, 0, 0)], [box(t, 1, 0.1), place(-0.5, 0, 0)]];
        if (kind === 'frame_cross') list.push([box(0.035, 1, 0.05), place(0, 0, 0)], [box(1, 0.035, 0.05), place(0, 0.12, 0)]);
        parts = [{ geo: B(list), mat: 'metal_dark' }]; break;
      }
      case 'frame_wood': { const t = 0.08, list = [[box(1 + t, t, 0.1), place(0, 0.5, 0)], [box(1 + t, t, 0.1), place(0, -0.5, 0)], [box(t, 1, 0.1), place(0.5, 0, 0)], [box(t, 1, 0.1), place(-0.5, 0, 0)], [box(0.04, 1, 0.05), place(0, 0, 0)], [box(1, 0.04, 0.05), place(0, 0, 0)]];
        parts = [{ geo: B(list), mat: 'timber' }]; break; }
      case 'sill': parts = [{ geo: B([[box(1, 0.07, 0.2), place(0, 0, 0.06)]]), mat: 'concrete_light' }]; break;
      case 'door': { const list = [[box(1.1, 2.2, 0.08), place(0, 1.1, 0)]]; parts = [{ geo: B(list), mat: 'door' }, { geo: B([[box(1.3, 0.1, 0.16), place(0, 2.25, 0)], [box(0.1, 2.3, 0.16), place(0.62, 1.15, 0)], [box(0.1, 2.3, 0.16), place(-0.62, 1.15, 0)], [box(1.5, 0.12, 0.5), place(0, 0.06, 0.2)]]), mat: 'stone' }]; break; }
      case 'awning': { const g = box(1, 0.04, 1.2); parts = [{ geo: B([[g, M4().makeRotationX(0.32).premultiply(place(0, 0, 0.55))]]), mat: 'fabric', tint: true }]; break; }
      case 'pool': { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); parts = [{ geo: g, mat: 'pool', noShadow: true }]; break; }
      case 'dash': { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); parts = [{ geo: at(g), mat: 'road_paint', noShadow: true }]; break; }
      case 'strut': parts = [{ geo: at(cyl(1, 1, 1, 8, true)), mat: 'steel' }]; break;
      case 'strut_red': parts = [{ geo: at(cyl(1, 1, 1, 8, true)), mat: 'metal_red' }]; break;
      case 'strut_dark': parts = [{ geo: at(cyl(1, 1, 1, 8, true)), mat: 'metal_dark' }]; break;
      case 'edge': parts = [{ geo: at(box(1, 1, 1)), mat: 'steel' }]; break;
      // greebles: sit on y = 0, face +y, about 0.1 m
      case 'g_bolt': parts = [{ geo: B([[cyl(0.012, 0.012, 0.01, 6), place(0, 0.005, 0)], [cyl(0.018, 0.018, 0.003, 12), place(0, 0.0015, 0)]]), mat: 'steel' }]; break;
      case 'g_vent': { const l = [[roundedBox(0.16, 0.014, 0.11, 0.004, 1), place(0, 0.007, 0)]]; for (let i = 0; i < 5; i++) l.push([box(0.13, 0.012, 0.006), M4().makeRotationX(0.6).premultiply(place(0, 0.016, -0.04 + i * 0.02))]); parts = [{ geo: B(l), mat: 'metal_dark' }]; break; }
      case 'g_hatch': parts = [{ geo: B([[roundedBox(0.22, 0.02, 0.22, 0.008, 2), place(0, 0.01, 0)], [new THREE.TorusGeometry(0.03, 0.005, 6, 12, Math.PI), place(0, 0.02, 0.06)]]), mat: 'hull_dark' }]; break;
      case 'g_port': parts = [{ geo: B([[cyl(0.05, 0.055, 0.02, 20), place(0, 0.01, 0)], [cyl(0.034, 0.034, 0.026, 16), place(0, 0.013, 0)], [new THREE.TorusGeometry(0.042, 0.004, 6, 20), M4().makeRotationX(Math.PI / 2).premultiply(place(0, 0.021, 0))]]), mat: 'metal_dark' }]; break;
      case 'g_cable': { const t = new THREE.TorusGeometry(0.07, 0.009, 8, 16, Math.PI); parts = [{ geo: B([[t, M4().makeRotationY(0).premultiply(place(0, 0, 0))]]), mat: 'rubber' }]; break; }
      case 'g_plate': parts = [{ geo: B([[roundedBox(0.2, 0.012, 0.13, 0.004, 1), place(0, 0.006, 0)]]), mat: 'hull' }]; break;
      case 'g_box': parts = [{ geo: B([[roundedBox(0.08, 0.05, 0.13, 0.006, 2), place(0, 0.025, 0)], [cyl(0.008, 0.008, 0.04, 6), M4().makeRotationX(Math.PI / 2).premultiply(place(0.02, 0.035, 0.08))]]), mat: 'metal_dark' }]; break;
      default: throw new Error(`lens kit: unknown prop '${kind}'`);
    }
    protos.set(kind, parts); return parts;
  }

  // instance lists keyed by prototype name, built into one InstancedMesh per part
  class Inst {
    constructor() { this.m = new Map(); }
    add(kind, matrix, color) { if (!this.m.has(kind)) this.m.set(kind, []); this.m.get(kind).push([matrix, color]); return this; }
    build() {
      const grp = new THREE.Group();
      for (const [kind, list] of this.m) for (const part of proto(kind)) {
        const im = new THREE.InstancedMesh(part.geo, material(part.mat), list.length); im.name = kind;
        list.forEach(([m, c], i) => { im.setMatrixAt(i, m); if (part.tint) im.setColorAt(i, c || new THREE.Color(1, 1, 1)); });
        if (part.tint && !im.instanceColor) im.setColorAt(0, new THREE.Color(1, 1, 1));
        im.castShadow = !part.noShadow; im.receiveShadow = true; im.computeBoundingSphere(); grp.add(im);
      }
      this.m.clear(); return grp;
    }
  }

  // ---------- buildings ----------
  const STYLES = {
    modern: { wall: ['concrete_light', 'plaster', 'concrete'], floorH: 3.5, win: [2.1, 2.0], spacing: 3.0, frame: 'frame', sill: false, band: 'concrete', roof: 'flat', cool: 0.45, shop: true },
    brick: { wall: ['brick', 'brick_dark', 'brick'], base: 'stone', floorH: 3.2, win: [1.15, 1.75], spacing: 2.5, frame: 'frame_cross', sill: true, lintel: true, cornice: true, roof: 'flat', chimneys: true, cool: 0.1, shop: true, awning: true },
    medieval: { wall: ['plaster_warm', 'plaster'], base: 'stone', floorH: 2.9, win: [0.85, 1.15], spacing: 2.3, frame: 'frame_wood', sill: true, timber: true, roof: 'gable', jetty: 0.4, chimneys: true, cool: 0 },
    industrial: { wall: ['corrugated', 'corrugated_white'], base: 'concrete', floorH: 4.6, win: [3.0, 1.3], spacing: 4.2, frame: 'frame_cross', sill: false, roof: 'flat', stacks: true, cool: 0.6, maxFloors: 2 },
  };
  const WARM = [new THREE.Color(1.0, 0.72, 0.42), new THREE.Color(1.0, 0.62, 0.32), new THREE.Color(1.0, 0.82, 0.58)]; const COOL = [new THREE.Color(0.75, 0.85, 1.0), new THREE.Color(0.9, 0.95, 1.0)];
  const AWN = [0x7a1f1a, 0x1f4a3a, 0x24364f, 0x8a6a2a, 0x5a2a4a].map((h) => new THREE.Color(h));

  // adds one building's parts into B (merged) and I (instanced), in the frame `frame` (Matrix4: position + y rotation; local front = +z)
  function buildInto(B, I, F, frame, p) {
    const R = rng(p.seed ?? 7); const st = STYLES[p.style] || STYLES.modern; const w = p.width ?? 12, d = p.depth ?? 10;
    const floors = Math.max(1, Math.min(p.floors ?? 4, st.maxFloors ?? 99)); const fh = st.floorH; const H = floors * fh;
    const wallKey = st.wall[(R() * st.wall.length) | 0]; const lit = p.lit ?? 0.35;
    const T = (m) => m.premultiply(frame);
    const uo = (g) => { const uv = g.attributes.uv; const ox = R() * 10, oy = R() * 10; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + ox, uv.getY(i) + oy); return g; };
    const jet = st.jetty || 0;
    // walls (medieval: stone ground floor, jettied plaster floors above)
    if (st.timber) {
      B.add(st.base, uo(box(w, fh, d)), T(place(0, fh / 2, 0)));
      if (floors > 1) B.add(wallKey, uo(box(w + jet * 2, H - fh, d + jet * 2)), T(place(0, fh + (H - fh) / 2, 0)));
      F.add(st.base, box(w, H, d), T(place(0, H / 2, 0)));
    } else {
      B.add(wallKey, uo(box(w, H, d)), T(place(0, H / 2, 0)));
      F.add(wallKey, box(w, H, d), T(place(0, H / 2, 0)));
      if (st.base) B.add(st.base, uo(box(w + 0.1, 0.9, d + 0.1)), T(place(0, 0.45, 0)));
      if (p.style === 'industrial') B.add('concrete', uo(box(w + 0.08, 1.0, d + 0.08)), T(place(0, 0.5, 0)));
    }
    // floor bands, cornice
    if (st.band) for (let f = 1; f <= floors; f++) B.add(st.band, uo(box(w + 0.24, 0.32, d + 0.24)), T(place(0, f * fh - 0.16, 0)));
    if (st.cornice) { B.add('stone', uo(box(w + 0.5, 0.25, d + 0.5)), T(place(0, H - 0.1, 0))); B.add('stone', uo(box(w + 0.3, 0.2, d + 0.3)), T(place(0, H - 0.35, 0))); }
    // windows, door, shopfront
    const sides = [[0, d / 2, 0, w], [Math.PI, d / 2, 0, w], [Math.PI / 2, w / 2, 0, d], [-Math.PI / 2, w / 2, 0, d]];
    const doorSide = 0; let doorCol = -1;
    sides.forEach(([ry, off, , len], si) => {
      const cols = Math.max(1, Math.floor((len - 1.0) / st.spacing)); const sp = (len - 0.4) / cols;
      if (si === doorSide) doorCol = (cols / 2) | 0;
      for (let f = 0; f < floors; f++) {
        const ext = (st.timber && f > 0) ? jet : 0;
        for (let c = 0; c < cols; c++) {
          const x = -len / 2 + 0.2 + sp * (c + 0.5);
          const shop = st.shop && f === 0 && si === doorSide; let ww = st.win[0], wh = st.win[1];
          if (f === 0 && si === doorSide && c === doorCol) { I.add('door', T(place(x, 0, off + ext).multiply(M4().makeRotationY(0)).premultiply(M4().makeRotationY(ry)))); continue; }
          if (shop) { ww = Math.min(sp - 0.5, 3.2); wh = 2.3; }
          if (!shop && R() < 0.04) continue;
          const y = f * fh + (shop ? 0.5 + wh / 2 : Math.min(0.95, fh - wh - 0.35) + wh / 2);
          const base = M4().makeRotationY(ry).multiply(place(x, y, off + ext));
          const isLit = R() < (shop ? 0.75 : lit);
          const col = isLit ? (R() < st.cool ? COOL[(R() * 2) | 0] : WARM[(R() * 3) | 0]).clone().multiplyScalar(0.55 + R() * 0.9) : new THREE.Color(0, 0, 0);
          I.add('window', T(base.clone().multiply(place(0, 0, 0.012, 0, ww, wh, 1))), col);
          I.add(shop ? 'frame' : st.frame, T(base.clone().multiply(place(0, 0, 0.05, 0, ww, wh, 1))));
          if (st.sill) I.add('sill', T(base.clone().multiply(place(0, -wh / 2 - 0.04, 0.03, 0, ww + 0.2, 1, 1))));
          if (st.lintel) B.add('stone', box(ww + 0.3, 0.22, 0.12), T(base.clone().multiply(place(0, wh / 2 + 0.11, 0.04))));
          if (shop && st.awning && R() < 0.7) I.add('awning', T(base.clone().multiply(place(0, wh / 2 + 0.3, 0.05, 0, ww + 0.3, 1, 1))), AWN[(R() * AWN.length) | 0]);
          if (st.timber && f > 0) { // posts either side of each window
            for (const sx of [-1, 1]) B.add('timber', box(0.18, fh, 0.08), T(base.clone().multiply(place(sx * (ww / 2 + 0.2), f * fh + fh / 2 - y, 0.02))));
          }
        }
        if (st.timber && f > 0) { // floor rails and corner braces on each face
          const b2 = M4().makeRotationY(ry);
          B.add('timber', box(len + jet * 2, 0.2, 0.1), T(b2.clone().multiply(place(0, f * fh + 0.1, off + ext + 0.02))));
          B.add('timber', box(len + jet * 2, 0.16, 0.1), T(b2.clone().multiply(place(0, f * fh + 0.85, off + ext + 0.02))));
          for (const sx of [-1, 1]) { B.add('timber', box(0.2, fh, 0.1), T(b2.clone().multiply(place(sx * (len / 2 + ext - 0.1), f * fh + fh / 2, off + ext + 0.02))));
            const br = M4().makeRotationZ(sx * 0.75); B.add('timber', box(0.14, fh * 1.05, 0.08), T(b2.clone().multiply(place(sx * (len / 2 + ext - 0.75), f * fh + fh / 2, off + ext + 0.03)).multiply(br))); }
        }
      }
    });
    // roof
    const colliders = [];
    if (st.roof === 'gable') {
      const along = w >= d; const span = (along ? d : w) / 2 + jet + 0.45; const ridgeLen = (along ? w : d) + jet * 2 + 0.6; const pitch = 0.72;
      const L = span / Math.cos(pitch); const rh = Math.tan(pitch) * (span - 0.45);
      for (const s of [-1, 1]) {
        const m = M4().makeRotationY(along ? (s > 0 ? 0 : Math.PI) : (s > 0 ? Math.PI / 2 : -Math.PI / 2)).multiply(place(0, H + rh - (span / 2) * Math.tan(pitch) + 0.08, span / 2 - 0.02)).multiply(M4().makeRotationX(pitch));
        B.add(p.roofKey || 'roof_tiles', box(ridgeLen, 0.14, L), T(m));
      }
      const tri = new THREE.Shape([new THREE.Vector2(-(span - 0.45), 0), new THREE.Vector2(span - 0.45, 0), new THREE.Vector2(0, rh)]);
      for (const s of [-1, 1]) { const g = new THREE.ExtrudeGeometry(tri, { depth: 0.3, bevelEnabled: false }); g.translate(0, 0, -0.15); const half = (along ? w : d) / 2 + jet - 0.15;
        B.add(wallKey, g, T(M4().makeRotationY(along ? Math.PI / 2 : 0).multiply(place(0, H, s * half)))); }
      B.add('timber', box(ridgeLen, 0.16, 0.16), T(M4().makeRotationY(along ? 0 : Math.PI / 2).multiply(place(0, H + rh + 0.1, 0))));
      F.add(p.roofKey || 'roof_tiles', box(along ? w : w, rh * 0.6, along ? d : d), T(place(0, H + rh * 0.3, 0)));
    } else {
      B.add('roof_flat', box(w - 0.2, 0.2, d - 0.2), T(place(0, H + 0.05, 0)));
      const ph = p.style === 'industrial' ? 0.5 : 0.9;
      for (const [x, z, sw, sd] of [[0, d / 2 - 0.12, w, 0.24], [0, -d / 2 + 0.12, w, 0.24], [w / 2 - 0.12, 0, 0.24, d], [-w / 2 + 0.12, 0, 0.24, d]]) {
        B.add(wallKey, box(sw, ph, sd), T(place(x, H + ph / 2, z))); B.add('concrete', box(sw + 0.06, 0.07, sd + 0.06), T(place(x, H + ph + 0.035, z)));
      }
      const nAc = 1 + ((R() * 3) | 0); for (let i = 0; i < nAc; i++) I.add('ac', T(place((R() - 0.5) * (w - 3), H + 0.15, (R() - 0.5) * (d - 3), ((R() * 4) | 0) * Math.PI / 2)));
      if (st.stacks && R() < 0.6) { const sx = (R() - 0.5) * (w - 3), sz = (R() - 0.5) * (d - 3); B.add('brick_dark', meters(new THREE.CylinderGeometry(0.55, 0.75, 10, 18, 1, true), Math.PI * 1.5, 10), T(place(sx, H + 5, sz))); colliders.push({ type: 'cylinder', radius: 0.75, height: 10, position: [sx, H + 5, sz] }); }
    }
    if (st.chimneys) { const n = 1 + ((R() * 2) | 0); for (let i = 0; i < n; i++) { const cx = (i ? -1 : 1) * (w / 2 - 1.2), cz = (R() - 0.5) * (d - 2); const chH = st.roof === 'gable' ? 3.6 : 1.6;
      B.add(st.roof === 'gable' ? 'stone' : 'brick_dark', box(0.8, chH, 0.6), T(place(cx, H + chH / 2, cz))); B.add('concrete', box(0.95, 0.1, 0.75), T(place(cx, H + chH + 0.05, cz))); } }
    const pos = V().setFromMatrixPosition(frame); const rot = new THREE.Euler().setFromRotationMatrix(frame).y;
    colliders.unshift({ type: 'box', size: [w + jet * 2, H + (st.roof === 'gable' ? 2 : 1), d + jet * 2], position: [pos.x, (H + 1) / 2, pos.z], rotation: rot });
    return colliders;
  }

  function building(p = {}) {
    const B = new Bucket(), I = new Inst(), F = new Bucket();
    const colliders = buildInto(B, I, F, M4(), p);
    const object = new THREE.Group(); object.add(B.build(material), I.build()); F.m.clear();
    return { object, colliders };
  }

  // ---------- town ----------
  function town(p = {}) {
    const R = rng(p.seed ?? o.seed); const area = Array.isArray(p.area) ? p.area : [p.area ?? 160, p.area ?? 160];
    const organic = p.roads === 'organic'; const density = p.density ?? 0.6; const pitch = p.block ?? 46; const carW = 7, sideW = 2.5, half = carW / 2 + sideW;
    const styles = p.styles || (organic ? ['medieval', 'medieval', 'brick'] : ['modern', 'brick', 'brick', 'modern', 'industrial']);
    const nx = Math.max(1, Math.round(area[0] / pitch)), nz = Math.max(1, Math.round(area[1] / pitch));
    const nodes = []; const id = (i, j) => i * (nz + 1) + j;
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { const edge = i === 0 || j === 0 || i === nx || j === nz; const jit = organic && !edge ? pitch * 0.28 : 0; nodes.push(V((i - nx / 2) * pitch + (R() - 0.5) * jit, 0, (j - nz / 2) * pitch + (R() - 0.5) * jit)); }
    const edges = [];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { if (i < nx && !(organic && j > 0 && j < nz && R() < 0.2)) edges.push([id(i, j), id(i + 1, j)]); if (j < nz && !(organic && i > 0 && i < nx && R() < 0.2)) edges.push([id(i, j), id(i, j + 1)]); }
    // occupancy grid (1 m): roads first, then each footprint claims its cells
    const gw = Math.ceil(area[0] + pitch * 2), gd = Math.ceil(area[1] + pitch * 2); const occ = new Uint8Array(gw * gd);
    const cellAt = (x, z) => { const i = Math.floor(x + gw / 2), j = Math.floor(z + gd / 2); return i < 0 || j < 0 || i >= gw || j >= gd ? -1 : i + j * gw; };
    const stamp = (cx, cz, ry, w, d, test) => { const c = Math.cos(ry), s = Math.sin(ry); for (let a = -w / 2; a <= w / 2; a += 0.7) for (let b = -d / 2; b <= d / 2; b += 0.7) { const k = cellAt(cx + a * c + b * s, cz - a * s + b * c); if (k < 0) { if (test) return false; continue; } if (test && occ[k]) return false; if (!test) occ[k] = 1; } return true; };
    const B = new Bucket(), F = new Bucket(), I = new Inst(), chunks = new Map(); const colliders = []; const lamps = [];
    const chunkSize = p.lod === false ? 1e9 : (p.lod?.chunk ?? 100);
    const chunkOf = (x, z) => { const k = `${Math.floor((x + area[0] / 2 + pitch) / chunkSize)},${Math.floor((z + area[1] / 2 + pitch) / chunkSize)}`; if (!chunks.has(k)) chunks.set(k, { B: new Bucket(), F: new Bucket(), c: V(), n: 0 }); return chunks.get(k); };
    // roads, kerbs, markings, crossings
    for (const [a, b] of edges) {
      const A = nodes[a], Bn = nodes[b]; const dir = V().subVectors(Bn, A); const len = dir.length(); dir.normalize(); const ry = Math.atan2(dir.x, dir.z); const L = len - half * 2; if (L <= 1) continue;
      const mid = V().addVectors(A, Bn).multiplyScalar(0.5);
      const rm = place(mid.x, -0.02, mid.z, ry);
      B.add('asphalt', box(carW, 0.16, L), rm);
      for (const s of [-1, 1]) B.add('sidewalk', box(sideW, 0.28, L), rm.clone().multiply(place(s * (carW / 2 + sideW / 2), 0.04, 0)));
      stamp(mid.x, mid.z, ry, half * 2, len, false);
      for (let t = -L / 2 + 2; t < L / 2 - 4; t += 6) I.add('dash', rm.clone().multiply(place(0, 0.081, t + 1.5, 0, 0.13, 1, 3)));
      for (const e of [-1, 1]) for (let k = -3; k <= 3; k++) I.add('dash', rm.clone().multiply(place(k * 0.95, 0.082, e * (L / 2 - 1.8), 0, 0.5, 1, 3)));
      // lamps along the kerb, alternating sides
      if (p.lamps !== false) for (let t = -L / 2 + 6, n = 0; t < L / 2 - 4; t += 22, n++) { const s = n % 2 ? 1 : -1; const lm = rm.clone().multiply(place(s * (carW / 2 + 0.45), 0.18, t, s > 0 ? -Math.PI / 2 : Math.PI / 2)); I.add('lamp', lm); lamps.push(lm); }
      // parked cars along the kerb
      if (p.cars !== false) for (let t = -L / 2 + 5; t < L / 2 - 5; t += 6.5) if (R() < 0.42 * (0.4 + density)) { const s = R() < 0.5 ? 1 : -1;
        const cm = rm.clone().multiply(place(s * (carW / 2 - 1.15), 0.06, t + (R() - 0.5), Math.PI / 2 + (s > 0 ? Math.PI : 0) + (R() - 0.5) * 0.04));
        I.add('car', cm, new THREE.Color().setHSL(R(), R() * 0.5, 0.15 + R() * 0.55)); const cp = V().setFromMatrixPosition(cm); colliders.push({ type: 'box', size: [4.3, 1.5, 1.8], position: [cp.x, 0.8, cp.z], rotation: ry + Math.PI / 2 }); }
      // lots both sides
      for (const s of [-1, 1]) {
        let t = -len / 2 + half + 0.5;
        while (t < len / 2 - half - 6) {
          const style = styles[(R() * styles.length) | 0]; const st = STYLES[style];
          const w = (style === 'industrial' ? 16 : 8) + R() * (style === 'industrial' ? 10 : 8); const d = (style === 'industrial' ? 14 : 9) + R() * 6;
          if (t + w > len / 2 - half) break;
          const off = half + 0.8 + d / 2 + (style === 'industrial' ? 4 : 0);
          const local = V(s * off, 0, t + w / 2).applyAxisAngle(UP, ry).add(mid); const bry = ry + (s > 0 ? -Math.PI / 2 : Math.PI / 2);
          const centreK = 1 - Math.min(1, local.length() / (Math.max(...area) * 0.6));
          if (R() < 0.85 * (0.5 + density) && stamp(local.x, local.z, bry, w, d, true)) {
            stamp(local.x, local.z, bry, w + 1.2, d + 1.2, false);
            const floors = Math.max(1, Math.round(1 + R() * (1 + density * 5) * (0.35 + centreK)) - (style === 'medieval' ? 1 : 0));
            const ch = chunkOf(local.x, local.z); ch.c.add(local); ch.n++;
            colliders.push(...buildInto(ch.B, I, ch.F, place(local.x, 0, local.z, bry), { width: w, depth: d, floors: Math.max(st.timber ? 2 : 1, floors), style, seed: (R() * 1e6) | 0, lit: p.lit ?? 0.35, roofKey: R() < 0.35 ? 'roof_slate' : 'roof_tiles' }));
            if (p.props !== false && (style === 'industrial' || R() < 0.25)) { // a yard of crates, barrels, maybe a container
              const yard = V(s * (half + 1.6), 0, t + w * 0.8).applyAxisAngle(UP, ry).add(mid);
              for (let k = 0; k < 2 + R() * 5; k++) { const kind = R() < 0.5 ? 'barrel' : 'crate'; const pp = yard.clone().add(V((R() - 0.5) * 2.2, 0, (R() - 0.5) * 2.2)); const sc = kind === 'crate' ? 0.7 + R() * 0.5 : 1;
                I.add(kind, place(pp.x, 0.18, pp.z, R() * 6.28, sc), new THREE.Color().setHSL([0.6, 0.02, 0.12, 0.33][(R() * 4) | 0], 0.6, 0.35)); colliders.push({ type: kind === 'crate' ? 'box' : 'cylinder', size: [sc, sc, sc], radius: 0.3, height: 0.9, position: [pp.x, 0.6, pp.z] }); }
              if (style === 'industrial' && R() < 0.7) { const cp = V(s * (half + 3.2), 0, t + w * 0.4).applyAxisAngle(UP, ry).add(mid); I.add('container', place(cp.x, 0.18, cp.z, ry + (R() - 0.5) * 0.1), new THREE.Color().setHSL([0.0, 0.58, 0.08, 0.35][(R() * 4) | 0], 0.55, 0.3)); colliders.push({ type: 'box', size: [6.06, 2.6, 2.44], position: [cp.x, 1.4, cp.z], rotation: ry }); }
            }
          }
          t += w + 1 + R() * 2;
        }
      }
    }
    for (let k = 0; k < nodes.length; k++) { const n = nodes[k]; B.add('asphalt', box(half * 2, 0.17, half * 2), place(n.x, -0.015, n.z)); }
    B.add(organic ? 'cobble' : 'ground', box(area[0] + pitch, 0.2, area[1] + pitch), place(0, -0.1, 0));
    // lights: real point lights at the lamps nearest the focus, light pools elsewhere
    const focus = p.focus || V(); const lights = new THREE.Group();
    const lampPts = lamps.map((m) => V(0, 5.6, 1.4).applyMatrix4(m)).sort((a, b) => a.distanceTo(focus) - b.distanceTo(focus));
    lampPts.forEach((pt, i) => { if (i < (p.maxLights ?? 8)) { const L = new THREE.PointLight(0xffb070, 0, 26, 1.6); L.position.copy(pt); L.userData.base = 70; lights.add(L); } else I.add('pool', place(pt.x, 0.2, pt.z, 0, 11, 1, 11)); });
    const object = new THREE.Group(); object.name = 'lens-town';
    object.add(B.build(material), I.build(), lights);
    for (const ch of chunks.values()) {
      const near = ch.B.build(material); const far = ch.F.build(material, false);
      if (p.lod === false) { object.add(near); continue; }
      const c = ch.c.divideScalar(Math.max(1, ch.n)); const lod = new THREE.LOD(); lod.position.copy(c); near.position.copy(c).negate(); far.position.copy(c).negate();
      lod.addLevel(near, 0); lod.addLevel(far, p.lod?.distance ?? 220); object.add(lod);
    }
    nightListeners.push((k) => lights.children.forEach((L) => { L.intensity = L.userData.base * k; }));
    setNight(nightU.value);
    return { object, colliders, lights: lights.children, nodes, edges };
  }

  // ---------- props by placement ----------
  function props(kind, placements = []) {
    const I = new Inst(); const colliders = [];
    for (const pl of placements) { const P = pl.position || [0, 0, 0], [x, y, z] = P.length === 2 ? [P[0], 0, P[1]] : P; const s = pl.scale ?? 1; I.add(kind, place(x, y, z, pl.rotation ?? 0, s), pl.color != null ? new THREE.Color(pl.color) : undefined);
      const sz = { crate: [1, 1, 1], barrel: [0.6, 0.9, 0.6], container: [6.06, 2.59, 2.44], car: [4.3, 1.5, 1.8], lamp: [0.3, 5.8, 0.3], bollard: [0.25, 0.8, 0.25], ac: [1, 0.85, 0.7] }[kind] || [1, 1, 1];
      colliders.push({ type: kind === 'barrel' || kind === 'bollard' || kind === 'lamp' ? 'cylinder' : 'box', size: sz.map((v) => v * s), radius: sz[0] / 2 * s, height: sz[1] * s, position: [x, y + sz[1] * s / 2, z], rotation: pl.rotation ?? 0 }); }
    return { object: I.build(), colliders };
  }

  // ---------- walls, gates, fences ----------
  function wall(points, p = {}) {
    const h = p.height ?? 6, t = p.thickness ?? 1.6; const B = new Bucket(); const colliders = []; const key = p.material || 'stone';
    for (let i = 0; i < points.length - 1; i++) {
      const a = V(points[i][0], 0, points[i][1]), b = V(points[i + 1][0], 0, points[i + 1][1]); const dir = V().subVectors(b, a); const len = dir.length(); dir.normalize(); const ry = Math.atan2(dir.x, dir.z); const mid = V().addVectors(a, b).multiplyScalar(0.5);
      const seg = (from, to) => { const L = to - from; if (L <= 0.05) return; const c = (from + to) / 2; const m = place(mid.x, 0, mid.z, ry).multiply(place(0, h / 2, c)); B.add(key, box(t, h, L), m);
        if (p.crenellations !== false) for (let s = from + 0.4; s < to - 0.5; s += 1.5) B.add(key, box(t * 0.45, 0.9, 0.8), place(mid.x, 0, mid.z, ry).multiply(place(t * 0.27, h + 0.45, s + 0.4)));
        const cp = V(0, 0, c).applyAxisAngle(UP, ry).add(mid); colliders.push({ type: 'box', size: [t, h, L], position: [cp.x, h / 2, cp.z], rotation: ry }); };
      if (i === (p.gate ?? -1)) {
        const gw = 4.2, gh = Math.min(h - 1.2, 4.6); seg(-len / 2, -gw / 2 - 2.2); seg(gw / 2 + 2.2, len / 2);
        const s = new THREE.Shape([new THREE.Vector2(-gw / 2 - 2.4, 0), new THREE.Vector2(gw / 2 + 2.4, 0), new THREE.Vector2(gw / 2 + 2.4, h + 1.5), new THREE.Vector2(-gw / 2 - 2.4, h + 1.5)]);
        const hole = new THREE.Path(); hole.moveTo(-gw / 2, 0); hole.lineTo(gw / 2, 0); hole.lineTo(gw / 2, gh - gw / 2); hole.absarc(0, gh - gw / 2, gw / 2, 0, Math.PI, false); hole.lineTo(-gw / 2, 0); s.holes.push(hole);
        const g = new THREE.ExtrudeGeometry(s, { depth: t + 0.6, bevelEnabled: false, curveSegments: 20 }); g.translate(0, 0, -(t + 0.6) / 2);
        B.add(key, g, place(mid.x, 0, mid.z, ry + Math.PI / 2));
        for (const sx of [-1, 1]) { B.add(key, meters(new THREE.CylinderGeometry(2.0, 2.3, h + 3, 20), Math.PI * 4.4, h + 3), place(mid.x, 0, mid.z, ry).multiply(place(0, (h + 3) / 2, sx * (gw / 2 + 3.2))));
          for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; B.add(key, box(0.7, 0.9, 0.5), place(mid.x, 0, mid.z, ry).multiply(place(Math.cos(a) * 1.85, h + 3.45, sx * (gw / 2 + 3.2) + Math.sin(a) * 1.85, -a))); }
          const lm = M4().makeRotationY(sx * 0.9).premultiply(place(0, gh / 2 - 0.2, 0)); B.add('planks', box(0.12, gh - 0.4, gw / 2), place(mid.x, 0, mid.z, ry).multiply(place(0, 0, sx * gw / 4)).multiply(lm)); }
      } else seg(-len / 2, len / 2);
    }
    const object = B.build(material); return { object, colliders };
  }
  function fence(points, p = {}) {
    const h = p.height ?? 1.2, style = p.style ?? 'picket'; const B = new Bucket(); const colliders = []; const key = style === 'iron' ? 'metal_dark' : (p.material || 'wood');
    for (let i = 0; i < points.length - 1; i++) {
      const a = V(points[i][0], 0, points[i][1]), b = V(points[i + 1][0], 0, points[i + 1][1]); const dir = V().subVectors(b, a); const len = dir.length(); const ry = Math.atan2(dir.x / len, dir.z / len); const mid = V().addVectors(a, b).multiplyScalar(0.5); const F0 = place(mid.x, 0, mid.z, ry);
      for (let s = -len / 2; s <= len / 2 + 1e-3; s += 2) B.add(key, style === 'iron' ? cyl(0.035, 0.035, h + 0.1, 8) : box(0.1, h + 0.1, 0.1), F0.clone().multiply(place(0, (h + 0.1) / 2, s)));
      for (const y of style === 'rail' ? [0.35, 0.75, h - 0.05] : [0.25, h - 0.25]) B.add(key, box(0.05, 0.08, len), F0.clone().multiply(place(0.06, y, 0)));
      if (style !== 'rail') for (let s = -len / 2 + 0.08; s < len / 2; s += style === 'iron' ? 0.14 : 0.16) B.add(key, style === 'iron' ? cyl(0.012, 0.012, h - 0.05, 6) : box(0.025, h - 0.1, 0.09), F0.clone().multiply(place(0.09, (h - 0.1) / 2 + 0.02, s)));
      const cp = mid; colliders.push({ type: 'box', size: [0.2, h, len], position: [cp.x, h / 2, cp.z], rotation: ry });
    }
    return { object: B.build(material), colliders };
  }

  // ---------- rocks and cliffs ----------
  function rock(p = {}) {
    const R = rng(p.seed ?? 1); const s = p.seed ?? 1;
    let g = new THREE.IcosahedronGeometry(1, p.detail ?? 4); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g);
    const planes = []; for (let i = 0; i < 6 + R() * 5; i++) planes.push([V(R() - 0.5, (R() - 0.5) * 0.8, R() - 0.5).normalize(), 0.62 + R() * 0.25]);
    const pos = g.attributes.position; const v = V(); const sy = 0.55 + R() * 0.35, sx = 1 + R() * 0.45;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      const n1 = fbm3(v.x * 1.4 + 9, v.y * 1.4, v.z * 1.4, s, 4), n2 = fbm3(v.x * 6, v.y * 6, v.z * 6, s + 5, 3);
      v.multiplyScalar(0.85 + (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.12);
      for (const [n, d] of planes) { const k = v.dot(n) - d; if (k > 0) v.addScaledVector(n, -k * 0.9); }            // fracture facets
      v.y *= sy; v.x *= sx; if (v.y < -0.25 * sy) v.y = -0.25 * sy + (v.y + 0.25 * sy) * 0.25;                // a flat-ish base sits on the ground
      pos.setXYZ(i, v.x * (p.size ?? 1), v.y * (p.size ?? 1), v.z * (p.size ?? 1));
    }
    g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
  function rocks(p = {}) {
    const R = rng(p.seed ?? 3); const variants = Array.from({ length: p.variants ?? 5 }, (_, i) => rock({ seed: (p.seed ?? 3) * 31 + i, detail: 4 }));
    const ar = Array.isArray(p.area) ? p.area : [p.area ?? 30, p.area ?? 30];
    const pts = p.positions || Array.from({ length: p.count ?? 20 }, () => [(R() - 0.5) * ar[0], 0, (R() - 0.5) * ar[1]]);
    const lists = variants.map(() => []); const colliders = []; const [s0, s1] = p.size ?? [0.4, 2.2];
    pts.forEach((q) => { const k = (R() * variants.length) | 0; const s = s0 + Math.pow(R(), 2) * (s1 - s0); const m = M4().compose(V(q[0], (q[1] ?? 0) + s * 0.15, q[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.3, R() * 6.28, (R() - 0.5) * 0.3)), V(s, s, s)); lists[k].push(m); colliders.push({ type: 'sphere', radius: s * 0.85, position: [q[0], (q[1] ?? 0) + s * 0.3, q[2]] }); });
    const object = new THREE.Group(); const mat = material(p.material || 'stone_world');
    variants.forEach((g, k) => { if (!lists[k].length) return; const im = new THREE.InstancedMesh(g, mat, lists[k].length); lists[k].forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); object.add(im); });
    return { object, colliders };
  }
  function cliff(p = {}) {
    const w = p.width ?? 40, h = p.height ?? 16, d = p.depth ?? 10, s = p.seed ?? 2;
    const sw = Math.min(260, Math.ceil(w / 0.35)), sh = Math.min(90, Math.ceil(h / 0.35)), sd = Math.min(40, Math.ceil(d / 0.5));
    let g = new THREE.BoxGeometry(w, h, d, sw, sh, sd); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g);
    const pos = g.attributes.position; const v = V();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i); const fx = v.x / (w / 2), fy = (v.y + h / 2) / h, fz = v.z / (d / 2);
      const ridge = 1 - Math.abs(fbm3(v.x * 0.08, v.y * 0.05, 0, s, 5) * 2 - 1);
      const strata = Math.sin(v.y * 1.3 + fbm3(v.x * 0.05, v.y * 0.1, 3, s + 3, 3) * 6) * 0.5 + (Math.floor(v.y / 1.9 + fbm3(v.x * 0.08, 0, v.z * 0.1, s + 9, 2) * 2) % 2) * 0.45;
      const det = fbm3(v.x * 0.45, v.y * 0.45, v.z * 0.45, s + 7, 4) - 0.5;
      const front = Math.max(0, fz); // the +z face is the cliff face
      const cols = Math.pow(Math.abs(Math.sin(v.x * 0.35 + fbm3(v.x * 0.05, v.y * 0.02, 1, s + 4, 3) * 9)), 0.4) * 1.4; // vertical buttresses and gullies
      v.z += front * (ridge * 5 + strata + cols + det * 2.4) * Math.min(1, 0.4 + fy * 1.2);
      v.x += (fbm3(v.y * 0.1, v.z * 0.1, 7, s + 11, 3) - 0.5) * 3 * Math.abs(fx) ** 4;
      if (fy > 0.98) v.y += (fbm3(v.x * 0.07, 0, v.z * 0.07, s + 13, 4) - 0.5) * 3 - Math.abs(fx) ** 6 * h * 0.4;
      v.y -= Math.abs(fx) ** 6 * h * 0.3 * fy;
      pos.setXYZ(i, v.x, v.y + h / 2, v.z);
    }
    g.computeVertexNormals(); const mesh = new THREE.Mesh(g, material(p.material || 'cliff')); mesh.castShadow = mesh.receiveShadow = true;
    return { object: mesh, colliders: [{ type: 'box', size: [w, h, d + 2], position: [0, h / 2, 0], rotation: 0 }] };
  }

  // ---------- nautical ----------
  function pier(p = {}) {
    const L = p.length ?? 30, W = p.width ?? 4, H = p.height ?? 1.6; const B = new Bucket(); const I = new Inst();
    for (let z = 0; z < L; z += 0.22) B.add('wood', box(W, 0.06, 0.2), place(0, H, z + 0.1));
    for (const x of [-1, 1]) { B.add('timber', box(0.2, 0.25, L), place(x * (W / 2 - 0.3), H - 0.16, L / 2)); B.add('timber', box(0.15, 0.15, L), place(x * (W / 2 - 0.05), H + 0.95, L / 2)); }
    for (let z = 0.3; z <= L; z += 3) for (const x of [-1, 1]) { B.add('wood_wet', meters(new THREE.CylinderGeometry(0.16, 0.18, H + 4, 12), 1.1, H + 4), place(x * (W / 2 - 0.2), (H - 4) / 2 + 0.1, z)); B.add('timber', box(0.12, 1.0, 0.12), place(x * (W / 2 - 0.05), H + 0.5, z)); }
    for (let z = 3; z < L; z += 7) for (const x of [-1, 1]) I.add('bollard', place(x * (W / 2 - 0.45), H + 0.03, z));
    const object = new THREE.Group(); object.add(B.build(material), I.build());
    return { object, colliders: [{ type: 'box', size: [W, 0.3, L], position: [0, H, L / 2], rotation: 0 }] };
  }
  function buoy(p = {}) {
    const B = new Bucket(); const col = p.material || 'metal_red';
    B.add(col, lathe([[0, -0.6], [0.5, -0.5], [0.9, -0.1], [0.95, 0.15], [0.7, 0.3], [0, 0.32]], { segments: 28 }));
    B.add('metal_white', lathe([[0.95, 0.0], [0.97, 0.1], [0.94, 0.16], [0.92, 0.0]], { segments: 28 }));
    for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; B.add(col, cyl(0.04, 0.04, 1.9, 8), between(V(Math.cos(a) * 0.55, 0.3, Math.sin(a) * 0.55), V(Math.cos(a) * 0.15, 2.1, Math.sin(a) * 0.15), 1).multiply(M4().makeScale(1, 1 / 1.9, 1))); }
    B.add(col, meters(new THREE.TorusGeometry(0.3, 0.035, 8, 24), 2, 0.2), M4().makeRotationX(Math.PI / 2).premultiply(place(0, 1.4, 0)));
    B.add('metal_dark', cyl(0.12, 0.12, 0.2, 12), place(0, 2.15, 0));
    const object = B.build(material); const lampMat = new THREE.MeshStandardMaterial({ color: 0x331a00, emissive: 0xffa040, emissiveIntensity: 0 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), lampMat); lamp.position.y = 2.33; object.add(lamp);
    let t = Math.random() * 3; const R = rng(p.seed ?? 5); const ph = R() * 6;
    const a = { update(dt) { t += dt; lampMat.emissiveIntensity = (Math.sin(t * 2.1) > 0.7 ? 8 : 0.1) * (0.2 + 0.8 * nightU.value); object.rotation.z = Math.sin(t * 0.9 + ph) * 0.06; object.rotation.x = Math.sin(t * 0.7 + ph * 2) * 0.05; object.position.y = (p.y ?? 0) + Math.sin(t * 1.1 + ph) * 0.08; } };
    animated.add(a); return { object, colliders: [{ type: 'cylinder', radius: 0.95, height: 1, position: [0, 0, 0] }], update: a.update };
  }
  function lighthouse(p = {}) {
    const Ht = p.height ?? 22; const B = new Bucket(); const I = new Inst(); const r0 = Ht * 0.16, r1 = Ht * 0.1;
    const bands = 5; for (let i = 0; i < bands; i++) { const y0 = (i / bands) * Ht, y1 = ((i + 1) / bands) * Ht; const ra = r0 + (r1 - r0) * (i / bands), rb = r0 + (r1 - r0) * ((i + 1) / bands);
      B.add(i % 2 ? 'metal_red' : 'plaster', meters(new THREE.CylinderGeometry(rb, ra, y1 - y0, 40, 1, true), Math.PI * 2 * ra, y1 - y0), place(0, (y0 + y1) / 2, 0)); }
    B.add('stone', meters(new THREE.CylinderGeometry(r0 + 0.6, r0 + 0.9, 1.4, 40), Math.PI * 2 * r0, 1.4), place(0, 0.7, 0));
    B.add('metal_dark', meters(new THREE.CylinderGeometry(r1 + 1.0, r1 + 0.4, 0.35, 40), Math.PI * 2 * r1, 1), place(0, Ht + 0.17, 0));
    for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; B.add('metal_dark', cyl(0.03, 0.03, 1.0, 6), place(Math.cos(a) * (r1 + 0.9), Ht + 0.85, Math.sin(a) * (r1 + 0.9))); }
    B.add('metal_dark', meters(new THREE.TorusGeometry(r1 + 0.9, 0.04, 6, 64), 2, 0.3), M4().makeRotationX(Math.PI / 2).premultiply(place(0, Ht + 1.35, 0)));
    const lr = r1 * 0.75, lh = 2.4; B.add('glass', meters(new THREE.CylinderGeometry(lr, lr, lh, 24, 1, true), Math.PI * 2 * lr, lh), place(0, Ht + 0.35 + lh / 2, 0));
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; B.add('metal_dark', box(0.08, lh, 0.08), place(Math.cos(a) * lr, Ht + 0.35 + lh / 2, Math.sin(a) * lr)); }
    B.add('metal_dark', lathe([[lr + 0.35, 0], [lr * 0.7, 0.9], [0.25, 1.5], [0.12, 1.9], [0, 2.1]], { segments: 24 }), place(0, Ht + 0.35 + lh, 0));
    B.add('metal_dark', cyl(lr, lr, 0.5, 24), place(0, Ht + 0.6, 0));
    // door and small windows up the tower
    B.add('planks', box(1.1, 2.1, 0.15), place(0, 2.4, r0 - 0.05)); B.add('stone', box(1.6, 0.25, 0.4), place(0, 3.5, r0 + 0.02));
    for (let i = 1; i < 4; i++) { const y = (i / 4) * Ht + 1, rr = r0 + (r1 - r0) * (y / Ht); I.add('window', place(0, y, rr + 0.02, 0, 0.6, 1.0, 1), new THREE.Color(1, 0.7, 0.4).multiplyScalar(0.6)); I.add('frame', place(0, y, rr + 0.05, 0, 0.6, 1.0, 1)); }
    const object = new THREE.Group(); object.add(B.build(material), I.build());
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x332200, emissive: 0xfff0c8, emissiveIntensity: 6 });
    const head = new THREE.Group(); head.position.y = Ht + 0.35 + lh / 2; object.add(head);
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), lampMat));
    const beamLen = p.beamLength ?? 60; const beamGeo = new THREE.CylinderGeometry(4.5, 0.3, beamLen, 24, 1, true); beamGeo.translate(0, beamLen / 2, 0); beamGeo.rotateZ(-Math.PI / 2);
    for (const s of [0, Math.PI]) { const b = new THREE.Mesh(beamGeo, beamMat); b.rotation.y = s; b.renderOrder = 5; head.add(b); }
    const light = new THREE.PointLight(0xffe2b0, 30, 18, 1.5); light.position.y = Ht + 1.5; object.add(light);
    const a = { update(dt) { head.rotation.y += dt * (p.speed ?? 0.6); head.children.forEach((c, i) => { if (i) c.visible = nightU.value > 0.05; }); lampMat.emissiveIntensity = 1 + 7 * nightU.value; light.intensity = 30 * nightU.value; } };
    animated.add(a); a.update(0);
    return { object, colliders: [{ type: 'cylinder', radius: r0 + 0.9, height: Ht + 4, position: [0, (Ht + 4) / 2, 0] }], update: a.update };
  }

  // ---------- industrial ----------
  function latticeSegs(p0, p1, w0, w1, n, out) { // a square lattice from p0 to p1: 4 chords, rings, X braces on each face
    const ax = V().subVectors(p1, p0); const len = ax.length(); ax.normalize(); const side = Math.abs(ax.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0); const u = V().crossVectors(ax, side).normalize(); const v = V().crossVectors(ax, u).normalize();
    const corner = (t, k) => { const w = (w0 + (w1 - w0) * t) / 2; const cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]][k]; return p0.clone().addScaledVector(ax, len * t).addScaledVector(u, cs[0] * w).addScaledVector(v, cs[1] * w); };
    for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n;
      for (let k = 0; k < 4; k++) { const a0 = corner(t0, k), a1 = corner(t1, k), b0 = corner(t0, (k + 1) % 4), b1 = corner(t1, (k + 1) % 4); out.push([a0, a1, 1], [a0, b0, 0.6], [a0, b1, 0.5], [b0, a1, 0.5]); } }
    for (let k = 0; k < 4; k++) out.push([corner(1, k), corner(1, (k + 1) % 4), 0.6]);
  }
  function strutsInto(I, segs, r, kind = 'strut') { for (const [a, b, k] of segs) I.add(kind, between(a, b, r * (k ?? 1))); }
  function tank(p = {}) {
    const r = p.radius ?? 4, h = p.height ?? 8; const B = new Bucket(); const I = new Inst();
    const tm = p.material ? p.material : 'tank'; if (!custom.has('tank') && !p.material) custom.set('tank', mats.get('metal_painted', { mapping: 'meters', color: 0xcfcbbf, wear: 0.45, panels: 1.5, soot: 0.5, dirt: 0.5 }));
    const prof = [[0, 0], [r + 0.1, 0], [r + 0.1, 0.4], [r, 0.45]]; for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; prof.push([r * Math.cos(a), h + r * 0.28 * Math.sin(a)]); }
    B.add(tm, lathe(prof, { segments: 48 }));
    const ladder = []; for (const s of [-0.25, 0.25]) ladder.push([V(r + 0.25, 0, s), V(r + 0.25, h + 0.6, s), 1]); for (let y = 0.3; y < h; y += 0.3) ladder.push([V(r + 0.25, y, -0.25), V(r + 0.25, y, 0.25), 0.6]);
    for (let y = 2.5; y < h; y += 0.9) for (let k = 0; k < 6; k++) { const a0 = -Math.PI / 2 + k * Math.PI / 6, a1 = a0 + Math.PI / 6; ladder.push([V(r + 0.25 + 0.4 * Math.cos(a0), y, 0.4 * Math.sin(a0)), V(r + 0.25 + 0.4 * Math.cos(a1), y, 0.4 * Math.sin(a1)), 0.6]); }
    strutsInto(I, ladder, 0.025, 'strut_dark');
    const rail = []; for (let k = 0; k < 40; k++) { const a = (k / 40) * Math.PI * 2, a2 = ((k + 1) / 40) * Math.PI * 2, rr = r * 0.92, y = h + r * 0.28 * Math.sin(Math.acos(0.92)); rail.push([V(Math.cos(a) * rr, y, Math.sin(a) * rr), V(Math.cos(a) * rr, y + 1.0, Math.sin(a) * rr), 0.8], [V(Math.cos(a) * rr, y + 1.0, Math.sin(a) * rr), V(Math.cos(a2) * rr, y + 1.0, Math.sin(a2) * rr), 1]); }
    strutsInto(I, rail, 0.03, 'strut_dark');
    B.add('steel', pipe([V(-r + 0.2, 1.0, 0), V(-r - 1.0, 1.0, 0), V(-r - 1.6, 0.6, 0.3), V(-r - 2.2, 0.3, 1.5), V(-r - 2.4, 0.3, 4)], { radius: 0.18, segments: 48 }));
    B.add('steel', cyl(0.3, 0.3, 0.1, 16), M4().makeRotationZ(Math.PI / 2).premultiply(place(-r - 0.1, 1.0, 0)));
    const object = new THREE.Group(); object.add(B.build(material), I.build());
    return { object, colliders: [{ type: 'cylinder', radius: r + 0.1, height: h + r * 0.28, position: [0, (h + r * 0.28) / 2, 0] }] };
  }
  function scaffold(p = {}) {
    const W = p.width ?? 8, H = p.height ?? 10, D = p.depth ?? 1.4, bay = 2.0, lift = 2.0; const I = new Inst(); const B = new Bucket(); const segs = [];
    const nb = Math.max(1, Math.round(W / bay)), nl = Math.max(1, Math.round(H / lift));
    for (let i = 0; i <= nb; i++) for (const z of [0, D]) segs.push([V(i * bay - W / 2, 0, z), V(i * bay - W / 2, nl * lift + 1, z), 1]);
    for (let l = 1; l <= nl; l++) { const y = l * lift; for (const z of [0, D]) segs.push([V(-W / 2, y, z), V(W / 2, y, z), 1]); for (let i = 0; i <= nb; i++) segs.push([V(i * bay - W / 2, y, 0), V(i * bay - W / 2, y, D), 1]);
      for (let i = 0; i < nb; i++) B.add('planks', box(bay - 0.05, 0.05, D - 0.1), place(i * bay - W / 2 + bay / 2, y + 0.06, D / 2)); }
    for (let i = 0; i < nb; i += 2) segs.push([V(i * bay - W / 2, 0, D), V(Math.min(W / 2, (i + 1) * bay - W / 2), nl * lift, D), 1]);
    for (let l = 1; l <= nl; l++) segs.push([V(-W / 2, l * lift + 1, D), V(W / 2, l * lift + 1, D), 1]);
    strutsInto(I, segs, 0.024);
    const object = new THREE.Group(); object.add(I.build(), B.build(material));
    return { object, colliders: [{ type: 'box', size: [W, nl * lift + 1, D], position: [0, (nl * lift + 1) / 2, D / 2], rotation: 0 }] };
  }
  function tower(p = {}) {
    const H = p.height ?? 30; const segs = []; latticeSegs(V(0, 0, 0), V(0, H, 0), p.base ?? 6, p.top ?? 1.6, Math.max(3, Math.round(H / 3)), segs);
    const I = new Inst(); strutsInto(I, segs, p.radius ?? 0.07, 'strut_red'); const B = new Bucket();
    B.add('metal_dark', box((p.top ?? 1.6) + 0.8, 0.1, (p.top ?? 1.6) + 0.8), place(0, H, 0)); B.add('steel', cyl(0.06, 0.04, 6, 8), place(0, H + 3, 0));
    const object = new THREE.Group(); object.add(I.build(), B.build(material));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2010, emissiveIntensity: 6 })); lamp.position.y = H + 6.1; object.add(lamp);
    return { object, colliders: [{ type: 'box', size: [p.base ?? 6, H, p.base ?? 6], position: [0, H / 2, 0], rotation: 0 }] };
  }
  function gantry(p = {}) {
    const S = p.span ?? 24, H = p.height ?? 14, D = p.depth ?? 6, segs = [];
    for (const x of [-S / 2, S / 2]) for (const z of [-D / 2, D / 2]) latticeSegs(V(x, 0, z), V(x, H, z), 1.2, 1.0, Math.round(H / 2), segs);
    for (const z of [-D / 2, D / 2]) latticeSegs(V(-S / 2 - 1.5, H + 0.8, z), V(S / 2 + 1.5, H + 0.8, z), 1.6, 1.6, Math.round(S / 2), segs);
    for (const x of [-S / 2, S / 2]) latticeSegs(V(x, H + 0.8, -D / 2), V(x, H + 0.8, D / 2), 1.4, 1.4, 3, segs);
    const I = new Inst(); strutsInto(I, segs, 0.06, 'strut_red'); const B = new Bucket();
    B.add('metal_dark', roundedBox(2.4, 1.6, D + 0.6, 0.08), place(S * 0.15, H + 1.9, 0)); B.add('steel', cyl(0.03, 0.03, H - 4, 6), place(S * 0.15, (H + 2) / 2 + 1, 0.4));
    B.add('metal_dark', box(1.6, 0.5, 1.4), place(S * 0.15, 4.2, 0.4));
    const object = new THREE.Group(); object.add(I.build(), B.build(material));
    return { object, colliders: [-S / 2, S / 2].map((x) => ({ type: 'box', size: [1.4, H, D + 1.4], position: [x, H / 2, 0], rotation: 0 })) };
  }

  // ---------- detail ----------
  const GREEBLES = ['bolt', 'vent', 'hatch', 'port', 'cable', 'plate', 'box'];
  function greebles(mesh, p = {}) {
    const R = rng(p.seed ?? 9); const kinds = p.kinds || GREEBLES; const size = p.size ?? 0.1; const weights = { bolt: 3, vent: 1, hatch: 0.6, port: 0.8, cable: 0.5, plate: 1.2, box: 0.8 };
    const g = mesh.geometry; g.computeBoundingBox(); const tmp = new THREE.Mesh(g); const sampler = new MeshSurfaceSampler(tmp).build();
    let area = 0; { const pos = g.attributes.position; const idx = g.index; const a = V(), b = V(), c = V(); const n = idx ? idx.count : pos.count; for (let i = 0; i < n; i += 3) { const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2; a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2); area += V().subVectors(b, a).cross(V().subVectors(c, a)).length() / 2; } }
    const count = Math.min(p.max ?? 3000, Math.round(area * (p.density ?? 20))); const I = new Inst(); const placed = [];
    const wsum = kinds.reduce((s, k) => s + (weights[k] ?? 1), 0); const pos = V(), nrm = V(); const minD = size * 0.9;
    for (let n = 0, tries = 0; n < count && tries < count * 6; tries++) {
      sampler.sample(pos, nrm); if (p.normalFilter && !p.normalFilter(nrm)) continue;
      if (placed.some((q) => q.distanceToSquared(pos) < minD * minD)) continue;
      let r = R() * wsum, kind = kinds[0]; for (const k of kinds) { r -= weights[k] ?? 1; if (r <= 0) { kind = k; break; } }
      const s = (size / 0.1) * (0.7 + R() * 0.6) * (kind === 'bolt' ? 1 : 1);
      const q = new THREE.Quaternion().setFromUnitVectors(UP, nrm).multiply(new THREE.Quaternion().setFromAxisAngle(UP, ((R() * 4) | 0) * Math.PI / 2));
      I.add('g_' + kind, M4().compose(pos.clone().addScaledVector(nrm, -0.001), q, V(s, s, s))); placed.push(pos.clone()); n++;
      if (kind === 'plate' || kind === 'hatch') for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const off = V(dx * 0.085 * s * (kind === 'plate' ? 1 : 1.2), 0.012 * s, dz * 0.05 * s * (kind === 'plate' ? 1 : 2)).applyQuaternion(q); I.add('g_bolt', M4().compose(pos.clone().add(off), q, V(s * 0.5, s * 0.5, s * 0.5))); }
    }
    return { object: I.build(), count: placed.length };
  }
  function panelLines(mesh, p = {}) {
    const lm = mesh.material?.userData?.lens; if (!lm || !lm.name) { console.warn('lens kit.panelLines: the mesh needs a lens material'); return mesh; }
    mesh.material = mats.get(lm.name, { ...lm.opts, panels: p.size ?? 0.5, rivets: p.rivets ?? true }); return mesh;
  }
  function trim(mesh, p = {}) {
    const eg = new THREE.EdgesGeometry(mesh.geometry, p.angle ?? 30); const pos = eg.attributes.position; const w = p.width ?? 0.025; const I = new Inst(); const a = V(), b = V();
    for (let i = 0; i < pos.count; i += 2) { a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); const d = V().subVectors(b, a); const len = d.length(); if (len < 1e-4) continue;
      I.add('edge', M4().compose(V().addVectors(a, b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.normalize()), V(w, w, len + w))); }
    eg.dispose(); const object = I.build(); if (p.material) object.children.forEach((c) => { c.material = material(p.material); }); return { object };
  }

  // invisible meshes for the hints, ready for physics.add(group) (box / cylinder / sphere shapes)
  function colliderMeshes(list) {
    const grp = new THREE.Group(); grp.name = 'lens-colliders'; const hidden = new THREE.MeshBasicMaterial({ visible: false });
    for (const c of list) { const g = c.type === 'sphere' ? new THREE.SphereGeometry(c.radius, 12, 8) : c.type === 'cylinder' ? new THREE.CylinderGeometry(c.radius, c.radius, c.height, 12) : new THREE.BoxGeometry(...c.size);
      const m = new THREE.Mesh(g, hidden); m.position.set(...c.position); m.rotation.y = c.rotation || 0; m.userData.collider = c; grp.add(m); }
    return grp;
  }

  // ---------- night and update ----------
  function setNight(k) {
    nightU.value = THREE.MathUtils.clamp(k, 0, 1);
    bulbMat.emissiveIntensity = 0.3 + 14 * nightU.value; poolMat.opacity = 0.55 * nightU.value;
    nightListeners.forEach((f) => f(nightU.value));
  }
  setNight(o.night);
  return {
    materials: mats, material, get night() { return nightU.value; }, setNight,
    lathe, extrude, roundedBox, pipe, box, meters,
    greebles, panelLines, trim,
    colliderMeshes, building, town, props, wall, fence, rock, rocks, cliff, pier, buoy, lighthouse, tank, scaffold, tower, gantry,
    update(dt) {
      if (o.sky) { const y = o.sky.sunDirection.y; const k = THREE.MathUtils.smoothstep(-y, -0.12, 0.06); if (Math.abs(k - nightU.value) > 0.002) setNight(k); }
      animated.forEach((a) => a.update(dt));
    },
    dispose() { protos.forEach((parts) => parts.forEach((pt) => pt.geo.dispose())); protos.clear(); glassMat.dispose(); bulbMat.dispose(); paintMat.dispose(); poolMat.dispose(); poolTex.dispose(); beamMat.dispose(); if (!o.materials) mats.dispose(); },
  };
}
