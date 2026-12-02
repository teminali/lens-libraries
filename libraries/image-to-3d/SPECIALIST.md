---
name: image3d
use: Turn any user-attached reference image(s) into game-ready 3D characters (.glb), 3D props (.glb), or full playable 3D scenes/environments guided by what the user asks to extract.
when: \b(image[- ]to[- ]3d|image3d|photo[- ]to[- ]3d|turn .*image.* into 3d|from (this|these|the) (image|photo|screenshot|attachment|picture)s?|reconstruct 3d|extract .*3d|multi[- ]image)\b
expects: \.(glb|gltf)$|blueprint\.json$
---

# Image-to-3D Specialist (`image-to-3d`)

This specialist converts **1 or more reference images** plus a **selective extraction prompt** (what to take vs ignore from each attachment) into real, game-ready `.glb` 3D assets and playable `lens-graphics` scenes.

## Pipeline Overview

1. **Selective Visual & Prompt Analysis (`bin/image_to_3d.mjs`)**
   - Extracts sky, horizon, surface, subject, and accent hex palettes, brightness/warmth/mood, and dominant swatches directly from each attached image.
   - Parses the user's prompt to decide **what to extract** (`character`, `props`, `terrain`, `lighting`) and maps it to matching CC0 Poly Haven HDRIs, photoscanned PBR textures, photoscanned 3D props, and character rigs.
2. **Neural 3D Generation + Blender 5.1 Optimization (Automatic Hybrid)**
   - **Online Neural Mesh (when API key is set):**
     - `TRIPO_API_KEY` → Tripo3D v2.5 Image-to-3D PBR `.glb`
     - `MESHY_API_KEY` → Meshy Image-to-3D PBR `.glb`
     - `FAL_KEY` → fal.ai Hunyuan3D-2 textured `.glb`
     - Every neural mesh is automatically run through `bin/blender_forge.py -- optimize` (re-centered, feet/base snapped to `y = 0`, normalized height, decimated to ≤ 35k game-ready triangles, smooth shading).
   - **100% Local Offline Forge (Blender 5.1 Headless — zero API keys required):**
     - `character`: Forges a custom-paletted, fully rigged humanoid `.glb` matching the attached image's exact colors and material sheen (`manny` / `quinn` / `training`), compatible with the bundled 46-clip CC0 `universal_mocap.glb` animation pack.
     - `prop`: Sculpts a UV-textured 3D relief/prop `.glb` directly from the image.
     - `scene`: Generates a displaced terrain/backdrop `.glb` + `blueprint.json` + immediately playable `scene.html` combining matched Poly Haven CC0 HDRI, PBR materials, and photoscanned 3D props.

## Commands (run from project workspace)

Always pass `--image` (repeatable for multi-image fusion), `--prompt` (the user's exact selective extraction instruction), `--mode`, and `--out`:

```bash
# 1. Extract a 3D rigged character from a reference image
node --use-system-ca {dir}/bin/image_to_3d.mjs \
  --image /path/to/character_ref.jpg \
  --prompt "take the armored sci-fi character and cyan chest glow from this image" \
  --mode character \
  --name hero_reconstructed \
  --out ./assets/reconstructed_hero

# 2. Turn an environment / screenshot into a full playable 3D scene
node --use-system-ca {dir}/bin/image_to_3d.mjs \
  --image /path/to/environment_ref.jpg \
  --prompt "extract the golden-hour rocky hillside, stone ruins, and warm sunset lighting" \
  --mode scene \
  --name hillside_scene \
  --out ./assets/reconstructed_scene

# 3. Multi-image fusion (character from image 2 + environment from image 1)
node --use-system-ca {dir}/bin/image_to_3d.mjs \
  --image /path/to/valley.jpg \
  --image /path/to/runner.png \
  --prompt "take the orange hoodie runner from image 2 and place them in the alpine valley from image 1" \
  --mode scene \
  --out ./assets/fused_scene
```

### Direct Blender 5.1 Forge Utilities (`bin/blender_forge.py`)

```bash
# Optimize any raw/downloaded/AI-generated .glb for 60 fps web gameplay
blender --background --python {dir}/bin/blender_forge.py -- \
  optimize --in raw_scan.glb --out game_ready.glb --height 1.8 --max-tris 35000

# Forge a custom UE5-style rigged mannequin with custom colors
blender --background --python {dir}/bin/blender_forge.py -- \
  mannequin --style manny --primary-hex "#4a5568" --accent-hex "#00e5ff" --out custom_hero.glb
```

## Loading Reconstructed Assets in `lens-graphics`

- **Character `.glb`:** Load directly via `loadModel('./assets/reconstructed_hero/model.glb', { scene, height: 1.82, heightAt })` + `loadMocap(body)` from `lens-graphics/assets.js`, and drive with `character.js` + `traversal.js`.
- **Full Blueprint:** Import `{ loadBlueprint }` from `{dir}/src/reconstruct.js` and pass `./assets/reconstructed_scene/blueprint.json` with `{ renderer, scene, sky, materials, heightAt }`.
- **Always visually verify** the generated `scene.html` (or your integrated game) in a real browser screenshot before reporting done.
