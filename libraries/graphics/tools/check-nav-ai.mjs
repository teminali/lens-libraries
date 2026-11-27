// No-browser check of nav.js and ai.js (pure logic, no three.js):   node tools/check-nav-ai.mjs
// A* vs a brute Dijkstra on known and random weighted grids, wouldBlock vs a brute flood, every reachable cell's flow route ends at the goal,
// incremental field repair equals a fresh build, the attack director never exceeds N, brains and the wave director behave; timings for 300 agents.
const root = new URL('../', import.meta.url);
const { createNavGrid, createAgents, createAttackDirector } = await import(new URL('src/nav.js', root));
const { createFSM, bt, createTree, RUNNING, SUCCESS, createPerception, patrolChaseAttack, useCover, fleeWhenHurt, createWaveDirector, pickUtility } = await import(new URL('src/ai.js', root));

let fails = 0; const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const S2 = Math.SQRT2, DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
// brute reference: O(N^2) Dijkstra with the same move rule (diagonals may not cut a blocked corner, edge cost = length * mean cell cost)
function brute(grid, s, goals) {
  const { width: W, height: H, cost } = grid, N = W * H, d = new Float64Array(N).fill(Infinity), done = new Uint8Array(N);
  for (const g of [].concat(goals)) if (cost[g]) d[g] = 0;
  if (s !== undefined && !cost[s]) return d;
  for (;;) {
    let c = -1; for (let i = 0; i < N; i++) if (!done[i] && d[i] < Infinity && (c < 0 || d[i] < d[c])) c = i;
    if (c < 0) return d; done[c] = 1; const cx = c % W, cy = (c / W) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k], ny = cy + DY[k]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (!cost[n]) continue;
      if (k >= 4 && (!cost[cy * W + nx] || !cost[ny * W + cx])) continue;
      const nd = d[c] + (k < 4 ? 1 : S2) * (cost[c] + cost[n]) / 2; if (nd < d[n]) d[n] = nd;
    }
  }
}
const pathCost = (grid, pts) => { let s = 0; for (let i = 1; i < pts.length; i++) { const a = grid.cellAt(pts[i - 1]), b = grid.cellAt(pts[i]); s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) * (grid.cost[a] + grid.cost[b]) / 2; } return s; };
const len = (pts) => pts.reduce((s, p, i) => s + (i ? Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

// ---- A* -------------------------------------------------------------------------------------------------------------------------------------------
{
  const open = createNavGrid({ width: 10, height: 10 });
  const p = open.findPath({ x: 0.5, y: 0.5 }, { x: 9.5, y: 9.5 }, { smooth: false });
  ok(Math.abs(len(p) - 9 * S2) < 1e-9, `open 10x10 corner to corner: ${len(p).toFixed(4)} = 9*sqrt2 ${(9 * S2).toFixed(4)}`);
  // a wall at x = 5 from y = 0..8, the only gap at y = 9
  const wall = createNavGrid({ width: 10, height: 10, walkable: (x, y, cx, cy) => !(cx === 5 && cy < 9) });
  const raw = wall.findPath({ x: 0.5, y: 0.5 }, { x: 9.5, y: 0.5 }, { smooth: false }), ref = brute(wall, undefined, wall.cellAt({ x: 9.5, y: 0.5 }))[0];
  const expect = 2 * (4 + 8 * S2) - 2 * (S2 - 1) * 4 + 0; // computed below from the reference instead of trusting this hand sum
  ok(Math.abs(pathCost(wall, raw) - ref) < 1e-9, `wall with one gap: A* ${pathCost(wall, raw).toFixed(4)} = brute Dijkstra ${ref.toFixed(4)} (${raw.length} cells)`);
  ok(raw.every((q) => q.y < 10) && raw.some((q) => Math.floor(q.y) === 9), 'it goes through the gap row');
  const sm = wall.findPath({ x: 0.5, y: 0.5 }, { x: 9.5, y: 0.5 });
  ok(sm.length < raw.length && len(sm) <= len(raw) + 1e-9 && sm.every((q, i) => !i || wall.lineOfSight(sm[i - 1], q)), `smoothed: ${raw.length} -> ${sm.length} points, length ${len(raw).toFixed(2)} -> ${len(sm).toFixed(2)}, every leg in sight`);
  void expect;
  const sealed = createNavGrid({ width: 10, height: 10, walkable: (x, y, cx) => cx !== 5 });
  ok(sealed.findPath({ x: 0.5, y: 0.5 }, { x: 9.5, y: 0.5 }) === null, 'sealed wall: null');
  const part = sealed.findPath({ x: 0.5, y: 0.5 }, { x: 9.5, y: 0.5 }, { partial: true });
  ok(part && Math.floor(part[part.length - 1].x) === 4, `partial: ends beside the wall at x ${part && part[part.length - 1].x.toFixed(1)}`);
  // random weighted grids against the brute reference
  let bad = 0, tried = 0, worst = 0;
  for (let t = 0; t < 150; t++) {
    const W = 6 + Math.floor(rnd() * 14), H = 6 + Math.floor(rnd() * 14);
    const g = createNavGrid({ width: W, height: H, walkable: () => (rnd() < 0.28 ? false : rnd() < 0.2 ? 1 + rnd() * 4 : true) });
    const s = { x: rnd() * W, y: rnd() * H }, e = { x: rnd() * W, y: rnd() * H }, si = g.cellAt(s), ei = g.cellAt(e);
    if (!g.cost[si] || !g.cost[ei]) continue; tried++;
    const ref = brute(g, undefined, ei)[si], p2 = g.findPath(g.center(si), g.center(ei), { smooth: false });
    if (ref === Infinity) { if (p2 !== null) bad++; continue; }
    const c = p2 ? pathCost(g, p2) : Infinity; worst = Math.max(worst, Math.abs(c - ref)); if (Math.abs(c - ref) > 1e-6) bad++;
  }
  ok(bad === 0, `A* optimal on ${tried} random weighted grids (28% walls, 20% slow cells): ${bad} wrong, worst gap ${worst.toExponential(1)}`);
  // heightfield + colliders
  const hf = createNavGrid({ width: 20, height: 20, heightAt: (x) => (x > 10 && x < 12 ? (x - 10) * 3 : 0), maxSlope: 1 });
  ok(hf.isBlocked({ x: 10.5, y: 5 }) && !hf.isBlocked({ x: 5, y: 5 }), 'heightfield: a slope of 3 is blocked, flat ground is open');
  const col = createNavGrid({ width: 20, height: 20, colliders: [{ x: 10, y: 10, r: 2 }, { minX: 2, minY: 2, maxX: 4, maxY: 3 }], agentRadius: 0.3 });
  ok(col.isBlocked({ x: 10, y: 10 }) && col.isBlocked({ x: 3, y: 2.5 }) && !col.isBlocked({ x: 15, y: 15 }), 'colliders: circle and box cells blocked');
}

// ---- wouldBlock ----------------------------------------------------------------------------------------------------------------------------------
{
  // two rooms joined by one door at (5, 2)
  const g = createNavGrid({ width: 11, height: 5, walkable: (x, y, cx, cy) => cx !== 5 || cy === 2 });
  const f = g.flowField([{ x: 10.5, y: 2.5 }]), spawn = { x: 0.5, y: 2.5 };
  ok(f.wouldBlock({ x: 5.5, y: 2.5 }, [spawn]) === true, 'the door cell would seal the route: refused');
  ok(f.wouldBlock({ x: 2.5, y: 0.5 }, [spawn]) === false, 'an open floor cell would not');
  ok(f.wouldBlock({ x: 0.5, y: 2.5 }, [spawn]) === true, 'building on the spawn itself: refused');
  ok(f.wouldBlock([{ x: 7.5, y: 0.5 }, { x: 7.5, y: 1.5 }, { x: 7.5, y: 2.5 }, { x: 7.5, y: 3.5 }, { x: 7.5, y: 4.5 }], [spawn]) === true, 'a five-cell wall across the room: refused');
  // random grids: wouldBlock(cell) against brute force (block, flood from the goal, is every previously reachable cell still reached?)
  let bad = 0, n = 0, yes = 0;
  for (let t = 0; t < 60; t++) {
    const W = 8 + Math.floor(rnd() * 10), H = 8 + Math.floor(rnd() * 10);
    const r = createNavGrid({ width: W, height: H, walkable: () => rnd() > 0.33 });
    const goal = r.nearestWalkable({ x: W / 2, y: H / 2 }), fld = r.flowField(goal);
    for (let k = 0; k < 15; k++) {
      const c = Math.floor(rnd() * W * H); if (!r.cost[c] || c === goal) continue;
      const before = brute(r, undefined, goal); r.cost[c] = 0; const after = brute(r, undefined, goal); r.cost[c] = 1;
      let cut = false; for (let i = 0; i < W * H; i++) if (i !== c && before[i] < Infinity && after[i] === Infinity) cut = true;
      const got = fld.wouldBlock(c); n++; if (got) yes++; if (got !== cut) bad++;
    }
  }
  ok(bad === 0, `wouldBlock matches a brute flood on ${n} random cells (${yes} would seal): ${bad} wrong`);
}

// ---- flow fields ---------------------------------------------------------------------------------------------------------------------------------
{
  let unreached = 0, cells = 0, walkFail = 0, worstDiff = 0, trials = 0, distBad = 0;
  for (let t = 0; t < 25; t++) {
    const W = 20 + Math.floor(rnd() * 25), H = 15 + Math.floor(rnd() * 20);
    const g = createNavGrid({ width: W, height: H, walkable: () => (rnd() < 0.25 ? false : rnd() < 0.15 ? 3 : true) });
    const goals = [g.nearestWalkable({ x: 1, y: 1 }), g.nearestWalkable({ x: W - 1, y: H - 1 })];
    const f = g.flowField(goals), ref = brute(g, undefined, goals);
    for (let i = 0; i < W * H; i++) {
      if (ref[i] === Infinity) { if (f.dist[i] !== Infinity) distBad++; continue; }
      if (Math.abs(ref[i] - f.dist[i]) > 1e-6) distBad++;
      cells++; let c = i, steps = 0; while (f.next[c] >= 0 && steps++ < W * H) c = f.next[c]; if (!goals.includes(c)) unreached++;
      // and by walking the blended dirAt from the cell centre in 0.2-cell steps
      const p = g.center(i); let k = 0; for (; k < 6 * (W + H) * 5; k++) { if (goals.includes(g.cellAt(p))) break; const d = f.dirAt(p); p.x += d.x * 0.2; p.y += d.y * 0.2; }
      if (!goals.includes(g.cellAt(p))) walkFail++;
    }
    // incremental repair: block / open / reweight 40 random cells one at a time, compare with a fresh build
    for (let k = 0; k < 40; k++) {
      const c = Math.floor(rnd() * W * H), r = rnd(); if (goals.includes(c) && r < 0.5) continue;
      if (r < 0.5) g.setBlocked(c, !g.isBlocked(c)); else g.setCost(c, g.isBlocked(c) ? 0 : 1 + Math.floor(rnd() * 4));
      f.update(); const fresh = brute(g, undefined, goals); trials++;
      for (let i = 0; i < W * H; i++) { const a = f.dist[i], b = fresh[i]; const dd = a === b ? 0 : Math.abs(a - b); if (dd > worstDiff) worstDiff = dd; }
    }
  }
  ok(distBad === 0, `field distances equal brute Dijkstra on 25 random weighted grids: ${distBad} wrong`);
  ok(unreached === 0, `every reachable cell's route ends at a goal: ${cells - unreached}/${cells}`);
  ok(walkFail === 0, `walking dirAt from every reachable cell centre reaches a goal: ${cells - walkFail}/${cells}`);
  ok(worstDiff < 1e-6, `incremental repair after ${trials} single-cell changes equals a fresh build: worst diff ${worstDiff}`);
}

// ---- attack director -----------------------------------------------------------------------------------------------------------------------------
{
  const D = createAttackDirector({ maxAttackers: 2, holdTime: 2 }), target = { x: 0, y: 0 }, foes = [];
  for (let i = 0; i < 9; i++) { const e = { x: Math.cos(i) * 8, y: Math.sin(i) * 8 }; foes.push(e); D.join(e, target); }
  let worst = 0; const got = new Set(); let spread = Infinity;
  for (let s = 0; s < 60 * 30; s++) {
    D.update(1 / 60); target.x = Math.sin(s / 200) * 5;
    for (const e of foes) { const p = D.spot(e); e.x += (p.x - e.x) * 0.05; e.y += (p.y - e.y) * 0.05; if (D.role(e) === 'attack') got.add(e); }
    const n = foes.filter((e) => D.role(e) === 'attack').length; worst = Math.max(worst, n, D.attackers(target));
    if (s === 60 * 29) { const w = foes.filter((e) => D.role(e) === 'wait'); for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) spread = Math.min(spread, Math.hypot(w[i].x - w[j].x, w[i].y - w[j].y)); }
    if (s === 600) { D.leave(foes[0]); foes.shift(); }
  }
  ok(worst <= 2, `attack director: at most ${worst} of ${foes.length + 1} attack at once over 30 s (N = 2)`);
  ok(got.size >= 6, `slots rotate: ${got.size} different enemies got a turn`);
  ok(spread > 1.5, `waiters spread on the ring: closest pair ${spread.toFixed(2)} m apart`);
}

// ---- ai: FSM, tree, perception, brains, waves -----------------------------------------------------------------------------------------------------
{
  const log = []; const ctx = { n: 0 };
  const fsm = createFSM({ initial: 'idle', context: ctx, states: { idle: { enter: () => log.push('in idle'), to: { run: (c) => c.n > 2 } }, run: { enter: () => log.push('in run'), update: (dt, c) => (c.n > 5 ? 'idle' : null), exit: () => log.push('out run') } } });
  for (let i = 0; i < 7; i++) { ctx.n = i; fsm.update(0.1); }
  ok(log.join(',') === 'in idle,in run,out run,in idle', `fsm: guards and returned names: ${log.join(',')}`);
  const bb = { seen: true, shots: 0 };
  const tree = createTree(bt.selector(
    bt.sequence(bt.condition((b) => b.seen, 'sees'), bt.action((b) => { b.shots++; return b.shots % 3 ? RUNNING : SUCCESS; }, 'shoot')),
    bt.action(() => RUNNING, 'patrol')), bb);
  const seq = []; for (let i = 0; i < 4; i++) { seq.push(tree.tick(0.1) + ':' + tree.active); } bb.seen = false; seq.push(tree.tick(0.1) + ':' + tree.active);
  ok(seq.join(' ') === 'running:shoot running:shoot success:shoot running:shoot running:patrol', `tree: ${seq.join(' ')}`);
  const cd = createTree(bt.cooldown(1, bt.action(() => SUCCESS))); const r = []; for (let i = 0; i < 12; i++) r.push(cd.tick(0.25)[0]);
  ok(r.join('') === 'sfffsfffsfff', `cooldown 1 s at 0.25 s ticks: ${r.join('')}`);
  ok(pickUtility({ a: () => 0.5, b: [() => 0.9, () => 0.6] }, {}).name === 'b' && pickUtility({ a: () => 0.5, b: () => 0.55 }, {}, { current: 'a' }).name === 'a', 'utility: considerations multiply, inertia keeps the current choice');
  const per = createPerception({ lineOfSight: (a, b) => !(a.x < 5 && b.x > 5 && Math.abs(b.y) < 2) });
  const me = { x: 0, y: 0, facing: 0 };
  per.update(0.1, me, { x: 10, y: 0 }); const behindWall = per.sees;
  per.update(0.1, me, { x: 3, y: 8 }); const outOfCone = per.sees;
  for (let i = 0; i < 20; i++) per.update(0.1, me, { x: 8, y: 3 });
  ok(!behindWall && !outOfCone && per.sees && per.level === 'alert', `perception: wall hides (${behindWall}), cone limits (${outOfCone}), seen in the open goes alert (${per.level})`);
  for (let i = 0; i < 20; i++) per.update(0.1, me, { x: 10, y: 0 });
  ok(!per.sees && per.knows && per.lastSeen.x === 8, `memory: lost from view, remembers the last place (${per.lastSeen.x}, ${per.lastSeen.y}) after ${per.timeSinceSeen.toFixed(1)} s`);

  // patrolChaseAttack + director on an open grid: chases, attackers capped
  const g = createNavGrid({ width: 40, height: 40, origin: { x: -20, y: -20 } });
  const D = createAttackDirector({ maxAttackers: 2 }), player = { x: 0, y: 0, vx: 0, vy: 0 };
  const foes = Array.from({ length: 6 }, (_, i) => ({ x: Math.cos(i) * 12, y: Math.sin(i) * 12, facing: Math.atan2(-Math.sin(i), -Math.cos(i)), brain: patrolChaseAttack({ grid: g, director: D, patrol: [{ x: Math.cos(i) * 12, y: Math.sin(i) * 12 }] }) }));
  const seenStates = new Set(); let worst = 0, hits = 0;
  for (let s = 0; s < 60 * 20; s++) {
    D.update(1 / 60);
    for (const e of foes) {
      const it = e.brain.update(1 / 60, e, { target: player, lineOfSight: (a, b) => g.lineOfSight(a, b) }); seenStates.add(e.brain.state);
      if (it.attack) hits++;
      if (it.moveTo) { const dx = it.moveTo.x - e.x, dy = it.moveTo.y - e.y, l = Math.hypot(dx, dy); if (l > 1e-3) { const v = Math.min(l, 4 * it.speed / 60); e.x += dx / l * v; e.y += dy / l * v; } }
      const f = it.face || it.moveTo; if (f) e.facing = Math.atan2(f.y - e.y, f.x - e.x);
    }
    worst = Math.max(worst, foes.filter((e) => e.brain.state === 'attack').length);
  }
  ok(worst <= 2 && hits > 5 && seenStates.has('wait') && seenStates.has('chase'), `patrolChaseAttack x6 with director N=2: states ${[...seenStates].join('/')}, max ${worst} attacking, ${hits} hits`);

  // useCover: a wall between the cover point and the target; the brain ends up hidden, then peeks and fires
  const wg = createNavGrid({ width: 30, height: 20, walkable: (x, y, cx, cy) => !(cx === 12 && cy >= 8 && cy <= 11) });
  const covers = [{ x: 11.5, y: 9.5 }, { x: 4, y: 4 }];
  const cb = useCover({ grid: wg, covers }), me2 = { x: 6, y: 9.5, facing: 0 }, tgt = { x: 20, y: 4 };
  const st = new Set(); let fired = 0, hiddenAtHide = true;
  for (let s = 0; s < 60 * 12; s++) {
    const it = cb.update(1 / 60, me2, { target: tgt, lineOfSight: (a, b) => wg.lineOfSight(a, b) }); st.add(cb.state); if (it.fire) fired++;
    if (cb.state === 'hide' && dist(me2, covers[0]) < 0.3 && wg.lineOfSight(tgt, me2)) hiddenAtHide = false;
    if (it.moveTo) { const dx = it.moveTo.x - me2.x, dy = it.moveTo.y - me2.y, l = Math.hypot(dx, dy); if (l > 1e-3) { const v = Math.min(l, 3.5 * it.speed / 60); me2.x += dx / l * v; me2.y += dy / l * v; } }
    if (it.face) me2.facing = Math.atan2(it.face.y - me2.y, it.face.x - me2.x);
  }
  ok(st.has('hide') && st.has('peek') && fired > 0 && hiddenAtHide && covers[0].owner === me2, `useCover: ${[...st].join('/')}, out of sight while hiding (${hiddenAtHide}), ${fired} shots from peeks`);

  const hurt = fleeWhenHurt(patrolChaseAttack({ grid: g }), { below: 0.3 }), self = { x: 2, y: 0, facing: Math.PI, hp: 2, maxHp: 10 };
  let it; for (let i = 0; i < 10; i++) it = hurt.update(0.1, self, { target: { x: 0, y: 0 }, lineOfSight: () => true });
  ok(hurt.state === 'flee' && it.moveTo && it.moveTo.x > self.x, `fleeWhenHurt: at 20% hp it flees away from the threat (state ${hurt.state}, goal x ${it.moveTo.x.toFixed(1)})`);

  // wave director: hidden spawns, phases, draft between waves
  const spawned = [], phases = new Set(); let drafted = 0;
  const wd = createWaveDirector({ waves: [{ enemies: { grunt: 6, archer: 2 }, spawnEvery: 0.5, maxAlive: 4 }, { enemies: { grunt: 8 }, spawnEvery: 0.4, maxAlive: 5 }],
    spawnPoints: [{ x: 0, y: 3 }, { x: 20, y: 0 }, { x: -20, y: 0 }, { x: 0, y: 20 }], player: { x: 0, y: 0 }, visible: (p) => p.x > 10, minDistance: 8,
    spawn: (type, p) => spawned.push(p), draft: () => ['damage', 'speed', 'health'], onChoose: () => drafted++, random: rnd });
  let maxAlive = 0;
  for (let s = 0; s < 60 * 120 && wd.state !== 'done' && wd.wave < 3; s++) {
    wd.update(1 / 60); phases.add(wd.state); maxAlive = Math.max(maxAlive, wd.alive);
    if (wd.alive && rnd() < 0.02) wd.killed();
    if (wd.state === 'draft') wd.choose(0);
  }
  ok(spawned.length >= 14 && spawned.every((p) => !(p.x > 10) && Math.hypot(p.x, p.y) >= 8), `wave director: ${spawned.length} spawns, all hidden and >= 8 m away`);
  ok(['build', 'peak', 'relax', 'rest', 'draft'].every((p) => phases.has(p)) && drafted >= 1 && maxAlive <= 5, `phases ${[...phases].join('/')}, ${drafted} drafts, alive peaked at ${maxAlive}`);
}

// ---- timings: 300 agents on a 60x40 field ---------------------------------------------------------------------------------------------------------
{
  const g = createNavGrid({ width: 60, height: 40, origin: { x: -30, y: -20 }, walkable: (x, y, cx, cy) => !((cx % 12 === 6) && (cy % 20) < 15) });
  let t0 = performance.now(); const f = g.flowField([{ x: 28, y: 0 }]); for (let i = 0; i < 20; i++) f.rebuild(); const build = (performance.now() - t0) / 21;
  const crowd = createAgents({ grid: g, field: f }); for (let i = 0; i < 300; i++) crowd.add({ x: -28 + (i % 6) * 0.6, y: -18 + Math.floor(i / 6) * 0.7 });
  for (let i = 0; i < 30; i++) crowd.step(1 / 60);
  t0 = performance.now(); for (let i = 0; i < 300; i++) crowd.step(1 / 60); const step = (performance.now() - t0) / 300;
  t0 = performance.now(); let n = 0; for (let k = 0; k < 200; k++) { const c = g.nearestWalkable({ x: -20 + (k % 40), y: -15 + (k % 30) }); if (!f.wouldBlock(c)) { g.setBlocked(c); f.update(); g.setBlocked(c, false); f.update(); n++; } } const inc = (performance.now() - t0) / Math.max(1, n * 2);
  t0 = performance.now(); for (let k = 0; k < 300; k++) g.findPath({ x: -29, y: -19 + (k % 38) }, { x: 29, y: 19 - (k % 38) }); const pq = (performance.now() - t0) / 300;
  console.log(`time  flow field build ${build.toFixed(2)} ms, incremental change ${inc.toFixed(3)} ms, crowd step (300) ${step.toFixed(2)} ms, findPath ${pq.toFixed(3)} ms (cached corridors)`);
  ok(step < 4, `300-agent crowd step under 4 ms: ${step.toFixed(2)} ms`);
  // path following through the walls: a smoothed A* path, steered with separation + wall avoidance, ends at the goal without entering a wall
  const pc = createAgents({ grid: g }); const walkers = [-15, -5, 5, 15].map((y) => pc.add({ x: -29, y, path: g.findPath({ x: -29, y }, { x: 28, y: -y }) }));
  let inWall = 0, tt = 0; for (; tt < 60 * 60 && !walkers.every((w) => w.arrived); tt++) { pc.step(1 / 60); for (const w of walkers) if (g.isBlocked(w)) inWall++; }
  ok(walkers.every((w) => w.arrived) && inWall === 0, `followPath: ${walkers.filter((w) => w.arrived).length}/4 walkers reach their goals in ${(tt / 60).toFixed(1)} s, ${inWall} steps inside a wall`);
}
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
