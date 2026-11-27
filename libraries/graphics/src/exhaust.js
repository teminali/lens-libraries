/**
 * lens-graphics/exhaust.js: engine and thruster plumes (rockets, jet afterburners, spaceships, missiles), for three.js r160 and later.
 *
 * Each plume is a volume ray-marched in its own box: a white-hot core (HDR, far above 1, so bloom catches it), shock diamonds (Mach disks) along the jet,
 * and a turbulent outer flame (scrolling 3D noise, additive) that fades softly where it meets the ground or, given a depth texture, any geometry.
 * `ambientPressure` shapes it: 1 = sea level, a tight plume with crisp diamonds; 0 = vacuum, a wide ballooned glow whose diamonds stretch and fade.
 * `throttle` ramps up and down (ignition sputter, flicker); `speed` stretches it. A PointLight rides the plume, its strength following throttle and flicker,
 * its colour the flame's temperature. All engines are one InstancedMesh: one draw call for 1 engine or 30.
 *
 *   import { createExhaust } from 'lens-graphics/exhaust.js';
 *   const ring = [...Array(8)].map((_, i) => ({ position: new THREE.Vector3(Math.cos(i * Math.PI / 4) * 1.5, 0, Math.sin(i * Math.PI / 4) * 1.5) }));
 *   const plume = createExhaust({ scene, parent: rocket, engines: [{ position: new THREE.Vector3() }, ...ring], fuel: 'kerosene', ground: 0 });
 *   // every frame:
 *   plume.throttle = 1; plume.ambientPressure = Math.exp(-altitude / 8000); plume.speed = velocity;
 *   plume.update(dt, camera);
 *   smoke.glows = [plume.glow]; smoke.split = plume.glow.position;   // smoke.js: the plume lights its smoke and sorts inside it
 *
 * Options (all optional): scene (required unless parent), parent (Object3D the engines are fixed to, scene), engines ([{ position: Vector3 (parent space, 0),
 * direction: Vector3 the exhaust flows along ((0,-1,0)), radius: nozzle exit radius in m (0.5) }]), fuel ('kerosene' | 'methane' | 'hydrogen' | 'solid' |
 * 'afterburner': colours and temperature), throttle (1), ambientPressure (1), length (plume length in nozzle radii at sea level and full throttle, 40),
 * diamonds (shock diamond count, 5), diamondSpacing (in nozzle radii at sea level, 2.4), intensity (brightness multiplier, 1; scaled by engines^-0.35 so a cluster's overlapping plumes do not burn out), speed (m/s, 0: lengthens
 * the plume, x2 at 600), ramp (seconds to spool to full, 0.7), lights (point lights for the whole cluster, 0..2, 1), lightIntensity (candela at full throttle,
 * auto from nozzle area), colorTemperature (Kelvin, from fuel), coreColor / flameColor / tailColor / diamondColor (override the fuel's), ground (world y of a
 * ground plane the plume fades into, null), depthTexture (linear view-depth texture, e.g. post.depthTexture: soft against all geometry, null), steps (march
 * samples, 40), seed (1).
 * Returned: { group, mesh, lights, glow: { position, color, intensity } (world, for smoke.js), throttle, ambientPressure, speed, length (all live: assign them),
 *   level (the ramped throttle actually shown), depthTexture (settable), snap() (jump level to throttle: for seeking), update(dt, camera), dispose() }.
 */
import * as THREE from 'three';

const FUELS = {
  kerosene: { core: [1.0, 0.82, 0.55], flame: [1.0, 0.5, 0.14], tail: [0.55, 0.1, 0.02], diamond: [1.0, 0.78, 0.5], k: 2300, glow: 1 },
  methane: { core: [0.85, 0.8, 1.0], flame: [0.45, 0.32, 1.0], tail: [0.9, 0.3, 0.12], diamond: [1.0, 0.62, 0.8], k: 3000, glow: 0.8 },
  hydrogen: { core: [0.85, 0.88, 1.0], flame: [0.35, 0.38, 1.0], tail: [0.3, 0.2, 0.7], diamond: [1.0, 0.72, 0.95], k: 5000, glow: 0.45 },
  solid: { core: [1.0, 0.95, 0.85], flame: [1.0, 0.72, 0.38], tail: [1.0, 0.42, 0.12], diamond: [1.0, 0.9, 0.7], k: 3300, glow: 1.4 },
  afterburner: { core: [0.7, 0.65, 1.0], flame: [0.5, 0.3, 1.0], tail: [1.0, 0.4, 0.18], diamond: [1.0, 0.55, 0.32], k: 2600, glow: 0.6 },
};

// plume boundary radius (in nozzle radii) at z nozzle radii downstream: tight at sea level, ballooned in vacuum (kept in step with the shader)
const bound = (z, p) => (1 + 0.06 * z) * p + (1 + 3.2 * (1 - Math.exp(-z / 6)) + 0.1 * z) * (1 - p);

const VERT = /* glsl */`
attribute float aSeed;
varying vec3 vLocal; varying vec3 vCamL; varying vec3 vScale; varying vec4 vRowY; varying vec4 vRowZ; varying float vSeed;
#include <fog_pars_vertex>
void main() {
  mat4 M = modelMatrix * instanceMatrix;
  vLocal = position;
  vCamL = (inverse(M) * vec4(cameraPosition, 1.0)).xyz;
  vScale = vec3(length(M[0].xyz), length(M[1].xyz), length(M[2].xyz));
  vRowY = vec4(M[0].y, M[1].y, M[2].y, M[3].y);           // world y of a local point = dot(xyz, p) + w
  mat4 MV = viewMatrix * M;
  vRowZ = vec4(MV[0].z, MV[1].z, MV[2].z, MV[3].z);        // view z of a local point
  vSeed = aSeed;
  vec4 mvPosition = MV * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */`
precision highp float;
uniform float uTime, uLevel, uPressure, uLenR, uWR, uSpacing, uDiamonds, uIntensity, uFlick, uGround, uHasGround, uHasDepth;
uniform int uSteps;
uniform vec3 uCore, uFlame, uTail, uDiamond;
uniform sampler2D uDepth;
varying vec3 vLocal; varying vec3 vCamL; varying vec3 vScale; varying vec4 vRowY; varying vec4 vRowZ; varying float vSeed;
#include <fog_pars_fragment>

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return noise(p) * 0.55 + noise(p * 2.1 + 3.1) * 0.3 + noise(p * 4.3 + 7.7) * 0.15; }
float bnd(float z) { return mix(1.0 + 3.2 * (1.0 - exp(-z / 6.0)) + 0.1 * z, 1.0 + 0.06 * z, uPressure); }

void main() {
  vec3 ro = vCamL; vec3 rd = vLocal - vCamL;
  vec3 inv = 1.0 / rd; vec3 t0 = (vec3(-1.0, 0.0, -1.0) - ro) * inv; vec3 t1 = (vec3(1.0) - ro) * inv;
  vec3 tlo = min(t0, t1); vec3 thi = max(t0, t1);
  float tn = max(max(tlo.x, tlo.y), max(tlo.z, 0.0)); float tf = min(min(thi.x, thi.y), thi.z);
  // the scene's depth ends the ray: the flame stops at geometry instead of being drawn through or cut along a hard line
  if (uHasDepth > 0.5) {
    float sd = texture2D(uDepth, gl_FragCoord.xy / vec2(textureSize(uDepth, 0))).r;
    float vz0 = -(dot(vRowZ.xyz, ro) + vRowZ.w); float dvz = -dot(vRowZ.xyz, rd);
    if (sd > 0.0 && dvz > 1e-6) tf = min(tf, (sd - vz0) / dvz);
  }
  float wy0 = dot(vRowY.xyz, ro) + vRowY.w; float dwy = dot(vRowY.xyz, rd);
  if (uHasGround > 0.5 && abs(dwy) > 1e-6) { float tg = (uGround - wy0) / dwy; if (dwy < 0.0) tf = min(tf, tg); else tn = max(tn, tg); }
  // tighten to a cone around the plume (its tangent at the nozzle bounds the boundary curve): no samples wasted in the box's empty corners
  float c0 = 1.4 / uWR, c1 = 1.4 * mix(0.633, 0.06, uPressure) * uLenR / uWR;
  float qa = rd.x * rd.x + rd.z * rd.z - c1 * c1 * rd.y * rd.y;
  float qb = 2.0 * (ro.x * rd.x + ro.z * rd.z - c1 * rd.y * (c0 + c1 * ro.y));
  float qc = ro.x * ro.x + ro.z * ro.z - (c0 + c1 * ro.y) * (c0 + c1 * ro.y);
  float disc = qb * qb - 4.0 * qa * qc;
  if (disc > 0.0) {
    float sq = sqrt(disc), r1 = (-qb - sq) / (2.0 * qa), r2 = (-qb + sq) / (2.0 * qa);
    if (qa > 0.0) { tn = max(tn, r1); tf = min(tf, r2); }
    else { float lo = min(r1, r2), hi = max(r1, r2); if (min(tf, lo) - tn > tf - max(tn, hi)) tf = min(tf, lo); else tn = max(tn, hi); }
  } else if (qa > 0.0) discard;
  if (tf <= tn) discard;

  float N = float(uSteps);
  float dt = (tf - tn) / N;
  float ds = length(rd * dt * vScale) / (vScale.y / uLenR);    // step length in this nozzle's radii
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float d = uSpacing * mix(2.4, 1.0, uPressure);               // diamonds stretch as the air thins
  float coreLen = uLenR * mix(0.08, 0.12, uPressure);
  float dVis = smoothstep(0.12, 0.75, uPressure) * smoothstep(0.35, 0.9, uLevel);
  float soft = 0.8 * vScale.y / uLenR;
  vec3 col = vec3(0.0);
  for (int i = 0; i < 64; i++) {
    if (i >= uSteps) break;
    float t = tn + (float(i) + jit) * dt;
    vec3 p = ro + rd * t;
    float z = p.y * uLenR; float rho = length(p.xz) * uWR;
    float b = bnd(z); float q = rho / b;
    if (q > 1.35) continue;
    float gfade = uHasGround > 0.5 ? smoothstep(uGround, uGround + soft, wy0 + dwy * t) : 1.0;
    float tail = smoothstep(1.0, 0.72, p.y);
    // core: the jet's hot inner flow, necking in and out between the shocks
    float ph = 6.2831853 * z / d;
    float rc = (0.74 + 0.2 * cos(ph) * uPressure) * mix(0.75 * b, 1.0, uPressure) * (1.0 - 0.55 * smoothstep(0.0, coreLen * 1.6, z)) + 0.06; // in vacuum the core opens with the plume
    float core = exp(-rho * rho / (rc * rc) * 2.2) * exp(-z / coreLen) * smoothstep(0.0, 0.25, z + 0.05);
    // shock diamonds: lozenges between nodes, a bright Mach disk at each node, each fainter than the last
    float f = z / d - 0.62; float k = floor(f + 0.5); float dz = (f - k) * d;
    float dia = 0.0;
    if (k >= 0.0 && k < uDiamonds) {
      float fall = pow(0.8, k);
      float loz = 1.0 - rho / (0.62 * mix(1.6, 1.0, uPressure)) - abs(dz) / (0.5 * d);
      float disk = exp(-dz * dz / 0.1) * exp(-rho * rho * 3.0);
      dia = (smoothstep(0.0, 0.6, loz) * (dz > 0.0 ? 1.0 : 0.5) * 1.2 + disk * 1.6) * fall * dVis;
    }
    // outer flame: turbulent, scrolling downstream, cooling from yellow to red along the plume
    vec3 np = vec3(p.x * uWR, z, p.z * uWR);
    float n = fbm(np * vec3(0.6, 0.2, 0.6) - vec3(0.0, uTime * 2.8 + vSeed * 13.0, 0.0));
    float n2 = noise(np * vec3(1.6, 0.6, 1.6) - vec3(0.0, uTime * 6.0, 0.0));
    float edge = (1.0 - q) * 1.3 + (n - 0.5) * 0.8 + (n2 - 0.5) * 0.3;
    float flame = smoothstep(0.0, 0.8, edge) * smoothstep(1.35, 1.0, q) * (1.0 - smoothstep(uLenR * 0.2, uLenR, z)) / (1.0 + mix(0.05 * b * b, 0.12 * b, uPressure)) * tail; // thins as it spreads
    vec3 fc = mix(uFlame, uTail, smoothstep(0.0, uLenR * 0.65, z));
    fc = mix(fc * 1.5 + vec3(0.3), fc, smoothstep(0.0, 4.0, z));
    vec3 e = uCore * core * 7.0 + uDiamond * dia * 5.0 + fc * flame * 1.0 * (0.25 + 1.5 * n * n);
    col += e * ds * gfade;
  }
  float flick = uFlick * (1.0 + 0.07 * sin(uTime * 41.0 + vSeed * 9.0) + 0.05 * sin(uTime * 23.0 + vSeed * 3.0));
  col *= uIntensity * uLevel * flick;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      col *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      col *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// a blackbody colour (Kelvin) in linear RGB
export function kelvinColor(k, out = new THREE.Color()) {
  const t = k / 100; const c = (v) => Math.min(255, Math.max(0, v)) / 255;
  const r = t <= 66 ? 1 : c(329.7 * Math.pow(t - 60, -0.1332));
  const g = t <= 66 ? c(99.47 * Math.log(t) - 161.12) : c(288.12 * Math.pow(t - 60, -0.0755));
  const b = t >= 66 ? 1 : t <= 19 ? 0 : c(138.52 * Math.log(t - 10) - 305.04);
  return out.setRGB(r, g, b, THREE.SRGBColorSpace);
}

export function createExhaust(opts = {}) {
  const o = { engines: [{}], fuel: 'kerosene', throttle: 1, ambientPressure: 1, length: 40, diamonds: 5, diamondSpacing: 2.4, intensity: 1, speed: 0, ramp: 0.7,
    lights: 1, ground: null, depthTexture: null, steps: 40, seed: 1, ...opts };
  const parent = o.parent || o.scene;
  if (!parent) throw new Error('createExhaust needs { scene } or { parent }');
  const fuel = FUELS[o.fuel] || FUELS.kerosene;
  const col = (v, d) => (v ? new THREE.Color(v) : new THREE.Color().fromArray(d));
  const engines = o.engines.map((e) => ({ position: (e.position || new THREE.Vector3()).clone(), direction: (e.direction || new THREE.Vector3(0, -1, 0)).clone().normalize(), radius: e.radius ?? 0.5 }));
  const R = engines.reduce((s, e) => s + e.radius, 0) / engines.length; // shader radius unit: the mean nozzle (scale differences go into the instance matrix)

  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uLevel: { value: 0 }, uPressure: { value: 1 }, uLenR: { value: o.length }, uWR: { value: 2 }, uSpacing: { value: o.diamondSpacing },
    uDiamonds: { value: o.diamonds }, uIntensity: { value: o.intensity * Math.pow(engines.length, -0.35) }, uFlick: { value: 1 }, uGround: { value: o.ground ?? 0 }, uHasGround: { value: o.ground == null ? 0 : 1 },
    uHasDepth: { value: o.depthTexture ? 1 : 0 }, uDepth: { value: o.depthTexture }, uSteps: { value: Math.min(64, o.steps) },
    uCore: { value: col(o.coreColor, fuel.core) }, uFlame: { value: col(o.flameColor, fuel.flame) }, uTail: { value: col(o.tailColor, fuel.tail) }, uDiamond: { value: col(o.diamondColor, fuel.diamond) },
  }]);
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
  const geo = new THREE.BoxGeometry(2, 1, 2).translate(0, 0.5, 0);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(engines.map((_, i) => ((i * 0.618 + o.seed * 0.37) % 1) * 10)), 1));
  const mesh = new THREE.InstancedMesh(geo, mat, engines.length);
  mesh.name = 'lens-exhaust'; mesh.frustumCulled = false; mesh.renderOrder = 20; // between smoke.js's far and near layers
  const group = new THREE.Group(); group.name = 'lens-exhaust-group'; group.add(mesh); parent.add(group);

  // lights: centred on the cluster, a little downstream; the second (if any) further down the plume
  const centre = engines.reduce((s, e) => s.add(e.position), new THREE.Vector3()).divideScalar(engines.length);
  const axis = engines.reduce((s, e) => s.add(e.direction), new THREE.Vector3()).normalize();
  const area = engines.reduce((s, e) => s + e.radius * e.radius, 0);
  const lightI = o.lightIntensity ?? 5000 * area * fuel.glow;
  const lightColor = kelvinColor(o.colorTemperature ?? fuel.k).lerp(new THREE.Color(1, 1, 1), 0.3); // a bright flame reads warm-white, not deep red
  const lights = [];
  for (let i = 0; i < Math.min(2, o.lights); i++) {
    const l = new THREE.PointLight(lightColor, 0, 0, 2);
    l.position.copy(centre).addScaledVector(axis, R * (i ? 14 : 4));
    l.name = 'lens-exhaust-light'; group.add(l); lights.push(l);
  }

  const q = new THREE.Quaternion(), s = new THREE.Vector3(), m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), inv = new THREE.Matrix4(), cl = new THREE.Vector3();
  let lastKey = '';
  function layout(lenR, p) {
    const W = bound(lenR, p) + 0.5;
    uniforms.uLenR.value = lenR; uniforms.uWR.value = W;
    engines.forEach((e, i) => {
      q.setFromUnitVectors(up, e.direction);
      m.compose(e.position, q, s.set(W * e.radius, lenR * e.radius, W * e.radius));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  let time = 0;
  const api = {
    group, mesh, lights, throttle: o.throttle, ambientPressure: o.ambientPressure, speed: o.speed, length: o.length, level: 0,
    glow: { position: new THREE.Vector3(), color: lightColor.clone(), intensity: 0 },
    get depthTexture() { return uniforms.uDepth.value; },
    set depthTexture(t) { uniforms.uDepth.value = t || null; uniforms.uHasDepth.value = t ? 1 : 0; },
    snap() { api.level = THREE.MathUtils.clamp(api.throttle, 0, 1); return api; },
    update(dt, camera) {
      time += dt;
      const target = THREE.MathUtils.clamp(api.throttle, 0, 1);
      const rate = dt / Math.max(0.01, o.ramp);
      api.level += THREE.MathUtils.clamp(target - api.level, -rate * 2.5, rate);
      const lv = api.level;
      mesh.visible = lv > 0.002;
      const p = THREE.MathUtils.clamp(api.ambientPressure, 0, 1);
      // ignition sputter at low level, a steady shimmer at full
      const sp = (1 - THREE.MathUtils.smoothstep(lv, 0.2, 0.85));
      const flick = 1 + 0.06 * Math.sin(time * 31) * Math.sin(time * 7.3) + sp * 0.45 * (Math.sin(time * 53) * 0.5 + Math.sin(time * 17.7) * 0.5);
      const lenR = api.length * (0.3 + 0.7 * lv) * (1 + Math.min(1, api.speed / 600)) * (1 + 0.7 * (1 - p));
      const key = lenR.toFixed(2) + p.toFixed(3);
      if (key !== lastKey) { layout(lenR, p); lastKey = key; }
      uniforms.uTime.value = time; uniforms.uLevel.value = lv; uniforms.uPressure.value = p; uniforms.uFlick.value = flick;
      lights.forEach((l, i) => { l.intensity = lightI * lv * flick * (i ? 0.5 : 1) * (0.6 + 0.4 * p); });
      mesh.updateWorldMatrix(true, false);
      api.glow.position.copy(centre).addScaledVector(axis, R * 5).applyMatrix4(group.matrixWorld);
      api.glow.intensity = lightI * lv * flick * (lights.length > 1 ? 1.5 : 1);
      // the box is drawn by its front faces (correct depth against the vehicle); when the camera is inside a plume its back faces are drawn instead
      let inside = false;
      if (camera) {
        for (let i = 0; i < engines.length && !inside; i++) {
          mesh.getMatrixAt(i, m); inv.multiplyMatrices(mesh.matrixWorld, m).invert();
          cl.copy(camera.position).applyMatrix4(inv);
          inside = Math.abs(cl.x) < 1.02 && Math.abs(cl.z) < 1.02 && cl.y > -0.02 && cl.y < 1.02;
        }
      }
      const side = inside ? THREE.BackSide : THREE.FrontSide;
      mat.side = side;
    },
    dispose() { parent.remove(group); geo.dispose(); mat.dispose(); lights.forEach((l) => l.dispose()); },
  };
  return api;
}
