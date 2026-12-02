---
name: graphics
use: Before writing a game or 3D scene by hand: tested 2D/3D game parts and whole games - sky, terrain, ocean, forests, weather, effects, characters, vehicles, physics, AI, audio, game UI, 2D kit.
when: \b(games?|gameplay|3d|three\.?js|webgl|platformer|shooter|racing game|open[- ]world|arcade)\b
parts: lens-graphics
---
How to make a game that looks and plays at top visual fidelity:

1. Start from the closest recipe below: call graphics again with part "recipe:<name>". Write it into the project, then change it into what was asked. Keep its wiring and replace its content. When no recipe matches (e.g. skiing, racing, flight, snow/mountain worlds, custom 3D genres), compose the scene from lens-graphics parts (sky with volumetric clouds & optional csm, terrain presets island/mountains/alpine/hills/canyon, foliage with snow & alpineRules, materials with POM, figure/character/model, assets for CC0 HDRI/PBR/GLB, post preset photoreal or cinematic) instead of primitive shapes.
2. Always include `"lens-graphics/": "./lens-graphics/"` in `<script type="importmap">` next to `"three"` and `"three/addons/"` so parts resolve immediately during live preview and are bundled cleanly after the turn.
3. Before using a part, read its documentation (part "<name>"). Never guess a part's options.
4. Make it a whole game: a title or start screen, controls that are shown, pause, and a goal with win or lose. It should hold 60 frames a second, with lighter settings when it cannot.
5. Expose the game's state on window.game (player position, score, mode). Then play it with look (mode crawl or try): press its keys and check that what each key should move, moves.
6. Characters who speak: the voice tool.
