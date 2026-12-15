/**
 * lens-graphics/sequence.js: a timeline for cutscenes, trailers, intros and scripted scenes: camera shots with cuts and blends, timed cues, named phases and fades.
 *
 * Every state is derived from the time, never accumulated, so seek(t) lands on exactly the frame a straight play would show (a page can be captured at any
 * moment). Shot types: static (optionally pushing in to a `to` keyframe), rail / dolly (Catmull-Rom through points), track (a fixed long-lens camera, or a chase
 * offset, following a subject with an operator's lag and optional auto-zoom that keeps it framed), orbit. Any shot can add handheld shake (amplitude from a
 * number or a function of time, e.g. a rocket's rumble by distance), a dutch roll, and a blend from the previous shot (0 = a hard cut).
 *
 *   import { createSequence } from 'lens-graphics/sequence.js';
 *   const seq = createSequence({ duration: 20, fadeIn: 1.5, fadeOut: 2, shots: [
 *     { at: 0, type: 'static', position: [120, 6, 160], target: rocket, focal: 35, to: { focal: 50 } },
 *     { at: 6, type: 'track', position: [900, 4, 300], target: (t) => rocketAt(t), lag: 0.4, frame: 90, shake: 0.2 },  // long-lens tracking
 *     { at: 12, type: 'orbit', target: rocket, radius: 60, height: 10, sweep: Math.PI / 2, blend: 1.2 },
 *   ], cues: [{ at: 3, do: () => plume.throttle = 1 }], phases: { ignition: [2, 5], ascent: [5, 20] } });
 *   // every frame:
 *   seq.update(dt, camera);   // advances the time, fires cues, poses the camera
 *   rocket.position.y = 300 * seq.phase('ascent') ** 2;   // phase: 0..1 progress, 0 before, 1 after
 *
 * Options: duration (s; default the end of the last shot / phase / cue), loop (false), speed (1), autoplay (true), shots ([]), cues ([{ at, do(seq), name? }]),
 * phases ({ name: [from, to] } or [{ name, from, to, ease }]), fades ([{ at, duration, to: 0..1 black }]), fadeIn / fadeOut (s from / to black at the ends),
 * overlay (true: a black DOM layer shows the fade; or a parent element; false: none, read seq.fade for a post uniform), letterbox (0, or an aspect like 2.39),
 * onEnd (fn), blocked ((point: Vector3) => true where it is solid, e.g. under the ground or in rock: every shot's camera comes in along its line to the
 *   subject until the line is clear).
 * Shot: at (start s, default the previous shot's end), duration, type ('static' | 'rail' | 'dolly' | 'track' | 'orbit'), position, target (Vector3 | [x,y,z] |
 *   Object3D | (t) => Vector3: a function of time keeps lag exact under seek), targetOffset, fov (deg) or focal (mm on 35mm film), ease ('inOut' | 'in' | 'out' |
 *   'linear' | fn), to ({ position, target, fov, focal }: static push-in), points + closed + lookAhead (rail), offset (track chase, world space), lag (s, 0.35),
 *   frame (track: subject size in m kept at `fill` of the frame height, 0.45), radius / height (above the target) / angle / speed (rad/s) or sweep (orbit), shake (0..1 or fn(t)),
 *   shakeSpeed (1), roll (deg), blend (s from the previous shot, 0 = cut), name.
 * Returned: { time, duration, playing, update(dt, camera), seek(t, fireCues = false), play(), pause(), phase(name), active(name), fade, shot, shotIndex,
 *   progress, dispose() }.
 */
import * as THREE from 'three';

const EASE = { linear: (x) => x, in: (x) => x * x * x, out: (x) => 1 - (1 - x) ** 3, inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2) };
const easeFn = (e) => (typeof e === 'function' ? e : EASE[e] || EASE.inOut);
const focalToFov = (mm) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm)); // 24 mm frame height
const vec = (v, out = new THREE.Vector3()) => (Array.isArray(v) ? out.fromArray(v) : out.copy(v));
// Gauss-Laguerre nodes/weights: an exponential (operator-like) lag sampled at 3 past moments
const LAG = [[0.4158, 0.7111], [2.2943, 0.2785], [6.2899, 0.0104]];

export function createSequence(opts = {}) {
  const o = { loop: false, speed: 1, autoplay: true, shots: [], cues: [], phases: {}, fades: [], overlay: true, letterbox: 0, ...opts };
  // shot timing: each starts at `at` (or when the previous ends) and runs to the next one's start
  const shots = o.shots.map((s) => ({ type: 'static', ease: 'inOut', lag: 0.35, fill: 0.45, blend: 0, shakeSpeed: 1, ...s }));
  let t0 = 0;
  for (const s of shots) { s.at = s.at ?? t0; t0 = s.at + (s.duration ?? 4); }
  shots.sort((a, b) => a.at - b.at);
  const phases = Array.isArray(o.phases) ? o.phases.map((p) => ({ ease: 'linear', ...p })) : Object.entries(o.phases).map(([name, [from, to]]) => ({ name, from, to, ease: 'linear' }));
  const duration = o.duration ?? Math.max(t0, ...phases.map((p) => p.to), ...o.cues.map((c) => c.at), 0);
  shots.forEach((s, i) => { s.end = i + 1 < shots.length ? shots[i + 1].at : Math.max(duration, s.at + (s.duration ?? 4)); });
  for (const s of shots) if (s.points) s.curve = new THREE.CatmullRomCurve3(s.points.map((p) => vec(p)), !!s.closed, 'centripetal');
  const fades = [...o.fades];
  if (o.fadeIn) fades.push({ at: 0, duration: 0, to: 1 }, { at: 0, duration: o.fadeIn, to: 0 });
  if (o.fadeOut) fades.push({ at: duration - o.fadeOut, duration: o.fadeOut, to: 1 });
  fades.sort((a, b) => a.at - b.at);
  const cues = o.cues.map((c) => ({ ...c, fired: false })).sort((a, b) => a.at - b.at);

  // the fade layer and letterbox bars (DOM), if there is a page
  let layer = null; const bars = [];
  if (o.overlay && typeof document !== 'undefined') {
    const parent = o.overlay instanceof HTMLElement ? o.overlay : document.body;
    layer = document.createElement('div');
    Object.assign(layer.style, { position: 'fixed', inset: '0', background: '#000', opacity: '0', pointerEvents: 'none', zIndex: '50' });
    parent.appendChild(layer);
    if (o.letterbox) for (const side of ['top', 'bottom']) { const b = document.createElement('div'); Object.assign(b.style, { position: 'fixed', left: '0', right: '0', [side]: '0', background: '#000', pointerEvents: 'none', zIndex: '49' }); parent.appendChild(b); bars.push(b); }
  }
  function sizeBars() { if (!bars.length) return; const h = Math.max(0, (innerHeight - innerWidth / o.letterbox) / 2); bars.forEach((b) => { b.style.height = h + 'px'; }); }
  sizeBars(); if (bars.length) addEventListener('resize', sizeBars);

  // targets: Vector3 / array / Object3D / function of time; an Object3D's past comes from a short recorded history (exact after a seek once it refills)
  const history = new Map();
  function targetAt(spec, t, out) {
    if (typeof spec === 'function') return vec(spec(t), out);
    if (spec && spec.isObject3D) {
      const h = history.get(spec);
      if (h && h.length > 1 && t < h[h.length - 1][0]) {
        for (let i = h.length - 1; i > 0; i--) if (h[i - 1][0] <= t) { const [ta, a] = h[i - 1], [tb, b] = h[i]; return out.lerpVectors(a, b, (t - ta) / Math.max(1e-6, tb - ta)); }
        return out.copy(h[0][1]);
      }
      return spec.getWorldPosition(out);
    }
    return spec ? vec(spec, out) : out.set(0, 0, 0);
  }
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4();
  function aimAt(spec, t, lag, offset, out) {
    if (!lag) targetAt(spec, t, out);
    else { out.set(0, 0, 0); for (const [x, w] of LAG) out.addScaledVector(targetAt(spec, t - x * lag, tmpC), w); }
    if (offset) out.add(vec(offset, tmpC));
    return out;
  }
  const fovOf = (s, d) => (s.focal ? focalToFov(s.focal) : s.fov ?? d);

  // one shot's pose at time t: position, look-at point, fov
  function pose(s, t, P) {
    const u = THREE.MathUtils.clamp((t - s.at) / Math.max(1e-6, s.end - s.at), 0, 1), k = easeFn(s.ease)(u);
    let fov = fovOf(s, 45);
    if (s.type === 'rail' || s.type === 'dolly') {
      s.curve.getPointAt(k, P.pos);
      if (s.target) aimAt(s.target, t, 0, s.targetOffset, P.look);
      else P.look.copy(s.curve.getPointAt(Math.min(1, k + (s.lookAhead ?? 0.05)), tmpA));
    } else if (s.type === 'track') {
      aimAt(s.target, t, s.lag, s.targetOffset, P.look);
      if (s.offset) P.pos.copy(aimAt(s.target, t, s.lag * 1.6, null, tmpA)).add(vec(s.offset, tmpB));
      else vec(s.position, P.pos);
      if (s.frame) fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(s.frame / s.fill / 2 / Math.max(0.1, P.pos.distanceTo(P.look)))), 0.5, 90);
    } else if (s.type === 'orbit') {
      aimAt(s.target, t, 0, s.targetOffset, P.look);
      const a = (s.angle ?? 0) + (s.sweep !== undefined ? s.sweep * k : (s.speed ?? 0.2) * (t - s.at));
      P.pos.set(Math.cos(a) * (s.radius ?? 30), s.height ?? 5, Math.sin(a) * (s.radius ?? 30)).add(P.look);
    } else {
      vec(s.position || [0, 2, 10], P.pos); aimAt(s.target || [0, 0, 0], t, 0, s.targetOffset, P.look);
      if (s.to) {
        if (s.to.position) P.pos.lerp(vec(s.to.position, tmpA), k);
        if (s.to.target) P.look.lerp(aimAt(s.to.target, t, 0, null, tmpA), k);
        if (s.to.fov || s.to.focal) fov = THREE.MathUtils.lerp(fov, fovOf(s.to, fov), k);
      }
    }
    P.fov = fov;
    if (o.blocked) arm(P, s.target ? subjOf(s, t, SUBJ) : P.look);
    m4.lookAt(P.pos, P.look, up); P.quat.setFromRotationMatrix(m4);
    if (s.roll) P.quat.multiply(tmpQ.setFromAxisAngle(Z, THREE.MathUtils.degToRad(s.roll)));
    return P;
  }
  // the spring arm: when something solid stands between the subject and the camera (o.blocked(point) says what is solid: ground, rock, walls), the
  // camera comes in along its line to the last clear point, never nearer than 0.8 m; the line is to the subject itself (not a lagged aim point), tested every
  // 0.25 m (past the subject's own half metre) and again after each move, so no shot of any kind looks through rock
  const armP = new THREE.Vector3();
  function arm(P, subj) {
    for (let pass = 0; pass < 4; pass++) {
      const d = P.pos.distanceTo(subj); if (d < 0.9) return;
      const n = Math.max(8, Math.min(240, Math.ceil(d / 0.25)));
      let clear = d;
      for (let i = n; i >= 1 && (d * i) / n > 0.5; i--) { armP.lerpVectors(subj, P.pos, i / n); if (o.blocked(armP)) clear = (d * (i - 1)) / n; }   // the subject's own half metre (feet on the ground) is not in the way
      if (clear >= d) return;
      P.pos.lerpVectors(subj, P.pos, Math.max(0.8, clear - 0.3) / d);
    }
  }
  const subjOf = (s, t, out) => (s.target ? aimAt(s.target, t, 0, s.targetOffset, out) : out.copy(PA.look));
  const SUBJ = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
  const PA = { pos: new THREE.Vector3(), look: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 45 };
  const PB = { pos: new THREE.Vector3(), look: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 45 };

  // handheld: layered sines at odd ratios (deterministic, never repeats visibly), in degrees and metres
  function shake(s, t, P) {
    const a = typeof s.shake === 'function' ? s.shake(t) : s.shake || 0;
    if (!a) return;
    const f = s.shakeSpeed, w = (p, q) => Math.sin(t * 1.31 * f + p) * 0.55 + Math.sin(t * 3.73 * f + q) * 0.3 + Math.sin(t * 9.17 * f + p * 2.1) * 0.15;
    tmpE.set(THREE.MathUtils.degToRad(w(0.3, 1.7) * 1.2 * a), THREE.MathUtils.degToRad(w(2.1, 0.4) * 1.5 * a), THREE.MathUtils.degToRad(w(4.2, 3.3) * 0.6 * a));
    P.quat.multiply(tmpQ.setFromEuler(tmpE));
    P.pos.add(tmpA.set(w(5.1, 2.2), w(1.4, 6.1), w(3.3, 0.9)).multiplyScalar(0.04 * a));
  }

  function fadeAt(t) {
    let v = 0;
    for (const f of fades) {
      if (t >= f.at + f.duration) { v = f.to; continue; }
      if (t > f.at) v = THREE.MathUtils.lerp(v, f.to, EASE.inOut((t - f.at) / f.duration));
      break;
    }
    return THREE.MathUtils.clamp(v, 0, 1);
  }

  const api = {
    time: 0, duration, playing: !!o.autoplay, fade: 0, shot: shots[0] || null, shotIndex: 0,
    get progress() { return duration ? api.time / duration : 0; },
    play() { api.playing = true; return api; },
    pause() { api.playing = false; return api; },
    /** Jump to t: cues before t count as done (fired only if fireCues), cues after it are re-armed; recorded target history is dropped. */
    seek(t, fireCues = false) {
      api.time = o.loop && duration ? ((t % duration) + duration) % duration : THREE.MathUtils.clamp(t, 0, duration);
      for (const c of cues) { const done = c.at <= api.time; if (done && !c.fired && fireCues && c.do) c.do(api); c.fired = done; }
      history.clear();
      return api;
    },
    /** 0..1 progress through a named phase (eased if it has an ease), 0 before it, 1 after. */
    phase(name) { const p = phases.find((x) => x.name === name); if (!p) return 0; return easeFn(p.ease)(THREE.MathUtils.clamp((api.time - p.from) / Math.max(1e-6, p.to - p.from), 0, 1)); },
    active(name) { const p = phases.find((x) => x.name === name); return !!p && api.time >= p.from && api.time < p.to; },
    update(dt = 0, camera) {
      if (api.playing) {
        let t = api.time + dt * o.speed;
        for (const c of cues) if (!c.fired && c.at <= t) { c.fired = true; if (c.do) c.do(api); }
        if (t >= duration) {
          if (o.loop && duration > 0) { t %= duration; history.clear(); for (const c of cues) { c.fired = c.at <= t; if (c.fired && c.do) c.do(api); } } // a new lap: its early cues fire again
          else { t = duration; if (api.playing) { api.playing = false; if (o.onEnd) o.onEnd(api); } }
        }
        api.time = t;
      }
      const t = api.time;
      // record tracked objects (for lag) before posing
      for (const s of shots) if (s.target && s.target.isObject3D) {
        let h = history.get(s.target); if (!h) history.set(s.target, (h = []));
        if (!h.length || t > h[h.length - 1][0]) { const e = h.length >= 240 ? h.shift() : [0, new THREE.Vector3()]; e[0] = t; s.target.getWorldPosition(e[1]); h.push(e); }
      }
      let i = 0; while (i + 1 < shots.length && shots[i + 1].at <= t) i++;
      const s = shots[i]; api.shot = s || null; api.shotIndex = i;
      api.fade = fadeAt(t);
      if (layer) layer.style.opacity = api.fade.toFixed(3);
      if (!s || !camera) return api;
      const P = pose(s, t, PA);
      if (s.blend > 0 && i > 0 && t - s.at < s.blend) {
        const Q = pose(shots[i - 1], t, PB), k = EASE.inOut((t - s.at) / s.blend);
        P.pos.lerpVectors(Q.pos, P.pos, k); P.quat.slerpQuaternions(Q.quat, P.quat, k); P.fov = THREE.MathUtils.lerp(Q.fov, P.fov, k);
        if (o.blocked) { P.look.lerpVectors(Q.look, P.look, k); const was = armP.copy(P.pos).clone(); arm(P, s.target ? subjOf(s, t, SUBJ) : P.look); if (was.distanceToSquared(P.pos) > 1e-8) { m4.lookAt(P.pos, P.look, up); P.quat.setFromRotationMatrix(m4); } }   // the way between two clear places can cross rock too
      }
      shake(s, t, P);
      camera.position.copy(P.pos); camera.quaternion.copy(P.quat);
      if (camera.isPerspectiveCamera && Math.abs(camera.fov - P.fov) > 1e-4) { camera.fov = P.fov; camera.updateProjectionMatrix(); }
      return api;
    },
    dispose() { if (layer) layer.remove(); bars.forEach((b) => b.remove()); if (bars.length) removeEventListener('resize', sizeBars); history.clear(); },
  };
  return api;
}
