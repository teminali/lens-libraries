#!/usr/bin/env node
// Every library's model-facing words (its commands' output, its SPECIALIST.md, its source files' header cards) must never hand the model install steps for an
// engine. Owner 2026-12-08: model3d's make3d.mjs printed "git clone ... TripoSR / uv venv ... / uv pip install torch ..." when its engine was missing, and the model
// built the engine itself in the middle of a person's task. Engines are libraries Lens Code installs; a missing one is said in one line with what works without it.
// Run: node tools/check-no-install-steps.mjs [libraries-folder]      exit 1 when a library still says how to install something.
// Red on the code before: model3d/bin/make3d.mjs, voice/bin/voice.mjs and image-to-3d/SPECIALIST.md.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'libraries'));
const STEPS = /\b(?:git clone|(?:uv )?pip3? install|uv (?:venv|pip|sync|add)|python3? -m (?:venv|pip)|npm (?:install|i) |brew install|conda install|install (?:it|them|model3d|the engine) (?:once|with|by|first)|or install model3d)\b/i;
// what the model reads: commands (bin/), the guide (SPECIALIST.md), and the parts it reads (src/ and engine/ files); build tools (tools/) and vendored code are ours
const read = (dir, rel = '') => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => {
  const r = path.join(rel, e.name);
  if (e.isDirectory()) return /^(node_modules|vendor|tools|demos|dist|assets|runtime|__pycache__|\.git)$/.test(e.name) ? [] : read(dir, r);
  return /\.(mjs|js|py|md)$/.test(e.name) ? [r] : [];
});

const found = [];
for (const lib of fs.readdirSync(ROOT, { withFileTypes: true }).filter((e) => e.isDirectory())) {
  const dir = path.join(ROOT, lib.name);
  for (const rel of read(dir)) {
    if (/^(CREDITS|CONVENTIONS|README|NOTICE|LICENSE)/i.test(path.basename(rel)) && !/SPECIALIST\.md$/.test(rel)) continue; // people's docs, not the model's
    fs.readFileSync(path.join(dir, rel), 'utf8').split('\n').forEach((line, i) => {
      if (STEPS.test(line)) found.push(`${lib.name}/${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
    });
  }
}
if (found.length) {
  console.log(`check-no-install-steps: ${found.length} place(s) still tell the model how to install something:`);
  for (const f of found) console.log('  ' + f);
  process.exit(1);
}
console.log('check-no-install-steps: no library tells the model to install anything');
