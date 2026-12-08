#!/usr/bin/env node
// Renders tools/3d/packs/preview.html on the real GPU (window visible, under the harness lock) for each shot and saves <shot>.jpg in --out.
//   node tools/3d/packs/preview.cjs [--web=<converted dir>] [--out=<dir>] [--shots=lineup,dressed,portrait,animals]
//   node tools/3d/packs/preview.cjs --demo=people --shots=crowd,tones,face     (libraries/graphics/demos/<name>.html instead)
//   node tools/3d/packs/preview.cjs --page=recipes/sports.html --queries='play=1&t=4;demo=1'   (any page under libraries/graphics, one frame per query)
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process');
const REPO = path.resolve(__dirname, '..', '..', '..'), LENSCODE = path.join(REPO, '..', 'lenscode');
const arg = (n, d) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d; };
const web = arg('web', path.join(os.homedir(), '.cache', 'lens-assets', 'quaternius', 'web'));
const out = path.resolve(arg('out', path.join(os.homedir(), '.cache', 'lens-golden', `people-${new Date().toISOString().replace(/[:.]/g, '-')}`)));
const shots = arg('shots', 'lineup,dressed,portrait,animals').split(',');
fs.mkdirSync(out, { recursive: true });
const page = arg('page', ''), demo = arg('demo', '') || (page ? '-' : ''), GFX = path.join(REPO, 'libraries', 'graphics'), settleMs = +arg('settle', 3500);
const scenes = page ? arg('queries', '').split(';').map((q, i) => ({ id: `${path.basename(page, '.html')}-${i}`, root: '/', page, query: q, settleMs, probe: arg('probe', '') || undefined }))
  : shots.map((s) => ({ id: `${demo || 'people'}-${s}`, root: '/', page: demo ? `demos/${demo}.html` : arg('pack-page', 'preview.html'), query: `shot=${s}`, settleMs }));
const job = path.join(out, 'job.json');
fs.writeFileSync(job, JSON.stringify({ scenes, roots: demo ? { '/': GFX } : { '/': __dirname, web, gfx: GFX, three: path.join(LENSCODE, 'ui', 'node_modules', 'three') }, out }));
(async () => {
  const live = require(path.join(LENSCODE, 'test', '_live_common.js'));
  await live.acquireElectronLock({ name: 'people-preview' });
  try {
    const env = { ...process.env, GOLDEN_JOB: job }; delete env.ELECTRON_RUN_AS_NODE;
    spawnSync(path.join(LENSCODE, 'node_modules', '.bin', 'electron'), [path.join(REPO, 'tools', '3d', 'golden', 'electron-run.cjs')], { env, stdio: 'inherit', timeout: 15 * 60 * 1000 });
  } finally { live.releaseElectronLock(); }
  const res = path.join(out, 'results.json');
  if (fs.existsSync(res)) for (const r of JSON.parse(fs.readFileSync(res, 'utf8')).results) console.log(`${r.id}: ${r.ready ? 'ready' : 'NOT READY'}${r.probe ? ' probe: ' + r.probe : ''}${(r.errors || []).length ? ' errors: ' + r.errors.slice(0, 3).join(' | ') : ''}`);
  console.log(`frames in ${out}`);
})();
