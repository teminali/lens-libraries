// Demo terrain shared by demos/character.html, demos/vehicle.html and tools/check-motion.mjs: a height function and the ground mesh drawn from it.
import * as THREE from 'three';

export const WATER = -2.2;
/** Rolling hills, a pond to the north-east, a crest across the road at z = 60 to fly off. Metres. */
export function heightAt(x, z) {
  let h = 6 * Math.sin(x * 0.018 + 0.5) * Math.cos(z * 0.015) + 3 * Math.sin(x * 0.045 + 1.3) * Math.sin(z * 0.04 + 0.7)
    + 0.8 * Math.sin(x * 0.13 + z * 0.09) + 0.35 * Math.sin(x * 0.31 - z * 0.27);
  h -= 14 * Math.exp(-((x - 45) ** 2 + (z + 35) ** 2) / 500);                  // the pond
  h += 2.4 * Math.exp(-((z - 60) ** 2) / 40) * Math.exp(-(x * x) / 900);      // the crest
  return h;
}

export function createHills({ scene, size = 600, segments = 300, water = true }) {
  const geo = new THREE.PlaneGeometry(size, size, segments, segments); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  const grass = new THREE.Color(0.2, 0.33, 0.12), dry = new THREE.Color(0.42, 0.42, 0.2), rock = new THREE.Color(0.38, 0.35, 0.32), sand = new THREE.Color(0.62, 0.55, 0.4);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = heightAt(x, z); p.setY(i, y);
    const sl = Math.hypot(heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5));
    const n = Math.sin(x * 0.7) * Math.sin(z * 0.6) * 0.5 + Math.sin(x * 2.3 + z * 1.7) * 0.25;
    c.copy(grass).lerp(dry, THREE.MathUtils.clamp(0.35 + n * 0.5 + y * 0.03, 0, 1));
    c.lerp(rock, THREE.MathUtils.smoothstep(sl, 0.45, 0.8)); if (Math.hypot(x - 45, z + 35) < 45) c.lerp(sand, 1 - THREE.MathUtils.smoothstep(y, WATER + 0.3, WATER + 1.2)); // a beach round the pond only
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); ground.receiveShadow = true; scene.add(ground);
  let waterMesh = null;
  if (water) {
    waterMesh = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshPhysicalMaterial({ color: 0x16424f, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.82 }));
    waterMesh.rotation.x = -Math.PI / 2; waterMesh.position.set(45, WATER, -35); scene.add(waterMesh);
  }
  // rocks to bump into: the colliders list the hero and the vehicle read
  const colliders = []; const rockGeo = new THREE.IcosahedronGeometry(1, 1); const rockMat = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.9, flatShading: true });
  for (const [x, z, r] of [[-8, 14, 1.4], [12, 26, 2], [-20, 40, 2.6], [22, -6, 1.6], [-30, 8, 3]]) {
    const y = heightAt(x, z) + r * 0.3; const m = new THREE.Mesh(rockGeo, rockMat); m.position.set(x, y, z); m.scale.set(r, r * 0.8, r); m.rotation.y = x; m.castShadow = m.receiveShadow = true; scene.add(m);
    colliders.push(new THREE.Sphere(new THREE.Vector3(x, y, z), r * 0.9));
  }
  // trees for depth, instanced, kept off the road (|x| < 14) and out of the pond
  const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 3, 6); trunkG.translate(0, 1.5, 0);
  const crownG = new THREE.ConeGeometry(1.8, 4.5, 7); crownG.translate(0, 4.8, 0);
  const N = 420, trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.9 }), N);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshStandardMaterial({ color: 0x24401c, roughness: 0.85 }), N);
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(); let n = 0, seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  while (n < N) {
    const x = (rand() - 0.5) * size * 0.9, z = (rand() - 0.5) * size * 0.9, y = heightAt(x, z);
    if (Math.abs(x) < 14 || y < WATER + 0.8 || Math.hypot(x - 6, z - 4) < 18) continue;
    const s = 0.7 + rand() * 0.8; mx.compose(pos.set(x, y - 0.2, z), q.setFromAxisAngle(sc.set(0, 1, 0), rand() * 6), sc.set(s, s * (0.8 + rand() * 0.5), s));
    trunks.setMatrixAt(n, mx); crowns.setMatrixAt(n, mx); n++;
  }
  for (const m of [trunks, crowns]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  return { ground, water: waterMesh, colliders };
}
