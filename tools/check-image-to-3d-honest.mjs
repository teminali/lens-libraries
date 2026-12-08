// Check: image-to-3d never hands back a stand-in on its own (Wukong run 2, 2026-12-08: TripoSR could not load, the call answered ok:true with a grey mannequin).
// When the picture's own 3D cannot be made, `--backend auto` fails with the reason and writes no model.glb; a stand-in comes only from --backend blender.
// Usage: node tools/check-image-to-3d-honest.mjs   (LIB=<libraries folder> runs it against another copy, to see the old code fail)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const LIB = process.env.LIB || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../libraries');
const CLI = path.join(LIB, 'image-to-3d/bin/image_to_3d.mjs');
const IMG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../bench/wukong-3d/pictures/wukong.png');
const rows = []; const check = (name, ok, detail = '') => { rows.push(ok); console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  [${String(detail).slice(0, 300)}]`}`); };
// neither engine can load (TripoSR as in Wukong run 2; TripoSG, the character engine since 2026-12-08, not installed): model3d fails
const env = { ...process.env, LENS_TRIPOSR_DIR: path.join(os.tmpdir(), 'no-triposr-here'), LENS_TRIPOSG_DIR: path.join(os.tmpdir(), 'no-triposg-here') };
for (const k of ['TRIPO_API_KEY', 'MESHY_API_KEY', 'FAL_KEY']) delete env[k];
// every run gets its own engine work folder: a shape cached by an earlier run must not stand in for an engine that cannot run now
const run = (backend) => { env.LENS_IMAGE3D_WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'i3d-work-')); const out = fs.mkdtempSync(path.join(os.tmpdir(), 'i3d-')); const r = spawnSync(process.execPath, [CLI, '--image', IMG, '--prompt', 'the warrior, as a 3D character', '--mode', 'character', '--backend', backend, '--out', out], { encoding: 'utf8', env, timeout: 600000 }); let j = null; try { j = JSON.parse(r.stdout); } catch (_) {} return { r, j, glb: fs.existsSync(path.join(out, 'model.glb')) }; };
const a = run('auto');
check('a character whose 3D engine fails is NOT answered with a stand-in: ok false, no model.glb', a.j && a.j.ok === false && !a.glb && a.r.status !== 0, JSON.stringify({ status: a.r.status, ok: a.j?.ok, backend: a.j?.backend, glb: a.glb }));
check('the failure says why (the engine\'s own error) and that a stand-in is only made when asked', a.j && /no 3D model was made/.test(a.j.error || '') && /--backend blender/.test(a.j.fix || ''), JSON.stringify(a.j || a.r.stdout.slice(0, 200)));
// TripoSG installed but crashing: the character fails with TripoSG's own error, and is not quietly made by TripoSR instead (TripoSR works here)
{ const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'broken-triposg-')); fs.mkdirSync(path.join(fake, 'weights/TripoSG/transformer'), { recursive: true }); fs.mkdirSync(path.join(fake, '.venv/bin'), { recursive: true });
  fs.writeFileSync(path.join(fake, 'weights/TripoSG/transformer/diffusion_pytorch_model.safetensors'), ''); fs.writeFileSync(path.join(fake, '.venv/bin/python'), '#!/bin/sh\necho "triposg-boom: out of memory" >&2\nexit 1\n', { mode: 0o755 });
  const keep = env.LENS_TRIPOSR_DIR; delete env.LENS_TRIPOSR_DIR; env.LENS_TRIPOSG_DIR = fake; const g = run('auto'); env.LENS_TRIPOSR_DIR = keep; env.LENS_TRIPOSG_DIR = path.join(os.tmpdir(), 'no-triposg-here');
  check('TripoSG crashing: no model, its own error said, no silent switch to TripoSR', g.j && g.j.ok === false && !g.glb && /triposg-boom/.test(JSON.stringify(g.j)), JSON.stringify(g.j || g.r.stdout.slice(0, 200))); }
// a build cut by the time limit says it was stopped, not the last line of its log (Wukong run 3: "model3d failed: engine loaded in 7.6s")
{ const keep = env.LENS_TRIPOSR_DIR; delete env.LENS_TRIPOSR_DIR; env.LENS_MODEL3D_MS = '1500'; const t = run('auto'); env.LENS_TRIPOSR_DIR = keep; delete env.LENS_MODEL3D_MS;
  check('a build stopped by the time limit says it was stopped', t.j && t.j.ok === false && /stopped after 2 s without finishing/.test(t.j.error || ''), JSON.stringify(t.j || t.r.stdout.slice(0, 200))); }
const hasBlender = ['/opt/homebrew/bin/blender', '/Applications/Blender.app/Contents/MacOS/Blender'].some((p) => fs.existsSync(p));
if (hasBlender) { const b = run('blender'); check('asked for (--backend blender), the stand-in is still made and called a stand-in', b.j && b.j.ok === true && b.glb && /stand-in/.test(b.j.fidelity || ''), JSON.stringify(b.j || b.r.stdout.slice(0, 200))); }
const failed = rows.filter((x) => !x).length; console.log(`\nimage-to-3d honest: ${rows.length - failed}/${rows.length} passed`); process.exit(failed ? 1 : 0);
