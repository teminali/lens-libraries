/**
 * lens-graphics/assets.js: hybrid CC0 real-world asset loader (Poly Haven HDRIs, photoscanned PBR materials, and 522+ Megascans-grade 3D props;
 * AmbientCG textures; bundled rigged .glb mannequins (ours) + 46-clip CC0 mocap library + studio glTF characters) with automatic offline fallback
 * to lens-graphics procedural parts, for three.js r160 and later.
 *
 * Gives games real Unreal / Blender-level lighting (16-bit CC0 HDRIs), real photoscanned PBR textures & 3D environment props (boulders, cliffs,
 * fir trees, barrels, lanterns, crates), and studio-rigged .glb characters + mocap without API keys — while guaranteeing zero broken screens when
 * offline by falling back seamlessly to sky.js, materials.js, and figure.js.
 *
 *   import { loadHDRI, loadPBR, loadProp, scatterProps, loadCharacter, loadMocap } from 'lens-graphics/assets.js';
 *   const env = await loadHDRI('alpine_snow', { renderer, scene, sky });                 // real 2K CC0 Poly Haven HDRI; keeps sky.js PMREM if offline
 *   const rockMat = await loadPBR('granite_rock', { renderer, materials, repeat: 4 });   // real photoscanned PBR; falls back to materials.get('stone')
 *   const boulder = await loadProp('boulder', { scene, position: [4, 0, -6], sky });     // real CC0 Poly Haven 3D photoscan; procedural fallback offline
 *   const mech = await loadCharacter('mech', { scene, height: 1.82, heightAt });   // a bundled armoured mannequin (ours) + 46-clip CC0 mocap attached
 *
 * Exports:
 *   HDRI_PRESETS, PBR_PRESETS, PROP_PRESETS, CHARACTER_PRESETS, MOCAP_URL
 *   loadHDRI(presetOrUrl, { renderer, scene?, sky?, resolution?: '1k'|'2k'|'4k', background?: false, timeout?: 6000 }) -> Promise<{ texture, envMap, fallback, dispose }>
 *   loadPBR(presetOrId, { renderer?, materials?, target?, resolution?: '1k'|'2k', repeat?: 1, fallback?: 'stone', timeout?: 18000 }) -> Promise<MeshStandardMaterial>
 *   streamPBR(presetOrId, { renderer?, materials?, sky?, resolution?: '1k'|'2k', repeat?: 1, color?, roughness?, timeout?: 18000 }) -> MeshStandardMaterial (instant frame-0 procedural PBR material, streams 2K Poly Haven maps in background — zero startup await)
 *   loadProp(presetOrId, { scene?, resolution?: '1k'|'2k', position?, rotation?, scale?, heightAt?, shadows?: true, sky?, materials?, timeout?: 9000 }) -> Promise<{ object, meshes, fallback, dispose }>
 *   scatterProps(presetOrId, points, opts?) -> Promise<{ group, items, fallback, dispose }>
 *   loadCharacter(presetOrUrl, { scene?, height?, heightAt?, mocap?: true, animations?, fallbackFigure?, timeout?: 9000, ...modelOpts }) -> Promise<Body>
 *   loadMocap(body, url?: MOCAP_URL, opts?) -> Promise<string[]>
 *   searchPolyHaven(type?: 'textures'|'hdris'|'models', query?: '', limit?: 12) -> Promise<Array<{ id, name, categories, tags }>>
 *   searchAmbientCG(query?: '', limit?: 12) -> Promise<Array<{ id, name, tags, preview }>>
 *
 * API: loadHDRI(preset | url, { renderer, scene, sky, resolution: '1k' | '2k' | '4k', background: false }) -> Promise<{ texture, envMap, fallback, dispose }>
 *   (presets: golden_hour, alpine_snow, mountain_sun, tropical_beach, overcast_forest, sunset_coast, studio_soft, night_clear)
 *   streamPBR(preset, { renderer, materials, sky, resolution, repeat, color }) -> MeshStandardMaterial at once (2K maps stream in after: no await)
 *   loadPBR(preset, { renderer, materials, resolution, repeat, fallback }) -> Promise<MeshStandardMaterial>
 *   (PBR presets: cedar_planks, wood_planks, stone_tiles, granite_tile, granite_rock, cobblestone, castle_wall, concrete_wall, brick_wall, snow_pack ...)
 *   loadProp(preset, { scene, position, rotation, scale, heightAt, shadows }) -> Promise<{ object, meshes, fallback, dispose }>
 *   scatterProps(preset, [{ x, z, y?, scale?, rotY? }], { scene, heightAt, sky, shadows }) -> Promise<{ group, items, fallback, dispose }>
 *   (prop presets: boulder, boulder_2, barrel, wooden_crate, lantern, concrete_barrier, fern, statue ...)
 *   loadCharacter(preset | url, { scene, height, heightAt, mocap: true }) -> Promise<Body> (the figure.js body interface); loadMocap(body, url, opts) -> Promise<string[]> (clip names)
 *   searchPolyHaven(type: 'textures' | 'hdris' | 'models', query, limit) -> Promise<[{ id, name, categories, tags }]>; searchAmbientCG(query, limit) -> Promise<[{ id, name, tags, preview }]>
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadModel, preloadModel } from './model.js';
import { createFigure } from './figure.js';
import { createMaterials } from './materials.js';

let _HDRLoader = null;
// three renamed RGBELoader to HDRLoader (about r180). Asking for the one a version does not have is a 404 in the console (alpine leg 5, three@0.160: HDRLoader.js) or a deprecation warning,
// so the revision picks the first try and the other one is the fallback.
async function getHDRLoader() {
  if (_HDRLoader) return _HDRLoader;
  const first = Number(THREE.REVISION) >= 180 ? ['HDRLoader', 'RGBELoader'] : ['RGBELoader', 'HDRLoader'];
  for (const name of first) {
    try { const mod = await import(`three/addons/loaders/${name}.js`); _HDRLoader = mod[name]; if (_HDRLoader) return _HDRLoader; } catch (_) { /* the other name */ }
  }
  return _HDRLoader;
}
const _STREAM_MATS = new WeakMap();

function localAsset(rel) {
  try {
    if (typeof import.meta?.url === 'string' && !import.meta.url.startsWith('data:')) {
      return new URL(rel, import.meta.url).href;
    }
  } catch (_) {}
  return rel.replace(/^\.\.\//, './');
}

export const MOCAP_URL = localAsset('../assets/anims/universal_mocap.glb');

export const HDRI_PRESETS = {
  alpine_snow: 'kloppenheim_06_puresky',
  mountain_sun: 'kloofendal_48d_partly_cloudy_puresky',
  tropical_beach: 'syferfontein_18d_clear_puresky',
  golden_hour: 'golden_bay',
  overcast_forest: 'autumn_forest_04',
  sunset_coast: 'kiara_1_dawn',
  studio_soft: 'studio_small_09',
  night_clear: 'moonless_golf',
};

export const PBR_PRESETS = {
  snow_pack: { id: 'snow_02', fallback: 'snow' },
  granite_rock: { id: 'rock_face_03', fallback: 'stone' },
  cliff_rock: { id: 'aerial_rocks_02', fallback: 'stone' },
  forest_ground: { id: 'forest_leaves_02', fallback: 'mud' },
  beach_sand: { id: 'coast_sand_01', fallback: 'sand' },
  pine_bark: { id: 'pine_bark', fallback: 'bark' },
  brick_wall: { id: 'red_brick', fallback: 'brick' },
  cobblestone: { id: 'cobblestone_floor_01', fallback: 'cobble' },
  stone_tiles: { id: 'stone_tiles_02', fallback: 'stone' },
  granite_tile: { id: 'granite_tile_02', fallback: 'stone' },
  slate_floor: { id: 'slate_floor_02', fallback: 'cobble' },
  castle_wall: { id: 'castle_brick_07', fallback: 'stone' },
  wood_planks: { id: 'wood_planks', fallback: 'planks' },
  cedar_planks: { id: 'brown_planks_05', fallback: 'planks' },
  asphalt_road: { id: 'asphalt_02', fallback: 'asphalt' },
  concrete_wall: { id: 'concrete_wall_008', fallback: 'concrete' },
  chipped_concrete: { id: 'chipped_concrete', fallback: 'concrete' },
};

export const PROP_PRESETS = {
  boulder: { id: 'boulder_01', fallback: 'rock', maxDim: 2.6 },
  boulder_2: { id: 'namaqualand_boulder_02', fallback: 'rock', maxDim: 2.8 },
  boulder_3: { id: 'namaqualand_boulder_03', fallback: 'rock', maxDim: 2.4 },
  cliff: { id: 'coastal_cliff_01', fallback: 'rock', maxDim: 11.0 },
  cliff_tall: { id: 'coastal_cliff_02', fallback: 'rock', maxDim: 13.0 },
  coast_rock: { id: 'coast_rocks_01', fallback: 'rock', maxDim: 2.0 },
  barrel: { id: 'wine_barrel_01', fallback: 'barrel', maxDim: 0.96 }, // a plain barrel is weathered wood; the red drum is asked for by name
  explosive_barrel: { id: 'Barrel_01', fallback: 'barrel', maxDim: 0.94 },
  metal_barrel: { id: 'Barrel_02', fallback: 'barrel', maxDim: 0.94 },
  wine_barrel: { id: 'wine_barrel_01', fallback: 'barrel', maxDim: 0.96 },
  wooden_crate: { id: 'wooden_crate_01', fallback: 'crate', maxDim: 0.78 },
  wooden_crate_2: { id: 'wooden_crate_02', fallback: 'crate', maxDim: 0.82 },
  military_crate: { id: 'wooden_military_crate', fallback: 'crate', maxDim: 1.05 },
  treasure_chest: { id: 'treasure_chest', fallback: 'crate', maxDim: 0.95 },
  concrete_barrier: { id: 'concrete_road_barrier', fallback: 'rock', maxDim: 2.6 },
  concrete_barrier_2: { id: 'concrete_road_barrier_02', fallback: 'rock', maxDim: 2.4 },
  lantern: { id: 'Lantern_01', fallback: 'lantern', maxDim: 0.48 },
  wooden_lantern: { id: 'wooden_lantern_01', fallback: 'lantern', maxDim: 0.56 },
  statue: { id: 'gothic_statue', fallback: 'rock', maxDim: 2.4 },
  marble_bust: { id: 'marble_bust_01', fallback: 'rock', maxDim: 0.95 },
  fir_tree: { id: 'fir_tree_01', fallback: 'tree', maxDim: 7.4 },
  fir_sapling: { id: 'fir_sapling_medium', fallback: 'tree', maxDim: 3.6 },
  island_tree: { id: 'island_tree_01', fallback: 'tree', maxDim: 5.5 },
  fern: { id: 'fern_02', fallback: 'fern', maxDim: 1.05 },
  grass_clump: { id: 'grass_medium_01', fallback: 'fern', maxDim: 0.85 },
  moss: { id: 'moss_01', fallback: 'fern', maxDim: 0.9 },
  dead_trunk: { id: 'dead_tree_trunk', fallback: 'log', maxDim: 3.4 },
  crate: { id: 'wooden_crate_01', fallback: 'crate', maxDim: 0.82 },
  cart: { id: 'CoffeeCart_01', fallback: 'crate', maxDim: 2.2 },
  covered_car: { id: 'covered_car', fallback: 'crate', maxDim: 4.5 },
};

export const CHARACTER_PRESETS = {
  human_explorer: { url: localAsset('../assets/models/human_explorer.glb'), mocap: true, fallback: { kind: 'human', build: 'male', seed: 1, outfit: { jacket: true, trousers: 'long', boots: true } } },
  human_runner: { url: localAsset('../assets/models/human_runner.glb'), mocap: true, fallback: { kind: 'human', build: 'female', seed: 2, hair: 'ponytail', outfit: { jacket: true, trousers: 'long', boots: true } } },
  human_guardian: { url: localAsset('../assets/models/human_guardian.glb'), mocap: true, fallback: { kind: 'human', build: 'male', seed: 8, outfit: { jacket: true, trousers: 'long', boots: true } } },
  mech: { url: localAsset('../assets/models/mech.glb'), mocap: true, fallback: { kind: 'human', build: 'male', seed: 1, outfit: { jacket: true, trousers: 'long', boots: true } } },
  mech_slim: { url: localAsset('../assets/models/mech_slim.glb'), mocap: true, fallback: { kind: 'human', build: 'female', seed: 2, outfit: { jacket: true, trousers: 'long', boots: true } } },
  training_dummy: { url: localAsset('../assets/models/training_dummy.glb'), mocap: true, fallback: { kind: 'human', build: 'male', seed: 3 } },
  hyperrig_guardian: { url: localAsset('../assets/models/hyperrig_guardian.glb'), mocap: true, fallback: { kind: 'human', build: 'male', seed: 12, outfit: { jacket: true, trousers: 'long', boots: true } } },
  universal_mannequin: { url: MOCAP_URL, mocap: false, fallback: { kind: 'human', build: 'male', seed: 4 } },
  soldier: { url: 'https://threejs.org/examples/models/gltf/Soldier.glb', mocap: false, fallback: { kind: 'human', build: 'male', seed: 9, outfit: { jacket: true, trousers: 'long', boots: true, belt: true } } },
  michelle: { url: 'https://threejs.org/examples/models/gltf/Michelle.glb', mocap: true, fallback: { kind: 'human', build: 'female', seed: 7, hair: 'ponytail', outfit: { jacket: true, trousers: 'long', boots: true } } },
  xbot: { url: 'https://threejs.org/examples/models/gltf/Xbot.glb', mocap: false, fallback: { kind: 'robot', seed: 1 } },
  robot: { url: 'https://threejs.org/examples/models/gltf/RobotExpressive/RobotExpressive.glb', mocap: false, fallback: { kind: 'robot', seed: 2 } },
};

const HDRI_CACHE = new Map();
const PBR_CACHE = new Map();
const PROP_CACHE = new Map();

function withTimeout(promise, ms = 6000) {
  let id;
  return Promise.race([
    promise.finally(() => clearTimeout(id)),
    new Promise((_, rej) => { id = setTimeout(() => rej(new Error(`asset timeout (${ms}ms)`)), ms); }),
  ]);
}

async function fetchJson(url, timeout = 5000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const id = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
  try {
    const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    if (id) clearTimeout(id);
  }
}

function loadTex(loader, url, srgb, repeat, aniso, timeout) {
  return withTimeout(new Promise((resolve, reject) => {
    loader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (repeat) t.repeat.set(repeat[0], repeat[1]);
      t.anisotropy = aniso;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
      resolve(t);
    }, undefined, reject);
  }), timeout);
}

/**
 * Loads a real 16-bit CC0 Poly Haven HDRI (or custom .hdr URL) into a PMREM environment map.
 * Automatically falls back cleanly (keeping sky.js procedural environment) if offline or blocked.
 */
export async function loadHDRI(presetOrUrl, opts = {}) {
  const { renderer, scene = null, sky = null, resolution = '2k', background = false, timeout = 6000 } = opts;
  if (!renderer) throw new Error('loadHDRI needs { renderer }');
  const id = HDRI_PRESETS[presetOrUrl] || presetOrUrl;
  const url = /^https?:\/\/|^\.?\/|^data:/.test(id) ? id : `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/${resolution}/${id}_${resolution}.hdr`;
  const key = `${url}|${resolution}`;
  try {
    let entry = HDRI_CACHE.get(key);
    if (!entry) {
      const LoaderCtor = await getHDRLoader();
      const loader = new LoaderCtor();
      loader.setCrossOrigin('anonymous');
      const hdr = await withTimeout(loader.loadAsync(url), timeout);
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const rt = pmrem.fromEquirectangular(hdr);
      hdr.dispose();
      pmrem.dispose();
      entry = { rt, envMap: rt.texture };
      HDRI_CACHE.set(key, entry);
    }
    if (sky && typeof sky.setEnvironment === 'function') sky.setEnvironment(entry.envMap);
    else if (scene) scene.environment = entry.envMap;
    if (background && scene) scene.background = entry.envMap;
    return { texture: entry.envMap, envMap: entry.envMap, url, fallback: false, dispose() { /* cached */ } };
  } catch (err) {
    return { texture: null, envMap: scene?.environment || null, url, fallback: true, error: err, dispose() {} };
  }
}

/**
 * Loads a real CC0 photoscanned PBR material from Poly Haven (diffuse, GL normal, roughness, AO) and optionally wraps it
 * with materials.js live weather/variation. Falls back automatically to materials.js procedural PBR when offline.
 */
export async function loadPBR(presetOrId, opts = {}) {
  const spec = PBR_PRESETS[presetOrId] || { id: presetOrId, fallback: opts.fallback || 'stone' };
  const resolution = opts.resolution || '1k';
  const rep = Array.isArray(opts.repeat) ? opts.repeat : (typeof opts.repeat === 'number' ? [opts.repeat, opts.repeat] : [1, 1]);
  const aniso = opts.renderer ? Math.min(8, opts.renderer.capabilities.getMaxAnisotropy()) : 4;
  const timeout = opts.timeout ?? 18000;
  const key = `${spec.id}|${resolution}|${rep.join(',')}`;
  if (PBR_CACHE.has(key) && !opts.fresh) return PBR_CACHE.get(key);

  try {
    const files = await fetchJson(`https://api.polyhaven.com/files/${encodeURIComponent(spec.id)}`, timeout);
    const pickUrl = (ch) => {
      const block = files?.[ch]?.[resolution];
      if (!block) return null;
      return (block.jpg || block.png || block.exr || Object.values(block)[0])?.url || null;
    };
    const diffUrl = pickUrl('Diffuse') || pickUrl('col');
    const nrmUrl = pickUrl('nor_gl') || pickUrl('Normal');
    const roughUrl = pickUrl('Rough') || pickUrl('arm');
    const aoUrl = pickUrl('AO');
    if (!diffUrl) throw new Error(`no diffuse map for ${spec.id}`);
    const tl = new THREE.TextureLoader();
    tl.setCrossOrigin('anonymous');
    const [map, normalMap, roughnessMap, aoMap] = await Promise.all([
      loadTex(tl, diffUrl, true, rep, aniso, timeout),
      nrmUrl ? loadTex(tl, nrmUrl, false, rep, aniso, timeout).catch(() => null) : Promise.resolve(null),
      roughUrl ? loadTex(tl, roughUrl, false, rep, aniso, timeout).catch(() => null) : Promise.resolve(null),
      aoUrl ? loadTex(tl, aoUrl, false, rep, aniso, timeout).catch(() => null) : Promise.resolve(null),
    ]);
    if (opts.target && opts.target.isMeshStandardMaterial) {
      const t = opts.target;
      t.map = map; t.normalMap = normalMap; t.roughnessMap = roughnessMap; t.aoMap = aoMap;
      t.color.setHex(0xffffff);
      t.roughness = roughnessMap ? 1 : (opts.roughness ?? 0.85);
      t.metalness = opts.metalness ?? 0;
      t.normalScale.set(opts.normalScale ?? 1.15, opts.normalScale ?? 1.15);
      t.userData.source = { provider: 'polyhaven', id: spec.id, resolution, fallback: false };
      t.needsUpdate = true;
      return t;
    }
    const mat = new THREE.MeshStandardMaterial({
      map, normalMap, roughnessMap, aoMap,
      roughness: roughnessMap ? 1 : (opts.roughness ?? 0.85),
      metalness: opts.metalness ?? 0,
      normalScale: new THREE.Vector2(opts.normalScale ?? 1.15, opts.normalScale ?? 1.15),
    });
    if (opts.materials && typeof opts.materials.enhance === 'function') {
      opts.materials.enhance(mat, { variation: opts.variation ?? 0.2, dirt: opts.dirt ?? 0.1, grime: opts.grime ?? 0.25, weather: opts.weather });
    }
    if (opts.sky && typeof opts.sky.setupMaterial === 'function') opts.sky.setupMaterial(mat);
    mat.name = `ph-${spec.id}`;
    mat.userData.source = { provider: 'polyhaven', id: spec.id, resolution, fallback: false };
    PBR_CACHE.set(key, mat);
    return mat;
  } catch (err) {
    if (opts.target && opts.target.isMeshStandardMaterial) return opts.target;
    if (opts.materials && typeof opts.materials.get === 'function') {
      const fb = opts.materials.get(opts.fallback || spec.fallback || 'stone', { repeat: rep, ...opts.fallbackOpts });
      fb.userData.source = { provider: 'procedural-fallback', id: spec.id, fallback: true, error: err?.message };
      return fb;
    }
    const fb = new THREE.MeshStandardMaterial({ color: opts.color ?? 0x888888, roughness: opts.roughness ?? 0.85 });
    fb.userData.source = { provider: 'basic-fallback', id: spec.id, fallback: true, error: err?.message };
    return fb;
  }
}

const STREAM_BASE_COLORS = {
  planks: 0x7c593e, cedar_planks: 0x7c593e, wood_planks: 0x7c593e,
  stone: 0x9b968c, stone_tiles: 0xa49f96, granite_tile: 0x8b8680, granite_rock: 0x7e7a74, castle_wall: 0x786557,
  cobble: 0x74726e, cobblestone: 0x74726e, slate_floor: 0x5c626b,
  concrete: 0x8d8f92, concrete_wall: 0x8d8f92, chipped_concrete: 0x8d8f92,
  brick: 0x8c4e3e, brick_wall: 0x8c4e3e, snow: 0xe4eaf0, snow_pack: 0xe4eaf0,
};

/**
 * Non-blocking streaming PBR material: returns a CSM-ready MeshStandardMaterial synchronously on frame 0
 * (instant procedural PBR grain via materials.js — never a flat untextured box, even offline — and streams
 * real 2K/1K Poly Haven diffuse/normal/roughness/AO maps onto it in the background with zero startup await).
 */
export function streamPBR(presetOrId, opts = {}) {
  const spec = PBR_PRESETS[presetOrId] || { id: presetOrId, fallback: opts.fallback || 'stone' };
  const baseColor = opts.color ?? STREAM_BASE_COLORS[presetOrId] ?? STREAM_BASE_COLORS[spec.fallback] ?? 0x8f8a82;
  const rep = Array.isArray(opts.repeat) ? opts.repeat : (typeof opts.repeat === 'number' ? [opts.repeat, opts.repeat] : [1, 1]);
  const matOpts = {
    color: baseColor,
    roughness: opts.roughness ?? 0.84,
    metalness: opts.metalness ?? 0,
    envMapIntensity: opts.envMapIntensity ?? 0.85,
  };
  // Instant frame-0 procedural PBR textures so surfaces look crisp on frame 0 and offline before Poly Haven arrives
  try {
    let lib = opts.materials;
    if (!lib && opts.renderer && typeof opts.renderer.setRenderTarget === 'function' && opts.renderer.capabilities) {
      lib = _STREAM_MATS.get(opts.renderer);
      if (!lib) { lib = createMaterials({ renderer: opts.renderer, resolution: 512 }); _STREAM_MATS.set(opts.renderer, lib); }
    }
    const fbName = opts.fallback || spec.fallback || 'stone';
    if (lib && typeof lib.textures === 'function') {
      const tex = lib.textures(fbName, { res: 512 });
      // Never .clone() a WebGLRenderTarget.texture (cloning drops its GPU framebuffer handle and renders black)
      matOpts.map = tex.map;
      matOpts.normalMap = tex.normalMap;
      matOpts.roughnessMap = tex.ormMap;
      matOpts.aoMap = tex.ormMap;
      matOpts.color = opts.color ?? 0xffffff;
      matOpts.roughness = 1;
      matOpts.normalScale = new THREE.Vector2(opts.normalScale ?? 1.0, opts.normalScale ?? 1.0);
    }
  } catch (_) { /* fall back cleanly to baseColor in headless/stubbed environments */ }
  const mat = new THREE.MeshStandardMaterial(matOpts);
  mat.name = `stream-${spec.id}`;
  if (opts.sky && typeof opts.sky.setupMaterial === 'function') opts.sky.setupMaterial(mat);
  mat.userData.ready = loadPBR(presetOrId, { ...opts, target: mat, fresh: true }).catch(() => mat);
  return mat;
}

function buildFallbackProp(kind, materials) {
  const g = new THREE.Group();
  const mat = (name, col, r = 0.8, m = 0) => {
    if (materials?.get && ['stone', 'wood', 'bark', 'planks', 'metal_brushed', 'cobble', 'concrete'].includes(name)) {
      return materials.get(name);
    }
    return new THREE.MeshStandardMaterial({ color: col, roughness: r, metalness: m });
  };
  if (kind === 'rock') {
    const geo = new THREE.DodecahedronGeometry(0.9, 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + 0.18 * Math.sin(x * 3.1 + z * 2.4) * Math.cos(y * 2.7);
      p.setXYZ(i, x * n * 1.15, Math.max(-0.2, y * n * 0.82), z * n);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat('stone', 0x6f7378, 0.88));
    m.position.y = 0.45; g.add(m);
  } else if (kind === 'barrel') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.3, 0.92, 16), mat('wood', 0x6e472b, 0.78));
    body.position.y = 0.46; g.add(body);
    const bandMat = mat('metal_brushed', 0x3b3e42, 0.4, 0.85);
    for (const y of [0.16, 0.46, 0.76]) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.322, 0.018, 6, 18), bandMat); b.rotation.x = Math.PI / 2; b.position.y = y; g.add(b); }
  } else if (kind === 'lantern') {
    const mMat = mat('metal_brushed', 0x2a2d33, 0.45, 0.8);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.08, 12), mMat);
    base.position.y = 0.04; g.add(base);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0xffd280, emissive: 0xff9a30, emissiveIntensity: 2.2, roughness: 0.2 }));
    glass.position.y = 0.18; g.add(glass);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.1, 12), mMat);
    cap.position.y = 0.32; g.add(cap);
  } else if (kind === 'tree') {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.24, 4.2, 10), mat('bark', 0x453121, 0.94));
    trunk.position.y = 2.1; g.add(trunk);
    const leaf = new THREE.MeshStandardMaterial({ color: 0x243b24, roughness: 0.88, flatShading: true });
    for (let i = 0; i < 6; i++) {
      const tiers = 7;
      for (let b = 0; b < tiers; b++) {
        const a = (b / tiers) * Math.PI * 2 + i * 0.55;
        const r = (1.65 - i * 0.22) * (0.85 + 0.2 * Math.sin(b * 2.1));
        const frond = new THREE.Mesh(new THREE.ConeGeometry(r * 0.42, r * 1.15, 5), leaf);
        frond.position.set(Math.cos(a) * r * 0.35, 1.85 + i * 0.68, Math.sin(a) * r * 0.35);
        frond.rotation.set(0, -a, -1.18);
        g.add(frond);
      }
    }
  } else if (kind === 'fern') {
    const leaf = mat('foliage', 0x2f5a2b, 0.78);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 5), leaf);
      f.position.set(Math.cos(a) * 0.24, 0.22, Math.sin(a) * 0.24);
      f.rotation.set(0.9, -a, 0); g.add(f);
    }
  } else if (kind === 'log') {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 2.4, 12), mat('bark', 0x4e3928, 0.92));
    log.rotation.z = Math.PI / 2; log.position.y = 0.22; g.add(log);
  } else {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), mat('planks', 0x8a643d, 0.82));
    box.position.y = 0.45; g.add(box);
  }
  return g;
}

function placeProp(obj, opts) {
  if (opts.scale != null) {
    if (Array.isArray(opts.scale)) obj.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
    else obj.scale.setScalar(opts.scale);
  }
  if (opts.rotation) {
    if (Array.isArray(opts.rotation)) obj.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
    else if (typeof opts.rotation === 'number') obj.rotation.y = opts.rotation;
  }
  if (opts.position) {
    if (Array.isArray(opts.position)) { const p = opts.position, xz = p.length === 2; obj.position.set(p[0], xz ? 0 : p[1], xz ? p[1] : p[2]); } // [x, z]: on the ground there
    else obj.position.copy(opts.position);
  }
  if (opts.heightAt) obj.position.y = opts.heightAt(obj.position.x, obj.position.z) + (opts.yOffset || 0);
  const meshes = [];
  obj.traverse((n) => {
    if (n.isMesh) {
      meshes.push(n);
      n.castShadow = opts.shadows !== false;
      n.receiveShadow = opts.shadows !== false;
      if (opts.sky && typeof opts.sky.setupMaterial === 'function') {
        const ms = Array.isArray(n.material) ? n.material : [n.material];
        for (const m of ms) if (m) opts.sky.setupMaterial(m);
      }
    }
  });
  if (opts.scene) opts.scene.add(obj);
  return meshes;
}

/**
 * Loads a real CC0 photoscanned 3D model from Poly Haven (or any .glb/.gltf URL), caches the source asset,
 * grounds its base to y = 0, hooks CSM shadows if sky is passed, and falls back to a procedural PBR prop offline.
 */
export async function loadProp(presetOrId, opts = {}) {
  const spec = PROP_PRESETS[presetOrId] || { id: presetOrId, fallback: opts.fallback || 'rock', scale: 1 };
  const resolution = opts.resolution || '1k';
  const timeout = opts.timeout ?? 20000;
  const isUrl = /^https?:\/\/|^\.?\/|^data:/.test(spec.id);
  const url = isUrl ? spec.id : `https://dl.polyhaven.org/file/ph-assets/Models/gltf/${resolution}/${spec.id}/${spec.id}_${resolution}.gltf`;
  const key = `${url}|${resolution}`;

  try {
    let proto = PROP_CACHE.get(key);
    if (!proto) {
      let entryUrl = url;
      const includeMap = new Map();
      if (!isUrl) {
        const files = await fetchJson(`https://api.polyhaven.com/files/${encodeURIComponent(spec.id)}`, timeout);
        const block = files?.gltf?.[resolution]?.gltf || files?.gltf?.['1k']?.gltf;
        // without Poly Haven's file list (offline, slow or refused) the model's textures have no address: they are not beside its .gltf (Models/jpg, not
        // Models/gltf), so loading it anyway gives an untextured model and a console error per texture. The drawn fallback stands in instead.
        if (!block?.url) throw new Error(`Poly Haven did not list the files of ${spec.id}`);
        if (block?.url) {
          entryUrl = block.url;
          for (const [rel, info] of Object.entries(block.include || {})) {
            if (info?.url) {
              includeMap.set(rel, info.url);
              includeMap.set(rel.split('/').pop(), info.url);
            }
          }
        }
      }
      const mgr = new THREE.LoadingManager();
      if (includeMap.size) {
        const basePrefix = entryUrl.slice(0, entryUrl.lastIndexOf('/') + 1);
        mgr.setURLModifier((u) => {
          const rel = u.startsWith(basePrefix) ? u.slice(basePrefix.length) : u;
          return includeMap.get(rel) || includeMap.get(rel.split('/').pop()) || u;
        });
      }
      const loader = new GLTFLoader(mgr);
      loader.setCrossOrigin('anonymous');
      const gltf = await withTimeout(loader.loadAsync(entryUrl), timeout);
      const wrap = new THREE.Group();
      wrap.name = `prop-${spec.id}`;
      const src = gltf.scene;
      wrap.add(src);
      wrap.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(src);
      const sz = new THREE.Vector3(); box.getSize(sz);
      const curMax = Math.max(sz.x, sz.y, sz.z, 1e-4);
      const targetMax = opts.maxDim ?? spec.maxDim;
      if (targetMax) {
        src.scale.multiplyScalar(targetMax / curMax);
        wrap.updateMatrixWorld(true);
        box.setFromObject(src);
      }
      src.position.y -= box.min.y;
      const cx = (box.min.x + box.max.x) * 0.5, cz = (box.min.z + box.max.z) * 0.5;
      src.position.x -= cx; src.position.z -= cz;
      proto = wrap;
      PROP_CACHE.set(key, proto);
    }
    const obj = proto.clone(true);
    const meshes = placeProp(obj, opts);
    return { object: obj, meshes, url, fallback: false, dispose() { obj.removeFromParent(); } };
  } catch (err) {
    const obj = buildFallbackProp(opts.fallback || spec.fallback || 'rock', opts.materials);
    obj.name = `prop-fallback-${spec.id}`;
    const meshes = placeProp(obj, opts);
    return { object: obj, meshes, url, fallback: true, error: err, dispose() { obj.removeFromParent(); } };
  }
}

/** Loads one photoscanned 3D prop once and scatters clones across an array of { x, y?, z, scale?, rotY?, yOffset? } points. */
export async function scatterProps(presetOrId, points = [], opts = {}) {
  const group = new THREE.Group();
  group.name = `scatter-${presetOrId}`;
  if (opts.scene) opts.scene.add(group);
  const first = await loadProp(presetOrId, { ...opts, scene: null });
  const items = [];
  for (const pt of points) {
    const clone = items.length === 0 ? first.object : first.object.clone(true);
    const pos = [pt.x ?? 0, pt.y ?? 0, pt.z ?? 0];
    const scale = pt.scale != null ? pt.scale : (opts.scale ?? 1);
    const rot = pt.rotY != null ? pt.rotY : (pt.rotation ?? 0);
    placeProp(clone, { ...opts, scene: group, position: pos, scale, rotation: rot, heightAt: pt.y != null ? null : opts.heightAt, yOffset: pt.yOffset ?? opts.yOffset ?? 0 });
    items.push(clone);
  }
  return { group, items, fallback: first.fallback, dispose() { group.removeFromParent(); } };
}

/** Retargets the bundled 46-clip CC0 Universal Mocap Library (or a custom animation .glb) onto any lens-graphics model body. */
export async function loadMocap(body, url = MOCAP_URL, opts = {}) {
  if (!body || typeof body.addAnimations !== 'function') return [];
  try {
    return await withTimeout(body.addAnimations(url, opts), opts.timeout ?? 9000);
  } catch (_) {
    return [];
  }
}

/**
 * Loads a studio-rigged .glb character (a bundled mannequin, curated preset, or custom URL) via model.js,
 * automatically attaching the 46-clip CC0 mocap library when configured (`mocap !== false`).
 * Falls back cleanly to createFigure (a people.js person for adult humans in a browser, else a sculpted figure.js character) when offline or when a remote URL cannot be reached.
 */
export async function loadCharacter(presetOrUrl, opts = {}) {
  const preset = CHARACTER_PRESETS[presetOrUrl];
  const url = preset ? preset.url : presetOrUrl;
  const timeout = opts.timeout ?? 20000;
  try {
    const mocap = (preset?.mocap && opts.mocap !== false) || opts.mocap === true ? (typeof opts.mocap === 'string' ? opts.mocap : MOCAP_URL) : null;
    if (mocap) preloadModel(mocap, opts); // the mocap downloads beside the body, not after it
    const body = await withTimeout(loadModel(url, opts), timeout);
    if (mocap) await loadMocap(body, mocap, opts);
    if (opts.sky && typeof opts.sky.setupMaterial === 'function') {
      for (const m of body.meshes || []) {
        const ms = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of ms) if (mat) opts.sky.setupMaterial(mat);
      }
    }
    body.source = { provider: preset ? 'preset' : 'url', url, fallback: false };
    return body;
  } catch (err) {
    const fbOpts = { detail: 'medium', ...(preset?.fallback || { kind: 'human' }), ...(opts.fallbackFigure || {}) };
    const body = createFigure({
      scene: opts.scene, position: opts.position, heading: opts.heading, height: opts.height,
      heightAt: opts.heightAt, snap: opts.snap, shadows: opts.shadows, gait: opts.gait, ...fbOpts,
    });
    if (body.ready) await body.ready;   // a people.js body (adult humans in a browser): its bones arrive with its parts
    body.source = { provider: 'figure-fallback', url, fallback: true, error: err?.message };
    return body;
  }
}

/** Search Poly Haven's public CC0 catalog ('textures' | 'hdris' | 'models'). Returns [] offline. */
export async function searchPolyHaven(type = 'textures', query = '', limit = 12) {
  try {
    const data = await fetchJson(`https://api.polyhaven.com/assets?t=${encodeURIComponent(type)}`, 5000);
    const q = String(query || '').toLowerCase().trim();
    const out = [];
    for (const [id, info] of Object.entries(data || {})) {
      const hay = `${id} ${info.name || ''} ${(info.categories || []).join(' ')} ${(info.tags || []).join(' ')}`.toLowerCase();
      if (q && !hay.includes(q)) continue;
      out.push({ id, name: info.name || id, categories: info.categories || [], tags: info.tags || [] });
      if (out.length >= limit) break;
    }
    return out;
  } catch (_) {
    return [];
  }
}

/** Search AmbientCG's public CC0 PBR material catalog. Returns [] offline. */
export async function searchAmbientCG(query = '', limit = 12) {
  try {
    const qs = new URLSearchParams({ type: 'Material', limit: String(limit), ...(query ? { q: query } : {}) });
    const data = await fetchJson(`https://ambientcg.com/api/v2/full_json?${qs}`, 5000);
    return (data?.foundAssets || []).map((a) => ({
      id: a.assetId, name: a.displayName || a.assetId, tags: a.tags || [],
      preview: a.previewImage?.['256-PNG-WHITE'] || Object.values(a.previewImage || {})[0] || null,
    }));
  } catch (_) {
    return [];
  }
}
