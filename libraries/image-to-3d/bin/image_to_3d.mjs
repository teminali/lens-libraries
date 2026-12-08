#!/usr/bin/env node
/**
 * Lens Image-to-3D Reconstruction & Selective Extraction Pipeline.
 *
 * Turns 1 or more user-provided reference images + a prompt specifying WHAT to extract
 * (character, prop, lighting/mood, terrain, architecture, or full 3D environment) into:
 *   1. blueprint.json — structured extraction manifest (palette, lighting, HDRI, PBR, props, rig, camera)
 *   2. model.glb      — game-ready, grounded, Blender-optimized 3D .glb asset
 *   3. scene.html     — immediately playable Three.js / lens-graphics 3D showcase scene
 *
 * Backends (auto-selected in order of fidelity, always falling back cleanly offline):
 *   - tripo   : Tripo3D API v2.5 (requires TRIPO_API_KEY) -> neural Image-to-3D GLB + Blender optimize
 *   - meshy   : Meshy Image-to-3D v1 (requires MESHY_API_KEY) -> neural Image-to-3D GLB + Blender optimize
 *   - fal     : fal.ai Hunyuan3D-2 / Trellis (requires FAL_KEY) -> neural Image-to-3D GLB + Blender optimize
 *   - model3d : local TripoSR / TripoSG through lens model3d (no key; character / creature / prop made from the picture, real size, characters rigged)
 *   - blender : last resort, Blender 5.1 Asset Forge (character = stock mannequin in the picture's colours, prop = relief card) + Poly Haven CC0 matcher
 *
 * Usage:
 *   node bin/image_to_3d.mjs --image ref.jpg --prompt "take the armored hero from this image" --mode character --out ./out
 *   (--backend auto|tripo|meshy|fal|model3d|blender; auto = the first API key set, else model3d when installed; when none makes the picture's shape the call FAILS with the reason; blender = the stand-in, only when asked)
 *   node bin/image_to_3d.mjs --image valley.jpg --image hero.png --prompt "put hero from image 2 in rocky valley from image 1" --mode scene --out ./out
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BLENDER_FORGE = path.join(__dirname, 'blender_forge.py');
const GRAPHICS_REL = path.resolve(__dirname, '../../graphics/src');

function parseArgs(argv) {
  const opts = { images: [], prompt: '', mode: 'auto', backend: 'auto', out: './reconstructed_3d', name: 'reconstructed', graphicsUrl: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--image' || a === '-i') opts.images.push(argv[++i]);
    else if (a === '--prompt' || a === '-p') opts.prompt = argv[++i] || '';
    else if (a === '--mode' || a === '-m') opts.mode = (argv[++i] || 'auto').toLowerCase();
    else if (a === '--backend' || a === '-b') opts.backend = (argv[++i] || 'auto').toLowerCase();
    else if (a === '--out' || a === '-o') opts.out = argv[++i] || opts.out;
    else if (a === '--name' || a === '-n') opts.name = argv[++i] || opts.name;
    else if (a === '--graphics-url') opts.graphicsUrl = argv[++i];
    else if (!a.startsWith('-') && fs.existsSync(a)) opts.images.push(a);
  }
  return opts;
}

function findBin(candidates) {
  for (const c of candidates) {
    try {
      const out = execFileSync('which', [c], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out) return out;
    } catch (_) {
      if (fs.existsSync(c)) return c;
    }
  }
  return null;
}

const FFMPEG = findBin(['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']);
const BLENDER = findBin(['blender', '/opt/homebrew/bin/blender', '/Applications/Blender.app/Contents/MacOS/Blender']);

const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: h * 360, s, l };
}

/**
 * Samples the image into a 64x64 RGB grid via ffmpeg (supports jpg/png/webp/heic/avif)
 * and extracts sky/horizon/center/ground colors, saturation, brightness, contrast, and 6-color palette.
 */
export function analyzeImage(imagePath) {
  const abs = path.resolve(imagePath);
  if (!fs.existsSync(abs)) throw new Error(`Image not found: ${abs}`);
  const W = 64, H = 64;
  let buf;
  if (FFMPEG) {
    buf = execFileSync(FFMPEG, [
      '-v', 'error', '-i', abs, '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
    ], { maxBuffer: 2 * 1024 * 1024 });
  } else {
    return {
      path: abs, skyHex: '#6c88a8', horizonHex: '#c8b8a4', centerHex: '#808080', groundHex: '#4f544a', accentHex: '#e07a32',
      palette: ['#6c88a8', '#c8b8a4', '#808080', '#4f544a', '#e07a32', '#262b33'],
      brightness: 0.48, saturation: 0.35, warmth: 0.1, plainBackground: false,
    };
  }
  // A cut-out (transparent) or plain-backdrop picture of one thing: its backdrop says nothing about the scene, so the subject's own pixels
  // give the palette and brightness (a transparent backdrop read as RGB is black, which used to pick night lighting for any cut-out).
  const px = (i) => [buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2], buf[i * 4 + 3]];
  const border = [];
  for (let i = 0; i < W; i++) border.push(i, (H - 1) * W + i, i * W, i * W + W - 1);
  const opaqueBorder = border.map(px).filter((p) => p[3] >= 128);
  const bgMean = opaqueBorder.length ? [0, 1, 2].map((c) => opaqueBorder.reduce((a, p) => a + p[c], 0) / opaqueBorder.length) : null;
  const bgSpread = bgMean ? Math.sqrt(opaqueBorder.reduce((a, p) => a + (p[0] - bgMean[0]) ** 2 + (p[1] - bgMean[1]) ** 2 + (p[2] - bgMean[2]) ** 2, 0) / opaqueBorder.length) : 0;
  const transparentBorder = opaqueBorder.length < border.length * 0.5;
  const plainBackground = transparentBorder || (bgMean && bgSpread < 18);
  const isBackdrop = (p) => p[3] < 128 || (plainBackground && bgMean && Math.hypot(p[0] - bgMean[0], p[1] - bgMean[1], p[2] - bgMean[2]) < 34);

  const avgRegion = (y0, y1, x0 = 0, x1 = W) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * W + x) * 4;
        if (buf[idx + 3] < 128) continue;
        r += buf[idx]; g += buf[idx + 1]; b += buf[idx + 2]; n++;
      }
    }
    return n ? [r / n, g / n, b / n] : [128, 128, 128];
  };

  const sky = avgRegion(0, 18);
  const horizon = avgRegion(18, 34);
  const center = avgRegion(16, 48, 16, 48);
  const ground = avgRegion(44, 64);

  // Quantize into 4x4x4 RGB buckets for dominant swatches + pick highest-chroma accent swatch
  const buckets = new Map();
  let sumL = 0, sumS = 0, sumWarm = 0;
  let bestAccent = center, bestAccentScore = -1;
  let total = 0;
  for (let i = 0; i < W * H; i++) {
    const p = px(i);
    if (isBackdrop(p)) continue;
    total++;
    const [r, g, b] = p;
    const { s, l } = rgbToHsl(r, g, b);
    sumL += l; sumS += s; sumWarm += (r - b) / 255;
    const score = s * (1 - Math.abs(l - 0.52) * 1.4);
    if (score > bestAccentScore && l > 0.15 && l < 0.85) { bestAccentScore = score; bestAccent = [r, g, b]; }
    const k = `${r >> 5},${g >> 5},${b >> 5}`;
    let entry = buckets.get(k);
    if (!entry) { entry = { r: 0, g: 0, b: 0, n: 0 }; buckets.set(k, entry); }
    entry.r += r; entry.g += g; entry.b += b; entry.n++;
  }
  total = Math.max(total, 1);
  const palette = [...buckets.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 6)
    .map((e) => rgbToHex(e.r / e.n, e.g / e.n, e.b / e.n));

  return {
    path: abs,
    skyHex: rgbToHex(...sky),
    horizonHex: rgbToHex(...horizon),
    centerHex: rgbToHex(...center),
    groundHex: rgbToHex(...ground),
    accentHex: rgbToHex(...bestAccent),
    palette,
    brightness: +(sumL / total).toFixed(3),
    saturation: +(sumS / total).toFixed(3),
    warmth: +(sumWarm / total).toFixed(3),
    plainBackground: Boolean(plainBackground),
  };
}

/**
 * Parses the user's selective extraction prompt + image statistics into a deterministic 3D blueprint
 * (choosing mode, character rig/palette, terrain biome, HDRI lighting, PBR materials, and photoscanned props).
 */
export function buildBlueprint(analyses, opts) {
  const prompt = (opts.prompt || '').trim();
  const p = prompt.toLowerCase();
  const primary = analyses[0];

  // 1. Determine mode (auto -> character | prop | scene)
  let mode = opts.mode;
  if (mode === 'auto') {
    if (/\b(character|hero|avatar|person|mannequin|knight|warrior|soldier|cyberpunk|robot|figure|human|outfit|hoodie|parkour)\b/.test(p) &&
        !/\b(world|scene|environment|landscape|valley|forest|city|arena|level|island|village|castle|mountain)\b/.test(p)) {
      mode = 'character';
    } else if (/\b(prop|object|sword|weapon|chair|table|car|vehicle|crate|barrel|lantern|statue|rock|boulder|building|house)\b/.test(p) &&
               !/\b(scene|environment|world|landscape|level)\b/.test(p)) {
      mode = 'prop';
    } else {
      mode = 'scene';
    }
  }

  // 2. Selective extraction clauses (what to take from image 1 / image 2 / etc.)
  const take = [];
  if (/\b(character|hero|person|mannequin|outfit|armor|warrior|soldier)\b/.test(p)) take.push('character');
  if (/\b(lighting|mood|sky|sunset|night|fog|atmosphere|color|palette|grade)\b/.test(p)) take.push('lighting');
  if (/\b(terrain|mountain|valley|beach|island|cliff|snow|forest|desert|canyon|ground)\b/.test(p)) take.push('terrain');
  if (/\b(prop|rock|boulder|tree|barrel|lantern|crate|ruin|parkour|block|platform|building)\b/.test(p)) take.push('props');
  if (!take.length) take.push(mode === 'character' ? 'character' : mode === 'prop' ? 'props' : 'terrain', 'lighting', 'props');

  // 3. Infer lighting / HDRI mood from prompt first, then image brightness & warmth
  let hdri = 'mountain_sun';
  let sunElevation = 28;
  let fogDensity = 0.004;
  const fromImage = !primary.plainBackground;   // a cut-out's brightness is the object's, not the scene's
  if (/\b(night|midnight|moon|dark|noir|neon|cyberpunk)\b/.test(p) || (fromImage && primary.brightness < 0.24)) {
    hdri = 'night_clear'; sunElevation = 8; fogDensity = 0.008;
  } else if (/\b(sunset|dusk|dawn|golden|warm|italy|sicily|mafia|mediterranean|desert|canyon)\b/.test(p) || (fromImage && primary.warmth > 0.14)) {
    hdri = 'golden_hour'; sunElevation = 14; fogDensity = 0.0055;
  } else if (/\b(snow|alpine|winter|glacier|ice|arctic)\b/.test(p) || (fromImage && primary.brightness > 0.68 && primary.saturation < 0.22)) {
    hdri = 'alpine_snow'; sunElevation = 32; fogDensity = 0.003;
  } else if (/\b(forest|jungle|woods|moss|swamp|overcast|rain|mgs|witcher)\b/.test(p)) {
    hdri = 'overcast_forest'; sunElevation = 22; fogDensity = 0.007;
  } else if (/\b(beach|tropical|island|coast|ocean|sea)\b/.test(p)) {
    hdri = 'tropical_beach'; sunElevation = 42; fogDensity = 0.0025;
  } else if (/\b(studio|grid|parkour|mannequin|prototype|gym|arena)\b/.test(p)) {
    hdri = 'studio_soft'; sunElevation = 36; fogDensity = 0.002;
  }

  // 4. Infer terrain preset, ground PBR, and photoscanned Poly Haven 3D props
  let terrainPreset = 'mountains';
  let groundPBR = 'granite_rock';
  let props = ['boulder', 'fir_tree', 'fern', 'barrel', 'lantern'];
  if (hdri === 'studio_soft' || /\b(studio|grid|parkour|prototype|arena|vault)\b/.test(p)) {
    terrainPreset = 'studio_grid';
    groundPBR = 'concrete_wall';
    props = ['crate', 'barrel'];
  } else if (hdri === 'alpine_snow') {
    terrainPreset = 'alpine';
    groundPBR = 'snow_pack';
    props = ['boulder', 'cliff', 'fir_tree', 'dead_trunk'];
  } else if (hdri === 'tropical_beach') {
    terrainPreset = 'island';
    groundPBR = 'beach_sand';
    props = ['coast_rock', 'island_tree', 'fern', 'barrel', 'lantern'];
  } else if (hdri === 'golden_hour' && /\b(canyon|desert|sicily|italy|mafia|village|ruin|stone)\b/.test(p)) {
    terrainPreset = 'canyon';
    groundPBR = 'cobblestone';
    props = ['cliff', 'boulder', 'barrel', 'lantern', 'crate', 'dead_trunk'];
  } else if (hdri === 'overcast_forest') {
    terrainPreset = 'hills';
    groundPBR = 'forest_ground';
    props = ['boulder', 'fir_tree', 'fern', 'dead_trunk', 'lantern'];
  }

  // 5. Character configuration (for character mode OR scene hero)
  const female = /\b(woman|female|girl|echo|michelle|braid|adventurer|heroine)\b/.test(p);
  const chrome = /\b(chrome|metal|armor|armored|robot|mech|cyborg|knight|sci-fi|scifi)\b/.test(p);
  const soldier = /\b(soldier|tactical|military|commando|mgs|snake|gun|rifle)\b/.test(p);
  const style = chrome ? (female ? 'mech_slim' : 'mech') : 'training';
  const charPreset = soldier ? 'soldier' : (female && !chrome ? 'michelle' : (chrome ? (female ? 'mech_slim' : 'mech') : 'training_dummy'));

  return {
    version: 1,
    name: opts.name,
    mode,
    prompt,
    take,
    images: analyses,
    lighting: {
      hdri,
      sunElevation,
      fogDensity,
      skyHex: primary.skyHex,
      horizonHex: primary.horizonHex,
      groundHex: primary.groundHex,
      accentHex: primary.accentHex,
    },
    environment: {
      terrainPreset,
      groundPBR,
      props,
    },
    character: {
      preset: charPreset,
      forgeStyle: style,
      primaryHex: primary.plainBackground ? primary.palette[0] || primary.centerHex : primary.centerHex,
      secondaryHex: primary.palette[1] || primary.groundHex,
      accentHex: primary.accentHex,
      metallic: chrome ? 0.88 : 0.06,
      mocap: true,
    },
    outputs: {
      model: 'model.glb',
      scene: 'scene.html',
      blueprint: 'blueprint.json',
      backendUsed: null,
    },
  };
}

/** Optional Neural Image-to-3D API calls (Tripo3D, Meshy, fal.ai Hunyuan3D-2). Returns true if rawGlbPath was written. */
async function tryNeuralBackend(backend, imagePath, prompt, rawGlbPath) {
  const imgBuf = fs.readFileSync(imagePath);
  const ext = path.extname(imagePath).toLowerCase().replace('.', '') || 'jpg';
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  const dataUri = `data:${mime};base64,${imgBuf.toString('base64')}`;

  if ((backend === 'tripo' || backend === 'auto') && process.env.TRIPO_API_KEY) {
    const key = process.env.TRIPO_API_KEY;
    const form = new FormData();
    form.append('file', new Blob([imgBuf], { type: mime }), path.basename(imagePath));
    const upRes = await fetch('https://api.tripo3d.ai/v2/openapi/upload', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
    if (!upRes.ok) throw new Error(`Tripo upload HTTP ${upRes.status}`);
    const up = await upRes.json();
    const taskRes = await fetch('https://api.tripo3d.ai/v2/openapi/task', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'image_to_model', file: { type: ext, file_token: up.data.image_token }, model_version: 'v2.5-20250123' }),
    });
    const task = await taskRes.json();
    const tid = task?.data?.task_id;
    if (!tid) throw new Error('Tripo task creation failed');
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const poll = await (await fetch(`https://api.tripo3d.ai/v2/openapi/task/${tid}`, { headers: { Authorization: `Bearer ${key}` } })).json();
      const st = poll?.data?.status;
      if (st === 'success') {
        const glbUrl = poll.data.output?.pbr_model || poll.data.output?.model;
        const bin = Buffer.from(await (await fetch(glbUrl)).arrayBuffer());
        fs.writeFileSync(rawGlbPath, bin);
        return 'tripo';
      }
      if (st === 'failed' || st === 'cancelled') throw new Error(`Tripo task ${st}`);
    }
  }

  if ((backend === 'meshy' || backend === 'auto') && process.env.MESHY_API_KEY) {
    const key = process.env.MESHY_API_KEY;
    const createRes = await fetch('https://api.meshy.ai/openapi/v1/image-to-3d', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: dataUri, enable_pbr: true, should_remesh: true }),
    });
    if (!createRes.ok) throw new Error(`Meshy HTTP ${createRes.status}`);
    const { result: tid } = await createRes.json();
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const poll = await (await fetch(`https://api.meshy.ai/openapi/v1/image-to-3d/${tid}`, { headers: { Authorization: `Bearer ${key}` } })).json();
      if (poll.status === 'SUCCEEDED' && poll.model_urls?.glb) {
        const bin = Buffer.from(await (await fetch(poll.model_urls.glb)).arrayBuffer());
        fs.writeFileSync(rawGlbPath, bin);
        return 'meshy';
      }
      if (poll.status === 'FAILED') throw new Error('Meshy failed');
    }
  }

  if ((backend === 'fal' || backend === 'auto') && process.env.FAL_KEY) {
    const key = process.env.FAL_KEY;
    const res = await fetch('https://fal.run/fal-ai/hunyuan3d/v2', {
      method: 'POST',
      headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input_image_url: dataUri, textured_mesh: true }),
    });
    if (!res.ok) throw new Error(`fal.ai HTTP ${res.status}`);
    const out = await res.json();
    const glbUrl = out?.model_mesh?.url;
    if (glbUrl) {
      const bin = Buffer.from(await (await fetch(glbUrl)).arrayBuffer());
      fs.writeFileSync(rawGlbPath, bin);
      return 'fal-hunyuan3d';
    }
  }

  return null;
}

// Local real 3D from the picture: lens model3d (TripoSR, or TripoSG for characters and creatures, on this computer: upright, real size, textured, characters rigged on a skeleton).
const MODEL3D = path.resolve(__dirname, '../../model3d/bin/make3d.mjs');
const model3dReady = () => fs.existsSync(MODEL3D) && [process.env.LENS_IMAGE3D_PYTHON, path.resolve(__dirname, '../../model3d/runtime/.venv/bin/python'),
  path.join(process.env.HOME || '', '.cache/lens-models/image3d/.venv/bin/python')].some((p) => p && fs.existsSync(p));
function model3dKind(mode, prompt) {
  if (mode === 'character') return /\b(dog|cat|wolf|horse|fox|bear|lion|tiger|dragon|monster|creature|animal|beast|deer|cow|pig|sheep|bird)\b/i.test(prompt) && !/\b(girl|boy|man|woman|person|human|hero|knight|warrior)\b/i.test(prompt) ? 'creature' : 'character';
  if (/\b(chair|sofa|couch|table|desk|bed|shelf|cabinet|bench|stool|wardrobe)\b/i.test(prompt)) return 'furniture';
  if (/\b(car|truck|jeep|van|bus|vehicle|boat|ship|cart|tank|bike|motorbike|kart)\b/i.test(prompt)) return 'vehicle';
  if (/\b(house|building|tower|shed|hut|castle|temple|church|cabin)\b/i.test(prompt)) return 'building';
  if (/\b(tree|bush|plant|palm|flower|shrub)\b/i.test(prompt)) return 'plant';
  return 'prop';
}
const MODEL3D_MS = Number(process.env.LENS_MODEL3D_MS) || 600000;
function tryModel3d(mode, imagePath, prompt, outDir) {
  if (!model3dReady() || mode === 'scene') return null;
  const kind = model3dKind(mode, prompt);
  const res = spawnSync(process.execPath, [MODEL3D, imagePath, '--kind', kind, '--name', 'model', '--out', outDir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: MODEL3D_MS });
  const out = `${res.stdout || ''}${res.stderr || ''}`;
  // a run stopped by the time limit says so (Wukong run 3, 2026-12-08: two builds were cut at 600 s and the error read "engine loaded in 7.6s", the last line of the log)
  const stopped = res.error?.code === 'ETIMEDOUT' || res.signal ? `stopped after ${Math.round(MODEL3D_MS / 1000)} s without finishing (the computer was busy or the picture is large); its last line: ` : '';
  if (res.status !== 0 || !fs.existsSync(path.join(outDir, 'model.glb'))) throw new Error(`model3d failed: ${stopped}${out.trim().split('\n').slice(-3).join(' | ')}`);
  return { kind, log: out.trim().split('\n').filter((l) => l.startsWith('made')).join('\n') };
}

function runBlender(args) {
  if (!BLENDER) throw new Error('Blender binary not found on PATH');
  execFileSync(BLENDER, ['--background', '--python', BLENDER_FORGE, '--', ...args], { stdio: 'pipe' });
}

function generateSceneHtml(bp, graphicsBase) {
  const title = `Lens Image-to-3D — ${bp.name} (${bp.mode})`;
  const relGraphics = graphicsBase || 'https://unpkg.com/three@0.170.0/build/three.module.js';
  const isLocalGraphics = !!graphicsBase;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #0c0e14; font-family: system-ui, -apple-system, sans-serif; color: #eef2f8; }
  canvas { display: block; width: 100%; height: 100%; }
  #hud { position: fixed; top: 14px; left: 14px; padding: 10px 14px; border-radius: 10px; background: rgba(12,15,22,0.72); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.12); font-size: 12px; line-height: 1.45; max-width: 360px; }
  #hud b { color: #ff8c42; }
  .swatches { display: flex; gap: 5px; margin-top: 6px; }
  .sw { width: 16px; height: 16px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.25); }
</style>
<script type="importmap">
{
  "imports": {
    "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",
    "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/",
    "lens-graphics/": "${isLocalGraphics ? graphicsBase.replace(/\/?$/, '/') : './lens-graphics/'}"
  }
}
</script>
</head>
<body>
<div id="hud">
  <div><b>IMAGE-TO-3D RECONSTRUCTION</b> · ${bp.mode.toUpperCase()} (${bp.outputs.backendUsed})</div>
  <div style="opacity:.85;margin-top:2px;">${(bp.prompt || 'Auto reconstruction from reference image').replace(/</g, '&lt;')}</div>
  <div style="opacity:.7;margin-top:3px;">HDRI: ${bp.lighting.hdri} · Terrain: ${bp.environment.terrainPreset} · Drag to orbit</div>
  <div class="swatches">${bp.images[0].palette.map((c) => `<span class="sw" style="background:${c}" title="${c}"></span>`).join('')}</div>
</div>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSky } from 'lens-graphics/sky.js';
import { createMaterials } from 'lens-graphics/materials.js';
import { createTerrain } from 'lens-graphics/terrain.js';
import { createPost } from 'lens-graphics/post.js';
import { loadHDRI, loadPBR, loadProp, loadCharacter, loadMocap } from 'lens-graphics/assets.js';
import { loadModel } from 'lens-graphics/model.js';

const BP = ${JSON.stringify(bp, null, 2)};

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;   // post.js picks its own curve later; set now so parts made before it see a tone-mapped renderer
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.1, 400);
camera.position.set(BP.mode === 'character' ? 2.6 : 9.5, BP.mode === 'character' ? 1.8 : 4.2, BP.mode === 'character' ? 3.8 : 11.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, BP.mode === 'character' ? 0.95 : 1.2, 0);

const skyTime = BP.lighting.hdri === 'night_clear' ? 22.5 : (BP.lighting.hdri === 'golden_hour' ? 16.8 : 10.5);
const sky = createSky({ renderer, scene, time: skyTime, clouds: BP.environment.terrainPreset !== 'studio_grid' ? 0.45 : 0.15, csm: { camera, cascades: 3, maxFar: 180 } });
const materials = createMaterials({ renderer });
loadHDRI(BP.lighting.hdri, { renderer, scene, sky, resolution: '1k' });

let heightAt = () => 0;
let terrain = null;
if (BP.environment.terrainPreset === 'studio_grid' || BP.mode === 'character') {
  sky.dome.visible = false;
  scene.background = new THREE.Color('#3b404e');
  scene.fog = new THREE.FogExp2('#3b404e', 0.018);
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = BP.lighting.groundHex; ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(30, 30); tex.colorSpace = THREE.SRGBColorSpace;
  const gMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.08 });
  sky.setupMaterial(gMat);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), gMat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
} else {
  terrain = createTerrain({ renderer, scene, camera, preset: BP.environment.terrainPreset, size: 1000, water: BP.environment.terrainPreset === 'island' });
  heightAt = terrain.heightAt;
  terrain.mesh.traverse((m) => { if (m.isMesh && m.material) sky.setupMaterial(m.material); });
}

const y0 = heightAt(0, 0);
camera.position.set(BP.mode === 'character' ? 2.1 : 8.5, y0 + (BP.mode === 'character' ? 1.55 : 4.2), BP.mode === 'character' ? 3.2 : 10.5);
controls.target.set(0, y0 + (BP.mode === 'character' ? 0.98 : 1.5), BP.mode === 'character' ? 0 : -1.5);
controls.update();

let activeBody = null;
if (BP.mode === 'character') {
  try {
    activeBody = await loadModel('./model.glb', { scene, height: 1.82, heightAt, shadows: true });
    await loadMocap(activeBody);
  } catch (_) {
    activeBody = await loadCharacter(BP.character.preset, { scene, height: 1.82, heightAt, sky });
  }
} else if (BP.mode === 'prop') {
  const made = await loadProp('./model.glb', { scene, position: [0, 0, 0], scale: BP.outputs.backendUsed === 'model3d' ? 1 : 1.6, heightAt, sky, materials });   // model3d models are real size
  // frame the camera on the thing itself (a 0.5 m mug and a 9 m house both fill the view)
  const box = new THREE.Box3().setFromObject(made.object), c = box.getCenter(new THREE.Vector3()), r = Math.max(0.3, box.getSize(new THREE.Vector3()).length() / 2);
  controls.target.copy(c); camera.position.copy(c).add(new THREE.Vector3(1.1, 0.55, 1.5).normalize().multiplyScalar(r * 3.2)); controls.update();
} else {
  const propList = BP.environment.props || ['boulder', 'fir_tree', 'barrel'];
  const ring = [
    [-4.8, -4.2, 1.0, 0.4], [4.6, -2.8, 1.0, 1.8], [-5.8, 2.2, 0.9, 2.6],
    [3.8, 3.2, 0.9, 0.9], [1.4, -7.8, 1.0, 1.2], [-2.8, -8.2, 1.0, 2.1],
  ];
  await Promise.all([
    ...ring.map(([x, z, sc, rot], idx) => loadProp(propList[idx % propList.length], { scene, position: [x, 0, z], scale: sc, rotation: rot, heightAt, sky, materials })),
  ]);
  if (BP.take.includes('character')) {
    activeBody = await loadCharacter(BP.character.preset, { scene, position: [0, 0, 1.6], height: 1.82, heightAt, sky });
  }
}

const post = createPost({ renderer, scene, camera, sky, preset: 'photoreal', focus: controls.target });
post.resetExposure();
const clock = new THREE.Clock();
let frames = 0;
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, clock.getDelta());
  controls.update();
  if (terrain) terrain.update(dt, camera);
  if (activeBody) activeBody.update(dt, { speed: 0, lookAt: camera.position });
  sky.update(dt, camera);
  post.render(dt);
  if (++frames === 12) window.__ready = true;
}
tick();
</script>
</body>
</html>
`;
}

export async function reconstruct(opts) {
  if (!opts.images.length) throw new Error('Pass at least one --image <path>');
  const outDir = path.resolve(opts.out);
  fs.mkdirSync(outDir, { recursive: true });

  const analyses = opts.images.map(analyzeImage);
  const bp = buildBlueprint(analyses, opts);
  const outGlb = path.join(outDir, 'model.glb');
  const rawGlb = path.join(outDir, '_raw_neural.glb');

  // 1. Attempt neural Image-to-3D backend when API key is configured and requested
  let backendUsed = null;
  if (opts.backend !== 'blender') {
    try {
      backendUsed = await tryNeuralBackend(opts.backend, analyses[0].path, opts.prompt, rawGlb);
      if (backendUsed && fs.existsSync(rawGlb)) {
        if (BLENDER) {
          runBlender(['optimize', '--in', rawGlb, '--out', outGlb, '--height', bp.mode === 'character' ? '1.8' : '2.2', '--max-tris', '35000']);
          fs.unlinkSync(rawGlb);
        } else {
          fs.renameSync(rawGlb, outGlb);
        }
      }
    } catch (err) {
      backendUsed = null;
      bp.outputs.neuralWarning = err?.message || String(err);
    }
  }

  // 2. Local real 3D (model3d / TripoSR on this computer) for a character, creature or prop: a mesh made from the picture itself
  if (!backendUsed && (opts.backend === 'auto' || opts.backend === 'model3d')) {
    try {
      const m = tryModel3d(bp.mode, analyses[0].path, opts.prompt, outDir);
      if (m) { backendUsed = 'model3d'; bp.outputs.model3d = { kind: m.kind, made: m.log, info: 'model.json', prop: 'prop.js' }; }
    } catch (err) {
      bp.outputs.model3dWarning = err?.message || String(err);
    }
  }

  // 3. Nothing made the picture's own shape. A character or prop is NOT replaced by a stand-in on its own: the call fails and says why (Wukong run 2, 2026-12-08:
  //    TripoSR could not load, the call answered ok with a grey mannequin, and the model built on it for 10 minutes). Only an explicit --backend blender makes one.
  if (!backendUsed && opts.backend !== 'blender' && bp.mode !== 'scene') {
    const why = [bp.outputs.model3dWarning, bp.outputs.neuralWarning].filter(Boolean).join(' | ') || (model3dReady() ? 'no backend answered' : 'no 3D engine is installed on this computer and no API key is set');
    const err = new Error(`no 3D model was made from the picture: ${why}`);
    err.details = { mode: bp.mode, why, fix: 'the picture-to-3D engine (lens model3d, TripoSR) has to work first: its failure is above. A stand-in (a stock mannequin or a relief card, NOT the picture\'s shape) is made only when asked for with --backend blender, and must be called a stand-in.' };
    throw err;
  }
  // 4. Asked for (--backend blender) or a scene backdrop: Blender 5.1 Asset Forge (< 1s), NOT made from the picture's shape. character = a stock mannequin in the
  //    picture's colours, prop = the picture as a relief card. Say so to the user.
  if (!backendUsed) {
    backendUsed = 'blender-forge';
    if (bp.mode === 'character') {
      runBlender([
        'mannequin',
        '--style', bp.character.forgeStyle,
        '--primary-hex', bp.character.primaryHex,
        '--secondary-hex', bp.character.secondaryHex,
        '--accent-hex', bp.character.accentHex,
        '--metallic', String(bp.character.metallic),
        '--out', outGlb,
      ]);
    } else if (bp.mode === 'prop') {
      runBlender(['image-relief', '--image', analyses[0].path, '--mode', 'prop', '--size', '2.4', '--depth', '0.55', '--out', outGlb]);
    } else {
      runBlender(['image-relief', '--image', analyses[0].path, '--mode', 'terrain', '--size', '14', '--depth', '2.2', '--out', outGlb]);
    }
  }

  bp.outputs.backendUsed = backendUsed;
  if (backendUsed === 'blender-forge' && bp.mode !== 'scene') {
    bp.outputs.fidelity = bp.mode === 'character' ? 'stand-in: a stock mannequin recoloured from the picture, not its shape' : 'stand-in: the picture as a relief card, not a 3D model of it';
  }
  fs.writeFileSync(path.join(outDir, 'blueprint.json'), JSON.stringify(bp, null, 2));
  fs.writeFileSync(path.join(outDir, 'scene.html'), generateSceneHtml(bp, opts.graphicsUrl));
  return { outDir, blueprint: bp, modelPath: outGlb, scenePath: path.join(outDir, 'scene.html') };
}

// CLI entry point
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.images.length) {
    console.error('Usage: node image_to_3d.mjs --image <file> [--image <file2>] --prompt "<what to extract>" [--mode auto|character|prop|scene] [--backend auto|tripo|meshy|fal|model3d|blender] [--out <dir>]\nWrites <out>/model.glb, blueprint.json, scene.html (and model.json + prop.js when model3d made it); --name only names the blueprint.');
    process.exit(1);
  }
  reconstruct(opts).then((res) => {
    console.log(JSON.stringify({
      ok: true,
      mode: res.blueprint.mode,
      backend: res.blueprint.outputs.backendUsed,
      ...(res.blueprint.outputs.fidelity ? { fidelity: res.blueprint.outputs.fidelity } : {}),
      ...(res.blueprint.outputs.model3d ? { made: res.blueprint.outputs.model3d.made } : {}),
      ...(res.blueprint.outputs.model3dWarning ? { model3dWarning: res.blueprint.outputs.model3dWarning } : {}),
      ...(res.blueprint.outputs.neuralWarning ? { neuralWarning: res.blueprint.outputs.neuralWarning } : {}),
      outDir: res.outDir,
      model: res.modelPath,
      scene: res.scenePath,
      hdri: res.blueprint.lighting.hdri,
      terrain: res.blueprint.environment.terrainPreset,
      palette: res.blueprint.images[0].palette,
    }, null, 2));
  }).catch((err) => {
    console.log(JSON.stringify({ ok: false, error: err?.message || String(err), ...(err?.details || {}) }, null, 2));
    process.exit(1);
  });
}
