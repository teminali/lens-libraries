// No-browser check of rules.js (the data-driven rules layer: gates, volumes, run clock with penalties, score with combo, medals, win and lose).
//   node tools/check-rules.mjs          (SRC=<folder> runs it against another copy of src/)
// Pure data: no DOM, no three.js. Every check here fails on a naive implementation (a point-in-gate test instead of the movement segment, a clock that
// runs while ready, a miss counted for a crossing 90 m away, a combo that survives a miss, ...).
const root = process.env.SRC ? new URL('file://' + process.env.SRC.replace(/\/?$/, '/')) : new URL('../src/', import.meta.url);   // SRC=<folder>: another copy of src/
let R = null;
try { R = await import(new URL('rules.js', root)); } catch (e) { console.log('FAIL rules.js is not there: ' + (e.code || e.message)); process.exit(1); }
const { createRules } = R;

let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const collect = (rules) => { const log = []; rules.on('*', (name, p) => log.push({ name, ...(p || {}) })); return log; };

// a straight run: the subject goes from (x0, z0) to (x1, z1) in steps of `step` metres; `path(z)` gives x for the z reached
const run = (rules, { z0 = 0, z1, step = 0.4, dt = 1 / 60, x = () => 0, y = 0, id = 'player' }) => {
  let z = z0; const subj = {};
  while (z <= z1 + 1e-9) { subj[id] = { x: x(z), y, z }; rules.update(dt, subj); z += step; }
};

// ---- a slalom: 18 alternating gates and a finish ------------------------------------------------------------------------------------------------------
const slalom = (opts = {}) => {
  const rules = createRules(opts);
  const gates = []; for (let i = 0; i < 18; i++) { const cx = (i % 2 ? -6 : 6), z = 30 + i * 20; gates.push({ a: [cx - 3, z], b: [cx + 3, z], points: 100 }); }
  rules.course({ forward: [0, 1], gates, finish: { a: [-25, 420], b: [25, 420] } });
  rules.medals({ gold: 40, silver: 60, bronze: 80 });
  return rules;
};
const centreX = (z) => { // follows the gates' centres (linear between them), so every gate is passed through
  const i = Math.min(17, Math.max(0, Math.round((z - 30) / 20))); const j = Math.min(17, i + 1), zi = 30 + i * 20, zj = 30 + j * 20;
  const ci = i % 2 ? -6 : 6, cj = j % 2 ? -6 : 6; return z <= zi ? ci : ci + (cj - ci) * Math.min(1, (z - zi) / 10);
};
{
  const rules = slalom(); const log = collect(rules); rules.start();
  run(rules, { z0: -5, z1: 430, x: centreX });
  const fin = log.find((e) => e.name === 'finish');
  ok(rules.state === 'won' && fin, `18 gates all passed through then the finish: won (${rules.state})`);
  ok(fin && fin.gates.hit === 18 && fin.gates.missed === 0 && fin.gates.total === 18, `finish says 18 hit, 0 missed, 18 total (${fin && JSON.stringify(fin.gates)})`);
  ok(log.filter((e) => e.name === 'gate' && e.hit).length === 18 && log.filter((e) => e.name === 'miss').length === 0, 'one gate event per gate, no miss');
  ok(rules.stats().multiplier > 1 && fin.score > 18 * 100, `combo multiplier built up: score ${fin && fin.score} > 1800, multiplier ${rules.stats().multiplier}`);
  ok(fin && fin.penaltyTime === 0 && near(fin.time, fin.rawTime) && fin.rawTime > 10, `no penalty: time = rawTime (${fin && fin.time.toFixed(2)} s)`);
}
{ // straight down the middle: every gate (posts 3 m either side of +-6) is crossed outside its posts -> 18 misses, +2 s each, the combo never builds
  const rules = slalom(); const log = collect(rules); rules.start();
  run(rules, { z0: -5, z1: 430, x: () => 0 });
  const fin = log.find((e) => e.name === 'finish'); const miss = log.filter((e) => e.name === 'miss');
  ok(miss.length === 18 && miss[0].reason === 'outside' && miss[0].penalty === 2, `18 misses, reason outside, +2.0 s each (${miss.length})`);
  ok(fin && fin.gates.missed === 18 && fin.gates.hit === 0 && near(fin.penaltyTime, 36), `penalty time 36 s (${fin && fin.penaltyTime})`);
  ok(fin && near(fin.time, fin.rawTime + 36), 'time = rawTime + penaltyTime; the penalty is not in rawTime');
  ok(fin && fin.medal === 'silver' && fin.score === 0, `the medal counts the penalty: a clean run would be gold (under 40 s), 36 s more is silver (${fin && fin.medal}); no score (${fin && fin.score})`);
}

// ---- tunnelling and thin gates -------------------------------------------------------------------------------------------------------------------------
{ // 200 m/s at dt 1/20 = 10 m per update across a gate 0.2 m wide
  const rules = createRules(); rules.gate('thin', { a: [0, 100], b: [0.2, 100], points: 10 }); rules.start(); const log = collect(rules);
  let z = 0; rules.update(1 / 20, { player: { x: 0.1, y: 0, z } });
  while (z < 200) { z += 10; rules.update(1 / 20, { player: { x: 0.1, y: 0, z } }); }
  ok(log.some((e) => e.name === 'gate' && e.id === 'thin' && e.hit), 'a 0.2 m gate is hit by a mover doing 10 m per update (segment crossing, not a point test)');
  const r2 = createRules(); r2.gate('thin', { a: [0, 100], b: [0.2, 100] }); r2.start(); const l2 = collect(r2);
  for (let zz = 0; zz <= 200; zz += 10) r2.update(1 / 20, { player: { x: 0.5, y: 0, z: zz } });
  ok(!l2.some((e) => e.name === 'gate' && e.hit), 'the same mover 0.3 m to the side of the thin gate does not hit it');
}
{ // 60 m/s at dt 1/60 (1 m per update)
  const rules = createRules(); rules.gate('g', { a: [-1, 50], b: [1, 50] }); rules.start(); const log = collect(rules);
  run(rules, { z0: 0, z1: 100, step: 1 });
  ok(log.filter((e) => e.name === 'gate' && e.hit).length === 1, 'a 2 m gate at 1 m per update: exactly one hit');
}

// ---- gate geometry -------------------------------------------------------------------------------------------------------------------------------------
{ // through a post exactly counts; backwards is ignored; far outside missReach is ignored
  const rules = createRules(); rules.gate('g', { a: [3, 50], b: [9, 50], required: true }); rules.start(); const log = collect(rules);
  run(rules, { z0: 40, z1: 60, step: 1, x: () => 3 });
  ok(log.filter((e) => e.name === 'gate' && e.hit).length === 1, 'passing exactly through a post is a hit');
  const back = createRules(); back.gate('g', { a: [-3, 50], b: [3, 50] }); back.start(); const lb = collect(back);
  let z = 60; while (z >= 40) { back.update(1 / 60, { player: { x: 0, y: 0, z } }); z -= 1; }
  ok(!lb.some((e) => e.name === 'gate' || e.name === 'miss'), 'crossing backwards (against forward) is neither a hit nor a miss');
  const far = createRules(); far.gate('g', { a: [-3, 50], b: [3, 50], required: true, missReach: 60 }); far.start(); const lf = collect(far);
  run(far, { z0: 40, z1: 60, step: 1, x: () => 100 });
  ok(!lf.some((e) => e.name === 'miss' || e.name === 'gate') && far.stats().next === 'g', 'a crossing 97 m outside the posts (past missReach) is unrelated: no miss, the gate stays next');
  const mid = createRules(); mid.gate('g', { a: [-3, 50], b: [3, 50], required: true, missReach: 60 }); mid.start(); const lm = collect(mid);
  run(mid, { z0: 40, z1: 60, step: 1, x: () => 40 });
  ok(lm.some((e) => e.name === 'miss' && e.id === 'g'), 'a crossing 37 m outside the posts (inside missReach) is a miss');
}
{ // a diagonal gate with its own forward
  const rules = createRules(); rules.gate('d', { a: [0, 0], b: [10, 10], forward: [1, -1], required: true }); rules.start(); const log = collect(rules);
  rules.update(1 / 60, { player: { x: 2, y: 0, z: 8 } }); rules.update(1 / 60, { player: { x: 8, y: 0, z: 2 } });
  ok(log.some((e) => e.name === 'gate' && e.id === 'd' && e.hit), 'a diagonal gate is hit moving along its own forward (1,-1)');
  const rev = createRules(); rev.gate('d', { a: [0, 0], b: [10, 10], forward: [1, -1] }); rev.start(); const lr = collect(rev);
  rev.update(1 / 60, { player: { x: 8, y: 0, z: 2 } }); rev.update(1 / 60, { player: { x: 2, y: 0, z: 8 } });
  ok(!lr.some((e) => e.name === 'gate'), '... and not the other way');
}
{ // y range: flying over the gate is not passing through it
  const req = createRules(); req.gate('g', { a: [-3, 50], b: [3, 50], y: [0, 2], required: true }); req.start(); const lq = collect(req);
  run(req, { z0: 40, z1: 60, step: 1, x: () => 0, y: 5 });
  ok(lq.some((e) => e.name === 'miss' && e.reason === 'height') && !lq.some((e) => e.name === 'gate' && e.hit), 'a required gate flown over: a miss (reason height), not a hit');
  const opt = createRules(); opt.gate('g', { a: [-3, 50], b: [3, 50], y: [0, 2], required: false }); opt.start(); const lo = collect(opt);
  run(opt, { z0: 40, z1: 60, step: 1, x: () => 0, y: 5 });
  ok(lo.length === 1 && lo[0].name === 'start' || !lo.some((e) => e.name === 'gate' || e.name === 'miss'), 'an optional gate flown over: nothing');
  const inside = createRules(); inside.gate('g', { a: [-3, 50], b: [3, 50], y: [0, 2] }); inside.start(); const li = collect(inside);
  run(inside, { z0: 40, z1: 60, step: 1, x: () => 0, y: 1 });
  ok(li.some((e) => e.name === 'gate' && e.hit), 'within the y range: a hit');
}

// ---- combo, clock, penalties, medals, restart ----------------------------------------------------------------------------------------------------------
{ // a miss resets the combo; the next hit starts again at 1
  const rules = createRules(); rules.course({ forward: [0, 1], gates: [{ a: [-3, 10], b: [3, 10] }, { a: [-3, 20], b: [3, 20] }, { a: [30, 30], b: [36, 30] }, { a: [-3, 40], b: [3, 40] }] });
  rules.start(); const log = collect(rules);
  run(rules, { z0: 0, z1: 45, step: 0.5, x: () => 0 });
  const g = log.filter((e) => e.name === 'gate'); const m = log.filter((e) => e.name === 'miss');
  ok(g.length === 3 && g[0].combo === 1 && g[1].combo === 2, `two hits build the combo (${g.map((e) => e.combo)})`);
  ok(m.length === 1 && log.some((e) => e.name === 'combo-reset'), 'the miss resets the combo');
  ok(g[2].combo === 1, `the hit after the miss starts again at combo 1 (${g[2] && g[2].combo})`);
}
{ // the clock runs only while running and not paused
  const rules = createRules(); rules.update(1, { player: { x: 0, y: 0, z: 0 } });
  ok(rules.rawTime === 0 && rules.state === 'ready', 'ready: the clock does not run');
  rules.start(); rules.update(1, { player: { x: 0, y: 0, z: 0 } }); rules.update(1, { player: { x: 0, y: 0, z: 0 } });
  ok(near(rules.rawTime, 2), `running: 2 s after two updates of 1 s (${rules.rawTime})`);
  rules.pause(true); rules.update(5, { player: { x: 0, y: 0, z: 0 } });
  ok(near(rules.rawTime, 2), 'paused: the clock holds');
  rules.pause(false); rules.penalize(3, 'test');
  ok(near(rules.time, 5) && near(rules.rawTime, 2) && near(rules.penaltyTime, 3), 'a penalty adds to time and penaltyTime, never rawTime');
}
{ // medals on the boundary, by time (lower is better) and by score (higher is better)
  const timed = (secs) => { const rules = createRules(); rules.course({ forward: [0, 1], gates: [], finish: { a: [-5, 100], b: [5, 100] } }); rules.medals({ gold: 70, silver: 85, bronze: 100 }); rules.start();
    rules.update(0, { player: { x: 0, y: 0, z: 99 } }); rules.update(secs, { player: { x: 0, y: 0, z: 101 } }); return rules.result; };
  ok(timed(70).medal === 'gold' && timed(70.01).medal === 'silver' && timed(85).medal === 'silver' && timed(100).medal === 'bronze' && timed(100.01).medal === null, 'time medals: <= is inclusive on the boundary (70 gold, 70.01 silver, 85 silver, 100 bronze, 100.01 none)');
  const scored = (pts) => { const rules = createRules({ combo: false }); rules.course({ forward: [0, 1], gates: [{ a: [-5, 50], b: [5, 50], points: pts }], finish: { a: [-5, 100], b: [5, 100] } }); rules.medals({ gold: 1000, silver: 500, bronze: 100, by: 'score' }); rules.start();
    rules.update(0, { player: { x: 0, y: 0, z: 0 } }); rules.update(1, { player: { x: 0, y: 0, z: 60 } }); rules.update(1, { player: { x: 0, y: 0, z: 101 } }); return rules.result; };
  ok(scored(1000).medal === 'gold' && scored(999).medal === 'silver' && scored(100).medal === 'bronze' && scored(99).medal === null, 'score medals: >= is inclusive on the boundary');
}
{ // restart keeps the declared gates, volumes, win, lose and medals but resets the run; the first update after a restart only records positions
  const rules = slalom(); rules.start(); run(rules, { z0: -5, z1: 100, x: centreX });
  const before = rules.stats(); rules.restart();
  ok(rules.state === 'running' && rules.rawTime === 0 && rules.stats().gatesHit === 0 && rules.stats().score === 0 && rules.stats().gatesTotal === 18 && rules.stats().nextIndex === 0, `restart: clock, score and progress reset, 18 gates still declared (was ${before.gatesHit} hit)`);
  const log = collect(rules);
  rules.update(1 / 60, { player: { x: 0, y: 0, z: 200 } }); // teleported far down the course: must not count 7 gates between the old and the new place
  ok(!log.some((e) => e.name === 'gate' || e.name === 'miss'), 'the first update after restart records the position only (a teleport crosses nothing)');
  rules.update(1 / 60, { player: { x: 0, y: 0, z: 200.4 } });
  ok(rules.stats().gatesHit + rules.stats().gatesMissed <= 1, 'and the movement after it is judged normally');
}

// ---- subjects ------------------------------------------------------------------------------------------------------------------------------------------
{
  const rules = createRules(); rules.gate('mine', { a: [-3, 50], b: [3, 50], subject: 'player' }); rules.gate('theirs', { a: [-3, 50], b: [3, 50], subject: 'ai' }); rules.start(); const log = collect(rules);
  for (let z = 0; z <= 100; z += 5) rules.update(1 / 60, { player: { x: 0, y: 0, z }, ai: { x: 1, y: 0, z: z + 3 } });
  const hits = log.filter((e) => e.name === 'gate' && e.hit).map((e) => e.id).sort();
  ok(hits.join() === 'mine,theirs', `two subjects each hit their own gate (${hits})`);
}

// ---- volumes -------------------------------------------------------------------------------------------------------------------------------------------
{
  const rules = createRules(); rules.start(); const log = collect(rules);
  rules.volume('ball', { sphere: [0, 0, 20, 2] }); rules.volume('crate', { box: { center: [10, 0, 20], size: [2, 2, 2], rotY: Math.PI / 4 } }); rules.volume('pillar', { cylinder: { center: [-10, 2, 20], r: 1.5, h: 4 } });
  const at = (x, y, z) => rules.update(1 / 60, { player: { x, y, z } });
  at(0, 0, 10); at(0, 0, 19); at(0, 0, 30);
  ok(log.some((e) => e.name === 'enter' && e.id === 'ball') && log.some((e) => e.name === 'exit' && e.id === 'ball'), 'a sphere: enter then exit');
  at(10, 0, 10); at(10, 0, 20); at(10, 0, 30);
  ok(log.some((e) => e.name === 'enter' && e.id === 'crate') && log.some((e) => e.name === 'exit' && e.id === 'crate'), 'a rotated box: enter then exit');
  at(-10, 0, 10); at(-10, 3, 20); at(-10, 0, 30); at(-10, 9, 20.5); at(-10, 9, 40);
  ok(log.filter((e) => e.name === 'enter' && e.id === 'pillar').length === 1, 'a cylinder: entered once at y 3 (inside its 4 m height), not when passing at y 9');
}
{ // a thin box crossed by a 300 m/s mover at dt 1/20 (15 m per update, from 90 to 105)
  const rules = createRules(); rules.start(); const log = collect(rules); rules.volume('wall', { box: { center: [0, 0, 100], size: [4, 4, 0.3] } });
  for (let z = 0; z <= 200; z += 15) rules.update(1 / 20, { player: { x: 0, y: 0, z } });
  ok(log.some((e) => e.name === 'enter' && e.id === 'wall') && log.some((e) => e.name === 'exit' && e.id === 'wall'), 'a 0.3 m thick box crossed at 15 m per update still registers (segment against shape)');
}
{ // a collectathon: ten once-only pickups, win by a function condition
  const rules = createRules({ combo: false }); const log = collect(rules);
  for (let i = 0; i < 10; i++) rules.volume('coin-' + i, { sphere: [i * 10, 0, 0, 1.5] }, { once: true, points: 50, tag: 'coin' });
  rules.win((s) => s.score >= 500); rules.start();
  for (let x = -5; x <= 100; x += 1) rules.update(1 / 60, { player: { x, y: 0, z: 0 } });
  ok(rules.state === 'won' && rules.stats().score === 500, `ten pickups: won at score ${rules.stats().score}`);
  ok(log.filter((e) => e.name === 'enter' && e.tag === 'coin').length === 10, 'each pickup entered once');
  for (let x = 100; x >= 0; x -= 1) rules.update(1 / 60, { player: { x, y: 0, z: 0 } });
  ok(rules.stats().score === 500, 'walking back over taken pickups gives nothing more');
}
{ // ordered checkpoint rings: out of order is ignored
  const rules = createRules({ combo: false }); const log = collect(rules);
  rules.checkpoints([{ sphere: [0, 0, 50, 4] }, { sphere: [0, 0, 100, 4] }, { sphere: [0, 0, 150, 4] }], { ordered: true, points: 100 }); rules.win('gates-done'); rules.start();
  rules.update(1 / 60, { player: { x: 0, y: 0, z: 0 } }); rules.update(1 / 60, { player: { x: 0, y: 0, z: 150 } }); // lands in ring 3 first (one update, a segment through rings 1 and 2 on the way)
  const cps = log.filter((e) => e.name === 'gate').map((e) => e.id);
  ok(cps.join() === 'cp-1,cp-2,cp-3' && rules.state === 'won', `a mover passing through all three rings in one update completes them in order (${cps}; ${rules.state})`);
  const skip = createRules({ combo: false }); const ls = collect(skip);
  skip.checkpoints([{ sphere: [0, 0, 50, 4] }, { sphere: [30, 0, 100, 4] }, { sphere: [0, 0, 150, 4] }], { ordered: true }); skip.start();
  skip.update(1 / 60, { player: { x: 0, y: 0, z: 100 } }); skip.update(1 / 60, { player: { x: 0, y: 0, z: 145 } }); skip.update(1 / 60, { player: { x: 0, y: 0, z: 155 } });
  ok(!ls.some((e) => e.name === 'gate' && e.id === 'cp-3') && skip.stats().next === 'cp-1', 'ordered rings: reaching ring 3 first does not count while ring 1 is still next');
}

// ---- win and lose ---------------------------------------------------------------------------------------------------------------------------------------
{ // a survival timer
  const rules = createRules(); rules.win({ time: 30 }); rules.lose('fail'); rules.start(); const log = collect(rules);
  for (let i = 0; i < 29 * 60; i++) rules.update(1 / 60, { player: { x: 0, y: 0, z: 0 } });
  ok(rules.state === 'running', 'survival: still running at 29 s');
  for (let i = 0; i < 2 * 60; i++) rules.update(1 / 60, { player: { x: 0, y: 0, z: 0 } });
  ok(rules.state === 'won' && log.some((e) => e.name === 'finish'), 'survival: won at 30 s');
  rules.fail('late hit');
  ok(rules.state === 'won', 'fail after a win is ignored');
  const dead = createRules(); dead.win({ time: 30 }); dead.start(); const ld = collect(dead);
  for (let i = 0; i < 12 * 60; i++) dead.update(1 / 60, { player: { x: 0, y: 0, z: 0 } });
  dead.fail('tree'); dead.fail('boulder');
  ok(dead.state === 'lost' && ld.filter((e) => e.name === 'lose').length === 1 && ld.find((e) => e.name === 'lose').reason === 'tree' && dead.result.reason === 'tree', 'fail(): lost once, with the first reason, result recorded');
  for (let i = 0; i < 60 * 60; i++) dead.update(1 / 60, { player: { x: 0, y: 0, z: 0 } });
  ok(dead.state === 'lost' && near(dead.rawTime, 12), 'after the end the clock stops');
}
{ // a time limit that loses
  const rules = createRules(); rules.lose({ time: 5 }); rules.start(); const log = collect(rules);
  for (let i = 0; i < 6 * 60; i++) rules.update(1 / 60, { player: { x: 0, y: 0, z: 0 } });
  ok(rules.state === 'lost' && log.find((e) => e.name === 'lose').reason === 'time', 'lose({ time }): the clock over');
}

// ---- state for the test hook, determinism --------------------------------------------------------------------------------------------------------------
{
  const play = () => { const r = slalom(); r.start(); run(r, { z0: -5, z1: 430, x: (z) => centreX(z) + Math.sin(z) }); return r; };
  const a = play(), b = play();
  ok(JSON.stringify(a.toJSON()) === JSON.stringify(b.toJSON()), 'two identical runs give identical state');
  const j = a.toJSON(); const keys = ['state', 'time', 'rawTime', 'penaltyTime', 'score', 'combo', 'multiplier', 'gatesHit', 'gatesMissed', 'gatesTotal', 'next', 'medal'];
  ok(keys.every((k) => k in j) && JSON.stringify(JSON.parse(JSON.stringify(j))) === JSON.stringify(j), 'toJSON is plain JSON with the keys the test hook reads');
  ok(Object.values(j).every((v) => v === null || typeof v !== 'number' || (Number.isFinite(v) && Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6)), 'numbers are finite and rounded to 3 decimals');
}
{ // garbage in, nothing out: NaN positions and a missing subject never throw or count
  const rules = slalom(); rules.start(); const log = collect(rules);
  rules.update(1 / 60, {}); rules.update(1 / 60, { player: { x: NaN, y: 0, z: 10 } }); rules.update(1 / 60, { player: { x: 0, y: 0, z: 100 } });
  ok(Number.isFinite(rules.time) && !log.some((e) => e.name === 'gate' || e.name === 'miss'), 'a missing subject and a NaN position are ignored');
}

// ---- the combo of a real-pace course (found 2026-12-07, alpine leg 9: 18 gates 60 m apart, ~5.5 s between them, the HUD said Combo x1.0 and 100 a gate to the finish) ----------
// The class: a time window shorter than the gap between the events it counts silently turns the feature off. A required gate (or ring) holds the combo until the next
// miss, a pickup lives `window` seconds, and a caller who names a window gets it for the gates too.
const wideCourse = (opts = {}, { gap = 60, miss = -1 } = {}) => {
  const rules = createRules(opts); const gates = [];
  for (let i = 0; i < 18; i++) { const z = 40 + i * gap; gates.push(i === miss ? { a: [30, z], b: [36, z], points: 100 } : { a: [-3, z], b: [3, z], points: 100 }); }
  rules.course({ forward: [0, 1], gates, finish: { a: [-25, 40 + 18 * gap + 20], b: [25, 40 + 18 * gap + 20] } }); return rules;
};
const PACE = 11 / 60; // 11 m/s at 60 steps a second: 60 m takes 5.45 s
{
  const rules = wideCourse(); const log = collect(rules); rules.start();
  run(rules, { z0: -5, z1: 40 + 18 * 60 + 40, step: PACE });
  const g = log.filter((e) => e.name === 'gate');
  ok(g.length === 18 && g[17].combo === 18, `18 gates 5.5 s apart: the combo builds to 18 (${g.map((e) => e.combo).join(',')})`);
  ok(g[17].multiplier > 1 && log.find((e) => e.name === 'finish').score > 1800, `and the multiplier with it (x${g[17] && g[17].multiplier}, score ${log.find((e) => e.name === 'finish').score})`);
  ok(!log.some((e) => e.name === 'combo-reset'), 'no combo-reset on the way (nothing was missed)');
}
{ // a miss still breaks it, and the next gate starts again at 1
  const rules = wideCourse({}, { miss: 9 }); const log = collect(rules); rules.start();
  run(rules, { z0: -5, z1: 40 + 18 * 60 + 40, step: PACE });
  const g = log.filter((e) => e.name === 'gate' && e.hit);
  ok(g[8].combo === 9 && g[9].combo === 1, `gate 9 is combo 9; the gate missed after it breaks the combo, the next hit is combo 1 (${g[8] && g[8].combo}, ${g[9] && g[9].combo})`);
  ok(log.filter((e) => e.name === 'combo-reset').length === 1, 'one combo-reset, for the one miss');
}
{ // a caller who names a window gets it for the gates too: 2.5 s against gates 5.5 s apart
  const rules = wideCourse({ combo: { window: 2.5 } }); const log = collect(rules); rules.start();
  run(rules, { z0: -5, z1: 40 + 18 * 60 + 40, step: PACE });
  ok(Math.max(...log.filter((e) => e.name === 'gate').map((e) => e.combo)) === 1 && log.filter((e) => e.name === 'combo-reset').length >= 16, 'combo: { window: 2.5 } is the caller\'s word: it times the gates, so the combo breaks between them');
}
{ // pickups keep their window: two coins 5 s apart are two combos of 1
  const rules = createRules(); rules.volume('a', { sphere: [0, 0, 20, 2] }, { once: true, points: 50 }); rules.volume('b', { sphere: [0, 0, 75, 2] }, { once: true, points: 50 });
  const log = collect(rules); rules.start(); run(rules, { z0: 0, z1: 80, step: PACE });
  ok(rules.stats().combo === 1 && log.filter((e) => e.name === 'combo-reset').length === 1, `two coins 5 s apart: the first combo expired, the second is 1 (combo ${rules.stats().combo})`);
}
{ // a coin in the middle of a run does not shorten the gates' combo: gate, coin, 9 s, gate = combo 3
  const rules = createRules(); rules.course({ forward: [0, 1], gates: [{ a: [-3, 40], b: [3, 40] }, { a: [-3, 160], b: [3, 160] }], finish: { a: [-25, 200], b: [25, 200] } });
  rules.volume('coin', { sphere: [0, 0, 60, 2] }, { once: true, points: 50 }); const log = collect(rules); rules.start();
  run(rules, { z0: 0, z1: 170, step: PACE });
  const g = log.filter((e) => e.name === 'gate' && e.hit);
  ok(g.length === 2 && g[1].combo === 3, `gate, a coin, 9 s, gate: the coin does not cut the gates' combo short (${g.map((e) => e.combo)})`);
}
{ // the meter stays full while a gate holds the combo, never above 1
  const rules = wideCourse(); rules.start(); let top = 0, low = 1;
  run(rules, { z0: -5, z1: 120, step: PACE, dt: 1 / 60 });
  const m = rules.stats(); ok(Number.isFinite(m.combo) && m.combo >= 2, 'the combo is held between gates');
}

{ // the finish is a LINE (alpine leg 11, 2026-12-07): a rider who drifts past a 32 m finish beside its posts still ends the run; one far away does not
  const line = () => { const r = createRules({ penalty: 2 }); r.course({ forward: [0, 1], gates: [], finish: { a: [-16, 420], b: [16, 420] } }); return r; };
  const wide = line(); const lw = collect(wide); wide.start(); run(wide, { z0: 0, z1: 440, x: () => 25 });
  const fw = lw.find((e) => e.name === 'finish');
  ok(wide.state === 'won' && fw && fw.wide === true, `crossed 9 m beside the finish posts: the run ends, won, wide: true (${wide.state}${fw ? ', wide ' + fw.wide : ''})`);
  const mid = line(); const lm = collect(mid); mid.start(); run(mid, { z0: 0, z1: 440, x: () => 0 });
  const fm = lm.find((e) => e.name === 'finish');
  ok(mid.state === 'won' && fm && !('wide' in fm), `crossed between the posts: won, no wide flag (${mid.state})`);
  const far = line(); far.start(); run(far, { z0: 0, z1: 440, x: () => 120 });
  ok(far.state === 'running', `crossed 104 m beside (past missReach 60): not the finish (${far.state})`);
  far.restart(); far.start(); run(far, { z0: 0, z1: 440, x: () => 0 });
  ok(far.state === 'won' && !('wide' in (far.result || {})), 'after a restart a clean finish carries no wide flag');
}
console.log(`\n${n - fails}/${n} checks passed`);
process.exit(fails ? 1 : 0);
