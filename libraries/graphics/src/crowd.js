/**
 * lens-graphics/crowd.js: a stadium, arena or street crowd of real people (people.js) at the cost of one draw per part per look. A few people are built once,
 * their idle, cheer and clap are recorded into textures (vertex animation), and every seat draws an instance of one of them with its own skin tone, shirt
 * colour, hair colour, size and timing. Hundreds to thousands of fans who sit or stand, breathe, talk, cheer and clap; no capsules with a ball for a head.
 *
 *   import { createCrowd } from 'lens-graphics/crowd.js';
 *   const crowd = createCrowd({ scene, pose: 'sit', seats: seats.map(([x, y, z, heading, team]) => ({ position: [x, y, z], heading, team })),
 *     teams: [{ colors: ['#d8262c', '#b01d22'] }, { colors: ['#f2f2f2', '#1d2a44'] }], seed: 3 });
 *   await crowd.ready;                                   // the looks are built and recorded (about 0.5 s a look)
 *   crowd.cheer({ team: 0, share: 0.8 });                 // a goal: most of team 0's fans jump up and cheer, each a moment after the next
 *   crowd.hype = 0.6;                                     // 0..1: how often fans cheer and clap by themselves
 *   // every frame: crowd.update(dt)
 *
 * Options: scene, seats [{ position: [x, y, z] | {x, y, z}, heading (radians, the way the fan faces), team (index into teams), color (a shirt colour) }],
 *   pose ('sit' | 'stand'), teams ([{ colors: [shirt colours], share: 0..1 of that team's fans who wear one, else street colours }]), looks (people.js looks
 *   to record: default 10 seeded ones, half women), seed, fps (recording rate: 15), shadows (false: a crowd of thousands casting shadows costs a lot),
 *   people (a createPeople instance to share its files), sky (sky.js: sets up the materials like the rest of the scene).
 * Returned: { object, ready (Promise), count, update(dt), cheer({ team, share, kind: 'cheer' | 'clap', spread (s) }), hype (0..1), dispose() }.
 * Needs WebGL2 (texelFetch, gl_VertexID): every browser three r160+ runs on.
 */
import * as THREE from 'three';
import { createPeople, skinColor, HAIR_COLORS, __debug as P } from './people.js';

const CALM = { sit: ['Sitting_Idle_Loop', 'Sitting_Talking_Loop'], stand: ['Idle_Loop', 'Idle_FoldArms_Loop', 'Idle_Talking_Loop'] };
const EVENTS = ['cheer', 'clap'];
const STREET = ['#2a2d33', '#4a4038', '#1d2430', '#5b6470', '#6e2f2a', '#2f4a3a', '#8a7a62', '#c9c2b4', '#3b3f6b'];
function rng(seed) { let a = (Math.floor(Number(seed) * 7919) ^ 0x85ebca6b) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// the vertex shader reads the recorded pose: the instance's own loop time through its idle, blended into a cheer or clap that started at crowdAnim.y
const VERT_HEAD = `
uniform highp sampler2D vatPos;
uniform highp sampler2D vatNrm;
uniform float uCrowdTime;
uniform ivec4 vatInfo;      // x: texture width, y: texels per frame, z: idle frames, w: this part's first vertex
uniform vec4 vatEvents;     // x: cheer first frame, y: cheer frames, z: clap first frame, w: clap frames
uniform float vatFps;
attribute vec4 crowdAnim;   // x: loop offset (s), y: event start (s), z: event (0 none, 1 cheer, 2 clap), w: loop speed
attribute vec3 crowdSkin;
attribute vec3 crowdTop;
attribute vec3 crowdHair;
varying vec3 vCrowdSkin;
varying vec3 vCrowdTop;
varying vec3 vCrowdHair;
ivec2 vatAt( int frame ) { int i = frame * vatInfo.y + vatInfo.w + gl_VertexID; return ivec2( i % vatInfo.x, i / vatInfo.x ); }
void crowdPose( out vec3 P, out vec3 N ) {
	float cf = mod( ( uCrowdTime * crowdAnim.w + crowdAnim.x ) * vatFps, float( vatInfo.z ) );
	int c0 = int( floor( cf ) ); int c1 = c0 + 1 >= vatInfo.z ? 0 : c0 + 1; float ca = fract( cf );
	P = mix( texelFetch( vatPos, vatAt( c0 ), 0 ).xyz, texelFetch( vatPos, vatAt( c1 ), 0 ).xyz, ca );   // the offset from the rest position (position)
	N = mix( texelFetch( vatNrm, vatAt( c0 ), 0 ).xyz, texelFetch( vatNrm, vatAt( c1 ), 0 ).xyz, ca ) * 2.0 - 1.0;
	float te = uCrowdTime - crowdAnim.y;
	if ( crowdAnim.z > 0.5 && te >= 0.0 ) {
		float first = crowdAnim.z < 1.5 ? vatEvents.x : vatEvents.z, len = crowdAnim.z < 1.5 ? vatEvents.y : vatEvents.w, ef = te * vatFps;
		if ( ef < len - 1.0 ) {
			int e0 = int( first ) + int( floor( ef ) ); float ea = fract( ef ), dur = len / vatFps;
			float w = smoothstep( 0.0, 0.3, te ) * ( 1.0 - smoothstep( dur - 0.4, dur, te ) );
			P = mix( P, mix( texelFetch( vatPos, vatAt( e0 ), 0 ).xyz, texelFetch( vatPos, vatAt( e0 + 1 ), 0 ).xyz, ea ), w );
			N = mix( N, mix( texelFetch( vatNrm, vatAt( e0 ), 0 ).xyz, texelFetch( vatNrm, vatAt( e0 + 1 ), 0 ).xyz, ea ) * 2.0 - 1.0, w );
		}
	}
	P += position;
	N = normalize( N );
}
`;

function crowdMaterial(src, part, kind, depth = false) {
  const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : src.clone();
  if (depth && src.map && src.alphaTest > 0) { m.map = src.map; m.alphaTest = src.alphaTest; }
  const prev = depth ? null : src.onBeforeCompile, prevKey = depth ? null : src.customProgramCacheKey;
  m.onBeforeCompile = (shader, r) => {
    if (typeof prev === 'function' && prev !== THREE.Material.prototype.onBeforeCompile) prev.call(src, shader, r);
    Object.assign(shader.uniforms, part.uniforms);
    let v = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`);
    const pose = '#ifndef CROWD_POSED\n#define CROWD_POSED\nvec3 crowdP, crowdN; crowdPose( crowdP, crowdN );\n#endif\n';
    v = v.replace('#include <beginnormal_vertex>', `${pose}vec3 objectNormal = crowdN;\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif`);
    v = v.replace('#include <begin_vertex>', `${pose}vec3 transformed = crowdP;\n#ifdef USE_ALPHAHASH\nvPosition = vec3( position );\n#endif\nvCrowdSkin = crowdSkin; vCrowdTop = crowdTop; vCrowdHair = crowdHair;`);
    shader.vertexShader = v;
    let f = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCrowdSkin;\nvarying vec3 vCrowdTop;\nvarying vec3 vCrowdHair;');
    if (kind === 'skin') f = f.replace('vec3 skinDyed = uSkinTarget *', 'vec3 skinDyed = vCrowdSkin *');
    if (kind === 'top') f = f.replace('vec3 skinDyed = uSkinTarget *', 'vec3 skinDyed = vCrowdTop *');
    if (kind === 'hair') f = f.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vCrowdHair;');
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `${prevKey ? prevKey.call(src) : ''}|lens-crowd-${kind}${depth ? '-depth' : ''}`;
  return m;
}

export function createCrowd(opts = {}) {
  const seats = opts.seats || [], pose = opts.pose === 'stand' ? 'stand' : 'sit', fps = opts.fps || 15, R = rng(opts.seed ?? 1);
  const teams = opts.teams || [], shadows = !!opts.shadows;
  const people = opts.people || createPeople({ sky: opts.sky, clips: [...CALM.sit, ...CALM.stand] });
  const object = new THREE.Group(); object.name = 'crowd'; if (opts.scene) opts.scene.add(object);
  const uTime = { value: 0 }, meshes = [], textures = [], live = [];   // live: { anim (Float32Array), attr, seats: [seat index] } per look
  let disposed = false, hype = 0, count = 0;
  const nLooks = Math.max(1, Math.min(seats.length || 1, opts.looks?.length || opts.variety || 10));
  const looks = opts.looks || Array.from({ length: nLooks }, (_, i) => ({ seed: (opts.seed ?? 1) * 101 + i * 17, sex: i % 2 ? 'female' : 'male', outfit: 'peasant', hood: false, hairColor: 'brown' }));

  // record one look: its idle loop, then each event, as object-space positions and normals of every vertex at `fps`
  async function record(spec) {
    const body = await people.spawn({ ...spec, colors: { ...(spec.colors || {}), top: '#ffffff' }, shadows: false, snap: false });
    const parts = []; body.object.traverse((o) => { if (o.isSkinnedMesh && o.visible) parts.push(o); });
    let V = 0; for (const m of parts) { m.userData.vatBase = V; V += m.geometry.attributes.position.count; }
    const W = Math.min(4096, Math.max(256, 2 ** Math.ceil(Math.log2(Math.sqrt(V) * 4)))), perFrame = Math.ceil(V / W) * W;
    const calm = CALM[pose][Math.floor(R() * CALM[pose].length)], dt = 1 / fps;
    const step = () => body.update(dt, pose === 'sit' ? { state: 'sit', speed: 0 } : { speed: 0 });
    if (calm !== (pose === 'sit' ? 'Sitting_Idle_Loop' : 'Idle_Loop')) body.play(calm, { loop: true });
    for (let i = 0; i < fps; i++) step();                                        // settle into the pose
    const dur = Math.max(2, Math.min(6, body.actions?.[calm]?.getClip?.().duration || 3));
    const nCalm = Math.round(dur * fps), K = Math.round(0.6 * fps), frames = [];
    const snap = () => { body.object.updateMatrixWorld(true); frames.push(sample(parts, V)); };
    for (let i = 0; i < nCalm + K; i++) { step(); snap(); }
    // the loop's seam: the first K frames fade in from where the loop ends, so the last frame runs on into the first
    for (let j = 0; j < K; j++) { const a = frames[nCalm + j], b = frames[j], w = j / K; for (const k of ['p', 'n']) for (let i = 0; i < a[k].length; i++) b[k][i] = a[k][i] + (b[k][i] - a[k][i]) * w; }
    frames.length = nCalm;
    const ev = [];
    for (const g of EVENTS) {
      const secs = (body.animator?.gesture ? body.animator.gesture(g) : 0) || 2.4, first = frames.length, n = Math.round(secs * fps) + 1;
      for (let i = 0; i < n; i++) { step(); snap(); }
      ev.push(first, n);
    }
    // pack: half-float positions, byte normals
    const H = Math.ceil(perFrame * frames.length / W), pos = new Uint16Array(W * H * 4), nrm = new Uint8Array(W * H * 4), toHalf = THREE.DataUtils.toHalfFloat;
    // positions as offsets from the first frame (kept in full precision as the mesh's position): a half float of a height near 1.2 m is only good to
    // 1 mm, and eyelids, eyeballs and lashes lie closer than that (the eyes came out white, lids through them); an offset of 0.1 m is good to 0.06 mm
    const rest = frames[0].p;
    frames.forEach((fr, f) => { for (let i = 0; i < V; i++) { const o = (f * perFrame + i) * 4; for (let c = 0; c < 3; c++) { pos[o + c] = toHalf(fr.p[i * 3 + c] - rest[i * 3 + c]); nrm[o + c] = Math.round((fr.n[i * 3 + c] * 0.5 + 0.5) * 255); } } });
    const tex = (data, type) => { const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, type); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; }; textures.push(t); return t; };
    const out = { rest, parts, vatPos: tex(pos, THREE.HalfFloatType), vatNrm: tex(nrm, THREE.UnsignedByteType), W, perFrame, nCalm, ev, look: body.look };
    return { out, body };
  }

  async function build() {
    const byLook = looks.map(() => []);
    seats.forEach((_, i) => byLook[Math.floor(R() * looks.length)].push(i));
    for (let li = 0; li < looks.length; li++) {
      if (disposed) return api;
      if (!byLook[li].length) continue;
      const { out, body } = await record(looks[li]);
      const L = out.look, n = byLook[li].length;
      const anim = new Float32Array(n * 4), skin = new Float32Array(n * 3), top = new Float32Array(n * 3), hair = new Float32Array(n * 3);
      const hairBase = new THREE.Color(HAIR_COLORS[L.hairColor] || L.hairColor), hairNames = Object.keys(HAIR_COLORS), c = new THREE.Color(), mats = [];
      const light = L.skin < P.LIGHT_BELOW;   // a tone stays on the same side of the light-skin texture as the look it was recorded on
      byLook[li].forEach((si, k) => {
        const s = seats[si], team = teams[s.team ?? -1];
        anim.set([R() * 10, -1e4, 0, 0.85 + R() * 0.3], k * 4);
        const tone = light ? R() * (P.LIGHT_BELOW - 0.02) : P.LIGHT_BELOW + R() * (1 - P.LIGHT_BELOW);
        c.copy(skinColor(tone)); skin.set([c.r, c.g, c.b], k * 3);
        c.set(s.color || (team && R() < (team.share ?? 0.75) ? team.colors[Math.floor(R() * team.colors.length)] : STREET[Math.floor(R() * STREET.length)])); top.set([c.r, c.g, c.b], k * 3);
        const h = new THREE.Color(HAIR_COLORS[hairNames[Math.floor(R() * Math.min(7, hairNames.length))]]); hair.set([h.r / Math.max(hairBase.r, 0.02), h.g / Math.max(hairBase.g, 0.02), h.b / Math.max(hairBase.b, 0.02)], k * 3);   // exact: (fan's colour / median) / (look's colour / median); the look is recorded mid-brown so no channel is near 0
      });
      const inst = { anim: new THREE.InstancedBufferAttribute(anim, 4), skin: new THREE.InstancedBufferAttribute(skin, 3), top: new THREE.InstancedBufferAttribute(top, 3), hair: new THREE.InstancedBufferAttribute(hair, 3) };
      inst.anim.setUsage(THREE.DynamicDrawUsage);
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
      for (const part of out.parts) {
        const g = new THREE.BufferGeometry(); g.setIndex(part.geometry.index);
        // every attribute the part has but its skinning: a material that reads vertex colours (most of these parts) draws black without them
        for (const [k, at] of Object.entries(part.geometry.attributes)) if (k !== 'skinIndex' && k !== 'skinWeight') g.setAttribute(k, at);
        const b0 = part.userData.vatBase * 3, nV = part.geometry.attributes.position.count;
        g.setAttribute('position', new THREE.Float32BufferAttribute(out.rest.slice(b0, b0 + nV * 3), 3));
        g.setAttribute('crowdAnim', inst.anim); g.setAttribute('crowdSkin', inst.skin); g.setAttribute('crowdTop', inst.top); g.setAttribute('crowdHair', inst.hair);
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.8);
        const uniforms = { vatPos: { value: out.vatPos }, vatNrm: { value: out.vatNrm }, uCrowdTime: uTime, vatFps: { value: fps },
          vatInfo: { value: [out.W, out.perFrame, out.nCalm, part.userData.vatBase] }, vatEvents: { value: new THREE.Vector4(...out.ev) } };
        const one = (src) => { const nm = src.name || ''; const kind = P.SKIN_RX.test(nm) ? 'skin' : P.HAIR_RX.test(nm) ? 'hair' : part.userData.slot === 'top' && src.userData?.skin ? 'top' : 'other'; const m = crowdMaterial(src, { uniforms }, kind); mats.push(m); return m; };
        const material = Array.isArray(part.material) ? part.material.map(one) : one(part.material);
        const mesh = new THREE.InstancedMesh(g, material, n); mesh.name = `crowd:${li}:${part.name}`; mesh.frustumCulled = false;
        mesh.castShadow = shadows; mesh.receiveShadow = true;
        if (shadows) mesh.customDepthMaterial = crowdMaterial(Array.isArray(part.material) ? part.material[0] : part.material, { uniforms }, 'depth', true);
        byLook[li].forEach((si, k) => {
          const s = seats[si], at = Array.isArray(s.position) ? s.position : [s.position?.x ?? 0, s.position?.y ?? 0, s.position?.z ?? 0];
          const size = (s.scale ?? 1) * (0.95 + R() * 0.08);
          mesh.setMatrixAt(k, M.compose(p.set(at[0], at[1], at[2]), q.setFromAxisAngle(UP, s.heading || 0), sc.set(size, size, size)));
        });
        mesh.instanceMatrix.needsUpdate = true;
        object.add(mesh); meshes.push(mesh);
      }
      if (opts.sky?.setupMaterial) for (const m of mats) opts.sky.setupMaterial(m);
      body.dispose();
      live.push({ inst, seats: byLook[li] }); count += n;
      await new Promise((r) => setTimeout(r, 0));   // let the page draw between looks
    }
    return api;
  }

  const api = {
    object, get count() { return count; },
    get hype() { return hype; }, set hype(v) { hype = Math.max(0, Math.min(1, +v || 0)); },
    /** Fans cheer or clap: `share` of them (of one team, or all), each starting within `spread` seconds. */
    cheer({ team, share = 0.7, kind = 'cheer', spread = 0.8 } = {}) {
      const id = kind === 'clap' ? 2 : 1;
      for (const L of live) { const a = L.inst.anim.array; let hit = false;
        L.seats.forEach((si, k) => { if ((team == null || seats[si].team === team) && R() < share) { a[k * 4 + 1] = uTime.value + R() * spread; a[k * 4 + 2] = id; hit = true; } });
        if (hit) L.inst.anim.needsUpdate = true; }
    },
    update(dt) {
      uTime.value += dt;
      if (hype > 0) {   // fans by themselves: each a chance a second to cheer (more with hype) or clap
        for (const L of live) { const a = L.inst.anim.array, n = L.seats.length, tries = R() * n * hype * 0.12 * dt * 2; let hit = false;
          for (let t = 0; t < tries; t++) { const k = Math.floor(R() * n); if (uTime.value - a[k * 4 + 1] > 3) { a[k * 4 + 1] = uTime.value; a[k * 4 + 2] = R() < 0.35 + hype * 0.4 ? 1 : 2; hit = true; } }
          if (hit) L.inst.anim.needsUpdate = true; }
      }
    },
    dispose() {
      disposed = true; object.removeFromParent();
      for (const m of meshes) { m.geometry.dispose(); for (const x of [].concat(m.material)) x.dispose(); m.customDepthMaterial?.dispose(); m.dispose?.(); }
      for (const t of textures) t.dispose();
    },
  };
  api.ready = seats.length ? build() : Promise.resolve(api);
  return api;
}

// every vertex of every part, posed: object-space positions and normals from the skeletons' current bone matrices (the same sum the GPU skinning does)
const _m = new THREE.Matrix4();
function sample(parts, V) {
  const p = new Float32Array(V * 3), n = new Float32Array(V * 3), done = new Set();
  for (const m of parts) if (!done.has(m.skeleton)) { m.skeleton.update(); done.add(m.skeleton); }
  for (const m of parts) {
    const g = m.geometry, P0 = g.attributes.position, N0 = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, B = m.skeleton.boneMatrices;
    const A = _m.multiplyMatrices(m.matrixWorld, m.bindMatrixInverse).elements, bind = m.bindMatrix.elements, base = m.userData.vatBase;
    const S = new Float32Array(16);
    for (let i = 0; i < P0.count; i++) {
      S.fill(0);
      // weights normalised: some brow and eye meshes carry weights that do not sum to 1; the body draws with dual-quaternion skinning, which normalises,
      // so a plain sum put brows on foreheads and cheeks and lids through the eyes
      let ws = 0; for (let k = 0; k < 4; k++) ws += sw.getComponent(i, k); ws = ws > 1e-6 ? 1 / ws : 0;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k) * ws; if (!w) continue; const o = si.getComponent(i, k) * 16; for (let e = 0; e < 16; e++) S[e] += w * B[o + e]; }
      // bind-space vertex and normal
      const x = P0.getX(i), y = P0.getY(i), z = P0.getZ(i);
      const bx = bind[0] * x + bind[4] * y + bind[8] * z + bind[12], by = bind[1] * x + bind[5] * y + bind[9] * z + bind[13], bz = bind[2] * x + bind[6] * y + bind[10] * z + bind[14];
      const sx = S[0] * bx + S[4] * by + S[8] * bz + S[12], sy = S[1] * bx + S[5] * by + S[9] * bz + S[13], sz = S[2] * bx + S[6] * by + S[10] * bz + S[14];
      const o = (base + i) * 3;
      p[o] = A[0] * sx + A[4] * sy + A[8] * sz + A[12]; p[o + 1] = A[1] * sx + A[5] * sy + A[9] * sz + A[13]; p[o + 2] = A[2] * sx + A[6] * sy + A[10] * sz + A[14];
      if (N0) {
        const nx0 = N0.getX(i), ny0 = N0.getY(i), nz0 = N0.getZ(i);
        const ax = bind[0] * nx0 + bind[4] * ny0 + bind[8] * nz0, ay = bind[1] * nx0 + bind[5] * ny0 + bind[9] * nz0, az = bind[2] * nx0 + bind[6] * ny0 + bind[10] * nz0;
        const cx = S[0] * ax + S[4] * ay + S[8] * az, cy = S[1] * ax + S[5] * ay + S[9] * az, cz = S[2] * ax + S[6] * ay + S[10] * az;
        let nx = A[0] * cx + A[4] * cy + A[8] * cz, ny = A[1] * cx + A[5] * cy + A[9] * cz, nz = A[2] * cx + A[6] * cy + A[10] * cz; const l = Math.hypot(nx, ny, nz) || 1;
        n[o] = nx / l; n[o + 1] = ny / l; n[o + 2] = nz / l;
      }
    }
  }
  return { p, n };
}
export const __sample = sample;   // for a look run: compare with three's own skinning
