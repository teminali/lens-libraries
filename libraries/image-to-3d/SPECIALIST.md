---
name: image3d
use: Turn any user-attached reference image(s) into game-ready 3D characters (.glb), 3D props (.glb), or full playable 3D scenes/environments guided by what the user asks to extract.
when: \b(image[- ]to[- ]3d|image3d|photo[- ]to[- ]3d|turn .*image.* into 3d|3d .{0,60}from (this|these|the|my|a) (image|photo|screenshot|attachment|picture)s?|reconstruct 3d|extract .*3d|multi[- ]image 3d)\b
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
   - **Local real 3D (no key): lens `model3d`** (TripoSR on this computer, and TripoSG for characters and creatures when installed): the next choice after the API keys and before Blender, for a character, creature or prop. The mesh is made from the picture itself, at real size; characters are rigged, four-legged creatures get a quadruped rig, and `model.json` beside `model.glb` is the model3d prop contract (`--backend model3d` forces it). A run takes about 1-2 minutes for a prop, about 3 minutes for a character or creature (TripoSG: face, fingers, cloth), about 15 s when the same picture is made again.
   - **When nothing makes the picture's shape, the call fails** (`ok: false` with the reason, e.g. model3d's own error): it does not hand back a mannequin. Tell the person what failed; do not build on a stand-in.
   - **Offline Blender stand-in (Blender 5.1 headless, only with `--backend blender`):** the CLI prints `fidelity: stand-in` for these. Tell the user it is not the picture's shape (model3d's engine is installed by Lens Code, never from a task):
     - `character`: a stock rigged mannequin (`mech` / `mech_slim` / `training`) recoloured with the picture's palette, compatible with the bundled 46-clip CC0 `universal_mocap.glb` pack.
     - `prop`: the picture as a UV-textured relief card, not a 3D model of it.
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

# 3. Multi-image fusion (environment from image 1; NOTE: the character is still taken from image 1 only, "from image 2" is not honoured yet)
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

# Forge a custom rigged mannequin with custom colors
blender --background --python {dir}/bin/blender_forge.py -- \
  mannequin --style mech --primary-hex "#4a5568" --accent-hex "#00e5ff" --out custom_hero.glb
```

## Loading Reconstructed Assets in `lens-graphics`

- **Four-legged creature `.glb` (model3d):** load with `createProp({ scene, url: './assets/<dir>/model.glb' })` from the `prop.js` written beside it (reads `model.json`, walks on four legs); `loadModel` also reads the plan and puts no humanoid mocap on it.
- **Character `.glb`:** Load directly via `loadModel('./assets/reconstructed_hero/model.glb', { scene, height: 1.82, heightAt })` + `loadMocap(body)` from `lens-graphics/assets.js`, and drive with `character.js` + `traversal.js`.
- **Full Blueprint:** Import `{ loadBlueprint }` from `{dir}/src/reconstruct.js` and pass `./assets/reconstructed_scene/blueprint.json` with `{ renderer, scene, sky, materials, heightAt }`.
- **Always visually verify** the generated `scene.html` (or your integrated game) in a real browser screenshot before reporting done.
