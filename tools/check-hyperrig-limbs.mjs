// Check: hyperrig finds the arms, wrists and fingers on the mesh, not by proportion (wukong, 2026-12-08: a TripoSG figure with
// rising arms and wide sleeves got its hand bones 12-15 cm short of the real hands; the hands tore when it moved, and finger
// chains laid out by ratio sheared a hand whose fingers the mesh joins).
// Synthetic bodies with known joints (tools/3d/synthetic_biped.py): rising arms in wide sleeves, an A-pose, and a mitten hand.
// Usage: node tools/check-hyperrig-limbs.mjs   (LIB=<libraries folder> runs another copy, to see the old code fail;
//        SYNTH=<folder> reuses bodies already made; LENS_PYTHON=<python with numpy, scipy, scikit-image, trimesh>)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = process.env.LIB || path.resolve(HERE, '../libraries');
const PY = process.env.LENS_PYTHON || path.join(os.homedir(), '.cache/lens-models/image3d/.venv/bin/python');
const SYNTH = process.env.SYNTH || fs.mkdtempSync(path.join(os.tmpdir(), 'rig-synth-'));
const rows = []; const check = (name, ok, detail = '') => { rows.push(ok); console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  [${String(detail).slice(0, 300)}]`}`); };
if (!fs.existsSync(path.join(SYNTH, 'truth.json'))) {
  const g = spawnSync(PY, [path.join(HERE, '3d/synthetic_biped.py'), SYNTH], { encoding: 'utf8', timeout: 600000 });
  if (g.status !== 0) { console.log(g.stdout, g.stderr); process.exit(2); }
}
const truths = JSON.parse(fs.readFileSync(path.join(SYNTH, 'truth.json'), 'utf8'));
const sub = (a, b) => a.map((x, i) => x - b[i]), add = (a, b) => a.map((x, i) => x + b[i]), mul = (a, k) => a.map((x) => x * k);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), len = (a) => Math.sqrt(dot(a, a)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const segDist = (p, a, b) => { const ab = sub(b, a); const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / Math.max(dot(ab, ab), 1e-12))); return len(sub(p, add(a, mul(ab, t)))); };
const sdf = (p, shapes) => Math.min(...shapes.map((s) => {
  if (s.t === 'cap') return segDist(p, s.a, s.b) - s.r;
  const w = cross(s.u, s.v), d = sub(p, s.c); const q = [dot(d, s.u), dot(d, s.v), dot(d, w)].map((x, i) => Math.abs(x) - (s.h[i] - s.r));
  return len(q.map((x) => Math.max(x, 0))) + Math.min(Math.max(...q), 0) - s.r;
}));
for (const [kase, T] of Object.entries(truths)) {
  const out = path.join(SYNTH, `${kase}_rig.glb`);
  const r = spawnSync(process.execPath, [path.join(LIB, 'hyperrig/bin/hyperrig.mjs'), path.join(SYNTH, `${kase}.glb`), '--out', out, '--plan', 'biped', '--fingers', '--height', '1.75', '--smooth', '0', '--backend', 'geodesic'],
    { encoding: 'utf8', env: { ...process.env, LENS_PYTHON: PY }, timeout: 600000 });
  const rigPath = out.replace(/\.glb$/, '.rig.json');
  if (r.status !== 0 || !fs.existsSync(rigPath)) { check(`${kase}: the rig is made`, false, (r.stderr || r.stdout).slice(-300)); continue; }
  const rig = JSON.parse(fs.readFileSync(rigPath, 'utf8'));
  const back = (p) => add(mul(p, 1 / T.frame.scale), T.frame.c);  // rig frame -> the body's own frame
  const J = Object.fromEntries(rig.joints.map((j) => [j.name, { ...j, p: back(j.pos) }]));
  for (const [S, arm] of Object.entries(T.arms)) {
    const side = S === 'L' ? 'Left' : 'Right', tag = `${kase} ${side.toLowerCase()}`;
    const dw = len(sub(J[`${side}Hand`].p, arm.wrist)), de = len(sub(J[`${side}ForeArm`].p, arm.elbow));
    check(`${tag}: the hand bone starts at the real wrist (within 3 cm)`, dw < 0.03, `${(dw * 100).toFixed(1)} cm off`);
    check(`${tag}: the forearm starts at the real elbow (within 5 cm)`, de < 0.05, `${(de * 100).toFixed(1)} cm off`);
    const axis = (f) => { const ff = arm.fingers[f]; const dir = sub(ff.tip, ff.base); return [sub(ff.base, mul(dir, 0.03 / len(dir))), ff.tip, ff.r]; };
    const nearest = (p) => Object.keys(arm.fingers).map((f) => [f, segDist(p, ...axis(f).slice(0, 2)) - axis(f)[2]]).sort((a, b) => a[1] - b[1])[0];
    const inside = Object.values(J).filter((j) => j.name.startsWith(`${side}Hand`) && j.name !== `${side}Hand`).map((j) => [j.name, sdf(j.p, T.shapes)]);
    const outside = inside.filter(([, s]) => s > 0.005);
    check(`${tag}: every finger joint is inside the hand`, outside.length === 0, outside.map(([n, s]) => `${n} ${(s * 100).toFixed(1)} cm out`).join(', '));
    const own = (names) => names.map((n) => [n, nearest(J[n].p)]).filter(([n, [f, d]]) => !n.includes(f) || d > 0.007);
    const thumbOff = own([2, 3].map((s) => `${side}HandThumb${s}`));
    check(`${tag}: the thumb's bones run along the thumb`, thumbOff.length === 0, thumbOff.map(([n, [f, d]]) => `${n} nearest ${f} ${(d * 100).toFixed(1)} cm`).join(', '));
    const four = ['Index', 'Middle', 'Ring', 'Pinky'];
    if (kase === 'mitten') {
      const notFollow = four.filter((f) => f !== 'Middle').flatMap((f) => [1, 2, 3].map((s) => `${side}Hand${f}${s}`)).filter((n) => J[n].follows !== n.replace(/(Index|Ring|Pinky)/, 'Middle'));
      check(`${tag}: fingers the mesh joins move as one (their skin follows the middle finger)`, notFollow.length === 0, notFollow.join(', '));
    } else {
      const off = own(four.flatMap((f) => [1, 2, 3].map((s) => `${side}Hand${f}${s}`)));
      check(`${tag}: each finger's three bones run along that finger`, off.length === 0, off.map(([n, [f, d]]) => `${n} nearest ${f} ${(d * 100).toFixed(1)} cm`).join(', '));
    }
  }
}
const failed = rows.filter((x) => !x).length; console.log(`\nhyperrig limbs: ${rows.length - failed}/${rows.length} passed`); process.exit(failed ? 1 : 0);
