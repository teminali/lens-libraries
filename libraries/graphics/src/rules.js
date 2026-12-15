/**
 * lens-graphics/rules.js: the rules of a run as data: gates in order, checkpoint rings, pickups and zones, a run clock with penalties, score with combo, medals, win and lose.
 * Plain browser JS, no three.js, no DOM: it works in node too. Slalom, racing, obstacle runs, collectathons, survival timers and arena rounds are mostly this, so
 * a game declares them instead of coding them. It builds on gameplay.js (createEmitter for events, createScore for the combo).
 *
 *   import { createRules } from 'lens-graphics/rules.js';
 *   const rules = createRules({ penalty: 2 });                                   // seconds added for a missed gate
 *   rules.course({ forward: [0, 1], gates: [ { a: [-3, 30], b: [3, 30] }, { a: [3, 50], b: [9, 50] } ], finish: { a: [-25, 420], b: [25, 420] } });
 *   rules.medals({ gold: 70, silver: 85, bronze: 100 });                        // by time (lower is better); { by: 'score' } for points
 *   rules.on('gate', (e) => sfx.play('coin', { pitch: 1 + e.combo * 0.05 })); rules.on('miss', () => ui.toast('+2.0 s', { kind: 'bad' }));
 *   rules.on('finish', (r) => showResult(r.time, r.medal)); rules.on('lose', (r) => showCrash(r.reason));
 *   rules.start();                                                               // Play pressed; rules.restart() for a new run
 *   // every fixed step, with the world positions of whatever is tracked (the rider, an AI racer, ...):
 *   rules.update(dt, { player: { x, y, z } });
 *   if (hitATree) rules.fail('tree');                                            // hazards call fail
 *
 * Every crossing is judged on the movement SEGMENT from the last position to this one (never on a point), so a fast mover cannot tunnel through a thin gate, and the
 * first update after start() or restart() only records positions (a teleport crosses nothing). Metres, y up, a gate is a vertical plane over a segment of the xz ground.
 *
 * createRules({ penalty: 2.0 (seconds for a missed gate), forward: [0, 1] (the course's direction in xz: +Z), combo: { window: 2.5, tiers, multipliers } (gameplay.js
 *   createScore options: the window times pickups and optional gates; a required gate or ring holds the combo until the next miss, unless you name a window) | false (no combo:
 *   every point counts once) })
 * Declaring:
 *   gate(id, { a: [x, z], b: [x, z] (the two posts), y: [y0, y1] (the height it spans: flying over is not passing), forward: [dx, dz] (default the rules' own), subject: 'player',
 *     points: 100, required: true (in the ordered course: skipping it costs the penalty), penalty (this gate's own seconds), direction: 'forward' | 'any', missReach: 60 })
 *     Hit: the subject's movement crosses the segment between the posts along `forward`. Miss (required gates only, the next one in order): it crosses the gate's EXTENDED
 *     LINE along `forward` outside the posts (within missReach metres of the nearer post: farther is an unrelated crossing and is ignored), or inside the posts but out of the
 *     y range ('height'), or a later gate is hit first ('skipped'). A miss adds the penalty, breaks the combo and makes the next gate the active one.
 *   course({ forward, gates: [gate spec...] (ids gate-1, gate-2, ...), finish: { a, b } (a LINE: crossing it between the posts, or beside them within missReach (60 m), ends the run; beside gives wide: true) | { sphere | box | cylinder } (a zone), ordered: true })
 *   checkpoints([shape...], { ordered: true, points: 100, tag, prefix: 'cp-' }): rings or zones to pass in order (ids cp-1, cp-2, ...); out of order is ignored.
 *   volume(id, shape, { subject: 'player', once: false, tag: null, points: 0 }): a zone. shape = { sphere: [x, y, z, r] } | { box: { center: [x, y, z], size: [w, h, d], rotY: 0 } }
 *     | { cylinder: { center: [x, y, z] (its middle), r, h } } (vertical). Emits 'enter' / 'exit' as the subject passes in and out; once + points makes a pickup.
 *   win(when) / lose(when): when = 'gates-done' (every required gate and ring resolved) | 'finish' (the finish crossed) | 'fail' (rules.fail called: lose's default) |
 *     { time: seconds } (the clock) | (snapshot) => boolean (read each update: the snapshot is toJSON()). Several may be set: the first to hold ends the run.
 *     A course with a finish and no win declared wins on the finish.
 *   medals({ gold, silver, bronze, by: 'time' | 'score' }): thresholds; by time lower is better (<=), by score higher is better (>=).
 * Running:
 *   start() (ready -> running), restart() (reset + running), reset() (back to ready), pause(on), update(dt, subjects), penalize(seconds, reason), fail(reason).
 *   state: 'ready' | 'running' | 'won' | 'lost'; time = rawTime + penaltyTime (the clock runs only while running and not paused); result (null until the run ends).
 *   stats() -> { gatesHit, gatesMissed, gatesTotal, next (id | null), nextIndex, score, combo, multiplier, time, state }; toJSON() -> plain rounded JSON for a test hook.
 * Events: rules.on(name, fn) -> off (a '*' listener gets (name, payload)): 'start' 'restart' 'gate' { id, index (from 0: the first gate is index 0, id gate-1; show index + 1 of total), total, hit, points, combo, multiplier, score, subject }
 *   'miss' { id, index, reason: 'outside' | 'height' | 'skipped', penalty } 'penalty' { seconds, reason } 'enter' / 'exit' { id, tag, subject } 'combo' { combo, multiplier }
 *   'combo-reset' { combo } 'finish' { time, rawTime, penaltyTime, score, gates: { hit, missed, total }, medal, won: true, wide (true: crossed beside the posts) } 'lose' { reason, time, ... } 'change'.
 *
 * API: createRules({ penalty: 2 (s for a missed gate), forward: [0, 1], combo: { window } | false }) -> rules
 *   declare: rules.course({ forward, gates: [{ a: [x, z], b: [x, z], y: [y0, y1], points, required, penalty }] (ids gate-1, gate-2 ...), finish: { a, b } | a zone, ordered: true }),
 *   gate(id, spec), checkpoints([shape], { ordered, points }), volume(id, { sphere: [x, y, z, r] } | { box: { center, size, rotY } } | { cylinder: { center, r, h } }, { once, points, tag }),
 *   win(when) / lose(when) (when: 'gates-done' | 'finish' | 'fail' | { time } | (snapshot) => bool), medals({ gold, silver, bronze, by: 'time' | 'score' })
 *   run: rules.start(), restart(), reset(), pause(on), update(dt, { player: { x, y, z } }) (crossings judged on the movement segment), penalize(seconds, reason), fail(reason)
 *   reads: state 'ready' | 'running' | 'won' | 'lost', time (raw + penalties), result; stats() -> { gatesHit, gatesMissed, gatesTotal, next, nextIndex, score, combo, multiplier, time, state };
 *   toJSON() -> plain rounded JSON for the test hook
 *   rules.on(name, fn) -> off: 'gate' { id, index (from 0: show index + 1 of total), total, points, combo, multiplier, score }, 'miss' { id, index, reason, penalty },
 *   'finish' { time, rawTime, penaltyTime, score, gates: { hit, missed, total }, medal, wide }, 'lose' { reason, time }, 'enter' / 'exit' { id, tag }, 'combo', 'start', 'restart', 'penalty'
 */
import { createEmitter, createScore } from './gameplay.js';

const EPS = 1e-9;
const r3 = (v) => Math.round(v * 1000) / 1000;
const finite = (s) => s && Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z);

// ---------------------------------------------------------------- shapes: where a movement segment first touches a zone (t in 0..1, or -1)
// sphere
function hitSphere(c, r, p, q) {
  const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, ox = p.x - c[0], oy = p.y - c[1], oz = p.z - c[2];
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  if (cc <= 0) return 0;
  const a = dx * dx + dy * dy + dz * dz; if (a < EPS) return -1;
  const b = 2 * (dx * ox + dy * oy + dz * oz), disc = b * b - 4 * a * cc; if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a); return t >= 0 && t <= 1 ? t : -1;
}
// a box, turned about y: the segment in the box's own frame against a centred box (slabs)
function hitBox(box, p, q) {
  const c = box.center, h = [box.size[0] / 2, box.size[1] / 2, box.size[2] / 2], th = box.rotY || 0, cs = Math.cos(th), sn = Math.sin(th);
  const loc = (v) => { const x = v.x - c[0], z = v.z - c[2]; return [x * cs - z * sn, v.y - c[1], x * sn + z * cs]; };
  const P = loc(p), Q = loc(q); let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = Q[i] - P[i];
    if (Math.abs(d) < EPS) { if (P[i] < -h[i] || P[i] > h[i]) return -1; continue; }
    let a = (-h[i] - P[i]) / d, b = (h[i] - P[i]) / d; if (a > b) { const t = a; a = b; b = t; }
    if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return -1;
  }
  return t0;
}
// a vertical cylinder: the circle's interval of the segment, then the height's
function hitCylinder(cyl, p, q) {
  const c = cyl.center, r = cyl.r, ymin = c[1] - cyl.h / 2, ymax = c[1] + cyl.h / 2;
  const dx = q.x - p.x, dz = q.z - p.z, ox = p.x - c[0], oz = p.z - c[2], dy = q.y - p.y;
  const cc = ox * ox + oz * oz - r * r, a = dx * dx + dz * dz;
  let t0, t1;
  if (a < EPS) { if (cc > 0) return -1; t0 = 0; t1 = 1; }
  else {
    const b = 2 * (dx * ox + dz * oz), disc = b * b - 4 * a * cc; if (disc < 0) return -1;
    const s = Math.sqrt(disc); t0 = (-b - s) / (2 * a); t1 = (-b + s) / (2 * a);
    if (t1 < 0 || t0 > 1) return -1; t0 = Math.max(0, t0); t1 = Math.min(1, t1);
  }
  if (Math.abs(dy) < EPS) return p.y >= ymin && p.y <= ymax ? t0 : -1;
  let ya = (ymin - p.y) / dy, yb = (ymax - p.y) / dy; if (ya > yb) { const t = ya; ya = yb; yb = t; }
  const lo = Math.max(t0, ya), hi = Math.min(t1, yb); return lo <= hi ? lo : -1;
}
function hitShape(shape, p, q) {
  if (shape.sphere) return hitSphere(shape.sphere, shape.sphere[3], p, q);
  if (shape.box) return hitBox(shape.box, p, q);
  if (shape.cylinder) return hitCylinder(shape.cylinder, p, q);
  return -1;
}

// ---------------------------------------------------------------- gates: crossing the segment between two posts
// -> null (no forward crossing in this movement) | { t, inside, reach (m beyond the nearer post), yok }
function crossGate(g, p, q) {
  const dx = q.x - p.x, dz = q.z - p.z;
  if (g.direction === 'forward' && dx * g.forward[0] + dz * g.forward[1] <= 0) return null;
  const ex = g.b[0] - g.a[0], ez = g.b[1] - g.a[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-12) return null;
  const wx = g.a[0] - p.x, wz = g.a[1] - p.z, t = (wx * ez - wz * ex) / den, u = (wx * dz - wz * dx) / den;
  if (!(t > 0 && t <= 1 + EPS)) return null;
  const inside = u >= -EPS && u <= 1 + EPS, len = Math.hypot(ex, ez), reach = inside ? 0 : (u < 0 ? -u : u - 1) * len;
  const y = p.y + t * (q.y - p.y);
  return { t, inside, reach, yok: !g.y || (y >= g.y[0] && y <= g.y[1]) };
}

export function createRules(opts = {}) {
  const o = { penalty: 2, forward: [0, 1], combo: {}, ...opts };
  const score = createScore(o.combo === false ? { tiers: [0], multipliers: [1] } : (o.combo || {}));
  const noCombo = o.combo === false;
  // A required gate or ring holds the combo until the next miss (alpine leg 9, 2026-12-07: gates 5.5 s apart against the 2.5 s window, so the combo never built and the HUD said x1.0
  // to the finish). Pickups and optional gates keep the window. A caller who names `combo.window` gets it for the gates too.
  const holdStages = !(o.combo && typeof o.combo === 'object' && o.combo.window !== undefined);
  const rules = createEmitter({ state: 'ready', rawTime: 0, penaltyTime: 0, paused: false, result: null });
  Object.defineProperty(rules, 'time', { get: () => rules.rawTime + rules.penaltyTime, enumerable: true });

  const stages = [];            // required, in order: { id, kind: 'gate' | 'ring', spec / shape, done, hit, subject, points, ... }
  const loose = [];             // optional gates and volumes: { id, kind, ... }
  let finish = null;            // the finish stage (a gate or a zone)
  let medalSpec = null, ordered = true, finished = false, finishedWide = false;
  const wins = [], loses = [];
  const recs = new Map();       // subject id -> { x, y, z, has }
  const hitCount = () => stages.reduce((n, s) => n + (s.hit ? 1 : 0), 0), missCount = () => stages.reduce((n, s) => n + (s.done && !s.hit ? 1 : 0), 0);
  const firstOpen = () => stages.find((s) => !s.done) || null;

  score.on('break', (combo) => rules.emit('combo-reset', { combo }));

  // ------------------------------------------------------------ declaring
  const gateSpec = (id, g) => {
    if (!g || !g.a || !g.b) throw new Error('rules.gate needs { a: [x, z], b: [x, z] }');
    return { id, kind: 'gate', a: g.a, b: g.b, y: g.y || null, forward: g.forward || o.forward, direction: g.direction || 'forward', subject: g.subject || 'player', points: g.points ?? 100,
      penalty: g.penalty ?? null, missReach: g.missReach ?? 60, required: g.required !== false, done: false, hit: false };
  };
  rules.gate = (id, spec = {}) => { const g = gateSpec(id, spec); (g.required ? stages : loose).push(g); return rules; };
  rules.course = ({ forward, gates = [], finish: fin, ordered: ord = true } = {}) => {
    if (forward) o.forward = forward;
    ordered = ord !== false;
    gates.forEach((g, i) => rules.gate(g.id || 'gate-' + (i + 1), { ...g, forward: g.forward || o.forward }));
    if (fin) {
      finish = fin.a && fin.b ? { ...gateSpec('finish', { ...fin, forward: fin.forward || o.forward }), kind: 'gate', required: false } : { id: 'finish', kind: 'zone', shape: fin, subject: fin.subject || 'player', done: false };
      if (!wins.length) wins.push('finish');
    }
    return rules;
  };
  rules.checkpoints = (shapes, { ordered: ord = true, points = 100, tag = null, prefix = 'cp-', subject = 'player' } = {}) => {
    ordered = ord !== false;
    shapes.forEach((shape, i) => stages.push({ id: prefix + (i + 1), kind: 'ring', shape, subject, points, tag, done: false, hit: false }));
    return rules;
  };
  rules.volume = (id, shape, { subject = 'player', once = false, tag = null, points = 0 } = {}) => { loose.push({ id, kind: 'zone', shape, subject, once, tag, points, inside: false, done: false }); return rules; };
  rules.win = (when) => { wins.push(when); return rules; };
  rules.lose = (when) => { loses.push(when); return rules; };
  rules.medals = (spec) => { medalSpec = spec ? { by: 'time', ...spec } : null; return rules; };

  // ------------------------------------------------------------ the run
  const snapshot = () => rules.toJSON();
  const medalOf = (time, pts) => {
    if (!medalSpec) return null;
    const m = medalSpec, v = m.by === 'score' ? pts : time, better = m.by === 'score' ? (x, k) => x >= k : (x, k) => x <= k;
    for (const k of ['gold', 'silver', 'bronze']) if (m[k] != null && better(v, m[k])) return k;
    return null;
  };
  const payload = (won, reason) => ({ time: r3(rules.time), rawTime: r3(rules.rawTime), penaltyTime: r3(rules.penaltyTime), score: score.score, gates: { hit: hitCount(), missed: missCount(), total: stages.length },
    medal: won ? medalOf(rules.time, score.score) : null, won, ...(won && finishedWide ? { wide: true } : {}), ...(reason ? { reason } : {}) });
  const end = (won, reason) => {
    if (rules.state !== 'running') return;
    rules.state = won ? 'won' : 'lost'; rules.result = payload(won, reason);
    rules.emit(won ? 'finish' : 'lose', rules.result); rules.emit('change');
  };
  rules.start = () => { if (rules.state !== 'ready') return rules; rules.state = 'running'; for (const r of recs.values()) r.has = false; rules.emit('start'); rules.emit('change'); return rules; };
  rules.reset = () => {
    rules.state = 'ready'; rules.rawTime = 0; rules.penaltyTime = 0; rules.paused = false; rules.result = null; finished = false; finishedWide = false;
    for (const s of stages) { s.done = false; s.hit = false; }
    for (const s of loose) { s.done = false; s.hit = false; s.inside = false; }
    if (finish) finish.done = false;
    for (const r of recs.values()) r.has = false;
    score.reset(); rules.emit('change'); return rules;
  };
  rules.restart = () => { rules.reset(); rules.state = 'running'; rules.emit('restart'); return rules; };
  rules.pause = (on = true) => { rules.paused = Boolean(on); return rules; };
  rules.penalize = (seconds, reason = 'penalty') => { if (!(seconds > 0)) return rules; rules.penaltyTime += seconds; rules.emit('penalty', { seconds, reason }); return rules; };
  rules.fail = (reason = 'fail') => { end(false, reason); return rules; };

  const resolveHit = (s, subject) => {
    s.done = true; s.hit = true;
    const got = score.add(s.points || 0, { hit: !noCombo, hold: holdStages ? Infinity : undefined });
    const index = stages.indexOf(s);
    rules.emit('gate', { id: s.id, index, total: stages.length, hit: true, points: got, combo: score.combo, multiplier: score.multiplier, score: score.score, subject });
    if (!noCombo) rules.emit('combo', { combo: score.combo, multiplier: score.multiplier });
  };
  const resolveMiss = (s, reason) => {
    s.done = true; s.hit = false;
    const secs = s.penalty ?? o.penalty;
    rules.penalize(secs, 'miss');
    if (!noCombo) score.break();
    rules.emit('miss', { id: s.id, index: stages.indexOf(s), reason, penalty: secs });
  };

  // one subject's movement p -> q against everything declared
  const judge = (id, p, q) => {
    // the required gates and rings, in the order along the movement
    const cands = [];
    for (const s of stages) {
      if (s.done || s.subject !== id) continue;
      if (s.kind === 'gate') { const c = crossGate(s, p, q); if (c) cands.push({ s, t: c.t, c }); }
      else { const t = hitShape(s.shape, p, q); if (t >= 0) cands.push({ s, t }); }
    }
    cands.sort((x, y) => x.t - y.t);
    for (const { s, c } of cands) {
      if (s.done) continue;
      const open = stages.find((x) => !x.done && x.subject === id);
      if (!ordered) { if (s.kind === 'ring' || (c.inside && c.yok)) resolveHit(s, id); continue; }
      if (s === open) {
        if (s.kind === 'ring') resolveHit(s, id);
        else if (c.inside && c.yok) resolveHit(s, id);
        else if (c.inside) resolveMiss(s, 'height');
        else if (c.reach <= s.missReach) resolveMiss(s, 'outside');
      } else if (s.kind === 'gate' && c.inside && c.yok) {
        const before = stages.filter((x) => !x.done && x.subject === id && stages.indexOf(x) < stages.indexOf(s));
        if (before.every((x) => x.kind === 'gate')) { for (const x of before) resolveMiss(x, 'skipped'); resolveHit(s, id); }
      }
    }
    // the optional gates and the zones
    for (const s of loose) {
      if (s.subject !== id) continue;
      if (s.kind === 'gate') { if (s.done) continue; const c = crossGate(s, p, q); if (c && c.inside && c.yok) { s.done = true; s.hit = true; const got = score.add(s.points || 0, { hit: !noCombo }); rules.emit('gate', { id: s.id, index: -1, total: stages.length, hit: true, points: got, combo: score.combo, multiplier: score.multiplier, score: score.score, subject: id }); } continue; }
      if (s.done && !s.inside) continue;
      const touch = hitShape(s.shape, p, q) >= 0, nowIn = hitShape(s.shape, q, q) >= 0;
      if (!s.inside && touch) {
        s.inside = true; rules.emit('enter', { id: s.id, tag: s.tag, subject: id });
        if (s.points) { const got = score.add(s.points, { hit: !noCombo }); rules.emit('score', { id: s.id, points: got, score: score.score }); }
        if (s.once) s.done = true;
      }
      if (s.inside && !nowIn) { s.inside = false; rules.emit('exit', { id: s.id, tag: s.tag, subject: id }); }
    }
    // the finish
    if (finish && !finish.done && finish.subject === id) {
      // a finish LINE, not a gate to thread: crossed beside its posts (within missReach) it still ends the run, with wide: true (alpine leg 11: a rider who drifted 9 m past
      // a 32 m line rode on to the end of the course and the run said 'running' for ever)
      if (finish.kind === 'gate') { const c = crossGate(finish, p, q); if (c && (c.inside ? c.yok : c.reach <= finish.missReach)) { finish.done = true; finished = true; finishedWide = !c.inside; } }
      else if (hitShape(finish.shape, p, q) >= 0) { finish.done = true; finished = true; }
    }
  };

  const holds = (when) => {
    if (when === 'gates-done') return stages.length > 0 && stages.every((s) => s.done);
    if (when === 'finish') return finished;
    if (when === 'fail') return false;
    if (when && typeof when === 'object' && when.time != null) return rules.time >= when.time;
    if (typeof when === 'function') { try { return Boolean(when(snapshot())); } catch (_) { return false; } }
    return false;
  };

  rules.update = (dt, subjects = {}) => {
    for (const id in subjects) {
      const s = subjects[id]; if (!finite(s)) continue;
      let r = recs.get(id); if (!r) { r = { x: s.x, y: s.y, z: s.z, has: false }; recs.set(id, r); }
      const live = rules.state === 'running' && !rules.paused;
      if (r.has && live) judge(id, r, s);
      r.x = s.x; r.y = s.y; r.z = s.z; r.has = true;
    }
    if (rules.state !== 'running' || rules.paused) return;
    if (dt > 0) { rules.rawTime += dt; score.update(dt); }
    for (const w of wins) if (holds(w)) { end(true); return; }
    for (const l of loses) if (l !== 'fail' && holds(l)) { end(false, typeof l === 'object' && l.time != null ? 'time' : 'rule'); return; }
  };

  rules.stats = () => { const next = firstOpen(); return { gatesHit: hitCount(), gatesMissed: missCount(), gatesTotal: stages.length, next: next ? next.id : null, nextIndex: next ? stages.indexOf(next) : -1,
    score: score.score, combo: score.combo, multiplier: score.multiplier, time: rules.time, state: rules.state }; };
  rules.toJSON = () => { const st = rules.stats(); return { state: rules.state, time: r3(rules.time), rawTime: r3(rules.rawTime), penaltyTime: r3(rules.penaltyTime), score: score.score, combo: score.combo, multiplier: score.multiplier,
    gatesHit: st.gatesHit, gatesMissed: st.gatesMissed, gatesTotal: st.gatesTotal, next: st.next, medal: rules.result ? rules.result.medal : null }; };
  rules.score = score;
  return rules;
}
