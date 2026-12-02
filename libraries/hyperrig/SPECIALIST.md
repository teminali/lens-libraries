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
   - Emits `<name>.glb` (glTF 2.0 rigged mesh, feet on `y = 0`, facing `+Z`, normalized `JOINTS_0`/`WEIGHTS_0`) and `<name>.rig.json` (bone map + anatomical physics capsules for `ragdoll.js`).

2. **Load with Pixar-clean GPU Dual Quaternion Skinning + Inertialization + 46-clip CC0 mocap** (`lens-graphics`):
   - `import { loadCharacter } from 'lens-graphics/assets.js';`
   - `import { enableDualQuaternionSkinning } from 'lens-graphics/skinning.js';`
   - `const body = await loadCharacter('assets/models/<name>.glb', { scene, height: 1.8, heightAt, mocap: true, sky });`
   - `enableDualQuaternionSkinning(body);` — replaces Three.js Linear Blend Skinning with volume-preserving Dual Quaternion Skinning in GLSL (chained cleanly with CSM shadows; zero candy-wrapper twist collapse on wrists, shoulders, and hips!).

3. **Add real physics-driven animation & active ragdoll reactions** (`lens-graphics/ragdoll.js` + `lens-graphics/traversal.js`):
   - `import { createActiveRagdoll } from 'lens-graphics/ragdoll.js';`
   - `const ragdoll = createActiveRagdoll({ body, physics, heightAt, stiffness: 185, damping: 20 });`
   - Every frame after `body.update(dt, ...)`: `ragdoll.update(dt)` drives articulated Rapier (or fast built-in symplectic PD) rigid-body joints toward the mocap/IK pose via quaternion PD torque motors, allowing partial-body hit flinches (`ragdoll.impulse('chest', vec)`), full knockdowns (`ragdoll.knockdown(1.4)`), and smooth physical recovery (`ragdoll.recover()`).
