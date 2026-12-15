/**
 * lens-graphics/particles.js: game-ready particle effects (fire, smoke, sparks, dust, spray, mist, embers, explosion, magic), for three.js r160 and later.
 *
 * Each effect is one or more instanced billboard layers that move on the GPU (position from birth time, velocity, gravity, drag, wind and turbulence: the CPU only
 * writes the few particles born each frame), with soft procedural sprites drawn to a canvas, colour and size over life, HDR colours that bloom, additive or alpha
 * blending, sparks stretched along their motion, and soft edges where they meet the ground when given the scene's depth. Hundreds of emitters stay cheap.
 *
 *   import { createParticles } from 'lens-graphics/particles.js';
 *   const fire = createParticles({ scene, preset: 'fire', position: [0, 0, 0] });
 *   const boom = createParticles({ scene, preset: 'explosion', position: [8, 1, 0], depthTexture: post.depthTexture });   // post from post.js: soft edges
 *   // every frame:
 *   fire.update(dt, camera); boom.update(dt, camera);
 *   boom.burst();                 // fire a one-shot effect again (or add n particles to a running one: fire.burst(30))
 *   fire.moveTo(torch.position);  // the emitter follows; live particles stay where they were born (trails)
 *
 * Options (all optional except scene): preset ('fire' | 'smoke' | 'sparks' | 'dust' | 'spray' | 'mist' | 'embers' | 'explosion' | 'magic', 'fire'),
 * position ([x,y,z] or Vector3, origin), direction (the emission axis, [0,1,0]; spray points this way), scale (size, speed and spread together, 1),
 * rate (multiplies the preset's particles per second, 1), color (a tint multiplied in, [r,g,b], white), wind ([x,y,z] m/s the air moves, [0,0,0]),
 * depthTexture (post.depthTexture: soft edges against the scene), emitting (true; one-shot presets burst once on creation instead), light (smoke brightness on top of the
 * scene's own light, which is read from its ambient, hemisphere and sun lights, 1).
 * Returned: { object (Group in the scene), update(dt, camera), burst(n?), moveTo(v), setEmitting(on), setWind(v), dispose() }.
 *
 * API: createParticles({ scene (required), preset: 'fire' | 'smoke' | 'sparks' | 'dust' | 'spray' | 'mist' | 'embers' | 'explosion' | 'magic', position: [x, y, z],
 *   direction: [0, 1, 0], scale: 1, rate: 1, color: [r, g, b], wind: [x, y, z], depthTexture, emitting: true }) ->
 *   { object (Group), update(dt, camera) (every frame), burst(n?), moveTo(v), setEmitting(on), setWind(v), dispose() }
 */
import * as THREE from 'three';

// ---- the sprite atlas: 4x2 cells drawn once and shared by every emitter -------------------------------------------------------------------
// 0 glow, 1 smoke A, 2 smoke B, 3 flame, 4 hot dot, 5 star, 6 ring, 7 droplet
let ATLAS = null;
function atlas() {
  if (ATLAS) return ATLAS;
  const C = 128, cv = document.createElement('canvas'); cv.width = C * 4; cv.height = C * 2;
  const g = cv.getContext('2d');
  const cell = (i, draw) => { g.save(); g.translate((i % 4) * C + C / 2, Math.floor(i / 4) * C + C / 2); draw(); g.restore(); };
  const radial = (r, stops) => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); for (const [t, a] of stops) gr.addColorStop(t, `rgba(255,255,255,${a})`); g.fillStyle = gr; g.fillRect(-C / 2, -C / 2, C, C); };
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // billowy puffs, per pixel: a round falloff eaten by fractal noise (alpha), with the noise's own light and shade in rgb
  const vnoise = (() => { const P = new Float32Array(64 * 64).map(() => rnd()); const at = (x, y) => P[(y & 63) * 64 + (x & 63)];
    return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v; }; })();
  const fbm = (x, y) => { let a = 0.5, t = 0; for (let k = 0; k < 5; k++) { t += a * vnoise(x, y); x *= 2.03; y *= 2.03; a *= 0.5; } return t; };
  const noiseCell = (i, ox, sharp, squash) => { const img = g.createImageData(C, C);
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const u = (x / C - 0.5) * 2, v = (y / C - 0.5) * 2 * squash, r = Math.sqrt(u * u + v * v);
      const n = fbm(x / 22 + ox, y / 22 + ox * 1.7), n2 = fbm(x / 11 + ox + 9, y / 11 - ox);
      const d = Math.max(0, 1 - r * r) * (0.35 + n * 1.3) - 0.28;
      const a = Math.min(1, Math.max(0, d * sharp)) * Math.max(0, 1 - r);
      const k = (y * C + x) * 4, sh = Math.min(1, 0.55 + 0.6 * n2 - 0.25 * v);
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 255 * sh; img.data[k + 3] = 255 * Math.pow(a, 0.8);
    }
    g.putImageData(img, (i % 4) * C, Math.floor(i / 4) * C); };
  cell(0, () => radial(C * 0.5, [[0, 1], [0.15, 0.75], [0.45, 0.22], [1, 0]]));
  noiseCell(1, 3.1, 2.2, 1); noiseCell(2, 11.7, 1.6, 1);
  cell(3, () => { g.scale(0.62, 1); for (let k = 0; k < 6; k++) { g.save(); g.translate((rnd() - 0.5) * 18, 14 - k * 8); radial(C * (0.36 - k * 0.035), [[0, 0.5], [0.5, 0.25], [1, 0]]); g.restore(); } });
  cell(4, () => radial(C * 0.5, [[0, 1], [0.25, 0.9], [0.6, 0.25], [1, 0]]));
  cell(5, () => { radial(C * 0.18, [[0, 1], [1, 0]]);
    const ray = (ang, len, w) => { g.save(); g.rotate(ang); const gr = g.createLinearGradient(-len, 0, len, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, len, w, 0, 0, 6.283); g.fill(); g.restore(); };
    ray(0, C * 0.48, 2.5); ray(Math.PI / 2, C * 0.48, 2.5); ray(Math.PI / 4, C * 0.26, 1.6); ray(-Math.PI / 4, C * 0.26, 1.6); });
  cell(6, () => radial(C * 0.5, [[0, 0], [0.62, 0], [0.8, 0.8], [0.9, 0.3], [1, 0]]));
  cell(7, () => { radial(C * 0.42, [[0, 0.95], [0.55, 0.7], [0.8, 0.2], [1, 0]]); g.translate(-C * 0.1, -C * 0.12); radial(C * 0.12, [[0, 0.6], [1, 0]]); });
  ATLAS = new THREE.CanvasTexture(cv); ATLAS.generateMipmaps = true; ATLAS.minFilter = THREE.LinearMipmapLinearFilter;
  return ATLAS;
}

// ---- presets: layers drawn in order. colours are linear HDR with alpha; >1 glows under bloom. units: metres, seconds -------------------------
// life [min,max], speed [min,max], cone (radians around direction), area (spawn ellipsoid radii), offset, gravity, drag (1/s), turb (m), size [birth, mid, death],
// sizeVar (0..1), spin (rad/s), rot0 (spread of the starting angle), stretch (velocity streaks), cells [first, count], add (additive), colors [[t, r,g,b,a], ...] (up to 4)
const L = (o) => ({ rate: 0, burst: 0, life: [1, 2], speed: [0.5, 1], cone: 0.3, area: [0, 0, 0], offset: [0, 0, 0], gravity: [0, 0, 0], drag: 0, turb: 0, size: [1, 1, 1], sizeVar: 0.3, spin: 0.5, rot0: 6.2831, stretch: 0, cells: [0, 1], add: false, lit: 0, soft: 0.5, max: 0, ...o });
const PRESETS = {
  fire: [
    L({ rate: 10, life: [2.5, 4], speed: [0.6, 1.1], cone: 0.25, area: [0.3, 0, 0.3], offset: [0, 0.9, 0], gravity: [0, 0.5, 0], drag: 0.6, turb: 0.35, size: [0.7, 1.8, 3.2], cells: [1, 2], lit: 1, colors: [[0, 0.05, 0.045, 0.04, 0], [0.2, 0.06, 0.055, 0.05, 0.55], [1, 0.12, 0.115, 0.11, 0]] }),
    L({ rate: 90, life: [0.6, 1.15], speed: [0.6, 1.5], cone: 0.2, area: [0.38, 0.05, 0.38], gravity: [0, 2.6, 0], drag: 1.4, turb: 0.14, size: [1.15, 0.95, 0.2], sizeVar: 0.35, spin: 0.6, rot0: 0.6, cells: [3, 1], add: true, soft: 0.3,
      colors: [[0, 2.6, 1.6, 0.6, 0], [0.12, 5.5, 2.0, 0.45, 0.9], [0.55, 3.0, 0.65, 0.1, 0.55], [1, 0.4, 0.06, 0.01, 0]] }),
    L({ rate: 8, life: [1.2, 2.6], speed: [1.0, 2.4], cone: 0.35, area: [0.3, 0, 0.3], offset: [0, 0.4, 0], gravity: [0, 0.6, 0], drag: 0.5, turb: 0.5, size: [0.05, 0.04, 0.02], sizeVar: 0.4, stretch: 0.6, cells: [4, 1], add: true,
      colors: [[0, 9, 4, 1, 1], [0.6, 6, 1.6, 0.25, 0.9], [1, 2, 0.3, 0.05, 0]] }),
  ],
  smoke: [
    L({ rate: 16, life: [5, 8], speed: [0.5, 1.0], cone: 0.25, area: [0.35, 0.1, 0.35], gravity: [0, 0.5, 0], drag: 0.35, turb: 0.45, size: [0.7, 2.0, 3.6], spin: 0.3, cells: [1, 2], lit: 1,
      colors: [[0, 0.3, 0.3, 0.31, 0], [0.08, 0.28, 0.28, 0.29, 0.7], [0.55, 0.34, 0.34, 0.35, 0.4], [1, 0.4, 0.4, 0.41, 0]] }),
  ],
  sparks: [
    L({ rate: 45, life: [0.5, 1.2], speed: [4, 9], cone: 0.65, area: [0.05, 0.05, 0.05], gravity: [0, -9.8, 0], drag: 0.35, size: [0.055, 0.045, 0.02], sizeVar: 0.4, stretch: 1.6, cells: [4, 1], add: true,
      colors: [[0, 12, 7, 2.5, 1], [0.35, 8, 2.8, 0.5, 1], [1, 2, 0.3, 0.05, 0]] }),
    L({ rate: 6, life: [0.08, 0.16], speed: [0, 0], size: [0.6, 0.8, 0.9], cells: [0, 1], add: true, colors: [[0, 6, 3.5, 1.2, 0.8], [1, 3, 1, 0.2, 0]] }),
  ],
  dust: [
    L({ rate: 8, life: [1.6, 2.8], speed: [0.25, 0.8], cone: 1.4, area: [1.2, 0.05, 1.2], offset: [0, 0.12, 0], gravity: [0, -0.1, 0], drag: 0.9, turb: 0.35, size: [0.16, 0.34, 0.54], spin: 0.3, cells: [1, 2], lit: 0.4,
      colors: [[0, 0.78, 0.72, 0.62, 0], [0.2, 0.76, 0.7, 0.6, 0.055], [1, 0.8, 0.74, 0.65, 0]] }),
    L({ rate: 14, life: [5, 9], speed: [0.05, 0.2], cone: 3.14, area: [3, 1.5, 3], offset: [0, 1.5, 0], turb: 0.4, size: [0.02, 0.03, 0.02], sizeVar: 0.5, cells: [4, 1], add: true, colors: [[0, 1.4, 1.25, 1, 0], [0.3, 1.4, 1.25, 1, 0.7], [1, 1.4, 1.25, 1, 0]] }),
  ],
  spray: [
    L({ rate: 160, life: [0.7, 1.3], speed: [6, 9], cone: 0.09, area: [0.05, 0.05, 0.05], gravity: [0, -9.8, 0], drag: 0.35, size: [0.05, 0.07, 0.09], sizeVar: 0.5, stretch: 0.9, cells: [7, 1], lit: 1,
      colors: [[0, 0.85, 0.92, 1, 0.75], [0.8, 0.85, 0.92, 1, 0.55], [1, 0.85, 0.92, 1, 0]] }),
    L({ rate: 24, life: [1.0, 2.0], speed: [4, 7], cone: 0.14, area: [0.1, 0.1, 0.1], gravity: [0, -5, 0], drag: 1.2, turb: 0.3, size: [0.3, 1.2, 2.2], cells: [0, 1], lit: 1, colors: [[0, 0.9, 0.95, 1, 0], [0.3, 0.9, 0.95, 1, 0.16], [1, 0.9, 0.95, 1, 0]] }),
  ],
  mist: [
    L({ rate: 3, life: [9, 14], speed: [0.1, 0.3], cone: 1.5, area: [7, 0.4, 7], offset: [0, 0.8, 0], turb: 0.6, size: [4, 7, 9], spin: 0.05, cells: [2, 1], lit: 1, max: 48,
      colors: [[0, 0.85, 0.88, 0.92, 0], [0.4, 0.85, 0.88, 0.92, 0.2], [1, 0.85, 0.88, 0.92, 0]] }),
  ],
  embers: [
    L({ rate: 14, life: [2, 4], speed: [0.5, 1.6], cone: 0.5, area: [0.6, 0.1, 0.6], gravity: [0, 0.45, 0], drag: 0.4, turb: 0.7, size: [0.05, 0.045, 0.02], sizeVar: 0.5, stretch: 0.25, cells: [4, 1], add: true,
      colors: [[0, 7, 2.6, 0.5, 0], [0.1, 7, 2.6, 0.5, 1], [0.7, 3.5, 0.8, 0.1, 0.8], [1, 1, 0.15, 0.02, 0]] }),
  ],
  explosion: [
    L({ burst: 26, life: [3, 5.5], speed: [1.5, 4.5], cone: 3.14, area: [0.6, 0.6, 0.6], gravity: [0, 0.7, 0], drag: 1.4, turb: 0.5, size: [1.4, 4.0, 6.5], spin: 0.3, cells: [1, 2], lit: 1,
      colors: [[0, 0.04, 0.035, 0.03, 0], [0.08, 0.05, 0.045, 0.04, 0.85], [1, 0.16, 0.15, 0.14, 0]] }),
    L({ burst: 36, life: [0.5, 1.1], speed: [3, 8], cone: 3.14, area: [0.4, 0.4, 0.4], gravity: [0, 1.5, 0], drag: 3.2, turb: 0.2, size: [1.3, 2.6, 3.2], spin: 1, cells: [1, 2], add: true,
      colors: [[0, 5, 2.6, 0.8, 0.9], [0.25, 3.6, 1.2, 0.22, 0.75], [0.7, 1.0, 0.22, 0.03, 0.35], [1, 0.15, 0.03, 0.01, 0]] }),
    L({ burst: 90, life: [0.7, 1.7], speed: [9, 22], cone: 3.14, gravity: [0, -9.8, 0], drag: 1.0, size: [0.07, 0.05, 0.02], sizeVar: 0.5, stretch: 1.4, cells: [4, 1], add: true,
      colors: [[0, 14, 8, 3, 1], [0.4, 8, 2.6, 0.5, 1], [1, 2, 0.3, 0.05, 0]] }),
    L({ burst: 2, life: [0.16, 0.26], speed: [0, 0], size: [3, 8, 10], cells: [0, 1], add: true, soft: 2, colors: [[0, 14, 9, 5, 1], [1, 4, 1.4, 0.4, 0]] }),
    L({ burst: 1, life: [0.45, 0.45], speed: [0, 0], size: [1, 7, 12], sizeVar: 0, spin: 0, cells: [6, 1], add: true, colors: [[0, 1.6, 1.15, 0.75, 0.5], [1, 0.5, 0.3, 0.15, 0]] }),
  ],
  magic: [
    L({ rate: 55, life: [1, 1.9], speed: [0.6, 1.5], cone: 1.2, area: [0.7, 0.05, 0.7], gravity: [0, 1.2, 0], drag: 0.8, turb: 0.45, size: [0.4, 0.3, 0.04], sizeVar: 0.5, spin: 2, cells: [5, 1], add: true,
      colors: [[0, 2.4, 1.0, 6, 0], [0.15, 2.0, 1.0, 6, 1], [0.6, 0.6, 2.6, 5, 0.8], [1, 0.4, 1.2, 4, 0]] }),
    L({ rate: 20, life: [0.8, 1.4], speed: [0.2, 0.6], cone: 0.6, area: [0.5, 0.05, 0.5], gravity: [0, 0.8, 0], drag: 0.5, turb: 0.3, size: [0.6, 0.9, 0.3], cells: [0, 1], add: true, colors: [[0, 0.5, 0.25, 1.6, 0], [0.3, 0.45, 0.3, 1.6, 0.5], [1, 0.2, 0.4, 1.2, 0]] }),
  ],
};

const VERT = /* glsl */`
attribute vec4 aP0B;   // birth position, birth time
attribute vec4 aV0L;   // birth velocity, lifetime
attribute vec4 aRnd;   // four randoms
uniform float uTime, uDrag, uTurb, uSpin, uRot0, uStretch, uSizeVar, uLit;
uniform vec3 uAccel, uWind, uSize;
uniform vec4 uColT; uniform vec4 uC0, uC1, uC2, uC3;
uniform vec2 uCells;
varying vec4 vColor; varying vec2 vUv; varying float vViewZ; varying float vShade; varying float vNear;
#include <fog_pars_vertex>
void main() {
  float t = uTime - aP0B.w, life = aV0L.w;
  if (t < 0.0 || t > life || life <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float a = t / life;
  vec3 p, v;
  if (uDrag > 0.001) {                     // dv/dt = g + k (wind - v): exact, no simulation needed
    vec3 term = (uAccel + uDrag * uWind) / uDrag;
    float e = exp(-uDrag * t);
    p = aP0B.xyz + term * t + (aV0L.xyz - term) * (1.0 - e) / uDrag;
    v = term + (aV0L.xyz - term) * e;
  } else {
    p = aP0B.xyz + (aV0L.xyz + uWind * 0.3) * t + 0.5 * uAccel * t * t;
    v = aV0L.xyz + uAccel * t;
  }
  vec3 ph = aRnd.xyz * 6.2831;
  p += uTurb * min(t, 1.5) * vec3(sin(t * 1.7 + ph.x) + 0.5 * sin(t * 3.9 + ph.y), 0.6 * sin(t * 1.3 + ph.y), sin(t * 1.9 + ph.z) + 0.5 * sin(t * 4.3 + ph.x));
  float s = (a < 0.5 ? mix(uSize.x, uSize.y, smoothstep(0.0, 0.5, a)) : mix(uSize.y, uSize.z, smoothstep(0.5, 1.0, a))) * (1.0 + uSizeVar * (aRnd.w * 2.0 - 1.0));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vec2 c = position.xy;
  vShade = c.y + 0.5;
  if (uStretch > 0.0) {                    // streaks: long along the motion seen on screen
    vec2 vv = (viewMatrix * vec4(v, 0.0)).xy;
    float len = length(vv);
    vec2 ax = len > 1e-4 ? vv / len : vec2(0.0, 1.0);
    c.y *= 1.0 + uStretch * len;
    c = vec2(ax.y * c.x + ax.x * c.y, -ax.x * c.x + ax.y * c.y);
  } else {
    float r = (aRnd.x - 0.5) * uRot0 + uSpin * (aRnd.y - 0.5) * 2.0 * t;
    float cs = cos(r), sn = sin(r);
    c = vec2(cs * c.x - sn * c.y, sn * c.x + cs * c.y);
  }
  mv.xy += c * s;
  gl_Position = projectionMatrix * mv;
  vViewZ = -mv.z;
  vNear = max(1.2, abs(s) * 1.6);
  vec4 col = a < uColT.y ? mix(uC0, uC1, (a - uColT.x) / max(uColT.y - uColT.x, 1e-4))
           : a < uColT.z ? mix(uC1, uC2, (a - uColT.y) / max(uColT.z - uColT.y, 1e-4))
           :               mix(uC2, uC3, (a - uColT.z) / max(uColT.w - uColT.z, 1e-4));
  vColor = col;
  float cell = uCells.x + floor(aRnd.z * uCells.y * 0.999);
  vUv = (vec2(mod(cell, 4.0), 1.0 - floor(cell / 4.0)) + position.xy + 0.5) * vec2(0.25, 0.5);
  vec3 transformed = p; vec4 mvPosition = mv;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */`
uniform sampler2D uMap;
uniform vec3 uTint; uniform float uLit, uSoft;
#ifdef SOFT
uniform sampler2D tDepth;
#endif
varying vec4 vColor; varying vec2 vUv; varying float vViewZ; varying float vShade; varying float vNear;
#include <fog_pars_fragment>
void main() {
  vec4 tex = texture2D(uMap, vUv);
  float alpha = vColor.a * tex.a;
  vec3 col = vColor.rgb * uTint;
  col *= mix(0.35 + 0.65 * tex.r * tex.r, mix(0.55, 1.25, vShade) * (0.7 + 0.6 * tex.r), uLit);   // the sprite's own detail; smoke is also lit from above
  #ifdef SOFT
  float scene = texture2D(tDepth, gl_FragCoord.xy / vec2(textureSize(tDepth, 0))).r;
  alpha *= clamp((scene - vViewZ) / uSoft, 0.0, 1.0);
  #endif
  alpha *= smoothstep(0.35, vNear, vViewZ);        // large billboards fade cleanly well before filling the camera lens
  if (alpha < 0.002) discard;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float fogF = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    #ifdef ADDITIVE
      col *= 1.0 - fogF;
    #else
      col = mix(col, fogColor, fogF);
    #endif
  #endif
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// the light falling on smoke: a cheap estimate from the scene's ambient, hemisphere and directional lights, shared per scene and refreshed 4 times a second
const AMBIENT = new WeakMap();
function sceneLight(scene, now) {
  let e = AMBIENT.get(scene);
  if (!e) { e = { at: -1, c: new THREE.Color() }; AMBIENT.set(scene, e); }
  if (now - e.at < 0.25) return e.c;
  e.at = now; e.c.setRGB(0, 0, 0);
  scene.traverseVisible((l) => {
    if (!l.isLight) return;
    if (l.isAmbientLight) e.c.r += l.color.r * l.intensity, e.c.g += l.color.g * l.intensity, e.c.b += l.color.b * l.intensity;
    else if (l.isHemisphereLight) { const k = l.intensity * 0.5; e.c.r += (l.color.r + l.groundColor.r) * k; e.c.g += (l.color.g + l.groundColor.g) * k; e.c.b += (l.color.b + l.groundColor.b) * k; }
    else if (l.isDirectionalLight) { const k = l.intensity * 0.45; e.c.r += l.color.r * k; e.c.g += l.color.g * k; e.c.b += l.color.b * k; }
  });
  return e.c;
}

const v3 = (v, d) => (v === undefined ? new THREE.Vector3(...d) : v.isVector3 ? v.clone() : new THREE.Vector3(...v));

export function createParticles(opts = {}) {
  const o = { preset: 'fire', scale: 1, rate: 1, emitting: true, light: 1, ...opts };
  const { scene } = o;
  if (!scene) throw new Error('createParticles needs { scene }');
  const layersDef = PRESETS[o.preset];
  if (!layersDef) throw new Error(`createParticles: unknown preset "${o.preset}" (${Object.keys(PRESETS).join(', ')})`);
  const pos = v3(Array.isArray(o.position) && o.position.length === 2 ? [o.position[0], 0, o.position[1]] : o.position, [0, 0, 0]); // [x, z]: at y 0
  const axis = v3(o.direction, [0, 1, 0]).normalize();
  const wind = v3(o.wind, [0, 0, 0]);
  const tint = new THREE.Color(...(Array.isArray(o.color) ? o.color : o.color ? [o.color.r, o.color.g, o.color.b] : [1, 1, 1]));
  const S = o.scale;
  const group = new THREE.Group(); group.name = `lens-particles-${o.preset}`; scene.add(group);
  const quad = new THREE.PlaneGeometry(1, 1);
  const rot = new THREE.Quaternion();
  let time = 0, emitting = o.emitting;
  const oneShot = layersDef.every((d) => d.rate === 0);

  const layers = layersDef.map((d, i) => {
    const rate = d.rate * o.rate;
    const max = d.max || Math.max(16, Math.ceil(rate * d.life[1] * 1.15) + d.burst * 2 + 8);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index; geo.setAttribute('position', quad.getAttribute('position'));
    const mk = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const aP = mk(), aV = mk(), aR = mk();
    geo.setAttribute('aP0B', aP); geo.setAttribute('aV0L', aV); geo.setAttribute('aRnd', aR);
    geo.instanceCount = max;
    for (let k = 0; k < max; k++) aV.array[k * 4 + 3] = -1; // dead
    const cs = d.colors.slice(0, 4); while (cs.length < 4) cs.push(cs[cs.length - 1]);
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uDrag: { value: d.drag }, uTurb: { value: d.turb * S }, uSpin: { value: d.spin }, uRot0: { value: d.rot0 }, uStretch: { value: d.stretch }, uSizeVar: { value: d.sizeVar },
      uAccel: { value: new THREE.Vector3(...d.gravity).multiplyScalar(S) }, uWind: { value: wind }, uSize: { value: new THREE.Vector3(...d.size).multiplyScalar(S) },
      uColT: { value: new THREE.Vector4(cs[0][0], cs[1][0], cs[2][0], cs[3][0] || 1) },
      uC0: { value: new THREE.Vector4(...cs[0].slice(1)) }, uC1: { value: new THREE.Vector4(...cs[1].slice(1)) }, uC2: { value: new THREE.Vector4(...cs[2].slice(1)) }, uC3: { value: new THREE.Vector4(...cs[3].slice(1)) },
      uCells: { value: new THREE.Vector2(...d.cells) }, uMap: { value: null }, uTint: { value: new THREE.Color() }, uLit: { value: d.lit }, uSoft: { value: d.soft * S }, tDepth: { value: null },
    }]);
    uniforms.uWind.value = wind; uniforms.uMap.value = atlas(); uniforms.uTint.value.copy(tint).multiplyScalar(d.lit ? o.light : 1);
    const defines = {}; if (d.add) defines.ADDITIVE = ''; if (o.depthTexture) { defines.SOFT = ''; uniforms.tDepth.value = o.depthTexture; }
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, defines, transparent: true, depthWrite: false, fog: true,
      blending: d.add ? THREE.AdditiveBlending : THREE.NormalBlending });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10 + i;
    group.add(mesh);
    return { d, max, head: 0, carry: 0, aP, aV, aR, mesh, mat, rate };
  });

  const cos = Math.cos, sin = Math.sin, rand = Math.random, tmp = new THREE.Vector3();
  function spawn(L, n, dt) {
    const { d, max, aP, aV, aR } = L;
    if (n <= 0) return;
    n = Math.min(n, max);
    const start = L.head;
    const cosMax = cos(Math.min(d.cone, Math.PI));
    for (let k = 0; k < n; k++) {
      const s = L.head; L.head = (L.head + 1) % max;
      let x, y, z; do { x = rand() * 2 - 1; y = rand() * 2 - 1; z = rand() * 2 - 1; } while (x * x + y * y + z * z > 1);
      tmp.set(x * d.area[0] + d.offset[0], y * d.area[1] + d.offset[1], z * d.area[2] + d.offset[2]).multiplyScalar(S).applyQuaternion(rot);
      aP.array[s * 4] = pos.x + tmp.x; aP.array[s * 4 + 1] = pos.y + tmp.y; aP.array[s * 4 + 2] = pos.z + tmp.z;
      aP.array[s * 4 + 3] = time - dt * (k / n);   // births spread over the frame: no clumps
      const ct = 1 - rand() * (1 - cosMax), st = Math.sqrt(1 - ct * ct), ph = rand() * 6.2831;
      const sp = (d.speed[0] + rand() * (d.speed[1] - d.speed[0])) * S;
      tmp.set(st * cos(ph), ct, st * sin(ph)).applyQuaternion(rot).multiplyScalar(sp);
      aV.array[s * 4] = tmp.x; aV.array[s * 4 + 1] = tmp.y; aV.array[s * 4 + 2] = tmp.z;
      aV.array[s * 4 + 3] = d.life[0] + rand() * (d.life[1] - d.life[0]);
      aR.array[s * 4] = rand(); aR.array[s * 4 + 1] = rand(); aR.array[s * 4 + 2] = rand(); aR.array[s * 4 + 3] = rand();
    }
    // upload only the slots written (two ranges when the ring wraps)
    for (const a of [aP, aV, aR]) {
      if (start + n <= max) a.addUpdateRange(start * 4, n * 4);
      else { a.addUpdateRange(start * 4, (max - start) * 4); a.addUpdateRange(0, (start + n - max) * 4); }
      a.needsUpdate = true;
    }
  }

  const api = {
    object: group,
    /** Every frame. camera is optional (kept for a uniform API). */
    update(dt) {
      time += dt;
      rot.setFromUnitVectors(tmp.set(0, 1, 0), axis);
      const amb = layers.some((L) => L.d.lit) ? sceneLight(scene, performance.now() / 1000) : null;
      for (const L of layers) {
        L.mat.uniforms.uTime.value = time;
        if (L.d.lit && amb) L.mat.uniforms.uTint.value.copy(tint).multiply(amb).multiplyScalar(o.light);
        if (emitting && L.rate > 0) { L.carry += L.rate * dt; const n = Math.floor(L.carry); L.carry -= n; spawn(L, n, dt); }
      }
    },
    /** One-shot presets fire their full burst again; on others, adds n particles (default: a second's worth) at once. */
    burst(n) {
      rot.setFromUnitVectors(tmp.set(0, 1, 0), axis);
      const top = Math.max(1, ...layers.map((q) => q.rate));
      for (const L of layers) spawn(L, oneShot ? L.d.burst : Math.round(n === undefined ? L.rate : n * L.rate / top), 0);
      return api;
    },
    moveTo(v) { if (Array.isArray(v)) pos.set(...v); else pos.copy(v); return api; },
    setEmitting(on) { emitting = !!on; return api; },
    setWind(v) { if (Array.isArray(v)) wind.set(...v); else wind.copy(v); return api; },
    setDirection(v) { (Array.isArray(v) ? axis.set(...v) : axis.copy(v)).normalize(); return api; },
    dispose() { scene.remove(group); for (const L of layers) { L.mesh.geometry.dispose(); L.mat.dispose(); } quad.dispose(); },
  };
  if (oneShot && emitting) api.burst();
  return api;
}
