/**
 * lens-graphics/ai.js: enemy behaviour for any 2D or 3D game. Pure data in, data out: no three.js, no DOM.
 *
 * Gives a tiny state machine with guarded transitions, a behaviour tree (sequence, selector, parallel, inverter, cooldown, wait, condition, action; running state;
 * blackboard), a utility scorer, perception (sight cone with an occlusion callback, hearing, memory of the last seen place, alert levels), ready brains
 * (patrolChaseAttack, keepDistanceAndShoot, useCover, blockFromFront, fleeWhenHurt) and a wave director (wave tables, spawns out of the player's sight,
 * build-up / peak / relax pacing, an upgrade draft between waves). Positions are plane points { x, y }: in 3D pass { x: p.x, y: p.z }. Angles are atan2(dy, dx).
 *
 *   import { patrolChaseAttack, useCover, createWaveDirector } from 'lens-graphics/ai.js';
 *   import { createNavGrid, createAttackDirector } from 'lens-graphics/nav.js';
 *   const director = createAttackDirector({ maxAttackers: 2 });
 *   const brain = patrolChaseAttack({ patrol: [{ x: 0, y: 0 }, { x: 10, y: 0 }], grid, director });
 *   // every frame: director.update(dt) once, then per enemy (self = { x, y, facing, hp, maxHp }):
 *   const intent = brain.update(dt, self, { target: player, lineOfSight: (a, b) => grid.lineOfSight(a, b) });
 *   // intent: { moveTo {x,y} | null (next corner to walk to), goal, speed 0..1, face {x,y} | null (look here, else face your motion), attack, fire }
 *   hud.text(brain.state);                                     // 'patrol' | 'investigate' | 'chase' | 'wait' | 'attack' | 'search'
 *
 * createFSM({ states: { name: { enter(ctx, fsm, data), update(dt, ctx, fsm) -> next name?, exit(ctx, fsm), to: { other: (ctx, fsm) => bool } } }, initial,
 *   context: {}, any: { name: guard } (checked from every state), onChange(to, from) }) -> { state, prev, time (s in state), context, go(name, data), is(name), update(dt) }
 * Behaviour tree: bt.sequence(...kids) (resumes a running child; re-checks the conditions before it every tick), bt.selector(...kids) (priority: re-tried from the
 *   first each tick, a lower running branch is reset when a higher one takes over), bt.parallel({ success: 'all' | 'one' }, ...kids), bt.inverter(kid),
 *   bt.cooldown(seconds, kid), bt.wait(seconds), bt.condition(fn, name), bt.action(fn, name) (fn(bb, dt, tree) returns RUNNING | SUCCESS | FAILURE or true / false);
 *   createTree(root, blackboard = {}) -> { blackboard, time, active (name of the last action that ran), status, tick(dt), reset() }.
 * pickUtility({ name: (ctx) => score | [considerations multiplied] }, ctx, { current, inertia: 0.1 }) -> { name, score }; curve.<linear inverse quad sqrt range(v, lo, hi)
 *   logistic(x, k: 10, mid: 0.5) step(x, at)> map to 0..1.
 * createPerception({ fov: 2.1 (rad), sightRange: 18, nearSense: 1.5 (noticed from any side), hearRange: 9, memory: 6 (s), lineOfSight(a, b) -> bool, rise: 2.5, fall: 0.2 })
 *   -> { alert 0..1, level ('calm' | 'suspicious' | 'alert'), sees, hears, target, lastSeen {x, y, vx, vy, time} | null, lastHeard {x, y}, timeSinceSeen, knows (remembered),
 *        update(dt, self {x, y, facing}, targets (one or a list; target.noise 0..1 scales how far it is heard, default 0.4)), noise(point, loudness: 1), canSee(self, t), forget() }
 * Brains: brain(opts) -> { state, perception, intent, update(dt, self, world { target, lineOfSight, targets? }) -> intent, release(self) (on death: frees slots and cover) }.
 *   Shared opts: grid (a nav grid: moveTo becomes the next path corner), lineOfSight, perception {...}, director (attack slots, createAttackDirector), random.
 *   patrolChaseAttack({ patrol: [points], patrolSpeed: 0.45, attackRange: 1.4, attackInterval: 0.9, searchTime: 5, pause: 1 })
 *   Standing brains (idle) scan left and right and turn toward what they hear or glimpse.
 *   keepDistanceAndShoot({ min: 6, max: 11, fireRange: 15, fireInterval: 0.8, strafeTime: 2 })        states idle approach retreat strafe search
 *   useCover({ covers: [points behind walls], peekOffset: 1.3, hideTime: 1.4, peekTime: 1.4, fireInterval: 0.3, maxCoverDistance: 16, preferRange: 9 })
 *     states idle toCover hide peek search
 *     (a cover point taken by a brain gets cover.owner = self, so two brains never share one; a cover the target can see is left)
 *   blockFromFront({ protect: ally or point | null, distance: 1.6, bashRange: 1.3, bashInterval: 1.2 })  states idle block bash; inFront(self, point, arc) for hits
 *   fleeWhenHurt(innerBrain, { below: 0.3, recover: 0.7, safeDistance: 14, regen: 0 (hp/s while hiding) })      states flee recover, else the inner brain's
 * createWaveDirector({ waves: [{ enemies: { grunt: 6, archer: 2 }, spawnEvery: 1.2, maxAlive: 8 }], spawnPoints: [points], player (point or () => point),
 *   visible(point) -> bool (the player can see it), minDistance: 8, spawn(type, point, wave), restTime: 4, peakTime: 6, peakAt: 0.85, relaxBelow: 0.3,
 *   endless: true (past the table the last wave repeats, grow: 1.25x per extra wave), draft(wave) -> choices | null, onChoose(choice), random })
 *   -> { state ('build' | 'peak' | 'relax' | 'rest' | 'draft' | 'done'), wave (1-based), intensity 0..1, alive, remaining, choices, update(dt), killed(n = 1),
 *        stress(amount) (the player got hurt), choose(index), start(waveIndex = 0) }
 */

export const RUNNING = 'running', SUCCESS = 'success', FAILURE = 'failure';
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pt = (x, y) => ({ x, y });

// ------------------------------------------------------------------------------------------------------------------------------------------------ FSM
export function createFSM({ states, initial, context = {}, any = {}, onChange } = {}) {
  const anyTo = Object.entries(any), toOf = {};
  for (const k in states) toOf[k] = Object.entries(states[k].to || {});
  const fsm = {
    state: null, prev: null, time: 0, context, data: null,
    go(name, data) {
      if (!states[name]) throw new Error(`fsm: no state "${name}"`);
      if (fsm.state) states[fsm.state].exit?.(context, fsm, name);
      fsm.prev = fsm.state; fsm.state = name; fsm.time = 0; fsm.data = data;
      onChange?.(name, fsm.prev, fsm); states[name].enter?.(context, fsm, data); return fsm;
    },
    is: (n) => fsm.state === n,
    update(dt) {
      fsm.time += dt;
      for (const [to, guard] of anyTo) if (to !== fsm.state && guard(context, fsm)) { fsm.go(to); break; }
      for (const [to, guard] of toOf[fsm.state]) if (guard(context, fsm)) { fsm.go(to); break; }
      const next = states[fsm.state].update?.(dt, context, fsm);
      if (next && next !== fsm.state) fsm.go(next);
      return fsm.state;
    },
  };
  if (initial) fsm.go(initial);
  return fsm;
}

// ------------------------------------------------------------------------------------------------------------------------------------- behaviour tree
const status = (r) => (r === true || r === undefined ? SUCCESS : r === false ? FAILURE : r);
export const bt = {
  sequence(...kids) {
    let i = 0;
    const n = {
      tick(bb, dt, tree) {
        for (let j = 0; j < i; j++) if (kids[j].isCondition && kids[j].tick(bb, dt, tree) === FAILURE) { n.reset(); return FAILURE; }
        while (i < kids.length) {
          const s = kids[i].tick(bb, dt, tree);
          if (s === RUNNING) return RUNNING;
          if (s === FAILURE) { n.reset(); return FAILURE; }
          i++;
        }
        i = 0; return SUCCESS;
      },
      reset() { if (i < kids.length) kids[i].reset(); i = 0; },
    };
    return n;
  },
  selector(...kids) {
    let run = -1;
    const n = {
      tick(bb, dt, tree) {
        for (let j = 0; j < kids.length; j++) {
          const s = kids[j].tick(bb, dt, tree); if (s === FAILURE) continue;
          if (run > j) kids[run].reset();
          run = s === RUNNING ? j : -1; return s;
        }
        run = -1; return FAILURE;
      },
      reset() { if (run >= 0) kids[run].reset(); run = -1; },
    };
    return n;
  },
  parallel({ success = 'all' } = {}, ...kids) {
    const n = {
      tick(bb, dt, tree) {
        let ok = 0;
        for (const k of kids) { const s = k.tick(bb, dt, tree); if (s === FAILURE) { n.reset(); return FAILURE; } if (s === SUCCESS) ok++; }
        if (ok === kids.length || (success === 'one' && ok)) { n.reset(); return SUCCESS; }
        return RUNNING;
      },
      reset() { kids.forEach((k) => k.reset()); },
    };
    return n;
  },
  inverter: (kid) => ({ tick: (bb, dt, tree) => { const s = kid.tick(bb, dt, tree); return s === SUCCESS ? FAILURE : s === FAILURE ? SUCCESS : s; }, reset: () => kid.reset() }),
  cooldown(seconds, kid) {
    let readyAt = -Infinity;
    return { tick(bb, dt, tree) { if (tree.time < readyAt) return FAILURE; const s = kid.tick(bb, dt, tree); if (s === SUCCESS) readyAt = tree.time + seconds; return s; }, reset: () => kid.reset() };
  },
  wait(seconds) { let t = 0; return { tick(bb, dt) { t += dt; if (t < seconds) return RUNNING; t = 0; return SUCCESS; }, reset() { t = 0; } }; },
  condition: (fn, name = 'condition') => ({ name, isCondition: true, tick: (bb, dt, tree) => (fn(bb, dt, tree) ? SUCCESS : FAILURE), reset() {} }),
  action: (fn, name = 'action') => ({ name, tick(bb, dt, tree) { const s = status(fn(bb, dt, tree)); if (s !== FAILURE) tree.active = name; return s; }, reset() {} }),
};
export function createTree(root, blackboard = {}) {
  const tree = {
    blackboard, time: 0, active: null, status: null,
    tick(dt) { tree.time += dt; tree.status = root.tick(blackboard, dt, tree); return tree.status; },
    reset() { root.reset(); tree.active = null; },
  };
  return tree;
}

// ------------------------------------------------------------------------------------------------------------------------------------------- utility
export const curve = {
  linear: clamp01, inverse: (x) => 1 - clamp01(x), quad: (x) => clamp01(x) ** 2, sqrt: (x) => Math.sqrt(clamp01(x)),
  range: (v, lo, hi) => clamp01((v - lo) / (hi - lo)), logistic: (x, k = 10, mid = 0.5) => 1 / (1 + Math.exp(-k * (x - mid))), step: (x, at = 0.5) => (x >= at ? 1 : 0),
};
export function pickUtility(options, ctx, { current = null, inertia = 0.1 } = {}) {
  let name = null, score = -Infinity;
  for (const k in options) {
    const f = options[k]; let s = 1;
    if (Array.isArray(f)) for (const c of f) s *= c(ctx); else s = f(ctx);
    if (k === current) s += inertia;
    if (s > score) { score = s; name = k; }
  }
  return { name, score };
}

// ---------------------------------------------------------------------------------------------------------------------------------------- perception
export function createPerception(opts = {}) {
  const o = { fov: 2.1, sightRange: 18, nearSense: 1.5, hearRange: 9, memory: 6, lineOfSight: null, rise: 2.5, fall: 0.2, ...opts };
  const noises = [];
  const p = {
    alert: 0, level: 'calm', sees: false, hears: false, target: null, lastSeen: null, lastHeard: null, timeSinceSeen: Infinity, knows: false,
    canSee(self, t) {
      const d = dist(self, t); if (d > o.sightRange) return false;
      if (d > o.nearSense) { let a = Math.atan2(t.y - self.y, t.x - self.x) - (self.facing || 0); a = Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(a) > o.fov / 2) return false; }
      return !o.lineOfSight || o.lineOfSight(self, t);
    },
    noise(point, loudness = 1) { noises.push({ x: point.x, y: point.y, loudness }); },
    update(dt, self, targets) {
      const list = !targets ? [] : Array.isArray(targets) ? targets : [targets];
      p.sees = p.hears = false; let best = null, bestD = Infinity;
      for (const t of list) { if (t.dead) continue; const d = dist(self, t); if (d < bestD && p.canSee(self, t)) { best = t; bestD = d; } }
      if (best) {
        p.sees = true; p.target = best; p.timeSinceSeen = 0;
        p.lastSeen = { x: best.x, y: best.y, vx: best.vx || 0, vy: best.vy || 0, time: 0 };
        p.alert = bestD <= o.nearSense ? 1 : Math.min(1, p.alert + o.rise * dt * (1.6 - bestD / o.sightRange));
      } else {
        p.timeSinceSeen += dt; if (p.lastSeen) p.lastSeen.time = p.timeSinceSeen;
        for (const t of list) if (!t.dead && dist(self, t) <= o.hearRange * (t.noise ?? 0.4)) { p.hears = true; p.lastHeard = { x: t.x, y: t.y }; p.target = t; }
        for (const n of noises) if (dist(self, n) <= o.hearRange * n.loudness) { p.hears = true; p.lastHeard = { x: n.x, y: n.y }; }
        if (p.hears) p.alert = Math.max(p.alert, 0.55);
        else if (p.timeSinceSeen > o.memory) p.alert = Math.max(0, p.alert - o.fall * dt);
      }
      noises.length = 0;
      p.knows = p.sees || p.timeSinceSeen <= o.memory;
      p.level = p.alert >= 1 || (p.level === 'alert' && p.alert > 0.4) ? 'alert' : p.alert > 0.25 ? 'suspicious' : 'calm';
      return p;
    },
    forget() { Object.assign(p, { alert: 0, level: 'calm', sees: false, hears: false, target: null, lastSeen: null, lastHeard: null, timeSinceSeen: Infinity, knows: false }); },
  };
  return p;
}

/** True when `point` lies within `arc` radians of where self faces (a shield bearer blocks those hits). */
export function inFront(self, point, arc = 1.8) { let a = Math.atan2(point.y - self.y, point.x - self.x) - (self.facing || 0); a = Math.atan2(Math.sin(a), Math.cos(a)); return Math.abs(a) <= arc / 2; }

// ------------------------------------------------------------------------------------------------------------------------------------------- brains
function makeBrain(states, initial, o, extra = {}) {
  const random = o.random || Math.random;
  const intent = { moveTo: null, goal: null, speed: 1, face: null, attack: false, fire: false };
  const ctx = { o, intent, random, self: null, world: null, dt: 0, mem: {} };
  const los = (a, b) => { const f = ctx.world?.lineOfSight || o.lineOfSight; return f ? f(a, b) : true; };
  ctx.los = los;
  ctx.per = createPerception({ lineOfSight: los, ...o.perception });
  // walking: with a grid the goal becomes the next corner of a path (refreshed when the goal moves or every 1.5 s)
  let path = null, pgx = NaN, pgy = NaN, age = 0, idx = 1;
  ctx.go = (goal, speed = 1) => {
    intent.goal = goal; intent.speed = speed;
    if (!goal || !o.grid) { intent.moveTo = goal; return; }
    age += ctx.dt;
    if (!path || age > 1.5 || (age > 0.25 && Math.hypot(goal.x - pgx, goal.y - pgy) > 0.8)) { path = o.grid.findPath(ctx.self, goal, { partial: true }); pgx = goal.x; pgy = goal.y; age = 0; idx = 1; }
    if (!path || path.length < 2) { intent.moveTo = goal; return; }
    while (idx < path.length - 1 && dist(ctx.self, path[idx]) < o.grid.cellSize * 0.6) idx++;
    intent.moveTo = path[idx];
  };
  ctx.target = () => ctx.world.target;
  ctx.release = (self) => { o.director?.leave(self); extra.release?.(self); };
  const fsm = createFSM({ states, initial, context: ctx });
  return {
    fsm, perception: ctx.per, intent, ctx,
    get state() { return fsm.state; },
    update(dt, self, world) {
      ctx.self = self; ctx.world = world; ctx.dt = dt;
      intent.attack = intent.fire = false; intent.face = null;
      ctx.per.update(dt, self, world.targets ?? world.target);
      fsm.update(dt); return intent;
    },
    release: (self) => ctx.release(self ?? ctx.self),
  };
}
const around = (c, r, random) => { const a = random() * Math.PI * 2, d = r * (0.4 + 0.6 * random()); return pt(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d); };
const lead = (t, s) => pt(t.x + (t.vx || 0) * s, t.y + (t.vy || 0) * s);
const lost = (c) => !c.per.sees && c.per.timeSinceSeen > 0.6;
// standing still: turn toward anything heard or glimpsed, else scan slowly left and right around the first facing
const idleLook = (c, fsm) => {
  const p = c.per.level !== 'calm' && (c.per.lastSeen || c.per.lastHeard); if (p) { c.intent.face = p; return; }
  c.mem.base ??= c.self.facing || 0; const a = c.mem.base + Math.sin(fsm.time * 0.6) * 1.2; c.intent.face = pt(c.self.x + Math.cos(a), c.self.y + Math.sin(a));
};

export function patrolChaseAttack(opts = {}) {
  const o = { patrol: [], patrolSpeed: 0.45, attackRange: 1.4, attackInterval: 0.9, searchTime: 5, pause: 1, ...opts };
  const D = o.director;
  const role = (c) => (D ? D.role(c.self) : 'attack');
  return makeBrain({
    patrol: {
      enter: (c) => { D?.leave(c.self); c.mem.wait = 0; c.mem.i ??= 0; },
      update(dt, c, fsm) {
        if (!o.patrol.length) { c.go(null); idleLook(c, fsm); return; }
        const p = o.patrol[c.mem.i % o.patrol.length];
        if (dist(c.self, p) < 0.6) { c.go(null); if ((c.mem.wait += dt) > o.pause) { c.mem.i++; c.mem.wait = 0; } } else c.go(p, o.patrolSpeed);
      },
      to: { chase: (c) => c.per.level === 'alert', investigate: (c) => c.per.level === 'suspicious' },
    },
    investigate: {
      update(dt, c) { const p = c.per.lastSeen || c.per.lastHeard; if (!p) return 'patrol'; c.intent.face = p; c.go(dist(c.self, p) > 1 ? p : null, o.patrolSpeed); },
      to: { chase: (c) => c.per.level === 'alert', patrol: (c) => c.per.level === 'calm' },
    },
    chase: {
      enter: (c) => D?.join(c.self, c.target()),
      update(dt, c) { const t = c.target(); c.intent.face = t; c.go(lead(t, Math.min(0.8, dist(c.self, t) / 6)), 1); },
      to: { search: lost, wait: (c) => role(c) === 'wait', attack: (c) => role(c) === 'attack' && c.per.sees && dist(c.self, c.target()) <= o.attackRange },
    },
    wait: {
      update(dt, c) { const t = c.target(); c.intent.face = t; c.go(D.spot(c.self, c.mem.spot ??= pt(0, 0)), 0.6); },
      to: { chase: (c) => role(c) === 'attack', search: (c) => !c.per.knows },
    },
    attack: {
      enter: (c) => { c.mem.hit = o.attackInterval * 0.5; },
      update(dt, c) {
        const t = c.target(); c.intent.face = t; c.go(dist(c.self, t) > o.attackRange * 0.7 ? t : null, 0.5);
        if ((c.mem.hit += dt) >= o.attackInterval) { c.mem.hit = 0; c.intent.attack = true; }
      },
      to: { wait: (c) => role(c) === 'wait', chase: (c) => dist(c.self, c.target()) > o.attackRange * 1.3, search: lost },
    },
    search: {
      enter: (c) => { c.mem.spot2 = c.per.lastSeen ? lead(c.per.lastSeen, 1) : pt(c.self.x, c.self.y); c.mem.reached = false; },
      update(dt, c, fsm) {
        if (dist(c.self, c.mem.spot2) < 0.8) c.mem.spot2 = around(c.per.lastSeen || c.self, 4, c.random);
        c.go(c.mem.spot2, 0.6); if (fsm.time > o.searchTime) return 'patrol';
      },
      to: { chase: (c) => c.per.sees },
    },
  }, 'patrol', o);
}

export function keepDistanceAndShoot(opts = {}) {
  const o = { min: 6, max: 11, fireRange: 15, fireInterval: 0.8, strafeTime: 2, ...opts };
  const shoot = (c, dt) => { const t = c.target(); c.intent.face = t; c.mem.cd = (c.mem.cd ?? 0) - dt; if (c.per.sees && dist(c.self, t) <= o.fireRange && c.mem.cd <= 0) { c.intent.fire = true; c.mem.cd = o.fireInterval; } };
  const band = (c) => { const d = dist(c.self, c.target()); return !c.per.sees || d > o.max ? 'approach' : d < o.min ? 'retreat' : 'strafe'; };
  const engaged = { to: { search: lost } };
  return makeBrain({
    idle: { update: (dt, c, fsm) => { c.go(null); idleLook(c, fsm); }, to: { approach: (c) => c.per.level === 'alert' } },
    approach: { ...engaged, update(dt, c) { shoot(c, dt); c.go(c.target(), 1); const b = band(c); if (b !== 'approach') return b; } },
    retreat: {
      ...engaged,
      update(dt, c) {
        shoot(c, dt); const t = c.target(), d = dist(c.self, t) || 1;
        c.go(pt(c.self.x + (c.self.x - t.x) / d * 3, c.self.y + (c.self.y - t.y) / d * 3), 1); const b = band(c); if (b !== 'retreat') return b;
      },
    },
    strafe: {
      ...engaged,
      enter: (c) => { c.mem.side = c.random() < 0.5 ? -1 : 1; c.mem.flip = o.strafeTime * (0.6 + c.random() * 0.8); },
      update(dt, c) {
        shoot(c, dt); const t = c.target(), d = dist(c.self, t) || 1;
        if ((c.mem.flip -= dt) < 0) { c.mem.side *= -1; c.mem.flip = o.strafeTime * (0.6 + c.random() * 0.8); }
        c.go(pt(c.self.x - (t.y - c.self.y) / d * 2 * c.mem.side, c.self.y + (t.x - c.self.x) / d * 2 * c.mem.side), 0.55);
        const b = band(c); if (b !== 'strafe') return b;
      },
    },
    search: { update(dt, c, fsm) { const p = c.per.lastSeen; c.go(p && dist(c.self, p) > 1 ? p : null, 0.7); if (fsm.time > 5) return 'idle'; }, to: { approach: (c) => c.per.sees } },
  }, 'idle', o);
}

export function useCover(opts = {}) {
  const o = { covers: [], peekOffset: 1.3, hideTime: 1.4, peekTime: 1.4, fireInterval: 0.3, maxCoverDistance: 16, preferRange: 9, ...opts };
  const release = (self) => { for (const c of o.covers) if (c.owner === self) c.owner = null; };
  const hidden = (c, p) => !c.los(c.target(), p);
  const pick = (c) => {
    release(c.self); let best = null, bs = Infinity; const t = c.target();
    for (const p of o.covers) {
      if (p.owner && p.owner !== c.self) continue;
      const ds = dist(c.self, p), dt = dist(t, p); if (ds > o.maxCoverDistance || dt < 3 || !hidden(c, p)) continue;
      const s = ds + 0.4 * Math.abs(dt - o.preferRange); if (s < bs) { bs = s; best = p; }
    }
    if (best) best.owner = c.self; c.mem.cover = best; return best;
  };
  const peekSpot = (c) => { // the nearest point beside the cover that sees the target
    const p = c.mem.cover, t = c.target(), base = Math.atan2(t.y - p.y, t.x - p.x); let best = null;
    for (let k = 0; k < 12 && !best; k++) for (const s of [1, -1]) {
      const a = base + s * (0.6 + k * 0.25), q = pt(p.x + Math.cos(a) * o.peekOffset * (1 + (k >> 2) * 0.5), p.y + Math.sin(a) * o.peekOffset * (1 + (k >> 2) * 0.5));
      const back = pt(q.x + (p.x - q.x) * 0.25, q.y + (p.y - q.y) * 0.25); // must still see from a step back toward the cover: no razor-edge peeks
      if ((!o.grid || !o.grid.isBlocked(q)) && c.los(q, t) && c.los(back, t)) { best = q; break; }
    }
    return best;
  };
  const shoot = (c, dt) => { c.mem.cd = (c.mem.cd ?? 0) - dt; if (c.per.sees && c.mem.cd <= 0) { c.intent.fire = true; c.mem.cd = o.fireInterval; } };
  const compromised = (c) => !c.mem.cover || !hidden(c, c.mem.cover);
  const exposedShoot = (c, dt) => { const t = c.target(); c.intent.face = t; shoot(c, dt); c.go(dist(c.self, t) > o.preferRange ? t : null, 0.8); };
  return makeBrain({
    idle: { enter: (c) => release(c.self), update: (dt, c, fsm) => { c.go(null); idleLook(c, fsm); }, to: { toCover: (c) => c.per.level === 'alert' } },
    toCover: {
      enter: (c) => pick(c),
      update(dt, c, fsm) {
        const cv = c.mem.cover; c.intent.face = c.target();
        if (!cv || (compromised(c) && fsm.time > 0.4)) { if (!pick(c)) { exposedShoot(c, dt); return; } }
        c.go(c.mem.cover, 1); if (dist(c.self, c.mem.cover) < 0.45) return 'hide';
      },
      to: { search: (c) => !c.per.knows },
    },
    hide: {
      enter: (c) => { c.mem.hold = o.hideTime * (0.6 + c.random() * 0.8); },
      update(dt, c, fsm) { c.intent.face = c.target(); c.go(dist(c.self, c.mem.cover) > 0.3 ? c.mem.cover : null, 0.6); if (compromised(c)) return 'toCover'; if (fsm.time > c.mem.hold) return 'peek'; },
      to: { search: (c) => !c.per.knows },
    },
    peek: {
      enter: (c) => { c.mem.peek = peekSpot(c); c.mem.hold = o.peekTime * (0.7 + c.random() * 0.6); },
      update(dt, c, fsm) {
        c.intent.face = c.target(); if (!c.mem.peek) return 'toCover';
        c.go(dist(c.self, c.mem.peek) > 0.1 ? c.mem.peek : null, 0.8);
        if (dist(c.self, c.mem.peek) < 0.6) shoot(c, dt);
        if (fsm.time > c.mem.hold + 0.6) return compromised(c) ? 'toCover' : 'hide';
      },
      to: { search: (c) => !c.per.knows },
    },
    search: {
      enter: (c) => release(c.self),
      update(dt, c, fsm) { const p = c.per.lastSeen; c.go(p && dist(c.self, p) > 1 ? p : null, 0.6); if (fsm.time > 6) return 'idle'; },
      to: { toCover: (c) => c.per.sees },
    },
  }, 'idle', o, { release });
}

export function blockFromFront(opts = {}) {
  const o = { protect: null, distance: 1.6, bashRange: 1.3, bashInterval: 1.2, ...opts };
  return makeBrain({
    idle: { update: (dt, c, fsm) => { c.go(null); idleLook(c, fsm); }, to: { block: (c) => c.per.level === 'alert' } },
    block: {
      update(dt, c) {
        const t = c.target(); c.intent.face = t; const p = o.protect;
        if (p) { const d = dist(p, t) || 1; c.go(pt(p.x + (t.x - p.x) / d * Math.min(o.distance, d * 0.6), p.y + (t.y - p.y) / d * Math.min(o.distance, d * 0.6)), 0.8); }
        else { const d = dist(c.self, t) || 1; c.go(d > o.bashRange * 0.9 ? t : null, 0.55); }
        c.mem.cd = (c.mem.cd ?? 0) - dt;
        if (dist(c.self, t) <= o.bashRange && c.mem.cd <= 0) return 'bash';
      },
      to: { idle: (c) => !c.per.knows && c.per.level === 'calm' },
    },
    bash: { enter: (c) => { c.intent.attack = true; }, update(dt, c, fsm) { c.intent.face = c.target(); c.go(null); if (fsm.time > 0.4) { c.mem.cd = o.bashInterval; return 'block'; } } },
  }, 'idle', o);
}

export function fleeWhenHurt(inner, opts = {}) {
  const o = { below: 0.3, recover: 0.7, safeDistance: 14, regen: 0, grid: null, ...opts };
  const intent = { moveTo: null, goal: null, speed: 1, face: null, attack: false, fire: false };
  let mode = null, timer = 0;
  const w = {
    inner, perception: inner.perception, intent,
    get state() { return mode || inner.state; },
    release: (self) => inner.release(self),
    update(dt, self, world) {
      const hp = (self.hp ?? 1) / (self.maxHp ?? 1), t = world.target;
      if (!mode && hp < o.below) { mode = 'flee'; timer = 0; inner.release(self); }
      if (mode && hp >= o.recover) mode = null;
      if (!mode) return inner.update(dt, self, world);
      inner.perception.update(dt, self, world.targets ?? t); // keep seeing, but hold no attack slot or cover while running
      timer += dt; const d = t ? dist(self, t) : Infinity;
      if (mode === 'flee' && d > o.safeDistance && timer > 2) mode = 'recover';
      if (mode === 'recover' && d < o.safeDistance * 0.6) mode = 'flee';
      if (mode === 'recover') self.hp = Math.min(self.maxHp ?? 1, (self.hp ?? 0) + o.regen * dt);
      Object.assign(intent, { attack: false, fire: false, face: null, speed: 1 });
      if (mode === 'recover' || !t) { intent.moveTo = intent.goal = null; return intent; }
      // run to the open point, a few metres out, that is farthest from the threat
      const g = o.grid || inner.ctx?.o.grid; let best = null, bd = -1;
      for (let k = 0; k < 8; k++) {
        const a = Math.atan2(self.y - t.y, self.x - t.x) + (k - 3.5) * 0.45, q = pt(self.x + Math.cos(a) * 4, self.y + Math.sin(a) * 4);
        if (g && (g.isBlocked(q) || !g.lineOfSight(self, q))) continue; const dq = dist(q, t); if (dq > bd) { bd = dq; best = q; }
      }
      intent.moveTo = intent.goal = best || pt(self.x + (self.x - t.x), self.y + (self.y - t.y));
      return intent;
    },
  };
  return w;
}

// -------------------------------------------------------------------------------------------------------------------------------------- wave director
export function createWaveDirector(opts = {}) {
  const o = { waves: [{ enemies: { grunt: 6 } }], spawnPoints: [], player: null, visible: null, minDistance: 8, spawn: () => {}, restTime: 4, peakTime: 6,
    peakAt: 0.85, relaxBelow: 0.3, endless: true, grow: 1.25, draft: null, onChoose: null, random: Math.random, ...opts };
  const R = o.random; let queue = [], stressV = 0, timer = 0, spawnT = 0, total = 0, def = null;
  const player = () => (typeof o.player === 'function' ? o.player() : o.player);
  const waveDef = (i) => {
    const n = o.waves.length; if (i < n) return o.waves[i]; if (!o.endless) return null;
    const last = o.waves[n - 1], k = o.grow ** (i - n + 1), e = {};
    for (const [t, c] of Object.entries(last.enemies)) e[t] = Math.round(c * k);
    return { ...last, enemies: e, maxAlive: Math.round((last.maxAlive ?? 8) * Math.sqrt(k)) };
  };
  const pickPoint = () => {
    const pl = player(), pts = o.spawnPoints; if (!pts.length) return pl ? pt(pl.x, pl.y) : pt(0, 0);
    if (!pl) return pts[Math.floor(R() * pts.length)];
    const far = pts.filter((p) => dist(p, pl) >= o.minDistance), hid = far.filter((p) => !o.visible || !o.visible(p));
    const c = (hid.length ? hid : far.length ? far : pts).slice().sort((a, b) => dist(a, pl) - dist(b, pl));
    return hid.length || far.length ? c[Math.floor(R() * Math.ceil(c.length / 2))] : c[c.length - 1]; // nearest hidden half keeps the pressure; none hidden: farthest
  };
  const d = {
    state: 'rest', wave: 0, intensity: 0, alive: 0, choices: null,
    get remaining() { return queue.length; },
    start(i = d.wave) {
      def = waveDef(i); if (!def) { d.state = 'done'; return d; }
      d.wave = i + 1; queue = [];
      for (const [t, c] of Object.entries(def.enemies)) for (let k = 0; k < c; k++) queue.push(t);
      for (let k = queue.length - 1; k > 0; k--) { const j = Math.floor(R() * (k + 1)); [queue[k], queue[j]] = [queue[j], queue[k]]; }
      total = queue.length; d.state = 'build'; timer = 0; spawnT = 0.5; return d;
    },
    killed(n = 1) { d.alive = Math.max(0, d.alive - n); },
    stress(a) { stressV = Math.min(1, stressV + a); },
    choose(i) { if (d.state !== 'draft') return; const c = d.choices?.[i]; d.choices = null; o.onChoose?.(c); d.start(d.wave); },
    update(dt) {
      stressV = Math.max(0, stressV - 0.12 * dt); timer += dt;
      const maxAlive = def?.maxAlive ?? 8;
      d.intensity += (clamp01((d.alive / maxAlive) * 0.7 + stressV) - d.intensity) * (1 - Math.exp(-2 * dt));
      const spawnOne = (every) => {
        if ((spawnT -= dt) > 0 || !queue.length || d.alive >= maxAlive) return;
        spawnT = every; const type = queue.pop(); d.alive++; o.spawn(type, pickPoint(), d.wave);
      };
      const every = def?.spawnEvery ?? 1.2;
      switch (d.state) {
        case 'rest': if (timer > (d.wave ? o.restTime : 0.5)) {
          const ch = d.wave && o.draft ? o.draft(d.wave) : null;
          if (ch && ch.length) { d.choices = ch; d.state = 'draft'; } else d.start(d.wave);
        } break;
        case 'build': spawnOne(every * (1.6 - (1 - queue.length / Math.max(1, total)))); if (d.intensity >= o.peakAt || !queue.length) { d.state = 'peak'; timer = 0; } break;
        case 'peak': spawnOne(every * 0.5); if (timer > o.peakTime || (!queue.length && d.alive === 0)) { d.state = 'relax'; timer = 0; } break;
        case 'relax':
          if (!queue.length && d.alive === 0) { d.state = 'rest'; timer = 0; }
          else if (queue.length && d.intensity < o.relaxBelow && timer > 2) { d.state = 'build'; timer = 0; }
          break;
      }
      return d;
    },
  };
  return d;
}
