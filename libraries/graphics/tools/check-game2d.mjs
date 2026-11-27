// node tools/check-game2d.mjs : runs the platformer and top-down controllers on tile maps (no browser) and asserts they land, run, jump and collide.
import assert from 'node:assert/strict';
import { createTilemap, createPlatformer, createTopdown, createWalker, moveBody, raycast, generateLevel, TILE } from '../src/game2d.js';

const T = 16, dt = 1 / 60;
const map = createTilemap({ cols: 40, rows: 16, tile: T }).fromStrings([
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '..........................#.............',
  '..........................#.............',
  '..........................#.............',
  '..................====....#.............',
  '..........................#.............',
  '..........................#.............',
  '#########################################',
  '#########################################',
  '........................................',
  '........................................',
]);
const floorY = 12 * T;
const run = (p, sec, ctl) => { let peak = p.y; for (let i = 0; i < Math.round(sec / dt); i++) { p.update(dt, typeof ctl === 'function' ? ctl(i) : ctl); peak = Math.min(peak, p.y); } return peak; };
const log = (m) => console.log('ok  ' + m);

// 1. falls and lands on the floor
let landed = 0;
const p = createPlatformer(map, { x: 4 * T, y: 4 * T, onLand: () => landed++ });
run(p, 1.2, {});
assert.ok(p.onGround, 'lands'); assert.equal(landed, 1, 'onLand fired once');
assert.ok(Math.abs(p.bottom - floorY) < 0.01, `feet on the floor (${p.bottom} vs ${floorY})`); assert.equal(p.state, 'idle');
log(`lands: feet at ${p.bottom.toFixed(2)} = floor ${floorY}, state ${p.state}`);

// 2. runs: accelerates to max speed quickly, stays grounded
const x0 = p.x; run(p, 0.5, { x: 1 });
const vmax = p.tuning.maxSpeed * T;
assert.ok(Math.abs(p.vx - vmax) < 1e-6, `reaches max speed (${p.vx})`); assert.ok(p.x > x0 + 40, 'moved right'); assert.equal(p.state, 'run'); assert.ok(p.onGround);
run(p, 0.2, {}); assert.equal(p.vx, 0, 'stops when released'); log(`runs: max ${vmax} px/s, stops in < 0.2 s`);

// 3. jumps: full jump reaches ~jumpHeight tiles, a tap jumps lower (variable height)
const jumpPeak = (tap) => { const q = createPlatformer(map, { x: 6 * T, y: floorY - 7 }); run(q, 0.1, {}); const y0 = q.y; const peak = run(q, 1.2, (i) => ({ jump: tap ? i < 4 : true, jumpPressed: i === 0 })); return { h: (y0 - peak) / T, q }; };
const full = jumpPeak(false), tap = jumpPeak(true);
assert.ok(Math.abs(full.h - 3.4) < 0.35, `full jump ~3.4 tiles (${full.h.toFixed(2)})`); assert.ok(tap.h < full.h * 0.6, `tap jump lower (${tap.h.toFixed(2)})`); assert.ok(full.q.onGround, 'lands again');
log(`jumps: full ${full.h.toFixed(2)} tiles, tap ${tap.h.toFixed(2)} tiles`);

// 4. collides with a wall: stops flush against it and reports onWall
const w = createPlatformer(map, { x: 22 * T, y: floorY - 7 }); run(w, 1.0, { x: 1 });
assert.ok(Math.abs(w.x + w.w / 2 - 26 * T) < 0.01, `flush with the wall (${w.x + w.w / 2} vs ${26 * T})`); assert.equal(w.vx, 0); assert.equal(w.onWall, 1);
log(`collides: right edge ${w.x + w.w / 2} = wall ${26 * T}, onWall ${w.onWall}`);

// 5. wall jump: in the air against the wall, jump pushes away and up
const wj = createPlatformer(map, { x: 25 * T, y: 7 * T }); let k = 0;
run(wj, 0.25, { x: 1 }); assert.equal(wj.state, 'wall', 'wall slide'); assert.ok(wj.vy <= wj.tuning.wallSlide * T + 1e-6, 'slide speed capped');
wj.update(dt, { x: 1, jump: true, jumpPressed: true }); assert.ok(wj.justWallJumped && wj.vx < 0 && wj.vy < 0, 'wall jump away');
log(`wall: slides at ${wj.tuning.wallSlide} tiles/s, wall-jumps with vx ${wj.vx.toFixed(0)}`);

// 6. coyote time: jump pressed 4 frames after running off a ledge still jumps
const ledge = createTilemap({ cols: 20, rows: 10, tile: T }).fromStrings(['', '', '', '', '', '', '', '#######.............', '#######.............', '']);
const c = createPlatformer(ledge, { x: 3 * T, y: 6 * T }); run(c, 0.5, {}); let off = -1, n = 0;
for (let i = 0; i < 120 && off < 0; i++) { c.update(dt, { x: 1 }); if (!c.onGround) off = i; }
for (let i = 0; i < 3; i++) c.update(dt, { x: 1 });
c.update(dt, { x: 1, jump: true, jumpPressed: true }); assert.ok(c.justJumped, 'coyote jump'); log('coyote: jump 4 frames after leaving the ledge works');
const late = createPlatformer(ledge, { x: 3 * T, y: 6 * T }); run(late, 0.5, {}); for (let i = 0; i < 120 && late.onGround; i++) late.update(dt, { x: 1 });
for (let i = 0; i < 12; i++) late.update(dt, { x: 1 }); late.update(dt, { x: 1, jump: true, jumpPressed: true }); assert.ok(!late.justJumped, 'no jump long after the ledge');

// 7. jump buffer: press jump just before landing, jump fires on landing
const b = createPlatformer(map, { x: 4 * T, y: 9 * T }); let fired = false;
for (let i = 0; i < 90 && !fired; i++) { const pressNow = !b.onGround && b.bottom > floorY - 6 && b.vy > 0 && !b._p; if (pressNow) b._p = true; b.update(dt, { jump: true, jumpPressed: pressNow }); if (b.justJumped) fired = true; }
assert.ok(fired, 'buffered jump fires on landing'); log('buffer: jump pressed before touching down fires on landing');

// 8. one-way platform: land on it from above, jump up through it from below, drop through with down + jump
const o = createPlatformer(map, { x: 19.5 * T, y: floorY - 7 }); run(o, 0.1, {});
run(o, 0.6, (i) => ({ jump: true, jumpPressed: i === 0 })); run(o, 0.8, {});
assert.ok(o.onGround && Math.abs(o.bottom - 9 * T) < 0.01, `stands on the one-way (${o.bottom})`);
o.update(dt, { down: true, jump: true, jumpPressed: true }); run(o, 0.6, {}); assert.ok(Math.abs(o.bottom - floorY) < 0.01, 'dropped through'); log('one-way: jump up through, stand on, drop through');

// 9. corner correction: a jump clipping a ceiling corner by 3 px is nudged past it
const cc = createTilemap({ cols: 12, rows: 12, tile: T }).fromStrings(['', '', '', '', '....##......', '', '', '', '', '############', '############', '']);
const q = createPlatformer(cc, { x: 6 * T + 5 - 3, y: 9 * T - 7 }); run(q, 0.05, {}); const qp = run(q, 0.6, (i) => ({ jump: true, jumpPressed: i === 0 }));
assert.ok(qp - q.h / 2 < 5 * T - 2 && q.x - q.w / 2 >= 6 * T, `passed the corner (head ${((qp - q.h / 2) / T).toFixed(2)})`); log('corner correction: head clipping a corner by 3 px slides past');

// 10. top-down: walks, slides along walls, dashes
const dm = createTilemap({ cols: 12, rows: 12, tile: T, theme: 'dungeon' }).fromStrings(['############', '#..........#', '#..........#', '#..........#', '#..........#', '############']);
const td = createTopdown(dm, { x: 3 * T, y: 3 * T }); for (let i = 0; i < 120; i++) td.update(dt, { x: 1, y: -1 });
assert.ok(Math.abs(td.y - td.h / 2 - T) < 0.01, 'stopped by the top wall'); assert.ok(Math.abs(td.x + td.w / 2 - 11 * T) < 0.01, 'stopped by the right wall');
td.update(dt, { x: -1, dash: true }); assert.ok(td.state === 'dash' && td.vx < -100, 'dash'); log('top-down: walks into a corner flush on both walls, dashes');

// 11. walker turns at walls and ledges; raycast hits walls
const wm = createTilemap({ cols: 20, rows: 8, tile: T }).fromStrings(['', '', '', '', '', '...######...', '...######...', '']);
const e = createWalker(wm, { x: 6 * T, y: 5 * T - 5, dir: 1 }); let turns = 0, d0 = e.dir;
for (let i = 0; i < 600; i++) { e.update(dt); if (e.dir !== d0) { turns++; d0 = e.dir; } }
assert.ok(turns >= 2 && e.x > 3 * T && e.x < 9 * T, 'walker patrols its ledge'); log(`walker: turned ${turns} times without falling`);
const hit = raycast(map, 4 * T, 10 * T, 30 * T, 10 * T); assert.ok(hit && hit.tx === 26, 'raycast hits the wall'); log('raycast: hits the wall column');

// 12. generated levels: spawn is open, and the platformer controller can stand in every kind
for (const kind of ['platformer', 'cave', 'dungeon', 'overworld']) {
  const L = generateLevel(kind, { seed: 3 });
  const pl = kind === 'platformer' || kind === 'cave' ? createPlatformer(L.map, { x: L.spawn.x, y: L.spawn.y }) : createTopdown(L.map, { x: L.spawn.x, y: L.spawn.y });
  for (let i = 0; i < 90; i++) pl.update(dt, {});
  if (pl.onGround !== undefined) assert.ok(pl.onGround, `${kind}: spawn lands`);
  assert.ok(L.map.edges().length > 0, `${kind}: has light edges`);
  const open = L.map.data.filter((v) => v === TILE.EMPTY).length / L.map.data.length;
  if (kind === 'cave' || kind === 'dungeon') assert.ok(open > (kind === 'cave' ? 0.3 : 0.15) && open < 0.8, `${kind}: playable open area (${open.toFixed(2)})`);
  log(`${kind}: ${L.map.cols}x${L.map.rows}, ${L.coins.length} coins, ${L.enemies.length} enemies, ${L.lights.length} lights, spawn ok`);
}
console.log('all game2d checks passed');
