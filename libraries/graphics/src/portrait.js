/**
 * lens-graphics/portrait.js: a talking-head close-up of any character for dialogue boxes, for three.js r160 and later.
 *
 * Frames the face of a body (a figure.js figure, a model.js glTF, or anything with object + head()) with its own soft key, fill and rim light, and draws it
 * into a rectangle of your canvas after your main render (no second WebGL context, no read-back), or into its own 2D canvas for a DOM dialogue box. Feed the
 * body's mouth (body.mouth(line.mouth())) and the portrait lip-syncs because it IS the character, live.
 *
 *   import { createPortrait } from 'lens-graphics/portrait.js';
 *   const face = createPortrait({ renderer, scene, body: npc });
 *   // every frame, after renderer.render(scene, camera):
 *   face.draw({ x: 16, y: 16, size: 180 });                  // CSS pixels from the bottom-left of the canvas
 *   // or for a DOM box: dialog.appendChild(face.canvas); face.update();   (copies a frame into face.canvas: slower, use for small sizes)
 *
 * Options: renderer, scene (the scene the body is in; required), body (required), size (180: canvas size for update()), background ('#20242c', or null
 * to show the scene behind), fov (20), distance (auto from the body height), angle (0.35 rad: three-quarter view; 0 = straight on), layer (7: the portrait
 * camera sees only this layer; the body's meshes are put on it), lights (true), round (true: circular mask in update()).
 * Returned: { camera, canvas, draw({ x, y, size }), update(), dispose() }.
 */
import * as THREE from 'three';

export function createPortrait(o = {}) {
  const { renderer, scene, body } = o, layer = o.layer ?? 7, size = o.size ?? 180;
  const camera = new THREE.PerspectiveCamera(o.fov ?? 20, 1, 0.02, 50); camera.layers.set(layer);
  body.object.traverse(m => { if (m.isMesh || m.isSkinnedMesh) m.layers.enable(layer); });
  const lights = new THREE.Group();
  if (o.lights !== false) {
    const key = new THREE.DirectionalLight('#fff1e0', 3.4), fill = new THREE.DirectionalLight('#9fb8ff', 1.1), rim = new THREE.DirectionalLight('#ffe2c0', 2.2), amb = new THREE.HemisphereLight('#c8d4ff', '#3a3028', 0.5);
    for (const l of [key, fill, rim, amb]) { l.layers.set(layer); lights.add(l); }
    lights.userData = { key, fill, rim }; scene.add(lights); for (const l of [key, fill, rim]) scene.add(l.target);
  }
  const head = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  const bg = o.background === undefined ? new THREE.Color('#20242c') : o.background ? new THREE.Color(o.background) : null;
  const H = body.height || 1.75, dist = o.distance ?? H * 0.13 / Math.tan(THREE.MathUtils.degToRad((o.fov ?? 20) / 2)) * 1.25, ang = o.angle ?? 0.35;
  function aim() {
    const hb = body.head ? body.head() : body.object; hb.getWorldPosition(head);
    body.object.getWorldQuaternion(q); fwd.set(Math.sin(ang), 0, Math.cos(ang)).applyQuaternion(q); side.crossVectors(up, fwd).normalize();
    head.addScaledVector(up, H * (body.kind === 'quadruped' ? 0.02 : 0.045)).addScaledVector(fwd, H * 0.02);
    camera.position.copy(head).addScaledVector(fwd, dist).addScaledVector(up, H * 0.01); camera.lookAt(head);
    if (lights.userData.key) { const { key, fill, rim } = lights.userData;
      key.position.copy(head).addScaledVector(fwd, 1).addScaledVector(side, 0.8).addScaledVector(up, 0.9); key.target.position.copy(head);
      fill.position.copy(head).addScaledVector(fwd, 1).addScaledVector(side, -1).addScaledVector(up, 0.2); fill.target.position.copy(head);
      rim.position.copy(head).addScaledVector(fwd, -1).addScaledVector(side, -0.6).addScaledVector(up, 0.8); rim.target.position.copy(head);
      for (const l of [key, fill, rim]) l.target.updateMatrixWorld(); }
  }
  function renderInto(x, y, w, h) {
    aim(); camera.aspect = w / h; camera.updateProjectionMatrix();
    const ac = renderer.autoClear, oldBg = scene.background, oldFog = scene.fog, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    renderer.autoClear = false; scene.fog = null; if (bg) { scene.background = null; renderer.setClearColor(bg, 1); }
    renderer.setScissorTest(true); renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h);
    renderer.clear(!!bg, true, false);
    renderer.render(scene, camera);
    renderer.setScissorTest(false); const s = renderer.getSize(new THREE.Vector2()); renderer.setViewport(0, 0, s.x, s.y);
    scene.background = oldBg; scene.fog = oldFog; renderer.autoClear = ac; renderer.setClearColor(cc, ca);
  }
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const ctx2 = canvas.getContext('2d');
  let rt = null, px = null;
  return {
    camera, canvas,
    draw({ x = 16, y = 16, size: sz = 180 } = {}) { renderInto(x, y, sz, sz); },
    update() { // render to a target and copy into canvas
      rt ??= new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace }); px ??= new Uint8Array(size * size * 4);
      aim(); camera.aspect = 1; camera.updateProjectionMatrix();
      const oldBg = scene.background, oldFog = scene.fog; scene.fog = null; scene.background = bg;
      const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, camera); renderer.readRenderTargetPixels(rt, 0, 0, size, size, px); renderer.setRenderTarget(prev);
      scene.background = oldBg; scene.fog = oldFog;
      const img = ctx2.createImageData(size, size); for (let yy = 0; yy < size; yy++) img.data.set(px.subarray((size - 1 - yy) * size * 4, (size - yy) * size * 4), yy * size * 4);
      ctx2.putImageData(img, 0, 0);
      if (o.round !== false) { ctx2.globalCompositeOperation = 'destination-in'; ctx2.beginPath(); ctx2.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx2.fill(); ctx2.globalCompositeOperation = 'source-over'; }
    },
    dispose() { lights.removeFromParent(); lights.children.forEach(l => l.target?.removeFromParent()); rt?.dispose(); },
  };
}
