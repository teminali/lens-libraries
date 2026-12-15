/**
 * lens-graphics/gameplay.js: the game systems most games re-write, as plain data with events. No DOM, no three.js: works for 2D and 3D, in node too.
 *
 * Inventory (stacks, slots, weight, drag-and-drop by slot index), crafting, currencies and a shop, upgrade trees, a roguelike draft (pick 1 of 3 by rarity),
 * quests with steps and HUD lines, pickups with a magnet, timed power-ups, checkpoints, score with combo and multiplier, and achievements. Every system has
 * on(event, fn) (returns an unsubscribe; 'change' fires after any change, '*' gets every event as (name, ...args)), toJSON() and load(json), so one call
 * saves them all through game.js createSave.
 *
 *   import { createInventory, createCrafting, createWallet, createDraft, createScore, createQuests, persist } from 'lens-graphics/gameplay.js';
 *   import { createSave, createRng } from 'lens-graphics/game.js';
 *   const inv = createInventory({ items: { wood: { stack: 20, weight: 1 }, plank: { stack: 50 }, sword: { stack: 1, weight: 4 } }, slots: 16, maxWeight: 60 });
 *   inv.add('wood', 7);                                   // -> 0 left over;  inv.move(0, 5) when a slot is dragged onto another (merge, swap or move)
 *   const craft = createCrafting({ inventory: inv, recipes: { plank: { in: { wood: 2 }, out: { plank: 4 } } } });  craft.craft('plank');
 *   const draft = createDraft({ pool: [{ id: 'dmg', name: '+20% damage', rarity: 'common', max: 5 }, { id: 'nova', name: 'Nova', rarity: 'legendary' }], rng: createRng(7) });
 *   const cards = draft.offer();  draft.pick(cards[0]);   // between waves; draft.stacks('dmg') -> 1
 *   const score = createScore();  score.add(100);         // x multiplier; combo grows per hit, the meter drains: call score.update(dt) every step
 *   const store = persist(createSave('mygame'), { inv, draft, score }, { autosave: true });   // store.load() at start; saves on every change
 *
 * createEmitter(obj = {}) -> obj with on(ev, fn) -> off(), off(ev, fn), emit(ev, ...args). Every system below is one.
 * createInventory({ items: {} (id -> { stack: 99, weight: 0, value: 0, name, ...your fields }; unknown ids get the default stack), slots: 20, maxWeight: Infinity, stack: 99 })
 *   -> { slots (array: null | { id, n, data? }; render it as your grid), add(id, n = 1, data?) -> left over (data makes an unstackable item), remove(id, n = 1) -> removed,
 *        take(slot, n = all) -> { id, n } | null, count(id), has(id, n = 1), fits(id, n) -> how many would fit, move(from, to, n?) -> bool (drop slot onto slot: merge, swap,
 *        or move/split n), split(slot, n = half) -> new slot | -1, sort(), list() -> [{ slot, id, n, def }], weight, free (empty slots), resize(n),
 *        transaction(fn) (fn returns false -> everything rolls back, events are held until it commits), toJSON(), load() }. Events: add, remove, full, change.
 * createWallet({ coin: 0, ... }, { main: first key }) -> { get(cur), add(cur, n) | add(n), canAfford(cost), spend(cost) -> bool, all() }. cost: a number (main currency)
 *   or { coin: 10, gem: 1 }. Events: change.
 * createCrafting({ inventory, wallet?, recipes: { id: { in: { item: n }, out: { item: n }, cost?: cost, requires?: () => bool } } })
 *   -> { can(id, times = 1), missing(id, times = 1) -> { item: lacking }, max(id) -> times craftable, available() -> ids, craft(id, times = 1) -> bool (all or nothing:
 *        a full inventory rolls back) }. Events: craft (id, times), fail (id, reason 'missing' | 'full').
 * createShop({ wallet, inventory, stock: { id: { price: cost, qty: Infinity, sell: number } }, sellRate: 0.5 (sell price = sell ?? item value ?? price x rate) })
 *   -> { price(id, n = 1), sellPrice(id, n = 1), canBuy(id, n = 1) -> true | 'stock' | 'money' | 'full', buy(id, n = 1) -> bool, sell(id, n = 1) -> bool, stock }. Events: buy, sell, fail.
 * createUpgrades({ wallet, tree: { id: { name, max: 1, cost: cost | (level) => cost, requires: { otherId: level }, effect: (level) => ({ stat: number }) } } })
 *   -> { level(id), cost(id), canBuy(id) -> true | 'max' | 'locked' | 'money', buy(id) -> bool, available(), stat(name, base = 0) (base + every effect summed) }. Events: upgrade (id, level).
 * createDraft({ pool: [{ id, name, desc, rarity: 'common', weight: 1, max: 1 (stacks; Infinity ok), requires: { id: stacks }, apply(stacks, card) }], rarities: RARITIES
 *   ({ common: 60, uncommon: 25, rare: 12, legendary: 3 }: the chance of each rarity per card), count: 3, luck: 0 (rarity i weighs x (1 + luck)^i), rng: Math.random-like
 *   object with next() (pass game.js createRng(seed) for repeatable runs) })
 *   -> { offer(count?) -> cards (distinct, each rolls a rarity among the ones still offerable, then a card in it), current, pick(card | id | index) -> card, reroll(),
 *        stacks(id), taken ({ id: stacks }) }. Events: offer (cards), pick (card, stacks).
 * createQuests({ quests: { id: { title, steps: [{ text: 'Collect coins', key: 'coin', need: 1 }], auto: true (active from the start), next: 'otherId' (starts when done) } } })
 *   -> { start(id), progress(key, n = 1) (moves every active step listening to key), state(id) 'locked' | 'active' | 'done', step(id) -> { text, n, need },
 *        lines() -> [{ id, title, text ('Collect coins 3/10'), n, need, done }], draw(hud, x = 16, y = 120) (game.js HUD: title + step + bar per quest) }.
 *   Events: start, step (id, stepIndex), complete (id). A step text may hold {n} and {need}; otherwise ' n/need' is added when need > 1.
 * createPickups({ radius: 0.8, magnet: 0 (pull radius), magnetSpeed: 14 }) -> { items, add({ x, y, z: 0, kind: 'coin', value: 1, ttl: Infinity, ... }) -> p,
 *   update(dt, playerPos {x, y, z?}) -> picked[] (p.age grows: bob/spin with it), remove(p), clear() }. Events: pick (p), expire (p). Distance is 3D; z = 0 makes it 2D.
 * createPowerups({ defs: { id: { time: 8, stack: 'refresh' | 'extend' | 'stack', max: 3 } } }) -> { give(id, time?), active(id) -> stacks (0 = off), left(id), fraction(id),
 *   list() -> [{ id, left, time, stacks }], update(dt), clear() }. Events: start, end.
 * createCheckpoints({ points: [{ x, y, z: 0, r: 2 }], start: { x, y, z } }) -> { last (index, -1 = start), update(pos) -> index reached | -1, respawn() -> { x, y, z } }. Events: reach.
 * createScore({ window: 2.5 (s a combo lives without a hit), tiers: [0, 5, 15, 30, 60] (combo for each multiplier), multipliers: [1, 2, 3, 4, 5], decay: 'reset' | 'step'
 *   (a drained meter drops the whole combo or one tier) }) -> { score, combo, multiplier, meter (0..1: draw it as the combo bar), best, maxCombo,
 *   add(points, { hit: true, hold: seconds this hit keeps the combo alive, default `window`, Infinity = until the next break }) -> awarded, hit(), break(), update(dt), reset() (new run; best kept) }. Events: score (awarded), multiplier (m), break (combo), best (once a run, when the saved best is beaten).
 * createAchievements({ list: { id: { name, desc, stat: 'kills', goal: 1, test: (stats) => bool, hidden: false } } }) -> { stats, stat(key, n = 1), set(key, v), max(key, v),
 *   unlock(id) -> bool (true only the first time), unlocked(id), progress(id) 0..1, all() -> [{ id, name, desc, unlocked, progress, hidden }] }. Events: unlock (a).
 * persist(save (game.js createSave), { key: system }, { autosave: false }) -> { save(), load() }: each system's toJSON() under its key in save.data.
 */

// ---------------------------------------------------------------- events
export function createEmitter(obj = {}) {
  const map = new Map();
  let held = null; // a transaction holds events until it commits
  obj.on = (ev, fn) => { if (!map.has(ev)) map.set(ev, new Set()); map.get(ev).add(fn); return () => obj.off(ev, fn); };
  obj.off = (ev, fn) => { const s = map.get(ev); if (s) s.delete(fn); };
  obj.emit = (ev, ...a) => {
    if (held) { held.push([ev, a]); return; }
    const s = map.get(ev); if (s) for (const f of [...s]) f(...a);
    const any = map.get('*'); if (any) for (const f of [...any]) f(ev, ...a);
  };
  obj._hold = () => { held = []; };
  obj._release = (flush) => { const h = held; held = null; if (flush && h) { const seen = new Set(); for (const [ev, a] of h) { if (ev === 'change') { if (seen.has(ev)) continue; seen.add(ev); } obj.emit(ev, ...a); } } };
  return obj;
}
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const costOf = (c, main) => (typeof c === 'number' ? { [main]: c } : c || {});
const sumObj = (o) => Object.values(o).reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- inventory
export function createInventory(opts = {}) {
  const { items = {}, maxWeight = Infinity, stack = 99 } = opts;
  const inv = createEmitter({ items, maxWeight, slots: new Array(opts.slots ?? 20).fill(null) });
  const def = (id) => items[id] || {};
  const cap = (id) => def(id).stack ?? stack;
  const wOf = (id) => def(id).weight || 0;
  const changed = () => inv.emit('change');

  Object.defineProperty(inv, 'weight', { get: () => inv.slots.reduce((w, s) => w + (s ? wOf(s.id) * s.n : 0), 0) });
  Object.defineProperty(inv, 'free', { get: () => inv.slots.filter((s) => !s).length });
  inv.count = (id) => inv.slots.reduce((n, s) => n + (s && s.id === id ? s.n : 0), 0);
  inv.has = (id, n = 1) => inv.count(id) >= n;
  inv.def = def;
  inv.fits = (id, n = 1, data) => {
    const w = wOf(id); let room = w > 0 ? Math.floor((maxWeight - inv.weight) / w + 1e-9) : Infinity, k = 0;
    for (const s of inv.slots) { if (!s) k += data ? 1 : cap(id); else if (!data && !s.data && s.id === id) k += cap(id) - s.n; }
    return Math.max(0, Math.min(n, k, room));
  };
  inv.add = (id, n = 1, data) => {
    const want = n; n = inv.fits(id, n, data); let left = want - n;
    if (!data) for (const s of inv.slots) { if (n <= 0) break; if (s && s.id === id && !s.data) { const k = Math.min(n, cap(id) - s.n); s.n += k; n -= k; } }
    for (let i = 0; i < inv.slots.length && n > 0; i++) if (!inv.slots[i]) { const k = data ? 1 : Math.min(n, cap(id)); inv.slots[i] = data ? { id, n: 1, data: clone(data) } : { id, n: k }; n -= k; }
    left += n;
    if (want - left > 0) { inv.emit('add', id, want - left); changed(); }
    if (left > 0) inv.emit('full', id, left);
    return left;
  };
  inv.remove = (id, n = 1) => {
    let got = 0;
    for (let i = inv.slots.length - 1; i >= 0 && got < n; i--) { const s = inv.slots[i]; if (s && s.id === id) { const k = Math.min(n - got, s.n); s.n -= k; got += k; if (!s.n) inv.slots[i] = null; } }
    if (got) { inv.emit('remove', id, got); changed(); }
    return got;
  };
  inv.take = (slot, n) => {
    const s = inv.slots[slot]; if (!s) return null;
    const k = Math.min(n ?? s.n, s.n); s.n -= k; if (!s.n) inv.slots[slot] = null;
    inv.emit('remove', s.id, k); changed(); return { id: s.id, n: k, ...(s.data ? { data: s.data } : {}) };
  };
  inv.move = (from, to, n) => {
    const S = inv.slots, a = S[from], b = S[to]; if (!a || from === to || to < 0 || to >= S.length) return false;
    const k = Math.min(n ?? a.n, a.n);
    if (!b) { if (k === a.n) { S[to] = a; S[from] = null; } else { S[to] = { id: a.id, n: k }; a.n -= k; } }
    else if (b.id === a.id && !a.data && !b.data) { const m = Math.min(k, cap(a.id) - b.n); if (!m) return false; b.n += m; a.n -= m; if (!a.n) S[from] = null; }
    else if (k === a.n) { S[to] = a; S[from] = b; } else return false;
    changed(); return true;
  };
  inv.split = (slot, n) => {
    const s = inv.slots[slot], to = inv.slots.indexOf(null); if (!s || s.n < 2 || to < 0) return -1;
    inv.move(slot, to, n ?? Math.floor(s.n / 2)); return to;
  };
  inv.sort = () => {
    const order = Object.keys(items), tot = new Map(), uniq = [];
    for (const s of inv.slots) if (s) { if (s.data) uniq.push(s); else tot.set(s.id, (tot.get(s.id) || 0) + s.n); }
    const out = [];
    for (const [id, n0] of [...tot].sort((x, y) => (order.indexOf(x[0]) + 1 || 1e9) - (order.indexOf(y[0]) + 1 || 1e9) || (x[0] < y[0] ? -1 : 1))) for (let n = n0; n > 0; n -= cap(id)) out.push({ id, n: Math.min(n, cap(id)) });
    out.push(...uniq);
    inv.slots = inv.slots.map((_, i) => out[i] || null); changed();
  };
  inv.list = () => inv.slots.flatMap((s, slot) => (s ? [{ slot, id: s.id, n: s.n, data: s.data, def: def(s.id) }] : []));
  inv.resize = (n) => { const extra = inv.slots.slice(n).filter(Boolean); inv.slots.length = n; for (let i = 0; i < n; i++) inv.slots[i] ??= null; changed(); return extra; };
  inv.transaction = (fn) => {
    const snap = inv.toJSON(); inv._hold();
    let ok = false; try { ok = fn(inv) !== false; } finally { if (!ok) inv.load(snap, true); inv._release(ok); }
    return ok;
  };
  inv.toJSON = () => ({ slots: inv.slots.map((s) => (s ? (s.data ? [s.id, s.n, s.data] : [s.id, s.n]) : null)) });
  inv.load = (j, quiet) => { if (!j || !j.slots) return; inv.slots = j.slots.map((s) => (s ? (s[2] ? { id: s[0], n: s[1], data: s[2] } : { id: s[0], n: s[1] }) : null)); if (!quiet) changed(); };
  return inv;
}

// ---------------------------------------------------------------- currency, crafting, shop
export function createWallet(start = { coin: 0 }, o = {}) {
  const main = o.main || Object.keys(start)[0] || 'coin';
  let bal = { ...start };
  const w = createEmitter({ main });
  w.get = (c = main) => bal[c] || 0;
  w.all = () => ({ ...bal });
  w.add = (c, n) => { if (typeof c === 'number') { n = c; c = main; } bal[c] = (bal[c] || 0) + n; w.emit('change', c, bal[c]); return bal[c]; };
  w.canAfford = (cost) => Object.entries(costOf(cost, main)).every(([c, n]) => w.get(c) >= n);
  w.spend = (cost) => { if (!w.canAfford(cost)) return false; for (const [c, n] of Object.entries(costOf(cost, main))) { bal[c] -= n; w.emit('change', c, bal[c]); } return true; };
  w.toJSON = () => ({ ...bal });
  w.load = (j) => { if (j) { bal = { ...j }; w.emit('change'); } };
  return w;
}

export function createCrafting({ inventory: inv, wallet, recipes = {} } = {}) {
  const cr = createEmitter({ recipes });
  const r = (id) => { const x = recipes[id]; if (!x) throw new Error(`createCrafting: no recipe "${id}"`); return x; };
  cr.missing = (id, times = 1) => {
    const x = r(id), out = {};
    for (const [item, n] of Object.entries(x.in || {})) { const lack = n * times - inv.count(item); if (lack > 0) out[item] = lack; }
    if (x.cost && wallet) for (const [c, n] of Object.entries(costOf(x.cost, wallet.main))) { const lack = n * times - wallet.get(c); if (lack > 0) out[c] = lack; }
    return out;
  };
  cr.can = (id, times = 1) => (!r(id).requires || r(id).requires()) && !Object.keys(cr.missing(id, times)).length;
  cr.max = (id) => { let t = 0; while (t < 9999 && cr.can(id, t + 1)) t++; return t; };
  cr.available = () => Object.keys(recipes).filter((id) => cr.can(id));
  cr.craft = (id, times = 1) => {
    if (!cr.can(id, times)) { cr.emit('fail', id, 'missing'); return false; }
    const x = r(id);
    const ok = inv.transaction(() => {
      for (const [item, n] of Object.entries(x.in || {})) inv.remove(item, n * times);
      for (const [item, n] of Object.entries(x.out || {})) if (inv.add(item, n * times) > 0) return false;
    });
    if (!ok) { cr.emit('fail', id, 'full'); return false; }
    if (x.cost && wallet) wallet.spend(Object.fromEntries(Object.entries(costOf(x.cost, wallet.main)).map(([c, n]) => [c, n * times])));
    cr.emit('craft', id, times); cr.emit('change'); return true;
  };
  cr.toJSON = () => ({}); cr.load = () => {};
  return cr;
}

export function createShop({ wallet, inventory: inv, stock = {}, sellRate = 0.5 } = {}) {
  const shop = createEmitter({ stock: Object.fromEntries(Object.entries(stock).map(([k, v]) => [k, { qty: Infinity, ...v }])) });
  const mul = (cost, n) => Object.fromEntries(Object.entries(costOf(cost, wallet.main)).map(([c, v]) => [c, v * n]));
  shop.price = (id, n = 1) => mul(shop.stock[id].price, n);
  shop.sellPrice = (id, n = 1) => { const s = shop.stock[id], d = inv.def(id); const p = s?.sell ?? d.value ?? (s ? sumObj(costOf(s.price, wallet.main)) * sellRate : 0); return Math.floor(p * n); };
  shop.canBuy = (id, n = 1) => { const s = shop.stock[id]; if (!s || s.qty < n) return 'stock'; if (!wallet.canAfford(shop.price(id, n))) return 'money'; if (inv.fits(id, n) < n) return 'full'; return true; };
  shop.buy = (id, n = 1) => {
    const why = shop.canBuy(id, n); if (why !== true) { shop.emit('fail', id, why); return false; }
    wallet.spend(shop.price(id, n)); inv.add(id, n); shop.stock[id].qty -= n; shop.emit('buy', id, n); shop.emit('change'); return true;
  };
  shop.sell = (id, n = 1) => {
    if (!inv.has(id, n)) { shop.emit('fail', id, 'missing'); return false; }
    inv.remove(id, n); wallet.add(wallet.main, shop.sellPrice(id, n)); if (shop.stock[id]) shop.stock[id].qty += n; shop.emit('sell', id, n); shop.emit('change'); return true;
  };
  shop.toJSON = () => Object.fromEntries(Object.entries(shop.stock).map(([k, v]) => [k, v.qty === Infinity ? null : v.qty]));
  shop.load = (j) => { if (j) for (const k in j) if (shop.stock[k]) shop.stock[k].qty = j[k] ?? Infinity; };
  return shop;
}

// ---------------------------------------------------------------- upgrades + draft
export function createUpgrades({ wallet, tree = {} } = {}) {
  const lv = {};
  const up = createEmitter({ tree });
  up.level = (id) => lv[id] || 0;
  up.cost = (id) => { const c = tree[id].cost ?? 0; return typeof c === 'function' ? c(up.level(id)) : c; };
  up.canBuy = (id) => {
    const t = tree[id]; if (up.level(id) >= (t.max ?? 1)) return 'max';
    for (const [r, l] of Object.entries(t.requires || {})) if (up.level(r) < l) return 'locked';
    if (wallet && !wallet.canAfford(up.cost(id))) return 'money';
    return true;
  };
  up.buy = (id) => { if (up.canBuy(id) !== true) return false; if (wallet) wallet.spend(up.cost(id)); lv[id] = up.level(id) + 1; up.emit('upgrade', id, lv[id]); up.emit('change'); return true; };
  up.available = () => Object.keys(tree).filter((id) => up.canBuy(id) === true);
  up.stat = (name, base = 0) => { let v = base; for (const id in lv) if (tree[id] && tree[id].effect) v += tree[id].effect(lv[id])[name] || 0; return v; };
  up.toJSON = () => ({ ...lv });
  up.load = (j) => { if (j) { for (const k in lv) delete lv[k]; Object.assign(lv, j); up.emit('change'); } };
  return up;
}

export const RARITIES = { common: 60, uncommon: 25, rare: 12, legendary: 3 };

export function createDraft({ pool = [], rarities = RARITIES, count = 3, luck = 0, rng = { next: Math.random } } = {}) {
  const taken = {};
  const d = createEmitter({ pool, rarities, current: [], taken, luck });
  const byId = (id) => pool.find((c) => c.id === id);
  d.stacks = (id) => taken[id] || 0;
  const eligible = (c, used) => !used.has(c.id) && d.stacks(c.id) < (c.max ?? 1) && Object.entries(c.requires || {}).every(([r, n]) => d.stacks(r) >= n);
  const pickW = (entries) => { let tot = 0; for (const [, w] of entries) tot += w; let x = rng.next() * tot; for (const [k, w] of entries) { x -= w; if (x < 0) return k; } return entries.length ? entries[entries.length - 1][0] : null; };
  d.offer = (n = count) => {
    const used = new Set(), out = [], names = Object.keys(rarities);
    for (let i = 0; i < n; i++) {
      const open = names.map((r, ri) => [r, rarities[r] * (1 + d.luck) ** ri]).filter(([r, w]) => w > 0 && pool.some((c) => (c.rarity || 'common') === r && eligible(c, used)));
      const rar = pickW(open); if (!rar) break;
      const card = pickW(pool.filter((c) => (c.rarity || 'common') === rar && eligible(c, used)).map((c) => [c, c.weight ?? 1]));
      used.add(card.id); out.push(card);
    }
    d.current = out; d.emit('offer', out); return out;
  };
  d.reroll = () => d.offer(d.current.length || count);
  d.pick = (c) => {
    const card = typeof c === 'number' ? d.current[c] : typeof c === 'string' ? byId(c) : c; if (!card) return null;
    taken[card.id] = d.stacks(card.id) + 1; d.current = [];
    if (card.apply) card.apply(taken[card.id], card);
    d.emit('pick', card, taken[card.id]); d.emit('change'); return card;
  };
  d.toJSON = () => ({ taken: { ...taken }, offer: d.current.map((c) => c.id) });
  d.load = (j) => { if (!j) return; for (const k in taken) delete taken[k]; Object.assign(taken, j.taken || {}); d.current = (j.offer || []).map(byId).filter(Boolean); d.emit('change'); };
  return d;
}

// ---------------------------------------------------------------- quests
export function createQuests({ quests = {} } = {}) {
  const st = {}; // id -> { s: step index, n: count, done }
  const q = createEmitter({ quests });
  const need = (step) => step.need ?? 1;
  q.state = (id) => (!st[id] ? 'locked' : st[id].done ? 'done' : 'active');
  q.start = (id) => { if (st[id] || !quests[id]) return false; st[id] = { s: 0, n: 0, done: false }; q.emit('start', id); q.emit('change'); return true; };
  q.step = (id) => { const s = st[id], qq = quests[id]; if (!s || s.done) return null; const step = qq.steps[s.s]; return { ...step, n: s.n, need: need(step), index: s.s }; };
  const finish = (id) => { st[id].done = true; q.emit('complete', id); if (quests[id].next) q.start(quests[id].next); };
  q.progress = (key, n = 1) => {
    let moved = false;
    for (const id in st) {
      const s = st[id]; if (s.done) continue;
      const step = quests[id].steps[s.s]; if (step.key !== key) continue;
      s.n = Math.min(need(step), s.n + n); moved = true;
      if (s.n >= need(step)) { q.emit('step', id, s.s); s.s++; s.n = 0; if (s.s >= quests[id].steps.length) finish(id); }
    }
    if (moved) q.emit('change');
    return moved;
  };
  q.lines = () => Object.keys(st).filter((id) => !st[id].done).map((id) => {
    const s = q.step(id), t = s.text || s.key;
    const text = /\{n\}|\{need\}/.test(t) ? t.replace('{n}', s.n).replace('{need}', s.need) : s.need > 1 ? `${t} ${s.n}/${s.need}` : t;
    return { id, title: quests[id].title || id, text, n: s.n, need: s.need, done: false };
  });
  q.draw = (hud, x = 16, y = 120) => {
    for (const l of q.lines()) {
      hud.text(l.title.toUpperCase(), x, y, { size: 11, color: hud.accent || '#ffd23f' });
      hud.text(l.text, x, y + 14, { size: 15, weight: 700 });
      if (l.need > 1) hud.bar(x, y + 36, 150, 5, l.n, l.need, { color: '#7fd1ff', id: 'q-' + l.id });
      y += l.need > 1 ? 50 : 40;
    }
    return y;
  };
  q.toJSON = () => clone(st);
  q.load = (j) => { if (!j) return; for (const k in st) delete st[k]; Object.assign(st, clone(j)); q.emit('change'); };
  for (const id in quests) if (quests[id].auto !== false && !Object.values(quests).some((o) => o.next === id)) q.start(id);
  return q;
}

// ---------------------------------------------------------------- pickups, power-ups, checkpoints
export function createPickups({ radius = 0.8, magnet = 0, magnetSpeed = 14 } = {}) {
  const p = createEmitter({ items: [], radius, magnet });
  p.add = (o) => { const it = { z: 0, kind: 'coin', value: 1, ttl: Infinity, age: 0, ...o }; p.items.push(it); return it; };
  p.remove = (it) => { const i = p.items.indexOf(it); if (i >= 0) p.items.splice(i, 1); };
  p.clear = () => { p.items.length = 0; };
  p.update = (dt, who) => {
    const got = [], wz = who.z || 0;
    for (let i = p.items.length - 1; i >= 0; i--) {
      const it = p.items[i]; it.age += dt;
      if (it.age > it.ttl) { p.items.splice(i, 1); p.emit('expire', it); continue; }
      const dx = who.x - it.x, dy = who.y - it.y, dz = wz - it.z, dd = Math.hypot(dx, dy, dz), r = it.radius ?? p.radius;
      if (dd < r) { p.items.splice(i, 1); got.push(it); p.emit('pick', it); continue; }
      if (dd < p.magnet) { const s = Math.min(dd, magnetSpeed * dt * (1 + 2 * (1 - dd / p.magnet))) / dd; it.x += dx * s; it.y += dy * s; it.z += dz * s; it.pulled = true; }
    }
    return got;
  };
  p.toJSON = () => p.items.map(({ x, y, z, kind, value, ttl, age }) => ({ x, y, z, kind, value, ttl: ttl === Infinity ? null : ttl, age }));
  p.load = (j) => { if (j) p.items = j.map((o) => ({ ...o, ttl: o.ttl ?? Infinity })); };
  return p;
}

export function createPowerups({ defs = {} } = {}) {
  const on = {}; // id -> { left, time, stacks }
  const pw = createEmitter({ defs });
  pw.give = (id, time) => {
    const d = defs[id] || {}, t = time ?? d.time ?? 8, cur = on[id];
    if (!cur) { on[id] = { left: t, time: t, stacks: 1 }; pw.emit('start', id); }
    else if (d.stack === 'extend') { cur.left += t; cur.time = cur.left; }
    else if (d.stack === 'stack') { cur.stacks = Math.min(d.max ?? 3, cur.stacks + 1); cur.left = cur.time = t; }
    else { cur.left = cur.time = Math.max(cur.left, t); }
    pw.emit('change');
  };
  pw.active = (id) => (on[id] ? on[id].stacks : 0);
  pw.left = (id) => (on[id] ? on[id].left : 0);
  pw.fraction = (id) => (on[id] ? on[id].left / on[id].time : 0);
  pw.list = () => Object.entries(on).map(([id, v]) => ({ id, ...v }));
  pw.update = (dt) => { for (const id in on) if ((on[id].left -= dt) <= 0) { delete on[id]; pw.emit('end', id); pw.emit('change'); } };
  pw.clear = () => { for (const id in on) { delete on[id]; pw.emit('end', id); } };
  pw.toJSON = () => clone(on);
  pw.load = (j) => { if (j) { for (const k in on) delete on[k]; Object.assign(on, clone(j)); } };
  return pw;
}

export function createCheckpoints({ points = [], start = { x: 0, y: 0, z: 0 } } = {}) {
  const cp = createEmitter({ points, last: -1 });
  cp.update = (pos) => {
    for (let i = cp.last + 1; i < points.length; i++) {
      const c = points[i]; if (Math.hypot(pos.x - c.x, pos.y - c.y, (pos.z || 0) - (c.z || 0)) < (c.r ?? 2)) { cp.last = i; cp.emit('reach', i, c); cp.emit('change'); return i; }
    }
    return -1;
  };
  cp.respawn = () => { const c = cp.last >= 0 ? points[cp.last] : start; return { x: c.x, y: c.y, z: c.z || 0 }; };
  cp.toJSON = () => ({ last: cp.last });
  cp.load = (j) => { if (j) cp.last = j.last; };
  return cp;
}

// ---------------------------------------------------------------- score + combo
export function createScore({ window: win = 2.5, tiers = [0, 5, 15, 30, 60], multipliers = [1, 2, 3, 4, 5], decay = 'reset' } = {}) {
  const sc = createEmitter({ score: 0, combo: 0, multiplier: multipliers[0], meter: 0, best: 0, maxCombo: 0, tiers, multipliers });
  let timer = 0, tier = 0, beaten = false;
  const setTier = () => {
    let t = 0; for (let i = 0; i < tiers.length; i++) if (sc.combo >= tiers[i]) t = i;
    if (t !== tier) { tier = t; sc.multiplier = multipliers[Math.min(t, multipliers.length - 1)]; sc.emit('multiplier', sc.multiplier); }
  };
  // `hold` is how long this hit keeps the combo alive (default `window`; Infinity = until the next break). A later hit never shortens what an earlier one held.
  const bump = (hold) => { sc.combo++; sc.maxCombo = Math.max(sc.maxCombo, sc.combo); timer = Math.max(timer, typeof hold === 'number' && hold > win ? hold : win); sc.meter = 1; setTier(); };
  sc.hit = () => bump();
  sc.add = (points, o = {}) => {
    if (o.hit !== false) bump(o.hold);
    const got = Math.round(points * sc.multiplier); sc.score += got; sc.emit('score', got, sc.score);
    if (sc.score > sc.best) { if (!beaten && sc.best > 0) sc.emit('best', sc.score); beaten = true; sc.best = sc.score; }
    sc.emit('change'); return got;
  };
  sc.break = () => { if (!sc.combo) return; const c = sc.combo; sc.combo = 0; timer = 0; sc.meter = 0; setTier(); sc.emit('break', c); sc.emit('change'); };
  sc.update = (dt) => {
    if (!sc.combo) return;
    if (timer === Infinity) { sc.meter = 1; return; }
    timer -= dt; sc.meter = Math.max(0, timer / win);
    if (timer > 0) return;
    if (decay === 'step' && tier > 0) { sc.combo = tiers[tier - 1]; timer = win; sc.meter = 1; setTier(); sc.emit('change'); } else sc.break();
  };
  sc.reset = () => { beaten = false; sc.score = 0; sc.combo = 0; timer = 0; sc.meter = 0; sc.maxCombo = 0; setTier(); sc.emit('change'); };
  sc.toJSON = () => ({ score: sc.score, best: sc.best, maxCombo: sc.maxCombo });
  sc.load = (j) => { if (j) { sc.score = j.score || 0; sc.best = j.best || 0; sc.maxCombo = j.maxCombo || 0; } };
  return sc;
}

// ---------------------------------------------------------------- achievements
export function createAchievements({ list = {} } = {}) {
  const got = {}; const stats = {};
  const ach = createEmitter({ list, stats });
  const check = () => { for (const id in list) { const a = list[id]; if (got[id]) continue; if ((a.stat && (stats[a.stat] || 0) >= (a.goal ?? 1)) || (a.test && a.test(stats))) ach.unlock(id); } };
  ach.unlock = (id) => { if (got[id] || !list[id]) return false; got[id] = Date.now(); ach.emit('unlock', { id, ...list[id] }); ach.emit('change'); return true; };
  ach.unlocked = (id) => !!got[id];
  ach.progress = (id) => { const a = list[id]; if (got[id]) return 1; return a.stat ? Math.min(1, (stats[a.stat] || 0) / (a.goal ?? 1)) : 0; };
  ach.stat = (k, n = 1) => { stats[k] = (stats[k] || 0) + n; check(); return stats[k]; };
  ach.set = (k, v) => { stats[k] = v; check(); };
  ach.max = (k, v) => { if (v > (stats[k] || 0)) { stats[k] = v; check(); } };
  ach.all = () => Object.entries(list).map(([id, a]) => ({ id, name: a.name || id, desc: a.desc || '', hidden: !!a.hidden && !got[id], unlocked: !!got[id], progress: ach.progress(id) }));
  ach.toJSON = () => ({ got: { ...got }, stats: { ...stats } });
  ach.load = (j) => { if (!j) return; Object.assign(got, j.got || {}); Object.assign(stats, j.stats || {}); };
  return ach;
}

// ---------------------------------------------------------------- save glue
export function persist(save, systems, { autosave = false } = {}) {
  let pending = false;
  const api = {
    save() { pending = false; for (const k in systems) save.data[k] = systems[k].toJSON(); save.save(); },
    load() { for (const k in systems) if (save.data[k] != null) systems[k].load(save.data[k]); },
  };
  if (autosave) for (const k in systems) systems[k].on('change', () => { if (!pending) { pending = true; queueMicrotask(api.save); } });
  return api;
}
