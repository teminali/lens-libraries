#!/usr/bin/env node
'use strict';
/**
 * Builds the graphics library: dist/graphics-<version>-any.tar.gz, the folder Lens Code installs as the library `graphics`.
 *
 *   node libraries/graphics/build.js 1.0.0 [--out <dir>]
 *
 * The archive holds, at its top, what the app and the Lens CLI read (lenscode electron/design/graphics.js resolveLibraryEnv: <library>/src;
 * a library holding SPECIALIST.md is a specialist):
 *   SPECIALIST.md, CONVENTIONS.md    how Lens uses the parts
 *   src/        the parts a page imports as lens-graphics/<part>.js
 *   assets/     the bundled models, clips and animals the parts name as '../assets/<path>' (copied into a site only when named)
 *   recipes/    the starters the graphics tool hands out whole
 *   demos/      working pages for each part
 *   vendor/     three.js addons the parts load
 *   VERSION, NOTICE.md
 * Left out: tools/ (the library's own checks, run before a release) and any __pycache__ or .DS_Store.
 * It does NOT publish and does NOT sign: tools/publish.js signs the index. Default output: ~/.cache/lens-models/dist (never inside a repository).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const VERSION = /^\d+\.\d+\.\d+$/.test(process.argv[2] || '') ? process.argv[2] : null;
if (!VERSION) { console.error('usage: node libraries/graphics/build.js <version> [--out <dir>]'); process.exit(2); }
const HERE = __dirname;
const lib = JSON.parse(fs.readFileSync(path.join(HERE, 'library.json'), 'utf8'));
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def; };
const OUT = path.resolve(arg('out', path.join(os.homedir(), '.cache', 'lens-models', 'dist')));
const PARTS = ['SPECIALIST.md', 'CONVENTIONS.md', 'src', 'assets', 'recipes', 'demos', 'vendor'];
const SKIP = new Set(['__pycache__', '.DS_Store']);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lens-graphics-'));
try {
  const out = path.join(work, 'graphics');
  for (const p of PARTS) {
    const from = path.join(HERE, p);
    if (!fs.existsSync(from)) throw new Error(`graphics: ${p} is missing`);
    fs.cpSync(from, path.join(out, p), { recursive: true, filter: (s) => !SKIP.has(path.basename(s)) });
  }
  if (!fs.existsSync(path.join(out, 'src', 'game.js'))) throw new Error('graphics: src/game.js is missing');
  fs.writeFileSync(path.join(out, 'VERSION'), `${VERSION}\n`);
  fs.writeFileSync(path.join(out, 'NOTICE.md'), [`# ${lib.name} ${VERSION}`, '', lib.summary, '', `Licences: ${lib.license}.`, ''].join('\n'));
  fs.mkdirSync(OUT, { recursive: true });
  const archive = path.join(OUT, `graphics-${VERSION}-any.tar.gz`);
  execFileSync('tar', ['-czf', archive, '-C', out, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  console.log(`${archive} (${(fs.statSync(archive).size / 1e6).toFixed(1)} MB)`);
} finally { fs.rmSync(work, { recursive: true, force: true }); }
