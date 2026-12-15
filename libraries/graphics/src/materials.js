/**
 * lens-graphics/materials.js: procedural PBR materials and decals with no downloaded textures, for three.js r160 and later.
 *
 * Every material is drawn on the GPU once (albedo, normal, roughness/metal, ambient occlusion, emissive where it glows) into tileable render targets with
 * mipmaps, then cached. On top of the textures each material carries a live layer computed in world space: large-scale colour variation (no tiling at a glance),
 * grime in cavities, dirt rising from the ground, gravity-aligned soot/rain streaks, edge wear, optional panel seams with rivets, and weather (wet with puddles,
 * snow on up-facing surfaces, frost). Meshes without UVs use triplanar mapping. Decals project bullet holes, scorch marks, splats, cracks and posters onto any mesh.
 *
 *   import { createMaterials, createDecals } from 'lens-graphics/materials.js';
 *   const mats = createMaterials({ renderer });                               // textures are made the first time a name is asked for
 *   wall.material  = mats.get('brick', { mapping: 'world', soot: 0.6 });     // triplanar in metres: no UVs needed, bricks stay 22 cm long
 *   crate.material = mats.get('metal_painted', { color: 0x2f5d3a, wear: 0.6, panels: 0.5 });
 *   rock.material  = mats.get('stone', { mapping: 'object' });               // texture sticks to the object when it moves
 *   mats.weather(null, { wet: 0.8 });                                         // every lens material at once (or pass one material)
 *   const decals = createDecals({ scene });
 *   decals.addAt(raycaster.intersectObject(wall)[0], 'bullet');              // or decals.add('scorch', { mesh, point, normal, size: 1.2 })
 *
 * Names: concrete, asphalt, brick, plaster, planks, wood, bark, metal_brushed, metal_painted, metal_rusted, corrugated, carbon, rubber, plastic, glass, fabric,
 * leather, stone, marble, sand, ice, frost, snow, mud, skin, emissive_panel, cobble, roof_tiles.
 * createMaterials options: renderer (required), resolution ('auto': 1024 on desktop, 512 on phones; or 256 | 512 | 1024 | 2048), pixel (false, or texels per
 * tile such as 32: nearest filtering + palette quantising with ordered dither for retro/voxel looks), palette (array of hex colours for pixel mode; default 6
 * levels a channel), anisotropy (8).
 * get(name, opts) options (all optional): color / color2 (hex; each name has its own default), wear (0..1: chips, rust, scuffs baked in), seed (0), res (per material
 * texture size), mapping ('uv' | 'meters' (UVs are metres) | 'world' | 'object' (triplanar)), triplanar (true = 'world'), scale (1: multiplies the name's
 * natural tile size in metres, or the UV repeat in 'uv' mode), repeat ([x, y] UV repeats in 'uv' mode, 1), dirt (0..1, 0.25), soot (0..1 vertical streaks, 0),
 * grime (0..1 cavity darkening, 0.5), edgeWear (0..1 worn convex edges, needs bevelled geometry), variation (0..1 large-scale tint, 0.35), groundY (0: where dirt
 * rises from), panels (0, or seam spacing in metres), rivets (true with panels), emissive (glow strength for emissive_panel, 3), roughness / metalness (multipliers),
 * normalScale (1), side, transparent, opacity. The same name and options return the same material (one shader program, fewer draw calls).
 * Returned: { get(name, opts), enhance(material, opts) (adds the live layer to any MeshStandardMaterial), weather(material | null, { wet, snow, frost } each 0..1),
 *   names, sizes (natural tile metres by name), textures(name, opts) ({ map, normalMap, ormMap, emissiveMap }), dispose() }.
 * createDecals options: scene (required), max (48: oldest removed first).
 * Decal kinds: bullet, scorch, blood, paint, crack, poster. add(kind, { mesh, point, normal, size (metres, kind default), angle (random), color }) -> Mesh;
 *   addAt(intersection, kind, opts) takes a Raycaster hit. Returned: { add, addAt, clear(), dispose(), meshes }. DecalGeometry needs a plain Mesh, not InstancedMesh.
 *
 * API: createMaterials({ renderer (required), resolution: 'auto' | 256 | 512 | 1024 | 2048, pixel, palette }) -> mats (shell.mats is one)
 *   mats.get(name, { color, color2, wear: 0..1, seed, mapping: 'world' }) -> MeshStandardMaterial (names: concrete asphalt brick plaster planks wood bark metal_brushed
 *   metal_painted metal_rusted corrugated carbon rubber plastic glass fabric leather stone marble sand ice frost snow mud emissive_panel cobble roof_tiles),
 *   enhance(material, opts), weather(material | null, { wet, snow, frost }), names, sizes, textures(name, opts) -> { map, normalMap, ormMap }, dispose()
 *   createDecals({ scene, max: 48 }) -> { add(kind, { mesh, point, normal, size, color }) -> Mesh, addAt(hit, kind, opts), clear(), dispose(), meshes }
 *   (kinds: bullet scorch blood paint crack poster); materialColor(name) -> the name's default hex colour | null
 */
import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';

// name -> [kind id, default colour, second colour, natural tile size in metres, normal strength, flags]   flags: a = anti-tile (isotropic), p = physical
const LIB = {
  concrete: [0, 0x8f8b84, 0x6d6a64, 2.0, 1.0, 'a'], asphalt: [1, 0x2b2b2b, 0x4a4845, 2.0, 1.3, 'a'], brick: [2, 0x8a3f2a, 0x9b9488, 0.9, 2.2, ''],
  plaster: [3, 0xd8cfbf, 0xa89a84, 2.0, 0.7, 'a'], planks: [4, 0x8a5a33, 0x3b2414, 1.2, 1.6, ''], wood: [5, 0x8a5a33, 0x3b2414, 1.0, 0.9, ''],
  bark: [6, 0x4a3a2c, 0x1e1712, 1.0, 3.0, ''], metal_brushed: [7, 0xc8c8c8, 0x9a9a9a, 1.0, 0.4, ''], metal_painted: [8, 0x3c5a7a, 0x8a8a8a, 1.5, 1.0, ''],
  metal_rusted: [9, 0x6e6e6e, 0x7a3a16, 1.5, 1.8, 'a'], corrugated: [10, 0x9aa3a8, 0x7a3a16, 1.0, 2.5, ''], carbon: [11, 0x0c0c0d, 0x2a2a2e, 0.2, 0.6, 'p'],
  rubber: [12, 0x161616, 0x2a2a2a, 0.5, 0.6, 'a'], plastic: [13, 0xc23b2e, 0xffffff, 0.5, 0.4, ''], glass: [14, 0xffffff, 0xdfe8ee, 1.0, 0.15, 'p'],
  fabric: [15, 0x3a4a6a, 0x222a3a, 0.15, 1.0, 'p'], leather: [16, 0x5a3220, 0x2a160c, 0.3, 1.2, 'a'], stone: [17, 0x7d776d, 0x4e4a44, 2.0, 2.2, 'a'],
  marble: [18, 0xe9e6e0, 0x6b6660, 1.5, 0.2, 'p'], sand: [19, 0xc9b48a, 0xa08a62, 2.0, 1.0, ''], ice: [20, 0xa8c8dc, 0xffffff, 2.0, 0.6, 'ap'],
  frost: [21, 0xdce8f2, 0xa8c4d8, 0.5, 0.8, 'a'], snow: [22, 0xf2f5f8, 0xc0d0e4, 2.0, 0.8, 'a'], mud: [23, 0x4a3828, 0x2a1e14, 2.0, 1.4, 'a'],
  skin: [24, 0xc89478, 0xa05a48, 0.2, 0.5, ''], emissive_panel: [25, 0x1a1c20, 0xffd9a0, 1.0, 1.0, ''], cobble: [26, 0x6e695f, 0x5a5040, 1.5, 2.0, ''],
  roof_tiles: [27, 0x9a4a2e, 0x4a5a2a, 1.0, 2.4, ''],
};
/** A kind's own base colour (0xRRGGBB), or null: what an option tints or darkens when it gives no colour of its own. */
export const materialColor = (kind) => (LIB[kind] ? LIB[kind][1] : null);

const KIND_EMITS = new Set([25]);

const GEN_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const GEN_COMMON = /* glsl */`
precision highp float;
#define TAU 6.28318530718
varying vec2 vUv;
uniform float uSeed, uWear, uRes;
uniform vec3 uC1, uC2;
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031 + uSeed * .0173); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973) + uSeed * .0173); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
// gradient noise that repeats every 'per' cells: everything below tiles with no seam
float gn(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  float a = dot(h22(mod(i, per)) * 2. - 1., f);
  float b = dot(h22(mod(i + vec2(1, 0), per)) * 2. - 1., f - vec2(1, 0));
  float c = dot(h22(mod(i + vec2(0, 1), per)) * 2. - 1., f - vec2(0, 1));
  float d = dot(h22(mod(i + vec2(1, 1), per)) * 2. - 1., f - vec2(1, 1));
  return 0.5 + 0.75 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 uv, vec2 f, int oct){ float s = 0., a = .5, n = 0.; for (int i = 0; i < 9; i++) { if (i >= oct) break; s += a * gn(uv * f + float(i) * 7.31, f); n += a; f *= 2.; a *= .5; } return s / n; }
float fb(vec2 uv, float f, int oct){ return fbm(uv, vec2(f), oct); }
float ridged(vec2 uv, float f, int oct){ float s = 0., a = .5, n = 0.; vec2 F = vec2(f); for (int i = 0; i < 8; i++) { if (i >= oct) break; s += a * (1. - abs(gn(uv * F, F) * 2. - 1.)); n += a; F *= 2.; a *= .5; } return s / n; }
// cellular: x = nearest, y = second nearest, z = cell id hash, w unused
vec4 cell(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y); vec2 c = mod(i + g, per); vec2 r = g + h22(c) * 0.9 + 0.05 - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = h21(c + 7.7); } else if (d < d2) d2 = d;
  }
  return vec4(sqrt(d1), sqrt(d2), id, 0.);
}
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
`;

// one surface per kind: albedo (linear), height 0..1, roughness, metalness, emissive. uv covers one tile: [0,1) repeats with no seam.
const SURF = /* glsl */`
void surf(vec2 uv, out vec3 A, out float H, out float R, out float M, out vec3 E){
  E = vec3(0.); M = 0.;
#if KIND == 0 // concrete: blotches, aggregate, pores, faint formwork stains
  float b = fb(uv, 3., 5), f = fb(uv, 24., 4); vec4 pc = cell(uv * 150., vec2(150.));
  float pore = smoothstep(0.2, 0.06, pc.x) * step(0.82, pc.z) * (0.4 + 0.6 * fb(uv, 6., 3));
  float stain = smoothstep(0.5, 0.75, fb(uv + 0.31, 2., 4));
  vec4 ag = cell(uv * 60., vec2(60.)); float agg = smoothstep(0.35, 0.2, ag.x) * step(0.6, ag.z) * 0.12;
  A = mix(uC1, uC2, stain * 0.6) * (0.8 + 0.35 * b + 0.12 * (f - 0.5)) * (1. - pore * 0.35) * (1. + agg * (ag.z - 0.7) * 3.);
  H = 0.55 + 0.25 * b + 0.12 * f - 0.3 * pore; R = 0.82 + 0.12 * f - stain * 0.08;
#elif KIND == 1 // asphalt: stones in tar, worn lighter patches, hairline cracks
  vec4 c = cell(uv * 160., vec2(160.)); float stone = smoothstep(0.5, 0.22, c.x) * step(0.3, c.z);
  float worn = fb(uv, 3., 4); vec4 k = cell(uv * 5., vec2(5.));
  float crack = smoothstep(0.035, 0.0, k.y - k.x) * smoothstep(0.55, 0.7, fb(uv + 0.5, 4., 3));
  A = mix(uC1 * (0.6 + 0.5 * fb(uv, 40., 2)), uC2 * (0.5 + 0.7 * c.z), stone * (0.35 + 0.5 * worn));
  A *= (0.85 + 0.3 * worn) * (1. - crack * 0.75);
  H = stone * (0.25 + 0.2 * c.z) + 0.3 * fb(uv, 30., 3) - crack * 0.5; R = mix(0.95, 0.82, stone * worn);
#elif KIND == 2 // brick: running bond (4 x 12 a tile: 22.5 x 7.5 cm), tone per brick, burnt headers, recessed mortar, chipped arrises
  vec2 p = uv * vec2(4., 12.); float row = floor(p.y); p.x += mod(row, 2.) * 0.5;
  vec2 id = vec2(mod(floor(p.x), 4.), row); vec2 f = fract(p);
  float n1 = fb(uv, 16., 4), n2 = fb(uv, 64., 3);
  float dx = min(f.x, 1. - f.x) * 0.225, dy = min(f.y, 1. - f.y) * 0.075;
  float d = min(dx, dy) + (n1 - 0.5) * 0.004 - smoothstep(0.7, 0.95, fb(uv + 0.2, 32., 3)) * 0.004 * (0.5 + uWear);
  float mortar = 1. - smoothstep(0.0035, 0.0065, d);
  float bh = h21(id + 3.1), burnt = step(0.86, h21(id + 9.4));
  vec3 brick = mix(uC1 * vec3(1.1, 0.92, 0.85), uC1 * vec3(0.78, 0.7, 0.68), bh) * (0.85 + 0.3 * n1 + 0.12 * (n2 - 0.5));
  brick = mix(brick, brick * vec3(0.45, 0.4, 0.42), burnt * 0.8);
  brick *= 1. - 0.25 * smoothstep(0.55, 0.8, fb(uv + id.y * 0.13, 8., 3));
  A = mix(brick, uC2 * (0.75 + 0.4 * n2), mortar);
  H = mix(0.7 + 0.08 * n2 + 0.06 * n1 - 0.25 * (1. - smoothstep(0.0, 0.012, d)), 0.25 + 0.1 * n2, mortar);
  R = mix(0.84 + 0.1 * n2, 0.95, mortar);
#elif KIND == 3 // plaster: trowel swirls, damp patches, hairline cracks
  float b = fb(uv, 2., 5), t = fbm(uv, vec2(10., 4.), 4), f = fb(uv, 48., 3); vec4 k = cell(uv * 3., vec2(3.));
  float crack = smoothstep(0.012, 0.0, k.y - k.x) * smoothstep(0.68, 0.78, fb(uv + 0.7, 3., 3));   // rare, faint hairlines (strong ones read as black Y marks on a clean wall)
  float damp = smoothstep(0.55, 0.8, b);
  A = mix(uC1, uC2, damp * 0.7) * (0.9 + 0.12 * t + 0.06 * f) * (1. - crack * 0.18);
  H = 0.5 + 0.2 * t + 0.08 * f - crack * 0.15; R = 0.88 - damp * 0.12 + 0.06 * f;
#elif KIND == 4 || KIND == 5 // planks (6 boards a tile, staggered butt joints) and plain wood grain
  #if KIND == 4
  float rows = 6.; float r = floor(uv.y * rows); float off = h21(vec2(r, 1.3));
  float px = uv.x + off; float seg = mod(floor(px * 2.), 2.); vec2 id = vec2(seg, r); float fy = fract(uv.y * rows), fx = fract(px * 2.);
  float gap = 1. - smoothstep(0.012, 0.03, min(fy, 1. - fy)) ; gap = max(gap, 1. - smoothstep(0.003, 0.008, min(fx, 1. - fx) * 0.5));
  #else
  vec2 id = vec2(0.); float gap = 0.; float fy = uv.y; float r = 0.;
  #endif
  float tone = h21(id + 5.2);
  float warp = fbm(uv + id.x * 0.37, vec2(1., 2.), 4) * 2.2 + fbm(uv, vec2(2., 8.), 3) * 0.4;
  float t = fy * (KIND == 4 ? 2.5 : 6.) + warp + tone * 4.; float ring = fract(t);
  float late = smoothstep(0.5, 0.88, ring) * smoothstep(1.0, 0.93, ring) * (0.4 + 0.6 * h21(vec2(floor(t), id.y + 3.)));
  float grain = 1. - late;
  float fibre = fbm(uv + tone, vec2(3., 160.), 3);
  vec4 kn = cell(uv * vec2(3., 6.) + tone, vec2(3., 6.)); float knot = smoothstep(0.12, 0.0, kn.x) * step(0.8, kn.z);
  vec3 base = mix(uC1, uC1 * vec3(1.15, 1.05, 0.95), tone) * (0.8 + 0.25 * tone);
  A = mix(base, uC2, late * 0.26 + knot * 0.7) * (0.82 + 0.3 * fibre);
  A *= 1. - gap * 0.85;
  H = 0.6 + 0.03 * grain + 0.1 * fibre - knot * 0.1 - gap * 0.55; R = 0.62 + 0.25 * fibre + gap * 0.3;
#elif KIND == 6 // bark: deep vertical ridges, plates, lichen dust
  float w = fbm(uv, vec2(4., 1.), 4);
  float r2 = abs(sin((uv.x * 9. + w * 1.8) * TAU * 0.5));
  vec4 pl = cell(uv * vec2(9., 4.), vec2(9., 4.));
  float plate = smoothstep(0.0, 0.25, pl.y - pl.x);
  H = 0.25 + 0.45 * pow(r2, 0.6) * plate + 0.2 * fbm(uv, vec2(12., 3.), 4);
  float lich = smoothstep(0.62, 0.8, fb(uv + 0.4, 6., 4)) * smoothstep(0.4, 0.8, H);
  A = mix(uC2, uC1, smoothstep(0.15, 0.7, H)) * (0.85 + 0.3 * fb(uv, 30., 3));
  A = mix(A, vec3(0.32, 0.36, 0.22), lich * 0.6);
  R = 0.92 - 0.1 * H;
#elif KIND == 7 // brushed metal: fine directional streaks, a few long scratches
  float s = fbm(uv, vec2(2., 300.), 3), s2 = fbm(uv, vec2(1., 60.), 3);
  vec2 dv = vec2(uv.x + uv.y, uv.x - uv.y);
  float sc = smoothstep(0.82, 0.95, gn(dv * vec2(4., 160.), vec2(4., 160.))) * smoothstep(0.5, 0.7, fb(uv, 3., 2));
  A = uC1 * (0.86 + 0.14 * s + 0.06 * s2) + sc * 0.08; H = 0.5 + 0.08 * s - sc * 0.2; R = 0.26 + 0.14 * s2 + 0.1 * sc; M = 1.;
#elif KIND == 8 // painted metal: orange-peel paint, chips through primer to bare steel (more with wear), scratches, rust bleeding from chips
  float n = fb(uv, 6., 6), peel = fb(uv, 90., 2);
  float chipN = fb(uv + 0.17, 22., 5) * 0.8 + 0.35 * fb(uv, 4., 3);
  float thr = 1.0 - uWear * 0.45;
  float chip = smoothstep(thr, thr + 0.02, chipN);
  float primer = smoothstep(thr - 0.05, thr - 0.03, chipN) - chip;
  vec2 dv = vec2(uv.x + uv.y, uv.x - uv.y);
  float sc = smoothstep(0.86, 0.97, gn(dv * vec2(3., 220.), vec2(3., 220.))) * smoothstep(0.45, 0.75, fb(uv + 0.3, 3., 2)) * (0.3 + uWear);
  float rust = smoothstep(thr - 0.12, thr, chipN) * smoothstep(0.4, 0.7, fb(uv + 1.3, 12., 3)) * uWear;
  vec3 paint = uC1 * (0.92 + 0.12 * n + 0.03 * peel);
  vec3 steel = vec3(0.36, 0.36, 0.37) * (0.8 + 0.3 * fb(uv, 50., 2));
  A = mix(paint, vec3(0.42, 0.13, 0.07), primer * 0.9);
  A = mix(A, vec3(0.32, 0.13, 0.05), rust * (1. - chip) * 0.6);
  A = mix(A, steel, max(chip, sc));
  H = 0.6 + 0.02 * peel - primer * 0.05 - chip * 0.18 - sc * 0.1; R = mix(0.42 + 0.08 * n, 0.5, chip) + primer * 0.3 + rust * 0.3; M = max(chip, sc) * 0.9;
#elif KIND == 9 // rusted metal: pitted steel under blistered rust of many tones
  float n = fb(uv, 4., 6); float r = smoothstep(0.62 - uWear * 0.35, 0.72 - uWear * 0.3, n + 0.15 * fb(uv, 30., 3));
  vec4 pit = cell(uv * 110., vec2(110.)); float pits = smoothstep(0.22, 0.05, pit.x) * step(0.75, pit.z) * r;
  float t = fb(uv + 0.9, 16., 4);
  vec3 rustC = mix(uC2, vec3(0.25, 0.08, 0.03), t); rustC = mix(rustC, vec3(0.55, 0.3, 0.12), smoothstep(0.65, 0.85, fb(uv, 50., 2)));
  vec3 steel = uC1 * (0.6 + 0.4 * fb(uv, 60., 2));
  A = mix(steel, rustC, r) * (1. - pits * 0.4);
  H = 0.5 + r * (0.2 + 0.25 * t) - pits * 0.35; R = mix(0.4, 0.92, r); M = 1. - r;
#elif KIND == 10 // corrugated sheet: 13 ridges a metre, galvanised or painted, rust runs from the fixings line
  float s = sin(uv.x * TAU * 13.); H = 0.5 + 0.45 * s;
  float n = fb(uv, 6., 5);
  float runs = smoothstep(0.6, 0.85, fbm(uv, vec2(26., 1.), 4)) * smoothstep(0.3, 1.0, uv.y) * uWear;
  float spot = smoothstep(0.72 - uWear * 0.2, 0.85, fb(uv + 0.4, 10., 5)) * uWear;
  float rust = max(runs * 0.7, spot);
  A = mix(uC1 * (0.85 + 0.2 * n), uC2 * (0.7 + 0.5 * fb(uv, 30., 3)), rust);
  R = mix(0.45 + 0.15 * n, 0.9, rust); M = (1. - rust) * 0.65;
#elif KIND == 11 // carbon fibre: 2x2 twill, fibres catch the light along their direction
  vec2 p = uv * 24.; vec2 i = floor(p), f = fract(p);
  float dir = step(2., mod(i.x + i.y, 4.));
  float fib = dir > 0.5 ? f.y : f.x; float across = dir > 0.5 ? f.x : f.y;
  float tow = sin(across * 3.14159); float strand = 0.85 + 0.15 * sin(fib * TAU * 9.);
  A = mix(uC1, uC2, dir * 0.6 + 0.2 * tow) * strand; H = 0.4 + 0.4 * tow; R = 0.35 + 0.1 * (1. - tow);
#elif KIND == 12 // rubber: soft micro texture, dusty
  float n = fb(uv, 40., 4), d = fb(uv, 4., 4);
  A = uC1 * (0.85 + 0.3 * n) + vec3(0.03) * smoothstep(0.6, 0.8, d); H = 0.5 + 0.2 * n; R = 0.86 + 0.1 * d;
#elif KIND == 13 // plastic: moulded grain, light scuffs
  float g = fb(uv, 120., 2), d = fb(uv, 5., 4);
  vec2 dv = vec2(uv.x + uv.y, uv.x - uv.y);
  float sc = smoothstep(0.9, 0.98, gn(dv * vec2(4., 180.), vec2(4., 180.))) * smoothstep(0.5, 0.7, d);
  A = uC1 * (0.95 + 0.06 * g) + sc * 0.06; H = 0.5 + 0.15 * g - sc * 0.1; R = 0.36 + 0.08 * g + 0.25 * sc + 0.1 * smoothstep(0.6, 0.8, d);
#elif KIND == 14 // glass: clear, with faint smudges and dust in the roughness
  float sm = fb(uv, 3., 5), du = fb(uv, 40., 3);
  A = uC1; H = 0.5; R = 0.02 + 0.14 * smoothstep(0.55, 0.85, sm) + 0.05 * smoothstep(0.7, 0.9, du);
#elif KIND == 15 // fabric: plain weave threads with fuzz
  vec2 p = uv * 64.; vec2 i = floor(p), f = fract(p);
  float over = mod(i.x + i.y, 2.);
  float wx = sin(f.x * 3.14159), wy = sin(f.y * 3.14159);
  float th = mix(wy, wx, over); float fuzz = fb(uv, 200., 2);
  A = mix(uC2, uC1, th * 0.6 + 0.4) * (0.9 + 0.2 * fuzz) * (0.92 + 0.15 * fb(uv, 3., 3)); H = 0.3 + 0.5 * th + 0.1 * fuzz; R = 0.95;
#elif KIND == 16 // leather: pebbled grain, creases
  vec4 c = cell(uv * 70., vec2(70.)); float peb = smoothstep(0.0, 0.4, c.y - c.x);
  float crease = smoothstep(0.82, 0.95, ridged(uv, 2., 4)) * 0.5;
  float tone = fb(uv, 4., 4);
  A = mix(uC2, uC1, 0.75 + 0.25 * peb) * (0.8 + 0.35 * tone) * (1. - crease * 0.3);
  H = 0.3 + 0.4 * peb - crease * 0.3; R = 0.5 + 0.15 * (1. - peb) + crease * 0.1;
#elif KIND == 17 // stone: fractured facets, layers, mineral speckle, lichen
  float b = fb(uv, 3., 7), m = fb(uv, 12., 5); vec4 c = cell(uv * 12. + b * 0.8, vec2(12.)); float facet = c.y - c.x;
  vec4 c2 = cell(uv * 30., vec2(30.)); float strata = fbm(uv, vec2(1., 10.), 4); float sp = fb(uv, 160., 2);
  H = 0.28 + 0.32 * b + 0.22 * m + 0.05 * smoothstep(0.0, 0.25, facet) + 0.1 * ridged(uv + b * 0.3, 5., 4) + 0.03 * smoothstep(0., 0.2, c2.y - c2.x) + 0.04 * sp;
  vec3 col = mix(uC2, uC1, 0.55 + 0.45 * smoothstep(0.25, 0.75, b * 0.6 + m * 0.4 + 0.2 * strata - 0.1)) * (0.92 + 0.16 * c.z);
  col = mix(col, col * vec3(1.12, 1.0, 0.86), smoothstep(0.5, 0.8, strata) * 0.6);
  col *= 0.85 + 0.25 * sp; col *= 1. - 0.15 * smoothstep(0.08, 0.0, facet);
  float lich = smoothstep(0.7, 0.85, fb(uv + 0.9, 8., 5)) * 0.8;
  A = mix(col, vec3(0.42, 0.42, 0.24), lich * 0.55); R = 0.78 + 0.15 * sp - lich * 0.05;
#elif KIND == 18 // marble: warped veins, soft clouds, polished
  float w = fb(uv, 3., 6);
  float v = abs(sin((uv.x * 2. + uv.y + w * 2.6) * 3.14159 * 2.));
  float vein = pow(1. - v, 10.) + 0.4 * pow(1. - abs(sin((uv.x - uv.y * 2. + fb(uv + 0.5, 5., 5) * 2.) * TAU)), 24.);
  A = mix(uC1 * (0.94 + 0.08 * fb(uv, 6., 4)), uC2, clamp(vein, 0., 1.) * 0.85); H = 0.5 - vein * 0.04; R = 0.1 + 0.05 * fb(uv, 30., 3);
#elif KIND == 19 // sand: grains and wind ripples
  float g = fb(uv, 200., 2), d = fb(uv, 3., 4);
  float rip = sin((uv.y * 14. + fb(uv, 2., 4) * 3. + uv.x * 2.) * TAU);
  A = mix(uC2, uC1, 0.6 + 0.3 * (d - 0.5) + 0.04 * rip) * (0.88 + 0.24 * g); H = 0.5 + 0.2 * rip + 0.15 * g; R = 0.95;
#elif KIND == 20 // ice: blue depth, white fractures, trapped bubbles, frosty patches
  vec4 k = cell(uv * 4., vec2(4.)); float fr = smoothstep(0.03, 0.0, k.y - k.x);
  vec4 bb = cell(uv * 50., vec2(50.)); float bub = smoothstep(0.1, 0.04, bb.x) * step(0.8, bb.z);
  float frost = smoothstep(0.55, 0.8, fb(uv, 5., 5));
  A = mix(uC1 * (0.7 + 0.35 * fb(uv, 3., 4)), uC2, max(fr * 0.8, max(bub * 0.5, frost * 0.6)));
  H = 0.5 - fr * 0.25 + frost * 0.1; R = 0.04 + frost * 0.5 + fr * 0.2;
#elif KIND == 21 // frost: feathery crystals over a pale ground
  float f1 = ridged(uv, 6., 5); vec4 c = cell(uv * 18., vec2(18.));
  float cry = smoothstep(0.75, 0.95, f1) + 0.4 * smoothstep(0.08, 0.0, c.y - c.x);
  A = mix(uC2, uC1, 0.5 + 0.5 * clamp(cry, 0., 1.)); H = 0.4 + 0.4 * cry; R = 0.55 - 0.2 * cry;
#elif KIND == 22 // snow: soft wind-sculpted drifts, cool blue hollows, sunlit crystal sparkle grains
  float b = fb(uv, 3., 5), dr = fbm(uv, vec2(2., 7.), 4), g = h21(floor(uv * uRes)), g2 = h21(floor(uv * uRes * 0.5) + 19.3);
  H = 0.35 + 0.4 * b + 0.2 * dr;
  A = mix(uC2, uC1, smoothstep(0.2, 0.72, H)) * (0.96 + 0.06 * dr);
  float sp = max(step(0.988, g), step(0.992, g2) * 0.7);
  R = 0.68 - sp * 0.58;
#elif KIND == 23 // mud: lumps, wet hollows with standing water
  float b = fb(uv, 4., 6), f = fb(uv, 30., 3);
  H = 0.35 + 0.45 * b + 0.1 * f; float wet = smoothstep(0.5, 0.35, H);
  A = mix(uC1, uC2, wet * 0.8 + 0.2 * f) * (0.85 + 0.2 * fb(uv, 8., 3)); R = mix(0.9, 0.18, wet);
#elif KIND == 24 // skin: fine pores, subtle sub-dermal warmth, natural roughness
  vec4 c = cell(uv * 72., vec2(72.)); float pore = smoothstep(0.16, 0.05, c.x);
  float m = fb(uv, 4., 4), red = smoothstep(0.48, 0.82, fb(uv + 0.6, 3., 4));
  A = mix(uC1, uC2, red * 0.26) * (0.96 + 0.06 * m) * (1. - pore * 0.06); H = 0.54 - pore * 0.16 + 0.08 * fb(uv, 40., 3); R = 0.58 + 0.12 * m + pore * 0.08;
#elif KIND == 25 // emissive panel: dark housings with light cells, some off, a few flickering-dim
  vec2 p = uv * vec2(4., 4.); vec2 i = floor(p), f = fract(p);
  float on = step(0.25, h21(i + 2.)), dim = 0.5 + 0.5 * h21(i + 8.);
  vec2 q = abs(f - 0.5); float box = max(q.x, q.y);
  float lens = 1. - smoothstep(0.36, 0.38, box); float bezel = smoothstep(0.38, 0.4, box) * (1. - smoothstep(0.46, 0.48, box));
  float n = fb(uv, 30., 3);
  A = mix(uC1 * (0.85 + 0.3 * n), vec3(0.22, 0.22, 0.21), lens);
  E = uC2 * lens * on * dim * (0.85 + 0.15 * (1. - length(f - 0.5) * 1.6));
  H = 0.5 + bezel * 0.3 - lens * 0.1; R = mix(0.5, 0.15, lens); M = (1. - lens) * 0.6;
#elif KIND == 26 // cobble: rounded setts with dirt in the joints
  vec4 c = cell(uv * vec2(9., 9.), vec2(9.)); float e = c.y - c.x;
  float dome = sqrt(smoothstep(0.0, 0.55, e)); float n = fb(uv, 30., 3);
  vec3 st = mix(uC1 * vec3(0.8, 0.82, 0.85), uC1 * vec3(1.1, 1.0, 0.88), c.z) * (0.6 + 0.35 * n) * (0.75 + 0.25 * dome);
  A = mix(uC2 * (0.9 + 0.5 * n), st, smoothstep(0.03, 0.1, e)); H = 0.2 + 0.6 * dome + 0.08 * n; R = mix(0.95, 0.82 - 0.12 * c.z, dome);
#elif KIND == 27 // roof tiles: overlapping curved clay tiles, 4 courses a metre, moss in the laps
  vec2 p = uv * vec2(5., 4.); float row = floor(p.y); p.x += mod(row, 2.) * 0.5;
  vec2 id = vec2(mod(floor(p.x), 5.), row); vec2 f = fract(p);
  float curve = sin(f.x * 3.14159);
  float yb = f.y - 0.12 * (1. - curve);                       // the exposed edge bows with the tile's curve
  float lap = 1. - fract(yb);
  float edge = smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x);
  float tone = h21(id + 1.7); float n = fb(uv, 20., 4);
  H = (0.2 + 0.55 * lap + 0.2 * curve) * edge;
  float moss = smoothstep(0.3, 0.0, lap) * smoothstep(0.5, 0.8, fb(uv + 0.3, 6., 4));
  A = uC1 * (0.75 + 0.4 * tone) * (0.85 + 0.25 * n) * (0.55 + 0.45 * smoothstep(0.0, 0.25, lap));
  A = mix(A, uC2, moss * 0.8); A *= 0.5 + 0.5 * edge; R = 0.8 + 0.1 * n;
#endif
}`;

const GEN_FRAG = /* glsl */`
uniform float uPass, uPixel, uLevels, uDither, uPalN; uniform vec3 uPal[16];
float bayer4(vec2 p){ ivec2 i = ivec2(mod(p, 4.)); int k = i.x + i.y * 4;
  float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.); return (m[k] + .5) / 16.; }
void main(){
  vec3 A, E; float H, R, M;
  vec2 uv = vUv;
  if (uPixel > 0.5) uv = (floor(vUv * uRes) + 0.5) / uRes;
  surf(uv, A, H, R, M, E);
  if (uPass < 0.5) { gl_FragColor = vec4(clamp(H, 0., 1.), clamp(R, 0.02, 1.), clamp(M, 0., 1.), 1.); return; }
  if (uPass > 1.5) { gl_FragColor = vec4(max(E, 0.), 1.); return; }
  A = clamp(A, 0., 1.);
  if (uPixel > 0.5) { // retro: quantise in display space with an ordered dither
    vec3 s = pow(A, vec3(1. / 2.2)) + (bayer4(gl_FragCoord.xy) - 0.5) * uDither;
    if (uPalN > 0.5) { float bd = 9.; vec3 best = s; for (int i = 0; i < 16; i++) { if (float(i) >= uPalN) break; vec3 d = s - uPal[i]; float dd = dot(d, d); if (dd < bd) { bd = dd; best = uPal[i]; } } s = best; }
    else s = floor(s * uLevels + 0.5) / uLevels;
    A = pow(clamp(s, 0., 1.), vec3(2.2));
  }
  gl_FragColor = vec4(A, 1.);
}`;

// normal and occlusion from the height pass (wraps, so the seams stay invisible)
const DERIVE_FRAG = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D uH; uniform float uPass, uRes, uNS;
float h(vec2 o){ return texture2D(uH, fract(vUv + o / uRes)).r; }
void main(){
  if (uPass < 0.5) {
    float s = uNS * uRes / 128.;
    float dx = (h(vec2(1, 0)) - h(vec2(-1, 0))) * 0.75 + (h(vec2(2, 0)) - h(vec2(-2, 0))) * 0.125;
    float dy = (h(vec2(0, 1)) - h(vec2(0, -1))) * 0.75 + (h(vec2(0, 2)) - h(vec2(0, -2))) * 0.125;
    // pack height in alpha so Parallax Occlusion Mapping (POM) needs zero extra textures
    gl_FragColor = vec4(normalize(vec3(-dx * s, -dy * s, 1.)) * 0.5 + 0.5, clamp(h(vec2(0.)), 0., 1.)); return;
  }
  vec4 c = texture2D(uH, vUv); float o = 0.; float r = uRes / 128.;
  for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996; float rad = r * (1.5 + float(i) * 0.9); o += max(0., h(vec2(cos(a), sin(a)) * rad) - c.r); }
  gl_FragColor = vec4(clamp(1. - o * 0.35, 0.15, 1.), c.g, c.b, 1.);
}`;

// ---------- the live layer: injected into MeshStandard/Physical materials ----------
const LIVE_VERT_PARS = 'varying vec3 vLgW, vLgN, vLgP, vLgPN;\n#ifdef LG_OBJ\nvarying vec3 vLgM0, vLgM1, vLgM2;\n#endif\nuniform vec2 uLgRepeat;\n';
const LIVE_VERT = /* glsl */`
{ vec4 lgL = vec4(transformed, 1.0); vec3 lgN = objectNormal; mat3 lgR = mat3(modelMatrix);
#ifdef USE_INSTANCING
  lgL = instanceMatrix * lgL; lgN = mat3(instanceMatrix) * lgN; lgR = lgR * mat3(instanceMatrix);
#endif
  vec4 lgWp = modelMatrix * lgL; vLgW = lgWp.xyz; vLgN = normalize(mat3(modelMatrix) * lgN);
#ifdef LG_OBJ
  vLgP = transformed; vLgPN = objectNormal; vLgM0 = lgR[0]; vLgM1 = lgR[1]; vLgM2 = lgR[2];
#else
  vLgP = vLgW; vLgPN = vLgN;
#endif
}`;
const UV_SCALE = ['MAP vMapUv', 'NORMALMAP vNormalMapUv', 'ROUGHNESSMAP vRoughnessMapUv', 'METALNESSMAP vMetalnessMapUv', 'AOMAP vAoMapUv', 'EMISSIVEMAP vEmissiveMapUv']
  .map((s) => { const [d, v] = s.split(' '); return `#ifdef USE_${d}\n${v} *= uLgRepeat;\n#endif`; }).join('\n');

const LIVE_FRAG_PARS = /* glsl */`
varying vec3 vLgW, vLgN, vLgP, vLgPN;
#ifdef LG_OBJ
varying vec3 vLgM0, vLgM1, vLgM2;
#endif
uniform vec4 uLgA;   // dirt, soot, grime, variation
uniform vec4 uLgB;   // edgeWear, groundY, panels (m), rivets
uniform vec3 uLgWl, uLgWg; // local and global weather: wet, snow, frost
uniform float uLgSize, uLgNS, uLgPom;
#ifdef LG_TRI
uniform sampler2D lgAlb, lgNrm, lgOrm, lgEmi;
#endif
#ifdef LG_POM
vec2 lgPomUv(vec2 uv, vec3 viewDirW, vec3 nW, sampler2D hTex) {
  vec3 dp1 = dFdx(vLgW), dp2 = dFdy(vLgW);
  vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, nW), dp1perp = cross(nW, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invMax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
  vec3 V = normalize(vec3(dot(viewDirW, T * invMax), dot(viewDirW, B * invMax), max(abs(dot(viewDirW, nW)), 0.18)));
  float distFade = 1.0 - smoothstep(12.0, 42.0, length(cameraPosition - vLgW));
  float depth = uLgPom * distFade;
  if (depth < 0.0005) return uv;
  const int STEPS = 8;
  float layerD = 1.0 / float(STEPS), curD = 0.0;
  vec2 deltaUv = (V.xy / V.z) * depth / float(STEPS);
  vec2 curUv = uv;
  float h = 1.0 - texture2D(hTex, curUv).a;
  for (int i = 0; i < STEPS; i++) {
    if (curD >= h) break;
    curUv -= deltaUv;
    h = 1.0 - texture2D(hTex, curUv).a;
    curD += layerD;
  }
  vec2 prevUv = curUv + deltaUv;
  float afterD = h - curD, beforeD = (1.0 - texture2D(hTex, prevUv).a) - (curD - layerD);
  float w = clamp(afterD / (afterD - beforeD + 1e-5), 0.0, 1.0);
  return mix(curUv, prevUv, w);
}
#endif
float lgH3(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float lgN3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(lgH3(i), lgH3(i + vec3(1,0,0)), f.x), mix(lgH3(i + vec3(0,1,0)), lgH3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(lgH3(i + vec3(0,0,1)), lgH3(i + vec3(1,0,1)), f.x), mix(lgH3(i + vec3(0,1,1)), lgH3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float lgF3(vec3 p){ return (lgN3(p) * 0.57 + lgN3(p * 2.07 + 3.1) * 0.29 + lgN3(p * 4.13 + 7.7) * 0.14); }
vec4 lgTex(sampler2D t, vec2 uv){
  vec4 c = texture2D(t, uv);
#ifdef LG_ANTI
  c = mix(c, texture2D(t, mat2(.8, -.6, .6, .8) * uv * .71 + vec2(.37, .61)), smoothstep(.3, .7, lgN3(vec3(uv * .43, 1.7))));
#endif
  return c; }
// screen-space bump from a scalar height (Mikkelsen): grooves, rivets, snow lumps on any mesh
vec3 lgBump(vec3 pos, vec3 n, float hgt){ vec3 dpx = dFdx(pos), dpy = dFdy(pos); float dhx = dFdx(hgt), dhy = dFdy(hgt);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx); float det = dot(dpx, r1); vec3 g = sign(det) * (dhx * r1 + dhy * r2); return normalize(abs(det) * n - g); }
`;

const TRI_PREP = /* glsl */`
vec3 lgPN = normalize(vLgPN); vec3 lgWt = pow(abs(lgPN), vec3(6.)); lgWt /= (lgWt.x + lgWt.y + lgWt.z);
vec3 lgSg = step(0., lgPN) * 2. - 1.; vec3 lgPp = vLgP / uLgSize;
vec2 lgUx = vec2(lgPp.z * lgSg.x, lgPp.y), lgUy = vec2(lgPp.x * lgSg.y, lgPp.z) + 0.31, lgUz = vec2(-lgPp.x * lgSg.z, lgPp.y) + 0.57;
#define LGTRI(t) (lgTex(t, lgUx) * lgWt.x + lgTex(t, lgUy) * lgWt.y + lgTex(t, lgUz) * lgWt.z)
vec4 lgOrmS = LGTRI(lgOrm);
`;
const TRI_MAP = 'diffuseColor *= LGTRI(lgAlb);';
const TRI_ROUGH = 'float roughnessFactor = roughness * lgOrmS.g;';
const TRI_METAL = 'float metalnessFactor = metalness * lgOrmS.b;';
const TRI_NORMAL = /* glsl */`
{ vec3 tx = texture2D(lgNrm, lgUx).xyz * 2. - 1., ty = texture2D(lgNrm, lgUy).xyz * 2. - 1., tz = texture2D(lgNrm, lgUz).xyz * 2. - 1.;
  tx.xy *= uLgNS; ty.xy *= uLgNS; tz.xy *= uLgNS;
  tx.x *= lgSg.x; ty.x *= lgSg.y; tz.x *= -lgSg.z;
  tx = vec3(tx.xy + lgPN.zy, abs(tx.z) * lgPN.x); ty = vec3(ty.xy + lgPN.xz, abs(ty.z) * lgPN.y); tz = vec3(tz.xy + lgPN.xy, abs(tz.z) * lgPN.z);
  vec3 nw = normalize(tx.zyx * lgWt.x + ty.xzy * lgWt.y + tz.xyz * lgWt.z);
#ifdef LG_OBJ
  nw = normalize(mat3(vLgM0, vLgM1, vLgM2) * nw);
#endif
  normal = normalize((viewMatrix * vec4(nw, 0.)).xyz); }`;
const TRI_EMIT = 'totalEmissiveRadiance *= LGTRI(lgEmi).rgb;';

const LIVE_FRAG = /* glsl */`
{ vec3 nW = normalize(vLgN); float up = nW.y; vec3 upV = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
  float ao = 1.0;
#ifdef LG_TRI
  ao = lgOrmS.r;
#elif defined(USE_AOMAP)
  ao = texture2D(aoMap, vAoMapUv).r;
#endif
  vec3 P = vLgW; float bumpH = 0.;
  // large-scale variation: the eye never finds the tile repeat
  float mv = lgF3(P * 0.23 + 4.0);
  diffuseColor.rgb *= 1. + (mv - 0.5) * uLgA.w * vec3(1.0, 0.92, 0.85);
  roughnessFactor = clamp(roughnessFactor * (1. + (lgN3(P * 0.9) - 0.5) * uLgA.w * 0.5), 0.02, 1.);
  // grime settles in cavities
  diffuseColor.rgb *= mix(1., ao * ao, uLgA.z);
#ifdef LG_PANELS
  { vec3 an = abs(vLgPN); vec2 pp = an.x > an.y && an.x > an.z ? vLgP.zy : (an.y > an.z ? vLgP.xz : vLgP.xy);
    pp /= uLgB.z; vec2 c = floor(pp), f = fract(pp); float hs = lgH3(vec3(c, 3.1)); vec2 sc = vec2(1.);
    if (hs > 0.62) { sc.x = 2.; f.x = fract(f.x * 2.); } else if (hs > 0.34) { sc.y = 2.; f.y = fract(f.y * 2.); }
    vec2 e = min(f, 1. - f) * uLgB.z / sc; float d = min(e.x, e.y);
    float seam = 1. - smoothstep(0.0015, 0.005, d);
    float riv = 0.;
    if (uLgB.w > 0.5) { float along = (e.x < e.y ? f.y * uLgB.z / sc.y : f.x * uLgB.z / sc.x); float rp = fract(along / 0.09) - 0.5;
      riv = (1. - smoothstep(0.004, 0.0065, length(vec2(rp * 0.09, d - 0.016)))) * step(0.03, along) ; }
    bumpH += -seam * 0.004 + riv * 0.003;
    diffuseColor.rgb *= 1. - seam * 0.55; diffuseColor.rgb *= 1. + riv * 0.1; roughnessFactor = mix(roughnessFactor, 0.9, seam * 0.6);
    ao *= 1. - seam * 0.4; }
#endif
  // dirt rising from the ground and lying in patches
  if (uLgA.x > 0.) {
    float hgt = P.y - uLgB.y; float rise = 1. - smoothstep(0., 0.25 + 1.4 * lgN3(vec3(P.xz * 1.3, 2.)), hgt);
    float patchy = smoothstep(0.55, 0.85, lgF3(P * 0.7 + 9.)) * 0.6;
    float d = clamp(max(rise * rise * 0.9, patchy) * uLgA.x * (0.7 + 0.6 * (1. - ao)), 0., 1.);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.1, 0.075), d * 0.85); roughnessFactor = mix(roughnessFactor, 0.95, d); metalnessFactor *= 1. - d;
  }
  // soot and rain streaks: run down vertical faces, gravity-aligned whatever the mesh's UVs
  if (uLgA.y > 0.) {
    float vert = 1. - abs(up); vec2 hn = normalize(nW.xz + 1e-5); float along = dot(P.xz, vec2(hn.y, -hn.x));
    float s = lgF3(vec3(along * 3.1, P.y * 0.16, 1.3 + hn.x)) * 0.7 + lgN3(vec3(along * 11., P.y * 0.6, 4.)) * 0.3;
    float streak = smoothstep(0.48, 0.8, s) * vert * uLgA.y;
    diffuseColor.rgb *= 1. - streak * 0.7; roughnessFactor = mix(roughnessFactor, 0.97, streak * 0.5);
  }
  // worn convex edges (curvature from the normal's screen derivative: needs bevelled or smooth geometry)
  if (uLgB.x > 0.) {
    float curv = length(fwidth(nW)) / max(length(fwidth(P)), 1e-5);
    float ew = smoothstep(8., 30., curv) * smoothstep(0.35, 0.6, lgN3(P * 18.)) * uLgB.x;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.55, 0.56), ew * 0.8); metalnessFactor = mix(metalnessFactor, 1., ew * 0.8); roughnessFactor = mix(roughnessFactor, 0.35, ew);
  }
  // weather: wet darkens porous surfaces, polishes, pools on flats; snow on up-faces; frost everywhere
  vec3 W = max(uLgWl, uLgWg);
  if (W.x > 0.) {
    float por = smoothstep(0.3, 0.9, roughnessFactor) * (1. - metalnessFactor);
    diffuseColor.rgb *= mix(1., 0.45, W.x * por);
    roughnessFactor = mix(roughnessFactor, 0.06, W.x * 0.85);
    float pud = smoothstep(0.8, 0.96, up) * smoothstep(0.52, 0.62, lgF3(vec3(P.xz * 0.35, 5.)) + (1. - ao) * 0.5) * smoothstep(0.3, 0.8, W.x);
    diffuseColor.rgb *= 1. - pud * 0.35; roughnessFactor = mix(roughnessFactor, 0.0, pud); normal = normalize(mix(normal, upV, pud));
  }
  if (W.y > 0.) {
    float sn = lgF3(P * 1.7 + 2.);
    float m = smoothstep(0.42, 0.62, up + (sn - 0.5) * 0.45 + (W.y - 1.) * 0.7 + (1. - ao) * 0.08) * step(0.001, W.y);
    m = max(m, smoothstep(0.78, 0.95, sn + (1. - abs(up)) * 0.1) * W.y * 0.25 * step(-0.2, up));   // a dusting caught on rough vertical faces
    bumpH += m * sn * 0.03;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.94) * (0.92 + 0.08 * sn), m); roughnessFactor = mix(roughnessFactor, 0.72, m); metalnessFactor *= 1. - m;
    normal = normalize(mix(normal, upV, m * 0.6));
  }
  if (W.z > 0.) {
    float fr = W.z * smoothstep(0.3, 0.8, lgF3(P * 9.) * 0.6 + (1. - ao) * 0.5 + 0.25 * (1. - abs(up)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.85, 0.92), fr * 0.75); roughnessFactor = mix(roughnessFactor, 0.45, fr); metalnessFactor *= 1. - fr * 0.8;
    bumpH += fr * lgN3(P * 60.) * 0.0015;
  }
  if (bumpH != 0.) normal = lgBump(-vViewPosition, normal, bumpH);
  ${'lgAoOut = ao;'}
}`;

const DEF = { dirt: 0.25, soot: 0, grime: 0.5, variation: 0.35, edgeWear: 0, groundY: 0, panels: 0, rivets: true };

function isMobile() { return typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || ''); }

export function createMaterials(opts = {}) {
  const o = { resolution: 'auto', pixel: false, palette: null, anisotropy: 8, ...opts };
  const { renderer } = o;
  if (!renderer) throw new Error('createMaterials needs { renderer }');
  const autoRes = (renderer.capabilities.maxTextureSize >= 8192 && !isMobile()) ? 1024 : 512;
  const baseRes = o.resolution === 'auto' ? autoRes : o.resolution;
  const aniso = Math.min(o.anisotropy, renderer.capabilities.getMaxAnisotropy());

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad); const qCam = new THREE.Camera();
  const genPrograms = new Map();
  const genUniforms = { uSeed: { value: 0 }, uWear: { value: 0.5 }, uRes: { value: 512 }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() },
    uPass: { value: 0 }, uPixel: { value: 0 }, uLevels: { value: 6 }, uDither: { value: 0.045 }, uPalN: { value: 0 }, uPal: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) } };
  if (o.palette) o.palette.slice(0, 16).forEach((h, i) => { const c = new THREE.Color(h); c.convertLinearToSRGB(); genUniforms.uPal.value[i].set(c.r, c.g, c.b); genUniforms.uPalN.value = Math.min(16, o.palette.length); });
  const deriveMat = new THREE.ShaderMaterial({ vertexShader: GEN_VERT, fragmentShader: DERIVE_FRAG, uniforms: { uH: { value: null }, uPass: { value: 0 }, uRes: { value: 512 }, uNS: { value: 1 } }, depthTest: false, depthWrite: false });
  const genMat = (kind) => {
    if (!genPrograms.has(kind)) genPrograms.set(kind, new THREE.ShaderMaterial({ vertexShader: GEN_VERT, fragmentShader: GEN_COMMON + SURF + GEN_FRAG, defines: { KIND: kind }, uniforms: genUniforms, depthTest: false, depthWrite: false }));
    return genPrograms.get(kind);
  };
  const texCache = new Map(); const matCache = new Map(); const live = new Set();
  const globalWeather = { value: new THREE.Vector3() };

  function makeTarget(res, srgb, pixel) {
    const filt = pixel ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
    const rt = new THREE.WebGLRenderTarget(res, res, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: !pixel,
      minFilter: filt, magFilter: pixel ? THREE.NearestFilter : THREE.LinearFilter, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace });
    rt.texture.anisotropy = pixel ? 1 : aniso; return rt;
  }
  function draw(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(qScene, qCam); }

  function textures(name, p = {}) {
    const lib = LIB[name]; if (!lib) throw new Error(`lens materials: unknown name '${name}' (have: ${Object.keys(LIB).join(', ')})`);
    const pixel = p.pixel ?? o.pixel; const res = pixel ? (typeof pixel === 'number' ? pixel : 64) : (p.res || baseRes);
    const key = JSON.stringify([name, p.color ?? null, p.color2 ?? null, p.wear ?? null, p.seed ?? 0, res, !!pixel]);
    if (texCache.has(key)) return texCache.get(key);
    const [kind, c1, c2, , ns] = lib;
    const prevRT = renderer.getRenderTarget(); const prevXR = renderer.xr.enabled; renderer.xr.enabled = false;
    const prevTM = renderer.toneMapping;
    genUniforms.uSeed.value = p.seed ?? 0; genUniforms.uWear.value = p.wear ?? (kind === 9 ? 0.6 : kind === 8 ? 0.35 : 0.3); genUniforms.uRes.value = res;
    genUniforms.uC1.value.set(p.color ?? c1); genUniforms.uC2.value.set(p.color2 ?? c2); genUniforms.uPixel.value = pixel ? 1 : 0;
    const hRT = new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const gm = genMat(kind);
    genUniforms.uPass.value = 0; draw(gm, hRT);
    const map = makeTarget(res, true, pixel); genUniforms.uPass.value = 1; draw(gm, map);
    let emissiveMap = null;
    if (KIND_EMITS.has(kind)) { emissiveMap = makeTarget(res, true, pixel); genUniforms.uPass.value = 2; draw(gm, emissiveMap); }
    const du = deriveMat.uniforms; du.uH.value = hRT.texture; du.uRes.value = res; du.uNS.value = ns;
    const normalMap = makeTarget(res, false, pixel); du.uPass.value = 0; draw(deriveMat, normalMap);
    const ormMap = makeTarget(res, false, pixel); du.uPass.value = 1; draw(deriveMat, ormMap);
    hRT.dispose();
    renderer.setRenderTarget(prevRT); renderer.xr.enabled = prevXR; renderer.toneMapping = prevTM;
    const t = { map: map.texture, normalMap: normalMap.texture, ormMap: ormMap.texture, emissiveMap: emissiveMap ? emissiveMap.texture : null, targets: [map, normalMap, ormMap, emissiveMap].filter(Boolean) };
    texCache.set(key, t); return t;
  }

  // the live layer: works on any MeshStandardMaterial (lens textures or not)
  function enhance(mat, p = {}, tex = null, lib = null) {
    const mapping = p.triplanar === true ? 'world' : (p.mapping || (p.triplanar ? p.triplanar : 'uv'));
    const tri = tex && (mapping === 'world' || mapping === 'object');
    const q = { ...DEF, ...p };
    const size = (lib ? lib[3] : 1) * (p.scale ?? 1);
    const rep = mapping === 'meters' ? [1 / size, 1 / size] : (p.repeat ? (Array.isArray(p.repeat) ? p.repeat : [p.repeat, p.repeat]) : [p.scale ?? 1, p.scale ?? 1]);
    const POM_KINDS = new Set([2, 4, 6, 17, 22, 23, 26, 27]);
    const pomAmt = !tri && !(o.pixel || p.pixel) && mat.normalMap
      ? (typeof p.parallax === 'number' ? p.parallax : (p.parallax === false ? 0 : (lib && POM_KINDS.has(lib[0]) ? 0.024 : 0)))
      : 0;
    const u = {
      uLgA: { value: new THREE.Vector4(q.dirt, q.soot, q.grime, (o.pixel || p.pixel) ? 0 : q.variation) },
      uLgB: { value: new THREE.Vector4(q.edgeWear, q.groundY, q.panels || 1, q.rivets ? 1 : 0) },
      uLgWl: { value: new THREE.Vector3(p.weather?.wet || 0, p.weather?.snow || 0, p.weather?.frost || 0) }, uLgWg: globalWeather,
      uLgRepeat: { value: new THREE.Vector2(rep[0], rep[1]) }, uLgSize: { value: size }, uLgNS: { value: p.normalScale ?? 1 }, uLgPom: { value: pomAmt },
      lgAlb: { value: tri ? tex.map : null }, lgNrm: { value: tri ? tex.normalMap : null }, lgOrm: { value: tri ? tex.ormMap : null }, lgEmi: { value: tri ? tex.emissiveMap : null },
    };
    const anti = !!(lib && lib[5].includes('a') && !(o.pixel || p.pixel));
    mat.defines = { ...(mat.defines || {}), ...(tri ? { LG_TRI: '' } : {}), ...(mapping === 'object' && tri ? { LG_OBJ: '' } : {}), ...(q.panels ? { LG_PANELS: '' } : {}), ...(anti ? { LG_ANTI: '' } : {}), ...(pomAmt > 0 ? { LG_POM: '' } : {}) };
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      if (prev && prev !== mat.onBeforeCompile) prev(sh, r);
      Object.assign(sh.uniforms, u);
      sh.vertexShader = LIVE_VERT_PARS + sh.vertexShader
        .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + LIVE_VERT)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + UV_SCALE);
      let f = LIVE_FRAG_PARS + sh.fragmentShader;
      const pomChunk = pomAmt > 0 ? '#if defined(LG_POM) && defined(USE_NORMALMAP)\nvec2 lgPomOff = lgPomUv(vNormalMapUv, normalize(cameraPosition - vLgW), normalize(vLgN), normalMap) - vNormalMapUv;\n#endif\n' : '';
      if (tri) {
        f = f.replace('#include <map_fragment>', TRI_PREP + TRI_MAP)
          .replace('#include <roughnessmap_fragment>', TRI_ROUGH).replace('#include <metalnessmap_fragment>', TRI_METAL)
          .replace('#include <normal_fragment_maps>', TRI_NORMAL);
      } else {
        if (pomAmt > 0) {
          f = f.replace('#include <map_fragment>', pomChunk + (anti
            ? '#ifdef USE_MAP\n diffuseColor *= lgTex(map, vMapUv + lgPomOff);\n#endif'
            : '#ifdef USE_MAP\n diffuseColor *= texture2D(map, vMapUv + lgPomOff);\n#endif'))
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness;\n#ifdef USE_ROUGHNESSMAP\n roughnessFactor *= texture2D(roughnessMap, vRoughnessMapUv + lgPomOff).g;\n#endif')
            .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replaceAll('vNormalMapUv', '(vNormalMapUv + lgPomOff)'));
        } else if (anti) {
          f = f.replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor *= lgTex(map, vMapUv);\n#endif');
        }
      }
      f = f.replace('void main() {', 'float lgAoOut = 1.0;\nvoid main() {')
        .replace('#include <emissivemap_fragment>', () => (tri && tex.emissiveMap ? TRI_EMIT : '#include <emissivemap_fragment>') + '\n' + LIVE_FRAG)
        .replace('#include <aomap_fragment>', tri ? '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= lgAoOut; reflectedLight.indirectSpecular *= mix(1., lgAoOut, 0.6);' : '#include <aomap_fragment>');
      sh.fragmentShader = f;
    };
    const ck = `lg|${tri ? mapping : 'uv'}|${q.panels ? 1 : 0}|${anti ? 1 : 0}|${pomAmt > 0 ? 1 : 0}|${tex && tex.emissiveMap ? 1 : 0}`;
    const prevKey = mat.customProgramCacheKey && mat.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => '';
    mat.customProgramCacheKey = () => prevKey() + ck;
    mat.userData.lens = { uniforms: u, opts: p };
    // a clone (juice.js hit flash clones materials) keeps the live layer and shares its uniforms: three's copy() drops onBeforeCompile and the LG_ defines and JSON-copies userData (textures warn)
    mat.clone = function () { const ud = this.userData; this.userData = {}; const c = new this.constructor().copy(this); this.userData = ud; Object.assign(c, { userData: { ...ud }, defines: { ...this.defines }, onBeforeCompile: this.onBeforeCompile, customProgramCacheKey: this.customProgramCacheKey, clone: this.clone }); return c; };
    mat.needsUpdate = true; live.add(mat);
    return mat;
  }

  function get(name, p = {}) {
    const key = name + JSON.stringify(p);
    if (matCache.has(key)) return matCache.get(key);
    const lib = LIB[name]; const tex = textures(name, p);
    const mapping = p.triplanar === true ? 'world' : (p.mapping || 'uv'); const tri = mapping === 'world' || mapping === 'object';
    const phys = lib[5].includes('p');
    const M = phys ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const m = new M({ roughness: p.roughness ?? 1, metalness: p.metalness ?? 1, side: p.side ?? THREE.FrontSide });
    if (!tri) { m.map = tex.map; m.normalMap = tex.normalMap; m.roughnessMap = tex.ormMap; m.metalnessMap = tex.ormMap; m.aoMap = tex.ormMap; m.normalScale.setScalar(p.normalScale ?? 1); if (tex.emissiveMap) m.emissiveMap = tex.emissiveMap; }
    else { m.map = null; } // triplanar samples its own uniforms
    if (tex.emissiveMap) { m.emissive.set(0xffffff); m.emissiveIntensity = p.emissive ?? 3; }
    const kind = lib[0];
    if (kind === 14) { Object.assign(m, { transmission: 1, thickness: 0.02, ior: 1.5, metalness: 0, roughness: p.roughness ?? 1, specularIntensity: 1, transparent: false }); }
    if (kind === 11) { m.clearcoat = 1; m.clearcoatRoughness = 0.08; }
    if (kind === 18) { m.clearcoat = 0.6; m.clearcoatRoughness = 0.12; }
    if (kind === 20) { m.clearcoat = 1; m.clearcoatRoughness = 0.05; m.ior = 1.31; }
    if (kind === 15) { m.sheen = 1; m.sheenRoughness = 0.6; m.sheenColor = new THREE.Color(p.color ?? lib[1]).multiplyScalar(1.5); }
    if (p.transparent) { m.transparent = true; m.opacity = p.opacity ?? 1; }
    if (o.pixel || p.pixel) m.flatShading = !!p.flatShading;
    const defaults = { edgeWear: kind === 8 ? 0.5 : 0 };
    enhance(m, { ...defaults, ...p, mapping }, tex, lib);
    m.name = `lens-${name}`; m.userData.lens.name = name;
    matCache.set(key, m); return m;
  }

  function weather(mat, w = {}) {
    const apply = (v) => { if (w.wet !== undefined) v.x = w.wet; if (w.snow !== undefined) v.y = w.snow; if (w.frost !== undefined) v.z = w.frost; };
    if (!mat) { apply(globalWeather.value); return; }
    if (!mat.userData.lens) enhance(mat, {});
    apply(mat.userData.lens.uniforms.uLgWl.value);
  }

  return {
    get, enhance: (m, p) => enhance(m, p), weather, textures, names: Object.keys(LIB), sizes: Object.fromEntries(Object.entries(LIB).map(([k, v]) => [k, v[3]])),
    dispose() { texCache.forEach((t) => t.targets.forEach((r) => r.dispose())); texCache.clear(); matCache.forEach((m) => m.dispose()); matCache.clear(); genPrograms.forEach((m) => m.dispose()); deriveMat.dispose(); quad.geometry.dispose(); },
  };
}

// ---------- decals ----------
const DECAL_SIZE = { bullet: 0.12, scorch: 1.4, blood: 0.8, paint: 0.9, crack: 1.0, poster: 0.9 };
function rnd(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function decalCanvas(kind, v) {
  const N = 256; const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'); const R = rnd(v * 7919 + kind.length * 31);
  const nrm = document.createElement('canvas'); nrm.width = nrm.height = N; const gn = nrm.getContext('2d'); gn.fillStyle = 'rgb(128,128,255)'; gn.fillRect(0, 0, N, N);
  const C = N / 2;
  if (kind === 'bullet') {
    const rg = g.createRadialGradient(C, C, 0, C, C, C * 0.95); rg.addColorStop(0, 'rgba(8,6,5,1)'); rg.addColorStop(0.16, 'rgba(10,8,7,1)'); rg.addColorStop(0.22, 'rgba(70,64,58,0.95)'); rg.addColorStop(0.45, 'rgba(110,100,90,0.5)'); rg.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = rg; g.fillRect(0, 0, N, N);
    g.strokeStyle = 'rgba(20,18,16,0.8)'; g.lineWidth = 2;
    for (let i = 0; i < 9; i++) { const a = R() * 6.28; let r = C * 0.2; g.beginPath(); g.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r); let aa = a; while (r < C * (0.5 + R() * 0.4)) { r += 6 + R() * 8; aa += (R() - 0.5) * 0.5; g.lineTo(C + Math.cos(aa) * r, C + Math.sin(aa) * r); } g.stroke(); }
    // the hole's rim as a normal map: a crater
    const img = gn.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = (x - C) / C, dy = (y - C) / C, d = Math.hypot(dx, dy) + 1e-4; const s = d < 0.18 ? -1 : Math.max(0, 1 - Math.abs(d - 0.24) / 0.12) * 0.9; const k = (x + y * N) * 4;
      img.data[k] = 128 + (dx / d) * s * 110; img.data[k + 1] = 128 - (dy / d) * s * 110; img.data[k + 2] = 255; img.data[k + 3] = 255; }
    gn.putImageData(img, 0, 0);
  } else if (kind === 'scorch') {
    for (let i = 0; i < 60; i++) { const a = R() * 6.28, r = R() * C * 0.6, s = C * (0.15 + R() * 0.45); const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r; const rg = g.createRadialGradient(x, y, 0, x, y, s); rg.addColorStop(0, `rgba(5,4,3,${0.25 + R() * 0.2})`); rg.addColorStop(1, 'rgba(5,4,3,0)'); g.fillStyle = rg; g.fillRect(0, 0, N, N); }
    g.strokeStyle = 'rgba(10,8,6,0.16)'; g.lineWidth = 1;
    for (let i = 0; i < 50; i++) { const a = R() * 6.28; const r0 = C * (0.2 + R() * 0.2), r1 = C * (0.45 + R() * 0.4); g.beginPath(); g.moveTo(C + Math.cos(a) * r0, C + Math.sin(a) * r0); g.lineTo(C + Math.cos(a) * r1, C + Math.sin(a) * r1); g.stroke(); }
    const G = 12, grid = Array.from({ length: (G + 1) * (G + 1) }, () => R()); // soot is blotchy, never a clean gradient: a value-noise mask
    const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, a = grid[i + j * (G + 1)], b = grid[i + 1 + j * (G + 1)], c = grid[i + (j + 1) * (G + 1)], d = grid[i + 1 + (j + 1) * (G + 1)];
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
    const img = g.getImageData(0, 0, N, N);
    for (let k = 0; k < img.data.length; k += 4) { const x = (k / 4) % N, y = (k / 4 / N) | 0; const n = vn(x / N * G * 0.999, y / N * G * 0.999); img.data[k + 3] *= Math.min(1, Math.max(0, 0.35 + n * 0.9) * (0.9 + R() * 0.2)); }
    g.putImageData(img, 0, 0);
  } else if (kind === 'blood' || kind === 'paint') {
    const col = kind === 'blood' ? [70, 4, 4] : [[220, 40, 30], [30, 120, 220], [240, 200, 30], [40, 180, 80], [230, 230, 230]][v % 5];
    const f = (a) => `rgba(${col[0]},${col[1]},${col[2]},${a})`;
    g.fillStyle = f(0.95); g.beginPath(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * 6.28; const r = C * (0.28 + 0.12 * R()); g.lineTo(C + Math.cos(a) * r, C + Math.sin(a) * r); } g.fill();
    for (let i = 0; i < 26; i++) { const a = R() * 6.28, d = C * (0.3 + R() * 0.6), r = 2 + R() * (kind === 'blood' ? 9 : 12); g.beginPath(); g.arc(C + Math.cos(a) * d, C + Math.sin(a) * d, r, 0, 6.28); g.fill();
      g.lineWidth = r * 0.8; g.strokeStyle = f(0.9); g.beginPath(); g.moveTo(C + Math.cos(a) * C * 0.3, C + Math.sin(a) * C * 0.3); g.lineTo(C + Math.cos(a) * d, C + Math.sin(a) * d); g.stroke(); }
    if (kind === 'blood') for (let i = 0; i < 5; i++) { const x = C + (R() - 0.5) * C * 0.6; g.lineWidth = 3 + R() * 4; g.beginPath(); g.moveTo(x, C); g.lineTo(x + (R() - 0.5) * 4, C + C * (0.4 + R() * 0.5)); g.stroke(); }
  } else if (kind === 'crack') {
    g.strokeStyle = 'rgba(15,12,10,0.9)'; g.lineCap = 'round';
    const branch = (x, y, a, len, w, depth) => { if (depth > 5 || w < 0.4) return; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); let px = x, py = y; for (let s = 0; s < len; s += 6) { a += (R() - 0.5) * 0.6; px += Math.cos(a) * 6; py += Math.sin(a) * 6; g.lineTo(px, py); if (R() < 0.08) branch(px, py, a + (R() - 0.5) * 1.6, len * 0.5, w * 0.6, depth + 1); } g.stroke(); };
    for (let i = 0; i < 4; i++) branch(C, C, R() * 6.28, C * (0.6 + R() * 0.4), 3.5, 0);
  } else if (kind === 'poster') {
    const hue = (v * 67) % 360; g.fillStyle = `hsl(${hue},45%,62%)`; g.fillRect(28, 12, N - 56, N - 24);
    g.fillStyle = `hsl(${(hue + 180) % 360},50%,22%)`; g.fillRect(40, 30, N - 80, 70);
    g.fillStyle = '#f2ead8'; g.font = 'bold 38px Impact, Arial Black, sans-serif'; g.textAlign = 'center'; g.fillText(['CONCERT', 'WANTED', 'GRAND SALE', 'CIRCUS', 'VOTE'][v % 5], C, 80);
    g.fillStyle = `hsl(${(hue + 30) % 360},35%,30%)`; g.beginPath(); g.arc(C, 150, 36, 0, 6.28); g.fill();
    g.fillStyle = 'rgba(30,25,20,0.8)'; for (let i = 0; i < 5; i++) g.fillRect(50, 200 + i * 9, (N - 100) * (0.5 + R() * 0.5), 4);
    const img = g.getImageData(0, 0, N, N); // age: fade, stains, torn edges
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (x + y * N) * 4; if (!img.data[k + 3]) continue; const n = R(); const fade = 0.75 + 0.2 * Math.sin(x * 0.03 + y * 0.05 + v);
      for (let c = 0; c < 3; c++) img.data[k + c] = img.data[k + c] * fade * (0.92 + n * 0.08) + 20 * (1 - fade);
      const e = Math.min(x - 28, N - 28 - x, y - 12, N - 12 - y); if (e < 6 && R() < 0.5) img.data[k + 3] = 0; }
    g.putImageData(img, 0, 0);
    g.clearRect(N - 70 - R() * 20, 12, 60, 30 + R() * 30); // a torn corner
  }
  return { cv, nrm };
}

export function createDecals(opts = {}) {
  const o = { max: 48, ...opts }; const { scene } = o;
  if (!scene) throw new Error('createDecals needs { scene }');
  const meshes = []; const mats = new Map(); const helper = new THREE.Object3D(); const orient = new THREE.Euler();
  function material(kind, v, color) {
    const key = kind + v + (color ?? '');
    if (mats.has(key)) return mats.get(key);
    const { cv, nrm } = decalCanvas(kind, v);
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const normalMap = kind === 'bullet' ? new THREE.CanvasTexture(nrm) : null;
    const m = new THREE.MeshStandardMaterial({ map, normalMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      roughness: kind === 'blood' ? 0.25 : kind === 'paint' ? 0.5 : 0.9, metalness: 0, color: color ?? 0xffffff });
    mats.set(key, m); return m;
  }
  function add(kind, p) {
    if (!DECAL_SIZE[kind]) throw new Error(`lens decals: unknown kind '${kind}'`);
    const { mesh, point, normal } = p; const s = p.size ?? DECAL_SIZE[kind] * (0.8 + Math.random() * 0.4);
    helper.position.copy(point); helper.lookAt(point.clone().add(normal)); helper.rotateZ(p.angle ?? (kind === 'poster' ? (Math.random() - 0.5) * 0.12 : Math.random() * 6.28));
    orient.copy(helper.rotation);
    const geo = new DecalGeometry(mesh, point, orient, new THREE.Vector3(s, kind === 'poster' ? s * 1.4 : s, Math.max(0.3, s)));
    const d = new THREE.Mesh(geo, material(kind, p.variant ?? (Math.random() * 4 | 0), p.color)); d.receiveShadow = true; d.renderOrder = 2;
    scene.add(d); meshes.push(d);
    while (meshes.length > o.max) { const old = meshes.shift(); scene.remove(old); old.geometry.dispose(); }
    return d;
  }
  return {
    meshes, add,
    addAt(hit, kind, p = {}) { if (!hit) return null; const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld); return add(kind, { ...p, mesh: hit.object, point: hit.point, normal: n }); },
    clear() { meshes.splice(0).forEach((m) => { scene.remove(m); m.geometry.dispose(); }); },
    dispose() { this.clear(); mats.forEach((m) => { m.map.dispose(); if (m.normalMap) m.normalMap.dispose(); m.dispose(); }); mats.clear(); },
  };
}
