#!/usr/bin/env node
/**
 * lens-model3d: a picture of one thing -> a real 3D model that stands upright at real size, collides, and (for people and creatures) walks and talks. Made on this computer (TripoSR; TripoSG for characters and creatures when installed).
 *
 *   node make3d.mjs <picture> --kind prop|vehicle|building|furniture|plant|creature|character --name crate --height 1.2 --out assets/models
 *        [--length m | --width m instead of --height] [--faces 8000] [--front auto|left|right|back] [--texture 1024 | 0 (vertex colours)]
 *        [--plan biped|quadruped (character / creature skeleton)] [--cutout auto|key|ai] [--mass kg | --density kg/m3 (default: a guess per kind)]
 *        [--engine auto|triposr|triposg (auto: TripoSG for characters and creatures when installed)] [--steps 25 (TripoSG)]
 *   node make3d.mjs jobs.json [--out assets/models]          a batch: [ { "picture", "kind", "name", "height" | "length" | "width", "front", ... } ] (the engine loads once)
 *   node make3d.mjs figure <picture> [--name hero] [--out assets/models]   no mesh: colours of a pictured person or creature as createFigure options to adjust
 *
 * Writes <out>/<name>.glb: +Y up, standing on y = 0, centred, facing +Z, real size, --faces triangles with smooth normals and a baked colour texture;
 * characters and creatures are skinned on an automatic skeleton (standard bone names: loadModel() + animator.js walk it, mouth() opens its jaw).
 * And <out>/<name>.json: kind, size [w, h, d] m, triangles, colliders (collide.js hints in the model's frame), noCollide (leaves), mass (kg, a guess from
 * volume x density per kind), wheels + seat (vehicles), rig { plan, bones, boneMap } (characters, creatures), orientation { tilt, front }, seconds.
 * Also copies prop.js (the browser part: createProp loads the model with its json, adds its colliders, lets it be picked up, thrown or pushed) to <out>.
 * --front says where the thing's front points in the picture: auto (toward the camera; vehicles and creatures: the end of the long axis nearer the camera),
 * left, right (picture left / right), back (away from the camera: a car seen from behind). Same picture again: cut-out and inference are reused (fast).
 * Takes 10-20 s a picture with the engine warm (TripoSR on the GPU), plus 15-100 s for the background remover when the background is not plain.
 * TripoSG (characters, creatures): about 3 minutes a new picture (the shape), painted with the picture's own pixels, 50000 faces by default;
 * the same picture again reuses the shape (about 15 s).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.dirname(HERE);
const KINDS = ['prop', 'vehicle', 'building', 'furniture', 'plant', 'creature', 'character'];
const NUM = ['height', 'length', 'width', 'faces', 'texture', 'mass', 'density', 'steps'];
const pythonOf = () => [process.env.LENS_IMAGE3D_PYTHON, path.join(LIB, 'runtime/.venv/bin/python'), path.join(os.homedir(), '.cache/lens-models/image3d/.venv/bin/python')]
  .find((p) => p && fs.existsSync(p));

function args(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    else a._.push(argv[i]);
  }
  return a;
}

function run(job) {
  const py = pythonOf();
  if (!py) {
    // no install steps here (owner 2026-12-08): a model given them builds the engine itself mid-task; the engine is a library Lens Code installs
    console.error('lens-model3d: the 3D engine is not installed on this computer. Lens Code installs its engines; it is not installed from a task (the shell refuses it).\n' +
      'Without it: build a character or creature with createFigure (lens-graphics figure.js), its colours read off the picture by looking at it; a prop from shapes;\n' +
      'or tell the person in one line that the 3D engine is not installed yet.');
    process.exit(2);
  }
  const jobFile = path.join(os.tmpdir(), `lens-model3d-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(jobFile, JSON.stringify(job));
  return new Promise((resolve) => {
    const p = spawn(py, [path.join(LIB, 'engine/make3d.py'), jobFile], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONWARNINGS: 'ignore', PYTORCH_ENABLE_MPS_FALLBACK: '1' } });
    let err = '', buf = '';
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let r; try { r = JSON.parse(line); } catch { continue; }
        if (r.step) console.log(`${r.step} in ${r.seconds}s${r.device ? ` (${r.device})` : ''}`);
        else if (r.error) console.log(`FAILED ${r.name}: ${r.error}`);
        else if (r.figure) { const { palette, ...rest } = r.figure; console.log(JSON.stringify(rest, null, 1)); for (const [k, v] of Object.entries(palette)) console.log(`palette ${k}: ${v.map(([c, s]) => `${c} ${Math.round(s * 100)}%`).join(', ')}`); }
        else if (r.made) {
          const m = r.made, c = m.colliders.map((x) => x.type).join('+');
          console.log(`made   ${m.name}.glb: ${m.kind}, ${m.size.join(' x ')} m (w x h x d), ${m.triangles} triangles, colliders ${c}, ~${m.mass} kg, ${m.engine === 'triposg' ? `TripoSG shape painted from the picture (${Math.round(m.orientation.seen * 100)}% of it seen)` : `tilt fixed ${m.orientation.tilt} deg`}, ${m.seconds}s` +
            (m.wheels ? `, ${m.wheels.length} wheels` : '') + (m.rig ? `, rig ${m.rig.plan} (${m.rig.bones.length} bones)${m.rig.notes.length ? ': ' + m.rig.notes.join('; ') : ''}` : ''));
        } else if (r.done) console.log(`${r.jobs - r.failed} of ${r.jobs} ready in ${r.seconds}s${r.failed ? `, ${r.failed} failed (above)` : ''}`);
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      fs.rmSync(jobFile, { force: true });
      if (code && code !== 1) console.error(err.split('\n').filter((l) => l && !/Warning|warn\(|_register_pytree/.test(l)).slice(-8).join('\n'));
      resolve(code || 0);
    });
  });
}

function jobOf(o, a) {
  const j = { ...o };
  for (const k of NUM) if (j[k] !== undefined) j[k] = Number(j[k]);
  j.picture = path.resolve(String(j.picture));
  j.kind = j.kind || 'prop';
  j.name = j.name || path.basename(j.picture).replace(/\.\w+$/, '').replace(/[^\w.-]+/g, '_');
  j.out = path.resolve(String(j.out || a.out || 'assets/models'));
  if (!KINDS.includes(j.kind)) { console.error(`lens-model3d: --kind is one of ${KINDS.join(', ')} (got ${j.kind})`); process.exit(2); }
  if (!fs.existsSync(j.picture)) { console.error(`lens-model3d: no picture ${j.picture}`); process.exit(2); }
  if (!/^[\w.-]+$/.test(j.name)) { console.error(`lens-model3d: --name uses letters, digits, _ . - (got ${j.name})`); process.exit(2); }
  return j;
}

const a = args(process.argv.slice(2));
const cmd = a._[0];
if (!cmd || cmd === 'help' || a.help) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^\s*\* ?/gm, '').trim());
} else if (cmd === 'figure') {
  const pic = a._[1];
  if (!pic || !fs.existsSync(pic)) { console.error('lens-model3d: node make3d.mjs figure <picture>'); process.exit(2); }
  process.exit(await run({ cmd: 'figure', jobs: [{ picture: path.resolve(pic), name: a.name || 'figure', out: a.out ? path.resolve(a.out) : null, cutout: a.cutout || 'auto' }] }));
} else {
  const isBatch = cmd.endsWith('.json');
  const opts = Object.fromEntries(Object.entries(a).filter(([k]) => k !== '_'));
  const raw = isBatch ? JSON.parse(fs.readFileSync(cmd, 'utf8')) : [{ ...opts, picture: cmd }];
  const jobs = (Array.isArray(raw) ? raw : raw.jobs).map((o) => jobOf(o, a));
  const code = await run({ cmd: 'make', jobs });
  for (const out of new Set(jobs.map((j) => j.out))) if (fs.existsSync(out)) fs.copyFileSync(path.join(LIB, 'src/prop.js'), path.join(out, 'prop.js'));
  const r0 = path.relative(process.cwd(), jobs[0].out), rel = !r0 ? '.' : r0.startsWith('..') ? jobs[0].out : r0;
  console.log(`files: ${rel}/<name>.glb + <name>.json, and prop.js (import { createProp } from '${rel === '.' ? '.' : path.isAbsolute(rel) ? rel : './' + rel}/prop.js'). Look at each model before using it.`);
  process.exit(code);
}
