// Copies the three.js add-ons the parts import (and every add-on file those import in turn) from a three package into vendor/three-addons/, exactly as released,
// so a game whose three.js is a local copy with only a few add-ons (lenslet's /game starter vendors 22 files) still gets what a part needs (the app's install,
// lenscode electron/design/graphics.js, copies the missing ones next to the page's own add-ons).
//
//   node tools/vendor-addons.mjs <three package folder>      e.g. the unpacked https://registry.npmjs.org/three/-/three-0.186.1.tgz (its "package" folder)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = path.resolve(process.argv[2] || '');
const jsm = path.join(pkg, 'examples', 'jsm');
if (!fs.existsSync(jsm)) { console.error(`no examples/jsm in ${pkg}`); process.exit(1); }
const version = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
const ADDON = /['"]three\/addons\/([A-Za-z0-9_/.-]+\.js)['"]/g;
const REL = /\b(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+\.js)['"]/g;

const want = new Set();
for (const f of fs.readdirSync(path.join(lib, 'src')).filter((n) => n.endsWith('.js'))) for (const m of fs.readFileSync(path.join(lib, 'src', f), 'utf8').matchAll(ADDON)) want.add(m[1]);
const queue = [...want];
while (queue.length) {
  const rel = queue.shift();
  const file = path.join(jsm, rel);
  if (!fs.existsSync(file)) { console.error(`missing in three ${version}: ${rel}`); process.exitCode = 1; continue; }
  for (const m of fs.readFileSync(file, 'utf8').matchAll(REL)) {
    const dep = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
    if (!want.has(dep)) { want.add(dep); queue.push(dep); }
  }
}
const out = path.join(lib, 'vendor', 'three-addons');
fs.rmSync(out, { recursive: true, force: true });
for (const rel of [...want].sort()) { const to = path.join(out, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(jsm, rel), to); }
fs.copyFileSync(path.join(pkg, 'LICENSE'), path.join(out, 'LICENSE'));
fs.writeFileSync(path.join(out, 'VENDORED.md'), `# three.js add-ons\n\nFrom three@${version} (MIT), examples/jsm, exactly as released: the add-ons lens-graphics parts import and what they import in turn (${want.size} files). Made by tools/vendor-addons.mjs.\n`);
console.log(`${want.size} add-on files from three ${version} -> vendor/three-addons/`);
