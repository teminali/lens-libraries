---
name: model3d
use: Before making a 3D model of something from a picture: turns a picture into a real 3D model that stands, collides and can be picked up; characters become rigged, animated, talking figures.
when: \b(3d (models?|versions?|objects?|assets?|figures?|characters?|props?|meshe?s?) (of|from|out of)|(image|photo|picture|pic|img)s?[- ]to[- ](3d|mesh|model)|(turn|convert|make|bring)s? .{0,50}\b(into|to|in) (a |an )?(real |proper )?3d\b|(sculpt|model|rig)s? .{0,60}\bfrom (a|this|my|the|that|these|those) (picture|photo|image|drawing|sketch|screenshot|render)s?|(make|build|recreate)s? .{0,30}\b(3d|model|mesh|figure|statue|figurine|toy|sculpture)s?\b.{0,40}\bfrom (a|this|my|the|that|these|those) (picture|photo|image|drawing|sketch|screenshot|render)s?|glb|gltf)\b
notice: (SpriteMaterial|PlaneGeometry)[\s\S]{0,400}\b(photo|picture|cut-?out)\b
unless: \.glb\b
hint: This scene shows a picture as a flat card. The model3d tool turns a picture into a real 3D model that stands, collides and can be picked up: call model3d.
expects: \.(glb|gltf)$
missing: The request asks for a 3D model made from a picture, and the project has no model file (.glb): call model3d to make it, or say in one line why not.
---
How to turn a picture into a 3D model that belongs in a scene:

1. Look at the picture first (the look tool) and decide what it is, by its nature. That decides the route, the size and how it behaves:
   - prop (crate, barrel, mug, rock, lamp), furniture (chair, sofa, table), vehicle (car, jeep, boat, cart), building (house, tower, shed), plant (tree, bush, potted plant): the mesh route below.
   - character (a person, a humanoid robot, a goblin): best as a figure, not a mesh (step 3). Use the mesh route only when the look is odd or unique and a figure cannot be it.
   - creature (dog, wolf, horse, dragon, monster): the mesh route with an automatic skeleton (four legs, or two with `--plan biped`), or createFigure kind 'quadruped' when it is an ordinary four-legged animal.
   One thing per picture, whole and not cut off by the frame. A plain background is keyed out at once; any other background goes through the background remover (slower).
2. Mesh route, from the project's root: `node {dir}/bin/make3d.mjs <picture> --kind <kind> --name <name> --height <m> --out assets/models`
   - Give the real size: --height for things known by height (a person 1.75, a door 2.1, a chair 0.9, a house 7-9, a tree 4-12), --length for vehicles and animals (car 4.4, jeep 4.0, wolf 1.3, horse 2.4).
   - --front says where its front points in the picture: auto (toward the camera; vehicles and creatures: the end of the long axis nearer the camera), left, right, or back (seen from behind).
   - Several pictures: one jobs.json batch (the engine loads once). Each takes 10-20 s once the engine is warm; a picture whose background is not plain adds 15-100 s for the background remover. --faces 8000 by default (3000 for many small props, 15000 for a hero object).
   - Characters and creatures go through TripoSG when it is installed (`--engine auto`): a detailed shape (face, fingers, cloth) painted with the picture's own pixels, 50000 faces, about 3 minutes for a new picture and about 15 s for the same picture again. `--engine triposr` is the fast 10-20 s route; `--steps 15` makes TripoSG quicker and a little rougher.
   - It writes <name>.glb (upright on y = 0, centred, facing +Z, real size, textured), <name>.json (size, colliders, mass guess, wheels and seat for vehicles, the skeleton for characters and creatures) and prop.js.
3. Character route (recommended for people): `node {dir}/bin/make3d.mjs figure <picture>` prints the colours it sampled (hair, skin, top, bottom, feet) as createFigure options. Then look at the picture and finish them yourself: kind, build, height, hair style, sleeves, coat, hood, hat, armour, held item. Use them with lens-graphics figure.js: `createFigure({ scene, kind: 'human', build: 'female', height: 1.68, hair: 'long', outfit: {...}, colors: {...} })`. A figure walks, talks, blinks and dies far better than any mesh made from one picture.
4. Use the model with prop.js (its first comment has every option): `const crate = await createProp({ scene, url: 'assets/models/crate.glb', world })`, then `crate.update(dt)` each frame.
   - Light things (up to 25 kg) are picked up, carried and thrown (`interact(camera)`, `throw(dir, speed)`); heavy ones are pushed; a vehicle gives `seat()` (drive it with lens-graphics vehicle.js, using the json's wheels); buildings and trees only collide (a tree's leaves do not).
   - A rigged character or creature: `prop.body` is a lens-graphics body: `body.update(dt, { speed })` walks it, `body.react('hit', dir)`, `body.die(dir)`, `body.mouth(line.mouth())` talks with lens-voice.
5. Check every model by looking at it before using it: render it from the front, the side and above (the look tool on a small page, or the game itself). It must stand upright on the ground, face where it should, be the right size next to a 1.75 m person, and its colliders (`showColliders: true`) must wrap it. If it is tilted or faces the wrong way, run again with the right --front (same picture: quick); if the shape is wrong, use a cleaner picture (the whole object, three-quarter view from a little above, plain background).
6. A model made from one picture is lumpy up close and guesses the side it cannot see: fine for props, scenery, vehicles at play distance and odd creatures; for a hero character use the figure route.
7. Credit it in the README or credits screen: "3D models made with TripoSR (Stability AI and Tripo AI, MIT); backgrounds removed with rembg (IS-Net)", and when TripoSG made one (the json's engine is "triposg"): "3D shapes made with TripoSG (VAST-AI and Tripo AI, MIT)".
