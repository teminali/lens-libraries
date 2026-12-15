/**
 * lens-graphics/slide.js: a slope-rider movement model: skiing, snowboarding, sledding, skateboarding or any glide down a height function, with carving, tucking, braking, ramps, jumps,
 * landings and wipeouts. Plain browser JS, no three.js, no DOM: it works in node too. It moves a point mass over the ground you describe with (x, z) => y and tells you everything a
 * body, a camera, a spray effect and a sound need (position, orientation, lean, crouch, carve, slip, events). You draw the rider; this decides where it goes.
 *
 *   import { createSlider } from 'lens-graphics/slide.js';
 *   const rider = createSlider({ heightAt: (x, z) => terrain.heightAt(x, z), kind: 'ski', position: [0, 10], heading: 0 });
 *   rider.on('land', (e) => { if (e.hard) shell.cam.shake(0.5); });  rider.on('crash', (e) => rules.fail(e.reason));
 *   // every fixed step:
 *   rider.update(dt, { steer: input.axis('left', 'right'), tuck: input.down('up') ? 1 : 0, brake: input.down('down') ? 1 : 0, jump: input.down('jump') });
 *   // every drawn frame (shell.onFrame gives alpha): rider.applyTo(body, alpha) puts the body between the last two steps, so it is smooth at any refresh rate
 *   rider.applyTo(body, alpha);   // = body.position.set(x, y, z) and body.quaternion.set(...) from rider.render(alpha)
 *   // the figure.js body takes the glide pose from the rider (a 'skier.lean = ...' field exists nowhere: the pose is a state of update): and createGear (gear.js) puts skis and poles on it
 *   skier.update(dt, { state: 'glide', glide: { lean: rider.lean, crouch: rider.crouch, air: rider.grounded ? 0 : 1, kind: 'ski' } });   // spray.rate = rider.carve; if (hitTree) rider.crash('tree');
 *
 * Conventions: metres, seconds, y up. heading is radians, 0 faces +Z and it grows turning from +Z toward +X (like three.js rotation.y). steer +1 turns to the RIDER'S RIGHT: for heading 0
 * the path bends toward -X (three.js is right-handed), so heading falls. lean + = leaning right (the head tips toward the rider's right). The quaternion's up is the slope normal.
 *
 * createSlider({ heightAt: (x, z) => y (required), world (a collide.js world, shell.world: anything in it that the body touches wrecks the rider: crash event { reason: 'tree' | 'boulder' | 'wall' | the item's own tag, collider }),
 *   bodyRadius 0.45, bodyHeight 1.7, hazardStep 0.5 (a hump lower than this is ridden over), kind: 'ski' ('ski' | 'snowboard' | 'sled' | 'skate': SLIDER_KINDS), position: [x, z] | [x, y, z], heading: 0, speed: 0 (m/s along the heading),
 *   friction: (x, z) => 1 (multiplies the surface friction: ice 0.4, deep snow 2.5), params: {} (overrides any of the kind's numbers below) })
 *   kind params (defaults are the ski's): gravity 9.81, snowFriction (Coulomb mu), drag (v^2 drag, 1/m), tuckDragScale (0.55: the drag left when fully tucked), brakeFriction (0.3 extra mu at full brake: a plow slows a 25 degree slope to about 40 km/h, it does not stop you there),
 *   grip (1/s the edge kills sideways sliding: high = carves, low = drifts), brakeGrip (more grip when plowing), turnRate (rad/s at low speed), turnRateFalloff (turning gets lazier with speed),
 *   maxLean (1), leanSpeed (m/s for full lean), jumpSpeed (m/s along the normal), airControl (share of turnRate kept in flight), crashImpact (m/s into the ground that wrecks you; a tuck doubles it),
 *   landLoss (speed lost on a steep landing), coyote (s a jump is still allowed after the ground fell away), snap (m of ground-following), stepUp (m a wall must rise in one step to be a wall).
 * rider.update(dt, { steer: -1..1, tuck: 0..1, brake: 0..1, jump: bool }): sub-steps at 1/120 s, so 1/60 or 1/20 are both stable; dt is clamped to 0.25 s; dt <= 0 or NaN does nothing.
 *   jump is a level: it fires on the step it becomes true while on the ground (or inside the coyote time), and needs releasing to fire again.
 * Reads: position {x, y, z}, velocity {x, y, z}, speed (m/s), kmh, heading, pitch, roll (rad), quaternion {x, y, z, w}, lean (-1..1, smoothed), crouch (0..1, smoothed), grounded, airTime (s in the
 *   current flight), carve (0..1: how hard the edges bite: spray and carving sound), slip (0..1: sideways skid: scrape sound), normal {x, y, z}, state ('riding' | 'air' | 'crashed'), params, kind.
 * Methods: crash(reason) (state -> 'crashed': input ignored, the speed bleeds off, until reset), reset({ position, heading, speed }), setParams(partial), on(name, fn) -> off, toJSON(),
 *   render(alpha, out) -> { x, y, z, qx, qy, qz, qw } (the rider between the last two fixed steps), applyTo(object3d, alpha) (position and quaternion set from it): draw with this in shell.onFrame((dt, shell, alpha) => ...).
 * Smoothness (owner 2026-12-06): steer, tuck and brake are ramped (steerRate 9 /s, tuckRate 7, brakeRate 12) so a key is not a jump in the turn; a jump pressed up to jumpBuffer (0.12 s) before the
 *   landing fires on landing; `kick` (0..1, decays by kickDecay 6 /s) is how hard the last landing was, for a camera dip or a crouch squash.
 * Events: 'jump' { }, 'takeoff' { speed, vy }, 'land' { impact (m/s into the slope), hard (impact over crashImpact), airTime }, 'crash' { reason }, 'reset'. A landing harder than crashImpact
 *   (times 1 + crouch: a tuck survives twice the impact) wrecks the rider by itself ('hard-landing'); ground that rises more than stepUp in one step is a wall ('wall').
 * Exported: SLIDER_KINDS, createSlider.
 *
 * API: createSlider({ heightAt: (x, z) => y (required), world (shell.world: what it touches wrecks the rider), kind: 'ski' | 'snowboard' | 'sled' | 'skate', position: [x, z],
 *   heading: 0 (0 faces +Z), speed: 0, friction: (x, z) => 1, params: {} }) -> rider
 *   rider.update(dt, { steer: -1..1 (+1 turns to the rider's right), tuck: 0..1, brake: 0..1, jump: bool }) (fixed step); rider.applyTo(object3d, alpha) (in shell.onFrame);
 *   render(alpha) -> { x, y, z, qx, qy, qz, qw }; crash(reason); reset({ position, heading, speed }); setParams(partial); on(name, fn) -> off; toJSON()
 *   reads: position { x, y, z }, velocity { x, y, z }, speed (m/s), kmh, heading, pitch, roll, quaternion, lean -1..1, crouch 0..1, grounded, airTime, carve 0..1 (spray),
 *   slip 0..1 (scrape), kick 0..1 (the last landing), normal, state 'riding' | 'air' | 'crashed'
 *   events: 'jump', 'takeoff' { speed, vy }, 'land' { impact, hard, airTime }, 'crash' { reason: 'tree' | 'boulder' | 'wall' | 'hard-landing' | a tag }, 'reset'
 */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const BASE = { gravity: 9.81, snowFriction: 0.05, drag: 0.009, tuckDragScale: 0.55, brakeFriction: 0.3, grip: 7, brakeGrip: 4, turnRate: 1.5, turnRateFalloff: 0.02, maxLean: 1, leanSpeed: 12,
  jumpSpeed: 5.5, airControl: 0.5, crashImpact: 9, landLoss: 0.35, coyote: 0.12, snap: 0.35, stepUp: 0.6, leanRate: 8, crouchRate: 9,
  steerRate: 9, tuckRate: 7, brakeRate: 12, jumpBuffer: 0.12, kickDecay: 6 };
export const SLIDER_KINDS = {
  ski: { ...BASE },
  snowboard: { ...BASE, grip: 5.5, turnRate: 1.8, turnRateFalloff: 0.018, drag: 0.0095, jumpSpeed: 5.8 },
  sled: { ...BASE, snowFriction: 0.07, drag: 0.026, tuckDragScale: 0.8, grip: 1.1, brakeGrip: 1.5, turnRate: 0.7, turnRateFalloff: 0.01, maxLean: 0.5, jumpSpeed: 3, airControl: 0.1, crashImpact: 12 },
  skate: { ...BASE, snowFriction: 0.02, drag: 0.0085, tuckDragScale: 0.7, brakeFriction: 0.3, grip: 9, brakeGrip: 3, turnRate: 1.7, jumpSpeed: 4.6, crashImpact: 8 },
};
const SUB = 1 / 120;
const EPS = 0.3; // metres: the step of the normal's finite differences

export function createSlider(opts = {}) {
  const { heightAt, kind = 'ski' } = opts;
  if (typeof heightAt !== 'function') throw new Error('createSlider needs { heightAt: (x, z) => y }');
  if (!SLIDER_KINDS[kind]) throw new Error(`createSlider: unknown kind "${kind}" (kinds: ${Object.keys(SLIDER_KINDS).join(', ')})`);
  const P = { ...SLIDER_KINDS[kind], ...(opts.params || {}) };
  const surface = typeof opts.friction === 'function' ? opts.friction : () => 1;
  const world = opts.world && typeof opts.world.resolveCircle === 'function' ? opts.world : null;      // a collide.js world (shell.world): trunks, rocks and walls in it wreck the rider
  let worldBroken = false;
  const body = { r: num(opts.bodyRadius, 0.45), h: num(opts.bodyHeight, 1.7), step: num(opts.hazardStep, 0.5) }; const spot = { x: 0, y: 0, z: 0 };
  const reasonOf = (c) => { const d = c && c.data, sp = String((d && (d.species || d.kind || d.name || d.type)) || (c && c.tag) || ''); if (/rock|boulder|stone|cliff/i.test(sp)) return 'boulder'; if (/pine|spruce|fir|tree|trunk|birch|oak|palm|log|stump/i.test(sp) || (c && c.type === 'cylinder')) return 'tree'; if (c && c.type === 'box') return 'wall'; return sp || 'obstacle'; };

  // ---- the ground under a point: height and unit normal; a bad sample keeps the last good one
  const good = { h: 0, nx: 0, ny: 1, nz: 0 }; const gs = { h: 0, nx: 0, ny: 1, nz: 0 };
  function sample(x, z, out = gs) {
    const h = heightAt(x, z), hx1 = heightAt(x + EPS, z), hx0 = heightAt(x - EPS, z), hz1 = heightAt(x, z + EPS), hz0 = heightAt(x, z - EPS);
    const sum = h + hx1 + hx0 + hz1 + hz0;
    if (!Number.isFinite(sum)) { out.h = good.h; out.nx = good.nx; out.ny = good.ny; out.nz = good.nz; return out; }
    const gx = (hx1 - hx0) / (2 * EPS), gz = (hz1 - hz0) / (2 * EPS), inv = 1 / Math.hypot(gx, 1, gz);
    out.h = h; out.nx = -gx * inv; out.ny = inv; out.nz = -gz * inv;
    good.h = out.h; good.nx = out.nx; good.ny = out.ny; good.nz = out.nz; return out;
  }

  // ---- state
  const rider = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, speed: 0, kmh: 0, heading: 0, pitch: 0, roll: 0, quaternion: { x: 0, y: 0, z: 0, w: 1 }, lean: 0, crouch: 0, kick: 0,
    grounded: true, airTime: 0, carve: 0, slip: 0, normal: { x: 0, y: 1, z: 0 }, state: 'riding', kind, params: P, hit: null };
  let x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0, heading = 0;
  let flying = false, labelled = false, jumped = false, prevJump = false, coyoteT = 0, airT = 0, takeoffSpeed = 0, takeoffVy = 0, crashed = false;
  let lean = 0, crouch = 0, carve = 0, slip = 0;
  let ux = 0, uy = 1, uz = 0; // the smoothed up vector the body is drawn on
  const queue = []; const handlers = new Map();
  const emit = (name, payload) => queue.push([name, payload]);
  const flush = () => { while (queue.length) { const [name, p] = queue.shift(); const set = handlers.get(name); if (set) for (const f of [...set]) { try { f(p); } catch (_) { /* a throwing handler never leaves a half-stepped rider */ } } } };

  function place(pos, h, speed) {
    x = num(pos && pos[0]); z = pos && pos.length >= 3 ? num(pos[2]) : num(pos && pos[1]); const gy = heightAt(x, z);
    y = pos && pos.length >= 3 && Number.isFinite(pos[1]) ? pos[1] : (Number.isFinite(gy) ? gy : 0);
    const g = sample(x, z); if (!(pos && pos.length >= 3)) y = g.h;
    heading = num(h); const s = num(speed);
    // a start speed runs along the heading on the slope's tangent plane
    let fx = Math.sin(heading), fz = Math.cos(heading); const d = fx * g.nx + fz * g.nz; const fy = -d / g.ny; const len = Math.hypot(fx, fy, fz) || 1;
    vx = (fx / len) * s; vy = (fy / len) * s; vz = (fz / len) * s;
    flying = false; labelled = false; jumped = false; prevJump = false; coyoteT = 0; airT = 0; crashed = false; lean = 0; crouch = 0; carve = 0; slip = 0; ux = g.nx; uy = g.ny; uz = g.nz;
  }
  place(opts.position || [0, 0], opts.heading, opts.speed);

  function crash(reason, extra) { if (crashed) return; crashed = true; rider.hit = { reason: reason || 'crash', x, z, ...(extra || {}) }; emit('crash', { reason: reason || 'crash', ...(extra || {}) }); }

  // ---- one sub-step on the ground
  let inSteer = 0, inTuck = 0, inBrake = 0;   // what the sub-steps use: the input after its ramp (a key is a jump from 0 to 1, a body is not)
  let tSteer = 0, tTuck = 0, tBrake = 0, jumpBufT = 0, kick = 0; // what the person asks for, the jump pressed just before landing, the landing's kick
  let px = 0, py = 0, pz = 0, pqx = 0, pqy = 0, pqz = 0, pqw = 1; // the state one fixed step ago: render(alpha) draws between it and the present
  // a pose set without a step (made, reset) has no step before it: the last step is the present, so render(alpha) draws it where it is at every alpha. It started at the
  // world's origin and only a step or reset moved it: on a title screen (no steps yet) the body was drawn between [0,0,0] and the start, at 1.8, 444 and 887 m as alpha went,
  // and the follow camera went with it (alpine leg 13, 2026-12-08: the model spent 15 minutes on a camera that was right).
  const settle = () => { px = rider.position.x; py = rider.position.y; pz = rider.position.z; pqx = rider.quaternion.x; pqy = rider.quaternion.y; pqz = rider.quaternion.z; pqw = rider.quaternion.w; };
  function contact(h) {
    const g = sample(x, z), G = P.gravity, ny = g.ny;
    // gravity along the slope
    vx += G * ny * g.nx * h; vy += G * (ny * ny - 1) * h; vz += G * ny * g.nz * h;
    let sp = Math.hypot(vx, vy, vz);
    // friction (Coulomb, never reverses the motion) and drag (v^2, tucking lowers it)
    const mu = crashed ? 0.7 : P.snowFriction * num(surface(x, z), 1) + inBrake * P.brakeFriction;
    const k = P.drag * (1 - inTuck * (1 - P.tuckDragScale)) * (crashed ? 6 : 1);
    sp = Math.max(0, sp - mu * G * ny * h); sp /= 1 + k * sp * h;
    const cur = Math.hypot(vx, vy, vz); if (cur > 1e-9) { const s = sp / cur; vx *= s; vy *= s; vz *= s; } else { vx = vy = vz = 0; }
    // steering turns the heading; the edge then drags the velocity round after it
    if (!crashed) heading -= inSteer * (P.turnRate / (1 + P.turnRateFalloff * sp)) * (1 + 0.5 * inBrake) * h;
    let fx = Math.sin(heading), fz = Math.cos(heading); const dn = fx * g.nx + fz * g.nz, fy = -dn / g.ny; const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; const fy2 = fy / fl; fz /= fl;
    const vF = vx * fx + vy * fy2 + vz * fz; let sx = vx - vF * fx, sy = vy - vF * fy2, sz = vz - vF * fz;
    const slipV = Math.hypot(sx, sy, sz), grip = P.grip + inBrake * P.brakeGrip, kill = Math.exp(-grip * h);
    sx *= kill; sy *= kill; sz *= kill; vx = vF * fx + sx; vy = vF * fy2 + sy; vz = vF * fz + sz;
    const before = Math.hypot(vx, vy, vz), vn0 = vx * g.nx + vy * g.ny + vz * g.nz; vx -= vn0 * g.nx; vy -= vn0 * g.ny; vz -= vn0 * g.nz;
    const after = Math.hypot(vx, vy, vz); if (after > 1e-9 && before > 0) { const s = before / after; vx *= s; vy *= s; vz *= s; }
    const slipNow = clamp((slipV / (sp + 2)) * 2.5, 0, 1); slip += (slipNow - slip) * (1 - Math.exp(-10 * h));
    const carveNow = crashed ? 0 : clamp(Math.abs(inSteer) * Math.min(1, sp / 10) * (1 - slip), 0, 1); carve += (carveNow - carve) * (1 - Math.exp(-10 * h));
    // move, then follow the ground (or leave it)
    const nxp = x + vx * h, nzp = z + vz * h, nyp = y + vy * h, g1 = sample(nxp, nzp, scratch);
    if (g1.h - y > P.stepUp && g1.h - nyp > P.stepUp * 0.5) { // a wall: stay put, lose what pushed into it
      const wl = Math.hypot(g1.nx, g1.nz) || 1, wx = g1.nx / wl, wz = g1.nz / wl, into = -(vx * wx + vz * wz);
      if (into > 0) { vx += into * wx; vz += into * wz; if (into > P.crashImpact && !crashed) crash('wall'); }
      return;
    }
    const rise = nyp - g1.h, vn1 = vx * g1.nx + vy * g1.ny + vz * g1.nz;
    if (rise > P.snap || vn1 > G * g1.ny * h * 1.5) { x = nxp; y = nyp; z = nzp; flying = true; labelled = false; airT = 0; coyoteT = P.coyote; takeoffSpeed = Math.hypot(vx, vy, vz); takeoffVy = vy; return; }
    x = nxp; z = nzp; y = g1.h;
  }
  const scratch = { h: 0, nx: 0, ny: 1, nz: 0 };

  // ---- one sub-step in flight
  function ballistic(h) {
    vy -= P.gravity * h; airT += h; coyoteT = Math.max(0, coyoteT - h);
    if (!crashed) heading -= inSteer * P.turnRate * P.airControl * h;
    x += vx * h; y += vy * h; z += vz * h;
    const g = sample(x, z), above = y - g.h;
    if (!labelled && above > 0.25) { labelled = true; emit('takeoff', { speed: takeoffSpeed, vy: takeoffVy }); }
    if (above > 0) return;
    // the ground caught it: land
    y = g.h; const sp = Math.hypot(vx, vy, vz) || 1, vn = vx * g.nx + vy * g.ny + vz * g.nz, impact = Math.max(0, -vn);
    vx -= vn * g.nx; vy -= vn * g.ny; vz -= vn * g.nz;
    const loss = 1 - P.landLoss * clamp(impact / sp, 0, 1); vx *= loss; vy *= loss; vz *= loss;
    flying = false; jumped = false; coyoteT = 0;
    if (labelled) {
      const hard = impact > P.crashImpact; emit('land', { impact, hard, airTime: airT }); kick = Math.max(kick, clamp(impact / P.crashImpact, 0, 1));
      if (!crashed && impact > P.crashImpact * (1 + crouch)) crash('hard-landing');
    }
    labelled = false; airT = 0;
  }

  // ---- the body: the quaternion on the smoothed up vector, rolled by the lean
  function orient() {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    let zx = fx, zy = 0, zz = fz; const d = zx * ux + zy * uy + zz * uz; zx -= d * ux; zy -= d * uy; zz -= d * uz;
    const zl = Math.hypot(zx, zy, zz); if (zl < 1e-6) { zx = 0; zy = 0; zz = 1; } else { zx /= zl; zy /= zl; zz /= zl; }
    // X = Y x Z
    let ax = uy * zz - uz * zy, ay = uz * zx - ux * zz, az = ux * zy - uy * zx; const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    const roll = lean * 0.5, c = Math.cos(roll), s = Math.sin(roll);
    const Xx = ax * c + ux * s, Xy = ay * c + uy * s, Xz = az * c + uz * s, Yx = -ax * s + ux * c, Yy = -ay * s + uy * c, Yz = -az * s + uz * c;
    // rotation matrix (columns X, Y, Z) -> quaternion
    const m00 = Xx, m10 = Xy, m20 = Xz, m01 = Yx, m11 = Yy, m21 = Yz, m02 = zx, m12 = zy, m22 = zz, tr = m00 + m11 + m22;
    let qx, qy, qz, qw;
    if (tr > 0) { const sq = Math.sqrt(tr + 1) * 2; qw = 0.25 * sq; qx = (m21 - m12) / sq; qy = (m02 - m20) / sq; qz = (m10 - m01) / sq; }
    else if (m00 > m11 && m00 > m22) { const sq = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (m21 - m12) / sq; qx = 0.25 * sq; qy = (m01 + m10) / sq; qz = (m02 + m20) / sq; }
    else if (m11 > m22) { const sq = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (m02 - m20) / sq; qx = (m01 + m10) / sq; qy = 0.25 * sq; qz = (m12 + m21) / sq; }
    else { const sq = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (m10 - m01) / sq; qx = (m02 + m20) / sq; qy = (m12 + m21) / sq; qz = 0.25 * sq; }
    const ql = Math.hypot(qx, qy, qz, qw) || 1; rider.quaternion.x = qx / ql; rider.quaternion.y = qy / ql; rider.quaternion.z = qz / ql; rider.quaternion.w = qw / ql;
    rider.pitch = Math.asin(clamp(zy, -1, 1)); rider.roll = roll;
  }

  function publish(g) {
    rider.position.x = x; rider.position.y = y; rider.position.z = z; rider.velocity.x = vx; rider.velocity.y = vy; rider.velocity.z = vz;
    rider.speed = Math.hypot(vx, vy, vz); rider.kmh = rider.speed * 3.6; rider.heading = heading; rider.lean = lean; rider.crouch = crouch; rider.carve = carve; rider.slip = slip; rider.kick = kick;
    rider.grounded = !flying || !labelled; rider.airTime = flying && labelled ? airT : 0; rider.state = crashed ? 'crashed' : (flying && labelled ? 'air' : 'riding');
    rider.normal.x = g.nx; rider.normal.y = g.ny; rider.normal.z = g.nz;
  }

  rider.update = (dt, input) => {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    const inp = input && typeof input === 'object' ? input : {};
    tSteer = crashed ? 0 : clamp(num(inp.steer), -1, 1); tTuck = crashed ? 0 : clamp(num(inp.tuck), 0, 1); tBrake = crashed ? 0 : clamp(num(inp.brake), 0, 1);
    px = rider.position.x; py = rider.position.y; pz = rider.position.z; pqx = rider.quaternion.x; pqy = rider.quaternion.y; pqz = rider.quaternion.z; pqw = rider.quaternion.w;
    jumpBufT = Math.max(0, jumpBufT - dt);
    const jumpIn = !crashed && Boolean(inp.jump);
    if (jumpIn && !prevJump && !jumped) {
      const g = sample(x, z);
      if (!flying) { vx += g.nx * P.jumpSpeed; vy += g.ny * P.jumpSpeed; vz += g.nz * P.jumpSpeed; flying = true; labelled = false; airT = 0; coyoteT = P.coyote; takeoffSpeed = Math.hypot(vx, vy, vz); takeoffVy = vy; jumped = true; emit('jump', {}); }
      else if (coyoteT > 0) { vy = Math.max(vy, 0) + P.jumpSpeed * 0.8; jumped = true; coyoteT = 0; emit('jump', {}); }
      else jumpBufT = P.jumpBuffer; // pressed a moment before the ground: it fires on landing
    }
    prevJump = jumpIn;
    const n = Math.max(1, Math.ceil(dt / SUB)), h = dt / n, ox = x, oy = y, oz = z;
    for (let i = 0; i < n; i++) {
      const sx = x, sy = y, sz = z, svx = vx, svy = vy, svz = vz, sh = heading;
      inSteer += (tSteer - inSteer) * (1 - Math.exp(-P.steerRate * h)); inTuck += (tTuck - inTuck) * (1 - Math.exp(-P.tuckRate * h)); inBrake += (tBrake - inBrake) * (1 - Math.exp(-P.brakeRate * h));
      if (flying) ballistic(h); else contact(h);
      if (![x, y, z, vx, vy, vz, heading].every(Number.isFinite)) { x = sx; y = sy; z = sz; vx = svx; vy = svy; vz = svz; heading = sh; flying = false; vx = vy = vz = 0; }
    }
    if (world && !worldBroken && !crashed) { // the way it went this update, looked at in short pieces so a fast rider cannot pass through a trunk between two steps
      const pieces = Math.max(1, Math.min(8, Math.ceil(Math.hypot(x - ox, z - oz) / (body.r * 0.9))));
      for (let k = 1; k <= pieces && !crashed; k++) {
        const t = k / pieces; spot.x = ox + (x - ox) * t; spot.y = oy + (y - oy) * t; spot.z = oz + (z - oz) * t;
        let r = null; try { r = world.resolveCircle(spot, body.r, body.h, { step: body.step, filter: P.hazardFilter }); } catch (_) { worldBroken = true; break; } // a world that throws never stops the ride: it is left out from then on
        if (r && r.hit && r.depth > 0.02) { const c = r.collider; const bx = spot.x, bz = spot.z; crash(reasonOf(c), { collider: (c && (c.data || c.tag)) || null, x: bx, z: bz }); }
      }
    }
    if (jumpBufT > 0 && !flying && !crashed && !jumped) { // a press from just before the landing
      const g = sample(x, z); vx += g.nx * P.jumpSpeed; vy += g.ny * P.jumpSpeed; vz += g.nz * P.jumpSpeed; flying = true; labelled = false; airT = 0; coyoteT = P.coyote; takeoffSpeed = Math.hypot(vx, vy, vz); takeoffVy = vy; jumped = true; jumpBufT = 0; emit('jump', {});
    }
    kick *= Math.exp(-P.kickDecay * dt); if (kick < 0.002) kick = 0;
    const spd = Math.hypot(vx, vy, vz);
    const leanTarget = crashed ? 0 : inSteer * Math.min(1, spd / P.leanSpeed) * P.maxLean * (1 - 0.35 * inTuck);
    lean += (leanTarget - lean) * (1 - Math.exp(-P.leanRate * dt)); crouch += ((crashed ? 0 : inTuck) - crouch) * (1 - Math.exp(-P.crouchRate * dt));
    const g = sample(x, z); const a = 1 - Math.exp(-12 * dt);
    ux += (g.nx - ux) * a; uy += (g.ny - uy) * a; uz += (g.nz - uz) * a; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    orient(); publish(g); flush();
  };
  rider.crash = (reason) => { crash(reason); rider.state = 'crashed'; flush(); };
  rider.reset = ({ position, heading: h, speed } = {}) => { place(position || [x, z], h ?? heading, speed || 0); inSteer = inTuck = inBrake = tSteer = tTuck = tBrake = 0; jumpBufT = 0; kick = 0; const g = sample(x, z); orient(); publish(g); settle(); emit('reset', {}); flush(); };
  /** The rider drawn between the last two fixed steps: alpha 0..1 is how far the display frame is between them (shell.onFrame gives it). Without it a 60 Hz sim shows on a 144 Hz screen as steps. */
  rider.render = (alpha = 1, out = {}) => {
    const a = clamp(num(alpha, 1), 0, 1), q = rider.quaternion; out.x = px + (rider.position.x - px) * a; out.y = py + (rider.position.y - py) * a; out.z = pz + (rider.position.z - pz) * a;
    let dot = pqx * q.x + pqy * q.y + pqz * q.z + pqw * q.w; const sg = dot < 0 ? -1 : 1; dot *= sg;                 // the short way round, then a normalised lerp (the steps are tiny)
    let qx = pqx + (sg * q.x - pqx) * a, qy = pqy + (sg * q.y - pqy) * a, qz = pqz + (sg * q.z - pqz) * a, qw = pqw + (sg * q.w - pqw) * a; const l = Math.hypot(qx, qy, qz, qw) || 1;
    out.qx = qx / l; out.qy = qy / l; out.qz = qz / l; out.qw = qw / l; return out;
  };
  /** Puts a three.js Object3D (or anything with position.set and quaternion.set) where render(alpha) says, and gives it heading, speed and impact for the follow camera (applyTo(obj, alpha, { camera: false }) leaves those alone). */
  const _r = {};
  rider.applyTo = (obj, alpha = 1, o = {}) => { const r = rider.render(alpha, _r); obj.position.set(r.x, r.y, r.z); obj.quaternion.set(r.qx, r.qy, r.qz, r.qw);
    if (o.camera !== false) { obj.heading = heading; obj.speed = rider.speed; obj.impact = kick * P.crashImpact; }   // what camera.js reads from its target: swing behind, widen the view with speed, dip on a hard landing
    return obj; };
  rider.setParams = (p = {}) => { Object.assign(P, p); return rider; };
  rider.on = (name, fn) => { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); return () => handlers.get(name).delete(fn); };
  const r3 = (v) => Math.round(v * 1000) / 1000;
  rider.toJSON = () => ({ x: r3(x), y: r3(y), z: r3(z), speed: r3(rider.speed), kmh: r3(rider.kmh), heading: r3(heading), grounded: rider.grounded, state: rider.state, lean: r3(lean), crouch: r3(crouch) });
  const g0 = sample(x, z); orient(); publish(g0); settle();
  return rider;
}
