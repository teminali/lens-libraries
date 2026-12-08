---
name: hyperrig
use: Auto-rig and Pixar-smooth any static 3D mesh (.glb, .gltf, .obj) into a volume-preserving skinned character or creature (.glb + .rig.json) ready for lens-graphics Dual Quaternion Skinning, Inertialization, 46-clip CC0 mocap, and Rapier active-ragdoll physics.
when: \b(hyper[- ]?rig|auto[- ]?rig|rig(ging)?\s+(a |this |my |the )?(3d |mesh|model|character|creature|glb|obj)|skin(ning)?\s+weights?|dual[- ]?quaternion|active[- ]?ragdoll|unirig|pixar[- ]?(clean|smooth|level)|physics[- ]?animation)\b
---
How to produce Pixar-clean rigged 3D characters and true physics-driven animation in Lens:

1. **Auto-rig & smooth any static mesh (`.glb` / `.obj`)** from the project root:
   `node {dir}/bin/hyperrig.mjs <input.glb|obj> --out assets/models/<name>.glb --plan auto --subdiv 1 --smooth 4 --height 1.8`
   - Runs **Taubin volume-preserving smoothing** + **Loop subdivision** for smooth organic silhouettes.
   - Solves **Geodesic Heat-Diffusion skinning** (`(-L + H) w = H p` via sparse cotangent Laplacian) so weights flow around joints without bleeding across arms/torso or left/right legs.
   - Supports `--plan auto | biped | quadruped | winged | custom` (pass `--fingers` on biped rigs for full 55-bone studio skeletons with eyes, jaw, and all 30 articulated finger phalanges; pass `--joints joints.json` for arbitrary creatures/mechs).
   - If the optional open-source MIT **UniRig** weights (`VAST-AI-Research/UniRig`) are installed locally (`LENS_UNIRIG_DIR` or `~/.cache/lens-models/unirig`), `--backend auto` / `--backend unirig` uses neural rigging on CUDA/Apple Silicon MPS and falls back automatically to Geodesic Heat-Diffusion otherwise. Check availability with `node {dir}/bin/hyperrig.mjs --status`.
   - Emits `<name>.glb` (glTF 2.0 rigged mesh, feet on `y = 0`, facing `+Z`, normalized `JOINTS_0`/`WEIGHTS_0`), `<name>.rig.json` (bone map + anatomical physics capsules for `ragdoll.js`) and `<name>.json` (the model3d prop contract: kind, size, colliders, mass, rig plan + bone map, so model3d `createProp()` loads it too).
   - The input must face `+Z` with `Y` up (hyperrig does not detect facing). `--smooth` / `--subdiv` keep every material and texture.
   - **Check every rig before a game uses it:** open `{dir}/demos/check.html?model=<url of the .glb>` (one body in idle, walk, run, jump, swim, cheer, hit, death with the CC0 mocap) and look at the frames: feet on the ground, facing the camera, no torn skin at shoulders / hips / knees, arms that swing.

2. **Load with Pixar-clean GPU Dual Quaternion Skinning + Inertialization + 46-clip CC0 mocap** (`lens-graphics`):
   - `import { loadCharacter } from 'lens-graphics/assets.js';`
   - `import { enableDualQuaternionSkinning } from 'lens-graphics/skinning.js';`
   - `const body = await loadCharacter('assets/models/<name>.glb', { scene, height: 1.8, heightAt, mocap: true, sky });`
   - `loadCharacter` already turns on volume-preserving Dual Quaternion Skinning (`enableDualQuaternionSkinning`, chained with CSM shadows; no candy-wrapper twist at wrists, shoulders and hips); pass `dqs: false` to keep Linear Blend Skinning.
   - **Four-legged rigs** (`--plan quadruped`): load with model3d `createProp({ scene, url })` (as games do) or `loadCharacter` (model.js reads the plan from the bind pose, stands it on four legs and does not put the humanoid mocap on it).

3. **Add real physics-driven animation & active ragdoll reactions** (`lens-graphics/ragdoll.js` + `lens-graphics/traversal.js`):
   - `import { createActiveRagdoll } from 'lens-graphics/ragdoll.js';`
   - `const ragdoll = createActiveRagdoll({ body, physics, heightAt, stiffness: 185, damping: 20 });`
   - Every frame after `body.update(dt, ...)`: `ragdoll.update(dt)` drives articulated Rapier (or fast built-in symplectic PD) rigid-body joints toward the mocap/IK pose via quaternion PD torque motors, allowing partial-body hit flinches (`ragdoll.impulse('chest', vec)`), full knockdowns (`ragdoll.knockdown(1.4)`), and smooth physical recovery (`ragdoll.recover()`).
