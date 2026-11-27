#!/usr/bin/env node
/**
 * lens-voice: spoken lines for games, videos and voice work, made on this computer's CPU (Kyutai Pocket TTS, about 8x faster than real time).
 *
 *   node voice.mjs voices                                         the built-in voices: name, language, low or high voice
 *   node voice.mjs lines.json [--out assets/voice]                 every line of a script, one WAV each, plus manifest.json, lines.js (every line inside,
 *                                                                  for a page opened by a double-click) and the player voice.js
 *   node voice.mjs say "Reload, now!" --voice javert --out a.wav [--effect radio] [--language english]
 *
 * lines.json is [ { "id": "boss_intro", "text": "You will not leave this place.", "voice": "george", "effect": "deep" }, ... ] (or { "lines": [...] }).
 * voice: a built-in name, or a path to a 5-10 s WAV of someone speaking (cloning: needs Kyutai's gated weights and the speaker's consent).
 * effect: radio, phone, megaphone, echo, cave, hall, deep, monster, whisper. Unchanged lines are kept, so running it again after an edit is quick.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.dirname(HERE);
const pythonOf = () => [process.env.LENS_VOICE_PYTHON, path.join(LIB, 'runtime/.venv/bin/python'), path.join(os.homedir(), '.cache/lens-models/pocket-tts/.venv/bin/python')]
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
    console.error('lens-voice: the speech engine is not installed on this computer. Install it once with:\n  uv venv ~/.cache/lens-models/pocket-tts/.venv --python 3.12 && uv pip install --python ~/.cache/lens-models/pocket-tts/.venv/bin/python pocket-tts');
    process.exit(2);
  }
  const jobFile = path.join(os.tmpdir(), `lens-voice-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(jobFile, JSON.stringify(job));
  return new Promise((resolve) => {
    const p = spawn(py, [path.join(LIB, 'engine/pocket_say.py'), jobFile], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONWARNINGS: 'ignore' } });
    let err = '';
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try {
          const r = JSON.parse(line);
          if (r.done) console.log(`${r.lines - r.failed} of ${r.lines} lines ready in ${r.seconds}s${r.failed ? `, ${r.failed} failed (above)` : ''}`);
          else if (r.error) console.log(`FAILED ${r.id}: ${r.error}`);
          else console.log(r.kept ? `kept   ${r.id} (unchanged)` : `spoke  ${r.id}: ${r.seconds}s of speech in ${r.took}s`);
        } catch { /* not ours */ }
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      fs.rmSync(jobFile, { force: true });
      if (code && code !== 1) console.error(err.split('\n').filter((l) => l && !/Warning|warn\(/.test(l)).slice(-6).join('\n'));
      resolve(code || 0);
    });
  });
}

const a = args(process.argv.slice(2));
const cmd = a._[0];
if (!cmd || cmd === 'help' || a.help) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^\s*\* ?/gm, '').trim());
} else if (cmd === 'voices') {
  const v = JSON.parse(fs.readFileSync(path.join(LIB, 'voices.json'), 'utf8'));
  for (const [name, d] of Object.entries(v.voices)) console.log(`${name.padEnd(15)} ${d.language.padEnd(10)} ${d.pitch} voice (${d.hz} Hz)`);
  console.log(`\n${v.note}`);
} else if (cmd === 'say') {
  const out = path.resolve(String(a.out || 'line.wav'));
  const dir = path.dirname(out);
  const id = path.basename(out).replace(/\.wav$/i, '');
  const code = await run({ out: dir, lines: [{ id, text: a._.slice(1).join(' '), voice: a.voice, language: a.language, effect: a.effect }] });
  process.exit(code);
} else {
  const file = path.resolve(cmd);
  if (!fs.existsSync(file)) { console.error(`lens-voice: no file ${cmd} (and not a command: voices, say, help)`); process.exit(2); }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const lines = Array.isArray(raw) ? raw : raw.lines;
  const bad = (lines || []).filter((l) => !l || !l.id || !l.text || !/^[\w.-]+$/.test(String(l.id)));
  if (!lines?.length || bad.length) { console.error(`lens-voice: every line needs an id (letters, digits, _ . -) and a text${bad.length ? `; wrong: ${JSON.stringify(bad[0]).slice(0, 120)}` : ''}`); process.exit(2); }
  const out = path.resolve(String(a.out || 'assets/voice'));
  const code = await run({ out, lines });
  fs.copyFileSync(path.join(LIB, 'src/voice.js'), path.join(out, 'voice.js'));
  // every line inside one plain script: a page opened from disk (file://) can load a <script src> beside it but cannot fetch a WAV or import a module there
  const man = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')), audio = {};
  for (const [id, l] of Object.entries(man.lines || {})) { const f = path.join(out, l.file); if (fs.existsSync(f)) audio[id] = fs.readFileSync(f).toString('base64'); }
  fs.writeFileSync(path.join(out, 'lines.js'), `// lens-voice: the spoken lines (Kyutai Pocket TTS, CC BY 4.0), written by voice.mjs. Load before voice.js.\nwindow.LENS_VOICE_DATA = ${JSON.stringify({ manifest: man, audio })};\n`);
  const at = path.relative(process.cwd(), out) || '.';
  console.log(`files: ${at}/<id>.wav, manifest.json (seconds and mouth openness per line), lines.js (every line inside) and voice.js (the player). Load both as plain scripts, before your game code:\n  <script src="${at}/lines.js"></script><script src="${at}/voice.js"></script>   then: const voice = await createVoice();`);
  process.exit(code);
}
