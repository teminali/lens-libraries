/**
 * lens-graphics/nav.js: grids, paths, flow fields, steering and crowds for any 2D or 3D game. Pure data in, data out: no three.js (only createNavDebug draws).
 *
 * Gives a walk grid (from a walkable test, a heightfield's slope or a list of colliders) with terrain costs; A* with diagonal moves and string-pulled paths; flow
 * fields to one or many goals that hundreds of agents share and that repair themselves locally when a cell is blocked or opened; a wouldBlock check (tower defence:
 * a tower may not seal the route); Reynolds steering; a crowd stepper with a spatial hash; and an attack-slot director (N attackers at once, the rest circle and wait).
 * All positions are plane points { x, y } (arrays [x, y] work too). In a 3D game the plane is the ground: pass { x: p.x, y: p.z } (toPlane(v3) does it).
 *
 *   import { createNavGrid, createAgents, createAttackDirector, steer } from 'lens-graphics/nav.js';
 *   const grid = createNavGrid({ width: 60, height: 40, cellSize: 1, origin: { x: -30, y: -20 }, walkable: (x, y) => !wallAt(x, y) });
 *   const path = grid.findPath({ x: -28, y: 0 }, { x: 28, y: 5 });       // [{x,y}, ...] smoothed corners, or null when unreachable
 *   const field = grid.flowField([{ x: 28, y: 0 }]);                      // one field, any number of agents: field.dirAt(p) -> unit {x,y}
 *   const crowd = createAgents({ grid, field });  for (let i = 0; i < 300; i++) crowd.add({ x: -28, y: i % 30 - 15 });
 *   if (!field.wouldBlock(cell, [spawnPoint])) grid.setBlocked(cell);     // a tower may not seal the path; the field repairs itself
 *   // every frame: crowd.step(dt); then draw crowd.agents (x, y, heading)
 *
 * createNavGrid({ width: 64, height: 64 (cells), cellSize: 1, origin: {x: 0, y: 0} (world corner of cell 0), walkable(x, y, cx, cy) -> bool | cost number (cell centre),
 *   heightAt(x, y) + maxSlope: 1 (rise over run; steeper cells blocked, slopes cost more), colliders: [{x, y, r} | {x, y, w, h} | {minX, minY, maxX, maxY}],
 *   agentRadius: 0 (colliders grow by it), clearance: 0.35 * cellSize (smoothed paths keep this far from blocked cells) })
 *   -> grid { width, height, cellSize, origin, cost (Float32Array: 0 blocked, 1 normal, >1 slower), version (bumps on every change),
 *     index(cx, cy), cellAt(p) -> index | -1, center(i, out?) -> {x, y}, isBlocked(c), setBlocked(c, on = true), setCost(c, cost), addCollider(shape) -> cells,
 *     findPath(a, b, { smooth: true, partial: false (null when unreachable; true walks to the closest reachable cell) }) -> [{x, y}] | null,
 *     lineOfSight(a, b, maxCost = Infinity) -> bool, connected(a, b), nearestWalkable(p) -> index | -1, flowField(goals, { maxDist }) -> field (cached per goal set),
 *     wouldBlock(cells, sources, goals) }       a cell argument c is an index, a point object, or an array of them (an array of numbers is a list of indices).
 *   field { goals, dist (Float64Array, cost to the nearest goal), dirAt(p, out?) -> unit {x, y} (0,0 at the goal or unreachable), distAt(p), reachable(p),
 *     wouldBlock(cells, sources?) -> true when blocking those cells cuts any source (default: any cell that can reach a goal now) off from every goal,
 *     setGoals(goals), update() (applies pending grid changes; dirAt calls it for you), rebuild() }
 * steer.<fn>(agent, ..., out?) -> steering force {x, y}: seek(a, t), flee(a, t, radius), arrive(a, t, slowRadius: 2), pursue(a, q, maxLead: 1), evade(a, q, maxLead),
 *   wander(a, dt, { distance: 2, radius: 1, jitter: 3, random }), separation(a, neighbours, radius), alignment(a, ns), cohesion(a, ns), avoid(a, circles, lookAhead: 2),
 *   avoidGrid(a, grid, lookAhead: 1.5), followPath(a, path, { radius, slow }) (keeps a.pathIndex, sets a.arrived), followField(a, field, slowRadius: 1).
 *   An agent is any { x, y, vx, vy, maxSpeed, maxForce }; add up weighted forces, cap at maxForce, v += f * dt.
 * createAgents({ grid, field, radius: 0.3, maxSpeed: 3, maxForce: 14, neighbourRadius: 1.2, collide: true (slide along blocked cells), world (a collide.js world,
 *   e.g. shell.world: each agent is a body in it, height 1.8, and moves through it swept; agent.solid = false leaves one out),
 *   weights: { goal: 1, separation: 1.8, alignment: 0, cohesion: 0, avoid: 1, wander: 0 }, steer(agent, force, crowd) (add your own force) })
 *   -> crowd { agents, add({ x, y, field?, path?, target?, ...yours }) -> agent, remove(agent), step(dt), neighbors(p, r, out = []), clear() }
 *   Each agent goes after its field (or crowd.field), else its path (re-planned when its next corner falls out of sight), else its target;
 *   agent.heading is its facing angle, agent.arrived turns true at the end.
 * createSpatialHash(cellSize) -> { build(items), query(x, y, r, out = []) }        (items: anything with x, y)
 * createAttackDirector({ maxAttackers: 2, attackRange: 1.4, waitRadius: 4.5, circleSpeed: 0.35 (rad/s), holdTime: 4 (s an attacker keeps its slot while others wait) })
 *   -> { join(enemy, target), leave(enemy), update(dt), role(enemy) -> 'attack' | 'wait' | null, spot(enemy, out?) -> {x, y} where to stand, attackers(target) -> count }
 * createNavDebug({ THREE, scene, grid, field, y: 0.06, heightAt, color: 0x3fd0ff }) -> { mesh, update(force) (redraws after a grid change), dispose() }: one flow arrow per reachable cell (3D, x/z ground).
 * toPlane(v3, out?) -> { x: v3.x, y: v3.z }.
 */

const S2 = Math.SQRT2;
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1], DL = [1, 1, 1, 1, S2, S2, S2, S2];
const px = (p) => (p.x !== undefined ? p.x : p[0]), py = (p) => (p.y !== undefined ? p.y : p[1]);
export const toPlane = (v, out = { x: 0, y: 0 }) => { out.x = v.x; out.y = v.z; return out; };

function makeHeap() {
  let ids = new Int32Array(1024), keys = new Float64Array(1024), n = 0;
  return {
    key: 0, get size() { return n; }, clear() { n = 0; },
    push(id, k) {
      if (n === ids.length) { const a = new Int32Array(n * 2); a.set(ids); ids = a; const b = new Float64Array(n * 2); b.set(keys); keys = b; }
      let i = n++;
      while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= k) break; ids[i] = ids[p]; keys[i] = keys[p]; i = p; }
      ids[i] = id; keys[i] = k;
    },
    pop() {
      const top = ids[0]; this.key = keys[0]; const id = ids[--n], k = keys[n]; let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && keys[c + 1] < keys[c]) c++; if (keys[c] >= k) break; ids[i] = ids[c]; keys[i] = keys[c]; i = c; }
      ids[i] = id; keys[i] = k; return top;
    },
  };
}

// ------------------------------------------------------------------------------------------------------------------------------------------------- grid
export function createNavGrid(opts = {}) {
  const W = opts.width ?? 64, H = opts.height ?? 64, cs = opts.cellSize ?? 1, N = W * H;
  const ox = opts.origin ? px(opts.origin) : 0, oy = opts.origin ? py(opts.origin) : 0;
  const clearance = opts.clearance ?? cs * 0.35;
  const cost = new Float32Array(N).fill(1);
  const heap = makeHeap(), queue = new Int32Array(N), mark = new Uint32Array(N); let markId = 0;
  const g = new Float64Array(N), parent = new Int32Array(N), seen = new Uint32Array(N), closed = new Uint32Array(N); let qid = 0;
  const comp = new Int32Array(N); let compVersion = -1;
  const log = []; let logBase = 0; // change log [cell, oldCost, newCost, ...] that flow fields replay
  const pathCache = new Map(), fields = new Map();
  const tmp = { x: 0, y: 0 };

  const index = (cx, cy) => (cx < 0 || cy < 0 || cx >= W || cy >= H ? -1 : cy * W + cx);
  const cellAt = (p) => index(Math.floor((px(p) - ox) / cs), Math.floor((py(p) - oy) / cs));
  const center = (i, out = { x: 0, y: 0 }) => { out.x = ox + ((i % W) + 0.5) * cs; out.y = oy + (((i / W) | 0) + 0.5) * cs; return out; };
  const cellsOf = (c, out = []) => {
    if (typeof c === 'number') out.push(c);
    else if (Array.isArray(c)) for (const x of c) cellsOf(x, out);
    else { const i = cellAt(c); if (i >= 0) out.push(i); }
    return out;
  };
  // can we step from cell c (cx, cy) in direction k? diagonals may not cut a blocked corner
  const canStep = (cx, cy, k) => {
    const nx = cx + DX[k], ny = cy + DY[k];
    if (nx < 0 || ny < 0 || nx >= W || ny >= H || !cost[ny * W + nx]) return false;
    return k < 4 || (cost[cy * W + nx] > 0 && cost[ny * W + cx] > 0);
  };

  // build the cost grid: walkable test, heightfield slope, colliders
  const { walkable, heightAt, maxSlope = 1, colliders, agentRadius = 0 } = opts;
  if (walkable || heightAt) for (let i = 0; i < N; i++) {
    center(i, tmp); let c = 1;
    if (walkable) { const v = walkable(tmp.x, tmp.y, i % W, (i / W) | 0); c = v === true ? 1 : !v || v === Infinity ? 0 : Math.max(1, v); }
    if (c && heightAt) {
      const e = cs * 0.5, gx = (heightAt(tmp.x + e, tmp.y) - heightAt(tmp.x - e, tmp.y)) / cs, gy = (heightAt(tmp.x, tmp.y + e) - heightAt(tmp.x, tmp.y - e)) / cs;
      const s = Math.hypot(gx, gy) / maxSlope; c = s > 1 ? 0 : c * (1 + 2 * s * s);
    }
    cost[i] = c;
  }
  const shapeCells = (s, out = []) => {
    const r = agentRadius;
    const minX = s.minX ?? (s.r !== undefined ? s.x - s.r : s.x - s.w / 2), maxX = s.maxX ?? (s.r !== undefined ? s.x + s.r : s.x + s.w / 2);
    const minY = s.minY ?? (s.r !== undefined ? s.y - s.r : s.y - s.h / 2), maxY = s.maxY ?? (s.r !== undefined ? s.y + s.r : s.y + s.h / 2);
    const x0 = Math.max(0, Math.floor((minX - r - ox) / cs)), x1 = Math.min(W - 1, Math.floor((maxX + r - ox) / cs));
    const y0 = Math.max(0, Math.floor((minY - r - oy) / cs)), y1 = Math.min(H - 1, Math.floor((maxY + r - oy) / cs));
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const x = ox + (cx + 0.5) * cs, y = oy + (cy + 0.5) * cs;
      const inside = s.r !== undefined ? Math.hypot(x - s.x, y - s.y) <= s.r + r : x >= minX - r && x <= maxX + r && y >= minY - r && y <= maxY + r;
      if (inside) out.push(cy * W + cx);
    }
    return out;
  };
  if (colliders) for (const s of colliders) for (const i of shapeCells(s)) cost[i] = 0;

  const change = (i, v) => {
    const old = cost[i]; if (old === v) return;
    cost[i] = v; log.push(i, old, v);
    if (log.length > 12288) { log.splice(0, 6144); logBase += 2048; }
    grid.version++;
  };

  // A* over cells; true when t was reached (or, for partial, the closest cell lands in `best`)
  let best = -1;
  function astar(s, t) {
    qid++; heap.clear(); const tx = t % W, ty = (t / W) | 0;
    const h = (c) => { const dx = Math.abs((c % W) - tx), dy = Math.abs(((c / W) | 0) - ty); return (dx > dy ? dx - dy + S2 * dy : dy - dx + S2 * dx) * 1.0000001; };
    g[s] = 0; seen[s] = qid; parent[s] = -1; heap.push(s, h(s)); best = s; let bestH = Infinity;
    while (heap.size) {
      const c = heap.pop(); if (closed[c] === qid) continue; closed[c] = qid;
      if (c === t) return true;
      const hc = heap.key - g[c]; if (hc < bestH) { bestH = hc; best = c; }
      const cx = c % W, cy = (c / W) | 0;
      for (let k = 0; k < 8; k++) {
        if (!canStep(cx, cy, k)) continue;
        const n = c + DY[k] * W + DX[k]; if (closed[n] === qid) continue;
        const ng = g[c] + DL[k] * (cost[c] + cost[n]) * 0.5;
        if (seen[n] !== qid || ng < g[n]) { seen[n] = qid; g[n] = ng; parent[n] = c; heap.push(n, ng + h(n)); }
      }
    }
    return false;
  }

  // grid ray (Amanatides-Woo); a ray through a corner needs both side cells open; cells dearer than maxCost block it
  const open = (cx, cy, maxCost) => { if (cx < 0 || cy < 0 || cx >= W || cy >= H) return false; const c = cost[cy * W + cx]; return c > 0 && c <= maxCost; };
  function ray(ax, ay, bx, by, maxCost) {
    const x = (ax - ox) / cs, y = (ay - oy) / cs, ex = (bx - ox) / cs, ey = (by - oy) / cs;
    let cx = Math.floor(x), cy = Math.floor(y); const tx = Math.floor(ex), ty = Math.floor(ey);
    if (!open(cx, cy, maxCost)) return false;
    const dx = ex - x, dy = ey - y, sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    const tdx = dx ? Math.abs(1 / dx) : Infinity, tdy = dy ? Math.abs(1 / dy) : Infinity;
    let tmx = dx ? (sx > 0 ? cx + 1 - x : x - cx) * tdx : Infinity, tmy = dy ? (sy > 0 ? cy + 1 - y : y - cy) * tdy : Infinity;
    for (let guard = W + H + 4; (cx !== tx || cy !== ty) && guard > 0; guard--) {
      if (Math.min(tmx, tmy) > 1 + 1e-9) break; // the segment ends inside this cell (rounding)
      if (Math.abs(tmx - tmy) < 1e-9) { if (!open(cx + sx, cy, maxCost) || !open(cx, cy + sy, maxCost)) return false; cx += sx; cy += sy; tmx += tdx; tmy += tdy; }
      else if (tmx < tmy) { cx += sx; tmx += tdx; } else { cy += sy; tmy += tdy; }
      if (!open(cx, cy, maxCost)) return false;
    }
    return open(tx, ty, maxCost);
  }
  // a fat ray for path smoothing: the centre line plus two lines `clearance` to each side
  function wideRay(a, b, maxCost) {
    if (!ray(a.x, a.y, b.x, b.y, maxCost)) return false;
    if (!clearance) return true;
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l * clearance, ny = dx / l * clearance;
    return ray(a.x + nx, a.y + ny, b.x + nx, b.y + ny, maxCost) && ray(a.x - nx, a.y - ny, b.x - nx, b.y - ny, maxCost);
  }

  function components() {
    if (compVersion === grid.version) return comp;
    comp.fill(-1); let label = 0;
    for (let s = 0; s < N; s++) {
      if (!cost[s] || comp[s] >= 0) continue;
      let qh = 0, qt = 0; queue[qt++] = s; comp[s] = label;
      while (qh < qt) { const c = queue[qh++], cx = c % W, cy = (c / W) | 0; for (let k = 0; k < 4; k++) if (canStep(cx, cy, k)) { const n = c + DY[k] * W + DX[k]; if (comp[n] < 0) { comp[n] = label; queue[qt++] = n; } } }
      label++;
    }
    compVersion = grid.version; return comp;
  }

  function nearestWalkable(p) {
    let i = typeof p === 'number' ? p : cellAt(p);
    if (i < 0) { const cx = Math.min(W - 1, Math.max(0, Math.floor((px(p) - ox) / cs))), cy = Math.min(H - 1, Math.max(0, Math.floor((py(p) - oy) / cs))); i = cy * W + cx; }
    if (cost[i]) return i;
    const cx = i % W, cy = (i / W) | 0;
    for (let r = 1; r < Math.max(W, H); r++) {
      let bestI = -1, bestD = Infinity;
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
        if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
        const j = index(x, y); if (j >= 0 && cost[j]) { const d = (x - cx) ** 2 + (y - cy) ** 2; if (d < bestD) { bestD = d; bestI = j; } }
      }
      if (bestI >= 0) return bestI;
    }
    return -1;
  }

  // ------------------------------------------------------------------------------------------------------------------------------------- flow field
  function makeField(goalSpec, fopts = {}) {
    const dist = new Float64Array(N), next = new Int32Array(N), isGoal = new Uint8Array(N);
    let goals = [], seenAt = 0;
    const field = { dist, next, get goals() { return goals; } };
    const run = () => {
      while (heap.size) {
        const c = heap.pop(), d = heap.key; if (d > dist[c]) continue;
        if (fopts.maxDist && d > fopts.maxDist) continue;
        const cx = c % W, cy = (c / W) | 0;
        for (let k = 0; k < 8; k++) {
          if (!canStep(cx, cy, k)) continue;
          const n = c + DY[k] * W + DX[k], nd = d + DL[k] * (cost[c] + cost[n]) * 0.5;
          if (nd < dist[n] - 1e-9) { dist[n] = nd; next[n] = c; heap.push(n, nd); }
        }
      }
    };
    field.rebuild = () => {
      dist.fill(Infinity); next.fill(-1); heap.clear();
      for (const i of goals) if (cost[i]) { dist[i] = 0; heap.push(i, 0); }
      run(); seenAt = grid.version;
    };
    field.setGoals = (gs) => { isGoal.fill(0); goals = [...new Set(cellsOf(gs))]; for (const i of goals) isGoal[i] = 1; field.goalPoints = (Array.isArray(gs) ? gs : [gs]); field.rebuild(); return field; };

    // every cell whose route runs through `seeds` (their subtrees in the route tree), seeds included; lands in queue[0..count), marked with markId
    const affected = (seeds) => {
      markId++; let qt = 0;
      const add = (i) => { if (mark[i] !== markId) { mark[i] = markId; queue[qt++] = i; } };
      for (const c of seeds) {
        add(c); const cx = c % W, cy = (c / W) | 0;
        for (let k = 0; k < 8; k++) { // neighbours whose diagonal step cuts the corner of c
          const nx = cx + DX[k], ny = cy + DY[k]; const n = index(nx, ny); if (n < 0) continue;
          const m = next[n]; if (m < 0) continue; const mx = m % W, my = (m / W) | 0;
          if (mx !== nx && my !== ny && ((mx === cx && ny === cy) || (nx === cx && my === cy))) add(n);
        }
      }
      for (let qh = 0; qh < qt; qh++) {
        const x = queue[qh], cx = x % W, cy = (x / W) | 0;
        for (let k = 0; k < 8; k++) { const n = index(cx + DX[k], cy + DY[k]); if (n >= 0 && next[n] === x) add(n); }
      }
      return qt;
    };
    const applyChange = (c, oldC, newC) => {
      heap.clear();
      if (newC === 0 || (oldC !== 0 && newC > oldC)) { // dearer or blocked: forget the routes through c, refill them from their border
        const count = affected([c]);
        for (let q = 0; q < count; q++) { const x = queue[q]; dist[x] = Infinity; next[x] = -1; }
        for (let q = 0; q < count; q++) {
          const x = queue[q];
          if (isGoal[x] && cost[x]) { dist[x] = 0; heap.push(x, 0); continue; }
          const cx = x % W, cy = (x / W) | 0;
          for (let k = 0; k < 8; k++) { const n = index(cx + DX[k], cy + DY[k]); if (n >= 0 && mark[n] !== markId && dist[n] < Infinity) heap.push(n, dist[n]); }
        }
      } else { // cheaper or opened: relax outward from c and its neighbours
        if (isGoal[c] && cost[c]) { dist[c] = 0; next[c] = -1; }
        heap.push(c, dist[c]); const cx = c % W, cy = (c / W) | 0;
        for (let k = 0; k < 8; k++) { const n = index(cx + DX[k], cy + DY[k]); if (n >= 0 && dist[n] < Infinity) heap.push(n, dist[n]); }
      }
      run();
    };
    field.update = () => {
      if (seenAt === grid.version) return field;
      const from = (seenAt - logBase) * 3;
      if (from < 0 || grid.version - seenAt > 48) return field.rebuild(), field;
      for (let k = from; k < log.length; k += 3) applyChange(log[k], log[k + 1], log[k + 2]);
      seenAt = grid.version; return field;
    };

    const dirOf = (i, p, o) => { // unit direction out of cell i (toward the goal point inside a goal cell)
      const m = next[i];
      if (m >= 0) { const dx = (m % W) - (i % W), dy = ((m / W) | 0) - ((i / W) | 0), l = dx && dy ? S2 : 1; o.x = dx / l; o.y = dy / l; return true; }
      if (!isGoal[i] || !cost[i]) return false;
      center(i, o); o.x -= px(p); o.y -= py(p); const l = Math.hypot(o.x, o.y); if (l < 0.05 * cs) { o.x = o.y = 0; return true; } o.x /= l; o.y /= l; return true;
    };
    const d4 = { x: 0, y: 0 };
    field.dirAt = (p, out = { x: 0, y: 0 }) => {
      field.update();
      const gx = (px(p) - ox) / cs - 0.5, gy = (py(p) - oy) / cs - 0.5, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
      const own = cellAt(p); let sx = 0, sy = 0;
      if (own >= 0 && isGoal[own]) { dirOf(own, p, out); return out; }
      for (let j = 0; j < 4; j++) {
        const i = index(x0 + (j & 1), y0 + (j >> 1)); if (i < 0 || !cost[i] || dist[i] === Infinity) continue;
        const w = ((j & 1) ? fx : 1 - fx) * ((j >> 1) ? fy : 1 - fy);
        if (dirOf(i, p, d4)) { sx += d4.x * w; sy += d4.y * w; }
      }
      let l = Math.hypot(sx, sy);
      if (l < 0.3 && own >= 0 && dist[own] < Infinity && dirOf(own, p, d4)) { sx = d4.x; sy = d4.y; l = Math.hypot(sx, sy); } // a ridge between two routes: trust our own cell
      if (l < 1e-6) { out.x = out.y = 0; return out; }
      out.x = sx / l; out.y = sy / l; return out;
    };
    field.distAt = (p) => { field.update(); const i = cellAt(p); return i < 0 ? Infinity : dist[i]; };
    field.reachable = (p) => field.distAt(p) < Infinity;
    field.wouldBlock = (cells, sources) => {
      field.update();
      const ban = cellsOf(cells).filter((i) => cost[i] > 0); if (!ban.length) return false;
      const count = affected(ban); const hit = markId;
      let need = 0; markId++; const needId = markId;
      if (sources) {
        for (const s of cellsOf(sources)) {
          if (ban.includes(s)) return true;       // building on the spawn itself
          if (mark[s] === hit && dist[s] < Infinity) { mark[s] = needId; need++; }
        }
      } else for (let q = 0; q < count; q++) { const x = queue[q]; if (!ban.includes(x) && dist[x] < Infinity) { mark[x] = needId; need++; } }
      if (!need) return false;
      // the needed cells are marked needId; flood from the goals around the banned cells (4-neighbour reach equals 8-neighbour reach without corner cuts)
      const saved = ban.map((i) => cost[i]); for (const i of ban) cost[i] = 0;
      qid++; let qh = 0, qt = 0, reached = 0;
      for (const gI of goals) if (cost[gI] && seen[gI] !== qid) { seen[gI] = qid; queue[qt++] = gI; if (mark[gI] === needId) reached++; }
      while (qh < qt && reached < need) {
        const c = queue[qh++], cx = c % W, cy = (c / W) | 0;
        for (let k = 0; k < 4; k++) if (canStep(cx, cy, k)) { const n = c + DY[k] * W + DX[k]; if (seen[n] !== qid) { seen[n] = qid; queue[qt++] = n; if (mark[n] === needId) reached++; } }
      }
      ban.forEach((i, k) => { cost[i] = saved[k]; });
      return reached < need;
    };
    return field.setGoals(goalSpec);
  }

  const grid = {
    width: W, height: H, cellSize: cs, origin: { x: ox, y: oy }, cost, version: 0,
    index, cellAt, center,
    isBlocked: (c) => { const i = typeof c === 'number' ? c : cellAt(c); return i < 0 || !cost[i]; },
    setBlocked(c, on = true) { for (const i of cellsOf(c)) change(i, on ? 0 : 1); return grid; },
    setCost(c, v) { for (const i of cellsOf(c)) change(i, v > 0 && v !== Infinity ? Math.max(1, v) : 0); return grid; },
    addCollider(s) { const cells = shapeCells(s); for (const i of cells) change(i, 0); return cells; },
    lineOfSight: (a, b, maxCost = Infinity) => ray(px(a), py(a), px(b), py(b), maxCost),
    connected(a, b) { const c = components(), i = typeof a === 'number' ? a : cellAt(a), j = typeof b === 'number' ? b : cellAt(b); return i >= 0 && j >= 0 && c[i] >= 0 && c[i] === c[j]; },
    nearestWalkable,
    findPath(a, b, { smooth = true, partial = false } = {}) {
      const s = nearestWalkable(a); let t = cellAt(b); if (s < 0) return null;
      if (t < 0 || !cost[t]) { if (!partial) return null; t = nearestWalkable(b); if (t < 0) return null; }
      const key = s * N + t; let cells = pathCache.get(key);
      if (!cells || cells.version !== grid.version) {
        cells = [];
        const comps = components(); const reach = comps[s] === comps[t];
        if (!reach && !partial) return null;
        const found = reach && astar(s, t);
        if (!found && !partial) return null;
        for (let c = found ? t : (astar(s, t), best); c >= 0; c = parent[c]) cells.push(c);
        cells.reverse(); cells.version = grid.version; cells.end = found;
        pathCache.set(key, cells); if (pathCache.size > 512) pathCache.delete(pathCache.keys().next().value);
      }
      if (!cells.end && !partial) return null;
      const pts = cells.map((c) => center(c));
      pts[0] = { x: px(a), y: py(a) };
      if (cells.end) { if (cells.length > 1) pts[pts.length - 1] = { x: px(b), y: py(b) }; else pts.push({ x: px(b), y: py(b) }); }
      if (!smooth || pts.length < 3) return pts;
      // string pulling: from each anchor, run as far as a fat ray reaches without crossing dearer ground than the path itself walked
      const out = [pts[0]]; let i = 0;
      while (i < pts.length - 1) {
        let j = i + 1, maxC = Math.max(cost[cells[i]], cost[cells[j]]);
        while (j + 1 < pts.length) { const m = Math.max(maxC, cost[cells[Math.min(j + 1, cells.length - 1)]]); if (!wideRay(pts[i], pts[j + 1], m)) break; maxC = m; j++; }
        out.push(pts[j]); i = j;
      }
      return out;
    },
    flowField(goals, fopts = {}) {
      const cells = [...new Set(cellsOf(goals))].sort((x, y) => x - y), key = cells.join(',') + '|' + (fopts.maxDist || '');
      let f = fields.get(key);
      if (!f) { f = makeField(goals, fopts); fields.set(key, f); if (fields.size > 16) fields.delete(fields.keys().next().value); }
      return f.update();
    },
    wouldBlock: (cells, sources, goals) => grid.flowField(goals).wouldBlock(cells, sources),
  };
  return grid;
}

// ------------------------------------------------------------------------------------------------------------------------------------------- steering
const set = (o, x, y) => { o.x = x; o.y = y; return o; };
const sp = (a) => Math.hypot(a.vx || 0, a.vy || 0);
const seekXY = (a, x, y, out, speed = a.maxSpeed) => { const dx = x - a.x, dy = y - a.y, l = Math.hypot(dx, dy); if (l < 1e-9) return set(out, -(a.vx || 0), -(a.vy || 0)); return set(out, dx / l * speed - (a.vx || 0), dy / l * speed - (a.vy || 0)); };
const P = { x: 0, y: 0 };
export const steer = {
  seek: (a, t, out = { x: 0, y: 0 }) => seekXY(a, px(t), py(t), out),
  flee(a, t, radius = Infinity, out = { x: 0, y: 0 }) {
    const dx = a.x - px(t), dy = a.y - py(t), l = Math.hypot(dx, dy); if (l > radius) return set(out, 0, 0);
    return l < 1e-9 ? set(out, a.maxSpeed, 0) : set(out, dx / l * a.maxSpeed - (a.vx || 0), dy / l * a.maxSpeed - (a.vy || 0));
  },
  arrive(a, t, slowRadius = 2, out = { x: 0, y: 0 }) { const l = Math.hypot(px(t) - a.x, py(t) - a.y); return seekXY(a, px(t), py(t), out, a.maxSpeed * Math.min(1, l / slowRadius)); },
  pursue(a, q, maxLead = 1, out = { x: 0, y: 0 }) {
    const l = Math.hypot(q.x - a.x, q.y - a.y), T = Math.min(maxLead, l / (a.maxSpeed + sp(q) || 1));
    return seekXY(a, q.x + (q.vx || 0) * T, q.y + (q.vy || 0) * T, out);
  },
  evade(a, q, maxLead = 1, out = { x: 0, y: 0 }) {
    const l = Math.hypot(q.x - a.x, q.y - a.y), T = Math.min(maxLead, l / (a.maxSpeed + sp(q) || 1));
    return steer.flee(a, set(P, q.x + (q.vx || 0) * T, q.y + (q.vy || 0) * T), Infinity, out);
  },
  wander(a, dt, { distance = 2, radius = 1, jitter = 3, random = Math.random } = {}, out = { x: 0, y: 0 }) {
    a.wanderAngle = (a.wanderAngle ?? random() * 6.283) + (random() - 0.5) * 2 * jitter * dt;
    const h = sp(a) > 0.05 ? Math.atan2(a.vy, a.vx) : (a.heading || 0);
    return seekXY(a, a.x + Math.cos(h) * distance + Math.cos(a.wanderAngle) * radius, a.y + Math.sin(h) * distance + Math.sin(a.wanderAngle) * radius, out);
  },
  separation(a, ns, radius = 1, out = { x: 0, y: 0 }) {
    let sx = 0, sy = 0;
    for (const n of ns) { if (n === a) continue; const dx = a.x - n.x, dy = a.y - n.y, d = Math.hypot(dx, dy); if (d >= radius) continue; if (d < 1e-6) { sx += Math.random() - 0.5; continue; } const w = (1 - d / radius) / d; sx += dx * w; sy += dy * w; }
    return set(out, sx * a.maxSpeed, sy * a.maxSpeed);
  },
  alignment(a, ns, out = { x: 0, y: 0 }) { let vx = 0, vy = 0, c = 0; for (const n of ns) if (n !== a) { vx += n.vx || 0; vy += n.vy || 0; c++; } return c ? set(out, vx / c - (a.vx || 0), vy / c - (a.vy || 0)) : set(out, 0, 0); },
  cohesion(a, ns, out = { x: 0, y: 0 }) { let x = 0, y = 0, c = 0; for (const n of ns) if (n !== a) { x += n.x; y += n.y; c++; } return c ? seekXY(a, x / c, y / c, out) : set(out, 0, 0); },
  avoid(a, circles, lookAhead = 2, out = { x: 0, y: 0 }) {
    const s = sp(a); if (s < 1e-3) return set(out, 0, 0);
    const fx = a.vx / s, fy = a.vy / s, reach = lookAhead * s / a.maxSpeed + (a.radius || 0); let bestT = Infinity, bx = 0, by = 0;
    for (const c of circles) {
      const dx = c.x - a.x, dy = c.y - a.y, t = dx * fx + dy * fy; if (t < 0 || t > reach + c.r) continue;
      const lat = dx * -fy + dy * fx, rr = c.r + (a.radius || 0); if (Math.abs(lat) > rr || t >= bestT) continue;
      bestT = t; const push = (1 - t / (reach + c.r)) * a.maxSpeed * 2, side = lat > 0 ? -1 : 1; bx = -fy * side * push; by = fx * side * push;
    }
    return set(out, bx, by);
  },
  avoidGrid(a, grid, lookAhead = 1.5, out = { x: 0, y: 0 }) {
    const s = sp(a); if (s < 1e-3) return set(out, 0, 0);
    const h = Math.atan2(a.vy, a.vx); let fx = 0, fy = 0;
    for (const [ang, len] of FEELERS) {
      const L = lookAhead * len * (0.4 + 0.6 * s / a.maxSpeed), x = a.x + Math.cos(h + ang) * L, y = a.y + Math.sin(h + ang) * L, i = grid.cellAt(set(P, x, y));
      if (i >= 0 && grid.cost[i]) continue;
      if (i >= 0) grid.center(i, P); else set(P, x, y);
      const dx = a.x - P.x, dy = a.y - P.y, d = Math.hypot(dx, dy) || 1, w = a.maxSpeed / len; fx += dx / d * w; fy += dy / d * w;
      const side = ang > 0 ? -1 : ang < 0 ? 1 : 0; fx -= Math.sin(h) * side * w * 0.5; fy += Math.cos(h) * side * w * 0.5; // and turn away from the side that touched
    }
    return set(out, fx, fy);
  },
  followPath(a, path, { radius = 0.6, slow = 1.5 } = {}, out = { x: 0, y: 0 }) {
    if (!path || !path.length) { a.arrived = true; return set(out, -(a.vx || 0), -(a.vy || 0)); }
    let i = a.pathIndex ?? 1; if (a._followed !== path) { i = 1; a._followed = path; } // a new path starts over
    while (i < path.length - 1 && Math.hypot(path[i].x - a.x, path[i].y - a.y) < radius) i++;
    a.pathIndex = Math.min(i, path.length - 1); const t = path[a.pathIndex];
    if (a.pathIndex === path.length - 1) { a.arrived = Math.hypot(t.x - a.x, t.y - a.y) < radius * 0.5; return steer.arrive(a, t, slow, out); }
    a.arrived = false; return seekXY(a, t.x, t.y, out);
  },
  followField(a, field, slowRadius = 1, out = { x: 0, y: 0 }) {
    field.dirAt(a, P); const d = field.distAt(a);
    const speed = a.maxSpeed * (d < slowRadius ? Math.max(0.15, d / slowRadius) : 1);
    a.arrived = P.x === 0 && P.y === 0 && d < Infinity;
    return set(out, P.x * speed - (a.vx || 0), P.y * speed - (a.vy || 0));
  },
};
const FEELERS = [[0, 1], [0.6, 0.6], [-0.6, 0.6]];

// ------------------------------------------------------------------------------------------------------------------------------------- spatial hash
export function createSpatialHash(cellSize = 2) {
  const M = 4096, start = new Int32Array(M + 1), fill = new Int32Array(M); let ids = new Int32Array(256), list = [];
  const key = (ix, iy) => (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663)) & (M - 1);
  return {
    build(items) {
      list = items; if (ids.length < items.length) ids = new Int32Array(items.length * 2);
      start.fill(0);
      for (let i = 0; i < items.length; i++) start[key(Math.floor(items[i].x / cellSize), Math.floor(items[i].y / cellSize)) + 1]++;
      for (let k = 0; k < M; k++) start[k + 1] += start[k];
      fill.set(start.subarray(0, M));
      for (let i = 0; i < items.length; i++) ids[fill[key(Math.floor(items[i].x / cellSize), Math.floor(items[i].y / cellSize))]++] = i;
    },
    query(x, y, r, out = []) {
      out.length = 0; const x0 = Math.floor((x - r) / cellSize), x1 = Math.floor((x + r) / cellSize), y0 = Math.floor((y - r) / cellSize), y1 = Math.floor((y + r) / cellSize), r2 = r * r;
      for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
        const k = key(ix, iy);
        for (let j = start[k]; j < start[k + 1]; j++) { const it = list[ids[j]]; const dx = it.x - x, dy = it.y - y; if (dx * dx + dy * dy <= r2 && !out.includes(it)) out.push(it); }
      }
      return out;
    },
  };
}

// --------------------------------------------------------------------------------------------------------------------------------------------- crowd
export function createAgents(opts = {}) {
  const o = { radius: 0.3, maxSpeed: 3, maxForce: 14, neighbourRadius: 1.2, collide: true, height: 1.8, ...opts };
  const W = o.world && o.world.move ? o.world : null, wp = { x: 0, y: 0, z: 0 }, wv = { x: 0, y: 0, z: 0 }, wo = { self: null, velocity: wv };
  const w = { goal: 1, separation: 1.8, alignment: 0, cohesion: 0, avoid: 1, wander: 0, ...opts.weights };
  const hash = createSpatialHash(o.neighbourRadius), ns = [], f = { x: 0, y: 0 }, t = { x: 0, y: 0 }, q = { x: 0, y: 0 };
  let nextId = 1;
  const acc = (v, s) => { f.x += v.x * s; f.y += v.y * s; };
  const crowd = {
    agents: [], field: o.field || null, grid: o.grid || null,
    add(props = {}) {
      const a = { id: nextId++, x: 0, y: 0, vx: 0, vy: 0, heading: 0, radius: o.radius, maxSpeed: o.maxSpeed, maxForce: o.maxForce, arrived: false, ...props }; crowd.agents.push(a);
      if (W) { a.body = { get x() { return a.x; }, get z() { return a.y; }, get radius() { return a.radius; }, height: o.height, get active() { return a.solid !== false; } }; a.bodyHandle = W.add(a.body, { body: true, tag: 'agent' }); }
      return a;
    },
    remove(a) { const i = crowd.agents.indexOf(a); if (i >= 0) crowd.agents.splice(i, 1); if (a.bodyHandle) { W.remove(a.bodyHandle); a.bodyHandle = null; } },
    clear() { crowd.agents.length = 0; },
    neighbors: (p, r, out = []) => hash.query(px(p), py(p), r, out),
    step(dt) {
      const list = crowd.agents, grid = crowd.grid; hash.build(list);
      for (const a of list) {
        f.x = f.y = 0;
        const field = a.field || (a.path || a.target ? null : crowd.field);
        if (field) acc(steer.followField(a, field, 1, t), w.goal);
        else if (a.path) {
          // pushed off the line (crowding, a new block): when the next corner falls out of sight, plan again from here (at most every 0.4 s)
          if (grid && (a._replan = (a._replan || 0) - dt) <= 0 && a.pathIndex && !grid.lineOfSight(a, a.path[a.pathIndex])) {
            a._replan = 0.4; const end = a.path[a.path.length - 1], np = grid.findPath(a, end); if (np) a.path = np;
          }
          acc(steer.followPath(a, a.path, { radius: grid ? grid.cellSize * 0.7 : 0.6 }, t), w.goal);
        }
        else if (a.target) acc(steer.arrive(a, a.target, 1.5, t), w.goal);
        if (w.separation || w.alignment || w.cohesion) {
          hash.query(a.x, a.y, o.neighbourRadius, ns);
          if (w.separation) acc(steer.separation(a, ns, (a.radius + o.radius) * 1.6, t), w.separation);
          if (w.alignment) acc(steer.alignment(a, ns, t), w.alignment);
          if (w.cohesion) acc(steer.cohesion(a, ns, t), w.cohesion);
        }
        if (w.wander) acc(steer.wander(a, dt, {}, t), w.wander);
        if (w.avoid && grid) acc(steer.avoidGrid(a, grid, 1.2, t), w.avoid);
        if (o.steer) o.steer(a, f, crowd);
        const fl = Math.hypot(f.x, f.y); if (fl > a.maxForce) { f.x *= a.maxForce / fl; f.y *= a.maxForce / fl; }
        a.fx = f.x; a.fy = f.y;
      }
      for (const a of list) {
        a.vx += a.fx * dt; a.vy += a.fy * dt;
        const s = Math.hypot(a.vx, a.vy); if (s > a.maxSpeed) { a.vx *= a.maxSpeed / s; a.vy *= a.maxSpeed / s; }
        let nx = a.x + a.vx * dt, ny = a.y + a.vy * dt;
        if (o.collide && grid) { // slide: drop the velocity part that would put our edge into a blocked cell
          const r = a.radius * 0.8;
          if (blockedAt(grid, nx + Math.sign(a.vx) * r, a.y, q)) { nx = a.x; a.vx = 0; }
          if (blockedAt(grid, nx, ny + Math.sign(a.vy) * r, q)) { ny = a.y; a.vy = 0; }
          if (blockedAt(grid, nx, ny, q)) { nx = a.x; ny = a.y; }
        }
        if (W) { // the collision world: walls, trunks, heroes, animals and other agents are never passed into (a swept move)
          wp.x = a.x; wp.z = a.y; wp.y = W.heightAt ? W.heightAt(a.x, a.y) : 0; wv.x = a.vx; wv.z = a.vy; wo.self = a.body;
          W.move(wp, nx - a.x, ny - a.y, a.radius, o.height, wo); nx = wp.x; ny = wp.z; a.vx = wv.x; a.vy = wv.z;
        }
        a.x = nx; a.y = ny;
        if (s > 0.05) a.heading = Math.atan2(a.vy, a.vx);
      }
    },
  };
  return crowd;
}
const blockedAt = (grid, x, y, q) => { q.x = x; q.y = y; const i = grid.cellAt(q); return i < 0 || !grid.cost[i]; };

// ---------------------------------------------------------------------------------------------------------------------------------- attack director
export function createAttackDirector(opts = {}) {
  const o = { maxAttackers: 2, attackRange: 1.4, waitRadius: 4.5, circleSpeed: 0.35, holdTime: 4, ...opts };
  const recs = new Map(); let time = 0;
  const group = (target) => { const g = []; for (const r of recs.values()) if (r.target === target) g.push(r); return g; };
  const d2 = (r) => (r.enemy.x - r.target.x) ** 2 + (r.enemy.y - r.target.y) ** 2;
  const dir = {
    join(enemy, target) { const r = recs.get(enemy); if (r && r.target === target) return; recs.set(enemy, { enemy, target, role: 'wait', since: time, angle: Math.atan2(enemy.y - target.y, enemy.x - target.x) }); },
    leave(enemy) { recs.delete(enemy); },
    update(dt) {
      time += dt;
      const targets = new Set(); for (const r of recs.values()) targets.add(r.target);
      for (const target of targets) {
        const g = group(target), att = g.filter((r) => r.role === 'attack'), wait = g.filter((r) => r.role === 'wait').sort((a, b) => d2(a) - d2(b));
        // rotate: an attacker that held its slot long enough gives it back when someone is waiting
        for (const r of [...att]) if (att.length > o.maxAttackers || (wait.length && time - r.since > o.holdTime)) { r.role = 'wait'; r.since = time; att.splice(att.indexOf(r), 1); wait.push(r); }
        while (att.length < o.maxAttackers && wait.length) { const r = wait.shift(); r.role = 'attack'; r.since = time; att.push(r); }
        // waiters spread evenly on a ring in the order they already stand, the ring phase fitted to where they are, each slot a little ahead so they circle
        for (const r of g) r.angle = Math.atan2(r.enemy.y - target.y, r.enemy.x - target.x);
        wait.sort((a, b) => a.angle - b.angle);
        const step = Math.PI * 2 / Math.max(1, wait.length); let sx = 0, sy = 0;
        wait.forEach((r, i) => { sx += Math.cos(r.angle - i * step); sy += Math.sin(r.angle - i * step); });
        const phase = Math.atan2(sy, sx) + o.circleSpeed; wait.forEach((r, i) => { r.slot = phase + i * step; });
        for (const r of att) r.slot = r.angle;
      }
    },
    role: (enemy) => recs.get(enemy)?.role ?? null,
    spot(enemy, out = { x: 0, y: 0 }) {
      const r = recs.get(enemy); if (!r) return set(out, enemy.x, enemy.y);
      const rad = r.role === 'attack' ? o.attackRange * 0.8 : o.waitRadius, a = r.slot ?? r.angle;
      return set(out, r.target.x + Math.cos(a) * rad, r.target.y + Math.sin(a) * rad);
    },
    attackers: (target) => { let n = 0; for (const r of recs.values()) if (r.target === target && r.role === 'attack') n++; return n; },
  };
  return dir;
}

// ---------------------------------------------------------------------------------------------------------------------- debug draw (three.js, optional)
export function createNavDebug({ THREE, scene, grid, field, y = 0.06, heightAt = null, color = 0x3fd0ff }) {
  const W = grid.width, H = grid.height, cs = grid.cellSize;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0.38, 0, 0, -0.3, 0, 0.2, -0.3, 0, -0.2].map((v) => v * cs), 3)); geo.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.75, depthWrite: false }), W * H);
  mesh.frustumCulled = false; scene.add(mesh);
  const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = { x: 0, y: 0 }, d = { x: 0, y: 0 };
  let ver = -1;
  const dbg = {
    mesh,
    update(force = false) {
      field.update(); if (!force && ver === grid.version) return; ver = grid.version;
      let n = 0;
      for (let i = 0; i < W * H; i++) {
        if (!grid.cost[i] || field.dist[i] === Infinity || field.next[i] < 0) continue;
        grid.center(i, c); field.dirAt(c, d);
        pos.set(c.x, (heightAt ? heightAt(c.x, c.y) : 0) + y, c.y); qt.setFromAxisAngle(up, -Math.atan2(d.y, d.x));
        mesh.setMatrixAt(n++, m.compose(pos, qt, one));
      }
      mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() { scene.remove(mesh); geo.dispose(); mesh.material.dispose(); mesh.dispose?.(); },
  };
  dbg.update(); return dbg;
}
