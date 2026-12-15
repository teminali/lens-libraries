/**
 * lens-graphics/post.js: a game engine's post-processing stack in one call, for three.js r160 and later.
 *
 * Renders the scene into an HDR buffer, then: ambient occlusion (GTAO at half resolution, SAO on an older three), eye adaptation (auto exposure), sun shafts
 * (screen-space radial blur from the sun), bloom on bright things only, depth of field that focuses on a distance or a target and keeps the foreground sharp,
 * ACES / AgX / Neutral tone mapping in the right colour space, SMAA or FXAA, and a final grade (lift/gamma/gain, contrast, saturation), vignette, film grain and
 * a faint chromatic aberration. Use it in place of renderer.render.
 *
 *   import { createSky } from 'lens-graphics/sky.js';
 *   import { createPost } from 'lens-graphics/post.js';
 *   const sky = createSky({ renderer, scene });
 *   const post = createPost({ renderer, scene, camera, sky, focus: hero });  // 'cinematic' look; with a focus the lens holds the hero sharp, the far blurs
 *   // every frame, instead of renderer.render(scene, camera):
 *   sky.update(dt, camera);
 *   post.render(dt);
 *   post.setFocus(cam);                                         // a number, a camera rig with focusDistance, an object, or () => metres
 *   post.setPreset('stylised');                                  // or 'clean', 'performance'
 *   post.set({ dof: { focus: 8 }, autoExposure: false });        // turn any effect on, off or retune it live
 *
 * Options (all optional except renderer, scene, camera): preset ('cinematic' | 'clean' | 'stylised' | 'performance', 'cinematic'),
 * sky (a createSky object: sun direction and sun colour for the shafts), sunDirection (a Vector3 toward the sun, if no sky), focus (what the depth of field holds
 * sharp, read every frame: a number in metres, an object with focusDistance (camera.js), an Object3D / Vector3 / { position } (distance from the camera), or a
 * function), quality ('auto': starts 'high' and drops to 'medium' then 'low' when the frame rate stays under targetFps, unless a settings.js createQuality is
 * steering; or fix it: 'high' | 'medium' | 'low'), targetFps (50), autoResize (true: follows the window), exposure (the renderer's toneMappingExposure, applied on
 * top of the adaptation), onQualityChange (fn(tier)).
 * Effect options (each preset sets them; pass any to override, false turns one off):
 *   toneMapping ('aces' | 'agx' | 'neutral'), ao (strength 0..1), aoRadius (world units, 0.7: a contact's shade; a person in front of a far floor must not darken it), bloom ({ strength, radius, threshold }: brightness after exposure, 1 = white; open sky needs 5x that, so only the sun glows there),
 *   autoExposure (true in every preset, or { key: 0.18, min: 0.4, max: 2.2, strength: 0.7 (1 = full adaptation; less keeps night darker than day), speedUp: 2.2,
 *   speedDown: 0.9 (per second: into light fast, into dark slowly) }), godRays (strength, 0 = off),
 *   dof (false; 'auto' (cinematic): on when a focus is given; true; or { focus (metres, overrides the focus option), range: 3 (blur grows over focus x range beyond
 *   it), maxblur: 0.006 (of the screen height), near: 0 (how much what is nearer than half the focus may blur: 0 keeps the foreground sharp) }),
 *   grade ({ lift: [r,g,b] 0, gamma: [r,g,b] 1, gain: [r,g,b] 1, saturation: 1, contrast: 1 }), vignette (0..1), grain (0..0.1), chromaticAberration (0..0.005), aa ('smaa' | 'fxaa' | 'none').
 * Quality: registers the knobs 'ao' (half resolution -> lower -> off), 'post' (fewer shaft samples -> no shafts, FXAA, no depth of field) and 'resolution'
 *   (internal pixel ratio 1 -> 0.5) with settings.js createQuality, which then owns the stepping.
 * Returned: { composer, render(dt), setSize(w, h), setPreset(name, overrides?), set(opts), setQuality(tier), setFocus(f), resetExposure() (snap after a cut),
 *   quality (the tier in use), adaptation (1x1 target, adapted log luminance), depthTexture (view distance of the opaque scene, one frame old, for soft particles:
 *   pass it to createParticles), dispose() }.
 *
 * API: createPost({ renderer, scene, camera (required), preset: 'cinematic' | 'clean' | 'stylised' | 'performance' | 'photoreal', sky, focus, dof: false (keep off in play) }) ->
 *   { composer, render(dt) (instead of renderer.render), setSize(w, h), setPreset(name, overrides), set(opts), setQuality(tier), setFocus(f), resetExposure(),
 *   depthTexture (give it to createParticles), dispose() } (createShell makes one: shell.post)
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SAOPass } from 'three/addons/postprocessing/SAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { registerKnob, currentQuality } from './settings.js';

let GTAOPass = null; // newer three only: fall back to SAO when it is missing
try { ({ GTAOPass } = await import('three/addons/postprocessing/GTAOPass.js')); } catch (e) { GTAOPass = null; }

const PRESETS = {
  cinematic: { toneMapping: 'aces', ao: 1, bloom: { strength: 0.45, radius: 0.35, threshold: 1.6 }, godRays: 0.9, dof: 'auto', motionBlur: 0.22, autoExposure: true,
    grade: { lift: [0.0, 0.004, 0.012], gamma: [1, 1, 1.02], gain: [1.04, 1.0, 0.95], saturation: 1.06, contrast: 1.08 }, vignette: 0.34, grain: 0.03, chromaticAberration: 0.0015, aa: 'smaa' },
  photoreal: { toneMapping: 'agx', ao: 0.85, bloom: { strength: 0.16, radius: 0.26, threshold: 2.0 }, godRays: 0.45, dof: false, motionBlur: 0.08, autoExposure: true,
    grade: { lift: [0.0, 0.002, 0.005], gamma: [1, 1, 1], gain: [1.02, 1.0, 0.99], saturation: 1.05, contrast: 1.06 }, vignette: 0.14, grain: 0.005, chromaticAberration: 0, aa: 'smaa' },
  clean: { toneMapping: 'neutral', ao: 0.8, bloom: { strength: 0.25, radius: 0.3, threshold: 2 }, godRays: 0.45, dof: false, motionBlur: 0, autoExposure: true,
    grade: { lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], saturation: 1.0, contrast: 1.02 }, vignette: 0.12, grain: 0, chromaticAberration: 0, aa: 'smaa' },
  stylised: { toneMapping: 'aces', ao: 1, bloom: { strength: 0.6, radius: 0.45, threshold: 1.4 }, godRays: 1.3, dof: false, motionBlur: 0, autoExposure: true,
    grade: { lift: [0.02, 0.0, 0.035], gamma: [1, 1.02, 1], gain: [1.08, 1.02, 0.96], saturation: 1.35, contrast: 1.15 }, vignette: 0.42, grain: 0, chromaticAberration: 0, aa: 'smaa' },
  performance: { toneMapping: 'aces', ao: 0, bloom: { strength: 0.4, radius: 0.35, threshold: 1.6 }, godRays: 0, dof: false, motionBlur: 0, autoExposure: true,
    grade: { lift: [0, 0.003, 0.008], gamma: [1, 1, 1], gain: [1.02, 1, 0.97], saturation: 1.05, contrast: 1.05 }, vignette: 0.25, grain: 0, chromaticAberration: 0, aa: 'fxaa', maxTier: 'low' },
};
// what each tier costs: scene MSAA (only below 1.5 pixels per CSS pixel: on a dense screen SMAA does the edges for a fraction of the cost), AO resolution scale
// (0 = off; half resolution, then denoised, reads the same as full and costs a quarter), shaft samples and resolution scale, internal pixel-ratio cap
const TIERS = {
  high: { msaa: 4, ao: 0.5, aoSamples: 8, rays: 24, raysScale: 0.4, pr: 1.25 },
  medium: { msaa: 0, ao: 0.5, aoSamples: 6, rays: 18, raysScale: 0.35, pr: 1.0 },
  low: { msaa: 0, ao: 0, aoSamples: 6, rays: 14, raysScale: 0.25, pr: 0.85 },
};
const ORDER = ['high', 'medium', 'low'];
const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping };

const QUAD_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const COPY_FRAG = 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }';
// the scene as it enters the chain: a pixel that is no number (a broken material, a point of a mesh without a normal) takes the colour beside it. Every blur after this one would
// spread it: sun shafts drew it out into a black bar across the picture (Monkey King leg 6, 2026-12-14)
const SCENE_FRAG = /* glsl */`
uniform sampler2D tDiffuse; varying vec2 vUv;
bool bad(vec4 c){ return any(isnan(c)) || any(isinf(c)); }
void main(){
  vec4 c = texture2D(tDiffuse, vUv);
  if (bad(c)) {
    vec2 px = 1.0 / vec2(textureSize(tDiffuse, 0)); vec4 sum = vec4(0.0); float n = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec4 q = texture2D(tDiffuse, vUv + vec2(float(x), float(y)) * px); if (!bad(q)) { sum += q; n += 1.0; } }
    c = n > 0.0 ? sum / n : vec4(0.0, 0.0, 0.0, 1.0);
  }
  gl_FragColor = c;
}`;
const LINEAR_DEPTH_FRAG = /* glsl */`
#include <packing>
uniform sampler2D tDepth; uniform float cameraNear, cameraFar; varying vec2 vUv;
void main(){ float d = texture2D(tDepth, vUv).x; gl_FragColor = vec4(-perspectiveDepthToViewZ(d, cameraNear, cameraFar), 0.0, 0.0, 1.0); }`;

// the scene into a HDR target that keeps its depth (AO, shafts and depth of field read it; nothing renders the scene twice), then copied into the chain
class ScenePass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera; this.needsSwap = true;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
    this.copy = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: this.rt.texture } }, vertexShader: QUAD_VERT, fragmentShader: SCENE_FRAG, depthTest: false, depthWrite: false }));
    this.wantDepthCopy = false; this.depthCopy = null; this.lin = null;
  }
  get depthTexture() { return this.rt.depthTexture; }
  linearDepth() { // made on first ask: the last frame's view distance, safe to sample while the scene renders (soft particles)
    if (!this.depthCopy) {
      this.depthCopy = new THREE.WebGLRenderTarget(this.rt.width, this.rt.height, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.lin = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tDepth: { value: this.rt.depthTexture }, cameraNear: { value: 0.1 }, cameraFar: { value: 1000 } }, vertexShader: QUAD_VERT, fragmentShader: LINEAR_DEPTH_FRAG, depthTest: false, depthWrite: false }));
      this.wantDepthCopy = true;
    }
    return this.depthCopy.texture;
  }
  setSamples(n) { if (this.rt.samples !== n) { this.rt.samples = n; this.rt.dispose(); } }
  setSize(w, h) { this.rt.setSize(w, h); if (this.depthCopy) this.depthCopy.setSize(w, h); }
  // with ambient occlusion on, the see-through things (smoke, plumes, rain, spray, glass) are drawn after it by TransparentPass: AO reads the solid depth and darkens
  // whatever covers it, so smoke drawn first was darkened in a hard band where it crossed the ground (lens-graphics smoke.js demo, 2026-11-26)
  sort() {
    const see = [], solid = [];
    this.scene.traverseVisible((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      (m && m.transparent ? see : solid).push(o);
    });
    this.see = see; this.solid = solid;
  }
  render(renderer, writeBuffer) {
    this.see = null;
    if (this.split) { this.sort(); for (const o of this.see) o.visible = false; }
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.camera);
    if (this.split) for (const o of this.see) o.visible = true;
    if (this.wantDepthCopy) {
      const u = this.lin.material.uniforms; u.cameraNear.value = this.camera.near; u.cameraFar.value = this.camera.far;
      renderer.setRenderTarget(this.depthCopy); this.lin.render(renderer);
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.copy.render(renderer);
  }
  dispose() { this.rt.dispose(); this.copy.dispose(); this.copy.material.dispose(); if (this.depthCopy) { this.depthCopy.dispose(); this.lin.dispose(); this.lin.material.dispose(); } }
}

// the see-through things, after ambient occlusion: the occluded picture goes back into the scene target (its depth kept), the transparent objects are drawn over it
// with the solid depth, and the result goes on down the chain (bloom then sees the plume and the glow on the smoke)
class TransparentPass extends Pass {
  constructor(scenePass) {
    super();
    this.scenePass = scenePass; this.needsSwap = true;
    this.back = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null } }, vertexShader: QUAD_VERT, fragmentShader: COPY_FRAG, depthTest: false, depthWrite: false }));
  }
  render(renderer, writeBuffer, readBuffer) {
    const sp = this.scenePass, scene = sp.scene;
    const target = this.renderToScreen ? null : writeBuffer;
    if (!sp.see || !sp.see.length) { this.back.material.uniforms.tDiffuse.value = readBuffer.texture; renderer.setRenderTarget(target); this.back.render(renderer); return; }
    const auto = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate, bg = scene.background;
    renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; scene.background = null;
    renderer.setRenderTarget(sp.rt);
    this.back.material.uniforms.tDiffuse.value = readBuffer.texture; this.back.render(renderer);
    for (const o of sp.solid) o.visible = false;
    renderer.render(scene, sp.camera);
    for (const o of sp.solid) o.visible = true;
    renderer.autoClear = auto; renderer.shadowMap.autoUpdate = shadows; scene.background = bg;
    renderer.setRenderTarget(target); sp.copy.render(renderer);
  }
  dispose() { this.back.dispose(); this.back.material.dispose(); }
}

// sun shafts: bright sky near the sun (masked by depth, so anything in front blocks it), blurred toward the sun twice at low resolution, added back in the sun's colour
const RAYS_MASK = /* glsl */`
uniform sampler2D tDiffuse, tDepth; uniform vec2 uSun; uniform float uAspect; varying vec2 vUv;
void main(){
  float sky = step(0.999999, texture2D(tDepth, vUv).x);
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= min(1.0, 2.0 / max(l, 1e-4));                               // the sun disc is clamped so it cannot swamp the rest
  vec2 v = vUv - uSun; v.x *= uAspect;
  gl_FragColor = vec4(c * sky * (exp(-dot(v, v) * 60.0) + 0.15 * exp(-dot(v, v) * 8.0)), 1.0);   // the sun and its near halo are the source
}`;
const RAYS_BLUR = /* glsl */`
uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uLen; varying vec2 vUv;
void main(){
  vec2 dir = (uSun - vUv) * uLen / float(SAMPLES);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));   // interleaved noise: no banding
  vec2 uv = vUv + dir * j; vec3 acc = vec3(0.0); float w = 1.0, ws = 0.0;
  for (int i = 0; i < SAMPLES; i++) { acc += texture2D(tDiffuse, uv).rgb * w; ws += w; w *= 0.965; uv += dir; }
  gl_FragColor = vec4(acc / ws, 1.0);
}`;
const RAYS_ADD = /* glsl */`
uniform sampler2D tDiffuse, tRays; uniform vec3 uTint; varying vec2 vUv;
void main(){ vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb + texture2D(tRays, vUv).rgb * uTint, c.a); }`;

class GodRaysPass extends Pass {
  constructor(depthTexture) {
    super();
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(1, 1, opt); this.b = new THREE.WebGLRenderTarget(1, 1, opt);
    this.sun = new THREE.Vector2(0.5, 0.5); this.tint = new THREE.Vector3(); this.scale = 0.5; this.samples = 40;
    const m = (frag, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
    this.mask = m(RAYS_MASK, { tDiffuse: { value: null }, tDepth: { value: depthTexture }, uSun: { value: this.sun }, uAspect: { value: 1 } });
    this.blur = m(RAYS_BLUR, { tDiffuse: { value: null }, uSun: { value: this.sun }, uLen: { value: 1 } });
    this.blur.defines = { SAMPLES: this.samples };
    this.add = m(RAYS_ADD, { tDiffuse: { value: null }, tRays: { value: this.b.texture }, uTint: { value: this.tint } });
    this.quad = new FullScreenQuad(null);
  }
  setSamples(n) { if (this.blur.defines.SAMPLES !== n) { this.blur.defines.SAMPLES = n; this.blur.needsUpdate = true; } }
  setSize(w, h) { this.w = w; this.h = h; const s = this.scale; this.a.setSize(Math.max(1, w * s | 0), Math.max(1, h * s | 0)); this.b.setSize(Math.max(1, w * s | 0), Math.max(1, h * s | 0)); this.mask.uniforms.uAspect.value = w / h; }
  render(renderer, writeBuffer, readBuffer) {
    const q = this.quad;
    this.mask.uniforms.tDiffuse.value = readBuffer.texture; q.material = this.mask; renderer.setRenderTarget(this.a); q.render(renderer);
    this.blur.uniforms.tDiffuse.value = this.a.texture; this.blur.uniforms.uLen.value = 0.85; q.material = this.blur; renderer.setRenderTarget(this.b); q.render(renderer);
    this.blur.uniforms.tDiffuse.value = this.b.texture; this.blur.uniforms.uLen.value = 0.22; renderer.setRenderTarget(this.a); q.render(renderer);
    this.add.uniforms.tRays.value = this.a.texture; this.add.uniforms.tDiffuse.value = readBuffer.texture; q.material = this.add;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); q.render(renderer);
  }
  dispose() { this.a.dispose(); this.b.dispose(); this.mask.dispose(); this.blur.dispose(); this.add.dispose(); this.quad.dispose(); }
}

// eye adaptation: the scene's log luminance (centre-weighted) into a small mipmapped target, its 1x1 mip eased over time into a 1x1 target, and the frame
// multiplied by key / adapted luminance (partly: night stays darker than day), all on the GPU (no read back, no stall)
const LUM_FRAG = /* glsl */`
uniform sampler2D tDiffuse; uniform vec2 uTexel; varying vec2 vUv;
float ll(vec2 uv){ float y = dot(texture2D(tDiffuse, uv).rgb, vec3(0.2126, 0.7152, 0.0722)); if (isnan(y) || isinf(y)) y = 1e-4; return log(clamp(y, 1e-4, 6e4)); } // a NaN / inf pixel from any material must not poison the frame's exposure
void main(){
  float l = 0.25 * (ll(vUv + vec2(-0.25, -0.25) * uTexel) + ll(vUv + vec2(0.25, -0.25) * uTexel) + ll(vUv + vec2(-0.25, 0.25) * uTexel) + ll(vUv + vec2(0.25, 0.25) * uTexel));
  float w = 1.0 - 0.65 * smoothstep(0.15, 0.6, length((vUv - 0.5) * vec2(1.4, 1.0)));
  gl_FragColor = vec4(l * w, w, 0.0, 1.0);
}`;
const ADAPT_FRAG = /* glsl */`
uniform sampler2D tLum, tPrev; uniform float uLod, uDt, uUp, uDown, uReset; varying vec2 vUv;
void main(){
  vec2 m = textureLod(tLum, vec2(0.5), uLod).rg;
  float l = m.x / max(m.y, 1e-4), prev = texture2D(tPrev, vec2(0.5)).r;
  float k = 1.0 - exp(-uDt * (l > prev ? uUp : uDown));          // into the light fast, into the dark slowly, like an eye
  gl_FragColor = vec4(uReset > 0.5 ? l : prev + (l - prev) * k, 0.0, 0.0, 1.0);
}`;
const EXPOSE_FRAG = /* glsl */`
uniform sampler2D tDiffuse, tAdapt; uniform float uKey, uMin, uMax, uStrength; varying vec2 vUv;
void main(){
  float e = clamp(pow(uKey / exp(texture2D(tAdapt, vec2(0.5)).r), uStrength), uMin, uMax);
  vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(c.rgb * e, c.a);
}`;
class ExposurePass extends Pass {
  constructor() {
    super();
    this.needsSwap = true; this.dt = 1 / 60; this.reset = true;
    this.lum = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const one = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.adapt = [one(), one()]; this.cur = 0;
    const m = (frag, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
    this.mLum = m(LUM_FRAG, { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 64, 1 / 64) } });
    this.mAdapt = m(ADAPT_FRAG, { tLum: { value: this.lum.texture }, tPrev: { value: null }, uLod: { value: 6 }, uDt: { value: 1 / 60 }, uUp: { value: 2.2 }, uDown: { value: 0.9 }, uReset: { value: 1 } });
    this.mExpose = m(EXPOSE_FRAG, { tDiffuse: { value: null }, tAdapt: { value: null }, uKey: { value: 0.18 }, uMin: { value: 0.4 }, uMax: { value: 2.2 }, uStrength: { value: 0.7 } });
    this.quad = new FullScreenQuad(null);
  }
  set(a) { const u = this.mExpose.uniforms, v = this.mAdapt.uniforms; u.uKey.value = a.key ?? 0.18; u.uMin.value = a.min ?? 0.4; u.uMax.value = a.max ?? 2.2; u.uStrength.value = a.strength ?? 0.7; v.uUp.value = a.speedUp ?? 2.2; v.uDown.value = a.speedDown ?? 0.9; }
  render(renderer, writeBuffer, readBuffer) {
    const q = this.quad;
    this.mLum.uniforms.tDiffuse.value = readBuffer.texture; q.material = this.mLum; renderer.setRenderTarget(this.lum); q.render(renderer);
    const prev = this.adapt[this.cur], next = this.adapt[1 - this.cur]; this.cur = 1 - this.cur;
    const a = this.mAdapt.uniforms; a.tPrev.value = prev.texture; a.uDt.value = Math.min(this.dt, 0.25); a.uReset.value = this.reset ? 1 : 0; this.reset = false;
    q.material = this.mAdapt; renderer.setRenderTarget(next); q.render(renderer);
    const e = this.mExpose.uniforms; e.tDiffuse.value = readBuffer.texture; e.tAdapt.value = next.texture; q.material = this.mExpose;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); q.render(renderer);
  }
  get adapted() { return this.adapt[this.cur]; }
  dispose() { this.lum.dispose(); this.adapt.forEach((t) => t.dispose()); this.mLum.dispose(); this.mAdapt.dispose(); this.mExpose.dispose(); this.quad.dispose(); }
}

// depth of field that keeps the foreground sharp: only what lies beyond the focus blurs (and, if asked, a little of what is very near), gathered over a golden
// spiral where each sample counts only if its own blur reaches this pixel, so a sharp subject never bleeds into the blurred background behind it
const DOF_FRAG = /* glsl */`
#include <packing>
uniform sampler2D tDiffuse, tDepth; uniform float uFocus, uRange, uMaxBlur, uNear, uAspect, cameraNear, cameraFar; varying vec2 vUv;
float viewZ(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cameraNear, cameraFar); }
float coc(float z){
  float far = clamp((z - uFocus) / max(uFocus * uRange, 1e-3), 0.0, 1.0);
  float near = uNear * clamp((uFocus * 0.5 - z) / max(uFocus * 0.5, 1e-3), 0.0, 1.0);
  return max(far, near) * uMaxBlur;
}
void main(){
  vec4 c0 = texture2D(tDiffuse, vUv);
  float R = coc(viewZ(vUv));
  if (R < 0.0004) { gl_FragColor = c0; return; }
  vec3 acc = c0.rgb; float ws = 1.0;
  for (int i = 0; i < 14; i++) {
    float fi = float(i) + 0.5, rr = sqrt(fi / 14.0), a = fi * 2.39996323;
    vec2 uv = vUv + vec2(cos(a) / uAspect, sin(a)) * rr * R;
    float w = clamp((coc(viewZ(uv)) - rr * R) / (0.25 * R) + 1.0, 0.0, 1.0);
    acc += texture2D(tDiffuse, uv).rgb * w; ws += w;
  }
  gl_FragColor = vec4(acc / ws, c0.a);
}`;

// camera-velocity motion blur: reconstructs world position from the depth buffer and reprojects it through the previous frame's view-projection matrix,
// blurring along screen-space velocity (zero extra scene passes; naturally zero when the camera is still)
const MBLUR_FRAG = /* glsl */`
uniform sampler2D tDiffuse, tDepth; uniform mat4 uInvVP, uPrevVP; uniform float uStrength; varying vec2 vUv;
void main(){
  vec4 c0 = texture2D(tDiffuse, vUv);
  float d = texture2D(tDepth, vUv).x;
  if (d >= 0.999999 || uStrength <= 0.001) { gl_FragColor = c0; return; }
  vec4 clip = vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 world = uInvVP * clip; world /= max(abs(world.w), 1e-5) * sign(world.w + 1e-9);
  vec4 prev = uPrevVP * world;
  vec2 prevUv = (prev.xy / max(abs(prev.w), 1e-5)) * 0.5 + 0.5;
  vec2 vel = vUv - prevUv; vel *= uStrength * (1.0 - smoothstep(0.18, 0.3, length(vel)));      // (a third of the picture within one frame is a cut to another view, and a cut has no blur)
  float mag = length(vel);
  if (mag < 0.0005) { gl_FragColor = c0; return; }
  vel *= min(mag, 0.032) / mag;
  vec3 acc = c0.rgb;
  for (int i = 1; i < 7; i++) {
    float t = (float(i) / 6.0 - 0.5);
    acc += texture2D(tDiffuse, clamp(vUv + vel * t, vec2(0.001), vec2(0.999))).rgb;
  }
  gl_FragColor = vec4(acc / 7.0, c0.a);
}`;

// the last pass, on display values: chromatic aberration, lift/gamma/gain, contrast, saturation, vignette, grain, and a dither that keeps skies free of bands
const FINAL = {
  uniforms: { tDiffuse: { value: null }, uLift: { value: new THREE.Vector3() }, uGamma: { value: new THREE.Vector3(1, 1, 1) }, uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSat: { value: 1 }, uContrast: { value: 1 }, uVig: { value: 0 }, uGrain: { value: 0 }, uCA: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: QUAD_VERT,
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse; uniform vec3 uLift, uGamma, uGain; uniform float uSat, uContrast, uVig, uGrain, uCA, uTime, uAspect; varying vec2 vUv;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main(){
  vec2 dc = vUv - 0.5;
  vec3 c;
  // the fringe is smeared along its offset (4 taps a side), not three shifted copies: a star, the moon or a lamp would otherwise split into separate red, green
  // and blue dots (a garbled multicoloured sprite at night)
  if (uCA > 0.0) { vec2 o = dc * uCA * (1.0 + 4.0 * dot(dc, dc)); float r = 0.0, b = 0.0;
    for (int i = 0; i < 4; i++) { float t = (float(i) + 0.5) / 4.0; r += texture2D(tDiffuse, vUv + o * t).r; b += texture2D(tDiffuse, vUv - o * t).b; }
    c = vec3(r * 0.25, texture2D(tDiffuse, vUv).g, b * 0.25); }
  else c = texture2D(tDiffuse, vUv).rgb;
  c = uGain * (c + uLift * (1.0 - c));
  c = pow(max(c, 0.0), 1.0 / uGamma);
  c = mix(c, c * c * (3.0 - 2.0 * c), clamp(uContrast - 1.0, -1.0, 1.0) * 2.0);   // a gentle S-curve, not a hard clip
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, uSat), 0.0);
  vec2 vd = dc * vec2(uAspect, 1.0) / max(uAspect, 1.0) * 2.0;
  c *= 1.0 - uVig * smoothstep(0.35, 1.45, dot(vd, vd));
  float g = hash(gl_FragCoord.xy + fract(uTime * 7.31) * 517.0) - 0.5;
  c += g * uGrain * (1.0 - 0.7 * l) + (hash(gl_FragCoord.yx + 3.7) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}` };

export function createPost(opts = {}) {
  const { renderer, scene, camera } = opts;
  if (!renderer || !scene || !camera) throw new Error('createPost needs { renderer, scene, camera }');
  const o = { preset: 'cinematic', quality: 'auto', targetFps: 50, autoResize: true, ...opts };
  const userFx = {}; // effect options the caller set: they win over any preset
  for (const k of ['toneMapping', 'ao', 'aoRadius', 'bloom', 'godRays', 'dof', 'motionBlur', 'autoExposure', 'grade', 'vignette', 'grain', 'chromaticAberration', 'aa']) if (k in opts) userFx[k] = opts[k];
  const fx = {};
  // quality: 'auto' | 'high' | 'medium' | 'low', or a settings.js createQuality object (its tier, any of ultra..low, maps onto these three; it steers the knobs)
  const tierOf = (q) => { const t = q && typeof q === 'object' ? q.tier : q; return TIERS[t] ? t : t === 'ultra' || t === 'auto' || t == null ? 'high' : t === 'potato' || t === 'minimal' ? 'low' : 'medium'; };
  if (o.quality && typeof o.quality === 'object') o.quality = 'auto';
  let W = 1, H = 1, tierName = tierOf(o.quality), tier = TIERS[tierName];
  const sunDir = o.sky ? o.sky.sunDirection : (o.sunDirection || new THREE.Vector3(0.4, 0.5, 0.3).normalize());

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  const scenePass = new ScenePass(scene, camera);
  const seeThrough = new TransparentPass(scenePass);
  const rays = new GodRaysPass(scenePass.depthTexture);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.5, 1);
  // only the light above the threshold glows (soft knee), and no single pixel (the sun disc) may flood the frame
  bloom.materialHighPassFilter.fragmentShader = /* glsl */`
uniform sampler2D tDiffuse, tSceneDepth; uniform float luminosityThreshold; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);           // one NaN / inf pixel (a broken material) would otherwise spread through the blur and black the whole frame
  float sky = step(0.999999, texture2D(tSceneDepth, vUv).x);   // the open sky is a huge soft light: only the sun itself glows there, or the frame turns to haze
  float l = max(c.r, max(c.g, c.b)), t = luminosityThreshold * (1.0 + 4.0 * sky), k = t * 0.5;
  float s = clamp(l - t + k, 0.0, 2.0 * k); s = s * s / (4.0 * k + 1e-4);
  c *= max(s, l - t) / max(l, 1e-4);
  gl_FragColor = vec4(c * min(1.0, 4.0 * t / max(max(c.r, max(c.g, c.b)), 1e-4)), 1.0);
}`;
  bloom.highPassUniforms.tSceneDepth = { value: scenePass.depthTexture };
  bloom.materialHighPassFilter.needsUpdate = true;
  const output = new OutputPass();
  const fxaa = new ShaderPass(FXAAShader);
  const final = new ShaderPass(FINAL);
  const exposure = new ExposurePass();
  let ao = null, smaa = null, dof = null, mblur = null;
  const prevVP = new THREE.Matrix4(), curVP = new THREE.Matrix4(), invVP = new THREE.Matrix4();
  let hasPrevVP = false;
  // what the quality manager (settings.js createQuality) may take, cheapest loss first: AO resolution then AO; shafts, then SMAA for FXAA and no depth of field;
  // then the internal resolution
  const kn = { ao: 1, post: 0, res: 1 };
  const knobs = [
    registerKnob({ name: 'ao', order: 40, levels: [1, 0.6, 0], apply: (v) => { kn.ao = v; applyFx(); } }),
    registerKnob({ name: 'post', order: 45, levels: [0, 1, 2], apply: (v) => { kn.post = v; applyFx(); } }),
    registerKnob({ name: 'resolution', order: 60, levels: [1, 0.85, 0.72, 0.6, 0.5], apply: (v) => { kn.res = v; applyFx(); } }),
  ];

  function makeAO() {
    if (GTAOPass) {
      try {
        const p = new GTAOPass(scene, camera, 2, 2);
        p.setGBuffer(scenePass.depthTexture);                 // normals rebuilt from our depth: no second scene render
        p.normalRenderTarget.setSize(1, 1); p.normalRenderTarget.setSize = () => {}; // GTAOPass keeps this unused target alive; keep it tiny
        p.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
        p.isGT = true; return p;
      } catch (e) { /* fall through */ }
    }
    const p = new SAOPass(scene, camera); // older three: SAO (renders its own depth and normals)
    Object.assign(p.params, { saoBias: 0.5, saoIntensity: 0.012, saoScale: 4, saoKernelRadius: 30, saoBlur: true, saoBlurRadius: 6 });
    return p;
  }
  function makeDof() {
    const p = new ShaderPass({ uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uFocus: { value: 10 }, uRange: { value: 3 }, uMaxBlur: { value: 0.006 },
      uNear: { value: 0 }, uAspect: { value: 1 }, cameraNear: { value: 0.1 }, cameraFar: { value: 1000 } }, vertexShader: QUAD_VERT, fragmentShader: DOF_FRAG });
    p.uniforms.tDepth.value = scenePass.depthTexture; // set after: ShaderPass clones its uniforms, and a depth texture must not be cloned
    return p;
  }
  function makeMBlur() {
    const p = new ShaderPass({ uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uStrength: { value: 0.25 } }, vertexShader: QUAD_VERT, fragmentShader: MBLUR_FRAG });
    p.uniforms.tDepth.value = scenePass.depthTexture;
    return p;
  }
  // where the lens focuses: a number, a camera rig with focusDistance (camera.js), something with a position (the player), or a function, read every frame
  let focusSrc = o.focus ?? null, focusNow = -1;
  const focusTarget = () => {
    const f = focusSrc; if (f == null) return null;
    if (typeof f === 'number') return f;
    if (typeof f === 'function') return f();
    if (typeof f.focusDistance === 'number') return f.focusDistance;
    if (f.isObject3D) return f.getWorldPosition(tmpV).distanceTo(camera.position);
    const p = f.isVector3 ? f : f.position; return p && p.isVector3 ? p.distanceTo(camera.position) : null;
  };
  const dofOn = () => fx.dof === true || (fx.dof && typeof fx.dof === 'object') || (fx.dof === 'auto' && focusSrc != null);

  function applyFx() {
    const cap = fx.maxTier && ORDER.indexOf(fx.maxTier) > ORDER.indexOf(tierName) ? fx.maxTier : tierName;
    tier = TIERS[cap];
    renderer.toneMapping = TONE[fx.toneMapping] ?? THREE.ACESFilmicToneMapping;
    if (o.exposure !== undefined) renderer.toneMappingExposure = o.exposure;
    const pr = Math.min(window.devicePixelRatio || 1, tier.pr) * kn.res;
    scenePass.setSamples(renderer.capabilities.isWebGL2 === false || pr >= 1.5 ? 0 : tier.msaa);
    const aoOn = !!fx.ao && tier.ao * kn.ao > 0;
    if (aoOn && !ao) ao = makeAO();
    if (ao) {
      if (ao.isGT) { ao.blendIntensity = Math.min(1, +fx.ao); ao.updateGtaoMaterial({ radius: fx.aoRadius ?? 0.7, distanceExponent: 1, thickness: 0.6, scale: 1, samples: kn.ao < 1 ? 8 : tier.aoSamples, distanceFallOff: 1 }); }
      else ao.params.saoIntensity = 0.012 * fx.ao;
    }
    const b = fx.bloom || {};
    bloom.strength = b.strength ?? 0.5; bloom.radius = b.radius ?? 0.5; bloom.threshold = (b.threshold ?? 1) / Math.max(0.05, renderer.toneMappingExposure); // threshold is on screen brightness
    rays.scale = tier.raysScale; rays.setSamples(Math.round(tier.rays * (kn.post ? 0.6 : 1)));
    const dofWanted = dofOn() && kn.post < 2;
    if (dofWanted && !dof) dof = makeDof();
    if (dof) { const d = typeof fx.dof === 'object' && fx.dof ? fx.dof : {}; const u = dof.uniforms; u.uRange.value = d.range ?? 3; u.uMaxBlur.value = d.maxblur ?? 0.006; u.uNear.value = d.near ?? 0; }
    const mbWanted = (+fx.motionBlur || 0) > 0 && kn.post < 2;
    if (mbWanted && !mblur) mblur = makeMBlur();
    if (mblur) mblur.uniforms.uStrength.value = +fx.motionBlur || 0;
    const ae = fx.autoExposure; exposure.set(ae && typeof ae === 'object' ? ae : {});
    const aa = fx.aa === 'smaa' && kn.post >= 2 ? 'fxaa' : fx.aa;
    if (aa === 'smaa' && !smaa) smaa = new SMAAPass(2, 2);
    const g = { lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], saturation: 1, contrast: 1, ...(fx.grade || {}) };
    const u = final.uniforms;
    u.uLift.value.fromArray(g.lift); u.uGamma.value.fromArray(g.gamma); u.uGain.value.fromArray(g.gain); u.uSat.value = g.saturation; u.uContrast.value = g.contrast;
    u.uVig.value = +fx.vignette || 0; u.uGrain.value = +fx.grain || 0; u.uCA.value = +fx.chromaticAberration || 0;
    const aaPass = aa === 'smaa' ? smaa : aa === 'fxaa' ? fxaa : null;
    scenePass.split = aoOn;
    composer.passes = [scenePass, aoOn ? ao : null, aoOn ? seeThrough : null, fx.autoExposure ? exposure : null, fx.godRays > 0 && kn.post < 2 ? rays : null,
      b.strength !== 0 && fx.bloom !== false ? bloom : null, mbWanted ? mblur : null, dofWanted ? dof : null, output, aaPass, final].filter(Boolean);
    resize();
  }

  function resize() {
    const pr = Math.min(window.devicePixelRatio || 1, tier.pr) * kn.res;
    composer.setPixelRatio(pr); composer.setSize(W, H);
    const w = Math.max(1, Math.floor(W * pr)), h = Math.max(1, Math.floor(H * pr));
    if (ao && ao.isGT) ao.setSize(Math.max(1, w * tier.ao * kn.ao | 0), Math.max(1, h * tier.ao * kn.ao | 0));
    if (dof) dof.uniforms.uAspect.value = w / h;
    bloom.setSize(Math.max(1, w * 0.5 | 0), Math.max(1, h * 0.5 | 0));
    fxaa.uniforms.resolution.value.set(1 / w, 1 / h);
    final.uniforms.uAspect.value = w / h;
  }

  const api = {
    composer,
    get quality() { return Object.keys(TIERS).find((n) => TIERS[n] === tier); },
    get depthTexture() { return scenePass.linearDepth(); },
    /** Replaces renderer.render(scene, camera). */
    render(dt) {
      const now = performance.now();
      if (dt === undefined) dt = api._last ? (now - api._last) / 1000 : 1 / 60;
      api._last = now;
      // the sun on screen: shafts fade as it leaves the view, and vanish when it is behind the camera or below the horizon
      if (composer.passes.includes(rays)) {
        const p = tmpV.copy(sunDir).multiplyScalar(camera.far * 0.5).add(camera.position).project(camera);
        camera.getWorldDirection(tmpF);
        const facing = THREE.MathUtils.smoothstep(tmpF.dot(sunDir), 0.0, 0.25);
        const onScreen = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(p.x), Math.abs(p.y)), 1.0, 2.0);
        const up = THREE.MathUtils.smoothstep(sunDir.y, -0.04, 0.05);
        rays.sun.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
        const c = o.sky ? o.sky.sunLight.color : tmpC.setRGB(1, 0.92, 0.8);
        const k = fx.godRays * facing * onScreen * up * (1 + 0.8 * (1 - THREE.MathUtils.smoothstep(sunDir.y, 0.05, 0.5)));
        rays.tint.set(c.r, c.g, c.b).multiplyScalar(k * 0.45);
      }
      if (dof && composer.passes.includes(dof)) {
        const d = typeof fx.dof === 'object' && fx.dof ? fx.dof : {};
        const want = d.focus ?? focusTarget() ?? 10;
        focusNow = focusNow < 0 ? want : focusNow + (want - focusNow) * (1 - Math.exp(-dt * 6));   // the lens racks over, never pops
        const u = dof.uniforms; u.uFocus.value = Math.max(0.1, focusNow); u.cameraNear.value = camera.near; u.cameraFar.value = camera.far;
      }
      if (mblur && composer.passes.includes(mblur)) {
        camera.updateMatrixWorld();
        curVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        invVP.copy(curVP).invert();
        if (!hasPrevVP) { prevVP.copy(curVP); hasPrevVP = true; }
        mblur.uniforms.uInvVP.value.copy(invVP);
        mblur.uniforms.uPrevVP.value.copy(prevVP);
      }
      exposure.dt = dt;
      final.uniforms.uTime.value += dt;
      monitor(dt);
      composer.render(dt);
      if (mblur && composer.passes.includes(mblur)) prevVP.copy(curVP);
    },
    setSize(w, h) {
      W = w; H = h;
      renderer.setSize(w, h);
      if (camera.isPerspectiveCamera) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
      resize();
    },
    /** Switch the look: a preset, plus any effect options to change on top of it. */
    setPreset(name, overrides = {}) {
      if (!PRESETS[name]) throw new Error(`createPost: unknown preset "${name}" (cinematic, clean, stylised, performance)`);
      for (const k of Object.keys(fx)) delete fx[k];
      Object.assign(fx, PRESETS[name], userFx, overrides);
      applyFx(); return api;
    },
    /** Change effects live: { ao, bloom: {...}, godRays, dof: { focus }, grade: {...}, vignette, grain, chromaticAberration, aa, toneMapping }. */
    set(changes) {
      for (const [k, v] of Object.entries(changes)) fx[k] = v && typeof v === 'object' && !Array.isArray(v) && fx[k] && typeof fx[k] === 'object' ? { ...fx[k], ...v } : v;
      applyFx(); return api;
    },
    setQuality(q) { o.quality = q && typeof q === 'object' ? 'auto' : q; tierName = tierOf(q); applyFx(); return api; },
    /** Focus the depth of field: a distance, a camera rig with focusDistance, an object (the player) or a function; null stops ('auto' dof turns off). */
    setFocus(f) { focusSrc = f ?? null; applyFx(); return api; },
    /** Snap the eye adaptation to the current picture (after a cut or a teleport) instead of easing into it. */
    resetExposure() { exposure.reset = true; hasPrevVP = false; return api; },
    /** The 1x1 target holding the adapted log luminance (for a debug read: exposure = clamp((key / exp(value)) ^ strength, min, max)). */
    get adaptation() { return exposure.adapted; },
    dispose() {
      for (const k of knobs) k.off();
      if (o.autoResize) window.removeEventListener('resize', onResize);
      for (const p of [scenePass, seeThrough, rays, bloom, output, fxaa, final, exposure, ao, smaa, dof, mblur]) if (p && p.dispose) p.dispose();
      composer.renderTarget1.dispose(); composer.renderTarget2.dispose();
    },
  };

  // auto quality: after a short warm-up, any 1.5 s stretch below targetFps drops one tier (never back up on its own: no flicker between tiers)
  let warm = 0, acc = 0, frames = 0;
  function monitor(dt) {
    if (o.quality !== 'auto' || tierName === 'low') return;
    const gov = currentQuality(); if (gov && gov.auto) return;            // a quality manager is steering this page's knobs: it decides, not this
    warm += dt; if (warm < 1.2) return;
    acc += dt; frames++;
    if (acc < 1.5) return;
    const fps = frames / acc; acc = 0; frames = 0;
    if (fps < o.targetFps) {
      tierName = ORDER[ORDER.indexOf(tierName) + 1]; applyFx();
      if (o.onQualityChange) o.onQualityChange(tierName);
    }
  }

  const tmpV = new THREE.Vector3(), tmpF = new THREE.Vector3(), tmpC = new THREE.Color();
  const onResize = () => api.setSize(window.innerWidth, window.innerHeight);
  const size = renderer.getSize(new THREE.Vector2());
  W = size.x; H = size.y;
  if (o.autoResize) window.addEventListener('resize', onResize);
  api.setPreset(o.preset);
  return api;
}
