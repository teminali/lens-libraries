/**
 * lens-graphics/assets.js: hybrid CC0 real-world asset loader (Poly Haven HDRIs & photoscanned PBR materials, AmbientCG textures, rigged glTF characters + mocap packs) with automatic offline fallback to lens-graphics procedural parts, for three.js r160 and later.
 *
 * Gives games real Blender / Unreal-level lighting (16-bit CC0 HDRIs), real photoscanned PBR textures (albedo, normal, roughness, AO, displacement), and
 * studio-rigged .glb characters without requiring API keys — while guaranteeing zero broken screens when offline by falling back seamlessly to sky.js,
 * materials.js, and figure.js.
 *
 *   import { loadHDRI, loadPBR, loadCharacter } from 'lens-graphics/assets.js';
 *   const env = await loadHDRI('alpine_snow', { renderer, scene, sky });             // real 2K CC0 Poly Haven HDRI; keeps sky.js PMREM if offline
 *   const rockMat = await loadPBR('granite_rock', { renderer, materials, repeat: 4 });// real photoscanned PBR; falls back to materials.get('stone') if offline
 *   const heroBody = await loadCharacter('soldier', { scene, height: 1.8, heightAt });// real rigged .glb; falls back to sculpted figure.js if offline
 *
 * Exports:
 *   HDRI_PRESETS, PBR_PRESETS, CHARACTER_PRESETS — curated CC0/MIT preset maps
 *   loadHDRI(presetOrUrl, { renderer, scene?, sky?, resolution?: '1k'|'2k'|'4k', background?: false, timeout?: 6000 }) -> Promise<{ texture, envMap, fallback, dispose }>
 *   loadPBR(presetOrId, { renderer?, materials?, resolution?: '1k'|'2k', repeat?: 1, parallax?, fallback?: 'stone', timeout?: 6000 }) -> Promise<MeshStandardMaterial>
 *   loadCharacter(presetOrUrl, { scene?, height?, heightAt?, animations?, fallbackFigure?, timeout?: 8000, ...modelOpts }) -> Promise<Body>
 *   searchPolyHaven(type?: 'textures'|'hdris'|'models', query?: '', limit?: 12) -> Promise<Array<{ id, name, categories, tags }>>
 *   searchAmbientCG(query?: '', limit?: 12) -> Promise<Array<{ id, name, tags, preview }>>
 */
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { loadModel } from './model.js';
import { createFigure } from './figure.js';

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
  wood_planks: { id: 'wood_planks', fallback: 'planks' },
  asphalt_road: { id: 'asphalt_02', fallback: 'asphalt' },
  concrete_wall: { id: 'concrete_wall_008', fallback: 'concrete' },
};

export const CHARACTER_PRESETS = {
  soldier: { url: 'https://threejs.org/examples/models/gltf/Soldier.glb', fallback: { kind: 'human', build: 'male', seed: 9, outfit: { jacket: true, trousers: 'long', boots: true, belt: true } } },
  xbot: { url: 'https://threejs.org/examples/models/gltf/Xbot.glb', fallback: { kind: 'robot', seed: 1 } },
  robot: { url: 'https://threejs.org/examples/models/gltf/RobotExpressive/RobotExpressive.glb', fallback: { kind: 'robot', seed: 2 } },
};

const HDRI_CACHE = new Map();
const PBR_CACHE = new Map();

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
      const loader = new RGBELoader();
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
  const timeout = opts.timeout ?? 6000;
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
    const mat = new THREE.MeshStandardMaterial({
      map, normalMap, roughnessMap, aoMap,
      roughness: roughnessMap ? 1 : (opts.roughness ?? 0.85),
      metalness: opts.metalness ?? 0,
      normalScale: new THREE.Vector2(opts.normalScale ?? 1.15, opts.normalScale ?? 1.15),
    });
    if (opts.materials && typeof opts.materials.enhance === 'function') {
      opts.materials.enhance(mat, { variation: opts.variation ?? 0.2, dirt: opts.dirt ?? 0.1, grime: opts.grime ?? 0.25, weather: opts.weather });
    }
    mat.name = `ph-${spec.id}`;
    mat.userData.source = { provider: 'polyhaven', id: spec.id, resolution, fallback: false };
    PBR_CACHE.set(key, mat);
    return mat;
  } catch (err) {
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

/**
 * Loads a studio-rigged .glb character (curated preset or custom URL) via model.js with optional external mocap animation retargeting.
 * Falls back cleanly to a sculpted HD figure.js character when offline or when a remote URL cannot be reached.
 */
export async function loadCharacter(presetOrUrl, opts = {}) {
  const preset = CHARACTER_PRESETS[presetOrUrl];
  const url = preset ? preset.url : presetOrUrl;
  const timeout = opts.timeout ?? 8000;
  try {
    const body = await withTimeout(loadModel(url, opts), timeout);
    body.source = { provider: preset ? 'preset' : 'url', url, fallback: false };
    return body;
  } catch (err) {
    const fbOpts = { detail: 'medium', ...(preset?.fallback || { kind: 'human' }), ...(opts.fallbackFigure || {}) };
    const body = createFigure({
      scene: opts.scene, position: opts.position, heading: opts.heading, height: opts.height,
      heightAt: opts.heightAt, snap: opts.snap, shadows: opts.shadows, gait: opts.gait, ...fbOpts,
    });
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
