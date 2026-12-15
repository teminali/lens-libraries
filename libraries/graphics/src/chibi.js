/**
 * lens-graphics/chibi.js: stylised chibi characters (big round head, toon face, small soft body) on a real skeleton, for three.js r160 and later (WebGL2).
 *
 * A chibi is a smooth superellipsoid head (~1/2.4 of its height) with a button nose and ears, a bean-shaped body, tube limbs swept along curves with mitten
 * hands and chunky shoes, clothes as coloured shells with crisp hems (tee, shirt, hoodie with hood and strings, dress, overalls, tank; shorts, trousers, skirt;
 * sneakers, boots, flats, socks), hair as shells with fringes (10 styles and bald, an anime highlight band on the hair), headband, cap, beanie, glasses,
 * eyepatch. The face is drawn, not modelled: a crisp anti-aliased face atlas (11 eye types with blink / half / closed / happy frames and a separate iris and
 * highlight layer that slides for look-at, 16 mouths: expressions and the visemes rest A E I O U M F L, 6 brows) composited on a face shell over the head,
 * with blush (and joy hatching), freckles, a mole, tears, an eyepatch. Shading is a soft toon / PBR hybrid: wrapped diffuse with a soft terminator, a warm
 * subsurface band on skin, a rim light from the sky, a Kajiya-Kay band on hair, real shadows cast and received, fog, tone mapping and colour space handled by
 * three. It moves through animator.js (every gait, run, jump, swim, sit, hit, death, look-at; gestures when the animator has them): two draw calls per chibi
 * (body + face) and one shadow call; chibis with equal looks share their geometry, the face atlas is shared by all.
 *
 *   import { createChibi } from 'lens-graphics/chibi.js';
 *   const pim = createChibi({ scene, seed: 7, hair: 'bowl', band: '#7ec8e3', marks: { freckles: true, blush: 0.8 }, heightAt });
 *   const juno = createChibi({ scene, seed: 12, hair: 'pigtails', eyes: 'sparkle', outfit: { top: 'dress' }, position: [1.2, 0, 0] });
 *   pim.hand('right').add(myLolly);                          // +Y along the fingers, +Z thumb side
 *   // every frame: move pim.object (position, rotation.y = heading), then
 *   pim.update(dt, { lookAt: camera.position });             // speed and state come from how object moved (or pass { speed, state, grounded, vy, aim })
 *   pim.expression('joy'); pim.mouth(line.mouth()); pim.viseme('O'); juno.react('hit', dir, 0.6); juno.die(dir);
 *   pim.play('cheer');                                        // a gesture (wave cheer clap talk point shrug nod shake salute bow think victory) or a state (sit, swim, crouch...)
 *
 * Options (all optional): scene (adds .object), position ([x, y, z]), heading (radians, 0 faces +Z), heightAt ((x, z) => ground y), snap (true: object.y
 * follows heightAt), seed (1: picks every look below that is not given), height (1.1 m to the top of the head), skin (0..7 index into CHIBI_SKINS or a colour),
 * hair (CHIBI_HAIR name: 'bowl' | 'bob' | 'spiky' | 'long' | 'pigtails' | 'ponytail' | 'bun' | 'afro' | 'mohawk' | 'swept' | 'bald'), hairColor, eyes (CHIBI_EYES
 * name: 'round' | 'dot' | 'sparkle' | 'sleepy' | 'happy' | 'wide' | 'narrow' | 'cat' | 'button' | 'lashes' | 'droopy'), eyeColor, marks ({ freckles: bool,
 * mole: bool, eyepatch: false | 'left' | 'right', blush: 0..1 }), band (false | true | colour: headband), hat (false | 'cap' | 'beanie'), glasses (false | true |
 * frame colour), outfit ({ top: 'tee' | 'shirt' | 'hoodie' | 'dress' | 'overalls' | 'tank', bottom: 'shorts' | 'pants' | 'skirt', shoes: 'sneakers' | 'boots' |
 * 'flats', socks: bool, colors: { top, bottom, shoes, accent } }), colors ({ skin, hair, eyes, top, bottom, shoes, sole, sock, band, hat, accent, glasses }),
 * shadows (true), detail ('high' ~75k triangles + 13k face | 'medium' ~42k + 6k | 'low' ~18k + 2k: crowds), gait ('normal' | 'sneak' | 'march' | 'limp' | 'shamble' | 'crawl').
 * Returned (the body interface of figure.js): { object (move this), mesh (SkinnedMesh), face (the face shell Mesh), skeleton, bones ({ standardName: Bone }),
 *   animator, kind: 'chibi', height, spec (the resolved looks), gait (get/set), state, dead, update(dt, { speed, direction, state, grounded, vy, lookAt, aim }),
 *   setState(name, { fade }), mouth(0..1), blink(), look(point | null), react('hit' | 'stagger' | 'flinch', dir, strength), die(dir), revive(),
 *   hand('left' | 'right') -> Object3D, head() -> Bone, expression(name | { name: weight }, weight = 1) (CHIBI_EXPRESSIONS: neutral smile joy frown sad
 *   surprise anger fear wink), viseme(name) (CHIBI_VISEMES: rest A E I O U M F L; held ~0.35 s, then the mouth follows mouth()), gesture(name, { duration,
 *   loop }) and play(name, opts) (animator.js: a gesture name plays the gesture over walking, anything else sets the state), dispose() }.
 * A wrong option name or value logs a console.warn naming the fix; figure-only options (kind, build, beard, ...) are accepted and ignored.
 * Talking: feed mouth(0..1) every frame (lens-voice line.mouth()); the face picks open, round and closed shapes per syllable and stretches them with loudness.
 */
import * as THREE from 'three';
import { createAnimator, groundedY } from './animator.js';

export const CHIBI_HAIR = ['bowl', 'bob', 'spiky', 'long', 'pigtails', 'ponytail', 'bun', 'afro', 'mohawk', 'swept', 'bald'];
export const CHIBI_EYES = ['round', 'dot', 'sparkle', 'sleepy', 'happy', 'wide', 'narrow', 'cat', 'button', 'lashes', 'droopy'];
export const CHIBI_SKINS = ['#fde7d9', '#f7d3bb', '#eebf9c', '#dea47a', '#c88a5d', '#a76c45', '#7f4b2e', '#57331f'];
export const CHIBI_EXPRESSIONS = ['neutral', 'smile', 'joy', 'frown', 'sad', 'surprise', 'anger', 'fear', 'wink'];
export const CHIBI_VISEMES = ['rest', 'A', 'E', 'I', 'O', 'U', 'M', 'F', 'L'];
const HAIR_COLORS = ['#2a1d17', '#4a2f22', '#6b4129', '#8a5532', '#a8552f', '#c9783e', '#e0b36a', '#efdcae', '#1d1d24', '#5b3b2a'];
const FANCY_HAIR = ['#e58bb6', '#6fa8ff', '#7fd6c2', '#b39ddb', '#ff8a65'];
const EYE_COLORS = ['#5a3820', '#3b2416', '#8a5a2b', '#3e7d45', '#3a6fb8', '#6e7c8c', '#7b52b5', '#b9852f'];
const TOPS = ['#f3eee2', '#e8695a', '#f2b84b', '#5aa9e6', '#7bc47f', '#9b7fd1', '#ef8fb0', '#2f4060', '#4fb3a9', '#f4f1ea'];
const BOTTOMS = ['#3d5a80', '#2b2d42', '#8d6e53', '#c9b79c', '#5c4b8a', '#3f7d58', '#a63d40', '#4a4e69'];
const SHOES = ['#f5f4ef', '#d9534f', '#2b2b2f', '#f0c04a', '#5b8def', '#7a4b2a', '#3fae8c'];
const ACCENTS = ['#7ec8e3', '#ff6b6b', '#ffd166', '#06d6a0', '#ef476f', '#f78c2a', '#ffffff'];

// ---- small math -------------------------------------------------------------------------------------------------------------------------------------
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const DEG = 180 / Math.PI, TAU = Math.PI * 2, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);
function rng(seed) { let a = (Math.floor(seed * 2654435761) >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hashI = (i, j, k) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) & 0xffff) / 32767.5 - 1; };
function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = lerp(hashI(i, j, k), hashI(i + 1, j, k), u), b = lerp(hashI(i, j + 1, k), hashI(i + 1, j + 1, k), u);
  const c = lerp(hashI(i, j, k + 1), hashI(i + 1, j, k + 1), u), d = lerp(hashI(i, j + 1, k + 1), hashI(i + 1, j + 1, k + 1), u);
  return lerp(lerp(a, b, v), lerp(c, d, v), w);
}
const knots = (at, a, b, c, d) => at < 50 ? lerp(a, b, sstep(0, 50, at)) : at < 95 ? lerp(b, c, sstep(50, 95, at)) : lerp(c, d, sstep(95, 180, at));
const scallop = (th, n, amp) => amp * Math.pow(Math.abs(((th * n / TAU + 0.5) % 1 + 1) % 1 - 0.5) * 2, 1.3);
const lin = c => new THREE.Color(c);

// ---- the body plan (reference metres for a 1.0 m chibi; scaled to `height`) ------------------------------------------------------------------------
const HC = V(0, 0.752, 0), HA = 0.21, HB = 0.2, HD = 0.195, FW = 0.42;        // head centre, half sizes, face-UV width
const TCY = 0.385, TH = 0.135, WAIST = 0.305;                                  // torso centre, half height, waistline
const ARM_DIR = V(0.574, -0.819, 0), SH = V(0.08, 0.465, 0), UPPER = 0.085, LOWER = 0.072;
const ELB = SH.clone().addScaledVector(ARM_DIR, UPPER).add(V(0, 0, 0.004)), WRIST = ELB.clone().addScaledVector(V(0.55, -0.835, 0.04).normalize(), LOWER);
const HAND_DIR = V(0.5, -0.866, 0.05).normalize(), HANDC = WRIST.clone().addScaledVector(HAND_DIR, 0.026);
const HIP = V(0.052, 0.265, 0), KNEE = V(0.052, 0.165, 0.006), ANKLE = V(0.052, 0.068, 0), TOE = V(0.052, 0.02, 0.06);
const BONES = [['hips', null, V(0, 0.29, 0)], ['spine', 'hips', V(0, 0.345, 0)], ['chest', 'spine', V(0, 0.415, 0)], ['neck', 'chest', V(0, 0.487, 0)],
  ['head', 'neck', V(0, 0.515, 0)], ['eyeL', 'head', V(0.07, 0.725, 0.16)], ['eyeR', 'head', V(-0.07, 0.725, 0.16)]];
for (const [s, k] of [['L', 1], ['R', -1]]) {
  const m = p => V(p.x * k, p.y, p.z);
  BONES.push(['upperArm' + s, 'chest', m(SH)], ['lowerArm' + s, 'upperArm' + s, m(ELB)], ['hand' + s, 'lowerArm' + s, m(WRIST)],
    ['thigh' + s, 'hips', m(HIP)], ['shin' + s, 'thigh' + s, m(KNEE)], ['foot' + s, 'shin' + s, m(ANKLE)], ['toe' + s, 'foot' + s, m(TOE)]);
}
const BI = {}; BONES.forEach((b, i) => (BI[b[0]] = i));
const MAT = { skin: [1, 0.56, 1], cloth: [0, 0.86, 0], hair: [0, 0.48, 2], coil: [0, 0.9, 4], shoe: [0, 0.5, 3], sole: [0, 0.8, 0], frame: [0, 0.3, 3], soft: [0, 0.7, 0] };
const DET = { high: { head: 36, hair: 50, torso: 24, blob: 9, ring: 0.75, seg: 20, face: 96 }, medium: { head: 26, hair: 36, torso: 18, blob: 7, ring: 0.5, seg: 14, face: 64 },
  low: { head: 16, hair: 22, torso: 11, blob: 5, ring: 0.3, seg: 9, face: 36 } };

// head: a superellipsoid with a narrower chin, fuller back and soft cheeks, plus a button nose
function headF(x, y, z) {
  const ty = y / HB, lo = Math.max(0, -ty);
  const sx = 1 - 0.14 * Math.pow(lo, 1.6) + (z > 0 ? 0.035 * Math.exp(-(((ty + 0.38) / 0.28) ** 2)) : 0);
  const sz = 1 - 0.07 * lo * lo + (z > 0 ? 0 : 0.025);
  return Math.pow(Math.abs(x / (HA * sx)), 2.4) + Math.pow(Math.abs(ty), 2.3) + Math.pow(Math.abs(z / (HD * sz)), 2.4);
}
const NOSE = V(0, -0.36, 0.93).normalize();
function headR(dx, dy, dz) {
  let lo = 0, hi = 0.34;
  for (let k = 0; k < 22; k++) { const m = (lo + hi) * 0.5; if (headF(dx * m, dy * m, dz * m) > 1) hi = m; else lo = m; }
  const c = dx * NOSE.x + dy * NOSE.y + dz * NOSE.z;
  return (lo + hi) * 0.5 + 0.0045 * Math.exp(-(2 * (1 - c)) / (2 * 0.055 * 0.055));
}
// torso: a soft bean, wider at the hips, a little belly
function torsoF(x, y, z) {
  const t = y / TH, w = 0.096 - 0.01 * t + 0.004 * (1 - t * t);
  let d = 0.077 - 0.004 * t; if (z > 0) d += 0.008 * Math.exp(-(((t + 0.25) / 0.45) ** 2)); else d *= 0.96;
  return Math.pow(Math.abs(x / w), 2.3) + Math.pow(Math.abs(t), 2.8) + Math.pow(Math.abs(z / d), 2.3);
}
function torsoR(dx, dy, dz) { let lo = 0, hi = 0.22; for (let k = 0; k < 20; k++) { const m = (lo + hi) * 0.5; if (torsoF(dx * m, dy * m, dz * m) > 1) hi = m; else lo = m; } return (lo + hi) * 0.5; }
function torsoExtent(y, dx, dz) { let lo = 0, hi = 0.2; for (let k = 0; k < 20; k++) { const m = (lo + hi) * 0.5; if (torsoF(dx * m, y - TCY, dz * m) > 1) hi = m; else lo = m; } return lo; }

// ---- mesh pieces --------------------------------------------------------------------------------------------------------------------------------------
const CS = new Map();
function cubeSphere(N) {   // welded cube-sphere (equal-angle warp): no poles, no seams
  if (CS.has(N)) return CS.get(N);
  const S = 2 * N + 1, map = new Map(), dirs = [], idx = [];
  const F = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
  for (const [n, u, v] of F) {
    const g = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const a = 2 * i - N, b = 2 * j - N, L = [0, 1, 2].map(k => n[k] * N + u[k] * a + v[k] * b), key = (L[0] + N) * S * S + (L[1] + N) * S + (L[2] + N);
      let id = map.get(key);
      if (id === undefined) {
        const ta = Math.tan(a / N * Math.PI / 4), tb = Math.tan(b / N * Math.PI / 4), x = n[0] + u[0] * ta + v[0] * tb, y = n[1] + u[1] * ta + v[1] * tb, z = n[2] + u[2] * ta + v[2] * tb, l = Math.hypot(x, y, z);
        id = dirs.length / 3; dirs.push(x / l, y / l, z / l); map.set(key, id);
      }
      g.push(id);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = g[j * (N + 1) + i], b = g[j * (N + 1) + i + 1], c = g[(j + 1) * (N + 1) + i + 1], d = g[(j + 1) * (N + 1) + i]; idx.push(a, b, c, a, c, d); }
  }
  const r = { dirs: new Float32Array(dirs), idx, n: dirs.length / 3 }; CS.set(N, r); return r;
}
const RC = new Map();
function radii(kind, N) { const k = kind + N; if (RC.has(k)) return RC.get(k); const S = cubeSphere(N), f = kind === 'h' ? headR : torsoR, r = new Float32Array(S.n); for (let i = 0; i < S.n; i++) r[i] = f(S.dirs[i * 3], S.dirs[i * 3 + 1], S.dirs[i * 3 + 2]); RC.set(k, r); return r; }
// a closed surface around centre c: point = c + dir * r(dir); `info` per vertex (colour, hide) via the callback's return
function radial(N, c, rAt, analytic = null) {
  const S = cubeSphere(N), pos = new Float32Array(S.n * 3), hide = new Uint8Array(S.n), col = new Array(S.n), o = { r: 0, hide: false, col: null };
  let nor = null;
  for (let i = 0; i < S.n; i++) {
    const dx = S.dirs[i * 3], dy = S.dirs[i * 3 + 1], dz = S.dirs[i * 3 + 2]; o.hide = false; o.col = null; rAt(dx, dy, dz, i, o);
    pos[i * 3] = c.x + dx * o.r; pos[i * 3 + 1] = c.y + dy * o.r; pos[i * 3 + 2] = c.z + dz * o.r; hide[i] = o.hide ? 1 : 0; col[i] = o.col;
  }
  if (analytic) { const k = 'n' + N; nor = RC.get(k); if (!nor) { nor = new Float32Array(S.n * 3); for (let i = 0; i < S.n; i++) radialNormal(analytic, S.dirs[i * 3], S.dirs[i * 3 + 1], S.dirs[i * 3 + 2], nor, i * 3); RC.set(k, nor); } }   // head normals: one table per resolution
  return { pos, idx: S.idx, hide, col, nor };
}
const _t1 = V(), _t2 = V(), _d = V(), _pa = V(), _pb = V(), _pc = V(), _pd = V();
function radialNormal(f, dx, dy, dz, out, o) {   // exact normal of a radial surface by central differences
  _d.set(dx, dy, dz); _t1.set(0, 1, 0).cross(_d); if (_t1.lengthSq() < 1e-6) _t1.set(1, 0, 0).cross(_d); _t1.normalize(); _t2.crossVectors(_d, _t1);
  const e = 0.002, P = (v, s, t, w) => { const x = dx + s * t.x, y = dy + s * t.y, z = dz + s * t.z, l = Math.hypot(x, y, z), r = f(x / l, y / l, z / l); return w.set(x / l * r, y / l * r, z / l * r); };
  P(_pa, e, _t1, _pa); P(_pb, -e, _t1, _pb); P(_pc, e, _t2, _pc); P(_pd, -e, _t2, _pd);
  _pa.sub(_pb); _pc.sub(_pd); _pa.cross(_pc).normalize(); out[o] = _pa.x; out[o + 1] = _pa.y; out[o + 2] = _pa.z;
}
// oriented superellipsoid blob
function blob(N, c, half, q, e = 2.2, extra = null) {
  const qi = q ? q.clone().invert() : null, d = V();
  return radial(N, c, (dx, dy, dz, i, o) => {
    d.set(dx, dy, dz); if (qi) d.applyQuaternion(qi);
    o.r = 1 / Math.pow(Math.pow(Math.abs(d.x / half.x), e) + Math.pow(Math.abs(d.y / half.y), e) + Math.pow(Math.abs(d.z / half.z), e), 1 / e);
    if (extra) o.r *= 1 + extra(dx, dy, dz);
  });
}
// tube swept along a centripetal Catmull-Rom curve; rings: [{ s (metres along), r, col }] sorted; round caps; part.u = s / length per vertex
function tube(pts, rings, segs, capA = true, capB = true) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), L = curve.getLength(), R = [];
  const at = s => { const u = clamp(s / L, 0, 1); return { p: curve.getPointAt(u), t: curve.getTangentAt(u).normalize() }; };
  const fr = rings.map(rg => ({ ...rg, ...at(rg.s) }));
  let n = Math.abs(fr[0].t.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); n.sub(fr[0].t.clone().multiplyScalar(n.dot(fr[0].t))).normalize();
  for (let k = 0; k < fr.length; k++) { if (k) n.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(fr[k - 1].t, fr[k].t)).normalize(); fr[k].n = n.clone(); fr[k].b = fr[k].t.clone().cross(n); }
  const CAP = 4, f0 = fr[0], f1 = fr[fr.length - 1];
  if (capA) for (let c = CAP; c >= 1; c--) { const a = c / CAP * Math.PI / 2; R.push({ ...f0, p: f0.p.clone().addScaledVector(f0.t, -f0.r * Math.sin(a) * 0.9), r: f0.r * Math.cos(a) }); }
  for (const f of fr) R.push(f);
  if (capB) for (let c = 1; c <= CAP; c++) { const a = c / CAP * Math.PI / 2; R.push({ ...f1, p: f1.p.clone().addScaledVector(f1.t, f1.r * Math.sin(a) * 0.9), r: f1.r * Math.cos(a) }); }
  const pos = [], col = [], u = [], idx = [], st = [];
  for (const g of R) {
    st.push(pos.length / 3);
    if (g.r < 1e-6) { pos.push(g.p.x, g.p.y, g.p.z); col.push(g.col); u.push(g.s / L); continue; }
    for (let j = 0; j < segs; j++) { const a = j / segs * TAU, ca = Math.cos(a) * g.r, sa = Math.sin(a) * g.r; pos.push(g.p.x + g.n.x * ca + g.b.x * sa, g.p.y + g.n.y * ca + g.b.y * sa, g.p.z + g.n.z * ca + g.b.z * sa); col.push(g.col); u.push(g.s / L); }
  }
  for (let k = 0; k < R.length - 1; k++) {
    const A = st[k], B = st[k + 1], pa = R[k].r < 1e-6, pb = R[k + 1].r < 1e-6;
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      if (pa) idx.push(A, B + j1, B + j); else if (pb) idx.push(A + j, A + j1, B);
      else idx.push(A + j, A + j1, B + j1, A + j, B + j1, B + j);
    }
  }
  return { pos: new Float32Array(pos), idx, col, u, L };
}
// rings from bands [{ to (metres), r(s), col }] with crisp hems: the step face takes the colour of the wider band
function bandRings(bands, L, count) {
  const out = [], bnd = [];
  for (let i = 0; i < bands.length - 1; i++) if (bands[i].to > 0 && bands[i].to < L) bnd.push(i);
  const near = s => bnd.some(i => Math.abs(s - bands[i].to) < 0.0008);
  const band = s => { for (const b of bands) if (s <= b.to + 1e-9) return b; return bands[bands.length - 1]; };
  for (let k = 0; k <= count; k++) { const s = k / count * L; if (!near(s) || k === 0 || k === count) { const b = band(s); out.push({ s, r: b.r(s), col: b.col }); } }
  for (const i of bnd) {
    const A = bands[i], B = bands[i + 1], s = A.to, ra = A.r(s), rb = B.r(s), wide = ra >= rb ? A : B;
    out.push({ s: s - 0.0004, r: A.r(s - 0.0004), col: A.col }, { s, r: ra, col: wide.col }, { s: s + 0.0001, r: rb, col: wide.col }, { s: s + 0.0004, r: B.r(s + 0.0004), col: B.col });
  }
  return out.sort((a, b) => a.s - b.s);
}
function rope(pts, r, col, segs, perM = 300) {   // a tube of constant radius following its curve
  const L = new THREE.CatmullRomCurve3(pts, false, 'centripetal').getLength(), n = Math.max(6, Math.round(L * perM)), rings = [];
  for (let k = 0; k <= n; k++) rings.push({ s: k / n * L, r: typeof r === 'function' ? r(k / n) : r, col });
  return tube(pts, rings, segs);
}
function geoPart(g, m) {   // a three BufferGeometry as a part, transformed
  const p = g.attributes.position.clone().applyMatrix4(m), n = g.attributes.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m));
  return { pos: p.array, nor: n.array, idx: Array.from(g.index.array) };
}
function normalsOf(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const o of [a, b, c]) { n[o] += x; n[o + 1] += y; n[o + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
function builder() {
  const P = [], N = [], C = [], M = [], SI = [], SW = [], I = []; let nv = 0;
  const _c = new THREE.Color();
  return {
    add(part, color, mat, weight) {
      const n = part.pos.length / 3, nor = part.nor || normalsOf(part.pos, part.idx), used = new Int32Array(n).fill(-1);
      for (let t = 0; t < part.idx.length; t += 3) {
        const a = part.idx[t], b = part.idx[t + 1], c = part.idx[t + 2];
        if (part.hide && part.hide[a] && part.hide[b] && part.hide[c]) continue;
        for (const v of [a, b, c]) if (used[v] < 0) {
          used[v] = nv++; const x = part.pos[v * 3], y = part.pos[v * 3 + 1], z = part.pos[v * 3 + 2];
          P.push(x, y, z); N.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
          const cc = (part.col && part.col[v]) || color; _c.copy(cc); C.push(_c.r, _c.g, _c.b); M.push(mat[0], mat[1], mat[2]);
          const w = weight(x, y, z, v, part); if (w.length > 4) w.sort((p, q) => q[1] - p[1]); let s = 0; for (let k = 0; k < 4 && k < w.length; k++) s += Math.max(0, w[k][1]);
          for (let k = 0; k < 4; k++) { const e = w[k]; SI.push(e ? e[0] : 0); SW.push(e && s > 0 ? Math.max(0, e[1]) / s : k === 0 && !s ? 1 : 0); }
        }
        I.push(used[a], used[b], used[c]);
      }
    },
    geometry(sc) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P.map(v => v * sc), 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('chibiM', new THREE.Float32BufferAttribute(M, 3));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
      g.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1)); g.computeBoundingSphere(); return g;
    },
  };
}

// ---- looks ---------------------------------------------------------------------------------------------------------------------------------------------
const HAIR_MAX = { bowl: 0.046, bob: 0.042, spiky: 0.03, long: 0.036, pigtails: 0.032, ponytail: 0.028, bun: 0.028, afro: 0.15, mohawk: 0.03, swept: 0.042, bald: 0 };
const HAT_RIM = { cap: at => knots(at, 10, 7, 3, -2), beanie: at => knots(at, 13, 5, -3, -13) };
const SPIKES = (() => { const a = []; for (let i = 0; i < 34; i++) { const y = 1 - (i + 0.5) / 34 * 2, r = Math.sqrt(1 - y * y), t = i * 2.399963; const d = V(Math.cos(t) * r, y, Math.sin(t) * r); if (d.y > -0.3 && !(d.z > 0.5 && d.y < 0.45)) a.push(d); } return a; })();
// hair thickness over the head: { T (metres above the skull), Tb (smooth), s (coverage 0..1), g (strand groove 0..1) }
function hairField(S) {
  const st = S.hair, rim = S.hat ? HAT_RIM[S.hat] : null, hatT = HAIR_MAX[st] + 0.008, o = { T: 0, Tb: 0, s: 0, g: 0 };
  if (st === 'bald') return null;
  return (dx, dy, dz) => {
    const th = Math.atan2(dx, dz), ph = Math.asin(clamp(dy, -1, 1)) * DEG, at = Math.abs(th) * DEG, top = sstep(-10, 60, ph), front = 1 - sstep(45, 78, at);
    let edge = 0, T = 0, W = 2.2, K = 46, gph = 0;
    if (st === 'bowl') { edge = knots(at, 13, 8, -3, -26) + scallop(th, 22, 5) * front; T = 0.026 + 0.016 * top + 0.006 * Math.exp(-Math.max(0, ph - edge) / 7); K = 44; }
    else if (st === 'bob') { edge = knots(at, 15, 4, -36, -40) + scallop(th, 40, 1.5) * front; T = 0.022 + 0.012 * top + 0.02 * (1 - sstep(edge, edge + 30, ph)) * sstep(35, 85, at); K = 52; }
    else if (st === 'spiky') {
      edge = knots(at, 20, 10, -2, -22) + scallop(th, 14, 9) * front; T = 0.018 + 0.01 * top; K = 30;
      let m = 0; for (const p of SPIKES) { const c = dx * p.x + dy * p.y + dz * p.z; if (c > 0.9) m = Math.max(m, 1 - Math.sqrt(2 * (1 - c)) / 0.36); } T += 0.052 * Math.pow(Math.max(0, m), 1.4);
    }
    else if (st === 'long') { edge = knots(at, 14, 2, -40, -50) + 9 * Math.exp(-((th * DEG / 10) ** 2)) + scallop(th, 30, 2) * front; T = 0.022 + 0.012 * top + 0.012 * (1 - sstep(edge, edge + 30, ph)) * sstep(40, 90, at); K = 56; }
    else if (st === 'pigtails') { edge = knots(at, 13, 6, -6, -32) + scallop(th, 26, 4) * front; T = 0.02 + 0.01 * top; K = 40; }
    else if (st === 'ponytail' || st === 'bun') { edge = knots(at, st === 'bun' ? 25 : 27, 15, -4, -30) + scallop(th, 40, 1) * front; T = 0.018 + 0.009 * top; K = 64; }
    else if (st === 'afro') { // coils: many small round tufts (cell bumps), matte (MAT.coil), crevices darkened through g
      const c1 = vnoise(dx * 13, dy * 13, dz * 13), c2 = vnoise(dx * 27 + 3, dy * 27, dz * 27); edge = knots(at, 22, 12, -8, -30); T = 0.1 + 0.045 * top + 0.007 * vnoise(dx * 5, dy * 5, dz * 5) + 0.008 * c1 + 0.004 * c2; W = 3; K = 0;
      gph = clamp(-(c1 * 0.9 + c2 * 0.4), 0, 1); }
    else if (st === 'swept') { edge = knots(at, 16, 8, -3, -26) - 11 * clamp(th / 0.8, -1, 1) * front + scallop(th, 18, 4) * front; T = 0.026 + 0.014 * top + 0.008 * clamp(dx * 3, -1, 1) * top; K = 38; gph = 0.5; }
    else if (st === 'mohawk') {
      let b = Math.atan2(dy, dz); if (b < -Math.PI / 2) b += TAU; const lat = Math.abs(dx);
      const sd = Math.min((0.15 - lat) * 57, (b - 0.5) * 57, (3.75 - b) * 57), fr = (((b - 0.5) * 1.75) % 1 + 1) % 1, tooth = Math.pow(Math.max(0, 1 - Math.abs(fr * 2 - 1)), 0.8);
      o.s = sstep(-2, 2, sd); o.Tb = 0.022; o.T = 0.022 + 0.07 * tooth * (1 - (lat / 0.15) ** 2 * 0.5); o.g = 0;
      if (rim && ph > rim(at) - 3) o.T = Math.min(o.T, hatT - 0.006);
      return o;
    }
    const g = K ? Math.pow(0.5 + 0.5 * Math.cos(th * K + ph / DEG * K * gph), 8) : st === 'afro' ? gph * 0.8 : 0;
    o.Tb = T; o.T = T - 0.0022 * g; o.g = g; o.s = sstep(-W, W, ph - edge);
    if (rim && ph > rim(at) - 3) { o.T = Math.min(o.T, hatT - 0.006); o.Tb = Math.min(o.Tb, hatT - 0.006); }
    return o;
  };
}

const KNOWN = new Set(['scene', 'position', 'heading', 'heightAt', 'snap', 'seed', 'height', 'skin', 'hair', 'hairColor', 'eyes', 'eyeColor', 'marks', 'band', 'hat', 'glasses',
  'outfit', 'colors', 'shadows', 'detail', 'gait', 'style']);
// options createFigure takes that a chibi has no use for: accepted quietly (createFigure({ style: 'chibi', ... }) passes everything through)
const FIGURE_ONLY = new Set(['kind', 'build', 'shoulders', 'hips', 'head', 'limbs', 'arms', 'legs', 'belly', 'muscle', 'hunch', 'bloat', 'beard', 'wet', 'light', 'instance', 'renderer', 'camera', 'quality']);
const ONE_OF = { top: ['tee', 'shirt', 'hoodie', 'dress', 'overalls', 'tank'], bottom: ['shorts', 'pants', 'skirt'], shoes: ['sneakers', 'boots', 'flats'] };
function check(opts) {
  const warn = m => console.warn('[chibi] ' + m);
  for (const k in opts) if (!KNOWN.has(k) && !FIGURE_ONLY.has(k)) warn(`unknown option '${k}' ignored. Options: ${[...KNOWN].join(', ')}`);
  if (opts.hair !== undefined && !CHIBI_HAIR.includes(opts.hair)) warn(`hair '${opts.hair}' is not a style; use one of ${CHIBI_HAIR.join(', ')} (and hairColor for the colour)`);
  if (opts.eyes !== undefined && !CHIBI_EYES.includes(opts.eyes)) warn(`eyes '${opts.eyes}' is not an eye type; use one of ${CHIBI_EYES.join(', ')} (and eyeColor for the colour)`);
  if (opts.hat && !HAT_RIM[opts.hat]) warn(`hat '${opts.hat}' unknown; use 'cap' or 'beanie' (or false)`);
  if (opts.detail !== undefined && !DET[opts.detail]) warn(`detail '${opts.detail}' unknown; use 'high', 'medium' or 'low'`);
  if (opts.skin !== undefined && typeof opts.skin !== 'string' && !(opts.skin >= 0 && opts.skin <= 7)) warn(`skin ${opts.skin}: give 0..7 (CHIBI_SKINS index) or a colour string`);
  const o = opts.outfit || {};
  for (const k in o) { if (ONE_OF[k]) { if (!ONE_OF[k].includes(o[k])) warn(`outfit.${k} '${o[k]}' unknown; use one of ${ONE_OF[k].join(', ')}`); } else if (k !== 'socks' && k !== 'colors') warn(`outfit.${k} unknown; outfit takes top, bottom, shoes, socks, colors`); }
  if (opts.marks) for (const k in opts.marks) if (!['freckles', 'mole', 'eyepatch', 'blush'].includes(k)) warn(`marks.${k} unknown; marks takes freckles, mole, eyepatch ('left' | 'right'), blush (0..1)`);
}
function resolve(opts) {
  check(opts);
  const R = rng((opts.seed ?? 1) + 0.5), r = () => R(), pick = a => a[Math.floor(r() * a.length) % a.length];
  // every random draw happens in a fixed order, so overriding one look never changes the others for a seed
  const skinI = Math.floor(r() * 8), hair = pick(CHIBI_HAIR.slice(0, 10)), bald = r() < 0.04, fancy = r() < 0.14, hc = pick(HAIR_COLORS), fc = pick(FANCY_HAIR);
  const eyes = pick(CHIBI_EYES), ec = skinI > 4 && r() < 0.6 ? pick(EYE_COLORS.slice(0, 3)) : pick(EYE_COLORS), fr = r() < 0.32, mole = r() < 0.15, blush = 0.35 + r() * 0.55;
  const band = r() < 0.2, hatR = r(), glasses = r() < 0.14, patch = r() < 0.04;
  const topR = pick(['tee', 'tee', 'shirt', 'hoodie', 'dress', 'overalls', 'tank', 'tee']), botR = pick(['shorts', 'pants', 'shorts', 'skirt']), shoeR = pick(['sneakers', 'sneakers', 'boots', 'flats']), socks = r() < 0.45;
  const cTop = pick(TOPS), cBot = pick(BOTTOMS), cShoe = pick(SHOES), cAcc = pick(ACCENTS), cHat = pick(TOPS);
  const fj = [r(), r(), r(), r(), r()];
  const o = opts.outfit || {}, oc = { ...(o.colors || {}) }, c = opts.colors || {}, mk = opts.marks || {};
  const skin = c.skin || (typeof opts.skin === 'string' ? opts.skin : CHIBI_SKINS[clamp(Math.floor(opts.skin ?? skinI), 0, 7)]);
  const S = {
    seed: opts.seed ?? 1, height: opts.height || 1.1, detail: DET[opts.detail] ? opts.detail : 'high',
    hair: CHIBI_HAIR.includes(opts.hair) ? opts.hair : (bald ? 'bald' : hair), eyes: CHIBI_EYES.includes(opts.eyes) ? opts.eyes : eyes,
    band: opts.band !== undefined ? !!opts.band : band, hat: opts.hat !== undefined ? (opts.hat || false) : (hatR < 0.1 ? 'cap' : hatR < 0.18 ? 'beanie' : false),
    glasses: opts.glasses !== undefined ? !!opts.glasses : glasses,
    marks: { freckles: mk.freckles ?? fr, mole: mk.mole ?? mole, eyepatch: mk.eyepatch !== undefined ? (mk.eyepatch === true ? 'left' : mk.eyepatch || false) : (patch ? 'left' : false), blush: mk.blush ?? blush },
    outfit: { top: o.top || topR, bottom: o.bottom || botR, shoes: o.shoes || shoeR, socks: o.socks ?? socks },
    face: { dx: 0.158 + fj[0] * 0.018, v: 0.42 + fj[1] * 0.02, size: 0.205 + fj[2] * 0.025, mouth: 0.25 + fj[3] * 0.02, brow: fj[4] },
  };
  if (S.outfit.top === 'dress') S.outfit.bottom = 'skirt';
  if (S.hat && S.hair === 'bun') S.hair = 'ponytail';
  if (S.hat) S.band = false;
  S.colors = {
    skin, hair: c.hair || opts.hairColor || (fancy ? fc : hc), eyes: c.eyes || opts.eyeColor || ec, top: c.top || oc.top || cTop, bottom: c.bottom || oc.bottom || cBot,
    shoes: c.shoes || oc.shoes || cShoe, sole: c.sole || '#f4f1ea', sock: c.sock || '#f7f6f2', accent: c.accent || oc.accent || cAcc,
    band: c.band || (typeof opts.band === 'string' ? opts.band : cAcc), hat: c.hat || cHat, glasses: c.glasses || (typeof opts.glasses === 'string' ? opts.glasses : '#3a2a22'),
  };
  if (S.outfit.top === 'overalls' && !(c.bottom || oc.bottom)) S.colors.bottom = '#3d6fa8';
  return S;
}

// ---- geometry ------------------------------------------------------------------------------------------------------------------------------------------
function buildBody(S) {
  const D = DET[S.detail], B = builder(), C = S.colors, skin = lin(C.skin), hairC = lin(C.hair), top = lin(C.top), bot = lin(C.bottom), shoe = lin(C.shoes);
  const W1 = n => () => [[BI[n], 1]], wHead = W1('head');
  const wTorso = (x, y) => { const h = 1 - sstep(0.27, 0.345, y), c = sstep(0.37, 0.45, y); return [[BI.hips, h], [BI.spine, Math.max(0, 1 - h - c)], [BI.chest, c]]; };
  const local = (x, y, z) => V(x, y, z).add(HC);
  // head (exact normals, warm cheeks, rosy ears)
  const cheekC = skin.clone().lerp(lin('#f08a80'), 0.12), hr = radii('h', D.head);
  B.add(radial(D.head, HC, (dx, dy, dz, i, o) => { o.r = hr[i]; const ch = Math.exp(-(((Math.abs(dx) - 0.5) / 0.22) ** 2) - (((dy + 0.28) / 0.2) ** 2)) * (dz > 0 ? 1 : 0); if (ch > 0.02) o.col = skin.clone().lerp(cheekC, ch); }, headR), skin, MAT.skin, wHead);
  for (const k of [1, -1]) B.add(blob(D.blob - 2, local(0.198 * k, -0.025, -0.012), V(0.03, 0.042, 0.03), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.25 * k, 0.12 * k))), skin.clone().lerp(cheekC, 0.5), MAT.skin, wHead);
  // neck
  B.add(rope([V(0, 0.45, 0), V(0, 0.51, 0), V(0, 0.59, -0.005)], 0.045, skin, D.seg, 100), skin, MAT.skin,
    (x, y) => [[BI.chest, 1 - sstep(0.465, 0.5, y)], [BI.neck, sstep(0.465, 0.5, y) * (1 - sstep(0.53, 0.57, y))], [BI.head, sstep(0.53, 0.57, y)]]);
  // hair, band, hats, strap: shells over the skull that dip under it outside their region (the crossing line is the crisp edge)
  const HN = D.hair, hrH = radii('h', HN), hf = hairField(S), dip = 0.012;
  const shell = (fn, color, mat) => B.add(radial(HN, HC, (dx, dy, dz, i, o) => { const v = fn(dx, dy, dz); o.r = hrH[i] + lerp(-dip, v.T, v.s); o.hide = v.s < 0.02; if (v.col) o.col = v.col; }), color, mat, wHead);
  if (hf) {
    if (S.hair === 'mohawk') { const sb = hairField({ ...S, hair: 'bowl' }), stub = skin.clone().lerp(hairC, 0.45); shell((dx, dy, dz) => { const v = sb(dx, dy, dz); return { T: 0.0016, s: v.s }; }, stub, MAT.skin); }
    const dark = hairC.clone().multiplyScalar(0.82);
    shell((dx, dy, dz) => { const v = hf(dx, dy, dz); return { T: v.T, s: v.s, col: v.g > 0.05 ? hairC.clone().lerp(dark, v.g) : null }; }, hairC, S.hair === 'afro' ? MAT.coil : MAT.hair);
  }
  const hairTop = (dx, dy, dz) => { if (!hf) return 0; const v = hf(dx, dy, dz); return v.s * v.Tb; };
  if (S.band) {
    const bc = lin(C.band);
    shell((dx, dy, dz) => { const th = Math.atan2(dx, dz), ph = Math.asin(dy) * DEG, at = Math.abs(th) * DEG, c = knots(at, 25, 23, 19, 15), hw = 4.2, e = (ph - c) / hw;
      return { T: Math.max(hairTop(dx, dy, dz), 0) + 0.006 + 0.0025 * Math.sqrt(Math.max(0, 1 - e * e)), s: sstep(-1.1, 1.1, (hw - Math.abs(ph - c))) }; }, bc, MAT.soft);
  }
  if (S.hat) {
    const rim = HAT_RIM[S.hat], hatT = HAIR_MAX[S.hair] + 0.008, hc = lin(C.hat), beanie = S.hat === 'beanie';
    shell((dx, dy, dz) => { const th = Math.atan2(dx, dz), ph = Math.asin(dy) * DEG, at = Math.abs(th) * DEG, r0 = rim(at);
      const cuff = beanie ? 0.007 * (1 - sstep(r0 + 10, r0 + 11.5, ph)) : 0, rib = beanie ? 0.0012 * Math.pow(0.5 + 0.5 * Math.cos(th * 48), 2) : 0.0018 * Math.pow(0.5 + 0.5 * Math.cos(th * 6), 30);
      return { T: hatT + cuff + (beanie ? rib : -rib), s: sstep(-1.6, 1.6, ph - r0), col: cuff > 0.003 ? hc.clone().multiplyScalar(0.88) : null }; }, hc, MAT.cloth);
    const R0 = headR(0, 1, 0);
    if (beanie) B.add(blob(D.blob, local(0, R0 + hatT + 0.03, -0.01), V(0.045, 0.042, 0.045), null, 2, (dx, dy, dz) => 0.08 * vnoise(dx * 9, dy * 9, dz * 9)), lin(C.accent), MAT.cloth, wHead);
    else {
      const a = HAT_RIM.cap(0) / DEG, fd = V(0, Math.sin(a), Math.cos(a)), fr = headR(fd.x, fd.y, fd.z) + hatT; // the brim roots on the cap rim
      B.add(blob(D.blob + 4, local(0, fd.y * fr - 0.004, fd.z * fr + 0.05), V(0.12, 0.0075, 0.08), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, 0, 0)), 2.4), hc.clone().multiplyScalar(0.9), MAT.cloth, wHead);
      B.add(blob(D.blob, local(0, R0 + hatT - 0.002, 0), V(0.013, 0.008, 0.013), null, 2), hc, MAT.cloth, wHead);
    }
  }
  // hair extras: ponytail, pigtails, bun, long curtain and side locks
  const tieC = lin(C.accent), hairTube = (pts, r0, r1) => B.add(rope(pts.map(p => local(p[0], p[1], p[2])), u => lerp(r0, r1, Math.pow(u, 1.4)) * (1 + 0.25 * Math.sin(Math.PI * Math.min(1, u * 1.6))), hairC, D.seg, 260 * D.ring), hairC, MAT.hair, wHead);
  if (S.hair === 'ponytail') { hairTube([[0, 0.03, -0.2], [0, 0.0, -0.255], [0, -0.1, -0.29], [0, -0.24, -0.25]], 0.042, 0.012); B.add(blob(D.blob, local(0, 0.03, -0.212), V(0.03, 0.03, 0.018), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0))), tieC, MAT.cloth, wHead); }
  if (S.hair === 'pigtails') for (const k of [1, -1]) { hairTube([[0.19 * k, 0.03, -0.07], [0.25 * k, -0.01, -0.08], [0.29 * k, -0.12, -0.08], [0.26 * k, -0.25, -0.05]], 0.04, 0.012); B.add(blob(D.blob, local(0.205 * k, 0.025, -0.072), V(0.017, 0.03, 0.03), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.5 * k))), tieC, MAT.cloth, wHead); }
  if (S.hair === 'bun') { B.add(blob(D.blob + 6, local(0, 0.19, -0.09), V(0.08, 0.072, 0.08), null, 2, (dx, dy, dz) => 0.03 * Math.cos(Math.atan2(dx, dz) * 7 + dy * 6)), hairC, MAT.hair, wHead); B.add(blob(D.blob, local(0, 0.15, -0.075), V(0.06, 0.016, 0.06), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0))), tieC, MAT.cloth, wHead); }
  if (S.hair === 'long') {
    B.add(blob(D.blob + 8, local(0, -0.13, -0.115), V(0.19, 0.17, 0.085), null, 2.6), hairC, MAT.hair, wHead);
    for (const k of [1, -1]) hairTube([[0.17 * k, 0.0, 0.07], [0.19 * k, -0.1, 0.075], [0.18 * k, -0.21, 0.07], [0.165 * k, -0.27, 0.06]], 0.032, 0.014);
  }
  if (S.marks.eyepatch) {
    const side = S.marks.eyepatch === 'right' ? -1 : 1, F = S.face, e = V(side * F.dx * FW, (F.v - 0.5) * FW, 0.19).normalize(), n = e.clone().cross(V(-side * 0.5, 0.6, -0.6).normalize()).normalize();
    shell((dx, dy, dz) => { const sd = Math.min(2.3 - Math.abs(Math.asin(dx * n.x + dy * n.y + dz * n.z)) * DEG, Math.acos(clamp(dx * e.x + dy * e.y + dz * e.z, -1, 1)) * DEG - 8);
      return { T: Math.max(hairTop(dx, dy, dz), 0) + 0.004, s: sstep(-0.8, 0.8, sd) }; }, lin('#1e1b1e'), MAT.soft);
  }
  if (S.glasses) {
    const gc = lin(C.glasses), F = S.face, tg = new THREE.TorusGeometry(1, 0.0042 / 0.031, 10, 44);
    for (const k of [1, -1]) {
      const d = V(k * F.dx * FW, (F.v - 0.5) * FW, 0.18).normalize(), r = headR(d.x, d.y, d.z), c = local(d.x * r, d.y * r, d.z * r).addScaledVector(d, 0.016), R = F.size * FW * 0.34;
      const m = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), V(d.x * 0.6, 0, 1).normalize()), V(R, R, R));
      B.add(geoPart(tg, m), gc, MAT.frame, wHead);
      const out = c.clone().add(V(k * R, 0.006, -0.004)), hw = HA + 0.012;
      B.add(rope([out, local(k * hw, d.y * r + 0.012, 0.07), local(k * (hw + 0.004), d.y * r + 0.01, -0.05)], 0.0035, gc, 8, 150), gc, MAT.frame, wHead);
      if (k > 0) { const a = c.clone().add(V(-R, 0.004, 0)), b = a.clone().setX(-a.x); B.add(rope([a, V(0, a.y + 0.012, a.z + 0.004), b], 0.0035, gc, 8, 250), gc, MAT.frame, wHead); }
    }
  }
  // torso: skin base (bottom colour below the waist) and garment shells with crisp hems, ribbed collars and hems
  const O = S.outfit, TN = D.torso, tr = radii('t', TN), TC = V(0, TCY, 0), bodyTop = O.top, dress = bodyTop === 'dress';
  B.add(radial(TN, TC, (dx, dy, dz, i, o) => { o.r = tr[i]; const y = TCY + dy * o.r; o.col = y < WAIST + 0.02 ? bot : skin; }), skin, MAT.skin, wTorso);
  const tshell = (sd, off, color, colFn) => B.add(radial(TN, TC, (dx, dy, dz, i, o) => {
    const r = tr[i], p = V(dx * r, TCY + dy * r, dz * r), d = sd(p), s = sstep(-0.0012, 0.0012, d);
    o.r = r + lerp(-0.008, off(p, d), s); o.hide = s < 0.02; if (colFn) o.col = colFn(p, d);
  }), color, MAT.cloth, wTorso);
  const neckD = p => p.y > 0.46 ? Math.hypot(p.x, p.z + 0.004) - (bodyTop === 'tank' || dress ? 0.058 : 0.05) : 1;
  const hemY = bodyTop === 'hoodie' ? 0.285 : dress ? 0.3 : WAIST, rib = (d, w) => d < w ? 0.0025 : 0;
  const shirtSd = p => { let d = Math.min(p.y - hemY, neckD(p)); if (bodyTop === 'tank') d = Math.min(d, 0.058 - Math.abs(p.x) + (p.y < 0.43 ? 1 : 0)); return d; };
  const topDark = top.clone().multiplyScalar(0.9);
  tshell(shirtSd, (p, d) => 0.0055 + rib(d, bodyTop === 'hoodie' ? 0.016 : 0.008) * (bodyTop === 'hoodie' ? 1.6 : 1), top, (p, d) => (d < (bodyTop === 'hoodie' ? 0.016 : 0.008) ? topDark : null));
  if (bodyTop === 'overalls') {
    const bibSd = p => Math.max(Math.min(0.058 - Math.abs(p.x), 0.455 - p.y, p.z), Math.min(0.011 - Math.abs(Math.abs(p.x) - 0.05), p.y - 0.4), WAIST + 0.015 - p.y);
    tshell(bibSd, () => 0.0095, bot, null);
    tshell(p => Math.min(0.026 - Math.abs(p.x), p.y - 0.37, 0.415 - p.y, p.z), () => 0.0118, bot.clone().multiplyScalar(0.85), null);
    for (const k of [1, -1]) { const y = 0.448, z = torsoExtent(y, 0, 1) + 0.011; B.add(blob(D.blob, V(0.05 * k, y, z), V(0.008, 0.008, 0.004), null, 2), lin('#e8c35a'), MAT.frame, wTorso); }
  }
  if (bodyTop === 'hoodie') {
    tshell(p => Math.min(p.y - 0.3, 0.375 - p.y, 0.07 - (p.y - 0.3) * 0.35 - Math.abs(p.x), p.z - 0.02), () => 0.0095, topDark, null);
    B.add(blob(D.blob + 4, V(0, 0.5, -0.06), V(0.112, 0.06, 0.072), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, 0, 0)), 2.2), topDark, MAT.cloth, () => [[BI.chest, 0.7], [BI.neck, 0.3]]);
    for (const k of [1, -1]) {
      const z1 = torsoExtent(0.475, 0.3 * k, 1) + 0.008, z2 = torsoExtent(0.43, 0, 1) + 0.009, z3 = torsoExtent(0.41, 0, 1) + 0.009, sc = lin('#f3f0e8');
      B.add(rope([V(0.024 * k, 0.49, z1 - 0.004), V(0.026 * k, 0.45, z2), V(0.027 * k, 0.415, z3)], 0.0026, sc, 8, 250), sc, MAT.cloth, W1('chest'));
      B.add(blob(6, V(0.027 * k, 0.41, z3 + 0.0005), V(0.0038, 0.008, 0.0038), null, 2), sc.clone().multiplyScalar(0.8), MAT.frame, W1('chest'));
    }
  }
  if (bodyTop === 'shirt') {
    tshell(p => Math.min(0.016 - neckD(p), neckD(p) + 0.003, p.z > 0 ? 1 : 0.02 + p.z * 0.3), (p, d) => 0.0085, lin('#fbfaf6'), null);
    for (const y of [0.44, 0.405, 0.37]) { const z = torsoExtent(y, 0, 1) + 0.0062; B.add(blob(6, V(0, y, z), V(0.0055, 0.0055, 0.0025), null, 2), lin('#fbfaf6'), MAT.frame, wTorso); }
  }
  // skirt (and dress): a pleated flared shell with an inner wall and a rolled hem
  if (O.bottom === 'skirt') {
    const yT = 0.318, yH = dress ? 0.165 : 0.19, A0 = torsoExtent(yT, 1, 0) + 0.008, BF = torsoExtent(yT, 0, 1) + 0.008, BB = torsoExtent(yT, 0, -1) + 0.008;
    const segs = Math.max(24, D.seg * 3), rows = Math.max(6, Math.round(14 * D.ring + 4)), pos = [], idx = [], cc = dress ? top : bot, skirtCol = [];
    const ring = (y, sc, inset) => { for (let j = 0; j < segs; j++) { const a = j / segs * TAU, sn = Math.sin(a), cs = Math.cos(a), pl = 1 + 0.035 * ((sc - 1) / 0.5) * Math.sin(a * 14); pos.push(-spow(sn, 0.87) * (A0 * sc * pl - inset), y, spow(cs, 0.87) * ((cs > 0 ? BF : BB) * sc * pl - inset)); skirtCol.push(cc); } };
    const prof = t => 1 + 0.5 * Math.pow(t, 1.25);
    for (let k = 0; k <= rows; k++) { const t = k / rows; ring(lerp(yT, yH, t), prof(t), 0); }
    ring(yH - 0.003, prof(1), 0.0025); ring(yH, prof(1), 0.005);
    for (let k = rows; k >= 0; k--) { const t = k / rows; ring(lerp(yT, yH, t), prof(t), 0.005); }
    const nr = pos.length / 3 / segs;
    for (let k = 0; k < nr - 1; k++) for (let j = 0; j < segs; j++) { const a = k * segs + j, b = k * segs + (j + 1) % segs, c = (k + 1) * segs + (j + 1) % segs, d = (k + 1) * segs + j; idx.push(a, b, c, a, c, d); }
    B.add({ pos: new Float32Array(pos), idx, col: skirtCol }, cc, MAT.cloth, (x, y) => { const k = 0.55 * Math.pow(sstep(yT, yH, y), 1.2), l = sstep(-0.03, 0.03, x); return [[BI.hips, 1 - k], [BI.thighL, k * l], [BI.thighR, k * (1 - l)]]; });
  }
  // limbs
  const sleeve = { tee: 0.075, shirt: 0.168, hoodie: 0.168, dress: 0.055, overalls: 0.075, tank: 0 }[bodyTop] ?? 0.075;
  for (const [sd, k] of [['L', 1], ['R', -1]]) {
    const m = p => V(p.x * k, p.y, p.z), sh0 = SH.clone().addScaledVector(ARM_DIR, -0.02);
    const pts = [m(sh0), m(SH), m(ELB), m(WRIST)], L = 0.02 + UPPER + LOWER, sE = 0.02 + UPPER;
    const rArm = s => 0.0265 - 0.006 * sstep(0, L, s) - 0.0015 * Math.exp(-(((s - sE) / 0.018) ** 2));
    const bands = [];
    if (sleeve > 0) {
      if (bodyTop === 'dress') bands.push({ to: sleeve, r: s => rArm(s) + 0.004 + 0.011 * Math.pow(Math.sin(Math.PI * clamp(s / sleeve, 0, 1)), 0.5), col: top });
      else if (sleeve > 0.1) bands.push({ to: sleeve - 0.012, r: s => rArm(s) + 0.0065, col: top }, { to: sleeve, r: s => rArm(s) + 0.0082, col: topDark });
      else bands.push({ to: sleeve, r: s => rArm(s) + 0.0075 + 0.004 * sstep(0.03, sleeve, s), col: top });
    }
    bands.push({ to: Infinity, r: rArm, col: skin });
    const arm = tube(pts, bandRings(bands, L, Math.max(10, Math.round(L * 280 * D.ring))), D.seg);
    B.add(arm, skin, MAT.skin, (x, y, z, i, part) => {
      const s = part.u[i] * part.L, lo = sstep(sE - 0.02, sE + 0.02, s), up = 1 - lo, wc = 0.6 * (1 - sstep(0, 0.035, s)), hd = lo * 0.7 * sstep(L - 0.012, L, s);
      return [[BI['upperArm' + sd], up * (1 - wc)], [BI.chest, up * wc], [BI['lowerArm' + sd], lo - hd], [BI['hand' + sd], hd]];
    });
    // mitten hand + thumb
    const hq = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), m(HAND_DIR).normalize());
    B.add(blob(D.blob + 1, m(HANDC), V(0.0185, 0.03, 0.0255), hq, 2.3), skin, MAT.skin, W1('hand' + sd));
    B.add(blob(D.blob - 2, m(HANDC.clone().add(V(-0.004, 0.006, 0.021))), V(0.0105, 0.0165, 0.0105), hq.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.55, 0, 0))), 2.1), skin, MAT.skin, W1('hand' + sd));
    // leg
    const lp = [m(V(HIP.x, 0.292, 0)), m(HIP), m(KNEE), m(ANKLE)], LL = 0.027 + 0.1 + 0.098, sK = 0.127;
    const rLeg = s => 0.037 - 0.0085 * sstep(0, LL, s) - 0.0015 * Math.exp(-(((s - sK) / 0.02) ** 2));
    const lb = [], sockTop = O.shoes === 'boots' ? 0.2 : 0.168;
    if (O.bottom === 'shorts') lb.push({ to: 0.1, r: s => rLeg(s) + 0.009 + 0.006 * sstep(0.05, 0.1, s), col: bot });
    else if (O.bottom === 'pants') lb.push({ to: 0.214, r: s => rLeg(s) + 0.007 + 0.003 * sstep(0.15, 0.214, s), col: bot });
    if (O.socks && O.bottom !== 'pants') lb.push({ to: sockTop, r: rLeg, col: skin }, { to: sockTop + 0.012, r: s => rLeg(s) + 0.004, col: lin(C.sock) }, { to: Infinity, r: s => rLeg(s) + 0.0025, col: lin(C.sock) });
    else lb.push({ to: Infinity, r: rLeg, col: skin });
    const leg = tube(lp, bandRings(lb, LL, Math.max(10, Math.round(LL * 280 * D.ring))), D.seg);
    B.add(leg, skin, MAT.skin, (x, y, z, i, part) => {
      const s = part.u[i] * part.L, lo = sstep(sK - 0.022, sK + 0.022, s), up = 1 - lo, wh = 0.6 * (1 - sstep(0, 0.04, s)), ft = lo * 0.8 * sstep(LL - 0.02, LL, s);
      return [[BI['thigh' + sd], up * (1 - wh)], [BI.hips, up * wh], [BI['shin' + sd], lo - ft], [BI['foot' + sd], ft]];
    });
    // shoes: upper, sole, laces / strap
    const boots = O.shoes === 'boots', flats = O.shoes === 'flats', yq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.07 * k, 0));
    const wShoe = (x, y, z) => { const t = 0.85 * sstep(TOE.z - 0.012, TOE.z + 0.025, z); return [[BI['foot' + sd], 1 - t], [BI['toe' + sd], t]]; };
    const shoeC = boots ? lin(C.shoes === '#f5f4ef' ? '#7a4b2a' : C.shoes) : shoe;
    B.add(blob(D.blob + 2, m(V(HIP.x, flats ? 0.03 : boots ? 0.05 : 0.037, 0.022)), V(0.041, flats ? 0.028 : boots ? 0.052 : 0.038, 0.069), yq, 2.6), shoeC, MAT.shoe, wShoe);
    B.add(blob(D.blob, m(V(HIP.x, 0.011, 0.022)), V(0.0445, 0.012, 0.0725), yq, 3.2), boots ? lin('#2e2620') : lin(C.sole), MAT.sole, wShoe);
    if (!flats && !boots) B.add(blob(D.blob - 2, m(V(HIP.x, 0.066, 0.034)), V(0.021, 0.012, 0.034), yq.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, 0, 0))), 2.4), lin(C.sole), MAT.soft, wShoe);
    if (flats) B.add(blob(D.blob, m(V(HIP.x, 0.052, 0.012)), V(0.043, 0.005, 0.012), yq, 2.5), shoeC.clone().multiplyScalar(0.7), MAT.shoe, wShoe);
    if (boots) B.add(blob(D.blob, m(V(HIP.x, 0.098, 0.0)), V(0.044, 0.008, 0.044), null, 2.4), shoeC.clone().multiplyScalar(0.8), MAT.shoe, wShoe);
  }
  return B;
}
// the face shell: the front of the skull lifted 0.9 mm, UVs from the front projection, exact head normals (shading matches the head below)
function faceGeometry(detail, sc) {
  const nx = DET[detail].face, ny = Math.round(nx * 0.72), pos = [], nor = [], uv = [], idx = [], hb = BONES[BI.head][2], n = new Float32Array(3);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const th = lerp(-84, 84, i / nx) / DEG, ph = lerp(-64, 40, j / ny) / DEG, dx = Math.sin(th) * Math.cos(ph), dy = Math.sin(ph), dz = Math.cos(th) * Math.cos(ph), r = headR(dx, dy, dz) + 0.0009;
    const x = dx * r, y = HC.y + dy * r, z = dz * r; pos.push((x - hb.x) * sc, (y - hb.y) * sc, (z - hb.z) * sc); radialNormal(headR, dx, dy, dz, n, 0); nor.push(n[0], n[1], n[2]); uv.push(0.5 + x / FW, 0.5 + (y - HC.y) / FW);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1; idx.push(a, b, c, a, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('chibiUV', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}

// ---- the face atlas (anti-aliased vector paths into channel masks; colours are applied in the shader) -----------------------------------------------
const EYE = {
  round: { w: 0.27, ht: 0.3, hb: 0.24, e: 2.2, tilt: 0, lid: 0.055, low: 0.016, lash: 0, iris: 0.23, pupil: 0.45, hl: 'two' },
  dot: { dot: true, w: 0.12, ht: 0.165, hb: 0.165, e: 2, iris: 0.19, hl: 'small' },
  sparkle: { w: 0.29, ht: 0.36, hb: 0.28, e: 2.1, tilt: 0.05, lid: 0.066, low: 0.018, lash: 2, iris: 0.275, pupil: 0.36, hl: 'sparkle' },
  sleepy: { w: 0.29, ht: 0.1, hb: 0.22, e: 2.4, tilt: -0.04, lid: 0.062, low: 0.014, lash: 0, iris: 0.22, pupil: 0.45, hl: 'two' },
  happy: { arc: true, w: 0.26, ht: 0.3, hb: 0.24, e: 2.2, lid: 0.058, iris: 0.22, hl: 'two' },
  wide: { w: 0.29, ht: 0.33, hb: 0.3, e: 2.0, tilt: 0, lid: 0.042, low: 0.02, lowFull: true, iris: 0.155, pupil: 0.5, hl: 'small' },
  narrow: { w: 0.3, ht: 0.13, hb: 0.11, e: 2.4, tilt: 0.06, lid: 0.055, low: 0.014, iris: 0.17, pupil: 0.5, hl: 'small' },
  cat: { w: 0.29, ht: 0.26, hb: 0.2, e: 2.3, tilt: 0.16, lid: 0.062, low: 0.016, lash: 1, wing: true, iris: 0.22, pupil: 0.2, slit: true, hl: 'two' },
  button: { dot: true, w: 0.2, ht: 0.25, hb: 0.25, e: 2, iris: 0.27, hl: 'big' },
  lashes: { w: 0.27, ht: 0.31, hb: 0.24, e: 2.2, tilt: 0.04, lid: 0.07, low: 0.018, lash: 3, lowLash: true, iris: 0.23, pupil: 0.42, hl: 'two' },
  droopy: { w: 0.27, ht: 0.27, hb: 0.25, e: 2.2, tilt: -0.14, lid: 0.05, low: 0.016, iris: 0.23, pupil: 0.45, hl: 'two' },
};
const MOUTHS = ['rest', 'smile', 'joy', 'frown', 'sad', 'surprise', 'anger', 'fear', 'M', 'A', 'E', 'I', 'O', 'U', 'F', 'L'];
const BROWS = { neutral: [[0.2, 0.56], [0.5, 0.42], [0.8, 0.5]], raised: [[0.2, 0.44], [0.5, 0.27], [0.8, 0.36]], angry: [[0.2, 0.4], [0.5, 0.45], [0.8, 0.63]],
  sad: [[0.2, 0.6], [0.5, 0.5], [0.8, 0.36]], worried: [[0.2, 0.5], [0.5, 0.37], [0.8, 0.25]], flat: [[0.2, 0.52], [0.5, 0.47], [0.8, 0.52]] };
const BROW_NAMES = Object.keys(BROWS);
const OPEN_VIS = new Set(['A', 'E', 'O', 'L', 'joy', 'surprise']);
function eyePts(E, n = 96) {
  const p = [];
  for (let k = 0; k < n; k++) {
    const a = Math.PI + k / n * TAU, c = Math.cos(a), s = Math.sin(a), x = 0.5 + E.w * spow(c, 2 / E.e);
    p.push([x, 0.5 + (s < 0 ? E.ht : E.hb) * spow(s, 2 / E.e) - (E.tilt || 0) * 0.5 * (0.5 - x) / E.w]);
  }
  return p;
}
const poly = (ctx, pts) => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); };
function lidCrescent(ctx, P, E, scale = 1) {
  const h = P.length / 2, top = P.slice(0, h + 1), out = [];
  for (let k = 0; k <= h; k++) {
    const a = top[Math.max(0, k - 1)], b = top[Math.min(h, k + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1, s = k / h;
    const th = E.lid * scale * (0.2 + 0.8 * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.08)), 0.55)) * (1 + 0.4 * (1 - s));
    out.push([top[k][0] + ty / l * th, top[k][1] - tx / l * th]);
  }
  poly(ctx, top.concat(out.reverse())); ctx.fill();
}
function drawEye(ctx, ch, E, state) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const P = eyePts(E), x0 = 0.5 - E.w, yOut = P[0][1];
  if (state === 'X') { if (ch === 1) { ctx.lineWidth = 0.06; ctx.beginPath(); ctx.moveTo(0.36, 0.36); ctx.lineTo(0.64, 0.64); ctx.moveTo(0.64, 0.36); ctx.lineTo(0.36, 0.64); ctx.stroke(); } return; }
  if (state === 'closed' || (state === 'half' && E.dot)) {
    if (ch === 1) { const lw = E.dot ? 0.045 : E.lid * 0.85; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(0.5 - E.w * 0.95, 0.5 + 0.02); ctx.quadraticCurveTo(0.5, 0.5 + 0.13, 0.5 + E.w * 0.95, 0.5 + 0.02); ctx.stroke();
      if (E.lash) { ctx.lineWidth = lw * 0.6; for (let i = 0; i < E.lash; i++) { ctx.beginPath(); ctx.moveTo(x0 + 0.04 + i * 0.05, 0.53 + i * 0.02); ctx.lineTo(x0 - 0.01 + i * 0.045, 0.6 + i * 0.02); ctx.stroke(); } } }
    return;
  }
  if (state === 'happy' || E.arc) {
    if (ch === 1) { ctx.lineWidth = E.dot ? 0.05 : E.lid; ctx.beginPath(); ctx.moveTo(0.5 - E.w * 0.9, 0.57); ctx.quadraticCurveTo(0.5, 0.57 - (E.dot ? 0.2 : 0.3), 0.5 + E.w * 0.9, 0.57); ctx.stroke(); }
    return;
  }
  const half = state === 'half', ycut = 0.5 - E.ht + (E.ht + E.hb) * 0.5;
  if (ch === 0 || ch === 2) {
    ctx.save(); if (half) { ctx.beginPath(); ctx.rect(0, ycut, 1, 1); ctx.clip(); }
    poly(ctx, P); if (ch === 0) ctx.fill(); else if (!E.dot) { ctx.clip(); const g = ctx.createLinearGradient(0, 0.5 - E.ht, 0, 0.5 - E.ht + 0.24); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(0, half ? ycut : 0, 1, 0.5 + E.ht); }
    ctx.restore();
  }
  if (ch !== 1 || E.dot) return;
  if (half) { // lowered lid: a line across the cut
    let xl = 1, xr = 0; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; if ((a[1] - ycut) * (b[1] - ycut) <= 0) { const x = a[0] + (b[0] - a[0]) * ((ycut - a[1]) / ((b[1] - a[1]) || 1e-9)); xl = Math.min(xl, x); xr = Math.max(xr, x); } }
    ctx.lineWidth = E.lid * 1.05; ctx.beginPath(); ctx.moveTo(xl - 0.01, ycut); ctx.quadraticCurveTo(0.5, ycut + 0.03, xr, ycut); ctx.stroke();
  } else {
    lidCrescent(ctx, P, E);
    if (E.wing) { poly(ctx, [[x0 + 0.03, yOut - 0.025], [x0 - 0.075, yOut - 0.08], [x0 + 0.01, yOut + 0.012]]); ctx.fill(); }
    for (let i = 0; i < (E.lash || 0); i++) { const k = Math.round((0.04 + 0.1 * i) * P.length / 2), b = P[k], ln = 0.065 + 0.012 * (E.lash - i); poly(ctx, [[b[0] + 0.016, b[1] + 0.004], [b[0] - ln * 0.75, b[1] - ln * 0.8], [b[0] - 0.012, b[1] + 0.012]]); ctx.fill(); }
  }
  // lower line (outer part, or all of it)
  ctx.lineWidth = E.low || 0.015; ctx.beginPath(); const n = P.length, from = E.lowFull ? n / 2 + 4 : Math.round(n * 0.78), to = n - 2;
  for (let k = from; k <= to; k++) (k === from ? ctx.moveTo(P[k][0], P[k][1]) : ctx.lineTo(P[k][0], P[k][1])); ctx.stroke();
  if (E.lowLash) { ctx.lineWidth = 0.012; for (let i = 0; i < 2; i++) { const b = P[n - 6 - i * 5]; ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[0] - 0.035, b[1] + 0.03); ctx.stroke(); } }
}
function drawIris(ctx, ch, E) {
  const c = 0.5, R = 0.45, disc = (x, y, r, ry = r) => { ctx.beginPath(); ctx.ellipse(x, y, r, ry, 0, 0, TAU); ctx.fill(); };
  if (ch === 0) disc(c, c, R);
  else if (ch === 1) { if (E.dot) disc(c, c, R); else if (E.slit) disc(c, c, 0.075, 0.34); else disc(c, c + 0.02, R * E.pupil); }
  else if (ch === 2) {
    const hl = E.hl;
    if (hl === 'two') { disc(0.35, 0.32, 0.13); disc(0.64, 0.66, 0.055); }
    else if (hl === 'small') { disc(0.37, 0.34, 0.11); disc(0.62, 0.64, 0.04); }
    else if (hl === 'big') { disc(0.34, 0.31, 0.16); disc(0.63, 0.63, 0.075); }
    else { ctx.save(); ctx.translate(0.34, 0.3); ctx.rotate(-0.5); disc(0, 0, 0.16, 0.12); ctx.restore(); disc(0.66, 0.66, 0.07); disc(0.62, 0.42, 0.03);
      ctx.beginPath(); const sx = 0.72, sy = 0.28, s = 0.08; ctx.moveTo(sx, sy - s); ctx.quadraticCurveTo(sx, sy, sx + s, sy); ctx.quadraticCurveTo(sx, sy, sx, sy + s); ctx.quadraticCurveTo(sx, sy, sx - s, sy); ctx.quadraticCurveTo(sx, sy, sx, sy - s); ctx.fill(); }
  } else {
    if (E.dot) { ctx.globalAlpha = 0.25; disc(c, c, R); ctx.globalAlpha = 1; return; }
    const g = ctx.createRadialGradient(c, 0.72, 0.03, c, c, R); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.78)'); g.addColorStop(1, 'rgba(255,255,255,0.32)');
    ctx.fillStyle = g; disc(c, c, R); ctx.fillStyle = '#fff';
    ctx.globalAlpha = 0.22; ctx.lineWidth = 0.012; for (let i = 0; i < 28; i++) { const a = i / 28 * TAU + 0.1 * Math.sin(i * 3.1); ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * 0.17, c + Math.sin(a) * 0.17); ctx.lineTo(c + Math.cos(a) * 0.4, c + Math.sin(a) * 0.4); ctx.stroke(); }
    ctx.globalAlpha = 0.35; disc(c, 0.76, 0.27, 0.11); ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-out';
    const t = ctx.createLinearGradient(0, 0.05, 0, 0.52); t.addColorStop(0, 'rgba(0,0,0,0.55)'); t.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = t; ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = '#000'; ctx.globalAlpha = 0.5; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.arc(c, c, 0.425, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#fff';
  }
}
// mouths: R ink, G inside, B tongue, A teeth
function drawMouth(ctx, ch, name) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const el = (x, y, rx, ry) => () => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); };
  const rr = (x, y, w, h, r) => () => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
  let shape = null, line = null, tongue = null, teeth = null, extra = null, lw = 0.034;
  switch (name) {
    case 'rest': line = () => { ctx.moveTo(0.4, 0.49); ctx.quadraticCurveTo(0.5, 0.545, 0.6, 0.49); }; break;
    case 'smile': line = () => { ctx.moveTo(0.33, 0.45); ctx.quadraticCurveTo(0.5, 0.63, 0.67, 0.45); }; extra = () => { ctx.lineWidth = 0.022; ctx.beginPath(); ctx.moveTo(0.315, 0.425); ctx.lineTo(0.34, 0.47); ctx.moveTo(0.685, 0.425); ctx.lineTo(0.66, 0.47); ctx.stroke(); }; break;
    case 'joy': shape = () => { ctx.beginPath(); ctx.moveTo(0.31, 0.42); ctx.quadraticCurveTo(0.5, 0.46, 0.69, 0.42); ctx.bezierCurveTo(0.68, 0.7, 0.32, 0.7, 0.31, 0.42); ctx.closePath(); };
      tongue = el(0.5, 0.63, 0.12, 0.07); teeth = () => { ctx.beginPath(); ctx.rect(0.28, 0.38, 0.44, 0.085); }; break;
    case 'frown': line = () => { ctx.moveTo(0.38, 0.54); ctx.quadraticCurveTo(0.5, 0.45, 0.62, 0.54); }; break;
    case 'sad': line = () => { ctx.moveTo(0.37, 0.55); ctx.bezierCurveTo(0.43, 0.48, 0.47, 0.5, 0.5, 0.49); ctx.bezierCurveTo(0.53, 0.5, 0.57, 0.48, 0.63, 0.55); }; lw = 0.03; break;
    case 'surprise': shape = el(0.5, 0.53, 0.068, 0.088); tongue = el(0.5, 0.6, 0.05, 0.03); break;
    case 'anger': shape = rr(0.35, 0.45, 0.3, 0.13, 0.045); teeth = () => { ctx.beginPath(); ctx.rect(0, 0, 1, 1); };
      extra = () => { ctx.lineWidth = 0.016; ctx.beginPath(); ctx.moveTo(0.355, 0.515); ctx.lineTo(0.645, 0.515); for (const x of [0.43, 0.5, 0.57]) { ctx.moveTo(x, 0.455); ctx.lineTo(x, 0.575); } ctx.stroke(); }; break;
    case 'fear': shape = () => { ctx.beginPath(); ctx.moveTo(0.36, 0.53); ctx.bezierCurveTo(0.4, 0.46, 0.45, 0.47, 0.5, 0.5); ctx.bezierCurveTo(0.55, 0.47, 0.6, 0.46, 0.64, 0.53); ctx.bezierCurveTo(0.58, 0.6, 0.42, 0.6, 0.36, 0.53); ctx.closePath(); };
      teeth = () => { ctx.beginPath(); ctx.rect(0.3, 0.44, 0.4, 0.07); }; break;
    case 'M': line = () => { ctx.moveTo(0.41, 0.5); ctx.quadraticCurveTo(0.5, 0.515, 0.59, 0.5); }; extra = () => { ctx.lineWidth = 0.018; ctx.beginPath(); ctx.moveTo(0.405, 0.485); ctx.lineTo(0.405, 0.515); ctx.moveTo(0.595, 0.485); ctx.lineTo(0.595, 0.515); ctx.stroke(); }; break;
    case 'A': shape = el(0.5, 0.52, 0.09, 0.1); tongue = el(0.5, 0.61, 0.075, 0.05); teeth = () => { ctx.beginPath(); ctx.rect(0.38, 0.4, 0.24, 0.05); }; break;
    case 'E': shape = rr(0.37, 0.46, 0.26, 0.1, 0.05); tongue = el(0.5, 0.57, 0.08, 0.03); teeth = () => { ctx.beginPath(); ctx.rect(0.35, 0.44, 0.3, 0.04); }; break;
    case 'I': shape = rr(0.38, 0.47, 0.24, 0.065, 0.032); teeth = () => { ctx.beginPath(); ctx.rect(0, 0, 1, 1); }; extra = () => { ctx.lineWidth = 0.012; ctx.beginPath(); ctx.moveTo(0.39, 0.5025); ctx.lineTo(0.61, 0.5025); ctx.stroke(); }; break;
    case 'O': shape = el(0.5, 0.52, 0.072, 0.088); tongue = el(0.5, 0.59, 0.05, 0.03); break;
    case 'U': shape = el(0.5, 0.51, 0.045, 0.052); break;
    case 'F': line = () => { ctx.moveTo(0.4, 0.52); ctx.quadraticCurveTo(0.5, 0.53, 0.6, 0.52); }; shape = rr(0.445, 0.47, 0.11, 0.045, 0.012); teeth = () => { ctx.beginPath(); ctx.rect(0, 0, 1, 1); }; break;
    case 'L': shape = el(0.5, 0.52, 0.09, 0.075); tongue = el(0.5, 0.47, 0.06, 0.04); teeth = () => { ctx.beginPath(); ctx.rect(0.38, 0.43, 0.24, 0.025); }; break;
  }
  const clipShape = () => { shape(); ctx.clip(); };
  if (ch === 0) {
    if (shape) { shape(); ctx.lineWidth = 0.028; ctx.stroke(); }
    if (line) { ctx.beginPath(); line(); ctx.lineWidth = lw; ctx.stroke(); }
    if (extra) extra();
  } else if (ch === 1 && shape) { shape(); ctx.fill(); }
  else if (ch === 2 && shape && tongue) { ctx.save(); clipShape(); tongue(); ctx.fill(); ctx.restore(); }
  else if (ch === 3 && shape && teeth) { ctx.save(); clipShape(); teeth(); ctx.fill(); ctx.restore(); }
}
function drawBrow(ctx, ch, pts) {
  if (ch !== 0) return;
  const [a, c, b] = pts, top = [], bot = [];
  for (let k = 0; k <= 32; k++) {
    const t = k / 32, x = (1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], y = (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1];
    const tx = 2 * (1 - t) * (c[0] - a[0]) + 2 * t * (b[0] - c[0]), ty = 2 * (1 - t) * (c[1] - a[1]) + 2 * t * (b[1] - c[1]), l = Math.hypot(tx, ty), th = 0.075 * (0.3 + 0.7 * Math.pow(Math.sin(Math.PI * (0.12 + 0.8 * t)), 0.6));
    top.push([x + ty / l * th / 2, y - tx / l * th / 2]); bot.push([x - ty / l * th / 2, y + tx / l * th / 2]);
  }
  ctx.lineJoin = 'round'; ctx.lineWidth = 0.02; poly(ctx, top.concat(bot.reverse())); ctx.fill(); ctx.stroke();
}
let ATLAS = null;
function packAtlas(W, H, cell, cells) {
  const mk = () => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: W, height: H }) : null);
  const cv = mk(), ctx = cv && cv.getContext('2d', { willReadFrequently: true });
  let data, w = W, h = H;
  if (!ctx) { data = new Uint8Array(4); w = h = 1; }
  else {
    data = new Uint8Array(W * H * 4); const gx = W / cell;
    for (let ch = 0; ch < 4; ch++) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      cells.forEach((fn, i) => { if (!fn) return; ctx.save(); ctx.translate((i % gx) * cell, Math.floor(i / gx) * cell); ctx.scale(cell, cell); ctx.beginPath(); ctx.rect(0, 0, 1, 1); ctx.clip(); ctx.fillStyle = ctx.strokeStyle = '#fff'; fn(ctx, ch); ctx.restore(); });
      const img = ctx.getImageData(0, 0, W, H).data; for (let p = 0, n = W * H; p < n; p++) data[p * 4 + ch] = img[p * 4 + 3];
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat); t.generateMipmaps = w > 1; t.minFilter = w > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
function atlases() {
  if (ATLAS) return ATLAS;
  const eyeCells = [];
  CHIBI_EYES.forEach((n, i) => { const E = EYE[n]; ['open', 'half', 'closed', 'happy'].forEach((s, k) => (eyeCells[i * 5 + k] = (ctx, ch) => drawEye(ctx, ch, E, s))); eyeCells[i * 5 + 4] = (ctx, ch) => drawIris(ctx, ch, E); });
  eyeCells[55] = (ctx, ch) => drawEye(ctx, ch, EYE.round, 'X');
  const featCells = MOUTHS.map(n => (ctx, ch) => drawMouth(ctx, ch, n)); BROW_NAMES.forEach((n, i) => (featCells[16 + i] = (ctx, ch) => drawBrow(ctx, ch, BROWS[n])));
  ATLAS = { eyes: packAtlas(2048, 2048, 256, eyeCells), feat: packAtlas(2048, 1024, 256, featCells), users: 0 };
  return ATLAS;
}

// ---- materials: soft toon / PBR hybrid ----------------------------------------------------------------------------------------------------------------
function patchLights(src) {
  return src.replace('vec3 irradiance = dotNL * directLight.color;', `vec3 irradiance = dotNL * directLight.color;
	float chibiNL = dot( geometryNormal, directLight.direction );
	float chibiW = saturate( ( chibiNL + 0.42 ) / 1.42 );
	float chibiT = mix( chibiW * chibiW * ( 3.0 - 2.0 * chibiW ), smoothstep( 0.3, 0.62, chibiW ), 0.42 );
	float chibiBand = saturate( 1.0 - abs( chibiNL + 0.08 ) * 3.2 );
	vec3 chibiIrr = directLight.color * ( chibiT + vChibiM.x * chibiBand * vec3( 0.34, 0.08, 0.035 ) );
	float chibiFr = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 4.0 );
	chibiIrr += directLight.color * chibiFr * saturate( chibiNL + 0.55 ) * ( vChibiM.z < 0.5 ? 0.5 : 0.28 );
	if ( vChibiM.z > 1.5 && vChibiM.z < 2.5 ) {
		vec3 chibiTn = vChibiUp - geometryNormal * dot( geometryNormal, vChibiUp ) + geometryNormal * 0.18; chibiTn *= inversesqrt( max( dot( chibiTn, chibiTn ), 1e-8 ) );
		vec3 chibiH = directLight.direction + geometryViewDir; float chibiTH = dot( chibiTn, chibiH * inversesqrt( max( dot( chibiH, chibiH ), 1e-8 ) ) );
		reflectedLight.directSpecular += directLight.color * pow( sqrt( max( 0.0, 1.0 - chibiTH * chibiTH ) ), 110.0 ) * 0.2 * saturate( chibiNL + 0.25 );
	}`).replace('reflectedLight.directDiffuse += irradiance', 'reflectedLight.directDiffuse += chibiIrr');
}
// cast shadows on a chibi keep half the light: a hat or fringe shadow on a toon face reads as a soft tone, not a dark stain (the terminator still comes from
// chibiT). Matched per line, so a three version whose shadow lines differ just keeps full shadows.
const softShadows = (src) => src.split('\n').map(l => (/getShadow\(/.test(l) && /\) : 1\.0;/.test(l) ? l.replace(/getShadow\(/, 'chibiShade( getShadow(').replace(/\) : 1\.0;/, ') ) : 1.0;') : l)).join('\n');
const RIM = `{ float chibiF0 = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 3.0 );
	totalEmissiveRadiance += chibiF0 * ( vChibiM.z < 0.5 ? 0.42 : 0.26 ) * ( irradiance + iblIrradiance ) * RECIPROCAL_PI * mix( vec3( 1.0 ), diffuseColor.rgb, 0.6 ); }`;
const FACE_PARS = `
uniform sampler2D chibiEyes;
uniform sampler2D chibiFeat;
uniform vec4 chibiEyeA; uniform vec4 chibiEyeB; uniform vec4 chibiIris; uniform vec4 chibiEyeGeo; uniform vec4 chibiMouth; uniform vec4 chibiMouthPos; uniform vec4 chibiBrow; uniform vec4 chibiBrowPos;
uniform vec4 chibiMarks; uniform vec2 chibiLook; uniform vec3 chibiInk; uniform vec3 chibiIrisCol; uniform vec3 chibiSclera; uniform vec3 chibiBrowCol; uniform vec3 chibiBlushCol; uniform vec3 chibiMouthCol; uniform vec3 chibiFreckCol;
uniform vec4 chibiFreck[ 16 ]; uniform vec3 chibiMole;
varying vec2 vChibiUV;
vec4 chibiCell( sampler2D t, vec2 g, float c, vec2 p ) {
	float inside = step( 0.0, p.x ) * step( 0.0, p.y ) * step( p.x, 1.0 ) * step( p.y, 1.0 );
	float cy = floor( ( c + 0.5 ) / g.x ), cx = c - cy * g.x;
	p = clamp( p, 0.008, 0.992 );
	return inside * texture2D( t, vec2( ( cx + p.x ) / g.x, ( cy + 1.0 - p.y ) / g.y ) );
}
void chibiOver( inout vec4 d, vec3 c, float a ) { float o = a + d.a * ( 1.0 - a ); d.rgb = o > 1e-4 ? ( c * a + d.rgb * d.a * ( 1.0 - a ) ) / o : c; d.a = o; }
void chibiEye( inout vec4 d, inout vec3 emi, inout float gloss, vec2 uv, float side, vec4 E ) {
	vec2 c = vec2( 0.5 + side * chibiEyeGeo.x, chibiEyeGeo.y );
	float sz = chibiEyeGeo.z * E.w;
	vec2 q = ( uv - c ) / sz;
	if ( abs( chibiIris.w - ( side < 0.0 ? 0.0 : 1.0 ) ) < 0.1 ) {
		vec2 pq = q / vec2( 0.4, 0.35 ); float pr = length( pq );
		vec3 pc = vec3( 0.03, 0.026, 0.03 ) + 0.07 * ( 1.0 - smoothstep( 0.0, 0.6, length( pq - vec2( -0.35, 0.4 ) ) ) );
		pc = mix( pc, vec3( 0.12, 0.1, 0.1 ), smoothstep( 0.8, 0.86, pr ) * ( 1.0 - smoothstep( 0.9, 0.95, pr ) ) );
		chibiOver( d, pc, 1.0 - smoothstep( 0.97, 1.02, pr ) ); return;
	}
	vec2 qs = q - chibiLook * chibiIris.z;
	vec2 pm = vec2( side < 0.0 ? qs.x : -qs.x, qs.y ) + 0.5;
	vec4 s = mix( chibiCell( chibiEyes, vec2( 8.0 ), E.y, pm ), chibiCell( chibiEyes, vec2( 8.0 ), E.x, pm ), E.z );
	vec4 ir = chibiCell( chibiEyes, vec2( 8.0 ), chibiIris.x, ( q - chibiLook ) / chibiIris.y + 0.5 );
	vec3 col = chibiSclera * ( 1.0 - 0.2 * s.b );
	vec3 irc = chibiIrisCol * ( 0.16 + 1.15 * ir.a ) * ( 1.0 - 0.3 * s.b );
	col = mix( col, irc, ir.r );
	col = mix( col, chibiIrisCol * 0.07 + 0.006, ir.g );
	col = mix( col, vec3( 1.0 ), ir.b );
	col = mix( col, chibiInk, s.g );
	chibiOver( d, col, max( s.r, s.g ) );
	emi += ( chibiSclera * 0.1 * ( 1.0 - ir.r ) + vec3( 0.85 ) * ir.b ) * s.r * ( 1.0 - s.g );
	gloss = max( gloss, s.r * ( 1.0 - s.g ) );
}
void chibiBrowF( inout vec4 d, vec2 uv, float side ) {
	vec2 q = ( uv - vec2( 0.5 + side * chibiBrowPos.x, chibiBrowPos.y ) ) / chibiBrow.w;
	vec2 p = vec2( side < 0.0 ? q.x : -q.x, q.y ) + 0.5;
	chibiOver( d, chibiBrowCol, mix( chibiCell( chibiFeat, vec2( 8.0, 4.0 ), chibiBrow.y, p ).r, chibiCell( chibiFeat, vec2( 8.0, 4.0 ), chibiBrow.x, p ).r, chibiBrow.z ) );
}
vec4 chibiFace( vec2 uv, inout vec3 emi, inout float gloss ) {
	vec4 d = vec4( 0.0 );
	for ( int i = 0; i < 2; i ++ ) {
		float sd = i == 0 ? -1.0 : 1.0;
		vec2 bq = ( uv - vec2( 0.5 + sd * 0.262, chibiBrowPos.z ) ) / vec2( 0.085, 0.05 );
		float bm = 1.0 - smoothstep( 0.0, 1.0, length( bq ) );
		chibiOver( d, chibiBlushCol, bm * bm * chibiMarks.x * 0.75 );
		if ( chibiMarks.y > 0.0 ) {
			float w = bq.x - 0.55 * bq.y, f = abs( fract( w * 1.9 + 0.5 ) - 0.5 ) / 1.9;
			float hm = ( 1.0 - smoothstep( 0.55, 0.7, abs( bq.x ) ) ) * ( 1.0 - smoothstep( 0.32, 0.45, abs( bq.y ) ) );
			chibiOver( d, chibiBlushCol * 0.72, ( 1.0 - smoothstep( 0.022, 0.04, f ) ) * hm * chibiMarks.y * 0.85 );
		}
	}
	for ( int i = 0; i < 16; i ++ ) { vec4 f = chibiFreck[ i ]; if ( f.w > 0.0 ) chibiOver( d, chibiFreckCol, ( 1.0 - smoothstep( 0.55, 1.0, length( uv - f.xy ) / f.z ) ) * f.w * chibiMarks.z ); }
	chibiOver( d, chibiFreckCol * 0.55, ( 1.0 - smoothstep( 0.6, 1.0, length( uv - chibiMole.xy ) / chibiMole.z ) ) * chibiMarks.w );
	{
		vec2 q = ( uv - chibiMouthPos.xy ) / chibiMouth.w; q.y /= chibiMouthPos.z;
		vec4 m = mix( chibiCell( chibiFeat, vec2( 8.0, 4.0 ), chibiMouth.y, q + 0.5 ), chibiCell( chibiFeat, vec2( 8.0, 4.0 ), chibiMouth.x, q + 0.5 ), chibiMouth.z );
		vec3 col = mix( chibiMouthCol, vec3( 0.78, 0.25, 0.28 ), m.b );
		col = mix( col, vec3( 0.97, 0.95, 0.92 ), m.a );
		col = mix( col, chibiInk, m.r );
		chibiOver( d, col, max( max( m.g, m.a ), m.r ) );
	}
	chibiBrowF( d, uv, -1.0 ); chibiBrowF( d, uv, 1.0 );
	chibiEye( d, emi, gloss, uv, -1.0, chibiEyeA ); chibiEye( d, emi, gloss, uv, 1.0, chibiEyeB );
	if ( chibiEyeGeo.w > 0.0 ) for ( int i = 0; i < 2; i ++ ) {
		float sd = i == 0 ? -1.0 : 1.0;
		vec2 q = ( uv - vec2( 0.5 + sd * ( chibiEyeGeo.x + 0.2 * chibiEyeGeo.z ), chibiEyeGeo.y - 0.3 * chibiEyeGeo.z ) ) / ( chibiEyeGeo.z * 0.13 );
		float e = length( vec2( q.x * ( 1.0 + max( q.y, 0.0 ) * 0.9 ), q.y * 0.62 ) );
		float tm = ( 1.0 - smoothstep( 0.85, 1.0, e ) ) * chibiEyeGeo.w;
		chibiOver( d, vec3( 0.55, 0.8, 1.0 ), tm * 0.85 );
		emi += vec3( 0.25, 0.35, 0.45 ) * tm * ( 1.0 - smoothstep( 0.0, 0.5, length( q - vec2( -0.25, -0.35 ) ) ) );
		gloss = max( gloss, tm );
	}
	return d;
}
`;
function makeMaterial(face) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: !face, roughness: 0.6, metalness: 0, transparent: face, depthWrite: !face, polygonOffset: face, polygonOffsetFactor: face ? -1 : 0, polygonOffsetUnits: face ? -2 : 0 });
  m.userData.U = {};
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vChibiM;\nvarying vec3 vChibiUp;\n${face ? 'attribute vec2 chibiUV;\nvarying vec2 vChibiUV;' : 'attribute vec3 chibiM;'}`)
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n#ifdef USE_SKINNING\n\tvChibiUp = normalize( normalMatrix * ( mat3( skinMatrix ) * vec3( 0.0, 1.0, 0.0 ) ) );\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${face ? 'vChibiM = vec3( 0.8, 0.56, 1.0 ); vChibiUV = chibiUV;' : 'vChibiM = chibiM;'}\n#ifndef USE_SKINNING\n\tvChibiUp = normalize( normalMatrix * vec3( 0.0, 1.0, 0.0 ) );\n#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vChibiM;\nvarying vec3 vChibiUp;\n${face ? FACE_PARS : ''}`)
      .replace('#include <lights_physical_pars_fragment>', patchLights(THREE.ShaderChunk.lights_physical_pars_fragment) + '\nfloat chibiShade( float s ) { return mix( 0.5, 1.0, s ); }')
      .replace('#include <lights_fragment_begin>', softShadows(THREE.ShaderChunk.lights_fragment_begin))
      .replace('#include <color_fragment>', face ? '#include <color_fragment>\n\tvec3 chibiEmi = vec3( 0.0 ); float chibiGloss = 0.0;\n\tvec4 chibiF = chibiFace( vChibiUV, chibiEmi, chibiGloss );\n\tif ( chibiF.a < 0.004 ) discard;\n\tdiffuseColor = chibiF;\n\ttotalEmissiveRadiance += chibiEmi;' : '#include <color_fragment>\n\tfloat chibiGloss = 0.0;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = mix( vChibiM.y, 0.16, chibiGloss );')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + RIM);
  };
  m.customProgramCacheKey = () => (face ? 'chibi-face-2' : 'chibi-body-2');
  return m;
}
let BODY_MAT = null, BODY_USERS = 0;

// ---- createChibi ----------------------------------------------------------------------------------------------------------------------------------------
const GEO = new Map(), FACES = new Map();
export function createChibi(opts = {}) {
  const S = resolve(opts), sc = S.height / (HC.y + HB);
  const gkey = JSON.stringify({ ...S, eyes: 0, marks: { ...S.marks, freckles: 0, mole: 0, blush: 0 }, colors: { ...S.colors, eyes: 0 } });
  let G = GEO.get(gkey); if (!G) { G = { geo: buildBody(S).geometry(sc), users: 0 }; GEO.set(gkey, G); } G.users++;
  const fkey = S.detail + sc; let FG = FACES.get(fkey); if (!FG) { FG = { geo: faceGeometry(S.detail, sc), users: 0 }; FACES.set(fkey, FG); } FG.users++;
  if (!BODY_MAT) BODY_MAT = makeMaterial(false); BODY_USERS++;
  const A = atlases(); A.users++;

  const object = new THREE.Group(); object.name = 'chibi';
  const bones = BONES.map(b => { const B = new THREE.Bone(); B.name = b[0]; return B; });
  BONES.forEach((b, i) => { if (b[1]) { const pi = BI[b[1]]; bones[pi].add(bones[i]); bones[i].position.copy(b[2]).sub(BONES[pi][2]).multiplyScalar(sc); } else bones[i].position.copy(b[2]).multiplyScalar(sc); });
  // eyes sit where the face draws them
  for (const [n, k] of [['eyeL', 1], ['eyeR', -1]]) { const d = V(k * S.face.dx * FW, (S.face.v - 0.5) * FW, 0.19).normalize(), r = headR(d.x, d.y, d.z) - 0.03, p = d.multiplyScalar(r).add(HC); bones[BI[n]].position.copy(p).sub(BONES[BI.head][2]).multiplyScalar(sc); }
  const mesh = new THREE.SkinnedMesh(G.geo, BODY_MAT); mesh.add(bones[0]); mesh.castShadow = mesh.receiveShadow = opts.shadows !== false; mesh.name = 'chibi-body';
  object.add(mesh); mesh.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones); mesh.bind(skeleton);
  mesh.boundingSphere = new THREE.Sphere(V(0, sc * 0.5, 0), sc * 1.3);
  const named = {}; bones.forEach(b => (named[b.name] = b));
  // face shell (rigid on the head bone)
  const fm = makeMaterial(true), U = fm.userData.U, C = S.colors, skinC = lin(C.skin), F = S.face;
  const inkC = skinC.clone().multiplyScalar(0.12).lerp(lin('#2b1710'), 0.7);
  const freck = Array.from({ length: 16 }, () => new THREE.Vector4());
  { const R = rng(S.seed * 7 + 3); let n = 0; for (const k of [-1, 1]) for (let i = 0; i < 7; i++) { const u = 0.5 + k * (0.1 + R() * 0.15), v = F.v - 0.05 - R() * 0.06; freck[n++].set(u, v, 0.007 + R() * 0.005, 0.55 + R() * 0.45); } }
  const moleR = rng(S.seed * 13 + 1), mole = V(0.5 + (moleR() < 0.5 ? -1 : 1) * (0.14 + moleR() * 0.08), F.mouth + 0.02 + moleR() * 0.05, 0.0065);
  const blushBase = clamp(S.marks.blush, 0, 1);
  Object.assign(U, {
    chibiEyes: { value: A.eyes }, chibiFeat: { value: A.feat }, chibiEyeA: { value: new THREE.Vector4() }, chibiEyeB: { value: new THREE.Vector4() }, chibiIris: { value: new THREE.Vector4() },
    chibiEyeGeo: { value: new THREE.Vector4(F.dx, F.v, F.size, 0) }, chibiMouth: { value: new THREE.Vector4(0, 0, 1, 0.25) }, chibiMouthPos: { value: new THREE.Vector4(0.5, F.mouth, 1, 0) },
    chibiBrow: { value: new THREE.Vector4(16, 16, 1, 0.17) }, chibiBrowPos: { value: new THREE.Vector4(F.dx + 0.006, F.v + 0.125 + F.brow * 0.012, F.v - 0.085, 0) },
    chibiMarks: { value: new THREE.Vector4(blushBase, 0, S.marks.freckles ? 1 : 0, S.marks.mole ? 1 : 0) }, chibiLook: { value: new THREE.Vector2() },
    chibiInk: { value: inkC }, chibiIrisCol: { value: lin(C.eyes) }, chibiSclera: { value: lin('#fbfbf8') }, chibiBrowCol: { value: lin(C.hair).multiplyScalar(0.62).lerp(inkC, 0.35) },
    chibiBlushCol: { value: lin('#ff7f86').lerp(skinC, 0.25) }, chibiMouthCol: { value: lin('#5a1e22') }, chibiFreckCol: { value: skinC.clone().multiplyScalar(0.62).lerp(lin('#8a4a2a'), 0.35) },
    chibiFreck: { value: freck }, chibiMole: { value: mole },
  });
  const face = new THREE.Mesh(FG.geo, fm); face.name = 'chibi-face'; face.castShadow = false; face.receiveShadow = opts.shadows !== false; face.renderOrder = 1; named.head.add(face);
  // hand anchors: +Y along the fingers, +Z thumb side
  const anchors = {};
  for (const [side, k, s] of [['left', 1, 'L'], ['right', -1, 'R']]) {
    const o = new THREE.Object3D(); o.name = 'hand-' + side; const y = V(HAND_DIR.x * k, HAND_DIR.y, HAND_DIR.z).normalize(), z = V(0, 0, 1).addScaledVector(y, -y.z).normalize(), x = y.clone().cross(z);
    o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); o.position.copy(V(HANDC.x * k, HANDC.y, HANDC.z)).sub(V(WRIST.x * k, WRIST.y, WRIST.z)).multiplyScalar(sc); named['hand' + s].add(o); anchors[side] = o;
  }
  if (opts.position) object.position.fromArray(Array.isArray(opts.position) ? (opts.position.length === 2 ? [opts.position[0], 0, opts.position[1]] : opts.position) : [opts.position.x, opts.position.y, opts.position.z]); // [x, z]: on the ground there
  object.rotation.y = opts.heading || 0;
  const heightAt = opts.heightAt || null, snap = opts.snap !== false;
  if (heightAt && snap) object.position.y = heightAt(object.position.x, object.position.z);
  if (opts.scene) opts.scene.add(object);
  object.updateMatrixWorld(true);
  const sampleIx = []; { const n = G.geo.attributes.position.count, st = Math.max(1, Math.floor(n / 220)); for (let i = 0; i < n; i += st) sampleIx.push(i); }
  const _sv = V(), probe = visit => { for (const i of sampleIx) { mesh.getVertexPosition(i, _sv); visit(_sv.x, _sv.y, _sv.z); } };
  let faceMouth = 0, faceLid = 0;
  const animator = createAnimator({ root: object, bones: named, probe, heightAt, gait: opts.gait || 'normal', seed: S.seed + Math.random() * 100, onFace: (m, b) => { faceMouth = m; faceLid = b; } });

  // ---- face state --------------------------------------------------------------------------------------------------------------------------------
  const typeI = CHIBI_EYES.indexOf(S.eyes), E = EYE[S.eyes], patchSide = S.marks.eyepatch === 'left' ? 1 : S.marks.eyepatch === 'right' ? 0 : -1;
  U.chibiIris.value.set(typeI * 5 + 4, E.iris / 0.45, E.dot ? 1 : 0, patchSide);
  const FX = { neutral: { a: 'open', m: 'rest', b: 'neutral' }, smile: { a: 'open', m: 'smile', b: 'neutral', blush: 0.15 }, joy: { a: 'happy', m: 'joy', b: 'raised', blush: 0.45, hatch: 1 },
    frown: { a: 'open', m: 'frown', b: 'angry' }, sad: { a: 'open', m: 'sad', b: 'sad', tear: 1, iris: 1.06 }, surprise: { a: 'open', m: 'surprise', b: 'raised', scale: 1.1, iris: 0.72 },
    anger: { a: 'open', m: 'anger', b: 'angry', iris: 0.9, blush: 0.15 }, fear: { a: 'open', m: 'fear', b: 'worried', scale: 1.06, iris: 0.7 }, wink: { a: 'open', bEye: 'happy', m: 'smile', b: 'neutral', blush: 0.2 },
    pain: { a: 'closed', m: 'fear', b: 'worried' } };
  const EST = { open: 0, half: 1, closed: 2, happy: 3 };
  let exprT = { neutral: 1 }, exprName = 'neutral', exprW = 1, flash = 0, visName = null, visHold = 0, sylN = 0, low = true, talkT = 0, time = Math.random() * 10;
  const tr = () => ({ cur: -1, prev: 0, t: 1 }), trA = tr(), trB = tr(), trM = tr(), trBr = tr();
  const track = (f, cell, dt, dur) => { if (f.cur < 0) { f.cur = f.prev = cell; f.t = 1; } else if (cell !== f.cur) { f.prev = f.cur; f.cur = cell; f.t = 0; } else f.t = Math.min(1, f.t + dt / dur); return f; };
  const look = { x: 0, y: 0, sx: 0, sy: 0, next: 0 }, sm = { scale: 1, iris: 1, blush: 0, hatch: 0, tear: 0, stretch: 1 };
  const _f = V(), damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  function updateFace(dt) {
    time += dt;
    // expression: dominant weight wins the frames; scalars blend
    let best = 'neutral', bw = 0; for (const k in exprT) if (exprT[k] > bw) { bw = exprT[k]; best = k; }
    exprName = bw >= 0.3 ? best : 'neutral'; exprW = bw;
    let X = FX[flash > 0 ? 'pain' : exprName] || FX.neutral; flash = Math.max(0, flash - dt);
    const w = flash > 0 ? 1 : clamp(exprW, 0, 1), dead = animator.dead;
    sm.scale = damp(sm.scale, lerp(1, X.scale || 1, w), 12, dt); sm.iris = damp(sm.iris, lerp(1, X.iris || 1, w), 12, dt);
    sm.blush = damp(sm.blush, (X.blush || 0) * w, 6, dt); sm.hatch = damp(sm.hatch, (X.hatch || 0) * w, 6, dt); sm.tear = damp(sm.tear, (X.tear || 0) * w * (dead ? 0 : 1), 4, dt);
    // eyes
    const lid = faceLid, stA = dead ? 'X' : X.a, stB = dead ? 'X' : (X.bEye || X.a);
    const cellOf = st => { if (st === 'X') return 55; let s = st; if (s === 'open' || s === 'half') s = lid > 0.72 ? 'closed' : lid > 0.32 ? 'half' : s; return typeI * 5 + EST[s]; };
    track(trA, cellOf(stA), dt, 0.045); track(trB, cellOf(stB), dt, 0.045);
    U.chibiEyeA.value.set(trA.cur, trA.prev, trA.t, sm.scale); U.chibiEyeB.value.set(trB.cur, trB.prev, trB.t, sm.scale);
    U.chibiIris.value.y = E.iris / 0.45 * sm.iris;
    // look: the animator turns the eye bones toward lookAt; idle eyes dart a little
    _f.set(0, 0, 1).applyQuaternion(named.eyeL.quaternion); const yaw = Math.atan2(_f.x, _f.z), pit = Math.atan2(-_f.y, Math.hypot(_f.x, _f.z));
    if (time > look.next) { look.next = time + 0.6 + Math.random() * 2.4; look.sx = (Math.random() - 0.5) * 0.07; look.sy = (Math.random() - 0.5) * 0.04; }
    look.x = damp(look.x, clamp(yaw / 0.45, -1, 1) * 0.13 + look.sx, 25, dt); look.y = damp(look.y, -clamp(pit / 0.35, -1, 1) * 0.1 + look.sy, 25, dt);
    U.chibiLook.value.set(dead ? 0 : look.x, dead ? 0 : look.y);
    // mouth: an explicit viseme, else syllables from mouth(), else the expression
    visHold = Math.max(0, visHold - dt); const mv = faceMouth; if (mv > 0.1) talkT = 0.35; else talkT = Math.max(0, talkT - dt);
    if (mv > 0.3 && low) { sylN++; low = false; } if (mv < 0.18) low = true;
    let mName = X.m, stretch = 1;
    if (dead) mName = 'surprise';
    else if (visHold > 0 && visName) { mName = visName; stretch = OPEN_VIS.has(mName) ? 0.85 + 0.4 * Math.max(mv, 0.4) : 1; }
    else if (talkT > 0) { const h = (sylN * 7 + 3) % 5; mName = mv < 0.12 ? 'M' : mv < 0.3 ? ['E', 'I', 'U', 'E', 'O'][h] : ['A', 'O', 'E', 'A', 'L'][h]; stretch = OPEN_VIS.has(mName) ? 0.7 + 0.6 * mv : 1; }
    sm.stretch = damp(sm.stretch, stretch, 20, dt);
    track(trM, Math.max(0, MOUTHS.indexOf(mName === 'rest' ? 'rest' : mName)), dt, 0.05);
    U.chibiMouth.value.set(trM.cur, trM.prev, trM.t, 0.25); U.chibiMouthPos.value.z = sm.stretch;
    track(trBr, 16 + BROW_NAMES.indexOf(dead ? 'worried' : X.b), dt, 0.08); U.chibiBrow.value.set(trBr.cur, trBr.prev, trBr.t, 0.17);
    U.chibiMarks.value.x = clamp(blushBase + sm.blush, 0, 1.3); U.chibiMarks.value.y = sm.hatch; U.chibiEyeGeo.value.w = sm.tear;
  }
  updateFace(0);

  let lookTarget = null;
  const body = {
    object, mesh, face, skeleton, bones: named, animator, kind: 'chibi', height: S.height, spec: S,
    get gait() { return animator.gait; }, set gait(g) { animator.gait = g; },
    get state() { return animator.state; }, get dead() { return animator.dead; },
    update(dt, o = {}) {
      if (heightAt && snap) object.position.y = groundedY(object, heightAt);
      if (o.lookAt === undefined && lookTarget) o = { ...o, lookAt: lookTarget };
      animator.update(dt, o); updateFace(dt);
    },
    setState: (n, o) => animator.setState(n, o), mouth: v => animator.mouth(v), blink: () => animator.blink(), look: p => { lookTarget = p || null; },
    react: (k, d, s) => { animator.react(k, d, s); if ((s ?? 0.6) > 0.3) flash = 0.45; }, die: d => animator.die(d), revive: () => animator.revive(),
    hand: (side = 'right') => anchors[side === 'left' || side === 'L' ? 'left' : 'right'], head: () => named.head,
    expression(name, weight = 1) { exprT = typeof name === 'string' ? { [FX[name] ? name : 'neutral']: weight } : { ...(name || {}) }; return body; },
    viseme(name) { const n = name === 'rest' || !name ? 'rest' : String(name).toUpperCase(); visName = MOUTHS.includes(n) ? n : 'rest'; visHold = 0.35; return body; },
    gesture: (name, o) => (typeof animator.gesture === 'function' ? animator.gesture(name, o) : 0),
    play: (name, o) => (typeof animator.play === 'function' ? animator.play(name, o) : (animator.setState(name, o), 0)),
    dispose() {
      object.removeFromParent(); skeleton.dispose(); fm.dispose();
      if (--G.users <= 0) { G.geo.dispose(); GEO.delete(gkey); } if (--FG.users <= 0) { FG.geo.dispose(); FACES.delete(fkey); }
      if (--BODY_USERS <= 0) { BODY_MAT.dispose(); BODY_MAT = null; } if (--A.users <= 0) { A.eyes.dispose(); A.feat.dispose(); ATLAS = null; }
    },
  };
  return body;
}
