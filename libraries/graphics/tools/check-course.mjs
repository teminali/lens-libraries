// No-browser check of course.js: the ground along a centre line, where things stand along it, and "how far along, how far off" for any point. Found 2026-12-06 (alpine legs 4 and 5):
// the model wrote a parabola for a valley (two bare slabs for walls, no bends), placed gates and kickers by hand-copied numbers, and wrote tree collisions itself.
//   node tools/check-course.mjs          (COURSE=<file> runs it against another copy of course.js)
import path from 'node:path'; import { pathToFileURL } from 'node:url';
let fails = 0, n = 0; const ok = (c, msg) => { n++; console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };
const file = process.env.COURSE ? path.resolve(process.env.COURSE) : new URL('../src/course.js', import.meta.url).pathname;
let M = null; try { M = await import(pathToFileURL(file).href); } catch (e) { console.log('FAIL the part loads: ' + String(e).slice(0, 160)); }
ok(M && typeof M.createCourse === 'function', 'course.js exports createCourse');
if (!M || typeof M.createCourse !== 'function') { console.log(`\n${n - fails}/${n} checks passed`); process.exit(1); }
const pts = [[0, 0], [14, 160], [-18, 320], [4, 480]];
const mk = (extra = {}) => M.createCourse({ points: pts, width: 30, drop: 0.2, top: 262, relief: 1, seed: 7, features: [{ kind: 'kicker', s: 157, height: 1.8, length: 7 }], ...extra });
const c = mk();
ok(c.length > 480 && c.length < 540, `the line is the smoothed length of its points (${c.length.toFixed(1)} m for 480 m of z)`);
const a0 = c.at(0), a1 = c.at(c.length);
ok(Math.abs(a0.y - 262) < 1e-6 && a1.y < a0.y - 0.19 * c.length * 0.97 && a1.y > a0.y - 0.21 * c.length, `the line falls at the slope asked: 0.2 (${a0.y.toFixed(1)} -> ${a1.y.toFixed(1)})`);
ok(a0.heading > 0.05 && a0.heading < 0.2 && c.at(200).heading < -0.1 && c.at(400).heading > 0.1, `headings follow the line: toward +x (the rider's left) at the start, toward -x at 200 m, +x again at 400 m (${a0.heading.toFixed(2)}, ${c.at(200).heading.toFixed(2)}, ${c.at(400).heading.toFixed(2)})`);
// project is the inverse of pointAt
let worst = 0; for (const s of [20, 100, 230, 300, 440]) for (const off of [-9, 0, 6]) { const p = c.pointAt(s, off), q = c.project(p.x, p.z); worst = Math.max(worst, Math.abs(q.s - s), Math.abs(q.offset - off)); }
ok(worst < 0.6, `project() inverts pointAt() along the line and across it (worst ${worst.toFixed(2)} m)`);
ok(c.project(c.pointAt(200, 0).x + c.at(200).nx * 40, c.pointAt(200, 0).z + c.at(200).nz * 40).off === true && c.project(c.at(200).x, c.at(200).z).off === false, 'off is true outside the groomed corridor, false on it');
// the corridor is groomed: flat across, the hillsides rise, and not as a parabola (they vary)
const flat = [-12, -6, 0, 6, 12].map((d) => c.pointAt(250, d).y); ok(Math.max(...flat) - Math.min(...flat) < 2.2, `across the corridor the ground is nearly level (${(Math.max(...flat) - Math.min(...flat)).toFixed(2)} m over 24 m)`);
const wall = (s, d) => c.pointAt(s, d).y - c.pointAt(s, 0).y;
ok(wall(250, 90) > 25 && wall(250, -90) > 25, `the hillsides rise from the piste (${wall(250, 90).toFixed(0)} m up at +90 m, ${wall(250, -90).toFixed(0)} m at -90 m)`);
ok(Math.abs(wall(100, 120) - wall(380, 120)) > 3 || Math.abs(wall(100, -120) - wall(380, -120)) > 3, 'the hillsides change along the way (no repeating profile)');
ok(Math.abs(wall(250, 80) - wall(250, -80)) > 1, 'the two sides are not mirror images');
const flatRelief = mk({ relief: 0 }); ok(Math.abs(flatRelief.pointAt(250, 90).y - flatRelief.pointAt(250, 0).y) < 1.5, 'relief 0 leaves the sides level');
// features
const kick = (s) => c.pointAt(s, 0).y - mk({ features: [] }).pointAt(s, 0).y;
ok(kick(156.9) > 1.7 && kick(154) > 0.3 && kick(120) < 0.01 && kick(158) < 0.05, `a kicker rises to its lip (1.8 m) and drops after it (${kick(154).toFixed(2)}, ${kick(156.9).toFixed(2)}, ${kick(158).toFixed(2)})`);
ok(Math.abs(kick(153) - 1.8 * ((153 + 7 - 157) / 7) ** 2) < 0.1, 'the ramp follows a curve that steepens toward the lip');
// gates
const g = c.gates({ count: 18, from: 40, spacing: 21, half: 4.5, zigzag: 7 });
ok(g.length === 18 && g[0].id === 'gate-1' && g[17].id === 'gate-18' && Math.abs(g[1].s - g[0].s - 21) < 1e-6, 'gates(): 18 of them, 21 m apart, named gate-1 .. gate-18');
const w0 = Math.hypot(g[0].b[0] - g[0].a[0], g[0].b[1] - g[0].a[1]); ok(Math.abs(w0 - 9) < 0.05, `each gate is 9 m wide (half 4.5): ${w0.toFixed(2)}`);
const m0 = c.project((g[0].a[0] + g[0].b[0]) / 2, (g[0].a[1] + g[0].b[1]) / 2), m1 = c.project((g[1].a[0] + g[1].b[0]) / 2, (g[1].a[1] + g[1].b[1]) / 2);
ok(Math.abs(m0.s - 40) < 0.7 && m0.offset * m1.offset < 0 && Math.abs(Math.abs(m0.offset) - 7) < 0.6, `gates sit on the line and zigzag left and right (offsets ${m0.offset.toFixed(1)}, ${m1.offset.toFixed(1)})`);
ok(g[0].y[0] < c.pointAt(40, -7).y && g[0].y[1] > c.pointAt(40, -7).y + 4, 'a gate\'s y range spans the snow under it, ready for rules.course');
// exclude boxes cover the corridor
const ex = c.exclude(3); const inside = (x, z) => ex.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);
ok(ex.length >= 15 && [30, 150, 333, 470].every((s) => inside(c.at(s).x, c.at(s).z) && inside(c.pointAt(s, 14).x, c.pointAt(s, 14).z)), `exclude() boxes cover the corridor and its margin (${ex.length} boxes)`);
// deterministic by seed, and cheap enough for a terrain bake
const c2 = mk(); ok(c2.heightAt(33, 200) === c.heightAt(33, 200) && mk({ seed: 8 }).heightAt(150, 200) !== c.heightAt(150, 200), 'the same seed gives the same ground, another seed another one');
const t0 = performance.now(); let sum = 0; for (let i = 0; i < 120000; i++) sum += c.heightAt((i * 7.31) % 500 - 250, (i * 3.17) % 540 - 30); const ms = performance.now() - t0;
ok(Number.isFinite(sum) && ms < 2500, `120,000 heights take ${ms.toFixed(0)} ms (a terrain bake asks for about this many)`);
ok(Number.isFinite(c.heightAt(5000, 5000)) && Number.isFinite(c.heightAt(-4000, -300)), 'far from the line the ground is still a number (no hole, no NaN)');
try { M.createCourse({ points: [[0, 0]] }); ok(false, 'one point is refused with a clear error'); } catch (e) { ok(/at least two/.test(String(e.message)), 'one point is refused with a clear error'); }
// left and right are the RIDER'S (found 2026-12-07, alpine leg 9: course.js called the +offset side "right" while slide.js's steer +1, the rider's right, and a chase camera
// put it on the LEFT; a page that steers or places things by "right of the line" got the mirror). The words of course.js and the rider's own turn must agree.
{
  const S = await import(new URL('../src/slide.js', import.meta.url));
  const flatC = M.createCourse({ points: [[0, 0], [0, 400]], width: 30, drop: 0, top: 0, relief: 0 });
  const r = S.createSlider({ heightAt: (x, z) => flatC.heightAt(x, z), kind: 'ski', position: [0, 20], heading: 0, speed: 12 });
  for (let i = 0; i < 90; i++) r.update(1 / 60, { steer: 1 });
  const off = flatC.project(r.position.x, r.position.z).offset;
  ok(off < -0.3, `the rider steering right (steer +1) goes to the NEGATIVE offset side (offset ${off.toFixed(2)} m): +offset is the rider's left`);
  ok(flatC.at(100).nx > 0.99 && flatC.pointAt(100, 5).x > 4.9, 'facing +z, nx and +offset point to +x (the rider\'s left, as three.js turns +z toward +x for a growing heading)');
  const tall = M.createCourse({ points: [[0, 0], [0, 400]], width: 30, drop: 0.2, top: 300, relief: 1, seed: 3, side: 1 });
  ok(tall.pointAt(200, 120).y - tall.pointAt(200, 0).y > tall.pointAt(200, -120).y - tall.pointAt(200, 0).y, 'side: 1 raises the +offset flank (the rider\'s left)');
  const doc = (await import('node:fs')).readFileSync(file, 'utf8').split('*/')[0];
  // the nearest point of the line, far from it too (bench surprise-alpine leg 10, 2026-12-07): the bucket grid's hash put a point 497 m from the start on s 238 (730 m away),
  // so the far hills were shaped from the wrong place, and a 1600 m terrain spent 7.7 s in it before the first frame
  for (const o of [{ points: [[0, 0], [14, 170], [-22, 340], [16, 510], [-8, 660], [4, 800]], width: 30, shoulder: 10, drop: 0.2, seed: 7 }, { points: [[0, 0], [200, 100], [0, 200], [-200, 100], [0, 10], [150, -300]], width: 25, shoulder: 8, drop: 0.15, seed: 3 }]) {
    const c = M.createCourse(o), P = []; for (let s = 0; s <= c.length; s += 0.25) { const a = c.at(s); P.push([a.x, a.z]); }
    let rnd = 7, worst = 0; const r = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1500; i++) { const x = (r() - 0.5) * 1800, z = (r() - 0.3) * 1800; let m = Infinity; for (const [px, pz] of P) m = Math.min(m, Math.hypot(px - x, pz - z)); worst = Math.max(worst, Math.abs(c.project(x, z).distance - m)); }
    ok(worst < 0.5, `project(x, z) finds the line's nearest point anywhere on a 1800 m square (worst error ${worst.toFixed(2)} m)`);
    const t0 = performance.now(); for (let i = 0; i < 256; i++) for (let j = 0; j < 256; j++) c.heightAt(-800 + i * 6.25, -400 + j * 6.25);
    const ms = performance.now() - t0; ok(ms < 350, `heightAt over a 256 x 256 grid of a 1600 m terrain takes ${ms.toFixed(0)} ms (under 350: the terrain is built before the first frame)`);
  }
  ok(!/\b(?:metres|offset metres) (?:to the )?right of the line|nz \(to the right\)|turning right adds|lower left, higher right/.test(doc) && /rider's left/i.test(doc), 'course.js\'s own words say +offset, nx/nz, a growing heading and side: 1 are the rider\'s LEFT');
}
console.log(`\n${n - fails}/${n} checks passed`); process.exit(fails ? 1 : 0);
