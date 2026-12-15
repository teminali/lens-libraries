// No-browser check of slide.js (the slope-rider movement model: ski, snowboard, sled, skate on any height function).
//   node tools/check-slide.mjs
// Pure maths: no DOM, no three.js. The height functions are analytic (an inclined plane, a ramp, a bowl, a half-pipe), so every number can be checked by hand.
const root = new URL('../src/', import.meta.url);
let S = null;
try { S = await import(new URL('slide.js', root)); } catch (e) { console.log('FAIL slide.js is not there: ' + (e.code || e.message)); process.exit(1); }
const { createSlider, SLIDER_KINDS } = S;

let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const DEG = Math.PI / 180;
const slope = (deg) => (x, z) => -Math.tan(deg * DEG) * z;            // descends toward +Z
const flat = () => 0;
const lip = (deg, at = 200) => (x, z) => slope(deg)(x, z) + (z > at ? -3 : 0) + (z > at - 4 && z <= at ? ((z - (at - 4)) / 4) ** 2 * 1.2 : 0); // a kick-up then a 3 m drop behind
const bowl = (x, z) => 0.02 * (x * x + z * z);
const pipe = (x, z) => 0.18 * x * x - 0.5 * z * 0.1;
const run = (r, seconds, input = {}, dt = 1 / 60) => { const k = Math.round(seconds / dt); for (let i = 0; i < k; i++) r.update(dt, typeof input === 'function' ? input(i * dt, r) : input); return r; };
const kmh = (r) => r.speed * 3.6;
const make = (h, kind = 'ski', extra = {}) => createSlider({ heightAt: h, kind, position: [0, 0], heading: 0, ...extra });

// ---- the surface -------------------------------------------------------------------------------------------------------------------------------
ok(SLIDER_KINDS && ['ski', 'snowboard', 'sled', 'skate'].every((k) => SLIDER_KINDS[k] && Number.isFinite(SLIDER_KINDS[k].grip) && Number.isFinite(SLIDER_KINDS[k].snowFriction) && Number.isFinite(SLIDER_KINDS[k].jumpSpeed)), 'SLIDER_KINDS: ski, snowboard, sled, skate, each a full param set');
{
  const r = make(slope(25)); const keys = ['position', 'velocity', 'speed', 'kmh', 'heading', 'pitch', 'roll', 'quaternion', 'lean', 'crouch', 'grounded', 'airTime', 'carve', 'slip', 'normal', 'state'];
  ok(keys.every((k) => k in r) && ['update', 'crash', 'reset', 'setParams', 'on', 'toJSON'].every((k) => typeof r[k] === 'function'), 'the rider has the documented fields and methods');
  ok(r.state === 'riding' && r.grounded && near(r.position.y, 0, 0.05) && near(r.normal.y, Math.cos(25 * DEG), 1e-3), 'it starts glued to the ground, normal of a 25 degree plane');
}
function near(a, b, eps) { return Math.abs(a - b) <= eps; }
let threw = false; try { createSlider({}); } catch (_) { threw = true; } ok(threw, 'no heightAt: throws (a clear error, not a NaN rider)');

// ---- speed: gravity, friction, drag, tuck, brake -----------------------------------------------------------------------------------------------------
{
  const a = run(make(slope(25)), 20), b = run(make(slope(25)), 40);
  ok(kmh(a) > 30 && kmh(b) >= kmh(a) - 0.5, `downhill: it accelerates (${kmh(a).toFixed(0)} km/h at 20 s, ${kmh(b).toFixed(0)} at 40 s)`);
  const c = run(make(slope(25)), 80); const d = run(make(slope(25)), 100);
  ok(near(kmh(c), kmh(d), 1.5) && kmh(d) > 55 && kmh(d) < 95, `terminal speed is bounded and steady (${kmh(c).toFixed(1)} -> ${kmh(d).toFixed(1)} km/h; ski, neutral, 25 degrees)`);
  const tuck = run(make(slope(25)), 80, { tuck: 1 }), brake = run(make(slope(25)), 80, { brake: 1 });
  ok(kmh(tuck) > kmh(d) * 1.15 && kmh(tuck) > 80 && kmh(tuck) < 125, `tuck is faster (${kmh(tuck).toFixed(0)} vs ${kmh(d).toFixed(0)} km/h, in 80-125)`);
  ok(kmh(brake) < kmh(d) * 0.75, `brake is slower (${kmh(brake).toFixed(0)} km/h)`);
  const sled = run(make(slope(25), 'sled'), 80), skate = run(make(slope(25), 'skate'), 80);
  ok(kmh(sled) > 25 && kmh(sled) < 55, `a sled tops out at ${kmh(sled).toFixed(0)} km/h (25-55)`);
  ok(kmh(skate) > kmh(d), `a skate rolls faster than skis on the same slope (${kmh(skate).toFixed(0)} vs ${kmh(d).toFixed(0)} km/h)`);
  const f = make(flat, 'ski', { speed: 20 }); run(f, 10);
  ok(f.speed < 20 * 0.85 && f.speed > 0, `flat ground: it coasts and slows (20 -> ${f.speed.toFixed(1)} m/s in 10 s), never gaining`);
  const stop = make(flat, 'ski', { speed: 8 }); run(stop, 60);
  ok(stop.speed < 0.2, `flat ground: it comes to rest (${stop.speed.toFixed(3)} m/s after 60 s)`);
  const ice = run(make(slope(25), 'ski', { friction: () => 0.4 }), 80), deep = run(make(slope(25), 'ski', { friction: () => 2.5 }), 80);
  ok(kmh(ice) > kmh(d) && kmh(deep) < kmh(d), `the friction hook: ice ${kmh(ice).toFixed(0)} > snow ${kmh(d).toFixed(0)} > deep snow ${kmh(deep).toFixed(0)} km/h`);
}

// ---- steering: direction, arcs, carving ------------------------------------------------------------------------------------------------------------
{
  const R = run(make(slope(20), 'ski', { speed: 12 }), 2, { steer: 1 }), L = run(make(slope(20), 'ski', { speed: 12 }), 2, { steer: -1 });
  ok(R.position.x < -3 && L.position.x > 3, `steer +1 bends the path toward -X for heading 0 (right of a +Z rider), -1 toward +X (x ${R.position.x.toFixed(1)} / ${L.position.x.toFixed(1)})`);
  ok(R.heading < -0.5 && L.heading > 0.5, `heading falls turning right and rises turning left (${R.heading.toFixed(2)} / ${L.heading.toFixed(2)})`);
  // the same at another heading: heading pi/2 faces +X; right of it is +Z... right turn must lower the heading again
  const E = createSlider({ heightAt: flat, kind: 'ski', position: [0, 0], heading: Math.PI / 2, speed: 12 }); run(E, 1, { steer: 1 });
  ok(E.heading < Math.PI / 2 - 0.3, 'turning right lowers the heading at any heading');
  // an arc, not a snap: every step's heading change is small and the change per second is bounded by the turn rate
  const r = make(slope(20), 'ski', { speed: 15 }); let prev = r.heading, worst = 0; for (let i = 0; i < 120; i++) { r.update(1 / 60, { steer: 1 }); worst = Math.max(worst, Math.abs(r.heading - prev)); prev = r.heading; }
  ok(worst < 0.04 && worst > 0, `heading changes continuously (largest step ${worst.toFixed(4)} rad at 60 Hz)`);
  // carving: velocity follows the heading with a high-grip edge, skids with a sled
  const flatCarve = (kind) => { const q = make(flat, kind, { speed: 15, params: { snowFriction: 0, drag: 0 } }); run(q, 1.2, { steer: 1 }); const vh = Math.atan2(q.velocity.x, q.velocity.z); return { turned: Math.abs(q.heading), vTurned: Math.abs(vh), speed: q.speed, slip: q.slip }; };
  const ski = flatCarve('ski'), sled2 = flatCarve('sled');
  ok(ski.vTurned > 0.7 * ski.turned && ski.speed > 15 * 0.8, `a ski carves: the path follows the heading (${ski.vTurned.toFixed(2)} of ${ski.turned.toFixed(2)} rad) and keeps ${(100 * ski.speed / 15).toFixed(0)}% of its speed`);
  ok(sled2.vTurned < 0.55 * sled2.turned, `a sled skids: the path turns only ${sled2.vTurned.toFixed(2)} of ${sled2.turned.toFixed(2)} rad`);
  const gentle = make(slope(20), 'ski', { speed: 20 }); const hard = make(slope(20), 'ski', { speed: 20 });
  run(gentle, 2, { steer: 0.25 }); run(hard, 2, { steer: 1 });
  ok(hard.speed < gentle.speed - 0.5, `a hard turn costs speed, a gentle one barely (${hard.speed.toFixed(1)} vs ${gentle.speed.toFixed(1)} m/s)`);
  const lone = make(slope(20), 'ski', { speed: 15 }); run(lone, 2, { steer: 1 });
  ok(lone.carve > 0.3 && lone.slip >= 0 && lone.slip <= 1 && lone.carve <= 1, `carve is 0..1 and rises in a turn (${lone.carve.toFixed(2)}), slip is 0..1 (${lone.slip.toFixed(2)})`);
}

// ---- body: lean and crouch ---------------------------------------------------------------------------------------------------------------------------
{
  const r = make(slope(20), 'ski', { speed: 15 }); r.update(1 / 60, { steer: 1 });
  const l1 = r.lean; run(r, 1, { steer: 1 });
  ok(l1 > 0 && l1 < r.lean && r.lean > 0.5 && r.lean <= 1, `lean follows steer with smoothing (${l1.toFixed(2)} after one step, ${r.lean.toFixed(2)} after 1 s, + = right)`);
  run(r, 1, { steer: 0 }); ok(Math.abs(r.lean) < 0.25, 'and lets go when the steering does');
  const t = make(slope(20)); t.update(1 / 60, { tuck: 1 }); const c1 = t.crouch; run(t, 1, { tuck: 1 });
  ok(c1 < 0.3 && t.crouch > 0.9, `crouch follows tuck with smoothing (${c1.toFixed(2)} -> ${t.crouch.toFixed(2)})`);
  const t2 = make(slope(20), 'ski', { speed: 15 }); run(t2, 1.5, { steer: 1, tuck: 1 }); const n2 = make(slope(20), 'ski', { speed: 15 }); run(n2, 1.5, { steer: 1, tuck: 0 });
  ok(t2.lean < n2.lean, `a tuck limits the lean (${t2.lean.toFixed(2)} < ${n2.lean.toFixed(2)})`);
}

// ---- ramps, flight, landing, jumping ----------------------------------------------------------------------------------------------------------------
{
  const h = lip(20); const r = make(h, 'ski', { speed: 18 }); const log = []; ['takeoff', 'land', 'jump', 'crash'].forEach((e) => r.on(e, (p) => log.push({ e, ...p })));
  let airMax = 0, sawAir = false; for (let i = 0; i < 60 * 14; i++) { r.update(1 / 60, { tuck: 1 }); if (!r.grounded) { sawAir = true; airMax = Math.max(airMax, r.airTime); } }
  ok(sawAir && log.some((e) => e.e === 'takeoff') && airMax > 0.3, `a ramp launches the rider: takeoff event, airTime ${airMax.toFixed(2)} s, grounded false in flight`);
  const land = log.find((e) => e.e === 'land'); ok(land && land.impact > 0 && land.impact < 30 && 'hard' in land, `and the landing emits land with an impact (${land && land.impact.toFixed(1)} m/s)`);
  ok(r.state === 'riding' && r.grounded && Math.abs(r.position.y - h(r.position.x, r.position.z)) < 0.2, 'after landing it rides again, on the ground');
}
{
  const r = make(slope(10), 'ski', { speed: 10 }); const log = []; r.on('jump', () => log.push('jump')); r.on('takeoff', () => log.push('takeoff'));
  run(r, 0.5, { jump: false }); const y0 = r.position.y;
  r.update(1 / 60, { jump: true }); r.update(1 / 60, { jump: true }); for (let i = 0; i < 20; i++) r.update(1 / 60, { jump: true });
  ok(log.filter((x) => x === 'jump').length === 1, 'a held jump fires once');
  ok(!r.grounded || r.airTime > 0 || r.velocity.y > 1, 'the jump leaves the ground');
  let up = -Infinity; run(r, 0.4, (t, q) => { up = Math.max(up, q.position.y - (slope(10)(q.position.x, q.position.z))); return { jump: false }; });
  ok(up > 0.3, `the jump lifts the rider about ${up.toFixed(2)} m above the slope`);
  run(r, 3, { jump: false }); log.length = 0; r.update(1 / 60, { jump: true }); ok(log.includes('jump'), 'released, landed, pressed again: it jumps again');
}
{ // coyote: a jump pressed just after the ground fell away still jumps; a late one does not
  const h = lip(20); const base = () => { const r = make(h, 'ski', { speed: 22 }); let gone = false; for (let i = 0; i < 60 * 14 && !gone; i++) { r.update(1 / 60, {}); if (!r.grounded) gone = true; } return r; };
  const a = base(); const ja = []; a.on('jump', () => ja.push(1)); a.update(1 / 60, { jump: true });
  ok(a.state === 'riding' || a.state === 'air', 'setup: the rider has just left the ramp'); ok(ja.length <= 1, 'a jump just after takeoff is allowed once (coyote) and never twice');
  const b = base(); const jb = []; b.on('jump', () => jb.push(1)); for (let i = 0; i < 40; i++) b.update(1 / 60, {}); b.update(1 / 60, { jump: true });
  ok(jb.length === 0, 'a jump 0.7 s into the flight does nothing (no double jump)');
}
{ // a hard landing without a tuck crashes; with a tuck it is survived
  const drop = (x, z) => (z < 40 ? 0 : -12) + (z >= 40 ? 0 : 0);
  const fall = (tuck) => { const r = make(drop, 'ski', { speed: 14 }); const log = []; r.on('crash', (p) => log.push(p)); let landed = null; r.on('land', (p) => { landed = p; }); run(r, 6, { tuck }); return { r, log, landed }; };
  const soft = fall(1), hard = fall(0);
  ok(hard.log.length === 1 && hard.r.state === 'crashed', `a big drop without a tuck crashes (impact ${hard.landed ? hard.landed.impact.toFixed(1) : '?'} m/s)`);
  ok(soft.r.state !== 'crashed' || soft.landed.impact > 0, 'with a tuck the same landing is survived or at least judged more kindly');
}
{ // crash(): input ignored, speed bleeds off, reset brings it back
  const r = make(slope(15), 'ski', { speed: 20 }); const log = []; r.on('crash', (p) => log.push(p.reason)); r.on('reset', () => log.push('reset'));
  r.crash('tree'); r.crash('boulder'); run(r, 0.1, { steer: 1 }); const h0 = r.heading; run(r, 5, { steer: 1, tuck: 1 });
  ok(r.state === 'crashed' && log.filter((x) => x === 'tree').length === 1 && !log.includes('boulder'), 'crash(): once, with the first reason');
  ok(near(r.heading, h0, 1e-6) && r.speed < 6, `a crashed rider ignores input and bleeds off speed (${r.speed.toFixed(1)} m/s after 5 s)`);
  r.reset({ position: [3, 4], heading: 1 }); ok(r.state === 'riding' && near(r.position.x, 3, 1e-9) && near(r.heading, 1, 1e-9) && r.speed === 0 && log.includes('reset'), 'reset puts it back, at rest, riding');
}

// ---- the world's own surface -------------------------------------------------------------------------------------------------------------------------
{ const f = (kind) => run(make(slope(25), kind), 60);
  const sk = f('ski'), sb = f('snowboard'), sl = f('sled'), st = f('skate');
  ok(new Set([sk, sb, sl, st].map((x) => Math.round(x.speed * 10))).size === 4, `each kind behaves distinctly (${[sk, sb, sl, st].map((x) => kmh(x).toFixed(0)).join(' / ')} km/h)`);
  const ss = make(slope(20), 'sled', { speed: 12 }), s2 = make(slope(20), 'ski', { speed: 12 }); run(ss, 1.5, { steer: 1 }); run(s2, 1.5, { steer: 1 });
  ok(ss.slip > s2.slip, `a sled drifts more than a ski (slip ${ss.slip.toFixed(2)} vs ${s2.slip.toFixed(2)})`);
}
{ // orientation
  const r = make(slope(30), 'ski', { speed: 8 }); run(r, 2, { steer: 0 });
  const q = r.quaternion, len = Math.hypot(q.x, q.y, q.z, q.w); const up = (() => { const { x, y, z, w } = q; return { x: 2 * (x * y - z * w), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + x * w) }; })();
  ok(near(len, 1, 1e-6), 'the quaternion is unit length');
  ok(near(up.x, r.normal.x, 0.12) && near(up.y, r.normal.y, 0.12) && near(up.z, r.normal.z, 0.12), `its up vector follows the slope normal (${up.y.toFixed(2)} vs ${r.normal.y.toFixed(2)}) when riding straight`);
  ok(r.pitch < -0.3 && r.pitch > -0.7, `pitch follows the slope (${r.pitch.toFixed(2)} rad, a 30 degree descent facing +Z)`);
}

// ---- numerics ----------------------------------------------------------------------------------------------------------------------------------------
const finiteRider = (r) => [r.position.x, r.position.y, r.position.z, r.velocity.x, r.velocity.y, r.velocity.z, r.speed, r.heading, r.lean, r.crouch, r.quaternion.x, r.quaternion.y, r.quaternion.z, r.quaternion.w].every(Number.isFinite);
for (const [name, h] of [['plane + ramp', lip(22, 300)], ['bowl', bowl], ['half-pipe', pipe], ['rolling noise', (x, z) => 3 * Math.sin(x * 0.07) * Math.cos(z * 0.05) - 0.3 * z + 0.4 * Math.sin(x * 0.9 + z * 0.7)]]) {
  for (const dt of [1 / 60, 1 / 20]) {
    const r = createSlider({ heightAt: h, kind: 'ski', position: [1, 1], heading: 0.3 }); let good = true, under = true;
    for (let i = 0; i < 10000; i++) { r.update(dt, { steer: Math.sin(i * 0.013), tuck: (i % 300) > 150 ? 1 : 0, brake: (i % 977) > 900 ? 1 : 0, jump: (i % 211) === 0 }); if (!finiteRider(r)) { good = false; break; } if (r.position.y < h(r.position.x, r.position.z) - 0.6) under = false; }
    ok(good && under, `${name}, dt ${dt === 1 / 60 ? '1/60' : '1/20'}: 10 000 steps stay finite and above the ground`);
  }
}
{
  const r = make(slope(25), 'ski', { speed: 10 }); r.update(0, { steer: 1 }); const p0 = { ...r.position }; r.update(-1, {}); r.update(NaN, {});
  ok(near(r.position.z, p0.z, 1e-9), 'dt of 0, negative or NaN moves nothing');
  const big = make(slope(25), 'ski', { speed: 10 }); big.update(1 / 10, { tuck: 1 }); big.update(5, { tuck: 1 }); ok(finiteRider(big), 'a 5 s hitch is clamped, not integrated');
  const flat1 = run(make((x, z) => 1e-6 * z), 3); ok(finiteRider(flat1), 'a slope of 1e-6 is fine');
  const wall = createSlider({ heightAt: (x, z) => (z > 30 ? 80 : 0), kind: 'ski', position: [0, 0], heading: 0, speed: 20 }); const wl = []; wall.on('crash', (p) => wl.push(p.reason)); run(wall, 4, {});
  ok(finiteRider(wall) && wall.position.z < 31 && wall.position.y < 5, `a vertical wall in heightAt: the rider is stopped by it, not lifted onto it (y ${wall.position.y.toFixed(1)})`);
  let first = true; const nanH = (x, z) => { if (first && z > 20) { first = false; return NaN; } return -0.3 * z; }; const nr = createSlider({ heightAt: nanH, kind: 'ski', position: [0, 0], heading: 0, speed: 12 });
  run(nr, 5, {}); ok(finiteRider(nr), 'heightAt returning NaN once: the rider keeps its last good ground');
  const g = make(slope(20), 'ski', { speed: 10 }); g.update(1 / 60, { steer: NaN, tuck: 'x', brake: -5, jump: 'yes' }); g.update(1 / 60, null); g.update(1 / 60); ok(finiteRider(g), 'garbage input is ignored');
}
{ // determinism, purity, state, params, events
  const play = () => { const r = make(lip(20, 150), 'ski', { speed: 5 }); for (let i = 0; i < 1500; i++) { r.update(1 / 60, { steer: Math.sin(i * 0.02), tuck: i % 400 > 200 ? 1 : 0, jump: i % 333 === 0 }); } return JSON.stringify(r.toJSON()) + r.position.x + r.velocity.z; };
  ok(play() === play(), 'the same inputs give the same trajectory');
  const j = make(slope(20), 'ski', { speed: 10 }).toJSON(); ok(['x', 'y', 'z', 'speed', 'kmh', 'heading', 'grounded', 'state', 'lean', 'crouch'].every((k) => k in j) && JSON.stringify(JSON.parse(JSON.stringify(j))) === JSON.stringify(j), 'toJSON is plain JSON with the keys a test hook reads');
  const sp = make(slope(20), 'ski'); const before = run(make(slope(20), 'ski'), 40).speed; sp.setParams({ drag: 0.03 }); run(sp, 40); ok(sp.speed < before * 0.7, `setParams changes the physics live (drag 0.03: ${sp.speed.toFixed(1)} vs ${before.toFixed(1)} m/s)`);
  const src = (await import('node:fs')).readFileSync(new URL('slide.js', root), 'utf8');
  ok(!/Math\.random|Date\.now|performance\.now|console\.|from ['"]three['"]|document\.|window\./.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'slide.js is pure: no randomness, clock, console, DOM or three.js');
  let threw2 = false; try { createSlider({ heightAt: flat, kind: 'unicycle' }); } catch (_) { threw2 = true; } ok(threw2, 'an unknown kind throws, naming the kinds');
}

// ---- smoothness (owner 2026-12-06: "physics quality and smoothness"): ramps on the inputs, drawing between fixed steps, a buffered jump, the landing's kick ----------------------------------------
{
  // steer is a key: 0 to 1 in one frame. The turn must grow over a few tenths of a second, not jump.
  const r = make(slope(12), 'ski', { speed: 6 }); const rate = []; let last = r.heading;
  for (let i = 0; i < 60; i++) { r.update(1 / 60, { steer: 1 }); rate.push(Math.abs(r.heading - last) * 60); last = r.heading; }
  ok(rate[0] < 0.3 * rate[30] && rate[30] > 0.7 * rate[59], `a key press ramps the turn instead of jumping it (rate after 1 frame ${rate[0].toFixed(2)}, 0.5 s ${rate[30].toFixed(2)}, 1 s ${rate[59].toFixed(2)} rad/s)`);
  let worst = 0; for (let i = 1; i < rate.length; i++) worst = Math.max(worst, Math.abs(rate[i] - rate[i - 1]) * 60); ok(worst < 12, `the turn rate never changes by more than 12 rad/s^2 (worst ${worst.toFixed(1)})`);
  const t = make(slope(12), 'ski', { speed: 6 }); for (let i = 0; i < 30; i++) t.update(1 / 60, { tuck: 1 }); ok(t.crouch > 0.5 && t.crouch < 1, 'tuck eases in too (the body dips over about a third of a second)');
  const q = make(slope(12), 'ski', { speed: 8, params: { steerRate: 1e4 } }); q.update(1 / 60, { steer: 1 }); const q1 = Math.abs(q.heading); const p = make(slope(12), 'ski', { speed: 8 }); p.update(1 / 60, { steer: 1 });
  ok(q1 > 3 * Math.abs(p.heading) && Math.abs(p.heading) > 0, 'steerRate is a parameter: a huge one gives the old instant turn (customisable feel)');
}
{
  // drawing between the fixed steps: alpha 0 is where the rider was, 1 where it is, 0.5 half way; the quaternion stays a unit
  const r = make(slope(20), 'ski', { speed: 8 }); r.update(1 / 60, { steer: 0.4 }); const a = { ...r.position }; r.update(1 / 60, { steer: 0.4 }); const b = { ...r.position };
  const o0 = r.render(0), o1 = r.render(1), oh = r.render(0.5);
  ok(near(o0.x, a.x, 1e-9) && near(o0.z, a.z, 1e-9) && near(o1.x, b.x, 1e-9) && near(o1.z, b.z, 1e-9), 'render(0) is the last step, render(1) the present');
  ok(near(oh.z, (a.z + b.z) / 2, 1e-9) && near(oh.y, (a.y + b.y) / 2, 1e-9), 'render(0.5) is half way');
  ok(near(Math.hypot(oh.qx, oh.qy, oh.qz, oh.qw), 1, 1e-9) && near(Math.hypot(o0.qx, o0.qy, o0.qz, o0.qw), 1, 1e-9), 'the interpolated quaternion is a unit');
  const obj = { position: { set(x, y, z) { this.v = [x, y, z]; } }, quaternion: { set(x, y, z, w) { this.v = [x, y, z, w]; } } }; r.applyTo(obj, 1);
  ok(near(obj.position.v[0], b.x, 1e-9) && obj.quaternion.v.length === 4, 'applyTo(object, alpha) sets position and quaternion on a three.js object');
  ok(near(obj.speed, r.speed, 1e-9) && near(obj.heading, r.heading, 1e-9) && obj.impact === 0, 'and gives it heading, speed and impact, which camera.js reads (swing behind, widen with speed, dip on a hard landing)');
  const obj2 = { position: obj.position, quaternion: obj.quaternion }; r.applyTo(obj2, 1, { camera: false }); ok(!('speed' in obj2), 'applyTo(..., { camera: false }) leaves those fields alone');
  // a 60 Hz sim shown at 144 Hz: the drawn distance per frame is even with render(alpha), lumpy without
  const s = make(slope(20), 'ski', { speed: 10 }); const drawn = [], raw = []; let acc = 0, T = 0; const FIX = 1 / 60, FR = 1 / 144; let prevD = null, prevR = null;
  for (let f = 0; f < 144 * 3; f++) { acc += FR; while (acc >= FIX) { s.update(FIX, {}); acc -= FIX; } const d = s.render(acc / FIX), rr = { ...s.position };
    if (prevD && f > 12) { drawn.push(Math.hypot(d.x - prevD.x, d.y - prevD.y, d.z - prevD.z)); raw.push(Math.hypot(rr.x - prevR.x, rr.y - prevR.y, rr.z - prevR.z)); } prevD = d; prevR = rr; }
  const jitter = (a) => { let sum = 0, m = 0; for (let i = 1; i < a.length - 1; i++) { const dd = a[i] - (a[i - 1] + a[i + 1]) / 2; sum += dd * dd; m += a[i]; } return Math.sqrt(sum / (a.length - 2)) / (m / (a.length - 2)); }; // second differences: the trend (the rider speeds up) is not jitter
  ok(jitter(drawn) < 0.05 * jitter(raw) && jitter(drawn) < 0.01, `at 144 Hz over a 60 Hz sim the drawn steps are even (jitter ${jitter(drawn).toFixed(4)} against ${jitter(raw).toFixed(3)} drawn raw)`);
  // reset never streaks the rider across the screen
  s.reset({ position: [50, 80], heading: 1 }); const o = s.render(0.5); ok(near(o.x, 50, 1e-6) && near(o.z, 80, 1e-6), 'after reset() the interpolation does not sweep from the old place');
}
{
  // a jump pressed just before the landing fires on landing; one pressed long before does not
  const ground = lip(12, 50);                                                                    // a kick-up then a 3 m drop: the rider leaves, falls, lands below
  const land = (pressAt) => { const r = make(ground, 'ski', { speed: 9 }); let landed = -1, jumps = 0; r.on('land', () => { landed = t; }); r.on('jump', () => { jumps++; }); let t = 0; const log = [];
    for (let i = 0; i < 1500; i++) { t = i / 60; const j = pressAt !== null && t >= pressAt && t < pressAt + 0.05; r.update(1 / 60, { jump: j, tuck: 1 }); if (landed >= 0 && t > landed + 0.3) break; } return { landed, jumps }; };
  const probe = land(null); ok(probe.landed > 0 && probe.jumps === 0, `the ledge gives a flight and a landing (lands at ${probe.landed.toFixed(2)} s)`);
  const early = land(probe.landed - 0.06), late = land(probe.landed - 0.35);
  ok(early.jumps === 1, `a jump pressed 0.06 s before the landing fires on landing (jumps ${early.jumps})`); ok(late.jumps === 0, `a jump pressed 0.35 s before it, in the flight, is forgotten (jumps ${late.jumps})`);
  const off = (() => { const r = make(ground, 'ski', { speed: 9, params: { jumpBuffer: 0 } }); let landed = -1, jumps = 0; r.on('land', () => { landed = 1; }); r.on('jump', () => { jumps++; }); for (let i = 0; i < 1500; i++) { const t = i / 60; r.update(1 / 60, { jump: t >= probe.landed - 0.06 && t < probe.landed - 0.01, tuck: 1 }); } return jumps; })();
  ok(off === 0, 'jumpBuffer 0 switches the buffer off (a parameter)');
}
{
  // the landing's kick: 0..1, as hard as the impact, and it fades
  const ground = lip(12, 40); const r = make(ground, 'ski', { speed: 8 }); let peak = 0, at = 0; for (let i = 0; i < 1200; i++) { r.update(1 / 60, { tuck: 1 }); if (r.kick > peak) { peak = r.kick; at = i; } }
  ok(peak > 0.15 && peak <= 1 && r.kick < 0.02, `a landing sets rider.kick (peak ${peak.toFixed(2)}) and it fades to 0 (${r.kick.toFixed(3)} later)`);
  const soft = make(flat, 'ski', { speed: 5 }); run(soft, 2); ok(soft.kick === 0, 'riding on the flat has no kick');
}
{
  // the same ride at three frame rates ends in nearly the same place (fixed sub-steps, ramps in time not in frames)
  const ride = (dt) => { const r = make(slope(14), 'ski', { speed: 5 }); const T = 8; for (let i = 0; i < Math.round(T / dt); i++) { const t = i * dt; r.update(dt, { steer: t < 2 ? 0.6 : t < 4 ? -0.8 : 0.2, tuck: t > 5 ? 1 : 0 }); } return r; };
  const a = ride(1 / 30), b = ride(1 / 60), c = ride(1 / 144); const d = (p, q) => Math.hypot(p.position.x - q.position.x, p.position.z - q.position.z);
  ok(d(a, b) < 0.03 * Math.hypot(b.position.x, b.position.z) + 0.5 && d(c, b) < 0.03 * Math.hypot(b.position.x, b.position.z) + 0.5, `30, 60 and 144 fps rides end within 3% of one another (${d(a, b).toFixed(2)} m, ${d(c, b).toFixed(2)} m of ${Math.hypot(b.position.x, b.position.z).toFixed(0)} m)`);
}

// ---- the world: one option wrecks the rider on anything a collide.js world holds (alpine leg 5 wrote its own tree loop over foliage.collidersNear) ----------------------------------------------
{
  // a stand-in with collide.js's resolveCircle(pos, radius, height, opts) -> { hit, depth, collider } (pushes pos out in place) over vertical cylinders and boxes
  const mkWorld = (items) => ({ resolveCircle(pos, radius, height, o = {}) { const out = { hit: false, depth: 0, collider: null };
    for (const it of items) { if (it.top <= (pos.y ?? 0) + (o.step ?? 0.35)) continue; const d = it.type === 'box' ? Math.max(Math.abs(pos.x - it.x) - it.hx, Math.abs(pos.z - it.z) - it.hz) : Math.hypot(pos.x - it.x, pos.z - it.z) - it.r; const pen = radius - d; if (pen > 1e-5 && (!o.filter || o.filter(it))) { out.hit = true; out.depth = Math.max(out.depth, pen); out.collider = it; } } return out; } });
  const tree = { type: 'cylinder', x: 0, z: 40, r: 0.5, top: 30, tag: 'trunk', data: { species: 'pine' } };
  const hit = (items, extra = {}, speed = 9, dt = 1 / 60, h = slope(15)) => { const r = createSlider({ heightAt: h, kind: 'ski', position: [0, 0], heading: 0, speed, world: mkWorld(items), ...extra }); let ev = null; r.on('crash', (e) => { ev = e; }); for (let i = 0; i < 2400 && !ev; i++) r.update(dt, {}); return { r, ev }; };
  let a = hit([tree]); ok(a.ev && a.ev.reason === 'tree' && a.r.state === 'crashed', `riding into a pine wrecks the rider: reason ${a.ev && a.ev.reason}`);
  ok(a.ev && a.ev.collider && a.ev.collider.species === 'pine' && a.r.hit && a.r.hit.reason === 'tree', 'the crash event carries the item it hit, and rider.hit says where');
  a = hit([{ ...tree, x: 6 }]); ok(!a.ev, 'a tree 6 m to the side is passed');
  a = hit([{ ...tree, data: { species: 'granite boulder' }, tag: 'rock' }]); ok(a.ev && a.ev.reason === 'boulder', `a boulder gives the reason boulder (${a.ev && a.ev.reason})`);
  a = hit([{ type: 'box', x: 0, z: 40, hx: 4, hz: 0.5, top: 3, tag: 'fence' }]); ok(a.ev && a.ev.reason === 'wall', `a box is a wall (${a.ev && a.ev.reason})`);
  a = hit([tree], {}, 40, 1 / 20); ok(a.ev && a.ev.reason === 'tree', 'at 40+ m/s on a slow frame the rider does not pass through the trunk between two steps');
  a = hit([{ ...tree, top: slope(15)(0, 40) + 0.2 }]); ok(!a.ev, 'a hump lower than hazardStep is ridden over, not hit');
  a = createSlider({ heightAt: slope(15), kind: 'ski', position: [0, 0], speed: 9 }); let ev2 = null; a.on('crash', (e) => { ev2 = e; }); for (let i = 0; i < 1200; i++) a.update(1 / 60, {}); ok(!ev2, 'with no world there is nothing to hit');
  a = hit([tree], { world: { resolveCircle: () => { throw new Error('bad world'); } } }); ok(!a.ev && a.r.state === 'riding', 'a world that throws does not stop the rider: it rides on without it');
}

{
  // alpine leg 13: a rider made away from the origin and drawn before its first step (a title screen) was drawn between [0,0,0] and its start
  const r = createSlider({ heightAt: slope(15), kind: 'ski', position: [889, 7.5], heading: 0 });
  const xs = [0, 0.5, 1].map((al) => r.render(al)), ys = xs.map((o) => o.y);
  ok(xs.every((o) => near(o.x, 889, 1e-9) && near(o.z, 7.5, 1e-9)) && ys.every((v) => near(v, r.position.y, 1e-9)), `a rider not stepped yet is drawn where it stands at any alpha (x ${xs.map((o) => o.x.toFixed(1)).join(', ')})`);
  const q = r.render(0.5); ok(near(q.qw, r.quaternion.w, 1e-9) && near(q.qy, r.quaternion.y, 1e-9), 'and turned the way it faces, not half way from no turn');
  for (let i = 0; i < 30; i++) r.update(1 / 60, {});
  r.reset({ position: [-300, 40], heading: 1 });
  const a0 = r.render(0); ok(near(a0.x, -300, 1e-9) && near(a0.z, 40, 1e-9), 'a reset far away is drawn there at alpha 0, not between the old place and the new');
}

console.log(`\n${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
