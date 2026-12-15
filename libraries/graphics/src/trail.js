/**
 * lens-graphics/trail.js: marks left on the ground by whatever moves over it: ski and snowboard tracks in snow, tyre marks and skid lines on a road, a path worn in grass, for three.js r160 and later.
 *
 * One mesh draws the last few hundred metres of one or two rails (two skis, two wheels, one board) as soft ribbons that lie on the ground (they follow heightAt, a hair above it, no z-fighting) and fade
 * out at their old end. Add a point every frame the mover is on the ground and not when it flies; the trail breaks by itself when you leave a gap. Cost: one draw call, no textures.
 *
 *   import { createTrail } from 'lens-graphics/trail.js';
 *   const trail = createTrail({ scene, heightAt: shell.heightAt, rails: 2, gauge: 0.23, width: 0.09, color: '#6f7f98', opacity: 0.55 });   // two skis
 *   // every frame: trail.add(rider.position.x, rider.position.z, rider.heading, { strength: rider.slip > 0.3 ? 1 : 0.6, on: rider.grounded && rider.speed > 2 });
 *   trail.reset();                                                                                        // a new run
 *
 * API: createTrail({ scene, heightAt ((x, z) => y), rails: 2 (1 | 2), gauge: 0.23 (metres between two rails), width: 0.09 (metres across one rail), spacing: 0.35 (metres between points), max: 900 (points kept per rail),
 *   color: '#6f7f98', opacity: 0.55, lift: 0.025 (metres above the ground), fade: 0.3 (the oldest share of the trail that fades out), strength: 1 }) ->
 *   { object (the mesh, added to scene when given), add(x, z, heading, { strength 0..1: darker and wider when harder, on: true }), reset(), update(dt) (reserved), length (points in use),
 *   setColor(color, opacity), dispose() }.
 */
import * as THREE from 'three';

export function createTrail(opts = {}) {
  const o = { rails: 2, gauge: 0.23, width: 0.09, spacing: 0.35, max: 900, color: '#6f7f98', opacity: 0.55, lift: 0.025, fade: 0.3, ...opts };
  const rails = o.rails === 1 ? 1 : 2, cap = Math.max(8, Math.floor(o.max)), heightAt = typeof o.heightAt === 'function' ? o.heightAt : () => 0;
  const per = cap * 2;                                                                  // vertices per rail: a left and a right one at every point
  const pos = new Float32Array(rails * per * 3), col = new Float32Array(rails * per * 4), index = new Uint32Array(rails * (cap - 1) * 6);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const tint = new THREE.Color(o.color);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.name = 'trail';
  if (o.scene) o.scene.add(mesh);
  // per rail: samples { x, y, z, nx, nz, w, s } oldest first; a gap (the mover left the ground, or jumped a few spacings) starts a new piece: `breaks` holds the index each piece starts at
  const samples = Array.from({ length: rails }, () => []); let breaks = Array.from({ length: rails }, () => new Set()); let last = null, count = 0, lastOn = false;

  const rewrite = () => {
    let k = 0;
    for (let r = 0; r < rails; r++) {
      const S = samples[r], n = S.length, base = r * per, fadeN = Math.max(1, Math.floor(n * o.fade));
      for (let i = 0; i < cap; i++) {
        const s = S[i], v = (base + i * 2) * 3, c = (base + i * 2) * 4;
        if (!s) { for (let m = 0; m < 6; m++) pos[v + m] = 0; for (let m = 0; m < 8; m++) col[c + m] = 0; continue; }
        const hw = s.w * 0.5; pos[v] = s.x - s.nx * hw; pos[v + 1] = s.y; pos[v + 2] = s.z - s.nz * hw; pos[v + 3] = s.x + s.nx * hw; pos[v + 4] = s.y; pos[v + 5] = s.z + s.nz * hw;
        const a = s.s * o.opacity * (i < fadeN ? i / fadeN : 1);
        for (let m = 0; m < 2; m++) { col[c + m * 4] = tint.r; col[c + m * 4 + 1] = tint.g; col[c + m * 4 + 2] = tint.b; col[c + m * 4 + 3] = a; }
      }
      for (let i = 0; i < n - 1; i++) { if (breaks[r].has(i + 1)) continue; const a = base + i * 2; index[k++] = a; index[k++] = a + 1; index[k++] = a + 2; index[k++] = a + 1; index[k++] = a + 3; index[k++] = a + 2; }
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.index.needsUpdate = true; geo.setDrawRange(0, k);
  };

  const add = (x, z, heading = 0, p = {}) => {
    const on = p.on !== false, strength = Math.min(1, Math.max(0, p.strength ?? o.strength ?? 1)); const gap = last ? Math.hypot(x - last.x, z - last.z) : 0;
    if (!on) { lastOn = false; last = { x, z }; return; }
    if (lastOn && last && gap < o.spacing) return;                                      // not far enough from the last point
    const hx = Math.cos(heading), hz = -Math.sin(heading);                                // the rider's right: heading 0 faces +z, its right is +x... three's y-rotation: right = (cos h, -sin h)
    const jump = !lastOn || gap > o.spacing * 6;
    for (let r = 0; r < rails; r++) {
      const off = rails === 2 ? (r === 0 ? -1 : 1) * o.gauge / 2 : 0, px = x + hx * off, pz = z + hz * off, S = samples[r];
      S.push({ x: px, y: heightAt(px, pz) + o.lift, z: pz, nx: hx, nz: hz, w: o.width * (0.7 + 0.6 * strength), s: 0.45 + 0.55 * strength });
      if (jump) breaks[r].add(S.length - 1);
      if (S.length > cap) { S.shift(); const nb = new Set(); for (const b of breaks[r]) if (b - 1 > 0) nb.add(b - 1); breaks[r] = nb; }
    }
    count = samples[0].length; last = { x, z }; lastOn = true; rewrite();
  };
  const reset = () => { for (let r = 0; r < rails; r++) { samples[r].length = 0; breaks[r].clear(); } last = null; lastOn = false; count = 0; rewrite(); };
  const setColor = (c, opacity) => { tint.set(c); if (opacity !== undefined) o.opacity = opacity; rewrite(); };
  const dispose = () => { mesh.removeFromParent(); geo.dispose(); mat.dispose(); };
  rewrite();
  return { object: mesh, add, reset, update() {}, get length() { return count; }, setColor, dispose };
}
