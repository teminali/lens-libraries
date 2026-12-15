// No-browser check of gameplay.js (pure data), the quality governor in settings.js, juice.js maths and testhook.js clean().
//   node tools/check-gameplay.mjs
const mem = new Map(); // localStorage stand-in so two createSave calls share one store, like a page reload
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const root = new URL('../src/', import.meta.url);
const G = await import(new URL('gameplay.js', root));
const { createSave, createRng } = await import(new URL('game.js', root));
const { createQuality, createSettings, registerKnob } = await import(new URL('settings.js', root));
const J = await import(new URL('juice.js', root));
const { clean, exposeGame } = await import(new URL('testhook.js', root));

let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };

// ---- inventory
const items = { wood: { stack: 20, weight: 1 }, plank: { stack: 50, weight: 0.5 }, sword: { stack: 1, weight: 4 }, gem: { stack: 5, value: 30 } };
const inv = G.createInventory({ items, slots: 4, maxWeight: 60 });
let events = 0; inv.on('change', () => events++);
ok(inv.add('wood', 45) === 0, 'add 45 wood: nothing left over');
ok(JSON.stringify(inv.slots.map((s) => s && s.n)) === '[20,20,5,null]', `stacks of 20: ${JSON.stringify(inv.slots.map((s) => s && s.n))}`);
ok(inv.count('wood') === 45 && inv.weight === 45, `count 45, weight ${inv.weight}`);
ok(inv.add('sword', 5) === 4, 'weight 45/60 and one free slot: 1 sword fits, 4 left over');
ok(inv.add('gem', 3) === 3 && inv.free === 0, 'no free slot: 3 gems rejected');
ok(inv.remove('wood', 25) === 25 && inv.count('wood') === 20, 'remove 25 wood takes from the last stacks');
ok(inv.slots[1] === null && inv.slots[2] === null, `emptied slots are null: ${JSON.stringify(inv.slots)}`);
inv.add('wood', 7);
ok(inv.slots[0].n === 20 && inv.slots[1].n === 7, 'add fills the partial stack, then a new slot');
ok(inv.move(1, 2) && inv.slots[2].n === 7 && inv.slots[1] === null, 'move into an empty slot');
ok(inv.move(2, 0) === false, 'move onto a full stack of the same item does nothing');
inv.remove('wood', 5); // slot 2 -> 2, slot0 = 20
ok(inv.move(0, 2, 10) && inv.slots[2].n === 12 && inv.slots[0].n === 10, 'partial move merges 10 into the other stack');
ok(inv.move(2, 3) && inv.slots[3].id === 'wood' && inv.slots[2].id === 'sword', 'drop on a different item swaps');
ok(inv.split(3, 5) === 1 && inv.slots[1].n === 5 && inv.slots[3].n === 7, 'split 5 off into the first empty slot');
ok(events > 5, `change events fired (${events})`);
const before = JSON.stringify(inv.toJSON());
ok(inv.transaction(() => { inv.remove('wood', 3); return false; }) === false && JSON.stringify(inv.toJSON()) === before, 'a failed transaction rolls back');
const woodBefore = inv.count('wood'); inv.sort();
ok(inv.slots[0].id === 'wood' && inv.slots[0].n === 20 && inv.slots[1].n === woodBefore - 20 && inv.slots[2].id === 'sword' && inv.slots[3] === null, `sort groups, merges, compacts: ${JSON.stringify(inv.toJSON())}`);
const u = G.createInventory({ slots: 3 }); u.add('ring', 1, { durability: 9 }); u.add('ring', 1, { durability: 4 });
ok(u.slots[0].n === 1 && u.slots[1].data.durability === 4, 'items with data never stack');

// ---- crafting
const bag = G.createInventory({ items, slots: 3 });
const wallet = G.createWallet({ coin: 100, gem: 2 });
const craft = G.createCrafting({ inventory: bag, wallet, recipes: { plank: { in: { wood: 2 }, out: { plank: 4 } }, hilt: { in: { plank: 2 }, out: { sword: 1 }, cost: 10 }, big: { in: { wood: 1 }, out: { plank: 200 } } } });
bag.add('wood', 5);
ok(craft.max('plank') === 2, `max plank crafts = 2 (${craft.max('plank')})`);
ok(craft.craft('plank', 2) && bag.count('wood') === 1 && bag.count('plank') === 8, 'craft x2: 4 wood -> 8 planks');
ok(JSON.stringify(craft.missing('plank')) === '{"wood":1}', `missing wood 1: ${JSON.stringify(craft.missing('plank'))}`);
ok(craft.craft('hilt') && wallet.get() === 90 && bag.count('sword') === 1, 'recipe with a coin cost spends it');
let failWhy = ''; craft.on('fail', (id, why) => { failWhy = why; });
const snap = JSON.stringify(bag.toJSON());
ok(!craft.craft('big') && failWhy === 'full' && JSON.stringify(bag.toJSON()) === snap, 'output that does not fit rolls the inputs back');

// ---- shop + upgrades
const bag2 = G.createInventory({ items, slots: 3 });
const shop = G.createShop({ wallet, inventory: bag2, stock: { gem: { price: 25, qty: 2 } } });
ok(shop.canBuy('gem', 3) === 'stock' && shop.buy('gem', 2) && wallet.get() === 40 && shop.stock.gem.qty === 0, 'buy 2 gems for 50 coin, stock runs out');
ok(shop.sell('gem', 1) && wallet.get() === 70, `sell uses the item value (30): ${wallet.get()}`);
const up = G.createUpgrades({ wallet, tree: { dmg: { max: 3, cost: (l) => 10 * 2 ** l, effect: (l) => ({ damage: 0.2 * l }) }, nova: { cost: 5, requires: { dmg: 2 } } } });
ok(up.canBuy('nova') === 'locked', 'nova locked behind dmg 2');
up.buy('dmg'); up.buy('dmg');
ok(up.level('dmg') === 2 && wallet.get() === 40 && Math.abs(up.stat('damage', 1) - 1.4) < 1e-9, `two dmg levels (10 + 20 coin), damage stat 1.4: ${up.stat('damage', 1)}`);
ok(up.canBuy('nova') === true, 'nova unlocked');

// ---- draft weights
const pool = [];
for (const [r, k] of [['common', 6], ['uncommon', 4], ['rare', 3], ['legendary', 2]]) for (let i = 0; i < k; i++) pool.push({ id: `${r}${i}`, rarity: r, max: Infinity });
const draft = G.createDraft({ pool, rng: createRng(99) });
const tally = { common: 0, uncommon: 0, rare: 0, legendary: 0 }; let distinct = true;
for (let i = 0; i < 20000; i++) { const cards = draft.offer(); if (new Set(cards.map((c) => c.id)).size !== 3) distinct = false; tally[cards[0].rarity]++; }
const share = Object.fromEntries(Object.entries(tally).map(([k, v]) => [k, +(v / 200).toFixed(1)]));
ok(distinct, 'every offer has 3 distinct cards');
ok(Math.abs(share.common - 60) < 1.5 && Math.abs(share.uncommon - 25) < 1.5 && Math.abs(share.rare - 12) < 1 && Math.abs(share.legendary - 3) < 0.5, `first-card rarity % over 20000 offers ${JSON.stringify(share)} vs 60/25/12/3`);
const d2 = G.createDraft({ pool: [{ id: 'a', max: 1 }, { id: 'b', max: 2 }, { id: 'c', rarity: 'rare', requires: { b: 2 } }], rng: createRng(1) });
d2.pick('a'); d2.pick('b');
ok(!d2.offer().some((c) => c.id === 'a' || c.id === 'c'), 'maxed cards and unmet requires are not offered');
d2.pick('b'); ok(d2.offer().some((c) => c.id === 'c') && d2.stacks('b') === 2, 'requires met: card c offered');
const lucky = G.createDraft({ pool, rng: createRng(5), luck: 1 }); let leg = 0; for (let i = 0; i < 5000; i++) if (lucky.offer(1)[0].rarity === 'legendary') leg++;
ok(Math.abs(leg / 50 - 13.2) < 1.5, `luck 1: legendary ${(leg / 50).toFixed(1)}% (expected 3x8/(60+50+48+24) = 13.2%; 3% without)`);
const r1 = G.createDraft({ pool, rng: createRng(7) }).offer().map((c) => c.id).join(), r2 = G.createDraft({ pool, rng: createRng(7) }).offer().map((c) => c.id).join();
ok(r1 === r2, `same seed, same offer (${r1})`);

// ---- score + combo
const sc = G.createScore({ window: 1 });
for (let i = 0; i < 5; i++) sc.add(10);
ok(sc.combo === 5 && sc.multiplier === 2 && sc.score === 40 + 20, `5 hits: combo 5, x2 on the 5th, score ${sc.score}`);
sc.update(0.5); ok(Math.abs(sc.meter - 0.5) < 1e-9, 'meter drains with time');
sc.update(0.6); ok(sc.combo === 0 && sc.multiplier === 1, 'meter empty: combo broken');
const st = G.createScore({ window: 1, decay: 'step' }); for (let i = 0; i < 16; i++) st.hit(); st.update(1.01);
ok(st.combo === 5 && st.multiplier === 2, `decay 'step' drops one tier (combo ${st.combo}, x${st.multiplier})`);
// a hit can hold the combo longer than the window (rules.js: a required gate holds it until the next miss; alpine leg 9, 2026-12-07: gates 5.5 s apart, window 2.5 s, x1.0 to the end)
const hd = G.createScore({ window: 1 }); hd.add(10, { hold: Infinity }); hd.update(30);
ok(hd.combo === 1 && hd.meter === 1, `add(points, { hold: Infinity }): the combo lives on after 30 s, the meter full (combo ${hd.combo}, meter ${hd.meter})`);
hd.add(10); hd.update(30); ok(hd.combo === 2, `a later plain hit does not shorten the hold (combo ${hd.combo})`);
hd.break(); ok(hd.combo === 0 && hd.meter === 0, 'break() still ends a held combo');
const h5 = G.createScore({ window: 1 }); h5.add(10, { hold: 5 }); h5.update(4); ok(h5.combo === 1 && Math.abs(h5.meter) <= 1, `hold: 5 keeps it 5 s (combo ${h5.combo} after 4 s), the meter never above 1 (${h5.meter})`);
h5.update(1.5); ok(h5.combo === 0, 'and ends it after');
const ev = G.createScore({ window: 1 }); ev.hit({ id: 'coin' }); ev.update(1.1); ok(ev.combo === 0, 'hit() handed an event payload (emitter.on(..., score.hit)) still uses the window');

// ---- quests, achievements, power-ups, pickups, checkpoints
const qs = G.createQuests({ quests: { coins: { title: 'Rich', steps: [{ text: 'Collect coins', key: 'coin', need: 3 }, { text: 'Reach the gate', key: 'gate' }], next: 'boss' }, boss: { steps: [{ text: 'Beat {n}/{need} bosses', key: 'boss', need: 2 }] } } });
qs.progress('coin', 2); ok(qs.lines()[0].text === 'Collect coins 2/3', `HUD line: "${qs.lines()[0].text}"`);
ok(qs.state('boss') === 'locked', 'chained quest locked');
qs.progress('coin', 5); qs.progress('gate');
ok(qs.state('coins') === 'done' && qs.state('boss') === 'active' && qs.lines()[0].text === 'Beat 0/2 bosses', `chain starts the next; template "${qs.lines()[0]?.text}"`);
const ach = G.createAchievements({ list: { first: { stat: 'kills', goal: 1 }, hundred: { stat: 'kills', goal: 100 }, combo: { test: (s) => s.bestCombo >= 10 } } });
const unl = []; ach.on('unlock', (a) => unl.push(a.id));
ach.stat('kills'); ach.stat('kills', 49); ach.max('bestCombo', 12);
ok(unl.join() === 'first,combo' && ach.progress('hundred') === 0.5, `unlocks ${unl.join()}, progress 0.5`);
const pw = G.createPowerups({ defs: { speed: { time: 2 }, shield: { time: 1, stack: 'stack', max: 2 } } });
pw.give('speed'); pw.give('shield'); pw.give('shield'); pw.give('shield'); pw.update(1.5);
ok(pw.active('speed') === 1 && pw.active('shield') === 0 && Math.abs(pw.left('speed') - 0.5) < 1e-9, 'power-ups expire on time');
const pk = G.createPickups({ radius: 0.5, magnet: 3 }); pk.add({ x: 2, y: 0 }); pk.add({ x: 10, y: 0 });
let got = 0; for (let i = 0; i < 60; i++) got += pk.update(1 / 60, { x: 0, y: 0 }).length;
ok(got === 1 && pk.items.length === 1, 'magnet pulls the near coin in; the far one stays');
const cp = G.createCheckpoints({ points: [{ x: 10, y: 0 }, { x: 20, y: 0 }], start: { x: 0, y: 0 } });
cp.update({ x: 10.5, y: 0 }); ok(cp.last === 0 && cp.respawn().x === 10, 'checkpoint reached, respawn there');

// ---- save round trip through game.js createSave (two saves on one key = a reload)
const runA = { inv: G.createInventory({ items, slots: 6 }), wallet: G.createWallet({ coin: 0 }), draft: G.createDraft({ pool, rng: createRng(3) }), score: G.createScore(), quests: G.createQuests({ quests: { q: { steps: [{ key: 'k', need: 4 }] } } }), ach: G.createAchievements({ list: { a: { stat: 's', goal: 2 } } }), pw: G.createPowerups(), cp: G.createCheckpoints({ points: [{ x: 1, y: 1 }] }), up: G.createUpgrades({ tree: { hp: { max: 3 } } }) };
const storeA = G.persist(createSave('check-run'), runA, { autosave: true });
runA.inv.add('wood', 33); runA.inv.add('ring', 1, { d: 3 }); runA.wallet.add(55); runA.draft.offer(); runA.draft.pick(0); runA.draft.offer();
runA.score.add(120); runA.quests.progress('k', 3); runA.ach.stat('s', 2); runA.pw.give('haste', 9); runA.cp.update({ x: 1, y: 1 }); runA.up.buy('hp');
storeA.save();
const runB = { inv: G.createInventory({ items, slots: 6 }), wallet: G.createWallet({ coin: 0 }), draft: G.createDraft({ pool, rng: createRng(3) }), score: G.createScore(), quests: G.createQuests({ quests: { q: { steps: [{ key: 'k', need: 4 }] } } }), ach: G.createAchievements({ list: { a: { stat: 's', goal: 2 } } }), pw: G.createPowerups(), cp: G.createCheckpoints({ points: [{ x: 1, y: 1 }] }), up: G.createUpgrades({ tree: { hp: { max: 3 } } }) };
G.persist(createSave('check-run'), runB).load();
const same = Object.keys(runA).filter((k) => JSON.stringify(runA[k].toJSON()) === JSON.stringify(runB[k].toJSON()));
ok(same.length === Object.keys(runA).length, `every system survives a save + reload (${same.length}/${Object.keys(runA).length}: ${same.join(' ')})`);
ok(runB.inv.count('wood') === 33 && runB.wallet.get() === 55 && runB.draft.current.length === 3 && runB.quests.lines()[0].n === 3 && runB.ach.unlocked('a') && runB.up.level('hp') === 1, 'reloaded values are live, not just equal JSON');
const raw = JSON.parse(mem.get('check-run')); ok(raw.v === 1 && raw.data.inv && raw.data.score.best === 120, 'stored as game.js versioned save');
await new Promise((r) => setTimeout(r, 0));
const auto = createSave('check-auto'); const w2 = G.createWallet({ coin: 1 }); G.persist(auto, { w2 }, { autosave: true }); w2.add(4); await Promise.resolve();
ok(JSON.parse(mem.get('check-auto')).data.w2.coin === 5, 'autosave writes on change');

// ---- quality governor (simulated frame times)
const q = createQuality({ target: 60, tier: 'high' }); const tiers = [];
q.on((t) => tiers.push(t));
const run = (secs, fps) => { for (let t = 0; t < secs; t += 1 / fps) q.update(1 / fps); };
run(2, 60); run(7, 30); run(28, 60); run(4, 30); run(36, 60);   // slow at 2-9 s and 37-41 s, steady 60 fps otherwise
const H = q.history, at = (i) => H[i] ? H[i].t : NaN, path = H.map((h) => h.from[0] + '>' + h.to[0]).join(' ');
ok(path === 'h>m m>l l>m m>h h>m m>h h>u' && tiers.length === H.length, `tier path ${path} (h high, m medium, l low, u ultra)`);
ok(at(0) - 2 < 2, `stepped down ${(at(0) - 2).toFixed(2)} s after the slowdown (downAfter 1.5 + averaging)`);
ok(at(2) - 9 >= 12 && at(2) - 9 < 14.5, `medium failed once: back up after ${(at(2) - 9).toFixed(2)} s of 60 fps (needs 12 x 1 + averaging)`);
ok(at(3) - at(2) >= 14 && at(3) - at(2) < 14.5, `high failed once: ${(at(3) - at(2)).toFixed(2)} s at medium (warm-up 2 + 12)`);
ok(at(5) - 41 >= 24 && at(5) - 41 < 26.5, `high failed twice: ${(at(5) - 41).toFixed(2)} s before it is tried again (needs 24)`);
ok(at(6) - at(5) >= 8 && at(6) - at(5) < 8.5, `ultra never failed: ${(at(6) - at(5)).toFixed(2)} s (warm-up 2 + 6)`);
const slowQ = createQuality({ target: 60 }); for (let i = 0; i < 30; i++) slowQ.update(1 / 3);   // a 3 fps machine (frames of 333 ms)
ok(slowQ.tier === 'low', `a 3 fps machine still steps down: high -> ${slowQ.tier} after 10 s`);
// the pace follows the shortfall (alpine leg 15, 2026-12-08: a page at 20 fps of 60 took one knob step every 2.5 s and was still at 20 fps 15 s into the run, with
// shadows and post untouched): far below the target, several knobs go at once and sooner; just under it, one at a time as before
{ const made = []; for (const [name, order, n] of [['rain', 10, 5], ['foliage', 20, 4], ['terrain', 25, 3], ['shadows', 30, 5], ['ao', 40, 3], ['post', 45, 3], ['resolution', 60, 5]])
    made.push(registerKnob({ name: 'pace-' + name, order, levels: Array.from({ length: n }, (_, i) => i), apply() {} }));
  const steps = (fps, secs) => { const g = createQuality({ target: 60 }); for (let t = 0; t < secs; t += 1 / fps) g.update(1 / fps); const n = g.history.filter((h) => h.why === 'slow').length; g.dispose(); return n; };
  const far = steps(20, 8), near = steps(51, 8);
  ok(far >= 6, `a page at a third of its target sheds ${far} knob steps in its first 8 s (at least 6)`);
  ok(near >= 1 && near <= 3, `a page just under its target (51 of 60 fps) still steps one at a time: ${near} steps in 8 s`);
  for (const k of made) k.off(); }
q.set('ultra'); ok(q.tier === 'ultra' && !q.auto && q.params.shadowMapSize === 4096, 'set fixes the tier, auto off');
ok(Math.abs(q.p50 - 16.667) < 0.2, `p50 ${q.p50.toFixed(2)} ms`);

// ---- settings data (no DOM in node: the screen is skipped, values / events / menu driving still work)
const cam = { fov: 0, updateProjectionMatrix() { this.u = true; } }, seen = [];
const S1 = createSettings({ key: 'check-settings', camera: cam, quality: q });
S1.on('change', (k, v) => seen.push(k + '=' + v));
S1.set('fov', 95); S1.set('colorblind', 'tritanopia');
ok(cam.fov === 95 && cam.u && S1.palette.enemy === '#ff3d7f' && seen.join() === 'fov=95,colorblind=tritanopia', `fov wired, palette switched, events ${seen.join()}`);
ok(S1.cycle('Music: 60%') && S1.get('music') === 0.7 && S1.cycle('Invert Y axis: Off') && S1.get('invertY') === true && S1.cycle('Quality: auto') && S1.get('quality') === 'low' && q.tier === 'low' && !q.auto, `menu cycle: music ${S1.get('music')}, invertY ${S1.get('invertY')}, quality ${S1.get('quality')} -> governor ${q.tier}`);
ok(S1.menuItems().includes('Music: 70%') && S1.menuItems().at(-1) === 'Back', 'menuItems for game.js hud.menu');
const S2 = createSettings({ key: 'check-settings' });
ok(S2.get('fov') === 95 && S2.get('music') === 0.7 && S2.get('quality') === 'low', 'settings persist across a reload');
S2.reset(); ok(S2.get('fov') === 70 && S2.get('quality') === 'auto', 'reset restores defaults');

// ---- juice maths, testhook
ok(J.mixColor('#000000', '#ffffff', 0.5) === '#808080' && J.mixColor('#f00', '#00f', 1) === '#0000ff', 'mixColor');
const sh = J.createShake({ max: 10 }); sh.add(1); const o1 = { ...sh.update(1 / 60) }; for (let i = 0; i < 120; i++) sh.update(1 / 60);
ok(Math.hypot(o1.x, o1.y) > 0.5 && sh.trauma === 0 && sh.offset.x === 0, `shake moves (|o| ${Math.hypot(o1.x, o1.y).toFixed(2)} px) and settles to 0`);
const target = { sx: 1, sy: 1 }; const sq = J.createSquash(); sq.kick(target, 0.4); sq.update(1 / 60);
const squashed = target.sy < 1 && target.sx > 1; for (let i = 0; i < 180; i++) sq.update(1 / 60);
ok(squashed && target.sy === 1 && target.sx === 1, 'squash flattens, then springs back to exactly 1');
const fake = { timeScale: 1 }; const sm = J.createSlowmo(fake); sm.trigger(0.25, 0.5, 0.25); sm.update(0.1);
const mid = fake.timeScale; for (let i = 0; i < 60; i++) sm.update(1 / 60); ok(mid === 0.25 && fake.timeScale === 1, 'slow-mo holds 0.25 then eases back to 1');
const c = clean({ a: 1 / 3, b: NaN, c: Infinity, d: { x: 1.23456, isVector3: true, y: 2, z: 3 }, f: () => 1, s: 'play', arr: [1.00001, null] });
ok(JSON.stringify(c) === '{"a":0.333,"b":null,"c":null,"d":{"x":1.235,"y":2,"z":3},"s":"play","arr":[1,null]}', `clean(): ${JSON.stringify(c)}`);

// debug handles: kept live (not cleaned) on window.game.debug, {} when none were passed (bench island-world 2026-12-05: 5 TEMP window.__dbg edits, 18 reloads)
const scene3 = { isScene: true, environment: null, children: [] }; const renderer3 = { render() {} };
const hk = exposeGame({ global: '__checkGame', state: () => ({}), debug: { renderer: renderer3, scene: scene3, camera: { isObject3D: true, position: { x: 0, y: 0, z: 0 } } } });
ok(hk.debug && hk.debug.scene === scene3 && hk.debug.renderer === renderer3 && globalThis.__checkGame.debug.scene === scene3, 'exposeGame keeps the debug handles as they are on window.game.debug');
ok(JSON.stringify(exposeGame({ global: '__checkGame2' }).debug) === '{}', 'no debug handles: debug is {}');

console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
