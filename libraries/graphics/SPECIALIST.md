---
name: graphics
use: Before writing a game or 3D scene by hand: tested 2D/3D game parts and whole games - sky, terrain, ocean, forests, weather, effects, characters, vehicles, physics, AI, audio, game UI, 2D kit.
when: \b(games?|gameplay|3d|three\.?js|webgl|platformer|shooter|racing game|open[- ]world|arcade)\b
parts: lens-graphics
---
How to make a game that looks and plays at top visual fidelity:

1. Start from the closest recipe below: call graphics again with part "recipe:<name>". Write it into the project, then change it into what was asked. Keep its wiring and replace its content. When no recipe matches (e.g. skiing, racing, parkour, open-world RPG, custom 3D genres), compose the scene from real engine-grade lens-graphics parts instead of primitive shapes:
   - `assets.js`: real CC0 Poly Haven 2K HDRIs (`loadHDRI`), photoscanned PBR materials (`loadPBR`), photoscanned 3D Megascans-grade props (`loadProp`, `scatterProps`: boulder, cliff, fir_tree, fern, barrel, lantern, crate), and studio-rigged `.glb` characters (`loadCharacter`: bundled `ue5_manny`, `ue5_quinn`, `ue5_training`, `soldier`, `michelle`) with the bundled 46-clip CC0 `universal_mocap.glb` animation pack (`loadMocap`) — all with automatic offline fallback.
   - `traversal.js`: Unreal Engine 5-style motion matching, trajectory prediction + debug curve, dynamic turn banking, automatic one-hand parkour vault & ledge mantle, athletic gap leaps, and `createSpringChain` secondary physics.
   - `sky.js` (Beer-Lambert volumetric clouds + `csm: true` Cascaded Shadow Maps + `setEnvironment`), `terrain.js` (`island`, `mountains`, `alpine`, `hills`, `canyon`), `foliage.js` (`snow` dusting + `alpineRules`), `materials.js` (raymarched POM), `post.js` (`preset: 'photoreal'` AgX + GTAO + DoF + camera `motionBlur`).
   - If the user provides reference image(s) to turn into 3D characters, props, or scenes, also invoke the `image3d` specialist (`bin/image_to_3d.mjs` + `src/reconstruct.js`).
2. Always include `"lens-graphics/": "./lens-graphics/"` in `<script type="importmap">` next to `"three"` and `"three/addons/"` so parts resolve immediately during live preview and are bundled cleanly after the turn.
3. Before using a part, read its documentation (part "<name>"). Never guess a part's options.
4. Make it a whole game: bind `ui.on('play', ...)` AND `ui` in `createCharacter({ ..., ui })` so Play transitions cleanly into active control; orient `heading` and `camera` toward the course (`heading: 0` faces `+Z` — build courses along `+Z` or rotate hero toward first checkpoint); never pass `body: 'simple'` for a 3D hero (omit `body` for default sculpted HD `figure.js`, or use `loadCharacter('ue5_manny' | 'ue5_quinn' | 'soldier')`); call `group.updateMatrixWorld(true)` before `new THREE.Box3().setFromObject(child)` (or pass `Object3D`s directly to `createTraversal({ obstacles })`); surface props/platforms with `materials.get(...)` or `assets.loadPBR(...)`; bound dense `createFoliage({ area: 260, viewDistance: 220 })` for smooth **50–60+ fps**; keep `dust` particles at `scale <= 1`.
5. Expose the game's state on window.game (player position, score, mode). Play it with look (mode crawl or try): press its keys and inspect screenshots to confirm the hero faces the course/objectives, stands flush on platforms, moves smoothly across obstacles, and advances score/checkpoints.
6. Characters who speak: the voice tool.
