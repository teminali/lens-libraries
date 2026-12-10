#!/usr/bin/env node
// The index is built from GitHub's own record of each archive (its size and the sha256 GitHub keeps for every asset), not by downloading every
// archive of every library on every publish. 2026-12-10: one publish downloaded ~4 GB (lfm3-omni 1.5 GB, cutout 0.6 GB, five OCR builds...) at
// ~450 KB/s to hash files GitHub had already hashed, so each library's publish took hours and the next one did it all again.
// An asset with no digest (stored before GitHub kept them) is still downloaded and hashed.
// Run: node tools/check-index-reads-digests.mjs      exit 1 when publish.js downloads an archive GitHub has a digest for, or skips one it has none for.
// Red on the code before: publish.js downloaded both archives below.
// No network: a stand-in `gh` first on PATH answers `release list/view/download` and logs every download; publish.js runs with --dry-run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PUBLISH = path.join(path.dirname(new URL(import.meta.url).pathname), 'publish.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'index-digests-'));
const log = path.join(dir, 'downloads.log');
const HASHED = 'a'.repeat(64);
const view = {
  'fonts-v1.1.0': [{ name: 'fonts-1.1.0-any.tar.gz', size: 123, digest: `sha256:${HASHED}` }],
  'kokoro-v1.0.0': [{ name: 'kokoro-1.0.0-darwin-arm64.tar.gz', size: 5, digest: null }]
};
fs.writeFileSync(path.join(dir, 'view.json'), JSON.stringify(view));
fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const a = process.argv.slice(2), view = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(dir, 'view.json'))}, 'utf8'));
const opt = (k) => a[a.indexOf(k) + 1];
if (a[0] === 'release' && a[1] === 'list') { process.stdout.write(JSON.stringify(Object.keys(view).map((tagName) => ({ tagName })))); process.exit(0); }
if (a[0] === 'release' && a[1] === 'view') { process.stdout.write(JSON.stringify({ assets: view[a[2]] || [] })); process.exit(0); }
if (a[0] === 'release' && a[1] === 'download') { fs.appendFileSync(${JSON.stringify(log)}, opt('--pattern') + '\\n'); fs.writeFileSync(path.join(opt('--dir'), opt('--pattern')), 'bytes'); process.exit(0); }
process.stderr.write('stand-in gh: not expected: ' + a.join(' ')); process.exit(1);
`, { mode: 0o755 });

const r = spawnSync(process.execPath, [PUBLISH, '--dry-run'], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}` }, timeout: 30000 });
const downloads = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : [];
fs.rmSync(dir, { recursive: true, force: true });

const fails = [];
if (r.status !== 0) fails.push(`publish.js --dry-run exited ${r.status}: ${(r.stderr || '').trim().slice(0, 300)}`);
if (!/index would list: .*fonts 1\.1\.0/.test(r.stdout || '') || !/kokoro 1\.0\.0/.test(r.stdout || '')) fails.push(`the dry run did not list fonts 1.1.0 and kokoro 1.0.0: ${(r.stdout || '').trim().slice(0, 300)}`);
if (downloads.includes('fonts-1.1.0-any.tar.gz')) fails.push('downloaded fonts-1.1.0-any.tar.gz although GitHub has its digest');
if (!downloads.includes('kokoro-1.0.0-darwin-arm64.tar.gz')) fails.push('did not download kokoro-1.0.0-darwin-arm64.tar.gz, which has no digest to trust');
if (fails.length) { console.log(`FAIL check-index-reads-digests\n  ${fails.join('\n  ')}`); process.exit(1); }
console.log('ok check-index-reads-digests: the archive with a GitHub digest was not downloaded, the one without was hashed here');
